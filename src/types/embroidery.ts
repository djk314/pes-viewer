export type StitchKind = 'stitch' | 'jump';

export interface Stitch {
  /** Absolute position in 0.1 mm units (y grows downward). */
  x: number;
  y: number;
  kind: StitchKind;
  /** Color block index (incremented on every color change). */
  block: number;
}

export interface Pos2 {
  x: number;
  y: number;
}

export interface VectorNode {
  /** Anchor position in PEC units (0.1 mm). */
  pos: Pos2;
  /** Incoming handle relative to `pos` ({x:0, y:0} if straight segment). */
  handleIn: Pos2;
  /** Outgoing handle relative to `pos` ({x:0, y:0} if straight segment). */
  handleOut: Pos2;
}

export interface VectorPath {
  color: number;
  nodes: VectorNode[];
  closed: boolean;
}

export interface Run {
  color: number;
  pts: Pos2[];
  /** Per stitch (`pts.length - 1` values): 0 = isolated line, 1 = dense fill. */
  fill: number[];
}

export interface Design {
  runs: Run[];
  jumps: [Pos2, Pos2][];
  min: Pos2;
  max: Pos2;
  stitchCount: number;
  colorBlocks: number;
}

export interface EmbroideryLayer {
  id: string;
  name: string;
  stitches: Stitch[];
  palette: number[];
  design: Design;
  vectorPaths: VectorPath[] | null;
  offsetX: number;
  offsetY: number;
  scaleX: number;
  scaleY: number;
  rotation: number; // degrees 0..360
  visible: boolean;
}

export type ViewMode = 'embroidery' | 'flat';

export type PesVersion = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface OptimizeOptions {
  maxStitchMm: number;
  minStitchMm: number;
  toleranceMm: number;
  joinGapMm: number;
  reorder: boolean;
  mergeColors: boolean;
}

export interface OptimizeReport {
  stitchesBefore: number;
  stitchesAfter: number;
  jumpsBefore: number;
  jumpsAfter: number;
  blocksBefore: number;
  blocksAfter: number;
  distinctColors: number;
  travelBeforeMm: number;
  travelAfterMm: number;
  longestStitchMm: number;
  widthMm: number;
  heightMm: number;
  hoop: string | null;
  reorderSkipped: boolean;
}

export interface VectorizeOptions {
  maxColors: number;
  workSize: number;
  tolerance: number;
  cornerDeg: number;
  minArea: number;
  dropLightBg: boolean;
  targetMm: number;
}

export interface NodeSelection {
  pathIdx: number;
  nodeIdx: number;
}

export interface WorkspaceFile {
  id: string;
  name: string;
  folder: 'samples' | 'opened';
  ext: 'pes' | 'svg' | 'png';
  bytes: Uint8Array;
  sizeKb: number;
}

export interface ThumbData {
  dataUrl: string | null;
  info: string;
}
