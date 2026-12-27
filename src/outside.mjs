// Work that starts outside the room: somebody names an AI on Slack, on Discord or on GitHub, the AI works in the linked
// room, and its answer goes back to that one thread.
//
// What holds for all three:
// - Off until the owner switches it on, and only people and places on the owner's lists count.
// - The message enters the room under its own sender, never as the owner, and reaches only the AIs it names. The runner
//   manager gives such a turn a conversation of its own and never lets it change something without asking (`#outside`).
// - Only an AI's answer to that message goes out. What a person writes in the room, and what an AI answers to that
//   person, stays in the room.
// - Tokens are in the keychain. The browser is told whether there is one.

import os from 'node:os';
import { normalizeAgent, normalizeChannel, nowIso } from './config.mjs';
import { statusError } from './git.mjs';
import { DiscordLink } from './outside-discord.mjs';
import { GitHubLink } from './outside-github.mjs';
import { SlackLink } from './outside-slack.mjs';
import { mentionPattern, mentionText } from './public/assets/mentions.js';
import { redactSecrets } from './runners/schema.mjs';

export const OUTSIDE_SERVICES = ['slack', 'discord', 'github'];
export const OUTSIDE_NAMES = { slack: 'Slack', discord: 'Discord', github: 'GitHub' };
const LINKS = { slack: SlackLink, discord: DiscordLink, github: GitHubLink };
const TOKENS = {
  slack: { bot_token: 'slack.bot_token', app_token: 'slack.app_token' },
  discord: { bot_token: 'discord.bot_token' },
  github: {},
};
const TOKEN_SHAPES = {
  slack: {
    bot_token: [/^xoxb-[A-Za-z0-9-]{10,250}$/, 'That is not a bot token. It starts with xoxb-'],
    app_token: [/^xapp-[A-Za-z0-9-]{10,250}$/, 'That is not an app-level token. It starts with xapp-'],
  },
  discord: { bot_token: [/^[\w-]{20,}\.[\w-]{5,}\.[\w-]{20,}$/, 'That is not a Discord bot token. Copy it from the Bot page'] },
};
const PERSON_SHAPES = { slack: /^[UW][A-Z0-9]{5,20}$/, discord: /^\d{15,21}$/, github: /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i };
const PLACE_SHAPES = { slack: /^[CG][A-Z0-9]{5,20}$/, discord: /^\d{15,21}$/ };
const WORD_RE = /^[a-z][a-z0-9_-]{1,23}$/;

const STARTS_PER_HOUR = 30;
const SEEN_DAYS = 30;
const MAX_WAITING = 5;
const HOUR = 3600_000;
const MAX_TEXT = 20_000;

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS outside_places (
    service TEXT NOT NULL, place TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (service, place)
  );
  CREATE TABLE IF NOT EXISTS outside_people (
    service TEXT NOT NULL, person TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, PRIMARY KEY (service, person)
  );
  CREATE TABLE IF NOT EXISTS outside_threads (
    root_seq INTEGER PRIMARY KEY, service TEXT NOT NULL, place TEXT NOT NULL, thread TEXT NOT NULL, channel TEXT NOT NULL,
    agents_json TEXT NOT NULL DEFAULT '[]', reply_mode TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, UNIQUE (service, place, thread)
  );
  CREATE TABLE IF NOT EXISTS outside_seen (
    service TEXT NOT NULL, key TEXT NOT NULL, seq INTEGER, at TEXT NOT NULL, PRIMARY KEY (service, key)
  );
  CREATE INDEX IF NOT EXISTS idx_outside_seen_seq ON outside_seen(seq);
  CREATE TABLE IF NOT EXISTS outside_answers (
    seq INTEGER PRIMARY KEY, root_seq INTEGER NOT NULL, service TEXT NOT NULL, state TEXT NOT NULL, parts_sent INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_outside_answers_state ON outside_answers(state);
`;

/** What the owner set up, which thread belongs to which room message, and what was already taken in or sent. */
class OutsideStore {
  constructor(hub) {
    this.hub = hub;
    this.db = hub.db;
    this.db.exec(SCHEMA);
  }

  #get(sql, ...p) { return this.db.prepare(sql).get(...p); }
  #all(sql, ...p) { return this.db.prepare(sql).all(...p); }
  #run(sql, ...p) { return this.db.prepare(sql).run(...p); }

  config() {
    let saved = {};
    try { saved = JSON.parse(this.#get("SELECT value FROM hub_meta WHERE key = 'outside_config'")?.value || '{}'); } catch { /* start again from nothing */ }
    return Object.fromEntries(OUTSIDE_SERVICES.map((s) => [s, { enabled: false, tokens: {}, ...(s === 'github' ? { word: 'ask', auto_send: false } : {}), ...(saved[s] || {}) }]));
  }

  saveConfig(service, patch) {
    const all = this.config();
    all[service] = { ...all[service], ...patch };
    this.#run("INSERT INTO hub_meta (key, value) VALUES ('outside_config', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(all));
    return all[service];
  }

  places(service) { return this.#all('SELECT * FROM outside_places WHERE service = ? ORDER BY created_at, place', service); }
  place(service, place) { return this.#get('SELECT * FROM outside_places WHERE service = ? AND place = ?', service, String(place)) || null; }
  link(service, place, channel, name = '') {
    this.#run(`INSERT INTO outside_places (service, place, name, channel, created_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(service, place) DO UPDATE SET channel = excluded.channel, name = CASE WHEN excluded.name != '' THEN excluded.name ELSE name END`,
    service, place, name, channel, nowIso());
  }
  unlink(service, place) { this.#run('DELETE FROM outside_places WHERE service = ? AND place = ?', service, place); }

  people(service) { return this.#all('SELECT * FROM outside_people WHERE service = ? ORDER BY created_at, person', service); }
  person(service, person) { return this.#get('SELECT * FROM outside_people WHERE service = ? AND person = ?', service, String(person)) || null; }
  allow(service, person, name = '') {
    this.#run(`INSERT INTO outside_people (service, person, name, created_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(service, person) DO UPDATE SET name = CASE WHEN excluded.name != '' THEN excluded.name ELSE name END`, service, person, name, nowIso());
  }
  disallow(service, person) { this.#run('DELETE FROM outside_people WHERE service = ? AND person = ?', service, person); }

  #thread(row) { return row ? { ...row, agents: JSON.parse(row.agents_json || '[]') } : null; }
  thread(service, place, thread) { return this.#thread(this.#get('SELECT * FROM outside_threads WHERE service = ? AND place = ? AND thread = ?', service, place, thread)); }
  threadByRoot(seq) { return this.#thread(this.#get('SELECT * FROM outside_threads WHERE root_seq = ?', seq)); }
  addThread(row) {
    this.#run('INSERT OR REPLACE INTO outside_threads (root_seq, service, place, thread, channel, agents_json, reply_mode, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      row.root_seq, row.service, row.place, row.thread, row.channel, JSON.stringify(row.agents), row.reply_mode || '', nowIso());
  }
  setThread(rootSeq, { agents, reply_mode }) {
    if (agents) this.#run('UPDATE outside_threads SET agents_json = ? WHERE root_seq = ?', JSON.stringify(agents), rootSeq);
    if (reply_mode !== undefined) this.#run('UPDATE outside_threads SET reply_mode = ? WHERE root_seq = ?', reply_mode, rootSeq);
  }
  dropThread(rootSeq) { this.#run('DELETE FROM outside_threads WHERE root_seq = ?', rootSeq); }

  seen(service, key) { return this.#get('SELECT * FROM outside_seen WHERE service = ? AND key = ?', service, key) || null; }
  /** One caller gets the message, however often it is delivered. */
  claim(service, key, seq = null) { return this.#run('INSERT OR IGNORE INTO outside_seen (service, key, seq, at) VALUES (?, ?, ?, ?)', service, key, seq, nowIso()).changes === 1; }
  unclaim(service, key) { this.#run('DELETE FROM outside_seen WHERE service = ? AND key = ? AND seq IS NULL', service, key); }
  claimedAs(service, key, seq) { this.#run('UPDATE outside_seen SET seq = ? WHERE service = ? AND key = ?', seq, service, key); }
  startsSince(service, since) { return this.#get('SELECT COUNT(*) AS n FROM outside_seen WHERE service = ? AND seq IS NOT NULL AND key NOT LIKE \'said:%\' AND at > ?', service, since).n; }
  prune() { this.#run('DELETE FROM outside_seen WHERE at < ?', new Date(Date.now() - SEEN_DAYS * 24 * HOUR).toISOString()); }

  answer(seq) { return this.#get('SELECT * FROM outside_answers WHERE seq = ?', Number(seq)) || null; }
  answers(state, service = null) { return this.#all('SELECT * FROM outside_answers WHERE state = ? AND (? IS NULL OR service = ?) ORDER BY seq', state, service, service); }
  saveAnswer(row) {
    const ts = nowIso();
    this.#run(`INSERT INTO outside_answers (seq, root_seq, service, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(seq) DO NOTHING`, row.seq, row.root_seq, row.service, row.state, ts, ts);
  }
  /** The row for the queue, and the same state on the message for the screen. */
  setAnswer(seq, patch) {
    const cols = ['state', 'parts_sent', 'error', 'url'].filter((k) => patch[k] !== undefined);
    this.#run(`UPDATE outside_answers SET ${cols.map((c) => `${c} = ?`).join(', ')}, updated_at = ? WHERE seq = ?`, ...cols.map((c) => patch[c]), nowIso(), seq);
    const row = this.answer(seq);
    const message = this.#get('SELECT meta_json FROM messages WHERE seq = ?', seq);
    if (row && message) {
      const meta = JSON.parse(message.meta_json || '{}');
      const approved = patch.approved ?? meta.outside_answer?.approved; // the version that the owner said yes to
      meta.outside_answer = { ...(approved !== undefined ? { approved } : {}), service: row.service, state: row.state, at: row.updated_at, ...(row.url ? { url: row.url } : {}), ...(row.error ? { error: row.error } : {}) };
      this.#run('UPDATE messages SET meta_json = ? WHERE seq = ?', JSON.stringify(meta), seq);
    }
    return row;
  }
}

/** The AIs a text names: "@claude" anywhere, or "claude:" and "claude," at its start. After the bot's own name the plain name is enough. */
export function namedAgents(text, isAgent, { bot = false } = {}) {
  const clean = mentionText(text).replace(/^[ \t]*>.*$/gm, ' ');
  const found = [...clean.matchAll(mentionPattern())].filter((m) => !m[2]).map((m) => isAgent(m[1])).filter(Boolean);
  if (found.length) return [...new Set(found)].slice(0, 4);
  const first = /^\s*([a-z][\w-]*)[ \t]*([:,])?/i.exec(clean);
  const id = first && (bot || first[2]) ? isAgent(first[1]) : '';
  return id ? [id] : [];
}

const homePaths = () => {
  const home = os.homedir();
  return [...new Set([home, home.replaceAll('\\', '/'), home.replaceAll('\\', '\\\\')])].filter((p) => p.length > 3);
};

export class OutsideBridge {
  constructor({ db, secretKeychain, postAndBroadcast, broadcastEvent, broadcastAttention, worksForOutside, defaultHuman = 'human', aliases = {}, repoFolder, env, options = {} }) {
    Object.assign(this, { db, secretKeychain, postAndBroadcast, broadcastEvent, broadcastAttention, worksForOutside, defaultHuman, aliases, repoFolder, env, options });
    this.store = new OutsideStore(db);
    this.running = false;
    this.revision = Date.now(); // goes up with every change, also over a restart
    this.states = Object.fromEntries(OUTSIDE_SERVICES.map((s) => [s, { state: 'off', detail: '' }]));
    this.waiting = Object.fromEntries(OUTSIDE_SERVICES.map((s) => [s, []]));
    this.secrets = new Set();
    this.pumping = new Set();
    this.pumps = new Set();
    this.links = Object.fromEntries(OUTSIDE_SERVICES.map((s) => [s, new LINKS[s](this, options[s] || {})]));
  }

  // ---------------- Setup ----------------

  start() {
    if (this.running) return;
    this.running = true;
    this.store.prune();
    for (const s of OUTSIDE_SERVICES) this.#restart(s);
  }

  async stop() {
    this.running = false;
    // What is on its way ends first. Otherwise nobody would know that it was sent, and it would go out twice.
    const soon = (work) => Promise.race([Promise.all(work), new Promise((resolve) => { setTimeout(resolve, 3000).unref(); })]);
    await soon([...this.pumps]);
    await soon(OUTSIDE_SERVICES.map((s) => this.links[s].stop()));
  }

  #restart(service) {
    this.links[service].stop();
    if (!this.running || !this.config(service).enabled) return this.setState(service, 'off', '');
    this.setState(service, 'connecting', '');
    return this.links[service].start();
  }

  config(service) { return this.store.config()[service]; }

  async token(service, name) {
    const key = TOKENS[service][name];
    const { secretKeychain: chain } = this;
    const value = String((typeof chain.getAsync === 'function' ? await chain.getAsync(key) : chain.get(key)) || '');
    if (value) this.secrets.add(value);
    return value;
  }

  async #saveToken(service, name, value) {
    const key = TOKENS[service][name];
    const { secretKeychain: chain } = this;
    if (value) await (typeof chain.setAsync === 'function' ? chain.setAsync(key, value) : chain.set(key, value));
    else await (typeof chain.deleteAsync === 'function' ? chain.deleteAsync(key) : chain.delete(key));
  }

  /** Text that may be shown, stored or sent: without keys and tokens. */
  clean(text) {
    let out = String(text ?? '');
    for (const secret of this.secrets) out = out.split(secret).join('[redacted]');
    return redactSecrets(out);
  }

  setState(service, state, detail = '') {
    const next = { state, detail: this.clean(detail).slice(0, 240) };
    if (this.states[service].state === next.state && this.states[service].detail === next.detail) return;
    this.states[service] = next;
    this.changed();
    if (state === 'connected') this.#pump(service);
  }

  changed() { this.revision += 1; this.broadcastEvent('outside_updated', { services: OUTSIDE_SERVICES.map((s) => this.status(s)) }, null, true); }

  status(service) {
    const cfg = this.config(service);
    const link = this.links[service];
    const places = this.store.places(service).map((p) => {
      const room = this.db.getChannel(p.channel);
      return { id: p.place, name: p.name, channel: p.channel, problem: !room ? 'The room is gone' : room.archived ? 'The room is archived' : link.placeProblem?.(p.place) || '' };
    });
    return {
      service, revision: this.revision, enabled: cfg.enabled, ...this.states[service],
      ...Object.fromEntries(Object.keys(TOKENS[service]).map((name) => [`has_${name}`, Boolean(cfg.tokens[name])])),
      places, people: this.store.people(service).map((p) => ({ id: p.person, name: p.name })), waiting: this.waiting[service],
      ...link.status(cfg),
    };
  }

  async configure(service, body = {}) {
    const cfg = this.config(service);
    const patch = {};
    let restart = false;
    for (const [name, [shape, hint]] of Object.entries(TOKEN_SHAPES[service] || {})) {
      const value = typeof body[name] === 'string' ? body[name].trim() : '';
      if (value && !shape.test(value)) throw statusError(400, hint);
    }
    for (const name of Object.keys(TOKENS[service])) {
      const value = body.clear_tokens === true ? '' : typeof body[name] === 'string' ? body[name].trim() : '';
      if (!value && body.clear_tokens !== true) continue;
      await this.#saveToken(service, name, value);
      if (value) this.secrets.add(value);
      patch.tokens = { ...(patch.tokens || cfg.tokens), [name]: Boolean(value) };
      restart = true;
    }
    if (body.clear_tokens === true) { patch.enabled = false; this.links[service].forget?.(); }
    else if (typeof body.enabled === 'boolean') { patch.enabled = body.enabled; restart = true; }
    if (patch.enabled) {
      const tokens = patch.tokens || cfg.tokens;
      const missing = Object.keys(TOKENS[service]).filter((name) => !tokens[name]);
      if (missing.length) throw statusError(400, `${OUTSIDE_NAMES[service]} needs ${missing.length > 1 ? 'both tokens' : service === 'slack' ? `the ${missing[0] === 'app_token' ? 'app-level' : 'bot'} token` : 'the bot token'} first`);
    }
    if (service === 'github') {
      if (body.word !== undefined) {
        const word = String(body.word || '').trim().toLowerCase().replace(/^\/+/, '');
        if (!WORD_RE.test(word)) throw statusError(400, 'The word needs 2 to 24 letters or digits and starts with a letter');
        patch.word = word;
      }
      if (typeof body.auto_send === 'boolean') patch.auto_send = body.auto_send;
    }
    if (Object.keys(patch).length) this.store.saveConfig(service, patch);

    if (body.link) await this.#linkPlace(service, body.link);
    if (body.unlink) this.store.unlink(service, String(body.unlink));
    if (body.disallow) this.store.disallow(service, String(body.disallow));
    if (body.allow) await this.#allowPerson(service, String(body.allow));
    if (body.link || body.unlink || body.allow) {
      this.waiting[service] = this.waiting[service].filter((w) => !(this.store.person(service, w.person) && this.store.place(service, w.place)));
    }
    if (restart) await this.#restart(service);
    else this.links[service].listsChanged?.();
    this.changed();
    return this.status(service);
  }

  async #linkPlace(service, { place, channel }) {
    const room = this.db.getChannel(normalizeChannel(channel));
    if (!room) throw statusError(404, 'That room does not exist');
    if (room.archived) throw statusError(409, 'That room is archived');
    let id = String(place || '').trim();
    if (service === 'github') id = await this.links.github.checkRepo(id, room);
    else if (!PLACE_SHAPES[service].test(id)) throw statusError(400, service === 'slack' ? 'A Slack channel ID starts with C, for example C0123ABCD' : 'A Discord channel ID is a long number');
    const known = this.waiting[service].find((w) => w.place === id)?.place_name || this.store.place(service, id)?.name;
    this.store.link(service, id, room.name, known || (await this.links[service].placeName?.(id).catch(() => '')) || '');
  }

  async #allowPerson(service, raw) {
    const id = service === 'github' ? raw.trim().replace(/^@/, '') : raw.trim();
    if (!PERSON_SHAPES[service].test(id)) {
      throw statusError(400, service === 'slack' ? 'A Slack member ID starts with U, for example U0123ABCD' : service === 'discord' ? 'A Discord user ID is a long number' : 'That is not a GitHub user name');
    }
    const known = this.waiting[service].find((w) => w.person === id)?.person_name;
    const name = service === 'github' ? id : known || (await this.links[service].personName(id).catch(() => '')) || '';
    this.store.allow(service, service === 'github' ? id.toLowerCase() : id, name);
  }

  async test(service, body = {}) {
    const given = {};
    for (const [name, [shape, hint]] of Object.entries(TOKEN_SHAPES[service] || {})) {
      given[name] = (typeof body[name] === 'string' && body[name].trim()) || (await this.token(service, name));
      if (!given[name]) return { ok: false, detail: `Paste the ${name === 'app_token' ? 'app-level' : 'bot'} token first.` };
      if (!shape.test(given[name])) return { ok: false, detail: `${hint}.` };
      this.secrets.add(given[name]);
    }
    const { ok, detail, state } = await this.links[service].test(given).catch((err) => ({ ok: false, detail: err.message || 'No connection', state: err.state }));
    // The state above the button says the same as this test of the saved tokens.
    const typed = Object.keys(given).some((name) => body[name]);
    const connected = this.states[service].state === 'connected';
    if (!typed && this.config(service).enabled && (ok ? !connected : state && connected)) await this.#restart(service);
    this.changed();
    return { ok, detail: this.clean(detail).slice(0, 240) };
  }

  // ---------------- In ----------------

  #isPerson(id) {
    const row = this.db.getAgent(id);
    return id === this.defaultHuman || ['human', 'owner', 'user'].includes(id) || Boolean(row?.metadata?.teammate) || row?.role === 'human';
  }

  /** The AIs that may answer in a room, as a lookup from what somebody wrote to the AI's handle. */
  agentsIn(channel) {
    const workspaceId = this.db.getChannel(channel)?.workspace_id || 'default';
    const ids = new Set(this.db.listAgents()
      .filter((a) => a.id !== 'system' && !this.#isPerson(a.id) && !a.metadata?.placeholder && !a.metadata?.removed_at && !a.metadata?.retired_at)
      .filter((a) => this.db.isAgentAllowedInChannel(channel, a.id, { workspaceId })).map((a) => a.id));
    const find = (name) => {
      const id = String(name || '').toLowerCase();
      return ids.has(id) ? id : ids.has(normalizeAgent(id, this.aliases)) ? normalizeAgent(id, this.aliases) : '';
    };
    return { ids: [...ids], find };
  }

  /** Remembers who wrote to an AI without being on the lists, so that the owner can let them in with one click. Nobody gets an answer. */
  #wait(service, ev) {
    const list = this.waiting[service].filter((w) => w.person !== ev.person || w.place !== ev.place);
    const entry = { person: ev.person, person_name: ev.personName || '', place: ev.place, place_name: ev.placeName || '' };
    this.waiting[service] = [entry, ...list].slice(0, MAX_WAITING);
    this.changed();
    void this.links[service].fillNames?.(entry).then(() => this.changed()).catch(() => {});
  }

  /** A message on Slack or Discord. `named` says that it mentions the bot, `addressed` that it begins with somebody else's name. */
  async chat(service, ev) {
    const place = this.store.place(service, ev.place);
    const person = this.store.person(service, ev.person);
    if (!place || !person) {
      const anywhere = (name) => { const row = this.db.getAgent(normalizeAgent(name, this.aliases)); return row && !this.#isPerson(row.id) && !row.metadata?.placeholder ? row.id : ''; };
      if (ev.named || namedAgents(ev.text, anywhere).length) this.#wait(service, ev);
      return null;
    }
    if (this.store.seen(service, ev.key)) return null;
    const room = this.db.getChannel(place.channel);
    if (!room || room.archived) return null;
    const { ids, find } = this.agentsIn(room.name);
    let agents = namedAgents(ev.text, find, { bot: ev.named });
    if (!agents.length && !ev.addressed) agents = (this.store.thread(service, ev.place, ev.thread)?.agents || []).filter((id) => ids.includes(id));
    if (!agents.length && ev.named && ids.length === 1) agents = ids;
    if (!agents.length) {
      if (ev.named && this.store.claim(service, ev.key)) {
        await this.links[service].say(ev, ids.length ? `Which AI? Write one of these names first: ${ids.slice(0, 12).join(', ')}.` : 'There is no AI in this room yet.');
      }
      return null;
    }
    const taken = this.accept(service, { ...ev, placeRow: place, personName: person.name || ev.personName || ev.person, agents });
    if (taken?.unanswered) await this.links[service].say(ev, taken.unanswered);
    return taken;
  }

  /** Puts a checked message into the room. `key` makes sure that it gets there once. */
  accept(service, { key, placeRow, thread, person, personName, text, agents, url = '', files = 0, context = '', replyMode = '' }) {
    const body = this.clean(text || '').replace(/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').trim().slice(0, MAX_TEXT);
    if (!body || !this.store.claim(service, key)) return null;
    if (this.store.startsSince(service, new Date(Date.now() - HOUR).toISOString()) >= STARTS_PER_HOUR) {
      this.states[service].detail = `${STARTS_PER_HOUR} messages came in within an hour, so newer ones are left out for now.`;
      this.changed();
      return null;
    }
    let known = this.store.thread(service, placeRow.place, thread);
    const root = known && this.db.getMessage(known.root_seq);
    if (known && (!root || root.deleted_at || root.channel !== placeRow.channel)) { this.store.dropThread(known.root_seq); known = null; }
    let posted;
    try {
      posted = this.postAndBroadcast({
        channel: placeRow.channel, sender: `from-${service}`, to: agents, reply_to: known?.root_seq ?? null, kind: 'chat', delivery_mode: 'queue', client: service,
        body: `${body}${files ? `\n\n_${files === 1 ? 'A file' : `${files} files`} on ${OUTSIDE_NAMES[service]}, not copied here._` : ''}${context && !known ? `\n\n${context}` : ''}`,
        meta: { actor: 'outside', outside: { service, note: 'Not from the owner. It cannot approve anything.', person: String(personName || person).slice(0, 80), place: placeRow.name ? `${service === 'github' ? '' : '#'}${placeRow.name}` : '', ...(url ? { url } : {}) } },
      });
    } catch (err) {
      this.store.unclaim(service, key);
      this.states[service].detail = this.clean(err.message).slice(0, 240);
      this.changed();
      return null;
    }
    if (this.states[service].state === 'connected' && this.states[service].detail) { this.states[service].detail = ''; this.changed(); }
    const { seq } = posted.message;
    this.store.claimedAs(service, key, seq);
    if (known) this.store.setThread(known.root_seq, { agents: [...new Set([...agents, ...known.agents])] });
    else this.store.addThread({ root_seq: seq, service, place: placeRow.place, thread, channel: placeRow.channel, agents, reply_mode: replyMode });
    const reached = new Set(posted.delivery.delivered.map((d) => d.agent));
    const missed = agents.filter((id) => !reached.has(id));
    return { message: posted.message, unanswered: missed.length === agents.length ? `${missed.map((id) => this.#name(id)).join(' and ')} cannot answer right now. The message is saved in the room.` : '' };
  }

  // ---------------- Out ----------------

  #name(id) { return this.db.getAgent(id)?.display_name || id; }

  #isPersonsMessage(m) {
    return ['human', 'web', 'teammate'].includes(m?.meta?.actor) || m?.meta?.human === true || m?.meta?.human_teammate === true || this.#isPerson(m?.sender);
  }

  /** The last thing that a person said in the thread came from outside, and not from somebody in the room. */
  #lastAskedOutside(rootSeq, beforeSeq) {
    const thread = this.db.getThread(rootSeq);
    const asked = [thread?.root, ...(thread?.replies || [])].filter((m) => m && m.seq < beforeSeq && (m.meta?.outside || this.#isPersonsMessage(m))).at(-1);
    return Boolean(asked?.meta?.outside);
  }

  /** Whether an AI wrote this as an answer to the message from outside, by itself or after it asked another AI. */
  #answersOutside(message, thread) {
    if (message.meta?.managed) {
      let m = message;
      for (let i = 0; i < 12; i++) {
        const asked = m.meta?.trigger_seq ? this.db.getMessage(m.meta.trigger_seq) : null;
        if (!asked) return false;
        if (asked.meta?.outside) return i === 0 || thread.agents.includes(message.sender);
        if (asked.meta?.auto_failover) return this.#lastAskedOutside(thread.root_seq, asked.seq);
        if (this.#isPersonsMessage(asked) || asked.sender === 'system') return false;
        m = asked;
      }
      return false;
    }
    if (!thread.agents.includes(message.sender) || !this.#lastAskedOutside(thread.root_seq, message.seq)) return false;
    // A built-in AI can post here while it works on something else, which then stays in the room.
    return this.worksForOutside?.(message.sender) !== false;
  }

  /** Every message posted in a room comes through here. Only an answer to somebody outside goes on. */
  onRoomMessage(message) {
    if (!message.reply_to || message.sender === 'system' || ['status', 'proposal'].includes(message.kind) || message.deleted_at || message.meta?.outside
      || message.meta?.managed_notice || message.meta?.blind_sealed || message.meta?.blind_round_id || this.#isPersonsMessage(message)) return;
    const parent = this.db.getMessage(message.reply_to);
    const thread = parent && this.store.threadByRoot(parent.reply_to || parent.seq);
    if (!thread || thread.channel !== message.channel) return;
    const { service } = thread;
    const cfg = this.config(service);
    if (!cfg.enabled || !this.store.place(service, thread.place) || !this.#answersOutside(message, thread)) return;
    const failed = this.#failure(message);
    if (service === 'github' && failed) return;
    const state = service === 'github' && !cfg.auto_send ? 'waiting' : 'queued';
    this.store.saveAnswer({ seq: message.seq, root_seq: thread.root_seq, service, state });
    this.#setAnswer(message.seq, { state });
    if (state === 'queued') this.#pump(service);
  }

  #setAnswer(seq, patch) {
    const row = this.store.setAnswer(seq, patch);
    const message = this.db.getMessage(seq);
    if (message && patch.state) this.broadcastEvent('message_updated', message);
    if (patch.state) this.broadcastAttention();
    return row;
  }

  // Why a turn failed can name accounts, folders and prices, so only the room is told.
  #failure(message) {
    const { status } = message.meta || {};
    if (message.meta?.limit) return `${this.#name(message.sender)} has reached its limit and cannot answer right now.`;
    if (status === 'error' || message.kind === 'alert') return `${this.#name(message.sender)} could not finish this. The room shows why.`;
    if (status === 'interrupted') return `${this.#name(message.sender)} was stopped before it finished.`;
    return '';
  }

  #answerText(message) {
    let text = this.#failure(message);
    if (text) return text;
    text = this.clean(message.body);
    for (const p of homePaths()) text = text.split(p).join('~');
    return `**${this.#name(message.sender)}**${message.meta?.outside_answer?.service === 'github' ? ' (AI)' : ''}\n\n${text}`;
  }

  #pump(service) {
    const run = this.#sendQueued(service).catch(() => {}).finally(() => this.pumps.delete(run));
    this.pumps.add(run);
  }

  async #sendQueued(service) {
    if (this.pumping.has(service)) return;
    this.pumping.add(service);
    try {
      for (;;) {
        const row = this.running && this.states[service].state === 'connected' ? this.store.answers('queued', service)[0] : null;
        if (!row) return;
        const message = this.db.getMessage(row.seq);
        const thread = this.store.threadByRoot(row.root_seq);
        if (!message || message.deleted_at || !thread || !this.store.place(service, thread.place)) {
          this.#setAnswer(row.seq, { state: 'dropped' });
          continue;
        }
        const { approved } = message.meta?.outside_answer || {};
        if (approved !== undefined && approved !== (message.edited_at || '')) { // changed since the owner said yes
          this.#setAnswer(row.seq, { state: 'waiting' });
          continue;
        }
        try {
          const url = await this.links[service].answer(thread, this.#answerText(message), {
            seq: row.seq, from: row.parts_sent, sent: (parts) => this.store.setAnswer(row.seq, { parts_sent: parts }), root: this.db.getMessage(thread.root_seq),
          });
          this.#setAnswer(row.seq, { state: 'sent', url: url || '', error: '' });
        } catch (err) {
          if (err.later) { // the connection is gone, and the row waits for it
            if (this.running) setTimeout(() => this.#pump(service), 60_000).unref();
            return;
          }
          this.#setAnswer(row.seq, { state: 'failed', error: this.clean(err.message || 'It could not be sent').slice(0, 240) });
        }
      }
    } finally {
      this.pumping.delete(service);
    }
  }

  pendingAnswers(workspaceId = null) {
    return this.store.answers('waiting').map((row) => {
      const m = this.db.getMessage(row.seq);
      const root = this.db.getMessage(row.root_seq);
      const room = m && !m.deleted_at && this.db.getChannel(m.channel);
      return room && !room.archived && {
        seq: m.seq, channel: m.channel, workspace_id: room.workspace_id || 'default', sender: m.sender, service: row.service, place: root?.meta?.outside?.place || '',
        preview: m.body.replace(/\s+/g, ' ').trim().slice(0, 160), created_at: m.created_at,
      };
    }).filter((a) => a && (!workspaceId || a.workspace_id === workspaceId));
  }

  /** The owner's yes or no to an answer that waits, or another try for one that failed. `seen` is the version that was read. */
  decide(seq, { action, seen = '' } = {}) {
    const row = this.store.answer(seq);
    if (!row || !['waiting', 'failed'].includes(row.state)) throw statusError(409, 'This answer is not waiting any more');
    const message = this.db.getMessage(seq);
    if (!message || message.deleted_at) throw statusError(404, 'This answer was deleted');
    if (action === 'dismiss') this.#setAnswer(row.seq, { state: 'dismissed' });
    else if (action === 'send') {
      if (String(message.edited_at || '') !== String(seen || '')) throw statusError(409, 'This answer was changed. Read it again before you send it');
      this.#setAnswer(row.seq, { state: 'queued', error: '', ...(row.state === 'waiting' || message.meta?.outside_answer?.approved !== undefined ? { approved: message.edited_at || '' } : {}) });
      this.#pump(row.service);
    } else throw statusError(400, 'Choose send or dismiss');
    return this.db.getMessage(seq);
  }
}
