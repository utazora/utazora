// How much of a plan is left, and what happens at a limit, in words. The hub reads the numbers from the CLIs (src/runners/plan-limits.mjs).
import { escHtml } from './markdown.js';

const HOUR = 3_600_000;
const NEARLY_FULL = 80;

/** "14:20" today, "Thu 14:20" this week, "Sun 3 Jan 14:20" later. In the time zone of the person who looks. */
export function clockTime(iso, now = Date.now()) {
  const at = new Date(iso || NaN);
  if (Number.isNaN(at.getTime())) return '';
  const day = at.toDateString() === new Date(now).toDateString() ? {}
    : Math.abs(at - now) < 6 * 24 * HOUR ? { weekday: 'short' } : { weekday: 'short', day: 'numeric', month: 'short' };
  return at.toLocaleString([], { ...day, hour: '2-digit', minute: '2-digit', hour12: false });
}

export function timeLeft(ms) {
  const min = Math.ceil(ms / 60_000);
  if (min <= 1) return 'less than a minute';
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${Math.floor(h / 24)} d${h % 24 ? ` ${h % 24} h` : ''}`;
}

const resets = (iso, now) => (Date.parse(iso) > now ? `, resets ${clockTime(iso, now)}` : '');
const live = (windows, now) => (windows || []).filter((w) => !w.resetsAt || Date.parse(w.resetsAt) > now);
const isWhole = (w) => ['five_hour', 'seven_day'].includes(w.id);

/** The words for one plan: the limit that matters most, and the others beside it. Null while there is no number to show. */
export function planReading(plan, now = Date.now()) {
  if (!plan) return null;
  const windows = live(plan.windows, now);
  // The limit of a single model only matters once it is nearly used up.
  const shown = windows.some(isWhole) ? windows.filter((w) => isWhole(w) || w.used >= NEARLY_FULL) : windows;
  const reached = plan.reached && !(Date.parse(plan.reached.opensAt) <= now) ? plan.reached : null;
  if (reached) return { used: 100, near: true, text: `${reached.label ? `${reached.label} limit` : 'Limit'} used up${resets(reached.opensAt, now)}`, rest: [] };
  if (!shown.length) return null;
  const [first, ...others] = shown;
  return {
    used: first.used, near: first.used >= NEARLY_FULL,
    text: `${first.used}% of your ${first.label} limit used${resets(first.resetsAt, now)}`,
    rest: others.map((w) => ({ near: w.used >= NEARLY_FULL, text: `${w.label} ${w.used}%${w.used >= NEARLY_FULL ? resets(w.resetsAt, now) : ''}` })),
  };
}

/** One small line beside the AI that gets the message. With several of them, only the plans that are nearly used up. */
export function renderPlanLines(ids, managed, now = Date.now()) {
  return ids.map((id) => {
    const plan = managed[id]?.state?.plan_limits;
    const r = planReading(plan, now);
    if (!r) return '';
    let parts = [{ near: r.near, text: r.text }, ...r.rest];
    if (ids.length > 1) parts = parts.filter((x) => x.near).map((x, i) => (i ? x : { near: true, text: `@${id}: ${x.text.replace(' of your ', ' of its ')}` }));
    if (!parts.length) return '';
    return `<span class="plan-line" title="${escHtml(`Reported by ${plan.name}${plan.at ? ` at ${clockTime(plan.at, now)}` : ''}`)}">` +
      `<progress class="usage-meter${r.near ? ' is-warn' : ''}" aria-hidden="true" max="100" value="${Number(r.used)}"></progress>` +
      `<span>${parts.map((x) => (x.near ? `<span class="is-near">${escHtml(x.text)}</span>` : escHtml(x.text))).join(' · ')}</span></span>`;
  }).filter(Boolean).slice(0, 3).join('');
}

/** Below a message that says a limit was hit: when the turn goes on, and the ways out. Empty once nothing waits. */
export function renderLimitWait(seq, plan, now = Date.now()) {
  const wait = plan?.waits?.find((w) => w.notice === Number(seq));
  if (!wait) return '';
  const opens = Date.parse(wait.opensAt) || 0, starts = Date.parse(wait.startAt) || 0;
  const when = opens > now ? `Resets ${clockTime(wait.opensAt, now)}.` : opens ? 'The limit has reset.' : `${plan.name} did not say when it resets.`;
  const waiting = wait.status === 'waiting';
  const goes = wait.messages > 1 ? `${wait.messages} messages continue by themselves` : 'Continues by itself';
  const text = waiting ? `${opens > now ? `${when} ` : ''}${goes} ${starts > now ? `in ${timeLeft(starts - now)}` : 'as soon as possible'}.` : when;
  const act = (action, label) => `<button type="button" class="btn-secondary btn-xs" data-limit-wait="${escHtml(wait.id)}" data-limit-act="${action}">${label}</button>`;
  return `<span class="limit-wait-text">${escHtml(text)}</span>` +
    `${waiting ? act('cancel', 'Cancel') : act('go', opens > now ? 'Continue then' : opens ? 'Continue' : 'Try again')}` +
    `<button type="button" class="btn-secondary btn-xs" data-recover-thread="${Number(seq)}">Hand off</button>`;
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
      const label = w.label ? `${w.label[0].toUpperCase()}${w.label.slice(1)}` : 'Limit';
      return `<div class="spend-budget-cell">
        <div class="spend-budget-head"><span class="mono-meta">${escHtml(label + resets(w.resetsAt, now))}</span><span class="mono-meta spend-limit-status${near}">${Number(w.used)}%</span></div>
        <progress class="usage-meter${near}" value="${Number(w.used)}" max="100" aria-label="${escHtml(`${name}: ${label} limit used`)}"></progress>
      </div>`;
    }).join('') || `<span class="mono-meta">${plan.reports ? 'Appears after its next turn' : `Not reported by ${escHtml(plan.name)}`}</span>`;
    return `<tr><td><strong>${escHtml(name)}</strong> <span class="mono-meta">${ids.map((id) => `@${escHtml(id)}`).join(', ')}${plan.at && windows.length ? ` · read ${escHtml(clockTime(plan.at, now))}` : ''}</span></td><td>${cells}</td></tr>`;
  }).join('');
  return `<div class="spend-breakdown"><section class="spend-section plan-section"><h3 class="spend-section-title">Plan limits</h3>
    <div class="spend-table-wrap"><table class="spend-table"><thead><tr><th scope="col">Plan</th><th scope="col">Used</th></tr></thead><tbody>${rows}</tbody></table></div></section></div>`;
}
