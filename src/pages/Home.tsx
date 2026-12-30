// 首页：只有三块——跟我读 / 讲故事 / 单词，一屏一个主要动作
import { useEffect, useState } from 'react';
import { EmojiIcon } from '../components/Emoji';
import { IconShield } from '../components/Icons';
import { toast } from '../components/Toast';
import { getMaterials, getRecordings, getSessions } from '../lib/db';
import { go } from '../lib/router';
import { loadSettings } from '../lib/settings';
import type { Material, Recording, Session } from '../lib/types';
import { calcStreak, fmtDateCN, todayStr, uniqueDates, weekdayCN } from '../lib/utils';
import { batchInfo, focusSize, isWeekend, loadBook } from '../lib/wordbook';
import { resolveCurrent } from '../lib/current';

export default function Home() {
  const [materials, setMaterials] = useState<Material[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [ready, setReady] = useState(false);
  const settings = loadSettings();
  const today = todayStr();

  useEffect(() => {
    let alive = true;
    Promise.all([getMaterials(), getSessions(), getRecordings()])
      .then(([m, s, r]) => {
        if (!alive) return;
        setMaterials(m);
        setSessions(s);
        setRecordings(r);
        setReady(true);
      })
      .catch(() => setReady(true));
    return () => {
      alive = false;
    };
  }, []);

  // 家长选过「练这集」就用它；没选过才自动兜底（最早未通过，没有就最早一集）
  const current = resolveCurrent(materials).material;
  const streak = calcStreak(uniqueDates(sessions), today);
  const myRecs = current ? recordings.filter((r) => r.materialId === current.id) : [];
  const shadowCount = myRecs.filter((r) => r.kind === 'shadow').length;
  const retells = myRecs.filter((r) => r.kind === 'retell');
  const didPractice = retells.some((r) => !r.mode || r.mode === 'practice');
  const didAssess = retells.some((r) => r.mode === 'assess');
  const didFinal = retells.some((r) => r.mode === 'final');

  const levelText = !current
    ? '等家长导入一集'
    : current.passedAt
    ? '家长已通过'
    : didFinal
        ? '大魔王已做，等家长确认'
        : didAssess
          ? '挑战关已做'
          : didPractice
            ? '热身关已做'
            : '还没开始';

  const book = loadBook();
  const wordBatch = batchInfo(book);
  const wordWeekend = isWeekend(today);
  const wordNew = wordWeekend ? 0 : Math.min(wordBatch.total - wordBatch.learned, 9);
  const wordFocus = focusSize(book);
  const wordStreak = calcStreak(book.dates, today);
  const episodeName = current ? current.title || current.episode || current.fileName : '';
  // 集名本身已经带了集号（S01E01 · Muddy Puddles）就别再叠一遍
  const todayLabel = current
    ? episodeName.startsWith(`${current.episode} · `)
      ? episodeName
      : `${current.episode || '未编号'} · ${episodeName}`
    : '';

  return (
    <div className="page">
      <div className="brand">
        <EmojiIcon name="book" size={22} />
        <span className="brand-name">哈珀英语</span>
        <span className="brand-sub">家庭版</span>
        <span style={{ flex: 1 }} />
        <button className="parent-btn" aria-label="进入家长区" onClick={() => go('parent')}>
          <IconShield size={16} />
          家长
        </button>
      </div>

      <div className="row-between" style={{ padding: '8px 2px 0' }}>
        <div className="tiny">{fmtDateCN(today)}</div>
        <div className="tiny">连续 {streak} 天</div>
      </div>

      {!ready ? (
        <div className="card muted" style={{ marginTop: 16 }}>
          正在读本地数据…
        </div>
      ) : (
        <>
          {current ? (
            <div style={{ padding: '14px 2px 4px' }}>
              <div className="muted">今天练：{todayLabel}</div>
              <div className="home-ep">{episodeName}</div>
            </div>
          ) : (
            <div className="muted" style={{ padding: '14px 2px 4px' }}>
              还没有素材 · 前两项要家长先导入一集，记单词随时能练
            </div>
          )}

          {/* 三块永远都在，互不影响 */}
          <div className="home-block">
            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
              <EmojiIcon name="ear" size={34} />
              <div className="block-title">跟我读</div>
            </div>
            <div className="block-sub">{shadowCount > 0 ? `本集练过 ${shadowCount} 次` : '整集播放，一起说'}</div>
            <button
              className="btn btn-primary btn-block block-btn"
              onClick={() => {
                if (!current) {
                  toast('先让家长在「素材库」导入一集，再来这里');
                  return;
                }
                go('shadow', { m: current.id });
              }}
            >
              开始跟我读
            </button>
          </div>

          <div className="home-block">
            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
              <EmojiIcon name={current?.passedAt ? 'crown' : 'book'} size={34} />
              <div className="block-title">讲故事</div>
            </div>
            <div className="block-sub">{levelText}</div>
            <button
              className="btn btn-primary btn-block block-btn"
              onClick={() => {
                if (!current) {
                  toast('先让家长在「素材库」导入一集，再来这里');
                  return;
                }
                go('retell', { m: current.id });
              }}
            >
              开始讲故事
            </button>
          </div>

          <div className="home-block">
            <div className="row" style={{ gap: 10, alignItems: 'center' }}>
              <EmojiIcon name="pencil" size={34} />
              <div className="block-title">记单词</div>
            </div>
            <div className="block-sub">
              {wordWeekend ? '周末：回炉错词' : `今天 ${wordNew} 个新词`}
              {wordFocus > 0 ? ` · 重点池 ${wordFocus}` : ''}
              {wordStreak > 0 ? ` · 连续 ${wordStreak} 天` : ''}
            </div>
            <button className="btn btn-primary btn-block block-btn" onClick={() => go('words')}>
              {wordWeekend ? '去回炉' : '去记单词'}
            </button>
          </div>
        </>
      )}

      <p className="tiny" style={{ marginTop: 16, textAlign: 'center' }}>
        录音与视频只存在这台设备 · 仅限家庭自用
        <br />
        {weekdayCN(today)} · {settings.childName}自己按完成就好
      </p>
    </div>
  );
}
