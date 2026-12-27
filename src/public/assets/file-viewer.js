// The files of the room's project beside the chat: find one, read it, hand lines of it to the AIs, change a little.
import { api, copyToClipboard, showToast } from './api.js';
import { escHtml } from './escape.js';
import {
  askedAbout, besideFile, changedLines, compareCells, fileRef, fileSize, guessSeparator, linesLabel, parseFileSpec, parseTable, patchText, plainMarkdown,
} from './file-tools.js';
import { highlightLines, languageLabel, languageOfFile } from './highlight.js';
import { language, t, tn } from './i18n.js';
import { iconSvg } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { replyHandlers } from './reply-actions.js';
import { agentHueClass, calledAgents, renderUnifiedDiffLines } from './views.js';

const BLOCK = 100, LEAD = 150, MAX_COLOURED = 60_000, MAX_ROW = 2000, MAX_ROW_OPEN = 200_000, MAX_READ = 300_000, TABLE_STEP = 300;
const ROOT_NAMED = 5, MAX_FINDS = 20_000;
const isSmall = () => window.innerWidth <= 1120;
const isTouch = () => window.matchMedia('(hover: none)').matches;
const num = (n) => n.toLocaleString(language);
const folderOf = (path) => path.split('/').slice(0, -1).join('/');
const nameOf = (path) => path.split(/[\\/]/).at(-1);
const make = (tag, cls, html = '') => { const el = document.createElement(tag); el.className = cls; el.innerHTML = html; return el; };
const splitRows = (text) => { const rows = text.split(/\r\n|\n/); if (rows.length > 1 && rows.at(-1) === '') rows.pop(); return rows; };

/* === Text with line numbers ===
   Only the lines near the screen exist in the page. The others are empty blocks of the right height, so 100,000 lines scroll like 100. */

function createTextPane(host, { onPick }) {
  let lines = [], first = 1, lang = '', code = null, whole = null, changed = new Set(), asked = [], open = new Set();
  let picked = null, anchor = 0, dragging = false, finds = [], findAt = -1, query = '', seen = null;
  const filled = new Set();
  const last = () => first + lines.length - 1;
  const block = (line) => code?.children[Math.floor((line - first) / BLOCK)];
  const rowOf = (line) => code?.querySelector(`.fv-line[data-line="${line}"]`);

  function coloured(from, to) {
    if (!lang) return lines.slice(from, to).map((row) => escHtml(row.slice(0, MAX_ROW)));
    if (whole) return whole.slice(from, to);
    // Read from a little further up, so a comment or text that began there keeps its colour.
    const start = Math.max(0, from - LEAD);
    return highlightLines(lines.slice(start, to).map((row) => row.slice(0, MAX_ROW)).join('\n'), lang).slice(from - start);
  }

  function rowHtml(index, html) {
    const line = first + index, long = lines[index].length - MAX_ROW;
    const shown = open.has(line) ? escHtml(lines[index].slice(0, MAX_ROW_OPEN)) : html;
    const rest = long > 0 && !open.has(line) ? `<button type="button" class="fv-more-text" data-fv-long="${line}">${tn(long, '{n} more character', '{n} more characters', { n: num(long) })}</button>` : '';
    const cls = `fv-line${picked && line >= picked.from && line <= picked.to ? ' is-picked' : ''}${changed.has(line) ? ' is-changed' : ''}${asked.some((a) => line >= a.from && line <= a.to) ? ' is-asked' : ''}`;
    return `<div class="${cls}" data-line="${line}"><span class="fv-no" data-n="${line}"></span><span class="fv-text">${shown}</span>${rest}</div>`;
  }

  function fill(el) {
    const at = Number(el.dataset.at);
    if (filled.has(at)) return;
    filled.add(at);
    const from = at * BLOCK, to = Math.min(lines.length, from + BLOCK), html = coloured(from, to);
    el.innerHTML = lines.slice(from, to).map((_row, i) => rowHtml(from + i, html[i] ?? '')).join('');
    paintAsked(el);
    paintFinds();
  }
  const redraw = () => { for (const at of [...filled]) { filled.delete(at); if (code.children[at]) fill(code.children[at]); } };

  function show(next) {
    clear();
    ({ lines, first, lang } = next);
    changed = next.changed || new Set();
    const text = lines.length < 5000 ? lines.join('\n') : '';
    whole = lang && text && text.length <= MAX_COLOURED && lines.every((row) => row.length <= MAX_ROW) ? highlightLines(text, lang) : null;
    code = make('div', 'fv-code');
    code.style.setProperty('--fv-digits', String(String(last()).length));
    for (let at = 0; at * BLOCK < lines.length; at += 1) {
      const el = make('div', 'fv-block');
      el.dataset.at = at;
      el.style.setProperty('--n', String(Math.min(BLOCK, lines.length - at * BLOCK)));
      code.append(el);
    }
    host.append(code);
    seen = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (isIntersecting) fill(target);
        // Far away blocks are emptied again, but not under a text selection.
        else if (filled.size > 40 && document.getSelection()?.isCollapsed !== false) { target.replaceChildren(); filled.delete(Number(target.dataset.at)); }
      }
    }, { root: host, rootMargin: '900px 0px' });
    for (const el of code.children) seen.observe(el);
  }

  function clear() {
    seen?.disconnect();
    filled.clear();
    open = new Set();
    lines = []; finds = []; findAt = -1; query = ''; asked = []; picked = null; anchor = 0;
    code?.remove();
    code = null;
    paintFinds();
  }

  function goTo(line, { where = 'center' } = {}) {
    const at = Math.max(first, Math.min(last(), line)), el = block(at);
    if (!el) return;
    fill(el);
    const move = () => rowOf(at)?.scrollIntoView({ block: where, behavior: 'instant' });
    move();
    // With wrapped lines the blocks above only get their real height once they are drawn.
    requestAnimationFrame(() => requestAnimationFrame(move));
  }

  const topLine = () => {
    const edge = host.getBoundingClientRect().top;
    for (const at of [...filled].sort((a, b) => a - b)) {
      for (const row of code.children[at].children) if (row.getBoundingClientRect().bottom > edge + 1) return Number(row.dataset.line);
    }
    return first;
  };

  /* Picking lines: a click on a number, with Shift or by dragging for more. On a touch screen every tap on a line counts. */
  function pick(from, to, { byText = false } = {}) {
    const next = from ? { from: Math.max(first, Math.min(from, to)), to: Math.min(last(), Math.max(from, to)), byText } : null;
    picked = next;
    for (const row of code?.querySelectorAll('.fv-line') || []) row.classList.toggle('is-picked', Boolean(next && !byText && Number(row.dataset.line) >= next.from && Number(row.dataset.line) <= next.to));
    onPick(next);
  }
  const lineAt = (target) => Number(target?.closest?.('.fv-line')?.dataset.line) || 0;

  const onDown = (e) => {
    if (e.button || !e.target.closest('.fv-no') || e.pointerType === 'touch') return;
    e.preventDefault();
    host.focus({ preventScroll: true });
    document.getSelection()?.removeAllRanges();
    const line = lineAt(e.target);
    if (e.shiftKey && anchor) return pick(anchor, line);
    if (picked && !picked.byText && picked.from === line && picked.to === line) { anchor = 0; return pick(0); }
    anchor = line;
    dragging = true;
    host.setPointerCapture?.(e.pointerId);
    pick(line, line);
  };
  const onMove = (e) => {
    if (!dragging) return;
    const box = host.getBoundingClientRect();
    if (e.clientY < box.top + 12) host.scrollTop -= 24;
    if (e.clientY > box.bottom - 12) host.scrollTop += 24;
    const line = lineAt(document.elementFromPoint(box.left + 12, Math.max(box.top + 4, Math.min(box.bottom - 4, e.clientY))));
    if (line) pick(anchor, line);
  };
  const onUp = () => { dragging = false; };
  const onClick = (e) => {
    const long = e.target.closest('[data-fv-long]');
    if (long) { open.add(Number(long.dataset.fvLong)); return redraw(); }
    if (!code || e.target.closest('button, a') || document.getSelection()?.isCollapsed === false) return;
    const line = lineAt(e.target);
    if (!line) return;
    if (!isTouch()) { if (picked && !e.target.closest('.fv-no')) { anchor = 0; pick(0); } return; }
    if (picked && line >= picked.from && line <= picked.to) { anchor = 0; return pick(0); }
    if (picked && anchor) return pick(anchor, line);
    anchor = line;
    pick(line, line);
  };
  let selecting = 0;
  const onSelect = () => {
    clearTimeout(selecting);
    selecting = setTimeout(() => {
      const sel = document.getSelection();
      if (!code || dragging) return;
      if (!sel || sel.isCollapsed || !code.contains(sel.anchorNode) || !code.contains(sel.focusNode)) { if (picked?.byText && !sel?.toString()) pick(0); return; }
      const range = sel.getRangeAt(0);
      const [a, b] = [range.startContainer, range.endContainer].map((n) => lineAt(n.nodeType === 1 ? n : n.parentElement));
      if (a && b) { anchor = a; pick(a, range.endOffset || b === a ? b : b - 1, { byText: true }); }
    }, 120);
  };
  const onKey = (e) => {
    if (!code || !e.shiftKey || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || e.target !== host) return;
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    if (!picked) { anchor = topLine(); return pick(anchor, anchor); }
    const moving = Math.max(first, Math.min(last(), (picked.from === anchor ? picked.to : picked.from) + step));
    pick(anchor, moving);
    rowOf(moving)?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointermove', onMove);
  for (const end of ['pointerup', 'pointercancel']) host.addEventListener(end, onUp);
  host.addEventListener('click', onClick);
  host.addEventListener('keydown', onKey);
  document.addEventListener('selectionchange', onSelect);

  /* Find: matches are counted in the text and only painted where lines are drawn. */
  function paintFinds() {
    if (!window.CSS?.highlights) return;
    const all = new Highlight(), now = new Highlight(), size = query.length;
    if (code && size) {
      for (const [i, { line, at }] of finds.entries()) {
        const row = filled.has(Math.floor((line - first) / BLOCK)) && rowOf(line)?.querySelector('.fv-text');
        if (!row) continue;
        const range = new Range(), walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
        let pos = 0, begun = false, done = false;
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          const end = pos + node.length;
          if (!begun && at < end) { range.setStart(node, at - pos); begun = true; }
          if (begun && at + size <= end) { range.setEnd(node, at + size - pos); done = true; break; }
          pos = end;
        }
        if (done) (i === findAt ? now : all).add(range);
      }
    }
    CSS.highlights.set('fv-find', all);
    CSS.highlights.set('fv-now', now);
  }
  function find(text) {
    query = text.toLowerCase();
    finds = [];
    findAt = -1;
    if (query) {
      lines.forEach((row, i) => {
        const low = row.toLowerCase();
        for (let at = low.indexOf(query); at >= 0 && finds.length < MAX_FINDS; at = low.indexOf(query, at + query.length)) finds.push({ line: first + i, at });
      });
    }
    paintFinds();
    return finds.length;
  }
  function stepFind(step, near = 0) {
    if (!finds.length) return 0;
    if (near) findAt = Math.max(0, finds.findIndex((f) => f.line >= near));
    else findAt = (findAt + step + finds.length) % finds.length;
    goTo(finds[findAt].line);
    paintFinds();
    return findAt + 1;
  }

  /* Lines you asked about carry the same rings as your message. A ring fills when that AI has answered. */
  function paintAsked(scope = code) {
    for (const old of scope?.querySelectorAll('.fv-rings') || []) old.remove();
    for (const ask of asked) {
      const row = ask.rings && scope?.querySelector(`.fv-line[data-line="${ask.from}"]`);
      if (row) row.insertAdjacentHTML('beforeend', `<span class="fv-rings">${ask.rings}</span>`);
    }
  }
  function setAsked(next) {
    const key = (list) => JSON.stringify(list.map((a) => [a.from, a.to, a.rings]));
    if (!code || key(next) === key(asked)) return;
    const before = new Set([...code.querySelectorAll('.fv-rings .is-answered')].map((r) => `${lineAt(r)} ${r.dataset.jumpSeq}`)), had = asked.length;
    asked = next.filter((a) => a.from <= last());
    for (const row of code.querySelectorAll('.fv-line')) { const n = Number(row.dataset.line); row.classList.toggle('is-asked', asked.some((a) => n >= a.from && n <= a.to)); }
    paintAsked();
    if (had) for (const ring of code.querySelectorAll('.fv-rings .is-answered')) if (!before.has(`${lineAt(ring)} ${ring.dataset.jumpSeq}`)) ring.classList.add('just-answered');
  }

  return {
    show, clear, goTo, pick, topLine, find, stepFind, setAsked,
    pickFrom: (from, to) => { anchor = from; pick(from, to); },
    picked: () => picked, lineCount: () => lines.length, shows: (line) => Boolean(code) && line >= first && line <= last(),
    text: (from, to) => lines.slice(from - first, to - first + 1).join('\n'),
  };
}

/* === The panel === */

const TOOLS = {
  read: [], // filled by kind: Read or Table, Source
  find: ['search', t('Find in this file (Ctrl+F)')], wrap: ['wrap', t('Wrap long lines')], edit: ['edit', t('Edit')], editor: ['externalLink', t('Open in your editor')],
};
const NICER = { Read: t('Read'), Table: t('Table'), Picture: t('Picture') };

/**
 * @param root      #fileMode in the right panel
 * @param scope     () => what the server needs to know which project is meant: { workspace_id, channel }
 * @param ask       (what) => puts a file or lines of it into the message
 * @param named     () => files that were named in the room, newest first
 * @param room      () => the state for calledAgents(), and { me: [ids] }
 */
export function createFileViewer({ root, panel, shell, scope, isOwner, sameComputer, openEditor, ask, named, room, jump, onToggle, onSaved = () => {} }) {
  root.innerHTML = `<div class="panel-head fv-head">
      <button type="button" class="ghost-icon-btn" data-fv="browse" title="${t('All files')}" aria-label="${t('All files')}">${iconSvg('folder')}</button>
      <div class="fv-title"><h2 class="panel-title" tabindex="-1"></h2><p class="panel-sub"></p></div>
      <button type="button" class="ghost-icon-btn" data-fv="close" title="${t('Close')}" aria-label="${t('Close files')}">${iconSvg('close')}</button>
    </div>
    <div class="fv-bar"></div>
    <form class="fv-find" role="search" hidden>
      <input type="search" class="field-input compact" aria-label="${t('Find in this file')}" placeholder="${t('Find text, or :120 for a line')}" autocomplete="off" spellcheck="false" />
      <span class="fv-found" role="status"></span>
      <button type="button" class="ghost-icon-btn" data-fv="find-up" title="${t('Previous (Shift+Enter)')}" aria-label="${t('Previous match')}">${iconSvg('chevronUp')}</button>
      <button type="submit" class="ghost-icon-btn" title="${t('Next (Enter)')}" aria-label="${t('Next match')}">${iconSvg('chevronDown')}</button>
      <button type="button" class="ghost-icon-btn" data-fv="find-close" title="${t('Close')}" aria-label="${t('Close find')}">${iconSvg('close')}</button>
    </form>
    <div class="fv-note" role="status" hidden></div>
    <div class="fv-body" tabindex="0" role="region"></div>
    <div class="fv-foot" hidden></div>`;
  const q = (sel) => root.querySelector(sel);
  const [title, sub, bar, findForm, note, body, foot] = ['.panel-title', '.panel-sub', '.fv-bar', '.fv-find', '.fv-note', '.fv-body', '.fv-foot'].map(q);
  const findInput = findForm.querySelector('input');

  let isOpen = false, view = 'browse', where = {}, file = null, original = null, folder = '', project = '', mode = 'source', editing = null, opener = null;
  let ticket = 0, backStep = false, under = false, fromList = false, farFinds = null, farAt = -1;
  let wrap = null;
  try { wrap = localStorage.getItem('ahub_file_wrap'); } catch { /* private window */ }
  const pane = createTextPane(body, { onPick: () => drawFoot() });
  const url = (route, params = {}) => `/api/files/${route}?${new URLSearchParams(Object.entries({ ...where, ...params }).filter(([, v]) => v))}`;
  const rawUrl = () => url('raw', { path: file.path, v: file.version });
  const isMarkdown = () => /\.(?:md|markdown|mdx)$/i.test(file.name);
  const isTable = () => /\.(?:csv|tsv|tab)$/i.test(file.name);
  const isSvg = () => /\.svg$/i.test(file.name);
  /** The other way to look at a text: a key of NICER. */
  const nicer = () => (file?.kind !== 'text' || !file.text ? null : isMarkdown() && !file.part && file.text.length <= MAX_READ ? 'Read' : isTable() && (!file.part || file.part.first === 1) ? 'Table' : isSvg() && !file.part ? 'Picture' : null);
  const isWrapped = () => (wrap === null ? window.innerWidth <= 780 : wrap === '1');
  const draftKey = () => `utz_file_draft:${where.workspace_id || ''}:${where.worktree || ''}:${file.path}`;
  const store = (key, value) => { try { if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value); } catch { /* full or blocked */ } };
  const stored = (key) => { try { return JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { return null; } };

  /* --- Opening and closing --- */

  function reveal() {
    if (isOpen) return;
    isOpen = true;
    opener = document.activeElement;
    under = panel.classList.contains('open'); // a thread or the changes, on a small screen
    root.classList.remove('hidden');
    shell.classList.add('has-file');
    onToggle(true);
    // On a small screen the panel covers the chat, so Back has to close it instead of leaving the room.
    if (isSmall() && !backStep) { backStep = true; window.history.pushState({ ...window.history.state, utzFile: true }, ''); }
  }

  function close({ byBack = false, keepFocus = false } = {}) {
    if (!isOpen) return;
    keepDraft();
    isOpen = false;
    ticket += 1;
    root.classList.add('hidden');
    shell.classList.remove('has-file');
    pane.clear();
    body.replaceChildren();
    file = original = editing = null;
    if (backStep && !byBack) { backStep = false; window.history.back(); }
    onToggle(false, under && panel.classList.contains('open'));
    if (!keepFocus && (!document.activeElement || document.activeElement === document.body || root.contains(document.activeElement)) && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  window.addEventListener('popstate', () => {
    if (!backStep) return;
    backStep = false;
    if (!isOpen) return;
    if (view === 'file' && fromList) { backStep = true; window.history.pushState({ ...window.history.state, utzFile: true }, ''); return void browse(folder); }
    close({ byBack: true });
  });
  // Another panel took this place.
  const others = new MutationObserver((changes) => {
    if (isOpen && changes.some(({ target, oldValue }) => (target.id === 'browserDrawer' ? !target.hidden : /\bhidden\b/.test(oldValue || '') && !target.classList.contains('hidden')))) close({ keepFocus: true });
  });
  for (const el of panel.querySelectorAll('.right-panel-body:not(#fileMode):not(#rosterMode)')) others.observe(el, { attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  const browser = document.getElementById('browserDrawer');
  if (browser) others.observe(browser, { attributes: true, attributeFilter: ['hidden'] });
  // On a small screen the panel also goes away with a tap beside it, or when another room is opened.
  new MutationObserver(() => { if (isOpen && isSmall() && !panel.classList.contains('open')) close({ keepFocus: true }); }).observe(panel, { attributes: true, attributeFilter: ['class'] });

  /* --- Folders and search --- */

  function browse(path = '', { focus = true } = {}) {
    reveal();
    keepDraft();
    ticket += 1;
    view = 'browse';
    folder = path;
    file = original = editing = null;
    pane.clear();
    root.dataset.view = 'browse';
    q('[data-fv="browse"]').hidden = true;
    title.textContent = t('Files');
    sub.textContent = project;
    findForm.hidden = note.hidden = foot.hidden = true;
    bar.innerHTML = `<label class="fv-search">${iconSvg('search')}<input type="search" class="field-input compact" placeholder="${t('Find a file')}" aria-label="${t('Find a file')}" autocomplete="off" spellcheck="false" /></label>`;
    body.className = 'fv-body is-list';
    body.setAttribute('aria-label', t('Files'));
    body.tabIndex = -1;
    if (focus && !isTouch()) bar.querySelector('input').focus({ preventScroll: true });
    return list(path);
  }

  const mark = (text, words) => {
    const low = text.toLowerCase(), word = words.find((w) => low.includes(w));
    if (!word) return escHtml(text);
    const at = low.indexOf(word);
    return `${escHtml(text.slice(0, at))}<mark>${escHtml(text.slice(at, at + word.length))}</mark>${escHtml(text.slice(at + word.length))}`;
  };
  const fileRow = (hit, words = []) => `<button type="button" class="fv-row" data-fv-file="${escHtml(hit.path)}">${iconSvg('file')}<span class="fv-row-name">${mark(hit.name, words)}</span>${hit.folder ? `<span class="fv-row-folder">${mark(hit.folder, words)}</span>` : ''}</button>`;
  const crumbs = (path) => {
    const parts = path ? path.split('/') : [];
    return [`<button type="button" class="fv-crumb" data-fv-folder="">${escHtml(project || t('Project'))}</button>`,
      ...parts.map((part, i) => (i === parts.length - 1 ? `<span aria-current="page">${escHtml(part)}</span>` : `<button type="button" class="fv-crumb" data-fv-folder="${escHtml(parts.slice(0, i + 1).join('/'))}">${escHtml(part)}</button>`))].join('<span class="fv-slash">/</span>');
  };

  async function list(path) {
    const mine = ++ticket;
    resultLines = { from: 0, to: 0 };
    try {
      const data = await api(url('list', { path }));
      if (mine !== ticket) return;
      folder = data.path;
      project = data.project;
      sub.textContent = project;
      const recent = !path ? [...new Set(named().map((spec) => parseFileSpec(spec).path))].slice(0, ROOT_NAMED) : [];
      body.classList.remove('is-results');
      const prefix = data.path ? `${data.path}/` : '';
      body.innerHTML = `${recent.length ? `<h3 class="fv-group">${t('Named in this room')}</h3>${recent.map((p) => fileRow({ path: p, name: nameOf(p), folder: folderOf(p) })).join('')}<h3 class="fv-group">${t('All files')}</h3>` : ''}
        ${data.path ? `<nav class="fv-crumbs" aria-label="${t('Folder')}">${crumbs(data.path)}</nav>` : ''}
        ${data.folders.map((f) => `<button type="button" class="fv-row is-folder" data-fv-folder="${escHtml(prefix + f.name)}">${iconSvg('folder')}<span class="fv-row-name">${escHtml(f.name)}</span></button>`).join('')}
        ${data.files.map((f) => (f.closed ? `<div class="fv-row is-closed" title="${t('Keys and .env files stay closed')}">${iconSvg('lock')}<span class="fv-row-name">${escHtml(f.name)}</span></div>` : fileRow({ path: prefix + f.name, name: f.name }))).join('')}
        ${data.folders.length + data.files.length ? '' : `<p class="fv-empty">${t('This folder is empty.')}</p>`}${data.more ? `<p class="fv-empty">${tn(data.more, 'And {n} more file. Type a name to find one.', 'And {n} more files. Type a name to find one.', { n: num(data.more) })}</p>` : ''}`;
      body.scrollTop = 0;
    } catch (err) { if (mine === ticket) problem(err.message); }
  }

  let typing = 0;
  async function search(text) {
    const mine = ++ticket, { path: words, from, to } = parseFileSpec(text);
    try {
      const data = await api(url('search', { q: words }));
      if (mine !== ticket) return;
      results(data.files, { words: words.toLowerCase().split(/\s+/), lines: { from, to }, empty: t('No file has that name.') });
      const more = data.total - data.files.length;
      if (more > 0) body.insertAdjacentHTML('beforeend', `<p class="fv-empty">${tn(more, '{n} more file. Type more of the name.', '{n} more files. Type more of the name.', { n: num(more) })}</p>`);
    } catch (err) { if (mine === ticket) problem(err.message); }
  }
  let resultLines = { from: 0, to: 0 };
  function results(files, { words = [], lines = { from: 0, to: 0 }, head = '', empty = '' }) {
    resultLines = lines;
    body.classList.add('is-results');
    body.innerHTML = `${head ? `<h3 class="fv-group">${escHtml(head)}</h3>` : ''}${files.map((f) => fileRow(f, words)).join('')}${files.length ? '' : `<p class="fv-empty">${escHtml(empty)}</p>`}`;
    body.scrollTop = 0;
  }

  /* --- One file --- */

  function open(spec, { more = {}, inPlace = false } = {}) {
    if (!isOwner()) return;
    const { path, from, to } = typeof spec === 'string' ? parseFileSpec(spec) : spec;
    if (!inPlace) where = { ...scope(), ...more };
    fromList = inPlace && view === 'browse';
    reveal();
    return load(path, { from, to });
  }

  async function load(path, { from = 0, to = 0 } = {}) {
    keepDraft();
    const mine = ++ticket;
    if (view !== 'file') { pane.clear(); body.replaceChildren(); }
    view = 'file';
    root.dataset.view = 'file';
    q('[data-fv="browse"]').hidden = false;
    note.hidden = true;
    if (!file) { title.textContent = nameOf(path); sub.textContent = ''; bar.replaceChildren(); foot.hidden = true; }
    try {
      const data = await api(url('read', { path, line: from || '' }));
      if (mine !== ticket) return;
      if (data.folder) return browse(data.path);
      if (data.path !== file?.path) { original = null; findForm.hidden = true; }
      file = data;
      project = data.project;
      editing = null;
      mode = nicer() && !from ? 'nice' : 'source';
      draw();
      const draft = file.editable ? stored(draftKey()) : null;
      if (draft) return edit(draft);
      if (from) { pane.goTo(from); pane.pickFrom(from, to || from); }
      if (!root.contains(document.activeElement) || !document.activeElement.offsetWidth) title.focus({ preventScroll: true });
    } catch (err) {
      if (mine !== ticket) return;
      const guesses = err.status === 404 ? err.data?.files || [] : [];
      if (err.data?.sure) return load(guesses[0].path, { from, to });
      if (guesses.length) {
        await browse('', { focus: false });
        return results(guesses, { lines: { from, to }, head: t('“{path}” could be', { path }) });
      }
      file = null;
      title.textContent = nameOf(path);
      sub.textContent = folderOf(path);
      problem(err.message, sameComputer() ? path : '');
    }
  }

  function problem(text, path = '') {
    pane.clear();
    body.className = 'fv-body is-message';
    foot.hidden = true;
    if (view === 'file') bar.replaceChildren();
    body.innerHTML = `<p>${escHtml(text)}</p>${path ? `<button type="button" class="btn-secondary btn-sm" data-fv-editor="${escHtml(path)}">${t('Open in your editor')}</button>` : ''}`;
  }

  const tool = (id, pressed = null) => `<button type="button" class="ghost-icon-btn${pressed ? ' active-toggle' : ''}" data-fv="${id}" title="${TOOLS[id][1]}" aria-label="${TOOLS[id][1]}"${pressed === null ? '' : ` aria-pressed="${pressed}"`}>${iconSvg(TOOLS[id][0])}</button>`;

  function drawBar() {
    if (editing) {
      bar.innerHTML = `<span class="fv-meta">${t('Editing')}</span><button type="button" class="btn-secondary btn-xs" data-fv="cancel">${t('Cancel')}</button><button type="button" class="btn-primary btn-xs" data-fv="save" title="${t('Save (Ctrl+S)')}">${t('Save')}</button>`;
      return;
    }
    const { kind, part, size } = file, nice = nicer(), inSource = kind === 'text' && mode === 'source';
    const total = part || kind !== 'text' || !file.text ? 0 : pane.lineCount() || splitRows(file.text).length;
    const lines = part ? t('{lines} of {total}', { lines: linesLabel(part.first, part.last), total: num(part.lines) }) : total ? tn(total, '{n} line', '{n} lines', { n: num(total) }) : '';
    const meta = [kind === 'text' && languageOfFile(file.name) ? languageLabel(languageOfFile(file.name)) : '', lines, kind === 'binary' ? '' : fileSize(size)].filter(Boolean).join(' · ');
    bar.innerHTML = `<span class="fv-meta">${escHtml(meta)}${file.redacted ? `<span class="fv-hidden" title="${t('Text that looks like a key is hidden')}">${iconSvg('lock')}${t('Keys hidden')}</span>` : ''}</span>
      ${nice ? `<span class="fv-switch" role="group" aria-label="${t('View')}"><button type="button" data-fv="nice" aria-pressed="${mode === 'nice'}">${NICER[nice]}</button><button type="button" data-fv="source" aria-pressed="${mode === 'source'}">${t('Source')}</button></span>` : ''}
      ${inSource && file.text ? tool('find') + tool('wrap', isWrapped()) : ''}${file.editable ? tool('edit') : ''}${sameComputer() ? tool('editor') : ''}`;
  }

  function drawFoot() {
    if (view !== 'file' || !file || editing) { foot.hidden = true; return; }
    const lines = mode === 'source' && file.kind === 'text' ? pane.picked() : null;
    foot.hidden = false;
    foot.classList.toggle('has-lines', Boolean(lines));
    const html = lines
      ? `<strong>${linesLabel(lines.from, lines.to)}</strong><button type="button" class="ghost-icon-btn" data-fv="copy" title="${t('Copy')}" aria-label="${t('Copy these lines')}">${iconSvg('copy')}</button><button type="button" class="btn-primary btn-sm" data-fv="ask">${lines.to > lines.from ? t('Ask about these lines') : t('Ask about this line')}</button>`
      : `<span>${mode === 'source' && file.kind === 'text' && file.text ? (isTouch() ? t('Tap lines to pick them') : t('Click a line number to pick lines')) : ''}</span><button type="button" class="btn-secondary btn-sm" data-fv="ask">${t('Ask about this file')}</button>`;
    if (foot.dataset.html !== html) { foot.dataset.html = html; foot.innerHTML = html; }
  }

  function draw({ changed = null } = {}) {
    const outside = /^(?:[A-Za-z]:|\/)/.test(file.path);
    title.textContent = file.name;
    title.title = file.path;
    sub.innerHTML = outside ? escHtml(folderOf(file.path)) : crumbs(file.path).replace(/<span class="fv-slash">\/<\/span><span aria-current[^>]*>[^<]*<\/span>$/, '');
    pane.clear();
    body.replaceChildren();
    body.className = `fv-body is-${file.kind}${file.kind === 'text' ? ` is-${mode}` : ''}${isWrapped() ? ' is-wrapped' : ''}`;
    body.setAttribute('aria-label', file.name);
    body.tabIndex = 0;
    if (file.kind === 'image') drawPicture();
    else if (file.kind === 'pdf') drawPdf();
    else if (file.kind === 'binary') body.innerHTML = `<div class="fv-plain">${iconSvg('file')}<strong>${escHtml(file.label)}, ${fileSize(file.size)}</strong><span>${t('This kind of file cannot be shown here.')}</span></div>`;
    else if (!file.text) body.innerHTML = `<p class="fv-empty">${t('This file is empty.')}</p>`;
    else if (mode === 'nice') ({ Read: drawMarkdown, Table: drawTable, Picture: drawPicture })[nicer()]();
    else {
      if (file.part?.first > 1) body.append(make('div', 'fv-part', `<button type="button" class="btn-secondary btn-xs" data-fv="earlier">${t('Show earlier lines')}</button>`));
      pane.show({ lines: splitRows(file.text), first: file.part?.first || 1, lang: languageOfFile(file.name), changed: changed || undefined });
      if (file.part && file.part.last < file.part.lines) body.append(make('div', 'fv-part', `<button type="button" class="btn-secondary btn-xs" data-fv="later">${t('Show later lines')}</button>`));
      syncAsked();
    }
    body.scrollTop = 0;
    drawBar();
    drawFoot();
  }

  function drawPicture() {
    const img = make('img', 'fv-picture');
    img.alt = file.name;
    img.addEventListener('load', () => {
      if (!img.isConnected || !img.naturalWidth) return;
      if (!isSvg()) bar.querySelector('.fv-meta')?.prepend(`${img.naturalWidth} × ${img.naturalHeight} · `);
      if (img.naturalWidth > body.clientWidth) { img.classList.add('can-grow'); img.title = t('Click for full size'); }
    });
    img.addEventListener('error', () => { if (img.isConnected) img.replaceWith(make('p', 'fv-empty', t('This picture could not be read.'))); });
    img.addEventListener('click', () => img.classList.contains('can-grow') && img.classList.toggle('is-full'));
    img.src = rawUrl();
    body.append(img);
  }

  function drawPdf() {
    // Phones show only the first page inside another page, or nothing at all.
    if (navigator.pdfViewerEnabled && !isTouch()) {
      const frame = make('iframe', 'fv-pdf');
      frame.title = file.name;
      frame.src = `${rawUrl()}#navpanes=0&view=FitH`;
      body.append(frame);
    } else body.innerHTML = `<div class="fv-plain">${iconSvg('file')}<strong>PDF</strong><span>${fileSize(file.size)}</span><a class="btn-secondary btn-sm" href="${escHtml(rawUrl())}" target="_blank" rel="noopener">${t('Open the PDF')}</a></div>`;
  }

  function drawMarkdown() {
    const page = make('div', 'fv-page msg-body', renderMarkdown(plainMarkdown(file.text), []));
    for (const chip of page.querySelectorAll('.md-file')) {
      const { path, from, to } = parseFileSpec(chip.dataset.openFile), at = besideFile(file.path, path);
      // In a text both readings are common: seen from this file, or from the top of the project. The first one that is there wins.
      chip.dataset.openFile = fileRef({ file: chip.closest('code, .code-block-head') ? path : at || path, line: from, endLine: to });
      chip.dataset.orElse = fileRef({ file: path, line: from, endLine: to });
      chip.title = t('Open {file}', { file: chip.dataset.openFile });
      if (chip.classList.contains('is-picture') && at && /\.(?:png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(at)) {
        const img = make('img', 'fv-inline-picture');
        img.alt = chip.textContent;
        img.loading = 'lazy';
        img.src = url('raw', { path: at });
        img.addEventListener('error', () => img.replaceWith(chip));
        chip.replaceWith(img);
      }
    }
    body.append(page);
  }

  function drawTable() {
    const separator = guessSeparator(file.text, file.name);
    const [head = [], ...rows] = parseTable(file.text, separator);
    const width = Math.min(200, Math.max(head.length, ...rows.slice(0, 1000).map((r) => r.length)));
    const order = rows.map((row, i) => ({ row, no: i + 1 }));
    const isNumber = Array.from({ length: width }, (_, c) => { const cells = rows.slice(0, 50).map((r) => r[c]).filter(Boolean); return cells.length > 0 && cells.every((v) => /^[-+]?[\d\s.,'€$£%]+$/.test(v)); });
    let shown = 0, sorted = null;
    const table = make('table', 'fv-table', `<thead><tr><th class="fv-row-no"></th>${Array.from({ length: width }, (_, c) => `<th scope="col"${isNumber[c] ? ' class="is-number"' : ''}><button type="button" data-fv-sort="${c}">${escHtml(head[c] ?? '')}</button></th>`).join('')}</tr></thead><tbody></tbody>`);
    const end = make('div', 'fv-part');
    const more = () => {
      table.tBodies[0].insertAdjacentHTML('beforeend', order.slice(shown, shown + TABLE_STEP).map(({ row, no }) =>
        `<tr><td class="fv-row-no">${no}</td>${Array.from({ length: width }, (_, c) => { const v = (row[c] ?? '').slice(0, 500); return `<td${isNumber[c] ? ' class="is-number"' : v.length > 40 ? ` title="${escHtml(v)}"` : ''}>${escHtml(v)}</td>`; }).join('')}</tr>`).join(''));
      shown = Math.min(order.length, shown + TABLE_STEP);
      if (shown < order.length) return;
      watch.disconnect();
      end.innerHTML = file.part ? `<span class="fv-empty">${tn(rows.length, 'The first {n} row. The others are in Source.', 'The first {n} rows. The others are in Source.', { n: num(rows.length) })}</span>` : '';
    };
    const watch = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) more(); }, { root: body, rootMargin: '600px' });
    table.addEventListener('click', (e) => {
      const button = e.target.closest('[data-fv-sort]');
      if (!button) return;
      const c = Number(button.dataset.fvSort), down = sorted?.c === c && !sorted.down;
      sorted = { c, down };
      order.sort((a, b) => compareCells(a.row[c], b.row[c]) * (down && a.row[c] && b.row[c] ? -1 : 1) || a.no - b.no);
      for (const th of table.tHead.rows[0].cells) th.removeAttribute('aria-sort');
      button.parentElement.setAttribute('aria-sort', down ? 'descending' : 'ascending');
      table.tBodies[0].replaceChildren();
      shown = 0;
      more();
      watch.disconnect();
      watch.observe(end);
    });
    body.append(table, end);
    more();
    watch.observe(end);
  }

  /** Looks again after an AI has worked. What it changed gets a mark beside the line. */
  async function refresh() {
    if (!isOpen || view !== 'file' || !file || document.hidden) return;
    const mine = ticket, { path, version, part } = file;
    const data = await api(url('read', { path, known: version, line: part ? pane.topLine() : '' })).catch((err) => ({ gone: err.status === 404 }));
    if (mine !== ticket || !file || file.version !== version) return;
    if (data.gone) return say(t('This file was deleted or moved.'));
    if (data.unchanged || !data.version || data.version === version) return;
    if (editing) return say(t('This file was just changed by somebody else. When you save, you see both.'));
    original ??= file;
    const before = original, top = body.scrollTop, picks = pane.picked();
    file = data;
    const compare = before.kind === 'text' && data.kind === 'text' && !before.part && !data.part;
    draw({ changed: compare ? changedLines(splitRows(before.text), splitRows(data.text)) : null });
    body.scrollTop = top;
    if (picks && !picks.byText) pane.pickFrom(picks.from, picks.to);
  }

  const say = (text, buttons = '') => { note.innerHTML = `<span>${escHtml(text)}</span>${buttons}`; note.hidden = false; };

  function syncAsked() {
    if (!isOpen || view !== 'file' || file?.kind !== 'text') return;
    const state = room();
    pane.setAsked(askedAbout(state.messages, file.path, state.me).map(({ message, from, to }) => ({
      from, to, rings: calledAgents(message, state).map((c) => {
        const name = escHtml(c.name), cls = `call-ring is-${c.status} ${agentHueClass(c.id)}`;
        const text = c.status === 'answered' ? t('{name} answered', { name }) : c.status === 'working' ? t('{name} is working', { name }) : t('{name} has not answered yet', { name });
        const label = c.seq ? `${text}. ${t('Show the answer')}` : text;
        return c.seq ? `<button type="button" class="${cls}" data-jump-seq="${Number(c.seq)}" data-jump-ch="${escHtml(message.channel)}" title="${label}" aria-label="${label}"></button>` : `<span class="${cls}" role="img" title="${label}" aria-label="${label}"></span>`;
      }).join(''),
    })));
  }

  /* --- Find in the file --- */

  const found = findForm.querySelector('.fv-found');
  let foundIn = ''; // how many there are, as shown
  const showFound = (n) => { found.textContent = t('{n} of {total}', { n: num(n), total: foundIn }); };
  function openFind() {
    if (view !== 'file' || file?.kind !== 'text' || editing || !file.text) return;
    if (mode !== 'source') { mode = 'source'; draw(); }
    findForm.hidden = false;
    const picks = document.getSelection()?.toString() || '';
    if (picks && !picks.includes('\n') && picks.length < 100) findInput.value = picks;
    findInput.focus();
    findInput.select();
    if (findInput.value) find();
  }
  function closeFind() {
    findForm.hidden = true;
    farFinds = null;
    pane.find('');
    body.focus({ preventScroll: true });
  }
  async function find() {
    const text = findInput.value;
    farFinds = null;
    if (!text || /^:\d*$/.test(text)) { pane.find(''); found.textContent = ''; return; }
    const n = pane.find(text);
    if (!file.part) {
      foundIn = `${num(n)}${n === MAX_FINDS ? '+' : ''}`;
      if (n) showFound(pane.stepFind(1, pane.topLine())); else found.textContent = t('Not found');
      return;
    }
    // Only a part of a long file is here, so the server looks through the rest.
    const { path } = file;
    found.textContent = t('Looking…');
    const data = await api(url('find', { path, q: text })).catch(() => null);
    if (file?.path !== path || findInput.value !== text) return;
    farFinds = data?.lines || [];
    farAt = -1;
    const near = farFinds.findIndex((line) => line >= pane.topLine());
    foundIn = farFinds.length ? tn(data.total, '{n} line', '{n} lines', { n: num(data.total) }) : '';
    found.textContent = foundIn || t('Not found');
    if (farFinds.length) stepFind(1, Math.max(0, near));
  }
  async function stepFind(step, to = null) {
    const line = /^:(\d+)$/.exec(findInput.value);
    if (line) { farFinds = null; return showLine(Number(line[1])); }
    if (!farFinds) { const n = pane.stepFind(step); if (n) showFound(n); return; }
    if (!farFinds.length) return;
    farAt = to ?? (farAt + step + farFinds.length) % farFinds.length;
    const target = farFinds[farAt];
    showFound(farAt + 1);
    const keep = [farFinds, farAt, findInput.value];
    await showLine(target);
    if (findInput.value !== keep[2]) return;
    [farFinds, farAt] = keep;
    pane.find(keep[2]);
    pane.stepFind(1, target);
  }
  /** Goes to a line, also when it is in a part of the file that is not here yet. */
  async function showLine(line, { pick = true } = {}) {
    if (file.part && !pane.shows(line)) {
      const mine = ++ticket, data = await api(url('read', { path: file.path, line })).catch(() => null);
      if (mine !== ticket || !data?.text) return;
      file = data;
      draw();
    }
    const at = Math.min(line, file.part?.lines || pane.lineCount());
    pane.goTo(at);
    if (pick && !farFinds) pane.pickFrom(at, at);
  }

  /* --- Changing a file --- */

  function edit(draft = null) {
    if (!file?.editable) return;
    const line = mode === 'source' && !draft ? pane.picked()?.from || pane.topLine() : 1, top = mode === 'source' ? body.scrollTop : 0;
    editing = draft ? { version: draft.version, base: draft.base } : { version: file.version, base: file.text };
    findForm.hidden = note.hidden = true;
    pane.clear();
    body.className = 'fv-body is-editing';
    body.tabIndex = -1;
    const box = make('textarea', 'fv-editor');
    box.spellcheck = false;
    box.wrap = isWrapped() ? 'soft' : 'off';
    box.setAttribute('aria-label', t('Text of {file}', { file: file.name }));
    box.value = draft ? draft.text : file.text;
    body.replaceChildren(box);
    drawBar();
    drawFoot();
    const rows = box.value.split('\n'), at = rows.slice(0, line - 1).reduce((n, row) => n + row.length + 1, 0);
    box.focus({ preventScroll: true });
    box.setSelectionRange(at, at);
    box.scrollTop = top;
    if (draft) say(t('This is your text from before. It is not saved yet.'));
  }
  const typed = () => body.querySelector('.fv-editor')?.value;
  const isDirty = () => editing && typed() !== undefined && typed() !== editing.base.replace(/\r\n?/g, '\n');
  // Closing the panel or the page never loses what was typed. It is back when the file is opened again.
  function keepDraft() {
    if (!editing || editing.theirs || !file) return; // two versions on screen: kept already
    store(draftKey(), isDirty() ? JSON.stringify({ text: typed(), version: editing.version, base: editing.base }) : null);
  }
  window.addEventListener('pagehide', keepDraft);

  function stopEditing() {
    store(draftKey(), null);
    editing = null;
    note.hidden = true;
    draw();
    body.focus({ preventScroll: true });
    return refresh();
  }

  async function save() {
    const text = typed();
    if (!editing || text === undefined) return;
    if (!isDirty()) return stopEditing();
    const button = bar.querySelector('[data-fv="save"]'), mine = ticket;
    if (button) button.disabled = true;
    try {
      const { status, data } = await api('/api/files/save', { method: 'POST', allowConflict: true, body: JSON.stringify({ ...where, path: file.path, text, version: editing.version }) });
      if (mine !== ticket) return;
      if (status === 409) return await showConflict(text);
      const top = body.querySelector('.fv-editor')?.scrollTop || 0;
      store(draftKey(), null);
      editing = null;
      note.hidden = true;
      const fresh = await api(url('read', { path: file.path }));
      if (mine !== ticket) return;
      file = fresh;
      draw();
      body.scrollTop = top;
      showToast(t('Saved {file}', { file: file.name }), 'success', 2200);
      onSaved();
    } catch (err) { say(err.message); } finally { if (button?.isConnected) button.disabled = false; }
  }

  /** Somebody else changed the file meanwhile. Shows what saving would do to their version; nothing is written before you say so. */
  async function showConflict(text) {
    const theirs = await api(url('read', { path: file.path }));
    if (!theirs.editable) return say(t('This file was changed since you opened it, and can no longer be edited here.'));
    editing.mine = text;
    editing.theirs = theirs;
    store(draftKey(), JSON.stringify({ text, version: editing.version, base: editing.base }));
    say(t('{file} was changed since you opened it. Nothing was saved. This is what your text would change in it now.', { file: file.name }),
      `<span class="fv-choices"><button type="button" class="btn-secondary btn-xs" data-fv="back">${t('Back to my text')}</button><button type="button" class="btn-secondary btn-xs" data-fv="theirs">${t('Take the new version')}</button><button type="button" class="btn-primary btn-xs" data-fv="mine">${t('Save my text')}</button></span>`);
    body.className = 'fv-body is-conflict';
    body.innerHTML = renderUnifiedDiffLines(patchText(file.path, splitRows(theirs.text), splitRows(text)) || ' ', 2000);
    bar.innerHTML = `<span class="fv-meta">${t('Two versions')}</span>`;
  }

  /* --- What the buttons do --- */

  const actions = {
    close: () => close(),
    browse: () => browse(file && !/^(?:[A-Za-z]:|\/)/.test(file.path) ? folderOf(file.path) : folder),
    nice: () => { mode = 'nice'; closeFindQuietly(); draw(); },
    source: () => { mode = 'source'; draw(); },
    find: () => (findForm.hidden ? openFind() : closeFind()),
    'find-up': () => stepFind(-1), 'find-close': closeFind,
    wrap: () => {
      const line = pane.topLine();
      wrap = isWrapped() ? '0' : '1';
      try { localStorage.setItem('ahub_file_wrap', wrap); } catch { /* private window */ }
      body.classList.toggle('is-wrapped', wrap === '1');
      drawBar();
      pane.goTo(line, { where: 'start' });
    },
    edit: () => edit(), cancel: () => stopEditing(), save,
    editor: () => { const line = mode === 'source' ? pane.picked()?.from || 0 : 0; openEditor(`${file.abs}${line ? `:${line}` : ''}`); },
    earlier: async () => { const line = file.part.first; await showLine(Math.max(1, line - 2500), { pick: false }); pane.goTo(line - 1, { where: 'end' }); },
    later: async () => { const line = file.part.last; await showLine(line + 900, { pick: false }); pane.goTo(line + 1, { where: 'start' }); },
    copy: () => { const { from, to } = pane.picked(); copyToClipboard(pane.text(from, to), to > from ? t('Copied lines {from}–{to}', { from: num(from), to: num(to) }) : t('Copied line {n}', { n: num(from) })); },
    ask: () => {
      const lines = mode === 'source' && file.kind === 'text' ? pane.picked() : null;
      const what = { file: file.path, ...(lines ? { line: lines.from, endLine: lines.to, code: pane.text(lines.from, lines.to), lang: languageOfFile(file.name) } : {}) };
      foot.classList.add('is-calling');
      setTimeout(() => foot.classList.remove('is-calling'), 1100);
      ask(what, { cover: isSmall() });
      if (isSmall()) close({ keepFocus: true });
      else if (lines) pane.pick(0);
    },
    back: () => { const { mine, version, base } = editing; edit({ text: mine, version, base }); note.hidden = true; },
    theirs: () => { file = editing.theirs; stopEditing(); },
    mine: async () => { const { mine, theirs } = editing; file = theirs; edit({ text: mine, version: theirs.version, base: theirs.text }); note.hidden = true; await save(); },
  };
  const closeFindQuietly = () => { findForm.hidden = true; farFinds = null; };

  root.addEventListener('click', async (e) => {
    const hit = (sel) => e.target.closest(sel);
    let el;
    if ((el = hit('[data-fv]'))) return actions[el.dataset.fv]?.(el);
    if ((el = hit('[data-fv-file]'))) return open({ path: el.dataset.fvFile, ...resultLines }, { inPlace: true });
    if ((el = hit('[data-fv-folder]'))) return browse(el.dataset.fvFolder);
    if ((el = hit('[data-fv-editor]'))) return openEditor(el.dataset.fvEditor);
    if ((el = hit('[data-jump-seq]'))) { if (isSmall()) close({ keepFocus: true }); return jump(Number(el.dataset.jumpSeq), el.dataset.jumpCh); }
    if ((el = hit('[data-copy-code]'))) return copyToClipboard(el.closest('.code-block-wrap')?.querySelector('pre code')?.textContent || '', t('Code block copied'));
    if ((el = hit('[data-open-file]'))) {
      const { openFile, orElse } = el.dataset;
      if (orElse && orElse !== openFile && !(await api(url('read', { path: parseFileSpec(openFile).path })).catch(() => null))) return open(orElse, { inPlace: true });
      return open(openFile, { inPlace: true });
    }
    for (const [sel, run] of Object.entries(replyHandlers())) if ((el = hit(sel))) return run(el);
  });
  root.addEventListener('input', (e) => {
    if (e.target === findInput) { clearTimeout(typing); typing = setTimeout(find, 120); }
    else if (e.target.closest('.fv-search')) {
      clearTimeout(typing);
      const text = e.target.value.trim();
      typing = setTimeout(() => (text ? search(text) : list(folder)), 110);
    }
  });
  findForm.addEventListener('submit', (e) => { e.preventDefault(); stepFind(1); });
  root.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (mod && !e.shiftKey && !e.altKey && key === 'f' && view === 'file' && file?.kind === 'text' && !editing) { e.preventDefault(); e.stopPropagation(); return openFind(); }
    if (mod && !e.altKey && key === 's' && editing) { e.preventDefault(); e.stopPropagation(); return void (editing.theirs ? null : save()); }
    if (e.target === findInput && e.key === 'Enter' && e.shiftKey) { e.preventDefault(); return void stepFind(-1); }
    if (e.key === 'Tab' && !mod && !e.shiftKey && !e.altKey && e.target.matches('.fv-editor')) {
      e.preventDefault();
      const indent = /^\t/m.test(e.target.value) ? '\t' : / {4}/.test((/^ +/m.exec(e.target.value) || [''])[0]) ? '    ' : '  ';
      return void document.execCommand('insertText', false, indent); // keeps Undo working
    }
    if (view !== 'browse' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter')) return;
    const rows = [...body.querySelectorAll('button.fv-row')], input = bar.querySelector('input'), at = rows.indexOf(document.activeElement);
    if (e.key === 'Enter') { if (e.target === input && rows[0] && input.value.trim()) { e.preventDefault(); rows[0].click(); } return; }
    if (e.target !== input && at < 0) return;
    e.preventDefault();
    const next = at + (e.key === 'ArrowDown' ? 1 : -1);
    if (next < 0) input.focus(); else rows[Math.min(rows.length - 1, next)]?.focus();
  });
  // Escape steps back one thing at a time. It leaves the message box and open menus alone.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen || document.querySelector('dialog[open]')) return;
    const at = document.activeElement;
    if (at && at !== document.body && !root.contains(at) && !(isSmall() && panel.contains(at))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!findForm.hidden) return closeFind();
    if (editing) { if (editing.theirs) return actions.back(); return isDirty() ? close() : stopEditing(); }
    if (view === 'browse' && bar.querySelector('input')?.value) { bar.querySelector('input').value = ''; return void list(folder); }
    if (pane.picked()) { document.getSelection()?.removeAllRanges(); return pane.pick(0); }
    close();
  }, true);
  window.addEventListener('focus', refresh);

  return {
    open, close, refresh, syncAsked,
    /** The button and the shortcut: shows the files, or closes them. */
    toggle: () => {
      if (!isOwner()) return;
      if (isOpen) return close();
      where = scope();
      return browse('');
    },
    isOpen: () => isOpen,
  };
}
