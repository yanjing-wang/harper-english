// 小工具：日期、时长格式化、连续天数、夸奖文案
import type { Recording, Session } from './types';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export const pad2 = (n: number) => String(Math.floor(n)).padStart(2, '0');

export function todayStr(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateStr(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDaysStr(s: string, n: number): string {
  const d = parseDateStr(s);
  d.setDate(d.getDate() + n);
  return todayStr(d);
}

const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayCN(s: string): string {
  return WEEK_CN[parseDateStr(s).getDay()];
}

export function fmtDateCN(s: string): string {
  const d = parseDateStr(s);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${WEEK_CN[d.getDay()]}`;
}

/** 秒 → 1:23 */
export function fmtClock(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(s / 60)}:${pad2(s % 60)}`;
}

/** 毫秒 → 1:23 */
export function fmtMsClock(ms: number): string {
  return fmtClock(ms / 1000);
}

/** 秒 → "2 分 10 秒" */
export function fmtSpeak(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `${m} 分钟` : `${m} 分 ${rest} 秒`;
}

export function bytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** 本周（周一起）7 天日期 */
export function weekDates(today = todayStr()): string[] {
  const d = parseDateStr(today);
  const offset = (d.getDay() + 6) % 7; // 周一 = 0
  const monday = addDaysStr(today, -offset);
  return Array.from({ length: 7 }, (_, i) => addDaysStr(monday, i));
}

/** 连续练习天数：有任意一条打卡即算，降级/抗拒都不清零；今天还没练不清零 */
export function calcStreak(dates: string[], today = todayStr()): number {
  const set = new Set(dates);
  let cursor = set.has(today) ? today : addDaysStr(today, -1);
  let n = 0;
  while (set.has(cursor)) {
    n += 1;
    cursor = addDaysStr(cursor, -1);
  }
  return n;
}

export function uniqueDates(sessions: Session[]): string[] {
  return [...new Set(sessions.map((s) => s.date))];
}

/** 状态 → 文案 / 色块类名（全程不出现红叉、分数、"没通过"） */
export const STATUS_TEXT: Record<string, string> = {
  pass: '达标',
  ask: '补问一句',
  downgrade: '换个方式讲',
  resist: '今天只跟我读',
  none: '待练习',
  day1: '完成跟我读',
};

export interface PraiseInput {
  childName: string;
  week: string[];
  sessions: Session[];
  recordings: Recording[];
  episode: string;
}

/** 用真实数据拼一句具体的夸奖，避免空泛 */
export function buildPraises(input: PraiseInput): string[] {
  const { childName, week, sessions, recordings, episode } = input;
  const weekSessions = sessions.filter((s) => week.includes(s.date));
  const weekRecs = recordings.filter((r) => week.includes(r.date));
  const passDays = new Set(weekSessions.filter((s) => s.status === 'pass').map((s) => s.date)).size;
  const practiceDays = new Set(weekSessions.map((s) => s.date)).size;
  const streak = calcStreak(uniqueDates(sessions));
  const totalSec = weekRecs.reduce((a, r) => a + r.durationMs / 1000, 0);
  const longest = weekRecs.reduce((a, r) => Math.max(a, r.durationMs / 1000), 0);
  const shadowDays = new Set(weekSessions.filter((s) => s.shadow).map((s) => s.date)).size;
  const retellDays = new Set(weekSessions.filter((s) => s.retell).map((s) => s.date)).size;

  const list: string[] = [];

  if (practiceDays > 0) {
    list.push(
      `这周${childName ? childName : '她'}自己坐下来练了 ${practiceDays} 天${shadowDays > 0 ? `，其中 ${shadowDays} 天跟着整集开口` : ''}${retellDays > 0 ? `、${retellDays} 天自己讲了故事` : ''}，一共留下 ${weekRecs.length} 条录音。`,
    );
  }
  if (passDays > 0) {
    list.push(
      `这周有 ${passDays} 天在讲故事时把句子、要素、卡壳三项都稳住了，${episode ? `${episode} 这一集` : '这一集'}从整集跟我读，到能看着九宫格自己讲一段。`,
    );
  }
  if (longest > 30) {
    list.push(
      `最长的一次讲了 ${fmtSpeak(longest)}，比第一天跟我读时的句子长得多${totalSec > 0 ? `，一周累计开口 ${fmtSpeak(totalSec)}` : ''}。`,
    );
  }
  if (streak >= 2) {
    list.push(`${childName ? childName : '她'}已经连续 ${streak} 天没断，周末不用催，自己就打开平板了。`);
  }
  list.push(`谢谢你每天下班后挤出的那十几分钟，${childName ? `${childName}的` : '孩子的'}进步是一句一句攒出来的。`);
  return list;
}
