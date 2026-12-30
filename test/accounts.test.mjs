// A work and a private account of the same AI in one room. The CLIs are fakes that behave per config folder and write down
// what they were started with. No vendor is contacted, no page is opened, and every folder is a temporary one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { accountName } from '../src/accounts.mjs';
import { accountMark, renderAccountDetails, renderAccountForm } from '../src/public/assets/accounts.js';
import { renderPlanTable } from '../src/public/assets/plan-limits.js';
import { pastSessionRow } from '../src/public/assets/thread-library.js';
import { renderFoundApps } from '../src/public/assets/views.js';
import { accountEnv } from '../src/runners/plan-limits.mjs';
import { createHubServer } from '../src/server.mjs';
import { putAccountClis, signInFolder, signOutFolder } from './fixtures/fake-account-cli.mjs';

const TOKEN = 'ahub_accounts_test_token_0123456789abcdef0123456789';
const win = process.platform === 'win32';
const until = async (what, fn, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 40))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`waited too long for: ${what}`);
};
const real = (p) => fs.realpathSync.native(p);

/** A computer where Claude Code and Codex are installed and signed in, and a room on it. */
async function startRoom(t, { plan = { loginMs: 50 }, extraEnv = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'accounts-'));
  const [home, bin, project] = ['home', 'bin', 'project'].map((d) => path.join(dir, d));
  for (const d of [home, project]) fs.mkdirSync(d);
  putAccountClis(bin, home);
  for (const d of ['.claude', '.codex']) signInFolder(path.join(home, d));
  const limits = path.join(dir, 'limits.json');
  const env = {
    PATH: [bin, path.dirname(process.execPath)].join(path.delimiter), HOME: home, USERPROFILE: home, FAKE_LIMITS_FILE: limits, FAKE_HOLD_FILE: path.join(dir, 'hold'), TEMP: os.tmpdir(), TMPDIR: os.tmpdir(),
    SystemRoot: process.env.SystemRoot || '', PATHEXT: process.env.PATHEXT || '', ...extraEnv,
  };
  const room = { dir, home, project, data: path.join(dir, 'data'), pages: [] };
  room.plan = (next) => fs.writeFileSync(path.join(home, 'plan.json'), JSON.stringify(next));
  room.limits = (value) => fs.writeFileSync(limits, JSON.stringify(value));
  room.plan(plan);
  /** Every start of a CLI so far: { cli, pid, argv, env }. */
  room.starts = (cli = '') => { try { return fs.readFileSync(path.join(home, 'env.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((s) => !cli || s.cli === cli); } catch { return []; } };
  room.turns = (cli) => room.starts(cli).filter((s) => (cli === 'claude' ? s.argv.includes('stream-json') : s.argv[0] === 'app-server' && s.argv.length > 2));
  room.open = async () => {
    room.hub = createHubServer({
      host: '127.0.0.1', port: 0, dataDir: room.data, rootDir: project, token: TOKEN, seed: true, writePidFile: false, automationsAutoStart: false, bridgeEnabled: false,
      runnerEnv: env, setupEnv: env, setupHomeDir: home, autoWakeGraceMs: 0, allowedOrigins: ['http://192.168.7.7:9999'],
      aiSetupOpenPage: async (url) => { room.pages.push(url); return true; }, aiSetupLimits: { pollMs: 100, lineMs: 20, signInMs: 4000 },
    });
    room.url = (await room.hub.listen()).url;
    const login = await room.send('POST', '/api/auth/login', { token: TOKEN }, {});
    room.cookie = String(login.headers['set-cookie']).split(';')[0];
  };
  room.send = (method, route, body, headers) => new Promise((resolve, reject) => {
    const req = http.request(`${room.url}${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch { /* not JSON */ } resolve({ status: res.statusCode, json, text, headers: res.headers }); });
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
  room.call = (method, route, body, headers = {}) => room.send(method, route, body, { Cookie: room.cookie, ...headers });
  room.accounts = async () => (await room.call('GET', '/api/accounts?check=1')).json.accounts;
  room.job = async (id) => (await room.call('GET', '/api/setup/ai')).json.ais.find((ai) => ai.id === id)?.job;
  room.add = (provider, name, more = {}) => room.call('POST', '/api/accounts', { provider, name, ...more });
  /** Adds an account and waits until its AI is in the room. */
  room.join = async (provider, name, more) => {
    const res = await room.add(provider, name, more);
    assert.equal(res.status, 201, res.text);
    return until(`${name} to come into the room`, async () => (await room.accounts()).find((a) => a.id === res.json.id && a.status.state === 'ready'));
  };
  room.agent = async (id) => (await room.call('GET', `/api/runner/agents/${id}`)).json.agent;
  room.say = (body, headers) => room.call('POST', '/api/messages', { channel: 'general', sender: 'human', body, wake: true }, headers);
  room.messages = async (from) => (await room.call('GET', '/api/messages?channel=general&limit=200&mark_read=false')).json.messages.filter((m) => !from || m.sender === from);
  room.answer = (from, text) => until(`${from} to say ${text}`, async () => (await room.messages(from)).find((m) => m.body.includes(text)));
  /** Runs `ask`, which starts a SLOW turn on each of these AIs, and lets the turns end once all of them are under way. */
  room.together = async (ids, ask) => {
    fs.writeFileSync(env.FAKE_HOLD_FILE, '');
    await ask();
    await until(`${ids.join(' and ')} to work at the same time`, () => ids.every((id) => room.hub.runtime.runner.agents.get(id).current?.turnSent));
    fs.rmSync(env.FAKE_HOLD_FILE);
  };
  room.idle = (id) => until(`${id} to be idle`, async () => { const { state } = await room.agent(id); return state.status === 'idle' && !state.queue; });
  await room.open();
  t.after(async () => { await room.hub.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  return room;
}

const event = (used) => ({ events: [{ status: 'allowed', rateLimitType: 'five_hour', utilization: used, resetsAt: Math.floor(Date.now() / 1000) + 7200 }] });

test('A name is kept as people write it, without what nobody can see', () => {
  assert.equal(accountName('  Work \n and   more '), 'Work and more');
  assert.equal(accountName('\u202eevil\u2066\u200b'), 'evil');
  assert.equal(accountName('🏢'), '🏢');
  assert.equal(accountName('עבודה'), 'עבודה');
  for (const bad of ['', '   ', '\u200b\u202e', '...', null, undefined, 7, ['Work'], {}, 'x'.repeat(33), '仕'.repeat(33)]) assert.throws(() => accountName(bad), { status: 400 }, JSON.stringify(bad));
});

test('A login in the environment never reaches an AI with a folder of its own, unless it was given to that AI', () => {
  const env = accountEnv({ provider: 'claude', env: { CLAUDE_CONFIG_DIR: '/x', ANTHROPIC_BASE_URL: 'https://own.example' } });
  assert.deepEqual([env.CLAUDE_CONFIG_DIR, env.ANTHROPIC_AUTH_TOKEN, env.CLAUDE_CODE_OAUTH_TOKEN, env.ANTHROPIC_BASE_URL], ['/x', null, null, 'https://own.example']);
  assert.deepEqual(accountEnv({ provider: 'claude', env: { FOO: '1' } }), { FOO: '1' });
  assert.deepEqual(accountEnv({ provider: 'antigravity' }), {});
});

test('Two Claude accounts: one name is all it takes, both work at the same time, and neither sees the folder of the other', async (t) => {
  const room = await startRoom(t, { extraEnv: { ANTHROPIC_AUTH_TOKEN: 'login-of-the-first-account' } });
  room.limits({ claude: { default: event(0.62), 'claude-work': event(0.14) } });
  const work = await room.join('claude', 'Work');
  assert.deepEqual([work.id, work.label, work.status, work.used_by, work.made], ['claude-work', 'Claude (Work)', { state: 'ready', handle: 'claude-work' }, ['claude-work'], true]);
  assert.equal(work.folder, path.join(real(room.data), 'accounts', 'claude-work'));
  const login = room.starts('claude').find((s) => s.argv.join(' ') === 'auth login');
  assert.deepEqual([login.env.CLAUDE_CONFIG_DIR, login.env.ANTHROPIC_AUTH_TOKEN], [work.folder, undefined]);
  const agent = await room.agent('claude-work');
  assert.deepEqual([agent.config.display_name, agent.config.role, agent.state.account, agent.config.env], ['Claude (Work)', 'claude-work', 'Work', { CLAUDE_CONFIG_DIR: work.folder }]);

  // The first one is called by its name as before. The second does not take its place.
  await room.together(['claude', 'claude-work'], () => Promise.all([room.say('@claude SLOW one'), room.say('@claude-work SLOW two')]));
  await Promise.all([room.answer('claude', ''), room.answer('claude-work', '')]);
  const [first, second] = [undefined, work.folder].map((folder) => room.turns('claude').filter((s) => s.env.CLAUDE_CONFIG_DIR === folder));
  assert.deepEqual([first.length, second.length, room.turns('claude').length], [1, 1, 2]);
  assert.equal(first[0].env.ANTHROPIC_AUTH_TOKEN, 'login-of-the-first-account');
  assert.equal(second[0].env.ANTHROPIC_AUTH_TOKEN, undefined);
  assert.ok(!JSON.stringify(first[0]).includes('claude-work'));

  // Its own limits, and a sign-in that is asked per folder.
  await Promise.all([room.idle('claude'), room.idle('claude-work')]);
  const used = async (id) => (await room.agent(id)).state.plan_limits.windows.map((w) => w.used);
  assert.deepEqual([await used('claude'), await used('claude-work')], [[62], [14]]);
  signOutFolder(work.folder);
  await room.say('@claude-work hello again');
  await room.answer('claude-work', 'not signed in');
  const status = async () => (await room.call('GET', '/api/onboarding/status?check=1')).json;
  let now = await status();
  assert.deepEqual([now.detectedClients.find((c) => c.id === 'claude' && c.installed).status, now.accounts[0].status], [{ state: 'ready', handle: 'claude' }, { state: 'sign_in', handle: 'claude-work' }]);
  const row = now.aiSetup.find((ai) => ai.id === 'claude-work');
  assert.deepEqual([row.of, row.name, row.install, row.signIn], ['claude', 'Claude (Work)', null, true]);
  assert.ok(row.command.includes(work.folder), 'the command for a terminal names the folder');
  assert.ok((await room.messages('claude-work')).at(-1).body.includes(row.command));

  // Signing in again from the app lets the waiting question go on, in the same AI.
  assert.equal((await room.call('POST', '/api/setup/ai', { id: 'claude-work', step: 'sign_in' })).status, 200);
  await room.answer('claude-work', 'hello again');
  now = await status();
  assert.deepEqual([now.accounts[0].status.state, now.accounts.length], ['ready', 1]);
  assert.equal([...room.hub.runtime.runner.agents.keys()].filter((id) => id.startsWith('claude')).length, 2);
});

test('The folder of an account is closed to other people of this computer', async (t) => {
  const room = await startRoom(t);
  const { folder } = await room.join('claude', 'Private');
  if (!win) {
    for (const dir of [folder, path.dirname(folder)]) assert.equal(fs.statSync(dir).mode & 0o777, 0o700, dir);
    return;
  }
  const system32 = path.join(process.env.SystemRoot, 'System32');
  execFileSync(path.join(system32, 'icacls.exe'), [folder, '/save', path.join(room.dir, 'acl'), '/q'], { stdio: 'ignore' });
  const acl = fs.readFileSync(path.join(room.dir, 'acl'), 'utf16le');
  assert.match(acl, /D:P/, 'takes nothing over from the folder above');
  const who = [...acl.matchAll(/\(A;[^)]*;([^;)]+)\)/g)].map((m) => m[1]);
  assert.ok(who.length === 3 && who.includes('SY') && who.includes('BA'), who.join());
});

test('Two Codex accounts work at the same time, each on its own login', async (t) => {
  const room = await startRoom(t, { extraEnv: { CODEX_ACCESS_TOKEN: 'login-of-the-first-account' } });
  const work = await room.join('codex', 'Work');
  assert.deepEqual([work.id, room.pages.length], ['codex-work', 1]);
  assert.match(room.pages[0], /^https:\/\/auth\.openai\.com\//);
  // One login takes one turn at a time. Two logins do not wait for each other.
  await room.together(['codex', 'codex-work'], () => Promise.all([room.say('@codex SLOW'), room.say('@codex-work SLOW')]));
  await Promise.all(['codex', 'codex-work'].map((id) => room.answer(id, 'window=')));
  const turns = room.turns('codex');
  assert.deepEqual(turns.map((s) => s.env.CODEX_HOME || '').sort(), ['', work.folder]);
  assert.equal(turns.find((s) => s.env.CODEX_HOME).env.CODEX_ACCESS_TOKEN, undefined);
  // Whether a login is a ChatGPT plan is asked per account as well.
  await until('both logins to be looked at', () => new Set(room.starts('codex').filter((s) => s.argv.join(' ') === 'login status').map((s) => s.env.CODEX_HOME || '')).size === 2);
});

test('Past conversations: each account has its own, and only its own AI reopens them', async (t) => {
  const room = await startRoom(t);
  const work = await room.join('claude', 'Work');
  const put = (folder, text) => {
    const id = crypto.randomUUID(), at = '2026-12-20T10:00:00.000Z', cwd = room.project;
    const dir = path.join(folder, 'projects', 'p');
    fs.mkdirSync(dir, { recursive: true });
    const line = (type, uuid, parentUuid, content) => JSON.stringify({ type, uuid, parentUuid, sessionId: id, cwd, timestamp: at, isSidechain: false, userType: 'external', entrypoint: 'cli', message: { role: type, content } });
    fs.writeFileSync(path.join(dir, `${id}.jsonl`), [line('user', 'a', null, text), line('assistant', 'b', 'a', [{ type: 'text', text: `About ${text}` }])].join('\n'));
    return id;
  };
  const [first, second] = [put(path.join(room.home, '.claude'), 'my garden'), put(work.folder, 'the invoice')];
  const list = (await room.call('GET', '/api/past-sessions')).json.sessions;
  assert.deepEqual(list.map((s) => [s.title, s.app, s.account]).sort(), [['my garden', 'Claude Code', ''], ['the invoice', 'Claude Code', 'Work']]);

  // Nobody is on the first account yet. Its conversation still does not go to the work AI.
  for (const [title, agent, id, folder] of [['the invoice', 'claude-work', second, work.folder], ['my garden', 'claude', first, undefined]]) {
    const { json } = await room.call('POST', '/api/past-sessions/continue', { key: list.find((s) => s.title === title).key });
    assert.equal(json.agent, agent, title);
    await room.call('POST', '/api/messages', { channel: json.channel.name, sender: 'human', to: [agent], body: `@${agent} go on`, wake: true });
    const turn = await until(`${agent} to reopen its session`, () => room.turns('claude').find((s) => s.argv.includes(id)));
    assert.equal(turn.env.CLAUDE_CONFIG_DIR, folder);
  }
});

test('Another account for an AI leaves a running turn alone: it ends on the account it began with', async (t) => {
  const room = await startRoom(t);
  const [work, home] = [await room.join('claude', 'Work'), await room.join('claude', 'Private')];
  room.limits({ claude: { 'claude-work': event(0.5), 'claude-private': event(0.2) } });
  await room.say('@claude-work SLOW first');
  const { agents } = room.hub.runtime.runner;
  await until('the turn to run', () => room.turns('claude').length === 1 && agents.get('claude-work').current?.turnSent);
  assert.equal((await room.call('PATCH', '/api/runner/agents/claude-work', { accountFolder: home.folder })).status, 200);
  await room.say('@claude-work second'); // meant for the new account, so it does not join the turn on the old one
  await room.answer('claude-work', 'second');
  await room.idle('claude-work');
  const turns = room.turns('claude').map((s) => s.env.CLAUDE_CONFIG_DIR);
  assert.deepEqual(turns, [work.folder, home.folder]);
  assert.ok((await room.messages('claude-work'))[0].body.length > 5 && !(await room.messages('claude-work'))[0].body.includes('Run failed'));
  const readings = (folder) => room.hub.runtime.runner.limits.reading({ provider: 'claude', env: { CLAUDE_CONFIG_DIR: folder } }).windows[0].used;
  assert.deepEqual([readings(work.folder), readings(home.folder)], [50, 20]);
  assert.equal((await room.agent('claude-work')).state.account, 'Private', 'the mark follows');
});

test('Hostile names give a plain folder inside the app, and what is shown stays text', async (t) => {
  const room = await startRoom(t);
  const names = ['../../../evil', '..\\..\\evil2', 'CON', '🏢 Büro', '仕事', 'עבודה', '<img src=x onerror=1>', 'a'.repeat(32), 'claude', 'code'];
  const inside = real(room.data);
  for (const name of names) {
    const a = await room.join('claude', name);
    assert.match(path.basename(a.folder), /^claude-[a-z0-9-]{1,24}$/, name);
    assert.equal(path.dirname(a.folder), path.join(inside, 'accounts'), name);
    assert.equal(a.name, name);
    assert.match(a.status.handle, /^[a-z][a-z0-9_-]{0,31}$/);
    assert.equal((await room.agent(a.status.handle)).config.display_name, `Claude (${name})`);
  }
  assert.equal(new Set((await room.accounts()).map((a) => a.folder)).size, names.length);
  assert.notEqual((await room.accounts()).find((a) => a.name === 'code').id, 'claude-code', 'that is another name of the first account');
  const before = room.starts().length;
  for (const [body, status] of [
    [{ provider: 'claude', name: 'CLAUDE' }, 409], [{ provider: 'claude', name: ' ' }, 400], [{ provider: 'claude', name: 'x'.repeat(5000) }, 400], [{ provider: 'claude' }, 400],
    [{ provider: 'antigravity', name: 'Work' }, 400], [{ provider: '__proto__', name: 'Work' }, 400], [{ provider: ['codex'], name: ['Work'] }, 400], [{ name: 'Work' }, 400],
  ]) assert.equal((await room.call('POST', '/api/accounts', body)).status, status, JSON.stringify(body).slice(0, 80));
  assert.deepEqual([fs.readdirSync(path.join(inside, 'accounts')).length, room.starts().length], [names.length, before]);
});

test('A folder that is there already can be used, but only one that can be an account of that program', async (t) => {
  const room = await startRoom(t);
  const make = (dir, file, login = true) => { fs.mkdirSync(dir, { recursive: true }); if (file) fs.writeFileSync(path.join(dir, file), '{}'); if (login) signInFolder(dir); return dir; };
  const mine = make(path.join(room.home, '.claude-work'), '.claude.json');
  const other = make(path.join(room.home, '.codex_private'), 'config.toml');
  make(path.join(room.home, '.claude-stuff'), 'notes.txt', false);
  const { folders } = (await room.call('GET', '/api/accounts')).json;
  assert.deepEqual(folders.map((f) => [f.of, f.name, f.folder]), [['claude', 'Work', real(mine)], ['codex', 'Private', real(other)]]);

  const project = make(path.join(room.dir, 'shop'), 'package.json', false);
  const loose = make(path.join(room.data, 'runners', 'x'), '.claude.json', false);
  const bad = [
    'relative/folder', '..', path.join(room.dir, 'nowhere'), path.join(mine, '.claude.json'), '\\\\server\\share', '//server/share', `${mine}\u0000`, 'x'.repeat(4000), room.home,
    path.parse(room.dir).root, project, loose, room.data, path.join(room.data, 'accounts'), path.join(room.home, '.claude'), other, 7, ['x'],
    ...(win ? ['C:', 'C:folder', '\\\\?\\C:\\', '/home'] : []),
  ];
  for (const folder of bad) {
    const res = await room.add('claude', 'Work', { folder });
    assert.ok([400, 409].includes(res.status), `${String(folder).slice(0, 80)} gave ${res.status}`);
  }
  assert.deepEqual([await room.accounts(), room.starts('claude').length], [[], 0], 'no program was started in any of them');

  // Signed in already, so its AI is there at once and no page opens.
  const res = await room.add('claude', 'Work', { folder: `"${mine}"` });
  assert.equal(res.status, 201, res.text);
  assert.deepEqual([res.json.accounts[0].status.handle, res.json.accounts[0].made, res.json.accounts[0].folder], ['claude-work', false, real(mine)]);
  assert.ok(!room.starts('claude').some((s) => s.argv[1] === 'login'));
  assert.equal((await room.add('claude', 'Again', { folder: mine })).status, 409);
  await room.say('@claude-work hello');
  await room.answer('claude-work', 'hello');
  assert.equal(room.turns('claude')[0].env.CLAUDE_CONFIG_DIR, real(mine));

  // It is the person's own folder, so removing the account never deletes it, whatever is asked.
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: 'claude-work', delete_folder: true })).status, 400);
  assert.ok(await room.agent('claude-work'));
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: 'claude-work' })).status, 200);
  assert.ok(fs.existsSync(path.join(mine, 'fake-login')) && fs.existsSync(path.join(mine, '.claude.json')));
  assert.ok(!room.starts('claude').some((s) => s.argv[1] === 'logout'));
});

test('Removing an account: its AI leaves, and the folder goes only when that was chosen', async (t) => {
  const room = await startRoom(t);
  const [work, home] = [await room.join('claude', 'Work'), await room.join('claude', 'Private')];
  await room.say('@claude-work hello');
  await room.answer('claude-work', 'hello');
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: 'claude-work' })).status, 200);
  assert.ok(fs.existsSync(path.join(work.folder, 'fake-login')), 'the login stays');
  assert.equal((await room.agent('claude-work')), undefined);
  assert.equal((await room.messages('claude-work')).length, 1, 'what it wrote stays');
  assert.deepEqual((await room.accounts()).map((a) => a.id), ['claude-private']);

  // The folder is offered again, and the account comes back with its old name.
  const { folders } = (await room.call('GET', '/api/accounts')).json;
  assert.deepEqual(folders, [{ of: 'claude', folder: work.folder, name: 'Work' }]);
  const back = await room.join('claude', 'Work', { folder: folders[0].folder });
  assert.deepEqual([back.status.handle, back.folder, back.made], ['claude-work', work.folder, true]);

  // Deleted while a turn runs. A link inside the folder is taken away, never what it leads to.
  const outside = path.join(room.dir, 'photos');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'cat.jpg'), 'cat');
  fs.symlinkSync(outside, path.join(back.folder, 'link'), 'junction');
  await room.say('@claude-work SLOW hello');
  await until('the turn to run', () => room.hub.runtime.runner.agents.get('claude-work').current?.turnSent);
  const gone = await room.call('POST', '/api/accounts/remove', { id: 'claude-work', delete_folder: true });
  assert.equal(gone.status, 200, gone.text);
  assert.ok(!fs.existsSync(back.folder) && fs.existsSync(path.join(outside, 'cat.jpg')) && fs.existsSync(path.join(home.folder, 'fake-login')));
  assert.deepEqual(room.starts('claude').filter((s) => s.argv[1] === 'logout').map((s) => s.env.CLAUDE_CONFIG_DIR), [back.folder], 'the vendor\'s own logout ran, for this account only');
  for (const id of ['claude-work', 'claude', '../claude-private', '', null, 7]) assert.equal((await room.call('POST', '/api/accounts/remove', { id, delete_folder: true })).status, 404, String(id));

  // A folder that was swapped for a link to somewhere else is not Utazora's any more.
  fs.rmSync(home.folder, { recursive: true });
  fs.symlinkSync(outside, home.folder, 'junction');
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: 'claude-private', delete_folder: true })).status, 400);
  assert.ok(fs.existsSync(path.join(outside, 'cat.jpg')));
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: 'claude-private' })).status, 200);
});

test('A sign-in that is stopped, fails or is cut off by a restart', async (t) => {
  const room = await startRoom(t, { plan: { login: 'hang' } });
  const dir = path.join(room.data, 'accounts');
  assert.equal((await room.add('claude', 'Work')).status, 201);
  assert.equal((await room.add('claude', 'work')).status, 409, 'a second click does not make a second one');
  assert.deepEqual([(await room.job('claude-work')).state, (await room.accounts())[0].status], ['running', { state: 'sign_in', handle: '' }]);
  assert.equal((await room.call('POST', '/api/setup/ai/cancel', { id: 'claude-work' })).status, 200);
  assert.deepEqual([await room.accounts(), fs.readdirSync(dir)], [[], []], 'nothing is left of it');

  room.plan({ login: 'fail', loginMs: 20 });
  await room.add('claude', 'Work');
  const job = await until('the failure', async () => { const j = await room.job('claude-work'); return j?.state === 'failed' && j; });
  assert.match(job.error, /expired/);
  assert.equal(room.hub.runtime.runner.agents.size, 0);

  await room.hub.close();
  room.plan({ loginMs: 20 });
  await room.open();
  assert.deepEqual((await room.accounts()).map((a) => [a.id, a.status.state]), [['claude-work', 'sign_in']]);
  assert.equal((await room.call('POST', '/api/setup/ai', { id: 'claude-work', step: 'sign_in' })).status, 200);
  await until('the AI to come in', async () => (await room.accounts())[0].status.state === 'ready');

  // Its AI was deleted or switched off: the account is still there and can come back. A stopped sign-in does not undo it.
  await room.call('PATCH', '/api/runner/agents/claude-work', { enabled: false });
  assert.equal((await room.accounts())[0].status.state, 'absent');
  assert.equal((await room.call('POST', '/api/accounts/enter', { id: 'claude-work' })).json.accounts[0].status.handle, 'claude-work');
  await room.call('DELETE', '/api/runner/agents/claude-work');
  assert.equal((await room.accounts())[0].status.state, 'absent');
  assert.equal((await room.call('POST', '/api/accounts/enter', { id: 'claude-work' })).json.accounts[0].status.handle, 'claude-work');
  room.plan({ login: 'hang' });
  await room.call('POST', '/api/setup/ai', { id: 'claude-work', step: 'sign_in' });
  await room.call('POST', '/api/setup/ai/cancel', { id: 'claude-work' });
  assert.equal((await room.accounts())[0].status.state, 'ready');
});

test('An AI that was given a folder in its own form is an account too, and one with the usual folder is not', async (t) => {
  const room = await startRoom(t);
  const folder = path.join(room.dir, 'by-hand');
  for (const [id, accountFolder] of [['ann', folder], ['ben', folder], ['usual', path.join(room.home, '.claude')]]) {
    assert.equal((await room.call('POST', '/api/runner/agents', { id, display_name: id, provider: 'claude', accountFolder })).status, 201);
  }
  assert.deepEqual((await room.accounts()).map((a) => [a.id, a.status.state, a.used_by, a.made]), [['@ann', 'sign_in', ['ann', 'ben'], false]]);
  await room.call('POST', '/api/setup/ai', { id: '@ann', step: 'sign_in' });
  await until('it to be signed in', async () => (await room.accounts())[0].status.state === 'ready');
  assert.ok(fs.existsSync(path.join(folder, 'fake-login')));
  assert.equal((await room.call('POST', '/api/accounts/remove', { id: '@ann' })).status, 200);
  assert.deepEqual([...room.hub.runtime.runner.agents.keys()], ['usual']);
  assert.ok(fs.existsSync(folder));
});

test('Only the owner at this computer reaches the accounts, and a guest learns no folder', async (t) => {
  const room = await startRoom(t);
  const work = await room.join('claude', 'Work');
  const invited = await room.call('POST', '/api/invites', { handle: 'jane' });
  const outside = await room.call('POST', '/api/tokens', { agent_id: 'outside' });
  const others = {
    'an invited teammate': { 'X-Invite-Token': invited.json.raw_token },
    'a teammate by cookie': { Cookie: `${room.cookie.split('=')[0]}_invite=${invited.json.raw_token}` },
    'the room token (scripts, connected AIs)': { Authorization: `Bearer ${TOKEN}` },
    'a phone through the tunnel': { Cookie: room.cookie, 'X-Forwarded-For': '203.0.113.9', 'X-Forwarded-Proto': 'https' },
    'the owner on the home network': { Cookie: room.cookie, Host: '192.168.7.7:9999' },
    'an AI with its own token': { Authorization: `Bearer ${outside.json.token || outside.json.raw_token}` },
    'nobody signed in': {},
    'another website': { Cookie: room.cookie, Origin: 'https://evil.example' },
  };
  const before = room.starts().length;
  for (const [who, headers] of Object.entries(others)) {
    for (const [method, route, body] of [
      ['GET', '/api/accounts'], ['POST', '/api/accounts', { provider: 'claude', name: 'Mine' }], ['POST', '/api/accounts/enter', { id: work.id }],
      ['POST', '/api/accounts/remove', { id: work.id, delete_folder: true }], ['POST', '/api/setup/ai', { id: work.id, step: 'sign_in' }], ['POST', '/api/setup/ai/cancel', { id: work.id }],
    ]) {
      const got = await room.send(method, route, body, headers);
      assert.ok([401, 403].includes(got.status), `${who}: ${method} ${route} gave ${got.status}`);
      assert.ok(!got.text.includes('claude-work'), who);
    }
  }
  assert.deepEqual([(await room.accounts()).length, fs.existsSync(path.join(work.folder, 'fake-login'))], [1, true]);
  assert.equal(room.starts().length, before, 'nothing was started for them');
  assert.equal((await room.send('GET', '/api/onboarding/status', undefined, others['a phone through the tunnel'])).json.accounts, null);
  const seen = await room.send('GET', '/api/runner/agents', undefined, others['an invited teammate']);
  assert.ok(seen.status !== 200 || !seen.text.includes('CLAUDE_CONFIG_DIR'), seen.text.slice(0, 200));
});

test('On screen: accounts stand under their AI, a hostile name stays text, and only the owner here is offered another one', () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const account = (id, name, state, more = {}) => ({ id, of: 'claude', name, label: `Claude (${name})`, folder: `/data/accounts/${id}`, made: true, used_by: [id], status: { state, handle: state === 'ready' ? id : '' }, ...more });
  const accounts = [account('claude-work', 'Work', 'ready'), account('claude-x', evil, 'sign_in'), account('claude-old', 'Old', 'absent', { used_by: [] })];
  const ai = (id, name, more) => ({ id, name, call: name, found: true, install: null, signIn: true, command: `${id} login`, job: null, ...more });
  const aiSetup = [ai('claude', 'Claude Code', { accounts: true }), ai('cursor', 'Cursor'), ...accounts.map((a) => ai(a.id, a.label, { of: 'claude' }))];
  const detectedClients = ['claude', 'cursor'].map((id) => ({ id, label: id, status: { state: 'ready', handle: id } }));
  const rows = (html) => [...html.matchAll(/data-ai-row="([^"]+)"/g)].map((m) => m[1]);

  const html = renderFoundApps({ aiSetup, accounts, detectedClients });
  assert.deepEqual(rows(html), ['claude', 'claude-work', 'claude-x', 'claude-old', 'cursor']);
  assert.ok(html.includes('data-account-add') && html.includes('data-ai-sign-in="claude-x"') && html.includes('data-account-enter="claude-old"'));
  // The AI itself is gone from this computer. Its accounts can still be seen and removed.
  assert.deepEqual(rows(renderFoundApps({ aiSetup: aiSetup.slice(1), accounts, detectedClients: detectedClients.slice(1) })), ['cursor', 'claude-work', 'claude-x', 'claude-old']);
  const elsewhere = renderFoundApps({ aiSetup: null, accounts: null, detectedClients }, { local: false });
  assert.ok(rows(elsewhere).length === 2 && !elsewhere.includes('data-account'));

  const details = accounts.flatMap((a) => [renderAccountDetails(a), renderAccountDetails(a, {}, { removing: true })]);
  const agent = { display_name: 'Accountant', metadata: { account: evil } };
  const plan = { name: 'Claude', reports: true, at: null, windows: [], reached: null };
  const table = renderPlanTable([['a', 'Work'], ['b', evil], ['c', '']].map(([id, name]) => ({ config: { id }, state: { account: name, plan_limits: plan } })));
  const past = pastSessionRow({ key: 'k', app: 'Claude Code', account: evil, title: 't', updated_at: '2026-12-20T10:00:00.000Z' });
  const form = renderAccountForm({ apps: aiSetup.slice(0, 1), accounts, folders: [{ of: 'claude', folder: evil, name: evil }] }, { usesFolder: true });
  for (const part of [html, ...details, accountMark(agent), table, past, form]) assert.ok(!part.includes('<img'), part.slice(0, 300));
  assert.equal(table.match(/<tr><td>/g).length, 3, 'equal numbers do not make two accounts one');

  // The folder goes only by a choice, and one that the app did not make has no such choice.
  assert.ok(details[1].includes('id="accountDeleteFolder"') && !/accountDeleteFolder"[^>]* checked/.test(details[1]));
  assert.ok(!renderAccountDetails({ ...accounts[0], made: false }, {}, { removing: true }).includes('accountDeleteFolder'));
  assert.equal(accountMark({ display_name: 'Claude (Work)', metadata: { account: 'Work' } }), '');
  assert.ok(accountMark({ display_name: 'Ann', metadata: { account: 'Work' } }).includes('Work'));
});
