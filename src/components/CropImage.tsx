// 方形裁剪：可拖拽平移、滑杆缩放，输出 480px JPEG
import { useRef, useState } from 'react';

const VIEW = 300;
const OUT = 480;

export function CropImage({
  file,
  onCancel,
  onDone,
}: {
  file: File;
  onCancel: () => void;
  onDone: (blob: Blob) => void;
}) {
  const [src] = useState(() => URL.createObjectURL(file));
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const confirm = async () => {
    const img = imgRef.current;
    if (!img || !img.complete) return;
    setBusy(true);
    // 图片以 contain 方式铺进 300 方块，再叠加缩放和平移
    const fit = Math.min(VIEW / img.naturalWidth, VIEW / img.naturalHeight);
    const k = fit * scale;
    const centerX = VIEW / 2 + offset.x;
    const centerY = VIEW / 2 + offset.y;
    const side = VIEW / k;
    let sx = (0 - centerX) / k + img.naturalWidth / 2;
    let sy = (0 - centerY) / k + img.naturalHeight / 2;
    sx = Math.max(0, Math.min(img.naturalWidth - side, sx));
    sy = Math.max(0, Math.min(img.naturalHeight - side, sy));
    const sideClamped = Math.min(side, img.naturalWidth, img.naturalHeight);
    const canvas = document.createElement('canvas');
    canvas.width = OUT;
    canvas.height = OUT;
    const ctx = canvas.getContext('2d');
    if (!ctx) return setBusy(false);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.drawImage(img, sx, sy, sideClamped, sideClamped, 0, 0, OUT, OUT);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob((b) => r(b), 'image/jpeg', 0.86));
    setBusy(false);
    if (blob) onDone(blob);
  };

  return (
    <div className="sheet-mask" role="dialog" aria-label="裁剪图片">
      <div className="sheet">
        <div className="h2">裁剪成方形</div>
        <div className="muted" style={{ marginTop: 4 }}>
          拖动图片调整位置，滑杆放大缩小，存成 480px。
        </div>
        <div
          className="crop-view"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
            (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            setOffset({ x: drag.current.ox + (e.clientX - drag.current.x), y: drag.current.oy + (e.clientY - drag.current.y) });
          }}
          onPointerUp={() => {
            drag.current = null;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
        >
          <img
            ref={imgRef}
            src={src}
            alt="待裁剪"
            draggable={false}
            style={{
              transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            }}
          />
          <div className="crop-frame" />
        </div>
        <input
          className="crop-range"
          type="range"
          min={1}
          max={3}
          step={0.02}
          value={scale}
          aria-label="缩放"
          onChange={(e) => setScale(Number(e.target.value))}
        />
        <div className="row" style={{ marginTop: 12, gap: 8 }}>
          <button className="btn btn-primary grow" disabled={busy} onClick={() => void confirm()}>
            {busy ? '处理中…' : '用这一块'}
          </button>
          <button
            className="btn btn-ghost"
            onClick={() => {
              URL.revokeObjectURL(src);
              onCancel();
            }}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
