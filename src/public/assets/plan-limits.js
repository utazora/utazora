// How much of a plan is left, and what happens at a limit, in words. The hub reads the numbers from the CLIs (src/runners/plan-limits.mjs).
import { language, t, tn } from './i18n.js';
import { escHtml } from './markdown.js';

const HOUR = 3_600_000;
const NEARLY_FULL = 80;

/** "14:20" today, "Thu 14:20" this week, "Sun 3 Jan 14:20" later. In the time zone of the person who looks. */
export function clockTime(iso, now = Date.now()) {
  const at = new Date(iso || NaN);
  if (Number.isNaN(at.getTime())) return '';
  const day = at.toDateString() === new Date(now).toDateString() ? {}
    : Math.abs(at - now) < 6 * 24 * HOUR ? { weekday: 'short' } : { weekday: 'short', day: 'numeric', month: 'short' };
  return at.toLocaleString(language === 'en' ? [] : language, { ...day, hour: '2-digit', minute: '2-digit', hour12: false });
}

export function timeLeft(ms) {
  const min = Math.ceil(ms / 60_000);
  if (min <= 1) return t('less than a minute');
  if (min < 60) return t('{n} min', { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? t('{h} h {m} min', { h, m: min % 60 }) : t('{n} h', { n: h });
  return h % 24 ? t('{d} d {h} h', { d: Math.floor(h / 24), h: h % 24 }) : t('{n} d', { n: h / 24 });
}

const lengthName = (word) => {
  const [, n, unit] = /^(\d+)-(hour|day)$/.exec(word) || [];
  if (n) return unit === 'hour' ? t('{n}-hour', { n }) : t('{n}-day', { n });
  return word === 'weekly' ? t('weekly') : word === 'plan' ? t('plan') : word;
};
/** The hub names a limit in English: "weekly", "5-hour", "weekly Opus". The name of a model stays as it is. */
const limitName = (label) => String(label || '').split(' ').map(lengthName).join(' ');
const resetTime = (iso, now) => (Date.parse(iso) > now ? clockTime(iso, now) : '');
const usedUp = (label, time) => {
  const limit = limitName(label);
  if (time) return label ? t('{limit} limit used up, resets {time}', { limit, time }) : t('Limit used up, resets {time}', { time });
  return label ? t('{limit} limit used up', { limit }) : t('Limit used up');
};
/** "62% of your 5-hour limit used", or "of its" once the AI is named in front of it. */
const shareUsed = (w, time, its) => {
  const vars = { n: w.used, limit: limitName(w.label), time };
  if (its) return time ? t('{n}% of its {limit} limit used, resets {time}', vars) : t('{n}% of its {limit} limit used', vars);
  return time ? t('{n}% of your {limit} limit used, resets {time}', vars) : t('{n}% of your {limit} limit used', vars);
};
const shortShare = (w, now) => {
  const vars = { limit: limitName(w.label), n: w.used, time: w.used >= NEARLY_FULL ? resetTime(w.resetsAt, now) : '' };
  return vars.time ? t('{limit} {n}%, resets {time}', vars) : `${vars.limit} ${vars.n}%`;
};
const live = (windows, now) => (windows || []).filter((w) => !w.resetsAt || Date.parse(w.resetsAt) > now);
const isWhole = (w) => ['five_hour', 'seven_day'].includes(w.id);

/** The words for one plan: the limit that matters most, and the others beside it. `its`: the AI is named. Null while there is no number to show. */
export function planReading(plan, now = Date.now(), its = false) {
  if (!plan) return null;
  const windows = live(plan.windows, now);
  // The limit of a single model only matters once it is nearly used up.
  const shown = windows.some(isWhole) ? windows.filter((w) => isWhole(w) || w.used >= NEARLY_FULL) : windows;
  const reached = plan.reached && !(Date.parse(plan.reached.opensAt) <= now) ? plan.reached : null;
  if (reached) return { used: 100, near: true, text: usedUp(reached.label, resetTime(reached.opensAt, now)), rest: [] };
  if (!shown.length) return null;
  const [first, ...others] = shown;
  return {
    used: first.used, near: first.used >= NEARLY_FULL,
    text: shareUsed(first, resetTime(first.resetsAt, now), its),
    rest: others.map((w) => ({ near: w.used >= NEARLY_FULL, text: shortShare(w, now) })),
  };
}

/** One small line beside the AI that gets the message. With several of them, only the plans that are nearly used up. */
export function renderPlanLines(ids, managed, now = Date.now()) {
  return ids.map((id) => {
    const plan = managed[id]?.state?.plan_limits;
    const r = planReading(plan, now, ids.length > 1);
    if (!r) return '';
    let parts = [{ near: r.near, text: r.text }, ...r.rest];
    if (ids.length > 1) parts = parts.filter((x) => x.near).map((x, i) => (i ? x : { near: true, text: `@${id}: ${x.text}` }));
    if (!parts.length) return '';
    return `<span class="plan-line" title="${escHtml(plan.at ? t('Reported by {name} at {time}', { name: plan.name, time: clockTime(plan.at, now) }) : t('Reported by {name}', { name: plan.name }))}">` +
      `<progress class="usage-meter${r.near ? ' is-warn' : ''}" aria-hidden="true" max="100" value="${Number(r.used)}"></progress>` +
      `<span>${parts.map((x) => (x.near ? `<span class="is-near">${escHtml(x.text)}</span>` : escHtml(x.text))).join(' · ')}</span></span>`;
  }).filter(Boolean).slice(0, 3).join('');
}

/** Below a message that says a limit was hit: when the turn goes on, and the ways out. Empty once nothing waits. */
export function renderLimitWait(seq, plan, now = Date.now()) {
  const wait = plan?.waits?.find((w) => w.notice === Number(seq));
  if (!wait) return '';
  const opens = Date.parse(wait.opensAt) || 0, starts = Date.parse(wait.startAt) || 0;
  const when = opens > now ? t('Resets {time}.', { time: clockTime(wait.opensAt, now) }) : opens ? t('The limit has reset.') : t('{name} did not say when it resets.', { name: plan.name });
  const waiting = wait.status === 'waiting', count = wait.messages > 1 ? wait.messages : 1;
  const goes = starts > now
    ? tn(count, 'Continues by itself in {time}.', '{n} messages continue by themselves in {time}.', { time: timeLeft(starts - now) })
    : tn(count, 'Continues by itself as soon as possible.', '{n} messages continue by themselves as soon as possible.');
  const text = waiting ? `${opens > now ? `${when} ` : ''}${goes}` : when;
  const act = (action, label) => `<button type="button" class="btn-secondary btn-xs" data-limit-wait="${escHtml(wait.id)}" data-limit-act="${action}">${label}</button>`;
  return `<span class="limit-wait-text">${escHtml(text)}</span>` +
    `${waiting ? act('cancel', t('Cancel')) : act('go', opens > now ? t('Continue then') : opens ? t('Continue') : t('Try again'))}` +
    `<button type="button" class="btn-secondary btn-xs" data-recover-thread="${Number(seq)}">${t('Hand off')}</button>`;
}

/** The usage window: every plan once, with the agents that use it. */
export function renderPlanTable(agents, now = Date.now()) {
  const plans = new Map();
  for (const { config, state } of agents) {
    const plan = state?.plan_limits;
    if (!plan) continue;
    const key = JSON.stringify([plan.name, state.account || '', plan.reports ? [plan.at, plan.windows, plan.reached] : '']);
    if (plans.has(key)) plans.get(key).ids.push(config.id);
    else plans.set(key, { plan, name: state.account ? `${plan.name} (${state.account})` : plan.name, ids: [config.id] });
  }
  if (!plans.size) return '';
  const rows = [...plans.values()].sort((a, b) => b.plan.reports - a.plan.reports).map(({ plan, name, ids }) => {
    const reached = plan.reached && !(Date.parse(plan.reached.opensAt) <= now) ? plan.reached : null;
    const windows = live(plan.windows, now);
    if (reached && !windows.some((w) => w.label === reached.label)) windows.unshift({ label: reached.label, used: 100, resetsAt: reached.opensAt });
    const cells = windows.map((w) => {
      const near = w.used >= NEARLY_FULL ? ' is-warn' : '';
      const name = limitName(w.label), time = resetTime(w.resetsAt, now);
      const label = name ? `${name[0].toUpperCase()}${name.slice(1)}` : t('Limit');
      return `<div class="spend-budget-cell">
        <div class="spend-budget-head"><span class="mono-meta">${escHtml(time ? t('{limit}, resets {time}', { limit: label, time }) : label)}</span><span class="mono-meta spend-limit-status${near}">${Number(w.used)}%</span></div>
        <progress class="usage-meter${near}" value="${Number(w.used)}" max="100" aria-label="${escHtml(t('{name}: {limit} limit used', { name, limit: label }))}"></progress>
      </div>`;
    }).join('') || `<span class="mono-meta">${plan.reports ? t('Appears after its next turn') : t('Not reported by {name}', { name: escHtml(plan.name) })}</span>`;
    return `<tr><td><strong>${escHtml(name)}</strong> <span class="mono-meta">${ids.map((id) => `@${escHtml(id)}`).join(', ')}${plan.at && windows.length ? ` · ${t('read {time}', { time: escHtml(clockTime(plan.at, now)) })}` : ''}</span></td><td>${cells}</td></tr>`;
  }).join('');
  return `<div class="spend-breakdown"><section class="spend-section plan-section"><h3 class="spend-section-title">${t('Plan limits')}</h3>
    <div class="spend-table-wrap"><table class="spend-table"><thead><tr><th scope="col">${t('Subscription')}</th><th scope="col">${t('Used')}</th></tr></thead><tbody>${rows}</tbody></table></div></section></div>`;
}
