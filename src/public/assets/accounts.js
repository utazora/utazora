// More than one account of the same AI: its rows in the list of AIs, the form that adds one, and what is known of one.
// The rules are on the server (src/accounts.mjs). Only whoever sits at this computer gets here.
import { addAccount, enterAccount, getAccounts, getAiSetup, removeAccount } from './api.js';
import { t } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml } from './markdown.js';
import { renderPlanLines } from './plan-limits.js';

const OTHER_FOLDER = '*'; // "Another folder" in a list of folders
const button = (cls, attrs, text) => `<button type="button" class="${cls}" ${attrs}>${escHtml(text)}</button>`;

/** The AIs on this computer that can have a second account. */
export const accountApps = (aiSetup) => (Array.isArray(aiSetup) ? aiSetup : []).filter((ai) => ai.found && ai.accounts);

/** Which account an AI uses, where its name does not say it already. */
export function accountMark(agent) {
  const account = agent?.metadata?.account;
  if (!account || String(agent.display_name || '').toLowerCase().includes(String(account).toLowerCase())) return '';
  return `<span class="tag-pill account-mark" title="${escHtml(t('Uses your {name} account', { name: account }))}">${escHtml(account)}</span>`;
}

/** Names people give their accounts, without the ones this AI has already. */
const freeNames = (accounts, of) => [t('Work'), t('Private')].filter((name) => !accounts.some((a) => a.of === of && a.name.toLowerCase() === name.toLowerCase()));

const folderFields = (folders, of, usesFolder) => {
  const own = folders.filter((f) => f.of === of);
  return `<div id="accountFolders" class="account-folders"${usesFolder ? '' : ' hidden'}>
    ${own.length ? `<label class="field-label"><span>${t('Folder')}</span><select id="accountFolder" class="field-select">${own.map((f) => `<option value="${escHtml(f.folder)}" data-name="${escHtml(f.name)}">${escHtml(f.folder)}</option>`).join('')}<option value="${OTHER_FOLDER}">${t('Another folder…')}</option></select></label>` : ''}
    <label class="field-label" id="accountPathWrap"${own.length ? ' hidden' : ''}><span>${t('Path of the folder')}</span><input id="accountPath" class="field-input mono-input" type="text" maxlength="500" autocomplete="off" autocapitalize="off" spellcheck="false" /></label>
  </div>`;
};

export function renderAccountForm({ apps, accounts = [], folders = [] }, { of = apps[0]?.id, usesFolder = false } = {}) {
  const choice = apps.length < 2 ? ''
    : `<fieldset class="account-apps"><legend class="sr-only">${t('Which AI')}</legend>${apps.map((ai) => `<label><input type="radio" name="accountOf" value="${escHtml(ai.id)}"${ai.id === of ? ' checked' : ''} /><span>${iconSvg(`ai-${ai.id}`)}${escHtml(ai.name)}</span></label>`).join('')}</fieldset>`;
  return `<form id="accountForm" class="connect-detail-card account-panel" aria-labelledby="accountTitle" novalidate>
    <h3 id="accountTitle">${t('Add another account')}</h3>
    ${choice}
    <div class="account-name-row">
      <label class="field-label"><span>${t('Name')}</span><input id="accountName" class="field-input" type="text" maxlength="80" autocomplete="off" /></label>
      <span class="account-names">${freeNames(accounts, of).map((name) => button('pill-filter', `data-account-name="${escHtml(name)}"`, name)).join('')}</span>
    </div>
    ${folderFields(folders, of, usesFolder)}
    <p id="accountError" class="form-error" role="alert"></p>
    <div class="account-foot">
      ${button('account-link', `data-account-folder="1" aria-expanded="${usesFolder}" aria-controls="accountFolders"`, usesFolder ? t('Make a new folder instead') : t('Use a folder I already have'))}
      <span>${button('btn-secondary btn-sm', 'data-account-close="1"', t('Cancel'))}<button type="submit" class="btn-primary btn-sm">${usesFolder ? t('Add account') : t('Sign in')}</button></span>
    </div>
  </form>`;
}

/** One account: what is left of its plan, where its folder is, and the way out. */
export function renderAccountDetails(account, managed = {}, { removing = false, deleteFolder = false, busy = false, error = '' } = {}) {
  const label = escHtml(account.label);
  const plans = renderPlanLines(account.used_by.slice(0, 1), managed);
  const handles = account.used_by.map((id) => `@${escHtml(id)}`).join(', ');
  const leaving = handles ? t('{names} leaves the room. What it wrote stays.', { names: handles }) : '';
  const stays = account.made ? t('Its folder stays too, so you can add the account again.') : t('Its folder stays where it is.');
  const ask = `<div class="account-remove" role="group" aria-label="${escHtml(t('Remove {name}?', { name: account.label }))}">
      <p>${[leaving, deleteFolder ? '' : stays].filter(Boolean).join(' ')}</p>
      ${account.made ? `<label class="account-check"><input type="checkbox" id="accountDeleteFolder"${deleteFolder ? ' checked' : ''}${busy ? ' disabled' : ''} /><span>${t('Delete the folder as well, with its sign-in, settings and past chats')}</span></label>` : ''}
      <p class="form-error" role="alert">${escHtml(error)}</p>
      <div class="account-foot"><span></span><span>
        <button type="button" class="btn-secondary btn-sm" id="accountKeep" data-account-keep="1"${busy ? ' disabled' : ''}>${t('Cancel')}</button>
        <button type="button" class="btn-danger btn-sm" id="accountRemoveNow" data-account-remove-now="1"${busy ? ' disabled' : ''}>${busy ? t('Removing…') : deleteFolder ? t('Remove and delete') : t('Remove account')}</button>
      </span></div>
    </div>`;
  return `<section class="connect-detail-card account-panel" aria-labelledby="accountTitle">
    <h3 id="accountTitle">${removing ? escHtml(t('Remove {name}?', { name: account.label })) : label}</h3>
    ${removing ? ask : `${plans ? `<div class="account-plan">${plans}</div>` : ''}
    <dl class="account-facts"><dt>${t('Folder')}</dt><dd><code>${escHtml(account.folder)}</code></dd></dl>
    <div class="account-foot"><button type="button" class="btn-ghost-danger btn-sm" id="accountRemove" data-account-remove="1">${t('Remove account')}</button></div>`}
  </section>`;
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const RISE_MS = 1600;

/** Once, when a new account is signed in: its dot comes up as the red sun, one ring goes out, and it settles. */
export function sunrise(box, aiSetup) {
  if (reducedMotion()) return;
  for (const ai of aiSetup || []) {
    const since = Date.now() - (ai.of && ai.job?.state === 'done' ? ai.job.endedAt : 0);
    const dot = since >= 0 && since < RISE_MS && box.querySelector(`[data-ai-row="${CSS.escape(ai.id)}"] .app-status-dot`);
    if (!dot?.animate) continue;
    // The list is painted again while it runs. Then it goes on where it was.
    dot.animate([
      { transform: 'translateY(9px) scale(.5)', opacity: 0, background: 'var(--accent)', boxShadow: '0 0 0 0 var(--accent)' },
      { transform: 'translateY(0) scale(1.7)', opacity: 1, background: 'var(--accent)', boxShadow: '0 0 0 0 var(--accent)', offset: 0.45, easing: 'ease-out' },
      { transform: 'scale(1.5)', background: 'var(--accent)', boxShadow: '0 0 0 7px transparent', offset: 0.8 },
      { transform: 'scale(1)' },
    ], { duration: RISE_MS, easing: 'cubic-bezier(.2, .8, .3, 1)' }).currentTime = since;
  }
}

/**
 * The place below the list of AIs, while it shows an account or the form for a new one.
 * `status()`: what is known of this computer. `managed()`: the AIs that run here. `took(accounts, ais)`: takes the new
 * state. `repaint()`: draws the list and this place again. `workspace()`: the project a new AI comes into.
 */
export function createAccountPanel({ box, status, managed, took, repaint, workspace, notify }) {
  let ui = {}; // { add: true, of, usesFolder } or { open: id, removing, deleteFolder, busy, error }
  let known = { folders: [] };
  let painted = '';
  const $ = (id) => box.querySelector(`#${id}`);
  const accounts = () => status()?.accounts || [];
  const focusAdd = () => document.querySelector('#connectFound [data-account-add]')?.focus();
  const show = (next) => { ui = next; painted = ''; repaint(); };

  function paint() {
    if (ui.open && !accounts().some((a) => a.id === ui.open)) ui = {};
    if (!ui.add && !ui.open) { painted = ''; return false; }
    // What a person types in the form stays: it is only drawn when its own choices change.
    if (ui.add && painted) return true;
    const html = ui.add ? renderAccountForm({ apps: accountApps(status()?.aiSetup), accounts: accounts(), folders: known.folders }, ui)
      : renderAccountDetails(accounts().find((a) => a.id === ui.open), managed(), ui);
    if (html === painted && box.firstElementChild) return true;
    const focused = box.contains(document.activeElement) ? document.activeElement.id : '';
    painted = html;
    box.innerHTML = html;
    if (focused) $(focused)?.focus();
    return true;
  }

  /** Draws the form again with other choices, and keeps the name that is in it. */
  function change(next) {
    const [name, path] = [$('accountName')?.value || '', $('accountPath')?.value || ''];
    show({ ...ui, ...next });
    $('accountName').value = name;
    $('accountPath').value = path;
    if (ui.usesFolder) offerName();
  }

  /** The name of a folder that is there already is a good name for its account. */
  function offerName() {
    const picked = $('accountFolder')?.selectedOptions[0];
    if (picked?.dataset.name && !$('accountName').value) $('accountName').value = picked.dataset.name;
    $('accountPathWrap').hidden = Boolean(picked) && picked.value !== OTHER_FOLDER;
  }

  async function submit(form) {
    const send = form.querySelector('[type="submit"]');
    if (send.disabled) return;
    const picked = $('accountFolder')?.value;
    const folder = !ui.usesFolder ? '' : picked && picked !== OTHER_FOLDER ? picked : $('accountPath').value.trim();
    const wrong = !$('accountName').value.trim() ? ['accountName', t('Give the account a name, such as Work')]
      : ui.usesFolder && !folder ? ['accountPath', t('Write the full path of a folder on this computer')] : null;
    $('accountError').textContent = wrong ? wrong[1] : '';
    if (wrong) return $(wrong[0]).focus();
    send.disabled = true;
    try {
      const res = await addAccount({ provider: ui.of, name: $('accountName').value, folder, workspace_id: workspace() });
      const { ais } = await getAiSetup();
      ui = {};
      took(res.accounts, ais);
      document.querySelector(`#connectFound [data-ai-row="${CSS.escape(res.id)}"] button`)?.focus();
    } catch (err) {
      if (!$('accountError')) return;
      $('accountError').textContent = err?.message || t('The account was not added.');
      send.disabled = false;
      $('accountName').focus();
    }
  }

  async function removeNow() {
    const account = accounts().find((a) => a.id === ui.open);
    if (!account || ui.busy) return;
    const deleteFolder = Boolean(ui.deleteFolder);
    show({ ...ui, busy: true, error: '' });
    try {
      const res = await removeAccount(account.id, deleteFolder);
      ui = {};
      took(res.accounts, (await getAiSetup()).ais);
      focusAdd();
      notify(deleteFolder ? t('{name} is removed and its folder is deleted', { name: account.label }) : t('{name} is removed', { name: account.label }), 'success');
    } catch (err) {
      show({ ...ui, busy: false, error: err?.message || t('The account was not removed.') });
    }
  }

  box.addEventListener('submit', (e) => { if (e.target.id === 'accountForm') { e.preventDefault(); submit(e.target); } });
  box.addEventListener('change', (e) => {
    if (e.target.name === 'accountOf') change({ of: e.target.value });
    else if (e.target.id === 'accountFolder') { offerName(); if (!$('accountPathWrap').hidden) $('accountPath').focus(); }
    else if (e.target.id === 'accountDeleteFolder') show({ ...ui, deleteFolder: e.target.checked });
  });
  box.addEventListener('click', (e) => {
    const pressed = e.target.closest('button');
    if (!pressed) return;
    const { accountName, accountFolder, accountClose, accountRemove, accountKeep, accountRemoveNow } = pressed.dataset;
    if (accountName) { $('accountName').value = accountName; $('accountName').focus(); }
    else if (accountFolder) { change({ usesFolder: !ui.usesFolder }); (ui.usesFolder ? $('accountFolder') || $('accountPath') : $('accountName')).focus(); }
    else if (accountClose) { show({}); focusAdd(); }
    else if (accountRemove) { show({ ...ui, removing: true }); $('accountKeep').focus(); }
    else if (accountKeep) { show({ open: ui.open }); $('accountRemove').focus(); }
    else if (accountRemoveNow) removeNow();
  });

  return {
    paint,
    openId: () => ui.open || '',
    adding: () => Boolean(ui.add),
    reset: () => { ui = {}; painted = ''; },
    async add(of) {
      const apps = accountApps(status()?.aiSetup);
      if (!apps.length) return;
      known = await getAccounts().catch(() => ({ folders: [] }));
      show({ add: true, of: apps.some((ai) => ai.id === of) ? of : apps[0].id, usesFolder: false });
      $('accountForm').scrollIntoView({ block: 'nearest' });
      $('accountName').focus();
    },
    open(id) {
      show(ui.open === id ? {} : { open: id });
      if (ui.open) box.scrollIntoView({ block: 'nearest' });
    },
    async enter(id) {
      try { took((await enterAccount(id)).accounts); } catch (err) { notify(err?.message || t('The account did not come into the room.'), 'error'); }
    },
  };
}

/**
 * The account of an AI, in its own form: a list instead of a path to type. The text field below it keeps the value that
 * is saved, and is all there is where the list is not given, such as on a phone.
 */
export async function fillAccountSelect({ select, field, provider, hint }) {
  const paintField = () => { field.classList.toggle('hidden', !select.hidden && select.value !== OTHER_FOLDER); hint?.classList.toggle('hidden', field.classList.contains('hidden')); };
  const asked = `${provider}:${field.value}`;
  select.dataset.asked = asked;
  select.hidden = true;
  paintField();
  const res = await getAccounts().catch(() => null);
  if (!res || select.dataset.asked !== asked) return;
  const own = res.accounts.filter((a) => a.of === provider);
  select.replaceChildren(new Option(t('Your usual account'), ''), ...own.map((a) => new Option(a.name, a.folder)), new Option(t('Another folder…'), OTHER_FOLDER));
  select.value = own.some((a) => a.folder === field.value) || !field.value ? field.value : OTHER_FOLDER;
  select.hidden = false;
  select.onchange = () => { field.value = select.value === OTHER_FOLDER ? '' : select.value; paintField(); if (select.value === OTHER_FOLDER) field.focus(); };
  paintField();
}
