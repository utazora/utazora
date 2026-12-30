// Conversations the owner already had in Claude Code and Codex on this computer.
// Read only: the single place that opens those files, and it opens session files only, never a login or settings file.
//
// Formats, as published by the vendors:
//   Claude Code  <CLAUDE_CONFIG_DIR or ~/.claude>/projects/<folder>/<session id>.jsonl
//   Codex        <CODEX_HOME or ~/.codex>/sessions/YYYY/MM/DD/rollout-<time>-<thread id>.jsonl[.zst]
// Both change without notice, so every line is optional: what cannot be read is skipped, never fatal.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { redactSecrets } from './public/assets/redact.js';
import { summarizeToolInput } from './runners/adapters/summaries.mjs';

export const PAST_SESSION_APPS = { claude: 'Claude Code', codex: 'Codex' };
// The hub's own turns start with this line, so its sessions are told apart from the owner's.
export const HUB_TURN_MARK = 'New message for you:\n';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CLAUDE_FILE = new RegExp(`^(${UUID})\\.jsonl$`, 'i');
const CODEX_FILE = new RegExp(`^rollout-[0-9T-]+?-(${UUID})(?:_(${UUID}))?\\.jsonl(\\.zst)?$`, 'i');
const SESSION_KEY = new RegExp(`^(claude|codex)\\.(${UUID})\\.([0-9a-f]{12})$`, 'i');

const EDGE_BYTES = 64 * 1024;
const END_BYTES = 512 * 1024;
const MAX_HEAD_BYTES = 1024 * 1024;
const CHUNK_BYTES = 1024 * 1024;
const MAX_LINE_BYTES = 32 * 1024 * 1024;
const MAX_SEARCH_LINE_BYTES = 4 * 1024 * 1024;
const MAX_INDEX_BYTES = 8 * 1024 * 1024;
const MAX_TEXT = 100_000;
const MAX_HELD_TEXT = 32 * 1024 * 1024;
const MAX_TOOLS = 200;
const LISTING_TTL_MS = 15_000;
const META_CACHE_MAX = 6000;
const TITLE_MAX = 160;

const canReadZstd = typeof zlib.createZstdDecompress === 'function';
const parseLine = (line) => {
  if (!line || line.charCodeAt(0) !== 123) return null;
  try { return JSON.parse(line); } catch { return null; }
};
const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const inside = (root, candidate) => {
  const rel = path.relative(root, candidate);
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
};

/** The last part of a folder path, whichever system wrote it. */
export function folderName(cwd) {
  const clean = String(cwd || '').replace(/^\\\\\?\\(?:UNC\\)?/, '').replace(/[\\/]+$/, '');
  return clean.split(/[\\/]/).pop() || clean || '';
}

const HOME_ENV = { claude: ['CLAUDE_CONFIG_DIR', '.claude'], codex: ['CODEX_HOME', '.codex'] };

/** Where an app keeps its sessions, given the computer's environment and what an AI in the room was set to use. */
export function sessionHome(provider, { env = process.env, homeDir = '', own = {} } = {}) {
  const [name, folder] = HOME_ENV[provider];
  const set = str(own?.[name] ?? env[name]).trim();
  return path.resolve(set || path.join(own?.USERPROFILE || own?.HOME || homeDir || env.USERPROFILE || env.HOME || os.homedir(), folder));
}

/** The usual folders of both apps, plus any an AI in the room was given of its own. */
export function sessionHomes({ env, homeDir, agents = [] } = {}) {
  const homes = [];
  for (const own of [{}, ...agents.map((a) => a?.env || {})]) {
    for (const provider of Object.keys(HOME_ENV)) {
      const dir = sessionHome(provider, { env, homeDir, own });
      if (!homes.some((h) => h.provider === provider && h.dir === dir)) homes.push({ provider, dir });
    }
  }
  return homes;
}

/** A stable name for a config folder that does not give the path away. */
export async function sessionHomeId(dir) {
  const real = await fsp.realpath(dir).catch(() => path.resolve(dir));
  return crypto.createHash('sha256').update(process.platform === 'win32' ? real.toLowerCase() : real).digest('hex').slice(0, 12);
}

// ---------------- Files ----------------

const readDir = (dir) => fsp.readdir(dir, { withFileTypes: true }).catch(() => []);

// A folder link inside a config folder could lead anywhere, so only real folders are entered.
async function realFolder(dir) {
  const st = await fsp.lstat(dir).catch(() => null);
  return Boolean(st?.isDirectory());
}

async function* sessionFiles({ provider, root }) {
  if (provider === 'claude') {
    for (const project of await readDir(root)) {
      if (!project.isDirectory()) continue;
      const dir = path.join(root, project.name);
      for (const f of await readDir(dir)) {
        const m = f.isFile() ? CLAUDE_FILE.exec(f.name) : null;
        if (m) yield { id: m[1].toLowerCase(), file: path.join(dir, f.name) };
      }
    }
    return;
  }
  const digits = (d) => d.isDirectory() && /^\d{2,4}$/.test(d.name);
  for (const year of (await readDir(root)).filter(digits)) {
    for (const month of (await readDir(path.join(root, year.name))).filter(digits)) {
      for (const day of (await readDir(path.join(root, year.name, month.name))).filter(digits)) {
        const dir = path.join(root, year.name, month.name, day.name);
        for (const f of await readDir(dir)) {
          const m = f.isFile() ? CODEX_FILE.exec(f.name) : null;
          if (m && (!m[3] || canReadZstd)) {
            yield { id: m[1].toLowerCase(), rollout: (m[2] || m[1]).toLowerCase(), file: path.join(dir, f.name) };
          }
        }
      }
    }
  }
}

async function openSession(entry) {
  const real = await fsp.realpath(entry.file);
  if (!inside(entry.root, real)) throw new Error('Session file is outside its folder');
  const handle = await fsp.open(entry.file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0));
  const st = await handle.stat().catch(() => null);
  if (!st?.isFile()) {
    await handle.close().catch(() => {});
    throw new Error('Not a session file');
  }
  return { handle, size: st.size };
}

async function readAt(handle, start, length) {
  const buf = Buffer.allocUnsafe(length);
  let got = 0;
  while (got < length) {
    const { bytesRead } = await handle.read(buf, got, length - got, start + got);
    if (!bytesRead) break;
    got += bytesRead;
  }
  return buf.subarray(0, got);
}

async function* fileChunks(entry, end = Infinity) {
  const { handle, size } = await openSession(entry);
  try {
    if (entry.file.endsWith('.zst')) {
      const raw = handle.createReadStream({ autoClose: false, highWaterMark: CHUNK_BYTES });
      const plain = zlib.createZstdDecompress();
      raw.on('error', (err) => plain.destroy(err));
      raw.pipe(plain);
      let seen = 0;
      try {
        for await (const chunk of plain) {
          const part = seen + chunk.length > end ? chunk.subarray(0, end - seen) : chunk;
          seen += part.length;
          if (part.length) yield part;
          if (seen >= end) return;
        }
      } finally {
        raw.destroy();
        plain.destroy();
      }
      return;
    }
    const last = Math.min(size, end);
    for (let at = 0; at < last;) {
      const chunk = await readAt(handle, at, Math.min(CHUNK_BYTES, last - at));
      if (!chunk.length) return;
      at += chunk.length;
      yield chunk;
    }
  } finally {
    await handle.close().catch(() => {});
  }
}

/** Whole lines, a block at a time. A line over the limit is dropped without ever being held in memory. */
async function* lineBlocks(chunks, maxLine) {
  let carry = [];
  let carried = 0;
  let dropping = false;
  for await (const chunk of chunks) {
    let from = 0;
    if (dropping) {
      const nl = chunk.indexOf(10);
      if (nl < 0) continue;
      from = nl + 1;
      dropping = false;
    }
    const last = chunk.lastIndexOf(10);
    if (last >= from) {
      yield Buffer.concat([...carry, chunk.subarray(from, last + 1)]).toString('utf8');
      carry = [];
      carried = 0;
      from = last + 1;
    }
    if (from < chunk.length) {
      carry.push(Buffer.from(chunk.subarray(from)));
      carried += chunk.length - from;
      if (carried > maxLine) { carry = []; carried = 0; dropping = true; }
    }
  }
  if (carried) yield Buffer.concat(carry).toString('utf8');
}

// ---------------- What was said ----------------

const HIDDEN_CLAUDE_USER = /^\s*(?:<(?:local-command-std(?:out|err)|bash-std(?:out|err)|session-start-hook|tick|goal|task-notification)>|\[Request interrupted by user[^\]]*\]\s*$)/;
const CLAUDE_CONTEXT = /<(system-reminder|ide_opened_file|ide_selection|local-command-caveat)>[\s\S]*?<\/\1>/g;
const tagText = (text, tag) => new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text)?.[1].trim() || '';

function claudeUserText(raw) {
  if (HIDDEN_CLAUDE_USER.test(raw)) return '';
  const command = /^\s*<command-(?:name|message)>/.test(raw) ? tagText(raw, 'command-name') : '';
  if (command) return `${command} ${tagText(raw, 'command-args')}`.trim();
  if (/^\s*<bash-input>/.test(raw)) return `! ${tagText(raw, 'bash-input')}`;
  return raw.replace(CLAUDE_CONTEXT, '').trim();
}

const claudeBlocks = (row) => {
  const content = row?.message?.content;
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content.filter((b) => b && typeof b === 'object') : [];
};
const isClaudeAside = (row) => Boolean(row.isSidechain || row.teamName || row.isMeta);

function claudeSpoken(row) {
  if ((row?.type !== 'user' && row?.type !== 'assistant') || isClaudeAside(row) || row.isApiErrorMessage) return null;
  const blocks = claudeBlocks(row);
  const texts = blocks.filter((b) => b.type === 'text').map((b) => str(b.text));
  if (row.type === 'assistant') {
    const text = texts.map((t) => t.trim()).filter(Boolean).join('\n\n');
    return text === 'No response requested.' ? null : { role: 'assistant', text };
  }
  const parts = texts.map(claudeUserText).filter(Boolean);
  if (blocks.some((b) => b.type === 'image')) parts.push('(picture)');
  return { role: 'user', text: parts.join('\n\n') };
}

// Codex sends its own notes to the model as if the person had typed them. These are the wrappers it uses.
const CODEX_CONTEXT = /^\s*(?:<(environment_context|user_instructions|skill|user_shell_command|turn_aborted|subagent_notification|permissions[ _]instructions|collaboration_mode|personality_spec|model_switch|apps_instructions|plugins_instructions|INSTRUCTIONS)\b[^>]*>|# AGENTS\.md instructions\b)/;
const CODEX_REQUEST = '## My request for Codex:';

const CODEX_ANSWERS = /^\s*<send_user_message_question_reply>\s*(\[[\s\S]*\])\s*<\/send_user_message_question_reply>\s*$/;

function codexUserText(raw) {
  if (CODEX_CONTEXT.test(raw)) return '';
  const said = parseLine(`{"answers":${CODEX_ANSWERS.exec(raw)?.[1]}}`)?.answers;
  if (said) return said.map((a) => (said.length > 1 ? `${str(a?.question)} ${str(a?.answer)}` : str(a?.answer)).trim()).join('\n');
  const at = raw.indexOf(CODEX_REQUEST);
  return (at < 0 ? raw : raw.slice(at + CODEX_REQUEST.length)).trim();
}

const joinText = (content) => (Array.isArray(content) ? content : [])
  .map((c) => (/text$/i.test(str(c?.type)) ? str(c.text) : '')).filter(Boolean);

function codexSpoken(row) {
  const p = row?.payload;
  if (!p || typeof p !== 'object') return null;
  if (row.type === 'response_item' && p.type === 'message') {
    if (p.role === 'assistant') return { role: 'assistant', text: joinText(p.content).join('\n\n').trim(), from: 'item' };
    if (p.role !== 'user') return null;
    const parts = joinText(p.content).map(codexUserText).filter(Boolean);
    if ((p.content || []).some?.((c) => /image$/i.test(str(c?.type)))) parts.push('(picture)');
    return { role: 'user', text: parts.join('\n\n'), from: 'item' };
  }
  if (row.type !== 'event_msg') return null;
  if (p.type === 'user_message') return { role: 'user', text: codexUserText(str(p.message)), from: 'event' };
  if (p.type === 'agent_message') return { role: 'assistant', text: str(p.message).trim(), from: 'event' };
  if (p.type !== 'item_completed') return null;
  const text = joinText(p.item?.content).join('\n\n').trim();
  if (p.item?.type === 'UserMessage') return { role: 'user', text: codexUserText(text), from: 'turn' };
  if (p.item?.type === 'AgentMessage') return { role: 'assistant', text, from: 'turn' };
  return null;
}

/** What Codex asks in a message of its own. It says something else after that, so its last words do not show it. */
const codexAsks = (row) => (row?.payload?.type === 'item_completed' && row.payload.item?.type === 'AgentMessage' && Array.isArray(row.payload.item.questions)
  ? row.payload.item.questions.map((q) => str(q?.title).trim()).filter(Boolean).join(' ') : '');

const SPOKEN = { claude: claudeSpoken, codex: codexSpoken };

// ---------------- Titles ----------------

const HIDDEN_CODEX_SOURCES = new Set(['exec', 'mcp']);

async function readEdges(entry) {
  if (entry.file.endsWith('.zst')) {
    const parts = [];
    let got = 0;
    for await (const chunk of fileChunks(entry, MAX_HEAD_BYTES)) {
      parts.push(chunk);
      got += chunk.length;
      if (got >= EDGE_BYTES * 4) break;
    }
    return { head: Buffer.concat(parts).toString('utf8').split('\n'), tail: [], more: null, close: async () => {} };
  }
  const { handle, size } = await openSession(entry);
  const lines = (buf) => buf.toString('utf8').split('\n');
  try {
    const head = lines(await readAt(handle, 0, Math.min(size, EDGE_BYTES)));
    const tail = size > EDGE_BYTES ? lines(await readAt(handle, Math.max(EDGE_BYTES, size - EDGE_BYTES), Math.min(EDGE_BYTES, size - EDGE_BYTES))) : head;
    // A first line can be long (Codex puts its instructions there), so the title may sit further in.
    const more = size > EDGE_BYTES ? async () => lines(await readAt(handle, 0, Math.min(size, MAX_HEAD_BYTES))) : null;
    return { head, tail, more, close: () => handle.close().catch(() => {}) };
  } catch (err) {
    await handle.close().catch(() => {});
    throw err;
  }
}

function claudeMeta(head, tail) {
  const meta = { cwd: '', title: '', prompt: '', hidden: false };
  let summary = '', named = '', written = '', command = '', first = true;
  for (const line of head) {
    const row = parseLine(line);
    if (!row) continue;
    if (first && row.isSidechain) return { ...meta, hidden: true };
    first = false;
    if (!meta.cwd) meta.cwd = str(row.cwd);
    if (/^sdk-/.test(str(row.entrypoint))) meta.hidden = true;
    named = str(row.customTitle) || named;
    written = str(row.aiTitle) || written;
    if (row.type === 'summary') summary = str(row.summary) || summary;
    if (row.type !== 'user' || meta.prompt || row.isCompactSummary) continue;
    const said = claudeSpoken(row)?.text || '';
    if (said.startsWith('/') && /<command-name>/.test(line)) command ||= said;
    else meta.prompt = said;
  }
  if (tail !== head) {
    for (const line of tail) {
      const row = parseLine(line);
      if (!row) continue;
      named = str(row.customTitle) || named;
      written = str(row.aiTitle) || written;
      if (row.type === 'summary') summary = str(row.summary) || summary;
      if (row.type === 'relocated') meta.cwd = str(row.relocatedCwd) || meta.cwd;
    }
  }
  meta.prompt ||= command;
  meta.title = named || written || summary || meta.prompt;
  return meta;
}

function codexMeta(head) {
  const meta = { cwd: '', title: '', prompt: '', hidden: false };
  for (const line of head) {
    const row = parseLine(line);
    if (!row) continue;
    if (row.type === 'session_meta' && !meta.known) {
      const p = row.payload || {};
      meta.known = true;
      meta.cwd = str(p.cwd);
      const source = p.source;
      meta.hidden = p.originator === 'agent-hub' || HIDDEN_CODEX_SOURCES.has(source)
        || Boolean(source && typeof source === 'object' && !source.custom);
      continue;
    }
    if (meta.prompt) break;
    const said = codexSpoken(row);
    if (said?.role === 'user') meta.prompt = said.text;
  }
  meta.title = meta.prompt;
  return meta;
}

async function readMeta(entry) {
  const edges = await readEdges(entry);
  try {
    const parse = (head) => (entry.provider === 'claude' ? claudeMeta(head, edges.tail) : codexMeta(head));
    let meta = parse(edges.head);
    if (!meta.prompt && !meta.hidden && edges.more) meta = parse(await edges.more());
    if (meta.prompt.includes(HUB_TURN_MARK)) meta.hidden = true;
    return { cwd: meta.cwd, title: meta.title, hidden: meta.hidden };
  } finally {
    await edges.close();
  }
}

// ---------------- How it ends ----------------

/** What was said last, and whether it is the end: no step after it, and none it waits for. */
function claudeEnding(rows) {
  let last = true;
  for (const row of rows.reverse()) {
    if ((row?.type !== 'user' && row?.type !== 'assistant') || isClaudeAside(row)) continue;
    const said = claudeSpoken(row);
    if (said?.text) return { role: said.role, text: said.text, at: str(row.timestamp), last: last && !claudeBlocks(row).some((b) => b.type === 'tool_use' || b.type === 'server_tool_use') };
    last = false;
  }
  return { role: '', text: '', at: '', last: false };
}

function codexEnding(rows) {
  let finished = false;
  let end = null;
  for (const row of rows.reverse()) {
    const event = row?.type === 'event_msg' ? str(row.payload?.type) : '';
    if (!end && (event === 'task_complete' || event === 'turn_complete')) finished = true;
    if (event === 'turn_aborted') break;
    const said = codexSpoken(row);
    if (said?.role === 'user' && said.text && end) break;
    if (said?.text) end ??= { role: said.role, text: said.text, at: str(row.timestamp), last: finished };
    const asked = codexAsks(row);
    if (asked) return { ...end, asked };
    if (end && (end.role === 'user' || !end.last)) break;
  }
  return end || { role: '', text: '', at: '', last: false };
}

async function readEnding(entry) {
  if (entry.file.endsWith('.zst')) return null; // put away long ago
  const { handle, size } = await openSession(entry);
  try {
    const rows = (await readAt(handle, Math.max(0, size - END_BYTES), Math.min(size, END_BYTES))).toString('utf8').split('\n').map(parseLine).filter(Boolean);
    return entry.provider === 'claude' ? claudeEnding(rows) : codexEnding(rows);
  } finally {
    await handle.close().catch(() => {});
  }
}

// ---------------- The whole conversation ----------------

const toolStep = (name, input, id) => ({ id, name: clip(oneLine(name) || 'tool', 80), summary: clip(oneLine(redactSecrets(input)), 160), status: 'done' });

/** Collects turns. Text beyond what one room can hold is let go from the oldest end while reading. */
function createTurns() {
  const turns = [];
  let held = 0;
  let oldest = 0;
  const hold = (turn, text) => {
    held -= turn.text.length;
    turn.text = turn.text ? `${turn.text}\n\n${text}` : text;
    if (turn.text.length > MAX_TEXT) turn.text = `${turn.text.slice(0, MAX_TEXT)}…`;
    held += turn.text.length;
    while (held > MAX_HELD_TEXT && oldest < turns.length - 1) {
      held -= turns[oldest].text.length;
      turns[oldest].text = '';
      turns[oldest].gone = true;
      oldest += 1;
    }
  };
  const open = (role, at) => {
    let turn = turns[turns.length - 1];
    if (role === 'assistant' && turn?.role === 'assistant') { turn.at = at || turn.at; return turn; }
    turn = { role, text: '', at, tools: [] };
    turns.push(turn);
    return turn;
  };
  return {
    turns,
    say(role, text, at) { if (text) hold(open(role, at), text); },
    tool(step, at) {
      const turn = open('assistant', at);
      if (turn.tools.length >= MAX_TOOLS) turn.tools.shift();
      turn.tools.push(step);
    },
    failed(id) {
      const turn = turns[turns.length - 1];
      const step = turn?.tools.find((t) => t.id === id);
      if (step) step.status = 'error';
    },
    rewind(count) {
      for (let left = count; left > 0 && turns.length;) {
        const turn = turns.pop();
        held -= turn.text.length;
        if (turn.role === 'user') left -= 1;
      }
      oldest = Math.min(oldest, turns.length);
    },
  };
}

async function readClaude(entry, { signal } = {}) {
  const nodes = [];
  const byId = new Map();
  let held = 0;
  let dropFrom = 0;
  for await (const block of lineBlocks(fileChunks(entry), MAX_LINE_BYTES)) {
    signal?.throwIfAborted();
    for (const line of block.split('\n')) {
      const row = parseLine(line);
      if (!row || typeof row.uuid !== 'string' || row.isSidechain || row.teamName || byId.has(row.uuid)) continue;
      const node = { parent: str(row.parentUuid) || str(row.logicalParentUuid), cut: row.subtype === 'compact_boundary', at: str(row.timestamp) };
      const said = claudeSpoken(row);
      if (said) {
        node.role = said.role;
        node.text = said.text.length > MAX_TEXT ? `${said.text.slice(0, MAX_TEXT)}…` : said.text;
        node.summary = Boolean(row.isCompactSummary);
        held += node.text.length;
        const blocks = claudeBlocks(row);
        const calls = blocks.filter((b) => b.type === 'tool_use');
        const failures = blocks.filter((b) => b.type === 'tool_result' && b.is_error);
        if (calls.length) node.calls = calls.map((b) => toolStep(b.name, summarizeToolInput(b.name, b.input), str(b.id)));
        if (failures.length) node.failures = failures.map((b) => str(b.tool_use_id));
      }
      byId.set(row.uuid, nodes.length);
      nodes.push(node);
      while (held > MAX_HELD_TEXT * 2) {
        held -= nodes[dropFrom].text?.length || 0;
        if (nodes[dropFrom].text) { nodes[dropFrom].text = ''; nodes[dropFrom].gone = true; }
        dropFrom += 1;
      }
    }
  }
  // Rewound attempts stay in the file, so the conversation is the path back from its last message.
  let at = nodes.length - 1;
  while (at >= 0 && !nodes[at].role) at -= 1;
  const chain = [];
  while (at >= 0) {
    const node = nodes[at];
    chain.push(node);
    const parent = node.parent ? byId.get(node.parent) : undefined;
    // An unreadable line breaks the path; the line before it is the best guess.
    if (parent !== undefined && parent < at) at = parent;
    else if (node.parent || node.cut) at -= 1;
    else break;
  }
  chain.reverse();
  const out = createTurns();
  let gone = 0;
  let spoken = 0;
  for (const node of chain) {
    if (!node.role) continue;
    if (node.gone) gone += 1;
    for (const id of node.failures || []) out.failed(id);
    // After Claude shortens its memory, the summary only repeats what the earlier messages say in full.
    if (node.summary && spoken) continue;
    if (node.text) spoken += 1;
    out.say(node.role, node.text, node.at);
    for (const step of node.calls || []) out.tool(step, node.at);
  }
  return { turns: out.turns, gone };
}

function codexTool(p) {
  if (p.type === 'function_call') {
    let args = p.arguments;
    try { args = JSON.parse(p.arguments); } catch { /* shown as written */ }
    return [p.name, args && typeof args === 'object' ? summarizeToolInput('shell', args) || summarizeToolInput(p.name, args) : str(args)];
  }
  if (p.type === 'custom_tool_call') {
    const files = [...str(p.input).matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((m) => m[1]);
    return [p.name, files.join(', ') || str(p.input)];
  }
  if (p.type === 'local_shell_call') return ['shell', Array.isArray(p.action?.command) ? p.action.command.join(' ') : ''];
  if (p.type === 'web_search_call') return ['web search', str(p.action?.query)];
  return null;
}

const failedOutput = (output) => {
  const text = typeof output === 'string' ? output : JSON.stringify(output ?? '');
  const m = /(?:"exit_code\\?":\s*|exited with code )(-?\d+)/.exec(`${text.slice(0, 400)}\n${text.slice(-400)}`);
  return Boolean(m && Number(m[1]) !== 0);
};

async function readCodex(entry, { signal, findRollout, end = Infinity, depth = 0, out = createTurns(), state = {} } = {}) {
  for await (const block of lineBlocks(fileChunks(entry, end), MAX_LINE_BYTES)) {
    signal?.throwIfAborted();
    for (const line of block.split('\n')) {
      const row = parseLine(line);
      const p = row?.payload;
      if (!p || typeof p !== 'object') continue;
      const at = str(row.timestamp);
      if (row.type === 'session_meta') {
        // A branched thread keeps only what is new and points at the file the rest is in.
        const base = p.history_base;
        if (base && depth < 5 && !state[entry.file]) {
          state[entry.file] = true;
          const file = findRollout?.(str(base.thread_id).toLowerCase());
          const upTo = Number(base.end_byte_offset);
          if (file && file.file !== entry.file) {
            await readCodex(file, { signal, findRollout, end: upTo > 0 ? upTo : Infinity, depth: depth + 1, out, state }).catch(() => {});
          }
        }
        continue;
      }
      if (row.type === 'event_msg' && p.type === 'thread_rolled_back') { out.rewind(Number(p.num_turns) || 0); state.last = null; continue; }
      if (row.type === 'response_item' && /_call_output$/.test(str(p.type))) {
        if (failedOutput(p.output)) out.failed(str(p.call_id));
        continue;
      }
      const tool = row.type === 'response_item' ? codexTool(p) : null;
      if (tool) { out.tool(toolStep(tool[0], tool[1], str(p.call_id)), at); continue; }
      const said = codexSpoken(row);
      if (!said?.text) continue;
      // Codex writes most messages more than once: for the model and for its own screen.
      const twin = state.last;
      if (twin?.role === said.role && !twin.seen.has(said.from) && (twin.text.includes(said.text) || said.text.includes(twin.text))) {
        twin.seen.add(said.from);
        continue;
      }
      state.last = { ...said, seen: new Set([said.from]) };
      out.say(said.role, said.text, at);
    }
  }
  return { turns: out.turns, gone: out.turns.filter((t) => t.gone).length };
}

// ---------------- The list ----------------

/** What a key stands for, or null when it is not one. */
export function parseSessionKey(key) {
  const [, provider, session_id, home] = SESSION_KEY.exec(typeof key === 'string' ? key.toLowerCase() : '') || [];
  return provider ? { provider, session_id, home } : null;
}

/** @param homes () => [{ provider, dir }] */
export function createPastSessions({ homes, now = Date.now }) {
  let listing = null;
  const metaCache = new Map();
  const titleCache = new Map();

  async function roots() {
    const out = [];
    for (const { provider, dir } of homes()) {
      const real = await fsp.realpath(dir).catch(() => null);
      if (!real) continue;
      const root = path.join(real, provider === 'claude' ? 'projects' : 'sessions');
      const home = await sessionHomeId(real);
      if (await realFolder(root) && !out.some((r) => r.provider === provider && r.home === home)) out.push({ provider, home, dir: real, root });
    }
    return out;
  }

  async function scan() {
    const found = new Map();
    const rollouts = new Map();
    for (const place of await roots()) {
      const files = [];
      for await (const f of sessionFiles(place)) files.push(f);
      for (let i = 0; i < files.length; i += 64) {
        await Promise.all(files.slice(i, i + 64).map(async (f) => {
          const st = await fsp.lstat(f.file).catch(() => null);
          if (!st?.isFile() || !st.size) return;
          const entry = { ...f, provider: place.provider, home: place.home, dir: place.dir, root: place.root, mtimeMs: Math.floor(st.mtimeMs), size: st.size };
          entry.key = `${entry.provider}.${entry.id}.${entry.home}`;
          if (entry.rollout) rollouts.set(`${entry.home}.${entry.rollout}`, entry);
          const other = found.get(entry.key);
          if (!other || other.mtimeMs < entry.mtimeMs) found.set(entry.key, entry);
        }));
      }
    }
    const entries = [...found.values()].sort((a, b) => b.mtimeMs - a.mtimeMs || (a.key < b.key ? -1 : 1));
    return { entries, rollouts, at: now() };
  }

  async function list({ fresh = false } = {}) {
    if (fresh || !listing || now() - listing.at > LISTING_TTL_MS) {
      const pending = scan();
      listing = { at: now(), pending };
      listing = await pending;
    }
    return listing.pending ? listing.pending : listing;
  }

  // Codex keeps the names people gave their threads in one small file next to the sessions.
  async function codexTitles(entry) {
    const file = path.join(entry.dir, 'session_index.jsonl');
    const titles = new Map();
    const handle = await fsp.open(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0)).catch(() => null);
    if (!handle) return titles;
    let st;
    try {
      st = await handle.stat();
      if (!st.isFile() || !(await fsp.lstat(file)).isFile()) return titles; // Windows opens the target of a link, so the name is looked at as well.
      const cached = titleCache.get(file);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.titles;
      const start = Math.max(0, st.size - MAX_INDEX_BYTES);
      for (const line of (await readAt(handle, start, st.size - start)).toString('utf8').split('\n')) {
        const row = parseLine(line);
        if (str(row?.id) && str(row.thread_name).trim()) titles.set(row.id.toLowerCase(), row.thread_name);
      }
    } finally {
      await handle.close().catch(() => {});
    }
    titleCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, titles });
    return titles;
  }

  async function describe(entry) {
    const cached = metaCache.get(entry.file);
    let meta = cached && cached.mtimeMs === entry.mtimeMs && cached.size === entry.size ? cached.meta : null;
    if (!meta) {
      meta = await readMeta(entry).catch(() => ({ hidden: true }));
      if (metaCache.size >= META_CACHE_MAX) metaCache.delete(metaCache.keys().next().value);
      metaCache.set(entry.file, { mtimeMs: entry.mtimeMs, size: entry.size, meta });
    }
    if (meta.hidden) return null;
    const named = entry.provider === 'codex' ? (await codexTitles(entry).catch(() => new Map())).get(entry.id) : '';
    const title = clip(oneLine(redactSecrets(named || meta.title)), TITLE_MAX);
    if (!title) return null;
    return {
      key: entry.key, provider: entry.provider, session_id: entry.id, home: entry.home, title,
      cwd: redactSecrets(meta.cwd), folder: folderName(redactSecrets(meta.cwd)), updated_at: new Date(entry.mtimeMs).toISOString(),
    };
  }

  // Every word has to be there, in the title, the folder or something that was said.
  async function findIn(entry, row, words, signal) {
    const lower = `${row.title}\n${row.cwd}`.toLowerCase();
    const missing = new Set(words.filter((w) => !lower.includes(w)));
    if (!missing.size) return { ...row };
    const written = new Map([...missing].map((w) => [w, JSON.stringify(w).slice(1, -1)]));
    let snippet = '';
    for await (const block of lineBlocks(fileChunks(entry), MAX_SEARCH_LINE_BYTES)) {
      if (signal?.aborted) return null;
      const low = block.toLowerCase();
      if (![...missing].some((w) => low.includes(written.get(w)))) continue;
      for (const line of block.split('\n')) {
        const lineLow = line.toLowerCase();
        if (![...missing].some((w) => lineLow.includes(written.get(w)))) continue;
        const said = SPOKEN[entry.provider](parseLine(line));
        if (!said?.text) continue;
        const text = oneLine(redactSecrets(said.text));
        const textLow = text.toLowerCase();
        for (const w of [...missing]) {
          const at = textLow.indexOf(w);
          if (at < 0) continue;
          missing.delete(w);
          const from = Math.max(0, at - 60);
          snippet ||= `${from ? '…' : ''}${text.slice(from, at + 120).trim()}${at + 120 < text.length ? '…' : ''}`;
        }
        if (!missing.size) return { ...row, snippet };
      }
    }
    return null;
  }

  async function find(key, cwd = '') {
    const id = parseSessionKey(key);
    if (!id) return { entry: null };
    const wanted = key.toLowerCase();
    // Claude Code names the folder after the project, so an open conversation is found without a walk through all of them.
    const place = id.provider === 'claude' && cwd ? (await roots()).find((r) => r.provider === 'claude' && r.home === id.home) : null;
    const file = place && path.join(place.root, cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id.session_id}.jsonl`);
    const st = file && await realFolder(path.dirname(file)) ? await fsp.lstat(file).catch(() => null) : null;
    if (st?.isFile()) return { entry: { id: id.session_id, file, provider: 'claude', home: id.home, dir: place.dir, root: place.root, key: wanted, mtimeMs: Math.floor(st.mtimeMs), size: st.size } };
    let all = await list();
    let entry = all.entries.find((e) => e.key === wanted);
    if (!entry) {
      all = await list({ fresh: true });
      entry = all.entries.find((e) => e.key === wanted);
    }
    return { entry: entry || null, all };
  }

  return {
    /** The folders of one app: [{ dir, home }]. */
    places: async (provider) => (await roots()).filter((r) => r.provider === provider),

    /** Names only, newest first: conversations written to since a moment. */
    async touchedSince(provider, since) {
      return (await list()).entries.filter((e) => e.provider === provider && e.mtimeMs >= since).slice(0, 50).map(({ key, mtimeMs }) => ({ key, mtimeMs }));
    },

    /** How a conversation ends, or null when it is the hub's own or cannot be read. */
    async ending(key, cwd = '') {
      const { entry } = await find(key, cwd);
      const row = entry ? await describe(entry) : null;
      const ending = row && await readEnding(entry);
      return ending ? { ...ending, text: redactSecrets(ending.text), title: row.title, folder: row.folder } : null;
    },

    /** Names only: is there anything to offer? Opens no conversation. */
    async apps() {
      const apps = new Set();
      for (const place of await roots()) {
        if (apps.has(place.provider)) continue;
        for await (const _ of sessionFiles(place)) { apps.add(place.provider); break; }
      }
      return Object.keys(PAST_SESSION_APPS).filter((p) => apps.has(p));
    },

    /** Newest first. Stops after `budgetMs` with a cursor, so a search through years of work never blocks. */
    async search({ q = '', after = '', limit = 30, budgetMs = 1500, signal } = {}) {
      const words = [...new Set(oneLine(q).toLowerCase().split(' ').filter(Boolean))].slice(0, 12);
      const { entries } = await list({ fresh: !after && !words.length });
      const [, mark, markKey] = /^(\d+)~(.+)$/.exec(after) || [];
      let at = mark ? entries.findIndex((e) => e.mtimeMs < Number(mark) || (e.mtimeMs === Number(mark) && e.key > markKey)) : 0;
      if (at < 0) at = entries.length;
      const until = now() + budgetMs;
      const step = words.length ? 8 : 24;
      const sessions = [];
      let last = null;
      while (at < entries.length && sessions.length < limit && !signal?.aborted) {
        const batch = entries.slice(at, at + step);
        const rows = await Promise.all(batch.map(async (entry) => {
          const row = await describe(entry).catch(() => null);
          return row && words.length ? findIn(entry, row, words, signal).catch(() => null) : row;
        }));
        for (let i = 0; i < batch.length && sessions.length < limit; i += 1) {
          at += 1;
          last = batch[i];
          if (rows[i]) sessions.push(rows[i]);
        }
        if (now() > until) break;
      }
      return { sessions, next: last && at < entries.length ? `${last.mtimeMs}~${last.key}` : null };
    },

    /** One conversation in full, or null when the key names none. */
    async read(key, { signal } = {}) {
      const { entry, all } = await find(key);
      const row = entry ? await describe(entry) : null;
      if (!row) return null;
      const findRollout = (id) => all.rollouts.get(`${entry.home}.${id}`) || null;
      const { turns, gone } = entry.provider === 'claude'
        ? await readClaude(entry, { signal }) : await readCodex(entry, { signal, findRollout });
      const messages = turns.filter((t) => t.text || t.tools.length).map((t) => ({
        role: t.role, text: redactSecrets(t.text), at: t.at,
        tools: t.tools.map(({ name, summary, status }) => ({ name, summary, status })),
      }));
      return { ...row, messages, gone };
    },
  };
}
