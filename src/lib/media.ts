// 读取本地媒体文件的信息，并把读不出来的原因分清楚（给家长看得懂的话）

export type ProbeResult = {
  /** 时长（秒）；0 表示没读出来 */
  duration: number;
  /** 8 秒还没等到 loadedmetadata */
  timedOut: boolean;
  /** video.error.code：1 中断 / 2 读一半断了 / 3 解码失败 / 4 格式不支持；0 表示没报错 */
  errorCode: number;
  /** canPlayType 对容器类型的回答：'probably' | 'maybe' | ''（空串＝系统说不支持） */
  canPlay: string;
};

const CODEC_HINT = 'Safari 不支持这个编码，常见是 H.265/HEVC 或 AV1，转成 H.264 的 MP4 就行';

/** 按错误码给人话；返回空串表示没有可说的 */
export function describeErrorCode(code: number): string {
  switch (code) {
    case 1:
      return '读到一半被中断了，再选一次这个文件试试';
    case 2:
      return '文件读到一半断了，可能没拷完整，重新拷一次试试';
    case 3:
      return '这个文件的视频部分解码不了，可能文件坏了，转成 H.264 的 MP4 就行';
    case 4:
      return CODEC_HINT;
    default:
      return '';
  }
}

/** 把 probe 结果翻译成一句人话 + 一行小字（错误码） */
export function describeProbe(r: ProbeResult): { msg: string; detail: string } {
  const detail = r.errorCode > 0 ? `video.error.code = ${r.errorCode}` : r.timedOut ? '8 秒没读到文件信息' : '';
  if (r.errorCode > 0) {
    const msg = describeErrorCode(r.errorCode) || `这个文件播不了（错误代码 ${r.errorCode}），转成 H.264 的 MP4 试试`;
    return { msg, detail };
  }
  if (r.canPlay === '') return { msg: CODEC_HINT, detail: 'canPlayType 说不支持这个容器' };
  if (r.timedOut) return { msg: '这个文件读得太慢或格式不标准，换个 MP4 试试', detail };
  return { msg: '这个文件的时长读不出来，格式不标准；可以先导进来试试，播放不受影响', detail };
}

/**
 * 读元数据。8 秒没消息、报错、时长非法都算失败，但不会抛异常，
 * 由调用方决定是换文件还是「仍然导入」。
 */
export function probeMedia(file: Blob, timeoutMs = 8000): Promise<ProbeResult> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    let settled = false;
    let timer = 0;
    const finish = (timedOut: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      const duration = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 0;
      const out: ProbeResult = {
        duration,
        timedOut,
        errorCode: el.error?.code ?? 0,
        canPlay: el.canPlayType(file.type || 'video/mp4'),
      };
      el.removeAttribute('src');
      el.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    timer = window.setTimeout(() => finish(true), timeoutMs);
    el.preload = 'metadata';
    el.muted = true;
    el.playsInline = true;
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        finish(false);
        return;
      }
      // 流式文件时长是 Infinity，跳到很后面逼它算出来
      el.currentTime = 1e7;
    };
    el.ondurationchange = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) finish(false);
    };
    el.onerror = () => finish(false);
    el.src = url;
  });
}

/** 只要时长（补齐视频等场景） */
export async function probeDuration(file: Blob): Promise<number> {
  return (await probeMedia(file)).duration;
}

export function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/** 文件名看不出是哪一集：IMG_1234 / VID_0012，或者根本没有 S01E02 这类集号 */
export function looksUnnamedFile(name: string): boolean {
  const base = stripExt(name);
  if (/^(IMG|VID|MOV|DSC|PXL|GOPR)[_-]?\d/i.test(base)) return true;
  return !/S\d{1,2}\s*E\d{1,3}/i.test(base);
}

/** 录音/视频的统一文件名 */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
}
