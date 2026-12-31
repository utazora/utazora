// The page in the browser panel, live: its picture goes out, the owner's mouse and keys go in, and both can see where an AI works.
//
// Whoever holds this can use every page on this computer, so the rules are those of the terminals: only the owner's own
// signed-in page, on this computer, or on other devices after the owner allowed that here. Where a page may lead is
// decided in browser-cdp.mjs, for every way of getting there. What the owner types is passed on and kept nowhere.
import http from 'node:http';
import net from 'node:net';
import { SECRET_FIELD_HELPER } from './browser-cdp.mjs';
import { statusError } from './db.mjs';
import { canUpgrade, sameOrigin } from './pty-terminals.mjs';
import { acceptWebSocket, isWebSocketRequest, refuseWebSocket } from './ws.mjs';

const STREAM_PATH = '/api/browser/live/stream';
const OWNER_ONLY = 'The live page is only for the owner in the web UI';
const HERE_ONLY = 'The live page opens only on the computer running Utazora. The owner can allow other devices there, in Settings under Connections';
const TAKEN = 'The owner took over this page. Reading it still works. Wait until they hand it back, or ask them what they need.';

const MAX_MESSAGE = 1_048_576;
const FRAME_MS = [50, 100]; // Chromium sends two pictures before it waits for an answer: up to 40 a second, and half of that for the largest.
const QUALITY = 85;
const CHECK_MS = 150;
const FIRST_FRAME_MS = 2_000;
const TRAVEL_MS = 260; // The mark arrives before the click does.
const WORKING_MS = 20_000; // An AI thinks between two steps. For this long the page still counts as its own.
const HELD_MS = 120_000; // Nobody touches the page for this long: then it is free again.
const WAIT_MS = 45_000;
const TYPING_MS = 6_000; // An AI that comes while the owner is busy in the page waits until this much quiet.
const ASK_MS = 8_000; // A page that asks an AI something waits this long for the owner.
const DEV_PORTS = [1313, 3000, 3001, 3002, 4000, 4173, 4200, 4321, 5000, 5173, 5174, 5500, 6006, 8000, 8080, 8081, 8787, 8888];
const LOCAL_ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?::(\d{2,5}))?/g;

const between = (value, least, most) => Math.min(Math.max(Number(value) || 0, least), most);
const text = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '');

// Questions to the page

/** The element at a point, also inside open shadow roots and frames of the same site. */
const AT_POINT = `
  const find = (x, y) => {
    let root = document, left = 0, top = 0, el = null;
    for (;;) {
      const next = root.elementFromPoint(x - left, y - top);
      if (!next || next === el) return { el, left, top };
      el = next;
      if (el.shadowRoot) { root = el.shadowRoot; continue; }
      let inside = null;
      try { inside = el.tagName === 'IFRAME' ? el.contentDocument : null; } catch {}
      if (!inside) return { el, left, top };
      const box = el.getBoundingClientRect();
      left += box.left + el.clientLeft; top += box.top + el.clientTop; root = inside;
    }
  };
  const boxOf = ({ el, left, top }) => { const r = el.getBoundingClientRect(); return { x: r.left + left, y: r.top + top, width: r.width, height: r.height }; };`;
const FOCUSED = `
  let el = document.activeElement;
  for (;;) {
    let next = null;
    try { next = el?.shadowRoot?.activeElement || (el?.tagName === 'IFRAME' && el.contentDocument?.activeElement); } catch {}
    if (!next) break;
    el = next;
  }`;
const LIST = "Symbol.for('ahub.list')";

/** A list opens in a window of its own that is not in the picture, so the panel shows its choices. */
const openList = (x, y) => `/* ahub:list */ (() => {${AT_POINT}
  const at = find(${x}, ${y}), list = at.el?.closest?.('select');
  if (!list || list.disabled || list.multiple || list.size > 1) return null;
  at.el = list; list.focus(); window[${LIST}] = list;
  return { box: boxOf(at), index: list.selectedIndex, options: [...list.options].slice(0, 500).map((o) => ({
    text: o.label.slice(0, 200), off: o.disabled || Boolean(o.parentElement.disabled), group: o.parentElement.label || '',
  })) };
})()`;
const chooseFrom = (index) => `/* ahub:choose */ (() => {
  const list = window[${LIST}];
  if (!list?.isConnected || !list.options[${index}] || list.selectedIndex === ${index}) return;
  list.selectedIndex = ${index};
  for (const type of ['input', 'change']) list.dispatchEvent(new Event(type, { bubbles: true }));
})()`;
const POINTER = (x, y) => `/* ahub:pointer */ (() => {${AT_POINT}
  const { el } = find(${x}, ${y});
  if (!el) return 'default';
  const own = getComputedStyle(el).cursor.split(',').pop().trim();
  if (own !== 'auto') return own;
  const typed = el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/.test(el.type));
  return typed || [...el.childNodes].some((node) => node.nodeType === 3 && node.nodeValue.trim()) ? 'text' : 'default';
})()`;
const OUTLINE = (x, y) => `/* ahub:outline */ (() => { const el = document.elementFromPoint(${x}, ${y}); if (!el) return null;
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`;
const FIELD = `/* ahub:field */ (() => {${SECRET_FIELD_HELPER}${FOCUSED}
  const typed = Boolean(el) && (el.isContentEditable || el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|range|color|file|image)$/.test(el.type)));
  const secret = typed && isSecret(el);
  return { typed, secret, name: secret ? el.name : '', filled: Boolean(el?.value), kind: typed ? el.inputMode || el.type || '' : '' };
})()`;
const SELECTED = `/* ahub:selected */ (() => {${SECRET_FIELD_HELPER}${FOCUSED}
  if (isSecret(el)) return '';
  if (typeof el?.value === 'string' && typeof el.selectionStart === 'number') return el.value.slice(el.selectionStart, el.selectionEnd);
  return String((el?.ownerDocument || document).getSelection() || '');
})()`;

/** How wide a JPEG is. Its size stands in the first of the frame headers (C0 to C3). */
const widthOf = (jpeg) => {
  for (let i = 2; i + 9 < jpeg.length; i += 2 + jpeg.readUInt16BE(i + 2)) if (jpeg[i + 1] >= 0xc0 && jpeg[i + 1] <= 0xc3) return jpeg.readUInt16BE(i + 7);
  return 0;
};

// Dev servers

const listens = (port, host) => new Promise((resolve) => {
  const socket = net.connect({ port, host });
  const done = (yes) => { clearTimeout(timer); socket.destroy(); resolve(yes); };
  // Windows takes two seconds to say that nobody is there.
  const timer = setTimeout(done, 250, false);
  socket.on('connect', () => done(true)).on('error', () => done(false));
});

/** The title of the page at an address, or null when it is no page. */
const pageAt = (url) => new Promise((resolve) => {
  const req = http.get(url, { headers: { Accept: 'text/html' }, timeout: 1_500 }, (res) => {
    const moved = res.statusCode >= 300 && res.statusCode < 400;
    if (!moved && !/html/.test(res.headers['content-type'] || '')) { req.destroy(); return resolve(null); }
    let html = '';
    const done = () => { resolve({ url, title: (/<title[^>]*>([^<]*)/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 80) }); req.destroy(); };
    res.setEncoding('utf8').on('data', (part) => { html += part; if (html.length > 65_536) done(); }).on('end', done).on('error', done);
    return undefined;
  });
  req.on('timeout', () => req.destroy()).on('error', () => resolve(null));
});

/** Pages that run on this computer now: the usual ports of dev servers, and the addresses the open terminals show. */
export async function findSites({ screens = [], blockedPorts = [], ports = DEV_PORTS } = {}) {
  const shown = screens.flatMap((screen) => [...screen.matchAll(LOCAL_ADDRESS)].map((match) => Number(match[1]))).filter(Boolean);
  const wanted = [...new Set([...shown.reverse(), ...ports])].slice(0, 40).filter((port) => !blockedPorts.includes(port));
  const pages = await Promise.all(wanted.map(async (port) => {
    const there = await Promise.all([listens(port, '127.0.0.1'), listens(port, '::1')]);
    return there.includes(true) ? pageAt(`http://localhost:${port}/`) : null;
  }));
  return pages.filter(Boolean).slice(0, 8);
}

/**
 * @param {object} options
 * @param {ReturnType<import('./browser-cdp.mjs').createBrowserCdpManager>} options.browser
 * @param {(req: object) => boolean} options.isOwnerPage Signed in as the owner in the web UI, not with a token.
 * @param {(req: object) => boolean} options.isLocal Straight from this computer.
 * @param {{ read(): boolean, write(on: boolean): void }} options.remote Whether the owner allows other devices.
 * @param {() => string[]} [options.screens] What the open terminals show.
 * @param {() => number[]} [options.blockedPorts] Ports that are no dev server, such as the room's own.
 * @param {(state: { running: boolean, agent: string }) => void} [options.onChange] A page opened or closed, or an AI began or stopped using it.
 */
export function createBrowserLive({
  browser, isOwnerPage, isLocal, remote, screens = () => [], blockedPorts = () => [], onChange = () => {},
  upgradable = canUpgrade(), waitMs = WAIT_MS, workingMs = WORKING_MS, heldMs = HELD_MS, typingMs = TYPING_MS, askMs = ASK_MS,
}) {
  const viewers = new Set();
  let closed = false;
  let picture = null; // The newest one. An older one that nobody saw yet is gone.
  let data = '';
  let scroll = [0, 0];
  let casting = 0; // The width it was asked for.
  let owed = []; // Chromium wants an answer to each picture and stops when too many are open.
  let settled = 0; // Pictures up to this number were seen, or came too late to be.
  let count = 0;
  let answered = 0;
  let answerTimer = null;
  let checkTimer = null;
  let firstFrameTimer = null;
  let checked = 0;
  let sharpened = 0; // How often a sharper one was asked for.
  let posing = 0; // A part of the page is being photographed, so the picture shows the wrong size.
  let posed = false;
  let poseTimer = null;
  let infoTimer = null;
  let loading = false;
  let dialog = null;
  let dialogTimer = null;
  let told = '';
  let ai = null; // The one that works in the page now.
  let held = null; // The owner took it from this one.
  let touched = 0;
  let quietTimer = null;
  let sites = null;

  const running = () => Boolean(browser.status().running);
  const watched = () => [...viewers].some((viewer) => viewer.on);
  const tell = (message) => { for (const viewer of viewers) viewer.socket.send(JSON.stringify(message)); };
  const quietly = (promise) => Promise.resolve(promise).catch(() => {}); // The page may be gone by now.

  // The picture

  const pace = () => {
    const { width, height } = browser.status().viewport;
    return between((casting * casting * height) / width / 40_000, ...FRAME_MS);
  };
  const settle = (number) => {
    settled = Math.max(settled, number);
    if (answerTimer || !(owed[0]?.number <= settled)) return;
    answerTimer = setTimeout(() => {
      answerTimer = null;
      answered = Date.now();
      // With this many open, Chromium may have left out the last change of a page that now stands still. One look tells.
      if (owed.length > 1 && checked !== count) {
        checked = count;
        clearTimeout(checkTimer);
        checkTimer = setTimeout(() => film({ again: true }), CHECK_MS);
      }
      while (owed[0]?.number <= settled) quietly(browser.send('Page.screencastFrameAck', { sessionId: owed.shift().sessionId }));
    }, Math.max(0, pace() - (Date.now() - answered)));
  };
  const show = (viewer) => {
    if (!viewer.on || viewer.busy || !picture || viewer.seen === count) return;
    if (viewer.scroll !== scroll) viewer.socket.send(JSON.stringify({ type: 'scroll', x: scroll[0], y: scroll[1] }));
    Object.assign(viewer, { busy: true, seen: count, scroll });
    viewer.socket.send(picture);
  };
  const receivePicture = ({ data: next, sessionId, metadata = {} }) => {
    clearTimeout(checkTimer);
    if (posed) return void quietly(browser.send('Page.screencastFrameAck', { sessionId }));
    clearTimeout(firstFrameTimer);
    const { scrollOffsetX: x = 0, scrollOffsetY: y = 0 } = metadata;
    const scrolled = x !== scroll[0] || y !== scroll[1];
    // The same picture again, for example after a screenshot. Nobody needs it.
    const same = next === data && !scrolled;
    if (!same) count += 1;
    owed.push({ number: count, sessionId });
    if (same) return settle(settled);
    if (scrolled) scroll = [x, y];
    data = next;
    picture = Buffer.from(next, 'base64');
    for (const viewer of viewers) show(viewer);
    // Chromium often begins with a smaller picture. If nothing moves after it, the page would stay blurred.
    if (widthOf(picture) >= casting - 2) sharpened = 0;
    else if (sharpened < 3) {
      sharpened += 1;
      checkTimer = setTimeout(() => film({ again: true }), CHECK_MS);
    }
    return undefined;
  };
  /** Pictures are made only while somebody looks, and no larger than they are shown. */
  const film = ({ again = false, retry = true } = {}) => {
    const { width: page } = browser.status().viewport;
    const wanted = running() ? [...viewers].filter((viewer) => viewer.on).map((viewer) => between(viewer.width, page, page * 2)) : [];
    const width = Math.round(Math.max(0, ...wanted));
    if (width === casting && !again) return;
    clearTimeout(firstFrameTimer);
    // Only a fresh start gives a picture at once, in the new size.
    if (casting && running()) quietly(browser.send('Page.stopScreencast'));
    if (width) quietly(browser.send('Page.startScreencast', { format: 'jpeg', quality: QUALITY, maxWidth: width, maxHeight: width * 4 }));
    // Chromium can accept the request before navigation and never send a picture. Try once more.
    if (width && !picture && !posed && retry) {
      firstFrameTimer = setTimeout(() => film({ again: true, retry: false }), FIRST_FRAME_MS);
    }
    casting = width;
    owed = [];
    if (!width) [picture, data] = [null, ''];
  };

  /** The pictures of a photo come late, some after it is done. Then a fresh start shows the page as it is. */
  const pose = (on) => {
    clearTimeout(firstFrameTimer);
    clearTimeout(poseTimer);
    posing = Math.max(0, posing + (on ? 1 : -1));
    if (on) posed = true;
    if (!posing) poseTimer = setTimeout(() => { posed = false; film({ again: true }); }, CHECK_MS);
  };

  // What the panel says about the page

  const info = async () => {
    clearTimeout(infoTimer);
    infoTimer = null;
    const { url, title, viewport, consoleErrorCount, networkErrorCount } = browser.status();
    const open = running() && Boolean(url);
    const state = { running: open, agent: ai?.agent || '' };
    if (JSON.stringify(state) !== told) {
      told = JSON.stringify(state);
      onChange(state);
    }
    if (!viewers.size) return;
    const near = open ? await browser.history().catch(() => null) : null;
    tell({
      type: 'page', running: open, agent: state.agent, url, title: near?.title || title, viewport, loading: open && loading,
      back: Boolean(near?.back), forward: Boolean(near?.forward), errors: consoleErrorCount + networkErrorCount,
    });
  };
  const infoSoon = () => { infoTimer ||= setTimeout(info, 60); };

  // Whose hands are on it

  const hands = () => (held ? { type: 'hands', who: 'you', agent: held.agent, waiting: held.waiting > 0 } : { type: 'hands', who: ai ? 'ai' : '', agent: ai?.agent || '' });
  const changed = () => { tell(hands()); infoSoon(); };
  /** The owner is typing, or stopped in the middle of a password. */
  const ownerBusy = async () => {
    const quiet = Date.now() - touched;
    if (!viewers.size || quiet >= heldMs) return false;
    if (quiet < typingMs) return true;
    const field = await browser.evaluate(FIELD).catch(() => null);
    return Boolean(field?.secret && field.filled);
  };
  const rest = () => {
    clearTimeout(quietTimer);
    if (held) {
      const mine = held;
      quietTimer = setTimeout(async () => {
        const busy = mine.brief && await ownerBusy();
        if (held === mine) (busy ? rest : release)();
      }, mine.brief ? typingMs : heldMs);
    } else if (ai) {
      quietTimer = setTimeout(() => { ai = null; changed(); }, workingMs);
    }
    quietTimer?.unref?.();
  };
  function release() {
    if (!held) return;
    const { free } = held;
    held = null;
    free();
    rest();
    changed();
  }
  /** The owner clicked or typed. An AI that was working in the page steps back. */
  const touch = () => {
    touched = Date.now();
    if (held) return rest();
    return ai && hold(ai.agent);
  };
  const hold = (agent, brief = false) => {
    held = { agent, brief, waiting: 0 };
    held.freed = new Promise((resolve) => { held.free = resolve; });
    ai = null;
    rest();
    changed();
  };
  const permit = async (agent) => {
    if (!agent) return;
    if (!held && !ai && await ownerBusy() && !held) hold(agent, true);
    if (!held) return void begin(agent);
    const mine = held;
    mine.waiting += 1;
    mine.agent = agent;
    changed();
    let timer;
    await Promise.race([mine.freed, new Promise((resolve) => { timer = setTimeout(resolve, waitMs); })]);
    clearTimeout(timer);
    if (held !== mine) return void begin(agent);
    mine.waiting -= 1;
    changed();
    throw statusError(409, TAKEN);
  };
  const begin = (agent) => {
    if (held) return;
    const news = ai?.agent !== agent;
    ai = { agent };
    rest();
    if (news) changed();
  };
  const mark = async (agent, { kind, x, y, from }) => {
    if (!agent || held) return;
    begin(agent);
    if (!watched() || !Number.isFinite(x) || !Number.isFinite(y)) return;
    tell({ type: 'mark', agent, kind, x, y, from });
    await new Promise((resolve) => { setTimeout(resolve, TRAVEL_MS); });
  };

  /** What an AI does goes in as one piece between what the owner does, and not at all once the owner took over. */
  const turn = (agent, run = () => {}) => new Promise((resolve, reject) => {
    if (!agent) touch();
    queue = queue.then(() => {
      if (agent && held) throw statusError(409, TAKEN);
      return run();
    }).then(resolve, reject);
  });

  // From the browser

  const event = (method, p) => {
    switch (method) {
      case 'Page.screencastFrame':
        return receivePicture(p);
      case 'Page.frameStartedLoading':
      case 'Page.frameStoppedLoading':
      case 'Page.loadEventFired':
        loading = method === 'Page.frameStartedLoading';
        return infoSoon();
      case 'Page.frameNavigated':
        if (!p.frame?.parentId) {
          sharpened = 0;
          tell({ type: 'moved' });
        }
        return infoSoon();
      case 'Page.navigatedWithinDocument':
      case 'Runtime.exceptionThrown':
      case 'Runtime.consoleAPICalled':
      case 'Network.loadingFailed':
      case 'Network.responseReceived':
        if (method === 'Runtime.consoleAPICalled' && !['error', 'assert'].includes(p.type)) return undefined;
        if (method === 'Network.responseReceived' && !(p.response?.status >= 400)) return undefined;
        return infoSoon();
      case 'Page.javascriptDialogOpening':
        if (!watched() || p.type === 'beforeunload') return undefined;
        dialog = { type: 'dialog', kind: p.type, url: text(p.url, 2_000), message: text(p.message, 2_000), value: text(p.defaultPrompt, 2_000) };
        if (ai) dialogTimer = setTimeout(browser.passDialog, askMs);
        return tell(dialog);
      case 'Page.javascriptDialogClosed':
        clearTimeout(dialogTimer);
        dialog = null;
        return tell({ type: 'dialog' });
      case 'Page.fileChooserOpened':
        return tell({ type: 'refused', why: 'files', url: '' });
      case 'room.posing':
        return pose(p.on);
      case 'room.refused':
        return tell({ type: 'refused', why: p.why, url: p.url });
      case 'room.resized':
        film({ again: true });
        return infoSoon();
      case 'room.connected':
      case 'room.closed':
        clearTimeout(firstFrameTimer);
        [casting, loading, dialog, picture, data, owed] = [0, false, null, null, '', []];
        if (method === 'room.connected') film();
        else {
          ai = null;
          release();
        }
        return infoSoon();
      default:
        return undefined;
    }
  };
  browser.setLive({ event, watched, permit, mark, turn });

  // From a page of the owner

  const dispatchMouse = (type, { x, y, held: modifiers }, more = {}) =>
    browser.send('Input.dispatchMouseEvent', { type, x, y, modifiers, button: 'none', ...more });
  let moving = false;
  let nextMove = null;
  const move = async (at, viewer) => {
    if (moving) { nextMove = at; return; }
    moving = true;
    await quietly(dispatchMouse('mouseMoved', at, { button: at.button, buttons: at.buttons }));
    if (Date.now() - viewer.pointed > 120) {
      viewer.pointed = Date.now();
      const shape = await browser.evaluate(POINTER(at.x, at.y)).catch(() => '');
      if (shape && shape !== viewer.shape) viewer.socket.send(JSON.stringify({ type: 'pointer', shape: viewer.shape = text(shape, 20) }));
    }
    moving = false;
    if (nextMove) { const next = nextMove; nextMove = null; move(next, viewer); }
  };
  const press = async (at, viewer) => {
    nextMove = null;
    if (at.button === 'left') {
      const list = await browser.evaluate(openList(at.x, at.y)).catch(() => null);
      if (list) { viewer.skipUp = true; return viewer.socket.send(JSON.stringify({ type: 'list', ...list })); }
    }
    await dispatchMouse('mouseMoved', at);
    return dispatchMouse('mousePressed', at, { button: at.button, clickCount: at.clicks });
  };
  const sayField = async (viewer) => {
    const field = await browser.evaluate(FIELD).catch(() => null);
    if (!field) return;
    browser.keepSecret(field.name);
    viewer.socket.send(JSON.stringify({ type: 'field', typed: field.typed, secret: field.secret, kind: field.kind }));
  };
  const key = ({ down, key: name, code, keyCode, location, held: modifiers, repeat, text: typed }) => browser.send('Input.dispatchKeyEvent', {
    type: down ? (typed ? 'keyDown' : 'rawKeyDown') : 'keyUp', key: text(name, 40), code: text(code, 40),
    windowsVirtualKeyCode: between(keyCode, 0, 255), nativeVirtualKeyCode: between(keyCode, 0, 255),
    location: between(location, 0, 3), modifiers: between(modifiers, 0, 15), autoRepeat: repeat === true,
    ...(down && typed ? { text: text(typed, 8), unmodifiedText: text(typed, 8) } : {}),
    ...(down && process.platform === 'darwin' && (modifiers & 4) ? { commands: MAC_COMMANDS[String(name).toLowerCase()]?.(modifiers) || [] } : {}),
  });

  /** One after the other, so a key never overtakes the click before it. */
  let queue = Promise.resolve();
  let queued = 0;
  const inTurn = (run) => {
    if (queued > 500) return; // A page that hangs. What is typed into it now would only surprise later.
    queued += 1;
    queue = queue.then(run).catch(() => {}).then(() => { queued -= 1; });
  };

  const receive = (viewer, message) => {
    const { type } = message;
    if (type === 'watch') {
      Object.assign(viewer, { on: message.on === true, width: between(message.width, 1, 8_000), busy: false, seen: 0 });
      film();
      if (!watched()) browser.passDialog();
      return show(viewer);
    }
    if (type === 'drawn') {
      viewer.busy = false;
      settle(viewer.seen);
      return show(viewer);
    }
    if (type === 'give') {
      touched = 0;
      return release();
    }
    if (!running()) return undefined;
    const { width, height } = browser.status().viewport;
    const at = {
      x: between(message.x, 0, width), y: between(message.y, 0, height), held: between(message.held, 0, 15),
      button: ['left', 'middle', 'right'][message.button] || 'none', buttons: between(message.buttons, 0, 7), clicks: between(message.clicks, 1, 3),
    };
    switch (type) {
      case 'move':
        return void move(at, viewer);
      case 'down':
        touch();
        return inTurn(() => press(at, viewer));
      case 'up':
        return inTurn(async () => {
          if (viewer.skipUp) { viewer.skipUp = false; return; }
          await dispatchMouse('mouseReleased', at, { button: at.button, clickCount: at.clicks });
          await sayField(viewer);
        });
      case 'wheel':
        return void quietly(dispatchMouse('mouseWheel', at, { deltaX: between(message.dx, -4_000, 4_000), deltaY: between(message.dy, -4_000, 4_000) }));
      case 'key':
        if (message.down) touch();
        return inTurn(async () => {
          await key(message);
          if (!message.down && message.key === 'Tab') await sayField(viewer);
        });
      case 'text':
        touch();
        return inTurn(() => browser.send('Input.insertText', { text: text(message.text, MAX_MESSAGE) }));
      case 'copy':
        return inTurn(async () => {
          const chosen = await browser.evaluate(SELECTED);
          viewer.socket.send(JSON.stringify({ type: 'copied', text: text(chosen, MAX_MESSAGE) }));
          if (chosen && message.cut === true) for (const down of [true, false]) await key({ down, key: 'Delete', code: 'Delete', keyCode: 46 });
        });
      case 'choose':
        return inTurn(() => browser.evaluate(chooseFrom(Math.round(between(message.index, 0, 499)))));
      case 'outline':
        return void quietly(browser.evaluate(OUTLINE(at.x, at.y)).then((box) => viewer.socket.send(JSON.stringify({ type: 'outline', box }))));
      case 'go':
        if (!['back', 'forward', 'reload'].includes(message.to)) return undefined;
        touch();
        return void quietly(browser.go(message.to));
      case 'size':
        return void quietly(browser.resize(message));
      case 'answer':
        return dialog && void quietly(browser.send('Page.handleJavaScriptDialog', { accept: message.ok === true, promptText: text(message.text, 2_000) }));
      default:
        return undefined;
    }
  };

  const mayUse = (req) => isLocal(req) || remote.read();
  /** Why this request gets no live page: '' means it does. */
  const missing = (req) => (!upgradable ? 'node' : !mayUse(req) ? 'remote' : '');

  return {
    /** The older way in, one picture for each click, follows the same rule. */
    requireUse(req) { if (!mayUse(req)) throw statusError(403, HERE_ONLY); },
    wantsUpgrade: (req) => isWebSocketRequest(req) && String(req.url).split('?')[0] === STREAM_PATH,

    /** The caller checked the Host. */
    handleUpgrade(req, socket, head) {
      if (!sameOrigin(req)) return refuseWebSocket(socket, 403, 'Cross-origin request rejected');
      if (!isOwnerPage(req)) return refuseWebSocket(socket, 403, OWNER_ONLY);
      if (missing(req)) return refuseWebSocket(socket, 403, HERE_ONLY);
      if (closed) return refuseWebSocket(socket, 503, 'Utazora is closing');
      const viewer = { on: false, width: 0, busy: false, seen: 0, scroll: null, pointed: 0, shape: '', skipUp: false, local: isLocal(req), socket: null };
      viewer.socket = acceptWebSocket(req, socket, head, {
        maxBytes: MAX_MESSAGE * 2,
        onMessage: (raw) => {
          // The owner may have signed out or switched other devices off since.
          if (!isOwnerPage(req) || missing(req)) return viewer.socket.close(1008, 'not allowed');
          let message;
          try {
            message = JSON.parse(raw);
          } catch {
            return viewer.socket.close(1007);
          }
          if (message && typeof message === 'object') receive(viewer, message);
          return undefined;
        },
        onClose: () => {
          viewers.delete(viewer);
          film();
          if (!watched()) browser.passDialog();
          if (!viewers.size) release();
        },
      });
      if (!viewer.socket) return undefined;
      viewers.add(viewer);
      viewer.socket.send(JSON.stringify(hands()));
      if (dialog) viewer.socket.send(JSON.stringify(dialog));
      return void info();
    },

    async handleHttp(c, readBody) {
      const { method, pathname, req } = c;
      if (!isOwnerPage(req)) throw statusError(403, OWNER_ONLY);
      const reason = missing(req);
      if (method === 'GET' && pathname === '/api/browser/live') {
        return { ok: true, reason, local: isLocal(req), remote: remote.read(), running: running() && Boolean(browser.status().url), agent: ai?.agent || '' };
      }
      if (method === 'PUT' && pathname === '/api/browser/live/remote') {
        if (!isLocal(req)) throw statusError(403, 'Only the computer running Utazora can change this');
        const on = (await readBody(req)).on === true;
        remote.write(on);
        if (!on) for (const viewer of [...viewers]) if (!viewer.local) viewer.socket.close(1008, 'not allowed');
        return { ok: true, remote: on };
      }
      if (method === 'GET' && pathname === '/api/browser/live/sites') {
        if (reason) throw statusError(403, HERE_ONLY);
        if (!sites || Date.now() - sites.at > 4_000) sites = { at: Date.now(), found: findSites({ screens: screens(), blockedPorts: blockedPorts() }) };
        return { ok: true, sites: await sites.found };
      }
      throw statusError(404, 'Not found');
    },

    shutdown() {
      closed = true;
      for (const viewer of [...viewers]) viewer.socket.close(1001, 'closing');
      for (const timer of [answerTimer, checkTimer, firstFrameTimer, poseTimer, infoTimer, quietTimer, dialogTimer]) clearTimeout(timer);
      release();
    },
  };
}

const MAC_COMMANDS = { a: () => ['selectAll'], z: (held) => [held & 8 ? 'redo' : 'undo'] };
