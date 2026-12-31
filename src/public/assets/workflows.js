// Workflows: ready-made teams of agents, your own versions of them, and the dialog that starts one.
import { api, showToast } from './api.js';
import { t } from './i18n.js';
import { iconSvg } from './icons.js';
import { escHtml as esc } from './markdown.js';
import { APPROVAL_LABELS, PROVIDER_NAMES } from './views.js';

const $ = (id) => document.getElementById(id);
const MAX_AGENTS = 6;

// The ready-made workflows and patterns come from the hub in English, and the hub runs them. These are their words on screen.
// test/workflows.test.mjs checks that the English here is the English there.
export const TEMPLATE_WORDS = {
  'plan-build-review': {
    name: t('Plan, Build, Review'), tagline: t('One agent plans, one builds, one reviews.'),
    howItWorks: t('The architect reads the code and writes a plan. The builder follows it, runs the tests and asks for a review. The reviewer sends problems back to the builder, or tells you it is ready.'),
    whenToUse: t('Features that touch several files, or code you do not know well.'),
    kickoffPlaceholder: t('What should be built or changed?'),
    roles: {
      architect: [t('Architect'), t('Reads the code and writes the plan')],
      builder: [t('Builder'), t('Makes the change and runs the tests')],
      reviewer: [t('Reviewer'), t('Checks the diff for bugs and missing tests')],
    },
  },
  'builder-reviewer': {
    name: t('Build and Review'), tagline: t('One agent makes the change, a second one checks it.'),
    howItWorks: t('The builder makes the change, runs the tests and asks for a review. The reviewer reads the diff without editing, then sends problems back to the builder or tells you it is ready.'),
    whenToUse: t('Everyday fixes and small features that deserve a second look.'),
    kickoffPlaceholder: t('What should be built or fixed?'),
    roles: {
      builder: [t('Builder'), t('Makes the change and runs the tests')],
      reviewer: [t('Reviewer'), t('Checks the diff for bugs and weak tests')],
    },
  },
  'parallel-squad': {
    name: t('Split the Work'), tagline: t('A lead splits a big task between two agents that work at the same time.'),
    howItWorks: t('The lead reads the code and splits the task into two parts that do not share files. Each worker does its part in its own git worktree and reports back with test results. The lead then tells you how to merge them.'),
    whenToUse: t('Bigger features or migrations with two parts that can be done side by side.'),
    kickoffPlaceholder: t('What should be built? Mention the parts that can be done separately.'),
    roles: {
      lead: [t('Lead'), t('Splits the task and sums up the result')],
      workerA: [t('Worker A'), t('Does part A in its own worktree')],
      workerB: [t('Worker B'), t('Does part B in its own worktree')],
    },
  },
  'llm-council': {
    name: t('LLM Council'),
    tagline: t('Three independent answers, anonymous peer review and one final answer.'),
    howItWorks: t('Three agents answer on their own. Then each ranks all the answers without seeing who wrote them. The chair weighs the reviews and writes the final answer. That makes seven turns, all in one thread.'),
    whenToUse: t('Hard decisions where you want one recommendation and the arguments behind it.'),
    kickoffPlaceholder: t('What should the council decide?'),
    roles: {
      chair: [t('Chair'), t('Answers, reviews and writes the final answer')],
      memberB: [t('Member B'), t('Answers independently and ranks the responses')],
      memberC: [t('Member C'), t('Answers independently and ranks the responses')],
    },
  },
  'blind-council': {
    name: t('Blind Round'), tagline: t('Two models answer the same question without seeing each other.'),
    howItWorks: t('Both agents get your question at the same time and read the code without editing. Their answers stay hidden until both are in, then you compare them.'),
    whenToUse: t('Design decisions, hard bugs, or comparing two models on the same question.'),
    kickoffPlaceholder: t('Ask one question, such as: should the job queue use SQLite or Postgres?'),
    roles: {
      solverA: [t('Solver A'), t('Answers on its own, without editing files')],
      solverB: [t('Solver B'), t('Answers on its own, without editing files')],
    },
  },
  'bug-triage-fix': {
    name: t('Find and Fix a Bug'), tagline: t('One agent finds the cause, the other fixes it.'),
    howItWorks: t('The investigator reads the code and logs without editing, and writes down the cause and how to trigger the bug. The fixer writes a test that fails because of it, makes the smallest fix and runs the tests again.'),
    whenToUse: t('Flaky tests, regressions, and bugs where the cause is not clear yet.'),
    kickoffPlaceholder: t('Paste the error or the failing test, or describe what goes wrong.'),
    roles: {
      investigator: [t('Investigator'), t('Finds the cause, without editing files')],
      fixer: [t('Fixer'), t('Writes a test for the bug and fixes it')],
    },
  },
  'security-red-blue': {
    name: t('Security Check'), tagline: t('One agent looks for security holes, the other closes them.'),
    howItWorks: t('The red team agent looks for flaws that can really be exploited and lists them with file and line. The blue team agent checks each one, fixes the real ones and adds a test for every fix.'),
    whenToUse: t('Before a release, or after changes to sign-in, permissions, payments or an API.'),
    kickoffPlaceholder: t('Which files, endpoints or rules should be checked?'),
    roles: {
      redTeam: [t('Red Team'), t('Looks for flaws, without editing files')],
      blueTeam: [t('Blue Team'), t('Checks each finding, fixes it and adds a test')],
    },
  },
};
export const PATTERN_WORDS = {
  sequential: {
    name: t('One After Another'), tagline: t('Each agent does its part and hands over to the next. The last one reports to you.'),
    bestFor: t('Features, migrations, or any task with clear steps.'),
    roles: {
      planner: [t('Planner'), t('Reads the code and writes the plan')],
      builder: [t('Builder'), t('Makes the change, runs the tests and reports to you')],
    },
  },
  'review-loop': {
    name: t('Build and Review'), tagline: t('One agent makes the change, a second one checks it.'),
    bestFor: t('Bug fixes, refactors, or any change that deserves a second look.'),
    roles: {
      builder: [t('Builder'), t('Makes the change, adds tests and asks for a review')],
      reviewer: [t('Reviewer'), t('Checks the diff for bugs and missing tests')],
    },
  },
  'parallel-worktree': {
    name: t('Split the Work'), tagline: t('A lead splits the task between agents that work at the same time, each in its own git worktree.'),
    bestFor: t('Bigger features with parts that do not share files.'),
    roles: {
      lead: [t('Lead'), t('Splits the task and sums up the result')],
      workerA: [t('Worker A'), t('Does part A in its own worktree')],
      workerB: [t('Worker B'), t('Does part B in its own worktree')],
    },
  },
  'blind-council': {
    name: t('Blind Round'), tagline: t('Two or more agents answer without seeing each other. You get the answers together.'),
    bestFor: t('Design decisions, hard bugs, or comparing models.'),
    roles: {
      analystA: [t('Analyst A'), t('Answers on its own, without editing files')],
      analystB: [t('Analyst B'), t('Answers on its own, without editing files')],
    },
  },
};
const EFFORT_WORDS = { '': t('Default'), minimal: t('Minimal'), low: t('Low'), medium: t('Medium'), high: t('High'), xhigh: t('Xhigh'), max: t('Max'), ultra: t('Ultra') };

const wf = {
  ctx: null,
  bound: false,
  mode: 'browse', // 'browse' | 'builder'
  templates: [],
  patterns: [],
  providers: [],
  liveModels: new Map(),
  selectedId: null,
  drafts: new Map(), // template id -> its agents, as shown in the dialog
  changed: new Set(), // template ids whose agents were changed there
  builder: null, // the workflow being written; `touched` once something was changed
  advice: [],
  shownAdvice: '',
  open: new Set(), // folds the reader opened
  roomMode: 'new',
  channelName: '',
  roomTyped: false, // a name someone typed stays until a team started with it
  cwd: '',
  folders: new Map(), // session id -> the folder typed there, kept the same way
  taskPrompt: '',
  councilLeads: [],
  councilLead: '',
  busy: false,
};

const building = () => wf.mode === 'builder' && Boolean(wf.builder);
const selected = () => wf.templates.find((t) => t.id === wf.selectedId) || wf.templates[0] || null;

/** What the screen says. The hub, the agents and your own workflows keep the text as it was written. */
const textOf = (tpl, name) => (tpl.custom ? null : TEMPLATE_WORDS[tpl.id]?.[name]) || tpl[name] || '';
const patternText = (pat, name) => PATTERN_WORDS[pat?.id]?.[name] || pat?.[name] || '';
const roleTexts = (words, r) => words?.roles[r.key] || [r.label, r.roleHint];
const agentTexts = (agent) => roleTexts(building() || selected().custom ? null : TEMPLATE_WORDS[selected().id], agent);

/**
 * One agent, in the shape both views edit. `edited` holds instructions changed before a
 * start. Like the template's they hold placeholders, so they follow a renamed agent or room.
 */
const toAgent = (r) => ({
  key: r.key,
  label: r.label || '',
  handle: r.suggestedHandle || r.defaultHandle || '',
  roleHint: r.roleHint || '',
  tier: r.tier || 'reasoning',
  provider: r.provider || '',
  model: r.model || '',
  effort: r.effort || '',
  approvalMode: r.approvalMode || 'ask',
  worktree: Boolean(r.worktree),
  promptTemplate: r.promptTemplate || '',
  edited: null,
});

function agentsOf(tpl) {
  if (!tpl) return [];
  if (!wf.drafts.has(tpl.id)) wf.drafts.set(tpl.id, tpl.roles.map(toAgent));
  return wf.drafts.get(tpl.id);
}
const agentsNow = () => (building() ? wf.builder.roles : agentsOf(selected()));

function noteChange() {
  if (building()) wf.builder.touched = true;
  else wf.changed.add(selected().id);
}
function forgetChanges(id) {
  wf.drafts.delete(id);
  wf.changed.delete(id);
}

const TOOL_FIELDS = ['provider', 'model', 'effort', 'approvalMode'];
/** What was changed in `mine` since `old` stays, everything else follows `now`. */
function mergeAgent(mine, old, now) {
  const kept = Object.keys(now).filter((name) => mine[name] !== old[name]);
  // A model, effort and permissions fit one provider, so they stay with it.
  if (mine.provider !== now.provider && kept.some((name) => TOOL_FIELDS.includes(name))) kept.push(...TOOL_FIELDS);
  return { ...now, ...Object.fromEntries(kept.map((name) => [name, mine[name]])) };
}

/** Keep what was changed on a start page since its agents were `old`, now that the saved ones are `now`. */
function keepChanges(id, old, now) {
  const byKey = (agents, key) => agents?.find((a) => a.key === key);
  const agents = now.map((a) => {
    const mine = byKey(wf.drafts.get(id), a.key);
    return mine ? mergeAgent(mine, byKey(old, a.key) || a, a) : a;
  });
  forgetChanges(id);
  if (!agents.some((a, idx) => Object.keys(a).some((name) => a[name] !== now[idx][name]))) return;
  wf.drafts.set(id, agents);
  wf.changed.add(id);
}

// ---------------- Providers and models ----------------

const providerById = (id) => wf.providers.find((p) => p.id === id) || null;
const isInstalled = (p) => !p?.command || Boolean(p.detected?.found);
const installedProviders = () => wf.providers.filter((p) => p.command && p.detected?.found);

function selectableProviders() {
  const list = wf.providers.filter((p) => p.id !== 'openai-compat' && p.id !== 'acp');
  return list.length ? list : wf.providers;
}

function modelsForProvider(pid) {
  const live = wf.liveModels.get(pid);
  if (live?.length) return live;
  const p = providerById(pid);
  const list = p?.liveModels?.length ? p.liveModels : p?.models || [];
  return list.map((m) => (typeof m === 'string' ? { id: m, label: m } : { id: String(m.id || ''), label: String(m.label || m.id || '') })).filter((m) => m.id);
}

function suggestedModel(pid, tier) {
  const models = modelsForProvider(pid);
  if (pid === 'claude') return tier === 'reasoning' ? 'opus' : 'sonnet';
  if (pid === 'antigravity') return models.find((m) => m.id.toLowerCase().includes('gemini-4-neon'))?.id || '';
  if (pid === 'qwen') return tier === 'reasoning' ? 'qwen4-max' : 'qwen3-coder-plus';
  if (pid === 'kimi') return tier === 'reasoning' ? 'kimi-k3.1-pro' : 'kimi-k3.1-pro-highspeed';
  if (pid === 'openai-compat') return models[0]?.id || '';
  return '';
}

function pickOption(allowed, preferred) {
  const list = Array.isArray(allowed) && allowed.length ? allowed : [''];
  if (list.includes(preferred)) return preferred;
  if (preferred === 'auto_safe' && list.includes('auto-edits')) return 'auto-edits';
  if (preferred === 'plan' && list.includes('read-only')) return 'read-only';
  if (preferred === 'read-only' && list.includes('plan')) return 'plan';
  return list[0];
}

function providerForNewAgent(idx, tier) {
  const installed = installedProviders();
  if (installed.length) return installed[idx % installed.length].id;
  const usual = tier === 'reasoning' ? ['claude', 'codex', 'antigravity'] : ['codex', 'claude', 'antigravity'];
  return usual.find(providerById) || wf.providers[0]?.id || 'claude';
}

function setProvider(agent, pid) {
  const p = providerById(pid);
  agent.provider = pid;
  agent.model = suggestedModel(pid, agent.tier);
  agent.approvalMode = pickOption(p?.approvalModes, agent.approvalMode);
  agent.effort = pickOption(p?.efforts, agent.effort);
  loadLiveModels(pid);
}

/** Ask a CLI for its current models once. Only the model lists change, so nobody typing is interrupted. */
async function loadLiveModels(pid) {
  const p = providerById(pid);
  if (!p?.supportsLiveModels || !p.detected?.found || wf.liveModels.has(pid)) return;
  wf.liveModels.set(pid, []);
  const res = await api(`/api/runner/providers/${encodeURIComponent(pid)}/models`).catch(() => null);
  if (!res?.models?.length) { wf.liveModels.delete(pid); return; } // asked again the next time this tool is shown
  wf.liveModels.set(pid, res.models.map((m) => (typeof m === 'string' ? { id: m, label: m } : { id: String(m.id || ''), label: String(m.label || m.id || '') })).filter((m) => m.id));
  agentsNow().forEach((agent, idx) => {
    const list = agent.provider === pid && $('workflowsDetail')?.querySelector(`select[data-wf-field="model"][data-wf-idx="${idx}"]`);
    if (!list) return;
    const fill = () => { list.innerHTML = fieldOptions(agent).model; };
    if (list === document.activeElement) list.addEventListener('blur', fill, { once: true });
    else fill();
  });
}
const loadModelsFor = (agents) => { for (const pid of new Set(agents.map((a) => a.provider))) loadLiveModels(pid); };

// ---------------- Room and instructions ----------------

function currentRoom() {
  const ch = wf.ctx?.currentChannel?.() || 'general';
  return ch === '__all__' ? 'general' : ch;
}
const sessionId = () => wf.ctx?.currentWorkspaceId?.() || 'default';
const roomLabel = (name) => wf.ctx?.roomLabel?.(name) || name;
const roomName = () => (wf.roomMode === 'new' ? wf.channelName.trim() || selected()?.defaultChannel || '' : roomLabel(currentRoom()));

const folderNote = () => { const folder = wf.cwd.split(/[\\/]/).filter(Boolean).pop(); return folder ? t('in {folder}', { folder }) : ''; };

/** What the agent will be told, with handles and room filled in. The builder shows the placeholders. */
function instructionsOf(agent) {
  if (building()) return agent.promptTemplate;
  const words = new Map(agentsNow().map((a) => [a.key, `@${a.handle}`]));
  words.set('self', `@${agent.handle}`).set('channel', roomName()).set('workflowName', selected()?.name || '');
  return (agent.edited ?? agent.promptTemplate).replace(/\{\{(\w+)\}\}/g, (whole, key) => words.get(key) ?? whole);
}

/** The other way round: names in changed instructions become placeholders again. */
function withPlaceholders(agent, text) {
  const names = new Map(agentsNow().map((a) => [`@${a.handle}`, `{{${a.key}}}`]));
  names.set(`@${agent.handle}`, '{{self}}').set(`#${roomName()}`, '#{{channel}}').set(`"${selected().name}"`, '"{{workflowName}}"');
  for (const [name, placeholder] of names) {
    // @builder is not part of @builder-2.
    if (name.length > 1) text = text.replaceAll(name, (found, at, all) => (/[\w-]/.test(all[at + name.length] || '') ? found : placeholder));
  }
  return text;
}

// ---------------- Advice ----------------

function draftSpec() {
  const src = building() ? wf.builder : selected();
  return {
    pattern: src.pattern,
    category: src.category,
    blindKickoff: src.blindKickoff,
    entryRoles: src.entryRoles,
    roles: agentsNow().map((a) => ({
      key: a.key,
      label: a.label,
      defaultHandle: a.handle,
      roleHint: a.roleHint,
      provider: a.provider,
      model: a.model,
      approvalMode: a.approvalMode,
      worktree: a.worktree,
      promptTemplate: a.edited ?? a.promptTemplate,
    })),
  };
}

const worthFixing = (health) => (health?.checks || []).filter((c) => c.severity !== 'ok');
let checkTimer = null;
let checkSeq = 0;
/** Ask the hub what is worth changing. The rules are in analyzeWorkflowHealth(), and only there. */
function checkDraft(delay = 250) {
  clearTimeout(checkTimer);
  const seq = ++checkSeq;
  checkTimer = setTimeout(async () => {
    if (!selected() && !building()) return;
    const res = await api('/api/runner/workflows/analyze', { method: 'POST', body: JSON.stringify(draftSpec()) }).catch(() => null);
    if (!res || seq !== checkSeq) return;
    wf.advice = worthFixing(res.health);
    const slot = $('wfAdviceSlot');
    const html = renderAdvice();
    if (!slot || html === wf.shownAdvice) return;
    wf.shownAdvice = html;
    slot.innerHTML = html;
  }, delay);
}

/** The words for one check of analyzeWorkflowHealth(). How many agents, and which, is in its title. */
export function adviceWords(check, nameOf = (label) => label) {
  const n = Number.parseInt(check.title, 10);
  const names = (known) => check.title.replace(known, '').split(', ').map(nameOf).join(', ');
  const words = {
    'too-few-roles': () => [t('Add at least 2 agents.'), t('A workflow needs 2 to 4 agents. To run just one, open Agents.')],
    'role-count-bloat': () => [t('{n} agents is a lot for one workflow.', { n }), t('2 to 4 agents finish faster and use fewer tokens.')],
    'multi-writer-collision': () => [t('{n} agents can edit the same files at once.', { n }), t('They could overwrite each other. Give each its own git worktree, or let only one edit.'), t('Use worktrees')],
    'blind-council-writes': () => [t('Agents in a blind round should be read-only.'), t('They work at the same time without seeing each other, so their edits could clash.'), t('Make read-only')],
    'reviewer-has-write': () => [t('{names} can edit files.', { names: names(/ can edit files$/) }), t('An agent that plans or reviews should leave the edits to the others.'), t('Make read-only')],
    'missing-handoff-exit': () => [
      check.title.startsWith('Nobody') ? t('Nobody hands over to {names}.', { names: names(/^Nobody hands over to /) }) : t('No agent is told when to stop.'),
      t('Tell each agent who to @mention when it is done, and the last one to stop and report to you.'), t('Add the missing lines'),
    ],
    'weak-instructions': () => [t('Short instructions for {names}.', { names: names(/^Short instructions for /) }), t('Say what the agent should do, what it may change and who comes next.')],
    'single-model-echo': () => [t('Every agent uses the same model.'), t('Different models catch different mistakes.'), t('Mix models')],
  }[check.id];
  const [title, detail, fixLabel] = words ? words() : [`${check.title}.`, check.detail, check.fixLabel];
  return { title, detail, fixLabel };
}

function renderAdvice() {
  if (!wf.advice.length) return '';
  const urgent = wf.advice.some((c) => c.severity === 'error');
  const nameOf = (label) => { const agent = agentsNow().find((a) => a.label === label); return agent ? agentTexts(agent)[0] : label; };
  const items = wf.advice.map((c) => {
    const { title, detail, fixLabel } = adviceWords(c, nameOf);
    return `<li><span><strong>${esc(title)}</strong> ${esc(detail)}</span>`
      + (c.fixId ? `<button type="button" class="btn-secondary btn-xs" data-wf-fix="${esc(c.fixId)}">${esc(fixLabel || t('Fix'))}</button>` : '')
      + '</li>';
  }).join('');
  return `<section id="wfAdvice" class="wf-advice${urgent ? ' is-urgent' : ''}"><h4>${urgent ? t('Fix this first') : t('Suggestions')}</h4><ul>${items}</ul></section>`;
}

function applyFix(fixId) {
  const all = agentsNow();
  const named = wf.advice.find((c) => c.fixId === fixId)?.roles;
  const agents = Array.isArray(named) ? all.filter((a) => named.includes(a.key)) : all;
  if (fixId === 'isolate-worktrees') for (const a of agents) a.worktree = true;
  if (fixId === 'make-council-readonly' || fixId === 'readonly-reviewers') {
    for (const a of agents) a.approvalMode = pickOption(providerById(a.provider)?.approvalModes, 'read-only');
  }
  if (fixId === 'diversify-models') {
    const pool = installedProviders().length > 1 ? installedProviders() : selectableProviders();
    agents.forEach((a, idx) => setProvider(a, pool[idx % pool.length].id));
  }
  if (fixId === 'add-handoff-rules') addHandoffLines(all);
  noteChange();
  renderDetail();
  checkDraft(0);
}

/** Add who comes next, or when to stop, to the instructions that leave it out. An AI reads them, so they stay English. */
function addHandoffLines(agents) {
  const inBuilder = building();
  const parallel = (inBuilder ? wf.builder : selected()).pattern === 'parallel-worktree';
  const call = (a) => (inBuilder ? `{{${a.key}}}` : `@${a.handle}`);
  agents.forEach((agent, idx) => {
    const text = instructionsOf(agent);
    const calls = (a) => text.includes(`{{${a.key}}}`) || text.toLowerCase().includes(`@${a.handle}`);
    const lines = [];
    if (parallel && idx === 0) {
      const left = agents.slice(1).filter((a) => !calls(a));
      if (left.length) lines.push(`Also give ${left.map(call).join(' and ')} work, and list the files each may change.`);
    }
    const next = parallel ? (idx ? agents[0] : null) : agents[idx + 1];
    if (next && !calls(next)) lines.push(`When you are done, mention ${call(next)} with the files you changed and what to do next.`);
    if (!next && !/\b(human|user|final summary|stop)\b/i.test(text)) lines.push('When everything is checked, post a short summary for the human and stop.');
    if (!lines.length) return;
    const longer = [text, ...lines].join('\n').trim();
    if (inBuilder) agent.promptTemplate = longer;
    else agent.edited = withPlaceholders(agent, longer);
  });
}

// ---------------- Drawing ----------------

/** Redraw one side of the dialog and put focus and scroll position back, so an update never interrupts anyone. */
function repaint(host, html, view = '') {
  const active = host.contains(document.activeElement) ? document.activeElement : null;
  const inFold = active?.tagName === 'SUMMARY';
  const known = inFold ? active.parentElement : active;
  const again = known && (known.id
    ? `#${CSS.escape(known.id)}`
    : [...known.attributes].filter((a) => a.name.startsWith('data-wf-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('') + (inFold ? ' > summary' : ''));
  const scroller = () => host.querySelector('.wf-detail-scroll') || host;
  const top = host.dataset.view === view ? scroller().scrollTop : 0;
  host.innerHTML = html;
  host.dataset.view = view;
  scroller().scrollTop = top;
  if (active) ((again && host.querySelector(again)) || host).focus({ preventScroll: true });
}

function renderList() {
  const list = $('workflowsList');
  if (!list) return;
  const row = (tpl) => {
    const active = !building() && tpl.id === selected()?.id;
    return `<button type="button" class="wf-tpl-card${active ? ' active' : ''}" data-wf-select="${esc(tpl.id)}" aria-pressed="${active}">`
      + `<span class="wf-tpl-name">${esc(textOf(tpl, 'name'))}</span><span class="wf-tpl-tagline">${esc(textOf(tpl, 'tagline'))}</span></button>`;
  };
  const group = (label, items) => (items.length ? `<h3 class="wf-group-label">${label}</h3>${items.map(row).join('')}` : '');
  const mine = wf.templates.filter((t) => t.custom);
  const builtIn = wf.templates.filter((t) => !t.custom);
  const resume = !building() && wf.builder?.touched;
  repaint(list, `<button type="button" id="wfNewCustomBtn" class="btn-secondary btn-sm full-width wf-new-btn" aria-pressed="${building()}">${iconSvg(resume ? 'edit' : 'plus')}<span>${resume ? t('Continue Your Draft') : t('New Workflow')}</span></button>`
    + (mine.length ? group(t('Yours'), mine) + group(t('Built In'), builtIn) : builtIn.map(row).join('')));
}

/** You → @builder → @reviewer → You. */
function renderFlow() {
  const src = building() ? wf.builder : selected();
  const agents = agentsNow();
  const handles = agents.map((a) => a.handle);
  const names = new Map(); // every name a step may use for an agent. One agent's key can be another's handle, and the handle counts.
  for (const nameOf of [(a) => a.key, (a) => a.handle, (a) => src.roles?.find((r) => r.key === a.key)?.defaultHandle]) {
    for (const a of agents) names.set(nameOf(a), `@${a.handle}`);
  }
  let steps = building() ? [] : src.flowSteps || [];
  if (!steps.length) {
    if (src.blindKickoff) steps = ['You', `${handles.join(' + ')} (blind)`, 'You compare'];
    else if (src.pattern === 'parallel-worktree' && handles.length > 2) steps = ['You', handles[0], handles.slice(1).join(' + '), handles[0], 'You'];
    else steps = ['You', ...handles, 'You'];
  }
  return steps.map((raw) => {
    // Workflows saved by older versions use other words for the same steps.
    const step = String(raw).replaceAll(' || ', ' + ').replace('(sealed)', '(blind)').replace(' (worktrees)', '').replace('You pick winner', 'You compare');
    if (/^You\b/.test(step)) return `<span class="wf-flow-node wf-flow-human">${esc(step === 'You' ? t('You') : step === 'You compare' ? t('You compare') : step)}</span>`;
    if (src.id === 'llm-council' && step === 'Peer review') return `<span class="wf-flow-node">${t('Peer review')}</span>`;
    const blind = step.endsWith(' (blind)');
    const text = (blind ? step.slice(0, -8) : step).replace(/[\w-]+/g, (name) => names.get(name) || name);
    const who = text.includes('@') ? text : `@${text}`;
    return `<span class="wf-flow-node">${esc(blind ? t('{agents} (blind)', { agents: who }) : who)}</span>`;
  }).join('<span class="wf-flow-arrow" aria-hidden="true">→</span>');
}

function fieldOptions(agent) {
  const p = providerById(agent.provider);
  const option = (value, label, current) => `<option value="${esc(value)}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
  const providers = selectableProviders();
  const models = [...modelsForProvider(agent.provider)];
  if (agent.model && !models.some((m) => m.id === agent.model)) models.push({ id: agent.model, label: agent.model });
  return {
    provider: (p && !providers.includes(p) ? [...providers, p] : providers)
      .map((pr) => option(pr.id, isInstalled(pr) ? pr.label : t('{name} (not installed)', { name: pr.label }), agent.provider)).join(''),
    model: option('', t("Tool's default"), agent.model) + models.map((m) => option(m.id, m.label || m.id, agent.model)).join(''),
    approvalMode: (p?.approvalModes || ['ask']).filter((m) => m !== 'yolo').map((m) => option(m, APPROVAL_LABELS[m] || m, agent.approvalMode)).join(''),
    effort: p?.efforts?.length > 1
      ? p.efforts.map((e) => option(e, EFFORT_WORDS[e] || e.charAt(0).toUpperCase() + e.slice(1), agent.effort)).join('')
      : '',
  };
}

const field = (label, control) => `<label class="wf-field"><span>${label}</span>${control}</label>`;

/** A row that says who does what with which tool. Opening it shows the settings. */
function renderAgent(agent, idx) {
  const p = providerById(agent.provider);
  const options = fieldOptions(agent);
  const council = !building() && selected().id === 'llm-council';
  const at = (name) => `data-wf-field="${name}" data-wf-idx="${idx}"`;
  const pick = (label, name) => (options[name] ? field(label, `<select class="field-select compact" ${at(name)}>${options[name]}</select>`) : '');
  const write = (label, name, max) => field(label, `<input type="text" class="field-input compact" ${at(name)} value="${esc(agent[name])}" maxlength="${max}" autocomplete="off" />`);
  const model = modelsForProvider(agent.provider).find((m) => m.id === agent.model)?.label || agent.model;
  const tool = PROVIDER_NAMES[agent.provider] || p?.label || agent.provider;
  const setup = [tool, model, APPROVAL_LABELS[agent.approvalMode], agent.worktree ? t('Own worktree') : ''].filter(Boolean).join(' · ');
  const others = building() ? wf.builder.roles.filter((a) => a !== agent).map((a) => `<code>{{${esc(a.key)}}}</code>`).reduce((a, b) => t('{a} or {b}', { a, b })) : '';
  const fold = `${building() ? 'new' : selected().id}:${agent.key}`;
  const [label, hint] = agentTexts(agent);
  return `<details class="wf-role-card" data-wf-fold="${esc(fold)}" data-wf-agent="${idx}"${wf.open.has(fold) ? ' open' : ''}>`
    + `<summary><span class="wf-role-who"><strong class="wf-role-title">${esc(label)}</strong> <span class="wf-role-handle mono-meta">@${esc(agent.handle)}</span></span>`
    + `<span class="wf-role-setup">${esc(setup)}${isInstalled(p) ? '' : ` <span class="wf-role-missing">${t('Not installed')}</span>`}</span>${iconSvg('chevronDown')}`
    + `<span class="wf-role-hint">${esc(hint)}</span></summary>`
    + '<div class="wf-role-body">'
    + (isInstalled(p) ? '' : `<p class="wf-role-missing">${t('{name} is not installed on this computer. Install it, or choose another provider.', { name: esc(tool) })}</p>`)
    + `<div class="wf-role-grid">${building() ? write(t('Role'), 'label', 48) : ''}${write(t('Handle'), 'handle', 32)}${pick(t('Provider'), 'provider')}${pick(t('Model'), 'model')}${council ? '' : pick(t('Permissions'), 'approvalMode')}${pick(t('Effort'), 'effort')}${building() ? write(t('What it does'), 'roleHint', 120) : ''}</div>`
    + (council ? '' : `<label class="check-row"><input type="checkbox" ${at('worktree')}${agent.worktree ? ' checked' : ''} /><span>${t('Work in its own git worktree')}</span></label>`)
    + field(t('Instructions'), `<textarea class="field-textarea wf-prompt-area" rows="6" ${at('instructions')}>${esc(instructionsOf(agent))}</textarea>`)
    + (building() ? `<p class="field-hint">${t('Write {names} to mention another agent, and {room} for the room.', { names: others, room: '<code>#{{channel}}</code>' })}</p>` : '')
    + (building() && wf.builder.roles.length > 2 ? `<button type="button" class="btn-secondary btn-xs wf-remove" data-wf-remove-role="${idx}">${t('Remove Agent')}</button>` : '')
    + '</div></details>';
}

const footer = (cancelId, okId, okLabel) => `<div class="wf-detail-footer"><span id="wfApplyError" class="form-error" role="alert"></span>`
  + `<div class="wf-footer-actions"><button type="button" class="btn-secondary btn-sm" id="${cancelId}">${t('Cancel')}</button>`
  + `<button type="button" class="btn-primary btn-sm" id="${okId}"${wf.busy ? ' disabled' : ''}>${okLabel}</button></div></div>`;
function launchLabel() {
  if (wf.busy) return t('Starting…');
  if (selected()?.id === 'llm-council') return wf.councilLead ? t('Connect Council') : t('Start');
  return wf.taskPrompt.trim() ? t('Start') : t('Set Up Team');
}

function councilOptions() {
  if (!wf.councilLeads.length) return '';
  const choices = wf.councilLeads.filter((a) => !a.council).map(({ id }) =>
    `<option value="${esc(id)}"${wf.councilLead === id ? ' selected' : ''}>@${esc(id)}</option>`).join('');
  const links = wf.councilLeads.filter((a) => a.council).map(({ id, council }) =>
    `<p class="field-hint">@${esc(id)} → #${esc(roomLabel(council))} <button type="button" class="btn-secondary btn-xs" data-wf-unlink="${esc(id)}">${t('Disconnect')}</button></p>`).join('');
  return links + (choices ? field(t('Who asks the council'),
    `<select id="wfCouncilLead" class="field-select compact"><option value="">${t('Me, now')}</option>${choices}</select>`) : '');
}

function adviceSlot() {
  wf.shownAdvice = renderAdvice();
  return `<div id="wfAdviceSlot" aria-live="polite">${wf.shownAdvice}</div>`;
}

function templateHtml(tpl) {
  const here = roomLabel(currentRoom());
  const inNew = wf.roomMode === 'new';
  const linked = tpl.id === 'llm-council' && wf.councilLead;
  const actions = tpl.id === 'llm-council' ? '' : tpl.custom
    ? `<button type="button" class="btn-secondary btn-xs" id="wfEditCustomBtn">${t('Edit')}</button><button type="button" class="btn-secondary btn-xs" id="wfDeleteCustomBtn">${t('Delete')}</button>`
    : `<button type="button" class="btn-secondary btn-xs" id="wfCloneCustomBtn" title="${t('Change a copy of this workflow and save it as your own')}">${t('Customize')}</button>`;
  return '<div class="wf-detail-scroll">'
    + `<div class="wf-detail-head"><h3 class="wf-detail-title">${esc(textOf(tpl, 'name'))}</h3><div class="wf-detail-actions">${actions}</div></div>`
    + `<p class="wf-flow-bar">${renderFlow()}</p>`
    + `<dl class="wf-explain-grid"><div><dt>${t('How it works')}</dt><dd>${esc(textOf(tpl, 'howItWorks'))}</dd></div><div><dt>${t('When to use it')}</dt><dd>${esc(textOf(tpl, 'whenToUse'))}</dd></div></dl>`
    + (tpl.id === 'llm-council' ? councilOptions() : '')
    + (linked ? `<p class="field-hint">${t('Tell @{lead} when to ask the council. Each question gets its own thread in the council’s room. The final answer comes back here, and @{lead} goes on.', { lead: esc(wf.councilLead) })}</p>` : `<label class="wf-field wf-task"><span class="wf-section-label">${t('Task')}</span><textarea id="wfTaskPrompt" class="field-textarea" rows="3" placeholder="${esc(textOf(tpl, 'kickoffPlaceholder'))}">${esc(wf.taskPrompt)}</textarea></label>`
    + (tpl.id === 'llm-council' ? '' : `<p class="field-hint">${t('Without a task the team is set up and waits for your first message in the room.')}</p>`))
    + adviceSlot()
    + `<div class="wf-roles-head-row"><h4 class="wf-section-label">${t('Agents')}</h4><button type="button" class="btn-secondary btn-xs${wf.changed.has(tpl.id) ? '' : ' hidden'}" id="wfResetBtn">${t('Undo Changes')}</button></div>`
    + `<div class="wf-roles-list">${agentsOf(tpl).map(renderAgent).join('')}</div>`
    + `<h4 class="wf-section-label">${t('Room')}</h4><div class="wf-roles-list"><details class="wf-role-card" data-wf-fold="room"${wf.open.has('room') ? ' open' : ''}>`
    + `<summary><span class="wf-role-who">${inNew ? t('New room') : t('This room')} <span class="wf-room-now mono-meta">#${esc(roomName())}</span></span><span class="wf-role-setup wf-folder-now" title="${esc(wf.cwd)}">${esc(folderNote())}</span>${iconSvg('chevronDown')}</summary>`
    + '<div class="wf-role-body"><div class="wf-role-grid">'
    + field(t('Room'), `<select id="wfRoomMode"${linked ? ' disabled' : ''} class="field-select compact"><option value="new"${inNew ? ' selected' : ''}>${t('New room')}</option><option value="current"${inNew ? '' : ' selected'}>${t('This room (#{room})', { room: esc(here) })}</option></select>`)
    + (inNew ? field(t('Room name'), `<input id="wfChannelName" type="text" class="field-input compact" value="${esc(wf.channelName)}" placeholder="${esc(tpl.defaultChannel)}" maxlength="64" autocomplete="off" />`) : '')
    + '</div>'
    + field(t('Folder the agents work in'), `<input id="wfCwdInput" type="text" class="field-input compact" value="${esc(wf.cwd)}" placeholder="${t('The project folder')}" autocomplete="off" />`)
    + '</div></details></div>'
    + `</div>${footer('wfCancelBtn', 'wfLaunchBtn', launchLabel())}`;
}

function builderHtml(b) {
  const text = (label, name, id, max, hint = '') => field(label, `<input id="${id}" type="text" class="field-input compact" data-wf-text="${name}" value="${esc(b[name])}" maxlength="${max}" placeholder="${esc(hint)}" autocomplete="off" />`);
  const patterns = wf.patterns.map((p) => `<button type="button" class="wf-pat-card${p.id === b.pattern ? ' active' : ''}" data-wf-pattern="${esc(p.id)}" aria-pressed="${p.id === b.pattern}"><strong>${esc(patternText(p, 'name'))}</strong><span>${esc(patternText(p, 'tagline'))}</span></button>`).join('');
  return '<div class="wf-detail-scroll">'
    + `<div class="wf-detail-head"><h3 class="wf-detail-title">${b.editingId ? t('Edit Workflow') : t('New Workflow')}</h3></div>`
    + `<div class="wf-name-row">${text(t('Name'), 'name', 'wfBName', 64, t('Release check'))}${text(t('Room name'), 'defaultChannel', 'wfBChannel', 48, t('Same as the workflow'))}</div>`
    + `<h4 class="wf-section-label">${t('Pattern')}</h4><div class="wf-pattern-grid">${patterns}</div>`
    + `<div class="wf-roles-head-row"><h4 class="wf-section-label">${t('Agents')}</h4>${b.roles.length < MAX_AGENTS ? `<button type="button" class="btn-secondary btn-xs" id="wfAddRoleBtn">${iconSvg('plus')}<span>${t('Add Agent')}</span></button>` : ''}</div>`
    + `<p class="wf-flow-bar">${renderFlow()}</p>`
    + adviceSlot()
    + `<div class="wf-roles-list">${b.roles.map(renderAgent).join('')}</div>`
    + `<details class="advanced-drawer" data-wf-fold="about"${wf.open.has('about') ? ' open' : ''}><summary>${t('Description (optional)')}</summary><div class="wf-role-body">`
    + text(t('Short description, shown in the list'), 'tagline', 'wfBTagline', 140)
    + text(t('How it works'), 'howItWorks', 'wfBHow', 1000)
    + text(t('When to use it'), 'whenToUse', 'wfBWhen', 300)
    + '</div></details>'
    + `</div>${footer('wfCancelBuilderBtn', 'wfSaveCustomBtn', wf.busy ? t('Saving…') : t('Save'))}`;
}

function renderDetail() {
  const pane = $('workflowsDetail');
  if (!pane) return;
  if (building()) repaint(pane, builderHtml(wf.builder), 'builder');
  else if (selected()) repaint(pane, templateHtml(selected()), selected().id);
}

/** Typing changes these parts in place. Rebuilding the pane would take the field away mid-word. */
function refreshTexts() {
  const pane = $('workflowsDetail');
  const flow = pane?.querySelector('.wf-flow-bar');
  if (!flow) return;
  flow.innerHTML = renderFlow();
  const room = pane.querySelector('.wf-room-now');
  if (room) room.textContent = `#${roomName()}`;
  const folder = pane.querySelector('.wf-folder-now');
  if (folder) { folder.textContent = folderNote(); folder.title = wf.cwd; }
  $('wfResetBtn')?.classList.toggle('hidden', !wf.changed.has(selected().id));
  agentsNow().forEach((agent, idx) => {
    const row = pane.querySelector(`[data-wf-agent="${idx}"]`);
    const [label, hint] = agentTexts(agent);
    row.querySelector('.wf-role-title').textContent = label;
    row.querySelector('.wf-role-handle').textContent = `@${agent.handle}`;
    row.querySelector('.wf-role-hint').textContent = hint;
    const text = row.querySelector('textarea');
    if (text !== document.activeElement) text.value = instructionsOf(agent);
  });
}

function setBusy(busy) {
  wf.busy = busy;
  const start = $('wfLaunchBtn');
  const save = $('wfSaveCustomBtn');
  if (start) { start.disabled = busy; start.textContent = launchLabel(); }
  if (save) { save.disabled = busy; save.textContent = busy ? t('Saving…') : t('Save'); }
}
function showError(text) {
  const el = $('wfApplyError');
  if (el) el.textContent = text;
}

// ---------------- Choosing, building, saving ----------------

function selectTemplate(id) {
  const tpl = wf.templates.find((t) => t.id === id) || wf.templates[0];
  if (!tpl) return;
  wf.mode = 'browse';
  if (!wf.builder?.touched) wf.builder = null;
  if (wf.selectedId !== tpl.id) wf.councilLead = '';
  wf.selectedId = tpl.id;
  // A room of that name may be left from an earlier run. "New room" should mean a new one.
  if (!wf.roomTyped) wf.channelName = wf.ctx?.freeRoomName?.(tpl.defaultChannel) || tpl.defaultChannel;
  wf.advice = wf.changed.has(tpl.id) ? [] : worthFixing(tpl.health);
  renderList();
  renderDetail();
  checkDraft(0);
  loadModelsFor(agentsOf(tpl));
}

function openBuilder(builder) {
  wf.builder = { touched: false, editingId: null, kept: new Map(), ...builder };
  for (const key of [...wf.open]) if (key.startsWith('new:') || key === 'about') wf.open.delete(key);
  showBuilder();
}

function showBuilder() {
  wf.mode = 'builder';
  wf.advice = [];
  renderList();
  renderDetail();
  checkDraft(0);
  loadModelsFor(wf.builder.roles);
}

/** What someone typed goes only after a second click. */
function mayDropDraft(btn) {
  if (!wf.builder?.touched || wf.ctx?.confirmFirst?.(btn) !== false) return true;
  const name = wf.builder.name.trim();
  showToast(name ? t('This discards your draft "{name}".', { name }) : t('This discards your draft.'), 'info', 3500);
  return false;
}

function fromPattern(id) {
  const pat = wf.patterns.find((p) => p.id === id) || wf.patterns[0];
  return {
    pattern: pat.id,
    category: pat.defaultCategory,
    blindKickoff: Boolean(pat.blindKickoff),
    name: '',
    defaultChannel: '',
    tagline: '',
    howItWorks: patternText(pat, 'tagline'),
    whenToUse: patternText(pat, 'bestFor'),
    kickoffPlaceholder: '',
    roles: pat.starterRoles.map((r, idx) => {
      const [label, roleHint] = roleTexts(PATTERN_WORDS[pat.id], r);
      const agent = toAgent({ ...r, label, roleHint });
      setProvider(agent, providerForNewAgent(idx, agent.tier));
      return agent;
    }),
  };
}

/** The own workflow, or a copy of a built-in one, with the changes made in the dialog. */
function fromTemplate(tpl, { copy = false } = {}) {
  return {
    editingId: copy ? null : tpl.id,
    pattern: tpl.pattern,
    category: tpl.category,
    blindKickoff: tpl.blindKickoff,
    name: copy ? t('My {name}', { name: textOf(tpl, 'name') }).slice(0, 64) : tpl.name,
    defaultChannel: tpl.defaultChannel,
    tagline: textOf(tpl, 'tagline'),
    howItWorks: textOf(tpl, 'howItWorks'),
    whenToUse: textOf(tpl, 'whenToUse'),
    kickoffPlaceholder: textOf(tpl, 'kickoffPlaceholder'),
    from: agentsOf(tpl).map((a) => ({ ...a })), // what the start page showed when this was made
    roles: agentsOf(tpl).map((a) => {
      const role = tpl.roles.find((r) => r.key === a.key);
      // The hub may have numbered the handle (builder-2) because it is taken today. That is not part of the workflow.
      const handle = a.handle === role.suggestedHandle ? role.defaultHandle : a.handle;
      const [label, roleHint] = roleTexts(tpl.custom ? null : TEMPLATE_WORDS[tpl.id], a);
      return { ...a, label, roleHint, handle, promptTemplate: a.edited ?? a.promptTemplate, edited: null };
    }),
  };
}

/** Another pattern brings other agents. What was written for this one comes back when you return to it. */
function switchPattern(id) {
  const b = wf.builder;
  if (!b || id === b.pattern) return;
  b.kept.set(b.pattern, b);
  const { editingId, from, name, defaultChannel, touched, kept } = b;
  wf.builder = { ...(kept.get(id) || fromPattern(id)), editingId, from, name, defaultChannel, touched, kept };
  wf.advice = [];
  renderDetail();
  checkDraft(0);
}

function addAgent() {
  const b = wf.builder;
  if (!b || b.roles.length >= MAX_AGENTS) return;
  let n = b.roles.length + 1;
  while (b.roles.some((a) => a.key === `agent${n}` || a.handle === `agent-${n}`)) n++;
  const agent = toAgent({
    key: `agent${n}`,
    label: t('Agent {n}', { n }),
    defaultHandle: `agent-${n}`,
    tier: b.blindKickoff ? 'reasoning' : 'coder',
    approvalMode: b.blindKickoff ? 'read-only' : 'auto_safe',
    effort: 'medium',
    worktree: b.pattern === 'parallel-worktree',
    promptTemplate: b.blindKickoff
      ? 'You are {{self}} in the "{{workflowName}}" blind round in #{{channel}}.\n1. Read the code without changing it, then post your own answer for the human.'
      : 'You are {{self}} in the "{{workflowName}}" workflow in #{{channel}}.\n1. Do your part of the task and run the tests.\n2. Report the result and stop.',
  });
  setProvider(agent, providerForNewAgent(b.roles.length, agent.tier));
  b.roles.push(agent);
  b.touched = true;
  wf.open.add(`new:${agent.key}`);
  renderDetail();
  $('workflowsDetail')?.querySelector(`[data-wf-field="label"][data-wf-idx="${b.roles.length - 1}"]`)?.focus();
  checkDraft(0);
}

async function loadWorkflows(selectId = null) {
  const res = await api(`/api/runner/workflows?channel=${encodeURIComponent(currentRoom())}`);
  wf.councilLeads = res.councilLeads || [];
  wf.councilLead = '';
  const before = wf.templates;
  wf.templates = res?.templates || [];
  wf.patterns = res?.patterns || [];
  wf.providers = res?.providers || [];
  for (const id of [...wf.drafts.keys()]) {
    // Another window may have saved the workflow, and a handle the hub suggested earlier may be taken by now.
    const [old, now] = [before, wf.templates].map((list) => (list.find((t) => t.id === id)?.roles || []).map(toAgent));
    keepChanges(id, old, now);
  }
  // A draft whose workflow was deleted is saved as a new one.
  if (wf.builder && !wf.templates.some((t) => t.id === wf.builder.editingId)) wf.builder.editingId = null;
  if (!building()) { selectTemplate(selectId || wf.selectedId); return; }
  renderList();
  renderDetail();
  checkDraft(0);
}

async function saveBuilder() {
  const b = wf.builder;
  if (!b || wf.busy) return;
  if (b.name.trim().length < 2) {
    showError(t('Give the workflow a name first.'));
    $('wfBName')?.focus();
    return;
  }
  const said = (text) => text.trim() || undefined;
  const pattern = wf.patterns.find((p) => p.id === b.pattern);
  showError('');
  setBusy(true);
  try {
    const res = await api(b.editingId ? `/api/runner/workflows/${encodeURIComponent(b.editingId)}` : '/api/runner/workflows', {
      method: b.editingId ? 'PUT' : 'POST',
      body: JSON.stringify({
        name: b.name.trim(),
        pattern: b.pattern,
        category: b.category,
        blindKickoff: b.blindKickoff,
        defaultChannel: said(b.defaultChannel),
        tagline: said(b.tagline) || patternText(pattern, 'tagline'),
        howItWorks: said(b.howItWorks) || patternText(pattern, 'tagline'),
        whenToUse: said(b.whenToUse) || patternText(pattern, 'bestFor'),
        kickoffPlaceholder: said(b.kickoffPlaceholder) || t('What should this team do?'),
        roles: b.roles.map((a) => ({
          key: a.key,
          label: a.label.trim(),
          defaultHandle: a.handle,
          roleHint: a.roleHint.trim(),
          tier: a.tier,
          preferredProvider: a.provider,
          preferredModel: a.model,
          approvalMode: a.approvalMode,
          effort: a.effort,
          worktree: a.worktree,
          promptTemplate: a.promptTemplate,
        })),
      }),
    });
    wf.builder = null;
    wf.mode = 'browse';
    // What was changed on the start page after this draft was made is not in it, so it stays there.
    if (b.editingId) keepChanges(b.editingId, b.from, wf.templates.find((t) => t.id === b.editingId).roles.map(toAgent));
    setBusy(false);
    await loadWorkflows(res.workflow.id);
    showToast(t('Saved "{name}"', { name: res.workflow.name }), 'success');
  } catch (err) {
    showError(err?.message || t('The workflow was not saved.'));
  } finally {
    setBusy(false);
  }
}

async function deleteSelected() {
  const tpl = selected();
  if (!tpl?.custom || wf.busy) return;
  try {
    await api(`/api/runner/workflows/${encodeURIComponent(tpl.id)}`, { method: 'DELETE' });
    await loadWorkflows();
    showToast(t('Deleted "{name}"', { name: tpl.name }), 'success');
  } catch (err) {
    showError(err?.message || t('The workflow was not deleted.'));
  }
}

async function startSelected() {
  const tpl = selected();
  if (!tpl || wf.busy) return;
  const lead = tpl.id === 'llm-council' && wf.councilLead;
  if (tpl.id === 'llm-council' && !lead && !wf.taskPrompt.trim()) {
    showError(t('Enter a question to start the council.'));
    $('wfTaskPrompt').focus();
    return;
  }
  const inNew = wf.roomMode === 'new';
  const channel = inNew ? wf.channelName.trim() || tpl.defaultChannel : currentRoom();
  showError('');
  setBusy(true);
  try {
    const res = await api('/api/runner/workflows/apply', {
      method: 'POST',
      body: JSON.stringify({
        templateId: tpl.id,
        createChannel: inNew,
        channel,
        channelName: inNew ? channel : undefined,
        workspace_id: sessionId(),
        cwd: wf.cwd.trim(),
        taskPrompt: lead ? '' : wf.taskPrompt.trim(),
        ...(lead ? { councilLead: lead, sourceChannel: currentRoom() } : {}),
        agents: agentsOf(tpl).map((a) => ({
          roleKey: a.key,
          id: a.handle,
          provider: a.provider,
          model: a.model,
          effort: a.effort,
          approvalMode: a.approvalMode,
          worktree: a.worktree,
          ...(a.edited === null ? {} : { systemPrompt: instructionsOf(a) }),
        })),
      }),
    });
    if (!lead) wf.taskPrompt = '';
    wf.roomTyped = false;
    wf.folders.delete(sessionId());
    forgetChanges(tpl.id);
    $('workflowsDialog')?.close();
    await wf.ctx?.onWorkflowApplied?.(res);
    showToast(res.council_lead
      ? t('Council connected to @{lead} in #{room}', { lead: res.council_lead, room: roomLabel(res.source_channel) })
      : res.kickoff_seq
      ? t('Started {name} in #{room}', { name: textOf(tpl, 'name'), room: roomLabel(res.channel) })
      : t('The team is ready in #{room}. Write the task and send it.', { room: roomLabel(res.channel) }), 'success', 4000);
  } catch (err) {
    showError(err?.message || t('The workflow did not start.'));
  } finally {
    setBusy(false);
  }
}

// ---------------- Events ----------------

function editAgent(idx, name, value) {
  const agent = agentsNow()[idx];
  if (!agent) return;
  noteChange();
  if (name === 'provider') setProvider(agent, value);
  else if (name === 'instructions' && building()) agent.promptTemplate = value;
  else if (name === 'instructions') agent.edited = withPlaceholders(agent, value);
  else if (name === 'handle') agent.handle = value.trim().toLowerCase().replace(/^@+/, '');
  else agent[name] = value;
  if (['label', 'roleHint', 'handle', 'instructions'].includes(name)) refreshTexts();
  else renderDetail();
  checkDraft();
}

function onEdit(e) {
  const el = e.target;
  // Text reports while it is typed, lists and checkboxes once they are set.
  if (el.matches('select, input[type="checkbox"]') !== (e.type === 'change')) return;
  const value = el.type === 'checkbox' ? el.checked : el.value;
  if (el.dataset.wfField) editAgent(Number(el.dataset.wfIdx), el.dataset.wfField, value);
  else if (el.dataset.wfText) Object.assign(wf.builder, { [el.dataset.wfText]: value, touched: true });
  else if (el.id === 'wfCouncilLead') {
    wf.councilLead = value;
    if (value) wf.roomMode = 'new';
    renderDetail();
    showError('');
  }
  else if (el.id === 'wfRoomMode') { wf.roomMode = value; renderDetail(); }
  else if (el.id === 'wfChannelName') { wf.channelName = value; wf.roomTyped = Boolean(value.trim()); refreshTexts(); }
  else if (el.id === 'wfCwdInput') { wf.cwd = value; wf.folders.set(sessionId(), value); refreshTexts(); }
  else if (el.id === 'wfTaskPrompt') { wf.taskPrompt = value; $('wfLaunchBtn').textContent = launchLabel(); }
}

async function disconnectCouncil(lead) {
  try {
    await api('/api/runner/workflows/council/unlink', {
      method: 'POST', body: JSON.stringify({ lead, channel: currentRoom() }),
    });
    await loadWorkflows('llm-council');
  } catch (err) { showError(err.message); }
}

function onDetailClick(e) {
  const hit = (sel) => e.target.closest(sel);
  const fix = hit('[data-wf-fix]');
  const pattern = hit('[data-wf-pattern]');
  const remove = hit('[data-wf-remove-role]');
  const del = hit('#wfDeleteCustomBtn');
  const undo = hit('#wfResetBtn');
  const clone = hit('#wfCloneCustomBtn');
  const edit = hit('#wfEditCustomBtn');
  const cancel = hit('#wfCancelBuilderBtn');
  const unlink = hit('[data-wf-unlink]');
  if (unlink) disconnectCouncil(unlink.dataset.wfUnlink);
  else if (fix) applyFix(fix.dataset.wfFix);
  else if (pattern) switchPattern(pattern.dataset.wfPattern);
  else if (remove) {
    if (wf.ctx?.confirmFirst?.(remove) === false) return;
    wf.builder.roles.splice(Number(remove.dataset.wfRemoveRole), 1);
    wf.builder.touched = true;
    renderDetail();
    checkDraft(0);
  } else if (del) { if (wf.ctx?.confirmFirst?.(del) !== false) deleteSelected(); }
  else if (hit('#wfAddRoleBtn')) addAgent();
  else if (undo) { if (wf.ctx?.confirmFirst?.(undo) !== false) { forgetChanges(selected().id); renderDetail(); checkDraft(0); } }
  else if (clone) { if (mayDropDraft(clone)) openBuilder(fromTemplate(selected(), { copy: true })); }
  else if (edit) {
    if (wf.builder?.touched && wf.builder.editingId === selected().id) showBuilder();
    else if (mayDropDraft(edit)) openBuilder(fromTemplate(selected()));
  } else if (cancel) { if (mayDropDraft(cancel)) { wf.builder = null; selectTemplate(wf.selectedId); } }
  else if (hit('#wfSaveCustomBtn')) saveBuilder();
  else if (hit('#wfCancelBtn')) $('workflowsDialog')?.close();
  else if (hit('#wfLaunchBtn')) startSelected();
}

function bindWorkflowsDialog() {
  if (wf.bound) return;
  wf.bound = true;
  const dlg = $('workflowsDialog');
  const detail = $('workflowsDetail');
  $('closeWorkflowsBtn')?.addEventListener('click', () => dlg.close());
  dlg?.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  $('workflowsList')?.addEventListener('click', (e) => {
    const card = e.target.closest('[data-wf-select]');
    if (card) selectTemplate(card.dataset.wfSelect);
    else if (e.target.closest('#wfNewCustomBtn') && !building()) {
      if (wf.builder?.touched) showBuilder();
      else openBuilder(fromPattern('sequential'));
    }
  });
  detail?.addEventListener('input', onEdit);
  detail?.addEventListener('change', onEdit);
  detail?.addEventListener('click', onDetailClick);
  detail?.addEventListener('toggle', (e) => {
    const fold = e.target.dataset?.wfFold;
    if (fold) wf.open[e.target.open ? 'add' : 'delete'](fold);
  }, true);
}

export function initWorkflows(ctx) {
  wf.ctx = ctx;
  bindWorkflowsDialog();
  $('workflowsBtn')?.addEventListener('click', () => openWorkflowsDialog());
}

export async function openWorkflowsDialog() {
  const dlg = $('workflowsDialog');
  if (!dlg) return;
  if (wf.ctx?.isTeammate?.()) { showToast(t('Only the owner can start workflows.'), 'info'); return; }
  if (!wf.ctx?.runnersEnabled?.()) { showToast(t('Built-in agents are off here, so workflows cannot run.'), 'info'); return; }
  // Everything typed is still here, so closing the dialog by accident costs nothing.
  if (!wf.builder?.touched) { wf.builder = null; wf.mode = 'browse'; }
  wf.cwd = wf.folders.get(sessionId()) ?? (wf.ctx?.currentWorkspaceCwd?.() || '');
  $('workflowsList').innerHTML = `<p class="wf-loading">${t('Loading…')}</p>`;
  $('workflowsDetail').innerHTML = '';
  dlg.showModal();
  try {
    await loadWorkflows();
  } catch (err) {
    $('workflowsList').innerHTML = `<p class="form-error">${esc(err?.message || t('The workflows did not load.'))}</p>`;
  }
}
