// 播放器：一次只响一个的音频播放器，A/B 对比时按顺序播
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconPause, IconPlay } from './Icons';
import { claimAudio, trackAudio } from '../lib/audio-bus';

export interface AudioDeck {
  currentId: string | null;
  play: (id: string, url: string, onEnd?: () => void) => void;
  stop: () => void;
}

/** 一次只响一个的音频播放器，A/B 对比时按顺序播 */
export function useAudioDeck(): AudioDeck {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const stop = useCallback(() => {
    releaseRef.current?.();
    releaseRef.current = null;
    const a = audioRef.current;
    if (a) {
      a.onended = null;
      a.pause();
      try {
        a.currentTime = 0;
      } catch {
        /* 元数据没到时忽略 */
      }
    }
    audioRef.current = null;
    setCurrentId(null);
  }, []);

  const play = useCallback((id: string, url: string, onEnd?: () => void) => {
    const prev = audioRef.current;
    if (prev) {
      prev.onended = null;
      prev.pause();
    }
    releaseRef.current?.();
    const a = new Audio(url);
    trackAudio(a); // 登记到全局，路由切换时会被统一停掉
    audioRef.current = a;
    // 抢唯一播放位：合成音 / 老师原声还在响的话，这里会先把它停掉
    releaseRef.current = claimAudio(() => {
      a.onended = null;
      a.pause();
      try {
        a.currentTime = 0;
      } catch {
        /* 忽略 */
      }
      if (audioRef.current === a) {
        audioRef.current = null;
        setCurrentId(null);
      }
    });
    a.onended = () => {
      releaseRef.current?.();
      releaseRef.current = null;
      setCurrentId(null);
      audioRef.current = null;
      onEnd?.();
    };
    a.onerror = () => {
      releaseRef.current?.();
      releaseRef.current = null;
      setCurrentId(null);
      audioRef.current = null;
    };
    setCurrentId(id);
    void a.play().catch(() => {
      releaseRef.current?.();
      releaseRef.current = null;
      setCurrentId(null);
      audioRef.current = null;
    });
  }, []);

  useEffect(() => {
    return () => {
      releaseRef.current?.();
      releaseRef.current = null;
      const a = audioRef.current;
      if (a) {
        a.onended = null;
        a.pause();
        try {
          a.currentTime = 0;
        } catch {
          /* 忽略 */
        }
      }
    };
  }, []);

  return { currentId, play, stop };
}

export function PlayButton({
  playing,
  onClick,
  size = 'normal',
  label,
}: {
  playing: boolean;
  onClick: () => void;
  size?: 'normal' | 'small';
  label?: string;
}) {
  return (
    <button
      className="btn btn-primary"
      style={
        size === 'small'
          ? { minHeight: 44, padding: '0 16px', borderRadius: 13, fontSize: 15 }
          : { minWidth: 96 }
      }
      onClick={onClick}
      aria-label={label ?? (playing ? '暂停' : '播放')}
    >
      {playing ? <IconPause /> : <IconPlay />}
      {label ? <span>{label}</span> : null}
    </button>
  );
}
