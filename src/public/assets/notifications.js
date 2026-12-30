// Opt-in desktop notifications (off by default; never includes message body text).
import { t } from './i18n.js';
import { asksYou } from './views.js';

const STORAGE_KEY = 'ahub_desktop_notify';

export const isDesktopNotifyEnabled = () => { try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; } };
export const setDesktopNotifyEnabled = (on) => { try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0'); } catch { /* ignore */ } };
export const shouldNotifyDesktop = ({ enabled, permission, hidden, focused }) =>
  Boolean(enabled && permission === 'granted' && (hidden || focused === false));

const seqPart = (p) => { const s = Number(p.seq || 0); return [s ? ` (#${s})` : '', s || Date.now()]; };
const FORMATTERS = {
  owner_mention: (p) => {
    const [tail, id] = seqPart(p);
    return [t('You were mentioned'), t('@{agent} mentioned you in #{room}', { agent: p.sender || 'agent', room: `${p.channel || 'general'}${tail}` }), `owner-mention-${id}`];
  },
  approval: (p) => {
    const agent = p.agent_id || 'agent', tag = `approval-${p.id || Date.now()}`;
    if (asksYou(p)) return [t('A question for you'), t('{app} is waiting for you', { app: `@${agent}` }), tag];
    return [t('Approval needed'), p.tool_name === 'ExitPlanMode' ? t('{name} has a plan for you to approve', { name: `@${agent}` }) : t('@{agent} is waiting to run {tool}', { agent, tool: p.tool_name || 'tool' }), tag];
  },
  open_session: (p) => [p.kind === 'question' ? t('A question for you') : t('Approval needed'),
    p.folder ? t('{app} is waiting in {folder}', { app: p.app, folder: p.folder }) : t('{app} is waiting for you', { app: p.app }), `open-session-${p.id}`],
  desktop_approval: (p) => [t('Desktop approval needed'), t('@{agent} is waiting to use your desktop ({action})', { agent: p.agent, action: p.action }), `desktop-approval-${p.id}`],
  relay: (p) => [t('Relay waiting for approval'), t('@{from} → @{to} in #{room}', { from: p.from_agent, to: p.target_agent, room: p.channel }), `relay-${p.id}`],
  paused: (p) => [t('Agent paused'), t('@{agent} is on hold in #{room} after {n} agent-to-agent messages in a row', { agent: p.target, room: p.channel, n: p.maxHops }), `paused-${p.channel}-${p.target}`],
  proposal: (p) => {
    const [tail, id] = seqPart(p);
    return [t('Proposal waiting for you'), t('@{agent} asks for a decision in #{room}', { agent: p.sender || 'agent', room: `${p.channel || 'general'}${tail}` }), `proposal-${id}`];
  },
  budget: (p) => {
    const agent = String(p.agent_id || p.agent || 'agent');
    const cap = Number(p.max_budget_usd ?? p.maxBudgetUsd ?? 0);
    return [t('Agent paused'), cap > 0
      ? t('@{agent} reached its spending cap ({cap})', { agent, cap: `$${cap.toFixed(2)}` })
      : t('@{agent} reached its spending cap', { agent }), `budget-${agent}-${Date.now()}`];
  },
  run_error: (p) => [t('Agent run failed'), t('@{agent} ended with an error', { agent: p.agent || 'agent' }), `run-error-${p.run_id || Date.now()}`],
};

export function formatDesktopNotification(kind, payload = {}) {
  if (!Object.hasOwn(FORMATTERS, kind)) return null;
  const [title, body, tag] = FORMATTERS[kind](payload);
  return { title: `Utazora · ${title}`, body, tag };
}

export function sendDesktopNotification(kind, payload, onClick = null) {
  if (typeof Notification === 'undefined') return false;
  const ok = shouldNotifyDesktop({
    enabled: isDesktopNotifyEnabled(),
    permission: Notification.permission,
    hidden: typeof document !== 'undefined' ? document.visibilityState !== 'visible' : true,
    focused: typeof document !== 'undefined' && typeof document.hasFocus === 'function' ? document.hasFocus() : false,
  });
  const note = ok ? formatDesktopNotification(kind, payload) : null;
  if (!note) return false;
  try {
    const n = new Notification(note.title, { body: note.body, tag: note.tag, icon: '/assets/app-icon-192.png' });
    n.onclick = () => { try { window.focus(); } catch { /* ignore */ } onClick?.(); n.close(); };
    return true;
  } catch { return false; }
}

export async function toggleDesktopNotifications() {
  if (typeof Notification === 'undefined') return { enabled: false, message: t('Desktop notifications are not supported in this browser.') };
  if (isDesktopNotifyEnabled()) { setDesktopNotifyEnabled(false); return { enabled: false, message: t('Desktop notifications are off') }; }
  const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  const enabled = perm === 'granted';
  setDesktopNotifyEnabled(enabled);
  return { enabled, message: enabled ? t('Desktop notifications are on') : t('This browser did not allow notifications.') };
}
