// Themes, text size, own themes and own shortcuts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { comboFromEvent, createKeyRegistry, matchesKeyCombo } from '../src/public/assets/keys.js';
import { createLooks, loadLooks, paintRecord } from '../src/public/assets/looks.js';
import { createShortcuts, loadKeys, shownKeys, whyNot } from '../src/public/assets/shortcuts.js';
import { AI_COLORS, THEMES, THEME_COLORS, completeTheme, contrastProblems, fixTheme, readTheme, themeFromVars, themeProblems, themeText, themeVars } from '../src/public/assets/themes.js';
import { matchesPttKeyDown, matchesPttKeyUp } from '../src/public/assets/voice.js';

const asset = (name) => new URL(`../src/public/assets/${name}`, import.meta.url);
const css = fs.readFileSync(asset('app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const memory = (start = {}) => { const kept = new Map(Object.entries(start)); return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), kept }; };

/** The variables a page with these attributes gets, in the order of the style sheet. */
function varsOf({ scheme, id }) {
  const applies = new Set([':root', '[data-theme]', `[data-theme="${scheme}"]`, `[data-look="${id}"]`]), raw = {};
  for (const [, selectors, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(',').some((s) => applies.has(s.trim()))) continue;
    for (const [, name, value] of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) raw[name] = value.trim();
  }
  const get = (value) => { const ref = /^var\((--[\w-]+)\)$/.exec(value); return ref ? get(raw[ref[1]]) : value; };
  return Object.fromEntries(Object.entries(raw).map(([name, value]) => [name, get(value)]));
}

test('every theme can be read: text, marks, code, diffs, buttons, AI colours and the edges of fields', () => {
  for (const theme of THEMES) {
    const vars = varsOf(theme);
    assert.deepEqual(contrastProblems(vars).map((p) => `${p.name} on ${p.stack.join(' over ')} is ${p.ratio.toFixed(2)}, needs ${p.least}`), [], theme.name);
    assert.equal(theme.bar, vars['--bg-canvas'].toLowerCase(), `${theme.name}: the bar of the browser has the colour of the page`);
  }
  assert.equal(new Set(THEMES.map((t) => varsOf(t)['--bg-canvas'])).size, THEMES.length);
});

test('every picture the style sheet asks for is there', () => {
  for (const [, file] of css.matchAll(/url\("?([^")]+)"?\)/g)) if (!/^(data:|\/)/.test(file)) assert.ok(fs.existsSync(asset(file)), file);
});

test('every size of text can follow the text size', () => {
  // With var() in it, "font" can only be read back when no other font property follows in the same rule.
  for (const [, selector, block] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, after] = /(?:^|[;\s])font:[^;]*var\([^;]*;([\s\S]*)$/.exec(block) || [];
    assert.doesNotMatch(after || '', /font-[\w-]+:|line-height:/, `${selector.trim()}: write font-family, font-size and line-height instead of font`);
  }
});

// ---------------- The text form ----------------

test('a theme as text comes back the same', () => {
  for (const theme of THEMES) {
    const own = themeFromVars(theme.name, varsOf(theme));
    assert.deepEqual(readTheme(themeText(own)), { theme: own });
    assert.match(own.colors.background, /^#[0-9a-f]{6}$/);
    assert.deepEqual(themeProblems(own), [], `${theme.name} stays readable as one of your own`);
  }
});

test('a theme holds a name and colours, never anything else', () => {
  const good = 'background: #101418\ntext: #eee';
  assert.equal(readTheme(good).theme.colors.text, '#eeeeee');
  for (const bad of [
    '', 'hello', `${good}\nsun: red`, `${good}\nsun: url(https://x.example/a.png)`, `${good}\nsun: #fff; } body { display: none`, `${good}\nsun: var(--x)`, `${good}\n--bg-canvas: #ffffff`,
    `${good}\ntext: #ffffff`, `${good}\nai: ${'#ffffff '.repeat(9)}`, `${good}\nai: #ffffff javascript:1`, 'text: #ffffff', '{"colors":{}}', '{"colors":{"editor.background":"red"}}', `name: ${'x'.repeat(70_000)}`,
  ]) { const read = readTheme(bad); assert.ok(read.error && !read.theme, bad.slice(0, 60)); }
  const { theme } = readTheme(`name: <img src=x>\u0000${'y'.repeat(90)}\n${good}`);
  assert.equal(theme.name.length, 40);
  for (const value of Object.values(themeVars(theme))) assert.match(value, /^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\)|invert\(\.92\)|none)$/);
});

test('a theme file of VS Code can be pasted, with its comments', () => {
  const { theme } = readTheme('{\n // mine\n "name": "Deep // Sea",\n "colors": { "editor.background": "#0a1a2a", "editor.foreground": "#d0e0f0cc", "sideBar.background": "#081522", /* x */ "terminal.ansiGreen": "#50d090", },\n}');
  assert.deepEqual([theme.name, theme.colors.background, theme.colors.sidebar, theme.colors.good], ['Deep // Sea', '#0a1a2a', '#081522', '#50d090']);
  assert.equal(theme.colors.text, '#a8b8c8');
});

test('one click makes any theme readable', () => {
  let seed = 7;
  const byte = () => { seed = (seed * 48271) % 2147483647; return (seed % 256).toString(16).padStart(2, '0'); }, color = () => `#${byte()}${byte()}${byte()}`;
  for (let i = 0; i < 120; i++) {
    const theme = completeTheme({ name: 'Any', colors: Object.fromEntries(THEME_COLORS.map(([key]) => [key, color()])), ai: AI_COLORS.map(color) });
    assert.deepEqual(themeProblems(fixTheme(theme)), [], themeText(theme));
  }
  const fine = themeFromVars('Night', varsOf(THEMES[0]));
  assert.deepEqual(fixTheme(fine), fine, 'a readable theme is left alone');
  assert.deepEqual(themeProblems({ ...fine, colors: { ...fine.colors, text: '#333333' } }).map((p) => [p.key, p.label, p.least]), [['text', 'Text', 4.5]]);
});

// ---------------- Before the first paint ----------------

function boot(kept, { light = false } = {}) {
  const rule = (selectorText, style, more = {}) => ({ selectorText, style: { ...style, getPropertyValue: (n) => style[n] || '', getPropertyPriority: () => '', setProperty(n, v) { style[n] = v; } }, read: style, ...more });
  const props = {}, meta = {}, still = { media: { mediaText: '(prefers-reduced-motion: reduce)' }, cssRules: [] }, moving = { media: { mediaText: '(prefers-reduced-motion: no-preference)' }, cssRules: [] };
  const rules = [rule('.a', { 'font-size': '12px' }), rule('.b', { font: '600 14px/20px var(--font-sans)' }), rule('.field', { 'font-size': '16px' }), rule('.dg text', { 'font-size': '13px' }), still, moving];
  const root = { dataset: {}, style: { setProperty: (n, v) => { props[n] = v; }, removeProperty: (n) => { delete props[n]; } } };
  class Element { scrollIntoView(how) { this.how = how; } }
  const context = vm.createContext({
    Element, localStorage: memory(kept), matchMedia: () => ({ matches: light }),
    document: { documentElement: root, styleSheets: [{ get cssRules() { throw new Error('another site'); } }, { cssRules: rules }], querySelector: () => ({ setAttribute: (_, v) => { meta.color = v; } }) },
  });
  vm.runInContext(fs.readFileSync(asset('looks-boot.js'), 'utf8'), context);
  return { root, props, meta, rules, still, moving, paint: context.ahubPaint, Element };
}

test('the page starts in the theme that was kept, or the one of the system', () => {
  assert.deepEqual({ ...boot({}).root.dataset }, { theme: 'dark', look: 'night', space: 'roomy' });
  assert.equal(boot({}, { light: true }).root.dataset.look, 'day');
  assert.equal(boot({ ahub_theme: 'light' }).root.dataset.look, 'day', 'the setting of an older version is kept');
  assert.equal(boot({ ahub_paint_v1: '{broken' }).root.dataset.look, 'night');
  const paint = JSON.stringify(paintRecord(loadLooks(memory({ ahub_looks_v1: JSON.stringify({ follow: true, dark: 'neon', light: 'manga', space: 'compact' }) }))));
  const night = boot({ ahub_paint_v1: paint }), day = boot({ ahub_paint_v1: paint }, { light: true });
  assert.deepEqual([night.root.dataset.look, night.root.dataset.theme, night.root.dataset.space, night.meta.color], ['neon', 'dark', 'compact', '#05090d']);
  assert.deepEqual([day.root.dataset.look, day.root.dataset.theme, day.meta.color], ['manga', 'light', '#ffffff']);
});

test('a kept theme can only set variables to colours', () => {
  const vars = { '--bg-canvas': '#102030', '--accent-soft': 'rgba(1, 2, 3, 0.1)', '--text-primary': 'url(https://x.example)', '--red': 'red;}', background: '#ffffff' };
  const page = boot({ ahub_paint_v1: JSON.stringify({ now: 'dark', dark: { id: 'own', scheme: 'dark', vars }, mono: 'x"; } body { display: none' }) });
  assert.deepEqual(page.props, { '--bg-canvas': '#102030', '--accent-soft': 'rgba(1, 2, 3, 0.1)', '--text-scale': '1' });
  page.paint({ now: 'dark', dark: { id: 'night', scheme: 'dark' }, mono: 'JetBrains Mono' });
  assert.deepEqual(page.props, { '--text-scale': '1', '--font-mono': '"JetBrains Mono", ui-monospace, Consolas, Menlo, monospace' }, 'the colours of the last theme are gone');
});

test('text size reaches every rule once, and less movement can be switched on and off', () => {
  const page = boot({}), [a, b, field, diagram] = page.rules.map((r) => r.read);
  assert.equal(a['font-size'], '12px', 'the normal size changes nothing');
  page.paint({ now: 'dark', scale: 1.25, calm: true });
  page.paint({ now: 'dark', scale: 1.12, calm: true });
  assert.equal(a['font-size'], 'calc(12px * var(--text-scale))');
  assert.equal(b.font, '600 calc(14px * var(--text-scale))/calc(20px * var(--text-scale)) var(--font-sans)');
  assert.equal(field['font-size'], 'max(16px, calc(16px * var(--text-scale)))');
  assert.equal(diagram['font-size'], '13px', 'words in a diagram have to fit their boxes');
  assert.equal(page.props['--text-scale'], '1.12');
  assert.deepEqual([page.still.media.mediaText, page.moving.media.mediaText], ['(min-width: 0px)', '(max-width: 0px)']);
  const node = new page.Element();
  node.scrollIntoView({ behavior: 'smooth', block: 'center' });
  assert.equal(node.how.behavior, 'auto');
  page.paint({ now: 'dark' });
  assert.deepEqual([page.still.media.mediaText, page.moving.media.mediaText], ['(prefers-reduced-motion: reduce)', '(prefers-reduced-motion: no-preference)']);
  node.scrollIntoView({ behavior: 'smooth' });
  assert.equal(node.how.behavior, 'smooth');
});

test('choosing, trying and switching themes', (t) => {
  let system = 'dark', shown = null;
  globalThis.matchMedia = (query) => ({ matches: query.includes('light') && system === 'light' });
  globalThis.ahubPaint = (record) => { shown = record; };
  t.after(() => { delete globalThis.matchMedia; delete globalThis.ahubPaint; });
  const storage = memory(), looks = createLooks({ storage }), wears = () => shown[shown.follow ? system : shown.now].id;
  looks.start();
  assert.equal(wears(), 'night');
  looks.choose('manga');
  assert.equal(wears(), 'night', 'a theme for the day waits for the day while the system is followed');
  system = 'light';
  assert.equal(wears(), 'manga');
  looks.flip();
  assert.equal(wears(), 'night');
  looks.choose('indigo');
  looks.tryOn(THEMES.find((x) => x.id === 'neon'));
  assert.equal(wears(), 'neon');
  assert.equal(JSON.parse(storage.getItem('ahub_paint_v1')).dark.id, 'indigo', 'trying one on keeps nothing');
  looks.tryOn(null);
  assert.equal(wears(), 'indigo');
  looks.flip();
  assert.equal(wears(), 'manga');
  assert.deepEqual(looks.paletteItems().filter((x) => x.preview).map((x) => x.preview.id), THEMES.map((x) => x.id));
});

test('what is kept is read as strictly as what is pasted', () => {
  const own = [{ id: 'own-1', text: 'name: Mine\nbackground: #101418\ntext: #eeeeee' }, { id: 'own-2', text: 'background: url(x)' }, { id: 'x', text: 'background: #101418\ntext: #eeeeee' }, null];
  const kept = loadLooks(memory({ ahub_looks_v1: JSON.stringify({ follow: false, now: 'dark', dark: 'own-1', light: 'own-1', own, size: 'huge', mono: 'Evil"', calm: 'yes' }) }));
  assert.deepEqual([kept.own.map((x) => x.id), kept.dark, kept.light, kept.size, kept.mono, kept.calm], [['own-1'], 'own-1', 'day', 'normal', '', false]);
  assert.equal(paintRecord(kept).dark.vars['--bg-canvas'], '#101418');
  assert.equal(loadLooks({ getItem() { throw new Error('no storage'); } }).dark, 'night');
});

// ---------------- Shortcuts ----------------

const press = (key, code, held = '', more = {}) => ({ key, code, ctrlKey: held.includes('c'), altKey: held.includes('a'), shiftKey: held.includes('s'), metaKey: held.includes('m'), target: { tagName: 'BODY' }, preventDefault() {}, ...more });

test('keys are read by what is printed on them', () => {
  for (const [event, isMac, combo] of [
    [press('K', 'KeyK', 'cs'), false, 'mod+shift+k'], [press('k', 'KeyK', 'm'), true, 'mod+k'], [press('k', 'KeyK', 'c'), true, 'ctrl+k'], [press('µ', 'KeyM', 'a'), true, 'alt+m'],
    [press('!', 'Digit1', 'cs'), false, 'mod+shift+1'], [press('?', 'Slash', 's'), false, '?'], [press('/', 'Digit7', 's'), false, '/'], [press('л', 'KeyK', 'c'), false, 'mod+k'], [press(' ', 'Space', 'ma'), true, 'mod+alt+space'],
    [press('Control', 'ControlLeft', 'c'), false, ''], [press('Dead', 'BracketLeft'), false, ''],
  ]) {
    assert.equal(comboFromEvent(event, isMac), combo);
    if (combo) assert.ok(matchesKeyCombo(event, combo, isMac), `${combo} runs on the keys it was made with`);
  }
  assert.equal(matchesKeyCombo(press('µ', 'KeyM', 'ca', { getModifierState: () => true }), 'mod+alt+m', false), false, 'AltGr writes');
  assert.equal(matchesKeyCombo(press('K', 'KeyK', 'cs'), 'mod+k', false), false);
});

function room({ isMac = false, storage = memory() } = {}) {
  const ran = [], bind = (id, combo) => ({ id, combo, label: id, allowInInput: true, run: () => ran.push(id) });
  const registry = createKeyRegistry([bind('palette', 'mod+k'), bind('terminal', ['mod+j', 'ctrl+`']), bind('split', 'mod+\\'), bind('search', '/')], { isMac });
  const keys = createShortcuts({ registry, storage, isMac });
  keys.start();
  return { keys, storage, runs: (...event) => { ran.length = 0; registry.handleKeydown(press(...event)); return ran.join(); }, of: (id) => registry.listBindings().find((b) => b.id === id).combos };
}

test('a shortcut takes new keys, and everything that names it shows them', () => {
  const { keys, storage, runs, of } = room();
  assert.equal(shownKeys('mod+k'), 'Ctrl+K');
  keys.assign('palette', ['mod+shift+p']);
  assert.deepEqual([shownKeys('mod+k'), runs('k', 'KeyK', 'c'), runs('P', 'KeyP', 'cs')], ['Ctrl+Shift+P', '', 'palette']);
  assert.deepEqual(keys.holders('mod+j', 'split').map((b) => b.id), ['terminal']);
  keys.assign('split', ['mod+j']);
  assert.deepEqual([of('terminal'), runs('j', 'KeyJ', 'c'), runs('`', 'Backquote', 'c'), shownKeys('mod+j')], [['ctrl+`'], 'split', 'terminal', 'Ctrl+`'], 'the other one keeps its second keys');
  keys.assign('search', ['mod+k']);
  assert.equal(runs('k', 'KeyK', 'c'), 'search', 'keys that were given up are free');
  const again = room({ storage });
  assert.deepEqual([again.of('split'), again.of('palette')], [['mod+j'], ['mod+shift+p']], 'kept on this device');
  again.keys.reset('palette');
  assert.deepEqual([again.of('palette'), again.of('search')], [['mod+k'], ['/']], 'taking its keys back gives the other one its own');
  again.keys.assign('palette', []);
  assert.deepEqual([shownKeys('mod+k'), again.runs('k', 'KeyK', 'c')], ['', '']);
  again.keys.resetAll();
  assert.deepEqual([again.of('palette'), again.of('terminal'), again.of('split'), storage.getItem('ahub_keys_v1')], [['mod+k'], ['mod+j', 'ctrl+`'], ['mod+\\'], '{}']);
});

test('a single letter never runs anything while you write', () => {
  const { keys, runs } = room();
  keys.assign('palette', ['g']);
  assert.equal(runs('g', 'KeyG'), 'palette');
  assert.equal(runs('g', 'KeyG', '', { target: { tagName: 'TEXTAREA' } }), '');
  assert.equal(room({ isMac: true }).runs('k', 'KeyK', 'm'), 'palette');
});

test('keys that never arrive, or that writing needs, are refused with the reason', () => {
  for (const [combo, isMac, reason] of [
    ['mod+t', false, /^Ctrl\+T opens a new tab in your browser/], ['mod+w', true, /^⌘W closes the tab/], ['mod+shift+n', false, /private window/], ['ctrl+tab', true, /switches tabs/], ['f11', false, /browser/],
    ['mod+c', false, /copies/], ['mod+shift+z', true, /redoes/], ['mod+enter', false, /edited message/], ['mod+r', false, /loads the page again/], ['f5', false, /loads the page again/],
    ['alt+f4', false, /your computer/], ['mod+q', true, /your computer/], ['mod+space', true, /Spotlight/], ['meta+k', false, /Windows key/], ['enter', false, /write/], ['shift+arrowup', false, /write/],
  ]) assert.match(whyNot(combo, { isMac }), reason, combo);
  for (const [combo, isMac] of [['mod+shift+k', false], ['alt+f2', false], ['g', false], ['?', false], ['ctrl+k', true], ['mod+alt+t', false], ['f2', false]]) assert.equal(whyNot(combo, { isMac }), '', combo);
  assert.equal(whyNot('mod+t', { isMac: false, desktop: true }), '', 'the desktop app has no tabs');
});

test('kept keys that make no sense are dropped', () => {
  assert.deepEqual(loadKeys(memory({ ahub_keys_v1: JSON.stringify({ a: ['mod+k'], b: 'mod+k', c: [7], d: ['x'.repeat(99)], e: [], f: [''] }) })), { a: ['mod+k'], e: [] });
  for (const broken of ['{', 'null', '[]', '"x"']) assert.deepEqual(loadKeys(memory({ ahub_keys_v1: broken })), {});
});

test('the key to talk can be one of your own', () => {
  const down = press('d', 'KeyD', 'a');
  assert.equal(matchesPttKeyDown(down, 'alt+d', { isTypingInput: true }), true);
  assert.equal(matchesPttKeyDown({ ...down, repeat: true }, 'alt+d'), false);
  assert.equal(matchesPttKeyDown(press('v', 'KeyV', 'a'), 'alt+d'), false);
  assert.equal(matchesPttKeyDown(press('g', 'KeyG'), 'g', { isTypingInput: true }), false);
  assert.equal(matchesPttKeyUp(press('Alt', 'AltLeft'), 'alt+d'), true);
  assert.equal(matchesPttKeyUp(press('d', 'KeyD'), 'alt+d'), true);
  assert.equal(matchesPttKeyUp(press('x', 'KeyX'), 'alt+d'), false);
});
