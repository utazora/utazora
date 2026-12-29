// The file viewer: which files the room gives out, how they are found, read and saved, and what the page does with them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { mock } from 'node:test';
import { invalidateFileCache } from '../src/automations.mjs';
import { checkFileName, isSecretFile, keepLineEndings, searchFiles } from '../src/files.mjs';
import {
  askedAbout, askText, besideFile, changedLines, compareCells, diffLines, fileRef, guessSeparator, parseFileSpec, parseTable, patchText, plainMarkdown,
} from '../src/public/assets/file-tools.js';
import { renderMarkdown } from '../src/public/assets/markdown.js';
import { Keychain, memoryBackend } from '../src/runners/keychain.mjs';
import { createHubServer } from '../src/server.mjs';

const WIN = process.platform === 'win32';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=t@example.test', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' });

async function room(t, files, { extra = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'utz-files-')));
  const project = path.join(dir, 'project'), outside = path.join(dir, 'outside'), token = 'files_test_token_0123456789abcdef0123456789';
  const put = (rel, content) => { const at = path.join(project, rel); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, content); return at; };
  fs.mkdirSync(project); fs.mkdirSync(outside);
  for (const [rel, content] of Object.entries(files)) put(rel, content);
  const hub = createHubServer({ host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), rootDir: project, setupHomeDir: path.join(dir, 'home'), token, seed: false, bridgeEnabled: false, runnersEnabled: false, secretKeychain: new Keychain({ backend: memoryBackend() }), ...extra });
  t.after(async () => { mock.restoreAll(); invalidateFileCache(); await hub.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  const { url } = await hub.listen(), json = { 'Content-Type': 'application/json' };
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: json, body: JSON.stringify({ token }) });
  const owner = { Cookie: login.headers.get('set-cookie').split(';')[0] };
  const call = async (where, params = {}, headers = owner) => {
    const res = await fetch(`${url}/api/files/${where}?${new URLSearchParams(params)}`, { headers });
    return { status: res.status, headers: res.headers, body: where === 'raw' && res.ok ? Buffer.from(await res.arrayBuffer()) : await res.json() };
  };
  const post = async (where, body, headers = owner) => {
    const res = await fetch(`${url}${where}`, { method: 'POST', headers: { ...json, ...headers }, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const ws = await fetch(`${url}/api/workspaces/default`, { method: 'PATCH', headers: { ...json, ...owner }, body: JSON.stringify({ cwd: project }) });
  assert.equal(ws.status, 200);
  return { dir, project, outside, url, token, put, call, post, read: (p, more) => call('read', { path: p, ...more }), save: (body, headers) => post('/api/files/save', body, headers) };
}

const refused = (err) => err.status === 400 || err.status === 403;

test('names that Windows, git or a link would read differently are refused before anything is opened', () => {
  for (const bad of ['../x', 'a/../../x', 'a/..', '.git/config', 'a/.GIT/HEAD', 'a\0b', 'a\nb', '/etc/passwd', '\\\\host\\share\\a', '//host/share/a']) {
    for (const platform of ['win32', 'linux']) assert.throws(() => checkFileName(bad, platform), refused, `${platform} ${JSON.stringify(bad)}`);
  }
  for (const bad of ['a.txt:secret', 'a.txt::$DATA', 'C:a.txt', '\\\\?\\C:\\a', 'CON', 'src/nul', 'aux.txt', 'COM1.log', 'lpt¹', 'conout$', '.env.', '.env ', 'a./b', 'a\\..\\..\\b', 'a?b', 'a*b', 'CON .txt']) {
    assert.throws(() => checkFileName(bad, 'win32'), refused, bad);
  }
  for (const good of ['a.js', 'src/a b.js', './src/a.js', '.github/workflows/ci.yml', 'console.js', 'src/common/lpt.js', 'a..b.js', 'ünï/日本.md', '']) {
    checkFileName(good, 'win32'); checkFileName(good, 'linux');
  }
  checkFileName('a:b.txt', 'linux');
  for (const key of ['.env', '.ENV.local', 'a/.env', 'id_rsa', 'k/server.PEM', 'x.key', '.npmrc', '.ssh/config', 'home/.aws/credentials', 'a/.git-credentials', '.codex/auth.json', '.claude/.credentials.json', 'app.keystore']) assert.ok(isSecretFile(key), key);
  for (const plain of ['environment.js', 'src/env.ts', 'keyboard.js', 'auth.json', 'credentials.md', 'monkey.txt', 'src/key/index.js']) assert.ok(!isSecretFile(plain), plain);
});

test('only the owner gets files, and only from the projects of the room', async (t) => {
  const r = await room(t, { 'src/app.js': 'const a = 1;\n', '.env': 'KEY=hunter2\n', 'keys/server.pem': 'x', 'data.txt': 'x\n' });
  const other = path.join(r.dir, 'other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'b.js'), 'b();\n');
  fs.writeFileSync(path.join(r.outside, 'secret.txt'), 'do not show\n');
  const bearer = { Authorization: `Bearer ${r.token}` };
  const routes = [['read', { path: 'src/app.js' }], ['raw', { path: 'src/app.js' }], ['list', {}], ['search', { q: 'app' }], ['find', { path: 'src/app.js', q: 'a' }]];
  const agent = (await r.post('/api/tokens', { agent_id: 'claude', label: 'files' })).body.token;
  const mate = (await r.post('/api/invites', { handle: 'riley', display_name: 'Riley' })).body.raw_token;
  assert.ok(agent && mate);
  const version = sha('const a = 1;\n');
  for (const [who, headers, status] of [['nobody', {}, 401], ['an AI token', { Authorization: `Bearer ${agent}` }, 403], ['a teammate', { 'X-Invite-Token': mate }, 403], ['the master token without API admin', bearer, 403]]) {
    for (const [route, params] of routes) assert.equal((await r.call(route, params, headers)).status, status, `${who}: ${route}`);
    assert.equal((await r.save({ path: 'src/app.js', text: 'x', version }, headers)).status, status, `${who}: save`);
  }
  assert.equal(fs.readFileSync(path.join(r.project, 'src/app.js'), 'utf8'), 'const a = 1;\n');

  const app = await r.read('src/app.js');
  assert.equal(app.status, 200);
  assert.deepEqual([app.body.path, app.body.kind, app.body.text, app.body.version, app.body.editable], ['src/app.js', 'text', 'const a = 1;\n', version, true]);
  assert.equal((await r.read(path.join(r.project, 'src', 'app.js'))).body.path, 'src/app.js', 'a full path inside the project');
  assert.deepEqual((await r.read('src/app.js', { known: version })).body.unchanged, true);
  assert.equal((await r.read('src')).body.folder, true);

  const banned = [path.join(r.outside, 'secret.txt'), '../outside/secret.txt', 'src/../../outside/secret.txt', `${r.project}/../outside/secret.txt`, `${r.project}-evil/x`, '.env', 'src/../.env', 'keys/server.pem', '.git/config',
    path.join(r.dir, 'data', 'secret.token'), '//127.0.0.1/c$/x', '\\\\127.0.0.1\\c$\\x', '\\\\?\\C:\\Windows\\win.ini', '\\\\.\\C:', 'src/app.js\0.png', 'C:/Windows/win.ini', '/etc/passwd', '~/.ssh/id_rsa', 'file:///etc/passwd',
    ...(WIN ? ['src/app.js::$DATA', '.env::$DATA', '.ENV', '.env.', '.env ', 'KEYS/SERVER.PEM', 'src/con', 'nul', 'C:app.js'] : [])];
  for (const bad of banned) {
    for (const route of ['read', 'raw', 'find']) {
      const res = await r.call(route, { path: bad, q: 'x' });
      assert.ok(res.status >= 400 && res.status < 500, `${route} ${bad}: ${res.status}`);
      assert.doesNotMatch(JSON.stringify(res.body), /hunter2|do not show/);
    }
    assert.ok((await r.save({ path: bad, text: 'x', version: 'x' })).status >= 400, bad);
  }
  assert.equal((await r.read(path.join(other, 'b.js'))).status, 403, 'a folder nobody registered');
  assert.equal((await r.post('/api/workspaces', { name: 'Other', cwd: other })).status, 201);
  const b = await r.read(path.join(other, 'b.js'));
  assert.equal(b.body.text, 'b();\n');
  assert.equal((await r.read(b.body.path)).body.text, 'b();\n', 'its path can be asked for again');
  assert.equal((await r.call('list', { path: '../other' })).status, 403);

  const list = (await r.call('list')).body;
  assert.deepEqual(list.files.map((f) => [f.name, Boolean(f.closed)]), [['.env', true], ['data.txt', false]]);
  assert.deepEqual((await r.call('search', { q: '.env' })).body.files, []);
});

test('a link out of the project is not followed, and nobody asks another computer', async (t) => {
  const r = await room(t, { 'src/app.js': 'ok\n', 'keys/id_rsa': 'KEY\n' });
  fs.writeFileSync(path.join(r.outside, 'secret.txt'), 'do not show\n');
  fs.symlinkSync(r.outside, path.join(r.project, 'way-out'), 'junction');
  fs.symlinkSync(path.join(r.project, 'src'), path.join(r.project, 'inside'), 'junction');
  assert.equal((await r.read('way-out/secret.txt')).status, 403);
  assert.equal((await r.call('list', { path: 'way-out' })).status, 403);
  assert.equal((await r.read('inside/app.js')).body.path, 'src/app.js');
  const names = (await r.call('list')).body.folders.map((f) => f.name);
  assert.deepEqual(names, ['inside', 'keys', 'src']);
  try {
    fs.symlinkSync(path.join(r.outside, 'secret.txt'), path.join(r.project, 'note.txt'), 'file');
    fs.symlinkSync(path.join(r.project, 'keys/id_rsa'), path.join(r.project, 'harmless.txt'), 'file');
  } catch { t.diagnostic('no right to make file links here'); }
  if (fs.existsSync(path.join(r.project, 'harmless.txt'))) {
    assert.equal((await r.read('note.txt')).status, 403);
    assert.equal((await r.read('harmless.txt')).status, 403, 'a harmless name for a key');
  }
  const asked = ['realpath', 'stat', 'lstat', 'open'].map((name) => mock.method(fs.promises, name));
  for (const p of ['\\\\127.0.0.1\\none\\a.js', '//127.0.0.1/none/a.js', '\\\\127.0.0.1@80\\none\\a.js']) assert.ok([400, 403].includes((await r.read(p)).status), p);
  assert.ok(!asked.some((m) => m.mock.calls.some((c) => String(c.arguments[0]).includes('127.0.0.1'))), 'the other computer was not asked');
});

test('keys inside a file are hidden without moving a line, and such a file cannot be saved', async (t) => {
  const pem = `-----BEGIN PRIVATE KEY-----\n${'QUJD'.repeat(16)}\n${'REVG'.repeat(16)}\n-----END PRIVATE KEY-----`;
  const text = `one\n${pem}\nsix sk-ant-api03-abcdefghijklmnop\nseven\n`;
  const r = await room(t, { 'conf.txt': text });
  const { body } = await r.read('conf.txt');
  assert.doesNotMatch(body.text, /QUJD|REVG|abcdefghijklmnop/);
  assert.equal(body.text.split('\n').length, text.split('\n').length);
  assert.equal(body.text.split('\n')[6], 'seven');
  assert.deepEqual([body.redacted, body.editable], [true, false]);
  assert.equal((await r.save({ path: 'conf.txt', text: body.text, version: body.version })).status, 403);
  assert.equal(fs.readFileSync(path.join(r.project, 'conf.txt'), 'utf8'), text);
  // The same key at the border of a part of a long file.
  const filler = 'x'.repeat(99);
  const rows = Array.from({ length: 20_000 }, (_, i) => `${i + 1} ${filler}`);
  rows.splice(8_000, 4, ...pem.split('\n'));
  r.put('long.log', rows.join('\n'));
  for (const line of [8_001, 9_002, 9_003, 9_004]) {
    const part = (await r.read('long.log', { line })).body;
    assert.doesNotMatch(part.text, /QUJD|REVG/, String(line));
    assert.equal(part.text.split('\n')[line + 100 - part.part.first], rows[line + 99], 'lines stay where they are');
  }
});

test('a long file comes in parts around the wanted line', async (t) => {
  const rows = Array.from({ length: 60_000 }, (_, i) => `line ${i + 1} ${'·'.repeat(i % 40)}`);
  const r = await room(t, { 'long.log': `${rows.join('\n')}\n`, 'wide.json': `[${'1234567890,'.repeat(200_000)}0]`, 'mixed.txt': `short\n${`${'w'.repeat(3000)}\n`.repeat(900)}end\n` });
  for (const line of [1, 2, 999, 1001, 30_000, 59_999, 60_000, 99_999]) {
    const { body } = await r.read('long.log', { line });
    const { first, last, lines } = body.part, shown = body.text.split('\n'), want = Math.min(line, 60_000);
    assert.equal(lines, 60_000);
    assert.ok(first <= want && want <= last, `${line}: ${first}–${last}`);
    assert.equal(shown.length, last - first + 1);
    assert.equal(shown[want - first], rows[want - 1]);
    assert.equal(shown.at(-1), rows[last - 1]);
    assert.ok(body.text.length <= 600_000 && !body.editable);
  }
  const wide = (await r.read('wide.json')).body;
  assert.deepEqual([wide.part.lines, wide.part.first, wide.part.last], [1, 1, 1]);
  assert.ok(wide.text.length <= 600_000);
  for (const line of [1, 500, 902]) {
    const { part, text } = (await r.read('mixed.txt', { line })).body;
    assert.ok(part.first <= line && line <= part.last && part.lines === 902, `${line}: ${JSON.stringify(part)}`);
    assert.ok(text.split('\n')[line - part.first].length === (line === 1 ? 5 : line === 902 ? 3 : 3000));
  }
  const found = (await r.call('find', { path: 'long.log', q: 'LINE 5999' })).body;
  assert.deepEqual(found.lines, [5999, ...Array.from({ length: 10 }, (_, i) => 59_990 + i)]);
  assert.equal((await r.call('find', { path: 'long.log', q: 'line' })).body.total, 60_000);
});

test('pictures and PDFs are given out inert, everything else says what it is', async (t) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  const r = await room(t, { 'a.png': PNG, 'logo.svg': svg, 'page.html': '<script>alert(1)</script>', 'doc.pdf': '%PDF-1.4\n%x', 'fake.png': '<script>alert(1)</script>', 'fake.pdf': '<html>', 'data.zip': Buffer.from('PK\x03\x04\0\0\0\0'), 'empty.txt': '', 'wide.txt': Buffer.from('\ufeffhé\n', 'utf16le'), 'old.txt': Buffer.from([0x68, 0xe9, 0x0a]) });
  const png = await r.call('raw', { path: 'a.png' });
  assert.deepEqual([png.status, png.headers.get('content-type'), Buffer.compare(png.body, PNG)], [200, 'image/png', 0]);
  for (const file of ['a.png', 'logo.svg']) {
    const { headers } = await r.call('raw', { path: file });
    assert.match(headers.get('content-security-policy'), /default-src 'none'.*; sandbox$/);
    assert.equal(headers.get('x-content-type-options'), 'nosniff');
    assert.equal(headers.get('x-frame-options'), 'DENY');
  }
  const pdf = await r.call('raw', { path: 'doc.pdf' });
  assert.deepEqual([pdf.headers.get('content-type'), pdf.headers.get('x-frame-options'), pdf.headers.get('x-content-type-options')], ['application/pdf', 'SAMEORIGIN', 'nosniff']);
  assert.match(pdf.headers.get('content-security-policy'), /default-src 'none'.*frame-ancestors 'self'/);
  for (const file of ['page.html', 'fake.png', 'fake.pdf', 'data.zip', 'empty.txt']) assert.equal((await r.call('raw', { path: file })).status, 415, file);
  const kinds = {};
  for (const file of ['a.png', 'logo.svg', 'page.html', 'doc.pdf', 'fake.png', 'data.zip', 'empty.txt', 'wide.txt', 'old.txt']) {
    const { body } = await r.read(file);
    kinds[file] = body.kind === 'text' ? [body.text, body.editable] : [body.kind, body.label || body.mime, body.size];
  }
  assert.deepEqual(kinds, {
    'a.png': ['image', 'image/png', PNG.length], 'logo.svg': [svg, true], 'page.html': ['<script>alert(1)</script>', true], 'doc.pdf': ['pdf', 'application/pdf', 11],
    'fake.png': ['<script>alert(1)</script>', true], 'data.zip': ['binary', 'Archive', 8], 'empty.txt': ['', true], 'wide.txt': ['hé\n', false], 'old.txt': ['hé\n', false],
  });
});

test('folders and search leave out what git ignores, and a bare file name still finds its file', async (t) => {
  const r = await room(t, { '.gitignore': 'dist/\n*.log\n', 'src/app.js': 'a\n', 'src/ui/panel-head.js': 'b\n', 'src/ui/index.js': 'c\n', 'lib/index.js': 'd\n', 'dist/app.js': 'e\n', 'x.log': 'f\n', 'docs/Guide 2.md': 'g\n', 'docs/Guide 10.md': 'h\n' });
  git(r.project, 'init', '-q');
  git(r.project, 'add', '.');
  git(r.project, 'commit', '-qm', 'one');
  r.put('src/new.js', 'untracked\n');
  invalidateFileCache();
  const root = (await r.call('list')).body;
  assert.deepEqual([root.folders.map((f) => f.name), root.files.map((f) => f.name)], [['docs', 'lib', 'src'], ['.gitignore']]);
  assert.deepEqual((await r.call('list', { path: 'src' })).body.files.map((f) => f.name), ['app.js', 'new.js']);
  assert.deepEqual((await r.call('list', { path: 'docs' })).body.files.map((f) => f.name), ['Guide 2.md', 'Guide 10.md']);
  assert.deepEqual((await r.call('list', { path: 'dist' })).body.files.map((f) => f.name), ['app.js'], 'an ignored folder can still be opened by name');
  const search = async (q) => (await r.call('search', { q })).body.files.map((f) => f.path);
  assert.deepEqual(await search('app'), ['src/app.js']);
  assert.deepEqual(await search('PANEL'), ['src/ui/panel-head.js']);
  assert.deepEqual(await search('ui index'), ['src/ui/index.js']);
  assert.deepEqual(await search('ui\\ind'), ['src/ui/index.js']);
  assert.deepEqual(await search('pnlhd'), ['src/ui/panel-head.js']);
  assert.deepEqual(await search(''), []);
  fs.rmSync(path.join(r.project, 'src/app.js'));
  assert.deepEqual(await search('app.js'), [], 'git still lists a deleted file');

  const bare = await r.read('panel-head.js');
  assert.deepEqual([bare.status, bare.body.sure, bare.body.files[0].path], [404, true, 'src/ui/panel-head.js']);
  const two = (await r.read('index.js')).body;
  assert.deepEqual([two.sure, two.files.map((f) => f.path)], [false, ['lib/index.js', 'src/ui/index.js']]);
  assert.deepEqual((({ sure, files }) => [sure, files.map((f) => f.path)])((await r.read('project/src/ui/index.js')).body), [true, ['src/ui/index.js']]);
  assert.equal((await r.read('elsewhere/panel-head.js')).body.sure, false, 'another folder was named, so the person decides');
  assert.deepEqual((await r.read('nothing-like-it.js')).body.files, []);
});

test('search answers fast in a project with 100,000 files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'utz-many-'));
  t.after(() => { invalidateFileCache(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
  git(dir, 'init', '-q');
  // Listed by git without being on the disk, so the test stays quick.
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: dir, input: 'x' }).toString().trim();
  const names = Array.from({ length: 100_000 }, (_, i) => `packages/p${i % 300}/src/part-${i % 17}/module-${i}.ts`);
  execFileSync('git', ['update-index', '--index-info'], { cwd: dir, input: names.map((n) => `100644 ${blob}\t${n}\n`).join(''), maxBuffer: 1 << 26 });
  fs.mkdirSync(path.join(dir, 'packages/p99/src/part-8'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'packages/p99/src/part-8/module-99999.ts'), 'x');
  const where = { folders: [dir] };
  assert.ok((await searchFiles('warm up', where)).all >= 100_000);
  for (const q of ['m', 'module', 'module-99999.ts', 'p99 99999', 'mdl99999ts', 'a'.repeat(200)]) {
    const start = performance.now(), found = await searchFiles(q, where), took = performance.now() - start;
    t.diagnostic(`${q.slice(0, 20)}: ${took.toFixed(0)} ms, ${found.total} found`);
    assert.ok(took < 1500, `${q}: ${took} ms`);
    if (/99999/.test(q)) assert.equal(found.files[0]?.path, 'packages/p99/src/part-8/module-99999.ts', q);
  }
});

test('saving writes only over the version that was shown', async (t) => {
  const r = await room(t, { 'a.txt': 'one\r\ntwo\r\nthree\r\n', 'bom.txt': '\ufeffone\ntwo\n', 'shared.txt': 'x\n', 'locked/x.txt': 'x\n' });
  const file = path.join(r.project, 'a.txt');
  const { body: { version } } = await r.read('a.txt');
  const ok = await r.save({ path: 'a.txt', text: 'one\nTWO\nthree\nfour\n', version });
  assert.equal(ok.status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\r\nTWO\r\nthree\r\nfour\r\n', 'line endings stay');
  assert.equal(ok.body.version, sha(fs.readFileSync(file)));
  const late = await r.save({ path: 'a.txt', text: 'gone', version });
  assert.deepEqual([late.status, late.body.conflict], [409, true]);
  assert.equal(fs.readFileSync(file, 'utf8'), 'one\r\nTWO\r\nthree\r\nfour\r\n', 'nothing was written');
  assert.equal((await r.save({ path: 'a.txt', text: '', version: ok.body.version })).status, 200);
  assert.equal(fs.readFileSync(file, 'utf8'), '');

  const bom = (await r.read('bom.txt')).body;
  assert.equal(bom.text, 'one\ntwo\n');
  assert.equal((await r.save({ path: 'bom.txt', text: 'one\ntwo\nthree\n', version: bom.version })).status, 200);
  assert.equal(fs.readFileSync(path.join(r.project, 'bom.txt'), 'utf8'), '\ufeffone\ntwo\nthree\n');

  // The same version saved from several places at once: all but one must be told.
  const { body: shared } = await r.read('shared.txt');
  const both = await Promise.all(['left\n', 'right\n', 'up\n', 'down\n'].map((text) => r.save({ path: 'shared.txt', text, version: shared.version })));
  const statuses = both.map((b) => b.status).sort();
  assert.deepEqual(statuses, [200, 409, 409, 409]);
  assert.equal(fs.readFileSync(path.join(r.project, 'shared.txt'), 'utf8'), ['left\n', 'right\n', 'up\n', 'down\n'][both.findIndex((b) => b.status === 200)]);

  assert.equal((await r.save({ path: 'not-there.txt', text: 'x', version: 'x' })).status, 404, 'saving makes no new files');
  assert.ok(!fs.existsSync(path.join(r.project, 'not-there.txt')));
  assert.equal((await r.save({ path: 'a.txt', text: 'x'.repeat(600_000), version: sha('') })).status, 413);
  assert.equal((await r.save({ path: 'a.txt', version: sha('') })).status, 400);
});

test('lines nobody touched keep their own endings', () => {
  const same = (before, after, want) => assert.equal(keepLineEndings(before, after), want);
  same('a\r\nb\nc\r\n', 'a\nb\nc\n', 'a\r\nb\nc\r\n');
  same('a\r\nb\nc\r\n', 'a\nB\nc\n', 'a\r\nB\r\nc\r\n');
  same('a\nb', 'a\nb\n', 'a\nb\n');
  same('a\nb\n', 'a\nb', 'a\nb');
  same('', 'a\nb', 'a\nb');
  same('a\r\n', '', '');
  same('a\rb\rc', 'a\nb\nc', 'a\rb\rc');
  same('a\r\na\r\na\r\n', 'a\na\n', 'a\r\na\r\n');
});

test('a file name with lines is read the way AIs and tools write it', () => {
  const read = (spec) => Object.values(parseFileSpec(spec)).join(' ');
  assert.equal(read('src/app.js'), 'src/app.js 0 0');
  for (const spec of ['src/app.js:12', 'src/app.js:L12', 'src/app.js#L12', 'src/app.js:12:5', './src/app.js:12']) assert.equal(read(spec), 'src/app.js 12 12');
  for (const spec of ['src/app.js:12-20', 'src/app.js:L12-L20', 'src/app.js#L12-L20', 'src/app.js:L12-20']) assert.equal(read(spec), 'src/app.js 12 20');
  assert.equal(read('C:\\work\\app.js:7'), 'C:\\work\\app.js 7 7');
  assert.equal(read('C:\\work\\app.js'), 'C:\\work\\app.js 0 0');
  assert.equal(read('src/app.js:20-12'), 'src/app.js 20 20');
  assert.equal(read(fileRef({ file: 'src/app.js', line: 3, endLine: 9 })), 'src/app.js 3 9');
  assert.equal(besideFile('docs/plan.md', '../src/app.js'), 'src/app.js');
  assert.equal(besideFile('docs/plan.md', '/src/app.js'), 'src/app.js');
  assert.equal(besideFile('docs/plan.md', '../../other/app.js'), '');
  assert.match(renderMarkdown('See `src/app.js:L12-L20`.', []), /data-open-file="src\/app\.js:12-20"/);
});

test('lines you ask about reach the AIs with their place, and the question is found again beside them', () => {
  const ask = { file: 'src/app.js', line: 12, endLine: 14, code: 'a\n```\nb', lang: 'js' }, text = askText([ask]);
  assert.match(text, /src\/app\.js:L12-L14/);
  const html = renderMarkdown(text, []);
  assert.equal(html.match(/<pre>/g).length, 1, 'a fence inside the lines does not end the block');
  assert.match(html, /data-open-file="src\/app\.js:12-14"/);
  assert.equal(askText([{ ...ask, code: 'x\n'.repeat(500) }]), '`src/app.js:L12-L14`', 'a long piece is named, not pasted');
  assert.equal(askText([{ file: 'src/app.js' }]), '`src/app.js`');
  const messages = [
    { seq: 1, sender: 'human', files: ['src/app.js:L12-L14'] }, { seq: 2, sender: 'claude', files: ['src/app.js:L2'] }, { seq: 3, sender: 'human', files: ['src/app.js', 'src/b.js:L4'] },
    { seq: 4, sender: 'human', files: ['src/app.js:L12-L14'] }, { seq: 5, sender: 'human', files: ['src/app.js:L30'], deleted_at: 'now' },
  ];
  assert.deepEqual(askedAbout(messages, 'src/app.js', ['human']).map((a) => [a.message.seq, a.from, a.to]), [[4, 12, 14]]);
});

test('tables keep quoted cells whole and sort numbers as numbers', () => {
  assert.deepEqual(parseTable('a,b\r\n"x,""y\n1",2\r\n,\r\n3,'), [['a', 'b'], ['x,"y\n1', '2'], ['', ''], ['3', '']]);
  assert.deepEqual(parseTable('a|b\nc|d', '|'), [['a', 'b'], ['c', 'd']]);
  assert.deepEqual(parseTable('"never closed,\nend', ','), [['never closed,\nend']]);
  assert.equal(guessSeparator('name;price\nRye;6,40\nSeed;7,20\n'), ';');
  assert.equal(guessSeparator('name,note\n"a;b;c;d",x\n'), ',');
  assert.equal(guessSeparator('a,b\tc', 'x.tsv'), '\t');
  assert.deepEqual(['10', '9', '', '$1,200'].sort(compareCells), ['9', '10', '$1,200', '']);
});

test('two versions of a file give the changes that lead from one to the other', () => {
  let seed = 7;
  const random = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let round = 0; round < 300; round += 1) {
    const a = Array.from({ length: random(12) }, () => 'abc'[random(3)]), b = Array.from({ length: random(12) }, () => 'abc'[random(3)]), rows = diffLines(a, b);
    assert.deepEqual(rows.filter((r) => r.type !== '+').map((r) => r.text), a);
    assert.deepEqual(rows.filter((r) => r.type !== '-').map((r) => r.text), b);
  }
  assert.deepEqual([...changedLines(['a', 'b', 'c'], ['a', 'x', 'b', 'C'])], [2, 4]);
  assert.equal(patchText('f', ['a', 'b'], ['a', 'b']), '');
  assert.equal(patchText('f', ['1', '2', '3', '4', '5', '6'], ['1', '2', '3', '4', '5', 'x'], 1), '--- a/f\n+++ b/f\n@@ -5 +5 @@\n 5\n-6\n+x');
});

test('HTML in a README becomes Markdown or plain text, and code keeps its own', () => {
  const html = renderMarkdown(plainMarkdown('<h1 align="center">Shop</h1>\n<p><img src="a b.png" alt="Logo" onerror="x()"></p>\n<a href="https://x.example"><b>Go</b></a>\n<script>x()</script>\n<a href="javascript:x()">no</a>\n\n```html\n<p>stays</p>\n```\n'), []);
  assert.match(html, /<h\d[^>]*>Shop<\/h\d>/);
  assert.match(html, /href="https:\/\/x\.example"/);
  assert.match(html.split(/<[^>]+>/).join(''), /&lt;p&gt;stays&lt;\/p&gt;/);
  assert.doesNotMatch(html, /<script|onerror="|href="javascript/);
  assert.match(plainMarkdown('`<p>` and <p>text</p>'), /^`<p>` and text$/);
  for (const text of ['<a href="x">'.repeat(20_000), '<img '.repeat(40_000), '<!--'.repeat(50_000), '```\n'.repeat(50_001)]) {
    const start = performance.now();
    plainMarkdown(text);
    assert.ok(performance.now() - start < 3000);
  }
});
