// 把 Teacher's / Student's Page 的 srt 字幕整理成这一集的题库：
// Part one → 热身关，Part two → 挑战关，Part three → 参考答案（示范层用）
import type { BankQuestion, SrtBank } from './types';

interface CueLine {
  text: string;
  startMs: number;
  endMs: number;
}

const PART_RE = /^part\s*(one|two|three|1|2|3)\b/i;
const NOISE_RE = /^(teacher'?s page|student'?s page|answer keys?|answers?)$/i;

/** 是不是字幕文件：iOS 的 accept 会把 .srt 判成不可选，所以改成选完自己校验 */
export function isSubtitleFile(name: string): boolean {
  return /\.(srt|txt)$/i.test(name);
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

/** 解析 srt：返回一条条带时间的字幕行（多行字幕拆成多行） */
export function parseSrt(text: string): CueLine[] {
  const blocks = text.replace(/\r/g, '').split(/\n{2,}/);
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

function partNo(line: string): 1 | 2 | 3 | 0 {
  const m = line.match(PART_RE);
  if (!m) return 0;
  const k = m[1].toLowerCase();
  if (k === 'one' || k === '1') return 1;
  if (k === 'two' || k === '2') return 2;
  return 3;
}

function splitParts(lines: CueLine[]): Record<1 | 2 | 3, CueLine[]> {
  const parts: Record<1 | 2 | 3, CueLine[]> = { 1: [], 2: [], 3: [] };
  let cur: 1 | 2 | 3 | 0 = 0;
  for (const l of lines) {
    const n = partNo(l.text);
    if (n) {
      cur = n;
      continue;
    }
    if (cur) parts[cur].push(l);
  }
  return parts;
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

export function buildBank(args: {
  materialId: string;
  teacherText: string;
  teacherName: string;
  studentText?: string;
  studentName?: string;
}): SrtBank {
  const teacherLines = parseSrt(args.teacherText).filter((l) => !NOISE_RE.test(l.text));
  const parts = splitParts(teacherLines);
  const warmup = toQuestions(parts[1]);
  const challenge = toQuestions(parts[2]);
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
    materialId: args.materialId,
    teacherName: args.teacherName,
    studentName: args.studentName,
    teacherText: args.teacherText,
    studentText: args.studentText,
    warmup,
    challenge,
    reference,
    createdAt: Date.now(),
  };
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
