// 家长报告：本周跟我读几次、讲故事几次、卡壳趋势、三版录音、五要素与升降级建议
import { useEffect, useMemo, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { useAudioDeck } from '../components/Player';
import { toast } from '../components/Toast';
import { EmojiIcon } from '../components/Emoji';
import { IconCalendar, IconCheck, IconCopy, IconDownload, IconPlay, IconSparkle } from '../components/Icons';
import { dbPut, getMaterials, getRecordings, getSessions } from '../lib/db';
import { loadSettings, saveSettings, type WeekPlan } from '../lib/settings';
import { evaluate, saveJudge } from '../lib/session';
import { go } from '../lib/router';
import { batchInfo, dirtyCount, focusSize, loadBook, weekLogs } from '../lib/wordbook';
import { renderReportImage, type ReportImageData } from '../lib/reportImage';
import type { ElementKey, Material, Recording, Session } from '../lib/types';
import {
  buildPraises,
  calcStreak,
  fmtDateCN,
  fmtMsClock,
  fmtSpeak,
  todayStr,
  uniqueDates,
  weekDates,
  weekdayCN,
} from '../lib/utils';

const DAY_LABEL = ['日', '一', '二', '三', '四', '五', '六'];

const ELEMENTS: { key: ElementKey; label: string }[] = [
  { key: 'who', label: '谁（who）' },
  { key: 'what', label: '做了什么（what）' },
  { key: 'where', label: '在哪（where）' },
  { key: 'problem', label: '麻烦（problem）' },
  { key: 'ending', label: '收尾（ending）' },
];

const STATUS_LABEL: Record<string, { text: string; cls: string }> = {
  pass: { text: '达标', cls: 'pill-green' },
  ask: { text: '补问一句', cls: 'pill-yellow' },
  downgrade: { text: '换个方式讲', cls: 'pill-yellow' },
};

export default function Report() {
  const week = weekDates();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [episodeId, setEpisodeId] = useState<string>('');
  const [praiseIdx, setPraiseIdx] = useState(0);
  const [plan, setPlan] = useState<WeekPlan | null>(loadSettings().weekPlan);
  const [judgeId, setJudgeId] = useState<string>('');
  const settings = loadSettings();
  const deck = useAudioDeck();
  const urlsRef = useRef<Record<string, string>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const [s, r, m] = await Promise.all([getSessions(), getRecordings(), getMaterials()]);
      setSessions(s);
      setRecordings(r);
      setMaterials(m);
      const map: Record<string, string> = {};
      for (const rec of r) map[rec.id] = URL.createObjectURL(rec.blob);
      urlsRef.current = map;
      setUrls(map);
      const firstWith = m.find((mat) => r.some((rec) => rec.materialId === mat.id));
      setEpisodeId(firstWith?.id ?? m[0]?.id ?? '');
    })();
    return () => {
      Object.values(urlsRef.current).forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current = {};
    };
  }, []);

  const weekSessions = sessions.filter((s) => week.includes(s.date));
  const weekRecs = recordings.filter((r) => week.includes(r.date));
  const shadowCount = weekRecs.filter((r) => r.kind === 'shadow').length;
  const retellCount = weekRecs.filter((r) => r.kind === 'retell').length;
  const passDays = new Set(weekSessions.filter((s) => s.status === 'pass').map((s) => s.date));
  const practiceDays = new Set(weekSessions.map((s) => s.date));
  const streak = calcStreak(uniqueDates(sessions));
  const totalMs = weekRecs.reduce((a, r) => a + r.durationMs, 0);

  // 单词与动词：和口语分开统计，只并进这份周报
  const book = loadBook();
  const wLogs = weekLogs(book, week);
  const wTotal = wLogs.reduce((a, l) => a + l.total, 0);
  const wRight = wLogs.reduce((a, l) => a + l.right, 0);
  const wQuiz = wLogs.filter((l) => l.kind === 'quiz').length;
  const wInfo = batchInfo(book);
  const wFocus = focusSize(book);
  const wDirty = dirtyCount(book);

  const byDate = (date: string) => weekSessions.filter((s) => s.date === date);

  // 卡壳趋势：每天取这一天的讲故事记录
  const stallByDay = useMemo(() => {
    const map: Record<string, number | null> = {};
    for (const d of week) {
      const list = byDate(d).filter((s) => s.retell && s.stalls !== null);
      const last = list.sort((a, b) => b.finishedAt - a.finishedAt)[0];
      map[d] = last ? (last.stalls ?? 0) : null;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weekSessions]);
  const stallMax = Math.max(3, ...Object.values(stallByDay).map((v) => v ?? 0));
  const retellJudged = weekSessions.filter((s) => s.retell);
  const avgStalls =
    retellJudged.length > 0
      ? retellJudged.reduce((a, s) => a + (s.stalls ?? 0), 0) / retellJudged.length
      : 0;

  const episode = materials.find((m) => m.id === episodeId) ?? null;
  const epRecs = episode ? recordings.filter((r) => r.materialId === episode.id) : [];
  const shadows = epRecs.filter((r) => r.kind === 'shadow');
  // 只取整段讲故事的录音：挑战关逐题那八条不参与三版对比，免得拿一道题当一版
  const retells = epRecs.filter((r) => r.kind === 'retell' && r.questionIndex == null);
  const lastOf = (arr: Recording[]) => (arr.length ? arr[arr.length - 1] : null);
  const epRetells = episode ? recordings.filter((r) => r.materialId === episode.id && r.kind === 'retell') : [];
  const lvDone = {
    practice: epRetells.some((r) => r.mode === 'practice'),
    assess: epRetells.some((r) => r.mode === 'assess'),
    final: epRetells.some((r) => r.mode === 'final'),
  };
  const levelText = episode?.passedAt
    ? '已通过，下一集放出来了'
    : lvDone.final
      ? '做完大魔王，等你确认'
      : lvDone.assess
        ? '做完挑战关'
        : lvDone.practice
          ? '做完热身关'
          : '还没开始';
  const versions = [
    { key: 'A', title: '跟我读 · 最新', rec: lastOf(shadows), all: shadows.length, note: '整集一起放一起录' },
    {
      key: 'B',
      title: '跟我读 · 上一次',
      rec: shadows.length >= 2 ? shadows[shadows.length - 2] : null,
      all: Math.max(0, shadows.length - 1),
      note: '并排听能听出节奏变化',
    },
    { key: 'C', title: '讲故事 · 最新', rec: lastOf(retells), all: retells.length, note: '看图讲的一版' },
  ];

  // 家长听完录音手动点"这集算过"
  const togglePassed = async () => {
    if (!episode) return;
    const next: Material = { ...episode, passedAt: episode.passedAt ? undefined : Date.now() };
    await dbPut('materials', next);
    setMaterials((prev) => prev.map((m) => (m.id === next.id ? next : m)));
    toast(next.passedAt ? '这一集算过了' : '已取消通过标记');
  };

  const playAll = () => {
    const queue = versions.map((v) => v.rec).filter((r): r is Recording => !!r && !!urls[r.id]);
    if (queue.length === 0) return;
    const step = (i: number) => {
      if (i >= queue.length) return;
      const r = queue[i];
      deck.play(r.id, urls[r.id], () => step(i + 1));
    };
    toast('A → B → C 依次播放');
    step(0);
  };

  // 五要素：家长按天勾，勾完自动算建议并存回本机
  const judgeList = useMemo(
    () =>
      weekSessions
        .filter((s) => s.retell)
        .sort((a, b) => (a.date === b.date ? b.finishedAt - a.finishedAt : b.date.localeCompare(a.date))),
    [weekSessions],
  );
  const judgeSession = judgeList.find((s) => s.id === judgeId) ?? judgeList[0] ?? null;

  const patchJudge = (patch: { sentences?: number; elements?: ElementKey[]; stalls?: number }) => {
    if (!judgeSession) return;
    const checks = {
      sentences: patch.sentences ?? judgeSession.sentences ?? 0,
      elements: patch.elements ?? judgeSession.elements ?? [],
      stalls: patch.stalls ?? judgeSession.stalls ?? 0,
    };
    void saveJudge(judgeSession, checks).then((updated) => {
      setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    });
  };

  const toggleElement = (key: ElementKey) => {
    if (!judgeSession) return;
    const has = judgeSession.elements.includes(key);
    patchJudge({ elements: has ? judgeSession.elements.filter((e) => e !== key) : [...judgeSession.elements, key] });
  };

  const adviceText = (s: Session): string => {
    const status = evaluate(s.sentences ?? 0, s.elements ?? [], s.stalls ?? 0);
    if (status === 'pass') {
      return '句子够、要素齐、卡壳也在两次以内。可以试着自己挑一集新素材，或者把讲故事时间往 5 分钟拉一拉。';
    }
    if (status === 'ask') {
      return '只差要素。明天讲之前先问一句「在哪儿、遇到什么麻烦」，她补上就齐了。';
    }
    if ((s.sentences ?? 0) < 5) return '今天句子少一点。下次先用三个关键词把故事串一遍，再让她完整讲。';
    return '今天卡壳多几次。允许她停 3 秒想一想，先不追求一口气讲完。';
  };

  // 导出用的文案不带孩子姓名
  const namelessPraises = buildPraises({
    childName: '',
    week,
    sessions,
    recordings,
    episode: episode ? `${episode.episode} ${episode.title}` : '',
  });
  const praiseForImage = namelessPraises[praiseIdx % namelessPraises.length];

  const exportImage = async () => {
    setImageBusy(true);
    try {
      const data: ReportImageData = {
        weekStart: week[0],
        weekEnd: week[6],
        passDays: passDays.size,
        practiceDays: practiceDays.size,
        streak,
        recordings: weekRecs.length,
        speakSeconds: totalMs / 1000,
        days: week.map((d) => {
          const list = byDate(d);
          const st = list.find((x) => x.status)?.status ?? (list.length ? 'soft' : null);
          const text = st === 'pass' ? '达标' : st === 'soft' || st === 'ask' || st === 'downgrade' ? '练过' : '';
          const kind: 'pass' | 'soft' | 'none' = st === 'pass' ? 'pass' : st ? 'soft' : 'none';
          return { label: `周${DAY_LABEL[Number(new Date(d.replace(/-/g, '/')).getDay())]}`, text, kind };
        }),
        versions: versions.map((v) => ({ key: v.key as 'A' | 'B' | 'C', title: v.title, ms: v.rec?.durationMs ?? null, count: v.all })),
        praise: praiseForImage,
        plan,
      };
      const blob = await renderReportImage(data);
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      setImageUrl(URL.createObjectURL(blob));
    } catch {
      toast('这张图没生成出来，再试一次');
    } finally {
      setImageBusy(false);
    }
  };

  const saveImage = () => {
    if (!imageUrl) return;
    const a = document.createElement('a');
    a.href = imageUrl;
    a.download = `report-${week[0]}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('已保存到「下载」或照片里');
  };

  const closeImage = () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImageUrl(null);
  };

  const praises = buildPraises({
    childName: settings.childName,
    week,
    sessions,
    recordings,
    episode: episode ? `${episode.episode} ${episode.title}` : '',
  });

  const copyPraise = async () => {
    const text = praises[praiseIdx % praises.length];
    try {
      await navigator.clipboard.writeText(text);
      toast('夸奖已复制，可以直接发给家人');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast('已复制');
    }
  };

  const togglePlanDay = (d: number) => {
    const cur = plan ?? { days: [], time: '19:30' };
    const days = cur.days.includes(d) ? cur.days.filter((x) => x !== d) : [...cur.days, d].sort();
    const next = { ...cur, days };
    setPlan(next);
    saveSettings({ weekPlan: next });
  };

  const setPlanTime = (time: string) => {
    const next = { ...(plan ?? { days: [], time }), time };
    setPlan(next);
    saveSettings({ weekPlan: next });
  };

  return (
    <div>
      <TopBar title="家长报告" />
      <Page>
        <div className="card">
          <div className="row-between">
            <div>
              <div className="h2">这一周</div>
              <div className="tiny">
                {fmtDateCN(week[0])} — {fmtDateCN(week[6])}
              </div>
            </div>
            <div className="pill pill-green">讲故事达标 {passDays.size} 天</div>
          </div>

          <div className="grid-3 keep" style={{ marginTop: 14 }}>
            <div>
              <div className="h1 mono" style={{ color: 'var(--green-deep)', lineHeight: 1.1 }}>
                {shadowCount}
              </div>
              <div className="tiny">本周跟我读</div>
            </div>
            <div>
              <div className="h1 mono" style={{ color: 'var(--yellow-deep)', lineHeight: 1.1 }}>
                {retellCount}
              </div>
              <div className="tiny">本周讲故事</div>
            </div>
            <div>
              <div className="h1 mono" style={{ color: 'var(--ink)', lineHeight: 1.1 }}>
                {streak}
              </div>
              <div className="tiny">连续天数</div>
            </div>
          </div>

          <div className="divider" />
          <div className="muted">
            坐下来练了 {practiceDays.size} 天 · {weekRecs.length} 条录音 · 累计开口 {fmtSpeak(totalMs / 1000)}
          </div>

          <div className="week" style={{ marginTop: 14 }}>
            {week.map((d) => {
              const list = byDate(d);
              const st = list.find((s) => s.status)?.status ?? (list.length ? 'soft' : null);
              const label = st === 'pass' ? '达标' : st ? '练过' : '';
              return (
                <div key={d} style={{ display: 'grid', gap: 6 }}>
                  <div className="week-day">周{DAY_LABEL[Number(new Date(d.replace(/-/g, '/')).getDay())]}</div>
                  <div className={`week-cell ${st === 'pass' ? 'pass' : st ? 'soft' : ''}`}>{label || <span style={{ opacity: 0.4 }}>·</span>}</div>
                </div>
              );
            })}
          </div>

          <button className="btn btn-warm btn-block" style={{ marginTop: 14 }} disabled={imageBusy} onClick={() => void exportImage()}>
            <IconDownload size={18} />
            {imageBusy ? '正在生成…' : '导出成一张图'}
          </button>
          <p className="tiny" style={{ marginTop: 6 }}>
            图片不含孩子姓名，页脚只标「哈珀英语」，可以直接发给家人。
          </p>
          {weekSessions.length === 0 && (
            <div className="banner banner-plain" style={{ marginTop: 14 }}>
              这一周还没有记录。从首页进入一集，做一次跟我读或讲故事就会有了。
            </div>
          )}
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div>
              <div className="h2">卡壳趋势</div>
              <div className="tiny">讲故事时静音超过 {settings.stallSec} 秒记一次</div>
            </div>
            <div className="pill">{retellJudged.length > 0 ? `平均 ${avgStalls.toFixed(1)} 次` : '暂无讲故事'}</div>
          </div>
          <div className="bars" style={{ marginTop: 14 }}>
            {week.map((d) => {
              const v = stallByDay[d];
              const h = v === null ? 0 : Math.max(6, Math.round((v / stallMax) * 100));
              return (
                <div key={d} className="bar-col">
                  <div className="bar-val">{v === null ? '' : v}</div>
                  <div className="bar-track">
                    <i style={{ height: `${h}%` }} className={v === null ? 'empty' : ''} />
                  </div>
                  <div className="bar-day">{DAY_LABEL[Number(new Date(d.replace(/-/g, '/')).getDay())]}</div>
                </div>
              );
            })}
          </div>
          <p className="muted" style={{ marginTop: 10 }}>
            {retellJudged.length === 0
              ? '这周还没做讲故事。做一次就会有卡壳数据。'
              : avgStalls <= 2
                ? '平均在两次以内，讲得挺顺。偶尔停一下想一想是正常的。'
                : '平均偏多。可以先允许她停 3 秒再讲，或者把讲故事拆成"开头 / 麻烦 / 结尾"三段。'}
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="h2">录音并排</div>
            {materials.length > 0 && (
              <select className="input" style={{ maxWidth: 190, minHeight: 44 }} value={episodeId} onChange={(e) => setEpisodeId(e.target.value)}>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.episode} {m.title}
                  </option>
                ))}
              </select>
            )}
          </div>
          <p className="muted" style={{ marginTop: 6 }}>
            同一集里：A 是最新一次跟我读，B 是上一次跟我读，C 是最新一次讲故事。A 和 B 并排听最能听出节奏变化。
          </p>

          <div className="grid-3 keep versions" style={{ marginTop: 14 }}>
            {versions.map((v) => (
              <div key={v.key} className="card card-flat" style={{ padding: 14, background: 'var(--bg-2)' }}>
                <div className="row-between">
                  <div className="pill pill-green">{v.key}</div>
                  <div className="tiny">{v.all > 0 ? `${v.all} 条` : '—'}</div>
                </div>
                <div className="h3" style={{ marginTop: 8 }}>
                  {v.title}
                </div>
                <div className="tiny" style={{ minHeight: 34 }}>
                  {v.rec ? fmtMsClock(v.rec.durationMs) : '暂无录音'}
                </div>
                <button
                  className="btn btn-sm btn-primary"
                  style={{ marginTop: 8, width: '100%' }}
                  disabled={!v.rec}
                  onClick={() => v.rec && urls[v.rec.id] && deck.play(v.rec.id, urls[v.rec.id])}
                >
                  <IconPlay size={16} />
                  播放
                </button>
              </div>
            ))}
          </div>

          <button className="btn btn-block btn-ghost" style={{ marginTop: 12 }} onClick={playAll}>
            依次播放 A → B → C
          </button>

          <div className="row wrap" style={{ marginTop: 12, gap: 6 }}>
            {[
              { label: '热身关', done: lvDone.practice },
              { label: '挑战关', done: lvDone.assess },
              { label: '大魔王', done: lvDone.final },
            ].map((x) => (
              <span key={x.label} className={`today-chip${x.done || episode?.passedAt ? ' on' : ''}`}>
                {x.label === '大魔王' && episode?.passedAt ? <EmojiIcon name="crown" size={16} /> : x.done || episode?.passedAt ? '✓' : '○'} {x.label}
              </span>
            ))}
            <span className="tiny" style={{ alignSelf: 'center' }}>
              这一集走到：{levelText}
            </span>
          </div>

          <div className="row" style={{ marginTop: 12 }}>
            <button className={`btn grow ${episode?.passedAt ? 'btn-ghost' : 'btn-warm'}`} onClick={() => void togglePassed()}>
              {episode?.passedAt ? '这一集已通过 · 点一下取消' : '这集算过'}
            </button>
          </div>
          <p className="tiny" style={{ marginTop: 6 }}>
            听完 C 版再点。点过之后这一集在首页标「家长已通过」。
          </p>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div>
              <div className="h2">五要素打勾</div>
              <div className="tiny">家长按天勾，勾完自动给升降级建议</div>
            </div>
            <IconCheck size={20} />
          </div>

          {judgeList.length === 0 ? (
            <p className="muted" style={{ marginTop: 10 }}>
              这周还没有讲故事记录。讲故事录下来后，这里会列出每一天，勾一勾就知道下周怎么调。
            </p>
          ) : (
            <>
              <div className="chips" style={{ marginTop: 12 }}>
                {judgeList.map((s) => (
                  <button
                    key={s.id}
                    className={`chip${judgeSession?.id === s.id ? ' on' : ''}`}
                    style={{ minHeight: 40 }}
                    onClick={() => setJudgeId(s.id)}
                  >
                    {s.date.slice(5).replace('-', '/')} · {s.episode || '未编号'}
                  </button>
                ))}
              </div>

              {judgeSession && (
                <>
                  <div style={{ marginTop: 14 }}>
                    <div className="row-between" style={{ marginBottom: 8 }}>
                      <div className="h3">讲到了哪些</div>
                      <div className="tiny">至少 4 个</div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                      {ELEMENTS.map((e) => {
                        const on = judgeSession.elements.includes(e.key);
                        return (
                          <button key={e.key} className={`elem${on ? ' on' : ''}`} style={{ minHeight: 52 }} onClick={() => toggleElement(e.key)}>
                            <span>{e.label}</span>
                            <span className="tick">{on ? <IconCheck size={16} /> : null}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid-2 judge-counters" style={{ marginTop: 14 }}>
                    <div>
                      <div className="tiny" style={{ marginBottom: 6 }}>
                        说了几句
                      </div>
                      <div className="counter" style={{ padding: '8px 10px' }}>
                        <button className="minus" aria-label="减一句" onClick={() => patchJudge({ sentences: Math.max(0, (judgeSession.sentences ?? 0) - 1) })}>
                          −
                        </button>
                        <div className="counter-num" style={{ fontSize: 26, minWidth: 36 }}>
                          {judgeSession.sentences ?? 0}
                        </div>
                        <button className="big-plus" style={{ width: 52, height: 52 }} aria-label="加一句" onClick={() => patchJudge({ sentences: (judgeSession.sentences ?? 0) + 1 })}>
                          +
                        </button>
                      </div>
                    </div>
                    <div>
                      <div className="tiny" style={{ marginBottom: 6 }}>
                        卡壳次数（自动数）
                      </div>
                      <div className="counter" style={{ padding: '8px 10px' }}>
                        <button className="minus" aria-label="减一次" onClick={() => patchJudge({ stalls: Math.max(0, (judgeSession.stalls ?? 0) - 1) })}>
                          −
                        </button>
                        <div className="counter-num" style={{ fontSize: 26, minWidth: 36 }}>
                          {judgeSession.stalls ?? 0}
                        </div>
                        <button className="big-plus" style={{ width: 52, height: 52 }} aria-label="加一次" onClick={() => patchJudge({ stalls: (judgeSession.stalls ?? 0) + 1 })}>
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="banner banner-yellow" style={{ marginTop: 14, flexDirection: 'column', gap: 6 }}>
                    <div className="row-between" style={{ width: '100%' }}>
                      <span className="h3" style={{ color: 'var(--yellow-deep)' }}>
                        升降级建议
                      </span>
                      <span className={`pill ${STATUS_LABEL[evaluate(judgeSession.sentences ?? 0, judgeSession.elements, judgeSession.stalls ?? 0)].cls}`}>
                        {STATUS_LABEL[evaluate(judgeSession.sentences ?? 0, judgeSession.elements, judgeSession.stalls ?? 0)].text}
                      </span>
                    </div>
                    <span>{adviceText(judgeSession)}</span>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="h2">单词与动词</div>
            <div className="pill pill-green">
              第 {wInfo.index + 1} 批 · 已学 {wInfo.learned}/{wInfo.total}
            </div>
          </div>
          <div className="grid-3 keep" style={{ marginTop: 14 }}>
            <div>
              <div className="h1 mono" style={{ color: 'var(--green-deep)', lineHeight: 1.1 }}>
                {wTotal}
              </div>
              <div className="tiny">本周听写次数</div>
            </div>
            <div>
              <div className="h1 mono" style={{ color: 'var(--ink)', lineHeight: 1.1 }}>
                {wRight}
              </div>
              <div className="tiny">一次写对</div>
            </div>
            <div>
              <div className="h1 mono" style={{ color: 'var(--yellow-deep)', lineHeight: 1.1 }}>
                {wFocus}
              </div>
              <div className="tiny">重点池还剩</div>
            </div>
          </div>
          <div className="muted" style={{ marginTop: 12 }}>
            {wTotal > 0
              ? `这一周听写了 ${wTotal} 次，其中 ${wRight} 次一次写对${wQuiz > 0 ? `，家长抽测 ${wQuiz} 轮` : ''}。${wDirty > 0 ? `本批还有 ${wDirty} 个错词没连对 3 次。` : '本批错词已经清干净。'}`
              : '这一周还没有单词记录。从首页「记单词」可以开始，每天 8~10 个新词。'}
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-ghost grow" onClick={() => go('words')}>
              打开单词 · 周末抽测 10 个
            </button>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="h2">夸一句具体的</div>
            <IconSparkle size={20} />
          </div>
          <p className="lead" style={{ marginTop: 10, minHeight: 76 }}>
            {praises[praiseIdx % praises.length]}
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn btn-primary grow" onClick={() => void copyPraise()}>
              <IconCopy size={18} />
              复制这句
            </button>
            <button className="btn btn-ghost" onClick={() => setPraiseIdx((i) => i + 1)}>
              换一句
            </button>
          </div>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row">
            <IconCalendar size={20} />
            <div className="h2">定下周时间</div>
          </div>
          <p className="muted" style={{ marginTop: 6 }}>
            挑几天、填个时间，首页会一直显示这个约定。
          </p>
          <div className="chips" style={{ marginTop: 12 }}>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <button
                key={d}
                className={`chip${plan?.days.includes(d) ? ' on' : ''}`}
                style={{ minHeight: 44 }}
                onClick={() => togglePlanDay(d)}
              >
                周{DAY_LABEL[d]}
              </button>
            ))}
          </div>
          <label className="field" style={{ marginTop: 12 }}>
            <span className="label">每天开始时间</span>
            <input className="input" type="time" value={plan?.time ?? '19:30'} onChange={(e) => setPlanTime(e.target.value)} />
          </label>
          <div className="banner" style={{ marginTop: 12 }}>
            {plan && plan.days.length > 0
              ? `约定：${plan.days.map((d) => `周${DAY_LABEL[d]}`).join('、')} ${plan.time} 开始，每次 15 分钟左右。`
              : '还没选日子。选完会自动保存。'}
          </div>
        </div>

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          今天是{weekdayCN(todayStr())} · 报告只统计本周（周一起） · 不显示分数和排名
        </p>
      </Page>

      {imageUrl && (
        <div className="modal" role="dialog" aria-label="本周报告图片">
          <div className="modal-inner">
            <img src={imageUrl} alt="本周练习报告" />
            <div className="modal-actions">
              <button className="btn btn-primary grow" onClick={() => saveImage()}>
                <IconDownload size={18} />
                保存图片
              </button>
              <button className="btn btn-ghost" onClick={closeImage}>
                关闭
              </button>
            </div>
            <p className="tiny" style={{ color: '#EDE6D8', textAlign: 'center', marginTop: 10 }}>
              存不下来就长按图片 → 存储到照片；这是本周报告，不含孩子姓名
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
