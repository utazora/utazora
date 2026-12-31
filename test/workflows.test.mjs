import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  WORKFLOW_PATTERNS,
  WORKFLOW_TEMPLATES,
  analyzeWorkflowHealth,
  normalizeCustomWorkflow,
  renderWorkflowPrompt,
  suggestWorkflowAssignments,
  workflowTemplateById,
} from '../src/runners/workflows.mjs';
import { createHubServer } from '../src/server.mjs';
import { parseBallot, runCouncil } from '../src/runners/council.mjs';
import { Keychain, memoryBackend } from '../src/runners/keychain.mjs';
import { useWords } from '../src/public/assets/i18n.js';
import { adviceWords, PATTERN_WORDS, TEMPLATE_WORDS } from '../src/public/assets/workflows.js';

const TOKEN = 'ahub_test_workflows_token_0123456789abcdef0123456789';

function fakeProviders(installedIds = []) {
  const installed = new Set(installedIds);
  const mk = (id, label, models, approvalModes, efforts = ['']) => ({
    id,
    label,
    command: id,
    detected: { found: installed.has(id) },
    models,
    approvalModes,
    efforts,
  });
  return [
    mk('claude', 'Claude Code', ['sonnet', 'opus', 'haiku'], ['ask', 'auto_safe', 'auto-edits', 'plan', 'read-only'], ['', 'low', 'medium', 'high', 'max']),
    mk('codex', 'OpenAI Codex', ['gpt-5.4', 'gpt-5.3-codex'], ['ask', 'auto_safe', 'auto-edits', 'read-only'], ['', 'low', 'medium', 'high', 'xhigh']),
    mk('gemini', 'Gemini CLI', ['gemini-2.5-pro'], ['ask', 'auto-edits', 'plan'], ['']),
    mk('opencode', 'OpenCode', [], ['ask', 'auto-edits', 'read-only'], ['']),
  ];
}

test('WORKFLOW_TEMPLATES are well-formed plug-and-play specs', () => {
  assert.ok(WORKFLOW_TEMPLATES.length >= 6);
  const seen = new Set();
  for (const tpl of WORKFLOW_TEMPLATES) {
    assert.ok(tpl.id && !seen.has(tpl.id), `unique template id: ${tpl.id}`);
    seen.add(tpl.id);
    assert.ok(tpl.name && tpl.tagline && tpl.summary);
    assert.ok(tpl.howItWorks.length > 40, `${tpl.id} has detailed howItWorks`);
    assert.ok(tpl.whenToUse.length > 30, `${tpl.id} has detailed whenToUse`);
    assert.ok(Array.isArray(tpl.flowSteps) && tpl.flowSteps.length >= 3);
    assert.ok(Array.isArray(tpl.roles) && tpl.roles.length >= 2);
    assert.ok(Array.isArray(tpl.entryRoles) && tpl.entryRoles.length >= 1);
    const roleKeys = new Set(tpl.roles.map((r) => r.key));
    for (const ek of tpl.entryRoles) assert.ok(roleKeys.has(ek), `${tpl.id} entryRole ${ek} exists`);
    for (const r of tpl.roles) {
      assert.ok(r.key && r.label && r.defaultHandle && r.promptTemplate.length > 40);
      assert.ok(r.tier === 'reasoning' || r.tier === 'coder');
    }
  }
});

test('suggestWorkflowAssignments promotes cross-provider diversity, single-CLI tiering, fallback, and handle deduplication', () => {
  const tpl = workflowTemplateById('builder-reviewer');
  assert.ok(tpl);

  // 1) Multi-CLI installed: assigns distinct installed CLIs across roles
  const multi = suggestWorkflowAssignments(tpl, fakeProviders(['claude', 'codex']));
  assert.equal(multi.length, 2);
  assert.notEqual(multi[0].provider, multi[1].provider, 'builder and reviewer get different installed providers');
  assert.ok(multi.every((m) => m.suggestionReason.length > 0));

  // 2) Single-CLI installed: uses that CLI for every role with tier-appropriate Claude models
  const single = suggestWorkflowAssignments(tpl, fakeProviders(['claude']));
  assert.equal(single[0].provider, 'claude');
  assert.equal(single[1].provider, 'claude');
  assert.equal(single[0].model, 'sonnet');
  assert.equal(single[1].model, 'opus');

  // 3) Zero installed: falls back cleanly to recommended providers without throwing
  const none = suggestWorkflowAssignments(tpl, fakeProviders([]));
  assert.equal(none.length, 2);
  assert.ok(none[0].provider && none[1].provider);
  assert.match(none[0].suggestionReason, /recommended/i);

  // 4) Handle deduplication when default handle is taken
  const taken = new Set(['builder', 'builder-2']);
  const deduped = suggestWorkflowAssignments(tpl, fakeProviders(['claude']), {
    checkHandle: (h, base) => {
      if (!taken.has(h)) return { free: true };
      let n = 2;
      while (taken.has(`${base}-${n}`)) n++;
      return { free: false, suggestion: `${base}-${n}` };
    },
  });
  assert.equal(deduped[0].suggestedHandle, 'builder-3');
  assert.equal(deduped[1].suggestedHandle, 'reviewer');
});

test('renderWorkflowPrompt interpolates self, channel, workflow name, and sibling handles', () => {
  const tpl = workflowTemplateById('plan-build-review');
  const handles = { architect: '@arch-1', builder: '@dev-1', reviewer: '@rev-1' };
  const prompt = renderWorkflowPrompt(tpl.roles[0].promptTemplate, handles, {
    self: '@arch-1',
    channel: 'feature-auth',
    workflowName: tpl.name,
  });
  assert.match(prompt, /@arch-1/);
  assert.match(prompt, /#feature-auth/);
  assert.match(prompt, /@dev-1/);
  assert.doesNotMatch(prompt, /\{\{[a-zA-Z0-9_]+\}\}/);
});

test('normalizeCustomWorkflow enforces guardrails and blocks secrets, role bloat, and built-in overwrites', () => {
  assert.ok(WORKFLOW_PATTERNS.length >= 4);
  const valid = normalizeCustomWorkflow({
    name: 'PR Hardener',
    pattern: 'review-loop',
    category: 'review',
    roles: [
      {
        label: 'Implementer',
        defaultHandle: 'impl',
        tier: 'coder',
        approvalMode: 'auto_safe',
        preferredProvider: 'codex',
        promptTemplate: 'You are {{self}} in #{{channel}}. Implement the feature, run tests, and @mention {{critic}}.',
      },
      {
        label: 'Critic',
        defaultHandle: 'critic',
        tier: 'reasoning',
        approvalMode: 'read-only',
        preferredProvider: 'claude',
        preferredModel: 'opus',
        promptTemplate: 'You are {{self}} in #{{channel}}. Audit {{impl}}\'s diff read-only and report APPROVED to the human.',
      },
    ],
  });
  assert.equal(valid.id, 'custom-pr-hardener');
  assert.equal(valid.custom, true);
  assert.deepEqual(valid.entryRoles, ['impl']);
  assert.equal(valid.roles[1].preferredModel, 'opus');

  // Guardrails
  assert.throws(() => normalizeCustomWorkflow({ name: 'X', roles: valid.roles }), /2 to 64/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Solo', roles: [valid.roles[0]] }), /at least 2/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Too Many', roles: Array.from({ length: 7 }, (_, i) => ({ ...valid.roles[0], label: `A${i}`, defaultHandle: `a${i}` })) }), /capped at 6/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Dup', roles: [valid.roles[0], { ...valid.roles[0], label: 'Two' }] }), /duplicate/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Reserved', roles: [{ ...valid.roles[0], defaultHandle: 'human' }, valid.roles[1]] }), /reserved/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Yolo', roles: [{ ...valid.roles[0], approvalMode: 'yolo' }, valid.roles[1]] }), /invalid permissions/);
  assert.throws(() => normalizeCustomWorkflow({ name: 'Short', roles: [{ ...valid.roles[0], promptTemplate: 'do stuff' }, valid.roles[1]] }), /at least 20/);
  assert.throws(() => normalizeCustomWorkflow({
    name: 'Secret',
    roles: [{ ...valid.roles[0], promptTemplate: 'Use sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456 to run tests.' }, valid.roles[1]],
  }), /secret/i);
  assert.throws(() => normalizeCustomWorkflow({ ...valid, name: 'Overwrite' }, { existingId: 'builder-reviewer' }), /built-in/);
});

test('analyzeWorkflowHealth catches multi-writer collisions, unsafe blind writes, missing handoffs, and echo-chamber models', () => {
  const twoClis = fakeProviders(['claude', 'codex']);
  // 1) Healthy built-in template scores Strong
  const healthy = analyzeWorkflowHealth(workflowTemplateById('builder-reviewer'), twoClis);
  assert.equal(healthy.level, 'strong');
  assert.ok(healthy.score >= 85);

  // 2) Parallel multi-writer without worktrees + missing handoff + echo-chamber models -> Risky with actionable auto-fixes
  const risky = analyzeWorkflowHealth({
    pattern: 'parallel-worktree',
    category: 'parallel',
    blindKickoff: false,
    roles: [
      { key: 'a', label: 'Writer A', defaultHandle: 'wa', provider: 'claude', model: 'sonnet', approvalMode: 'auto_safe', worktree: false, promptTemplate: 'Edit files freely.' },
      { key: 'b', label: 'Reviewer', defaultHandle: 'rev', provider: 'claude', model: 'sonnet', approvalMode: 'auto-edits', worktree: false, promptTemplate: 'Edit files too.' },
    ],
  }, twoClis);
  assert.equal(risky.level, 'risky');
  const ids = new Set(risky.checks.map((c) => c.id));
  assert.ok(ids.has('multi-writer-collision'));
  assert.ok(ids.has('reviewer-has-write'));
  assert.ok(ids.has('missing-handoff-exit'));
  assert.ok(ids.has('weak-instructions'));
  assert.ok(ids.has('single-model-echo'));

  // 3) Blind council with writable agent -> Error with read-only fix
  const badBlind = analyzeWorkflowHealth({
    pattern: 'blind-council',
    blindKickoff: true,
    roles: [
      { key: 'a', label: 'A', defaultHandle: 'a', approvalMode: 'auto_safe', promptTemplate: 'Inspect codebase and write your independent answer for the human.' },
      { key: 'b', label: 'B', defaultHandle: 'b', approvalMode: 'read-only', promptTemplate: 'Inspect codebase and write your independent answer for the human.' },
    ],
  }, twoClis);
  assert.equal(badBlind.level, 'risky');
  assert.ok(badBlind.checks.some((c) => c.id === 'blind-council-writes' && c.fixId === 'make-council-readonly'));
});

test('analyzeWorkflowHealth flags two editors only when they work at the same time, and an agent nobody calls', () => {
  const builder = { key: 'a', label: 'Builder', defaultHandle: 'builder', approvalMode: 'auto_safe', promptTemplate: 'Build the change, run the tests, then @mention {{b}} with a summary.' };
  const tester = { key: 'b', label: 'Tester', defaultHandle: 'tester', approvalMode: 'auto-edits', promptTemplate: 'Add the missing tests, run all of them, then stop and report to the human.' };
  const check = (spec) => analyzeWorkflowHealth({ roles: [builder, tester], ...spec }).checks;

  assert.deepEqual(check({ pattern: 'sequential' }).map((c) => c.id), ['all-good'], 'agents that take turns share one folder');
  const clash = check({ pattern: 'parallel-worktree' }).find((c) => c.id === 'multi-writer-collision');
  assert.deepEqual(clash.roles, ['a', 'b'], 'the fix changes only the agents that share a folder');
  assert.equal(check({ pattern: 'parallel-worktree', roles: [builder, tester].map((r) => ({ ...r, worktree: true })) }).some((c) => c.id === 'multi-writer-collision'), false);

  const alone = check({ pattern: 'sequential', roles: [{ ...builder, promptTemplate: 'Build the change, run the tests, then stop and report to the human.' }, tester] });
  assert.match(alone[0].title, /Nobody hands over to Tester/);
  const { roles: canEdit } = check({ pattern: 'review-loop', roles: [builder, { ...tester, label: 'Reviewer', defaultHandle: 'reviewer' }] }).find((c) => c.id === 'reviewer-has-write');
  assert.deepEqual(canEdit, ['b'], 'making reviewers read-only must not touch the builder');
});

test('The built-in workflows have nothing to fix', () => {
  for (const tpl of WORKFLOW_TEMPLATES) {
    assert.deepEqual(analyzeWorkflowHealth(tpl, fakeProviders(['claude', 'codex'])).checks.map((c) => c.title), ['Nothing to fix'], tpl.name);
  }
});

test('The screen has its own words for every built-in workflow, pattern and piece of advice, and in English they are the words of the hub', () => {
  const rolesOf = (roles) => Object.fromEntries(roles.map((r) => [r.key, [r.label, r.roleHint]]));
  assert.deepEqual(TEMPLATE_WORDS, Object.fromEntries(WORKFLOW_TEMPLATES.map(({ id, name, tagline, howItWorks, whenToUse, kickoffPlaceholder, roles }) => (
    [id, { name, tagline, howItWorks, whenToUse, kickoffPlaceholder, roles: rolesOf(roles) }]))));
  assert.deepEqual(PATTERN_WORDS, Object.fromEntries(WORKFLOW_PATTERNS.map(({ id, name, tagline, bestFor, starterRoles }) => (
    [id, { name, tagline, bestFor, roles: rolesOf(starterRoles) }]))));

  const role = (key, label, more) => ({ key, label, defaultHandle: key, approvalMode: 'auto-edits', provider: 'claude', model: 'sonnet', promptTemplate: 'Edit files.', ...more });
  const endless = 'Build the change, run all of the tests, then mention {{a}}, {{b}} and {{c}}.';
  const team = [role('a', 'Writer A'), role('b', 'Security reviewer'), role('c', 'Reviewer')];
  const checks = [
    { pattern: 'sequential', roles: team.slice(0, 1) },
    { pattern: 'parallel-worktree', roles: team },
    { pattern: 'sequential', roles: [...team, ...team].map((r, i) => ({ ...r, key: `k${i}` })) },
    { pattern: 'sequential', roles: team.map((r) => ({ ...r, promptTemplate: endless })) },
    { pattern: 'blind-council', blindKickoff: true, roles: team },
  ].flatMap((spec) => analyzeWorkflowHealth(spec, fakeProviders(['claude', 'codex'])).checks);
  assert.deepEqual([...new Set(checks.map((c) => c.id))].sort(), ['blind-council-writes', 'missing-handoff-exit', 'multi-writer-collision', 'reviewer-has-write', 'role-count-bloat', 'single-model-echo', 'too-few-roles', 'weak-instructions']);
  assert.deepEqual(new Set(checks.filter((c) => c.id === 'missing-handoff-exit').map((c) => c.title.split(' ')[0])), new Set(['No', 'Nobody']));
  for (const c of checks) assert.deepEqual(adviceWords(c), { title: `${c.title}.`, detail: c.detail, fixLabel: c.fixLabel });

  const clash = checks.find((c) => c.id === 'reviewer-has-write');
  useWords('ja', { '{names} can edit files.': '{names} はファイルを変更できます。' });
  assert.equal(adviceWords(clash, (label) => (label === 'Reviewer' ? 'レビュー' : label)).title, 'Security reviewer, レビュー はファイルを変更できます。');
  assert.equal(adviceWords({ id: 'later', title: 'A new rule', detail: 'Its detail.' }).title, 'A new rule.', 'advice without words of our own shows as the hub wrote it');
  useWords('en', {});
});

async function withHub(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ahub-wf-'));
  const hub = createHubServer({
    host: '127.0.0.1',
    port: 0,
    token: TOKEN,
    seed: false,
    writePidFile: false,
    rootDir: root,
    homeDir: root,
    setupHomeDir: root,
    dataDir: path.join(root, 'data'),
    configPath: path.join(root, 'hub.config.json'),
    skillsHomeDir: root,
    includeExternalSkills: false,
    autoWakeEnabled: false,
    runnersEnabled: true,
    bridgeEnabled: false,
    automationsAutoStart: false,
    secretKeychain: new Keychain({ backend: memoryBackend() }),
  });
  t.after(async () => {
    try { await hub.close(); }
    finally {
      try { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 80 }); }
      catch { /* best effort on Windows temp handle release */ }
    }
  });
  const { url } = await hub.listen();
  hub.db.ensureChannel('general');
  const loginRes = await fetch(`${url}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: TOKEN }),
  });
  assert.equal(loginRes.status, 200);
  const ownerCookie = (loginRes.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(ownerCookie, 'owner login returned session cookie');

  const req = async (route, { method = 'GET', body, token = null, headers: extraHeaders = {}, useCookie = true } = {}) => {
    const headers = { ...extraHeaders };
    if (token) headers.Authorization = `Bearer ${token}`;
    else if (useCookie) headers.Cookie = ownerCookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await fetch(`${url}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, ok: res.ok, data };
  };
  return { hub, url, req, root };
}

test('HTTP workflows API lists templates, launches teams atomically, dedupes defaults, and enforces teammate auth', async (t) => {
  const { hub, req } = await withHub(t);
  const listAgents = async () => (await req('/api/runner/agents')).data.agents || [];

  // 1) List templates
  const listRes = await req('/api/runner/workflows');
  assert.equal(listRes.status, 200);
  assert.ok(Array.isArray(listRes.data.templates) && listRes.data.templates.length >= 6);
  assert.ok(Array.isArray(listRes.data.providers) && listRes.data.providers.length >= 3);
  const pbr = listRes.data.templates.find((x) => x.id === 'plan-build-review');
  assert.ok(pbr);
  assert.equal(pbr.roles.length, 3);
  assert.ok(pbr.roles.every((r) => r.systemPrompt && r.provider && r.suggestedHandle));

  // 2) Atomic validation failure: secret-like custom systemPrompt creates ZERO agents and ZERO new channels
  const badSecret = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: {
      templateId: 'builder-reviewer',
      createChannel: true,
      channelName: 'should-not-exist',
      agents: [
        { roleKey: 'builder', id: 'dev-a', provider: 'claude', model: 'sonnet' },
        { roleKey: 'reviewer', id: 'rev-a', provider: 'claude', model: 'opus', systemPrompt: 'Use sk-ant-api03-abcdefghijklmnopqrstuvwxyz123456' },
      ],
    },
  });
  assert.equal(badSecret.status, 400);
  assert.match(String(badSecret.data.error || ''), /secret/i);
  assert.equal(hub.db.listChannels().some((c) => c.name === 'should-not-exist'), false);
  assert.equal((await listAgents()).length, 0);

  // 3) Launch Builder + Reviewer in a dedicated room without kickoff task (draft mode)
  const apply1 = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: {
      templateId: 'builder-reviewer',
      createChannel: true,
      channelName: 'build-login',
      agents: [
        { roleKey: 'builder', id: 'builder', provider: 'claude', model: 'sonnet', approvalMode: 'auto_safe' },
        { roleKey: 'reviewer', id: 'reviewer', provider: 'claude', model: 'opus', approvalMode: 'read-only' },
      ],
    },
  });
  assert.equal(apply1.status, 201, JSON.stringify(apply1.data));
  assert.equal(apply1.data.channel, 'build-login');
  assert.equal(apply1.data.agents.length, 2);
  assert.equal(apply1.data.kickoff_seq, null);
  assert.match(apply1.data.kickoff_draft, /^@builder /);
  const agentsAfter1 = await listAgents();
  const createdBuilder = agentsAfter1.find((a) => a.config.id === 'builder');
  const createdReviewer = agentsAfter1.find((a) => a.config.id === 'reviewer');
  assert.ok(createdBuilder && createdReviewer);
  assert.equal(createdBuilder.config.role, 'builder');
  assert.equal(createdReviewer.config.role, 'reviewer');
  assert.deepEqual(createdBuilder.config.channels, ['build-login']);
  assert.match(createdBuilder.config.systemPrompt, /@reviewer/);
  assert.match(createdReviewer.config.systemPrompt, /@builder/);
  assert.equal(hub.db.listChannels().some((c) => c.name === 'build-login'), true);

  // 4) Launching again with unmodified default handles auto-dedupes to builder-2 / reviewer-2
  const apply2 = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: {
      templateId: 'builder-reviewer',
      createChannel: true,
      channelName: 'build-billing',
    },
  });
  assert.equal(apply2.status, 201, JSON.stringify(apply2.data));
  assert.deepEqual(apply2.data.agents.map((a) => a.config.id), ['builder-2', 'reviewer-2']);

  // 5) Explicit handle collision returns 409 and creates zero partial agents
  const beforeCount = (await listAgents()).length;
  const collide = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: {
      templateId: 'bug-triage-fix',
      createChannel: false,
      channel: 'general',
      agents: [
        { roleKey: 'investigator', id: 'fresh-inv', provider: 'claude' },
        { roleKey: 'fixer', id: 'builder', provider: 'claude' },
      ],
    },
  });
  assert.equal(collide.status, 409);
  assert.equal((await listAgents()).length, beforeCount);

  // An archived room takes no messages, so the launch stops before any agent exists
  hub.db.updateChannel('build-login', { archived: true });
  const archived = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: { templateId: 'builder-reviewer', createChannel: true, channelName: 'build-login' },
  });
  assert.equal(archived.status, 409);
  assert.match(archived.data.error, /#build-login is archived/);
  assert.equal((await listAgents()).length, beforeCount);

  // 6) Blind council with taskPrompt creates a real blind compare round (pause runners so tests never spawn live CLIs)
  assert.equal((await req('/api/runner/pause', { method: 'POST', body: {} })).status, 200);
  const blind = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: {
      templateId: 'blind-council',
      createChannel: true,
      channelName: 'arch-decision',
      taskPrompt: 'Compare SQLite vs Postgres for our local queue.',
      agents: [
        { roleKey: 'solverA', id: 'council-1', provider: 'claude', model: 'opus', approvalMode: 'read-only' },
        { roleKey: 'solverB', id: 'council-2', provider: 'claude', model: 'sonnet', approvalMode: 'read-only' },
      ],
    },
  });
  assert.equal(blind.status, 201, JSON.stringify(blind.data));
  assert.ok(Number(blind.data.kickoff_seq) > 0);
  const blindMsgs = hub.db.readMessages({ channel: 'arch-decision', limit: 10 });
  const blindRoot = blindMsgs.find((m) => m.seq === blind.data.kickoff_seq);
  assert.ok(blindRoot);
  assert.equal(blindRoot.meta?.blind_compare, true);
  assert.ok(blindRoot.meta?.blind_round?.id);

  // 7) API Bearer token without apiAdmin is blocked on POST, and Teammate token is blocked on both GET and POST
  const apiPost = await req('/api/runner/workflows/apply', {
    method: 'POST',
    token: TOKEN,
    useCookie: false,
    body: { templateId: 'builder-reviewer' },
  });
  assert.equal(apiPost.status, 403);

  const invite = await req('/api/invites', {
    method: 'POST',
    body: { handle: 'guest-dev', display_name: 'Guest', ttl_hours: 24 },
  });
  assert.equal(invite.status, 201, JSON.stringify(invite.data));
  const teammateToken = invite.data.raw_token;
  assert.ok(teammateToken);
  const tmGet = await req('/api/runner/workflows', { headers: { 'X-Invite-Token': teammateToken }, useCookie: false });
  assert.equal(tmGet.status, 403);
  const tmPost = await req('/api/runner/workflows/apply', {
    method: 'POST',
    headers: { 'X-Invite-Token': teammateToken },
    useCookie: false,
    body: { templateId: 'builder-reviewer' },
  });
  assert.equal(tmPost.status, 403);
});

test('HTTP custom workflow CRUD persists in SQLite, analyzes health, launches custom templates, and protects built-ins', async (t) => {
  const { req } = await withHub(t);

  // 1) List returns guided patterns alongside built-in templates
  const initial = await req('/api/runner/workflows');
  assert.equal(initial.status, 200);
  assert.ok(Array.isArray(initial.data.patterns) && initial.data.patterns.length >= 4);

  // 2) Analyze endpoint scores risky config
  const analyzed = await req('/api/runner/workflows/analyze', {
    method: 'POST',
    body: {
      pattern: 'blind-council',
      blindKickoff: true,
      roles: [
        { key: 'a', label: 'A', defaultHandle: 'a', approvalMode: 'auto_safe', promptTemplate: 'Write files concurrently without coordinating with anyone.' },
        { key: 'b', label: 'B', defaultHandle: 'b', approvalMode: 'read-only', promptTemplate: 'Inspect read-only and summarize findings for the human.' },
      ],
    },
  });
  assert.equal(analyzed.status, 200);
  assert.equal(analyzed.data.health.level, 'risky');

  // 3) Create custom workflow
  const created = await req('/api/runner/workflows', {
    method: 'POST',
    body: {
      name: 'Release Checker',
      pattern: 'review-loop',
      category: 'security',
      tagline: 'Verify diffs and security posture before cutting a tag.',
      roles: [
        {
          key: 'prep',
          label: 'Release Prep',
          defaultHandle: 'rel-prep',
          tier: 'coder',
          approvalMode: 'auto_safe',
          preferredProvider: 'claude',
          preferredModel: 'sonnet',
          promptTemplate: 'You are {{self}} in #{{channel}}. Run tests, inspect changelog, and @mention {{gatekeeper}}.',
        },
        {
          key: 'gatekeeper',
          label: 'Gatekeeper',
          defaultHandle: 'gatekeeper',
          tier: 'reasoning',
          approvalMode: 'read-only',
          preferredProvider: 'claude',
          preferredModel: 'opus',
          promptTemplate: 'You are {{self}} in #{{channel}}. Review {{prep}}\'s output read-only and report APPROVED to the human.',
        },
      ],
    },
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const customId = created.data.workflow.id;
  assert.equal(customId, 'custom-release-checker');
  assert.equal(created.data.workflow.custom, true);
  assert.equal(created.data.health.level, 'strong');

  // 4) Appears in GET /api/runner/workflows and launches cleanly via /apply
  const listed = await req('/api/runner/workflows');
  assert.ok(listed.data.templates.some((x) => x.id === customId && x.custom === true));

  const applied = await req('/api/runner/workflows/apply', {
    method: 'POST',
    body: { templateId: customId, createChannel: true, channelName: 'rel-v44' },
  });
  assert.equal(applied.status, 201, JSON.stringify(applied.data));
  assert.equal(applied.data.channel, 'rel-v44');
  assert.deepEqual(applied.data.agents.map((a) => a.config.id), ['rel-prep', 'gatekeeper']);

  // 5) Update custom workflow via PUT
  const updated = await req(`/api/runner/workflows/${encodeURIComponent(customId)}`, {
    method: 'PUT',
    body: {
      name: 'Release Checker v2',
      pattern: 'review-loop',
      category: 'security',
      roles: created.data.workflow.roles.map((r) => ({
        key: r.key,
        label: r.label,
        defaultHandle: r.defaultHandle,
        tier: r.tier,
        approvalMode: r.approvalMode,
        preferredProvider: r.provider,
        preferredModel: r.model,
        promptTemplate: r.promptTemplate,
      })),
    },
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.data));
  assert.equal(updated.data.workflow.name, 'Release Checker v2');

  // Choosing the tool's own default model is a choice too, so it must not come back as a suggested model
  const roles = updated.data.workflow.roles.map((r) => ({ key: r.key, label: r.label, defaultHandle: r.defaultHandle, approvalMode: r.approvalMode, preferredProvider: 'claude', preferredModel: '', promptTemplate: r.promptTemplate }));
  assert.equal((await req(`/api/runner/workflows/${customId}`, { method: 'PUT', body: { name: 'Release Checker v2', pattern: 'review-loop', roles } })).status, 200);
  const kept = (await req('/api/runner/workflows')).data.templates.find((x) => x.id === customId);
  assert.deepEqual(kept.roles.map((r) => [r.provider, r.model]), [['claude', ''], ['claude', '']]);

  // 6) Cannot overwrite or delete built-in template
  assert.equal((await req('/api/runner/workflows/builder-reviewer', { method: 'DELETE' })).status, 400);
  assert.equal((await req('/api/runner/workflows/builder-reviewer', { method: 'PUT', body: { name: 'Hacked', roles: created.data.workflow.roles } })).status, 400);

  // 7) Delete custom workflow cleanly
  const del = await req(`/api/runner/workflows/${encodeURIComponent(customId)}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
  const afterDel = await req('/api/runner/workflows');
  assert.equal(afterDel.data.templates.some((x) => x.id === customId), false);
});

test('LLM Council runs independent answers, anonymous reviews and one synthesis in the question thread', async (t) => {
  const { hub, req, root } = await withHub(t);
  const apply = (body) => req('/api/runner/workflows/apply', { method: 'POST', body: { templateId: 'llm-council', ...body } });
  assert.equal((await apply({})).status, 400);
  assert.equal((await req('/api/runner/agents')).data.agents.length, 0);
  const agents = ['chair', 'member-b', 'member-c'].map((id) => ({
    id, provider: 'claude', command: [process.execPath, path.join(import.meta.dirname, 'fixtures/fake-claude.mjs')], approvalMode: 'auto-edits',
  }));
  hub.db.postMessage({ channel: 'general', sender: 'human', body: 'Room secret' });
  const res = await apply({ taskPrompt: 'COUNCIL_TEST', agents, cwd: root });
  assert.equal(res.status, 201, JSON.stringify(res.data));
  assert.ok(res.data.agents.every((a) => a.config.approvalMode === 'read-only' && !a.config.hubTools));
  const replies = () => hub.db.readMessages({ channel: 'general', limit: 30 }).filter((m) => m.reply_to === res.data.kickoff_seq);
  for (let i = 0; i < 200 && !replies().some((m) => /Joint recommendation|Council stopped/.test(m.body)); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const rows = replies();
  assert.deepEqual(rows.map((m) => m.meta.council_stage), [
    'Independent answer', 'Independent answer', 'Independent answer',
    'Peer review', 'Peer review', 'Peer review', undefined, 'Final answer',
  ], rows.map((m) => m.body).join('\n'));
  assert.match(rows[6].body, /Response B · @\S+ · 1\.00[\s\S]*Response C · @\S+ · 2\.00[\s\S]*Response A · @\S+ · 3\.00/);
  assert.equal(rows[7].sender, 'chair');
  assert.match(rows[7].body, /Joint recommendation/);
});

test('Council scores only complete rankings and preserves critiques when a ballot is invalid', async () => {
  const ballot = 'A is weak.\nFINAL RANKING:\n1. Response B\n2. Response A';
  assert.deepEqual(parseBallot(ballot, ['A', 'B']), ['B', 'A']);
  assert.deepEqual(parseBallot('1. **Response B**\n2) Response A\n', ['A', 'B']), ['B', 'A'], 'some AIs send the list alone');
  for (const text of ['Response B beats Response A', ballot.replace('2.', '1.'), ballot.replace('B', 'A'), ballot + '\n3. Response C', ballot.slice(0, -14)]) {
    assert.equal(parseBallot(text, ['A', 'B']), null);
  }
  const updates = [];
  await runCouncil(['one', 'two', 'three'], 'Q', async (id, stage, prompt) => {
    if (stage === 'Independent answer') return id === 'three' ? null : 'opinion';
    if (stage === 'Peer review') return id === 'two' ? 'No preference' : ballot;
    assert.equal(id, 'one');
    assert.match(prompt, /1\.00/);
    assert.match(prompt, /No preference/);
    return 'joint answer';
  }, (body) => updates.push(body));
  assert.equal(updates.length, 1);
  assert.match(updates[0], /1\/2 valid ballots · 2\/3 answers/);
});

test('A council goes on without a chair that did not answer', async () => {
  const turns = [];
  const final = await runCouncil(['one', 'two', 'three'], 'Q', async (id, stage) => {
    turns.push(`${id} ${stage}`);
    return id === 'one' ? null : stage === 'Final answer' ? 'joint answer' : 'opinion';
  }, () => {});
  assert.equal(final, 'joint answer');
  assert.deepEqual(turns.slice(3), ['two Peer review', 'three Peer review', 'two Final answer']);
});

test('Council stops before review if only one agent answers', async () => {
  const updates = [];
  await runCouncil(['one', 'two', 'three'], 'Q', async (id, stage) => {
    assert.equal(stage, 'Independent answer');
    return id === 'one' ? 'opinion' : null;
  }, (body) => updates.push(body));
  assert.match(updates[0], /at least two/i);
});

test('A linked lead yields the turn, consults fresh councils and resumes only in the source thread', async (t) => {
  const { hub, req, root } = await withHub(t);
  const config = { provider: 'claude', command: [process.execPath, path.join(import.meta.dirname, 'fixtures/fake-claude.mjs')], cwd: root, hubTools: false };
  const post = (route, body) => req(route, { method: 'POST', body });
  const lead = await post('/api/runner/agents', { ...config, id: 'lead', channels: ['general'] });
  assert.equal(lead.status, 201, JSON.stringify(lead.data));
  const setup = {
    templateId: 'llm-council', sourceChannel: 'general', councilLead: 'lead', channelName: 'advice',
    agents: ['chair', 'member-b', 'member-c'].map((id) => ({ ...config, id })),
  };
  assert.equal((await post('/api/runner/workflows/apply', { ...setup, channelName: 'general' })).status, 400);
  const result = await post('/api/runner/workflows/apply', { ...setup, createChannel: true });
  assert.equal(result.status, 201, JSON.stringify(result.data));
  assert.equal(result.data.kickoff_seq, null);
  const links = async () => (await req('/api/runner/workflows?channel=general')).data.councilLeads;
  assert.deepEqual(await links(), [{ id: 'lead', council: 'advice' }]);
  const messages = (channel) => hub.db.readMessages({ channel, limit: 100 });
  for (let i = 1; i <= 2; i++) {
    const ask = await post('/api/messages', { channel: 'general', sender: 'human', body: `@lead CONSULT_LEAD Room secret ${i}` });
    assert.ok(ask.ok, JSON.stringify(ask.data));
    const thread = () => messages('general').filter((m) => m.reply_to === ask.data.message.seq);
    for (let n = 0; n < 160 && thread().length < 3; n++) await new Promise((resolve) => setTimeout(resolve, 50));
    const rows = thread();
    assert.equal(rows.length, 3, JSON.stringify([...rows, ...messages('advice')].map((m) => m.body)));
    assert.equal(rows[1].meta.council_result, rows[0].seq);
    assert.match(rows[1].body, /Joint recommendation/);
    assert.equal(rows[2].sender, 'lead');
    assert.match(rows[2].body, /Continuing with the recommendation/);
    const side = messages('advice');
    assert.equal(side.filter((m) => m.meta.council_request).length, i);
    assert.equal(side.filter((m) => m.reply_to === rows[1].meta.council_seq && m.meta.council_stage).length, 7);
    assert.ok(side.every((m) => !m.body.includes('Room secret')));
  }
  hub.db.updateChannel('advice', { archived: true });
  const blocked = await post('/api/messages', { channel: 'general', sender: 'human', body: '@lead CONSULT_LEAD again' });
  const replies = () => messages('general').filter((m) => m.reply_to === blocked.data.message.seq);
  for (let i = 0; i < 100 && replies().length < 3; i++) await new Promise((resolve) => setTimeout(resolve, 50));
  assert.match(replies()[1].body, /could not reach a final answer/);
  assert.equal(replies()[2].body, 'Resumed without advice.');
  assert.ok((await post('/api/runner/workflows/council/unlink', { lead: 'lead', channel: 'general' })).ok);
  assert.deepEqual(await links(), [{ id: 'lead', council: '' }]);
});
