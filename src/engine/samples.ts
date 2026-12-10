import type { Stitch, WorkspaceFile } from '../types/embroidery';
import { buildPes } from './pesIo';

function createStarCrestPes(): Uint8Array {
  const stitches: Stitch[] = [];
  // Outer satin-like star border (cobalt blue, PEC color 21)
  const cx = 350;
  const cy = 350;
  const points = 5;
  const outerR = 300;
  const innerR = 125;
  const vertices: [number, number][] = [];
  for (let i = 0; i <= points * 2; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 === 0 ? outerR : innerR;
    vertices.push([Math.round(cx + Math.cos(angle) * r), Math.round(cy + Math.sin(angle) * r)]);
  }
  stitches.push({ x: vertices[0][0], y: vertices[0][1], kind: 'jump', block: 0 });
  for (let i = 0; i + 1 < vertices.length; i++) {
    const [x0, y0] = vertices[i];
    const [x1, y1] = vertices[i + 1];
    const dist = Math.hypot(x1 - x0, y1 - y0);
    const steps = Math.max(2, Math.ceil(dist / 22));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      stitches.push({
        x: Math.round(x0 + (x1 - x0) * t),
        y: Math.round(y0 + (y1 - y0) * t),
        kind: 'stitch',
        block: 0,
      });
    }
  }

  // Inner zig-zag fill hexagon (gold, PEC color 13)
  const hexR = 95;
  const rowStep = 14;
  let firstFill = true;
  let dir = 1;
  for (let y = cy - hexR + 10; y <= cy + hexR - 10; y += rowStep) {
    const dy = y - cy;
    const halfSpan = Math.round(Math.sqrt(Math.max(0, hexR * hexR - dy * dy)));
    if (halfSpan < 10) continue;
    const xA = dir > 0 ? cx - halfSpan : cx + halfSpan;
    const xB = dir > 0 ? cx + halfSpan : cx - halfSpan;
    if (firstFill) {
      stitches.push({ x: xA, y, kind: 'jump', block: 1 });
      firstFill = false;
    } else {
      stitches.push({ x: xA, y, kind: 'stitch', block: 1 });
    }
    const steps = Math.max(2, Math.ceil((2 * halfSpan) / 26));
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      stitches.push({
        x: Math.round(xA + (xB - xA) * t),
        y,
        kind: 'stitch',
        block: 1,
      });
    }
    dir *= -1;
  }

  // Center ring (crimson red, PEC color 5)
  const ringSteps = 28;
  for (let i = 0; i <= ringSteps; i++) {
    const a = (i * 2 * Math.PI) / ringSteps;
    const x = Math.round(cx + Math.cos(a) * 42);
    const y = Math.round(cy + Math.sin(a) * 42);
    stitches.push({ x, y, kind: i === 0 ? 'jump' : 'stitch', block: 2 });
  }

  return buildPes(stitches, [21, 13, 5], 6, 'STAR_CREST');
}

function createHeartBadgePes(): Uint8Array {
  const stitches: Stitch[] = [];
  const scale = 22;
  const cx = 360;
  const cy = 320;
  const steps = 64;

  // Heart outline (crimson, PEC color 5)
  for (let i = 0; i <= steps; i++) {
    const t = (i * 2 * Math.PI) / steps;
    const hx = 16 * Math.pow(Math.sin(t), 3);
    const hy = -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t));
    stitches.push({
      x: Math.round(cx + hx * scale),
      y: Math.round(cy + hy * scale),
      kind: i === 0 ? 'jump' : 'stitch',
      block: 0,
    });
  }

  // Decorative satin leaves on bottom (emerald green, PEC color 3)
  for (const side of [-1, 1]) {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      const x = cx + side * (25 + Math.sin(t * Math.PI) * 95);
      const y = cy + 280 - t * 65 + (i % 2 === 0 ? -10 : 10);
      stitches.push({
        x: Math.round(x),
        y: Math.round(y),
        kind: i === 0 ? 'jump' : 'stitch',
        block: 1,
      });
    }
  }

  return buildPes(stitches, [5, 3], 6, 'HEART_BADGE');
}

function createFloralSvgBytes(): Uint8Array {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="220" viewBox="0 0 220 220">
  <path d="M110 30 C135 55, 135 90, 110 110 C85 90, 85 55, 110 30 Z" fill="none" stroke="#ec0000" stroke-width="2"/>
  <path d="M190 110 C165 135, 130 135, 110 110 C130 85, 165 85, 190 110 Z" fill="none" stroke="#ff6805" stroke-width="2"/>
  <path d="M110 190 C85 165, 85 130, 110 110 C135 130, 135 165, 110 190 Z" fill="none" stroke="#ec0000" stroke-width="2"/>
  <path d="M30 110 C55 85, 90 85, 110 110 C90 135, 55 135, 30 110 Z" fill="none" stroke="#ff6805" stroke-width="2"/>
  <circle cx="110" cy="110" r="24" fill="none" stroke="#ffe600" stroke-width="2"/>
</svg>`;
  return new TextEncoder().encode(svg);
}

async function createSampleEmblemPngBytes(): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 180;
  canvas.height = 180;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new Uint8Array();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 180, 180);

  // Blue outer ring
  ctx.fillStyle = '#0f75ff';
  ctx.beginPath();
  ctx.arc(90, 90, 72, 0, Math.PI * 2);
  ctx.fill();

  // White inner cutout
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(90, 90, 44, 0, Math.PI * 2);
  ctx.fill();

  // Red diamond
  ctx.fillStyle = '#ec0000';
  ctx.beginPath();
  ctx.moveTo(90, 56);
  ctx.lineTo(124, 90);
  ctx.lineTo(90, 124);
  ctx.lineTo(56, 90);
  ctx.closePath();
  ctx.fill();

  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
  if (!blob) return new Uint8Array();
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

export async function createInitialWorkspaceFiles(): Promise<WorkspaceFile[]> {
  const starBytes = createStarCrestPes();
  const heartBytes = createHeartBadgePes();
  const floralBytes = createFloralSvgBytes();
  const emblemPngBytes = await createSampleEmblemPngBytes();

  const files: WorkspaceFile[] = [
    {
      id: 'sample-star-crest',
      name: 'star_crest.pes',
      folder: 'samples',
      ext: 'pes',
      bytes: starBytes,
      sizeKb: starBytes.byteLength / 1024,
    },
    {
      id: 'sample-heart-badge',
      name: 'heart_badge.pes',
      folder: 'samples',
      ext: 'pes',
      bytes: heartBytes,
      sizeKb: heartBytes.byteLength / 1024,
    },
    {
      id: 'sample-floral-svg',
      name: 'floral_motif.svg',
      folder: 'samples',
      ext: 'svg',
      bytes: floralBytes,
      sizeKb: floralBytes.byteLength / 1024,
    },
  ];
  if (emblemPngBytes.byteLength > 0) {
    files.push({
      id: 'sample-emblem-png',
      name: 'emblem_logo.png',
      folder: 'samples',
      ext: 'png',
      bytes: emblemPngBytes,
      sizeKb: emblemPngBytes.byteLength / 1024,
    });
  }
  return files;
}
