// The window for pull requests and issues: read one, say something, approve, merge, or keep an eye on it.
import { api, getGitHubIssues, getGitHubPrs, showToast } from './api.js';
import { changeFiles } from './git-changes.js';
import { iconSvg } from './icons.js';
import { escHtml, renderMarkdown } from './markdown.js';
import { checkRing } from './pull-row.js';
import { formatRelativeTime, plural, renderUnifiedDiffLines } from './views.js';

const $ = (id) => document.getElementById(id);
const REFRESH_MS = 20_000;
const code = (text) => `<code>${escHtml(text)}</code>`;
const names = (list) => list.map(escHtml).join(', ').replace(/, ([^,]*)$/, ' and $1');
const link = (url, text) => (/^https?:\/\//i.test(url || '') ? `<a href="${escHtml(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text);
const option = (id, label, chosen) => `<option value="${escHtml(id)}"${id === chosen ? ' selected' : ''}>${escHtml(label)}</option>`;

export function checksText({ total, passed, failed, pending } = {}) {
  if (!total) return 'No checks';
  if (!failed && !pending) return total === 1 ? 'The check passed' : `All ${total} passed`;
  return [failed && `${failed} failed`, pending && `${pending} running`, passed && `${passed} passed`].filter(Boolean).join(', ');
}

function reviewText({ approvedBy, changesBy, waitingFor, needed }, isOpen) {
  const parts = [
    changesBy.length && `${names(changesBy)} asked for changes`,
    approvedBy.length && `Approved by ${names(approvedBy)}`,
    isOpen && waitingFor.length && `Waiting for ${names(waitingFor)}`,
  ].filter(Boolean);
  if (isOpen && needed && !waitingFor.length) parts.push(approvedBy.length ? 'One more approval is needed' : 'Somebody has to approve it');
  return parts.join('. ') || 'Nobody has looked at it yet';
}

const row = (name, html, action = '') => `<tr><th scope="row">${name}</th><td${action ? '' : ' colspan="2"'}>${html}</td>${action ? `<td class="pull-fact-act">${action}</td>` : ''}</tr>`;
const CHECK_ORDER = ['fail', 'pending', 'pass', 'skipped'];
const CHECK_WORD = { fail: 'failed', pending: 'running', pass: 'passed', skipped: 'skipped' };

/** What there is to know at a glance: title, branches, changes, checks, review, merge. */
export function renderPullTop(p) {
  const { files, additions, deletions } = p.changes;
  const lines = additions === null ? '' : ` <span class="pull-add">+${additions}</span> <span class="pull-del">−${deletions}</span>`;
  const items = [...p.checks.items].sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state));
  const checks = items.length
    ? `<details class="pull-checks"${p.checks.failed && p.state === 'open' ? ' open' : ''}><summary>${checksText(p.checks)}</summary><ul>${items.map((c) =>
        `<li class="is-${c.state}"><span>${link(c.link, escHtml(c.name))}</span><span class="pull-check-word">${CHECK_WORD[c.state]}</span></li>`).join('')}</ul></details>`
    : checksText(p.checks);
  return `<header class="pull-head">
      ${checkRing(p.checks, { merged: p.state === 'merged', label: p.state === 'merged' ? 'Merged' : checksText(p.checks) })}
      <div><h3 tabindex="-1">${escHtml(p.title)}</h3>
        <p class="pull-sub">${escHtml(p.ref)} by ${escHtml(p.author)}${p.draft ? ', still a draft' : ''} · ${code(p.branch)} into ${code(p.base)} · ${link(p.url, escHtml(p.siteName))}</p></div>
    </header>
    <table class="pull-facts"><tbody>
      ${row('Changes', `${plural(files, 'file')}${lines}`, files ? '<button type="button" class="btn-secondary btn-xs" data-pull-read>Read changes</button>' : '')}
      ${row('Checks', checks)}
      ${row('Review', reviewText(p.review, p.state === 'open'))}
      ${row('Merge', `${escHtml(p.merge.why)}${p.merge.siteWillMerge ? `. ${escHtml(p.siteName)} is set to merge it by itself` : ''}`)}
    </tbody></table>`;
}

const VERDICT = { approved: 'approved', changes: 'asked for changes' };

export function renderPullTalk(p) {
  const said = p.comments.map((c) => `<li>
      <p class="pull-who"><strong>${escHtml(c.author)}</strong>${c.verdict ? ` ${VERDICT[c.verdict]}` : ''}${c.where ? ` at ${code(c.where)}` : ''}${c.open === false ? ', settled' : ''} <span class="mono-meta">${escHtml(formatRelativeTime(c.at))}</span></p>
      ${c.text ? `<div class="msg-body">${renderMarkdown(c.text)}</div>` : ''}</li>`).join('');
  return `${p.body ? `<div class="msg-body pull-body">${renderMarkdown(p.body)}</div>` : ''}${said ? `<ol class="pull-talk" aria-label="Comments">${said}</ol>` : ''}`;
}

export function renderPullSay(p) {
  if (p.state !== 'open') return '';
  const act = (verdict, label) => `<button type="submit" class="btn-secondary btn-sm" data-verdict="${verdict}">${label}</button>`;
  return `<form class="pull-say" data-pull-say>
      <textarea class="field-textarea" name="text" rows="2" maxlength="20000" aria-label="Your comment" placeholder="Write to ${escHtml(p.you.author ? 'the reviewers' : p.author)}"></textarea>
      <div class="form-actions">${act('comment', 'Comment')}${p.you.author ? '' : act('changes', 'Ask for changes')}${p.you.canApprove ? act('approve', 'Approve') : ''}</div>
    </form>`;
}

/** The person can agree now, and the merge follows once the checks pass. The server decides the same way (pull-desk.mjs). */
const canWait = (p) => p.checks.state === 'pending' && ['ready', 'waiting'].includes(p.merge.state);

export function renderPullFoot(p, { agents = [], method = '' } = {}) {
  if (p.state !== 'open') return '';
  const w = p.watch || {};
  const helpers = w.on && agents.length
    ? `<div class="pull-watch-who"><select class="field-select compact" data-watch-agent aria-label="When a check fails or somebody comments">${option('', 'Just tell me', w.agent)}${agents.map((a) => option(a.id, `Start ${a.name} by itself`, w.agent)).join('')}</select>${
        w.agent && agents.length > 1 ? `<select class="field-select compact" data-watch-checker aria-label="Who checks the work afterwards">${option('', 'Nobody checks', w.checker)}${agents.filter((a) => a.id !== w.agent).map((a) => option(a.id, `${a.name} checks`, w.checker)).join('')}</select>` : ''}</div>`
    : '';
  const watch = `<div class="pull-watch"><label class="check-row"><span class="toggle-pill-wrap"><input type="checkbox" class="toggle-pill-input" data-pull-watch${w.on ? ' checked' : ''}><span class="toggle-pill-track" aria-hidden="true"></span></span>` +
    `<span>Watch this ${escHtml(p.kind)}</span></label>${helpers}</div>`;
  const into = `${code(p.branch)} into ${code(p.base)}`;
  let merge = '';
  if (w.merge) {
    merge = `<p class="pull-planned">Merges ${into} once the checks pass, while this app is open.</p><button type="button" class="btn-secondary btn-sm" data-pull-unplan>Cancel</button>`;
  } else if (p.you.canMerge && p.merge.methods.length && (p.merge.state === 'ready' || canWait(p))) {
    const chosen = p.merge.methods.some((m) => m.id === method) ? method : p.merge.preferred;
    const how = p.merge.methods.length > 1
      ? `<select class="field-select compact" data-merge-method aria-label="How to merge">${p.merge.methods.map((m) => option(m.id, m.label, chosen)).join('')}</select>` : '';
    // With a failed check it is still allowed, but no longer the thing to do.
    const main = (when, text) => `<button type="button" class="${p.checks.failed ? 'btn-secondary' : 'btn-primary'} btn-sm" data-pull-merge="${when}">${text}</button>`;
    merge = how + (canWait(p)
      ? `${p.merge.state === 'ready' ? '<button type="button" class="btn-secondary btn-sm" data-pull-merge="now">Merge now</button>' : ''}${main('checks', `Merge ${into} once the checks pass`)}`
      : main('now', `Merge ${into}`));
  }
  return `${watch}<div class="pull-merge">${merge}</div>`;
}

export function renderIssue(i, siteName) {
  return `<header class="pull-head"><div><h3 tabindex="-1">${escHtml(i.title)}</h3>
      <p class="pull-sub">#${Number(i.number)} by ${escHtml(i.author || 'somebody')}${i.labels?.length ? ` · ${i.labels.map(escHtml).join(', ')}` : ''} · ${link(i.url, escHtml(siteName))}</p></div></header>
    <div class="msg-body pull-body">${i.body ? renderMarkdown(i.body) : '<p>No description.</p>'}</div>`;
}

const pullItem = (p, site) => ({
  number: p.number, title: p.title, sub: [`${site === 'gitlab' ? '!' : '#'}${p.number}`, p.author, p.isDraft && 'draft', p.failedChecksCount ? `${plural(p.failedChecksCount, 'check')} failed` : ''],
});
const issueItem = (i) => ({ number: i.number, title: i.title, sub: [`#${i.number}`, i.author, ...(i.labels || []).slice(0, 2)] });

export function renderPullList(items, chosen) {
  return items.map((i) => `<button type="button" data-pick="${Number(i.number)}" aria-pressed="${i.number === chosen}"><strong>${escHtml(i.title)}</strong><span>${escHtml(i.sub.filter(Boolean).join(' · '))}</span></button>`).join('');
}

/** In text from outside "#12" means their number twelve, not a message in this room. */
function tidy(el) {
  for (const b of el.querySelectorAll('.seq-ref-btn')) b.replaceWith(b.textContent);
}

/**
 * `scope(channel)` => { workspace, channel, repo }, `agents(channel)` => [{ id, name }], `readInDrawer(pull, scope)` => whether the diff drawer
 * took it, `openMessage(message)` shows the thread that starts there.
 */
export function bindPulls({ scope, isOwner, agents, readInDrawer, openMessage }) {
  const [dialog, list, body, foot] = ['pullsDialog', 'pullsList', 'pullsBody', 'pullsFoot'].map($);
  let tab = 'pulls', where = {}, chosen = 0, pull = null, issue = null, wantedUrl = '', request, timer, method = '', busy = false, inDiff = false;
  const lists = {};
  const drafts = new Map();

  const query = () => new URLSearchParams(Object.entries(where).filter(([, v]) => v)).toString();
  const send = (path, data = {}) => api(`/api/git/${path}`, { method: 'POST', body: JSON.stringify({ ...where, ...data }) });
  const begin = () => { request?.abort(); request = new AbortController(); return request.signal; };
  const live = (signal) => !signal.aborted && dialog.open;
  const show = (view) => { dialog.dataset.view = view; };
  const say = (text) => { inDiff = false; body.innerHTML = `<p class="pull-note" role="status">${escHtml(text)}</p>`; foot.innerHTML = ''; };
  const problem = (text) => {
    foot.querySelector('.form-error')?.remove();
    if (text) foot.insertAdjacentHTML('afterbegin', `<p class="form-error" role="alert">${escHtml(text)}</p>`);
  };
  const part = (name) => body.querySelector(`[data-part="${name}"]`);
  const fill = (name, html) => { const el = part(name); if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; tidy(el); } };

  function draw({ keepFoot = false } = {}) {
    if (!inDiff) {
      if (!part('top')) body.innerHTML = ['top', 'talk', 'say'].map((n) => `<div data-part="${n}"></div>`).join('');
      fill('top', renderPullTop(pull));
      fill('talk', renderPullTalk(pull));
      fill('say', renderPullSay(pull));
      const text = part('say').querySelector('textarea');
      if (text && !text.value) text.value = drafts.get(pull.number) || '';
    }
    if (!keepFoot) foot.innerHTML = renderPullFoot(pull, { agents: agents(where.channel), method });
    clearTimeout(timer);
    if (pull.state === 'open' && (pull.checks.pending || pull.merge.state === 'checking')) {
      timer = setTimeout(() => { if (dialog.open && !document.hidden && !busy) read(chosen, { quiet: true }); }, REFRESH_MS);
    }
  }

  async function read(number, { quiet = false } = {}) {
    const signal = begin();
    if (!quiet) { pull = null; method = ''; say(`Reading ${number}…`); }
    try {
      const next = await api(`/api/git/prs/${number}?${query()}`, { signal });
      if (!live(signal)) return;
      if (!next.available) return quiet ? undefined : say(next.reason || 'It could not be read.');
      if (wantedUrl && !wantedUrl.startsWith(next.url)) { wantedUrl = ''; return say('That one belongs to another repository than the folder of this room.'); }
      wantedUrl = '';
      pull = next;
      // Somebody who is choosing something at the bottom keeps it.
      draw({ keepFoot: quiet && foot.contains(document.activeElement) && foot.querySelector('select, input') });
    } catch (err) { if (live(signal) && !quiet) say(err.message); }
  }

  function drawIssue() {
    body.innerHTML = renderIssue(issue, lists.issues.site === 'gitlab' ? 'GitLab' : 'GitHub');
    tidy(body);
    foot.innerHTML = `<p class="pull-planned">Opens a thread with this text. There you pick the AI.</p><div class="pull-merge"><button type="button" class="btn-primary btn-sm" data-issue-start="${issue.number}">Start work</button></div>`;
  }

  function pick(number, { focus = false } = {}) {
    chosen = number;
    for (const b of list.querySelectorAll('[data-pick]')) b.setAttribute('aria-pressed', String(Number(b.dataset.pick) === number));
    show('one');
    if (tab === 'pulls') read(number).then(() => { if (focus) body.querySelector('h3')?.focus(); });
    else {
      begin();
      issue = lists.issues.items.find((i) => i.number === number);
      drawIssue();
      if (focus) body.querySelector('h3')?.focus();
    }
  }

  async function load({ keep = 0 } = {}) {
    const mine = tab;
    clearTimeout(timer);
    chosen = keep;
    for (const b of $('pullsTabs').querySelectorAll('button')) {
      const on = b.dataset.pullsTab === tab;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    }
    list.replaceChildren();
    if (keep) pick(keep); else { begin(); pull = issue = null; show('list'); say('Reading…'); }
    const data = await (tab === 'pulls' ? getGitHubPrs : getGitHubIssues)(where).catch((err) => ({ available: false, reason: err.message }));
    if (!dialog.open || tab !== mine) return;
    const rows = (tab === 'pulls' ? data.prs : data.issues) || [];
    lists[tab] = { site: data.site, items: rows };
    $('pullsHeading').textContent = data.site === 'gitlab' ? 'Merge Requests' : 'Pull Requests';
    if (tab === 'pulls') $('pullsTabs').firstElementChild.textContent = data.site === 'gitlab' ? 'Merge requests' : 'Pull requests';
    list.innerHTML = renderPullList(rows.map((r) => (tab === 'pulls' ? pullItem(r, data.site) : issueItem(r))), chosen);
    dialog.dataset.empty = String(!rows.length);
    if (chosen) return;
    if (data.available === false) return say(data.reason || 'Sign in with gh auth login, then try again.');
    if (!rows.length) return say(tab === 'pulls' ? 'Nothing is open.' : 'No open issues.');
    say(tab === 'pulls' ? 'Choose one to see what it changes.' : 'Choose an issue to start work on it.');
    if (window.innerWidth > 720) pick(rows[0].number);
  }

  /** One action at a time. What went wrong stays on screen, together with what is there now. */
  async function act(button, run) {
    if (busy) return;
    busy = true;
    button.setAttribute('aria-busy', 'true');
    dialog.dataset.busy = 'true';
    problem('');
    let failed = '';
    try { await run(); } catch (err) { failed = err.message; if (err.status === 409) await read(chosen, { quiet: true }); }
    busy = false;
    delete dialog.dataset.busy;
    button.removeAttribute('aria-busy');
    if (failed && dialog.open) { if (pull) draw(); problem(failed); }
    if (dialog.open && document.activeElement === document.body) body.querySelector('h3')?.focus();
  }
  const watch = (button, data) => act(button, async () => {
    const res = await send(`prs/${pull.number}/watch`, data);
    pull.watch = res.watch;
    draw();
    foot.querySelector(data.agent !== undefined ? '[data-watch-agent]' : data.checker !== undefined ? '[data-watch-checker]' : '[data-pull-watch]')?.focus();
  });

  async function readChanges(button) {
    if (readInDrawer(pull, where)) return dialog.close();
    await act(button, async () => {
      const data = await api(`/api/git/prs/${pull.number}/diff?${query()}`);
      const files = changeFiles(data.diff);
      inDiff = true;
      body.innerHTML = `<div class="pull-diff"><button type="button" class="btn-secondary btn-xs" data-pull-back>Back</button>
        <select class="field-select compact" aria-label="Changed file">${files.map((f, i) => option(String(i), f.file, '0')).join('')}</select></div><div data-diff-of></div>`;
      const pickFile = () => { body.querySelector('[data-diff-of]').innerHTML = renderUnifiedDiffLines(files[Number(body.querySelector('select').value)]?.patch, 1200); };
      body.querySelector('select').addEventListener('change', pickFile);
      pickFile();
      if (data.truncated) body.insertAdjacentHTML('beforeend', '<p class="pull-note">Only the first part is shown. The rest is too long.</p>');
      body.querySelector('[data-pull-back]').focus();
    });
  }

  dialog.addEventListener('click', (e) => {
    const on = (sel) => e.target.closest(sel);
    let b;
    if ((b = on('[data-pick]'))) return pick(Number(b.dataset.pick), { focus: window.innerWidth <= 720 });
    if ((b = on('[data-pulls-tab]'))) { if (b.dataset.pullsTab !== tab) { tab = b.dataset.pullsTab; load(); } return; }
    if (on('#pullsClose')) return dialog.close();
    if (on('#pullsRefresh')) return load({ keep: chosen });
    if (on('#pullsBack')) { begin(); show('list'); return list.querySelector('[aria-pressed="true"]')?.focus(); }
    if ((b = on('[data-pull-read]'))) return readChanges(b);
    if (on('[data-pull-back]')) { inDiff = false; body.replaceChildren(); draw(); return body.querySelector('[data-pull-read]')?.focus(); }
    if ((b = on('[data-pull-unplan]'))) return watch(b, { keep_merge: false });
    if ((b = on('[data-pull-merge]'))) {
      const { number, sha, base, merge, ref } = pull;
      const how = foot.querySelector('[data-merge-method]')?.value || merge.preferred;
      return act(b, async () => {
        const done = await send(`prs/${number}/merge`, { method: how, sha, base, when: b.dataset.pullMerge });
        if (done.watch) { pull.watch = done.watch; return draw(); }
        pull = { ...done.pull, watch: { on: false } };
        if (inDiff) { inDiff = false; body.replaceChildren(); }
        draw();
        if (done.merged) body.querySelector('.check-ring')?.classList.add('just-merged');
        showToast(done.merged ? `Merged ${ref} into ${base}` : done.note, 'success');
        lists.pulls = null;
      });
    }
    if ((b = on('[data-issue-start]'))) {
      return act(b, async () => {
        const { message } = await send(`issues/${b.dataset.issueStart}/start`);
        dialog.close();
        openMessage(message);
      });
    }
  });
  dialog.addEventListener('change', (e) => {
    if (e.target.matches('[data-pull-watch]')) return watch(e.target, { on: e.target.checked });
    if (e.target.matches('[data-watch-agent]')) return watch(e.target, { agent: e.target.value });
    if (e.target.matches('[data-watch-checker]')) return watch(e.target, { checker: e.target.value });
    if (e.target.matches('[data-merge-method]')) method = e.target.value;
  });
  dialog.addEventListener('input', (e) => { if (e.target.matches('.pull-say textarea')) drafts.set(pull.number, e.target.value); });
  dialog.addEventListener('submit', (e) => {
    e.preventDefault();
    const verdict = e.submitter?.dataset.verdict, text = e.target.elements.text.value.trim();
    if (verdict !== 'approve' && !text) { e.target.elements.text.focus(); return problem(verdict === 'changes' ? 'Say what should change.' : 'Write a comment first.'); }
    act(e.submitter, async () => {
      const done = await send(`prs/${pull.number}/review`, { verdict, text, sha: pull.sha });
      drafts.delete(pull.number);
      e.target.elements.text.value = '';
      showToast(done.note || { approve: 'Approved', changes: 'Asked for changes', comment: 'Comment sent' }[verdict], 'success');
      await read(pull.number, { quiet: true });
    });
  });
  dialog.addEventListener('close', () => { request?.abort(); clearTimeout(timer); list.replaceChildren(); say(''); pull = issue = null; });

  document.addEventListener('click', async (e) => {
    const opener = e.target.closest('[data-open-pull]');
    if (opener) return open({ number: Number(opener.dataset.openPull), url: opener.dataset.pullUrl, channel: opener.dataset.channel });
    const give = e.target.closest('[data-give-work]');
    if (!give || give.getAttribute('aria-busy')) return;
    const line = give.closest('.work-row');
    give.setAttribute('aria-busy', 'true');
    try {
      const { message } = await send('handover', {
        seq: Number(give.dataset.giveWork), agent: line.querySelector('[data-work-agent]').value, checker: line.querySelector('[data-work-checker]')?.value || '',
      });
      openMessage(message);
    } catch (err) { showToast(err.message, 'error'); }
    give.removeAttribute('aria-busy');
  });

  function open({ number = 0, url = '', channel = '', issues = false } = {}) {
    if (!isOwner()) return;
    where = scope(channel);
    tab = issues ? 'issues' : 'pulls';
    wantedUrl = url || '';
    if (!dialog.open) dialog.showModal();
    load({ keep: number });
  }
  return { open, changed: ({ number } = {}) => { if (dialog.open && tab === 'pulls' && number === chosen && !busy) read(chosen, { quiet: true }); } };
}
