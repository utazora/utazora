// Installs an AI's command line tool and signs it in from inside the app, for someone who never opens a terminal.
// Every command is written down in AI_SETUP: a request only names an AI and a step. The sign-in happens in the
// vendor's own program and on the vendor's own page, so Utazora sees neither the password nor the token.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveCliSpec } from '../auto-wake.mjs';
import { stripAnsi } from './cli-tools.mjs';
import { buildChildEnv, getStandardCliDirs, killTree, resolveCommand } from './env.mjs';
import { accountEnv } from './plan-limits.mjs';
import { PROVIDERS, redactSecrets } from './schema.mjs';
import { signInCommand } from './sign-in.mjs';

const irm = (url) => ({ shell: 'powershell', command: `irm ${url} | iex` });
const curl = (url, shell = 'bash') => ({ shell: 'sh', command: `curl -fsSL ${url} | ${shell}` });
/** For a vendor without a script for Windows: its own download, unpacked where its script puts it on the other systems. */
const zip = (url, dir) => ({ shell: 'powershell', command: `$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; mkdir ${dir} -Force | cd; irm ${url} -OutFile o.zip; Expand-Archive o.zip . -Force; del o.zip` });
const npm = (name) => ({ shell: 'npm', command: `npm install -g ${name}` });
const QWEN_FILES = 'https://qwen-code-assets.oss-cn-hangzhou.aliyuncs.com/installation';

/**
 * One row per AI. `install` holds the vendor's own command per system and `source` the vendor page it is from (all read on
 * 27 December 2026). `signIn` is left out where the vendor's login only works in a real terminal. Its `hosts` are the
 * only sites whose address is ever opened or shown. `ownPage`: the program opens the page itself.
 */
export const AI_SETUP = Object.freeze([
  {
    id: 'claude', cli: 'claude', name: 'Claude Code', call: 'Claude', account: 'With a paid Claude plan',
    source: 'https://code.claude.com/docs/en/setup',
    install: { win32: irm('https://claude.ai/install.ps1'), posix: curl('https://claude.ai/install.sh') },
    // The address it prints leads to a code that has to be pasted back, so only the page it opens itself is of use.
    signIn: { args: ['auth', 'login'], hosts: ['claude.ai', 'claude.com'], ownPage: true, noLink: true, stuck: /can't return the sign-in|Couldn't start the local listener/i },
  },
  {
    id: 'codex', cli: 'codex', name: 'Codex', call: 'Codex', account: 'With a ChatGPT plan',
    source: 'https://github.com/openai/codex#readme',
    install: { win32: irm('https://chatgpt.com/codex/install.ps1'), posix: curl('https://chatgpt.com/codex/install.sh', 'sh'), env: { CODEX_NON_INTERACTIVE: '1' } },
    // Asked through its app server, which hands over the address instead of opening a page.
    signIn: { args: ['app-server', '--stdio'], hosts: ['auth.openai.com', 'chatgpt.com'], appServer: true },
  },
  {
    // Answers with its free models before anybody signs in. The vendor says that they may learn from what is written.
    id: 'opencode', cli: 'opencode', name: 'OpenCode', call: 'OpenCode', account: 'Free, no account needed. Its free model may learn from what you write.',
    source: 'https://opencode.ai/docs/',
    install: { win32: zip('https://opencode.ai/update/api/latest/cli/opencode/opencode-windows-x64-baseline.zip', '~\\.opencode\\bin'), posix: curl('https://opencode.ai/v2/install') },
  },
  {
    id: 'antigravity', cli: 'agy', name: 'Antigravity', call: 'Antigravity', account: 'Gemini, with a Google account',
    source: 'https://antigravity.google/docs/getting-started?tab=cli',
    install: { win32: irm('https://antigravity.google/cli/install.ps1'), posix: curl('https://antigravity.google/cli/install.sh') },
    signIn: { args: ['login'], hosts: ['accounts.google.com', 'antigravity.google'], ownPage: true },
  },
  {
    id: 'grok', cli: 'grok', name: 'Grok', call: 'Grok', account: 'With the account you use for Grok',
    source: 'https://docs.grok.com/build/overview',
    install: { win32: irm('https://x.ai/cli/unified/install.ps1'), posix: curl('https://x.ai/cli/unified/install.sh') },
    signIn: { args: ['login', '--device-auth'], hosts: ['x.ai', 'grok.com'], ownPage: true },
  },
  {
    id: 'kimi', cli: 'kimi', name: 'Kimi Code', call: 'Kimi', account: 'With a Kimi account',
    source: 'https://www.kimi.com/code/docs/en/kimi-code-cli/guides/getting-started.html',
    install: { win32: irm('https://code.kimi.ai/kimi-code/install.ps1'), posix: curl('https://code.kimi.ai/kimi-code/install.sh') },
    signIn: { args: ['login'], hosts: ['kimi.com', 'kimi.ai'], ownPage: true },
  },
  {
    id: 'copilot-cli', cli: 'copilot', name: 'GitHub Copilot', call: 'Copilot', account: 'With a Copilot plan',
    source: 'https://github.com/github/copilot-cli#readme',
    install: { win32: npm('@github/copilot'), posix: curl('https://gh.io/copilot-install') },
    signIn: { args: ['login'], hosts: ['github.com'], ownPage: true },
  },
  {
    id: 'qwen', cli: 'qwen', name: 'Qwen Code', call: 'Qwen', account: 'Its sign-in needs a terminal',
    source: 'https://github.com/QwenLM/qwen-code#readme',
    install: { win32: irm(`${QWEN_FILES}/install-qwen-standalone.ps1`), posix: curl(`${QWEN_FILES}/install-qwen-standalone.sh`) },
  },
]); // Not Gemini CLI: Google moved its free and personal plans to Antigravity in June 2026.

const LIMITS = { installMs: 20 * 60_000, signInMs: 15 * 60_000, pollMs: 8000, lineMs: 400, keepMs: 10 * 60_000 };
const KEEP_CHARS = 16 * 1024;
const fail = (status, message) => Object.assign(new Error(message), { status });

/** The address if it may be opened: https, on one of the vendor's own hosts, with no user name or port in it. Else ''. */
export function vendorPage(raw, hosts) {
  let url;
  try { url = new URL(raw); } catch { return ''; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || url.href.length > 4096) return '';
  return hosts.some((h) => url.hostname === h || url.hostname.endsWith(`.${h}`)) ? url.href : '';
}

/** Opens a page in the person's normal browser. The address is one argument of a fixed program, and no shell reads it. */
export function openInBrowser(url, { platform = process.platform, env = process.env, run = spawn } = {}) {
  const [file, args] =
    platform === 'win32' ? [path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]]
    : platform === 'darwin' ? ['/usr/bin/open', [url]]
    : ['xdg-open', [url]];
  return new Promise((resolve) => {
    const child = run(file, args, { shell: false, detached: true, stdio: 'ignore', windowsHide: true });
    child.once('error', () => resolve(false));
    child.once('spawn', () => { child.unref(); resolve(true); });
  });
}

const URL_RE = /https?:\/\/[^\s"'<>`]+(?=\s)/g;
// "enter code ABCD-1234", "enter code: …", "Confirm this code in your browser:\n\n  …"
const CODE_RE = /(?<!\b(?:exit|error|status) )\b[Cc]ode(?: in your browser)?:?\s+([A-Z0-9]{4,12}(?:-[A-Z0-9]{2,12}){0,3})(?=\s)/;

const NOISE_RE = /^\+|^npm (?:error|ERR!|notice)\s*$|^npm notice|complete log of this run|NonInteractive mode|^#< CLIXML|^<Objs/i;
const readable = (line) => /\p{L}{3}/u.test(line) && line.replace(/[\p{L}\p{N}\s.,:;'"()/\\@_-]/gu, '').length <= line.length * 0.2;

/** The last line of a program's output that tells a person something. PowerShell puts the place in the script below the message. */
export function lastUsefulLine(output) {
  let last = '';
  let inTrace = false;
  for (const raw of redactSecrets(stripAnsi(output)).split(/[\r\n]+/)) {
    const line = raw.replace(/[\p{Cc}\p{Cf}\ufffd]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (!line) inTrace = false;
    else if (/^At (?:line|\S.*\.ps1):\d+ char:\d+|^\+ (?:CategoryInfo|FullyQualifiedErrorId)/.test(line)) inTrace = true;
    else if (!inTrace && !NOISE_RE.test(line) && readable(line)) last = line;
  }
  return last.replace(/^(?:irm|iex|Invoke-\w+)(?: \S+ \| iex)? : /, '').replace(/^npm (?:error|ERR!) /, '').slice(0, 200);
}

/** npm as its own script next to the Node.js it came with. The Node.js inside the desktop app has none. */
function findNpm(env, platform) {
  const dirs = [...String(env.PATH || env.Path || '').split(platform === 'win32' ? ';' : ':'), ...getStandardCliDirs({ env, platform })];
  if (platform === 'win32') dirs.push(path.join(env.ProgramFiles || 'C:\\Program Files', 'nodejs'));
  for (const dir of dirs.filter(Boolean)) {
    const [script, node] = [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(dir, platform === 'win32' ? 'node.exe' : 'node')];
    if (fs.existsSync(script) && fs.existsSync(node)) return { file: node, prefixArgs: [script], dir };
  }
  return null;
}

function systemShell(kind, { env, platform }) {
  if (kind === 'npm') return findNpm(env, platform);
  if (kind === 'sh') return { file: '/bin/sh', prefixArgs: ['-c'] };
  const file = path.win32.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return { file, prefixArgs: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command'] };
}

export class AiSetup {
  /**
   * `checkSignIn(cli, { fresh })`: 'signed_in', 'signed_out' or 'unknown'. `onChange(id)`: a step moved on.
   * `onInstalled()` and `onSignedIn(cli, id)`: tell the rest of the app. `shellFor` and `openPage` are replaced in tests.
   * `accounts()`: second accounts of these AIs, each with its own `id`, the AI it is `of`, a `label` and its `cli`.
   */
  constructor({ env = process.env, platform = process.platform, shellFor = systemShell, openPage = openInBrowser, checkSignIn, onChange, onInstalled, onSignedIn, accounts, limits } = {}) {
    this.env = env;
    this.platform = platform;
    this.shellFor = (kind) => shellFor(kind, { env, platform });
    this.openPage = openPage;
    this.checkSignIn = checkSignIn || (async () => 'unknown');
    this.onChange = onChange || (() => {});
    this.onInstalled = onInstalled || (() => {});
    this.onSignedIn = onSignedIn || (() => {});
    this.accounts = accounts || (() => []);
    this.limits = { ...LIMITS, ...limits };
    this.jobs = new Map(); // id -> the running step, or how the last one ended
    this.closed = false;
  }

  #installOf(ai) { return ai.install?.[this.platform === 'win32' ? 'win32' : 'posix'] || null; }
  #commandOf(ai) { return resolveCommand(ai.cli, { env: this.env, platform: this.platform }); }
  #cliOf(ai) { return ai.own?.cli || resolveCliSpec(ai.cli); }

  /** The AIs, and after them their second accounts. Those sign in like the first one, in a folder of their own. */
  #rows() {
    return [...AI_SETUP, ...this.accounts().map((own) => ({ ...AI_SETUP.find((ai) => ai.id === own.of), id: own.id, name: own.label, call: own.label, install: null, account: '', own }))];
  }

  /** Every AI with what can be done for it here (`accounts`: it can have more than one), and the step that is running or ended last. */
  list() {
    return this.#rows().map((ai) => {
      const install = this.#installOf(ai);
      const job = this.jobs.get(ai.id);
      if (job?.endedAt && Date.now() - job.endedAt > this.limits.keepMs) this.jobs.delete(ai.id);
      return {
        id: ai.id, ...(ai.own ? { of: ai.own.of } : PROVIDERS[ai.id]?.accountFolderEnv ? { accounts: true } : {}), name: ai.name, call: ai.call, account: ai.account || '', found: Boolean(this.#commandOf(ai)),
        install: install && { command: install.command, source: ai.source, ...(install.shell === 'npm' && !this.shellFor('npm') ? { needs: 'Node.js' } : {}) },
        signIn: Boolean(ai.signIn), command: signInCommand(this.#cliOf(ai)),
        job: this.jobs.has(ai.id) ? { step: job.step, state: job.state, line: job.line, page: job.page, code: job.code, opened: job.opened, error: job.error, endedAt: job.endedAt } : null,
      };
    });
  }

  /** Starts a step. A second click while it runs changes nothing. */
  async start(id, step) {
    const ai = this.#rows().find((a) => a.id === id);
    if (!ai) throw fail(400, 'Utazora does not know this AI');
    if (step !== 'install' && step !== 'sign_in') throw fail(400, "step must be 'install' or 'sign_in'");
    while (this.jobs.get(id)?.state === 'stopping') await this.jobs.get(id).over;
    if (this.closed) throw fail(503, 'Utazora is closing');
    if (this.jobs.get(id)?.state === 'running') return;

    const install = this.#installOf(ai);
    const cmd = this.#commandOf(ai);
    let run;
    if (step === 'install') {
      if (!install) throw fail(400, `${ai.name} has no install command for this computer`);
      const shell = this.shellFor(install.shell);
      if (!shell) throw fail(409, `${ai.name} needs Node.js first. Install it from nodejs.org, then try again.`);
      run = cmd ? async () => '' : (job) => this.#install(job, install, shell);
    } else {
      if (!ai.signIn) throw fail(400, `${ai.name} can only be signed in from a terminal: ${signInCommand(this.#cliOf(ai))}`);
      if (!cmd) throw fail(409, `${ai.name} is not installed yet`);
      run = (job) => this.#signIn(job, cmd);
    }
    const job = { ai, step, state: 'running', line: '', page: '', code: '', opened: false, error: '', stop: null, over: null, endedAt: 0 };
    this.jobs.set(id, job);
    this.onChange(id);
    job.over = run(job).catch((err) => err?.message || String(err)).then((error) => this.#end(job, error));
  }

  /** Stops the running step of this AI and forgets it. */
  async cancel(id) {
    const job = this.jobs.get(id);
    if (!job || job.state !== 'running') return job?.over;
    job.state = 'stopping';
    this.onChange(id);
    job.stop?.();
    return job.over;
  }

  /** Stops what runs and forgets how the last step ended, for an account that goes away. */
  async forget(id) {
    await this.cancel(id);
    this.jobs.delete(id);
  }

  async close() {
    this.closed = true;
    await Promise.all([...this.jobs.keys()].map((id) => this.cancel(id)));
  }

  /** `error` is '' when the step worked. */
  async #end(job, error) {
    clearTimeout(job.lineTimer);
    const cancelled = job.state === 'stopping';
    Object.assign(job, { state: error ? 'failed' : 'done', error, line: '', page: '', code: '', stop: null, endedAt: Date.now() });
    if (cancelled) this.jobs.delete(job.ai.id);
    if (!this.closed && !cancelled && !error) {
      if (job.step === 'install') this.onInstalled();
      else await this.onSignedIn(this.#cliOf(job.ai), job.ai.id);
    }
    if (!this.closed) this.onChange(job.ai.id);
  }

  async #install(job, install, shell) {
    const args = install.shell === 'npm' ? install.command.split(' ').slice(1) : [install.command];
    const extra = { ...job.ai.install.env };
    // Started from a PowerShell 7 window, the older one that ships with Windows would find the wrong modules.
    if (install.shell === 'powershell') extra.PSModulePath = null;
    // Install scripts of npm packages call `node` by name.
    if (shell.dir) extra.PATH = [shell.dir, this.env.PATH || this.env.Path].filter(Boolean).join(path.delimiter);
    const { text, late } = await this.#run(job, shell, args, {
      extra, limitMs: this.limits.installMs, stop: killTree,
      onText: (all) => this.#showLine(job, all),
    });
    if (late) return `It did not finish within ${late}, so it was stopped.`;
    // Only the program itself proves the install: some installers fail and still exit with 0.
    return this.#commandOf(job.ai) ? '' : lastUsefulLine(text) || 'The installer ended without a message.';
  }

  /** Shows the newest line, a few times a second at most. */
  #showLine(job, all) {
    job.lineTimer ||= setTimeout(() => {
      job.lineTimer = null;
      const line = lastUsefulLine(all());
      if (line === job.line || job.state !== 'running') return;
      job.line = line;
      this.onChange(job.ai.id);
    }, this.limits.lineMs);
  }

  async #signIn(job, cmd) {
    const { ai } = job;
    const cli = this.#cliOf(ai);
    // The sign-in may also be done elsewhere, such as in a terminal. A CLI that says yes from the start proves nothing.
    const before = await this.checkSignIn(cli, { fresh: true });
    if (job.state !== 'running') return '';
    let worked = false;
    let trouble = '';
    const done = () => { if (!trouble) { worked = true; setTimeout(() => job.stop?.(), 1000); } }; // time to finish by itself
    const giveUp = (why) => { trouble ||= why; job.stop?.(); };
    const poll = before === 'signed_out' ? setInterval(async () => { if ((await this.checkSignIn(cli)) === 'signed_in' && !worked) done(); }, this.limits.pollMs) : 0;
    try {
      const options = ai.signIn.appServer
        ? this.#appServerSignIn(job, done, giveUp)
        : {
          stop: (child) => child.kill(), // never the whole tree: the browser may have been started from it
          onText: (all) => {
            const text = all();
            if (ai.signIn.stuck?.test(text)) return giveUp('The browser could not hand the sign-in back.');
            this.#readPage(job, text);
          },
        };
      const { code, text, late } = await this.#run(job, cmd, ai.signIn.args, { extra: accountEnv(cli), limitMs: this.limits.signInMs, ...options });
      if (worked) return '';
      if (late) return `Nobody signed in within ${late}, so it was stopped.`;
      if (trouble) return trouble;
      const after = await this.checkSignIn(cli, { fresh: true });
      if (code === 0 ? after !== 'signed_out' : before === 'signed_out' && after === 'signed_in') return '';
      return lastUsefulLine(text.split(/\r?\n/).filter((l) => !/https?:\/\//.test(l)).join('\n')) || `${ai.name} ended before the sign-in was done.`;
    } finally {
      clearInterval(poll);
    }
  }

  /** Finds the vendor's page and the code to confirm in what the program printed. */
  #readPage(job, text) {
    const { signIn } = job.ai;
    const page = job.page || (text.match(URL_RE) || []).map((u) => vendorPage(u.replace(/[.,;)\]]+$/, ''), signIn.hosts)).find(Boolean) || '';
    const code = signIn.noLink ? '' : job.code || CODE_RE.exec(text)?.[1] || '';
    if ((page && !job.opened) || code !== job.code) this.#showPage(job, page, code);
  }

  #showPage(job, page, code = '') {
    const { ownPage, noLink } = job.ai.signIn;
    const first = !job.opened;
    Object.assign(job, { page: noLink ? '' : page, code, opened: job.opened || Boolean(page) });
    if (page && first && !ownPage) Promise.resolve(this.openPage(page)).catch(() => {});
    this.onChange(job.ai.id);
  }

  /** The talk with `codex app-server`: ask for the address, open it, and wait until Codex says that the login is complete. */
  #appServerSignIn(job, done, giveUp) {
    const { name, signIn } = job.ai;
    let rest = '';
    const answer = (msg, send) => {
      if (msg.error) return giveUp(redactSecrets(String(msg.error.message || '')).slice(0, 200) || `${name} did not start the sign-in.`);
      if (msg.id === 1) {
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/login/start', params: { type: 'chatgpt' } });
      } else if (msg.id === 2) {
        const page = vendorPage(msg.result?.authUrl, signIn.hosts);
        if (page) this.#showPage(job, page);
        else giveUp(`${name} asked for a page that is not on its own site, so it was not opened.`);
      } else if (msg.method === 'account/login/completed') {
        if (msg.params?.success) done();
        else giveUp(redactSecrets(String(msg.params?.error || '')).slice(0, 200) || 'The sign-in was not finished.');
      }
    };
    const write = (child) => (obj) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...obj })}\n`);
    return {
      stop: killTree, // the page is opened from here, so no browser belongs to it
      onStart: (child) => write(child)({ id: 1, method: 'initialize', params: { clientInfo: { name: 'agent-hub', version: '1.5.0' }, capabilities: {} } }),
      onOut: (chunk, child) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop().slice(-KEEP_CHARS * 4);
        for (const line of lines) {
          let msg;
          try { msg = JSON.parse(line); } catch { continue; }
          if (msg && typeof msg === 'object') answer(msg, write(child));
        }
      },
    };
  }

  /** Runs one fixed command and resolves when it is gone. Keeps the end of what it printed. */
  #run(job, cmd, args, { extra = {}, limitMs, stop, onStart, onOut, onText }) {
    return new Promise((resolve) => {
      let text = '';
      let late = '';
      let settled = false;
      const child = spawn(cmd.file, [...(cmd.prefixArgs || []), ...args], {
        cwd: this.#home(), env: buildChildEnv(extra, this.env), windowsHide: true, shell: false,
        detached: process.platform !== 'win32', stdio: [job.step === 'install' ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      const finish = (code, error = '') => {
        if (settled) return;
        settled = true;
        clearTimeout(limit);
        clearTimeout(force);
        // What it started may still hold the pipes, such as a browser.
        child.stdout?.destroy();
        child.stderr?.destroy();
        resolve({ code, text: `${text}\n${error}`, late });
      };
      let force;
      job.stop = () => {
        if (settled || force) return;
        stop(child);
        force = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* already gone */ } }, 2500);
      };
      const limit = setTimeout(() => { late = limitMs >= 60_000 ? `${Math.round(limitMs / 60_000)} minutes` : `${limitMs} ms`; job.stop(); }, limitMs);
      const read = (chunk, out) => {
        text = (text + chunk).slice(-KEEP_CHARS);
        if (out) onOut?.(String(chunk), child);
        onText?.(() => stripAnsi(text));
      };
      child.stdin?.on('error', () => {});
      child.stdout?.setEncoding('utf8').on('data', (d) => read(d, true));
      child.stderr?.setEncoding('utf8').on('data', (d) => read(d, false));
      child.on('error', (err) => finish(-1, err?.message || String(err)));
      child.on('exit', (code) => setTimeout(() => finish(code ?? -1), 300)); // the last output may come after the exit
      child.on('close', (code) => finish(code ?? -1));
      if (job.state !== 'running') job.stop();
      else if (child.pid) onStart?.(child);
    });
  }

  #home() {
    const home = (this.platform === 'win32' ? this.env.USERPROFILE : this.env.HOME) || os.homedir();
    return fs.existsSync(home) ? home : os.tmpdir();
  }
}
