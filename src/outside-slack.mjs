// Slack over Socket Mode: the app opens the connection, so the computer needs no public address.
//
// Read in December 2026, and relied on here:
//   https://docs.slack.dev/apis/events-api/using-socket-mode      apps.connections.open, hello, envelope_id, disconnect, up to 10 connections
//   https://docs.slack.dev/reference/methods/apps.connections.open  app-level token with connections:write
//   https://docs.slack.dev/apis/events-api/                       an event has to be acknowledged within 3 seconds, or it comes again
//   https://docs.slack.dev/reference/events/message               message.channels, message.groups, subtypes
//   https://docs.slack.dev/reference/methods/chat.postMessage     chat:write, thread_ts, markdown_text up to 12,000 characters
//   https://docs.slack.dev/apis/web-api/rate-limits               one message a second in a channel, 429 with Retry-After
//   https://docs.slack.dev/authentication/installing-with-oauth   x-oauth-scopes names what a token may do
//   https://docs.slack.dev/app-manifests/configuring-apps-with-app-manifests  a link that opens a filled-in new app

import { apiBase, backoff, linkError, openSocket, pause, request, socketUrl, splitText } from './outside-net.mjs';

const API = 'https://slack.com/api';
const PART = 11_000;
const REFRESH_MS = 10 * 60_000; // a connection that died without a word is replaced at the latest then
const NEEDS = ['channels:history', 'groups:history', 'chat:write'];
const NAMES = ['channels:read', 'groups:read', 'users:read'];
const BAD_TOKEN = new Set(['invalid_auth', 'not_authed', 'account_inactive', 'token_revoked', 'token_expired', 'not_allowed_token_type']);
const TAKEN = new Set([undefined, 'file_share', 'thread_broadcast']);

const MANIFEST = {
  display_information: { name: 'Utazora' },
  features: { bot_user: { display_name: 'Utazora', always_online: false } },
  oauth_config: { scopes: { bot: [...NEEDS, ...NAMES] } },
  settings: { event_subscriptions: { bot_events: ['message.channels', 'message.groups'] }, interactivity: { is_enabled: false }, org_deploy_enabled: false, socket_mode_enabled: true, token_rotation_enabled: false },
};
export const SLACK_SETUP_URL = `https://api.slack.com/apps?new_app=1&manifest_json=${encodeURIComponent(JSON.stringify(MANIFEST))}`;

const PROBLEMS = {
  not_in_channel: 'The bot is not in this channel. Type /invite @Utazora there',
  channel_not_found: 'The bot cannot see this channel. Type /invite @Utazora there',
  is_archived: 'This channel is archived in Slack',
  restricted_action: 'Slack lets only some people write in this channel',
};

/** Slack's own notation as plain text. */
function plain(text, names) {
  return String(text || '')
    .replace(/<@([UW][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, label) => `@${label || names.get(id) || id}`)
    .replace(/<#([CG][A-Z0-9]+)(?:\|([^>]*))?>/g, (_, id, label) => `#${label || names.get(id) || id}`)
    .replace(/<!(?:subteam\^\w+\|@?)?([^>|]+)(?:\|[^>]*)?>/g, '@$1')
    .replace(/<([a-z][a-z0-9+.-]*:[^>|]+)(?:\|([^>]*))?>/gi, (_, url, label) => (label && label !== url && !url.endsWith(label) ? `${label} (${url})` : url))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

export class SlackLink {
  constructor(host, { apiBaseUrl, backoffMs = 1000, refreshMs = REFRESH_MS, gapMs = 1100 } = {}) {
    Object.assign(this, { host, api: apiBase(apiBaseUrl, API), base: backoffMs, refreshMs, gapMs });
    this.names = new Map();
    this.problems = new Map();
    this.team = null;
    this.work = Promise.resolve();
    this.lastSent = 0;
  }

  status() { return { team: this.team?.name || '', setup_url: SLACK_SETUP_URL }; }
  placeProblem(place) { return this.problems.get(place) || ''; }
  forget() { this.team = null; this.names.clear(); this.problems.clear(); }

  // ---------------- Connection ----------------

  start() {
    this.stopper = new AbortController();
    void this.#keep(this.stopper.signal);
  }

  async stop() {
    this.stopper?.abort();
    this.socket?.drop();
    this.old?.drop();
    this.socket = this.old = null;
  }

  async #keep(signal) {
    let attempt = 0;
    while (!signal.aborted) {
      let since = 0;
      try {
        await this.#identify(await this.host.token('slack', 'bot_token'), { signal });
        const why = await this.#listen(signal, () => { since = Date.now(); this.host.setState('slack', 'connected'); });
        if (why === 'refresh') { attempt = 0; continue; }
        if (why === 'disabled') throw linkError('missing_permission', 'Socket Mode is switched off in the Slack app.');
      } catch (err) {
        if (signal.aborted) return;
        if (err.state) return this.host.setState('slack', err.state, err.message);
      }
      if (signal.aborted) return;
      if (since && Date.now() - since > 60 * this.base) attempt = 0;
      this.host.setState('slack', 'retrying', 'No connection. Trying again.');
      await pause(backoff(attempt++, this.base), signal).catch(() => {});
    }
  }

  /** Opens one connection and lives with it until it ends. The one before stays open until this one has said hello. */
  async #listen(signal, connected) {
    const res = await this.#call('apps.connections.open', { token: await this.host.token('slack', 'app_token'), signal });
    const url = socketUrl(res.url, this.api, ['slack.com']);
    return new Promise((resolve) => {
      let timer;
      let tick;
      let settled = false;
      const end = (why) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(tick);
        resolve(why);
      };
      const refresh = () => { this.old = socket; end('refresh'); };
      const socket = openSocket(url, {
        onClose: () => end('closed'),
        onMessage: (msg) => {
          if (signal.aborted) return;
          if (msg.envelope_id) socket.send({ envelope_id: msg.envelope_id });
          if (msg.type === 'hello') {
            clearTimeout(timer);
            this.old?.drop();
            this.old = null;
            this.socket = socket;
            timer = setTimeout(refresh, this.refreshMs);
            let last = Date.now();
            // After sleep the socket looks open and is dead.
            tick = setInterval(() => { const late = Date.now() - last > 60_000; last = Date.now(); if (late) socket.close(); }, 15_000);
            tick.unref?.();
            connected();
          } else if (msg.type === 'disconnect') {
            if (msg.reason === 'link_disabled') { end('disabled'); socket.drop(); } else refresh();
          } else if (msg.type === 'events_api') this.#event(msg.payload);
        },
      });
      timer = setTimeout(() => socket.close(), 15_000);
      signal.addEventListener('abort', () => { socket.drop(); end('stopped'); }, { once: true });
    });
  }

  // ---------------- Requests ----------------

  async #call(method, { token, body = {}, signal = this.stopper?.signal, once = false, tries } = {}) {
    if (!token) throw linkError('wrong_token', 'There is no Slack token.');
    const app = method === 'apps.connections.open';
    const { status, headers, json } = await request(`${this.api}/${method}`, {
      method: 'POST', signal, once, tries, base: this.base,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(body).toString(),
    });
    if (json?.ok) return { ...json, scopes: headers.get('x-oauth-scopes') };
    const code = String(json?.error || `HTTP ${status}`).replace(/[^\w: -]/g, '').slice(0, 60);
    if (BAD_TOKEN.has(code)) throw linkError('wrong_token', `Slack does not accept the ${app ? 'app-level' : 'bot'} token.`);
    if (code === 'missing_scope') throw linkError('missing_permission', `The ${app ? 'app-level token' : 'Slack app'} lacks the permission ${app ? 'connections:write' : String(json.needed || '').replace(/[^\w:, ]/g, '').slice(0, 80) || 'it needs'}.`);
    throw Object.assign(new Error(`Slack answered ${code}`), { code });
  }

  async #identify(token, opts = {}) {
    const res = await this.#call('auth.test', { token, ...opts });
    this.team = { id: res.team_id, name: res.team || '', url: /^https:\/\/[\w.-]+\.slack\.com\/$/.test(res.url || '') ? res.url : '', bot: res.user_id, bot_id: res.bot_id };
    const has = res.scopes ? res.scopes.split(/[,\s]+/) : null;
    const missing = has ? NEEDS.filter((s) => !has.includes(s)) : [];
    if (missing.length) throw linkError('missing_permission', `The Slack app lacks the permission ${missing.join(', ')}. Add it under OAuth & Permissions and install the app again.`);
    return this.team;
  }

  async test({ bot_token, app_token }) {
    const opts = { once: true, signal: null };
    const team = await this.#identify(bot_token, opts);
    await this.#call('apps.connections.open', { token: app_token, ...opts });
    for (const { place, name } of this.host.store.places('slack')) {
      const problem = await this.#call('conversations.info', { token: bot_token, body: { channel: place }, ...opts })
        .then((r) => (r.channel?.is_member === false ? PROBLEMS.not_in_channel : r.channel?.is_archived ? PROBLEMS.is_archived : ''), (err) => PROBLEMS[err.code] || '');
      this.#setProblem(place, problem);
      if (problem) return { ok: false, detail: `${name ? `#${name}` : place}: ${problem}.` };
    }
    return { ok: true, detail: `Connected to ${team.name || 'Slack'}.` };
  }

  #setProblem(place, problem) {
    if ((this.problems.get(place) || '') === problem) return;
    if (problem) this.problems.set(place, problem); else this.problems.delete(place);
    this.host.changed();
  }

  async placeName(id) {
    const { channel } = await this.#call('conversations.info', { token: await this.host.token('slack', 'bot_token'), body: { channel: id }, once: true, signal: null });
    this.names.set(id, channel?.name || '');
    return channel?.name || '';
  }

  async personName(id) {
    const { user } = await this.#call('users.info', { token: await this.host.token('slack', 'bot_token'), body: { user: id }, once: true, signal: null });
    const name = user?.profile?.display_name || user?.real_name || user?.name || '';
    this.names.set(id, name);
    return name;
  }

  async fillNames(entry) {
    entry.person_name ||= await this.personName(entry.person).catch(() => '');
    entry.place_name ||= await this.placeName(entry.place).catch(() => '');
  }

  // ---------------- In ----------------

  #event(payload) {
    const ev = payload?.event;
    // Bots, this one included, and everything that is not a new message: edits, deletions, people who join.
    if (ev?.type !== 'message' || !TAKEN.has(ev.subtype) || ev.hidden || ev.edited || ev.bot_id || ev.bot_profile || ev.app_id) return;
    if (!ev.user || !ev.channel || !ev.ts || ev.user === this.team?.bot || !['channel', 'group'].includes(ev.channel_type || 'channel')) return;
    this.work = this.work.then(() => this.#take(ev)).catch(() => {});
  }

  async #take(ev) {
    const { bot } = this.team || {};
    const raw = String(ev.text || '');
    const text = bot ? raw.replace(new RegExp(`<@${bot}(?:\\|[^>]*)?>`, 'g'), ' ').trim() : raw;
    const first = /^\s*<@([UW][A-Z0-9]+)/.exec(raw)?.[1];
    const listed = this.host.store.person('slack', ev.user) && this.host.store.place('slack', ev.channel);
    if (listed) {
      for (const [, id] of text.matchAll(/<@([UW][A-Z0-9]+)>/g)) if (!this.names.has(id)) await this.personName(id).catch(() => this.names.set(id, ''));
    }
    await this.host.chat('slack', {
      key: `${ev.channel}:${ev.ts}`, place: ev.channel, thread: ev.thread_ts || ev.ts, person: ev.user, files: ev.files?.length || 0,
      text: plain(text, this.names).trim() || (ev.files?.length ? 'Look at this.' : ''), named: Boolean(bot && raw.includes(`<@${bot}`)), addressed: Boolean(first && first !== bot),
      url: this.team?.url ? `${this.team.url}archives/${ev.channel}/p${ev.ts.replace('.', '')}` : '',
    });
  }

  // ---------------- Out ----------------

  async #post(channel, thread, text) {
    const wait = this.lastSent + this.gapMs - Date.now();
    if (wait > 0) await pause(wait, this.stopper?.signal);
    this.lastSent = Date.now();
    // "<!channel>" and "<@U1>" would call people, whoever wrote them.
    const quiet = text.replace(/<(?=[!@#])/g, '<\u200b');
    try {
      const res = await this.#call('chat.postMessage', {
        token: await this.host.token('slack', 'bot_token'), body: { channel, thread_ts: thread, markdown_text: quiet, unfurl_links: 'false', unfurl_media: 'false' },
      });
      this.#setProblem(channel, '');
      return res.ts;
    } catch (err) {
      if (err.state) this.host.setState('slack', err.state, err.message);
      if (PROBLEMS[err.code]) { this.#setProblem(channel, PROBLEMS[err.code]); throw new Error(PROBLEMS[err.code]); }
      throw err;
    }
  }

  async answer(thread, text, { from = 0, sent }) {
    const parts = splitText(text, PART, 6);
    let ts = '';
    for (let i = from; i < parts.length; i++) {
      ts = await this.#post(thread.place, thread.thread, parts[i]);
      sent(i + 1);
    }
    return ts && this.team?.url ? `${this.team.url}archives/${thread.place}/p${ts.replace('.', '')}?thread_ts=${thread.thread}&cid=${thread.place}` : '';
  }

  async say(ev, text) { await this.#post(ev.place, ev.thread, text).catch(() => {}); }
}
