// 九宫格故事板：3×3 画面，点一格可以换一张，长按可以换成自己的图
import { useEffect, useRef, useState } from 'react';
import type { Storyboard } from '../lib/types';

export function StoryboardGrid({
  board,
  onSwap,
  onLongPress,
  highlight,
  className = '',
  showNo = true,
}: {
  board: Storyboard | null;
  onSwap?: (slot: number) => void;
  onLongPress?: (slot: number) => void;
  highlight?: number | null;
  className?: string;
  showNo?: boolean;
}) {
  const [urls, setUrls] = useState<string[]>([]);
  const timer = useRef(0);
  const fired = useRef(false);

  useEffect(() => {
    if (!board || board.picks.length === 0) {
      setUrls([]);
      return;
    }
    const list = board.picks.map((i) => board.frames[i]).filter(Boolean);
    const created = list.map((f) => URL.createObjectURL(f.blob));
    setUrls(created);
    return () => created.forEach((u) => URL.revokeObjectURL(u));
  }, [board]);

  if (!board || board.picks.length === 0) return null;

  return (
    <div className={`story-grid${className ? ` ${className}` : ''}`}>
      {board.picks.map((_, i) => {
        const inner = (
          <>
            {urls[i] ? <img src={urls[i]} alt={`第 ${i + 1} 格`} /> : null}
            {showNo && <span className="story-no">{i + 1}</span>}
          </>
        );
        const on = highlight === i;
        const press = onLongPress
          ? {
              onPointerDown: () => {
                fired.current = false;
                window.clearTimeout(timer.current);
                timer.current = window.setTimeout(() => {
                  fired.current = true;
                  onLongPress(i);
                }, 550);
              },
              onPointerUp: () => window.clearTimeout(timer.current),
              onPointerLeave: () => window.clearTimeout(timer.current),
              onPointerCancel: () => window.clearTimeout(timer.current),
            }
          : {};
        return onSwap ? (
          <button
            key={i}
            className={`story-cell${on ? ' cell-on' : ''}`}
            onClick={() => {
              if (fired.current) {
                fired.current = false;
                return;
              }
              onSwap(i);
            }}
            aria-label={`第 ${i + 1} 格，点一下换一张`}
            {...press}
          >
            {inner}
          </button>
        ) : (
          <div key={i} className={`story-cell${on ? ' cell-on' : ''}`} {...press}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
