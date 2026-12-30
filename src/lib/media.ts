// 读取本地媒体文件的时长（Safari 对部分 webm/mp4 需要 seek 一下才给 duration）
export function probeDuration(file: Blob): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement('video');
    let settled = false;
    const done = (d: number) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(d) && d > 0 ? d : 0);
    };
    const timer = window.setTimeout(() => done(el.duration), 6000);
    el.preload = 'metadata';
    el.muted = true;
    el.playsInline = true;
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        window.clearTimeout(timer);
        done(el.duration);
        return;
      }
      // 流式文件时长是 Infinity，跳到很后面逼它算出来
      el.currentTime = 1e7;
    };
    el.ondurationchange = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        window.clearTimeout(timer);
        done(el.duration);
      }
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    el.src = url;
  });
}

export function stripExt(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/** 录音/视频的统一文件名 */
export function safeFileName(name: string): string {
  return name.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
}
