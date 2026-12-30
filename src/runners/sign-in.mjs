// Whether an AI CLI is signed in, asked from the CLI itself. Utazora never opens a vendor's login file.
import { askCodexAppServer, spawnCapture } from './cli-tools.mjs';
import { acpPresetById } from './presets.mjs';
import { PROVIDERS } from './schema.mjs';

/** `codex login status` keeps answering "Logged in" after the login was revoked. `account/read` does not. */
async function codexSignIn(cmd, { env }) {
  const { result } = await askCodexAppServer(cmd, 'account/read', {}, { env });
  if (!result) return 'unknown';
  return result.account || result.requiresOpenaiAuth === false ? 'signed_in' : 'signed_out';
}

async function claudeSignIn(cmd, { env }) {
  const res = await spawnCapture(cmd.file, [...(cmd.prefixArgs || []), 'auth', 'status'], { env, timeoutMs: 10_000 });
  try {
    const { loggedIn } = JSON.parse(res.stdout);
    return loggedIn === true ? 'signed_in' : loggedIn === false ? 'signed_out' : 'unknown';
  } catch {
    return 'unknown';
  }
}

/** `--status` ends with 0 when signed in and 1 when not. A version that does not know it also ends with an error, so a no has to say so. */
async function agySignIn(cmd, { env }) {
  const res = await spawnCapture(cmd.file, [...(cmd.prefixArgs || []), 'login', '--status'], { env, timeoutMs: 10_000 });
  return res.ok ? 'signed_in' : res.code === 1 && /not signed in/i.test(res.stdout + res.stderr) ? 'signed_out' : 'unknown';
}

// `check` is left out where a CLI can only show its sign-in by spending a turn. `free`: it answers without any sign-in.
const SIGN_IN = {
  claude: { command: 'claude auth login', check: claudeSignIn, out: ['auth', 'logout'] },
  codex: { command: 'codex login', check: codexSignIn, out: ['logout'] },
  antigravity: { command: 'agy login', check: agySignIn },
  opencode: { command: 'opencode auth login', free: true },
  kimi: { command: 'kimi login' },
  copilot: { command: 'copilot login' },
  grok: { command: 'grok login' },
  'gemini-cli': { command: 'gemini' },
  qwen: { command: 'qwen' },
};

const signInOf = ({ provider, preset }) => SIGN_IN[provider === 'acp' ? preset : provider] || null;

/** An agent with its own account folder has to sign in there, or the first account would be signed in again. */
function inAccountFolder(command, { provider, env }) {
  const name = PROVIDERS[provider]?.accountFolderEnv;
  const folder = name && env?.[name];
  if (!folder || !command) return command;
  return process.platform === 'win32' ? `$env:${name}='${folder.replaceAll("'", "''")}'; ${command}` : `${name}='${folder.replaceAll("'", `'\\''`)}' ${command}`;
}

/** The terminal command that signs this CLI in, or '' when Utazora does not know one. */
export const signInCommand = (cli) => inAccountFolder(signInOf(cli)?.command || '', cli);
export const canCheckSignIn = (cli) => Boolean(signInOf(cli)?.check);
export const needsNoSignIn = (cli) => Boolean(signInOf(cli)?.free);

/** 'signed_in', 'signed_out' or 'unknown'. Costs no usage: a CLI that cannot tell for free stays 'unknown'. */
export async function checkSignIn(cli, cmd, { env = process.env } = {}) {
  const check = signInOf(cli)?.check;
  if (!check || !cmd?.file) return 'unknown';
  return check(cmd, { env }).catch(() => 'unknown');
}

/** The vendor's own logout. Only for an account whose folder is deleted right after. */
export async function signOut(cli, cmd, { env = process.env } = {}) {
  const args = signInOf(cli)?.out;
  if (args && cmd?.file) await spawnCapture(cmd.file, [...(cmd.prefixArgs || []), ...args], { env, timeoutMs: 15_000 });
}

const ownKey = (c) => Boolean(c.apiKeyRef || c.apiKeyEnv || c.provider === 'openai-compat');
const cliName = (c) => (c.provider === 'acp' && acpPresetById(c.preset)?.label) || PROVIDERS[c.provider].label;

/** How to get an agent past its sign-in, in one sentence. */
export function signInHint(config) {
  if (ownKey(config)) return 'Its API key was not accepted. Change the key in Agents.';
  const command = signInCommand(config);
  return command ? `Run ${command} in a terminal to sign in.` : `Sign in to ${cliName(config)} again.`;
}

/** What the room says when an agent could not answer. `watched`: Utazora notices the sign-in by itself. */
export function signInMessage(config, { watched = false } = {}) {
  if (ownKey(config)) return '**The API key was not accepted.** Change the key in Agents, then ask again.';
  const command = signInCommand(config);
  const start = `**${cliName(config)} is not signed in.**`;
  if (!command) return `${start} Sign in to it, then ask again.`;
  return `${start} Sign in from a terminal${watched ? ', and the answer comes here by itself' : ', then ask again'}:\n\n\`\`\`terminal\n${command}\n\`\`\``;
}
