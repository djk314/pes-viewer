import React from 'react';
import type { EmbroideryLayer } from '../types/embroidery';
import { layerBaseSize } from '../engine/design';

interface Props {
  layers: EmbroideryLayer[];
  activeLayerIdx: number | null;
  onSelectLayer: (idx: number) => void;
  onUpdateLayer: (idx: number, fn: (l: EmbroideryLayer) => EmbroideryLayer) => void;
  onSwapLayers: (a: number, b: number) => void;
  onRemoveLayer: (idx: number) => void;
  onAddLayer: () => void;
  lockAspect: boolean;
  setLockAspect: (v: boolean) => void;
}

export const LayersPanel: React.FC<Props> = ({
  layers,
  activeLayerIdx,
  onSelectLayer,
  onUpdateLayer,
  onSwapLayers,
  onRemoveLayer,
  onAddLayer,
  lockAspect,
  setLockAspect,
}) => {
  const count = layers.length;
  const indices = Array.from({ length: count }, (_, i) => count - 1 - i);

  return (
    <aside className="w-[265px] shrink-0 bg-[#1b1b1b] border-l border-[#333333] flex flex-col h-full">
      <div className="px-2.5 py-1.5 border-b border-[#333333] flex items-center gap-2">
        <span className="font-semibold text-[#e5e5e5]">Layers</span>
        <button
          type="button"
          onClick={onAddLayer}
          className="px-2 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded text-[#e0e0e0]"
        >
          + Add
        </button>
        <label className="ml-auto flex items-center gap-1 text-xs text-[#cccccc] cursor-pointer">
          <input
            type="checkbox"
            checked={lockAspect}
            onChange={(e) => setLockAspect(e.target.checked)}
            className="accent-[#3c8cdc]"
          />
          Lock ratio
        </label>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
        {indices.map((idx) => {
          const layer = layers[idx];
          const isActive = activeLayerIdx === idx;
          const base = layerBaseSize(layer);
          const xMm = +(layer.offsetX / 10).toFixed(1);
          const yMm = +(layer.offsetY / 10).toFixed(1);
          const rotDeg = +layer.rotation.toFixed(1);
          const wMm = +((base.x * layer.scaleX) / 10).toFixed(1);
          const hMm = +((base.y * layer.scaleY) / 10).toFixed(1);

          return (
            <div
              key={layer.id}
              className={`rounded border p-2 space-y-1.5 ${
                isActive
                  ? 'bg-[#005a9e]/30 border-[#3ca0ff]/60'
                  : 'bg-[#222222] border-[#333333]'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={layer.visible}
                  onChange={(e) =>
                    onUpdateLayer(idx, (l) => ({ ...l, visible: e.target.checked }))
                  }
                  className="accent-[#3c8cdc]"
                  title="Toggle layer visibility"
                />
                <button
                  type="button"
                  onClick={() => onSelectLayer(idx)}
                  className={`flex-1 text-left truncate px-1.5 py-0.5 rounded text-xs ${
                    isActive
                      ? 'bg-[#005a9e]/60 text-white font-medium'
                      : 'hover:bg-[#303030] text-[#d4d4d4]'
                  }`}
                  title={layer.name}
                >
                  {layer.name}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-xs">
                <label className="flex items-center gap-1 text-[#b8b8b8]">
                  <span className="w-4">X:</span>
                  <input
                    type="number"
                    step={0.5}
                    value={xMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateLayer(idx, (l) => ({ ...l, offsetX: Math.round(val * 10) }));
                      }
                    }}
                    className="w-full bg-[#151515] border border-[#3a3a3a] rounded px-1 py-0.5 text-[#e0e0e0] text-right"
                  />
                  <span className="text-[10px] text-[#888888]">mm</span>
                </label>
                <label className="flex items-center gap-1 text-[#b8b8b8]">
                  <span className="w-4">Y:</span>
                  <input
                    type="number"
                    step={0.5}
                    value={yMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdateLayer(idx, (l) => ({ ...l, offsetY: Math.round(val * 10) }));
                      }
                    }}
                    className="w-full bg-[#151515] border border-[#3a3a3a] rounded px-1 py-0.5 text-[#e0e0e0] text-right"
                  />
                  <span className="text-[10px] text-[#888888]">mm</span>
                </label>
              </div>

              <div className="flex items-center gap-1 text-xs text-[#b8b8b8]">
                <span className="w-7">Rot:</span>
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={360}
                  value={rotDeg}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) {
                      const norm = ((val % 360) + 360) % 360;
                      onUpdateLayer(idx, (l) => ({ ...l, rotation: norm }));
                    }
                  }}
                  className="w-20 bg-[#151515] border border-[#3a3a3a] rounded px-1 py-0.5 text-[#e0e0e0] text-right"
                />
                <span className="text-[10px] text-[#888888]">°</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-xs">
                <label className="flex items-center gap-1 text-[#b8b8b8]">
                  <span className="w-4">W:</span>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={1000}
                    value={wMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val > 0) {
                        const newSx = Math.max(0.05, Math.min(20, (val * 10) / base.x));
                        onUpdateLayer(idx, (l) => ({
                          ...l,
                          scaleX: newSx,
                          scaleY: lockAspect ? newSx : l.scaleY,
                        }));
                      }
                    }}
                    className="w-full bg-[#151515] border border-[#3a3a3a] rounded px-1 py-0.5 text-[#e0e0e0] text-right"
                  />
                  <span className="text-[10px] text-[#888888]">mm</span>
                </label>
                <label className="flex items-center gap-1 text-[#b8b8b8]">
                  <span className="w-4">H:</span>
                  <input
                    type="number"
                    step={0.5}
                    min={1}
                    max={1000}
                    value={hMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (!Number.isNaN(val) && val > 0) {
                        const newSy = Math.max(0.05, Math.min(20, (val * 10) / base.y));
                        onUpdateLayer(idx, (l) => ({
                          ...l,
                          scaleY: newSy,
                          scaleX: lockAspect ? newSy : l.scaleX,
                        }));
                      }
                    }}
                    className="w-full bg-[#151515] border border-[#3a3a3a] rounded px-1 py-0.5 text-[#e0e0e0] text-right"
                  />
                  <span className="text-[10px] text-[#888888]">mm</span>
                </label>
              </div>

              <div className="flex items-center gap-1 pt-0.5 text-xs">
                <span className="text-[#9a9a9a] mr-auto">
                  {Math.round(layer.scaleX * 100)}% × {Math.round(layer.scaleY * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateLayer(idx, (l) => ({
                      ...l,
                      offsetX: 0,
                      offsetY: 0,
                      scaleX: 1,
                      scaleY: 1,
                      rotation: 0,
                    }))
                  }
                  className="px-1.5 py-0.5 bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded text-[11px]"
                >
                  Reset
                </button>
                {idx + 1 < count && (
                  <button
                    type="button"
                    onClick={() => onSwapLayers(idx, idx + 1)}
                    className="px-1.5 py-0.5 bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded text-[11px]"
                    title="Move layer up"
                  >
                    ↑
                  </button>
                )}
                {idx > 0 && (
                  <button
                    type="button"
                    onClick={() => onSwapLayers(idx, idx - 1)}
                    className="px-1.5 py-0.5 bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded text-[11px]"
                    title="Move layer down"
                  >
                    ↓
                  </button>
                )}
                {count > 1 && (
                  <button
                    type="button"
                    onClick={() => onRemoveLayer(idx)}
                    className="px-1.5 py-0.5 bg-[#2b2b2b] hover:bg-[#552b2b] border border-[#444444] rounded text-[11px]"
                    title="Delete layer"
                  >
                    ✕
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
