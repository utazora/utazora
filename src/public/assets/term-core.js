// The terminal itself: reads what a program writes and keeps the grid of cells, the cursor and the history.
// It runs in the room, so a terminal keeps its output while no page is open. It never touches the DOM.
//
// Left out on purpose, because output can come from anywhere: writing the clipboard (OSC 52), reading back the
// title or a setting (CSI 21 t, DECRQSS), answering ENQ, notifications, and links other than http and https.
// The answers that programs do need are fixed text or numbers and never repeat what the program sent.
import { charWidth } from './term-width.js';

export const BOLD = 1;
export const DIM = 2;
export const ITALIC = 4;
export const UNDERLINE = 8;
export const INVERSE = 32;
export const HIDDEN = 64;
export const STRIKE = 128;
const WIDE = 512; // First half of a wide character.
const SPACER = 1024; // Its second half.
export const LINK_SHIFT = 12;

/** Colours are 0 for the default, 1 to 256 for the palette, and this plus the RGB value for the rest. */
export const RGB = 0x1000000;
const CLUSTER = 0x80000000; // The cell holds a character with marks on it, by its number in `clusters`.
const MAX_CLUSTERS = 20_000;
const MAX_LINKS = 4_000;
const MAX_OSC = 4_096;
const TRIM = 1_000;

const GROUND = 0;
const ESCAPE = 1;
const ESCAPE_MORE = 2;
const CSI = 3;
const OSC = 4;
const STRING = 5; // DCS, APC, PM and SOS: read to the end and dropped.

const LINE_DRAWING = '◆▒␉␌␍␊°±␤␋┘┐┌└┼⎺⎻─⎼⎽├┤┴┬│≤≥π≠£·';
/** What the end of a prompt looks like: the row a command was typed on. */
const PROMPT = /[$#%>❯➜λ]/;
const PROMPT_ONLY = /[$#%>❯➜λ]\s*$/;

class Line {
  constructor(cols) {
    this.cells = new Uint32Array(cols * 4); // Character, text colour, background, attributes and link.
    this.wrap = 0; // 1 goes on in the next row, 2 also left its last cell empty for a wide character.
    this.mark = false;
    this.version = 0;
    this.id = -1;
  }

  clear(bg) {
    this.cells.fill(0);
    if (bg) for (let at = 2; at < this.cells.length; at += 4) this.cells[at] = bg;
    this.wrap = 0;
    this.mark = false;
    this.id = -1;
  }
}

const units = new Uint16Array(65_536);

/** Text without what would let output pose as something else: control and direction characters. */
export function plainTitle(text) {
  return String(text || '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function webLink(uri) {
  if (uri.length > 2_000 || !/^https?:\/\/[^\s"<>\\]+$/i.test(uri)) return '';
  try {
    return new URL(uri).href;
  } catch {
    return '';
  }
}

export class Terminal {
  /**
   * @param {object} options
   * @param {(text: string) => void} [options.reply] Gets the answers for the program.
   * @param {boolean} [options.fixedTop] Windows draws the whole screen again after a new size, so rows stay put.
   */
  constructor({ cols = 80, rows = 24, scrollback = 10_000, reply = () => {}, fixedTop = false } = {}) {
    this.cols = cols;
    this.rows = rows;
    this.scrollback = scrollback;
    this.reply = reply;
    this.fixedTop = fixedTop;
    this.decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    this.epoch = 0; // Goes up when rows get new numbers.
    this.clock = 1; // Rows remember it when they change.
    this.background = null; // RGB of the page, for programs that ask whether it is dark.
    this.foreground = null;
    this.clusters = [];
    this.clusterIds = new Map();
    this.links = [''];
    this.linkIds = new Map();
    this.history = [];
    this.base = 0; // Number of the first screen row. The history ends just before it.
    this.reset();
  }

  reset() {
    this.main = Array.from({ length: this.rows }, () => new Line(this.cols));
    this.other = null; // The main screen while a full-screen program shows its own.
    this.lines = this.main;
    this.alt = false;
    this.state = GROUND;
    this.text = '';
    this.title = '';
    this.last = 0;
    this.softReset();
    this.x = 0;
    this.y = 0;
    this.altKeys = true;
    this.mouse = 0;
    this.mouseSgr = false;
    this.focusEvents = false;
    this.bracketedPaste = false;
    this.held = false;
    this.reversed = false;
    this.tabs = null;
    this.savedMain = null;
    this.touchAll();
  }

  softReset() {
    this.fg = 0;
    this.bg = 0;
    this.attr = 0;
    this.top = 0;
    this.bottom = this.rows - 1;
    this.wrapNext = false;
    this.origin = false;
    this.autowrap = true;
    this.insert = false;
    this.newlineMode = false;
    this.appCursor = false;
    this.appKeypad = false;
    this.cursorVisible = true;
    this.cursorShape = 0;
    this.charsets = [false, false];
    this.charset = 0;
    this.saved = null;
  }

  touchAll() {
    for (const line of this.lines) line.version = this.clock;
  }

  // Reading

  write(data) {
    this.parse(typeof data === 'string' ? data : this.decoder.decode(data, { stream: true }));
  }

  parse(text) {
    const end = text.length;
    let at = 0;
    while (at < end) {
      if (this.state === GROUND) {
        const code = text.charCodeAt(at);
        if (code >= 0x20 && code !== 0x7f) at = this.print(text, at, end);
        else {
          at += 1;
          this.control(code);
        }
      } else if (this.state === OSC || this.state === STRING) at = this.string(text, at, end);
      else {
        const code = text.charCodeAt(at);
        at += 1;
        if (code === 0x1b) this.begin(ESCAPE);
        else if (code < 0x20) this.control(code);
        else if (this.state === CSI) this.csiPart(code);
        else this.escapePart(code);
      }
    }
  }

  begin(state) {
    this.state = state;
    this.text = '';
  }

  control(code) {
    switch (code) {
      case 0x08:
        if (this.x > 0) this.x -= 1;
        this.wrapNext = false;
        break;
      case 0x09:
        this.x = this.nextTab(this.x);
        break;
      case 0x0a:
      case 0x0b:
      case 0x0c:
        this.lineFeed();
        if (this.newlineMode) this.x = 0;
        break;
      case 0x0d:
        this.x = 0;
        this.wrapNext = false;
        break;
      case 0x0e:
        this.charset = 1;
        break;
      case 0x0f:
        this.charset = 0;
        break;
      case 0x18:
      case 0x1a:
        this.state = GROUND;
        break;
      case 0x1b:
        this.begin(ESCAPE);
        break;
    }
  }

  escapePart(code) {
    if (this.state === ESCAPE) {
      if (code === 0x5b) return this.begin(CSI);
      if (code === 0x5d) return this.begin(OSC);
      if (code === 0x50 || code === 0x58 || code === 0x5e || code === 0x5f) return this.begin(STRING);
    }
    if (code < 0x30) {
      if (this.text.length < 4) this.text += String.fromCharCode(code);
      this.state = ESCAPE_MORE;
      return;
    }
    const intermediate = this.text;
    this.state = GROUND;
    this.escape(intermediate, String.fromCharCode(code));
  }

  escape(intermediate, final) {
    if (intermediate === '(' || intermediate === ')') {
      this.charsets[intermediate === '(' ? 0 : 1] = final === '0';
      return;
    }
    if (intermediate === '#' && final === '8') {
      for (const line of this.lines) {
        line.clear(0);
        for (let at = 0; at < line.cells.length; at += 4) line.cells[at] = 0x45;
      }
      this.touchAll();
      return;
    }
    if (intermediate) return;
    switch (final) {
      case '7':
        this.saveCursor();
        break;
      case '8':
        this.restoreCursor();
        break;
      case 'D':
        this.lineFeed();
        break;
      case 'E':
        this.lineFeed();
        this.x = 0;
        break;
      case 'M':
        this.wrapNext = false;
        if (this.y === this.top) this.scrollDown(this.top, 1);
        else if (this.y > 0) this.y -= 1;
        break;
      case 'H':
        this.tabStops()[this.x] = 1;
        break;
      case '=':
        this.appKeypad = true;
        break;
      case '>':
        this.appKeypad = false;
        break;
      case 'c':
        this.reset();
        break;
    }
  }

  /** Titles and links, or a string that is dropped. Ends with BEL or ESC \. */
  string(text, at, end) {
    while (at < end) {
      const code = text.charCodeAt(at);
      at += 1;
      if (code === 0x07 && this.state === OSC) {
        this.state = GROUND;
        this.osc(this.text);
        return at;
      }
      if (code === 0x1b) {
        // The backslash that follows is an escape of its own and does nothing.
        const done = this.state === OSC ? this.text : null;
        this.begin(ESCAPE);
        if (done !== null) this.osc(done);
        return at;
      }
      if (code === 0x18 || code === 0x1a) {
        this.state = GROUND;
        return at;
      }
      if (this.state === OSC && code >= 0x20 && this.text.length <= MAX_OSC) this.text += text[at - 1];
    }
    return at;
  }

  osc(text) {
    if (text.length > MAX_OSC) return;
    const [, code, rest = ''] = /^(\d{1,4})(?:;([^]*))?$/.exec(text) || [];
    if (code === '0' || code === '2') this.title = plainTitle(rest);
    else if (code === '8') this.openLink(rest);
    else if ((code === '10' || code === '11') && rest === '?') {
      const rgb = code === '10' ? this.foreground : this.background;
      if (!Number.isInteger(rgb)) return;
      const part = (shift) => ((rgb >> shift) & 255).toString(16).padStart(2, '0').repeat(2);
      this.reply(`\x1b]${code};rgb:${part(16)}/${part(8)}/${part(0)}\x1b\\`);
    }
  }

  openLink(rest) {
    const uri = webLink(rest.slice(rest.indexOf(';') + 1));
    let id = 0;
    if (uri) {
      id = this.linkIds.get(uri) || 0;
      if (!id && this.links.length <= MAX_LINKS) {
        id = this.links.push(uri) - 1;
        this.linkIds.set(uri, id);
      }
    }
    this.attr = (this.attr & ((1 << LINK_SHIFT) - 1)) | (id << LINK_SHIFT);
  }

  csiPart(code) {
    if (code < 0x40) {
      if (this.text.length < 256) this.text += String.fromCharCode(code);
      return;
    }
    this.state = GROUND;
    if (code === 0x7f || this.text.length >= 256) return;
    const [, prefix, body, intermediate] = /^([<=>?]?)([\d;:]*)([ -/]*)$/.exec(this.text) || [];
    if (prefix === undefined) return;
    this.csi(prefix, body, intermediate, String.fromCharCode(code));
  }

  csi(prefix, body, intermediate, final) {
    const params = body.split(';', 32).map((part) => Math.min(parseInt(part, 10) || 0, 65_535));
    const n = params[0] || 1;
    const key = prefix + intermediate + final;
    if (key === 'm') return this.style(body);
    if (key === '?h' || key === '?l') return params.forEach((mode) => this.setMode(mode, final === 'h'));
    this.wrapNext = this.wrapNext && !'ABCDEFGHdfa`e@PLMXJK'.includes(key);
    switch (key) {
      case 'A':
        this.y = Math.max(this.y - n, this.y >= this.top ? this.top : 0);
        break;
      case 'B':
      case 'e':
        this.y = Math.min(this.y + n, this.y <= this.bottom ? this.bottom : this.rows - 1);
        break;
      case 'C':
      case 'a':
        this.x = Math.min(this.x + n, this.cols - 1);
        break;
      case 'D':
        this.x = Math.max(this.x - n, 0);
        break;
      case 'E':
        this.y = Math.min(this.y + n, this.y <= this.bottom ? this.bottom : this.rows - 1);
        this.x = 0;
        break;
      case 'F':
        this.y = Math.max(this.y - n, this.y >= this.top ? this.top : 0);
        this.x = 0;
        break;
      case 'G':
      case '`':
        this.x = Math.min(n, this.cols) - 1;
        break;
      case 'H':
      case 'f':
        this.moveTo(n - 1, (params[1] || 1) - 1);
        break;
      case 'd':
        this.moveTo(n - 1, this.x);
        break;
      case 'I':
        for (let i = 0; i < Math.min(n, this.cols); i += 1) this.x = this.nextTab(this.x);
        break;
      case 'Z':
        for (let i = 0; i < Math.min(n, this.cols); i += 1) this.x = this.lastTab(this.x);
        break;
      case 'J':
      case '?J':
        this.eraseScreen(params[0]);
        break;
      case 'K':
      case '?K':
        if (params[0] === 0) this.erase(this.y, this.x, this.cols);
        else if (params[0] === 1) this.erase(this.y, 0, this.x + 1);
        else if (params[0] === 2) this.erase(this.y, 0, this.cols);
        break;
      case 'X':
        this.erase(this.y, this.x, this.x + n);
        break;
      case '@':
        this.shiftCells(n);
        break;
      case 'P':
        this.shiftCells(-n);
        break;
      case 'L':
        if (this.y >= this.top && this.y <= this.bottom) this.scrollDown(this.y, n);
        this.x = 0;
        break;
      case 'M':
        if (this.y >= this.top && this.y <= this.bottom) this.scrollUp(this.y, n);
        this.x = 0;
        break;
      case 'S':
        this.scrollUp(this.top, n);
        break;
      case 'T':
      case '^':
        if (params.length === 1) this.scrollDown(this.top, n);
        break;
      case 'b':
        if (this.last) this.print(String.fromCodePoint(this.last).repeat(Math.min(n, this.cols * this.rows)));
        break;
      case 'g':
        if (params[0] === 0) this.tabStops()[this.x] = 0;
        else if (params[0] === 3) this.tabStops().fill(0);
        break;
      case 'h':
      case 'l':
        for (const mode of params) {
          if (mode === 4) this.insert = final === 'h';
          else if (mode === 20) this.newlineMode = final === 'h';
        }
        break;
      case 'r': {
        const top = n - 1;
        const bottom = Math.min(params[1] || this.rows, this.rows) - 1;
        if (top < bottom) {
          this.top = top;
          this.bottom = bottom;
          this.moveTo(0, 0);
        }
        break;
      }
      case 's':
        this.saveCursor();
        break;
      case 'u':
        this.restoreCursor();
        break;
      case 'c':
        if (params[0] === 0) this.reply('\x1b[?62;22c');
        break;
      case '>c':
        if (params[0] === 0) this.reply('\x1b[>0;277;0c');
        break;
      case 'n':
      case '?n': {
        const row = this.y - (this.origin ? this.top : 0) + 1;
        if (key === 'n' && params[0] === 5) this.reply('\x1b[0n');
        else if (params[0] === 6) this.reply(`\x1b[${prefix}${row};${this.x + 1}R`);
        break;
      }
      case '?$p':
        this.reply(`\x1b[?${params[0]};${this.modeState(params[0])}$y`);
        break;
      case '!p':
        this.softReset();
        break;
      case ' q':
        this.cursorShape = params[0] <= 6 ? params[0] : 0;
        break;
    }
  }

  setMode(mode, on) {
    switch (mode) {
      case 1:
        this.appCursor = on;
        break;
      case 5:
        this.reversed = on;
        break;
      case 6:
        this.origin = on;
        this.moveTo(0, 0);
        break;
      case 7:
        this.autowrap = on;
        break;
      case 25:
        this.cursorVisible = on;
        break;
      case 47:
      case 1047:
        this.showAlt(on);
        break;
      case 1048:
        if (on) this.saveCursor();
        else this.restoreCursor();
        break;
      case 1049:
        if (on && !this.alt) this.saveCursor();
        this.showAlt(on);
        if (!on) this.restoreCursor();
        break;
      case 1000:
      case 1002:
      case 1003:
        this.mouse = on ? mode : 0;
        break;
      case 1004:
        this.focusEvents = on;
        break;
      case 1006:
        this.mouseSgr = on;
        break;
      case 1007:
        this.altKeys = on;
        break;
      case 2004:
        this.bracketedPaste = on;
        break;
      case 2026:
        this.held = on;
        break;
    }
  }

  /** 1 is on, 2 is off, 0 is unknown here. */
  modeState(mode) {
    const known = {
      1: this.appCursor,
      6: this.origin,
      7: this.autowrap,
      25: this.cursorVisible,
      1000: this.mouse === 1000,
      1002: this.mouse === 1002,
      1003: this.mouse === 1003,
      1004: this.focusEvents,
      1006: this.mouseSgr,
      1007: this.altKeys,
      1049: this.alt,
      2004: this.bracketedPaste,
      2026: this.held,
    };
    return mode in known ? (known[mode] ? 1 : 2) : 0;
  }

  style(body) {
    const parts = body.split(';');
    for (let i = 0; i < parts.length; i += 1) {
      const [code, ...sub] = parts[i].split(':').map((part) => parseInt(part, 10) || 0);
      if (code === 38 || code === 48 || code === 58) {
        let colour = -1;
        if (sub.length) {
          // 38:5:n, 38:2:r:g:b, or with a colour space in front of the red.
          if (sub[0] === 5) colour = (sub[1] & 255) + 1;
          else if (sub[0] === 2 && sub.length >= 4) colour = rgb(...sub.slice(-3));
        } else if (parseInt(parts[i + 1], 10) === 5) {
          colour = (parseInt(parts[i + 2], 10) & 255) + 1;
          i += 2;
        } else if (parseInt(parts[i + 1], 10) === 2) {
          colour = rgb(...parts.slice(i + 2, i + 5));
          i += 4;
        }
        if (colour >= 0 && code === 38) this.fg = colour;
        else if (colour >= 0 && code === 48) this.bg = colour;
      } else if (code >= 30 && code <= 37) this.fg = code - 29;
      else if (code >= 40 && code <= 47) this.bg = code - 39;
      else if (code >= 90 && code <= 97) this.fg = code - 81;
      else if (code >= 100 && code <= 107) this.bg = code - 91;
      else this.attribute(code, sub);
    }
  }

  attribute(code, sub) {
    const on = (bit) => {
      this.attr |= bit;
    };
    const off = (bits) => {
      this.attr &= ~bits;
    };
    switch (code) {
      case 0:
        this.fg = 0;
        this.bg = 0;
        this.attr = (this.attr >>> LINK_SHIFT) << LINK_SHIFT;
        break;
      case 1:
        on(BOLD);
        break;
      case 2:
        on(DIM);
        break;
      case 3:
        on(ITALIC);
        break;
      case 4:
        if (sub.length && sub[0] === 0) off(UNDERLINE);
        else on(UNDERLINE);
        break;
      case 7:
        on(INVERSE);
        break;
      case 8:
        on(HIDDEN);
        break;
      case 9:
        on(STRIKE);
        break;
      case 21:
        on(UNDERLINE);
        break;
      case 22:
        off(BOLD | DIM);
        break;
      case 23:
        off(ITALIC);
        break;
      case 24:
        off(UNDERLINE);
        break;
      case 27:
        off(INVERSE);
        break;
      case 28:
        off(HIDDEN);
        break;
      case 29:
        off(STRIKE);
        break;
      case 39:
        this.fg = 0;
        break;
      case 49:
        this.bg = 0;
        break;
    }
  }

  // Writing cells

  print(text, at = 0, end = text.length) {
    const { cols } = this;
    let line = this.lines[this.y];
    line.version = this.clock;
    while (at < end) {
      let cp = text.charCodeAt(at);
      if (cp < 0x20 || cp === 0x7f) break;
      at += 1;
      if (cp >= 0xd800 && cp < 0xdc00 && at < end) {
        cp = text.codePointAt(at - 1);
        if (cp > 0xffff) at += 1;
      }
      if (cp >= 0x80 && cp < 0xa0) continue;
      if (cp >= 0x5f && cp < 0x7f && this.charsets[this.charset]) {
        cp = cp === 0x5f ? 0x20 : LINE_DRAWING.charCodeAt(cp - 0x60);
      }
      const width = cp < 0x300 && cp !== 0xad ? 1 : charWidth(cp);
      if (width === 0) {
        this.join(line, this.wrapNext ? this.x : this.x - 1, cp);
        continue;
      }
      if (this.wrapNext || (width === 2 && this.x === cols - 1)) {
        if (this.autowrap && width <= cols) {
          line.wrap = 1;
          if (!this.wrapNext) {
            this.clearCells(line, this.x, cols);
            line.wrap = 2;
          }
          this.x = 0;
          this.lineFeed();
          line = this.lines[this.y];
          line.version = this.clock;
        } else if (width === 2) {
          if (cols < 2) continue;
          this.x = cols - 2;
        }
        this.wrapNext = false;
      }
      if (this.insert) this.shiftCells(width);
      const cells = line.cells;
      const cell = this.x * 4;
      if (cells[cell + 3] & SPACER) this.halve(cells, cell - 4);
      if (cells[cell + (width - 1) * 4 + 3] & WIDE) this.halve(cells, cell + width * 4);
      cells[cell] = cp;
      cells[cell + 1] = this.fg;
      cells[cell + 2] = this.bg;
      cells[cell + 3] = this.attr;
      if (width === 2) {
        cells[cell + 3] |= WIDE;
        cells[cell + 4] = 0;
        cells[cell + 5] = this.fg;
        cells[cell + 6] = this.bg;
        cells[cell + 7] = this.attr | SPACER;
      }
      this.last = cp;
      this.x += width;
      if (this.x >= cols) {
        this.x = cols - 1;
        this.wrapNext = true;
        line.wrap = 0;
      }
    }
    return at;
  }

  /** What is left of a wide character after half of it was written over. */
  halve(cells, cell) {
    cells[cell] = 0;
    cells[cell + 3] = 0;
  }

  join(line, x, cp) {
    if (x > 0 && line.cells[x * 4 + 3] & SPACER) x -= 1;
    if (x < 0) return;
    const before = line.cells[x * 4];
    const text = (before & CLUSTER ? this.clusters[before & ~CLUSTER] : String.fromCodePoint(before || 0x20)) + String.fromCodePoint(cp);
    let id = this.clusterIds.get(text);
    if (id === undefined) {
      if (text.length > 16 || this.clusters.length >= MAX_CLUSTERS) return;
      id = this.clusters.push(text) - 1;
      this.clusterIds.set(text, id);
    }
    line.cells[x * 4] = CLUSTER + id;
  }

  clearCells(line, from, to) {
    const { cells } = line;
    if (from > 0 && from < this.cols && cells[from * 4 + 3] & SPACER) this.halve(cells, (from - 1) * 4);
    if (to < this.cols && cells[to * 4 + 3] & SPACER) this.halve(cells, to * 4);
    cells.fill(0, from * 4, to * 4);
    if (this.bg) for (let at = from * 4 + 2; at < to * 4; at += 4) cells[at] = this.bg;
    if (to >= this.cols) line.wrap = 0;
    line.version = this.clock;
  }

  erase(y, from, to) {
    this.clearCells(this.lines[y], from, Math.min(to, this.cols));
  }

  eraseScreen(what) {
    if (what === 3) {
      if (!this.alt) this.history = [];
      return;
    }
    const from = what === 0 ? this.y + 1 : 0;
    const to = what === 1 ? this.y : this.rows;
    if (what === 0) this.erase(this.y, this.x, this.cols);
    else if (what === 1) this.erase(this.y, 0, this.x + 1);
    if (what > 2) return;
    for (let y = from; y < to; y += 1) this.erase(y, 0, this.cols);
  }

  /** Moves what is right of the cursor. A negative number pulls it in. */
  shiftCells(n) {
    const line = this.lines[this.y];
    const { cells } = line;
    const from = this.x * 4;
    const by = Math.min(Math.abs(n), this.cols - this.x);
    if (cells[from + 3] & SPACER) this.clearCells(line, this.x - 1, this.x + 1);
    if (n > 0) {
      cells.copyWithin(from + by * 4, from, cells.length - by * 4);
      this.clearCells(line, this.x, this.x + by);
      if (cells[cells.length - 1] & WIDE) this.halve(cells, cells.length - 4);
    } else {
      cells.copyWithin(from, from + by * 4);
      this.clearCells(line, this.cols - by, this.cols);
      if (cells[from + 3] & SPACER) this.halve(cells, from);
    }
    line.wrap = 0;
    line.version = this.clock;
  }

  // Moving

  moveTo(y, x) {
    const top = this.origin ? this.top : 0;
    this.y = Math.min(y + top, this.origin ? this.bottom : this.rows - 1);
    this.x = Math.min(x, this.cols - 1);
    this.wrapNext = false;
  }

  lineFeed() {
    this.wrapNext = false;
    if (this.y === this.bottom) this.scrollUp(this.top, 1);
    else if (this.y < this.rows - 1) this.y += 1;
  }

  scrollUp(top, n) {
    for (let i = Math.min(n, this.bottom - top + 1); i > 0; i -= 1) {
      const line = this.lines[top];
      if (top === 0 && !this.alt) this.remember(line);
      this.lines.splice(top, 1);
      line.clear(this.bg);
      line.version = this.clock;
      this.lines.splice(this.bottom, 0, line);
    }
  }

  scrollDown(top, n) {
    for (let i = Math.min(n, this.bottom - top + 1); i > 0; i -= 1) {
      const [line] = this.lines.splice(this.bottom, 1);
      line.clear(this.bg);
      line.version = this.clock;
      this.lines.splice(top, 0, line);
    }
  }

  remember(line) {
    if (line.id !== this.base) line.version = this.clock;
    this.history.push(this.pack(line));
    this.base += 1;
    if (this.history.length >= this.scrollback + TRIM) this.history.splice(0, this.history.length - this.scrollback);
  }

  tabStops() {
    this.tabs ||= Uint8Array.from({ length: this.cols }, (_, x) => (x % 8 === 0 ? 1 : 0));
    return this.tabs;
  }

  nextTab(x) {
    const stops = this.tabStops();
    for (let at = x + 1; at < this.cols; at += 1) if (stops[at]) return at;
    return this.cols - 1;
  }

  lastTab(x) {
    const stops = this.tabStops();
    for (let at = x - 1; at > 0; at -= 1) if (stops[at]) return at;
    return 0;
  }

  saveCursor() {
    const { x, y, fg, bg, attr, wrapNext, origin, charset } = this;
    this.saved = { x, y, fg, bg, attr, wrapNext, origin, charset, charsets: [...this.charsets] };
  }

  restoreCursor() {
    const saved = this.saved || { x: 0, y: 0, fg: 0, bg: 0, attr: 0, wrapNext: false, origin: false, charset: 0, charsets: [false, false] };
    Object.assign(this, saved, { charsets: [...saved.charsets] });
    this.x = Math.min(this.x, this.cols - 1);
    this.y = Math.min(this.y, this.rows - 1);
  }

  showAlt(on) {
    if (on === this.alt) return;
    this.wrapNext = false;
    if (on) {
      this.savedMain = this.saved;
      this.lines = Array.from({ length: this.rows }, () => new Line(this.cols));
    } else {
      this.lines = this.main;
      this.saved = this.savedMain;
    }
    this.alt = on;
    this.touchAll();
  }

  // Rows as the page gets them: `t` the text, `r` runs of [cells, colour, background, attributes], `w` wraps.

  pack(line) {
    const { cells } = line;
    let end = cells.length / 4;
    if (!line.wrap) {
      while (end > 0) {
        const at = (end - 1) * 4;
        if (cells[at + 1] || cells[at + 2] || cells[at + 3] || (cells[at] && cells[at] !== 0x20)) break;
        end -= 1;
      }
    }
    let size = 0;
    let text = '';
    let runs = null;
    let start = 0;
    let [fg, bg, attr] = [0, 0, 0];
    const close = (to) => {
      if (to > start) (runs ||= []).push(to - start, fg, bg, attr);
      start = to;
    };
    for (let x = 0; x < end; x += 1) {
      const at = x * 4;
      const look = cells[at + 3] & ~(WIDE | SPACER);
      if (cells[at + 1] !== fg || cells[at + 2] !== bg || look !== attr) {
        close(x);
        fg = cells[at + 1];
        bg = cells[at + 2];
        attr = look;
      }
      if (cells[at + 3] & SPACER) continue;
      const cp = cells[at] || 0x20;
      if (cp < 0x10000) units[size++] = cp;
      else if (cp & CLUSTER) {
        const cluster = this.clusters[cp & ~CLUSTER];
        for (let i = 0; i < cluster.length; i += 1) units[size++] = cluster.charCodeAt(i);
      } else {
        units[size++] = 0xd800 + ((cp - 0x10000) >> 10);
        units[size++] = 0xdc00 + ((cp - 0x10000) & 0x3ff);
      }
      if (size > units.length - 32) {
        text += fromUnits(size);
        size = 0;
      }
    }
    if (runs || fg || bg || attr) close(end);
    text += fromUnits(size);
    return { t: text, r: runs, w: line.wrap, n: end, m: line.mark, v: line.version };
  }

  unpack(row, line) {
    let x = 0;
    let run = 0;
    let left = row.r ? row.r[0] : Infinity;
    const { cells } = line;
    for (const char of row.t) {
      const cp = char.codePointAt(0);
      const width = charWidth(cp);
      if (width === 0) {
        this.join(line, x - 1, cp);
        continue;
      }
      if ((x + width) * 4 > cells.length) break;
      while (left === 0) {
        run += 4;
        left = row.r[run];
      }
      const at = x * 4;
      cells[at] = cp;
      for (let half = 0; half < width; half += 1) {
        if (row.r) cells.set([row.r[run + 1], row.r[run + 2], row.r[run + 3]], at + half * 4 + 1);
        if (width === 2) cells[at + half * 4 + 3] |= half ? SPACER : WIDE;
      }
      x += width;
      left -= width;
    }
    line.wrap = row.w;
    line.mark = row.m;
    line.version = this.clock;
    return line;
  }

  get first() {
    return this.base - Math.min(this.history.length, this.scrollback);
  }

  /** One row by its number, from the history or the main screen. */
  row(id) {
    if (id >= this.base) return id < this.base + this.rows ? this.pack(this.main[id - this.base]) : null;
    return id >= this.first ? this.history[this.history.length - (this.base - id)] : null;
  }

  /** Rows with a number from `from` up to `to`, as [number, text, runs, wraps]. */
  rowsBetween(from, to) {
    const rows = [];
    for (let id = Math.max(from, this.first); id < Math.min(to, this.base); id += 1) rows.push(wire(id, this.row(id)));
    return rows;
  }

  /**
   * What changed since the last call with the same `seen`, which belongs to one page and starts as {}.
   * A page that fell far behind gets the newest rows and is told which ones to ask for again.
   */
  changes(seen, { most = 200 } = {}) {
    if (seen.epoch !== this.epoch) Object.assign(seen, { epoch: this.epoch, base: Math.max(this.first, this.base - most), main: 0, alt: 0 });
    const rows = [];
    let forget = null;
    let from = Math.max(seen.base, this.first);
    if (this.base - from > most) {
      forget = [from, this.base - most];
      from = this.base - most;
    }
    for (let id = from; id < this.base; id += 1) {
      const row = this.row(id);
      if (row.v > seen.main) rows.push(wire(id, row));
    }
    this.main.forEach((line, y) => {
      // A row that moved within the screen has a new number, so it counts as new.
      if (line.id !== this.base + y) {
        line.id = this.base + y;
        line.version = this.clock;
      }
      if (line.version > seen.main) rows.push(wire(line.id, this.pack(line)));
    });
    seen.main = this.clock;
    seen.base = this.base;
    const screen = [];
    if (this.alt) {
      this.lines.forEach((line, y) => {
        if (line.id !== y) {
          line.id = y;
          line.version = this.clock;
        }
        if (line.version > seen.alt) screen.push(wire(y, this.pack(line)));
      });
      seen.alt = this.clock;
    }
    this.clock += 1;
    return {
      epoch: this.epoch,
      cols: this.cols,
      rows: this.rows,
      first: this.first,
      base: this.base,
      alt: this.alt,
      changed: rows,
      screen,
      forget,
      cursor: [this.x, this.y, this.cursorVisible, this.cursorShape],
      reversed: this.reversed,
      keys: {
        appCursor: this.appCursor,
        bracketedPaste: this.bracketedPaste,
        mouse: this.mouse,
        mouseSgr: this.mouseSgr,
        focusEvents: this.focusEvents,
        altKeys: this.altKeys,
      },
      title: this.title,
      links: this.links.length,
    };
  }

  // Size

  resize(cols, rows) {
    if (cols === this.cols && rows === this.rows) return;
    const { alt } = this;
    if (alt) {
      // The full-screen program draws again by itself, so its rows are only cut or filled.
      this.lines = Array.from({ length: rows }, (_, y) => {
        const line = new Line(cols);
        if (this.lines[y]) line.cells.set(this.lines[y].cells.subarray(0, cols * 4));
        if (line.cells[cols * 4 - 1] & WIDE) this.halve(line.cells, cols * 4 - 4);
        return line;
      });
    }
    const cursor = alt ? { x: this.savedMain?.x || 0, y: this.savedMain?.y || 0 } : { x: this.x, y: this.y };
    // A full row leaves the cursor behind its last cell until the next character.
    if (alt ? this.savedMain?.wrapNext : this.wrapNext) cursor.x += 1;
    if (cols !== this.cols) this.reflow(cols, cursor);
    if (rows !== this.rows) this.setRows(rows, cursor);
    this.cols = cols;
    this.rows = rows;
    this.top = 0;
    this.bottom = rows - 1;
    this.tabs = null;
    cursor.wrapNext = cursor.x >= cols;
    cursor.x = Math.min(cursor.x, cols - 1);
    this.wrapNext = false;
    if (alt) {
      if (this.savedMain) Object.assign(this.savedMain, cursor);
      this.x = Math.min(this.x, cols - 1);
      this.y = Math.min(this.y, rows - 1);
    } else {
      this.lines = this.main;
      Object.assign(this, cursor);
    }
    this.touchAll();
  }

  setRows(rows, cursor) {
    const { main } = this;
    while (main.length > rows) {
      const last = main.length - 1;
      if (cursor.y < last && this.pack(main[last]).n === 0) main.pop();
      else if (cursor.y > 0) {
        this.remember(main.shift());
        cursor.y -= 1;
      } else main.pop();
    }
    while (main.length < rows) {
      if (!this.fixedTop && this.history.length && cursor.y === main.length - 1) {
        main.unshift(this.unpack(this.history.pop(), new Line(main[0].cells.length / 4)));
        this.base -= 1;
        cursor.y += 1;
      } else main.push(new Line(main[0].cells.length / 4));
    }
  }

  /** Wraps the lines again for a new width. Rows get new numbers. */
  reflow(cols, cursor) {
    let used = this.main.length;
    while (used > cursor.y + 1 && this.pack(this.main[used - 1]).n === 0) used -= 1;
    const old = [...this.history.slice(-this.scrollback), ...this.main.slice(0, used).map((line) => this.pack(line))];
    const top = old.length - used;
    const points = [
      { row: top, x: 0 },
      { row: top + cursor.y, x: cursor.x },
    ];
    const rows = [];
    for (let from = 0; from < old.length; ) {
      let to = from;
      while (old[to].w && to < old.length - 1) to += 1;
      const start = rows.length;
      if (from === to && old[from].n <= cols && !old[from].w) {
        rows.push(old[from]);
        for (const point of points) if (point.row === from) point.at = [start, point.x];
      } else this.rewrap(old, from, to, cols, rows, points);
      from = to + 1;
    }
    const [screen, place] = points.map((point) => point.at);
    let first = Math.max(screen[0], rows.length - this.main.length);
    first = Math.min(first, place[0]);
    this.history = rows.slice(Math.max(0, first - this.scrollback), first);
    for (const row of this.history) row.v = this.clock;
    this.main = Array.from({ length: this.main.length }, (_, y) => {
      const line = new Line(cols);
      return rows[first + y] ? this.unpack(rows[first + y], line) : line;
    });
    this.base = this.history.length;
    this.epoch += 1;
    [cursor.y, cursor.x] = [place[0] - first, place[1]];
  }

  /** One long line, from several old rows to several new ones. */
  rewrap(old, from, to, cols, rows, points) {
    const wide = old.slice(from, to + 1);
    const line = new Line(wide.reduce((sum, row) => sum + Math.max(row.n, 1), 0));
    let length = 0;
    for (let i = 0; i < wide.length; i += 1) {
      for (const point of points) if (point.row === from + i) point.offset = length + point.x;
      const part = new Line(Math.max(wide[i].n, 1));
      this.unpack(wide[i], part);
      const cells = wide[i].n - (wide[i].w === 2 ? 1 : 0);
      line.cells.set(part.cells.subarray(0, cells * 4), length * 4);
      length += cells;
    }
    const inside = points.filter((point) => point.row >= from && point.row <= to);
    let at = 0;
    do {
      let next = Math.min(at + cols, length);
      const split = next < length && Boolean(line.cells[next * 4 + 3] & SPACER);
      const row = new Line(cols);
      if (split && cols === 1) next += 1; // No room for it at all.
      else {
        if (split) next -= 1;
        row.cells.set(line.cells.subarray(at * 4, next * 4));
      }
      const more = next < length;
      row.wrap = more ? (split ? 2 : 1) : 0;
      row.mark = at === 0 && wide[0].m;
      row.version = this.clock;
      for (const point of inside) {
        if (point.offset >= at && (point.offset < next || !more)) point.at = [rows.length, point.offset - at];
      }
      rows.push(this.pack(row));
      at = Math.max(next, at + 1);
    } while (at < length);
  }

  // Reading it back

  /** Remembers the row a command was entered on, for "the last output". */
  markInput() {
    if (this.alt) return;
    let y = this.y;
    while (y > 0 && this.main[y - 1].wrap) y -= 1;
    this.main[y].mark = true;
  }

  /** Rows as text, with wrapped rows in one line and without the blanks at the end. */
  textBetween(from, to) {
    let text = '';
    for (let id = Math.max(from, this.first); id < to; id += 1) {
      const row = this.row(id);
      if (!row) break;
      text += row.w ? (row.w === 2 ? row.t.slice(0, -1) : row.t) : `${row.t.trimEnd()}\n`;
    }
    return text.replace(/\n+$/, '');
  }

  screenText() {
    return this.lines.map((line) => this.pack(line).t.trimEnd()).join('\n').replace(/\n+$/, '');
  }

  /** The last command with what it wrote, or the screen of a full-screen program. */
  lastOutput({ mostRows = 400 } = {}) {
    if (this.alt) return this.screenText();
    let end = this.base + this.y + 1;
    // The empty prompt that waits for the next command is not output.
    const waiting = this.row(end - 1);
    if (!waiting.m && PROMPT_ONLY.test(waiting.t)) end -= 1;
    const oldest = Math.max(this.first, end - mostRows);
    let any = null;
    for (let id = end - 1; id >= oldest; id -= 1) {
      const row = this.row(id);
      if (!row.m || !this.textBetween(id + 1, end).trim()) continue;
      if (PROMPT.test(row.t)) return this.textBetween(id, end);
      any ??= id;
    }
    return this.textBetween(any ?? oldest, end);
  }

  /** Every place a text occurs, oldest first, as [row, cell, row, cell] with the end not included. */
  find(query, { most = 1_000 } = {}) {
    const wanted = String(query || '').toLowerCase();
    if (!wanted) return [];
    const found = [];
    const end = this.alt ? this.rows : this.base + this.rows;
    for (let id = this.alt ? 0 : this.first; id < end; ) {
      const parts = [];
      let text = '';
      let row;
      do {
        row = this.alt ? this.pack(this.lines[id]) : this.row(id);
        parts.push({ id, start: text.length, t: row.t });
        text += row.w === 2 ? row.t.slice(0, -1) : row.t;
        id += 1;
      } while (row.w && id < end);
      // Some capitals have a longer small form, which would move the places.
      const small = text.toLowerCase();
      const line = small.length === text.length ? small : text;
      for (let at = line.indexOf(wanted); at >= 0; at = line.indexOf(wanted, at + wanted.length)) {
        found.push([...place(parts, at), ...place(parts, at + wanted.length - 1, true)]);
      }
    }
    return found.slice(-most);
  }
}

function rgb(r, g, b) {
  const part = (value) => Math.min(parseInt(value, 10) || 0, 255);
  return RGB + (part(r) << 16) + (part(g) << 8) + part(b);
}

function fromUnits(size) {
  let text = '';
  for (let at = 0; at < size; at += 8_192) text += String.fromCharCode.apply(null, units.subarray(at, Math.min(at + 8_192, size)));
  return text;
}

function wire(id, row) {
  return [id, row.t, row.r, row.w];
}

function place(parts, at, after = false) {
  let part = parts[0];
  for (const next of parts) if (next.start <= at) part = next;
  return [part.id, cellAt(part.t, at - part.start + (after ? 1 : 0))];
}

/** The cell where the character at this place in the text starts. */
export function cellAt(text, index) {
  let x = 0;
  let at = 0;
  for (const char of text) {
    if (at >= index) break;
    at += char.length;
    x += charWidth(char.codePointAt(0));
  }
  return x;
}
