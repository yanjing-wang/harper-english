// 点图放大：全屏看图，点空白或按 Esc 关掉
import { useEffect } from 'react';

export function ImageViewer({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="zoom-mask" role="dialog" aria-label="放大看图" onClick={onClose}>
      <img src={src} alt="放大图" onClick={(e) => e.stopPropagation()} />
      <button className="zoom-close" aria-label="关闭" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
