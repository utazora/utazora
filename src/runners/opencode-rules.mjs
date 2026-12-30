// OpenCode runs every tool without asking until its settings say otherwise, whatever the room says.
// These settings, given to it at each start, make it ask, and the room answers by its own mode:
// a card for you, or yes by itself for what the mode allows. https://opencode.ai/docs/permissions/
import fs from 'node:fs';
import path from 'node:path';
import { openCodeConfigFiles } from './user-mcp.mjs';

const RULES = {
  '*': 'ask',
  read: { '*': 'allow', '*.env': 'ask', '*.env.*': 'ask', '*.env.example': 'allow' },
  glob: 'allow', grep: 'allow', list: 'allow', skill: 'allow', question: 'allow', todowrite: 'allow', todoread: 'allow',
  task: 'allow', subagent: 'allow', execute: 'allow', // what these start asks for itself
  'agent-hub_*': 'allow',
};

const STRING = '("(?:\\\\.|[^"\\\\])*")';
const COMMENTS = new RegExp(`${STRING}|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, 'g'), LAST_COMMAS = new RegExp(`${STRING}|,(?=\\s*[}\\]])`, 'g');
const keepStrings = (_all, string) => string || '';
/** JSON that may have comments and a comma after the last entry. */
function parseLoose(text) {
  try { return JSON.parse(String(text).replace(COMMENTS, keepStrings).replace(LAST_COMMAS, keepStrings)) || {}; } catch { return {}; }
}
const readSettings = (file) => { try { return parseLoose(fs.readFileSync(file, 'utf8')); } catch { return {}; } };

/** What the person forbids OpenCode in its own settings stays forbidden: `[action, resource]`. */
function denied(settings) {
  const out = [];
  const old = settings?.permission;
  if (old && typeof old === 'object') {
    for (const [action, rule] of Object.entries(old)) {
      if (rule === 'deny') out.push([action, '*']);
      else if (rule && typeof rule === 'object') for (const [resource, effect] of Object.entries(rule)) if (effect === 'deny') out.push([action, resource]);
    }
  }
  for (const rule of Array.isArray(settings?.permissions) ? settings.permissions : []) {
    if (rule?.effect === 'deny' && rule.action && rule.resource) out.push([String(rule.action), String(rule.resource)]);
  }
  return out;
}

export function openCodeRules(settings = []) {
  const rules = structuredClone(RULES);
  for (const [action, resource] of settings.flatMap(denied)) {
    const now = rules[action];
    delete rules[action]; // the last rule that fits counts
    rules[action] = { ...(typeof now === 'object' ? now : { '*': now || RULES['*'] }), [resource]: 'deny' };
  }
  return rules;
}

/** The environment OpenCode starts with. */
export function openCodeAsks(env = {}, cwd = '') {
  const given = parseLoose(env.OPENCODE_CONFIG_CONTENT || '{}');
  const files = openCodeConfigFiles(env, cwd).flatMap(({ file }) => [file, path.join(path.dirname(file), 'opencode.jsonc')]);
  const { permission: _old, permissions: _new, ...rest } = given;
  return { ...env, OPENCODE_CONFIG_CONTENT: JSON.stringify({ ...rest, permission: openCodeRules([...files.map(readSettings), given]) }) };
}
