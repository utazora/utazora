// Pull requests on GitHub (through gh) and merge requests on GitLab (through glab), told in one shape.
// Nothing here goes through a shell: every call is a list of arguments, and longer text travels on standard input.
// What strangers wrote on the site is only returned as data. Quoting it is up to whoever puts it in a message.
import crypto from 'node:crypto';
import {
  MAX_DIFF_BYTES, clampGhLimit, classifyGhUnavailableReason, createPr, execGh, execGit, getPrFeedback, getPrStatus,
  listGitHubIssues, listGitHubPrs, parseUnifiedDiff, resolveGitRoot, statusError, truncateUtf8Bytes,
} from './git.mjs';

const WRITE_TIMEOUT_MS = 45_000;
const HOST_CACHE_MS = 10 * 60_000;
const MAX_TEXT = 20_000;
const LIST_BUFFER = 16 * 1024 * 1024;
const NOT_GIT = 'This folder is not a Git repository.';
const UNSUPPORTED = /(^|\.)(bitbucket\.org|codeberg\.org|gitea\.com|dev\.azure\.com|visualstudio\.com)$/;

const str = (v) => String(v ?? '').trim();
const list = (v) => (Array.isArray(v) ? v : []);
const nodes = (v) => list(v?.nodes).filter(Boolean);
const oneLine = (v, max = 300) => str(v).replace(/\s+/g, ' ').slice(0, max);
const unavailable = (reason, extra = {}) => ({ ok: false, available: false, reason, ...extra });

/** What each site calls things. `short` is how people write the number there. */
export const SITES = Object.freeze({
  github: Object.freeze({ id: 'github', name: 'GitHub', one: 'pull request', short: '#', cli: 'gh' }),
  gitlab: Object.freeze({ id: 'gitlab', name: 'GitLab', one: 'merge request', short: '!', cli: 'glab' }),
});

// ---------------- Which site is it ----------------

/** Host and project of a remote address: https, ssh:// or git@host:project. Sign-in details in it are dropped. */
export function parseRemote(raw) {
  const url = str(raw);
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (!/^(https?|ssh|git):$/.test(u.protocol) || !u.hostname) return null;
    return { host: u.hostname.toLowerCase(), path: u.pathname.replace(/^\/+|\/+$/g, '').replace(/\.git$/, '') };
  }
  const m = /^(?:[^@/\s]+@)?([A-Za-z0-9][A-Za-z0-9.-]+):(?!\\)([^\s]+)$/.exec(url); // One letter before the colon is a Windows drive.
  return m ? { host: m[1].toLowerCase(), path: m[2].replace(/^\/+|\/+$/g, '').replace(/\.git$/, '') } : null;
}

const quietEnv = (env) => ({
  ...env, NO_COLOR: '1', CLICOLOR_FORCE: '0', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1',
  NO_PROMPT: '1', GLAB_NO_PROMPT: '1', GLAB_CHECK_UPDATE: 'false',
});
const signedInAt = new Map();

/** The site a folder's remote points to. A name that gives nothing away is GitLab when glab is signed in there. */
export async function detectSite(cwd, { env = process.env, ghBin = 'gh', glabBin = 'glab' } = {}) {
  const ctx = await resolveGitRoot(cwd, { env });
  if (!ctx.isGit) return { root: '', reason: NOT_GIT };
  const cliEnv = quietEnv(env);
  const site = (id, remote) => ({
    ...SITES[id], root: ctx.root, host: remote?.host || '', path: remote?.path || '',
    run: (args, o = {}) => execGh(args, ctx.root, { env: cliEnv, ghBin: id === 'gitlab' ? glabBin : ghBin, ...o }),
  });
  let url = await execGit(['remote', 'get-url', 'origin'], ctx.root, { env });
  if (!url.ok) {
    const first = (await execGit(['remote'], ctx.root, { env })).stdout.split(/\r?\n/)[0]?.trim();
    if (first) url = await execGit(['remote', 'get-url', '--', first], ctx.root, { env });
  }
  const remote = url.ok ? parseRemote(url.stdout) : null;
  if (!remote) return site('github', null); // gh knows best why it cannot help here.
  if (/(^|\.)github\./.test(remote.host) || remote.host.endsWith('.ghe.com')) return site('github', remote);
  if (/(^|[.-])gitlab[.-]/.test(remote.host)) return site('gitlab', remote);
  if (UNSUPPORTED.test(remote.host)) return { root: ctx.root, host: remote.host, reason: `${remote.host} is not supported yet. GitHub and GitLab are.` };
  const known = signedInAt.get(remote.host);
  if (known && Date.now() - known.at < HOST_CACHE_MS) return site(known.id, remote);
  const gitlab = site('gitlab', remote);
  const signedIn = await gitlab.run(['auth', 'status', '--hostname', remote.host], { timeout: 15_000 });
  const id = signedIn.ok ? 'gitlab' : 'github';
  signedInAt.set(remote.host, { id, at: Date.now() });
  return site(id, remote);
}

function whyNot(site, res) {
  if (site.id === 'github') return classifyGhUnavailableReason(res);
  if (res.ghMissing) return 'GitLab CLI (glab) is not installed or not on PATH';
  const raw = `${res.stderr}\n${res.stdout}`;
  if (/glab auth login|not (?:logged|authenticated)|401/i.test(raw)) return 'GitLab CLI is not signed in (run glab auth login)';
  if (/404/.test(raw)) return 'GitLab did not find that, or this account may not see it.';
  return oneLine(raw) || 'GitLab CLI unavailable';
}

async function readJson(site, args, o) {
  const res = await site.run(args, o);
  if (!res.ok) return { error: whyNot(site, res), missing: Boolean(res.ghMissing), raw: `${res.stderr}\n${res.stdout}` };
  try { return { data: JSON.parse(res.stdout || 'null') }; } catch { return { error: `${site.name} sent an answer that could not be read.`, raw: '' }; }
}

const GITLAB_JSON = ['--header', 'Content-Type: application/json', '--input', '-'];
const glabGet = (site, path) => readJson(site, ['api', path], { maxBuffer: LIST_BUFFER });
const glabSend = (site, method, path, body) =>
  readJson(site, ['api', '--method', method, path, ...GITLAB_JSON], { input: JSON.stringify(body), timeout: WRITE_TIMEOUT_MS });
const ghHost = (site) => (site.host && site.host !== 'github.com' ? ['--hostname', site.host] : []);

export function pullNumber(raw) {
  const s = str(raw);
  if (!/^[1-9]\d{0,6}$/.test(s)) throw statusError(400, 'The number must be a whole number between 1 and 9999999.');
  return Number(s);
}

// ---------------- Checks ----------------

const PASSED = new Set(['SUCCESS', 'NEUTRAL']);
const FAILED = new Set(['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STALE', 'STARTUP_FAILURE']);
const GITLAB_JOB = { success: 'pass', failed: 'fail', canceled: 'fail', canceling: 'fail', skipped: 'skipped', manual: 'skipped' };

/** Counts for a list of checks. Skipped ones say nothing, so they do not count. */
export function countChecks(items) {
  const counted = items.filter((c) => c.state !== 'skipped');
  const [passed, failed, pending] = ['pass', 'fail', 'pending'].map((s) => counted.filter((c) => c.state === s).length);
  return { total: counted.length, passed, failed, pending, state: failed ? 'fail' : pending ? 'pending' : passed ? 'pass' : 'none', items };
}

function githubChecks(contexts) {
  const latest = new Map();
  for (const c of contexts) {
    const run = c.__typename === 'CheckRun';
    const verdict = str(run ? c.conclusion : c.state).toUpperCase();
    const state = run && c.status !== 'COMPLETED' ? 'pending' : PASSED.has(verdict) ? 'pass' : FAILED.has(verdict) ? 'fail' : verdict === 'SKIPPED' ? 'skipped' : 'pending';
    const workflow = str(c.checkSuite?.workflowRun?.workflow?.name);
    const name = oneLine(run ? c.name : c.context, 120) || 'check';
    const item = { name, state, word: verdict.toLowerCase().replace(/_/g, ' '), link: str(run ? c.detailsUrl : c.targetUrl), at: str(run ? c.startedAt : c.createdAt) };
    // A check that ran again replaces its earlier try.
    const key = JSON.stringify([workflow, name]);
    if (!latest.has(key) || latest.get(key).at <= item.at) latest.set(key, item);
  }
  return countChecks([...latest.values()].map(({ at: _at, ...item }) => item));
}

// ---------------- One pull request ----------------

const PULL_QUERY = `query($owner:String!, $repo:String!, $num:Int!) {
  viewer { login }
  repository(owner:$owner, name:$repo) {
    mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerDefaultMergeMethod viewerPermission
    pullRequest(number:$num) {
      number title body url state isDraft updatedAt additions deletions changedFiles viewerDidAuthor
      author { login } baseRefName headRefName headRefOid isCrossRepository
      mergeable mergeStateStatus reviewDecision mergedBy { login } autoMergeRequest { enabledAt }
      reviewRequests(first:20) { nodes { requestedReviewer { ... on User { login } ... on Bot { login } ... on Mannequin { login } ... on Team { name } } } }
      latestOpinionatedReviews(first:30) { nodes { state author { login } } }
      reviews(last:30) { nodes { id state body submittedAt url author { login } authorAssociation viewerDidAuthor } }
      comments(last:30) { nodes { id body createdAt url author { login } authorAssociation viewerDidAuthor } }
      reviewThreads(last:50) { nodes { isResolved isOutdated path line
        comments(last:5) { nodes { id body createdAt url author { login } authorAssociation viewerDidAuthor } } } }
      commits(last:1) { nodes { commit { oid statusCheckRollup { contexts(first:100) { nodes { __typename
        ... on CheckRun { name status conclusion detailsUrl startedAt checkSuite { workflowRun { workflow { name } } } }
        ... on StatusContext { context state targetUrl createdAt } } } } } } }
    }
  }
}`;
const INSIDER = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const byTime = (a, b) => a.at.localeCompare(b.at);

function githubReadiness(pr, checks, canMerge) {
  const base = pr.baseRefName;
  if (pr.state === 'MERGED') return ['merged', pr.mergedBy?.login ? `Merged by ${pr.mergedBy.login}` : 'Merged'];
  if (pr.state === 'CLOSED') return ['closed', 'Closed without merging'];
  if (pr.isDraft) return ['blocked', 'Still a draft'];
  if (pr.mergeable === 'CONFLICTING' || pr.mergeStateStatus === 'DIRTY') return ['conflict', `Conflicts with ${base}`];
  if (pr.mergeable === 'UNKNOWN' || pr.mergeStateStatus === 'UNKNOWN') return ['checking', 'GitHub is still working it out'];
  if (!canMerge) return ['blocked', 'Your account may not merge here'];
  if (pr.mergeStateStatus === 'BEHIND') return ['blocked', `${base} has moved on, so this branch has to catch up first`];
  if (pr.mergeStateStatus === 'BLOCKED') {
    if (pr.reviewDecision === 'CHANGES_REQUESTED') return ['blocked', 'Somebody asked for changes'];
    if (checks.state === 'fail') return ['blocked', 'A check failed'];
    if (checks.state === 'pending') return ['waiting', 'Waiting for the checks'];
    if (pr.reviewDecision === 'REVIEW_REQUIRED') return ['blocked', 'Somebody has to approve it first'];
    return ['blocked', 'The rules of this repository hold it back'];
  }
  if (checks.state === 'fail') return ['ready', 'A check failed, but GitHub allows it'];
  if (checks.state === 'pending') return ['ready', 'The checks are not done, but GitHub allows it'];
  return ['ready', 'Nothing in the way'];
}

async function readGitHubPull(site, num) {
  const res = await readJson(site, [
    'api', 'graphql', ...ghHost(site), '-F', 'owner={owner}', '-F', 'repo={repo}', '-F', `num=${num}`, '-f', `query=${PULL_QUERY}`,
  ], { maxBuffer: LIST_BUFFER });
  const repo = res.data?.data?.repository, pr = repo?.pullRequest;
  if (!pr) {
    if (/Could not resolve to a PullRequest/i.test(res.raw || JSON.stringify(res.data?.errors || ''))) throw statusError(404, `There is no pull request #${num} here.`);
    return unavailable(res.error || oneLine(res.data?.errors?.[0]?.message) || 'GitHub did not show this pull request.', { missing: res.missing });
  }
  const checks = githubChecks(nodes(pr.commits).flatMap((c) => nodes(c.commit?.statusCheckRollup?.contexts)));
  const canMerge = ['WRITE', 'MAINTAIN', 'ADMIN'].includes(repo.viewerPermission);
  const [state, why] = githubReadiness(pr, checks, canMerge);
  const said = (kind, c, extra = {}) => ({
    id: str(c.id), kind, author: str(c.author?.login) || 'ghost', text: str(c.body), at: str(c.submittedAt || c.createdAt), url: str(c.url),
    mine: Boolean(c.viewerDidAuthor), insider: INSIDER.has(c.authorAssociation), ...extra,
  });
  const verdicts = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes' };
  const comments = [
    ...nodes(pr.reviews).filter((r) => str(r.body) || verdicts[r.state]).map((r) => said('review', r, { verdict: verdicts[r.state] || '' })),
    ...nodes(pr.comments).map((c) => said('comment', c)),
    ...nodes(pr.reviewThreads).flatMap((t) => nodes(t.comments).map((c) =>
      said('line', c, { where: t.path + (t.line ? `:${t.line}` : ''), open: !t.isResolved && !t.isOutdated }))),
  ].filter((c) => c.text || c.verdict).sort(byTime);
  const verdictBy = (s) => nodes(pr.latestOpinionatedReviews).filter((r) => r.state === s).map((r) => str(r.author?.login) || 'ghost');
  const allowed = { merge: repo.mergeCommitAllowed, squash: repo.squashMergeAllowed, rebase: repo.rebaseMergeAllowed };
  const methods = [['merge', 'Merge commit'], ['squash', 'Squash into one commit'], ['rebase', 'Rebase']].filter(([id]) => allowed[id]).map(([id, label]) => ({ id, label }));
  const preferred = str(repo.viewerDefaultMergeMethod).toLowerCase();
  return {
    title: str(pr.title), body: str(pr.body), url: str(pr.url), author: str(pr.author?.login) || 'ghost', updatedAt: str(pr.updatedAt),
    state: pr.state === 'OPEN' ? 'open' : str(pr.state).toLowerCase(), draft: Boolean(pr.isDraft),
    base: str(pr.baseRefName), branch: str(pr.headRefName), sha: str(pr.headRefOid), fork: Boolean(pr.isCrossRepository),
    changes: { files: Number(pr.changedFiles) || 0, additions: Number(pr.additions) || 0, deletions: Number(pr.deletions) || 0 },
    checks,
    review: {
      approvedBy: verdictBy('APPROVED'), changesBy: verdictBy('CHANGES_REQUESTED'),
      waitingFor: nodes(pr.reviewRequests).map((r) => str(r.requestedReviewer?.login || r.requestedReviewer?.name)).filter(Boolean),
      needed: pr.reviewDecision === 'REVIEW_REQUIRED',
    },
    comments, you: { name: str(res.data.data.viewer?.login), author: Boolean(pr.viewerDidAuthor), canApprove: pr.state === 'OPEN' && !pr.viewerDidAuthor, canMerge },
    merge: { state, why, methods, preferred: methods.some((m) => m.id === preferred) ? preferred : methods[0]?.id || '', siteWillMerge: Boolean(pr.autoMergeRequest) },
  };
}

const GITLAB_STATE = {
  mergeable: ['ready', 'Nothing in the way'], checking: ['checking'], unchecked: ['checking'], preparing: ['checking'], approvals_syncing: ['checking'],
  ci_still_running: ['waiting', 'Waiting for the checks'], ci_must_pass: ['blocked', 'The pipeline has to pass first'], conflict: ['conflict'],
  need_rebase: ['blocked', 'The branch has to be rebased first'], draft_status: ['blocked', 'Still a draft'], not_approved: ['blocked', 'Somebody has to approve it first'],
  requested_changes: ['blocked', 'Somebody asked for changes'], discussions_not_resolved: ['blocked', 'A discussion is still open'],
  commits_status: ['blocked', 'The branch is gone or has no commits'], merge_request_blocked: ['blocked', 'Another merge request has to go first'],
};

async function readGitLabPull(site, num) {
  const mrPath = `projects/:fullpath/merge_requests/${num}`;
  const res = await glabGet(site, mrPath);
  const mr = res.data;
  if (!mr?.iid) {
    if (/404/.test(res.raw || '')) throw statusError(404, `There is no merge request !${num} here, or this account may not see it.`);
    return unavailable(res.error || 'GitLab did not show this merge request.', { missing: res.missing });
  }
  const pipeline = mr.head_pipeline;
  const project = Number(pipeline?.project_id) || ':fullpath';
  const [me, repo, approvals, notes, jobs] = await Promise.all([
    glabGet(site, 'user'), glabGet(site, 'projects/:fullpath'), glabGet(site, `${mrPath}/approvals`),
    glabGet(site, `${mrPath}/notes?sort=desc&order_by=created_at&per_page=60`),
    pipeline?.id ? glabGet(site, `projects/${project}/pipelines/${Number(pipeline.id)}/jobs?per_page=100`) : {},
  ]);
  const items = list(jobs.data).map((j) => ({
    name: oneLine(j.name, 120) || 'job', word: str(j.status).replace(/_/g, ' '), link: str(j.web_url),
    state: j.status === 'failed' && j.allow_failure ? 'skipped' : GITLAB_JOB[j.status] || 'pending',
  }));
  // The pipeline as a whole can fail without a job that says so, for example when its file is broken.
  const whole = pipeline ? GITLAB_JOB[pipeline.status] || 'pending' : '';
  if (whole && whole !== 'skipped' && !items.some((i) => i.state === whole)) items.push({ name: 'pipeline', state: whole, word: str(pipeline.status), link: str(pipeline.web_url) });
  const checks = countChecks(items);

  const login = str(me.data?.username), canMerge = Boolean(mr.user?.can_merge);
  let [state, why] = GITLAB_STATE[mr.detailed_merge_status] || ['blocked', `GitLab says: ${oneLine(mr.detailed_merge_status, 60).replace(/_/g, ' ') || 'not now'}`];
  if (state === 'checking') why = 'GitLab is still working it out';
  if (state === 'conflict') why = `Conflicts with ${str(mr.target_branch)}`;
  if (state === 'ready' && checks.state === 'fail') why = 'A check failed, but GitLab allows it';
  if (state === 'ready' && checks.state === 'pending') why = 'The checks are not done, but GitLab allows it';
  if (state === 'ready' && !canMerge) [state, why] = ['blocked', 'Your account may not merge here'];
  if (mr.state === 'merged') [state, why] = ['merged', mr.merge_user?.username ? `Merged by ${mr.merge_user.username}` : 'Merged'];
  else if (mr.state !== 'opened') [state, why] = ['closed', 'Closed without merging'];

  const approvedBy = list(approvals.data?.approved_by).map((a) => str(a.user?.username)).filter(Boolean);
  const squash = str(repo.data?.squash_option);
  const how = { merge: 'Merge commit', rebase_merge: 'Merge commit', ff: 'Fast-forward' }[repo.data?.merge_method];
  // Without the project's settings nobody knows which ways are allowed, so none is offered.
  const methods = how ? [...(squash !== 'always' ? [{ id: 'merge', label: how }] : []), ...(squash !== 'never' ? [{ id: 'squash', label: 'Squash into one commit' }] : [])] : [];
  return {
    title: str(mr.title), body: str(mr.description), url: str(mr.web_url), author: str(mr.author?.username) || 'ghost', updatedAt: str(mr.updated_at),
    state: mr.state === 'opened' ? 'open' : mr.state === 'merged' ? 'merged' : 'closed', draft: Boolean(mr.draft ?? mr.work_in_progress),
    base: str(mr.target_branch), branch: str(mr.source_branch), sha: str(mr.sha), fork: Boolean(mr.source_project_id && mr.source_project_id !== mr.target_project_id),
    changes: { files: Number.parseInt(mr.changes_count, 10) || 0, additions: null, deletions: null },
    checks,
    review: {
      approvedBy, changesBy: [], waitingFor: list(mr.reviewers).map((r) => str(r.username)).filter((n) => n && !approvedBy.includes(n)),
      needed: Number(approvals.data?.approvals_left) > 0,
    },
    comments: list(notes.data).filter((n) => n && !n.system && str(n.body)).map((n) => ({
      id: str(n.id), kind: n.position ? 'line' : 'comment', author: str(n.author?.username) || 'ghost', authorId: Number(n.author?.id) || 0, text: str(n.body),
      at: str(n.created_at), url: `${str(mr.web_url)}#note_${Number(n.id) || ''}`, mine: Boolean(login) && n.author?.username === login, insider: false,
      ...(n.position ? { where: `${str(n.position.new_path || n.position.old_path)}:${n.position.new_line || n.position.old_line || ''}`.replace(/:$/, ''), open: !n.resolved } : {}),
    })).sort(byTime),
    you: { name: login, author: Boolean(login) && mr.author?.username === login, canApprove: mr.state === 'opened' && Boolean(approvals.data?.user_can_approve), canMerge },
    merge: { state, why, methods, preferred: squash === 'default_on' || squash === 'always' ? 'squash' : methods[0]?.id || '', siteWillMerge: Boolean(mr.merge_when_pipeline_succeeds) },
  };
}

/** Everything a person needs to decide about one pull request, or `{ available: false, reason }`. */
export async function readPull(cwd, number, options = {}) {
  const num = pullNumber(number);
  const site = await detectSite(cwd, options);
  if (site.reason) return unavailable(site.reason);
  const pull = await (site.id === 'gitlab' ? readGitLabPull : readGitHubPull)(site, num);
  if (pull.available === false) return { ...pull, site: site.id, siteName: site.name };
  return { ok: true, available: true, number: num, ref: `${site.short}${num}`, site: site.id, siteName: site.name, kind: site.one, root: site.root, ...pull };
}

export async function readPullDiff(cwd, number, options = {}) {
  const num = pullNumber(number);
  const site = await detectSite(cwd, options);
  if (site.reason) throw statusError(400, site.reason);
  const res = await site.run(site.id === 'gitlab' ? ['mr', 'diff', String(num), '--raw', '--color=never'] : ['pr', 'diff', String(num), '--color', 'never'], { maxBuffer: LIST_BUFFER });
  if (!res.ok) throw statusError(502, `The changes could not be read. ${whyNot(site, res)}`);
  const { text, truncated } = truncateUtf8Bytes(res.stdout, MAX_DIFF_BYTES);
  return { ok: true, scope: 'pull', number: num, ref: `${site.short}${num}`, files: parseUnifiedDiff(res.stdout), diff: text, truncated };
}

// ---------------- What only a person may do ----------------

/** Reads it again right before acting: what the person saw has to be what is there. */
async function openPull(cwd, number, options, { sha = '', base = '' } = {}) {
  const pull = await readPull(cwd, number, options);
  if (!pull.available) throw statusError(502, pull.reason);
  if (pull.state !== 'open') throw statusError(409, `This ${pull.kind} is already ${pull.state}.`);
  if (sha && sha !== pull.sha) throw statusError(409, 'New commits arrived since you opened it. Look at them first.');
  if (base && base !== pull.base) throw statusError(409, `It now goes into ${pull.base}, not ${base}. Look again first.`);
  return pull;
}

export async function reviewPull(cwd, number, { verdict, text = '', sha = '' } = {}, options = {}) {
  const words = str(text);
  if (!['approve', 'changes', 'comment'].includes(verdict)) throw statusError(400, "verdict must be 'approve', 'changes' or 'comment'");
  if (words.length > MAX_TEXT) throw statusError(400, `Keep it under ${MAX_TEXT.toLocaleString('en')} characters.`);
  if (verdict !== 'approve' && !words) throw statusError(400, verdict === 'changes' ? 'Say what should change.' : 'Write a comment first.');
  if (verdict !== 'comment' && !sha) throw statusError(400, 'sha is required: the commit you looked at');
  const site = await detectSite(cwd, options);
  // On GitLab such a line is an order (/merge, /approve, /close), not a comment.
  if (site.id === 'gitlab' && /^[ \t]*\/[a-z]/im.test(words)) throw statusError(400, 'GitLab runs a line that starts with / as a command. Put a word in front of it.');
  const pull = await openPull(cwd, number, options, { sha: verdict === 'comment' ? '' : sha });
  if (verdict !== 'comment' && pull.you.author) throw statusError(400, `This is your own ${pull.kind}, so you can only comment on it.`);
  const num = String(pull.number);
  const must = (res) => { if (res.error) throw statusError(502, `${site.name} did not take it. ${res.error}`); return res; };

  if (site.id === 'github') {
    if (verdict === 'comment') {
      const res = await site.run(['pr', 'comment', num, '--body-file', '-'], { input: words, timeout: WRITE_TIMEOUT_MS });
      must({ error: res.ok ? '' : whyNot(site, res) });
    } else {
      must(await readJson(site, ['api', ...ghHost(site), '--method', 'POST', `repos/{owner}/{repo}/pulls/${num}/reviews`, '--input', '-'], {
        input: JSON.stringify({ commit_id: sha, event: verdict === 'approve' ? 'APPROVE' : 'REQUEST_CHANGES', body: words }), timeout: WRITE_TIMEOUT_MS,
      }));
    }
    return { ok: true, verdict };
  }
  const mrPath = `projects/:fullpath/merge_requests/${num}`;
  if (verdict === 'approve') must(await glabSend(site, 'POST', `${mrPath}/approve`, { sha }));
  if (words) must(await glabSend(site, 'POST', `${mrPath}/notes`, { body: words }));
  if (verdict !== 'changes') return { ok: true, verdict };
  const mark = await glabSend(site, 'POST', 'graphql', {
    query: 'mutation($path: ID!, $iid: String!) { mergeRequestRequestChanges(input: { projectPath: $path, iid: $iid }) { errors } }',
    variables: { path: site.path, iid: num },
  });
  const failed = mark.error || mark.data?.errors?.length || mark.data?.data?.mergeRequestRequestChanges?.errors?.length;
  return { ok: true, verdict, ...(failed ? { note: 'Your comment is there. This GitLab has no mark for asked changes.' } : {}) };
}

/** Merges exactly the commit the person looked at, in a way the repository allows. */
export async function mergePull(cwd, number, { method, sha, base } = {}, options = {}) {
  if (!sha || !base) throw statusError(400, 'sha and base are required: the commit and the branch you looked at');
  const pull = await openPull(cwd, number, options, { sha, base });
  if (!pull.merge.methods.some((m) => m.id === method)) throw statusError(400, 'This repository does not allow that way of merging.');
  if (pull.merge.state !== 'ready') throw statusError(409, `It cannot be merged now. ${pull.merge.why}.`);
  const site = await detectSite(cwd, options);
  const num = String(pull.number);
  const res = site.id === 'gitlab'
    ? await glabSend(site, 'PUT', `projects/:fullpath/merge_requests/${num}/merge`, { sha, squash: method === 'squash' })
    : await site.run(['pr', 'merge', num, `--${method}`, '--match-head-commit', sha], { timeout: WRITE_TIMEOUT_MS }).then((r) => ({ error: r.ok ? '' : whyNot(site, r) }));
  // A slow answer can hide that it worked, and a merge queue answers yes long before it merges. So look.
  const after = await readPull(cwd, number, options).catch(() => null);
  if (after?.state === 'merged') return { ok: true, merged: true, pull: after };
  if (res.error) throw statusError(502, `${site.name} did not merge it. ${res.error}`);
  return { ok: true, merged: false, pull: after?.available ? after : pull, note: `${site.name} took it and merges it in its own time.` };
}

/** Which of these people belong to the project. Only what they write may start an AI by itself. */
export async function insidersOf(cwd, comments, options = {}) {
  const inside = new Set(comments.filter((c) => c.insider).map((c) => c.author));
  const ask = new Map(comments.filter((c) => !c.insider && c.authorId).map((c) => [c.authorId, c.author]));
  if (!ask.size) return inside;
  const site = await detectSite(cwd, options);
  for (const [id, author] of [...ask].slice(0, 10)) {
    const res = site.id === 'gitlab' ? await glabGet(site, `projects/:fullpath/members/all/${id}`) : {};
    if (Number(res.data?.access_level) >= 30) inside.add(author); // Developer and above can change the code anyway.
  }
  return inside;
}

// ---------------- Lists, issues, feedback and new ones: GitHub as before, GitLab in the same shape ----------------

const GITLAB_LIST_STATE = { open: 'opened', closed: 'closed', merged: 'merged', all: 'all' };

async function gitLabList(site, kind, key, { state = 'open', limit = 25 } = {}, shape) {
  const wanted = GITLAB_LIST_STATE[str(state || 'open').toLowerCase()];
  if (!wanted || (kind === 'issues' && wanted === 'merged')) throw statusError(400, "state must be 'open', 'closed', or 'all'");
  const res = await glabGet(site, `projects/:fullpath/${kind}?state=${wanted}&per_page=${clampGhLimit(limit)}&order_by=updated_at`);
  if (!Array.isArray(res.data)) return { ok: true, available: false, site: 'gitlab', reason: res.error || 'GitLab sent an unexpected answer.', [key]: [] };
  return { ok: true, available: true, site: 'gitlab', [key]: res.data.map(shape) };
}

const gitLabIssue = (i) => ({
  number: Number(i?.iid) || 0, title: str(i?.title), state: i?.state === 'opened' ? 'OPEN' : 'CLOSED', labels: list(i?.labels).map(str).filter(Boolean),
  author: str(i?.author?.username), updatedAt: str(i?.updated_at), url: str(i?.web_url), body: String(i?.description || '').slice(0, 2000),
});

const onSite = async (cwd, options, github, gitlab, key) => {
  const site = await detectSite(cwd, options);
  if (site.reason && site.root) return { ok: true, available: false, reason: site.reason, [key]: [] };
  return site.id === 'gitlab' ? gitlab(site) : github();
};

export const listIssues = (cwd, { state, limit, ...options } = {}) => onSite(cwd, options,
  () => listGitHubIssues(cwd, { state, limit, ...options }), (site) => gitLabList(site, 'issues', 'issues', { state, limit }, gitLabIssue), 'issues');

export const listPulls = (cwd, { state, limit, ...options } = {}) => onSite(cwd, options,
  () => listGitHubPrs(cwd, { state, limit, ...options }),
  (site) => gitLabList(site, 'merge_requests', 'prs', { state, limit }, (m) => ({
    number: Number(m?.iid) || 0, title: str(m?.title), state: m?.state === 'opened' ? 'OPEN' : str(m?.state).toUpperCase(),
    headRefName: str(m?.source_branch), baseRefName: str(m?.target_branch), author: str(m?.author?.username), updatedAt: str(m?.updated_at),
    url: str(m?.web_url), isDraft: Boolean(m?.draft), reviewDecision: '', failedChecksCount: 0, checks: { total: 0, passed: 0, failed: 0, pending: 0, state: 'none' },
  })), 'prs');

/** One issue with its whole text. */
export async function readIssue(cwd, number, options = {}) {
  const num = pullNumber(number);
  const site = await detectSite(cwd, options);
  if (site.reason) throw statusError(400, site.reason);
  if (site.id === 'gitlab') {
    const res = await glabGet(site, `projects/:fullpath/issues/${num}`);
    if (!res.data?.iid) throw statusError(502, res.error || 'GitLab did not show this issue.');
    return { ...gitLabIssue(res.data), body: str(res.data.description), siteName: site.name };
  }
  const res = await readJson(site, ['issue', 'view', String(num), '--json', 'number,title,body,url,state']);
  if (!res.data?.number) throw statusError(502, res.error || 'GitHub did not show this issue.');
  return { number: num, title: str(res.data.title), body: str(res.data.body), url: str(res.data.url), state: str(res.data.state), siteName: site.name };
}

const REASON = { fail: 'FAILURE' };

/** Failed checks and comments of one pull request, as the review picker and the AIs get them. */
export async function readFeedback(cwd, number, { review = false, ...options } = {}) {
  const site = await detectSite(cwd, options);
  if (site.id !== 'gitlab') return getPrFeedback(cwd, number, { ...options, review });
  const pull = await readPull(cwd, number, options);
  const none = { pr: null, failedChecks: [], reviewComments: [], summaryMarkdown: '' };
  if (!pull.available) return { ...none, ok: false, available: false, ghMissing: Boolean(pull.missing), reason: pull.reason };
  const failedChecks = pull.checks.items.filter((c) => c.state === 'fail').map((c) => ({ name: c.name, state: REASON[c.state], link: c.link }));
  const open = pull.comments.filter((c) => c.open !== false);
  const pr = { number: pull.number, title: pull.title, url: pull.url, headRefName: pull.branch, baseRefName: pull.base, checks: pull.checks };
  if (review) {
    const items = [
      ...failedChecks.map((c) => ({ kind: 'check', label: c.name, detail: c.state, link: c.link })),
      ...open.slice().reverse().map((c) => ({ kind: c.kind === 'line' ? 'thread' : 'comment', label: c.where || c.author, detail: c.where ? `${c.author}: ${c.text}` : c.text, link: c.url })),
    ];
    const header = [`Merge request !${pull.number} · ${pull.title}`, pull.url, `${pull.branch} · ${pull.sha}`].join('\n');
    const id = crypto.createHash('sha256').update(JSON.stringify([header, items])).digest('hex');
    for (const item of items) if (item.detail.length > 2000) item.detail = `${item.detail.slice(0, 2000)}… [excerpt]`;
    return { ok: true, available: true, pr, review: { header, items, warnings: [], id } };
  }
  const reviewComments = open.map((c) => ({ author: c.author, body: c.text.slice(0, 2000), createdAt: c.at, state: 'COMMENT' }));
  const summaryMarkdown = [
    `### Merge request !${pull.number}: ${pull.title}`, ...failedChecks.map((c) => `- ${c.name}: failed`), ...reviewComments.map((c) => `- ${c.author}: ${oneLine(c.body, 400)}`),
  ].join('\n');
  return { ok: true, available: true, pr, failedChecks, reviewComments, summaryMarkdown };
}

/** The pull request of the branch that is checked out, if it has one. */
export async function branchPull(cwd, options = {}) {
  const site = await detectSite(cwd, options);
  if (site.id !== 'gitlab') return getPrStatus(cwd, options);
  const branch = (await execGit(['symbolic-ref', '--quiet', '--short', 'HEAD'], site.root, { env: options.env })).stdout.trim();
  const none = { ok: true, hasPr: false, pr: null, checks: { total: 0, passed: 0, failed: 0, pending: 0, state: 'none' } };
  if (!branch) return none;
  const res = await glabGet(site, `projects/:fullpath/merge_requests?state=opened&per_page=1&source_branch=${encodeURIComponent(branch)}`);
  if (!Array.isArray(res.data)) return { ok: false, ghMissing: Boolean(res.missing), error: res.error || 'GitLab sent an unexpected answer.' };
  const mr = res.data[0];
  if (!mr) return none;
  const pr = { number: Number(mr.iid), title: str(mr.title), url: str(mr.web_url), state: 'OPEN', isDraft: Boolean(mr.draft), headRefName: branch, baseRefName: str(mr.target_branch) };
  return { ok: true, hasPr: true, pr, checks: none.checks };
}

export async function openNewPull(cwd, draft, options = {}) {
  const site = await detectSite(cwd, options);
  if (site.id !== 'gitlab') return createPr(cwd, { ...draft, ...options });
  return createPr(cwd, {
    ...draft, ...options, ghBin: options.glabBin || 'glab',
    // A description that is only "-" would make glab open an editor.
    argsFor: ({ title, body, base, draft: isDraft }) => ['mr', 'create', '--title', title, '--description', body === '-' ? '' : body, '--push=false', ...(base ? ['--target-branch', base] : []), ...(isDraft ? ['--draft'] : []), '--yes'],
    missing: 'GitLab CLI (glab) is not installed or not on PATH',
  });
}
