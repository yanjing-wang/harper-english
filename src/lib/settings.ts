// 家长设置，存 localStorage（数据量很小，不进 IndexedDB）
export interface WeekPlan {
  days: number[]; // 0 = 周日
  time: string; // "19:30"
}

export interface Settings {
  childName: string;
  defaultEpisode: string;
  weekPlan: WeekPlan | null;
  /** 讲故事时静音超过多少秒算一次卡壳，默认 5 秒 */
  stallSec: number;
  /** 讲故事第四层提示（完整示范句）默认关闭，家长可以开 */
  showModel: boolean;
  /** 每周日第一次打开时提醒导出备份 */
  backupReminder: boolean;
}

const KEY = 'fs.settings.v1';

export const DEFAULT_SETTINGS: Settings = {
  childName: '宝贝',
  defaultEpisode: '',
  weekPlan: null,
  stallSec: 5,
  showModel: false,
  backupReminder: true,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const stallSec = Number(parsed.stallSec);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      stallSec: Number.isFinite(stallSec) && stallSec >= 2 && stallSec <= 15 ? stallSec : DEFAULT_SETTINGS.stallSec,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch: Partial<Settings>): Settings {
  const next = { ...loadSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 隐私模式下可能写不进去，静默失败即可
  }
  return next;
}
