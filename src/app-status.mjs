// What is true about one AI app on this computer, for the first screen.
import { resolveCliSpec } from './auto-wake.mjs';
import { clientIdFromName } from './setup-clients.mjs';
import { signInCommand } from './runners/sign-in.mjs';

/** Two apps can share one handle, such as Claude Code and Claude Desktop. Then the name an app gave when it connected decides. */
const isFrom = (app, agent, apps) =>
  clientIdFromName(agent.client) === app.id || !apps.some((other) => other !== app && other.defaultAgent === app.defaultAgent);

/**
 * `apps`: the apps found here. `reach`: the reachability rows, without those of second accounts. `agents`: everyone who ever joined.
 * `signIn(cli)`: 'signed_in', 'signed_out', 'unknown', or null while nobody has asked yet.
 *
 * States: sign_in, ready (an @mention starts it), unchecked (the same, but its sign-in cannot be seen for free),
 * checking, connected (it is in the room now), away (it was before), restart (set up, never came), connect, manual.
 */
export async function appStatus(app, { apps, reach, agents, signIn }) {
  const cli = resolveCliSpec(app.cliBin);
  const row = cli && (reach.find((r) => r.cli_id === cli.id && r.managed_id) || reach.find((r) => r.cli_id === cli.id));
  if (row) {
    const answer = row.auth_paused && !row.signed_out ? 'signed_out' : await signIn(cli);
    if (answer === 'signed_out') return { state: 'sign_in', command: signInCommand(cli) };
    // An app that joined by itself and is busy in its own window is not started a second time.
    if (row.state === 'auto_wake' || (row.state === 'listening' && !row.external_app)) {
      return { state: answer === 'signed_in' ? 'ready' : answer ? 'unchecked' : 'checking', handle: row.id };
    }
  }
  const agent = agents.find((a) => a.id === app.defaultAgent && a.client && !a.metadata?.managed && !a.metadata?.placeholder && isFrom(app, a, apps));
  if (agent && agent.status !== 'offline') return { state: 'connected', handle: agent.id };
  if (app.supportsAutoConnect === false) return { state: 'manual' };
  if (!app.configured) return { state: 'connect' };
  return agent ? { state: 'away', seen_at: agent.last_seen } : { state: 'restart' };
}
