// 浏览器自带语音合成（en-US）：本地合成，不联网、不上传
let cachedVoice: SpeechSynthesisVoice | null = null;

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
}
