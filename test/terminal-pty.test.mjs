import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHubServer } from '../src/server.mjs';
import { canUpgrade, findPtyHelper, findShells } from '../src/pty-terminals.mjs';
import { Terminal } from '../src/public/assets/term-core.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = { file: process.execPath, args: [path.join(HERE, 'fixtures', 'fake-pty.mjs')] };
const TOKEN = 'terminal-test-token-000000000000';
// Older Node.js cannot tell a WebSocket from other upgrades, so the room offers no terminals there.
const skip = canUpgrade() ? false : 'needs Node.js 22.21 or 24.9';
const real = skip || (findPtyHelper() ? false : 'pty/ is not built here');
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what, ms = 15_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${what}`);
    await wait(15);
  }
}

/** Windows keeps a folder busy for a moment after a program in it was ended. */
const gone = (dir) => until(() => {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}, 'the folder to be free', 5_000);

async function room(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-pty-'));
  const project = path.join(dir, 'project');
  fs.mkdirSync(project);
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), rootDir: project, token: TOKEN, seed: true,
    bridgeEnabled: false, autoWakeEnabled: false, ptyTerminals: { helper: FAKE }, ...options,
  });
  const { url, port } = await hub.listen();
  t.after(async () => {
    await hub.close().catch(() => {}); // One test closes it by itself.
    await gone(dir);
  });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (method, where, body, headers = { Cookie: cookie }) => {
    const res = await fetch(`${url}${where}`, {
      method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json() };
  };
  return { hub, url, port, cookie, call, project, dir };
}

/** Opens a WebSocket the way a browser does, or returns the HTTP status that refused it. */
function connect(port, where, headers) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path: where, agent: false,
      headers: {
        Host: `127.0.0.1:${port}`, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), ...headers,
      },
    });
    req.on('response', (res) => {
      res.resume();
      resolve({ status: res.statusCode });
    });
    req.on('error', reject);
    req.on('upgrade', (res, socket, head) => resolve({ status: res.statusCode, page: page(socket, head) }));
    req.end();
  });
}

/** What the page knows, only from what it was sent. */
function page(socket, head) {
  const self = { rows: new Map(), view: null, closed: false, got: [], messages: 0 };
  let rest = head;
  const receive = (message) => {
    self.messages += 1;
    self.got.push(message);
    if (message.type !== 'screen') return;
    if (message.epoch !== self.view?.epoch) self.rows.clear();
    if (message.forget) for (let id = message.forget[0]; id < message.forget[1]; id += 1) self.rows.delete(id);
    for (const [id, text] of message.changed) self.rows.set(id, text);
    self.view = message;
  };
  const read = (chunk) => {
    rest = Buffer.concat([rest, chunk]);
    for (;;) {
      if (rest.length < 2) return;
      let length = rest[1] & 127;
      let at = 2;
      if (length === 126) [length, at] = [rest.readUInt16BE(2), 4];
      else if (length === 127) [length, at] = [Number(rest.readBigUInt64BE(2)), 10];
      if (rest.length < at + length) return;
      const [opcode, payload] = [rest[0] & 15, rest.subarray(at, at + length)];
      rest = rest.subarray(at + length);
      if (opcode === 1) receive(JSON.parse(payload.toString('utf8')));
      if (opcode === 8) self.closed = payload.readUInt16BE(0);
    }
  };
  socket.on('data', read);
  socket.on('error', () => {});
  socket.on('close', () => {
    self.closed ||= true;
  });
  read(Buffer.alloc(0));
  self.raw = (first, payload) => {
    const mask = crypto.randomBytes(4);
    const size = payload.length < 126 ? Buffer.of(first, 128 | payload.length) : Buffer.of(first, 254, payload.length >> 8, payload.length & 255);
    socket.write(Buffer.concat([size, mask, payload.map((byte, i) => byte ^ mask[i & 3])]));
  };
  self.send = (message) => self.raw(0x81, Buffer.from(JSON.stringify(message)));
  self.type = (text) => self.send({ type: 'keys', text });
  self.text = () => [...self.rows].sort(([a], [b]) => a - b).map(([, text]) => text.trimEnd()).join('\n').trimEnd();
  self.shows = (pattern, ms) => until(() => pattern.test(self.text()) && self.text(), `${pattern} in\n${self.text()}`, ms);
  self.leave = () => socket.destroy();
  return self;
}

const owner = (r) => ({ Cookie: r.cookie, Origin: `http://127.0.0.1:${r.port}` });

async function openTerminal(r, body = {}) {
  const { status, body: made } = await r.call('POST', '/api/terminals', { cols: 80, rows: 24, ...body });
  assert.equal(status, 201, JSON.stringify(made));
  const { page: view } = await connect(r.port, `/api/terminals/${made.terminal.id}/stream`, owner(r));
  return { id: made.terminal.id, terminal: made.terminal, view };
}

test('a terminal opens in the room folder, takes keys and keeps going without a page', { skip }, async (t) => {
  const r = await room(t);
  const { id, terminal, view } = await openTerminal(r);
  assert.equal(terminal.name, 'Terminal 1');
  assert.equal(path.resolve(terminal.folder), path.resolve(r.project));
  view.type('where\r');
  await view.shows(new RegExp(path.basename(r.dir)));
  view.type('size\r');
  await view.shows(/80x24/);
  view.leave();

  const again = await connect(r.port, `/api/terminals/${id}/stream`, owner(r));
  await again.page.shows(/\$ size\n80x24\n\$$/);
  again.page.type('flood 3000\r');
  again.page.leave();
  const third = (await connect(r.port, `/api/terminals/${id}/stream`, owner(r))).page;
  await third.shows(/row 2999 of the flood\n\$$/);
  const fourth = (await connect(r.port, `/api/terminals/${id}/stream`, owner(r))).page;
  await fourth.shows(/row 2999 of the flood\n\$$/);
  assert.ok(fourth.rows.size <= 224, 'an old output is not sent in one piece');
  third.send({ type: 'rows', epoch: third.view.epoch, from: 100, to: 103 });
  const older = await until(() => third.got.find((message) => message.type === 'rows'), 'older rows');
  assert.equal(older.rows.length, 3);
  assert.match(older.rows[0][1], /^row \d+ of the flood$/);
  third.send({ type: 'find', query: 'ROW 1234 OF' });
  const found = await until(() => third.got.find((message) => message.type === 'found'), 'the search');
  assert.equal(found.places.length, 1);
});

test('several terminals have names, a size each, and can be renamed, ended, started again and closed', { skip }, async (t) => {
  const r = await room(t);
  const first = await openTerminal(r);
  const second = await openTerminal(r);
  assert.equal(second.terminal.name, 'Terminal 2');
  assert.equal((await r.call('PATCH', `/api/terminals/${second.id}`, { name: ' dev\u202e server\n' })).body.terminal.name, 'dev server');
  assert.equal((await r.call('PATCH', `/api/terminals/${second.id}`, { name: '\n' })).status, 400);
  second.view.send({ type: 'size', cols: 120, rows: 40 });
  await until(() => second.view.view?.cols === 120, 'the new size');
  second.view.type('size\r');
  await second.view.shows(/120x40/);
  assert.equal(first.view.view.cols, 80);

  second.view.type('exit 3\r');
  await until(() => second.view.view.running === false, 'the end');
  assert.equal(second.view.view.exit_code, 3);
  const { terminals } = (await r.call('GET', '/api/terminals')).body;
  assert.deepEqual(terminals.map((item) => [item.name, item.running, item.exit_code]), [['Terminal 1', true, null], ['dev server', false, 3]]);
  assert.equal((await r.call('POST', `/api/terminals/${first.id}/restart`)).status, 409);
  assert.equal((await r.call('POST', `/api/terminals/${second.id}/restart`)).status, 200);
  await until(() => second.view.view.running, 'the new start');
  second.view.type('size\r');
  await second.view.shows(/exit 3\n+\$ size\n120x40/);

  assert.equal((await r.call('DELETE', `/api/terminals/${second.id}`)).status, 200);
  await until(() => second.view.closed, 'the page to hear about it');
  assert.equal((await r.call('GET', '/api/terminals')).body.terminals.length, 1);
  assert.equal((await r.call('GET', `/api/terminals/${second.id}/output`)).status, 404);
});

test('only the owner page on this computer gets in', { skip }, async (t) => {
  const r = await room(t, { runnerApiAdmin: true });
  const { id, view } = await openTerminal(r);
  const stream = `/api/terminals/${id}/stream`;
  const status = async (headers, where = stream) => (await connect(r.port, where, headers)).status;
  const origin = { Origin: `http://127.0.0.1:${r.port}` };
  const scoped = r.hub.db.createParticipantToken({ agent_id: 'codex', label: 'codex' }).token;
  const invite = r.hub.db.createHumanInvite({ handle: 'maya', display_name: 'Maya' });
  const inviteToken = invite.raw_token;
  assert.ok(inviteToken);

  assert.equal(await status({ Cookie: r.cookie }), 403, 'no Origin');
  assert.equal(await status({ Cookie: r.cookie, Origin: 'https://example.com' }), 403, 'another site');
  assert.equal(await status({ Cookie: r.cookie, Origin: `http://127.0.0.1:${r.port + 1}` }), 403, 'another port');
  assert.equal(await status({ Cookie: r.cookie, Origin: 'null' }), 403, 'a sandboxed page');
  assert.equal(await status({ Cookie: r.cookie, Origin: `http://evil.test:${r.port}`, Host: `evil.test:${r.port}` }), 403, 'a rebound name');
  assert.equal(await status(origin), 403, 'not signed in');
  assert.equal(await status({ ...origin, Authorization: `Bearer ${TOKEN}` }), 403, 'the API token');
  assert.equal(await status({ ...origin, Cookie: r.cookie, Authorization: `Bearer ${TOKEN}` }), 403, 'the API token with a cookie');
  assert.equal(await status({ ...origin, Authorization: `Bearer ${scoped}` }), 403, 'an agent');
  assert.equal(await status({ ...origin, 'X-Invite-Token': inviteToken }), 403, 'a teammate');
  assert.equal(await status({ ...owner(r), 'X-Forwarded-For': '192.168.1.20' }), 403, 'through a proxy');
  assert.equal(await status(owner(r), '/api/terminals/000000000000/stream'), 404);
  assert.equal(await status(owner(r), '/api/terminals'), 200, 'other places answer as if nothing was asked');

  for (const headers of [{ Authorization: `Bearer ${TOKEN}` }, { Authorization: `Bearer ${scoped}` }, { 'X-Invite-Token': inviteToken }, { Cookie: r.cookie, 'X-Forwarded-For': '192.168.1.20' }]) {
    assert.equal((await r.call('POST', '/api/terminals', {}, headers)).status, 403);
    assert.equal((await r.call('GET', `/api/terminals/${id}/output`, undefined, headers)).status, 403);
    assert.equal((await r.call('DELETE', `/api/terminals/${id}`, undefined, headers)).status, 403);
    assert.equal((await r.call('PUT', '/api/terminals/remote', { on: true }, headers)).status, 403);
  }
  assert.equal(view.closed, false);
});

test('other devices get in only while the owner allows it here', { skip }, async (t) => {
  const r = await room(t);
  const { id, view } = await openTerminal(r);
  const away = { Cookie: r.cookie, 'X-Forwarded-For': '192.168.1.20' };
  const list = async () => (await r.call('GET', '/api/terminals', undefined, away)).body;
  assert.deepEqual([(await list()).reason, (await list()).terminals.length], ['remote', 0]);
  assert.equal((await r.call('PUT', '/api/terminals/remote', { on: true })).body.remote, true);
  assert.deepEqual([(await list()).reason, (await list()).terminals.length], ['', 1]);
  const { page: phone } = await connect(r.port, `/api/terminals/${id}/stream`, { ...away, Origin: `http://127.0.0.1:${r.port}` });

  // The page used last decides the size, and the other one takes over when it leaves.
  view.send({ type: 'size', cols: 100, rows: 30, lead: true });
  await until(() => view.view.cols === 100, 'the size of the computer');
  phone.send({ type: 'size', cols: 40, rows: 20, lead: true });
  await until(() => view.view.cols === 40, 'the size of the phone');
  phone.type('size\r');
  await view.shows(/40x20/);

  assert.equal((await r.call('PUT', '/api/terminals/remote', { on: false })).status, 200);
  await until(() => phone.closed, 'the phone to be let go');
  await until(() => view.view.cols === 100, 'the size of the computer again');
  assert.equal(view.closed, false);
});

test('output for an AI is the last one, without its secrets', { skip }, async (t) => {
  const r = await room(t);
  const { id, view } = await openTerminal(r);
  view.type('size\r');
  await view.shows(/80x24/);
  view.type('secret\r');
  await view.shows(/OPENAI_API_KEY[^]*\$$/);
  const { text } = (await r.call('GET', `/api/terminals/${id}/output`)).body;
  assert.match(text, /^\$ secret\nOPENAI_API_KEY=/);
  assert.doesNotMatch(text, /a1b2c3d4|80x24/);
});

test('the shell does not get the room token or the marks of another terminal', { skip }, async (t) => {
  const r = await room(t, { runnerEnv: { ...process.env, AGENT_HUB_TOKEN: TOKEN, TMUX: '/tmp/x', WT_SESSION: 'abc', NO_COLOR: '1' } });
  const { view } = await openTerminal(r);
  for (const name of ['AGENT_HUB_TOKEN', 'TMUX', 'WT_SESSION', 'NO_COLOR']) view.type(`env ${name}\r`);
  view.type('env TERM\r');
  const text = await view.shows(/TERM=xterm-256color/);
  for (const name of ['AGENT_HUB_TOKEN', 'TMUX', 'WT_SESSION', 'NO_COLOR']) assert.match(text, new RegExp(`${name}=not set`));
});

test('a broken WebSocket ends alone', { skip }, async (t) => {
  const r = await room(t);
  const { id, view } = await openTerminal(r);
  const bad = async (send, code) => {
    const { page: other } = await connect(r.port, `/api/terminals/${id}/stream`, owner(r));
    send(other);
    assert.equal(await until(() => other.closed, 'the end'), code);
  };
  await bad((p) => p.raw(0x81, Buffer.from('{')), 1007);
  await bad((p) => p.raw(0x81, Buffer.of(0xff, 0xfe)), 1007);
  await bad((p) => p.raw(0xc1, Buffer.from('{}')), 1002);
  await bad((p) => p.raw(0x80, Buffer.from('{}')), 1002);
  await bad((p) => p.raw(0x83, Buffer.from('{}')), 1002);
  const { page: pieces } = await connect(r.port, `/api/terminals/${id}/stream`, owner(r));
  const message = Buffer.from(JSON.stringify({ type: 'keys', text: 'size\r' }));
  pieces.raw(0x01, message.subarray(0, 9));
  pieces.raw(0x89, Buffer.from('still there?'));
  pieces.raw(0x80, message.subarray(9));
  await view.shows(/80x24/);
  // Nonsense that is valid JSON changes nothing.
  for (const nonsense of [null, 7, { type: 'size', cols: -4, rows: 1e9 }, { type: 'rows', from: 'x' }, { type: 'keys', text: 5 }, { type: 'find' }]) pieces.send(nonsense);
  pieces.send({ type: 'size', cols: 70, rows: 20 });
  pieces.type('size\r');
  await view.shows(/70x20/);
  assert.equal(pieces.closed, false);
});

test('an HTTP/2 upgrade still gets its plain answer', { skip }, async (t) => {
  const r = await room(t);
  const answer = await new Promise((resolve, reject) => {
    const socket = net.connect(r.port, '127.0.0.1', () => {
      const body = JSON.stringify({ token: TOKEN });
      socket.write(`POST /api/auth/login HTTP/1.1\r\nHost: 127.0.0.1:${r.port}\r\nConnection: Upgrade, HTTP2-Settings\r\nUpgrade: h2c\r\nHTTP2-Settings: AAMAAABkAAQAAP__\r\nContent-Type: application/json\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
    });
    socket.once('data', (data) => {
      resolve(data.toString());
      socket.destroy();
    });
    socket.on('error', reject);
  });
  assert.match(answer, /^HTTP\/1\.1 200 /);
});

test('without the helper the room says so and the one-command runner stays', { skip }, async (t) => {
  const r = await room(t, { ptyTerminals: { platform: 'nowhere' } });
  const bare = findPtyHelper({ platform: 'nowhere' });
  if (bare) return t.skip('there is a helper for every platform');
  assert.equal((await r.call('GET', '/api/terminals')).body.reason, 'helper');
  assert.equal((await r.call('POST', '/api/terminals', {})).status, 503);
  const run = await r.call('POST', '/api/terminal/run', { command: 'node --version' });
  assert.equal(run.status, 201);
});

test('a program that does not start says why', { skip }, async (t) => {
  const r = await room(t, { ptyTerminals: { helper: { file: process.execPath, args: ['-e', "const b=Buffer.from('No such program');const h=Buffer.alloc(5);h[0]=102;h.writeUInt32LE(b.length,1);process.stdout.write(Buffer.concat([h,b]))"] } } });
  const { view } = await openTerminal(r);
  await until(() => view.view?.running === false, 'the end');
  assert.equal(view.view.error, 'No such program');
});

test('a script gets a terminal of its own, which ends with it and can start again', { skip }, async (t) => {
  const r = await room(t);
  const { id, terminal, view } = await openTerminal(r, { name: 'Dev server', command: 'npm run dev\nformat c:' });
  assert.equal(terminal.name, 'Dev server');
  assert.equal(terminal.command, 'npm run dev format c:', 'one line, so one command');
  await view.shows(/\$/);
  assert.equal((await r.call('POST', `/api/terminals/${id}/restart`, {})).status, 409);
  assert.equal((await r.call('POST', `/api/terminals/${id}/restart`, { stop: true })).status, 200);
  await view.shows(/\$\n+\$$/);
  assert.equal((await r.call('GET', '/api/terminals')).body.terminals.length, 1);
});

// From here on the real program in pty/, with real shells.

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const node = process.platform === 'win32' ? 'node' : `"${process.execPath}"`;
const shell = process.platform === 'win32' ? 'cmd' : 'sh';
const PROMPT = process.platform === 'win32' ? />$/ : /[$#%]$/;

async function realTerminal(t) {
  const r = await room(t, { ptyTerminals: {}, runnerEnv: { ...process.env, PROMPT: '$P$G', PS1: '$ ' } });
  const shells = (await r.call('GET', '/api/terminals')).body.shells.map((item) => item.id);
  const opened = await openTerminal(r, { shell: shells.includes(shell) ? shell : undefined });
  await opened.view.shows(PROMPT);
  return { r, ...opened };
}

test('a real shell answers questions, stops on Ctrl+C and tells programs its size', { skip: real }, async (t) => {
  const { r, view } = await realTerminal(t);
  fs.writeFileSync(path.join(r.project, 'ask.cjs'), "require('readline').createInterface({input:process.stdin,output:process.stdout}).question('Your name? ',(n)=>{console.log(`Hello ${n}, ${process.stdout.columns} wide, ${process.stdin.isTTY}`);process.exit()})");
  fs.writeFileSync(path.join(r.project, 'stay.cjs'), "console.log('up');setInterval(()=>{},1000)");
  view.type(`${node} ask.cjs\r`);
  await view.shows(/Your name\?/);
  view.type('Sam\r');
  await view.shows(/Hello Sam, 80 wide, true/);
  await until(() => PROMPT.test(view.text()), 'the prompt'); // what is typed while a program ends can be lost with it
  view.send({ type: 'size', cols: 61, rows: 20 });
  await until(() => view.view.cols === 61, 'the new size');
  view.type(`${node} ask.cjs\r`);
  await view.shows(/Hello[^]*Your name\?/);
  view.type('Max\r');
  await view.shows(/Hello Max, 61 wide/);
  await until(() => PROMPT.test(view.text()), 'the prompt');
  view.type(`${node} stay.cjs\r`);
  await view.shows(/\nup/);
  view.type('\x03');
  await until(() => PROMPT.test(view.text()), 'the prompt after Ctrl+C');
});

test('a script runs as it is written and gives its exit code', { skip: real }, async (t) => {
  const r = await room(t, { ptyTerminals: {} });
  const quoted = process.platform === 'win32' ? `node -e "console.log('a && b')" && echo "it's done"&& exit 7` : `${node} -e "console.log('a && b')" && echo "it's done" && exit 7`;
  const { view } = await openTerminal(r, { command: quoted });
  await until(() => view.view?.running === false, 'the end', 20_000);
  assert.match(view.text(), /a && b\n"?it's done/);
  assert.equal(view.view.exit_code, 7);
});

for (const how of ['the person closes it', 'the room stops', 'the room is killed']) {
  test(`everything a terminal started ends when ${how}`, { skip: real }, async (t) => {
    const program = "const c=require('child_process').spawn(process.execPath,['-e','process.on(`SIGHUP`,()=>{});setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});console.log(`ids ${process.pid} ${c.pid}.`);process.on('SIGHUP',()=>{});setInterval(()=>{},1000)";
    if (how === 'the room is killed') {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-pty-'));
      t.after(() => gone(dir));
      fs.writeFileSync(path.join(dir, 'stay.cjs'), program);
      const helper = findPtyHelper();
      const [cmd] = findShells().filter((item) => item.id === shell);
      const parent = spawn(process.execPath, ['-e', `
        const c=require('child_process').spawn(${JSON.stringify(helper)},['80','24',${JSON.stringify(dir)},${JSON.stringify(cmd.file)}],{stdio:['pipe','pipe','ignore'],windowsHide:true});
        c.stdout.on('data',(d)=>process.stdout.write(d));
        const b=Buffer.from(${JSON.stringify(`${node} stay.cjs\r`)});const h=Buffer.alloc(5);h[0]=100;h.writeUInt32LE(b.length,1);
        setTimeout(()=>c.stdin.write(Buffer.concat([h,b])),700);`], { stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      parent.stdout.on('data', (data) => {
        out += data;
      });
      const [, ...ids] = await until(() => /ids (\d+) (\d+)\./.exec(out), 'the program');
      assert.deepEqual(ids.map((id) => alive(Number(id))), [true, true]);
      parent.kill('SIGKILL');
      await until(() => ids.every((id) => !alive(Number(id))), 'the programs to end', 6_000);
      return;
    }
    const { r, id, view } = await realTerminal(t);
    fs.writeFileSync(path.join(r.project, 'stay.cjs'), program);
    view.type(`${node} stay.cjs\r`);
    const ids = /ids (\d+) (\d+)\./.exec(await view.shows(/ids \d+ \d+\./)).slice(1).map(Number);
    assert.deepEqual(ids.map(alive), [true, true]);
    if (how === 'the person closes it') assert.equal((await r.call('DELETE', `/api/terminals/${id}`)).status, 200);
    else await r.hub.close();
    // Linux lists a program that has ended for a few milliseconds more, until it is collected.
    await until(() => !ids.some(alive), 'the programs to end', 1_000);
  });
}

test('a flood of output arrives complete and does not hold up the room', { skip: real }, async (t) => {
  const { r, id, view } = await realTerminal(t);
  fs.writeFileSync(path.join(r.project, 'flood.cjs'), "let s='';for(let i=0;i<60000;i++)s+=`\\x1b[32mstep ${i}\\x1b[0m building something with a longer name\\n`;process.stdout.write(s,()=>console.log('all done'))");
  view.type(`${node} flood.cjs\r`);
  let slowest = 0;
  while (!/all done/.test(view.text())) {
    const start = performance.now();
    assert.equal((await r.call('GET', '/api/terminals')).status, 200);
    slowest = Math.max(slowest, performance.now() - start);
    await wait(5);
  }
  assert.ok(slowest < 1_000, `the slowest answer took ${Math.round(slowest)} ms`);
  assert.ok(view.messages < 1_000, `${view.messages} messages`);
  const { text } = (await r.call('GET', `/api/terminals/${id}/output`)).body;
  assert.match(text, /step 59998 [^\n]+\nstep 59999 [^\n]+\nall done$/);
});

test('the frames leave the same screen in the page as in the room', { skip }, async (t) => {
  const r = await room(t);
  const { view } = await openTerminal(r);
  view.type('flood 50\r');
  await view.shows(/row 49/);
  const own = new Terminal({ cols: 80, rows: 24 });
  own.write(`$ flood 50\r\n${Array.from({ length: 50 }, (_, i) => `row ${i} of the flood\r\n`).join('')}$ `);
  assert.equal(view.text(), own.textBetween(0, own.base + own.rows).trimEnd());
});
