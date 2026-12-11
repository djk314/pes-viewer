import type {
  Design,
  EmbroideryLayer,
  OptimizeOptions,
  OptimizeReport,
  PesVersion,
  Stitch,
} from '../types/embroidery';
import { buildDesign, mergeLayersData } from './design';
import { optimize } from './optimize';
import { threadRgb } from './palette';

export const PEC_HEADER_LEN = 0x200;
export const PEC_STITCH_OFFSET = PEC_HEADER_LEN + 20;

export const PES_VERSIONS: readonly PesVersion[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];

const PEC_THREAD_NAMES: readonly string[] = [
  'Prussian Blue',
  'Blue',
  'Teal Green',
  'Cornflower Blue',
  'Red',
  'Reddish Brown',
  'Magenta',
  'Light Lilac',
  'Lilac',
  'Mint Green',
  'Deep Gold',
  'Orange',
  'Yellow',
  'Lime Green',
  'Brass',
  'Silver',
  'Russet Brown',
  'Cream Brown',
  'Pewter',
  'Black',
  'Ultramarine',
  'Royal Purple',
  'Dark Gray',
  'Dark Brown',
  'Deep Rose',
  'Light Brown',
  'Salmon Pink',
  'Vermilion',
  'White',
  'Violet',
  'Seacrest',
  'Sky Blue',
  'Pumpkin',
  'Cream Yellow',
  'Khaki',
  'Clay Brown',
  'Leaf Green',
  'Peacock Blue',
  'Gray',
  'Warm Gray',
  'Dark Olive',
  'Flesh Pink',
  'Pink',
  'Deep Green',
  'Lavender',
  'Wisteria Violet',
  'Beige',
  'Carmine',
  'Amber Red',
  'Olive Green',
  'Dark Fuchsia',
  'Tangerine',
  'Light Blue',
  'Emerald Green',
  'Purple',
  'Moss Green',
  'Flesh Pink',
  'Harvest Gold',
  'Electric Blue',
  'Lemon Yellow',
  'Fresh Green',
  'Orange',
  'Cream Yellow',
  'Applique',
];

function pecThreadName(pecIndex: number): string {
  return PEC_THREAD_NAMES[pecIndex - 1] ?? 'Thread';
}

export function pesMagic(ver: PesVersion): string {
  switch (ver) {
    case 1:
      return '#PES0001';
    case 2:
      return '#PES0020';
    case 3:
      return '#PES0030';
    case 4:
      return '#PES0040';
    case 5:
      return '#PES0050';
    case 6:
      return '#PES0060';
    case 7:
      return '#PES0070';
    case 8:
      return '#PES0080';
    case 9:
      return '#PES0090';
  }
}

export function pesVersionLabel(ver: PesVersion): string {
  const m = pesMagic(ver);
  const note =
    ver === 1
      ? ' (DRAWings / universal)'
      : ver === 6
        ? ' (DRAWings / PE-Design)'
        : ver >= 7
          ? ', v6 layout'
          : '';
  return `PES v${ver} (${m}${note})`;
}

export function detectPesVersion(data: Uint8Array): string | null {
  if (data.length < 12) return null;
  const sig = String.fromCharCode(...data.slice(0, 8));
  if (!sig.startsWith('#PES') || !/^\d{4}$/.test(sig.slice(4, 8))) {
    return null;
  }
  return sig;
}

function sign7(v: number): number {
  return v < 0x40 ? v : v - 0x80;
}

function sign12(code: number): number {
  return (code & 0x800) !== 0 ? code - 0x1000 : code;
}

function decodeStitches(d: Uint8Array): Stitch[] {
  const out: Stitch[] = [];
  let x = 0;
  let y = 0;
  let block = 0;
  let i = 0;

  while (i < d.length) {
    const b1 = d[i];
    if (b1 === 0xff) break;
    if (b1 === 0xfe) {
      block += 1;
      i += 3;
      continue;
    }

    let penUp = false;
    let dx: number;
    if ((b1 & 0x80) !== 0) {
      if (i + 1 >= d.length) break;
      const b2 = d[i + 1];
      if ((b1 & 0x30) !== 0) {
        penUp = true;
      }
      i += 2;
      dx = sign12(((b1 & 0x0f) << 8) | b2);
    } else {
      i += 1;
      dx = sign7(b1);
    }

    if (i >= d.length) break;
    const c1 = d[i];
    let dy: number;
    if ((c1 & 0x80) !== 0) {
      if (i + 1 >= d.length) break;
      const c2 = d[i + 1];
      if ((c1 & 0x30) !== 0) {
        penUp = true;
      }
      i += 2;
      dy = sign12(((c1 & 0x0f) << 8) | c2);
    } else {
      i += 1;
      dy = sign7(c1);
    }

    x += dx;
    y += dy;
    out.push({
      x,
      y,
      kind: penUp ? 'jump' : 'stitch',
      block,
    });
  }
  return out;
}

export function parsePes(data: Uint8Array): { stitches: Stitch[]; palette: number[] } {
  if (
    data.length < 12 ||
    data[0] !== 0x23 ||
    data[1] !== 0x50 ||
    data[2] !== 0x45 ||
    data[3] !== 0x53
  ) {
    throw new Error('not a PES file (missing #PES signature)');
  }
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const pecOffset = view.getUint32(8, true);
  if (pecOffset >= data.length) {
    throw new Error(`PEC offset ${pecOffset} is outside the file`);
  }
  const pec = data.subarray(pecOffset);
  if (
    pec.length < PEC_STITCH_OFFSET ||
    pec[0] !== 0x4c || // 'L'
    pec[1] !== 0x41 || // 'A'
    pec[2] !== 0x3a    // ':'
  ) {
    throw new Error('invalid or truncated PEC section');
  }

  let palette: number[];
  if (pec[48] === 0xff) {
    palette = [];
  } else {
    const n = pec[48] + 1;
    if (49 + n > pec.length) {
      throw new Error('truncated PEC palette');
    }
    palette = Array.from(pec.subarray(49, 49 + n));
  }

  const thumbOff =
    pec[PEC_HEADER_LEN + 2] |
    (pec[PEC_HEADER_LEN + 3] << 8) |
    (pec[PEC_HEADER_LEN + 4] << 16);
  let end = pec.length;
  if (thumbOff > 20 && PEC_HEADER_LEN + thumbOff <= pec.length) {
    end = PEC_HEADER_LEN + thumbOff;
  }

  const stitches = decodeStitches(pec.subarray(PEC_STITCH_OFFSET, end));
  if (stitches.length === 0) {
    throw new Error('no stitches found');
  }
  return { stitches, palette };
}

// ---------------------------------------------------------------------------
// Binary Writer & PES v1..v9 Export
// ---------------------------------------------------------------------------

class ByteWriter {
  buf: number[] = [];

  u8(v: number) {
    this.buf.push(v & 0xff);
  }
  i16(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff);
  }
  u16(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff);
  }
  u24(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff);
  }
  u32(v: number) {
    this.buf.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  }
  f32(v: number) {
    const arr = new ArrayBuffer(4);
    new DataView(arr).setFloat32(0, v, true);
    const bytes = new Uint8Array(arr);
    for (let i = 0; i < 4; i++) this.buf.push(bytes[i]);
  }
  raw(bytes: Uint8Array | number[]) {
    for (let i = 0; i < bytes.length; i++) this.buf.push(bytes[i] & 0xff);
  }
  ascii(str: string) {
    for (let i = 0; i < str.length; i++) this.buf.push(str.charCodeAt(i) & 0xff);
  }
  str8(s: string) {
    const clean: number[] = [];
    for (let i = 0; i < s.length && clean.length < 255; i++) {
      const code = s.charCodeAt(i);
      clean.push(code >= 0x20 && code <= 0x7e ? code : 0x5f);
    }
    this.u8(clean.length);
    this.raw(clean);
  }
  str16(s: string) {
    const clean: number[] = [];
    for (let i = 0; i < s.length && clean.length < 65535; i++) {
      const code = s.charCodeAt(i);
      clean.push(code >= 0x20 && code <= 0x7e ? code : 0x5f);
    }
    this.u16(clean.length);
    this.raw(clean);
  }
}

const HOOP_W_MM = 130;
const HOOP_H_MM = 180;
const HOOP_W_TENTH_MM = 1300;
const HOOP_H_TENTH_MM = 1800;
const MAX_SEWSEG_POINTS = 65000;

function writeHoop(w: ByteWriter) {
  w.u16(HOOP_W_MM);
  w.u16(HOOP_H_MM);
}

function writePageFieldsV2V3(w: ByteWriter) {
  for (const v of [0, 7, 19, 0, 1, 0, 100, 0, 0]) {
    w.u16(v);
  }
}

function writeDescriptions(w: ByteWriter, name: string) {
  w.str8(name);
  w.str8('');
  w.str8('');
  w.str8('');
  w.str8('');
}

function writeColourList(w: ByteWriter, palette: number[]) {
  w.u16(palette.length);
  for (const idx of palette) {
    const rgb = threadRgb(idx);
    w.str8(String(idx));
    w.u8(rgb[0]);
    w.u8(rgb[1]);
    w.u8(rgb[2]);
    w.u8(0);
    w.u32(0x0a);
    w.str8(pecThreadName(idx));
    w.str8('Brother');
    w.str8('Brother');
  }
}

function writeTailV5V6(w: ByteWriter, palette: number[], objectCount: number) {
  w.u8(0);
  for (const v of [1.0, 0.0, 0.0, 1.0, 0.0, 0.0]) {
    w.f32(v);
  }
  w.u16(0);
  w.u16(0);
  w.u16(0);
  writeColourList(w, palette);
  w.u16(objectCount);
}

interface SewSegSegment {
  isJump: boolean;
  block: number;
  colorCode: number;
  points: [number, number][];
}

function buildCEmbOneCSewSeg(
  w: ByteWriter,
  stitches: Stitch[],
  palette: number[],
  usePecColorIndices: boolean,
): number {
  if (stitches.length === 0 || palette.length === 0) {
    w.u16(0x0000);
    w.u16(0x0000);
    return 0;
  }

  let minX = Number.MAX_SAFE_INTEGER;
  let minY = Number.MAX_SAFE_INTEGER;
  let maxX = Number.MIN_SAFE_INTEGER;
  let maxY = Number.MIN_SAFE_INTEGER;
  for (const s of stitches) {
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }
  const width = Math.max(0, maxX - minX);
  const height = Math.max(0, maxY - minY);
  if (width > 32767 || height > 32767) {
    throw new Error('design is larger than 3276 mm; PES cannot store it');
  }

  const adjustX = minX;
  const adjustY = maxY;
  const toSeg = (x: number, y: number): [number, number] => [
    Math.max(-32768, Math.min(32767, Math.round(x - adjustX))),
    Math.max(-32768, Math.min(32767, Math.round(y - adjustY))),
  ];

  const segments: SewSegSegment[] = [];
  let curX = minX;
  let curY = minY;
  let i = 0;

  while (i < stitches.length) {
    const block = Math.min(stitches[i].block, palette.length - 1);
    const kind = stitches[i].kind;
    const colorCode = usePecColorIndices ? palette[block] : block;

    let j = i + 1;
    while (
      j < stitches.length &&
      Math.min(stitches[j].block, palette.length - 1) === block &&
      stitches[j].kind === kind
    ) {
      j += 1;
    }

    if (kind === 'jump') {
      const last = stitches[j - 1];
      segments.push({
        isJump: true,
        block,
        colorCode,
        points: [toSeg(curX, curY), toSeg(last.x, last.y)],
      });
      curX = last.x;
      curY = last.y;
    } else {
      const pts: [number, number][] = [];
      for (let k = i; k < j; k++) {
        pts.push(toSeg(stitches[k].x, stitches[k].y));
      }
      const last = stitches[j - 1];
      curX = last.x;
      curY = last.y;
      for (let off = 0; off < pts.length; off += MAX_SEWSEG_POINTS) {
        segments.push({
          isJump: false,
          block,
          colorCode,
          points: pts.slice(off, off + MAX_SEWSEG_POINTS),
        });
      }
    }
    i = j;
  }

  if (segments.length > 65535) {
    throw new Error('design exceeds maximum CSewSeg segment count (65535)');
  }

  const colorlog: [number, number][] = [];
  let prevBlock = -1;
  for (let secIdx = 0; secIdx < segments.length; secIdx++) {
    const seg = segments[secIdx];
    if (prevBlock !== seg.block) {
      colorlog.push([secIdx, seg.colorCode]);
      prevBlock = seg.block;
    }
  }

  // Object start control code
  w.u16(0xffff);
  w.u16(0x0000);

  // CEmbOne header
  w.str16('CEmbOne');
  for (let k = 0; k < 8; k++) {
    w.u16(0);
  }
  const transX = 350 + HOOP_W_TENTH_MM * 0.5 - width * 0.5;
  const transY = 100 + HOOP_H_TENTH_MM * 0.5 + height * 0.5;
  for (const v of [1.0, 0.0, 0.0, 1.0, transX, transY]) {
    w.f32(v);
  }
  w.u16(1);
  w.i16(0);
  w.i16(0);
  w.u16(width);
  w.u16(height);
  for (let k = 0; k < 8; k++) w.u8(0);
  w.u16(segments.length);

  // CEmbOne -> CSewSeg control code
  w.u16(0xffff);
  w.u16(0x0000);

  // CSewSeg
  w.str16('CSewSeg');
  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    if (idx > 0) {
      w.u16(0x8003);
    }
    w.u16(seg.isJump ? 1 : 0);
    w.u16(seg.colorCode);
    w.u16(seg.points.length);
    for (const [px, py] of seg.points) {
      w.i16(px);
      w.i16(py);
    }
  }
  w.u16(colorlog.length);
  for (const [secIdx, colCode] of colorlog) {
    w.u16(secIdx);
    w.u16(colCode);
  }

  // End of objects control code
  w.u16(0x0000);
  w.u16(0x0000);

  return colorlog.length;
}

function writeOrderData(w: ByteWriter, colorlogLen: number) {
  w.u32(0);
  w.u32(0);
  for (let idx = 0; idx < colorlogLen; idx++) {
    w.u32(idx);
    w.u32(0);
  }
}

function pesHeaderBody(
  ver: PesVersion,
  stitches: Stitch[],
  palette: number[],
  name: string,
): Uint8Array {
  const w = new ByteWriter();
  const objCount = stitches.length === 0 ? 0 : 1;
  switch (ver) {
    case 1:
      w.u16(1);
      w.u16(1);
      w.u16(objCount);
      buildCEmbOneCSewSeg(w, stitches, palette, true);
      break;
    case 2:
      writeHoop(w);
      writePageFieldsV2V3(w);
      w.u16(0x0000);
      w.u16(0x0000);
      break;
    case 3:
      w.u16(1);
      w.ascii('01');
      writeHoop(w);
      writePageFieldsV2V3(w);
      w.u16(0x0000);
      w.u16(0x0000);
      break;
    case 4:
      w.u16(1);
      w.ascii('01');
      writeDescriptions(w, name);
      w.u8(0);
      w.u8(0);
      writeHoop(w);
      for (const v of [0, 7, 19, 0, 1, 0, 100]) {
        w.u16(v);
      }
      w.u8(1);
      for (let i = 0; i < 7; i++) w.u8(0);
      w.u16(objCount);
      buildCEmbOneCSewSeg(w, stitches, palette, true);
      break;
    case 5: {
      w.u16(1);
      w.ascii('01');
      writeDescriptions(w, name);
      w.u16(0);
      writeHoop(w);
      for (const v of [0, 7, 19, 0, 1, 0, 100, 1, 0]) {
        w.u16(v);
      }
      writeTailV5V6(w, palette, objCount);
      const colorlogLen = buildCEmbOneCSewSeg(w, stitches, palette, false);
      if (objCount > 0) {
        writeOrderData(w, colorlogLen);
      }
      break;
    }
    case 6:
    case 7:
    case 8:
    case 9: {
      w.u16(1);
      w.ascii('02');
      writeDescriptions(w, name);
      w.u16(0);
      w.u16(0);
      writeHoop(w);
      for (const v of [0, 200, 200, 100, 100, 100, 7, 19, 0, 1, 0, 100, 1, 0]) {
        w.u16(v);
      }
      writeTailV5V6(w, palette, objCount);
      const colorlogLen = buildCEmbOneCSewSeg(w, stitches, palette, false);
      if (objCount > 0) {
        writeOrderData(w, colorlogLen);
      }
      break;
    }
  }
  return new Uint8Array(w.buf);
}

function writePesAddendum(out: ByteWriter, palette: number[], trailingZero: boolean) {
  out.u8(palette.length === 0 ? 0xff : palette.length - 1);
  out.raw(palette);
  const written = 1 + palette.length;
  for (let i = written; i < 128; i++) {
    out.u8(0x20);
  }
  for (let p = 0; p < palette.length; p++) {
    for (let i = 0; i < 0x90; i++) out.u8(0x00);
  }
  for (const idx of palette) {
    const rgb = threadRgb(idx);
    out.u8(rgb[0]);
    out.u8(rgb[1]);
    out.u8(rgb[2]);
  }
  if (trailingZero) {
    out.u16(0x0000);
  }
}

function encodeLongAxis(d: number, isJump: boolean, out: number[]): void {
  const flag = isJump ? 0x90 : 0x80;
  const val = Math.round(d) & 0x0fff;
  out.push(flag | ((val >> 8) & 0x0f));
  out.push(val & 0xff);
}

function encodePecPair(dx: number, dy: number, isJump: boolean, out: number[]): void {
  let remX = Math.round(dx);
  let remY = Math.round(dy);
  while (Math.abs(remX) > 2047 || Math.abs(remY) > 2047) {
    const stepX = Math.max(-2047, Math.min(2047, remX));
    const stepY = Math.max(-2047, Math.min(2047, remY));
    encodeLongAxis(stepX, true, out);
    encodeLongAxis(stepY, true, out);
    remX -= stepX;
    remY -= stepY;
  }

  if (!isJump && remX >= -63 && remX <= 62 && remY >= -63 && remY <= 62) {
    out.push(remX & 0x7f);
    out.push(remY & 0x7f);
  } else {
    encodeLongAxis(remX, isJump, out);
    encodeLongAxis(remY, isJump, out);
  }
}

export function encodePecStitches(
  stitches: Stitch[],
  originX: number,
  originY: number,
): Uint8Array {
  const out: number[] = [];
  let curX = originX;
  let curY = originY;
  let curBlock = 0;
  let stopToggle = 2;

  for (const s of stitches) {
    while (curBlock < s.block) {
      out.push(0xfe, 0xb0, stopToggle);
      stopToggle = stopToggle === 2 ? 1 : 2;
      curBlock += 1;
    }

    const dx = s.x - curX;
    const dy = s.y - curY;
    const isJump = s.kind === 'jump';

    encodePecPair(dx, dy, isJump, out);

    curX = s.x;
    curY = s.y;
  }
  out.push(0xff, 0x00);
  return new Uint8Array(out);
}

function render1BitThumbnail(
  design: Design,
  blockFilter: number | null,
  stitches: Stitch[],
): Uint8Array {
  const buf = new Uint8Array(228);
  const sizeX = Math.max(1, design.max.x - design.min.x);
  const sizeY = Math.max(1, design.max.y - design.min.y);
  const scale = Math.min(42.0 / sizeX, 32.0 / sizeY);
  const ox = (48.0 - sizeX * scale) * 0.5;
  const oy = (38.0 - sizeY * scale) * 0.5;

  let prev: [number, number] | null = null;
  for (const s of stitches) {
    const px = Math.round((s.x - design.min.x) * scale + ox);
    const py = Math.round((s.y - design.min.y) * scale + oy);
    if (s.kind === 'stitch' && (blockFilter === null || blockFilter === s.block)) {
      if (prev) {
        const [x0, y0] = prev;
        const steps = Math.max(1, Math.abs(px - x0), Math.abs(py - y0));
        for (let k = 0; k <= steps; k++) {
          const x = x0 + Math.trunc(((px - x0) * k) / steps);
          const y = y0 + Math.trunc(((py - y0) * k) / steps);
          if (x >= 0 && x < 48 && y >= 0 && y < 38) {
            const byteIdx = y * 6 + Math.floor(x / 8);
            const bitIdx = x % 8;
            buf[byteIdx] |= 1 << bitIdx;
          }
        }
      }
    }
    prev = [px, py];
  }
  return buf;
}

function buildPec(stitches: Stitch[], palette: number[], name: string): Uint8Array {
  const design = buildDesign(stitches, palette);
  let minX = Number.MAX_SAFE_INTEGER;
  let minY = Number.MAX_SAFE_INTEGER;
  let maxX = Number.MIN_SAFE_INTEGER;
  let maxY = Number.MIN_SAFE_INTEGER;
  for (const s of stitches) {
    if (s.x < minX) minX = s.x;
    if (s.y < minY) minY = s.y;
    if (s.x > maxX) maxX = s.x;
    if (s.y > maxY) maxY = s.y;
  }
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  if (width > 32767 || height > 32767) {
    throw new Error('design is larger than 3276 mm; PEC cannot store it');
  }
  if (palette.length === 0 || palette.length > 255) {
    throw new Error('PEC supports 1 to 255 colour blocks');
  }

  const body = encodePecStitches(stitches, minX, minY);
  const pec = new ByteWriter();
  let label = '';
  for (let i = 0; i < name.length && label.length < 16; i++) {
    const c = name.charCodeAt(i);
    if (c >= 0x20 && c <= 0x7e) label += name[i];
  }
  pec.ascii(`LA:${label.padEnd(16, ' ')}`);
  pec.u8(0x0d);
  for (let i = 0; i < 11; i++) pec.u8(0x20);
  pec.u8(0x20);
  pec.u8(0xff);
  pec.u8(0x00);
  pec.u8(6);
  pec.u8(38);
  for (let i = 0; i < 12; i++) pec.u8(0x20);
  pec.u8(palette.length - 1);
  pec.raw(palette);
  while (pec.buf.length < PEC_HEADER_LEN) {
    pec.u8(0x20);
  }

  const thumbOffset = 20 + body.length;
  if (thumbOffset > 0xffffff) {
    throw new Error('stitch data exceeds 16 MiB PEC limit');
  }
  pec.u16(0x0000);
  pec.u24(thumbOffset);
  pec.u8(0x31);
  pec.u8(0xff);
  pec.u8(0xf0);
  pec.u16(width);
  pec.u16(height);
  pec.u16(0x01e0);
  pec.u16(0x01b0);
  pec.u16(0x0000);
  pec.u16(0x0000);

  pec.raw(body);
  pec.raw(render1BitThumbnail(design, null, stitches));
  for (let b = 0; b < palette.length; b++) {
    pec.raw(render1BitThumbnail(design, b, stitches));
  }
  return new Uint8Array(pec.buf);
}

export function buildPes(
  stitches: Stitch[],
  palette: number[],
  ver: PesVersion,
  name: string,
): Uint8Array {
  const pec = buildPec(stitches, palette, name);
  const body = pesHeaderBody(ver, stitches, palette, name);
  const pecOffset = 12 + body.length;

  const writer = new ByteWriter();
  writer.ascii(pesMagic(ver));
  writer.u32(pecOffset);
  writer.raw(body);
  writer.raw(pec);

  if (ver === 5) {
    writePesAddendum(writer, palette, false);
  } else if (ver >= 6) {
    writePesAddendum(writer, palette, true);
  }

  return new Uint8Array(writer.buf);
}

export function exportPes(
  layers: EmbroideryLayer[],
  ver: PesVersion,
  name: string,
  opt: OptimizeOptions | null,
): { bytes: Uint8Array; report: OptimizeReport | null } {
  const merged = mergeLayersData(layers);
  let stitches = merged.stitches;
  let palette = merged.palette;
  let report: OptimizeReport | null = null;
  if (opt) {
    const res = optimize(stitches, palette, opt);
    stitches = res.stitches;
    palette = res.palette;
    report = res.report;
  }
  const bytes = buildPes(stitches, palette, ver, name);
  return { bytes, report };
}
