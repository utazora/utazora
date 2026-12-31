// `claude` and `codex` as they behave with one config folder per account, for the tests of a second account.
// The folder decides everything: whether it is signed in (a file `fake-login` in it), its limits and its sessions.
//   <home>/plan.json   { login: 'fail' | 'hang', loginMs } says how a sign-in goes
//   <home>/env.jsonl   one line for each start: the arguments and the variables that choose an account
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const SEEN = /^(?:CLAUDE_CONFIG_DIR|CLAUDE_CODE_OAUTH_\w+|CLAUDE_CODE_USE_\w+|ANTHROPIC_\w+|CODEX_\w+|OPENAI_\w+|USERPROFILE|HOME)$/;

/** Puts `claude` and `codex` into `dir`, the way an installer would. */
export function putAccountClis(dir, home) {
  fs.mkdirSync(dir, { recursive: true });
  for (const name of ['claude', 'codex']) {
    if (process.platform === 'win32') {
      fs.writeFileSync(path.join(dir, `${name}.mjs`), `process.env.FAKE_CLI = '${name}';\nprocess.env.FAKE_HOME = ${JSON.stringify(home)};\nawait import(${JSON.stringify(new URL(`file:///${self}`).href)});\n`);
      fs.writeFileSync(path.join(dir, `${name}.cmd`), `@node "%~dp0\\${name}.mjs" %*\r\n`);
    } else {
      fs.writeFileSync(path.join(dir, name), `#!/bin/sh\nFAKE_CLI=${name} FAKE_HOME='${home}' exec "${process.execPath}" "${self}" "$@"\n`, { mode: 0o755 });
    }
  }
}

/** Marks a config folder as signed in, as the vendor's own login would. */
export function signInFolder(folder) {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'fake-login'), 'yes');
  fs.rmSync(path.join(folder, 'fake-signed-out'), { force: true });
}
/** The login ran out or was taken back. A program that runs notices it with its next turn. */
export function signOutFolder(folder) {
  fs.rmSync(path.join(folder, 'fake-login'), { force: true });
  fs.writeFileSync(path.join(folder, 'fake-signed-out'), 'claude codex');
}

async function play(cli, home) {
  const argv = process.argv.slice(2);
  const folder = (cli === 'claude' ? process.env.CLAUDE_CONFIG_DIR : process.env.CODEX_HOME) || path.join(home, `.${cli}`);
  const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
  const plan = JSON.parse(read(path.join(home, 'plan.json')) || '{}');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => SEEN.test(k)));
  fs.appendFileSync(path.join(home, 'env.jsonl'), `${JSON.stringify({ cli, pid: process.pid, argv, env })}\n`);

  const isIn = () => fs.existsSync(path.join(folder, 'fake-login'));
  const login = (done) => {
    if (plan.login === 'hang') return;
    setTimeout(() => { if (plan.login !== 'fail') signInFolder(folder); done(plan.login !== 'fail'); }, plan.loginMs || 100);
  };
  const signOut = () => signOutFolder(folder);
  if (cli === 'claude' && argv[0] === 'auth') {
    if (argv[1] === 'logout') return signOut();
    if (argv[1] === 'status') {
      process.stdout.write(JSON.stringify({ loggedIn: isIn(), authMethod: isIn() ? 'claude.ai' : 'none' }));
      process.exitCode = isIn() ? 0 : 1;
      return;
    }
    process.stdout.write("Opening browser to sign in…\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=abc\n");
    const wait = setInterval(() => {}, 1000);
    return login((ok) => { clearInterval(wait); if (!ok) process.stderr.write('Sign-in failed: the request has expired\n'); process.exitCode = ok ? 0 : 1; });
  }
  if (cli === 'codex' && argv[0] === 'logout') return signOut();
  // Codex refuses to start in a folder that is not there.
  if (cli === 'codex' && process.env.CODEX_HOME && !fs.existsSync(folder)) { process.stderr.write(`CODEX_HOME points to ${folder}, which does not exist\n`); process.exitCode = 1; return; }

  // Everything else is the usual fake, signed in or not as this folder says.
  if (!isIn()) { fs.mkdirSync(folder, { recursive: true }); signOutFolder(folder); }
  process.env.FAKE_SIGNED_OUT_FILE = path.join(folder, 'fake-signed-out');
  // Install the protocol reader before the login reader can consume initialize.
  await import(cli === 'claude' ? './fake-claude.mjs' : './fake-codex.mjs');
  if (cli === 'codex' && argv[0] === 'app-server') {
    const rl = readline.createInterface({ input: process.stdin });
    rl.on('line', (line) => {
      const { id, method } = JSON.parse(line);
      if (method !== 'account/login/start') return;
      const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
      out({ id, result: { type: 'chatgpt', loginId: 'l1', authUrl: 'https://auth.openai.com/oauth/authorize?client_id=app&state=abc' } });
      login((ok) => out({ method: 'account/login/completed', params: { loginId: 'l1', success: ok, error: ok ? null : 'Access was denied' } }));
    });
  }
}

if (process.env.FAKE_CLI && process.env.FAKE_HOME) await play(process.env.FAKE_CLI, process.env.FAKE_HOME);
