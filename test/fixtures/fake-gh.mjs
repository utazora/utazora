#!/usr/bin/env node
// Fake GitHub CLI for tests: `gh api --include …` against one repository in the JSON file that FAKE_GH_STATE names.
// Like gh, it prints the status line, the headers and the body, and ends with 1 for anything but 2xx.
// The file is read on every call: { login, signedOut, offline, limited, repo, push, permissions: { login: 'write' }, issues, comments, events, closed }
// Every call is added to `<file>.log`, one JSON line each.
import crypto from 'node:crypto';
import fs from 'node:fs';

const file = process.env.FAKE_GH_STATE;
const s = JSON.parse(fs.readFileSync(file, 'utf8'));
const argv = process.argv.slice(2);
const flag = (name) => argv[argv.indexOf(name) + 1];
if (argv[0] !== 'api') process.exit(2);
const etag = argv.map((a) => /^If-None-Match: (.+)$/.exec(a)?.[1]).find(Boolean);
const method = argv.includes('--method') ? flag('--method') : 'GET';
const path = argv.find((a, i) => i > 0 && !a.startsWith('-') && !['--hostname', '--method', '-H', '--input'].includes(argv[i - 1]));
const body = argv.includes('--input') ? JSON.parse(fs.readFileSync(0, 'utf8')) : null;

function answer(status, json, headers = {}) {
  fs.appendFileSync(`${file}.log`, `${JSON.stringify({ method, path, status, etag: Boolean(etag), ...(body ? { body } : {}) })}\n`);
  const lines = Object.entries({ 'Content-Type': 'application/json', ...headers }).map(([k, v]) => `${k}: ${v}`);
  fs.writeSync(1, `HTTP/2.0 ${status} Status\r\n${lines.join('\r\n')}\r\n\r\n${status === 304 ? '' : JSON.stringify(json)}`);
  if (status >= 300) fs.writeSync(2, `gh: HTTP ${status}\n`);
  process.exit(status < 300 ? 0 : 1);
}

if (s.signedOut) { fs.writeSync(2, 'To get started with GitHub CLI, please run:  gh auth login\n'); process.exit(4); }
if (s.offline) { fs.writeSync(2, 'error connecting to api.github.com\n'); process.exit(1); }
if (s.limited) answer(403, { message: 'API rate limit exceeded' }, { 'X-Ratelimit-Remaining': '0', 'X-Ratelimit-Reset': String(Math.ceil(Date.now() / 1000) + 120) });

const list = (rows) => {
  const url = new URL(path, 'http://x/');
  const size = Number(url.searchParams.get('per_page')) || 30;
  const page = Number(url.searchParams.get('page')) || 1;
  const json = [...rows].sort((a, b) => b.id - a.id).slice((page - 1) * size, page * size);
  const tag = `W/"${crypto.createHash('sha1').update(JSON.stringify(json)).digest('hex')}"`;
  if (etag === tag) answer(304, null, { Etag: tag });
  answer(200, json, { Etag: tag, 'X-Poll-Interval': '0' });
};

const at = path.split('?')[0];
const repo = `repos/${s.repo}`;
if (at === 'user') answer(200, { login: s.login });
if (at === 'graphql') answer(200, { data: { node: { editor: s.editors?.[body.variables.id] ? { login: s.editors[body.variables.id] } : null } } });
if (at === repo) answer(200, { full_name: s.repo, permissions: { push: s.push !== false } });
if (at === `${repo}/issues`) list(s.issues || []);
if (at === `${repo}/issues/comments`) list(s.comments || []);
if (at === `${repo}/issues/events`) list(s.events || []);
let m = new RegExp(`^${repo}/collaborators/([^/]+)/permission$`).exec(at);
if (m) {
  if (s.push === false) answer(403, { message: 'Must have push access to view collaborator permission.' });
  answer(200, { permission: s.permissions?.[m[1].toLowerCase()] || 'read' });
}
m = new RegExp(`^${repo}/issues/(\\d+)(/comments)?$`).exec(at);
const issue = m && (s.issues || []).find((i) => i.number === Number(m[1]));
if (m && !issue) answer(404, { message: 'Not Found' });
if (m && !m[2]) answer(200, issue);
if (m && method === 'POST') {
  if (s.closed) answer(410, { message: 'Locked' });
  const comment = {
    id: Math.max(0, ...(s.comments || []).map((c) => c.id)) + 1, body: body.body, user: { login: s.login, type: 'User' }, created_at: new Date().toISOString(),
    issue_url: `https://api.github.com/repos/${s.repo}/issues/${m[1]}`, html_url: `https://github.com/${s.repo}/issues/${m[1]}#issuecomment-new`,
  };
  comment.updated_at = comment.created_at;
  s.comments = [...(s.comments || []), comment];
  fs.writeFileSync(file, JSON.stringify(s));
  answer(201, comment);
}
answer(404, { message: 'Not Found' });
