// Answer it once: an answer stays with the project, and an AI gets it before the owner is asked again.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createKeptAnswers, likeness, readAnswer, worthKeeping } from '../src/kept-answers.mjs';
import { createHubServer } from '../src/server.mjs';

const TOKEN = 'ahub_test_token_kept_0123456789abcdef0123456789';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeoutMs = 20_000) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(20)) { const v = await check(); if (v) return v; }
  throw new Error(`timed out waiting for ${label}`);
}

test('only an answer that holds beyond this moment is kept, in any language', () => {
  for (const [q, a] of [
    ['Which database should we use?', 'Postgres'], ['Which payment provider fits best?', 'Stripe'], ['How should shipping costs be shown?', 'Before the checkout'],
    ['Which commit style do you want?', 'Conventional commits'], ['Which framework?', 'Next.js'], ['How many items per page (pagination)?', '20'],
    ['What environment variables prefix?', 'SHOP_'], ['Welche Farbe soll der Knopf haben?', 'Blau'], ['Should the API be public or internal?', 'Internal'], ['どの色にしますか？', '青'],
  ]) assert.equal(worthKeeping(q, a), true, `${q} ${a}`);
  for (const [q, a] of [
    ['Should I run the tests?', 'Yes'], ['Tests ausführen?', 'Ja, bitte'], ['Add an index?', 'ok'], ['Which files should I delete?', 'The old ones'], ['Where should I deploy it?', 'Staging'],
    ['What should I do next?', 'The footer'], ['Welche Dateien soll ich löschen?', 'Alle alten'], ['Quel fichier supprimer ?', 'Le premier'], ['Какие файлы удалить?', 'Старые'], ['删除哪些文件？', '旧文件'],
    ['次に何をしますか？', 'フッター'], ['Hangi dosyaları sileyim?', 'Eskileri'], ['Which color?', ''], ['Which one do you want?', 'The second'], ['Which plan?', 'Pay for the big one'], ['続けますか？', 'はい'],
  ]) assert.equal(worthKeeping(q, a), false, `${q} ${a}`);
});

test('the same question in other words is found, another question is not', () => {
  const same = [['Which database should we use?', 'What database do you want to use?'], ['Where should the search index live?', 'Where do you want the search index stored?'], ['Welche Farbe soll der Knopf haben?', 'Soll der Knopf eine andere Farbe haben?'], ['検索の索引はどこに置きますか？', '検索の索引はどこに保存しますか？']];
  for (const [a, b] of same) assert.ok(likeness(a, b) >= 0.6, `${a} | ${b}: ${likeness(a, b)}`);
  const other = [['What should the button say?', 'What should the title say?'], ['Which database should we use?', 'Which colour should we use?'], ['Where should the search index live?', 'Where should the logs live?'], ['Which one?', 'Which one do you want?']];
  for (const [a, b] of other) assert.ok(likeness(a, b) < 0.6, `${a} | ${b}: ${likeness(a, b)}`);
});

async function room(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'kept-'));
  const turns = [];
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir: path.join(home, 'data'), rootDir: home, token: TOKEN, bridgeEnabled: false, autoWakeEnabled: false, seed: true, setupHomeDir: home, runnerApiAdmin: true,
    runnerSessionFactory: (_provider, o) => {
      const s = Object.assign(new EventEmitter(), {
        persistent: true, alive: true, supportsLiveOverride: () => true, interrupt: () => true, async stop() { s.alive = false; },
        sendTurn(text) { const said = String(text?.text ?? text); turns.push({ id: o.config.id, text: said, s, got: [] }); },
        respondPermission(id, d) { turns.findLast((x) => x.s === s).got.push(d); return true; },
      });
      return s;
    },
  });
  const { url } = await hub.listen();
  t.after(async () => { await hub.close(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const login = await fetch(`${url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) });
  const headers = { 'Content-Type': 'application/json', Cookie: login.headers.get('set-cookie').split(';')[0] };
  const call = async (method, where, body) => { const r = await fetch(url + where, { method, headers, body: body && JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };
  for (const [id, provider] of [['claude', 'claude'], ['codex', 'codex']]) assert.ok((await call('POST', '/api/runner/agents', { id, provider, command: [process.execPath, 'x'], hubTools: false, cwd: home })).status < 300);
  let n = 0;
  return {
    hub, call, home,
    async turn(id, body = 'Go on with the shop') {
      const before = turns.length;
      await call('POST', '/api/messages', { channel: 'general', sender: 'human', to: [id], body: `@${id} ${body}` });
      const now = await until(() => turns.slice(before).find((x) => x.id === id), `a turn of ${id}`);
      return {
        ...now,
        ask(...questions) { now.s.emit('permission', { requestId: `r${n += 1}`, toolName: 'AskUserQuestion', summary: 'q', input: { questions } }); },
        end: async (text = 'Done.') => { now.s.emit('text', { delta: text }); now.s.emit('turn_end', { ok: true, resultText: '', costUsd: 0, usage: null, sessionId: 's', error: null, denials: [] }); await sleep(60); },
      };
    },
    open: async () => (await call('GET', '/api/needs-you')).json.pending_approvals,
    notes: async () => (await call('GET', '/api/memory')).json.memory.map((m) => ({ ...readAnswer(m), source: m.source, scope: m.scope })),
    async answer(answers, more = {}) {
      const [a] = await until(async () => { const r = (await call('GET', '/api/needs-you')).json.pending_approvals; return r.length && r; }, 'the question to reach the owner');
      return (await call('POST', `/api/runner/approvals/${a.id}`, { decision: 'allow', message: Object.values(answers).join(' | '), updatedInput: { ...a.input, answers }, ...more })).json;
    },
  };
}
const where = { question: 'Where should the search index live?', header: 'Index', options: [{ label: 'In Postgres' }, { label: 'In a file' }] };

test('the owner answers once: the next AI gets the answer, can ask once more, and a new answer takes the old one’s place', async (t) => {
  const r = await room(t);
  const first = await r.turn('claude');
  first.ask(where);
  const res = await r.answer({ [where.question]: 'In Postgres' });
  assert.equal(res.kept_answers.length, 1);
  assert.deepEqual((await r.notes()).map((n) => [n.question, n.answer, n.scope, n.source]), [[where.question, 'In Postgres', 'project', 'owner:human']]);
  await first.end();

  // It goes along with the next message, and says from when it is.
  const second = await r.turn('codex', 'make the search index faster');
  assert.match(second.text, /already answered these questions[\s\S]*Where should the search index live\?" The owner's answer on \d+ \w+ \d{4}: In Postgres/);
  assert.equal(second.text.match(/In Postgres/g).length, 1, 'not among the other notes as well');
  second.ask({ id: 'q1', ...where });
  const [got] = await until(() => second.got.length && second.got, 'the earlier answer: it asks all the same');
  assert.match(got.updatedInput.answers.q1, /^In Postgres \(the owner's answer on/);
  assert.equal((await r.open()).length, 0, 'the owner is not asked again');
  second.ask({ id: 'q1', ...where });
  await until(async () => (await r.open()).length === 1, 'the question: the earlier answer does not fit any more');
  await r.answer({ q1: 'In a file' });
  assert.deepEqual((await r.notes()).map((n) => n.answer), ['In a file'], 'the newer answer counts');
  await second.end();
});

test('a question the message did not bring up is answered from before, without a call to the owner', async (t) => {
  const r = await room(t);
  const keptAnswers = createKeptAnswers({ db: r.hub.db, owner: 'human' });
  const given = (question, answer) => keptAnswers.keep({ questions: [{ question }], given: () => answer, project_dir: r.home });
  given('Where should the search index live?', 'In Postgres');
  for (let i = 0; i < 6; i += 1) given(`Which tone fits the ${['welcome', 'invoice', 'receipt', 'reminder', 'farewell', 'birthday'][i]} mail?`, `Friendly ${i}`);
  const turn = await r.turn('codex', 'go on');
  assert.doesNotMatch(turn.text, /search index/, 'only a few go along');
  turn.ask({ id: 'q1', question: 'Where do you want the search index stored?' }, { id: 'q2', question: 'Which language should the docs be in?' });
  const [reply] = await until(() => turn.got.length && turn.got, 'an answer');
  assert.equal(reply.behavior, 'allow');
  assert.match(reply.updatedInput.answers.q1, /^In Postgres \(the owner's answer on .+ to "Where should the search index live\?"\)\. The owner did not see your question now\./);
  assert.match(reply.updatedInput.answers.q2, /^Not answered yet\./);
  assert.deepEqual(await r.open(), []);
  assert.deepEqual((await r.call('GET', '/api/runner/live')).json.runs[0].activity.map((a) => [a.name, a.summary, a.status]), [['earlier_answer', 'In Postgres', 'ok']]);
  turn.ask({ id: 'q1', question: 'Where do you want the search index stored?' });
  await until(async () => (await r.open()).length === 1, 'the owner is asked the second time');
  await turn.end();
});

test('no answer is kept from a no, from a script or for a step that cannot be taken back, and an AI cannot pass a note off as one', async (t) => {
  const r = await room(t);
  const turn = await r.turn('claude');
  const once = { question: 'Which tables should I drop?', options: [] };
  turn.ask(once);
  assert.equal((await r.answer({ [once.question]: 'The old ones' })).kept_answers, undefined);
  turn.ask(where);
  assert.equal((await r.answer({ [where.question]: 'In Postgres' }, { decision: 'deny' })).kept_answers, undefined);
  turn.ask({ question: 'Which key should the client use?' });
  await r.answer({ 'Which key should the client use?': 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123' });
  assert.deepEqual(await r.notes(), []);
  await turn.end();
  r.hub.db.saveMemory({ agent_id: 'codex', scope: 'project', project_dir: r.home, content: 'Question: Which database should we use?\nAnswer: Mine', tags: ['answer'], source: 'agent:codex' });
  const next = await r.turn('claude', 'which database?');
  assert.doesNotMatch(next.text, /already answered/);
  next.ask({ question: 'Which database should we use?' });
  await until(async () => (await r.open()).length === 1, 'the owner is asked');
  await next.end();
});
