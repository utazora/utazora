// Themes as data: the ones that come with the app, the text form of your own, and the contrast every one of them has to keep.
// The colours of the built-in themes are in app.css. Nothing here touches the page.
import { t } from './i18n.js';

export const THEMES = Object.freeze([
  { id: 'night', name: t('Ink Night'), scheme: 'dark', bar: '#0d0c10' },
  { id: 'day', name: t('Paper Day'), scheme: 'light', bar: '#fbf8f0' },
  { id: 'neon', name: t('Neon Rain'), scheme: 'dark', bar: '#05090d' },
  { id: 'indigo', name: t('Indigo Sea'), scheme: 'dark', bar: '#14264b' },
  { id: 'manga', name: t('Manga Page'), scheme: 'light', bar: '#ffffff' },
].map(Object.freeze));

// ---------------- Colour ----------------

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const toHex = (rgb) => `#${rgb.map((x) => Math.round(Math.min(255, Math.max(0, x))).toString(16).padStart(2, '0')).join('')}`;
/** '#rgb', '#rrggbb', '#rrggbbaa' or 'rgba(r, g, b, a)' as [r, g, b, alpha]. */
export function readColor(text) {
  const s = String(text).trim();
  if (s[0] !== '#') { const n = s.match(/[\d.]+/g).map(Number); return [n[0], n[1], n[2], n[3] ?? 1]; }
  const h = s.length === 4 ? [...s.slice(1)].map((c) => c + c).join('') : s.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1);
}
/** What you see when `top` lies on `under`. */
export function over(top, under) {
  const [a, b] = [readColor(top), readColor(under)];
  return toHex([0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])));
}
const mix = (a, b, part) => { const [x, y] = [readColor(a), readColor(b)]; return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * part)); };
const clear = (color, alpha) => `rgba(${readColor(color).slice(0, 3).map(Math.round).join(', ')}, ${alpha})`;
export function lightness(color) {
  const [r, g, b] = readColor(color).slice(0, 3).map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a, b) {
  const [hi, lo] = [lightness(a), lightness(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
export const schemeOf = (background) => (contrast(background, '#ffffff') >= contrast(background, '#000000') ? 'dark' : 'light');

// ---------------- Contrast ----------------

const SURFACES = ['--bg-canvas', '--bg-rail', '--bg-subtle', '--bg-surface', '--bg-surface-hover', '--bg-inset', '--bg-elevated'];
const TONES = ['green', 'blue', 'amber', 'red', 'iris'];
const HUES = ['0', '1', '2', '3', '4', '5', '6', '7', 'system'];

/** Every pair that has to be readable, as [text, [layers from the top down], least contrast]. */
export function contrastPairs() {
  const pairs = [];
  const on = (names, stacks, least = 4.5) => { for (const name of names) for (const stack of stacks) pairs.push([name, stack, least]); };
  const flat = SURFACES.map((s) => [s]);
  on(['--text-primary', '--text-secondary', '--text-muted', '--accent-text'], flat);
  on(['--accent-text'], ['--bg-canvas', '--bg-surface', '--bg-elevated'].map((s) => ['--accent-soft', s]));
  on(['--text-primary'], ['--bg-canvas', '--bg-surface'].map((s) => ['--accent-soft', s]));
  for (const tone of TONES) on([`--${tone}`], [...flat, ...['--bg-canvas', '--bg-rail', '--bg-subtle', '--bg-surface', '--bg-elevated'].map((s) => [`--${tone}-soft`, s])]);
  for (const hue of HUES) on([`--hue-${hue}`], [...flat, ...['--bg-canvas', '--bg-rail', '--bg-subtle', '--bg-surface'].map((s) => [`--hue-${hue}-bg`, s])]);
  const code = ['--hl-word', '--hl-string', '--hl-number', '--hl-name'];
  on([...code, '--hl-note'], [['--code-bg']]);
  // A changed line in a diff is tinted, on each of the surfaces that show one.
  on([...code, '--text-primary', '--text-secondary'], ['--code-bg', '--bg-canvas', '--bg-rail', '--bg-surface', '--bg-subtle'].flatMap((s) => [['--green-soft', s], ['--red-soft', s]]));
  on(['--accent-btn-fg'], [['--accent-btn'], ['--accent-btn-hover'], ['--red-btn-hover']]);
  // The focus ring, the sun and the edge of a field are shapes: 3 to 1 is enough.
  on(['--accent', '--border-control'], flat, 3);
  return pairs;
}

/** The pairs that fail, worst first. `vars` maps every variable to a plain colour. */
export function contrastProblems(vars, pairs = contrastPairs()) {
  const bad = [];
  for (const [name, stack, least] of pairs) {
    const ground = stack.reduceRight((under, layer) => (under ? over(vars[layer], under) : over(vars[layer], '#000000')), '');
    const ratio = contrast(over(vars[name], ground), ground);
    if (ratio < least) bad.push({ name, stack, least, ratio, ground });
  }
  return bad.sort((a, b) => a.ratio / a.least - b.ratio / b.least);
}

/** The colour nearest to `color` that reads on every ground, or null when the grounds are too far apart. */
function readable(color, grounds, least) {
  const passes = (c) => grounds.every((g) => contrast(c, g) >= least);
  if (passes(color)) return color;
  let best = null;
  for (const pole of ['#ffffff', '#000000']) {
    if (!passes(pole)) continue;
    let [lo, hi] = [0, 1];
    for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (passes(mix(color, pole, mid))) hi = mid; else lo = mid; }
    if (!best || hi < best.part) best = { part: hi, color: mix(color, pole, hi) };
  }
  return best?.color ?? null;
}

// ---------------- Your own themes ----------------

/** What a theme can hold: a word for the text form, a name for people, and what follows from the rest when it is left out. */
export const THEME_COLORS = Object.freeze([
  ['background', t('Background')], ['sidebar', t('Sidebar')], ['card', t('Cards')],
  ['text', t('Text')], ['quiet', t('Quiet text')], ['line', t('Lines')], ['sun', t('Sun')],
  ['good', t('Good')], ['warn', t('Waiting')], ['bad', t('Problem')], ['info', t('Info')], ['note', t('Notes')],
]);
const KEYS = THEME_COLORS.map(([key]) => key);
const AI_NAMES = ['Claude', 'Gemini', 'Codex', t('Amber'), 'Grok', t('Pink'), 'Cursor', t('Lime')];
export const AI_COLORS = Object.freeze(AI_NAMES);
const BASE = {
  dark: { sun: '#ff3b2f', good: '#38c793', warn: '#eab448', bad: '#ff8e89', info: '#5cb0ff', note: '#b8a0ff', ai: ['#f08a5a', '#7fb2ff', '#46c996', '#eab448', '#b8a0ff', '#e879a8', '#48bece', '#98c45a'] },
  light: { sun: '#d2301f', good: '#0c6646', warn: '#7c4d00', bad: '#b42823', info: '#11529e', note: '#5a38c4', ai: ['#a8450f', '#2b5fb8', '#0c6646', '#855300', '#5a38c4', '#a52e64', '#13707e', '#486f17'] },
};
const MAX_NAME = 40, MAX_TEXT = 60_000;
const cleanName = (name) => String(name ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, MAX_NAME);
const sixDigits = (hex) => toHex(readColor(hex).slice(0, 3));

/** Background and text are enough. The rest is worked out from them. */
export function completeTheme({ name, colors = {}, ai = [] }) {
  const { background, text } = colors, scheme = schemeOf(background), base = BASE[scheme], dark = scheme === 'dark';
  const made = {
    sidebar: mix(background, dark ? '#ffffff' : text, dark ? 0.02 : 0.045), card: mix(background, dark ? text : '#ffffff', dark ? 0.06 : 0.6),
    quiet: mix(text, background, 0.28), line: mix(background, text, dark ? 0.22 : 0.26),
    ...Object.fromEntries(['sun', 'good', 'warn', 'bad', 'info', 'note'].map((key) => [key, base[key]])),
  };
  return { name: cleanName(name) || t('My theme'), colors: Object.fromEntries(KEYS.map((key) => [key, sixDigits(colors[key] || made[key])])), ai: base.ai.map((c, i) => sixDigits(ai[i] || c)) };
}

/** The variables of app.css for one of your own themes. */
export function themeVars(theme) {
  const { colors: c, ai } = theme, scheme = schemeOf(c.background), dark = scheme === 'dark';
  const v = {
    '--bg-canvas': c.background, '--bg-rail': c.sidebar, '--bg-subtle': mix(c.background, c.sidebar, 0.5), '--bg-surface': c.card,
    '--bg-surface-hover': mix(c.card, c.text, 0.07), '--bg-inset': dark ? mix(c.background, '#000000', 0.4) : mix(c.sidebar, c.text, 0.04),
    '--bg-elevated': dark ? mix(c.card, c.text, 0.025) : c.card,
    '--border': clear(c.line, 0.55), '--border-strong': c.line,
    '--text-primary': c.text, '--text-secondary': c.quiet,
    '--accent': c.sun, '--accent-soft': clear(c.sun, 0.1), '--accent-border': clear(c.sun, 0.36),
    '--ink-logo': dark ? 'invert(.92)' : 'none',
  };
  const grounds = SURFACES.map((s) => v[s]);
  const words = { green: c.good, blue: c.info, amber: c.warn, red: c.bad, iris: c.note };
  for (const [tone, color] of Object.entries(words)) Object.assign(v, { [`--${tone}`]: color, [`--${tone}-soft`]: clear(color, 0.09), [`--${tone}-border`]: clear(color, 0.3) });
  [...ai, c.quiet].forEach((color, i) => {
    const hue = `--hue-${HUES[i]}`;
    Object.assign(v, { [hue]: color, [`${hue}-bg`]: clear(color, dark ? 0.1 : 0.05), [`${hue}-border`]: clear(color, 0.28) });
  });
  // These follow from the colours above, so they are made to fit and never reported.
  v['--text-muted'] = readable(mix(c.quiet, c.background, 0.16), grounds, 4.5) || c.quiet;
  v['--accent-text'] = readable(c.sun, [...grounds, ...grounds.map((g) => over(v['--accent-soft'], g))], 4.5) || c.text;
  v['--border-control'] = readable(c.line, grounds, 3) || c.text;
  v['--accent-btn-fg'] = '#fffaf2';
  for (const [name, color] of [['--accent-btn', mix(c.sun, '#000000', 0.12)], ['--accent-btn-hover', mix(c.sun, '#000000', 0.26)], ['--red-btn-hover', '#b42823']]) {
    let [part, made] = [0, color];
    while (contrast(made, '#fffaf2') < 4.5) made = mix(color, '#000000', part += 0.04);
    v[name] = made;
  }
  Object.assign(v, { '--hl-word': v['--iris'], '--hl-string': v['--green'], '--hl-number': v['--amber'], '--hl-name': v['--blue'], '--hl-note': v['--text-muted'], '--code-bg': dark ? v['--bg-inset'] : v['--bg-rail'] });
  return v;
}

const OWN_PAIRS = contrastPairs();
const TOLD = { '--text-primary': 'text', '--text-secondary': 'quiet', '--text-muted': 'quiet', '--accent': 'sun', '--accent-text': 'sun', '--border-control': 'line', '--green': 'good', '--amber': 'warn', '--red': 'bad', '--blue': 'info', '--iris': 'note', '--hl-word': 'note', '--hl-string': 'good', '--hl-number': 'warn', '--hl-name': 'info', '--hl-note': 'quiet', '--hue-system': 'quiet' };
const GROUND_NAMES = { '--bg-canvas': t('the background'), '--bg-rail': t('the sidebar'), '--bg-subtle': t('the background'), '--bg-surface': t('cards'), '--bg-surface-hover': t('the row under the mouse'), '--bg-inset': t('text fields'), '--bg-elevated': t('windows'), '--code-bg': t('code') };

/** One line for each of your colours that is hard to read: { key, label, on, ratio, least }. */
export function themeProblems(theme) {
  const seen = new Map();
  for (const { name, stack, ratio, least } of contrastProblems(themeVars(theme), OWN_PAIRS)) {
    const hue = /^--hue-(\d)$/.exec(name), key = hue ? `ai${hue[1]}` : TOLD[name];
    if (key && !seen.has(key)) seen.set(key, { key, label: hue ? AI_NAMES[hue[1]] : THEME_COLORS.find(([k]) => k === key)[1], on: GROUND_NAMES[stack.at(-1)], ratio, least });
  }
  return [...seen.values()];
}

/** The same theme with every colour moved just far enough to be read. */
export function fixTheme(theme) {
  let next = { ...theme, colors: { ...theme.colors }, ai: [...theme.ai] };
  for (let round = 0; round < 40; round++) {
    const vars = themeVars(next), bad = contrastProblems(vars, OWN_PAIRS).filter(({ name }) => TOLD[name] || /^--hue-\d$/.test(name));
    if (!bad.length) return next;
    const c = next.colors, pole = schemeOf(c.background) === 'dark' ? '#000000' : '#ffffff';
    const grounds = new Map();
    for (const { name, ground, least } of bad) { const g = grounds.get(name) || grounds.set(name, []).get(name); g.push([ground, least]); }
    let stuck = false;
    for (const [name, list] of grounds) {
      const hue = /^--hue-(\d)$/.exec(name), now = hue ? next.ai[hue[1]] : c[TOLD[name]];
      // A little more than asked: its own tint moves with it.
      const fixed = readable(now, [...SURFACES.map((s) => vars[s]), ...list.map(([ground]) => ground)], Math.max(...list.map(([, least]) => least)) + 0.12);
      if (!fixed) { stuck = true; continue; }
      if (hue) next.ai[hue[1]] = fixed; else c[TOLD[name]] = fixed;
    }
    // No colour can be read on a dark sidebar and a light page at once, so the surfaces move together.
    if (stuck || round > 8) {
      c.background = mix(c.background, pole, 0.1);
      for (const key of ['sidebar', 'card']) c[key] = mix(c[key], c.background, 0.25);
    }
  }
  return next;
}

// ---------------- The text form ----------------

export const themeText = ({ name, colors, ai }) => [`name: ${name}`, ...KEYS.map((key) => `${key}: ${colors[key]}`), `ai: ${ai.join(' ')}`].join('\n');

/** A theme file of VS Code: the same few colours, picked from its long list. */
function fromEditorTheme(text) {
  let file;
  // Those files may have comments and a comma after the last entry.
  try { file = JSON.parse(text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string || '').replace(/("(?:\\.|[^"\\])*")|,(?=\s*[}\]])/g, (_, string) => string || '')); } catch { return null; }
  const from = file?.colors && typeof file.colors === 'object' ? file.colors : {};
  const ok = (value) => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value);
  const background = ok(from['editor.background']) ? over(from['editor.background'], '#000000') : null;
  const pick = (...names) => { const hit = names.map((n) => from[n]).find((x) => ok(x) && readColor(x)[3] > 0.2); return hit && over(hit, background); };
  if (!background) return null;
  const colors = {
    background, text: pick('editor.foreground', 'foreground') || (schemeOf(background) === 'dark' ? '#f0f0f0' : '#1a1a1a'),
    sidebar: pick('sideBar.background', 'activityBar.background'), card: pick('editorWidget.background', 'dropdown.background', 'input.background'),
    quiet: pick('descriptionForeground', 'sideBar.foreground'), line: pick('panel.border', 'editorGroup.border', 'input.border'),
    good: pick('terminal.ansiGreen', 'gitDecoration.addedResourceForeground'), warn: pick('terminal.ansiYellow', 'editorWarning.foreground'), bad: pick('terminal.ansiRed', 'errorForeground'),
    info: pick('terminal.ansiBlue', 'textLink.foreground'), note: pick('terminal.ansiMagenta'),
  };
  return completeTheme({ name: file.name, colors });
}

/** Reads a pasted theme. It can hold a name and colours, nothing else: { theme } or { error }. */
export function readTheme(input) {
  const text = String(input ?? '').trim();
  if (!text) return { error: t('Paste a theme first.') };
  if (text.length > MAX_TEXT) return { error: t('That is too long for a theme.') };
  if (text[0] === '{') {
    const theme = fromEditorTheme(text);
    return theme ? { theme } : { error: t('This file has no editor colours in it.') };
  }
  const colors = {};
  let name = '', ai = [];
  const seen = new Set();
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(':'), key = line.slice(0, Math.max(at, 0)).trim().toLowerCase(), value = line.slice(at + 1).trim(), n = i + 1;
    if (at < 1) return { error: t('Line {n} should look like "text: #f4efe6".', { n }) };
    if (key !== 'name' && key !== 'ai' && !KEYS.includes(key)) return { error: t('Line {n}: "{key}" is not part of a theme.', { n, key: key.slice(0, 24) }) };
    if (seen.has(key)) return { error: t('Line {n}: "{key}" is there twice.', { n, key }) };
    seen.add(key);
    if (key === 'name') { name = cleanName(value); continue; }
    const list = key === 'ai' ? value.split(/[\s,]+/) : [value];
    const wrong = list.find((c) => !HEX.test(c));
    if (wrong !== undefined) return { error: t('Line {n}: "{value}" is not a colour like #1a2b3c.', { n, value: wrong.slice(0, 24) }) };
    if (key !== 'ai') colors[key] = value;
    else if (list.length > AI_NAMES.length) return { error: t('Line {n} has more than {most} colours.', { n, most: AI_NAMES.length }) };
    else ai = list;
  }
  if (!colors.background || !colors.text) return { error: t('A theme needs at least "{key}: #…".', { key: colors.background ? 'text' : 'background' }) };
  return { theme: completeTheme({ name, colors, ai }) };
}

/** One of the built-in themes as a theme of your own, from the variables the page shows it with. */
export function themeFromVars(name, vars) {
  const canvas = vars['--bg-canvas'], from = { sidebar: '--bg-rail', card: '--bg-surface', text: '--text-primary', quiet: '--text-secondary', line: '--border-strong', sun: '--accent', good: '--green', warn: '--amber', bad: '--red', info: '--blue', note: '--iris' };
  return completeTheme({ name, colors: { background: canvas, ...Object.fromEntries(Object.entries(from).map(([key, v]) => [key, over(vars[v], canvas)])) }, ai: AI_NAMES.map((_, i) => vars[`--hue-${i}`]) });
}
