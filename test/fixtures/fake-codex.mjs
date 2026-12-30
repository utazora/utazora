#!/usr/bin/env node
// Fake `codex` binary for tests. Supports:
//   1. `codex login status` -> reports ChatGPT (or API key if FAKE_CODEX_LOGIN=api-key)
//   2. `codex app-server --stdio` -> JSON-RPC v2 long-lived server with interactive approvals,
//      live `turn/diff/updated`, `turn/interrupt`, and session resume.
//   3. `codex exec --json [resume <id>] -` -> legacy per-turn JSONL mode.
// Prompt triggers in app-server mode:
//   SLOW                  -> streams delta and waits 700 ms, and on while the file FAKE_HOLD_FILE exists (or cancels on turn/interrupt)
//   NEED_APPROVAL: <cmd>  -> sends item/commandExecution/requestApproval
//   EDIT_FILE: <path>     -> sends item/fileChange/requestApproval + turn/diff/updated
//   ASK: <q> | <a> | <b>  -> asks as Codex 0.177.4 does (`&&` between two questions of one call): goes on while the file
//                            FAKE_HOLD_FILE exists, then ends its turn. The answer comes as a message, now or in the next turn.
//                            JUST ASK: says nothing besides. LONG ASK: says much on the way. `!` at the end: the turn fails.
// FAKE_LOST_SESSION=<id> makes `thread/resume` fail for that thread.
// It answers `turn/steer` as a server that does not know the method. With FAKE_CODEX_STEER set it takes the message,
// reads it before the turn ends, and says so with a userMessage item (`no-echo`: without one, as before clientId; `late`: the turn
// is over first, and it is refused).
// While the file FAKE_SIGNED_OUT_FILE names `codex`, it behaves as Codex 0.177.4 does after its login
// was revoked: `login status` still says it is logged in, `account/read` and every turn say it is not.
// FAKE_LIMITS_FILE is JSON, read again each time: { codex: { <CODEX_HOME folder or 'default'>: { read: the answer to
//   account/rateLimits/read, updated: the params of account/rateLimits/updated, refuse: true (the turn ends at the limit) } } }
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const argv = process.argv.slice(2);
const account = process.env.CODEX_HOME ? path.basename(process.env.CODEX_HOME) : 'default';
const limits = () => {
  try { return JSON.parse(fs.readFileSync(process.env.FAKE_LIMITS_FILE, 'utf8')).codex?.[account] || {}; } catch { return {}; }
};
const signedOut = () => {
  try { return fs.readFileSync(process.env.FAKE_SIGNED_OUT_FILE, 'utf8').includes('codex'); } catch { return false; }
};

if (argv[0] === 'login' && argv[1] === 'status') {
  process.stdout.write(process.env.FAKE_CODEX_LOGIN === 'api-key' ? 'Logged in using an API key\n' : 'Logged in using ChatGPT\n');
  process.exit(0);
}

const off = argv.map((x) => /^mcp_servers\.([A-Za-z0-9_-]+)\.enabled=false$/.exec(x)?.[1]).filter(Boolean);
const hub = argv.some((x) => x.startsWith('mcp_servers.agent_hub_runner.command='));

if (argv[0] === 'app-server') {
  const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
  let threadId = null;
  let resumed = false;
  let hasInstructions = false;
  let me = 'unknown';
  let turnCounter = 0;
  let nextReqId = 100;
  let activeTurn = null;
  const pendingApproval = new Map();

  const rl = readline.createInterface({ input: process.stdin });
  rl.on('line', async (line) => {
    const t = line.trim();
    if (!t) return;
    let msg;
    try {
      msg = JSON.parse(t);
    } catch {
      return;
    }

    // Response from client to one of our reverse approval requests
    if (msg.id !== undefined && !msg.method) {
      const cb = pendingApproval.get(msg.id);
      if (cb) {
        pendingApproval.delete(msg.id);
        cb(msg.result || {});
      }
      return;
    }

    if (msg.method === 'initialize') {
      out({
        id: msg.id,
        result: {
          codexHome: process.cwd(),
          platformFamily: process.platform === 'win32' ? 'windows' : 'unix',
          platformOs: process.platform,
          userAgent: 'fake-codex-app-server/0.172.0',
        },
      });
      return;
    }

    if (msg.method === 'initialized') return;

    if (msg.method === 'account/read') {
      out({ id: msg.id, result: { account: signedOut() ? null : { type: 'chatgpt', email: null, planType: 'plus' }, requiresOpenaiAuth: true } });
      return;
    }

    if (msg.method === 'account/rateLimits/read') {
      const { read } = limits();
      out(read ? { id: msg.id, result: read } : { id: msg.id, error: { code: -32600, message: 'usage is unavailable for this account' } });
      return;
    }

    if (msg.method === 'thread/start') {
      threadId = crypto.randomUUID();
      resumed = false;
      const dev = String(msg.params?.developerInstructions || '');
      hasInstructions = dev.length > 0;
      me = /You are @([a-z0-9_-]+)/.exec(dev)?.[1] || 'unknown';
      out({
        id: msg.id,
        result: {
          approvalPolicy: msg.params?.approvalPolicy || 'untrusted',
          approvalsReviewer: {},
          cwd: msg.params?.cwd || process.cwd(),
          model: msg.params?.model || 'gpt-5-codex',
          modelProvider: 'openai',
          sandbox: { mode: msg.params?.sandbox || 'workspace-write' },
          thread: { id: threadId, cliVersion: '0.172.0', createdAt: Math.floor(Date.now() / 1000), cwd: process.cwd(), ephemeral: false, modelProvider: 'openai' },
        },
      });
      return;
    }

    if (msg.method === 'thread/resume' && process.env.FAKE_LOST_SESSION === msg.params?.threadId) {
      out({ id: msg.id, error: { code: -32600, message: `no rollout found for thread id ${msg.params.threadId}` } });
      return;
    }

    if (msg.method === 'thread/resume') {
      threadId = msg.params?.threadId || crypto.randomUUID();
      resumed = true;
      hasInstructions = false;
      out({
        id: msg.id,
        result: {
          approvalPolicy: msg.params?.approvalPolicy || 'untrusted',
          approvalsReviewer: {},
          cwd: msg.params?.cwd || process.cwd(),
          model: msg.params?.model || 'gpt-5-codex',
          modelProvider: 'openai',
          sandbox: { mode: msg.params?.sandbox || 'workspace-write' },
          thread: { id: threadId, cliVersion: '0.172.0', createdAt: Math.floor(Date.now() / 1000), cwd: process.cwd(), ephemeral: false, modelProvider: 'openai' },
        },
      });
      return;
    }

    if (msg.method === 'turn/interrupt') {
      out({ id: msg.id, result: {} });
      if (activeTurn) {
        activeTurn.interrupted = true;
        if (activeTurn.timer) clearTimeout(activeTurn.timer);
        if (activeTurn.finish) activeTurn.finish('interrupted');
      }
      return;
    }

    if (msg.method === 'turn/steer') {
      const { clientUserMessageId, expectedTurnId, input } = msg.params || {};
      const refuse = (message) => out({ id: msg.id, error: { code: -32600, message } });
      if (!process.env.FAKE_CODEX_STEER) return refuse('Invalid request: unknown variant `turn/steer`, expected one of `initialize`, `thread/start`, `turn/start`');
      if (!activeTurn) return refuse('no active turn to steer');
      if (process.env.FAKE_CODEX_STEER === 'late') { clearTimeout(activeTurn.timer); activeTurn.finish('completed'); setTimeout(refuse, 60, 'no active turn to steer'); return; }
      if (activeTurn.id !== expectedTurnId) return refuse(`expected active turn id \`${expectedTurnId}\` but found \`${activeTurn.id}\``);
      activeTurn.steers.push({ id: clientUserMessageId, text: (input || []).map((x) => x.text || '').join('\n'), parts: (input || []).length });
      out({ id: msg.id, result: { turnId: activeTurn.id } });
      activeTurn.answered?.();
      return;
    }

    if (msg.method === 'turn/start') {
      const turnId = `turn_${++turnCounter}`;
      const startedAt = Date.now();
      const inputText = (msg.params?.input || []).map((x) => x.text || '').join('\n');
      const turnNum = turnCounter;
      if (process.env.FAKE_CODEX_PROMPTS_FILE) fs.appendFileSync(process.env.FAKE_CODEX_PROMPTS_FILE, `${JSON.stringify({ text: inputText, threadId, resumed, cwd: msg.params?.cwd })}\n`);
      const effectiveResumed = resumed || turnNum > 1;
      const effectiveInstructions = turnNum === 1 ? hasInstructions : false;
      out({ id: msg.id, result: { turn: { id: turnId, items: [], status: 'inProgress' } } });
      out({ method: 'turn/started', params: { threadId, turn: { id: turnId, items: [], status: 'inProgress' } } });
      if (signedOut()) {
        const message = 'Your access token could not be refreshed because your refresh token was revoked. Please log out and sign in again.';
        out({ method: 'turn/completed', params: { threadId, turn: { id: turnId, items: [], status: 'failed', error: { message, codexErrorInfo: 'unauthorized' } } } });
        return;
      }

      const { updated, refuse } = limits();
      if (updated) out({ method: 'account/rateLimits/updated', params: updated });
      if (refuse) {
        out({ method: 'turn/completed', params: { threadId, turn: { id: turnId, items: [], status: 'failed', error: { message: "You've hit your usage limit. Try again later.", codexErrorInfo: 'usageLimitExceeded', additionalDetails: null } } } });
        return;
      }

      const turnState = { id: turnId, interrupted: false, timer: null, finish: null, steers: [] };
      activeTurn = turnState;

      const finish = (status = 'completed', replyText = '') => {
        if (activeTurn !== turnState) return;
        activeTurn = null;
        if (status === 'completed' && turnState.steers.length) {
          for (const steer of process.env.FAKE_CODEX_STEER === 'no-echo' ? [] : turnState.steers) {
            const item = { id: `user_${steer.id}`, type: 'userMessage', clientId: steer.id, content: [{ type: 'text', text: steer.text }] };
            out({ method: 'item/started', params: { threadId, turnId, item } });
            out({ method: 'item/completed', params: { threadId, turnId, item } });
          }
          replyText += ` heard=${turnState.steers.map((s) => s.text.split('\n').at(-1).replace(/@/g, '')).join(' | ')}`;
        }
        if (replyText) {
          out({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: `msg_${turnId}`, delta: replyText } });
          out({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: `msg_${turnId}`, type: 'agentMessage', text: replyText } } });
        }
        out({
          method: 'thread/tokenUsage/updated',
          params: {
            threadId,
            turnId,
            tokenUsage: {
              last: { inputTokens: 10, cachedInputTokens: 0, outputTokens: 5, reasoningOutputTokens: 0, totalTokens: 15 },
              total: { inputTokens: 10 * turnNum, cachedInputTokens: 0, outputTokens: 5 * turnNum, reasoningOutputTokens: 0, totalTokens: 15 * turnNum },
            },
          },
        });
        out({ method: 'turn/completed', params: { threadId, turn: { id: turnId, items: [], status, ...(status === 'failed' ? { error: { message: 'stream disconnected' } } : {}) } } });
      };
      turnState.finish = finish;

      const say = (id, text, phase) => {
        out({ method: 'item/started', params: { threadId, turnId, item: { id, type: 'agentMessage', text: '', phase } } });
        for (const delta of text.match(/.{1,12}/gs)) out({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: id, delta } });
        out({ method: 'item/completed', params: { threadId, turnId, item: { id, type: 'agentMessage', text, phase } } });
      };
      const answersIn = (text) => [...text.matchAll(/(?:^|: )> (.+)\n\n(.+)$/gm)].map(([, question, answer]) => `${question} -> ${answer}`).join('; ');
      const write = () => out({ method: 'turn/diff/updated', params: { threadId, turnId, diff: `diff --git a/${turnId}.md b/${turnId}.md\nnew file mode 100644\n--- /dev/null\n+++ b/${turnId}.md\n@@ -0,0 +1 @@\n+${turnId}\n` } });
      const reply = (text) => {
        write();
        say(`go_${turnId}`, 'I have the answer.', 'commentary');
        say(`final_${turnId}`, answersIn(text) || `Read: ${text.split('\n\n').slice(-2).join(' ')}`, 'final_answer');
      };
      const ask = /(JUST |LONG )?ASK:\s*(.+?)(!?)$/m.exec(inputText.slice(Math.max(0, inputText.lastIndexOf('New message for you')))); // not one from earlier in the thread
      if (ask) {
        if (ask[1] !== 'JUST ') say(`say_${turnId}`, ask[1] ? `${'I found something. '.repeat(300)}That was all.` : 'I look at the task.', 'commentary');
        write();
        const questions = ask[2].split('&&').map((q) => { const [title, ...options] = q.split('|').map((x) => x.trim()); return { title, ...(options.length ? { options } : {}) }; });
        const item = { id: `call_${turnId}`, type: 'agentMessage', phase: 'final_answer', delivery: 'async', questions, text: questions.map((q) => [q.title, ...(q.options || []).map((o) => `- ${o}`)].join('\n')).join('\n\n') };
        out({ method: 'item/started', params: { threadId, turnId, item } });
        out({ method: 'item/completed', params: { threadId, turnId, item } });
        const waits = () => {
          if (fs.existsSync(process.env.FAKE_HOLD_FILE || '')) { turnState.timer = setTimeout(waits, 15); return; }
          if (ask[1] !== 'JUST ') say(`wait_${turnId}`, 'I need your choice first.', 'final_answer');
          finish(ask[3] ? 'failed' : 'completed');
        };
        turnState.answered = () => {
          clearTimeout(turnState.timer);
          const { id, text } = turnState.steers.shift();
          const heard = { id: `user_${id}`, type: 'userMessage', clientId: id, content: [{ type: 'text', text }] };
          out({ method: 'item/started', params: { threadId, turnId, item: heard } });
          reply(text);
          finish('completed');
        };
        turnState.timer = setTimeout(waits, 30);
        return;
      }
      if (answersIn(inputText) || inputText.includes('Your question to the owner is closed now.')) {
        reply(inputText);
        finish('completed');
        return;
      }

      const needCmd = /NEED_APPROVAL:\s*(.+)/i.exec(inputText);
      const editFile = /EDIT_FILE:\s*(\S+)/i.exec(inputText);
      const streamOut = /STREAM_OUTPUT:\s*(.+)/i.exec(inputText);

      if (streamOut) {
        const payload = streamOut[1].trim();
        const itemId = `cmd_${turnId}`;
        out({ method: 'item/started', params: { threadId, turnId, startedAtMs: Date.now(), item: { id: itemId, type: 'commandExecution', command: 'echo test', cwd: process.cwd(), status: 'inProgress' } } });
        out({ method: 'item/commandExecution/outputDelta', params: { threadId, turnId, itemId, delta: `line 1: ${payload}\n` } });
        out({ method: 'item/commandExecution/outputDelta', params: { threadId, turnId, itemId, delta: 'line 2: done\n' } });
        out({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: itemId, type: 'commandExecution', command: 'echo test', exitCode: 0, status: 'completed', aggregatedOutput: `line 1: ${payload}\nline 2: done\n` } } });
        finish('completed', `Streamed command output for ${itemId}`);
        return;
      }

      if (needCmd) {
        const command = needCmd[1].trim();
        const itemId = `cmd_${turnId}`;
        out({ method: 'item/started', params: { threadId, turnId, startedAtMs: Date.now(), item: { id: itemId, type: 'commandExecution', command, cwd: process.cwd(), status: 'inProgress' } } });
        const reqId = nextReqId++;
        pendingApproval.set(reqId, (res) => {
          const dec = res.decision || 'decline';
          const ok = dec === 'accept' || dec === 'acceptForSession';
          out({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: itemId, type: 'commandExecution', command, exitCode: ok ? 0 : 1, status: ok ? 'completed' : 'declined', aggregatedOutput: ok ? 'ran ok' : 'denied' } } });
          finish(
            dec === 'cancel' ? 'interrupted' : 'completed',
            ok ? `Codex approved (${dec}) and ran \`${command}\`` : `Codex declined \`${command}\` (${dec})`,
          );
        });
        out({
          id: reqId,
          method: 'item/commandExecution/requestApproval',
          params: { threadId, turnId, itemId, command, cwd: process.cwd(), reason: 'Needs owner approval', startedAtMs: Date.now() },
        });
        return;
      }

      if (editFile) {
        const filePath = editFile[1].trim();
        const itemId = `fc_${turnId}`;
        out({ method: 'item/started', params: { threadId, turnId, startedAtMs: Date.now(), item: { id: itemId, type: 'fileChange', changes: [{ path: filePath, kind: 'update' }], status: 'inProgress' } } });
        const reqId = nextReqId++;
        pendingApproval.set(reqId, (res) => {
          const dec = res.decision || 'decline';
          const ok = dec === 'accept' || dec === 'acceptForSession';
          if (ok) {
            const diff = `diff --git a/${filePath} b/${filePath}\n--- a/${filePath}\n+++ b/${filePath}\n@@ -1,1 +1,2 @@\n line1\n+added by codex\n`;
            out({ method: 'turn/diff/updated', params: { threadId, turnId, diff } });
          }
          out({ method: 'item/completed', params: { threadId, turnId, completedAtMs: Date.now(), item: { id: itemId, type: 'fileChange', changes: [{ path: filePath, kind: 'update' }], status: ok ? 'completed' : 'declined' } } });
          finish('completed', ok ? `Edited ${filePath} (${dec})` : `Declined edit to ${filePath}`);
        });
        out({
          id: reqId,
          method: 'item/fileChange/requestApproval',
          params: { threadId, turnId, itemId, grantRoot: filePath, reason: 'Approve file edit', startedAtMs: Date.now() },
        });
        return;
      }

      if (inputText.includes('SLOW')) {
        out({ method: 'item/agentMessage/delta', params: { threadId, turnId, itemId: `msg_${turnId}`, delta: 'working... ' } });
        const end = () => {
          if (fs.existsSync(process.env.FAKE_HOLD_FILE || '')) { turnState.timer = setTimeout(end, 15); return; }
          const text = `codex-app-server resumed=${effectiveResumed} instructions=${effectiveInstructions} me=${me} off=${off.join(',') || '-'} hub=${hub} window=${startedAt}-${Date.now()}`;
          finish('completed', text);
        };
        turnState.timer = setTimeout(end, 700);
        return;
      }

      const text = `codex-app-server resumed=${effectiveResumed} instructions=${effectiveInstructions} me=${me} off=${off.join(',') || '-'} hub=${hub} window=${startedAt}-${Date.now()}`;
      finish('completed', text);
    }
  });
  rl.on('close', () => process.exit(0));
} else {
  // Legacy `codex exec --json [resume <id>] -`
  const resumeIdx = argv.indexOf('resume');
  const threadId = resumeIdx >= 0 ? argv[argv.length - 2] : crypto.randomUUID();
  let input = '';
  process.stdin.on('data', (d) => (input += d));
  process.stdin.on('end', async () => {
    const startedAt = Date.now();
    if (input.includes('SLOW')) await new Promise((r) => setTimeout(r, 700));
    const out = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
    out({ type: 'thread.started', thread_id: threadId });
    out({ type: 'turn.started' });
    const hasInstructions = input.includes('<instructions>');
    const me = /You are @([a-z0-9_-]+)/.exec(input)?.[1] || 'unknown';
    const text = `codex-fake resumed=${resumeIdx >= 0} instructions=${hasInstructions} me=${me} off=${off.join(',') || '-'} hub=${hub} window=${startedAt}-${Date.now()}`;
    out({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text } });
    process.stdout.write(`${JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 3, output_tokens: 2 } })}\n`, () => process.exit(0));
  });
}
