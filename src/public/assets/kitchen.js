// "Restaurant + Chef + Native Kitchen" UX (#900):
// 1) Inline Composer Kitchen Bar — tweak model/effort/speed/context/mode right above the message box.
// 2) Agent Kitchen Inspector Drawer — inspect any managed or external native-app session in #rightPanel.
import { contextReading } from './context-usage.js';
import { highlightDiff } from './highlight.js';
import { t, tn } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml, previewText } from './markdown.js';
import { mentionPattern, mentionText } from './mentions.js';
import { agentBadges, agentHueClass, APPROVAL_LABELS, avatar, formatDur, formatRelativeTime, formatTime, plural, presence, PROVIDER_NAMES, statusBadge, statusText } from './views.js';
import { isActiveClaim } from './ux.js';

const EFFORT_SHORT = { '': t('Default effort'), minimal: t('Minimal'), low: t('Low'), medium: t('Medium'), high: t('High'), xhigh: t('Extra high'), ultra: t('Ultra'), max: t('Max') };
const SPEED_SHORT = { standard: t('Standard'), fast: t('Fast'), ultrafast: t('Ultrafast') };
const CONTEXT_SHORT = { default: t('Standard ctx'), '1m': t('1M context') };

const arr = (v) => (Array.isArray(v) ? v : []);
/** Attribute for a control the hub refuses to a teammate; app.css hides it from them. */
const OWNER_ONLY = { 'data-owner-only': '1' };
const fmtUsd = (v) => (Number(v || 0) >= 0.0001 ? `$${Number(v).toFixed(Number(v) < 0.01 ? 4 : 2)}` : '');
const fmtTokens = (n) => {
  const v = Number(n || 0);
  return !(v > 0) ? '' : v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}k` : String(Math.round(v));
};
const fmtDuration = (startIso, endIso) => {
  const [s, e] = [Date.parse(startIso || ''), Date.parse(endIso || '')];
  return Number.isNaN(s) || Number.isNaN(e) || e < s ? '' : formatDur(e - s);
};

function attrsStr(attrs) {
  let out = '';
  for (const [k, v] of Object.entries(attrs)) {
    if (v === true) out += ` ${k}`;
    else if (v !== undefined && v !== null && v !== false) out += ` ${k}="${escHtml(String(v))}"`;
  }
  return out;
}

const renderSelect = (attrs, options, selected) =>
  `<select${attrsStr(attrs)}>${options.map(([v, label]) => `<option value="${escHtml(v)}"${v === selected ? ' selected' : ''}>${escHtml(label)}</option>`).join('')}</select>`;
const chefFieldSelect = (chefId, field, title, options, selected, extra = {}) =>
  renderSelect({ class: 'kitchen-select', 'data-kitchen-field': field, 'data-chef-id': chefId, 'aria-label': t('{setting} for @{id}', { setting: title, id: chefId }), title, ...extra }, options, selected);
const btn = (cls, attrs, inner) => `<button type="button"${attrsStr({ class: cls, ...attrs })}>${inner}</button>`;
const secBtn = (attrs, inner) => btn('btn-secondary btn-xs', attrs, inner);
const tagBtn = (attrs, label, active = false) => btn(`tag-pill clickable${active ? ' active' : ''}`, attrs, label);
const pill = (txt, extra = '') => `<span class="tag-pill${extra ? ` ${extra}` : ''}">${escHtml(txt)}</span>`;
const metaSpan = (txt, extraCls = '') => `<span class="mono-meta${extraCls ? ` ${extraCls}` : ''}">${escHtml(txt)}</span>`;
const kitchenSection = (title, body, meta = '', attrs = '') =>
  `<section class="kitchen-section"${attrs}><h3 class="kitchen-sec-title">${escHtml(title)}${meta !== '' && meta != null ? ` ${metaSpan(meta)}` : ''}</h3>${body}</section>`;
const kitchenList = (items, emptyHtml, cls = 'kitchen-list') =>
  `<ul class="${cls}">${items.length ? items.join('') : `<li class="mono-meta">${emptyHtml}</li>`}</ul>`;
const listItem = (main, extra = '') => `<li class="kitchen-list-item"><div class="kitchen-item-main">${main}</div>${extra}</li>`;

/** Determine which managed chef the Inline Kitchen Bar targets (mentioned -> selected -> first enabled). */
export function resolveActiveChef(draftText, { selectedChefId = null, managedAgents = [] } = {}) {
  if (!managedAgents.length) return null;
  const byId = new Map(managedAgents.map((a) => [a.config.id, a]));
  const text = mentionText(draftText);
  const mentionRe = mentionPattern();
  let m;
  while ((m = mentionRe.exec(text)) !== null) {
    const name = m[1].toLowerCase();
    const qualified = m[2] && /[a-z]/i.test(m[2]);
    const hit = byId.get(qualified ? m[2].toLowerCase() : name);
    if (qualified && hit?.config.role !== name && hit?.config.id !== name) continue;
    if (hit) return hit;
  }
  return (selectedChefId && byId.get(selectedChefId)) || managedAgents.find((a) => a.config.enabled !== false) || managedAgents[0];
}

function buildChefModelList(c, s, providerInfo) {
  const p = arr(providerInfo?.providers).find((x) => x.id === c.provider) || null;
  const preset = c.provider === 'acp' && c.preset ? arr(providerInfo?.acpPresets || providerInfo?.presets).find((x) => x.id === c.preset) || null : null;
  const collected = [];
  for (const src of [s?.available_models, preset?.liveModels, p?.liveModels, c.fallbackModels, preset?.models, p?.models]) {
    for (const m of src || []) {
      const clean = String(typeof m === 'string' ? m : m?.id || '').trim();
      if (clean && !collected.includes(clean)) collected.push(clean);
    }
  }
  const modelChoices = collected.length ? ['', ...collected] : [];
  return { p, modelChoices, modelOpts: [...new Set([c.model || '', ...modelChoices])].map((m) => [m, m || t('Default model')]) };
}

export function renderContextMeter(id, context) {
  if (!context) return '';
  const label = `${context.kind} ${context.label}`;
  const preHint = context.precompactedReady ? ` · ${t('background summary ready for instant compaction')}` : '';
  const title = `${context.previous ? t('Last turn') : t('Current turn')} · ${context.detail}${preHint}`;
  const meter = context.pct == null ? '' :
    `<progress class="usage-meter ${context.tone}" aria-hidden="true" max="100" value="${context.pct}"></progress>`;
  return btn(`kitchen-ctx-pill ${context.tone}`.trim(), {
    'data-context-agent': id, 'aria-haspopup': 'dialog', title,
    'aria-label': `${t('Context window for @{id}', { id })} · ${label}`,
  }, `<span>${escHtml(label)}</span>${meter}`);
}

/** Render the compact inline Kitchen Bar above the room composer (gates controls by native harness). */
export function renderKitchenBar({
  chef = null, managedAgents = [], providerInfo = null, liveRun = null, runnersEnabled = false, uiMode = 'full', gitStatus = null, channelWorktree = null, worktrees = [], planMode = false, hasSession = false, context = contextReading(liveRun?.usage_live),
} = {}) {
  if (!runnersEnabled) return '';

  if (uiMode === 'simple') {
    if (!managedAgents.length || !chef) return '';
    const c = chef.config;
    const { p, modelChoices, modelOpts } = buildChefModelList(c, chef.state || {}, providerInfo);
    const hasPicker = modelChoices.length > 1;
    const modelDisp = c.model || p?.label || PROVIDER_NAMES[c.provider] || c.provider;
    const picker = hasPicker
      ? chefFieldSelect(c.id, 'model', t('Switch model for @{id}', { id: c.id }), modelOpts, c.model || '', { class: 'kitchen-select kitchen-simple-model', 'aria-label': t('Model for {name}', { name: `@${c.id}` }) })
      : '';
    const name = `<strong>@${escHtml(c.id)}</strong>`;
    return `<div class="kitchen-bar kitchen-bar-simple" data-active-chef="${escHtml(c.id)}">` +
      `<span class="kitchen-simple-text">${!hasPicker && modelDisp ? t('Model for {name}: {model}', { name, model: escHtml(modelDisp) }) : t('Model for {name}', { name })}</span>` +
      `${picker}<span class="kitchen-simple-sep" aria-hidden="true">·</span>${btn('kitchen-simple-change', { 'data-config-agent': c.id }, t('Settings'))}</div>`;
  }

  if (!managedAgents.length) {
    const detected = arr(providerInfo?.providers).filter((p) => p.command && p.detected?.found);
    if (!detected.length) {
      return `<div class="kitchen-bar kitchen-bar-empty"><span class="kitchen-label">${iconSvg('sliders')} <strong>${t('Agents')}</strong></span>` +
        `${metaSpan(t('Utazora can run Claude Code, Codex, Ollama or an API model for you.'))}${secBtn({ 'data-open-agents': '1' }, `${iconSvg('plus')} ${t('Add AI')}`)}</div>`;
    }
    const chips = detected.slice(0, 3).map((p) =>
      btn('kitchen-detect-chip', { 'data-quick-add-provider': p.id, title: t('Add {name} to Utazora', { name: p.label }) }, `${iconSvg('plus')} <span>${escHtml(p.label)}</span>`),
    ).join('');
    return `<div class="kitchen-bar kitchen-bar-empty"><span class="kitchen-label">${iconSvg('sliders')} <strong>${t('Detected CLIs')}</strong></span>` +
      `<div class="kitchen-detect-list">${chips}${btn('kitchen-detect-chip kitchen-detect-more', { 'data-open-agents': '1', title: t('All tools found here, and API models') }, t('+ More'))}</div>` +
      btn('ghost-icon-btn kitchen-dismiss-btn', {
        'data-dismiss-kitchen-discovery': '1', 'aria-label': t('Dismiss detected tools banner'),
        title: t('Dismiss banner (you can always add agents from the Agents button)'),
      }, iconSvg('close')) + `</div>`;
  }

  if (!chef) return '';
  const [c, s] = [chef.config, chef.state || {}];
  const { p, modelChoices, modelOpts } = buildChefModelList(c, s, providerInfo);
  const chefSwitch = renderSelect(
    { id: 'kitchenChefSelect', class: 'kitchen-select kitchen-chef-select', 'data-kitchen-select': '1' },
    managedAgents.map((a) => [a.config.id, `@${a.config.id} · ${PROVIDER_NAMES[a.config.provider] || a.config.provider}`]), c.id,
  );
  const modelControl = modelChoices.length
    ? chefFieldSelect(c.id, 'model', t('Model'), modelOpts, c.model || '')
    : `<span class="kitchen-pill mono-meta" title="${t('Model')}">${escHtml(c.model || t('Default model'))}</span>`;
  const extraOpts = [
    ['effort', p?.efforts, EFFORT_SHORT, c.effort || '', t('Reasoning effort')],
    ['speed', p?.speeds, SPEED_SHORT, c.speed || 'standard', t('Speed')],
    ['context', p?.contexts, CONTEXT_SHORT, c.context || 'default', t('Context window')],
  ].map(([field, vals, labels, cur, title]) => arr(vals).length > 1 ? chefFieldSelect(c.id, field, title, vals.map((v) => [v, labels[v] || v]), cur) : '').join('');

  const modes = arr(p?.approvalModes);
  const modeControl = modes.length > 1
    ? chefFieldSelect(c.id, 'approvalMode', t('Approval mode'),
        modes.map((v) => [v, v === 'yolo' && c.approvalMode !== 'yolo' ? t('Timed full auto…') : APPROVAL_LABELS[v] || v]),
        c.approvalMode, c.approvalMode === 'yolo' ? { class: 'kitchen-select kitchen-select-danger' } : {})
    : `<span class="kitchen-pill mono-meta">${escHtml(APPROVAL_LABELS[c.approvalMode] || c.approvalMode || t('Read-only'))}</span>`;

  const worktreeControl = gitStatus?.isGit
    ? renderSelect(
        { class: 'kitchen-select kitchen-wt-select', 'data-channel-worktree-select': '1', 'aria-label': t('Room git branch or worktree'), title: t('Bind room to an isolated Git worktree') },
        [
          ['', t('Branch: {branch}', { branch: gitStatus.branch || 'main' })],
          ...arr(worktrees).filter((w) => w && !w.is_main).map((w) => [String(w.id || w.slug || w.branch || ''), t('Worktree: {branch}', { branch: w.branch || w.id || w.slug || '' })]),
          ['__new__', t('+ New isolated worktree…')],
        ],
        channelWorktree?.worktree_id || '',
      )
    : '';

  const budgetTag = s.status === 'budget_paused' || s.budget_paused
    ? `<span class="tag-pill sev-medium budget-paused-pill" title="${t('Paused after reaching its spending cap')}">${t('Budget paused')}</span>`
    : '';
  const isPlan = Boolean(planMode || c.approvalMode === 'plan');
  const planToggle = btn(`kitchen-plan-pill${isPlan ? ' is-plan' : ''}`, {
    'data-toggle-plan-mode': c.id, 'aria-pressed': String(isPlan), title: t('Toggle Plan (read-only) vs Build mode (press Tab on empty composer)'),
  }, isPlan ? t('Plan') : t('Build'));
  const ctxPill = renderContextMeter(c.id, context);

  // Servers the owner switched off are a setting, not a problem, so only a failed connection shows here.
  const failedMcp = arr(s.mcp?.health?.failed).length;
  const mcpBadge = failedMcp
    ? btn('kitchen-mcp-pill is-warn', { 'data-inspect-agent': c.id, title: t('See which MCP server failed to connect') }, `<span>${tn(failedMcp, '{n} MCP server failed', '{n} MCP servers failed')}</span>`)
    : '';

  return `<div class="kitchen-bar ${agentHueClass(c.id)}" data-active-chef="${escHtml(c.id)}">` +
    `<div class="kitchen-bar-controls"><label class="kitchen-label" for="kitchenChefSelect">${t('Settings for')}</label>${chefSwitch}${modelControl}` +
    `${extraOpts ? `<details class="kitchen-options"><summary>${t('Model options')}</summary><div>${extraOpts}</div></details>` : ''}` +
    `${planToggle}${modeControl}${worktreeControl}${mcpBadge}${budgetTag}</div>` +
    `<div class="kitchen-bar-actions">${ctxPill}` +
    `${btn(`btn-secondary btn-xs kitchen-new-session${hasSession ? '' : ' hidden'}`, { 'data-kitchen-reset': c.id, title: t('@{id} remembers this room from earlier turns. Start again without that.', { id: c.id }) }, t('New session'))}` +
    `${secBtn({ 'data-inspect-agent': c.id, title: t('Session, tools and history of @{id}', { id: c.id }) }, `${iconSvg('sliders')} ${t('Details')}`)}</div></div>`;
}

let diffCommentHandler = null;
let diffEventsBound = false;

/** Parse a unified diff patch into structured lines with file path and line numbers. */
export function parseDiffLines(patch, fallbackFile = 'diff', maxLines = 160) {
  let [currentFile, oldLine, newLine, inHunk] = [String(fallbackFile || 'diff'), 0, 0, false];
  const out = [];
  for (const line of String(patch || '').split('\n').slice(0, maxLines)) {
    const push = (cls, ln = null) => out.push({ cls, text: line, file: currentFile, line: ln, commentable: Boolean(ln && ln > 0) });
    if (line.startsWith('diff --git ')) {
      const m = /^diff --git\s+(?:"?a\/(.+?)"?)\s+(?:"?b\/(.+?)"?)$/.exec(line);
      if (m) currentFile = m[2] || m[1] || currentFile;
      inHunk = false;
      push('meta');
    } else if (line.startsWith('--- ') || line.startsWith('+++ ')) {
      const clean = String(line.slice(4).split('\t')[0] || '').trim().replace(/^"(.*)"$/, '$1');
      if (clean && clean !== '/dev/null') currentFile = clean.replace(/^[ab]\//, '');
      push('meta');
    } else if (line.startsWith('@@')) {
      const m = /^@@\s+-(\d+)(?:,\d+)?\s+\+(\d+)(?:,\d+)?\s+@@/.exec(line);
      if (m) [oldLine, newLine, inHunk] = [Number(m[1]) || 1, Number(m[2]) || 1, true];
      push('hunk');
    } else if (line.startsWith('+')) push('add', inHunk ? newLine++ : null);
    else if (line.startsWith('-')) push('del', inHunk ? oldLine++ : null);
    else if (line.startsWith('\\ No newline') || (!inHunk && line)) push('meta');
    else {
      const ln = inHunk ? newLine++ : null;
      if (inHunk) oldLine += 1;
      push('ctx', ln);
    }
  }
  return out;
}

const readDiffData = (el) => ({ file: String(el.dataset.diffFile || 'diff'), line: Number(el.dataset.diffLine || 0), lineText: String(el.dataset.diffText || '') });

function openDiffCommentPopover(lineEl) {
  const box = lineEl.closest('.kitchen-diff-box');
  if (!box || typeof document === 'undefined') return;
  if (lineEl.nextElementSibling?.matches('[data-diff-popover]')) return lineEl.nextElementSibling.remove();
  box.querySelectorAll('[data-diff-popover]').forEach((el) => el.remove());

  const { file, line, lineText } = readDiffData(lineEl);
  if (!(line > 0)) return;
  const fEsc = escHtml(file);
  lineEl.insertAdjacentHTML(
    'afterend',
    `<form class="diff-comment-popover" data-diff-popover="1" data-diff-file="${fEsc}" data-diff-line="${line}" data-diff-text="${escHtml(lineText)}">` +
      `<div class="diff-comment-popover-head"><code class="diff-comment-ref">${fEsc}:L${line}</code>` +
      btn('ghost-icon-btn diff-comment-cancel', { 'data-diff-popover-cancel': '1', 'aria-label': t('Cancel comment') }, '×') + `</div>` +
      `<div class="diff-comment-popover-row"><input type="text" name="comment" class="field-input compact diff-comment-input flex-1" maxlength="400" ` +
      `autocomplete="off" placeholder="${t('Comment (optional)')}" aria-label="${t('Comment on {file} line {line}', { file: fEsc, line })}" />` +
      `<button type="submit" class="btn-primary btn-xs">${t('Add to message')}</button></div></form>`,
  );
  lineEl.nextElementSibling?.querySelector('input[name="comment"]')?.focus();
}

function ensureDiffCommentDelegation() {
  if (diffEventsBound || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
  diffEventsBound = true;
  const lineInBox = (el) => {
    const l = el?.closest?.('.diff-line.is-commentable');
    return l?.closest('.kitchen-diff-box') ? l : null;
  };
  const activate = (lineEl, instant) => {
    if (typeof diffCommentHandler !== 'function') return;
    const data = readDiffData(lineEl);
    if (!(data.line > 0)) return;
    if (!instant) return openDiffCommentPopover(lineEl);
    lineEl.classList.add('is-commented');
    diffCommentHandler({ ...data, comment: '' });
  };
  const handlers = [
    ['click', (e) => {
      const cancelBtn = e.target?.closest?.('[data-diff-popover-cancel]');
      if (cancelBtn) return cancelBtn.closest('[data-diff-popover]')?.remove();
      const lineEl = lineInBox(e.target);
      if (lineEl) activate(lineEl, Boolean(e.shiftKey));
    }],
    ['keydown', (e) => {
      if (e.key === 'Escape') {
        const pop = e.target?.closest?.('[data-diff-popover]');
        if (!pop) return;
        e.preventDefault();
        const prev = pop.previousElementSibling;
        pop.remove();
        return prev?.focus?.();
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const lineEl = lineInBox(e.target);
      if (lineEl && lineEl === e.target) {
        e.preventDefault();
        activate(lineEl, Boolean(e.shiftKey));
      }
    }],
    ['submit', (e) => {
      const form = e.target?.closest?.('[data-diff-popover]');
      if (!form) return;
      e.preventDefault();
      const data = readDiffData(form);
      const comment = String(form.querySelector('input[name="comment"]')?.value || '').trim();
      const prev = form.previousElementSibling;
      form.remove();
      prev?.classList?.add('is-commented');
      if (typeof diffCommentHandler === 'function' && data.line > 0) diffCommentHandler({ ...data, comment });
    }],
  ];
  for (const [ev, fn] of handlers) document.addEventListener(ev, fn);
}

/** Register a callback invoked when a user comments on or clicks a diff line. */
export function setDiffCommentHandler(fn) {
  diffCommentHandler = typeof fn === 'function' ? fn : null;
  if (diffCommentHandler) ensureDiffCommentDelegation();
}

/** Render a compact, CSP-safe unified diff preview for a managed agent run (with line review chips & safe Revert). */
export function renderRunDiff(diff, { runId = '' } = {}) {
  if (!diff || (!diff.patch && !arr(diff.files).length)) return `<div class="kitchen-diff-box">${metaSpan(t('No file changes recorded for this run.'))}</div>`;
  const files = arr(diff.files);
  const filesHtml = files.slice(0, 20).map((f) =>
    btn('diff-file-pill', { 'data-open-file': f.path, 'data-copy-text': f.path, title: t('Open {file}', { file: f.path }) },
      `<span>${escHtml(f.path)}</span>${metaSpan(f.untracked ? t('new') : `+${Number(f.added || 0)} -${Number(f.deleted || 0)}`)}`),
  ).join('');
  const parsed = diff.patch ? parseDiffLines(diff.patch, files[0]?.path || 'diff', 160) : [], colours = highlightDiff(parsed);
  const lines = parsed.map((e, i) =>
    e.commentable && e.line
      ? `<div class="diff-line ${e.cls} is-commentable" data-diff-file="${escHtml(e.file)}" data-diff-line="${e.line}" ` +
        `data-diff-text="${escHtml(e.text)}" role="button" tabindex="0" title="${t('Comment on {place}', { place: escHtml(`${e.file}:L${e.line}`) })}">` +
        `<span class="diff-lineno">${e.line}</span><span class="diff-code">${colours[i] ?? escHtml(e.text || ' ')}</span><span class="diff-comment-hint" aria-hidden="true">+</span></div>`
      : `<div class="diff-line ${e.cls}"><span class="diff-lineno"></span><span class="diff-code">${colours[i] ?? escHtml(e.text || ' ')}</span></div>`,
  ).join('');
  const revertControl = diff.reverted_at ? pill(t('Reverted'))
    : !runId || !diff.patch || diff.truncated ? ''
      : diff.revert_blocked ? btn('btn-secondary btn-xs', { 'data-revert-blocked': diff.revert_blocked, title: diff.revert_blocked }, t('Revert'))
        : btn('btn-danger btn-xs', { 'data-revert-run-diff': runId, title: t('Undo every change in this diff') }, t('Revert'));
  const summary = `${plural(files.length, 'file')} · +${Number(diff.added || 0)} -${Number(diff.deleted || 0)}${diff.truncated ? ` ${t('(truncated)')}` : ''}`;
  return `<div class="kitchen-diff-box"><div class="kitchen-diff-head"><div class="kitchen-diff-head-row">` +
    `${metaSpan(summary, 'kitchen-diff-stats')}${revertControl}</div>${metaSpan(t('Click a line to comment'), 'diff-review-tip')}</div>` +
    `${filesHtml ? `<div class="kitchen-diff-files">${filesHtml}</div>` : ''}${lines ? `<div class="kitchen-diff-code" data-shown="${escHtml(runId)}" role="region" aria-label="${t('Unified diff')}">${lines}</div>` : ''}</div>`;
}

/** Render a bounded, read-only terminal command output box (live or persisted) with strict CSP. */
export function renderRunOutput(output, { live = false, runId = '' } = {}) {
  const chunks = arr(output?.chunks);
  if (!chunks.length) return `<div class="kitchen-term-box">${metaSpan(t('No command output captured for this run.'))}</div>`;
  const fullText = chunks.map((c) => String(c.text || '')).join('');
  let lastTool = '';
  const body = chunks.slice(-120).map((c) => {
    const tool = String(c.tool || '');
    const toolTag = tool && tool !== lastTool ? `<span class="term-tool-tag">${escHtml(tool)}</span>` : '';
    lastTool = tool;
    return `<div class="term-chunk ${c.stream === 'stderr' ? 'term-stream-stderr' : 'term-stream-stdout'}">${toolTag}<span class="term-text">${escHtml(String(c.text || ''))}</span></div>`;
  }).join('');
  const label = `${live ? t('Live output') : t('Command output')}${output.truncated ? ` ${t('(cut short)')}` : ''}`;
  return `<div class="kitchen-term-box${live ? ' is-live' : ''}"><div class="kitchen-term-head">` +
    `<span class="mono-meta">${live ? '<span class="term-live-dot" aria-hidden="true"></span>' : ''}${escHtml(label)}</span>` +
    `${secBtn({ 'data-copy-text': fullText.slice(0, 16000) }, t('Copy'))}</div><pre class="kitchen-term-code" data-shown="${escHtml(runId)}">${body}</pre></div>`;
}

function buildInspectorSpecs(agent, c, s, status, kitchenTitle, runs, usage) {
  if (!c) {
    const excl = arr(agent.metadata?.excluded_channels);
    return [
      agent.client && [t('App'), agent.client], agent.model && [t('Model'), agent.model], agent.role && [t('Role'), agent.role],
      agent.focus && [t('Working on'), agent.focus], agent.metadata?.removed_at && [t('Access'), t('Removed from Utazora')],
      excl.length && [t('Not in'), excl.map((ch) => `#${ch}`).join(', ')],
      [t('Last seen'), agent.last_seen ? `${formatRelativeTime(agent.last_seen)} (${formatTime(agent.last_seen)})` : t('Not yet')],
    ].filter(Boolean);
  }
  const au = arr(usage?.by_agent).find((u) => u.agent_id === agent.id);
  const [runCount, tokTotal] = au ? [au.runs ?? au.turns ?? 0, Number(au.input_tokens || 0) + Number(au.output_tokens || 0)] : [0, 0];
  return [
    [t('Runs with'), kitchenTitle], [t('Model'), c.model || t('Default')],
    c.effort && [t('Effort'), EFFORT_SHORT[c.effort] || c.effort],
    c.speed && c.speed !== 'standard' && [t('Speed'), SPEED_SHORT[c.speed] || c.speed],
    c.context && c.context !== 'default' && [t('Context'), CONTEXT_SHORT[c.context] || c.context],
    [t('Approvals'), APPROVAL_LABELS[c.approvalMode] || c.approvalMode],
    [t('Session'), s?.session_id ? `${s.session_id.slice(0, 24)}${s.session_id.length > 24 ? '…' : ''}` : t('New on the next turn')],
    [t('Working folder'), c.cwd || t('The Utazora folder'), c.cwd || ''],
    s?.worktree?.exists
      ? [t('Git worktree'), `${s.worktree.branch || s.worktree.head} · ${s.worktree.dirty ? t('{n} changed', { n: s.worktree.files_changed }) : t('no changes')}`, s.worktree.path]
      : c.worktree && [t('Git worktree'), t('Created on the next turn')],
    arr(c.readOnlyDirs).length && [t('Read-only folders'), c.readOnlyDirs.join(', ')],
    status === 'model_unavailable' && [t('Last run'), t('This model could not be used. Choose another one with Edit, then retry.')],
    c.maxBudgetUsd > 0 && [t('Total cap'), `$${Number(c.maxBudgetUsd).toFixed(2)}`],
    au && (au.daily_budget_usd != null || au.today_usd != null) && [t('Today'), `${au.daily_budget_usd != null
      ? t('{spent} of the {cap} daily cap', { spent: fmtUsd(au.today_usd) || '$0.00', cap: `$${Number(au.daily_budget_usd).toFixed(2)}` }) : fmtUsd(au.today_usd) || '$0.00'} · ${plural(Number(au.today_runs || 0), 'run')}`],
    au && (tokTotal > 0 || runCount > 0) && [usage.days ? tn(usage.days, 'Last {n} day', 'Last {n} days') : t('All time'), `${fmtUsd(au.spent_usd ?? au.cost_usd ?? 0) || '$0.00'} · ${plural(runCount, 'run')}${tokTotal > 0 ? ` · ${t('{n} tokens', { n: fmtTokens(tokTotal) })}` : ''}`],
  ].filter(Boolean);
}

function renderMcpSection(agent, c, s) {
  if (!c || !s?.mcp) return '';
  const loads = arr(s.mcp.loads);
  // Utazora's own entry is replaced for a built-in agent, so nothing is missing there.
  const offList = (arr(s.mcp.off).length ? s.mcp.off : arr(s.mcp.suppressed_non_hub)).filter((name) => !/Utazora entry|replaced by this hub/.test(name));
  const failedList = arr(s.mcp.health?.failed);
  const normSet = (list) => new Set(arr(list).map((x) => String(typeof x === 'string' ? x : x?.name || '').toLowerCase()).filter(Boolean));
  const [failedSet, missingSet] = [normSet(failedList), normSet(s.mcp.health?.missing)];
  const row = (dotCls, name, meta) =>
    `<li class="mcp-health-item"><span class="mcp-status-dot ${dotCls}" aria-hidden="true"></span><span class="mcp-health-name">${escHtml(name)}</span>${metaSpan(meta)}</li>`;
  const items = [
    ...loads.map((name) => {
      const k = String(name).toLowerCase();
      return failedSet.has(k) ? row('is-failed', name, t('Failed')) : missingSet.has(k) ? row('is-warn', name, t('Missing')) : row('is-ok', name, t('Connected'));
    }),
    ...failedList.flatMap((f) => {
      const name = typeof f === 'string' ? f : f?.name || '';
      return !name || loads.some((l) => String(l).toLowerCase() === name.toLowerCase()) ? [] : [row('is-failed', name, `${t('Failed')}${(typeof f === 'object' && f?.error ? ` · ${f.error}` : '').slice(0, 80)}`)];
    }),
  ];
  const notesHtml = arr(s.mcp.notes).length ? `<p class="mono-meta mcp-health-note">${escHtml(s.mcp.notes[0])}</p>` : '';
  const offCount = Number(offList.length || s.mcp.suppressed_count || 0);
  const enableBtn = !c.inheritUserMcp && Number(s.mcp.suppressed_count ?? offCount) ? `<div class="mcp-health-actions">${secBtn({ 'data-enable-user-mcp': agent.id }, t('Load them too'))}</div>` : '';
  const offHtml = offCount
    ? `<details class="mcp-off" data-owner-only="1"><summary>${tn(offCount, '{n} more MCP server on this computer, not loaded', '{n} more MCP servers on this computer, not loaded')}</summary>` +
      `${offList.length ? `<p class="mono-meta">${escHtml(offList.join(', '))}</p>` : ''}${notesHtml}${enableBtn}</details>`
    : notesHtml;
  return kitchenSection(t('MCP Servers'), `${kitchenList(items, t('Utazora only'), 'mcp-health-list')}${offHtml}`, loads.length);
}

/** Render the Agent Kitchen Inspector drawer inside #rightPanel (#kitchenMode). */
export function renderKitchenInspector({
  agent, managed = null, reach = null, providerInfo = null, claims = [], runs = [], liveRun = null, memory = [], recentMessages = [],
  defaultHuman = 'human', viewer = defaultHuman, currentChannel = null, selectedDiffRunId = null, selectedDiff = null,
  selectedOutputRunId = null, selectedOutput = null, usage = null, rules = [],
} = {}) {
  if (!agent) return `<div class="empty-state compact"><p>${t('Choose an agent to see its details.')}</p></div>`;

  const [c, s, idEsc] = [managed?.config || null, managed?.state || null, escHtml(agent.id)];
  const status = presence(agent, managed, null, null, liveRun);
  const badge = statusBadge(agent, status, { reach, viewer, owner: defaultHuman });
  const providerMeta = c ? arr(providerInfo?.providers).find((p) => p.id === c.provider) : null;
  const kitchenTitle = c ? PROVIDER_NAMES[c.provider] || providerMeta?.label || c.provider : '';

  const specsHtml = buildInspectorSpecs(agent, c, s, status, kitchenTitle, runs, usage).map(([k, v, copyVal]) =>
    `<div class="kitchen-spec-row"><span class="kitchen-spec-key">${escHtml(k)}</span>` +
    (copyVal ? btn('kitchen-copy-val', { 'data-copy-text': copyVal, title: t('Copy') }, `${iconSvg('folder')}<span>${escHtml(v)}</span>`) : `<span class="kitchen-spec-val">${escHtml(v)}</span>`) +
    `</div>`,
  ).join('');
  const termsHtml = s?.terms?.block ? `<div class="kitchen-alert kitchen-alert-danger">${escHtml(s.terms.block)}</div>` : '';

  const person = agent.metadata?.teammate || agent.id === defaultHuman;
  const altName = !person && agent.display_name && agent.display_name.toLowerCase() !== agent.id.toLowerCase() ? agent.display_name : '';
  const isExt = !c && agent.id !== defaultHuman && agent.id !== 'system';
  const showBadges = c ? c.provider === 'openai-compat' : Boolean(agent.metadata?.removed_at || agent.metadata?.retired_at);
  const isRemoved = Boolean(agent.metadata?.removed_at);
  const excludedChs = arr(agent.metadata?.excluded_channels);
  const activeCh = currentChannel && currentChannel !== 'all' ? currentChannel : null;

  const actionBtns = [
    agent.id !== defaultHuman && !isRemoved && btn('btn-primary btn-xs', { 'data-insert-mention': agent.id }, t('@ Mention')),
    c && (liveRun || s?.status === 'running' || s?.status === 'awaiting_approval') && btn('btn-danger btn-xs', { 'data-kitchen-stop': agent.id, ...OWNER_ONLY }, `${iconSvg('stop')} ${t('Stop')}`),
    c && secBtn({ 'data-kitchen-reset': agent.id, ...OWNER_ONLY }, t('New session')),
    c && secBtn({ 'data-config-agent': agent.id, ...OWNER_ONLY }, `${iconSvg('edit')} ${t('Edit')}`),
    isExt && !isRemoved && activeCh && (excludedChs.includes(activeCh)
      ? secBtn({ 'data-restore-agent-channel': agent.id, 'data-channel': activeCh, ...OWNER_ONLY }, t('Add to #{room}', { room: escHtml(activeCh) }))
      : secBtn({ 'data-remove-agent-channel': agent.id, 'data-channel': activeCh, ...OWNER_ONLY, title: t('@{id} stays in its other rooms', { id: agent.id }) }, t('Remove from #{room}', { room: escHtml(activeCh) }))),
    isExt && (isRemoved
      ? btn('btn-primary btn-xs', { 'data-restore-agent': agent.id, ...OWNER_ONLY }, t('Restore'))
      : btn('btn-danger btn-xs', { 'data-remove-agent': agent.id, ...OWNER_ONLY, title: t('Removes @{id} everywhere and cancels its access tokens', { id: agent.id }) }, t('Remove from Utazora'))),
  ].filter(Boolean).join('');

  const otherExcluded = isExt && !isRemoved ? excludedChs.filter((ch) => ch !== activeCh) : [];
  const excludedRestoreBar = otherExcluded.length
    ? `<div class="kitchen-excluded-bar" data-owner-only="1">${metaSpan(t('Removed from other rooms:'))}${otherExcluded.map((ch) =>
        secBtn({ 'data-restore-agent-channel': agent.id, 'data-channel': ch, title: t('Add @{id} back to #{room}', { id: agent.id, room: ch }) }, t('Add to #{room}', { room: escHtml(ch) })),
      ).join('')}</div>`
    : '';

  const activeClaims = claims.filter((cl) => cl.owner === agent.id && isActiveClaim(cl));
  const claimItems = activeClaims.map((cl) =>
    listItem(`<strong>${escHtml(cl.target)}</strong>${metaSpan([cl.project || cl.contest || '', formatRelativeTime(cl.updated_at)].filter((x) => x && x !== 'general').join(' · '))}`,
      `<div class="kitchen-item-btns">${secBtn({ 'data-board-claim-status': 'done', 'data-key': cl.scope_key, ...OWNER_ONLY }, t('Mark done'))}</div>`),
  );

  const liveHtml = liveRun
    ? kitchenSection(t('Current turn'),
        `<div class="kitchen-live-box"><div class="kitchen-live-head">${metaSpan(`#${liveRun.channel}`)}` +
        `<span class="run-elapsed mono-meta" data-started="${escHtml(liveRun.started_at)}"></span></div>` +
        (arr(liveRun.activity).length
          ? `<ul class="kitchen-tool-list">${liveRun.activity.slice(-6).map((a) => `<li class="run-act-${escHtml(a.status)}"><strong>${escHtml(a.name)}</strong> <span>${escHtml(a.summary || '')}</span></li>`).join('')}</ul>`
          : `<p class="mono-meta">${liveRun.status === 'awaiting_approval' ? t('Waits for an approval in the room.') : t('Thinking…')}</p>`) +
        (arr(liveRun.output_tail).length ? renderRunOutput({ chunks: liveRun.output_tail, truncated: liveRun.output_truncated }, { live: true }) : '') + `</div>`)
    : '';

  const msgs = c ? [] : recentMessages.slice(-8).reverse();
  const historySection = c
    ? kitchenSection(t('Recent turns'), kitchenList(runs.slice(0, 10).map((r) => {
        const toks = fmtTokens(Number(r.input_tokens || 0) + Number(r.output_tokens || 0));
        const meta = [r.channel ? `#${r.channel}` : '', fmtDuration(r.started_at, r.ended_at), fmtUsd(r.cost_usd), toks ? t('{n} tokens', { n: toks }) : '', formatRelativeTime(r.started_at || r.created_at)].filter(Boolean).join(' · ');
        const jump = r.reply_seq ? tagBtn({ 'data-jump-seq': Number(r.reply_seq) }, `#${Number(r.reply_seq)}`)
          : r.trigger_seq ? tagBtn({ 'data-jump-seq': Number(r.trigger_seq) }, `↳ #${Number(r.trigger_seq)}`) : '';
        return listItem(
          `<div class="kitchen-run-top">${pill(statusText(r.status).replaceAll('_', ' '), r.status === 'done' ? 'st-active' : r.status === 'error' ? 'st-blocked' : 'st-open')}${jump}` +
            `${r.status === 'error' ? tagBtn({ 'data-inspector-retry-run': r.id, title: t('Retry this failed turn'), ...OWNER_ONLY }, t('Retry')) : ''}` +
            `${r.has_diff ? tagBtn({ 'data-view-run-diff': r.id }, selectedDiffRunId === r.id ? t('Hide diff') : t('Diff'), selectedDiffRunId === r.id) : ''}` +
            `${r.has_output ? tagBtn({ 'data-view-run-output': r.id }, selectedOutputRunId === r.id ? t('Hide output') : t('Output'), selectedOutputRunId === r.id) : ''}${metaSpan(meta)}</div>` +
            `${r.error ? `<div class="kitchen-run-err">${escHtml(r.error.slice(0, 200))}</div>` : ''}` +
            `${selectedDiffRunId === r.id && selectedDiff ? renderRunDiff(selectedDiff, { runId: r.id }) : ''}` +
            `${selectedOutputRunId === r.id && selectedOutput ? renderRunOutput(selectedOutput, { runId: r.id }) : ''}`,
        );
      }), t('No turns yet. Mention @{id} in a room.', { id: idEsc })), runs.length)
    : kitchenSection(t('Recent messages'), kitchenList(msgs.map((m) =>
        listItem(`<div class="kitchen-run-top">${tagBtn({ 'data-jump-seq': Number(m.seq) }, `#${Number(m.seq)}`)}${metaSpan(`#${m.channel} · ${formatRelativeTime(m.created_at)}`)}</div>` +
          `<div class="kitchen-msg-preview">${escHtml(previewText(m.subject || m.body, 120))}</div>`),
      ), t('No recent messages here.')), msgs.length);

  const memorySection = c
    ? kitchenSection(t('Memory'),
        `<form class="kitchen-mem-form" data-owner-only="1" data-kitchen-mem-form="${idEsc}"><input type="text" class="field-input compact" name="note" maxlength="4000" ` +
        `placeholder="${t('Something @{id} should remember', { id: idEsc })}" aria-label="${t('New memory note')}" /><button type="submit" class="btn-secondary btn-xs">${t('Save')}</button></form>` +
        kitchenList(memory.slice(0, 8).map((n) => `<li class="kitchen-list-item"><span class="kitchen-msg-preview">${n.scope === 'shared' ? `${pill(t('shared'))} ` : ''}${escHtml(n.content)}</span></li>`), t('No notes yet.')),
        memory.length)
    : '';
  const rulesSection = c
    ? kitchenSection(t('Saved approval rules'), kitchenList(rules.slice(0, 12).map((r) =>
        listItem(`<div class="kitchen-run-top">${pill(r.tool_name)}${metaSpan(r.agent_id === '*' ? t('all agents') : `@${r.agent_id}`)}</div>` +
          `<code class="kitchen-msg-preview">${escHtml(r.pattern)}</code>${r.cwd_prefix ? metaSpan(t('in {folder}', { folder: r.cwd_prefix })) : ''}`,
          secBtn({ 'data-delete-rule': r.id, ...OWNER_ONLY }, t('Revoke'))),
      ), t('None yet. "Always allow" on an approval card adds one.')), rules.length, ' data-owner-only="1"')
    : '';

  return `<div class="kitchen-inspector ${agentHueClass(agent.id)}" data-inspected-agent="${idEsc}">` +
    `<div class="kitchen-hero">${avatar(agent, c, status, defaultHuman)}<div class="kitchen-hero-meta">` +
    `<div class="kitchen-hero-name"><strong>@${idEsc}</strong>${altName ? metaSpan(altName) : ''}</div>` +
    `<div class="kitchen-hero-badges"><span class="presence-pill presence-${escHtml(badge.cls)}" title="${escHtml(badge.tip)}"><span class="p-dot" aria-hidden="true"></span>` +
    `<span>${escHtml(badge.label)}</span></span>${showBadges ? agentBadges(agent, c, defaultHuman) : ''}</div>` +
    `</div></div><div class="kitchen-inspector-actions">${actionBtns}</div>${excludedRestoreBar}${termsHtml}` +
    `${liveHtml}${kitchenSection(t('Details'), `<div class="kitchen-specs">${specsHtml}</div>`)}${renderMcpSection(agent, c, s)}` +
    `${kitchenSection(t('Active scopes'), kitchenList(claimItems, t('None.')), activeClaims.length)}${rulesSection}${historySection}${memorySection}</div>`;
}
