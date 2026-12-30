// 本机占用拆成四项：音频 / 九宫格 / 录音 / 其他
import { dbAll } from './db';
import type { Clip, ContentPack, GuidePage, Material, Recording, SrtBank, Storyboard, TeacherAudio } from './types';

export interface Usage {
  audio: number;
  board: number;
  rec: number;
  other: number;
  total: number;
  quota: number;
}

const textSize = (v: unknown) => new Blob([JSON.stringify(v)]).size;

export async function usageBreakdown(): Promise<Usage> {
  const [audios, boards, recs, mats, guides, clips, banks, packs] = await Promise.all([
    dbAll<TeacherAudio>('audios'),
    dbAll<Storyboard>('storyboards'),
    dbAll<Recording>('recordings'),
    dbAll<Material>('materials'),
    dbAll<GuidePage>('guides'),
    dbAll<Clip>('clips'),
    dbAll<SrtBank>('banks'),
    dbAll<ContentPack>('packs'),
  ]);
  const sum = (arr: unknown[]) => arr.reduce<number>((n, x) => n + ((x as { blob?: Blob } | null)?.blob?.size ?? 0), 0);
  const audio = sum(audios);
  const board = boards.reduce(
    (n, b) => n + (b.picks ?? []).reduce((m, idx) => m + (b.frames[idx]?.blob?.size ?? 0), 0),
    0,
  );
  const rec = sum(recs);
  const other =
    sum(mats) +
    sum(guides) +
    sum(clips) +
    textSize(banks.map(({ teacherText, studentText, ...rest }) => ({ ...rest, len: (teacherText?.length ?? 0) + (studentText?.length ?? 0) }))) +
    textSize(packs);
  let quota = 0;
  try {
    const est = await navigator.storage?.estimate?.();
    quota = est?.quota ?? 0;
  } catch {
    quota = 0;
  }
  return { audio, board, rec, other, total: audio + board + rec + other, quota };
}
