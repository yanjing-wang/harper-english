// 路由切换 / 页面卸载时的统一收口：停掉所有音视频与合成音朗读
import { stopAllAudio } from './audio-bus';
import { stopSpeak } from './tts';

export function stopAllPlayback(): void {
  stopAllAudio();
  stopSpeak();
}
