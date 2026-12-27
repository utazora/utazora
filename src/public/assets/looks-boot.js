// Puts the saved theme on the page before anything is drawn, so no wrong one flashes up.
// A plain script, because a module would run after the first paint. looks.js writes what is read here.
(() => {
  const root = document.documentElement;
  const NAME = /^--[a-z0-9-]{2,32}$/, COLOR = /^(?:#[0-9a-f]{6}|rgba\([\d., ]{7,32}\)|invert\(\.92\)|none)$/;
  const CALM = /\(prefers-reduced-motion:\s*(reduce|no-preference)\)/g;
  const sized = new WeakSet(), queries = new Map();
  let set = [], calm = false;

  const inRules = (rules, visit) => { for (const rule of rules) { visit(rule); if (rule.cssRules) inRules(rule.cssRules, visit); } };
  const inSheets = (visit) => { for (const sheet of document.styleSheets) { try { inRules(sheet.cssRules, visit); } catch { /* not one of ours */ } } };

  /** Every size in the style sheet follows --text-scale. Boxes keep theirs, so the layout stays as it is. */
  function followScale(rule) {
    if (!rule.style || sized.has(rule) || /\.dg\b/.test(rule.selectorText || '')) return;
    sized.add(rule);
    // Phones zoom into a field with letters below 16px, so those never get smaller.
    const scale = (px) => (Number(px) === 16 ? 'max(16px, calc(16px * var(--text-scale)))' : `calc(${px}px * var(--text-scale))`);
    const font = rule.style.getPropertyValue('font'), size = rule.style.getPropertyValue('font-size');
    if (/^[\d.]+px$/.test(size)) rule.style.setProperty('font-size', scale(parseFloat(size)), rule.style.getPropertyPriority('font-size'));
    else if (/[\d.]+px/.test(font)) rule.style.setProperty('font', font.replace(/([\d.]+)px/g, (_, px) => scale(px)));
  }

  /** The switch in Settings does what the setting of the system does, wherever the style sheet asks for it. */
  function followCalm(rule) {
    if (!rule.media || !rule.media.mediaText.includes('prefers-reduced-motion') && !queries.has(rule)) return;
    if (!queries.has(rule)) queries.set(rule, rule.media.mediaText);
    const asked = queries.get(rule);
    rule.media.mediaText = calm ? asked.replace(CALM, (_, want) => (want === 'reduce' ? '(min-width: 0px)' : '(max-width: 0px)')) : asked;
  }

  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function scrollIntoView(how) {
    return scroll.call(this, calm && how?.behavior === 'smooth' ? { ...how, behavior: 'auto' } : how);
  };

  function paint(look) {
    const side = look.follow ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : look.now;
    const theme = look[side] || { id: side === 'light' ? 'day' : 'night', scheme: side };
    root.dataset.theme = theme.scheme === 'light' ? 'light' : 'dark';
    root.dataset.look = theme.id;
    for (const name of set) root.style.removeProperty(name);
    set = Object.keys(theme.vars || {}).filter((name) => NAME.test(name) && COLOR.test(theme.vars[name]));
    for (const name of set) root.style.setProperty(name, theme.vars[name]);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme.bar || (side === 'light' ? '#fbf8f0' : '#0d0c10'));

    const scale = Number(look.scale) || 1;
    if (scale !== 1) inSheets(followScale);
    root.style.setProperty('--text-scale', String(scale));
    if (Boolean(look.calm) !== calm) { calm = Boolean(look.calm); inSheets(followCalm); }
    root.dataset.space = look.space === 'compact' ? 'compact' : 'roomy';
    if (/^[\p{L}\p{N} ._-]{1,60}$/u.test(look.mono || '')) root.style.setProperty('--font-mono', `"${look.mono}", ui-monospace, Consolas, Menlo, monospace`);
    else root.style.removeProperty('--font-mono');
    return side;
  }

  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem('ahub_paint_v1'));
    // Before there were more than two themes, only this was kept.
    if (!saved) { const old = localStorage.getItem('ahub_theme'); saved = old === 'light' || old === 'dark' ? { now: old } : null; }
  } catch { /* private mode, or not ours */ }
  globalThis.ahubPaint = paint;
  try { paint(saved || { follow: true }); } catch { paint({ follow: true }); }
})();
