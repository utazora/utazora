// How much of a plan is left (the 5-hour and weekly limits), as the vendor's own CLI reports it while it runs.
// Utazora never works these numbers out itself, never opens a login file and never asks a vendor's address for them.
//
// Claude Code   `rate_limit_event` in stream-json (SDKRateLimitEvent) and the `get_usage` control request, which costs no usage:
//               https://code.claude.com/docs/en/agent-sdk/typescript and sdk.d.ts of @anthropic-ai/claude-agent-sdk.
// Codex         `account/rateLimits/read` and `account/rateLimits/updated` of `codex app-server`:
//               https://learn.chatgpt.com/docs/app-server and `codex app-server generate-ts` (0.177.4).
// Antigravity   `agy usage --json`: https://antigravity.google/docs/cli/commands/usage/
// The others report context size or cost at most, so their plan is "not reported".
import path from 'node:path';
import { askCodexAppServer, readCliVersion, spawnCapture } from './cli-tools.mjs';
import { acpPresetById } from './presets.mjs';
import { PROVIDERS } from './schema.mjs';
import { homeOf } from './user-mcp.mjs';

const MIN = 60_000;
const FULL = 99.5;
/** The limits that stop every model of a plan. All others belong to one model or a group of models. */
const WHOLE_PLAN = new Map([
  ['five_hour', { label: '5-hour', minutes: 300 }],
  ['seven_day', { label: 'weekly', minutes: 10_080 }],
]);
const CLAUDE_WINDOWS = new Map([
  ...WHOLE_PLAN,
  ['seven_day_opus', { label: 'weekly Opus', minutes: 10_080 }],
  ['seven_day_sonnet', { label: 'weekly Sonnet', minutes: 10_080 }],
]);
const REPORTING = { claude: 'Claude', codex: 'Codex', antigravity: 'Antigravity' };
const DEFAULT_FOLDER = { claude: '.claude', codex: '.codex' };

const agyKnowsUsage = new Map();

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const ownKey = (c) => Boolean(c.apiKeyRef || c.apiKeyEnv || c.baseUrl || c.provider === 'openai-compat');

/** Names come from the CLI's output, so only letters, digits and a few signs are kept. */
const cleanName = (raw) => (typeof raw === 'string' ? raw.slice(0, 200) : '').replace(/[^\p{L}\p{N} .+-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 24).trim();

const percent = (raw) => (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? Math.min(100, Math.round(raw * 10) / 10) : null);

/**
 * A reset time in ms, from Unix seconds or an ISO date. Null when it is missing, has passed, or lies further away than its
 * window is long, which only a wrong clock or a broken message can cause.
 */
export function resetTime(raw, minutes, now) {
  const ms = typeof raw === 'number' ? raw * 1000 : typeof raw === 'string' && raw.length < 40 ? Date.parse(raw) : NaN;
  const longest = (minutes ? minutes * 1.1 : 35 * 24 * 60) * MIN + 10 * MIN;
  return Number.isFinite(ms) && ms > now && ms - now <= longest ? Math.round(ms) : null;
}

const windowOf = (id, { label, minutes }, used, resetsAt, now) => ({ id, label, minutes, used, resetsAt: iso(resetTime(resetsAt, minutes, now)), at: iso(now) });

/** `rate_limit_info` of a Claude Code `rate_limit_event`. */
export function readClaudeEvent(info, now = Date.now()) {
  if (!isObj(info)) return null;
  const id = String(info.rateLimitType || '');
  const known = CLAUDE_WINDOWS.get(id);
  // A share of 1 in the stream. `get_usage` gives the same number out of 100.
  const share = typeof info.utilization === 'number' ? info.utilization : null;
  const used = info.status === 'rejected' ? 100 : percent(share == null ? null : share <= 1.5 ? share * 100 : share);
  const window = known ? windowOf(id, known, used, info.resetsAt, now) : null;
  const update = { windows: window ? [window] : [], paid: info.isUsingOverage === true || info.overageInUse === true };
  if (info.status === 'rejected') {
    // Without credits there is no time at which it goes on by itself.
    const never = info.errorCode === 'credits_required';
    update.reached = { id: known ? id : '', label: known?.label || '', minutes: known?.minutes || null, resetsAt: never ? null : iso(resetTime(info.resetsAt, known?.minutes, now)), at: iso(now), ...(never ? { never } : {}) };
  } else if (info.status === 'allowed' || info.status === 'allowed_warning') {
    update.allowed = id;
  }
  return update;
}

/** The answer to Claude Code's `get_usage` control request. */
export function readClaudeUsage(answer, now = Date.now()) {
  const limits = isObj(answer) && answer.rate_limits_available === true && isObj(answer.rate_limits) ? answer.rate_limits : null;
  if (!limits) return null;
  const windows = [];
  for (const [id, known] of CLAUDE_WINDOWS) {
    if (isObj(limits[id])) windows.push(windowOf(id, known, percent(limits[id].utilization), limits[id].resets_at, now));
  }
  for (const m of (Array.isArray(limits.model_scoped) ? limits.model_scoped : []).slice(0, 6)) {
    const label = cleanName(m?.display_name);
    if (label) windows.push(windowOf(`model:${label.toLowerCase()}`, { label, minutes: 10_080 }, percent(m.utilization), m.resets_at, now));
  }
  return { windows, full: true };
}

function codexWindow(raw, prefix, name, now) {
  if (!isObj(raw)) return null;
  const used = percent(raw.usedPercent);
  const mins = Number.isFinite(raw.windowDurationMins) && raw.windowDurationMins > 0 ? raw.windowDurationMins : 0;
  const [id, known] = [...WHOLE_PLAN].find(([, w]) => Math.abs(w.minutes - mins) <= w.minutes * 0.02) || [];
  const length = known?.label || (!mins ? 'plan' : mins < 1440 ? `${Math.max(1, Math.round(mins / 60))}-hour` : `${Math.round(mins / 1440)}-day`);
  return windowOf(`${prefix}${id || `w${Math.round(mins)}`}`, { label: name ? `${name} ${length}` : length, minutes: known?.minutes || mins || null }, used, raw.resetsAt, now);
}

/** What `account/rateLimits/read` answers, or what an `account/rateLimits/updated` notification carries. */
export function readCodexLimits(payload, now = Date.now()) {
  if (!isObj(payload)) return null;
  const main = isObj(payload.rateLimits) ? payload.rateLimits : null;
  const byId = isObj(payload.rateLimitsByLimitId) ? Object.values(payload.rateLimitsByLimitId).filter(isObj).slice(0, 6) : [];
  if (!main && !byId.length) return null;
  const isMain = (s) => !s.limitId || s.limitId === 'codex' || (main && s.limitId === main.limitId && 'ordinaryUsageAllowed' in payload);
  const windows = [];
  let reached;
  let paid;
  for (const snap of new Set([main, ...byId.filter((s) => !main || s.limitId !== main.limitId)].filter(Boolean))) {
    const name = isMain(snap) ? '' : cleanName(snap.limitName) || cleanName(snap.limitId);
    const found = [snap.primary, snap.secondary].map((w) => codexWindow(w, name ? `${name.toLowerCase()}:` : '', name, now)).filter(Boolean);
    windows.push(...found);
    if (name) continue;
    const full = fullest(found);
    const says = typeof snap.rateLimitReachedType === 'string' && snap.rateLimitReachedType;
    if (says || full) reached = { id: full?.id || '', label: full?.label || '', minutes: full?.minutes || null, resetsAt: full?.resetsAt || null, at: iso(now) };
    // Past its limits Codex goes on with bought credits. An unlimited workspace has none to spend.
    if (isObj(snap.credits)) paid = Boolean(full && !says && snap.credits.hasCredits === true && snap.credits.unlimited !== true);
  }
  const ordinary = typeof payload.ordinaryUsageAllowed === 'boolean' ? payload.ordinaryUsageAllowed : null;
  if (ordinary === true) reached = null;
  if (ordinary === false) reached ??= { id: '', label: '', resetsAt: null, at: iso(now) };
  return {
    windows, ...(reached !== undefined ? { reached } : {}), ...(paid !== undefined ? { paid } : {}),
    ...('ordinaryUsageAllowed' in payload ? { full: true, ordinary, credits: main?.credits?.hasCredits === true && main.credits.unlimited !== true } : {}),
  };
}

/** `agy usage --json`. It has one pair of limits for each group of models. */
export function readAgyUsage(text, now = Date.now()) {
  let data;
  try { data = JSON.parse(String(text)); } catch { return null; }
  const groups = data?.command?.data?.groups;
  if (!Array.isArray(groups)) return null;
  const windows = [];
  for (const g of groups.slice(0, 6)) {
    const name = cleanName(g?.name);
    for (const b of (Array.isArray(g?.buckets) ? g.buckets : []).slice(0, 4)) {
      const known = { '5h': WHOLE_PLAN.get('five_hour'), weekly: WHOLE_PLAN.get('seven_day') }[b?.window];
      const left = percent(b?.remaining_fraction);
      if (!known || left == null || left > 1) continue;
      windows.push(windowOf(`${name.toLowerCase()}:${b.window}`, { label: [name, known.label].filter(Boolean).join(' '), minutes: known.minutes }, percent(100 - b.remaining_fraction * 100), b.reset_time, now));
    }
  }
  return windows.length ? { windows, full: true } : null;
}

/** The used-up window that opens last: nothing works before all of them are open again. */
export function fullest(windows) {
  return windows.filter((w) => w.used != null && w.used >= FULL)
    .sort((a, b) => (Date.parse(b.resetsAt) || 0) - (Date.parse(a.resetsAt) || 0))[0] || null;
}

const isWholePlan = (id) => WHOLE_PLAN.has(id) || !id;

/** What is still true of a reading: windows that have reset since, or that a changed clock makes impossible, are dropped. */
export function freshReading(reading, now = Date.now()) {
  if (!isObj(reading) || !Array.isArray(reading.windows)) return null;
  const alive = (w, fallbackMs) => (w.resetsAt ? resetTime(w.resetsAt, w.minutes, now) !== null : Math.abs(now - Date.parse(w.at)) < fallbackMs);
  const windows = reading.windows.filter((w) => isObj(w) && alive(w, (w.minutes || 300) * MIN));
  const reached = isObj(reading.reached) && alive(reading.reached, 60 * MIN) ? reading.reached : null;
  return windows.length || reached ? { ...reading, windows, reached } : null;
}

/** Adds what the CLI just said to what it said before. Its live updates name only what changed. */
export function mergeReading(prev, update, now = Date.now()) {
  const old = freshReading(prev, now);
  const known = new Map(update.full ? [] : (old?.windows || []).map((w) => [w.id, w]));
  for (const w of update.windows) {
    const before = known.get(w.id);
    known.set(w.id, before && w.used == null ? { ...w, used: before.used, resetsAt: w.resetsAt || before.resetsAt } : before && !w.resetsAt ? { ...w, resetsAt: before.resetsAt } : w);
  }
  const windows = [...known.values()];
  let reached = update.reached !== undefined ? update.reached : old?.reached || null;
  // "Allowed" for another limit does not open one that belongs to a single model.
  if (reached && update.allowed !== undefined && (isWholePlan(reached.id) || reached.id === update.allowed)) reached = null;
  const named = reached && update.reached === undefined && windows.find((w) => w.id === reached.id);
  if (named && named.used != null && named.used < FULL) reached = null;
  const full = reached && !reached.resetsAt && !reached.never && fullest(windows.filter((w) => isWholePlan(w.id)));
  if (full) reached = { id: full.id, label: full.label, minutes: full.minutes, resetsAt: full.resetsAt, at: reached.at };
  return { at: iso(now), windows, reached, paid: update.paid ?? (old?.paid || false) };
}

/** The moment every used-up limit is open again, or null when the CLI did not say. Another full window can end later than the one it named. */
export function opensAt(reading) {
  if (!reading || (reading.reached && !reading.reached.resetsAt)) return null;
  const full = reading.windows.filter((w) => isWholePlan(w.id) && w.used >= FULL && w.resetsAt);
  return Math.max(0, ...[reading.reached, ...full].filter(Boolean).map((w) => Date.parse(w.resetsAt))) || null;
}

export const stopsWholePlan = (reached) => Boolean(reached) && isWholePlan(reached.id);

// ---------------- Whose plan it is ----------------

/** The folder a CLI keeps its sign-in in, when the agent or this computer names one. */
export function accountFolder(config, baseEnv = {}) {
  const name = PROVIDERS[config.provider]?.accountFolderEnv;
  return (name && (config.env?.[name] || baseEnv[name])) || '';
}

// A sign-in in one of these comes before the one in the folder, so a second account would quietly run on the first.
// https://code.claude.com/docs/en/authentication and https://learn.chatgpt.com/docs/config-file/environment-variables
const LOGIN_ENV = {
  claude: [
    'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_PROFILE', 'ANTHROPIC_FEDERATION_RULE_ID', 'ANTHROPIC_ORGANIZATION_ID',
    'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN', 'CLAUDE_CODE_OAUTH_SCOPES', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX', 'CLAUDE_CODE_USE_FOUNDRY',
  ],
  codex: ['CODEX_API_KEY', 'CODEX_ACCESS_TOKEN', 'CODEX_SQLITE_HOME'],
};

/** The variables an agent's program gets on top of this computer's. Null takes one away: with a folder of its own, only the sign-in in there counts. */
export function accountEnv(config) {
  const own = config.env || {};
  const alone = accountFolder(config) ? LOGIN_ENV[config.provider] || [] : [];
  return { ...Object.fromEntries(alone.map((name) => [name, null])), ...own };
}

/** Agents on one sign-in share one plan. A different account folder is a different plan, and so is an API key. */
export function accountKey(config, baseEnv = {}) {
  const env = { ...baseEnv, ...(config.env || {}) };
  const folder = path.resolve(accountFolder(config, baseEnv) || path.join(homeOf(env), DEFAULT_FOLDER[config.provider] || ''));
  const own = ownKey(config) ? `key:${config.apiKeyRef || config.apiKeyEnv || ''}@${config.baseUrl || ''}` : '';
  return [config.provider, config.provider === 'acp' ? config.preset || '' : '', process.platform === 'win32' ? folder.toLowerCase() : folder, own].join('|');
}

/** Handing work from one account to a second one of the same vendor would get around that vendor's limit, which their terms forbid. */
export const isSecondAccount = (a, b, baseEnv = {}) =>
  a.provider === b.provider && !ownKey(a) && !ownKey(b) && accountKey(a, baseEnv) !== accountKey(b, baseEnv);

/** Whose plan this is and whether its CLI reports it. Null for an API key, which is paid by use and has no plan. */
export function planOf(config) {
  if (ownKey(config)) return null;
  const name = REPORTING[config.provider];
  if (name) return { name, reports: true };
  return { name: (config.provider === 'acp' && acpPresetById(config.preset)?.label) || cleanName(config.display_name) || config.id, reports: false };
}

/** Asks a CLI once, outside a turn. Costs no usage. Null when it cannot tell, or has no such command (Claude Code answers only within a session). */
export async function askPlanLimits(config, cmd, { env, timeoutMs = 10_000 } = {}) {
  if (!cmd?.file || ownKey(config)) return null;
  if (config.provider === 'codex') {
    const { result } = await askCodexAppServer(cmd, 'account/rateLimits/read', {}, { env, timeoutMs });
    return readCodexLimits(result);
  }
  if (config.provider === 'antigravity') {
    // `usage` came with 1.5.22. An older agy could take the word for a prompt and spend a turn on it.
    const agy = [cmd.file, ...(cmd.prefixArgs || [])].join(' ');
    if (!agyKnowsUsage.has(agy)) {
      const [, ...v] = /(\d+)\.(\d+)\.(\d+)/.exec(await readCliVersion(cmd, { env })) || [];
      if (!v.length) return null;
      agyKnowsUsage.set(agy, v.map(Number).reduce((sum, n) => sum * 1000 + n, 0) >= 1_005_022);
    }
    if (!agyKnowsUsage.get(agy)) return null;
    const res = await spawnCapture(cmd.file, [...(cmd.prefixArgs || []), 'usage', '--json'], { env, timeoutMs });
    return readAgyUsage(res.stdout);
  }
  return null;
}

/** What the room says, once, when a plan is used up. */
export const limitMessage = (name, label) => `**${name} has used up its ${label || 'plan'} limit.**`;
