// The live page in the browser panel: draws its pictures, passes on mouse, touch and keys, and shows where an AI works.
// The panel around it, with the address, the tools and what goes to the chat, is in app.js.
import { showToast } from './api.js';
import { escHtml } from './escape.js';
import { t } from './i18n.js';
import { agentHueClass } from './mentions.js';
import { typedBetween } from './term-input.js';

const isMac = /mac|iphone|ipad/i.test(navigator.platform);
const isTouch = () => matchMedia('(pointer: coarse)').matches;
const NOTICE_MS = 9_000;

/** `3000`, `:5173/admin` or `localhost` as an address. */
export function completeAddress(raw) {
  const typed = String(raw || '').trim();
  if (!typed) return 'http://localhost:3000';
  if (/^:?\d{2,5}(?=$|[/?#])/.test(typed)) return `http://localhost:${typed.replace(/^:/, '')}`;
  return /^https?:\/\//i.test(typed) ? typed : `http://${typed}`;
}

/** An address of this computer, other than the room itself. */
export function isLocalPage(href, own = location) {
  let url;
  try { url = new URL(href); } catch { return false; }
  if (!/^https?:$/.test(url.protocol) || !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(url.hostname)) return false;
  return (url.port || '80') !== (own.port || '80') || !/^(localhost|127\.|\[::1\])/.test(own.hostname);
}

const held = (event) => (event.altKey ? 1 : 0) | (event.ctrlKey ? 2 : 0) | (event.metaKey ? 4 : 0) | (event.shiftKey ? 8 : 0);
const el = (tag, cls, html = '') => Object.assign(document.createElement(tag), { className: cls, innerHTML: html });

/**
 * @param {object} panel
 * @param {HTMLElement} panel.stage Around the picture. What lies over the page is put in here.
 * @param {HTMLCanvasElement} panel.canvas
 * @param {(path: string) => Promise<object>} panel.call
 * @param {() => string} panel.mode 'interact' is using the page, 'inspect' is pointing at something in it.
 * @param {(id: string) => string} panel.nameOf
 * @param {() => void} panel.draw A new picture, or the page moved under what is drawn on it.
 * @param {(page: object) => void} panel.changed What is open, or who works in it.
 * @param {() => void} panel.moved Another page.
 * @param {() => void} panel.leave Away from the page, to the address.
 */
export function createLivePage({ stage, canvas, call, mode, nameOf, draw, changed, moved, leave }) {
  const live = {
    reason: null, // Why there is no live page: 'remote', 'node', or '' when there is one.
    local: false, remote: false, running: false, agent: '',
    picture: null, scroll: { x: 0, y: 0 }, outline: null, page: null, hands: { who: '', agent: '' }, lastAgent: '', notice: null,
    fit: false,
  };
  let socket = null;
  let retry = 0;
  let retryTimer = null;
  let wanted = false;
  let holding = false;
  let waiting = null; // The newest picture while the one on screen is held.
  let watching = '';
  let lastClick = null;
  let marked = null;
  let noticeTimer = null;
  let zoom = { by: 1, x: 0, y: 0 }; // With two fingers.

  const input = el('textarea', 'live-input');
  Object.assign(input, { autocapitalize: 'off', autocomplete: 'off', spellcheck: false, tabIndex: -1 });
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('aria-label', t('The page. Shift+Esc goes back to the address.'));
  const mark = el('div', 'live-mark', '<span class="live-mark-spot"></span><span class="live-mark-name"></span>');
  mark.setAttribute('aria-hidden', 'true');
  const typing = el('button', 'btn-secondary live-keyboard', escHtml(t('Keyboard')));
  Object.assign(typing, { type: 'button', hidden: true });
  stage.append(input, mark, typing);

  const say = (message) => { if (socket?.readyState === 1) socket.send(JSON.stringify(message)); };
  const size = () => live.page?.viewport || { width: 1280, height: 800 };
  const inUse = () => Boolean(live.picture) && mode() === 'interact';
  const reachable = () => { input.tabIndex = inUse() ? 0 : -1; };

  // The connection

  async function load() {
    try {
      const { reason, local, remote, running, agent } = await call('/api/browser/live');
      Object.assign(live, { reason, local, remote, running, agent });
    } catch (err) {
      if (err.status === 401 || err.status === 403) live.reason = 'owner';
    }
    return live;
  }

  function connect() {
    clearTimeout(retryTimer);
    if (!wanted || live.reason !== '' || socket) return;
    const stream = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/browser/live/stream`);
    stream.binaryType = 'blob';
    socket = stream;
    watching = '';
    stream.onopen = () => { retry = 0; look(); };
    stream.onmessage = ({ data }) => {
      if (stream !== socket) return;
      if (typeof data === 'string') receive(JSON.parse(data));
      else show(data);
    };
    stream.onclose = () => {
      if (stream !== socket) return;
      socket = null;
      clear();
      if (!wanted) return;
      retryTimer = setTimeout(async () => { await load(); changed(live); connect(); }, Math.min(500 * 2 ** retry, 8_000));
      retry += 1;
    };
  }

  /** Pictures are wanted only while somebody can see them, and as sharp as this screen shows them. */
  function look() {
    const on = wanted && !document.hidden;
    const wide = Math.min(size().width, stage.clientWidth || size().width) * zoom.by;
    const message = JSON.stringify({ type: 'watch', on, width: Math.ceil(wide * (window.devicePixelRatio || 1)) });
    if (message === watching || socket?.readyState !== 1) return;
    watching = message;
    socket.send(message);
  }

  function clear() {
    live.picture?.close?.();
    waiting = null;
    Object.assign(live, { picture: null, outline: null, hands: { who: '', agent: '' } });
    hideMark();
    ask({});
    closeList();
    zoomTo(1);
    reachable();
  }

  async function show(blob) {
    const picture = await createImageBitmap(blob).catch(() => null);
    say({ type: 'drawn' });
    if (!picture || !wanted) return picture?.close();
    if (holding) {
      waiting?.close();
      waiting = picture;
      return undefined;
    }
    const first = !live.picture;
    live.picture?.close();
    live.picture = picture;
    draw();
    if (first) { reachable(); changed(live); fitSoon(); }
    return undefined;
  }

  function receive(message) {
    switch (message.type) {
      case 'page':
        if (message.viewport.width !== size().width) zoomTo(1);
        live.page = message;
        live.running = message.running;
        if (!message.running) clear();
        stage.classList.toggle('is-loading', message.loading);
        look();
        return changed(live);
      case 'scroll':
        live.scroll = message;
        return followScroll();
      case 'moved':
        live.outline = null;
        live.notice = null;
        hideMark();
        closeList();
        return moved();
      case 'hands':
        if (message.who === 'you' && live.hands.who === 'ai' && lastClick) ring(lastClick);
        live.hands = message;
        if (message.agent && message.agent !== 'system') live.lastAgent = message.agent;
        if (message.who !== 'ai') hideMark();
        return changed(live);
      case 'mark':
        return showMark(message);
      case 'pointer':
        if (inUse()) canvas.style.cursor = message.shape;
        return undefined;
      case 'outline':
        if (mode() !== 'inspect') return undefined;
        live.outline = message.box;
        return draw();
      case 'field':
        return showField(message);
      case 'list':
        return openList(message);
      case 'copied':
        return copied(message.text);
      case 'dialog':
        return ask(message);
      case 'refused':
        return refused(message);
      default:
        return undefined;
    }
  }

  // Over the picture

  /** From the page to the stage, and back. */
  const scale = () => ((canvas.offsetWidth || 1) / size().width) * zoom.by;
  const place = (node, { x, y }) => {
    node.style.transform = `translate(${canvas.offsetLeft + zoom.x + x * scale()}px, ${canvas.offsetTop + zoom.y + y * scale()}px)`;
  };
  /** The picture larger, with the point under the fingers staying under them. */
  function zoomTo(by, { x = 0, y = 0, dx = 0, dy = 0 } = {}) {
    const next = Math.max(1, Math.min(5, by));
    if (next === 1 && zoom.by === 1) return;
    const { offsetLeft: left, offsetTop: top, offsetWidth: width, offsetHeight: height } = canvas;
    // It covers the panel as far as it can.
    const along = (at, move, from, offset, length, all) => {
      const wanted = at - offset - (at - move - offset - from) * (next / zoom.by);
      const [least, most] = [all - offset - length * next, -offset];
      return least > most ? (least + most) / 2 : Math.max(least, Math.min(most, wanted));
    };
    zoom = next === 1 ? { by: 1, x: 0, y: 0 } : {
      by: next, x: along(x, dx, zoom.x, left, width, stage.clientWidth), y: along(y, dy, zoom.y, top, height, stage.clientHeight),
    };
    canvas.style.transform = next === 1 ? '' : `translate(${zoom.x}px, ${zoom.y}px) scale(${next})`;
    closeList();
    if (marked) followScroll();
  }
  const pointOf = (event) => {
    const box = canvas.getBoundingClientRect();
    const { width, height } = size();
    const within = (value, most) => Math.max(0, Math.min(most - 1, value));
    return { x: within((event.clientX - box.left) * (width / box.width), width), y: within((event.clientY - box.top) * (height / box.height), height) };
  };

  /** The mark stays with what the AI clicked, until that is out of view. */
  function followScroll() {
    if (!marked) return;
    const at = { x: marked.x + marked.from.x - live.scroll.x, y: marked.y + marked.from.y - live.scroll.y };
    mark.classList.add('is-new');
    place(mark, at);
    if (at.x < 0 || at.y < 0 || at.x > size().width || at.y > size().height) hideMark();
  }
  function hideMark() {
    marked = null;
    mark.classList.remove('is-here');
  }

  function showMark({ agent, kind, x, y, from = live.scroll }) {
    if (!live.picture) return;
    marked = { x, y, from }; // Where the page stood: its new picture may still be on the way.
    const fresh = !mark.classList.contains('is-here');
    mark.className = `live-mark ${agentHueClass(agent)}`;
    mark.lastChild.textContent = nameOf(agent);
    mark.classList.toggle('is-low', y > size().height - 60);
    mark.classList.toggle('is-left', x > size().width * 0.7);
    if (fresh) mark.classList.add('is-new');
    place(mark, { x, y });
    void mark.offsetWidth; // The ring starts again.
    mark.classList.remove('is-new');
    mark.classList.add('is-here', kind === 'type' ? 'is-typing' : 'is-click');
  }

  /** You clap, and the AI stops: one ring where the owner took over. */
  function ring(at) {
    const node = el('span', 'live-ring');
    place(node, at);
    stage.append(node);
    const done = () => node.remove();
    node.addEventListener('animationend', done);
    setTimeout(done, 1_200);
  }

  function ask({ kind, message, value, url }) {
    stage.querySelector('.live-ask')?.remove();
    if (!kind) return;
    let site = '';
    try { site = new URL(url).host; } catch { /* A frame without an address. */ }
    const asks = site ? t('{site} asks', { site }) : t('The page asks');
    const box = el('form', 'live-ask', `<strong>${escHtml(asks)}</strong><p>${escHtml(message)}</p>
      ${kind === 'prompt' ? `<input class="field-input compact" type="text" name="text" value="${escHtml(value)}" aria-label="${escHtml(t('Your answer'))}">` : ''}
      <div class="live-ask-row">${kind === 'alert' ? '' : `<button type="button" class="btn-secondary btn-xs">${escHtml(t('Cancel'))}</button>`}<button type="submit" class="btn-primary btn-xs">${escHtml(t('OK'))}</button></div>`);
    const answer = (ok) => { say({ type: 'answer', ok, text: box.elements.text?.value || '' }); box.remove(); focus(); };
    box.addEventListener('submit', (event) => { event.preventDefault(); answer(true); });
    box.querySelector('[type="button"]')?.addEventListener('click', () => answer(false));
    box.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); answer(false); } });
    box.setAttribute('role', 'alertdialog');
    box.setAttribute('aria-label', asks);
    stage.append(box);
    (box.elements.text || box.querySelector('[type="submit"]')).focus();
  }

  function refused({ why, url }) {
    const words = {
      remote: t('This link leaves your computer, so it did not open here.'), download: t('Downloads do not work here.'),
      files: t('Choosing files does not work here.'), blocked: t('This address is blocked.'),
    }[why] || t('This address is blocked.');
    live.notice = { words, url: (why === 'remote' || why === 'download') && /^https?:/i.test(url) ? url : '' };
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { live.notice = null; changed(live); }, NOTICE_MS);
    changed(live);
  }

  /** The choices of a list, as one of this browser's own, which also suits a phone. */
  function openList({ box, index, options }) {
    closeList();
    const list = el('select', 'live-list');
    list.setAttribute('aria-label', t('Choices'));
    let group = null;
    options.forEach((option, at) => {
      if (option.group && group?.label !== option.group) { group = Object.assign(document.createElement('optgroup'), { label: option.group }); list.append(group); }
      const item = new Option(option.text, String(at), at === index, at === index);
      item.disabled = option.off;
      (option.group ? group : list).append(item);
    });
    list.selectedIndex = index;
    place(list, box);
    list.style.width = `${box.width * scale()}px`;
    list.style.height = `${box.height * scale()}px`;
    list.addEventListener('change', () => { say({ type: 'choose', index: Number(list.value) }); closeList(); focus(); });
    list.addEventListener('blur', closeList);
    list.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeList(); focus(); } });
    stage.append(list);
    list.focus();
    try { list.showPicker(); } catch { /* It opens with a click then. */ }
  }
  function closeList() {
    const list = stage.querySelector('.live-list:not(.is-closing)');
    list?.classList.add('is-closing'); // It loses the focus as it goes, which would close it again.
    list?.remove();
  }

  // Keys

  let down = new Set();
  let before = '';
  const focus = () => { if (inUse()) input.focus({ preventScroll: true }); };
  const stroke = (key, code, keyCode) => { for (const isDown of [true, false]) say({ type: 'key', down: isDown, key, code, keyCode, text: isDown && key === 'Enter' ? '\r' : '' }); };
  const emptyInput = () => { before = input.value = isTouch() ? ' ' : ''; }; // Touch keyboards need something to delete.

  const typeText = (typed) => {
    for (const part of typed.split(/(\x7f|\r)/)) {
      if (part === '\x7f') stroke('Backspace', 'Backspace', 8);
      else if (part === '\r') stroke('Enter', 'Enter', 13);
      else if (part) say({ type: 'text', text: part });
    }
  };

  /** What a browser does with these keys, it does to the page and not to the room. */
  function browserKey(event) {
    const mod = isMac ? event.metaKey : event.ctrlKey;
    const key = event.key.toLowerCase();
    if (event.key === 'Escape' && event.shiftKey) return leave;
    if (mod && !event.shiftKey && !event.altKey && key === 'l') return leave;
    if (event.key === 'F5' || (mod && key === 'r')) return () => live.go('reload');
    if (event.altKey && !event.ctrlKey && event.key === 'ArrowLeft') return () => live.go('back');
    if (event.altKey && !event.ctrlKey && event.key === 'ArrowRight') return () => live.go('forward');
    if (mod && !event.altKey && !event.shiftKey && (key === 'c' || key === 'x')) return () => say({ type: 'copy', cut: key === 'x' });
    return null;
  }

  function keydown(event) {
    if (event.isComposing || event.keyCode === 229 || event.key === 'Dead' || event.key === 'Unidentified') return event.stopPropagation();
    if (['F11', 'F12'].includes(event.key)) return undefined;
    event.stopPropagation();
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (mod && event.key.toLowerCase() === 'v') return undefined; // It arrives as a paste.
    const run = browserKey(event);
    event.preventDefault();
    if (run) return run();
    const altGr = event.getModifierState('AltGraph') || (event.ctrlKey && event.altKey && [...event.key].length === 1);
    const plain = altGr || (!event.ctrlKey && !event.metaKey && !(event.altKey && !isMac));
    const text = event.key === 'Enter' ? '\r' : plain && [...event.key].length === 1 ? event.key : '';
    down.add(event.code);
    return say({
      type: 'key', down: true, key: event.key, code: event.code, keyCode: event.keyCode, location: event.location,
      held: altGr ? 0 : held(event), repeat: event.repeat, text,
    });
  }
  function keyup(event) {
    event.stopPropagation();
    if (!down.delete(event.code)) return;
    say({ type: 'key', down: false, key: event.key, code: event.code, keyCode: event.keyCode, location: event.location, held: held(event) });
  }

  input.addEventListener('keydown', keydown);
  input.addEventListener('keyup', keyup);
  input.addEventListener('focus', () => { emptyInput(); stage.classList.add('is-focused'); });
  input.addEventListener('blur', () => {
    stage.classList.remove('is-focused');
    input.value = '';
    // Keys that go up elsewhere would stay down in the page.
    for (const code of down) say({ type: 'key', down: false, key: '', code, keyCode: 0 });
    down = new Set();
  });
  input.addEventListener('input', (event) => {
    if (isTouch()) {
      const typed = typedBetween(before, input.value);
      before = input.value;
      if (!event.isComposing && (!before || before.length > 200 || typed.includes('\r'))) emptyInput();
      typeText(typed);
    } else if (!event.isComposing) {
      const text = input.value;
      emptyInput();
      typeText(text.replace(/\n/g, '\r'));
    }
  });
  input.addEventListener('compositionend', () => {
    if (isTouch()) return;
    const text = input.value;
    emptyInput();
    if (text) say({ type: 'text', text });
  });
  input.addEventListener('paste', (event) => {
    event.preventDefault();
    const text = event.clipboardData?.getData('text/plain');
    if (text) say({ type: 'text', text });
  });

  async function copied(text) {
    if (!text) return;
    const done = await navigator.clipboard?.writeText(text).then(() => true, () => false);
    if (!done) showToast(t('This browser did not allow copying'), 'error', 2200);
  }

  function showField(field) {
    if (!isTouch()) return;
    input.inputMode = { email: 'email', number: 'decimal', decimal: 'decimal', numeric: 'numeric', tel: 'tel', url: 'url', search: 'search' }[field.kind] || 'text';
    typing.hidden = !field.typed || document.activeElement === input;
    if (field.typed) focus();
    else input.blur();
  }
  typing.addEventListener('click', () => { typing.hidden = true; input.focus({ preventScroll: true }); });
  input.addEventListener('focus', () => { typing.hidden = true; });

  // Mouse and touch

  let clicks = { count: 0, at: 0, x: 0, y: 0 };
  let pressed = null;
  let finger = null;
  const fingers = new Map();
  let pinch = null;
  let turn = null; // What moves goes out once for each picture of this screen.
  const soon = {};
  const once = (kind, message) => {
    soon[kind] = kind === 'wheel' && soon.wheel ? { ...message, dx: soon.wheel.dx + message.dx, dy: soon.wheel.dy + message.dy } : message;
    turn ||= requestAnimationFrame(() => {
      turn = null;
      for (const name of ['move', 'wheel', 'outline']) { if (soon[name]) say({ type: name, ...soon[name] }); delete soon[name]; }
    });
  };
  const click = (at, button, modifiers = 0) => {
    const again = Date.now() - clicks.at < 450 && Math.hypot(at.x - clicks.x, at.y - clicks.y) < 6;
    clicks = { count: again ? (clicks.count % 3) + 1 : 1, at: Date.now(), ...at };
    lastClick = at;
    return { ...at, button, clicks: clicks.count, held: modifiers };
  };

  /** Two fingers make the picture larger and move it. */
  const spread = () => {
    const [a, b] = [...fingers.values()];
    const box = stage.getBoundingClientRect();
    return { x: (a.x + b.x) / 2 - box.left, y: (a.y + b.y) / 2 - box.top, apart: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  };
  stage.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'touch' || !live.picture) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size === 2) { finger = null; pinch = spread(); }
  });
  stage.addEventListener('pointermove', (event) => {
    if (!fingers.has(event.pointerId)) return;
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (!pinch || fingers.size !== 2) return;
    const now = spread();
    zoomTo(zoom.by * (now.apart / pinch.apart), { ...now, dx: now.x - pinch.x, dy: now.y - pinch.y });
    pinch = now;
  });
  for (const type of ['pointerup', 'pointercancel']) stage.addEventListener(type, (event) => {
    fingers.delete(event.pointerId);
    if (!pinch || fingers.size) return;
    pinch = null;
    look(); // Sharp again at this size.
  });

  canvas.addEventListener('pointerdown', (event) => {
    if (!inUse()) return;
    event.preventDefault();
    closeList();
    canvas.setPointerCapture(event.pointerId);
    if (event.pointerType === 'touch') {
      if (!pinch) finger = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, speed: { x: 0, y: 0 }, at: event.timeStamp };
      return;
    }
    focus();
    pressed = click(pointOf(event), event.button, held(event));
    say({ type: 'down', buttons: event.buttons, ...pressed });
  });
  canvas.addEventListener('pointermove', (event) => {
    const at = pointOf(event);
    if (mode() === 'inspect' && live.picture && event.pointerType !== 'touch') return once('outline', at);
    if (!inUse()) return undefined;
    if (!finger) return event.pointerType === 'touch' ? undefined : once('move', { ...at, button: pressed ? pressed.button : -1, buttons: event.buttons, held: held(event) });
    if (event.pointerId !== finger.id) return undefined;
    const [dx, dy] = [finger.x - event.clientX, finger.y - event.clientY];
    if (!finger.moved && Math.hypot(dx, dy) < 8) return undefined;
    const time = Math.max(1, event.timeStamp - finger.at);
    Object.assign(finger, { moved: true, x: event.clientX, y: event.clientY, at: event.timeStamp, speed: { x: dx / time, y: dy / time } });
    return once('wheel', { ...at, dx: dx / scale(), dy: dy / scale() });
  });
  const release = (event) => {
    if (finger?.id === event.pointerId) {
      const { moved: dragged, speed } = finger;
      finger = null;
      if (event.type === 'pointercancel') return;
      if (dragged) return void glide(pointOf(event), event.timeStamp, speed);
      const at = click(pointOf(event), 0);
      say({ type: 'move', ...at, button: -1 });
      say({ type: 'down', ...at, buttons: 1 });
      say({ type: 'up', ...at });
      return;
    }
    if (!pressed) return;
    say({ type: 'up', ...pressed, ...pointOf(event) });
    pressed = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('pointerleave', () => { if (live.outline) { live.outline = null; draw(); } });
  canvas.addEventListener('contextmenu', (event) => { if (inUse()) event.preventDefault(); });
  canvas.addEventListener('wheel', (event) => {
    if (!live.picture || event.ctrlKey || !['interact', 'inspect'].includes(mode())) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? size().height : 1;
    once('wheel', { ...pointOf(event), dx: event.deltaX * unit, dy: event.deltaY * unit, held: held(event) });
  }, { passive: false });

  /** A finger that lets go in a swipe leaves the page rolling a little. */
  function glide(at, last, speed) {
    let { x, y } = speed;
    const step = () => {
      if (finger || !inUse() || Math.hypot(x, y) < 0.05) return;
      once('wheel', { ...at, dx: (x * 16) / scale(), dy: (y * 16) / scale() });
      x *= 0.94;
      y *= 0.94;
      requestAnimationFrame(step);
    };
    if (Math.hypot(x, y) > 0.25 && !matchMedia('(prefers-reduced-motion: reduce)').matches) step();
  }

  // The size

  let fitTimer = null;
  const room = () => {
    const box = stage.parentElement;
    const css = getComputedStyle(box);
    return {
      width: Math.max(320, Math.min(1920, Math.round(box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)))),
      height: Math.max(320, Math.min(1200, Math.round(box.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom)))),
    };
  };
  const fits = ({ width, height }) => { const now = room(); return Math.abs(now.width - width) < 2 && Math.abs(now.height - height) < 2; };
  const fitSoon = () => {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => {
      look();
      if (!live.fit || !live.running || fits(size()) || !stage.clientWidth || mode() !== 'interact' || isTouch() && document.activeElement === input) return;
      say({ type: 'size', ...room() });
    }, 180);
  };
  new ResizeObserver(fitSoon).observe(stage.parentElement);
  document.addEventListener('visibilitychange', () => { look(); if (!document.hidden && wanted && !socket) connect(); });

  return Object.assign(live, {
    load,
    room, fits,
    async start() {
      wanted = true;
      await load();
      if (wanted) connect();
      return live;
    },
    stop() {
      wanted = false;
      clearTimeout(retryTimer);
      const old = socket;
      socket = null;
      old?.close();
      clear();
    },
    /** While something is drawn on the picture, it stands still. */
    hold(on) {
      if (holding === on) return;
      holding = on;
      if (on || !waiting) return;
      live.picture?.close();
      live.picture = waiting;
      waiting = null;
    },
    setFit(on) { live.fit = on; fitSoon(); },
    resize: ({ width, height }) => say({ type: 'size', width, height }),
    modeChanged() {
      canvas.style.cursor = '';
      live.outline = null;
      closeList();
      reachable();
      if (mode() !== 'interact') input.blur();
      fitSoon();
    },
    go: (to) => say({ type: 'go', to }),
    give: () => say({ type: 'give' }),
    focus,
    sites: () => call('/api/browser/live/sites').then((answer) => answer.sites, () => []),
  });
}
