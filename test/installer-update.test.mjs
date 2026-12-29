import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { downloadInstaller, handoverCommand, installedAs } from '../src/installer-update.mjs';
import { dailyUpdates, isNewVersion } from '../src/public/assets/ux.js';
import { renderToolsSettingsTab } from '../src/public/assets/settings.js';
import { createHubServer } from '../src/server.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-inst-'));
const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');
const INSTALLER = Buffer.from('a new installer '.repeat(20_000));
const until = async (check, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end;) { if (check()) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
};

async function site(handler) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => { server.closeAllConnections(); server.close(); } };
}

test('an installer is kept only when it matches its checksum', async (t) => {
  const dir = tmp();
  const { url, close } = await site((req, res) => {
    if (req.url === '/gone') return res.writeHead(404).end();
    if (req.url === '/stalls') return res.write('some');
    if (req.url === '/elsewhere') return res.writeHead(302, { Location: `http://localhost:${new URL(url).port}/setup.exe` }).end();
    res.writeHead(200, { 'Content-Length': INSTALLER.length }).end(INSTALLER);
  });
  t.after(() => { close(); fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(dir, 'Old_1.0.0_setup.exe'), 'old');
  const seen = [];
  const file = await downloadInstaller({ url: `${url}/setup.exe`, sha256: sha(INSTALLER), dir, name: 'setup.exe', onProgress: (n, total) => seen.push(n / total) });
  assert.deepEqual(fs.readFileSync(file), INSTALLER);
  assert.deepEqual(fs.readdirSync(dir), ['setup.exe'], 'older downloads are gone');
  assert.equal(seen.at(-1), 1);
  for (const [at, sum, why] of [['/setup.exe', sha('other'), /does not match/], ['/gone', sha(INSTALLER), /HTTP 404/], ['/stalls', sha(INSTALLER), /stopped/], ['/elsewhere', sha(INSTALLER), /another site/], ['/setup.exe', '', /checksum/]]) {
    await assert.rejects(downloadInstaller({ url: url + at, sha256: sum, dir, name: 'setup.exe', stalledMs: 400 }), why, at);
    assert.equal(fs.readdirSync(dir).some((f) => f.endsWith('.part')), false, `${at} leaves nothing half done`);
  }
  assert.equal(fs.existsSync(path.join(dir, 'setup.exe')), false);
});

test('only the installed desktop app updates itself', () => {
  const env = { ProgramFiles: 'C:\\Program Files' };
  const app = (dir) => ({ platform: 'win32', env, rootDir: `${dir}\\runtime`, exists: () => true });
  assert.equal(installedAs(app('C:\\Users\\kim\\AppData\\Local\\Utazora')).kind, 'exe');
  assert.equal(installedAs(app('C:\\Program Files\\Utazora')).kind, 'msi');
  assert.equal(installedAs({ ...app('C:\\npm\\_npx\\1'), exists: () => false }), null);
  assert.deepEqual(installedAs({ platform: 'darwin', rootDir: '/Applications/Utazora.app/Contents/Resources/runtime' }), { kind: 'app', target: '/Applications/Utazora.app' });
  assert.equal(installedAs({ platform: 'darwin', rootDir: '/Volumes/Utazora/Utazora.app/Contents/Resources/runtime' }), null);
  assert.equal(installedAs({ platform: 'darwin', rootDir: '/usr/local/lib/node_modules/agent-hub' }), null);
  const image = { APPIMAGE: '/home/kim/Utazora.AppImage', APPDIR: '/tmp/.mount_1' };
  assert.equal(installedAs({ platform: 'linux', env: image, rootDir: '/tmp/.mount_1/usr/lib/Utazora/runtime' }).target, image.APPIMAGE);
  assert.equal(installedAs({ platform: 'linux', env: {}, rootDir: '/usr/lib/Utazora/runtime' }), null);
});

const SLOW = 90_000; // one start of PowerShell takes up to a minute on GitHub's machines
test('the installer starts only after this server has ended', { timeout: 3 * SLOW, skip: process.platform === 'darwin' }, async (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 40, retryDelay: 100 })); // Windows holds the folder until the installer has ended.
  const log = path.join(dir, 'ran.txt');
  const win = process.platform === 'win32';
  const file = path.join(dir, win ? 'fake setup.cmd' : 'New.AppImage');
  const target = path.join(dir, 'Installed.AppImage');
  fs.writeFileSync(file, win ? '@echo off\r\necho %*> "%~dp0ran.txt"\r\n' : `#!/bin/sh\necho "new app" > '${log}'\n`);
  if (!win) fs.writeFileSync(target, 'old app');
  // A server that hands over and then ends, as the real one does.
  const lib = JSON.stringify(new URL('../src/installer-update.mjs', import.meta.url).href);
  const options = JSON.stringify({ file, installed: { kind: win ? 'exe' : 'appimage', target } });
  const server = spawn(process.execPath, ['--input-type=module', '-e', `import { startHandover } from ${lib}; await startHandover(${options}); process.stdout.write('started'); process.stdin.resume().on('data', () => process.exit(0));`], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => server.kill());
  let said = '';
  server.stdout.on('data', (d) => { said += d; });
  assert.ok(await until(() => said === 'started', SLOW));
  await new Promise((r) => setTimeout(r, 2500));
  assert.equal(fs.existsSync(log), false, 'it waits for the server');
  server.stdin.write('end');
  assert.ok(await until(() => fs.existsSync(log) && fs.readFileSync(log, 'utf8').trim(), SLOW), 'it runs once the server is gone');
  assert.equal(fs.readFileSync(log, 'utf8').trim(), win ? '/P /R /UPDATE' : 'new app');
  if (!win) assert.match(fs.readFileSync(target, 'utf8'), /new app/);
});

test('file names never become part of a command', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const evil = '/tmp/a"; rm -rf ~; $(id)';
    const { args, vars } = handoverCommand({ file: evil, installed: { kind: 'app', target: evil }, platform, env: {} });
    assert.equal(args.join(' ').includes('rm -rf ~'), false);
    assert.equal(vars.UTZ_FILE, evil);
  }
});

test('one press downloads, checks and installs, with progress for the owner', async (t) => {
  const dataDir = tmp();
  const name = 'Utazora_9.9.9_x64-setup.exe';
  let sum = sha(INSTALLER);
  const { url, close } = await site((req, res) => {
    if (req.url === '/version.json') return res.end(JSON.stringify({ version: '9.9.9' }));
    if (req.url === '/dl/v9.9.9/SHA256SUMS.txt') return res.end(`${sum}  ${name}\n`);
    if (req.url === `/dl/v9.9.9/${name}`) return res.writeHead(200, { 'Content-Length': INSTALLER.length }).end(INSTALLER);
    res.writeHead(404).end();
  });
  const started = [];
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, token: 'ahub_installer_test_token_002', runnersEnabled: false, automationsAutoStart: false, bridgeEnabled: false,
    selfUpdateBundled: true, selfUpdatePlatform: 'win32', selfUpdateArch: 'x64', updateCheckUrl: `${url}/version.json`, updateDownloadBaseUrl: `${url}/dl`,
    installedAs: { kind: 'exe', target: dataDir }, startHandover: async (o) => started.push(o), allowSelfRestart: false,
  });
  const { url: room } = await hub.listen();
  t.after(async () => { close(); await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 }); });
  const login = await fetch(`${room}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: 'ahub_installer_test_token_002' }) });
  const headers = { Cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  const press = () => fetch(`${room}/api/about/update`, { method: 'POST', headers, body: '{}' });

  sum = sha('something else');
  const bad = await press();
  assert.equal(bad.status, 502);
  assert.match((await bad.json()).error, /nothing was installed/);
  assert.equal(started.length, 0);

  sum = sha(INSTALLER);
  const stop = new AbortController();
  const events = await fetch(`${room}/events`, { headers, signal: stop.signal });
  let text = '';
  const reading = (async () => { for await (const part of events.body) text += Buffer.from(part); })().catch(() => {});
  const good = await (await press()).json();
  assert.equal(good.installing, true);
  assert.equal(good.backup.integrity, 'ok');
  assert.equal(path.basename(started[0].file), name);
  assert.deepEqual(fs.readFileSync(started[0].file), INSTALLER);
  assert.ok(await until(() => /event: update_progress\ndata: \{"version":"9\.9\.9","percent":100\}/.test(text), 3000), 'progress reaches 100');
  stop.abort();
  await reading;
});

test('the daily look for updates is off until it is switched on', () => {
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const day = 86_400_000;
  assert.deepEqual(dailyUpdates(storage, { now: day * 10 }), { on: false, due: false });
  assert.deepEqual(dailyUpdates(storage, { on: true, now: day * 10 }), { on: true, due: true });
  dailyUpdates(storage, { checked: true, now: day * 10 });
  assert.equal(dailyUpdates(storage, { now: day * 10.5 }).due, false);
  assert.equal(dailyUpdates(storage, { now: day * 11 }).due, true);
  assert.equal(isNewVersion(storage, '4.5.0'), false, 'the first start is no update');
  assert.equal(isNewVersion(storage, '4.6.0'), true);
  assert.equal(isNewVersion(storage, '4.6.0'), false);
});

test('settings show one update button at a time', () => {
  const card = (hubUpdateState) => renderToolsSettingsTab({ runnersEnabled: false, hubUpdateState, isOwner: true });
  assert.match(card(null), /Check for Updates/);
  assert.doesNotMatch(card(null), /data-hub-apply-update/);
  assert.match(card({ offer: 'Update to 4.5.0' }), /Update to 4\.5\.0/);
  assert.doesNotMatch(card({ offer: 'Update to 4.5.0' }), /Check for Updates/);
});
