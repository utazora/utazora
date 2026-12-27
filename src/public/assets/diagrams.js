// Draws Mermaid flow charts and sequence diagrams as our own SVG. Anything it cannot draw correctly gives null, and the reply shows the source.
// The source is untrusted: labels leave through escHtml, everything else is a number or a word from this file.
import { escHtml } from './escape.js';
import { tn } from './i18n.js';

const LIMIT = { source: 12_000, line: 500, nodes: 80, edges: 140, groups: 24, label: 240, steps: 200, people: 14 };
const LINE_H = 17, FONT = 13;
// Up to this width a chart may shrink to fit the room and stay readable. A wider one scrolls.
const FITS = 900;

/* === Text === */

function charWidth(ch) {
  const code = ch.codePointAt(0);
  if (code > 0x2e7f) return 1.02;
  if (/[ijlI.,:;'|!()[\]{}ftr/\\ ]/.test(ch)) return 0.33;
  if (/[mwMW@%]/.test(ch)) return 0.88;
  if (/[A-Z&]/.test(ch)) return 0.67;
  return 0.56;
}
const textWidth = (s) => { let w = 0; for (const ch of s) w += charWidth(ch); return Math.ceil(w * FONT * 1.03); };

function cleanLabel(raw) {
  let s = String(raw).trim().slice(0, LIMIT.label);
  if (s.length > 1 && s.startsWith('"') && s.endsWith('"')) s = s.slice(1, -1).trim();
  if (s.length > 1 && s.startsWith('`') && s.endsWith('`')) s = s.slice(1, -1);
  return s.replace(/<br\s?\/?>|\\n/gi, '\n').replace(/<\/?(?:b|i|u|em|strong|small|sub|sup|code|span|center|div|p)\b[^<>]{0,80}>/gi, '')
    .replace(/#quot;|&quot;/g, '"').replace(/&lt;|#lt;/g, '<').replace(/&gt;|#gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;|#amp;/g, '&')
    .replace(/#(\d{2,5});/g, (_m, n) => String.fromCodePoint(Number(n))).replace(/\bfa[bsrl]?:fa-[\w-]+\s*/g, '').replace(/\*\*|__/g, '');
}

function wrapLabel(raw, max) {
  const lines = [];
  for (const part of cleanLabel(raw).split('\n')) {
    let line = '';
    for (const word of part.trim().split(/\s+/)) {
      if (line && textWidth(`${line} ${word}`) > max) { lines.push(line); line = ''; }
      line = line ? `${line} ${word}` : word;
    }
    lines.push(line);
  }
  return { lines, w: Math.max(0, ...lines.map(textWidth)), h: lines.length * LINE_H };
}

const num = (n) => String(Math.round(n * 10) / 10);
const textSvg = (label, x, y, cls) => {
  const top = y - label.h / 2 + LINE_H / 2 + 4.5;
  return label.lines.map((line, i) => (line ? `<text class="${cls}" x="${num(x)}" y="${num(top + i * LINE_H)}">${escHtml(line)}</text>` : '')).join('');
};
const svgBox = (box, body, label) =>
  `<svg class="dg${box.w <= FITS ? ' is-fit' : ''}" viewBox="${num(box.x)} ${num(box.y)} ${num(box.w)} ${num(box.h)}" width="${num(box.w)}" height="${num(box.h)}" role="img" aria-label="${escHtml(label)}">${body}</svg>`;

/* === Flow charts: reading === */

const SHAPES = [
  ['(((', ')))', 'ring'], ['((', '))', 'circle'], ['([', '])', 'stadium'], ['[(', ')]', 'cylinder'], ['[[', ']]', 'double'],
  ['{{', '}}', 'hexagon'], ['[/', '', 'lean'], ['[\\', '', 'lean'], ['[', ']', 'box'], ['(', ')', 'round'], ['{', '}', 'diamond'], ['>', ']', 'box'],
];
const PLAIN_LINK = /\s*([<xo]?)(-{2,}[->xo]|={2,}[=>xo]|-\.+-[>xo]?|~{3,})/y;
const TEXT_LINK = /\s*([<xo]?)(--|==|-\.)\s*/y;
const LINK_END = { '--': /-{2,}[->xo]/g, '==': /={2,}[=>xo]/g, '-.': /\.+-[>xo]?/g };
const ENDS = { '>': 'arrow', '<': 'arrow', x: 'cross', o: 'dot' };

function parseFlow(lines, header) {
  const nodes = new Map(), edges = [], groups = [], open = [];
  const mention = (id) => {
    if (!nodes.has(id)) nodes.set(id, { id, text: id, shape: 'box', group: null });
    open.at(-1)?.mentioned.add(id);
    return nodes.get(id);
  };

  function readNode(s, at) {
    const idRe = /\s*((?:[\w\u0080-\uffff]|[-.](?=[\w\u0080-\uffff]))+)/y;
    idRe.lastIndex = at;
    const m = idRe.exec(s);
    if (!m) return null;
    let i = idRe.lastIndex;
    const node = mention(m[1]);
    const shape = SHAPES.find(([start]) => s.startsWith(start, i));
    if (shape) {
      const [start, stop, kind] = shape;
      let from = i + start.length, end, close = stop;
      const quote = /\s*"/y;
      quote.lastIndex = from;
      if (quote.test(s)) {
        end = s.indexOf('"', quote.lastIndex);
        if (end < 0) return null;
        end++;
        const rest = /\s*/y;
        rest.lastIndex = end;
        rest.exec(s);
        close ||= ['/]', '\\]'].find((c) => s.startsWith(c, rest.lastIndex));
        if (!close || !s.startsWith(close, rest.lastIndex)) return null;
        i = rest.lastIndex + close.length;
      } else {
        const stops = stop ? [stop] : ['/]', '\\]'];
        const found = stops.map((c) => [s.indexOf(c, from), c]).filter(([n]) => n >= 0).sort((a, b) => a[0] - b[0])[0];
        if (!found) return null;
        [end, close] = found;
        i = end + close.length;
      }
      node.text = s.slice(from, end);
      node.shape = kind;
    }
    const style = /:::[\w-]+/y;
    style.lastIndex = i;
    if (style.test(s)) i = style.lastIndex;
    return s.startsWith('@', i) ? null : { node, at: i };
  }

  function readGroup(s, at) {
    const list = [];
    for (;;) {
      const got = readNode(s, at);
      if (!got) return null;
      list.push(got.node.id);
      const amp = /\s*&/y;
      amp.lastIndex = got.at;
      if (!amp.test(s)) return { list, at: got.at };
      at = amp.lastIndex;
    }
  }

  function readLink(s, at) {
    let text = '', body, start;
    PLAIN_LINK.lastIndex = TEXT_LINK.lastIndex = at;
    let m = PLAIN_LINK.exec(s);
    if (m) { [, start, body] = m; at = PLAIN_LINK.lastIndex; }
    else {
      m = TEXT_LINK.exec(s);
      if (!m) return null;
      start = m[1];
      const end = LINK_END[m[2]];
      end.lastIndex = TEXT_LINK.lastIndex;
      const stop = end.exec(s);
      if (!stop) return null;
      text = s.slice(TEXT_LINK.lastIndex, stop.index);
      body = stop[0];
      at = end.lastIndex;
      if (m[2] === '-.') body = `-${body}`;
    }
    const pipe = /\s*\|([^|]*)\|/y;
    pipe.lastIndex = at;
    const label = pipe.exec(s);
    if (label) { text = label[1]; at = pipe.lastIndex; }
    const kind = body[0] === '=' ? 'thick' : body[0] === '~' ? 'hidden' : body.includes('.') ? 'dotted' : 'solid';
    const last = body.at(-1), extra = kind === 'dotted' ? body.split('.').length - 2 : body.length - 3;
    return { at, kind, text: text.trim(), start: ENDS[start] || '', end: ENDS[last] || '', len: Math.min(6, 1 + Math.max(0, extra)) };
  }

  for (const line of lines) {
    if (/^(?:classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) continue;
    if (/^subgraph\b/.test(line)) {
      const m = /^subgraph\s+([\w.\u0080-\uffff-]+)\s*\[(.*)\]$/.exec(line);
      const title = m ? m[2] : line.slice(8).trim();
      open.push({ id: m ? m[1] : title.replace(/^"|"$/g, ''), title: title || ' ', mentioned: new Set(), parent: null, index: groups.length });
      groups.push(open.at(-1));
      continue;
    }
    if (/^end$/.test(line)) {
      const group = open.pop();
      if (!group) return null;
      group.parent = open.at(-1) || null;
      for (const id of group.mentioned) {
        nodes.get(id).group ||= group;
        open.at(-1)?.mentioned.add(id);
      }
      continue;
    }
    let left = readGroup(line, 0);
    if (!left) return null;
    while (line.slice(left.at).trim()) {
      const link = readLink(line, left.at), right = link && readGroup(line, link.at);
      if (!right) return null;
      for (const from of left.list) for (const to of right.list) edges.push({ from, to, ...link });
      left = right;
      if (edges.length > LIMIT.edges) return null;
    }
    if (nodes.size > LIMIT.nodes || groups.length > LIMIT.groups) return null;
  }
  if (open.length || !nodes.size || groups.some((g) => nodes.has(g.id))) return null;
  const used = new Set([...nodes.values()].map((n) => n.group));
  for (const g of groups) if (used.has(g)) for (let p = g.parent; p; p = p.parent) used.add(p);
  return { nodes: [...nodes.values()], edges, groups: groups.filter((g) => used.has(g)), dir: (header[1] || 'TD').toUpperCase() };
}

/* === Flow charts: layout ===
   Works on two axes: "along" (the way the arrows run) and "cross". Every edge gets its own lane through the rows it passes,
   and a label has a place of its own, so nothing is ever drawn over a box. */

const PAD = 12, TITLE = 20, NODE_GAP = 26, LANE_GAP = 12;

function shapeSize(node) {
  const label = wrapLabel(node.text, 190), { w, h } = label;
  const size = {
    box: [w + 28, h + 18], round: [w + 30, h + 18], stadium: [w + 38, h + 18], double: [w + 42, h + 18], cylinder: [w + 30, h + 32],
    hexagon: [w + 46, h + 20], lean: [w + 50, h + 18],
  }[node.shape];
  if (size) return { label, w: Math.max(46, size[0]), h: size[1] };
  if (node.shape === 'diamond') {
    const width = Math.max(72, (w + 12) * 1.45);
    return { label, w: width, h: Math.max(52, (h + 6) / (1 - (w + 12) / width)) };
  }
  const d = Math.max(44, Math.hypot(w, h) + 18) + (node.shape === 'ring' ? 8 : 0);
  return { label, w: d, h: d };
}

function layoutFlow({ nodes, edges, groups, dir }) {
  const across = dir === 'LR' || dir === 'RL';
  const items = [], byId = new Map();
  const addItem = (item) => { items.push(Object.assign(item, { i: items.length, up: [], down: [] })); return item; };
  for (const n of nodes) {
    const s = shapeSize(n);
    byId.set(n.id, addItem({ node: n, ...s, along: across ? s.w : s.h, lo: (across ? s.h : s.w) / 2, hi: (across ? s.h : s.w) / 2, group: n.group, rank: 0, out: [] }));
  }
  const loops = [];
  const links = [];
  for (const e of edges) {
    const [from, to] = [byId.get(e.from), byId.get(e.to)];
    const label = e.text ? wrapLabel(e.text, 150) : null;
    if (from === to) {
      loops.push({ ...e, item: from, label, at: from.hi });
      from.hi += 30 + (label ? (across ? label.h : label.w) + 8 : 0);
    } else {
      links.push({ ...e, a: from, b: to, label, back: false });
      from.out.push(links.at(-1));
    }
  }

  // An arrow that would close a circle is laid out the other way round and only drawn backwards.
  const seen = new Map();
  const visit = (start) => {
    const stack = [[start, 0]];
    seen.set(start, 1);
    while (stack.length) {
      const top = stack.at(-1), link = top[0].out[top[1]++];
      if (!link) { seen.set(top[0], 2); stack.pop(); continue; }
      if (seen.get(link.b) === 1) link.back = true;
      else if (!seen.has(link.b)) { seen.set(link.b, 1); stack.push([link.b, 0]); }
    }
  };
  for (const item of [...items]) if (!seen.has(item)) visit(item);
  for (const l of links) if (l.back) [l.a, l.b] = [l.b, l.a];

  // Rows. Boxes sit on even rows; the odd row between them holds the labels.
  const real = [...items];
  for (let round = 0, moved = true; moved; round++) {
    if (round > real.length + 1) return null;
    moved = false;
    for (const l of links) if (l.b.rank < l.a.rank + l.len * 2) { l.b.rank = l.a.rank + l.len * 2; moved = true; }
  }
  for (const item of [...real].sort((x, y) => y.rank - x.rank)) {
    const outs = links.filter((l) => l.a === item);
    if (outs.length && !links.some((l) => l.b === item)) item.rank = Math.min(...outs.map((l) => l.b.rank - l.len * 2));
  }
  const first = Math.min(...real.map((n) => n.rank));
  for (const n of real) n.rank -= first;

  const pathOf = (group) => { const out = []; for (let g = group; g; g = g.parent) out.unshift(g); return out; };
  for (const l of links) {
    const [pa, pb] = [pathOf(l.a.group), pathOf(l.b.group)];
    let shared = null;
    for (let k = 0; k < pa.length && pa[k] === pb[k]; k++) shared = pa[k];
    const labelRank = l.back ? l.b.rank - 1 : l.a.rank + 1;
    l.chain = [l.a];
    for (let r = l.a.rank + 1; r < l.b.rank; r++) {
      const label = r === labelRank ? l.label : null;
      const half = label ? ((across ? label.h : label.w) + 8) / 2 : 1;
      l.chain.push(addItem({ link: l, label, along: label ? (across ? label.w + 8 : label.h) : 0, lo: half, hi: half, group: shared, rank: r }));
    }
    l.chain.push(l.b);
    for (let k = 1; k < l.chain.length; k++) { l.chain[k - 1].down.push(l.chain[k]); l.chain[k].up.push(l.chain[k - 1]); }
  }
  if (items.length > 1500) return null;

  // Groups own every row between their first and their last box.
  for (const g of groups) {
    const own = real.filter((n) => pathOf(n.group).includes(g));
    g.from = Math.min(...own.map((n) => n.rank));
    g.to = Math.max(...own.map((n) => n.rank));
    g.titleLabel = wrapLabel(g.title, 400);
  }
  const last = Math.max(...items.map((n) => n.rank));
  for (const g of groups) {
    for (let r = g.from; r <= g.to; r++) {
      if (!items.some((n) => n.rank === r && pathOf(n.group).includes(g))) addItem({ along: 0, lo: 1, hi: 1, group: g, rank: r });
    }
  }
  for (const item of items) item.path = pathOf(item.group);

  const rows = Array.from({ length: last + 1 }, (_, r) => items.filter((n) => n.rank === r));
  orderRows(rows, groups);
  const cross = placeCross(rows, items, groups, across);
  if (!cross) return null;

  // Along the arrows: row sizes, room for labels, and room for the frames of groups that start or end between two rows.
  const need = (g, edge, extra) => extra + Math.max(0, ...groups.filter((c) => c.parent === g && c[edge] === g[edge]).map((c) => need(c, edge, extra)));
  const headRoom = PAD + (across ? 0 : TITLE);
  const before = rows.map((_, r) => Math.max(0, ...groups.filter((g) => g.from === r).map((g) => need(g, 'from', headRoom))));
  const after = rows.map((_, r) => Math.max(0, ...groups.filter((g) => g.to === r).map((g) => need(g, 'to', PAD))));
  const size = rows.map((row) => Math.max(0, ...row.map((n) => n.along)));
  const start = [];
  let at = 0;
  for (let r = 0; r <= last; r++) {
    start[r] = at;
    const drift = r < last ? Math.max(0, ...rows[r].flatMap((n) => n.down.map((d) => Math.abs(d.x - n.x)))) : 0;
    at += size[r] + 20 + Math.min(16, drift * 0.08) + (after[r] || 0) + (before[r + 1] || 0);
  }
  for (const item of items) item.at = start[item.rank] + size[item.rank] / 2;
  const frame = (g) => {
    const own = real.filter((n) => n.group === g).map((n) => [n.at - n.along / 2, n.at + n.along / 2]);
    for (const c of groups) if (c.parent === g) { frame(c); own.push([c.a0, c.a1]); }
    g.a0 = Math.min(...own.map((o) => o[0])) - headRoom;
    g.a1 = Math.max(...own.map((o) => o[1])) + PAD;
    if (across) g.a1 = Math.max(g.a1, g.a0 + g.titleLabel.w + PAD * 2);
  };
  for (const g of groups) if (!g.parent) frame(g);
  // A frame must not swallow a box that is not in it.
  for (const g of groups) {
    for (const n of real) {
      if (!n.path.includes(g) && n.x + n.hi > g.c0 && n.x - n.lo < g.c1 && n.at + n.along / 2 > g.a0 && n.at - n.along / 2 < g.a1) return null;
    }
    for (const o of groups) {
      const related = pathOf(o).includes(g) || pathOf(g).includes(o);
      if (!related && o.c1 > g.c0 && o.c0 < g.c1 && o.a1 > g.a0 && o.a0 < g.a1) return null;
    }
  }
  return { real, links, loops, groups, across, flip: dir === 'BT' || dir === 'RL', start, size };
}

/** Puts every row in an order with few crossing arrows. Boxes of one group stay next to each other, and groups keep one order in all rows. */
function orderRows(rows, groups) {
  const key = new Map(groups.map((g) => [g, g.index]));
  const sortRow = (row, want) => {
    const cmp = (a, b) => {
      let k = 0;
      while (k < a.path.length && a.path[k] === b.path[k]) k++;
      const [ga, gb] = [a.path[k], b.path[k]];
      const [va, vb] = [ga && ga !== gb ? key.get(ga) : want.get(a), gb && ga !== gb ? key.get(gb) : want.get(b)];
      return va - vb || (ga?.index ?? -1) - (gb?.index ?? -1) || a.pos - b.pos;
    };
    row.sort(cmp);
    row.forEach((n, i) => { n.pos = i; n.spot = i - (row.length - 1) / 2; });
  };
  const updateKeys = () => {
    for (const g of groups) {
      const own = rows.flat().filter((n) => n.path.includes(g));
      key.set(g, own.reduce((s, n) => s + n.spot, 0) / own.length);
    }
  };
  const mean = (list, fallback) => (list.length ? list.reduce((s, n) => s + n.spot, 0) / list.length : fallback);
  const crossings = () => {
    let total = 0;
    for (const row of rows) {
      const ends = row.flatMap((n) => n.down.map((d) => [n.pos, d.pos]));
      for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) if ((ends[i][0] - ends[j][0]) * (ends[i][1] - ends[j][1]) < 0) total++;
    }
    return total;
  };
  rows.forEach((row) => row.forEach((n, i) => { n.pos = i; n.spot = i - (row.length - 1) / 2; }));
  for (const row of rows) sortRow(row, new Map(row.map((n) => [n, n.up.length ? mean(n.up, 0) : n.spot])));
  updateKeys();
  let best = null;
  for (let pass = 0; pass < 14; pass++) {
    const down = pass % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) sortRow(row, new Map(row.map((n) => [n, mean(down ? n.up : n.down, n.spot)])));
    updateKeys();
    for (const row of rows) sortRow(row, new Map(row.map((n) => [n, n.spot])));
    swapNeighbours(rows);
    const count = crossings();
    if (!best || count < best.count) best = { count, rows: rows.map((r) => [...r]) };
    if (!count) break;
  }
  best.rows.forEach((row, r) => { rows[r].splice(0, rows[r].length, ...row); row.forEach((n, i) => { n.pos = i; n.spot = i - (row.length - 1) / 2; }); });
}

function swapNeighbours(rows) {
  const cost = (a, b) => {
    let n = 0;
    for (const side of ['up', 'down']) for (const x of a[side]) for (const y of b[side]) if (x.pos > y.pos) n++;
    return n;
  };
  for (let round = 0, better = true; better && round < 6; round++) {
    better = false;
    for (const row of rows) {
      for (let i = 0; i + 1 < row.length; i++) {
        const [a, b] = [row[i], row[i + 1]];
        if (a.group !== b.group || cost(a, b) <= cost(b, a)) continue;
        [row[i], row[i + 1]] = [b, a];
        [a.pos, b.pos] = [i + 1, i];
        [a.spot, b.spot] = [b.spot, a.spot];
        better = true;
      }
    }
  }
}

/** Gives every item its place across the arrows. Rules are "b is at least d after a"; within them things move towards what they are joined to. */
function placeCross(rows, items, groups, across) {
  const rules = [];
  const rule = (a, b, d) => rules.push({ a, b, d });
  const gapOf = (a, b) => (a.node && b.node ? NODE_GAP : LANE_GAP);
  const lead = PAD + (across ? TITLE : 0);
  for (const g of groups) { g.L = { x: 0 }; g.R = { x: 0 }; rule(g.L, g.R, (across ? 0 : g.titleLabel.w) + PAD * 2); }
  for (const g of groups) if (g.parent) { rule(g.parent.L, g.L, lead); rule(g.R, g.parent.R, PAD); }
  for (const n of items) if (n.group) { rule(n.group.L, n, lead + n.lo); rule(n, n.group.R, PAD + n.hi); }
  for (const row of rows) {
    for (let i = 1; i < row.length; i++) {
      const [a, b] = [row[i - 1], row[i]];
      let k = 0;
      while (k < a.path.length && a.path[k] === b.path[k]) k++;
      const left = a.path[k] ? a.path[k].R : a, right = b.path[k] ? b.path[k].L : b;
      rule(left, right, (a.path[k] ? 0 : a.hi) + (b.path[k] ? 0 : b.lo) + (a.path[k] || b.path[k] ? 16 : gapOf(a, b)));
    }
  }
  const settle = () => {
    for (let round = 0, moved = true; moved; round++) {
      if (round > items.length + groups.length * 2 + 2) return false;
      moved = false;
      for (const r of rules) if (r.b.x < r.a.x + r.d - 0.01) { r.b.x = r.a.x + r.d; moved = true; }
    }
    return true;
  };

  for (const n of items) n.x = n.spot * 90;
  const weight = (a, b) => (a.node && b.node ? 1 : a.node || b.node ? 2 : 6);
  const wish = (n, near) => {
    let sum = 0, total = 0;
    for (const o of near) { const w = weight(n, o); sum += o.x * w; total += w; }
    return total ? [sum / total, total] : [n.x, 0.05];
  };
  // Best places for one row at once: neighbours that would overlap move as one block.
  const spread = (row, near) => {
    const blocks = [];
    let offset = 0;
    row.forEach((n, i) => {
      if (i) offset += row[i - 1].hi + n.lo + (row[i - 1].group !== n.group ? 16 + PAD * 2 : gapOf(row[i - 1], n));
      const [want, w] = wish(n, near(n));
      blocks.push({ sum: (want - offset) * w, w, list: [[n, offset]] });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).w > blocks.at(-1).sum / blocks.at(-1).w) {
        const top = blocks.pop(), under = blocks.at(-1);
        under.sum += top.sum;
        under.w += top.w;
        under.list.push(...top.list);
      }
    });
    for (const b of blocks) for (const [n, off] of b.list) n.x = b.sum / b.w + off;
  };
  for (let pass = 0; pass < 24; pass++) {
    const down = pass % 2 === 0;
    for (const row of down ? rows : [...rows].reverse()) spread(row, pass > 17 ? (n) => [...n.up, ...n.down] : (n) => (down ? n.up : n.down));
  }
  if (!settle()) return false;
  if (groups.length) {
    for (const v of [...items, ...groups.flatMap((g) => [g.L, g.R])]) Object.assign(v, { less: [], more: [] });
    for (const r of rules) { r.a.more.push(r); r.b.less.push(r); }
    const low = (v) => Math.max(-1e6, ...v.less.map((r) => r.a.x + r.d)), high = (v) => Math.min(1e6, ...v.more.map((r) => r.b.x - r.d));
    for (let pass = 0; pass < 60; pass++) {
      for (const n of pass % 2 ? items : [...items].reverse()) {
        const [want, w] = wish(n, [...n.up, ...n.down]);
        if (w >= 1) n.x = Math.min(high(n), Math.max(low(n), want));
      }
      for (const g of groups) { g.L.x = Math.max(low(g.L), high(g.L)); g.R.x = Math.min(high(g.R), low(g.R)); }
    }
    for (const g of groups) { g.c0 = g.L.x; g.c1 = g.R.x; }
  }
  return true;
}

/* === Flow charts: drawing === */

function drawFlow(plan) {
  const { real, links, loops, groups, across, flip, start, size } = plan;
  const span = Math.max(...real.map((n) => n.at + n.along / 2), ...groups.map((g) => g.a1));
  const P = (a, c) => { const along = flip ? span - a : a; return across ? [along, c] : [c, along]; };
  const pt = (a, c) => P(a, c).map(num).join(' ');
  const parts = { frames: '', lines: '', boxes: '', labels: '' };
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const cover = (a, c, da = 0, dc = 0) => {
    for (const s of [-1, 1]) {
      const [x, y] = P(a + s * da, c + s * dc);
      Object.assign(box, { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) });
    }
  };

  // Where an edge meets a box: spread out, in the order of where it is going.
  const spot = new Map();
  for (const n of real) {
    for (const side of ['down', 'up']) {
      const list = links.filter((l) => l.kind !== 'hidden' && (side === 'down' ? l.a : l.b) === n)
        .map((l) => ({ l, x: side === 'down' ? l.chain[1].x : l.chain.at(-2).x })).sort((p, q) => p.x - q.x);
      const half = across ? n.h / 2 : n.w / 2, slanted = ['diamond', 'circle', 'ring'].includes(n.node.shape);
      const step = list.length < 2 ? 0 : Math.min(18, (half * (slanted ? 0.9 : 1.4)) / (list.length - 1));
      list.forEach(({ l }, i) => {
        const off = (i - (list.length - 1) / 2) * step, r = Math.min(1, Math.abs(off) / half);
        const inset = n.node.shape === 'diamond' ? r * n.along / 2 : slanted ? (1 - Math.sqrt(1 - r * r)) * n.along / 2
          : n.node.shape === 'hexagon' && across ? r * Math.min(n.h / 2, 16) : n.node.shape === 'lean' && across ? 8 : 0;
        spot.set(`${side}${links.indexOf(l)}`, { c: n.x + off, inset });
      });
    }
  }

  const tip = (kind, a, c, way) => {
    if (kind === 'arrow') return `<path class="dg-tip" d="M${pt(a, c)} L${pt(a - way * 8, c - 4.2)} L${pt(a - way * 8, c + 4.2)} Z"/>`;
    if (kind === 'cross') return `<path class="dg-edge" d="M${pt(a - way * 9, c - 4)} L${pt(a - way * 1, c + 4)} M${pt(a - way * 9, c + 4)} L${pt(a - way * 1, c - 4)}"/>`;
    if (kind === 'dot') { const [x, y] = P(a - way * 4.5, c); return `<circle class="dg-tip" cx="${num(x)}" cy="${num(y)}" r="4"/>`; }
    return '';
  };
  const back = { arrow: 6, cross: 5, dot: 8 };
  links.forEach((l, i) => {
    if (l.kind === 'hidden') return;
    const [from, to] = [spot.get(`down${i}`), spot.get(`up${i}`)];
    const [endA, endB] = l.back ? [l.end, l.start] : [l.start, l.end];
    const a0 = l.a.at + l.a.along / 2 - from.inset, a1 = l.b.at - l.b.along / 2 + to.inset;
    const leave = start[l.a.rank] + size[l.a.rank], enter = start[l.b.rank];
    let d = `M${pt(a0 + (back[endA] || 0), from.c)}`, [ca, cc] = [Math.max(leave, a0 + (back[endA] || 0)), from.c];
    if (leave > a0 + 0.5) d += ` L${pt(ca, cc)}`;
    const curve = (a, c) => {
      const mid = (a - ca) / 2;
      d += Math.abs(c - cc) < 0.6 ? ` L${pt(a, c)}` : ` C${pt(ca + mid, cc)} ${pt(a - mid, c)} ${pt(a, c)}`;
      [ca, cc] = [a, c];
    };
    for (const stop of l.chain.slice(1, -1)) {
      if (!size[stop.rank]) continue;
      curve(start[stop.rank], stop.x);
      d += ` L${pt((ca = start[stop.rank] + size[stop.rank]), cc)}`;
      cover(ca, cc);
    }
    curve(Math.min(enter, a1 - (back[endB] || 0) - 2), to.c);
    d += ` L${pt(a1 - (back[endB] || 0), to.c)}`;
    parts.lines += `<path class="dg-edge${l.kind === 'solid' ? '' : ` is-${l.kind}`}" d="${d}"/>${tip(endA, a0, from.c, -1)}${tip(endB, a1, to.c, 1)}`;
    const mark = l.chain.slice(1, -1).find((n) => n.label);
    if (mark) {
      const [x, y] = P(mark.at, mark.x);
      parts.labels += `<rect class="dg-label-bg" x="${num(x - mark.label.w / 2 - 4)}" y="${num(y - mark.label.h / 2)}" width="${num(mark.label.w + 8)}" height="${num(mark.label.h)}" rx="3"/>${textSvg(mark.label, x, y, 'dg-label')}`;
      cover(mark.at, mark.x, mark.along / 2, mark.lo);
    }
  });
  for (const l of loops) {
    const n = l.item, c = n.x + l.at, reach = c + 24;
    parts.lines += `<path class="dg-edge${l.kind === 'solid' ? '' : ` is-${l.kind}`}" d="M${pt(n.at - 8, c - 2)} C${pt(n.at - 16, reach)} ${pt(n.at + 16, reach)} ${pt(n.at + 8, c + 5)}"/>`;
    const [x0, y0] = P(n.at + 7, c), [x1, y1] = P(n.at + 6, c + 9), [x2, y2] = P(n.at + 14, c + 6);
    if (l.end) parts.lines += `<path class="dg-tip" d="M${num(x0)} ${num(y0)} L${num(x1)} ${num(y1)} L${num(x2)} ${num(y2)} Z"/>`;
    if (l.label) {
      const [x, y] = P(n.at, reach + (across ? l.label.h : l.label.w) / 2 + 2);
      parts.labels += textSvg(l.label, x, y, 'dg-label');
    }
    cover(n.at, n.x + n.hi);
  }
  for (const n of real) {
    const [x, y] = P(n.at, n.x);
    parts.boxes += nodeSvg(n, x, y);
    cover(n.at, n.x, n.along / 2, across ? n.h / 2 : n.w / 2);
  }
  const depth = (g) => (g.parent ? 1 + depth(g.parent) : 0);
  for (const g of [...groups].sort((p, q) => depth(p) - depth(q))) {
    const [p, q] = [P(g.a0, g.c0), P(g.a1, g.c1)];
    const [x, y, w, h] = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1])];
    parts.frames += `<rect class="dg-frame" x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="8"/>`;
    parts.labels += textSvg(g.titleLabel, x + PAD + g.titleLabel.w / 2, flip && !across ? y + h - 14 : y + 15, 'dg-frame-title');
    cover((g.a0 + g.a1) / 2, (g.c0 + g.c1) / 2, (g.a1 - g.a0) / 2, (g.c1 - g.c0) / 2);
  }
  const view = { x: box.x0 - 6, y: box.y0 - 6, w: box.x1 - box.x0 + 12, h: box.y1 - box.y0 + 12 };
  if (!(view.w < 6000 && view.h < 8000)) return null;
  return svgBox(view, parts.frames + parts.lines + parts.boxes + parts.labels, tn(real.length, 'Flow chart with {n} box', 'Flow chart with {n} boxes'));
}

function nodeSvg(n, x, y) {
  const { w, h, label } = n, [l, t, r, b] = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
  const poly = (...points) => `<path class="dg-node" d="M${points.map((p) => p.map(num).join(' ')).join(' L')} Z"/>`;
  const rect = (rx, inset = 0, cls = 'dg-node') => `<rect class="${cls}" x="${num(l + inset)}" y="${num(t)}" width="${num(w - inset * 2)}" height="${num(h)}" rx="${num(rx)}"/>`;
  const shape = {
    box: () => rect(5), round: () => rect(12), stadium: () => rect(h / 2),
    double: () => rect(3) + `<path class="dg-node-line" d="M${num(l + 8)} ${num(t)} V${num(b)} M${num(r - 8)} ${num(t)} V${num(b)}"/>`,
    cylinder: () => `<path class="dg-node" d="M${num(l)} ${num(t + 7)} A${num(w / 2)} 7 0 0 1 ${num(r)} ${num(t + 7)} V${num(b - 7)} A${num(w / 2)} 7 0 0 1 ${num(l)} ${num(b - 7)} Z"/>` +
      `<path class="dg-node-line" d="M${num(l)} ${num(t + 7)} A${num(w / 2)} 7 0 0 0 ${num(r)} ${num(t + 7)}"/>`,
    circle: () => `<circle class="dg-node" cx="${num(x)}" cy="${num(y)}" r="${num(w / 2)}"/>`,
    ring: () => `<circle class="dg-node" cx="${num(x)}" cy="${num(y)}" r="${num(w / 2)}"/><circle class="dg-node-line" cx="${num(x)}" cy="${num(y)}" r="${num(w / 2 - 4)}"/>`,
    diamond: () => poly([x, t], [r, y], [x, b], [l, y]),
    hexagon: () => poly([l + 14, t], [r - 14, t], [r, y], [r - 14, b], [l + 14, b], [l, y]),
    lean: () => poly([l + 14, t], [r, t], [r - 14, b], [l, b]),
  }[n.node.shape]();
  return shape + textSvg(label, x, y + (n.node.shape === 'cylinder' ? 5 : 0), 'dg-text');
}

/* === Sequence diagrams === */

const ARROW = /^(.+?)\s*(<<-->>|<<->>|-->>|->>|-->|->|--x|-x|--\)|-\))\s*([+-]?)\s*([^:]+?)\s*(?::(.*))?$/;

function parseSequence(lines) {
  const people = new Map(), steps = [], blocks = [];
  let numbered = false, count = 0, title = '';
  const person = (id, text) => {
    const name = id.trim();
    if (!people.has(name)) people.set(name, { id: name, text: name, i: people.size });
    if (text) people.get(name).text = text;
    return people.get(name);
  };
  for (const line of lines) {
    let m;
    if ((m = /^(?:participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(line))) {
      if (m[1].includes('@{')) return null;
      const p = person(m[1], m[2]);
      p.actor = line.startsWith('actor');
    } else if (/^autonumber\b/.test(line)) numbered = true;
    else if ((m = /^title:?\s+(.+)$/.exec(line))) title = m[1];
    else if ((m = /^(activate|deactivate)\s+(.+)$/.exec(line))) steps.push({ type: m[1], who: person(m[2]) });
    else if ((m = /^note\s+(over|left of|right of)\s+([^:]+):(.*)$/i.exec(line))) {
      steps.push({ type: 'note', side: m[1].toLowerCase(), who: m[2].split(',').map((id) => person(id)), text: m[3] });
    } else if ((m = /^(loop|alt|opt|par|critical|break|rect)\b(.*)$/.exec(line))) {
      const block = { type: 'open', kind: m[1], text: m[1] === 'rect' ? '' : m[2].trim(), cuts: [] };
      blocks.push(block);
      steps.push(block);
    } else if ((m = /^(else|and|option)\b(.*)$/.exec(line))) {
      if (!blocks.length) return null;
      steps.push({ type: 'cut', block: blocks.at(-1), text: m[2].trim() });
    } else if (line === 'end') {
      if (!blocks.length) return null;
      steps.push({ type: 'close', block: blocks.pop() });
    } else if (/^(?:accTitle|accDescr|links?|properties)\b/.test(line)) continue;
    else if ((m = ARROW.exec(line)) && !/^(?:create|destroy|box)\b/.test(line)) {
      const [from, to] = [person(m[1]), person(m[4])];
      count++;
      steps.push({ type: 'message', from, to, arrow: m[2], text: `${numbered ? `${count}. ` : ''}${(m[5] || '').trim()}` });
      if (m[3]) steps.push({ type: m[3] === '+' ? 'activate' : 'deactivate', who: m[3] === '+' ? to : from });
    } else return null;
    if (steps.length > LIMIT.steps || people.size > LIMIT.people) return null;
  }
  return blocks.length || !people.size ? null : { people: [...people.values()], steps, title };
}

function drawSequence({ people, steps, title }) {
  for (const p of people) { p.label = wrapLabel(p.text, 150); p.w = Math.max(76, p.label.w + 26); p.x = 0; p.bars = []; }
  const boxH = Math.max(...people.map((p) => p.label.h)) + 16;
  const rules = people.slice(1).map((p, i) => [i, i + 1, (people[i].w + p.w) / 2 + 24]);
  const lastPerson = people.length - 1;
  let right = 0, left = 0;
  for (const s of steps) {
    if (s.type === 'message') {
      s.label = s.text ? wrapLabel(s.text, 230) : null;
      const [a, b] = [Math.min(s.from.i, s.to.i), Math.max(s.from.i, s.to.i)], w = s.label?.w || 0;
      if (a !== b) rules.push([a, b, w + 30]);
      else if (a < lastPerson) rules.push([a, a + 1, w + 52]);
      else right = Math.max(right, w + 52);
    } else if (s.type === 'note') {
      s.label = wrapLabel(s.text, 210);
      const w = s.label.w + 20, [a, b] = [Math.min(...s.who.map((p) => p.i)), Math.max(...s.who.map((p) => p.i))];
      if (s.side === 'over' && a !== b) rules.push([a, b, w - 24]);
      else {
        const [l, r] = s.side === 'over' ? [w / 2, w / 2] : s.side === 'left of' ? [w + 12, 0] : [0, w + 12];
        if (a > 0) rules.push([a - 1, a, l + 14]); else left = Math.max(left, l);
        if (a < lastPerson) rules.push([a, a + 1, r + 14]); else right = Math.max(right, r);
      }
    }
  }
  rules.sort((p, q) => p[1] - q[1]);
  for (const [a, b, d] of rules) people[b].x = Math.max(people[b].x, people[a].x + d);
  for (let i = 1; i < people.length; i++) for (const [a, b, d] of rules) if (b === i) people[b].x = Math.max(people[b].x, people[a].x + d);

  const x0 = Math.min(people[0].x - people[0].w / 2, people[0].x - left), x1 = Math.max(people[lastPerson].x + people[lastPerson].w / 2, people[lastPerson].x + right);
  const head = title ? wrapLabel(title, 500) : null, top = head ? head.h + 10 : 0;
  let y = top + boxH + 14, frames = '', lines = '', notes = '', body = '';
  const open = [], depthOf = [];
  const touch = (...xs) => { for (const b of open) { b.x0 = Math.min(b.x0, ...xs); b.x1 = Math.max(b.x1, ...xs); } };
  const edgeOf = (p, way) => p.x + (p.bars.length ? way * 5 : 0);
  const bar = (p, from, to, level) => { body += `<rect class="dg-bar" x="${num(p.x - 5 + level * 4)}" y="${num(from)}" width="10" height="${num(Math.max(6, to - from))}" rx="2"/>`; };

  for (const s of steps) {
    if (s.type === 'message') {
      const dashed = s.arrow.includes('--') ? ' is-dotted' : '';
      if (s.label) y += s.label.h + 4;
      if (s.from === s.to) {
        const x = edgeOf(s.from, 1);
        if (s.label) notes += textSvg(s.label, x + 38 + s.label.w / 2, y + 6 - s.label.h / 2 + 4, 'dg-label');
        lines += `<path class="dg-edge${dashed}" d="M${num(x)} ${num(y - 8)} H${num(x + 24)} Q${num(x + 32)} ${num(y - 8)} ${num(x + 32)} ${num(y)} Q${num(x + 32)} ${num(y + 8)} ${num(x + 24)} ${num(y + 8)} H${num(x + 7)}"/>` +
          `<path class="dg-tip" d="M${num(x + 1)} ${num(y + 8)} l8 -4.2 v8.4 Z"/>`;
        touch(x - 16, x + 44 + (s.label?.w || 0));
        y += 24;
        continue;
      }
      const way = s.to.x > s.from.x ? 1 : -1, [a, b] = [edgeOf(s.from, way), edgeOf(s.to, -way)];
      const end = /x$/.test(s.arrow) ? 'cross' : /\)$/.test(s.arrow) ? 'open' : />>$/.test(s.arrow) ? 'arrow' : '';
      const arrow = (x, w) => `<path class="dg-tip" d="M${num(x)} ${num(y)} l${num(-w * 8)} -4.2 v8.4 Z"/>`;
      if (s.label) notes += textSvg(s.label, (s.from.x + s.to.x) / 2, y - 6 - s.label.h / 2, 'dg-label dg-halo');
      lines += `<path class="dg-edge${dashed}" d="M${num(a + (s.arrow.startsWith('<<') ? way * 6 : 0))} ${num(y)} H${num(b - (end === 'arrow' ? way * 6 : 1 * way))}"/>`;
      if (end === 'arrow') lines += arrow(b, way);
      if (s.arrow.startsWith('<<')) lines += arrow(a, -way);
      if (end === 'open') lines += `<path class="dg-edge" d="M${num(b - way * 8)} ${num(y - 5)} L${num(b - way)} ${num(y)} L${num(b - way * 8)} ${num(y + 5)}"/>`;
      if (end === 'cross') lines += `<path class="dg-edge" d="M${num(b - way * 10)} ${num(y - 4.5)} l9 9 m0 -9 l-9 9"/>`;
      const mid = (s.from.x + s.to.x) / 2, half = (s.label?.w || 0) / 2 + 6;
      touch(Math.min(a, b) - 16, Math.max(a, b) + 16, mid - half, mid + half);
      y += 14;
    } else if (s.type === 'note') {
      const w = s.label.w + 20, h = s.label.h + 12, xs = s.who.map((p) => p.x), [lo, hi] = [Math.min(...xs), Math.max(...xs)];
      const width = Math.max(w, s.side === 'over' ? hi - lo + 40 : 0);
      const x = s.side === 'over' ? (lo + hi - width) / 2 : s.side === 'left of' ? lo - 12 - width : hi + 12;
      body += `<rect class="dg-note" x="${num(x)}" y="${num(y)}" width="${num(width)}" height="${num(h)}" rx="4"/>`;
      notes += textSvg(s.label, x + width / 2, y + h / 2, 'dg-text');
      touch(x - 8, x + width + 8);
      y += h + 12;
    } else if (s.type === 'activate') s.who.bars.push(y - 14);
    else if (s.type === 'deactivate') { if (s.who.bars.length) bar(s.who, s.who.bars.pop(), y - 12, s.who.bars.length); }
    else if (s.type === 'open') {
      Object.assign(s, { y0: y, x0: Infinity, x1: -Infinity, depth: open.length, inside: 0, label: wrapLabel(s.text ? `[${s.text}]` : '', 320) });
      open.push(s);
      depthOf.push(s);
      y += s.kind === 'rect' ? 10 : Math.max(24, s.label.h + 10);
    } else if (s.type === 'cut') {
      s.label = wrapLabel(s.text ? `[${s.text}]` : '', 320);
      s.block.cuts.push({ y: y + 2, label: s.label });
      y += s.label.h + 12;
    } else if (s.type === 'close') {
      const b = open.pop(), tab = b.kind === 'rect' ? 0 : textWidth(b.kind) + 18;
      if (b.x0 > b.x1) [b.x0, b.x1] = [people[0].x - 20, people[lastPerson].x + 20];
      b.x0 -= 6;
      b.x1 = Math.max(b.x1 + 6, b.x0 + tab + b.label.w + 20, ...b.cuts.map((c) => b.x0 + c.label.w + 24));
      touch(b.x0, b.x1);
      const [w, h] = [b.x1 - b.x0, y + 2 - b.y0];
      let own = `<rect class="${b.kind === 'rect' ? 'dg-shade' : 'dg-frame'}" x="${num(b.x0)}" y="${num(b.y0)}" width="${num(w)}" height="${num(h)}" rx="6"/>`;
      if (tab) {
        notes += `<text class="dg-frame-title dg-halo is-kind" x="${num(b.x0 + 10)}" y="${num(b.y0 + 17)}">${b.kind}</text>` + textSvg(b.label, b.x0 + tab + b.label.w / 2, b.y0 + 4 + b.label.h / 2, 'dg-label dg-halo');
      }
      for (const c of b.cuts) {
        own += `<path class="dg-cut" d="M${num(b.x0)} ${num(c.y)} H${num(b.x1)}"/>`;
        notes += textSvg(c.label, b.x0 + 12 + c.label.w / 2, c.y + 4 + c.label.h / 2, 'dg-label dg-halo');
      }
      frames = own + frames;
      y += 14;
    }
  }
  for (const p of people) while (p.bars.length) bar(p, p.bars.pop(), y - 6, p.bars.length);
  const bottom = y + 4, twice = bottom - top > 520;
  const box = (p, at) => `<rect class="dg-node" x="${num(p.x - p.w / 2)}" y="${num(at)}" width="${num(p.w)}" height="${num(boxH)}" rx="${p.actor ? num(boxH / 2) : 5}"/>${textSvg(p.label, p.x, at + boxH / 2, 'dg-text')}`;
  const life = people.map((p) => `<path class="dg-life" d="M${num(p.x)} ${num(top + boxH)} V${num(bottom)}"/>`).join('');
  const heads = people.map((p) => box(p, top) + (twice ? box(p, bottom) : '')).join('');
  const lo = Math.min(x0, ...depthOf.map((b) => b.x0)) - 6, hi = Math.max(x1, ...depthOf.map((b) => b.x1), head ? lo + head.w + 12 : 0) + 6;
  const titleSvg = head ? textSvg(head, (lo + hi) / 2, head.h / 2, 'dg-title') : '';
  return svgBox({ x: lo, y: -4, w: hi - lo, h: bottom + (twice ? boxH : 0) + 10 }, frames + life + body + lines + heads + notes + titleSvg, tn(people.length, 'Sequence diagram with {n} participant', 'Sequence diagram with {n} participants'));
}

/* === Both === */

/** Several statements can share a line. A semicolon inside quotes is part of the label. */
function statements(line) {
  const out = [];
  let from = 0, quoted = false;
  for (let i = 0; i <= line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (i < line.length && (line[i] !== ';' || quoted)) continue;
    out.push(line.slice(from, i).trim());
    from = i + 1;
  }
  return out.filter(Boolean);
}

function draw(source) {
  if (source.length > LIMIT.source) return null;
  let text = source.replace(/\r\n?/g, '\n').trim(), title = '';
  if (text.startsWith('---\n')) {
    const end = text.indexOf('\n---', 3);
    if (end < 0) return null;
    title = /^title:[ \t]*(.+)$/m.exec(text.slice(0, end))?.[1] || '';
    text = text.slice(end + 4).trim();
  }
  if (text.startsWith('%%{')) text = text.slice(text.indexOf('}%%') + 3);
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('%%'));
  if (lines.some((l) => l.length > LIMIT.line)) return null;
  const header = /^(?:flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?\s*;?$/i.exec(lines[0] || '');
  if (header) {
    const plan = parseFlow(lines.slice(1).flatMap(statements), header);
    const placed = plan && layoutFlow(plan);
    return placed && drawFlow(placed);
  }
  if (/^sequenceDiagram\s*;?$/.test(lines[0] || '')) {
    const parsed = parseSequence(lines.slice(1).map((l) => l.replace(/;$/, '').trim()).filter(Boolean));
    if (parsed && title) parsed.title ||= title;
    return parsed && drawSequence(parsed);
  }
  return null;
}

const drawn = new Map();
/** The diagram as an SVG string, or null when it has to stay text. */
export function diagramSvg(source) {
  const text = String(source ?? '');
  if (!drawn.has(text)) {
    let svg = null;
    try { svg = draw(text); } catch { /* the source is shown instead */ }
    drawn.set(text, svg);
    if (drawn.size > 60) drawn.delete(drawn.keys().next().value);
  }
  return drawn.get(text);
}
