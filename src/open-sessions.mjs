// AI sessions the owner runs in windows of their own, and what waits for them there.
//
//   A Claude Code session asks through its PermissionRequest hook. The hook is held open while Claude Code shows the
//   same question in its window: whoever answers first, there or here, counts.
//   Claude Code writes one small file per open window (<config folder>/sessions/<process id>.json) that says whether it
//   works, waits or is done. Only that file is opened, read only. Files of other kinds in that folder never are.
import crypto from 'node:crypto';
import { constants } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { PAST_SESSION_APPS } from './past-sessions.mjs';
import { redactSecrets } from './public/assets/redact.js';
import { MAX_SHOWN, restOf, wantsOf } from './public/assets/wants.js';
import { protectedReason } from './runners/protected.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WINDOW_FILE = /^\d{1,10}\.json$/;
const WINDOW_FILE_BYTES = 64 * 1024;
const MAX_HELD = 40;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAX_SEEN = 300;

const str = (v) => (typeof v === 'string' ? v : '');
const shown = (v, max) => { const s = redactSecrets(str(v)).trim(); return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s; };
const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch (err) { return err.code === 'EPERM'; } };
const folderOf = (cwd) => str(cwd).replace(/[\\/]+$/, '').split(/[\\/]/).pop() || '';

/** The question a reply ends with, or ''. The choices may be listed below it. */
export function askedAtEnd(text) {
  const lines = str(text).split('\n').map((l) => l.trim()).filter(Boolean);
  const asks = (l) => /[?？؟]["'”’»)\]*_`~\s]*$/.test(l);
  let at = lines.length - 1;
  while (at > 0 && lines.length - at <= 8 && !asks(lines[at]) && /^(?:[-*•]|\(?(?:\d{1,2}|[a-z])[.)])\s/i.test(lines[at])) at -= 1;
  return at >= 0 && asks(lines[at]) ? shown(lines[at], 400) : '';
}

const clean = (v) => redactSecrets(str(v)).trim();

/** What a session wants, in the fields a person can judge it by. Secrets in it are not shown. `cut`: there is more, so nobody says yes to it here. */
function askOf(tool, input, cwd) {
  const i = input && typeof input === 'object' ? input : {};
  if (tool === 'AskUserQuestion') {
    const questions = (Array.isArray(i.questions) ? i.questions : []).map((q) => ({
      header: clean(q?.header), question: clean(q?.question), multiSelect: q?.multiSelect === true,
      options: (Array.isArray(q?.options) ? q.options : []).map((o) => ({ label: clean(o?.label), description: clean(o?.description), preview: redactSecrets(str(o?.preview)).trimEnd() })).filter((o) => o.label),
    }));
    const cut = !questions.length || questions.length > 8 || JSON.stringify(questions).length > MAX_SHOWN;
    return { kind: 'question', cut, questions: cut ? questions.slice(0, 4).map((q) => ({ ...q, question: shown(q.question, 600), options: [] })) : questions };
  }
  if (tool === 'ExitPlanMode') {
    const plan = clean(i.plan), more = redactSecrets(restOf(i, ['plan', 'planFilePath']).join('\n'));
    return { kind: 'plan', plan: plan.slice(0, MAX_SHOWN), more: more.slice(0, MAX_SHOWN), cut: !plan || plan.length + more.length > MAX_SHOWN };
  }
  const place = (file) => { const inside = cwd ? path.relative(cwd, file) : '..'; return inside.startsWith('..') || path.isAbsolute(inside) ? file : inside; };
  return { kind: 'permission', tool_name: shown(tool, 200), protected: protectedReason(tool, i), ...wantsOf(input, { place }) };
}

/**
 * @param past createPastSessions(): finds a conversation and says how it ends. Without it no window is looked at.
 * @param canAnswer (config folder) => boolean, whether the questions of the Claude Code account with that folder come here
 * @param store { load: () => string[], save: (ids) => void }, what the owner put off
 */
export function createOpenSessions({
  past, canAnswer = () => false, store = { load: () => [], save() {} }, changed = () => {}, notify = () => {}, watched = () => false,
  alive = isAlive, now = Date.now, showAfterMs = 8000, idleMs = 60_000, holdMs = 12 * HOUR, lookMs = 4000, codexMs = 60_000,
}) {
  const held = new Map();
  const endings = new Map();
  const folders = new Map(); // where each account of Claude Code keeps its settings
  let seen = null;
  const putOff = () => { seen ??= new Set(store.load()); return seen; };
  let closed = false;
  let rows = [];
  let looked = -Infinity;
  let looking = null;
  let open = [];
  let codexRows = [];
  let codexLooked = -Infinity;

  // ---------------- Windows ----------------

  /** Null when the file is gone, too large, or half written: the next look gets it. */
  async function windowFile(file) {
    const handle = await fsp.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)).catch(() => null);
    try {
      const st = await handle?.stat();
      return st?.isFile() && st.size <= WINDOW_FILE_BYTES ? JSON.parse(await handle.readFile('utf8')) : null;
    } catch { return null; } finally { await handle?.close(); }
  }

  /** Every Claude Code window that is open now. */
  async function windows() {
    const out = [];
    for (const { dir, home } of past ? await past.places('claude') : []) {
      folders.set(home, dir);
      const folder = path.join(dir, 'sessions');
      if (!(await fsp.lstat(folder).catch(() => null))?.isDirectory()) continue;
      for (const f of await fsp.readdir(folder, { withFileTypes: true }).catch(() => [])) {
        if (!f.isFile() || !WINDOW_FILE.test(f.name)) continue;
        const w = await windowFile(path.join(folder, f.name));
        if (!w || !UUID.test(w.sessionId) || !Number.isInteger(w.pid) || w.pid <= 0 || `${w.pid}.json` !== f.name || !alive(w.pid)) continue;
        out.push({
          home, session_id: w.sessionId.toLowerCase(), cwd: str(w.cwd), name: str(w.name), status: str(w.status),
          since: Number(w.statusUpdatedAt) || 0,
          theirs: w.kind === 'interactive' && !/^sdk-/.test(str(w.entrypoint)), // else a program runs it, and answers for it
        });
      }
    }
    return out;
  }

  async function endingOf(w) {
    const key = `claude.${w.session_id}.${w.home}`;
    const cached = endings.get(key);
    if (cached?.since === w.since) return cached.ending;
    const ending = await past.ending(key, w.cwd).catch(() => null);
    if (endings.size > 200) endings.clear();
    endings.set(key, { since: w.since, ending });
    return ending;
  }

  const rowOf = (w, more) => ({ app: PAST_SESSION_APPS.claude, provider: 'claude', name: shown(w.name, 80), folder: shown(folderOf(w.cwd), 80), at: new Date(w.since).toISOString(), ...more });

  /** Whether a window went on after it asked. It says "waiting" from the moment it asks until it has its answer. */
  const wentOn = (h, w) => Boolean(w.status) && (w.status !== 'waiting' || w.since > h.at + 5000);

  async function look() {
    open = await windows();
    for (const h of [...held.values()]) {
      const w = open.find((one) => one.session_id === h.session_id);
      h.missed = w ? 0 : h.missed + 1;
      if (w ? !w.theirs || ((h.waited || h.visible) && wentOn(h, w)) : h.waited && h.missed > 1) h.finish(); // answered in its window, or that window is gone
      else if (w?.status === 'waiting') h.waited = true;
    }
    const next = [];
    for (const w of open) {
      const age = now() - w.since;
      if (!w.theirs || age > DAY || [...held.values()].some((h) => h.session_id === w.session_id)) continue;
      if (w.status === 'waiting' && age >= showAfterMs) {
        // Claude Code writes down what it asked only once it has the answer, so this row cannot say it.
        next.push(rowOf(w, { id: `window:${w.session_id}:${w.since}`, kind: 'window', home: w.home }));
      } else if (w.status === 'idle' && age >= idleMs) {
        const said = saidRow(await endingOf(w), `claude.${w.session_id}.${w.home}`, true);
        if (said) next.push(rowOf(w, { ...said, name: shown(w.name, 80) || said.name }));
      }
    }
    if (past && now() - codexLooked >= codexMs) {
      codexLooked = now();
      codexRows = [];
      // Codex does not say which windows are open, so only what it asked a short while ago counts.
      for (const s of await past.touchedSince('codex', now() - 2 * HOUR).catch(() => [])) {
        if (now() - s.mtimeMs < idleMs) continue;
        const said = saidRow(await past.ending(s.key).catch(() => null), s.key, false);
        if (said) codexRows.push({ app: PAST_SESSION_APPS.codex, provider: 'codex', at: new Date(s.mtimeMs).toISOString(), ...said });
      }
    }
    const before = JSON.stringify(rows);
    rows = [...next, ...codexRows].filter((r) => !putOff().has(r.id));
    looked = now();
    if (JSON.stringify(rows) !== before && !closed) changed();
  }

  /** A reply that ends with a question nobody answered yet. */
  function saidRow(ending, key, windowOpen) {
    const question = ending?.last && ending.role === 'assistant' ? shown(ending.asked, 400) || askedAtEnd(ending.text) : '';
    if (!question) return null;
    const id = `said:${crypto.createHash('sha256').update(`${key}\n${ending.at}\n${question}`).digest('hex').slice(0, 24)}`;
    return { id, kind: 'said', key, question, name: shown(ending.title, 80), folder: shown(ending.folder, 80), window_open: windowOpen };
  }

  const lookOnce = () => { looking ??= look().catch(() => {}).finally(() => { looking = null; }); return looking; };
  const timer = setInterval(() => { if (!closed && (held.size || watched())) void lookOnce(); }, lookMs);
  timer.unref?.();

  // ---------------- Questions that can be answered here ----------------

  /** Holds a question until somebody answers it here. An empty answer leaves it to the window. */
  async function ask(p, { signal } = {}) {
    const session_id = str(p?.session_id).toLowerCase();
    if (closed || held.size >= MAX_HELD || !UUID.test(session_id) || !str(p.tool_name) || signal?.aborted) return {};
    return new Promise((resolve) => {
      const id = `open_${crypto.randomUUID().slice(0, 12)}`;
      const timers = [];
      const h = {
        id, session_id, at: now(), cwd: str(p.cwd), tool: p.tool_name, input: p.tool_input && typeof p.tool_input === 'object' ? p.tool_input : {}, waited: false, visible: false, missed: 0,
        row: { id, app: PAST_SESSION_APPS.claude, provider: 'claude', name: '', folder: shown(folderOf(p.cwd), 80), at: new Date(now()).toISOString(), ...askOf(p.tool_name, p.tool_input, str(p.cwd)) },
        finish(answer = {}) {
          if (!held.delete(id)) return;
          timers.forEach(clearTimeout);
          signal?.removeEventListener('abort', gone);
          resolve(answer);
          if (h.visible && !closed) changed();
        },
      };
      const gone = () => h.finish();
      signal?.addEventListener('abort', gone, { once: true });
      held.set(id, h);
      // Whoever sits at the window answers there within seconds. Only what stays open is worth a call.
      timers.push(setTimeout(async () => {
        await lookOnce();
        const w = (await windows().catch(() => [])).find((one) => one.session_id === session_id);
        if (!held.has(id)) return;
        if (w && wentOn(h, w)) return h.finish();
        if (w) h.row.name = shown(w.name, 80);
        h.visible = true;
        changed();
        notify(h.row);
      }, showAfterMs), setTimeout(gone, holdMs));
      timers.forEach((t) => t.unref?.());
    });
  }

  /** Another hook of the same session: it went on, so the question was answered in its window. */
  function settle(p) {
    const session_id = str(p?.session_id).toLowerCase();
    const event = str(p?.hook_event_name);
    for (const h of [...held.values()]) {
      if (h.session_id !== session_id) continue;
      if (['Stop', 'UserPromptSubmit', 'SessionEnd'].includes(event) && !p.agent_id) h.finish();
      else if (event.startsWith('PostToolUse') && p.tool_name === h.tool && h.tool !== 'AskUserQuestion' && JSON.stringify(p.tool_input) === JSON.stringify(h.input)) h.finish();
      else if (event.startsWith('PostToolUse') && p.tool_name === h.tool && h.tool === 'AskUserQuestion' && JSON.stringify(p.tool_input?.questions) === JSON.stringify(h.input.questions)) h.finish();
    }
  }

  /** The owner's answer. Returns what was asked and where, or null when the question is not open any more. `seen` says that a window with that session and folder is open. */
  async function answer(id, { decision, answers, note = '' }) {
    if (held.get(id)?.visible) await lookOnce();
    const h = held.get(id);
    if (!h?.visible || (decision === 'allow' && h.row.cut)) return null;
    const say = (d) => h.finish({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: d } });
    if (decision !== 'allow') {
      say({ behavior: 'deny', message: note ? `The owner said no: ${note}` : h.row.kind === 'question' ? 'The owner skipped this question. Go on without an answer, or ask in another way.' : 'The owner said no.' });
    } else if (h.row.kind === 'question') {
      const asked = Array.isArray(h.input.questions) ? h.input.questions : [];
      const given = Object.fromEntries(asked.map((q, i) => [str(q?.question), str(answers?.[i]).trim().slice(0, 4000)]).filter(([q, a]) => q && a));
      if (!Object.keys(given).length) return null;
      say({ behavior: 'allow', updatedInput: { ...h.input, answers: given } });
    } else say({ behavior: 'allow' });
    return { kind: h.row.kind, questions: h.input.questions, cwd: h.cwd, seen: open.some((w) => w.session_id === h.session_id && w.cwd === h.cwd) };
  }

  return {
    ask, settle, answer,
    held: () => [...held.values()].filter((h) => h.visible).map((h) => h.row),
    /** What waits in windows on this computer without having asked here. */
    async waiting() {
      if (now() - looked > lookMs / 2) await lookOnce();
      return rows.map((r) => (r.kind === 'window' ? { ...r, can_turn_on: !canAnswer(folders.get(r.home)) } : r));
    },
    /** Not again, until that session says something new. `off` false takes that back. */
    async later(id, off = true) {
      const list = putOff();
      if (off ? !rows.some((r) => r.id === id) : !list.delete(id)) return false;
      if (off) list.add(id);
      while (list.size > MAX_SEEN) list.delete(list.values().next().value);
      store.save([...list]);
      if (off) { rows = rows.filter((r) => r.id !== id); changed(); } else await lookOnce();
      return true;
    },
    /** The config folders of Claude Code's accounts by their names here. */
    folders: async () => new Map(past ? (await past.places('claude')).map((p) => [p.home, p.dir]) : []),
    /** Whether a conversation is open in a window right now, so nobody else writes into it. */
    isOpen: async (session_id) => (await windows().catch(() => [])).some((w) => w.session_id === str(session_id).toLowerCase()),
    close() {
      clearInterval(timer);
      closed = true;
      for (const h of [...held.values()]) h.finish();
    },
  };
}
