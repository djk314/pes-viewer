import React, { useEffect, useRef, useState } from 'react';
import type { PesVersion, ViewMode } from '../types/embroidery';
import { PES_VERSIONS, pesVersionLabel } from '../engine/pesIo';
import type { Rgb } from '../engine/palette';

interface Props {
  hasLayers: boolean;
  hasActiveLayer: boolean;
  hasClipboard: boolean;
  exportScale: number;
  setExportScale: (v: number) => void;
  mode: ViewMode;
  setMode: (m: ViewMode) => void;
  showJumps: boolean;
  setShowJumps: (v: boolean) => void;
  bg: Rgb;
  setBg: (c: Rgb) => void;
  onOpenBrowser: (addLayer: boolean) => void;
  onOpenSystemDialog: (addLayer: boolean) => void;
  onSavePes: (ver: PesVersion) => void;
  onSavePng: () => void;
  onSaveSvg: () => void;
  onCopyLayer: () => void;
  onCutLayer: () => void;
  onPasteLayer: () => void;
  onDeleteLayer: () => void;
  onOpenOptimizer: () => void;
  onFit: () => void;
  onActualSize: () => void;
  onOpenAbout: () => void;
}

type MenuKey = 'file' | 'edit' | 'tools' | 'view' | 'help' | null;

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

export const MenuBar: React.FC<Props> = ({
  hasLayers,
  hasActiveLayer,
  hasClipboard,
  exportScale,
  setExportScale,
  mode,
  setMode,
  showJumps,
  setShowJumps,
  bg,
  setBg,
  onOpenBrowser,
  onOpenSystemDialog,
  onSavePes,
  onSavePng,
  onSaveSvg,
  onCopyLayer,
  onCutLayer,
  onPasteLayer,
  onDeleteLayer,
  onOpenOptimizer,
  onFit,
  onActualSize,
  onOpenAbout,
}) => {
  const [openMenu, setOpenMenu] = useState<MenuKey>(null);
  const [pesSubOpen, setPesSubOpen] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setPesSubOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, []);

  const closeAll = () => {
    setOpenMenu(null);
    setPesSubOpen(false);
  };

  const menuBtnCls = (active: boolean) =>
    `px-2.5 py-1 text-xs rounded-sm ${
      active ? 'bg-[#353535] text-white' : 'text-[#d4d4d4] hover:bg-[#2c2c2c]'
    }`;

  const itemBtnCls = (enabled = true) =>
    `w-full text-left px-3 py-1.5 text-xs flex items-center justify-between gap-4 ${
      enabled
        ? 'text-[#e0e0e0] hover:bg-[#005a9e] hover:text-white'
        : 'text-[#666666] cursor-not-allowed'
    }`;

  return (
    <div
      ref={barRef}
      className="h-7 bg-[#1b1b1b] border-b border-[#333333] px-1.5 flex items-center gap-0.5 relative z-40"
    >
      {/* File */}
      <div className="relative">
        <button
          type="button"
          className={menuBtnCls(openMenu === 'file')}
          onClick={() => setOpenMenu(openMenu === 'file' ? null : 'file')}
          onMouseEnter={() => {
            if (openMenu !== null) setOpenMenu('file');
          }}
        >
          File
        </button>
        {openMenu === 'file' && (
          <div className="absolute left-0 top-full mt-0.5 w-64 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                onOpenBrowser(false);
                closeAll();
              }}
            >
              <span>Open…</span>
              <span className="text-[#8e8e8e]">Ctrl+O</span>
            </button>
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                onOpenSystemDialog(false);
                closeAll();
              }}
            >
              <span>Open with system dialog…</span>
            </button>
            <button
              type="button"
              disabled={!hasLayers}
              className={itemBtnCls(hasLayers)}
              onClick={() => {
                if (!hasLayers) return;
                onOpenBrowser(true);
                closeAll();
              }}
            >
              <span>Add layer…</span>
              <span className="text-[#8e8e8e]">Ctrl+Shift+O</span>
            </button>
            <div className="my-1 border-t border-[#383838]" />
            <div
              className="relative"
              onMouseEnter={() => hasLayers && setPesSubOpen(true)}
              onMouseLeave={() => setPesSubOpen(false)}
            >
              <button
                type="button"
                disabled={!hasLayers}
                className={itemBtnCls(hasLayers)}
                onClick={() => hasLayers && setPesSubOpen((v) => !v)}
              >
                <span>Save as PES</span>
                <span>▸</span>
              </button>
              {pesSubOpen && hasLayers && (
                <div className="absolute left-full top-0 ml-0.5 w-52 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
                  {PES_VERSIONS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={itemBtnCls()}
                      onClick={() => {
                        onSavePes(v);
                        closeAll();
                      }}
                    >
                      <span>{pesVersionLabel(v)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="px-3 py-1.5 text-xs flex items-center justify-between gap-2 text-[#d4d4d4]">
              <span>PNG scale</span>
              <div className="flex items-center gap-1">
                <span className="text-[#999999]">x</span>
                <input
                  type="number"
                  min={1}
                  max={8}
                  step={0.5}
                  disabled={!hasLayers}
                  value={exportScale}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!Number.isNaN(val)) {
                      setExportScale(Math.max(1, Math.min(8, val)));
                    }
                  }}
                  className="w-16 bg-[#151515] border border-[#444444] rounded px-1.5 py-0.5 text-right text-xs disabled:opacity-40"
                />
              </div>
            </div>
            <button
              type="button"
              disabled={!hasLayers}
              className={itemBtnCls(hasLayers)}
              onClick={() => {
                if (!hasLayers) return;
                onSavePng();
                closeAll();
              }}
            >
              <span>Export PNG…</span>
            </button>
            <button
              type="button"
              disabled={!hasLayers}
              className={itemBtnCls(hasLayers)}
              onClick={() => {
                if (!hasLayers) return;
                onSaveSvg();
                closeAll();
              }}
            >
              <span>Export active layer as SVG…</span>
            </button>
          </div>
        )}
      </div>

      {/* Edit */}
      <div className="relative">
        <button
          type="button"
          className={menuBtnCls(openMenu === 'edit')}
          onClick={() => setOpenMenu(openMenu === 'edit' ? null : 'edit')}
          onMouseEnter={() => {
            if (openMenu !== null) setOpenMenu('edit');
          }}
        >
          Edit
        </button>
        {openMenu === 'edit' && (
          <div className="absolute left-0 top-full mt-0.5 w-52 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
            <button
              type="button"
              disabled={!hasActiveLayer}
              className={itemBtnCls(hasActiveLayer)}
              onClick={() => {
                if (!hasActiveLayer) return;
                onCopyLayer();
                closeAll();
              }}
            >
              <span>Copy layer</span>
              <span className="text-[#8e8e8e]">Ctrl+C</span>
            </button>
            <button
              type="button"
              disabled={!hasActiveLayer}
              className={itemBtnCls(hasActiveLayer)}
              onClick={() => {
                if (!hasActiveLayer) return;
                onCutLayer();
                closeAll();
              }}
            >
              <span>Cut layer</span>
              <span className="text-[#8e8e8e]">Ctrl+X</span>
            </button>
            <button
              type="button"
              disabled={!hasClipboard}
              className={itemBtnCls(hasClipboard)}
              onClick={() => {
                if (!hasClipboard) return;
                onPasteLayer();
                closeAll();
              }}
            >
              <span>Paste layer</span>
              <span className="text-[#8e8e8e]">Ctrl+V</span>
            </button>
            <div className="my-1 border-t border-[#383838]" />
            <button
              type="button"
              disabled={!hasActiveLayer}
              className={itemBtnCls(hasActiveLayer)}
              onClick={() => {
                if (!hasActiveLayer) return;
                onDeleteLayer();
                closeAll();
              }}
            >
              <span>Delete layer</span>
            </button>
          </div>
        )}
      </div>

      {/* Tools */}
      <div className="relative">
        <button
          type="button"
          className={menuBtnCls(openMenu === 'tools')}
          onClick={() => setOpenMenu(openMenu === 'tools' ? null : 'tools')}
          onMouseEnter={() => {
            if (openMenu !== null) setOpenMenu('tools');
          }}
        >
          Tools
        </button>
        {openMenu === 'tools' && (
          <div className="absolute left-0 top-full mt-0.5 w-52 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
            <button
              type="button"
              disabled={!hasLayers}
              className={itemBtnCls(hasLayers)}
              onClick={() => {
                if (!hasLayers) return;
                onOpenOptimizer();
                closeAll();
              }}
            >
              <span>Optimize for PR680W…</span>
            </button>
          </div>
        )}
      </div>

      {/* View */}
      <div className="relative">
        <button
          type="button"
          className={menuBtnCls(openMenu === 'view')}
          onClick={() => setOpenMenu(openMenu === 'view' ? null : 'view')}
          onMouseEnter={() => {
            if (openMenu !== null) setOpenMenu('view');
          }}
        >
          View
        </button>
        {openMenu === 'view' && (
          <div className="absolute left-0 top-full mt-0.5 w-56 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                setMode('embroidery');
                closeAll();
              }}
            >
              <span>{mode === 'embroidery' ? '● ' : '○ '}3D embroidery</span>
            </button>
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                setMode('flat');
                closeAll();
              }}
            >
              <span>{mode === 'flat' ? '● ' : '○ '}Flat 2D</span>
            </button>
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                setShowJumps(!showJumps);
                closeAll();
              }}
            >
              <span>{showJumps ? '☑ ' : '☐ '}Show thread links (jumps)</span>
            </button>
            <div className="my-1 border-t border-[#383838]" />
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                onFit();
                closeAll();
              }}
            >
              <span>Fit to window</span>
              <span className="text-[#8e8e8e]">F</span>
            </button>
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                onActualSize();
                closeAll();
              }}
            >
              <span>Actual size</span>
            </button>
            <div className="my-1 border-t border-[#383838]" />
            <label className="px-3 py-1.5 text-xs flex items-center justify-between text-[#e0e0e0] cursor-pointer">
              <span>Background</span>
              <input
                type="color"
                value={rgbToHex(bg)}
                onChange={(e) => setBg(hexToRgb(e.target.value))}
                className="w-7 h-5 bg-transparent border border-[#555555] rounded cursor-pointer"
              />
            </label>
          </div>
        )}
      </div>

      {/* Help */}
      <div className="relative">
        <button
          type="button"
          className={menuBtnCls(openMenu === 'help')}
          onClick={() => setOpenMenu(openMenu === 'help' ? null : 'help')}
          onMouseEnter={() => {
            if (openMenu !== null) setOpenMenu('help');
          }}
        >
          Help
        </button>
        {openMenu === 'help' && (
          <div className="absolute left-0 top-full mt-0.5 w-36 bg-[#242424] border border-[#424242] rounded shadow-xl py-1">
            <button
              type="button"
              className={itemBtnCls()}
              onClick={() => {
                onOpenAbout();
                closeAll();
              }}
            >
              <span>About</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
