// 把 Teacher's / Student's Page 的 srt 字幕整理成这一集的题库：
// Part one → 热身关，Part two → 挑战关，Part three → 参考答案（示范层用）
import type { BankQuestion, SrtBank } from './types';

interface CueLine {
  text: string;
  startMs: number;
  endMs: number;
}

const NOISE_RE = /^(teacher'?s page|student'?s page|answer keys?|answers?)$/i;

/** 是不是字幕文件：iOS 的 accept 会把 .srt 判成不可选，所以改成选完自己校验 */
export function isSubtitleFile(name: string): boolean {
  return /\.(srt|txt)$/i.test(name);
}

const NUM_WORD: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6,
  seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};

function toNumber(s: string): number {
  const w = s.toLowerCase();
  if (NUM_WORD[w]) return NUM_WORD[w];
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/** 名字还是占位（IMG_1234、第 3 集（未命名）、未编号）就当成没命名 */
export function isUnnamed(title: string): boolean {
  const t = (title ?? '').trim();
  if (!t) return true;
  if (/未命名/.test(t)) return true;
  if (t === '未编号') return true;
  return /^(IMG|VID|MOV|DSC|PXL|GOPR)[_-]?\d/i.test(t);
}

/**
 * 从字幕头部读集号与标题：这套文件开头是
 * Season One. / Episode One. / Muddy Puddles. → S01E01 · Muddy Puddles
 */
export function nameFromSrt(text: string): { episode: string; title: string } | null {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 60);
  let season = 0;
  let ep = 0;
  let title = '';
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const sm = line.match(/^season\s+([a-z]+|\d+)[.:]?$/i);
    if (sm && !season) season = toNumber(sm[1]);
    const em = line.match(/^episode\s+([a-z]+|\d+)[.:]?$/i);
    if (!em || ep) continue;
    ep = toNumber(em[1]);
    // 集号后面第一句像样的就是标题，跳过序号、时间轴和 "Teacher's Page" 这类
    for (let j = i + 1; j < lines.length; j += 1) {
      const raw = lines[j];
      if (/^\d+$/.test(raw) || raw.includes('-->')) continue;
      const cand = raw.replace(/[.:]$/, '').trim();
      if (!cand || NOISE_RE.test(cand) || SECTION_RE.test(cand)) continue;
      title = cand;
      break;
    }
  }
  if (!ep || !title) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const episode = season ? `S${pad(season)}E${pad(ep)}` : `E${pad(ep)}`;
  return { episode, title };
}

/** 分节标题：不是内容，别当答案或参考句 */
const SECTION_RE = /^(warm[\s-]?up|retelling|show time|story clues|sentence starters|story detail|part\s*(one|two|three))[.:]?$/i;
const NUMBER_RE = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)[.)]?$/i;
const DIGIT_RE = /^\d{1,2}[.)]?$/;
const STOP = new Set(['the', 'and', 'that', 'this', 'with', 'they', 'then', 'there', 'what', 'when', 'where', 'because', 'their', 'have', 'from', 'into', 'over', 'very']);

function timeToMs(s: string): number {
  const m = s.match(/(\d+):(\d+):(\d+)[,.](\d+)/);
  if (!m) return 0;
  return (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 + Number(m[4]);
}

/** 解析前清洗：去 BOM、CRLF→LF、去首尾空白、丢掉纯数字行（序号）和多余空行 */
export function cleanSrtText(text: string): string {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => !/^\d+$/.test(l));
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** 解析 srt：返回一条条带时间的字幕行（多行字幕拆成多行） */
export function parseSrt(text: string): CueLine[] {
  const blocks = cleanSrtText(text).split(/\n{2,}/);
  const out: CueLine[] = [];
  for (const block of blocks) {
    const rows = block.split('\n').map((r) => r.trim()).filter(Boolean);
    if (rows.length === 0) continue;
    const idx = rows.findIndex((r) => r.includes('-->'));
    if (idx < 0) continue;
    const [a, b] = rows[idx].split('-->');
    const startMs = timeToMs(a);
    const endMs = timeToMs(b ?? a);
    for (const line of rows.slice(idx + 1)) {
      const clean = line.replace(/<[^>]+>/g, '').replace(/^\s*[-–—]\s*/, '').trim();
      if (clean) out.push({ text: clean, startMs, endMs });
    }
  }
  return out;
}

function stripNumber(s: string): string {
  return s.replace(/^\s*(?:Q\s*)?\d{1,2}\s*[.)、:：]\s*/i, '').trim();
}

/** 分节标题：Part one/two/three、Part 1/2/3，没写 Part 时用 Warm-up / Retelling / Show Time */
function partNo(line: string): 1 | 2 | 3 | 0 {
  const t = line.trim().replace(/[.。:：]$/, '');
  const m = t.match(/^part\s*(one|two|three|1|2|3)$/i);
  if (m) {
    const k = m[1].toLowerCase();
    if (k === 'one' || k === '1') return 1;
    if (k === 'two' || k === '2') return 2;
    return 3;
  }
  if (/^warm[\s-]?up$/i.test(t)) return 1;
  if (/^retelling$/i.test(t)) return 2;
  if (/^show\s*time$/i.test(t)) return 3;
  return 0;
}

function splitParts(lines: CueLine[]): { parts: Record<1 | 2 | 3, CueLine[]>; sections: string[] } {
  const parts: Record<1 | 2 | 3, CueLine[]> = { 1: [], 2: [], 3: [] };
  const sections: string[] = [];
  let cur: 1 | 2 | 3 | 0 = 0;
  for (const l of lines) {
    const n = partNo(l.text);
    if (n) {
      cur = n;
      sections.push(l.text.trim());
      continue;
    }
    if (cur) parts[cur].push(l);
  }
  return { parts, sections };
}

/** 没有任何分节标题时的兜底：问号结尾的行当问题，下一行当答案 */
function questionsFromAll(lines: CueLine[]): BankQuestion[] {
  const out: BankQuestion[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.text.includes('?')) continue;
    const next = lines[i + 1];
    const answer =
      next && !next.text.includes('?') && !NOISE_RE.test(next.text) && !SECTION_RE.test(next.text) ? next.text : '';
    out.push({ q: stripNumber(line.text), answer, starter: '', keyword: '', startMs: line.startMs, endMs: line.endMs });
  }
  return out;
}

/** 从答案里补抽关键词：优先最后两个实词 */
function keywordFrom(text: string): string {
  const words = text
    .replace(/[.?!,]+$/g, '')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'-]/g, ''))
    .filter((w) => w.length > 2 && !STOP.has(w.toLowerCase()));
  return words.slice(-2).join(' ');
}

/** Part 里的问题：问号句 + 紧接的下一行当标准答案 */
function toQuestions(part: CueLine[]): BankQuestion[] {
  const out: BankQuestion[] = [];
  for (let i = 0; i < part.length; i += 1) {
    const line = part[i];
    if (!line.text.includes('?')) continue;
    const next = part[i + 1];
    const answer =
      next && !next.text.includes('?') && !NOISE_RE.test(next.text) && !SECTION_RE.test(next.text) ? next.text : '';
    out.push({
      q: stripNumber(line.text),
      answer,
      starter: '',
      keyword: '',
      startMs: line.startMs,
      endMs: line.endMs,
    });
  }
  return out;
}

interface StudentItem {
  starter: string;
  keyword: string;
}

/** Student 页：One./Two. 是题号，下一行句首，再下一行关键词 */
function parseStudent(text: string): { part1: StudentItem[]; part2: StudentItem[]; all: StudentItem[] } {
  const lines = parseSrt(text).filter((l) => !NOISE_RE.test(l.text));
  const part1: StudentItem[] = [];
  const part2: StudentItem[] = [];
  const all: StudentItem[] = [];
  let cur: 1 | 2 | 0 = 0;
  const take = (arr: StudentItem[], item: StudentItem) => {
    arr.push(item);
    all.push(item);
  };
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i].text.trim();
    const n = partNo(t);
    if (n) {
      cur = n === 3 ? 0 : n;
      continue;
    }
    if (!NUMBER_RE.test(t) && !DIGIT_RE.test(t)) continue;
    const starter = (lines[i + 1]?.text ?? '').trim();
    const kwRaw = (lines[i + 2]?.text ?? '').trim();
    const kw =
      kwRaw && !kwRaw.includes('?') && kwRaw.length <= 30 && kwRaw.split(/\s+/).length <= 4 ? kwRaw : '';
    const item: StudentItem = { starter, keyword: kw };
    if (cur === 1) take(part1, item);
    else if (cur === 2) take(part2, item);
    else take(all, item);
  }
  // 没有 Part 分节的 Student 页：all 已经按顺序排好，part1/part2 各自为空
  return { part1, part2, all };
}

function applyStudent(qs: BankQuestion[], items: StudentItem[]): void {
  qs.forEach((q, i) => {
    const it = items[i];
    if (!it) return;
    q.starter = it.starter;
    q.keyword = it.keyword;
  });
}

/** 用答案给句首 / 关键词兜底，保证四层提示都有东西 */
function fillFallback(q: BankQuestion): void {
  if (!q.keyword) q.keyword = keywordFrom(q.answer) || keywordFrom(q.q);
  if (!q.starter) {
    if (q.answer) {
      const words = q.answer.split(/\s+/);
      q.starter = words.slice(0, Math.min(5, Math.max(3, words.length - 2))).join(' ') + '…';
    } else if (q.keyword) {
      // 没有标准答案（比如看图题）时，用关键词当句首提示
      q.starter = `${q.keyword}…`;
    }
  }
}

export interface SrtDiag {
  /** 原始文本字节数（按 UTF-8 估算） */
  bytes: number;
  /** 解析出的问句数 */
  questions: number;
  /** 认到的分节标题 */
  sections: string[];
  /** 文件前 3 行，方便判断选错文件 */
  head: string;
  /** 文件本身有问题：空的 / 是网页 */
  problem?: 'empty' | 'html';
}

export function buildBank(args: {
  materialId: string;
  teacherText?: string;
  teacherName?: string;
  studentText?: string;
  studentName?: string;
}): { bank: SrtBank; diag: SrtDiag; note?: string } {
  const raw = args.teacherText ?? '';
  const clean = cleanSrtText(raw);
  const headSource = clean || cleanSrtText(args.studentText ?? '');
  const head = headSource.split('\n').slice(0, 3).join(' / ').slice(0, 80);
  const diag: SrtDiag = { bytes: raw.length || (args.studentText ?? '').length, questions: 0, sections: [], head };
  if (!headSource) {
    diag.problem = 'empty';
  } else if (/^<(!doctype|html|\?xml)/i.test(headSource) || /<html[\s>]/i.test(headSource.slice(0, 2000))) {
    diag.problem = 'html';
  }

  let note = '';

  // 只给了教师页：问答齐，但句首和关键词得靠答案兜底
  if (clean && !args.studentText) note = '只给了教师页，句首和关键词缺（提示会弱一点）';

  // 只给了学生页：题号 + 句首当题目，标准答案空着
  if (!clean && args.studentText) {
    const st = parseStudent(args.studentText);
    const items = st.all.length > 0 ? st.all : [...st.part1, ...st.part2];
    const asQ = (it: StudentItem): BankQuestion => ({
      q: it.starter,
      answer: '',
      starter: it.starter,
      keyword: it.keyword,
      startMs: 0,
      endMs: 0,
    });
    const warmup = items.slice(0, 2).map(asQ);
    const challenge = items.slice(2).map(asQ);
    diag.questions = warmup.length + challenge.length;
    [...warmup, ...challenge].forEach(fillFallback);
    note = '只给了学生页，标准答案缺（句首和关键词来自学生页）';
    return {
      bank: {
        materialId: args.materialId,
        teacherName: args.studentName ?? '',
        studentName: args.studentName,
        teacherText: '',
        studentText: args.studentText,
        warmup,
        challenge,
        reference: [],
        createdAt: Date.now(),
      },
      diag,
      note,
    };
  }

  const teacherLines = parseSrt(raw).filter((l) => !NOISE_RE.test(l.text));
  const { parts, sections } = splitParts(teacherLines);
  diag.sections = sections;
  const warmup = toQuestions(parts[1]);
  const challenge = toQuestions(parts[2]);
  // 没有分节标题：所有问号句当题库，至少能用
  if (warmup.length === 0 && challenge.length === 0) {
    const all = questionsFromAll(teacherLines);
    warmup.push(...all.slice(0, 2));
    challenge.push(...all.slice(2));
  }
  diag.questions = warmup.length + challenge.length;
  const reference = parts[3]
    .map((l) => l.text.trim())
    .filter((t) => t.length > 3 && !NOISE_RE.test(t) && !SECTION_RE.test(t))
    .slice(0, 40);

  if (args.studentText) {
    const st = parseStudent(args.studentText);
    if (st.part1.length > 0 || st.part2.length > 0) {
      // 真实教辅里 Student 的 Part one（One./Two. + 句首 + 关键词）对应 Teacher 的 Part two，
      // 按题数就近归属，避免把句首错配到热身题上
      if (st.part1.length > 0 && (st.part1.length === challenge.length || st.part1.length > warmup.length)) {
        applyStudent(challenge, st.part1);
        applyStudent(warmup, st.part2);
      } else {
        applyStudent(warmup, st.part1);
        applyStudent(challenge, st.part2);
      }
    } else {
      applyStudent(warmup, st.all.slice(0, warmup.length));
      applyStudent(challenge, st.all.slice(warmup.length));
    }
  }

  [...warmup, ...challenge].forEach(fillFallback);

  return {
    bank: {
      materialId: args.materialId,
      teacherName: args.teacherName ?? '',
      studentName: args.studentName,
      teacherText: args.teacherText ?? '',
      studentText: args.studentText,
      warmup,
      challenge,
      reference,
      createdAt: Date.now(),
    },
    diag,
    note,
  };
}

/** 题库为空时给家长的一句诊断：选错文件 / 空文件 / 网页 / 没认出题目 */
export function bankProblem(bank: SrtBank, diag: SrtDiag): string {
  if (bank.warmup.length + bank.challenge.length > 0) return '';
  if (diag.problem === 'empty') return '这个文件是空的，请重新下载一次';
  if (diag.problem === 'html') return '这个文件不是字幕，像是网盘没下完的网页，请重新下载';
  return `字幕里没认出题目：问句 ${diag.questions} 个 · 分节 ${diag.sections.join(' / ') || '没找到'} · ${diag.bytes} 字节 · 开头「${diag.head}」`;
}

export interface SrtTextFile {
  name: string;
  text: string;
}

/** 文件名里的同集 key：S01E01 优先，没有就用标题词 */
export function srtKey(name: string): string {
  const m = name.match(/s\d{1,2}\s*e\d{1,2}/i);
  if (m) return m[0].toLowerCase().replace(/\s+/g, '');
  const words =
    name
      .replace(/\.(srt|txt)$/i, '')
      .replace(/teacher'?s|student'?s|page/gi, ' ')
      .toLowerCase()
      .match(/[a-z]{3,}/g) ?? [];
  return words.slice(0, 2).join(' ') || name.toLowerCase();
}

/** 一次多选：按集分组，同一个 group 里 Teacher 提供问答、Student 提供句首与关键词 */
export function groupSrtFiles(files: SrtTextFile[]): { groups: { key: string; label: string; teacher?: SrtTextFile; student?: SrtTextFile }[]; notes: string[] } {
  const map = new Map<string, { key: string; label: string; teacher?: SrtTextFile; student?: SrtTextFile }>();
  const notes: string[] = [];
  for (const f of files) {
    const key = srtKey(f.name);
    const g = map.get(key) ?? { key, label: f.name.replace(/\.(srt|txt)$/i, '') };
    if (/student/i.test(f.name)) {
      if (g.student) notes.push(`同一集有两份 Student，用了第一份（${g.student.name}）`);
      else g.student = f;
    } else if (g.teacher) {
      notes.push(`同一集有两份 Teacher，用了第一份（${g.teacher.name}）`);
    } else {
      g.teacher = f;
    }
    map.set(key, g);
  }
  return { groups: [...map.values()], notes };
}

/** 文件名里认 Teacher / Student，以及能不能对上这一集 */
export function pickSrtRoles(files: { name: string }[]): { teacher?: { name: string }; student?: { name: string } } {
  const teacher = files.find((f) => /teacher/i.test(f.name));
  const student = files.find((f) => /student/i.test(f.name));
  const rest = files.filter((f) => f !== teacher && f !== student);
  return {
    teacher: teacher ?? student ?? rest[0],
    student: student ?? rest[0],
  };
}

/** 文件名里的集号 / 标题跟这一集对不对得上，用来提示选错了文件 */
export function srtMatchesEpisode(name: string, mat: { episode: string; title: string; fileName: string }): boolean {
  const bag = `${mat.episode} ${mat.title} ${mat.fileName}`.toLowerCase().replace(/[^a-z0-9]/g, '');
  const file = name.toLowerCase();
  const codeMatch = file.match(/s(\d{1,2})\s*e(\d{1,2})/i);
  if (codeMatch) {
    const code = `s${Number(codeMatch[1])}e${Number(codeMatch[2])}`;
    const codes = [...bag.matchAll(/s(\d{1,2})e(\d{1,2})/g)].map((m) => `s${Number(m[1])}e${Number(m[2])}`);
    if (codes.includes(code)) return true;
  }
  const words = file
    .replace(/\.srt$/, '')
    .replace(/teacher'?s|student'?s|page/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 4);
  return words.some((w) => bag.includes(w));
}
