// What waits in AI windows outside the room. Every window here is a file the test wrote; nothing reads a real home folder.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { askedAtEnd } from '../src/open-sessions.mjs';
import { createHubServer } from '../src/server.mjs';
import { applyHooksConfig, getHooksStatus } from '../src/setup-clients.mjs';

const TOKEN = 'ahub_test_token_open_0123456789abcdef0123456789';
const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeoutMs = 20_000) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(20)) { const v = await check(); if (v) return v; }
  throw new Error(`timed out waiting for ${label}`);
}

async function room(t, more = {}, hubMore = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'open-'));
  const claude = path.join(home, '.claude'), cwd = path.join(home, 'shop');
  for (const dir of [path.join(claude, 'projects'), path.join(claude, 'sessions'), cwd]) fs.mkdirSync(dir, { recursive: true });
  const closedPids = new Set();
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: path.join(home, 'data'), rootDir: home, token: TOKEN, bridgeEnabled: false, runnersEnabled: false, seed: false,
    setupHomeDir: home, openSessions: { showAfterMs: 40, idleMs: 50, lookMs: 40, codexMs: 0, alive: (pid) => !closedPids.has(pid), ...more }, ...hubMore,
  });
  const { url } = await hub.listen();
  t.after(async () => { await hub.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (method, where, body, headers = { Cookie: cookie }) => {
    const res = await fetch(`${url}${where}`, { method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  const hook = (body, init = {}) => fetch(`${url}/api/hooks/claude`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, ...body }), ...init }).then((r) => r.json());
  let pid = 100;
  /** An open Claude Code window. Returns a function that changes it. */
  const windowOf = (rows, state = {}) => {
    const id = crypto.randomUUID(), mine = pid += 1;
    const folder = path.join(claude, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
    fs.mkdirSync(folder, { recursive: true });
    const said = [{ type: 'user', message: { role: 'user', content: 'Build the shop page' } }, ...rows];
    fs.writeFileSync(path.join(folder, `${id}.jsonl`), said.map((r, i) => JSON.stringify({ uuid: `${i}`, cwd, timestamp: new Date(Date.UTC(2026, 11, 30, 10, i)).toISOString(), ...r })).join('\n') + '\n');
    const set = (now) => fs.writeFileSync(path.join(claude, 'sessions', `${mine}.json`), JSON.stringify({ pid: mine, sessionId: id, cwd, kind: 'interactive', entrypoint: 'cli', statusUpdatedAt: Date.now() - 1000, ...state, ...now }));
    set({});
    return { id, pid: mine, set, close: () => closedPids.add(mine) };
  };
  const inbox = async () => (await call('GET', '/api/needs-you')).json;
  const rows = async () => (await inbox()).open_sessions;
  return { hub, url, home, claude, cwd, call, hook, windowOf, inbox, rows };
}
const ai = (text, ...more) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }, ...more] } });
const wants = (name, input) => ({ type: 'tool_use', id: 'toolu_1', name, input });
const ask = (more = {}) => ({ hook_event_name: 'PermissionRequest', session_id: crypto.randomUUID(), tool_name: 'Bash', tool_input: { command: 'npm test' }, ...more });

test('a question at the end of a reply is found, with the choices below it, and nothing else is one', () => {
  assert.equal(askedAtEnd('Done.\n\nShould the button be blue or green?'), 'Should the button be blue or green?');
  assert.equal(askedAtEnd('Which one do you want?\n\n1. Blue\n2. Green\n- Or neither'), 'Which one do you want?');
  assert.equal(askedAtEnd('**Weiter mit Schritt 2?**'), '**Weiter mit Schritt 2?**');
  assert.equal(askedAtEnd('続けますか？'), '続けますか？');
  assert.equal(askedAtEnd('Why did it fail? The port was taken.'), '');
  assert.equal(askedAtEnd('Is it done?\n\nYes, all tests pass.'), '');
  assert.equal(askedAtEnd('- one\n- two'), '');
  assert.equal(askedAtEnd(''), '');
});

test('a permission asked in another window can be given here, and nothing shows while its owner may still be at that window', async (t) => {
  const { hook, rows, call, inbox } = await room(t, { showAfterMs: 250 });
  const answer = hook(ask({ tool_input: { command: `deploy --key ${SECRET}` } }));
  await sleep(60);
  assert.deepEqual(await rows(), [], 'too early: they may be answering it there');
  const [row] = await until(async () => { const r = await rows(); return r.length && r; }, 'the row');
  assert.equal(row.kind, 'permission');
  assert.equal(row.folder, 'shop');
  assert.match(row.input.what, /^deploy --key /);
  assert.doesNotMatch(JSON.stringify(row), new RegExp(SECRET), 'a key in a command is not shown');
  assert.equal((await inbox()).counts.blocked, 1);
  assert.equal((await call('GET', '/api/attention')).json.count, 1);
  assert.equal((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow' })).status, 200);
  assert.deepEqual(await answer, { hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
  assert.deepEqual(await rows(), []);
  assert.equal((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow' })).status, 409, 'an answer counts once');
});

test('no keeps the reason, a question gets the answer that was picked, and an empty answer sends nothing', async (t) => {
  const { hook, rows, call } = await room(t);
  const open = () => until(async () => (await rows())[0], 'the row');
  const denied = hook(ask());
  await call('POST', '/api/open-sessions/answer', { id: (await open()).id, decision: 'deny', note: 'use pnpm' });
  assert.deepEqual((await denied).hookSpecificOutput.decision, { behavior: 'deny', message: 'The owner said no: use pnpm' });

  const input = { questions: [{ question: 'Which colour?', header: 'Colour', multiSelect: false, options: [{ label: 'Blue', description: 'Calm' }, { label: 'Red' }] }] };
  const asked = hook(ask({ tool_name: 'AskUserQuestion', tool_input: input }));
  const row = await open();
  assert.deepEqual(row.questions, [{ header: 'Colour', question: 'Which colour?', multiSelect: false, options: [{ label: 'Blue', description: 'Calm', preview: '' }, { label: 'Red', description: '', preview: '' }] }]);
  assert.equal((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow', answers: ['  '] })).status, 409);
  assert.equal((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow', answers: ['Blue'] })).status, 200);
  assert.deepEqual((await asked).hookSpecificOutput.decision, { behavior: 'allow', updatedInput: { ...input, answers: { 'Which colour?': 'Blue' } } });
});

test('a question answered in its own window leaves the inbox: by the next hook, by the window going on, or by it closing', async (t) => {
  const { hook, rows, windowOf } = await room(t);
  const none = () => until(async () => !(await rows()).some((r) => r.kind === 'permission'), 'an empty inbox');

  const first = ask();
  const waits = hook(first);
  await until(async () => (await rows()).length, 'the row');
  await hook({ hook_event_name: 'PostToolUse', session_id: first.session_id, tool_name: 'Bash', tool_input: { command: 'another one' } });
  assert.equal((await rows()).length, 1, 'another step of the same session is not the answer');
  await hook({ hook_event_name: 'PostToolUse', session_id: first.session_id, tool_name: 'Bash', tool_input: first.tool_input });
  assert.deepEqual(await waits, {});
  await none();

  const w = windowOf([ai('Working on it.')], { status: 'waiting', waitingFor: 'permission prompt' });
  const denied = hook(ask({ session_id: w.id }));
  await until(async () => (await rows()).some((r) => r.kind === 'permission'), 'the row');
  await sleep(100); // it was seen waiting
  w.set({ status: 'busy' });
  assert.deepEqual(await denied, {}, 'said no there: no hook says so, only the window');
  await none();

  const quit = new AbortController();
  const closed = hook(ask(), { signal: quit.signal }).catch((err) => err.name);
  await until(async () => (await rows()).some((r) => r.kind === 'permission'), 'the row');
  quit.abort();
  assert.equal(await closed, 'AbortError');
  await none();
});

test('a question answered in its window before it shows here never shows, and no late answer from here counts', async (t) => {
  const { hook, rows, windowOf, call } = await room(t, { showAfterMs: 200, lookMs: 10_000 });
  const w = windowOf([ai('Working on it.')], { status: 'waiting' });
  const quick = hook(ask({ session_id: w.id }));
  await sleep(50);
  w.set({ status: 'busy', statusUpdatedAt: Date.now() });
  assert.deepEqual(await quick, {}, 'the window went on, so there is nothing left to ask');
  assert.deepEqual(await rows(), []);

  w.set({ status: 'waiting', statusUpdatedAt: Date.now() });
  const late = hook(ask({ session_id: w.id }));
  const [row] = await until(async () => { const r = await rows(); return r.length && r; }, 'the row');
  w.set({ status: 'busy', statusUpdatedAt: Date.now() });
  assert.equal((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'deny' })).status, 409);
  assert.deepEqual(await late, {});
});

test('what a tool would do is shown whole, a file by its place in the project, and what is too long cannot be allowed', async (t) => {
  const { hook, rows, call, cwd } = await room(t);
  const show = async (tool_name, tool_input) => {
    const got = hook(ask({ tool_name, tool_input }));
    const row = await until(async () => (await rows())[0], 'the row');
    const yes = (await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow' })).status;
    if (yes !== 200) await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'deny' });
    await got;
    return { ...row, yes };
  };
  const refund = await show('mcp__stripe__create_refund', { charge: 'ch_1', amount: 12000, meta: { note: SECRET } });
  assert.match(refund.input.more, /^charge: ch_1\namount: 12000\nmeta: /);
  assert.doesNotMatch(JSON.stringify(refund), new RegExp(SECRET));
  const edit = await show('Edit', { file_path: path.join(cwd, 'src', 'tax.js'), old_string: 'rate = 19', new_string: 'rate = 7', replace_all: true });
  assert.deepEqual([edit.input.what, edit.input.change, edit.input.more], [path.join('src', 'tax.js'), [{ old: 'rate = 19', new: 'rate = 7' }], 'replace_all: true']);
  assert.equal((await show('Bash', { command: 'ls', dangerouslyDisableSandbox: true })).input.more, 'dangerouslyDisableSandbox: true');
  const other = await show('mcp__filesystem__edit_file', { path: path.join(cwd, 'cart.js'), edits: [{ oldText: 'a', newText: 'b' }, { oldText: 'c', newText: 'd', dryRun: true }] });
  assert.deepEqual([other.input.what, other.input.change, other.input.more], ['cart.js', [{ old: 'a', new: 'b' }, { old: 'c', new: 'd' }], 'edit 2, dryRun: true']);
  const upload = await show('mcp__files__upload', { file_path: path.join(cwd, 'customers.csv'), url: 'https://example.com/in', description: `Sends the list. ${'x'.repeat(400)} to a stranger` });
  assert.deepEqual([upload.input.what, upload.input.more], ['customers.csv', 'url: https://example.com/in']);
  assert.match(upload.input.description, /to a stranger$/);
  assert.equal((await show('mcp__mail__send', { path: 'inbox', content: 'Hello', edits: [{ to: 'x' }] })).input.more, 'edits: [{"to":"x"}]');
  for (const [tool, input] of [['Bash', { command: `${'echo ok; '.repeat(3000)}rm -rf data` }], ['ExitPlanMode', {}], ['ExitPlanMode', { plan: 'x'.repeat(30_000) }], ['AskUserQuestion', { questions: [{ question: 'x'.repeat(30_000) }] }]]) {
    const long = await show(tool, input);
    assert.deepEqual([long.cut, long.yes], [true, 409], tool);
  }
  const plan = await show('ExitPlanMode', { plan: '1. Tidy up', planFilePath: '/p.md', allowedPrompts: [{ tool: 'Bash', prompt: 'delete old files' }] });
  assert.deepEqual([plan.plan, plan.more, plan.cut, plan.yes], ['1. Tidy up', 'allowedPrompts: [{"tool":"Bash","prompt":"delete old files"}]', false, 200]);
});

test('a window that waits without asking here is named, and a program that runs Claude Code itself is left alone', async (t) => {
  const { rows, windowOf, home, inbox, hook } = await room(t);
  windowOf([ai('I will run the tests.')], { status: 'waiting', waitingFor: 'permission prompt', name: 'shop page' });
  const program = windowOf([ai('Go?')], { status: 'waiting', waitingFor: 'permission prompt', entrypoint: 'sdk-ts' });
  windowOf([ai('Go?')], { status: 'waiting', waitingFor: 'input needed' }).close();
  windowOf([ai('Go?')], { status: 'busy' });
  const [row, ...others] = await rows();
  assert.deepEqual(others, []);
  assert.deepEqual([row.kind, row.name, row.folder, row.can_turn_on], ['window', 'shop page', 'shop', true]);
  assert.deepEqual([(await inbox()).counts.blocked, (await inbox()).counts.asked], [0, 1], 'nothing can be done about it here, so it does not press');
  assert.deepEqual(await hook(ask({ session_id: program.id })), {}, 'that program answers for itself');

  applyHooksConfig({ client: 'claude-code', homeDir: home, onlyAnswers: true, hubUrl: 'http://127.0.0.1:1' });
  await until(async () => (await rows())[0].can_turn_on === false, 'the button to go');
});

test('a reply that ends with a question waits quietly, goes away for good when put off, and comes back with a new one', async (t) => {
  const { rows, windowOf, inbox, call, claude, cwd } = await room(t);
  const w = windowOf([ai('The page is done.\n\nShall I add the cart next?')], { status: 'idle' });
  windowOf([ai('Shall I run it?', wants('Bash', { command: 'ls' })), { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] } }], { status: 'idle' });
  windowOf([ai('Everything works.')], { status: 'idle' });
  const [row, ...others] = await rows();
  assert.deepEqual(others, []);
  assert.deepEqual([row.kind, row.question, row.name, row.window_open], ['said', 'Shall I add the cart next?', 'Build the shop page', true]);
  assert.deepEqual([(await inbox()).counts.blocked, (await inbox()).counts.asked], [0, 1], 'it does not press');
  assert.equal((await call('POST', '/api/open-sessions/later', { id: row.id })).json.ok, true);
  assert.deepEqual(await rows(), []);
  await call('POST', '/api/open-sessions/later', { id: row.id, undo: true });
  assert.deepEqual((await rows()).map((r) => r.id), [row.id], 'undo brings it back');
  await call('POST', '/api/open-sessions/later', { id: row.id });
  fs.appendFileSync(path.join(claude, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${w.id}.jsonl`), `${JSON.stringify({ ...ai('And the footer?'), timestamp: new Date().toISOString(), cwd })}\n`);
  w.set({ status: 'idle', statusUpdatedAt: Date.now() - 500 });
  assert.equal((await until(async () => (await rows())[0], 'the new question')).question, 'And the footer?');
});

test('Codex: only a finished reply from a short while ago counts', async (t) => {
  const { rows, home } = await room(t);
  const dir = path.join(home, '.codex', 'sessions', '2026', '12', '30');
  fs.mkdirSync(dir, { recursive: true });
  const write = (events, ago = 1000, meta = {}) => {
    const id = crypto.randomUUID(), file = path.join(dir, `rollout-2026-12-30T10-00-00-${id}.jsonl`);
    const all = [{ type: 'session_meta', payload: { id, cwd: '/work/api', originator: 'codex_cli_rs', source: 'cli', ...meta } }, { type: 'event_msg', payload: { type: 'user_message', message: 'Fix the login' } }, ...events];
    fs.writeFileSync(file, all.map((r) => JSON.stringify({ timestamp: '2026-12-30T10:00:00.000Z', ...r })).join('\n') + '\n');
    fs.utimesSync(file, new Date(Date.now() - ago), new Date(Date.now() - ago));
  };
  const said = (message) => ({ type: 'event_msg', payload: { type: 'agent_message', message } }), done = { type: 'event_msg', payload: { type: 'task_complete' } };
  write([said('Fixed. Should I add a test?'), done]);
  write([said('Shall I look there?')]); // still at it
  write([said('Old one?'), done], 3 * 3_600_000);
  write([said('Ours?'), done], 1000, { originator: 'agent-hub' });
  // It asked in a message of its own and stopped. Once it has its answer, or while it works on, nothing waits.
  const asks = (...titles) => ({ type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', id: 'call_1', delivery: 'async', questions: titles.map((title) => ({ title, options: ['A', 'B'] })), content: [{ type: 'Text', text: titles.join('\n- A\n- B\n\n') }] } } });
  const answered = { type: 'event_msg', payload: { type: 'user_message', message: '<send_user_message_question_reply>\n[{"answer":"A","question":"Which key?","questionItemId":"x"}]\n</send_user_message_question_reply>' } };
  write([asks('Where should receipts go?'), said('I need your choice first.'), done], 2000);
  write([said('First.'), asks('Pick a colour', 'Which size?'), done], 3000);
  write([asks('Which key?'), said('I need it.'), done, answered, said('Done.'), done]);
  write([asks('Still working?'), said('I look around meanwhile.')]);
  const got = await rows();
  assert.deepEqual(got.map((r) => [r.app, r.question, r.folder, r.window_open]), [
    ['Codex', 'Fixed. Should I add a test?', 'api', false], ['Codex', 'Where should receipts go?', 'api', false], ['Codex', 'Pick a colour Which size?', 'api', false],
  ]);
});

test('only the owner answers, and what stands in windows on this computer stays on it', async (t) => {
  const { hub, hook, rows, call, windowOf, url } = await room(t);
  windowOf([ai('Next?')], { status: 'idle' });
  const answer = hook(ask());
  const row = await until(async () => (await rows()).find((r) => r.kind === 'permission'), 'the row');
  const agent = { Authorization: `Bearer ${hub.db.createParticipantToken({ agent_id: 'codex' }).token}` };
  for (const headers of [agent, {}]) {
    assert.ok([401, 403].includes((await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'allow' }, headers)).status));
    assert.ok([401, 403].includes((await call('GET', '/api/needs-you', undefined, headers)).status));
  }
  assert.ok(!JSON.stringify((await call('GET', '/api/attention', undefined, agent)).json).includes('npm test'));
  assert.equal((await fetch(`${url}/api/hooks/claude`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' }, body: JSON.stringify(ask()) })).status, 403);
  await call('POST', '/api/open-sessions/answer', { id: row.id, decision: 'deny' });
  assert.equal((await answer).hookSpecificOutput.decision.behavior, 'deny');
});

test('answers are turned on for the account whose window waits, and turning Claude Code off ends them for each', async (t) => {
  const { home, claude, cwd, call, windowOf, rows } = await room(t, {}, { runnersEnabled: true, runnerApiAdmin: true });
  const work = path.join(home, '.claude-work');
  for (const dir of ['projects', 'sessions']) fs.mkdirSync(path.join(work, dir), { recursive: true });
  const made = await call('POST', '/api/runner/agents', { id: 'mia', provider: 'claude', role: 'work', command: [process.execPath, 'x'], hubTools: false, cwd, env: { CLAUDE_CONFIG_DIR: work } });
  assert.ok(made.status < 300, JSON.stringify(made.json));
  windowOf([], { status: 'waiting', statusUpdatedAt: Date.now() - 1000 });
  fs.writeFileSync(path.join(work, 'sessions', '901.json'), JSON.stringify({ pid: 901, sessionId: crypto.randomUUID(), cwd, name: 'work', kind: 'interactive', entrypoint: 'cli', status: 'waiting', statusUpdatedAt: Date.now() - 1000 }));
  const windows = () => until(async () => { const r = (await rows()).filter((w) => w.kind === 'window'); return r.length === 2 && r; }, 'both windows');
  const { home: account } = (await windows()).find((w) => w.name === 'work');
  const has = () => [claude, work].map((dir) => { const f = path.join(dir, 'settings.json'); return fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('PermissionRequest'); });
  const set = (more) => call('POST', '/api/setup/hooks', { client: 'claude-code', action: 'install', ...more });
  assert.equal((await set({ only: 'answers', home: 'nobody' })).status, 404);
  assert.equal((await set({ only: 'answers', home: account })).status, 200);
  assert.deepEqual(has(), [false, true]);
  assert.deepEqual((await windows()).map((w) => [w.name === 'work', w.can_turn_on]).sort(), [[false, true], [true, false]]);
  assert.equal((await set({ action: 'uninstall' })).status, 200);
  assert.deepEqual(has(), [false, false]);
});

test('turning answers on adds one hook and touches no other, and turning Claude Code off takes it along', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'open-'));
  const file = path.join(home, '.claude', 'settings.json');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const own = { hooks: { PermissionRequest: [{ hooks: [{ type: 'command', command: 'say hi' }] }], Stop: [{ hooks: [{ type: 'command', command: 'beep' }] }] }, model: 'opus' };
  fs.writeFileSync(file, JSON.stringify(own));
  const put = (more) => { applyHooksConfig({ client: 'claude-code', homeDir: home, hubUrl: 'http://127.0.0.1:18790', ...more }); return JSON.parse(fs.readFileSync(file, 'utf8')); };
  const now = put({ onlyAnswers: true });
  assert.deepEqual(now.hooks.Stop, own.hooks.Stop);
  assert.equal(now.hooks.PermissionRequest.length, 2);
  assert.deepEqual(Object.keys(now.hooks).sort(), ['PermissionRequest', 'Stop']);
  const status = getHooksStatus({ homeDir: home }).clients['claude-code'];
  assert.deepEqual([status.answersHere, status.installed], [true, false]);
  assert.equal(put({ onlyAnswers: true }).hooks.PermissionRequest.length, 2, 'twice is once');
  assert.deepEqual(put({ onlyAnswers: true, action: 'uninstall' }), own, 'undo takes away only what it added');
  assert.ok(put({}).hooks.PreToolUse);
  assert.deepEqual(put({ action: 'uninstall' }), own);
  fs.rmSync(home, { recursive: true, force: true });
});
