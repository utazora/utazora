// Answer it once: what the owner answered stays with the project, and an AI gets that answer before it asks the same again.
// The AI decides whether an old answer still fits. Nothing here answers for the owner without saying from when it is.
import { redactSecrets } from './public/assets/redact.js';

export const ANSWER_TAG = 'answer';
const PER_TURN = 6;
const PER_QUESTION = 2;

const str = (v) => (typeof v === 'string' ? v : '');
const oneLine = (v, max) => str(v).replace(/\s+/g, ' ').trim().slice(0, max);

// An answer about one moment says nothing about the next: a yes, a step that cannot be taken back, "what now?".
const BARE = /^(?:y|n|yes|no|yep|nope|ok(?:ay)?|sure|skip|cancel|stop|continue|go(?: ahead| on)?|do it|ja|nein|weiter|sí|si|oui|non|sim|não|да|нет|evet|hayır|có|không|はい|いいえ|네|예|아니요|아니오|是|是的|否|不|好|好的|可以|不是)(?=$|[\s,.!:;，。！、—-])/iu;
const ONE_TIME = new RegExp(`(?<!\\p{L})(?:${[
  String.raw`delet\p{L}*|remov\p{L}*|drop|eras\p{L}*|wipe|overwrit\p{L}*|reset|revert|roll ?back|force|publish\p{L}*|deploy\p{L}*|releas\p{L}*|ship|send|post it|pay|buy|purchas\p{L}*|refund|charge|merg\p{L}*|push(?! notif)`,
  String.raw`commit(?! (?:style|message|format|prefix|convention))|proceed|continue|approv\p{L}*|password|token|secret|now|today|next(?!\.?js)|first|this time|again`,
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

const COMMON = new Set('about also any are ask been can could did does each for from get had has have how into its let like make many more most much need not one onto our out over prefer put shall should some take than that the their them then there these they this those through too under use used using very want was way were what when where which while who why will with would you your'.split(' '));
const words = new Intl.Segmenter(undefined, { granularity: 'word' });
/** The words that carry a question, without their ending, so "tests" meets "test". */
const keywords = (text) => new Set([...words.segment(text.toLowerCase())].filter((s) => s.isWordLike)
  .map((s) => s.segment).filter((w) => (/[\u0250-\uffff]/.test(w) ? w.length > 1 : w.length > 2 && !COMMON.has(w))).map((w) => (/^[a-z]{4,}s$/.test(w) ? w.slice(0, -1) : w)));

/** Whether an answer says something that holds beyond this moment. */
export function worthKeeping(question, answer) {
  return keywords(question).size > 0 && answer.length > 0 && !BARE.test(answer) && !ONE_TIME.test(question) && !ONE_TIME.test(answer);
}

/** From 0 to 1: how much two questions ask the same. */
export function likeness(a, b) {
  const [x, y] = [keywords(a), keywords(b)];
  const [few, many] = x.size <= y.size ? [x, y] : [y, x];
  if (!few.size) return 0;
  const both = [...few].filter((w) => many.has(w)).length;
  const score = both / few.size;
  return both > 1 || (score === 1 && many.size < 4) ? score : 0;
}
const ALIKE = 0.6;
/** The same question, not only one about the same thing: "the welcome mail" is not "the invoice mail". */
const same = (a, b) => [...keywords(a)].sort().join(' ') === [...keywords(b)].sort().join(' ');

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
  const alike = (question, list) => list.map((a) => ({ ...a, score: likeness(question, a.question) })).filter((a) => a.score >= ALIKE).sort((a, b) => b.score - a.score || b.id - a.id);

  return {
    /** Keeps what the owner answered, and lets go of the older answer to the same question. `given(q, i)` is the answer to one question. */
    keep({ questions, given, project_dir }) {
      const kept = [];
      if (!project_dir || !Array.isArray(questions)) return kept;
      for (const [i, q] of questions.entries()) {
        const question = textOf(q), answer = oneLine(given(q, i), 1000);
        if (q?.isSecret || !worthKeeping(question, answer)) continue;
        const before = recall({ project_dir }).find((a) => same(question, a.question));
        try {
          kept.push(db.saveMemory({
            agent_id: owner, scope: 'project', project_dir, content: `Question: ${question}\nAnswer: ${answer}`, tags: [ANSWER_TAG], source: `owner:${owner}`,
            supersedes_id: before?.id ?? null,
          }).id);
        } catch { /* it looks like a key: that is never kept */ }
      }
      if (kept.length) changed(kept);
      return kept;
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
        text: list.length ? `The owner already answered these questions in this project. Use the answers instead of asking again, and say so in a few words when you do. Ask only when something has changed or the step cannot be undone.\n${list.map(line).join('\n')}` : '',
      };
    },

    /** Answers to a question an AI is about to ask, or null when the owner has to hear it. `told` holds what it was answered in this turn, so its second ask gets through. */
    before(questions, { project_dir, told }) {
      if (!Array.isArray(questions) || !questions.length) return null;
      const all = recall({ project_dir }).filter((a) => !told.has(a.id));
      const found = questions.map((q) => {
        const question = textOf(q);
        return ONE_TIME.test(question) ? [] : alike(question, all).slice(0, PER_QUESTION);
      });
      const used = [...new Map(found.flat().map((a) => [a.id, a])).values()];
      if (!used.length) return null;
      db.touchMemoryNotes(used.map((a) => a.id));
      const replies = questions.map((q, i) => [q.id || q.question || `q${i}`, found[i].length
        ? `${found[i].map((a) => `${a.answer} (the owner's answer on ${day(a.at)} to "${a.question}")`).join('; before that: ')}. The owner did not see your question now. If this settles it, go on and say in a few words that you used that answer. If it does not fit, ask the same question once more and it goes to the owner.`
        : 'Not answered yet. Ask this one again on its own, and it goes to the owner.']);
      return { ids: used.map((a) => a.id), answers: Object.fromEntries(replies), summary: redactSecrets(used.map((a) => a.answer).join(', ')) };
    },
  };
}
