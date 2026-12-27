// GitHub by asking now and then, through the GitHub CLI's own sign-in, so the computer needs no public address and no token here.
//
// Read in December 2026, and relied on here:
//   https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api   ETag and 304, Retry-After, one change a second
//   https://docs.github.com/en/rest/issues/comments and /issues and /events
//   https://docs.github.com/en/rest/collaborators/collaborators     permission is admin, write, read or none; maintain counts as write
//   https://docs.github.com/en/graphql/reference/issues             editor says who changed a text last
//   https://cli.github.com/manual/gh_api                            --include, --header, --input -

import { execGh, execGit, statusError } from './git.mjs';
import { linkError, pause } from './outside-net.mjs';

const POLL_MS = 60_000;
const CATCH_UP_MS = 24 * 3600_000;
const MAX_PAGES = 5;
const MAX_COMMENT = 60_000;
const MARK = '<!-- answer from an AI room -->';
const REPO_RE = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

/** `owner/repo` on github.com, `host/owner/repo` elsewhere. Nothing for a remote that is not one of these. */
export function repoOfRemote(raw) {
  const m = /^(?:https?:\/\/(?:[^@/\s]+@)?|ssh:\/\/(?:[^@/\s]+@)?|git@)([\w.-]+)(?::\d+)?[/:]([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(String(raw || '').trim());
  if (!m || !/(^|\.)github\.com$|github/i.test(m[1])) return '';
  const name = `${m[2]}/${m[3]}`.toLowerCase();
  return REPO_RE.test(name) ? (/^(?:ssh\.)?github\.com$/i.test(m[1]) ? name : `${m[1].toLowerCase()}/${name}`) : '';
}

const target = (place) => {
  const parts = place.split('/');
  return parts.length === 3 ? { host: parts[0], repo: `${parts[1]}/${parts[2]}` } : { host: 'github.com', repo: place };
};

/** What a person wrote themselves: without quotes, code and hidden text. */
const spoken = (body) => String(body || '').replace(/<!--[\s\S]*?(?:-->|$)/g, ' ').replace(/^[ \t]*(```|~~~)[\s\S]*?(?:^[ \t]*\1.*$|(?![\s\S]))/gm, ' ').replace(/^[ \t]*>.*$/gm, ' ');

/** The AIs asked with "/ask claude" at the start of a line. */
export function askedAgents(body, word, find) {
  const lines = [...spoken(body).matchAll(new RegExp(`^ {0,3}/${word}(?:[ \\t:]+@?([a-z][\\w-]*))?(?=[\\s:,.!?]|$)`, 'gim'))];
  return { asked: lines.length > 0, agents: [...new Set(lines.map((m) => find(m[1])).filter(Boolean))].slice(0, 4) };
}

/** The AI asked with a label such as "ask claude" or "ask:claude". */
export const askedByLabel = (label, word, find) => find(new RegExp(`^${word}[ :/_-]+@?([a-z][\\w-]*)$`, 'i').exec(String(label || '').trim())?.[1]);

/** An AI's text under the owner's name: it calls nobody, and gives no order to another bot. Code stays as it is. */
export function quietComment(text) {
  return String(text || '').split(/(^[ \t]*```[\s\S]*?(?:^[ \t]*```[ \t]*$|(?![\s\S]))|`[^`\n]+`)/gm)
    .map((part, i) => (i % 2 ? part : part.replace(/(^|[^\w`@])@(?=[a-z\d])/gi, '$1@\u200b').replace(/^([ \t]*)\/(?=[a-z])/gim, '$1\u200b/').replace(/<!--/g, '&lt;!--')))
    .join('');
}

const quote = (text) => String(text || '').trim().slice(0, 6000).split('\n').map((l) => `> ${l}`).join('\n');

export class GitHubLink {
  constructor(host, { ghBin = 'gh', pollMs = POLL_MS, gapMs = 1000 } = {}) {
    Object.assign(this, { host, ghBin, pollMs, gapMs });
    this.problems = new Map();
    this.etags = new Map();
    this.login = '';
    this.lastSent = 0;
  }

  status(cfg) { return { word: cfg.word, auto_send: cfg.auto_send, login: this.login }; }
  placeProblem(place) { return this.problems.get(place) || ''; }
  listsChanged() { this.etags.clear(); this.wake?.(); }
  async personName() { return ''; }
  async say() { /* GitHub is told nothing but answers */ }

  // ---------------- The project's own repository ----------------

  async repoOf(room) {
    const folder = this.host.repoFolder(room?.workspace_id || 'default');
    if (!folder) return '';
    const res = await execGit(['remote', 'get-url', 'origin'], folder, { env: this.host.env });
    return res.ok ? repoOfRemote(res.stdout) : '';
  }

  async checkRepo(_, room) {
    const repo = await this.repoOf(room);
    if (!repo) throw statusError(409, 'The project folder of this room has no GitHub repository');
    return repo;
  }

  async placeName(place) { return target(place).repo; }

  // ---------------- Asking ----------------

  start() {
    this.stopper = new AbortController();
    this.etags.clear();
    this.loop = this.#keep(this.stopper.signal).catch(() => {});
  }

  async stop() {
    this.stopper?.abort();
    this.wake?.();
    await this.loop;
  }

  async #keep(signal) {
    this.login = '';
    while (!signal.aborted) {
      let wait = this.pollMs;
      try {
        if (!this.login) await this.#who(signal);
        this.host.setState('github', 'connected');
        for (const row of this.host.store.places('github')) {
          if (signal.aborted) return;
          wait = Math.max(wait, await this.#poll(row, signal));
        }
      } catch (err) {
        if (signal.aborted) return;
        this.login = '';
        if (err.state) this.host.setState('github', err.state, err.message);
        else this.host.setState('github', 'retrying', 'No connection. Trying again.');
        wait = Math.max(wait, err.waitMs || 0, this.pollMs * (err.state ? 5 : 1));
      }
      // A change to the lists ends the wait.
      await Promise.race([pause(wait, signal).catch(() => {}), new Promise((resolve) => { this.wake = resolve; })]);
    }
  }

  async #gh(host, path, { method = 'GET', etag = '', body, signal } = {}) {
    const args = ['api', '--include', '--hostname', host, '--method', method, '-H', 'Accept: application/vnd.github+json', ...(etag ? ['-H', `If-None-Match: ${etag}`] : []), path, ...(body ? ['--input', '-'] : [])];
    const res = await execGh(args, undefined, {
      ghBin: this.ghBin, maxBuffer: 24 * 1024 * 1024, env: { ...(this.host.env || process.env), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1' }, input: body ? JSON.stringify(body) : undefined,
    });
    if (signal?.aborted) throw Object.assign(new Error('stopped'), { later: true });
    if (res.ghMissing) throw linkError('missing_permission', 'The GitHub CLI (gh) is not installed.');
    const head = /^HTTP\/[\d.]+ (\d{3})[^\n]*\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(res.stdout);
    if (!head) {
      if (/gh auth login|not logged in|authentication/i.test(res.stderr)) throw linkError('wrong_token', 'gh is not signed in to GitHub. Run gh auth login.');
      throw Object.assign(new Error('No connection'), { later: true });
    }
    const status = Number(head[1]);
    const headers = Object.fromEntries(head[2].split(/\r?\n/).map((l) => [l.slice(0, l.indexOf(':')).trim().toLowerCase(), l.slice(l.indexOf(':') + 1).trim()]));
    if (status === 401) throw linkError('wrong_token', 'GitHub does not accept the sign-in of gh. Run gh auth login.');
    const empty = headers['x-ratelimit-remaining'] === '0';
    if (status === 429 || (status === 403 && (headers['retry-after'] || empty))) {
      const until = Number(headers['retry-after']) * 1000 || (empty ? Number(headers['x-ratelimit-reset']) * 1000 - Date.now() : 0);
      throw Object.assign(new Error('GitHub asks to slow down'), { later: true, waitMs: Math.min(3600_000, Math.max(60_000, until || 0)) });
    }
    if (status >= 500) throw Object.assign(new Error(`GitHub answered ${status}`), { later: true });
    let json = null;
    try { json = head[3].trim() ? JSON.parse(head[3]) : null; } catch { /* shown as nothing */ }
    return { status, headers, json };
  }

  async #who(signal) {
    const { json } = await this.#gh('github.com', 'user', { signal });
    if (!json?.login) throw linkError('wrong_token', 'gh is not signed in to GitHub. Run gh auth login.');
    this.login = json.login;
  }

  async test() {
    await this.#who();
    for (const { place, channel } of this.host.store.places('github')) {
      const { host, repo } = target(place);
      const { status, json } = await this.#gh(host, `repos/${repo}`);
      const moved = (await this.repoOf(this.host.db.getChannel(channel))) !== place;
      const problem = moved ? 'The project of this room now has another repository' : status !== 200 ? `${this.login} cannot open this repository`
        : json?.permissions?.push ? '' : `${this.login} may not write here, so nobody can be checked`;
      this.#setProblem(place, problem);
      if (problem) return { ok: false, detail: `${repo}: ${problem}.` };
    }
    return { ok: true, detail: `Signed in as ${this.login}.` };
  }

  #setProblem(place, problem) {
    if ((this.problems.get(place) || '') === problem) return;
    if (problem) this.problems.set(place, problem); else this.problems.delete(place);
    this.host.changed();
  }

  /** Reads what is new in one repository. Returns how long GitHub wants to be left alone. */
  async #poll(row, signal) {
    const { store, db } = this.host;
    const room = db.getChannel(row.channel);
    if (!room || room.archived) return 0;
    if ((await this.repoOf(room)) !== row.place) { this.#setProblem(row.place, 'The project of this room now has another repository'); return 0; }
    const { host, repo } = target(row.place);
    const since = Math.max(Date.parse(row.created_at), Date.now() - CATCH_UP_MS);
    let wait = 0;
    let problem = '';
    for (const [kind, query, size] of [
      ['issue', 'issues?state=all&sort=created&direction=desc&per_page=30', 30],
      ['comment', 'issues/comments?sort=created&direction=desc&per_page=50', 50],
      ['event', 'issues/events?per_page=50', 50],
    ]) {
      const slot = `${row.place} ${kind}`;
      const fresh = [];
      let etag = '';
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await this.#gh(host, `repos/${repo}/${query}${page > 1 ? `&page=${page}` : ''}`, { etag: page === 1 ? this.etags.get(slot) : '', signal });
        wait = Math.max(wait, (Number(res.headers['x-poll-interval']) || 0) * 1000);
        if (res.status === 304) break;
        if (res.status !== 200 || !Array.isArray(res.json)) { problem = res.status === 404 ? `${this.login} cannot open this repository` : `GitHub answered ${res.status}`; break; }
        if (page === 1) etag = res.headers.etag || '';
        const news = res.json.filter((it) => Date.parse(it.created_at) >= since && !store.seen('github', `${kind}:${it.id}`));
        fresh.push(...news);
        if (res.json.length < size || news.length < res.json.length) break;
      }
      let whole = true;
      for (const it of fresh.sort((a, b) => a.id - b.id)) {
        if (signal.aborted) return 0;
        const said = await this.#take(kind, it, { row, room, host, repo });
        if (said) { whole = false; problem = said; }
      }
      // Without the tag, the next round reads what could not be checked again.
      if (etag && whole) this.etags.set(slot, etag); else if (etag) this.etags.delete(slot);
    }
    this.#setProblem(row.place, problem);
    return wait;
  }

  /** Whether this person may write in the repository, as GitHub says now. Nothing when GitHub does not tell. */
  async #mayWrite(host, repo, login) {
    const { status, json } = await this.#gh(host, `repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`);
    if (status === 404) return false;
    if (status !== 200) return null;
    return ['admin', 'write'].includes(json?.permission);
  }

  /** The text counts as this person's only if nobody else changed it before it was read. */
  async #ownText(host, it, login) {
    if (!it.node_id || it.updated_at === it.created_at) return true;
    const { json } = await this.#gh(host, 'graphql', { method: 'POST', body: { query: 'query($id: ID!) { node(id: $id) { ... on Comment { editor { login } } } }', variables: { id: it.node_id } } });
    if (!json?.data?.node) return false;
    const editor = json.data.node.editor?.login;
    return !editor || editor.toLowerCase() === login;
  }

  /** One new issue, comment or label. Returns a problem when it has to be looked at again later. */
  async #take(kind, it, { row, room, host, repo }) {
    const { store } = this.host;
    const key = `${kind}:${it.id}`;
    const pass = () => { store.claim('github', key); return ''; };
    const { ids, find } = this.host.agentsIn(room.name);
    const { word } = this.host.config('github');
    const who = kind === 'event' ? it.actor : it.user;
    const login = String(who?.login || '').toLowerCase();
    if (!login || who.type === 'Bot' || login.endsWith('[bot]') || it.performed_via_github_app || !store.person('github', login)) return pass();

    let agents = [];
    if (kind === 'event') {
      if (it.event !== 'labeled' || !it.issue?.number) return pass();
      agents = [askedByLabel(it.label?.name, word, find)].filter(Boolean);
    } else {
      if ((kind === 'issue' && it.pull_request) || String(it.body || '').includes(MARK)) return pass();
      const said = askedAgents(it.body, word, find);
      agents = said.agents.length ? said.agents : said.asked && ids.length === 1 ? ids : [];
    }
    if (!agents.length) return pass();

    const may = await this.#mayWrite(host, repo, login);
    if (may === null) return `${this.login} may not write here, so nobody can be checked`;
    if (!may) return pass();
    if (kind !== 'event' && !(await this.#ownText(host, it, login))) return pass();

    const number = kind === 'issue' ? it.number : kind === 'event' ? it.issue.number : Number(/\/issues\/(\d+)$/.exec(it.issue_url || '')?.[1]);
    const { json: issue } = kind === 'issue' ? { json: it } : await this.#gh(host, `repos/${repo}/issues/${number}`);
    if (!number || !issue?.number) return pass();
    // The label is part of an issue that already asked this AI.
    if (kind === 'event' && store.seen('github', `issue:${issue.id}`)?.seq && store.thread('github', row.place, String(number))?.agents.includes(agents[0])) return pass();
    const about = `**${String(issue.title || '').replace(/[\r\n*]+/g, ' ').trim().slice(0, 250)}** (issue ${number} by ${issue.user?.login || 'unknown'})`;
    const url = [it.html_url, issue.html_url].find((u) => String(u || '').startsWith(`https://${host}/`)) || '';
    this.host.accept('github', {
      key, placeRow: row, thread: String(number), person: login, personName: who.login, agents, url,
      text: kind === 'issue' ? `${about}\n\n${it.body}` : kind === 'comment' ? it.body : `Look at this issue. (Label: ${it.label.name})`,
      context: kind === 'issue' ? '' : `${about}\n\n${quote(issue.body)}`,
    });
    return '';
  }

  // ---------------- Out ----------------

  async answer(thread, text, { sent }) {
    const { host, repo } = target(thread.place);
    const wait = this.lastSent + this.gapMs - Date.now();
    if (wait > 0) await pause(wait, this.stopper?.signal);
    this.lastSent = Date.now();
    const body = quietComment(text);
    const res = await this.#gh(host, `repos/${repo}/issues/${thread.thread}/comments`, {
      method: 'POST', body: { body: `${body.length > MAX_COMMENT ? `${body.slice(0, MAX_COMMENT)}\n\n…` : body}\n\n${MARK}` },
    });
    if (res.status !== 201) {
      throw new Error({ 403: `${this.login} may not comment there`, 404: 'This issue is gone', 410: 'Comments are closed there', 422: 'GitHub did not accept the text' }[res.status] || `GitHub answered ${res.status}`);
    }
    if (res.json?.id) this.host.store.claim('github', `comment:${res.json.id}`);
    sent(1);
    return String(res.json?.html_url || '').startsWith(`https://${host}/`) ? res.json.html_url : '';
  }

  /** Rooms whose project has a repository, for the list in Settings. */
  async repos(rooms) {
    const byProject = new Map();
    for (const { workspace_id: ws } of rooms) if (!byProject.has(ws)) byProject.set(ws, this.repoOf({ workspace_id: ws }).catch(() => ''));
    return Object.fromEntries(await Promise.all([...byProject].map(async ([ws, repo]) => [ws, await repo])));
  }
}
