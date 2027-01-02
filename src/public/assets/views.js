import { joined, language, t, tn } from './i18n.js';
import { accountApps, accountMark } from './accounts.js';
import { contextReading } from './context-usage.js';
import { highlightDiff } from './highlight.js';
import { emblemFor, iconSvg } from './icons.js';
import { MAX_SCREENSHOTS, screenshotUrl } from './chat-images.js';
import { escHtml, previewText, renderMarkdown } from './markdown.js';
import { agentContext, agentHueClass } from './mentions.js';
import { renderLimitWait } from './plan-limits.js';
import { renderWorkRow } from './pull-row.js';
import { openSessionItem, wantsHtml } from './open-sessions-ui.js';
import { wantsOf } from './wants.js';
import { outsideIdentity, renderAnswerState, senderHandle } from './outside-ui.js';
import { aboutOf, isUnclear, renderAsked, renderCheck, renderVerdict, withoutVerdict } from './check-ui.js';
import { ONBOARDING_STARTERS } from './starters.js';
import {
  findUnansweredWakeTargets,
  formatLeaseExpiry,
  getAgentChannelMembership,
  getBlindRound,
  getChannelDraft,
  getCompareTargets,
  hearsWhen,
  isAgentInChannelRoom,
  isChannelMuted,
  normalizeChannelRoster,
  shortName,
} from './ux.js';

// Shared local micro-helpers (strict CSP: zero inline styles or event handlers).
export const plural = (n, s, p = `${s}s`) => tn(n, `{n} ${s}`, `{n} ${p}`);
/** The locale for dates and times: that of the browser in English, else that of the language the app is in. */
export const clockLocale = () => (language === 'en' ? [] : language);
/** "A, B and C", in the language of the app. */
export const joinNames = (names, type = 'conjunction') => new Intl.ListFormat(language === 'en' ? 'en-GB' : language, { type }).format(names);
const toSet = (v) => (v instanceof Set ? v : new Set(Array.isArray(v) ? v : []));
const firstArray = (...vals) => vals.find(Array.isArray) || [];
const cleanHandle = (raw, fallback = 'claude') =>
  String(raw || fallback).trim().toLowerCase().replace(/^@/, '').replace(/[^a-z0-9_-]/g, '') || fallback;
const pill = (text, cls = '', attrs = '') =>
  `<span class="tag-pill${cls ? ` ${cls}` : ''}"${attrs}>${escHtml(text)}</span>`;
/** What the hub stores as a code (a kind, a state, a severity), in words. Anything else stays as it was written. */
const CODES = new Map(Object.entries({
  handoff: t('handoff'), decision: t('decision'), alert: t('alert'), status: t('status'), proposal: t('proposal'), claim: t('claim'), verdict: t('verdict'), card: t('card'),
  note: t('note'), bug: t('bug'), finding: t('finding'), artifact: t('artifact'), snippet: t('snippet'),
  urgent: t('urgent'), critical: t('critical'), high: t('high'), medium: t('medium'), low: t('low'), info: t('info'),
  active: t('active'), done: t('done'), released: t('released'), blocked: t('blocked'), pending: t('pending'),
  approved: t('approved'), 'changes requested': t('changes requested'), rejected: t('rejected'),
  open: t('open'), draft: t('draft'), valid: t('valid'), submitted: t('submitted'), resolved: t('resolved'), held: t('held'),
  'known issue': t('known issue'), duplicate: t('duplicate'), closed: t('closed'), verified: t('verified'), filed: t('filed'),
  online: t('online'), offline: t('offline'), idle: t('idle'), working: t('working'), waiting: t('waiting'), listening: t('ready'),
}));
const codeText = (code) => CODES.get(String(code)) || String(code);
const btn = (cls, attrs, html) => `<button type="button" class="${cls}"${attrs ? ` ${attrs}` : ''}>${html}</button>`;
const menuItem = (show, attrs, label, cls = '') => (show ? `<button type="button" role="menuitem"${cls ? ` class="${cls}"` : ''} ${attrs}>${label}</button>` : '');
const MENU_SEP = '<div class="channel-menu-sep" role="separator"></div>';
const emptyBox = (title, body, { cls = '', action = '', icon = '' } = {}) =>
  `<div class="empty-state${cls ? ` ${cls}` : ''}">${icon}<h3>${title}</h3><p>${body}</p>${action ? `<div class="empty-state-actions">${action}</div>` : ''}</div>`;
const entryRow = ({ cls = '', attrs = '', headLeft, headRight = '', body = '', footLeft = '', footRight = '' }) =>
  `<article class="entry-row${cls ? ` ${cls}` : ''}"${attrs}>
    <div class="entry-head"><div class="entry-title-group">${headLeft}</div>${headRight ? `<div class="entry-badges">${headRight}</div>` : ''}</div>
    ${body ? `<div class="entry-body">${body}</div>` : ''}
    ${footLeft || footRight ? `<div class="entry-foot">${footLeft ? `<div class="entry-meta-items">${footLeft}</div>` : ''}${footRight ? `<div class="entry-actions">${footRight}</div>` : ''}</div>` : ''}
  </article>`;
const pathsRow = (paths) =>
  paths.length ? `<div class="scope-paths-row">${paths.map((p) => `<code class="scope-path-chip">${escHtml(p)}</code>`).join('')}</div>` : '';
export function formatDur(ms) {
  if (ms < 1000) return t('{n}ms', { n: Math.round(ms) });
  if (ms < 60_000) return t('{n}s', { n: (ms / 1000).toFixed(1) });
  const sec = Math.round(ms / 1000), min = Math.floor(sec / 60);
  return min < 60 ? t('{m}m {s}s', { m: min, s: sec % 60 }) : t('{h}h {m}m', { h: Math.floor(min / 60), m: min % 60 });
}
const hasRunMetaData = (meta) =>
  Boolean(meta && ((meta.managed && meta.run_id) || (Array.isArray(meta.timeline) && meta.timeline.length > 0) || meta.thinking || meta.thinking_summary));
const reachMapOf = (reachability) =>
  new Map((Array.isArray(reachability?.agents) ? reachability.agents : []).filter((r) => r?.id).map((r) => [String(r.id).toLowerCase(), r]));
const mapGet = (m, k) => (m instanceof Map ? m.get(k) : m?.[k]);

export { agentHueClass };

/** When an unanswered request gets turned down, with the weekday if that is not today. */
export function approvalDeadline(expiresAt, nowMs = Date.now()) {
  const at = new Date(expiresAt || NaN);
  if (Number.isNaN(at.getTime())) return '';
  const day = at.toDateString() === new Date(nowMs).toDateString() ? {} : { weekday: 'short' };
  const time = at.toLocaleTimeString(clockLocale(), { ...day, hour: '2-digit', minute: '2-digit', hour12: false });
  return `<span class="mono-meta approval-deadline" title="${t('Denied automatically if nobody answers by then')}">${t('Expires {time}', { time: escHtml(time) })}</span>`;
}

export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString(clockLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function formatRelativeTime(iso) {
  if (!iso) return t('never');
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return iso;
  const s = Math.floor((Date.now() - ms) / 1000);
  if (s <= -86400) return t('in {n}d', { n: Math.round(-s / 86400) });
  if (s <= -3600) return t('in {n}h', { n: Math.round(-s / 3600) });
  if (s <= -60) return t('in {n}m', { n: Math.round(-s / 60) });
  if (s < 60) return t('just now');
  if (s < 3600) return t('{n}m ago', { n: Math.floor(s / 60) });
  if (s < 86400) return t('{n}h ago', { n: Math.floor(s / 3600) });
  return t('{n}d ago', { n: Math.floor(s / 86400) });
}

export function formatDateLabel(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const ds = d.toDateString();
  if (ds === new Date().toDateString()) return t('Today');
  if (ds === new Date(Date.now() - 86400000).toDateString()) return t('Yesterday');
  return d.toLocaleDateString(clockLocale(), { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Only the owner can answer. Everybody else sees that it waits, not that it waits for them. */
export const waitingLabel = () => (globalThis.document?.documentElement?.dataset?.actorRole === 'teammate' ? t('Waiting') : t('Waiting for you'));

const ATTN_TITLES = {
  running: t('Agent running'),
  done: t('Completed reply unread'),
  error: t('Error or budget cap reached'),
};

const QUIET_NEW_GRACE_MS = 5 * 60 * 1000;

function isQuietEmptyChannel(c, { state, wsId, attnMap, hasChildren }) {
  if (!c || c.archived || isGeneralChannel(c) || c.kind === 'temp' || hasChildren) return false;
  if (Number(c.message_count || 0) > 0) return false;
  if (state.view === 'chat' && state.channel === c.name) return false;
  if ((state.unreadByChannel?.[c.name] || 0) > 0) return false;
  if (getChannelDraft(state.drafts, c.name, wsId).trim()) return false;
  if (mapGet(attnMap, c.name)) return false;
  if (c.created_at) {
    const createdMs = Date.parse(c.created_at);
    if (Number.isFinite(createdMs) && Date.now() - createdMs < QUIET_NEW_GRACE_MS) return false;
  }
  return true;
}

export function partitionSidebarChannels(wsChannels, state = {}) {
  const wsId = state.workspaceId || 'default';
  const pinnedSet = toSet(state.pinnedChannels);
  const attnMap = state.channelAttention || {};
  const { pinned, unpinned, archived } = partitionChannelsByPinned(wsChannels, pinnedSet);
  const general = pinned.filter(isGeneralChannel);
  const customPinned = pinned.filter((c) => !isGeneralChannel(c));

  const activeByName = new Map();
  for (const c of [...general, ...customPinned, ...unpinned]) activeByName.set(c.name, c);

  // Build parent -> child sub-thread buckets for unpinned channels whose parent is an active channel.
  const childrenByParent = new Map();
  const childNames = new Set();
  for (const c of unpinned) {
    const pName = String(c.parent_channel || '').trim();
    if (!pName || pName === c.name || !activeByName.has(pName)) continue;
    // Avoid nesting under another nested temp child; attach to nearest top-level ancestor.
    let topParent = pName;
    const seen = new Set([c.name]);
    for (let hops = 0; hops < 8; hops++) {
      const parentObj = activeByName.get(topParent);
      if (!parentObj) break;
      const up = String(parentObj.parent_channel || '').trim();
      if (!up || seen.has(up) || !activeByName.has(up)) break;
      seen.add(topParent);
      topParent = up;
    }
    if (!childrenByParent.has(topParent)) childrenByParent.set(topParent, []);
    childrenByParent.get(topParent).push(c);
    childNames.add(c.name);
  }

  const mainActive = [];
  const standaloneTemp = [];
  const quietEmpty = [];
  for (const c of unpinned) {
    if (childNames.has(c.name)) continue;
    const hasChildren = (childrenByParent.get(c.name)?.length || 0) > 0;
    if (c.kind === 'temp') standaloneTemp.push(c);
    else if (isQuietEmptyChannel(c, { state, wsId, attnMap, hasChildren })) quietEmpty.push(c);
    else mainActive.push(c);
  }

  return { general, customPinned, mainActive, standaloneTemp, quietEmpty, childrenByParent, archived };
}

export function renderChannelList(state) {
  const wsId = state.workspaceId || 'default';
  const wsChannels = (state.channels || []).filter((c) => (c.workspace_id || 'default') === wsId);
  const wsNames = new Set(wsChannels.map((c) => c.name));
  const mutedSet = toSet(state.mutedChannels);
  const totalUnreadAll = Object.entries(state.unreadByChannel || {}).reduce(
    (sum, [ch, n]) => (!wsNames.has(ch) || isChannelMuted(mutedSet, ch, wsId) ? sum : sum + (Number(n) || 0)),
    0,
  );
  const allActive = state.view === 'chat' && state.channel === 'all';

  const allRow = `<button type="button" class="channel-btn ${allActive ? 'active' : ''}" data-ch="all">
    <span class="channel-name-wrap"><span class="channel-prefix">*</span><span class="channel-label">${t('All rooms')}</span></span>
    <span class="channel-meta">${totalUnreadAll > 0 && !allActive ? `<span class="channel-unread">${totalUnreadAll}</span>` : ''}</span>
  </button>`;

  const attnMap = state.channelAttention || {};
  const wtMap = state.channelWorktrees || {};

  const row = (c, { isPinned = false, isSubthread = false } = {}) => {
    const isActive = state.view === 'chat' && state.channel === c.name;
    const unread = state.unreadByChannel?.[c.name] || 0;
    const hasDraft = Boolean(getChannelDraft(state.drafts, c.name, wsId).trim());
    const isMuted = isChannelMuted(mutedSet, c.name, wsId);
    const label = c.display_name || c.name;
    const attn = mapGet(attnMap, c.name), attnTitle = attn === 'approval' ? waitingLabel() : ATTN_TITLES[attn];
    const chWt = mapGet(wtMap, c.name);
    const isTemp = c.kind === 'temp' && !isGeneralChannel(c);
    const prefix = isSubthread ? '<span class="channel-prefix channel-sub-prefix" aria-hidden="true">↳</span>'
      : isTemp ? `<span class="channel-prefix channel-temp-prefix" aria-hidden="true">${iconSvg('gitBranch')}</span>`
      : '<span class="channel-prefix">#</span>';
    const mergedTag = c.archived && c.merged_into
      ? `<span class="channel-merged-tag" title="${t('Pulled back into {room}', { room: `#${escHtml(c.merged_into)}` })}">${t('pulled back')}</span>`
      : '';
    return `<div class="channel-row${c.archived ? ' archived' : ''}${isMuted ? ' is-muted' : ''}${isPinned ? ' is-pinned' : ''}${isTemp ? ' is-temp' : ''}${isSubthread ? ' is-subthread' : ''}${attn ? ` has-attn-${escHtml(attn)}` : ''}${state.sideRooms?.includes(c.name) ? ' is-beside' : ''}">
      <button type="button" class="channel-btn ${isActive ? 'active' : ''}" data-ch="${escHtml(c.name)}" title="${escHtml(c.topic || label)}${isTemp ? ` ${t('(sub-thread)')}` : ''}${isMuted ? ` ${t('(muted)')}` : ''}">
        <span class="channel-name-wrap">
          ${attnTitle ? `<span class="attn-ring attn-${escHtml(attn)}" title="${escHtml(attnTitle)}" aria-label="${escHtml(attnTitle)}"></span>` : ''}
          ${prefix}<span class="channel-label">${escHtml(label)}</span>
          ${isPinned && !isGeneralChannel(c) ? `<span class="channel-pin-mark" title="${t('Pinned room')}" aria-label="${t('Pinned')}">${iconSvg('pin')}</span>` : ''}
          ${mergedTag}
          ${chWt?.branch ? `<span class="channel-wt-tag mono-meta" data-dev-only="1" title="${t('Works in worktree {branch}', { branch: escHtml(chWt.branch) })}">${iconSvg('gitBranch')}<span>${escHtml(chWt.branch)}</span></span>` : ''}
          ${hasDraft ? `<span class="channel-draft-dot" title="${t('Unsent draft')}" aria-label="${t('Unsent draft')}"></span>` : ''}
          ${isMuted ? `<span class="channel-muted-tag" title="${t('Muted. Direct @mentions still notify you.')}" aria-label="${t('Muted')}">${t('muted')}</span>` : ''}
        </span>
        <span class="channel-meta">${unread > 0 && !isActive ? `<span class="channel-unread">${unread}</span>` : ''}</span>
      </button>
      <button type="button" class="channel-more" data-ch-menu="${escHtml(c.name)}" aria-label="${t('Actions for {name}', { name: `#${escHtml(label)}` })}" title="${t('More actions')}">⋯</button>
    </div>`;
  };

  const { general, customPinned, mainActive, standaloneTemp, quietEmpty, childrenByParent, archived } = partitionSidebarChannels(wsChannels, state);

  const subOpenMap = state.subthreadsOpen instanceof Map ? state.subthreadsOpen : new Map(Object.entries(state.subthreadsOpen || {}));
  const renderWithChildren = (c, opts = {}) => {
    const kids = childrenByParent.get(c.name) || [];
    if (!kids.length) return row(c, opts);
    const hasActiveKid = state.view === 'chat' && kids.some((k) => k.name === state.channel);
    const subUnread = kids.reduce((s, k) => s + (isChannelMuted(mutedSet, k.name, wsId) ? 0 : (state.unreadByChannel?.[k.name] || 0)), 0);
    const explicit = subOpenMap.has(c.name) ? subOpenMap.get(c.name) : null;
    const isOpen = explicit !== null ? Boolean(explicit) : (hasActiveKid || subUnread > 0 || kids.length <= 3);
    const kidsHtml = kids.map((k) => row(k, { isSubthread: true })).join('');
    return `${row(c, opts)}<details class="channel-subthreads-group" data-subthreads-of="${escHtml(c.name)}"${isOpen ? ' open' : ''}>
      <summary class="channel-subthreads-summary">
        <span class="channel-subthreads-title">${iconSvg('gitBranch')}<span>${plural(kids.length, 'sub-thread')}</span></span>
        ${subUnread > 0 ? `<span class="channel-unread">${subUnread}</span>` : ''}
      </summary>
      <div class="channel-subthreads-list">${kidsHtml}</div>
    </details>`;
  };

  const hasLowerChannels = mainActive.length > 0 || standaloneTemp.length > 0 || quietEmpty.length > 0;
  const pinnedGroup = customPinned.length
    ? `<details class="channel-group channel-pinned-group" id="pinnedChannels"${state.pinnedGroupOpen !== false ? ' open' : ''}>
        <summary class="channel-group-summary"><span class="channel-group-title">${iconSvg('pin')}<span>${t('Pinned')}</span></span><span class="channel-group-count mono-meta">${customPinned.length}</span></summary>
        <div class="channel-group-list">${customPinned.map((c) => renderWithChildren(c, { isPinned: true })).join('')}</div>
      </details>${hasLowerChannels ? `<div class="channel-group-divider" aria-hidden="true"><span>${t('Rooms')}</span></div>` : ''}`
    : '';

  const tempHasActive = state.view === 'chat' && standaloneTemp.some((c) => c.name === state.channel);
  const tempOpen = state.tempGroupOpen === true || tempHasActive;
  const tempUnread = standaloneTemp.reduce((s, c) => s + (isChannelMuted(mutedSet, c.name, wsId) ? 0 : (state.unreadByChannel?.[c.name] || 0)), 0);
  const tempBlock = standaloneTemp.length
    ? `<details class="channel-group channel-temp-group" id="tempChannels"${tempOpen ? ' open' : ''}>
        <summary class="channel-group-summary"><span class="channel-group-title">${iconSvg('gitBranch')}<span>${t('Sub-threads')}</span></span><span class="channel-group-meta">${tempUnread > 0 ? `<span class="channel-unread">${tempUnread}</span>` : ''}<span class="channel-group-count mono-meta">${standaloneTemp.length}</span></span></summary>
        <div class="channel-group-list">${standaloneTemp.map((c) => renderWithChildren(c)).join('')}</div>
      </details>`
    : '';

  const quietBlock = quietEmpty.length
    ? `<details class="channel-group channel-quiet-group" id="quietChannels"${state.quietGroupOpen ? ' open' : ''}>
        <summary class="channel-group-summary"><span class="channel-group-title"><span>${t('Empty rooms')}</span></span><span class="channel-group-count mono-meta">${quietEmpty.length}</span></summary>
        <div class="channel-group-list">${quietEmpty.map((c) => row(c)).join('')}<button type="button" class="channel-btn" data-open-tidy="1" data-owner-only="1"><span class="channel-name-wrap"><span class="channel-prefix channel-temp-prefix" aria-hidden="true">${iconSvg('archive')}</span><span class="channel-label">${t('Tidy rooms…')}</span></span></button></div>
      </details>`
    : '';

  const archivedBlock = archived.length
    ? `<details class="channel-archived" id="archivedChannels"${state.archivedOpen ? ' open' : ''}><summary>${t('Archived ({n})', { n: archived.length })}</summary>${archived.map((c) => row(c)).join('')}</details>`
    : '';

  return allRow + general.map((c) => renderWithChildren(c)).join('') + pinnedGroup + mainActive.map((c) => renderWithChildren(c)).join('') + tempBlock + quietBlock + archivedBlock;
}

export function renderSubthreadBanner(channel, allChannels = []) {
  if (!channel || isGeneralChannel(channel)) return '';
  const chByName = new Map((allChannels || []).map((c) => [c.name, c]));
  const wsId = channel.workspace_id || 'default';
  const defGen = wsId === 'default' ? 'general' : `${wsId}__general`;
  const labelOf = (name) => {
    const obj = chByName.get(name);
    if (obj) return obj.display_name || obj.name;
    return wsId !== 'default' && name.startsWith(`${wsId}__`) ? name.slice(wsId.length + 2) : name;
  };

  if (channel.archived && channel.merged_into) {
    const targetLabel = labelOf(channel.merged_into);
    const jumpSeqBtn = channel.merged_seq
      ? `<button type="button" class="btn-secondary btn-xs" data-subthread-jump-ch="${escHtml(channel.merged_into)}" data-subthread-jump-seq="${Number(channel.merged_seq)}">${t('Go to the summary')}</button>`
      : `<button type="button" class="btn-secondary btn-xs" data-subthread-jump-ch="${escHtml(channel.merged_into)}">${t('Go to {room}', { room: `#${escHtml(targetLabel)}` })}</button>`;
    return `<div class="subthread-bar-inner is-merged">
      <div class="subthread-bar-copy">
        <span class="subthread-bar-icon">${iconSvg('gitMerge')}</span>
        <span>${t('Pulled back into {room}', { room: `<strong>#${escHtml(targetLabel)}</strong>` })} · ${t('read-only')}</span>
      </div>
      <div class="subthread-bar-actions">${jumpSeqBtn}</div>
    </div>`;
  }

  const isTemp = channel.kind === 'temp';
  const parentName = channel.parent_channel || '';
  if (!isTemp && !parentName) return '';
  if (channel.archived) return '';

  const targetName = parentName && chByName.get(parentName) && !chByName.get(parentName).archived ? parentName : defGen;
  const targetLabel = labelOf(targetName);
  const parentLink = parentName
    ? `<button type="button" class="subthread-parent-link" data-subthread-jump-ch="${escHtml(parentName)}">#${escHtml(labelOf(parentName))}</button>`
    : '';
  return `<div class="subthread-bar-inner is-temp">
    <div class="subthread-bar-copy">
      <span class="subthread-bar-icon">${iconSvg('gitBranch')}</span>
      <span>${parentLink ? t('Sub-thread of {room}', { room: parentLink }) : t('Sub-thread')}</span>
    </div>
    <div class="subthread-bar-actions">
      <button type="button" class="btn-primary btn-xs subthread-pull-btn" data-open-merge-back="${escHtml(channel.name)}">${iconSvg('gitMerge')}<span>${t('Pull back to {room}', { room: `#${escHtml(targetLabel)}` })}</span></button>
      <button type="button" class="btn-secondary btn-xs" data-promote-channel="${escHtml(channel.name)}" data-owner-only="1">${t('Make it a main room')}</button>
    </div>
  </div>`;
}

export function renderTidyChannelsBody(channels = [], workspaceId = 'default') {
  const wsId = workspaceId || 'default';
  const wsActive = (channels || []).filter((c) => (c.workspace_id || 'default') === wsId && !c.archived && !isGeneralChannel(c));
  const defGen = wsId === 'default' ? 'general' : `${wsId}__general`;
  const mainTargets = (channels || []).filter((c) => (c.workspace_id || 'default') === wsId && !c.archived && c.kind !== 'temp');
  const emptyRooms = wsActive.filter((c) => Number(c.message_count || 0) === 0);
  const sorted = [...wsActive].sort((a, b) => Number(a.message_count || 0) - Number(b.message_count || 0) || (a.display_name || a.name).localeCompare(b.display_name || b.name));

  const mainCount = wsActive.filter((c) => c.kind !== 'temp').length;
  const tempCount = wsActive.filter((c) => c.kind === 'temp').length;

  const emptySection = emptyRooms.length
    ? `<div class="tidy-empty-card">
        <div class="tidy-empty-copy">
          <strong>${plural(emptyRooms.length, 'empty room')}</strong>
          <span class="mono-meta">${emptyRooms.map((c) => `#${escHtml(c.display_name || c.name)}`).join(', ')}</span>
        </div>
        <button type="button" class="btn-secondary btn-xs" id="tidyArchiveEmptyBtn">${tn(emptyRooms.length, 'Archive it', 'Archive all {n}')}</button>
      </div>`
    : '';

  const targetOpts = (mainTargets.length ? mainTargets : [{ name: defGen, display_name: 'general' }])
    .map((c) => `<option value="${escHtml(c.name)}"${c.name === defGen ? ' selected' : ''}>#${escHtml(c.display_name || c.name)}</option>`)
    .join('');

  const listRows = sorted.length
    ? sorted.map((c) => {
        const lbl = c.display_name || c.name;
        const n = Number(c.message_count || 0);
        const isTemp = c.kind === 'temp';
        return `<label class="tidy-channel-item">
          <input type="checkbox" class="tidy-ch-check" value="${escHtml(c.name)}" />
          <span class="tidy-ch-name">#${escHtml(lbl)}</span>
          <span class="tidy-ch-kind${isTemp ? ' is-temp' : ''}">${isTemp ? t('Sub-thread') : t('Main room')}</span>
          <span class="tidy-ch-count mono-meta">${plural(n, 'message')}</span>
        </label>`;
      }).join('')
    : `<p class="modal-desc">${t('Nothing to tidy: {room} is the only room.', { room: '#general' })}</p>`;

  return `<div class="tidy-summary-bar mono-meta">${[plural(mainCount, 'room'), plural(tempCount, 'sub-thread'), t('{n} empty', { n: emptyRooms.length })].join(' · ')}</div>
    ${emptySection}
    ${sorted.length ? `<div class="tidy-section-head">
      <span class="tidy-section-title">${t('Choose rooms')}</span>
      <div class="tidy-select-links">
        <button type="button" class="btn-ghost-xs" data-tidy-select="small">${t('Main rooms up to 20 messages')}</button>
        <button type="button" class="btn-ghost-xs" data-tidy-select="all">${t('All')}</button>
        <button type="button" class="btn-ghost-xs" data-tidy-select="none">${t('None')}</button>
      </div>
    </div>
    <div class="tidy-channel-list">${listRows}</div>
    <div class="tidy-target-row">
      <label class="tidy-target-label" for="tidyTargetParent">${t('Main room')}</label>
      <select id="tidyTargetParent" class="field-select compact">${targetOpts}</select>
    </div>
    <div class="tidy-actions">
      <button type="button" class="btn-secondary btn-xs" id="tidyMoveTempBtn" disabled>${iconSvg('gitBranch')}<span>${t('Make sub-threads')}</span></button>
      <button type="button" class="btn-secondary btn-xs" id="tidyPullBackBtn" disabled>${iconSvg('gitMerge')}<span>${escHtml(t('Pull back & archive'))}</span></button>
      <button type="button" class="btn-primary btn-xs" id="tidyArchiveSelBtn" disabled>${iconSvg('archive')}<span>${t('Archive')}</span></button>
    </div>` : listRows}
    <p class="modal-desc tight tidy-footnote">${t('Nothing is deleted. Archived rooms stay searchable.')}</p>`;
}

export function avatar(agent, config, status, human) {
  const provider = config?.provider || agent.metadata?.provider;
  const emblem = agent.id === human || agent.metadata?.teammate ? 'person'
    : emblemFor(agent, provider === 'openai-compat' ? config?.preset : provider);
  return `<span class="agent-badge avatar-ring state-${escHtml(status)}" aria-hidden="true">${emblem ? iconSvg(emblem) : escHtml(agent.id.slice(0, 2))}</span>`;
}

const AUTH_PAUSED_LABEL = t('Needs sign-in');
const AUTH_PAUSED_TIP = t('It is not signed in. Sign in to its CLI, or check its API key in Agents, then ask it again.');

const isAgentAuthPaused = (agent, managedEntry, reach, avail) =>
  Boolean(managedEntry?.state?.auth_paused || agent?.metadata?.auth_paused || reach?.auth_paused || avail?.auth_paused);

function isAgentExternalApp(agent, managedEntry, reach, avail, defaultHuman = 'human') {
  const low = String(agent?.id || reach?.id || avail?.id || '').toLowerCase();
  if (!low || low === 'system' || low === String(defaultHuman || 'human').toLowerCase()) return false;
  if (reach?.external_app === true || avail?.external_app === true) return true;
  if (managedEntry || agent?.metadata?.managed === true || avail?.managed === true) return false;
  if (reach && !agent && (reach.cli_id || reach.managed_id)) return false;
  return Boolean(agent);
}

/** The one status of an agent, in People, on Board and Radar and in its details. A turn goes on after its agent was switched off, so it comes first. */
export function presence(agent, managed, reach = null, avail = null, run = managed?.run) {
  if (run) return run.status === 'running' ? 'working' : run.status;
  if (isAgentAuthPaused(agent, managed, reach, avail)) return 'auth_paused';
  if (managed?.state?.budget_paused || managed?.state?.status === 'budget_paused') return 'budget_paused';
  const status = managed?.state?.status || avail?.status || reach?.status || agent.status || 'offline';
  if (status === 'idle' && managed?.state?.last_error_kind === 'model_unavailable') return 'model_unavailable';
  if (status === 'running') return 'working';
  if (status === 'waiting') return 'listening';
  return status === 'idle' && managed?.config?.enabled && !managed.config.noChannels ? 'listening' : status;
}

const STATUS_LABELS = {
  budget_paused: t('Budget paused'),
  auth_paused: AUTH_PAUSED_LABEL,
  model_unavailable: t('Model unavailable'),
  disabled: t('Disabled'),
  queued: t('Queued'),
};

export const statusText = (status) => (status === 'awaiting_approval' ? waitingLabel() : STATUS_LABELS[status]) || CODES.get(status) || status;

export function rosterStatusLabel(status, uiMode = 'full') {
  if (['awaiting_approval', 'auth_paused', 'budget_paused', 'model_unavailable', 'disabled', 'queued'].includes(status)) return statusText(status);
  if (status === 'working' || status === 'running') return t('Working');
  if (status === 'offline') return t('Offline');
  if (uiMode === 'simple' || status === 'online') return t('Ready');
  if (status === 'listening' || status === 'waiting') return t('Ready');
  return status === 'idle' ? t('Idle') : statusText(status);
}

/** One name per tool, wherever it is shown. */
export const PROVIDER_NAMES = {
  claude: 'Claude Code', codex: 'Codex CLI', antigravity: 'Antigravity CLI', omp: 'Oh My Pi', acp: t('ACP Agent'),
  'openai-compat': t('API model'), qwen: 'Qwen Code', kimi: 'Kimi Code', codebuddy: 'CodeBuddy', qoder: 'Qoder CLI',
  iflow: 'iFlow CLI', grok: 'Grok CLI', opencode: 'OpenCode', 'gemini-cli': 'Gemini CLI',
};
/** One name per approval mode, wherever it is shown. */
export const APPROVAL_LABELS = {
  ask: t('Ask first'), auto_safe: t('Auto-Safe'), 'auto-edits': t('Auto-edit files'), auto: t('Provider decides'),
  plan: t('Plan first'), 'read-only': t('Read-only'), yolo: t('Timed full auto'),
};
export const HUB_TOOLS_TIP = t('Can read and post in rooms and use scopes, the ledger and memory.');
export const CHAT_ONLY_TIP = t('Can only answer in chat. It cannot use scopes, the ledger or memory.');
const BADGES = {
  managed: [t('Managed'), t('Runs inside Utazora')],
  external: [t('External'), t('Runs in its own app and connects over MCP')],
  api: ['API'],
  local: [t('Local')],
  room_tools: [t('Room tools'), HUB_TOOLS_TIP],
  chat_only: [t('Chat only'), CHAT_ONLY_TIP],
  tools: [t('Tools'), t('Has its own tools and can use Utazora')],
};

export function agentBadges(agent, config, human) {
  if (agent.id === human || agent.id === 'system') return '';
  if (!config && agent.metadata?.removed_at) return `<span class="tag-pill sev-high">${t('Removed')}</span>`;
  if (!config && agent.metadata?.retired_at) return `<span class="tag-pill">${t('Retired')}</span>`;
  const provider = config?.provider || agent.metadata?.provider;
  let origin = config || agent.metadata?.managed ? 'managed' : 'external';
  let capability = '';
  if (origin === 'managed' && provider === 'openai-compat') {
    origin = 'api';
    try {
      if (['localhost', '127.0.0.1', '[::1]'].includes(new URL(config?.baseUrl).hostname)) origin = 'local';
    } catch { /* Unconfigured endpoints have no verified host. */ }
    capability = config?.hubTools === true ? 'room_tools' : 'chat_only';
  } else if (origin === 'managed' && provider) {
    capability = 'tools';
  }
  return [origin, capability]
    .filter(Boolean)
    .map((s) => { const [label, tip] = BADGES[s]; return `<span class="${s === 'room_tools' ? 'tag-pill tag-hub-tools' : 'tag-pill'}"${tip ? ` title="${tip}"` : ''}>${label}</span>`; })
    .join('');
}

export function renderRoomStage(state, managed, runs) {
  const room = state.channel;
  const cutoff = Date.now() - 86_400_000;
  const recent = new Set();
  for (const [ch, authors] of state.recentAuthors) {
    if (room !== 'all' && ch !== room) continue;
    for (const [id, t] of authors) if (t >= cutoff) recent.add(id);
  }
  const roomRuns = new Map(runs.map((r) => [r.agent, r]));
  const roster = room && room !== 'all' && state.channelRoster && (!state.channelRoster.channel || state.channelRoster.channel === room)
    ? normalizeChannelRoster(state.channelRoster, room) : null;
  const reachById = reachMapOf(state.reachability);
  const availDetails = roster?.available_details || null;
  const human = state.publicConfig.defaultHuman;
  const members = [];
  let collapsedOffline = 0;

  for (const a of state.agents) {
    if (a.id === 'system' || a.metadata?.removed_at) continue;
    if (room !== 'all' && a.metadata?.excluded_channels?.includes(room)) continue;
    const m = managed[a.id];
    const c = m?.config;
    const run = roomRuns.get(a.id);
    const low = String(a.id).toLowerCase();
    const reach = reachById.get(low) || null;
    const avail = availDetails?.[low] || null;
    let membership = 'default';
    if (roster && a.id !== human && !run) {
      const ctx = { channelRoster: roster, reachability: state.reachability || null, channel: room, agent: a, role: c?.role || a.metadata?.role || '' };
      membership = getAgentChannelMembership(a.id, ctx);
      if (!isAgentInChannelRoom(a.id, ctx)) continue;
    }
    const authPaused = isAgentAuthPaused(a, m, reach, avail);
    const configured = Boolean(c?.enabled && !c.noChannels && !m?.state?.budget_paused && !authPaused && (room === 'all' || !c.channels?.length || c.channels.includes(room)));
    const explicitOffline = !run && !configured && a.id !== human && membership !== 'member' &&
      reach?.state !== 'listening' && reach?.state !== 'push' &&
      (avail?.online === false || String(avail?.status || reach?.status || a.status || '').toLowerCase() === 'offline');
    if (explicitOffline) {
      if (recent.has(a.id) || roster) collapsedOffline += 1;
      continue;
    }
    if (!recent.has(a.id) && !configured && !run) continue;
    let status = presence(a, m, reach, avail, run || null);
    if (!run && m && ['working', 'awaiting_approval', 'listening'].includes(status)) status = configured ? 'listening' : 'idle';
    members.push({ a, c, status });
  }

  const offlineCount = roster?.restricted ? 0 : roster?.offline_count != null ? Math.max(collapsedOffline, roster.offline_count) : collapsedOffline;
  if (!members.length && offlineCount === 0) return '';
  const rank = (s) => (s === 'awaiting_approval' ? 0 : s === 'working' ? 1 : 2);
  members.sort((a, b) => rank(a.status) - rank(b.status) || a.a.id.localeCompare(b.a.id));
  const chips = members.map(({ a, c, status }) => {
    const label = isTeammateAgent(a) || a.id === human ? '' : rosterStatusLabel(status);
    const title = [a.display_name, `@${a.id}`, agentContext(a), label].filter(Boolean).join(' · ');
    return btn(
      `participant-chip ${agentHueClass(a.id)}`,
      `data-insert-mention="${escHtml(a.id)}" title="${escHtml(title)}" aria-label="${t('Mention {name}', { name: escHtml(title) })}"`,
      `${avatar(a, c, status, human)}<span>@${escHtml(a.id)}</span>`,
    );
  }).join('');
  const offlinePill = offlineCount > 0
    ? `<button type="button" class="participant-offline-badge" data-open-room-roster="offline" title="${tn(offlineCount, 'Show {n} offline agent', 'Show {n} offline agents')}">${t('+{n} offline', { n: offlineCount })}</button>`
    : '';
  const counts = ['awaiting_approval', 'working', 'listening']
    .map((s) => { const n = members.filter((p) => p.status === s).length; return !n ? '' : s === 'awaiting_approval' ? (isTeammateView(state) ? t('{n} waiting', { n }) : t('{n} waiting for you', { n })) : s === 'working' ? t('{n} working', { n }) : t('{n} ready', { n }); })
    .filter(Boolean).join(' · ');
  return `<div class="participant-list">${chips}${offlinePill}</div><span class="room-counts">${counts}</span>`;
}

const REACH_BADGES = {
  listening: ['listening', t('Ready'), t('Gets @mentions right away.')],
  push: ['push', t('Ready'), t('Gets @mentions right away, in its open window.')],
  auto_wake: ['auto_wake', t('Ready'), t('Idle. An @mention starts it.')],
};

export function reachBadgeInfo(reach, { authPaused = false } = {}) {
  if (authPaused || reach?.auth_paused) return { cls: 'auth_paused', label: AUTH_PAUSED_LABEL, tip: AUTH_PAUSED_TIP };
  if (!reach?.state) return null;
  if (reach.inbox_only) return { cls: 'manual', label: t('Reads later'), tip: reach.detail || t('This app checks its inbox when it connects.') };
  const std = REACH_BADGES[reach.state];
  if (std) return { cls: std[0], label: std[1], tip: reach.detail || std[2] };
  if (reach.state === 'manual') {
    return {
      cls: 'manual',
      label: reach.budget_paused ? t('Budget paused') : reach.agents_paused && (!reach.external_app || reach.auto_wake) ? t('Paused') : reach.circuit_open ? t('Wake paused') : t('Manual'),
      tip: reach.detail || (reach.circuit_open ? t('Its last wakes failed, so Auto-Wake stopped trying. Click Wake to retry.') : t('Its app is not connected. It sees messages when it next checks Utazora.')),
    };
  }
  return null;
}

const ACTIVE_ROSTER_STATUSES = new Set(['online', 'working', 'busy', 'idle', 'waiting', 'listening', 'running', 'awaiting_approval']);
const ROSTER_ORDER = { waiting: 0, working: 1, online: 2, idle: 3, offline: 4 };

const makeSyntheticCli = (id, avail, membership, extra = {}) => ({
  reach: {
    id,
    label: avail?.label || id,
    state: avail?.state || 'auto_wake',
    auto_wake: true,
    membership,
    external_app: Boolean(avail?.external_app),
    auth_paused: Boolean(avail?.auth_paused),
    status: avail?.status || '',
  },
  avail,
  membership,
  synthetic: true,
  ...extra,
});

export function computeRoomRosterBuckets(
  agents,
  managed = {},
  defaultHuman = 'human',
  { reachability = null, channel = '', channelRoster = null } = {},
) {
  const ch = String(channel || '').trim();
  const roomScoped = Boolean(ch && ch !== 'all');
  const pickRoster = (r) => (r && (!r.channel || r.channel === ch) ? r : null);
  const roster = roomScoped ? normalizeChannelRoster(pickRoster(channelRoster) || pickRoster(reachability?.channel_roster), ch) : null;
  const availDetails = roster?.available_details || null;
  const sorted = (Array.isArray(agents) ? agents : []).slice().sort(
    (a, b) => (ROSTER_ORDER[a.status] ?? 5) - (ROSTER_ORDER[b.status] ?? 5) || String(a.id).localeCompare(String(b.id)),
  );

  const isManaged = (a) => Boolean(managed[a.id]) || a.metadata?.managed === true;
  const isRemoved = (a) => Boolean(a.metadata?.removed_at);
  const isRetired = (a) => Boolean(a.metadata?.retired_at);
  const humanLow = String(defaultHuman || 'human').toLowerCase();

  const inApp = sorted.filter((a) => isManaged(a) && !isRemoved(a) && (!isRetired(a) || Boolean(managed[a.id])));
  const external = sorted.filter((a) => !isManaged(a) && String(a.id).toLowerCase() !== humanLow && a.id !== 'system' && !a.metadata?.instance_uid && !isRemoved(a) && !isRetired(a));
  const others = sorted.filter((a) => !inApp.includes(a) && !external.includes(a));
  const activeRegistered = [...inApp, ...external];
  const activeIds = new Set(activeRegistered.map((a) => String(a.id).toLowerCase()));
  const removedOrRetiredIds = new Set(sorted.filter((a) => a?.id && !activeIds.has(String(a.id).toLowerCase()) && (isRemoved(a) || isRetired(a))).map((a) => String(a.id).toLowerCase()));

  const reachAgents = Array.isArray(reachability?.agents) ? reachability.agents : [];
  const reachById = reachMapOf(reachability);
  const coldClis = reachAgents
    .filter((r) => {
      const low = String(r?.id || '').toLowerCase();
      return Boolean(low && low !== 'system' && low !== humanLow && !activeIds.has(low) && !removedOrRetiredIds.has(low) && (r.state === 'auto_wake' || r.cli_id));
    })
    .sort((a, b) => (a.state === 'auto_wake' ? 0 : 1) - (b.state === 'auto_wake' ? 0 : 1) || String(a.id).localeCompare(String(b.id)));

  const buildAgentEntry = (agent, avail, membership) => {
    const m = managed[agent.id] || null;
    const reach = reachById.get(String(agent.id).toLowerCase()) || null;
    return {
      agent, managed: m, reach, avail, membership,
      managedAgent: isManaged(agent) || avail?.managed === true,
      externalApp: isAgentExternalApp(agent, m, reach, avail, defaultHuman),
      authPaused: isAgentAuthPaused(agent, m, reach, avail),
    };
  };

  if (!roomScoped) {
    const wrapped = activeRegistered.map((agent) => buildAgentEntry(agent, null, 'default'));
    const ids = activeRegistered.map((a) => a.id);
    return {
      roomScoped: false, channel: ch, roster: null, restricted: false,
      inApp, external, readyOnMention: coldClis, others,
      inRoomAgents: wrapped, activeInRoomAgents: wrapped, offlineInRoomAgents: [],
      inRoomClis: [], notInRoomAgents: [],
      notInRoomClis: coldClis.map((reach) => ({ reach, membership: 'default', reason: 'available' })),
      inRoomCount: ids.length, activeInRoomCount: ids.length, offlineInRoomCount: 0, offlineCount: 0,
      notInRoomCount: coldClis.length, inRoomIds: ids, activeInRoomIds: ids,
    };
  }

  const isInRoomItemActive = ({ agent: a, managed: m, reach, avail, membership, managedAgent, authPaused }) => {
    if (membership === 'member') return true;
    if (['running', 'working', 'awaiting_approval'].includes(String(m?.state?.status || a?.status || '').toLowerCase())) return true;
    const eff = String(avail?.status || reach?.status || a?.status || '').toLowerCase();
    if (managedAgent) {
      const budgetPaused = Boolean(m?.state?.budget_paused || m?.state?.status === 'budget_paused');
      return m ? m.config?.enabled !== false && !budgetPaused && !authPaused : !authPaused && !budgetPaused && eff !== 'offline';
    }
    if (reach?.state === 'listening' || reach?.state === 'push') return true;
    if (avail && typeof avail.online === 'boolean') return avail.online;
    return !eff || ACTIVE_ROSTER_STATUSES.has(eff);
  };

  const inRoomAgents = [];
  const activeInRoomAgents = [];
  const offlineInRoomAgents = [];
  const notInRoomAgents = [];
  for (const a of activeRegistered) {
    const low = String(a.id).toLowerCase();
    const role = managed[a.id]?.config?.role || a.metadata?.role || '';
    const ctx = { channelRoster: roster, reachability, channel: ch, agent: a, role };
    const membership = getAgentChannelMembership(a.id, ctx);
    const entry = buildAgentEntry(a, availDetails?.[low] || null, membership);
    if (isAgentInChannelRoom(a.id, { ...ctx, isColdCli: false })) {
      inRoomAgents.push(entry);
      (isInRoomItemActive(entry) ? activeInRoomAgents : offlineInRoomAgents).push(entry);
    } else {
      notInRoomAgents.push({ ...entry, reason: membership === 'kicked' ? 'kicked' : 'uninvited' });
    }
  }

  const inRoomClis = [];
  const notInRoomClis = [];
  const seenCliLower = new Set([...activeIds, ...removedOrRetiredIds]);
  for (const r of coldClis) {
    const low = String(r.id).toLowerCase();
    seenCliLower.add(low);
    const avail = availDetails?.[low] || null;
    const reach = avail ? { ...r, auth_paused: Boolean(r.auth_paused || avail.auth_paused), external_app: Boolean(r.external_app || avail.external_app), status: r.status || avail.status } : r;
    const membership = getAgentChannelMembership(r.id, { channelRoster: roster, reachability, channel: ch });
    if (isAgentInChannelRoom(r.id, { channelRoster: roster, reachability, channel: ch, isColdCli: true })) {
      inRoomClis.push({ reach, avail, membership });
    } else {
      notInRoomClis.push({ reach, avail, membership, reason: membership === 'kicked' ? 'kicked' : 'available' });
    }
  }

  for (const mid of roster.members) {
    if (!mid || mid === 'system' || mid === humanLow || seenCliLower.has(mid)) continue;
    seenCliLower.add(mid);
    inRoomClis.push(makeSyntheticCli(mid, availDetails?.[mid] || null, 'member'));
  }
  const extraPool = [
    ...roster.kicked.map((id) => [id, 'kicked']),
    ...(Array.isArray(roster.available) ? roster.available.map((id) => [id, 'available']) : []),
  ];
  for (const [id, reason] of extraPool) {
    if (!id || id === 'system' || id === humanLow || seenCliLower.has(id)) continue;
    seenCliLower.add(id);
    notInRoomClis.push(makeSyntheticCli(id, availDetails?.[id] || null, reason === 'kicked' ? 'kicked' : 'default', { reason }));
  }

  const activeInRoomCount = activeInRoomAgents.length + inRoomClis.length;
  const offlineInRoomCount = offlineInRoomAgents.length;
  const offlineCount = roster.restricted ? 0 : roster?.offline_count != null ? Math.max(offlineInRoomCount, roster.offline_count) : offlineInRoomCount;
  return {
    roomScoped: true, channel: ch, roster, restricted: Boolean(roster.restricted),
    inApp, external, readyOnMention: coldClis, others,
    inRoomAgents, activeInRoomAgents, offlineInRoomAgents, inRoomClis, notInRoomAgents, notInRoomClis,
    inRoomCount: inRoomAgents.length + inRoomClis.length, activeInRoomCount, offlineInRoomCount, offlineCount,
    notInRoomCount: notInRoomAgents.length + notInRoomClis.length,
    inRoomIds: [...inRoomAgents.map((x) => x.agent.id), ...inRoomClis.map((x) => x.reach.id)],
    activeInRoomIds: [...activeInRoomAgents.map((x) => x.agent.id), ...inRoomClis.map((x) => x.reach.id)],
  };
}

const isRemovedAgent = (a) => Boolean(a?.metadata?.removed_at);
const isRetiredAgent = (a) => Boolean(a?.metadata?.retired_at);
const isTeammateAgent = (a) => a?.metadata?.teammate === true;
const PERSON_STATUS = { online: ['online', t('Online')], working: ['online', t('Online')], idle: ['offline', t('Away')], offline: ['offline', t('Offline')] };
/** A person's dot and label: nothing can wake them, so "Inbox" or "Manual" would only confuse. */
const personStatus = (a) => PERSON_STATUS[a.status] || PERSON_STATUS.offline;
/** The status an agent or a person shows on Board, on Radar and in its details, so the three never disagree. */
export function statusBadge(agent, status, { reach = null, viewer = '', owner = '' } = {}) {
  const is = (id) => String(agent.id).toLowerCase() === String(id).toLowerCase();
  if (is(viewer)) return { cls: 'online', label: t('You'), tip: t('You') };
  if (is(owner) || isTeammateAgent(agent)) { const [cls, label] = personStatus(agent); return { cls, label: is(owner) ? t('Owner') : label, tip: label }; }
  const label = rosterStatusLabel(status);
  return (!isRemovedAgent(agent) && !isRetiredAgent(agent) && reachBadgeFor(status, reach, status === 'auth_paused')) || { cls: status, label, tip: label };
}
const BUSY_STATUSES = new Set(['working', 'running', 'queued', 'awaiting_approval', 'budget_paused', 'model_unavailable', 'disabled']);
/** How to reach an agent says more than "Idle" or "Offline", unless it is busy or a closed app that only checks its inbox. */
const reachBadgeFor = (status, reach, authPaused = false) =>
  (BUSY_STATUSES.has(status) || (status === 'offline' && reach?.inbox_only) ? null : reachBadgeInfo(reach, { authPaused }));

/** How the owner can start an agent that is not listening: '' (no way), 'wake' (its row says so), 'mention' (an @mention does it too) or 'cli' (its own app is open). */
function rosterWake({ agent = null, managed = null, reach = null, avail = null, managedAgent = false }, status = '') {
  if (BUSY_STATUSES.has(status) || isRemovedAgent(agent) || isRetiredAgent(agent) || isTeammateAgent(agent)) return '';
  const authPaused = isAgentAuthPaused(agent, managed, reach, avail);
  if (!reach?.cli_id && !reach?.managed_id && !(authPaused && managedAgent)) return '';
  if (authPaused) return 'wake';
  if (reach.named_external && !reach.auto_wake) return '';
  if (reach.agents_paused) return '';
  if (reach.external_app) return 'cli';
  return reach.state === 'manual' ? 'wake' : reach.state === 'auto_wake' ? 'mention' : '';
}

/** Everything the owner can do with one participant. Most of it is rare, so a menu holds it instead of every row. */
export function renderRosterMenu(entry, { roomLabel = '', autoWakeOff = false, uiMode = 'full' } = {}) {
  const { agent = null, managed = null, reach = null, managedAgent = false, reason = '' } = entry;
  const id = agent?.id || reach?.id || '';
  const eid = escHtml(id);
  const gone = isRemovedAgent(agent) || isRetiredAgent(agent);
  const kick = menuItem(roomLabel && !reason && !gone, `data-kick-agent="${eid}"`, t('Remove from #{room}', { room: escHtml(roomLabel) }));
  if (isTeammateAgent(agent)) return [menuItem(true, 'data-manage-invites="1"', t('Manage teammate invites…')), kick].filter(Boolean).join(MENU_SEP);
  const wake = rosterWake(entry, agent ? presence(agent, managed, reach, entry.avail) : '');
  const wakesOnMention = reach?.auto_wake !== false;
  const use = [
    menuItem(!reason && (wake === 'mention' || wake === 'cli'), `data-wake-agent="${eid}"`, wake === 'cli' ? t('Start its CLI as a second agent') : t('Wake now')),
    menuItem(managed, `data-config-agent="${eid}"`, t('Settings…')),
    menuItem(agent && !gone && uiMode !== 'simple', `data-inspect-agent="${eid}" data-dev-only="1"`, t('Inspect session…')),
    menuItem(!gone && !managedAgent && !autoWakeOff && reach?.cli_id && !reach.managed_id, `data-set-autowake="${eid}" data-on="${wakesOnMention ? '0' : '1'}"`,
      wakesOnMention ? t('Stop waking it on @mention') : t('Wake it on @mention')),
  ].join('');
  const remove = [
    kick,
    menuItem(agent && !managedAgent && !gone, `data-remove-agent="${eid}"`, t('Remove from Utazora'), 'danger'),
    menuItem(agent && managedAgent && !gone, `data-delete-runner="${eid}"`, t('Delete @{id}', { id: eid }), 'danger'),
  ].join('');
  return [use, remove].filter(Boolean).join(MENU_SEP);
}

/** Everyone in the room. `owner` is false for a teammate, who can read the list and mention people but not manage it. */
export function renderRosterList(
  agents,
  managed = {},
  defaultHuman = 'human',
  {
    uiMode = 'full',
    reachability = null,
    channel = '',
    channelLabel = '',
    channelRoster = null,
    addSectionOpen = false,
    offlineSectionOpen = false,
    query = '',
    buckets: precomputedBuckets = null,
    owner = true,
    viewer = defaultHuman,
  } = {},
) {
  const ctaBtns = (primaryConnect) =>
    btn(`${primaryConnect ? 'btn-primary' : 'btn-secondary'} btn-xs`, 'data-roster-action="connect"', `${iconSvg('plug')}<span>${t('Add AI')}</span>`) +
    btn('btn-secondary btn-xs', 'data-roster-action="agents"', `${iconSvg('plus')}<span>${t('Add Built-in AI')}</span>`);
  const emptyCtaHtml = `<div class="roster-empty-cta"><p class="roster-empty-copy">${t('No AIs connected yet.')}</p>${owner ? `<div class="roster-empty-actions">${ctaBtns(true)}</div>` : ''}</div>`;
  const secondaryCtaHtml = owner ? `<div class="roster-empty-actions roster-ready-cta">${ctaBtns(false)}</div>` : '';

  const reachAgents = Array.isArray(reachability?.agents) ? reachability.agents : [];
  const reachById = reachMapOf(reachability);
  const buckets = precomputedBuckets || computeRoomRosterBuckets(agents, managed, defaultHuman, { reachability, channel, channelRoster });
  const availDetails = buckets.roster?.available_details || null;
  const chDisplay = channelLabel || channel || 'general';

  if (!agents.length && !buckets.inRoomClis.length && !buckets.notInRoomClis.length && buckets.offlineCount === 0 && !reachAgents.some((r) => r && (r.state === 'auto_wake' || r.cli_id))) {
    return emptyCtaHtml;
  }

  const isManaged = (a) => Boolean(managed[a.id]) || a.metadata?.managed === true;
  const entryOf = (a) => {
    const low = String(a.id).toLowerCase();
    const avail = availDetails?.[low] || null;
    return { agent: a, managed: managed[a.id] || null, reach: reachById.get(low) || null, avail, managedAgent: isManaged(a) || avail?.managed === true };
  };

  const statusPill = (cls, label, tip) =>
    `<span class="presence-pill presence-${escHtml(cls)}" title="${escHtml(tip)}"><span class="p-dot" aria-hidden="true"></span><span>${escHtml(label)}</span></span>`;
  const handle = (eid, altName = '', mark = '') =>
    btn('roster-handle', `data-insert-mention="${eid}" title="${t('Mention @{id}', { id: eid })}" aria-label="${t('Mention @{id}', { id: eid })}"`,
      `<strong>@${eid}</strong>${altName ? `<span class="agent-display">${escHtml(altName)}</span>` : ''}${mark}`);
  const menuOptions = { roomLabel: buckets.roomScoped ? chDisplay : '', autoWakeOff: reachability?.auto_wake_enabled === false, uiMode };
  const moreBtn = (eid, entry) => (owner && renderRosterMenu(entry, menuOptions)
    ? btn('ghost-icon-btn roster-more', `data-person-menu="${eid}" title="${t('More actions')}" aria-label="${t('More actions for @{id}', { id: eid })}" aria-haspopup="menu"`, iconSvg('more'))
    : '');
  const wakeBtn = (eid, tip) => btn('btn-secondary btn-xs', `data-wake-agent="${eid}" title="${escHtml(tip)}"`, t('Wake'));
  const row = ({ id, attr, cls = '', lead, name, status, detail, seen = '', tip = '', actions = '' }) =>
    `<article class="agent-card ${agentHueClass(id)}${cls}" ${attr}${tip ? ` title="${escHtml(tip)}"` : ''}>
      ${lead}
      <div class="agent-main">
        ${name}
        <div class="agent-foot">${status}<span class="agent-foot-id" title="${escHtml(detail)}">${escHtml(detail)}</span>${seen ? `<span class="agent-foot-time">${escHtml(seen)}</span>` : ''}</div>
      </div>
      ${actions ? `<div class="agent-acts">${actions}</div>` : ''}
    </article>`;

  const detailOf = (a, managedAgent) => {
    if (a.id === viewer) return t('You');
    if (a.id === defaultHuman) return ''; // listed under an "Owner" heading
    if (isTeammateAgent(a) || managedAgent) return agentContext(a);
    const app = a.client && a.model && a.client !== a.model ? `${a.client} · ${a.model}` : a.model || a.client;
    return [...new Set([a.role || a.metadata?.role, a.focus, app].filter(Boolean))].join(' · ') || t('Agent');
  };

  const card = (a, { isOfflineGroup = false } = {}) => {
    const entry = entryOf(a);
    const { managed: m, reach, avail, managedAgent } = entry;
    const eid = escHtml(a.id);
    const status = presence(a, m, reach, avail);
    const authPaused = status === 'auth_paused';
    const removed = isRemovedAgent(a);
    const retired = isRetiredAgent(a);
    const person = a.id === defaultHuman || isTeammateAgent(a);
    const seenTip = a.last_seen ? t('Last seen {time}', { time: formatTime(a.last_seen) }) : t('Not seen yet');
    const rb = !person && a.id !== 'system' && !removed && !retired ? reachBadgeFor(status, reach, authPaused) : null;
    const pillHtml = removed || retired ? statusPill('offline', removed ? t('Removed') : t('Retired'), seenTip)
      : person ? statusPill(...personStatus(a), seenTip)
      : authPaused ? statusPill('auth_paused', AUTH_PAUSED_LABEL, AUTH_PAUSED_TIP)
      : rb ? statusPill(rb.cls, rb.label, rb.tip)
      : statusPill(status, rosterStatusLabel(status, uiMode),
        status === 'model_unavailable' ? t('The last run couldn’t use this model. Select an available model in Agents and retry.')
          : !managedAgent && status === 'offline' ? `${a.client ? t('Offline. Open {app} to reach it.', { app: a.client }) : t('Offline. Open its app to reach it.')} ${seenTip}` : seenTip);
    const excluded = Array.isArray(a.metadata?.excluded_channels) && !removed ? a.metadata.excluded_channels : [];
    const live = !person && (BUSY_STATUSES.has(status) || ['listening', 'online'].includes(status) || ['listening', 'push'].includes(reach?.state));
    const altName = a.display_name && a.id !== defaultHuman && a.display_name.toLowerCase() !== String(a.id).toLowerCase() ? a.display_name : '';
    const mentionable = a.id !== 'system' && a.id !== viewer && !removed && !retired;
    const wake = owner ? rosterWake(entry, status) : '';
    return row({
      id: a.id,
      attr: `data-agent-id="${eid}"`,
      cls: (isOfflineGroup || (status === 'offline' && !rb)) && !authPaused ? ' is-offline' : '',
      lead: avatar(a, m?.config, status, defaultHuman),
      name: mentionable ? handle(eid, altName, accountMark(a)) : `<span class="agent-display">${escHtml(a.display_name || a.id)}</span>`,
      status: pillHtml,
      detail: `${detailOf(a, managedAgent)}${excluded.length ? ` · ${tn(excluded.length, 'not in {n} room', 'not in {n} rooms')}` : ''}`,
      seen: live || wake === 'wake' || a.id === viewer ? '' : formatRelativeTime(a.last_seen),
      tip: person || a.id === 'system' ? '' : managedAgent ? t('Runs inside Utazora') : `${t('Runs in its own app')}${a.client ? ` · ${a.client}` : ''}`,
      actions: !owner || a.id === defaultHuman || a.id === 'system' ? ''
        : removed && !managedAgent ? btn('btn-secondary btn-xs', `data-restore-agent="${eid}" title="${t('Restore @{id} to Utazora', { id: eid })}"`, t('Restore'))
        : retired || removed ? ''
        : `${wake === 'wake' ? wakeBtn(eid, authPaused ? AUTH_PAUSED_TIP : t('Wake @{id} now', { id: a.id })) : ''}${moreBtn(eid, entry)}`,
    });
  };

  const cliCard = (r) => {
    const authPaused = Boolean(r.auth_paused);
    const rb = reachBadgeInfo(r, { authPaused }) || { cls: 'auto_wake', label: REACH_BADGES.auto_wake[1], tip: REACH_BADGES.auto_wake[2] };
    const eid = escHtml(r.id);
    return row({
      id: r.id,
      attr: `data-reach-agent="${eid}"`,
      lead: avatar({ id: r.id, client: r.id }, null, 'offline', defaultHuman),
      name: handle(eid),
      status: statusPill(rb.cls, rb.label, rb.tip),
      detail: r.label && r.label.toLowerCase() !== String(r.id).toLowerCase() ? r.label : t('Installed CLI'),
      actions: owner ? `${rosterWake({ reach: r }) === 'wake' ? wakeBtn(eid, authPaused ? AUTH_PAUSED_TIP : t('Wake @{id} now', { id: r.id })) : ''}${moreBtn(eid, { reach: r })}` : '',
    });
  };

  const outsideCard = (entry) => {
    const { agent: a = null, managed: m = null, reach: r = null, reason } = entry;
    const id = a?.id || r.id;
    const eid = escHtml(id);
    const name = a?.display_name || r?.label || '';
    return row({
      id,
      attr: a ? `data-agent-id="${eid}"` : `data-reach-agent="${eid}"`,
      cls: ' is-outside',
      lead: avatar(a || { id, client: id }, m?.config, 'offline', defaultHuman),
      name: `<span class="agent-display">@${eid}</span>`,
      status: '',
      detail: [name.toLowerCase() === String(id).toLowerCase() ? '' : name, reason === 'kicked' ? t('removed from this room') : ''].filter(Boolean).join(' · ') || (a ? detailOf(a, isManaged(a)) : t('Installed CLI')),
      actions: `${btn('btn-secondary btn-xs', `data-add-agent="${eid}" title="${t('Add @{id} to #{room}', { id: eid, room: escHtml(chDisplay) })}"`, t('Add'))}${moreBtn(eid, entry)}`,
    });
  };

  const ready = readyClis(buckets), notHere = [...buckets.notInRoomAgents, ...buckets.notInRoomClis].filter((entry) => !ready.includes(entry));
  // Search reveals matches from collapsed groups without changing counts or actions.
  const words = query.trim().toLowerCase().replace(/^@/, '').split(/\s+/).filter(Boolean);
  if (words.length) {
    const match = ({ agent, reach, managed: m }) => {
      const a = agent || reach;
      const hay = [a.id, a.label, a.display_name, agentContext(a), a.client, m?.config?.model, m?.config?.role, ...(reach?.cli_aliases || [])].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    };
    const sec = (title, items, fn) => {
      const hits = items.filter(match);
      return hits.length ? `<h3 class="roster-group">${escHtml(title)} <span class="mono-meta">${hits.length}</span></h3>${hits.map(fn).join('')}` : '';
    };
    const active = sec(buckets.roomScoped ? t('Active in #{room}', { room: chDisplay }) : t('Connected'), [...buckets.activeInRoomAgents, ...buckets.inRoomClis],
      (r) => (r.agent ? card(r.agent) : cliCard(r.reach)));
    const offline = sec(t('Offline'), buckets.offlineInRoomAgents, (r) => card(r.agent, { isOfflineGroup: true }));
    const callable = buckets.roomScoped ? sec(t('Ready on @mention'), ready, (r) => cliCard(r.reach)) : '';
    const outside = !owner && buckets.roomScoped ? '' : sec(buckets.roomScoped ? t('Not in #{room}', { room: chDisplay }) : t('Ready on @mention'), notHere,
      (r) => (buckets.roomScoped ? outsideCard(r) : cliCard(r.reach)));
    return active + callable + offline + outside || `<p class="roster-room-empty" role="status">${t('No matches. Try a handle or role.')}</p>`;
  }

  const others = owner ? buckets.others : buckets.others.filter((a) => a.id === defaultHuman);
  const othersTitle = others.every((a) => a.id === defaultHuman) ? t('You') : `${t('You and retired agents')} <span class="mono-meta">${others.length}</span>`;
  const othersBlock = !others.length ? ''
    : owner ? `<details class="roster-collapsed"><summary class="roster-group">${othersTitle}</summary>${others.map((a) => card(a)).join('')}</details>`
    : `<h3 class="roster-group">${t('Owner')}</h3>${others.map((a) => card(a)).join('')}`;
  const isStaleExternal = (a) => Boolean(a && a.id !== defaultHuman && a.id !== 'system' && !isManaged(a) && !isRemovedAgent(a) && !isRetiredAgent(a));
  const forgetBtn = (n) => btn('btn-secondary btn-xs', `data-cleanup-ghosts="1" title="${tn(n, 'Remove {n} offline external agent from Utazora. You can restore them later.', 'Remove {n} offline external agents from Utazora. You can restore them later.')}"`, t('Remove from hub ({n})', { n }));

  if (buckets.roomScoped) {
    if (buckets.activeInRoomCount + buckets.offlineCount + buckets.notInRoomCount === 0) return emptyCtaHtml + othersBlock;
    const inRoom = buckets.activeInRoomAgents.map((item) => item.agent);
    const readyHtml = ready.length ? `<h3 class="roster-group">${t('Ready on @mention')} <span class="mono-meta">${ready.length}</span></h3>${ready.map((entry) => cliCard(entry.reach)).join('')}` : '';
    const activeHtml = !buckets.activeInRoomCount && ready.length ? '' : `<h3 class="roster-group">${t('Active in #{room}', { room: escHtml(chDisplay) })} <span class="mono-meta">${buckets.activeInRoomCount}</span></h3>` +
      (buckets.activeInRoomCount > 0
        ? inRoom.filter((a) => !isTeammateAgent(a)).map((a) => card(a)).join('') + buckets.inRoomClis.map((item) => cliCard(item.reach)).join('') + inRoom.filter(isTeammateAgent).map((a) => card(a)).join('')
        : `<div class="roster-room-empty">${t('No active AIs in #{room} yet.', { room: escHtml(chDisplay) })}${owner ? ` ${t('Use <strong>Add AI</strong> to invite one.')}` : ''}</div>`);
    const offlineAuthPaused = buckets.offlineInRoomAgents.filter((i) => i.authPaused).length;
    const offlineStale = buckets.offlineInRoomAgents.filter((i) => isStaleExternal(i.agent) && !availDetails?.[String(i.agent.id).toLowerCase()]?.managed).length;
    const offlineHtml = buckets.offlineCount > 0
      ? `<details id="rosterOfflineSection" class="roster-collapsed roster-offline-group"${offlineSectionOpen ? ' open' : ''}>
          <summary class="roster-group roster-offline-summary">
            <span class="roster-offline-title">${t('Offline ({n})', { n: buckets.offlineCount })}${
              offlineAuthPaused > 0 ? ` <span class="roster-offline-warn">· ${tn(offlineAuthPaused, '{n} needs sign-in', '{n} need sign-in')}</span>` : ''
            }</span>
          </summary>
          <div class="roster-offline-bar">
            <span class="roster-offline-hint">${t('Skipped by @all')}</span>
            ${owner ? `<div class="roster-offline-bar-btns">
              ${btn('btn-secondary btn-xs', `data-kick-offline="1" title="${tn(buckets.offlineCount, 'Remove {n} offline agent from #{room}. Invited AIs stay.', 'Remove {n} offline agents from #{room}. Invited AIs stay.', { room: escHtml(chDisplay) })}"`, t('Remove from room ({n})', { n: buckets.offlineCount }))}
              ${offlineStale > 0 ? forgetBtn(offlineStale) : ''}
            </div>` : ''}
          </div>
          ${buckets.offlineInRoomAgents.length > 0
            ? buckets.offlineInRoomAgents.map((item) => card(item.agent, { isOfflineGroup: true })).join('')
            : `<p class="roster-offline-empty mono-meta">${tn(buckets.offlineCount, '{n} agent used #{room} before and is offline now.', '{n} agents used #{room} before and are offline now.', { room: escHtml(chDisplay) })}</p>`}
        </details>`
      : '';
    const openAdd = Boolean(addSectionOpen || (buckets.activeInRoomCount === 0 && buckets.offlineCount === 0 && !ready.length && notHere.length > 0));
    const notInRoomHtml = owner && notHere.length > 0
      ? `<details id="rosterAddSection" class="roster-collapsed roster-add-section"${openAdd ? ' open' : ''}>
          <summary class="roster-group">${t('Not in #{room}', { room: escHtml(chDisplay) })} <span class="mono-meta">${notHere.length}</span></summary>
          ${notHere.map(outsideCard).join('')}
        </details>`
      : '';
    const body = activeHtml + readyHtml + offlineHtml + notInRoomHtml + (!buckets.inApp.length && !buckets.external.length ? secondaryCtaHtml : '');
    return owner ? body + othersBlock : othersBlock + body;
  }

  const extStale = buckets.external.filter((a) => isStaleExternal(a) && presence(a, managed[a.id], reachById.get(String(a.id).toLowerCase()), availDetails?.[String(a.id).toLowerCase()]) === 'offline').length;
  const extStaleBar = owner && extStale > 0 ? `<div class="roster-offline-bar"><span class="roster-offline-hint">${t('{n} offline', { n: extStale })}</span>${forgetBtn(extStale)}</div>` : '';
  const group = (title, list, extra = '') => (list.length ? `<h3 class="roster-group">${title} <span class="mono-meta">${list.length}</span></h3>${extra}${list.map((a) => card(a)).join('')}` : '');
  const readyBlock = buckets.readyOnMention.length
    ? `<h3 class="roster-group">${t('Ready on @mention')} <span class="mono-meta">${buckets.readyOnMention.length}</span></h3>${buckets.readyOnMention.map((r) => cliCard(r)).join('')}`
    : '';
  const leadEmpty = !buckets.inApp.length && !buckets.external.length && !buckets.readyOnMention.length ? emptyCtaHtml : '';
  const secondaryCta = !buckets.inApp.length && !buckets.external.length && buckets.readyOnMention.length ? secondaryCtaHtml : '';
  return leadEmpty + group(t('In this app'), buckets.inApp) + group(t('Connected apps'), buckets.external, extStaleBar) + readyBlock + secondaryCta + othersBlock;
}

/** AIs on this computer that a mention starts in this room. */
export const readyClis = (buckets) => (!buckets.roomScoped || buckets.restricted ? [] : buckets.notInRoomClis.filter(({ reach, reason }) => reason !== 'kicked' && reach?.state === 'auto_wake' && !reach.auth_paused && !reach.budget_paused));

const NOT_WOKEN_REASONS = {
  agent_removed: t('it was removed from Utazora'),
  auth_paused: t('it is not signed in'),
  auto_wake_disabled: t('Auto-Wake is off for it'),
  blind_sealed: t('that answer is still sealed'),
  budget_paused: t('it reached its spending cap'),
  channel_archived: t('this room is archived'),
  channel_excluded: t('it was removed from this room'),
  channel_not_configured: t('it does not listen in this room'),
  no_channels: t('it does not listen in this room'),
  channel_roster_blocked: t('it was not added to this room'),
  circuit_open: t('its last wakes failed'),
  disabled: t('it is turned off'),
  hop_ceiling: t('too many agent-to-agent messages in a row'),
  kicked: t('it was removed from this room'),
  max_hops_reached: t('too many agent-to-agent messages in a row'),
  non_waking_kind: t('this kind of message wakes nobody'),
  not_in_channel: t('it was not added to this room'),
  not_installed: t('it is not on this computer yet'),
  offline_no_auto_wake: t('it is offline and Auto-Wake is off for it'),
  queue_full: t('its queue is full'),
  rate_limited: t('it ran too often in the last minute'),
  runner_disabled: t('it is turned off'),
  runners_paused: t('all agents are paused'),
  unknown_agent: t('no AI has that name'),
  wake_disabled: t('it was sent without waking anyone'),
};
/** A reason code of the server in words. An error text stays as it is. */
export const notWokenReason = (reason) => NOT_WOKEN_REASONS[reason] || String(reason || '');
const notWoken = (id, reason) => {
  const name = `<strong>@${escHtml(id)}</strong>`;
  return reason ? t('{name} was not woken: {reason}', { name, reason: escHtml(notWokenReason(reason)) }) : t('{name} was not woken', { name });
};

function wakeStatusEntriesForSeq(state, seq) {
  const raw = mapGet(state?.wakeStatusBySeq, Number(seq)) ?? mapGet(state?.wakeStatusBySeq, seq);
  if (!raw) return [];
  const entries = raw instanceof Map ? [...raw.values()] : Object.values(raw);
  return entries.filter((e) => e?.agent && ['grace', 'waking', 'failed', 'blocked'].includes(String(e.phase || '').toLowerCase()));
}

function deliveryForSeq(state, seq) {
  const raw = mapGet(state?.deliveryBySeq, Number(seq)) ?? mapGet(state?.deliveryBySeq, seq);
  if (!raw || typeof raw !== 'object') return null;
  const delivered = Array.isArray(raw.delivered) ? raw.delivered : [];
  const undelivered = Array.isArray(raw.undelivered) ? raw.undelivered : [];
  const warnings = Array.isArray(raw.warnings) ? raw.warnings : [];
  return delivered.length || undelivered.length || warnings.length ? { delivered, undelivered, warnings } : null;
}

function computeMessageWakeState(m, state) {
  if (!m || m.deleted_at) return { entries: [], nudgeTargets: [] };
  const rawMap = mapGet(state?.wakeStatusBySeq, Number(m.seq)) ?? mapGet(state?.wakeStatusBySeq, m.seq);
  return {
    entries: wakeStatusEntriesForSeq(state, m.seq),
    nudgeTargets: state?.runsUnknown ? [] : findUnansweredWakeTargets(m, {
      messages: state?.messages || [],
      liveRuns: state?.liveRuns || [],
      wakeStatusForSeq: rawMap || null,
      reachability: state?.reachability || null,
      channelRoster: state?.channelRoster || null,
      managed: state?.managed || {},
      defaultHuman: state?.publicConfig?.defaultHuman || 'human',
      currentSender: state?.currentSender || '',
      followups: state?.followups || null,
      nowMs: state?._nowMs ?? Date.now(),
    }),
  };
}

/** What became of a message that was sent while an AI was working. */
function followupChip(m, f, state, owner) {
  const run = (state.liveRuns || []).find((r) => r.agent === f.agent);
  const name = `<strong>@${escHtml(f.agent)}</strong>`;
  const unread = ['cancelled', 'not_started', 'retried'].includes(f.status);
  let text = '', btns = '';
  if (unread) text = t('{name} did not read this', { name });
  else if (f.followup === 'read') text = t('{name} read this while working', { name });
  else if (f.followup === 'late') text = `${t('Too late for that answer.')}${f.status === 'done' ? ` ${t('{name} answered this on its own.', { name })}` : ['queued', 'running'].includes(f.status) ? ` ${t('{name} answers this next.', { name })}` : ''}`;
  else if (f.followup === 'handed') text = run?.status === 'awaiting_approval' ? t('{name} hears this once its request is answered', { name }) : t('{name} reads this at its next step', { name });
  else if (f.followup === 'waiting') {
    text = t('{name} reads this when it finishes', { name });
    const { overrides } = m.meta || {};
    const later = m.delivery_mode === 'queue' && hearsWhen(run, {
      channel: m.channel, root: m.reply_to, planMode: overrides?.planMode, ownFolder: overrides?.worktreeCwd, isOwner: m.sender === (state.publicConfig?.defaultHuman || 'human'),
    }) !== 'after';
    const act = (what, label) => btn('btn-secondary btn-xs msg-wake-btn', `data-followup-${what}="${escHtml(f.run_id)}" data-followup-agent="${escHtml(f.agent)}"`, label);
    if (owner) btns = (later ? act('now', t('Send now')) : '') + act('remove', t('Remove'));
  }
  return text ? wakeChip(`msg-followup ${agentHueClass(f.agent)}${f.followup === 'read' && !unread ? ' is-read' : ''}`, '', text, ` data-followup="${escHtml(unread ? 'unread' : f.followup)}"`, btns) : '';
}

const wakeChip = (cls, dot, textHtml, attrs = '', btns = '') =>
  `<div class="msg-wake-chip ${cls}"${attrs}>${dot ? `<span class="reach-dot reach-dot-${dot}" aria-hidden="true"></span>` : ''}${textHtml ? `<span class="msg-wake-text">${textHtml}</span>` : ''}${btns}</div>`;

const nameList = (names) => joinNames(names.map((n) => `<strong>${escHtml(n)}</strong>`));

/** One calm line for every AI that runs in its own app, whatever number of them you called. */
const ownAppLine = (ids, seq, ch, state, owner) => {
  const many = ids.length > 1;
  const nameOf = (id) => (state.agents || []).find((a) => a.id === id)?.display_name || id;
  const at = `data-wake-seq="${seq}" data-wake-channel="${escHtml(ch)}"`;
  const actions = owner
    ? ids.map((id) => btn('msg-own-app-btn', `data-wake-agent="${escHtml(id)}" ${at} title="${t('Start a second {name} in this room', { name: escHtml(nameOf(id)) })}"`, t('Start {name} here', { name: escHtml(nameOf(id)) }))).join('') +
      btn('msg-own-app-btn', `data-enable-auto-wake-agent="${escHtml(ids.join(','))}" ${at} title="${many ? t('From now on, start them here whenever you call') : t('From now on, start it here whenever you call')}"`, t('Always do this'))
    : '';
  return `<div class="msg-own-app" data-wake-reason="external_app_protected"><span>${many
    ? t('{names} run in their own apps and answer when they check this room.', { names: nameList(ids.map(nameOf)) })
    : t('{name} runs in its own app and answers when it checks this room.', { name: nameList(ids.map(nameOf)) })}</span>${actions}</div>`;
};

/** An AI on this computer that is being called for the first time. It has no entry of its own until it starts. */
function firstCall(id, state, seq) {
  const r = (state.reachability?.agents || []).find((one) => String(one?.id).toLowerCase() === id);
  return r && wakeStatusEntriesForSeq(state, seq).some((e) => String(e.agent).toLowerCase() === id) ? { id: r.id, display_name: shortName(r.label) } : null;
}

/** Who you called in a message, and who has answered: [{ id, name, status: 'waiting'|'working'|'answered'|'failed', seq }]. */
export function calledAgents(m, state) {
  const human = state.publicConfig?.defaultHuman || 'human';
  const me = state.currentSender || human;
  if (!m || m.deleted_at || (m.sender !== me && m.sender !== human && !m.meta?.outside) || getBlindRound(m) || getCompareTargets(m).length >= 2) return [];
  const seq = Number(m.seq);
  const later = (state.messages || []).filter((o) => o && !o.deleted_at && o.channel === m.channel && Number(o.seq) > seq && o.kind !== 'status');
  const live = new Set((state.liveRuns || []).filter((r) => r?.agent && (!r.channel || r.channel === m.channel)).map((r) => String(r.agent).toLowerCase()));
  const byId = new Map((state.agents || []).map((a) => [String(a.id).toLowerCase(), a]));
  return [...new Set([...(m.mentions || []), ...(m.to || [])].map((id) => String(id).toLowerCase()))]
    .map((id) => byId.get(id) || firstCall(id, state, m.seq))
    .filter((a) => a && a.id !== human && a.id !== me && !isTeammateAgent(a))
    .map((a) => {
      const here = (state.reachability?.agents || []).find((r) => r.id === a.id)?.managed_id;
      const from = later.filter((o) => o.sender === a.id || (here && o.sender === here));
      // An answer to a later message of yours is not an answer to this one.
      const answer = from.find((o) => Number(o.reply_to) === seq) || from.find((o) => !o.reply_to || Number(o.reply_to) < seq || later.some((x) => x.seq === o.reply_to && x.sender !== me && x.sender !== human));
      return { id: a.id, name: shortName(a.display_name) || a.id, status: answer ? (answer.meta?.status === 'error' ? 'failed' : 'answered') : live.has(a.id.toLowerCase()) || live.has(String(here || '').toLowerCase()) ? 'working' : 'waiting', seq: answer?.seq || 0 };
    });
}

/** One ring for each AI you called. It fills when that AI has answered; press it to go to the answer. */
export function renderCallRings(m, state) {
  // What happened to a message sent while an AI works has a line of its own.
  const told = state.followups?.get(Number(m.seq));
  const all = calledAgents(m, state);
  // An AI that failed has said so in the room. Among several it keeps its place, or it would look as if everyone had answered.
  const called = all.filter((c) => (c.status !== 'failed' || all.length > 1) && (c.status === 'answered' || !told?.get(c.id)?.followup));
  const answered = called.filter((c) => c.status === 'answered').length;
  const human = state.publicConfig?.defaultHuman || 'human';
  // One answer needs its ring only until you write the next message.
  const past = called.length === 1 && answered && (state.messages || []).some((o) => o && Number(o.seq) > Number(m.seq) && o.channel === m.channel && [m.sender, human].includes(o.sender));
  if (!called.length || past) return '';
  const calling = new Map(wakeStatusEntriesForSeq(state, m.seq).filter((e) => ['grace', 'waking'].includes(e.phase)).map((e) => [String(e.agent).toLowerCase(), e]));
  const rings = called.map((c) => {
    const name = escHtml(c.name);
    const text = c.status === 'answered' ? t('{name} answered', { name }) : c.status === 'failed' ? t('{name} failed', { name }) : c.status === 'working' ? t('{name} is working', { name }) : t('{name} has not answered yet', { name });
    const cls = `call-ring is-${c.status}${c.status === 'waiting' && calling.has(c.id.toLowerCase()) ? ' is-calling' : ''} ${agentHueClass(c.id)}`;
    if (called.length > 1) {
      const inside = `<span class="${cls}" aria-hidden="true"></span><span>${c.status === 'failed' ? text : name}</span>`;
      return c.seq ? btn('call-name', `data-jump-seq="${Number(c.seq)}" data-jump-ch="${escHtml(m.channel)}" aria-label="${joined([text, t('Show the answer')], '. ')}"`, inside) : `<span class="call-name" role="img" aria-label="${text}">${inside}</span>`;
    }
    return c.seq
      ? btn(cls, `data-jump-seq="${Number(c.seq)}" data-jump-ch="${escHtml(m.channel)}" title="${text}" aria-label="${joined([text, t('Show the answer')], '. ')}"`, '')
      : `<span class="${cls}" role="img" title="${text}" aria-label="${text}"></span>`;
  }).join('');
  const waiting = called.filter((c) => c.status !== 'answered');
  const names = escHtml(called[0].name);
  // With several, each ring has its name beside it and says the rest.
  const line = called.length > 1 ? '' : !waiting.length ? t('{name} answered', { name: escHtml(called[0].name) })
    : waiting.every((c) => c.status === 'working') ? tn(1, '{names} is on it', '{names} are on it', { names })
    : waiting.every((c) => calling.has(c.id.toLowerCase())) ? t('Calling {name}…', { name: names }) : t('Waiting for {names}', { names });
  // An AI with an open window of its own gets a few seconds to answer there.
  const held = isTeammateView(state) ? null : waiting.map((c) => calling.get(c.id.toLowerCase())).find((e) => e?.phase === 'grace' && e.grace_ms > 1000);
  const go = held ? btn('msg-own-app-btn', `data-wake-agent="${escHtml(held.agent)}" data-wake-seq="${Number(m.seq)}" data-wake-channel="${escHtml(held.channel || m.channel)}" title="${t('Its own window has a moment to answer first')}"`, t('Don’t wait')) : '';
  return `<div class="msg-calls" role="group" aria-label="${t('Who you called')}">${rings}${line && `<span class="msg-calls-text">${line}</span>`}${go}</div>`;
}

/** An AI that Utazora knows and that is not installed. */
export const absentAi = (state, id) => (state?.onboarding?.aiSetup || []).find((ai) => !ai.of && !ai.found && ai.id === String(id).toLowerCase()) || null;

export function renderMessageWakeStrip(m, state) {
  const { entries, nudgeTargets } = computeMessageWakeState(m, state);
  const delivery = deliveryForSeq(state, m.seq);
  const followups = [...(state.followups?.get(Number(m.seq))?.values() || [])];
  if (!entries.length && !nudgeTargets.length && !delivery && !followups.length) return '';
  const owner = !isTeammateView(state);
  const ch = m.channel || '';
  const seq = Number(m.seq);
  const chips = [];
  const ownApp = [];
  // Once an AI has answered, why it was slow to start no longer matters.
  const called = calledAgents(m, state);
  const answered = called.filter((c) => ['answered', 'failed'].includes(c.status)).map((c) => c.id.toLowerCase());
  const ringed = new Set(called.map((c) => c.id.toLowerCase()));
  const busy = new Set(called.filter((c) => c.status !== 'waiting').map((c) => c.id.toLowerCase()));
  const handedOver = new Set();
  const shownAgents = new Set(answered);
  for (const f of followups) {
    shownAgents.add(f.agent.toLowerCase());
    if (f.followup === 'read' && answered.includes(f.agent.toLowerCase())) continue;
    chips.push(followupChip(m, f, state, owner));
  }

  for (const entry of entries) {
    const phase = String(entry.phase || '').toLowerCase();
    const agentId = String(entry.agent || '');
    if (answered.includes(agentId.toLowerCase())) continue;
    const ea = escHtml(agentId);
    const targetCh = entry.channel || ch;
    const baseAttr = ` data-wake-phase="${phase}" data-wake-chip-agent="${ea}"`;
    shownAgents.add(agentId.toLowerCase());
    if (['grace', 'waking'].includes(phase) && ringed.has(agentId.toLowerCase())) continue; // its ring says so
    if (phase === 'grace') {
      const wakeNow = owner ? btn('btn-secondary btn-xs msg-wake-btn', `data-wake-agent="${ea}" data-wake-seq="${seq}" data-wake-channel="${escHtml(targetCh)}"`, t('Don’t wait')) : '';
      chips.push(wakeChip('is-grace', 'auto_wake', t('Calling {name}…', { name: `<strong>@${ea}</strong>` }), baseAttr, wakeNow));
    } else if (phase === 'waking') {
      chips.push(wakeChip('is-waking', 'auto_wake', t('Starting {name}…', { name: `<strong>@${ea}</strong>` }), baseAttr));
    } else if (phase === 'blocked') {
      const rawReason = String(entry.reason || '').trim();
      if (rawReason === 'external_app_protected') {
        ownApp.push(agentId);
      } else {
        chips.push(wakeChip('is-blocked', 'blocked', notWoken(agentId, rawReason), baseAttr));
      }
    } else if (phase === 'failed') {
      const retryBtn = owner ? btn('btn-secondary btn-xs msg-wake-btn', `data-wake-agent="${ea}" data-wake-seq="${seq}" data-wake-channel="${escHtml(targetCh)}"`, t('Retry wake')) : '';
      const name = `<strong>@${ea}</strong>`;
      chips.push(wakeChip('is-failed', 'failed', entry.reason ? t('Could not wake {name}: {reason}', { name, reason: escHtml(notWokenReason(entry.reason)) }) : t('Could not wake {name}', { name }), baseAttr, retryBtn));
    }
  }

  if (delivery) {
    for (const u of delivery.undelivered) {
      const aid = String(u?.agent || '').trim();
      if (!aid || shownAgents.has(aid.toLowerCase())) continue;
      shownAgents.add(aid.toLowerCase());
      const reason = String(u?.reason || '').trim();
      const attr = ` data-delivery-agent="${escHtml(aid)}"`;
      const absent = reason === 'not_installed' && absentAi(state, aid);
      if (reason === 'external_app_protected') ownApp.push(aid);
      else if (absent) chips.push(wakeChip('msg-delivery-chip', '', t('{name} is not on this computer yet', { name: `<strong>${escHtml(absent.name)}</strong>` }), attr, owner ? btn('btn-secondary btn-xs msg-wake-btn', 'data-open-ai-apps="1"', t('Set up {name}', { name: escHtml(absent.name) })) : ''));
      else chips.push(wakeChip('msg-delivery-chip is-warn', 'blocked', notWoken(aid, reason), attr));
    }
    const receipts = new Map();
    for (const entry of delivery.delivered.filter((d) => d?.agent && !shownAgents.has(String(d.agent).toLowerCase()))) {
      const arrived = ['waiter', 'push', 'bus'].includes(entry.via), id = String(entry.agent).toLowerCase();
      if (arrived) handedOver.add(id);
      // Its ring already says that this AI was called.
      if ((arrived || ['auto_wake', 'managed'].includes(entry.via)) && ringed.has(id)) continue;
      const how = ['external_inbox', 'human_inbox', 'external_online'].includes(entry.via) ? 'inbox' : arrived ? 'delivered' : 'queued';
      if (!receipts.has(how)) receipts.set(how, []);
      receipts.get(how).push(entry);
    }
    for (const [how, list] of receipts) {
      const names = list.map((d) => `<strong>@${escHtml(d.agent)}</strong>${d.status && d.status !== 'queued' ? ` (${escHtml(codeText(d.status))})` : ''}`).join(', ');
      chips.push(wakeChip('msg-delivery-chip is-delivered', 'online', how === 'inbox' ? t('Saved to inbox {names}', { names }) : how === 'delivered' ? t('Delivered to {names}', { names }) : t('Queued {names}', { names })));
    }
    if (!delivery.undelivered.length && delivery.warnings.length) {
      for (const w of delivery.warnings.slice(0, 3)) {
        const text = String(w || '').trim();
        if (text) chips.push(wakeChip('msg-delivery-chip is-warn', 'blocked', escHtml(text)));
      }
    }
  }

  // An AI that has the message gets time to answer before you are asked to call it again.
  const fresh = (state?._nowMs ?? Date.now()) - Date.parse(m.created_at) < 90_000;
  for (const agentId of owner ? nudgeTargets : []) {
    if ((fresh && handedOver.has(String(agentId).toLowerCase())) || busy.has(String(agentId).toLowerCase())) continue;
    const ea = escHtml(agentId);
    const nudgeBtn = btn(
      'btn-secondary btn-xs msg-wake-now-btn',
      `data-wake-agent="${ea}" data-wake-seq="${seq}" data-wake-channel="${escHtml(ch)}" title="${t('Start @{id} so it answers this message', { id: ea })}"`,
      `<span>${t('Call @{id} again', { id: ea })}</span>`,
    );
    chips.push(wakeChip('is-nudge', '', '', ` data-wake-phase="nudge" data-wake-chip-agent="${ea}"`, nudgeBtn));
  }
  if (ownApp.length) chips.push(ownAppLine(ownApp, seq, ch, state, owner));
  return chips.some(Boolean) ? `<div class="msg-wake-strip" data-wake-strip-seq="${seq}" role="status" aria-live="polite">${chips.join('')}</div>` : '';
}

const wrapWaysOn = (buttons) => (buttons ? `<div class="msg-ways-on">${buttons}</div>` : '');

/** Also the AIs that a mention starts here for the first time. */
const knownHandles = (state) => [...(state.agents || []), ...(state.reachability?.agents || []).filter((r) => r?.state === 'auto_wake')].map((a) => a.id);

export function renderMessageHtml(
  m,
  state,
  { grouped = false, inThread = false, knownAgents: precomputedKnownAgents = null, agentsById = null, channelsByName = null } = {},
) {
  const knownAgents = precomputedKnownAgents || knownHandles(state);
  const hue = m.meta?.outside ? 'hue-system' : agentHueClass(m.sender);
  const author = m.meta?.outside ? { id: m.sender, metadata: { teammate: true } } : (agentsById ? agentsById.get(m.sender) : state.agents.find((a) => a.id === m.sender)) || { id: m.sender || 'system' };
  const card = ['handoff', 'decision', 'alert', 'proposal'].includes(m.kind);
  const recorded = m.delivered_to?.map((d) => d.agent) || [];
  const declared = m.edited_at ? m.to || [] : [...(m.to || []), ...(m.mentions || [])];
  const addresses = card ? [...new Set(recorded.length ? recorded : declared)].filter(Boolean) : [];
  const direction = addresses.length ? `<span class="card-address"><span aria-hidden="true">→</span> <span class="sr-only">${t('Recipients')} </span>${addresses.map((id) => `@${escHtml(id)}`).join(', ')}</span>` : '';
  const severity = card && (m.meta?.card?.severity || /^\s*\[(critical|high|medium|low)\]/i.exec(m.subject || m.body || '')?.[1]);
  const severityBadge = /^(critical|high|medium|low)$/i.test(severity || '') ? pill(codeText(severity)) : '';
  const currentActor = state.currentSender || state.publicConfig.defaultHuman || 'human';
  const msgCh = channelsByName ? channelsByName.get(m.channel) : (state.channels || []).find((c) => c.name === m.channel);
  const chBadge = !inThread && state.channel === 'all' ? `<button type="button" class="tag-pill clickable" data-switch-ch="${escHtml(m.channel)}">#${escHtml(msgCh?.display_name || m.channel)}</button>` : '';
  const kindBadge = m.kind && m.kind !== 'chat' && m.kind !== 'proposal' && m.kind !== m.sender ? pill(codeText(m.kind), `tag-kind-${escHtml(m.kind)}`) : '';
  const pinnedBadge = m.pinned ? `<span class="tag-pill tag-kind-pinned">${t('pinned')}</span>` : '';

  const blindRound = getBlindRound(m);
  const compareAgents = getCompareTargets(m);
  const isBlindSealedReply = Boolean(m.meta?.blind_sealed === true && !m.deleted_at);
  const isBlindRevealedReply = Boolean(m.meta?.blind_round_id && m.meta?.blind_sealed === false && !m.deleted_at);
  const blindSubmitted = blindRound ? blindRound.targets.filter((id) => blindRound.submitted.includes(id)).length : 0;
  const compareBadge = blindRound
    ? blindRound.status === 'revealed'
      ? `<span class="tag-pill tag-blind-revealed">${iconSvg('shield')}<span>${t('Blind')}</span></span>`
      : `<span class="tag-pill tag-blind-sealed">${iconSvg('eyeOff')}<span>${t('Blind')}</span></span>`
    : isBlindSealedReply ? `<span class="tag-pill tag-blind-sealed">${iconSvg('lock')}<span>${t('Sealed')}</span></span>`
    : isBlindRevealedReply ? `<span class="tag-pill tag-blind-revealed">${iconSvg('shield')}<span>${t('Blind · Independent')}</span></span>`
    : compareAgents.length >= 2 ? `<span class="tag-pill tag-kind-handoff">${tn(compareAgents.length, 'Compare · {n} agent', 'Compare · {n} agents')}</span>` : '';

  const imported = m.meta?.imported; // A conversation from another app is one thread, and reads as a plain chat in its room.
  const about = !inThread && aboutOf(m, (seq) => (state.messages || []).find((o) => o.seq === seq)); // What a verdict or a fix is about, in place of the start of its thread.
  const quoted = about ? { sender: about.sender, preview: withoutVerdict(about) } : m.reply_preview;
  const replyQuote = !inThread && m.reply_to && !imported && !m.meta?.checks && !m.meta?.fixes // those name their message themselves
    ? btn(
        'reply-quote',
        `data-open-thread="${m.reply_to}"`,
        `<span>↳ #${about ? about.seq : m.reply_to}${quoted ? ` ${escHtml(senderHandle(quoted.sender))}` : ''}</span>` +
        (quoted?.preview ? `<span class="reply-quote-text">${escHtml(previewText(quoted.preview))}</span>` : ''),
      )
    : '';
  const files = (m.files || []).filter((f) => !String(m.body || '').includes(` title=${f}\n`)); // that one stands over its lines already
  const filesHtml = !isBlindSealedReply && files.length
    ? `<div class="msg-files">${files.map((f) =>
        btn('file-chip', `data-open-file="${escHtml(f)}" data-copy-text="${escHtml(f)}" title="${t('Open {name}', { name: escHtml(f) })}"`, `${iconSvg('file')}<span>${escHtml(f)}</span>`),
      ).join('')}</div>`
    : '';
  const attachments = !isBlindSealedReply && Array.isArray(m.meta?.attachments) ? m.meta.attachments : [];
  const attachmentsHtml = attachments.length
    ? `<div class="msg-files msg-attachments">${attachments.map((att) => {
        const fname = String(att.filename || att.name || t('attachment'));
        const sz = att.size ? ` (${att.size >= 1024 ? `${(att.size / 1024).toFixed(1)} KB` : `${att.size} B`})` : '';
        return att.id
          ? btn('file-chip', `data-download-attachment="${escHtml(att.id)}" data-download-name="${escHtml(fname)}" title="${t('Download {name}', { name: escHtml(fname) })}"`, `${iconSvg('paperclip')}<span>${escHtml(fname)}${escHtml(sz)}</span>`)
          : `<span class="file-chip">${iconSvg('paperclip')}<span>${escHtml(fname)}${escHtml(sz)}</span></span>`;
      }).join('')}</div>`
    : '';

  let screenshotHtml = '';
  if (!isBlindSealedReply && m.meta?.screenshot && !m.deleted_at) {
    const count = Math.min(MAX_SCREENSHOTS, Math.max(1, Number(m.meta.screenshot_count) || 1));
    const btns = Array.from({ length: count }, (_, i) => {
      const of = { n: i + 1, total: count, name: escHtml(m.sender) };
      return btn(
        'message-screenshot',
        `data-view-screenshot="${Number(m.seq)}" data-image-index="${i}" aria-label="${count > 1 ? t('Open screenshot {n} of {total}', of) : t('Open screenshot')}"`,
        `<img src="${escHtml(screenshotUrl(m.seq, i, state.workspaceId))}" alt="${count > 1 ? t('Screenshot {n} of {total} from {name}', of) : t('Screenshot from {name}', of)}" loading="lazy" />`,
      );
    }).join('');
    screenshotHtml = count > 1 ? `<div class="screenshot-gallery">${btns}</div>` : btns;
  }

  const proposalHtml = !isBlindSealedReply && m.kind === 'proposal' && !m.deleted_at ? renderProposalCard(m, !isTeammateView(state), state.publicConfig?.defaultHuman || 'human') : '';
  const visualHtml = !isBlindSealedReply && !m.deleted_at && (m.meta?.has_visual || m.meta?.visual_html) ? renderVisualReplyCard(m) : '';
  const ackHtml = m.ack_required && !m.deleted_at ? renderAckReceiptBar(m, currentActor) : '';
  const reactionsHtml = Object.entries(m.reactions || {})
    .map(([rx, users]) => btn(
      `reaction-pill ${users.includes(currentActor) ? 'reacted' : ''}`,
      `data-react-seq="${m.seq}" data-reaction="${escHtml(rx)}" title="${escHtml(users.map((u) => `@${u}`).join(', '))}"`,
      `<span>${rx === 'ack' ? t('ack') : escHtml(rx)}</span><span>${users.length}</span>`,
    ))
    .join('');

  const replyCount = (m.reply_count || 0) - (Number(imported?.replies) || 0);
  const threadPill = !inThread && ((card && m.kind !== 'proposal') || compareAgents.length >= 2 || replyCount > 0)
    ? `<button type="button" class="thread-pill" data-open-thread="${m.seq}">${
        blindRound
          ? blindRound.status === 'sealed' ? t('Open thread') : t('Compare replies ({n}/{total})', { n: Math.max(m.reply_count || 0, blindSubmitted), total: blindRound.targets.length })
          : compareAgents.length >= 2 ? t('Compare replies ({n}/{total})', { n: m.reply_count || 0, total: compareAgents.length })
          : replyCount > 0 ? plural(replyCount, 'reply', 'replies') : t('Open thread')
      }</button>`
    : '';
  const quickAckBtn = card && state.uiMode !== 'simple' && m.kind !== 'proposal' && !m.ack_required && !m.reactions?.ack?.length
    ? btn('reaction-pill', `data-react-seq="${m.seq}" data-reaction="ack" title="${t('Acknowledge this message')}"`, t('Ack'))
    : '';
  const footerHtml = reactionsHtml || threadPill ? `<div class="msg-footer">${threadPill}${quickAckBtn}${reactionsHtml}</div>` : '';

  const atLimit = Boolean(m.meta?.limit) && !isBlindSealedReply && !m.deleted_at;
  const limitHtml = atLimit
    ? `<div class="limit-wait" data-limit-notice="${Number(m.seq)}" data-limit-agent="${escHtml(m.sender)}">${renderLimitWait(m.seq, state.managed?.[m.sender]?.state?.plan_limits)}</div>`
    : '';
  const hasMeta = !isBlindSealedReply && hasRunMetaData(m.meta) && !(atLimit && !m.meta.tools?.length);
  const canRecover = hasMeta && !atLimit && m.meta.managed && !m.deleted_at && ['error', 'interrupted'].includes(m.meta.status) && state.publicConfig?.currentActor?.role !== 'teammate';
  const canRetry = canRecover && m.meta.run_id && m.meta.recovery?.can_retry && !(state.liveRuns || []).some((r) => r?.agent === m.sender && r.run_id !== m.meta.run_id)
    && !(state.messages || []).some((o) => o && Number(o.seq) > Number(m.seq) && o.sender === m.sender && o.channel === m.channel);
  const runMetaHtml = hasMeta
    ? renderRunMeta(m.meta, { uiMode: state.uiMode || 'full', seq: m.seq }) +
      wrapWaysOn((canRecover && m.meta.error_kind === 'auth' && state.onboarding?.aiSetup?.some((ai) => ai.signIn && String(m.body).includes(`\n${ai.command}\n`)) ? btn('btn-secondary btn-xs', 'data-open-ai-apps="1"', `${iconSvg('key')}${t('Sign in')}`) : '') +
      (canRetry ? btn('btn-secondary btn-xs', `data-failed-retry="${escHtml(String(m.meta.run_id))}"`, `${iconSvg('refresh')}${t('Retry')}`) : '') +
      (canRecover ? `<button type="button" class="btn-secondary btn-xs" data-recover-thread="${Number(m.seq)}">${iconSvg('send')}${t('Continue with another agent')}</button>` : '')) +
      (m.meta.error_detail ? `<details class="error-detail"><summary>${t('Details')}</summary><pre>${escHtml(String(m.meta.error_detail))}</pre></details>` : '')
    : '';
  const blindFeedBarHtml = !inThread && blindRound && !m.deleted_at ? renderBlindRoundBar(blindRound, { inline: true, owner: !isTeammateView(state) }) : '';
  const sealedPlaceholder = isBlindSealedReply
    ? `<div class="msg-blind-sealed-card" data-blind-sealed="true" data-blind-round-id="${escHtml(m.meta?.blind_round_id || '')}">
        <span class="msg-blind-sealed-icon" aria-hidden="true">${iconSvg('eyeOff')}</span>
        <div class="msg-blind-sealed-copy"><strong>${t('Sealed until all models submit')}</strong><span class="mono-meta">${t('Hidden to prevent anchoring until this blind round reveals')}</span></div>
        ${m.meta?.blind_round_id && !isTeammateView(state) ? `<button type="button" class="btn-secondary btn-xs blind-reveal-inline-btn" data-reveal-blind="${escHtml(m.meta.blind_round_id)}">${iconSvg('eye')}<span>${t('Reveal now')}</span></button>` : ''}
      </div>`
    : '';
  const wakeStripHtml = !m.deleted_at ? renderMessageWakeStrip(m, state) : '';
  const callRingsHtml = renderCallRings(m, state);
  const workHtml = isBlindSealedReply || m.deleted_at || isTeammateView(state) ? ''
    : renderWorkRow(m, { agents: m.meta?.work ? state.handoverAgents?.(m.channel) : [], nameOf: (id) => state.agents.find((a) => a.id === id)?.display_name || id });
  const answerHtml = renderAnswerState(m, { owner: !isTeammateView(state), seal: SEAL });
  // Only the newest change has the button, and not where the room checks by itself. Otherwise it is in the "…" menu.
  const newestChange = Number(m.meta?.diff_files) > 0 && !(state.messages || []).some((o) => o.seq > m.seq && o.channel === m.channel && Number(o.meta?.diff_files) > 0);
  const newest = newestChange || !m.meta?.diff_files, nameOf = (id) => state.agents?.find((a) => a.id === id)?.display_name || id;
  const offersCheck = canCheck(m, state) && (m.meta?.check ? newest && isUnclear(m.meta.check) : newestChange && (m.meta.status || 'done') === 'done' && !state.checkerOf?.(m.channel));
  const checkHtml = isBlindSealedReply ? '' : renderCheck(m, { owner: !isTeammateView(state), seal: SEAL, checker: offersCheck ? state.checkerFor?.(m) : null, newest, nameOf });

  const markdown = (text) => renderMarkdown(text, knownAgents);
  const { ids = [], text: tail = '' } = m.meta?.asks || {}, said = () => {
    if (!tail || !m.body.endsWith(tail)) return markdown(m.body);
    const attrs = inThread ? '' : ` data-asks="${escHtml(ids.join(' '))}"${ids.some((id) => state.openAsks?.has(id)) ? ' hidden' : ''}`;
    return `${markdown(m.body.slice(0, -tail.length).trim())}<div${attrs}>${markdown(tail)}</div>`;
  };
  const renderedBody = isBlindSealedReply ? sealedPlaceholder : `<div class="msg-body">${renderAsked(m, markdown, nameOf) || renderVerdict(m, markdown) || said()}</div>`;
  const bodyBlock = state.editingSeq === m.seq
    ? `<div class="inline-edit-box">
        <textarea class="field-textarea" data-edit-textarea="${m.seq}" rows="3">${escHtml(m.body)}</textarea>
        <p class="inline-edit-hint">${t("Edits don't notify people. Ctrl+Enter to save, Esc to cancel.")}</p>
        <div class="inline-edit-actions">
          <button type="button" class="btn-secondary btn-xs" data-edit-as-new="${m.seq}" title="${t('Copy this text into the composer as a draft')}">${t('Send as new message…')}</button>
          <span class="flex-1"></span>
          <button type="button" class="btn-secondary btn-xs" data-cancel-edit="true">${t('Cancel')}</button>
          <button type="button" class="btn-primary btn-xs" data-save-edit="${m.seq}">${t('Save')}</button>
        </div>
      </div>`
    : renderedBody;

  const seqNum = Number(m.seq);
  const isSpeaking = Number(state?.speakingSeq) === seqNum && seqNum > 0;
  const findState = state?.findInThread?.open ? state.findInThread : null;
  const isFindActive = Boolean(!inThread && findState && Number(findState.activeSeq) === seqNum && seqNum > 0);
  const isFindMatch = Boolean(!inThread && findState && Array.isArray(findState.matches) && findState.matches.includes(seqNum));
  const actBtn = (attrs, title, label, cls = '') =>
    btn(`msg-act-btn${cls ? ` ${cls}` : ''}`, `${attrs} title="${title}"`, label);
  const readAloudBtn = actBtn(
    `data-read-aloud-seq="${m.seq}" aria-label="${t('Read message aloud')}" aria-pressed="${isSpeaking ? 'true' : 'false'}"`,
    isSpeaking ? t('Stop reading aloud') : t('Read message aloud'),
    iconSvg('volume'),
    `msg-act-read-aloud${isSpeaking ? ' is-active' : ''}`,
  );
  const copyMsgBtn = actBtn(`data-copy-msg="${m.seq}"`, t('Copy message text'), iconSvg('copy'));
  const ackActBtn = state.uiMode !== 'simple' && (inThread || !quickAckBtn) && m.kind !== 'proposal' && !m.ack_required && m.sender !== currentActor && !m.reactions?.ack?.includes(currentActor)
    ? actBtn(`data-react-seq="${m.seq}" data-reaction="ack"`, t('Acknowledge this message'), t('Ack')) : '';
  const moreBtn = actBtn(`data-msg-menu="${m.seq}" aria-label="${t('More actions for message #{n}', { n: m.seq })}" aria-haspopup="menu"`, t('More actions'), iconSvg('more'));
  const subjectHtml = m.subject ? `<div class="msg-subject">${escHtml(previewText(m.subject))}</div>` : '';
  const handoffHtml = !isBlindSealedReply && m.meta?.handoff ? renderHandoffCard(m.meta.handoff) : '';
  const mergedFromCh = !isBlindSealedReply && m.meta?.merged_from_channel ? String(m.meta.merged_from_channel) : '';
  const mergedFromLabel = mergedFromCh ? String(m.meta?.merged_from_label || mergedFromCh) : '';
  const mergedMsgCount = Number(m.meta?.merged_message_count || 0);
  const mergedBackHtml = mergedFromCh
    ? `<div class="msg-merged-pill">${iconSvg('gitMerge')}<span>${t('Pulled back from {room}', { room: `<strong>#${escHtml(mergedFromLabel)}</strong>` })}${mergedMsgCount > 0 ? ` (${plural(mergedMsgCount, 'msg')})` : ''}</span><button type="button" class="btn-ghost-xs msg-merged-link" data-switch-ch="${escHtml(mergedFromCh)}">${t('View history')}</button></div>`
    : '';

  if (inThread) {
    return `<article class="thread-item msg-card ${hue} ${m.seq === state.threadData?.root?.seq ? 'is-root' : ''}${isBlindSealedReply ? ' is-blind-sealed' : ''}${isSpeaking ? ' is-speaking' : ''}" data-seq="${m.seq}">
      <div class="thread-item-head">
        <div class="msg-head">
          ${outsideIdentity(m) || senderIdentity(m.sender, state)}<span class="mono-meta">${btn('seq-link', `data-jump-seq="${m.seq}" data-jump-ch="${escHtml(m.channel)}" title="${t('Show #{n} in the room', { n: m.seq })}"`, `#${m.seq}`)} · ${escHtml(formatTime(m.created_at))}</span>
          ${direction}${kindBadge}${severityBadge}${compareBadge}${editedDetail(m)}
        </div>
        <div class="thread-actions" role="toolbar" aria-label="${t('Thread message actions')}">
          ${readAloudBtn}${ackActBtn}${copyMsgBtn}${moreBtn}
        </div>
      </div>
      ${subjectHtml}${mergedBackHtml}${handoffHtml}${renderedBody}${limitHtml}${visualHtml}${proposalHtml}${ackHtml}${runMetaHtml}${checkHtml}${screenshotHtml}${attachmentsHtml}${filesHtml}${workHtml}${answerHtml}${callRingsHtml}${wakeStripHtml}
      ${reactionsHtml ? `<div class="msg-footer">${reactionsHtml}</div>` : ''}
    </article>`;
  }

  const hideHead = grouped && !m.subject && !kindBadge && !chBadge && !pinnedBadge && !compareBadge && !m.ack_required && !m.edited_at;
  const msgMeta = m.meta || {};
  const msgCpRef = String(msgMeta.checkpoint_before || msgMeta.checkpoint_after || '');
  const canUndo = !isBlindSealedReply && !isTeammateView(state) && isAiMessage(m, state) && (msgCpRef || Number(msgMeta.diff_files || 0) > 0);
  const undoQuickBtn = canUndo
    ? actBtn(`data-rewind-seq="${m.seq}" data-checkpoint-ref="${escHtml(msgCpRef)}"`, t('Undo file changes or rewind back to before this reply'), `${iconSvg('rewind')} ${t('Undo')}`, 'msg-act-undo')
    : '';
  const feedActions = [
    undoQuickBtn,
    readAloudBtn,
    ackActBtn,
    actBtn(`data-reply-seq="${m.seq}" data-reply-sender="${escHtml(m.sender)}"`, t('Reply'), iconSvg('reply')),
    actBtn(`data-open-thread="${m.seq}"`, t('Open thread'), t('Thread')),
    copyMsgBtn,
    moreBtn,
  ].join('');
  const rowClasses = [
    'msg-row msg-card', hue, `kind-${escHtml(m.kind || 'chat')}`,
    grouped ? 'grouped' : '', m.pinned ? 'pinned' : '',
    isBlindSealedReply ? 'is-blind-sealed' : '', isSpeaking ? 'is-speaking' : '',
    isFindMatch ? 'is-find-match' : '', isFindActive ? 'is-find-active' : '',
  ].filter(Boolean).join(' ');
  const msgHeadHtml = hideHead ? '' : `<div class="msg-head">
    ${outsideIdentity(m) || senderIdentity(m.sender, state)}
    <span class="mobile-seq-meta"><span class="mobile-seq-num">#${m.seq} · </span>${escHtml(formatTime(m.created_at))}</span>
    ${direction}${chBadge}${kindBadge}${severityBadge}${pinnedBadge}${compareBadge}${editedDetail(m)}
  </div>`;
  return `<article class="${rowClasses}" data-seq="${m.seq}">
    <div class="msg-rail">
      ${btn('seq-link', `data-copy-text="#${m.seq}" title="${t('Copy #{n}', { n: m.seq })}"`, `#${String(m.seq).padStart(3, '0')}`)}
      <span class="rail-time">${escHtml(formatTime(m.created_at))}</span>
    </div>
    <div class="msg-avatar-col">${grouped ? '<span class="agent-swatch-bar" aria-hidden="true"></span>' : avatar(author, null, 'message', state.publicConfig.defaultHuman)}</div>
    <div class="msg-content">
      ${replyQuote}${msgHeadHtml}
      ${subjectHtml}${mergedBackHtml}${handoffHtml}${bodyBlock}${limitHtml}${visualHtml}${blindFeedBarHtml}${proposalHtml}${ackHtml}${runMetaHtml}${checkHtml}${screenshotHtml}${attachmentsHtml}${filesHtml}${workHtml}${answerHtml}${callRingsHtml}${wakeStripHtml}${footerHtml}
    </div>
    <div class="msg-actions" role="toolbar" aria-label="${t('Message actions')}">${feedActions}</div>
  </article>`;
}

const isTeammateView = (state) => state?.publicConfig?.currentActor?.role === 'teammate';
const isAiMessage = (m, state) => Boolean(m.sender && !m.meta?.outside && m.sender !== 'system' && m.sender !== (state?.publicConfig?.defaultHuman || 'human'));
const canCheck = (m, state) => !isTeammateView(state) && !m.deleted_at && !m.meta?.blind_sealed && !m.meta?.verdict && isAiMessage(m, state);

/** What the "…" button on a message offers: everything not worth a button on every row. */
const turnRefAttrs = (meta) => `data-checkpoint-from="${escHtml(meta?.checkpoint_before || '')}" data-checkpoint-to="${escHtml(meta?.checkpoint_after || '')}"`;

export function renderMessageMenu(m, state = {}, { inThread = false } = {}) {
  const seq = Number(m.seq);
  const owner = !isTeammateView(state);
  const mine = m.sender === (state.currentSender || state.publicConfig?.defaultHuman || 'human');
  const sealed = m.meta?.blind_sealed === true;
  const speaking = Number(state.speakingSeq) === seq;
  const checkpoint = String(m.meta?.checkpoint_before || m.meta?.checkpoint_after || '');
  const undoInBar = checkpoint || Number(m.meta?.diff_files || 0) > 0;
  const full = state.uiMode !== 'simple';
  const work = [
    menuItem(canCheck(m, state) && state.checkerFor?.(m), `data-check-menu="${seq}"`, t('Ask for a check…')),
    // A reply that lists its changed files has this button in its own line.
    menuItem(full && owner && !sealed && m.meta?.checkpoint_before && m.meta?.checkpoint_after && !m.meta?.diff_files, `data-open-turn-diff ${turnRefAttrs(m.meta)} data-dev-only="1"`, t('View diff')),
    menuItem(owner && !inThread && !sealed && isAiMessage(m, state), `data-quick-handoff-seq="${seq}" data-quick-handoff-sender="${escHtml(m.sender)}" data-quick-handoff-ch="${escHtml(m.channel)}"`, t('Hand off to another agent…')),
    menuItem(full && owner && !inThread && !sealed && m.sender !== 'system', `data-fork-seq="${seq}" data-dev-only="1"`, t('Start a new room from here…')),
    menuItem(full && owner && !inThread && !sealed && m.meta?.managed && !undoInBar, `data-rewind-seq="${seq}" data-checkpoint-ref="" data-dev-only="1"`, t('Rewind to here…')),
  ].join('');
  const keep = [
    menuItem(!sealed, `data-read-aloud-seq="${seq}"`, speaking ? t('Stop reading aloud') : t('Read aloud')),
    menuItem(owner && !sealed, `data-remember-seq="${seq}"`, t('Save to memory…')),
    menuItem(owner && !sealed, `data-save-skill-seq="${seq}" data-dev-only="1"`, t('Save as a skill…')),
    menuItem(!sealed, `data-copy-prompt-link-seq="${seq}"`, t('Copy as a prompt link')),
    // A proposal is decided on its own card; an "approved" reaction there would look like that decision.
    menuItem(m.kind !== 'proposal', `data-react-seq="${seq}" data-reaction="approved"`, t('React “approved”')),
    menuItem(true, `data-react-seq="${seq}" data-reaction="done"`, t('React “done”')),
    menuItem(!inThread, `data-pin-seq="${seq}" data-pinned="${m.pinned ? 'true' : 'false'}"`, m.pinned ? t('Unpin') : t('Pin')),
    menuItem(!inThread && (owner || mine), `data-start-edit="${seq}"`, t('Edit')),
  ].join('');
  const remove = menuItem(!inThread && (owner || mine), `data-delete-seq="${seq}"`, t('Delete'), 'danger');
  return [work, keep, remove].filter(Boolean).join(MENU_SEP);
}

const DECIDED = { approved: t('Approved'), changes_requested: t('Changes requested'), rejected: t('Rejected') };
/** A paper is approved with a red seal, pressed on once. */
export const SEAL = '<svg class="seal" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11"/><path d="m7.2 12.4 3.2 3.2 6.4-6.8"/></svg>';

function renderProposalCard(m, owner, human, nowMs = Date.now()) {
  const raw = String(m.proposal_status || m.meta?.proposal?.status || 'pending').toLowerCase();
  const kind = String(m.meta?.proposal?.kind || '').trim();
  const seq = Number(m.seq);
  const pull = Number(m.meta?.proposal?.pull_request) || 0;
  const pullBtn = pull && owner ? `<button type="button" class="btn-secondary btn-xs proposal-pull" data-open-pull="${pull}" data-channel="${escHtml(m.channel)}">${iconSvg('pullRequest')}<span>${t('Open pull request {n}', { n: pull })}</span></button>` : '';
  const card = (cls, html) => `<div class="proposal-card ${cls}" data-proposal-seq="${seq}" role="group" aria-label="${t('Your decision')}">${html}${pullBtn}</div>`;
  const button = (cls, decision, label) => `<button type="button" class="${cls} btn-xs" data-decide-seq="${seq}" data-decision="${decision}">${label}</button>`;
  const kindHtml = kind ? `<span class="proposal-kind">${escHtml(kind)}</span>` : '';

  if (!DECIDED[raw]) {
    return card('is-pending', owner
      ? `${kindHtml}${button('btn-primary', 'approved', t('Approve'))}${button('btn-secondary', 'changes_requested', t('Request changes'))}${button('btn-ghost-danger', 'rejected', t('Reject'))}
        <input type="text" class="field-input compact proposal-note-input" data-decide-note-seq="${seq}" placeholder="${t('Add a note')}" maxlength="500" aria-label="${t('A note with your decision')}" />`
      : `${kindHtml}<span>${t('Only the owner can decide this.')}</span>`);
  }
  const by = String(m.proposal_decided_by || m.meta?.proposal?.decided_by || '').trim();
  const note = String(m.proposal_decision_note || m.meta?.proposal?.decision_note || '').trim();
  const at = m.proposal_decided_at || m.meta?.proposal?.decided_at || '';
  const justNow = Math.abs(nowMs - Date.parse(at)) < 4000;
  return card(`is-${raw}${justNow ? ' is-fresh' : ''}`,
    `${raw === 'approved' ? SEAL : ''}${kindHtml}<strong>${DECIDED[raw]}</strong>${by ? `<span class="proposal-by">${owner && by === human ? t('by you') : t('by {name}', { name: `@${escHtml(by)}` })}${at ? ` · ${escHtml(formatRelativeTime(at))}` : ''}</span>` : ''}${note ? `<p class="proposal-note">${escHtml(note)}</p>` : ''}`);
}

// A reply or an explicit MCP acknowledgement can be recorded without a reaction.
export function messageAcknowledgements(m) {
  const ackedMap = new Map();
  for (const a of Array.isArray(m.acks) ? m.acks : []) {
    if (typeof a === 'string' && a.trim()) ackedMap.set(a.trim().toLowerCase(), { id: a.trim(), at: '' });
    else if (a && (a.agent_id || a.agent)) {
      const id = String(a.agent_id || a.agent).trim();
      ackedMap.set(id.toLowerCase(), { id, at: a.acked_at || '' });
    }
  }
  for (const u of Array.isArray(m.reactions?.ack) ? m.reactions.ack : []) {
    const id = String(u || '').trim();
    if (id && !ackedMap.has(id.toLowerCase())) ackedMap.set(id.toLowerCase(), { id, at: '' });
  }
  return ackedMap;
}

function renderAckReceiptBar(m, currentActor) {
  const senderLower = String(m.sender || '').toLowerCase();
  const targets = [...new Set([
    ...(Array.isArray(m.to) ? m.to : []),
    ...(Array.isArray(m.mentions) ? m.mentions : []),
    ...(Array.isArray(m.delivered_to) ? m.delivered_to.map((d) => d?.agent) : []),
  ])].map((id) => String(id || '').trim()).filter((id) => id && id !== '*' && id.toLowerCase() !== 'all' && id.toLowerCase() !== senderLower);

  const ackedMap = messageAcknowledgements(m);
  const pending = targets.filter((id) => !ackedMap.has(id.toLowerCase()));
  const acked = [...ackedMap.values()];
  const actorLower = String(currentActor || '').toLowerCase();
  const canQuickAck = Boolean(actorLower && actorLower !== senderLower && !ackedMap.has(actorLower) && (!targets.length || pending.some((id) => id.toLowerCase() === actorLower)));

  const ackedPart = acked.map((a) => `<span class="ack-item ack-item-done" title="${escHtml(a.at ? t('Acked by @{id} at {time}', { id: a.id, time: formatTime(a.at) }) : t('Acked by @{id}', { id: a.id }))}">✓ @${escHtml(a.id)}</span>`).join(', ');
  const pendingPart = pending.length ? t('awaiting {names}', { names: pending.map((id) => `<span class="ack-item ack-item-pending" title="${t('Awaiting acknowledgement from @{id}', { id: escHtml(id) })}">@${escHtml(id)}</span>`).join(', ') }) : '';
  const summaryHtml = [ackedPart, pendingPart].filter(Boolean).join(' · ') || `<span class="ack-item ack-item-pending">${t('awaiting ack')}</span>`;
  const ackBtn = canQuickAck ? `<button type="button" class="btn-ghost-xs ack-action-btn" data-react-seq="${Number(m.seq)}" data-reaction="ack">${t('Ack')}</button>` : '';
  return `<div class="ack-receipt-bar" role="group" aria-label="${t('Acknowledgement status')}"><span class="ack-summary mono-meta">${t('Ack: {who}', { who: summaryHtml })}</span>${ackBtn}</div>`;
}

/** Render a structured handoff/claim/verdict card bar. */
export function renderHandoffCard(h) {
  if (!h || typeof h !== 'object') return '';
  const sev = ['critical', 'high', 'medium', 'low', 'info'].includes(String(h.severity || '').toLowerCase()) ? String(h.severity).toLowerCase() : '';
  const sevLabel = [sev ? codeText(sev).toUpperCase() : '', String(h.payout_range || '').trim()].filter(Boolean).join(' · ');
  const stTone = ['verified', 'filed', 'done'].includes(h.status) ? 'active' : ['held', 'blocked'].includes(h.status) ? 'blocked' : 'open';
  const safeUrl = /^https?:\/\/[^\s]+$/i.test(String(h.source_url || '').trim()) ? String(h.source_url).trim() : '';
  return `<div class="handoff-card-bar">` +
    `${sevLabel ? pill(`[${sevLabel}]`, sev ? `sev-${sev}` : '') : ''}` +
    `${h.kind ? pill(codeText(h.kind)) : ''}${h.status ? pill(codeText(h.status), `st-${stTone}`) : ''}` +
    `${h.owner ? `<span class="mono-meta">${t('owner {name}', { name: `@${escHtml(h.owner)}` })}</span>` : ''}` +
    `${safeUrl ? `<a class="handoff-source-link" href="${escHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${t('Source')} ↗</a>` : ''}</div>`;
}

function renderBlindRoundBar(blindRound, { submittedSet = null, inline = false, owner = true } = {}) {
  if (!blindRound) return '';
  const targets = blindRound.targets || [];
  const submitted = submittedSet instanceof Set ? submittedSet : new Set(blindRound.submitted || []);
  const submittedCount = targets.filter((id) => submitted.has(id)).length;
  const baseCls = inline ? 'blind-feed-bar' : 'blind-round-bar';
  const rid = escHtml(blindRound.id);

  if (blindRound.status !== 'revealed') {
    const chipsHtml = targets.map((id) => {
      const done = submitted.has(id);
      const name = `@${escHtml(id)}`;
      const tip = done ? t('{name} submitted (sealed until reveal)', { name }) : t('Waiting for {name} to submit', { name });
      return `<span class="blind-target-chip ${done ? 'is-submitted' : 'is-waiting'}" title="${tip}">` +
        `${iconSvg(done ? 'check' : 'clock')}<span>${done ? t('{name} submitted', { name }) : t('{name} waiting', { name })}</span></span>`;
    }).join('');
    return `<div class="${baseCls} is-sealed" data-blind-round-id="${rid}" role="region" aria-label="${t('Blind compare round status')}">
      <div class="blind-round-main"><span class="blind-round-title">${iconSvg('eyeOff')}<span>${t('Blind round · {n}/{total} submitted', { n: submittedCount, total: targets.length })}</span></span><div class="blind-target-chips">${chipsHtml}</div></div>
      ${owner ? `<div class="blind-round-actions">${btn('btn-primary btn-xs blind-reveal-btn', `data-reveal-blind="${rid}" title="${t('Show the answers that are in')}"`, `${iconSvg('eye')}<span>${t('Reveal now')}</span>`)}</div>` : ''}
    </div>`;
  }

  const revealedMeta = tn(submittedCount, '{n}/{total} independent answer', '{n}/{total} independent answers', { total: targets.length }) +
    (blindRound.revealed_at ? ` · ${t('revealed {time}', { time: escHtml(formatTime(blindRound.revealed_at)) })}` : '');
  const crossBtn = btn(
    'btn-secondary btn-xs blind-crosscheck-btn',
    `data-crosscheck-blind="${rid}" data-crosscheck-targets="${escHtml(targets.join(','))}" title="${t('Writes a prompt that asks where these answers differ')}"`,
    `${iconSvg('sparkles')}<span>${t('Cross-check differences')}</span>`,
  );
  return `<div class="${baseCls} is-revealed" data-blind-round-id="${rid}" role="region" aria-label="${t('Revealed blind compare round')}">
    <div class="blind-round-main">
      <span class="blind-independent-badge" title="${t('No agent could see the other answers while it wrote its own')}">${iconSvg('shield')}<span>${t('Blind · Independent')}</span></span>
      <span class="blind-round-meta mono-meta">${revealedMeta}</span>
    </div>
    <div class="blind-round-actions">${crossBtn}</div>
  </div>`;
}

function renderCompareTelemetry(meta) {
  if (!meta || typeof meta !== 'object') return '';
  const pills = [];
  const durMs = Number(meta.duration_ms ?? meta.elapsed_ms ?? meta.latency_ms ?? 0);
  if (Number.isFinite(durMs) && durMs > 0) {
    pills.push(`<span class="compare-telemetry-pill is-latency" title="${t('Time taken')}">${iconSvg('clock')}<span>${escHtml(formatDur(durMs))}</span></span>`);
  }
  const costUsd = Number(meta.cost_usd ?? meta.costUsd ?? 0);
  const totalTok = Number(meta.total_tokens ?? (Number(meta.input_tokens ?? meta.usage?.input_tokens ?? 0) + Number(meta.output_tokens ?? meta.usage?.output_tokens ?? 0)));
  const hasCost = Number.isFinite(costUsd) && costUsd >= 0.0001;
  const hasTok = Number.isFinite(totalTok) && totalTok > 0;
  if (hasCost || hasTok) {
    const parts = [hasCost ? `$${costUsd.toFixed(costUsd < 0.01 ? 4 : 2)}` : '', hasTok ? t('{n} tok', { n: fmtSpendTok(totalTok) }) : ''].filter(Boolean);
    pills.push(`<span class="compare-telemetry-pill is-cost" title="${t('Cost and tokens')}">${iconSvg('dollar')}<span>${escHtml(parts.join(' · '))}</span></span>`);
  }
  const diffAdded = Number(meta.diff_added ?? meta.additions ?? 0);
  const diffDeleted = Number(meta.diff_deleted ?? meta.deletions ?? 0);
  const diffFiles = Number(meta.diff_files ?? 0);
  if ((Number.isFinite(diffAdded) && diffAdded > 0) || (Number.isFinite(diffDeleted) && diffDeleted > 0) || (Number.isFinite(diffFiles) && diffFiles > 0)) {
    const addN = Math.max(0, Math.round(Number.isFinite(diffAdded) ? diffAdded : 0));
    const delN = Math.max(0, Math.round(Number.isFinite(diffDeleted) ? diffDeleted : 0));
    pills.push(`<span class="compare-telemetry-pill is-diff" title="${t('Lines added and removed')}">${iconSvg('gitDiff')}<span>+${addN} -${delN}</span></span>`);
  }
  return pills.length ? `<div class="compare-col-telemetry" aria-label="${t('Run stats')}">${pills.join('')}</div>` : '';
}

/** Side-by-side Compare Deck for multi-agent /compare and /blind threads (strict CSP). */
export function renderCompareDeck(root, replies = [], state = {}) {
  const blindRound = getBlindRound(root);
  const agents = getCompareTargets(root);
  if (agents.length < 2) return '';
  const rootSeq = Number(root?.seq || 0);
  const knownAgents = (state.agents || []).map((a) => a.id);
  const replyByAgent = new Map();
  for (const r of replies || []) {
    if (!r || r.deleted_at) continue;
    const k = String(r.sender || '').toLowerCase();
    if (k) replyByAgent.set(k, r);
  }
  const submittedSet = new Set(blindRound?.submitted || []);
  for (const key of agents) if (replyByAgent.has(key)) submittedSet.add(key);
  const isSealedRound = Boolean(blindRound && blindRound.status !== 'revealed');
  const isRevealedRound = Boolean(blindRound && blindRound.status === 'revealed');

  const compareCol = (key, cls, attrs, headRight, bodyHtml) => `<article class="compare-col ${cls}"${attrs}>
    <div class="compare-col-head">
      <span class="compare-col-agent"><span class="compare-dot" aria-hidden="true"></span><strong>@${escHtml(key)}</strong></span>
      ${headRight}
    </div>
    ${bodyHtml}
  </article>`;

  const cols = agents.map((id) => {
    const key = String(id).toLowerCase();
    const rep = replyByAgent.get(key) || null;
    const hue = agentHueClass(key);
    if ((rep && rep.meta?.blind_sealed === true) || (isSealedRound && submittedSet.has(key))) {
      const revealBtn = blindRound?.id && !isTeammateView(state) ? `<button type="button" class="btn-secondary btn-xs blind-reveal-inline-btn" data-reveal-blind="${escHtml(blindRound.id)}">${iconSvg('eye')}<span>${t('Reveal now')}</span></button>` : '';
      const sealedSub = `${t('Answer hidden until reveal')}${rep?.seq ? ` · #${Number(rep.seq)}` : ''}${rep?.created_at ? ` · ${escHtml(formatTime(rep.created_at))}` : ''}`;
      return compareCol(
        key, `compare-col-sealed ${hue}`, `${rep?.seq ? ` data-seq="${Number(rep.seq)}"` : ''} data-blind-sealed="true"`,
        `<span class="blind-sealed-pill">${iconSvg('lock')}<span>${t('Submitted · Sealed')}</span></span>`,
        `<div class="compare-col-body compare-sealed-card">
          <div class="compare-sealed-icon" aria-hidden="true">${iconSvg('eyeOff')}</div>
          <p class="compare-sealed-title">${t('Sealed until all models submit')}</p>
          <p class="compare-sealed-sub mono-meta">${sealedSub}</p>${revealBtn}
        </div>`,
      );
    }
    if (!rep) {
      return compareCol(
        key, `${hue}${isRevealedRound ? ' is-blind-unanswered' : ''}`, '',
        `<span class="mono-meta">${isRevealedRound ? t('No reply') : t('Waiting…')}</span>`,
        `<div class="compare-col-body compare-pending">${isRevealedRound ? t('{name} did not submit before reveal.', { name: `@${escHtml(key)}` }) : t('Waiting for {name} to reply…', { name: `@${escHtml(key)}` })}</div>`,
      );
    }
    const pickWinner = !isSealedRound
      ? `<div class="compare-col-foot">${btn(
          'btn-primary btn-xs compare-pick-winner-btn',
          `data-pick-compare-winner="${escHtml(key)}" data-compare-root="${rootSeq}" title="${t('Select {name} as winner for #{n}', { name: `@${escHtml(key)}`, n: rootSeq })}"`,
          `${iconSvg('check')}<span>${t('Pick Winner')}</span>`,
        )}</div>`
      : '';
    return compareCol(
      key, `${hue}${isRevealedRound ? ' compare-col-revealed' : ''}`, ` data-seq="${Number(rep.seq)}"`,
      `<span class="mono-meta">#${Number(rep.seq)} · ${escHtml(formatTime(rep.created_at))}</span>`,
      `${renderCompareTelemetry(rep.meta)}<div class="compare-col-body msg-body">${renderMarkdown(rep.body, knownAgents)}</div>${hasRunMetaData(rep.meta) ? renderRunMeta(rep.meta) : ''}${pickWinner}`,
    );
  }).join('');

  if (blindRound) {
    return `<div class="compare-deck is-blind is-${escHtml(blindRound.status)}" data-blind-round-id="${escHtml(blindRound.id)}">
      ${renderBlindRoundBar(blindRound, { submittedSet, owner: !isTeammateView(state) })}
      <div class="compare-grid" role="region" aria-label="${t('Side-by-side blind comparison')}">${cols}</div>
    </div>`;
  }
  return `<div class="compare-grid" role="region" aria-label="${t('Side-by-side agent comparison')}">${cols}</div>`;
}

export const renderCompareGrid = renderCompareDeck;

const STEP_WORDS = [
  [/^earlier_answer$/, (x) => t('Going by your earlier answer: {what}', { what: x })],
  [/^(?:read|view|cat|open_file|notebookread|read_file)$/i, (x) => t('Reading {what}', { what: x })],
  [/^(?:edit|write|multiedit|notebookedit|apply_patch|write_file|str_replace|file_change|replace)$/i, (x) => t('Changing {what}', { what: x })],
  [/^(?:grep|glob|search|ls|find|list_dir|search_files|codebase_search)$/i, (x) => t('Looking for {what}', { what: x })],
  [/^(?:websearch|webfetch|web_search|fetch|google_web_search)$/i, (x) => t('Looking on the web: {what}', { what: x })],
  [/^(?:bash|shell|exec_command|run_shell_command|command_execution|powershell|local_shell|run_command)$/i, (x) => t('Running {what}', { what: x })],
];
/** The step an AI is at, in words: "Reading order.js". */
export function stepLine(step) {
  const name = String(step?.name || step?.tool || '').trim();
  const what = previewText(String(step?.summary || step?.target || step?.path || step?.command || ''), 90);
  const words = what && STEP_WORDS.find(([re]) => re.test(name))?.[1];
  if (/^(?:execute|script)$/i.test(name)) return t('Working'); // OpenCode's script of several calls. Each one has its own step.
  return words ? words(what) : t('Using {tool}', { tool: plainTool(name) || t('tool') });
}

export function renderStructuredToolCards(items = [], { uiMode = 'full', open = false } = {}) {
  if (!Array.isArray(items) || !items.length) return '';
  const summaryLabel = uiMode === 'simple' ? plural(items.length, 'step') : plural(items.length, 'tool call');
  const cards = items.slice(-40).map((c) => {
    const st = String(c.status || (c.ok === false ? 'error' : 'done')).toLowerCase();
    const isErr = st === 'error' || st === 'failed';
    const isRun = st === 'running';
    const dur = Number(c.durationMs ?? c.duration_ms ?? 0);
    const target = String(c.summary || c.target || c.path || c.command || '');
    const inRaw = c.input != null ? (typeof c.input === 'string' ? c.input : JSON.stringify(c.input, null, 2)) : '';
    const outRaw = c.output != null ? (typeof c.output === 'string' ? c.output : JSON.stringify(c.output, null, 2)) : '';
    const head = `<span class="turn-tool-badge ${isErr ? 'tool-st-err' : isRun ? 'tool-st-run' : 'tool-st-ok'}">${isErr ? t('fail') : isRun ? t('running') : t('ok')}</span>
      <strong class="turn-tool-name">${stepName(c.name || c.tool)}</strong>
      ${target ? `<code class="turn-tool-target">${escHtml(target.slice(0, 120))}</code>` : ''}
      ${dur > 0 ? `<span class="turn-tool-dur mono-meta">${escHtml(formatDur(dur))}</span>` : ''}`;
    if (!inRaw && !outRaw) return `<div class="turn-tool-card">${head}</div>`;
    const inBlock = inRaw ? `<div class="turn-tool-io-block"><span class="mono-meta">${t('Input')}</span><pre>${escHtml(inRaw.slice(0, 2000))}</pre></div>` : '';
    const outBlock = outRaw ? `<div class="turn-tool-io-block"><span class="mono-meta">${t('Output')}</span><pre>${escHtml(outRaw.slice(0, 3000))}</pre></div>` : '';
    return `<details class="turn-tool-card">
      <summary class="turn-tool-summary">${head}</summary>
      <div class="turn-tool-io">${inBlock}${outBlock}</div>
    </details>`;
  }).join('');
  return `<details class="turn-tools"${open ? ' open' : ''}><summary><span>${escHtml(summaryLabel)}</span></summary><div class="turn-tools-list">${cards}</div></details>`;
}

const NON_TOOL_TIMELINE_TYPES = new Set(['thinking', 'thinking_delta', 'plan', 'usage_live', 'checkpoint', 'file_edit', 'status', 'text']);

function renderRunMeta(meta, { uiMode = 'full' } = {}) {
  // Simple says what you want to know: what it changed, how long it took and what it cost. The rest is in the tooltip.
  const simple = uiMode === 'simple';
  const parts = simple ? [] : [PROVIDER_NAMES[meta.provider] || meta.provider, meta.model].filter(Boolean);
  if (meta.fallback_from) parts.push(t('fallback from {model}', { model: meta.fallback_from }));
  const tools = Array.isArray(meta.tools) ? meta.tools : [];
  const timelineArr = Array.isArray(meta.timeline) ? meta.timeline : [];
  const timelineTools = timelineArr.filter((e) => e && (['tool', 'tool_start', 'tool_end'].includes(e.type) || (e.name && (!e.type || !NON_TOOL_TIMELINE_TYPES.has(String(e.type).toLowerCase())))));
  const structuredTools = timelineTools.length ? timelineTools : tools;
  if (tools.length && !simple) parts.push(plural(tools.length, 'tool'));
  if (meta.approvals && !simple) parts.push(plural(meta.approvals, 'approval'));
  if (meta.taint_guarded) parts.push(t('auto-approval off (not started by you)'));
  const diffLabel = meta.diff_files ? `${plural(meta.diff_files, 'file')} (+${Number(meta.diff_added || 0)} -${Number(meta.diff_deleted || 0)})` : '';
  if (diffLabel) parts.push(meta.diff_shared ? `${diffLabel} ${t('together with another AI')}` : diffLabel);
  if (meta.duration_ms && !(simple && meta.status === 'error')) parts.push(formatDur(meta.duration_ms));
  if (meta.cost_usd >= 0.0001) parts.push(`$${Number(meta.cost_usd).toFixed(meta.cost_usd < 0.01 ? 4 : 2)}`);
  const context = contextReading(meta);
  if (context && !simple) parts.push(`${context.kind} ${context.label}`);
  if (meta.usage_live?.autoCompactedAt && !simple) parts.push(t('Automatically compacted'));
  if (meta.memory_used && !simple) parts.push(plural(meta.memory_used, 'memory note'));
  const title = [simple ? [PROVIDER_NAMES[meta.provider] || meta.provider, meta.model, context && `${context.kind} ${context.label}`].filter(Boolean).join(' · ') : '', ...tools.map((c) => `${c.status === 'error' ? 'x' : t('ok')} ${c.name} ${c.summary || ''}`)].filter(Boolean).join('\n');

  const timelineThinking = timelineArr
    .filter((e) => e && (e.type === 'thinking' || e.type === 'thinking_delta'))
    .map((e) => String(e.text || e.summary || e.content || '').trim()).filter(Boolean).join('\n');
  const thinkingText = String(meta.thinking || meta.thinking_summary || timelineThinking || '').trim();
  const thinkingHtml = thinkingText
    ? `<details class="turn-thinking"><summary><span>${t('Thoughts')}</span></summary>` +
      `<div class="turn-thinking-body">${escHtml(thinkingText.slice(0, 8000))}</div></details>`
    : '';
  const diffFiles = Array.isArray(meta.diff_file_list) ? meta.diff_file_list : [];
  const diffChipsHtml = diffFiles.length
    ? `<div class="turn-diff-chips" data-owner-only="1" data-dev-only="1">${diffFiles.slice(0, 12).map((f) => {
        const fp = typeof f === 'string' ? f : f.path || '';
        if (!fp) return '';
        const stats = typeof f === 'object' && (f.added || f.deleted || f.additions || f.deletions) ? ` +${Number(f.added ?? f.additions ?? 0)} -${Number(f.deleted ?? f.deletions ?? 0)}` : '';
        return btn(
          'diff-file-pill',
          `data-open-diff-file="${escHtml(fp)}" ${turnRefAttrs(meta)} title="${t('Inspect {file} in Diff Drawer', { file: escHtml(fp) })}"`,
          `${iconSvg('gitDiff')}<span>${escHtml(fp)}</span>${stats ? `<span class="mono-meta">${escHtml(stats)}</span>` : ''}`,
        );
      }).join('')}</div>`
    : '';
  const diffLink = diffLabel
    ? ` ${btn(
        'run-meta-diff-link',
        `data-open-turn-diff="${escHtml(meta.run_id || '')}" ${turnRefAttrs(meta)} data-owner-only="1" data-dev-only="1" title="${t('Inspect diff in drawer')}"`,
        `${t('View diff')} →`,
      )}`
    : '';
  const toolsHtml = structuredTools.length ? renderStructuredToolCards(structuredTools, { uiMode }) : '';
  return `<div class="turn-timeline-block">${thinkingHtml || toolsHtml ? `<div class="turn-folds">${toolsHtml}${thinkingHtml}</div>` : ''}${diffChipsHtml}` +
    `<div class="run-meta mono-meta" title="${escHtml(title)}">${escHtml(parts.filter(Boolean).join(' · '))}${diffLink}</div></div>`;
}

function editedDetail(m) {
  if (!m.edited_at) return '';
  const to = new Set(m.to || []);
  const current = new Set([...(m.mentions || []), ...to]);
  const deliveries = m.delivered_to || [];
  const removed = deliveries.filter((d) => d.agent !== '*' && !current.has(d.agent)).map((d) => `@${d.agent}`);
  const items = deliveries.map((d) => {
    const name = `@${escHtml(d.agent)}`;
    const who = d.agent === '*' ? t('Notified everyone in the room at the time (@all)')
      : to.has(d.agent) ? t('Notified {name} (in To)', { name })
      : current.has(d.agent) ? t('Notified {name} (still mentioned)', { name })
      : t('Notified {name} (mention removed in edit)', { name });
    const when = d.origin === 'reconstructed' ? t('when sent (reconstructed after an upgrade)') : formatTime(d.at);
    return `<li>${who} · <time datetime="${escHtml(d.at)}">${escHtml(when)}</time></li>`;
  });
  const summary = removed.length ? t('edited · notified {names} (mention removed in edit)', { names: removed.join(', ') }) : t('edited');
  return `<details class="msg-edited-detail">
    <summary class="msg-edited" title="${t('Edited {time}', { time: escHtml(formatTime(m.edited_at)) })}">${escHtml(summary)}</summary>
    <div class="msg-edited-body">
      <p>${t("Edited {time}. Edits don't notify anyone.", { time: escHtml(formatTime(m.edited_at)) })}</p>
      ${items.length ? `<ul>${items.join('')}</ul>` : `<p>${t('Nobody was notified when it was sent.')}</p>`}
    </div>
  </details>`;
}

function senderIdentity(id, state) {
  const a = (state.agents || []).find((x) => x.id === id);
  const name = a?.display_name && a.display_name !== id ? `<span class="msg-display">${escHtml(a.display_name)}</span>` : '';
  let originTip = '';
  if (a?.metadata?.managed) originTip = t('Runs inside Utazora');
  else if (a && id !== 'system' && id !== (state.publicConfig?.defaultHuman || 'human')) originTip = `${t('Runs in its own app')}${a.client ? ` (${a.client})` : ''}`;
  const detail = originTip ? [originTip, agentContext(a)].filter(Boolean).join(' · ') : '';
  return `${name}<span class="msg-sender"${detail ? ` title="${escHtml(detail)}"` : ''}>@${escHtml(id)}</span>${accountMark(a)}`;
}

const FOLDABLE_KINDS = new Set(['chat', 'handoff']);

function isIntermediateAiHandoff(m, humanIds) {
  if (!m || m.deleted_at || m.pinned || m.meta?.outside || m.meta?.outside_answer) return false;
  const sender = String(m.sender || '').trim().toLowerCase();
  if (!sender || sender === 'system' || humanIds.has(sender)) return false;
  if (m.meta?.human === true || m.meta?.human_teammate === true) return false;
  const kind = String(m.kind || 'chat').toLowerCase();
  if (!FOLDABLE_KINDS.has(kind)) return false;
  if (m.meta?.blind_round || m.meta?.blind_sealed || m.meta?.blind_round_id) return false;
  if (m.meta?.visual_reply || m.meta?.has_screenshot || m.has_screenshot || m.screenshot_count > 0) return false;
  const mentions = Array.isArray(m.mentions) ? m.mentions.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean) : [];
  const toList = Array.isArray(m.to) ? m.to.map((x) => String(x || '').trim().toLowerCase()).filter(Boolean) : [];
  const allTargets = [...mentions, ...toList];
  if (allTargets.some((x) => humanIds.has(x))) return false;
  const targetsOtherAgent = allTargets.some((x) => x !== sender && x !== 'system' && x !== 'all');
  const isExplicitHandoff = kind === 'handoff' || Number(m.meta?.hop || 0) >= 1 || targetsOtherAgent;
  return isExplicitHandoff;
}

/**
 * Partition consecutive intermediate multi-agent handoff runs (2+ distinct AI senders,
 * never including the final message in the room or human-facing replies) so noisy
 * agent-to-agent steps fold cleanly into a 1-click expandable summary row.
 */
export function partitionFoldableHandoffs(messages, { defaultHuman = 'human', enabled = true, expandedKeys = null } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  if (!enabled || list.length < 3) return list.map((msg) => ({ type: 'msg', msg }));
  const humanIds = new Set(['human', 'owner', 'user', String(defaultHuman || 'human').trim().toLowerCase()].filter(Boolean));
  const out = [];
  let i = 0;
  while (i < list.length) {
    // Never fold the final message so the room's latest state is always visible.
    if (i < list.length - 1 && isIntermediateAiHandoff(list[i], humanIds)) {
      let j = i;
      while (j < list.length - 1 && isIntermediateAiHandoff(list[j], humanIds)) j++;
      const slice = list.slice(i, j);
      const distinctSenders = [...new Set(slice.map((m) => String(m.sender || '').trim()).filter(Boolean))];
      if (slice.length >= 2 && distinctSenders.length >= 2) {
        const key = `${slice[0].seq}-${slice[slice.length - 1].seq}`;
        const expanded = Boolean(expandedKeys && (typeof expandedKeys.has === 'function' ? expandedKeys.has(key) : false));
        out.push({ type: 'fold', key, messages: slice, senders: distinctSenders, expanded });
        i = j;
        continue;
      }
    }
    out.push({ type: 'msg', msg: list[i] });
    i++;
  }
  return out;
}

export function computeComposerQuotaWarnings({ recipientIds = [], managed = {} } = {}) {
  const targets = [...new Set((Array.isArray(recipientIds) ? recipientIds : []).map((x) => String(x || '').trim()).filter(Boolean))];
  if (!targets.length) return [];
  const warnings = [];
  const seen = new Set();
  const pushWarn = (key, item) => {
    if (seen.has(key)) return;
    seen.add(key);
    warnings.push(item);
  };

  for (const id of targets) {
    const inst = managed?.[id];
    if (!inst) continue;
    if (inst.budgetPaused) {
      pushWarn(`budget:${id}`, {
        severity: 'error',
        agentId: id,
        text: t('@{id} is paused: it reached its spending cap', { id }),
      });
    } else if (inst.authPaused) {
      pushWarn(`auth:${id}`, {
        severity: 'error',
        agentId: id,
        text: t('@{id} is paused until you sign in to its CLI again', { id }),
      });
    } else {
      const cap = Number(inst.config?.dailyBudgetUsd ?? 0);
      const spent = Number(inst.todayUsd ?? 0);
      if (cap > 0 && spent / cap >= 0.85) {
        const pct = Math.min(999, Math.round((spent / cap) * 100));
        pushWarn(`cap:${id}`, {
          severity: pct >= 100 ? 'error' : 'warn',
          agentId: id,
          text: t('@{id} at {pct}% of {cap} daily budget', { id, pct, cap: `$${cap.toFixed(2)}` }),
        });
      }
    }
  }

  return warnings.slice(0, 3);
}

export function renderComposerQuotaStrip(warnings = []) {
  if (!Array.isArray(warnings) || !warnings.length) return '';
  const hasErr = warnings.some((w) => w.severity === 'error');
  const firstAgent = warnings.find((w) => w.agentId)?.agentId || '';
  const summary = warnings.map((w) => escHtml(w.text)).join(' · ');
  const handoffBtn = firstAgent
    ? `<button type="button" class="btn-secondary btn-xs notify-quota-btn" data-quota-handoff="${escHtml(firstAgent)}">${iconSvg('send')}<span>${t('Hand off')}</span></button>`
    : '';
  return `<div class="notify-quota-strip${hasErr ? ' is-crit' : ''}" role="status">`
    + `<span class="notify-quota-text">${iconSvg('activity')}<span>${summary}</span></span>`
    + handoffBtn
    + '</div>';
}

export function renderMessageFeed(messages, state) {
  if (!messages.length) {
    const activeCh = (state.channels || []).find((c) => c.name === state.channel);
    const inAll = state.channel === 'all';
    const room = `#${escHtml(activeCh?.display_name || state.channel)}`;
    const actor = state.currentSender || state.publicConfig?.defaultHuman || 'human';
    const hasFilters = Boolean(state.search?.trim() || state.pinnedOnly || state.mentionsOnly || (state.kindFilter && state.kindFilter !== 'all'));
    const filters = [
      state.search?.trim() ? t('matching {text}', { text: `<code>${escHtml(state.search.trim())}</code>` }) : '',
      state.mentionsOnly ? t('mentioning {name}', { name: `<strong>@${escHtml(actor)}</strong>` }) : '',
      state.pinnedOnly ? t('that are pinned') : '',
      state.kindFilter && state.kindFilter !== 'all' ? t('of type {type}', { type: `<strong>${escHtml(codeText(state.kindFilter))}</strong>` }) : '',
    ].filter(Boolean).join(' · ');
    return emptyBox(
      inAll ? (filters ? t('No messages in any room {filters}', { filters }) : t('No messages in any room'))
        : filters ? t('No messages in {room} {filters}', { room, filters }) : t('No messages in {room}', { room }),
      hasFilters ? t('Try clearing one or more active filters to see the full stream.')
        : t('Start a conversation below, or press <strong>Add AI</strong> to bring Claude Code, Codex, Antigravity or Cursor into this room.'),
      { action: hasFilters ? `<button type="button" class="btn-secondary btn-xs" data-reset-filters="1">${t('Reset filters')}</button>` : '' },
    );
  }

  const parts = [];
  let lastDate = '';
  let prev = null;
  const knownAgents = knownHandles(state);
  const agentsById = new Map(state.agents.map((a) => [a.id, a]));
  const channelsByName = new Map((state.channels || []).map((c) => [c.name, c]));
  const hasFilters = Boolean(state.search?.trim() || state.pinnedOnly || state.mentionsOnly || (state.kindFilter && state.kindFilter !== 'all'));
  const unreadDividerSeq = state.channel !== 'all' && !hasFilters && state.unreadDividerSeq
    ? Number(state.unreadDividerSeq) : null;
  const canFold = state.channel !== 'all' && !hasFilters && state.foldHandoffs !== false;
  const segments = partitionFoldableHandoffs(messages, {
    defaultHuman: state.publicConfig?.defaultHuman || 'human',
    enabled: canFold,
    expandedKeys: state.expandedHandoffGroups,
  });

  const renderSingle = (m) => {
    const dateLabel = formatDateLabel(m.created_at);
    if (dateLabel && dateLabel !== lastDate) {
      parts.push(`<div class="date-divider"><span>${escHtml(dateLabel)}</span></div>`);
      lastDate = dateLabel;
      prev = null;
    }
    if (unreadDividerSeq != null && Number(m.seq) === unreadDividerSeq) {
      parts.push(`<div class="unread-divider" role="separator" aria-label="${t('New messages')}"><span>${t('New messages')}</span></div>`);
      prev = null;
    }
    const prevMs = prev ? Date.parse(prev.created_at) : 0;
    const curMs = Date.parse(m.created_at);
    const grouped = Boolean(
      prev && prev.sender === m.sender && prev.channel === m.channel && !m.reply_to && !m.subject && !m.meta?.outside &&
      !m.meta?.blind_round && !m.meta?.blind_sealed && !m.meta?.blind_round_id && m.kind === 'chat' &&
      !Number.isNaN(prevMs) && !Number.isNaN(curMs) && curMs - prevMs < 180_000,
    );
    parts.push(renderMessageHtml(m, state, { grouped, knownAgents, agentsById, channelsByName }));
    prev = m;
  };

  for (const seg of segments) {
    if (seg.type === 'msg') {
      renderSingle(seg.msg);
      continue;
    }
    const first = seg.messages[0];
    const dateLabel = formatDateLabel(first.created_at);
    if (dateLabel && dateLabel !== lastDate) {
      parts.push(`<div class="date-divider"><span>${escHtml(dateLabel)}</span></div>`);
      lastDate = dateLabel;
    }
    const senderTrail = seg.senders.slice(0, 4).map((s) => `@${escHtml(s)}`).join(' → ')
      + (seg.senders.length > 4 ? ` +${seg.senders.length - 4}` : '');
    const countLabel = plural(seg.messages.length, 'agent handoff step');
    parts.push(
      `<div class="handoff-fold-bar${seg.expanded ? ' is-expanded' : ''}" data-handoff-fold-key="${escHtml(seg.key)}">`
      + `<button type="button" class="handoff-fold-btn" data-toggle-handoff-fold="${escHtml(seg.key)}" aria-expanded="${seg.expanded ? 'true' : 'false'}">`
      + `${iconSvg(seg.expanded ? 'chevronDown' : 'chevronUp')}`
      + `<span class="handoff-fold-count">${escHtml(countLabel)}</span>`
      + `<span class="handoff-fold-trail mono-meta">${senderTrail}</span>`
      + `<span class="handoff-fold-cta">${seg.expanded ? t('Hide') : t('Show')}</span>`
      + `</button></div>`,
    );
    prev = null;
    if (seg.expanded) {
      for (const m of seg.messages) renderSingle(m);
      prev = null;
    }
  }
  return parts.join('');
}

function parseStringList(arr, jsonFallback) {
  if (Array.isArray(arr)) return arr.map((x) => String(x || '').trim()).filter(Boolean);
  if (typeof jsonFallback === 'string' && jsonFallback.trim()) {
    try {
      const parsed = JSON.parse(jsonFallback);
      if (Array.isArray(parsed)) return parsed.map((x) => String(x || '').trim()).filter(Boolean);
    } catch { /* ignore malformed JSON */ }
  }
  return [];
}

const LEASE_TTL_TOOLTIP = t('File leases default to 60m and auto-renew while the owning AI stays active');
const resolveClaimLease = (claim, nowMs = Date.now()) =>
  claim?.expired === true ? { text: t('Expired'), tone: 'expired' } : formatLeaseExpiry(claim?.expires_at, nowMs);
const renderLeaseTtlPill = (claim, nowMs = Date.now()) => {
  const lease = resolveClaimLease(claim, nowMs);
  return `<span class="lease-ttl-pill is-${escHtml(lease.tone)}" title="${LEASE_TTL_TOOLTIP}">${iconSvg('clock')}<span>${escHtml(lease.text)}</span></span>`;
};

export function parseClaimWorktree(raw) {
  const value = String(raw || '').trim();
  const stripped = value.replace(/^(?:hub|runner):/i, '').trim();
  return value && stripped ? { raw: value, id: stripped, label: stripped } : null;
}

const claimStatus = (c) => String(c?.status || 'active').toLowerCase();

function prepareClaimView(c, readySet, nowMs, isActive) {
  const deps = parseStringList(c.depends_on, c.depends_on_json);
  const priority = ['critical', 'high', 'low'].includes(String(c.priority || '').toLowerCase()) ? String(c.priority).toLowerCase() : '';
  const lease = isActive ? resolveClaimLease(c, nowMs) : null;
  const wt = parseClaimWorktree(c.worktree);
  const paths = parseStringList(c.paths, c.paths_json);
  const project = c.project || c.contest || '';
  return {
    hue: agentHueClass(c.owner), deps, wt,
    readyTag: deps.length && (readySet.has(c.scope_key) || c.is_ready === true) ? `<span class="tag-pill scope-ready-badge" title="${t('Everything it depends on is done')}">${t('Ready')}</span>` : '',
    prioTag: priority ? pill(codeText(priority), `sev-${priority}`) : '',
    leaseNeedsYou: lease?.tone === 'soon' || lease?.tone === 'expired',
    wtPill: wt ? `<span class="scope-wt-pill" title="${t('Works in worktree {branch}', { branch: escHtml(wt.raw) })}">${iconSvg('gitBranch')}<span>${escHtml(wt.label)}</span></span>` : '',
    metaInline: [`@${c.owner}`, project === 'general' ? '' : project, paths.length ? (c.mode === 'shared' ? t('shared') : t('exclusive')) : '', c.content_hash ? `sha256:${c.content_hash.slice(0, 8)}` : ''].filter(Boolean).join(' · '),
    pathsHtml: pathsRow(paths.filter((p) => p !== c.target)),
  };
}

/** The hub lets a teammate change only their own scopes and ledger entries. */
const canChange = (item, { owner, viewer }) => owner || !item.owner || item.owner === viewer;

const canRenewClaim = (c) => claimStatus(c) === 'active' && c.id != null && (Boolean(c.expires_at) || c.expired === true);
const renewClaimBtn = (c) => btn('btn-secondary btn-xs lease-renew-btn', `data-renew-claim="${escHtml(String(c.id))}" title="${t('Hold these files for 60 more minutes')}"`, `${iconSvg('refresh')}<span>${t('Renew +60m')}</span>`);
const worktreeDiffBtn = (wt) => btn('btn-secondary btn-xs scope-wt-diff-btn', `data-open-wt-diff="${escHtml(wt.id)}" title="${t('Show the changes in {name}', { name: escHtml(wt.label) })}"`, `${iconSvg('gitDiff')}<span>${t('Diff')}</span>`);
const claimMenuBtn = (c) => btn('ghost-icon-btn row-more', `data-claim-menu="${escHtml(String(c.id))}" title="${t('More actions')}" aria-label="${t('More actions for {name}', { name: escHtml(c.target) })}" aria-haspopup="menu"`, iconSvg('more'));

/** Where a scope can go next. Its card shows the first steps as buttons, its menu holds the others. */
const CLAIM_STEPS = {
  active: [['done', t('Mark done')], ['released', t('Release')], ['blocked', t('Mark blocked')]],
  blocked: [['active', t('Unblock')], ['released', t('Release')], ['done', t('Mark done')]],
  done: [['active', t('Re-open')], ['released', t('Release')]],
  released: [['active', t('Re-open')]],
};
const claimSteps = (status) => CLAIM_STEPS[status] || CLAIM_STEPS.released;
const stepsOnCard = (status) => (status === 'active' || status === 'blocked' ? 2 : 1);

/** The … menu of one scope. A card on the board has no buttons of its own, so there the menu holds every step. */
export function renderClaimMenu(c, { owner = true, viewer = '', board = false } = {}) {
  const mine = canChange(c, { owner, viewer });
  const status = claimStatus(c);
  const id = escHtml(String(c.id ?? ''));
  const work = [
    ...(mine ? claimSteps(status).slice(board ? 0 : stepsOnCard(status)) : []).map(([next, label]) => menuItem(true, `data-claim-status="${next}" data-key="${escHtml(c.scope_key)}"`, label)),
    menuItem(mine && canRenewClaim(c), `data-renew-claim="${id}"`, t('Renew +60m')),
    menuItem(owner && status === 'active' && c.id != null && !parseClaimWorktree(c.worktree), `data-run-claim-worktree="${id}"`, t('Give @{id} a worktree', { id: escHtml(c.owner || 'agent') })),
  ].join('');
  return [work, menuItem(mine && c.id != null, `data-delete-claim="${id}"`, t('Delete'), 'danger')].filter(Boolean).join(MENU_SEP);
}

export function renderClaimsList(claims, readyKeys = new Set(), { nowMs = Date.now(), owner = true, viewer = '' } = {}) {
  if (!claims.length) {
    return emptyBox(
      t('No scopes here'),
      t('An agent claims a file or task before it starts, so no two agents edit the same thing. You can claim one yourself.'),
      { action: `<button type="button" class="btn-primary btn-xs" data-empty-action="claim-scope">${iconSvg('plus')}<span>${t('Claim Scope')}</span></button>` },
    );
  }
  const readySet = toSet(readyKeys);
  return claims.map((c) => {
    const status = claimStatus(c);
    const isActive = status === 'active';
    const v = prepareClaimView(c, readySet, nowMs, isActive);
    const ek = escHtml(c.scope_key);
    const mine = canChange(c, { owner, viewer });
    const stepBtns = !mine ? '' : claimSteps(status).slice(0, stepsOnCard(status)).map(([next, label]) =>
      btn('btn-secondary btn-xs', `data-claim-status="${next}" data-key="${ek}"${next === 'released' ? ` title="${t('Give the scope up, so others can edit these files')}"` : ''}`, label)).join('');
    return entryRow({
      cls: v.hue,
      attrs: ` data-claim-id="${c.id}" data-scope-key="${ek}"`,
      headLeft: `<span class="entry-title">${escHtml(c.target)}</span><span class="entry-meta-inline mono-meta" title="${escHtml(c.file_path || c.target)}">${escHtml(v.metaInline)}</span>`,
      headRight: `${v.wtPill}${v.readyTag}${v.prioTag}${isActive ? renderLeaseTtlPill(c, nowMs) : pill(codeText(status), `st-${escHtml(status)}`)}`,
      body: (c.summary ? `<div class="entry-detail-line">${escHtml(c.summary)}</div>` : '') +
        v.pathsHtml +
        (v.deps.length ? `<div class="scope-deps-row"><span class="mono-meta">${t('Depends on: {names}', { names: v.deps.map(escHtml).join(', ') })}</span></div>` : '') +
        (c.notes ? `<div class="entry-detail-line">${escHtml(c.notes)}</div>` : ''),
      footLeft: `<span title="${t('The name agents use for this scope')}">${ek}</span><span>${escHtml(formatRelativeTime(c.updated_at))}</span>`,
      footRight: `${owner && v.wt ? worktreeDiffBtn(v.wt) : ''}${mine && v.leaseNeedsYou && canRenewClaim(c) ? renewClaimBtn(c) : ''}${stepBtns}${renderClaimMenu(c, { owner, viewer }) ? claimMenuBtn(c) : ''}`,
    });
  }).join('');
}

const KANBAN_COLUMNS = [
  { key: 'active', label: t('Active'), name: t('Active scopes') },
  { key: 'blocked', label: t('Blocked'), name: t('Blocked scopes') },
  { key: 'done', label: t('Done'), name: t('Done scopes') },
  { key: 'released', label: t('Released'), name: t('Released scopes') },
];

export function renderScopesKanban(claims = [], readyKeys = new Set(), { releasedExpanded = false, nowMs = Date.now(), owner = true, viewer = '' } = {}) {
  const list = Array.isArray(claims) ? claims : [];
  const readySet = toSet(readyKeys);
  const collapseReleased = !list.some((c) => claimStatus(c) === 'released') && !releasedExpanded;

  const colsHtml = KANBAN_COLUMNS.map((col) => {
    const colItems = list.filter((c) => claimStatus(c) === col.key);
    if (col.key === 'released' && collapseReleased) {
      return `<section class="kanban-col kanban-col-released is-collapsed" data-kanban-col="released" aria-label="${t('Released scopes (collapsed, drop here to release)')}">
        ${btn('kanban-collapsed-rail', `data-expand-released="1" title="${t('Show the Released column, or drop a scope here to release it')}"`, `<span class="kanban-col-title">${t('Released')}</span><span class="kanban-col-count mono-meta">0</span>`)}
      </section>`;
    }

    const isActiveCol = col.key === 'active';
    const cardsHtml = colItems.length
      ? colItems.map((c) => {
          const v = prepareClaimView(c, readySet, nowMs, isActiveCol);
          const badges = v.readyTag + v.prioTag;
          const mine = canChange(c, { owner, viewer });
          const cardAttrs = `${mine ? 'draggable="true" ' : ''}tabindex="0" data-claim-id="${c.id}" data-scope-key="${escHtml(c.scope_key)}" ` +
            `data-claim-current-status="${col.key}" aria-label="${mine ? t('{scope} ({status}). Drag it, or press Alt+Left or Alt+Right, to move it.', { scope: escHtml(c.target), status: col.label }) : t('{scope} ({status})', { scope: escHtml(c.target), status: col.label })}"`;
          return `<article class="kanban-card ${v.hue}" ${cardAttrs}>
            <div class="kanban-card-head"><strong class="kanban-card-title">${escHtml(c.target)}</strong>${badges ? `<div class="kanban-card-badges">${badges}</div>` : ''}</div>
            <div class="kanban-card-meta mono-meta">${escHtml(v.metaInline)}</div>
            ${c.summary ? `<p class="kanban-card-summary">${escHtml(c.summary)}</p>` : ''}
            ${v.pathsHtml}${v.deps.length ? `<div class="scope-deps-row"><span class="mono-meta">${t('Depends on: {names}', { names: v.deps.map(escHtml).join(', ') })}</span></div>` : ''}
            ${isActiveCol ? `<div class="kanban-lease-row">${renderLeaseTtlPill(c, nowMs)}${mine && v.leaseNeedsYou && canRenewClaim(c) ? renewClaimBtn(c) : ''}</div>` : ''}
            ${v.wt ? `<div class="kanban-wt-row">${v.wtPill}${owner ? worktreeDiffBtn(v.wt) : ''}</div>` : ''}
            <div class="kanban-card-foot">
              <span class="mono-meta kanban-card-time">${escHtml(formatRelativeTime(c.updated_at))}</span>
              ${renderClaimMenu(c, { owner, viewer, board: true }) ? claimMenuBtn(c) : ''}
            </div>
          </article>`;
        }).join('')
      : isActiveCol && !list.length
        ? `<div class="kanban-empty"><span class="mono-meta">${t('No scopes yet')}</span><button type="button" class="btn-primary btn-xs" data-empty-action="claim-scope">${iconSvg('plus')}<span>${t('Claim Scope')}</span></button></div>`
        : `<div class="kanban-empty mono-meta">${t('None')}</div>`;

    const collapseBtn = col.key === 'released' && !colItems.length
      ? `<button type="button" class="ghost-icon-btn kanban-collapse-btn" data-expand-released="1" title="${t('Collapse this column')}" aria-label="${t('Collapse the Released column')}">${iconSvg('close')}</button>`
      : '';
    return `<section class="kanban-col kanban-col-${col.key}" data-kanban-col="${col.key}" aria-label="${col.name}">
      <header class="kanban-col-head">
        <span class="kanban-col-title"><span class="col-dot col-dot-${col.key}" aria-hidden="true"></span>${col.label}</span>
        <div class="kanban-col-head-right"><span class="kanban-col-count mono-meta">${colItems.length}</span>${collapseBtn}</div>
      </header>
      <div class="kanban-col-body">${cardsHtml}</div>
    </section>`;
  }).join('');

  return `<div class="kanban-grid${collapseReleased ? ' has-collapsed-released' : ''}" role="region" aria-label="${t('Scopes Kanban board')}">${colsHtml}</div>`;
}

const mkStarter = (id, title, badge, description, tags, kind, subject, prompt) => ({ id, title, badge, description, tags, kind, subject, prompt });

export const PLAYBOOK_TEMPLATES = [
  mkStarter('parallel-feature-split', t('Parallel Feature Split'), plural(2, 'agent'), t('Two agents build different parts at once. Each claims its own files first and hands off when it is done.'), ['claims', 'handoff', 'globs'], 'handoff', 'Parallel feature split', '@claude @codex Let’s split this feature in parallel:\n1. Call `hub_claim` with non-overlapping file globs before editing.\n2. Post a `hub_propose` gate if any public contract or schema needs approval.\n3. Hand off with test results and release your scope when done.'),
  mkStarter('adversarial-code-review', t('Adversarial Code Review'), plural(2, 'agent'), t('One agent proposes a change, another looks for bugs, regressions and missed cases.'), ['review', 'proposal', 'diff'], 'handoff', 'Adversarial code review', '@claude @codex Adversarial review workflow:\n- Author: summarize changed files and post a `hub_propose` plan/diff card.\n- Reviewer: audit for correctness, security, and edge cases with exact `file:line` citations — skip style nits.'),
  mkStarter('cross-model-second-opinion', t('Cross-Model Second Opinion'), plural(2, 'agent'), t('Two models answer the same question on their own, so you can see where they disagree.'), ['compare', 'multi-model'], 'chat', '', '/compare @claude @codex Give your independent diagnosis, trade-offs, and recommended minimal fix for: '),
  mkStarter('security-audit', t('Security Audit'), plural(2, 'agent'), t('Agents check separate modules and log what they can reproduce. Fixes wait for your approval.'), ['security', 'ledger', 'claims'], 'handoff', 'Parallel security audit', '@claude @codex Parallel security audit:\n1. Claim disjoint subsystems via `hub_claim` (with `paths` globs).\n2. Log only reproducible findings with `hub_finding_log` (severity, root cause, `file:line`).\n3. Gate any patch behind `hub_propose` before applying.'),
];

export const EVERYDAY_STARTERS = [
  mkStarter('compare-two-ais', t('Compare two AIs on a question'), plural(2, 'AI'), t('Ask two AIs the same question and read the answers side by side.'), ['compare', 'second-opinion'], 'chat', '', '/compare @claude @codex Give your independent answer, trade-offs, and best recommendation for: '),
  mkStarter('brainstorm-idea', t('Brainstorm and refine an idea'), plural(2, 'AI'), t('One AI suggests options, another finds the gaps and turns the best parts into a plan.'), ['brainstorm', 'ideas'], 'chat', '', '@claude @gemini Help me brainstorm and refine an idea:\n- @claude: propose 3 distinct angles or approaches.\n- @gemini: pick the strongest parts, spot gaps, and combine them into one clear plan.\n\nTopic: '),
  mkStarter('review-draft-or-plan', t('Review a draft or plan'), plural(2, 'AI'), t('Two AIs point out what is unclear, risky or missing before you share it.'), ['writing', 'feedback'], 'chat', '', '@claude @codex Please review this draft or plan:\n- Point out anything unclear, risky, or missing.\n- Suggest concrete edits to make it stronger and easier to act on.\n\nDraft:\n'),
  mkStarter('fix-bug-together', t('Fix a bug together'), plural(2, 'AI'), t('One AI finds the cause and suggests a fix, another checks edge cases and tests.'), ['coding', 'debug'], 'chat', '', '@claude @codex Help me track down and fix a bug:\n- @claude: identify the likely cause and propose the smallest clean fix.\n- @codex: double-check edge cases and suggest a quick test to verify it.\n\nIssue: '),
];

const NAMED = /@(claude|codex|gemini)\b/g;
/** An idea with the names of AIs that are here. null: it needs one more AI. */
export function fitStarter(prompt, ids = []) {
  const wanted = [...new Set([...prompt.matchAll(NAMED)].map((m) => m[1]))];
  const free = ids.filter((id) => !wanted.includes(id));
  const as = new Map(wanted.map((id) => [id, ids.includes(id) ? id : free.shift()]));
  return [...as.values()].every(Boolean) ? prompt.replace(NAMED, (_, id) => `@${as.get(id)}`) : null;
}

/** /compare starts agents directly, which only the owner may do. */
export const ownerStarter = (pb) => pb.prompt.startsWith('/compare ');
const renderStarterCard = (pb, ids) => `<article class="playbook-card" data-playbook-id="${escHtml(pb.id)}"${ownerStarter(pb) ? ' data-owner-only="1"' : ''}>
  <div class="playbook-card-head"><strong class="playbook-title">${escHtml(pb.title)}</strong></div>
  <p class="playbook-desc">${escHtml(pb.description)}</p>
  <div class="playbook-card-foot">
    <span class="mono-meta">${escHtml(pb.badge)}</span>
    ${ids && !fitStarter(pb.prompt, ids)
      ? btn('btn-secondary btn-xs playbook-launch-btn', 'data-open-room-roster="add" data-mission-action="connect" data-owner-only="1"', ids.length ? t('Add a second AI') : t('Add AI'))
      : `<button type="button" class="btn-secondary btn-xs playbook-launch-btn" data-run-playbook="${escHtml(pb.id)}">${t('Use prompt')}</button>`}
  </div>
</article>`;

export function renderPlaybookCards({ mode = 'full', ids = null } = {}) {
  const cards = (list) => list.map((pb) => renderStarterCard(pb, ids)).join('');
  const everyday = cards(EVERYDAY_STARTERS);
  if (mode === 'simple') return `<div class="playbook-grid" role="region" aria-label="${t('Everyday starter prompts')}">${everyday}</div>`;
  return `<div class="playbook-sections">
    <div class="playbook-section"><h4 class="playbook-section-title">${t('Everyday Starters')}</h4><div class="playbook-grid" role="region" aria-label="${t('Everyday starter prompts')}">${everyday}</div></div>
    <div class="playbook-section"><h4 class="playbook-section-title">${t('Coding Playbooks')}</h4><div class="playbook-grid" role="region" aria-label="${t('Multi-agent coding playbooks')}">${cards(PLAYBOOK_TEMPLATES)}</div></div>
  </div>`;
}

/** An empty room: the painting, the line it stands for, and the AIs you can call by name. */
export function renderMissionCard({ playbooksOpen = false, uiMode = 'simple', agents = [], human = 'human', pastApps = [], folder = null } = {}) {
  const isSimple = uiMode !== 'full';
  const callable = agents.filter((a) => a?.id && a.id !== human && a.id !== 'system' && !isTeammateAgent(a));
  const rank = (a) => (String(a.status || '').toLowerCase() === 'offline' ? 1 : 0);
  const chips = callable.sort((a, b) => rank(a) - rank(b)).slice(0, 5).map((a) => btn(
    `call-chip ${agentHueClass(a.id)}`,
    `data-insert-mention="${escHtml(a.id)}" aria-label="${t('Call {name}', { name: escHtml(a.display_name || a.id) })}"`,
    `${avatar(a, a.config, 'idle', human)}<span>${escHtml(a.display_name || a.id)}</span>`,
  )).join('');
  const link = (act, label, extra = '') => btn('mission-link', `data-mission-action="${act}"${extra}`, label);
  return `<section class="mission-card${playbooksOpen ? ' has-ideas' : ''}" aria-label="${t('Start here')}">
    <div class="room-painting" aria-hidden="true"><span class="room-sun"></span></div>
    <h2 class="mission-title">${t('You call. They answer.')}</h2>
    <p class="mission-sub">${chips ? t('Pick who you want, or type @ and a name.') : t('Add an AI you already use, then call it by name.')}</p>
    ${chips ? `<div class="call-chips">${chips}</div>` : `<div class="call-chips">${btn('btn-primary', 'data-mission-action="connect" data-owner-only="1"', t('Add AI'))}</div>`}
    <div class="mission-links">
      ${pastApps?.length ? link('past', t('Continue something you started in {apps}', { apps: escHtml(joinNames(pastApps, 'disjunction')) }), ' data-owner-only="1"') : ''}
      ${folder ? link('folder', folder.name ? t('Folder: {name}', { name: escHtml(folder.name) }) : t('Choose a project folder'), ` data-owner-only="1"${folder.name ? ` title="${escHtml(folder.path)}"` : ''}`) : ''}
      ${chips ? link('connect', t('Add AI'), ' data-owner-only="1"') : ''}
      ${link('playbooks', playbooksOpen ? t('Hide ideas') : t('Ideas to start with'), ` aria-expanded="${playbooksOpen ? 'true' : 'false'}"`)}
      ${link('toggle-ui-mode', isSimple ? t('Show developer tools') : t('Hide developer tools'))}
    </div>
  </section>`;
}

export function renderFindingsList(findings, presetLabels = {}, { uiMode = 'full', owner = true, viewer = '' } = {}) {
  const isSimple = uiMode === 'simple';
  if (!findings.length) {
    return emptyBox(
      isSimple ? t('No notes here') : t('No entries here'),
      isSimple
        ? t('Write down something your AIs should know. They can look it up when they need it.')
        : t('Decisions, bugs and research that every connected agent can search. Agents add entries too.'),
      { action: `<button type="button" class="btn-primary btn-xs" data-empty-action="log-finding">${iconSvg('plus')}<span>${isSimple ? t('Add Note') : t('Add Entry')}</span></button>` },
    );
  }
  const summaryLabel = presetLabels.projectField === 'Engagement' ? t('Root cause') : t('Summary');
  const refsLabel = presetLabels.projectField === 'Engagement' ? t('Prior art') : t('References');
  const baseStatuses = isSimple ? ['open', 'draft', 'valid', 'resolved', 'held', 'closed'] : ['open', 'draft', 'valid', 'submitted', 'resolved', 'held', 'known_issue', 'duplicate', 'closed'];

  return findings.map((f) => {
    const filesHtml = (f.files || []).length
      ? `<div class="msg-files">${f.files.map((p) => `<button type="button" class="file-chip" data-copy-text="${escHtml(p)}">${iconSvg('file')}<span>${escHtml(p)}</span></button>`).join('')}</div>`
      : '';
    const project = f.project || f.contest || '';
    const severity = f.severity || 'info';
    const status = f.status || 'draft';
    const editable = canChange(f, { owner, viewer });
    const metaLine = [project === 'general' ? '' : project, codeText(f.kind || 'note'), `@${f.owner || 'team'}`, (f.tags || []).map((tag) => `#${tag}`).join(' '), formatRelativeTime(f.updated_at)].filter(Boolean).join(' · ');
    const statusOpts = f.status && !baseStatuses.includes(f.status) ? [...baseStatuses, f.status] : baseStatuses;
    return entryRow({
      attrs: ` data-finding-id="${f.id}"`,
      headLeft: `${f.ext_id ? `<span class="entry-ext-id" data-dev-only="1">${escHtml(f.ext_id)}</span>` : ''}<span class="entry-title">${escHtml(f.title)}</span>`,
      headRight: `${severity === 'info' ? '' : pill(codeText(severity), `sev-${escHtml(severity)}`, ' data-dev-only="1"')}${editable ? '' : pill(codeText(status.replace(/_/g, ' ')), `st-${escHtml(status)}`)}`,
      body: (f.root_cause ? `<div class="entry-detail-line"><span class="entry-detail-label">${escHtml(summaryLabel)}:</span> ${escHtml(f.root_cause)}</div>` : '') +
        (f.prior_art_checked ? `<div class="entry-detail-line"><span class="entry-detail-label">${escHtml(refsLabel)}:</span> ${escHtml(f.prior_art_checked)}</div>` : '') +
        (f.notes ? `<div class="entry-detail-line">${escHtml(f.notes)}</div>` : '') + filesHtml,
      footLeft: `<span>${escHtml(metaLine)}</span>`,
      footRight: !editable ? '' : btn('btn-secondary btn-xs', `data-edit-finding="${f.id}"`, t('Edit')) +
        `<select class="field-select compact" data-finding-status-select="${f.id}" aria-label="${t('Status')}">${
          statusOpts.map((st) => `<option value="${escHtml(st)}" ${status === st ? 'selected' : ''}>${escHtml(codeText(st.replace(/_/g, ' ')))}</option>`).join('')
        }</select>` +
        btn('btn-ghost-danger btn-xs', `data-delete-finding="${f.id}"`, t('Delete')),
    });
  }).join('');
}

/** Who saved a memory note. The hub stores "owner:human from #12" or "agent:claude". */
export const memoryAuthor = (source = '') => /^compact/.test(source) ? t('session compaction') : source === 'api' ? t('the API') : String(source).replace(/^(?:owner|agent):/, '@');

/** A question you answered once, kept for the project: { question, answer }, or null for any other note. */
export function keptAnswer(note) {
  const [, question, answer] = (note?.tags || []).includes('answer') && /^owner:/.test(note.source || '') && /^Question: ([^\n]*)\nAnswer: ([\s\S]*)$/.exec(note.content || '') || [];
  return question ? { question, answer } : null;
}
/** What a step is called on the page. Most are tools, by their own names. */
export const stepName = (name) => (name === 'earlier_answer' ? t('Your earlier answer') : escHtml(name || t('tool')));

export function noteText(note) {
  const kept = keptAnswer(note);
  return kept ? `<span class="memory-asked">${escHtml(kept.question)}</span> <strong>${escHtml(kept.answer)}</strong>` : escHtml(note.content);
}

export function renderLedgerMemoryList(notes = []) {
  const list = Array.isArray(notes) ? notes : [];
  if (!list.length) {
    return emptyBox(t('No memory notes'), t('Facts your agents keep between sessions, for one room, one project, one agent or everyone.'), {
      action: `<button type="button" class="btn-primary btn-xs" data-owner-only="1" data-empty-action="add-memory">${iconSvg('plus')}<span>${t('Add Memory Note')}</span></button>`,
    });
  }
  return list.map((n) => {
    const scopeLabel = n.scope === 'room' ? t('Room #{room}', { room: n.channel || 'general' }) : n.scope === 'project' ? t('Project') : n.scope === 'shared' ? t('All agents') : t('Only @{id}', { id: n.agent_id || 'agent' });
    const nid = Number(n.id);
    return entryRow({
      cls: n.archived ? 'is-archived' : '',
      attrs: ` data-memory-id="${nid}"`,
      headLeft: `${pill(scopeLabel)}${n.project_dir ? `<code class="scope-path-chip">${escHtml(n.project_dir)}</code>` : ''}${n.archived ? `<span class="tag-pill">${t('archived')}</span>` : ''}`,
      headRight: `<span class="mono-meta">#${nid} · ${escHtml(formatRelativeTime(n.created_at))}</span>`,
      body: `<div class="entry-detail-line">${noteText(n)}</div>`,
      footLeft: `${n.source ? `<span>${t('Saved by {name}', { name: escHtml(memoryAuthor(n.source)) })}</span>` : ''}${n.last_used_at && n.last_used_at !== n.created_at ? `<span>${t('Last used {time}', { time: escHtml(formatRelativeTime(n.last_used_at)) })}</span>` : ''}`,
      footRight: btn('btn-secondary btn-xs', `data-owner-only="1" data-ledger-archive-mem="${nid}" data-archived="${n.archived ? '1' : '0'}"`, n.archived ? t('Restore') : t('Archive')) +
        btn('btn-danger btn-xs', `data-owner-only="1" data-ledger-del-mem="${nid}"`, t('Delete')),
    });
  }).join('');
}

export function renderLedgerHandoffsList(messages = [], state = {}) {
  const list = (Array.isArray(messages) ? messages : []).filter((m) => m && !m.deleted_at);
  if (!list.length) {
    return emptyBox(t('No handoffs yet'), t('Handoffs, proposals and decisions from every room are listed here.'), {
      action: `<button type="button" class="btn-primary btn-xs" data-empty-action="handoff-playbook"><span>${t('Start With a Prompt')}</span></button>`,
    });
  }
  const channels = Array.isArray(state?.channels) ? state.channels : [];
  return list.map((m) => {
    const seq = Number(m.seq);
    const chLabel = channels.find((c) => c.name === m.channel)?.display_name || m.channel || 'general';
    const targets = [...new Set([...(m.to || []), ...(m.mentions || [])])].filter(Boolean);
    const targetStr = targets.length ? ` → ${targets.map((id) => `@${id}`).join(', ')}` : '';
    const statusBadge = m.kind === 'proposal' && m.proposal_status
      ? pill(codeText(String(m.proposal_status).replace(/_/g, ' ')), `proposal-pill proposal-pill-${escHtml(m.proposal_status)}`)
      : m.reactions?.done?.length ? `<span class="tag-pill st-done">${t('done')}</span>`
      : pill(codeText(m.kind || 'handoff'), `tag-kind-${escHtml(m.kind || 'handoff')}`);
    const bodyPreview = previewText(m.body);
    const ec = escHtml(m.channel || '');
    return entryRow({
      cls: agentHueClass(m.sender),
      attrs: ` data-handoff-seq="${seq}"`,
      headLeft: `<button type="button" class="tag-pill clickable" data-jump-seq="${seq}" data-jump-ch="${ec}">#${seq}</button><span class="entry-title">${escHtml(previewText(m.subject) || bodyPreview.slice(0, 88) || t('Handoff'))}</span>`,
      headRight: `${pill(`#${chLabel}`)}${statusBadge}`,
      body: bodyPreview ? `<div class="entry-detail-line">${escHtml(bodyPreview.slice(0, 260))}${bodyPreview.length > 260 ? '…' : ''}</div>` : '',
      footLeft: `<span>@${escHtml(m.sender)}${escHtml(targetStr)}</span><span>${escHtml(formatRelativeTime(m.created_at))}</span>`,
      footRight: `<button type="button" class="btn-secondary btn-xs" data-jump-seq="${seq}" data-jump-ch="${ec}">${t('Open message')}</button>`,
    });
  }).join('');
}

export function renderLedgerSecretsList(secrets = [], { revealed = new Map() } = {}) {
  const list = Array.isArray(secrets) ? secrets : [];
  if (!list.length) {
    return emptyBox(t('No secrets yet'), t('Save a key once and choose which agents may read it. It is kept in this computer’s keychain, not in the chat.'), {
      action: `<button type="button" class="btn-primary btn-xs" data-empty-action="add-secret">${iconSvg('plus')}<span>${t('Add Secret')}</span></button>`,
    });
  }
  return list.map((s) => {
    const name = String(s.name || '');
    const en = escHtml(name);
    const rawAllowed = Array.isArray(s.allowed_agents) ? s.allowed_agents.map((a) => String(a || '').trim().replace(/^@/, '')).filter(Boolean) : [];
    const allowed = !rawAllowed.length || rawAllowed.includes('*') ? [] : rawAllowed;
    const scopePills = allowed.length ? allowed.map((a) => pill(`@${a}`)).join('') : `<span class="tag-pill st-active">${t('All agents')}</span>`;
    const count = Math.max(0, Number(s.access_count || 0));
    const accessLabel = count > 0 ? `${tn(count, 'Read {n} time', 'Read {n} times')}${s.last_accessed_at ? ` · ${t('last {time}', { time: formatRelativeTime(s.last_accessed_at) })}` : ''}` : t('Never read');
    const rev = mapGet(revealed, name);
    const isRevealed = Boolean(rev && typeof rev.value === 'string');
    const valueRow = isRevealed
      ? `<div class="secret-value-bar is-revealed"><code class="secret-reveal-val">${escHtml(rev.value)}</code><span class="tag-pill sev-medium">${t('Hides after 15s')}</span></div>`
      : `<div class="secret-value-bar"><span class="secret-masked-dots" aria-label="${t('Secret hidden')}">••••••••••••</span><span class="mono-meta">${s.has_value === false ? t('Missing from the keychain') : t('In this computer’s keychain')}</span></div>`;
    return entryRow({
      cls: 'secret-card',
      attrs: ` data-secret-name="${en}"`,
      headLeft: `<span class="secret-key-icon" aria-hidden="true">${iconSvg('key')}</span><code class="secret-name-code">${en}</code>`,
      headRight: scopePills,
      body: `${s.description ? `<div class="entry-detail-line">${escHtml(s.description)}</div>` : ''}${valueRow}`,
      footLeft: `<span>${escHtml(accessLabel)}</span>${s.updated_at ? `<span>${t('Updated {time}', { time: escHtml(formatRelativeTime(s.updated_at)) })}</span>` : ''}`,
      footRight: (isRevealed
        ? btn('btn-secondary btn-xs', `data-hide-secret="${en}"`, `${iconSvg('eyeOff')}<span>${t('Hide')}</span>`)
        : btn('btn-secondary btn-xs', `data-reveal-secret="${en}"`, `${iconSvg('eye')}<span>${t('Show')}</span>`)) +
        btn('btn-secondary btn-xs', `data-copy-secret="${en}"`, `${iconSvg('copy')}<span>${t('Copy')}</span>`) +
        btn('btn-secondary btn-xs', `data-edit-secret="${en}"`, t('Update')) +
        btn('btn-danger btn-xs', `data-delete-secret="${en}"`, t('Delete')),
    });
  }).join('');
}

export function renderUnifiedDiffLines(diffText, maxLines = 360) {
  const raw = String(diffText || '');
  if (!raw.trim()) return `<p class="mono-meta wt-diff-empty">${t('No changes compared with its base branch.')}</p>`;
  const allLines = raw.split('\n');
  let file = '';
  const parsed = allLines.slice(0, maxLines).map((text) => {
    const cls = text.startsWith('diff --git ') || text.startsWith('--- ') || text.startsWith('+++ ') || text.startsWith('index ') ? 'meta'
      : text.startsWith('@@') ? 'hunk' : text.startsWith('+') ? 'add' : text.startsWith('-') ? 'del' : 'ctx';
    if (cls === 'meta' && /^(?:---|\+\+\+) [ab]\//.test(text)) file = text.slice(6).trim();
    return { cls, text, file, line: text[0] === ' ' };
  });
  const colours = highlightDiff(parsed);
  const rows = parsed.map(({ cls, text }, i) => `<div class="diff-line ${cls}"><span class="diff-code">${colours[i] ?? escHtml(text || ' ')}</span></div>`).join('');
  return `<div class="kitchen-diff-code wt-diff-code" role="region" aria-label="${t('Worktree unified diff')}">${rows}</div>` +
    (allLines.length > maxLines ? `<div class="wt-diff-trunc mono-meta">${t('Showing the first {n} of {total} lines.', { n: maxLines, total: allLines.length })}</div>` : '');
}

export function renderWorktreesList({
  isGit = true,
  worktrees = [],
  selectedDiffId = null,
  selectedDiff = null,
  conflictError = null,
  loading = false,
} = {}) {
  if (loading && !worktrees.length) return `<div class="empty-state compact"><p class="mono-meta">${t('Looking for worktrees…')}</p></div>`;
  if (!isGit) {
    return emptyBox(t('Not a Git repository'), t('This session’s folder is not a Git repository. Choose one in Session Settings to give agents their own worktrees.'), {
      action: `<button type="button" class="btn-secondary btn-xs" data-empty-action="edit-workspace">${iconSvg('sliders')}<span>${t('Session Settings')}</span></button>`,
    });
  }
  const list = Array.isArray(worktrees) ? worktrees : [];
  const emptyManagedCallout = list.some((w) => w && (w.managed || !w.is_main))
    ? ''
    : emptyBox(t('No agent worktrees yet'), t('A worktree gives an agent its own branch and folder, so it can edit and test without touching your checkout.'), {
        cls: 'compact wt-empty-banner',
        action: `<button type="button" class="btn-primary btn-xs" data-empty-action="new-worktree">${iconSvg('plus')}<span>${t('New Worktree')}</span></button>`,
      });
  if (!list.length) return emptyManagedCallout;

  const cards = list.map((wt) => {
    const id = String(wt.id || wt.slug || wt.name || wt.branch || wt.path || '');
    const eid = escHtml(id);
    const isMain = Boolean(wt.is_main);
    const isManaged = Boolean(wt.managed) && !isMain;
    const branchLabel = wt.branch || (wt.head ? `${t('detached')}@${String(wt.head).slice(0, 7)}` : t('detached'));
    const ahead = Math.max(0, Number(wt.ahead || 0));
    const behind = Math.max(0, Number(wt.behind || 0));
    const dirty = Math.max(0, Number(wt.dirty_count || 0));
    const syncText = joined([ahead > 0 ? t('{n} ahead', { n: ahead }) : '', behind > 0 ? t('{n} behind', { n: behind }) : '']);
    const syncPill = syncText ? `<span class="tag-pill wt-ahead-behind" title="${wt.base_branch ? t('Commits compared with {branch}', { branch: escHtml(wt.base_branch) }) : t('Commits compared with its base branch')}">${syncText}</span>` : '';
    const diffOpen = selectedDiffId === id;
    const diffStatsText = selectedDiff
      ? `${plural(Number(selectedDiff.files_changed || 0), 'file')} · +${Number(selectedDiff.additions || 0)} -${Number(selectedDiff.deletions || 0)}${selectedDiff.base_branch ? ` ${t('vs {branch}', { branch: selectedDiff.base_branch })}` : ''}`
      : '';
    const diffPanel = diffOpen && selectedDiff
      ? `<div class="kitchen-diff-box wt-diff-panel">
          <div class="kitchen-diff-head">
            <div class="kitchen-diff-head-row">
              <span class="mono-meta kitchen-diff-stats">${escHtml(diffStatsText)}</span>
              ${btn('btn-secondary btn-xs', `data-wt-diff="${eid}"`, t('Close Diff'))}
            </div>
          </div>
          ${renderUnifiedDiffLines(selectedDiff.diff ?? selectedDiff.patch ?? '')}
        </div>`
      : '';
    const conflictHtml = conflictError && conflictError.id === id
      ? `<div class="conflict-banner wt-conflict-box" role="alert"><span>${escHtml(conflictError.message || t('Merge conflict. Nothing was merged.'))}</span></div>`
      : '';
    const wtHeadRight = (isMain ? `<span class="tag-pill">${t('Main checkout')}</span>` : '') +
      syncPill +
      (dirty > 0 ? `<span class="tag-pill sev-medium">${t('{n} uncommitted', { n: dirty })}</span>` : '') +
      (wt.head ? pill(String(wt.head).slice(0, 7), 'mono-meta') : '');
    const wtPathRow = wt.path
      ? `<div class="scope-paths-row">${btn('file-chip', `data-copy-text="${escHtml(wt.path)}" title="${t('Copy the path')}"`, `${iconSvg('folder')}<span>${escHtml(wt.path)}</span>`)}</div>`
      : '';
    return entryRow({
      cls: `worktree-card ${wt.agent ? agentHueClass(wt.agent) : ''}${isMain ? ' is-main-worktree' : ''}`,
      attrs: ` data-wt-id="${eid}"`,
      headLeft: `<span class="wt-branch-pill">${iconSvg('gitBranch')}<code>${escHtml(branchLabel)}</code></span>${wt.agent ? pill(`@${wt.agent}`) : ''}`,
      headRight: wtHeadRight,
      body: `${wtPathRow}${conflictHtml}${diffPanel}`,
      footLeft: wt.port ? `<span title="${t('Agents start dev servers here on this port ({name})', { name: 'AGENT_HUB_WORKTREE_PORT' })}">${t('Port {n}', { n: Number(wt.port) })}</span>` : '',
      footRight: !isMain
        ? btn('btn-secondary btn-xs', `data-wt-diff="${eid}"`, diffOpen ? t('Hide Diff') : t('View Diff')) +
          (ahead > 0 ? btn('btn-primary btn-xs', `data-wt-merge="${eid}"`, `${iconSvg('gitMerge')}<span>${t('Merge')}</span>`) : '') +
          (isManaged ? btn('btn-danger btn-xs', `data-wt-remove="${eid}"`, t('Remove')) : `<span class="mono-meta">${t('Created outside Utazora')}</span>`)
        : '',
    });
  }).join('');

  return `${emptyManagedCallout}${cards}`;
}

function fmtSpendUsd(v) {
  const n = Number(v || 0);
  return Number.isFinite(n) && n >= 0.0001 ? `$${n.toFixed(n < 0.01 ? 4 : 2)}` : '$0.00';
}

function fmtSpendTok(n) {
  const v = Number(n || 0);
  if (!Number.isFinite(v) || v <= 0) return '0';
  return v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}k` : String(Math.round(v));
}

export function formatCompactSpend(usage) {
  if (!usage || typeof usage !== 'object') return `$0.00 · ${t('{n} tok', { n: 0 })}`;
  const usd = Number(usage.total_cost_usd ?? usage.totals?.spent_usd ?? 0);
  const inTok = Number(usage.total_input_tokens ?? usage.totals?.input_tokens ?? 0);
  const outTok = Number(usage.total_output_tokens ?? usage.totals?.output_tokens ?? 0);
  return `${fmtSpendUsd(usd)} · ${t('{n} tok', { n: fmtSpendTok(inTok + outTok) })}`;
}

function renderAgentLimits(a) {
  const id = a?.agent_id || a?.id || 'agent';
  return [
    [t('Daily'), t('Daily cap reached'), t('Daily budget usage for @{id} across all sessions', { id: escHtml(id) }), a?.daily_budget_usd, a?.budget_today_cost_usd, a?.daily_budget_reached, a?.budget_pct],
    [t('Total'), t('Total cap reached'), t('Total budget usage for @{id} across all sessions', { id: escHtml(id) }), a?.max_budget_usd, a?.total_budget_cost_usd, a?.total_budget_reached || a?.budget_paused, a?.total_budget_pct],
  ].map(([label, full, name, cap, spent, reached, reportedPct]) => {
    if (!(cap > 0)) return '';
    const pct = reportedPct ?? (spent != null ? Math.floor((spent * 1000) / cap) / 10 : null);
    const over = Boolean(reached || (reached == null && pct >= 100));
    const fmt = (n) => (n > 0 && Math.abs(Number(n) - Number(cap)) < 0.01 ? `$${Number(n).toFixed(6).replace(/(\.\d{2}\d*?)0+$/, '$1')}` : fmtSpendUsd(n));
    const amount = spent == null ? fmt(cap) : `${fmt(spent)} / ${fmt(cap)}`;
    const value = over ? 100 : Math.max(0, Math.min(99.9, pct));
    const status = over ? full : pct == null ? '' : `${value}%`;
    const style = over ? ' is-over' : value >= 80 ? ' is-warn' : '';
    return `<div class="spend-budget-cell">
      <div class="spend-budget-head"><span class="mono-meta">${over ? '' : `${label} · `}${escHtml(amount)}</span>${status ? `<span class="mono-meta spend-limit-status${style}">${escHtml(status)}</span>` : ''}</div>
      ${pct == null ? '' : `<progress class="usage-meter-bar${style}" value="${value}" max="100" aria-label="${name}"></progress>`}
    </div>`;
  }).join('');
}

const spendTable = (title, headers, rowsHtml) => `<section class="spend-section">
  <h3 class="spend-section-title">${title}</h3>
  <div class="spend-table-wrap"><table class="spend-table"><thead><tr>${headers
    .map(([lbl, num]) => `<th scope="col"${num ? ' class="spend-num"' : ''}>${lbl}</th>`)
    .join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>
</section>`;

const USAGE_PERIODS = [[t('Last 5 hours'), 'window_5h'], [t('Today (UTC)'), 'window_24h'], [t('Last 7 days'), 'window_7d']];

export function renderSpendBreakdown(usage, periods = null) {
  if (!usage || typeof usage !== 'object') return `<div class="empty-state compact"><p class="mono-meta">${t('No spending recorded yet.')}</p></div>`;
  const totalUsd = Number(usage.total_cost_usd ?? usage.totals?.spent_usd ?? 0);
  const inTok = Number(usage.total_input_tokens ?? usage.totals?.input_tokens ?? 0);
  const outTok = Number(usage.total_output_tokens ?? usage.totals?.output_tokens ?? 0);
  const turns = Number(usage.turns ?? usage.totals?.runs ?? 0);
  const byAgent = Array.isArray(usage.by_agent) ? usage.by_agent : [];
  const byModel = Array.isArray(usage.by_model) ? usage.by_model : [];

  const kpisHtml = `<p class="usage-total"><strong>${escHtml(fmtSpendUsd(totalUsd))}</strong> ${tn(turns, '{total} tokens ({in} in, {out} out) in {n} turn', '{total} tokens ({in} in, {out} out) in {n} turns', { total: fmtSpendTok(inTok + outTok), in: fmtSpendTok(inTok), out: fmtSpendTok(outTok) })}</p>`;

  if (!byAgent.length && !byModel.length && turns === 0 && totalUsd === 0) {
    return emptyBox(t('Nothing used yet'), t('This fills in once an AI finishes a turn in this session.'));
  }

  const periodTable = periods
    ? spendTable(
        t('By period'),
        [[t('Period')], [t('Tokens'), 1], [t('Spend'), 1]],
        USAGE_PERIODS.map(([label, key]) => `<tr>
          <td>${label}</td>
          <td class="mono-meta spend-num" data-label="${t('Tokens')}">${escHtml(fmtSpendTok(periods[key].total_tokens))}</td>
          <td class="mono-meta spend-num" data-label="${t('Spend')}"><strong>${escHtml(fmtSpendUsd(periods[key].cost_usd))}</strong></td>
        </tr>`).join(''),
      )
    : '';
  const agentTable = byAgent.length
    ? spendTable(
        t('By agent · limits across all sessions'),
        [[t('Agent')], [t('Turns'), 1], [t('Tokens'), 1], [t('Spend'), 1], [t('Limits')]],
        byAgent.map((a) => `<tr>
          <td><strong>@${escHtml(a.agent_id)}</strong></td>
          <td class="mono-meta spend-num" data-label="${t('Turns')}">${Number(a.turns ?? a.runs ?? 0)}</td>
          <td class="mono-meta spend-num" data-label="${t('Tokens')}">${escHtml(fmtSpendTok(Number(a.input_tokens || 0) + Number(a.output_tokens || 0)))}</td>
          <td class="mono-meta spend-num" data-label="${t('Spend')}"><strong>${escHtml(fmtSpendUsd(a.cost_usd ?? a.spent_usd ?? 0))}</strong></td>
          <td>${renderAgentLimits(a) || `<span class="mono-meta">${t('No cap')}</span>`}</td>
        </tr>`).join(''),
      )
    : '';
  const modelTable = byModel.length
    ? spendTable(
        t('By model'),
        [[t('Model')], [t('Provider')], [t('Turns'), 1], [t('Tokens'), 1], [t('Spend'), 1]],
        byModel.map((m) => `<tr>
          <td><code>${escHtml(m.model || t('default'))}</code></td>
          <td class="mono-meta" data-label="${t('Provider')}">${escHtml(PROVIDER_NAMES[m.provider] || m.provider || '—')}</td>
          <td class="mono-meta spend-num" data-label="${t('Turns')}">${Number(m.turns ?? 0)}</td>
          <td class="mono-meta spend-num" data-label="${t('Tokens')}">${escHtml(fmtSpendTok(Number(m.input_tokens || 0) + Number(m.output_tokens || 0)))}</td>
          <td class="mono-meta spend-num" data-label="${t('Spend')}"><strong>${escHtml(fmtSpendUsd(m.cost_usd ?? 0))}</strong></td>
        </tr>`).join(''),
      )
    : '';
  return `<div class="spend-breakdown">${kpisHtml}${periodTable}${agentTable}${modelTable}</div>`;
}

export function renderScopedTokensList(tokens = []) {
  if (!Array.isArray(tokens) || !tokens.length) {
    return `<p class="empty-inline mono-meta">${t('No per-app tokens yet. Apps use {file}.', { file: '<code>secret.token</code>' })}</p>`;
  }
  return tokens.map((tok) => {
    const active = tok.active !== false && !tok.revoked_at;
    const meta = tok.last_used_at ? t('used {time}', { time: formatRelativeTime(tok.last_used_at) }) : t('created {time}', { time: formatRelativeTime(tok.created_at) });
    return `<div class="scoped-token-row${active ? '' : ' is-revoked'}">
      <div class="scoped-token-main">
        <span class="scoped-token-agent">@${escHtml(tok.agent_id)}</span>
        ${tok.label ? `<span class="scoped-token-label">${escHtml(tok.label)}</span>` : ''}
        <code class="scoped-token-prefix">${escHtml(tok.token_prefix || 'ahub_ag_')}…</code>
        ${active ? '' : `<span class="tag-pill">${t('Revoked')}</span>`}
      </div>
      <div class="scoped-token-meta"><span class="mono-meta">${escHtml(meta)}</span>${active ? `<button type="button" class="btn-secondary btn-xs" data-revoke-token="${Number(tok.id)}">${t('Revoke')}</button>` : ''}</div>
    </div>`;
  }).join('');
}

const TOS_SAFE_LOCAL_NOTE =
  'Runs privately on your computer. Your accounts stay in their own apps. Nothing is sent to us.';

const mkApp = (id, label, shortLabel, vendor, categories, format, cliClient, keywords) =>
  ({ id, label, shortLabel, vendor, categories, format, cliClient, keywords });

export const CONNECT_APPS = [
  mkApp('claude-desktop', 'Claude Desktop', 'Claude Desktop', 'Anthropic', ['popular', 'ide'], 'JSON', true, 'anthropic claude desktop app chat'),
  mkApp('claude', 'Claude Code', 'Claude Code', 'Anthropic', ['popular', 'cli'], 'JSON', true, 'anthropic claude code cli stdio mcp'),
  mkApp('cursor', 'Cursor', 'Cursor', 'Cursor', ['popular', 'ide'], 'JSON', true, 'cursor ide editor vscode fork'),
  mkApp('antigravity', 'Antigravity', 'Antigravity', 'Google', ['popular', 'ide'], 'JSON', true, 'google agy gemini antigravity ide'),
  mkApp('codex', 'Codex CLI', 'Codex', 'OpenAI', ['popular', 'cli'], 'TOML', true, 'openai codex gpt cli toml'),
  mkApp('chatgpt', 'ChatGPT (Web & Desktop)', 'ChatGPT', 'OpenAI', ['popular', 'protocol'], 'Remote MCP', false, 'openai chatgpt web desktop connector remote mcp https tunnel tailscale cloudflared'),
  mkApp('gemini-cli', 'Gemini CLI', 'Gemini CLI', 'Google', ['popular', 'cli'], 'JSON', true, 'google gemini cli extension acp'),
  mkApp('vscode', 'VS Code / Copilot', 'VS Code', 'Microsoft', ['popular', 'ide'], 'JSON', true, 'microsoft vs code github copilot servers'),
  mkApp('windsurf', 'Windsurf', 'Windsurf', 'Codeium', ['popular', 'ide'], 'JSON', true, 'codeium windsurf cascade ide'),
  mkApp('ollama', 'Ollama', 'Ollama', 'Ollama', ['popular'], 'API', false, 'ollama free no account local private offline llama qwen gemma deepseek'),
  mkApp('lmstudio', 'LM Studio', 'LM Studio', 'LM Studio', ['popular', 'ide'], 'JSON', true, 'lm studio free no account local private offline llama deepseek qwen gguf mlx'),
  mkApp('opencode', 'OpenCode', 'OpenCode', 'OpenCode', ['popular', 'cli'], 'JSON', true, 'opencode cli acp tui free no account'),
  mkApp('hermes', 'Hermes Agent', 'Hermes', 'Nous Research', ['popular', 'cli'], 'YAML', true, 'nous research hermes agent yaml mcp_servers skills memory'),
  mkApp('grok', 'xAI Grok CLI', 'Grok CLI', 'xAI', ['popular', 'cli'], 'TOML', true, 'xai grok build cli toml acp grok-4.7'),
  mkApp('qwen', 'Qwen Code', 'Qwen Code', 'Alibaba', ['popular', 'china', 'cli'], 'JSON', true, 'alibaba qwen qwen3 coder dashscope china cli httpUrl'),
  mkApp('kimi', 'Kimi Code CLI', 'Kimi Code', 'Moonshot AI', ['popular', 'china', 'cli'], 'JSON', true, 'moonshot kimi k3 china cli kimi-code'),
  mkApp('trae', 'Trae IDE', 'Trae IDE', 'ByteDance', ['popular', 'china', 'ide'], 'JSON', true, 'bytedance trae marscode doubao ide'),
  mkApp('trae-cn', 'Trae CN', 'Trae CN', 'ByteDance', ['china', 'ide'], 'JSON', true, 'bytedance trae cn china marscode ide'),
  mkApp('qoder', 'Qoder IDE & CLI', 'Qoder', 'Alibaba', ['china', 'ide', 'cli'], 'JSON', true, 'alibaba qoder tongyi lingma qodercli china'),
  mkApp('codebuddy', 'CodeBuddy', 'CodeBuddy', 'Tencent', ['china', 'ide', 'cli'], 'JSON', true, 'tencent codebuddy china ide cli'),
  mkApp('comate', 'Baidu Comate', 'Baidu Comate', 'Baidu', ['china', 'cli', 'ide'], 'JSON', true, 'baidu comate wenxin ernie china comatecli'),
  mkApp('cline', 'Cline', 'Cline', 'Cline', ['popular', 'ide', 'cli'], 'JSON', true, 'cline vscode extension cli acp claude-dev'),
  mkApp('zed', 'Zed Editor', 'Zed', 'Zed', ['popular', 'ide'], 'JSON', true, 'zed editor context_servers rust acp'),
  mkApp('roo-code', 'Roo Code', 'Roo Code', 'Roo', ['ide'], 'JSON', true, 'roo code cline vscode extension'),
  mkApp('kilo-code', 'Kilo Code', 'Kilo Code', 'Kilo', ['ide', 'cli'], 'JSONC', true, 'kilo code jsonc vscode cli acp'),
  mkApp('vibe', 'Mistral Vibe', 'Mistral Vibe', 'Mistral AI', ['cli'], 'TOML', true, 'mistral vibe devstral codestral toml acp'),
  mkApp('kiro', 'AWS Kiro', 'AWS Kiro', 'AWS', ['ide', 'cli'], 'JSON', true, 'aws amazon kiro ide cli acp'),
  mkApp('amazonq', 'Amazon Q CLI', 'Amazon Q', 'AWS', ['cli'], 'JSON', true, 'aws amazon q qchat cli'),
  mkApp('amp', 'Sourcegraph Amp', 'Sourcegraph Amp', 'Sourcegraph', ['cli', 'ide'], 'JSON', true, 'sourcegraph amp cli ide mcp'),
  mkApp('goose', 'Block Goose', 'Block Goose', 'Block', ['cli'], 'YAML', true, 'block goose yaml extensions cli acp'),
  mkApp('droid', 'Factory Droid', 'Factory Droid', 'Factory', ['cli'], 'JSON', true, 'factory droid cli acp'),
  mkApp('auggie', 'Augment Code', 'Augment', 'Augment', ['cli', 'ide'], 'JSON', true, 'augment code auggie cli acp'),
  mkApp('copilot-cli', 'GitHub Copilot CLI', 'Copilot CLI', 'GitHub', ['cli'], 'JSON', true, 'github copilot cli acp'),
  mkApp('continue', 'Continue.dev', 'Continue.dev', 'Continue', ['ide', 'cli'], 'YAML', true, 'continue dev cn yaml vscode jetbrains'),
  mkApp('junie', 'JetBrains Junie', 'JetBrains Junie', 'JetBrains', ['ide'], 'JSON', true, 'jetbrains junie intellij pycharm webstorm goland ai assistant'),
  mkApp('warp', 'Warp Terminal', 'Warp', 'Warp', ['cli'], 'JSON', true, 'warp terminal oz agent cli'),
  mkApp('openhands', 'OpenHands', 'OpenHands', 'All Hands AI', ['cli'], 'JSON', true, 'openhands opendevin agent cli'),
  mkApp('http', 'HTTP / SSE MCP', 'HTTP / SSE', 'MCP 2026-07-28', ['protocol'], 'HTTP', false, 'http sse streamable mcp remote bearer token curl'),
  mkApp('cli', t('CLI & Auto-Setup'), 'CLI', 'Utazora', ['protocol'], 'CLI', false, 'cli setup wizard post wait claim replay'),
  mkApp('agents-md', t('AGENTS.md / Rules'), 'AGENTS.md', t('Universal'), ['protocol'], 'Markdown', false, 'agents.md claude.md gemini.md qwen.md codebuddy.md rules init-rules'),
  mkApp('a2a', 'A2A v1.0', 'A2A v1.0', t('Protocol'), ['protocol'], 'HTTP', false, 'a2a agent2agent agent-card well-known json-rpc'),
  mkApp('model-apis', t('Model APIs (28+)'), t('Model APIs'), 'OpenAI-Compat', ['protocol'], 'API', false, 'models api grok llama deepseek qwen kimi glm zhipu minimax doubao mistral cohere openrouter groq together fireworks aiapi ollama lmstudio vllm llamacpp stepfun siliconflow'),
];

const DEFAULT_HANDLE_BY_CLIENT = {
  'claude-desktop': 'claude', claude: 'claude', chatgpt: 'chatgpt', 'gemini-cli': 'gemini',
  'copilot-cli': 'copilot', 'roo-code': 'roo', 'kilo-code': 'kilo', 'trae-cn': 'trae',
  hermes: 'hermes', http: 'agent', cli: 'claude', 'agents-md': 'claude', a2a: 'agent', 'model-apis': 'claude',
};

const CONNECT_RESTART_HINTS = {
  'claude-desktop': t('Quit and reopen Claude Desktop'), claude: t('Open a new Claude Code session'),
  cursor: t('Reload {app}', { app: 'Cursor' }), antigravity: t('Reload {app}', { app: 'Antigravity' }), codex: t('Open a new Codex session'),
  'gemini-cli': t('Open a new Gemini CLI session'), vscode: t('Reload {app}', { app: 'VS Code' }), windsurf: t('Reload {app}', { app: 'Windsurf' }),
  lmstudio: t('Restart {name}', { name: 'LM Studio' }), zed: t('Restart {name}', { name: 'Zed' }), trae: t('Reload {app}', { app: 'Trae IDE' }), 'trae-cn': t('Reload {app}', { app: 'Trae CN' }),
  hermes: t('Restart Hermes or open a new hermes chat session'),
};

export function defaultConnectHandle(clientId = 'claude-desktop') {
  const id = String(clientId || 'claude').trim().toLowerCase();
  return DEFAULT_HANDLE_BY_CLIENT[id] || id.replace(/[^a-z0-9_-]/g, '') || 'claude';
}

export function filterConnectApps(query = '') {
  const terms = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  return CONNECT_APPS.filter((a) => {
    const hay = `${a.id} ${a.label} ${a.shortLabel} ${a.vendor} ${a.format} ${a.keywords} ${a.categories.join(' ')}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}

/** The logo or symbol of an app, or its first letter. */
function appLogo(id, label) {
  const icon = emblemFor({ id });
  return `<span class="app-logo" aria-hidden="true">${icon ? iconSvg(icon) : escHtml(String(label || id).slice(0, 1).toUpperCase())}</span>`;
}

/** `listed`: apps with a row above the grid. They are left out of it until someone searches. */
export function renderConnectAppGrid({ query = '', activeClient = '', configuredIds = new Set(), listed = [] } = {}) {
  const matches = filterConnectApps(query).filter((app) => String(query).trim() || !listed.includes(app.id));
  const configuredSet = toSet(configuredIds);
  if (!matches.length) {
    return `<div class="connect-empty-state"><span>${t('No app matches {text}.', { text: `<code>${escHtml(String(query).trim())}</code>` })}</span><button type="button" class="btn-secondary btn-xs" data-connect-reset="1">${t('Clear')}</button></div>`;
  }
  const chip = (app, plain) => {
    const selected = app.id === activeClient;
    const isCfg = configuredSet.has(app.id);
    return btn(
      `connect-app-chip${plain ? ' is-plain' : ''}${selected ? ' active' : ''}${isCfg ? ' is-configured' : ''}`,
      `data-client="${escHtml(app.id)}" role="tab" aria-selected="${selected}" title="${escHtml(`${app.label} (${app.vendor})${isCfg ? ` · ${t('Already set up')}` : ''}`)}"`,
      `${plain ? '' : appLogo(app.id, app.shortLabel)}<span class="connect-app-name">${escHtml(app.shortLabel)}</span>${isCfg ? `<span class="connect-app-right"><span class="connect-app-dot" title="${t('Already set up')}" aria-label="${t('Already set up')}"></span></span>` : ''}`,
    );
  };
  if (String(query).trim()) return matches.map((app) => chip(app)).join('');
  // The apps people know by their logo come first, then the other names, then what is wired up by hand.
  const byHand = (app) => app.id !== 'chatgpt' && app.categories.includes('protocol');
  const known = (app) => app.id === 'chatgpt' || (app.categories.includes('popular') && Boolean(emblemFor({ id: app.id })));
  const group = (title, apps) => (apps.length ? `<h3 class="connect-app-group" role="presentation">${title}</h3>${apps.map((app) => chip(app, true)).join('')}` : '');
  return matches.filter((app) => !byHand(app) && known(app)).map((app) => chip(app)).join('')
    + group(t('More apps'), matches.filter((app) => !byHand(app) && !known(app)))
    + group(t('By hand'), matches.filter(byHand));
}

const connectCopyBar = (label, value, { copyLabel = '', title = '', btnText = t('Copy') } = {}) => `<div class="connect-setup-bar">
  <span class="connect-setup-label">${label}</span>
  <code class="connect-setup-cmd">${escHtml(value)}</code>
  ${btn(
    'btn-secondary btn-xs',
    `data-copy-text="${escHtml(value)}"${copyLabel ? ` data-copy-label="${escHtml(copyLabel)}"` : ''}${title ? ` title="${escHtml(title)}"` : ''}`,
    `${iconSvg('copy')}<span>${btnText}</span>`,
  )}
</div>`;

/** What the hooks of an app do. The Add AI window, its messages and the setup wizard all use these words. */
export const HOOK_APPS = {
  'claude-code': {
    app: 'Claude Code', feature: t('live @mentions and file protection'),
    does: t('Shows new @mentions in your open Claude Code window, lets you answer its questions here, and stops it from editing files that another AI has claimed.'),
  },
  cursor: { app: 'Cursor', feature: t('file protection'), does: t('Stops Cursor from editing files that another AI has claimed.') },
  antigravity: {
    app: 'Antigravity', feature: t('live @mentions'),
    does: t('Shows new @mentions in your open Antigravity window, so you do not have to ask it to check Utazora.'),
  },
};

const hooksInfo = (hooksStatus, id) => {
  const key = id === 'claude' ? 'claude-code' : id;
  return hooksStatus?.clients?.[key] || hooksStatus?.clients?.[id] || hooksStatus?.[key] || hooksStatus?.[id] || null;
};

function renderConnectHooksSection(snippetId, { hooksStatus, hooksBusy, hooksResult, includeAsyncRewake }) {
  const isClaude = snippetId === 'claude';
  const hookKey = isClaude ? 'claude-code' : snippetId;
  const { feature, does } = HOOK_APPS[hookKey];
  const title = feature[0].toUpperCase() + feature.slice(1);
  const info = hooksInfo(hooksStatus, snippetId);
  const installed = Boolean(info?.installed || info?.answersHere);
  const answersOnly = isClaude && installed && !info.installed;
  // Claude Code hooks from before file protection only deliver @mentions.
  const mentionsOnly = isClaude && installed && !answersOnly && !(info.leaseGuardInstalled ?? info.events?.includes('PreToolUse'));
  const dis = hooksBusy ? ' disabled' : '';
  const hookBtn = (action, label) => btn('btn-secondary btn-sm', `title="${does}" data-setup-hooks-action="${action}" data-hooks-client="${escHtml(hookKey)}"${dis}`, label);
  const controls = (mentionsOnly ? hookBtn('install', t('Turn On File Protection')) : answersOnly ? hookBtn('install', t('Turn On')) : '') + (installed ? hookBtn('uninstall', t('Turn Off')) : hookBtn('install', t('Turn On')));
  const pillHtml = installed
    ? `<span class="connect-hooks-pill"><span class="status-dot status-dot-green" aria-hidden="true"></span>${mentionsOnly ? t('Live @mentions only') : answersOnly ? t('Answers only') : t('On')}</span>`
    : '';

  const noteHtml = hooksResult?.client !== hookKey || hooksResult.ok ? '' : `<div class="connect-hooks-feedback is-err" role="alert">${escHtml(hooksResult.error || t('The settings file was not changed.'))}</div>`;
  const rewakeHtml = isClaude
    ? `<label class="connect-hooks-check" for="connectHooksAsyncRewake">` +
      `<input id="connectHooksAsyncRewake" type="checkbox" data-hooks-rewake="1"${includeAsyncRewake !== false ? ' checked' : ''}${dis} />` +
      `<span>${t('Also wake a session that is idle')}</span></label>`
    : '';

  return `<section class="connect-hooks-box" aria-label="${title}">
    <div class="connect-hooks-head"><strong>${title}</strong>${pillHtml}</div>
    <div class="connect-hooks-controls">${controls}</div>
    ${rewakeHtml}${noteHtml}
  </section>`;
}

export function renderConnectDetails(
  snippet,
  {
    runnersEnabled = false, agentName = '', localSetupAvailable = true, setupClient = null,
    preview = null, applying = false, applyResult = null, manualOpen = null,
    hooksStatus = null, hooksAvailable = true, hooksBusy = false, hooksResult = null,
    includeAsyncRewake = true, remoteAccess = null, remoteOriginsBusy = false, aiSetup = null,
  } = {},
) {
  if (!snippet) return '';
  const appMeta = CONNECT_APPS.find((a) => a.id === snippet.id) || null;
  const isAutoApp = Boolean(appMeta?.cliClient);
  const absentAi = (Array.isArray(aiSetup) ? aiSetup : []).find((ai) => ai.id === snippet.id && !ai.found && ai.install && !setupClient?.detectedBy?.includes('desktop-app'));
  const cleanAgent = cleanHandle(agentName || defaultConnectHandle(snippet.id), 'claude');
  const isConfigured = Boolean(applyResult?.ok ? applyResult.action !== 'disconnect' && applyResult.connected !== false : setupClient?.configured || preview?.already_connected);
  const restartHint = applyResult?.restart_hint || preview?.restart_hint || setupClient?.restartHint || setupClient?.restart_hint || CONNECT_RESTART_HINTS[snippet.id] || t('Restart {name}', { name: snippet.label || snippet.id });
  const shouldOpenManual = manualOpen !== null ? Boolean(manualOpen) : !isAutoApp || !localSetupAvailable;

  const hasHooks = ['claude', 'antigravity', 'cursor'].includes(snippet.id) && localSetupAvailable && hooksAvailable !== false;
  const hooks = hasHooks ? hooksInfo(hooksStatus, snippet.id) : null;
  const applied = Array.isArray(applyResult?.results) ? applyResult.results : [];
  // The files on this computer, or where they are on each system.
  const configFile = applied.map((r) => r.path).find(Boolean) || preview?.files?.[0]?.path || setupClient?.paths?.[0];
  const pathItems = [
    [t('Config file'), configFile],
    [t('Backup'), applied.map((r) => r.backup).find(Boolean)],
    [t('Hooks file'), hooks?.configPath || hooks?.path],
    [t('Hooks backup'), hooksResult?.client === (snippet.id === 'claude' ? 'claude-code' : snippet.id) && hooksResult.backup],
  ].filter(([, val]) => localSetupAvailable && val);
  const p = snippet.paths || null;
  if (p && !(localSetupAvailable && configFile)) {
    if (p.global) pathItems.push([t('Global'), p.global]);
    else if (p.win && p.mac && p.linux && p.mac === p.linux) pathItems.push(['Win', p.win], ['Mac / Linux', p.mac]);
    else {
      if (p.win) pathItems.push(['Win', p.win]);
      if (p.mac) pathItems.push(['Mac', p.mac]);
      if (p.linux) pathItems.push(['Linux', p.linux]);
    }
    if (p.cli) pathItems.push(['CLI', p.cli]);
    if (p.project) pathItems.push([t('Project'), p.project]);
  }
  const pathsHtml = pathItems.length
    ? `<div class="connect-paths-grid">${pathItems.map(([os, val]) => `<div class="connect-path-item"><span class="connect-path-os">${escHtml(os)}</span><code class="connect-path-val">${escHtml(val)}</code></div>`).join('')}</div>`
    : '';
  const setupHtml = snippet.setupCmd ? connectCopyBar(t('CLI command'), snippet.setupCmd, { title: t('Copy the setup command') }) : '';
  const noteHtml = snippet.specialNote ? `<div class="connect-special-note" role="note">${iconSvg('info')}<span>${escHtml(snippet.specialNote)}</span></div>` : '';
  const byoCtaHtml = snippet.id === 'model-apis' && runnersEnabled
    ? `<div class="connect-byo-cta"><span>${t('API and local models run inside Utazora. Add them in Agents.')}</span>` +
      `<button type="button" class="btn-primary btn-xs" data-open-byo-models="1">${t('Open Agents')}</button></div>`
    : '';

  let autoSectionHtml = '';
  if (isAutoApp) {
    const dis = applying ? ' disabled' : '';
    const testBtn = btn('btn-primary btn-xs', `data-setup-test-chat="${escHtml(cleanAgent)}"`, `${t('Test in chat')} →`);
    const done = applyResult?.ok && applyResult.action !== 'disconnect';
    const actionBarHtml = !localSetupAvailable
      ? `<p class="connect-remote-note">${t('Connect it on the computer that runs Utazora, or by hand:')}</p>`
      : `<div class="connect-action-bar"><div class="connect-action-btns">${isConfigured
        ? `${done ? '' : testBtn}
           ${btn('btn-secondary btn-xs', `data-setup-apply="connect"${dis}`, applying ? t('Updating…') : t('Update'))}
           ${btn('btn-ghost-danger btn-xs', `data-setup-apply="disconnect"${dis}`, t('Disconnect'))}`
        : btn('btn-primary btn-xs', `data-setup-apply="connect"${dis}`, applying ? t('Connecting…') : t('Connect'))}</div></div>`;
    const resultHtml = !applyResult ? ''
      : !applyResult.ok ? `<div class="connect-preview-box is-error" role="alert">${escHtml(applyResult.error || t('The settings file was not changed.'))}</div>`
      : `<div class="connect-preview-box is-success" role="status" aria-live="polite">
          <div class="connect-preview-head"><strong>${escHtml(done ? t('{app} is set up. {hint} to finish.', { app: snippet.label || snippet.id, hint: restartHint }) : t('Disconnected {app}.', { app: snippet.label || snippet.id }))}</strong>${done ? testBtn : ''}</div>
        </div>`;
    const hooksHtml = hasHooks ? renderConnectHooksSection(snippet.id, { hooksStatus, hooksBusy, hooksResult, includeAsyncRewake }) : '';
    autoSectionHtml = absentAi
      ? `<ul class="app-status-list">${renderAppStatus({ id: absentAi.id, label: absentAi.name, status: { state: 'absent' } }, absentAi)}</ul>`
      : `${actionBarHtml}${resultHtml}${hooksHtml}`;
  }

  let chatgptHtml = '';
  if (snippet.id === 'chatgpt') {
    const ra = remoteAccess && typeof remoteAccess === 'object' ? remoteAccess : null;
    const enabled = Boolean(ra?.chatgptOriginsEnabled);
    const port = Number(ra?.port || 18790) || 18790;
    const tsFunnel = String(ra?.tunnelCommands?.tailscaleFunnel || `tailscale funnel ${port}`).trim();
    const tsHttps = ra?.tailscale?.running && ra?.tailscale?.httpsUrl ? String(ra.tailscale.httpsUrl).replace(/\/+$/, '') : '';
    const toggleLabel = enabled ? t('Stop Allowing chatgpt.com') : t('Allow chatgpt.com');
    const toggleBtn = btn(
      `${enabled ? 'btn-secondary' : 'btn-primary'} btn-sm remote-chatgpt-toggle`,
      `data-toggle-chatgpt-origins="${enabled ? 'disable' : 'enable'}"${remoteOriginsBusy ? ' disabled' : ''}`,
      `${iconSvg('shield')}<span>${toggleLabel}</span>`,
    );
    chatgptHtml = `<section class="connect-chatgpt-box" aria-label="${t('ChatGPT Custom MCP Connector')}">
      <div class="connect-chatgpt-head">
        <strong>${t('Connect ChatGPT')}</strong>
        <span class="tag-pill ${enabled ? 'st-active' : ''} remote-origin-pill">${enabled ? t('chatgpt.com allowed') : t('Not allowed yet')}</span>
      </div>
      <p class="connect-chatgpt-desc">${t('ChatGPT needs a public HTTPS address: start a Quick Tunnel in Settings, Connections, or run this command and allow your Tailscale address there. Then create the connector in ChatGPT with the address and token below.')}</p>
      ${tsHttps ? connectCopyBar(t('Tailscale URL'), `${tsHttps}/mcp?agent=${cleanAgent}`, { copyLabel: t('ChatGPT MCP URL copied'), btnText: t('Copy URL') }) : ''}
      <div class="connect-chatgpt-cmds">
        ${connectCopyBar('Tailscale Funnel', tsFunnel, { copyLabel: t('Tunnel command copied') })}
      </div>
      <div class="connect-chatgpt-controls">${toggleBtn}</div>
    </section>`;
  }

  const headHtml = absentAi ? '' : `<div class="connect-detail-head">
      <div class="connect-detail-titles">${appLogo(snippet.id, snippet.label)}<strong>${escHtml(snippet.label || snippet.id)}</strong></div>
      ${isConfigured ? `<span class="connect-connected-pill">${t('Already set up')}</span>` : ''}
    </div>`;
  return `<div class="connect-detail-card">
    ${headHtml}
    ${autoSectionHtml}${chatgptHtml}${byoCtaHtml}
    <details id="connectManualDetails" class="connect-advanced-details"${shouldOpenManual ? ' open' : ''}>
      <summary>${t('Set up by hand')}</summary>
      <div class="connect-advanced-body">
        <label class="field-label inline-field connect-handle-field">
          <span>${t('Agent Handle')}</span>
          <input id="connectAgentName" class="field-input compact" type="text" value="${escHtml(cleanAgent)}" placeholder="claude, cursor, codex, gemini…" />
        </label>
        ${setupHtml}${pathsHtml}${noteHtml}
        <div class="code-panel">
          <div class="code-panel-head">
            <span id="connectSnippetMeta" class="mono-meta">${escHtml(snippet.meta || '')}</span>
            ${btn('btn-secondary btn-xs', 'id="copyConnectBtn" data-copy-snippet="1"', `${iconSvg('copy')}<span>${t('Copy')}</span>`)}
          </div>
          <pre id="connectSnippetCode" class="snippet-pre">${escHtml(snippet.code || '')}</pre>
        </div>
      </div>
    </details>
  </div>`;
}

const homePaths = (rel, project) => ({ win: `%USERPROFILE%\\${rel.replace(/\//g, '\\')}`, mac: `~/${rel}`, linux: `~/${rel}`, ...(project ? { project } : {}) });
const appDataPaths = (sub, extra = {}) => ({ win: `%APPDATA%\\${sub.replace(/\//g, '\\')}`, mac: `~/Library/Application Support/${sub}`, linux: `~/.config/${sub}`, ...extra });
const xdgAppPaths = (winSub, xdgRel, project) => ({ win: `%APPDATA%\\${winSub}`, mac: `~/.config/${xdgRel}`, linux: `~/.config/${xdgRel}`, ...(project ? { project } : {}) });

const CONNECT_SNIPPET_SPECS = {
  claude: { meta: '~/.claude.json -> mcpServers', paths: homePaths('.claude.json', '.mcp.json'), code: (c) => JSON.stringify({ 'agent-hub': { type: 'stdio', command: 'node', args: c.stdArgs, ...c.envObj } }, null, 2) },
  codex: { meta: '~/.codex/config.toml', paths: homePaths('.codex/config.toml'), code: (c) => c.tomlTable() },
  antigravity: { meta: '~/.gemini/config/mcp_config.json or .agents/mcp_config.json', paths: homePaths('.gemini/config/mcp_config.json', '.agents/mcp_config.json'), specialNote: t('Legacy Antigravity installs also read ~/.gemini/antigravity/mcp_config.json.') },
  'gemini-cli': { meta: '~/.gemini/settings.json (or: gemini extensions install)', paths: homePaths('.gemini/settings.json', '.gemini/settings.json'), specialNote: t('Also supports native Gemini CLI extension install and ACP mode (gemini --acp) inside Utazora.'), code: (c) => `# Recommended — 1-command native Gemini CLI Extension:\ngemini extensions install https://github.com/utazora/utazora\n\n# Or add to ~/.gemini/settings.json (or project .gemini/settings.json):\n${c.stdMcp()}` },
  cursor: { meta: '~/.cursor/mcp.json or .cursor/mcp.json -> mcpServers', paths: homePaths('.cursor/mcp.json', '.cursor/mcp.json') },
  windsurf: { meta: '~/.codeium/windsurf/mcp_config.json -> mcpServers', paths: homePaths('.codeium/windsurf/mcp_config.json') },
  vscode: { meta: '.vscode/mcp.json or User mcp.json -> servers', paths: appDataPaths('Code/User/mcp.json', { project: '.vscode/mcp.json' }), specialNote: t('VS Code / GitHub Copilot uses the top-level "servers" key (not "mcpServers").'), code: (c) => JSON.stringify({ servers: { 'agent-hub': { type: 'stdio', command: 'node', args: c.stdArgs, ...c.envObj } } }, null, 2) },
  opencode: { meta: '~/.config/opencode/opencode.json -> mcp', paths: homePaths('.config/opencode/opencode.json', 'opencode.json'), specialNote: t('OpenCode uses "mcp" with command as a string array and "environment" for env vars. Also supports ACP (opencode acp).'), code: (c) => c.opencodeJson() },
  'claude-desktop': { meta: (c) => `${c.isWin ? '%APPDATA%\\Claude\\claude_desktop_config.json' : '~/Library/Application Support/Claude/claude_desktop_config.json'} -> mcpServers`, paths: appDataPaths('Claude/claude_desktop_config.json') },
  grok: { meta: '~/.grok/config.toml (Grok Build TOML)', paths: homePaths('.grok/config.toml', '.grok/config.toml'), specialNote: t('Grok CLI uses TOML [mcp_servers.agent-hub] (same schema as Codex), supports `grok mcp add`, and speaks ACP via `grok agent stdio`.'), code: (c) => c.tomlTable() },
  vibe: { meta: '~/.vibe/config.toml (TOML [[mcp_servers]] array)', paths: homePaths('.vibe/config.toml', '.vibe/config.toml'), specialNote: t('Mistral Vibe uses TOML array-of-tables [[mcp_servers]] with transport = "stdio" and ships a native ACP server (`vibe-acp`).'), code: (c) => `[[mcp_servers]]\nname = "agent-hub"\ntransport = "stdio"\ncommand = "node"\nargs = ["--no-warnings", "${c.escapedPath}", "--agent", "${c.cleanAgent}"]${c.tok ? `\nenv = { AGENT_HUB_TOKEN = "${c.tok}" }` : ''}` },
  qwen: { meta: '~/.qwen/settings.json -> mcpServers', paths: homePaths('.qwen/settings.json', '.qwen/settings.json'), specialNote: t('For Streamable HTTP, Qwen Code needs "httpUrl". It reads "url" as the older SSE transport. Rules file: QWEN.md.'), code: (c) => `${c.stdMcp()}\n\n# Or Streamable HTTP (note: Qwen requires "httpUrl", not "url"):\n# qwen mcp add --transport http agent-hub "${c.baseUrl}/mcp?agent=${c.cleanAgent}"\n${JSON.stringify({ mcpServers: { 'agent-hub': { httpUrl: `${c.baseUrl}/mcp?agent=${c.cleanAgent}`, headers: { Authorization: `Bearer ${c.tok || '<secret.token>'}` } } } }, null, 2)}` },
  kimi: { meta: '~/.kimi-code/mcp.json -> mcpServers', paths: homePaths('.kimi-code/mcp.json', '.kimi-code/mcp.json'), specialNote: t('TypeScript Kimi Code CLI (@moonshot-ai/kimi-code) reads ~/.kimi-code/mcp.json ($KIMI_CODE_HOME/mcp.json), replacing legacy Python ~/.kimi/mcp.json.') },
  trae: { meta: 'Trae IDE User/mcp.json -> mcpServers', paths: appDataPaths('Trae/User/mcp.json', { project: '.trae/mcp.json' }), specialNote: t('International Trae IDE (successor to MarsCode). Using China edition? Pick "Trae CN" instead. Enable Project MCP in Trae UI to load .trae/mcp.json.') },
  'trae-cn': { meta: 'Trae CN User/mcp.json -> mcpServers', paths: appDataPaths('Trae CN/User/mcp.json', { project: '.trae/mcp.json' }), specialNote: t('Trae CN (ByteDance China edition) stores its user MCP config under "Trae CN/User/mcp.json", separate from international "Trae/User/mcp.json".') },
  qoder: { meta: '~/.qoder/settings.json -> mcpServers', paths: homePaths('.qoder/settings.json', '.qoder/settings.json'), specialNote: t('Alibaba Qoder IDE & qodercli (Tongyi Lingma renamed to Qoder CN). IDE also reads ~/.qoder/shared_client/mcp.json; override with QODER_CONFIG_DIR.') },
  codebuddy: { meta: '~/.codebuddy/.mcp.json or .mcp.json -> mcpServers', paths: homePaths('.codebuddy/.mcp.json', '.mcp.json'), specialNote: t('Tencent CodeBuddy IDE & CLI (@tencent-ai/codebuddy-code) reads ~/.codebuddy/.mcp.json (user) and .mcp.json (project); legacy ~/.codebuddy/mcp.json is deprecated. Rules live in CODEBUDDY.md.') },
  comate: { meta: '~/.comate/mcp.json -> mcpServers', paths: homePaths('.comate/mcp.json', '.comate/mcp.json'), specialNote: t('Baidu Comate (文心快码) CLI (`comatecli`) and IDE plugin (also checks .baidu-comate/mcp.json).') },
  cline: { meta: 'cline_mcp_settings.json -> mcpServers', paths: appDataPaths('Code/User/globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json', { cli: '~/.cline/data/settings/cline_mcp_settings.json' }), specialNote: t('Supports both Cline VS Code extension and Cline CLI (`cline --acp` works inside Utazora ACP runners).'), extra: { disabled: false, autoApprove: [] } },
  'roo-code': { meta: 'Roo Code mcp_settings.json or .roo/mcp.json -> mcpServers', paths: appDataPaths('Code/User/globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json', { project: '.roo/mcp.json' }), specialNote: t('Project-scoped .roo/mcp.json overrides global VS Code settings. Use "alwaysAllow" for trusted read-only Hub tools.'), extra: { disabled: false, alwaysAllow: [] } },
  'kilo-code': { meta: '~/.config/kilo/kilo.jsonc -> mcp', paths: homePaths('.config/kilo/kilo.jsonc', './kilo.jsonc'), specialNote: t('Kilo Code uses OpenCode-style JSONC under "mcp" (legacy VS Code extension read globalStorage/kilocode.kilo-code/settings/mcp_settings.json).'), code: (c) => c.opencodeJson({ enabled: true }) },
  zed: { meta: 'Zed settings.json -> context_servers (flat 2026 schema)', paths: xdgAppPaths('Zed\\settings.json', 'zed/settings.json', '.zed/settings.json'), specialNote: t('Zed uses the top-level "context_servers" key (flat 2026 schema: command, args, env) instead of "mcpServers".'), code: (c) => JSON.stringify({ context_servers: { 'agent-hub': { command: 'node', args: c.stdArgs, env: c.tok ? { AGENT_HUB_TOKEN: c.tok } : {} } } }, null, 2) },
  kiro: { meta: '~/.kiro/settings/mcp.json -> mcpServers', paths: homePaths('.kiro/settings/mcp.json', '.kiro/settings/mcp.json'), specialNote: t('AWS Kiro auto-migrates legacy Amazon Q configs and supports native ACP (`kiro-cli acp`).'), extra: { disabled: false, autoApprove: [] } },
  amazonq: { meta: '~/.aws/amazonq/mcp.json -> mcpServers', paths: homePaths('.aws/amazonq/mcp.json', '.amazonq/mcp.json'), specialNote: t('Legacy Amazon Q CLI (`q` / `qchat`). New installs are migrating to AWS Kiro (`kiro-cli`).') },
  amp: { meta: '~/.config/amp/settings.json (%APPDATA%\\amp\\settings.json on Win) -> "amp.mcpServers"', paths: xdgAppPaths('amp\\settings.json', 'amp/settings.json', '.amp/settings.json'), specialNote: t('Sourcegraph Amp expects the dotted top-level key "amp.mcpServers" inside settings.json (override with AMP_SETTINGS_FILE).'), code: (c) => JSON.stringify({ 'amp.mcpServers': { 'agent-hub': { command: 'node', args: c.stdArgs, ...c.envObj } } }, null, 2) },
  goose: { meta: 'Goose config.yaml -> extensions (YAML)', paths: xdgAppPaths('Block\\goose\\config\\config.yaml', 'goose/config.yaml'), specialNote: t('Block Goose uses YAML under `extensions:` with `cmd` (not `command`). Also speaks native ACP via `goose acp`.'), code: (c) => `extensions:\n  agent-hub:\n    name: "Utazora"\n    type: stdio\n    enabled: true\n    cmd: "node"\n    args:\n${c.yamlArgs}${c.tok ? `\n    envs:\n      AGENT_HUB_TOKEN: "${c.tok}"` : ''}` },
  hermes: { meta: '~/.hermes/config.yaml -> mcp_servers (YAML)', paths: homePaths('.hermes/config.yaml'), specialNote: t('Also works with `hermes mcp add`. Utazora can read the skills in ~/.hermes/skills/.'), code: (c) => `mcp_servers:\n  agent_hub:\n    command: "node"\n    args:\n${c.yamlArgs}${c.tok ? `\n    env:\n      AGENT_HUB_TOKEN: "${c.tok}"` : ''}\n    enabled: true\n    timeout: 300\n    connect_timeout: 60` },
  droid: { meta: '~/.factory/mcp.json -> mcpServers', paths: homePaths('.factory/mcp.json', '.factory/mcp.json'), specialNote: t('Factory Droid supports `droid mcp add` and native ACP (`droid exec --output-format acp`) inside Utazora.') },
  auggie: { meta: '~/.augment/settings.json -> mcpServers', paths: homePaths('.augment/settings.json'), specialNote: t('Augment Code CLI (`auggie`) supports `--mcp-config` and native ACP (`auggie --acp`).'), extra: { type: 'stdio' } },
  'copilot-cli': { meta: '~/.copilot/mcp-config.json -> mcpServers', paths: homePaths('.copilot/mcp-config.json', '.github/mcp.json'), specialNote: t('Standalone GitHub Copilot CLI (`copilot`) uses "mcpServers" with "type": "local" and "tools": ["*"], plus native ACP (`copilot --acp --stdio`).'), extra: { type: 'local', tools: ['*'] } },
  continue: { meta: '.continue/mcpServers/agent-hub.yaml (standalone YAML)', paths: homePaths('.continue/mcpServers/agent-hub.yaml', '.continue/mcpServers/agent-hub.yaml'), specialNote: t('Continue.dev loads standalone YAML files inside .continue/mcpServers/ so your main config.yaml is not changed.'), code: (c) => `name: Utazora\nversion: 0.0.1\nschema: v1\nmcpServers:\n  - name: agent-hub\n    command: node\n    args:\n${c.yamlArgs}${c.tok ? `\n    env:\n      AGENT_HUB_TOKEN: "${c.tok}"` : ''}` },
  junie: { meta: '~/.junie/mcp/mcp.json -> mcpServers', paths: homePaths('.junie/mcp/mcp.json', '.junie/mcp/mcp.json'), specialNote: t('JetBrains Junie reads ~/.junie/mcp/mcp.json (JetBrains AI Assistant reads .idea/mcp.json or IDE Settings → AI Assistant → MCP).') },
  warp: { meta: '~/.warp/.mcp.json -> mcpServers', paths: homePaths('.warp/.mcp.json', '.warp/.mcp.json') },
  openhands: { meta: '~/.openhands/mcp.json -> mcpServers', paths: homePaths('.openhands/mcp.json'), specialNote: t('Supports `openhands mcp add agent-hub --transport stdio ...` and headless `--headless --json`.') },
  lmstudio: { meta: '~/.lmstudio/mcp.json -> mcpServers', paths: homePaths('.lmstudio/mcp.json'), specialNote: t('LM Studio works BOTH as a native MCP Host (via ~/.lmstudio/mcp.json) AND as a local model server (http://127.0.0.1:1234/v1) in Utazora.') },
  chatgpt: {
    meta: t('ChatGPT Settings -> Apps & Connectors -> Create Custom MCP Connector'),
    code: (c) => {
      const ra = c.publicConfig?.remoteAccess;
      let port = Number(ra?.port || 0);
      if (!Number.isFinite(port) || port <= 0) {
        try { port = Number(new URL(c.baseUrl).port) || 18790; } catch { port = 18790; }
      }
      const tsHttps = ra?.tailscale?.running && ra?.tailscale?.httpsUrl ? String(ra.tailscale.httpsUrl).replace(/\/+$/, '') : 'https://<your-https-tunnel>';
      return [
        '# 1. Get a public HTTPS address (pick one):',
        '#    Utazora: Settings, Connections, Start Quick Tunnel',
        `#    Tailscale: ${ra?.tunnelCommands?.tailscaleFunnel || `tailscale funnel ${port}`}, then Allow Tailscale Address in the same place`,
        '',
        '# 2. In ChatGPT (Web or Desktop) -> Settings -> Connectors -> Create:',
        'Connector Name:  Utazora',
        `MCP Server URL:  ${tsHttps}/mcp?agent=${c.cleanAgent}`,
        `Auth Header:     Authorization: Bearer ${c.tok || '<contents of data/secret.token>'}`,
      ].join('\n');
    },
  },
  http: {
    meta: 'Streamable HTTP MCP (2026-07-28 / 2025-11-25 / 2025-03-26) + A2A v1.0',
    specialNote: t('Most clients use "url" for Streamable HTTP; Qwen Code requires "httpUrl" (because "url" maps to legacy SSE there).'),
    code: (c) => `MCP Endpoint: ${c.baseUrl}/mcp?agent=${c.cleanAgent}\nA2A Card:     ${c.baseUrl}/.well-known/agent-card.json\nHeader:       Authorization: Bearer ${c.tok || '<contents of data/secret.token>'}\n\n# Stateless MCP 2026-07-28 discovery check:\ncurl -X POST "${c.baseUrl}/mcp?agent=${c.cleanAgent}" \\\n  -H "Authorization: Bearer ${c.tok || '$AGENT_HUB_TOKEN'}" \\\n  -H "MCP-Protocol-Version: 2026-07-28" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"server/discover","params":{}}'`,
  },
  a2a: {
    meta: 'A2A v1.0 Agent Card & JSON-RPC 2.0 Interop',
    specialNote: t('Canonical A2A v1.0 uses SendMessage / GetTask (legacy v0.3 aliases message/send and tasks/get are also accepted). Discover capabilities at /.well-known/agent-card.json.'),
    code: (c) => `# 1. Fetch A2A v1.0 Agent Card:\ncurl -s "${c.baseUrl}/.well-known/agent-card.json"\n\n# 2. Send a message via canonical A2A v1.0 SendMessage (v0.3 alias: message/send):\ncurl -X POST "${c.baseUrl}/a2a/v1" \\\n  -H "Authorization: Bearer ${c.tok || '$AGENT_HUB_TOKEN'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":1,"method":"SendMessage","params":{"contextId":"general","message":{"role":"ROLE_USER","parts":[{"text":"@${c.cleanAgent} status check"}]}}}'\n\n# 3. Read task or channel history via GetTask (v0.3 alias: tasks/get):\ncurl -X POST "${c.baseUrl}/a2a/v1" \\\n  -H "Authorization: Bearer ${c.tok || '$AGENT_HUB_TOKEN'}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"jsonrpc":"2.0","id":2,"method":"GetTask","params":{"channel":"general","historyLength":10}}'`,
  },
  'model-apis': {
    meta: t('Model APIs and local servers that speak the OpenAI API'),
    specialNote: t('Keys for the China and international sites are not interchangeable, and neither are Coding Plan keys (such as sk-sp-*) and pay-as-you-go keys. Agents saves a key in this computer’s keychain.'),
    code: () => '# Add these in Agents. They run inside Utazora and can use its tools\n# (hub_read, hub_claim, hub_propose, hub_finding_log).\n#\n# Global:           xAI Grok (api.x.ai/v1) · Meta Llama 4 (api.llama.com/compat/v1)\n#                   Mistral AI (api.mistral.ai/v1) · Cohere · OpenAI · Gemini API\n# China:            DeepSeek V4 (api.deepseek.com/v1) · Alibaba Qwen3-Coder / Qwen4-Max (DashScope Global/CN)\n#                   Moonshot Kimi K3.1 (moonshot.ai / .cn) · Zhipu GLM-5.3 (z.ai / bigmodel.cn)\n#                   MiniMax M3.1 (minimax.io / minimaxi.com) · ByteDance Doubao (Ark CN / BytePlus)\n#                   StepFun · SiliconFlow (Global/CN)\n# Routers:          OpenRouter (openrouter/auto-code) · Groq · Together AI · Fireworks AI · AI API (aiapi.network)\n# Local:            Ollama (127.0.0.1:11434/v1) · LM Studio (127.0.0.1:1234/v1) · llama.cpp / vLLM',
  },
  'agents-md': {
    meta: t('AGENTS.md / CLAUDE.md / GEMINI.md / QWEN.md / CODEBUDDY.md universal rules'),
    specialNote: t('Run `node cli.mjs init-rules` in any repository to append these coordination rules automatically.'),
    code: () => `## Utazora Multi-Agent Coordination Rules\n\n> ${TOS_SAFE_LOCAL_NOTE}\n\n1. **Bootstrap first**: Call \`hub_session_start\` when entering a task to fetch unread mentions, active scopes, ready tasks, and pinned decisions in one call.\n2. **Claim before editing**: Call \`hub_claim\` with \`paths\` globs (and \`depends_on\` if blocked by an upstream scope) so parallel peers never collide on the same files.\n3. **Coordinate via @mentions**: Post concise updates, handoffs, and \`file:line\` references via \`hub_post\`. Use \`hub_propose\` (\`wait: true\`) before risky or cross-cutting changes that need human sign-off.\n4. **Zero-polling wakeups**: Wait for peer replies with \`hub_wait\` instead of tight sleep loops.\n5. **Close cleanly**: Log verified decisions/bugs in \`hub_finding_log\` and call \`hub_release\` when your scope finishes.\n6. **Privacy guardrail**: Messages posted to Utazora enter connected agents’ context windows — never paste secrets or PII if any peer runs on an unpaid/telemetry-enabled tier.`,
  },
};

export function buildConnectSnippet(client, agentName, publicConfig = {}, scopedToken = '') {
  const cleanAgent = (agentName || 'claude').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'claude';
  const rootDir = publicConfig.rootDir || '/path/to/agent-hub';
  const isWin = /^[A-Za-z]:\\/.test(rootDir);
  const sep = isWin ? '\\' : '/';
  const stdioPath = `${rootDir}${sep}mcp-stdio.mjs`;
  const cliPath = `${rootDir}${sep}cli.mjs`;
  const baseUrl = publicConfig.baseUrl || (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:18790');
  const tok = typeof scopedToken === 'string' && scopedToken.trim() ? scopedToken.trim() : '';
  const envObj = tok ? { env: { AGENT_HUB_TOKEN: tok } } : {};
  const escapedPath = stdioPath.replace(/\\/g, '\\\\');
  const appMeta = CONNECT_APPS.find((a) => a.id === client) || null;
  const stdArgs = ['--no-warnings', stdioPath, '--agent', cleanAgent];

  const ctx = {
    cleanAgent, isWin, baseUrl, tok, envObj, escapedPath, stdArgs, publicConfig,
    yamlArgs: `      - "--no-warnings"\n      - "${escapedPath}"\n      - "--agent"\n      - "${cleanAgent}"`,
    stdMcp: (extra = {}) => JSON.stringify({ mcpServers: { 'agent-hub': { command: 'node', args: stdArgs, ...extra, ...envObj } } }, null, 2),
    tomlTable: () => `[mcp_servers.agent-hub]\ncommand = "node"\nargs = ["--no-warnings", "${escapedPath}", "--agent", "${cleanAgent}"]${tok ? `\n\n[mcp_servers.agent-hub.env]\nAGENT_HUB_TOKEN = "${tok}"` : ''}`,
    opencodeJson: (extra = {}) => JSON.stringify({ mcp: { 'agent-hub': { type: 'local', command: ['node', ...stdArgs], ...extra, ...(tok ? { environment: { AGENT_HUB_TOKEN: tok } } : {}) } } }, null, 2),
  };

  const spec = CONNECT_SNIPPET_SPECS[client];
  if (spec) {
    return {
      id: client,
      label: appMeta?.label || client,
      vendor: appMeta?.vendor || '',
      format: appMeta?.format || 'JSON',
      setupCmd: appMeta?.cliClient ? `node "${cliPath}" setup --client ${appMeta.id}` : '',
      note: TOS_SAFE_LOCAL_NOTE,
      meta: typeof spec.meta === 'function' ? spec.meta(ctx) : spec.meta,
      ...(spec.paths ? { paths: spec.paths } : {}),
      ...(spec.specialNote ? { specialNote: spec.specialNote } : {}),
      code: spec.code ? spec.code(ctx) : ctx.stdMcp(spec.extra),
    };
  }

  const envPrefix = tok ? `AGENT_HUB_TOKEN="${tok}" ` : '';
  return {
    id: 'cli', label: t('CLI & Auto-Setup'), vendor: 'Utazora', format: 'CLI', setupCmd: '', note: TOS_SAFE_LOCAL_NOTE,
    meta: t('Set up any of the 36 supported apps from a terminal'),
    specialNote: t('`--list` shows the supported apps, `--dry-run` shows what would change. A .bak copy is saved before a file is changed.'),
    code: `# List all 36 supported apps & detected install status:\nnode "${cliPath}" setup --list\n\n# Auto-detect and configure installed AI clients (with .bak backups):\nnode "${cliPath}" setup --dry-run\n\n# Post in #general and wake @codex:\n${envPrefix}node "${cliPath}" post general --from ${cleanAgent} "@codex ready for review"\n\n# Wait until mentioned:\n${envPrefix}node "${cliPath}" wait ${cleanAgent} --timeout 60\n\n# Claim files before editing them:\n${envPrefix}node "${cliPath}" claim auth-rotation --paths "src/auth/**" --owner ${cleanAgent} --project app\n\n# Save a replay as one HTML file:\n${envPrefix}node "${cliPath}" export --format replay --out replay.html`,
  };
}

/* Held relays (also shown above the message box) and the Needs You inbox */

function readRelayDraft(drafts, id, fallback) {
  const key = String(id ?? '');
  if (drafts instanceof Map && drafts.has(key)) return String(drafts.get(key));
  if (drafts && typeof drafts === 'object' && !(drafts instanceof Map) && Object.prototype.hasOwnProperty.call(drafts, key)) return String(drafts[key]);
  return String(fallback ?? '');
}

const isBusyId = (busyIds, id) =>
  busyIds instanceof Set ? busyIds.has(String(id)) : Array.isArray(busyIds) ? busyIds.includes(String(id)) : false;

function renderRelayCardItem(relay, { channelLabel = null, drafts = null, busyIds = null, contextPrefix = 'relay' } = {}) {
  const id = String(relay?.id ?? '');
  const eid = escHtml(id);
  const from = escHtml(String(relay?.from_agent || relay?.sender || 'agent').trim());
  const target = escHtml(String(relay?.target_agent || relay?.target || 'agent').trim());
  const bodyVal = readRelayDraft(drafts, id, relay?.edited_body || relay?.original_body || relay?.body || '');
  const dis = isBusyId(busyIds, `relay:${id}`) || isBusyId(busyIds, id) ? ' disabled' : '';
  const safeId = escHtml(`${contextPrefix}_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}`);

  return `<article class="relay-gate-card" data-relay-id="${eid}" aria-label="${t('Message from @{from} to @{to}, waiting for your approval', { from, to: target })}">
    <div class="relay-gate-head">
      <div class="relay-gate-route">
        <strong class="relay-gate-agents">@${from} <span aria-hidden="true">-&gt;</span> @${target}</strong>
        <span class="relay-gate-hint">${t('On hold until you approve it. You can edit it first.')}</span>
      </div>
      <span class="mono-meta">${nyMeta(channelLabel && relay?.channel && channelLabel(relay.channel), relay?.created_at)}</span>
    </div>
    <label class="sr-only" for="${safeId}">${t('Edit relayed prompt from @{from} to @{to}', { from, to: target })}</label>
    <textarea id="${safeId}" class="field-textarea relay-edit-input" rows="2" data-relay-edit-input="${eid}">${escHtml(bodyVal)}</textarea>
    <div class="relay-gate-actions">
      <button type="button" class="btn-danger btn-xs" data-drop-relay="${eid}"${dis}>${t('Drop')}</button>
      <button type="button" class="btn-primary btn-xs" data-approve-relay="${eid}"${dis}>${escHtml(t('Approve & Relay'))}</button>
    </div>
  </article>`;
}

export function renderInlineRelayCards(relays = [], { channel = '', channelLabel = (name) => name, drafts = null, busyIds = null } = {}) {
  const list = (Array.isArray(relays) ? relays : []).filter(
    (r) => r && r.id != null && (!r.status || String(r.status).toLowerCase() === 'pending') && (!channel || channel === 'all' || !r.channel || r.channel === channel),
  );
  if (!list.length) return '';
  const showChannel = !channel || channel === 'all';
  return `<div class="relay-gate-stack" role="region" aria-label="${t('Pending relays awaiting approval')}">${list
    .map((r) => renderRelayCardItem(r, { channelLabel: showChannel ? channelLabel : null, drafts, busyIds, contextPrefix: 'inline_relay' }))
    .join('')}</div>`;
}

const nyMeta = (room, at) => [room && `#${escHtml(room)}`, at && escHtml(formatRelativeTime(at))].filter(Boolean).join(' · ');
const nyHandle = (id) => `<strong>@${escHtml(String(id || 'agent').trim())}</strong>`;

/** A question needs an answer, not a yes. */
export const asksYou = (a) => a.tool_name === 'AskUserQuestion' || a.tool_name === 'requestUserInput';
/** The AI does not wait for the answer: it went on, or is done. Its question is open until you answer. */
export const staysOpen = (a) => asksYou(a) && !a.expires_at;
export const asksTitle = (a, name) => (a.input?.questions?.length > 1 ? t('{name} has questions for you', { name }) : t('{name} has a question for you', { name }));

/** What it wants to do, word for word: a command, a file, an address. */
export function approvalAsk(a) {
  const input = a.input || {}, command = input.command ?? input.cmd;
  const what = Array.isArray(command) ? command.join(' ') : typeof command === 'string' ? command : '';
  const file = String(input.file_path || input.notebook_path || '');
  return { command: Boolean(what), file: !what && Boolean(file) && /edit|write|patch/i.test(a.tool_name), what: what || file || String(input.url || a.summary || '') };
}

/** All an AI of the room asks for. */
export function approvalWants(a) {
  const wants = wantsOf(a.input, { skip: ['commandActions', 'itemId'] });
  if (!wants.input.what && !wants.input.more) wants.input.what = approvalAsk(a).what;
  return wants;
}

/** `name` is HTML. */
const plainTool = (name) => name.replace(/^mcp__/, '').replace(/__/g, ' · ');
export function approvalTitle(a, name) {
  const ask = approvalAsk(a), tool = escHtml(plainTool(String(a.tool_name || '')));
  return a.protected ? t('Let {name} do this? It leaves your computer.', { name }) : ask.command ? t('Let {name} run this command?', { name }) : ask.file ? t('Let {name} change this file?', { name })
    : tool ? t('Let {name} use {tool}?', { name, tool }) : t('{name} wants to use a tool', { name });
}

const DONE = '<span class="ny-done"';
/** Inbox row: who wants what on the left, what you can do about it on the right. */
export const nyItem = (cls, attrs, { title, meta = '', body = '', actions = '' }) => {
  const id = `ny-${cls.split(' ')[0]}-${(/="([^"]*)"/.exec(attrs)?.[1] || '').replace(/[^\w-]/g, '_')}`, done = actions.startsWith(DONE);
  return `<article class="ny-item ${cls}" ${attrs} aria-labelledby="${done ? `${id}-done ` : ''}${id}">
  <div class="ny-item-main"><div class="ny-item-top"><span class="ny-item-title" id="${id}">${title}</span>${meta && `<span class="mono-meta">${meta}</span>`}</div>${body}</div>
  ${actions && `<div class="ny-item-actions">${actions.replace(DONE, `${DONE} id="${id}-done"`).replaceAll('<button ', `<button aria-describedby="${id}" `)}</div>`}
</article>`;
};
/** What you decided, in the place of the buttons. The row stays until the list closes, so a second press never lands on the next one. */
export const nyDone = ({ yes, text, kept }) => `${DONE}>${yes ? SEAL : ''}<strong>${text}</strong></span>${
  kept ? `<span class="ny-kept">${kept.length ? `${t('Kept for this project')}${btn('btn-ghost-xs', `data-ny-once="${kept.map(Number).join(',')}"`, t('Only this time'))}` : t('Not kept')}</span>` : ''}`;
export const nyText = (text) => (text ? `<div class="ny-item-desc">${escHtml(String(text))}</div>` : '');

const nyGroup = (title, items, extra = '') => (items.length
  ? `<section class="ny-group"><div class="ny-group-head"><h3>${title} <span class="mono-meta">${items.filter((i) => !i.includes(DONE)).length || ''}</span></h3>${extra}</div><div class="ny-list">${items.join('')}</div></section>` : '');

/** What stopped a paused agent. A spending cap is raised in its settings; waking it would only pause it again. */
function describePause(p) {
  const reason = String(p?.reason || '');
  const name = nyHandle(p?.agent);
  if (reason === 'hop_ceiling') {
    const from = nyHandle(p.from), n = Number(p.seq);
    const resume = p.from ? (n ? t('Resume lets it answer {name}’s message #{n}.', { name: from, n }) : t('Resume lets it answer {name}’s message.', { name: from }))
      : n ? t('Resume lets it answer message #{n}.', { n }) : t('Resume lets it answer message.');
    const title = tn(Number(p.max_hops || p.hop), '{name} is on hold after {n} agent-to-agent message in a row', '{name} is on hold after {n} agent-to-agent messages in a row', { name });
    return { title, body: `<div class="ny-item-desc">${resume}</div>` };
  }
  const title = reason === 'auth' ? t('{name} cannot sign in', { name })
    : reason === 'budget' ? t('{name} reached its spending cap', { name })
    : reason === 'rate_limit' ? t('{name} hit a rate limit', { name })
    : reason === 'crash' ? t('{name} crashed on its last run', { name })
    : t('{name} is paused', { name });
  return { title, body: nyText(p?.detail), capped: reason === 'budget' };
}

/** What the top bar says about the inbox: work blocked on the owner, else finished work, else notices. */
export function summarizeNeedsYou(data) {
  const { blocked = 0, review = 0, asked = 0, notices = 0 } = data?.counts || {};
  if (blocked) return { blocked: true, label: t('Needs you · {n}', { n: blocked }) };
  if (review) return { blocked: false, label: t('{n} to review', { n: review }) };
  if (asked) return { blocked: false, label: tn(asked, '{n} question', '{n} questions') };
  if (notices) return { blocked: false, label: plural(notices, 'notice') };
  return null;
}

/** A teammate's inbox. Approvals, relays and worktrees belong to the room owner, so it holds only messages for them. */
export function mentionsOnlyInbox({ unread_mentions = [], pending_acks = [] }, workspaceOf) {
  const row = ({ seq, channel, sender, subject, body, created_at }) => ({
    seq, channel, workspace_id: workspaceOf(channel), sender, created_at,
    preview: previewText(subject || body, 160),
  });
  const mentions = unread_mentions.filter((m) => !pending_acks.some((ack) => ack.seq === m.seq));
  return {
    counts: { blocked: mentions.length + pending_acks.length, review: 0, notices: 0 },
    unread_mentions: mentions.map(row), pending_acks: pending_acks.map(row), pending_relays: [], computer_approvals: [],
  };
}

export function renderNeedsYouDrawer(data = {}, { nowMs = Date.now(), channelLabel = (name) => name, drafts = null, windowDrafts = null, busyIds = null } = {}) {
  const listOf = (k) => (Array.isArray(data?.[k]) ? data[k] : []);
  const metaOf = (channel, at) => nyMeta(channel && channelLabel(channel), at);
  const act = (cls, attrs, label, busyKey = '') => btn(`${cls} btn-xs`, `${attrs}${busyKey && isBusyId(busyIds, busyKey) ? ' disabled' : ''}`, label);
  const messageItem = (m, title, label) => nyItem('ny-message-item', `data-ny-seq="${Number(m.seq)}"`, {
    title,
    meta: metaOf(m.channel, m.created_at),
    body: nyText(previewText(m.preview)),
    actions: act('btn-secondary', `data-ny-open-message="${Number(m.seq)}" data-channel="${escHtml(String(m.channel || ''))}" data-workspace="${escHtml(String(m.workspace_id || ''))}"`, label),
  });

  const computer = listOf('computer_approvals').map((ca) => {
    const eid = escHtml(String(ca.id));
    const at = ca.params_redacted;
    const who = `@${ca.agent}`;
    const said = String(ca.summary || '');
    // The hub's own summary is already a sentence that opens with the agent's name.
    const name = nyHandle(ca.agent);
    const title = said.startsWith(`${who} `) ? `${name} ${escHtml(said.slice(who.length + 1))}`
      : `${t('{name} wants to {action}', { name, action: escHtml(ca.action) })}${at?.x != null && at?.y != null ? ` (${escHtml(at.x)}, ${escHtml(at.y)})` : ''}`;
    return nyItem('ny-computer-item', `data-ny-computer-id="${eid}"`, {
      title,
      meta: approvalDeadline(ca.expires_at, nowMs),
      body: `${said.startsWith(`${who} `) ? '' : nyText(said)}${btn('btn-ghost-xs', `data-computer-killswitch="1" title="${t('Denies every pending desktop action')}"`, t('Turn Off Computer Use'), 'computer:killswitch')}`,
      actions: ca.done ? nyDone(ca.done) : act('btn-danger', `data-computer-deny="${eid}"`, t('Deny'), `computer:${ca.id}`) + act('btn-primary', `data-computer-approve="${eid}"`, t('Allow once'), `computer:${ca.id}`),
    });
  });

  const relays = listOf('pending_relays').map((r) => renderRelayCardItem(r, { channelLabel, drafts, busyIds, contextPrefix: 'ny_relay' }));

  const tools = listOf('pending_approvals').map((ap) => {
    const eid = escHtml(String(ap.id));
    const meta = [metaOf(ap.channel), approvalDeadline(ap.expires_at, nowMs)].filter(Boolean).join(' · ');
    const isPlan = ap.tool_name === 'ExitPlanMode';
    const name = nyHandle(ap.agent_id);
    // A question needs an answer and a plan has to be read first. Only the card in the room offers both.
    if (isPlan || asksYou(ap)) {
      return nyItem('ny-approval-item', `data-ny-approval-id="${eid}"`, {
        title: isPlan ? t('{name} has a plan for you to approve', { name }) : asksTitle(ap, name),
        meta,
        body: isPlan ? '' : nyText(ap.summary),
        actions: act('btn-secondary', `data-ny-open-approval="${eid}"`, isPlan ? t('Open Plan') : t('Open Question')),
      });
    }
    const { cut, input } = approvalWants(ap), open = Boolean(windowDrafts?.get(`${ap.id}:open`));
    return nyItem(`ny-approval-item${ap.protected ? ' is-protected' : ''}${open ? ' is-tall' : ''}`, `data-ny-approval-id="${eid}"`, {
      title: `${ap.protected ? iconSvg('shield') : ''}${approvalTitle(ap, name)}`,
      meta,
      body: wantsHtml(input, open) + (ap.reason === input.description ? '' : nyText(ap.reason)),
      actions: ap.done ? nyDone(ap.done) : cut ? act('btn-secondary', `data-ny-open-approval="${eid}"`, t('Open Message')) : act('btn-danger', `data-ny-deny-tool="${eid}" data-decision="deny"`, t('Deny'), `approval:${ap.id}`) + act('btn-primary', `data-ny-approve-tool="${eid}" data-decision="allow"`, t('Allow once'), `approval:${ap.id}`),
    });
  });

  const proposals = listOf('pending_proposals').map((p) => messageItem(p, t('Proposal from {name}', { name: nyHandle(p.sender) }), t('Open Proposal')));
  const acks = listOf('pending_acks').map((m) => messageItem(m, t('{name} is waiting for your ack', { name: nyHandle(m.sender) }), t('Open Message')));
  const mentions = listOf('unread_mentions').map((m) => messageItem(m, t('{name} mentioned you', { name: nyHandle(m.sender) }), t('Open Message')));

  const answers = listOf('outside_answers').map((m) => messageItem(m, t('{name}’s answer for {service} is ready', { name: nyHandle(m.sender), service: { slack: 'Slack', discord: 'Discord', github: 'GitHub' }[m.service] || escHtml(String(m.service)) }), t('Open Answer')));

  const windowRows = (said) => listOf('open_sessions').filter((s) => (s.kind === 'said') === said).map((s) => openSessionItem(s, { drafts: windowDrafts, busyIds }));

  const paused = listOf('paused_agents').map((p) => {
    const id = String(p.agent);
    const eid = escHtml(id);
    const why = describePause(p);
    // Only what this agent itself keeps others from editing right now. The list also has the sender's claims.
    const filesOf = (l) => [...new Set([...firstArray(l.paths), l.file_path].filter(Boolean))];
    const held = firstArray(p.active_leases).filter((l) => (!l.owner || l.owner === id) && l.mode !== 'shared'
      && !l.expired && formatLeaseExpiry(l.expires_at, nowMs).tone !== 'expired' && filesOf(l).length);
    const files = [...new Set(held.flatMap(filesOf))];
    const first = files.slice(0, 3).map((f) => `<code>${escHtml(String(f))}</code>`).join(', ');
    const names = files.length > 3 ? t('{names} and {n} more', { names: first, n: files.length - 3 }) : first;
    const resume = why.capped
      ? act('btn-secondary', `data-config-agent="${eid}"`, t('Change Cap'))
      : act('btn-secondary', `data-resume-hop="${eid}" data-resume-channel="${escHtml(String(p.channel || ''))}" data-resume-seq="${p.seq == null ? '' : Number(p.seq)}" data-resume-reason="${escHtml(String(p.reason || ''))}"`, ['rate_limit', 'crash'].includes(p.reason) ? t('Retry') : t('Resume'), `resume:${id}`);
    return nyItem('ny-paused-item', `data-ny-paused-agent="${eid}"`, {
      title: why.title,
      meta: metaOf(p.channel, p.paused_at),
      body: `${why.body}${held.length ? `<div class="ny-item-desc">${tn(files.length, 'Other agents cannot edit {files} until it is released.', 'Other agents cannot edit {files} until they are released.', { files: names })}</div>` : ''}`,
      actions: (held.length ? act('btn-secondary', `data-release-agent-leases="${eid}" data-lease-keys="${escHtml(held.map((l) => l.scope_key).filter(Boolean).join(','))}"`, t('Release Leases'), `release-leases:${id}`) : '') + resume,
    });
  });

  const blind = listOf('ready_blind_rounds').map((br) => {
    const er = escHtml(String(br.id));
    const names = new Intl.ListFormat(language).format(firstArray(br.targets).map((id) => `@${id}`));
    return nyItem('ny-blind-item', `data-ny-blind-id="${er}"`, {
      title: t('Blind answers from {names} are in', { names: escHtml(names) }),
      meta: metaOf(br.channel, br.created_at),
      actions: act('btn-secondary', `data-reveal-blind="${er}"`, t('Reveal answers'), `blind:${br.id}`),
    });
  });

  const worktrees = listOf('unmerged_worktrees').filter((wt) => !wt.in_progress).map((wt) => {
    const eid = escHtml(String(wt.id));
    return nyItem('ny-worktree-item', `data-ny-wt-id="${eid}"`, {
      title: `<code>${escHtml(String(wt.branch || wt.id))}</code>`,
      meta: [wt.ahead > 0 && t('{n} ahead', { n: `+${Number(wt.ahead)}` }), wt.dirty_count > 0 && t('{n} uncommitted', { n: Number(wt.dirty_count) })].filter(Boolean).join(' · '),
      actions: act('btn-secondary', `data-open-wt-diff="${eid}"`, t('Review Diff'), 'worktree-refresh'),
    });
  });

  const leases = listOf('expiring_leases').filter((c) => !c.expired).map((c) => {
    const claimId = String(c.id ?? '');
    const key = String(c.scope_key || '');
    return nyItem('ny-lease-item', `data-ny-claim-id="${escHtml(claimId)}"`, {
      title: t('{name}’s claim on {target} runs out soon', { name: nyHandle(c.owner), target: `<code>${escHtml(String(c.target || key))}</code>` }),
      meta: escHtml(formatLeaseExpiry(c.expires_at, nowMs).text),
      actions: act('btn-secondary', `data-ny-release-claim="${escHtml(key)}"`, t('Release'), `claim:${claimId}`) + act('btn-secondary', `data-renew-claim="${escHtml(claimId)}"`, t('Renew +60m'), `claim:${claimId}`),
    });
  });

  const blockedScopes = listOf('blocked_claims').map((c) => {
    const key = escHtml(String(c.scope_key || ''));
    return nyItem('ny-blocked-scope-item', `data-ny-scope-key="${key}"`, {
      title: t('{name} is blocked on {target}', { name: nyHandle(c.owner), target: escHtml(String(c.target || c.scope_key)) }),
      meta: metaOf('', c.updated_at),
      body: nyText(c.notes),
      actions: act('btn-secondary', `data-ny-release-claim="${key}"`, t('Release')),
    });
  });

  // A paused agent already has its own row.
  const pausedKinds = new Set(listOf('paused_agents').map((p) => `${p.agent}:${p.reason}_paused`));
  const usage = listOf('usage_alerts').filter((al) => !pausedKinds.has(`${al.agent_id}:${al.kind}`)).map((al) => {
    const id = String(al.agent_id || '');
    const said = String(al.message || '');
    return nyItem('ny-usage-item', `data-ny-usage-agent="${escHtml(id)}"`, {
      title: said.startsWith(`@${id} `) ? `${nyHandle(id)} ${escHtml(said.slice(id.length + 2))}` : `${nyHandle(id)}: ${escHtml(said)}`,
      actions: al.kind === 'circuit_open'
        ? act('btn-secondary', `data-resume-hop="${escHtml(id)}"`, t('Wake'), `resume:${id}`)
        : act('btn-secondary', 'data-open-usage="1"', t('View Usage')),
    });
  });

  const markRead = mentions.length > 1 ? btn('btn-ghost-xs', 'data-ny-mark-read="1"', t('Mark mentions as read')) : '';
  const groups = nyGroup(t('Waiting for you'), [...computer, ...relays, ...tools, ...windowRows(false), ...proposals, ...answers, ...acks, ...mentions, ...paused], markRead)
    + nyGroup(t('Ready to review'), [...blind, ...worktrees])
    + nyGroup(t('Asked in your other windows'), windowRows(true))
    + nyGroup(t('Notices'), [...usage, ...blockedScopes, ...leases]);
  const inUse = listOf('unmerged_worktrees').filter((wt) => wt.in_progress).map((wt) => `<code>${escHtml(String(wt.branch || wt.id))}</code>`);
  return (groups || emptyBox(t('All clear'), t('No agent is waiting on you, and there is no finished work to review.'), {
    cls: 'ny-all-clear',
  })) + (inUse.length ? `<p class="ny-in-use">${t('Still being worked on: {names}', { names: inUse.join(', ') })}</p>` : '');
}

export const SOUL_PROFILE_LIMIT = 4000;

export function formatSoulCharBudget(len, maxChars = SOUL_PROFILE_LIMIT) {
  const n = Math.max(0, Number(len) || 0);
  const limit = Math.max(1, Number(maxChars) || SOUL_PROFILE_LIMIT);
  const locale = language === 'en' ? 'en-US' : language;
  return t('{n} / {limit} chars', { n: n.toLocaleString(locale), limit: limit.toLocaleString(locale) });
}

export function renderSoulProfileEditor({ content = '', updatedAt = '', diskPath = '', syncDisk = true, saving = false, maxChars = SOUL_PROFILE_LIMIT } = {}) {
  const limit = Math.max(1, Number(maxChars) || SOUL_PROFILE_LIMIT);
  const text = String(content || '');
  const pct = Math.min(100, Math.round((text.length / limit) * 100));
  const meterCls = text.length > limit ? 'is-exceeded' : pct >= 85 ? 'is-warn' : '';
  const placeholder = t('e.g. Always cite file:line before proposing edits. Keep replies concise. Never commit secrets or skip unit tests.');

  return `<form class="memory-profile-form memory-soul-form" data-memory-profile-form="soul" data-profile-limit="${limit}">
    <div class="memory-profile-head">
      <div>
        <h3 class="memory-profile-title">${escHtml(t('Room Persona & Rules (SOUL.md)'))}</h3>
        <p class="modal-desc tight">${t('Voice and house rules for every agent, in all rooms and sessions.')}</p>
      </div>
      <div class="memory-profile-budget">
        <span class="mono-meta soul-char-count${meterCls ? ` ${meterCls}` : ''}" data-profile-count="soul">${escHtml(formatSoulCharBudget(text.length, limit))}</span>
        <progress class="usage-meter ${meterCls}" data-profile-meter="soul" value="${pct}" max="100" aria-label="${t('SOUL.md character budget')}"></progress>
      </div>
    </div>
    <textarea class="field-textarea mono-input memory-profile-ta" name="content" rows="10" maxlength="${limit}" placeholder="${escHtml(placeholder)}" aria-label="${t('Room Persona and Rules (SOUL.md)')}">${escHtml(text)}</textarea>
    <div class="memory-profile-foot">
      <label class="check-row"><input type="checkbox" name="syncDisk" ${syncDisk ? 'checked' : ''} /><span>${t('Sync to disk ({file})', { file: `<code>${escHtml(diskPath || 'SOUL.md')}</code>` })}</span></label>
      <span class="flex-1"></span>
      ${updatedAt ? `<span class="mono-meta">${t('Saved {time}', { time: escHtml(formatRelativeTime(updatedAt)) })}</span>` : ''}
      <button type="submit" class="btn-primary btn-xs"${saving ? ' disabled' : ''}>${saving ? t('Saving…') : t('Save SOUL.md')}</button>
    </div>
  </form>`;
}

/* Browser Preview, Click-to-Inspect Design Mode & Screenshot Annotator */

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const CONSOLE_ERROR_LEVELS = new Set(['error', 'exception', 'pageerror', 'uncaught', 'assert']);
const BROWSER_STYLE_KEYS = [['fontSize', 'font-size'], ['color', 'color'], ['backgroundColor', 'background-color'], ['padding', 'padding'], ['display', 'display']];

function renderBrowserTargetPicker(targetAgent = '', opts = {}) {
  const cleanTarget = String(targetAgent || '').trim().replace(/^@/, '');
  const defaultHuman = String(opts?.defaultHuman || 'human').toLowerCase();
  const fromOpts = Array.isArray(opts?.agents)
    ? opts.agents.map((a) => String((typeof a === 'string' ? a : a?.id) || '').trim().replace(/^@/, '')).filter((id) => id && id !== 'system' && id.toLowerCase() !== defaultHuman)
    : [];
  const agents = [...new Set(fromOpts.length ? fromOpts : ['claude', 'codex'])].slice(0, 6);
  const pills = [
    `<button type="button" class="browser-target-chip${!cleanTarget ? ' active' : ''}" data-browser-target="" aria-pressed="${!cleanTarget ? 'true' : 'false'}">${t('Room')}</button>`,
    ...agents.map((id) => {
      const active = cleanTarget.toLowerCase() === id.toLowerCase();
      return `<button type="button" class="browser-target-chip${active ? ' active' : ''}" data-browser-target="${escHtml(id)}" aria-pressed="${active ? 'true' : 'false'}">@${escHtml(id)}</button>`;
    }),
  ].join('');
  return `<div class="browser-target-row" role="group" aria-label="${t('Target recipient for browser feedback')}"><span class="browser-target-label">${t('Send to')}</span><div class="browser-target-chips">${pills}</div></div>`;
}

const isConsoleErrorEntry = (entry) => CONSOLE_ERROR_LEVELS.has(String(entry?.level || entry?.type || '').trim().toLowerCase());

export function renderBrowserConsolePane(browserState = {}, opts = {}) {
  const entries = firstArray(browserState?.consoleEntries, browserState?.entries, browserState?.console?.entries);
  const networkErrors = firstArray(browserState?.networkErrors, browserState?.network_errors, browserState?.console?.network_errors);
  const jsErrs = entries.filter(isConsoleErrorEntry).length;
  const netErrs = networkErrors.length;
  const hasAny = entries.length > 0 || netErrs > 0;
  const sending = Boolean(browserState?.sending || opts?.sending);
  if (!hasAny) return `<div class="browser-console-pane"><p class="browser-hint-text">${t('No logs or errors yet.')}</p></div>`;
  const headerHtml = `<div class="browser-console-head">
    ${renderBrowserTargetPicker(String(browserState?.targetAgent || '').trim(), opts)}
    <button type="button" class="btn-primary btn-xs browser-send-btn" data-browser-send="console"${sending ? ' disabled' : ''}>${iconSvg('send')}<span>${sending ? t('Sending…') : jsErrs + netErrs ? t('Send Errors') : t('Send Logs')}</span></button>
  </div>`;

  const netSection = netErrs
    ? `<section class="browser-console-section" aria-label="${t('Network errors')}">
        <h4 class="browser-sub-heading">${t('Failed requests ({n})', { n: netErrs })}</h4>
        <ul class="browser-console-list">${networkErrors.slice(-40).map((ne) => {
          const detail = String(ne?.statusText || ne?.error || ne?.errorText || '').trim();
          const code = ne?.status != null && ne.status !== '' ? String(ne.status) : 'ERR';
          return `<li class="browser-console-row is-error">
            <span class="browser-console-level is-error">${escHtml(code)}</span>
            <span class="browser-console-method mono-meta">${escHtml(String(ne?.method || 'GET').toUpperCase())}</span>
            <code class="browser-console-text">${escHtml(String(ne?.url || t('(unknown URL)')))}${detail ? ` — ${escHtml(detail)}` : ''}</code>
          </li>`;
        }).join('')}</ul>
      </section>`
    : '';
  const logSection = entries.length
    ? `<section class="browser-console-section" aria-label="${t('Console messages')}">
        <h4 class="browser-sub-heading">${t('Console ({n})', { n: entries.length })}</h4>
        <ul class="browser-console-list">${entries.slice(-60).map((e) => {
          const lvl = String(e?.level || e?.type || 'log').trim().toLowerCase();
          const tone = isConsoleErrorEntry(e) ? 'is-error' : lvl === 'warn' || lvl === 'warning' ? 'is-warn' : 'is-info';
          const src = String(e?.url || e?.source || '').trim();
          const meta = [src ? `${src}${e?.line != null ? `:${Number(e.line)}` : ''}` : '', e?.timestamp || e?.ts ? formatTime(e.timestamp || e.ts) : ''].filter(Boolean).join(' · ');
          return `<li class="browser-console-row ${tone}">
            <span class="browser-console-level ${tone}">${escHtml(lvl)}</span>
            <div class="browser-console-body">
              <code class="browser-console-text">${escHtml(String(e?.text ?? e?.message ?? '').trim() || t('(empty message)'))}</code>
              ${meta ? `<span class="browser-console-meta mono-meta">${escHtml(meta)}</span>` : ''}
            </div>
          </li>`;
        }).join('')}</ul>
      </section>`
    : '';
  return `<div class="browser-console-pane">${headerHtml}${netSection}${logSection}</div>`;
}

const browserSendFooter = ({ note, targetAgent, opts, placeholder, sendKey, btnLabel, disabled }) => `<div class="browser-send-footer">
  <input type="text" class="field-input compact browser-note-input" data-browser-note-input="1" value="${escHtml(note)}" placeholder="${placeholder}" maxlength="500" aria-label="${t('Note')}" />
  ${renderBrowserTargetPicker(targetAgent, opts)}
  <div class="browser-send-actions"><button type="button" class="btn-primary btn-xs browser-send-btn" data-browser-send="${sendKey}"${disabled ? ' disabled' : ''}>${iconSvg('send')}<span>${btnLabel}</span></button></div>
</div>`;

export function renderBrowserInspectorPane(browserState = {}, opts = {}) {
  // Without a page there is nothing to work on, and the stage above says why.
  if (!browserState?.screenshotDataUrl && !browserState?.live) return '';
  const errorBanner = browserState?.error ? `<div class="browser-inline-error" role="alert">${escHtml(String(browserState.error))}</div>` : '';
  const mode = String(browserState?.mode || 'inspect').toLowerCase();
  if (mode === 'console') return errorBanner + renderBrowserConsolePane(browserState, opts);

  const sending = Boolean(browserState?.sending || opts?.sending);
  const loading = Boolean(browserState?.loading);
  const note = String(browserState?.note || '');
  const targetAgent = String(browserState?.targetAgent || '').trim();

  if (mode === 'annotate') {
    const tool = browserState?.annotateTool === 'box' ? 'box' : 'pin';
    const annotations = Array.isArray(browserState?.annotations) ? browserState.annotations : [];
    const listHtml = annotations.length
      ? `<ol class="browser-ann-list" aria-label="${t('Numbered screenshot annotations')}">${annotations.map((a, idx) => {
          const num = Number(a?.num || idx + 1);
          return `<li class="browser-ann-item" data-annotation-idx="${idx}">
            <span class="browser-ann-num" aria-hidden="true">#${num}</span>
            <div class="browser-ann-main">
              <input type="text" class="field-input compact browser-ann-note-input" data-annotation-note-idx="${idx}"
                value="${escHtml(String(a?.note || ''))}" placeholder="${t('What should change here?')}" maxlength="300" aria-label="${t('Note for annotation #{n}', { n: num })}" />
            </div>
            ${btn('ghost-icon-btn browser-ann-remove-btn', `data-annotation-remove-idx="${idx}" title="${t('Remove annotation #{n}', { n: num })}" aria-label="${t('Remove annotation #{n}', { n: num })}"`, iconSvg('close'))}
          </li>`;
        }).join('')}</ol>`
      : `<p class="browser-hint-text">${t('Click the page to drop a numbered pin, or choose Draw Box and drag over an area.')}</p>`;
    return `<div class="browser-annotate-pane">
      ${errorBanner}
      <div class="browser-annotate-toolbar">
        <div class="segmented-toggle" role="group" aria-label="${t('Annotation drawing tool')}">
          <button type="button" class="segmented-btn${tool === 'pin' ? ' active' : ''}" data-annotate-tool="pin" aria-pressed="${tool === 'pin' ? 'true' : 'false'}">${t('Drop Pin')}</button>
          <button type="button" class="segmented-btn${tool === 'box' ? ' active' : ''}" data-annotate-tool="box" aria-pressed="${tool === 'box' ? 'true' : 'false'}">${t('Draw Box')}</button>
        </div>
        <div class="browser-annotate-btns">
          <button type="button" class="btn-secondary btn-xs" data-annotate-undo="1"${annotations.length ? '' : ' disabled'}>${t('Undo')}</button>
          <button type="button" class="btn-ghost-danger btn-xs" data-annotate-clear="1"${annotations.length ? '' : ' disabled'}>${t('Clear')}</button>
        </div>
      </div>
      ${listHtml}
      ${browserSendFooter({
        note, targetAgent, opts,
        placeholder: t('Anything else? (optional)'),
        sendKey: 'annotated',
        btnLabel: sending ? t('Sending…') : t('Send Screenshot'),
        disabled: sending,
      })}
    </div>`;
  }

  // In the live page you just click and type.
  if (mode === 'interact' && browserState.live) return errorBanner;

  if (mode === 'interact') {
    const sel = String(browserState?.typeSelector || browserState?.inspectedElement?.selector || '');
    return `<div class="browser-interact-pane">
      ${errorBanner}
      <p class="browser-hint-text">${t('Clicks go to the live page. To fill in a field, give its selector and the text.')}</p>
      <form class="browser-type-form" data-browser-type-form="1" autocomplete="off">
        <div class="browser-type-fields">
          <label class="field-label"><span>${t('CSS Selector')}</span><input type="text" name="selector" class="field-input compact mono-input" value="${escHtml(sel)}" placeholder="${t('e.g. {examples}', { examples: 'input[name=&quot;q&quot;], #search' })}" required /></label>
          <label class="field-label"><span>${t('Text to type')}</span><input type="text" name="text" class="field-input compact" value="${escHtml(String(browserState?.typeText || ''))}" placeholder="${t('Text to enter into the element…')}" /></label>
        </div>
        <div class="browser-type-actions">
          <label class="browser-check-inline"><input type="checkbox" name="clear"${browserState?.typeClear !== false ? ' checked' : ''} /><span>${t('Clear first')}</span></label>
          <label class="browser-check-inline"><input type="checkbox" name="submit"${browserState?.typeSubmit !== false ? ' checked' : ''} /><span>${t('Submit (Enter)')}</span></label>
          <button type="submit" class="btn-primary btn-xs"${loading ? ' disabled' : ''}>${t('Type into Page')}</button>
        </div>
      </form>
    </div>`;
  }

  const el = browserState?.inspectedElement;
  if (!el || el.found === false) {
    return `<div class="browser-inspect-pane browser-inspect-empty">
      ${errorBanner}
      <p class="browser-hint-text">${el ? t('Nothing found there. Click another spot.') : t('Click an element in the page to see its selector and styles, and to send it to an agent.')}</p>
    </div>`;
  }
  const tag = String(el.tag || '').toLowerCase();
  const selector = String(el.selector || tag || t('(unknown)'));
  const role = String(el.role || '').trim();
  const rect = el.rect && typeof el.rect === 'object' ? el.rect : null;
  const dimText = rect && Number.isFinite(Number(rect.width)) && Number.isFinite(Number(rect.height)) ? `${Math.round(Number(rect.width))}×${Math.round(Number(rect.height))}` : '';
  const styles = el.styles && typeof el.styles === 'object' ? el.styles : {};
  const stylePills = BROWSER_STYLE_KEYS.map(([camel, kebab]) => {
    const str = String(styles[camel] ?? styles[kebab] ?? '').trim();
    return str ? `<span class="browser-style-pill"><span class="browser-style-key">${escHtml(camel)}</span><code>${escHtml(str)}</code></span>` : '';
  }).filter(Boolean).join('');
  const rawHtml = String(el.outerHtml || el.outerHTML || '').trim();
  const clippedHtml = rawHtml.length > 480 ? `${rawHtml.slice(0, 480)}…` : rawHtml;
  const cropUrl = typeof browserState?.cropDataUrl === 'string' && SAFE_IMAGE_DATA_URL_RE.test(browserState.cropDataUrl.trim()) ? browserState.cropDataUrl.trim() : '';

  return `<div class="browser-inspect-pane">
    ${errorBanner}
    <div class="browser-inspect-head">
      <div class="browser-inspect-ident">
        ${tag ? `<span class="tag-pill browser-tag-pill">&lt;${escHtml(tag)}&gt;</span>` : ''}
        <code class="browser-selector-pill" title="${escHtml(selector)}">${escHtml(selector)}</code>
        ${role ? pill(`role=${role}`) : ''}${dimText ? pill(dimText, 'mono-meta browser-dim-pill') : ''}
      </div>
      <button type="button" class="btn-secondary btn-xs" data-browser-copy-selector="${escHtml(selector)}" title="${t('Copy CSS selector')}">${iconSvg('copy')}<span>${t('Copy')}</span></button>
    </div>
    ${browserSendFooter({
      note, targetAgent, opts,
      placeholder: t('What should change? (optional)'),
      sendKey: 'element',
      btnLabel: sending ? t('Sending…') : t('Send Element'),
      disabled: sending,
    })}
    ${stylePills ? `<div class="browser-style-pills" aria-label="${t('Computed styles')}">${stylePills}</div>` : ''}
    ${cropUrl || clippedHtml ? `<div class="browser-inspect-preview-row">
      ${cropUrl ? `<img class="browser-crop-thumb" src="${escHtml(cropUrl)}" alt="${t('Cropped element preview')}" />` : ''}
      ${clippedHtml ? `<pre class="browser-html-preview"><code>${escHtml(clippedHtml)}</code></pre>` : ''}
    </div>` : ''}
  </div>`;
}

/* First-Run Wizard & Live Usage / Window Reset Tracker */

export function renderStarterParticipants(participants) {
  if (!participants.length) return '';
  return `<fieldset class="starter-recipients">
    <legend>${t('Who should reply?')}</legend>
    <div class="starter-choices">${participants.map(({ id, role, inboxOnly }) =>
      `<label class="starter-agent"><input type="checkbox" name="starterRecipient" value="${escHtml(id)}" />` +
      `<span><strong>@${escHtml(id)}</strong>${role ? ` ${escHtml(role)}` : ''}${inboxOnly ? ` · ${t('reads later')}` : ''}</span></label>`,
    ).join('')}</div>
    <p class="onboarding-step-sub" id="starterRecipientHint" role="status">${t('Select one AI to check your connection, or two to compare their answers.')}</p>
  </fieldset>`;
}

// Per state: where the app stands in the list, the dot, and what is true.
const APP_STATES = {
  sign_in: [0, 'is-warn', t('Needs sign-in')],
  ready: [0, 'is-ok', t('Ready')],
  connected: [0, 'is-ok', t('Connected')],
  checking: [0, '', t('Checking sign-in…')],
  unchecked: [1, '', t('Sign-in not checked')],
  restart: [2, '', t('Open or restart it to connect')],
  connect: [2, '', t('Not connected')],
  away: [3, '', ''],
  manual: [3, '', t('Connect it by hand')],
  absent: [4, '', ''],
};
// The same words as in AI_SETUP on the server, here so that they are translated.
const NEEDED = {
  claude: t('With a paid Claude plan'), codex: t('With a ChatGPT plan'), opencode: t('Free, no account needed. Its free model may learn from what you write.'),
  antigravity: t('Gemini, with a Google account'), grok: t('With the account you use for Grok'), kimi: t('With a Kimi account'),
  'copilot-cli': t('With a Copilot plan'), qwen: t('Its sign-in needs a terminal'),
};
const APPS_SHOWN = 6;
const AIS_SHOWN = 4;
const canAnswer = (status) => Boolean(status.handle) && ['ready', 'unchecked'].includes(status.state);
const copyBtn = (text) => btn('btn-secondary btn-xs', `data-copy-text="${escHtml(text)}"`, t('Copy'));
const outLink = (cls, href, text) => `<a class="${cls}" href="${escHtml(href)}" target="_blank" rel="noopener noreferrer">${escHtml(text)}</a>`;

/**
 * One app or AI: what is true of it, what is running, and the one thing to do next. `ai` is its row of the setup table,
 * known only to whoever sits at this computer. `main`: this is the next step for the whole screen. `manage`: the Connect
 * Apps window, where a row also connects its app and opens its settings. `account`: the row is a second account of an AI.
 */
function renderAppStatus({ id, label, status, account = null }, ai = null, { main = false, manage = null } = {}) {
  let [, cls, text] = APP_STATES[status.state];
  if (status.state === 'away') text = t('Last here {time}', { time: formatRelativeTime(status.seen_at) });
  const { step, state: ran, line, page, code, opened, error } = ai?.job || {};
  const act = (attr, name, primary = main) => btn(`${primary ? 'btn-primary' : 'btn-secondary'} btn-xs`, `data-ai-${attr}="${escHtml(attr === 'hello' ? status.handle : id)}"`, escHtml(name));
  const command = status.command || ai?.command || '';
  const shown = { command: `<code>${escHtml(command)}</code>` };
  const inTerminal = command ? `<span>${ai?.signIn ? t('Or run {command} in a terminal', shown) : t('Run {command} in a terminal', shown)}${copyBtn(command)}</span>` : '';
  const actions = [];
  const below = [];
  if (ran === 'stopping') [cls, text] = ['is-busy', t('Stopping…')];
  else if (ran === 'running') {
    const yours = step === 'sign_in' && opened;
    [cls, text] = yours ? ['is-warn', t('Waiting for you')] : ['is-busy', step === 'install' ? t('Installing…') : t('Opening the sign-in page…')];
    actions.push(act('cancel', t('Cancel'), false));
    if (line) below.push(`<span class="ai-line">${escHtml(line)}</span>`);
    if (yours) below.push(`<span>${account ? t('Sign in with your {name} account on the page in your browser.', { name: escHtml(account.name) }) : t('Finish signing in on the page in your browser.')}</span>`);
    if (code) below.push(`<span>${t('Your code is {code}', { code: `<code>${escHtml(code)}</code>` })}${copyBtn(code)}</span>`);
    if (page) below.push(outLink('ai-page', page, t('Open the page again')));
    else if (yours) actions.unshift(act('again', t('Open the page again'), false)); // Only the program itself can open it, so the sign-in starts anew.
  } else if (account && status.state === 'absent') {
    text = t('Not in the room');
    actions.push(btn('btn-secondary btn-xs', `data-account-enter="${escHtml(id)}"`, t('Add to room')));
  } else if (status.state === 'absent') {
    const { needs } = ai.install;
    if (ran === 'failed') { [cls, text] = ['is-bad', t('Not installed')]; below.push(`<span>${escHtml(error)}</span>`); }
    else below.push(`<span>${escHtml(NEEDED[id] || ai.account)}</span>`);
    if (needs) { text = t('Needs {name} first', { name: needs }); actions.push(outLink('btn-secondary btn-xs', 'https://nodejs.org/en/download', t('Get {name}', { name: needs }))); }
    else actions.push(act('install', ran === 'failed' ? t('Try again') : t('Install')));
    below.push(`<details class="ai-runs" data-fold="runs-${escHtml(id)}"><summary>${t('What this runs')}</summary><code>${escHtml(ai.install.command)}</code>${outLink('', ai.install.source, t('From {site}', { site: new URL(ai.install.source).hostname }))}</details>`);
  } else if (ran === 'failed' && step === 'sign_in' && !['ready', 'connected'].includes(status.state)) {
    [cls, text] = ['is-bad', t('Not signed in')];
    actions.push(act('sign-in', t('Try again')));
    below.push(`<span>${escHtml(error)}</span>`, inTerminal);
  } else if (status.state === 'sign_in' || (status.state === 'unchecked' && ran === 'done' && step === 'install')) {
    [, cls, text] = APP_STATES.sign_in;
    if (ai?.signIn) actions.push(act('sign-in', t('Sign in')));
    else if (inTerminal) below.push(inTerminal);
  } else {
    if (status.state === 'unchecked' && ai?.signIn) actions.push(act('sign-in', t('Sign in'), false));
    if (canAnswer(status) && (main || ran === 'done')) actions.push(account ? btn('btn-secondary btn-xs', `data-ai-hello="${escHtml(status.handle)}" aria-label="${escHtml(t('Say hello to {name}', { name: label }))}"`, t('Say hello')) : act('hello', t('Say hello to {name}', { name: ai?.call || label || id })));
    const byHand = manage && (status.state === 'manual' || (status.state === 'connect' && !manage.local));
    if (byHand) { text = ''; actions.push(btn('btn-secondary btn-xs', `data-client="${escHtml(id)}"`, t('Set up'))); }
    else if (manage && status.state === 'connect') {
      if (manage.busy === id || manage.busy === 'all') [cls, text] = ['is-busy', t('Connecting…')];
      else { text = ''; actions.push(btn('btn-secondary btn-xs', `data-app-connect="${escHtml(id)}"`, t('Connect'))); }
    }
  }
  if (manage && (account || status.state !== 'absent')) {
    actions.push(btn('ghost-icon-btn app-status-more-btn', `data-${account ? 'account-open' : 'client'}="${escHtml(id)}" aria-expanded="${manage.open === id}" aria-label="${t('Settings of {name}', { name: escHtml(label || id) })}"`, iconSvg('more')));
  }
  const handle = status.handle ? ` <span class="mono-meta">@${escHtml(status.handle)}</span>` : '';
  const said = text ? `<span class="app-status-text"><span class="app-status-dot" aria-hidden="true"></span>${escHtml(text)}</span>` : '';
  return `<li class="app-status ${cls}${account ? ' is-account' : ''}" data-ai-row="${escHtml(id)}">${account ? '<span class="account-branch" aria-hidden="true"></span>' : appLogo(id, label)}` +
    `<span class="app-status-name">${escHtml(label || id)}${handle}</span>` +
    `<span class="app-status-end">${said}${actions.join('')}</span>` +
    `${below.length ? `<span class="app-status-fix">${below.join('')}</span>` : ''}</li>`;
}

/** The AIs and apps of the first screen, and the row that holds the next step. */
function appRows(st, pickAi, manage = null) {
  const setup = Array.isArray(st.aiSetup) ? st.aiSetup : [];
  const ais = setup.filter((ai) => !ai.of && (ai.found || ai.install));
  const accounts = Array.isArray(st.accounts) ? st.accounts : [];
  const accountRows = (of) => accounts.filter((a) => a.of === of).map((a) => renderAppStatus({ ...a, account: a }, setup.find((ai) => ai.id === a.id), { manage })).join('');
  const aiOf = new Map(ais.map((ai) => [ai.id, ai]));
  const rank = (c) => APP_STATES[c.status.state][0];
  const apps = (Array.isArray(st.detectedClients) ? st.detectedClients : [])
    .filter((c) => c && c.installed !== false && APP_STATES[c.status?.state])
    // Files of an AI that is no longer here are not the AI. Its desktop app is.
    .filter((c) => aiOf.get(c.id)?.found !== false || ['connected', 'away'].includes(c.status.state) || c.detectedBy?.includes('desktop-app'));
  for (const ai of ais) if (ai.found && !apps.some((c) => c.id === ai.id)) apps.push({ id: ai.id, label: ai.name, supportsAutoConnect: false, status: { state: 'checking' } });
  apps.sort((a, b) => rank(a) - rank(b) || (a.everydayRank || 0) - (b.everydayRank || 0));

  const latest = ais.filter((ai) => ai.job?.state === 'done').sort((a, b) => b.job.endedAt - a.job.endedAt)[0];
  const next = apps.find((c) => c.id === latest?.id) ||
    (st.isFreshRoom && ais.length && !manage ? apps.find((c) => c.status.state === 'ready') || apps.find((c) => c.status.state === 'sign_in' && aiOf.get(c.id)?.signIn) || apps.find((c) => canAnswer(c.status)) : null);
  const row = (c) => renderAppStatus({ ...c, label: aiOf.get(c.id)?.name || c.label }, aiOf.get(c.id), { main: c === next, manage }) + accountRows(c.id);
  const absent = (ai) => renderAppStatus({ id: ai.id, label: ai.name, status: { state: 'absent' } }, ai);
  const list = (rows, label) => rows.length ? `<ul class="app-status-list" aria-label="${label}">${rows.join('')}</ul>` : '';
  const more = (id, title, rows) => rows.length ? `<details class="app-status-more" data-fold="${id}"><summary>${title}</summary>${list(rows, title)}</details>` : '';

  // Without any AI, the list to pick from comes first and keeps its order while one is set up.
  const pick = ais.length > 0 && (pickAi ?? !ais.some((ai) => ai.found));
  const others = pick ? apps.filter((c) => !aiOf.get(c.id)?.found) : apps;
  const rows = others.map(row);
  const hidden = !manage && rows.length > APPS_SHOWN + 1 ? rows.splice(APPS_SHOWN) : [];
  const appsHtml = list(rows, t('Apps on this computer')) + more('moreApps', plural(hidden.length, 'more app'), hidden);
  let html = appsHtml;
  if (pick) {
    const shown = (ai, i) => i < AIS_SHOWN || ai.found || ai.job;
    const aiRow = (ai) => ai.found ? row(apps.find((c) => c.id === ai.id)) : absent(ai);
    html = `<h3 class="ai-pick-title">${t('Pick an AI to start with')}</h3>${list(ais.filter(shown).map(aiRow), t('AIs'))}${manage ? '' : more('moreAis', t('More AIs'), ais.filter((ai, i) => !shown(ai, i)).map(aiRow))}` +
      (rows.length ? `<h3 class="ai-pick-title">${t('Other apps on this computer')}</h3>${appsHtml}` : '');
  }
  // Accounts of an AI that has no row of its own at the moment.
  html += list([...new Set(accounts.map((a) => a.of))].filter((of) => !apps.some((c) => c.id === of)).map(accountRows), t('Accounts'));
  if (!pick) html += more('moreAis', t('Add another AI'), ais.filter((ai) => !ai.found).map(absent));
  return { apps, html, next: ais.some((ai) => ai.job?.state === 'running') || Boolean(next && (canAnswer(next.status) || aiOf.get(next.id)?.signIn)), offered: ais.length > 0, first: pick && !others.length, ready: apps.some((c) => aiOf.has(c.id) && ['ready', 'checking'].includes(c.status.state)) };
}

/** The Add AI window: what is on this computer, and one button for everything else. '' where nothing is known or found. */
export function renderFoundApps(onboarding, { local = true, busy = '', open = '', showAll = false, adding = false } = {}) {
  const { apps, html } = appRows(onboarding || {}, undefined, { local, busy, open });
  if (!html) return '';
  const connectable = local ? apps.filter((c) => c.status.state === 'connect').length : 0;
  return `${html}<div class="connect-foot">${btn('btn-secondary btn-sm', `data-connect-show-all="1" aria-expanded="${showAll}" aria-controls="connectAll"`, showAll ? t('Show less') : t('Show all'))}` +
    `${!adding && accountApps(onboarding?.aiSetup).length ? btn('btn-secondary btn-sm', 'data-account-add="1"', t('Add another account')) : ''}` +
    `${connectable > 1 ? btn('btn-secondary btn-sm', `data-connect-all-detected="1"${busy ? ' disabled' : ''}`, t('Connect all {n}', { n: connectable })) : ''}</div>`;
}

export function renderOnboardingWizard(onboardingState = {}, opts = {}) {
  const st = onboardingState && typeof onboardingState === 'object' ? onboardingState : {};
  const connecting = Boolean(opts?.connecting);
  const connectResult = opts?.connectResult || null;
  const includeLockGuards = opts?.includeLockGuards !== false;
  // `first`: a computer without any AI or app. Until one answers, connecting apps and protecting files is not the topic.
  const { apps: installed, html: listHtml, next, offered, first, ready } = appRows(st, opts?.pickAi);
  const hooksAvail = st.hooksAvailable && typeof st.hooksAvailable === 'object' ? st.hooksAvailable : {};
  const unprotected = (key) => hooksAvail[key] && !st.hooksStatus?.[key]?.leaseGuardInstalled;
  const hookTargets = first ? [] : [unprotected('claudeCode') ? 'Claude Code' : '', unprotected('cursor') ? 'Cursor' : ''].filter(Boolean);
  const unconnectedCount = typeof st.unconnectedCount === 'number' && Number.isFinite(st.unconnectedCount)
    ? Math.max(0, st.unconnectedCount)
    : installed.filter((c) => !c.configured && c.supportsAutoConnect !== false).length;

  const nothingLeft = !connecting && installed.length > 0 && (first ? installed.some((c) => canAnswer(c.status)) : unconnectedCount === 0);

  const appsHtml = listHtml || `<p class="onboarding-empty-note">${t('No AI apps found on this computer. Choose an app to see how to connect it.')}</p>`;

  let resultBoxHtml = '';
  if (connecting) {
    resultBoxHtml = `<div class="onboarding-progress" role="status" aria-live="polite"><span>${t('Adding Utazora to the apps…')}</span></div>`;
  } else if (connectResult) {
    if (connectResult.ok !== false && !connectResult.error) {
      const conn = Array.isArray(connectResult.connected) ? connectResult.connected : [];
      const hooks = Array.isArray(connectResult.hooksInstalled) ? connectResult.hooksInstalled : [];
      const baks = Array.isArray(connectResult.backups) ? connectResult.backups : [];
      const unguarded = (Array.isArray(connectResult.skipped) ? connectResult.skipped : []).filter((s) => s?.client === 'claude-code' || s?.client === 'cursor');
      const summary = String(connectResult.summary || '').trim() || (hooks.length
        ? tn(conn.length, 'Added Utazora to {n} app and turned on file protection.', 'Added Utazora to {n} apps and turned on file protection.')
        : tn(conn.length, 'Added Utazora to {n} app.', 'Added Utazora to {n} apps.'));
      resultBoxHtml = `<div class="onboarding-result-box is-success" role="status" aria-live="polite">
        <div class="onboarding-result-head">${iconSvg('checkCircle')}<strong>${escHtml(summary)}</strong></div>
        ${unguarded.map((s) => `<span>${t('File protection is not on in {app}: {reason}', { app: escHtml(HOOK_APPS[s.client].app), reason: escHtml(s.reason) })}</span>`).join('')}
        ${baks.length ? `<span class="mono-meta">${tn(baks.length, '{n} backup saved', '{n} backups saved')}</span>` : ''}
      </div>`;
    } else {
      const failed = (Array.isArray(connectResult.errors) ? connectResult.errors : []).map((f) => `${f.label || f.client}: ${f.error}`);
      resultBoxHtml = `<div class="onboarding-result-box is-error" role="alert"><span>${escHtml(String(connectResult.error || [failed.length ? `${t('Not connected.')} ${failed.join('; ')}.` : t('Setup did not finish.'), t('Choose apps to connect one by hand.')].join(' ')))}</span></div>`;
    }
  }

  const starters = Array.isArray(st.starterPrompts) && st.starterPrompts.length ? st.starterPrompts : ONBOARDING_STARTERS;
  const starterCardsHtml = starters.map((sp) => {
    const prompt = String(sp?.prompt || '').trim();
    const isBlind = Boolean(sp?.blind);
    const minAgents = isBlind || sp?.minAgents === 2 ? 2 : 1;
    const badgeHtml = isBlind ? `<span class="tag-pill tag-blind-sealed">${iconSvg('eyeOff')}<span>${t('Blind · {n}+', { n: 2 })}</span></span>` : `<span class="tag-pill">${t('{n}+ AI', { n: minAgents })}</span>`;
    return `<button type="button" class="onboarding-starter-card" data-onboarding-starter-prompt="${escHtml(prompt)}" data-onboarding-starter-blind="${isBlind ? '1' : '0'}" data-min-agents="${minAgents}" disabled>
      <span class="onboarding-starter-head">
        <strong class="onboarding-starter-label">${escHtml(String(sp?.label || sp?.title || sp?.id || t('Try starter prompt')))}</strong>${badgeHtml}
      </span>
      ${prompt ? `<span class="onboarding-starter-preview mono-meta">${escHtml(prompt)}</span>` : ''}
    </button>`;
  }).join('');

  const startersHtml = `<details class="onboarding-prompts hidden" data-fold="starters">
      <summary>${t('Try a starter prompt')}</summary><div id="starterParticipants"></div>
      <div class="onboarding-starter-grid">${starterCardsHtml}</div>
    </details>`;
  const canConnect = !nothingLeft && (installed.some((c) => c.supportsAutoConnect !== false) || hookTargets.length > 0);
  const protectCopy = `<span class="onboarding-lock-copy">
          <strong>${t('Protect files in {names}', { names: escHtml(joinNames(hookTargets)) })}</strong>
          <span class="onboarding-lock-hint">${hookTargets.length > 1 ? t('Stops them from editing files that another AI has claimed.') : t('Stops it from editing files that another AI has claimed.')}</span>
        </span>`;
  const lockCheckHtml = !hookTargets.length ? ''
    : nothingLeft ? `<div class="onboarding-lock-row">${protectCopy}${btn('btn-secondary btn-sm', 'data-onboarding-protect="1"', t('Turn On'))}</div>`
    : `<label class="onboarding-lock-check" for="onboardingLockGuardsCheck">
        <input id="onboardingLockGuardsCheck" type="checkbox"${includeLockGuards ? ' checked' : ''}${connecting ? ' disabled' : ''} />
        ${protectCopy}
      </label>`;
  const connectAllText = connecting ? t('Connecting…') : hookTargets.length && includeLockGuards ? t('Connect all with file protection') : t('Connect all');
  const connectSub = canConnect ? `<p class="onboarding-step-sub">${t('Connect all adds Utazora to the settings of these apps and backs up each file first.')}</p>` : '';
  const connectBtn = canConnect || connecting ? btn(`${next || ready ? 'btn-secondary' : 'btn-primary'} btn-sm onboarding-connect-btn`, `data-onboarding-connect-all="1"${connecting ? ' disabled' : ''}`, `<span data-connect-label>${connectAllText}</span>`) : '';
  // With nothing on this computer the list above is all there is to choose from.
  const chooseBtn = offered && !installed.length ? '' : btn(`${canConnect || nothingLeft || offered ? 'btn-secondary' : 'btn-primary'} btn-sm`, 'data-onboarding-open-connect="1"', t('Choose apps'));
  // An AI that answers here is all it takes to start. Its own window and those of other apps can follow.
  if (ready && !nothingLeft && !connectResult) return `<div class="onboarding-wizard">
    <section class="onboarding-step" aria-label="${t('Apps on this computer')}">${appsHtml}</section>
    <details class="app-status-more onboarding-windows" data-fold="windows"${connecting ? ' open' : ''}>
      <summary>${t('Connect their own windows too')}</summary>
      ${lockCheckHtml}${connectSub}${resultBoxHtml}
      <div class="onboarding-footer">${chooseBtn}${connectBtn}</div>
    </details>
    ${startersHtml}
    <footer class="onboarding-footer">${btn(`${appsHtml.includes('class="btn-primary') ? 'btn-secondary' : 'btn-primary'} btn-sm`, 'data-onboarding-dismiss="1"', t('Done'))}</footer>
  </div>`;
  return `<div class="onboarding-wizard">
    <section class="onboarding-step" aria-label="${t('Apps on this computer')}">
      ${appsHtml}
      ${lockCheckHtml}
      ${connectSub}
      ${resultBoxHtml}
    </section>
    <footer class="onboarding-footer">
      ${nothingLeft ? '' : btn('btn-secondary btn-sm', 'data-onboarding-dismiss="1"', connectResult?.ok ? t('Done') : t('Skip for now'))}
      ${chooseBtn}
      ${nothingLeft ? btn(`${next ? 'btn-secondary' : 'btn-primary'} btn-sm`, 'data-onboarding-dismiss="1"', t('Done')) : ''}
      ${connectBtn}
    </footer>
    ${startersHtml}
  </div>`;
}

/* Sandboxed Visual Replies, Portable Handoff & Safe Prompt Links */

export const MAX_PROMPT_LINK_CHARS = 8000;
const VISUAL_KIND_LABELS = { chart: t('Chart'), svg: 'SVG', diagram: t('Diagram'), table: t('Table'), html: t('Visual'), visual: t('Visual') };

function formatVisualKindLabel(rawKind) {
  const key = String(rawKind || '').trim().toLowerCase();
  if (!key) return VISUAL_KIND_LABELS.visual;
  if (Object.prototype.hasOwnProperty.call(VISUAL_KIND_LABELS, key)) return VISUAL_KIND_LABELS[key];
  const clean = key.slice(0, 24);
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function renderVisualReplyCard(message) {
  if (!message || typeof message !== 'object' || message.deleted_at || message.meta?.blind_sealed === true) return '';
  if (!message.meta?.has_visual && !message.meta?.visual_html) return '';
  const seq = Number(message.seq);
  if (!Number.isFinite(seq) || seq <= 0) return '';
  const title = String(message.meta?.visual_title || message.subject || '').trim() || t('Visual reply');
  const kindLabel = formatVisualKindLabel(message.meta?.visual_kind);
  const et = escHtml(title);
  return `<div class="visual-reply-card" data-visual-seq="${seq}" role="region" aria-label="${et}">
    <div class="visual-reply-head">
      <div class="visual-reply-title-group">${pill(kindLabel, 'visual-reply-kind')}<strong class="visual-reply-title" title="${et}">${et}</strong></div>
      <div class="visual-reply-actions">${btn(
        'btn-secondary btn-xs visual-reply-expand-btn',
        `data-expand-visual-seq="${seq}" data-visual-title="${et}" data-visual-kind="${escHtml(kindLabel)}" title="${t('Expand visual reply in fullscreen modal')}" aria-label="${t('Expand {name}', { name: et })}"`,
        `${iconSvg('externalLink')}<span>${t('Expand')}</span>`,
      )}</div>
    </div>
    <div class="visual-reply-body"><iframe class="visual-reply-frame" sandbox="" src="/api/messages/${seq}/visual" title="${et}" loading="lazy"></iframe></div>
  </div>`;
}

export function parseHandoffSlashCommand(rawInput) {
  const match = /^\/handoff(?:\s+([\s\S]*))?$/i.exec(String(rawInput || '').trim());
  if (!match) return null;
  const rest = String(match[1] || '').trim();
  const tokenMatch = rest ? /^(\S+)(?:\s+([\s\S]*))?$/.exec(rest) : null;
  const target = (tokenMatch ? tokenMatch[1] : '').replace(/^@/, '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  if (!target) return { command: 'handoff', error: t('Usage: /handoff @agent [optional prompt]') };
  return { command: 'handoff', to_agent: target, prompt: tokenMatch?.[2] ? tokenMatch[2].trim() : '' };
}

function sanitizePromptLinkChannel(raw) {
  const cleaned = String(raw || '').trim().replace(/^#/, '');
  return !cleaned || cleaned.toLowerCase() === 'all' || !/^[a-z0-9][a-z0-9_-]{0,79}$/i.test(cleaned) ? '' : cleaned.toLowerCase();
}

export function parsePromptLinkQuery(searchStr) {
  const raw = String(searchStr || '').trim();
  const qsStr = raw.startsWith('?') ? raw.slice(1) : raw;
  if (!qsStr) return null;
  let params;
  try { params = new URLSearchParams(qsStr); } catch { return null; }
  const rawPrompt = params.get('prompt');
  if (rawPrompt == null) return null;
  const prompt = String(rawPrompt).replace(/\u0000/g, '').slice(0, MAX_PROMPT_LINK_CHARS);
  if (!prompt.trim()) return null;
  const rawBlind = String(params.get('blind') || '').trim().toLowerCase();
  return { prompt, channel: sanitizePromptLinkChannel(params.get('channel')), blind: rawBlind === '1' || rawBlind === 'true' };
}

export function buildPromptLinkUrl(origin, { prompt = '', channel = '', blind = false } = {}) {
  const cleanPrompt = String(prompt || '').replace(/\u0000/g, '').slice(0, MAX_PROMPT_LINK_CHARS);
  if (!cleanPrompt.trim()) return '';
  const qs = new URLSearchParams({ prompt: cleanPrompt });
  const cleanChannel = sanitizePromptLinkChannel(channel);
  if (cleanChannel) qs.set('channel', cleanChannel);
  if (blind) qs.set('blind', '1');
  return `${String(origin || '').trim().replace(/\/+$/, '')}/?${qs.toString()}`;
}

/* Read Aloud TTS, Find-in-Thread, Send-All Queue & Pinned Rooms */

export const MAX_SPEECH_CHARS = 4000;
export const PINNED_CHANNELS_STORAGE_KEY = 'agent-hub.pinnedChannels.v1';

function replaceMarkdownLinksForSpeech(input) {
  let out = '';
  for (let i = 0, n = input.length; i < n; ) {
    const isImg = input[i] === '!' && input[i + 1] === '[';
    if (isImg || input[i] === '[') {
      const openB = isImg ? i + 1 : i;
      let closeB = -1;
      for (let j = openB + 1; j < n && input[j] !== '\n'; j++) if (input[j] === ']') { closeB = j; break; }
      if (closeB !== -1 && input[closeB + 1] === '(') {
        let depth = 0;
        let closeP = -1;
        for (let k = closeB + 1; k < n && input[k] !== '\n'; k++) {
          if (input[k] === '(') depth++;
          else if (input[k] === ')' && --depth === 0) { closeP = k; break; }
        }
        if (closeP !== -1) { out += input.slice(openB + 1, closeB); i = closeP + 1; continue; }
      }
    }
    out += input[i++];
  }
  return out;
}

export function stripMarkdownForSpeech(body) {
  const raw = String(body ?? '');
  if (!raw.trim()) return '';
  const keptLines = [];
  let fenceChar = '';
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trimStart();
    if (!fenceChar) {
      if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
        const ch = trimmed[0];
        if (!trimmed.slice(3).includes(ch.repeat(3))) fenceChar = ch;
        continue;
      }
      const compact = trimmed.replace(/\s+/g, '');
      if (compact.length >= 3 && ['-', '*', '_'].some((c) => compact === c.repeat(compact.length))) continue;
      let clean = line;
      while (/^\s*>/.test(clean)) clean = clean.replace(/^\s*>\s?/, '');
      keptLines.push(clean.replace(/^\s{0,3}#{1,6}\s+/, ''));
    } else if (trimmed.startsWith(fenceChar.repeat(3))) {
      fenceChar = '';
    }
  }
  const text = replaceMarkdownLinksForSpeech(keptLines.join('\n'))
    .replace(/`+/g, '')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(^|[^\w])_([^_\n]+)_(?=[^\w]|$)/g, '$1$2')
    .replace(/\*\*|~~/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > MAX_SPEECH_CHARS ? text.slice(0, MAX_SPEECH_CHARS).trimEnd() : text;
}

export function formatBytesCompact(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n < 0) return '0 B';
  if (n >= 1024 ** 3) return `${(n / (1024 ** 3)).toFixed(2)} GiB`;
  if (n >= 1024 ** 2) return `${Math.round(n / (1024 ** 2))} MiB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KiB`;
  return `${Math.round(n)} B`;
}

export function formatSignedBytesDelta(delta) {
  const n = Number(delta);
  if (!Number.isFinite(n) || n === 0) return '0 MiB';
  const sign = n > 0 ? '+' : '-';
  return `${sign}${formatBytesCompact(Math.abs(n))}`;
}

export function renderRamGuardBody(snap, lastFree = null) {
  if (!snap || typeof snap !== 'object') {
    return `<p class="panel-sub">${t('Checking memory…')}</p>`;
  }
  const lvl = String(snap.level || 'healthy');
  const pct = Number(snap.effective_pct || 0);
  const phys = snap.host?.physical;
  const commit = snap.host?.commit;
  const cgroup = snap.host?.cgroup;
  const hub = snap.hub || {};
  const browser = snap.browser || {};
  const sessions = Array.isArray(snap.sessions) ? snap.sessions : [];
  const policy = snap.policy || {};
  const actions = Array.isArray(snap.recent_actions) ? snap.recent_actions : [];

  const levelLabel = lvl === 'critical' ? t('Critical') : lvl === 'high' ? t('High pressure') : lvl === 'elevated' ? t('Elevated') : t('Healthy');
  const memRow = (title, pct, text) => {
    const cls = pct >= 90 ? ' is-exceeded' : pct >= 80 ? ' is-warn' : '';
    return `<tr><th scope="row">${escHtml(title)}</th><td>${pct === null ? '' : `<progress class="usage-meter${cls}" value="${pct}" max="100" aria-label="${t('{name} in use', { name: escHtml(title) })}"></progress>`}</td><td>${escHtml(text)}</td></tr>`;
  };
  const freeOf = (m, total) => t('{free} free of {total}', { free: formatBytesCompact(m.available_bytes), total: formatBytesCompact(total) });

  const memRows = [
    phys ? memRow(t('This computer'), phys.used_pct, freeOf(phys, phys.total_bytes)) : memRow(t('This computer'), null, t('Not available')),
    commit
      ? memRow(commit.enforced ? t('With the page file') : t('Committed'), commit.used_pct, freeOf(commit, commit.total_bytes))
      : cgroup
        ? memRow(t('Container'), cgroup.used_pct, freeOf(cgroup, cgroup.limit_bytes))
        : memRow(t('Pressure'), pct, levelLabel),
    memRow('Utazora', null, formatBytesCompact(hub.rss_bytes || 0)),
    memRow(tn(Number(snap.totals?.managed_sessions || 0), 'AIs, {n} open session', 'AIs, {n} open sessions'), null, formatBytesCompact(snap.totals?.managed_rss_bytes || 0)),
    browser.running ? memRow(t('Browser'), null, formatBytesCompact(browser.rss_bytes || 0)) : '',
  ].join('');

  const policyBanner = policy.memory_paused
    ? `<div class="ram-policy-banner is-crit">${t('Memory is {pct}% full. New turns wait until it drops below 90%. Turns that are already running carry on.', { pct })}</div>`
    : policy.concurrency_cap
      ? `<div class="ram-policy-banner is-warn">${tn(Number(policy.concurrency_cap), 'Memory is {pct}% full, so only {n} turn can run at a time.', 'Memory is {pct}% full, so only {n} turns can run at a time.', { pct })}</div>`
      : '';

  const freeBanner = lastFree
    ? `<div class="ram-free-banner">
        <strong>${t('Last cleanup:')}</strong> ${escHtml(lastFree.actions?.length ? lastFree.actions.join(' · ') : t('Nothing to close'))}
        <span class="mono-meta"> · ${t('Agents {size}', { size: formatSignedBytesDelta(lastFree.delta?.managed_rss_delta_bytes || 0) })} · ${t('Browser {size}', { size: formatSignedBytesDelta(lastFree.delta?.browser_rss_delta_bytes || 0) })}${lastFree.delta?.physical_available_delta_bytes != null ? ` · ${t('Host free {size}', { size: formatSignedBytesDelta(lastFree.delta.physical_available_delta_bytes) })}` : ''}</span>
      </div>`
    : '';

  const sessionRows = sessions.length
    ? `<div class="ram-section">
        <h3>${t('Open Agent Sessions ({n})', { n: sessions.length })}</h3>
        <div class="ram-session-list">
          ${sessions.map((s) => {
            const stateBadge = s.busy
              ? `<span class="ram-badge is-active">${t('Active (protected)')}</span>`
              : s.hibernatable
                ? `<span class="ram-badge is-idle" title="${t('Can be closed to free memory. It picks up where it left off.')}">${t('Idle {time}', { time: formatDur(s.idle_ms || 0) })}</span>`
                : `<span class="ram-badge">${t('Kept open')}</span>`;
            const memTxt = s.rss_bytes > 0
              ? `${formatBytesCompact(s.rss_bytes)}${s.private_bytes && s.private_bytes !== s.rss_bytes ? ` ${t('({size} private)', { size: formatBytesCompact(s.private_bytes) })}` : ''}`
              : '';
            return `<div class="ram-session-row">
              <div class="ram-session-main">
                <strong>@${escHtml(s.agent_id)}</strong>
                <span class="mono-meta">#${escHtml(s.channel)} · ${escHtml(PROVIDER_NAMES[s.provider] || s.provider)}${s.process_count ? ` · ${plural(s.process_count, 'process', 'processes')}` : ''}</span>
              </div>
              <div class="ram-session-meta">
                <span class="mono-meta">${escHtml(memTxt)}</span>
                ${stateBadge}
              </div>
            </div>`;
          }).join('')}
        </div>
      </div>`
    : `<div class="ram-section"><p class="panel-sub">${t('No agent session is open. One starts when an agent has work.')}</p></div>`;

  const actionsHtml = actions.length
    ? `<div class="ram-section">
        <h3>${t('Recent Activity')}</h3>
        <ul class="ram-action-log">
          ${actions.slice(0, 6).map((a) => `<li><span class="mono-meta">${escHtml(formatRelativeTime(a.ts))}</span> ${escHtml(a.detail)}</li>`).join('')}
        </ul>
      </div>`
    : '';

  const warningsHtml = Array.isArray(snap.warnings) && snap.warnings.length
    ? `<p class="ram-warnings mono-meta">${escHtml(snap.warnings.join(' · '))}</p>`
    : '';

  const ka = snap.keep_awake && typeof snap.keep_awake === 'object' ? snap.keep_awake : null;
  const kaBadge = !ka
    ? ''
    : !ka.supported
      ? `<span class="ram-badge">${t('Not supported on this system')}</span>`
      : ka.holding
        ? `<span class="ram-badge is-active">${t('Active ({n} running)', { n: Number(ka.active_runs || 1) })}</span>`
        : ka.enabled
          ? `<span class="ram-badge is-idle">${t('On, no agent running')}</span>`
          : '';
  const keepAwakeHtml = ka
    ? `<label class="ram-keep-awake-row" for="ramKeepAwakeToggle">
        <span class="ram-keep-awake-copy">
          <strong>${t('Keep computer awake while agents run')}</strong>
          <span class="panel-sub">${t('It can sleep again when they finish.')}</span>
        </span>
        <span class="ram-keep-awake-ctrl">
          ${kaBadge}
          <input id="ramKeepAwakeToggle" type="checkbox" class="switch" data-keep-awake-toggle="1"${ka.enabled ? ' checked' : ''}${ka.supported === false ? ' disabled' : ''} />
        </span>
      </label>`
    : '';

  return `<div class="ram-summary-head">
      <span class="ram-level-pill is-${escHtml(lvl)}">${escHtml(levelLabel)} · ${pct}%</span>
      ${policy.auto_hibernated_total || policy.auto_browser_closed_total ? `<span class="panel-sub">${t('Closed to save memory: {sessions}, {browsers}', { sessions: plural(Number(policy.auto_hibernated_total || 0), 'session'), browsers: plural(Number(policy.auto_browser_closed_total || 0), 'browser') })}</span>` : ''}
    </div>
    ${policyBanner}${freeBanner}
    <table class="ram-table"><tbody>${memRows}</tbody></table>
    ${keepAwakeHtml}
    ${sessionRows}${actionsHtml}${warningsHtml}`;
}

export function findThreadMatches(messages, query) {
  if (!Array.isArray(messages)) return [];
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [];
  const seqs = [];
  const seen = new Set();
  for (const m of messages) {
    if (!m || m.deleted_at || m.meta?.blind_sealed === true) continue;
    const seq = Number(m.seq);
    if (!Number.isFinite(seq) || seq <= 0 || seen.has(seq)) continue;
    if (`${m.body || ''}\n${m.subject || ''}\n${m.sender || ''}`.toLowerCase().includes(q)) {
      seen.add(seq);
      seqs.push(seq);
    }
  }
  return seqs;
}

export function combineQueuedPrompts(items) {
  const texts = [];
  const ids = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (item == null) continue;
    const clean = String(typeof item === 'string' ? item : item.text ?? item.prompt ?? item.body ?? '').trim();
    if (!clean) continue;
    texts.push(clean);
    if (typeof item === 'object' && item.id != null && String(item.id).trim() !== '') ids.push(String(item.id));
  }
  return { count: texts.length, combinedText: texts.join('\n\n---\n\n'), ids };
}

export function renderPromptQueueStrip(queues = {}, { editingQueueKey = null, owner = true } = {}) {
  const entries = [];
  const multiQueuedAgents = [];
  for (const [agentId, items] of Object.entries(queues || {})) {
    if (!Array.isArray(items) || !items.length) continue;
    const combined = combineQueuedPrompts(items);
    if (combined.count >= 2) multiQueuedAgents.push({ agentId, count: combined.count });
    items.forEach((item, idx) => entries.push({ agentId, item, idx, total: items.length }));
  }
  if (!entries.length) return '';

  const showAgent = multiQueuedAgents.length > 1;
  const sendAllHtml = owner && multiQueuedAgents.length
    ? `<div class="queue-strip-head-actions">${multiQueuedAgents.map(({ agentId, count }) => btn(
        'btn-primary btn-xs queue-send-all-btn',
        `data-send-all-queue-agent="${escHtml(agentId)}" title="${tn(count, 'Combine and send {n} queued prompt to @{id}', 'Combine and send all {n} queued prompts to @{id} together', { id: escHtml(agentId) })}"`,
        `${iconSvg('send')}<span>${t('Send all ({n})', { n: count })}${showAgent ? ` · @${escHtml(agentId)}` : ''}</span>`,
      )).join('')}</div>`
    : '';
  const rowsHtml = entries.map(({ agentId, item, idx, total }) => {
    const id = String(item?.id ?? idx);
    const ea = escHtml(agentId);
    const ei = escHtml(id);
    const key = `${agentId}:${id}`;
    const isEditing = editingQueueKey === key;
    const text = String(item?.text || '');
    const bodyPart = isEditing
      ? `<form class="queue-edit-form" data-queue-edit-form="${ea}" data-queue-item="${ei}">
          <input type="text" name="text" class="field-input compact flex-1" value="${escHtml(text)}" maxlength="2000" />
          <button type="submit" class="btn-primary btn-xs">${t('Save')}</button>
          ${btn('btn-secondary btn-xs', 'data-queue-cancel-edit="1"', t('Cancel'))}
        </form>`
      : `<span class="queue-item-text" title="${escHtml(text)}">${escHtml(text.slice(0, 140))}${text.length > 140 ? '…' : ''}</span>`;
    const itemActions = isEditing || !owner ? '' : `<div class="queue-item-actions">
      ${item?.joins ? btn('btn-secondary btn-xs', `data-queue-now="${ea}" data-queue-item="${ei}"`, t('Send now')) : ''}
      ${btn('ghost-icon-btn', `data-queue-edit="${escHtml(key)}" title="${t('Edit queued prompt')}" aria-label="${t('Edit queued prompt')}"`, iconSvg('edit'))}
      ${btn('ghost-icon-btn', `data-queue-move="${ea}" data-queue-item="${ei}" data-dir="-1" title="${t('Move up')}" aria-label="${t('Move up')}"${idx === 0 ? ' disabled' : ''}`, iconSvg('chevronUp'))}
      ${btn('ghost-icon-btn', `data-queue-move="${ea}" data-queue-item="${ei}" data-dir="1" title="${t('Move down')}" aria-label="${t('Move down')}"${idx === total - 1 ? ' disabled' : ''}`, iconSvg('chevronDown'))}
      ${btn('ghost-icon-btn', `data-queue-remove="${ea}" data-queue-item="${ei}" title="${t('Remove from queue')}" aria-label="${t('Remove from queue')}"`, iconSvg('close'))}
    </div>`;
    return `<div class="queue-strip-row">
      ${pill(`@${agentId}`)}
      ${bodyPart}${itemActions}
    </div>`;
  }).join('');
  return `<div class="queue-strip-head"><span class="mono-meta">${t('Prompt Queue ({n})', { n: entries.length })}</span>${sendAllHtml}</div><div class="queue-strip-list">${rowsHtml}</div>`;
}

export function isGeneralChannel(channel) {
  if (!channel) return false;
  const name = typeof channel === 'string' ? channel.trim() : String(channel.name || '').trim();
  const wsId = typeof channel === 'object' && channel.workspace_id ? String(channel.workspace_id).trim() : 'default';
  return Boolean(name) && (name === 'general' || (wsId !== 'default' && name === `${wsId}__general`));
}

function normalizePinnedSet(iter) {
  const out = new Set();
  for (const item of iter instanceof Set ? iter : Array.isArray(iter) ? iter : []) {
    const clean = String(item || '').trim();
    if (clean && clean !== 'all') out.add(clean);
  }
  return out;
}

export function loadPinnedChannels(storage) {
  try {
    const raw = storage?.getItem?.(PINNED_CHANNELS_STORAGE_KEY);
    return raw ? normalizePinnedSet(JSON.parse(raw)) : new Set();
  } catch {
    return new Set();
  }
}

export function savePinnedChannels(storage, set) {
  const normalized = normalizePinnedSet(set);
  try { storage?.setItem?.(PINNED_CHANNELS_STORAGE_KEY, JSON.stringify([...normalized])); } catch { /* ignore storage errors */ }
  return normalized;
}

export function partitionChannelsByPinned(channels, pinnedSet = new Set()) {
  const pinnedNames = toSet(pinnedSet);
  const general = [];
  const customPinned = [];
  const unpinned = [];
  const archived = [];
  for (const ch of Array.isArray(channels) ? channels : []) {
    if (!ch?.name) continue;
    if (ch.archived) archived.push(ch);
    else if (isGeneralChannel(ch)) general.push(ch);
    else if (pinnedNames.has(ch.name)) customPinned.push(ch);
    else unpinned.push(ch);
  }
  return { pinned: [...general, ...customPinned], unpinned, archived };
}

export function buildChannelPinMenuItem(channel, { pinned = false, onTogglePin = null } = {}) {
  const name = typeof channel === 'string' ? channel.trim() : String(channel?.name || '').trim();
  if (!name || name === 'all' || isGeneralChannel(channel)) return null;
  if (Boolean(typeof channel === 'object' && channel?.archived) && !pinned) return null;
  const isPinned = Boolean(pinned);
  return { id: isPinned ? 'unpin' : 'pin', label: isPinned ? t('Unpin room') : t('Pin room'), pinned: isPinned, action: onTogglePin };
}
