// Pull requests inside the conversation: the ring that closes as checks pass, and the line that hands work to an AI.
import { iconSvg } from './icons.js';
import { escHtml } from './markdown.js';
import { t } from './i18n.js';

const MAX_ARCS = 24;
const ORDER = { pass: 0, skipped: 0, pending: 1, fail: 2 };

/** One arc for each check. When the pull request is merged the ring is whole and the sun stands in it. */
export function checkRing(checks, { merged = false, label = '' } = {}) {
  const states = merged ? ['pass'] : (checks?.items || []).map((c) => (c.state === 'skipped' ? 'pass' : c.state)).sort((a, b) => ORDER[a] - ORDER[b]);
  // Very many checks share arcs, but a single failed one always keeps its own.
  const step = Math.max(1, states.length / MAX_ARCS);
  const arcs = step === 1 ? states : Array.from({ length: MAX_ARCS }, (_, i) =>
    states.slice(Math.floor(i * step), Math.max(Math.floor((i + 1) * step), Math.floor(i * step) + 1)).sort((a, b) => ORDER[b] - ORDER[a])[0]);
  const size = 100 / (arcs.length || 1), gap = arcs.length > 1 ? Math.min(5, size / 3) : 0;
  const circle = (cls, extra = '') => `<circle class="${cls}" cx="20" cy="20" r="16" pathLength="100"${extra}/>`;
  const paths = arcs.length
    ? arcs.map((s, i) => circle(`ring-arc is-${s}`, ` stroke-dasharray="${(size - gap).toFixed(2)} 100" stroke-dashoffset="${(-(i * size + gap / 2)).toFixed(2)}"`)).join('')
    : circle('ring-arc is-none');
  return `<svg class="check-ring${merged ? ' is-merged' : ''}" viewBox="0 0 40 40" ${label ? `role="img" aria-label="${escHtml(label)}"` : 'aria-hidden="true"'}>` +
    `<g transform="rotate(-90 20 20)">${paths}</g>${merged ? '<circle class="ring-sun" cx="20" cy="20" r="8"/>' : ''}</svg>`;
}

/** The pull and merge requests a message links to, each once. */
export function pullLinks(text) {
  const found = new Map();
  for (const m of String(text || '').matchAll(/https?:\/\/[^\s<>()[\]"'`]+?\/(pull|-\/merge_requests)\/(\d{1,7})(?![\w-])/g)) {
    found.set(m[0], { url: m[0], number: Number(m[2]), ref: `${m[1] === 'pull' ? '#' : '!'}${m[2]}` });
  }
  return [...found.values()];
}

const openBtn = ({ number, ref, url = '' }, channel) =>
  `<button type="button" class="btn-secondary btn-xs" data-open-pull="${Number(number)}" data-channel="${escHtml(channel)}"${url ? ` data-pull-url="${escHtml(url)}"` : ''}>${iconSvg('pullRequest')}<span>${t('Open {ref}', { ref: escHtml(ref) })}</span></button>`;

const option = (id, label) => `<option value="${escHtml(id)}">${escHtml(label)}</option>`;

/** Below a message about a pull request or an issue: who takes it, and a way to open it. For the owner only. */
export function renderWorkRow(m, { agents = [], nameOf = (id) => id } = {}) {
  const work = m.meta?.work;
  if (!work) {
    const links = pullLinks(m.body).slice(0, 3);
    return links.length ? `<div class="work-row">${links.map((l) => openBtn(l, m.channel)).join('')}</div>` : '';
  }
  const open = work.kind === 'issue' ? '' : openBtn(work, m.channel);
  const sun = work.event === 'merged' ? checkRing(null, { merged: true }) : '';
  if (work.agent) {
    const taken = t('{name} has it.', { name: escHtml(nameOf(work.agent)) });
    const checked = work.checker ? ` ${t('{name} checks it afterwards.', { name: escHtml(nameOf(work.checker)) })}` : '';
    return `<div class="work-row" data-work>${open}<span class="work-row-text">${taken}${checked}</span></div>`;
  }
  if (!['checks', 'comments', 'issue'].includes(work.event) || !agents.length) return open || sun ? `<div class="work-row" data-work>${sun}${open}</div>` : '';
  const seq = Number(m.seq);
  const give = `<select class="field-select compact" data-work-agent aria-label="${t('Who takes it')}">${agents.map((a) => option(a.id, a.name)).join('')}</select>`;
  const checker = agents.length > 1
    ? `<select class="field-select compact" data-work-checker aria-label="${t('Who checks the work afterwards')}">${option('', t('Nobody checks'))}${agents.map((a) => option(a.id, t('{name} checks', { name: a.name }))).join('')}</select>`
    : '';
  return `<div class="work-row" data-work>${open}<span class="work-row-text">${t('Give it to')}</span>${give}${checker}<button type="button" class="btn-secondary btn-xs" data-give-work="${seq}">${t('Start')}</button></div>`;
}
