// 浏览器自带语音合成（en-US）：本地合成，不联网、不上传
import { claimAudio } from './audio-bus';

let cachedVoice: SpeechSynthesisVoice | null = null;
// 合成音也占着唯一的播放位；停的时候要把它让出来
let releaseSlot: (() => void) | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  if (cachedVoice) return cachedVoice;
  const list = window.speechSynthesis.getVoices();
  const en = list.filter((v) => /^en[-_]?/i.test(v.lang));
  cachedVoice =
    en.find((v) => /en[-_]US/i.test(v.lang) && /Samantha|Google|Natural|Microsoft/i.test(v.name)) ??
    en.find((v) => /en[-_]US/i.test(v.lang)) ??
    en[0] ??
    null;
  return cachedVoice;
}

/** 念一句英文，返回是否真的发出了（不支持的环境返回 false） */
export function speakEn(text: string, rate = 0.92): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  try {
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = rate;
    u.pitch = 1;
    const v = pickVoice();
    if (v) u.voice = v;
    // 抢唯一播放位：录音回放 / 老师原声正在响就先停掉
    releaseSlot?.();
    const release = claimAudio(() => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        /* 忽略 */
      }
    });
    releaseSlot = release;
    const done = () => {
      release();
      if (releaseSlot === release) releaseSlot = null;
    };
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

export function stopSpeak(): void {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // 忽略
  }
  releaseSlot?.();
  releaseSlot = null;
}
