import React from 'react';
import type { ViewMode } from '../types/embroidery';
import type { Rgb } from '../engine/palette';

interface Props {
  hasLayers: boolean;
  hasActiveLayer: boolean;
  fileCount: number;
  nodeEditMode: boolean;
  hasSelectedNode: boolean;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  density: number;
  setDensity: (v: number) => void;
  showJumps: boolean;
  setShowJumps: (v: boolean) => void;
  bg: Rgb;
  setBg: (c: Rgb) => void;
  onAddLayer: () => void;
  onStep: (delta: number) => void;
  onToggleNodeEdit: () => void;
  onToggleNodeBezier: () => void;
  onDeleteNode: () => void;
  onFit: () => void;
  onActualSize: () => void;
}

function rgbToHex(c: Rgb): string {
  return (
    '#' +
    c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')
  );
}

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

export const Toolbar: React.FC<Props> = ({
  hasLayers,
  hasActiveLayer,
  fileCount,
  nodeEditMode,
  hasSelectedNode,
  mode,
  setMode,
  density,
  setDensity,
  showJumps,
  setShowJumps,
  bg,
  setBg,
  onAddLayer,
  onStep,
  onToggleNodeEdit,
  onToggleNodeBezier,
  onDeleteNode,
  onFit,
  onActualSize,
}) => {
  const btnCls =
    'px-2 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#424242] rounded text-[#e0e0e0] disabled:opacity-40 disabled:pointer-events-none';

  const segCls = (active: boolean) =>
    `px-2 py-0.5 text-xs rounded border ${
      active
        ? 'bg-[#005a9e] border-[#3ca0ff] text-white'
        : 'bg-[#252525] border-[#3e3e3e] text-[#cfcfcf] hover:bg-[#323232]'
    }`;

  return (
    <div className="bg-[#1b1b1b] border-b border-[#333333] px-2 py-1 flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={!hasLayers}
        onClick={onAddLayer}
        className={btnCls}
      >
        + Layer…
      </button>
      <button
        type="button"
        disabled={fileCount <= 1}
        onClick={() => onStep(-1)}
        className={btnCls}
      >
        Prev
      </button>
      <button
        type="button"
        disabled={fileCount <= 1}
        onClick={() => onStep(1)}
        className={btnCls}
      >
        Next
      </button>

      <div className="h-4 w-px bg-[#383838] mx-0.5" />

      <button
        type="button"
        disabled={!hasActiveLayer}
        onClick={onToggleNodeEdit}
        className={`${segCls(nodeEditMode)} disabled:opacity-40 disabled:pointer-events-none`}
        title="Edit anchor points and Bezier curves of active layer"
      >
        ✎ Edit Nodes
      </button>

      {nodeEditMode && (
        <>
          <button
            type="button"
            disabled={!hasSelectedNode}
            onClick={onToggleNodeBezier}
            className={btnCls}
            title="Toggle node between Bezier curve and sharp corner"
          >
            Curve / Line
          </button>
          <button
            type="button"
            disabled={!hasSelectedNode}
            onClick={onDeleteNode}
            className={btnCls}
            title="Delete selected node (Del)"
          >
            Delete Node
          </button>
        </>
      )}

      <div className="h-4 w-px bg-[#383838] mx-0.5" />

      <button type="button" onClick={onFit} className={btnCls}>
        Fit
      </button>
      <button type="button" onClick={onActualSize} className={btnCls}>
        Actual size
      </button>

      <div className="h-4 w-px bg-[#383838] mx-0.5" />

      <button
        type="button"
        onClick={() => setMode('embroidery')}
        className={segCls(mode === 'embroidery')}
      >
        Embroidery
      </button>
      <button
        type="button"
        onClick={() => setMode('flat')}
        className={segCls(mode === 'flat')}
      >
        Flat 2D
      </button>

      <div
        className={`flex items-center gap-1.5 ml-1 ${
          mode !== 'embroidery' ? 'opacity-40 pointer-events-none' : ''
        }`}
      >
        <input
          type="range"
          min={0.05}
          max={1.0}
          step={0.01}
          value={density}
          onChange={(e) => setDensity(parseFloat(e.target.value))}
          className="w-24 accent-[#3c8cdc]"
        />
        <span className="text-xs text-[#cccccc] w-16">
          {Math.round(density * 100)}% density
        </span>
      </div>

      <label className="flex items-center gap-1 text-xs text-[#d4d4d4] cursor-pointer ml-1">
        <input
          type="checkbox"
          checked={showJumps}
          onChange={(e) => setShowJumps(e.target.checked)}
          className="accent-[#3c8cdc]"
        />
        Jumps
      </label>

      <div className="flex items-center gap-1 ml-1 text-xs text-[#d4d4d4]">
        <span>Bg</span>
        <input
          type="color"
          value={rgbToHex(bg)}
          onChange={(e) => setBg(hexToRgb(e.target.value))}
          className="w-6 h-5 bg-transparent border border-[#444444] rounded cursor-pointer"
        />
      </div>
    </div>
  );
};
