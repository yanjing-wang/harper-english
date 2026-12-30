// 全局数据类型
export type ID = string;

/** 家长导入的一集素材（视频或音频），二进制直接存 IndexedDB */
export interface Material {
  id: ID;
  episode: string; // 家长自己标的集号，例如 "S1E03"
  title: string; // 显示名，例如 "第 3 集  muddy puddles"
  fileName: string;
  mimeType: string;
  size: number;
  duration: number; // 秒
  blob: Blob;
  createdAt: number;
  /** 家长听完录音后手动点"这集算过"的时间 */
  passedAt?: number;
  /** 挑战关每道题对应九宫格第几格（0~8），没设就按顺序 */
  bindings?: number[];
  /** 导入过的老师原声名字（备份恢复后据此提示重新导入） */
  audioName?: string;
  audioSize?: number;
}

/** 逐句片段（v4 起不再要求家长切片，保留结构只为兼容旧备份） */
export interface Clip {
  id: ID;
  materialId: ID;
  order: number;
  start: number; // 秒
  end: number; // 秒
  text: string;
  createdAt: number;
}

/** 一条录音只有两种：整集跟我读 / 看图讲故事 */
export type RecordingKind = 'shadow' | 'retell';

/** 录音过程中的开口情况，用于"有效开口 / 长停顿 / 音量偏小"三个状态 */
export interface TalkStats {
  speakMs: number; // 有效开口时长
  longPauses: number; // 超过阈值的停顿次数
  avgRms: number; // 平均音量（0~1 的 RMS）
  quiet: boolean; // 平均音量偏小
  stallMs: number; // 这次判定长停顿用的阈值
  sampleMs: number; // 采样间隔
}

/** 一条录音。blob 存 IndexedDB，URL 每次用时临时生成 */
export interface Recording {
  id: ID;
  date: string; // YYYY-MM-DD
  materialId: ID | null;
  kind: RecordingKind;
  label: string;
  blob: Blob;
  mimeType: string;
  ext: string;
  durationMs: number;
  refDurationMs: number | null; // 旧版原句时长，v4 不再使用，保留兼容
  stats: TalkStats | null;
  sessionId: string | null;
  createdAt: number;
  /** 讲故事这一遍点了几次提示（只记录，不评价） */
  hints?: number;
  /** 讲故事模式：热身关 / 挑战关 / 大魔王；unknown = 老数据认不出来，不参与任何关卡的回放 */
  mode?: 'practice' | 'assess' | 'final' | 'unknown';
  /** 挑战关逐题录音：第几题（0 开始），没有这个字段就是整段录音 */
  questionIndex?: number;
  /** 挑战关逐题录音：这道题的问题原文，结束页列表用 */
  question?: string;
  /** 挑战模式：答了几题、跳过哪几题、每题停留毫秒 */
  answered?: number;
  skipped?: number[];
  dwellMs?: number[];
}

/** 九宫格里的一个候选画面 */
export interface StoryFrame {
  time: number; // 画面所在秒数
  blob: Blob; // 约 480px 宽的 JPEG
}

/** 一集的九宫格故事板：后台生成，失败可重试，不阻塞练习 */
export interface Storyboard {
  materialId: ID;
  status: 'pending' | 'ready' | 'error';
  progress: number; // 0~1
  error: string;
  frames: StoryFrame[]; // 候选帧池
  picks: number[]; // 九宫格九格 → frames 下标
  updatedAt: number;
}

/** 讲故事五要素 */
export type ElementKey = 'who' | 'what' | 'where' | 'problem' | 'ending';

export interface JudgeChecks {
  sentences: number;
  elements: ElementKey[];
  stalls: number;
}

/** pass 达标 / ask 补问一句 / downgrade 降级 */
export type DayStatus = 'pass' | 'ask' | 'downgrade';

/** 一天练了什么。跟我读和讲故事是并列的，做了什么就记什么 */
export interface Session {
  id: string; // `${date}-${materialId}`，同一天同一集重做会覆盖
  date: string;
  materialId: ID | null;
  episode: string;
  shadow: boolean; // 今天跟我读过
  retell: boolean; // 今天讲故事过
  stalls: number | null; // 讲故事自动数出的卡壳次数
  sentences: number | null; // 家长在报告里数的句数
  elements: ElementKey[]; // 家长勾的五要素
  status: DayStatus | null; // 由句数 / 要素 / 卡壳算出的建议
  steps: string[];
  startedAt: number;
  finishedAt: number;
}

/** 家长导入的导图页（书页照片），一集可以有多张 */
export interface GuidePage {
  id: ID;
  materialId: ID;
  blob: Blob;
  createdAt: number;
}

/** 讲故事的一个提问节点 */
export interface RetellNode {
  key: string; // 节点词，例如 raining
  question: string; // 英文问题
  starter: string; // 句首半句
  keyword: string; // 关键词
  model: string; // 完整示范句
}


/** srt 题库里的一道题：问题、标准答案、句首、关键词、原声时间（先存着，暂不播放） */
export interface BankQuestion {
  q: string;
  answer: string;
  starter: string;
  keyword: string;
  startMs?: number;
  endMs?: number;
}

/** 一集的 srt 题库：Part one → 热身关，Part two → 挑战关，Part three → 参考答案 */
export interface SrtBank {
  materialId: ID;
  teacherName: string;
  studentName?: string;
  /** 原始字幕文本，备份里一起带走 */
  teacherText?: string;
  studentText?: string;
  warmup: BankQuestion[];
  challenge: BankQuestion[];
  reference: string[];
  createdAt: number;
}

/** 老师原声：一个 mp3，按 srt 时间范围切片播放 */
export interface TeacherAudio {
  materialId: ID;
  blob: Blob;
  name: string;
  size: number;
  createdAt: number;
}
