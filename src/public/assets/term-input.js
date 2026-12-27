// What a terminal sends when somebody types, pastes or uses the mouse. No DOM here, only the values of an event.

const ARROWS = { ArrowUp: 'A', ArrowDown: 'B', ArrowRight: 'C', ArrowLeft: 'D', Home: 'H', End: 'F' };
const PAGES = { Insert: 2, Delete: 3, PageUp: 5, PageDown: 6 };
const FUNCTIONS = { F1: 'P', F2: 'Q', F3: 'R', F4: 'S', F5: 15, F6: 17, F7: 18, F8: 19, F9: 20, F10: 21 };
const CONTROL = { ' ': 0, '@': 0, '[': 27, '\\': 28, ']': 29, '^': 30, '6': 30, _: 31, '-': 31, '/': 31, '?': 127 };

/**
 * The bytes for a key, or null when the key is text (it comes as input) or belongs to the page.
 * @param {{ key: string, code?: string, ctrlKey?: boolean, altKey?: boolean, shiftKey?: boolean, metaKey?: boolean, altGraph?: boolean }} event
 */
export function encodeKey(event, { appCursor = false, mac = false } = {}) {
  const { key, code = '', ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta } = event;
  if (meta) {
    if (!mac || ctrl || alt) return null;
    return { ArrowLeft: '\x01', ArrowRight: '\x05', Backspace: '\x15' }[key] ?? null;
  }
  const modifier = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);
  if (ARROWS[key]) {
    if (mac && modifier === 3 && (key === 'ArrowLeft' || key === 'ArrowRight')) return key === 'ArrowLeft' ? '\x1bb' : '\x1bf';
    if (modifier > 1) return `\x1b[1;${modifier}${ARROWS[key]}`;
    return `\x1b${appCursor ? 'O' : '['}${ARROWS[key]}`;
  }
  if (PAGES[key]) return `\x1b[${PAGES[key]}${modifier > 1 ? `;${modifier}` : ''}~`;
  if (FUNCTIONS[key]) {
    const which = FUNCTIONS[key];
    if (typeof which === 'string') return modifier > 1 ? `\x1b[1;${modifier}${which}` : `\x1bO${which}`;
    return `\x1b[${which}${modifier > 1 ? `;${modifier}` : ''}~`;
  }
  const escape = alt ? '\x1b' : '';
  switch (key) {
    case 'Enter':
      return `${escape}\r`;
    case 'Backspace':
      return escape + (ctrl ? '\x08' : '\x7f');
    case 'Tab':
      return ctrl || alt ? null : shift ? '\x1b[Z' : '\t';
    case 'Escape':
      return `${escape}\x1b`;
  }
  // AltGr types a character on many keyboards, and Windows reports it as Ctrl and Alt.
  const typed = [...key].length === 1;
  if (!typed || event.altGraph || (ctrl && alt)) return null;
  if (ctrl) {
    if (shift && /^[a-z]$/i.test(key)) return null; // Shortcuts of the page.
    if (CONTROL[key] !== undefined) return String.fromCharCode(CONTROL[key]);
    // On a keyboard in another script the key still sits in the place of its Latin letter.
    const letter = /^[a-z]$/i.test(key) ? key : /^Key([A-Z])$/.exec(code)?.[1];
    return letter ? String.fromCharCode(letter.toUpperCase().charCodeAt(0) & 31) : null;
  }
  // Option types a character on a Mac.
  return alt && !mac ? escape + key : null;
}

/** Ctrl with a character that came from a touch keyboard. */
export function controlCharacter(char) {
  if (/^[a-z]$/i.test(char)) return String.fromCharCode(char.toUpperCase().charCodeAt(0) & 31);
  return CONTROL[char] === undefined ? char : String.fromCharCode(CONTROL[char]);
}

/** Pasted text without control characters, so it cannot leave the paste or press keys of its own. */
export function cleanPaste(text) {
  return String(text)
    .replace(/\r\n?|\n/g, '\r')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, '');
}

/** What a paste sends. A shell that knows about pastes gets the lines without running them. */
export const wrapPaste = (text, bracketed) => (bracketed ? `\x1b[200~${text}\x1b[201~` : text);

/** How many commands a paste would run at once: 0 when it only fills in the line. */
export const linesRun = (text, bracketed) => (bracketed ? 0 : text.split('\r').length - 1);

/**
 * What to type after a touch keyboard changed the text field from `before` to `after`.
 * Those keyboards replace whole words, so this takes back what is gone and types what is new.
 */
export function typedBetween(before, after) {
  const old = [...before];
  const now = [...after];
  let same = 0;
  while (same < old.length && same < now.length && old[same] === now[same]) same += 1;
  return '\x7f'.repeat(old.length - same) + now.slice(same).join('').replace(/\n/g, '\r');
}

/**
 * A mouse report, or '' when this program did not ask for it.
 * @param {{ kind: 'down' | 'up' | 'move' | 'wheel', button: number, x: number, y: number, shiftKey?: boolean, altKey?: boolean, ctrlKey?: boolean }} event
 *   `button` is 0, 1 or 2, for the wheel 0 is up and 1 is down, and for a move without a button it is 3.
 */
export function encodeMouse(event, { mouse = 0, mouseSgr = false } = {}) {
  const { kind, button, x, y } = event;
  if (!mouse) return '';
  if (kind === 'move' && (mouse < 1002 || (mouse === 1002 && button === 3))) return '';
  let code = button + (kind === 'wheel' ? 64 : kind === 'move' ? 32 : 0);
  code += (event.shiftKey ? 4 : 0) + (event.altKey ? 8 : 0) + (event.ctrlKey ? 16 : 0);
  if (mouseSgr) return `\x1b[<${code};${x + 1};${y + 1}${kind === 'up' ? 'm' : 'M'}`;
  // The old form has one byte for each number, so it ends at column 94 here.
  if (x > 93 || y > 93) return '';
  return `\x1b[M${String.fromCharCode(32 + (kind === 'up' ? 3 : code), 33 + x, 33 + y)}`;
}
