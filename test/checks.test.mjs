// "Have it checked": one AI looks at what another one changed. The verdict holds for the files as they were, and two AIs
// that check each other by themselves always stop.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { suite, test } from 'node:test';
import { MAX_ROUNDS, printOf, verdictOf } from '../src/checks.mjs';
import { createHubServer } from '../src/server.mjs';

const TOKEN = 'ahub_test_token_checks_0123456789abcdef0123456789';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, label, timeoutMs = 12_000) {
  for (const end = Date.now() + timeoutMs; Date.now() < end; await sleep(15)) {
    const value = await check();
    if (value) return value;
  }
  throw new Error(`timed out waiting for ${label}`);
}

/** A room with `writer`, who changes app.js on every turn, and `reader`, who says what `answers` holds. */
async function room(t, { answers = [], reader = null } = {}) {
  const dataDir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-checks-'));
  const rootDir = path.join(dataDir, 'project');
  fs.mkdirSync(rootDir);
  const file = path.join(rootDir, 'app.js');
  fs.writeFileSync(file, 'one\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: rootDir, stdio: 'ignore' });
  git('init', '-q'); git('add', '.'); git('commit', '-qm', 'first');
  let edits = 0;
  const hub = createHubServer({
    host: '127.0.0.1', port: 0, dataDir, rootDir, token: TOKEN, seed: true, bridgeEnabled: false, autoWakeEnabled: false, automationsAutoStart: false,
    runnerSessionFactory: (_provider, opts) => {
      const session = Object.assign(new EventEmitter(), {
        persistent: true, alive: true, supportsLiveOverride: () => true, interrupt: () => true,
        async stop() { session.alive = false; },
        sendTurn() {
          queueMicrotask(async () => {
            let text = 'I changed app.js.';
            if (opts.config.id === 'writer') fs.appendFileSync(file, `edit ${++edits}\n`);
            else { text = answers.shift() ?? 'READY'; await reader?.({ file }); }
            session.emit('text', { delta: text });
            session.emit('turn_end', { ok: true, resultText: '', costUsd: 0, usage: null, sessionId: 's', error: null, denials: [] });
          });
        },
      });
      return session;
    },
  });
  const { url } = await hub.listen();
  t.after(async () => {
    await hub.close();
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  const request = async (method, route, body, headers) => {
    const res = await fetch(`${url}${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, json: await res.json().catch(() => ({})), cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
  };
  const { cookie } = await request('POST', '/api/auth/login', { token: TOKEN });
  const owner = (method, route, body) => request(method, route, body, { Cookie: cookie });
  for (const id of ['writer', 'reader']) {
    const made = await owner('POST', '/api/runner/agents', { id, provider: 'claude', command: [process.execPath, 'x'], hubTools: false, contextMessages: 0, cwd: rootDir });
    assert.ok(made.status < 300, JSON.stringify(made.json));
  }
  const from = (sender) => hub.db.readMessages({ channel: 'general', limit: 200 }).filter((m) => m.sender === sender && !m.meta?.managed_notice);
  const r = {
    hub, file, owner, request, from,
    message: (seq) => hub.db.getMessage(seq),
    /** The writer's reply to a new order. */
    async change() {
      const before = from('writer').length;
      await owner('POST', '/api/messages', { channel: 'general', sender: 'human', body: '@writer change it' });
      return until(() => from('writer')[before]?.meta.diff_files && from('writer')[before], 'the change');
    },
    settled: (seq, state) => until(() => hub.db.getMessage(seq).meta.check?.state === state && hub.db.getMessage(seq), `check ${state} on #${seq}`),
  };
  return r;
}

suite('one AI checks what another one changed', { concurrency: 4 }, () => {
  test('a verdict is read from the start of an answer and never made up', () => {
    for (const [text, verdict] of [
      ['READY', 'ready'], ['**READY** Nothing to add.', 'ready'], ['Ready. All 12 tests pass.', 'ready'], ['@human READY\nfine', 'ready'], ['✅ READY', 'ready'], ['Verdict: ready', 'ready'],
      ['I read both files.\n\n**CHANGES NEEDED**\n- app.js:3', 'changes'], ['# Changes needed', 'changes'], ['NOT READY: app.js:3 throws', 'changes'], ['Not ready yet', 'changes'],
      ['', ''], ['It looks good to me', ''], ['I am ready to start.', ''], ['Already fixed', ''], ['The changes needed some time', ''], ['ALREADY DONE', ''],
    ]) assert.equal(verdictOf(text), verdict, JSON.stringify(text));
  });

  test('the check names no other AI by @, and READY holds until a checked file changes', async (t) => {
    const r = await room(t, { answers: ['READY. I ran the tests.'] });
    const change = await r.change();
    assert.deepEqual([change.meta.diff_files, change.meta.diff_file_list.map((f) => f.path)], [1, ['app.js']], 'the reply says what it changed');
    const asked = await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    assert.equal(asked.status, 201);
    assert.deepEqual(asked.json.message.to, ['reader']);
    assert.deepEqual(asked.json.message.mentions, ['reader'], 'the writer is not called as well');
    assert.match(asked.json.message.body, /edit nothing/);
    const checked = await r.settled(change.seq, 'ready');
    const answer = r.message(checked.meta.check.answer);
    assert.equal(answer.sender, 'reader');
    assert.equal(answer.meta.verdict.of, change.seq);

    await r.owner('POST', '/api/checks/refresh', { channel: 'general' });
    assert.equal(r.message(change.seq).meta.check.stale, undefined, 'the same files keep the seal');
    fs.appendFileSync(r.file, 'by hand\n');
    await r.owner('POST', '/api/checks/refresh', { channel: 'general' });
    assert.equal(r.message(change.seq).meta.check.stale, true);
    assert.equal(r.from('writer').length, 1, 'nobody else was started');
  });

  test('a later change by any AI ends the seal without anybody looking', async (t) => {
    const r = await room(t);
    const first = await r.change();
    await r.owner('POST', '/api/checks', { seq: first.seq, checker: 'reader' });
    await r.settled(first.seq, 'ready');
    await r.change();
    await until(() => r.message(first.seq).meta.check.stale, 'the seal to end');
  });

  test('what was found goes back to the writer on one press, and only once it was found', async (t) => {
    const r = await room(t, { answers: ['CHANGES NEEDED\n- app.js:2 is wrong'] });
    const change = await r.change();
    assert.equal((await r.owner('POST', '/api/checks/fix', { seq: change.seq })).status, 404);
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    const { meta } = await r.settled(change.seq, 'changes');
    await sleep(100);
    assert.equal(r.from('writer').length, 1, 'nothing starts by itself');
    const fix = await r.owner('POST', '/api/checks/fix', { seq: meta.check.answer });
    assert.equal(fix.status, 201);
    assert.deepEqual(fix.json.message.mentions, ['writer']);
    await until(() => r.from('writer').length === 2, 'the fix');
    assert.equal(r.message(meta.check.answer).meta.verdict.fix, fix.json.message.seq);
    assert.equal(r.from('reader').length, 1, 'the second look waits for you');
  });

  test('a checker who edits gets no seal', async (t) => {
    const r = await room(t, { answers: ['READY, I fixed a typo.'], reader: ({ file }) => fs.appendFileSync(file, 'typo\n') });
    const change = await r.change();
    await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'reader' });
    await r.settled(change.seq, 'edited');
  });

  test('a room that always checks starts by itself and stops after two rounds', async (t) => {
    const r = await room(t, { answers: Array(9).fill('CHANGES NEEDED: app.js:2') });
    assert.equal((await r.owner('PATCH', '/api/channels/general', { checker: 'reader' })).json.channel.checker, 'reader');
    const change = await r.change();
    await until(() => r.from('reader').length === MAX_ROUNDS && r.from('writer').length === MAX_ROUNDS, 'both rounds');
    await sleep(400);
    assert.equal(r.from('reader').length, MAX_ROUNDS);
    assert.equal(r.from('writer').length, MAX_ROUNDS, 'the last word is yours');
    assert.equal(r.message(change.seq).meta.check.round, 1);
    const mine = r.from('human').filter((m) => m.meta.by_itself);
    assert.equal(mine.length, 3, 'two checks and one fix');
    assert.ok(mine.every((m) => m.subject === 'Started by itself'));

    await r.owner('PATCH', '/api/channels/general', { checker: '' });
    await r.change();
    await sleep(200);
    assert.equal(r.from('reader').length, MAX_ROUNDS, 'switched off is off');
  });

  test('only the person can switch it on, and nobody checks their own work', async (t) => {
    const r = await room(t);
    const change = await r.change();
    const bearer = { Authorization: `Bearer ${TOKEN}`, 'X-Agent-Id': 'reader' };
    assert.equal((await r.request('PATCH', '/api/channels/general', { checker: 'reader' }, bearer)).status, 403);
    assert.equal((await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'writer' })).status, 400);
    assert.equal((await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'nobody-here' })).status, 400);
    assert.equal((await r.owner('POST', '/api/checks', { seq: 99999, checker: 'reader' })).status, 404);
    const mine = r.from('human')[0];
    assert.equal((await r.owner('POST', '/api/checks', { seq: mine.seq, checker: 'reader' })).status, 404);
  });

  test('an AI in its own app answers in the thread, and a restart in between changes nothing', async (t) => {
    const r = await room(t);
    r.hub.db.upsertAgent({ id: 'outsider', display_name: 'Outsider' });
    const change = await r.change();
    const { json } = await r.owner('POST', '/api/checks', { seq: change.seq, checker: 'outsider' });
    assert.equal(json.message.reply_to, change.reply_to ?? change.seq);
    const answer = (body) => r.request('POST', '/api/messages', { channel: 'general', sender: 'outsider', body, reply_to: json.message.seq }, { Authorization: `Bearer ${TOKEN}` });
    await answer('Looking at it now.');
    await sleep(50);
    assert.equal(r.message(change.seq).meta.check.state, 'asked', 'a first word is not the verdict');
    await answer('READY');
    await r.settled(change.seq, 'ready');
  });

  test('a missing file is part of what was checked', async (t) => {
    const dir = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'ahub-print-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'a'), '1');
    const before = await printOf(dir, ['a', 'b']);
    assert.equal(await printOf(dir, ['b', 'a']), before);
    fs.writeFileSync(path.join(dir, 'b'), '');
    assert.notEqual(await printOf(dir, ['a', 'b']), before);
  });
});
