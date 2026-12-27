// More than one account of the same AI in one room, such as Work and Private.
// A second account is a second config folder, the way the vendors document it: CLAUDE_CONFIG_DIR and CODEX_HOME.
// Utazora makes that folder and lets the vendor's own program sign in there. It never opens what the program keeps in it.
// The AI that uses the folder is an AI like any other, with its own name. A second account is not a way around a limit.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveCliSpec } from './auto-wake.mjs';
import { accountFolder } from './runners/plan-limits.mjs';
import { PROVIDERS } from './runners/schema.mjs';
import { homeOf } from './runners/user-mcp.mjs';

const run = promisify(execFile);
const fail = (status, message) => Object.assign(new Error(message), { status });

/** `signs`: what the program itself puts into its folder, none of it the login. `spare`: how people name a second folder. */
const APPS = {
  claude: { call: 'Claude', name: 'Claude Code', usual: '.claude', signs: ['.claude.json'], spare: /^\.claude[-_.]([\w.-]{1,40})$/i },
  codex: { call: 'Codex', name: 'Codex', usual: '.codex', signs: ['config.toml', 'sessions', 'installation_id', 'version.json', 'history.jsonl'], spare: /^\.codex[-_.]([\w.-]{1,40})$/i },
};
const NAME_CHARS = 32;
const FOLDER_CHARS = 500; // an agent's config keeps no more
const ID = /^(?:claude|codex)-[a-z0-9-]{1,24}$/;
// Characters nobody sees: control characters, marks that turn the reading direction around, zero-width spaces and tags.
const UNSEEN = /[\p{Cc}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;

/** The name as it is shown, or an error a person can act on. */
export function accountName(raw) {
  const name = (typeof raw === 'string' ? raw : '').slice(0, 1000).normalize('NFC').replace(/\s+/g, ' ').replace(UNSEEN, '').trim();
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(name)) throw fail(400, 'Give the account a name, such as Work');
  if ([...name].length > NAME_CHARS) throw fail(400, `Keep the name to ${NAME_CHARS} characters`);
  return name;
}

/** Only plain letters and digits of the name reach the folder and the handle. Of a name without any, a number is left. */
const slugOf = (name) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20).replace(/^-+|-+$/g, '');

const real = (dir) => { try { return fs.realpathSync.native(dir); } catch { return path.resolve(dir); } };
const sameFolder = (a, b) => {
  if (a === b) return true;
  const [x, y] = [real(a), real(b)];
  return process.platform === 'win32' ? x.toLowerCase() === y.toLowerCase() : x === y;
};
const isInside = (dir, parent) => { const rel = path.relative(real(parent), real(dir)); return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel); };
const namesIn = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };

/** Only this person and the system may look into the folder. On Windows it would else take over what its parent allows. */
async function makePrivate(dir) {
  if (process.platform !== 'win32') return fs.chmodSync(dir, 0o700);
  const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const { stdout } = await run(path.join(system32, 'whoami.exe'), ['/user', '/fo', 'csv', '/nh'], { windowsHide: true, timeout: 10_000 });
  const me = /S-1-[\d-]+/.exec(stdout)?.[0];
  if (!me) throw new Error('no user id');
  // By number, since the names of the groups change with the language of Windows: this person, the system, administrators.
  const grants = [me, 'S-1-5-18', 'S-1-5-32-544'].map((sid) => `*${sid}:(OI)(CI)F`);
  await run(path.join(system32, 'icacls.exe'), [dir, '/inheritance:r', '/grant:r', ...grants], { windowsHide: true, timeout: 10_000 });
}

export class Accounts {
  /**
   * `load()` and `save(list)`: where the list is kept. `configs()`: the AIs in the room. `setup`: the sign-in (AiSetup).
   * `checkSignIn(cli, { fresh })`: 'signed_in', 'signed_out' or 'unknown'. `signOut(cli)`: the vendor's own logout.
   * `join(input, workspace)` adds an AI, `turnOn(id)` starts one that is switched off, and `leave(id)` takes one out and
   * resolves once its program is gone.
   */
  constructor({ dataDir, env = process.env, load, save, configs, setup, checkSignIn, signOut, join, turnOn, leave, onRemoved = () => {}, onChange = () => {} }) {
    Object.assign(this, { env, save, configs, setup, checkSignIn, signOut, join, turnOn, leave, onRemoved, onChange });
    this.dir = path.join(dataDir, 'accounts');
    this.dataDir = dataDir;
    this.removing = new Set();
    const saved = load();
    this.saved = (Array.isArray(saved) ? saved : []).filter((a) => a && ID.test(a.id) && APPS[a.provider] && typeof a.name === 'string' && typeof a.folder === 'string' && path.isAbsolute(a.folder));
  }

  #keep(list) { this.saved = list; this.save(list); this.onChange(); }

  usualFolder(provider) { return accountFolder({ provider }, this.env) || path.join(homeOf(this.env), APPS[provider].usual); }

  /** Every second account, also one that was set up in the form of an AI. */
  all() {
    const list = this.saved.map((a) => ({ ...a, label: `${APPS[a.provider].call} (${a.name})` }));
    for (const c of this.configs()) {
      const folder = APPS[c.provider] ? accountFolder(c) : '';
      if (!folder || sameFolder(folder, this.usualFolder(c.provider)) || list.some((a) => a.provider === c.provider && sameFolder(a.folder, folder))) continue;
      list.push({ id: `@${c.id}`, provider: c.provider, name: c.display_name || c.id, label: c.display_name || c.id, folder, made: false, joined: true });
    }
    return list;
  }

  #get(id) {
    const found = this.all().find((a) => a.id === id);
    if (!found) throw fail(404, 'This account is not in the list any more');
    return found;
  }

  /** The program as it runs for this account. */
  cliOf({ provider, folder }) { return { ...resolveCliSpec(provider), env: { [PROVIDERS[provider].accountFolderEnv]: folder } }; }

  /** The AIs in the room that use this account. */
  usersOf({ provider, folder }) { return this.configs().filter((c) => c.provider === provider && accountFolder(c) && sameFolder(accountFolder(c), folder)); }

  /** Which account an AI uses, for the mark beside its name. '' for the usual one. */
  nameFor(config) {
    const folder = APPS[config.provider] && this.saved.length ? accountFolder(config) : '';
    return (folder && this.saved.find((a) => a.provider === config.provider && sameFolder(a.folder, folder))?.name) || '';
  }

  /** What the screen shows. With `check` the programs are asked whether they are signed in, which takes a moment. */
  async view({ check = false, paused = () => false } = {}) {
    return Promise.all(this.all().map(async (a) => {
      const users = this.usersOf(a);
      const on = users.filter((c) => c.enabled !== false);
      const here = on.find((c) => c.id === a.id) || on[0];
      const answer = users.some((c) => paused(c.id)) || !fs.existsSync(a.folder) ? 'signed_out' : check ? await this.checkSignIn(this.cliOf(a)) : null;
      const state = answer === 'signed_out' ? 'sign_in' : !here ? 'absent' : answer === 'signed_in' ? 'ready' : answer ? 'unchecked' : 'checking';
      return { id: a.id, of: a.provider, name: a.name, label: a.label, folder: a.folder, made: this.#isOurs(a), used_by: users.map((c) => c.id), status: { state, handle: here?.id || '' } };
    }));
  }

  /** Folders of a second account that are already on this computer and not in the list yet. */
  spareFolders() {
    const home = homeOf(this.env);
    const known = this.all();
    const out = [];
    for (const [provider, app] of Object.entries(APPS)) {
      const offer = (dir, name) => {
        if (sameFolder(dir, this.usualFolder(provider)) || known.some((a) => a.provider === provider && sameFolder(a.folder, dir))) return;
        out.push({ of: provider, folder: real(dir), name: name.replace(/[-_.]+/g, ' ').trim().replace(/^\p{Ll}/u, (l) => l.toUpperCase()).slice(0, NAME_CHARS) });
      };
      for (const e of namesIn(home)) if (e.isDirectory() && app.spare.test(e.name) && this.#looksRight(app, path.join(home, e.name))) offer(path.join(home, e.name), app.spare.exec(e.name)[1]);
      for (const e of namesIn(this.dir)) if (e.isDirectory() && ID.test(e.name) && e.name.startsWith(`${provider}-`)) offer(path.join(this.dir, e.name), e.name.slice(provider.length + 1));
    }
    return out;
  }

  /** Whose second account can be added here: the programs that keep a sign-in per folder and are installed. */
  apps() {
    const found = new Set(this.setup.list().filter((ai) => ai.found).map((ai) => ai.id));
    return Object.entries(APPS).filter(([id]) => found.has(id)).map(([id, app]) => ({ id, call: app.call, name: app.name }));
  }

  #looksRight(app, dir) { return namesIn(dir).some((e) => app.signs.includes(e.name)); }

  /** A folder Utazora made: it lies directly in its own accounts folder and is no link to somewhere else. */
  #isOurs({ folder }) {
    try { return fs.lstatSync(folder).isDirectory() && path.dirname(real(folder)) === real(this.dir); } catch { return false; }
  }

  /** The folder a person named, when it can be the second account of this program. */
  #existing(provider, raw) {
    const app = APPS[provider];
    let asked = typeof raw === 'string' ? raw.trim().replace(/^"(.*)"$/, '$1') : '';
    if (/^~[\\/]/.test(asked)) asked = path.join(homeOf(this.env), asked.slice(2));
    // A folder on another computer is not even looked for: Windows would send this person's sign-in there.
    if (!asked || /\p{Cc}/u.test(asked) || /^[\\/]{2}/.test(asked) || !path.isAbsolute(asked) || (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(asked))) {
      throw fail(400, 'Write the full path of a folder on this computer');
    }
    let stat;
    try { stat = fs.statSync(asked); } catch { /* not there */ }
    if (!stat?.isDirectory()) throw fail(400, 'There is no folder with this path');
    const folder = real(asked);
    if (/^[\\/]{2}/.test(folder)) throw fail(400, 'Write the full path of a folder on this computer');
    if (folder.length > FOLDER_CHARS) throw fail(400, 'The path of this folder is too long');
    if (sameFolder(folder, this.usualFolder(provider))) throw fail(409, `${app.name} already uses this folder for your first account`);
    const taken = this.all().find((a) => a.provider === provider && sameFolder(a.folder, folder));
    if (taken) throw fail(409, `${taken.label} already uses this folder`);
    const ours = this.#isOurs({ folder }) && path.basename(folder).startsWith(`${provider}-`);
    const wrong = folder === path.parse(folder).root || sameFolder(folder, homeOf(this.env)) || sameFolder(folder, os.homedir()) ||
      ((isInside(folder, this.dataDir) || sameFolder(folder, this.dataDir)) && !ours);
    if (wrong || (namesIn(folder).length && !this.#looksRight(app, folder) && !ours)) throw fail(400, `This is not a folder ${app.name} keeps an account in`);
    return folder;
  }

  #freeId(provider, name, chosen) {
    const base = `${provider}-${slugOf(name)}`.replace(/-$/, '');
    for (let n = base === provider ? 2 : 1; n < 1000; n += 1) {
      const id = n === 1 ? base : `${base}-${n}`;
      // `codex-cli` and the like are other names of the first account.
      const folder = path.join(this.dir, id);
      if (!resolveCliSpec(id) && !this.saved.some((a) => a.id === id) && (!fs.existsSync(folder) || (chosen && sameFolder(folder, chosen)))) return id;
    }
    throw fail(409, 'Choose another name');
  }

  /** Adds an account and opens the vendor's sign-in for it. One that is signed in already joins at once. */
  async add({ provider, name: rawName, folder: rawFolder = '', workspace = 'default' }) {
    const app = Object.hasOwn(APPS, String(provider)) ? APPS[provider] : null;
    if (!app) throw fail(400, 'Choose Claude Code or Codex');
    const name = accountName(rawName);
    if (!this.apps().some((a) => a.id === provider)) throw fail(409, `${app.name} is not installed yet`);
    if (this.all().some((a) => a.provider === provider && a.name.toLowerCase() === name.toLowerCase())) throw fail(409, `You already have an account with the name ${name}`);
    const chosen = rawFolder ? this.#existing(provider, rawFolder) : '';
    const id = this.#freeId(provider, name, chosen);
    const entry = { id, provider, name, folder: chosen, workspace, joined: false, created_at: new Date().toISOString() };
    if (!chosen) {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      entry.folder = path.join(real(this.dir), id);
      if (entry.folder.length > FOLDER_CHARS) throw fail(409, 'The data folder of Utazora has too long a path for this');
      fs.mkdirSync(entry.folder, { mode: 0o700 });
      await makePrivate(entry.folder).catch(() => {}); // a drive without permissions, such as a USB stick
    }
    this.#keep([...this.saved, entry]);
    if (chosen && (await this.checkSignIn(this.cliOf(entry), { fresh: true })) === 'signed_in') this.#enter(entry);
    else await this.signIn(id);
    return id;
  }

  async signIn(id) {
    const { folder } = this.#get(id);
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); // Codex does not start without it
    await this.setup.start(id, 'sign_in');
  }

  /** The vendor's sign-in worked, or the account was signed in before: its AI comes into the room. */
  signedIn(id) {
    const entry = this.saved.find((a) => a.id === id);
    if (entry && !this.usersOf(entry).length) this.#enter(entry);
  }

  /** Brings an account back whose AI was deleted or switched off. */
  enter(id) {
    const users = this.usersOf(this.#get(id));
    if (!users.length) this.#enter(this.saved.find((a) => a.id === id));
    else if (users.every((c) => c.enabled === false)) this.turnOn((users.find((c) => c.id === id) || users[0]).id);
  }

  #enter(entry) {
    this.join({ id: entry.id, display_name: `${APPS[entry.provider].call} (${entry.name})`, provider: entry.provider, accountFolder: entry.folder }, entry.workspace);
    this.#keep(this.saved.map((a) => (a.id === entry.id ? { ...a, joined: true } : a)));
  }

  /** The person stopped the sign-in. An account that never came into the room is forgotten, with the empty folder made for it. */
  async stopped(id) {
    const entry = this.saved.find((a) => a.id === id);
    if (entry && !entry.joined) await this.remove(id, { deleteFolder: this.#isOurs(entry) });
  }

  /** Its AIs leave the room. The folder with the login goes only when asked for, and only one that Utazora made. */
  async remove(id, { deleteFolder = false } = {}) {
    const account = this.#get(id);
    const ours = this.#isOurs(account);
    if (deleteFolder && !ours && fs.existsSync(account.folder)) throw fail(400, 'Utazora did not make this folder, so it does not delete it');
    if (this.removing.has(id)) throw fail(409, 'This account is being removed already');
    this.removing.add(id);
    try {
      await this.setup.forget(id);
      await Promise.all(this.usersOf(account).map((c) => this.leave(c.id)));
      if (deleteFolder && ours) {
        // On a Mac the login is in the keychain, so only the vendor's own logout removes all of it.
        await this.signOut(this.cliOf(account)).catch(() => {});
        try { await fs.promises.rm(account.folder, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {
          throw fail(409, `Another program still uses ${account.folder}. Close it, then remove the account again.`);
        }
      }
      this.onRemoved(this.cliOf(account));
      this.#keep(this.saved.filter((a) => a.id !== id));
    } finally {
      this.removing.delete(id);
    }
  }
}
