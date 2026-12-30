// OpenCode runs every tool without asking until its settings say otherwise, whatever the room says.
// These settings, given to it at each start, make it ask, and the room answers by its own mode:
// a card for you, or yes by itself for what the mode allows. https://opencode.ai/docs/permissions/
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HUB = 'agent-hub_*';
// `task` and `execute` start something that asks for itself.
const FREE = ['read', 'glob', 'grep', 'list', 'skill', 'question', 'todowrite', 'todoread', 'task', 'execute', HUB];
const SECRETS = [['read', '*.env', 'ask'], ['read', '*.env.*', 'ask'], ['read', '*.env.example', 'allow']];
const OTHER_NAMES = { shell: 'bash', write: 'edit', patch: 'edit', apply_patch: 'edit', subagent: 'task' };
const BUILT_IN = { build: [], general: [], plan: [['edit', '*', 'deny']], explore: [['edit', '*', 'deny']] };

const STRING = '("(?:\\\\.|[^"\\\\])*")';
const COMMENTS = new RegExp(`${STRING}|//[^\\n]*|/\\*[\\s\\S]*?\\*/`, 'g'), LAST_COMMAS = new RegExp(`${STRING}|,(?=\\s*[}\\]])`, 'g');
const keepStrings = (_all, string) => string || '';
const isMap = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** JSON that may have comments and a comma after the last entry. */
function parseLoose(text) {
  try { const v = JSON.parse(String(text).replace(COMMENTS, keepStrings).replace(LAST_COMMAS, keepStrings)); return isMap(v) ? v : {}; } catch { return {}; }
}
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };

/** The settings on top of an agent's Markdown file: names with values, lists and what is indented below them. */
export function frontMatter(text) {
  const lines = (/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] || '').split(/\r?\n/).filter((l) => l.trim() && !/^\s*#/.test(l));
  const depth = (line) => line.search(/\S/), bare = (s) => s.replace(/^(["'])(.*)\1$/, '$2');
  let at = 0;
  const block = () => {
    const own = depth(lines[at]), list = /^\s*- /.test(lines[at]), out = list ? [] : {};
    while (at < lines.length && depth(lines[at]) >= own) {
      if (depth(lines[at]) > own) { at++; continue; }
      if (list) {
        if (!/^\s*- /.test(lines[at])) break;
        lines[at] = lines[at].replace('- ', '  ');
        out.push(block());
        continue;
      }
      const [, name, value = ''] = /^\s*("[^"]*"|'[^']*'|[^:]+?)\s*:(?:\s+(.*))?$/.exec(lines[at++]) || [];
      if (!name) continue;
      const plain = value.replace(/\s+#.*$/, '').trim(), next = lines[at];
      const below = !plain && next && (depth(next) > own || (depth(next) === own && /^\s*- /.test(next)));
      out[bare(name)] = below ? block() : plain.startsWith('{') ? parseLoose(plain) : bare(plain);
    }
    return out;
  };
  return lines.length ? block() : {};
}

/** The rules in one piece of settings, in their order: `[action, resource, effect]`. The last one that fits counts. */
function rulesIn({ permission, permissions, tools } = {}) {
  const out = [];
  for (const [tool, on] of Object.entries(isMap(tools) ? tools : {})) out.push([tool, '*', String(on) === 'false' ? 'deny' : 'allow']);
  if (typeof permission === 'string') out.push(['*', '*', permission]);
  for (const [action, rule] of Object.entries(isMap(permission) ? permission : {})) {
    for (const [resource, effect] of isMap(rule) ? Object.entries(rule) : [['*', rule]]) out.push([action, resource, effect]);
  }
  for (const rule of Array.isArray(permissions) ? permissions : []) if (rule?.action) out.push([String(rule.action), String(rule.resource ?? '*'), rule.effect]);
  return out.map(([action, resource, effect]) => [OTHER_NAMES[action] || action, resource, effect]);
}

const fits = (name, pattern) => pattern === '*' || name === pattern
  || (pattern.includes('*') && new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name));

/** "Allow" lets something through only where the room does so too. What a person forbids stays forbidden. */
function soften([action, resource, effect]) {
  if (effect !== 'allow') return [[action, resource, effect === 'deny' ? 'deny' : 'ask']];
  const free = FREE.filter((name) => fits(name, action));
  return [[action, resource, 'ask'], ...free.map((name) => [name, resource, 'allow']), ...(free.includes('read') ? SECRETS : [])];
}

/** The room's rules, with those of the person after them. Each action gets its whole list, so the order of the actions does not matter. */
export function openCodeRules(own = []) {
  const list = [['*', '*', 'allow'], ...own].flatMap(soften);
  if (!own.some(([action, , effect]) => effect === 'deny' && action.startsWith('agent-hub'))) list.push([HUB, '*', 'allow']);
  const names = [...new Set(list.map(([action]) => action))], width = (name) => (name === '*' ? 0 : name.includes('*') ? 1 : 2);
  return Object.fromEntries(names.sort((a, b) => width(a) - width(b)).map((name) => {
    let rules = {};
    for (const [action, resource, effect] of list) {
      if (!fits(name, action)) continue;
      if (resource === '*') rules = {};
      delete rules[resource];
      rules[resource] = effect;
    }
    return [name, Object.keys(rules).join() === '*' ? rules['*'] : rules];
  }));
}

/** Everything OpenCode reads for a project, what counts more comes later: its settings files and the files of its agents. */
function settingsFor(env, cwd) {
  const home = env.HOME || env.USERPROFILE || os.homedir(), up = [];
  for (let dir = cwd ? path.resolve(cwd) : ''; dir; dir = path.dirname(dir)) {
    up.unshift(dir);
    if (dir === path.dirname(dir) || fs.existsSync(path.join(dir, '.git'))) break;
  }
  const global = path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'opencode');
  const folders = [path.join(home, '.opencode'), ...up.map((dir) => path.join(dir, '.opencode')), ...(env.OPENCODE_CONFIG_DIR ? [env.OPENCODE_CONFIG_DIR] : [])];
  const inFolder = (dir) => ['opencode.json', 'opencode.jsonc'].map((name) => path.join(dir, name));
  const files = [path.join(global, 'config.json'), ...inFolder(global), ...(env.OPENCODE_CONFIG ? [env.OPENCODE_CONFIG] : []), ...up.flatMap(inFolder), ...folders.flatMap(inFolder)];
  const agents = [global, ...folders].flatMap((dir) => ['agent', 'agents', 'mode', 'modes'].flatMap((sort) => {
    let names = [];
    try { names = fs.readdirSync(path.join(dir, sort), { recursive: true }).filter((name) => name.endsWith('.md')); } catch { /* no such folder */ }
    return names.map((name) => ({ agent: { [name.slice(0, -3).replaceAll('\\', '/')]: frontMatter(read(path.join(dir, sort, name))) } }));
  }));
  return [...files.map((file) => parseLoose(read(file))), ...agents];
}

/** The environment OpenCode starts with. The rules of an agent count more than the general ones, so every agent gets the room's too. */
export function openCodeAsks(env = {}, cwd = '') {
  const given = parseLoose(env.OPENCODE_CONFIG_CONTENT || '{}');
  const all = [...settingsFor(env, cwd), given, { permission: parseLoose(env.OPENCODE_PERMISSION || '{}') }];
  const general = all.flatMap(rulesIn), agents = structuredClone(BUILT_IN);
  for (const settings of all) {
    for (const [name, agent] of ['agent', 'agents', 'mode'].flatMap((key) => (isMap(settings[key]) ? Object.entries(settings[key]) : []))) {
      agents[name] = [...(Object.hasOwn(agents, name) ? agents[name] : []), ...rulesIn(isMap(agent) ? agent : {})];
    }
  }
  const strip = ({ permission: _a, permissions: _b, tools: _c, ...rest }) => rest;
  const { agent = {}, agents: more = {}, ...rest } = strip(given), own = { ...more, ...agent };
  const out = {
    ...rest, permission: openCodeRules(general),
    agent: Object.fromEntries(Object.entries(agents).map(([name, rules]) => [name, { ...strip(isMap(own[name]) ? own[name] : {}), permission: openCodeRules([...general, ...rules]) }])),
  };
  const { OPENCODE_PERMISSION: _old, ...others } = env;
  return { ...others, OPENCODE_CONFIG_CONTENT: JSON.stringify(out) };
}
