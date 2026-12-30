// Generic Agent Client Protocol (ACP v1) stdio adapter for Oh My Pi (`omp acp`),
// Antigravity (`agy acp`), and custom ACP stdio agents (Gemini CLI, OpenCode, Goose, ...).
import path from 'node:path';
import { estimateTurnCost, resolveContextWindow } from '../presets.mjs';
import { openCodeAsks } from '../opencode-rules.mjs';
import { StdioSession, emitToolResult, emitUsageEvent, extractTextContent, normalizePlanItems, toolDuration, wrapSystemPrompt } from './shared.mjs';
import { summarizeToolInput } from './summaries.mjs';

export function buildAcpArgs(provider, config = {}) {
  return provider === 'omp' || provider === 'antigravity' ? ['acp', ...(config.addDirs || []).flatMap((d) => ['--add-dir', d])] : [];
}

/** Choose the best matching ACP PermissionOption for an Utazora allow/deny decision. */
export function pickAcpPermissionOption(options = [], decision = {}) {
  const list = Array.isArray(options) ? options : [];
  const byKind = (kind) => list.find((o) => o?.kind === kind) || null;
  if (decision.behavior === 'allow') {
    const [first, second] = decision.always ? ['allow_always', 'allow_once'] : ['allow_once', 'allow_always'];
    return byKind(first) || byKind(second) || list.find((o) => /allow/i.test(String(o?.kind || o?.optionId || ''))) || null;
  }
  return byKind('reject_once') || byKind('reject_always') || list.find((o) => /reject|deny/i.test(String(o?.kind || o?.optionId || ''))) || null;
}

const bare = (title, ...names) => !title || names.includes(title.toLowerCase());
const linesOf = (text) => (text ? String(text).replace(/\r?\n$/, '').split(/\r?\n/) : []);

/**
 * What a call does, for the room's rules. The AI writes `rawInput` and can add to it, so what the program says about the
 * call comes first: a file change stays one, whatever else is in there. `goose` calls every step "other" and puts its own
 * tool first in the title: "write · /shop/a.txt".
 */
function normalizeAcpToolCall(toolCall = {}, { cwd = '', goose = false } = {}) {
  const kind = String(toolCall.kind || '').toLowerCase();
  const title = String(toolCall.title || '').trim();
  const rawInput = toolCall.rawInput && typeof toolCall.rawInput === 'object' ? toolCall.rawInput : {};
  const [, tool = '', about = title] = /^([\w-]+) · (.+)$/s.exec(title) || [];
  if (kind === 'edit' || kind === 'write' || kind === 'delete' || (goose && (tool === 'write' || tool === 'edit'))) {
    const { command: _a, cmd: _b, code: _c, cwd: _d, ...change } = rawInput;
    const paths = Array.isArray(toolCall.locations) ? toolCall.locations.map((l) => l.path).filter(Boolean) : [];
    if (goose && !paths.length && typeof rawInput.path === 'string') paths.push(rawInput.path);
    const input = { ...change, ...(paths.length ? { paths } : {}) };
    return { toolName: 'file_change', input, summary: summarizeToolInput('file_change', input) || title };
  }
  const cmd = rawInput.command ?? rawInput.cmd ?? '';
  if (rawInput.code && !cmd) return { toolName: 'script', input: rawInput, summary: summarizeToolInput('script', { code: rawInput.code }) }; // OpenCode's `execute`: a script of tool calls, each with its own question
  if (kind === 'execute' || kind === 'shell' || kind === 'bash' || cmd) {
    const { cwd: at, ...rest } = rawInput, folder = rawInput.workdir ?? at;
    const elsewhere = typeof folder === 'string' && folder && path.resolve(cwd, folder) !== path.resolve(cwd);
    const input = { ...rest, command: elsewhere ? `cd "${folder}" && ${cmd || title}` : cmd || title };
    return { toolName: 'shell', input, summary: bare(title, 'shell', kind) ? cmd && summarizeToolInput('shell', input) : summarizeToolInput('shell', input) || title };
  }
  const named = String(toolCall.name || '').trim(); // OpenCode's question has it; its title is the address or the path
  const name = { webfetch: 'WebFetch', websearch: 'WebSearch' }[named] || named || tool || title || kind || 'tool';
  return { toolName: name, input: rawInput, summary: summarizeToolInput(name, rawInput) || (about === name ? '' : about) };
}

function formatAcpDiffBlock(block) {
  const filePath = String(block.path || 'file');
  const oldLines = linesOf(block.oldText);
  const newLines = linesOf(block.newText);
  const range = (lines) => `${lines.length ? 1 : 0},${lines.length}`;
  const out = [`--- a/${filePath}`, `+++ b/${filePath}`, `@@ -${range(oldLines)} +${range(newLines)} @@`];
  for (const l of oldLines) out.push(`-${l}`);
  for (const l of newLines) out.push(`+${l}`);
  return out.join('\n');
}

export class AcpSession extends StdioSession {
  constructor(opts) {
    super(opts, ['model', 'effort', 'approvalMode', 'planMode']);
    this.provider = opts.provider || 'acp';
    this.hubMcp = opts.hubMcp || null;
    this.extraMcpServers = Array.isArray(opts.extraMcpServers) ? opts.extraMcpServers : [];
    this.goose = opts.config.preset === 'goose' || /(?:^|[\\/])goose(?:\.(?:exe|cmd))?$/i.test(opts.command?.file || '');
    this.initialized = false;
    this.sessionReady = false;
    this.sentInstructions = Boolean(opts.resumeSessionId);
    this.initResult = null;
    this.toolTitles = new Map();
    this.availableModes = [];
    this.configOptions = [];
    this.currentModeId = '';
    this.activeEffort = opts.config.effort || '';
    this.activeApprovalMode = opts.config.approvalMode || 'ask';
    this.lastUsage = null;
    this.windowSample = null;
    this.promptActive = false;
    this.turnDiffs = [];
  }

  #pricingOpts() { return { provider: this.provider, preset: this.config.preset }; }
  #request(method, params, timeoutMs = 30000) { return this.rpcRequest(method, params, { timeoutMs, jsonrpc: true, label: `ACP (${this.provider})` }); }

  #buildTurnEnd(ok, error, { includeCtx = true, usage = this.lastUsage } = {}) {
    const model = this.activeModel || this.config.model || '';
    const opts = this.#pricingOpts();
    return {
      ok, resultText: this.turnText, costUsd: estimateTurnCost(model, usage, opts), usage,
      lastStepUsage: this.lastUsage,
      ...(includeCtx ? {
        contextUsed: this.windowSample?.used, contextKind: this.windowSample ? 'window' : 'input',
        ...resolveContextWindow(model, opts, this.windowSample?.size || this.lastUsage?.contextWindow || usage?.contextWindow),
      } : {}),
      model, sessionId: this.sessionId, diff: this.turnDiffs.join('\n'), error, denials: [],
    };
  }

  start() {
    if (this.alive) return;
    if (this.config.preset === 'opencode' || /(?:^|[\\/])opencode(?:\.(?:exe|cmd))?$/i.test(this.command.file)) this.env = openCodeAsks(this.env, this.cwd);
    this.initialized = false;
    this.sessionReady = false;
    this.spawnChild([...this.command.prefixArgs, ...buildAcpArgs(this.provider, this.config)], {
      onLine: (line) => this.parseJsonLine(line, (msg) => this.#onMessage(msg)),
      onExit: (code, signal, errMsg) =>
        this.handleExit(code, signal, errMsg, {
          label: `${this.provider} ACP`,
          onCleanup: () => { this.initialized = false; this.sessionReady = false; },
          buildTurnEnd: (exitErr) => this.#buildTurnEnd(false, exitErr.message),
        }),
    });
  }

  async #setModeIfMatched(approvalMode) {
    if (!approvalMode || !this.availableModes.length) return;
    const asks = /ask|default|code|normal|^approve$|^build$/i; // `approve` is what Goose calls it, `build` OpenCode
    const re = approvalMode === 'plan' || approvalMode === 'read-only' ? /plan|read[-_]?only/i : approvalMode === 'auto-edits' ? /accept[-_]?edits|auto[-_]?edits|edit/i : asks;
    const ids = this.availableModes.map((m) => String(m.id || ''));
    // Without a mode of that kind it has to ask, and Utazora answers by the setting. Goose would otherwise run everything.
    const wanted = ids.find((id) => re.test(id)) || ids.find((id) => asks.test(id)) || null;
    if (wanted && wanted !== this.currentModeId) {
      try { await this.#request('session/set_mode', { sessionId: this.sessionId, modeId: wanted }, 15_000); } catch (err) {
        this.sessionReady = false; // The next message tries again.
        throw new Error(`It could not be told how much it may do without asking, so it did not start. Send your message again. (${err.message})`);
      }
      this.currentModeId = wanted;
    }
  }

  // No steer(): in ACP v1 a client may send the next prompt once the turn has completed. In v2 it may send one
  // during a turn, but whether the agent reads it then "is up to the Agent", and nothing tells which.
  // https://agentclientprotocol.com/protocol/v1/prompt-turn and /protocol/v2/prompt-lifecycle
  async sendTurn(rawText, turnOpts = {}) {
    if (!this.alive) this.start();
    this.busy = true;
    this.resetTurnState();
    this.lastUsage = null;
    this.windowSample = null;
    this.promptActive = false;
    this.turnDiffs = [];
    this.toolTitles.clear();

    try {
      await this.#ensureSession();
      const overrides = turnOpts?.overrides && typeof turnOpts.overrides === 'object' ? turnOpts.overrides : null;
      this.activeApprovalMode = overrides?.planMode === true ? 'plan' : overrides?.approvalMode || this.config.approvalMode || 'ask';
      if (overrides) {
        await this.#setModeIfMatched(overrides.planMode === true ? 'plan' : overrides.approvalMode || null);
        if (overrides.model && overrides.model !== this.activeModel) await this.#applyModel(overrides.model);
        if (overrides.effort && overrides.effort !== this.activeEffort) await this.#applyEffort(overrides.effort);
      }
      const prompt = [
        { type: 'text', text: this.sentInstructions ? rawText : wrapSystemPrompt(this.systemPrompt, rawText) },
        ...(Array.isArray(turnOpts?.images) ? turnOpts.images : []).filter((i) => i?.base64 && i?.mime).map((i) => ({ type: 'image', mimeType: i.mime, data: i.base64 })),
      ];
      this.promptActive = true;
      const res = await this.#request('session/prompt', { sessionId: this.sessionId, prompt }, 0);
      if (!this.busy) return;
      this.busy = false;
      if (this.turnThinking.trim()) this.emit('thinking', { text: this.turnThinking.trim() });
      const stopReason = String(res?.stopReason || 'end_turn');
      const ok = !['cancelled', 'error', 'refusal'].includes(stopReason);
      if (ok) this.sentInstructions = true;
      const err = ok ? null : stopReason === 'cancelled' ? 'Interrupted by the human.' : `ACP stopReason: ${stopReason}`;
      this.emit('turn_end', this.#buildTurnEnd(ok, err, { usage: res?.usage || this.lastUsage || null }));
    } catch (err) {
      if (!this.busy) return;
      this.busy = false;
      this.emit('turn_end', this.#buildTurnEnd(false, err.message || 'ACP turn failed', { includeCtx: false }));
    }
  }

  async #ensureSession() {
    if (this.initialized && this.sessionReady && this.sessionId) return;
    await this.runOnce(async () => {
      if (!this.initialized) {
        this.initResult = await this.#request('initialize', { protocolVersion: 1, clientCapabilities: {}, clientInfo: { name: 'agent-hub', version: '2.1.0' } });
        this.initialized = true;
      }
      if (!this.sessionReady) {
        const mcpServers = [
          ...(this.hubMcp ? [{ name: 'agent-hub', command: this.hubMcp.command, args: this.hubMcp.args, env: [] }] : []),
          ...this.extraMcpServers.filter((e) => e?.name && e.name !== 'agent-hub'),
        ];
        const caps = this.initResult?.agentCapabilities || {};
        const sessCaps = caps.sessionCapabilities || caps.session_capabilities || {};
        let res = null;
        if (this.sessionId && (sessCaps.resume || caps.loadSession || caps.load_session)) {
          try {
            res = await this.#request(sessCaps.resume ? 'session/resume' : 'session/load', { sessionId: this.sessionId, cwd: this.cwd, mcpServers });
            if (!res?.sessionId) res = { ...(res || {}), sessionId: this.sessionId };
          } catch { this.sessionId = null; this.sentInstructions = false; }
        }
        if (!res) { this.sentInstructions = false; res = await this.#request('session/new', { cwd: this.cwd, mcpServers }); }
        this.sessionId = res?.sessionId || this.sessionId;
        this.sessionReady = true;
        this.availableModes = res?.modes?.availableModes || [];
        this.currentModeId = res?.modes?.currentModeId || '';
        await this.#setModeIfMatched(this.config.approvalMode);

        this.configOptions = Array.isArray(res?.configOptions) ? res.configOptions : [];
        const modelOpt = this.configOptions.find((o) => o?.category === 'model' || o?.id === 'model');
        const rawModels = Array.isArray(res?.models?.availableModels) ? res.models.availableModels : Array.isArray(modelOpt?.options) ? modelOpt.options : [];
        const availableModels = rawModels
          .map((m) => (typeof m === 'string' ? { id: m, label: m } : (() => { const id = String(m?.modelId || m?.id || m?.value || '').trim(); return id ? { id, label: String(m?.name || m?.label || id).trim() } : null; })()))
          .filter(Boolean);
        const current = res?.models?.currentModelId || modelOpt?.currentValue;
        if (current && !this.config.model) this.activeModel = String(current);
        if (this.config.model) await this.#applyModel(this.config.model);
        if (this.config.effort) await this.#applyEffort(this.config.effort);

        const info = this.initResult?.agentInfo || {};
        const model = this.activeModel || this.config.model || '';
        this.emit('session', {
          sessionId: this.sessionId, model,
          inventory: {
            version: info.version || '', agent: info.name || this.provider, model, cwd: this.cwd,
            permissionMode: this.config.approvalMode, transport: 'acp',
            ...(availableModels.length ? { availableModels } : {}),
            ...(mcpServers.length ? { mcpServers: mcpServers.map((s) => ({ name: s.name, status: 'configured' })) } : {}),
            at: new Date().toISOString(),
          },
        });
      }
    });
  }

  async #setConfigOption(opt, value, kind) {
    try {
      await this.#request('session/set_config_option', { sessionId: this.sessionId, configId: opt.id, value }, 5000);
      return true;
    } catch (err) {
      this.emit('log', { stream: 'warning', text: `ACP set_config_option(${kind}=${value}) failed: ${err.message}` });
      return false;
    }
  }

  async #applyModel(modelId) {
    const clean = String(modelId || '').trim();
    if (!clean) return false;
    const modelOpt = this.configOptions.find((o) => o?.category === 'model' || o?.id === 'model');
    if (modelOpt && (await this.#setConfigOption(modelOpt, clean, 'model'))) {
      this.activeModel = clean;
      return true;
    }
    try {
      await this.#request('session/set_model', { sessionId: this.sessionId, modelId: clean }, 5000);
      this.activeModel = clean;
      return true;
    } catch (err) {
      this.emit('log', { stream: 'warning', text: `ACP set_model(${clean}) failed: ${err.message}` });
      return false;
    }
  }

  async #applyEffort(effort) {
    const clean = String(effort || '').trim();
    const opt = clean && this.configOptions.find((o) => o?.category === 'reasoning_effort' || o?.id === 'effort' || o?.id === 'reasoning_effort');
    if (!opt || !(await this.#setConfigOption(opt, clean, 'effort'))) return false;
    this.activeEffort = clean;
    return true;
  }

  respondPermission(requestId, decision) {
    const key = String(requestId);
    const rec = this.pendingPermissions.get(key);
    if (!rec) return false;
    this.pendingPermissions.delete(key);
    const chosen = decision.interrupt ? null : pickAcpPermissionOption(rec.options, decision);
    this.writeJson({ jsonrpc: '2.0', id: rec.id, result: { outcome: chosen ? { outcome: 'selected', optionId: chosen.optionId } : { outcome: 'cancelled' } } });
    return true;
  }

  interrupt() {
    if (!this.alive) return false;
    this.denyAllPending({ behavior: 'deny', interrupt: true });
    if (this.sessionId) this.writeJson({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: this.sessionId } });
    return true;
  }

  #onMessage(msg) {
    if (this.resolveRpcResponse(msg)) return;
    if (msg.id !== undefined && msg.method) return this.#onAgentRequest(msg);
    // session/load can replay old messages and usage before the next prompt.
    if (msg.method === 'session/update' && this.busy && this.promptActive && (!msg.params?.sessionId || msg.params.sessionId === this.sessionId)) {
      this.#onSessionUpdate(msg.params?.update || {});
    }
  }

  #normalize(toolCall) { return normalizeAcpToolCall(toolCall, { cwd: this.cwd, goose: this.goose }); }

  #onAgentRequest(msg) {
    const params = msg.params || {};
    if (msg.method !== 'session/request_permission') {
      return this.writeJson({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: `Utazora does not handle ACP client method '${msg.method}'` } });
    }
    const options = Array.isArray(params.options) ? params.options : [];
    // Goose asks for Utazora's own tools as well, by this title. They have their own limits in the room.
    const once = this.goose && /^agent-hub: hub [a-z ]+(?: · |$)/.test(params.toolCall?.title || '') && options.find((o) => o?.kind === 'allow_once');
    if (once) return this.writeJson({ jsonrpc: '2.0', id: msg.id, result: { outcome: { outcome: 'selected', optionId: once.optionId } } });
    if (this.activeApprovalMode === 'read-only') {
      const reject = pickAcpPermissionOption(options, { behavior: 'deny' });
      return this.writeJson({ jsonrpc: '2.0', id: msg.id, result: { outcome: reject ? { outcome: 'selected', optionId: reject.optionId } : { outcome: 'cancelled' } } });
    }
    const key = String(msg.id);
    const norm = this.#normalize(params.toolCall || {});
    const allowAlways = options.find((o) => o?.kind === 'allow_always');
    this.pendingPermissions.set(key, { id: msg.id, options, toolCall: params.toolCall || {} });
    this.emit('permission', {
      requestId: key, toolName: norm.toolName, input: norm.input, summary: norm.summary || String(params.toolCall?.title || ''),
      reason: params.toolCall?.title || '', suggestions: allowAlways ? [{ optionId: allowAlways.optionId }] : [], toolUseId: params.toolCall?.toolCallId || null,
    });
  }

  #onSessionUpdate(update) {
    const kind = update.sessionUpdate || update.type || '';
    if (kind === 'agent_message_chunk') {
      const text = extractTextContent(update.content, { nested: true });
      if (text) this.emitText(text, null, { strictBoundary: false });
      return;
    }
    if (kind === 'agent_thought_chunk' || kind === 'thought_chunk' || kind === 'thinking') {
      const text = extractTextContent(update.content ?? update.text, { nested: true });
      if (text) { this.turnThinking += text; this.emit('thinking_delta', { delta: text }); }
      return;
    }
    if (kind === 'plan') return this.emit('plan', { items: normalizePlanItems(update.entries ?? update.plan ?? update.items) });
    if (kind === 'usage_update') {
      const { used, size } = update;
      if (!Number.isSafeInteger(used) || used < 0 || !Number.isSafeInteger(size) || size <= 0) return;
      this.windowSample = { used, size };
      emitUsageEvent(this, {
        model: this.activeModel || this.config.model || '', usage: this.lastUsage || {}, pricingOpts: this.#pricingOpts(),
        contextKind: 'window', contextUsed: used, contextWindow: size,
      });
      return;
    }
    if (kind === 'usage' || update.usage) {
      const u = update.usage || update;
      const input = u.inputTokens ?? u.input_tokens ?? u.prompt_tokens;
      if (Number.isSafeInteger(input) && input >= 0) {
        this.lastUsage = u;
        if (!this.windowSample) emitUsageEvent(this, {
          model: this.activeModel || this.config.model || '', usage: u, pricingOpts: this.#pricingOpts(), contextWindow: u.contextWindow,
        });
      }
      if (kind === 'usage') return;
    }
    if (kind === 'tool_call') {
      this.lastEmittedTool = true;
      const norm = this.#normalize(update);
      const id = update.toolCallId || update.id || '';
      if (id) { this.toolTitles.set(id, norm.toolName); this.toolStartedAt.set(id, Date.now()); }
      return this.emit('tool', { id, name: norm.toolName, input: norm.input, summary: norm.summary });
    }
    if (kind === 'tool_call_update') {
      // Some name the tool first and say later what it does.
      if (update.toolCallId && this.toolTitles.has(update.toolCallId) && (update.rawInput || update.title)) {
        const norm = this.#normalize(update);
        if (norm.summary) this.emit('tool', { id: update.toolCallId, name: this.toolTitles.get(update.toolCallId), input: norm.input, summary: norm.summary, update: true });
      }
      const textBlocks = [];
      let fileEdit = null;
      for (const block of Array.isArray(update.content) ? update.content : []) {
        if (block?.type === 'diff') {
          this.turnDiffs.push(formatAcpDiffBlock(block));
          this.emit('diff', { diff: this.turnDiffs.join('\n'), source: 'acp' });
          fileEdit = { path: String(block.path || ''), additions: linesOf(block.newText).length, deletions: linesOf(block.oldText).length };
        } else if (block) textBlocks.push(block);
      }
      const outText = extractTextContent(textBlocks, { nested: true });
      const id = update.toolCallId || update.id || '';
      if (outText) this.emit('output', { id, tool: this.toolTitles.get(id) || update.title || 'tool', stream: update.status === 'failed' ? 'stderr' : 'stdout', text: outText });
      if (update.status === 'completed' || update.status === 'failed') {
        emitToolResult(this, { id, ok: update.status === 'completed', text: outText, durationMs: toolDuration(this.toolStartedAt, id), extra: fileEdit ? { fileEdit } : null });
      }
    }
  }
}
