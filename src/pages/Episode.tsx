// 一集：九宫格 + 两个入口（跟我读 / 讲故事），没有先后顺序，想练哪个练哪个
import { useEffect, useMemo, useRef, useState } from 'react';
import { Page, SectionTitle, TopBar } from '../components/Shell';
import { StoryboardGrid } from '../components/Storyboard';
import { useAudioDeck } from '../components/Player';
import { toast } from '../components/Toast';
import { IconFolder, IconMic, IconPlay, IconSparkle, IconStop } from '../components/Icons';
import { dbPut, getBank, getMaterials, getRecordings, getSessions, getStoryboard } from '../lib/db';
import { ensureStoryboard, subscribeStoryboard, swapFrame } from '../lib/storyboard';
import { CropImage } from '../components/CropImage';
import { GENERIC_NODES } from '../lib/retell-script';
import { go, useRoute } from '../lib/router';
import type { Material, Recording, Session, Storyboard } from '../lib/types';
import { fmtClock, fmtDateCN, fmtMsClock, fmtSpeak } from '../lib/utils';

const KIND_TEXT: Record<string, string> = { shadow: '跟我读', retell: '讲故事' };

export default function Episode() {
  const { query } = useRoute();
  const idParam = query.get('id') ?? '';
  const [materials, setMaterials] = useState<Material[] | null>(null);
  const [material, setMaterial] = useState<Material | null>(null);
  const [board, setBoard] = useState<Storyboard | null>(null);
  const [recs, setRecs] = useState<Recording[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [editCell, setEditCell] = useState<number | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [bindOpen, setBindOpen] = useState(false);
  const [bindings, setBindings] = useState<number[]>([]);
  const [challengeQs, setChallengeQs] = useState<string[]>([]);
  const photoRef = useRef<HTMLInputElement | null>(null);
  const albumRef = useRef<HTMLInputElement | null>(null);
  const urlsRef = useRef<Record<string, string>>({});
  const deck = useAudioDeck();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const [list, allRecs, allSessions] = await Promise.all([getMaterials(), getRecordings(), getSessions()]);
      if (!alive) return;
      setMaterials(list);
      setSessions(allSessions);
      const m = list.find((x) => x.id === idParam) ?? list[0] ?? null;
      if (!m) return;
      setMaterial(m);
      setRecs(allRecs.filter((r) => r.materialId === m.id).sort((a, b) => b.createdAt - a.createdAt));
    })();
    return () => {
      alive = false;
    };
  }, [idParam]);

  // 九宫格：先用缓存，缺了就后台生成；生成中订阅进度，不挡着去跟我读
  useEffect(() => {
    if (!material) return;
    let alive = true;
    void getStoryboard(material.id).then((b) => {
      if (alive && b) setBoard(b);
    });
    const unsub = subscribeStoryboard(material.id, (b) => setBoard(b));
    void ensureStoryboard(material);
    return () => {
      alive = false;
      unsub();
    };
  }, [material]);

  // 录音回放地址
  useEffect(() => {
    Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    const map: Record<string, string> = {};
    for (const r of recs) map[r.id] = URL.createObjectURL(r.blob);
    urlsRef.current = map;
    setUrls(map);
    return () => {
      Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = {};
    };
  }, [recs]);

  const mySessions = useMemo(
    () => (material ? sessions.filter((s) => s.materialId === material.id) : []),
    [sessions, material],
  );
  const practiceDays = mySessions.length;
  const shadowCount = recs.filter((r) => r.kind === 'shadow').length;
  const retellCount = recs.filter((r) => r.kind === 'retell').length;
  const lastDate = mySessions[0]?.date ?? null;

  const togglePlay = (r: Recording) => {
    const url = urls[r.id];
    if (!url) return;
    if (deck.currentId === r.id) deck.stop();
    else deck.play(r.id, url);
  };

  // 题目对应格：有题库用挑战题，没有就用通用八问
  useEffect(() => {
    if (!material) return;
    void getBank(material.id).then((b) => {
      setChallengeQs(b && b.challenge.length > 0 ? b.challenge.map((q) => q.q) : GENERIC_NODES.map((n) => n.question));
    });
  }, [material]);

  const openBindings = () => {
    if (!material) return;
    const n = challengeQs.length || 8;
    setBindings(Array.from({ length: n }, (_, i) => material.bindings?.[i] ?? i));
    setBindOpen(true);
  };

  const saveBindings = async () => {
    if (!material) return;
    await dbPut('materials', { ...material, bindings });
    setMaterial({ ...material, bindings });
    setBindOpen(false);
    toast('题目对应格已保存');
  };

  /** 长按替换单格：只改这一格，原抽帧找不回来 */
  const applyCell = async (cell: number, blob: Blob) => {
    if (!board) return;
    const frames = [...board.frames, { time: board.frames[board.picks[cell]]?.time ?? 0, blob }];
    const picks = [...board.picks];
    picks[cell] = frames.length - 1;
    const next = { ...board, frames, picks, updatedAt: Date.now() };
    await dbPut('storyboards', next);
    setBoard(next);
    toast('这一格换好了 · 原来的抽帧找不回来了');
  };

  const onSwap = (slot: number) => {
    if (!board) return;
    void swapFrame(board, slot).then((next) => setBoard(next));
  };

  const retry = () => {
    if (!material) return;
    void ensureStoryboard(material, { force: true });
    toast('重新生成九宫格，去跟我读不用等它');
  };

  const pending = board?.status === 'pending';
  const failed = board?.status === 'error';

  if (materials === null) {
    return (
      <div>
        <TopBar title="这一集" />
        <Page>
          <div className="card muted">正在读取…</div>
        </Page>
      </div>
    );
  }

  if (!material) {
    return (
      <div>
        <TopBar title="这一集" />
        <Page>
          <div className="card">
            <div className="h2">还没有素材</div>
            <p className="lead" style={{ marginTop: 8 }}>
              先导入一集英文动画，九宫格会在后台自己做好，不用手动切句子。
            </p>
            <button className="btn btn-primary btn-block" style={{ marginTop: 14 }} onClick={() => go('library')}>
              <IconFolder size={20} />
              去导入素材
            </button>
          </div>
        </Page>
      </div>
    );
  }

  return (
    <div>
      <TopBar title="这一集" />
      <Page>
        <div className="card" style={{ padding: 16 }}>
          <div className="row-between">
            <div className="grow">
              <div className="pill pill-green">{material.episode || '未编号'}</div>
              <div className="h2" style={{ marginTop: 6 }}>
                {material.title}
              </div>
              <div className="tiny" style={{ marginTop: 4 }}>
                {material.duration > 0 ? `${fmtClock(material.duration)} · ` : ''}
                跟我读 {shadowCount} 次 · 讲故事 {retellCount} 次
                {practiceDays > 0 ? ` · 练过 ${practiceDays} 天` : ''}
              </div>
              {lastDate && <div className="tiny">最近一次：{fmtDateCN(lastDate)}</div>}
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => go('library')}>
              换一集
            </button>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14, padding: 16 }}>
          <div className="row-between">
            <div className="h3">九宫格故事板</div>
            <div className="tiny">
              {board?.status === 'ready' ? '点一格换一张 · 长按换成自己的图' : pending ? '后台生成中' : failed ? '没生成出来' : '还没开始'}
            </div>
          </div>

          {board && board.picks.length > 0 ? (
            <div style={{ marginTop: 10 }}>
              <StoryboardGrid board={board} onSwap={onSwap} onLongPress={(slot) => setEditCell(slot)} />
              <p className="tiny" style={{ marginTop: 6 }}>
                偶尔重复或漏情节是正常的，不满意点那一格换一张就好，不用校对。
              </p>
            </div>
          ) : (
            <p className="lead" style={{ marginTop: 10 }}>
              {pending
                ? '正在从这一集里找画面，估计一会儿就好；生成的时候可以直接去跟我读，不用等。'
                : failed
                  ? board?.error || '这次没生成出来。'
                  : '导入后会自动开始生成九宫格。'}
            </p>
          )}

          {pending && (
            <div className="meter" style={{ marginTop: 10 }}>
              <i style={{ width: `${Math.round((board?.progress ?? 0) * 100)}%` }} />
            </div>
          )}
          {pending && (
            <div className="tiny" style={{ marginTop: 6 }}>
              已经找到 {Math.round((board?.progress ?? 0) * 94)}% 的画面，不影响下面开始练。
            </div>
          )}
          {board && board.picks.length === 9 && (
            <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={openBindings}>
              调整题目对应格
            </button>
          )}
          {(failed || (board && board.status === 'ready' && board.frames.length < 9)) && (
            <button className="btn btn-ghost btn-block" style={{ marginTop: 10 }} onClick={retry}>
              重新生成九宫格
            </button>
          )}
        </div>

        <SectionTitle>今天练哪个</SectionTitle>

        <button
          className="btn btn-primary btn-main"
          onClick={() => go('shadow', { m: material.id })}
        >
          <IconMic size={24} />
          跟我读
          <small>整集一起放、一起录，能暂停；停下来看开口时长和长停顿</small>
        </button>

        <button
          className="btn btn-warm btn-main"
          style={{ marginTop: 12, boxShadow: 'none' }}
          onClick={() => go('retell', { m: material.id })}
        >
          <IconSparkle size={24} />
          讲故事
          <small>看着九宫格讲 3 分钟，最多 5 分钟，随时能点讲完了</small>
        </button>

        <p className="tiny" style={{ marginTop: 10, textAlign: 'center' }}>
          两个都可以练，也可以今天只做一个 · 当天做过任意一项就算练过
        </p>

        <div className="card" style={{ marginTop: 18 }}>
          <div className="row-between">
            <div className="h3">这一集的录音</div>
            <div className="tiny">{recs.length} 条</div>
          </div>
          {recs.length === 0 ? (
            <p className="muted" style={{ marginTop: 8 }}>
              还没有录音。跟我读和讲故事都会自动按日期存下来，下次能翻出来对比。
            </p>
          ) : (
            <div className="list" style={{ marginTop: 4 }}>
              {recs.slice(0, 12).map((r) => {
                const playing = deck.currentId === r.id;
                return (
                  <div className="item" key={r.id}>
                    <button
                      className="iconbtn"
                      aria-label="播放"
                      onClick={() => togglePlay(r)}
                      style={playing ? { background: 'var(--green)', color: '#fff' } : undefined}
                    >
                      {playing ? <IconStop size={16} /> : <IconPlay size={18} />}
                    </button>
                    <div className="grow" onClick={() => togglePlay(r)}>
                      <div className="item-title">
                        {KIND_TEXT[r.kind] ?? r.kind} · {fmtDateCN(r.date)}
                      </div>
                      <div className="item-sub">
                        {fmtMsClock(r.durationMs)}
                        {r.stats ? ` · 开口 ${fmtSpeak(r.stats.speakMs / 1000)}` : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <input
          ref={photoRef}
          className="file-input"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (photoRef.current) photoRef.current.value = '';
            if (f) setCropFile(f);
          }}
        />
        <input
          ref={albumRef}
          className="file-input"
          type="file"
          accept="image/*"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (albumRef.current) albumRef.current.value = '';
            if (f) setCropFile(f);
          }}
        />

        {editCell !== null && !cropFile && (
          <div className="sheet-mask" role="dialog" aria-label="换这一格">
            <div className="sheet">
              <div className="h2">换第 {editCell + 1} 格</div>
              <p className="lead" style={{ marginTop: 6 }}>
                拍一张或从相册选一张，裁成方形就替换这一格。换掉之后，原来那帧自动截的画面找不回来了。
              </p>
              <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => photoRef.current?.click()}>
                拍一张
              </button>
              <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={() => albumRef.current?.click()}>
                从相册选
              </button>
              <button className="btn btn-quiet btn-block" style={{ marginTop: 8 }} onClick={() => setEditCell(null)}>
                取消
              </button>
            </div>
          </div>
        )}

        {cropFile && editCell !== null && (
          <CropImage
            file={cropFile}
            onCancel={() => {
              setCropFile(null);
              setEditCell(null);
            }}
            onDone={(blob) => {
              void applyCell(editCell, blob);
              setCropFile(null);
              setEditCell(null);
            }}
          />
        )}

        {bindOpen && (
          <div className="sheet-mask" role="dialog" aria-label="调整题目对应格">
            <div className="sheet">
              <div className="h2">调整题目对应格</div>
              <div className="muted" style={{ marginTop: 4 }}>
                点数字改这一题用哪一格；大魔王不看这里的设置。
              </div>
              {challengeQs.map((q, i) => (
                <div key={i} className="card" style={{ marginTop: 10, padding: 12 }}>
                  <div className="tiny">第 {i + 1} 题</div>
                  <div className="muted" style={{ fontSize: 14, marginTop: 2 }}>
                    {q}
                  </div>
                  <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                    {Array.from({ length: 9 }, (_, c) => (
                      <button
                        key={c}
                        className={`chip${bindings[i] === c ? ' on' : ''}`}
                        style={{ minWidth: 40, minHeight: 40, justifyContent: 'center' }}
                        onClick={() => setBindings((prev) => prev.map((v, idx) => (idx === i ? c : v)))}
                      >
                        {c + 1}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="row" style={{ marginTop: 14 }}>
                <button className="btn btn-primary grow" onClick={() => void saveBindings()}>
                  保存对应格
                </button>
                <button className="btn btn-ghost" onClick={() => setBindOpen(false)}>
                  取消
                </button>
              </div>
            </div>
          </div>
        )}

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          视频与录音只存在这台设备 · 仅限家庭自用
        </p>
      </Page>
    </div>
  );
}
