// Your own keyboard shortcuts: the list to change them in, what may not be used, and the right keys in every tooltip. Kept per device.
import { escHtml } from './escape.js';
import { iconSvg } from './icons.js';
import { comboFromEvent, detectMac, formatKeyCombo, keyParts, parseKeyCombo } from './keys.js';

const STORE = 'ahub_keys_v1';
const GROUPS = [['Navigation', ['Navigation']], ['Messages', ['Messaging', 'Composer']], ['Tools', []]];
/** Keys the app needs where they are. They are in the list, but not to change. */
const FIXED = [
  ['enter', 'Send'], ['shift+enter', 'New line'], ['escape', 'Close or cancel'], ['arrowup', 'Edit your last message, in an empty box'],
  ['tab', 'Switch between Plan and Build, in an empty box', 'data-owner-only="1" data-dev-only="1"'], ['mod+enter', 'Save an edited message'],
];
const WRITING = new Set(['enter', 'tab', ' ', 'escape', 'backspace', 'delete', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'home', 'end', 'pageup', 'pagedown']);
const EDITING = { c: 'copies', x: 'cuts', v: 'pastes', a: 'selects everything', z: 'undoes', y: 'redoes', 'shift+z': 'redoes', 'shift+v': 'pastes', enter: 'saves an edited message' };
const BROWSER = {
  t: 'opens a new tab', n: 'opens a new window', w: 'closes the tab', 'shift+t': 'opens the last closed tab', 'shift+n': 'opens a private window', 'shift+w': 'closes the window', 'shift+q': 'closes the browser',
  tab: 'switches tabs', 'shift+tab': 'switches tabs', pageup: 'switches tabs', pagedown: 'switches tabs', f4: 'closes the tab',
};
const BROWSER_ALONE = { f1: 'opens the help of your browser', f3: 'searches the page', f6: 'goes to the address bar', f7: 'moves through text with the arrow keys', f11: 'fills the screen', f12: 'opens the developer tools' };
const RELOAD = new Set(['r', 'shift+r', 'f5']);
const MAC = { q: 'closes the app', h: 'hides the app', m: 'puts the window away', ' ': 'opens Spotlight', tab: 'switches apps', '`': 'switches windows', 'shift+3': 'takes a picture of the screen', 'shift+4': 'takes a picture of the screen', 'shift+5': 'takes a picture of the screen' };
const WINDOWS = { f4: 'closes the window', tab: 'switches windows', escape: 'switches windows', ' ': 'opens the menu of the window' };

/** Why these keys cannot be used, as a sentence. Empty when they can. */
export function whyNot(combo, { isMac = detectMac(), desktop = false } = {}) {
  const p = parseKeyCombo(combo, isMac), name = formatKeyCombo(combo, isMac), key = `${p.shift ? 'shift+' : ''}${p.key}`;
  const mod = isMac ? p.meta : p.ctrl, onlyMod = mod && !p.alt && !(isMac && p.ctrl), says = (table) => (Object.hasOwn(table, key) ? `${name} ${table[key]}` : '');
  if (!p.key) return 'That key has no name to remember.';
  if (!isMac && p.meta) return 'Keys with the Windows key belong to your computer.';
  if (p.isSingleKey && WRITING.has(p.key)) return `${name} is needed to write and to move around.`;
  const system = isMac ? onlyMod && says(MAC) : p.alt && !p.ctrl && says(WINDOWS);
  if (system) return `${system} on your computer.`;
  if (onlyMod && says(EDITING)) return `${says(EDITING)}.`;
  if (onlyMod && RELOAD.has(key) || p.isSingleKey && p.key === 'f5') return `${name} loads the page again.`;
  if (desktop) return isMac && onlyMod && key === 'w' ? `${name} closes the window.` : '';
  const browser = (onlyMod || isMac && p.ctrl && !p.alt && !p.meta) && says(BROWSER) || p.isSingleKey && says(BROWSER_ALONE);
  return browser ? `${browser}${browser.endsWith('browser') ? '' : ' in your browser'}, so it never gets here.` : '';
}

const same = (a, b, isMac) => { const [x, y] = [parseKeyCombo(a, isMac), parseKeyCombo(b, isMac)]; return ['ctrl', 'meta', 'alt', 'shift', 'key'].every((part) => x[part] === y[part]); };

/** Reads what is kept. Anything that is not a list of keys is dropped. */
export function loadKeys(storage) {
  let raw = null;
  try { raw = JSON.parse(storage.getItem(STORE)); } catch { /* nothing kept, or not ours */ }
  const good = (combo) => typeof combo === 'string' && combo.length <= 40 && Boolean(parseKeyCombo(combo).key);
  return Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).filter(([, combos]) => Array.isArray(combos) && combos.length <= 4 && combos.every(good)));
}

let live = null;
/** The keys to show for a shortcut, named by the ones it comes with. Empty when it has none any more. */
export function shownKeys(combo) {
  const binding = live?.byDefault(combo);
  return binding ? (binding.combos.length ? formatKeyCombo(binding.combos[0], live.isMac) : '') : formatKeyCombo(combo, live?.isMac);
}
/** The same shortcut in the form that key events are compared with. */
export const keysNow = (combo) => live?.byDefault(combo)?.combos ?? [combo];

export function createShortcuts({ registry, storage = globalThis.localStorage, isMac = detectMac(), desktop = false, taken = () => '', attrsOf = () => '', nameOf = (b) => b.label, toast = () => {}, onChange = () => {} }) {
  let kept = loadKeys(storage), recording = null, root = null;
  const list = () => registry.listBindings().map((b) => ({ ...b, label: nameOf(b) }));
  const find = (id) => list().find((b) => b.id === id);
  const byDefault = (combo) => list().find((b) => b.defaults.some((d) => same(d, combo, isMac)));
  const isChanged = (b) => Object.hasOwn(kept, b.id);
  live = { byDefault, isMac };

  function apply() {
    for (const b of list()) registry.rebind(b.id, kept[b.id] || null);
    showInTooltips();
    onChange();
  }
  function save(next) {
    kept = Object.fromEntries(Object.entries(next).filter(([id, combos]) => { const b = find(id); return !b || combos.length !== b.defaults.length || !combos.every((c, i) => same(c, b.defaults[i], isMac)); }));
    try { storage.setItem(STORE, JSON.stringify(kept)); } catch { toast('This browser does not keep settings, so your keys are back to normal next time.', 'info'); }
    apply();
  }

  /** Which shortcuts these keys already belong to. */
  const holders = (combo, id) => list().filter((b) => b.id !== id && b.combos.some((c) => same(c, combo, isMac)));
  const without = (b, combos) => b.combos.filter((c) => !combos.some((d) => same(c, d, isMac)));
  /** Gives a shortcut new keys. Whoever had them goes without. */
  function assign(id, combos) {
    const next = { ...kept, [id]: combos };
    for (const combo of combos) for (const b of holders(combo, id)) next[b.id] = without(b, combos);
    save(next);
  }
  function reset(id) {
    const { defaults } = find(id), next = { ...kept };
    delete next[id];
    for (const combo of defaults) for (const b of holders(combo, id)) {
      const left = without(b, defaults);
      // One that would be left without keys gets its own back, when they are free.
      const free = !left.length && b.defaults.every((d) => !defaults.some((c) => same(c, d, isMac)) && !holders(d, b.id).some((o) => o.id !== id));
      if (free) delete next[b.id]; else next[b.id] = left;
    }
    save(next);
  }

  // ---------------- Tooltips ----------------

  const written = new WeakMap(), ATTRS = ['title', 'aria-label', 'placeholder'];
  /** "Terminal (Ctrl+J)" is written for the keys the app comes with. This puts yours in, also in what is drawn later. */
  function showIn(node) {
    let known = written.get(node);
    for (const attr of ATTRS) {
      const now = node.getAttribute(attr);
      if (!now) continue;
      const source = known?.[attr]?.made === now ? known[attr].source : now;
      const made = source.replace(/ ?\(([^()]+)\)/g, (all, keys) => {
        const binding = keys.length < 24 && list().find((b) => b.defaults.some((d) => formatKeyCombo(d, false) === keys));
        return !binding ? all : binding.combos.length ? ` (${formatKeyCombo(binding.combos[0], isMac)})` : '';
      });
      if (made === source && !known?.[attr]) continue;
      if (!known) written.set(node, known = {});
      known[attr] = { source, made };
      if (made !== now) node.setAttribute(attr, made);
    }
  }
  function showInTooltips() {
    if (typeof document === 'undefined' || !document.querySelectorAll) return;
    for (const node of document.querySelectorAll('[title*="("], [placeholder*="("], [aria-label*="("]')) showIn(node);
    for (const node of document.querySelectorAll('[data-keys]')) node.textContent = shownKeys(node.dataset.keys);
  }

  // ---------------- The list ----------------

  const kbd = (combo) => `<span class="keys">${keyParts(combo, isMac).map((part) => `<kbd>${escHtml(part)}</kbd>`).join('')}</span>`;
  const allKeys = (combos) => `<span class="keys-all">${combos.map(kbd).join('<i>or</i>') || 'No keys'}</span>`;
  const said = (combos) => combos.map((c) => formatKeyCombo(c, isMac)).join(' or ') || 'no keys';

  function rowHtml(b) {
    const now = recording?.id === b.id ? recording : null, label = escHtml(b.label);
    return `<div class="key-line${now ? ' is-recording' : ''}" data-key-line="${escHtml(b.id)}" ${attrsOf(b)}>
        <button type="button" class="keys-row" data-key-id="${escHtml(b.id)}" aria-label="${label}: ${escHtml(said(b.combos))}. Change">
          <span>${label}</span>${now ? `<span class="keys-all keys-ask" role="status">${now.combo ? kbd(now.combo) : now.held.length ? `<span class="keys">${now.held.map((k) => `<kbd>${k}</kbd>`).join('')}</span>` : 'Press the new keys'}</span>` : allKeys(b.combos)}
        </button>
        ${isChanged(b) && !now ? `<button type="button" class="ghost-icon-btn key-reset" data-key-reset="${escHtml(b.id)}" aria-label="Reset ${label}" title="Back to ${escHtml(said(b.defaults))}">${iconSvg('rewind')}</button>` : ''}
        ${now && !now.note ? '<div class="key-note"><span>Esc to cancel, Backspace for no keys</span></div>' : ''}
        ${now?.note ? `<div class="key-note is-no" role="alert"><span>${escHtml(now.note)}</span>${now.clash ? `<button type="button" class="btn-secondary btn-xs" data-key-take="1">Use Them Here</button>` : ''}</div>` : ''}
      </div>`;
  }
  const rowsOf = (group) => list().filter((b) => b.id !== 'escape' && (GROUPS.find(([, categories]) => categories.includes(b.category)) || GROUPS.at(-1))[0] === group);
  const groupHtml = (title, rows) => `<section class="keys-group"><h3>${title}</h3>${rows}</section>`;
  function draw() {
    if (!root) return;
    const focused = root.contains(document.activeElement) ? document.activeElement.dataset : null;
    const [navigation, messages, tools] = GROUPS.map(([title]) => groupHtml(title, rowsOf(title).map(rowHtml).join('')));
    const fixed = groupHtml('Always the Same', `<div class="keys-fixed">${FIXED.map(([combo, label, attrs = '']) => `<div class="key-line" ${attrs}><div class="keys-row"><span>${label}</span>${allKeys([combo])}</div></div>`).join('')}</div>`);
    root.querySelector('.keys-grid').innerHTML = `<div>${navigation}</div><div>${messages}${tools}</div>${fixed}`;
    root.querySelector('[data-keys-reset-all]').hidden = !Object.keys(kept).length;
    if (focused?.keyId || focused?.keyReset || focused?.keyTake) root.querySelector(`[data-key-id="${CSS.escape(recording?.id || focused.keyId || focused.keyReset)}"]`)?.focus({ preventScroll: true });
    filter();
  }
  function filter() {
    const words = root.querySelector('[type="search"]').value.toLowerCase().split(/\s+/).filter(Boolean);
    let hits = 0;
    for (const section of root.querySelectorAll('.keys-group, .shortcuts-group')) {
      let any = false;
      for (const row of section.querySelectorAll('.key-line, .shortcuts-list > div')) {
        // "Ctrl+J" as well as "terminal": the keys of a row are read the way they are said.
        const text = `${row.textContent} ${[...row.querySelectorAll('.keys')].map((k) => [...k.children].map((x) => x.textContent).join('+')).join(' ')}`.toLowerCase();
        const hit = words.every((w) => text.includes(w));
        row.hidden = !hit;
        if (hit && getComputedStyle(row).display !== 'none') { any = true; hits++; }
      }
      section.hidden = !any;
    }
    root.querySelector('.keys-empty').hidden = hits > 0;
  }

  function stop({ redraw = true } = {}) {
    if (!recording) return;
    recording = null;
    removeEventListener('keydown', press, true);
    removeEventListener('keyup', release, true);
    removeEventListener('blur', lost);
    if (redraw) draw();
  }
  function record(id) {
    stop({ redraw: false });
    recording = { id, held: [], combo: '', note: '', clash: false };
    addEventListener('keydown', press, true);
    addEventListener('keyup', release, true);
    addEventListener('blur', lost);
    draw();
  }
  const heldNow = (e) => [[e.ctrlKey, '⌃', 'Ctrl'], [e.altKey, '⌥', 'Alt'], [e.shiftKey, '⇧', 'Shift'], [e.metaKey, '⌘', 'Meta']].filter(([on]) => on).map(([, mac, pc]) => (isMac ? mac : pc));
  function done(id) {
    stop();
    const keys = root.querySelector(`[data-key-line="${CSS.escape(id)}"]`);
    keys?.classList.add('is-set');
    keys?.querySelector('.keys-row').focus({ preventScroll: true });
  }
  function press(e) {
    const { id } = recording, bare = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    // With a clash on screen, Tab and Enter reach its button.
    if (recording.clash && bare && (e.key === 'Tab' || e.key === 'Enter')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    if (bare && e.key === 'Escape') { stop(); return; }
    if (bare && (e.key === 'Backspace' || e.key === 'Delete')) { assign(id, []); done(id); return; }
    const combo = comboFromEvent(e, isMac);
    Object.assign(recording, { held: heldNow(e), combo, note: '', clash: false });
    if (combo) {
      const other = holders(combo, id)[0], b = find(id), wrote = e.getModifierState?.('AltGraph');
      const no = wrote ? `That writes ${e.key} on your keyboard.` : whyNot(combo, { isMac, desktop }) || taken(e);
      if (no) recording.note = no;
      else if (other) Object.assign(recording, { note: `${formatKeyCombo(combo, isMac)} is already used for ${other.label}.`, clash: true });
      else {
        if (b.combos.length !== 1 || !same(b.combos[0], combo, isMac)) assign(id, same(combo, b.defaults[0], isMac) && !b.defaults.slice(1).some((d) => holders(d, id).length) ? b.defaults : [combo]);
        done(id);
        return;
      }
    } else if (!recording.held.length) recording.note = 'That key has no name to remember.';
    draw();
  }
  function release(e) {
    e.preventDefault();
    e.stopPropagation();
    if (recording.combo) return;
    recording.held = heldNow(e);
    draw();
  }
  /** Some keys are taken before the page hears of them. Then the page loses the focus, and that is all it learns. */
  function lost() {
    if (!recording) return;
    Object.assign(recording, { held: [], combo: '', clash: false, note: 'Your browser or computer kept those keys. Try others.' });
    draw();
  }

  function bind() {
    root.addEventListener('click', (e) => {
      const hit = (sel) => e.target.closest(sel), row = hit('[data-key-id]');
      if (hit('[data-key-take]')) { const { id, combo } = recording, other = holders(combo, id)[0]; assign(id, [combo]); done(id); if (other && !find(other.id).combos.length) toast(`${other.label} has no keys now`, 'info'); }
      else if (hit('[data-key-reset]')) { const { keyReset } = hit('[data-key-reset]').dataset; stop({ redraw: false }); reset(keyReset); draw(); }
      else if (hit('[data-keys-reset-all]')) { stop({ redraw: false }); save({}); draw(); root.querySelector('[type="search"]').focus(); }
      else if (row && recording?.id === row.dataset.keyId) stop();
      else if (row) record(row.dataset.keyId);
      else if (recording && !hit('.is-recording')) stop();
    });
    root.querySelector('[type="search"]').addEventListener('input', () => { stop(); filter(); });
  }

  return {
    apply, assign, reset, holders,
    resetAll: () => save({}),
    current: () => ({ ...kept }),
    /** Draws the list into its place in the dialog. */
    open(node) {
      if (!root) { root = node; bind(); }
      root.querySelector('[type="search"]').value = '';
      draw();
    },
    close: () => stop({ redraw: false }),
    start() {
      apply();
      if (typeof document === 'undefined') return;
      const late = (e) => { const node = e.target?.closest?.('[title*="("], [placeholder*="("], [aria-label*="("]'); if (node) showIn(node); };
      document.addEventListener('pointerover', late, true);
      document.addEventListener('focusin', late, true);
      globalThis.addEventListener?.('storage', (e) => { if (e.key === STORE) { kept = loadKeys(storage); apply(); draw(); } });
    },
  };
}
