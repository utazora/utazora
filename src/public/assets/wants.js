// Everything a tool would do, for a person to judge: the command or file, the change in it, and each other value by its name.
import { redactSecrets } from './redact.js';

/** Half of it is not enough to say yes to, so what is longer cannot be allowed from a list. */
export const MAX_SHOWN = 20_000;
const OLD = ['old_string', 'oldText', 'old_str'];
const NEW = ['new_string', 'newText', 'new_str', 'content', 'new_source'];
const str = (v) => (typeof v === 'string' ? v : '');

/** Each value that is not in `used`, one to a line. */
export const restOf = (o, used, before = '') => Object.entries(o).filter(([k, v]) => !used.includes(k) && v !== undefined && v !== null && v !== '')
  .map(([k, v]) => `${before}${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);

function editOf(e) {
  const [was, now] = [OLD, NEW].map((keys) => keys.find((k) => typeof e?.[k] === 'string'));
  return was || now ? { old: str(e[was]), new: str(e[now]), used: [was, now] } : null;
}

/** `place` shortens the path of a file, `skip` names values that say nothing to a person. */
export function wantsOf(input, { place = (file) => file, skip = [] } = {}) {
  const i = input && typeof input === 'object' ? input : input ? { input } : {};
  const run = ['command', 'cmd'].find((k) => str(i[k]) || (Array.isArray(i[k]) && i[k].length && i[k].every((w) => typeof w === 'string')));
  const listed = Array.isArray(i.edits) && i.edits.length ? i.edits.map(editOf) : [null];
  const edits = listed.every(Boolean) ? listed : [editOf(i)].filter(Boolean);
  const file = run ? '' : ['file_path', 'notebook_path', ...(edits.length ? ['path'] : [])].find((k) => str(i[k])) || '';
  const change = file ? edits : [];
  const main = run || file || (str(i.url) ? 'url' : '');
  const used = [main, ...skip, ...(change === listed ? ['edits'] : change.flatMap((e) => e.used)),
    ...(typeof i.description === 'string' ? ['description'] : []), ...(run && typeof i.timeout === 'number' ? ['timeout'] : [])];
  const more = [...restOf(i, used), ...(change === listed ? listed.flatMap((e, n) => restOf(i.edits[n], e.used, `edit ${n + 1}, `)) : [])];
  const all = {
    kind: run ? 'command' : file ? 'file' : main,
    what: redactSecrets(file ? place(i[file]) : Array.isArray(i[main]) ? i[main].join(' ') : str(i[main])),
    description: redactSecrets(str(i.description)).trim(), more: redactSecrets(more.join('\n')),
    change: change.map((e) => ({ old: redactSecrets(e.old), new: redactSecrets(e.new) })),
  };
  const cut = [all.what, all.description, all.more, ...all.change.flatMap((c) => [c.old, c.new])].reduce((n, s) => n + s.length, 0) > MAX_SHOWN;
  return { cut, input: cut ? { kind: all.kind, what: all.what.slice(0, MAX_SHOWN), description: all.description.slice(0, 200) } : all };
}
