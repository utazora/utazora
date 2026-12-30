// Picking the folder the AIs work in: what the list gives out, to whom, and that the AIs go along.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createFolder, listFolders } from '../src/folders.mjs';
import { renderFolderRows } from '../src/public/assets/folder-picker.js';
import { createHubServer } from '../src/server.mjs';

const WIN = process.platform === 'win32', TOKEN = 'folders_test_token_0123456789abcdef0123456789';
const names = (list) => list.folders.map((f) => f.name);

function home(t, before = null) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-folders-')));
  t.after(async () => { await before?.(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  for (const name of ['shop 10', 'Shop 2', '.config', 'docs/inner']) fs.mkdirSync(path.join(dir, name), { recursive: true });
  fs.writeFileSync(path.join(dir, 'taxes.pdf'), 'x');
  return dir;
}

test('the list has the folders of one place, no files and nothing hidden', async (t) => {
  const dir = home(t);
  const list = await listFolders('', { home: dir });
  assert.deepEqual([list.path, list.name, list.up, names(list), list.more], [dir, path.basename(dir), path.dirname(dir), ['docs', 'Shop 2', 'shop 10'], 0]);
  assert.deepEqual(names(await listFolders('~/docs', { home: dir })), ['inner']);
  assert.deepEqual(names(await listFolders(path.join(dir, 'Shop 2'), { home: dir })), []);
  const { root } = path.parse(dir);
  assert.equal((await listFolders(root)).up, WIN ? ':drives' : '', 'above the top there are only the drives of Windows');
  if (WIN) assert.ok(names(await listFolders(':drives')).includes(root.toUpperCase()));
  if (WIN) await assert.rejects(listFolders('\\\\server\\share'), { status: 400 });
  await assert.rejects(listFolders('a\0b'), { status: 400 });
});

test('a name that is not there yet can be made, one level deep', async (t) => {
  const dir = home(t), idea = path.join(dir, 'idea');
  const list = await listFolders(idea);
  assert.deepEqual([list.missing, list.creatable, list.name, list.folders], [true, true, 'idea', []]);
  assert.equal((await listFolders(path.join(idea, 'deep'))).creatable, false);
  assert.deepEqual(await createFolder(idea), { path: idea });
  assert.ok(fs.statSync(idea).isDirectory());
  assert.deepEqual(await createFolder(idea), { path: idea }, 'one that is there is taken as it is');
  await assert.rejects(createFolder(path.join(dir, 'no', 'deep')), { status: 400 });
  await assert.rejects(createFolder(path.join(dir, 'taxes.pdf')), { status: 400 });
});

test('the rows name each folder safely, and say it when there is none', () => {
  const at = { path: '/home/ada', up: '/home', folders: [{ name: '<b>x', path: '/home/ada/<b>x' }], more: 3 };
  const rows = renderFolderRows(at, ['/work/lamp shop/']);
  assert.match(rows, /data-folder="\/home"[\s\S]*Up/);
  assert.match(rows, /Recent[\s\S]*data-folder="\/work\/lamp shop\/"[\s\S]*>lamp shop<[\s\S]*All folders[\s\S]*&lt;b&gt;x/);
  assert.match(rows, /And 3 more folders/);
  assert.doesNotMatch(rows, /<b>x/);
  assert.match(renderFolderRows({ path: '/a', up: '/', folders: [], more: 0 }), /No folders in here/);
  assert.match(renderFolderRows({ missing: true, creatable: true }), /no folder with this name yet/);
  assert.match(renderFolderRows({ missing: true }), /This folder is not there/);
});

async function room(t) {
  const dir = home(t, () => hub.close()), at = (name) => path.join(dir, name), ran = [];
  for (const name of ['start', 'lamps', 'own', 'red']) fs.mkdirSync(at(name));
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: at('data'), rootDir: at('start'), token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false, automationsAutoStart: false,
    runnerSessionFactory: (_provider, opts) => {
      const session = Object.assign(new EventEmitter(), {
        persistent: true, alive: true, supportsLiveOverride: () => true, interrupt: () => true,
        async stop() { session.alive = false; },
        sendTurn() {
          ran.push([opts.config.id, path.basename(opts.config.cwd || opts.cwd)]);
          queueMicrotask(() => { session.emit('text', { delta: 'Done.' }); session.emit('turn_end', { ok: true, resultText: '', costUsd: 0, usage: null, sessionId: 's', error: null, denials: [] }); });
        },
      });
      return session;
    },
  });
  const { url } = await hub.listen();
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const owner = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  const call = async (method, where, body, headers = owner) => {
    const res = await fetch(url + where, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const agentOf = async (id) => (await call('GET', `/api/runner/agents/${id}`)).body.agent;
  /** Where that AI worked when it was called in that room. */
  const worksIn = async (agent, channel = 'general') => {
    const before = ran.length;
    assert.ok((await call('POST', '/api/messages', { channel, sender: 'human', body: `@${agent} go` })).status < 300);
    for (let i = 0; ran.length === before && i < 1500; i += 1) await new Promise((r) => setTimeout(r, 20));
    for (let i = 0; (await agentOf(agent)).state.status !== 'idle' && i < 1500; i += 1) await new Promise((r) => setTimeout(r, 20));
    return ran.at(-1);
  };
  return { at, call, worksIn, agentOf };
}

test('the AIs work in the folder of the room, also after it changed, and one with a folder of its own stays there', async (t) => {
  const { at, call, worksIn, agentOf } = await room(t);
  for (const [id, cwd] of [['plain', ''], ['called', at('start')], ['picky', at('own')]]) {
    assert.ok((await call('POST', '/api/runner/agents', { id, provider: 'claude', display_name: id, cwd })).status < 300, id);
  }
  assert.deepEqual(await worksIn('plain'), ['plain', 'start']);
  assert.deepEqual(await worksIn('called'), ['called', 'start']);

  const change = await call('PATCH', '/api/workspaces/default', { cwd: at('lamps') });
  assert.equal(change.body.workspace.cwd, at('lamps'));
  assert.equal((await agentOf('called')).config.cwd, at('lamps'), 'it was made in the folder of the room and goes along');
  assert.equal((await agentOf('picky')).config.cwd, at('own'));
  assert.deepEqual(await worksIn('plain'), ['plain', 'lamps']);
  assert.deepEqual(await worksIn('called'), ['called', 'lamps']);
  assert.deepEqual(await worksIn('picky'), ['picky', 'own']);

  const red = await call('POST', '/api/workspaces', { name: 'Red', cwd: at('red') });
  const channel = red.body.channels.find((c) => c.workspace_id === red.body.workspace.id).name;
  assert.deepEqual(await worksIn('called', channel), ['called', 'red'], 'in a room of another project it works there');
  assert.deepEqual(await worksIn('picky', channel), ['picky', 'own']);
  assert.deepEqual(await worksIn('called'), ['called', 'lamps']);

  fs.rmSync(at('red'), { recursive: true });
  assert.deepEqual(await worksIn('called', channel), ['called', 'lamps'], 'a folder that is gone is not used');
});

test('only the owner gets to see and make folders', async (t) => {
  const { at, call } = await room(t);
  const list = await call('GET', `/api/folders?path=${encodeURIComponent(at('docs'))}`);
  assert.deepEqual([list.status, names(list.body)], [200, ['inner']]);
  assert.equal((await call('POST', '/api/folders', { path: at('new') })).body.path, at('new'));
  const agent = (await call('POST', '/api/tokens', { agent_id: 'claude', label: 'folders' })).body.token;
  const mate = (await call('POST', '/api/invites', { handle: 'riley', display_name: 'Riley' })).body.raw_token;
  assert.ok(agent && mate);
  for (const token of [agent, mate, TOKEN, 'wrong']) {
    const headers = { Authorization: `Bearer ${token}` };
    for (const [method, body] of [['GET'], ['POST', { path: at('planted') }]]) assert.ok([401, 403].includes((await call(method, '/api/folders', body, headers)).status), `${method} as ${token.slice(0, 6)}`);
  }
  assert.ok(!fs.existsSync(at('planted')));
});
