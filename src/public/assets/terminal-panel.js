// The terminals of the room on screen: their tabs, the one in view, and handing its output to an agent.
import { copyToClipboard, showToast } from './api.js';
import { createActionMenu } from './channel-menu.js';
import { iconSvg } from './icons.js';
import { isLocalPage } from './browser-live.js';
import { detectMac, matchesKeyCombo } from './keys.js';
import { escHtml } from './markdown.js';
import { redactSecrets } from './redact.js';
import { keysNow } from './shortcuts.js';
import { TerminalView } from './term-view.js';
import { t, tn } from './i18n.js';

const HEIGHT_KEY = 'ahub_terminal_height_v1';
const LEAST_HEIGHT = 160;
const KEYS = [
  ['Escape', 'Esc'], ['Tab', 'Tab'], ['ctrl', 'Ctrl'],
  ['ArrowLeft', '←', t('Left')], ['ArrowUp', '↑', t('Up')], ['ArrowDown', '↓', t('Down')], ['ArrowRight', '→', t('Right')],
];

/** Why there is no real terminal here, in one line. */
export const missingTerminal = (reason) => ({
  helper: t('For a real terminal, install Rust and run <code>node scripts/build-terminal.mjs</code> in the app’s folder.'),
  node: t('A real terminal needs Node.js 22.21, 24.9 or newer.'),
  remote: t('Real terminals are off on this device. Switch them on under Settings, Connections, on the computer that runs Utazora.'),
})[reason] || '';

const endedText = ({ command, exit_code: code, error }) => {
  if (error) return error;
  if (command) return code ? t('Finished with code {code}', { code }) : t('Finished');
  return code ? t('The shell ended with code {code}', { code }) : t('The shell ended');
};

export function renderTabs(terminals, active, { channel = '', label = (name) => name } = {}) {
  return terminals.map((term) => {
    const on = term.id === active;
    const other = term.channel !== channel ? `<span class="tty-tab-room">${escHtml(label(term.channel))}</span>` : '';
    const state = term.running ? '' : `<span class="tty-tab-code${term.exit_code || term.error ? ' is-bad' : ''}">${term.error ? t('failed') : term.exit_code ? t('code {code}', { code: Number(term.exit_code) }) : t('ended')}</span>`;
    return `<div class="tty-tab${on ? ' is-on' : ''}${term.running ? '' : ' is-over'}" data-tty-row="${escHtml(term.id)}">` +
      `<button type="button" role="tab" class="tty-tab-name" id="ttyTab-${escHtml(term.id)}" data-tty-tab="${escHtml(term.id)}" aria-selected="${on}" tabindex="${on ? 0 : -1}" title="${escHtml(term.command || term.shell)}\n${escHtml(term.folder)}\n${t('Double-click to rename')}">` +
      `<span>${escHtml(term.name)}</span>${other}${state}</button>` +
      `<button type="button" class="tty-tab-close" data-tty-close="${escHtml(term.id)}" tabindex="${on ? 0 : -1}" title="${t('Close. What runs in it ends.')}" aria-label="${t('Close {name}', { name: escHtml(term.name) })}">${iconSvg('close')}</button></div>`;
  }).join('');
}

/** The message that hands output to an agent. The question is selected, so typing replaces it. */
export function askAbout({ text, name, command = '', exitCode = null, agent = '' }) {
  const question = 'What does this output mean, and what should happen next?';
  const lead = agent ? `@${agent} ` : '';
  const what = command ? `\`${command.replace(/`/g, "'")}\`` : name.replace(/@/g, '');
  const fence = '`'.repeat(Math.max(3, ...[...text.matchAll(/`+/g)].map((run) => run[0].length + 1)));
  return {
    body: `${lead}${question}\n\nOutput of ${what}${exitCode ? `, code ${exitCode}` : ''}:\n${fence}text\n${text.trim()}\n${fence}`,
    from: lead.length, to: lead.length + question.length,
  };
}

/**
 * @param {object} room
 * @param {(path: string, options?: object) => Promise<any>} room.api
 * @param {() => { channel: string, workspace: string }} room.where
 * @param {(channel: string) => string} room.label
 * @param {() => { name: string, command: string, previewUrl?: string }[]} room.scripts
 * @param {(output: { text: string, name: string, command: string, exitCode: number | null }) => void} room.ask
 * @param {() => void} room.hide
 * @param {() => void} room.changed What is ready, or which terminals run.
 * @param {(url: string) => void} room.preview
 */
export function createTerminalPanel(room) {
  const root = document.createElement('div');
  root.className = 'tty';
  root.innerHTML = `
    <div class="tty-grip" role="separator" aria-orientation="horizontal" aria-label="${t('Height of the terminal')}" tabindex="0"></div>
    <div class="tty-bar">
      <div class="tty-tabs" role="tablist" aria-label="${t('Terminals')}"></div>
      <button type="button" class="ghost-icon-btn" data-tty-new title="${t('New terminal')}" aria-label="${t('New terminal')}">${iconSvg('plus')}</button>
      <button type="button" class="ghost-icon-btn hidden" data-tty-menu aria-haspopup="menu" title="${t('Run a script or open another shell')}" aria-label="${t('Run a script or open another shell')}">${iconSvg('play')}</button>
      <span class="flex-1"></span>
      <button type="button" class="btn-secondary btn-xs tty-ask" data-tty-ask title="${t('Put the last output in your message')}">${iconSvg('chat')}<span>${t('Ask<span class="tty-wide"> about this output</span>')}</span></button>
      <button type="button" class="ghost-icon-btn" data-tty-search title="${t('Find in this terminal')} (${/mac/i.test(navigator.platform) ? 'Cmd+F' : 'Ctrl+Shift+F'})" aria-label="${t('Find in this terminal')}">${iconSvg('search')}</button>
      <button type="button" class="ghost-icon-btn" data-tty-hide title="${t('Hide. Terminals keep running.')}" aria-label="${t('Hide the terminals')}">${iconSvg('chevronDown')}</button>
    </div>
    <form class="tty-find hidden" role="search">
      <input type="text" class="field-input compact" aria-label="${t('Find in this terminal')}" placeholder="${t('Find')}" autocomplete="off" spellcheck="false" />
      <span class="tty-find-count" role="status"></span>
      <button type="button" class="ghost-icon-btn" data-tty-step="-1" title="${t('Previous')} (Shift+Enter)" aria-label="${t('Previous')}">${iconSvg('chevronUp')}</button>
      <button type="button" class="ghost-icon-btn" data-tty-step="1" title="${t('Next')} (Enter)" aria-label="${t('Next')}">${iconSvg('chevronDown')}</button>
      <button type="button" class="ghost-icon-btn" data-tty-find-close title="${t('Close (Esc)')}" aria-label="${t('Close search')}">${iconSvg('close')}</button>
    </form>
    <div class="tty-stage">
      <div class="tty-view" role="tabpanel" aria-label="${t('Terminal')}"></div>
      <span class="tty-ring" aria-hidden="true"></span>
      <button type="button" class="ghost-icon-btn tty-newest hidden" data-tty-newest title="${t('Newest output')}" aria-label="${t('Newest output')}">${iconSvg('arrowDown')}</button>
      <div class="tty-over hidden" role="status"><span></span><button type="button" class="btn-secondary btn-xs" data-tty-restart></button></div>
      <div class="tty-none hidden"><button type="button" class="btn-primary" data-tty-new>${t('New terminal')}</button></div>
    </div>
    <div class="tty-keys" role="toolbar" aria-label="${t('Keys')}">${KEYS.map(([key, text, name = text]) =>
    `<button type="button" data-tty-key="${key}" aria-label="${name}"${key === 'ctrl' ? ' aria-pressed="false"' : ''}>${text}</button>`).join('')}
      <button type="button" data-tty-clip>${t('Paste')}</button></div>`;
  const $ = (selector) => root.querySelector(selector);
  const host = $('.tty-view');
  const field = $('.tty-find input');
  const panel = { ready: false, reason: '', terminals: [], local: true, remote: false };
  const menu = createActionMenu();
  const touch = matchMedia('(pointer: coarse)');
  const lastIn = new Map(); // The terminal last used in each room.
  let shells = [];
  let active = '';
  let shownIn = '';
  let socket = null;
  let socketFor = '';
  let retry = 0;
  let retryTimer = 0;
  let findTimer = 0;
  let creating = null;
  let loads = 0;
  let painted = '';

  const call = (path, method = 'GET', body = undefined) => room.api(`/api/terminals${path}`, { method, ...(body && { body: JSON.stringify(body) }) });
  const current = () => panel.terminals.find((term) => term.id === active);
  const shown = () => root.isConnected;
  const failed = (err) => showToast(err.message || t('That did not work'), 'error');
  const say = (message) => {
    if (socket?.readyState === 1) socket.send(JSON.stringify(message));
  };
  const sayColours = () => socket && say({ type: 'colours', text: view.text, background: view.ground });

  const view = new TerminalView(host, {
    keys: (text) => {
      const term = current();
      if (term && !term.running) {
        if (text === '\r') restart();
      } else say({ type: 'keys', text });
    },
    size: (cols, rows) => say({ type: 'size', cols, rows, lead: view.focused }),
    rows: (from, to) => say({ type: 'rows', from, to, epoch: view.view.epoch }),
    used: () => say({ type: 'size', cols: view.cols, rows: view.lines, lead: true }),
    copy: (text) => copy(text),
    link: (uri) => isLocalPage(uri) && (room.preview(uri), true),
    selection: () => {
      const some = Boolean(view.selection);
      $('[data-tty-ask] > span').innerHTML = some ? t('Ask<span class="tty-wide"> about the selection</span>') : t('Ask<span class="tty-wide"> about this output</span>');
      paintClip(some);
    },
    scrolled: (up) => $('.tty-newest').classList.toggle('hidden', !up || Boolean(view.view?.alt)),
    ctrl: (on) => $('[data-tty-key="ctrl"]').setAttribute('aria-pressed', String(on)),
    confirmPaste: async (text, lines) => window.confirm(`${tn(lines + 1, 'Paste {n} line? It runs as soon as it is pasted.', 'Paste {n} lines? Each one runs as soon as it is pasted.')}\n\n${text.split('\r').slice(0, 6).join('\n').slice(0, 400)}`),
    restyled: () => sayColours(),
    shortcut: (event) => {
      const mac = detectMac();
      // The keys that hide the terminals stay with the page.
      if (keysNow('mod+j').some((combo) => matchesKeyCombo(event, combo, mac))) return true;
      if (event.key.toLowerCase() !== 'f' || !(mac ? event.metaKey : event.ctrlKey && event.shiftKey)) return false;
      event.preventDefault();
      event.stopPropagation();
      openFind();
      return true;
    },
  });

  async function copy(text) {
    if (navigator.clipboard) return copyToClipboard(text, t('Copied'));
    // Without https there is only the old way, from a field that holds the text.
    const { input } = view;
    input.value = text;
    input.focus({ preventScroll: true });
    input.select();
    const done = document.execCommand('copy');
    input.value = '';
    showToast(done ? t('Copied') : t('This browser did not allow copying'), done ? 'success' : 'error', 2200);
    return done;
  }

  const paintClip = (some) => {
    const button = $('[data-tty-clip]');
    button.textContent = some ? t('Copy') : t('Paste');
    button.classList.toggle('hidden', !some && !navigator.clipboard?.readText);
  };

  // The stream of the terminal in view

  function connect() {
    if (!shown() || !active) return disconnect();
    if (socketFor === active && socket && socket.readyState < 2) return;
    disconnect();
    const id = active;
    const stream = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/terminals/${id}/stream`);
    let fresh = true;
    socket = stream;
    socketFor = id;
    stream.onopen = () => {
      retry = 0;
      root.classList.remove('is-lost');
      if (view.cols) say({ type: 'size', cols: view.cols, rows: view.lines, lead: true });
      sayColours();
      paintOver();
    };
    stream.onmessage = (event) => {
      if (stream !== socket) return;
      const message = JSON.parse(event.data);
      if (message.type === 'screen') {
        if (fresh) view.reset();
        fresh = false;
        view.show(message);
        const term = current();
        if (term && term.running !== message.running) Object.assign(term, { running: message.running, exit_code: message.exit_code, error: message.error });
        paintOver();
        if (finding()) findSoon();
      } else if (message.type === 'rows') view.fill(message);
      else if (message.type === 'found') paintFound(message);
    };
    stream.onclose = (event) => {
      if (stream !== socket) return;
      socket = null;
      if (event.code === 1000 || event.code === 1008) return load();
      root.classList.add('is-lost');
      paintOver();
      retryTimer = setTimeout(async () => {
        // The terminal may be gone, with a room that was started again.
        await load();
        connect();
      }, Math.min(500 * 2 ** retry, 8_000));
      retry += 1;
    };
  }

  function disconnect() {
    clearTimeout(retryTimer);
    const old = socket;
    socket = null;
    socketFor = '';
    if (old) old.close();
  }

  // The list

  async function load() {
    const mine = (loads += 1);
    let answer;
    try {
      answer = await call('');
      if (mine !== loads) return panel; // A newer list is on its way.
    } catch (err) {
      if (err.status === 403 || err.status === 401) panel.ready = false;
      return panel;
    }
    panel.reason = answer.reason;
    panel.ready = !answer.reason;
    panel.local = answer.local;
    panel.remote = answer.remote;
    panel.terminals = answer.terminals;
    shells = answer.shells;
    choose();
    room.changed();
    return panel;
  }

  /** Each room shows the terminal last used in it. A room without one keeps showing the one in view. */
  function choose() {
    const { channel } = room.where();
    const has = (id) => panel.terminals.some((term) => term.id === id);
    const mine = panel.terminals.filter((term) => term.channel === channel);
    if (channel !== shownIn) {
      shownIn = channel;
      const last = lastIn.get(channel);
      if (last && has(last)) active = last;
      else if (mine.length) active = mine.at(-1).id;
    }
    if (!has(active)) active = (mine.at(-1) || panel.terminals.at(-1))?.id || '';
    paint();
    connect();
  }

  function select(id, { focus = false } = {}) {
    if (id !== active) {
      active = id;
      closeFind();
      view.reset();
    }
    lastIn.set(room.where().channel, id);
    paint();
    connect();
    if (focus) view.focus();
  }

  async function create(options = {}) {
    if (creating) return creating;
    creating = (async () => {
      try {
        const { terminal } = await call('', 'POST', { ...room.where(), cols: view.cols || 80, rows: view.lines || 24, ...options });
        if (!panel.terminals.some((term) => term.id === terminal.id)) panel.terminals.push(terminal);
        select(terminal.id, { focus: !touch.matches });
        room.changed();
        return terminal;
      } catch (err) {
        failed(err);
        return null;
      } finally {
        creating = null;
      }
    })();
    return creating;
  }

  async function close(id) {
    const at = panel.terminals.findIndex((term) => term.id === id);
    if (at < 0) return;
    panel.terminals.splice(at, 1);
    if (active === id) {
      disconnect();
      active = '';
      const next = panel.terminals[Math.min(at, panel.terminals.length - 1)];
      if (next) select(next.id, { focus: !touch.matches });
    }
    paint();
    if (!panel.terminals.length) room.hide();
    room.changed();
    await call(`/${id}`, 'DELETE').catch((err) => err.status !== 404 && failed(err));
  }

  async function restart(stop = false) {
    try {
      const { terminal } = await call(`/${active}/restart`, 'POST', { stop });
      Object.assign(current() || {}, terminal);
      paint();
      view.toBottom();
      if (!touch.matches) view.focus();
    } catch (err) {
      failed(err);
    }
  }

  /** A script has one terminal in its room. Starting it again uses the same one. */
  async function run({ name, command, previewUrl = '', autoPreview = false }) {
    const { channel } = room.where();
    const had = panel.terminals.find((term) => term.command === command && term.channel === channel);
    if (!had) await create({ name, command });
    else {
      select(had.id, { focus: !touch.matches });
      if (had.running && !window.confirm(t('{name} is still running. Stop it and start again?', { name }))) return;
      await restart(true);
    }
    if (previewUrl && autoPreview) room.preview(previewUrl);
  }

  // What is on screen

  function paint() {
    const tabs = $('.tty-tabs');
    const editing = tabs.querySelector('input');
    if (!editing) {
      const focused = tabs.contains(document.activeElement);
      const html = renderTabs(panel.terminals, active, { channel: room.where().channel, label: room.label });
      if (html !== painted) tabs.innerHTML = html;
      painted = html;
      if (focused) tabs.querySelector('[aria-selected="true"]')?.focus();
      tabs.querySelector('.is-on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    const none = !panel.terminals.length;
    root.classList.toggle('is-empty', none);
    $('.tty-none').classList.toggle('hidden', !none);
    $('[data-tty-menu]').classList.toggle('hidden', shells.length < 2 && !room.scripts().length);
    if (active) host.setAttribute('aria-labelledby', `ttyTab-${active}`);
    paintOver();
  }

  function paintOver() {
    const term = current();
    const lost = root.classList.contains('is-lost');
    const over = Boolean(term && !term.running);
    const bar = $('.tty-over');
    bar.classList.toggle('hidden', !over && !lost);
    bar.lastElementChild.classList.toggle('hidden', lost);
    if (lost) bar.firstElementChild.textContent = t('Connecting again…');
    if (!over || lost) return;
    bar.firstElementChild.textContent = endedText(term);
    bar.lastElementChild.textContent = term.command ? t('Run again') : t('Start again');
  }

  function openMenu(anchor) {
    const item = (text, attributes, detail = '') =>
      `<button type="button" role="menuitem" ${attributes}><span>${escHtml(text)}</span>${detail ? `<span class="tty-menu-detail">${escHtml(detail)}</span>` : ''}</button>`;
    const scripts = room.scripts();
    menu.el.innerHTML = scripts.map((script, index) => item(script.name, `data-tty-script="${index}"`, script.command !== script.name ? script.command : '')).join('') +
      (scripts.length && shells.length ? '<div class="channel-menu-sep" role="separator"></div>' : '') +
      shells.map((shell) => item(shell.label, `data-tty-shell="${escHtml(shell.id)}"`)).join('');
    menu.el.onclick = (event) => {
      const button = event.target.closest('button');
      if (button?.dataset.ttyScript) run(scripts[button.dataset.ttyScript]);
      else if (button) create({ shell: button.dataset.ttyShell });
    };
    menu.open(anchor, t('Run a script or open another shell'));
  }

  function rename(id) {
    const row = root.querySelector(`[data-tty-row="${id}"]`);
    const term = panel.terminals.find((item) => item.id === id);
    if (!row || !term) return;
    const input = Object.assign(document.createElement('input'), { className: 'tty-tab-input', value: term.name, maxLength: 60 });
    input.setAttribute('aria-label', t('Name of this terminal'));
    let over = false;
    const finish = async (save) => {
      if (over) return;
      over = true;
      const name = input.value.trim();
      input.remove();
      if (save && name && name !== term.name) {
        term.name = name;
        call(`/${id}`, 'PATCH', { name }).catch(failed);
      }
      painted = '';
      paint();
      if (save) view.focus();
    };
    input.onblur = () => finish(true);
    input.onkeydown = (event) => {
      event.stopPropagation();
      if (event.key !== 'Enter' && event.key !== 'Escape') return;
      event.preventDefault();
      finish(event.key === 'Enter');
    };
    row.querySelector('.tty-tab-name').replaceWith(input);
    input.focus();
    input.select();
  }

  async function ask() {
    const term = current();
    if (!term) return;
    try {
      const text = view.selection ? redactSecrets(view.selected) : (await call(`/${term.id}/output${view.view?.alt ? '?screen' : ''}`)).text;
      if (!text.trim()) return showToast(t('This terminal has no output yet'), 'info');
      ring();
      room.ask({ text, name: term.name, command: term.command, exitCode: term.running ? null : term.exit_code });
    } catch (err) {
      failed(err);
    }
  }

  /** One ring goes out from the cursor when the output is handed over. */
  function ring() {
    const el = $('.tty-ring');
    const { left = 20, up = 20 } = view.cursorAt || {};
    el.style.setProperty('left', `${left + 4}px`);
    el.style.setProperty('top', `${Math.max(up, 0) + 8}px`);
    el.classList.remove('is-going');
    void el.offsetWidth;
    el.classList.add('is-going');
  }

  // Search

  const finding = () => !$('.tty-find').classList.contains('hidden');
  function openFind() {
    $('.tty-find').classList.remove('hidden');
    const picked = view.selected;
    if (picked && !picked.includes('\n')) field.value = picked;
    field.select();
    field.focus();
    find();
  }
  function closeFind() {
    if (!finding()) return;
    $('.tty-find').classList.add('hidden');
    view.setPlaces([], -1);
  }
  const find = () => {
    clearTimeout(findTimer);
    findTimer = 0;
    if (field.value) say({ type: 'find', query: field.value });
    else paintFound({ query: '', places: [] });
  };
  const findSoon = () => {
    findTimer ||= setTimeout(find, 700);
  };
  function paintFound({ query, places }) {
    if (query !== field.value || !finding()) return;
    // More output keeps the place somebody is at. A new search starts at the newest one.
    const before = view.places[view.place];
    const same = field.dataset.last === query && before ? places.findIndex((place) => place[0] === before[0] && place[1] === before[1]) : -1;
    field.dataset.last = query;
    if (same >= 0) {
      view.places = places;
      view.place = same;
      view.paint();
    } else view.setPlaces(places, places.length - 1);
    paintCount();
  }
  const paintCount = () => {
    const { places, place } = view;
    $('.tty-find-count').textContent = !field.value ? '' : places.length ? t('{n} of {total}', { n: place + 1, total: places.length }) : t('Not found');
  };
  function step(by) {
    const { places, place } = view;
    if (!places.length) return;
    view.setPlaces(places, (place + by + places.length) % places.length);
    paintCount();
  }

  // Hands

  root.addEventListener('click', (event) => {
    const hit = (name) => event.target.closest(`[data-tty-${name}]`);
    let el;
    if ((el = hit('close'))) close(el.dataset.ttyClose);
    else if ((el = hit('tab'))) select(el.dataset.ttyTab, { focus: event.detail > 0 && !touch.matches });
    else if (hit('new')) create();
    else if ((el = hit('menu'))) openMenu(el);
    else if (hit('ask')) ask();
    else if (hit('search')) (finding() ? closeFind : openFind)();
    else if (hit('hide')) room.hide();
    else if (hit('restart')) restart();
    else if (hit('newest')) view.toBottom();
    else if (hit('find-close')) {
      closeFind();
      view.focus();
    } else if ((el = hit('step'))) step(Number(el.dataset.ttyStep));
    else if (hit('clip')) {
      if (view.selection) copy(view.selected).then(() => view.select(null));
      else navigator.clipboard.readText().then((text) => view.paste(text), () => showToast(t('This browser did not allow pasting'), 'error'));
    } else if ((el = hit('key'))) {
      if (el.dataset.ttyKey === 'ctrl') view.setCtrl(!view.ctrl);
      else view.press(el.dataset.ttyKey);
    }
  });
  // The keys must not take the focus, or the keyboard of a phone would close.
  $('.tty-keys').addEventListener('pointerdown', (event) => event.preventDefault());
  $('.tty-tabs').addEventListener('dblclick', (event) => {
    const tab = event.target.closest('[data-tty-tab]');
    if (tab) rename(tab.dataset.ttyTab);
  });
  $('.tty-tabs').addEventListener('auxclick', (event) => {
    const row = event.button === 1 && event.target.closest('[data-tty-row]');
    if (row) close(row.dataset.ttyRow);
  });
  $('.tty-tabs').addEventListener('keydown', (event) => {
    const tab = event.target.closest('[data-tty-tab]');
    if (!tab) return;
    const at = panel.terminals.findIndex((term) => term.id === tab.dataset.ttyTab);
    const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (by) select(panel.terminals[(at + by + panel.terminals.length) % panel.terminals.length].id);
    else if (event.key === 'F2') rename(tab.dataset.ttyTab);
    else if (event.key === 'Delete') close(tab.dataset.ttyTab);
    else return;
    event.preventDefault();
    $('[data-tty-tab][aria-selected="true"]')?.focus();
  });
  $('.tty-find').addEventListener('submit', (event) => event.preventDefault());
  field.addEventListener('input', find);
  field.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Enter') return step(event.shiftKey ? 1 : -1);
    closeFind();
    view.focus();
  });

  // Height of the drawer

  const grip = $('.tty-grip');
  const setHeight = (height, save = true) => {
    const drawer = root.parentElement;
    if (!drawer) return;
    const most = Math.round(window.innerHeight * 0.75);
    const next = Math.round(Math.min(Math.max(height, LEAST_HEIGHT), most));
    drawer.style.setProperty('--tty-height', `${next}px`);
    if (save) localStorage.setItem(HEIGHT_KEY, String(next));
  };
  let from = null;
  grip.addEventListener('pointerdown', (event) => {
    from = { y: event.clientY, height: root.parentElement.offsetHeight };
    grip.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  grip.addEventListener('pointermove', (event) => from && setHeight(from.height + from.y - event.clientY));
  for (const name of ['pointerup', 'pointercancel']) grip.addEventListener(name, () => (from = null));
  grip.addEventListener('keydown', (event) => {
    const by = { ArrowUp: 24, ArrowDown: -24 }[event.key];
    if (!by) return;
    event.preventDefault();
    setHeight(root.parentElement.offsetHeight + by);
  });

  // The keyboard of an iPhone lies over the page instead of making it smaller.
  const fit = () => {
    const { visualViewport: seen } = window;
    root.parentElement?.style.setProperty('--tty-seen', `${Math.round(seen.height)}px`);
    root.parentElement?.style.setProperty('--tty-seen-top', `${Math.round(seen.offsetTop)}px`);
  };
  window.visualViewport?.addEventListener('resize', fit);
  window.visualViewport?.addEventListener('scroll', fit);
  const again = () => {
    if (!document.hidden && shown() && active && !socket) {
      retry = 0;
      clearTimeout(retryTimer);
      connect();
    }
  };
  document.addEventListener('visibilitychange', again);
  window.addEventListener('online', again);
  paintClip(false);

  return Object.assign(panel, {
    load,
    run,
    /** Puts the terminals into `container`. */
    show(container) {
      if (root.parentElement !== container) {
        container.replaceChildren(root);
        const height = Number(localStorage.getItem(HEIGHT_KEY));
        if (height) setHeight(height, false);
        if (window.visualViewport) fit();
        view.restyle();
      }
      paint();
      connect();
    },
    /** Takes them off the page. They keep running. */
    hide() {
      disconnect();
      root.remove();
    },
    /** For somebody who opened the terminals: with one to type into. */
    async start() {
      if (!panel.terminals.length) await create();
      else if (!touch.matches) view.focus();
    },
    running: () => panel.terminals.filter((term) => term.running).length,
  });
}
