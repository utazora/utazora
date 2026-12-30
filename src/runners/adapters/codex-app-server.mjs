// Codex app-server adapter: one long-lived `codex app-server --stdio` JSON-RPC v2 session.
import { truncateUtf8Bytes } from '../diff.mjs';
import { planOf, readCodexLimits } from '../plan-limits.mjs';
import { estimateTurnCost, resolveContextWindow } from '../presets.mjs';
import { isInsideDir } from '../workspace.mjs';
import { StdioSession, codexMcpFlags, emitToolResult, emitUsageEvent, normalizePlanItems, toolDuration } from './shared.mjs';
import { summarizeToolInput } from './summaries.mjs';

export function codexApprovalPolicy(approvalMode) {
  return approvalMode === 'read-only' ? 'never' : approvalMode === 'auto-edits' ? 'on-request' : 'untrusted';
}

export function codexSandboxMode(approvalMode) {
  return approvalMode === 'read-only' || approvalMode === 'plan' ? 'read-only' : 'workspace-write';
}

export function codexSandboxPolicy(approvalMode, cwd, addDirs = [], readOnlyDirs = []) {
  if (approvalMode === 'read-only' || approvalMode === 'plan') return { type: 'readOnly', networkAccess: false };
  const ro = (readOnlyDirs || []).filter(Boolean);
  const writableRoots = [...new Set([cwd, ...(addDirs || [])].filter(Boolean))].filter((r) => !ro.some((d) => isInsideDir(r, d)));
  return writableRoots.length ? { type: 'workspaceWrite', writableRoots, networkAccess: false } : { type: 'readOnly', networkAccess: false };
}

export function buildCodexAppServerArgs(config, { disableMcp = [], hubMcp = null } = {}) {
  return [
    'app-server', '--stdio',
    ...(config.effort ? ['-c', `model_reasoning_effort="${config.effort}"`] : []),
    ...codexMcpFlags({ disableMcp, hubMcp }),
    '-c', `sandbox_mode="${codexSandboxMode(config.approvalMode)}"`,
    '-c', 'sandbox_workspace_write.network_access=false',
  ];
}

// Codex asks the owner in a message of its own, and works on or ends its turn (codex-rs, tag rust-v0.177.4,
// core/src/tools/handlers/request_user_input_async.rs). It gets the answer as a message, written the way its own window writes it.
const answerMessage = (answers) => `<send_user_message_question_reply>\n${JSON.stringify(answers)}\n</send_user_message_question_reply>`;
const REPLY_INSTEAD = 'Your question to the owner is closed now. If this message does not answer it and you still have to know, ask again.';
const WAITING_CHARS = 300;

export class CodexAppServerSession extends StdioSession {
  constructor(opts) {
    super(opts, ['model', 'effort', 'approvalMode', 'planMode']);
    this.codexMcp = opts.codexMcp || {};
    this.readOnlyDirs = opts.readOnlyDirs || [];
    this.requireResume = Boolean(opts.requireResume);
    this.initialized = false;
    this.threadReady = false;
    this.activeTurnId = null;
    this.streamedItems = new Set();
    this.streamedOutputItems = new Set();
    this.itemFiles = new Map();
    this.lastTurnDiff = '';
    this.lastUsage = null;
    this.lastStepUsage = null;
    this.reportedContext = opts.resumeContext || null;
    this.earlyNotifications = null;
    this.turnReady = false;
    this.initInfo = null;
    this.lastError = '';
    this.steerMissing = false; // an older server without turn/steer
    this.steers = new Map(); // id -> { read, accepted, asked }
    this.steerCalls = new Set();
    this.turnParams = null;
    this.shownQuestions = new Set();
    this.replies = new Map(); // id -> the owner's answers that Codex has not read yet
    this.heldTurn = null; // Codex ended its turn, and the owner still has a question of it to answer
    this.mayStart = () => true; // for the turn after that: whether no other Codex works on this sign-in
    this.parts = []; // { id, phase, text, asking }
    this.earlierDiff = '';
  }

  /** null: not yet, the turn is still being set up. */
  get canSteer() {
    if (this.heldTurn) return this.mayStart() ? true : null;
    return this.steerMissing ? false : this.busy && this.turnReady && this.activeTurnId ? true : null;
  }

  /** Nothing runs until the owner has answered. */
  get held() { return Boolean(this.heldTurn); }

  /** Another Codex is done: go on with what came in the meantime. */
  goOn() {
    if (!this.heldTurn) return;
    this.#tellReplies();
    if (this.heldTurn && this.canSteer) this.emit('steerable');
  }

  get #questions() { return [...this.pendingPermissions].filter(([, p]) => p.kind === 'question').map(([key]) => key); }

  #request(method, params, timeoutMs = 30000) {
    return this.rpcRequest(method, params, { timeoutMs, jsonrpc: false, label: 'codex app-server' });
  }

  get modelContextWindow() {
    const report = this.reportedContext;
    return report && report.sessionId === this.sessionId && report.model === this.activeModel ? report.contextWindow : 0;
  }

  #buildTurnEnd(ok, error) {
    const model = this.activeModel || this.config.model || '';
    return {
      ok, resultText: this.turnText, ...(ok ? this.#answer() : {}), costUsd: estimateTurnCost(model, this.lastUsage, { provider: 'codex' }),
      usage: this.lastUsage, lastStepUsage: this.lastStepUsage,
      ...resolveContextWindow(model, { provider: 'codex' }, this.modelContextWindow),
      model, sessionId: this.sessionId, diff: this.lastTurnDiff, error, denials: [],
    };
  }

  start() {
    if (this.alive) return;
    this.initialized = false;
    this.threadReady = false;
    this.spawnChild([...this.command.prefixArgs, ...buildCodexAppServerArgs(this.config, this.codexMcp)], {
      onLine: (line) => this.parseJsonLine(line, (msg) => this.#onMessage(msg)),
      onExit: (code, signal, errMsg) =>
        this.handleExit(code, signal, errMsg, {
          label: 'codex app-server',
          onCleanup: () => { this.initialized = false; this.threadReady = false; this.activeTurnId = null; this.heldTurn = null; this.replies.clear(); },
          buildTurnEnd: (exitErr) => this.#buildTurnEnd(false, exitErr.message),
        }),
    });
  }

  async sendTurn(text, turnOpts = {}) {
    if (!this.alive) this.start();
    this.busy = true;
    this.resetTurnState();
    this.activeTurnId = null;
    this.streamedItems.clear();
    this.streamedOutputItems.clear();
    this.itemFiles.clear();
    this.lastTurnDiff = '';
    this.lastUsage = null;
    this.lastStepUsage = null;
    this.compactionItems = new Set();
    this.legacyCompacted = false;
    this.earlyNotifications = null;
    this.turnReady = false;
    this.lastError = '';
    this.steers.clear();
    this.#dropQuestions();
    this.parts = [];
    this.earlierDiff = '';

    const overrides = turnOpts?.overrides && typeof turnOpts.overrides === 'object' ? turnOpts.overrides : {};
    const effectiveMode = overrides.planMode === true ? 'plan' : overrides.approvalMode || this.config.approvalMode;
    const effectiveModel = overrides.model !== undefined ? overrides.model : this.config.model;
    const effectiveEffort = overrides.effort !== undefined ? overrides.effort : this.config.effort;
    const effectiveCwd = overrides.worktreeCwd || overrides.cwd || this.cwd;
    if (effectiveModel) this.activeModel = effectiveModel;

    try {
      await this.#ensureThread();
      const serviceTier = this.config.speed === 'fast' ? 'priority' : this.config.speed === 'ultrafast' ? 'ultrafast' : null;
      this.turnParams = {
        threadId: this.sessionId, cwd: effectiveCwd, model: effectiveModel || null, effort: effectiveEffort || null,
        ...(serviceTier ? { serviceTier } : {}),
        approvalPolicy: codexApprovalPolicy(effectiveMode),
        sandboxPolicy: codexSandboxPolicy(effectiveMode, effectiveCwd, this.config.addDirs, this.readOnlyDirs),
      };
    } catch (err) {
      return this.#failTurn(err);
    }
    await this.#startTurn(this.#input(text, turnOpts?.images));
  }

  #failTurn(err) {
    this.earlyNotifications = null;
    if (!this.busy) return;
    this.busy = false;
    this.#dropQuestions();
    this.emit('turn_end', this.#buildTurnEnd(false, err.message || 'codex app-server turn failed'));
  }

  /** A turn of Codex. The room's turn takes more than one when Codex ended its own before the owner had answered it. */
  async #startTurn(input, taken = () => {}) {
    this.heldTurn = null;
    this.activeTurnId = null;
    this.turnReady = false;
    this.earlierDiff = this.lastTurnDiff && `${this.lastTurnDiff.replace(/\n$/, '')}\n`;
    // RPC replies and notifications can arrive in the same read. Wait for
    // the authoritative turn id before accepting early usage or completion.
    this.earlyNotifications = [];
    let turnRes;
    try { turnRes = await this.#request('turn/start', { ...this.turnParams, input }); } catch (err) { return this.#failTurn(err); }
    if (!this.busy) return;
    if (turnRes?.turn?.id) this.activeTurnId = turnRes.turn.id;
    const turnResModel = turnRes?.turn?.model || turnRes?.model || turnRes?.thread?.model || '';
    if (turnResModel) this.activeModel = turnResModel;
    const early = this.earlyNotifications;
    this.earlyNotifications = null;
    this.turnReady = true;
    taken();
    for (const [method, params] of early) this.#onNotification(method, params);
    if (turnRes?.turn?.status && turnRes.turn.status !== 'inProgress') this.#finishTurn(turnRes.turn);
    if (!this.canSteer) return;
    this.#tellReplies();
    this.emit('steerable');
  }

  /**
   * Give the running turn one more message. True: the server has it. It has read it at `steered`.
   * `turn/steer`: https://learn.chatgpt.com/docs/app-server. A turn that took a steer does not end before it has
   * read it, and says so with a userMessage item that carries our id (codex-rs, tag rust-v0.177.4, core/src/tasks/mod.rs).
   */
  async steer(id, text, { images, byOwner = false } = {}) {
    if (!this.canSteer) return false;
    const asked = byOwner ? this.#questions : []; // the owner may answer in the chat instead
    const input = this.#input(asked.length ? `${text}\n\n${REPLY_INSTEAD}` : text, images);
    if (!this.heldTurn) return this.#steer(id, input, { asked });
    this.steers.set(id, { read: false, accepted: true, asked });
    await this.#startTurn(input, () => this.#noteRead(id));
    return Boolean(this.steers.get(id)?.read);
  }

  #steer(id, input, { asked = [] } = {}) {
    const entry = { read: false, accepted: false, asked };
    this.steers.set(id, entry);
    const call = this.#request('turn/steer', { threadId: this.sessionId, clientUserMessageId: id, expectedTurnId: this.activeTurnId, input }, 10_000).then(() => {
      entry.accepted = true;
      return true;
    }, (err) => {
      const why = String(err.message || err);
      if (/timed out/.test(why)) return true; // It may have it: the end of the turn tells.
      if (/unknown variant|unknown method|method not found/i.test(why)) this.steerMissing = true;
      this.steers.delete(id);
      return false;
    }).finally(() => this.steerCalls.delete(call));
    this.steerCalls.add(call);
    return call;
  }

  #noteRead(id) {
    const entry = this.steers.get(id);
    if (!entry || entry.read) return;
    entry.read = true;
    this.replies.delete(id);
    const answers = entry.asked.filter((key) => this.pendingPermissions.delete(key));
    this.emit('steered', { id, ...(answers.length ? { answers } : {}) });
  }

  /** It comes as started and as completed, whole both times. */
  #ask(item) {
    if (this.shownQuestions.has(item.id)) return;
    this.shownQuestions.add(item.id);
    const key = `question:${item.id}`;
    this.pendingPermissions.set(key, { kind: 'question', itemId: item.id, titles: item.questions.map((q) => String(q?.title || '')) });
    const input = { questions: item.questions.map((q) => ({ question: String(q?.title || ''), options: (Array.isArray(q?.options) ? q.options : []).map((label) => ({ label: String(label) })) })) };
    this.emit('permission', { requestId: key, toolName: 'AskUserQuestion', input, summary: summarizeToolInput('AskUserQuestion', input), reason: '', suggestions: [], toolUseId: item.id });
  }

  /** Hands over the owner's answers: into the running turn, or as the next one when that turn is over. */
  #tellReplies() {
    if (this.heldTurn) {
      if (!this.replies.size || !this.mayStart()) return;
      const answers = [...this.replies.values()].flat();
      this.replies.clear();
      return void this.#startTurn(this.#input(answerMessage(answers)));
    }
    for (const [id, answers] of this.replies) if (this.canSteer && !this.steers.has(id)) void this.#steer(id, this.#input(answerMessage(answers)));
  }

  #dropQuestions() {
    for (const key of this.#questions) this.pendingPermissions.delete(key);
    this.replies.clear();
    this.heldTurn = null;
  }

  #input(text, images) {
    const input = [{ type: 'text', text }];
    for (const img of Array.isArray(images) ? images : []) {
      if (img?.path) input.push({ type: 'localImage', path: img.path });
      else if (img?.base64 && img?.mime) input.push({ type: 'image', url: `data:${img.mime};base64,${img.base64}` });
    }
    return input;
  }

  async #ensureThread() {
    if (this.initialized && this.threadReady && this.sessionId) return;
    await this.runOnce(async () => {
      if (!this.initialized) {
        this.initInfo = await this.#request('initialize', { clientInfo: { name: 'agent-hub', title: 'Utazora', version: '1.0.0' }, capabilities: { experimentalApi: false } });
        this.writeJson({ method: 'initialized' });
        this.initialized = true;
      }
      if (!this.threadReady) {
        const approvalPolicy = codexApprovalPolicy(this.config.approvalMode);
        const baseParams = { cwd: this.cwd, model: this.config.model || null, approvalPolicy, sandbox: codexSandboxMode(this.config.approvalMode) };
        let res = null;
        if (this.sessionId) {
          try { res = await this.#request('thread/resume', { threadId: this.sessionId, ...baseParams }); } catch (err) {
            if (this.requireResume) throw new Error(`Could not resume the original session: ${err.message}`);
            this.sessionId = null;
          }
        }
        if (!res) res = await this.#request('thread/start', { ...baseParams, developerInstructions: this.systemPrompt || null });
        this.sessionId = res?.thread?.id || this.sessionId;
        const discoveredModel = res?.model || res?.thread?.model || '';
        if (discoveredModel) this.activeModel = discoveredModel;
        const model = this.activeModel || this.config.model || '';
        this.threadReady = true;
        this.emit('session', {
          sessionId: this.sessionId, model, reportedContext: this.reportedContext,
          inventory: {
            version: this.initInfo?.userAgent || res?.thread?.cliVersion || '', model, cwd: res?.cwd || this.cwd,
            permissionMode: typeof res?.approvalPolicy === 'string' ? res.approvalPolicy : approvalPolicy,
            transport: 'codex-app-server', at: new Date().toISOString(),
          },
        });
        this.#askLimits();
      }
    });
  }

  /** How full the plan is. Codex answers this without spending any of it. */
  async #askLimits(timeoutMs = 10_000) {
    if (!planOf(this.config)) return;
    try {
      const said = readCodexLimits(await this.#request('account/rateLimits/read', {}, timeoutMs));
      if (said) this.emit('limits', said);
    } catch { /* an older Codex, or an API key without a plan */ }
  }

  respondPermission(requestId, decision) {
    const key = String(requestId);
    const rec = this.pendingPermissions.get(key);
    if (!rec) return false;
    this.pendingPermissions.delete(key);
    if (rec.kind === 'question') {
      if (decision.interrupt) return true;
      const given = decision.behavior === 'allow' ? decision.updatedInput?.answers || {} : {};
      const none = decision.behavior === 'allow' ? 'The owner left this one open.' : decision.message || 'The owner gave no answer.';
      this.replies.set(key, rec.titles.map((title, i) => ({
        answer: String(given[title || `q${i}`] ?? '').trim() || none,
        question: truncateUtf8Bytes(title.replace(/\s+/g, ' ').trim(), 512).text,
        questionItemId: JSON.stringify(['request_user_input_async', rec.itemId, i]),
      })));
      this.#tellReplies();
      return true;
    }
    let result;
    if (rec.kind === 'command' || rec.kind === 'file_change') {
      result = { decision: decision.behavior === 'allow' ? (decision.always ? 'acceptForSession' : 'accept') : decision.interrupt ? 'cancel' : 'decline' };
    } else if (rec.kind === 'permissions') {
      result = { permissions: decision.behavior === 'allow' ? rec.params?.permissions || {} : {}, scope: decision.always ? 'session' : 'turn' };
    } else if (rec.kind === 'user_input') {
      const given = decision.behavior === 'allow' ? decision.updatedInput?.answers ?? decision.updatedInput ?? {} : {};
      result = { answers: Object.fromEntries(Object.entries(given).map(([id, a]) => [id, { answers: [a?.answers ?? a ?? ''].flat().map(String).filter(Boolean) }])) };
    } else {
      result = { decision: decision.behavior === 'allow' ? 'accept' : 'decline' };
    }
    this.writeJson({ id: rec.id, result });
    return true;
  }

  interrupt() {
    if (!this.alive) return false;
    this.denyAllPending({ behavior: 'deny', message: 'Interrupted by the human.', interrupt: true });
    this.replies.clear();
    if (this.heldTurn) { // Codex itself is done
      this.heldTurn = null;
      this.#finishTurn({ status: 'interrupted', error: { message: 'Interrupted by the human.' } });
    }
    if (this.sessionId && this.activeTurnId) this.#request('turn/interrupt', { threadId: this.sessionId, turnId: this.activeTurnId }, 5000).catch(() => {});
    return true;
  }

  #onMessage(msg) {
    if (this.resolveRpcResponse(msg)) return;
    if (msg.id !== undefined && msg.method) return this.#onServerRequest(msg);
    if (msg.method) this.#onNotification(msg.method, msg.params || {});
  }

  #askPermission(msg, kind, toolName, input, { summary, reason = '', suggestions = [], toolUseId = null } = {}) {
    const key = String(msg.id);
    this.pendingPermissions.set(key, { id: msg.id, kind, params: msg.params || {} });
    this.emit('permission', { requestId: key, toolName, input, summary: summary ?? summarizeToolInput(toolName, input), reason, suggestions, toolUseId });
  }

  #onServerRequest(msg) {
    const p = msg.params || {};
    switch (msg.method) {
      case 'item/commandExecution/requestApproval':
      case 'execCommandApproval': {
        const command = Array.isArray(p.command) ? p.command.join(' ') : String(p.command || '');
        const input = { command, cwd: p.cwd || this.cwd, ...(p.commandActions ? { commandActions: p.commandActions } : {}) };
        return this.#askPermission(msg, 'command', 'exec_command', input, { reason: p.reason || '', suggestions: [{ type: 'acceptForSession' }], toolUseId: p.itemId || p.callId || null });
      }
      case 'item/fileChange/requestApproval':
      case 'applyPatchApproval': {
        const changes = this.itemFiles.get(p.itemId) || p.fileChanges || [];
        const paths = Array.isArray(changes) ? changes.map((c) => c.path).filter(Boolean) : Object.keys(changes || {});
        return this.#askPermission(msg, 'file_change', 'file_change', { grantRoot: p.grantRoot || '', itemId: p.itemId || '', paths }, { reason: p.reason || '', suggestions: [{ type: 'acceptForSession' }], toolUseId: p.itemId || null });
      }
      case 'item/permissions/requestApproval':
        return this.#askPermission(msg, 'permissions', 'permissions', p.permissions || {}, { summary: p.reason || 'Additional sandbox permissions', reason: p.reason || '', suggestions: [{ type: 'session' }], toolUseId: p.itemId || null });
      case 'item/tool/requestUserInput':
        return this.#askPermission(msg, 'user_input', 'AskUserQuestion', { questions: Array.isArray(p.questions) ? p.questions : [] }, { toolUseId: p.itemId || null });
      default:
        this.writeJson({ id: msg.id, error: { code: -32601, message: `Utazora does not handle '${msg.method}'` } });
    }
  }

  #onNotification(method, params) {
    if (method === 'thread/started') return; // The thread/start RPC identifies our thread.
    if (method === 'account/rateLimits/updated') { // It belongs to the account, not to a turn.
      const said = readCodexLimits(params);
      if (said) this.emit('limits', said);
      return;
    }
    if ((params.threadId && params.threadId !== this.sessionId) || (params.thread?.id && params.thread.id !== this.sessionId)) return;
    if (!['warning', 'configWarning', 'error'].includes(method)) {
      if (!this.busy || !this.threadReady) return;
      if (this.earlyNotifications) {
        this.earlyNotifications.push([method, params]);
        return;
      }
      if (!this.turnReady) return;
    }
    if (method === 'turn/started' && !this.activeTurnId) this.activeTurnId = params.turn?.id || params.turnId;
    if ((params.turnId && params.turnId !== this.activeTurnId) || (params.turn?.id && params.turn.id !== this.activeTurnId)) return;
    switch (method) {
      case 'model/rerouted':
      case 'turn/started': {
        this.#setModel(params.toModel || params.turn?.model || params.model || params.thread?.model);
        return;
      }
      case 'thread/compacted':
        return this.#compacted();
      case 'item/agentMessage/delta':
        if (params.itemId) this.streamedItems.add(params.itemId);
        if (params.delta) this.#say(params.delta, params.itemId);
        return;
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta':
      case 'item/reasoning/delta': {
        const delta = String(params.delta ?? params.text ?? '');
        if (delta) { this.turnThinking += delta; this.emit('thinking_delta', { delta }); }
        return;
      }
      case 'turn/plan/updated':
      case 'item/plan/updated': {
        const items = normalizePlanItems(params.plan ?? params.steps ?? params.items);
        if (items.length) this.emit('plan', { items });
        return;
      }
      case 'item/commandExecution/outputDelta': {
        const text = String(params.delta || '');
        if (text) {
          if (params.itemId) this.streamedOutputItems.add(params.itemId);
          this.emit('output', { id: params.itemId || '', tool: 'exec_command', stream: 'stdout', text });
        }
        return;
      }
      case 'item/started': {
        const item = params.item || {};
        if (item.type === 'userMessage') return this.#noteRead(item.clientId);
        if (item.type === 'agentMessage') return void (item.questions?.length ? this.#ask(item) : this.#part(item.id, item.phase));
        if (item.id) this.toolStartedAt.set(item.id, Date.now());
        const emitTool = (name, input) => { this.lastEmittedTool = true; this.emit('tool', { id: item.id, name, input, summary: summarizeToolInput(name, input) }); };
        if (item.type === 'commandExecution') emitTool('exec_command', { command: item.command, cwd: item.cwd });
        else if (item.type === 'fileChange') {
          if (Array.isArray(item.changes)) this.itemFiles.set(item.id, item.changes);
          emitTool('file_change', { paths: (item.changes || []).map((c) => c.path).filter(Boolean) });
        } else if (item.type === 'mcpToolCall') emitTool(item.server ? `mcp__${item.server}__${item.tool}` : String(item.tool || 'mcp'), item.arguments || {});
        else if (item.type === 'webSearch') emitTool('WebSearch', { query: item.query || '' });
        return;
      }
      case 'item/completed': {
        const item = params.item || {};
        if (item.type === 'userMessage') return this.#noteRead(item.clientId);
        if (item.type === 'contextCompaction') return this.#compacted(item.id || 'compaction');
        const durationMs = toolDuration(this.toolStartedAt, item.id);
        if (item.type === 'agentMessage') {
          if (item.questions?.length) return this.#ask(item);
          this.#part(item.id, item.phase);
          if (!this.streamedItems.has(item.id) && item.text) this.#say(item.text, item.id);
        } else if (item.type === 'reasoning') {
          const text = Array.isArray(item.summary) ? item.summary.map((s) => (typeof s === 'string' ? s : s?.text || '')).join('\n') : String(item.summary || item.text || this.turnThinking || '');
          if (text.trim()) this.emit('thinking', { text: text.trim() });
        } else if (item.type === 'commandExecution') {
          const hasExitCode = typeof item.exitCode === 'number' && Number.isFinite(item.exitCode);
          const ok = hasExitCode ? item.exitCode === 0 : item.status === 'completed';
          const outText = String(item.aggregatedOutput || '');
          if (outText && !this.streamedOutputItems.has(item.id)) this.emit('output', { id: item.id || '', tool: 'exec_command', stream: ok ? 'stdout' : 'stderr', text: outText });
          emitToolResult(this, { id: item.id, ok, text: outText, durationMs, extra: { exitCode: hasExitCode ? item.exitCode : null } });
        } else if (item.type === 'fileChange') {
          if (Array.isArray(item.changes)) this.itemFiles.set(item.id, item.changes);
          const paths = (item.changes || []).map((c) => c.path).filter(Boolean);
          emitToolResult(this, { id: item.id, ok: item.status === 'completed', summary: paths.join(', '), text: paths.join('\n'), durationMs, extra: paths.length ? { fileEdit: { path: paths[0], paths } } : null });
        } else if (item.type === 'mcpToolCall') {
          const resText = String(item.error?.message || '') || (typeof item.result === 'string' ? item.result : item.result ? JSON.stringify(item.result) : '');
          emitToolResult(this, { id: item.id, ok: !item.error && item.status === 'completed', text: resText, durationMs });
        } else if (item.type === 'webSearch') {
          this.emit('tool_result', { id: item.id, ok: item.status === 'completed', summary: String(item.query || '').slice(0, 300), durationMs });
        }
        return;
      }
      case 'turn/diff/updated':
        this.lastTurnDiff = this.earlierDiff + String(params.diff || '');
        if (this.lastTurnDiff) this.emit('diff', { diff: this.lastTurnDiff, source: 'codex-app-server' });
        return;
      case 'thread/tokenUsage/updated': {
        const usageModel = params.turn?.model || params.model || params.thread?.model || params.tokenUsage?.model || '';
        this.#setModel(usageModel);
        // tokenUsage.total is cumulative for the thread. It isn't the last input.
        const last = params.tokenUsage?.last;
        const input = last?.inputTokens ?? last?.input_tokens;
        if (Number.isSafeInteger(input) && input >= 0) this.lastUsage = this.lastStepUsage = last;
        const ctxWin = params.tokenUsage?.modelContextWindow ?? params.modelContextWindow;
        if (Number.isSafeInteger(ctxWin) && ctxWin > 0 && ctxWin !== this.modelContextWindow) {
          this.reportedContext = { sessionId: this.sessionId, model: this.activeModel, contextWindow: ctxWin };
          this.emit('session', { sessionId: this.sessionId, model: this.activeModel, reportedContext: this.reportedContext });
        }
        emitUsageEvent(this, { model: this.activeModel || this.config.model || '', usage: this.lastStepUsage, pricingOpts: { provider: 'codex' }, contextWindow: this.modelContextWindow, includeReasoning: true });
        return;
      }
      case 'turn/completed':
        return this.#finishTurn(params.turn || {});
      case 'warning':
      case 'configWarning':
      case 'error': {
        const text = String(params.message || params.error?.message || JSON.stringify(params)).slice(0, 1000);
        if (method === 'error' && text) this.lastError = text;
        this.emit('log', { stream: method === 'error' ? 'stderr' : 'warning', text });
        return;
      }
      default:
        return;
    }
  }

  #part(id = '', phase = '') {
    let part = this.parts.find((p) => p.id === id);
    if (!part) this.parts.push(part = { id, phase: '', text: '', asking: this.#questions.length > 0 || this.replies.size > 0 });
    if (phase) part.phase = phase;
    return part;
  }

  /** Each message of Codex is a paragraph of its own. */
  #say(delta, id) {
    const part = this.#part(id);
    if (id && !part.text && this.turnText && !this.turnText.endsWith('\n\n')) {
      this.turnText += '\n\n';
      this.emit('text', { delta: '\n\n' });
    }
    part.text += delta;
    this.emitText(delta, id || null);
  }

  /** What the room reads is the answer. What Codex said on the way, and that it waits for the owner, stays with the steps. */
  #answer() {
    const said = this.parts.filter((p) => p.text.trim());
    const answers = said.filter((p) => p.phase !== 'commentary');
    const kept = answers.filter((p) => p === answers.at(-1) || !p.asking || p.text.length > WAITING_CHARS);
    const text = (parts) => parts.map((p) => p.text.trim()).join('\n\n');
    return kept.length && kept.length < said.length ? { finalText: text(kept), aside: text(said.filter((p) => !kept.includes(p))) } : {};
  }

  #setModel(model) {
    if (!model || model === this.activeModel) return;
    this.activeModel = model;
    this.lastStepUsage = null;
  }

  #compacted(itemId = '') {
    // Older servers emit thread/compacted for the same completed item.
    if (itemId) {
      if (this.compactionItems.has(itemId)) return;
      this.compactionItems.add(itemId);
      if (this.legacyCompacted && this.compactionItems.size === 1) return;
    } else {
      if (this.legacyCompacted || this.compactionItems.size) return;
      this.legacyCompacted = true;
    }
    this.lastStepUsage = null;
    this.emit('context_compacted', { automatic: true });
  }

  #finishTurn(turn) {
    if (!this.busy || this.heldTurn) return;
    this.activeTurnId = null; // from here on a steer is refused
    if (this.steerCalls.size) return void Promise.allSettled([...this.steerCalls]).then(() => this.#finishTurn(turn));
    this.#setModel(turn?.model);
    const status = turn.status || 'completed';
    const ok = status === 'completed';
    if (ok) for (const [id, steer] of this.steers) if (steer.accepted) this.#noteRead(id);
    if (ok && (this.replies.size || this.#questions.length)) {
      this.heldTurn = turn;
      this.#tellReplies();
      if (this.heldTurn) this.emit('held');
      return;
    }
    this.busy = false;
    this.#dropQuestions();
    const details = [];
    const addDetail = (val) => { const s = String(val || '').slice(0, 240); if (s && !details.some((d) => d.includes(s))) details.push(s); };
    if (turn.error?.message) details.push(String(turn.error.message));
    if (turn.error?.codexErrorInfo) addDetail(typeof turn.error.codexErrorInfo === 'string' ? turn.error.codexErrorInfo : JSON.stringify(turn.error.codexErrorInfo));
    if (turn.error?.additionalDetails) addDetail(turn.error.additionalDetails);
    if (!details.length && this.lastError) details.push(this.lastError);
    const end = this.#buildTurnEnd(ok, ok ? null : details.join(' — ') || (status === 'interrupted' ? 'Interrupted by the human.' : `turn ${status}`));
    if (ok || turn.error?.codexErrorInfo !== 'usageLimitExceeded') return void this.emit('turn_end', end);
    // First ask which limit it was and when it opens again.
    this.emit('limits', { windows: [], reached: { id: '', label: '', resetsAt: null, at: new Date().toISOString() } });
    this.#askLimits(3000).finally(() => this.emit('turn_end', { ...end, limitReached: true }));
  }
}
