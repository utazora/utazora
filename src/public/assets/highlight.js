// Our own small syntax highlighter for code blocks and diffs. The code is untrusted text: every piece leaves here escaped.
// Every rule that opens something (a string, a comment) also matches when the end is missing, so no input is scanned twice.
import { escHtml } from './escape.js';
import { t } from './i18n.js';

const MAX_CHARS = 60_000;
const words = (s) => new Set(s.split(/\s+/).filter(Boolean));
const END = '(?![\\s\\S])';

const LINE = String.raw`\/\/[^\n]*`;
const BLOCK = String.raw`\/\*[\s\S]*?(?:\*\/|${END})`;
const HASH = String.raw`(?<!\S)#[^\n]*`;
const DQ = String.raw`"[^"\\\n]*(?:\\[\s\S][^"\\\n]*)*"?`;
const SQ = String.raw`'[^'\\\n]*(?:\\[\s\S][^'\\\n]*)*'?`;
const NUM = String.raw`\b(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)\w*`;
const WORD = String.raw`[A-Za-z_$][\w$]*`;

const JS_WORDS = words(`async await break case catch class const continue debugger default delete do else export extends finally for from
  function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield
  abstract as asserts declare enum implements infer interface is keyof namespace override private protected public readonly satisfies type`);
const JS_SOFT = words('from get set of static abstract as asserts declare infer is namespace override readonly satisfies type');
const JS_TYPES = words('string number boolean object any unknown never bigint symbol void');
const CONST = words('true false null undefined NaN Infinity None True False nil nullptr self');

// [colour, pattern]. Colours: k keyword, s string, n number, c comment, f function, t type or tag, a name of a setting, m marker.
// A capital colour is a small job for classify() below.
const js = {
  soft: JS_SOFT, k: JS_WORDS, t: JS_TYPES,
  rules: [
    ['c', `${LINE}|${BLOCK}`], ['TEMPLATE', '`'], ['s', `${DQ}|(?<!\\w)${SQ}`],
    ['s', String.raw`(?=\/)(?<=(?:^|[=(,:;[!&|?{}+*%~^\n]|\b(?:return|typeof|case|in|of|do|else|yield|await))\s*)\/(?![*\/])(?:[^\\\/\n[]|\\.|\[(?:[^\]\\\n]|\\.){0,100}\]){1,300}\/[a-z]*`],
    ['m', String.raw`@[A-Za-z_][\w.]*`], ['TAG', String.raw`(?<![\w)\]])<\/?[A-Za-z][\w.:-]*`],
    ['ATTR', String.raw`(?<![\w-])[A-Za-z_][\w-]*(?==["'{])`], ['', '=>'], ['CLOSE', '>'], ['n', NUM], ['WORD', WORD],
  ],
};
const cLike = (k, t = '', extra = [], flags = '') => ({
  k: words(k), t: words(t), flags, rules: [['c', `${LINE}|${BLOCK}`], ...extra, ['s', `${DQ}|(?<!\\w)${SQ}`], ['n', NUM], ['WORD', WORD]],
});

const LANGS = {
  js,
  py: {
    k: words(`and as assert async await break case class continue def del elif else except finally for from global if import in is lambda
      match nonlocal not or pass raise return try while with yield`),
    t: words('int str float bool bytes list dict set tuple object type'),
    rules: [
      ['c', '#[^\\n]*'], ['s', String.raw`(?:\b[rRbBfFuU]{1,2})?(?:"""[\s\S]*?(?:"""|${END})|'''[\s\S]*?(?:'''|${END})|${DQ}|${SQ})`],
      ['m', String.raw`(?<![\w)\]] ?)@[A-Za-z_][\w.]*`], ['n', NUM], ['WORD', WORD],
    ],
  },
  json: { k: words('true false null'), rules: [['c', `${LINE}|${BLOCK}`], ['KEY', DQ], ['n', `-?${NUM}`], ['WORD', WORD]] },
  css: {
    rules: [
      ['c', BLOCK], ['s', `${DQ}|${SQ}`], ['k', '@[\\w-]+|![a-z]+'],
      ['a', String.raw`(?=[\w-])(?<=(?:[{;]|\*\/)\s*)[\w-]+(?=\s*:)`], ['a', '--[\\w-]+'],
      ['n', String.raw`#(?:[\da-fA-F]{8}|[\da-fA-F]{6}|[\da-fA-F]{3,4})\b(?=[\s;,)}!])`], ['t', '[.#][A-Za-z_-][\\w-]*'],
      ['n', String.raw`(?<![\w-])-?(?:\d+(?:\.\d+)?|\.\d+)(?:%|[a-z]+)?`], ['f', '[A-Za-z][\\w-]*(?=\\()'], ['', '[A-Za-z_-][\\w-]*'],
    ],
  },
  sh: {
    flags: 'm', k: words('if then else elif fi for while until do done case esac in function select return exit export local readonly declare unset source set shift trap'),
    rules: [
      ['c', HASH], ['c', '^[ \\t]*[$>](?= )'], ['s', `"[^"\\\\]*(?:\\\\[\\s\\S]?[^"\\\\]*)*(?:"|${END})|(?<!\\w)'[^']*'`],
      ['a', String.raw`\$(?:\{[^}\n]*\}?|\w+|[@#?*!$-])`], ['n', String.raw`(?<![\w./-])\d+(?![\w./-])`],
      ['COMMAND', String.raw`(?=[\w./~])(?<=(?:^|[|;&(]|^[ \t]*[$>]|\b(?:sudo|then|do|else|xargs|exec|env|time))[ \t]*)[\w./~:@+-]+(?!\w*=)`],
      ['a', '(?<=\\s)--?[A-Za-z][\\w-]*'], ['WORD', '[A-Za-z_][\\w-]*'],
    ],
  },
  ps: {
    flags: 'i', fold: true,
    k: words(`begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in
      param process return switch throw trap try until using while`),
    rules: [
      ['c', `<#[\\s\\S]*?(?:#>|${END})|#[^\\n]*`],
      ['s', `@"[\\s\\S]*?(?:\\n"@|${END})|@'[\\s\\S]*?(?:\\n'@|${END})|"[^"\`\\n]*(?:\`[\\s\\S][^"\`\\n]*)*"?|'[^'\\n]*'?`],
      ['a', String.raw`\$(?:\{[^}\n]*\}?|[\w:]+)`], ['k', '(?<=\\s)-(?:eq|ne|gt|ge|lt|le|like|notlike|match|notmatch|and|or|not|in|notin|contains|replace|split|join|is|as|f)\\b'],
      ['f', '\\b[A-Za-z]+-[A-Za-z]\\w*'], ['a', '(?<=\\s)-[A-Za-z]\\w*'], ['t', '\\[[A-Za-z][\\w.]*(?:\\[\\])?\\]'], ['n', NUM], ['WORD', WORD],
    ],
  },
  rust: {
    k: words(`as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return
      self static struct super trait type unsafe use where while`),
    t: words('i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str'),
    rules: [
      ['c', `${LINE}|${BLOCK}`], ['s', `b?r"[^"]*"?|b?r#"[\\s\\S]*?(?:"#|${END})|b?"[^"\\\\]*(?:\\\\[\\s\\S][^"\\\\]*)*"?`],
      ['s', String.raw`b?'(?:[^'\\\n]|\\(?:x[\da-fA-F]{2}|u\{[\da-fA-F]{1,6}\}|.))'`], ['m', "'[a-zA-Z_]\\w*"],
      ['m', '#!?\\[[^\\]\\n]*\\]?'], ['f', '[a-z_]\\w*!(?=[\\s([{])'], ['n', NUM], ['WORD', WORD],
    ],
  },
  go: cLike('break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
    'string int int8 int16 int32 int64 uint uint8 uint16 uint32 uint64 byte rune float32 float64 bool error any', [['s', '`[^`]*`?']]),
  java: cLike(`abstract assert break case catch class const continue default do else enum extends final finally for if implements import instanceof
    interface native new package private protected public record return sealed static super switch synchronized this throw throws try var void volatile while yield`,
  'boolean byte char double float int long short', [['s', `"""[\\s\\S]*?(?:"""|${END})`], ['m', '@[A-Za-z_][\\w.]*']]),
  cs: cLike(`abstract as async await base break case catch class const continue default delegate do else enum event explicit extern finally fixed for foreach
    get if implicit in init interface internal is lock namespace new operator out override params private protected public readonly record ref return sealed
    set sizeof static struct switch this throw try typeof using var virtual void where while yield`,
  'bool byte char decimal double dynamic float int long object sbyte short string uint ulong ushort', [['m', '^[ \\t]*#[ \\t]*\\w+[^\\n]*'], ['s', '[$@]{1,2}"[^"]*(?:""[^"]*)*"?']], 'm'),
  cpp: cLike(`alignas auto break case catch class const consteval constexpr continue default delete do else enum explicit extern final for friend goto if inline
    mutable namespace new noexcept operator override private protected public register return sizeof static static_cast struct switch template this throw try
    typedef typename union using virtual volatile while`,
  'bool char double float int long short signed size_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t unsigned void wchar_t',
  [['m', '^[ \\t]*#[ \\t]*\\w+[^\\n]*']], 'm'),
  kotlin: cLike(`abstract actual as break by catch class companion const constructor continue data do else enum expect external false final finally for fun if import in
    infix init inline inner interface internal is lateinit object open operator out override package private protected public return sealed super suspend this throw
    try typealias val var vararg when where while`, '', [['s', `"""[\\s\\S]*?(?:"""|${END})`], ['m', '@[A-Za-z_][\\w.]*']]),
  swift: cLike(`actor as associatedtype async await break case catch class continue default defer deinit do else enum extension fallthrough fileprivate final for func
    guard if import in init inout internal is lazy let mutating open operator override private protocol public repeat return self some static struct subscript super
    switch throw throws try typealias unowned var weak where while`, '', [['m', '[@#][A-Za-z_]\\w*']]),
  php: cLike(`abstract and array as break case catch class clone const continue declare default do echo else elseif enum extends final finally fn for foreach function
    global if implements include instanceof interface isset match namespace new or private protected public readonly require require_once return static switch throw
    trait try unset use var while yield`, 'int float string bool mixed void iterable', [['c', HASH], ['m', '<\\?(?:php|=)?|\\?>'], ['a', '\\$\\w+']]),
  ruby: {
    k: words(`alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return self super then undef
      unless until when while yield require require_relative attr_reader attr_accessor private`),
    rules: [['c', HASH], ['s', `${DQ}|(?<!\\w)${SQ}`], ['a', '@@?\\w+|(?<![:\\w]):[A-Za-z_]\\w*'], ['n', NUM], ['WORD', '[A-Za-z_]\\w*[?!]?']],
  },
  sql: {
    flags: 'i', fold: true,
    k: words(`add after all alter and as asc begin between by cascade case check column commit constraint create cross database default delete desc distinct drop
      else end except exists explain foreign from full function grant group having if ilike in index inner insert intersect into is join key left like limit
      materialized natural not null offset on or order outer over partition pragma primary procedure references returning revoke right rollback schema select set
      table temporary then to transaction trigger truncate union unique update using values view virtual when where window with`),
    t: words('bigint blob boolean char date datetime decimal double float int integer interval json jsonb numeric real serial smallint text time timestamp timestamptz uuid varchar'),
    rules: [['c', `--[^\\n]*|${BLOCK}`], ['s', "'[^']*(?:''[^']*)*'?"], ['a', '"[^"\\n]*"?|`[^`\\n]*`?'], ['n', NUM], ['WORD', WORD]],
  },
  yaml: {
    flags: 'm',
    rules: [
      ['c', HASH], ['a', `^[ \\t]*(?:-[ \\t]+)*(?:"[^"\\n]*"|'[^'\\n]*'|[^\\s:#"'\\-][^\\n:#"']*)(?=:(?:\\s|${END}))`], ['s', `${DQ}|(?<!\\w)${SQ}`],
      ['m', '(?<=[\\s])[&*!][\\w!-]+|^(?:---|\\.\\.\\.)$'], ['k', `(?<=[:,[-]\\s)(?:true|false|null|yes|no|on|off|~)(?=[\\s,\\]]|${END})`],
      ['n', `(?<=[:,[-]\\s)-?\\d+(?:\\.\\d+)?(?=[\\s,\\]]|${END})`],
    ],
  },
  toml: {
    flags: 'm', k: words('true false on off yes no'),
    rules: [
      ['c', '(?<!\\S)[#;][^\\n]*'], ['t', '^[ \\t]*\\[\\[?[^\\]\\n]*\\]?\\]?'], ['a', '^[ \\t]*(?:export )?[\\w.\\-"\']+(?=[ \\t]*=)'],
      ['s', `"""[\\s\\S]*?(?:"""|${END})|'''[\\s\\S]*?(?:'''|${END})|${DQ}|(?<!\\w)${SQ}`], ['n', NUM], ['WORD', WORD],
    ],
  },
  docker: {
    flags: 'm', k: words(''),
    rules: [['c', HASH], ['k', '^[ \\t]*(?:FROM|RUN|CMD|LABEL|EXPOSE|ENV|ADD|COPY|ENTRYPOINT|VOLUME|USER|WORKDIR|ARG|ONBUILD|HEALTHCHECK|SHELL)\\b|\\bAS\\b'],
      ['s', `${DQ}|(?<!\\w)${SQ}`], ['a', '\\$(?:\\{[^}\\n]*\\}?|\\w+)|(?<=\\s)--[\\w-]+'], ['', '[\\w./:-]+']],
  },
  md: {
    flags: 'm',
    rules: [
      ['k', '^#{1,6} [^\\n]*'], ['m', '^[ \\t]*(?:```|~~~)[^\\n]*'], ['c', '^[ \\t]*>[^\\n]*'], ['m', '^[ \\t]*(?:[-*+]|\\d+[.)])(?= )'], ['s', '`[^`\\n]+`'],
      ['f', '\\[[^\\]\\n]{0,300}\\]\\([^)\\n]{0,300}\\)'], ['n', '\\*\\*[^*\\n]{1,300}\\*\\*'],
    ],
  },
  diff: {
    flags: 'm',
    rules: [['c', '^(?:diff |index |--- |\\+\\+\\+ |new file|deleted file|similarity|rename )[^\\n]*'], ['m', '^@@[^\\n]*'], ['i', '^\\+[^\\n]*'], ['d', '^-[^\\n]*'], ['', '^[^\\n]+']],
  },
};

// What people and AIs write after ``` or as a file ending, with the name we show for it.
const NAMES = {
  js: ['JavaScript', 'js javascript mjs cjs node'], ts: ['TypeScript', 'ts typescript mts cts', 'js'], jsx: ['React', 'jsx', 'js'], tsx: ['React', 'tsx', 'js'],
  py: ['Python', 'py python python3 pyi'], json: ['JSON', 'json jsonc json5 jsonl ndjson'], html: ['HTML', 'html htm'], xml: ['XML', 'xml svg xhtml plist csproj', 'html'],
  vue: ['Vue', 'vue', 'html'], svelte: ['Svelte', 'svelte', 'html'], css: ['CSS', 'css'], scss: ['SCSS', 'scss sass less', 'css'],
  sh: ['Shell', 'sh bash shell zsh fish console shellscript shell-session terminal'], ps: ['PowerShell', 'powershell ps1 pwsh ps psm1'],
  rust: ['Rust', 'rust rs'], go: ['Go', 'go golang'], java: ['Java', 'java'], cs: ['C#', 'cs csharp c#'], c: ['C', 'c h', 'cpp'],
  cpp: ['C++', 'cpp c++ cc cxx hpp hh'], kotlin: ['Kotlin', 'kotlin kt kts'], swift: ['Swift', 'swift'], php: ['PHP', 'php'], ruby: ['Ruby', 'ruby rb'],
  sql: ['SQL', 'sql sqlite postgres postgresql mysql plpgsql'], yaml: ['YAML', 'yaml yml'], toml: ['TOML', 'toml'], ini: [t('Settings file'), 'ini cfg conf env dotenv properties', 'toml'],
  docker: ['Dockerfile', 'dockerfile docker'], md: ['Markdown', 'md markdown mdx'], diff: [t('Changes'), 'diff patch'], text: [t('Plain text'), 'text txt plain plaintext log output'],
  mermaid: ['Mermaid', 'mermaid mmd'], solidity: ['Solidity', 'solidity sol', 'js'],
};
const BY_ALIAS = new Map(Object.entries(NAMES).flatMap(([id, [, aliases]]) => aliases.split(' ').map((a) => [a, id])));

export const languageId = (name) => BY_ALIAS.get(String(name || '').toLowerCase()) || '';
export const languageLabel = (name) => NAMES[languageId(name)]?.[0] || String(name || '').slice(0, 24) || t('Plain text');
export const languageOfFile = (file) => {
  const base = String(file || '').split(/[\\/]/).pop();
  return /^dockerfile\b/i.test(base) ? 'docker' : /^\.env\b/.test(base) ? 'ini' : base.includes('.') ? languageId(base.slice(base.lastIndexOf('.') + 1)) : '';
};
const grammarOf = (name) => {
  const id = languageId(name);
  return NAMES[id]?.[2] || id;
};

function compiled(lang) {
  lang.re ||= new RegExp(lang.rules.map(([, src]) => `(${src})`).join('|'), `g${lang.flags || ''}`);
  return lang.re;
}

function tokenize(lang, code, emit, depth = 0) {
  if (lang === 'html') return tokenizeHtml(code, emit);
  const re = new RegExp(compiled(lang).source, compiled(lang).flags);
  let pos = 0, inTag = false, inText = false, m;
  while ((m = re.exec(code))) {
    const text = m[0], at = m.index;
    if (!text) { re.lastIndex++; continue; }
    if (at > pos) {
      const gap = code.slice(pos, at);
      emit('', gap);
      if (inText && /[(){};]/.test(gap)) inText = false;
    }
    pos = re.lastIndex;
    let g = 1;
    while (m[g] === undefined) g++;
    let cls = lang.rules[g - 1][0];
    if (cls === 'TEMPLATE') { pos = re.lastIndex = tokenizeTemplate(lang, code, at, emit, depth); continue; }
    if (cls === 'TAG') { inTag = true; inText = false; cls = 't'; }
    else if (cls === 'CLOSE') { inText = inTag; inTag = false; cls = ''; }
    else if (cls === 'KEY') cls = /^\s*:/.test(code.slice(pos, pos + 40)) ? 'a' : 's';
    else if (cls === 'COMMAND') cls = lang.k.has(text) ? 'k' : 'f';
    else if (inText) cls = '';
    else if (cls === 'WORD' || cls === 'ATTR') cls = cls === 'ATTR' && inTag ? 'a' : wordColour(lang, text, code, at, pos);
    emit(cls, text);
  }
  if (pos < code.length) emit('', code.slice(pos));
}

function wordColour(lang, text, code, at, end) {
  const word = lang.fold ? text.toLowerCase() : text, next = code[end];
  if (code[at - 1] === '.' && code[at - 2] !== '.') return next === '(' ? 'f' : '';
  if (lang.k?.has(word) && !(lang.soft?.has(word) && (next === '(' || next === ',' || next === ')' || next === '.' || next === ':'))) return 'k';
  if (CONST.has(text)) return 'n';
  if (lang.t?.has(word)) return 't';
  if (next === '(') return 'f';
  return !lang.fold && lang !== LANGS.sh && /^[A-Z]\w*[a-z]/.test(text) ? 't' : '';
}

/** A `template ${with code}`: the code inside is coloured like code. Returns where it ends. */
function tokenizeTemplate(lang, code, start, emit, depth) {
  let from = start, i = start + 1;
  for (; i < code.length; i++) {
    if (code[i] === '\\') { i++; continue; }
    if (code[i] === '`') { emit('s', code.slice(from, i + 1)); return i + 1; }
    if (code[i] !== '$' || code[i + 1] !== '{' || depth > 2) continue;
    let level = 1, j = i + 2;
    for (; j < code.length && level; j++) level += code[j] === '{' ? 1 : code[j] === '}' ? -1 : 0;
    if (level) break;
    emit('s', code.slice(from, i + 2));
    tokenize(lang, code.slice(i + 2, j - 1), emit, depth + 1);
    from = j - 1;
    i = j - 1;
  }
  emit('s', code.slice(from));
  return code.length;
}

function tokenizeHtml(code, emit) {
  const outer = /<!--[\s\S]*?(?:-->|(?![\s\S]))|<[!?][^>]*>?|<\/?([A-Za-z][\w:.-]*)|&#?\w+;/g;
  const inner = /\s+|\/?>|"[^"]*"?|'[^']*'?|[^\s"'<>=/]+|[=/]/y;
  let pos = 0, m;
  while ((m = outer.exec(code))) {
    if (m.index > pos) emit('', code.slice(pos, m.index));
    pos = outer.lastIndex;
    emit(m[1] ? 't' : m[0].startsWith('<!--') ? 'c' : m[0][0] === '&' ? 'n' : 'm', m[0]);
    if (!m[1]) continue;
    for (let part, value = false; (inner.lastIndex = pos, part = inner.exec(code)?.[0]); ) {
      pos += part.length;
      emit(part.endsWith('>') ? 't' : value || /^["']/.test(part) ? (/^\s/.test(part) ? '' : 's') : /^[\s=/]/.test(part) ? '' : 'a', part);
      if (part.endsWith('>') && !/^["']/.test(part)) break;
      value = part === '=' || (value && /^\s/.test(part));
    }
    const name = m[1].toLowerCase();
    if ((name === 'script' || name === 'style') && m[0][1] !== '/') {
      const close = new RegExp(`</${name}`, 'gi');
      close.lastIndex = pos;
      const end = close.exec(code)?.index ?? code.length;
      tokenize(LANGS[name === 'script' ? 'js' : 'css'], code.slice(pos, end), emit);
      pos = end;
    }
    outer.lastIndex = pos;
  }
  if (pos < code.length) emit('', code.slice(pos));
}

const span = (cls, text) => (cls ? `<span class="hl-${cls}">${escHtml(text)}</span>` : escHtml(text));

function run(code, grammar, emit) {
  const lang = grammar === 'html' ? 'html' : LANGS[grammar];
  let cut = code.length;
  if (cut > MAX_CHARS) cut = code.lastIndexOf('\n', MAX_CHARS) + 1 || MAX_CHARS;
  tokenize(lang, code.slice(0, cut), emit);
  if (cut < code.length) emit('', code.slice(cut));
}

const cache = new Map();
function cached(key, make) {
  if (cache.has(key)) {
    const hit = cache.get(key);
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const value = make();
  cache.set(key, value);
  if (cache.size > 200) cache.delete(cache.keys().next().value);
  return value;
}

/** Escaped HTML for a piece of code. A language we do not know comes back plain. */
export function highlight(code, name) {
  const text = String(code ?? ''), grammar = grammarOf(name);
  if (!text || (grammar !== 'html' && !LANGS[grammar])) return escHtml(text);
  return cached(`${grammar}\n${text}`, () => {
    let out = '';
    try { run(text, grammar, (cls, part) => { out += span(cls, part); }); } catch { return escHtml(text); }
    return out;
  });
}

/** The same, cut into lines, so a comment over five lines keeps its colour on each of them. */
export function highlightLines(code, name) {
  const text = String(code ?? ''), grammar = grammarOf(name);
  if (grammar !== 'html' && !LANGS[grammar]) return text.split('\n').map(escHtml);
  return cached(`${grammar} lines\n${text}`, () => {
    const lines = [''];
    try {
      run(text, grammar, (cls, part) => part.split('\n').forEach((piece, i) => {
        if (i) lines.push('');
        if (piece) lines[lines.length - 1] += span(cls, piece);
      }));
    } catch { return text.split('\n').map(escHtml); }
    return lines;
  });
}

/** Colours the lines of a parsed diff ({ cls, text, file }), reading the old and the new side as whole code. Gives one HTML string or null per line. */
export function highlightDiff(entries) {
  const out = entries.map(() => null);
  let hunk = [];
  const flush = () => {
    const known = hunk.length ? languageOfFile(entries[hunk[0]].file) : '', name = known === 'diff' ? '' : known;
    if (hunk.length) {
      for (const skip of ['add', 'del']) {
        const side = hunk.filter((i) => entries[i].cls !== skip);
        // A hunk can start in the middle of a block comment.
        const opened = /^\s*\*(?:\s|\/|$)/.test(entries[side[0]]?.text.slice(1) ?? '') ? '/*\n' : '';
        const lines = highlightLines(opened + side.map((i) => entries[i].text.slice(1)).join('\n'), name);
        side.forEach((i, n) => {
          const sign = entries[i].text[0] || ' ';
          out[i] = `<span class="diff-sign">${escHtml(sign)}</span>${lines[n + (opened ? 1 : 0)] ?? ''}`;
        });
      }
    }
    hunk = [];
  };
  entries.forEach((e, i) => {
    if (e.cls === 'add' || e.cls === 'del' || (e.cls === 'ctx' && e.line)) hunk.push(i);
    else flush();
  });
  flush();
  return out;
}
