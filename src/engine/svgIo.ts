import type { Pos2, VectorNode, VectorPath } from '../types/embroidery';
import { SVG_PX_TO_PEC } from './design';
import { nearestPecColor, threadRgb } from './palette';

type Mat2D = [number, number, number, number, number, number]; // [sx, ky, kx, sy, tx, ty]

const IDENTITY: Mat2D = [1, 0, 0, 1, 0, 0];

function mulMat(a: Mat2D, b: Mat2D): Mat2D {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

function applyMat(m: Mat2D, x: number, y: number): Pos2 {
  return {
    x: (m[0] * x + m[2] * y + m[4]) * SVG_PX_TO_PEC,
    y: (m[1] * x + m[3] * y + m[5]) * SVG_PX_TO_PEC,
  };
}

function parseTransform(attr: string | null): Mat2D {
  if (!attr) return IDENTITY;
  let cur: Mat2D = IDENTITY;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(attr)) !== null) {
    const fn = match[1].toLowerCase();
    const args = match[2]
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    let m: Mat2D = IDENTITY;
    if (fn === 'matrix' && args.length >= 6) {
      m = [args[0], args[1], args[2], args[3], args[4], args[5]];
    } else if (fn === 'translate' && args.length >= 1) {
      m = [1, 0, 0, 1, args[0], args[1] ?? 0];
    } else if (fn === 'scale' && args.length >= 1) {
      const sx = args[0];
      const sy = args[1] ?? sx;
      m = [sx, 0, 0, sy, 0, 0];
    } else if (fn === 'rotate' && args.length >= 1) {
      const rad = (args[0] * Math.PI) / 180;
      const c = Math.cos(rad);
      const s = Math.sin(rad);
      if (args.length >= 3) {
        const cx = args[1];
        const cy = args[2];
        m = mulMat([1, 0, 0, 1, cx, cy], mulMat([c, s, -s, c, 0, 0], [1, 0, 0, 1, -cx, -cy]));
      } else {
        m = [c, s, -s, c, 0, 0];
      }
    } else if (fn === 'skewx' && args.length >= 1) {
      m = [1, 0, Math.tan((args[0] * Math.PI) / 180), 1, 0, 0];
    } else if (fn === 'skewy' && args.length >= 1) {
      m = [1, Math.tan((args[0] * Math.PI) / 180), 0, 1, 0, 0];
    }
    cur = mulMat(cur, m);
  }
  return cur;
}

const NAMED_COLORS: Record<string, [number, number, number]> = {
  black: [0, 0, 0],
  white: [255, 255, 255],
  red: [255, 0, 0],
  green: [0, 128, 0],
  blue: [0, 0, 255],
  yellow: [255, 255, 0],
  cyan: [0, 255, 255],
  magenta: [255, 0, 255],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  orange: [255, 165, 0],
  purple: [128, 0, 128],
  pink: [255, 192, 203],
  brown: [165, 42, 42],
  navy: [0, 0, 128],
  teal: [0, 128, 128],
  lime: [0, 255, 0],
  olive: [128, 128, 0],
  silver: [192, 192, 192],
  maroon: [128, 0, 0],
  gold: [255, 215, 0],
  indigo: [75, 0, 130],
  violet: [238, 130, 238],
};

function parseCssColor(raw: string | null | undefined): [number, number, number] | null {
  if (!raw) return null;
  const s = raw.trim().toLowerCase();
  if (!s || s === 'none' || s === 'transparent') return null;
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return [
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16),
      ];
    }
    if (hex.length >= 6) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
      ];
    }
  }
  const rgbMatch = /^rgba?\(\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)\s*[,\s]\s*([0-9.]+%?)/.exec(s);
  if (rgbMatch) {
    const conv = (v: string) =>
      v.endsWith('%') ? Math.round((parseFloat(v) / 100) * 255) : Math.round(parseFloat(v));
    return [conv(rgbMatch[1]), conv(rgbMatch[2]), conv(rgbMatch[3])];
  }
  if (s in NAMED_COLORS) {
    return NAMED_COLORS[s];
  }
  return null;
}

function getStyleProp(el: Element, prop: string): string | null {
  const styleAttr = el.getAttribute('style');
  if (styleAttr) {
    for (const part of styleAttr.split(';')) {
      const idx = part.indexOf(':');
      if (idx > 0 && part.slice(0, idx).trim().toLowerCase() === prop) {
        return part.slice(idx + 1).trim();
      }
    }
  }
  return el.getAttribute(prop);
}

interface InheritedStyle {
  stroke: string | null;
  fill: string | null;
}

function resolveColor(el: Element, inherited: InheritedStyle): number {
  const strokeStr = getStyleProp(el, 'stroke') ?? inherited.stroke;
  const fillStr = getStyleProp(el, 'fill') ?? inherited.fill;
  const rgb = parseCssColor(strokeStr) ?? parseCssColor(fillStr) ?? [0, 0, 0];
  return nearestPecColor(rgb[0], rgb[1], rgb[2]);
}

function tokenizePathD(d: string): (string | number)[] {
  const tokens: (string | number)[] = [];
  const re = /([a-zA-Z])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    if (m[1]) {
      tokens.push(m[1]);
    } else if (m[2]) {
      tokens.push(parseFloat(m[2]));
    }
  }
  return tokens;
}

function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  phiDeg: number,
  largeArc: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): [number, number, number, number, number, number][] {
  if (x1 === x2 && y1 === y2) return [];
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0) {
    return [[x1, y1, x2, y2, x2, y2]];
  }

  const phi = (phiDeg * Math.PI) / 180;
  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);

  const dx2 = (x1 - x2) / 2;
  const dy2 = (y1 - y2) / 2;
  const x1p = cosPhi * dx2 + sinPhi * dy2;
  const y1p = -sinPhi * dx2 + cosPhi * dy2;

  const rx2 = rx * rx;
  const ry2 = ry * ry;
  const x1p2 = x1p * x1p;
  const y1p2 = y1p * y1p;
  const lambda = x1p2 / rx2 + y1p2 / ry2;
  if (lambda > 1) {
    const s = Math.sqrt(lambda);
    rx *= s;
    ry *= s;
  }

  const rxSq = rx * rx;
  const rySq = ry * ry;
  const num = Math.max(0, rxSq * rySq - rxSq * y1p2 - rySq * x1p2);
  const den = rxSq * y1p2 + rySq * x1p2;
  const factor = den > 0 ? Math.sqrt(num / den) * (largeArc === sweep ? -1 : 1) : 0;
  const cxp = factor * ((rx * y1p) / ry);
  const cyp = factor * (-(ry * x1p) / rx);

  const cx = cosPhi * cxp - sinPhi * cyp + (x1 + x2) / 2;
  const cy = sinPhi * cxp + cosPhi * cyp + (y1 + y2) / 2;

  const vecAngle = (ux: number, uy: number, vx: number, vy: number) => {
    const dot = ux * vx + uy * vy;
    const len = Math.hypot(ux, uy) * Math.hypot(vx, vy);
    const ratio = len > 0 ? Math.max(-1, Math.min(1, dot / len)) : 1;
    return (ux * vy - uy * vx < 0 ? -1 : 1) * Math.acos(ratio);
  };

  const theta1 = vecAngle(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dTheta = vecAngle(
    (x1p - cxp) / rx,
    (y1p - cyp) / ry,
    (-x1p - cxp) / rx,
    (-y1p - cyp) / ry,
  );
  if (!sweep && dTheta > 0) dTheta -= 2 * Math.PI;
  if (sweep && dTheta < 0) dTheta += 2 * Math.PI;

  const segs = Math.max(1, Math.ceil(Math.abs(dTheta) / (Math.PI / 2)));
  const delta = dTheta / segs;
  const t = (4 / 3) * Math.tan(delta / 4);

  const cubics: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < segs; i++) {
    const a1 = theta1 + i * delta;
    const a2 = a1 + delta;
    const cos1 = Math.cos(a1);
    const sin1 = Math.sin(a1);
    const cos2 = Math.cos(a2);
    const sin2 = Math.sin(a2);

    const p1x = cos1 - t * sin1;
    const p1y = sin1 + t * cos1;
    const p2x = cos2 + t * sin2;
    const p2y = sin2 - t * cos2;

    const mapPt = (px: number, py: number): [number, number] => [
      cosPhi * rx * px - sinPhi * ry * py + cx,
      sinPhi * rx * px + cosPhi * ry * py + cy,
    ];
    const [c1x, c1y] = mapPt(p1x, p1y);
    const [c2x, c2y] = mapPt(p2x, p2y);
    const [ex, ey] = mapPt(cos2, sin2);
    cubics.push([c1x, c1y, c2x, c2y, ex, ey]);
  }
  return cubics;
}

function parsePathD(d: string, mat: Mat2D, color: number, out: VectorPath[]): void {
  const tokens = tokenizePathD(d);
  let idx = 0;
  let cmd = '';
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let lastCtrlX = 0;
  let lastCtrlY = 0;
  let lastCmd = '';
  let curNodes: VectorNode[] = [];

  const nextNum = (): number => {
    const t = tokens[idx];
    if (typeof t === 'number') {
      idx++;
      return t;
    }
    return 0;
  };
  const hasNum = (): boolean => idx < tokens.length && typeof tokens[idx] === 'number';

  const flushOpen = () => {
    if (curNodes.length >= 2) {
      out.push({ color, nodes: curNodes, closed: false });
    }
    curNodes = [];
  };

  while (idx < tokens.length) {
    if (typeof tokens[idx] === 'string') {
      cmd = tokens[idx] as string;
      idx++;
    } else if (!cmd) {
      break;
    }

    const rel = cmd === cmd.toLowerCase();
    const upper = cmd.toUpperCase();

    if (upper === 'Z') {
      if (curNodes.length >= 2) {
        const last = curNodes[curNodes.length - 1];
        const first = curNodes[0];
        if (
          curNodes.length >= 3 &&
          Math.hypot(last.pos.x - first.pos.x, last.pos.y - first.pos.y) < 0.2
        ) {
          curNodes.pop();
          first.handleIn = last.handleIn;
        }
        out.push({ color, nodes: curNodes, closed: true });
      }
      curNodes = [];
      cx = sx;
      cy = sy;
      lastCtrlX = cx;
      lastCtrlY = cy;
      lastCmd = upper;
      cmd = '';
      continue;
    }

    if (!hasNum()) {
      cmd = '';
      continue;
    }

    switch (upper) {
      case 'M': {
        flushOpen();
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        cx = x;
        cy = y;
        sx = x;
        sy = y;
        curNodes.push({
          pos: applyMat(mat, x, y),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        });
        cmd = rel ? 'l' : 'L';
        lastCtrlX = cx;
        lastCtrlY = cy;
        lastCmd = 'M';
        break;
      }
      case 'L': {
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        cx = x;
        cy = y;
        curNodes.push({
          pos: applyMat(mat, x, y),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        });
        lastCtrlX = cx;
        lastCtrlY = cy;
        lastCmd = 'L';
        break;
      }
      case 'H': {
        const x = nextNum() + (rel ? cx : 0);
        cx = x;
        curNodes.push({
          pos: applyMat(mat, cx, cy),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        });
        lastCtrlX = cx;
        lastCtrlY = cy;
        lastCmd = 'H';
        break;
      }
      case 'V': {
        const y = nextNum() + (rel ? cy : 0);
        cy = y;
        curNodes.push({
          pos: applyMat(mat, cx, cy),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        });
        lastCtrlX = cx;
        lastCtrlY = cy;
        lastCmd = 'V';
        break;
      }
      case 'C': {
        const x1 = nextNum() + (rel ? cx : 0);
        const y1 = nextNum() + (rel ? cy : 0);
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        if (curNodes.length > 0) {
          const prev = curNodes[curNodes.length - 1];
          const c1 = applyMat(mat, x1, y1);
          const c2 = applyMat(mat, x2, y2);
          const end = applyMat(mat, x, y);
          prev.handleOut = { x: c1.x - prev.pos.x, y: c1.y - prev.pos.y };
          curNodes.push({
            pos: end,
            handleIn: { x: c2.x - end.x, y: c2.y - end.y },
            handleOut: { x: 0, y: 0 },
          });
        }
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
        lastCmd = 'C';
        break;
      }
      case 'S': {
        const x1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cx - lastCtrlX : cx;
        const y1 = lastCmd === 'C' || lastCmd === 'S' ? 2 * cy - lastCtrlY : cy;
        const x2 = nextNum() + (rel ? cx : 0);
        const y2 = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        if (curNodes.length > 0) {
          const prev = curNodes[curNodes.length - 1];
          const c1 = applyMat(mat, x1, y1);
          const c2 = applyMat(mat, x2, y2);
          const end = applyMat(mat, x, y);
          prev.handleOut = { x: c1.x - prev.pos.x, y: c1.y - prev.pos.y };
          curNodes.push({
            pos: end,
            handleIn: { x: c2.x - end.x, y: c2.y - end.y },
            handleOut: { x: 0, y: 0 },
          });
        }
        lastCtrlX = x2;
        lastCtrlY = y2;
        cx = x;
        cy = y;
        lastCmd = 'S';
        break;
      }
      case 'Q': {
        const qx = nextNum() + (rel ? cx : 0);
        const qy = nextNum() + (rel ? cy : 0);
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        if (curNodes.length > 0) {
          const prev = curNodes[curNodes.length - 1];
          const qp = applyMat(mat, qx, qy);
          const end = applyMat(mat, x, y);
          const c1 = {
            x: prev.pos.x + (qp.x - prev.pos.x) * (2 / 3),
            y: prev.pos.y + (qp.y - prev.pos.y) * (2 / 3),
          };
          const c2 = {
            x: end.x + (qp.x - end.x) * (2 / 3),
            y: end.y + (qp.y - end.y) * (2 / 3),
          };
          prev.handleOut = { x: c1.x - prev.pos.x, y: c1.y - prev.pos.y };
          curNodes.push({
            pos: end,
            handleIn: { x: c2.x - end.x, y: c2.y - end.y },
            handleOut: { x: 0, y: 0 },
          });
        }
        lastCtrlX = qx;
        lastCtrlY = qy;
        cx = x;
        cy = y;
        lastCmd = 'Q';
        break;
      }
      case 'T': {
        const qx = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cx - lastCtrlX : cx;
        const qy = lastCmd === 'Q' || lastCmd === 'T' ? 2 * cy - lastCtrlY : cy;
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        if (curNodes.length > 0) {
          const prev = curNodes[curNodes.length - 1];
          const qp = applyMat(mat, qx, qy);
          const end = applyMat(mat, x, y);
          const c1 = {
            x: prev.pos.x + (qp.x - prev.pos.x) * (2 / 3),
            y: prev.pos.y + (qp.y - prev.pos.y) * (2 / 3),
          };
          const c2 = {
            x: end.x + (qp.x - end.x) * (2 / 3),
            y: end.y + (qp.y - end.y) * (2 / 3),
          };
          prev.handleOut = { x: c1.x - prev.pos.x, y: c1.y - prev.pos.y };
          curNodes.push({
            pos: end,
            handleIn: { x: c2.x - end.x, y: c2.y - end.y },
            handleOut: { x: 0, y: 0 },
          });
        }
        lastCtrlX = qx;
        lastCtrlY = qy;
        cx = x;
        cy = y;
        lastCmd = 'T';
        break;
      }
      case 'A': {
        const rx = nextNum();
        const ry = nextNum();
        const rot = nextNum();
        const large = nextNum() !== 0;
        const sweep = nextNum() !== 0;
        const x = nextNum() + (rel ? cx : 0);
        const y = nextNum() + (rel ? cy : 0);
        const cubics = arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y);
        for (const [x1, y1, x2, y2, ex, ey] of cubics) {
          if (curNodes.length > 0) {
            const prev = curNodes[curNodes.length - 1];
            const c1 = applyMat(mat, x1, y1);
            const c2 = applyMat(mat, x2, y2);
            const end = applyMat(mat, ex, ey);
            prev.handleOut = { x: c1.x - prev.pos.x, y: c1.y - prev.pos.y };
            curNodes.push({
              pos: end,
              handleIn: { x: c2.x - end.x, y: c2.y - end.y },
              handleOut: { x: 0, y: 0 },
            });
          }
        }
        cx = x;
        cy = y;
        lastCtrlX = cx;
        lastCtrlY = cy;
        lastCmd = 'A';
        break;
      }
      default:
        idx++;
        break;
    }
  }
  flushOpen();
}

function walkSvgElement(
  el: Element,
  parentMat: Mat2D,
  inherited: InheritedStyle,
  out: VectorPath[],
): void {
  const disp = getStyleProp(el, 'display');
  const vis = getStyleProp(el, 'visibility');
  if (disp === 'none' || vis === 'hidden') return;

  const mat = mulMat(parentMat, parseTransform(el.getAttribute('transform')));
  const style: InheritedStyle = {
    stroke: getStyleProp(el, 'stroke') ?? inherited.stroke,
    fill: getStyleProp(el, 'fill') ?? inherited.fill,
  };
  const tag = el.tagName.toLowerCase();

  if (tag === 'path') {
    const d = el.getAttribute('d');
    if (d) parsePathD(d, mat, resolveColor(el, style), out);
  } else if (tag === 'rect') {
    const x = parseFloat(el.getAttribute('x') ?? '0');
    const y = parseFloat(el.getAttribute('y') ?? '0');
    const w = parseFloat(el.getAttribute('width') ?? '0');
    const h = parseFloat(el.getAttribute('height') ?? '0');
    if (w > 0 && h > 0) {
      const color = resolveColor(el, style);
      const pts: [number, number][] = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
      out.push({
        color,
        closed: true,
        nodes: pts.map(([px, py]) => ({
          pos: applyMat(mat, px, py),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        })),
      });
    }
  } else if (tag === 'circle' || tag === 'ellipse') {
    const cx = parseFloat(el.getAttribute('cx') ?? '0');
    const cy = parseFloat(el.getAttribute('cy') ?? '0');
    const rx =
      tag === 'circle'
        ? parseFloat(el.getAttribute('r') ?? '0')
        : parseFloat(el.getAttribute('rx') ?? '0');
    const ry =
      tag === 'circle' ? rx : parseFloat(el.getAttribute('ry') ?? '0');
    if (rx > 0 && ry > 0) {
      const k = 0.5522847498;
      const d = `M ${cx + rx} ${cy} C ${cx + rx} ${cy + ry * k} ${cx + rx * k} ${cy + ry} ${cx} ${cy + ry} C ${cx - rx * k} ${cy + ry} ${cx - rx} ${cy + ry * k} ${cx - rx} ${cy} C ${cx - rx} ${cy - ry * k} ${cx - rx * k} ${cy - ry} ${cx} ${cy - ry} C ${cx + rx * k} ${cy - ry} ${cx + rx} ${cy - ry * k} ${cx + rx} ${cy} Z`;
      parsePathD(d, mat, resolveColor(el, style), out);
    }
  } else if (tag === 'line') {
    const x1 = parseFloat(el.getAttribute('x1') ?? '0');
    const y1 = parseFloat(el.getAttribute('y1') ?? '0');
    const x2 = parseFloat(el.getAttribute('x2') ?? '0');
    const y2 = parseFloat(el.getAttribute('y2') ?? '0');
    out.push({
      color: resolveColor(el, style),
      closed: false,
      nodes: [
        { pos: applyMat(mat, x1, y1), handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 } },
        { pos: applyMat(mat, x2, y2), handleIn: { x: 0, y: 0 }, handleOut: { x: 0, y: 0 } },
      ],
    });
  } else if (tag === 'polyline' || tag === 'polygon') {
    const raw = el.getAttribute('points') ?? '';
    const nums = raw.trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (nums.length >= 4) {
      const nodes: VectorNode[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) {
        nodes.push({
          pos: applyMat(mat, nums[i], nums[i + 1]),
          handleIn: { x: 0, y: 0 },
          handleOut: { x: 0, y: 0 },
        });
      }
      if (nodes.length >= 2) {
        out.push({ color: resolveColor(el, style), nodes, closed: tag === 'polygon' });
      }
    }
  } else {
    for (let i = 0; i < el.children.length; i++) {
      walkSvgElement(el.children[i], mat, style, out);
    }
  }
}

export function parseSvgToVectorPaths(data: Uint8Array): VectorPath[] {
  const text = new TextDecoder().decode(data);
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const parserError = doc.querySelector('parsererror');
  if (parserError) {
    throw new Error(`SVG parse error: ${parserError.textContent ?? 'invalid XML'}`);
  }
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg') {
    throw new Error('SVG parse error: missing <svg> root element');
  }
  const paths: VectorPath[] = [];
  walkSvgElement(root, IDENTITY, { stroke: null, fill: null }, paths);
  if (paths.length === 0) {
    throw new Error('no vector paths found in SVG');
  }
  return paths;
}

export function transformPaths(
  paths: VectorPath[],
  f: (p: Pos2) => Pos2,
): VectorPath[] {
  return paths.map((vp) => ({
    color: vp.color,
    closed: vp.closed,
    nodes: vp.nodes.map((n) => {
      const p = f(n.pos);
      const isZeroIn = n.handleIn.x === 0 && n.handleIn.y === 0;
      const isZeroOut = n.handleOut.x === 0 && n.handleOut.y === 0;
      const hInWorld = isZeroIn
        ? { x: 0, y: 0 }
        : (() => {
            const q = f({ x: n.pos.x + n.handleIn.x, y: n.pos.y + n.handleIn.y });
            return { x: q.x - p.x, y: q.y - p.y };
          })();
      const hOutWorld = isZeroOut
        ? { x: 0, y: 0 }
        : (() => {
            const q = f({ x: n.pos.x + n.handleOut.x, y: n.pos.y + n.handleOut.y });
            return { x: q.x - p.x, y: q.y - p.y };
          })();
      return {
        pos: p,
        handleIn: hInWorld,
        handleOut: hOutWorld,
      };
    }),
  }));
}

export function pathsToSvg(paths: VectorPath[]): string {
  let minX = Number.MAX_VALUE;
  let minY = Number.MAX_VALUE;
  let maxX = -Number.MAX_VALUE;
  let maxY = -Number.MAX_VALUE;
  for (const vp of paths) {
    for (const n of vp.nodes) {
      if (n.pos.x < minX) minX = n.pos.x;
      if (n.pos.y < minY) minY = n.pos.y;
      if (n.pos.x > maxX) maxX = n.pos.x;
      if (n.pos.y > maxY) maxY = n.pos.y;
    }
  }
  if (minX > maxX) {
    minX = 0;
    minY = 0;
    maxX = 1;
    maxY = 1;
  }

  const px = (p: Pos2): [number, number] => [
    (p.x - minX) / SVG_PX_TO_PEC + 2.0,
    (p.y - minY) / SVG_PX_TO_PEC + 2.0,
  ];
  const w = (maxX - minX) / SVG_PX_TO_PEC + 4.0;
  const h = (maxY - minY) / SVG_PX_TO_PEC + 4.0;

  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w.toFixed(2)}" height="${h.toFixed(2)}" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}">\n`;
  for (const vp of paths) {
    if (vp.nodes.length < 2) continue;
    const rgb = threadRgb(vp.color);
    const [x0, y0] = px(vp.nodes[0].pos);
    let d = `M${x0.toFixed(2)} ${y0.toFixed(2)}`;
    const segs = vp.closed ? vp.nodes.length : vp.nodes.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = vp.nodes[i];
      const b = vp.nodes[(i + 1) % vp.nodes.length];
      const [bx, by] = px(b.pos);
      if (
        a.handleOut.x === 0 &&
        a.handleOut.y === 0 &&
        b.handleIn.x === 0 &&
        b.handleIn.y === 0
      ) {
        d += ` L${bx.toFixed(2)} ${by.toFixed(2)}`;
      } else {
        const [c1x, c1y] = px({ x: a.pos.x + a.handleOut.x, y: a.pos.y + a.handleOut.y });
        const [c2x, c2y] = px({ x: b.pos.x + b.handleIn.x, y: b.pos.y + b.handleIn.y });
        d += ` C${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${bx.toFixed(2)} ${by.toFixed(2)}`;
      }
    }
    if (vp.closed) {
      d += ' Z';
    }
    const hex = rgb.map((v) => v.toString(16).padStart(2, '0')).join('');
    s += `  <path d="${d}" fill="none" stroke="#${hex}" stroke-width="1" stroke-linejoin="round"/>\n`;
  }
  s += '</svg>\n';
  return s;
}
