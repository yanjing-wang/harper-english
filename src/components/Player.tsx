// 播放器：一次只响一个的音频播放器，A/B 对比时按顺序播
import { useCallback, useEffect, useRef, useState } from 'react';
import { IconPause, IconPlay } from './Icons';

export interface AudioDeck {
  currentId: string | null;
  play: (id: string, url: string, onEnd?: () => void) => void;
  stop: () => void;
}

/** 一次只响一个的音频播放器，A/B 对比时按顺序播 */
export function useAudioDeck(): AudioDeck {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);

  const stop = useCallback(() => {
    const a = audioRef.current;
    if (a) {
      a.onended = null;
      a.pause();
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
    const a = new Audio(url);
    a.onended = () => {
      setCurrentId(null);
      audioRef.current = null;
      onEnd?.();
    };
    a.onerror = () => {
      setCurrentId(null);
      audioRef.current = null;
    };
    audioRef.current = a;
    setCurrentId(id);
    void a.play().catch(() => {
      setCurrentId(null);
      audioRef.current = null;
    });
  }, []);

  useEffect(() => {
    return () => {
      const a = audioRef.current;
      if (a) {
        a.onended = null;
        a.pause();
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
