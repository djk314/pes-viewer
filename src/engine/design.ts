import type {
  Design,
  EmbroideryLayer,
  Pos2,
  Run,
  Stitch,
  VectorNode,
  VectorPath,
} from '../types/embroidery';

export const ACTUAL_SIZE_ZOOM = 96.0 / 254.0;
export const SVG_STITCH_STEP_PEC = 25.0; // 2.5 mm between needle penetrations
export const SVG_PX_TO_PEC = 2.6458333;

export const THREAD_MM = 0.35;
export const FLAT_MM = 0.32;
export const FLAT_FILL_MM = 0.62;
export const FLAT_MIN_PX = 1.5;

const FILL_CELL = 30.0;
const FILL_STEP = 4.0;
const FILL_MIN = 150.0;
const FILL_FULL = 400.0;

export function distPos(a: Pos2, b: Pos2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function lerpPos(a: Pos2, b: Pos2, t: number): Pos2 {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function computeFill(runs: Run[]): void {
  const dens = new Map<string, number>();
  for (const run of runs) {
    for (let i = 0; i + 1 < run.pts.length; i++) {
      const a = run.pts[i];
      const b = run.pts[i + 1];
      const len = distPos(a, b);
      const n = Math.max(1, Math.floor(len / FILL_STEP));
      const share = len / n;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const px = a.x + (b.x - a.x) * t;
        const py = a.y + (b.y - a.y) * t;
        const cx = Math.floor(px / FILL_CELL);
        const cy = Math.floor(py / FILL_CELL);
        const key = `${run.color}:${cx}:${cy}`;
        dens.set(key, (dens.get(key) ?? 0) + share);
      }
    }
  }
  for (const run of runs) {
    const fill: number[] = [];
    for (let i = 0; i + 1 < run.pts.length; i++) {
      const a = run.pts[i];
      const b = run.pts[i + 1];
      const mx = a.x + (b.x - a.x) * 0.5;
      const my = a.y + (b.y - a.y) * 0.5;
      const cx = Math.floor(mx / FILL_CELL);
      const cy = Math.floor(my / FILL_CELL);
      const d = dens.get(`${run.color}:${cx}:${cy}`) ?? 0;
      const val = Math.max(0, Math.min(1, (d - FILL_MIN) / (FILL_FULL - FILL_MIN)));
      fill.push(val);
    }
    run.fill = fill;
  }
}

export function buildDesign(stitches: Stitch[], palette: number[]): Design {
  const colorOf = (block: number): number => {
    if (block < palette.length) return palette[block];
    if (palette.length > 0) return palette[palette.length - 1];
    return 0;
  };

  const runs: Run[] = [];
  const jumps: [Pos2, Pos2][] = [];
  let cur: Pos2[] = [];
  let curBlock = 0;
  let prev: Pos2 | null = null;
  let minX = Number.MAX_VALUE;
  let minY = Number.MAX_VALUE;
  let maxX = -Number.MAX_VALUE;
  let maxY = -Number.MAX_VALUE;

  const flush = (block: number) => {
    if (cur.length >= 2) {
      runs.push({ color: colorOf(block), pts: cur, fill: [] });
      cur = [];
    } else {
      cur = [];
    }
  };

  let stitchCount = 0;
  for (const s of stitches) {
    const p: Pos2 = { x: s.x, y: s.y };
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;

    if (s.block !== curBlock) {
      flush(curBlock);
      curBlock = s.block;
    }
    if (s.kind === 'jump') {
      flush(curBlock);
      if (prev) {
        jumps.push([prev, p]);
      }
    } else {
      stitchCount++;
      if (cur.length === 0 && prev) {
        cur.push(prev);
      }
      cur.push(p);
    }
    prev = p;
  }
  flush(curBlock);
  computeFill(runs);

  if (stitches.length === 0) {
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = 1;
  }

  return {
    runs,
    jumps,
    min: { x: minX, y: minY },
    max: { x: maxX, y: maxY },
    stitchCount,
    colorBlocks: stitches.length > 0 ? stitches[stitches.length - 1].block + 1 : 0,
  };
}

export function flattenCubic(
  p0: Pos2,
  p1: Pos2,
  p2: Pos2,
  p3: Pos2,
  tol: number,
  out: Pos2[],
  depth = 0,
): void {
  const cx = p3.x - p0.x;
  const cy = p3.y - p0.y;
  const lenSq = cx * cx + cy * cy;
  let d1: number;
  let d2: number;
  if (lenSq > 1e-6) {
    const len = Math.sqrt(lenSq);
    d1 = Math.abs((p1.x - p0.x) * cy - (p1.y - p0.y) * cx) / len;
    d2 = Math.abs((p2.x - p0.x) * cy - (p2.y - p0.y) * cx) / len;
  } else {
    d1 = distPos(p1, p0);
    d2 = distPos(p2, p0);
  }

  if (Math.max(d1, d2) <= tol || depth >= 14) {
    out.push(p3);
    return;
  }

  const p01 = lerpPos(p0, p1, 0.5);
  const p12 = lerpPos(p1, p2, 0.5);
  const p23 = lerpPos(p2, p3, 0.5);
  const p012 = lerpPos(p01, p12, 0.5);
  const p123 = lerpPos(p12, p23, 0.5);
  const p0123 = lerpPos(p012, p123, 0.5);

  flattenCubic(p0, p01, p012, p0123, tol, out, depth + 1);
  flattenCubic(p0123, p123, p23, p3, tol, out, depth + 1);
}

export function sampleSegmentPolyline(n0: VectorNode, n1: VectorNode): Pos2[] {
  const poly: Pos2[] = [n0.pos];
  if (
    n0.handleOut.x === 0 &&
    n0.handleOut.y === 0 &&
    n1.handleIn.x === 0 &&
    n1.handleIn.y === 0
  ) {
    poly.push(n1.pos);
  } else {
    const p1 = { x: n0.pos.x + n0.handleOut.x, y: n0.pos.y + n0.handleOut.y };
    const p2 = { x: n1.pos.x + n1.handleIn.x, y: n1.pos.y + n1.handleIn.y };
    flattenCubic(n0.pos, p1, p2, n1.pos, 1.2, poly);
  }
  return poly;
}

export function sampleVectorPathsToStitches(paths: VectorPath[]): {
  stitches: Stitch[];
  palette: number[];
} {
  const stitches: Stitch[] = [];
  const palette: number[] = [];
  let lastColor: number | null = null;

  for (const vp of paths) {
    if (vp.nodes.length < 2) continue;
    if (lastColor !== vp.color) {
      palette.push(vp.color);
      lastColor = vp.color;
    }
    const block = Math.max(0, palette.length - 1);

    const fullPoly: Pos2[] = [];
    const segCount = vp.closed ? vp.nodes.length : vp.nodes.length - 1;
    for (let i = 0; i < segCount; i++) {
      const n0 = vp.nodes[i];
      const n1 = vp.nodes[(i + 1) % vp.nodes.length];
      const segPts = sampleSegmentPolyline(n0, n1);
      if (fullPoly.length === 0) {
        fullPoly.push(...segPts);
      } else {
        for (let k = 1; k < segPts.length; k++) {
          fullPoly.push(segPts[k]);
        }
      }
    }

    if (fullPoly.length < 2) continue;

    const first = fullPoly[0];
    stitches.push({
      x: Math.round(first.x),
      y: Math.round(first.y),
      kind: 'jump',
      block,
    });

    for (let i = 0; i + 1 < fullPoly.length; i++) {
      const a = fullPoly[i];
      const b = fullPoly[i + 1];
      const d = distPos(a, b);
      if (d < 0.2) continue;
      const steps = Math.max(1, Math.ceil(d / SVG_STITCH_STEP_PEC));
      for (let k = 1; k <= steps; k++) {
        const p = lerpPos(a, b, k / steps);
        stitches.push({
          x: Math.round(p.x),
          y: Math.round(p.y),
          kind: 'stitch',
          block,
        });
      }
    }
  }

  return { stitches, palette };
}

export function layerBaseSize(layer: EmbroideryLayer): Pos2 {
  return {
    x: Math.max(1, layer.design.max.x - layer.design.min.x),
    y: Math.max(1, layer.design.max.y - layer.design.min.y),
  };
}

export function layerTransformPoint(layer: EmbroideryLayer, p: Pos2): Pos2 {
  const base = layerBaseSize(layer);
  const scaledW = base.x * layer.scaleX;
  const scaledH = base.y * layer.scaleY;
  const localCenterX = scaledW * 0.5;
  const localCenterY = scaledH * 0.5;
  const centerX = layer.design.min.x + layer.offsetX + localCenterX;
  const centerY = layer.design.min.y + layer.offsetY + localCenterY;

  const localX = p.x - layer.design.min.x;
  const localY = p.y - layer.design.min.y;
  const scaledX = localX * layer.scaleX;
  const scaledY = localY * layer.scaleY;
  const centeredX = scaledX - localCenterX;
  const centeredY = scaledY - localCenterY;

  const rad = (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  return {
    x: centerX + (centeredX * cosR - centeredY * sinR),
    y: centerY + (centeredX * sinR + centeredY * cosR),
  };
}

export function layerInverseTransformPoint(layer: EmbroideryLayer, worldP: Pos2): Pos2 {
  const base = layerBaseSize(layer);
  const scaledW = base.x * layer.scaleX;
  const scaledH = base.y * layer.scaleY;
  const localCenterX = scaledW * 0.5;
  const localCenterY = scaledH * 0.5;
  const centerX = layer.design.min.x + layer.offsetX + localCenterX;
  const centerY = layer.design.min.y + layer.offsetY + localCenterY;

  const relX = worldP.x - centerX;
  const relY = worldP.y - centerY;
  const rad = (-layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const unrotX = relX * cosR - relY * sinR;
  const unrotY = relX * sinR + relY * cosR;
  const scaledX = unrotX + localCenterX;
  const scaledY = unrotY + localCenterY;
  return {
    x: layer.design.min.x + scaledX / Math.max(1e-4, layer.scaleX),
    y: layer.design.min.y + scaledY / Math.max(1e-4, layer.scaleY),
  };
}

export function layerScaledBounds(layer: EmbroideryLayer): { min: Pos2; max: Pos2 } {
  const base = layerBaseSize(layer);
  const scaledW = base.x * layer.scaleX;
  const scaledH = base.y * layer.scaleY;
  const localCenterX = scaledW * 0.5;
  const localCenterY = scaledH * 0.5;
  const centerX = layer.design.min.x + layer.offsetX + localCenterX;
  const centerY = layer.design.min.y + layer.offsetY + localCenterY;

  const rad = (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const halfW = scaledW * 0.5;
  const halfH = scaledH * 0.5;
  const corners: [number, number][] = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];

  let minX = Number.MAX_VALUE;
  let minY = Number.MAX_VALUE;
  let maxX = -Number.MAX_VALUE;
  let maxY = -Number.MAX_VALUE;
  for (const [cx, cy] of corners) {
    const px = centerX + (cx * cosR - cy * sinR);
    const py = centerY + (cx * sinR + cy * cosR);
    if (px < minX) minX = px;
    if (py < minY) minY = py;
    if (px > maxX) maxX = px;
    if (py > maxY) maxY = py;
  }
  return { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } };
}

export function layerContainsPesPoint(layer: EmbroideryLayer, pPes: Pos2): boolean {
  const base = layerBaseSize(layer);
  const localPt = layerInverseTransformPoint(layer, pPes);
  const lx = localPt.x - layer.design.min.x;
  const ly = localPt.y - layer.design.min.y;
  const pad = 15.0 / Math.max(0.1, layer.scaleX);
  return lx >= -pad && lx <= base.x + pad && ly >= -pad && ly <= base.y + pad;
}

export function ensureLayerVectorPaths(layer: EmbroideryLayer): EmbroideryLayer {
  if (layer.vectorPaths !== null) return layer;
  const paths: VectorPath[] = [];
  for (const run of layer.design.runs) {
    if (run.pts.length < 2) continue;
    paths.push({
      color: run.color,
      closed: false,
      nodes: run.pts.map((p) => ({
        pos: { ...p },
        handleIn: { x: 0, y: 0 },
        handleOut: { x: 0, y: 0 },
      })),
    });
  }
  return { ...layer, vectorPaths: paths };
}

export function rebuildLayerFromVectorPaths(layer: EmbroideryLayer): EmbroideryLayer {
  if (!layer.vectorPaths) return layer;
  const { stitches, palette } = sampleVectorPathsToStitches(layer.vectorPaths);
  if (stitches.length === 0) return layer;
  const oldMin = layer.design.min;
  const newDesign = buildDesign(stitches, palette);
  const deltaX = newDesign.min.x - oldMin.x;
  const deltaY = newDesign.min.y - oldMin.y;
  return {
    ...layer,
    offsetX: layer.offsetX + Math.round(deltaX * layer.scaleX),
    offsetY: layer.offsetY + Math.round(deltaY * layer.scaleY),
    stitches,
    palette,
    design: newDesign,
  };
}

export function layerTransformedStitches(
  layer: EmbroideryLayer,
  blockOffset: number,
  forceFirstJump: boolean,
): Stitch[] {
  const base = layerBaseSize(layer);
  const scaledW = base.x * layer.scaleX;
  const scaledH = base.y * layer.scaleY;
  const localCenterX = scaledW * 0.5;
  const localCenterY = scaledH * 0.5;
  const centerX = layer.design.min.x + layer.offsetX + localCenterX;
  const centerY = layer.design.min.y + layer.offsetY + localCenterY;

  const rad = (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  return layer.stitches.map((s, i) => {
    const lx = s.x - layer.design.min.x;
    const ly = s.y - layer.design.min.y;
    const sx = lx * layer.scaleX - localCenterX;
    const sy = ly * layer.scaleY - localCenterY;
    const rx = sx * cosR - sy * sinR;
    const ry = sx * sinR + sy * cosR;
    return {
      x: Math.round(centerX + rx),
      y: Math.round(centerY + ry),
      kind: i === 0 && forceFirstJump ? 'jump' : s.kind,
      block: blockOffset + s.block,
    };
  });
}

export function mergeLayersData(layers: EmbroideryLayer[]): {
  stitches: Stitch[];
  palette: number[];
} {
  const mergedStitches: Stitch[] = [];
  const mergedPalette: number[] = [];

  for (const layer of layers) {
    if (!layer.visible || layer.stitches.length === 0) continue;
    const baseBlock = mergedPalette.length;
    if (layer.palette.length === 0) {
      mergedPalette.push(20);
    } else {
      mergedPalette.push(...layer.palette);
    }
    const transformed = layerTransformedStitches(layer, baseBlock, mergedStitches.length > 0);
    mergedStitches.push(...transformed);
  }

  if (mergedStitches.length === 0) {
    throw new Error('No visible stitches to export');
  }
  if (mergedPalette.length > 255) {
    throw new Error('Maximum 255 color blocks exceeded');
  }
  return { stitches: mergedStitches, palette: mergedPalette };
}

export function makeLayerFromStitches(
  name: string,
  stitches: Stitch[],
  palette: number[],
  vectorPaths: VectorPath[] | null = null,
): EmbroideryLayer {
  const design = buildDesign(stitches, palette);
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
    name,
    stitches,
    palette,
    design,
    vectorPaths,
    offsetX: 0,
    offsetY: 0,
    scaleX: 1.0,
    scaleY: 1.0,
    rotation: 0.0,
    visible: true,
  };
}

export function layerFromPaths(name: string, vectorPaths: VectorPath[]): EmbroideryLayer {
  const { stitches, palette } = sampleVectorPathsToStitches(vectorPaths);
  if (stitches.length === 0) {
    throw new Error('no stitches generated from vector paths');
  }
  return makeLayerFromStitches(name, stitches, palette, vectorPaths);
}

export function combinedBounds(layers: EmbroideryLayer[]): { min: Pos2; max: Pos2 } | null {
  let minX = Number.MAX_VALUE;
  let minY = Number.MAX_VALUE;
  let maxX = -Number.MAX_VALUE;
  let maxY = -Number.MAX_VALUE;
  let any = false;

  for (const l of layers) {
    if (!l.visible) continue;
    const b = layerScaledBounds(l);
    minX = Math.min(minX, b.min.x);
    minY = Math.min(minY, b.min.y);
    maxX = Math.max(maxX, b.max.x);
    maxY = Math.max(maxY, b.max.y);
    any = true;
  }
  if (!any) {
    for (const l of layers) {
      const b = layerScaledBounds(l);
      minX = Math.min(minX, b.min.x);
      minY = Math.min(minY, b.min.y);
      maxX = Math.max(maxX, b.max.x);
      maxY = Math.max(maxY, b.max.y);
      any = true;
    }
  }
  return any ? { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } } : null;
}
