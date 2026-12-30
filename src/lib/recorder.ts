// 录音：MediaRecorder，兼容 Safari（audio/mp4）与 Chrome（audio/webm）
// 时长用开始/结束时间自己算，避免 webm 元数据里 duration 为 Infinity
// v4 起另外记录每 200ms 的音量采样，用来算有效开口时长、长停顿、音量大小
export interface Take {
  blob: Blob;
  mimeType: string;
  ext: string;
  durationMs: number;
  url: string;
  /** 整段几乎没声音（麦克风静音/没戴好） */
  silent: boolean;
  /** 音量采样序列（RMS），-1 表示手动暂停的时段 */
  samples: number[];
}

export const SAMPLE_MS = 200;

export function pickAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') return { mimeType: '', ext: 'webm' };
  const candidates = [
    { mimeType: 'audio/mp4;codecs=mp4a.40.2', ext: 'm4a' },
    { mimeType: 'audio/mp4', ext: 'm4a' },
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
    { mimeType: 'audio/ogg', ext: 'ogg' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported?.(c.mimeType)) return c;
    } catch {
      // 忽略，继续试下一个
    }
  }
  return { mimeType: '', ext: 'webm' };
}

export function micErrorMessage(e: unknown): string {
  const err = e as DOMException | undefined;
  const name = err?.name ?? '';
  if (!window.isSecureContext) {
    return '当前地址不能录音。录音需要 HTTPS（或本机 localhost）。';
  }
  if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return '这个浏览器不支持录音，建议用 Safari 或 Chrome 打开。';
  }
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '麦克风被拦住了。点地址栏左侧的图标 → 允许麦克风，再点一次开始。';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return '没有找到麦克风，看看 iPad 是不是接了耳机。';
    case 'NotReadableError':
    case 'TrackStartError':
      return '麦克风正被别的 App 占着，先关掉录音/通话，再试一次。';
    case 'OverconstrainedError':
      return '麦克风不满足录音参数，换一个设备再试。';
    default:
      return `录音没启动成功（${name || '未知原因'}），再点一次试试。`;
  }
}

async function getMicStream(): Promise<MediaStream> {
  // 跟我读要一边外放原声一边录，回声消除和降噪一定要打开，否则会把原声录进去
  const base = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: base });
  } catch (e) {
    const name = (e as DOMException)?.name;
    // 某些老设备不接受这些约束，退回到最宽松的写法
    if (name === 'OverconstrainedError' || name === 'NotSupportedError') {
      return navigator.mediaDevices.getUserMedia({ audio: true });
    }
    throw e;
  }
}

export class VoiceRecorder {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: BlobPart[] = [];
  private startedAt = 0;
  private mime = pickAudioMime();
  private audioCtx: AudioContext | null = null;
  private sampleTimer = 0;
  private peak = 0;
  private paused = false;
  /** 音量采样序列，-1 = 手动暂停时段 */
  private samples: number[] = [];
  /** 录音中麦克风被系统收走（切后台、来电等） */
  onUnexpectedStop: (() => void) | null = null;

  get active(): boolean {
    return this.rec?.state === 'recording';
  }

  async start(): Promise<void> {
    if (this.active) return;
    this.mime = pickAudioMime();
    this.stream = await getMicStream();
    const rec = this.mime.mimeType
      ? new MediaRecorder(this.stream, { mimeType: this.mime.mimeType })
      : new MediaRecorder(this.stream);
    this.chunks = [];
    this.samples = [];
    this.paused = false;
    this.peak = 0;
    rec.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) this.chunks.push(ev.data);
    };
    rec.onerror = () => {
      this.onUnexpectedStop?.();
    };
    // 每 500ms 切一片，长录音也不会一次性占满内存；中途被打断还能留下前面的分片
    rec.start(500);
    this.rec = rec;
    this.startedAt = Date.now();
    this.stream.getAudioTracks().forEach((track) => {
      track.onended = () => this.onUnexpectedStop?.();
    });
    this.watchVolume();
  }

  /** 家长点了暂停：这段录音里虽然有静音，但不算卡壳 */
  markPaused(paused: boolean): void {
    this.paused = paused;
  }

  getSamples(): number[] {
    return this.samples;
  }

  /** 用 AnalyserNode 每 200ms 采一次音量，判断开口与停顿 */
  private watchVolume(): void {
    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx || !this.stream) return;
      const ctx = new Ctx();
      void ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(this.stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      this.audioCtx = ctx;
      this.sampleTimer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i] * data[i];
        const rms = Math.sqrt(sum / data.length);
        this.peak = Math.max(this.peak, rms);
        this.samples.push(this.paused ? -1 : rms);
      }, SAMPLE_MS);
    } catch {
      // 老设备不支持 WebAudio 分析就算了，不影响录音
    }
  }

  private stopVolumeWatch(): void {
    window.clearInterval(this.sampleTimer);
    this.sampleTimer = 0;
    const ctx = this.audioCtx;
    this.audioCtx = null;
    if (ctx) void ctx.close().catch(() => {});
  }

  async stop(): Promise<Take | null> {
    const rec = this.rec;
    if (!rec) return null;
    const durationMs = Math.max(0, Date.now() - this.startedAt);
    const done = new Promise<Blob | null>((resolve) => {
      rec.onstop = () => {
        if (this.chunks.length === 0) {
          resolve(null);
          return;
        }
        resolve(new Blob(this.chunks, { type: this.mime.mimeType || 'audio/webm' }));
      };
    });
    try {
      if (rec.state !== 'inactive') rec.stop();
    } catch {
      // 已经停了就忽略
    }
    const blob = await done;
    const peak = this.peak;
    const samples = this.samples.slice();
    this.cleanup();
    if (!blob || blob.size < 1024) return null;
    return {
      blob,
      mimeType: blob.type || 'audio/webm',
      ext: this.mime.ext,
      durationMs,
      url: URL.createObjectURL(blob),
      silent: peak < 0.006,
      samples,
    };
  }

  /** 放弃本次录音，不保留分片 */
  cancel(): void {
    const rec = this.rec;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // 忽略
      }
    }
    this.chunks = [];
    this.cleanup();
  }

  private cleanup(): void {
    this.stopVolumeWatch();
    this.stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    this.stream = null;
    this.rec = null;
  }
}
