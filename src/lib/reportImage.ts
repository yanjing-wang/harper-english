// 把本周报告画成一张 PNG（纯 Canvas，不依赖后端与第三方库）
// 约定：图里不出现孩子姓名，页脚只标"哈珀英语"
export interface ReportImageDay {
  label: string; // 周一…周日
  text: string; // 达标 / 讲了 / 跟我读 / 空
  kind: 'pass' | 'soft' | 'none';
}

export interface ReportImageVersion {
  key: 'A' | 'B' | 'C';
  title: string;
  ms: number | null;
  count: number;
}

export interface ReportImageData {
  weekStart: string;
  weekEnd: string;
  passDays: number;
  practiceDays: number;
  streak: number;
  recordings: number;
  speakSeconds: number;
  days: ReportImageDay[];
  versions: ReportImageVersion[];
  praise: string;
  plan: { days: number[]; time: string } | null;
}

const W = 1080;
const PAD = 72;
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Microsoft YaHei", sans-serif';

const C = {
  bg: '#FAF6EE',
  card: '#FFFDF8',
  ink: '#2F3A33',
  ink2: '#55645B',
  muted: '#8B9A90',
  line: '#ECE4D5',
  green: '#5F9E78',
  greenDeep: '#3F7A5A',
  greenSoft: '#E7F1E8',
  yellow: '#F2C14E',
  yellowDeep: '#8A6A15',
  yellowSoft: '#FCF2D8',
};

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function setFont(ctx: CanvasRenderingContext2D, size: number, weight = 400): void {
  ctx.font = `${weight} ${size}px ${FONT}`;
}

/** 中英混排按"词 / 单字"切，避免在英文单词中间断行 */
function tokenize(text: string): string[] {
  return text.match(/[A-Za-z0-9'’.,!?%:;()\-]+|\s+|[\s\S]/g) ?? [];
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, size: number, weight = 400): string[] {
  setFont(ctx, size, weight);
  const lines: string[] = [];
  let line = '';
  for (const token of tokenize(text)) {
    const next = line + token;
    if (ctx.measureText(next).width > maxWidth && line.trim() !== '') {
      lines.push(line.trimEnd());
      line = token.trimStart();
    } else {
      line = next;
    }
  }
  if (line.trim() !== '') lines.push(line.trimEnd());
  return lines;
}

const fmtClock = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const fmtSpeak = (sec: number): string => {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} 秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  return rest === 0 ? `${m} 分钟` : `${m} 分 ${rest} 秒`;
};

const WEEK_CN = ['日', '一', '二', '三', '四', '五', '六'];
const cnDate = (iso: string): string => {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}月${d}日`;
};

export async function renderReportImage(data: ReportImageData): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('这台设备的浏览器不支持画布');
  canvas.width = W;
  canvas.height = 2600; // 先按足够高画，最后按实际内容裁切

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, canvas.height);

  let y = 84;

  // 标题
  ctx.fillStyle = C.ink;
  setFont(ctx, 50, 700);
  ctx.textAlign = 'left';
  ctx.fillText('本周练习报告', PAD, y + 44);
  ctx.fillStyle = C.muted;
  setFont(ctx, 24, 400);
  ctx.fillText(`${cnDate(data.weekStart)} — ${cnDate(data.weekEnd)}`, PAD, y + 88);

  // 右上角小标
  const tag = `达标 ${data.passDays} 天`;
  setFont(ctx, 24, 600);
  const tagW = ctx.measureText(tag).width + 40;
  ctx.fillStyle = C.greenSoft;
  roundRect(ctx, W - PAD - tagW, y + 16, tagW, 52, 26);
  ctx.fill();
  ctx.fillStyle = C.greenDeep;
  ctx.textAlign = 'center';
  ctx.fillText(tag, W - PAD - tagW / 2, y + 50);
  ctx.textAlign = 'left';

  y += 132;

  // 数字卡
  const statH = 208;
  ctx.fillStyle = C.card;
  roundRect(ctx, PAD, y, W - PAD * 2, statH, 28);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.stroke();

  const cols = [
    { n: String(data.passDays), label: '达标天数', color: C.greenDeep },
    { n: String(data.practiceDays), label: '坐下来练', color: C.ink },
    { n: String(data.streak), label: '连续天数', color: C.yellowDeep },
  ];
  const colW = (W - PAD * 2) / 3;
  cols.forEach((col, i) => {
    const cx = PAD + colW * i + colW / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = col.color;
    setFont(ctx, 64, 700);
    ctx.fillText(col.n, cx, y + 92);
    ctx.fillStyle = C.muted;
    setFont(ctx, 22, 400);
    ctx.fillText(col.label, cx, y + 134);
  });
  ctx.textAlign = 'left';
  ctx.fillStyle = C.muted;
  setFont(ctx, 21, 400);
  ctx.fillText(`本周 ${data.recordings} 条录音 · 累计开口 ${fmtSpeak(data.speakSeconds)}`, PAD + 32, y + statH - 26);

  y += statH + 24;

  // 本周七天
  const weekH = 216;
  ctx.fillStyle = C.card;
  roundRect(ctx, PAD, y, W - PAD * 2, weekH, 28);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.stroke();

  const cellGap = 10;
  const cellW = (W - PAD * 2 - 64 - cellGap * 6) / 7;
  data.days.forEach((day, i) => {
    const cx = PAD + 32 + i * (cellW + cellGap);
    ctx.textAlign = 'center';
    ctx.fillStyle = C.muted;
    setFont(ctx, 20, 500);
    ctx.fillText(day.label, cx + cellW / 2, y + 46);

    const fill = day.kind === 'pass' ? C.green : day.kind === 'soft' ? C.yellowSoft : '#F3EEE2';
    const textColor = day.kind === 'pass' ? '#FFFFFF' : day.kind === 'soft' ? C.yellowDeep : C.muted;
    ctx.fillStyle = fill;
    roundRect(ctx, cx, y + 64, cellW, 92, 18);
    ctx.fill();
    ctx.fillStyle = textColor;
    setFont(ctx, day.kind === 'pass' ? 22 : 20, 600);
    ctx.fillText(day.text || '·', cx + cellW / 2, y + 120);
  });
  ctx.textAlign = 'left';

  y += weekH + 24;

  // 三版录音
  const verH = 250;
  ctx.fillStyle = C.card;
  roundRect(ctx, PAD, y, W - PAD * 2, verH, 28);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.stroke();

  ctx.fillStyle = C.ink;
  setFont(ctx, 28, 700);
  ctx.fillText('三版录音对比', PAD + 32, y + 52);

  const boxW = (W - PAD * 2 - 64 - 24 * 2) / 3;
  data.versions.forEach((v, i) => {
    const bx = PAD + 32 + i * (boxW + 24);
    ctx.fillStyle = '#F5F0E4';
    roundRect(ctx, bx, y + 76, boxW, 138, 20);
    ctx.fill();

    ctx.fillStyle = C.greenSoft;
    roundRect(ctx, bx + 16, y + 92, 44, 34, 17);
    ctx.fill();
    ctx.fillStyle = C.greenDeep;
    setFont(ctx, 20, 700);
    ctx.textAlign = 'center';
    ctx.fillText(v.key, bx + 38, y + 116);
    ctx.textAlign = 'left';

    ctx.fillStyle = C.ink;
    setFont(ctx, 21, 600);
    ctx.fillText(v.title, bx + 70, y + 116);

    ctx.fillStyle = C.ink2;
    setFont(ctx, 26, 700);
    ctx.fillText(v.ms != null ? fmtClock(v.ms) : '—', bx + 16, y + 170);
    ctx.fillStyle = C.muted;
    setFont(ctx, 18, 400);
    ctx.fillText(v.count > 0 ? `${v.count} 条` : '暂无', bx + 16, y + 198);
  });

  y += verH + 24;

  // 夸奖
  const praiseLines = wrapText(ctx, data.praise, W - PAD * 2 - 64, 26, 400);
  const praiseH = 96 + praiseLines.length * 42;
  ctx.fillStyle = C.yellowSoft;
  roundRect(ctx, PAD, y, W - PAD * 2, praiseH, 28);
  ctx.fill();

  ctx.fillStyle = C.yellowDeep;
  setFont(ctx, 24, 700);
  ctx.fillText('夸一句具体的', PAD + 32, y + 52);

  ctx.fillStyle = '#4A432C';
  setFont(ctx, 26, 400);
  praiseLines.forEach((line, i) => {
    ctx.fillText(line, PAD + 32, y + 100 + i * 42);
  });

  y += praiseH + 24;

  // 下周约定
  const planH = 140;
  ctx.fillStyle = C.card;
  roundRect(ctx, PAD, y, W - PAD * 2, planH, 28);
  ctx.fill();
  ctx.strokeStyle = C.line;
  ctx.stroke();

  ctx.fillStyle = C.ink;
  setFont(ctx, 24, 700);
  ctx.fillText('下周时间', PAD + 32, y + 48);
  ctx.fillStyle = C.ink2;
  setFont(ctx, 24, 400);
  const planText =
    data.plan && data.plan.days.length > 0
      ? `${data.plan.days.map((d) => `周${WEEK_CN[d]}`).join('、')} ${data.plan.time} 开始 · 每次 13~16 分钟`
      : '还没定，周末挑几天写下来';
  ctx.fillText(planText, PAD + 32, y + 96);

  y += planH + 44;

  // 页脚（不带姓名，只标产品名）
  ctx.textAlign = 'center';
  ctx.fillStyle = C.muted;
  setFont(ctx, 20, 400);
  ctx.fillText('哈珀英语 · 仅限家庭自用 · 数据只存本机', W / 2, y + 12);
  ctx.textAlign = 'left';

  // 按实际内容裁切
  const finalH = Math.min(canvas.height, Math.ceil(y + 56));
  const out = document.createElement('canvas');
  out.width = W;
  out.height = finalH;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('这台设备的浏览器不支持画布');
  octx.fillStyle = C.bg;
  octx.fillRect(0, 0, W, finalH);
  octx.drawImage(canvas, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    out.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('导出图片失败'));
    }, 'image/png');
  });
}
