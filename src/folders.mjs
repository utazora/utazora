// The folders of this computer, for picking the one your AIs work in: names of folders only, never of
// files, and only for the owner at this computer.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { statusError } from './git.mjs';

const MAX_FOLDERS = 400;
const DRIVES = ':drives'; // where "Up" leads from C:\. A colon cannot be part of a name on Windows.
const win = process.platform === 'win32';
const HIDDEN = win ? /^[.$]|^(AppData|System Volume Information)$/i : /^\./; // what the file manager does not show either

const isFolder = (dir) => fs.stat(dir).then((s) => s.isDirectory(), () => false);
/** Old Windows shortcuts such as "Application Data" look like folders and refuse to open. */
const opens = async (dir) => { try { await (await fs.opendir(dir)).close(); return true; } catch { return false; } };
const soon = (check) => Promise.race([check, new Promise((r) => { setTimeout(r, 400, false).unref(); })]); // a network drive that is gone answers after a minute

function absolute(raw, home) {
  const text = String(raw || '').trim();
  if (text.length > 1000 || /[\0\r\n]/.test(text)) throw statusError(400, 'This is not a folder.');
  if (win && /^[\\/]{2}/.test(text)) throw statusError(400, 'Choose a folder on this computer.');
  return path.resolve(home, text.replace(/^~(?=$|[\\/])/, home));
}

export async function listFolders(raw, { home = os.homedir() } = {}) {
  if (win && raw === DRIVES) {
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((l) => `${l}:\\`);
    const there = await Promise.all(letters.map((drive) => soon(isFolder(drive))));
    return { path: '', name: '', up: '', folders: letters.filter((_, i) => there[i]).map((drive) => ({ name: drive, path: drive })), more: 0 };
  }
  const dir = absolute(raw, home), parent = path.dirname(dir);
  const at = { path: dir, name: path.basename(dir) || dir, up: parent === dir ? (win ? DRIVES : '') : parent };
  if (!(await isFolder(dir))) return { ...at, folders: [], more: 0, missing: true, creatable: await isFolder(parent) };
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => { throw statusError(403, 'This folder cannot be read.'); });
  const shown = await Promise.all(entries.map(async (e) => !HIDDEN.test(e.name)
    && (e.isDirectory() || (e.isSymbolicLink() && await opens(path.join(dir, e.name))))));
  const names = entries.filter((_, i) => shown[i]).map((e) => e.name).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
  return { ...at, folders: names.slice(0, MAX_FOLDERS).map((name) => ({ name, path: path.join(dir, name) })), more: Math.max(0, names.length - MAX_FOLDERS) };
}

/** Makes one new folder inside one that is there. */
export async function createFolder(raw, { home = os.homedir() } = {}) {
  const dir = absolute(raw, home);
  if (await isFolder(dir)) return { path: dir };
  try { await fs.mkdir(dir); } catch (err) {
    throw statusError(400, err.code === 'ENOENT' ? 'The folder above it is not there.' : err.code === 'EEXIST' ? 'A file has that name.' : 'This folder cannot be made here.');
  }
  return { path: dir };
}
