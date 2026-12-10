import type {
  Design,
  EmbroideryLayer,
  NodeSelection,
  Pos2,
  ViewMode,
} from '../types/embroidery';
import {
  FLAT_FILL_MM,
  FLAT_MIN_PX,
  FLAT_MM,
  THREAD_MM,
  combinedBounds,
  layerBaseSize,
  layerTransformPoint,
  mergeLayersData,
  buildDesign,
  sampleSegmentPolyline,
} from './design';
import {
  darken,
  keepStitch,
  layerLine,
  threadLayers,
  threadRgb,
  type Rgb,
} from './palette';

export interface ViewportTransform {
  zoom: number;
  offset: Pos2;
  center: Pos2;
  dc: Pos2;
}

export function makeViewportTransform(
  width: number,
  height: number,
  dmin: Pos2,
  dmax: Pos2,
  zoom: number,
  offset: Pos2,
): ViewportTransform {
  return {
    zoom,
    offset,
    center: { x: width * 0.5, y: height * 0.5 },
    dc: {
      x: dmin.x + (dmax.x - dmin.x) * 0.5,
      y: dmin.y + (dmax.y - dmin.y) * 0.5,
    },
  };
}

export function toScreen(vt: ViewportTransform, p: Pos2): Pos2 {
  return {
    x: vt.center.x + vt.offset.x + (p.x - vt.dc.x) * vt.zoom,
    y: vt.center.y + vt.offset.y + (p.y - vt.dc.y) * vt.zoom,
  };
}

export function screenToPes(vt: ViewportTransform, s: Pos2): Pos2 {
  return {
    x: vt.dc.x + (s.x - vt.center.x - vt.offset.x) / vt.zoom,
    y: vt.dc.y + (s.y - vt.center.y - vt.offset.y) / vt.zoom,
  };
}

function rgbStr(c: Rgb, alpha = 255): string {
  if (alpha >= 255) return `rgb(${c[0]},${c[1]},${c[2]})`;
  return `rgba(${c[0]},${c[1]},${c[2]},${(alpha / 255).toFixed(3)})`;
}

export function getActiveTransformHandles(
  layer: EmbroideryLayer,
  vt: ViewportTransform,
): { corners: Pos2[]; resizeHandle: Pos2; rotateHandle: Pos2; topCenter: Pos2 } {
  const base = layerBaseSize(layer);
  const scaledW = base.x * layer.scaleX;
  const scaledH = base.y * layer.scaleY;
  const localCenterX = scaledW * 0.5;
  const localCenterY = scaledH * 0.5;
  const cPesX = layer.design.min.x + layer.offsetX + localCenterX;
  const cPesY = layer.design.min.y + layer.offsetY + localCenterY;

  const rad = (layer.rotation * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);
  const halfW = scaledW * 0.5;
  const halfH = scaledH * 0.5;

  const localCorners: [number, number][] = [
    [-halfW, -halfH],
    [halfW, -halfH],
    [halfW, halfH],
    [-halfW, halfH],
  ];
  const corners = localCorners.map(([cx, cy]) => {
    const rx = cx * cosR - cy * sinR;
    const ry = cx * sinR + cy * cosR;
    return toScreen(vt, { x: cPesX + rx, y: cPesY + ry });
  });

  const resizeHandle = corners[2];
  const topCenter = {
    x: (corners[0].x + corners[1].x) * 0.5,
    y: (corners[0].y + corners[1].y) * 0.5,
  };
  const rotDirX = -sinR;
  const rotDirY = cosR;
  const rotateHandle = {
    x: topCenter.x - rotDirX * 25.0,
    y: topCenter.y - rotDirY * 25.0,
  };
  return { corners, resizeHandle, rotateHandle, topCenter };
}

export interface RenderCanvasParams {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  layers: EmbroideryLayer[];
  activeLayerIdx: number | null;
  nodeEditMode: boolean;
  selectedNode: NodeSelection | null;
  bg: Rgb;
  mode: ViewMode;
  density: number;
  showJumps: boolean;
  zoom: number;
  offset: Pos2;
}

export function renderMainCanvas(params: RenderCanvasParams): void {
  const {
    ctx,
    width,
    height,
    layers,
    activeLayerIdx,
    nodeEditMode,
    selectedNode,
    bg,
    mode,
    density,
    showJumps,
    zoom,
    offset,
  } = params;

  ctx.fillStyle = rgbStr(bg);
  ctx.fillRect(0, 0, width, height);

  const bounds = combinedBounds(layers);
  if (!bounds) {
    ctx.fillStyle = '#808080';
    ctx.font = '18px ui-sans-serif, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      'Open a .pes, .svg, or .png file (Ctrl+O) or drop files here',
      width * 0.5,
      height * 0.5,
    );
    return;
  }

  const vt = makeViewportTransform(width, height, bounds.min, bounds.max, zoom, offset);
  const threadWidth = Math.max(1.0, THREAD_MM * 10.0 * zoom);
  const margin = threadWidth * 2.0 + 4.0;
  const isVisible = (a: Pos2, b: Pos2) =>
    Math.max(a.x, b.x) >= -margin &&
    Math.min(a.x, b.x) <= width + margin &&
    Math.max(a.y, b.y) >= -margin &&
    Math.min(a.y, b.y) <= height + margin;

  // Fabric weave in Embroidery mode
  if (mode === 'embroidery') {
    const sp = 6.0 * zoom;
    if (sp >= 5.0 && (width + height) / sp < 2000.0) {
      const o = toScreen(vt, bounds.min);
      let x = o.x + Math.floor((0 - o.x) / sp) * sp;
      ctx.strokeStyle = 'rgba(0,0,0,0.035)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      while (x <= width) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        x += sp;
      }
      ctx.stroke();

      let y = o.y + Math.floor((0 - o.y) / sp) * sp;
      ctx.strokeStyle = 'rgba(255,255,255,0.031)';
      ctx.beginPath();
      while (y <= height) {
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        y += sp;
      }
      ctx.stroke();
    }
  }

  // Render visible layers in Z-order
  for (let idx = 0; idx < layers.length; idx++) {
    const layer = layers[idx];
    if (!layer.visible) continue;
    const design = layer.design;

    if (showJumps && design.jumps.length > 0) {
      ctx.strokeStyle = 'rgba(160,160,160,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [ja, jb] of design.jumps) {
        const sa = toScreen(vt, layerTransformPoint(layer, ja));
        const sb = toScreen(vt, layerTransformPoint(layer, jb));
        ctx.moveTo(sa.x, sa.y);
        ctx.lineTo(sb.x, sb.y);
      }
      ctx.stroke();
    }

    if (mode === 'flat') {
      const wThin = Math.max(FLAT_MIN_PX, FLAT_MM * 10.0 * zoom);
      const wFill = Math.max(FLAT_MIN_PX, FLAT_FILL_MM * 10.0 * zoom);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const run of design.runs) {
        const color = rgbStr(threadRgb(run.color));
        ctx.strokeStyle = color;
        if (design.stitchCount <= 100_000) {
          for (let i = 0; i + 1 < run.pts.length; i++) {
            const a = toScreen(vt, layerTransformPoint(layer, run.pts[i]));
            const b = toScreen(vt, layerTransformPoint(layer, run.pts[i + 1]));
            if (!isVisible(a, b)) continue;
            const t = run.fill[i] ?? 0;
            ctx.lineWidth = wThin + (wFill - wThin) * t;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        } else {
          ctx.lineWidth = (wThin + wFill) * 0.5;
          ctx.beginPath();
          for (let i = 0; i < run.pts.length; i++) {
            const p = toScreen(vt, layerTransformPoint(layer, run.pts[i]));
            if (i === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
        }
      }
    } else {
      const segs: [Pos2, Pos2, number][] = [];
      for (let ri = 0; ri < design.runs.length; ri++) {
        const run = design.runs[ri];
        for (let i = 0; i + 1 < run.pts.length; i++) {
          if (!keepStitch(i, density)) continue;
          const a = toScreen(vt, layerTransformPoint(layer, run.pts[i]));
          const b = toScreen(vt, layerTransformPoint(layer, run.pts[i + 1]));
          if (isVisible(a, b)) segs.push([a, b, ri]);
        }
      }

      const rich = threadWidth >= 3.0 && segs.length <= 25_000;
      ctx.lineCap = 'round';
      if (rich) {
        const layerSets = design.runs.map((r) => threadLayers(threadRgb(r.color)));
        for (const [a, b, ri] of segs) {
          const base = threadRgb(design.runs[ri].color);
          const lset = layerSets[ri];
          for (const l of lset) {
            const line = layerLine(l, a.x, a.y, b.x, b.y, threadWidth);
            if (!line) continue;
            ctx.strokeStyle = rgbStr(l.color, l.alpha);
            ctx.lineWidth = Math.max(0.5, l.width * threadWidth);
            ctx.beginPath();
            ctx.moveTo(line[0], line[1]);
            ctx.lineTo(line[2], line[3]);
            ctx.stroke();
          }
          if (threadWidth >= 6.0) {
            ctx.fillStyle = rgbStr(darken(base, 0.3));
            const r = threadWidth * 0.14;
            ctx.beginPath();
            ctx.arc(a.x, a.y, r, 0, Math.PI * 2);
            ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.lineWidth = threadWidth;
        for (const [a, b, ri] of segs) {
          const base = threadRgb(design.runs[ri].color);
          ctx.strokeStyle = rgbStr(base);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    // Active layer editing overlay
    if (activeLayerIdx === idx) {
      if (nodeEditMode && layer.vectorPaths) {
        for (let pi = 0; pi < layer.vectorPaths.length; pi++) {
          const vp = layer.vectorPaths[pi];
          const segCount = vp.closed ? vp.nodes.length : Math.max(0, vp.nodes.length - 1);

          ctx.strokeStyle = 'rgba(0,180,255,0.63)';
          ctx.lineWidth = 1.2;
          for (let si = 0; si < segCount; si++) {
            const n0 = vp.nodes[si];
            const n1 = vp.nodes[(si + 1) % vp.nodes.length];
            const poly = sampleSegmentPolyline(n0, n1);
            ctx.beginPath();
            for (let k = 0; k < poly.length; k++) {
              const sp = toScreen(vt, layerTransformPoint(layer, poly[k]));
              if (k === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            }
            ctx.stroke();
          }

          for (let ni = 0; ni < vp.nodes.length; ni++) {
            const node = vp.nodes[ni];
            const isSel =
              selectedNode !== null &&
              selectedNode.pathIdx === pi &&
              selectedNode.nodeIdx === ni;
            const sPos = toScreen(vt, layerTransformPoint(layer, node.pos));

            if (isSel) {
              const drawHandle = (h: Pos2) => {
                if (h.x === 0 && h.y === 0) return;
                const hs = toScreen(
                  vt,
                  layerTransformPoint(layer, { x: node.pos.x + h.x, y: node.pos.y + h.y }),
                );
                ctx.strokeStyle = 'rgb(50,220,120)';
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(sPos.x, sPos.y);
                ctx.lineTo(hs.x, hs.y);
                ctx.stroke();

                ctx.fillStyle = 'rgb(50,220,120)';
                ctx.strokeStyle = '#ffffff';
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(hs.x, hs.y, 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              };
              drawHandle(node.handleIn);
              drawHandle(node.handleOut);
            }

            const sz = isSel ? 9.0 : 7.0;
            ctx.fillStyle = isSel ? 'rgb(255,190,40)' : 'rgb(40,160,255)';
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1;
            ctx.fillRect(sPos.x - sz * 0.5, sPos.y - sz * 0.5, sz, sz);
            ctx.strokeRect(sPos.x - sz * 0.5, sPos.y - sz * 0.5, sz, sz);
          }
        }
      } else if (!nodeEditMode) {
        const { corners, resizeHandle, rotateHandle, topCenter } = getActiveTransformHandles(
          layer,
          vt,
        );
        ctx.strokeStyle = 'rgba(60,160,255,0.75)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();
        ctx.stroke();

        // Resize handle (bottom-right)
        ctx.fillStyle = 'rgb(60,160,255)';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.fillRect(resizeHandle.x - 5, resizeHandle.y - 5, 10, 10);
        ctx.strokeRect(resizeHandle.x - 5, resizeHandle.y - 5, 10, 10);

        // Rotation handle (top center)
        ctx.strokeStyle = 'rgb(60,160,255)';
        ctx.beginPath();
        ctx.moveTo(topCenter.x, topCenter.y);
        ctx.lineTo(rotateHandle.x, rotateHandle.y);
        ctx.stroke();

        ctx.fillStyle = 'rgb(50,200,100)';
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(rotateHandle.x, rotateHandle.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
  }
}

export function renderPreviewDataUrl(
  design: Design,
  size: number,
  bg: Rgb = [215, 215, 220],
): string {
  const pad = size * 0.06;
  const dx = Math.max(1, design.max.x - design.min.x);
  const dy = Math.max(1, design.max.y - design.min.y);
  const avail = size - 2.0 * pad;
  const scale = Math.min(avail / dx, avail / dy);
  const ox = (size - dx * scale) * 0.5;
  const oy = (size - dy * scale) * 0.5;
  const thickness = Math.max(1.2, 2.5 * scale);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = rgbStr(bg);
  ctx.fillRect(0, 0, size, size);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = thickness;

  for (const run of design.runs) {
    if (run.pts.length < 2) continue;
    ctx.strokeStyle = rgbStr(threadRgb(run.color));
    ctx.beginPath();
    for (let i = 0; i < run.pts.length; i++) {
      const px = (run.pts[i].x - design.min.x) * scale + ox;
      const py = (run.pts[i].y - design.min.y) * scale + oy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}

export async function exportPngBlob(
  layers: EmbroideryLayer[],
  scale: number,
  bg: Rgb,
  flat: boolean,
  density: number,
): Promise<Blob> {
  const { stitches, palette } = mergeLayersData(layers);
  const design = buildDesign(stitches, palette);

  const margin = 20.0;
  const sx = Math.max(1, design.max.x - design.min.x);
  const sy = Math.max(1, design.max.y - design.min.y);
  const w = Math.ceil(sx * scale + 2.0 * margin);
  const h = Math.ceil(sy * scale + 2.0 * margin);
  if (w * h > 200_000_000) {
    throw new Error(`image ${w}x${h} is too large; lower the export scale`);
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('cannot create PNG export canvas');

  ctx.fillStyle = rgbStr(bg);
  ctx.fillRect(0, 0, w, h);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const wThread = THREAD_MM * 10.0 * scale;
  const toF = (p: Pos2): [number, number] => [
    (p.x - design.min.x) * scale + margin,
    (p.y - design.min.y) * scale + margin,
  ];

  for (const run of design.runs) {
    const base = threadRgb(run.color);
    const lset = threadLayers(base);
    for (let i = 0; i + 1 < run.pts.length; i++) {
      const a = toF(run.pts[i]);
      const b = toF(run.pts[i + 1]);
      if (flat) {
        const t = run.fill[i] ?? 0;
        const mm = FLAT_MM + (FLAT_FILL_MM - FLAT_MM) * t;
        ctx.strokeStyle = rgbStr(base);
        ctx.lineWidth = Math.max(1, mm * 10.0 * scale);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
        continue;
      }
      if (!keepStitch(i, density)) continue;
      if (wThread >= 3.0) {
        for (const l of lset) {
          const line = layerLine(l, a[0], a[1], b[0], b[1], wThread);
          if (!line) continue;
          ctx.strokeStyle = rgbStr(l.color, l.alpha);
          ctx.lineWidth = Math.max(1, l.width * wThread);
          ctx.beginPath();
          ctx.moveTo(line[0], line[1]);
          ctx.lineTo(line[2], line[3]);
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = rgbStr(base);
        ctx.lineWidth = Math.max(1, wThread);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      }
    }
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });
}
