// 成长档案：按日期与集数归档，可单条回放，也可两两对比
import { useEffect, useMemo, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { useAudioDeck } from '../components/Player';
import { toast } from '../components/Toast';
import { IconPlay, IconTrash } from '../components/Icons';
import { dbDelete, getMaterials, getRecordings } from '../lib/db';
import type { Material, Recording } from '../lib/types';
import { fmtDateCN, fmtMsClock, fmtSpeak } from '../lib/utils';

const KIND_TEXT: Record<string, string> = {
  shadow: '跟我读',
  retell: '讲故事',
};

export default function Archive() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [filter, setFilter] = useState<'all' | 'shadow' | 'retell'>('all');
  const [materialFilter, setMaterialFilter] = useState<string>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const deck = useAudioDeck();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const urlsRef = useRef<Record<string, string>>({});

  useEffect(() => {
    void (async () => {
      const [recs, mats] = await Promise.all([getRecordings(), getMaterials()]);
      setRecordings([...recs].sort((a, b) => b.createdAt - a.createdAt));
      setMaterials(mats);
      const map: Record<string, string> = {};
      for (const r of recs) map[r.id] = URL.createObjectURL(r.blob);
      urlsRef.current = map;
      setUrls(map);
    })();
    return () => {
      Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = {};
    };
  }, []);

  const list = recordings.filter(
    (r) => (filter === 'all' || r.kind === filter) && (materialFilter === 'all' || r.materialId === materialFilter),
  );

  const groups = useMemo(() => {
    const map = new Map<string, Recording[]>();
    for (const r of list) {
      const arr = map.get(r.date) ?? [];
      arr.push(r);
      map.set(r.date, arr);
    }
    return [...map.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [list]);

  const totalMs = list.reduce((a, r) => a + r.durationMs, 0);

  const togglePlay = (r: Recording) => {
    const url = urls[r.id];
    if (!url) return;
    if (deck.currentId === r.id) deck.stop();
    else deck.play(r.id, url);
  };

  const toggleSelect = (r: Recording) => {
    setSelected((prev) => {
      if (prev.includes(r.id)) return prev.filter((x) => x !== r.id);
      if (prev.length >= 2) return [prev[1], r.id];
      return [...prev, r.id];
    });
  };

  const compare = () => {
    if (selected.length !== 2) return;
    const [aId, bId] = selected;
    const a = recordings.find((r) => r.id === aId);
    const b = recordings.find((r) => r.id === bId);
    if (!a || !b || !urls[aId] || !urls[bId]) return;
    toast('先放 A，再放 B');
    deck.play(aId, urls[aId], () => deck.play(bId, urls[bId]));
  };

  const remove = async (r: Recording) => {
    if (!window.confirm('删掉这条录音？')) return;
    await dbDelete('recordings', r.id);
    setRecordings((prev) => prev.filter((x) => x.id !== r.id));
    setSelected((prev) => prev.filter((x) => x !== r.id));
    toast('已删除');
  };

  return (
    <div>
      <TopBar title="成长档案" />
      <Page>
        <div className="card">
          <div className="row-between">
            <div>
              <div className="h2">一共 {list.length} 条</div>
              <div className="tiny">累计开口 {fmtSpeak(totalMs / 1000)}</div>
            </div>
            <div className="pill pill-green">仅存在本机</div>
          </div>
          <div className="chips" style={{ marginTop: 12 }}>
            {[
              { k: 'all', t: '全部' },
              { k: 'shadow', t: '跟我读' },
              { k: 'retell', t: '讲故事' },
            ].map((f) => (
              <button
                key={f.k}
                className={`chip${filter === f.k ? ' on' : ''}`}
                style={{ minHeight: 40 }}
                onClick={() => setFilter(f.k as typeof filter)}
              >
                {f.t}
              </button>
            ))}
          </div>
          {materials.length > 1 && (
            <select
              className="input"
              style={{ marginTop: 10 }}
              value={materialFilter}
              onChange={(e) => setMaterialFilter(e.target.value)}
            >
              <option value="all">所有集</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.episode} · {m.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {groups.length === 0 && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="h3">还没有录音</div>
            <p className="muted" style={{ marginTop: 6 }}>
              跟我读和讲故事录完都会自动归档到这里，按日期排好，随时能翻出来听。
            </p>
          </div>
        )}

        {groups.map(([date, recs]) => (
          <div className="card" key={date} style={{ marginTop: 14 }}>
            <div className="row-between">
              <div className="h3">{fmtDateCN(date)}</div>
              <div className="tiny">
                {recs.length} 条 · {fmtSpeak(recs.reduce((a, r) => a + r.durationMs, 0) / 1000)}
              </div>
            </div>
            <div className="list" style={{ marginTop: 4 }}>
              {recs.map((r) => {
                const playing = deck.currentId === r.id;
                return (
                  <div className="item" key={r.id}>
                    <button className="iconbtn" aria-label="播放" onClick={() => togglePlay(r)} style={playing ? { background: 'var(--green)', color: '#fff' } : undefined}>
                      <IconPlay size={18} />
                    </button>
                    <div className="grow" onClick={() => togglePlay(r)}>
                      <div className="item-title">{r.label}</div>
                      <div className="item-sub">
                        {KIND_TEXT[r.kind] ?? r.kind} · {fmtMsClock(r.durationMs)}
                        {r.stats ? ` · 开口 ${fmtSpeak(r.stats.speakMs / 1000)}` : ''}
                      </div>
                    </div>
                    <button
                      className={`chip${selected.includes(r.id) ? ' on' : ''}`}
                      style={{ minHeight: 36, padding: '0 10px', fontSize: 13 }}
                      onClick={() => toggleSelect(r)}
                    >
                      对比
                    </button>
                    <button className="iconbtn" aria-label="删除" onClick={() => void remove(r)}>
                      <IconTrash size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {selected.length === 2 && (
          <div className="card" style={{ marginTop: 14, borderColor: 'var(--green)' }}>
            <div className="row-between">
              <div className="grow">
                <div className="h3">A / B 对比</div>
                <div className="tiny">选中的两条会依次播放</div>
              </div>
              <button className="btn btn-sm btn-ghost" onClick={() => setSelected([])}>
                取消
              </button>
              <button className="btn btn-sm btn-primary" onClick={compare}>
                依次播放
              </button>
            </div>
          </div>
        )}

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          档案只在这台设备上 · 每一条都能删 · 家长报告里只统计本周
        </p>
      </Page>
    </div>
  );
}
