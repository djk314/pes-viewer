export const PEC_PALETTE: readonly number[] = [
  0x1a0a94, 0x0f75ff, 0x00934c, 0xbabdfe, 0xec0000, 0xe4995a, 0xcc48ab, 0xfdc4fa,
  0xdd84cd, 0x6bd38a, 0xe4a945, 0xffbd42, 0xffe600, 0x6cd900, 0xc1a941, 0xb5ad97,
  0xba9c5f, 0xfaf59e, 0x808080, 0x000000, 0x001cdf, 0xdf00b8, 0x626262, 0x69260d,
  0xff0060, 0xbf8200, 0xf39178, 0xff6805, 0xf0f0f0, 0xc832cd, 0xb0bf9b, 0x65bfeb,
  0xffba04, 0xfff06c, 0xfeca15, 0xf38101, 0x37a923, 0x23465f, 0xa6a695, 0xcebfa6,
  0x96aa02, 0xffe3c6, 0xff99d7, 0x007004, 0xedccfb, 0xc089d8, 0xe7d9b4, 0xe90e86,
  0xcf6829, 0x408615, 0xdb1797, 0xffa704, 0xb9ffff, 0x228927, 0xb612cd, 0x00aa00,
  0xfea9dc, 0xfed510, 0x0097df, 0xffff84, 0xcfe774, 0xffc864, 0xffc8c8, 0xffc8c8,
];

export type Rgb = [number, number, number];

export function threadRgb(pecIndex: number): Rgb {
  const idx = pecIndex - 1;
  if (idx >= 0 && idx < PEC_PALETTE.length) {
    const c = PEC_PALETTE[idx];
    return [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff];
  }
  return [128, 128, 128];
}

export function nearestPecColor(r: number, g: number, b: number): number {
  let bestIdx = 20;
  let bestDist = Number.MAX_SAFE_INTEGER;
  for (let i = 0; i < PEC_PALETTE.length; i++) {
    const hex = PEC_PALETTE[i];
    const pr = (hex >> 16) & 0xff;
    const pg = (hex >> 8) & 0xff;
    const pb = hex & 0xff;
    const dr = r - pr;
    const dg = g - pg;
    const db = b - pb;
    const dist = dr * dr + dg * dg + db * db;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i + 1;
    }
  }
  return bestIdx;
}

export function darken(c: Rgb, f: number): Rgb {
  return [Math.floor(c[0] * f), Math.floor(c[1] * f), Math.floor(c[2] * f)];
}

export function lighten(c: Rgb, t: number): Rgb {
  const m = (v: number) => Math.floor(v + (255 - v) * t);
  return [m(c[0]), m(c[1]), m(c[2])];
}

export interface ThreadLayer {
  width: number;
  lit: number;
  fixed: [number, number];
  color: Rgb;
  alpha: number;
  ext: number;
}

const LIGHT: [number, number] = [-0.55, -0.83];

export function threadLayers(base: Rgb): ThreadLayer[] {
  return [
    { width: 1.0, lit: 0.0, fixed: [0.2, 0.26], color: [0, 0, 0], alpha: 70, ext: 0.3 },
    { width: 1.0, lit: 0.0, fixed: [0.0, 0.0], color: darken(base, 0.45), alpha: 255, ext: 0.3 },
    { width: 0.84, lit: 0.04, fixed: [0.0, 0.0], color: darken(base, 0.72), alpha: 255, ext: 0.22 },
    { width: 0.62, lit: 0.1, fixed: [0.0, 0.0], color: base, alpha: 255, ext: 0.14 },
    { width: 0.36, lit: 0.18, fixed: [0.0, 0.0], color: lighten(base, 0.28), alpha: 255, ext: 0.05 },
    { width: 0.14, lit: 0.24, fixed: [0.0, 0.0], color: lighten(base, 0.7), alpha: 220, ext: -0.12 },
  ];
}

export function layerLine(
  l: ThreadLayer,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  w: number,
): [number, number, number, number] | null {
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy);
  if (len < 0.5) {
    return null;
  }
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const lf = nx * LIGHT[0] + ny * LIGHT[1];
  const ox = l.fixed[0] * w + nx * lf * l.lit * w;
  const oy = l.fixed[1] * w + ny * lf * l.lit * w;
  const e = l.ext * w;
  return [
    ax + ox - ux * e,
    ay + oy - uy * e,
    bx + ox + ux * e,
    by + oy + uy * e,
  ];
}

export function keepStitch(i: number, density: number): boolean {
  if (density >= 0.999) {
    return true;
  }
  return Math.floor((i + 1) * density) !== Math.floor(i * density);
}
