// 通用 hooks：录音、屏幕常亮、倒计时、对象 URL
import { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceRecorder, micErrorMessage, type Take } from './recorder';
import { SAMPLE_MS, SPEECH_RMS, computeTalkStats } from './stats';
import type { TalkStats } from './types';

export type RecorderStatus = 'idle' | 'starting' | 'recording';

// 正在录音的组件会把自己登记进来；路由切换时统一停掉
const ACTIVE_RECORDERS = new Set<() => void>();

/** 停掉所有正在进行的录音；返回是否真的停了一个 */
export function stopAllRecordings(): boolean {
  if (ACTIVE_RECORDERS.size === 0) return false;
  [...ACTIVE_RECORDERS].forEach((fn) => fn());
  ACTIVE_RECORDERS.clear();
  return true;
}

export interface RecorderApi {
  status: RecorderStatus;
  elapsedMs: number;
  error: string | null;
  take: Take | null;
  /** 录音中实时算出的开口情况，停下来之后就定格 */
  liveStats: TalkStats;
  /** 当前已经连续静音多久（毫秒）；手动暂停不算 */
  silenceMs: number;
  /** 返回 true 表示麦克风已经录起来了 */
  start: () => Promise<boolean>;
  stop: () => Promise<Take | null>;
  /** 立刻停掉麦克风并丢弃这次录音（跳过、重录都用它） */
  cancel: () => Promise<void>;
  /** 手动暂停时段不算卡壳（跟我读暂停时用） */
  markPaused: (paused: boolean) => void;
  reset: () => void;
  clearError: () => void;
}

const EMPTY_STATS: TalkStats = {
  speakMs: 0,
  longPauses: 0,
  avgRms: 0,
  quiet: false,
  stallMs: 3000,
  sampleMs: 200,
};

/** 末尾连续静音了多久：手动暂停(-1)或开口都会把这段打断 */
function tailSilenceMs(samples: number[]): number {
  let run = 0;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    const v = samples[i];
    if (v < 0 || v >= SPEECH_RMS) break;
    run += 1;
  }
  return run * SAMPLE_MS;
}

/** 录音 hook：到最长时长、切后台、麦克风被收走都会自动收尾并把已录到的部分交回 */
export function useRecorder(
  opts: {
    maxMs?: number;
    /** 停顿多久算一次"卡壳/长停顿"，默认 3 秒 */
    stallMs?: number;
    onAutoStop?: (take: Take | null, reason: 'max' | 'hidden' | 'ended') => void;
  } = {},
): RecorderApi {
  const [status, setStatus] = useState<RecorderStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [take, setTake] = useState<Take | null>(null);
  const [liveStats, setLiveStats] = useState<TalkStats>(EMPTY_STATS);
  const [silenceMs, setSilenceMs] = useState(0);
  const engineRef = useRef<VoiceRecorder | null>(null);
  const startedAtRef = useRef(0);
  const takeRef = useRef<Take | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const finishRef = useRef<(reason: 'max' | 'hidden' | 'ended') => void>(() => {});

  const setTakeSafe = useCallback((next: Take | null) => {
    if (takeRef.current?.url) URL.revokeObjectURL(takeRef.current.url);
    takeRef.current = next;
    setTake(next);
  }, []);

  const stop = useCallback(async (): Promise<Take | null> => {
    const engine = engineRef.current;
    if (!engine) return null;
    engineRef.current = null;
    const t = await engine.stop();
    setStatus('idle');
    setSilenceMs(0);
    setElapsedMs(t?.durationMs ?? 0);
    if (t) {
      setTakeSafe(t);
      setLiveStats(computeTalkStats(t.samples, { stallMs: optsRef.current.stallMs ?? 3000 }));
    }
    return t;
  }, [setTakeSafe]);

  finishRef.current = (reason: 'max' | 'hidden' | 'ended') => {
    if (!engineRef.current) return;
    void stop().then((t) => {
      if (reason === 'hidden') setError('刚才屏幕熄灭/切到了别的 App，录音已经帮你停下来了。');
      optsRef.current.onAutoStop?.(t, reason);
    });
  };

  const start = useCallback(async (): Promise<boolean> => {
    if (engineRef.current) return true;
    setError(null);
    setStatus('starting');
    setLiveStats({ ...EMPTY_STATS, stallMs: optsRef.current.stallMs ?? 3000 });
    setSilenceMs(0);
    const engine = new VoiceRecorder();
    engine.onUnexpectedStop = () => finishRef.current('ended');
    try {
      await engine.start();
      engineRef.current = engine;
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      setStatus('recording');
      return true;
    } catch (e) {
      engine.cancel();
      setStatus('idle');
      setError(micErrorMessage(e));
      return false;
    }
  }, []);

  const cancel = useCallback(async () => {
    const engine = engineRef.current;
    engineRef.current = null;
    if (engine) await engine.stop();
    setStatus('idle');
    setElapsedMs(0);
    setSilenceMs(0);
    setTakeSafe(null);
    setLiveStats({ ...EMPTY_STATS, stallMs: optsRef.current.stallMs ?? 3000 });
    setError(null);
  }, [setTakeSafe]);

  const reset = useCallback(() => {
    setTakeSafe(null);
    setElapsedMs(0);
    setSilenceMs(0);
    setLiveStats({ ...EMPTY_STATS, stallMs: optsRef.current.stallMs ?? 3000 });
    setError(null);
  }, [setTakeSafe]);

  // 录音中登记到全局，路由切换/页面卸载时能把它停掉，不留后台录音
  const cancelRef = useRef(cancel);
  cancelRef.current = cancel;
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(() => {
    if (status !== 'recording' && status !== 'starting') return;
    const fn = () => {
      void cancelRef.current();
    };
    ACTIVE_RECORDERS.add(fn);
    return () => {
      ACTIVE_RECORDERS.delete(fn);
    };
  }, [status]);
  useEffect(
    () => () => {
      void stopRef.current();
    },
    [],
  );

  const markPaused = useCallback((paused: boolean) => {
    engineRef.current?.markPaused(paused);
  }, []);

  // 计时 + 实时开口情况 + 到点自动停
  useEffect(() => {
    if (status !== 'recording') return;
    const maxMs = optsRef.current.maxMs ?? Infinity;
    const id = window.setInterval(() => {
      const ms = Date.now() - startedAtRef.current;
      setElapsedMs(ms);
      const engine = engineRef.current;
      if (engine) {
        const samples = engine.getSamples();
        setLiveStats(computeTalkStats(samples, { stallMs: optsRef.current.stallMs ?? 3000 }));
        // 挑战关用它判断"停了 8 秒"，只提示不强停
        setSilenceMs(tailSilenceMs(samples));
      }
      if (ms >= maxMs) finishRef.current('max');
    }, 250);
    return () => window.clearInterval(id);
  }, [status]);

  // 熄屏 / 切后台：尽量把已经录到的存下来，标记中断原因
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden' && engineRef.current) finishRef.current('hidden');
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
  }, []);

  // 离开页面时释放麦克风与临时 URL
  useEffect(() => {
    return () => {
      engineRef.current?.cancel();
      engineRef.current = null;
      if (takeRef.current?.url) URL.revokeObjectURL(takeRef.current.url);
    };
  }, []);

  return {
    status,
    elapsedMs,
    error,
    take,
    liveStats,
    silenceMs,
    start,
    stop,
    cancel,
    markPaused,
    reset,
    clearError: () => setError(null),
  };
}

/** 练习时保持屏幕常亮（不支持的环境自动忽略） */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const api = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock;
    if (!api?.request) return;
    let sentinel: { release: () => Promise<void> } | null = null;
    let disposed = false;
    const request = async () => {
      try {
        const s = await api.request('screen');
        if (disposed) {
          void s.release().catch(() => {});
          return;
        }
        sentinel = s;
      } catch {
        // iOS 上偶尔失败，不影响练习
      }
    };
    void request();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void request();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisible);
      void sentinel?.release().catch(() => {});
    };
  }, [active]);
}

/** 倒计时（秒）。刷新页面会从头开始，练习进度本身不会丢 */
export function useCountdown(totalSeconds: number) {
  const [left, setLeft] = useState(totalSeconds);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const endAtRef = useRef(0);

  const start = useCallback(() => {
    endAtRef.current = Date.now() + left * 1000;
    setRunning(true);
    setFinished(false);
  }, [left]);

  const pause = useCallback(() => {
    setRunning(false);
    setLeft(Math.max(0, Math.round((endAtRef.current - Date.now()) / 1000)));
  }, []);

  const reset = useCallback(() => {
    setRunning(false);
    setFinished(false);
    setLeft(totalSeconds);
  }, [totalSeconds]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const rest = Math.max(0, (endAtRef.current - Date.now()) / 1000);
      setLeft(Math.ceil(rest));
      if (rest <= 0) {
        setRunning(false);
        setFinished(true);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [running]);

  return { left, running, finished, start, pause, reset, elapsed: totalSeconds - left };
}

/** Blob → 临时 URL，组件卸载时自动回收 */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}

/** 判断是不是 iPad / iOS，用于个别提示文案 */
export const isIOS =
  typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
export const isStandalone =
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true);
