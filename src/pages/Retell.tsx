// 讲故事：列表页三张卡（热身关 / 挑战关 / 大魔王），点进某一关是独立二级页
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { StoryboardGrid } from '../components/Storyboard';
import { ImageViewer } from '../components/Zoom';
import { useAudioDeck } from '../components/Player';
import { toast } from '../components/Toast';
import { EmojiIcon, type EmojiName } from '../components/Emoji';
import { IconChevron, IconFolder, IconSpeaker, IconStop } from '../components/Icons';
import { dbDelete, dbPut, getBank, getGuides, getMaterials, getRecordings, getStoryboard, getTeacherAudio, pickRecordings } from '../lib/db';
import { ensureStoryboard, subscribeStoryboard } from '../lib/storyboard';
import { useObjectUrl, useRecorder, useWakeLock } from '../lib/hooks';
import { clearResume, saveResume } from '../lib/progress';
import { markPractice } from '../lib/session';
import { loadSettings } from '../lib/settings';
import { computeTalkStats } from '../lib/stats';
import { speakEn, stopSpeak } from '../lib/tts';
import { claimAudio } from '../lib/audio-bus';
import { GENERIC_NODES, scriptFor } from '../lib/retell-script';
import type { Take } from '../lib/recorder';
import { go, useRoute } from '../lib/router';
import { resolveCurrent } from '../lib/current';
import type { GuidePage, Material, Recording, RetellNode, SrtBank, Storyboard, TalkStats, TeacherAudio } from '../lib/types';
import { fmtMsClock, fmtSpeak, todayStr, uid } from '../lib/utils';

const MAX_MS = 5 * 60 * 1000;
const SUGGEST_MS = 3 * 60 * 1000;
const KEYWORD_MS = 3000;
/** 挑战关每题最多录多久；到了自动收尾，孩子不用一直盯着 */
const QUESTION_MAX_MS = 60 * 1000;
/** 挑战关逐题统计卡壳：每题内静音超过 3 秒算一次 */
const QUESTION_STALL_MS = 3000;
/** 静音超过 8 秒只提醒一次，不强制停 */
const SILENCE_HINT_MS = 8000;

type Level = 'practice' | 'assess' | 'final';

const LEVELS: { key: Level; title: string; desc: string; icon: EmojiName }[] = [
  { key: 'practice', title: '热身关', desc: '八道题一问一答，卡住可以要提示', icon: 'running' },
  { key: 'assess', title: '挑战关', desc: '八道题，没有提示，答完给反馈卡', icon: 'bolt' },
  { key: 'final', title: '大魔王', desc: '只看九宫格，自己完整讲一遍', icon: 'monster' },
];

/** 挑战关某一题录下来的那一条 */
interface QTake {
  id: string;
  url: string;
  durationMs: number;
  stalls: number;
  createdAt: number;
}

interface DoneInfo {
  kind: Level;
  stats: TalkStats;
  ms: number;
  blob: Blob;
  hints?: number;
}

export default function Retell() {
  const { query } = useRoute();
  const idParam = query.get('m') ?? '';
  const settings = loadSettings();
  const stallSec = settings.stallSec;
  const [material, setMaterial] = useState<Material | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [board, setBoard] = useState<Storyboard | null>(null);
  const [guides, setGuides] = useState<GuidePage[]>([]);
  const [recs, setRecs] = useState<Recording[]>([]);
  const [bank, setBank] = useState<SrtBank | null>(null);
  const [teacherAudio, setTeacherAudio] = useState<TeacherAudio | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [refTab, setRefTab] = useState<string>('board');
  const [zoom, setZoom] = useState<string | null>(null);
  const lvParam = query.get('lv') ?? '';
  const isList = !lvParam;
  const level: Level = lvParam === 'assess' || lvParam === 'final' ? lvParam : 'practice';
  const [step, setStep] = useState(0);
  const [hintLevel, setHintLevel] = useState(1);
  const [keywordOn, setKeywordOn] = useState(false);
  const [hintTaps, setHintTaps] = useState(0);
  const [aIdx, setAIdx] = useState(0);
  /** 挑战关逐题录音：题号 → 这一题的那一条 */
  const [qTakes, setQTakes] = useState<Record<number, QTake>>({});
  const [phase, setPhase] = useState<'idle' | 'recording' | 'done'>('idle');
  const [done, setDone] = useState<DoneInfo | null>(null);
  const startedAtRef = useRef(0);
  const savedRef = useRef(false);
  const keywordTimer = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioStopAt = useRef(0);
  const releaseTeacher = useRef<(() => void) | null>(null);
  const qTakesRef = useRef<Record<number, QTake>>({});
  qTakesRef.current = qTakes;
  const assessStartRef = useRef(0);
  const silenceHinted = useRef(false);
  const audioUrl = useObjectUrl(teacherAudio?.blob ?? null);
  const curUrl = useObjectUrl(done?.blob ?? null);
  const deck = useAudioDeck();
  const playing = deck.currentId === 'cur';
  useWakeLock(true);

  // 切关（列表 ↔ 二级页）时把这一关的状态从头开始
  useEffect(() => {
    stopSpeak();
    deck.stop();
    stopAudio();
    setPhase('idle');
    setDone(null);
    setStep(0);
    setHintTaps(0);
    setHintLevel(1);
    setKeywordOn(false);
    savedRef.current = false;
    assessStartRef.current = 0;
    // 挑战关直接落在第一道还没答的题上
    if (lvParam === 'assess') {
      const takes = qTakesRef.current;
      const first = assessNodes.findIndex((_, i) => !takes[i]);
      setAIdx(first < 0 ? 0 : first);
    } else {
      setAIdx(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lvParam]);

  const base = scriptFor(material);
  // 题库（srt）优先：热身用 Part one，挑战用 Part two，示范层用 Part three
  // 没有题库时：预置集用预置八问，其他集用通用问法（热身 2 题 + 挑战 8 题）
  const practiceNodes: RetellNode[] = bank?.warmup.length
    ? bank.warmup.map((q, i) => ({
        key: `warm-${i}`,
        question: q.q,
        starter: q.starter,
        keyword: q.keyword,
        model: bank.reference.join(' '),
      }))
    : base.preset
      ? base.nodes
      : GENERIC_NODES.slice(0, 2);
  const assessNodes: RetellNode[] = bank?.challenge.length
    ? bank.challenge.map((q, i) => ({
        key: `chal-${i}`,
        question: q.q,
        starter: q.starter,
        keyword: q.keyword,
        model: q.answer,
      }))
    : base.nodes;
  const preset = base.preset;
  const sourceText = bank ? ' · 题库' : preset ? '' : ' · 通用问法';
  const node = practiceNodes[Math.min(step, practiceNodes.length - 1)];
  const qNode = assessNodes[Math.min(aIdx, assessNodes.length - 1)];
  const lastStep = step >= practiceNodes.length - 1;
  const warmQ = bank?.warmup[Math.min(step, bank.warmup.length - 1)];
  const chalQ = bank?.challenge[Math.min(aIdx, bank.challenge.length - 1)];
  const maxLevel = settings.showModel ? 4 : 3;

  // 自动停时也要知道当前在哪一关、第几题，所以放一份最新值
  const liveRef = useRef({ level, aIdx });
  liveRef.current = { level, aIdx };

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await getMaterials();
      if (!alive) return;
      const m = list.find((x) => x.id === idParam) ?? resolveCurrent(list).material;
      setMaterial(m);
      setLoaded(true);
    })();
    return () => {
      alive = false;
    };
  }, [idParam]);

  // 九宫格 + 导图 + 本集的讲故事记录（用来标三级状态）
  useEffect(() => {
    if (!material) return;
    let alive = true;
    void getStoryboard(material.id).then((b) => {
      if (alive && b) setBoard(b);
    });
    const unsub = subscribeStoryboard(material.id, (b) => setBoard(b));
    void ensureStoryboard(material);
    void getGuides(material.id).then((g) => {
      if (alive) setGuides(g);
    });
    void getRecordings().then((list) => {
      if (!alive) return;
      setRecs(pickRecordings(list, { materialId: material.id, kind: 'retell' }));
      // 挑战关逐题录音：只认「这集 + 挑战关 + 题号」，刷新后接着做，绝不借用别的关卡的录音
      const map: Record<number, QTake> = {};
      const todayQs = pickRecordings(list, {
        materialId: material.id,
        kind: 'retell',
        level: 'assess',
        date: todayStr(),
      }).filter((r) => r.questionIndex != null);
      for (const r of todayQs.sort((a, b) => a.createdAt - b.createdAt)) {
        const idx = r.questionIndex as number;
        const old = map[idx];
        if (old) URL.revokeObjectURL(old.url);
        map[idx] = {
          id: r.id,
          url: URL.createObjectURL(r.blob),
          durationMs: r.durationMs,
          stalls: r.stats?.longPauses ?? 0,
          createdAt: r.createdAt,
        };
      }
      setQTakes(map);
      const first = assessNodes.findIndex((_, i) => !map[i]);
      if (first >= 0) setAIdx(first);
    });
    void getBank(material.id).then((b) => {
      if (alive) setBank(b);
    });
    void getTeacherAudio(material.id).then((a) => {
      if (alive) setTeacherAudio(a);
    });
    return () => {
      alive = false;
      unsub();
    };
  }, [material]);

  // 没有九宫格但有家长导图时，先显示导图
  useEffect(() => {
    const hasBoard = !!board && board.picks.length > 0;
    if (!hasBoard && guides.length > 0 && refTab === 'board') setRefTab(guides[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [guides, board]);

  // 热身关：每进一个节点，问题念一遍，提示回到第一层
  useEffect(() => {
    if (isList || phase !== 'idle' || level !== 'practice' || !loaded || !material) return;
    if (teacherAudio) return;
    speakEn(node.question);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, phase, loaded, material?.id, level]);

  // 挑战关不自动念题：题在录音，念题会被一起录进去；想听点「听老师问」

  useEffect(() => () => stopSpeak(), []);

  useEffect(() => {
    stopAudio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, aIdx, level, phase]);

  /** 按 srt 的起止时间播老师那一句，到点自动停 */
  const playTeacher = (q?: { startMs?: number; endMs?: number }) => {
    const el = audioRef.current;
    if (!el || !audioUrl || q?.startMs == null) return;
    audioStopAt.current = q.endMs ?? q.startMs + 3000;
    try {
      el.currentTime = q.startMs / 1000;
    } catch {
      // 元数据还没到，忽略这次定位
    }
    // 老师原声也抢唯一播放位：录音回放 / 合成音在响的话先停掉
    releaseTeacher.current?.();
    const release = claimAudio(() => {
      el.pause();
      setAudioPlaying(false);
    });
    releaseTeacher.current = release;
    void el
      .play()
      .then(() => setAudioPlaying(true))
      .catch(() => {
        release();
        if (releaseTeacher.current === release) releaseTeacher.current = null;
        setAudioPlaying(false);
      });
  };

  const stopAudio = () => {
    releaseTeacher.current?.();
    releaseTeacher.current = null;
    const el = audioRef.current;
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        // 元数据没到时忽略
      }
    }
    setAudioPlaying(false);
  };

  const clearKeyword = () => {
    window.clearTimeout(keywordTimer.current);
    setKeywordOn(false);
  };

  const gotoStep = (next: number) => {
    clearKeyword();
    setHintLevel(1);
    setStep(next);
  };

  const tapHint = () => {
    if (phase !== 'idle' || level !== 'practice' || hintLevel >= maxLevel) return;
    setHintTaps((n) => n + 1);
    const next = hintLevel + 1;
    setHintLevel(next);
    if (next === 3) {
      // 关键词只亮 3 秒，之后自己收起来
      setKeywordOn(true);
      window.clearTimeout(keywordTimer.current);
      keywordTimer.current = window.setTimeout(() => setKeywordOn(false), KEYWORD_MS);
    }
  };

  const nextStep = () => {
    if (lastStep) {
      void beginPractice();
      return;
    }
    gotoStep(step + 1);
  };

  /** 热身关 / 大魔王：一条整段录音 */
  const saveTake = async (kind: Level, t: Take | null) => {
    if (savedRef.current) return;
    if (!t) {
      setPhase('idle');
      toast('这次没录到声音，再试一次');
      return;
    }
    savedRef.current = true;
    const stats = computeTalkStats(t.samples, { stallMs: stallSec * 1000 });
    const hints = hintTaps;
    setDone({ kind, stats, ms: t.durationMs, blob: t.blob, hints: kind === 'practice' ? hints : undefined });
    setPhase('done');
    await persistRec(t, stats, kind === 'practice' ? { mode: 'practice', hints } : { mode: 'final' });
    void refreshRecs();
  };

  /**
   * 挑战关：这一题单独落一条录音。
   * 落库带 mode='assess' + questionIndex，回放只按这套 key 取，不会串到别的关卡。
   */
  const saveQuestionTake = async (idx: number, t: Take) => {
    if (!material) return;
    const stats = computeTalkStats(t.samples, { stallMs: QUESTION_STALL_MS });
    const item: Recording = {
      id: uid(),
      date: todayStr(),
      materialId: material.id,
      kind: 'retell',
      label: `挑战关 · 第 ${idx + 1} 题 · ${material.episode || material.title}`,
      blob: t.blob,
      mimeType: t.mimeType,
      ext: t.ext,
      durationMs: t.durationMs,
      refDurationMs: null,
      stats,
      sessionId: `${todayStr()}-${material.id}`,
      createdAt: Date.now(),
      mode: 'assess',
      questionIndex: idx,
      question: assessNodes[idx]?.question,
    };
    const old = qTakesRef.current[idx];
    try {
      // 同一题只留最新一条：旧的先删掉，再写新的
      if (old) await dbDelete('recordings', old.id);
      await dbPut('recordings', item);
    } catch {
      toast('录音保存失败，检查一下存储空间');
      return;
    }
    if (old) URL.revokeObjectURL(old.url);
    setQTakes((prev) => ({
      ...prev,
      [idx]: {
        id: item.id,
        url: URL.createObjectURL(item.blob),
        durationMs: item.durationMs,
        stalls: stats.longPauses,
        createdAt: item.createdAt,
      },
    }));
    rec.reset();
    void refreshRecs();
  };

  const refreshRecs = async () => {
    if (!material) return;
    const list = await getRecordings();
    setRecs(pickRecordings(list, { materialId: material.id, kind: 'retell' }));
  };

  const persistRec = async (t: Take, stats: TalkStats, extra: Partial<Recording>) => {
    if (!material) return;
    try {
      const rec: Recording = {
        id: uid(),
        date: todayStr(),
        materialId: material.id,
        kind: 'retell',
        label: `讲故事 · ${material.episode || material.title}`,
        blob: t.blob,
        mimeType: t.mimeType,
        ext: t.ext,
        durationMs: t.durationMs,
        refDurationMs: null,
        stats,
        sessionId: `${todayStr()}-${material.id}`,
        createdAt: Date.now(),
        ...extra,
      };
      await dbPut('recordings', rec);
      // 卡壳次数只给家长报告用，孩子这边不判定
      await markPractice({
        materialId: material.id,
        episode: material.episode,
        feature: 'retell',
        stalls: stats.longPauses,
        startedAt: startedAtRef.current,
      });
      clearResume();
    } catch {
      toast('录音保存失败，检查一下存储空间');
    }
  };

  const rec = useRecorder({
    // 挑战关是逐题录，每题最多一分钟；整段录音还是五分钟
    maxMs: level === 'assess' ? QUESTION_MAX_MS : MAX_MS,
    stallMs: level === 'assess' ? QUESTION_STALL_MS : stallSec * 1000,
    onAutoStop: (t) => {
      const lv = liveRef.current.level;
      if (lv === 'assess') {
        // 到点 / 熄屏被自动收尾：已经录到的照常存成这一题
        if (!t) {
          setPhase('idle');
          toast('这次没录到声音，再试一次');
          return;
        }
        void saveQuestionTake(liveRef.current.aIdx, t).then(() => setPhase('idle'));
        return;
      }
      void saveTake(lv === 'final' ? 'final' : 'practice', t);
    },
  });

  /** 开录前先把所有在响的声音收掉：回放、老师原声、合成音 */
  const quietBeforeRecord = () => {
    deck.stop();
    stopAudio();
    stopSpeak();
  };

  const beginPractice = async () => {
    if (!material) return;
    quietBeforeRecord();
    clearKeyword();
    savedRef.current = false;
    setDone(null);
    startedAtRef.current = Date.now();
    const ok = await rec.start();
    if (!ok) return;
    saveResume(material.id, 'retell');
    setPhase('recording');
  };

  /** 挑战关开始答这一题：不自动开录，点了才开始 */
  const beginQuestion = async () => {
    if (!material || phase === 'recording') return;
    quietBeforeRecord();
    silenceHinted.current = false;
    rec.reset();
    const ok = await rec.start();
    if (!ok) return;
    if (!assessStartRef.current) assessStartRef.current = Date.now();
    saveResume(material.id, 'retell');
    setPhase('recording');
  };

  /** 点「答完了」：停麦，这一题单独存一条 */
  const stopQuestion = async () => {
    const t = await rec.stop();
    if (!t) {
      setPhase('idle');
      toast('这次没录到声音，再试一次');
      return;
    }
    await saveQuestionTake(aIdx, t);
    setPhase('idle');
  };

  /** 重录：本题上一遍直接丢掉，删之前确认一次 */
  const reRecord = async () => {
    const old = qTakes[aIdx];
    if (old && !window.confirm('重录会覆盖这道题刚才那一条，旧的就删掉了，确定吗？')) return;
    deck.stop();
    if (old) {
      try {
        await dbDelete('recordings', old.id);
      } catch {
        // 删失败也继续，新的写进去后旧的自然被替换
      }
      URL.revokeObjectURL(old.url);
      setQTakes((prev) => {
        const next = { ...prev };
        delete next[aIdx];
        return next;
      });
      void refreshRecs();
    }
    await beginQuestion();
  };

  /** 跳到任意一题：八题顺序随意 */
  const jumpTo = (i: number) => {
    if (phase === 'recording') return;
    deck.stop();
    stopAudio();
    stopSpeak();
    setAIdx(i);
  };

  /** 下一道还没答的题；全答完了就停在原地 */
  const nextQuestion = () => {
    for (let i = aIdx + 1; i < assessNodes.length; i += 1) {
      if (!qTakes[i]) {
        jumpTo(i);
        return;
      }
    }
    for (let i = 0; i < aIdx; i += 1) {
      if (!qTakes[i]) {
        jumpTo(i);
        return;
      }
    }
  };

  /** 八题都答完，进结果页；卡壳总数在这里一次性写进当天打卡 */
  const showAssessResult = async () => {
    if (!material) return;
    const takes = qTakesRef.current;
    const stalls = Object.values(takes).reduce((n, x) => n + x.stalls, 0);
    deck.stop();
    stopAudio();
    stopSpeak();
    setPhase('done');
    await markPractice({
      materialId: material.id,
      episode: material.episode,
      feature: 'retell',
      stalls,
      startedAt: assessStartRef.current || Date.now(),
    });
    clearResume();
  };

  /** 再挑战一次：今天这八题一起清掉，从第一题重来 */
  const restartAssess = async () => {
    if (!window.confirm('重新挑战会删掉今天这八题的录音，确定吗？')) return;
    deck.stop();
    const takes = qTakesRef.current;
    for (const t of Object.values(takes)) {
      URL.revokeObjectURL(t.url);
      try {
        await dbDelete('recordings', t.id);
      } catch {
        // 删不掉就留着，不影响新一轮
      }
    }
    setQTakes({});
    setAIdx(0);
    assessStartRef.current = 0;
    setPhase('idle');
    void refreshRecs();
  };

  const finishRecording = async () => {
    const t = await rec.stop();
    await saveTake(level, t);
  };

  const restart = async () => {
    deck.stop();
    await rec.cancel();
    setDone(null);
    savedRef.current = false;
    setPhase('idle');
    if (level === 'practice') {
      setHintTaps(0);
      gotoStep(0);
    }
  };

  // 挑战关录音中：静音超过 8 秒只提醒一次，不强制停（2 秒、3 秒都不管）
  useEffect(() => {
    if (phase !== 'recording' || level !== 'assess') {
      silenceHinted.current = false;
      return;
    }
    if (rec.silenceMs >= SILENCE_HINT_MS && !silenceHinted.current) {
      silenceHinted.current = true;
      toast('停了 8 秒了，想好了接着说，不会打断你');
    }
  }, [rec.silenceMs, phase, level]);


  if (!loaded) {
    return (
      <div>
        <TopBar title="讲故事" />
        <Page>
          <div className="card muted">正在读取…</div>
        </Page>
      </div>
    );
  }

  if (!material) {
    return (
      <div>
        <TopBar title="讲故事" />
        <Page>
          <div className="card">
            <div className="h2">还没有素材</div>
            <p className="lead" style={{ marginTop: 8 }}>
              先导入一集英文动画，九宫格会自己做好，直接就能讲。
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

  const pending = board?.status === 'pending';
  const hasBoard = !!board && board.picks.length > 0;
  const activeGuide = guides.find((g) => g.id === refTab) ?? null;
  const remainMs = Math.max(0, SUGGEST_MS - rec.elapsedMs);
  const answeredCount = Object.keys(qTakes).length;
  const allAnswered = assessNodes.length > 0 && answeredCount >= assessNodes.length;
  const curTake = qTakes[aIdx] ?? null;
  const qPlaying = deck.currentId === `q${aIdx}`;
  const totalQTakes =
    Object.values(qTakes).reduce((n, t) => n + t.durationMs, 0);
  const totalQStalls = Object.values(qTakes).reduce((n, t) => n + t.stalls, 0);

  // 所有回放都按关卡分组，热身关与大魔王各取各的
  const levelRecs = (lv: Level) => recs.filter((r) => r.kind === 'retell' && r.mode === lv);
  const statusOf = (lv: Level): { text: string; cls: string } => {
    if (material.passedAt) return { text: '已通过', cls: 'pill-green' };
    if (levelRecs(lv).length > 0) return { text: '已做', cls: 'pill-green' };
    return { text: '未做', cls: 'pill' };
  };

  if (isList) {
    return (
      <div>
        <TopBar title="讲故事" />
        <Page>
          <div className="muted" style={{ padding: '2px 2px 0' }}>
            {material.episode} · {material.title}
          </div>
          <div className="stack" style={{ marginTop: 12, gap: 10 }}>
            {LEVELS.map((lv) => {
              const st = statusOf(lv.key);
              return (
                <button
                  key={lv.key}
                  className="level-card"
                  onClick={() => go('retell', { m: material.id, lv: lv.key })}
                >
                  <div className="row-between">
                    <span className="row" style={{ gap: 10, alignItems: 'center' }}>
                      <EmojiIcon name={lv.key === 'final' && material.passedAt ? 'crown' : lv.icon} size={30} />
                      <span className="level-title">{lv.title}</span>
                    </span>
                    <span className={`pill ${st.cls === 'pill' ? '' : st.cls}`}>{st.text}</span>
                  </div>
                  <span className="level-desc">{lv.desc}</span>
                </button>
              );
            })}
          </div>
          <p className="tiny" style={{ marginTop: 12, textAlign: 'center' }}>
            想练哪关点哪关，先热身也行，直接挑战也行。
          </p>
        </Page>
      </div>
    );
  }

  return (
    <div>
      <TopBar title={LEVELS.find((x) => x.key === level)?.title ?? '讲故事'} />
      <Page>
        <div className="row-between" style={{ padding: '2px 2px 0' }}>
          <div className="muted">
            {material.episode} · {material.title}
          </div>
          {phase === 'recording' && (
            <div className="rec-status">
              <span className="dot" />
              正在录
            </div>
          )}
        </div>

        {/* 热身关：参考图 + 逐步提问 */}
        {level === 'practice' && (
          <>
            <div className="card" style={{ marginTop: 14 }}>
              <div className="row-between">
                <div className="h3">本集参考图</div>
                <div className="tiny">{guides.length > 0 ? `九宫格 + 导图 ${guides.length} 张` : '自动生成的九宫格'}</div>
              </div>

              {guides.length > 0 && (
                <div className="ref-tabs" style={{ marginTop: 10 }}>
                  <button className={`chip${refTab === 'board' ? ' on' : ''}`} style={{ minHeight: 40 }} onClick={() => setRefTab('board')}>
                    九宫格
                  </button>
                  {guides.map((g, i) => (
                    <button
                      key={g.id}
                      className={`chip${refTab === g.id ? ' on' : ''}`}
                      style={{ minHeight: 40 }}
                      onClick={() => setRefTab(g.id)}
                    >
                      导图 {i + 1}
                    </button>
                  ))}
                </div>
              )}

              <div style={{ marginTop: 12 }}>
                {activeGuide ? (
                  <GuideFigure guide={activeGuide} onZoom={(u) => setZoom(u)} />
                ) : hasBoard ? (
                  <StoryboardGrid board={board} className="big" showNo={false} />
                ) : (
                  <div className="dropzone" style={{ padding: '26px 14px' }}>
                    <div className="h3">九宫格还在准备</div>
                    <div className="muted" style={{ marginTop: 6 }}>
                      {pending
                        ? '后台正在找画面，也可以直接开始讲，讲完它就好了。'
                        : board?.status === 'error'
                          ? board.error || '还没生成九宫格，直接讲也可以。'
                          : '导入后会自动生成，也可以在素材库添加家长导图页。'}
                    </div>
                    {pending && (
                      <div className="meter" style={{ marginTop: 10 }}>
                        <i style={{ width: `${Math.round((board?.progress ?? 0) * 100)}%` }} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {phase === 'idle' && (
              <div className="card q-card" style={{ marginTop: 14 }}>
                <div className="row-between">
                  <div className="tiny">
                    第 {step + 1} / {practiceNodes.length} 步{sourceText}
                  </div>
                  <div className="step-dots">
                    {practiceNodes.map((_, i) => (
                      <i key={i} className={i === step ? 'now' : i < step ? 'done' : ''} />
                    ))}
                  </div>
                </div>

                <div className="q-en">{node.question}</div>

                <div className="row wrap" style={{ marginTop: 10, gap: 8 }}>
                  {audioUrl && warmQ?.startMs != null ? (
                    <button className="btn btn-sm btn-white" aria-label="听老师问" onClick={() => playTeacher(warmQ)}>
                      <IconSpeaker size={16} />
                      {audioPlaying ? '再听一遍' : '听老师问'}
                    </button>
                  ) : (
                    <button className="btn btn-sm btn-white" onClick={() => speakEn(node.question)}>
                      <IconSpeaker size={16} />
                      再听一遍
                    </button>
                  )}
                  {hintLevel >= 2 && (
                    <button className="btn btn-sm btn-white" onClick={() => speakEn(node.starter.replace(/…$/, ''))}>
                      <IconSpeaker size={16} />
                      听半句
                    </button>
                  )}
                </div>

                {hintLevel >= 2 && (
                  <div className="hint-row">
                    <span className="hint-label">句首</span>
                    <span className="hint-text">{node.starter}</span>
                  </div>
                )}

                {keywordOn && (
                  <div className="hint-row">
                    <span className="hint-label">关键词</span>
                    <span className="hint-keyword">{node.keyword}</span>
                    <span className="tiny">{KEYWORD_MS / 1000} 秒后自动收起</span>
                  </div>
                )}

                {hintLevel >= 4 && settings.showModel && (
                  <div className="hint-row" style={{ maxHeight: 240, overflow: 'auto', alignItems: 'flex-start' }}>
                    <span className="hint-label">示范</span>
                    <span className="hint-text">{node.model}</span>
                  </div>
                )}
                {hintLevel >= 3 && !settings.showModel && (
                  <div className="tiny" style={{ marginTop: 10 }}>
                    示范句层在设置里关着，家长可以打开。
                  </div>
                )}

                <button
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 14, minHeight: 66, fontSize: 20 }}
                  onClick={nextStep}
                >
                  {lastStep ? '问完了，开始讲' : '下一句'}
                  <IconChevron size={18} />
                </button>

                <button
                  className="btn btn-white btn-block"
                  style={{ marginTop: 10, minHeight: 50 }}
                  disabled={hintLevel >= maxLevel}
                  aria-label="提示"
                  onClick={tapHint}
                >
                  {hintLevel >= maxLevel ? '提示用完了' : '提示'}
                </button>
                <button
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 10, minHeight: 66, fontSize: 20 }}
                  onClick={() => void beginPractice()}
                >
                  直接开始讲
                </button>

                <div className="tiny" style={{ textAlign: 'center', marginTop: 10 }}>
                  问一句讲一句，走完这几步自动开始录音 · 这一遍点了 {hintTaps} 次提示
                </div>
              </div>
            )}

            {phase === 'recording' && (
              <>
                <div className="rec-bar" style={{ marginTop: 14 }}>
                  <div style={{ minWidth: 96 }}>
                    <div className="tiny">{remainMs > 0 ? '还剩' : '已讲'}</div>
                    <div className="time">{fmtMsClock(remainMs > 0 ? remainMs : rec.elapsedMs)}</div>
                  </div>
                  <div style={{ flex: 1 }} />
                  <div className="pill">卡壳 {rec.liveStats.longPauses} 次</div>
                  <button
                    className="btn btn-primary"
                    style={{ minHeight: 58, padding: '0 22px', fontSize: 18 }}
                    onClick={() => void finishRecording()}
                  >
                    <IconStop size={16} />
                    讲完了
                  </button>
                </div>
                <button
                  className="btn btn-quiet btn-block"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    if (!window.confirm('这一段不要了？重新讲会丢掉刚才录的。')) return;
                    void rec.cancel();
                    setPhase('idle');
                    savedRef.current = false;
                  }}
                >
                  这一段不要了
                </button>
              </>
            )}
          </>
        )}

        {/* 挑战关：逐题录音，八题顺序随意 */}
        {level === 'assess' && phase !== 'done' && (
          <div className="card q-card" style={{ marginTop: 14 }}>
            <div className="row-between">
              <div className="tiny">
                第 {aIdx + 1} / {assessNodes.length} 题 · 已答 {answeredCount} 题
              </div>
              <div className="tiny">
                {allAnswered ? '八题都答完了' : `还差 ${assessNodes.length - answeredCount} 题`}
              </div>
            </div>

            <div className="chips" style={{ marginTop: 10 }}>
              {assessNodes.map((_, i) => (
                <button
                  key={i}
                  className={`chip${i === aIdx ? ' on' : ''}`}
                  style={{ minHeight: 38, padding: '0 12px', minWidth: 44 }}
                  disabled={phase === 'recording'}
                  onClick={() => jumpTo(i)}
                >
                  {i + 1}
                  {qTakes[i] ? ' · 已答' : ''}
                </button>
              ))}
            </div>

            {board && board.picks.length === 9 && (
              <div style={{ marginTop: 12 }}>
                <StoryboardGrid
                  board={board}
                  className="mini"
                  showNo={false}
                  highlight={Math.min(8, Math.max(0, material.bindings?.[aIdx] ?? aIdx))}
                />
              </div>
            )}
            <div className="q-en">{qNode.question}</div>
            {audioUrl && chalQ?.startMs != null && (
              <button
                className="btn btn-sm btn-white"
                style={{ marginTop: 10 }}
                aria-label="听老师问"
                disabled={phase === 'recording'}
                onClick={() => playTeacher(chalQ)}
              >
                <IconSpeaker size={16} />
                {audioPlaying ? '再听一遍' : '听老师问'}
              </button>
            )}
            {qNode.starter && (
              <div className="hint-row">
                <span className="hint-label">句首</span>
                <span className="hint-text">{qNode.starter}</span>
              </div>
            )}
            {qNode.keyword && (
              <div className="hint-row" style={{ padding: '8px 14px' }}>
                <span className="hint-label">关键词</span>
                <span className="hint-keyword">{qNode.keyword}</span>
              </div>
            )}

            {/* 录音中：只看时间和卡壳数，点「答完了」结束这一题 */}
            {phase === 'recording' && (
              <>
                <div className="rec-bar" style={{ marginTop: 14 }}>
                  <div style={{ minWidth: 96 }}>
                    <div className="tiny">这一题</div>
                    <div className="time">{fmtMsClock(rec.elapsedMs)}</div>
                  </div>
                  <div style={{ flex: 1 }} />
                  <div className="pill">卡壳 {rec.liveStats.longPauses} 次</div>
                </div>
                <button
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 12, minHeight: 66, fontSize: 20 }}
                  onClick={() => void stopQuestion()}
                >
                  <IconStop size={16} />
                  答完了
                </button>
                <div className="tiny" style={{ textAlign: 'center', marginTop: 8 }}>
                  停 8 秒只会提醒一次，不会打断你
                </div>
              </>
            )}

            {/* 没在录：没答就「开始答」，答过就本题回放 + 重录 */}
            {phase === 'idle' && !curTake && (
              <button
                className="btn btn-primary btn-block"
                style={{ marginTop: 16, minHeight: 66, fontSize: 20 }}
                onClick={() => void beginQuestion()}
              >
                开始答
              </button>
            )}

            {phase === 'idle' && curTake && (
              <>
                <div className="card" style={{ marginTop: 14, padding: 12, background: '#faf6ee', boxShadow: 'none' }}>
                  <div className="row-between">
                    <div className="tiny">
                      本题录音 · {fmtMsClock(curTake.durationMs)} · 卡壳 {curTake.stalls} 次
                    </div>
                    <button
                      className="btn btn-sm btn-white"
                      onClick={() => {
                        if (qPlaying) deck.stop();
                        else deck.play(`q${aIdx}`, curTake.url);
                      }}
                    >
                      {qPlaying ? '暂停' : '回放'}
                    </button>
                  </div>
                </div>
                <button className="btn btn-white btn-block" style={{ marginTop: 10 }} onClick={() => void reRecord()}>
                  重录这道题
                </button>
                {!allAnswered && (
                  <button
                    className="btn btn-primary btn-block"
                    style={{ marginTop: 10, minHeight: 60, fontSize: 19 }}
                    onClick={nextQuestion}
                  >
                    下一题
                  </button>
                )}
              </>
            )}

            {allAnswered && phase === 'idle' && (
              <>
                <div className="banner" style={{ marginTop: 12 }}>
                  八题都答完了 · 一共讲了 {fmtSpeak(totalQTakes / 1000)} · 卡壳 {totalQStalls} 次
                </div>
                <button
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 12, minHeight: 66, fontSize: 20 }}
                  onClick={() => void showAssessResult()}
                >
                  看结果
                </button>
              </>
            )}
          </div>
        )}

        {level === 'assess' && phase === 'recording' && (
          <p className="tiny" style={{ marginTop: 10, textAlign: 'center' }}>
            这道题录完点「答完了」，回头还能重录
          </p>
        )}

        {/* 大魔王：只有九宫格，一个问题都不出 */}
        {level === 'final' && (
          <>
            <div className="card" style={{ marginTop: 14 }}>
              <div className="row-between">
                <div className="h3">九宫格</div>
                <div className="tiny">{hasBoard ? '看图自己讲' : '九宫格还在准备'}</div>
              </div>
              <div style={{ marginTop: 12 }}>
                {hasBoard ? (
                  <StoryboardGrid board={board} className="big" showNo={false} />
                ) : (
                  <div className="dropzone" style={{ padding: '26px 14px' }}>
                    <div className="h3">九宫格还在准备</div>
                    <div className="muted" style={{ marginTop: 6 }}>
                      {pending ? '后台正在找画面，也可以直接开始讲。' : '直接讲也可以。'}
                    </div>
                    {pending && (
                      <div className="meter" style={{ marginTop: 10 }}>
                        <i style={{ width: `${Math.round((board?.progress ?? 0) * 100)}%` }} />
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {phase === 'idle' && (
              <>
                <button className="btn btn-primary btn-block" style={{ marginTop: 14, minHeight: 74, fontSize: 22 }} onClick={() => void beginPractice()}>
                  开始讲
                </button>
                <div className="tiny" style={{ textAlign: 'center', marginTop: 8 }}>
                  3 分钟够了，最多 5 分钟
                </div>
              </>
            )}

            {phase === 'recording' && (
              <>
                <div className="rec-bar" style={{ marginTop: 14 }}>
                  <div style={{ minWidth: 96 }}>
                    <div className="tiny">{remainMs > 0 ? '还剩' : '已讲'}</div>
                    <div className="time">{fmtMsClock(remainMs > 0 ? remainMs : rec.elapsedMs)}</div>
                  </div>
                  <div style={{ flex: 1 }} />
                  <div className="pill">卡壳 {rec.liveStats.longPauses} 次</div>
                  <button
                    className="btn btn-primary"
                    style={{ minHeight: 58, padding: '0 22px', fontSize: 18 }}
                    onClick={() => void finishRecording()}
                  >
                    <IconStop size={16} />
                    讲完了
                  </button>
                </div>
                <button
                  className="btn btn-quiet btn-block"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    if (!window.confirm('这一段不要了？重新讲会丢掉刚才录的。')) return;
                    void rec.cancel();
                    setPhase('idle');
                    savedRef.current = false;
                  }}
                >
                  这一段不要了
                </button>
              </>
            )}
          </>
        )}

        {rec.error && (
          <div className="banner banner-yellow" style={{ marginTop: 10 }}>
            {rec.error}
          </div>
        )}

        {/* 热身关结束：只说录好了 */}
        {phase === 'done' && done && done.kind === 'practice' && (
          <div className="card" style={{ marginTop: 18, padding: 24 }}>
            <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.01em' }}>录好了</div>
            <div className="muted" style={{ marginTop: 6 }}>
              这次讲了 {fmtSpeak(done.ms / 1000)} · 点了 {done.hints ?? 0} 次提示 · 明天再来
            </div>
            {bank && bank.reference.length > 0 && (
              <div className="card" style={{ marginTop: 14, padding: 12, background: '#faf6ee', boxShadow: 'none' }}>
                <div className="tiny">参考答案</div>
                <div style={{ marginTop: 6, maxHeight: 180, overflow: 'auto' }}>
                  {bank.reference.map((line, i) => (
                    <div key={i} className="muted" style={{ fontSize: 14, lineHeight: 1.5 }}>
                      {line}
                    </div>
                  ))}
                </div>
              </div>
            )}
            <button
              className="btn btn-primary btn-block"
              style={{ marginTop: 16, minHeight: 64, fontSize: 19 }}
              disabled={!curUrl}
              onClick={() => {
                if (playing) deck.stop();
                else if (curUrl) deck.play('cur', curUrl);
              }}
            >
              {playing ? '暂停播放' : '▶ 回放听听'}
            </button>
            <button className="btn btn-ghost btn-block" style={{ marginTop: 10 }} onClick={() => void restart()}>
              再讲一次
            </button>
          </div>
        )}

        {/* 挑战关结束：按题列出时长、卡壳、回放 */}
        {level === 'assess' && phase === 'done' && (
          <div className="card" style={{ marginTop: 18, padding: 24 }}>
            <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.01em' }}>挑战关完成</div>
            <div className="muted" style={{ marginTop: 6 }}>
              八题都答完了 · 一共讲了 {fmtSpeak(totalQTakes / 1000)} · 卡壳 {totalQStalls} 次（每题静音超过 3 秒记一次）
            </div>

            <div className="list" style={{ marginTop: 12 }}>
              {assessNodes.map((n, i) => {
                const t = qTakes[i];
                const rowPlaying = deck.currentId === `r${i}`;
                return (
                  <div className="item" key={i}>
                    <div className="grow">
                      <div className="item-title">
                        第 {i + 1} 题 · {t ? fmtMsClock(t.durationMs) : '没录'}
                      </div>
                      <div className="item-sub" style={{ maxHeight: 40, overflow: 'hidden' }}>
                        {n.question}
                      </div>
                      <div className="item-sub">卡壳 {t?.stalls ?? 0} 次</div>
                    </div>
                    <button
                      className="btn btn-sm btn-white"
                      disabled={!t}
                      onClick={() => {
                        if (!t) return;
                        if (rowPlaying) deck.stop();
                        else deck.play(`r${i}`, t.url);
                      }}
                    >
                      {rowPlaying ? '暂停' : '回放'}
                    </button>
                  </div>
                );
              })}
            </div>

            <button className="btn btn-ghost btn-block" style={{ marginTop: 12 }} onClick={() => void restartAssess()}>
              再挑战一次
            </button>
          </div>
        )}

        {/* 大魔王结束：只说录好了 + 卡壳次数 */}
        {phase === 'done' && done && done.kind === 'final' && (
          <div className="card" style={{ marginTop: 18, padding: 24 }}>
            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
              <EmojiIcon name="monster" size={38} />
              <div style={{ fontSize: 30, fontWeight: 800, letterSpacing: '-0.01em' }}>大魔王录好了</div>
            </div>
            <div className="muted" style={{ marginTop: 6 }}>
              讲了 {fmtSpeak(done.ms / 1000)} · 卡壳 {done.stats.longPauses} 次（静音超过 {stallSec} 秒记一次）
            </div>
            <button
              className="btn btn-primary btn-block"
              style={{ marginTop: 16, minHeight: 64, fontSize: 19 }}
              disabled={!curUrl}
              onClick={() => {
                if (playing) deck.stop();
                else if (curUrl) deck.play('cur', curUrl);
              }}
            >
              {playing ? '暂停播放' : '▶ 回放听听'}
            </button>
            <button className="btn btn-ghost btn-block" style={{ marginTop: 10 }} onClick={() => void restart()}>
              再讲一次
            </button>
          </div>
        )}

        <div style={{ marginTop: 14, textAlign: 'center' }}>
        </div>

        <p className="tiny" style={{ marginTop: 10, textAlign: 'center' }}>
          录音只存在这台设备 · 当场不打分 · 下周家长报告里能看到卡壳趋势
        </p>
      </Page>

      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onTimeUpdate={() => {
            const el = audioRef.current;
            if (!el) return;
            if (audioStopAt.current > 0 && el.currentTime * 1000 >= audioStopAt.current) {
              el.pause();
              setAudioPlaying(false);
              releaseTeacher.current?.();
              releaseTeacher.current = null;
            }
          }}
          onEnded={() => {
            setAudioPlaying(false);
            releaseTeacher.current?.();
            releaseTeacher.current = null;
          }}
        />
      )}
      {zoom && <ImageViewer src={zoom} onClose={() => setZoom(null)} />}
    </div>
  );
}

/* 家长导图：整页显示，点一下放大 */
function GuideFigure({ guide, onZoom }: { guide: GuidePage; onZoom: (url: string) => void }) {
  const url = useObjectUrl(guide.blob);
  if (!url) return null;
  return (
    <button className="ref-photo" onClick={() => onZoom(url)} aria-label="放大看这张导图">
      <img src={url} alt="家长导图" />
      <span className="ref-zoom">点一下放大</span>
    </button>
  );
}
