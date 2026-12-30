// 确认页：从 PDF 抽出来的八组，改完点确认才启用
import { useState } from 'react';
import { IconTrash } from './Icons';
import type { RetellNode } from '../lib/types';

export function PackEditor({
  filename,
  initial,
  onCancel,
  onConfirm,
}: {
  filename: string;
  initial: RetellNode[];
  onCancel: () => void;
  onConfirm: (nodes: RetellNode[]) => void;
}) {
  const [nodes, setNodes] = useState<RetellNode[]>(initial.map((n) => ({ ...n })));
  const patch = (i: number, key: keyof RetellNode, value: string) => {
    setNodes((prev) => prev.map((n, idx) => (idx === i ? { ...n, [key]: value } : n)));
  };

  const field = (i: number, key: keyof RetellNode, label: string) => (
    <label className="field" style={{ marginTop: 8 }}>
      <span className="label">{label}</span>
      <div className="row" style={{ gap: 6 }}>
        <input className="input grow" value={nodes[i][key] as string} onChange={(e) => patch(i, key, e.target.value)} />
        <button className="iconbtn" aria-label={`删掉第 ${i + 1} 组${label}`} onClick={() => patch(i, key, '')}>
          <IconTrash size={16} />
        </button>
      </div>
    </label>
  );

  return (
    <div className="sheet-mask" role="dialog" aria-label="确认八组内容">
      <div className="sheet">
        <div className="h2">确认八组内容</div>
        <div className="muted" style={{ marginTop: 4 }}>
          {filename} · 改完点确认，这一集就用这套问法
        </div>

        {nodes.map((_, i) => (
          <div key={i} className="card" style={{ marginTop: 10, padding: 14 }}>
            <div className="tiny">第 {i + 1} 组</div>
            {field(i, 'question', '问题')}
            {field(i, 'starter', '句首')}
            {field(i, 'keyword', '关键词')}
            {field(i, 'model', '示范句')}
          </div>
        ))}

        <div className="row" style={{ marginTop: 14 }}>
          <button className="btn btn-primary grow" onClick={() => onConfirm(nodes)}>
            确认并启用
          </button>
          <button className="btn btn-ghost" onClick={onCancel}>
            先不用
          </button>
        </div>
        <p className="tiny" style={{ marginTop: 8 }}>
          不确认也能用通用问法；PDF 的页面已经存成参考图了。
        </p>
      </div>
    </div>
  );
}
