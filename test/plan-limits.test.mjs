// How much of a plan is left, what happens when it is used up, and two accounts of one vendor. Only fake CLIs run here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  accountKey, freshReading, isSecondAccount, mergeReading, opensAt, planOf, readAgyUsage, readClaudeEvent, readClaudeUsage, readCodexLimits, resetTime,
} from '../src/runners/plan-limits.mjs';
import { clockTime, renderLimitWait, renderPlanLines, renderPlanTable } from '../src/public/assets/plan-limits.js';
import { normalizeAgentConfig } from '../src/runners/schema.mjs';
import { signInCommand } from '../src/runners/sign-in.mjs';
import { createHubServer } from '../src/server.mjs';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const CLI = { claude: [process.execPath, path.join(FIXTURES, 'fake-claude.mjs')], codex: [process.execPath, path.join(FIXTURES, 'fake-codex.mjs')] };
const TOKEN = 'plan-limits-test-token';
const MIN = 60_000;
const HOUR = 60 * MIN;
const NOW = Date.parse('2026-12-27T12:00:00Z');
const seconds = (ms) => Math.floor(ms / 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, label, timeoutMs = 10_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`timed out waiting for ${label}`);
    await sleep(25);
  }
}

/** A room with fake CLIs. `clock` moves the time the waits see, `limits` is what the CLIs report. */
async function startRoom(t, agents = [{ id: 'ann' }]) {
  const dir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'plan-limits-'));
  const home = path.join(dir, 'home');
  const project = path.join(dir, 'project');
  for (const d of [home, project]) fs.mkdirSync(d);
  const files = { limits: path.join(dir, 'limits.json'), prompts: path.join(dir, 'prompts.jsonl'), signedOut: path.join(dir, 'signed-out') };
  const clock = { shift: 0, steadyShift: 0, pollMs: 60, now: () => Date.now() + clock.shift, steady: () => performance.now() + clock.steadyShift };
  const env = { ...process.env, HOME: home, USERPROFILE: home, FAKE_LIMITS_FILE: files.limits, FAKE_CLAUDE_PROMPTS_FILE: files.prompts, FAKE_SIGNED_OUT_FILE: files.signedOut };
  for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'ANTHROPIC_API_KEY']) delete env[name];
  const room = { dir, clock, files, limits: (value) => fs.writeFileSync(files.limits, JSON.stringify(value)) };
  room.open = async () => {
    room.hub = createHubServer({ host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), rootDir: project, token: TOKEN, seed: true, bridgeEnabled: false, runnerEnv: env, runnerLimitClock: clock });
    const { url } = await room.hub.listen();
    const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    room.call = async (method, p, body) => {
      const res = await fetch(`${url}${p}`, { method, headers: { Cookie, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      return { status: res.status, json: await res.json().catch(() => ({})) };
    };
  };
  room.add = async (agent) => {
    const provider = agent.provider || 'claude';
    const res = await room.call('POST', '/api/runner/agents', { provider, command: CLI[provider], hubTools: false, contextMessages: 0, channels: ['general'], ...agent });
    assert.equal(res.status, 201, JSON.stringify(res.json));
    return res.json.agent;
  };
  room.say = async (body) => (await room.call('POST', '/api/messages', { channel: 'general', body })).json;
  room.messages = async (sender) => (await room.call('GET', '/api/messages?channel=general&limit=100')).json.messages.filter((m) => !sender || m.sender === sender);
  room.agent = async (id) => (await room.call('GET', `/api/runner/agents/${id}`)).json.agent;
  room.plan = async (id) => (await room.agent(id)).state.plan_limits;
  room.idle = (id) => until(async () => { const { state } = await room.agent(id); return state.status === 'idle' && !state.queue; }, `${id} to be idle`);
  room.runs = async (id) => (await room.call('GET', `/api/runner/runs?agent=${id}`)).json.runs;
  room.prompts = () => (fs.existsSync(files.prompts) ? fs.readFileSync(files.prompts, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
  room.act = (id, action) => room.call('POST', `/api/runner/limit-waits/${id}`, { action });
  /** Asks, and returns the wait that follows from the used-up plan. */
  room.hit = async (id, text = 'please do it') => {
    await room.say(`@${id} ${text}`);
    return until(async () => (await room.plan(id)).waits[0], `${id} to hit its limit`);
  };
  await room.open();
  t.after(async () => { await room.hub.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  for (const a of agents) await room.add(a);
  return room;
}

const refusal = (inMs = HOUR, extra = {}) => ({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: seconds(Date.now() + inMs), ...extra });
const usedUp = (refuse = refusal(), more = {}) => ({ claude: { default: { refuse, ...more } } });
const open = { claude: { default: { events: [{ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.02 }] } } };

// ---------------- What the CLIs say ----------------

test('Claude Code: the stream gives a share of one, get_usage gives percent, and both windows are kept', () => {
  const event = readClaudeEvent({ status: 'allowed_warning', rateLimitType: 'five_hour', utilization: 0.62, resetsAt: seconds(NOW + 2 * HOUR) }, NOW);
  assert.deepEqual([event.windows[0].label, event.windows[0].used, event.windows[0].resetsAt], ['5-hour', 62, '2026-12-27T14:00:00.000Z']);
  let reading = mergeReading(null, event, NOW);
  reading = mergeReading(reading, readClaudeEvent({ status: 'allowed', rateLimitType: 'seven_day', utilization: 0.31, resetsAt: seconds(NOW + 50 * HOUR) }, NOW), NOW);
  assert.deepEqual(reading.windows.map((w) => [w.label, w.used]), [['5-hour', 62], ['weekly', 31]]);

  const usage = readClaudeUsage({
    rate_limits_available: true,
    rate_limits: { five_hour: { utilization: 64.4, resets_at: '2026-12-27T14:00:00Z' }, seven_day: { utilization: 32, resets_at: null }, seven_day_opus: null, model_scoped: [{ display_name: 'Fable', utilization: 90, resets_at: '2026-12-30T14:00:00Z' }] },
  }, NOW);
  assert.deepEqual(mergeReading(reading, usage, NOW).windows.map((w) => [w.label, w.used]), [['5-hour', 64.4], ['weekly', 32], ['Fable', 90]]);
  assert.equal(readClaudeUsage({ rate_limits_available: false, rate_limits: null }, NOW), null, 'an API key has no plan');
});

test('Codex: a live update names only what changed, and an empty field does not erase what is known', () => {
  const full = readCodexLimits({
    ordinaryUsageAllowed: true, rateLimitsByLimitId: null,
    rateLimits: { limitId: 'codex', primary: { usedPercent: 40, windowDurationMins: 300, resetsAt: seconds(NOW + HOUR) }, secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: seconds(NOW + 90 * HOUR) }, credits: null, rateLimitReachedType: null },
  }, NOW);
  const reading = mergeReading(mergeReading(null, full, NOW), readCodexLimits({ rateLimits: { limitId: 'codex', primary: { usedPercent: 55, windowDurationMins: 300, resetsAt: null }, secondary: null } }, NOW), NOW);
  assert.deepEqual(reading.windows.map((w) => [w.label, w.used, w.resetsAt]), [['5-hour', 55, '2026-12-27T13:00:00.000Z'], ['weekly', 12, '2026-12-31T06:00:00.000Z']]);
  assert.equal(reading.reached, null);

  const spent = readCodexLimits({ ordinaryUsageAllowed: false, rateLimits: { limitId: 'codex', primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: seconds(NOW + HOUR) }, secondary: { usedPercent: 100, windowDurationMins: 10080, resetsAt: seconds(NOW + 20 * HOUR) }, credits: { hasCredits: true, unlimited: false, balance: '5' } } }, NOW);
  assert.equal(spent.reached.label, 'weekly', 'the limit that opens last is the one to wait for');
  assert.equal(spent.credits, true);
});

test('Antigravity: each group of models has its own limits, and an unknown answer gives no reading', () => {
  const answer = (buckets) => JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini models', buckets }] } } });
  const { windows } = readAgyUsage(answer([{ window: '5h', remaining_fraction: 0.25, reset_time: '2026-12-27T13:30:00Z' }, { window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' }]), NOW);
  assert.deepEqual(windows.map((w) => [w.label, w.used, w.resetsAt]), [['Gemini models 5-hour', 75, '2026-12-27T13:30:00.000Z'], ['Gemini models weekly', 0, null]]);
  for (const odd of ['', 'not json', '{}', answer([{ window: '5h', remaining_fraction: 7 }]), answer('x')]) assert.equal(readAgyUsage(odd, NOW), null);
});

test('A reset time that is missing, past or impossible is unknown, never shown', () => {
  const at = (raw, minutes = 300) => resetTime(raw, minutes, NOW);
  assert.equal(at(seconds(NOW + HOUR)), NOW + HOUR);
  assert.equal(at('2026-12-27T13:00:00Z'), NOW + HOUR);
  for (const bad of [undefined, null, '', 'soon', NaN, Infinity, -1, 0, {}, [1], seconds(NOW - 1000), seconds(NOW + 9 * HOUR), NOW + HOUR, 8.64e15, '9999-01-01T00:00:00Z']) {
    assert.equal(at(bad), null, `${String(bad)} is no usable reset time`);
  }
  assert.equal(at(seconds(NOW + 6 * 24 * HOUR), 10_080), NOW + 6 * 24 * HOUR, 'six days are fine for the weekly limit');
  for (const minutes of [null, 0]) assert.equal(at(seconds(NOW + 400 * 24 * HOUR), minutes), null);
});

test('Hostile or broken events add no text, no odd numbers and no unknown keys', () => {
  const evil = '<img src=x onerror=alert(1)>](http://evil) @all **hi** \u0000\u202e'.repeat(50);
  for (const info of [null, 'x', [], 7, { status: evil, rateLimitType: '__proto__', utilization: 0.5 }, { rateLimitType: 'constructor', utilization: '0.9' }, { status: 'allowed', rateLimitType: evil, utilization: 9e99, resetsAt: evil }]) {
    assert.deepEqual(readClaudeEvent(info, NOW)?.windows || [], []);
  }
  assert.equal(readClaudeEvent({ status: 'allowed', rateLimitType: 'five_hour', utilization: -5 }, NOW).windows[0].used, null);
  assert.equal(readClaudeEvent({ status: 'allowed', rateLimitType: 'five_hour', utilization: 9e99 }, NOW).windows[0].used, 100);
  const names = [
    ...readClaudeUsage({ rate_limits_available: true, rate_limits: { model_scoped: [{ display_name: evil, utilization: 3 }, { display_name: { a: 1 }, utilization: 3 }, null] } }, NOW).windows,
    ...readCodexLimits({ rateLimits: { limitId: evil, limitName: evil, primary: { usedPercent: 3, windowDurationMins: 60 } } }, NOW).windows,
  ].map((w) => w.label);
  assert.equal(names.length, 2);
  for (const name of names) assert.match(name, /^[\p{L}\p{N} .+-]{1,40}$/u);
  assert.equal(readCodexLimits({ rateLimits: 'x', rateLimitsByLimitId: [1] }, NOW), null);
});

test('A reading is dropped once its limit has reset, and when a changed clock makes it impossible', () => {
  const reading = mergeReading(null, readClaudeEvent({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: seconds(NOW + HOUR) }, NOW), NOW);
  assert.equal(opensAt(freshReading(reading, NOW + 59 * MIN)), NOW + HOUR);
  assert.equal(freshReading(reading, NOW + HOUR), null);
  assert.equal(freshReading(reading, NOW - 30 * 24 * HOUR), null, 'the clock went back by a month');
  const undated = mergeReading(null, readClaudeEvent({ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.4 }, NOW), NOW);
  assert.ok(freshReading(undated, NOW + 4 * HOUR));
  assert.equal(freshReading(undated, NOW + 5 * HOUR), null, 'without a reset time it lasts as long as its window');
});

test('Agents on one sign-in share a plan; another account folder or an API key is another plan', () => {
  const base = { HOME: '/home/me', USERPROFILE: '/home/me' };
  const agent = (over = {}) => normalizeAgentConfig({ id: 'a', provider: 'claude', ...over }, null);
  const second = path.resolve('/accounts/two');
  assert.equal(accountKey(agent(), base), accountKey(agent({ id: 'b', model: 'opus' }), base));
  assert.equal(accountKey(agent(), base), accountKey(agent({ accountFolder: path.resolve('/home/me/.claude') }), base), 'the usual folder, written out, is the same account');
  assert.notEqual(accountKey(agent(), base), accountKey(agent({ accountFolder: second }), base));
  assert.equal(isSecondAccount(agent(), agent({ accountFolder: second }), base), true);
  assert.equal(isSecondAccount(agent(), agent({ apiKeyEnv: 'ANTHROPIC_API_KEY' }), base), false, 'an API key is paid by use');
  assert.equal(isSecondAccount(agent(), normalizeAgentConfig({ id: 'c', provider: 'codex' }, null), base), false);
  assert.equal(planOf(agent({ apiKeyEnv: 'ANTHROPIC_API_KEY' })), null);
  assert.deepEqual(planOf(normalizeAgentConfig({ id: 'g', provider: 'acp', preset: 'gemini-cli' }, null)).reports, false);
});

test('The account folder is a full path, only where the vendor documents one, and the sign-in command names it', () => {
  const folder = path.resolve('/accounts/work');
  const claude = normalizeAgentConfig({ id: 'a', provider: 'claude', accountFolder: folder, env: { DEBUG: '1' } }, null);
  assert.deepEqual(claude.env, { DEBUG: '1', CLAUDE_CONFIG_DIR: folder });
  const codex = normalizeAgentConfig({ provider: 'codex', accountFolder: folder, id: 'a' }, claude);
  assert.deepEqual(codex.env, { DEBUG: '1', CODEX_HOME: folder });
  assert.deepEqual(normalizeAgentConfig({ id: 'a', accountFolder: '' }, claude).env, { DEBUG: '1' });
  assert.deepEqual(normalizeAgentConfig({ id: 'a', model: 'opus' }, claude).env, claude.env, 'another change leaves it alone');
  assert.throws(() => normalizeAgentConfig({ id: 'a', provider: 'claude', accountFolder: 'work' }, null), /full path/);
  assert.throws(() => normalizeAgentConfig({ id: 'a', provider: 'antigravity', accountFolder: folder }, null), /no separate account folder/);
  assert.ok(signInCommand(claude).includes(folder) && signInCommand(claude).includes('CLAUDE_CONFIG_DIR') && signInCommand(claude).endsWith('claude auth login'));
  assert.equal(signInCommand({ provider: 'claude' }), 'claude auth login');
});

// ---------------- On screen ----------------

const plan = (over = {}) => ({
  name: 'Claude', reports: true, at: new Date(NOW).toISOString(), reached: null, paid: false, waits: [],
  windows: [{ id: 'five_hour', label: '5-hour', used: 62, resetsAt: new Date(NOW + HOUR).toISOString() }, { id: 'seven_day', label: 'weekly', used: 31, resetsAt: new Date(NOW + 60 * HOUR).toISOString() }], ...over,
});
const words = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const inRoom = (plans) => Object.fromEntries(Object.entries(plans).map(([id, p]) => [id, { config: { id }, state: { plan_limits: p } }]));

test('Before sending, one AI shows its plan; among several only the nearly used-up plans are named', () => {
  const near = plan({ windows: [{ id: 'five_hour', label: '5-hour', used: 12, resetsAt: null }, { id: 'seven_day', label: 'weekly', used: 91, resetsAt: null }] });
  const managed = inRoom({ ann: plan(), ben: near, gem: plan({ reports: false, windows: [] }), api: null });
  assert.match(words(renderPlanLines(['ann'], managed, NOW)), new RegExp(`^62% of your 5-hour limit used, resets ${clockTime(NOW + HOUR, NOW)} · weekly 31%$`));
  assert.doesNotMatch(renderPlanLines(['ann'], managed, NOW), /is-near|is-warn/);
  assert.equal(words(renderPlanLines(['ann', 'ben', 'gem', 'api'], managed, NOW)), '@ben: weekly 91%');
  assert.match(renderPlanLines(['ben'], managed, NOW), /is-near/);
  assert.equal(renderPlanLines(['gem'], managed, NOW) + renderPlanLines(['api'], managed, NOW) + renderPlanLines(['gone'], managed, NOW), '');
  assert.equal(words(renderPlanLines(['ann'], managed, NOW + 2 * HOUR)), '31% of your weekly limit used, resets ' + clockTime(NOW + 60 * HOUR, NOW + 2 * HOUR), 'a limit that has reset is no longer shown');
});

test('A used-up plan offers what fits: cancel while it waits, continue when it does not, and a hand-off either way', () => {
  const wait = (over) => plan({ waits: [{ id: 'w1', notice: 7, channel: 'general', status: 'waiting', opensAt: new Date(NOW + HOUR).toISOString(), startAt: new Date(NOW + HOUR + 30_000).toISOString(), messages: 1, ...over }] });
  const shown = (over, now = NOW) => renderLimitWait(7, wait(over), now);
  const acts = (html) => [...html.matchAll(/data-limit-act="(\w+)"|data-recover-thread="(\d+)"/g)].map((m) => m[1] || m[2]);
  assert.match(words(shown({})), /Continues by itself in 1 h 1 min\./);
  assert.deepEqual(acts(shown({})), ['cancel', '7']);
  assert.match(words(shown({ messages: 2 })), /2 messages continue by themselves/);
  assert.match(words(shown({}, NOW + 2 * HOUR)), /^Continues by itself as soon as possible\./);
  assert.deepEqual(acts(shown({ status: 'off' })), ['go', '7']);
  assert.match(words(shown({ status: 'off', opensAt: null, startAt: null })), /^Claude did not say when it resets\. Try again/);
  assert.equal(renderLimitWait(8, wait({}), NOW), '', 'nothing waits for that message');
  assert.equal(renderLimitWait(7, null, NOW), '', 'a teammate gets no plan and no buttons');
});

test('The usage window names every plan once, and says who reports nothing', () => {
  const agents = Object.values(inRoom({ ann: plan(), abe: plan(), gem: plan({ name: 'Gemini CLI', reports: false, windows: [] }), api: null }));
  const text = words(renderPlanTable(agents, NOW));
  assert.equal(text.match(/62%/g).length, 1);
  assert.match(text, /Claude @ann, @abe/);
  assert.match(text, /Gemini CLI @gem Not reported by Gemini CLI/);
  assert.doesNotMatch(text, /@api/);
});

test('Text from a CLI never becomes markup on screen', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const bad = plan({ name: evil, windows: [{ id: evil, label: evil, used: 95, resetsAt: null }], reached: null, waits: [{ id: evil, notice: 7, status: 'off', opensAt: null, startAt: null, messages: 1 }] });
  const managed = inRoom({ ann: bad, ben: plan({ ...bad, reached: { label: evil, opensAt: null } }) });
  for (const html of [renderPlanLines(['ann'], managed, NOW), renderPlanLines(['ann', 'ben'], managed, NOW), renderLimitWait(7, bad, NOW), renderPlanTable(Object.values(managed), NOW)]) {
    assert.ok(html.length > 50);
    assert.doesNotMatch(html, /<img|\sstyle=|\son\w+="/);
  }
});

// ---------------- In the room ----------------

test('A normal turn shows how much is left; it survives a restart and goes away once it has reset', async (t) => {
  const room = await startRoom(t);
  assert.deepEqual((await room.plan('ann')).windows, []);
  const usage = { rate_limits_available: true, rate_limits: { five_hour: { utilization: 63, resets_at: new Date(Date.now() + HOUR).toISOString() }, seven_day: { utilization: 31, resets_at: new Date(Date.now() + 60 * HOUR).toISOString() } } };
  room.limits({ claude: { default: { events: [{ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.62, resetsAt: seconds(Date.now() + HOUR) }], usage } } });
  await room.say('@ann hello');
  const both = await until(async () => { const { windows } = await room.plan('ann'); return windows.length === 2 && windows; }, 'both windows');
  assert.deepEqual(both.map((w) => [w.label, w.used]), [['5-hour', 63], ['weekly', 31]]);
  assert.deepEqual((await room.plan('ann')).waits, []);
  await room.idle('ann');

  await room.hub.close();
  await room.open();
  assert.deepEqual((await room.plan('ann')).windows.map((w) => w.used), [63, 31]);
  room.clock.shift = 2 * HOUR;
  assert.deepEqual((await room.plan('ann')).windows.map((w) => w.label), ['weekly'], 'the 5-hour reading has expired');
  await room.hub.close();
  room.clock.shift = 70 * HOUR;
  await room.open();
  assert.deepEqual((await room.plan('ann')).windows, []);
});

test('A used-up plan is said once, the turn waits, and starts once after the reset', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  const wait = await room.hit('ann', 'write the report');
  await room.idle('ann');
  assert.equal(wait.status, 'waiting');
  const [notice, ...rest] = await room.messages('ann');
  assert.equal(rest.length, 0);
  assert.equal(notice.body, '**Claude has used up its 5-hour limit.**');
  assert.equal(notice.kind, 'chat', 'nothing failed');
  assert.equal(wait.notice, notice.seq);
  assert.equal(notice.meta.limit.opens_at, wait.opensAt);
  assert.ok(Date.parse(wait.startAt) > Date.parse(wait.opensAt), 'it starts a moment after the reset');
  assert.deepEqual((await room.call('GET', '/api/needs-you')).json.paused_agents || [], [], 'it goes on alone, so nobody has to do anything');

  await room.say('@ann and add a chart');
  await until(async () => (await room.plan('ann')).waits[0].messages === 2, 'the second message to join the wait');
  await room.idle('ann');
  assert.equal((await room.messages('ann')).length, 1, 'the second message is not answered with the same sentence again');

  room.limits(open);
  await sleep(250);
  assert.equal((await room.runs('ann')).length, 2, 'nothing starts before the reset');
  room.clock.shift = HOUR + MIN;
  await until(async () => (await room.messages('ann')).length === 3, 'both answers');
  await room.idle('ann');
  await sleep(300);
  assert.equal((await room.runs('ann')).length, 4, 'each message is started once more, and only once');
  assert.deepEqual((await room.messages('ann')).slice(1).map((m) => /write the report|add a chart/.exec(m.body)?.[0]).sort(), ['add a chart', 'write the report']);
  assert.deepEqual((await room.plan('ann')).waits, []);
});

test('Cancel stops the countdown, and the turn can be started by hand later', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  const wait = await room.hit('ann');
  assert.equal((await room.act(wait.id, 'cancel')).status, 200);
  assert.equal((await room.plan('ann')).waits[0].status, 'off');
  room.limits(open);
  room.clock.shift = HOUR + MIN;
  await sleep(300);
  assert.equal((await room.runs('ann')).length, 1);
  assert.equal((await room.act(wait.id, 'go')).status, 200);
  await until(async () => (await room.messages('ann')).length === 2, 'the answer');
  assert.equal((await room.act(wait.id, 'go')).status, 404, 'a second click starts nothing');
  assert.equal((await room.act('wait_nothing', 'cancel')).status, 404);
  assert.equal((await room.act(wait.id, 'sideways')).status, 400);
});

test('Waiting survives a restart, also when the reset passes while the app is closed', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  const before = await room.hit('ann');
  await room.idle('ann');
  await room.hub.close();
  await room.open();
  assert.deepEqual((await room.plan('ann')).waits, [before]);
  await room.hub.close();
  room.limits(open);
  room.clock.shift = 3 * HOUR;
  await room.open();
  await until(async () => (await room.messages('ann')).length === 2, 'the answer after the restart');
  await room.idle('ann');
  await room.hub.close();
  await room.open();
  await sleep(250);
  assert.equal((await room.runs('ann')).length, 2, 'another restart does not start it again');
});

test('A turn that was only queued when the app closed waits again; one that ran is not repeated', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  await room.hit('ann');
  await room.idle('ann');
  const { store } = room.hub.runtime.runner;
  const [row] = store.limitWaits(['waiting']);
  assert.equal(store.claimLimitWait(row.id), true);
  assert.equal(store.claimLimitWait(row.id), false, 'only one caller gets it');
  const run = store.createRun({ agent_id: 'ann', instance_uid: row.instance_uid, channel: 'general', trigger_seq: row.trigger_seq, hop: 0 });
  store.updateLimitWait(row.id, { run_id: run.id });
  await room.hub.close();
  await room.open();
  assert.equal((await room.plan('ann')).waits[0]?.status, 'waiting', 'the queued run was dropped by the restart, so it waits again');

  const again = room.hub.runtime.runner.store;
  again.claimLimitWait(row.id);
  const second = again.createRun({ agent_id: 'ann', instance_uid: row.instance_uid, channel: 'general', trigger_seq: row.trigger_seq, hop: 0 });
  again.updateRun(second.id, { status: 'running' });
  again.updateLimitWait(row.id, { run_id: second.id });
  await room.hub.close();
  await room.open();
  assert.deepEqual((await room.plan('ann')).waits, []);
});

test('Two agents on one plan wait together, and each goes on once', async (t) => {
  const room = await startRoom(t, [{ id: 'ann' }, { id: 'ben' }]);
  room.limits(usedUp());
  await room.hit('ann');
  await room.hit('ben');
  await Promise.all([room.idle('ann'), room.idle('ben')]);
  room.limits(open);
  room.clock.shift = HOUR + MIN;
  await until(async () => (await room.messages('ann')).length === 2 && (await room.messages('ben')).length === 2, 'both answers');
  await sleep(250);
  assert.deepEqual([(await room.runs('ann')).length, (await room.runs('ben')).length], [2, 2]);
});

test('Setting the clock back does not hold a waiting turn longer', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  await room.hit('ann');
  await room.idle('ann');
  await sleep(150);
  room.limits(open);
  room.clock.shift = -3 * HOUR;
  await sleep(200);
  assert.equal((await room.runs('ann')).length, 1);
  room.clock.steadyShift = HOUR + MIN;
  await until(async () => (await room.messages('ann')).length === 2, 'the answer after an hour really passed');
});

test('Without a usable reset time, or with one more than a day away, nothing starts by itself', async (t) => {
  const room = await startRoom(t, ['none', 'past', 'absurd', 'days', 'credits'].map((id) => ({ id, accountFolder: '' })));
  const cases = {
    none: { status: 'rejected', rateLimitType: 'five_hour' },
    past: refusal(-HOUR),
    absurd: refusal(4000 * 24 * HOUR),
    days: refusal(3 * 24 * HOUR, { rateLimitType: 'seven_day' }),
    credits: refusal(HOUR, { errorCode: 'credits_required' }),
  };
  for (const [id, refuse] of Object.entries(cases)) {
    room.hub.runtime.runner.limits.readings.clear();
    room.limits(usedUp(refuse));
    const wait = await room.hit(id);
    await room.idle(id);
    assert.equal(wait.status, 'off', id);
    assert.equal(Boolean(wait.opensAt), id === 'days', id);
  }
  assert.match((await room.messages('days'))[0].body, /weekly limit/);
  room.limits(open);
  room.clock.shift = 5 * HOUR;
  await sleep(250);
  assert.equal((await room.runs('none')).length, 1);
  await room.act((await room.plan('none')).waits[0].id, 'go');
  await until(async () => (await room.messages('none')).length === 2, 'the turn started by hand');
  assert.equal((await room.act((await room.plan('days')).waits[0].id, 'go')).status, 200);
  assert.equal((await room.plan('days')).waits[0].status, 'waiting', 'asked for, it also waits for days');
});

test('A turn that hits the limit again waits again, three times at most, and says so once', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp());
  await room.hit('ann');
  for (let n = 2; n <= 4; n += 1) {
    await room.idle('ann');
    room.clock.shift += 2 * HOUR;
    room.limits(usedUp(refusal(room.clock.shift + HOUR, { rateLimitType: 'seven_day' })));
    await until(async () => (await room.runs('ann')).filter((r) => r.status === 'error').length === n, `try ${n}`);
    assert.doesNotMatch((await room.runs('ann'))[0].model, /synthetic/);
  }
  await until(async () => (await room.plan('ann')).waits[0]?.status === 'off', 'it to give up');
  assert.equal((await room.messages('ann')).length, 1);
});

test('A pause, a stopped agent and a spent daily cap are respected', async (t) => {
  const room = await startRoom(t, [{ id: 'ann' }, { id: 'ben' }]);
  room.limits(usedUp());
  await room.hit('ann');
  await room.hit('ben');
  await room.idle('ben');
  await room.call('POST', '/api/runner/pause');
  await room.call('POST', '/api/runner/agents/ben/interrupt');
  assert.equal((await room.plan('ben')).waits[0].status, 'off', 'stopping an agent also stops its countdown');
  room.limits(open);
  room.clock.shift = HOUR + MIN;
  await sleep(250);
  assert.equal((await room.runs('ann')).length, 1);
  room.hub.runtime.runner.agents.get('ann').config.dailyBudgetUsd = 0.0000001;
  const { store } = room.hub.runtime.runner;
  store.updateRun((await room.runs('ann'))[0].id, { cost_usd: 1 });
  await room.call('POST', '/api/runner/resume');
  await sleep(250);
  assert.equal((await room.runs('ann')).length, 1, 'the daily cap still holds it');
  room.hub.runtime.runner.agents.get('ann').config.dailyBudgetUsd = null;
  await until(async () => (await room.messages('ann')).length === 2, 'the answer');
  assert.equal((await room.runs('ben')).length, 1);
});

test('What was written before the limit is kept, and the next turn is told to go on from there', async (t) => {
  const room = await startRoom(t);
  room.limits(usedUp(refusal(), { partial: 'The first half is done.' }));
  await room.hit('ann', 'long job');
  assert.equal((await room.messages('ann'))[0].body, 'The first half is done.\n\n**Claude has used up its 5-hour limit.**');
  await room.idle('ann');
  room.limits(open);
  room.clock.shift = HOUR + MIN;
  await until(async () => (await room.messages('ann')).length === 2, 'the answer');
  const [first, second] = room.prompts();
  assert.doesNotMatch(first.text, /Go on where you stopped/);
  assert.match(second.text, /Go on where you stopped/);
  assert.match(second.text, /long job/);
});

test('A turn that started by itself stops before paid extra usage; one a person asked for does not', async (t) => {
  const room = await startRoom(t);
  const paid = { claude: { default: { events: [{ status: 'allowed', rateLimitType: 'five_hour', isUsingOverage: true }], slow: true } } };
  room.limits(usedUp());
  await room.hit('ann');
  await room.idle('ann');
  room.limits(paid);
  room.clock.shift = HOUR + MIN;
  const stopped = await until(async () => (await room.messages('ann'))[1], 'the stopped turn');
  assert.match(stopped.body, /Stopped before it cost extra/);
  assert.equal((await room.runs('ann')).at(0).status === 'interrupted' || (await room.runs('ann')).at(-1).status === 'interrupted', true);
  await room.idle('ann');
  assert.equal((await room.plan('ann')).paid, true);
  assert.deepEqual((await room.plan('ann')).waits, []);
  await room.say('@ann go ahead anyway');
  await until(async () => /go ahead anyway/.test((await room.messages('ann'))[2]?.body || ''), 'the answer a person asked for');
});

test('Work can be handed over by hand: its countdown ends, and other threads keep waiting', async (t) => {
  const room = await startRoom(t, [{ id: 'ann' }, { id: 'cody', provider: 'codex' }]);
  room.limits(usedUp());
  const wait = await room.hit('ann', 'write the report');
  await room.say('@ann and water the plants');
  await until(async () => (await room.plan('ann')).waits[0].messages === 2, 'both to wait');
  await room.idle('ann');
  const res = await room.call('POST', '/api/runner/handoff', { channel: 'general', from_agent: 'ann', to_agent: 'cody', reply_to: wait.notice });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  assert.deepEqual((await room.plan('ann')).waits.map((w) => w.messages), [1]);
  room.limits(open);
  room.clock.shift = HOUR + MIN;
  await until(async () => (await room.messages('cody')).length === 1 && (await room.messages('ann')).length === 2, 'both answers');
  await sleep(200);
  assert.match((await room.messages('ann'))[1].body, /water the plants/);
  assert.equal((await room.runs('ann')).length, 3);
});

test('The agent named for it takes over at once, but never one on the same plan or on a second account of that vendor', async (t) => {
  const room = await startRoom(t, [{ id: 'cody', provider: 'codex' }]);
  await room.add({ id: 'same' });
  await room.add({ id: 'second', accountFolder: path.join(room.dir, 'second') });
  await room.add({ id: 'ann', fallbackAgents: ['same', 'second', 'cody'] });
  room.limits(usedUp());
  await room.say('@ann write the tests');
  const said = await until(async () => (await room.messages('system')).find((m) => m.kind === 'handoff'), 'the hand-over');
  assert.match(said.body, /^Claude has used up its 5-hour limit, so @cody takes over from @ann\./);
  await until(async () => (await room.messages('cody')).length === 1, 'cody to answer');
  assert.deepEqual((await room.plan('ann')).waits, []);
  assert.equal((await room.messages('ann')).length, 0, 'the limit is said once');
  assert.deepEqual([(await room.runs('same')).length, (await room.runs('second')).length], [0, 0]);

  room.limits(usedUp(refusal(), { partial: 'Half of the tests are written.' }));
  await room.say('@ann and the docs');
  await until(async () => (await room.messages('cody')).length === 2, 'cody to answer again');
  assert.deepEqual((await room.messages('ann')).map((m) => m.body), ['Half of the tests are written.']);

  await room.call('PATCH', '/api/runner/agents/ann', { fallbackAgents: ['same', 'second'] });
  await room.say('@ann one more');
  assert.equal((await until(async () => (await room.plan('ann')).waits[0], 'ann to wait instead')).status, 'waiting');
  assert.deepEqual([(await room.runs('same')).length, (await room.runs('second')).length], [0, 0]);
});

test('Codex: the limit comes from its own protocol, and it is asked again before the turn starts', async (t) => {
  const room = await startRoom(t, [{ id: 'cody', provider: 'codex' }]);
  const answer = (over = {}, used = 100, inMs = HOUR) => ({
    ordinaryUsageAllowed: used < 100, rateLimitsByLimitId: null, rateLimitResetCredits: null,
    rateLimits: { limitId: 'codex', primary: { usedPercent: used, windowDurationMins: 300, resetsAt: seconds(Date.now() + inMs) }, secondary: { usedPercent: 20, windowDurationMins: 10080, resetsAt: seconds(Date.now() + 80 * HOUR) }, credits: null, rateLimitReachedType: used < 100 ? null : 'rate_limit_reached', ...over },
  });
  room.limits({ codex: { default: { read: answer(), refuse: true } } });
  const wait = await room.hit('cody');
  await room.idle('cody');
  assert.equal(wait.status, 'waiting');
  assert.equal((await room.messages('cody'))[0].body, '**Codex has used up its 5-hour limit.**');

  // The clock says it is time, Codex says it is not: believe Codex.
  room.limits({ codex: { default: { read: answer({}, 100, 4 * HOUR) } } });
  room.clock.shift = HOUR + MIN;
  await until(async () => Date.parse((await room.plan('cody')).waits[0].opensAt) > Date.parse(wait.opensAt), 'the new reset time');
  assert.equal((await room.runs('cody')).length, 1);

  // Bought credits would pay for the turn, so only the person may start it.
  room.limits({ codex: { default: { read: { ...answer({ credits: { hasCredits: true, unlimited: false, balance: '9' }, rateLimitReachedType: null }, 5, 9 * HOUR), ordinaryUsageAllowed: null } } } });
  room.clock.shift = 4 * HOUR + 2 * MIN;
  await until(async () => (await room.plan('cody')).waits[0].status === 'off', 'it to ask the person');
  assert.equal((await room.runs('cody')).length, 1);

  // Asked for by hand, it starts all the same.
  await room.act(wait.id, 'go');
  await until(async () => (await room.messages('cody')).length === 2, 'the answer');
  assert.equal((await room.plan('cody')).windows.find((w) => w.label === 'weekly').used, 20);
});

test('Antigravity is asked with its own command after a turn', async (t) => {
  const room = await startRoom(t, []);
  await room.add({ id: 'agy', provider: 'antigravity', approvalMode: 'auto-edits', command: [process.execPath, path.join(FIXTURES, 'fake-agy.mjs')] });
  room.limits({ agy: { status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini models', buckets: [{ window: '5h', remaining_fraction: 0.4, reset_time: new Date(Date.now() + HOUR).toISOString() }] }] } } } });
  await room.say('@agy hello');
  const { windows } = await until(async () => { const plan = await room.plan('agy'); return plan.windows.length && plan; }, 'the reading');
  assert.deepEqual([windows[0].label, windows[0].used], ['Gemini models 5-hour', 60]);
});

test('Two accounts of one vendor never mix: folder, sign-in, sessions and limits', async (t) => {
  const room = await startRoom(t, [{ id: 'home' }]);
  const work = path.join(room.dir, 'work');
  await room.add({ id: 'work', accountFolder: work });
  assert.ok(fs.statSync(work).isDirectory(), 'Codex refuses a missing folder, so it is made');
  const missing = await room.call('POST', '/api/runner/agents', { id: 'lost', provider: 'claude', command: CLI.claude, accountFolder: path.join(room.dir, 'no', 'where') });
  assert.equal(missing.status, 400);
  room.limits({ claude: { default: { events: [{ status: 'allowed', rateLimitType: 'five_hour', utilization: 0.1 }] }, work: { refuse: refusal() } } });
  await Promise.all([room.say('@home hello'), room.say('@work hello')]);
  await until(async () => (await room.plan('work')).waits.length === 1, 'work to hit its limit');
  await until(async () => (await room.plan('home')).windows.length === 1, 'home to report');
  assert.deepEqual(room.prompts().map((p) => p.account).sort(), ['default', 'work']);
  const [home, other] = [await room.plan('home'), await room.plan('work')];
  assert.deepEqual([home.windows[0].used, home.reached, other.windows[0].used, other.reached.label], [10, null, 100, '5-hour']);

  // Moving an agent to the other account leaves its old session and its old reading behind.
  const { store, agents } = room.hub.runtime.runner;
  await Promise.all([room.idle('home'), room.idle('work')]);
  assert.ok(store.getSession(agents.get('home').config.uid, 'general'));
  assert.equal((await room.call('PATCH', '/api/runner/agents/home', { accountFolder: work })).status, 200);
  assert.equal(store.getSession(agents.get('home').config.uid, 'general'), null);
  assert.equal((await room.plan('home')).reached.label, '5-hour', 'it now shares the plan of that folder');
});

test('Two Codex accounts work at the same time; two agents on one account take turns', async (t) => {
  const room = await startRoom(t, [{ id: 'one', provider: 'codex' }, { id: 'too', provider: 'codex' }]);
  await room.add({ id: 'other', provider: 'codex', accountFolder: path.join(room.dir, 'other') });
  const spans = async (ids) => {
    await Promise.all(ids.map((id) => room.say(`@${id} SLOW`)));
    return Promise.all(ids.map((id) => until(async () => /window=(\d+)-(\d+)/.exec((await room.messages(id)).at(-1)?.body || '')?.slice(1).map(Number), `${id} to answer`)));
  };
  const overlap = ([a, b]) => a[0] < b[1] && b[0] < a[1];
  assert.equal(overlap(await spans(['one', 'other'])), true);
  await Promise.all([room.idle('one'), room.idle('other')]);
  await room.say('@one SLOW again');
  const [too] = await spans(['too']);
  const again = await until(async () => (await room.messages('one')).length === 2 && /window=(\d+)-(\d+)/.exec((await room.messages('one'))[1].body), 'one to answer again');
  assert.equal(overlap([too, again.slice(1).map(Number)]), false);
});

test('A teammate does not see how much of the owner’s plan is left', async () => {
  const { teammateView } = await import('../src/teammate-view.mjs');
  const view = { closed: new Set(), closedRooms: () => [], roomExists: () => true, roomOfRun: () => null };
  assert.equal(teammateView({ agents: [{ state: { status: 'idle', plan_limits: { windows: [{ used: 62 }] } } }] }, view).agents[0].state.plan_limits, null);
});
