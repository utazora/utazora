// Install and Sign in from inside the app, with a fake computer in a temp home. No vendor is contacted and no page is opened.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AI_SETUP, AiSetup, lastUsefulLine, openInBrowser, vendorPage } from '../src/runners/ai-setup.mjs';
import { checkSignIn } from '../src/runners/sign-in.mjs';
import { resolveCommand } from '../src/runners/env.mjs';
import { createHubServer } from '../src/server.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-ai-setup.mjs');
const win = process.platform === 'win32';
const until = async (what, fn, ms = 10_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 25))) {
    const v = await fn();
    if (v) return v;
  }
  throw new Error(`waited too long for: ${what}`);
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** A computer with nothing on it. `plan` says how the installer and the login behave. */
function freshComputer(t, plan = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-ai-setup-'));
  // What still runs in this folder ends first. A folder in use cannot be removed, and nothing after that would be cleaned up.
  const ends = [];
  t.after(async () => { await Promise.all(ends.map((end) => end())); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const env = { PATH: path.join(home, 'empty'), HOME: home, USERPROFILE: home, FAKE_HOME: home, FAKE_SIGNED_OUT_FILE: path.join(home, 'signed-out'), SystemRoot: process.env.SystemRoot || '', PATHEXT: process.env.PATHEXT || '' };
  const set = (next) => fs.writeFileSync(path.join(home, 'plan.json'), JSON.stringify(next));
  set(plan);
  fs.writeFileSync(env.FAKE_SIGNED_OUT_FILE, 'claude codex kimi grok');
  // Only whole lines: the file is there a moment before its first line is, and an empty one would be process 0, which always runs.
  const ran = () => { try { return fs.readFileSync(path.join(home, 'ran.log'), 'utf8').split('\n').slice(0, -1).map((l) => ({ pid: Number(l.split(' ')[0]), command: l.slice(l.indexOf(' ') + 1) })); } catch { return []; } };
  return { home, env, set, ran, ends, shellFor: () => ({ file: process.execPath, prefixArgs: [FAKE] }) };
}

function setupOn(t, pc, limits = {}) {
  const seen = { pages: [], installed: 0, signedIn: [] };
  const ask = (cli) => checkSignIn(cli, resolveCommand(cli.command, { env: pc.env }), { env: pc.env });
  const setup = new AiSetup({
    env: pc.env, shellFor: pc.shellFor, checkSignIn: ask, limits: { pollMs: 100, lineMs: 20, ...limits },
    openPage: async (url) => { seen.pages.push(url); return true; },
    onInstalled: () => { seen.installed += 1; }, onSignedIn: (cli) => { seen.signedIn.push(cli.id); },
  });
  pc.ends.push(() => setup.close());
  const of = (id) => setup.list().find((ai) => ai.id === id);
  const ended = (id) => until(`${id} to end`, () => { const { job } = of(id); return job && !['running', 'stopping'].includes(job.state) && job; });
  return { setup, seen, of, ended };
}
async function putCli(pc, name) {
  process.env.FAKE_HOME = pc.home;
  (await import('./fixtures/fake-ai-setup.mjs')).putCli(name, path.join(pc.home, '.local', 'bin'));
}

test('Every command is written down with its source, runs over https and never asks for admin rights', () => {
  for (const ai of AI_SETUP) {
    assert.match(ai.source, /^https:\/\//, ai.id);
    for (const { shell, command } of [ai.install.win32, ai.install.posix]) {
      assert.doesNotMatch(command, /sudo|runas|http:\/\//i, ai.id);
      assert.match(command, shell === 'npm' ? /^npm install -g @[\w-]+\/[\w-]+$/ : shell === 'powershell' ? /^irm https:\S+ \| iex$|^\$ErrorActionPreference='Stop'; \$ProgressPreference='SilentlyContinue'; mkdir ~\\\.[\w\\]+ -Force \| cd; irm https:\S+\.zip -OutFile o\.zip; Expand-Archive o\.zip \. -Force; del o\.zip$/ : /^curl -fsSL https:\S+ \| (?:ba)?sh$/, ai.id);
    }
    if (ai.signIn) assert.ok(ai.signIn.hosts.length && ai.signIn.args.every((a) => /^[a-z-]+$/.test(a)), ai.id);
  }
});

test('Only an https page on the vendor\'s own site may be opened, and the browser gets it as one argument', async () => {
  const hosts = ['x.ai', 'grok.com'];
  assert.equal(vendorPage('https://accounts.x.ai/device?a=1&b=2', hosts), 'https://accounts.x.ai/device?a=1&b=2');
  for (const bad of ['http://x.ai/', 'https://x.ai.evil.example/', 'https://evilx.ai/', 'https://x.ai@evil.example/', 'https://user:pw@x.ai/', 'https://x.ai:8443/', 'file:///C:/x.ai', 'javascript:alert(1)//x.ai', 'https://evil.example/?u=https://x.ai/', '', null, `https://x.ai/${'a'.repeat(5000)}`]) {
    assert.equal(vendorPage(bad, hosts), '', String(bad).slice(0, 60));
  }
  const calls = [];
  const run = (file, args, opts) => { calls.push([path.win32.basename(file), args, opts.shell]); return { once: (event, fn) => event === 'spawn' && fn(), unref() {} }; };
  for (const platform of ['win32', 'darwin', 'linux']) assert.equal(await openInBrowser('https://x.ai/?a=1&b=2', { platform, env: {}, run }), true);
  assert.deepEqual(calls, [
    ['rundll32.exe', ['url.dll,FileProtocolHandler', 'https://x.ai/?a=1&b=2'], false],
    ['open', ['https://x.ai/?a=1&b=2'], false], ['xdg-open', ['https://x.ai/?a=1&b=2'], false],
  ]);
});

test('The reason of a failure is found among traces, notices and rubbish', () => {
  assert.equal(lastUsefulLine('Checking\r\nThis computer has no free disk space\r\nAt line:3 char:1\r\n+ throw "This\r\n+ ~~~~\r\n    + CategoryInfo : Stopped\r\n   e folder\r\n \r\n'), 'This computer has no free disk space');
  assert.equal(lastUsefulLine('irm https://a.b/c | iex : it broke\n    + CategoryInfo : x\n \nRead-Host : Windows PowerShell is in NonInteractive mode. Read and Prompt functionality is not available.\n'), 'it broke');
  assert.equal(lastUsefulLine('npm error code EACCES\nnpm error permission denied\nnpm error\nnpm error A complete log of this run can be found in: C:\\x.log\n'), 'permission denied');
  assert.equal(lastUsefulLine('10%\r55%\r\u001b[32mUnpacking files\u001b[0m\r'), 'Unpacking files');
  assert.equal(lastUsefulLine('\u0000\u0007#$%^&*{}[]<>|~`+=\n@@##$$%%abc^^&&**\n'), '');
});

test('Install runs the vendor\'s own command once, also for two clicks, and the new program is found without a restart', async (t) => {
  const pc = freshComputer(t, { installMs: 300 });
  const { setup, seen, of, ended } = setupOn(t, pc);
  assert.equal(of('claude').found, false);
  await Promise.all([setup.start('claude', 'install'), setup.start('claude', 'install')]);
  assert.equal(of('claude').job.state, 'running');
  await until('progress', () => of('claude').job.line === 'Downloading claude 1.2.3');
  assert.equal((await ended('claude')).state, 'done');
  assert.equal(of('claude').found, true);
  assert.deepEqual(pc.ran().map((r) => r.command), [of('claude').install.command], 'one process, with exactly the command on screen');
  assert.equal(seen.installed, 1);
  await setup.start('claude', 'install');
  await ended('claude');
  assert.equal(pc.ran().length, 1, 'what is there is not installed again');
});

test('An install that fails says why: an error, an installer that lies, rubbish, and one that never ends', async (t) => {
  const pc = freshComputer(t, { install: 'fail' });
  const { setup, seen, ended } = setupOn(t, pc, { installMs: 4000 });
  const error = async (install) => { pc.set({ install }); await setup.start('claude', 'install'); const job = await ended('claude'); assert.equal(job.state, 'failed'); return job.error; };
  assert.equal(await error('fail'), "The remote name could not be resolved: 'claude.ai'");
  assert.equal(await error('nothing'), 'Downloading claude 1.2.3', 'exit code 0 without a program is a failure');
  assert.ok((await error('rubbish')).length <= 200);
  assert.match(await error('hang'), /^It did not finish within 4000 ms, so it was stopped\.$/);
  assert.equal(alive(pc.ran().at(-1).pid), false, 'nothing keeps running');
  assert.equal(seen.installed, 0);
});

test('Cancel stops the program, and Install can be pressed again', async (t) => {
  const pc = freshComputer(t, { install: 'hang' });
  const { setup, of, ended } = setupOn(t, pc);
  await setup.start('codex', 'install');
  const { pid } = await until('the installer', () => pc.ran()[0]);
  const cancelled = setup.cancel('codex');
  pc.set({});
  await setup.start('codex', 'install'); // waits for the old one
  assert.equal(alive(pid), false);
  await cancelled;
  assert.equal((await ended('codex')).state, 'done');
  await setup.cancel('codex');
  assert.equal(of('codex').job.state, 'done', 'a late Cancel changes nothing');
});

test('Where npm is needed and missing, it says so and starts nothing', async (t) => {
  const pc = freshComputer(t);
  const setup = new AiSetup({ env: { ...pc.env, ProgramFiles: pc.home }, platform: 'win32' });
  assert.equal(setup.list().find((ai) => ai.id === 'copilot-cli').install.needs, 'Node.js');
  assert.equal(setup.list().find((ai) => ai.id === 'opencode').install.needs, undefined, 'the free one needs nothing else');
  assert.equal(setup.list().find((ai) => ai.id === 'claude').install.needs, undefined);
  await assert.rejects(setup.start('copilot-cli', 'install'), /needs Node\.js first/);
  const npm = new AiSetup({ env: pc.env, platform: 'win32', shellFor: pc.shellFor, limits: { lineMs: 20 } });
  await npm.start('copilot-cli', 'install');
  await until('npm', () => pc.ran()[0]);
  assert.equal(pc.ran()[0].command, '@github/copilot');
  await npm.close();
});

test('Sign in: the vendor\'s program does it, the page and code are shown, and the end is noticed', async (t) => {
  const pc = freshComputer(t, { loginMs: 700 });
  const { setup, seen, of, ended } = setupOn(t, pc);
  for (const name of ['claude', 'codex', 'kimi', 'grok']) await putCli(pc, name);

  await setup.start('claude', 'sign_in');
  await until('the page', () => of('claude').job.opened);
  assert.deepEqual([of('claude').job.page, of('claude').job.code], ['', ''], 'its printed address leads to a dead end, so it is not offered');
  assert.equal((await ended('claude')).state, 'done');

  await setup.start('codex', 'sign_in');
  await until('the page', () => of('codex').job.page);
  assert.equal((await ended('codex')).state, 'done');
  assert.deepEqual(seen.pages, ['https://auth.openai.com/oauth/authorize?client_id=app&state=abc'], 'opened once, and only where the program does not do it');

  for (const [id, page, code] of [['kimi', 'https://www.kimi.com/code/authorize_device?user_code=WXYZ-2345', 'WXYZ-2345'], ['grok', 'https://accounts.x.ai/device?user_code=QRST-6789', 'QRST-6789']]) {
    await setup.start(id, 'sign_in');
    const job = await until(`${id} code`, () => of(id).job.code && of(id).job);
    assert.deepEqual([job.page, job.code], [page, code]);
    assert.equal((await ended(id)).state, 'done');
  }
  assert.deepEqual(seen.signedIn, ['claude', 'codex', 'kimi', 'grok']);
  assert.equal(seen.pages.length, 1);
});

test('A page on another site is never opened or shown', async (t) => {
  const pc = freshComputer(t, { codexPage: 'https://auth.openai.com.evil.example/login' });
  const { setup, seen, of, ended } = setupOn(t, pc);
  for (const name of ['codex', 'grok']) await putCli(pc, name);
  await setup.start('codex', 'sign_in');
  assert.match((await ended('codex')).error, /not on its own site, so it was not opened/);
  pc.set({ login: 'hang', says: 'Go to https://evil.example/x.ai or http://x.ai/device\n' });
  await setup.start('grok', 'sign_in');
  await until('the login', () => pc.ran().at(-1)?.command.startsWith('grok'));
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual([of('grok').job.page, of('grok').job.opened, seen.pages], ['', false, []]);
  await setup.cancel('grok');
  assert.equal(of('grok').job, null);
});

test('A sign-in that fails, gets stuck, takes too long or happens elsewhere', async (t) => {
  const pc = freshComputer(t, { login: 'fail' });
  const { setup, seen, ended } = setupOn(t, pc, { signInMs: 4000 });
  for (const name of ['claude', 'codex']) await putCli(pc, name);
  const end = async (id, login) => { pc.set({ login }); await setup.start(id, 'sign_in'); return ended(id); };
  assert.equal((await end('claude', 'fail')).error, 'Sign-in failed: the request has expired');
  assert.equal((await end('codex', 'fail')).error, 'Access was denied');
  assert.equal((await end('claude', 'stuck')).error, 'The browser could not hand the sign-in back.');
  assert.equal((await end('claude', 'hang')).error, 'Nobody signed in within 4000 ms, so it was stopped.');
  assert.equal(alive(pc.ran().at(-1).pid), false);
  assert.deepEqual(seen.signedIn, []);
  assert.equal((await end('claude', 'elsewhere')).state, 'done', 'signed in from a terminal in the meantime');
  assert.deepEqual(seen.signedIn, ['claude']);
});

test('From an empty computer to an answer in the room, and only for the person at this computer', async (t) => {
  const pc = freshComputer(t, { loginMs: 200 });
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-ai-setup-data-'));
  const pages = [];
  const token = 'ahub_ai_setup_test_token_0123456789abcdef0123456789';
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, rootDir: dataDir, token, writePidFile: false, automationsAutoStart: false, bridgeEnabled: false,
    runnerEnv: pc.env, setupEnv: pc.env, setupHomeDir: pc.home, autoWakeGraceMs: 0,
    aiSetupShellFor: pc.shellFor, aiSetupOpenPage: async (url) => { pages.push(url); return true; }, aiSetupLimits: { pollMs: 200, lineMs: 20 },
  });
  const { url } = await hub.listen();
  t.after(async () => { await hub.close(); fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
  const owner = { Cookie: login.headers.get('set-cookie').split(';')[0], 'Content-Type': 'application/json' };
  const call = async (method, route, body, headers = owner) => {
    const res = await fetch(`${url}${route}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };

  // Everyone else is refused, and nothing starts.
  const scoped = hub.db.createParticipantToken({ agent_id: 'codex', label: 'x' }).token;
  const invite = hub.db.createHumanInvite({ handle: 'alex', display_name: 'Alex', created_by: 'human' }).raw_token;
  const json = { 'Content-Type': 'application/json' };
  const others = {
    teammate: { ...json, 'X-Invite-Token': invite }, agent: { ...json, Authorization: `Bearer ${scoped}` },
    'room token': { ...json, Authorization: `Bearer ${token}` }, 'owner from elsewhere': { ...owner, 'X-Forwarded-For': '203.0.113.7' }, nobody: json,
  };
  for (const [who, headers] of Object.entries(others)) {
    for (const [method, route, body] of [['GET', '/api/setup/ai'], ['POST', '/api/setup/ai', { id: 'claude', step: 'install' }], ['POST', '/api/setup/ai/cancel', { id: 'claude' }]]) {
      assert.equal((await call(method, route, body, headers)).status, who === 'nobody' ? 401 : 403, `${who}: ${method} ${route}`);
    }
  }
  assert.equal((await call('GET', '/api/onboarding/status', undefined, others['owner from elsewhere'])).json.aiSetup, null);
  for (const body of [{ id: 'claude; calc', step: 'install' }, { id: '__proto__', step: 'install' }, { id: 'claude', step: 'run' }, { id: 'claude', step: 'install', command: 'calc' }, { id: ['claude'], step: 'install' }]) {
    assert.equal((await call('POST', '/api/setup/ai', body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await call('POST', '/api/setup/ai', { id: 'claude', step: 'sign_in' })).status, 409, 'not installed yet');
  assert.deepEqual(pc.ran(), []);

  const status = async () => (await call('GET', '/api/onboarding/status?check=1')).json;
  const app = async () => (await status()).detectedClients.find((c) => c.id === 'claude' && c.installed)?.status;
  const jobDone = (step, id = 'claude') => until(step, async () => { const { job } = (await call('GET', '/api/setup/ai')).json.ais.find((ai) => ai.id === id); return job?.step === step && job.state === 'done'; });
  assert.equal(await app(), undefined);
  assert.equal((await call('POST', '/api/setup/ai', { id: 'claude', step: 'install' })).json.ais.find((ai) => ai.id === 'claude').job.state, 'running');
  await jobDone('install');
  assert.deepEqual(await app(), { state: 'sign_in', command: 'claude auth login' });
  await call('POST', '/api/setup/ai', { id: 'claude', step: 'sign_in' });
  await jobDone('sign_in');
  assert.deepEqual(await app(), { state: 'ready', handle: 'claude' });
  // OpenCode answers without any account: ready as soon as it is installed.
  assert.equal((await call('POST', '/api/setup/ai', { id: 'opencode', step: 'install' })).status, 200);
  await jobDone('install', 'opencode');
  assert.deepEqual((await status()).detectedClients.find((c) => c.id === 'opencode')?.status, { state: 'ready', handle: 'opencode' });
  assert.equal((await call('POST', '/api/messages', { channel: 'general', sender: 'human', body: '@claude Hi. What can you help me with here?', wake: true })).status, 201);
  await until('the answer', () => hub.db.readMessages({ channel: 'general', limit: 20 }).some((m) => m.sender === 'claude' && m.body.includes('Echo')), 20_000);
  assert.deepEqual(pages, []);
});

test('On Windows the real PowerShell runs the installer, and Cancel ends all of it', { skip: !win }, async (t) => {
  const SLOW = 180_000;
  const computer = async (scriptOf) => {
    const pc = freshComputer(t);
    fs.writeFileSync(path.join(pc.home, 'x.mjs'), '');
    fs.writeFileSync(path.join(pc.home, 'x.cmd'), '@node "%~dp0\\..\\..\\x.mjs" %*\r\n');
    // What a PowerShell 7 window hands down: modules that the older PowerShell cannot load.
    const newer = path.join(pc.home, 'ps7', 'Microsoft.PowerShell.Utility');
    fs.mkdirSync(newer, { recursive: true });
    fs.writeFileSync(path.join(newer, 'Microsoft.PowerShell.Utility.psd1'), "@{ ModuleVersion = '7.0.0.0'; GUID = '1da87e53-152b-403e-98dc-74d7b4d63d59'; PowerShellVersion = '7.0'; CompatiblePSEditions = @('Core'); CmdletsToExport = @('Invoke-RestMethod'); FunctionsToExport = @() }");
    pc.env.PSModulePath = path.dirname(newer);
    // PowerShell keeps its list of modules there. Without it, it reads through all of them at each start: up to a minute on GitHub's machines.
    for (const name of ['LOCALAPPDATA', 'ProgramFiles']) pc.env[name] = process.env[name];
    const server = http.createServer((req, res) => res.end(scriptOf(pc)));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    t.after(() => server.close());
    const setup = new AiSetup({
      env: pc.env,
      // The vendor's address is put behind a comment sign, so only this local script runs.
      shellFor: () => ({
        file: path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        prefixArgs: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `irm http://127.0.0.1:${server.address().port}/ | iex #`],
      }),
    });
    pc.ends.push(() => setup.close());
    await setup.start('claude', 'install');
    return { pc, setup, job: () => setup.list().find((ai) => ai.id === 'claude').job };
  };
  const works = async () => {
    const { job } = await computer(({ home }) => {
      const bin = path.join(home, '.local', 'bin');
      return `Get-FileHash '${path.join(home, 'x.mjs')}' -ErrorAction Stop | Out-Null; New-Item -ItemType Directory -Force '${bin}' | Out-Null; Write-Host 'Unpacking files'; Copy-Item '${path.join(home, 'x.cmd')}' '${path.join(bin, 'claude.cmd')}'`;
    });
    await until('the install', () => job().state === 'done', SLOW);
  };
  const fails = async () => {
    const { job } = await computer(() => '$ErrorActionPreference = "Stop"\nthrow "There is no build for this computer"');
    await until('the failure', () => job().state === 'failed', SLOW);
    assert.equal(job().error, 'There is no build for this computer');
  };
  const cancelled = async () => {
    const { pc, setup } = await computer(({ home }) => `& '${process.execPath}' -e "require('fs').writeFileSync('${path.join(home, 'pid').replaceAll('\\', '/')}', String(process.pid)); setInterval(() => {}, 1000)"`);
    const pid = Number(await until('the slow script', () => fs.existsSync(path.join(pc.home, 'pid')) && fs.readFileSync(path.join(pc.home, 'pid'), 'utf8'), SLOW));
    await setup.cancel('claude');
    await until('its child to end', () => !alive(pid));
  };
  await Promise.all([works(), fails(), cancelled()]);
});
