// 素材库：只做两件事——导入整集视频、自动生成这一集的九宫格
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { IconFolder, IconTrash, IconUpload } from '../components/Icons';
import { toast } from '../components/Toast';
import { dbGet, dbPut, deleteMaterialDeep, getAllGuides, getMaterials, getRecordings, getStoryboards, getTeacherAudios } from '../lib/db';
import { probeDuration, stripExt } from '../lib/media';
import { ensureStoryboard } from '../lib/storyboard';
import { go, useRoute } from '../lib/router';
import { clearCurrentId, fallbackMaterial, getCurrentId, setCurrentId } from '../lib/current';
import { EpisodeDetail } from './EpisodeDetail';
import type { GuidePage, Material, Storyboard, TeacherAudio } from '../lib/types';
import { buildBank } from '../lib/srt';
import { bytes, fmtClock, uid } from '../lib/utils';

interface Pending {
  file: File;
  duration: number;
  episode: string;
  title: string;
  srts: File[];
  audio?: File;
}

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
  const [error, setError] = useState<string | null>(null);
  const [guideMap, setGuideMap] = useState<Record<string, GuidePage[]>>({});
  const [audios, setAudios] = useState<Record<string, TeacherAudio>>({});
  const inputRef = useRef<HTMLInputElement | null>(null);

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
    try {
      // 备份恢复回来后，用同名视频把这一集补齐
      if (attachId) {
        const m = await dbGet<Material>('materials', attachId);
        if (m) {
          const duration = await probeDuration(file);
          const next: Material = {
            ...m,
            blob: file,
            size: file.size,
            mimeType: file.type || m.mimeType,
            duration: duration || m.duration,
            fileName: file.name,
          };
          await dbPut('materials', next);
          toast('视频补齐了，九宫格会重新生成');
          setAttachId(null);
          void refresh();
          void ensureStoryboard(next, { force: true });
        }
        return;
      }
      const duration = await probeDuration(file);
      const base = stripExt(file.name);
      setPending({
        file,
        duration,
        episode: '',
        title: base.length > 28 ? `${base.slice(0, 28)}…` : base,
        srts: [],
      });
    } catch {
      setError('这个文件读不出来，换一个 mp4 / mov / m4a 试试。');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  /** 读 srt、整理题库并落库；Teacher 必需，Student 可选 */
  const attachSrt = async (mat: Material, files: File[]) => {
    const teacherFile = files.find((f) => /teacher/i.test(f.name)) ?? files[0];
    const studentFile = files.find((f) => /student/i.test(f.name));
    if (!teacherFile) return null;
    const teacherText = await teacherFile.text();
    const studentText = studentFile ? await studentFile.text() : undefined;
    const bank = buildBank({
      materialId: mat.id,
      teacherText,
      teacherName: teacherFile.name,
      studentText,
      studentName: studentFile?.name,
    });
    if (bank.warmup.length + bank.challenge.length === 0) return null;
    await dbPut('banks', bank);
    return { bank };
  };

  const save = async () => {
    if (!pending) return;
    setBusy(true);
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
        const r = await attachSrt(material, pending.srts);
        if (r) {
          toast(`题库已整理：热身 ${r.bank.warmup.length} 题、挑战 ${r.bank.challenge.length} 题`);
        } else {
          toast('字幕里没认出题目，先用通用问法');
        }
      }
      setPending(null);
      toast('已存到本机，九宫格在后台做，现在就能开始跟我读');
      // 不 await：生成放后台，家长不等它
      void ensureStoryboard(material);
      go('library', { id: material.id });
    } catch {
      setError('保存失败，可能是存储空间不够。删掉旧的一集再试。');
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
              {error}
            </div>
          )}
        </div>

        {pending && (
          <div className="card" style={{ marginTop: 14, borderColor: 'var(--green)' }}>
            <div className="h3">这一集叫什么？</div>
            <div className="muted" style={{ margin: '4px 0 12px' }}>
              {pending.file.name} · {pending.duration > 0 ? fmtClock(pending.duration) : '时长未知'} · {bytes(pending.file.size)}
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
                className="file-input"
                type="file"
                accept=".srt,text/plain"
                multiple
                onChange={(e) => setPending({ ...pending, srts: Array.from(e.target.files ?? []) })}
              />
              <div className="row" style={{ marginTop: 8, gap: 8 }}>
                <button className="btn btn-ghost grow" onClick={() => (document.querySelector('input[accept=".srt,text/plain"]') as HTMLInputElement | null)?.click()}>
                  选 Teacher / Student 两个 srt
                </button>
                {pending.srts.length > 0 && (
                  <button className="btn btn-quiet" onClick={() => setPending({ ...pending, srts: [] })}>
                    不要了
                  </button>
                )}
              </div>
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
          {materials.length === 0 ? (
            <p className="muted" style={{ marginTop: 12 }}>
              还没有素材。导入一集英文动画后，就能直接点「跟我读」或「讲故事」。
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

