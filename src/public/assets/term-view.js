// Draws a terminal on a canvas and turns keys, touches and the mouse into what the program in it gets.
// The rows come from the room (see term-core.js). This only keeps the ones it was sent, by their number.
import { BOLD, DIM, HIDDEN, INVERSE, ITALIC, LINK_SHIFT, RGB, STRIKE, UNDERLINE } from './term-core.js';
import { cleanPaste, controlCharacter, encodeKey, encodeMouse, linesRun, typedBetween, wrapPaste } from './term-input.js';
import { charWidth } from './term-width.js';
import { t } from './i18n.js';

const PAD = 8;
const LOAD = 200;
const WEB_ADDRESS = /https?:\/\/[^\s"'<>`{}|\\^\u0000-\u0020\u2500-\u259f]+/gi;
const WORD = /[\p{L}\p{N}_./\\~:@%+#=?&-]/u;
/** Arms of the box characters U+2500 to U+257F: up, right, down, left. 1 is thin, 2 thick, 3 double. */
const BOX = `
  0101 0202 1010 2020 0101 0202 1010 2020 0101 0202 1010 2020 0110 0210 0120 0220
  0011 0012 0021 0022 1100 1200 2100 2200 1001 1002 2001 2002 1110 1210 2110 1120
  2120 2210 1220 2220 1011 1012 2011 1021 2021 2012 1022 2022 0111 0112 0211 0212
  0121 0122 0221 0222 1101 1102 1201 1202 2101 2102 2201 2202 1111 1112 1211 1212
  2111 1121 2121 2112 2211 1122 1221 2212 1222 2122 2221 2222 0101 0202 1010 2020
  0303 3030 0310 0130 0330 0013 0031 0033 1300 3100 3300 1003 3001 3003 1310 3130
  3330 1013 3031 3033 0313 0131 0333 1303 3101 3303 1313 3131 3333 0110 0011 1001
  1100 0000 0000 0000 0001 1000 0100 0010 0002 2000 0200 0020 0201 1020 0102 2010`.trim().split(/\s+/);

const isMac = /mac|iphone|ipad/i.test(globalThis.navigator?.platform || '');
const isTouch = () => matchMedia('(pointer: coarse)').matches;

/** Calls `each(text, colour, background, attributes, column)` for the runs of a row. */
function eachRun([, text, runs], each) {
  if (!runs) return each(text, 0, 0, 0, 0);
  let at = 0;
  let x = 0;
  for (let run = 0; run < runs.length; run += 4) {
    const from = at;
    let left = runs[run];
    while (at < text.length) {
      const cp = text.codePointAt(at);
      const width = cp < 0x300 ? 1 : charWidth(cp);
      if (width > left) break;
      if (width === 0 && left === 0 && at === from) break;
      left -= width;
      at += cp > 0xffff ? 2 : 1;
      if (left === 0 && (text.charCodeAt(at) < 0x300 || at >= text.length || charWidth(text.codePointAt(at)) > 0)) break;
    }
    each(text.slice(from, at), runs[run + 1], runs[run + 2], runs[run + 3], x);
    x += runs[run];
  }
  return undefined;
}

/** The characters of a row by cell: { char, x, width }. */
function cellsOf(text) {
  const cells = [];
  let x = 0;
  for (const char of text) {
    const width = charWidth(char.codePointAt(0));
    if (width === 0 && cells.length) cells.at(-1).char += char;
    else {
      cells.push({ char, x, width: width || 1 });
      x += width || 1;
    }
  }
  return cells;
}

const before = (a, b) => a.id < b.id || (a.id === b.id && a.x < b.x);

export class TerminalView {
  /**
   * @param {HTMLElement} host
   * @param {object} on
   * @param {(text: string) => void} on.keys
   * @param {(cols: number, rows: number) => void} on.size
   * @param {(from: number, to: number) => void} on.rows Older rows are missing.
   * @param {(text: string, lines: number) => Promise<boolean>} on.confirmPaste
   * @param {() => void} on.selection
   * @param {(event: KeyboardEvent) => boolean} on.shortcut True when the panel took the key.
   */
  constructor(host, on) {
    this.host = host;
    this.on = on;
    host.replaceChildren();
    const make = (tag, name, parent) => {
      const el = document.createElement(tag);
      el.className = name;
      parent.append(el);
      return el;
    };
    this.scroller = make('div', 'tty-scroll', host);
    this.space = make('div', 'tty-space', this.scroller);
    this.canvas = make('canvas', 'tty-canvas', this.space);
    this.canvas.setAttribute('aria-hidden', 'true');
    this.reader = make('pre', 'sr-only tty-reader', host);
    this.input = make('textarea', 'tty-input', host);
    Object.assign(this.input, { rows: 1, spellcheck: false, autocapitalize: 'off', autocomplete: 'off', wrap: 'off' });
    this.input.setAttribute('autocorrect', 'off');
    this.input.setAttribute('aria-label', t('Terminal'));
    this.probe = make('span', 'tty-probe', host);
    this.pixel = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    this.draw = this.canvas.getContext('2d', { alpha: false });
    this.ctrl = false; // The Ctrl key of the row for phones, for one character.
    this.places = [];
    this.place = -1;
    this.reset();
    this.listen();
    this.restyle();
  }

  reset() {
    this.rows = new Map();
    this.screen = new Map();
    this.view = null;
    this.links = [''];
    this.selection = null;
    this.follow = true;
    this.asked = new Set();
    this.held = '';
    this.input.value = '';
    this.paint();
  }

  destroy() {
    this.stop.abort();
    this.watch.disconnect();
    cancelAnimationFrame(this.frame);
    clearTimeout(this.sizing);
    clearTimeout(this.reading);
  }

  // From the room

  /** Takes a frame: what changed on the screen, and where the cursor is. */
  show(frame) {
    const old = this.view;
    if (!old || old.epoch !== frame.epoch) {
      this.rows.clear();
      this.asked.clear();
      this.select(null);
    } else if (old.alt !== frame.alt) this.select(null);
    if (frame.newLinks) this.links.push(...frame.newLinks);
    if (frame.forget) for (let id = frame.forget[0]; id < frame.forget[1]; id += 1) this.rows.delete(id);
    for (let id = old?.epoch === frame.epoch ? old.first : frame.first; id < frame.first; id += 1) this.rows.delete(id);
    for (const row of frame.changed) this.rows.set(row[0], row);
    if (!frame.alt || frame.rows !== old?.rows || !old.alt) this.screen.clear();
    for (const row of frame.screen) this.screen.set(row[0], row);
    this.view = frame;
    this.fit(old);
    this.paint();
  }

  /** Older rows that were asked for. */
  fill({ epoch, rows }) {
    if (epoch !== this.view?.epoch) return;
    for (const row of rows) this.rows.set(row[0], row);
    this.paint();
  }

  /** Keeps the scroll bar true, and what somebody reads in its place. */
  fit(old) {
    const { alt, base, first } = this.view;
    const history = alt ? 0 : base - first;
    // Another page may have asked for more rows than fit here. Then the last ones are the ones to see.
    const screen = Math.max(this.height, alt ? 0 : this.view.rows * this.cellHeight + PAD);
    this.space.style.height = `${history * this.cellHeight + screen}px`;
    if (this.follow || alt) this.scroller.scrollTop = history * this.cellHeight + screen - this.height;
    else if (old && old.epoch === this.view.epoch && first > old.first) this.scroller.scrollTop -= (first - old.first) * this.cellHeight;
  }

  row(id) {
    return this.view?.alt ? this.screen.get(id) : this.rows.get(id);
  }

  get top() {
    if (this.view.alt) return 0;
    // Scroll positions are whole pixels, rows may not be.
    const row = this.view.first + this.scroller.scrollTop / this.cellHeight;
    const near = Math.round(row);
    return Math.abs(row - near) * this.cellHeight < 1 ? near : row;
  }

  // Look

  restyle() {
    const style = getComputedStyle(this.host);
    const size = parseFloat(style.fontSize) || 13;
    const family = style.fontFamily;
    this.scale = window.devicePixelRatio || 1;
    this.font = (attr) => `${attr & ITALIC ? 'italic ' : ''}${attr & BOLD ? '700 ' : '400 '}${size}px ${family}`;
    this.draw.font = this.font(0);
    if ('letterSpacing' in this.draw) this.draw.letterSpacing = '0px';
    const wide = this.draw.measureText('0'.repeat(40)).width / 40 || size * 0.6;
    // Whole pixels, so that lines and blocks meet.
    this.cellWidth = Math.max(Math.round(wide * this.scale), 1) / this.scale;
    this.cellHeight = Math.round(size * 1.35 * this.scale) / this.scale;
    this.gap = this.cellWidth - wide;
    const metrics = this.draw.measureText('Mg');
    const tall = metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent || size * 1.2;
    this.baseline = Math.round(((this.cellHeight - tall) / 2 + (metrics.fontBoundingBoxAscent || size)) * this.scale) / this.scale;

    this.colours = new Map();
    this.text = this.resolve('var(--text-primary)');
    this.ground = this.resolve('var(--bg-inset)');
    this.palette = Array.from({ length: 256 }, (_, index) => {
      if (index < 16) return this.resolve(`var(--tty-${index})`);
      if (index > 231) return (8 + (index - 232) * 10) * 0x010101;
      const part = (by) => {
        const level = Math.floor((index - 16) / by) % 6;
        return level ? 55 + level * 40 : 0;
      };
      return (part(36) << 16) + (part(6) << 8) + part(1);
    });
    this.sun = this.css('var(--accent)');
    this.sunColour = this.resolve('var(--accent)');
    this.mark = this.css('var(--tty-selected)');
    this.found = this.css('var(--tty-found)');
    this.current = this.css('var(--tty-current)');
    this.on.restyled?.();
    this.resize();
  }

  css(value) {
    this.probe.style.color = value;
    return getComputedStyle(this.probe).color;
  }

  resolve(value) {
    const { pixel } = this;
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = this.css(value);
    pixel.fillRect(0, 0, 1, 1);
    const [r, g, b] = pixel.getImageData(0, 0, 1, 1).data;
    return (r << 16) + (g << 8) + b;
  }

  resize() {
    const { clientWidth, clientHeight } = this.scroller;
    if (!clientWidth || !clientHeight) return;
    this.width = clientWidth;
    this.height = clientHeight;
    this.canvas.width = Math.round(clientWidth * this.scale);
    this.canvas.height = Math.round(clientHeight * this.scale);
    this.canvas.style.width = `${clientWidth}px`;
    this.canvas.style.height = `${clientHeight}px`;
    this.cols = Math.max(Math.floor((clientWidth - PAD * 2) / this.cellWidth), 2);
    this.lines = Math.max(Math.floor((clientHeight - PAD) / this.cellHeight), 1);
    if (this.view) this.fit();
    this.paint(true);
    clearTimeout(this.sizing);
    this.sizing = setTimeout(() => this.on.size(this.cols, this.lines), 60);
  }

  /** RGB of a colour number, for text or for the background. */
  rgb(colour, fallback) {
    if (!colour) return fallback;
    return colour >= RGB ? colour - RGB : this.palette[colour - 1];
  }

  /** The text colour a run gets: a program may have chosen it for a page of the other brightness. */
  readable(text, ground) {
    const key = text * 0x1000000 + ground;
    let css = this.colours.get(key);
    if (!css) {
      let best = text;
      for (let step = 0; step <= 10 && contrast(best, ground) < 4; step += 1) best = mix(text, this.text, step / 10);
      if (contrast(best, ground) < 4) best = light(ground) > 0.18 ? 0 : 0xffffff;
      css = hex(best);
      if (this.colours.size > 5_000) this.colours.clear();
      this.colours.set(key, css);
    }
    return css;
  }

  paint(now = false) {
    if (now) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.render();
    } else this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  }

  render() {
    const { draw, view, cellHeight, cellWidth } = this;
    if (!this.width) return;
    draw.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    draw.textBaseline = 'alphabetic';
    draw.fontKerning = 'none';
    draw.textRendering = 'optimizeSpeed'; // No ligatures: every character keeps its cell.
    if ('letterSpacing' in draw) draw.letterSpacing = `${this.gap}px`;
    const ground = view?.reversed ? this.text : this.ground;
    draw.fillStyle = hex(ground);
    draw.fillRect(0, 0, this.width, this.height);
    if (!view) return;

    const top = this.top;
    const end = view.alt ? view.rows : view.base + view.rows;
    const from = Math.floor(top);
    const shift = PAD - (top - from) * cellHeight;
    const span = this.selection && this.ordered();
    let missing = null;
    for (let id = from; id < end; id += 1) {
      const y = Math.round((shift + (id - from) * cellHeight) * this.scale) / this.scale;
      if (y > this.height) break;
      const marks = this.places.length ? this.placesIn(id) : [];
      if (span && id >= span.from.id && id <= span.to.id) {
        marks.push({ colour: this.mark, from: id === span.from.id ? span.from.x : 0, to: id === span.to.id ? span.to.x : view.cols });
      }
      const row = this.row(id);
      if (!row && !view.alt) missing ??= id;
      if (row) this.renderRow(row, y, ground, true, !marks.length);
      for (const { colour, from: left, to: right } of marks) {
        draw.fillStyle = colour;
        draw.fillRect(PAD + left * cellWidth, y, (right - left) * cellWidth, cellHeight);
      }
      if (row && marks.length) this.renderRow(row, y, ground, false, true);
    }
    if (missing !== null) this.load(missing);
    this.renderCursor(shift, from, ground);
    this.readAloud();
  }

  /** The backgrounds of a row, its text, or both. Marks go between them. */
  renderRow(row, y, ground, backs, texts) {
    const { draw, cellWidth, cellHeight } = this;
    eachRun(row, (text, fg, bg, attr, column) => {
      let colour = this.rgb(fg, ground === this.ground ? this.text : this.ground);
      let back = this.rgb(bg, ground);
      if (attr & INVERSE) [colour, back] = [back, colour];
      const cells = cellsOf(text);
      const width = cells.length ? cells.at(-1).x + cells.at(-1).width : 0;
      if (backs && back !== ground) {
        draw.fillStyle = hex(back);
        draw.fillRect(PAD + column * cellWidth, y, width * cellWidth, cellHeight);
      }
      if (attr & HIDDEN || !texts) return;
      draw.font = this.font(attr);
      draw.fillStyle = this.readable(colour, back);
      draw.globalAlpha = attr & DIM ? 0.6 : 1;
      const plain = 'letterSpacing' in draw && /^[\x20-\x7e]*$/.test(text);
      if (plain) {
        if (text.trim()) draw.fillText(text, PAD + column * cellWidth, y + this.baseline);
      } else for (const cell of cells) this.renderCell(cell, PAD + (column + cell.x) * cellWidth, y);
      const link = attr >>> LINK_SHIFT;
      if (attr & (UNDERLINE | STRIKE) || link) {
        const thick = 1 / this.scale;
        if (attr & STRIKE) draw.fillRect(PAD + column * cellWidth, y + Math.round(cellHeight * 0.52), width * cellWidth, thick);
        if (attr & UNDERLINE || link) draw.fillRect(PAD + column * cellWidth, y + this.baseline + 2, width * cellWidth, thick);
      }
      draw.globalAlpha = 1;
    });
    if (this.over && this.over.id === row[0]) {
      draw.fillStyle = hex(this.text);
      draw.fillRect(PAD + this.over.from * cellWidth, y + this.baseline + 2, (this.over.to - this.over.from) * cellWidth, 1);
    }
  }

  renderCell({ char, width }, x, y) {
    const { draw, cellWidth, cellHeight } = this;
    const cp = char.codePointAt(0);
    if (cp === 0x20) return;
    if (cp >= 0x2500 && cp <= 0x259f && this.renderBlock(cp, x, y)) return;
    const room = width * cellWidth;
    // A character from another font may be wider than its cells.
    const own = cp < 0x2000 ? 0 : draw.measureText(char).width - this.gap * char.length;
    if (own > room + 0.5) {
      draw.save();
      draw.translate(x, y + cellHeight / 2);
      draw.scale(room / own, room / own);
      draw.fillText(char, 0, this.baseline - cellHeight / 2);
      draw.restore();
    } else draw.fillText(char, x + (width === 2 ? Math.max((room - own) / 2, 0) : 0), y + this.baseline);
  }

  /** Lines and blocks, drawn so that they meet the ones next to them. */
  renderBlock(cp, x, y) {
    const { draw, cellWidth: w, cellHeight: h } = this;
    const fill = (left, up, right, down) => draw.fillRect(x + left * w, y + up * h, (right - left) * w, (down - up) * h);
    if (cp >= 0x2580) {
      if (cp === 0x2580) fill(0, 0, 1, 0.5);
      else if (cp <= 0x2588) fill(0, 1 - (cp - 0x2580) / 8, 1, 1);
      else if (cp <= 0x258f) fill(0, 0, (0x2590 - cp) / 8, 1);
      else if (cp === 0x2590) fill(0.5, 0, 1, 1);
      else if (cp <= 0x2593) {
        const alpha = draw.globalAlpha;
        draw.globalAlpha = alpha * (cp - 0x2590) * 0.25;
        fill(0, 0, 1, 1);
        draw.globalAlpha = alpha;
      } else if (cp === 0x2594) fill(0, 0, 1, 0.125);
      else if (cp === 0x2595) fill(0.875, 0, 1, 1);
      else {
        // Quarters: upper left, upper right, lower left, lower right.
        const parts = ['0010', '0001', '1000', '1011', '1001', '1110', '1101', '0100', '0110', '0111'][cp - 0x2596];
        if (parts[0] === '1') fill(0, 0, 0.5, 0.5);
        if (parts[1] === '1') fill(0.5, 0, 1, 0.5);
        if (parts[2] === '1') fill(0, 0.5, 0.5, 1);
        if (parts[3] === '1') fill(0.5, 0.5, 1, 1);
      }
      return true;
    }
    const arms = BOX[cp - 0x2500];
    if (arms === '0000') return false;
    const pixel = 1 / this.scale;
    const thin = Math.max(Math.round(this.scale), 1) * pixel;
    const snap = (value) => Math.round(value * this.scale) / this.scale;
    const [cx, cy] = [snap(x + w / 2 - thin / 2), snap(y + h / 2 - thin / 2)];
    if (cp >= 0x256d && cp <= 0x2570) {
      const [right, down] = [cp === 0x256d || cp === 0x2570, cp === 0x256d || cp === 0x256e];
      const [ex, ey] = [right ? x + w : x, down ? y + h : y];
      draw.beginPath();
      draw.moveTo(cx + thin / 2, ey);
      const radius = Math.min(w, h) / 2;
      draw.arcTo(cx + thin / 2, cy + thin / 2, ex, cy + thin / 2, radius);
      draw.lineTo(ex, cy + thin / 2);
      draw.lineWidth = thin;
      draw.strokeStyle = draw.fillStyle;
      draw.stroke();
      return true;
    }
    [...arms].forEach((weight, side) => {
      if (weight === '0') return;
      const lines = weight === '3' ? [-thin, thin] : [0];
      const thick = weight === '2' ? thin * 2 : thin;
      for (const off of lines) {
        if (side === 0) draw.fillRect(cx + off, y, thick, cy - y + thick);
        else if (side === 2) draw.fillRect(cx + off, cy, thick, y + h - cy);
        else if (side === 1) draw.fillRect(cx, cy + off, x + w - cx, thick);
        else draw.fillRect(x, cy + off, cx - x + thick, thick);
      }
    });
    return true;
  }

  renderCursor(shift, from, ground) {
    const { draw, view, cellWidth, cellHeight } = this;
    const [x, y, visible, shape] = view.cursor;
    const id = (view.alt ? 0 : view.base) + y;
    const left = PAD + x * cellWidth;
    const up = Math.round((shift + (id - from) * cellHeight) * this.scale) / this.scale;
    this.input.style.transform = `translate(${Math.min(left, this.width - 40)}px, ${Math.max(Math.min(up, this.height - cellHeight), 0)}px)`;
    this.cursorAt = { left, up };
    if (!visible || !view.running || up < -cellHeight || up > this.height) return;
    const row = this.row(id);
    const cell = row && cellsOf(row[1]).find((item) => x >= item.x && x < item.x + item.width);
    const width = (cell?.width || 1) * cellWidth;
    draw.fillStyle = this.sun;
    if (!this.focused) {
      draw.strokeStyle = this.readable(this.text, ground);
      draw.globalAlpha = 0.6;
      draw.lineWidth = 1;
      draw.strokeRect(left + 0.5, up + 0.5, width - 1, cellHeight - 1);
      draw.globalAlpha = 1;
    } else if (shape === 3 || shape === 4) draw.fillRect(left, up + cellHeight - 2, width, 2);
    else if (shape === 5 || shape === 6) draw.fillRect(left, up, 2, cellHeight);
    else {
      draw.fillRect(left, up, width, cellHeight);
      if (cell) {
        draw.font = this.font(0);
        draw.fillStyle = hex(contrast(this.ground, this.sunColour) > contrast(this.text, this.sunColour) ? this.ground : this.text);
        this.renderCell({ ...cell }, PAD + cell.x * cellWidth, up);
      }
    }
  }

  /** The rows on the screen as text, for screen readers. Late, because output can come fast. */
  readAloud() {
    if (this.reading) return;
    this.reading = setTimeout(() => {
      this.reading = 0;
      if (!this.view) return;
      const from = Math.floor(this.top);
      const end = this.view.alt ? this.view.rows : this.view.base + this.view.rows;
      const lines = [];
      for (let id = from; id < Math.min(end, from + this.lines + 1); id += 1) lines.push(this.row(id)?.[1].trimEnd() || '');
      const text = lines.join('\n').trimEnd();
      if (this.reader.textContent !== text) this.reader.textContent = text;
    }, 400);
  }

  load(id) {
    const { first, base } = this.view;
    const from = Math.max(first, id - (id % LOAD));
    const key = `${this.view.epoch}:${from}`;
    if (this.asked.has(key)) return;
    this.asked.add(key);
    // Rows can be missing again later, after a flood of output.
    setTimeout(() => this.asked.delete(key), 1_000);
    this.on.rows(from, Math.min(from + LOAD * 2, base));
  }

  // Search

  setPlaces(places, place) {
    this.places = places;
    this.place = place;
    if (places[place]) this.reveal(places[place][0]);
    this.paint();
  }

  placesIn(id) {
    const found = [];
    this.places.forEach(([fromId, fromX, toId, toX], index) => {
      if (id >= fromId && id <= toId) found.push({ colour: index === this.place ? this.current : this.found, from: id === fromId ? fromX : 0, to: id === toId ? toX : this.view.cols });
    });
    return found;
  }

  reveal(id) {
    if (this.view.alt) return;
    const at = (id - this.view.first) * this.cellHeight;
    const { scrollTop } = this.scroller;
    if (at >= scrollTop && at < scrollTop + this.height - this.cellHeight * 2) return;
    this.scroller.scrollTop = Math.max(at - this.height / 3, 0);
  }

  toBottom() {
    this.follow = true;
    this.fit();
    this.paint();
  }

  // Selection

  select(selection) {
    const had = Boolean(this.selection);
    this.selection = selection;
    if (had || selection) {
      this.on.selection();
      this.paint();
    }
  }

  ordered() {
    const { from, to } = this.selection;
    return before(to, from) ? { from: to, to: from } : { from, to };
  }

  get selected() {
    if (!this.selection) return '';
    const { from, to } = this.ordered();
    let text = '';
    for (let id = from.id; id <= to.id; id += 1) {
      const row = this.row(id);
      const cells = row ? cellsOf(row[1]) : [];
      const left = id === from.id ? from.x : 0;
      const right = id === to.id ? to.x : Infinity;
      const part = cells.filter((cell) => cell.x >= left && cell.x < right).map((cell) => cell.char).join('');
      const goesOn = row?.[3] && right === Infinity;
      text += goesOn ? (row[3] === 2 ? part.slice(0, -1) : part) : part.trimEnd() + (id < to.id ? '\n' : '');
    }
    return text;
  }

  at(event) {
    const box = this.canvas.getBoundingClientRect();
    const x = (event.clientX - box.left - PAD) / this.cellWidth;
    const line = this.top + (event.clientY - box.top - PAD) / this.cellHeight;
    const last = (this.view.alt ? 0 : this.view.base) + this.view.rows - 1;
    const id = Math.min(Math.max(Math.floor(line), this.view.alt ? 0 : this.view.first), last);
    return { id, x: Math.min(Math.max(x, 0), this.view.cols) };
  }

  selectWord({ id, x }) {
    const row = this.row(id);
    const cells = row ? cellsOf(row[1]) : [];
    const at = cells.findIndex((cell) => x >= cell.x && x < cell.x + cell.width);
    if (at < 0 || cells[at].char === ' ') return this.select(null);
    let [from, to] = [at, at];
    if (WORD.test(cells[at].char)) {
      while (from > 0 && WORD.test(cells[from - 1].char)) from -= 1;
      while (to < cells.length - 1 && WORD.test(cells[to + 1].char)) to += 1;
    }
    return this.select({ from: { id, x: cells[from].x }, to: { id, x: cells[to].x + cells[to].width } });
  }

  selectLine({ id }) {
    let [from, to] = [id, id];
    while (this.row(from - 1)?.[3]) from -= 1;
    while (this.row(to)?.[3]) to += 1;
    this.select({ from: { id: from, x: 0 }, to: { id: to, x: this.view.cols } });
  }

  /** A web address under the pointer: one the program marked, or one that is written out. */
  linkAt({ id, x }) {
    const row = this.row(id);
    if (!row) return null;
    let link = null;
    eachRun(row, (text, fg, bg, attr, column) => {
      const width = cellsOf(text).reduce((sum, cell) => sum + cell.width, 0);
      const uri = this.links[attr >>> LINK_SHIFT];
      if (uri && x >= column && x < column + width) link = { id, from: column, to: column + width, uri };
    });
    if (link) return link;
    // An address may go on in the next rows.
    let start = id;
    while (this.row(start - 1)?.[3] && id - start < 20) start -= 1;
    let text = '';
    const parts = [];
    for (let at = start; at - start < 40; at += 1) {
      const part = this.row(at);
      if (!part) break;
      parts.push({ id: at, start: text.length, text: part[1] });
      text += part[1];
      if (!part[3]) break;
    }
    const mine = parts.find((part) => part.id === id);
    if (!mine) return null;
    const cell = cellsOf(mine.text).find((item) => x >= item.x && x < item.x + item.width);
    if (!cell) return null;
    const index = mine.start + cellsOf(mine.text).filter((item) => item.x < cell.x).reduce((sum, item) => sum + item.char.length, 0);
    for (const match of text.matchAll(WEB_ADDRESS)) {
      const uri = match[0].replace(/[.,;:!?)\]]+$/, (tail) => (match[0].includes('(') && tail.startsWith(')') ? ')' : ''));
      if (index < match.index || index >= match.index + uri.length) continue;
      const cellFor = (place) => cellsOf(mine.text.slice(0, Math.min(Math.max(place - mine.start, 0), mine.text.length))).reduce((sum, item) => sum + item.width, 0);
      return { id, from: cellFor(match.index), to: cellFor(match.index + uri.length), uri };
    }
    return null;
  }

  // Keys, mouse and touch

  type(text) {
    if (!text) return;
    if (this.selection) this.select(null);
    if (!this.follow) this.toBottom();
    this.on.keys(text);
  }

  focus() {
    this.input.focus({ preventScroll: true });
  }

  /** For the row of keys on phones. */
  press(key) {
    const text = encodeKey({ key, ctrlKey: this.ctrl }, { ...this.view?.keys, mac: false });
    this.setCtrl(false);
    this.type(text);
  }

  setCtrl(on) {
    this.ctrl = on;
    this.on.ctrl?.(on);
  }

  async paste(raw) {
    const text = cleanPaste(raw);
    const lines = linesRun(text, this.view?.keys.bracketedPaste);
    if (!text || (lines && !(await this.on.confirmPaste(text, lines)))) return;
    this.type(wrapPaste(text, this.view?.keys.bracketedPaste));
  }

  listen() {
    this.stop = new AbortController();
    const { signal } = this.stop;
    const on = (target, name, run, options = {}) => target.addEventListener(name, run, { signal, ...options });
    const { input, scroller } = this;

    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(scroller);
    const theme = new MutationObserver(() => this.restyle());
    theme.observe(document.documentElement, { attributes: true });
    signal.addEventListener('abort', () => theme.disconnect());
    on(matchMedia('(prefers-color-scheme: dark)'), 'change', () => this.restyle());
    document.fonts?.ready.then(() => !signal.aborted && this.restyle());

    on(scroller, 'scroll', () => {
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      this.follow = scrollTop + clientHeight >= scrollHeight - this.cellHeight / 2;
      this.on.scrolled?.(!this.follow);
      this.paint(true);
    }, { passive: true });

    for (const name of ['focus', 'blur']) {
      on(input, name, () => {
        this.focused = name === 'focus';
        this.host.classList.toggle('is-focused', this.focused);
        if (this.view?.keys.focusEvents) this.on.keys(this.focused ? '\x1b[I' : '\x1b[O');
        this.paint();
      });
    }
    on(input, 'keydown', (event) => this.keydown(event));
    on(input, 'compositionstart', () => this.composing(true));
    on(input, 'compositionend', () => {
      this.composing(false);
      if (!isTouch()) this.takeInput();
    });
    on(input, 'input', () => {
      if (isTouch()) this.takeTouchInput();
      else if (!this.isComposing) this.takeInput();
    });
    on(input, 'paste', (event) => {
      event.preventDefault();
      this.paste(event.clipboardData?.getData('text/plain') || '');
    });
    on(input, 'copy', (event) => {
      if (!this.selection) return;
      event.preventDefault();
      event.clipboardData.setData('text/plain', this.selected);
    });

    on(scroller, 'pointerdown', (event) => this.pointerdown(event));
    // After a tap the browser would give the focus to what was tapped.
    on(scroller, 'mousedown', (event) => event.target !== scroller && event.preventDefault());
    on(scroller, 'click', () => isTouch() && !this.selection && this.focus());
    on(scroller, 'pointermove', (event) => this.pointermove(event));
    for (const name of ['pointerup', 'pointercancel']) on(scroller, name, (event) => this.pointerup(event));
    on(scroller, 'wheel', (event) => this.wheel(event), { passive: false });
    on(scroller, 'touchmove', (event) => {
      if (this.drag || this.view?.alt) event.preventDefault();
      if (this.view?.alt && !this.drag) this.swipe(event.touches[0]);
    }, { passive: false });
    on(scroller, 'pointerleave', () => this.hover(null));
    // The menu of the browser copies and pastes in the text field, so that is put under the pointer.
    on(scroller, 'contextmenu', (event) => {
      if (isTouch()) return event.preventDefault();
      const box = this.host.getBoundingClientRect();
      input.value = this.selected;
      input.style.transform = `translate(${event.clientX - box.left - 10}px, ${event.clientY - box.top - 10}px)`;
      input.classList.add('for-menu');
      this.focus();
      input.select();
      setTimeout(() => {
        input.classList.remove('for-menu');
        input.value = '';
      }, 300);
      return undefined;
    });
  }

  keydown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (this.on.shortcut(event)) return;
    const mod = isMac ? event.metaKey : event.ctrlKey;
    const letter = event.key.toLowerCase();
    const copying = (mod && letter === 'c' && (this.selection || event.shiftKey || isMac)) || (event.ctrlKey && event.key === 'Insert');
    if (copying) {
      event.preventDefault();
      event.stopPropagation();
      if (this.selection) this.on.copy(this.selected);
      if (this.selection && !event.shiftKey) this.select(null);
      return;
    }
    // The browser pastes by itself. Without Shift, Ctrl+V only belongs to a program on a Mac or Linux.
    const windows = /win/i.test(navigator.platform);
    const pasting = (mod && letter === 'v' && (isMac || windows || event.shiftKey)) || (event.shiftKey && event.key === 'Insert');
    if (pasting) return event.stopPropagation();
    if (event.shiftKey && !this.view?.alt && (event.key === 'PageUp' || event.key === 'PageDown')) {
      event.preventDefault();
      event.stopPropagation();
      this.scroller.scrollBy({ top: (event.key === 'PageUp' ? -1 : 1) * (this.height - this.cellHeight * 2) });
      return;
    }
    const text = encodeKey(
      { key: event.key, code: event.code, ctrlKey: event.ctrlKey, altKey: event.altKey, shiftKey: event.shiftKey, metaKey: event.metaKey, altGraph: event.getModifierState('AltGraph') },
      { appCursor: this.view?.keys.appCursor, mac: isMac },
    );
    if (text === null) {
      // Letters arrive as input, AltGr counts as Ctrl+Alt. They must not reach the shortcuts of the page, other keys may.
      if (event.key.length === 1 && !event.metaKey && (!event.ctrlKey || (event.altKey && !event.shiftKey))) event.stopPropagation();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (isTouch() && event.key === 'Enter') {
      this.held = '';
      this.input.value = '';
    }
    this.type(this.ctrl && text.length === 1 ? controlCharacter(text) : text);
  }

  composing(on) {
    this.isComposing = on;
    this.input.classList.toggle('is-composing', on && !isTouch());
  }

  takeInput() {
    const text = this.input.value;
    this.input.value = '';
    this.type(this.withCtrl(text.replace(/\n/g, '\r')));
  }

  /** The text stays in the field, because touch keyboards correct words they already typed. */
  takeTouchInput() {
    const { value } = this.input;
    const typed = typedBetween(this.held, value);
    this.held = value;
    if (value.length > 200 || typed.includes('\r')) {
      this.held = '';
      this.input.value = '';
    }
    if (!this.input.value && !this.isComposing) this.held = this.input.value = ' '; // Something to delete.
    this.type(this.withCtrl(typed));
  }

  withCtrl(text) {
    if (!this.ctrl || !text) return text;
    this.setCtrl(false);
    return controlCharacter(text[0]) + text.slice(1);
  }

  mouse(kind, button, event) {
    if (event.shiftKey || !this.view?.keys.mouse) return false;
    const { id, x } = this.at(event);
    const y = id - (this.view.alt ? 0 : this.view.base);
    if (y < 0) return false;
    const text = encodeMouse(
      { kind, button, x: Math.min(Math.floor(x), this.view.cols - 1), y, altKey: event.altKey, ctrlKey: event.ctrlKey },
      this.view.keys,
    );
    if (text && text !== this.lastMouse) this.on.keys(text);
    this.lastMouse = kind === 'move' ? text : '';
    return true;
  }

  pointerdown(event) {
    if (!this.view || event.clientX >= this.scroller.getBoundingClientRect().left + this.width) return; // The scroll bar.
    this.on.used?.();
    if (event.pointerType === 'touch') {
      this.touch = { y: event.clientY, x: event.clientX, moved: 0, at: this.at(event) };
      this.touch.timer = setTimeout(() => {
        this.selectWord(this.touch.at);
        if (this.selection) this.drag = { from: this.selection.from, id: event.pointerId };
        navigator.vibrate?.(8);
      }, 450);
      return;
    }
    if (event.button === 2) return;
    event.preventDefault();
    this.focus();
    if (this.mouse('down', event.button, event)) {
      this.pressed = event.button;
      this.scroller.setPointerCapture(event.pointerId);
      return;
    }
    const at = this.at(event);
    const link = (event.ctrlKey || event.metaKey) && event.button === 0 && this.linkAt(at);
    if (link) {
      this.open(link.uri);
      return;
    }
    if (event.button !== 0) return;
    const quick = event.timeStamp - (this.clicked?.time || 0) < 400 && Math.abs(event.clientX - this.clicked.x) < 5;
    this.clicked = { time: event.timeStamp, x: event.clientX, count: quick ? this.clicked.count + 1 : 1 };
    if (this.clicked.count === 2) return this.selectWord(at);
    if (this.clicked.count >= 3) return this.selectLine(at);
    const from = event.shiftKey && this.selection ? this.selection.from : { id: at.id, x: Math.round(at.x) };
    if (!event.shiftKey) this.select(null);
    this.drag = { from, id: event.pointerId };
    this.scroller.setPointerCapture(event.pointerId);
    if (event.shiftKey) this.dragTo(event);
    return undefined;
  }

  pointermove(event) {
    if (!this.view) return;
    if (this.touch && !this.drag) {
      this.touch.moved = Math.max(this.touch.moved, Math.hypot(event.clientX - this.touch.x, event.clientY - this.touch.y));
      if (this.touch.moved > 8) clearTimeout(this.touch.timer);
      return;
    }
    if (this.drag) return this.dragTo(event);
    if (this.mouse('move', this.pressed ?? 3, event)) return this.hover(null);
    this.hover(event.ctrlKey || event.metaKey || event.pointerType === 'mouse' ? this.linkAt(this.at(event)) : null, event);
    return undefined;
  }

  dragTo(event) {
    const at = this.at(event);
    const to = { id: at.id, x: Math.round(at.x) };
    if (to.id !== this.drag.from.id || to.x !== this.drag.from.x || this.selection) this.select({ from: this.drag.from, to });
    const box = this.canvas.getBoundingClientRect();
    const past = event.clientY < box.top ? event.clientY - box.top : Math.max(event.clientY - box.bottom, 0);
    clearInterval(this.drag.timer);
    if (past) {
      this.drag.timer = setInterval(() => {
        this.scroller.scrollTop += Math.sign(past) * Math.max(Math.abs(past) / 2, 4);
        if (this.drag) this.select({ from: this.drag.from, to: { ...this.at(event), x: past < 0 ? 0 : this.view.cols } });
      }, 30);
    }
  }

  pointerup(event) {
    clearInterval(this.drag?.timer);
    clearTimeout(this.touch?.timer);
    const tap = this.touch && !this.drag && this.touch.moved <= 8 && event.type === 'pointerup';
    if (this.pressed !== undefined) this.mouse('up', this.pressed, event);
    this.pressed = undefined;
    this.drag = null;
    if (tap) {
      const link = this.linkAt(this.touch.at);
      if (this.selection) this.select(null);
      else if (link) this.open(link.uri);
      else if (this.mouse('down', 0, event)) this.mouse('up', 0, event);
    }
    this.touch = null;
  }

  hover(link, event) {
    if (link?.uri === this.over?.uri && link?.id === this.over?.id && link?.from === this.over?.from) return;
    this.over = link;
    this.scroller.classList.toggle('on-link', Boolean(link));
    this.scroller.title = link ? `${link.uri}\n${t('{key}+click to open', { key: isMac ? 'Cmd' : 'Ctrl' })}` : '';
    if (event || link === null) this.paint();
  }

  open(uri) {
    if (!this.on.link?.(uri)) window.open(uri, '_blank', 'noopener,noreferrer');
  }

  wheel(event) {
    if (!this.view || event.ctrlKey) return;
    const { mouse, altKeys } = this.view.keys;
    const reported = mouse && !event.shiftKey;
    if (!reported && !this.view.alt) return;
    event.preventDefault();
    const lines = event.deltaMode === 1 ? event.deltaY : event.deltaMode === 2 ? event.deltaY * this.lines : event.deltaY / this.cellHeight;
    this.scrollBy(lines, event, reported, altKeys);
  }

  swipe(touch) {
    if (!this.touch) return;
    const moved = (this.touch.y - touch.clientY) / this.cellHeight;
    this.touch.y = touch.clientY;
    this.scrollBy(moved, touch, this.view.keys.mouse, this.view.keys.altKeys);
  }

  /** Scrolling inside a full-screen program: as a wheel, or as arrow keys. */
  scrollBy(lines, event, reported, altKeys) {
    this.turned = (this.turned || 0) + lines;
    const whole = Math.trunc(this.turned);
    this.turned -= whole;
    if (!whole) return;
    if (reported) {
      for (let i = Math.min(Math.ceil(Math.abs(whole) / 3), 5); i > 0; i -= 1) this.mouse('wheel', whole < 0 ? 0 : 1, event);
    } else if (altKeys) this.on.keys(encodeKey({ key: whole < 0 ? 'ArrowUp' : 'ArrowDown' }, this.view.keys).repeat(Math.min(Math.abs(whole), 20)));
  }
}

const hexes = new Map();
function hex(rgb) {
  let css = hexes.get(rgb);
  if (!css) {
    css = `#${rgb.toString(16).padStart(6, '0')}`;
    if (hexes.size > 5_000) hexes.clear();
    hexes.set(rgb, css);
  }
  return css;
}

function light(rgb) {
  const part = (shift) => {
    const value = ((rgb >> shift) & 255) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * part(16) + 0.7152 * part(8) + 0.0722 * part(0);
}

function contrast(a, b) {
  const [one, two] = [light(a) + 0.05, light(b) + 0.05];
  return Math.max(one, two) / Math.min(one, two);
}

function mix(a, b, share) {
  const part = (shift) => Math.round(((a >> shift) & 255) * (1 - share) + ((b >> shift) & 255) * share) << shift;
  return part(16) + part(8) + part(0);
}
