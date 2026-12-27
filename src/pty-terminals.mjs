// Real terminals: a shell in the room's folder that keeps running and keeps its output until the owner closes it.
//
// A terminal is full control of this computer. Only the owner's own signed-in page may open or type into one, on this
// computer, or on other devices after the owner switched that on here. API tokens, agents and teammates never may.
// The small program that opens the pseudo terminal is `pty/`. Without it the one-command runner in terminal.mjs stays.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathExists, statusError } from './git.mjs';
import { Terminal, plainTitle } from './public/assets/term-core.js';
import { buildChildEnv, killTree, resolveCommand } from './runners/env.mjs';
import { redactSecrets } from './runners/schema.mjs';
import { acceptWebSocket, isWebSocketRequest, refuseWebSocket } from './ws.mjs';
import { worktreeEnv } from './worktrees.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAX_TERMINALS = 16;
const MAX_INPUT = 1_048_576;
const MAX_WAITING = 8 * MAX_INPUT;
const MAX_OUTPUT_CHARS = 16_000;
const FRAME_MS = 16;
const HOLD_MS = 200;
const CLOSE_MS = 4_000;
const SLOW_PAGE = 262_144;

const STREAM_PATH = /^\/api\/terminals\/([a-z0-9]{12})\/stream$/;
const OWNER_ONLY = 'Terminals are only for the owner in the web UI';
const HERE_ONLY = 'Terminals open only on the computer running Utazora. The owner can allow other devices there, in Settings under Connections';

/** Marks of the terminal the room itself was started from. Programs would think they still run in that one. */
const OUTER_TERMINAL = [
  'TERM_PROGRAM', 'TERM_PROGRAM_VERSION', 'TERM_SESSION_ID', 'WT_SESSION', 'WT_PROFILE_ID', 'ITERM_SESSION_ID', 'ITERM_PROFILE',
  'KITTY_WINDOW_ID', 'KITTY_PID', 'WEZTERM_PANE', 'VTE_VERSION', 'KONSOLE_VERSION', 'TMUX', 'TMUX_PANE', 'STY', 'COLUMNS', 'LINES',
  'VSCODE_INJECTION', 'NO_COLOR', 'FORCE_COLOR', 'AGENT_HUB_TOKEN',
];

/** Whether this Node.js can tell a WebSocket from the other upgrades some clients ask for. */
export const canUpgrade = () => typeof http.createServer().shouldUpgradeCallback === 'function';

export function findPtyHelper({ root = ROOT, platform = process.platform, arch = process.arch } = {}) {
  const file = path.join(root, 'pty', 'bin', arch, platform === 'win32' ? 'agent-hub-pty.exe' : 'agent-hub-pty');
  return fs.existsSync(file) ? file : '';
}

/**
 * Windows cannot replace a program that runs, so an update would fail on it. The room runs a copy
 * that is named after its content.
 */
function copyOut(file, dir) {
  const id = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 12);
  const copy = path.join(dir, `agent-hub-pty-${id}.exe`);
  if (!fs.existsSync(copy)) {
    fs.mkdirSync(dir, { recursive: true });
    for (const old of fs.readdirSync(dir)) {
      if (/^agent-hub-pty-.*\.exe$/.test(old)) fs.rm(path.join(dir, old), { force: true }, () => {});
    }
    const next = `${copy}.${process.pid}.tmp`;
    fs.copyFileSync(file, next);
    fs.renameSync(next, copy);
  }
  return copy;
}

/** The shells on this computer, best first. The page picks one by its id and never sends a program name. */
export function findShells({ env = process.env, platform = process.platform } = {}) {
  const shells = [];
  const found = (name, options) => resolveCommand(name, { env, ...options })?.file || '';
  const add = (id, label, file, args = []) => {
    if (file && !shells.some((shell) => shell.id === id) && fs.existsSync(file)) shells.push({ id, label, file: path.normalize(file), args });
  };
  if (platform === 'win32') {
    const system = path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32');
    add('pwsh', 'PowerShell', found('pwsh'), ['-NoLogo']);
    add('powershell', shells.length ? 'Windows PowerShell' : 'PowerShell', path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo']);
    add('cmd', 'Command Prompt', path.join(system, 'cmd.exe'));
    const git = found('git');
    // Git sits in cmd\ or in mingw64\bin\, depending on how it was put on the path.
    for (const up of git ? ['..', '../..'] : []) add('git-bash', 'Git Bash', path.resolve(path.dirname(git), up, 'bin', 'bash.exe'), ['--login', '-i']);
    return shells;
  }
  const args = platform === 'darwin' ? ['-l'] : [];
  const own = String(env.SHELL || '');
  if (path.isAbsolute(own)) add(path.basename(own), path.basename(own), own, args);
  for (const name of ['zsh', 'bash', 'fish', 'sh']) add(name, name, found(name, { includeStandardDirs: false }), args);
  return shells;
}

/** One command in a shell of its own, which ends with it. The same shell as in terminal.mjs. */
const commandShell = (command, { env, platform }) => (platform === 'win32'
  ? { file: path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'cmd.exe'), args: ['/d', '/s', '/c', `"${command}"`] }
  : { file: ['/bin/bash', '/bin/sh'].find((file) => fs.existsSync(file)) || '/bin/sh', args: ['-c', command] });

/** Browsers always say where a WebSocket comes from, so a request that does not is no page of ours. */
export function sameOrigin(req) {
  try {
    return new URL(req.headers.origin).host === String(req.headers.host).toLowerCase();
  } catch {
    return false;
  }
}

/** Reads the frames of pty/src/main.rs. */
function frameReader(onFrame) {
  let rest = Buffer.alloc(0);
  return (chunk) => {
    rest = rest.length ? Buffer.concat([rest, chunk]) : chunk;
    while (rest.length >= 5) {
      const end = 5 + rest.readUInt32LE(1);
      if (rest.length < end) break;
      onFrame(String.fromCharCode(rest[0]), rest.subarray(5, end));
      rest = rest.subarray(end);
    }
  };
}

function frame(kind, payload = Buffer.alloc(0)) {
  const head = Buffer.alloc(5);
  head[0] = kind.charCodeAt(0);
  head.writeUInt32LE(payload.length, 1);
  return Buffer.concat([head, payload]);
}

const cells = (value, least, most, fallback) => (Number.isInteger(value) ? Math.min(Math.max(value, least), most) : fallback);
const colour = (value) => (Number.isInteger(value) && value >= 0 && value <= 0xffffff ? value : null);

/**
 * @param {object} options
 * @param {{ file: string, args?: string[] } | null} [options.helper] Another program that speaks the same frames, for tests.
 * @param {(what: object) => Promise<{ cwd: string, channel: string, workspaceId: string }>} options.resolveFolder
 * @param {(req: object) => boolean} options.isOwnerPage Signed in as the owner in the web UI, not with a token.
 * @param {(req: object) => boolean} options.isLocal Straight from this computer.
 * @param {{ read(): boolean, write(on: boolean): void }} options.remote Whether the owner allows other devices.
 * @param {() => void} [options.onChange] The list, a name or a state changed.
 */
export function createPtyTerminals({
  helper = null, dataDir, baseEnv = process.env, resolveFolder, isOwnerPage, isLocal, remote, onChange = () => {},
  platform = process.platform, upgradable = canUpgrade(),
}) {
  const terminals = new Map();
  let closed = false;
  let shells = null;
  let command = null;

  const findCommand = () => {
    if (helper) return helper;
    const file = findPtyHelper({ platform });
    if (!file) return null;
    if (command?.from !== file) command = { from: file, file: platform === 'win32' ? copyOut(file, path.join(dataDir, 'pty')) : file };
    return command;
  };
  const listShells = () => (shells ||= findShells({ env: baseEnv, platform }));

  /** Why this request gets no terminal: '' means it does. */
  const missing = (req) => {
    if (!upgradable) return 'node';
    if (!helper && !findPtyHelper({ platform })) return 'helper';
    if (!isLocal(req) && !remote.read()) return 'remote';
    return '';
  };

  const view = (term) => ({
    id: term.id, name: term.name, shell: term.shell.label, command: term.command, folder: term.cwd, channel: term.channel, workspace_id: term.workspaceId,
    running: term.running, exit_code: term.exitCode, error: term.error, created_at: term.createdAt,
  });

  // To the pages

  const flush = (term) => {
    clearTimeout(term.timer);
    term.timer = null;
    const now = Date.now();
    const { screen } = term;
    if (screen.held) {
      // The program is in the middle of drawing. It gets a moment, not for ever.
      term.heldSince ||= now;
      if (now - term.heldSince < HOLD_MS) {
        term.timer = setTimeout(flush, FRAME_MS, term);
        return;
      }
    }
    term.heldSince = 0;
    term.flushed = now;
    term.replies = 0;
    let late = false;
    for (const page of term.pages) {
      if (page.socket.waiting > SLOW_PAGE) {
        late = true;
        continue;
      }
      const changes = screen.changes(page.seen);
      if (changes.links > page.links) changes.newLinks = screen.links.slice(page.links);
      page.links = changes.links;
      page.socket.send(JSON.stringify({ type: 'screen', ...changes, running: term.running, exit_code: term.exitCode, error: term.error }));
    }
    if (late) term.timer = setTimeout(flush, 50, term);
  };
  const schedule = (term) => {
    if (term.timer || !term.pages.size) return;
    const wait = FRAME_MS - (Date.now() - term.flushed);
    if (wait > 0) term.timer = setTimeout(flush, wait, term);
    else flush(term);
  };

  // The shell

  const send = (term, kind, payload) => {
    if (term.running && term.child.stdin.writable) term.child.stdin.write(frame(kind, payload));
  };
  const resize = (term, cols, rows) => {
    if (cols === term.screen.cols && rows === term.screen.rows) return;
    term.screen.resize(cols, rows);
    const size = Buffer.alloc(4);
    size.writeUInt16LE(cols, 0);
    size.writeUInt16LE(rows, 2);
    send(term, 'r', size);
    schedule(term);
  };

  const start = (term) => {
    const run = findCommand();
    if (!run) throw statusError(503, 'The terminal program is missing');
    const { cols, rows } = term.screen;
    const language = baseEnv.LC_ALL || baseEnv.LC_CTYPE || baseEnv.LANG || platform === 'win32';
    const env = buildChildEnv({
      ...Object.fromEntries(OUTER_TERMINAL.map((name) => [name, null])),
      TERM: 'xterm-256color', COLORTERM: 'truecolor',
      ...(language ? {} : { LANG: platform === 'darwin' ? 'en_US.UTF-8' : 'C.UTF-8' }),
      ...(term.shell.id === 'git-bash' && !term.command ? { CHERE_INVOKING: '1' } : {}),
      ...worktreeEnv(term.cwd, baseEnv),
    }, baseEnv);
    const program = term.command ? commandShell(term.command, { env: baseEnv, platform }) : term.shell;
    const child = spawn(run.file, [...(run.args || []), String(cols), String(rows), term.cwd, program.file, ...program.args], {
      env, cwd: path.dirname(run.file), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'],
    });
    Object.assign(term, { child, running: true, exitCode: null, error: '' });
    child.stdin.on('error', () => {});
    child.stdout.on('data', frameReader((kind, payload) => {
      if (term.child !== child) return;
      if (kind === 'd') {
        term.screen.write(payload);
        schedule(term);
      } else if (kind === 'e') term.exitCode = payload.readInt32LE(0);
      else if (kind === 'f') term.error = redactSecrets(plainTitle(payload.toString('utf8')));
    }));
    child.on('error', (err) => {
      term.error = plainTitle(err.message);
    });
    term.gone = new Promise((resolve) => {
      child.once('close', () => {
        resolve();
        if (term.child !== child) return;
        term.running = false;
        // A program that was cut off left its own screen and modes behind.
        term.screen.write(`${term.screen.alt ? '\x1b[?1049l' : ''}\x1b[!p\x1b[?1000;1002;1003;1004;1006;2004;2026l`);
        schedule(term);
        if (terminals.has(term.id)) onChange();
      });
    });
  };

  const end = async (term) => {
    const { child, gone } = term;
    if (!term.running) return;
    send(term, 'k');
    child.stdin.end();
    const timer = setTimeout(() => {
      killTree(child);
      child.kill();
    }, CLOSE_MS);
    await gone;
    clearTimeout(timer);
  };

  const find = (id) => {
    const term = terminals.get(id);
    if (!term) throw statusError(404, 'This terminal was closed');
    return term;
  };

  const create = async (body) => {
    if (closed) throw statusError(503, 'Utazora is closing');
    const target = await resolveFolder({ channel: body.channel, workspace: body.workspace });
    if (terminals.size >= MAX_TERMINALS) throw statusError(409, `Close a terminal first: ${MAX_TERMINALS} are open`);
    const shell = body.shell ? listShells().find((item) => item.id === body.shell) : listShells()[0];
    if (!shell) throw statusError(400, 'That shell is not on this computer');
    const command = String(body.command || '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, 4_000);
    const used = new Set([...terminals.values()].map((term) => term.name));
    let number = 1;
    while (used.has(`Terminal ${number}`)) number += 1;
    const term = {
      id: crypto.randomBytes(6).toString('hex'), name: plainTitle(body.name).slice(0, 60) || `Terminal ${number}`, shell, command, cwd: target.cwd, channel: target.channel,
      workspaceId: target.workspaceId, createdAt: new Date().toISOString(), pages: new Set(), leader: null, timer: null, flushed: 0,
      heldSince: 0, replies: 0,
    };
    term.screen = new Terminal({
      cols: cells(body.cols, 2, 500, 80), rows: cells(body.rows, 1, 300, 24), fixedTop: platform === 'win32',
      // Fixed answers only (see term-core.js), and not without end.
      reply: (text) => {
        term.replies += 1;
        if (term.replies < 200) send(term, 'd', Buffer.from(text));
      },
    });
    start(term);
    terminals.set(term.id, term);
    onChange();
    return term;
  };

  const close = async (id) => {
    const term = find(id);
    terminals.delete(id);
    clearTimeout(term.timer);
    for (const page of term.pages) page.socket.close(1000, 'closed');
    onChange();
    await end(term);
  };

  // From a page

  const receive = (term, page, message) => {
    switch (message.type) {
      case 'keys': {
        const text = typeof message.text === 'string' ? message.text : '';
        if (!text || term.child.stdin.writableLength > MAX_WAITING) return;
        // What starts with an escape is the mouse or a key, not a command that was entered.
        if (text.includes('\r') && !text.startsWith('\x1b')) term.screen.markInput();
        send(term, 'd', Buffer.from(text));
        lead(term, page);
        break;
      }
      case 'size':
        page.size = [cells(message.cols, 2, 500, 80), cells(message.rows, 1, 300, 24)];
        if (!term.leader || message.lead) lead(term, page);
        else if (term.leader === page) resize(term, ...page.size);
        break;
      case 'colours':
        term.screen.foreground = colour(message.text);
        term.screen.background = colour(message.background);
        break;
      case 'rows': {
        const from = cells(message.from, 0, Number.MAX_SAFE_INTEGER, 0);
        const rows = message.epoch === term.screen.epoch ? term.screen.rowsBetween(from, Math.min(cells(message.to, 0, Number.MAX_SAFE_INTEGER, 0), from + 500)) : [];
        page.socket.send(JSON.stringify({ type: 'rows', epoch: term.screen.epoch, rows }));
        break;
      }
      case 'find':
        page.socket.send(JSON.stringify({
          type: 'found', query: message.query, epoch: term.screen.epoch, alt: term.screen.alt, places: term.screen.find(String(message.query || '').slice(0, 200)),
        }));
        break;
    }
  };
  /** The page that was used last decides the size, as only one size can be true. */
  const lead = (term, page) => {
    term.leader = page;
    if (page.size) resize(term, ...page.size);
  };

  const allowed = (req) => isOwnerPage(req) && !missing(req);

  return {
    /** Only WebSockets for a terminal are upgraded. Every other upgrade is answered as the plain request it also is. */
    wantsUpgrade: (req) => isWebSocketRequest(req) && STREAM_PATH.test(String(req.url).split('?')[0]),

    /** The caller checked the Host. */
    handleUpgrade(req, socket, head) {
      if (!sameOrigin(req)) return refuseWebSocket(socket, 403, 'Cross-origin request rejected');
      if (!isOwnerPage(req)) return refuseWebSocket(socket, 403, OWNER_ONLY);
      if (missing(req)) return refuseWebSocket(socket, 403, HERE_ONLY);
      const term = terminals.get(STREAM_PATH.exec(req.url.split('?')[0])?.[1]);
      if (!term || closed) return refuseWebSocket(socket, 404, 'This terminal was closed');
      const page = { seen: {}, links: 0, size: null, local: isLocal(req), socket: null };
      page.socket = acceptWebSocket(req, socket, head, {
        maxBytes: MAX_INPUT * 2,
        onMessage: (text) => {
          // The owner may have switched other devices off since.
          if (!allowed(req)) return page.socket.close(1008, 'not allowed');
          let message;
          try {
            message = JSON.parse(text);
          } catch {
            return page.socket.close(1007);
          }
          if (message && typeof message === 'object') receive(term, page, message);
        },
        onClose: () => {
          term.pages.delete(page);
          if (term.leader !== page) return;
          term.leader = [...term.pages].findLast((other) => other.size) || null;
          if (term.leader) lead(term, term.leader);
        },
      });
      if (!page.socket) return;
      term.pages.add(page);
      flush(term);
    },

    async handleHttp(c, readBody) {
      const { method, pathname, sp, req } = c;
      if (!isOwnerPage(req)) throw statusError(403, OWNER_ONLY);
      const reason = missing(req);
      if (method === 'GET' && pathname === '/api/terminals') {
        return {
          ok: true, reason, local: isLocal(req), remote: remote.read(),
          shells: reason ? [] : listShells().map(({ id, label }) => ({ id, label })),
          terminals: reason ? [] : [...terminals.values()].map(view),
        };
      }
      if (method === 'PUT' && pathname === '/api/terminals/remote') {
        if (!isLocal(req)) throw statusError(403, 'Only the computer running Utazora can change this');
        const on = (await readBody(req)).on === true;
        remote.write(on);
        if (!on) for (const term of terminals.values()) for (const page of [...term.pages]) if (!page.local) page.socket.close(1008, 'not allowed');
        onChange();
        return { ok: true, remote: on };
      }
      if (reason === 'remote') throw statusError(403, HERE_ONLY);
      if (reason) throw statusError(503, reason === 'node' ? 'Terminals need Node.js 22.21, 24.9 or newer' : 'The terminal program is missing');
      if (method === 'POST' && pathname === '/api/terminals') return c.created({ ok: true, terminal: view(await create(await readBody(req))) });
      const [, id, action = ''] = /^\/api\/terminals\/([a-z0-9]{12})(?:\/(output|restart))?$/.exec(pathname) || [];
      if (!id) throw statusError(404, 'Not found');
      const term = find(id);
      if (method === 'PATCH' && !action) {
        const name = plainTitle((await readBody(req)).name).slice(0, 60);
        if (!name) throw statusError(400, 'A terminal needs a name');
        term.name = name;
        onChange();
        return { ok: true, terminal: view(term) };
      }
      if (method === 'DELETE' && !action) {
        await close(id);
        return { ok: true };
      }
      if (method === 'POST' && action === 'restart') {
        if (term.running && (await readBody(req)).stop !== true) throw statusError(409, 'This terminal is still running');
        await end(term);
        if (!(await pathExists(term.cwd))) throw statusError(400, `This folder is gone: ${term.cwd}`);
        // The new shell clears the screen, so what is on it moves up into the history first.
        term.screen.write(`\x1b[${term.screen.rows};1H${'\n'.repeat(term.screen.y + 1)}\x1b[H`);
        start(term);
        onChange();
        return { ok: true, terminal: view(term) };
      }
      if (method === 'GET' && action === 'output') {
        const text = redactSecrets(sp.has('screen') ? term.screen.screenText() : term.screen.lastOutput());
        return { ok: true, name: term.name, text: text.length > MAX_OUTPUT_CHARS ? `…${text.slice(-MAX_OUTPUT_CHARS)}` : text };
      }
      throw statusError(404, 'Not found');
    },

    list: () => [...terminals.values()].map(view),

    /** What the running terminals show now, for finding the dev servers among them. */
    screens: () => [...terminals.values()].filter((term) => term.running).map((term) => term.screen.lastOutput()),

    async shutdown() {
      closed = true;
      await Promise.all([...terminals.keys()].map((id) => close(id).catch(() => {})));
    },
  };
}
