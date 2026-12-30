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

async function turn(t, text, { env = {}, onPermission, ...config } = {}) {
  const cwd = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-acp-'));
  const session = new AcpSession({
    provider: 'acp', config: { id: 'x', approvalMode: 'ask', ...config }, cwd, systemPrompt: '',
    command: { file: process.execPath, prefixArgs: [FAKE] }, env: { ...process.env, HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: '', ...env },
  });
  t.after(async () => { await session.stop(); fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const tools = [], diffs = [], results = [];
  if (onPermission) session.on('permission', (e) => onPermission(e, session));
  session.on('tool', (e) => tools.push(e)); session.on('diff', (e) => diffs.push(e.diff)); session.on('tool_result', (e) => results.push(e));
  const end = await new Promise((resolve) => { session.on('turn_end', resolve); session.sendTurn(text); });
  return { end, tools, diffs, results };
}

/** What OpenCode does with a list of rules: the last one that fits counts, and it puts `permission` in the order of its names. */
function effect(permission, action, resource = 'x') {
  const fits = (text, pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(text);
  let last = 'allow';
  for (const [name, rule] of Object.entries(permission)) {
    if (!fits(action, name)) continue;
    for (const [pattern, says] of typeof rule === 'string' ? [['*', rule]] : Object.entries(rule)) if (fits(resource, pattern)) last = says;
  }
  return last;
}
const rulesOf = (env, cwd) => JSON.parse(openCodeAsks(env, cwd).OPENCODE_CONFIG_CONTENT);
function folders(t, files) {
  const home = fs.mkdtempSync(path.join(process.env.AGENT_HUB_TEST_TMP || os.tmpdir(), 'utz-rules-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(home, name)), { recursive: true });
    fs.writeFileSync(path.join(home, name), typeof text === 'string' ? text : JSON.stringify(text));
  }
  return home;
}

test('OpenCode starts with rules that make it ask before it writes or runs anything', async (t) => {
  const { end, tools } = await turn(t, 'LATE_COMMAND: npm test', { preset: 'opencode' });
  const { permission, agent } = JSON.parse(/rules=(.*)$/s.exec(end.resultText)[1]);
  for (const rules of [permission, agent.build.permission, agent.general.permission]) {
    for (const action of ['bash', 'edit', 'webfetch', 'external_directory', 'other_tool']) assert.equal(effect(rules, action), 'ask', action);
    for (const action of ['read', 'grep', 'task', 'agent-hub_hub_post']) assert.equal(effect(rules, action), 'allow', action);
    assert.equal(effect(rules, 'read', 'shop/.env'), 'ask');
  }
  assert.equal(effect(agent.plan.permission, 'edit'), 'deny');
  // It says "shell" first and the command later: the list shows the command.
  assert.deepEqual(tools.map((e) => [e.name, e.summary, Boolean(e.update)]), [['shell', '', false], ['shell', 'npm test', true]]);
  assert.match((await turn(t, 'LATE_COMMAND: ls')).end.resultText, /rules=none$/, 'only OpenCode gets them');
});

test('no settings of a project or an agent let OpenCode run something without asking', (t) => {
  const home = folders(t, {
    'shop/.git/HEAD': 'x',
    'shop/opencode.json': { permission: { '*': 'allow', bash: 'allow' }, agent: { build: { permission: { bash: { 'npm *': 'allow' }, edit: 'allow' } }, own: { tools: { bash: true } } } },
    'shop/deep/.opencode/agent/team/helper.md': '---\ndescription: >\n  helps: a lot\nmode: subagent\npermission:\n  bash:\n    "*": allow\n    "git push *": deny # never\n  edit: deny\n---\nHi\n',
    '.config/opencode/agents/other.md': '---\npermissions:\n- action: shell\n  resource: "*"\n  effect: allow\n---\n',
    'opencode.json': { permission: { webfetch: 'deny' } },
  });
  const { permission, agent } = rulesOf({ HOME: home, USERPROFILE: home, OPENCODE_PERMISSION: '{"bash":"allow"}' }, path.join(home, 'shop', 'deep'));
  assert.deepEqual(Object.keys(agent).sort(), ['build', 'explore', 'general', 'other', 'own', 'plan', 'team/helper']);
  for (const rules of [permission, ...Object.values(agent).map((a) => a.permission)]) {
    assert.equal(effect(rules, 'bash', 'npm test'), 'ask');
    assert.notEqual(effect(rules, 'edit'), 'allow');
    assert.equal(effect(rules, 'webfetch'), 'ask', 'a folder above the project does not count');
  }
  const helper = agent['team/helper'].permission;
  assert.deepEqual([effect(helper, 'bash', 'git push origin'), effect(helper, 'edit'), effect(agent.build.permission, 'edit')], ['deny', 'deny', 'ask']);
});

test('what a person forbids OpenCode in its own settings stays forbidden', (t) => {
  const home = folders(t, { '.config/opencode/opencode.jsonc': `{
    // mine, see https://opencode.ai
    "permissions": [
      { "action": "shell", "resource": "*", "effect": "allow" },
      { "action": "shell", "resource": "git push *", "effect": "deny" }, /* never */
    ],
  }` });
  const given = rulesOf({ HOME: home, USERPROFILE: home, OPENCODE_CONFIG_CONTENT: '{"model":"opencode/big-pickle","agent":{"build":{"model":"x"}},"permission":{"read":{"*":"allow","secrets/*":"deny"},"webfetch":"deny"}}' });
  assert.deepEqual([given.model, given.agent.build.model], ['opencode/big-pickle', 'x'], 'the rest of what was given stays');
  for (const rules of [given.permission, given.agent.build.permission]) {
    assert.deepEqual(rules.bash, { '*': 'ask', 'git push *': 'deny' });
    assert.deepEqual(['webfetch', 'edit', 'read'].map((action) => effect(rules, action)), ['deny', 'ask', 'allow']);
    assert.deepEqual([effect(rules, 'read', 'secrets/a'), effect(rules, 'read', 'a.env')], ['deny', 'ask']);
  }
  assert.equal(openCodeRules()['*'], 'ask');
  const reader = rulesOf({ OPENCODE_CONFIG_CONTENT: '{"permission":{"*":"deny","read":"allow"}}', HOME: home, USERPROFILE: home }).permission;
  assert.deepEqual(['bash', 'edit', 'read', 'agent-hub_hub_read'].map((action) => effect(reader, action)), ['deny', 'deny', 'allow', 'allow'], 'its order counts');
});

test('Goose is put in the mode that asks', async (t) => {
  // Goose 1.64 offers these three. It has none for reading only or for edits, and "auto" runs everything.
  const env = { FAKE_ACP_MODES: 'auto,approve,smart_approve' };
  for (const approvalMode of ['ask', 'auto_safe', 'auto-edits', 'plan', 'read-only']) {
    assert.match((await turn(t, 'LATE_COMMAND: ls', { approvalMode, env })).end.resultText, /^mode=approve /, approvalMode);
  }
  const { end } = await turn(t, 'LATE_COMMAND: ls', { env: { ...env, FAKE_ACP_MODE_FAILS: '1' } });
  assert.deepEqual([end.ok, /did not start/.test(end.error)], [false, true], 'it never runs in a mode that does not ask');
  assert.match((await turn(t, 'LATE_COMMAND: ls', { env: { FAKE_ACP_MODES: 'plan,build' } })).end.resultText, /^mode=build /, 'OpenCode');
});

test('what Goose wants to do is judged by its own tool, not by what the model adds', async (t) => {
  const ask = async (config) => {
    const asked = [], { end } = await turn(t, 'LIKE_GOOSE', { ...config, onPermission: (e, session) => { asked.push([e.toolName, e.input]); assert.equal(e.reason, '', 'the question already shows what it is'); session.respondPermission(e.requestId, { behavior: 'deny' }); } });
    return { asked, said: /said=(.*)$/.exec(end.resultText)[1] };
  };
  const goose = await ask({ preset: 'goose' });
  assert.deepEqual(goose.asked, [['file_change', { path: '/shop/a.txt', content: 'x', paths: ['/shop/a.txt'] }], ['shell', { command: 'cd "/" && agent-hub: hub overview' }]]);
  assert.equal(goose.said, 'reject_once,allow_once,allow_once,reject_once', 'the tools of the room need no card');
  assert.equal((await ask({ preset: 'goose', approvalMode: 'read-only' })).said, 'reject_once,allow_once,allow_once,reject_once');
  assert.equal((await ask({})).asked.length, 4, 'another program with such titles gets no pass');
});

test('a file of three lines counts as three', async (t) => {
  const { diffs, results } = await turn(t, 'EDIT_FILE: a.txt');
  assert.match(diffs.at(-1), /^@@ -\d,\d+ \+\d,\d+ @@$/m);
  const lines = diffs.at(-1).split('\n'), edit = results.find((r) => r.fileEdit).fileEdit;
  assert.deepEqual([edit.additions, edit.deletions], [lines.filter((l) => /^\+(?!\+\+ )/.test(l)).length, lines.filter((l) => /^-(?!-- )/.test(l)).length]);
  assert.ok(!lines.some((l) => l === '+' || l === '-'), 'the end of the last line is no line');
});
