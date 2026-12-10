import React from 'react';
import type {
  OptimizeOptions,
  OptimizeReport,
  VectorizeOptions,
} from '../types/embroidery';
import {
  HARD_MAX_STITCH_MM,
  PR680W_NEEDLES,
  reportMinutesAt,
  reportSavedPercent,
} from '../engine/optimize';

export const AboutDialog: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
    <div className="bg-[#242424] border border-[#444444] rounded shadow-2xl min-w-[280px]">
      <div className="px-3 py-1.5 border-b border-[#3a3a3a] flex items-center justify-between">
        <span className="text-xs font-semibold text-[#e5e5e5]">About</span>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[#aaaaaa] hover:text-white px-1"
        >
          ✕
        </button>
      </div>
      <div className="p-4 text-center">
        <h2 className="text-base font-semibold text-[#f0f0f0]">
          Pes viewer version 1.3 from Kapi
        </h2>
      </div>
    </div>
  </div>
);

interface VectorizeDialogProps {
  fileName: string;
  opts: VectorizeOptions;
  setOpts: (o: VectorizeOptions) => void;
  onVectorize: () => void;
  onCancel: () => void;
}

export const VectorizeDialog: React.FC<VectorizeDialogProps> = ({
  fileName,
  opts,
  setOpts,
  onVectorize,
  onCancel,
}) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
    <div className="bg-[#242424] border border-[#444444] rounded shadow-2xl w-[360px]">
      <div className="px-3 py-1.5 border-b border-[#3a3a3a] flex items-center justify-between">
        <span className="text-xs font-semibold text-[#e5e5e5]">Vectorize bitmap</span>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs text-[#aaaaaa] hover:text-white px-1"
        >
          ✕
        </button>
      </div>
      <div className="p-3 space-y-2.5 text-xs text-[#d4d4d4]">
        <div className="font-medium text-[#e5e5e5] truncate">{fileName}</div>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={1}
            max={16}
            step={1}
            value={opts.maxColors}
            onChange={(e) => setOpts({ ...opts, maxColors: parseInt(e.target.value, 10) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.maxColors} thread colours</span>
        </label>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={10}
            max={300}
            step={1}
            value={opts.targetMm}
            onChange={(e) => setOpts({ ...opts, targetMm: parseFloat(e.target.value) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.targetMm.toFixed(0)} size (mm)</span>
        </label>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={100}
            max={1000}
            step={10}
            value={opts.workSize}
            onChange={(e) => setOpts({ ...opts, workSize: parseInt(e.target.value, 10) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.workSize} detail (px)</span>
        </label>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={0.3}
            max={3.0}
            step={0.1}
            value={opts.tolerance}
            onChange={(e) => setOpts({ ...opts, tolerance: parseFloat(e.target.value) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.tolerance.toFixed(1)} simplify</span>
        </label>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={20}
            max={120}
            step={1}
            value={opts.cornerDeg}
            onChange={(e) => setOpts({ ...opts, cornerDeg: parseFloat(e.target.value) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.cornerDeg.toFixed(0)}° corner angle</span>
        </label>

        <label className="flex items-center justify-between gap-2">
          <input
            type="range"
            min={1}
            max={200}
            step={1}
            value={opts.minArea}
            onChange={(e) => setOpts({ ...opts, minArea: parseFloat(e.target.value) })}
            className="w-36 accent-[#3c8cdc]"
          />
          <span className="w-40 text-right">{opts.minArea.toFixed(0)} min. region area</span>
        </label>

        <label className="flex items-center gap-2 cursor-pointer pt-1">
          <input
            type="checkbox"
            checked={opts.dropLightBg}
            onChange={(e) => setOpts({ ...opts, dropLightBg: e.target.checked })}
            className="accent-[#3c8cdc]"
          />
          <span>Treat white as background</span>
        </label>

        <div className="flex items-center gap-2 pt-2">
          <button
            type="button"
            onClick={onVectorize}
            className="px-3 py-1 bg-[#005a9e] hover:bg-[#0b6ebd] text-white rounded font-medium"
          >
            Vectorize
          </button>
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1 bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  </div>
);

interface OptimizeDialogProps {
  opts: OptimizeOptions;
  setOpts: (o: OptimizeOptions) => void;
  optOnExport: boolean;
  setOptOnExport: (v: boolean) => void;
  report: OptimizeReport | null;
  onAnalyze: () => void;
  onApply: () => void;
  onClose: () => void;
}

export const OptimizeDialog: React.FC<OptimizeDialogProps> = ({
  opts,
  setOpts,
  optOnExport,
  setOptOnExport,
  report,
  onAnalyze,
  onApply,
  onClose,
}) => (
  <div className="fixed right-3 top-24 z-50 bg-[#242424] border border-[#444444] rounded shadow-2xl w-[390px]">
    <div className="px-3 py-1.5 border-b border-[#3a3a3a] flex items-center justify-between">
      <span className="text-xs font-semibold text-[#e5e5e5]">
        Optimize for Brother PR680W
      </span>
      <button
        type="button"
        onClick={onClose}
        className="text-xs text-[#aaaaaa] hover:text-white px-1"
      >
        ✕
      </button>
    </div>
    <div className="p-3 space-y-2 text-xs text-[#d4d4d4]">
      <label className="flex items-center justify-between gap-2">
        <input
          type="range"
          min={1.0}
          max={HARD_MAX_STITCH_MM}
          step={0.1}
          value={opts.maxStitchMm}
          onChange={(e) => setOpts({ ...opts, maxStitchMm: parseFloat(e.target.value) })}
          className="w-36 accent-[#3c8cdc]"
        />
        <span className="w-44 text-right">
          {opts.maxStitchMm.toFixed(1)} max stitch (mm)
        </span>
      </label>

      <label className="flex items-center justify-between gap-2">
        <input
          type="range"
          min={0.1}
          max={1.5}
          step={0.05}
          value={opts.minStitchMm}
          onChange={(e) => setOpts({ ...opts, minStitchMm: parseFloat(e.target.value) })}
          className="w-36 accent-[#3c8cdc]"
        />
        <span className="w-44 text-right">
          {opts.minStitchMm.toFixed(2)} min stitch (mm)
        </span>
      </label>

      <label className="flex items-center justify-between gap-2">
        <input
          type="range"
          min={0.02}
          max={0.5}
          step={0.01}
          value={opts.toleranceMm}
          onChange={(e) => setOpts({ ...opts, toleranceMm: parseFloat(e.target.value) })}
          className="w-36 accent-[#3c8cdc]"
        />
        <span className="w-44 text-right">
          {opts.toleranceMm.toFixed(2)} tolerance (mm)
        </span>
      </label>

      <label className="flex items-center justify-between gap-2">
        <input
          type="range"
          min={0.0}
          max={5.0}
          step={0.1}
          value={opts.joinGapMm}
          onChange={(e) => setOpts({ ...opts, joinGapMm: parseFloat(e.target.value) })}
          className="w-36 accent-[#3c8cdc]"
        />
        <span className="w-44 text-right">
          {opts.joinGapMm.toFixed(1)} bridge gaps up to (mm)
        </span>
      </label>

      <label className="flex items-center gap-2 cursor-pointer pt-1">
        <input
          type="checkbox"
          checked={opts.reorder}
          onChange={(e) => setOpts({ ...opts, reorder: e.target.checked })}
          className="accent-[#3c8cdc]"
        />
        <span>Reorder runs (shorter travel, fewer trims)</span>
      </label>

      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={opts.mergeColors}
          onChange={(e) => setOpts({ ...opts, mergeColors: e.target.checked })}
          className="accent-[#3c8cdc]"
        />
        <span>Merge identical colours (changes stacking order)</span>
      </label>

      <label className="flex items-center gap-2 cursor-pointer">
        <input
          type="checkbox"
          checked={optOnExport}
          onChange={(e) => setOptOnExport(e.target.checked)}
          className="accent-[#3c8cdc]"
        />
        <span>Optimize automatically when exporting PES</span>
      </label>

      <div className="flex items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onAnalyze}
          className="px-3 py-1 bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
        >
          Analyze
        </button>
        <button
          type="button"
          onClick={onApply}
          className="px-3 py-1 bg-[#005a9e] hover:bg-[#0b6ebd] text-white rounded font-medium"
        >
          Apply to layers
        </button>
      </div>

      {report && (
        <div className="pt-2 border-t border-[#3a3a3a] space-y-1 text-xs">
          <div>
            Stitches: {report.stitchesBefore} → {report.stitchesAfter} (
            {(-reportSavedPercent(report)).toFixed(0)}%)
          </div>
          <div>
            Jumps / trims: {report.jumpsBefore} → {report.jumpsAfter}
          </div>
          <div>
            Jump travel: {report.travelBeforeMm.toFixed(0)} →{' '}
            {report.travelAfterMm.toFixed(0)} mm
          </div>
          <div>
            Colour blocks: {report.blocksBefore} → {report.blocksAfter}
          </div>
          {report.distinctColors > PR680W_NEEDLES ? (
            <div className="text-[#ff7850]">
              {report.distinctColors} distinct colours: more than {PR680W_NEEDLES} needles, manual thread swaps needed
            </div>
          ) : (
            <div>
              {report.distinctColors} distinct colours (fits the {PR680W_NEEDLES} needles)
            </div>
          )}
          <div>Longest stitch: {report.longestStitchMm.toFixed(1)} mm</div>
          {report.hoop ? (
            <div>
              Size {report.widthMm.toFixed(0)} x {report.heightMm.toFixed(0)} mm → hoop{' '}
              {report.hoop}
            </div>
          ) : (
            <div className="text-[#ff7850]">
              Size {report.widthMm.toFixed(0)} x {report.heightMm.toFixed(0)} mm exceeds the 300 x 200 mm area
            </div>
          )}
          <div>≈ {reportMinutesAt(report, 800).toFixed(1)} min at 800 spm</div>
          {report.reorderSkipped && (
            <div className="text-[#e6a050]">Too many runs: reordering skipped.</div>
          )}
        </div>
      )}
    </div>
  </div>
);
