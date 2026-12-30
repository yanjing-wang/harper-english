// 浏览器自带语音合成：本地发音，不联网、不上传
import { claimAudio } from './audio-bus';

let cached: SpeechSynthesisVoice | null = null;
// 单词/动词发音也占着唯一播放位
let releaseSlot: (() => void) | null = null;

function synth(): SpeechSynthesis | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  return window.speechSynthesis;
}

/** 优先挑 en-US 的本地语音 */
function pickVoice(): SpeechSynthesisVoice | null {
  if (cached) return cached;
  const s = synth();
  if (!s) return null;
  const list = s.getVoices().filter((v) => /^en[-_]US/i.test(v.lang));
  const best = list.find((v) => v.localService) ?? list[0] ?? null;
  cached = best;
  return best;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  // Safari 的语音列表是异步加载的，加载完再挑一次
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    cached = null;
    pickVoice();
  });
}

export const speechSupported = (): boolean => !!synth();

export function stopSpeak(): void {
  const s = synth();
  if (s) s.cancel();
  releaseSlot?.();
  releaseSlot = null;
}

/** 朗读一个英文词/短语；rate 0.7 就是慢速 */
export function speak(text: string, rate = 1): void {
  const s = synth();
  if (!s || !text) return;
  s.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-US';
  u.rate = rate;
  u.pitch = 1;
  const v = pickVoice();
  if (v) u.voice = v;
  // 抢唯一播放位：正在放录音/原声的话先停掉，避免两条声音叠在一起
  releaseSlot?.();
  const release = claimAudio(() => s.cancel());
  releaseSlot = release;
  const done = () => {
    release();
    if (releaseSlot === release) releaseSlot = null;
  };
  u.onend = done;
  u.onerror = done;
  s.speak(u);
}
