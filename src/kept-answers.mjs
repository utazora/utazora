// Answer it once: what the owner answered stays with the project, and an AI gets that answer before it asks the same again.
// The AI decides whether an old answer still fits. Nothing here answers for the owner without saying from when it is.
import { redactSecrets } from './public/assets/redact.js';

export const ANSWER_TAG = 'answer';
const PER_TURN = 6;
const PER_QUESTION = 2;

const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (v, max) => str(v).replace(/\s+/g, ' ').trim().slice(0, max);

// An answer about one moment says nothing about the next: a yes, a step that cannot be taken back, "what now?".
const END = String.raw`(?=$|[\s,.!:;，。！、—-])`;
const NO = new RegExp(`^(?:n|no|nope|nah|nein|non|não|нет|hayır|không|いいえ|아니요|아니오|否|不|不是)${END}[\\s,.!:;，。！、—-]*`, 'iu');
const BARE = new RegExp(`^(?:y|yes|yeah|yup|yep|ok(?:ay)?|sure|fine|right|correct|exactly|definitely|absolutely|of course|sounds good|please(?: do)?|don['’]t|skip|cancel|stop|continue|go(?: ahead| on)?|do it|ja|klar|gerne?|genau|natürlich|weiter|sí|si|claro|vale|oui|d['’]accord|sim|да|конечно|давай|хорошо|evet|tamam|có|はい|お願いします|네|예|是|是的|好|好的|可以)${END}`, 'iu');
/** A question that a yes or a no answers. One that names a choice ("or") is none. */
const YES_NO = new RegExp(String.raw`^[¿\s]*(?:(?:so|and|also|ok|okay|then),? )?(?:should|shall|can|could|may|might|must|will|would|do|does|did|is|are|am|was|were|has|have|want|ok(?:ay)? (?:if|to)|soll\p{L}*|darf|dürfen|kann|können|ist|sind|hat|haben|wird|werden|möcht\p{L}*|willst|wollen|debo|debería|puedo|quieres|dois-je|puis-je|veux-tu|est-ce|devo|posso|quer)(?!\p{L})`, 'iu');
const CHOICE = /(?<!\p{L})(?:or(?! not)|oder(?! nicht)|o|ou|или|ya da|hay)(?!\p{L})|还是|還是|それとも|아니면/iu;
const ONE_TIME = new RegExp(`(?<!\\p{L})(?:${[
  String.raw`delet\p{L}*|remov\p{L}*|drop(?!-|\s?down)|truncat\p{L}*|prun\p{L}*|purg\p{L}*|destroy\p{L}*|clean(?:ed|ing)? (?:up|out)|uninstall\p{L}*|migrat\p{L}*|launch\p{L}*|kill\p{L}*|trash\p{L}*|get rid|transfer\p{L}*|withdraw\p{L}*|donat\p{L}*|subscrib\p{L}*|tweet\p{L}*|restart\p{L}*|go live|(?:app|play) store|make (?:it|this|them) public|apply (?:it|this|them|to)|run (?:it|this|them)|visa|mastercard|iban|card ending|eras\p{L}*|wipe|overwrit\p{L}*|reset|revert|roll ?back|force|publish\p{L}*|deploy\p{L}*|releas\p{L}*|ship|send|post it|pay|buy|purchas\p{L}*|refund|charge|merg\p{L}*|push(?! notif)`,
  String.raw`commit(?! (?:style|message|format|prefix|convention))|approv\p{L}*|(?<!from )now|today|tonight|this time|this once|for the moment`,
  String.raw`(?:ge)?lösch\p{L}*|entfern\p{L}*|überschreib\p{L}*|veröffentlich\p{L}*|bezahl\p{L}*|kaufen|weiter|jetzt|heute|nächst\p{L}*|zuerst|passwor\p{L}*`,
  String.raw`borr\p{L}+|elimin\p{L}*|publicar|enviar|pagar|comprar|ahora|hoy|siguiente|primero|contraseña`,
  String.raw`supprim\p{L}*|effac\p{L}*|publier|envoyer|payer|acheter|maintenant|ensuite|suivante?|d'abord|mot de passe`,
  String.raw`apagar|excluir|remover|agora|hoje|próxim\p{L}*|primeiro|senha`,
  String.raw`sil(?:eyim|elim|mek|insin)|yayınla\p{L}*|gönder\p{L}*|öde(?:me|yeyim)?|satın|şimdi|bugün|sonraki|önce|parola`,
  String.raw`xóa|xoá|đăng|gửi|thanh toán|mua|bây giờ|hôm nay|tiếp theo|mật khẩu`,
  String.raw`удал\p{L}*|опублик\p{L}*|отправ\p{L}*|оплат\p{L}*|купи\p{L}*|сейчас|сегодня|дальше|следующ\p{L}*|сначала|парол\p{L}*`,
].join('|')})(?!\\p{L})|${[
  '删除|刪除|覆盖|覆蓋|发布|發布|發佈|发送|發送|支付|付款|购买|購買|现在|現在|今天|接下来|接下來|下一步|密码|密碼',
  '削除|公開|送信|支払|購入|今日|次に|次は|パスワード',
  '삭제|게시|배포|전송|결제|구매|지금|오늘|다음|비밀번호',
].join('|')}`, 'iu');
/** Only in the question: "the password" asks for one, "first" there is about the next step. "Mobile first" is an answer that holds. */
const ASKS_ONCE = new RegExp(`(?<!\\p{L})(?:${[
  String.raw`proceed|continue|passwords?|tokens?|secrets?|next(?!\.?js)|first|again|broken|fail(?:ing|ed)|uncommitted|affected`,
  String.raw`(?:this|these|those) (?:change|fix|pr|pull request|commit|branch|bug|error|issue|task|test|file|page)s?|(?:pull request|pr|commit|issue) (?:title|message|name|description) (?:be|say|read)`,
  String.raw`(?:welche\p{L}?|quel(?:le)?s?|qué|cuál|qual|hangi) (?:branch|option|task|ticket|issue|bug|error)`,
  String.raw`arbeiten|ansatz|ansätze|aufgabe\p{L}*|fehler|beheben|variante|vorschlag|anfangen|beginnen|trabajar|enfoque|tarea|opción|arreglar|empezar|travailler|approche|tâche|corriger|commencer|trabalhar|abordagem|tarefa|opção|corrigir|começar`,
  String.raw`çalış\p{L}*|yaklaşım\p{L}*|görev\p{L}*|seçenek\p{L}*|hata\p{L}*|düzelt\p{L}*|başla\p{L}*|làm việc|cách tiếp cận|nhiệm vụ|phương án|lỗi|bắt đầu|работать|подход\p{L}*|задач\p{L}*|вариант\p{L}*|ошибк\p{L}*|исправ\p{L}*|начать|ветк\p{L}*`,
].join('|')})(?!\\p{L})|方案|任务|任務|选项|選項|错误|錯誤|修复|修復|开始|開始|アプローチ|タスク|選択肢|エラー|修正|作業|始め|접근|작업|옵션|오류|수정|시작`, 'iu');
/** What says nothing about the project. "Which approach do you prefer?" can be about anything, so its answer fits no other question. */
const VAGUE = new Set(('approach option way solution variant alternative choice choose pick idea proposal suggestion plan task issue ticket item thing job todo branch file page part piece section step point start begin go work fix bug error problem failure wrong went see saw ' +
  'handle resolve deal change scope look time version design screenshot one two three four second third last left right middle instead better best happen done finish answer question').split(' '));
const VAGUE_ANSWER = /^(?:the |der |die |das |el |la |le |o |a )?(?:(?:option|variante?|choice|plan|approach|ansatz|design|version|opción|opção|вариант|方案|选项)\s*(?:[a-h]|\d{1,2}|one|two|three)|[a-h]|#\d+|(?:first|second|third|last|left|right|middle|other|erste|zweite|dritte|letzte|linke|rechte|mittlere)n?(?: one| option| variante?)?|both|either|neither|all(?: of (?:them|it|these))?|none|beide|alle|keine)$/iu;

const COMMON = new Set(("about also am an and any are as ask at be been but by can can't could did do does doesn't don't each for from get go had has have he how if in into is isn't it its kept keep let like located make many me more most much my need of on one onto or our out over placed please prefer put save saved shall should so some store stored take than thank thanks that the their them then there these they this those through to too under up us use used using very want was way we were what when where which while who why will with won't would you your " +
  'bitte danke gracias merci obrigado').split(' '));
/** One of these on one side only makes two questions different, however much else is the same. */
const CASES = new Set('test testing staging production prod produktion dev development min max minimum maximum old new alt neu light dark hell dunkel mobile desktop public private internal external client server frontend backend windows mac macos linux android ios input output read write'.split(' '));
const NOT = /(?<!\p{L})(?:not|no|never|without|nicht|kein\p{L}*|nie|nunca|sin|ne|pas|sans|não|sem|не|без|değil|không)(?!\p{L})|n['’]t(?!\p{L})|不|没|沒|ない|않|안 /iu;
const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const wordsOf = (text) => [...words.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);
/** The words that carry a question, without their ending, so "tests" meets "test". "App A" keeps its A. */
const keywords = (text) => new Set(wordsOf(text)
  .filter((w, i) => (i && w === 'A') || /\d/.test(w) || (/[\u0250-\uffff]/.test(w) ? w.length > 1 : !COMMON.has(w.toLowerCase()) && !/^[ai]$/i.test(w)))
  .map((w) => w.toLowerCase()).map((w) => (/^[a-z]{4,}s$/.test(w) ? w.slice(0, -1) : w)));

const aboutSomething = (words) => [...words].some((w) => !VAGUE.has(w));

/** What the picked options stand for: "Option B" means nothing to the next AI, "Option B (No cache)" does. */
function meaning(options, answer) {
  const picked = (Array.isArray(options) ? options : []).filter((o) => o?.label && oneLine(o.description, 300) && `, ${answer.replaceAll('. ', ', ')}, `.includes(`, ${oneLine(o.label, 400)}, `));
  return picked.map((o) => (picked.length > 1 ? `${oneLine(o.label, 400)}: ` : '') + oneLine(o.description, 300)).join('; ');
}

/** Whether an answer says something that holds beyond this moment. "No, use SQLite" does: it says more than no. `means` is what the picked option stands for. */
export function worthKeeping(question, answer, means = '') {
  const says = NO.test(answer) ? answer.replace(NO, '') : BARE.test(answer) ? '' : answer;
  if (VAGUE_ANSWER.test(answer.trim().replace(/[.!]$/, '')) && (!means || ONE_TIME.test(means))) return false;
  return aboutSomething(keywords(question)) && says !== '' && (says === answer || keywords(says).size > 0)
    && (says !== answer || !YES_NO.test(question) || CHOICE.test(question)) && ![question, answer].some((s) => ONE_TIME.test(s)) && !ASKS_ONCE.test(question);
}

/** From 0 to 1: how much two questions ask the same. 0 when each names something the other does not: staging is not production, app A is not app B. */
export function likeness(a, b) {
  const [x, y] = [keywords(a), keywords(b)];
  const [few, many] = x.size <= y.size ? [x, y] : [y, x];
  if (!aboutSomething(few) || NOT.test(a) !== NOT.test(b)) return 0;
  const [here, there] = [[...few].filter((w) => !many.has(w)), [...many].filter((w) => !few.has(w))];
  // Asking once too often costs a moment. The answer about the button is wrong for the title.
  if (here.length || there.some((w) => CASES.has(w) || /\d/.test(w))) return 0;
  return few.size > 1 || many.size < 4 ? few.size / many.size : 0;
}
/** The same question word for word, whoever asks it: "the welcome mail" is not "the invoice mail", and "CI" is not "we". */
const asked = (q) => wordsOf(q).map((w) => w.toLowerCase()).filter((w) => !['i', 'we', 'you', 'the'].includes(w)).join(' ');
const same = (a, b) => asked(a) === asked(b);

/** @returns {{ id, at, question, answer } | null} */
export function readAnswer(note) {
  const [, question, answer] = /^Question: ([^\n]*)\nAnswer: ([\s\S]*)$/.exec(str(note?.content)) || [];
  return question ? { id: note.id, at: note.created_at, question, answer } : null;
}

const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const line = (a) => `- "${a.question}" The owner's answer on ${day(a.at)}: ${a.answer}`;

export function createKeptAnswers({ db, owner, changed = () => {} }) {
  const recall = (more) => db.recallMemory({ limit: 200, answers: true, ...more }).map(readAnswer).filter(Boolean);
  const textOf = (q) => oneLine(q?.question || q?.prompt || q?.header, 400);
  const alike = (question, list) => {
    const [exact] = list.filter((a) => same(question, a.question));
    return exact ? [exact] : list.map((a) => ({ ...a, score: likeness(question, a.question) })).filter((a) => a.score > 0).sort((a, b) => b.score - a.score || b.id - a.id);
  };

  return {
    /**
     * Keeps what the owner answered, and lets go of the older answer to the same question, also when the new one is not kept.
     * `given(q, i)` is the answer to one question. `handed` holds the older answers that did not settle it.
     */
    keep({ questions, given, project_dir, handed = null }) {
      const kept = [];
      let gone = 0;
      if (!project_dir || !Array.isArray(questions)) return kept;
      for (const [i, q] of questions.entries()) {
        const question = textOf(q), answer = oneLine(given(q, i), 1000);
        if (q?.isSecret || !question || !answer) continue;
        const means = meaning(q.options, answer), all = recall({ project_dir }), [before] = all.filter((a) => same(question, a.question));
        try {
          if (worthKeeping(question, answer, means)) {
            kept.push(db.saveMemory({
              agent_id: owner, scope: 'project', project_dir, content: `Question: ${question}\nAnswer: ${answer}${means && ` (${means})`}`, tags: [ANSWER_TAG], source: `owner:${owner}`,
              supersedes_id: before?.id ?? null,
            }).id);
            continue;
          }
        } catch { /* it looks like a key: that is never kept */ }
        for (const a of all.filter((one) => one === before || (handed?.has(one.id) && likeness(question, one.question) > 0))) { db.archiveMemoryNote(a.id); gone += 1; }
      }
      if (kept.length || gone) changed(kept);
      return kept;
    },

    /** "Only this time": the answer goes, and the one it had replaced counts again. */
    undo(ids) {
      for (const id of ids) {
        const note = db.getMemoryNote(id);
        if (!readAnswer(note) || !note.tags?.includes(ANSWER_TAG)) continue;
        db.deleteMemoryNote(id);
        if (note.supersedes_id) db.archiveMemoryNote(note.supersedes_id, false);
      }
      changed([]);
    },

    /** The answers that go along with a message: the ones that fit it first, then the newest. */
    forTurn({ project_dir, text }) {
      const all = recall({ project_dir });
      const wanted = keywords(str(text).slice(0, 4000));
      const hits = (a) => [...keywords(a.question)].filter((w) => wanted.has(w)).length;
      const list = all.map((a) => ({ ...a, hits: hits(a) })).sort((a, b) => b.hits - a.hits || b.id - a.id).slice(0, PER_TURN);
      db.touchMemoryNotes(list.map((a) => a.id));
      return {
        ids: list.map((a) => a.id),
        text: list.length ? `The owner already answered these questions in this project. Take each answer as if it had just been given: do not ask again, do the whole task with it, and say in a few words which answer you used. Ask only about what it does not cover, or before a step that cannot be undone.\n${list.map(line).join('\n')}` : '',
      };
    },

    /** Answers to a question an AI is about to ask, or null when the owner has to hear it. `told` holds what it was answered in this turn, so its second ask gets through. */
    before(questions, { project_dir, told }) {
      if (!Array.isArray(questions) || !questions.length) return null;
      const all = recall({ project_dir }).filter((a) => !told.has(a.id));
      const found = questions.map((q) => {
        const question = textOf(q);
        return ONE_TIME.test(question) || ASKS_ONCE.test(question) ? [] : alike(question, all).slice(0, PER_QUESTION);
      });
      const used = [...new Map(found.flat().map((a) => [a.id, a])).values()];
      if (!used.length) return null;
      db.touchMemoryNotes(used.map((a) => a.id));
      const replies = questions.map((q, i) => [q.id || q.question || `q${i}`, found[i].length
        ? `${found[i].map((a) => `${a.answer} (the owner's answer on ${day(a.at)} to "${a.question}")`).join('; before that: ')}. The owner did not see your question now. If this settles it, go on and say in a few words that you used that answer. If it does not fit, ask the same question once more and it goes to the owner.`
        : 'Not answered yet. Ask this one again on its own, and it goes to the owner.']);
      return { ids: used.map((a) => a.id), all: found.every((f) => f.length), answers: Object.fromEntries(replies), given: found.map(([a]) => a?.answer || ''), summary: redactSecrets(used.map((a) => a.answer).join(', ')) };
    },
  };
}
