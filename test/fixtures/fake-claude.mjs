#!/usr/bin/env node
// Fake `claude -p --input-format stream-json --output-format stream-json` for deterministic tests.
// Mirrors the event shapes of Claude Code 2.1.331 (system/init, stream_event deltas, assistant/user
// messages, control_request can_use_tool, result). Triggers in the user text:
//   NEED_APPROVAL: <cmd>   -> asks permission for Bash(<cmd>), then reports allow/deny
//   SLOW                   -> streams slowly so the test can interrupt
//   MENTION: <agent>       -> replies "Handing over to @<agent>"
//   anything else          -> "Echo (<model>/<mode>): <last line>"
// FAKE_LOST_SESSION=<id> makes `--resume <id>` fail the way it does when that conversation is gone.
// With FAKE_CLAUDE_VERSION set it also takes messages during a turn, as Claude Code does since 2.1.265: it reads them
// after a tool call, names them in user_message_uuids, and answers what is left in a turn of its own.
//   STEPS: <n>             -> n tool calls of 150 ms, then "Done. Heard: <what came in between>"
//   HOOK_DROP              -> in a message during a turn: dropped without a word, as a UserPromptSubmit hook can do
//   CRASH_NOW              -> in a message during a turn: the process ends before anyone reads it
// While the file FAKE_HOLD_FILE exists, a STEPS or SLOW turn and a council's review go on, so that a test never races its end.
// While the file FAKE_SIGNED_OUT_FILE names `claude`, `auth status` and every turn say it is signed out.
// FAKE_LIMITS_FILE is JSON, read again on every turn: { claude: { <account folder or 'default'>: { events: [rate_limit_info…],
//   refuse: rate_limit_info (the turn ends at the limit), partial: text written before that, usage: the get_usage answer } } }
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const argv = process.argv.slice(2);
if (process.env.FAKE_CLAUDE_ARGS_FILE) {
  fs.appendFileSync(process.env.FAKE_CLAUDE_ARGS_FILE, `${JSON.stringify({ argv, cwd: process.cwd(), hasHostVar: Boolean(process.env.CLAUDECODE) })}\n`);
}
const signedOut = () => {
  try { return fs.readFileSync(process.env.FAKE_SIGNED_OUT_FILE, 'utf8').includes('claude'); } catch { return false; }
};
if (argv[0] === 'auth' && argv[1] === 'status') {
  process.stdout.write(`${JSON.stringify({ loggedIn: !signedOut(), authMethod: signedOut() ? 'none' : 'claude.ai', apiProvider: 'firstParty' }, null, 2)}\n`);
  process.exit(signedOut() ? 1 : 0);
}
const account = process.env.CLAUDE_CONFIG_DIR ? path.basename(process.env.CLAUDE_CONFIG_DIR) : 'default';
const limits = () => {
  try { return JSON.parse(fs.readFileSync(process.env.FAKE_LIMITS_FILE, 'utf8')).claude?.[account] || {}; } catch { return {}; }
};
const held = () => fs.existsSync(process.env.FAKE_HOLD_FILE || '');
const flag = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : null;
};
const model = flag('--model') || 'default';
const mode = flag('--permission-mode') || 'default';
const sessionId = (!argv.includes('--fork-session') && flag('--resume')) || crypto.randomUUID();
if (flag('--resume') && process.env.FAKE_LOST_SESSION === flag('--resume')) {
  process.stderr.write(`No conversation found with session ID: ${sessionId}\n`);
  process.exit(1);
}
let initSent = false;
let pending = null; // { requestId, resolve }
let interrupted = false;
let n = 0;
const version = process.env.FAKE_CLAUDE_VERSION || '';
let running = false;
const waiting = []; // { text, uuid } that came during a turn
let answered = []; // uuids that this turn answers
let echo = false; // the next reply frame names them

const out = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function init() {
  if (initSent) return;
  initSent = true;
  out({ type: 'system', subtype: 'init', cwd: process.cwd(), session_id: sessionId, model, permissionMode: mode, tools: ['Bash', 'Read'], ...(version ? { claude_code_version: version, capabilities: ['interrupt_receipt_v1', 'interrupt_cancel_queued_v1'] } : {}) });
}

const named = () => (answered.length ? { user_message_uuid: answered.at(-1), user_message_uuids: answered } : {});

/** Between two tool calls: read what came in. */
function pickUp() {
  const got = waiting.splice(0).filter((m) => !/HOOK_DROP/.test(m.text));
  answered.push(...got.map((m) => m.uuid).filter(Boolean));
  if (got.length) echo = true;
  return got.map((m) => m.text.split(/\r?\n/).filter(Boolean).at(-1).replace(/@/g, ''));
}

async function streamText(text, delayMs = 0) {
  n += 1;
  const id = `msg_fake_${n}`;
  out({ type: 'stream_event', event: { type: 'message_start', message: { id, role: 'assistant', content: [] } }, session_id: sessionId, ...(echo ? named() : {}) });
  echo = false;
  out({ type: 'stream_event', event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, session_id: sessionId });
  for (const w of text.split(/(?<= )/)) {
    if (interrupted) return false;
    out({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: w } }, session_id: sessionId });
    if (delayMs) await sleep(delayMs);
  }
  while (delayMs && held()) {
    if (interrupted) return false;
    await sleep(15);
  }
  out({ type: 'stream_event', event: { type: 'content_block_stop', index: 0 }, session_id: sessionId });
  out({ type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'text', text }] }, session_id: sessionId });
  return true;
}

// Like the real one: a running total, which a resumed conversation starts with what it cost before.
let spent = flag('--resume') ? 0.5 : 0;
function result(text, isError = false) {
  out({ type: 'result', subtype: isError ? 'error_during_execution' : 'success', is_error: isError, result: text, session_id: sessionId, total_cost_usd: (spent += 0.0012), usage: { input_tokens: 12, output_tokens: 7 }, permission_denials: [], ...named() });
}

async function handleTurn(fullText) {
  if (process.env.FAKE_CLAUDE_PROMPTS_FILE && !version) fs.appendFileSync(process.env.FAKE_CLAUDE_PROMPTS_FILE, `${JSON.stringify({ text: fullText, account })}\n`);
  // Act only on the new message (and its thread root), not on directives quoted in room context.
  const idx = fullText.search(/This is a reply in the thread started by:|New message for you:/);
  const text = idx >= 0 ? fullText.slice(idx) : fullText;
  init();
  interrupted = false;
  if (signedOut()) return result('Not logged in · Please run /login', true);
  const { events = [], refuse, partial, slow } = limits();
  const say = (info) => out({ type: 'rate_limit_event', rate_limit_info: info, uuid: crypto.randomUUID(), session_id: sessionId });
  events.forEach(say);
  if (slow && !(await streamText('one two three four five six seven eight', 200))) return result('Request interrupted by user', true);
  if (refuse) {
    if (partial) await streamText(partial);
    say(refuse);
    const text = "You've hit your session limit · resets 3:45pm";
    out({ type: 'assistant', message: { id: `msg_limit_${(n += 1)}`, model: '<synthetic>', role: 'assistant', content: [{ type: 'text', text }] }, session_id: sessionId });
    out({ type: 'result', subtype: 'success', is_error: true, api_error_status: 429, result: text, session_id: sessionId, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, permission_denials: [] });
    return;
  }
  const steps = Number(/STEPS:\s*(\d+)/.exec(text)?.[1] || 0);
  if (steps) {
    const heard = [];
    for (let i = 0; i < steps || held(); i++) {
      n += 1;
      const toolId = `toolu_step_${n}`;
      out({ type: 'assistant', message: { id: `msg_fake_${n}`, role: 'assistant', content: [{ type: 'tool_use', id: toolId, name: 'Bash', input: { command: `step ${i + 1}` } }] }, session_id: sessionId });
      for (let ms = 0; ms < 150 && !interrupted; ms += 15) await sleep(15);
      if (interrupted) return result('Request interrupted by user', true);
      out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: 'ok', is_error: false }] }, session_id: sessionId });
      heard.push(...pickUp());
      if (echo) await streamText('Noted. ');
    }
    await streamText(`Done. Heard: ${heard.join(' | ') || 'nothing'}`);
    return result('ok');
  }
  if (text.includes('CONSULT_LEAD')) {
    if (text.includes('could not reach a final answer')) {
      await streamText('Resumed without advice.');
    } else if (text.includes('Joint recommendation')) {
      await streamText('Continuing with the recommendation.');
    } else if (fullText.includes('reply with ONLY "/council "')) {
      await streamText('/council COUNCIL_TEST');
    } else await streamText('No council configured.');
    return result('ok');
  }
  if (text.includes('WHAT_DID_YOU_SAY')) {
    await streamText(fullText.includes('Joint recommendation') ? 'I gave the final answer.' : 'I do not know.');
    return result('ok');
  }
  if (text.includes('COUNCIL_TEST')) {
    if (text.startsWith('Evaluate each response')) {
      if (/chair|member-|Room secret|New message for you:/.test(text) || !['A', 'B', 'C'].every((x) => text.includes(`Response ${x}:\nIndependent opinion`))) return result('unexpected review context', true);
      if (!(await streamText('B offers the strongest evidence.\nFINAL RANKING:\n1. Response B\n2. Response C\n3. Response A', held() ? 5 : 0))) return result('Request interrupted by user', true);
    } else if (text.startsWith('As chair')) {
      if (!text.includes('Response B · @') || !text.includes('3/3 valid ballots') || text.split('strongest evidence').length !== 4) return result('incomplete synthesis context', true);
      await streamText('Joint recommendation');
    } else await streamText('Independent opinion');
    return result('ok');
  }
  const lastLine = text.split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
  const editFile = /EDIT_FILE:\s*(\S+)/i.exec(text);
  if (editFile) {
    n += 1;
    const toolId = `toolu_edit_${n}`;
    const filePath = editFile[1].trim();
    const input = { file_path: filePath, old_string: 'a', new_string: 'b' };
    out({ type: 'assistant', message: { id: `msg_fake_${n}`, role: 'assistant', content: [{ type: 'tool_use', id: toolId, name: 'Edit', input }] }, session_id: sessionId });
    const requestId = crypto.randomUUID();
    const decision = await new Promise((resolve) => {
      pending = { requestId, resolve };
      out({
        type: 'control_request',
        request_id: requestId,
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Edit',
          display_name: 'Edit',
          input,
          permission_suggestions: [],
          decision_reason: 'Approve file edit',
          tool_use_id: toolId,
        },
      });
    });
    if (decision.behavior === 'allow') {
      out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: `edited ${filePath}`, is_error: false }] }, session_id: sessionId });
      await streamText(`Edited ${filePath}.`);
      return result('ok');
    }
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: decision.message || 'denied', is_error: true }] }, session_id: sessionId });
    await streamText(`Edit denied: ${decision.message || 'no reason'}`);
    return result('ok');
  }
  const approval = /NEED_APPROVAL:\s*(.+)$/m.exec(text);
  if (approval) {
    n += 1;
    const toolId = `toolu_fake_${n}`;
    const input = { command: approval[1].trim(), description: 'fake command' };
    out({ type: 'assistant', message: { id: `msg_fake_${n}`, role: 'assistant', content: [{ type: 'tool_use', id: toolId, name: 'Bash', input }] }, session_id: sessionId });
    const requestId = crypto.randomUUID();
    const decision = await new Promise((resolve) => {
      pending = { requestId, resolve };
      out({
        type: 'control_request',
        request_id: requestId,
        request: {
          subtype: 'can_use_tool',
          tool_name: 'Bash',
          display_name: 'Bash',
          input,
          permission_suggestions: [{ type: 'addRules', rules: [{ toolName: 'Bash', ruleContent: input.command }], behavior: 'allow', destination: 'localSettings' }],
          decision_reason: 'This command requires approval',
          tool_use_id: toolId,
        },
      });
    });
    if (decision.behavior === 'allow') {
      out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: `ran: ${input.command}`, is_error: false }] }, session_id: sessionId });
      const always = Array.isArray(decision.updatedPermissions) ? ' (always)' : '';
      const heard = pickUp();
      await streamText(`Approved${always} and ran \`${input.command}\`.${heard.length ? ` Heard: ${heard.join(' | ')}` : ''}`);
      return result('ok');
    }
    out({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolId, content: decision.message || 'denied', is_error: true }] }, session_id: sessionId });
    if (decision.interrupt) return result('interrupted', true);
    await streamText(`Permission denied: ${decision.message || 'no reason'}`);
    return result('ok');
  }
  if (/SLOW/.test(text)) {
    const handOff = /MENTION:\s*@?([a-z][a-z0-9_-]*)/.exec(text)?.[1];
    const finished = await streamText('one two three four five six seven eight nine ten eleven twelve' + (handOff ? ` over to @${handOff}` : ''), 150);
    return finished ? result('ok') : result('Request interrupted by user', true);
  }
  const pingpong = /PINGPONG:\s*([a-z0-9_\- ]+)/.exec(text);
  if (pingpong) {
    const me = /You are @([a-z0-9_-]+)/.exec(flag('--append-system-prompt') || '')?.[1];
    const other = pingpong[1].trim().split(/\s+/).find((id) => id !== me);
    await streamText(`Your turn @${other}.`);
    return result('ok');
  }
  const mention = /MENTION:\s*@?([a-z][a-z0-9_-]*)/.exec(text);
  if (mention) {
    await streamText(`Handing over to @${mention[1]} for review.`);
    return result('ok');
  }
  // Drop "@" so an echo never re-mentions anyone (that would start agent-to-agent hops in tests).
  await streamText(`Echo (${model}/${mode}): ${lastLine.replace(/@/g, '').slice(0, 120)}`);
  return result('ok');
}

let chain = Promise.resolve();

/** Answers what is waiting, all of it in one turn, until nothing is left. */
async function answerWaiting() {
  if (running) return;
  running = true;
  while (waiting.length) {
    const batch = waiting.splice(0);
    answered = batch.map((m) => m.uuid).filter(Boolean);
    echo = true;
    await handleTurn(batch.map((m) => m.text).join('\n\n'));
  }
  running = false;
}
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let msg;
  try {
    msg = JSON.parse(line);
  } catch {
    return;
  }
  if (msg.type === 'control_response' && pending && msg.response?.request_id === pending.requestId) {
    const p = pending;
    pending = null;
    p.resolve(msg.response.response || {});
    return;
  }
  if (msg.type === 'control_request' && msg.request?.subtype === 'get_usage') {
    const { usage } = limits();
    out({ type: 'control_response', response: usage ? { subtype: 'success', request_id: msg.request_id, response: usage } : { subtype: 'error', request_id: msg.request_id, error: 'Unknown request subtype: get_usage' } });
    return;
  }
  if (msg.type === 'control_request' && msg.request?.subtype === 'interrupt') {
    interrupted = true;
    const cancelled = version && msg.request.cancel_queued ? waiting.splice(0).map((m) => m.uuid) : null;
    out({ type: 'control_response', response: { subtype: 'success', request_id: msg.request_id, ...(cancelled ? { response: { still_queued: [], cancelled } } : {}) } });
    return;
  }
  if (msg.type === 'user') {
    const content = msg.message?.content;
    const text = typeof content === 'string' ? content : (content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    if (!version) chain = chain.then(() => handleTurn(text));
    else {
      if (process.env.FAKE_CLAUDE_PROMPTS_FILE) fs.appendFileSync(process.env.FAKE_CLAUDE_PROMPTS_FILE, `${JSON.stringify({ text, account, during: running })}\n`);
      if (running && /CRASH_NOW/.test(text)) process.exit(3);
      waiting.push({ text, uuid: msg.uuid });
      chain = Promise.all([chain, answerWaiting()]);
    }
  }
});
rl.on('close', () => chain.then(() => process.exit(0)));
