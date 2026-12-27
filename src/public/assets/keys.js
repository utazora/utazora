// Declarative cross-OS keyboard shortcut registry (mod+ normalization, context guards, input suppression).
/** The layout of the keyboard decides whether a sign needs Shift, so Shift is not asked for. */
const isSign = (key) => key.length === 1 && !/[\p{L}\p{N} ]/u.test(key);
const KEY_NAMES = { ' ': 'Space', escape: 'Esc', arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→', pageup: 'PageUp', pagedown: 'PageDown' };
const HELD_KEYS = new Set(['control', 'shift', 'alt', 'meta', 'altgraph', 'capslock', 'numlock', 'scrolllock', 'fn', 'fnlock', 'os', 'super', 'hyper']);
const KEY_ALIASES = {
  esc: 'escape', return: 'enter', space: ' ', spacebar: ' ',
  up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright', del: 'delete',
};
const MOD_MAP = {
  ctrl: 'ctrl', control: 'ctrl', meta: 'meta', cmd: 'meta', command: 'meta',
  alt: 'alt', opt: 'alt', option: 'alt', shift: 'shift',
};
const MOD_LABELS = [['ctrl', '⌃', 'Ctrl'], ['alt', '⌥', 'Alt'], ['shift', '⇧', 'Shift'], ['meta', '⌘', 'Meta']];

export const detectMac = () => typeof navigator !== 'undefined' &&
  /mac|iphone|ipad|ipod/i.test(String(navigator.platform || navigator.userAgentData?.platform || navigator.userAgent || ''));

const isEditableElement = (el) => Boolean(
  el && (/^(INPUT|TEXTAREA|SELECT)$/i.test(el.tagName || '') || el.isContentEditable ||
    el.closest?.('input, textarea, select, [contenteditable="true"], [contenteditable=""]')),
);

export function parseKeyCombo(combo, isMac = detectMac()) {
  const raw = String(combo || '').trim();
  const parsed = { raw, ctrl: false, meta: false, alt: false, shift: false, key: '', isSingleKey: true };
  if (!raw) return parsed;
  const tokens = raw.match(/\+$|[^+]+/g) || [];
  for (let i = 0; i < tokens.length - 1; i++) {
    const t = tokens[i].trim().toLowerCase();
    if (t === 'mod') parsed[isMac ? 'meta' : 'ctrl'] = true;
    else if (MOD_MAP[t]) parsed[MOD_MAP[t]] = true;
  }
  const last = (tokens.at(-1) || '').trim().toLowerCase();
  parsed.key = KEY_ALIASES[last] ?? last;
  parsed.isSingleKey = !parsed.ctrl && !parsed.meta && !parsed.alt;
  return parsed;
}

/** The keys to press, one by one: ['Ctrl', 'Shift', 'F'] or ['⇧', '⌘', 'F']. */
export function keyParts(combo, isMac = detectMac()) {
  const p = parseKeyCombo(combo, isMac);
  if (!p.key) return [];
  return [...MOD_LABELS.filter(([k]) => p[k]).map(([, mac, pc]) => (isMac ? mac : pc)), KEY_NAMES[p.key] || p.key[0].toUpperCase() + p.key.slice(1)];
}

export const formatKeyCombo = (combo, isMac = detectMac()) => keyParts(combo, isMac).join(isMac ? '' : '+') || String(combo || '');

const keyOf = (event) => { const key = String(event.key || '').toLowerCase(); return KEY_ALIASES[key] ?? key; };
/** The letter or digit printed on the key, for when Option, Shift or another alphabet makes it write something else. */
function printedKey(event) {
  if (event.getModifierState?.('AltGraph') || !(event.ctrlKey || event.metaKey || event.altKey)) return '';
  const [, kind, name] = /^(Digit|Key)(.)$/.exec(event.code || '') || [], key = keyOf(event);
  if (!kind || /^[a-z0-9]$/.test(key)) return '';
  return kind === 'Digit' || event.altKey || key.length > 1 || key > '~' ? name.toLowerCase() : '';
}

/** What was pressed, in the form the bindings are written in. Empty while only Ctrl, Shift and the like are held. */
export function comboFromEvent(event, isMac = detectMac()) {
  const key = printedKey(event) || keyOf(event);
  if (!key || HELD_KEYS.has(key) || ['dead', 'process', 'unidentified'].includes(key)) return '';
  return [(isMac ? event.metaKey : event.ctrlKey) && 'mod', isMac ? event.ctrlKey && 'ctrl' : event.metaKey && 'meta', event.altKey && 'alt', event.shiftKey && !isSign(key) && 'shift', key === ' ' ? 'space' : key].filter(Boolean).join('+');
}

function matchesParsed(event, parsed) {
  if (!event || !parsed.key) return false;
  if (Boolean(event.ctrlKey) !== parsed.ctrl || Boolean(event.metaKey) !== parsed.meta || Boolean(event.altKey) !== parsed.alt) return false;
  if (parsed.shift ? !event.shiftKey : !isSign(parsed.key) && event.shiftKey) return false;
  return keyOf(event) === parsed.key || printedKey(event) === parsed.key;
}
export const matchesKeyCombo = (event, combo, isMac = detectMac()) => matchesParsed(event, parseKeyCombo(combo, isMac));

export function createKeyRegistry(bindings = [], options = {}) {
  const isMac = typeof options.isMac === 'boolean' ? options.isMac : detectMac();
  const defaultTarget = options.target ?? (typeof document !== 'undefined' ? document : null);
  const parseAll = (combos) => combos.map((c) => parseKeyCombo(c, isMac)).filter((p) => p.key);
  const normalized = (Array.isArray(bindings) ? bindings : [])
    .filter((b) => b?.combo && typeof b.run === 'function')
    .map((b, idx) => {
      const combos = Array.isArray(b.combo) ? b.combo : [b.combo];
      return {
        id: String(b.id || `key_${idx}`), combos, defaults: combos,
        parsedCombos: parseAll(combos),
        label: String(b.label || b.id || combos[0]), category: String(b.category || 'General'),
        when: b.when, run: b.run, allowInInput: b.allowInInput,
      };
    })
    .filter((b) => b.parsedCombos.length > 0);

  let attachedTarget = null;
  function handleKeydown(event) {
    if (!event || event.defaultPrevented || event.isComposing) return false;
    const inInput = isEditableElement(event.target);
    for (const b of normalized) {
      const matched = b.parsedCombos.find((p) => matchesParsed(event, p));
      if (!matched) continue;
      // A key that writes something never runs anything while you write.
      if (inInput && (matched.isSingleKey ? b.allowInInput !== true || matched.key.length === 1 : b.allowInInput === false)) continue;
      if (typeof b.when === 'function') {
        try { if (!b.when(event)) continue; } catch { continue; }
      } else if (b.when === false) continue;
      event.preventDefault?.();
      b.run(event);
      return true;
    }
    return false;
  }

  const detach = () => { attachedTarget?.removeEventListener?.('keydown', handleKeydown); attachedTarget = null; };
  function attach(target = defaultTarget) {
    const el = target || defaultTarget;
    if (!el?.addEventListener || attachedTarget === el) return;
    detach();
    el.addEventListener('keydown', handleKeydown);
    attachedTarget = el;
  }
  const listBindings = () => normalized.map((b) => ({
    id: b.id, combo: b.combos[0] || '', combos: b.combos, defaults: b.defaults, displayCombo: b.combos.length ? formatKeyCombo(b.combos[0], isMac) : '',
    label: b.label, category: b.category, allowInInput: Boolean(b.allowInInput), when: b.when,
  }));
  /** Other keys for one shortcut, none at all with [], or its own ones again with null. */
  function rebind(id, combos) {
    const binding = normalized.find((b) => b.id === id);
    if (binding) Object.assign(binding, { combos: combos || binding.defaults, parsedCombos: parseAll(combos || binding.defaults) });
  }
  return { attach, detach, listBindings, handleKeydown, rebind };
}
