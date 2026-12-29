// The live page: a real Chrome without a window, a real room, and pages of this test only.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { findBrowserBinary } from '../src/browser-cdp.mjs';
import { findSites } from '../src/browser-live.mjs';
import { renderBrowserInspectorPane } from '../src/public/assets/views.js';
import { executeTool } from '../src/mcp-core.mjs';
import { canUpgrade } from '../src/pty-terminals.mjs';
import { createHubServer } from '../src/server.mjs';

const TOKEN = 'browser-live-test-token-000000000';
const STREAM = '/api/browser/live/stream';
const skip = !canUpgrade() ? 'needs Node.js 22.21 or 24.9' : findBrowserBinary() ? false : 'no Chrome or Edge here';
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(check, what, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) assert.fail(`waited ${ms} ms for ${typeof what === 'function' ? what() : what}`);
    await wait(15);
  }
}

const PAGE = (body, script = '') => `<!doctype html><title>Shop</title><style>
  * { margin: 0; box-sizing: border-box; font: 16px sans-serif; } body { height: 3000px; }
  .at { position: absolute; left: 40px; width: 300px; height: 40px; }
</style>${body}<script>${script}</script>`;

/** A site with every way out of a page. It counts what it is asked for. */
async function site(t, hubPort) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(req.url);
    const hub = `http://127.0.0.1:${hubPort}`;
    const pages = {
      '/': PAGE(`<button class="at" id="b" style="top:40px">Buy</button><input class="at" id="name" style="top:100px"><input class="at" id="pw" type="password" style="top:160px">
        <select class="at" id="size" style="top:220px"><option>Small</option><option>Large</option></select>
        <div class="at" id="out" style="top:280px"></div>`, `
        document.title = 'Shop'; const out = document.getElementById('out');
        document.getElementById('b').onclick = () => { out.textContent = 'bought'; };
        document.getElementById('size').onchange = (e) => { out.textContent = e.target.value; };`),
      '/two': PAGE('<h1>Two</h1>'),
      '/links': PAGE(`<a class="at" style="top:40px" href="${hub}/">hub</a><a class="at" style="top:100px" href="/bounce">bounce</a>
        <a class="at" style="top:160px" href="http://localhost:${hubPort}/" target="_blank">hub in a tab</a><a class="at" style="top:220px" href="/two" target="_blank">two in a tab</a>
        <a class="at" style="top:280px" href="/file.zip">download</a><a class="at" style="top:340px" href="http://169.254.169.254/latest">cloud</a>
        <a class="at" style="top:400px" href="https://shop.example/">outside</a><a class="at" style="top:460px" href="file:///C:/Windows/win.ini">file</a>
        <iframe src="${hub}/frame" style="position:absolute;top:520px"></iframe>`, `
        const reach = (host) => fetch('http://' + host + ':${hubPort}/fetched', { mode: 'no-cors' }).then(() => host, () => '');
        Promise.all(['127.0.0.1', 'localhost', 'localhost.', 'a.localhost.', '[::1]', '0.0.0.0'].map(reach)).then((all) => { document.title = all.join('') || 'kept out'; });`),
      '/ask': PAGE('<button class="at" id="b" style="top:40px">Delete</button><div id="out"></div>', `
        document.getElementById('b').onclick = () => { document.getElementById('out').textContent = String(confirm('Delete it?')); };`),
    };
    if (req.url === '/nothing') return res.writeHead(204).end();
    const login = req.url.startsWith('/login') && PAGE('<form action="/login"><input class="at" name="p" type="password" style="top:40px"></form>', "console.error('at ' + location.href); fetch('/gone' + location.search)");
    if (req.url === '/bounce') return res.writeHead(302, { Location: `${hub}/bounced` }).end();
    if (req.url === '/file.zip') return res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment' }).end('zip');
    res.writeHead(login || pages[req.url] ? 200 : 404, { 'Content-Type': 'text/html' });
    return res.end(login || pages[req.url] || '');
  });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { hits, port: server.address().port, url: `http://localhost:${server.address().port}` };
}

async function room(t, browserLive = { typingMs: 1 }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-live-'));
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), rootDir: dir, token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false, browserLive,
  });
  const { url, port } = await hub.listen();
  t.after(async () => {
    await hub.close().catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = async (method, where, body, headers = { Cookie: cookie }) => {
    const res = await fetch(`${url}${where}`, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  const shop = await site(t, port);
  const asAI = (tool, args = {}) => executeTool(hub.runtime, tool, args, 'claude');
  return { hub, url, port, cookie, call, shop, asAI, headers: { Cookie: cookie, Origin: url } };
}

/** The answer to somebody who asks for the stream. */
const knock = (port, headers) => new Promise((resolve, reject) => {
  const req = http.request({
    host: '127.0.0.1', port, path: STREAM, agent: false,
    headers: { Host: `127.0.0.1:${port}`, Connection: 'Upgrade', Upgrade: 'websocket', 'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'), ...headers },
  });
  req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
  req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
  req.on('error', reject);
  req.end();
});

/** The panel, without its looks. */
async function watch(r, { draw = true, headers = r.headers } = {}) {
  const socket = new WebSocket(`ws://127.0.0.1:${r.port}${STREAM}`, { headers });
  socket.binaryType = 'arraybuffer';
  const self = { frames: [], got: [], closed: 0, say: (message) => socket.send(JSON.stringify(message)), close: () => socket.close() };
  self.last = (type) => self.got.findLast((message) => message.type === type);
  self.click = (x, y) => { for (const type of ['down', 'up']) self.say({ type, x, y, button: 0, clicks: 1 }); };
  socket.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') return self.got.push(JSON.parse(data));
    self.frames.push(Buffer.from(data));
    if (draw) self.say({ type: 'drawn' });
    return undefined;
  });
  socket.addEventListener('close', ({ code }) => { self.closed = code; });
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve); socket.addEventListener('error', reject); });
  self.say({ type: 'watch', on: true, width: 2560 });
  return self;
}
const still = async (view) => {
  let seen = -1;
  await until(async () => { const before = seen; seen = view.frames.length; await wait(350); return seen > 0 && before === seen; }, 'the page to stand still');
  return seen;
};
const read = (r, what) => r.hub.browserCdp.evaluate(what);
/** The picture in small, drawn by the page itself: its width, then the colours. */
const small = async (r, jpeg) => {
  await read(r, `window.drawn = ''; var image = new Image();
    image.onload = () => {
      const pen = Object.assign(document.createElement('canvas'), { width: 64, height: 40 }).getContext('2d');
      pen.drawImage(image, 0, 0, 64, 40);
      window.drawn = [image.width, ...pen.getImageData(0, 0, 64, 40).data].join();
    };
    image.src = 'data:image/jpeg;base64,${jpeg.toString('base64')}'; 0`);
  return (await until(() => read(r, 'window.drawn'), 'the small picture')).split(',').map(Number);
};

test('the live page is only for the owner, and for other devices only after the owner allowed it here', { skip: canUpgrade() ? false : skip }, async (t) => {
  const r = await room(t);
  assert.equal(await knock(r.port, r.headers), 101);
  assert.equal(await knock(r.port, { Cookie: r.cookie }), 403, 'no Origin');
  assert.equal(await knock(r.port, { ...r.headers, Origin: 'https://example.com' }), 403, 'another site');
  assert.equal(await knock(r.port, { Origin: r.url }), 403, 'nobody');
  assert.equal(await knock(r.port, { Origin: r.url, Authorization: `Bearer ${TOKEN}` }), 403, 'the API token');
  const guest = { 'X-Invite-Token': r.hub.db.createHumanInvite({ handle: 'maya', display_name: 'Maya' }).raw_token };
  const agent = { Authorization: `Bearer ${r.hub.db.createParticipantToken({ agent_id: 'codex', label: 'codex' }).token}` };
  for (const headers of [guest, agent]) {
    assert.equal(await knock(r.port, { Origin: r.url, ...headers }), 403, 'a guest or an agent');
    for (const where of ['/api/browser/live', '/api/browser/live/sites']) assert.equal((await r.call('GET', where, null, headers)).status, 403);
    assert.equal((await r.call('PUT', '/api/browser/live/remote', { on: true }, headers)).status, 403);
  }

  const away = { ...r.headers, 'X-Forwarded-For': '192.168.1.20' };
  assert.equal(await knock(r.port, away), 403, 'off until the owner says so');
  assert.equal((await r.call('GET', '/api/browser/live', null, away)).body.reason, 'remote');
  assert.equal((await r.call('GET', '/api/browser/live/sites', null, away)).status, 403);
  assert.equal((await r.call('PUT', '/api/browser/live/remote', { on: true }, away)).status, 403, 'not from the other device itself');
  for (const act of ['click', 'type']) assert.equal((await r.call('POST', `/api/browser/${act}`, { selector: '#b', text: 'x' }, away)).status, 403, 'nor by the older way');
  await r.call('PUT', '/api/browser/live/remote', { on: true });
  assert.equal(await knock(r.port, away), 101);
  const phone = await watch(r, { headers: away });
  await r.call('PUT', '/api/browser/live/remote', { on: false });
  await until(() => phone.closed, 'the phone to be cut off');
  assert.equal(await knock(r.port, away), 403);
});

test('the picture follows the page, costs nothing while it stands still, and stops with the last viewer', { skip }, async (t) => {
  const r = await room(t);
  const view = await watch(r);
  assert.equal((await r.call('POST', '/api/browser/open', { url: r.shop.url })).status, 200);
  await until(() => view.frames.length, 'the first picture');
  assert.equal(view.frames[0].readUInt16BE(0), 0xffd8, 'a JPEG');
  await until(() => view.last('page')?.title === 'Shop' && view.last('page').url, 'the address');

  const seen = await still(view);
  await wait(700);
  assert.equal(view.frames.length, seen, 'a still page sends nothing');
  await read(r, "document.getElementById('out').textContent = 'changed'");
  await until(() => view.frames.length > seen, 'a picture after a change');
  assert.ok(view.frames.length - seen <= 3, 'one change is not a film');

  // Somebody who does not draw gets one picture, however much moves.
  const slow = await watch(r, { draw: false });
  await until(() => slow.frames.length, 'its picture');
  view.say({ type: 'watch', on: false });
  await read(r, "setInterval(() => { document.getElementById('out').textContent = Math.random(); }, 20), 0");
  await wait(600);
  assert.equal(slow.frames.length, 1);
  slow.close();
  await until(() => !r.hub.browserCdp.isBusy(), 'nobody to be watching');
  const before = view.frames.length;
  await wait(500);
  assert.equal(view.frames.length, before, 'nothing comes while the panel is hidden');
  view.say({ type: 'watch', on: true, width: 2560 });
  await until(() => view.frames.length > before + 3, 'the film to go on');
  await r.call('POST', '/api/browser/close');
  await until(() => view.last('page')?.running === false, 'the end of the page');
});

test('a photo of one part, or of the whole page, never shows in the live picture', { skip }, async (t) => {
  const r = await room(t);
  const view = await watch(r);
  await r.call('POST', '/api/browser/open', { url: r.shop.url });
  await until(() => view.last('page')?.title === 'Shop', 'the page');
  let seen, width, real; // the first picture may be a smaller one, and a slow computer takes its time for the sharp one
  await until(async () => { seen = await still(view); [width, ...real] = await small(r, view.frames.at(-1)); return width >= 2558; }, 'a page that stands still to be as sharp as the panel asked for');
  for (const y of [60, 120, 180, 240]) {
    const { body } = await r.call('POST', '/api/browser/inspect', { x: 60, y });
    assert.ok(body.cropDataUrl, 'the part itself is there');
    await wait(120);
  }
  assert.ok((await r.hub.browserCdp.screenshot({ fullPage: true })).bytes);
  const before = seen;
  seen = await still(view);
  for (const frame of view.frames.slice(before)) {
    const [, ...now] = await small(r, frame);
    const off = now.reduce((sum, value, i) => sum + Math.abs(value - real[i]), 0) / now.length;
    assert.ok(off < 2, `the owner saw the page as it was, all the time (${off.toFixed(1)} off)`);
  }
  await read(r, "document.getElementById('out').textContent = 'changed'");
  await until(() => view.frames.length > seen, 'the film to go on');
});

test('mouse, wheel, keys, text and lists work in the live page', { skip }, async (t) => {
  const r = await room(t);
  const view = await watch(r);
  await r.call('POST', '/api/browser/open', { url: r.shop.url });
  await still(view);
  view.click(60, 60);
  await until(() => read(r, "document.getElementById('out').textContent === 'bought'"), 'the click');
  view.click(60, 120);
  await until(() => view.last('field')?.typed, 'the field to be known');
  for (const down of [true, false]) view.say({ type: 'key', down, key: 'a', code: 'KeyA', keyCode: 65, text: down ? 'a' : '' });
  view.say({ type: 'text', text: 'ä 東京' });
  await until(() => read(r, "document.getElementById('name').value === 'aä 東京'"), 'the text');
  for (const down of [true, false]) view.say({ type: 'key', down, key: 'Backspace', code: 'Backspace', keyCode: 8 });
  await until(() => read(r, "document.getElementById('name').value === 'aä 東'"), 'Backspace');

  view.click(60, 240);
  const list = await until(() => view.last('list'), 'the choices');
  assert.deepEqual(list.options.map((option) => option.text), ['Small', 'Large']);
  view.say({ type: 'choose', index: 1 });
  await until(() => read(r, "document.getElementById('out').textContent === 'Large'"), 'the choice');

  view.say({ type: 'wheel', x: 300, y: 300, dx: 0, dy: 400 });
  await until(() => view.last('scroll')?.y > 0, 'the page to scroll');
  await r.call('POST', '/api/browser/open', { url: `${r.shop.url}/two` });
  await until(() => view.last('page')?.back, 'the way back');
  view.say({ type: 'go', to: 'back' });
  await until(() => read(r, "location.pathname === '/'"), 'the page before');
  await until(() => view.last('page')?.forward, 'the way forward');
});

test('what the owner types into a password field stays out of everything an AI can read', { skip }, async (t) => {
  const r = await room(t, { typingMs: 1, waitMs: 300 });
  const view = await watch(r);
  await r.call('POST', '/api/browser/open', { url: r.shop.url });
  await still(view);
  view.click(60, 180);
  await until(() => view.last('field')?.secret, 'the field');
  view.say({ type: 'text', text: 'hunter2-kyoto' });
  await until(() => read(r, "document.getElementById('pw').value === 'hunter2-kyoto'"), 'the password');
  view.say({ type: 'copy' });
  await until(() => view.last('copied'), 'the copy');
  // The owner stopped in the middle of it. No AI takes the focus away, until the page is handed back.
  await assert.rejects(() => r.asAI('hub_browser_type', { selector: '#name', text: 'x' }), /took over/);
  view.say({ type: 'give' });
  // "Show password" makes it a plain field, and a page may write it into its own HTML.
  await read(r, "document.getElementById('pw').setAttribute('value', 'hunter2-kyoto')");
  await r.asAI('hub_browser_snapshot');
  await read(r, "document.getElementById('pw').type = 'text'");
  const seen = [
    await r.asAI('hub_browser_snapshot'), view.got.slice(), await r.asAI('hub_browser_click', { selector: '#pw' }), await r.asAI('hub_browser_console'),
    (await r.call('POST', '/api/browser/inspect', { x: 60, y: 180 })).body, (await r.call('GET', '/api/browser/status')).body, view.got,
  ];
  assert.ok(!JSON.stringify(seen, (key, value) => (/base64|DataUrl/i.test(key) ? '' : value)).includes('hunter2'));

  // A form without method="post" puts it into the address, here under a name that says nothing.
  await r.call('POST', '/api/browser/open', { url: `${r.shop.url}/login` });
  view.click(60, 60);
  await until(() => view.last('field')?.secret, 'the field of the form');
  view.say({ type: 'text', text: 'hunter2-kyoto' });
  for (const down of [true, false]) view.say({ type: 'key', down, key: 'Enter', code: 'Enter', keyCode: 13, text: down ? '\r' : '' });
  await until(() => read(r, "location.search === '?p=hunter2-kyoto'"), 'the form to be sent');
  await until(async () => (await r.asAI('hub_browser_console')).network_errors?.length, 'the error');
  const after = JSON.stringify([await r.asAI('hub_browser_snapshot'), await r.asAI('hub_browser_console')]);
  assert.ok(after.includes('/login?p='));
  assert.ok(!after.includes('hunter2'));
  const sent = await r.call('POST', '/api/browser/send-to-chat', { channel: 'general', note: 'Look', includeScreenshot: false, wake: false });
  assert.equal(sent.status, 201);
  assert.ok(!JSON.stringify(sent.body).includes('hunter2'));
});

test('the owner sees where an AI works, takes over with a click and hands back', { skip }, async (t) => {
  const r = await room(t, { waitMs: 400, typingMs: 900, heldMs: 2_500 });
  const view = await watch(r);
  await r.asAI('hub_browser_open', { url: r.shop.url });
  await until(() => view.last('hands')?.agent === 'claude' && view.last('hands').who === 'ai', 'its name');
  await still(view);
  await r.asAI('hub_browser_click', { selector: '#b' });
  const mark = view.last('mark');
  assert.deepEqual([mark.agent, mark.kind, Math.round(mark.x), Math.round(mark.y)], ['claude', 'click', 190, 60]);
  assert.ok(await read(r, "document.getElementById('out').textContent === 'bought'"));
  await r.asAI('hub_browser_type', { selector: '#name', text: 'hello' });
  assert.equal(view.last('mark').kind, 'type');
  assert.ok(!JSON.stringify(view.got).includes('hello'), 'what is typed is not told');

  // The owner clicks while the AI is on its way to a field: nothing of it arrives.
  const late = assert.rejects(() => r.asAI('hub_browser_type', { selector: '#name', text: 'late', submit: true }), /took over/);
  await until(() => view.got.filter((message) => message.type === 'mark').length === 3, 'the mark to be on its way');
  view.click(60, 180);
  view.say({ type: 'text', text: 'mine' });
  await late;
  await until(() => read(r, "document.getElementById('pw').value === 'mine'"), 'what the owner typed');
  assert.equal(await read(r, "document.getElementById('name').value"), 'hello');
  await until(() => view.last('hands').who === 'you', 'the owner to have the page');
  await assert.rejects(() => r.asAI('hub_browser_click', { selector: '#b' }), /took over/);
  assert.ok(JSON.stringify(await r.asAI('hub_browser_snapshot')).includes('Buy'), 'reading still works');
  const waiting = r.asAI('hub_browser_type', { selector: '#name', text: 'back', clear: true });
  await until(() => view.last('hands').waiting, 'the AI to wait');
  view.say({ type: 'give' });
  await waiting;
  assert.equal(await read(r, "document.getElementById('name').value"), 'back');

  // Nobody touches the page for long: it is free again, also when the AI keeps asking.
  view.click(700, 500);
  const from = Date.now();
  await until(() => r.asAI('hub_browser_click', { selector: '#b' }).then(() => true, () => false), 'the AI to get the page');
  assert.ok(Date.now() - from < 5_000);

  // An AI that comes while the owner types waits for a moment of quiet.
  view.click(700, 500);
  await until(() => view.last('hands').who === 'you', 'the owner to have it');
  view.say({ type: 'give' });
  await until(() => view.last('hands').who === '', 'nobody to have it');
  view.click(700, 500);
  await wait(50);
  await r.asAI('hub_browser_click', { selector: '#b' }).catch(() => {});
  assert.ok(view.got.some((message) => message.type === 'hands' && message.who === 'you' && message.waiting));
  await until(() => view.last('hands').who === '', 'the quiet');
  await r.asAI('hub_browser_click', { selector: '#b' });

  // The panel closes: nobody holds the page any more.
  view.click(700, 500);
  await until(() => view.last('hands').who === 'you', 'the owner to have it again');
  view.close();
  await until(async () => (await r.asAI('hub_browser_click', { selector: '#b' }).catch(() => null))?.ok, 'the AI to go on');
});

test('no click, redirect, tab, frame, script or download leaves the pages that may be open', { skip }, async (t) => {
  const r = await room(t);
  const asked = [];
  r.hub.server.prependListener('request', (req) => asked.push(req.url));
  const view = await watch(r);
  const links = `${r.shop.url}/links`;
  await r.call('POST', '/api/browser/open', { url: links });
  await still(view);
  asked.length = 0;
  await until(() => read(r, "document.title === 'kept out'"), 'the script to be kept out');
  for (const [y, why] of [[60, 'blocked'], [120, 'blocked'], [180, 'blocked'], [300, 'download'], [360, 'blocked'], [420, 'remote']]) {
    const before = view.got.length;
    view.click(60, y);
    const refused = await until(() => view.got.slice(before).find((message) => message.type === 'refused'), `the link at ${y}`);
    assert.equal(refused.why, why, `the link at ${y}`);
    assert.equal(await read(r, 'location.href'), links, 'the page stays');
  }
  view.click(60, 480);
  await wait(300);
  assert.equal(await read(r, 'location.href'), links, 'no file');
  await assert.rejects(() => r.asAI('hub_browser_click', { x: 60, y: 60 }), (err) => err.status === 409 || /not opened/.test(err.message));
  view.say({ type: 'give' });
  await until(() => view.last('hands').who !== 'you', 'the AI to be free');
  await assert.rejects(() => r.asAI('hub_browser_click', { x: 60, y: 60 }), /was not opened/);
  assert.deepEqual(asked.filter((url) => !url.startsWith('/api/')), [], 'nothing reached the room');

  // An outside page may be opened by name. The page that is open before or after it gets no more than it had.
  const outside = r.shop.url.replace('localhost', 'out.localhost');
  await assert.rejects(() => r.asAI('hub_browser_open', { url: `${outside}/nothing`, allow_remote: true }), /still open/);
  assert.equal(await read(r, 'location.href'), links);
  await read(r, `location.href = '${outside}/two', 0`);
  await until(() => view.last('refused').url.startsWith(outside), 'the way out to be closed');
  await r.asAI('hub_browser_open', { url: `${outside}/two`, allow_remote: true });
  await r.asAI('hub_browser_open', { url: links });
  const said = view.got.length;
  await read(r, 'history.back(), 0');
  await until(() => view.got.slice(said).some((message) => message.type === 'refused'), 'the way back to be closed');
  assert.equal(await read(r, 'location.href'), links);

  view.click(60, 240);
  await until(() => read(r, "location.pathname === '/two'"), 'a new tab to open here');
  const tabs = async () => (await r.hub.browserCdp.send('Target.getTargets')).targetInfos.filter((target) => target.type === 'page').length;
  await until(async () => await tabs() === 1, 'the tab itself to be closed');
});

test('a page that asks something waits for the owner, or gets the harmless answer', { skip }, async (t) => {
  const r = await room(t, { typingMs: 1, askMs: 500 });
  const view = await watch(r);
  await r.call('POST', '/api/browser/open', { url: `${r.shop.url}/ask` });
  await still(view);
  view.click(60, 60);
  assert.equal((await until(() => view.last('dialog')?.kind && view.last('dialog'), 'the question')).message, 'Delete it?');
  await assert.rejects(() => r.asAI('hub_browser_snapshot'), /stands still until the owner answers/);
  view.say({ type: 'answer', ok: true });
  await until(() => read(r, "document.getElementById('out').textContent === 'true'").catch(() => false), 'the answer');
  // An AI is told, and does not stand still with the page when the owner looks away.
  const { page_asked: asked } = await r.asAI('hub_browser_click', { selector: '#b' });
  assert.match(asked, /Delete it\?.*Cancel/);
  assert.equal(await read(r, "document.getElementById('out').textContent"), 'false');
  view.close();
  await until(() => !r.hub.browserCdp.isBusy(), 'nobody to be watching');
  await r.asAI('hub_browser_click', { selector: '#b' });
  assert.equal(await read(r, "document.getElementById('out').textContent"), 'false');
  await r.hub.browserCdp.close();
  const left = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith(`agent-hub-cdp-${process.pid}-`));
  const files = () => left().map((name) => `${name}: ${fs.readdirSync(path.join(os.tmpdir(), name), { recursive: true }).slice(0, 12).join(' ')}`).join('\n');
  await until(() => !left().length, () => `the profiles to be gone\n${files()}`, 20_000);
});

test('an address may be short, and only pages of this computer open beside the chat', async () => {
  globalThis.navigator ??= { platform: '' };
  const { completeAddress, isLocalPage } = await import('../src/public/assets/browser-live.js');
  const table = { '': 'http://localhost:3000', 3000: 'http://localhost:3000', ':5173/admin': 'http://localhost:5173/admin', localhost: 'http://localhost', '127.0.0.1:80': 'http://127.0.0.1:80', 'https://a.test/x': 'https://a.test/x' };
  for (const [typed, address] of Object.entries(table)) assert.equal(completeAddress(typed), address);
  const own = { hostname: '127.0.0.1', port: '18790' };
  for (const href of ['http://localhost:5173/', 'http://127.0.0.1:3000/a', 'http://[::1]:8000/']) assert.ok(isLocalPage(href, own), href);
  for (const href of ['http://localhost:18790/#general', 'https://example.com/', 'http://localhost.example.com/', 'http://shop.localhost:3000/', 'file:///C:/a.html', 'javascript:alert(1)', 'nonsense']) assert.ok(!isLocalPage(href, own), href);
  assert.equal(renderBrowserInspectorPane({ mode: 'interact', live: true }), '', 'a live page needs no form to type into it');
  assert.match(renderBrowserInspectorPane({ mode: 'inspect', live: true }), /browser-hint-text/);
});

test('dev servers on this computer are found, and only pages', async (t) => {
  const shop = await site(t, 1);
  const api = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}'));
  await new Promise((resolve) => { api.listen(0, '127.0.0.1', resolve); });
  t.after(() => { api.closeAllConnections(); api.close(); });
  const screens = [`Local: http://localhost:${shop.port}/\nApi: http://127.0.0.1:${api.address().port}`];
  assert.deepEqual(await findSites({ screens, ports: [] }), [{ url: `http://localhost:${shop.port}/`, title: 'Shop' }]);
  assert.deepEqual(await findSites({ screens, ports: [], blockedPorts: [shop.port] }), []);
});
