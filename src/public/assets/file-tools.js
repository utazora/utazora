// The parts of the file viewer that only turn text into other text: names with lines, tables, differences, what goes into a message.
import { language, t, tn } from './i18n.js';

/** "src/app.js:12", "app.js:L12-L20", "app.js#L12" or "app.js:12:5" as { path, from, to }. Without a line, both are 0. */
export function parseFileSpec(spec) {
  const raw = String(spec || '').trim();
  const m = /^(.+?)(?::|#)L?(\d{1,7})(?:-L?(\d{1,7})|:\d{1,7})?$/i.exec(raw);
  const from = m ? Number(m[2]) : 0;
  return { path: (m ? m[1] : raw).replace(/^\.[\\/]+/, ''), from, to: Math.max(from, Number(m?.[3]) || from) };
}

/** The other way round, as the AIs and the chat write it. */
export const fileRef = ({ file, line = 0, endLine = 0 }) => `${file}${line ? `:L${line}${endLine > line ? `-L${endLine}` : ''}` : ''}`;

export const linesLabel = (from, to) => (to > from
  ? t('Lines {from}–{to}', { from: from.toLocaleString(language), to: to.toLocaleString(language) })
  : t('Line {n}', { n: from.toLocaleString(language) }));

export function fileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return tn(n, '{n} byte', '{n} bytes');
  const [value, unit] = n < 1024 ** 2 ? [n / 1024, 'KB'] : n < 1024 ** 3 ? [n / 1024 ** 2, 'MB'] : [n / 1024 ** 3, 'GB'];
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${unit}`;
}

/** Where a link inside a file leads: "../src/a.js" in docs/plan.md is src/a.js. A path that leaves the project gives ''. */
export function besideFile(file, link) {
  if (/^(?:[A-Za-z]:|~)[\\/]/.test(link)) return link;
  const parts = /^[\\/]/.test(link) ? [] : file.split('/').slice(0, -1);
  for (const part of link.split(/[\\/]+/)) {
    if (!part || part === '.') continue;
    if (part !== '..') parts.push(part);
    else if (!parts.length) return '';
    else parts.pop();
  }
  return parts.join('/');
}

/* === What goes into the message === */

const MAX_QUOTED_LINES = 80, MAX_QUOTED_CHARS = 6000;

/** The end of a message about files. The lines themselves go along, because not every AI in the room can open the file. */
export function askText(asks) {
  return asks.map(({ file, line, endLine, code = '', lang = '' }) => {
    const ref = fileRef({ file, line, endLine });
    if (!code.trim() || code.length > MAX_QUOTED_CHARS || code.split('\n').length > MAX_QUOTED_LINES) return `\`${ref}\``;
    const fence = '`'.repeat(Math.max(3, ...[...code.matchAll(/`+/g)].map((m) => m[0].length + 1)));
    return `${fence}${lang || 'text'} title=${/\s/.test(ref) ? `"${ref}"` : ref}\n${code}\n${fence}`;
  }).join('\n\n');
}

/** Your questions about lines of a file, from the messages of the room: [{ message, from, to }], the newest last. */
export function askedAbout(messages, path, me) {
  const found = new Map();
  for (const message of messages || []) {
    if (!message || message.deleted_at || !me.includes(message.sender)) continue;
    for (const spec of message.files || []) {
      const { path: file, from, to } = parseFileSpec(spec);
      if (from && file === path) found.set(`${from}-${to}`, { message, from, to });
    }
  }
  return [...found.values()];
}

/* === Tables === */

export function guessSeparator(text, name = '') {
  if (/\.(?:tsv|tab)$/i.test(name)) return '\t';
  const rows = text.slice(0, 20_000).split('\n').slice(0, 8).filter((r) => r.trim()).map((r) => r.replace(/"(?:[^"]|"")*"/g, ''));
  let best = [',', 0];
  for (const sep of [',', ';', '\t', '|']) {
    const counts = rows.map((r) => r.split(sep).length - 1), low = Math.min(...counts);
    const score = low * 10 + (low && counts.every((c) => c === low) ? 5 : 0);
    if (score > best[1]) best = [sep, score];
  }
  return best[0];
}

/** Rows of cells. Quoted cells may hold separators, new lines and "" for a quote. */
export function parseTable(text, sep = ',', maxRows = Infinity) {
  const rows = [], src = text.replace(/\r\n?/g, '\n'), stop = new RegExp(`[${sep === '|' ? '|' : sep}\\n]`, 'g');
  let row = [], at = 0;
  while (at < src.length && rows.length < maxRows) {
    let cell = '';
    if (src[at] === '"') {
      at += 1;
      for (;;) {
        const end = src.indexOf('"', at);
        if (end < 0) { cell += src.slice(at); at = src.length; break; }
        cell += src.slice(at, end);
        at = end + 1;
        if (src[at] !== '"') break;
        cell += '"';
        at += 1;
      }
    }
    stop.lastIndex = at;
    const end = stop.exec(src)?.index ?? src.length;
    row.push(cell + src.slice(at, end));
    at = end + 1;
    if (src[end] === sep) { if (at >= src.length) row.push(''); else continue; }
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}

/** Order for a click on a column: numbers by size, everything else by name, empty cells last. */
export function compareCells(a = '', b = '') {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  const [x, y] = [a, b].map((v) => Number(v.replace(/[\s,'€$£%]/g, '')));
  return Number.isNaN(x) || Number.isNaN(y) ? a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }) : x - y;
}

/* === Differences === */

const MAX_CELLS = 4_000_000;

/** What turns the lines `a` into `b`: [{ type: ' ' | '-' | '+', text }]. */
export function diffLines(a, b) {
  let top = 0, end = 0;
  while (top < a.length && top < b.length && a[top] === b[top]) top += 1;
  while (end < a.length - top && end < b.length - top && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const x = a.slice(top, a.length - end), y = b.slice(top, b.length - end), w = y.length + 1, mid = [];
  if (x.length * y.length > MAX_CELLS) mid.push(...x.map((text) => ({ type: '-', text })), ...y.map((text) => ({ type: '+', text })));
  else {
    const same = new Uint32Array((x.length + 1) * w); // the most lines both have from here on
    for (let i = x.length - 1; i >= 0; i -= 1) {
      for (let j = y.length - 1; j >= 0; j -= 1) same[i * w + j] = x[i] === y[j] ? same[(i + 1) * w + j + 1] + 1 : Math.max(same[(i + 1) * w + j], same[i * w + j + 1]);
    }
    for (let i = 0, j = 0; i < x.length || j < y.length;) {
      if (i < x.length && j < y.length && x[i] === y[j]) { mid.push({ type: ' ', text: x[i] }); i += 1; j += 1; }
      else if (i < x.length && (j === y.length || same[(i + 1) * w + j] >= same[i * w + j + 1])) { mid.push({ type: '-', text: x[i] }); i += 1; }
      else { mid.push({ type: '+', text: y[j] }); j += 1; }
    }
  }
  const keep = (rows) => rows.map((text) => ({ type: ' ', text }));
  return [...keep(a.slice(0, top)), ...mid, ...keep(a.slice(a.length - end))];
}

/** The numbers, in `b`, of the lines that are new or different. */
export function changedLines(a, b) {
  const out = new Set();
  let no = 0;
  for (const row of diffLines(a, b)) {
    if (row.type !== '-') no += 1;
    if (row.type === '+') out.add(no);
  }
  return out;
}

/** The same as a patch, with three lines around each change. */
export function patchText(file, a, b, around = 3) {
  const rows = diffLines(a, b), near = new Set();
  rows.forEach((row, i) => { if (row.type !== ' ') for (let k = i - around; k <= i + around; k += 1) near.add(k); });
  const out = [`--- a/${file}`, `+++ b/${file}`];
  let x = 1, y = 1;
  rows.forEach((row, i) => {
    if (near.has(i)) {
      if (!near.has(i - 1)) out.push(`@@ -${x} +${y} @@`);
      out.push(row.type + row.text);
    }
    if (row.type !== '+') x += 1;
    if (row.type !== '-') y += 1;
  });
  return out.length > 2 ? out.join('\n') : '';
}

/* === Markdown files === */

/** READMEs often lay out their first lines with HTML. The few tags that mean something become Markdown, the others go. */
export function plainMarkdown(text) {
  const attr = (tag, name) => new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((v) => v !== undefined) || '';
  const clean = (part) => part
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/<img\b[^>]{0,2000}>/gi, (tag) => (attr(tag, 'src') ? `![${attr(tag, 'alt').replace(/[[\]\n]/g, ' ')}](${attr(tag, 'src').replace(/\s/g, '%20')})` : ''))
    .replace(/<a\b[^>]{0,2000}>/gi, (tag) => (attr(tag, 'href') ? `\u0001${attr(tag, 'href').replace(/\s/g, '%20')}\u0002` : ''))
    .replace(/\u0001([^\u0001\u0002]*)\u0002((?:(?!\u0001|<\/a>)[\s\S]){0,2000}?)<\/a>/gi, (_m, href, inner) => (/!\[/.test(inner) ? inner.trim() : `[${inner.trim()}](${href})`))
    .replace(/\u0001[^\u0002]*\u0002|<\/a>/gi, '')
    .replace(/[ \t]*<h([1-6])\b[^>]{0,500}>\s*/gi, (_m, n) => `\n\n${'#'.repeat(Number(n))} `).replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<(?:strong|b)>([^<\n]{1,300})<\/(?:strong|b)>/gi, '**$1**').replace(/<(?:em|i)>([^<\n]{1,300})<\/(?:em|i)>/gi, '*$1*')
    .replace(/[ \t]*<summary\b[^>]{0,200}>\s*([^<\n]{1,300}?)\s*<\/summary>/gi, '\n**$1**\n')
    .replace(/<\/?(?:p|div|center|picture|source|sub|sup|details|summary|span|nobr|kbd|font|section|small)\b[^>]{0,2000}>/gi, '');
  // Code stays as it is.
  return text.split(/(^[ \t]*(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[`~]*[ \t]*$|$(?![\s\S])))/m).map((part, i) => (i % 3 === 0 ? part.split(/(`[^`\n]+`)/).map((p, k) => (k % 2 ? p : clean(p))).join('') : i % 3 === 1 ? part : '')).join('');
}
