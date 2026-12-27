// Zero-dependency XSS-safe Markdown renderer for Utazora messages (strict CSP safe).
// The text is untrusted. It is read once from left to right into small pieces, and every piece leaves through escHtml.
import { agentHueClass, mentionPattern } from './mentions.js';
import { escHtml } from './escape.js';
import { iconSvg } from './icons.js';
import { highlight, languageId, languageLabel, languageOfFile } from './highlight.js';
import { diagramSvg } from './diagrams.js';
import { t } from './i18n.js';

export { escHtml };

const MAX_DEPTH = 10, MAX_URL = 2048;

/* === Files and links === */

const FILE_ENDINGS = new Set(`astro avif bat bmp c cc cfg cjs clj cmd conf config cpp cs csproj css csv cts cxx dart db diff doc docx editorconfig ejs env erb ex exs gif gitattributes
  gitignore go gql gradle graphql h hbs hpp htm html ico ini ipynb java jpeg jpg js json json5 jsonc jsonl jsx kt kts less lock log lua map markdown md mdx mjs mov mp3 mp4 mts npmrc
  patch pdf php pl plist png prisma properties proto ps1 psm1 py pyi r rb rs rst sass scala scss sh sln sol sql sqlite svelte svg swift tf toml ts tsv tsx txt vb vue wasm wav webm webp
  xlsx xml yaml yml zig zip zsh`.split(/\s+/));
// `console.log` and `res.json` are code, and Node.js is a name. Without a folder or a line number they are not files.
const NOT_ALONE = new Set('config db env lock log map properties r zip'.split(' '));
const PRODUCT_JS = /^(?:node|next|nuxt|vue|react|three|d3|express|chart|ember|backbone|alpine|solid|p5|deno|bun)$/i;
const OBJECT_JSON = /^(?:res|resp|response|req|request|r|this|body|JSON|ctx|c)$/;
const FILE_SHAPE = /^((?:[A-Za-z]:[\\/]|~[\\/]|[\\/])?(?:[^\\/:*?"<>|\s]+[\\/])*[^\\/:*?"<>|\s]*\.([A-Za-z][A-Za-z0-9]{0,11}))(?::(\d{1,7}(?:-\d{1,7})?)(?::\d{1,7})?|(?::|#)L(\d{1,7}(?:-L?\d{1,7})?))?$/;
const SITE_START = /^[\w-]+(?:\.[\w-]+)*\.(?:com|org|net|io|dev|ai|app|co|me|gg|edu|gov|uk|de|cn|jp)[\\/]/i;

/** Reads "src/app.js:42" or "src/app.js:42-48" as { path, line }, or null. In running text a file needs a folder or a line number to be sure. */
function readFile(text, inCode) {
  if (text.length > 300 || !text.includes('.')) return null;
  const m = FILE_SHAPE.exec(text);
  if (!m || !FILE_ENDINGS.has(m[2].toLowerCase())) return null;
  const path = m[1], line = (m[3] || m[4] || '').replace('L', '');
  if (!/[\\/]/.test(path)) {
    const stem = path.slice(0, -m[2].length - 1);
    if (!line && (!inCode || (stem && NOT_ALONE.has(m[2])) || (m[2] === 'js' && PRODUCT_JS.test(stem)) || (m[2] === 'json' && OBJECT_JSON.test(stem)))) return null;
  } else if (SITE_START.test(path)) return null;
  return { path, line };
}

function shortPath(text) {
  if (text.length <= 48) return text;
  const parts = text.split(/[\\/]/), two = parts.slice(-2).join('/');
  return `…/${two.length <= 48 ? two : parts.at(-1)}`;
}

function fileChip({ path, line }, label, cls = 'md-file') {
  const spec = escHtml(line ? `${path}:${line}` : path);
  return `<button type="button" class="${cls}" data-open-file="${spec}" title="${t('Open {file}', { file: spec })}">${iconSvg('file')}<span>${escHtml(label)}</span></button>`;
}

const anchor = (href, html) => `<a href="${escHtml(href)}" target="_blank" rel="noopener noreferrer">${html}</a>`;

/** What a link may do: open a web or mail address, open a file, or nothing. Every other address gives null and stays text. */
function readTarget(url) {
  if (/^https?:\/\/[^\s/]/i.test(url)) return { href: url.replace(/\\([_*()[\]~`#&])/g, '$1') };
  if (/^mailto:[^\s]+@/i.test(url)) return { href: url };
  if (/^#[^\s]*$/.test(url)) return { nothing: true };
  let path = url;
  if (/^file:\/\/\//i.test(path)) path = path.slice(/^file:\/\/\/[A-Za-z]:/i.test(path) ? 8 : 7);
  try { path = decodeURIComponent(path); } catch { /* a stray % is part of the name */ }
  // Two slashes at the start would reach another computer.
  if (/^[\\/]{2}|[\0-\x1f"<>|*?]/.test(path)) return null;
  const file = readFile(path.replace(/ /g, '\u00a0'), true);
  if (file) return { file: { ...file, path: file.path.replace(/\u00a0/g, ' ') } };
  return /^(?:[A-Za-z]:)?[^:]*[\\/][^:]*$/.test(path) && path.length <= 300 ? { file: { path, line: '' } } : null;
}

// Strip trailing sentence punctuation from bare URLs while preserving balanced parens (O(n), ReDoS-free).
function splitBareUrlTrailing(raw) {
  let end = raw.length, surplus = null;
  while (end > 8) {
    const ch = raw[end - 1];
    if ('.,;:!?*_~\'"'.includes(ch)) { end--; continue; }
    if (ch !== ')') break;
    if (surplus === null) {
      surplus = 0;
      for (let i = 0; i < end; i++) surplus += raw[i] === ')' ? 1 : raw[i] === '(' ? -1 : 0;
    }
    if (surplus <= 0) break;
    surplus--;
    end--;
  }
  return raw.slice(0, end);
}

/** The "(address "title")" after a [label]. Every scan has a limit, so a message full of half links stays fast. */
function readLinkEnd(src, at) {
  if (src[at] !== '(') return null;
  let i = at + 1, url;
  while (src[i] === ' ' && i < at + 9) i++;
  if (src[i] === '<') {
    const end = src.slice(i + 1, i + MAX_URL).search(/[<>\n]/);
    if (end < 0 || src[i + 1 + end] !== '>') return null;
    url = src.slice(i + 1, i + 1 + end);
    i += end + 2;
  } else {
    let j = i, depth = 0;
    for (const stop = i + MAX_URL; j < stop && j < src.length; j++) {
      const ch = src[j];
      if (ch <= ' ') break;
      if (ch === '(') { if (++depth > 32) return null; }
      else if (ch === ')' && --depth < 0) break;
    }
    const spaced = src[j] === ' ' && /^((?:[A-Za-z]:|\.{0,2})[\\/][^\n()<>"]{1,280})\)/.exec(src.slice(i, i + 290));
    if (spaced) return { url: spaced[1], end: i + spaced[0].length };
    url = src.slice(i, j);
    i = j;
  }
  const title = /^ {1,8}(?:"[^"\n]{0,400}"|'[^'\n]{0,400}'|\([^()\n]{0,400}\))/.exec(src.slice(i, i + 420));
  if (title) i += title[0].length;
  while (src[i] === ' ') i++;
  return src[i] === ')' && url ? { url, end: i + 1 } : null;
}

/* === Text inside a line === */

const RUN = /[\w./\\:~@+\-#%$\u00c0-\u024f]+/y;
const AUTOLINK = /<(https?:\/\/[^\s<>]{1,2000}|mailto:[^\s<>]{1,300}|[\w.+-]{1,64}@[\w-]{1,64}(?:\.[\w-]{1,64}){1,6})>/iy;
const BREAK_TAG = /<br {0,3}\/?>/iy;
const ENTITY = /&(?:nbsp|lt|gt|amp|quot|apos|#39|mdash|ndash|hellip|rarr|larr|times);/y;
const ENTITIES = { nbsp: '\u00a0', lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", '#39': "'", mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←', times: '×' };
const CAN_ESCAPE = '`*_[]()#+-!|~<>{}';
const SPACE = /[\s\u00a0]/, PUNCT = /[\p{P}\p{S}]/u;
// Chinese and Japanese text has no spaces around **bold**.
const NO_SPACES = /[\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;

function delimiter(src, at, ch, size) {
  const prev = src[at - 1] || ' ', next = src[at + size] || ' ';
  const spaceBefore = SPACE.test(prev), spaceAfter = SPACE.test(next), punctBefore = PUNCT.test(prev), punctAfter = PUNCT.test(next);
  const left = !spaceAfter && (!punctAfter || spaceBefore || punctBefore || NO_SPACES.test(prev));
  const right = !spaceBefore && (!punctBefore || spaceAfter || punctAfter || NO_SPACES.test(next));
  // 5*3*2 is a sum.
  if (ch === '*' && size === 1 && /\d/.test(prev) && /\d/.test(next)) return {};
  const word = ch === '_';
  return { opens: left && (!word || !right || punctBefore), closes: right && (!word || !left || punctAfter) };
}

function readInline(src) {
  const nodes = [], brackets = [], unclosed = new Set();
  let i = 0, from = 0, runEnd = 0, noLinksBelow = 0;
  const flush = (end) => { if (end > from) nodes.push({ type: 'text', raw: src.slice(from, end), prev: src[from - 1] || '', next: src[end] || '' }); };
  const add = (node, end) => { flush(i); nodes.push(node); i = from = end; if (runEnd < end) runEnd = end; };

  while (i < src.length) {
    const ch = src[i];
    if (i >= runEnd) {
      RUN.lastIndex = i;
      if (RUN.test(src)) {
        const end = RUN.lastIndex, run = src.slice(i, end), web = run.search(/https?:\/\//i);
        if (web === 0) {
          const stop = src.slice(i).search(brackets.length ? /[\s<>"`\]、。，；：！？）】」』》]/ : /[\s<>"`、。，；：！？）】」』》]/);
          const url = splitBareUrlTrailing(stop < 0 ? src.slice(i) : src.slice(i, i + stop));
          if (/^https?:\/\/[^\s/]/i.test(url)) { add({ type: 'url', raw: url }, i + url.length); continue; }
          runEnd = i + 8;
        } else if (web > 0 && !/\w/.test(run[web - 1])) runEnd = i + web;
        else {
          const word = run.length < 320 ? run.replace(/[.:]{1,3}$/, '') : '';
          const file = word && readFile(word, false);
          if (file) { add({ type: 'file', raw: word, file }, i + word.length); continue; }
          runEnd = end;
          if (!/[\\_~]/.test(run)) { i = end; continue; }
        }
      }
    }
    if (ch === '\\') {
      if (src[i + 1] && CAN_ESCAPE.includes(src[i + 1])) add({ type: 'plain', raw: src[i + 1] }, i + 2);
      else if (src[i + 1] === '\n') { flush(i); from = ++i; }
      else i++;
    } else if (ch === '`') {
      let size = 1;
      while (src[i + size] === '`') size++;
      let close = -1;
      if (!unclosed.has(size)) {
        for (const ticks = /`+/g, _ = (ticks.lastIndex = i + size); ;) {
          const m = ticks.exec(src);
          if (!m) { unclosed.add(size); break; }
          if (m[0].length === size) { close = m.index; break; }
        }
      }
      if (close < 0) { i += size; continue; }
      let code = src.slice(i + size, close).replace(/\n/g, ' ');
      if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
      add({ type: 'code', raw: code }, close + size);
    } else if (ch === '[' || (ch === '!' && src[i + 1] === '[')) {
      const image = ch === '!';
      add({ type: 'plain', raw: image ? '![' : '[' }, i + (image ? 2 : 1));
      brackets.push({ at: nodes.length - 1, image });
    } else if (ch === ']') {
      const open = brackets.pop(), live = open && (open.image || brackets.length >= noLinksBelow);
      noLinksBelow = Math.min(noLinksBelow, brackets.length);
      const end = live ? readLinkEnd(src, i + 1) : null, target = end && readTarget(end.url);
      if (!target) { i++; continue; }
      flush(i);
      const inner = nodes.splice(open.at).slice(1);
      from = i;
      if (open.image) add({ type: 'image', target, alt: plainText(inner) }, end.end);
      else { pairMarks(inner); add({ type: 'link', target, inner }, end.end); noLinksBelow = brackets.length; }
    } else if (ch === '<') {
      AUTOLINK.lastIndex = BREAK_TAG.lastIndex = i;
      const link = AUTOLINK.exec(src);
      if (link) add({ type: 'url', raw: link[1], href: /^(?:https?|mailto):/i.test(link[1]) ? link[1] : `mailto:${link[1]}` }, AUTOLINK.lastIndex);
      else if (BREAK_TAG.test(src)) add({ type: 'break' }, BREAK_TAG.lastIndex);
      else i++;
    } else if (ch === '&') {
      ENTITY.lastIndex = i;
      const m = ENTITY.exec(src);
      if (m) add({ type: 'plain', raw: ENTITIES[m[0].slice(1, -1)] }, ENTITY.lastIndex);
      else i++;
    } else if (ch === '*' || ch === '_' || ch === '~') {
      let size = 1;
      while (src[i + size] === ch) size++;
      const { opens, closes } = size > 6 || (ch === '~' && size !== 2) ? {} : delimiter(src, i, ch, size);
      if (opens || closes) add({ type: 'mark', ch, size, left: size, opens, closes, before: '', after: '' }, i + size);
      else i += size;
    } else if (ch === '\n') {
      let end = i;
      while (end > from && src[end - 1] === ' ') end--;
      const next = i + 1;
      flush(end);
      nodes.push({ type: 'break' });
      i = from = next;
    } else i++;
  }
  flush(src.length);
  return nodes;
}

/** Pairs * _ and ~~ the way CommonMark does, without looking at the same mark twice. */
function pairMarks(nodes) {
  const marks = nodes.filter((n) => n.type === 'mark');
  marks.forEach((m, n) => { m.n = n; m.prev = marks[n - 1] || null; m.next = marks[n + 1] || null; });
  const drop = (m) => { if (m.prev) m.prev.next = m.next; if (m.next) m.next.prev = m.prev; };
  const floor = new Map();
  let close = marks[0];
  while (close) {
    if (!close.closes) { close = close.next; continue; }
    const key = `${close.ch}${close.opens ? 1 : 0}${close.size % 3}`, bottom = floor.get(key) ?? -1;
    let open = close.prev;
    while (open && open.n > bottom) {
      const odd = (close.opens || open.closes) && close.size % 3 && (open.size + close.size) % 3 === 0;
      if (open.ch === close.ch && open.opens && !odd) break;
      open = open.prev;
    }
    if (!open || open.n <= bottom) {
      floor.set(key, close.prev?.n ?? -1);
      if (!close.opens) drop(close);
      close = close.next;
      continue;
    }
    const size = Math.min(2, open.left, close.left), tag = close.ch === '~' ? 'del' : size === 2 ? 'strong' : 'em';
    open.after = `<${tag}>${open.after}`;
    close.before += `</${tag}>`;
    open.left -= size;
    close.left -= size;
    open.next = close;
    close.prev = open;
    if (!open.left) drop(open);
    if (!close.left) { drop(close); close = close.next; }
  }
}

const SEQ_REF = /(?<![\w/&#=.\\-])#(\d{1,7})(?![\w-])/g;

function textHtml({ raw, prev, next }, agents) {
  if (!/[@#]/.test(raw)) return escHtml(raw);
  const s = prev + raw + next, first = prev.length, last = s.length - next.length;
  const found = [];
  for (const m of s.matchAll(mentionPattern())) {
    const [match, id, qualifier] = m, named = qualifier && /[a-z]/i.test(qualifier), name = named ? qualifier : id;
    const start = m.index + match.lastIndexOf('@'), end = start + 1 + id.length + (named ? 1 + qualifier.length : 0);
    if (start < first || end > last || !agents.has(name.toLowerCase())) continue;
    found.push([start, end, `<span class="mention-tag ${agentHueClass(name)}">${escHtml(s.slice(start, end))}</span>`]);
  }
  for (const m of s.matchAll(SEQ_REF)) {
    const start = m.index, end = start + m[0].length;
    if (start >= first && end <= last) found.push([start, end, `<button type="button" class="seq-ref-btn" data-jump-seq="${m[1]}">#${m[1]}</button>`]);
  }
  found.sort((a, b) => a[0] - b[0]);
  let out = '', at = first;
  for (const [start, end, html] of found) {
    if (start < at) continue;
    out += escHtml(s.slice(at, start)) + html;
    at = end;
  }
  return out + escHtml(s.slice(at, last));
}

const plainText = (nodes) => nodes.map((n) => (
  n.type === 'break' ? ' ' : n.type === 'link' ? plainText(n.inner) : n.type === 'image' ? n.alt : n.type === 'mark' ? (n.left < 2 ? n.ch.repeat(n.left) : '') : n.raw)).join('');

const shownImages = new Set();
/** From now on this address may load by itself. Only call it when the reader has asked for the picture. */
export const allowImage = (url) => shownImages.add(url);

export function imageHtml(url, alt) {
  let host, own;
  try { const at = new URL(url); host = at.host; own = at.hostname === globalThis.location?.hostname; } catch { return escHtml(alt || url); }
  const name = alt ? `<span class="md-image-alt">${escHtml(alt)}</span>` : '';
  if (!shownImages.has(url)) {
    return `<button type="button" class="md-image-btn" data-show-image="${escHtml(url)}" data-image-alt="${escHtml(alt)}">${iconSvg('image')}<span>${t('Show image from {host}', { host: escHtml(host) })}</span>${name}</button>`;
  }
  // Another program on this computer must not get the cookie of this room along with the request.
  return `<span class="md-image"><iframe class="md-image-frame" sandbox="${own ? '' : 'allow-same-origin'}" src="/api/remote-image?url=${escHtml(encodeURIComponent(url))}" title="${escHtml(alt || t('Image from {host}', { host }))}"></iframe>` +
    `<span class="md-image-note">${name}${anchor(url, escHtml(host))}</span></span>`;
}

function inlineHtml(nodes, ctx, inLink = false) {
  let out = '';
  for (const n of nodes) {
    if (n.type === 'text') out += inLink ? escHtml(n.raw) : textHtml(n, ctx.agents);
    else if (n.type === 'mark') out += n.before + n.ch.repeat(n.left) + n.after;
    else if (n.type === 'break') out += '<br />';
    else if (n.type === 'code') {
      const file = inLink ? null : readFile(n.raw, true);
      out += file ? fileChip(file, shortPath(n.raw)) : `<code>${escHtml(n.raw)}</code>`;
    } else if (n.type === 'file') out += inLink ? escHtml(n.raw) : fileChip(n.file, shortPath(n.raw));
    else if (n.type === 'url') out += inLink ? escHtml(n.raw) : anchor(n.href || n.raw, escHtml(n.raw));
    else if (n.type === 'link') {
      const { href, file } = n.target;
      if (href && !inLink) out += anchor(href, inlineHtml(n.inner, ctx, true));
      else if (file && !inLink) {
        const label = plainText(n.inner).trim() || file.path;
        out += fileChip(file, file.line && !/\d$/.test(label) ? `${shortPath(label)}:${file.line}` : shortPath(label));
      } else out += inlineHtml(n.inner, ctx, true);
    } else if (n.type === 'image') {
      const { href, file } = n.target;
      out += inLink ? escHtml(n.alt || t('Image')) : href && /^http/i.test(href) ? imageHtml(href, n.alt) : file ? fileChip(file, shortPath(n.alt || file.path), 'md-file is-picture') : escHtml(n.alt || t('Image'));
    } else out += escHtml(n.raw);
  }
  return out;
}

function inline(src, ctx) {
  const nodes = readInline(src);
  pairMarks(nodes);
  return inlineHtml(nodes, ctx);
}

/* === Code blocks and diagrams === */

const FOLD_OVER = 40, FOLD_TO = 24;
const opened = new Set();
/** Remembers what the reader opened, so the block looks the same when the message is drawn again. */
export const setBlockOpen = (key, open) => (open ? opened.add(key) : opened.delete(key));

// The start of a block names it. That stays the same while the rest is still being written.
function blockKey(info, code) {
  let h = 2166136261;
  for (const ch of `${info}\n${code.slice(0, 400)}`) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return (h >>> 0).toString(36);
}

/** What stands after the ``` : a language, often with a file: "js", "ts title=src/a.ts", "12:20:src/a.ts". */
function readInfo(info) {
  const first = info.split(/\s/, 1)[0].replace(/^\{?\.?|[,}]$/g, '');
  const cited = /^(\d{1,7}):\d{1,7}:(.+)$/.exec(first), joined = cited ? null : /^([\w+#-]{1,20}):(.+\.\w+)$/.exec(first);
  const named = /(?:^|\s)(?:title|file|filename)=(?:"([^"]*)"|(\S+))/.exec(info);
  const path = cited?.[2] || joined?.[2] || named?.[1] || named?.[2] || (first.includes('.') && !languageId(first) ? first : '');
  const file = path ? readFile(path, true) : null;
  if (file && cited) file.line = cited[1];
  return { lang: joined ? joined[1] : file && path === first || cited ? languageOfFile(path) : first, file };
}

export function renderCodeBlock(rawInfo, code, { writing = false } = {}) {
  const info = rawInfo.trim().slice(0, 300), { lang, file } = readInfo(info);
  const key = blockKey(info, code), open = opened.has(key);
  const svg = !writing && languageId(lang) === 'mermaid' ? diagramSvg(code) : null;
  const head = (label, extra = '') => `<div class="code-block-head"><span>${escHtml(label)}</span>${file ? fileChip(file, shortPath(file.line ? `${file.path}:${file.line}` : file.path)) : ''}` +
    `${extra}<button type="button" class="msg-act-btn" data-copy-code="true">${t('Copy')}</button></div>`;
  const wrap = (cls, html) => `<div class="code-block-wrap${cls}" data-block="${key}" data-info="${escHtml(info)}">${html}</div>`;
  if (svg) {
    return wrap(' is-diagram', head(t('Diagram'), `<button type="button" class="msg-act-btn" data-diagram-source aria-pressed="${open}">${open ? t('Show diagram') : t('Show source')}</button>`) +
      `${open ? '' : `<div class="diagram-view">${svg}</div>`}<pre${open ? '' : ' hidden'}><code>${escHtml(code)}</code></pre>`);
  }
  const lines = code.split('\n');
  if (lines.length <= FOLD_OVER) return wrap('', `${head(languageLabel(lang))}<pre><code>${highlight(code, lang)}</code></pre>`);
  const body = open ? highlight(code, lang)
    : `${highlight(lines.slice(0, FOLD_TO).join('\n'), lang)}<span class="code-rest" hidden>\n${escHtml(lines.slice(FOLD_TO).join('\n'))}</span>`;
  return wrap(open ? '' : ' is-folded', `${head(languageLabel(lang))}<pre><code>${body}</code></pre>` +
    `<button type="button" class="code-more" data-code-more aria-expanded="${open}">${open ? t('Show fewer lines') : t('Show all {n} lines', { n: lines.length })}</button>`);
}

/* === Blocks: paragraphs, lists, tables, quotes === */

const RULE = /^(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const HEADING = /^(#{1,6})[ \t]+(\S.*)$/;
const ITEM = /^(?:([-*+•])|(\d{1,9})([.)]))(?:([ \t]+)(.*))?$/;
const NOTES = { note: t('Note'), tip: t('Tip'), important: t('Important'), warning: t('Warning'), caution: t('Caution') };
const LONG_CELL = 36;

const indentOf = (line) => { let n = 0; while (line[n] === ' ') n++; return n; };
const readFence = (text) => {
  if (!text.startsWith('```') && !text.startsWith('~~~')) return null;
  let size = 3;
  while (text[size] === text[0]) size++;
  const info = text.slice(size);
  return text[0] === '`' && info.includes('`') ? null : { ch: text[0], size, info };
};
const closesFence = (text, fence) => {
  const t = text.trim();
  if (t.length < fence.size || t[0] !== fence.ch) return false;
  for (const ch of t) if (ch !== fence.ch) return false;
  return true;
};
function readItem(text) {
  const m = ITEM.exec(text);
  if (!m || RULE.test(text)) return null;
  const mark = (m[1] || m[2] + m[3]).length, gap = m[4]?.length || 1;
  return { kind: m[1] || m[3], number: m[2] ? Number(m[2]) : null, width: mark + (gap > 4 ? 1 : gap), text: m[5] || '' };
}
/** Can this line end the paragraph above it? */
const startsBlock = (text) => {
  if (!/^[-*+•>#`~_\d]/.test(text)) return false;
  if (text[0] === '>' || readFence(text) || HEADING.test(text) || RULE.test(text)) return true;
  const item = readItem(text);
  return Boolean(item && item.text && (item.number === null || item.number < 1000));
};

function tableCells(line) {
  const text = line.trim(), cells = [];
  let cell = '', ticks = 0;
  for (let i = text[0] === '|' ? 1 : 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && text[i + 1] === '|') { cell += '|'; i++; continue; }
    if (ch === '`') ticks = ticks ? 0 : text.indexOf('`', i + 1) > 0 ? 1 : 0;
    if (ch === '|' && !ticks) { cells.push(cell.trim()); cell = ''; } else cell += ch;
  }
  if (cell.trim()) cells.push(cell.trim());
  return cells;
}
const isTableRule = (line) => line !== undefined && line.includes('-') && line.includes('|') && /^[\s|:-]+$/.test(line);

function tableHtml(rows, ctx) {
  const head = tableCells(rows[0]);
  const sides = tableCells(rows[1]).map((c) => (c.endsWith(':') ? (c.startsWith(':') ? 'is-center' : 'is-right') : ''));
  const row = (cells, tag) => {
    const missing = head.length - cells.length;
    return `<tr>${cells.slice(0, head.length).map((cell, i) => {
      const cls = [sides[i], cell.length > LONG_CELL ? 'is-long' : ''].filter(Boolean).join(' ');
      return `<${tag}${cls ? ` class="${cls}"` : ''}>${inline(cell, ctx)}</${tag}>`;
    }).join('')}${missing > 0 ? `<td colspan="${missing}"></td>` : ''}</tr>`;
  };
  return `<div class="md-table-wrap"><table class="md-table"><thead>${row(head, 'th')}</thead><tbody>${rows.slice(2).map((r) => row(tableCells(r), 'td')).join('')}</tbody></table></div>`;
}

function listHtml(lines, at, ctx, depth) {
  const base = indentOf(lines[at]), first = readItem(lines[at].slice(base));
  const items = [];
  let i = at, loose = false;
  while (i < lines.length) {
    const pad = indentOf(lines[i]), item = readItem(lines[i].slice(pad));
    if (!item || item.kind !== first.kind || pad > base + 1) break;
    const body = [item.text], content = pad + item.width;
    let shift = 0, fence = readFence(item.text), done = false;
    for (i++; i < lines.length; i++) {
      const line = lines[i], p = indentOf(line), text = line.slice(p);
      if (fence) {
        body.push(line.slice(Math.min(p, shift || content)));
        if (closesFence(text, fence)) fence = null;
        continue;
      }
      if (!text.trim()) {
        let k = i + 1;
        while (k < lines.length && !lines[k].trim()) k++;
        if (k === lines.length) { i = k; done = true; break; }
        const np = indentOf(lines[k]), next = readItem(lines[k].slice(np));
        if (np >= base + 2) { body.push(''); loose ||= !next; i = k - 1; continue; }
        done = !next || next.kind !== first.kind;
        loose ||= !done;
        i = k;
        break;
      }
      const child = readItem(text);
      if (p < base + 2) {
        if (child) break;
        if (startsBlock(text)) { done = true; break; }
        body.push(text);
        continue;
      }
      shift ||= Math.min(p, content);
      body.push(line.slice(Math.min(p, shift)));
      fence = readFence(text);
    }
    items.push(body);
    if (done) break;
  }
  let tasks = false;
  const html = items.map((body) => {
    const task = /^\[([ xX])\][ \t]+(?=\S)/.exec(body[0]);
    if (!task) return `<li>${blocksHtml(body, ctx, depth + 1, !loose)}</li>`;
    tasks = true;
    body[0] = body[0].slice(task[0].length);
    let own = body.findIndex((l, n) => n > 0 && (!l.trim() || startsBlock(l.trim())));
    if (own < 0) own = body.length;
    const done = task[1] !== ' ', rest = body.slice(own);
    return `<li class="md-task${done ? ' is-done' : ''}"><span class="md-check" role="img" aria-label="${done ? t('Done') : t('To do')}">${done ? '✓' : ''}</span>` +
      `<div class="md-task-main"><span class="md-task-text">${inline(body.slice(0, own).join('\n'), ctx)}</span>${rest.length ? blocksHtml(rest, ctx, depth + 1, !loose) : ''}</div></li>`;
  }).join('');
  const cls = [tasks ? 'md-task-list' : '', loose ? 'md-loose' : ''].filter(Boolean).join(' ');
  const open = first.number === null ? 'ul' : 'ol';
  return { html: `<${open}${cls ? ` class="${cls}"` : ''}${first.number !== null && first.number !== 1 ? ` start="${first.number}"` : ''}>${html}</${open}>`, next: i };
}

function blocksHtml(lines, ctx, depth = 0, tight = false) {
  if (depth > MAX_DEPTH) return inline(lines.join('\n').trim(), ctx);
  const out = [], noClose = {};
  let i = 0;
  const findClose = (from, fence) => {
    if (!(fence.size >= noClose[fence.ch])) {
      for (let j = from; j < lines.length; j++) if (closesFence(lines[j], fence)) return { end: j, next: j + 1 };
      noClose[fence.ch] = fence.size;
    }
    // Some write the closing marks at the end of the last line of code.
    if (fence.ch === '`' && !noClose.tail) {
      for (let j = from; j < lines.length; j++) {
        if (lines[j].trimEnd().endsWith('```')) return { end: j, next: j + 1, tail: lines[j].trimEnd().replace(/`{3,20}$/, '') };
      }
      noClose.tail = true;
    }
    return null;
  };

  while (i < lines.length) {
    const pad = indentOf(lines[i]), text = lines[i].slice(pad).trimEnd();
    if (!text) { i++; continue; }

    const fence = readFence(text);
    if (fence) {
      const close = findClose(i + 1, fence), body = lines.slice(i + 1, close ? close.end : lines.length);
      if (close?.tail !== undefined) body.push(close.tail);
      out.push(renderCodeBlock(fence.info, body.map((l) => l.slice(Math.min(indentOf(l), pad))).join('\n'), { writing: !close }));
      i = close ? close.next : lines.length;
      continue;
    }
    if (RULE.test(text)) { out.push('<hr class="md-hr" />'); i++; continue; }

    const heading = HEADING.exec(text);
    if (heading) {
      const level = Math.min(6, heading[1].length + 1);
      let end = heading[2].length;
      while (heading[2][end - 1] === '#') end--;
      if (end < heading[2].length && heading[2][end - 1] !== ' ') end = heading[2].length;
      out.push(`<h${level}>${inline(heading[2].slice(0, end).trimEnd(), ctx)}</h${level}>`);
      i++;
      continue;
    }
    if (text.includes('|') && isTableRule(lines[i + 1])) {
      const from = i;
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) i++;
      out.push(tableHtml(lines.slice(from, i), ctx));
      continue;
    }
    if (text[0] === '>') {
      const inner = [];
      for (; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t[0] === '>') inner.push(t.slice(t[1] === ' ' ? 2 : 1));
        else if (t && inner.at(-1)?.trim() && !startsBlock(t)) inner.push(t);
        else break;
      }
      const note = /^\s*\[!(note|tip|important|warning|caution)\]\s*$/i.exec(inner[0])?.[1].toLowerCase();
      if (note) inner.shift();
      out.push(`<blockquote${note ? ` class="is-${note}"><p class="md-note">${NOTES[note]}</p>` : '>'}${blocksHtml(inner, ctx, depth + 1)}</blockquote>`);
      continue;
    }
    if (readItem(text)) {
      const list = listHtml(lines, i, ctx, depth);
      out.push(list.html);
      i = list.next;
      continue;
    }

    const para = [];
    let title = false;
    while (i < lines.length) {
      const t = lines[i].trim();
      if (!t || (para.length && (startsBlock(t) || (t.includes('|') && isTableRule(lines[i + 1]))))) break;
      if (para.length === 1 && /^={3,}$/.test(t)) { title = true; i++; break; }
      // A fence that starts behind the last words of a line.
      const tick = t.endsWith('`') ? -1 : t.indexOf('```');
      const late = tick > 0 && t.indexOf('```', tick + 3) < 0 ? readFence(t.slice(tick)) : null;
      if (late && /^[\w+#-]{1,20}$/.test(late.info) && findClose(i + 1, late)) {
        para.push(t.slice(0, tick).trimEnd());
        lines[i] = t.slice(tick);
        break;
      }
      para.push(t);
      i++;
    }
    const html = inline(para.join('\n'), ctx);
    out.push(title ? `<h2>${html}</h2>` : tight && !out.length ? html : `<p>${html}</p>`);
  }
  return out.join('');
}

const linesOf = (rawText) => String(rawText ?? '').split(/\r\n?|[\n\u2028\u2029]/)
  .map((l) => (/^ *\t/.test(l) ? l.replace(/^[ \t]+/, (pad) => pad.replace(/ {0,3}\t/g, '    ')) : l));

export function renderMarkdown(rawText, knownAgents = []) {
  const agents = new Set(['all', 'everyone', 'team', ...knownAgents.map((a) => String(a).toLowerCase())]);
  return blocksHtml(linesOf(rawText), { agents });
}

/** A message on one line without its Markdown marks, for lists, quotes and notices. The text may have been cut off anywhere. */
export function previewText(rawText, max = 400) {
  const kept = [], code = [];
  let inCode = false;
  for (const line of linesOf(String(rawText ?? '').slice(0, max * 4))) {
    let t = line.trim();
    if (/^(?:```|~~~)[^`]*$/.test(t)) { inCode = !inCode; continue; }
    if (inCode) { code.push(t); continue; }
    if (!t || RULE.test(t) || isTableRule(t)) continue;
    while (t[0] === '>') t = t.slice(1).trimStart();
    t = t.replace(/^#{1,6}[ \t]+/, '').replace(/^(?:[-*+•][ \t]+)?(?:\[[ xX]\][ \t]+)?/, '');
    kept.push(t.startsWith('|') ? tableCells(t).join(' ') : t);
  }
  // Code says little on one line. It is only shown when there is nothing else.
  if (!kept.length) return code.join(' ').trim().slice(0, max);
  const nodes = readInline(kept.join(' ').replace(/!?\[([^\]\n]{0,200})\]\([^)\s]{0,400}$/, '$1'));
  pairMarks(nodes);
  const text = plainText(nodes).replace(/`+/g, '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}
