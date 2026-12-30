// Rooms side by side: up to three more rooms beside the open one, each with its live feed and a line to write in.
// This file owns the columns. app.js keeps the drafts, the sending and everything a message can do.
import { api, showToast } from './api.js';
import { createActionMenu } from './channel-menu.js';
import { iconSvg } from './icons.js';
import { t, tn } from './i18n.js';
import { escHtml } from './markdown.js';
import { agentHueClass } from './mentions.js';
import { renderHearSwitch, renderNotifyBar } from './recipients.js';
import { computeTextareaRows, getChannelDraft, loadSideRooms, saveSideRooms, takeOldSecondRoom } from './ux.js';
import { renderMessageFeed } from './views.js';
import { isQuiet } from './check-ui.js';

const MAX_ROOMS = 4; // with the open one
const MIN_WIDTH = 280;
const PHONE = 780;
const QUESTION_TOOLS = new Set(['AskUserQuestion', 'requestUserInput']);
const $ = (id) => document.getElementById(id);

/** How the rooms stand: 'cols' beside each other, 'left' one large and two small, 'grid' two by two, 'rows' one above the other, 'one' only the open room. */
export function layoutFor(count, width, height = Infinity) {
  if (count < 2 || width < 520) return 'one';
  const layout = count === 2 ? (width < 640 ? 'rows' : 'cols')
    : count === 3 ? (width < 1080 ? 'left' : 'cols')
      : width < 1560 ? 'grid' : 'cols';
  if (layout === 'cols' || height >= 420) return layout;
  return width >= count * MIN_WIDTH ? 'cols' : 'one';
}

/**
 * What a room has to say about itself, the most urgent thing first.
 * kind: 'waits' for you, 'works', 'failed', 'answered' or '' when there is nothing. `agent` colours the ring.
 */
export function roomStatus({ messages = [], runs = [], failed = [], human = 'human', me = human, owner = true, fresh = false, nameOf = (id) => id } = {}) {
  const people = new Set([human, me, 'system']);
  const asking = runs.find((r) => (r.approvals || []).some((a) => a.status === 'pending'));
  if (asking) {
    const question = asking.approvals.some((a) => a.status === 'pending' && QUESTION_TOOLS.has(a.tool_name));
    const name = nameOf(asking.agent);
    return { kind: 'waits', agent: asking.agent, text: !owner ? t('{name} waits for the owner', { name }) : question ? t('{name} asks you something', { name }) : t('{name} needs your yes', { name }) };
  }
  const paper = owner && messages.find((m) => m.kind === 'proposal' && !m.deleted_at && (m.proposal_status || 'pending') === 'pending' && !people.has(m.sender) && (!m.to?.length || m.to.includes(human)));
  if (paper) return { kind: 'waits', agent: paper.sender, text: t('{name} needs your yes', { name: nameOf(paper.sender) }) };
  const working = [...new Set(runs.map((r) => r.agent))];
  if (working.length) {
    const [name, other] = working.map(nameOf);
    return {
      kind: 'works', agent: working[0],
      text: working.length > 2 ? t('{n} AIs are working', { n: working.length }) : other ? t('{name} and {other} are working', { name, other }) : t('{name} is working', { name }),
    };
  }
  const last = messages.findLast((m) => !m.deleted_at && m.sender !== 'system' && m.kind !== 'status');
  const stopped = failed.at(-1);
  if (stopped && !(last && Date.parse(last.created_at) > Date.parse(stopped.finished_at))) return { kind: 'failed', agent: stopped.agent, text: t('{name} stopped with an error', { name: nameOf(stopped.agent) }) };
  if (!last || people.has(last.sender) || last.meta?.outside) return { kind: '', agent: '', text: '' };
  return { kind: 'answered', agent: last.sender, seq: Number(last.seq), text: fresh ? t('{name} answered', { name: nameOf(last.sender) }) : '' };
}

const headHtml = `<span class="call-ring room-ring" aria-hidden="true"></span>
  <button type="button" class="room-pick" data-room-pick aria-haspopup="menu"><span class="room-name"></span>${iconSvg('chevronDown')}</button>
  <span class="room-status" role="status"></span>
  <button type="button" class="ghost-icon-btn room-close" data-room-close>${iconSvg('close')}</button>`;

const roomHtml = (id) => `<header class="room-head">${headHtml}</header>
  <div class="side-feed" tabindex="-1">
    <div class="load-older-wrap hidden"><button type="button" class="btn-secondary btn-xs" data-older>${t('Load older messages')}</button></div>
    <div id="sideFeed${id}" class="message-list" role="log" aria-live="off"></div>
    <div class="live-runs"></div>
  </div>
  <form class="side-form">
    <button type="button" class="jump-bottom-pill hidden" data-to-end>${iconSvg('arrowDown')}<span></span></button>
    <div class="reply-banner hidden"><span></span><button type="button" class="btn-secondary btn-xs" data-no-reply>${t('Cancel')}</button></div>
    <div class="notify-bar hidden"></div>
    <div class="side-line">
      <div id="sideHints${id}" class="mention-popup hidden" role="listbox" aria-label="${t('Mention and command suggestions')}"></div>
      <textarea id="sideBox${id}" class="composer-box" rows="1" aria-autocomplete="list" aria-controls="sideHints${id}"></textarea>
      <button type="submit" class="ghost-icon-btn side-send" title="${t('Send')}" aria-label="${t('Send')}">${iconSvg('send')}</button>
    </div>
  </form>`;

export function createSideRooms(ctx) {
  const { state } = ctx;
  const rooms = new Map(); // name -> column
  const roomOfNode = new WeakMap();
  const leaving = []; // run cards of closed columns, handed on once
  const main = { name: '', fresh: false, answer: 0 };
  let names = [], share = 0, workspace = null, built = 0, typing = null, routes = null, menu = null;
  let visible = false, layout = 'one', wakeTimer = 0, sizes = null, dragged = '';

  const stage = () => $('roomStage');
  const roomOf = (node) => rooms.get(node?.closest?.('[data-side-room]')?.dataset.sideRoom) || null;
  const mayShow = () => !state.isPopoutMode && window.innerWidth > PHONE;
  const watching = (room) => visible && !document.hidden && follows(room);

  // ---------- Which rooms ----------

  function restore() {
    workspace = state.workspaceId || 'default';
    const open = new Set(ctx.openRooms().map((c) => c.name));
    const saved = loadSideRooms(window.localStorage, workspace);
    names = saved.rooms.filter((name) => open.has(name)).slice(0, MAX_ROOMS - 1);
    share = saved.share;
    main.name = '';
    // A link or a notice may have asked for a room already.
    if (names.length && state.channel === ctx.firstRoom(workspace) && (saved.main === 'all' || open.has(saved.main))) state.channel = main.name = saved.main;
    // The second room of the old split view becomes a room beside this one.
    if (takeOldSecondRoom(window.localStorage) && !names.length && state.uiMode !== 'simple') {
      names = ctx.openRooms().map((c) => c.name).filter((name) => name !== state.channel).slice(0, 1);
    }
  }

  const save = () => saveSideRooms(window.localStorage, workspace, { main: state.channel, rooms: names, share });

  /** Brings the columns in line with the open room, the rooms that still exist and the room there is on screen. */
  function sync() {
    $('sideRoomsBtn').classList.toggle('hidden', state.isPopoutMode || state.view !== 'chat');
    if (state.isPopoutMode || !state.channels.length || !stage()) return;
    if (workspace !== (state.workspaceId || 'default')) { for (const room of rooms.values()) drop(room); restore(); }
    const open = new Set(ctx.openRooms().map((c) => c.name));
    const before = `${main.name} ${names}`;
    if (state.channel !== main.name) {
      // A room is on screen once: opening one that stands beside swaps the two.
      const at = names.indexOf(state.channel);
      if (at >= 0) names.splice(at, 1, ...(open.has(main.name) ? [main.name] : []));
      Object.assign(main, { name: state.channel, fresh: false, shown: null });
    }
    names = names.filter((name) => open.has(name) && name !== main.name);
    if (before !== `${main.name} ${names}`) save();
    draw();
  }

  function draw() {
    const box = stage().parentElement;
    const wanted = names.length && mayShow() && state.view === 'chat' && state.splitMode === 'off';
    layout = wanted ? layoutFor(names.length + 1, box.clientWidth, box.clientHeight - 60) : 'one';
    visible = layout !== 'one';
    stage().classList.toggle('has-rooms', visible);
    stage().dataset.layout = layout;
    $('sideRoomsBtn').setAttribute('aria-pressed', String(visible));
    for (const [name, room] of rooms) if (!names.includes(name)) drop(room);
    if (visible) {
      names.forEach((name, i) => {
        const room = rooms.get(name) || build(name), at = $('sideRooms').children[i];
        if (at !== room.node) $('sideRooms').insertBefore(room.node, at || null);
        if (room.stale) load(room);
      });
    }
    sizeFirst();
    paintHeads();
    const shown = visible ? names.join('\n') : '';
    if (shown === state.sideRooms.join('\n') && !leaving.length) return;
    state.sideRooms = visible ? [...names] : [];
    ctx.renderRuns();
    ctx.changed();
  }

  function open(name, { instead = '' } = {}) {
    if (!mayShow() || name === state.channel || !ctx.openRooms().some((c) => c.name === name)) return false;
    if (state.view !== 'chat') ctx.showChat();
    if (state.splitMode !== 'off') ctx.closePane();
    if (!names.includes(name)) {
      const at = names.indexOf(instead);
      if (at >= 0) names[at] = name;
      else if (names.length < MAX_ROOMS - 1) names.push(name);
      else return false;
      save();
    }
    draw();
    if (!visible) showToast(t('Make the window wider to see more rooms.'), 'info');
    return visible;
  }

  function close(name) {
    if (name === state.channel) {
      const next = names.shift();
      if (!next) return;
      main.name = '';
      return ctx.selectRoom(next);
    }
    names = names.filter((n) => n !== name);
    save();
    draw();
  }

  /** Shows another room in this place. Two rooms that are both on screen swap. */
  function pick(name, next) {
    if (name === next) return;
    if (name === state.channel) return ctx.selectRoom(next);
    if (next === state.channel) return ctx.selectRoom(name);
    const a = names.indexOf(name), b = names.indexOf(next);
    names[a] = next;
    if (b >= 0) names[b] = name;
    save();
    draw();
    focus(next);
  }

  // ---------- One column ----------

  function build(name) {
    const node = document.createElement('section'), id = ++built;
    node.className = 'side-room';
    node.innerHTML = roomHtml(id);
    const q = (sel) => node.querySelector(sel);
    const room = {
      name, node, pane: q('.side-feed'), list: q('.message-list'), live: q('.live-runs'), older: q('.load-older-wrap'), pill: q('.jump-bottom-pill'),
      form: q('form'), box: q('textarea'), popup: q('.mention-popup'), bar: q('.notify-bar'), banner: q('.reply-banner'),
      messages: [], stale: true, loaded: false, busy: false, request: 0, frame: 0, end: -9, below: 0, fresh: false, answer: 0, replyTo: null, files: new Set(), roster: null, reachability: null,
    };
    label(room);
    rooms.set(name, room);
    room.box.value = getChannelDraft(state.drafts, name, state.workspaceId);
    for (const part of [room.pane, room.list, room.live]) { roomOfNode.set(part, room); sizes?.observe(part); }
    room.pane.addEventListener('scroll', () => {
      if (endOf(room.pane) - room.pane.scrollTop <= 2) { room.end = room.pane.scrollTop; reachedEnd(room); }
      room.pane.classList.toggle('is-following', follows(room));
    }, { passive: true });
    routes.bind(room);
    return room;
  }

  function label(room) {
    const name = `#${ctx.label(room.name)}`;
    room.node.dataset.sideRoom = room.name;
    room.node.setAttribute('aria-label', name);
    room.box.placeholder = t('Message #{room}', { room: ctx.label(room.name) });
    room.box.setAttribute('aria-label', room.box.placeholder);
  }

  function drop(room) {
    if (typing === room) stopTyping();
    if (state.editingIn === room.list.id) Object.assign(state, { editingIn: 'messageList', editingSeq: null });
    cancelAnimationFrame(room.frame);
    for (const part of [room.pane, room.list, room.live]) sizes?.unobserve(part);
    leaving.push({ channel: null, el: room.live });
    room.request++;
    room.node.remove();
    rooms.delete(room.name);
  }

  async function load(room, { older = false } = {}) {
    const request = ++room.request, first = !room.loaded;
    Object.assign(room, { stale: false, busy: true });
    const qs = new URLSearchParams({ channel: room.name, limit: '50', mark_read: 'false', workspace_id: state.workspaceId || 'default' });
    if (older) qs.set('before_seq', String(room.messages[0].seq));
    const res = await api(`/api/messages?${qs}`).catch((err) => ({ err }));
    if (request !== room.request) return;
    room.busy = false;
    if (res.err) { room.stale = true; return showToast(res.err.message, 'error'); }
    const messages = res.messages || [];
    if (older) {
      const height = room.pane.scrollHeight, top = room.pane.scrollTop;
      room.messages = [...messages, ...room.messages];
      paint(room);
      room.pane.scrollTop = top + room.pane.scrollHeight - height;
      settle(room, false);
    } else {
      room.messages = messages;
      room.loaded = true;
      paint(room, { stick: first });
    }
    if (older || first) room.older.classList.toggle('hidden', !res.has_more);
    ctx.remember(messages);
    if (first) { ctx.renderRuns(); typed(room, { quiet: true }); }
    if (watching(room)) reachedEnd(room);
    // Something came in while the answer was on its way.
    if (room.stale && visible) load(room);
  }

  const quiet = (room, m) => isQuiet(m, (seq) => room.messages.find((o) => o.seq === seq));
  function paint(room, { stick = false } = {}) {
    cancelAnimationFrame(room.frame);
    room.frame = 0;
    if (!room.loaded) return;
    const follow = stick || follows(room);
    const html = renderMessageFeed(room.messages.filter((m) => !quiet(room, m)), {
      ...ctx.renderState(), channel: room.name, messages: room.messages, search: '', kindFilter: 'all', pinnedOnly: false, mentionsOnly: false, unreadDividerSeq: null,
      editingSeq: state.editingIn === room.list.id ? state.editingSeq : null,
    });
    ctx.keepTyping(room.list, () => ctx.patchRows(room.list, html));
    settle(room, follow);
    paintHead(room);
  }
  const paintSoon = (room) => { room.frame ||= requestAnimationFrame(() => paint(room)); };

  // A column follows its end until somebody scrolls away from there, like the open room.
  const endOf = (pane) => pane.scrollHeight - pane.clientHeight;
  const follows = (room) => endOf(room.pane) - room.pane.scrollTop <= 2 || Math.abs(room.end - room.pane.scrollTop) <= 2;
  function settle(room, follow) {
    if (!room.pane.clientHeight) return;
    room.pane.classList.toggle('is-following', follow);
    if (follow) room.pane.scrollTop = endOf(room.pane);
    room.end = follow ? endOf(room.pane) : -9;
  }
  function reachedEnd(room) {
    room.below = 0;
    room.pill.classList.add('hidden');
    if (document.hidden || !room.loaded) return;
    const had = state.unreadByChannel[room.name];
    ctx.markRead(room.name);
    if (had) ctx.changed();
  }

  // ---------- What the hub reports ----------

  /** A new message. True when it lands in a column where somebody can read it, so it does not count as unread. */
  function message(msg) {
    const byAi = msg.sender !== state.currentSender && msg.sender !== state.publicConfig.defaultHuman && msg.sender !== 'system';
    const room = rooms.get(msg.channel);
    if (!room) {
      if (msg.channel === main.name || main.name === 'all') {
        Object.assign(main, { fresh: byAi && !$('mainRoom').contains(document.activeElement), answer: byAi && msg.seq });
        requestAnimationFrame(paintHeads);
      }
      return false;
    }
    if (!visible || room.busy || !room.loaded) { room.stale = true; return false; }
    if (room.messages.some((m) => m.seq === msg.seq)) return true;
    if (msg.meta?.blind_round_id) load(room); // the answers of a round are sealed together
    const parent = msg.reply_to && room.messages.find((m) => m.seq === msg.reply_to);
    if (parent) parent.reply_count = (parent.reply_count || 0) + 1;
    room.messages.push(msg);
    Object.assign(room, { fresh: byAi && !room.node.contains(document.activeElement), answer: byAi && msg.seq });
    const seen = watching(room);
    if (seen) {
      if (room.messages.length > 200) { room.messages.splice(0, 100); room.older.classList.remove('hidden'); }
      ctx.markRead(room.name);
    } else if (!follows(room) && !quiet(room, msg)) {
      room.below++;
      room.pill.lastElementChild.textContent = tn(room.below, '{n} new message', '{n} new messages');
      room.pill.classList.remove('hidden');
    }
    paintSoon(room);
    return seen;
  }

  function updated(msg) {
    const room = rooms.get(msg.channel);
    if (!room) return requestAnimationFrame(paintHeads);
    if (!visible || room.busy) { room.stale = true; return; }
    const at = room.messages.findIndex((m) => m.seq === msg.seq);
    if (at < 0) return;
    room.messages[at] = msg;
    paintSoon(room);
  }

  function deleted(seq, channel) {
    const room = rooms.get(channel);
    if (!room) return requestAnimationFrame(paintHeads);
    if (room.busy) room.stale = true;
    const gone = room.messages.find((m) => m.seq === seq), parent = room.messages.find((m) => m.seq === gone?.reply_to);
    if (parent?.reply_count) parent.reply_count--;
    room.messages = room.messages.filter((m) => m.seq !== seq);
    if (room.replyTo === seq) reply(room, null);
    if (visible) paintSoon(room);
  }

  /** Loads again: one room, or every room the test says yes to. */
  function refresh(which = () => true) {
    for (const room of rooms.values()) {
      if (typeof which === 'string' ? room.name !== which : !which(room)) continue;
      room.stale = true;
      if (visible && !room.busy) load(room);
    }
  }

  function renamed(from, to) {
    // The new list of rooms comes a moment later. Until then the column would look closed.
    const channel = state.channels.find((c) => c.name === from), room = rooms.get(from);
    if (channel) channel.name = to;
    if (main.name === from) main.name = to;
    names = names.map((name) => (name === from ? to : name));
    if (room) {
      rooms.delete(from);
      rooms.set(to, Object.assign(room, { name: to, stale: true }));
    }
    save();
    draw();
  }

  function forget(name) {
    if (main.name === name) main.name = '';
    if (!names.includes(name)) return;
    names = names.filter((n) => n !== name);
    save();
    draw();
  }

  // ---------- The head: who works here, who waits, who answered ----------

  const nameOf = (id) => state.agents.find((a) => a.id === id)?.display_name || `@${id}`;
  function paintHead(room) {
    const isMain = room === main, head = isMain ? $('mainRoomHead') : room.node.firstElementChild;
    const here = (r) => (room.name === 'all' || r.channel === room.name);
    const snap = ctx.runs();
    const now = roomStatus({
      messages: isMain ? state.messages : room.messages, runs: snap.liveRuns.filter(here), failed: snap.failedRuns.filter(here),
      human: state.publicConfig.defaultHuman || 'human', me: state.currentSender, owner: !ctx.isTeammate(), fresh: room.fresh, nameOf,
    });
    const was = room.shown;
    if (was && was.kind === now.kind && was.agent === now.agent && was.text === now.text && was.seq === now.seq && was.title === ctx.label(room.name)) return;
    room.shown = { ...now, title: ctx.label(room.name) };
    const title = room.name === 'all' ? t('All rooms') : `#${ctx.label(room.name)}`;
    const ring = head.firstElementChild;
    ring.className = `call-ring room-ring ${agentHueClass(now.agent || 'system')}${{ waits: ' is-waiting', works: ' is-working', answered: ' is-answered' }[now.kind] || ''}`;
    // The ring fills the moment the AI answers.
    if (now.seq && now.seq === room.answer && was?.seq !== now.seq) ring.classList.add('just-answered');
    head.querySelector('.room-name').textContent = title;
    head.querySelector('[data-room-pick]').title = t('Show another room here');
    const status = head.querySelector('.room-status');
    status.textContent = status.title = now.text;
    status.className = `room-status${now.kind ? ` is-${now.kind}` : ''}`;
    const shut = head.querySelector('[data-room-close]');
    shut.title = t('Close');
    shut.setAttribute('aria-label', t('Close {room}', { room: title }));
    if (!isMain) label(room);
  }
  function paintHeads() {
    if (!visible) return;
    paintHead(main);
    for (const room of rooms.values()) paintHead(room);
  }
  /** Runs report many times a second. The heads are cheap; the lines under the messages can wait a moment. */
  function runsChanged() {
    if (!visible) return;
    paintHeads();
    wakeTimer ||= setTimeout(() => {
      wakeTimer = 0;
      if (visible) for (const room of rooms.values()) ctx.paintWake(room.list, room.messages);
    }, 250);
  }
  const looked = (room) => { if (room?.fresh) { room.fresh = false; paintHead(room); } };

  // ---------- Writing ----------

  async function loadPeople(room) {
    const path = encodeURIComponent(room.name);
    try {
      Object.assign(room, await ctx.loadPeople(room.name, path));
      typed(room, { quiet: true });
    } catch { /* the line stays as it was */ }
  }

  function startTyping(room) {
    if (typing === room) return;
    typing = room;
    loadPeople(room);
  }
  function stopTyping() {
    ctx.closePopup();
    typing = null;
  }

  function typed(room, { quiet = false } = {}) {
    const { box } = room, text = box.value;
    box.rows = computeTextareaRows(text, { minRows: 1, maxRows: 6, charsPerLine: Math.max(20, Math.floor(box.clientWidth / 8)) });
    if (!quiet) ctx.saveDraft(room.name, text);
    const result = text.trim() && room.roster ? ctx.recipients(text, room) : null;
    const html = result ? renderNotifyBar(result, { uiMode: state.uiMode, owner: !ctx.isTeammate() }) + renderHearSwitch(result, state.sendLater[box.id]) : '';
    ctx.patchHtml(room.bar, html);
    room.bar.classList.toggle('hidden', !html || (typing === room && state.popupMode === 'mention'));
  }

  function reply(room, msg) {
    room.replyTo = msg ? Number(msg.seq) : null;
    room.banner.classList.toggle('hidden', !msg);
    if (!msg) return;
    room.banner.firstElementChild.textContent = t('Replying to #{seq} ({name})', { seq: msg.seq, name: `@${msg.sender}` });
    room.box.focus();
  }

  async function send(room = typing) {
    const text = room?.box.value, body = text?.trim();
    if (!body || room.sending) return;
    room.sending = true;
    ctx.closePopup();
    try {
      const line = body.startsWith('/') ? ctx.readSlash(body) : { body };
      if (line.parsed) { if (!(await ctx.runCommand(line.parsed, room.name))) return; }
      else await ctx.post(room, line.body);
      if (room.box.value === text) room.box.value = '';
      delete state.sendLater[room.box.id];
      room.files.clear();
      reply(room, null);
      typed(room);
      if (line.parsed) return;
      settle(room, true);
      reachedEnd(room);
      setTimeout(runsChanged, 6200); // an AI that did not wake by then gets a button
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      room.sending = false;
    }
  }

  function focus(name) {
    if (!visible || !rooms.has(name)) return false;
    rooms.get(name).box.focus();
    return true;
  }

  // ---------- Menus ----------

  const roomItem = (c, { role, checked, disabled = false }) => `<button type="button" role="${role}" class="room-item" data-room-item="${escHtml(c.name)}" aria-checked="${checked}"${disabled ? ' disabled' : ''}>${iconSvg('check')}<span>#${escHtml(ctx.label(c))}</span></button>`;

  function drawChoices() {
    const shown = new Set([state.channel, ...names]), full = names.length >= MAX_ROOMS - 1;
    const focused = document.activeElement?.dataset.roomItem;
    const items = ctx.openRooms().map((c) => roomItem(c, { role: 'menuitemcheckbox', checked: shown.has(c.name), disabled: c.name === state.channel || (full && !shown.has(c.name)) }));
    menu.el.innerHTML = `${items.join('')}<div class="channel-menu-sep" role="separator"></div><button type="button" role="menuitem" data-new-room>${t('New room…')}</button>`;
    if (focused) [...menu.el.querySelectorAll('[data-room-item]')].find((b) => b.dataset.roomItem === focused)?.focus();
  }
  function openChoices(anchor) {
    menu.at = '';
    drawChoices();
    menu.open(anchor, t('Rooms side by side'), { alignEnd: true });
  }
  function openPicker(button) {
    const at = roomOf(button)?.name || state.channel;
    menu.at = at;
    menu.el.innerHTML = ctx.openRooms().map((c) => roomItem(c, { role: 'menuitemradio', checked: c.name === at })).join('');
    menu.open(button, t('Show another room here'));
  }

  // ---------- Width of the first room ----------

  const across = () => (layout === 'cols' ? names.length + 1 : 2);
  function sizeFirst() {
    const grip = $('roomGrip'), width = stage().clientWidth, rest = across() - 1;
    const part = visible && share ? Math.min(1 - (rest * MIN_WIDTH) / width, Math.max(MIN_WIDTH / width, share)) : 0;
    const own = part > 0 && part < 1 && layout !== 'rows' ? `minmax(0, ${((part * rest) / (1 - part)).toFixed(4)}fr)` : '';
    stage().style.gridTemplateColumns = own && layout !== 'cols' ? `${own} minmax(0, 1fr)` : own;
    grip.setAttribute('aria-valuenow', String(Math.round((part || 1 / across()) * 100)));
  }
  function setShare(next, { keep = true } = {}) {
    share = next && Math.min(0.8, Math.max(0.15, next));
    sizeFirst();
    if (keep) save();
  }

  // ---------- Start ----------

  function start(given) {
    routes = given;
    menu = createActionMenu();
    const head = $('mainRoomHead');
    head.innerHTML = headHtml;
    if (typeof ResizeObserver === 'function') {
      sizes = new ResizeObserver((entries) => {
        for (const room of new Set(entries.map((e) => roomOfNode.get(e.target)))) if (room) settle(room, follows(room));
      });
      new ResizeObserver(() => { if (names.length) draw(); }).observe(stage().parentElement);
    }

    stage().addEventListener('click', (e) => {
      const at = (sel) => e.target.closest(sel);
      if (at('[data-room-pick]')) openPicker(at('[data-room-pick]'));
      else if (at('[data-room-close]')) close(roomOf(e.target)?.name || state.channel);
      else if (at('[data-to-end]')) { settle(roomOf(e.target), true); reachedEnd(roomOf(e.target)); }
      else if (at('[data-older]')) load(roomOf(e.target), { older: true });
      else if (at('[data-no-reply]')) { const room = roomOf(e.target); reply(room, null); room.box.focus(); }
    });
    menu.el.addEventListener('click', (e) => {
      const name = e.target.closest('[data-room-item]')?.dataset.roomItem;
      if (e.target.closest('[data-new-room]')) return ctx.newRoom();
      if (!name) return;
      if (menu.at) return pick(menu.at, name);
      if (names.includes(name)) close(name);
      else open(name);
      drawChoices();
    });
    $('sideRoomsBtn').addEventListener('click', (e) => openChoices(e.currentTarget));

    for (const ev of ['pointerdown', 'focusin']) stage().addEventListener(ev, (e) => looked(roomOf(e.target) || (e.target.closest('#mainRoom') ? main : null)));
    const sides = $('sideRooms');
    sides.addEventListener('focusin', (e) => { const room = roomOf(e.target); if (e.target === room?.box) startTyping(room); });
    sides.addEventListener('focusout', (e) => { if (e.target === typing?.box) stopTyping(); });
    sides.addEventListener('input', (e) => {
      const room = roomOf(e.target);
      if (e.target !== room?.box) return;
      startTyping(room);
      state.mentionIdx = 0;
      ctx.suggest();
      typed(room);
    });
    sides.addEventListener('submit', (e) => { e.preventDefault(); send(roomOf(e.target)); });
    document.addEventListener('visibilitychange', () => { for (const room of rooms.values()) if (watching(room)) reachedEnd(room); });

    const grip = $('roomGrip');
    grip.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); grip.setPointerCapture(e.pointerId); } });
    grip.addEventListener('pointermove', (e) => {
      if (!grip.hasPointerCapture(e.pointerId)) return;
      const box = stage().getBoundingClientRect();
      setShare((e.clientX - box.left) / box.width, { keep: false });
    });
    grip.addEventListener('lostpointercapture', save);
    grip.addEventListener('dblclick', () => setShare(0));
    grip.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -3, ArrowRight: 3 }[e.key];
      if (!step) return;
      e.preventDefault();
      setShare((Number(grip.getAttribute('aria-valuenow')) + step) / 100);
    });

    // A room dragged from the list onto the chat opens there.
    const list = $('channelList');
    const place = (on) => stage().classList.toggle('is-room-target', on);
    list.addEventListener('pointerover', (e) => {
      const row = e.target.closest('.channel-row');
      if (row) row.draggable = row.firstElementChild.draggable = mayShow() && !row.classList.contains('archived');
    });
    list.addEventListener('dragstart', (e) => {
      dragged = e.target.closest?.('.channel-row')?.querySelector('[data-ch]')?.dataset.ch || '';
      if (!dragged) return;
      e.dataTransfer.setData('application/x-ahub-room', dragged);
      e.dataTransfer.effectAllowed = 'copy';
    });
    list.addEventListener('dragend', () => { dragged = ''; place(false); });
    stage().addEventListener('dragover', (e) => {
      if (!dragged || dragged === state.channel) return;
      e.preventDefault();
      place(true);
    });
    stage().addEventListener('dragleave', (e) => { if (!stage().contains(e.relatedTarget)) place(false); });
    stage().addEventListener('drop', (e) => {
      if (!dragged) return;
      e.preventDefault();
      place(false);
      const full = names.length >= MAX_ROOMS - 1;
      if (open(dragged, { instead: full ? roomOf(e.target)?.name || names.at(-1) : '' })) focus(dragged);
    });
  }

  return {
    start, sync, open, close, focus, message, updated, shows: (name) => Boolean(rooms.get(name) && watching(rooms.get(name))), deleted, refresh, renamed, forget, runsChanged, send, typed, reply, loadPeople, openChoices,
    get typing() { return typing; },
    get available() { return mayShow(); },
    /** For the room's own menu. */
    menuItem(ch) {
      if (!mayShow() || ch.archived || ch.name === state.channel) return null;
      if (names.includes(ch.name)) return { id: 'close-beside', label: t('Close beside'), action: close };
      return names.length < MAX_ROOMS - 1 ? { id: 'open-beside', label: t('Open beside this room'), action: (name) => { if (open(name)) focus(name); } } : null;
    },
    roomOf,
    find: (seq) => [...rooms.values()].flatMap((room) => room.messages).find((m) => Number(m.seq) === Number(seq)),
    messagesOf: (name) => rooms.get(name)?.messages,
    /** Draws one column again, or all of them. False when `id` is not the feed of a column. */
    paint(id = '') {
      const hit = [...rooms.values()].filter((room) => !id || room.list.id === id);
      hit.forEach((room) => paint(room));
      return hit.length > 0;
    },
    /** Somebody unfolded code here and wants to read on from there. */
    hold() {
      const room = roomOf(document.activeElement);
      if (room) settle(room, false);
      return Boolean(room);
    },
    /** Shows a message where it stands: in the column of `from`, or in the column of that room. */
    jump(seq, { from = null, channel = '' } = {}) {
      const room = roomOf(from) || rooms.get(channel);
      if (!room) return false;
      if (state.view !== 'chat') ctx.showChat();
      if (!visible) return false;
      const row = room.list.querySelector(`[data-seq="${Number(seq)}"]`);
      if (row) ctx.flash(row);
      else ctx.openThread(seq);
      return true;
    },
    /** The rewound prompt of a room comes back as its draft. */
    showDraft(name) {
      const room = rooms.get(name);
      if (room) { room.box.value = getChannelDraft(state.drafts, name, state.workspaceId); typed(room, { quiet: true }); room.box.focus(); }
    },
    feeds: () => [...leaving.splice(0), ...(visible ? [...rooms.values()].map((room) => ({ channel: room.name, el: room.live })) : [])],
    panes: () => (visible ? [...rooms.values()].map((room) => room.pane) : []),
  };
}
