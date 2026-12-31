import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createBrowserLive } from '../src/browser-live.mjs';

function panel(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [];
  const pictures = [];
  let event;
  const browser = {
    status: () => ({ running: true, viewport: { width: 800, height: 600 } }),
    setLive(live) { event = live.event; },
    send(method, params) { calls.push([method, params]); },
    passDialog() {},
  };
  const live = createBrowserLive({ browser, isOwnerPage: () => true, isLocal: () => true, upgradable: true });
  t.after(() => live.shutdown());
  const socket = Object.assign(new EventEmitter(), {
    setTimeout() {}, setNoDelay() {}, end() {}, destroy() {},
    write(frame) { if (frame[0] === 0x82) pictures.push(frame.subarray(2)); },
  });
  const headers = { host: 'localhost', origin: 'http://localhost', upgrade: 'websocket',
    'sec-websocket-version': '13', 'sec-websocket-key': Buffer.alloc(16).toString('base64') };
  live.handleUpgrade({ method: 'GET', headers }, socket, Buffer.alloc(0));
  const watch = (on) => {
    const body = Buffer.from(JSON.stringify({ type: 'watch', on, width: 800 }));
    socket.emit('data', Buffer.concat([Buffer.from([0x81, 0x80 | body.length, 0, 0, 0, 0]), body]));
  };
  watch(true);
  return { calls, pictures, event, watch, socket };
}

const jpeg = Buffer.from('ffd8ffc00011080258032003', 'hex');
const frame = { data: jpeg.toString('base64'), sessionId: 1 };

test('a silent screencast gets one fresh start at the same size and can still deliver a picture', (t) => {
  const { calls, pictures, event } = panel(t);
  assert.equal(calls[0][0], 'Page.startScreencast');
  t.mock.timers.tick(2_000);
  assert.deepEqual(calls, [calls[0], ['Page.stopScreencast', undefined], calls[0]]);
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 3);
  event('Page.screencastFrame', frame);
  assert.deepEqual(pictures, [jpeg]);
});

test('a picture arriving normally leaves a still page alone', (t) => {
  const { calls, event } = panel(t);
  event('Page.screencastFrame', frame);
  t.mock.timers.tick(60_000);
  assert.equal(calls.length, 1);
});

for (const action of ['unwatch', 'disconnect', 'room.closed', 'room.connected', 'room.resized']) {
  test(`the first picture deadline is cancelled on ${action}`, (t) => {
    const { calls, event, watch, socket } = panel(t);
    t.mock.timers.tick(1_000);
    if (action === 'unwatch') watch(false);
    else if (action === 'disconnect') socket.emit('close');
    else event(action, {});
    const before = calls.length;
    t.mock.timers.tick(1_000);
    assert.equal(calls.length, before);
    t.mock.timers.tick(1_000);
    const replaced = action === 'room.connected' || action === 'room.resized';
    assert.equal(calls.length, before + (replaced ? 2 : 0));
  });
}

test('a screenshot suspends recovery and its pictures stay out of the viewer', (t) => {
  const { calls, event, pictures } = panel(t);
  event('room.posing', { on: true });
  t.mock.timers.tick(2_000);
  assert.equal(calls.length, 1);
  event('Page.screencastFrame', frame);
  assert.deepEqual(pictures, []);
  assert.equal(calls.at(-1)[0], 'Page.screencastFrameAck');
  event('room.posing', { on: false });
  t.mock.timers.tick(150);
  assert.equal(calls.length, 4);
  t.mock.timers.tick(2_000);
  assert.equal(calls.length, 6);
});
