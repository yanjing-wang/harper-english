// 集详情（只在家长区素材库里出现）：集信息、九宫格、三种素材、这一集的录音
import { useEffect, useMemo, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { StoryboardGrid } from '../components/Storyboard';
import { useAudioDeck } from '../components/Player';
import { useObjectUrl } from '../lib/hooks';
import { toast } from '../components/Toast';
import { IconEdit, IconPlay, IconStop } from '../components/Icons';
import { dbDelete, dbPut, getBank, getGuides, getMaterials, getRecordings, getSessions, getStoryboard, getTeacherAudios } from '../lib/db';
import { ensureStoryboard, subscribeStoryboard, swapFrame } from '../lib/storyboard';
import { CropImage } from '../components/CropImage';
import { ImageViewer } from '../components/Zoom';
import { GENERIC_NODES } from '../lib/retell-script';
import { bankProblem, buildBank, groupSrtFiles, isSubtitleFile, isUnnamed, nameFromSrt, srtMatchesEpisode } from '../lib/srt';
import type { GuidePage, Material, Recording, Session, SrtBank, Storyboard, TeacherAudio } from '../lib/types';
import { bytes, fmtClock, fmtDateCN, fmtMsClock, fmtSpeak, uid } from '../lib/utils';

const KIND_TEXT: Record<string, string> = { shadow: '跟我读', retell: '讲故事' };

export function EpisodeDetail({ materialId }: { materialId: string }) {
  const idParam = materialId;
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
  const [guides, setGuides] = useState<GuidePage[]>([]);
  const [bank, setBank] = useState<SrtBank | null>(null);
  const [audio, setAudio] = useState<TeacherAudio | null>(null);
  const [zoomImg, setZoomImg] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const guideInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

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

  // 素材：导图照片、srt 题库、老师原声
  const loadAssets = async () => {
    const [g, b, a] = await Promise.all([getGuides(idParam), getBank(idParam), getTeacherAudios()]);
    setGuides(g.sort((x, y) => x.createdAt - y.createdAt));
    setBank(b);
    setAudio(a.find((x) => x.materialId === idParam) ?? null);
  };

  useEffect(() => {
    void loadAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam]);

  const addGuides = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    let n = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      await dbPut('guides', { id: uid(), materialId: idParam, blob: file, createdAt: Date.now() + n });
      n += 1;
    }
    if (guideInputRef.current) guideInputRef.current.value = '';
    toast(n > 0 ? `加了 ${n} 张导图照片` : '这些文件不是图片');
    void loadAssets();
  };

  const removeGuide = async (g: GuidePage) => {
    if (!window.confirm('删掉这张导图照片？')) return;
    await dbDelete('guides', g.id);
    void loadAssets();
  };

  /** 读 srt、整理题库：一次可能多选，按文件名里的集分组，Teacher 出问答、Student 出句首关键词 */
  const attachSrt = async (files: File[], fromTxt = false) => {
    if (!material) return;
    const texts = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
    const { groups, notes } = groupSrtFiles(texts);
    const g = groups.find((x) => srtMatchesEpisode((x.teacher ?? x.student)!.name, material)) ?? groups[0];
    if (!g) return;
    if (groups.length > 1) notes.push(`另外 ${groups.length - 1} 份属于别的集，回对应那集再导`);
    const { bank, diag, note } = buildBank({
      materialId: material.id,
      teacherText: g.teacher?.text,
      teacherName: g.teacher?.name,
      studentText: g.student?.text,
      studentName: g.student?.name,
    });
    const problem = bankProblem(bank, diag);
    if (problem) {
      toast(problem);
      return;
    }
    await dbPut('banks', bank);
    if (g.teacher && !srtMatchesEpisode(g.teacher.name, material)) toast('注意：字幕文件名跟这一集对不上');
    toast(
      `${fromTxt ? '按 .txt 解析：' : '题库已整理：'}热身 ${bank.warmup.length} 题、挑战 ${bank.challenge.length} 题${
        note || notes.length > 0 ? ` · ${[note, ...notes].filter(Boolean).join(' · ')}` : ''
      }`,
    );
    // 集名还是占位（IMG_xxx / 第 N 集（未命名））就按字幕头自动命名，之后还能改
    if (isUnnamed(material.title)) {
      const n = nameFromSrt(g.teacher?.text ?? g.student?.text ?? '');
      if (n) {
        const title = `${n.episode} · ${n.title}`;
        await dbPut('materials', { ...material, episode: n.episode, title });
        setMaterial({ ...material, episode: n.episode, title });
        toast(`已按字幕命名为 ${title}`);
      }
    }
    void loadAssets();
  };

  /** 改集名：列表和首页都读同一份数据，存完自然同步 */
  const saveName = async () => {
    if (!material) return;
    const title = nameDraft.trim();
    if (!title) {
      toast('集名不能空');
      return;
    }
    // 家长自己写成「S01E01 · Muddy Puddles」时，集号也跟着改，首页就不会重复叠一层
    const m = title.match(/^(S\d{1,2}E\d{1,3})\s*[·:：-]\s*.+$/i);
    const episode = m ? m[1].toUpperCase() : material.episode;
    await dbPut('materials', { ...material, title, episode });
    setMaterial({ ...material, title, episode });
    setRenaming(false);
    toast('集名改好了');
  };

  const attachAudio = async (file: File) => {
    if (!material) return;
    if (file.size > 5 * 1024 * 1024) toast('这个音频有点大，可用 64kbps 单声道压一下更省');
    await dbPut('audios', { materialId: material.id, blob: file, name: file.name, size: file.size, createdAt: Date.now() });
    await dbPut('materials', { ...material, audioName: file.name, audioSize: file.size });
    setMaterial({ ...material, audioName: file.name, audioSize: file.size });
    toast('老师原声存好了');
    void loadAssets();
  };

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
        <TopBar title="集详情" />
        <Page>
          <div className="card muted">正在读取…</div>
        </Page>
      </div>
    );
  }

  if (!material) {
    return (
      <div>
        <TopBar title="集详情" />
        <Page>
          <div className="card">
            <div className="h2">还没有素材</div>
            <p className="lead" style={{ marginTop: 8 }}>
              先导入一集英文动画，九宫格会在后台自己做好，不用手动切句子。
            </p>
            <p className="tiny" style={{ marginTop: 10 }}>
              用左上角箭头回到素材库，再选另一集。
            </p>
          </div>
        </Page>
      </div>
    );
  }

  return (
    <div>
      <TopBar title="集详情" />
      <Page>
        <div className="card" style={{ padding: 16 }}>
          <div className="row-between">
            <div className="grow">
              <div className="pill pill-green">{material.episode || '未编号'}</div>
              {renaming ? (
                <div className="row" style={{ marginTop: 6, gap: 8 }}>
                  <input
                    className="input grow"
                    autoFocus
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveName();
                      if (e.key === 'Escape') setRenaming(false);
                    }}
                  />
                  <button className="btn btn-sm btn-primary" onClick={() => void saveName()}>
                    保存
                  </button>
                  <button className="btn btn-sm btn-quiet" onClick={() => setRenaming(false)}>
                    取消
                  </button>
                </div>
              ) : (
                <div className="row" style={{ marginTop: 6, gap: 8, alignItems: 'center' }}>
                  <div className="h2 grow">{material.title}</div>
                  <button
                    className="iconbtn"
                    aria-label="改集名"
                    onClick={() => {
                      setNameDraft(material.title);
                      setRenaming(true);
                    }}
                  >
                    <IconEdit size={18} />
                  </button>
                </div>
              )}
              <div className="tiny" style={{ marginTop: 4 }}>
                {material.duration > 0 ? `${fmtClock(material.duration)} · ` : ''}
                跟我读 {shadowCount} 次 · 讲故事 {retellCount} 次
                {practiceDays > 0 ? ` · 练过 ${practiceDays} 天` : ''}
              </div>
              {lastDate && <div className="tiny">最近一次：{fmtDateCN(lastDate)}</div>}
            </div>

          </div>
        </div>

        <div className="io-note" style={{ marginTop: 12 }}>
          <div className="row-between">
            <span>集名：{material.title}</span>
            <span className="tiny">{material.episode || '未编号'}</span>
          </div>
          <div className="row-between">
            <span>时长：{material.duration > 0 ? fmtClock(material.duration) : '未知'}</span>
            <span className="tiny">{material.fileName}</span>
          </div>
          <div className="row-between">
            <span>srt：{bank ? `热身 ${bank.warmup.length} 题 / 挑战 ${bank.challenge.length} 题` : '没导'}</span>
            <span className="tiny">{bank ? '已挂到这一集' : '用通用问法'}</span>
          </div>
          <div className="row-between">
            <span>
              原声：
              {audio
                ? `${audio.name} · ${bytes(audio.size)}`
                : material.audioName
                  ? `${material.audioName} · 待重新导入`
                  : '没导'}
            </span>
            <span className="tiny">{audio ? '按 srt 时间播放' : '用合成音念题'}</span>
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
                偶尔重复或漏情节是正常的，不满意点那一格换一张就好，不用校对；长按可以换成自己拍的图。
              </p>
            </div>
          ) : (
            <p className="lead" style={{ marginTop: 10 }}>
              {pending
                ? '正在从这一集里找画面，估计一会儿就好，不用等。'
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

        <div className="card" style={{ marginTop: 16 }}>
          <div className="h3">素材（都只存本机）</div>
          <p className="muted" style={{ marginTop: 6 }}>
            导图照片当参考图、srt 当题库、老师原声按句播；三种都可以不导。
          </p>

          <div className="thumb-grid" style={{ marginTop: 12 }}>
            {guides.map((g) => (
              <GuideThumb key={g.id} guide={g} onZoom={setZoomImg} onDelete={() => void removeGuide(g)} />
            ))}
          </div>

          <div className="io-grid">
            <button className="btn btn-ghost" onClick={() => guideInputRef.current?.click()}>
              添加导图照片
            </button>
            <button className="btn btn-ghost" onClick={() => srtInputRef.current?.click()}>
              导入 srt 题库
            </button>
            <button className="btn btn-ghost" onClick={() => audioInputRef.current?.click()}>
              {audio || material.audioName ? '换老师原声' : '导入老师原声'}
            </button>
          </div>

          <p className="tiny" style={{ marginTop: 8 }}>
            srt 在 iPhone/iPad 上可能显示为「未知文件」，正常，能选就行。
          </p>

          <div className="io-note">
            <div className="row-between">
              <span>导图照片：{guides.length > 0 ? `已放 ${guides.length} 张` : '没放'}</span>
              <span className="tiny">可选，不导也能练</span>
            </div>
            <div className="row-between">
              <span>srt 题库：{bank ? `热身 ${bank.warmup.length} 题 · 挑战 ${bank.challenge.length} 题` : '没导'}</span>
              {bank ? (
                <button
                  className="btn btn-sm btn-quiet"
                  onClick={async () => {
                    if (!window.confirm('删掉这一集的题库？删掉后讲故事回到通用问法。')) return;
                    await dbDelete('banks', idParam);
                    toast('题库已删掉');
                    void loadAssets();
                  }}
                >
                  删题库
                </button>
              ) : (
                <span className="tiny">用通用问法：热身 2 题 + 挑战 8 题</span>
              )}
            </div>
            <div className="row-between">
              <span>老师原声：{audio ? `${audio.name} · ${bytes(audio.size)}` : material.audioName ? '待重新导入' : '没导'}</span>
              {audio ? (
                <button
                  className="btn btn-sm btn-quiet"
                  onClick={async () => {
                    if (!window.confirm('删掉这一集的老师原声？题目会用合成音。')) return;
                    await dbDelete('audios', idParam);
                    await dbPut('materials', { ...material, audioName: undefined, audioSize: undefined });
                    setMaterial({ ...material, audioName: undefined, audioSize: undefined });
                    toast('原声已删掉');
                    void loadAssets();
                  }}
                >
                  删原声
                </button>
              ) : (
                <span className="tiny">用合成音念题</span>
              )}
            </div>
            {material.audioName && !audio && (
              <div className="tiny">备份恢复后音频不会跟着回来，需要重新导入一次。</div>
            )}
          </div>

          <input ref={guideInputRef} className="file-input" type="file" accept="image/*" multiple onChange={(e) => void addGuides(e.target.files)} />
          <input
            ref={srtInputRef}
            className="file-input"
            type="file"
            multiple
            onChange={async (e) => {
              // iOS 上 .srt 的 accept 会让文件灰掉选不了，所以不设 accept，选完自己校验
              const files = Array.from(e.target.files ?? []);
              if (srtInputRef.current) srtInputRef.current.value = '';
              if (files.length === 0) return;
              const ok = files.filter((f) => isSubtitleFile(f.name));
              if (ok.length < files.length) toast('这不是字幕文件，请选 .srt');
              if (ok.length > 0) await attachSrt(ok, ok.some((f) => /\.txt$/i.test(f.name)));
            }}
          />
          <input
            ref={audioInputRef}
            className="file-input"
            type="file"
            accept="audio/mpeg,.mp3,audio/*"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (audioInputRef.current) audioInputRef.current.value = '';
              if (f) await attachAudio(f);
            }}
          />
        </div>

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

        {zoomImg && <ImageViewer src={zoomImg} onClose={() => setZoomImg(null)} />}

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          视频、原声与录音只存在这台设备 · 仅限家庭自用
        </p>
      </Page>
    </div>
  );
}

function GuideThumb({
  guide,
  onZoom,
  onDelete,
}: {
  guide: GuidePage;
  onZoom: (url: string) => void;
  onDelete: () => void;
}) {
  const url = useObjectUrl(guide.blob);
  return (
    <div className="thumb">
      <button className="thumb-img" aria-label="放大这张导图" onClick={() => url && onZoom(url)}>
        {url ? <img src={url} alt="导图照片" /> : null}
      </button>
      <button className="thumb-del" aria-label="删除这张导图" onClick={onDelete}>
        ×
      </button>
    </div>
  );
}
