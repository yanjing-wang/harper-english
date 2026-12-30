// 当前集：家长在素材库点「练这集」选定，存在本机；没选过就自动兜底
import type { Material } from './types';

const KEY = 'fs.current.v1';

export function getCurrentId(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

export function setCurrentId(id: string): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* 存不了就算了，至少本次能用 */
  }
}

export function clearCurrentId(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** 兜底：最早导入的还没通过的那集；都通过了就取最早一集 */
export function fallbackMaterial(list: Material[]): Material | null {
  const sorted = [...list].sort((a, b) => a.createdAt - b.createdAt);
  return sorted.find((m) => !m.passedAt) ?? sorted[0] ?? null;
}

/** 解析当前集：存过且还在就用它；不在了就兜底并告诉调用方 */
export function resolveCurrent(list: Material[]): {
  material: Material | null;
  storedId: string;
  missing: boolean;
} {
  const storedId = getCurrentId();
  if (storedId) {
    const hit = list.find((m) => m.id === storedId);
    if (hit) return { material: hit, storedId, missing: false };
    return { material: fallbackMaterial(list), storedId, missing: list.length > 0 };
  }
  return { material: fallbackMaterial(list), storedId: '', missing: false };
}
