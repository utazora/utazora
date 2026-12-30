import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layoutFor, roomStatus } from '../src/public/assets/side-rooms.js';
import { loadSideRooms, loadSplitMode, saveSideRooms, takeOldSecondRoom } from '../src/public/assets/ux.js';

function store(entries = {}) {
  const data = new Map(Object.entries(entries));
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}

test('rooms side by side: every room keeps enough width, and four stand two by two until the window is wide', () => {
  assert.equal(layoutFor(1, 2000), 'one');
  assert.deepEqual([2, 3, 4].map((n) => layoutFor(n, 1190, 760)), ['cols', 'cols', 'grid']);
  assert.deepEqual([2, 3, 4].map((n) => layoutFor(n, 1670, 940)), ['cols', 'cols', 'cols']);
  assert.deepEqual([2, 3, 4].map((n) => layoutFor(n, 900, 760)), ['cols', 'left', 'grid']);
  assert.equal(layoutFor(2, 560, 760), 'rows');
  assert.equal(layoutFor(4, 480, 760), 'one');
  assert.equal(layoutFor(4, 1190, 300), 'cols', 'a low window has no space for two rows');
  assert.equal(layoutFor(4, 900, 300), 'one');
});

test('rooms side by side: the choice is kept per project session, and an unreadable one counts as none', () => {
  const storage = store();
  saveSideRooms(storage, 'default', { main: 'general', rooms: ['website', 'words'], share: 0.4 });
  saveSideRooms(storage, 'shop', { main: 'shop__general', rooms: ['shop__orders'] });
  assert.deepEqual(loadSideRooms(storage, 'default'), { main: 'general', rooms: ['website', 'words'], share: 0.4 });
  assert.deepEqual(loadSideRooms(storage, 'shop'), { main: 'shop__general', rooms: ['shop__orders'], share: 0 });
  saveSideRooms(storage, 'shop', { main: 'shop__orders', rooms: [] });
  assert.deepEqual(loadSideRooms(storage, 'shop'), { main: 'shop__orders', rooms: [], share: 0 });
  for (const broken of ['{', '[]', '{"default":7}', '{"default":{"rooms":[1,null,"a","a"],"main":{},"share":9}}']) {
    const { main, rooms, share } = loadSideRooms(store({ ahub_side_rooms_v1: broken }), 'default');
    assert.deepEqual([main, share], ['', 0]);
    assert.deepEqual(rooms, broken.includes('"a"') ? ['a'] : []);
  }
});

test('rooms side by side: the second room of the old split view is taken over once', () => {
  const storage = store({ ahub_split_mode_v1: 'room' });
  assert.equal(loadSplitMode(storage), 'off');
  assert.equal(takeOldSecondRoom(storage), true);
  assert.equal(takeOldSecondRoom(storage), false);
  const diff = store({ ahub_split_mode_v1: 'diff' });
  assert.equal(takeOldSecondRoom(diff), false);
  assert.equal(loadSplitMode(diff), 'diff');
});

test('rooms side by side: a room says the most urgent thing first', () => {
  const at = (minute) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
  const said = (seq, sender, extra = {}) => ({ seq, sender, body: 'x', kind: 'chat', created_at: at(seq), ...extra });
  const run = (agent, approvals = []) => ({ agent, status: 'running', approvals });
  const status = (room) => { const { kind, agent } = roomStatus(room); return `${kind} ${agent}`.trim(); };
  const answered = [said(1, 'human'), said(2, 'claude')];

  assert.equal(status({}), '');
  assert.equal(status({ messages: [said(1, 'human')] }), '');
  assert.equal(status({ messages: answered }), 'answered claude');
  assert.equal(status({ messages: [...answered, said(3, 'human')] }), '', 'a new question empties the ring');
  assert.equal(status({ messages: [...answered, said(3, 'riley')], me: 'riley' }), '', 'also the question of a teammate on their own screen');
  assert.equal(status({ messages: [...answered, said(3, 'system'), said(4, 'codex', { deleted_at: at(5) })] }), 'answered claude');
  assert.equal(status({ messages: answered, runs: [run('codex')] }), 'works codex');
  assert.equal(status({ messages: answered, runs: [run('codex'), run('claude', [{ status: 'pending', tool_name: 'Bash' }])] }), 'waits claude');
  assert.equal(status({ messages: answered, runs: [run('claude', [{ status: 'approved', tool_name: 'Bash' }])] }), 'works claude');
  assert.equal(status({ messages: [said(1, 'claude', { kind: 'proposal' }), said(2, 'codex')] }), 'waits claude');
  assert.equal(status({ messages: [said(1, 'claude', { kind: 'proposal', proposal_status: 'approved' }), said(2, 'codex')] }), 'answered codex');
  assert.equal(status({ messages: [said(1, 'claude', { kind: 'proposal' }), said(2, 'codex')], owner: false }), 'answered codex', 'a proposal waits for the owner only');
  assert.equal(status({ messages: answered, failed: [{ agent: 'codex', finished_at: at(3) }] }), 'failed codex');
  assert.equal(status({ messages: answered, failed: [{ agent: 'codex', finished_at: at(1) }] }), 'answered claude', 'an answer that came later counts');

  assert.equal(roomStatus({ messages: answered }).text, '', 'the words go once somebody looked');
  assert.notEqual(roomStatus({ messages: answered, fresh: true }).text, '');
});
