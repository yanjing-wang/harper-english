// 本地场景检测 + 九宫格故事板
// 思路：在本地把整集视频按时间抽帧（不上传），比较相邻画面的亮度差找"换场景"的点，
// 再从每段里挑一张代表帧，凑够 9 张压成约 480px 宽的 JPEG 存 IndexedDB。
// 生成过程放在后台跑（每帧之间让出主线程），不挡着孩子去跟我读。
import { dbPut, getStoryboard } from './db';
import type { Material, Storyboard, StoryFrame } from './types';

const TARGET = 9; // 九宫格
const FRAME_W = 480; // 存下来的宽度，够 iPad 看清又不占空间
const LUMA_W = 32;
const LUMA_H = 18;
const JPEG_Q = 0.72;

interface Candidate {
  time: number;
  blob: Blob;
  luma: Float32Array;
}

type Listener = (board: Storyboard) => void;
const running = new Set<string>();
const listeners = new Map<string, Set<Listener>>();

export const isStoryboardRunning = (id: string): boolean => running.has(id);

export function subscribeStoryboard(materialId: string, cb: Listener): () => void {
  const set = listeners.get(materialId) ?? new Set<Listener>();
  set.add(cb);
  listeners.set(materialId, set);
  return () => {
    set.delete(cb);
    if (set.size === 0) listeners.delete(materialId);
  };
}

let lastWrite = 0;
async function publish(board: Storyboard, force = false): Promise<void> {
  const set = listeners.get(board.materialId);
  set?.forEach((cb) => cb(board));
  const now = Date.now();
  if (force || now - lastWrite > 450) {
    lastWrite = now;
    await dbPut('storyboards', board).catch(() => {});
  }
}

function seekTo(video: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      video.removeEventListener('seeked', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 2500);
    video.addEventListener('seeked', finish);
    try {
      video.currentTime = t;
    } catch {
      finish();
    }
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.src = url;
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    const timer = window.setTimeout(() => reject(new Error('视频读不出来，换一个 mp4 试试')), 15000);
    const fail = () => {
      window.clearTimeout(timer);
      // 带上错误码，家长拿去问人时能说清楚是哪一类
      const code = v.error?.code;
      reject(new Error(code ? `视频读不出来（错误代码 ${code}），换一个 mp4 试试` : '视频读不出来，换一个 mp4 试试'));
    };
    v.onloadeddata = () => {
      window.clearTimeout(timer);
      resolve(v);
    };
    v.onerror = fail;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/jpeg', JPEG_Q);
  });
}

/** 在 32×18 的网格上取亮度，用来比较两张画面差多少 */
function readLuma(ctx: CanvasRenderingContext2D, w: number, h: number): Float32Array {
  const data = ctx.getImageData(0, 0, w, h).data;
  const out = new Float32Array(LUMA_W * LUMA_H);
  const cellW = w / LUMA_W;
  const cellH = h / LUMA_H;
  for (let gy = 0; gy < LUMA_H; gy += 1) {
    for (let gx = 0; gx < LUMA_W; gx += 1) {
      let sum = 0;
      let n = 0;
      const x0 = Math.floor(gx * cellW);
      const y0 = Math.floor(gy * cellH);
      const x1 = Math.min(w, Math.ceil((gx + 1) * cellW));
      const y1 = Math.min(h, Math.ceil((gy + 1) * cellH));
      for (let y = y0; y < y1; y += 2) {
        for (let x = x0; x < x1; x += 2) {
          const i = (y * w + x) * 4;
          sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          n += 1;
        }
      }
      out[gy * LUMA_W + gx] = n > 0 ? sum / n / 255 : 0;
    }
  }
  return out;
}

function diffScore(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

/** 从候选帧里挑 9 张：先按场景段各取一张，段不够就按时间均匀补齐 */
function pickNine(cands: Candidate[]): number[] {
  const n = cands.length;
  if (n <= TARGET) return cands.map((_, i) => i);

  const scores: number[] = [];
  for (let i = 1; i < n; i += 1) scores.push(diffScore(cands[i - 1].luma, cands[i].luma));
  const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
  const variance = scores.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, scores.length);
  const threshold = Math.max(0.055, mean + Math.sqrt(variance) * 1.1);

  // 切点：画面差异明显高于平均，并且是前后几个点的局部最大值
  const cuts: number[] = [];
  for (let i = 1; i < n; i += 1) {
    const s = scores[i - 1];
    if (s < threshold) continue;
    const prev = i > 1 ? scores[i - 2] : 0;
    const next = i < n - 1 ? scores[i] : 0;
    if (s >= prev && s >= next) cuts.push(i);
  }

  const bounds = [0, ...cuts, n];
  const segs: [number, number][] = [];
  for (let i = 0; i < bounds.length - 1; i += 1) {
    if (bounds[i + 1] > bounds[i]) segs.push([bounds[i], bounds[i + 1]]);
  }

  const chosen: number[] = [];
  if (segs.length >= TARGET) {
    for (let i = 0; i < TARGET; i += 1) {
      const seg = segs[Math.round((i * (segs.length - 1)) / (TARGET - 1))];
      chosen.push(Math.floor((seg[0] + seg[1] - 1) / 2));
    }
  } else {
    for (const seg of segs) chosen.push(Math.floor((seg[0] + seg[1] - 1) / 2));
    let guard = 0;
    while (chosen.length < TARGET && guard < 500) {
      guard += 1;
      let best = -1;
      let bestGap = -1;
      for (let i = 0; i < n; i += 1) {
        if (chosen.includes(i)) continue;
        const gap = Math.min(...chosen.map((c) => Math.abs(c - i)));
        if (gap > bestGap) {
          bestGap = gap;
          best = i;
        }
      }
      if (best < 0) break;
      chosen.push(best);
    }
  }

  const uniq = [...new Set(chosen)].sort((a, b) => a - b);
  // 极端情况下不足 9 张，用没选中的帧补齐
  for (let i = 0; uniq.length < TARGET && i < n; i += 1) {
    if (!uniq.includes(i)) uniq.push(i);
  }
  return uniq.slice(0, TARGET).sort((a, b) => a - b);
}

/**
 * 生成（或重新生成）一集的九宫格。
 * 已有的帧会先留着，失败了也不影响之前能看的图。
 */
export async function ensureStoryboard(material: Material, opts: { force?: boolean } = {}): Promise<void> {
  const id = material.id;
  if (running.has(id)) return;
  const existing = await getStoryboard(id);
  if (!opts.force && existing?.status === 'ready' && existing.frames.length >= TARGET) return;
  if (material.blob.size === 0) {
    await publish(
      { materialId: id, status: 'error', progress: 0, error: '这一集的视频文件不在这台设备上，先去素材库补齐', frames: [], picks: [], updatedAt: Date.now() },
      true,
    );
    return;
  }
  if (!/^video\//i.test(material.mimeType) && !/\.(mp4|mov|m4v|webm)$/i.test(material.fileName)) {
    await publish(
      { materialId: id, status: 'error', progress: 0, error: '这一集导入的是音频，没有画面，做不了九宫格', frames: [], picks: [], updatedAt: Date.now() },
      true,
    );
    return;
  }

  running.add(id);
  let url = '';
  try {
    await publish(
      {
        materialId: id,
        status: 'pending',
        progress: 0,
        error: '',
        frames: existing?.frames ?? [],
        picks: existing?.picks ?? [],
        updatedAt: Date.now(),
      },
      true,
    );

    url = URL.createObjectURL(material.blob);
    const video = await loadVideo(url);
    const duration =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : material.duration;
    if (!duration || duration <= 0) throw new Error('拿不到这一集的时长，换一个 mp4 试试');

    const canvas = document.createElement('canvas');
    const vw = video.videoWidth || 16;
    const vh = video.videoHeight || 9;
    canvas.width = FRAME_W;
    canvas.height = Math.round((FRAME_W * vh) / vw);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('这台设备的浏览器不支持画布');

    // 3 秒左右抽一帧，最长一集抽 48 帧，够判断场景又不会太慢
    const count = Math.min(48, Math.max(12, Math.round(duration / 3)));
    const step = duration / count;
    const cands: Candidate[] = [];

    for (let i = 0; i < count; i += 1) {
      const t = Math.min(Math.max(0.05, step * i + step / 2), Math.max(0.05, duration - 0.08));
      await seekTo(video, t);
      try {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      } catch {
        // 这一帧解不出来就跳过
        continue;
      }
      const luma = readLuma(ctx, canvas.width, canvas.height);
      const blob = await canvasToBlob(canvas);
      if (blob) cands.push({ time: Number(t.toFixed(2)), blob, luma });
      // 每帧让出主线程，孩子这时已经在跟我读也不会卡
      await new Promise((r) => window.setTimeout(r, 0));
      await publish({
        materialId: id,
        status: 'pending',
        progress: ((i + 1) / count) * 0.94,
        error: '',
        frames: existing?.frames ?? [],
        picks: existing?.picks ?? [],
        updatedAt: Date.now(),
      });
    }

    if (cands.length < TARGET) throw new Error('这一集能读到的画面太少，换一个文件试试');

    const picks = pickNine(cands);
    const frames: StoryFrame[] = cands.map((c) => ({ time: c.time, blob: c.blob }));
    await publish(
      { materialId: id, status: 'ready', progress: 1, error: '', frames, picks, updatedAt: Date.now() },
      true,
    );
  } catch (e) {
    const msg = (e as Error)?.message || '生成九宫格时出错了';
    await publish(
      {
        materialId: id,
        status: 'error',
        progress: 0,
        error: msg,
        frames: existing?.frames ?? [],
        picks: existing?.picks ?? [],
        updatedAt: Date.now(),
      },
      true,
    );
  } finally {
    if (url) URL.revokeObjectURL(url);
    running.delete(id);
  }
}

/** 换一张：把这一格换成时间上最接近的、还没用到的候选帧 */
export async function swapFrame(board: Storyboard, slot: number): Promise<Storyboard> {
  const { frames, picks } = board;
  if (picks.length < TARGET || frames.length <= TARGET) return board;
  const used = new Set(picks);
  const cur = frames[picks[slot]];
  if (!cur) return board;
  let best = -1;
  let bestGap = Infinity;
  for (let i = 0; i < frames.length; i += 1) {
    if (used.has(i)) continue;
    const gap = Math.abs(frames[i].time - cur.time);
    if (gap < bestGap) {
      bestGap = gap;
      best = i;
    }
  }
  if (best < 0) return board;
  const nextPicks = picks.slice();
  nextPicks[slot] = best;
  const next: Storyboard = { ...board, picks: nextPicks, updatedAt: Date.now() };
  await publish(next, true);
  return next;
}
