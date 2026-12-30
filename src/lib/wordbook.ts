// 单词与动词：词表、排程、错词池。全部存本机 localStorage，不上传
import wordsRaw from '../data/words.json';
import verbsRaw from '../data/verbs.json';
import { addDaysStr, todayStr } from './utils';

export interface WordEntry {
  word: string;
  type: 'rule' | 'sight' | 'irregular';
  group: string;
  meaning: string;
}

export interface VerbEntry {
  base: string;
  past: string;
  meaning: string;
  pattern_group: string;
}

export const WORDS = wordsRaw as WordEntry[];
export const VERBS = verbsRaw as VerbEntry[];

export const BATCH_SIZE = 45; // 40~50 一批
export const NEW_PER_DAY = 9; // 每天 8~10 个新词，5 天一批
export const VERBS_PER_DAY = 3;
export const FOCUS_CARRY = 5; // 每轮带 5 个重点词
export const REVIEW_GAPS = [1, 2, 4, 7, 15]; // 按学习日算的复习间隔
export const OUT_STREAK = 3; // 连续 3 次写对出池
export const RETEST_DAYS = 30; // 出池 30 天后回测

export type Ask = 'write' | 'base2past' | 'past2base';
export type Mode = 'new' | 'review' | 'focus' | 'retest' | 'quiz';

export interface DrillItem {
  key: string; // 'w:beach' / 'v:go'
  kind: 'word' | 'verb';
  mode: Mode;
  ask: Ask;
  answer: string; // 展示的答案
  alts: string[]; // 也算对的其它写法（如 was / were）
  speak: string; // 要朗读的内容
  meaning: string;
  group: string;
  interval?: number; // 这一遍在复习第几个间隔
}

export interface Card {
  key: string;
  kind: 'word' | 'verb';
  born: number; // 第几个学习日学的
  wrong: number; // 累计写错次数
  streak: number; // 最近连续写对次数
  done: number[]; // 已完成的复习间隔下标
  out: boolean; // 已出重点池
  retestOn: string | null; // 回测日期
  lastOn: string;
}

export interface Log {
  date: string;
  day: number;
  kind: 'word' | 'verb' | 'quiz';
  total: number;
  right: number;
}

export interface Book {
  version: 1;
  day: number; // 用掉的学习日数（第一次练那天为 1）
  lastDate: string;
  dates: string[]; // 练过的日期，打卡用
  batch: number; // 第几批，0 起
  cards: Record<string, Card>;
  logs: Log[];
}

const KEY = 'fs.words.v1';

export const emptyBook = (): Book => ({ version: 1, day: 0, lastDate: '', dates: [], batch: 0, cards: {}, logs: [] });

export function loadBook(): Book {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyBook();
    const parsed = JSON.parse(raw) as Partial<Book>;
    return { ...emptyBook(), ...parsed, cards: parsed.cards ?? {}, logs: parsed.logs ?? [] };
  } catch {
    return emptyBook();
  }
}

export function saveBook(book: Book): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    // 存储满了不打断练习
  }
}

export function clearBook(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}

/** 今天第一次练就把学习日 +1；同一天再练不重复加 */
export function beginDay(book: Book, today = todayStr()): Book {
  if (book.lastDate === today) return book;
  return { ...book, day: book.day + 1, lastDate: today, dates: [...new Set([...book.dates, today])] };
}

const WORD_MAP = new Map(WORDS.map((w) => [w.word, w]));
const VERB_MAP = new Map(VERBS.map((v) => [v.base, v]));

export function wordOf(key: string): WordEntry | null {
  return key.startsWith('w:') ? WORD_MAP.get(key.slice(2)) ?? null : null;
}

export function verbOf(key: string): VerbEntry | null {
  return key.startsWith('v:') ? VERB_MAP.get(key.slice(2)) ?? null : null;
}

/** 周末只回炉错词，不学新词 */
export function isWeekend(today = todayStr()): boolean {
  const d = new Date(today.replace(/-/g, '/')).getDay();
  return d === 0 || d === 6;
}

/**
 * 近似的"读音桶"：只用来把同音/近音词分到不同学习日。
 * 规则不求精确，够把 see/sea、meet/meat 这类挑开就行。
 */
export function soundKey(word: string): string {
  let s = word.toLowerCase().trim();
  s = s
    .replace(/tch/g, 'ch')
    .replace(/dge/g, 'j')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'kw')
    .replace(/wh/g, 'w')
    .replace(/wr/g, 'r')
    .replace(/kn/g, 'n')
    .replace(/gh/g, '')
    .replace(/igh/g, 'i')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/ai|ay/g, 'a')
    .replace(/oa|ow/g, 'o')
    .replace(/oo/g, 'u')
    .replace(/er|ir|ur/g, 'r')
    .replace(/y$/, 'i')
    .replace(/e$/, '');
  // 双写字母合并：ll / ss / tt …
  s = s.replace(/([a-z])\1+/g, '$1');
  return s;
}

export function batchWords(batch: number): WordEntry[] {
  return WORDS.slice(batch * BATCH_SIZE, (batch + 1) * BATCH_SIZE);
}

export const batchCount = () => Math.ceil(WORDS.length / BATCH_SIZE);

export interface BatchInfo {
  index: number;
  total: number;
  learned: number;
  all: boolean;
}

export function batchInfo(book: Book): BatchInfo {
  const list = batchWords(book.batch);
  const learned = list.filter((w) => book.cards[`w:${w.word}`]).length;
  return { index: book.batch, total: list.length, learned, all: learned >= list.length };
}

/** 本批出过错、还没连对 3 次的词（换批要求清零） */
export function dirtyCount(book: Book, kind: 'word' | 'verb' = 'word'): number {
  return Object.values(book.cards).filter((c) => c.kind === kind && c.wrong > 0 && !c.out).length;
}

function dueInterval(card: Card, day: number): number | null {
  if (card.out) return null;
  for (let i = 0; i < REVIEW_GAPS.length; i += 1) {
    if (card.done.includes(i)) continue;
    if (day - card.born >= REVIEW_GAPS[i]) return i;
    return null; // 还早，后面的间隔更没到
  }
  return null;
}

export function dueCards(book: Book, kind: 'word' | 'verb', day = book.day): Card[] {
  return Object.values(book.cards)
    .filter((c) => c.kind === kind && dueInterval(c, day) !== null)
    .sort((a, b) => a.born - b.born);
}

export function focusCards(book: Book, kind: 'word' | 'verb'): Card[] {
  return Object.values(book.cards)
    .filter((c) => c.kind === kind && !c.out && c.wrong >= 2)
    .sort((a, b) => b.wrong - a.wrong);
}

export function retestCards(book: Book, kind: 'word' | 'verb', today = todayStr()): Card[] {
  return Object.values(book.cards).filter((c) => c.kind === kind && c.out && !!c.retestOn && c.retestOn <= today);
}

function wordGroup(w: WordEntry): string {
  // 高频词的分组字段就是 sight，换成孩子看得懂的说法
  if (w.type === 'sight') return '高频词（sight words）';
  return w.group;
}

function wordItem(w: WordEntry, mode: Mode, interval?: number): DrillItem {
  return {
    key: `w:${w.word}`,
    kind: 'word',
    mode,
    ask: 'write',
    answer: w.word,
    alts: [],
    speak: w.word,
    meaning: w.meaning,
    group: wordGroup(w),
    interval,
  };
}

function verbItem(v: VerbEntry, mode: Mode, ask: Ask, interval?: number): DrillItem {
  const pastForms = v.past.split('/').map((s) => s.trim()).filter(Boolean);
  if (ask === 'base2past') {
    return {
      key: `v:${v.base}`,
      kind: 'verb',
      mode,
      ask,
      answer: pastForms.join(' / '),
      alts: pastForms,
      speak: v.base,
      meaning: v.meaning,
      group: v.pattern_group,
      interval,
    };
  }
  return {
    key: `v:${v.base}`,
    kind: 'verb',
    mode,
    ask,
    answer: v.base,
    alts: [],
    speak: pastForms[0],
    meaning: v.meaning,
    group: v.pattern_group,
    interval,
  };
}

/** 今天的单词清单：新词 → 重点池 → 到期复习 → 30 天回测 */
export function planWords(book: Book, today = todayStr()): DrillItem[] {
  const items: DrillItem[] = [];
  const seen = new Set<string>();
  const push = (it: DrillItem) => {
    if (seen.has(it.key)) return;
    seen.add(it.key);
    items.push(it);
  };

  if (!isWeekend(today)) {
    const rest = batchWords(book.batch).filter((w) => !book.cards[`w:${w.word}`]);
    const todaySounds: string[] = [];
    for (const w of rest) {
      if (todaySounds.length >= NEW_PER_DAY) break;
      const sk = soundKey(w.word);
      // 同音近音词单独放到下一个学习日
      if (todaySounds.includes(sk)) continue;
      todaySounds.push(sk);
      push(wordItem(w, 'new'));
    }
  }

  for (const c of focusCards(book, 'word').slice(0, FOCUS_CARRY)) {
    const w = wordOf(c.key);
    if (w) push(wordItem(w, 'focus', dueInterval(c, book.day) ?? undefined));
  }

  const cap = isWeekend(today) ? 10 : 8;
  for (const c of dueCards(book, 'word').slice(0, cap)) {
    const w = wordOf(c.key);
    if (w) push(wordItem(w, 'review', dueInterval(c, book.day) ?? undefined));
  }

  for (const c of retestCards(book, 'word', today).slice(0, 5)) {
    const w = wordOf(c.key);
    if (w) push(wordItem(w, 'retest'));
  }

  return items;
}

/** 今天的动词清单：新动词（原形→过去式）→ 重点池 → 到期复习（两种题型交替） */
export function planVerbs(book: Book, today = todayStr()): DrillItem[] {
  const items: DrillItem[] = [];
  const seen = new Set<string>();
  const push = (it: DrillItem) => {
    if (seen.has(it.key)) return;
    seen.add(it.key);
    items.push(it);
  };

  if (!isWeekend(today)) {
    const rest = VERBS.filter((v) => !book.cards[`v:${v.base}`]);
    for (const v of rest.slice(0, VERBS_PER_DAY)) push(verbItem(v, 'new', 'base2past'));
  }

  for (const c of focusCards(book, 'verb').slice(0, FOCUS_CARRY)) {
    const v = verbOf(c.key);
    if (v) push(verbItem(v, 'focus', 'base2past', dueInterval(c, book.day) ?? undefined));
  }

  for (const c of dueCards(book, 'verb').slice(0, 6)) {
    const v = verbOf(c.key);
    // 复习时两种题型交替：原形→过去式 / 过去式→原形
    if (v) push(verbItem(v, 'review', c.done.length % 2 === 0 ? 'base2past' : 'past2base', dueInterval(c, book.day) ?? undefined));
  }

  for (const c of retestCards(book, 'verb', today).slice(0, 3)) {
    const v = verbOf(c.key);
    if (v) push(verbItem(v, 'retest', 'past2base'));
  }

  return items;
}

/** 家长周末随机抽 10 个：从学过的词里抽，只考听音写 */
export function planQuiz(book: Book, count = 10): DrillItem[] {
  const learned = Object.keys(book.cards)
    .filter((k) => k.startsWith('w:'))
    .map((k) => wordOf(k))
    .filter((w): w is WordEntry => !!w);
  const pool = learned.length > 0 ? learned : WORDS.slice(0, 30);
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.min(count, shuffled.length)).map((w) => wordItem(w, 'quiz'));
}

/** 记一次答题：错 ≥2 进重点池，连对 3 次出池，出池 30 天后回测 */
export function applyAnswer(book: Book, item: DrillItem, ok: boolean, today = todayStr()): Book {
  const prev = book.cards[item.key];
  const card: Card = prev
    ? { ...prev, done: [...prev.done] }
    : { key: item.key, kind: item.kind, born: book.day, wrong: 0, streak: 0, done: [], out: false, retestOn: null, lastOn: today };
  card.lastOn = today;

  if (!ok) {
    card.wrong += 1;
    card.streak = 0;
    if (card.out) {
      // 回测没写对，重新进重点池
      card.out = false;
      card.retestOn = null;
    }
  } else {
    card.streak += 1;
    if (item.interval !== undefined && !card.done.includes(item.interval)) card.done.push(item.interval);
    if (item.mode === 'retest') {
      // 回测通过就收尾，不再回到日常复习
      card.wrong = 0;
      card.streak = 0;
      card.done = [0, 1, 2, 3, 4];
    } else if (card.wrong >= 2 && !card.out && card.streak >= OUT_STREAK) {
      card.out = true;
      card.retestOn = addDaysStr(today, RETEST_DAYS);
    }
  }

  return { ...book, cards: { ...book.cards, [item.key]: card } };
}

export function addLog(book: Book, log: Log): Book {
  return { ...book, logs: [...book.logs, log] };
}

/** 换批条件：本批学完 + 最近两轮 ≥90% + 本批错词清零 */
export function canNextBatch(book: Book): { ok: boolean; reason: string } {
  const info = batchInfo(book);
  if (!info.all) return { ok: false, reason: `这一批还剩 ${info.total - info.learned} 个没学` };
  const recent = book.logs.filter((l) => l.kind === 'word').slice(-2);
  if (recent.length < 2) return { ok: false, reason: '再练两轮，两轮都 ≥90% 就可以换批' };
  const bad = recent.find((l) => l.total === 0 || l.right / l.total < 0.9);
  if (bad) return { ok: false, reason: '最近两轮还没到 90%，先把这一批再走一遍' };
  const dirty = dirtyCount(book);
  if (dirty > 0) return { ok: false, reason: `还有 ${dirty} 个错词没连对 3 次` };
  return { ok: true, reason: '这一批清干净了，可以换下一批' };
}

export function nextBatch(book: Book): Book {
  return { ...book, batch: Math.min(book.batch + 1, batchCount() - 1) };
}

export function weekLogs(book: Book, week: string[]): Log[] {
  return book.logs.filter((l) => week.includes(l.date));
}

export function learnedWords(book: Book): number {
  return Object.keys(book.cards).filter((k) => k.startsWith('w:')).length;
}

export function focusSize(book: Book): number {
  return Object.values(book.cards).filter((c) => !c.out && c.wrong >= 2).length;
}
