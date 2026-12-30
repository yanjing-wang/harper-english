// 跟我读：整集播放的同时录音，可暂停/继续/重来，停下给状态，不打分不红叉
import { useEffect, useRef, useState } from 'react';
import { Page, TopBar } from '../components/Shell';
import { useAudioDeck } from '../components/Player';
import { toast } from '../components/Toast';
import { IconFolder, IconHeadphones, IconMic, IconPause, IconPlay } from '../components/Icons';
import { dbPut, getMaterials, getRecordings } from '../lib/db';
import { useObjectUrl, useRecorder, useWakeLock } from '../lib/hooks';
import { claimAudio } from '../lib/audio-bus';
import { clearResume, saveResume } from '../lib/progress';
import { markPractice } from '../lib/session';
import { computeTalkStats } from '../lib/stats';
import type { Take } from '../lib/recorder';
import { go, useRoute } from '../lib/router';
import { resolveCurrent } from '../lib/current';
import type { Material, Recording, TalkStats } from '../lib/types';
import { clamp, fmtDateCN, fmtMsClock, fmtSpeak, todayStr, uid } from '../lib/utils';

const STALL_MS = 3000; // 跟我读：超过 3 秒没声音算一次长停顿

export default function Shadow() {
  const { query } = useRoute();
  const idParam = query.get('m') ?? '';
  const [material, setMaterial] = useState<Material | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'done' | 'plain'>('idle');
  const [paused, setPaused] = useState(false);
  const [pos, setPos] = useState(0);
  const [result, setResult] = useState<{ stats: TalkStats; ms: number; blob: Blob } | null>(null);
  const [previous, setPrevious] = useState<Recording | null>(null);
  const [shadowTotal, setShadowTotal] = useState(0);
  const [saving, setSaving] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const releaseVideo = useRef<(() => void) | null>(null);
  const startedAtRef = useRef(0);
  const savedRef = useRef(false);
  const src = useObjectUrl(material?.blob ?? null);
  const curUrl = useObjectUrl(result?.blob ?? null);
  const prevUrl = useObjectUrl(previous?.blob ?? null);
  const deck = useAudioDeck();
  useWakeLock(true);

  const maxMs = Math.max(3 * 60 * 1000, (material?.duration ?? 0) * 1000 + 2 * 60 * 1000);
  const playing = deck.currentId === 'cur';

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await getMaterials();
      if (!alive) return;
      const m = list.find((x) => x.id === idParam) ?? resolveCurrent(list).material;
      setMaterial(m);
      setLoaded(true);
      if (!m) return;
      const recs = await getRecordings();
      if (!alive) return;
      const mine = recs.filter((r) => r.kind === 'shadow' && r.materialId === m.id);
      setShadowTotal(mine.length);
      setPrevious(mine[mine.length - 1] ?? null);
    })();
    return () => {
      alive = false;
    };
  }, [idParam]);

  const saveTake = async (t: Take | null, reason?: string) => {
    if (savedRef.current) return;
    if (!t) {
      setPhase('idle');
      toast(reason === 'hidden' ? '屏幕熄了，这次没录下来，再试一次' : '这次没录到声音，检查一下麦克风');
      return;
    }
    savedRef.current = true;
    videoRef.current?.pause();
    const stats = computeTalkStats(t.samples, { stallMs: STALL_MS });
    setResult({ stats, ms: t.durationMs, blob: t.blob });
    setShadowTotal((n) => n + 1);
    setPhase('done');
    if (!material) return;
    setSaving(true);
    try {
      const rec: Recording = {
        id: uid(),
        date: todayStr(),
        materialId: material.id,
        kind: 'shadow',
        label: `跟我读 · ${material.episode || material.title}`,
        blob: t.blob,
        mimeType: t.mimeType,
        ext: t.ext,
        durationMs: t.durationMs,
        refDurationMs: Math.round((material.duration || 0) * 1000) || null,
        stats,
        sessionId: `${todayStr()}-${material.id}`,
        createdAt: Date.now(),
      };
      await dbPut('recordings', rec);
      await markPractice({
        materialId: material.id,
        episode: material.episode,
        feature: 'shadow',
        startedAt: startedAtRef.current,
      });
      clearResume();
    } catch {
      toast('录音保存失败，检查一下存储空间');
    } finally {
      setSaving(false);
    }
  };

  const rec = useRecorder({
    maxMs,
    stallMs: STALL_MS,
    onAutoStop: (t, reason) => {
      void saveTake(t, reason);
    },
  });

  // 视频放完就自动收尾
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onTime = () => setPos(v.currentTime);
    const onEnded = () => {
      if (rec.status === 'recording') void finish();
    };
    v.addEventListener('timeupdate', onTime);
    v.addEventListener('ended', onEnded);
    return () => {
      v.removeEventListener('timeupdate', onTime);
      v.removeEventListener('ended', onEnded);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, rec.status, phase]);

  // 视频原声也走同一套单一播放器：它一开口就顶掉别的回放，反过来点回放也会把它停下
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const onPlay = () => {
      releaseVideo.current?.();
      releaseVideo.current = claimAudio(() => v.pause());
    };
    const onPause = () => {
      releaseVideo.current?.();
      releaseVideo.current = null;
    };
    v.addEventListener('play', onPlay);
    v.addEventListener('pause', onPause);
    return () => {
      v.removeEventListener('play', onPlay);
      v.removeEventListener('pause', onPause);
      releaseVideo.current?.();
      releaseVideo.current = null;
    };
  }, [src]);

  const begin = async () => {
    const v = videoRef.current;
    if (!v || !material) return;
    savedRef.current = false;
    setResult(null);
    setPos(0);
    startedAtRef.current = Date.now();
    // 先起播（在点击手势里直接调用，iOS 才允许带声音播放），再开麦
    try {
      v.currentTime = 0;
    } catch {
      // 有些格式起播前不能 seek，忽略
    }
    void v.play().catch(() => {});
    const ok = await rec.start();
    if (!ok) {
      v.pause();
      return;
    }
    saveResume(material.id, 'shadow');
    setPaused(false);
    setPhase('recording');
  };

  const finish = async () => {
    const t = await rec.stop();
    await saveTake(t);
  };

  const togglePause = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      rec.markPaused(false);
      setPaused(false);
      void v.play().catch(() => {});
    } else {
      v.pause();
      rec.markPaused(true);
      setPaused(true);
    }
  };

  const restart = () => {
    if (!window.confirm('重来会丢掉刚才这一段录音，从开头重新跟一遍。继续？')) return;
    videoRef.current?.pause();
    void rec.cancel().then(() => {
      setResult(null);
      setPhase('idle');
      setPaused(false);
      setPos(0);
      savedRef.current = false;
    });
  };

  const playPlain = () => {
    setPhase('plain');
    const v = videoRef.current;
    if (v) void v.play().catch(() => {});
  };


  if (!loaded) {
    return (
      <div>
        <TopBar title="跟我读" />
        <Page>
          <div className="card muted">正在读取…</div>
        </Page>
      </div>
    );
  }

  if (!material) {
    return (
      <div>
        <TopBar title="跟我读" />
        <Page>
          <div className="card">
            <div className="h2">还没有素材</div>
            <p className="lead" style={{ marginTop: 8 }}>
              先导入一集英文动画，整集导入就行，不用切句子。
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

  if (material.blob.size === 0) {
    return (
      <div>
        <TopBar title="跟我读" />
        <Page>
          <div className="card">
            <div className="h2">视频还没补齐</div>
            <p className="lead" style={{ marginTop: 8 }}>
              备份恢复后视频文件不会跟着回来。让家长去素材库点「补齐」，重新选一次视频就能继续。
            </p>
            <button className="btn btn-primary btn-block" style={{ marginTop: 14 }} onClick={() => go('library')}>
              <IconFolder size={20} />
              去素材库补齐视频
            </button>
          </div>
        </Page>
      </div>
    );
  }

  const recordTime = material.duration > 0 ? pos / material.duration : 0;

  return (
    <div>
      <TopBar title="跟我读" />
      <Page>
        <div style={{ padding: '2px 2px 0' }}>
          <div className="muted">
            {material.episode} · {material.title}
          </div>
          {phase !== 'done' && (
            <div className="soft-pill" style={{ marginTop: 10 }}>
              <IconHeadphones size={16} />
              戴耳机，录得更干净
            </div>
          )}
        </div>

        {phase !== 'done' && (
          <>
            <div className="video-wrap framed" style={{ marginTop: 14 }}>
              <video ref={videoRef} src={src ?? undefined} playsInline preload="auto" controls={phase === 'plain'} />
            </div>
            <div className="meter" style={{ marginTop: 10 }}>
              <i style={{ width: `${clamp(recordTime * 100, 0, 100)}%` }} />
            </div>
            <div className="row-between" style={{ marginTop: 6 }}>
              <div className="tiny mono">
                {fmtMsClock(pos * 1000)} / {material.duration > 0 ? fmtMsClock(material.duration * 1000) : '—'}
              </div>
              <div className="tiny">整集一起放，一起录</div>
            </div>
          </>
        )}

        {phase === 'idle' && (
          <div className="rec-stage">
            <button className="rec-circle" onClick={() => void begin()} aria-label="开始跟我读">
              <IconMic size={44} />
            </button>
            <div className="muted">点一下开始，整集播放的同时录一条</div>
            <button className="btn btn-quiet" onClick={playPlain}>
              麦克风用不了？只放视频
            </button>
          </div>
        )}

        {phase === 'plain' && (
          <div style={{ marginTop: 16 }}>
            <div className="banner banner-plain">这次只放视频、不录音，也不记录状态。想留下声音就点下面重来。</div>
            <button className="btn btn-primary btn-block" style={{ marginTop: 12 }} onClick={() => setPhase('idle')}>
              回到跟我读
            </button>
          </div>
        )}

        {phase === 'recording' && (
          <div className="rec-stage">
            <div className="rec-status">
              <span className="dot" />
              {paused ? '已暂停' : '正在录'}
            </div>
            <div className="rec-timer">{fmtMsClock(rec.elapsedMs)}</div>
            <div className="tiny">
              有效开口 {fmtSpeak(rec.liveStats.speakMs / 1000)} · 长停顿 {rec.liveStats.longPauses} 次
            </div>
            <button
              className="rec-circle"
              style={{ marginTop: 6 }}
              onClick={togglePause}
              aria-label={paused ? '继续' : '暂停'}
            >
              {paused ? <IconPlay size={40} /> : <IconPause size={40} />}
            </button>
            <button className="btn btn-sm btn-ghost" onClick={restart}>
              重来
            </button>
            <button
              className="btn btn-primary btn-block"
              style={{ marginTop: 14, minHeight: 64, fontSize: 19 }}
              onClick={() => void finish()}
            >
              跟我读结束，存下来
            </button>
            <div className="tiny">整集在放，跟着说就行</div>
          </div>
        )}

        {rec.error && (
          <div className="banner banner-yellow" style={{ marginTop: 10 }}>
            {rec.error}
          </div>
        )}

        {phase === 'done' && result && (
          <>
            <div className="card" style={{ marginTop: 18, padding: 24 }}>
              <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: '-0.01em' }}>存好了</div>
              <div className="muted" style={{ marginTop: 6 }}>
                第 {shadowTotal} 条 · 可以回放
              </div>

              <div className="stat-cards">
                <div className="stat-card">
                  <div className="k">开口时长</div>
                  <div className="v">{fmtSpeak(result.stats.speakMs / 1000)}</div>
                </div>
                <div className="stat-card">
                  <div className="k">长停顿</div>
                  <div className="v">{result.stats.longPauses} 次</div>
                </div>
                <div className="stat-card">
                  <div className="k">音量</div>
                  <div className={`v${result.stats.quiet ? ' warn' : ''}`}>{result.stats.quiet ? '偏小' : '正常'}</div>
                </div>
              </div>

              <p className="muted" style={{ marginTop: 16 }}>
                没有分数。只记你说了多久、停了几次。
              </p>
              <div className="tiny" style={{ marginTop: 10 }}>
                已存 {shadowTotal} 条{saving ? ' · 正在存档…' : ''}
              </div>

              <button
                className="btn btn-primary btn-block"
                style={{ marginTop: 14, minHeight: 64, fontSize: 19 }}
                disabled={!curUrl}
                onClick={() => {
                  if (playing) deck.stop();
                  else if (curUrl) deck.play('cur', curUrl);
                }}
              >
                {playing ? '暂停播放' : <><IconPlay size={20} />回放听听</>}
              </button>
              <button
                className="btn btn-ghost btn-block"
                style={{ marginTop: 10 }}
                onClick={() => {
                  deck.stop();
                  void rec.cancel().then(() => {
                    setResult(null);
                    setPhase('idle');
                    setPos(0);
                    savedRef.current = false;
                  });
                }}
              >
                再录一遍
              </button>
            </div>

            {previous && prevUrl && curUrl && (
              <div className="card" style={{ marginTop: 14 }}>
                <div className="row-between">
                  <div className="h3">跟上一次并排听</div>
                  <div className="tiny">{fmtDateCN(previous.date)}</div>
                </div>
                <div className="grid-2" style={{ marginTop: 12 }}>
                  <button className="btn btn-ghost btn-stack" onClick={() => deck.play('prev', prevUrl)}>
                    上一次
                    <small>{fmtMsClock(previous.durationMs)}</small>
                  </button>
                  <button className="btn btn-ghost btn-stack" onClick={() => curUrl && deck.play('cur', curUrl)}>
                    这一次
                    <small>{fmtMsClock(result.ms)}</small>
                  </button>
                </div>
                <button
                  className="btn btn-ghost btn-block"
                  style={{ marginTop: 10 }}
                  onClick={() => {
                    deck.play('prev', prevUrl, () => deck.play('cur', curUrl));
                    toast('先放上一次，再放这一次');
                  }}
                >
                  依次播放 A → B
                </button>
              </div>
            )}
          </>
        )}

        {phase !== 'done' && (
          <div style={{ marginTop: 14, textAlign: 'center' }}>
          </div>
        )}

        <p className="tiny" style={{ marginTop: 10, textAlign: 'center' }}>
          录音只存在这台设备 · 不打分、不排名 · 仅限家庭自用
        </p>
      </Page>
    </div>
  );
}
