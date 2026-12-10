import type { OptimizeOptions, OptimizeReport, Stitch } from '../types/embroidery';

export const HARD_MAX_STITCH_MM = 12.0;
export const PR680W_NEEDLES = 6;
const MAX_RUNS_FOR_REORDER = 2500;

export const PR680W_HOOPS: readonly [string, number, number][] = [
  ['60 x 40 mm', 60.0, 40.0],
  ['100 x 100 mm', 100.0, 100.0],
  ['180 x 130 mm', 180.0, 130.0],
  ['300 x 200 mm', 300.0, 200.0],
];

export function defaultOptimizeOptions(): OptimizeOptions {
  return {
    maxStitchMm: 6.0,
    minStitchMm: 0.3,
    toleranceMm: 0.1,
    joinGapMm: 1.5,
    reorder: true,
    mergeColors: false,
  };
}

export function reportSavedPercent(r: OptimizeReport): number {
  if (r.stitchesBefore === 0) return 0.0;
  return (100.0 * (r.stitchesBefore - r.stitchesAfter)) / r.stitchesBefore;
}

export function reportMinutesAt(r: OptimizeReport, spm: number): number {
  return r.stitchesAfter / Math.max(1.0, spm);
}

type P = [number, number];

interface OptRun {
  block: number;
  color: number;
  pts: P[];
  closed: boolean;
}

function dist(a: P, b: P): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function segDist(p: P, a: P, b: P): number {
  const abx = b[0] - a[0];
  const aby = b[1] - a[1];
  const l2 = abx * abx + aby * aby;
  if (l2 < 1e-9) return dist(p, a);
  const t = Math.max(0.0, Math.min(1.0, ((p[0] - a[0]) * abx + (p[1] - a[1]) * aby) / l2));
  return dist(p, [a[0] + abx * t, a[1] + aby * t]);
}

function extractRuns(stitches: Stitch[], palette: number[]): OptRun[] {
  const colorOf = (block: number): number => {
    if (block < palette.length) return palette[block];
    if (palette.length > 0) return palette[palette.length - 1];
    return 1;
  };
  const runs: OptRun[] = [];
  let cur: OptRun | null = null;
  for (const s of stitches) {
    const p: P = [s.x, s.y];
    const startsNew = s.kind === 'jump' || cur === null || cur.block !== s.block;
    if (startsNew) {
      if (cur !== null && cur.pts.length >= 2) {
        runs.push(cur);
      }
      cur = { block: s.block, color: colorOf(s.block), pts: [p], closed: false };
    } else if (cur !== null) {
      cur.pts.push(p);
    }
  }
  if (cur !== null && cur.pts.length >= 2) {
    runs.push(cur);
  }
  return runs;
}

function dropShort(pts: P[], min: number): P[] {
  const out: P[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (dist(out[out.length - 1], p) >= min) {
      out.push(p);
    }
  }
  const last = pts[pts.length - 1];
  const tail = out[out.length - 1];
  if (tail[0] !== last[0] || tail[1] !== last[1]) {
    if (out.length >= 2) {
      out[out.length - 1] = last;
    } else {
      out.push(last);
    }
  }
  return out;
}

function douglasPeucker(pts: P[], tol: number): P[] {
  const n = pts.length;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    if (b <= a + 1) continue;
    let md = -1.0;
    let mi = a;
    for (let i = a + 1; i < b; i++) {
      const d = segDist(pts[i], pts[a], pts[b]);
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (md > tol) {
      keep[mi] = 1;
      stack.push([a, mi]);
      stack.push([mi, b]);
    }
  }
  const out: P[] = [];
  for (let i = 0; i < n; i++) {
    if (keep[i]) out.push(pts[i]);
  }
  return out;
}

function splitLong(pts: P[], max: number): P[] {
  const out: P[] = [pts[0]];
  for (let i = 0; i + 1 < pts.length; i++) {
    const w0 = pts[i];
    const w1 = pts[i + 1];
    const d = dist(w0, w1);
    const n = Math.max(1, Math.ceil(d / max));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      const p: P = [
        Math.round(w0[0] + (w1[0] - w0[0]) * t),
        Math.round(w0[1] + (w1[1] - w0[1]) * t),
      ];
      const tail = out[out.length - 1];
      if (p[0] !== tail[0] || p[1] !== tail[1]) {
        out.push(p);
      }
    }
  }
  return out;
}

function cleanRun(r: OptRun, min: number, tol: number, max: number): void {
  const closed = r.pts.length >= 4 && dist(r.pts[0], r.pts[r.pts.length - 1]) < 2.0;
  const p1 = dropShort(r.pts, min);
  const p2 = douglasPeucker(p1, tol);
  r.pts = splitLong(p2, max);
  r.closed = closed && r.pts.length >= 4;
  if (r.closed) {
    r.pts[r.pts.length - 1] = [...r.pts[0]];
  }
}

function visitCost(r: OptRun, cur: P): [number, boolean, number] {
  if (r.closed) {
    const ring = r.pts.length - 1;
    const stride = Math.max(1, Math.floor(ring / 64));
    let bd = Number.MAX_VALUE;
    let bi = 0;
    for (let i = 0; i < ring; i += stride) {
      const d = dist(cur, r.pts[i]);
      if (d < bd) {
        bd = d;
        bi = i;
      }
    }
    return [bd, false, bi];
  } else {
    const ds = dist(cur, r.pts[0]);
    const de = dist(cur, r.pts[r.pts.length - 1]);
    if (de < ds) return [de, true, 0];
    return [ds, false, 0];
  }
}

function orient(r: OptRun, reversed: boolean, rotate: number): void {
  if (reversed) {
    r.pts.reverse();
  }
  if (r.closed && rotate > 0) {
    r.pts.pop();
    const head = r.pts.splice(0, rotate);
    r.pts.push(...head);
    r.pts.push([...r.pts[0]]);
  }
}

function nearestNeighbourOrder(runs: OptRun[], start: P): OptRun[] {
  const out: OptRun[] = [];
  let cur = start;
  while (runs.length > 0) {
    let bestD = Number.MAX_VALUE;
    let bestRev = false;
    let bestRot = 0;
    let bestIdx = 0;
    for (let i = 0; i < runs.length; i++) {
      const [d, rev, rot] = visitCost(runs[i], cur);
      if (d < bestD) {
        bestD = d;
        bestRev = rev;
        bestRot = rot;
        bestIdx = i;
      }
    }
    const lastIdx = runs.length - 1;
    const r = runs[bestIdx];
    runs[bestIdx] = runs[lastIdx];
    runs.pop();
    orient(r, bestRev, bestRot);
    cur = r.pts[r.pts.length - 1];
    out.push(r);
  }
  return out;
}

function counts(s: Stitch[]) {
  let stitches = 0;
  let jumps = 0;
  let blocks = 0;
  let travelMm = 0;
  let longestMm = 0;
  let minX = Number.MAX_VALUE;
  let minY = Number.MAX_VALUE;
  let maxX = -Number.MAX_VALUE;
  let maxY = -Number.MAX_VALUE;
  let prev: P | null = null;
  let lastBlock: number | null = null;

  for (const st of s) {
    const p: P = [st.x, st.y];
    minX = Math.min(minX, p[0]);
    minY = Math.min(minY, p[1]);
    maxX = Math.max(maxX, p[0]);
    maxY = Math.max(maxY, p[1]);
    if (lastBlock !== st.block) {
      blocks += 1;
      lastBlock = st.block;
    }
    if (st.kind === 'jump') {
      jumps += 1;
      if (prev) travelMm += dist(prev, p) / 10.0;
    } else {
      stitches += 1;
      if (prev) longestMm = Math.max(longestMm, dist(prev, p) / 10.0);
    }
    prev = p;
  }

  return { stitches, jumps, blocks, travelMm, longestMm, min: [minX, minY] as P, max: [maxX, maxY] as P };
}

export function fittingHoop(wMm: number, hMm: number): string | null {
  const long = Math.max(wMm, hMm);
  const short = Math.min(wMm, hMm);
  for (const [name, l, s] of PR680W_HOOPS) {
    if (long <= l && short <= s) return name;
  }
  return null;
}

export function optimize(
  stitches: Stitch[],
  palette: number[],
  o: OptimizeOptions,
): { stitches: Stitch[]; palette: number[]; report: OptimizeReport } {
  const before = counts(stitches);
  const distinctSet = new Set(palette);

  const report: OptimizeReport = {
    stitchesBefore: before.stitches,
    stitchesAfter: 0,
    jumpsBefore: before.jumps,
    jumpsAfter: 0,
    blocksBefore: before.blocks,
    blocksAfter: 0,
    distinctColors: distinctSet.size,
    travelBeforeMm: before.travelMm,
    travelAfterMm: 0,
    longestStitchMm: 0,
    widthMm: 0,
    heightMm: 0,
    hoop: null,
    reorderSkipped: false,
  };

  let runs = extractRuns(stitches, palette);
  if (runs.length === 0) {
    report.stitchesAfter = before.stitches;
    report.jumpsAfter = before.jumps;
    report.blocksAfter = before.blocks;
    report.travelAfterMm = before.travelMm;
    report.longestStitchMm = before.longestMm;
    report.widthMm = Math.max(0, before.max[0] - before.min[0]) / 10.0;
    report.heightMm = Math.max(0, before.max[1] - before.min[1]) / 10.0;
    report.hoop = fittingHoop(report.widthMm, report.heightMm);
    return { stitches: stitches.slice(), palette: palette.slice(), report };
  }

  const maxMm = Math.max(1.0, Math.min(HARD_MAX_STITCH_MM, o.maxStitchMm));
  const min = Math.max(0.0, o.minStitchMm) * 10.0;
  const tol = Math.max(0.0, o.toleranceMm) * 10.0;
  const max = maxMm * 10.0;
  const join = Math.max(0.0, Math.min(maxMm, o.joinGapMm)) * 10.0;

  for (const r of runs) {
    cleanRun(r, min, tol, max);
  }
  runs = runs.filter((r) => r.pts.length >= 2);
  if (runs.length === 0) {
    return { stitches: [], palette: [], report };
  }

  interface Group {
    key: number;
    color: number;
    runs: OptRun[];
  }
  const groups: Group[] = [];
  for (const r of runs) {
    const key = o.mergeColors ? r.color : r.block;
    const found = groups.find((g) => g.key === key);
    if (found) {
      found.runs.push(r);
    } else {
      groups.push({ key, color: r.color, runs: [r] });
    }
  }

  const totalRuns = groups.reduce((acc, g) => acc + g.runs.length, 0);
  const doReorder = o.reorder && totalRuns <= MAX_RUNS_FOR_REORDER;
  report.reorderSkipped = o.reorder && !doReorder;

  const out: Stitch[] = [];
  const newPalette: number[] = [];
  let cursor: P = groups[0].runs[0].pts[0];

  groups.forEach((g, gi) => {
    newPalette.push(g.color);
    const ordered = doReorder ? nearestNeighbourOrder(g.runs.slice(), cursor) : g.runs;
    let last: P | null = null;
    for (const run of ordered) {
      const first = run.pts[0];
      let skipFirst = false;
      let firstKind: 'stitch' | 'jump' = 'jump';
      if (last !== null) {
        const d = dist(last, first);
        if (d < Math.max(1.0, min)) {
          skipFirst = true;
        } else if (d <= join) {
          firstKind = 'stitch';
        }
      }
      for (let i = 0; i < run.pts.length; i++) {
        const p = run.pts[i];
        const kind = i === 0 ? firstKind : 'stitch';
        if (i === 0 && skipFirst) continue;
        if (kind === 'stitch' && out.length > 0) {
          const prev = out[out.length - 1];
          if (prev.x === Math.trunc(p[0]) && prev.y === Math.trunc(p[1])) continue;
        }
        out.push({
          x: Math.trunc(p[0]),
          y: Math.trunc(p[1]),
          kind,
          block: gi,
        });
      }
      last = run.pts[run.pts.length - 1];
    }
    if (last !== null) cursor = last;
  });

  const after = counts(out);
  report.stitchesAfter = after.stitches;
  report.jumpsAfter = after.jumps;
  report.blocksAfter = after.blocks;
  report.travelAfterMm = after.travelMm;
  report.longestStitchMm = after.longestMm;
  report.widthMm = Math.max(0, after.max[0] - after.min[0]) / 10.0;
  report.heightMm = Math.max(0, after.max[1] - after.min[1]) / 10.0;
  report.hoop = fittingHoop(report.widthMm, report.heightMm);
  return { stitches: out, palette: newPalette, report };
}
