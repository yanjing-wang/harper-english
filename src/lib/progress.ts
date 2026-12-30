// 练习中途的续接提示：只记"这一集的哪一项练到一半"。
// 录音本身不落盘（浏览器里录到一半的音频拿不回来），所以只做轻提示，不假装能恢复。
import { todayStr } from './utils';

export interface ResumeState {
  materialId: string;
  feature: 'shadow' | 'retell';
  at: number;
}

const KEY = 'fs.v4.resume';

export function loadResume(): ResumeState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as ResumeState;
    if (!s?.materialId) return null;
    // 只提示今天的，隔天就没意义了
    if (new Date(s.at).toDateString() !== new Date(todayStr().replace(/-/g, '/')).toDateString()) return null;
    return s;
  } catch {
    return null;
  }
}

export function saveResume(materialId: string, feature: 'shadow' | 'retell'): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ materialId, feature, at: Date.now() }));
  } catch {
    // 忽略
  }
}

export function clearResume(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}
