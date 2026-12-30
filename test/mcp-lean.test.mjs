// What an AI reads back from the room: everything it needs, once, and nothing it pays for without need.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HubDB } from '../src/db.mjs';
import { MCP_TOOLS, executeTool } from '../src/mcp-core.mjs';
import { leanResult, shorten } from '../src/mcp-lean.mjs';

const size = (v) => JSON.stringify(v).length;
/** Every field with nothing in it, with its path. */
const empties = (v, at = '') => (v && typeof v === 'object'
  ? Object.entries(v).flatMap(([k, x]) => (x == null || x === '' ? [`${at}.${k}`] : empties(x, `${at}.${k}`))) : []);

function room(t) {
  const db = new HubDB(':memory:');
  t.after(() => db.close());
  const runtime = {
    db, config: { defaultHuman: 'human', aliases: {} }, getActiveWaiters: () => new Map(),
    postAndBroadcast: (m) => ({ message: db.postMessage(m), bus_delivered: [] }),
  };
  return { db, use: async (name, args) => leanResult(name, await executeTool(runtime, name, args)) };
}

test('posting tells an AI the number and who got it, not its own words', async (t) => {
  const { use } = room(t);
  const body = 'I moved the parser to its own file. '.repeat(40);
  const answer = await use('hub_post', { from: 'codex', channel: 'general', body });
  assert.ok(answer.message.seq > 0);
  assert.equal(JSON.stringify(answer).includes('parser'), false);
  assert.ok(size(answer) < 300, `${size(answer)} characters`);
});

test('a message is read whole, without empty fields and without how it was run', async (t) => {
  const { db, use } = room(t);
  const first = db.postMessage({ channel: 'general', sender: 'human', body: 'Who takes the login page?' });
  db.postMessage({
    channel: 'general', sender: 'codex', to: ['claude'], reply_to: first.seq, body: 'I do.',
    meta: { managed: true, run_id: 'run_1', status: 'done', model: 'gpt', cost_usd: 0.2, usage: { input_tokens: 9 }, timeline: [{ type: 'tool', name: 'Bash' }], diff_files: 1, diff_file_list: [{ path: 'src/login.js', additions: 3, deletions: 0 }], check: { by: 'claude', state: 'ready', stale: true, ask: 9 } },
  });
  const { messages } = await use('hub_read', { channel: 'general', since_seq: 0 });
  const reply = messages.find((m) => m.sender === 'codex');
  assert.equal(reply.body, 'I do.');
  assert.deepEqual(reply.to, ['claude']);
  assert.match(reply.replies_to, /^@human: Who takes the login page/);
  assert.deepEqual(reply.meta, { changed_files: ['src/login.js'], check: 'claude: the files changed since' });
  assert.deepEqual(empties(messages), []);
});

test('catching up on a long room stays readable: the newest whole, the older ones cut with a way to the rest', async (t) => {
  const { db, use } = room(t);
  for (let i = 0; i < 30; i++) db.postMessage({ channel: 'general', sender: 'codex', body: `${i} ${'word '.repeat(1000)}` });
  const { messages } = await use('hub_read', { channel: 'general', since_seq: 0, limit: 30 });
  assert.equal(messages.length, 30);
  assert.ok(size(messages) < 70_000, `${size(messages)} characters`);
  assert.equal(messages.at(-1).body.length, `29 ${'word '.repeat(1000)}`.trimEnd().length, 'the newest is whole');
  assert.match(messages[0].body, new RegExp(`… \\[[\\d,]+ more characters: hub_thread seq ${messages[0].seq}\\]$`));
  const { root } = await use('hub_thread', { seq: messages[0].seq });
  assert.ok(root.body.length > 4900, 'and there is the rest');
});

test('a message with a picture says so', async (t) => {
  const { db, use } = room(t);
  db.postMessage({ channel: 'general', sender: 'codex', body: 'See', screenshots: [{ mime: 'image/png', image: Buffer.from('89504e470d0a1a0a', 'hex') }] });
  const { messages } = await use('hub_read', { channel: 'general', since_seq: 0 });
  assert.equal(messages.at(-1).screenshots, 1);
});

test('a cut never splits a word or an emoji, and a little too long is not cut', () => {
  assert.equal(shorten('a'.repeat(120), 100, 1).length, 120);
  assert.match(shorten('seven77 '.repeat(20), 101, 7), /^(seven77 ){11}seven77… \[65 more characters: hub_thread seq 7\]$/);
  assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(shorten('🌸'.repeat(100), 51, 1)), false);
});

test('starting in a room names who is away and keeps old open questions to the newest five', async (t) => {
  const { db, use } = room(t);
  for (let i = 0; i < 12; i++) db.upsertAgent({ id: `old${i}`, display_name: `Old ${i}` });
  db.db.prepare("UPDATE agents SET last_seen = '2020-01-01T00:00:00.000Z'").run();
  for (let i = 0; i < 9; i++) db.postMessage({ channel: 'general', sender: 'codex', kind: 'proposal', body: `Plan ${i} ${'x '.repeat(400)}` });
  const start = await use('hub_session_start', { agent: 'claude' });
  assert.equal(start.pending_proposals.length, 5);
  assert.match(start.pending_proposals[0].body, /^Plan 8 /);
  assert.equal(start.pending_proposals_count, 9);
  assert.ok(start.away_agents.includes('old3'));
  assert.equal(start.agents.some((a) => a.id === 'old3'), false);
  assert.ok(Array.isArray(start.active_claims) && Array.isArray(start.pending_acks), 'a list that is empty is still a list');
});

test('the tools stay short: an AI carries them in every single turn', () => {
  assert.ok(size(MCP_TOOLS) < 48_000, `${size(MCP_TOOLS)} characters`);
  for (const tool of MCP_TOOLS) assert.ok(tool.description.length < 420, `${tool.name}: ${tool.description.length}`);
});
