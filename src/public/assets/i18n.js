// The app in your own language. The English text is the key, so the code stays readable and a missing translation
// shows English. The dictionaries are lang/<code>.json; `node scripts/languages.mjs` lists what each one still lacks.
export const LANGUAGES = [
  ['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'], ['ja', '日本語'], ['ko', '한국어'], ['es', 'Español'],
  ['pt-BR', 'Português'], ['fr', 'Français'], ['de', 'Deutsch'], ['ru', 'Русский'], ['tr', 'Türkçe'], ['vi', 'Tiếng Việt'],
];
const STORAGE_KEY = 'ahub_language_v1';
const ATTRIBUTES = ['title', 'aria-label', 'placeholder', 'alt'];
const LITERAL = 'script,style,svg,code,pre,kbd,textarea,[translate="no"]';
// Markup inside a sentence. Such a sentence is translated whole, because the order of words differs.
export const INLINE = new Set(['A', 'B', 'BR', 'CODE', 'EM', 'I', 'KBD', 'SMALL', 'SPAN', 'STRONG']);

let words = {};
let rules = null;
export let language = 'en';

export const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();
const fill = (text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (all, name) => (name in vars ? vars[name] : all)) : text);

/** t('Waiting for {names}', { names }). The values go in as they are: escape them first where the result becomes HTML. */
export const t = (text, vars) => fill(typeof words[text] === 'string' ? words[text] : text, vars);

/** tn(3, '{n} run', '{n} runs'). A language with more plural forms than English has them all in its dictionary. */
export function tn(n, one, many, vars) {
  const forms = words[`${one}|${many}`];
  const text = forms ? forms[rules.select(Number(n))] ?? forms.other : Number(n) === 1 ? one : many;
  return fill(text, { n, ...vars });
}

const MARKS = { ', ': { zh: '，', ja: '、' }, '. ': { zh: '。', ja: '。' } };
/** Translated parts in a row, with the comma or full stop of the language between them. */
export const joined = (parts, by = ', ') => parts.filter(Boolean).join(MARKS[by][language.slice(0, 2)] || by);

/** The saved choice, else the first language of the browser that we have. */
export function pickLanguage(saved, wanted = []) {
  const codes = LANGUAGES.map(([code]) => code);
  if (codes.includes(saved)) return saved;
  for (const want of wanted) {
    const [base, ...rest] = String(want).toLowerCase().split('-');
    if (base === 'zh') return rest.some((part) => ['hant', 'tw', 'hk', 'mo'].includes(part)) ? 'zh-TW' : 'zh-CN';
    const code = codes.find((c) => c.toLowerCase().split('-')[0] === base);
    if (code) return code;
  }
  return 'en';
}

export function useWords(code, dictionary) {
  language = code;
  words = dictionary || {};
  rules = new Intl.PluralRules(code);
}

/** Translates the page as it came from the server, before anything of a room or a person is in it. */
export function translatePage(root) {
  for (const el of root.querySelectorAll(ATTRIBUTES.map((name) => `[${name}]`).join(','))) {
    for (const name of ATTRIBUTES) {
      const key = oneLine(el.getAttribute(name) || '');
      if (typeof words[key] === 'string') el.setAttribute(name, words[key]);
    }
  }
  const walk = (el) => {
    if (el.matches(LITERAL)) return;
    const texts = [...el.childNodes].filter((node) => node.nodeType === 3 && oneLine(node.nodeValue));
    if (texts.length && el.children.length && [...el.children].every((child) => INLINE.has(child.tagName) && !child.hasAttribute('data-icon'))) {
      const key = oneLine(el.innerHTML);
      if (typeof words[key] === 'string') el.innerHTML = words[key];
      return;
    }
    for (const node of texts) {
      const key = oneLine(node.nodeValue);
      if (typeof words[key] === 'string') node.nodeValue = node.nodeValue.replace(/\S[\s\S]*\S|\S/, () => words[key]);
    }
    [...el.children].forEach(walk);
  };
  walk(root);
}

export const savedLanguage = () => { try { return localStorage.getItem(STORAGE_KEY) || ''; } catch { return ''; } };
export function saveLanguage(code) {
  try { if (code) localStorage.setItem(STORAGE_KEY, code); else localStorage.removeItem(STORAGE_KEY); } catch { /* private window */ }
}

// Every other module waits for this, so the first thing they draw is already in the right language.
if (typeof document !== 'undefined' && document.body) {
  const code = pickLanguage(savedLanguage(), navigator.languages);
  if (code !== 'en') {
    const dictionary = await fetch(`/assets/lang/${code}.json`).then((res) => (res.ok ? res.json() : null)).catch(() => null);
    if (dictionary) {
      useWords(code, dictionary);
      document.documentElement.lang = code;
      translatePage(document.body);
    }
  }
}
