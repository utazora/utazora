// Appearance: which theme the room wears, how its text is set, and themes of your own. Kept per device.
import { escHtml } from './escape.js';
import { iconSvg } from './icons.js';
import { t, tn } from './i18n.js';
import { AI_COLORS, THEMES, THEME_COLORS, completeTheme, fixTheme, readTheme, schemeOf, themeFromVars, themeProblems, themeText, themeVars } from './themes.js';

const STORE = 'ahub_looks_v1', PAINT = 'ahub_paint_v1', MAX_OWN = 12;
export const TEXT_SIZES = [['small', t('Small'), 0.92], ['normal', t('Normal'), 1], ['large', t('Large'), 1.12], ['larger', t('Larger'), 1.25]];
const SPACES = [['roomy', t('Roomy')], ['compact', t('Compact')]];
const CODE_FONTS = [
  'JetBrains Mono', 'Cascadia Code', 'Cascadia Mono', 'Fira Code', 'Fira Mono', 'Consolas', 'SF Mono', 'Menlo', 'Monaco', 'Geist Mono', 'Berkeley Mono', 'Commit Mono',
  'IBM Plex Mono', 'Source Code Pro', 'Hack', 'Iosevka', 'Iosevka Term', 'Maple Mono', 'Monaspace Neon', 'Monaspace Argon', 'MonoLisa', 'Operator Mono', 'Dank Mono',
  'PragmataPro', 'Comic Mono', 'Victor Mono', 'Recursive Mono', 'Roboto Mono', 'Ubuntu Mono', 'Ubuntu Sans Mono', 'DejaVu Sans Mono', 'Liberation Mono', 'Noto Sans Mono',
  'Inconsolata', 'Input Mono', 'Anonymous Pro', 'Space Mono', 'Red Hat Mono', 'Azeret Mono', 'Lilex', 'Martian Mono', 'Courier Prime', 'Courier New',
];

const media = (query) => globalThis.matchMedia?.(query);
const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };

/** What is kept, with everything unknown or broken put back to normal. Your own themes are kept as text and read again as strictly as pasted ones. */
export function loadLooks(storage) {
  const read = (key) => { try { return storage.getItem(key); } catch { return null; } };
  const raw = parse(read(STORE)) || {}, old = read('ahub_theme'), known = old === 'light' || old === 'dark';
  const own = (Array.isArray(raw.own) ? raw.own : []).slice(0, MAX_OWN).flatMap((t) => {
    const { theme } = readTheme(t?.text);
    return theme && /^own-\d+$/.test(t.id) ? [{ id: t.id, scheme: schemeOf(theme.colors.background), ...theme }] : [];
  });
  const all = [...THEMES, ...own], pick = (scheme, id) => (all.some((t) => t.id === id && t.scheme === scheme) ? id : scheme === 'light' ? 'day' : 'night');
  return {
    follow: raw.follow ?? !known, now: (raw.now || old) === 'light' ? 'light' : 'dark', dark: pick('dark', raw.dark), light: pick('light', raw.light), own,
    size: TEXT_SIZES.some(([id]) => id === raw.size) ? raw.size : 'normal', space: raw.space === 'compact' ? 'compact' : 'roomy',
    mono: CODE_FONTS.includes(raw.mono) ? raw.mono : '', calm: raw.calm === true,
  };
}

const paintOf = (theme) => (theme.colors ? { id: 'own', scheme: theme.scheme, bar: theme.colors.background, vars: themeVars(theme) } : { id: theme.id, scheme: theme.scheme, bar: theme.bar });
/** Everything looks-boot.js needs to draw the page, so it does not have to work anything out. */
export function paintRecord(prefs) {
  const find = (id) => paintOf([...THEMES, ...prefs.own].find((t) => t.id === id));
  return { follow: prefs.follow, now: prefs.now, dark: find(prefs.dark), light: find(prefs.light), scale: TEXT_SIZES.find(([id]) => id === prefs.size)[2], space: prefs.space, mono: prefs.mono, calm: prefs.calm };
}

let ruler = null;
function isInstalled(font) {
  ruler ||= document.createElement('canvas').getContext('2d');
  const width = (family) => { ruler.font = `40px ${family}`; return ruler.measureText('mmmiiiWW01 lI').width; };
  return ['serif', 'sans-serif'].some((base) => width(`"${font}", ${base}`) !== width(base));
}

const setVars = (node, vars) => { for (const [name, value] of Object.entries(vars)) node.style.setProperty(name, value); };
const segments = (kind, options, now) => `<div class="segmented-toggle" role="group" aria-label="${kind === 'size' ? t('Text size') : t('Spacing')}">${options.map(([id, label]) => `<button type="button" class="segmented-btn${id === now ? ' active' : ''}" data-look-set="${kind}" data-value="${id}" aria-pressed="${id === now}">${label}</button>`).join('')}</div>`;

/** A small room, drawn with the same variables as the big one. */
const miniRoom = (rooms) => `<span class="mini-room">
  <span class="mini-rail"><span class="mini-name"><img src="/favicon.svg" alt="" /><span class="mini-word"></span></span>${rooms.map((room, i) => `<span class="mini-link${i ? '' : ' is-on'}"><i>#</i>${escHtml(room)}</span>`).join('')}<span class="mini-sky"></span></span>
  <span class="mini-main">
    <span class="mini-top">#${escHtml(rooms[0])}</span>
    <span class="mini-feed">
      <span class="mini-msg hue-system"><span class="mini-badge">${iconSvg('person')}</span><span><b>${t('You')}</b><span>${t('Who can fix the button?')}</span></span></span>
      <span class="mini-msg hue-0"><span class="mini-badge">${iconSvg('ai-claude')}</span><span><b>Claude <em>@claude</em></b><span>${t('I can. It was one line:')}</span>
        <span class="mini-code"><i class="hl-k">const</i> wait = <i class="hl-n">0</i>; <i class="hl-c">// was 4000</i></span></span></span>
      <span class="mini-msg hue-2"><span class="mini-badge">${iconSvg('ai-codex')}</span><span><b>Codex <em>@codex</em></b><span>${t('Tested. {result}', { result: `<i class="mini-good">${t('{n} passed', { n: 12 })}</i>` })}</span></span></span>
    </span>
    <span class="mini-write"><span class="mini-field">${t('Message or @mention')}</span><span class="mini-send">${t('Send')}</span></span>
  </span>
</span>`;

export function createLooks({ storage = globalThis.localStorage, rooms = () => [], toast = () => {}, copy = async () => {}, confirmFirst = () => true, openSettings = () => {}, onPaint = () => {} } = {}) {
  let prefs = loadLooks(storage), trying = null, draft = null, pane = null;
  const all = () => [...THEMES, ...prefs.own];
  const find = (id) => all().find((t) => t.id === id);
  const systemSide = () => (media('(prefers-color-scheme: light)')?.matches ? 'light' : 'dark');
  const side = () => (prefs.follow ? systemSide() : prefs.now);
  const current = () => find(prefs[side()]);

  function paint() {
    const record = paintRecord(prefs);
    if (trying) Object.assign(record, { follow: false, now: trying.scheme, [trying.scheme]: paintOf(trying) });
    globalThis.ahubPaint?.(record);
    onPaint(trying || current());
  }
  function save(patch) {
    prefs = { ...prefs, ...patch };
    trying = null;
    const kept = { ...prefs, own: prefs.own.map((t) => ({ id: t.id, text: themeText(t) })) };
    try {
      storage.setItem(STORE, JSON.stringify(kept));
      storage.setItem(PAINT, JSON.stringify(paintRecord(prefs)));
      storage.setItem('ahub_theme', current().scheme); // for an older version of the app
    } catch { toast(t('This browser does not keep settings, so the theme is back to normal next time.'), 'info'); }
    paint();
  }
  /** Shows a theme without keeping it; nothing puts the kept one back. */
  function tryOn(theme) {
    if ((trying?.id ?? null) === (theme?.id ?? null) && trying?.colors === theme?.colors) return;
    trying = theme;
    paint();
  }
  const choose = (id) => { const { scheme } = find(id); save({ [scheme]: id, ...(prefs.follow ? {} : { now: scheme }) }); };

  // ---------------- The page in Settings ----------------

  const roomNames = () => { const names = rooms().filter(Boolean).slice(0, 3); return names.length ? names : ['general', 'ideas', 'launch']; };
  const isOn = (theme) => (prefs.follow ? prefs[theme.scheme] === theme.id : current().id === theme.id);

  function tilesHtml() {
    const names = roomNames();
    return `${all().map((look) => `<button type="button" class="look-tile" data-look-id="${look.id}" aria-pressed="${isOn(look)}" tabindex="${current().id === look.id ? 0 : -1}">
        <span class="mini" data-theme="${look.scheme}" data-look="${look.colors ? 'own' : look.id}" aria-hidden="true">${miniRoom(names)}</span>
        <span class="look-name"><span class="look-sun" aria-hidden="true"></span>${escHtml(look.name)}${prefs.follow && isOn(look) ? `<small>${look.scheme === 'light' ? t('By day') : t('By night')}</small>` : ''}</span>
      </button>`).join('')}
      <button type="button" class="look-tile look-new" data-look-new="1"${prefs.own.length >= MAX_OWN ? ' disabled' : ''}><span class="look-new-box">${iconSvg('plus')}</span><span class="look-name">${t('Make your own')}</span></button>`;
  }
  function footHtml() {
    const { name, colors } = current();
    return `<strong>${escHtml(name)}</strong><button type="button" class="btn-secondary btn-xs" data-look-copy="1">${t('Copy as Text')}</button>${colors
      ? `<button type="button" class="btn-secondary btn-xs" data-look-edit="1">${t('Edit')}</button><button type="button" class="btn-ghost-danger btn-xs" data-look-delete="1">${t('Delete')}</button>` : ''}`;
  }
  function drawTiles() {
    if (!pane || draft) return;
    const grid = pane.querySelector('.look-grid'), held = document.activeElement?.closest?.('[data-look-id]')?.dataset.lookId;
    grid.innerHTML = tilesHtml();
    for (const t of prefs.own) setVars(grid.querySelector(`[data-look-id="${t.id}"] .mini`), themeVars(t));
    if (held) grid.querySelector(`[data-look-id="${held}"]`)?.focus({ preventScroll: true });
    pane.querySelector('.look-foot').innerHTML = footHtml();
    pane.querySelector('[data-look-follow]').checked = prefs.follow;
  }
  function drawReading() {
    const asked = Boolean(media('(prefers-reduced-motion: reduce)')?.matches), fonts = CODE_FONTS.filter(isInstalled);
    pane.querySelector('.look-reading').innerHTML = `<h3>${t('Reading')}</h3>
      <div class="settings-row-item"><strong>${t('Text size')}</strong>${segments('size', TEXT_SIZES, prefs.size)}</div>
      <div class="settings-row-item"><div class="look-font"><strong>${t('Code font')}</strong><code class="look-sample">if (a !== b) { return 0O1lI; }</code></div>
        <select class="field-select compact" data-look-font aria-label="${t('Code font')}"><option value="">${t('Standard')}</option>${fonts.map((f) => `<option${f === prefs.mono ? ' selected' : ''}>${escHtml(f)}</option>`).join('')}</select></div>
      <div class="settings-row-item"><strong>${t('Spacing')}</strong>${segments('space', SPACES, prefs.space)}</div>
      <div class="settings-row-item"><div><strong>${t('Less movement')}</strong>${asked ? `<p class="mono-meta">${t('On, because your system asks for it.')}</p>` : ''}</div>
        <label class="settings-switch"><input type="checkbox" data-look-calm${prefs.calm || asked ? ' checked' : ''}${asked ? ' disabled' : ''} aria-label="${t('Less movement')}" /><span>${prefs.calm || asked ? t('On') : t('Off')}</span></label></div>`;
  }

  // ---------------- Your own theme ----------------

  const editorHtml = () => `<form class="look-editor" autocomplete="off">
      <div class="look-try"><span class="mini" aria-hidden="true">${miniRoom(roomNames())}</span><div class="look-verdict" role="status"></div></div>
      <div class="look-colors">
        <label class="field-label"><span>${t('Name')}</span><input class="field-input" name="name" type="text" maxlength="40" /></label>
        <div class="look-swatches">${THEME_COLORS.map(([key, label]) => `<label><input type="color" data-look-color="${key}" /><span>${label}</span></label>`).join('')}</div>
        <div class="look-ais" role="group" aria-label="${t('Colours of the AIs')}">${AI_COLORS.map((name, i) => `<label title="${name}"><input type="color" data-look-color="ai${i}" aria-label="${name}" /></label>`).join('')}<span>${t('AIs')}</span></div>
      </div>
      <label class="field-label look-text"><span>${t('As text. Paste a theme here, or a theme file from VS Code.')}</span><textarea class="field-textarea" name="text" rows="6" spellcheck="false" autocapitalize="off"></textarea></label>
      <div class="look-editor-foot"><button type="button" class="btn-secondary btn-sm" data-look-cancel="1">${t('Cancel')}</button><button type="submit" class="btn-primary btn-sm">${t('Save Theme')}</button></div>
    </form>`;

  /** Shows the draft everywhere. The field you are typing in is left alone. */
  function showDraft({ keepText = false, keepName = false } = {}) {
    const form = pane.querySelector('.look-editor'), { theme } = draft, mini = form.querySelector('.mini');
    draft.error = '';
    if (!keepText) form.elements.text.value = themeText(theme);
    if (!keepName) form.elements.name.value = theme.name;
    for (const input of form.querySelectorAll('[data-look-color]')) { const key = input.dataset.lookColor; input.value = key.startsWith('ai') ? theme.ai[key[2]] : theme.colors[key]; }
    mini.dataset.theme = schemeOf(theme.colors.background);
    mini.dataset.look = 'own';
    setVars(mini, themeVars(theme));
    // A theme nobody can read stays in the small room, so the window to fix it in is never lost.
    if (showVerdict()) tryOn({ id: 'draft', scheme: schemeOf(theme.colors.background), ...theme });
  }
  function showVerdict() {
    const box = pane.querySelector('.look-verdict'), problems = draft.error ? [] : themeProblems(draft.theme);
    const lost = problems.some((p) => (p.key === 'text' || p.key === 'quiet') && p.ratio < 3);
    draft.blocked = Boolean(draft.error || lost);
    pane.querySelector('.look-editor [type="submit"]').disabled = draft.blocked;
    for (const label of pane.querySelectorAll('.look-colors label:has([data-look-color])')) label.classList.toggle('is-hard', problems.some((p) => p.key === label.firstElementChild.dataset.lookColor));
    box.classList.toggle('is-bad', Boolean(draft.error || problems.length));
    box.innerHTML = draft.error ? `<p>${escHtml(draft.error)}</p>`
      : problems.length ? `<div><p>${lost ? t('This cannot be read, so it cannot be saved yet.') : tn(problems.length, 'One colour is hard to read.', '{n} colours are hard to read.')}</p><ul>${problems.slice(0, 4).map((p) => `<li>${t('{color} on {ground}: {ratio}, needs {least}', { color: p.label, ground: p.on, ratio: (Math.floor(p.ratio * 10) / 10).toFixed(1), least: p.least })}</li>`).join('')}${problems.length > 4 ? `<li>${t('and {n} more', { n: problems.length - 4 })}</li>` : ''}</ul></div><button type="button" class="btn-secondary btn-sm" data-look-fix="1">${t('Fix Contrast')}</button>`
        : `<p>${t('Everything can be read.')}</p>`;
    return !draft.blocked;
  }
  function startDraft(theme, id = null) {
    draft = { id, theme, error: '' };
    pane.classList.add('is-editing');
    pane.querySelector('.look-edit').innerHTML = editorHtml();
    showDraft();
    pane.querySelector('.look-editor [name="name"]').select();
  }
  function endDraft() {
    draft = null;
    pane.classList.remove('is-editing');
    pane.querySelector('.look-edit').innerHTML = '';
    tryOn(null);
    drawTiles();
    pane.querySelector('.look-tile[tabindex="0"]')?.focus({ preventScroll: true });
  }
  function saveDraft() {
    if (!draft || draft.blocked) return;
    const { theme } = draft, scheme = schemeOf(theme.colors.background);
    const id = draft.id || `own-${1 + Math.max(0, ...prefs.own.map((t) => Number(t.id.slice(4))))}`, made = { id, scheme, ...theme };
    const own = prefs.own.some((t) => t.id === id) ? prefs.own.map((t) => (t.id === id ? made : t)) : [...prefs.own, made];
    // A theme that turned from dark to light is no longer the one for the night.
    const other = scheme === 'light' ? { dark: prefs.dark === id ? 'night' : prefs.dark } : { light: prefs.light === id ? 'day' : prefs.light };
    save({ own, ...other, [scheme]: id, ...(prefs.follow ? {} : { now: scheme }) });
    endDraft();
    toast(t('{name} is saved on this device', { name: theme.name }), 'success');
  }
  /** Any theme as one of your own. A built-in one is read from a small room that wears it. */
  function asTheme(t) {
    if (t.colors) return completeTheme(t);
    const probe = document.createElement('span');
    Object.assign(probe.dataset, { theme: t.scheme, look: t.id });
    probe.hidden = true;
    document.body.append(probe);
    const css = getComputedStyle(probe), vars = new Proxy({}, { get: (_, name) => css.getPropertyValue(name).trim() });
    const theme = themeFromVars(t.name, vars);
    probe.remove();
    return theme;
  }

  function bind() {
    const on = (type, fn, options) => pane.addEventListener(type, fn, options);
    const tileOf = (e) => e.target.closest?.('.look-grid [data-look-id]');
    on('pointerover', (e) => { if (e.pointerType === 'mouse' && !draft) tryOn(tileOf(e) ? find(tileOf(e).dataset.lookId) : null); });
    on('pointerleave', () => { if (!draft) tryOn(null); });
    on('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key], tile = tileOf(e);
      if (!step || !tile) return;
      e.preventDefault();
      const next = all()[(all().findIndex((t) => t.id === tile.dataset.lookId) + step + all().length) % all().length];
      choose(next.id);
      tile.parentElement.querySelector(`[data-look-id="${next.id}"]`).focus();
      drawTiles();
      if (prefs.follow) tryOn(next);
    });
    on('focusout', (e) => { if (!draft && tileOf(e) && !e.relatedTarget?.closest?.('.look-grid')) tryOn(null); });
    on('click', async (e) => {
      const hit = (sel) => e.target.closest(sel), tile = tileOf(e), set = hit('[data-look-set]');
      if (tile) {
        choose(tile.dataset.lookId);
        drawTiles();
        pane.querySelector(`[data-look-id="${tile.dataset.lookId}"]`).classList.add('is-called');
      } else if (set) {
        save({ [set.dataset.lookSet]: set.dataset.value });
        for (const b of set.parentElement.children) { b.classList.toggle('active', b === set); b.setAttribute('aria-pressed', String(b === set)); }
      } else if (hit('[data-look-new]')) {
        const from = asTheme(current());
        startDraft({ ...from, name: t('My {name}', { name: from.name }).slice(0, 40) });
      } else if (hit('[data-look-edit]')) startDraft(asTheme(current()), current().id);
      else if (hit('[data-look-copy]')) copy(themeText(asTheme(current())), t('{name} copied as text', { name: current().name }));
      else if (hit('[data-look-delete]')) {
        if (!confirmFirst(hit('[data-look-delete]'))) return;
        const { id, scheme } = current();
        save({ own: prefs.own.filter((t) => t.id !== id), [scheme]: scheme === 'light' ? 'day' : 'night' });
        drawTiles();
      } else if (hit('[data-look-cancel]')) endDraft();
      else if (hit('[data-look-fix]')) { draft.theme = fixTheme(draft.theme); showDraft(); }
    });
    on('input', (e) => {
      const { target } = e, key = target.dataset?.lookColor;
      if (!draft) return;
      if (key) {
        const { theme } = draft;
        draft.theme = key.startsWith('ai') ? { ...theme, ai: theme.ai.map((c, i) => (i === Number(key[2]) ? target.value : c)) } : { ...theme, colors: { ...theme.colors, [key]: target.value } };
        showDraft();
      } else if (target.name === 'name') {
        draft.theme = completeTheme({ ...draft.theme, name: target.value });
        showDraft({ keepName: true });
      } else if (target.name === 'text') {
        const { theme, error } = readTheme(target.value);
        if (theme) { draft.theme = theme; showDraft({ keepText: true }); } else { draft.error = error; showVerdict(); }
      }
    });
    on('change', (e) => {
      const { target } = e;
      if (target.matches('[data-look-follow]')) { save({ follow: target.checked, now: side() }); drawTiles(); }
      else if (target.matches('[data-look-font]')) save({ mono: target.value });
      else if (target.matches('[data-look-calm]')) { save({ calm: target.checked }); target.nextElementSibling.textContent = target.checked ? t('On') : t('Off'); }
      // What was pasted from VS Code or by hand is shown in our own words once you leave the field.
      else if (target.name === 'text' && draft && !draft.error) target.value = themeText(draft.theme);
    });
    on('submit', (e) => { e.preventDefault(); saveDraft(); });
  }

  return {
    current, choose, tryOn,
    /** Draws the page into its place in Settings, or puts the kept theme back when you leave it. */
    showPane(node, open) {
      if (!node) return;
      node.classList.toggle('hidden', !open);
      if (!open) { this.closePane(); return; }
      if (!pane) {
        pane = node;
        pane.innerHTML = `<section class="settings-card look-themes">
            <div class="look-head"><h3>${t('Theme')}</h3><label class="look-follow"><input type="checkbox" data-look-follow /><span>${t('Follow the system')}</span></label></div>
            <div class="look-grid" role="group" aria-label="${t('Theme')}"></div><div class="look-foot"></div></section>
          <section class="settings-card look-edit"></section>
          <section class="settings-card look-reading"></section>`;
        bind();
      } else if (node.dataset.shown === '1') return;
      node.dataset.shown = '1';
      drawTiles();
      drawReading();
    },
    closePane() { if (!pane) return; if (draft) endDraft(); delete pane.dataset.shown; tryOn(null); },
    /** Dark and light keep the theme you last picked for each. */
    flip: () => save({ follow: false, now: side() === 'light' ? 'dark' : 'light' }),
    // app.js sorts by the name of the group, so that one stays as it is.
    paletteItems: () => [
      { group: 'Settings', icon: 'sliders', label: t('Appearance'), keywords: 'theme colors colours font text size spacing motion dark light', run: openSettings },
      ...all().map((look) => ({ group: 'Settings', icon: look.scheme === 'light' ? 'sun' : 'moon', label: t('Theme: {name}', { name: look.name }), meta: current().id === look.id ? t('In use') : '', keywords: `appearance colour color look ${look.scheme}`, searchOnly: true, preview: look, run: () => choose(look.id) })),
    ],
    start() {
      paint();
      const again = () => { if (!trying) paint(); drawTiles(); };
      media('(prefers-color-scheme: light)')?.addEventListener?.('change', again);
      globalThis.addEventListener?.('storage', (e) => { if (e.key === STORE) { prefs = loadLooks(storage); again(); } });
    },
  };
}

