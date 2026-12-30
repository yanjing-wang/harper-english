// 本地解析导图 PDF（pdf.js 打包在本地，不联网）：
// 抽文字层 → 按题号 1~8 拆组 → 问号句当问题，其余行当句首/关键词/示范候选
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { GENERIC_NODES } from './retell-script';
import type { RetellNode } from './types';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

export interface PdfParseResult {
  /** 每页渲染成图片，用作参考页（扫描件也能看） */
  pages: Blob[];
  /** 八组问答（不足的先用通用问法补上，确认页里可以改） */
  nodes: RetellNode[];
  /** 有没有抽出文字层 */
  hasText: boolean;
  /** 认出了几组 */
  found: number;
  pageCount: number;
}

const MAX_PAGES = 8;
const MAX_WIDTH = 1100;

function cleanLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** 一页的文字按 y 坐标还原成行 */
async function pageLines(page: Awaited<ReturnType<pdfjsLib.PDFDocumentProxy['getPage']>>): Promise<string[]> {
  const content = await page.getTextContent();
  const rows = new Map<number, string[]>();
  for (const item of content.items) {
    const it = item as { str?: string; transform?: number[] };
    if (!it.str || !it.transform) continue;
    const y = Math.round(it.transform[5] / 3) * 3;
    (rows.get(y) ?? rows.set(y, []).get(y)!).push(it.str);
  }
  return [...rows.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([, arr]) => cleanLine(arr.join(' ')))
    .filter(Boolean);
}

/** 八组候选：优先按题号拆，拆不出来就按问号句拆 */
function splitGroups(lines: string[]): string[][] {
  const numbered: { n: number; lines: string[] }[] = [];
  for (const line of lines) {
    const m = line.match(/^\s*(?:Q\s*)?([1-8])\s*[.、)．:：]\s*(.+)$/i);
    if (m) {
      numbered.push({ n: Number(m[1]), lines: [m[2].trim()] });
    } else if (numbered.length > 0) {
      numbered[numbered.length - 1].lines.push(line);
    }
  }
  if (numbered.length >= 2) {
    const out: string[][] = [];
    for (let n = 1; n <= 8; n += 1) {
      const hit = numbered.find((g) => g.n === n);
      if (hit) out.push(hit.lines);
    }
    return out;
  }
  // 兜底：每句带问号的当一组，往后收集到下一问之前
  const idx: number[] = [];
  lines.forEach((l, i) => {
    if (l.includes('?') && idx.length < 8) idx.push(i);
  });
  return idx.map((start, k) => lines.slice(start, k + 1 < idx.length ? idx[k + 1] : lines.length));
}

const STOP = new Set(['the', 'and', 'that', 'this', 'with', 'they', 'then', 'there', 'what', 'when', 'where', 'because', 'their', 'have']);

/** 尽量抽关键词：先找短行，再从句子里挑最后一个实词 */
function pickKeyword(cands: string[], starter: string, fallback: string): string {
  const short = cands
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.length <= 28 && s.split(/\s+/).length <= 4);
  if (short.length > 0) return short[0];
  const words = starter
    .replace(/…|\.\.\./g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'-]/g, ''))
    .filter((w) => w.length > 3 && !STOP.has(w.toLowerCase()));
  return words[words.length - 1] ?? fallback;
}

export async function parsePdfFile(file: Blob): Promise<PdfParseResult> {
  const data = new Uint8Array(await file.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data }).promise;
  const pageCount = doc.numPages;
  const pages: Blob[] = [];
  const allLines: string[] = [];

  for (let i = 1; i <= Math.min(pageCount, MAX_PAGES); i += 1) {
    const page = await doc.getPage(i);
    allLines.push(...(await pageLines(page)));
    // 参考页：渲染成约 1100px 宽的 JPEG，存在本机
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(2, MAX_WIDTH / base.width);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.85));
    if (blob) pages.push(blob);
    page.cleanup();
  }

  const textLen = allLines.join('').replace(/\s/g, '').length;
  const hasText = textLen >= 40;
  const groups = hasText ? splitGroups(allLines) : [];
  const found = groups.length;

  const nodes: RetellNode[] = [];
  for (let i = 0; i < 8; i += 1) {
    const group = groups[i];
    const fallback = GENERIC_NODES[i];
    if (!group || group.length === 0) {
      nodes.push({ ...fallback, key: fallback.key });
      continue;
    }
    const qLine = group.find((l) => l.includes('?')) ?? '';
    const others = group.filter((l) => l !== qLine);
    const starter = others[0] ?? '';
    const cands = others.slice(1);
    nodes.push({
      key: fallback.key,
      question: qLine || fallback.question,
      starter: starter || fallback.starter,
      keyword: pickKeyword(cands, starter, fallback.keyword),
      model: cands.length > 1 ? cands.slice(1).join(' ') : (cands[0] ?? ''),
    });
  }

  doc.destroy();
  return { pages, nodes, hasText, found, pageCount };
}
