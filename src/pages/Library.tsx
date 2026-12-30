// 素材库：只做两件事——导入整集视频、自动生成这一集的九宫格
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { ImageViewer } from '../components/Zoom';
import { PackEditor } from '../components/PackEditor';
import { IconChevron, IconFolder, IconGrid, IconPlus, IconTrash, IconUpload } from '../components/Icons';
import { toast } from '../components/Toast';
import { dbDelete, dbGet, dbPut, deleteMaterialDeep, getAllGuides, getBanks, getGuides, getMaterials, getPacks, getRecordings, getStoryboards, getTeacherAudios } from '../lib/db';
import { useObjectUrl } from '../lib/hooks';
import { probeDuration, stripExt } from '../lib/media';
import { ensureStoryboard } from '../lib/storyboard';
import { go } from '../lib/router';
import type { ContentPack, GuidePage, Material, RetellNode, SrtBank, Storyboard, TeacherAudio } from '../lib/types';
import { parsePdfFile } from '../lib/pdfpack';
import { buildBank, srtMatchesEpisode } from '../lib/srt';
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
  const [materials, setMaterials] = useState<Material[]>([]);
  const [boards, setBoards] = useState<Record<string, Storyboard>>({});
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [attachId, setAttachId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guideMap, setGuideMap] = useState<Record<string, GuidePage[]>>({});
  const [guideFor, setGuideFor] = useState<string | null>(null);
  const [zoom, setZoom] = useState<string | null>(null);
  const [packs, setPacks] = useState<Record<string, ContentPack>>({});
  const [banks, setBanks] = useState<Record<string, SrtBank>>({});
  const [audios, setAudios] = useState<Record<string, TeacherAudio>>({});
  const [parsing, setParsing] = useState('');
  const [draft, setDraft] = useState<{ name: string; nodes: RetellNode[] } | null>(null);
  const [packMsg, setPackMsg] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const guideInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const srtInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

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
    const bk = await getBanks();
    const bankMap: Record<string, SrtBank> = {};
    for (const x of bk) bankMap[x.materialId] = x;
    setBanks(bankMap);
    const pk = await getPacks();
    const pmap: Record<string, ContentPack> = {};
    for (const x of pk) pmap[x.materialId] = x;
    setPacks(pmap);
    const gs = await getAllGuides();
    const gmap: Record<string, GuidePage[]> = {};
    for (const g of gs.sort((a, b) => a.createdAt - b.createdAt)) {
      (gmap[g.materialId] ??= []).push(g);
    }
    setGuideMap(gmap);
  };

  // 家长导图页：从相册或文件里选，可以多张，存在本机
  const addGuides = async (files: FileList | null) => {
    if (!guideFor || !files || files.length === 0) return;
    const target = guideFor;
    let n = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const page: GuidePage = { id: uid(), materialId: target, blob: file, createdAt: Date.now() + n };
      await dbPut('guides', page);
      n += 1;
    }
    if (guideInputRef.current) guideInputRef.current.value = '';
    toast(n > 0 ? `加了 ${n} 张导图` : '这些文件不是图片');
    void refresh();
  };

  // 导入导图 PDF：抽文字层 → 八组确认页；没有文字层就只当参考页
  const onPdf = async (file: File | undefined) => {
    if (!file || !guideFor) return;
    const target = guideFor;
    setParsing('正在读这份 PDF…');
    setPackMsg('');
    try {
      const r = await parsePdfFile(file);
      let pageCount = 0;
      for (const blob of r.pages) {
        const page: GuidePage = { id: uid(), materialId: target, blob, createdAt: Date.now() + pageCount };
        await dbPut('guides', page);
        pageCount += 1;
      }
      void refresh();
      if (!r.hasText) {
        setPackMsg('这份没有文字，只能用来看图（已经存成参考页了）。');
        toast('这份没有文字，只能用来看图');
        return;
      }
      setDraft({ name: file.name, nodes: r.nodes });
      if (r.found < 8) setPackMsg(`只认出 ${r.found} 组，其余先按通用问法补上，确认页里可以改。`);
    } catch {
      setPackMsg('这份 PDF 读不出来，可以截图后按图片导入。');
      toast('这份 PDF 读不出来');
    } finally {
      setParsing('');
      if (pdfInputRef.current) pdfInputRef.current.value = '';
    }
  };

  const confirmPack = async (nodes: RetellNode[]) => {
    if (!guideFor || !draft) return;
    await dbPut('packs', {
      materialId: guideFor,
      sourceName: draft.name,
      nodes,
      createdAt: Date.now(),
    });
    setDraft(null);
    setPackMsg('内容包已启用，讲故事就用这套问法。');
    toast('内容包已启用');
    void refresh();
  };

  const removePack = async () => {
    if (!guideFor) return;
    if (!window.confirm('删掉这一集的内容包？删掉后讲故事回到通用问法。')) return;
    await dbDelete('packs', guideFor);
    setPackMsg('内容包已删掉，回到通用问法。');
    void refresh();
  };

  const removeGuide = async (g: GuidePage) => {
    if (!window.confirm('删掉这张导图页？')) return;
    await dbDelete('guides', g.id);
    toast('已删除');
    void refresh();
  };

  useEffect(() => {
    void refresh();
  }, []);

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

  /** 老师原声：存 IndexedDB，超过 5MB 给一句压缩建议 */
  const attachAudio = async (mat: Material, file: File) => {
    if (file.size > 5 * 1024 * 1024) toast('这个音频有点大，可用 64kbps 单声道压一下更省');
    await dbPut('audios', {
      materialId: mat.id,
      blob: file,
      name: file.name,
      size: file.size,
      createdAt: Date.now(),
    });
    await dbPut('materials', { ...mat, audioName: file.name, audioSize: file.size });
    toast('老师原声存好了');
    void refresh();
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
    return { bank, mismatch: !srtMatchesEpisode(teacherFile.name, mat) };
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
          if (r.mismatch) toast('注意：字幕文件名跟这一集对不上，先去讲故事页看一眼');
        } else {
          toast('字幕里没认出题目，先用通用问法');
        }
      }
      setPending(null);
      toast('已存到本机，九宫格在后台做，现在就能开始跟我读');
      // 不 await：生成放后台，家长不等它
      void ensureStoryboard(material);
      go('episode', { id: material.id });
    } catch {
      setError('保存失败，可能是存储空间不够。删掉旧的一集再试。');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (m: Material) => {
    if (!window.confirm(`删除「${m.title}」？这一集的九宫格和录音也会一起删掉，不能恢复。`)) return;
    await deleteMaterialDeep(m.id);
    toast('已删除');
    void refresh();
  };

  const boardText = (m: Material) => {
    const b = boards[m.id];
    if (!b) return '九宫格待生成';
    if (b.status === 'pending') return `九宫格生成中 ${Math.round(b.progress * 100)}%`;
    if (b.status === 'error') return '九宫格没生成出来（点进去可重试）';
    return `九宫格 ${b.picks.length} 张 · 录音 ${counts[m.id] ?? 0} 条`;
  };

  // 还没通过的最早一集是"当前集"，它后面导入的集先锁着
  const current = [...materials].sort((a, b) => a.createdAt - b.createdAt).find((m) => !m.passedAt);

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
                const b = boards[m.id];
                return (
                  <div className="item" key={m.id}>
                    <button
                      className="grow row"
                      style={{ textAlign: 'left', padding: 0, gap: 12 }}
                      onClick={() => go('episode', { id: m.id })}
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
                      {m.passedAt ? (
                        <span className="pill pill-green">已通过</span>
                      ) : current && m.id !== current.id ? (
                        <span className="pill">等上一集</span>
                      ) : null}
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
                      ) : b?.status === 'pending' ? (
                        <span className="pill pill-yellow">{Math.round(b.progress * 100)}%</span>
                      ) : b?.status === 'error' ? (
                        <span className="pill pill-yellow">重试</span>
                      ) : (
                        <IconChevron />
                      )}
                    </button>
                    <button
                      className="iconbtn"
                      aria-label="导图页"
                      onClick={() => {
                        setGuideFor((prev) => (prev === m.id ? null : m.id));
                        void getGuides(m.id).then((g) => setGuideMap((prev) => ({ ...prev, [m.id]: g })));
                      }}
                    >
                      <IconGrid size={18} />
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

        {guideFor && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="row-between">
              <div className="h3">导图页 · {materials.find((m) => m.id === guideFor)?.title ?? ''}</div>
              <button className="btn btn-sm btn-quiet" onClick={() => setGuideFor(null)}>
                收起
              </button>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>
              拍下书上的故事导图或图片，讲故事时孩子可以照着看，也可以点开放大。可以放多张，只存本机。
            </p>
            <div className="thumb-grid" style={{ marginTop: 12 }}>
              {(guideMap[guideFor] ?? []).map((g) => (
                <GuideThumb key={g.id} guide={g} onZoom={setZoom} onDelete={() => void removeGuide(g)} />
              ))}
              <button className="thumb-add" aria-label="添加导图页" onClick={() => guideInputRef.current?.click()}>
                <IconPlus size={20} />
                <span className="tiny">添加</span>
              </button>
            </div>
            <div className="row" style={{ marginTop: 12, gap: 8 }}>
              <button className="btn btn-ghost grow" disabled={!!parsing} onClick={() => pdfInputRef.current?.click()}>
                导入导图 PDF
              </button>
              <button className="btn btn-ghost" onClick={() => srtInputRef.current?.click()}>
                导入 srt 题库
              </button>
              <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <button className="btn btn-ghost grow" onClick={() => audioInputRef.current?.click()}>
                {audios[guideFor] || materials.find((m) => m.id === guideFor)?.audioName ? '换老师原声' : '导入老师原声'}
              </button>
              {(audios[guideFor] || materials.find((m) => m.id === guideFor)?.audioName) && (
                <button
                  className="btn btn-quiet"
                  onClick={async () => {
                    const mat = materials.find((m) => m.id === guideFor);
                    if (!mat) return;
                    if (!window.confirm('删掉这一集的老师原声？题目会用合成音。')) return;
                    await dbDelete('audios', mat.id);
                    await dbPut('materials', { ...mat, audioName: undefined, audioSize: undefined });
                    toast('原声已删掉');
                    void refresh();
                  }}
                >
                  删原声
                </button>
              )}
            </div>
            <div className="tiny" style={{ marginTop: 6 }}>
              {audios[guideFor]
                ? `原声：${audios[guideFor].name} · ${bytes(audios[guideFor].size)}`
                : materials.find((m) => m.id === guideFor)?.audioName
                  ? '原声待重新导入（备份恢复后音频不会跟着回来）'
                  : '没有原声时题目用合成音，照常能练'}
            </div>
            {banks[guideFor] && (
                <button
                  className="btn btn-quiet"
                  onClick={async () => {
                    if (!window.confirm('删掉这一集的题库？删掉后讲故事回到通用问法。')) return;
                    await dbDelete('banks', guideFor);
                    toast('题库已删掉');
                    void refresh();
                  }}
                >
                  删题库
                </button>
              )}
              {packs[guideFor] && (
                <button className="btn btn-quiet" onClick={() => void removePack()}>
                  删掉内容包
                </button>
              )}
            </div>
            {packs[guideFor] && (
              <div className="tiny" style={{ marginTop: 8 }}>
                内容包已启用 · {packs[guideFor].nodes.length} 组 · {packs[guideFor].sourceName}
              </div>
            )}
            <div className="row" style={{ marginTop: 10, gap: 8 }}>
              <button className="btn btn-ghost grow" onClick={() => audioInputRef.current?.click()}>
                {audios[guideFor] || materials.find((m) => m.id === guideFor)?.audioName ? '换老师原声' : '导入老师原声'}
              </button>
              {(audios[guideFor] || materials.find((m) => m.id === guideFor)?.audioName) && (
                <button
                  className="btn btn-quiet"
                  onClick={async () => {
                    const mat = materials.find((m) => m.id === guideFor);
                    if (!mat) return;
                    if (!window.confirm('删掉这一集的老师原声？题目会用合成音。')) return;
                    await dbDelete('audios', mat.id);
                    await dbPut('materials', { ...mat, audioName: undefined, audioSize: undefined });
                    toast('原声已删掉');
                    void refresh();
                  }}
                >
                  删原声
                </button>
              )}
            </div>
            <div className="tiny" style={{ marginTop: 6 }}>
              {audios[guideFor]
                ? `原声：${audios[guideFor].name} · ${bytes(audios[guideFor].size)}`
                : materials.find((m) => m.id === guideFor)?.audioName
                  ? '原声待重新导入（备份恢复后音频不会跟着回来）'
                  : '没有原声时题目用合成音，照常能练'}
            </div>
            {banks[guideFor] && (
              <div className="tiny" style={{ marginTop: 6 }}>
                题库已启用 · 热身 {banks[guideFor].warmup.length} 题 · 挑战 {banks[guideFor].challenge.length} 题 · 参考{' '}
                {banks[guideFor].reference.length} 句 · {banks[guideFor].teacherName}
              </div>
            )}
            {(parsing || packMsg) && (
              <div className="banner banner-plain" style={{ marginTop: 10 }}>
                {parsing || packMsg}
              </div>
            )}
            <input
              ref={guideInputRef}
              className="file-input"
              type="file"
              accept="image/*"
              multiple
              onChange={(e) => void addGuides(e.target.files)}
            />
            <input
              ref={pdfInputRef}
              className="file-input"
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void onPdf(e.target.files?.[0])}
            />
            <input
              ref={audioInputRef}
              className="file-input"
              type="file"
              accept="audio/mpeg,.mp3,audio/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                const mat = materials.find((m) => m.id === guideFor);
                if (audioInputRef.current) audioInputRef.current.value = '';
                if (!f || !mat) return;
                await attachAudio(mat, f);
              }}
            />
            <input
              ref={srtInputRef}
              className="file-input"
              type="file"
              accept=".srt,text/plain"
              multiple
              onChange={async (e) => {
                const files = Array.from(e.target.files ?? []);
                const mat = materials.find((m) => m.id === guideFor);
                if (!files.length || !mat) return;
                const r = await attachSrt(mat, files);
                if (srtInputRef.current) srtInputRef.current.value = '';
                if (!r) {
                  toast('字幕里没认出题目，先用通用问法');
                  return;
                }
                toast(`题库已整理：热身 ${r.bank.warmup.length} 题、挑战 ${r.bank.challenge.length} 题`);
                if (r.mismatch) toast('注意：字幕文件名跟这一集对不上');
                void refresh();
              }}
            />
          </div>
        )}

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          素材与录音都保存在浏览器本地数据库里，清空浏览器数据会一起丢掉，记得定期备份。
        </p>
      </Page>
      {zoom && <ImageViewer src={zoom} onClose={() => setZoom(null)} />}
      {draft && (
        <PackEditor
          filename={draft.name}
          initial={draft.nodes}
          onCancel={() => {
            setDraft(null);
            setPackMsg('没有确认，这一集先用通用问法。');
          }}
          onConfirm={(nodes) => void confirmPack(nodes)}
        />
      )}
    </div>
  );
}

/* 导图缩略图：点图放大，右上角删除 */
function GuideThumb({ guide, onZoom, onDelete }: { guide: GuidePage; onZoom: (u: string) => void; onDelete: () => void }) {
  const url = useObjectUrl(guide.blob);
  return (
    <div className="thumb">
      <button className="thumb-img" aria-label="放大这张导图" onClick={() => url && onZoom(url)}>
        {url && <img src={url} alt="导图页" />}
      </button>
      <button className="thumb-del" aria-label="删除这张导图" onClick={onDelete}>
        <IconTrash size={14} />
      </button>
    </div>
  );
}
