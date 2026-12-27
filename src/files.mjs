// Reading, finding and saving the files of a room's project for the viewer beside the chat.
// Nothing outside the given folders is ever touched, not even to see whether it exists.
import { createHash } from 'node:crypto';
import { constants as FS } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fuzzyScorePath, invalidateFileCache, workspaceIndex } from './automations.mjs';
import { statusError } from './git.mjs';
import { SECRET_FILE_RE } from './runners/protected.mjs';
import { redactSecrets } from './runners/schema.mjs';

/** Up to here a text goes to the page whole. A longer one is shown a part at a time. */
export const WHOLE_TEXT_BYTES = 1024 * 1024;
export const EDIT_BYTES = 512 * 1024;
const PART_BYTES = 512 * 1024, PART_LINES = 4000, LINES_ABOVE = 1000, BYTES_ABOVE = 128 * 1024;
const TEXT_BYTES = 1024 * 1024 * 1024, IMAGE_BYTES = 40 * 1024 * 1024, PDF_BYTES = 200 * 1024 * 1024;
const CHUNK = 1024 * 1024, SNIFF_BYTES = 8192, KEY_BYTES = 16 * 1024;
const MAX_FOLDER_ROWS = 2000, MAX_FOUND_LINES = 1000, MAX_WEIGHED = 5000;

/* === Which files may be opened === */

const DEVICE_RE = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])$/i;
const MORE_SECRETS_RE = new RegExp(String.raw`(?:^|/)(?:${[
  String.raw`(?:\.ssh|\.gnupg|\.aws|\.azure|\.kube|\.secrets)/.*`,
  String.raw`\.(?:npmrc|netrc|pgpass|pypirc|htpasswd|git-credentials|dockercfg|vault-token)`, '_netrc', String.raw`\.docker/config\.json`,
  String.raw`id_(?:dsa|ecdsa|ecdsa_sk|ed25519_sk)(?:\.pub)?`, String.raw`.*\.(?:ppk|p8|jks|keystore|kdbx|agekey)`,
  String.raw`\.?credentials(?:\.(?:json|ya?ml|toml|ini|db))?`, String.raw`oauth_creds\.json`, String.raw`\.(?:codex|config/[^/]+)/auth\.json`,
  String.raw`secrets\.vault\.json`,
].join('|')})$`, 'i');

export const isSecretFile = (rel) => SECRET_FILE_RE.test(rel) || MORE_SECRETS_RE.test(rel);

const isInside = (target, root) => {
  const rel = path.relative(root, target);
  return !rel || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
const toPosix = (p) => (path.sep === '\\' ? p.replace(/\\/g, '/') : p);

/** Refuses a name that Windows or git would read as something else than a plain file below the folder. */
export function checkFileName(rel, platform = process.platform) {
  const win = platform === 'win32';
  // eslint-disable-next-line no-control-regex
  if (typeof rel !== 'string' || rel.length > 4096 || /[\u0000-\u001f\u007f]/.test(rel)) throw statusError(400, 'This is not a file name.');
  if (/^[\\/]/.test(rel) || (win && /[:*?"<>|]/.test(rel))) throw statusError(400, 'This is not a file name.');
  for (const part of rel.split(win ? /[\\/]/ : '/')) {
    if (part === '..') throw statusError(403, 'This path leaves the project.');
    if (part.toLowerCase() === '.git') throw statusError(403, 'Git keeps its own data there. It stays closed.');
    if (!win || part === '.' || !part) continue;
    // Windows drops dots and spaces at the end, so ".env." would open ".env".
    if (/[. ]$/.test(part) || DEVICE_RE.test(part.split('.')[0].trimEnd())) throw statusError(400, 'This is not a file name.');
  }
}

const notFound = () => statusError(404, 'This file is not in the project.');
const secret = () => statusError(403, 'Keys and .env files stay closed here.');

async function realFolder(dir) {
  try {
    const real = await fs.realpath(dir);
    return (await fs.stat(real)).isDirectory() ? real : null;
  } catch { return null; }
}

/**
 * Finds a file or folder inside `folders`. The first one is the project of the room; a full path may also lie in one of the others.
 * Gives { abs, path, rel, root, stat }, where `path` is what to ask for next time. Everything else throws.
 */
export async function locate(raw, { folders, home = '', dataDir = '', secrets = false }) {
  let asked = String(raw ?? '');
  if (home && /^~[\\/]/.test(asked)) asked = path.join(home, asked.slice(2));
  let root = null, rel = asked;
  if (path.isAbsolute(asked) || /^[\\/]{2}/.test(asked) || /^[A-Za-z]:[\\/]/.test(asked)) {
    if (/[\u0000-\u001f\u007f]/.test(asked)) throw statusError(400, 'This is not a file name.');
    // Only compared as text. On Windows, looking for a file on another computer already sends this account's sign-in there.
    const full = path.normalize(asked);
    for (const dir of folders) {
      root = [path.resolve(dir), await realFolder(dir)].find((d) => d && isInside(full, d));
      if (root) { rel = path.relative(root, full); break; }
    }
    if (!root) throw statusError(403, 'This file is outside the projects of this room.');
  }
  checkFileName(rel);
  if (!secrets && isSecretFile(toPosix(rel))) throw secret();
  const roots = (await Promise.all(folders.map(realFolder))).filter(Boolean);
  const project = await realFolder(folders[0]);
  if (!project) throw statusError(404, 'The project folder is not there.');
  let abs;
  try { abs = await fs.realpath(path.resolve(root || project, rel)); } catch { throw notFound(); }
  // Links are followed by now, so this is where the file really is.
  const within = [project, ...roots.sort((a, b) => b.length - a.length)].find((r) => isInside(abs, r));
  if (!within) throw statusError(403, 'This path leaves the project.');
  const real = toPosix(path.relative(within, abs));
  checkFileName(real);
  if (!secrets && isSecretFile(real)) throw secret();
  const data = dataDir ? await realFolder(dataDir) : null;
  if (data && isInside(abs, data) && !isInside(within, data)) throw statusError(403, 'Utazora keeps its own data there. It stays closed.');
  const stat = await fs.stat(abs, { bigint: true }).catch(() => { throw notFound(); });
  if (!stat.isFile() && !stat.isDirectory()) throw statusError(400, 'This is not a file.');
  return { abs, rel: real, path: within === project ? real : toPosix(abs), root: within, stat };
}

/** Opens what `locate` checked. A file that was swapped for another one in between is refused. */
async function openChecked(found, flags = FS.O_RDONLY) {
  if (!found.stat.isFile()) throw statusError(400, 'This is a folder.');
  let handle;
  try { handle = await fs.open(found.abs, flags | (FS.O_NOFOLLOW || 0) | (FS.O_NONBLOCK || 0)); } catch (err) {
    if (err.code === 'ENOENT') throw notFound();
    throw statusError(403, err.code === 'EBUSY' ? 'Another program is using this file.' : flags === FS.O_RDONLY ? 'This file cannot be read.' : 'This file is read-only.');
  }
  try {
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.ino !== found.stat.ino || stat.dev !== found.stat.dev || (await fs.realpath(found.abs)) !== found.abs) {
      throw statusError(409, 'This file was replaced just now. Open it again.');
    }
    return { handle, stat };
  } catch (err) { await handle.close(); throw err; }
}

async function readBytes(handle, from, length) {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const { bytesRead } = await handle.read(buf, done, length - done, from + done);
    if (!bytesRead) break;
    done += bytesRead;
  }
  return buf.subarray(0, done);
}

/* === What a file is === */

const IMAGES = [
  ['image/png', (b) => b.readUInt32BE(0) === 0x89504e47],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => /^GIF8[79]a/.test(b.toString('latin1', 0, 6))],
  ['image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'],
  ['image/avif', (b) => /^ftypavi[fs]/.test(b.toString('latin1', 4, 12))],
  ['image/bmp', (b) => b[0] === 0x42 && b[1] === 0x4d && b.readUInt32LE(6) === 0],
  ['image/x-icon', (b) => b.readUInt32LE(0) === 0x00010000 && b[4] > 0 && b[5] === 0],
];
const KINDS = [
  [/\.(?:zip|7z|rar|gz|tgz|bz2|xz|zst|tar|jar|war|apk|whl|crate|nupkg)$/i, 'Archive'], [/\.(?:exe|msi|com|scr)$/i, 'Windows program'],
  [/\.(?:dll|so|dylib|node|a|lib|o|obj|pdb|wasm|class|pyc)$/i, 'Compiled code'], [/\.(?:mp4|mov|webm|mkv|avi|m4v)$/i, 'Video'],
  [/\.(?:mp3|wav|ogg|flac|m4a|aac|opus)$/i, 'Sound'], [/\.(?:woff2?|ttf|otf|eot)$/i, 'Font'], [/\.(?:sqlite3?|db|mdb)$/i, 'Database'],
  [/\.(?:docx?|odt|rtf|pages)$/i, 'Text document'], [/\.(?:xlsx?|ods|numbers)$/i, 'Spreadsheet'], [/\.(?:pptx?|odp|key)$/i, 'Presentation'],
  [/\.(?:psd|ai|sketch|fig|xcf|tiff?|heic|icns)$/i, 'Picture'], [/\.(?:blend|fbx|glb|stl|obj|usdz)$/i, '3D model'], [/\.(?:onnx|safetensors|gguf|pt|pkl|npy|npz|parquet)$/i, 'Data'],
];

function sniff(head, name) {
  const padded = head.length < 16 ? Buffer.concat([head, Buffer.alloc(16 - head.length)]) : head;
  const image = IMAGES.find(([, test]) => test(padded));
  if (image) return { kind: 'image', mime: image[0] };
  if (head.toString('latin1', 0, 5) === '%PDF-') return { kind: 'pdf', mime: 'application/pdf' };
  const wide = head[0] === 0xff && head[1] === 0xfe ? 'utf-16le' : head[0] === 0xfe && head[1] === 0xff ? 'utf-16be' : '';
  if (!wide && head.includes(0)) return { kind: 'binary', label: KINDS.find(([re]) => re.test(name))?.[1] || 'Binary file' };
  return { kind: 'text', wide };
}

const hashOf = (bytes) => createHash('sha256').update(bytes).digest('hex');

function decode(bytes, wide = '') {
  if (wide) return { text: new TextDecoder(wide).decode(bytes), encoding: wide === 'utf-16le' ? 'UTF-16' : 'UTF-16 BE' };
  try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }; } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252' };
  }
}

/** Without the beginning of a letter whose rest was cut off. */
function wholeLetters(bytes) {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const b = bytes[bytes.length - back];
    if (b < 0x80) break;
    if (b >= 0xc0) return back < (b >= 0xf0 ? 4 : b >= 0xe0 ? 3 : 2) ? bytes.subarray(0, bytes.length - back) : bytes;
  }
  return bytes;
}

const countLines = (bytes) => {
  let n = 0;
  for (let i = bytes.indexOf(10); i >= 0; i = bytes.indexOf(10, i + 1)) n += 1;
  return n;
};

const hide = (text) => {
  const shown = redactSecrets(text, { keepLines: true });
  return { text: shown, redacted: shown !== text };
};

/** Counts the lines of a long file and says where the part around `line` starts and ends, without keeping the file in memory. */
async function findPart(handle, size, line) {
  const buf = Buffer.alloc(CHUNK), recent = new Float64Array(LINES_ABOVE + 1); // where the last lines began
  let lines = 1, from = -1, to = -1, first = 1, begin = 0, pos = 0;
  const startHere = () => {
    let above = Math.min(lines - 1, LINES_ABOVE);
    while (above && begin - recent[(lines - 1 - above) % recent.length] > BYTES_ABOVE) above -= 1;
    first = lines - above;
    from = above ? recent[(first - 1) % recent.length] : begin;
  };
  if (line === 1) startHere();
  while (pos < size) {
    const { bytesRead } = await handle.read(buf, 0, Math.min(CHUNK, size - pos), pos);
    if (!bytesRead) break;
    const view = buf.subarray(0, bytesRead);
    for (let i = view.indexOf(10); i >= 0; i = view.indexOf(10, i + 1)) {
      const next = pos + i + 1;
      if (from >= 0 && to < 0 && next - from > PART_BYTES && begin > from) to = begin;
      if (next >= size) break; // the end of the last line starts no new one
      lines += 1;
      begin = next;
      if (from < 0) { recent[(lines - 1) % recent.length] = next; if (lines === line) startHere(); }
      if (from >= 0 && to < 0 && lines - first >= PART_LINES) to = next;
    }
    pos += bytesRead;
  }
  if (from < 0) startHere(); // asked for a line after the end
  if (to < 0) to = begin > from && pos - from > PART_BYTES ? begin : pos;
  return { from, to: Math.min(to, from + PART_BYTES), first, lines };
}

/** Reads one file for the page: its text, or what else it is. `known` is the version the page already has. */
export async function readProjectFile(raw, where, { line = 1, known = '' } = {}) {
  const found = await locate(raw, where);
  if (found.stat.isDirectory()) return { ok: true, folder: true, path: found.path };
  const { handle, stat } = await openChecked(found);
  try {
    const size = Number(stat.size);
    const base = { ok: true, path: found.path, abs: found.abs, name: path.basename(found.abs), project: path.basename(found.root), size, modified: Number(stat.mtimeMs) };
    const kind = sniff(await readBytes(handle, 0, Math.min(size, SNIFF_BYTES)), base.name);
    const quick = `${size}-${stat.mtimeNs}`;
    if (kind.kind !== 'text') return { ...base, ...kind, version: quick, ...(known === quick ? { unchanged: true } : {}) };
    const at = Math.max(1, Math.floor(Number(line)) || 1);
    if (size > WHOLE_TEXT_BYTES) {
      if (size > TEXT_BYTES || kind.wide) return { ...base, kind: 'binary', label: 'Text file', version: quick };
      if (known === quick) return { ...base, kind: 'text', version: quick, unchanged: true };
      const part = await findPart(handle, size, at);
      // A key may have begun above this part, so a few lines more are read before keys are hidden.
      const lead = Math.min(part.from, KEY_BYTES);
      let bytes = await readBytes(handle, part.from - lead, part.to - part.from + lead);
      if (lead < part.from) bytes = bytes.subarray(bytes.indexOf(10) + 1); // half a line, perhaps half a letter
      const leadLines = countLines(bytes.subarray(0, Math.max(0, bytes.length - (part.to - part.from))));
      const { text, redacted } = hide(decode(wholeLetters(bytes)).text);
      const rows = text.split('\n').slice(leadLines);
      if (rows.length > 1 && rows.at(-1) === '') rows.pop();
      return { ...base, kind: 'text', version: quick, text: rows.join('\n'), redacted, part: { first: part.first, last: part.first + rows.length - 1, lines: part.lines } };
    }
    const bytes = await readBytes(handle, 0, size);
    const version = hashOf(bytes);
    if (known === version) return { ...base, kind: 'text', version, unchanged: true };
    const { text: plain, encoding } = decode(bytes, kind.wide);
    if (plain.includes('\0')) return { ...base, kind: 'binary', label: 'Binary file', version };
    const { text, redacted } = hide(plain);
    return { ...base, kind: 'text', version, text, encoding, redacted, editable: encoding === 'UTF-8' && !redacted && size <= EDIT_BYTES };
  } finally { await handle.close(); }
}

/** The numbers of the lines that hold `query`, for files the page has only a part of. */
export async function findInFile(raw, where, query) {
  const needle = String(query || '').toLowerCase();
  if (!needle || needle.length > 200) throw statusError(400, 'Type what to look for.');
  const { handle, stat } = await openChecked(await locate(raw, where));
  try {
    const size = Number(stat.size), decoder = new TextDecoder(), buf = Buffer.alloc(CHUNK);
    if (size > TEXT_BYTES) throw statusError(400, 'This file is too large to search here.');
    const lines = [];
    let rest = '', no = 1, total = 0;
    const look = (row) => { if (row.toLowerCase().includes(needle)) { total += 1; if (lines.length < MAX_FOUND_LINES) lines.push(no); } no += 1; };
    for (let pos = 0; pos < size;) {
      const { bytesRead } = await handle.read(buf, 0, CHUNK, pos);
      if (!bytesRead) break;
      pos += bytesRead;
      const rows = (rest + decoder.decode(buf.subarray(0, bytesRead), { stream: true })).split('\n');
      rest = rows.pop();
      if (rest.length > 4 * CHUNK) rest = rest.slice(-CHUNK); // one endless line
      rows.forEach(look);
    }
    if (rest) look(rest);
    return { ok: true, lines, total };
  } finally { await handle.close(); }
}

/* === Pictures and PDFs as they are === */

const INERT = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
// Chrome's own PDF page does not start inside "sandbox". The type is fixed and nothing may be loaded, so it can only ever be a PDF.
const PDF_POLICY = "default-src 'none'; style-src 'unsafe-inline'; object-src 'self'; frame-ancestors 'self'";

/** Opens a picture or PDF for the page. Gives the headers and a stream; every other kind is refused. */
export async function openRaw(raw, where) {
  const found = await locate(raw, where);
  const { handle, stat } = await openChecked(found);
  try {
    const size = Number(stat.size), name = path.basename(found.abs);
    const kind = sniff(await readBytes(handle, 0, Math.min(size, SNIFF_BYTES)), name);
    const isSvg = kind.kind === 'text' && /\.svg$/i.test(name);
    if (kind.kind !== 'image' && kind.kind !== 'pdf' && !isSvg) throw statusError(415, 'Only pictures and PDFs are shown this way.');
    if (size > (kind.kind === 'pdf' ? PDF_BYTES : IMAGE_BYTES)) throw statusError(413, 'This file is too large to show here.');
    const isPdf = kind.kind === 'pdf';
    return {
      headers: {
        'Content-Type': isSvg ? 'image/svg+xml' : kind.mime, 'Content-Length': String(size), 'Cache-Control': 'private, no-store',
        'Content-Security-Policy': isPdf ? PDF_POLICY : INERT, 'X-Frame-Options': isPdf ? 'SAMEORIGIN' : 'DENY',
        'Cross-Origin-Resource-Policy': 'same-origin', 'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`,
      },
      // The size was announced already, so a file that grows meanwhile is not followed.
      stream: size ? handle.createReadStream({ start: 0, end: size - 1 }) : (await handle.close(), null),
    };
  } catch (err) { await handle.close().catch(() => {}); throw err; }
}

/* === Folders and search === */

const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;
const SKIPPED = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.agent-hub-worktrees', '.DS_Store']);

/** One folder: what is in it now, without what git ignores. */
export async function listFolder(raw, where, { env } = {}) {
  const found = await locate(raw || '.', where);
  if (!found.stat.isDirectory()) throw statusError(400, 'This is not a folder.');
  const entries = await fs.readdir(found.abs, { withFileTypes: true }).catch(() => { throw statusError(403, 'This folder cannot be read.'); });
  let known = null;
  const index = await workspaceIndex(found.root, { env });
  if (index.source === 'git') {
    const inFolder = (files, prefix) => {
      const names = new Set();
      for (const file of files) if (file.startsWith(prefix)) names.add(file.slice(prefix.length).split('/', 1)[0]);
      return names;
    };
    known = inFolder(index.files, found.rel ? `${found.rel}/` : '');
    if (!known.size && found.rel) {
      // A repository inside the project keeps its own list. A folder that git ignores has none and is shown as it is.
      const own = await workspaceIndex(found.abs, { env });
      known = own.source === 'git' && own.files.length ? inFolder(own.files, '') : null;
    }
  }
  const folders = [], files = [];
  for (const entry of entries) {
    if (entry.name.toLowerCase() === '.git' || (known ? !known.has(entry.name) : SKIPPED.has(entry.name))) continue;
    let isFolder = entry.isDirectory();
    if (entry.isSymbolicLink()) {
      const target = await locate(path.join(found.abs, entry.name), { ...where, secrets: true }).catch(() => null);
      if (!target) continue; // leads out of the project, or nowhere
      isFolder = target.stat.isDirectory();
    } else if (!isFolder && !entry.isFile()) continue;
    if (isFolder) folders.push({ name: entry.name });
    else files.push({ name: entry.name, ...(isSecretFile(found.rel ? `${found.rel}/${entry.name}` : entry.name) ? { closed: true } : {}) });
  }
  folders.sort((a, b) => byName(a.name, b.name));
  files.sort((a, b) => byName(a.name, b.name));
  const total = folders.length + files.length;
  const shownFolders = folders.slice(0, MAX_FOLDER_ROWS);
  return {
    ok: true, path: found.rel ? found.path : '', project: path.basename(found.root) || found.root,
    folders: shownFolders, files: files.slice(0, MAX_FOLDER_ROWS - shownFolders.length), more: Math.max(0, total - MAX_FOLDER_ROWS),
  };
}

const lowered = new WeakMap(); // the list of an index -> the same names in lower case
const lowerNames = (files) => {
  if (!lowered.has(files)) lowered.set(files, files.map((f) => f.toLowerCase()));
  return lowered.get(files);
};
const inOrder = (name, letters) => {
  let at = -1;
  for (const c of letters) { at = name.indexOf(c, at + 1); if (at < 0) return false; }
  return true;
};
const toHit = (file) => {
  const at = file.lastIndexOf('/');
  return { path: file, name: file.slice(at + 1), folder: at < 0 ? '' : file.slice(0, at) };
};

/** Finds files by a part of their name. Several words must all be there, in any order. */
export async function searchFiles(query, where, { env, limit = 60 } = {}) {
  const project = await realFolder(where.folders[0]);
  if (!project) throw statusError(404, 'The project folder is not there.');
  const { files, source } = await workspaceIndex(project, { env });
  const names = lowerNames(files);
  const words = String(query || '').slice(0, 200).toLowerCase().replace(/\\/g, '/').split(/\s+/).filter(Boolean);
  const last = words.at(-1) || '';
  let hits = [];
  if (words.length) names.forEach((name, i) => { if (words.every((w) => name.includes(w))) hits.push(i); });
  let total = hits.length;
  // One letter fits nearly everything. Only the best candidates are worth weighing.
  for (const better of [(n) => n.indexOf(last, n.lastIndexOf('/') + 1) >= 0, (n) => n.startsWith(last, n.lastIndexOf('/') + 1)]) {
    if (hits.length <= MAX_WEIGHED) break;
    const kept = hits.filter((i) => better(names[i]));
    if (kept.length >= limit) hits = kept;
  }
  hits = hits.slice(0, MAX_WEIGHED).map((i) => ({ i, score: fuzzyScorePath(names[i], last) }));
  // Letters that only stand in this order, such as "gtchg" for git-changes. Looked for when little else fits.
  if (total < 10 && words.length === 1 && last.length > 1) {
    const seen = new Set(hits.map((h) => h.i));
    names.forEach((name, i) => { if (!seen.has(i) && inOrder(name, last)) { total += 1; hits.push({ i, score: Math.min(299, fuzzyScorePath(name, last)) }); } });
  }
  hits.sort((a, b) => b.score - a.score || files[a.i].length - files[b.i].length || (files[a.i] < files[b.i] ? -1 : 1));
  const shown = hits.map((h) => files[h.i]).filter((f) => !isSecretFile(f) && !f.endsWith('/')).slice(0, limit);
  // Git still lists what was deleted since the last commit.
  const there = await Promise.all(shown.map((f) => fs.lstat(path.join(project, f)).then(() => true, () => false)));
  return { ok: true, total, all: files.length, partial: source !== 'git' && files.length >= 15_000, files: shown.filter((_f, i) => there[i]).map(toHit) };
}

/** Where a file could be that was named without its folders. `sure` when exactly one ends like that. */
export async function guessFile(raw, where, { env } = {}) {
  const project = await realFolder(where.folders[0]);
  if (!project) return { files: [], sure: false };
  const { files } = await workspaceIndex(project, { env });
  const names = lowerNames(files);
  const parts = String(raw || '').toLowerCase().replace(/\\/g, '/').split('/').filter((p) => p && p !== '.' && p !== '..');
  for (let skip = 0; skip < parts.length; skip += 1) {
    const tail = parts.slice(skip).join('/');
    const hits = [];
    names.forEach((name, i) => { if ((name === tail || name.endsWith(`/${tail}`)) && !isSecretFile(files[i])) hits.push(files[i]); });
    if (hits.length) return { files: hits.sort((a, b) => a.length - b.length).slice(0, 30).map(toHit), sure: hits.length === 1 && (!skip || parts.length - skip > 1) };
  }
  return { files: [], sure: false };
}

/* === Saving a small change === */

const LINE_RE = /[^\r\n]*(?:\r\n|\n|\r|$)/g;
const splitLines = (text) => { const rows = text.match(LINE_RE) || ['']; if (rows.length > 1 && rows.at(-1) === '') rows.pop(); return rows; };
const bare = (row) => row.replace(/[\r\n]+$/, '');

/** A text box knows only \n. Lines nobody touched keep their own endings, new ones get the kind the file uses most. */
export function keepLineEndings(before, after) {
  const old = splitLines(before), next = splitLines(after.replace(/\r\n?/g, '\n'));
  const crlf = (before.match(/\r\n/g) || []).length, lf = (before.match(/(?<!\r)\n/g) || []).length;
  const eol = crlf > lf ? '\r\n' : '\n';
  const same = (a, b) => bare(a) === bare(b) && /[\r\n]$/.test(a) === /[\r\n]$/.test(b);
  let top = 0, end = 0;
  while (top < old.length && top < next.length && same(old[top], next[top])) top += 1;
  while (end < old.length - top && end < next.length - top && same(old[old.length - 1 - end], next[next.length - 1 - end])) end += 1;
  return [...old.slice(0, top), ...next.slice(top, next.length - end).map((row) => (row.endsWith('\n') ? bare(row) + eol : row)), ...old.slice(old.length - end)].join('');
}

/**
 * Writes `text` into a file, but only over the version the page has shown. If somebody changed it since, nothing is written
 * and the answer holds what is there now.
 */
export async function saveProjectFile(raw, where, { text, version, readOnly = () => false }) {
  if (typeof text !== 'string' || typeof version !== 'string' || !version) throw statusError(400, 'text and version are needed.');
  const found = await locate(raw, where);
  if (readOnly(found.abs)) throw statusError(403, 'This folder is set to read-only in Utazora.');
  // One after the other, or two people could both pass the check before either has written.
  const turn = (saving.get(found.abs) || Promise.resolve()).then(() => write(found, text, version));
  const done = turn.catch(() => {}).then(() => { if (saving.get(found.abs) === done) saving.delete(found.abs); });
  saving.set(found.abs, done);
  return turn;
}

const saving = new Map(); // file -> the save that is under way

async function write(found, text, version) {
  const { handle, stat } = await openChecked(found, FS.O_RDWR);
  try {
    const size = Number(stat.size);
    if (size > EDIT_BYTES) throw statusError(413, 'This file is too large to edit here.');
    const before = await readBytes(handle, 0, size);
    const kind = sniff(before.subarray(0, SNIFF_BYTES), found.rel);
    const { text: plain, encoding } = decode(before, kind.wide);
    if (kind.kind !== 'text' || encoding !== 'UTF-8' || plain.includes('\0')) throw statusError(415, 'Only UTF-8 text can be edited here.');
    if (hide(plain).redacted) throw statusError(403, 'This file holds a key that is hidden here, so it can only be changed in your editor.');
    if (hashOf(before) !== version) return { ok: false, conflict: true, error: 'This file was changed since you opened it. Nothing was saved.' };
    const mark = before[0] === 0xef && before[1] === 0xbb && before[2] === 0xbf ? before.subarray(0, 3) : Buffer.alloc(0);
    const after = Buffer.concat([mark, Buffer.from(keepLineEndings(plain, text), 'utf8')]);
    if (after.length > EDIT_BYTES) throw statusError(413, 'This text is too large to save here.');
    if (after.equals(before)) return { ok: true, path: found.path, version, unchanged: true };
    const put = async (bytes) => {
      for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at, bytes.length - at, at)).bytesWritten;
      await handle.truncate(bytes.length);
      await handle.sync();
    };
    // Written into the same file, so its rights and links stay. If the disk is full halfway, the old text goes back.
    try { await put(after); } catch (err) {
      await put(before).catch(() => {});
      throw statusError(507, `The file could not be saved (${err.code || 'error'}). It is as it was.`);
    }
    invalidateFileCache(found.root);
    return { ok: true, path: found.path, version: hashOf(after) };
  } finally { await handle.close(); }
}
