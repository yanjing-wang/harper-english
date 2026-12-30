// 打卡与练习记录：一天一集一条，跟我读和讲故事是并列的两项
import { dbGet, dbPut } from './db';
import type { DayStatus, ElementKey, JudgeChecks, Session } from './types';
import { todayStr } from './utils';

export interface PracticeInput {
  materialId: string;
  episode: string;
  feature: 'shadow' | 'retell';
  /** 讲故事时自动数出的卡壳次数 */
  stalls?: number | null;
  startedAt: number;
}

/** 做完一项就写一次；同一天同一集再练会合并，不会互相覆盖 */
export async function markPractice(input: PracticeInput): Promise<Session> {
  const date = todayStr();
  const id = `${date}-${input.materialId}`;
  const prev = await dbGet<Session>('sessions', id);
  const base: Session = prev ?? {
    id,
    date,
    materialId: input.materialId,
    episode: input.episode,
    shadow: false,
    retell: false,
    stalls: null,
    sentences: null,
    elements: [],
    status: null,
    steps: [],
    startedAt: input.startedAt,
    finishedAt: Date.now(),
  };
  const next: Session = {
    ...base,
    episode: input.episode || base.episode,
    shadow: base.shadow || input.feature === 'shadow',
    retell: base.retell || input.feature === 'retell',
    stalls: input.feature === 'retell' ? (input.stalls ?? null) : base.stalls,
    steps: [...new Set([...base.steps, input.feature])],
    finishedAt: Date.now(),
  };
  await dbPut('sessions', next);
  return next;
}

/** 报告里家长勾完五项之后的建议：达标 / 补问一句 / 换个方式 */
export function evaluate(sentences: number, elements: ElementKey[], stalls: number): DayStatus {
  const allPass = sentences >= 5 && elements.length >= 4 && stalls <= 2;
  if (allPass) return 'pass';
  if (sentences >= 5 && stalls <= 2) return 'ask';
  return 'downgrade';
}

/** 家长在报告里改句数 / 五要素，存回这一天的记录 */
export async function saveJudge(session: Session, checks: JudgeChecks): Promise<Session> {
  const next: Session = {
    ...session,
    sentences: checks.sentences,
    elements: checks.elements,
    stalls: checks.stalls,
    status: evaluate(checks.sentences, checks.elements, checks.stalls),
  };
  await dbPut('sessions', next);
  return next;
}
