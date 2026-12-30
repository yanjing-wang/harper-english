// 纸笔听写：听 → 在纸上写 → 点「看答案」自己批（单词与动词共用）
// v4 起没有任何拼写输入框：屏幕上只显示正确答案、中文和发音组，孩子自己按"写对了/写错了"。
import { useEffect, useState } from 'react';
import { IconCheck, IconSpeaker } from './Icons';
import { speak, speechSupported, stopSpeak } from '../lib/speech';
import type { DrillItem } from '../lib/wordbook';

export interface DrillProps {
  items: DrillItem[];
  /** 左上角的小标题，例如"第 3 批"或"动词" */
  batchLabel?: string;
  onAnswer: (item: DrillItem, ok: boolean) => void;
  onFinish: (r: { total: number; right: number }) => void;
  onExit: () => void;
}

export function Drill({ items, batchLabel, onAnswer, onFinish, onExit }: DrillProps) {
  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<'ask' | 'judge'>('ask');
  const [played, setPlayed] = useState(false);
  const [right, setRight] = useState(0);
  const item = items[idx];
  const ok = speechSupported();

  useEffect(() => () => stopSpeak(), []);

  if (!item) return null;

  const play = (rate = 1) => {
    speak(item.speak, rate);
    setPlayed(true);
  };

  // 纸上写完再看答案；答案只用来对，不用来输入
  const reveal = () => {
    if (!played) {
      play();
      return;
    }
    setPhase('judge');
  };

  const grade = (selfOk: boolean) => {
    // 屏幕上看不到孩子写的字，所以由她自己批；写错的按系统规则进重点池
    const finalOk = selfOk;
    const nextRight = right + (finalOk ? 1 : 0);
    onAnswer(item, finalOk);
    setRight(nextRight);
    if (idx + 1 >= items.length) {
      stopSpeak();
      onFinish({ total: items.length, right: nextRight });
      return;
    }
    stopSpeak();
    setIdx(idx + 1);
    setPhase('ask');
    setPlayed(false);
  };

  return (
    <div className="drill-stage">
      <div className="drill-top">
        <div className="h2">{batchLabel ?? '练习'}</div>
        <div className="tiny">
          今天第 {idx + 1} 个 / {items.length}
        </div>
      </div>

      <div className="dots-row">
        {items.slice(0, 14).map((_, i) => (
          <i key={i} className={i < idx ? 'done' : i === idx ? 'now' : ''} />
        ))}
      </div>

      {!ok && (
        <div className="banner banner-yellow" style={{ marginTop: 12 }}>
          这台设备的浏览器不能发音，可以让家长读一遍，同样写在纸上。
        </div>
      )}

      {phase === 'ask' ? (
        <>
          <div style={{ textAlign: 'center', marginTop: 44 }}>
            <button className={`drill-speak${played ? ' played' : ''}`} onClick={() => play()} aria-label="听一遍">
              <IconSpeaker size={46} />
              <span>{played ? '再听一遍' : '听一遍'}</span>
            </button>
            <div className="muted" style={{ marginTop: 18 }}>
              听完在纸上写下来
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 24 }} />

          <button className="answer-btn" onClick={reveal}>
            看答案
          </button>
          <div className="tiny" style={{ textAlign: 'center', marginTop: 10 }}>
            {played ? '听过一次，可以换成「再听一遍 · 慢速 0.7×」' : '先点圆形喇叭听一遍'}
          </div>
        </>
      ) : (
        <>
          <div className="ans-card" style={{ marginTop: 24 }}>
            <div className="tiny">正确答案</div>
            <div className="ans-word">{item.answer}</div>
            <div className="ans-cn">{item.meaning}</div>
            <div style={{ marginTop: 8 }}>
              <span className="pill pill-green">{item.group}</span>
            </div>
            <div className="row" style={{ justifyContent: 'center', gap: 10, marginTop: 14 }}>
              <button className="btn btn-sm btn-ghost" onClick={() => play()}>
                再听一遍
              </button>
              <button className="btn btn-sm btn-ghost" onClick={() => play(0.7)}>
                慢速 0.7×
              </button>
            </div>
          </div>

          <div style={{ flex: 1, minHeight: 24 }} />

          <div className="muted" style={{ textAlign: 'center', marginBottom: 10 }}>
            你写对了吗？
          </div>
          <div className="grid-2">
            <button className="btn btn-primary" style={{ minHeight: 76, fontSize: 20 }} onClick={() => grade(true)}>
              <IconCheck size={20} />
              写对了
            </button>
            <button className="btn btn-white" style={{ minHeight: 76, fontSize: 20 }} onClick={() => grade(false)}>
              写错了
            </button>
          </div>
          <div className="tiny" style={{ textAlign: 'center', marginTop: 10 }}>
            写错的词会进重点池，改天再听一遍
          </div>
        </>
      )}

      <button
        className="btn btn-quiet btn-block"
        style={{ marginTop: 2, marginBottom: 6 }}
        onClick={() => {
          if (window.confirm('今天先到这儿？已经写过、批过的都记下来了，下次接着来。')) {
            stopSpeak();
            onExit();
          }
        }}
      >
        今天先到这儿
      </button>
    </div>
  );
}
