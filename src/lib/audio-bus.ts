// 全局媒体收口：所有 new Audio 都从这里登记，路由切换/页面卸载时统一停掉，
// 避免回放跟着跑到后台（尤其是录音结束页点回放后直接返回）
// v18 起再加一把"唯一播放位"：任何时刻只允许一条声音在播，新的一开口就把上一条停掉
const live = new Set<HTMLAudioElement>();

/** 登记一个正在播的 Audio，结束后自动摘掉 */
export function trackAudio(a: HTMLAudioElement): void {
  live.add(a);
  const drop = () => {
    live.delete(a);
  };
  a.addEventListener('ended', drop);
  a.addEventListener('error', drop);
}

/** 当前占着播放位的那一路的"停下来"函数 */
let currentStop: (() => void) | null = null;

/**
 * 抢占唯一播放位：先停掉上一条（回放 / 老师原声 / 合成音都算），再登记自己。
 * 返回一个注销函数，播放结束或主动停时调用。
 */
export function claimAudio(stop: () => void): () => void {
  const prev = currentStop;
  currentStop = null;
  if (prev) {
    try {
      prev();
    } catch {
      /* 上一条停不下来也不影响新的 */
    }
  }
  currentStop = stop;
  return () => {
    if (currentStop === stop) currentStop = null;
  };
}

/** 停掉当前占位的那一路（不碰其它已登记的 Audio） */
export function stopCurrentSource(): void {
  const s = currentStop;
  currentStop = null;
  if (s) {
    try {
      s();
    } catch {
      /* 忽略 */
    }
  }
}

/** 暂停并清掉 src：脚本创建的 Audio + 页面里的 <audio>/<video> 一起收 */
export function stopAllAudio(): void {
  stopCurrentSource();
  for (const a of live) {
    try {
      a.onended = null;
      a.pause();
      a.currentTime = 0;
      a.removeAttribute('src');
      a.load();
    } catch {
      /* 忽略 */
    }
  }
  live.clear();
  document.querySelectorAll('audio,video').forEach((el) => {
    const m = el as HTMLMediaElement;
    try {
      m.pause();
      m.currentTime = 0;
      m.removeAttribute('src');
      m.load();
    } catch {
      /* 忽略 */
    }
  });
}
