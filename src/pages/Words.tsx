// 单词：听音写、重点池、周末抽测（入口在首页）
import { useState } from 'react';
import { Drill } from '../components/Drill';
import { Page, TopBar } from '../components/Shell';
import { IconCheck, IconChevron, IconSparkle, IconSpeaker } from '../components/Icons';
import { go } from '../lib/router';
import { calcStreak, todayStr, weekDates } from '../lib/utils';
import {
  BATCH_SIZE,
  addLog,
  applyAnswer,
  batchCount,
  batchInfo,
  beginDay,
  canNextBatch,
  clearBook,
  dirtyCount,
  emptyBook,
  focusCards,
  focusSize,
  isWeekend,
  learnedWords,
  loadBook,
  nextBatch,
  planQuiz,
  planWords,
  saveBook,
  weekLogs,
  type Book,
  type DrillItem,
} from '../lib/wordbook';

export default function Words() {
  const today = todayStr();
  const [book, setBook] = useState<Book>(loadBook);
  const [items, setItems] = useState<DrillItem[] | null>(null);
  const [kind, setKind] = useState<'word' | 'quiz'>('word');
  const [summary, setSummary] = useState<{ total: number; right: number } | null>(null);

  const info = batchInfo(book);
  const weekend = isWeekend(today);
  const streak = calcStreak(book.dates, today);
  const weeks = weekLogs(book, weekDates(today));
  const weekTotal = weeks.reduce((a, l) => a + l.total, 0);
  const weekRight = weeks.reduce((a, l) => a + l.right, 0);
  const focus = focusSize(book);
  const gate = canNextBatch(book);

  const start = (mode: 'word' | 'quiz') => {
    // 今天第一次练：学习日 +1（单词、动词共用同一个学习日）
    const b = beginDay(book, today);
    setBook(b);
    saveBook(b);
    setSummary(null);
    setKind(mode);
    const list = mode === 'quiz' ? planQuiz(b) : planWords(b, today);
    if (list.length === 0) {
      setItems(null);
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
      const next = addLog(prev, { date: today, day: prev.day, kind, total: r.total, right: r.right });
      saveBook(next);
      return next;
    });
    setItems(null);
    setSummary(r);
  };

  const newCount = weekend ? 0 : Math.min(info.total - info.learned, 9);

  if (items) {
    return (
      <div>
        <TopBar title={kind === 'quiz' ? '家长抽测' : '听音写'} />
        <Page>
          <Drill
            items={items}
            batchLabel={kind === 'quiz' ? '家长抽测' : `第 ${info.index + 1} 批`}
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
      <TopBar title="单词与动词" />
      <Page>
        {summary && (
          <div className="card" style={{ marginTop: 14, textAlign: 'center', padding: 22 }}>
            <div className="avatar" style={{ margin: '0 auto', width: 60, height: 60, borderRadius: 18 }}>
              <IconSparkle size={26} />
            </div>
            <div className="h2" style={{ marginTop: 12 }}>
              {summary.total === 0 ? '今天的量已经练完了' : '这一轮写完了'}
            </div>
            <p className="lead" style={{ marginTop: 8 }}>
              {summary.total === 0
                ? '单词和复习都清空了，明天再来。周末只回炉错词，3 分钟就够。'
                : `一共 ${summary.total} 个，一次写对 ${summary.right} 个。写错的已经放进重点池，下一轮还会再听到。`}
            </p>
            {summary.total > 0 && summary.right / summary.total >= 0.9 && (
              <div className="banner" style={{ marginTop: 10, textAlign: 'left' }}>
                <IconCheck size={18} />
                这一轮很稳，两轮都这样就够换批了。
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
              <div className="pill pill-green">第 {info.index + 1} / {batchCount()} 批</div>
              <div className="h2" style={{ marginTop: 6 }}>
                {weekend ? '周末：只回炉错词' : `今天 ${newCount} 个新词`}
              </div>
            </div>
            <div className="avatar" style={{ background: 'var(--green-soft)', color: 'var(--green-deep)' }}>
              Aa
            </div>
          </div>
          <p className="lead" style={{ marginTop: 10 }}>
            {weekend
              ? '周末不学新词：把这一周写错的、重点池里的再听一遍，3 分钟收工。'
              : `先听一遍再写下来，写完自己对答案。这一批已学 ${info.learned} / ${BATCH_SIZE} 个，还带着重点池 ${focus} 个。`}
          </p>
          <button className="btn btn-primary btn-main" style={{ marginTop: 14 }} onClick={() => start('word')}>
            <IconSpeaker size={22} />
            {weekend ? '开始回炉（3 分钟）' : '开始今天的单词'}
            <small>听音写 · 不显示分数 · 错了不留红叉</small>
          </button>
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn btn-ghost grow" onClick={() => go('verbs')}>
              今天的动词
              <IconChevron size={18} />
            </button>
          </div>
        </div>

        <div className="grid-3" style={{ marginTop: 14 }}>
          <div className="card" style={{ padding: 14, textAlign: 'center' }}>
            <div className="h1 mono" style={{ color: 'var(--green-deep)', lineHeight: 1.1 }}>
              {learnedWords(book)}
            </div>
            <div className="tiny">学过的词</div>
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

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">这一周</div>
          <div className="muted" style={{ marginTop: 6 }}>
            {weekTotal > 0
              ? `单词加动词一共听了 ${weekTotal} 次，一次写对 ${weekRight} 次；重点池还有 ${focus} 个，${dirtyCount(book) > 0 ? `本批 ${dirtyCount(book)} 个错词还没连对 3 次。` : '本批错词都清掉了。'}`
              : '这一周还没开始练。每天 8~10 个新词，5 天一批。'}
          </div>
          {focusCards(book, 'word').length > 0 && (
            <div className="chips" style={{ marginTop: 10 }}>
              {focusCards(book, 'word')
                .slice(0, 8)
                .map((c) => (
                  <span key={c.key} className="chip">
                    {c.key.slice(2)}
                  </span>
                ))}
            </div>
          )}
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="row-between">
            <div className="h3">家长抽测</div>
            <div className="tiny">周末随机 10 个</div>
          </div>
          <p className="muted" style={{ marginTop: 6 }}>
            从学过的词里随机抽 10 个，只听音写。抽测结果也记进周报。
          </p>
          <button className="btn btn-warm btn-block" style={{ marginTop: 10 }} onClick={() => start('quiz')}>
            抽 10 个来听写
          </button>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">换批</div>
          <p className="muted" style={{ marginTop: 6 }}>
            {gate.ok
              ? '这一批学完、错词也清干净了，可以换下一批。'
              : `还不能换批：${gate.reason}。`}
          </p>
          <button
            className="btn btn-ghost btn-block"
            style={{ marginTop: 10 }}
            disabled={!gate.ok}
            onClick={() => {
              if (!window.confirm('换到下一批？这一批学过的词照旧按 1/2/4/7/15 复习，不会丢。')) return;
              const next = nextBatch(book);
              setBook(next);
              saveBook(next);
            }}
          >
            换下一批（第 {Math.min(info.index + 2, batchCount())} 批）
          </button>
        </div>

        <div className="card" style={{ marginTop: 14 }}>
          <div className="h3">怎么练</div>
          <p className="muted" style={{ marginTop: 6 }}>
            每天 8~10 个新词，5 天一批；只听音写，写完自己对答案，系统同时标对错。
            错 2 次进重点池，每轮带 5 个，连对 3 次出池，出池 30 天后回测。
            复习按学习日算：1 / 2 / 4 / 7 / 15 天。
          </p>
          <p className="tiny" style={{ marginTop: 8 }}>
            发音用这台设备自带的语音合成，不联网、不上传；没有发音时可以请家长读一遍。
            清空浏览器数据会丢记录，记得在「备份与设置」里导出。
          </p>
        </div>

        <p className="tiny" style={{ marginTop: 18, textAlign: 'center' }}>
          同音近音词会分到不同的学习日，避免听混。
        </p>
        <div style={{ height: 6 }} />
        <button
          className="btn btn-quiet btn-block"
          onClick={() => {
            if (!window.confirm('清空单词与动词的进度？词表还在，学习记录会清零。')) return;
            clearBook();
            setBook(emptyBook());
          }}
        >
          清空单词进度
        </button>
      </Page>
    </div>
  );
}
