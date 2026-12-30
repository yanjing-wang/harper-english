// 录音里的开口情况：有效开口时长、长停顿次数、平均音量
// 采样来自 VoiceRecorder 每 200ms 一次的音量，-1 表示家长手动暂停的那一段（既不算说话也不算停顿）
import type { TalkStats } from './types';

export const SAMPLE_MS = 200;
/** 低于这个音量认为没在说话（RMS，0~1） */
export const SPEECH_RMS = 0.01;
/** 平均音量低于这个值提示"偏小" */
export const QUIET_RMS = 0.02;

export interface TalkStatsOptions {
  /** 超过多少毫秒的静音算一次长停顿 */
  stallMs?: number;
  sampleMs?: number;
}

export function computeTalkStats(samples: number[], opts: TalkStatsOptions = {}): TalkStats {
  const stallMs = opts.stallMs ?? 3000;
  const sampleMs = opts.sampleMs ?? SAMPLE_MS;
  let speakSamples = 0;
  let sum = 0;
  let silentRun = 0;
  let longPauses = 0;

  const closeRun = () => {
    if (silentRun > 0 && silentRun * sampleMs >= stallMs) longPauses += 1;
    silentRun = 0;
  };

  for (const v of samples) {
    if (v < 0) {
      // 手动暂停：这一段不计入任何指标，也顺便把静音 run 断开
      closeRun();
      continue;
    }
    if (v >= SPEECH_RMS) {
      closeRun();
      speakSamples += 1;
      sum += v;
    } else {
      silentRun += 1;
    }
  }
  closeRun();

  const avgRms = speakSamples > 0 ? sum / speakSamples : 0;
  return {
    speakMs: speakSamples * sampleMs,
    longPauses,
    avgRms,
    quiet: speakSamples > 0 && avgRms < QUIET_RMS,
    stallMs,
    sampleMs,
  };
}
