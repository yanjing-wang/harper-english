// 备份与设置：导出/导入、存储占用、下周时间、隐私说明
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { toast } from '../components/Toast';
import { IconDownload, IconTrash, IconUpload } from '../components/Icons';
import { dbClear, dbDelete, dbCount, dbGet, dbPut, getAllGuides, getBanks, getClips, getMaterials, getRecordings, getSessions, getStoryboards } from '../lib/db';
import { loadSettings, saveSettings } from '../lib/settings';
import type { Clip, GuidePage, Material, Recording, Session, SrtBank, Storyboard, StoryFrame } from '../lib/types';
import { bytes, todayStr } from '../lib/utils';
import { clearBook, loadBook, saveBook, type Book } from '../lib/wordbook';
import { usageBreakdown, type Usage } from '../lib/storage';
import { ensurePersist, persistText, readPersist, type PersistState } from '../lib/persist';

interface BackupRecording extends Omit<Recording, 'blob'> {
  audio?: { mimeType: string; ext: string; data: string };
}

/** 录音文件的常见扩展名（备份导出的就是 .m4a / .webm） */
const AUDIO_EXT_RE = /\.(m4a|mp4|webm|mp3|wav|aac|ogg|oga|opus|weba)$/i;

interface BackupStoryboard {
  materialId: string;
  status: 'pending' | 'ready' | 'error';
  progress: number;
  error: string;
  picks: number[];
  frames: { time: number; mimeType: string; data: string }[];
}

interface BackupGuide {
  id: string;
  materialId: string;
  createdAt: number;
  mimeType: string;
  data: string;
}

interface BackupFile {
  app: string;
  version: number;
  exportedAt: string;
  note: string;
  materials: Omit<Material, 'blob'>[];
  clips: Clip[];
  recordings: BackupRecording[];
  sessions: Session[];
  settings: unknown;
  wordbook?: Book;
  storyboards?: BackupStoryboard[];
  guides?: BackupGuide[];
  banks?: SrtBank[];
}

function saveFile(name: string, data: Blob): void {
  const url = URL.createObjectURL(data);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 20000);
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result);
      resolve(s.slice(s.indexOf(',') + 1));
    };
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function base64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type });
}

export default function Settings() {
  const [name, setName] = useState(loadSettings().childName);
  const [stallSec, setStallSec] = useState(loadSettings().stallSec);
  const [showModel, setShowModel] = useState(loadSettings().showModel);
  const [reminder, setReminder] = useState(loadSettings().backupReminder);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [persist, setPersist] = useState<PersistState | null>(null);
  const [stats, setStats] = useState({ materials: 0, clips: 0, recordings: 0, sessions: 0, boards: 0, guides: 0, usage: 0, quota: 0 });
  const [busy, setBusy] = useState('');
  const jsonRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<HTMLInputElement | null>(null);

  const refresh = async () => {
    const [materials, clips, recordings, sessions, boards, guides] = await Promise.all([
      dbCount('materials'),
      dbCount('clips'),
      dbCount('recordings'),
      dbCount('sessions'),
      dbCount('storyboards'),
      dbCount('guides'),
    ]);
    let usage = 0;
    let quota = 0;
    try {
      const est = await navigator.storage?.estimate?.();
      usage = est?.usage ?? 0;
      quota = est?.quota ?? 0;
    } catch {
      // 某些浏览器不给估算
    }
    setStats({ materials, clips, recordings, sessions, boards, guides, usage, quota });
    setUsage(await usageBreakdown());
    setPersist(readPersist() ?? (await ensurePersist()));
  };

  useEffect(() => {
    void refresh();
  }, []);

  const buildBackup = async (withAudio: boolean): Promise<BackupFile> => {
    const [materials, recordings, sessions, boards, guides, banks] = await Promise.all([
      getMaterials(),
      getRecordings(),
      getSessions(),
      getStoryboards(),
      getAllGuides(),
      getBanks(),
    ]);
    const clips: Clip[] = [];
    for (const m of materials) {
      clips.push(...(await getClips(m.id)));
    }
    const recs: BackupRecording[] = [];
    for (const r of recordings) {
      const { blob, ...rest } = r;
      const item: BackupRecording = rest;
      if (withAudio && blob.size > 0) {
        item.audio = { mimeType: r.mimeType, ext: r.ext, data: await blobToBase64(blob) };
      }
      recs.push(item);
    }
    // 九宫格是本地生成的，备份里也带上，换设备不用重新算
    const boardsOut: BackupStoryboard[] = [];
    for (const b of boards) {
      if (b.status !== 'ready' || b.frames.length === 0) {
        boardsOut.push({ materialId: b.materialId, status: b.status, progress: b.progress, error: b.error, picks: b.picks, frames: [] });
        continue;
      }
      const frames: BackupStoryboard['frames'] = [];
      for (const f of b.frames) {
        frames.push({ time: f.time, mimeType: f.blob.type || 'image/jpeg', data: await blobToBase64(f.blob) });
      }
      boardsOut.push({ materialId: b.materialId, status: b.status, progress: 1, error: '', picks: b.picks, frames });
    }
    // 家长导图也一起带走，换设备不用重新拍
    const guidesOut: BackupGuide[] = [];
    for (const g of guides) {
      guidesOut.push({
        id: g.id,
        materialId: g.materialId,
        createdAt: g.createdAt,
        mimeType: g.blob.type || 'image/jpeg',
        data: await blobToBase64(g.blob),
      });
    }
    return {
      app: 'family-speak-coach',
      version: 3,
      exportedAt: new Date().toISOString(),
      note: '视频素材不包含在备份里（体积大），导入后需要重新选一次本地文件。录音与九宫格画面在完整备份模式下内嵌。',
      materials: materials.map(({ blob, ...rest }) => rest),
      clips,
      recordings: recs,
      sessions,
      settings: loadSettings(),
      // 单词与动词的进度也在本机，一起备份
      wordbook: loadBook(),
      storyboards: boardsOut,
      guides: guidesOut,
      banks,
    };
  };

  // 清理旧录音：保留最近 20 条且 30 天内的（两条规则取先到者）
  const cleanOldRecordings = async () => {
    const all = (await getRecordings()).sort((a, b) => b.createdAt - a.createdAt);
    const cutoff = Date.now() - 30 * 24 * 3600 * 1000;
    const del = all.filter((r, i) => i >= 20 || r.createdAt < cutoff);
    if (del.length === 0) {
      toast('没有要清理的旧录音');
      return;
    }
    const size = del.reduce((n, r) => n + (r.blob?.size ?? 0), 0);
    const ok = window.confirm(
      `会删掉 ${del.length} 条旧录音（约 ${bytes(size)}）：最近 20 条以内且 30 天内的不动，其余删掉。删了不能恢复，备份里也不含录音。`,
    );
    if (!ok) return;
    for (const r of del) await dbDelete('recordings', r.id);
    toast(`清掉了 ${del.length} 条旧录音`);
    await refresh();
  };

  const exportFull = async () => {
    setBusy('正在打包…');
    try {
      const data = await buildBackup(true);
      saveFile(`speak-coach-backup-${todayStr()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
      toast('完整备份已开始下载');
    } finally {
      setBusy('');
    }
  };

  const exportLite = async () => {
    setBusy('正在下载…');
    try {
      const data = await buildBackup(false);
      saveFile(`speak-coach-records-${todayStr()}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }));
      const recs = await getRecordings();
      for (const r of recs) {
        if (r.blob.size === 0) continue;
        const name = `${r.date}_${r.kind}_${r.id}.${r.ext}`;
        saveFile(name, r.blob);
        // Safari 连续下载会互相打断，间隔一下
        await new Promise((res) => setTimeout(res, 350));
      }
      toast(`记录 JSON + ${recs.length} 条录音已下载`);
    } finally {
      setBusy('');
    }
  };

  const importJson = async (file: File | undefined) => {
    if (!file) return;
    // iOS 上带 accept 的 .json 会灰掉选不了，所以不设 accept，选完自己看扩展名和内容
    if (!/\.json$/i.test(file.name)) {
      toast('这不是备份文件，请选导出的 .json');
      if (jsonRef.current) jsonRef.current.value = '';
      return;
    }
    setBusy('正在恢复…');
    try {
      const text = await file.text();
      let data: BackupFile;
      try {
        data = JSON.parse(text) as BackupFile;
      } catch {
        toast('这不是备份文件，内容读不出来');
        return;
      }
      if (data.app !== 'family-speak-coach') {
        toast('这不是备份文件，不是本应用导出的');
        return;
      }
      for (const m of data.materials ?? []) {
        const exists = await dbGet<Material>('materials', m.id);
        if (exists) {
          // 视频文件保留本机现有那份
          await dbPut('materials', { ...m, blob: exists.blob });
        } else {
          await dbPut('materials', { ...m, blob: new Blob([], { type: m.mimeType }) });
        }
      }
      let clipsAdded = 0;
      for (const c of data.clips ?? []) {
        if (!(await dbGet<Clip>('clips', c.id))) {
          await dbPut('clips', c);
          clipsAdded += 1;
        }
      }
      let audioOk = 0;
      let missing = 0;
      let kept = 0;
      for (const r of data.recordings ?? []) {
        const { audio, ...rest } = r;
        const existing = await dbGet<Recording>('recordings', r.id);
        // 没有内嵌音频时，绝不能用空 blob 覆盖本机已有的录音
        const keepExisting = existing && existing.blob.size > 0 ? existing.blob : null;
        const blob = audio
          ? base64ToBlob(audio.data, audio.mimeType)
          : (keepExisting ?? new Blob([], { type: r.mimeType }));
        if (audio) audioOk += 1;
        if (!audio && keepExisting) kept += 1;
        if (!audio && !keepExisting) missing += 1;
        await dbPut('recordings', { ...rest, blob });
      }
      for (const s of data.sessions ?? []) await dbPut('sessions', s);
      // 九宫格：备份里带画面就恢复，不带就留空等重新生成
      let boardsOk = 0;
      for (const b of data.storyboards ?? []) {
        const existing = await dbGet<Storyboard>('storyboards', b.materialId);
        const frames: StoryFrame[] = (b.frames ?? [])
          .filter((f) => f.data)
          .map((f) => ({ time: f.time, blob: base64ToBlob(f.data, f.mimeType || 'image/jpeg') }));
        if (frames.length === 0 && existing) continue; // 本机已有就别用空数据覆盖
        const board: Storyboard = {
          materialId: b.materialId,
          status: frames.length > 0 ? 'ready' : b.status === 'ready' ? 'error' : b.status,
          progress: frames.length > 0 ? 1 : 0,
          error: frames.length > 0 ? '' : b.error || '备份里没有九宫格画面，打开这一集会自动重新生成',
          frames,
          picks: b.picks ?? [],
          updatedAt: Date.now(),
        };
        await dbPut('storyboards', board);
        if (frames.length > 0) boardsOk += 1;
      }
      let guidesOk = 0;
      for (const g of data.guides ?? []) {
        if (!g.data) continue;
        if (await dbGet<GuidePage>('guides', g.id)) continue;
        await dbPut('guides', {
          id: g.id,
          materialId: g.materialId,
          createdAt: g.createdAt,
          blob: base64ToBlob(g.data, g.mimeType || 'image/jpeg'),
        });
        guidesOk += 1;
      }
      for (const b of data.banks ?? []) {
        if (b && b.materialId && Array.isArray(b.warmup) && Array.isArray(b.challenge)) await dbPut('banks', b);
      }
      if (data.settings && typeof data.settings === 'object') {
        const s = data.settings as { childName?: string; weekPlan?: { days: number[]; time: string } | null };
        if (s.childName) {
          saveSettings({ childName: s.childName, weekPlan: s.weekPlan ?? null });
          setName(s.childName);
        }
      }
      if (data.wordbook && typeof data.wordbook === 'object' && data.wordbook.cards) {
        saveBook(data.wordbook);
      }
      const parts = [`${clipsAdded} 句`, `${audioOk} 条带音频`];
      if (boardsOk > 0) parts.push(`${boardsOk} 集九宫格`);
      if (guidesOk > 0) parts.push(`${guidesOk} 张导图`);
      if (kept > 0) parts.push(`${kept} 条沿用本机录音`);
      if (missing > 0) parts.push(`${missing} 条没有音频，需要补录音文件`);
      const hadAudio = (data.materials ?? []).some((m) => m && (m as Material).audioName);
      toast(`恢复完成：${parts.join(' · ')}${hadAudio ? ' · 音频需重新导入' : ''}`);
      void refresh();
    } catch {
      toast('恢复失败，可能是存储空间不够；原来本机的数据没动');
    } finally {
      setBusy('');
      if (jsonRef.current) jsonRef.current.value = '';
    }
  };

  const importAudio = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy('正在补录音…');
    let matched = 0;
    let notAudio = 0;
    try {
      for (const file of Array.from(files)) {
        // 同样不靠 accept 过滤：选完再看是不是音频
        if (!file.type.startsWith('audio/') && !AUDIO_EXT_RE.test(file.name)) {
          notAudio += 1;
          continue;
        }
        const m = file.name.match(/_([0-9a-zA-Z-]{8,})\.[a-z0-9]+$/i);
        if (!m) continue;
        const id = m[1];
        const rec = await dbGet<Recording>('recordings', id);
        if (!rec) continue;
        await dbPut('recordings', { ...rec, blob: file, mimeType: file.type || rec.mimeType });
        matched += 1;
      }
      if (notAudio > 0 && matched === 0) toast('这不是录音文件，选备份里的 .m4a / .webm');
      else toast(matched > 0 ? `补齐了 ${matched} 条录音` : '没有文件能对上（文件名要保留备份时的 id）');
      void refresh();
    } finally {
      setBusy('');
      if (audioRef.current) audioRef.current.value = '';
    }
  };

  const clearRecordings = async () => {
    if (!window.confirm('删掉所有录音？句子、打卡和设置会保留。')) return;
    await dbClear('recordings');
    toast('录音已清空');
    void refresh();
  };

  const clearAll = async () => {
    if (!window.confirm('清空全部本地数据（素材、九宫格、录音、打卡、单词进度）？不能恢复。')) return;
    if (!window.confirm('真的清空？建议先导出一份备份。')) return;
    await dbClear('materials');
    await dbClear('clips');
    await dbClear('recordings');
    await dbClear('sessions');
    await dbClear('storyboards');
    await dbClear('guides');
    await dbClear('banks');
    clearBook();
    toast('已清空');
    void refresh();
  };

  const usagePct = stats.quota > 0 ? Math.min(100, (stats.usage / stats.quota) * 100) : 0;
  // 存储块用更细的位数，方便家长对得上具体大小
  const fmtSize = (n: number) =>
    n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;

  return (
    <div>
      <TopBar title="备份与设置" />
      <Page>
        <div className="card">
          <div className="h3">孩子怎么称呼</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="例如 朵朵" />
            <button
              className="btn btn-primary"
              onClick={() => {
                saveSettings({ childName: name.trim() || '宝贝' });
                toast('改好了');
              }}
            >
              保存
            </button>
          </div>
          <p className="muted" style={{ marginTop: 8 }}>
            只会出现在问候语和夸奖文案里，不上传。
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">讲故事卡壳阈值</div>
          <p className="muted" style={{ marginTop: 6 }}>
            讲故事录音里静音超过多少秒算一次卡壳。默认 5 秒，孩子想得慢就调到 6~8 秒。
          </p>
          <div className="chips" style={{ marginTop: 12 }}>
            {[3, 4, 5, 6, 8].map((s) => (
              <button
                key={s}
                className={`chip${stallSec === s ? ' on' : ''}`}
                style={{ minHeight: 44 }}
                onClick={() => {
                  setStallSec(s);
                  saveSettings({ stallSec: s });
                  toast(`卡壳阈值改成 ${s} 秒`);
                }}
              >
                {s} 秒
              </button>
            ))}
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">讲故事的示范句</div>
          <p className="muted" style={{ marginTop: 6 }}>
            讲故事打到第四层才是完整示范句。默认关着，孩子自己讲更好；想给她照着说的时候可以打开。
          </p>
          <div className="chips" style={{ marginTop: 12 }}>
            {[
              { v: true, label: '开' },
              { v: false, label: '关（默认）' },
            ].map((o) => (
              <button
                key={String(o.v)}
                className={`chip${showModel === o.v ? ' on' : ''}`}
                style={{ minHeight: 44 }}
                onClick={() => {
                  setShowModel(o.v);
                  saveSettings({ showModel: o.v });
                  toast(o.v ? '示范句已打开' : '示范句已关掉');
                }}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">本机数据</div>
          <div className="grid-2" style={{ marginTop: 10 }}>
            <div className="tiny">素材 {stats.materials} 集</div>
            <div className="tiny">九宫格 {stats.boards} 集</div>
            <div className="tiny">录音 {stats.recordings} 条</div>
            <div className="tiny">打卡 {stats.sessions} 条</div>
            <div className="tiny">导图页 {stats.guides} 张</div>
          </div>
          {stats.usage > 0 && (
            <>
              <div className="meter" style={{ marginTop: 12 }}>
                <i style={{ width: `${usagePct}%` }} />
              </div>
              <div className="tiny" style={{ marginTop: 6 }}>
                已用 {bytes(stats.usage)}
                {stats.quota > 0 ? ` / 浏览器给的额度约 ${bytes(stats.quota)}` : ''}
              </div>
            </>
          )}

          <div className="card" style={{ marginTop: 12, padding: 12, background: '#fff' }}>
            <div className="row-between">
              <div className="h3" style={{ fontSize: 16 }}>
                存储占用
              </div>
              <div className="tiny">{usage ? `合计 ${fmtSize(usage.total)}` : '统计中…'}</div>
            </div>
            {usage && (
              <div style={{ marginTop: 8 }}>
                {[
                  ['音频', usage.audio],
                  ['九宫格', usage.board],
                  ['录音', usage.rec],
                  ['其他', usage.other],
                ].map(([label, v]) => (
                  <div key={label as string} className="row-between" style={{ padding: '3px 0' }}>
                    <span className="muted">{label}</span>
                    <span className="tiny">{fmtSize(v as number)}</span>
                  </div>
                ))}
                <div className="meter" style={{ marginTop: 8 }}>
                  <i style={{ width: `${usage.quota > 0 ? Math.min(100, (usage.total / usage.quota) * 100) : 4}%` }} />
                </div>
                <div className="tiny" style={{ marginTop: 6 }}>
                  {usage.quota > 0
                    ? `浏览器给的额度约 ${bytes(usage.quota)}${
                        usage.total / usage.quota > 0.8 ? ' · 快满了，建议先导出备份再清理旧录音' : ''
                      }`
                    : '浏览器没给额度信息'}
                </div>
                <div className="tiny" style={{ marginTop: 4 }}>
                  持久化：{persistText(persist)}
                </div>
              </div>
            )}
            <button className="btn btn-ghost btn-block" style={{ marginTop: 10 }} onClick={() => void cleanOldRecordings()}>
              清理旧录音（保留最近 30 天 / 20 条）
            </button>
          </div>

          <div className="row-between" style={{ marginTop: 12 }}>
            <div className="grow">
              <div className="h3" style={{ fontSize: 16 }}>
                每周日提醒导出备份
              </div>
              <div className="tiny">当天第一次打开弹一次，点过就不再打扰</div>
            </div>
            <div className="chips">
              {[
                { v: true, label: '开' },
                { v: false, label: '关' },
              ].map((o) => (
                <button
                  key={String(o.v)}
                  className={`chip${reminder === o.v ? ' on' : ''}`}
                  style={{ minHeight: 38 }}
                  onClick={() => {
                    setReminder(o.v);
                    saveSettings({ backupReminder: o.v });
                    toast(o.v ? '周日会提醒你导出备份' : '不再提醒');
                  }}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">备份</div>
          <p className="muted" style={{ marginTop: 6 }}>
            备份只在你自己手里。完整备份是一个 JSON 文件（录音会以文本形式内嵌，文件会偏大）；也可以导出记录 + 逐条录音。
          </p>
          <div className="stack" style={{ marginTop: 12 }}>
            <button className="btn btn-primary" disabled={!!busy} onClick={() => void exportFull()}>
              <IconDownload size={18} />
              导出完整备份（一个文件）
            </button>
            <button className="btn btn-ghost" disabled={!!busy} onClick={() => void exportLite()}>
              <IconDownload size={18} />
              导出记录 JSON + 逐条录音
            </button>
            <div className="divider" />
            <button className="btn btn-warm" disabled={!!busy} onClick={() => jsonRef.current?.click()}>
              <IconUpload size={18} />
              选择备份 JSON 恢复
            </button>
            <button className="btn btn-ghost" disabled={!!busy} onClick={() => audioRef.current?.click()}>
              <IconUpload size={18} />
              补录音文件（可选，多选）
            </button>
          </div>
          <input ref={jsonRef} type="file" className="file-input" onChange={(e) => void importJson(e.target.files?.[0])} />
          <input ref={audioRef} type="file" multiple className="file-input" onChange={(e) => void importAudio(e.target.files)} />
          {busy && <div className="banner" style={{ marginTop: 10 }}>{busy}</div>}
          <p className="tiny" style={{ marginTop: 10 }}>
            备份 .json 和录音文件在 iPhone/iPad 上可能显示为「未知文件」，正常，能选就行。
          </p>
          <p className="tiny" style={{ marginTop: 6 }}>
            iPad 上一次会弹多个"下载"提示，建议在电脑上导出。视频素材不在备份里，恢复后要重新导入视频文件。
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">安装到主屏幕</div>
          <p className="muted" style={{ marginTop: 6 }}>
            iPad / iPhone 用 Safari 打开本页 → 分享按钮 → 「添加到主屏幕」。之后像 App 一样全屏打开，断网也能用。
            必须通过 HTTPS 访问（localhost 除外），否则浏览器不给麦克风权限。
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">清理</div>
          <div className="stack" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost" onClick={() => void clearRecordings()}>
              <IconTrash size={18} />
              只清空录音
            </button>
            <button className="btn btn-ghost" style={{ color: '#8a6a15' }} onClick={() => void clearAll()}>
              <IconTrash size={18} />
              清空全部数据
            </button>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">关于</div>
          <p className="muted" style={{ marginTop: 6 }}>
            哈珀英语 · 给 Harper 的家庭版
          </p>
          <p className="muted" style={{ marginTop: 6 }}>
            图标为 Microsoft Fluent Emoji（3D），MIT 协议，已打包在本地，离线也能用。
          </p>
          <p className="muted" style={{ marginTop: 6 }}>
            家庭自用的小工具，不联网、不带账号、不收集数据。不内置任何动画素材，只处理家长自己导入的文件；
            界面里的英文例句都是自编的。素材版权归原方所有，仅限家庭内部练习使用。
          </p>
          <p className="tiny" style={{ marginTop: 10 }}>
            录音与视频都在本机浏览器数据库里 · 清理浏览器数据会一起消失 · 记得每周备份。
          </p>
          <p className="tiny" style={{ marginTop: 4 }}>
            版本 V8 · 纯前端 · 无服务器
          </p>
        </div>
      </Page>
    </div>
  );
}
