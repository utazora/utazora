// Claude Code adapter: one long-lived `claude -p` process per managed agent speaking stream-json.
import crypto from 'node:crypto';
import { estimateTurnCost, resolveContextWindow } from '../presets.mjs';
import { planOf, readClaudeEvent, readClaudeUsage } from '../plan-limits.mjs';
import { claudeProtectedDenyRules } from '../protected.mjs';
import { claudeReadOnlyDenyRules } from '../workspace.mjs';
import { StdioSession, emitToolResult, emitUsageEvent, toolDuration } from './shared.mjs';
import { summarizeToolInput } from './summaries.mjs';

const PERMISSION_MODE = { ask: 'default', 'auto-edits': 'acceptEdits', auto_safe: 'default', auto: 'auto', plan: 'plan', 'read-only': 'dontAsk', yolo: 'bypassPermissions' };

// A message written to stdin during a turn is read in that turn, after the tool calls that are running.
// If the turn ends first, Claude Code answers it in a turn of its own, which nobody has to ask for.
// https://code.claude.com/docs/en/agent-sdk/typescript#sdkusermessage (priority) and #user_message_uuids:
// every result lists the messages its turn read since SDK 0.3.265, taken here as Claude Code 2.1.265.
const STEER_SINCE = [2, 1, 265];
const STEER_START_MS = 60_000; // A UserPromptSubmit hook can drop a waiting message without a word.

function atLeast(version, wanted) {
  const have = /(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
  if (!have) return false;
  const i = wanted.findIndex((n, at) => have[at] !== n);
  return i < 0 || have[i] > wanted[i];
}

const readUuids = (ev) => (Array.isArray(ev.user_message_uuids) ? ev.user_message_uuids : [ev.user_message_uuid]).filter(Boolean);

export const claudePermissionMode = (approvalMode) => PERMISSION_MODE[approvalMode] || 'default';

export function claudeModelArg(config) {
  const model = String(config.model || '').trim();
  return !model ? null : config.context === '1m' && !/\[1m\]$/i.test(model) ? `${model}[1m]` : model;
}

// modelUsage can also include helper models. Only use an unambiguous match for the active one.
function reportedWindow(modelUsage, model) {
  if (!model || !modelUsage || typeof modelUsage !== 'object' || Array.isArray(modelUsage)) return 0;
  if (Object.hasOwn(modelUsage, model)) return modelUsage[model]?.contextWindow;
  const normalize = (name) => String(name).toLowerCase().replace(/^anthropic\//, '').replace(/\[1m\]$/, '');
  const active = normalize(model);
  const alias = /^(opus|sonnet|haiku|fable)$/.test(active);
  const matches = Object.keys(modelUsage).filter((key) =>
    normalize(key) === active || (alias && normalize(key).startsWith(`claude-${active}-`)));
  return matches.length === 1 ? modelUsage[matches[0]]?.contextWindow : 0;
}

/** Build the CLI argument list for a Claude managed agent. */
export function buildClaudeArgs(config, { resumeSessionId = null, fork = false, systemPrompt = '', mcpConfigFile = null, readOnlyDirs = [] } = {}) {
  const args = [
    '-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
    '--verbose', '--include-partial-messages', '--permission-prompt-tool', 'stdio',
    '--permission-mode', claudePermissionMode(config.approvalMode),
  ];
  const model = claudeModelArg(config);
  if (model) args.push('--model', model);
  if (config.effort) args.push('--effort', config.effort);
  if (config.speed === 'fast') args.push('--settings', JSON.stringify({ fastMode: true, fastModePerSessionOptIn: true }));
  if (config.approvalMode === 'yolo') args.push('--allow-dangerously-skip-permissions');
  if (config.autocompact) args.push('--autocompact', String(config.autocompact));
  if (systemPrompt) args.push('--append-system-prompt', systemPrompt);
  if (mcpConfigFile) args.push('--mcp-config', mcpConfigFile);
  if (!config.inheritUserMcp) args.push('--strict-mcp-config');

  const allowed = [...(config.allowedTools || []), ...(mcpConfigFile && config.hubTools ? ['mcp__agent-hub'] : [])];
  if (allowed.length) args.push('--allowedTools', allowed.join(','));
  const denied = [...(config.disallowedTools || []), ...claudeReadOnlyDenyRules(readOnlyDirs.length ? readOnlyDirs : config.readOnlyDirs || [])];
  if (config.approvalMode === 'yolo' || config.approvalMode === 'auto') denied.push(...claudeProtectedDenyRules());
  if (denied.length) args.push('--disallowedTools', [...new Set(denied)].join(','));
  for (const d of config.addDirs || []) args.push('--add-dir', d);
  if (config.maxBudgetUsd) args.push('--max-budget-usd', String(config.maxBudgetUsd));
  if (resumeSessionId) args.push('--resume', resumeSessionId, ...(fork ? ['--fork-session'] : []));
  return args;
}

export class ClaudeSession extends StdioSession {
  constructor(opts) {
    super(opts, ['model', 'approvalMode', 'planMode']);
    this.mcpConfigFile = opts.mcpConfigFile || null;
    this.readOnlyDirs = opts.readOnlyDirs || [];
    this.toolNames = new Map();
    this.startedToolIds = new Set();
    this.textSeenForMessage = new Set();
    this.currentMessageId = null;
    this.activeApprovalMode = opts.config.approvalMode || 'ask';
    this.inThinkingBlock = false;
    this.currentThinking = '';
    this.lastStepUsage = null;
    this.currentTextBlockKey = null;
    this.forkOf = opts.fork ? opts.resumeSessionId : ''; // open in a window of the owner's: this one gets a copy to go on with
    this.reportedContext = opts.resumeContext || null;
    this.contextMode = opts.config.context || 'default';
    this.limitReached = false;
    this.usageAsk = { id: '', at: -Infinity, off: !planOf(opts.config) };
    this.cliVersion = '';
    this.steers = new Map(); // uuid -> { id, read, cancelled }
    this.held = null; // what Claude Code says about a turn it started by itself, until adoptTurn()
    this.adopted = ''; // the message that opened such a turn
    this.adoptTimer = null;
    this.steerStartMs = opts.steerStartMs || STEER_START_MS;
    this.stopReason = '';
  }

  /** null: Claude Code has not said its version yet. */
  get canSteer() { return this.cliVersion ? atLeast(this.cliVersion, STEER_SINCE) : null; }

  start() {
    if (this.alive) return;
    const args = [
      ...this.command.prefixArgs,
      ...buildClaudeArgs(this.config, { resumeSessionId: this.sessionId, fork: Boolean(this.forkOf) && this.sessionId === this.forkOf, systemPrompt: this.systemPrompt, mcpConfigFile: this.mcpConfigFile, readOnlyDirs: this.readOnlyDirs }),
    ];
    this.spawnChild(args, {
      onLine: (line) => this.parseJsonLine(line, (ev) => this.#onEvent(ev)),
      onExit: (code, signal, errMsg) =>
        this.handleExit(code, signal, errMsg, {
          label: 'claude',
          onCleanup: () => { clearTimeout(this.adoptTimer); this.steers.clear(); this.held = null; this.adopted = ''; },
          buildTurnEnd: (exitErr) => ({ ok: false, resultText: '', costUsd: 0, usage: null, sessionId: this.sessionId, error: this.stopReason || exitErr.message, denials: [] }),
        }),
    });
  }

  #sendControl(request) {
    const request_id = crypto.randomUUID();
    this.writeJson({ type: 'control_request', request_id, request });
    return request_id;
  }

  /** How full the plan is, both windows at once. Costs no usage. A Claude Code that does not know the question is asked once. */
  #askUsage(now) {
    if (this.usageAsk.off || (!now && performance.now() - this.usageAsk.at < 60_000)) return;
    Object.assign(this.usageAsk, { id: this.#sendControl({ subtype: 'get_usage', skip_behaviors: true }), at: performance.now() });
  }

  #resetTurn(clearSessionMaps = false) {
    this.resetTurnState();
    this.currentTextBlockKey = null;
    this.startedToolIds.clear();
    this.inThinkingBlock = false;
    this.currentThinking = '';
    this.lastStepUsage = null;
    if (clearSessionMaps) { this.textSeenForMessage.clear(); this.toolNames.clear(); }
  }

  sendTurn(text, turnOpts = {}) {
    if (!this.alive) this.start();
    const overrides = turnOpts?.overrides && typeof turnOpts.overrides === 'object' ? turnOpts.overrides : null;
    this.contextMode = /\[1m\]$/i.test(overrides?.model || this.config.model) ? '1m' : this.config.context || 'default';
    if (overrides) {
      const nextMode = overrides.planMode === true ? 'plan' : overrides.approvalMode || null;
      if (nextMode && nextMode !== this.activeApprovalMode) {
        this.activeApprovalMode = nextMode;
        this.#sendControl({ subtype: 'set_permission_mode', mode: claudePermissionMode(nextMode) });
      }
      if (overrides.model && overrides.model !== this.activeModel) {
        const mapped = claudeModelArg({ ...this.config, model: overrides.model }) || overrides.model;
        this.activeModel = mapped;
        this.#sendControl({ subtype: 'set_model', model: mapped });
      }
    }
    this.busy = true;
    this.#resetTurn(false);
    this.#writeUser(text, turnOpts?.images);
  }

  #writeUser(text, images, extra = {}) {
    const content = (Array.isArray(images) ? images : [])
      .filter((img) => img?.base64 && img?.mime)
      .map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mime, data: img.base64 } }));
    content.push({ type: 'text', text });
    this.writeJson({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null, session_id: this.sessionId || undefined, ...extra });
  }

  /** Give the running turn one more message. True: Claude Code has it. It has read it at `steered`. */
  async steer(id, text, { images } = {}) {
    if (!this.busy || !this.alive || !this.canSteer) return false;
    const uuid = crypto.randomUUID();
    this.steers.set(uuid, { id, read: false, cancelled: false });
    this.#writeUser(text, images, { uuid, priority: 'next' });
    return true;
  }

  /** Follow the turn that Claude Code starts by itself on a message named in `carried`. */
  adoptTurn(id) {
    const uuid = [...this.steers].find(([, s]) => s.id === id)?.[0];
    if (!uuid || !this.alive || !this.held) return false;
    this.steers.delete(uuid);
    this.adopted = uuid;
    this.busy = true;
    this.#resetTurn(false);
    this.#awaitAdopted();
    queueMicrotask(() => {
      const held = this.held || [];
      this.held = null;
      for (const ev of held) this.#onEvent(ev);
    });
    return true;
  }

  #awaitAdopted() {
    clearTimeout(this.adoptTimer);
    this.adoptTimer = setTimeout(() => {
      this.stopReason = 'Claude Code did not start on this message. A hook in its settings may have stopped it.';
      this.stop();
    }, this.steerStartMs);
    this.adoptTimer.unref?.();
  }

  #noteRead(ev) {
    for (const uuid of readUuids(ev)) {
      const s = this.steers.get(uuid);
      if (s && !s.read) { s.read = true; this.emit('steered', { id: s.id }); }
    }
  }

  respondPermission(requestId, decision) {
    const req = this.pendingPermissions.get(requestId);
    if (!req) return false;
    this.pendingPermissions.delete(requestId);
    const planApproved = decision.behavior === 'allow' && req.toolName === 'ExitPlanMode';
    if (planApproved) this.activeApprovalMode = 'ask'; // so that the next turn switches plan mode on again
    const response =
      decision.behavior === 'allow'
        ? {
            behavior: 'allow',
            updatedInput: decision.updatedInput || req.input,
            ...(decision.always && Array.isArray(req.suggestions) && req.suggestions.length
              ? { updatedPermissions: req.suggestions.map((s) => ({ ...s, destination: 'session' })) }
              : {}),
            ...(planApproved ? { updatedPermissions: [{ type: 'setMode', mode: claudePermissionMode('ask'), destination: 'session' }] } : {}),
          }
        : { behavior: 'deny', message: decision.message || 'Denied by the human in Utazora.', ...(decision.interrupt ? { interrupt: true } : {}) };
    this.writeJson({ type: 'control_response', response: { subtype: 'success', request_id: requestId, response } });
    return true;
  }

  interrupt() {
    if (!this.alive) return false;
    this.denyAllPending({ behavior: 'deny', message: 'Interrupted by the human.', interrupt: true });
    // Without cancel_queued, waiting messages would still run after the stop. The answer lists them under
    // `cancelled`: https://code.claude.com/docs/en/agent-sdk/typescript#sdkcontrolinterruptresponse
    this.#sendControl({ subtype: 'interrupt', ...(this.steers.size ? { cancel_queued: true } : {}) });
    return true;
  }

  #cachedWindow(model) {
    const report = this.reportedContext;
    return report && this.sessionId && report.sessionId === this.sessionId && report.model === model && report.context === this.contextMode
      ? report.contextWindow : 0;
  }

  #observeUsage({ model: reportedModel, usage }, delta = false) {
    // Claude Code signs its own notices, such as a used-up plan, with this name.
    if (reportedModel && reportedModel !== '<synthetic>' && reportedModel !== this.activeModel) {
      this.activeModel = reportedModel;
      this.lastStepUsage = null;
    }
    if (!usage) return;
    // An output-only delta is not a fresh input count.
    const hasInput = usage.input_tokens != null || usage.cache_creation_input_tokens != null || usage.cache_read_input_tokens != null;
    if (!hasInput && !this.lastStepUsage) return;
    this.lastStepUsage = delta || !hasInput ? { ...this.lastStepUsage, ...usage } : { ...usage };
    const model = this.activeModel || this.config.model || '';
    emitUsageEvent(this, { model, usage: this.lastStepUsage, pricingOpts: { provider: 'claude', context: this.contextMode }, contextWindow: this.#cachedWindow(model), additiveCache: true });
  }

  #onEvent(ev) {
    if (this.held) { this.held.push(ev); return; }
    // Child and nested helper streams share the parent's transport. Keep
    // permission requests and tool results, but never treat their messages
    // as parent output, session metadata or billing/context samples.
    const child = ev.parent_tool_use_id || ev.event?.parent_tool_use_id || ev.message?.parent_tool_use_id;
    if (child && ['stream_event', 'assistant', 'result', 'system'].includes(ev.type)) return;
    if (this.adopted && ev.type !== 'control_response') clearTimeout(this.adoptTimer);
    if (this.steers.size) this.#noteRead(ev);
    switch (ev.type) {
      case 'system':
        if (ev.subtype === 'compact_boundary' && this.busy && (!ev.session_id || ev.session_id === this.sessionId)) {
          this.lastStepUsage = null;
          this.emit('context_compacted', { automatic: ev.compact_metadata?.trigger === 'auto' });
        } else if (ev.subtype === 'init') {
          this.sessionId = ev.session_id || this.sessionId;
          if (ev.model) this.activeModel = ev.model;
          this.cliVersion = ev.claude_code_version || this.cliVersion || 'unknown';
          this.emit('session', {
            sessionId: this.sessionId, model: ev.model || '', tools: ev.tools || [], reportedContext: this.reportedContext,
            inventory: {
              version: ev.claude_code_version || '', model: ev.model || '', cwd: ev.cwd || '', permissionMode: ev.permissionMode || '',
              tools: ev.tools || [], mcpServers: (ev.mcp_servers || []).map((m) => ({ name: m.name, status: m.status })),
              skills: ev.skills || [], plugins: (ev.plugins || []).map((p) => p.name || p), agents: ev.agents || [],
              memory: ev.memory_paths || null, at: new Date().toISOString(),
            },
          });
          if (this.busy) this.emit('steerable'); // canSteer is known from here on
        }
        return;

      case 'stream_event': {
        const e = ev.event || {};
        if (e.type === 'message_start') {
          this.currentMessageId = e.message?.id || null;
          this.currentTextBlockKey = null;
          this.#observeUsage(e.message || {});
        } else if (e.type === 'message_delta' && e.usage) {
          this.#observeUsage(e, true);
        } else if (e.type === 'content_block_start') {
          const cb = e.content_block || {};
          const blockKey = e.index !== undefined ? `${this.currentMessageId || 'msg'}:${e.index}` : null;
          if (cb.type === 'text') this.currentTextBlockKey = blockKey;
          else if (cb.type === 'tool_use') {
            this.lastEmittedTool = true;
            const id = cb.id || crypto.randomUUID().slice(0, 10);
            const name = cb.name || 'tool';
            const input = cb.input && typeof cb.input === 'object' ? cb.input : {};
            this.startedToolIds.add(id);
            this.toolStartedAt.set(id, Date.now());
            this.toolNames.set(id, name);
            this.emit('tool', { id, name, input, summary: summarizeToolInput(name, input) });
          } else if (cb.type === 'thinking') {
            this.inThinkingBlock = true;
            this.currentThinking = String(cb.thinking || '');
          }
        } else if (e.type === 'content_block_delta') {
          if (e.delta?.type === 'text_delta') {
            if (this.currentMessageId) this.textSeenForMessage.add(this.currentMessageId);
            this.emitText(e.delta.text, e.index !== undefined ? `${this.currentMessageId || 'msg'}:${e.index}` : this.currentTextBlockKey);
          } else if (e.delta?.type === 'thinking_delta') {
            const delta = String(e.delta.thinking ?? e.delta.text ?? '');
            if (delta) { this.inThinkingBlock = true; this.currentThinking += delta; this.turnThinking += delta; this.emit('thinking_delta', { delta }); }
          }
        } else if (e.type === 'content_block_stop') {
          if (e.index !== undefined && this.currentTextBlockKey === `${this.currentMessageId || 'msg'}:${e.index}`) this.currentTextBlockKey = null;
          if (this.inThinkingBlock) {
            this.inThinkingBlock = false;
            if (this.currentThinking.trim()) this.emit('thinking', { text: this.currentThinking });
            this.currentThinking = '';
          }
        }
        return;
      }

      case 'assistant': {
        const msg = ev.message || {};
        this.#observeUsage(msg);
        for (let idx = 0; idx < (msg.content || []).length; idx++) {
          const block = msg.content[idx];
          if (block.type === 'text' && !this.textSeenForMessage.has(msg.id)) this.emitText(block.text, msg.id ? `${msg.id}:${idx}` : null);
          else if (block.type === 'thinking' && block.thinking && !this.turnThinking) { this.turnThinking = String(block.thinking); this.emit('thinking', { text: this.turnThinking }); }
          else if (block.type === 'tool_use') {
            this.lastEmittedTool = true;
            if (block.id && block.name) this.toolNames.set(block.id, block.name);
            const update = Boolean(block.id && this.startedToolIds.has(block.id));
            if (block.id && !this.toolStartedAt.has(block.id)) this.toolStartedAt.set(block.id, Date.now());
            this.emit('tool', { id: block.id, name: block.name, input: block.input, summary: summarizeToolInput(block.name, block.input), update });
          }
        }
        return;
      }

      case 'user':
        for (const block of ev.message?.content || []) {
          if (block?.type !== 'tool_result') continue;
          const content = Array.isArray(block.content) ? block.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n') : String(block.content ?? '');
          const id = block.tool_use_id || '';
          if (content) this.emit('output', { id, tool: this.toolNames.get(id) || 'tool', stream: block.is_error ? 'stderr' : 'stdout', text: content });
          emitToolResult(this, { id, ok: !block.is_error, text: content, durationMs: toolDuration(this.toolStartedAt, id) });
        }
        return;

      case 'control_request': {
        const req = ev.request || {};
        if (req.subtype === 'can_use_tool') {
          const record = { requestId: ev.request_id, toolName: req.tool_name, input: req.input || {}, suggestions: req.permission_suggestions || [], reason: req.decision_reason || req.description || '', toolUseId: req.tool_use_id || null };
          this.pendingPermissions.set(ev.request_id, record);
          this.emit('permission', { ...record, summary: summarizeToolInput(req.tool_name, req.input) });
        } else {
          this.writeJson({ type: 'control_response', response: { subtype: 'error', request_id: ev.request_id, error: `Utazora does not handle '${req.subtype}'` } });
        }
        return;
      }

      case 'result': {
        if (this.adopted && !readUuids(ev).includes(this.adopted)) return this.#awaitAdopted(); // the end of another turn
        this.adopted = '';
        const carried = [...this.steers.values()].filter((s) => !s.read && !s.cancelled).map((s) => s.id);
        for (const [uuid, s] of this.steers) if (s.read || s.cancelled) this.steers.delete(uuid);
        this.held = carried.length ? [] : null;
        this.busy = false;
        this.sessionId = ev.session_id || this.sessionId;
        const model = this.activeModel || this.config.model || '';
        const pricingOpts = { provider: 'claude', context: this.contextMode };
        const cached = this.#cachedWindow(model);
        const reported = resolveContextWindow(model, pricingOpts, reportedWindow(ev.modelUsage, model));
        const window = reported.contextWindowSource === 'provider' || !cached ? reported : resolveContextWindow(model, pricingOpts, cached);
        if (model && this.sessionId && window.contextWindowSource === 'provider' && window.contextWindow !== cached) {
          this.reportedContext = { sessionId: this.sessionId, model, context: this.contextMode, contextWindow: window.contextWindow };
          this.emit('session', { sessionId: this.sessionId, model, reportedContext: this.reportedContext });
        }
        const reportedCost = Number(ev.total_cost_usd || 0);
        const lastStepUsage = this.lastStepUsage;
        this.#resetTurn(true);
        const extraErrors = Array.isArray(ev.errors) ? ev.errors.map((e) => (typeof e === 'string' ? e : e?.message || JSON.stringify(e))).filter(Boolean).join('; ') : '';
        // The status says so even where an older version still calls the turn a success.
        const refused = ev.api_error_status === 429;
        const error = ev.is_error || refused ? [typeof ev.result === 'string' ? ev.result.trim() : '', extraErrors].filter(Boolean).join(' — ') || String(ev.subtype || 'error') : null;
        this.emit('turn_end', {
          ok: !error, limitReached: Boolean(error) && (refused || this.limitReached), resultText: typeof ev.result === 'string' ? ev.result : '',
          costUsd: reportedCost > 0 ? reportedCost : estimateTurnCost(model, ev.usage, pricingOpts),
          usage: ev.usage || null, lastStepUsage,
          ...window,
          model, sessionId: this.sessionId, error, denials: ev.permission_denials || [], carried,
        });
        this.#askUsage(Boolean(error));
        return;
      }

      case 'rate_limit_event': {
        const said = readClaudeEvent(ev.rate_limit_info);
        if (!said) return;
        if (said.reached || said.allowed !== undefined) this.limitReached = Boolean(said.reached);
        this.emit('limits', said);
        return;
      }

      case 'control_response':
        if (this.usageAsk.id && ev.response?.request_id === this.usageAsk.id) {
          this.usageAsk.id = '';
          this.usageAsk.off = ev.response.subtype === 'error';
          const said = readClaudeUsage(ev.response.response);
          if (said) this.emit('limits', said);
          return;
        }
        for (const uuid of ev.response?.response?.cancelled || []) if (this.steers.has(uuid)) this.steers.get(uuid).cancelled = true;
        if (ev.response?.subtype === 'error' || ev.response?.error) {
          this.emit('log', { stream: 'warning', text: `Claude control error: ${String(ev.response.error || JSON.stringify(ev.response)).slice(0, 400)}` });
        }
        return;

      default:
        return;
    }
  }
}
