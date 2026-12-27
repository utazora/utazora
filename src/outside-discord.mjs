// Discord over its Gateway: the bot opens the connection, so the computer needs no public address.
//
// Read in December 2026, and relied on here:
//   https://docs.discord.com/developers/events/gateway             hello, heartbeat, identify, resume, reconnect, intents, 1000 identifies a day
//   https://docs.discord.com/developers/topics/opcodes-and-status-codes  which close codes end it for good
//   https://docs.discord.com/developers/resources/message          2000 characters, allowed_mentions, message_reference, nonce
//   https://docs.discord.com/developers/resources/channel          a thread from a message has the id of that message
//   https://docs.discord.com/developers/topics/threads             a message wakes an archived thread, SEND_MESSAGES_IN_THREADS
//   https://docs.discord.com/developers/resources/application      flags that say whether the Message Content Intent is on
//   https://docs.discord.com/developers/topics/rate-limits         429 with retry_after
//   https://docs.discord.com/developers/topics/oauth2              the invite link

import crypto from 'node:crypto';
import { apiBase, backoff, linkError, openSocket, pause, request, socketUrl, splitText } from './outside-net.mjs';

const API = 'https://discord.com/api/v10';
const PART = 1900;
const INTENTS = (1 << 0) | (1 << 9) | (1 << 15); // servers, their messages, and what the messages say
const CONTENT_FLAGS = (1 << 18) | (1 << 19);
// See channels, write, read history, start threads, write in threads.
const PERMISSIONS = ((1n << 10n) | (1n << 11n) | (1n << 16n) | (1n << 35n) | (1n << 38n)).toString();
const THREADS = new Set([10, 11, 12]);
const NO_CONTENT = 'Discord hides what people write from this bot. Switch on Message Content Intent on its Bot page.';
const ENDS = {
  4004: ['wrong_token', 'Discord does not accept the bot token.'],
  4014: ['missing_permission', NO_CONTENT],
  4010: ['failed', 'Discord refused the connection.'],
  4011: ['failed', 'This bot is on too many servers for one connection.'],
  4012: ['failed', 'Discord no longer supports this kind of connection.'],
  4013: ['failed', 'Discord refused the connection.'],
};

export class DiscordLink {
  constructor(host, { apiBaseUrl, backoffMs = 1000, identifyGapMs = 5000 } = {}) {
    Object.assign(this, { host, api: apiBase(apiBaseUrl, API), base: backoffMs, identifyGapMs });
    this.channels = new Map();
    this.problems = new Map();
    this.me = null;
    this.session = null;
    this.lastIdentify = 0;
    this.work = Promise.resolve();
  }

  status(cfg) {
    const app = this.me?.app || cfg.app || '';
    return { team: this.me?.name || '', invite_url: app ? `https://discord.com/oauth2/authorize?client_id=${app}&scope=bot&permissions=${PERMISSIONS}` : '' };
  }

  placeProblem(place) { return this.problems.get(place) || ''; }
  forget() { this.me = this.session = null; this.channels.clear(); this.problems.clear(); this.host.store.saveConfig('discord', { app: '' }); }

  // ---------------- Connection ----------------

  start() {
    this.session = null;
    this.stopper = new AbortController();
    void this.#keep(this.stopper.signal);
  }

  async stop() {
    this.stopper?.abort();
    this.socket?.drop();
    this.socket = null;
  }

  async #keep(signal) {
    let attempt = 0;
    while (!signal.aborted) {
      let since = 0;
      try {
        const token = await this.host.token('discord', 'bot_token');
        if (!this.session) await this.#who(token);
        const code = await this.#listen(signal, token, () => { since = Date.now(); this.host.setState('discord', 'connected'); });
        if (signal.aborted) return;
        if (ENDS[code]) throw linkError(...ENDS[code]);
        if (code === 4007 || code === 4009) this.session = null;
        if (code === 'again' && since) { attempt = 0; continue; } // asked to come back, and it goes on where it was
      } catch (err) {
        if (signal.aborted) return;
        if (err.state) return this.host.setState('discord', err.state, err.message);
      }
      if (since && Date.now() - since > 60 * this.base) attempt = 0;
      this.host.setState('discord', 'retrying', 'No connection. Trying again.');
      await pause(backoff(attempt++, this.base), signal).catch(() => {});
    }
  }

  async #listen(signal, token, connected) {
    let address = this.session?.url;
    if (!address) {
      const wait = this.lastIdentify + this.identifyGapMs - Date.now();
      if (wait > 0) await pause(wait, signal);
      const gateway = await this.#call('GET', '/gateway/bot', { token });
      const limit = gateway.session_start_limit;
      if (limit && limit.remaining <= 0) await pause(Math.min(24 * 3600_000, Number(limit.reset_after) || 60_000), signal);
      address = gateway.url;
    }
    const url = socketUrl(address, this.api, ['discord.gg']);
    url.search = '?v=10&encoding=json';
    return new Promise((resolve) => {
      let beat;
      let heard = true;
      const end = (code) => { clearTimeout(beat); resolve(code); };
      let why = 0;
      const again = () => { why = 'again'; socket.close(4000); }; // 1000 would end the session, and with it what was missed
      const socket = openSocket(url, {
        onClose: (code) => end(why || code),
        onMessage: ({ op, d, s, t }) => {
          if (signal.aborted) return;
          if (Number.isInteger(s) && this.session) this.session.seq = s;
          if (op === 10) {
            const every = Number(d?.heartbeat_interval) || 41_250;
            const send = () => {
              if (!heard) return again();
              heard = false;
              socket.send({ op: 1, d: this.session?.seq ?? null });
              beat = setTimeout(send, every);
            };
            beat = setTimeout(send, every * Math.random());
            if (this.session) socket.send({ op: 6, d: { token, session_id: this.session.id, seq: this.session.seq } });
            else {
              this.lastIdentify = Date.now();
              socket.send({ op: 2, d: { token, intents: INTENTS, properties: { os: process.platform, browser: 'room', device: 'room' } } });
            }
          } else if (op === 11) heard = true;
          else if (op === 1) socket.send({ op: 1, d: this.session?.seq ?? null });
          else if (op === 7) again();
          else if (op === 9) {
            if (d !== true) this.session = null;
            again();
          } else if (op === 0) this.#event(t, d, s, connected);
        },
      });
      this.socket = socket;
      signal.addEventListener('abort', () => { socket.drop(); end('stopped'); }, { once: true });
    });
  }

  // ---------------- Requests ----------------

  async #call(method, path, { token, body, signal = this.stopper?.signal, once = false } = {}) {
    const key = token || (await this.host.token('discord', 'bot_token'));
    if (!key) throw linkError('wrong_token', 'There is no Discord token.');
    const { status, json } = await request(`${this.api}${path}`, {
      method, signal, once, base: this.base, body: body ? JSON.stringify(body) : undefined,
      // Discord turns away clients that do not name themselves in this form.
      headers: { authorization: `Bot ${key}`, 'user-agent': 'DiscordBot (http://localhost, 1)', ...(body ? { 'content-type': 'application/json' } : {}) },
    });
    if (status >= 200 && status < 300) return json || {};
    if (status === 401) throw linkError('wrong_token', 'Discord does not accept the bot token.');
    throw Object.assign(new Error(`Discord answered ${status}`), { status, code: Number(json?.code) || 0 });
  }

  async #who(token, opts = {}) {
    const user = await this.#call('GET', '/users/@me', { token, ...opts });
    const app = await this.#call('GET', '/applications/@me', { token, ...opts });
    this.me = { id: String(user.id), name: user.global_name || user.username || '', app: /^\d+$/.test(app.id) ? String(app.id) : '' };
    if (this.me.app && this.host.config('discord').app !== this.me.app) this.host.store.saveConfig('discord', { app: this.me.app });
    if (!(Number(app.flags) & CONTENT_FLAGS)) throw linkError('missing_permission', NO_CONTENT);
    return this.me;
  }

  async test({ bot_token }) {
    const opts = { once: true, signal: null };
    const me = await this.#who(bot_token, opts);
    const servers = await this.#call('GET', '/users/@me/guilds', { token: bot_token, ...opts });
    if (Array.isArray(servers) && !servers.length) return { ok: false, detail: `The token of ${me.name} works. Now invite the bot to your server.` };
    for (const { place, name } of this.host.store.places('discord')) {
      const problem = await this.#call('GET', `/channels/${place}`, { token: bot_token, ...opts }).then(() => '', (err) => (err.state ? '' : 'The bot cannot see this channel'));
      this.#setProblem(place, problem);
      if (problem) return { ok: false, detail: `${name ? `#${name}` : place}: ${problem}.` };
    }
    return { ok: true, detail: `Connected as ${me.name}.` };
  }

  #setProblem(place, problem) {
    if ((this.problems.get(place) || '') === problem) return;
    if (problem) this.problems.set(place, problem); else this.problems.delete(place);
    this.host.changed();
  }

  /** The channel, and for a thread the channel it belongs to. */
  async #channel(id) {
    if (!this.channels.has(id)) {
      const c = await this.#call('GET', `/channels/${id}`, { once: true, signal: null });
      if (this.channels.size > 500) this.channels.clear();
      this.channels.set(id, { name: String(c.name || ''), parent: THREADS.has(c.type) ? String(c.parent_id || '') : '' });
    }
    return this.channels.get(id);
  }

  async placeName(id) { return (await this.#channel(id)).name; }
  async personName(id) {
    const user = await this.#call('GET', `/users/${id}`, { once: true, signal: null });
    return user.global_name || user.username || '';
  }

  async fillNames(entry) { entry.place_name ||= await this.placeName(entry.place).catch(() => ''); }

  // ---------------- In ----------------

  #event(type, d, seq, connected) {
    if (type === 'READY') {
      this.session = { id: d.session_id, url: d.resume_gateway_url, seq };
      connected();
    } else if (type === 'RESUMED') connected();
    else if (type === 'MESSAGE_CREATE') {
      // Bots, this one included, webhooks, and Discord's own notes such as "started a thread".
      if (!d?.id || !d.guild_id || !d.author?.id || d.author.bot || d.author.system || d.webhook_id || ![0, 19].includes(d.type) || d.author.id === this.me?.id) return;
      this.work = this.work.then(() => this.#take(d)).catch(() => {});
    }
  }

  async #take(d) {
    const { store } = this.host;
    const me = this.me?.id;
    const raw = String(d.content || '');
    const named = raw.includes(`<@${me}>`) || raw.includes(`<@!${me}>`);
    const listed = Boolean(store.person('discord', d.author.id));
    if (!listed && !named) return;
    let place = d.channel_id;
    let thread = d.id;
    if (!store.place('discord', place)) {
      const { parent } = await this.#channel(place).catch(() => ({}));
      if (parent) { thread = place; place = parent; }
    }
    const replyMode = thread === d.id ? '' : 'thread';
    // Where the bot may not start threads it answers with a reply, and a reply to that goes on with the same conversation.
    const said = d.message_reference?.message_id && store.seen('discord', `said:${d.message_reference.message_id}`);
    if (said && thread === d.id) thread = store.threadByRoot(said.seq)?.thread || thread;
    const people = new Map((d.mentions || []).map((u) => [u.id, u.global_name || u.username || u.id]));
    const text = raw.replace(new RegExp(`<@!?${me}>`, 'g'), ' ').replace(/<@!?(\d+)>/g, (_, id) => `@${people.get(id) || id}`)
      .replace(/<#(\d+)>/g, (_, id) => `#${this.channels.get(id)?.name || id}`).replace(/<@&\d+>/g, '@role').replace(/<a?(:\w+:)\d+>/g, '$1').trim();
    const first = /^\s*<@!?(\d+)>/.exec(raw)?.[1];
    await this.host.chat('discord', {
      key: d.id, place, thread, person: d.author.id, personName: d.author.global_name || d.author.username || '', placeName: this.channels.get(place)?.name || '',
      text: text || (d.attachments?.length ? 'Look at this.' : ''), files: d.attachments?.length || 0, named, addressed: Boolean(first && first !== me), replyMode,
      url: `https://discord.com/channels/${d.guild_id}/${d.channel_id}/${d.id}`,
    });
  }

  // ---------------- Out ----------------

  async #post(channel, text, { reference, nonce } = {}) {
    const res = await this.#call('POST', `/channels/${channel}/messages`, {
      body: {
        content: text, allowed_mentions: { parse: [] }, flags: 4,
        ...(nonce ? { nonce, enforce_nonce: true } : {}),
        ...(reference ? { message_reference: { message_id: reference, fail_if_not_exists: false } } : {}),
      },
    });
    return String(res.id || '');
  }

  /** Where the answers of this conversation go: a thread under the message, or replies to it where the bot may not start one. */
  async #target(thread, title) {
    if (thread.reply_mode || !title) return thread.reply_mode;
    if (this.channels.get(thread.thread)?.parent) return 'thread';
    try {
      const made = await this.#call('POST', `/channels/${thread.place}/messages/${thread.thread}/threads`, { body: { name: title, auto_archive_duration: 1440 } });
      this.channels.set(thread.thread, { name: String(made.name || title), parent: thread.place });
      return 'thread';
    } catch (err) {
      if (err.code === 160004) return 'thread'; // somebody already started it
      if (err.state || err.later) throw err;
      return 'reply';
    }
  }

  async answer(thread, text, { seq, from = 0, sent, root }) {
    const title = String(root?.body || '').replace(/[\s\0-\x1f]+/g, ' ').replace(/[*_`#>~]/g, '').trim().slice(0, 80) || 'Answer';
    const mode = await this.#target(thread, title);
    if (mode !== thread.reply_mode) this.host.store.setThread(thread.root_seq, { reply_mode: mode });
    const channel = mode === 'thread' ? thread.thread : thread.place;
    const guild = /\/channels\/(\d+)\//.exec(root?.meta?.outside?.url || '')?.[1];
    const parts = splitText(text, PART, 10);
    let id = '';
    try {
      for (let i = from; i < parts.length; i++) {
        const nonce = crypto.createHash('sha256').update(`${seq}:${i}:${parts[i]}`).digest('hex').slice(0, 24);
        id = await this.#post(channel, parts[i], { nonce, reference: mode === 'reply' ? thread.thread : '' });
        if (id) this.host.store.claim('discord', `said:${id}`, thread.root_seq);
        sent(i + 1);
      }
    } catch (err) {
      if (err.state) this.host.setState('discord', err.state, err.message);
      const problem = [50001, 50013].includes(err.code) ? 'The bot may not write in this channel' : err.code === 10003 ? 'This channel is gone' : '';
      if (problem) { this.#setProblem(thread.place, problem); throw new Error(problem); }
      throw err;
    }
    this.#setProblem(thread.place, '');
    return guild && id ? `https://discord.com/channels/${guild}/${channel}/${id}` : '';
  }

  async say(ev, text) {
    const inThread = ev.replyMode === 'thread';
    await this.#post(inThread ? ev.thread : ev.place, text, { reference: inThread ? '' : ev.key }).catch(() => {});
  }
}
