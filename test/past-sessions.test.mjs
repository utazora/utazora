// Conversations from the owner's other apps. Every file here is written by the test; nothing reads a real home folder.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { createPastSessions, folderName, sessionHomes } from '../src/past-sessions.mjs';
import { createThreadLibrary, pastSessionRow } from '../src/public/assets/thread-library.js';
import { renderMessageFeed, renderMissionCard } from '../src/public/assets/views.js';
import { createHubServer } from '../src/server.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const TOKEN = 'ahub_test_token_past_0123456789abcdef0123456789';

const SECRET = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123';
const tmp = () => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'past-')));
const drop = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
const jsonl = (rows) => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n') + '\n';
const stamp = (file, ms) => fs.utimesSync(file, new Date(ms), new Date(ms));

/** Lines the way Claude Code writes them: each names the one before it. */
function claudeRows(cwd, parts, base = {}) {
  let parent = null;
  return parts.map((part, i) => {
    if (typeof part === 'string') return part;
    const { type, content, ...rest } = part;
    const row = {
      parentUuid: parent, isSidechain: false, cwd, type, uuid: crypto.randomUUID(),
      timestamp: new Date(Date.UTC(2026, 4, 1, 10, i)).toISOString(),
      ...(content !== undefined ? { message: { role: type, content } } : {}), ...base, ...rest,
    };
    parent = row.uuid;
    return row;
  });
}
const user = (content, rest = {}) => ({ type: 'user', content, ...rest });
const ai = (content, rest = {}) => ({ type: 'assistant', content: typeof content === 'string' ? [{ type: 'text', text: content }] : content, ...rest });

function writeClaude(dir, cwd, rows, { id = crypto.randomUUID(), at } = {}) {
  const folder = path.join(dir, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-').slice(0, 120));
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${id}.jsonl`);
  fs.writeFileSync(file, jsonl(rows));
  if (at) stamp(file, at);
  return { id, file };
}

function writeCodex(dir, cwd, rows, { id = crypto.randomUUID(), rollout = '', at, zst = false, meta = {} } = {}) {
  const folder = path.join(dir, 'sessions', '2026', '05', '02');
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `rollout-2026-05-02T09-00-00-${id}${rollout ? `_${rollout}` : ''}.jsonl${zst ? '.zst' : ''}`);
  const text = jsonl([{ timestamp: '2026-05-02T09:00:00.000Z', type: 'session_meta', payload: { id, cwd, originator: 'codex_cli_rs', source: 'cli', ...meta } }, ...rows]);
  fs.writeFileSync(file, zst ? zlib.zstdCompressSync(Buffer.from(text)) : text);
  if (at) stamp(file, at);
  return { id, file };
}
const item = (role, text) => ({ timestamp: '2026-05-02T09:01:00.000Z', type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
const event = (type, message) => ({ timestamp: '2026-05-02T09:01:00.000Z', type: 'event_msg', payload: { type, message } });

const library = (...homes) => createPastSessions({ homes: () => homes });
const everything = async (lib, opts = {}) => {
  const all = [];
  for (let after = '', i = 0; i < 500; i += 1) {
    const page = await lib.search({ ...opts, after });
    all.push(...page.sessions);
    if (!page.next) return all;
    after = page.next;
  }
  throw new Error('the list never ended');
};

test('both apps are listed newest first, with a plain title, the folder and the app', async () => {
  const home = tmp();
  try {
    const claude = path.join(home, 'c'), codex = path.join(home, 'x');
    const now = Date.now();
    writeClaude(claude, 'C:\\work\\shop', claudeRows('C:\\work\\shop', [user('Fix the   checkout\nbutton'), ai('Done.')]), { at: now - 3000 });
    writeClaude(claude, '/home/me/blog', [...claudeRows('/home/me/blog', [user('hello'), ai('hi')]), { type: 'ai-title', aiTitle: 'Written title' }, { type: 'custom-title', customTitle: 'My own name' }], { at: now - 1000 });
    const named = writeCodex(codex, 'D:\\Ünï cødé\\my app (1)\\', [
      item('user', '<environment_context>\n<cwd>D:\\x</cwd>\n</environment_context>'), item('user', 'first words'), event('user_message', 'first words'), item('assistant', 'ok'),
    ], { at: now - 2000 });
    fs.writeFileSync(path.join(codex, 'session_index.jsonl'), jsonl([{ id: named.id, thread_name: 'Old name' }, 'broken', { id: named.id, thread_name: 'Payment page' }]));
    const lib = library({ provider: 'claude', dir: claude }, { provider: 'codex', dir: codex });
    const rows = await everything(lib);
    assert.deepEqual(rows.map((r) => [r.provider, r.title, r.folder]), [
      ['claude', 'My own name', 'blog'], ['codex', 'Payment page', 'my app (1)'], ['claude', 'Fix the checkout button', 'shop'],
    ]);
    assert.deepEqual(await lib.apps(), ['claude', 'codex']);
    assert.ok(rows.every((r) => !JSON.stringify({ ...r, cwd: '' }).includes(home)), 'no path of the session file is given out');
  } finally { drop(home); }
});

test('sessions nobody had in person stay out of the list', async () => {
  const home = tmp();
  try {
    const cwd = '/p';
    writeClaude(home, cwd, claudeRows(cwd, [user('a helper of Claude'), ai('x')], { isSidechain: true }));
    writeClaude(home, cwd, claudeRows(cwd, [user('from a script'), ai('x')], { entrypoint: 'sdk-cli' }));
    writeClaude(home, cwd, claudeRows(cwd, [user('Others in the room: @cx.\n\nNew message for you:\n[#1] me: hi'), ai('x')]));
    writeClaude(home, cwd, claudeRows(cwd, [user('<local-command-stdout>only noise</local-command-stdout>')]));
    writeClaude(home, cwd, []);
    fs.writeFileSync(path.join(home, 'projects', '-p', 'agent-1.jsonl'), jsonl(claudeRows(cwd, [user('agent file')])));
    for (const meta of [{ source: 'exec' }, { source: 'mcp' }, { source: { subagent: 'review' } }, { source: { internal: 'x' } }, { originator: 'agent-hub', source: 'vscode' }]) {
      writeCodex(home, cwd, [item('user', 'not a person'), item('assistant', 'x')], { meta });
    }
    writeCodex(home, cwd, [item('user', 'a person'), item('assistant', 'x')], { meta: { source: 'vscode' } });
    const lib = library({ provider: 'claude', dir: home }, { provider: 'codex', dir: home });
    assert.deepEqual((await everything(lib)).map((r) => r.title), ['a person']);
  } finally { drop(home); }
});

test('a Claude conversation reads as questions and answers, with one line per tool and secrets masked', async () => {
  const home = tmp();
  try {
    const cwd = 'E:\\p';
    const rows = claudeRows(cwd, [
      user('<command-name>/review</command-name><command-args>the login page</command-args>'),
      user('<b>Why</b> does it fail? <script>alert(1)</script><system-reminder>hidden</system-reminder>'),
      ai([{ type: 'thinking', thinking: 'private thought' }, { type: 'text', text: `I will look. Key ${SECRET}` }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: `curl -H ${SECRET}\nhttps://x` } }]),
      user([{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'huge output' }]),
      '{"type":"user","uuid":"cut off half way',
      { type: 'something-new', payload: 7 },
      ai([{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'a.js' } }]),
      user([{ type: 'tool_result', tool_use_id: 't2', content: 'file body' }]),
      ai('Found it.'),
      user([{ type: 'text', text: 'And this?' }, { type: 'image', source: { data: 'AAAA' } }]),
      ai('That too.'),
      user('note to self', { isMeta: true }),
    ]);
    const { id } = writeClaude(home, cwd, rows);
    const lib = library({ provider: 'claude', dir: home });
    const [row] = await everything(lib);
    const got = await lib.read(row.key);
    assert.equal(got.session_id, id);
    assert.deepEqual(got.messages.map((m) => m.role), ['user', 'user', 'assistant', 'user', 'assistant']);
    assert.equal(got.messages[0].text, '/review the login page');
    assert.equal(got.messages[1].text, '<b>Why</b> does it fail? <script>alert(1)</script>');
    assert.match(got.messages[2].text, /^I will look\. Key \[redacted sk-a…\]\n\nFound it\.$/);
    assert.deepEqual(got.messages[2].tools.map((t) => [t.name, t.status]), [['Bash', 'error'], ['Read', 'done']]);
    assert.ok(got.messages[2].tools.every((t) => !t.summary.includes('\n')));
    assert.equal(got.messages[3].text, 'And this?\n\n(picture)');
    const all = JSON.stringify(got);
    for (const never of [SECRET, 'private thought', 'huge output', 'file body', 'note to self', 'hidden']) assert.ok(!all.includes(never), never);
  } finally { drop(home); }
});

test('rewound attempts are left out, and what came before a compaction is kept', async () => {
  const home = tmp();
  try {
    const rows = claudeRows('/p', [user('one'), ai('answer one'), user('wrong turn'), ai('wrong answer'), user('two'), ai('answer two')]);
    rows[4].parentUuid = rows[1].uuid;
    const cut = { type: 'system', subtype: 'compact_boundary', uuid: crypto.randomUUID(), parentUuid: null, logicalParentUuid: rows[5].uuid };
    const after = claudeRows('/p', [user('This session is being continued: summary', { isCompactSummary: true }), ai('answer three')]);
    after[0].parentUuid = cut.uuid;
    writeClaude(home, '/p', [...rows, cut, ...after]);
    const lib = library({ provider: 'claude', dir: home });
    const got = await lib.read((await everything(lib))[0].key);
    assert.deepEqual(got.messages.map((m) => m.text), ['one', 'answer one', 'two', 'answer two\n\nanswer three']);
  } finally { drop(home); }
});

test('a Codex thread reads without its hidden notes, doubles or undone turns', async () => {
  const home = tmp();
  try {
    const { id } = writeCodex(home, '/p', [
      item('developer', 'be nice'), item('user', '# AGENTS.md instructions for /p\nrules'), item('user', '<environment_context>x</environment_context>'),
      item('user', '# Context from my IDE setup:\nfiles\n## My request for Codex:\nBuild it'), event('user_message', 'Build it'),
      event('agent_message', 'On it.'), item('assistant', 'On it.'),
      { type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c1', arguments: JSON.stringify({ command: ['npm', 'test'] }) } },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: 'x', metadata: { exit_code: 2 } }) } },
      { type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', call_id: 'c2', input: '*** Begin Patch\n*** Update File: src/a.js\n+x' } },
      { type: 'response_item', payload: { type: 'reasoning', summary: [{ text: 'secret thinking' }] } },
      item('assistant', 'Built.'), event('agent_message', 'Built.'),
      item('user', 'undo me'), event('user_message', 'undo me'), item('assistant', 'undone answer'),
      { type: 'event_msg', payload: { type: 'thread_rolled_back', num_turns: 1 } },
      item('user', '<div>go on</div>'), event('user_message', '<div>go on</div>'), item('assistant', 'Sure.'), 'not json', { type: 'brand_new', payload: {} },
      { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', id: 'call_9', delivery: 'async', questions: [{ title: 'Which?', options: ['A', 'B'] }], content: [{ type: 'Text', text: 'Which?\n- A\n- B' }] } } },
      item('user', '<send_user_message_question_reply>\n[{"answer":"B, but <b>small</b>","question":"Which?","questionItemId":"[1]"}]\n</send_user_message_question_reply>'), item('assistant', 'B then.'),
    ]);
    const lib = library({ provider: 'codex', dir: home });
    const got = await lib.read((await everything(lib))[0].key);
    assert.equal(got.session_id, id);
    assert.deepEqual(got.messages.map((m) => [m.role, m.text]), [
      ['user', 'Build it'], ['assistant', 'On it.\n\nBuilt.'], ['user', '<div>go on</div>'], ['assistant', 'Sure.\n\nWhich?\n- A\n- B'], ['user', 'B, but <b>small</b>'], ['assistant', 'B then.'],
    ]);
    assert.deepEqual(got.messages[1].tools, [{ name: 'shell', summary: 'npm test', status: 'error' }, { name: 'apply_patch', summary: 'src/a.js', status: 'done' }]);
  } finally { drop(home); }
});

test('a branched Codex thread includes the part it shares, and packed files are read', { skip: !zlib.zstdCompressSync }, async () => {
  const home = tmp();
  try {
    const old = writeCodex(home, '/p', [item('user', 'shared question'), item('assistant', 'shared answer'), item('user', 'only in the first')], { at: Date.now() - 60_000 });
    const text = fs.readFileSync(old.file, 'utf8');
    writeCodex(home, '/p', [item('user', 'branch question'), item('assistant', 'branch answer')], {
      zst: true, meta: { history_base: { thread_id: old.id, end_byte_offset: Buffer.byteLength(text.slice(0, text.indexOf('only in the first'))) - 60 } },
    });
    const lib = library({ provider: 'codex', dir: home });
    const [row] = await everything(lib);
    assert.equal(row.title, 'branch question');
    assert.deepEqual((await lib.read(row.key)).messages.map((m) => m.text), ['shared question', 'shared answer', 'branch question', 'branch answer']);
  } finally { drop(home); }
});

test('search looks through titles, folders and what was said, not through tool output', async () => {
  const home = tmp();
  try {
    writeClaude(home, 'E:\\Shop', claudeRows('E:\\Shop', [
      user('Start here'), ai(`The "Quoted" path is C:\\Temp\\Ünïcode, key ${SECRET}`), user([{ type: 'tool_result', tool_use_id: 'x', content: 'needle-in-output' }]), ai('End'),
    ]));
    writeClaude(home, 'E:\\Other', claudeRows('E:\\Other', [user('Something else'), ai('Nothing')]));
    const lib = library({ provider: 'claude', dir: home });
    const titles = async (q) => (await everything(lib, { q })).map((r) => r.title);
    assert.deepEqual(await titles('START'), ['Start here']);
    assert.deepEqual(await titles('shop end'), ['Start here'], 'the folder and a reply together');
    assert.deepEqual(await titles('"quoted" c:\\temp\\ünïcode'), ['Start here']);
    assert.deepEqual(await titles('needle-in-output'), []);
    assert.deepEqual(await titles('nowhere'), []);
    const [hit] = await everything(lib, { q: 'quoted' });
    assert.match(hit.snippet, /The "Quoted" path/);
    assert.ok(!hit.snippet.includes(SECRET));
  } finally { drop(home); }
});

test('thousands of sessions: a page opens only the files it shows', async () => {
  const home = tmp();
  try {
    const folder = path.join(home, 'projects', '-p');
    fs.mkdirSync(folder, { recursive: true });
    const base = Date.now() - 10_000_000;
    for (let i = 0; i < 2000; i += 1) {
      const file = path.join(folder, `${crypto.randomUUID()}.jsonl`);
      fs.writeFileSync(file, `{"type":"user","uuid":"u${i}","parentUuid":null,"cwd":"/p","message":{"role":"user","content":"Session ${i}"}}\n`);
      stamp(file, base + i * 1000);
    }
    const opened = [];
    const realOpen = fs.promises.open;
    fs.promises.open = (file, ...rest) => { opened.push(file); return realOpen(file, ...rest); };
    try {
      const lib = library({ provider: 'claude', dir: home });
      assert.deepEqual(await lib.apps(), ['claude']);
      assert.equal(opened.length, 0, 'asking whether there is anything opens nothing');
      const first = await lib.search({ limit: 30 });
      assert.deepEqual([first.sessions[0].title, first.sessions[29].title], ['Session 1999', 'Session 1970']);
      assert.ok(opened.length < 100, `opened ${opened.length} files for one page`);
      const second = await lib.search({ limit: 30, after: first.next });
      assert.equal(second.sessions[0].title, 'Session 1969');
      const all = await everything(lib, { limit: 100 });
      assert.equal(new Set(all.map((r) => r.key)).size, 2000);
      assert.deepEqual((await everything(lib, { q: 'session 17' })).filter((r) => r.title === 'Session 17').length, 1);
      const cut = await lib.search({ q: 'nowhere', budgetMs: -1 });
      assert.ok(cut.next && !cut.sessions.length, 'a search out of time says where to go on');
    } finally { fs.promises.open = realOpen; }
  } finally { drop(home); }
});

test('a huge file with an endless line is read in pieces', async () => {
  const home = tmp();
  try {
    const rows = claudeRows('/p', [user('Big one'), ai('Before'), ai('After the big line')]);
    const { file } = writeClaude(home, '/p', rows.slice(0, 2));
    const noise = JSON.stringify({ type: 'attachment', data: 'x'.repeat(1024 * 1024) });
    const fd = fs.openSync(file, 'a');
    for (let i = 0; i < 60; i += 1) fs.writeSync(fd, `${noise}\n`);
    fs.writeSync(fd, '{"type":"user","message":{"content":"');
    for (let i = 0; i < 40; i += 1) fs.writeSync(fd, 'y'.repeat(1024 * 1024));
    fs.writeSync(fd, `"}}\n${JSON.stringify(rows[2])}`);
    fs.closeSync(fd);
    const lib = library({ provider: 'claude', dir: home });
    const [row] = await everything(lib);
    assert.equal(row.title, 'Big one');
    const before = process.memoryUsage().rss;
    let peak = before;
    const watch = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 5);
    const got = await lib.read(row.key);
    clearInterval(watch);
    assert.deepEqual(got.messages.map((m) => m.text), ['Big one', 'Before\n\nAfter the big line']);
    assert.ok(peak - before < 400 * 1024 * 1024, `grew by ${Math.round((peak - before) / 1048576)} MB`);
    assert.equal((await everything(lib, { q: 'after the big' })).length, 1);
  } finally { drop(home); }
});

test('links out of the folder are not followed and other files are never opened', async () => {
  const home = tmp(), outside = tmp();
  try {
    writeClaude(home, '/p', claudeRows('/p', [user('mine'), ai('x')]));
    const away = writeClaude(outside, '/q', claudeRows('/q', [user('not mine'), ai('x')]));
    fs.symlinkSync(path.dirname(away.file), path.join(home, 'projects', '-linked'), 'junction');
    try { fs.symlinkSync(away.file, path.join(home, 'projects', '-p', `${crypto.randomUUID()}.jsonl`), 'file'); } catch { /* Windows without the right to make file links */ }
    for (const name of ['.credentials.json', 'auth.json', 'settings.json', 'history.jsonl']) fs.writeFileSync(path.join(home, name), SECRET);
    const opened = [];
    const real = { open: fs.promises.open, readFile: fs.promises.readFile };
    fs.promises.open = (file, ...rest) => { opened.push(path.basename(String(file))); return real.open(file, ...rest); };
    fs.promises.readFile = (file, ...rest) => { opened.push(path.basename(String(file))); return real.readFile(file, ...rest); };
    try {
      const lib = library({ provider: 'claude', dir: home }, { provider: 'codex', dir: home });
      const rows = await everything(lib);
      assert.deepEqual(rows.map((r) => r.title), ['mine']);
      await lib.read(rows[0].key);
      await everything(lib, { q: 'not mine' });
      for (const bad of ['', '../../x', `claude.${away.id}.000000000000`, { key: 1 }]) assert.equal(await lib.read(bad), null);
      assert.ok(opened.length && opened.every((f) => /^[0-9a-f-]{36}\.jsonl$/.test(f)), opened.join());
    } finally { Object.assign(fs.promises, real); }
    drop(path.join(home, 'projects', '-linked'));
    fs.renameSync(path.join(home, 'projects'), path.join(outside, 'moved'));
    fs.symlinkSync(path.join(outside, 'moved'), path.join(home, 'projects'), 'junction');
    assert.deepEqual(await everything(library({ provider: 'claude', dir: home })), [], 'the sessions folder itself is a link');
  } finally { drop(home); drop(outside); }
});

test('the config folders come from the environment and from each AI, without doubles', async () => {
  const at = (...p) => path.resolve(...p);
  assert.deepEqual(sessionHomes({ env: {}, homeDir: '/h' }), [{ provider: 'claude', dir: at('/h', '.claude') }, { provider: 'codex', dir: at('/h', '.codex') }]);
  assert.deepEqual(
    sessionHomes({ env: { CLAUDE_CONFIG_DIR: '/one', CODEX_HOME: '/cx' }, homeDir: '/h', agents: [{ env: { CLAUDE_CONFIG_DIR: '/two' } }, {}] }).map((h) => h.dir),
    [at('/one'), at('/cx'), at('/two')],
  );
  const one = tmp(), two = tmp();
  try {
    const id = crypto.randomUUID();
    writeClaude(one, '/p', claudeRows('/p', [user('in one'), ai('x')]), { id, at: Date.now() - 1000 });
    writeClaude(two, '/p', claudeRows('/p', [user('in two'), ai('x')]), { id });
    const lib = library({ provider: 'claude', dir: one }, { provider: 'claude', dir: two }, { provider: 'claude', dir: path.join(one, '.') }, { provider: 'codex', dir: path.join(one, 'gone') });
    const rows = await everything(lib);
    assert.deepEqual(rows.map((r) => r.title), ['in two', 'in one']);
    assert.notEqual(rows[0].key, rows[1].key);
    assert.equal((await lib.read(rows[1].key)).messages[0].text, 'in one');
  } finally { drop(one); drop(two); }
  assert.deepEqual(['C:\\a\\b\\', '\\\\?\\D:\\x y', '\\\\server\\share\\ü', '/home/me/app', 'C:\\', ''].map(folderName), ['b', 'x y', 'ü', 'app', 'C:', '']);
});

// ---------------- In the room ----------------

async function startRoom(home, { env = {}, ...extra } = {}) {
  const dataDir = path.join(home, 'data'), rootDir = path.join(home, 'root');
  for (const d of [dataDir, rootDir]) fs.mkdirSync(d, { recursive: true });
  const runnerEnv = { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: path.join(home, 'c'), CODEX_HOME: path.join(home, 'x'), ...env };
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, rootDir, token: TOKEN, seed: true, bridgeEnabled: false, runnerApiAdmin: true, autoWakeEnabled: false, runnerEnv, ...extra,
  });
  const { url } = await hub.listen();
  const send = (method, p, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request(`${url}${p}`, { method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, json, text, headers: res.headers }); });
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  const login = await send('POST', '/api/auth/login', { token: TOKEN });
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  const owner = (method, p, body, headers = {}) => send(method, p, body, { Cookie: cookie, ...headers });
  const messages = async (channel) => (await owner('GET', `/api/messages?channel=${encodeURIComponent(channel)}&limit=200&mark_read=false`)).json.messages;
  const until = async (find, what) => {
    for (let i = 0; i < 300; i += 1) {
      const got = await find();
      if (got) return got;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`timed out waiting for ${what}`);
  };
  return {
    hub, url, send, owner, cookie, messages, until,
    addAi: async (config) => {
      const kind = config.provider === 'codex' ? 'fake-codex.mjs' : 'fake-claude.mjs';
      const made = await owner('POST', '/api/runner/agents', { command: [process.execPath, fixture(kind)], hubTools: false, ...config });
      assert.equal(made.status, 201, made.text);
      return made.json.agent;
    },
    ask: async (channel, to, body) => {
      const before = (await messages(channel)).at(-1).seq;
      const posted = await owner('POST', '/api/messages', { channel, sender: 'human', to: [to], body });
      assert.equal(posted.status, 201, posted.text);
      return until(async () => (await messages(channel)).find((m) => m.seq > before && m.sender === to), `an answer from ${to}`);
    },
    list: async (q = '') => (await owner('GET', `/api/past-sessions?q=${encodeURIComponent(q)}`)).json.sessions,
    continueWith: (key, more = {}) => owner('POST', '/api/past-sessions/continue', { key, ...more }),
  };
}
const logged = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);

test('only the owner, on this computer, can list or open them', async () => {
  const home = tmp();
  writeClaude(path.join(home, 'c'), '/p', claudeRows('/p', [user('Private plan'), ai('Private answer')]));
  const room = await startRoom(home, { allowedOrigins: ['http://192.168.7.7:9999'] });
  try {
    const [row] = await room.list();
    assert.equal(row.title, 'Private plan');
    const invited = await room.owner('POST', '/api/invites', { handle: 'jane' });
    const ai1 = await room.owner('POST', '/api/tokens', { agent_id: 'outside' });
    const others = {
      'an invited teammate': { 'X-Invite-Token': invited.json.raw_token },
      'a teammate by cookie': { Cookie: `${room.cookie.split('=')[0]}_invite=${invited.json.raw_token}` },
      'the room token (scripts, connected AIs)': { Authorization: `Bearer ${TOKEN}` },
      'a phone through the tunnel': { Cookie: room.cookie, 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' },
      'the owner on the home network': { Cookie: room.cookie, Host: '192.168.7.7:9999' },
      'an AI with its own token': { Authorization: `Bearer ${ai1.json.token || ai1.json.raw_token}` },
    };
    for (const [who, headers] of Object.entries(others)) assert.equal((await room.send('GET', '/api/channels', undefined, headers)).status, 200, `${who} is let in elsewhere`);
    others['nobody signed in'] = {};
    others['another website'] = { Cookie: room.cookie, Origin: 'https://evil.example' };
    for (const [who, headers] of Object.entries(others)) {
      for (const [method, p, body] of [['GET', '/api/past-sessions'], ['GET', '/api/past-sessions?q=private'], ['GET', '/api/past-sessions/apps'], ['POST', '/api/past-sessions/continue', { key: row.key }]]) {
        const got = await room.send(method, p, body, headers);
        assert.ok([401, 403].includes(got.status), `${who}: ${method} ${p} gave ${got.status}`);
        assert.ok(!/Private/.test(got.text), who);
      }
    }
    const tools = await room.send('POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { Authorization: `Bearer ${TOKEN}`, Accept: 'application/json, text/event-stream' });
    assert.ok(!/past.session/i.test(tools.text), 'no tool offers them to a connected AI');
    assert.equal(room.hub.db.listChannelOrigins().length, 0);
    assert.equal((await room.owner('GET', '/api/config/public')).json.thisComputer, true);
    assert.equal((await room.owner('GET', '/api/config/public', undefined, { 'X-Forwarded-For': '203.0.113.9' })).json.thisComputer, false);
  } finally { await room.hub.close(); drop(home); }
});

test('Continue here makes one room with what was said, and opens the same one the next time', async () => {
  const home = tmp();
  writeClaude(path.join(home, 'c'), 'E:\\My shop', [...claudeRows('E:\\My shop', [
    user(`Fix the <b>checkout</b> @claude, key ${SECRET}`), ai([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'npm test' } }]), ai('**Fixed.**'), user('Thanks @everyone'), ai('Welcome.'),
  ]), { type: 'custom-title', customTitle: 'Checkout: über-fix!' }]);
  const room = await startRoom(home);
  try {
    const jane = (await room.owner('POST', '/api/invites', { handle: 'jane' })).json.raw_token;
    const [row] = await room.list();
    assert.equal(row.room, null);
    const offered = async () => (await room.owner('GET', '/api/past-sessions/apps')).json.apps;
    assert.deepEqual(await offered(), ['Claude Code']);
    const [first, twice] = await Promise.all([room.continueWith(row.key), room.continueWith(row.key)]);
    assert.deepEqual([first.status, twice.status].sort(), [200, 201]);
    assert.equal(first.json.channel.name, twice.json.channel.name);
    const name = first.json.channel.name;
    assert.deepEqual(await offered(), [], 'offered on the first run only');
    assert.equal(name, 'checkout-uber-fix');
    assert.equal(first.json.channel.topic, 'Continued from Claude Code · E:\\My shop');
    const said = await room.messages(name);
    assert.deepEqual(said.map((m) => [m.sender, m.body]), [
      ['human', 'Fix the <b>checkout</b> @claude, key [redacted sk-a…]'], ['claude', 'Looking.\n\n**Fixed.**'], ['human', 'Thanks @everyone'], ['claude', 'Welcome.'],
    ]);
    assert.deepEqual(said[1].meta.timeline, [{ type: 'tool', name: 'Bash', summary: 'npm test', status: 'done' }]);
    assert.equal(said[0].created_at, '2026-05-01T10:00:00.000Z');
    assert.ok(said.every((m) => !m.delivered_to?.length && !m.mentions?.length), 'nothing old is delivered or calls anyone');
    assert.equal((await room.owner('POST', '/api/channels/unread', { read: {} })).json.unread[name] || 0, 0);
    const threads = (await room.owner('GET', '/api/threads?filter=recent')).json.threads.filter((t) => t.channel === name);
    assert.deepEqual(threads.map((t) => t.replies), [3], 'one entry in Threads');

    await room.owner('PATCH', `/api/channels/${name}`, { archived: true });
    await room.owner('PATCH', `/api/channels/${name}`, { name: 'renamed' }).then((r) => assert.equal(r.status, 200, r.text));
    const again = await room.continueWith(row.key);
    assert.deepEqual([again.status, again.json.channel.name, again.json.channel.archived], [200, 'renamed', false]);
    assert.equal((await room.list())[0].room, 'renamed');
    assert.equal((await room.messages('renamed')).length, 4);

    // A teammate, invited before or after, gets in only when the owner adds them.
    const sam = (await room.owner('POST', '/api/invites', { handle: 'sam' })).json.raw_token;
    for (const [who, token] of [['jane', jane], ['sam', sam]]) {
      const teammate = (p) => room.send('GET', p, undefined, { 'X-Invite-Token': token });
      assert.equal((await teammate('/api/messages?channel=renamed')).status, 403, who);
      for (const p of ['/api/channels', '/api/messages?channel=all', '/api/overview']) assert.ok(!/renamed|checkout/i.test((await teammate(p)).text), `${who} ${p}`);
    }
    const added = await room.owner('POST', '/api/channels/renamed/members', { agent_id: 'jane', action: 'add' });
    assert.equal(added.status, 200, added.text);
    assert.equal((await room.send('GET', '/api/messages?channel=renamed', undefined, { 'X-Invite-Token': jane })).status, 200);

    await room.owner('DELETE', '/api/channels/renamed');
    assert.equal((await room.list())[0].room, null, 'a deleted room is forgotten');
    assert.equal((await room.continueWith(row.key)).status, 201);
    for (const key of ['', 'claude.x.y', row.key.replace(/^claude/, 'codex'), '../../secret']) assert.ok([400, 404].includes((await room.continueWith(key)).status), key);
  } finally { await room.hub.close(); drop(home); }
});

test('Claude reopens the original session in its folder with full memory, once; other AIs read what was said', async () => {
  const home = tmp();
  const project = path.join(home, 'my project');
  fs.mkdirSync(project);
  const { id } = writeClaude(path.join(home, 'c'), project, claudeRows(project, [user('Remember the word marmalade'), ai('Noted: marmalade.')]));
  const [args, prompts, codexPrompts] = ['args', 'prompts', 'codex'].map((n) => path.join(home, `${n}.jsonl`));
  const room = await startRoom(home, { env: { FAKE_CLAUDE_ARGS_FILE: args, FAKE_CLAUDE_PROMPTS_FILE: prompts, FAKE_CODEX_PROMPTS_FILE: codexPrompts } });
  try {
    await room.addAi({ id: 'cc', provider: 'claude' });
    await room.addAi({ id: 'cc-two', provider: 'claude' });
    await room.addAi({ id: 'cx', provider: 'codex' });
    const [row] = await room.list();
    const made = (await room.continueWith(row.key)).json;
    const name = made.channel.name;
    assert.equal(made.agent, 'cc', 'the message box starts with the AI that can carry on');
    assert.equal((await room.messages(name))[1].sender, 'cc');
    await room.ask(name, 'cc', 'What was the word?');
    const turn = () => logged(args).filter((l) => l.argv.includes('--output-format')).at(-1);
    assert.equal(turn().argv[turn().argv.indexOf('--resume') + 1], id);
    assert.equal(fs.realpathSync.native(turn().cwd), project);
    const first = logged(prompts).at(-1).text;
    assert.match(first, /You are @cc/, 'the room instructions reach a session that began without them');
    assert.ok(!first.includes('Noted'), 'it remembers by itself, so nothing is repeated');
    await room.ask(name, 'cc', 'And again?');
    assert.ok(!/You are @cc/.test(logged(prompts).at(-1).text));

    await room.ask(name, 'cc-two', 'You too?');
    assert.ok(!turn().argv.includes('--resume'), 'two AIs never share one session');
    assert.match(logged(prompts).at(-1).text, /continues a conversation from Claude Code[\s\S]*marmalade/);
    await room.ask(name, 'cx', 'And you?');
    const [codex] = logged(codexPrompts);
    assert.match(codex.text, /@human \(#\d+\): Remember the word marmalade[\s\S]*@cc \(#\d+\): Noted: marmalade\./);
    assert.equal(codex.resumed, false);
    await room.ask(name, 'cx', 'More?');
    assert.ok(!/continues a conversation/.test(logged(codexPrompts).at(-1).text), 'said once');
    assert.ok(!(await room.messages(name)).some((m) => m.sender === 'system'), 'nothing to report when it works');
    assert.ok((await room.list()).some((r) => r.key === row.key && r.room === name));
    assert.equal((await room.continueWith(row.key)).json.agent, 'cc');
  } finally { await room.hub.close(); drop(home); }
});

test('a chat whose window is still open is continued as a copy, so the window keeps its own', async () => {
  const home = tmp();
  const project = path.join(home, 'shop'), sessions = path.join(home, 'c', 'sessions');
  for (const dir of [project, sessions]) fs.mkdirSync(dir, { recursive: true });
  const { id } = writeClaude(path.join(home, 'c'), project, claudeRows(project, [user('Remember marmalade'), ai('Noted.')]));
  fs.writeFileSync(path.join(sessions, `${process.pid}.json`), JSON.stringify({ pid: process.pid, sessionId: id, cwd: project, kind: 'interactive', entrypoint: 'cli', status: 'idle', statusUpdatedAt: Date.now() }));
  const args = path.join(home, 'args.jsonl');
  const start = () => startRoom(home, { setupHomeDir: home, env: { FAKE_CLAUDE_ARGS_FILE: args } });
  let room = await start();
  try {
    await room.addAi({ id: 'cc', provider: 'claude' });
    const { name } = (await room.continueWith((await room.list())[0].key)).json.channel;
    const turn = () => logged(args).filter((l) => l.argv.includes('--output-format')).at(-1).argv, resumed = () => turn()[turn().indexOf('--resume') + 1];
    await room.ask(name, 'cc', 'What was the word?');
    assert.equal(resumed(), id);
    assert.ok(turn().includes('--fork-session'));
    assert.equal(room.hub.db.getChannelOrigin(name).state, 'used');

    await room.hub.close();
    room = await start();
    await room.ask(name, 'cc', 'And after a restart?');
    assert.ok(turn().includes('--resume') && resumed() !== id, 'from then on it carries on with the copy');
    assert.ok(!turn().includes('--fork-session'), 'and never copies twice');
  } finally { await room.hub.close(); drop(home); }
});

test('Codex reopens its thread; when a session is gone the room says so and carries on from the text', async () => {
  for (const provider of ['codex', 'claude']) {
    for (const lost of [false, true]) {
      const home = tmp();
      const id = crypto.randomUUID();
      if (provider === 'codex') writeCodex(path.join(home, 'x'), '/gone/folder', [item('user', 'Remember marmalade'), item('assistant', 'Noted.')], { id });
      else writeClaude(path.join(home, 'c'), '/gone/folder', claudeRows('/gone/folder', [user('Remember marmalade'), ai('Noted.')]), { id });
      const log = path.join(home, 'log.jsonl');
      const room = await startRoom(home, { env: { FAKE_CODEX_PROMPTS_FILE: log, FAKE_CLAUDE_PROMPTS_FILE: log, ...(lost ? { FAKE_LOST_SESSION: id } : {}) } });
      try {
        await room.addAi({ id: 'one', provider });
        const name = (await room.continueWith((await room.list())[0].key)).json.channel.name;
        await room.ask(name, 'one', 'What was it?');
        const said = await room.messages(name);
        const notices = said.filter((m) => m.sender === 'system').map((m) => m.body);
        const turns = logged(log);
        const origin = room.hub.db.getChannelOrigin(name);
        if (lost) {
          assert.equal(turns.length, 1);
          assert.match(turns[0].text, /Noted/);
          assert.deepEqual(notices, [`\`one\` could not reopen the ${provider === 'codex' ? 'Codex' : 'Claude Code'} session, so it continues from the text above.`]);
          assert.equal(origin.state, 'text');
          assert.ok(!said.some((m) => /Run failed/.test(m.body)));
          await room.ask(name, 'one', 'Go on');
          assert.equal((await room.messages(name)).filter((m) => m.sender === 'system').length, 1, 'said once');
        } else {
          if (provider === 'codex') assert.deepEqual([turns[0].threadId, turns[0].resumed], [id, true]);
          assert.ok(!turns[0].text.includes('Noted'), turns[0].text);
          assert.deepEqual(notices, []);
          assert.equal(origin.state, 'used');
        }
      } finally { await room.hub.close(); drop(home); }
    }
  }
});

test('an AI with another config folder is told the text and does not touch the original session', async () => {
  const home = tmp();
  writeClaude(path.join(home, 'c'), '/p', claudeRows('/p', [user('Remember marmalade'), ai('Noted.')]));
  const second = writeClaude(path.join(home, 'second'), '/p', claudeRows('/p', [user('From the second folder'), ai('Yes.')]));
  const [args, prompts] = ['args', 'prompts'].map((n) => path.join(home, `${n}.jsonl`));
  const room = await startRoom(home, { env: { FAKE_CLAUDE_ARGS_FILE: args, FAKE_CLAUDE_PROMPTS_FILE: prompts } });
  try {
    await room.addAi({ id: 'other', provider: 'claude', env: { CLAUDE_CONFIG_DIR: path.join(home, 'second') } });
    const rows = await room.list();
    assert.deepEqual(rows.map((r) => r.title).sort(), ['From the second folder', 'Remember marmalade']);
    const key = (title) => rows.find((r) => r.title === title).key;
    const usual = (await room.continueWith(key('Remember marmalade'))).json.channel.name;
    await room.ask(usual, 'other', 'What was it?');
    assert.match(logged(prompts).at(-1).text, /Noted/);
    assert.ok(logged(args).every((l) => !l.argv.includes('--resume')));
    assert.match((await room.messages(usual)).find((m) => m.sender === 'system').body, /could not reopen the Claude Code session/);
    const own = (await room.continueWith(key('From the second folder'))).json.channel.name;
    await room.ask(own, 'other', 'Go on');
    assert.ok(logged(args).some((l) => l.argv[l.argv.indexOf('--resume') + 1] === second.id));
  } finally { await room.hub.close(); drop(home); }
});

test('a very long conversation brings its newest part and says what was left', async () => {
  const home = tmp();
  writeClaude(path.join(home, 'c'), '/p', claudeRows('/p', Array.from({ length: 1300 }, (_, i) => (i % 2 ? ai(`answer ${i}`) : user(`question ${i}`)))));
  const room = await startRoom(home);
  try {
    const name = (await room.continueWith((await room.list())[0].key)).json.channel.name;
    const rows = room.hub.db.db.prepare('SELECT sender, body FROM messages WHERE channel = ? ORDER BY seq').all(name);
    assert.equal(rows.length, 1001);
    assert.deepEqual([rows[0].body, rows[1].body, rows.at(-1).body], ['300 older messages are only in Claude Code.', 'question 300', 'answer 1299']);
  } finally { await room.hub.close(); drop(home); }
});

test('on screen: text from another app stays text, and an old conversation reads as a plain chat', () => {
  const row = pastSessionRow({ key: 'claude.a.b', title: '<img src=x onerror=alert(1)>', folder: 'a"b', cwd: 'E:\\a"b<i>', app: 'Claude Code', updated_at: '2026-05-01T10:00:00.000Z', snippet: '<script>' });
  assert.ok(!/<img|<script|<i>|a"b/i.test(row));
  assert.match(row, /Continue here/);
  assert.match(pastSessionRow({ key: 'k', title: 't', folder: '', cwd: '', app: 'Codex', updated_at: '2026-05-01T10:00:00.000Z', room: 'x' }), /Open room/);

  assert.ok(!/data-mission-action="past"/.test(renderMissionCard({ pastApps: [] })));
  assert.match(renderMissionCard({ pastApps: ['Claude Code', 'Codex'] }), /data-mission-action="past" data-owner-only="1"[\s\S]*Claude Code or Codex/);

  const base = { channel: 'shop', kind: 'chat', files: [], mentions: [], reactions: {}, created_at: '2026-05-01T10:00:00.000Z' };
  const feed = (replies) => renderMessageFeed([
    { ...base, seq: 1, sender: 'human', body: 'Question', reply_count: replies, meta: { imported: { app: 'Codex', replies: 1 } } },
    { ...base, seq: 2, sender: 'codex', body: 'Answer', reply_to: 1, reply_preview: { sender: 'human', preview: 'Question' }, meta: { imported: { app: 'Codex' } } },
  ], { agents: [], channels: [], channel: 'shop', publicConfig: { defaultHuman: 'human' }, currentSender: 'human' });
  assert.ok(!/reply-quote|thread-pill/.test(feed(1)));
  assert.match(feed(2), /thread-pill[^>]*>1 reply</, 'a new answer in the thread still counts');
});

test('on screen: a long search can be used while it reads on, and one click opens one room', async (t) => {
  const nodes = new Map(), requests = [], opened = [];
  const elem = (id) => {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', html: '', addEventListener(name, fn) { this[name] = fn; }, setAttribute() {}, querySelectorAll: () => [], querySelector: () => null,
      showModal() { this.open = true; }, focus() {}, replaceChildren() { this.html = ''; }, insertAdjacentHTML(_, html) { this.html += html; },
    });
    return nodes.get(id);
  };
  const stub = (key, value) => {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => (before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]));
    globalThis[key] = value;
  };
  const [dialog, list, note] = ['threadsDialog', 'threadResults', 'threadResultsNote'].map(elem);
  stub('document', { getElementById: elem });
  stub('window', { localStorage: { getItem: () => null }, addEventListener() {} });
  stub('fetch', (url, opts) => new Promise((resolve) => { requests.push({ url, ...opts, resolve }); }));
  const answer = async (body) => {
    requests.at(-1).resolve(Response.json(body));
    await new Promise((r) => { setTimeout(r, 20); });
  };
  const row = (key, title) => ({ key, title, folder: 'p', cwd: '/p', app: 'Codex', updated_at: '2026-05-01T10:00:00.000Z', room: null });
  const library = createThreadLibrary({ workspace: () => ({ id: 'one' }), isOwner: () => true, thisComputer: () => true, continued: (channel, agent) => { opened.push([channel.name, agent]); } });
  dialog.close = () => { dialog.open = false; }; // the stub kept the listener under the same name
  library.show('apps');
  assert.match(requests[0].url, /^\/api\/past-sessions\?/);
  await answer({ sessions: [], next: 'a' });
  assert.equal(list.inert, true);
  assert.match(requests[1].url, /after=a/);
  await answer({ sessions: [row('codex.1.h', 'First'), row('codex.2.h', 'Second')], next: 'b' });
  assert.equal(list.inert, false, 'what is found can be opened');
  assert.equal(note.textContent, 'Looking further back…');
  const reading = requests[2];
  const click = () => list.click({ target: { closest: () => ({ dataset: { open: 'codex.2.h' } }) } });
  click();
  click();
  assert.equal(reading.signal.aborted, true);
  assert.deepEqual(requests.slice(3).map((r) => [r.url, r.method, r.body]), [['/api/past-sessions/continue', 'POST', '{"key":"codex.2.h","workspace_id":"one"}']]);
  await answer({ channel: { name: 'second' }, agent: 'cx' });
  assert.deepEqual(opened, [['second', 'cx']]);
  assert.equal(dialog.open, false);
});

test('with no AI added yet, the message starts with one that answers when you call it', async () => {
  const home = tmp();
  writeClaude(path.join(home, 'c'), '/p', claudeRows('/p', [user('Plan the menu'), ai('Three dishes.')]));
  writeCodex(path.join(home, 'x'), '/p', [item('user', 'Count the tables'), item('assistant', 'Nine.')]);
  const room = await startRoom(home, { autoWakeEnabled: true, autoWakeDetectCliTools: () => [{ id: 'claude', label: 'Claude Code', command: 'claude', found: true, path: '/fake/claude' }] });
  try {
    const rows = await room.list();
    const agentFor = async (provider) => (await room.continueWith(rows.find((r) => r.provider === provider).key)).json.agent;
    assert.equal(await agentFor('claude'), 'claude');
    assert.equal(await agentFor('codex'), null, 'Codex is not on this computer, so nobody would answer');
  } finally { await room.hub.close(); drop(home); }
});
