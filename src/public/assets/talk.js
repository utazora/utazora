// Talking aloud with your AIs, hands-free: it listens, sends what you said to the AI you named, reads the answer aloud and listens again.
// The words come first, then the conversation (no page needed, so it is tested in Node), then the window.
import { escHtml } from './escape.js';
import { language, LANGUAGES, oneLine, savedLanguage, t } from './i18n.js';
import { renderMarkdown } from './markdown.js';

// ---------------- What people say ----------------

/**
 * `hey` and `call` come before a name, `and` joins two of them, `all` means everyone, `more` asks for the rest, `done` does not want it.
 * `yes`, `no` and `decide` belong to decisions, and those are never taken by voice. `filler` says nothing by itself.
 */
const SAID = {
  en: { hey: 'hey|hi|hello', call: 'ok|okay|yo|so|please|ask|tell', and: 'and|or|plus', all: 'everyone|everybody|all of you|you all', maybeAll: 'all', more: 'go on|continue|keep going|carry on|read on|more|the rest|read the rest', done: 'enough|thanks|thank you', yes: 'yes|yeah|yep|ok|okay|sure|go ahead|do it|you may|you can', no: 'no|nope|cancel|stop|don\'t', decide: 'approve|approved|allow|allowed|accept|accepted|confirm|confirmed|merge|merged|reject|rejected|deny|denied|decline|declined', filler: 'do|it|that|this|them|please|now' },
  de: { hey: 'hey|hallo|hi', call: 'ok|okay|bitte|frag|frage|sag', and: 'und|oder', all: 'an alle|ihr alle|alle zusammen', maybeAll: 'alle', more: 'weiter|mach weiter|lies weiter|mehr|den rest|der rest', done: 'reicht|danke', yes: 'ja|jo|ok|okay|klar|gern|mach das|mach es|du darfst', no: 'nein|nee|abbrechen|stopp|stop', decide: 'genehmigt|genehmigen|genehmige|erlaubt|erlauben|erlaube|freigeben|annehmen|mergen|zusammenführen|ablehnen|abgelehnt|lehne|verbieten', filler: 'mach|das|es|sie|bitte|jetzt' },
  fr: { hey: 'hé|hey|eh|salut|bonjour', call: 'ok|okay|demande à|dis à|demande|dis', and: 'et|ou', all: 'tout le monde|vous tous', maybeAll: 'tous', more: 'continue|continuez|la suite|encore|le reste', done: 'assez|merci', yes: 'oui|ok|okay|d’accord|d\'accord|vas-y|tu peux', no: 'non|annule|annuler|stop', decide: 'approuve|approuver|approuvé|accepte|accepter|autorise|autoriser|fusionne|fusionner|refuse|refuser|refusé', filler: 'fais|le|la|les|ça' },
  es: { hey: 'oye|hola|hey', call: 'ok|okay|vale|pregunta a|pregúntale a|dile a', and: 'y|e|o', all: 'a todos', maybeAll: 'todos', more: 'sigue|continúa|continua|más|el resto|adelante', done: 'basta|gracias', yes: 'sí|si|ok|okay|vale|hazlo|adelante|puedes', no: 'no|cancela|cancelar|para', decide: 'aprueba|aprobar|aprobado|apruébalo|acepta|aceptar|permite|permitir|fusiona|fusionar|rechaza|rechazar|rechazado', filler: 'lo|los|eso' },
  pt: { hey: 'ei|oi|olá|hey', call: 'ok|okay|pergunta ao|pergunte ao|pergunta à|pergunte à|diz ao|diga ao', and: 'e|ou', all: 'pessoal|a todos', maybeAll: 'todos', more: 'continua|continue|mais|o resto|segue', done: 'chega|obrigado|obrigada', yes: 'sim|ok|okay|claro|pode', no: 'não|cancela|cancelar|para', decide: 'aprova|aprovar|aprovado|aceita|aceitar|permite|permitir|mescla|mesclar|rejeita|rejeitar|rejeitado', filler: 'faz|isso' },
  ru: { hey: 'эй|привет', call: 'ок|окей|спроси у|спроси|скажи', and: 'и|или', all: 'всем', maybeAll: 'все', more: 'дальше|продолжай|продолжи|ещё|еще', done: 'хватит|спасибо', yes: 'да|ок|окей|хорошо|можно', no: 'нет|отмена|стоп', decide: 'одобряю|одобрить|одобрено|разрешаю|разрешить|принять|принимаю|объединить|отклонить|отклоняю|запретить', filler: 'сделай|это' },
  tr: { hey: 'hey|merhaba|selam', call: 'tamam|ok', and: 've|veya', all: 'herkes|hepiniz', maybeAll: 'hepsi', more: 'devam|devam et|gerisi|gerisini oku', done: 'yeter|teşekkürler', yes: 'evet|tamam|ok|olur', no: 'hayır|iptal|dur', decide: 'onayla|onaylıyorum|onaylandı|kabul|kabul et|izin ver|birleştir|merge et|reddet|reddedildi', filler: 'yap|bunu' },
  vi: { hey: 'này|ê|chào', call: 'ok|hỏi|bảo', and: 'và|hoặc', all: 'mọi người', maybeAll: 'tất cả', more: 'tiếp|tiếp tục|đọc tiếp|nữa', done: 'đủ rồi|cảm ơn', yes: 'có|vâng|ừ|ok|được|làm đi', no: 'không|hủy|dừng', decide: 'đồng ý|duyệt|chấp nhận|cho phép|hợp nhất|từ chối' },
  zh: { hey: '嘿|喂|你好', call: '请问|請問|请|請|问|問|ok', and: '和|跟|与|與|还有|還有', all: '大家|所有人|各位', more: '继续|繼續|接着说|接著說|往下读|往下讀|还有呢|還有呢', done: '够了|夠了|谢谢|謝謝', yes: '是|是的|对|對|好|好的|好吧|可以|行|ok', no: '不|不是|不行|不要|不用|不用了|取消|停', decide: '批准|同意|允许|允許|接受|合并|合併|拒绝|拒絕', filler: '吧' },
  ja: { hey: 'ねえ|ねぇ|おい|やあ|こんにちは', call: 'ok', and: 'と|や', all: 'みんな|皆さん|みなさん|全員', more: '続けて|つづけて|続き|続きを読んで|もっと', done: 'もういい|結構です|ありがとう', yes: 'はい|うん|いい|いいよ|いいです|オッケー|ok|お願い|お願いします', no: 'いいえ|いや|だめ|やめて|止めて|とめて|いらない|キャンセル|ストップ', decide: '承認|許可|マージ|却下|拒否', filler: 'する|します|して' },
  ko: { hey: '야|저기|안녕|헤이', call: 'ok', and: '와|과|랑|이랑|하고|그리고', all: '여러분|모두들', maybeAll: '모두', more: '계속|계속해|계속해줘|더|이어서', done: '됐어|고마워', yes: '네|예|응|좋아|좋아요|그래|오케이|ok', no: '아니|아니요|안돼|안 돼|취소|그만', decide: '승인|허용|수락|병합|거절|거부', filler: '해|해줘' },
};
const NO_SPACES = /^(?:zh|ja|ko)$/;
const baseOf = (lang) => String(lang || 'en').toLowerCase().split('-')[0];
const quote = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The words of a kind in the language you speak, and in English, because people mix the two. Longest first. */
const saidIn = (lang, ...kinds) => {
  const tables = [...new Set([SAID[baseOf(lang)], SAID.en])].filter(Boolean);
  return [...new Set(tables.flatMap((table) => kinds.flatMap((kind) => (table[kind] || '').split('|'))))].filter(Boolean).sort((a, b) => b.length - a.length);
};
const plain = (text) => oneLine(String(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}'’\s-]/gu, ' '));

/** Is that all they said: "go on", "yes, do it"? */
export function means(text, lang, ...kinds) {
  const said = plain(text);
  if (!said) return false;
  const words = saidIn(lang, ...kinds);
  if (words.includes(said) || (NO_SPACES.test(baseOf(lang)) && words.includes(said.replace(/\s/g, '')))) return true;
  return new RegExp(`^(?:(?:${words.map(quote).join('|')})${NO_SPACES.test(baseOf(lang)) ? '\\s*' : '(?:\\s+|$)'})+$`, 'u').test(said);
}

const APART = '[\\p{Script=Latin}\\p{Script=Cyrillic}]';
/** Does it sound like a decision: it opens with a yes or a no, or "approve", "merge" and the like stand anywhere in it? */
export function decides(text, lang) {
  const said = plain(text), any = (...kinds) => `(?<!${APART})(?:${saidIn(lang, ...kinds).map(quote).join('|')})(?!${APART})`;
  return means(text, lang, 'more') || new RegExp(`^${any('yes', 'no')}|${any('decide')}`, 'u').test(said);
}

/** How names come back from speech recognition. The second list holds everyday words: they count only after "hey", or first and before a comma. */
const HEARD_AS = {
  claude: ['claud|clawd|klaud|klode|clode|クロード|克劳德|克勞德|클로드|клод|клауд', 'cloud|clod|clawed'],
  codex: ['code x|code ex|kodex|codecs|コーデックス|コデックス|코덱스|кодекс', 'code|kodak'],
  gemini: ['gemeni|jemini|jiminy|ジェミニ|제미나이|제미니|джемини|гемини', '双子座|雙子座'],
  grok: ['groq|grock|グロック|그록|грок', 'grog|rock'],
  cursor: ['カーソル|커서|курсор', '光标|光標'],
};
/** Names that are everyday words themselves. "The scrollbar and cursor" calls nobody. */
const EVERYDAY = /^cursor$/;
const SURE = 2, OWN_WORD = 1, MISHEARD = 0;
/** A name ends where its alphabet ends, so "Claudeを" and "클로드야" are heard and "Claudette" is not. */
const edgesOf = (name) => {
  for (const [script, before, after] of [['Han', '', ''], ['Hiragana', '', ''], ['Hangul', '\\p{Script=Hangul}', ''], ['Katakana', '\\p{Script=Katakana}ー', '\\p{Script=Katakana}ー'], ['Cyrillic', '\\p{Script=Cyrillic}', '\\p{Script=Cyrillic}']]) {
    if (new RegExp(`\\p{Script=${script}}`, 'u').test(name)) return [before, after];
  }
  return ['\\p{Script=Latin}\\p{N}_', '\\p{Script=Latin}\\p{N}_'];
};

function namesIn(text, agents) {
  const spellings = new Map(); // the first AI to have a spelling keeps it, and whole names come before parts
  const add = (spelling, id, sure = SURE) => { const key = plain(String(spelling || '').replace(/_/g, ' ')); if (key.length > 1 && !spellings.has(key)) spellings.set(key, { id, sure: EVERYDAY.test(key) ? OWN_WORD : sure }); };
  for (const a of agents) add(a.id, a.id);
  for (const a of agents) add(a.name, a.id);
  const first = (a) => plain(a.id.replace(/[_-]/g, ' ')).split(' ')[0];
  for (const a of agents) {
    if (a.id !== first(a) && agents.some((b) => b !== a && first(b) === first(a))) continue;
    add(first(a), a.id);
    HEARD_AS[first(a)]?.forEach((list, i) => list.split('|').forEach((word) => add(word, a.id, i ? MISHEARD : SURE)));
  }
  const found = [];
  for (const [spelling, who] of spellings) {
    const [before, after] = edgesOf(spelling);
    const at = new RegExp(`(@?)${before ? `(?<![${before}])` : ''}${quote(spelling).replace(/[\s-]+/g, '[\\s._-]*')}${/\p{Script=Katakana}|\p{Script=Hangul}/u.test(spelling) ? '(?:さん|くん|씨|님|야)?' : ''}${after ? `(?![${after}])` : ''}`, 'giu');
    for (const m of text.matchAll(at)) found.push({ ...who, start: m.index, end: m.index + m[0].length, at: Boolean(m[1]) });
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  return found.filter((f, i) => !found.slice(0, i).some((g) => g.end > f.start));
}

/**
 * Who a sentence is for. "Claude, find out why and Codex, test it" calls two AIs; "Claude, what did Codex write?" calls one.
 * Without a name it goes to `last`, the ones you were just talking with.
 */
export function address(text, agents, { lang = 'en', last = [] } = {}) {
  let said = oneLine(text);
  const any = (...kinds) => saidIn(lang, ...kinds).map(quote).join('|') || '(?!)';
  const gap = '[\\s,、，]*', stop = '[.!?;:,、，。！？；：]';
  const lead = new RegExp(`(?:^|${stop})\\s*(?:(?:${any('hey', 'call', 'and')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap})*$`, 'iu');
  const andLead = new RegExp(`(?:^|[^\\p{Script=Latin}\\p{Script=Cyrillic}])(?:${any('and')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap}(?:(?:${any('hey', 'call')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap})*$`, 'iu');
  const joined = new RegExp(`^${gap}(?:(?:${any('and')})${gap})*$`, 'iu');
  const passedOn = new RegExp(`^${gap}(?:(?:${any('hey', 'call')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap})+$`, 'iu'); // "Claude, ask Codex to…" is for Claude
  const onlyLead = new RegExp(`^(?:(?:${any('hey', 'call', 'and')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap})*$`, 'iu');

  const hail = new RegExp(`(?:^|${stop}|\\s)(?:${any('hey')})${gap}$`, 'iu'), next = /^\s*[,:、，：!?？！]/;

  for (const [kind, sure] of [['all', true], ['maybeAll', false]]) {
    const m = new RegExp(`^((?:(?:${any('hey', 'call')})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])${gap})*)(?:${any(kind)})(?![\\p{Script=Latin}\\p{Script=Cyrillic}])(\\s*[,:、，：])?${gap}`, 'iu').exec(said);
    if (m && (sure || m[1] || m[2])) { const rest = said.slice(m[0].length); return { to: ['all'], body: `@all ${rest}`.trim(), nameOnly: !plain(rest), called: true }; }
  }

  const names = namesIn(said, agents);
  let before = 0, wasCalled = false;
  for (const n of names) {
    const between = said.slice(before, n.start), after = said.slice(n.end);
    const isJoined = before > 0 && joined.test(between);
    n.called = !/^['’]s\b/i.test(after) && (n.at || (isJoined ? wasCalled : before > 0 && passedOn.test(between) ? false : lead.test(between) || (wasCalled && andLead.test(between))));
    if (n.called && !n.at && n.sure < SURE && !hail.test(between)) {
      const first = !before && onlyLead.test(between);
      n.called = n.sure === OWN_WORD ? first || isJoined || next.test(after) : !before && !oneLine(between) && next.test(after);
    }
    wasCalled = n.called;
    before = n.end;
  }
  const called = names.filter((n) => n.called);
  if (!called.length) return { to: [...last], body: [...last.map((id) => `@${id}`), said].join(' ').trim(), nameOnly: false, called: false };

  const nameOnly = !plain(names.reduceRight((s, n) => (n.called ? `${s.slice(0, n.start)} ${s.slice(n.end)}` : s), said).replace(new RegExp(`(?<![\\p{L}])(?:${any('hey', 'call', 'and')})(?![\\p{L}])`, 'giu'), ' '));
  for (const n of [...called].reverse()) {
    const left = said.slice(0, n.start), right = said.slice(n.end);
    said = `${left}${/[\p{L}\p{N}]$/u.test(left) ? ' ' : ''}@${n.id}${/^[\p{L}\p{N}]/u.test(right) ? ' ' : ''}${right}`;
  }
  const head = said.slice(0, said.indexOf('@'));
  if (onlyLead.test(head)) said = said.slice(head.length);
  return { to: [...new Set(called.map((n) => n.id))], body: said, nameOnly, called: true };
}

// ---------------- What is read aloud ----------------

const LIMIT = 520;
const IS_WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu;
/** How long a text takes to say. A Chinese sign is a syllable, a Latin letter is not. */
const lengthOf = (text) => text.length + (text.match(WIDE)?.length || 0) * 1.6;
const CODE_FILE = /^(?:`|[^\sA-Z]*[\\/]|[a-z_.-][\w.-]*\.(?:[cm]?[jt]sx?|css|html?|json|md|py|rs|go|java|kt|swift|rb|php|cs?|h|cpp|sh|ya?ml|toml|sql|svg|png|jpe?g|webp|txt|lock|vue)\b)/;
const A_FILE = /(?:[\w.@~-]+[\\/])*[\w@~-][\w.@~-]*\.[a-z][a-z0-9]{0,7}(?::\d+(?:[-:]\d+)?)?|(?:[\w.@~-]+[\\/]){2,}[\w.@~-]*/iy;

function readLine(line, { nameOf, shows }) {
  return line
    .replace(/<!--.*?-->|<\/?[a-z][^>]*>/gi, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, () => { shows.add('picture'); return ' '; })
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1')
    .replace(/https?:\/\/(?:www\.)?([^\s/<>()\]]+)[^\s<>)\]]*/gi, (all, site) => { shows.add('link'); return `${site.replace(/[.,;:]$/, '')}${/[.,;:!?]$/.exec(all)?.[0] || ''}`; })
    .replace(/`+([^`]*)`+/g, (_, code) => {
      A_FILE.lastIndex = 0;
      return A_FILE.exec(code)?.[0] === code ? code : code.replace(/[^\p{L}\p{N}.\s'’-]+/gu, ' ').replace(/(?:^|\s)-+/g, ' ').trim().split(/\s+/).slice(0, 5).join(' ');
    })
    .replace(/(^|[\s(“"'])((?:[\w.@~-]+[\\/])+)([\w@~-][\w.@~-]*\.[a-z][a-z0-9]{0,7})(?::\d+(?:[-:]\d+)?)?/gi, '$1$3')
    .replace(/(\.[a-z][a-z0-9]{0,7}):\d+(?:[-:]\d+)?/gi, '$1')
    .replace(/\*\*|__|~~/g, '')
    .replace(/(^|[^\p{L}\p{N}*])\*([^*\n]+)\*/gu, '$1$2')
    .replace(/(^|[^\p{L}\p{N}_])_([^_\n]+)_(?![\p{L}\p{N}])/gu, '$1$2')
    .replace(/\[\^?\d+\]/g, '')
    .replace(/(^|[^\w@])@([a-z0-9][\w-]*)/gi, (_, lead, id) => lead + nameOf(id.toLowerCase()))
    .replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gi, '')
    .replace(/\p{Extended_Pictographic}|\u200d|\ufe0f/gu, (sign) => (/[\d#*©®™]/.test(sign) ? sign : ''))
    .replace(/\s*(?:→|=>|->|⇒)\s*/g, ', ')
    .replace(/\s*[|•]\s*/g, ', ');
}

/**
 * An answer the way a person would read it to you: sentences only. Code, tables, pictures and lists of files are left out, and `shows` names them once.
 * Every sentence knows whether a paragraph ends with it, so a long answer stops at a sensible point.
 */
export function readable(body, { lang = 'en', nameOf = (id) => id } = {}) {
  let text = String(body ?? '').replace(/\r\n?/g, '\n');
  for (let before = ''; before !== text;) { before = text; text = text.replace(/<!--[\s\S]*?-->/g, ''); }
  const lines = text.split('\n');
  const shows = new Set(), blocks = [];
  let fence = '', open = null, files = [];
  const close = () => { open = null; };
  const settleFiles = () => {
    if (files.length > 2) shows.add('files'); else files.forEach(({ text }) => blocks.push(text));
    files = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/^(?:\s*>\s?)+/, ''), text = line.trim();
    const bars = /^(`{3,}|~{3,})\s*(\w*)/.exec(text);
    if (fence) { if (bars && bars[1].startsWith(fence) && !bars[2]) fence = ''; continue; }
    if (bars && !text.slice(bars[1].length).includes('`')) { fence = bars[1]; shows.add(bars[2] === 'mermaid' ? 'drawing' : 'code'); settleFiles(); close(); continue; }
    if (text.includes('|') && /^\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?$/.test((lines[i + 1] || '').trim()) && (lines[i + 1] || '').includes('-')) {
      shows.add('table');
      while (i < lines.length && lines[i].includes('|')) i++;
      i--; settleFiles(); close(); continue;
    }
    if (!text || /^([-*_])(?:\s*\1){2,}$/.test(text)) { if (text || !/^\s*(?:[-*+]|\d+[.)])\s/.test(lines[i + 1] || '')) settleFiles(); close(); continue; }
    const item = /^(?:[-*+•]|\d{1,3}[.)])\s+(?:\[[ x]\]\s+)?(.*)$/i.exec(text), head = /^#{1,6}\s+(.*?)\s*#*$/.exec(text);
    const words = readLine(item?.[1] ?? head?.[1] ?? text, { nameOf, shows });
    const start = item?.[1].replace(/^[*_\s[]+/, '') || '';
    A_FILE.lastIndex = 0;
    if (CODE_FILE.test(start) && A_FILE.test(start.replace(/^`/, ''))) { files.push({ text: words }); close(); continue; }
    settleFiles();
    if (item || head || open === null) { blocks.push(words); open = head ? null : blocks.length - 1; } else blocks[open] += ` ${words}`;
  }
  settleFiles();
  const segments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(lang, { granularity: 'sentence' }) : null;
  const sentences = [];
  for (const block of blocks) {
    let text = oneLine(block).replace(/\(\s*\)/g, '').replace(/\s+([.,;:!?])/g, '$1').replace(/^[,;:.\s]+/, '').replace(/[,;:\s]+$/, '');
    if (!/[\p{L}\p{N}]/u.test(text)) continue;
    if (!/[.!?。！？…”"»)]$/.test(text)) text += IS_WIDE.test(text.at(-1)) ? '。' : '.';
    const parts = segments ? [...segments.segment(text)].map((s) => s.segment.trim()) : text.match(/[^.!?。！？]+[.!?。！？]*/g).map((s) => s.trim());
    parts.filter((s) => /[\p{L}\p{N}]/u.test(s)).forEach((s, i, all) => sentences.push({ text: s, end: i === all.length - 1 }));
  }
  return { sentences, shows: [...shows] };
}

/** How many sentences to read now. It stops where a paragraph ends, and a short rest is read as well. */
export function readNow(sentences, limit = LIMIT) {
  const total = sentences.reduce((sum, s) => sum + lengthOf(s.text), 0);
  if (total <= limit * 1.3) return sentences.length;
  let sum = 0, fits = 0, paragraph = 0;
  for (const [i, s] of sentences.entries()) {
    sum += lengthOf(s.text);
    if (sum > limit && fits) break;
    fits = i + 1;
    if (s.end && sum >= limit * 0.45) paragraph = fits;
  }
  return paragraph || fits;
}

function showsText(shows) {
  if (!shows.length) return '';
  if (shows.length > 1) return shows.includes('code') ? t('There is code on the screen, and more to see.') : t('There is more to see on the screen.');
  return {
    code: t('There is code on the screen.'), table: t('There is a table on the screen.'), files: t('There is a list of files on the screen.'),
    drawing: t('There is a drawing on the screen.'), picture: t('There is a picture on the screen.'), link: t('There is a link on the screen.'),
  }[shows[0]];
}

/** Long sentences go to the voice in pieces: some voices stop after fifteen seconds. */
export function pieces(text, size = 180) {
  const out = [];
  let rest = text;
  while (lengthOf(rest) > size) {
    const room = Math.max(20, Math.floor(size * (rest.length / lengthOf(rest))));
    const cut = Math.max(...[', ', '; ', ': ', ' – ', '、', '，'].map((sign) => rest.lastIndexOf(sign, room) + (rest.lastIndexOf(sign, room) > 0 ? sign.trimEnd().length : 0)));
    const at = cut > room * 0.4 ? cut : rest.lastIndexOf(' ', room) > 0 ? rest.lastIndexOf(' ', room) : room;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  return rest ? [...out, rest] : out;
}

const JOKE_VOICES = /albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|princess|junior|ralph|fred|kathy|eddy|flo\b|grandma|grandpa|reed|rocko|sandy|shelley/i;
/** The voices for a language, best first. A voice on this device comes before one that sends the text away. */
export function voicesFor(voices, lang) {
  const tag = (v) => String(v.lang || '').replace('_', '-').toLowerCase(), want = lang.toLowerCase();
  const fit = [...voices].filter((v) => baseOf(tag(v)) === baseOf(want) && !JOKE_VOICES.test(v.name || ''));
  const here = fit.filter((v) => v.localService !== false);
  return (here.length ? here : fit).sort((a, b) => (tag(b) === want) - (tag(a) === want));
}

// ---------------- The conversation ----------------

const AFTER_WORDS = 1300, AFTER_GUESS = 2600, AFTER_VOICE = 350, HOLD = 5000;
const NO_ANSWER = 90_000, QUIET = 120_000, QUIET_PHONE = 45_000, AWAY = 120_000;

/** Why an AI will not answer now, from what the message box already knows about it. */
export function whyNoAnswer(r) {
  return r.authPaused ? 'signin' : r.budgetPaused ? 'budget' : r.runnersPaused ? 'paused' : r.blockedInChannel ? 'room' : r.run === false ? 'off' : r.inboxOnly || r.reachState === 'manual' ? 'closed' : '';
}
const NO_ANSWER_TEXT = {
  signin: (name) => t('{name} is not signed in.', { name }), budget: (name) => t('{name} has reached its spending limit.', { name }),
  paused: (name) => t('{name} is paused.', { name }), room: (name) => t('{name} is not in this room.', { name }),
  off: (name) => t('{name} is switched off.', { name }), closed: (name) => t('{name} is not open right now. It reads this later.', { name }),
};

/**
 * One conversation. It hears only while `phase` is "listening": before anything is said aloud the recogniser is thrown away and has ended,
 * and what an old one still reports is ignored. So its own voice can never become a message.
 */
export function createTalk({ Ears, synth = null, Utterance = null, host, show = () => {}, level = () => {}, clock = globalThis, now = () => Date.now(), phone = false, hidden = () => false }) {
  const s = { phase: 'off', why: '', detail: '', channel: '', lang: 'en-US', local: false, to: [], aim: null, speaker: '', heard: '', note: '', answer: null, rest: null, decision: null, ring: 0, canRead: true };
  const ending = new Set(), mine = new Set(), seen = new Set(), told = new Set(), asked = new Map(), runs = new Map(), voiceOf = new Map(), deciding = new Map();
  let ear = null, early = [], queue = [], reading = null, session = 0, turn = 0, words = '', startedAt = 0, firstAt = 0, quietAt = 0, holdUntil = 0, awayAt = 0, shortEnds = 0, lastSaid = '';
  let doneTimer = null, tickTimer = null, wakeEars = null, posting = false, asksMore = false, picked = false;

  const later = (ms) => new Promise((resolve) => clock.setTimeout(resolve, ms));
  const draw = (change) => { Object.assign(s, change); show(snapshot()); };
  const nameOf = (id) => (id === 'all' ? t('Everyone') : host.name(id));
  const waitingFor = () => [...asked].filter(([, a]) => a.open).map(([id]) => id);
  const snapshot = () => ({ ...s, waiting: waitingFor(), working: waitingFor().filter((id) => host.working(id)) });

  // ---- listening

  function closeEars() {
    clock.clearTimeout(doneTimer);
    const rec = ear;
    ear = null; words = '';
    level(0);
    if (rec) try { rec.abort(); } catch { /* it had ended by itself */ }
  }
  /** The microphone really is off. A recogniser that never says so gets a moment. */
  const earsShut = () => (ending.size ? Promise.race([new Promise((resolve) => { wakeEars = resolve; }), later(800)]).then(() => ending.clear()) : Promise.resolve());

  function listen() {
    closeEars();
    if (hidden()) return draw({ phase: 'paused', why: 'away', heard: '' });
    if (s.phase !== 'listening') quietAt = now();
    const rec = new Ears();
    Object.assign(rec, { lang: s.lang, continuous: !phone, interimResults: true, maxAlternatives: 1 });
    if (s.local) rec.processLocally = true;
    rec.onresult = (event) => {
      if (ear !== rec || s.phase !== 'listening') return;
      const parts = Array.from(event.results || [], (r) => ({ text: String(r?.[0]?.transcript || ''), done: r?.isFinal }));
      words = oneLine(parts.map((p) => p.text).join(' '));
      if (!words) return;
      firstAt ||= now();
      quietAt = now(); shortEnds = 0;
      if (phone) level(0.35 + Math.random() * 0.4);
      draw({ heard: words, note: '', detail: '', aim: means(words, s.lang, 'more', 'yes', 'no', 'done', 'filler') ? null : aimOf(host.fix(words)).to });
      clock.clearTimeout(doneTimer);
      doneTimer = clock.setTimeout(finish, parts.every((p) => p.done || !p.text.trim()) ? AFTER_WORDS : AFTER_GUESS);
    };
    rec.onspeechstart = () => { if (ear === rec) { firstAt ||= now(); if (phone) level(0.6); } };
    rec.onspeechend = () => { if (ear === rec && phone) level(0); };
    rec.onerror = (event) => { if (ear === rec && !['no-speech', 'aborted'].includes(event.error)) block(event.error || 'unknown'); };
    rec.onend = () => {
      ending.delete(rec);
      if (!ending.size) { wakeEars?.(); wakeEars = null; }
      if (ear !== rec) return;
      if (words) return finish();
      shortEnds = now() - startedAt < 700 ? shortEnds + 1 : 0;
      if (shortEnds > 4) return block('silent');
      ear = null;
      clock.clearTimeout(doneTimer);
      doneTimer = clock.setTimeout(() => { if (s.phase === 'listening' && !ear) listen(); }, 250);
    };
    ear = rec; startedAt = now(); firstAt = 0;
    draw({ phase: 'listening', why: '', heard: '', aim: null, speaker: '' });
    ending.add(rec);
    try { rec.start(); } catch (err) { ending.delete(rec); return block('unknown', err?.message); }
    next();
  }

  function block(why, detail = '') {
    closeEars();
    draw({ phase: 'blocked', why, detail: String(detail || '') });
  }

  /** The end of our own last sentence, picked up in the first moment: a loudspeaker or headset that plays a little late. */
  function isEcho(text) {
    const heard = plain(text).split(' '), said = plain(lastSaid).split(' ');
    if (!lastSaid || !firstAt || firstAt - startedAt > 1200) return false;
    if (NO_SPACES.test(baseOf(s.lang))) return plain(lastSaid).replace(/\s/g, '').endsWith(plain(text).replace(/\s/g, ''));
    const tail = said.slice(-heard.length - 1);
    return heard.length <= said.length && heard.filter((w) => tail.includes(w)).length >= heard.length * 0.8;
  }

  function finish() {
    const text = words, echo = isEcho(text);
    closeEars();
    lastSaid = '';
    if (echo || !/[\p{L}\p{N}]/u.test(text)) return listen();
    take(host.fix(text));
  }

  // ---- sending

  const aimOf = (text) => address(text, host.agents(), { lang: s.lang, last: s.to });

  function take(text) {
    const wasAsked = asksMore;
    s.heard = text; s.aim = null; asksMore = false;
    if (host.channel() !== s.channel) return end();
    if (s.rest && means(text, s.lang, 'more')) return readOn();
    // "Yes" and "no" are about reading on only right after that question.
    if (s.rest && wasAsked && means(text, s.lang, 'yes', 'more', 'filler')) return readOn();
    if (s.rest && means(text, s.lang, 'done', ...(wasAsked ? ['no', 'filler'] : []))) { s.rest = null; return listen(); }
    const call = aimOf(text);
    const bare = call.to.reduce((b, id) => b.replaceAll(`@${id}`, ' '), call.body);
    const waits = !call.called || call.to[0] === 'all' ? deciding.size > 0 : [...deciding.values()].some((id) => call.to.includes(id));
    if (waits && decides(bare, s.lang)) return tell(t('You decide that on the screen.'));
    if (call.nameOnly) { s.to = call.to; return listen(); }
    if (!call.to.length) return tell(t('Say the name of an AI first.'));
    send(call);
  }

  async function send({ to, body }) {
    const mySession = session, who = host.hears(body);
    early = []; posting = true; picked = false;
    draw({ phase: 'sending', to, rest: null, note: '', detail: '' });
    let seq;
    try { seq = Number(await host.send(s.channel, body)); } catch (err) {
      if (mySession !== session) return;
      posting = false;
      draw({ detail: err?.message || '' });
      return tell(host.keepWords?.(body) ? t('The message did not go out. Your words are in the message box.') : t('The message did not go out.'));
    }
    if (mySession !== session) return;
    posting = false;
    mine.add(seq);
    for (const r of who) if (!r.why) asked.set(r.id, { seq, at: now(), open: true, read: false });
    const cannot = who.filter((r) => r.why).map((r) => NO_ANSWER_TEXT[r.why](nameOf(r.id)));
    if (cannot.length) queue.unshift({ lines: cannot });
    if (s.phase === 'sending') draw({ phase: 'waiting' });
    const missed = early;
    early = [];
    missed.forEach(([type, data]) => event(type, data));
    next();
  }

  // ---- speaking

  /** Something the app itself has to say, before anything else. */
  function tell(line) {
    queue.unshift({ lines: [line] });
    if (s.phase !== 'paused') draw({ phase: 'waiting' });
    next();
  }

  function say(text, who, lang, myTurn) {
    if (!synth || !Utterance || !s.canRead) return Promise.resolve();
    const list = voicesFor(synth.getVoices?.() || [], lang);
    if (!voiceOf.has(who)) voiceOf.set(who, voiceOf.size);
    const n = voiceOf.get(who), voice = list[n % list.length], again = Math.floor(n / Math.max(1, list.length));
    return pieces(text).reduce((before, piece) => before.then(() => (turn !== myTurn ? null : new Promise((resolve) => {
      const u = new Utterance(piece);
      Object.assign(u, { lang: voice?.lang || lang, ...(voice ? { voice } : {}), pitch: [1, 0.8, 1.25, 0.9][again % 4] });
      const guard = clock.setTimeout(() => { if (turn === myTurn) synth.cancel(); resolve(); }, 5000 + lengthOf(piece) * 130); // it never starts later, into an open microphone
      const done = () => { clock.clearTimeout(guard); resolve(); };
      u.onend = done;
      u.onerror = (e) => { if (['synthesis-unavailable', 'language-unavailable', 'voice-unavailable'].includes(e?.error)) s.canRead = false; done(); };
      say.now = u; // a voice that nobody holds on to can stop without a word
      synth.speak(u);
    }))), Promise.resolve());
  }

  async function speak(item) {
    const myTurn = ++turn, app = language, whose = item.id || '';
    closeEars();
    reading = item; asksMore = false;
    draw({ phase: 'speaking', why: '', speaker: whose, ...(item.answer ? { answer: item.answer, ...(picked ? {} : { to: [whose] }), rest: null, note: '', ring: s.ring + (item.from ? 0 : 1) } : {}) });
    await earsShut();
    const until = item.sentences ? (item.from || 0) + readNow(item.sentences.slice(item.from || 0)) : 0;
    for (let i = item.from || 0; i < until; i++) {
      if (turn !== myTurn) return;
      item.from = i;
      lastSaid = item.sentences[i].text;
      await say(lastSaid, whose, s.lang, myTurn);
    }
    if (turn !== myTurn) return;
    const more = item.sentences && until < item.sentences.length;
    if (item.sentences) item.from = until;
    const notes = [...(item.lines || []), !more && showsText(item.shows || []), more && t('There is more. Do you want to hear it?')].filter(Boolean);
    for (const [i, line] of notes.entries()) {
      if (turn !== myTurn) return;
      lastSaid = line;
      asksMore = Boolean(more) && i === notes.length - 1;
      draw({ note: notes.slice(0, i + 1).join(' ') });
      await say(line, whose, app, myTurn);
    }
    item.lines = [];
    await later(AFTER_VOICE);
    if (turn !== myTurn) return;
    reading = null;
    quietAt = now();
    draw({ phase: s.resting ? 'paused' : 'waiting', why: s.resting || '', speaker: '', ...(item.answer ? { rest: more ? item : null } : {}) });
    next();
  }

  /** Stops the voice at once. What it had not said yet stays there for "go on". */
  function hush() {
    turn++;
    const item = reading;
    reading = null;
    try { synth?.cancel(); } catch { /* nothing was speaking */ }
    return item;
  }

  function readOn() {
    const item = s.rest;
    if (!item) return;
    closeEars();
    speak(item);
  }

  /** The next step: read what has arrived, wait for who is still working, or listen. You are never talked over. */
  function next() {
    if (!['listening', 'waiting', 'paused'].includes(s.phase) || (s.phase === 'paused' && !['quiet', 'away'].includes(s.why))) return;
    if (s.phase === 'listening' && (words || now() < holdUntil || (firstAt && now() - firstAt < 3000))) return;
    if (queue.length && !(phone && hidden())) { s.resting = s.phase === 'paused' ? s.why : ''; return speak(queue.shift()); }
    if (s.phase !== 'waiting') return;
    if (waitingFor().length) return draw({});
    listen();
  }

  // ---- what happens in the room

  const isAi = (id) => host.agents().some((a) => a.id === id);
  const once = (key) => !told.has(key) && Boolean(told.add(key));
  const note = (id, line) => { queue.push({ id, lines: [line] }); next(); };

  function event(type, d) {
    if (s.phase === 'off' || !d) return;
    if (posting && /^(?:message|run_)/.test(type)) return void early.push([type, d]);
    HANDLE[type]?.(d);
  }

  const HANDLE = {
    message(d) {
      if (d.channel !== s.channel || seen.has(d.seq) || !isAi(d.sender)) return;
      const meta = d.meta || {}, ask = asked.get(d.sender);
      if (!mine.has(d.reply_to) && !mine.has(meta.trigger_seq) && !(ask?.open && d.seq > ask.seq)) return;
      seen.add(d.seq); mine.add(d.seq);
      if (ask) { ask.read = true; if (meta.managed || !host.working(d.sender)) ask.open = false; }
      if (meta.blind_sealed === true) return next();
      const id = d.sender, name = nameOf(id), failed = meta.status === 'error', limit = failed && meta.limit;
      const answer = { id, seq: d.seq, body: d.body || '' };
      if (failed && !limit && !once(`${id}:${meta.run_id || d.seq}:failed`)) return next();
      if (failed && !limit) {
        queue.push({ id, answer, lines: [meta.error_kind === 'auth' ? t('{name} is not signed in. The room says what to do.', { name }) : t('{name} could not answer. The reason is on the screen.', { name })] });
        return next();
      }
      // The room says the limit in its own words at the end of the message.
      const body = limit ? answer.body.replace(/\*\*[^*]*\*\*\s*$/, '') : answer.body;
      const { sentences, shows } = readable(body, { lang: s.lang, nameOf: (who) => (isAi(who) ? nameOf(who) : who) });
      const lines = [limit && once(`${id}:${ask?.seq}:limit`) && t('{name} has used up its plan for now.', { name }), d.kind === 'proposal' && t('{name} waits for your decision.', { name })].filter(Boolean);
      if (d.kind === 'proposal' && once(`proposal:${d.seq}`)) { deciding.set(`proposal:${d.seq}`, id); showDecision(); }
      queue.push({ id, answer, sentences, shows, lines });
      next();
    },
    run_started({ run }) {
      if (run?.run_id) runs.set(run.run_id, run);
      decided(`hop:${run?.agent}`);
      if (s.phase === 'waiting') draw({});
    },
    run_finished(d) {
      const run = runs.get(d.run_id) || {}, id = d.agent || run.agent, ask = asked.get(id);
      const trigger = d.trigger_seq ?? run.trigger_seq, channel = d.channel || run.channel;
      if (d.fallback_retrying || (channel && channel !== s.channel) || !(mine.has(trigger) || (ask?.open && !trigger))) return;
      const name = nameOf(id);
      if (d.failover_to) {
        asked.delete(id);
        asked.set(d.failover_to, { seq: ask?.seq ?? trigger, at: now(), open: true, read: false });
        mine.add(d.handoff_seq);
        return note(id, t('{name} takes over from {other}.', { name: nameOf(d.failover_to), other: name }));
      }
      if (ask) ask.open = false;
      if (d.message_seq && seen.has(d.message_seq)) return next();
      if (d.limit) return once(`${id}:${ask?.seq}:limit`) ? note(id, t('{name} has used up its plan for now.', { name })) : next();
      if (d.message_seq || ask?.read) return next();
      if (!once(`${id}:${d.run_id}:failed`)) return next();
      note(id, d.status === 'error' ? t('{name} could not answer. The reason is on the screen.', { name })
        : d.status === 'interrupted' ? t('{name} was stopped.', { name }) : t('{name} is done and wrote nothing.', { name }));
    },
    approval_requested({ approval: a }) { if ((runs.get(a?.run_id)?.channel || host.roomOfRun(a?.run_id)) === s.channel) decide(`approval:${a.id}`, a.agent_id); },
    approval_resolved: ({ approval: a }) => decided(`approval:${a?.id}`),
    relay_pending(d) { const r = d.relay || d; if (r.channel === s.channel) decide(`relay:${r.id}`, r.from_agent); },
    relay_resolved: (d) => decided(`relay:${d.relay?.id ?? d.id}`),
    hop_ceiling(d) { if (d.channel === s.channel) decide(`hop:${d.target}`, d.target); },
    computer_approval_updated(d) {
      const a = d.approval || {};
      if (d.action !== 'requested') decided(`desktop:${a.id}`); else if (asked.has(a.agent)) decide(`desktop:${a.id}`, a.agent);
    },
    proposal_decided: (d) => decided(`proposal:${d.message?.seq ?? d.proposal?.seq ?? d.seq}`),
    runner_budget_exceeded(d) {
      const ask = asked.get(d.agent_id);
      if (!ask || !once(`${d.agent_id}:${ask.seq}:budget`)) return;
      note(d.agent_id, NO_ANSWER_TEXT.budget(nameOf(d.agent_id)));
    },
    channel_renamed(d) { if (d.from === s.channel) draw({ channel: d.to }); },
    channel_deleted(d) { if (d.name === s.channel) end(); },
  };

  function decide(key, id) {
    if (!isAi(id) || !once(key)) return;
    deciding.set(key, id);
    showDecision();
    note(id, t('{name} waits for your decision.', { name: nameOf(id) }));
  }
  function decided(key) { if (deciding.delete(key)) showDecision(); }
  function showDecision() { const last = [...deciding].at(-1); draw({ decision: last ? { key: last[0], id: last[1] } : null }); }

  function tick() {
    if (s.phase === 'off') return;
    tickTimer = clock.setTimeout(tick, 1000);
    if (host.channel() !== s.channel) return end();
    for (const [id, a] of asked) {
      if (!a.open) continue;
      if (host.working(id)) a.at = now();
      else if (now() - a.at > NO_ANSWER) { a.open = false; note(id, t('{name} has not answered yet.', { name: nameOf(id) })); }
    }
    if (s.phase === 'listening' && !words && now() - quietAt > (phone ? QUIET_PHONE : QUIET)) return pause('quiet');
    if (s.phase === 'waiting' || (s.phase === 'listening' && queue.length)) next();
  }

  // ---- what you press

  function pause(why = 'you') {
    if (['off', 'paused', 'blocked'].includes(s.phase)) return;
    closeEars();
    const item = hush();
    if (item) queue.unshift(item);
    draw({ phase: 'paused', why, speaker: '', heard: s.phase === 'listening' ? '' : s.heard });
  }

  function resume() {
    if (!['paused', 'blocked'].includes(s.phase)) return;
    shortEnds = 0; holdUntil = 0; s.resting = '';
    draw({ phase: 'waiting', why: '', detail: '' });
    next();
  }

  /** Space, or a press on the sun: always means "now me". */
  function press() {
    if (s.phase === 'paused' || s.phase === 'blocked') return resume();
    if (s.phase === 'listening') return words ? finish() : undefined;
    if (!['speaking', 'waiting'].includes(s.phase)) return;
    const item = hush();
    if (item?.answer && item.sentences) { if (item.from < item.sentences.length) s.rest = item; }
    holdUntil = now() + HOLD;
    s.resting = '';
    listen();
  }

  function end() {
    if (s.phase === 'off') return;
    session++;
    closeEars(); hush();
    clock.clearTimeout(tickTimer);
    queue = []; early = []; posting = false;
    for (const set of [mine, seen, told, asked, runs, deciding]) set.clear();
    draw({ phase: 'off', why: '', detail: '', note: '', to: [], speaker: '', heard: '', answer: null, rest: null, decision: null });
  }

  return {
    start({ lang, local = false, to = [] }) {
      end();
      try { synth?.cancel(); } catch { /* nothing was speaking */ }
      host.agents().forEach((a) => { if (!voiceOf.has(a.id)) voiceOf.set(a.id, voiceOf.size); });
      Object.assign(s, { lang, local, to, channel: host.channel(), canRead: Boolean(synth && Utterance), resting: '' });
      holdUntil = 0; shortEnds = 0; lastSaid = ''; asksMore = false; picked = false;
      tickTimer = clock.setTimeout(tick, 1000);
      listen();
      for (const { key, id } of host.pending?.() || []) decide(key, id);
    },
    event, press, pause, resume, readOn, end, snapshot,
    /** Another tab has the microphone now. */
    taken() { if (s.phase === 'off') return; const item = hush(); if (item) queue.unshift(item); block('tab'); },
    /** You pressed a name: it stays with that AI until you have spoken. */
    talkTo(id) { picked = true; draw({ to: [id] }); },
    /** The tab is hidden or the phone is locked: the microphone goes off. Back soon, it goes on. */
    away() {
      awayAt = now();
      if (s.phase === 'listening' || (phone && s.phase === 'speaking')) pause('away');
    },
    back() { if (s.phase === 'paused' && s.why === 'away' && now() - awayAt < AWAY) resume(); },
  };
}

// ---------------- The window ----------------

const STORE = 'ahub_talk_v1';
const SPOKEN_AS = { en: 'en-US', 'zh-CN': 'zh-CN', 'zh-TW': 'zh-TW', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', 'pt-BR': 'pt-BR', fr: 'fr-FR', de: 'de-DE', ru: 'ru-RU', tr: 'tr-TR', vi: 'vi-VN' };
const regionOf = (code, wanted) => (code.includes('-') ? SPOKEN_AS[code] : wanted.find((w) => w.includes('-') && baseOf(w) === code) || SPOKEN_AS[code]);
/** The language you most likely speak: the one of the app if you picked it, else the one of the browser. */
export const spokenLanguage = () => (savedLanguage() ? regionOf(language, navigator.languages || []) : navigator.language || 'en-US');
const MAKERS = [[/Edg(?:A|iOS)?\//, 'microsoft'], [/Firefox\//, 'firefox'], [/CriOS|FxiOS/, 'apple'], [/OPR\/|SamsungBrowser|YaBrowser|Vivaldi/, 'maker'], [/Chrome\//, 'google'], [/AppleWebKit/, 'apple']];

/**
 * Whether this browser can turn speech into text, and where that happens. On the device itself comes first.
 * `why` is set when it cannot. The desktop window is only used on Windows: on a Mac it may not use the microphone for this, and on Linux it has no speech recognition.
 */
export async function earsFor(win, lang, { desktop = false } = {}) {
  const Ears = win.SpeechRecognition || win.webkitSpeechRecognition, ua = win.navigator.userAgent;
  if (!Ears || (desktop && !/Windows/.test(ua))) return { why: desktop ? 'desktop' : 'browser' };
  if (win.isSecureContext === false) return { why: 'address' };
  const maker = MAKERS.find(([sign]) => sign.test(ua))?.[1] || 'maker';
  if (typeof Ears.available === 'function') {
    for (const tag of new Set([lang, SPOKEN_AS[baseOf(lang)] || lang])) {
      const is = await Promise.race([Promise.resolve().then(() => Ears.available(onDevice(tag))).catch(() => ''), new Promise((resolve) => setTimeout(resolve, 2000))]);
      if (is === 'available') return { Ears, lang: tag, local: true, where: 'device' };
      if (is === 'downloadable' || is === 'downloading') return { Ears, lang: tag, where: 'load', other: maker === 'firefox' ? '' : maker };
    }
  }
  return maker === 'firefox' ? { why: 'language' } : { Ears, lang, where: maker };
}
const onDevice = (tag) => ({ langs: [tag], quality: 'dictation', processLocally: true });

const WHERE_TEXT = {
  device: () => t('Your browser understands speech on this device. The sound does not leave it.'),
  load: () => t('Your browser can understand speech on this device. It loads the language once, and the sound does not leave the device.'),
  google: () => t('Your browser turns speech into text at Google, so the sound of your voice goes there.'),
  microsoft: () => t('Your browser turns speech into text at Microsoft, so the sound of your voice goes there.'),
  apple: () => t('Your browser turns speech into text with Apple, so the sound of your voice can go there.'),
  maker: () => t('Your browser turns speech into text at its maker, so the sound of your voice goes there.'),
};
const CANNOT_TEXT = {
  desktop: () => t('This window cannot turn speech into text. Your browser can.'),
  browser: () => t('This browser cannot turn speech into text. Chrome, Edge and Safari can.'),
  address: () => t('Browsers only allow the microphone on a secure address. Open this room over HTTPS, or on the computer it runs on.'),
  language: () => t('This browser does not understand this language. Choose another one.'),
  empty: () => t('There is no AI in this room yet.'),
};
const BLOCKED_TEXT = {
  'not-allowed': () => t('The microphone is not allowed here. Allow it in the settings of your browser, then go on.'),
  'audio-capture': () => t('No microphone was found.'),
  network: () => t('Your browser cannot reach its speech service right now.'),
  'language-not-supported': () => t('Your browser does not understand this language. Choose another one.'),
  tab: () => t('You are talking in another tab now.'),
};

/** Follows the microphone for the sun, on computers only: a phone gives the microphone to one listener at a time. */
function createMeter(level) {
  let on = 0, stream = null, audio = null;
  const stop = () => {
    on++;
    stream?.getTracks().forEach((track) => track.stop());
    audio?.close().catch(() => {});
    stream = audio = null;
    level(0);
  };
  const start = async () => {
    stop();
    const mine = on;
    try {
      const got = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (mine !== on) return got.getTracks().forEach((track) => track.stop());
      stream = got; audio = new AudioContext();
      const analyser = audio.createAnalyser(), wave = new Float32Array(1024);
      analyser.fftSize = 1024;
      audio.createMediaStreamSource(stream).connect(analyser);
      let smooth = 0;
      const step = () => {
        if (mine !== on) return;
        analyser.getFloatTimeDomainData(wave);
        const loud = Math.min(1, Math.max(0, Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length) - 0.008) * 9);
        smooth += (loud - smooth) * (loud > smooth ? 0.5 : 0.12);
        level(smooth);
        requestAnimationFrame(step);
      };
      step();
    } catch { /* it still listens, the sun only stands still */ }
  };
  return { start, stop };
}

export function bindTalk(host) {
  const $ = (id) => document.getElementById(id), dlg = $('talkDialog'), sun = $('talkSun');
  const ua = navigator.userAgent, phone = /Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  const synth = window.speechSynthesis || null, Utterance = window.SpeechSynthesisUtterance || null;
  let talk = null, asking = 0, ring = 0, lastPhase = 'off', letGo = null, awake = null, withWhom = [], online = false;

  const kept = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
  const keep = (change) => { try { localStorage.setItem(STORE, JSON.stringify({ ...kept(), ...change })); } catch { /* asked again next time */ } };
  const setText = (id, text) => { const el = $(id); if (el.textContent !== text) el.textContent = text; };
  const setHtml = (el, html) => { if (el.dataset.key === html) return; el.dataset.key = html; el.innerHTML = html; };
  const list = (ids) => new Intl.ListFormat(language).format(ids.map(host.name));
  const sunLevel = (n) => sun.style.setProperty('--voice', n.toFixed(2));
  const meter = phone || !navigator.mediaDevices?.getUserMedia ? { start() {}, stop() {} } : createMeter(sunLevel);

  const chosenLang = () => kept().lang || regionOf(language, navigator.languages);
  function fillLanguages() {
    const wanted = navigator.languages.filter((w) => w.includes('-'));
    const options = new Map(LANGUAGES.map(([code, name]) => [regionOf(code, wanted), name]));
    for (const tag of [...wanted, chosenLang()]) if (!options.has(tag)) { try { options.set(tag, new Intl.DisplayNames([tag], { type: 'language' }).of(tag)); } catch { /* not a language */ } }
    $('talkLang').innerHTML = [...options].map(([tag, name]) => `<option value="${escHtml(tag)}">${escHtml(name)}</option>`).join('');
    $('talkLang').value = chosenLang();
  }

  // ---- what you see

  function stateText(s) {
    if (s.phase === 'listening') return t('Listening to you');
    if (s.phase === 'sending') return t('Sending');
    if (s.phase === 'speaking') return s.speaker ? t('{name} is speaking', { name: host.name(s.speaker) }) : t('One moment');
    if (s.phase === 'blocked') return (BLOCKED_TEXT[s.why === 'service-not-allowed' ? 'not-allowed' : s.why] || (() => t('Your browser stopped listening.')))();
    if (s.phase === 'paused') return s.why === 'away' ? t('Paused while you were away') : s.why === 'quiet' ? t('Paused, because nobody spoke') : t('Paused');
    if (!s.waiting.length) return t('One moment');
    if (s.waiting.length > 1) return t('Waiting for {names}', { names: list(s.waiting) });
    return s.working.length ? t('{name} is working', { name: host.name(s.waiting[0]) }) : t('Waiting for {name}', { name: host.name(s.waiting[0]) });
  }
  const hint = (s) => (!s.to.length ? t('Say the name of an AI, then what you need') : s.to[0] === 'all' ? t('Say something to everyone') : t('Say something to {names}', { names: list(s.to) }));

  function draw(s) {
    if (s.phase !== lastPhase) {
      if (s.phase === 'listening') meter.start(); else if (lastPhase === 'listening') meter.stop();
      if (['off', 'paused', 'blocked'].includes(s.phase)) sleep(); else stayAwake();
      lastPhase = s.phase;
    }
    if (s.phase === 'off') { if (dlg.open && dlg.dataset.view === 'talk') dlg.close(); return; }
    if (s.phase === 'blocked' && s.why === 'network' && host.desktop) return cannot('desktop');
    dlg.dataset.phase = s.phase;
    withWhom = s.to;
    setText('talkRoom', `#${host.label(s.channel)}`);
    const to = s.aim || s.to;
    setHtml($('talkWho'), host.agents().filter(({ id }, i) => i < 8 || to.includes(id) || s.speaker === id).map(({ id }) => `<button type="button" class="talk-ai ${host.hue(id)}" data-talk-to="${escHtml(id)}">${host.badge(id)}<span>${escHtml(host.name(id))}</span></button>`).join(''));
    for (const el of $('talkWho').children) {
      const id = el.dataset.talkTo;
      el.setAttribute('aria-pressed', String(to.includes(id) || to[0] === 'all'));
      el.classList.toggle('is-speaking', s.speaker === id);
      el.classList.toggle('is-working', s.working.includes(id));
    }
    setText('talkState', stateText(s));
    const quiet = s.phase === 'listening' && !s.heard;
    // Long sentences show what you said last.
    setText('talkHeard', quiet ? hint(s) : s.phase === 'listening' && s.heard.length > 150 ? `… ${s.heard.slice(-140).replace(/^\S*\s/, '')}` : s.heard);
    $('talkHeard').classList.toggle('is-hint', quiet);
    setText('talkNote', [s.note, s.detail, !s.canRead && s.answer && t('This browser cannot read aloud.')].filter(Boolean).join(' '));
    $('talkNeeds').hidden = !s.decision;
    if (s.decision) setText('talkNeedsText', t('{name} waits for your decision.', { name: host.name(s.decision.id) }));
    if (s.decision && s.note === $('talkNeedsText').textContent) setText('talkNote', '');
    // The answer names its writer only when the row above shows somebody else.
    const by = s.answer && s.to.join() !== s.answer.id ? `<div class="talk-by ${host.hue(s.answer.id)}">${host.badge(s.answer.id)}<strong>${escHtml(host.name(s.answer.id))}</strong></div>` : '';
    setHtml($('talkAnswer'), s.answer ? `${by}<div class="msg-body">${renderMarkdown(s.answer.body)}</div>` : '');
    $('talkMore').hidden = !s.rest || s.phase === 'speaking';
    setText('talkPause', ['paused', 'blocked'].includes(s.phase) ? t('Go on') : t('Pause'));
    sun.setAttribute('aria-label', { listening: t('Send now'), speaking: t('Interrupt'), waiting: t('Talk now') }[s.phase] || t('Go on'));
    if (s.ring !== ring) {
      ring = s.ring;
      $('talkAnswer').scrollTop = 0;
      sun.classList.remove('is-calling');
      requestAnimationFrame(() => { if (ring) sun.classList.add('is-calling'); });
    }
  }

  /** The question before the first use, and the plain word when it does not work here. */
  function ask(text, yes, other = null) {
    dlg.dataset.view = 'ask';
    dlg.dataset.phase = 'ask';
    setText('talkRoom', `#${host.label(host.channel())}`);
    setText('talkAsk', text);
    for (const [id, button] of [['talkYes', yes], ['talkOther', other]]) {
      $(id).hidden = !button;
      $(id).disabled = false;
      if (button) { setText(id, button[0]); $(id).onclick = button[1]; }
    }
    sun.disabled = !yes;
    sun.setAttribute('aria-label', yes ? yes[0] : text);
    $(yes ? 'talkYes' : 'talkClose').focus();
  }
  /** Ends the talk and keeps the window. */
  function hangUp() { dlg.dataset.view = 'ask'; talk?.end(); }
  function cannot(why) {
    hangUp();
    ask(CANNOT_TEXT[why](), why === 'desktop' ? [t('Open this room in the browser'), openBrowser] : null);
  }
  async function openBrowser() {
    $('talkYes').disabled = true;
    try { await host.openInBrowser(); dlg.close(); } catch (err) { setText('talkAsk', err.message); $('talkYes').disabled = false; }
  }

  // ---- starting and ending

  /** A phone only speaks after a press, so the press says nothing once. */
  const wakeVoice = () => { if (phone && synth && Utterance) try { synth.speak(new Utterance('')); } catch { /* it reads on the screen */ } };

  /** A browser fills its list of voices a moment after the first question for it. */
  async function readsOnline(lang) {
    if (!synth) return false;
    if (!synth.getVoices().length) await new Promise((resolve) => { synth.addEventListener('voiceschanged', resolve, { once: true }); setTimeout(resolve, 800); });
    return voicesFor(synth.getVoices(), lang)[0]?.localService === false;
  }

  async function begin(pressed = true) {
    const mine = ++asking;
    if (!host.agents().length) return cannot('empty');
    const got = await earsFor(window, chosenLang(), { desktop: host.desktop });
    online = await readsOnline(chosenLang());
    if (mine !== asking || !dlg.open) return;
    if (got.why) return cannot(got.why);
    const { told, voice } = kept(), known = pressed && (voice || !online);
    if (got.where === 'load') {
      if (known && told && told !== 'device' && got.other) return start({ ...got, where: told });
      const tag = $('talkLang').selectedOptions[0]?.textContent || got.lang;
      return ask(about('load'), [t('Load {language}', { language: tag }), () => load(got)], withoutIt(got));
    }
    if (known && (told === got.where || (told && got.where === 'device'))) return start(got);
    ask(about(got.where), [t('Start talking'), () => start(got)]);
  }

  const about = (where) => [WHERE_TEXT[where](), online && t('The voice that reads the answers is an online one, so their text goes to its maker.')].filter(Boolean).join(' ');
  const withoutIt = (got) => got.other && [t('Talk without it'), () => ask(about(got.other), [t('Start talking'), () => start({ ...got, where: got.other })])];

  async function load(got) {
    const mine = asking;
    $('talkYes').disabled = true;
    setText('talkAsk', t('Your browser is loading the language.'));
    const ok = await Promise.resolve().then(() => got.Ears.install(onDevice(got.lang))).catch(() => false);
    if (mine !== asking || !dlg.open) return;
    if (ok) return start({ ...got, where: 'device', local: true });
    ask(t('The language could not be loaded.'), [t('Try again'), () => load(got)], withoutIt(got));
  }

  function start({ Ears, lang, local = false, where }) {
    hangUp();
    wakeVoice();
    host.quiet();
    keep({ told: where, ...(online ? { voice: true } : {}) });
    dlg.dataset.view = 'talk';
    dlg.dataset.painted = '1';
    sun.disabled = false;
    ring = 0;
    talk = createTalk({ Ears, synth, Utterance, host, show: draw, level: phone ? sunLevel : undefined, phone, hidden: () => document.hidden });
    holdTab();
    talk.start({ lang, local, to: withWhom.length ? withWhom : host.lastWith() });
    sun.focus({ preventScroll: true });
  }

  /** One tab listens. The one you pressed last takes it. */
  function holdTab() {
    letGo?.();
    if (!navigator.locks) return;
    const mine = talk;
    navigator.locks.request('ahub-talk', { steal: true }, () => new Promise((resolve) => { letGo = resolve; })).catch((err) => {
      if (err?.name === 'AbortError' && mine === talk) { letGo = null; talk.taken(); }
    });
  }

  function goOn() { if (talk.snapshot().why === 'tab') holdTab(); talk.resume(); }
  const isResting = () => ['paused', 'blocked'].includes(talk.snapshot().phase);

  async function stayAwake() {
    if (!phone || awake || !navigator.wakeLock) return;
    awake = 'asked';
    const lock = await navigator.wakeLock.request('screen').catch(() => null);
    if (awake !== 'asked') return lock?.release();
    awake = lock;
    lock?.addEventListener('release', () => { if (awake === lock) awake = null; });
  }
  function sleep() { const lock = awake; awake = null; lock?.release?.(); }

  /** Opened by an address and not by a press, it always asks first: a link must not switch the microphone on. */
  function open({ pressed = true } = {}) {
    if (dlg.open) return;
    fillLanguages();
    withWhom = [];
    delete dlg.dataset.painted;
    dlg.dataset.view = 'ask'; dlg.dataset.phase = 'ask';
    setText('talkAsk', ''); $('talkYes').hidden = $('talkOther').hidden = true;
    sun.disabled = true;
    dlg.showModal();
    begin(pressed);
  }

  dlg.addEventListener('close', () => { asking++; talk?.end(); letGo?.(); letGo = null; meter.stop(); sleep(); });
  const pressSun = () => { if (dlg.dataset.view !== 'talk') $('talkYes').click(); else if (isResting()) goOn(); else talk.press(); };
  sun.addEventListener('click', pressSun);
  $('talkPause').addEventListener('click', () => { if (isResting()) goOn(); else talk.pause(); });
  $('talkMore').addEventListener('click', () => { talk.readOn(); sun.focus({ preventScroll: true }); }); // the button goes away
  $('talkEnd').addEventListener('click', () => dlg.close());
  $('talkAnswer').addEventListener('click', (e) => { if (e.target.closest('[data-open-file]')) dlg.close(); }); // the file opens in the room
  $('talkClose').addEventListener('click', () => dlg.close());
  $('talkWho').addEventListener('click', (e) => { const id = e.target.closest('[data-talk-to]')?.dataset.talkTo; if (id) talk.talkTo(id); });
  $('talkLang').addEventListener('change', (e) => { keep({ lang: e.target.value }); hangUp(); begin(); });
  // You decide in the inbox, which opens on top. Closed, the talk goes on. A press there that leads into the room ends it.
  $('talkShow').addEventListener('click', () => {
    const wasResting = isResting();
    talk.pause();
    const box = host.openDecisions();
    let press = null;
    const notice = (e) => { press = { at: performance.now(), stays: e.target === box || Boolean(e.target.closest('[id^="close"]')) }; };
    box.addEventListener('click', notice, true);
    box.addEventListener('close', () => {
      box.removeEventListener('click', notice, true);
      if (press && !press.stays && performance.now() - press.at < 250) dlg.close(); else if (dlg.open && !wasResting) goOn();
    }, { once: true });
  });
  // After a press with the mouse the keys belong to the sun again, so Space always interrupts.
  dlg.addEventListener('click', (e) => { if (e.detail && dlg.dataset.view === 'talk' && !e.target.closest('select, a, summary')) sun.focus({ preventScroll: true }); });
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || !dlg.open || dlg.dataset.view !== 'talk' || e.target.closest?.('button, select, a, summary') || document.querySelector('dialog[open]:not(#talkDialog)')) return;
    e.preventDefault();
    if (!e.repeat) pressSun();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) talk?.away(); else talk?.back(); });
  window.addEventListener('pagehide', () => talk?.end());

  return {
    open, isOpen: () => dlg.open, toggle: () => (dlg.open ? dlg.close() : open()),
    /** The live events of the room, from the same stream as everything else. */
    listen(es) {
      for (const type of ['message', 'run_started', 'run_finished', 'approval_requested', 'approval_resolved', 'relay_pending', 'relay_resolved', 'hop_ceiling', 'computer_approval_updated', 'proposal_decided', 'runner_budget_exceeded', 'channel_renamed', 'channel_deleted']) {
        es.addEventListener(type, (ev) => { if (talk) { let data = null; try { data = JSON.parse(ev.data); } catch { return; } talk.event(type, data); } });
      }
    },
  };
}
