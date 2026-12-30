// 动词：原形→过去式 / 过去式→原形，和单词共用排程、错词池、打卡
import { useState } from 'react';
import { Drill } from '../components/Drill';
import { Page, TopBar } from '../components/Shell';
import { IconCheck, IconSparkle } from '../components/Icons';
import { go } from '../lib/router';
import { calcStreak, todayStr } from '../lib/utils';
import {
  VERBS,
  VERBS_PER_DAY,
  addLog,
  applyAnswer,
  beginDay,
  focusCards,
  focusSize,
  isWeekend,
  loadBook,
  planVerbs,
  saveBook,
  type Book,
  type DrillItem,
} from '../lib/wordbook';

export default function Verbs() {
  const today = todayStr();
  const [book, setBook] = useState<Book>(loadBook);
  const [items, setItems] = useState<DrillItem[] | null>(null);
  const [summary, setSummary] = useState<{ total: number; right: number } | null>(null);

  const weekend = isWeekend(today);
  const learned = VERBS.filter((v) => book.cards[`v:${v.base}`]).length;
  const focus = focusSize(book);
  const streak = calcStreak(book.dates, today);
  const newCount = weekend ? 0 : Math.min(VERBS.length - learned, VERBS_PER_DAY);

  const start = () => {
    const b = beginDay(book, today);
    setBook(b);
    saveBook(b);
    setSummary(null);
    const list = planVerbs(b, today);
    if (list.length === 0) {
      setSummary({ total: 0, right: 0 });
      return;
    }
    setItems(list);
  };

  const onAnswer = (item: DrillItem, ok: boolean) => {
    setBook((prev) => {
      const next = applyAnswer(prev, item, ok, today);
      saveBook(next);
      return next;
    });
  };

  const onFinish = (r: { total: number; right: number }) => {
    setBook((prev) => {
      const next = addLog(prev, { date: today, day: prev.day, kind: 'verb', total: r.total, right: r.right });
      saveBook(next);
      return next;
    });
    setItems(null);
    setSummary(r);
  };

  if (items) {
    return (
      <div>
        <TopBar title="动词" />
        <Page>
          <Drill
            items={items}
            batchLabel="动词"
            onAnswer={onAnswer}
            onFinish={onFinish}
            onExit={() => {
              setItems(null);
              setSummary(null);
            }}
          />
        </Page>
      </div>
    );
  }

  return (
    <div>
      <TopBar title="动词" />
      <Page>
        {summary && (
          <div className="card" style={{ marginTop: 14, textAlign: 'center', padding: 22 }}>
            <div className="avatar" style={{ margin: '0 auto', width: 60, height: 60, borderRadius: 18 }}>
              <IconSparkle size={26} />
            </div>
            <div className="h2" style={{ marginTop: 12 }}>
              {summary.total === 0 ? '今天的动词练完了' : '这一轮写完了'}
            </div>
            <p className="lead" style={{ marginTop: 8 }}>
              {summary.total === 0
                ? '今天的动词和复习都清空了，明天再来。'
                : `一共 ${summary.total} 个，一次写对 ${summary.right} 个。没写对的进重点池，下一轮还会遇到。`}
            </p>
            {summary.total > 0 && summary.right === summary.total && (
              <div className="banner" style={{ marginTop: 10, textAlign: 'left' }}>
                <IconCheck size={18} />
                这一轮全对，原形和过去式都对上了。
              </div>
            )}
            <button className="btn btn-primary btn-main" style={{ marginTop: 16 }} onClick={() => go('home')}>
              回到今天
            </button>
            <button className="btn btn-quiet btn-block" style={{ marginTop: 6 }} onClick={() => setSummary(null)}>
              再看看今天
            </button>
          </div>
        )}

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="grow">
              <div className="pill pill-green">动词 {learned} / {VERBS.length}</div>
              <div className="h2" style={{ marginTop: 6 }}>
                {weekend ? '周末：只回炉错词' : `今天 ${newCount} 个新动词`}
              </div>
            </div>
            <div className="avatar" style={{ background: 'var(--yellow-soft)', color: 'var(--yellow-deep)' }}>
              -ed
            </div>
          </div>
          <p className="lead" style={{ marginTop: 10 }}>
            新学的问「原形 → 过去式」，复习时两种方向轮着来：有时听原形写过去式，有时听过式写原形。
            和单词共用排程与重点池，错 2 次进池，连对 3 次出池。
          </p>
          <button className="btn btn-primary btn-main" style={{ marginTop: 14 }} onClick={start}>
            {weekend ? '开始回炉（3 分钟）' : '开始今天的动词'}
            <small>听一遍写一遍 · 不显示分数</small>
          </button>
          <button className="btn btn-ghost btn-block" style={{ marginTop: 10 }} onClick={() => go('words')}>
            回到单词
          </button>
        </div>

        <div className="grid-3" style={{ marginTop: 14 }}>
          <div className="card" style={{ padding: 14, textAlign: 'center' }}>
            <div className="h1 mono" style={{ color: 'var(--green-deep)', lineHeight: 1.1 }}>
              {learned}
            </div>
            <div className="tiny">学过的动词</div>
          </div>
          <div className="card" style={{ padding: 14, textAlign: 'center' }}>
            <div className="h1 mono" style={{ color: 'var(--yellow-deep)', lineHeight: 1.1 }}>
              {focus}
            </div>
            <div className="tiny">重点池</div>
          </div>
          <div className="card" style={{ padding: 14, textAlign: 'center' }}>
            <div className="h1 mono" style={{ lineHeight: 1.1 }}>
              {streak}
            </div>
            <div className="tiny">连续天数</div>
          </div>
        </div>

        {focusCards(book, 'verb').length > 0 && (
          <div className="card" style={{ marginTop: 14 }}>
            <div className="h3">动词重点池</div>
            <div className="chips" style={{ marginTop: 10 }}>
              {focusCards(book, 'verb')
                .slice(0, 8)
                .map((c) => (
                  <span key={c.key} className="chip">
                    {c.key.slice(2)}
                  </span>
                ))}
            </div>
            <p className="tiny" style={{ marginTop: 8 }}>
              连对 3 次就出池，出池 30 天后回测一次。
            </p>
          </div>
        )}

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          动词 28 个，按 -ew / -ought / 元音变化 / 同形 分组练习
        </p>
      </Page>
    </div>
  );
}
