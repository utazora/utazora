// A computer without any AI, for the tests of Install and Sign in. It plays two parts in a temp home:
//   node fake-ai-setup.mjs <install command>   the shell that would run a vendor's installer
//   FAKE_CLI=<name> node fake-ai-setup.mjs …   the AI that this installer put into ~/.local/bin
// <home>/plan.json says how each part behaves, <home>/ran.log what was started, <home>/signed-out who has no sign-in.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const home = process.env.FAKE_HOME;
const read = (name) => { try { return fs.readFileSync(path.join(home, name), 'utf8'); } catch { return ''; } };
const plan = JSON.parse(read('plan.json') || '{}');
const cli = process.env.FAKE_CLI;
const argv = process.argv.slice(2);
const forever = () => setInterval(() => {}, 1000);
const after = (ms, fn) => setTimeout(fn, ms);
const signIn = () => fs.writeFileSync(path.join(home, 'signed-out'), read('signed-out').replace(cli, ''));

export function putCli(name, dir = path.join(home, '.local', 'bin')) {
  const self = fileURLToPath(import.meta.url);
  fs.mkdirSync(dir, { recursive: true });
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, `${name}.mjs`), `process.env.FAKE_CLI = '${name}';\nawait import(${JSON.stringify(new URL(`file:///${self}`).href)});\n`);
    fs.writeFileSync(path.join(dir, `${name}.cmd`), `@node "%~dp0\\${name}.mjs" %*\r\n`);
  } else {
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nFAKE_CLI=${name} exec "${process.execPath}" "${self}" "$@"\n`, { mode: 0o755 });
  }
}

function install(command) {
  const name = ['claude', 'codex', 'antigravity', 'x.ai', 'kimi', 'qwen', 'opencode', 'copilot'].find((n) => command.includes(n));
  const bin = { antigravity: 'agy', 'x.ai': 'grok' }[name] || name;
  fs.appendFileSync(path.join(home, 'ran.log'), `${process.pid} ${command}\n`);
  process.stdout.write(`Downloading ${bin} 1.2.3\n`);
  if (plan.install === 'fail') {
    process.stderr.write('irm : The remote name could not be resolved: \'claude.ai\'\nAt line:1 char:1\n+ irm https://claude.ai/install.ps1 | iex\n+ ~~~~~~~\n    + CategoryInfo : InvalidOperation\n   eption\n \n');
    process.exitCode = 1;
  } else if (plan.install === 'rubbish') {
    process.stdout.write(Buffer.from(Array.from({ length: 60_000 }, (_, i) => (i * 7919) % 256)));
  } else if (plan.install === 'hang') forever();
  else if (plan.install !== 'nothing') after(plan.installMs || 50, () => putCli(bin));
}

function codexAppServer() {
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const { id, method } = JSON.parse(line);
    if (method === 'initialize') out({ id, result: {} });
    if (method === 'account/read') out({ id, result: { account: read('signed-out').includes('codex') ? null : { type: 'chatgpt' }, requiresOpenaiAuth: true } });
    if (method !== 'account/login/start') return;
    process.stdout.write('not json\n');
    out({ id, result: { type: 'chatgpt', loginId: 'l1', authUrl: plan.codexPage || 'https://auth.openai.com/oauth/authorize?client_id=app&state=abc' } });
    if (plan.login === 'fail') after(100, () => out({ method: 'account/login/completed', params: { loginId: 'l1', success: false, error: 'Access was denied' } }));
    else if (plan.login !== 'hang') after(plan.loginMs || 100, () => { signIn(); out({ method: 'account/login/completed', params: { loginId: 'l1', success: true } }); });
  });
}

function login() {
  fs.appendFileSync(path.join(home, 'ran.log'), `${process.pid} ${cli} ${argv.join(' ')}\n`);
  const say = {
    claude: 'Opening browser to sign in…\nIf the browser didn\'t open, visit: https://claude.com/cai/oauth/authorize?code=true&state=abc\n',
    kimi: '\nOpening browser for Kimi device login: https://www.kimi.com/code/authorize_device?user_code=WXYZ-2345\nIf the browser did not open, paste the URL above and enter code: WXYZ-2345\nCode expires in 900s.\nWaiting for authorization to complete…\n',
    grok: '\u001b[1mTo sign in, open this URL in your browser:\u001b[0m\n\n  https://accounts.x.ai/device?user_code=QRST-6789\n\n  Confirm this code in your browser:\n\n  QRST-6789\n\nWaiting for authorization...\n',
  }[cli];
  // In small pieces, as a pipe may deliver it.
  const text = plan.says || say;
  for (let i = 0; i < text.length; i += 37) process.stderr.write(text.slice(i, i + 37));
  if (plan.login === 'hang') return forever();
  if (plan.login === 'stuck') { process.stdout.write('The browser can\'t return the sign-in to Claude Code automatically. Paste the code shown.\n'); return forever(); }
  if (plan.login === 'elsewhere') { after(200, signIn); return forever(); }
  after(plan.loginMs || 100, () => {
    if (plan.login !== 'fail') return signIn(), process.exit(0);
    process.stderr.write('Sign-in failed: the request has expired\nSee https://example.com/help\n');
    process.exit(1);
  });
}

if (!cli && process.argv[1] === fileURLToPath(import.meta.url)) install(argv.at(-1));
else if (cli === 'codex' && argv[0] === 'app-server' && read('plan.json')) codexAppServer();
else if (cli && argv.includes('login') && !argv.includes('--status')) login();
else if (cli === 'claude') await import('./fake-claude.mjs');
