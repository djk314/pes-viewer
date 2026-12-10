import type { Pos2, VectorNode, VectorPath, VectorizeOptions } from '../types/embroidery';
import { nearestPecColor, threadRgb } from './palette';

export function defaultVectorizeOptions(): VectorizeOptions {
  return {
    maxColors: 6,
    workSize: 400,
    tolerance: 0.8,
    cornerDeg: 60.0,
    minArea: 12.0,
    dropLightBg: true,
    targetMm: 80.0,
  };
}

const DIRS: readonly [number, number][] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

function traceMask(mask: Uint8Array, w: number, h: number): [number, number][][] {
  const filled = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;

  const edges = new Map<string, [boolean, boolean, boolean, boolean]>();
  const keyOf = (x: number, y: number) => `${x},${y}`;
  const getOrInit = (x: number, y: number) => {
    const k = keyOf(x, y);
    let arr = edges.get(k);
    if (!arr) {
      arr = [false, false, false, false];
      edges.set(k, arr);
    }
    return arr;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue;
      if (!filled(x, y - 1)) getOrInit(x, y)[0] = true;
      if (!filled(x + 1, y)) getOrInit(x + 1, y)[1] = true;
      if (!filled(x, y + 1)) getOrInit(x + 1, y + 1)[2] = true;
      if (!filled(x - 1, y)) getOrInit(x, y + 1)[3] = true;
    }
  }

  const keys: [number, number][] = [];
  for (const k of edges.keys()) {
    const [xs, ys] = k.split(',');
    keys.push([Number(xs), Number(ys)]);
  }
  keys.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : a[1] - b[1]));

  const loops: [number, number][][] = [];
  for (const start of keys) {
    for (let d = 0; d < 4; d++) {
      const startEdge = edges.get(keyOf(start[0], start[1]));
      if (!startEdge || !startEdge[d]) continue;

      let vx = start[0];
      let vy = start[1];
      let dir = d;
      let prevDir: number | null = null;
      const pts: [number, number][] = [];

      while (true) {
        const curEdge = edges.get(keyOf(vx, vy));
        if (curEdge) curEdge[dir] = false;
        if (prevDir !== dir) {
          pts.push([vx, vy]);
        }
        const nvx = vx + DIRS[dir][0];
        const nvy = vy + DIRS[dir][1];
        if (nvx === start[0] && nvy === start[1]) break;

        const nextEdge = edges.get(keyOf(nvx, nvy));
        const candidates = [(dir + 1) % 4, dir, (dir + 3) % 4];
        const nextDir = candidates.find((nd) => nextEdge && nextEdge[nd]);
        if (nextDir === undefined) break;
        prevDir = dir;
        vx = nvx;
        vy = nvy;
        dir = nextDir;
      }

      if (pts.length >= 3) {
        loops.push(pts);
      }
    }
  }
  return loops;
}

function polygonArea(p: [number, number][]): number {
  const n = p.length;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % n];
    s += x0 * y1 - x1 * y0;
  }
  return s * 0.5;
}

function cutCorners(poly: Pos2[], maxCut: number): Pos2[] {
  const n = poly.length;
  if (n < 3) return poly.slice();
  const out: Pos2[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % n];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy);
    if (l < 1e-6) continue;
    const ux = dx / l;
    const uy = dy / l;
    const k = Math.min(l * 0.25, maxCut);
    out.push({ x: a.x + ux * k, y: a.y + uy * k });
    out.push({ x: b.x - ux * k, y: b.y - uy * k });
  }
  return out;
}

function segDistPos(p: Pos2, a: Pos2, b: Pos2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const l2 = abx * abx + aby * aby;
  if (l2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / l2));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
}

function simplifyClosed(pts: Pos2[], tol: number): Pos2[] {
  const n = pts.length;
  if (n <= 4) return pts.slice();
  let far = 0;
  let fd = -1.0;
  for (let i = 1; i < n; i++) {
    const d = Math.hypot(pts[i].x - pts[0].x, pts[i].y - pts[0].y);
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[far] = 1;
  const stack: [number, number][] = [
    [0, far],
    [far, n],
  ];
  while (stack.length > 0) {
    const [lo, hi] = stack.pop()!;
    if (hi <= lo + 1) continue;
    const a = pts[lo % n];
    const b = pts[hi % n];
    let md = -1.0;
    let mi = lo;
    for (let i = lo + 1; i < hi; i++) {
      const d = segDistPos(pts[i % n], a, b);
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (md > tol) {
      keep[mi % n] = 1;
      stack.push([lo, mi]);
      stack.push([mi, hi]);
    }
  }
  const out: Pos2[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function fitNodes(poly: Pos2[], cornerDeg: number, scale: number): VectorNode[] {
  const n = poly.length;
  const nodes: VectorNode[] = [];
  for (let i = 0; i < n; i++) {
    const prev = poly[(i + n - 1) % n];
    const cur = poly[i];
    const next = poly[(i + 1) % n];
    const v1x = cur.x - prev.x;
    const v1y = cur.y - prev.y;
    const v2x = next.x - cur.x;
    const v2y = next.y - cur.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);

    let hinX = 0;
    let hinY = 0;
    let houtX = 0;
    let houtY = 0;
    if (l1 > 1e-6 && l2 > 1e-6) {
      const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
      const turn = (Math.acos(cos) * 180) / Math.PI;
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const tLen = Math.hypot(tx, ty);
      if (turn <= cornerDeg && tLen > 1e-6) {
        const ux = tx / tLen;
        const uy = ty / tLen;
        houtX = ux * (l2 / 3.0);
        houtY = uy * (l2 / 3.0);
        hinX = -ux * (l1 / 3.0);
        hinY = -uy * (l1 / 3.0);
      }
    }
    nodes.push({
      pos: { x: cur.x * scale, y: cur.y * scale },
      handleIn: { x: hinX * scale, y: hinY * scale },
      handleOut: { x: houtX * scale, y: houtY * scale },
    });
  }
  return nodes;
}

export function vectorizeImageData(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  opt: VectorizeOptions,
): VectorPath[] {
  if (w === 0 || h === 0) throw new Error('empty image');

  const cache = new Map<number, number>();
  const labels = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    const a = data[i * 4 + 3];
    if (a < 128 || (opt.dropLightBg && r >= 235 && g >= 235 && b >= 235)) {
      continue;
    }
    const key = (r << 16) | (g << 8) | b;
    let col = cache.get(key);
    if (col === undefined) {
      col = nearestPecColor(r, g, b);
      cache.set(key, col);
    }
    labels[i] = col;
  }

  const counts = new Int32Array(256);
  for (let i = 0; i < labels.length; i++) {
    counts[labels[i]]++;
  }
  const used: number[] = [];
  for (let c = 1; c <= 255; c++) {
    if (counts[c] > 0) used.push(c);
  }
  if (used.length === 0) {
    throw new Error('no visible pixels found (is the image blank or all white?)');
  }
  used.sort((a, b) => counts[b] - counts[a]);
  const kept = used.slice(0, Math.max(1, opt.maxColors));
  const keptSet = new Set(kept);

  const remap = new Uint8Array(256);
  for (const c of used) {
    if (keptSet.has(c)) {
      remap[c] = c;
    } else {
      const rgb = threadRgb(c);
      let bestK = kept[0];
      let bestDist = Number.MAX_SAFE_INTEGER;
      for (const k of kept) {
        const q = threadRgb(k);
        const dist =
          (rgb[0] - q[0]) ** 2 + (rgb[1] - q[1]) ** 2 + (rgb[2] - q[2]) ** 2;
        if (dist < bestDist) {
          bestDist = dist;
          bestK = k;
        }
      }
      remap[c] = bestK;
    }
  }
  for (let i = 0; i < labels.length; i++) {
    labels[i] = remap[labels[i]];
  }

  const scale = (Math.max(1.0, opt.targetMm) * 10.0) / Math.max(w, h);
  const colorTotals = new Map<number, number>();
  for (const k of kept) colorTotals.set(k, 0);
  for (let i = 0; i < labels.length; i++) {
    const l = labels[i];
    if (l > 0) colorTotals.set(l, (colorTotals.get(l) ?? 0) + 1);
  }
  const order = kept.slice().sort((a, b) => (colorTotals.get(b) ?? 0) - (colorTotals.get(a) ?? 0));

  const out: VectorPath[] = [];
  for (const color of order) {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < labels.length; i++) {
      if (labels[i] === color) mask[i] = 1;
    }
    for (const poly of traceMask(mask, w, h)) {
      if (Math.abs(polygonArea(poly)) < opt.minArea) continue;
      const pts: Pos2[] = poly.map(([x, y]) => ({ x, y }));
      const smooth = cutCorners(cutCorners(pts, 1.0), 1.0);
      const simple = simplifyClosed(smooth, Math.max(0.05, opt.tolerance));
      if (simple.length < 3) continue;
      const nodes = fitNodes(simple, opt.cornerDeg, scale);
      out.push({ color, nodes, closed: true });
    }
  }

  if (out.length === 0) {
    throw new Error('nothing left after tracing; lower the minimum area');
  }
  return out;
}

export async function decodePngBytesToImageData(
  bytes: Uint8Array,
  workSize: number,
): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const blob = new Blob([bytes as BlobPart], { type: 'image/png' });
  const bitmap = await createImageBitmap(blob);
  const maxSide = Math.max(bitmap.width, bitmap.height);
  let nw = bitmap.width;
  let nh = bitmap.height;
  if (maxSide > workSize) {
    const s = workSize / maxSide;
    nw = Math.max(1, Math.round(bitmap.width * s));
    nh = Math.max(1, Math.round(bitmap.height * s));
  }
  const canvas = document.createElement('canvas');
  canvas.width = nw;
  canvas.height = nh;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('cannot create 2D canvas context');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(bitmap, 0, 0, nw, nh);
  bitmap.close();
  const imgData = ctx.getImageData(0, 0, nw, nh);
  return { data: imgData.data, width: nw, height: nh };
}

export async function vectorizePngBytes(
  bytes: Uint8Array,
  opt: VectorizeOptions,
): Promise<VectorPath[]> {
  const { data, width, height } = await decodePngBytesToImageData(bytes, opt.workSize);
  return vectorizeImageData(data, width, height, opt);
}
