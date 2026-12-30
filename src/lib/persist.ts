// 请求持久化存储：Safari 没有这个能力，就如实写"浏览器不保证"
export type PersistState = 'granted' | 'denied' | 'unsupported';

const KEY = 'fs.persist.v1';

export function readPersist(): PersistState | null {
  const v = localStorage.getItem(KEY);
  return v === 'granted' || v === 'denied' || v === 'unsupported' ? v : null;
}

export async function ensurePersist(): Promise<PersistState> {
  const cached = readPersist();
  if (cached) return cached;
  let state: PersistState = 'unsupported';
  try {
    const sm = navigator.storage;
    if (sm && typeof sm.persist === 'function') {
      const already = typeof sm.persisted === 'function' ? await sm.persisted() : false;
      state = already || (await sm.persist()) ? 'granted' : 'denied';
    }
  } catch {
    state = 'unsupported';
  }
  try {
    localStorage.setItem(KEY, state);
  } catch {
    // 忽略
  }
  return state;
}

export function persistText(state: PersistState | null): string {
  if (state === 'granted') return '已持久化，浏览器不会自动清掉';
  if (state === 'denied') return '未持久化，空间紧张时浏览器可能清掉';
  if (state === 'unsupported') return '浏览器不保证（Safari 没有持久化接口）';
  return '正在请求…';
}
