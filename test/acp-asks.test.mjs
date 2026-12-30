// AIs that run everything unless they are told to ask: OpenCode and Goose. "Ask first" has to hold for them too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { AcpSession } from '../src/runners/adapters/acp.mjs';
import { openCodeAsks, openCodeRules } from '../src/runners/opencode-rules.mjs';

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-acp.mjs');

async function turn(t, text, { env = {}, ...config } = {}) {
  const cwd = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-acp-'));
  const session = new AcpSession({
    provider: 'acp', config: { id: 'x', approvalMode: 'ask', ...config }, cwd, systemPrompt: '',
    command: { file: process.execPath, prefixArgs: [FAKE] }, env: { ...process.env, HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: '', ...env },
  });
  t.after(async () => { await session.stop(); fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const tools = [], diffs = [], results = [];
  session.on('tool', (e) => tools.push(e)); session.on('diff', (e) => diffs.push(e.diff)); session.on('tool_result', (e) => results.push(e));
  const end = await new Promise((resolve) => { session.on('turn_end', resolve); session.sendTurn(text); });
  return { end, tools, diffs, results };
}

test('OpenCode starts with rules that make it ask before it writes or runs anything', async (t) => {
  const { end, tools } = await turn(t, 'LATE_COMMAND: npm test', { preset: 'opencode' });
  const { permission } = JSON.parse(/rules=(.*)$/s.exec(end.resultText)[1]);
  assert.equal(permission['*'], 'ask');
  assert.equal(Object.keys(permission)[0], '*', 'the last rule that fits counts, so this one comes first');
  for (const action of ['bash', 'shell', 'edit', 'write', 'webfetch', 'external_directory']) assert.ok(!(action in permission), `${action} falls under the first rule`);
  assert.equal(permission.read['*.env'], 'ask');
  // It says "shell" first and the command later: the list shows the command.
  assert.deepEqual(tools.map((e) => [e.name, e.summary, Boolean(e.update)]), [['shell', '', false], ['shell', 'npm test', true]]);
  assert.match((await turn(t, 'LATE_COMMAND: ls')).end.resultText, /rules=none$/, 'only OpenCode gets them');
});

test('what a person forbids OpenCode in its own settings stays forbidden', () => {
  const home = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-rules-')), folder = path.join(home, '.config', 'opencode');
  try {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'opencode.jsonc'), `{
      // mine, see https://opencode.ai
      "permissions": [
        { "action": "shell", "resource": "git push *", "effect": "deny" }, /* never */
        { "action": "shell", "resource": "*", "effect": "allow" },
      ],
    }`);
    const env = openCodeAsks({ HOME: home, USERPROFILE: home, OPENCODE_CONFIG_CONTENT: '{"model":"opencode/big-pickle","permission":{"*":"allow","read":{"secrets/*":"deny"},"webfetch":"deny"}}' });
    const given = JSON.parse(env.OPENCODE_CONFIG_CONTENT);
    assert.equal(given.model, 'opencode/big-pickle', 'the rest of what was given stays');
    assert.deepEqual(given.permission.shell, { '*': 'ask', 'git push *': 'deny' });
    assert.deepEqual(given.permission.webfetch, { '*': 'deny' });
    assert.deepEqual([given.permission['*'], given.permission.read['*'], given.permission.read['secrets/*']], ['ask', 'allow', 'deny']);
    assert.equal(openCodeRules([{}, null, { permission: 'allow' }])['*'], 'ask');
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('Goose is put in the mode that asks', async (t) => {
  const { end } = await turn(t, 'LATE_COMMAND: ls', { env: { FAKE_ACP_MODES: 'auto,approve,smart_approve,chat' } });
  assert.match(end.resultText, /^mode=approve /);
});

test('a file of three lines counts as three', async (t) => {
  const { diffs, results } = await turn(t, 'EDIT_FILE: a.txt');
  assert.match(diffs.at(-1), /^@@ -\d,\d+ \+\d,\d+ @@$/m);
  const lines = diffs.at(-1).split('\n'), edit = results.find((r) => r.fileEdit).fileEdit;
  assert.deepEqual([edit.additions, edit.deletions], [lines.filter((l) => /^\+(?!\+\+ )/.test(l)).length, lines.filter((l) => /^-(?!-- )/.test(l)).length]);
  assert.ok(!lines.some((l) => l === '+' || l === '-'), 'the end of the last line is no line');
});
