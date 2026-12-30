// 素材库：只做两件事——导入整集视频、自动生成这一集的九宫格
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { IconFolder, IconTrash, IconUpload } from '../components/Icons';
import { toast } from '../components/Toast';
import { dbGet, dbPut, deleteMaterialDeep, getAllGuides, getMaterials, getRecordings, getStoryboards, getTeacherAudios } from '../lib/db';
import { describeProbe, looksUnnamedFile, probeDuration, probeMedia, stripExt } from '../lib/media';
import { ensureStoryboard } from '../lib/storyboard';
import { go, useRoute } from '../lib/router';
import { clearCurrentId, fallbackMaterial, getCurrentId, setCurrentId } from '../lib/current';
import { EpisodeDetail } from './EpisodeDetail';
import type { GuidePage, Material, Storyboard, TeacherAudio } from '../lib/types';
import { bankProblem, buildBank, groupSrtFiles, isSubtitleFile, isUnnamed, nameFromSrt, srtMatchesEpisode } from '../lib/srt';
import { bytes, fmtClock, uid } from '../lib/utils';

interface Pending {
  file: File;
  duration: number;
  episode: string;
  title: string;
  srts: File[];
  audio?: File;
  /** canPlayType 的回答，用来在确认页显示编码提示 */
  canPlay?: string;
}

/** 导入失败时给家长看的东西：一句人话 + 一行小字（错误码） */
interface ImportError {
  msg: string;
  detail?: string;
  /** 能不能给「仍然导入」；文件太大这类就不给 */
  canForce?: boolean;
}

/** 超过这个大小先在本地拦一下，iOS 基本读不动 */
const MAX_BYTES = 1.5 * 1024 * 1024 * 1024;
/** 这个大小以上的集，压一遍再导更稳（100~150MB 属正常，不用压） */
const BIG_HINT = 500 * 1024 * 1024;

export default function Library() {
  const { query } = useRoute();
  const idParam = query.get('id') ?? '';
  const [materials, setMaterials] = useState<Material[]>([]);
  const [curId, setCurId] = useState(getCurrentId);
  const missingToast = useRef(false);
  const [boards, setBoards] = useState<Record<string, Storyboard>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [attachId, setAttachId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ImportError | null>(null);
  const [guideMap, setGuideMap] = useState<Record<string, GuidePage[]>>({});
  const [audios, setAudios] = useState<Record<string, TeacherAudio>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);
  const srtRef = useRef<HTMLInputElement | null>(null);
  const lastFileRef = useRef<File | null>(null);

  const refresh = async () => {
    const [list, boardsList, recs] = await Promise.all([getMaterials(), getStoryboards(), getRecordings()]);
    setMaterials(list);
    const bmap: Record<string, Storyboard> = {};
    for (const b of boardsList) bmap[b.materialId] = b;
    setBoards(bmap);
    const cmap: Record<string, number> = {};
    for (const r of recs) if (r.materialId) cmap[r.materialId] = (cmap[r.materialId] ?? 0) + 1;
    setCounts(cmap);
    const au = await getTeacherAudios();
    const amap: Record<string, TeacherAudio> = {};
    for (const x of au) amap[x.materialId] = x;
    setAudios(amap);
    const gs = await getAllGuides();
    const gmap: Record<string, GuidePage[]> = {};
    for (const g of gs.sort((a, b) => a.createdAt - b.createdAt)) {
      (gmap[g.materialId] ??= []).push(g);
    }
    setGuideMap(gmap);
    // 正在练的那集被删了：清掉选择、回落到兜底，并提示一次
    if (curId && list.length > 0 && !list.some((m) => m.id === curId)) {
      clearCurrentId();
      setCurId('');
      if (!missingToast.current) {
        missingToast.current = true;
        toast('原来那集不在了，已自动换到最早一集');
      }
    }
  };

  // 从集详情退回列表（或刚导入完）时重新读一遍，避免列表停在挂载时的旧数据
  useEffect(() => {
    if (!idParam) void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idParam]);

  const onPick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    lastFileRef.current = file;
    try {
      // 备份恢复回来后，用同名视频把这一集补齐
      if (attachId) {
        const m = await dbGet<Material>('materials', attachId);
        if (m) {
          const r = await probeMedia(file);
          const next: Material = {
            ...m,
            blob: file,
            size: file.size,
            mimeType: file.type || m.mimeType,
            duration: r.duration || m.duration,
            fileName: file.name,
          };
          await dbPut('materials', next);
          toast(r.duration > 0 ? '视频补齐了，九宫格会重新生成' : '视频补齐了，时长没读出来，播放不受影响');
          setAttachId(null);
          void refresh();
          void ensureStoryboard(next, { force: true });
        }
        return;
      }

      // 文件先按大小拦一道：iOS 上太大的文件基本读不动
      if (file.size > MAX_BYTES) {
        setError({ msg: '文件太大，建议压到 1080p', detail: `现在 ${bytes(file.size)}，上限 1.5 GB`, canForce: false });
        return;
      }

      const r = await probeMedia(file);
      if (r.duration <= 0) {
        // 读不出时长/报错：不直接判死，留给家长点「仍然导入」
        const d = describeProbe(r);
        setError({ msg: d.msg, detail: d.detail });
        return;
      }
      const base = stripExt(file.name);
      setPending({
        file,
        duration: r.duration,
        episode: '',
        // 文件名看不出是哪一集（IMG_1234 之类）就别拿它当集名
        title: looksUnnamedFile(file.name) ? `第 ${materials.length + 1} 集（未命名）` : base.length > 28 ? `${base.slice(0, 28)}…` : base,
        srts: [],
        canPlay: r.canPlay,
      });
    } catch {
      setError({ msg: '这个文件读不出来，换一个 mp4 / mov / m4a 试试', detail: '读取时出了意外错误' });
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  /** 元数据没读出来，但家长想先导进来：时长先记 0，存完再验证一次 */
  const forceImport = () => {
    const file = lastFileRef.current;
    if (!file) return;
    setError(null);
    const base = stripExt(file.name);
    setPending({
      file,
      duration: 0,
      episode: '',
      title: looksUnnamedFile(file.name) ? `第 ${materials.length + 1} 集（未命名）` : base.length > 28 ? `${base.slice(0, 28)}…` : base,
      srts: [],
    });
  };

  /**
   * 一次可能选了多份 srt：按文件名里的集号分组，同一集里 Teacher 出问答、Student 出句首关键词。
   * 不同集的分组各自挂到对应的那一集；只选一份时挂到当前这集。
   */
  const attachSrtFiles = async (pool: Material[], current: Material, files: File[]) => {
    const texts = await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() })));
    const { groups, notes } = groupSrtFiles(texts);
    let imported = 0;
    let mainName: { episode: string; title: string } | null = null;
    const counts: string[] = [];
    for (const g of groups) {
      const anchor = g.teacher ?? g.student;
      if (!anchor) continue;
      // 只选了一份：就是这一集的字幕，直接挂当前这集；多份才按集号找对应的集
      const target = groups.length === 1 ? current : (pool.find((m) => srtMatchesEpisode(anchor.name, m)) ?? null);
      if (!target) {
        notes.push(`${g.label} 没对上哪一集，先没导`);
        continue;
      }
      const { bank, diag, note } = buildBank({
        materialId: target.id,
        teacherText: g.teacher?.text,
        teacherName: g.teacher?.name,
        studentText: g.student?.text,
        studentName: g.student?.name,
      });
      const problem = bankProblem(bank, diag);
      if (problem) {
        notes.push(problem);
        continue;
      }
      await dbPut('banks', bank);
      imported += 1;
      if (note) notes.push(note);
      counts.push(`热身 ${bank.warmup.length} 题、挑战 ${bank.challenge.length} 题`);
      if (target.id === current.id) mainName = nameFromSrt(g.teacher?.text ?? g.student?.text ?? '');
    }
    const head = groups.length > 1 ? `识别到 ${groups.length} 集字幕，已分别导入` : '';
    return { imported, notes, counts, mainName, head };
  };

  const save = async () => {
    if (!pending) return;
    setBusy(true);
    let renamed = '';
    const srtNotes: string[] = [];
    try {
      const material: Material = {
        id: uid(),
        episode: pending.episode.trim() || '未编号',
        title: pending.title.trim() || stripExt(pending.file.name),
        fileName: pending.file.name,
        mimeType: pending.file.type || 'video/mp4',
        size: pending.file.size,
        duration: pending.duration,
        blob: pending.file,
        createdAt: Date.now(),
      };
      if (pending.audio) {
        await dbPut('audios', {
          materialId: material.id,
          blob: pending.audio,
          name: pending.audio.name,
          size: pending.audio.size,
          createdAt: Date.now(),
        });
        material.audioName = pending.audio.name;
        material.audioSize = pending.audio.size;
        if (pending.audio.size > 5 * 1024 * 1024) toast('音频有点大，可用 64kbps 单声道压一下更省');
      }
      await dbPut('materials', material);
      if (pending.srts.length > 0) {
        const r = await attachSrtFiles([...materials, material], material, pending.srts);
        if (r.counts.length > 0) srtNotes.push(`题库已整理：${r.counts.join('；')}`);
        if (r.head) srtNotes.push(r.head);
        srtNotes.push(...r.notes);
        // 集名还是 IMG_xxx / 第 N 集（未命名）就用字幕头自动命名，之后还能改
        if (r.imported > 0 && isUnnamed(material.title) && r.mainName) {
          renamed = `${r.mainName.episode} · ${r.mainName.title}`;
          material.title = renamed;
          material.episode = r.mainName.episode;
          await dbPut('materials', { ...material });
        }
      }
      setPending(null);
      const saveMsg = renamed
        ? `已按字幕命名为 ${renamed}`
        : material.duration > 0
          ? '已存到本机，九宫格在后台做，现在就能开始跟我读'
          : '已存到本机，时长未知，播放不受影响';
      toast([saveMsg, ...srtNotes].join(' · '));
      // 不 await：先补时长（拿到再落库），再让九宫格按真实时长抽帧
      void (async () => {
        let next = material;
        if (material.duration === 0) {
          const d = await probeDuration(material.blob);
          if (d > 0) {
            next = { ...material, duration: d };
            await dbPut('materials', next);
            void refresh();
          }
        }
        await ensureStoryboard(next);
      })();
      go('library', { id: material.id });
    } catch {
      setError({ msg: '保存失败，可能是存储空间不够', detail: '删掉旧的一集再试' });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: Material) => {
    if (!window.confirm(`删除「${m.title}」？这一集的九宫格和录音也会一起删掉，不能恢复。`)) return;
    await deleteMaterialDeep(m.id);
    if (getCurrentId() === m.id) {
      clearCurrentId();
      setCurId('');
      toast('删掉了正在练的那集，已自动换到最早一集');
    } else {
      toast('已删除');
    }
    void refresh();
  };

  const pickCurrent = (m: Material) => {
    setCurrentId(m.id);
    setCurId(m.id);
    toast(`「${m.title}」正在练`);
  };

  const boardText = (m: Material) => {
    const b = boards[m.id];
    if (!b) return '九宫格待生成';
    if (b.status === 'pending') return `九宫格生成中 ${Math.round(b.progress * 100)}%`;
    if (b.status === 'error') return '九宫格没生成出来（点进去可重试）';
    return `九宫格 ${b.picks.length} 张 · 录音 ${counts[m.id] ?? 0} 条`;
  };

  // 正在练的那集：家长选过就用它，没选过/被删了按兜底
  const current = materials.find((m) => m.id === curId) ?? fallbackMaterial(materials);

  if (idParam) {
    return <EpisodeDetail materialId={idParam} />;
  }

  return (
    <div>
      <TopBar title="素材库" />
      <Page>
        <div className="card">
          <div className="row" style={{ gap: 12 }}>
            <div className="avatar" style={{ background: 'var(--yellow-soft)', color: 'var(--yellow-deep)' }}>
              <IconFolder size={22} />
            </div>
            <div className="grow">
              <div className="h3">导入一集</div>
              <div className="tiny">整集导进来就行，不用切句子、不用标时间点</div>
            </div>
          </div>

          <input
            ref={inputRef}
            className="file-input"
            type="file"
            accept="video/*,audio/*,.mp4,.mov,.m4v,.m4a,.mp3,.wav,.webm"
            onChange={(e) => void onPick(e.target.files?.[0])}
          />
          <button className="btn btn-primary btn-block" style={{ marginTop: 14 }} disabled={busy} onClick={() => inputRef.current?.click()}>
            <IconUpload size={20} />
            {busy ? '正在读取…' : attachId ? '选这一集的视频文件' : '从「文件」里选一集'}
          </button>
          {attachId && (
            <button className="btn btn-quiet btn-block" style={{ marginTop: 4 }} onClick={() => setAttachId(null)}>
              取消补齐
            </button>
          )}

          <p className="muted" style={{ marginTop: 12 }}>
            导入后会在本机自动找九个有代表性的画面，做成这一集的九宫格。整个过程不联网、不上传，
            也不耽误直接开始跟我读；做好了下次打开直接用，不会重复计算。
          </p>
          {error && (
            <div className="banner banner-yellow" style={{ marginTop: 10 }}>
              <div>{error.msg}</div>
              {error.detail && (
                <div className="tiny" style={{ marginTop: 4 }}>
                  {error.detail}
                </div>
              )}
              {lastFileRef.current && error.canForce !== false && (
                <button className="btn btn-ghost btn-block" style={{ marginTop: 8 }} onClick={forceImport}>
                  仍然导入
                </button>
              )}
            </div>
          )}
        </div>

        {pending && (
          <div className="card" style={{ marginTop: 14, borderColor: 'var(--green)' }}>
            <div className="h3">这一集叫什么？</div>
            <div className="muted" style={{ margin: '4px 0 12px' }}>
              {pending.file.name} · {pending.duration > 0 ? fmtClock(pending.duration) : '时长未知，播放不受影响'} ·{' '}
              {bytes(pending.file.size)}
            </div>
            <div className="grid-2" style={{ gap: 10 }}>
              <label className="field">
                <span className="label">第几集</span>
                <input
                  className="input"
                  placeholder="例如 S1E03"
                  value={pending.episode}
                  onChange={(e) => setPending({ ...pending, episode: e.target.value })}
                />
              </label>
              <label className="field">
                <span className="label">显示名</span>
                <input className="input" value={pending.title} onChange={(e) => setPending({ ...pending, title: e.target.value })} />
              </label>
            </div>
            <div className="tiny" style={{ marginTop: 8 }}>
              编码：
              {pending.canPlay === 'probably'
                ? '系统报告可以直接播'
                : pending.canPlay === 'maybe'
                  ? '系统说可能可以播，播不了就转成 H.264 的 MP4'
                  : pending.canPlay === ''
                    ? '系统说不支持这个容器，建议转成 H.264 的 MP4'
                    : '时长没读出来（仍然导入），播不了就转成 H.264 的 MP4'}
            </div>
            {pending.duration === 0 && pending.file.size > BIG_HINT && (
              <div className="banner banner-yellow" style={{ marginTop: 8 }}>
                这集 {bytes(pending.file.size)}，超过 500MB；先压到 1080p 再导会更稳，现在也能先导进来试。
              </div>
            )}
            <div className="card" style={{ marginTop: 12, padding: 12, background: '#fff' }}>
              <div className="row-between">
                <div className="h3" style={{ fontSize: 16 }}>
                  题库字幕（可选）
                </div>
                <div className="tiny">Teacher 必需，Student 自动配对</div>
              </div>
              {pending.srts.length > 0 && (
                <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                  {pending.srts.map((f) => (
                    <span key={f.name} className="today-chip on">
                      {f.name}
                    </span>
                  ))}
                </div>
              )}
              <input
                ref={srtRef}
                className="file-input"
                type="file"
                multiple
                onChange={(e) => {
                  // iOS 上 .srt 的 accept 会让文件灰掉选不了，所以不设 accept，选完自己校验
                  const files = Array.from(e.target.files ?? []);
                  if (srtRef.current) srtRef.current.value = '';
                  if (files.length === 0) return;
                  const ok = files.filter((f) => isSubtitleFile(f.name));
                  if (ok.length < files.length) toast('这不是字幕文件，请选 .srt');
                  else if (ok.some((f) => /\.txt$/i.test(f.name))) toast('按 .txt 当字幕解析');
                  if (ok.length > 0) setPending({ ...pending, srts: ok });
                }}
              />
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <button className="btn btn-ghost grow" onClick={() => srtRef.current?.click()}>
                  选 Teacher / Student 两个 srt
                </button>
                {pending.srts.length > 0 && (
                  <button className="btn btn-quiet" onClick={() => setPending({ ...pending, srts: [] })}>
                    不要了
                  </button>
                )}
              </div>
              <p className="tiny" style={{ marginTop: 8 }}>
                srt 在 iPhone/iPad 上可能显示为「未知文件」，正常，能选就行。
              </p>
            </div>

            <div className="card" style={{ marginTop: 12, padding: 12, background: '#fff' }}>
              <div className="row-between">
                <div className="h3" style={{ fontSize: 16 }}>
                  老师原声（可选）
                </div>
                <div className="tiny">mp3 一条，按字幕时间切片播</div>
              </div>
              {pending.audio && (
                <div className="tiny" style={{ marginTop: 8 }}>
                  已选：{pending.audio.name} · {bytes(pending.audio.size)}
                </div>
              )}
              <input
                className="file-input"
                type="file"
                accept="audio/mpeg,.mp3,audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  if (f.size > 5 * 1024 * 1024) toast('这个音频有点大，可用 64kbps 单声道压一下更省');
                  setPending({ ...pending, audio: f });
                }}
              />
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <button
                  className="btn btn-ghost grow"
                  onClick={() => (document.querySelector('input[accept="audio/mpeg,.mp3,audio/*"]') as HTMLInputElement | null)?.click()}
                >
                  选一条 mp3（可跳过）
                </button>
                {pending.audio && (
                  <button className="btn btn-quiet" onClick={() => setPending({ ...pending, audio: undefined })}>
                    不要了
                  </button>
                )}
              </div>
            </div>

            <div className="row" style={{ marginTop: 14 }}>
              <button className="btn btn-primary grow" disabled={busy} onClick={() => void save()}>
                存到本机，去这一集
              </button>
              <button className="btn btn-ghost" onClick={() => setPending(null)}>
                取消
              </button>
            </div>
          </div>
        )}

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="h3">已经导入</div>
            <div className="pill">{materials.length} 集</div>
          </div>
          <p className="tiny" style={{ marginTop: 4 }}>
            补 srt 和老师原声请点进这一集，在集详情里加。
          </p>
          {materials.length === 0 ? (
            <p className="muted" style={{ marginTop: 12 }}>
              还没有素材。导入一集英文动画后，就能直接点「跟我读」或「讲故事」；srt 和原声点进这一集补。
            </p>
          ) : (
            <div className="list" style={{ marginTop: 6 }}>
              {materials.map((m) => {
                return (
                  <div className={`item${current?.id === m.id ? ' current' : ''}`} key={m.id} style={{ gap: 10 }}>
                    <button
                      className="grow row"
                      style={{ textAlign: 'left', padding: 0, gap: 10 }}
                      onClick={() => go('library', { id: m.id })}
                    >
                      <div className="avatar" style={{ background: 'var(--green-soft)', color: 'var(--green-deep)' }}>
                        {m.episode.slice(0, 4)}
                      </div>
                      <div className="grow">
                        <div className="item-title">{m.title}</div>
                        <div className="item-sub">
                          {m.blob.size === 0
                            ? '缺视频文件（备份恢复后需补齐）'
                            : `${m.duration > 0 ? fmtClock(m.duration) : '时长未知'} · ${boardText(m)}`}
                          {(guideMap[m.id]?.length ?? 0) > 0 ? ` · 导图 ${guideMap[m.id].length} 张` : ''}
                          {m.audioName ? (audios[m.id] ? ` · 原声 ${bytes(m.audioSize ?? 0)}` : ' · 音频需重新导入') : ''}
                        </div>
                      </div>
                      {m.passedAt ? <span className="pill pill-green">已通过</span> : null}
                      {m.blob.size === 0 ? (
                        <span
                          className="pill pill-yellow"
                          onClick={(e) => {
                            e.stopPropagation();
                            setAttachId(m.id);
                            inputRef.current?.click();
                          }}
                        >
                          补齐
                        </span>
                      ) : null}
                    </button>
                    <button
                      className={`btn btn-sm ${current?.id === m.id ? 'btn-quiet' : 'btn-ghost'}`}
                      style={{ whiteSpace: 'nowrap', flexShrink: 0, fontSize: 13, minHeight: 38, padding: '0 10px' }}
                      disabled={current?.id === m.id}
                      onClick={() => pickCurrent(m)}
                    >
                      {current?.id === m.id ? '正在练' : '练这集'}
                    </button>
                    <button className="iconbtn" aria-label="删除" onClick={() => void remove(m)}>
                      <IconTrash size={18} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </Page>
    </div>
  );
}

