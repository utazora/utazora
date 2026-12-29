// Fake Slack and Discord for tests: the few HTTP methods and the socket that src/outside-slack.mjs and
// src/outside-discord.mjs use, answering as the vendors' public documentation describes. Nothing here leaves the computer.
import crypto from 'node:crypto';
import http from 'node:http';

/** The server's end of one WebSocket. */
function acceptSocket(req, socket, onMessage) {
  const key = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
  const frame = (op, data) => {
    const head = data.length < 126 ? Buffer.from([0x80 | op, data.length])
      : data.length < 65536 ? Buffer.from([0x80 | op, 126, data.length >> 8, data.length & 255])
        : (() => { const b = Buffer.alloc(10); b[0] = 0x80 | op; b[1] = 127; b.writeBigUInt64BE(BigInt(data.length), 2); return b; })();
    if (!socket.destroyed) socket.write(Buffer.concat([head, data]));
  };
  const peer = {
    open: true, closeCode: null,
    send: (value) => frame(1, Buffer.from(JSON.stringify(value))),
    close: (code) => { const b = Buffer.alloc(2); b.writeUInt16BE(code); frame(8, b); peer.open = false; socket.end(); },
    /** The line goes dead without a goodbye. */
    cut: () => { peer.open = false; socket.destroy(); },
  };
  let buf = Buffer.alloc(0);
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      let len = buf[1] & 127;
      let at = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); at = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((x, i) => x ^ mask[i % 4]);
      const op = buf[0] & 15;
      buf = buf.subarray(at + 4 + len);
      if (op === 8) { peer.closeCode = data.length >= 2 ? data.readUInt16BE(0) : 1005; if (peer.open) { peer.open = false; frame(8, data); } socket.end(); } else if (op === 1) onMessage(JSON.parse(data.toString('utf8')), peer);
    }
  });
  socket.on('error', () => {});
  socket.on('close', () => { peer.open = false; });
  return peer;
}

async function serve(handle, onSocket) {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', () => {
      const send = (status, json, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(json)); };
      handle(req, raw, send);
    });
  });
  const sockets = new Set();
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  server.on('upgrade', onSocket);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: server.address().port, close: () => new Promise((resolve) => { server.close(resolve); for (const s of sockets) s.destroy(); }) };
}

export async function fakeSlack({ botToken, appToken, scopes = 'channels:history,groups:history,chat:write,channels:read,groups:read,users:read' }) {
  const fake = {
    scopes, posts: [], acks: [], peers: [], calls: [], opened: 0, failOpen: 0, down: false, limitPosts: 0, postError: '',
    channels: { C0DEV00001: 'dev', C0OTHER001: 'random' }, people: { U0MINA0001: 'Mina', U0STRANGE1: 'Stranger' },
  };
  let ts = 1_800_000_000;
  const nextTs = () => `${(ts += 1)}.000100`;
  const server = await serve((req, raw, send) => {
    const method = req.url.split('/').pop();
    const token = String(req.headers.authorization || '').replace('Bearer ', '');
    const body = Object.fromEntries(new URLSearchParams(raw));
    fake.calls.push({ method, body });
    if (fake.down) return send(503, {});
    const ok = (json) => send(200, { ok: true, ...json }, { 'x-oauth-scopes': fake.scopes });
    const no = (error, extra = {}) => send(200, { ok: false, error, ...extra });
    if (token !== (method === 'apps.connections.open' ? appToken : botToken)) return no('invalid_auth');
    if (method === 'auth.test') return ok({ url: 'https://bakery.slack.com/', team: 'Bakery', team_id: 'T0BAKERY01', user_id: 'U0BOT00001', bot_id: 'B0BOT00001' });
    if (method === 'apps.connections.open') {
      if (fake.failOpen > 0) { fake.failOpen -= 1; return send(500, {}); }
      fake.opened += 1;
      return ok({ url: `ws://127.0.0.1:${server.port}/link/?ticket=${fake.opened}` });
    }
    if (method === 'conversations.info') return fake.channels[body.channel] ? ok({ channel: { id: body.channel, name: fake.channels[body.channel], is_member: true } }) : no('channel_not_found');
    if (method === 'users.info') return fake.people[body.user] ? ok({ user: { id: body.user, profile: { display_name: fake.people[body.user] } } }) : no('user_not_found');
    if (method === 'chat.postMessage') {
      if (fake.limitPosts > 0) { fake.limitPosts -= 1; return send(429, { ok: false, error: 'ratelimited' }, { 'retry-after': '3' }); }
      if (fake.postError) return no(fake.postError);
      const post = { ...body, ts: nextTs(), at: Date.now() };
      fake.posts.push(post);
      // Slack sends the app its own message too.
      if (fake.live()) fake.event({ type: 'message', channel: body.channel, channel_type: 'channel', user: 'U0BOT00001', bot_id: 'B0BOT00001', app_id: 'A0APP00001', text: `@claude ${body.markdown_text}`, ts: post.ts, thread_ts: body.thread_ts });
      return ok({ channel: body.channel, ts: post.ts });
    }
    return no('unknown_method');
  }, (req, socket) => {
    const peer = acceptSocket(req, socket, (msg) => { if (msg.envelope_id) fake.acks.push(msg.envelope_id); });
    fake.peers.push(peer);
    peer.send({ type: 'hello', num_connections: 1, connection_info: { app_id: 'A0APP00001' }, debug_info: { approximate_connection_time: 18060 } });
  });
  return Object.assign(fake, {
    url: `http://127.0.0.1:${server.port}/api`,
    close: server.close,
    live: () => fake.peers.findLast((p) => p.open),
    envelope: (event, id = crypto.randomUUID(), peer = fake.live()) => peer.send({ envelope_id: id, type: 'events_api', accepts_response_payload: false, payload: { type: 'event_callback', team_id: 'T0BAKERY01', event_id: `Ev${id}`, event } }),
    event: (event, id) => { fake.envelope(event, id); return event; },
    /** Somebody writes in a channel. */
    say: (text, extra = {}) => fake.event({ type: 'message', channel: 'C0DEV00001', channel_type: 'channel', user: 'U0MINA0001', text, ts: nextTs(), ...extra }),
  });
}

export async function fakeDiscord({ botToken, flags = 1 << 19 }) {
  const fake = {
    flags, posts: [], threads: new Map(), peers: [], identifies: [], resumes: [], beats: 0, answerBeats: true, heartbeatMs: 45_000, denyIntent: false,
    limitPosts: 0, denyThreads: false, denyPosts: false, seq: 0, backlog: [],
    channels: { '200000000000000001': 'dev', '200000000000000002': 'off-topic' },
  };
  let id = 300000000000000000n;
  const nextId = () => String((id += 1n));
  const guild = '100000000000000001';
  const server = await serve((req, raw, send) => {
    const path = req.url.replace(/^\/api\/v10/, '');
    const body = raw ? JSON.parse(raw) : {};
    const no = (status, code) => send(status, { code, message: 'no' });
    if (req.headers.authorization !== `Bot ${botToken}`) return no(401, 0);
    if (!/^DiscordBot \(/.test(req.headers['user-agent'] || '')) return no(403, 40333);
    if (path === '/users/@me') return send(200, { id: '900000000000000001', username: 'room-bot', global_name: 'Room Bot', bot: true });
    if (path === '/users/@me/guilds') return send(200, [{ id: guild, name: 'Bakery' }]);
    if (path === '/applications/@me') return send(200, { id: '900000000000000001', name: 'Room Bot', flags: fake.flags });
    if (path === '/gateway/bot') return send(200, { url: `ws://127.0.0.1:${server.port}/`, shards: 1, session_start_limit: { total: 1000, remaining: 999, reset_after: 0, max_concurrency: 1 } });
    let m = /^\/users\/(\d+)$/.exec(path);
    if (m) return send(200, { id: m[1], username: 'mina', global_name: 'Mina' });
    m = /^\/channels\/(\d+)$/.exec(path);
    if (m) {
      if (fake.threads.has(m[1])) return send(200, { id: m[1], type: 11, name: fake.threads.get(m[1]).name, parent_id: fake.threads.get(m[1]).parent });
      return fake.channels[m[1]] ? send(200, { id: m[1], type: 0, name: fake.channels[m[1]] }) : no(404, 10003);
    }
    m = /^\/channels\/(\d+)\/messages\/(\d+)\/threads$/.exec(path);
    if (m && req.method === 'POST') {
      if (fake.denyThreads) return no(403, 50013);
      if (fake.threads.has(m[2])) return no(400, 160004);
      fake.threads.set(m[2], { name: body.name, parent: m[1] });
      return send(201, { id: m[2], type: 11, name: body.name, parent_id: m[1] });
    }
    m = /^\/channels\/(\d+)\/messages$/.exec(path);
    if (m && req.method === 'POST') {
      if (fake.limitPosts > 0) { fake.limitPosts -= 1; return send(429, { message: 'You are being rate limited.', retry_after: 2.5, global: false }); }
      if (fake.denyPosts) return no(403, 50013);
      if (String(body.content).length > 2000) return no(400, 50035);
      const post = { id: nextId(), channel: m[1], at: Date.now(), ...body };
      fake.posts.push(post);
      fake.dispatch('MESSAGE_CREATE', { id: post.id, type: 0, channel_id: m[1], guild_id: guild, content: `@claude ${body.content}`, author: { id: '900000000000000001', username: 'room-bot', bot: true }, mentions: [], attachments: [] });
      return send(200, { id: post.id, channel_id: m[1] });
    }
    return no(404, 0);
  }, (req, socket) => {
    const peer = acceptSocket(req, socket, ({ op, d }) => {
      if (op === 1) { fake.beats += 1; if (fake.answerBeats) peer.send({ op: 11 }); }
      if (op === 2) {
        fake.identifies.push(d);
        if (d.token !== botToken) return peer.close(4004);
        if (fake.denyIntent) return peer.close(4014);
        peer.ready = true;
        fake.dispatch('READY', { v: 10, session_id: `s${fake.identifies.length}`, resume_gateway_url: `ws://127.0.0.1:${server.port}/`, user: { id: '900000000000000001' } });
      }
      if (op === 6) {
        fake.resumes.push(d);
        peer.ready = true;
        for (const e of fake.backlog.filter((x) => x.s > d.seq)) peer.send(e);
        fake.dispatch('RESUMED', {});
      }
    });
    fake.peers.push(peer);
    peer.send({ op: 10, d: { heartbeat_interval: fake.heartbeatMs } });
  });
  return Object.assign(fake, {
    url: `http://127.0.0.1:${server.port}/api/v10`,
    close: server.close,
    live: () => fake.peers.findLast((p) => p.open && p.ready),
    dispatch: (t, d) => { const e = { op: 0, t, s: (fake.seq += 1), d }; fake.backlog.push(e); fake.live()?.send(e); return d; },
    say: (content, extra = {}) => fake.dispatch('MESSAGE_CREATE', {
      id: nextId(), type: 0, channel_id: '200000000000000001', guild_id: guild, content, author: { id: '400000000000000001', username: 'mina', global_name: 'Mina' }, mentions: [], attachments: [], ...extra,
    }),
  });
}
