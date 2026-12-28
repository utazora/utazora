// Slack, Discord and GitHub on screen: how they are set up in Settings, who wrote from there, and what became of an answer.
import { escHtml } from './escape.js';
import { t } from './i18n.js';
import { iconSvg } from './icons.js';

const NAMES = { slack: 'Slack', discord: 'Discord', github: 'GitHub' };
const TONES = { connected: 'ok', connecting: 'wait', retrying: 'wait', wrong_token: 'bad', missing_permission: 'bad', failed: 'bad' };
const link = (url, cls, html) => `<a class="${cls}" href="${escHtml(url)}" target="_blank" rel="noopener noreferrer">${html}</a>`;
const web = (url) => /^https:\/\//.test(String(url || ''));
const button = (cls, act, label, off = false) => `<button type="button" class="${cls} btn-xs" ${act}${off ? ' disabled' : ''}>${label}</button>`;

function stateLabel(s) {
  if (s.state === 'connected') return s.service === 'github' ? t('Signed in as {name}', { name: s.login }) : s.service === 'discord' ? t('Connected as {name}', { name: s.team }) : t('Connected to {name}', { name: s.team || 'Slack' });
  if (s.state === 'wrong_token') return s.service === 'github' ? t('Not signed in') : t('Wrong token');
  return { connecting: t('Connecting…'), retrying: t('Trying again'), missing_permission: t('Missing permission'), failed: t('Refused') }[s.state] || (s.has_bot_token || s.places.length ? t('Off') : t('Not set up'));
}

const tokenField = (name, label, hint, saved) => `<label class="field-label"><span>${label}</span>
  <input class="field-input mono-input" type="password" name="${name}" autocomplete="new-password" placeholder="${saved ? t('Saved. Leave blank to keep it.') : hint}" /></label>`;

/** What has to be done over there, in the order in which their pages ask for it. */
function tokenSteps(s) {
  if (s.service === 'slack') {
    return `<ol class="outside-steps">
      <li>${link(s.setup_url, 'btn-secondary btn-xs', t('Create the Slack App'))} ${t('Pick your workspace and press Create.')}</li>
      <li>${t('Under Basic Information, make an app-level token with <code>connections:write</code>.')}${tokenField('app_token', t('App-level token'), 'xapp-…', s.has_app_token)}</li>
      <li>${t('Under Install App, install it and copy its token.')}${tokenField('bot_token', t('Bot token'), 'xoxb-…', s.has_bot_token)}</li>
    </ol>`;
  }
  return `<ol class="outside-steps">
    <li>${link('https://discord.com/developers/applications', 'btn-secondary btn-xs', t('Open Discord’s Bot Page'))} ${t('Make a new application and open Bot.')}</li>
    <li>${t('Switch on Message Content Intent.')}</li>
    <li>${t('Press Reset Token and copy it.')}${tokenField('bot_token', t('Bot token'), t('Paste it here'), s.has_bot_token)}</li>
  </ol>`;
}

const roomPicker = (name, rooms, picked, label = t('Room')) => `<select class="field-select compact" name="${escHtml(name)}" aria-label="${label}">${
  rooms.map((r) => `<option value="${escHtml(r.channel)}"${r.channel === picked ? ' selected' : ''}>${escHtml(r.label)}</option>`).join('')}</select>`;

const listRow = (main, act, problem = '') => `<li><span class="outside-row-main">${main}${problem ? ` <span class="outside-problem">${escHtml(problem)}</span>` : ''}</span>${act}</li>`;

function waitingRows(s, rooms, channel) {
  if (!s.waiting.length) return '';
  return `<h4>${t('Wrote to an AI')}</h4><ul class="outside-list">${s.waiting.map((w, i) => {
    const linked = s.places.some((p) => p.id === w.place);
    const known = s.people.some((p) => p.id === w.person);
    const what = linked || !known ? t('Allow') : t('Link');
    return listRow(t('<strong>{name}</strong> in #{room}', { name: escHtml(w.person_name || w.person), room: escHtml(w.place_name || w.place) }),
      `${linked ? '' : roomPicker(`room-${w.place}-${w.person}`, rooms, channel, t('Room for this channel'))}${button('btn-secondary', `data-outside-let-in="${i}"`, what)}`);
  }).join('')}</ul>`;
}

function chatLists(s, rooms, channel) {
  const label = (name) => rooms.find((r) => r.channel === name)?.label || name;
  const bot = s.service === 'slack' ? 'Utazora' : s.team || t('your bot');
  const start = s.places.length && s.people.length ? '' : s.service === 'slack'
    ? `<p class="outside-next">${t('In a Slack channel, type <code>/invite @{bot}</code>, then write <code>@{bot} claude hello</code>. You then show up here.', { bot: escHtml(bot) })}</p>`
    : `<p class="outside-next">${web(s.invite_url) ? `${link(s.invite_url, 'btn-secondary btn-xs', t('Invite the Bot'))} ` : ''}${t('Then write <code>@{bot} claude hello</code> in a channel. You then show up here.', { bot: escHtml(bot) })}</p>`;
  return `${start}${waitingRows(s, rooms, channel)}
    ${s.places.length ? `<h4>${t('Channels')}</h4><ul class="outside-list">${s.places.map((p) => listRow(`#${escHtml(p.name || p.id)} <span aria-hidden="true">→</span><span class="sr-only"> ${t('goes to')} </span> ${escHtml(label(p.channel))}`, button('btn-ghost-danger', `data-outside-drop="unlink" data-id="${escHtml(p.id)}" aria-label="${t('Remove {name}', { name: `#${escHtml(p.name || p.id)}` })}"`, t('Remove')), p.problem)).join('')}</ul>` : ''}
    ${s.people.length ? `<h4>${t('People')}</h4><ul class="outside-list">${s.people.map((p) => listRow(escHtml(p.name || p.id), button('btn-ghost-danger', `data-outside-drop="disallow" data-id="${escHtml(p.id)}" aria-label="${t('Remove {name}', { name: escHtml(p.name || p.id) })}"`, t('Remove')))).join('')}</ul>` : ''}
    <details class="outside-more" data-outside-more="${s.service}"><summary>${t('Add by ID')}</summary>
      <div class="outside-add"><input class="field-input compact mono-input" name="place" placeholder="${t('Channel ID')}" aria-label="${t('Channel ID')}" />${roomPicker('place-room', rooms, channel)}${button('btn-secondary', 'data-outside-add="link"', t('Add'))}</div>
      <div class="outside-add"><input class="field-input compact mono-input" name="person" placeholder="${s.service === 'slack' ? t('Member ID') : t('User ID')}" aria-label="${s.service === 'slack' ? t('Member ID') : t('User ID')}" />${button('btn-secondary', 'data-outside-add="allow"', t('Add'))}</div>
    </details>`;
}

function githubLists(s, rooms) {
  const free = rooms.filter((r) => r.repo && !s.places.some((p) => p.id === r.repo));
  const label = (name) => rooms.find((r) => r.channel === name)?.label || name;
  return `<h4>${t('Repositories')}</h4>
    ${s.places.length ? `<ul class="outside-list">${s.places.map((p) => listRow(`${escHtml(p.id)} <span aria-hidden="true">→</span><span class="sr-only"> ${t('goes to')} </span> ${escHtml(label(p.channel))}`, button('btn-ghost-danger', `data-outside-drop="unlink" data-id="${escHtml(p.id)}" aria-label="${t('Remove {name}', { name: escHtml(p.id) })}"`, t('Remove')), p.problem)).join('')}</ul>` : ''}
    ${free.length ? `<div class="outside-add">${roomPicker('repo-room', free.map((r) => ({ ...r, label: `${r.repo} → ${r.label}` })), '', t('Repository and room'))}${button('btn-secondary', 'data-outside-add="repo"', t('Add'))}</div>`
    : s.places.length ? '' : `<p class="outside-next">${t('No project here has a GitHub repository yet.')}</p>`}
    <h4>${t('People')}</h4>
    ${s.people.length ? `<ul class="outside-list">${s.people.map((p) => listRow(`@${escHtml(p.name || p.id)}`, button('btn-ghost-danger', `data-outside-drop="disallow" data-id="${escHtml(p.id)}" aria-label="${t('Remove {name}', { name: escHtml(p.name || p.id) })}"`, t('Remove')))).join('')}</ul>` : ''}
    <div class="outside-add"><input class="field-input compact mono-input" name="person" placeholder="${t('GitHub user name')}" aria-label="${t('GitHub user name')}" />${button('btn-secondary', 'data-outside-add="allow"', t('Add'))}</div>
    <p class="outside-next">${t('They write <code>/{word} claude</code> in an issue or a comment, or add the label <code>{word} claude</code>. It counts only if they may change the repository.', { word: escHtml(s.word) })}</p>
    <div class="outside-add"><label class="outside-word"><span>${t('Word')}</span><input class="field-input compact mono-input" name="word" value="${escHtml(s.word)}" maxlength="24" /></label>${button('btn-secondary', 'data-outside-add="word"', t('Save'))}</div>
    <label class="check-row"><input type="checkbox" class="switch" data-outside-auto="1"${s.auto_send ? ' checked' : ''} /><span>${t('Send answers to GitHub without asking me')}</span></label>`;
}

function serviceRow(s, { rooms, channel, open, busy, result }) {
  const github = s.service === 'github';
  const ready = github || (s.has_bot_token && (s.service !== 'slack' || s.has_app_token));
  const asks = !ready || (s.state === 'wrong_token' && !github);
  const said = result?.detail || s.detail;
  const tone = result ? (result.ok ? 'ok' : 'bad') : TONES[s.state] === 'bad' ? 'bad' : '';
  return `<details class="outside-service" data-outside-service="${s.service}"${open ? ' open' : ''}>
    <summary><strong>${NAMES[s.service]}</strong><span class="outside-state is-${TONES[s.state] || 'off'}">${escHtml(stateLabel(s))}</span></summary>
    <form class="outside-body" data-outside-form="${s.service}" autocomplete="off">
      ${asks ? tokenSteps(s) : github ? githubLists(s, rooms) : chatLists(s, rooms, channel)}
      <p class="test-result ${tone}" role="status">${escHtml(said || '')}</p>
      <div class="form-actions">
        ${!github && (s.has_bot_token || s.has_app_token) ? button('btn-ghost-danger', 'data-outside-forget="1"', t('Remove Token'), busy) : ''}
        <span class="flex-1"></span>
        ${button('btn-secondary', 'data-outside-test="1"', busy === 'test' ? t('Testing…') : t('Test'), busy)}
        ${s.enabled && !asks ? button('btn-secondary', 'data-outside-power="off"', t('Turn Off'), busy) : `<button type="submit" class="btn-primary btn-xs"${busy ? ' disabled' : ''}>${asks ? t('Connect') : t('Turn On')}</button>`}
      </div>
    </form>
  </details>`;
}

export function renderOutsideCard({ services = [], rooms = [], channel = '', open = new Set(), busy = {}, results = {} } = {}) {
  if (!services.length) return '';
  return `<section class="settings-card outside-card" aria-labelledby="outsideTitle">
    <div class="settings-card-head"><div><h3 id="outsideTitle">${t('Slack, Discord and GitHub')}</h3><p class="mono-meta">${t('People you allow can ask an AI from there. Its answer goes back to the same thread.')}</p></div></div>
    ${services.map((s) => serviceRow(s, { rooms, channel, open: open.has(s.service), busy: busy[s.service] || '', result: results[s.service] })).join('')}
  </section>`;
}

/** The part of Settings that belongs to this card: what it holds, and what its buttons do. */
export function createOutsideSettings({ api, putJson, postJson, redraw, notify, currentRoom }) {
  const held = { services: [], rooms: [], open: new Set(), busy: {}, results: {} };
  // The live update can arrive before the answer to the request that caused it, so the newer one wins.
  const take = (list) => { held.services = held.services.map((x) => list.find((s) => s.service === x.service && s.revision >= x.revision) || x); };

  async function run(service, kind, work) {
    held.busy[service] = kind;
    delete held.results[service];
    redraw();
    try { await work(); } catch (err) { held.results[service] = { ok: false, detail: err.message }; } finally { delete held.busy[service]; redraw(); }
  }
  /** `form` is emptied first, so that what was just saved is not kept as an unsaved draft. */
  const save = (service, body, form = null, said = '') => run(service, 'save', async () => {
    const { service: s } = await putJson(`/api/outside/${service}`, body);
    if (form?.isConnected) form.reset();
    document.querySelector(`[data-outside-form="${service}"]`)?.reset();
    take([s]);
    if (said) held.results[service] = { ok: true, detail: said };
  });
  const tokensIn = (form) => Object.fromEntries(['bot_token', 'app_token'].map((n) => [n, form.elements.namedItem(n)?.value.trim()]).filter(([, v]) => v));
  const on = (fn) => (el) => { const form = el.closest('[data-outside-form]'); return fn(form.dataset.outsideForm, form, el); };
  const value = (form, name) => form.elements.namedItem(name)?.value.trim() || '';

  return {
    held,
    render: () => renderOutsideCard({ ...held, channel: currentRoom() }),
    async load() {
      const res = await api('/api/outside').catch(() => null);
      if (res?.services) Object.assign(held, { services: res.services, rooms: res.rooms });
    },
    update(services) { if (held.services.length && Array.isArray(services)) { take(services); redraw(); } },
    toggle(e) { const s = e.target.dataset?.outsideService; if (s) held.open[e.target.open ? 'add' : 'delete'](s); },
    submit(form) { const s = form.dataset.outsideForm; return save(s, { ...tokensIn(form), enabled: true }, form); },
    change(el) { return save(el.closest('[data-outside-form]').dataset.outsideForm, { auto_send: el.checked }); },
    routes: {
      '[data-outside-test]': on((s, form) => run(s, 'test', async () => { held.results[s] = await postJson(`/api/outside/${s}/test`, tokensIn(form)); })),
      '[data-outside-power]': on((s) => save(s, { enabled: false })),
      '[data-outside-forget]': on((s, form) => save(s, { clear_tokens: true }, form).then(() => notify(t('The {name} token is removed', { name: NAMES[s] })))),
      '[data-outside-drop]': on((s, _form, el) => save(s, { [el.dataset.outsideDrop]: el.dataset.id })),
      '[data-outside-let-in]': on((s, form, el) => {
        const w = held.services.find((x) => x.service === s)?.waiting[Number(el.dataset.outsideLetIn)];
        if (!w) return null;
        const room = value(form, `room-${w.place}-${w.person}`);
        return save(s, { allow: w.person, ...(room ? { link: { place: w.place, channel: room } } : {}) }, null, t('{name} can ask an AI from now on. The first message has to be written again.', { name: w.person_name || w.person }));
      }),
      '[data-outside-add]': on((s, form, el) => save(s, {
        link: { link: { place: value(form, 'place'), channel: value(form, 'place-room') } },
        repo: { link: { channel: value(form, 'repo-room') } },
        allow: { allow: value(form, 'person') },
        word: { word: value(form, 'word') },
      }[el.dataset.outsideAdd])),
    },
  };
}

// ---------------- In the chat ----------------

/** `@claude`, or "Slack" for the one name that everybody on Slack shares in the room. */
export const senderHandle = (id) => NAMES[/^from-(slack|discord|github)$/.exec(id)?.[1]] || `@${id}`;

/** Who wrote it, and where. The place opens the original. */
export function outsideIdentity(m) {
  const o = m.meta?.outside;
  if (!o || !NAMES[o.service]) return '';
  const place = `${NAMES[o.service]}${o.place ? ` · ${escHtml(o.place)}` : ''}`;
  return `<span class="msg-display">${escHtml(o.person)}</span>${web(o.url) ? link(o.url, 'outside-from', place) : `<span class="outside-from">${place}</span>`}`;
}

/** Under an AI's answer to somebody outside: whether it went there, or the owner's choice to send it. */
export function renderAnswerState(m, { owner = true, seal = '', nowMs = Date.now() } = {}) {
  const a = m.meta?.outside_answer;
  const name = NAMES[a?.service];
  if (!name || m.deleted_at) return '';
  const seq = Number(m.seq);
  const act = (cls, action, label) => button(cls, `data-outside-answer="${seq}" data-outside-action="${action}" data-seen="${escHtml(m.edited_at || '')}"`, label);
  const bar = (cls, html) => `<div class="outside-answer ${cls}" role="group" aria-label="${t('Answer to {name}', { name })}">${html}</div>`;
  if (a.state === 'waiting') return bar('is-waiting', owner ? `${act('btn-primary', 'send', t('Send to {name}', { name }))}${act('btn-secondary', 'dismiss', t('Keep Here'))}` : `<span>${t('Not sent to {name} yet', { name })}</span>`);
  if (a.state === 'failed') return bar('is-failed', `<span class="outside-problem">${t('Not sent to {name}.', { name })} ${escHtml(a.error ? `${a.error.replace(/\.$/, '')}.` : '')}</span>${owner ? act('btn-secondary', 'send', t('Try Again')) : ''}`);
  if (a.state === 'queued') return bar('', `<span>${t('Sending to {name}…', { name })}</span>`);
  if (a.state !== 'sent') return '';
  const fresh = Math.abs(nowMs - Date.parse(a.at)) < 4000;
  const said = t('Sent to {name}', { name });
  return bar(`is-sent${fresh ? ' is-fresh' : ''}`, `${a.approved !== undefined ? seal : iconSvg('check')}${web(a.url) ? link(a.url, 'outside-from', said) : `<span>${said}</span>`}`);
}
