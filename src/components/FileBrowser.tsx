import React, { useEffect, useState } from 'react';
import type { ThumbData, WorkspaceFile } from '../types/embroidery';
import { buildDesign, sampleVectorPathsToStitches } from '../engine/design';
import { parsePes } from '../engine/pesIo';
import { parseSvgToVectorPaths } from '../engine/svgIo';
import { defaultVectorizeOptions, vectorizePngBytes } from '../engine/vectorize';
import { renderPreviewDataUrl } from '../engine/renderer';

const THUMB_SIZE = 160;
const PREVIEW_SIZE = 480;

interface Props {
  files: WorkspaceFile[];
  currentFileId: string | null;
  addAsLayer: boolean;
  onOpenFile: (file: WorkspaceFile, append: boolean) => void;
  onSystemDialog: (append: boolean) => void;
  onClose: () => void;
}

function shortName(name: string): string {
  if (name.length > 22) {
    return `${name.slice(0, 20)}...`;
  }
  return name;
}

async function generateThumb(file: WorkspaceFile, size: number): Promise<ThumbData> {
  try {
    let stitches;
    let palette;
    if (file.ext === 'png') {
      const opt = { ...defaultVectorizeOptions(), workSize: 200 };
      const paths = await vectorizePngBytes(file.bytes, opt);
      const sampled = sampleVectorPathsToStitches(paths);
      if (sampled.stitches.length === 0) throw new Error('no stitches generated from PNG');
      stitches = sampled.stitches;
      palette = sampled.palette;
    } else if (file.ext === 'svg') {
      const paths = parseSvgToVectorPaths(file.bytes);
      const sampled = sampleVectorPathsToStitches(paths);
      if (sampled.stitches.length === 0) throw new Error('no stitches found in SVG');
      stitches = sampled.stitches;
      palette = sampled.palette;
    } else {
      const parsed = parsePes(file.bytes);
      stitches = parsed.stitches;
      palette = parsed.palette;
    }
    const d = buildDesign(stitches, palette);
    const dataUrl = renderPreviewDataUrl(d, size, [215, 215, 220]);
    const wMm = (d.max.x - d.min.x) / 10;
    const hMm = (d.max.y - d.min.y) / 10;
    return {
      dataUrl,
      info: `${d.stitchCount} stitches | ${d.colorBlocks} colors\n${wMm.toFixed(1)} x ${hMm.toFixed(1)} mm | ${file.sizeKb.toFixed(1)} KB`,
    };
  } catch (err) {
    return {
      dataUrl: null,
      info: err instanceof Error ? err.message : String(err),
    };
  }
}

export const FileBrowser: React.FC<Props> = ({
  files,
  currentFileId,
  addAsLayer,
  onOpenFile,
  onSystemDialog,
  onClose,
}) => {
  const [folderFilter, setFolderFilter] = useState<'all' | 'samples' | 'opened'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(currentFileId);
  const [thumbs, setThumbs] = useState<Record<string, ThumbData>>({});
  const [preview, setPreview] = useState<{ id: string; thumb: ThumbData } | null>(null);

  const visibleFiles = files.filter((f) =>
    folderFilter === 'all' ? true : f.folder === folderFilter,
  );
  const selectedFile = files.find((f) => f.id === selectedId) ?? null;

  useEffect(() => {
    let cancelled = false;
    const missing = visibleFiles.filter((f) => !(f.id in thumbs));
    if (missing.length === 0) return;

    (async () => {
      for (const f of missing) {
        const t = await generateThumb(f, THUMB_SIZE);
        if (cancelled) return;
        setThumbs((prev) => ({ ...prev, [f.id]: t }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visibleFiles, thumbs]);

  useEffect(() => {
    if (!selectedFile) {
      setPreview(null);
      return;
    }
    if (preview && preview.id === selectedFile.id) return;
    let cancelled = false;
    generateThumb(selectedFile, PREVIEW_SIZE).then((t) => {
      if (!cancelled) setPreview({ id: selectedFile.id, thumb: t });
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFile, preview]);

  const pathDisplay =
    folderFilter === 'all'
      ? '/workspace'
      : folderFilter === 'samples'
        ? '/workspace/samples'
        : '/workspace/opened';

  return (
    <div className="flex-1 flex flex-col bg-[#1e1e1e] h-full overflow-hidden">
      {/* Top browser bar */}
      <div className="px-2 py-1.5 border-b border-[#333333] flex items-center gap-1.5 bg-[#1b1b1b]">
        <button
          type="button"
          onClick={() => setFolderFilter('all')}
          className="px-2 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
        >
          Up
        </button>
        <button
          type="button"
          onClick={() => setFolderFilter('all')}
          className="px-2 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
        >
          Home
        </button>
        <input
          type="text"
          readOnly
          value={pathDisplay}
          className="flex-1 bg-[#141414] border border-[#3a3a3a] rounded px-2 py-0.5 text-xs text-[#d0d0d0]"
        />
        <button
          type="button"
          onClick={() => onSystemDialog(addAsLayer)}
          className="px-2.5 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
        >
          System dialog...
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-2.5 py-0.5 text-xs bg-[#2b2b2b] hover:bg-[#3a3a3a] border border-[#444444] rounded"
        >
          Close
        </button>
      </div>

      {/* Body: Places | Grid | Preview */}
      <div className="flex-1 flex overflow-hidden">
        {/* Places left panel */}
        <div className="w-[170px] shrink-0 border-r border-[#333333] bg-[#1a1a1a] p-2 space-y-1">
          <div className="text-xs font-semibold text-[#e5e5e5] mb-1">Places</div>
          {(
            [
              ['All Files', 'all'],
              ['Samples', 'samples'],
              ['Opened Files', 'opened'],
            ] as const
          ).map(([label, key]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFolderFilter(key)}
              className={`w-full text-left px-2 py-1 rounded text-xs ${
                folderFilter === key
                  ? 'bg-[#005a9e] text-white'
                  : 'text-[#d4d4d4] hover:bg-[#2c2c2c]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Center thumbnail grid */}
        <div className="flex-1 overflow-y-auto p-3">
          {visibleFiles.length === 0 ? (
            <div className="text-xs text-[#999999] p-4">
              No .pes, .svg, or .png files here. Use &ldquo;System dialog...&rdquo; or drop files onto the canvas.
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {visibleFiles.map((f) => {
                const isSel = selectedId === f.id;
                const th = thumbs[f.id];
                return (
                  <button
                    key={f.id}
                    type="button"
                    title={f.name}
                    onClick={() => setSelectedId(f.id)}
                    onDoubleClick={() => onOpenFile(f, addAsLayer)}
                    className={`w-[176px] h-[194px] p-2 rounded flex flex-col items-center justify-between text-center ${
                      isSel
                        ? 'bg-[#005a9e]/70'
                        : 'hover:bg-[#2c2c2c]'
                    }`}
                  >
                    <div className="w-[160px] h-[160px] bg-[#3c3c3c] rounded-sm overflow-hidden flex items-center justify-center">
                      {th?.dataUrl ? (
                        <img
                          src={th.dataUrl}
                          alt={f.name}
                          className="w-full h-full object-contain"
                        />
                      ) : th ? (
                        <span className="text-xs text-[#f87171]">unreadable</span>
                      ) : (
                        <span className="text-xs text-[#888888]">loading…</span>
                      )}
                    </div>
                    <span className="text-xs text-[#e0e0e0] truncate w-full">
                      {shortName(f.name)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right preview panel */}
        <div className="w-[320px] shrink-0 border-l border-[#333333] bg-[#1a1a1a] p-3 flex flex-col gap-2 overflow-y-auto">
          {!selectedFile ? (
            <div className="text-xs text-[#a0a0a0] mt-2 leading-relaxed">
              Select a file to preview it.
              <br />
              Double-click to open.
            </div>
          ) : (
            <>
              <div className="text-sm font-semibold text-[#e5e5e5] truncate">
                {shortName(selectedFile.name)}
              </div>
              <div className="w-full aspect-square bg-[#2c2c2c] rounded overflow-hidden flex items-center justify-center">
                {preview && preview.id === selectedFile.id && preview.thumb.dataUrl ? (
                  <img
                    src={preview.thumb.dataUrl}
                    alt={selectedFile.name}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <span className="text-xs text-[#999999]">Rendering preview…</span>
                )}
              </div>
              {preview && preview.id === selectedFile.id && (
                <pre className="text-xs text-[#c8c8c8] whitespace-pre-wrap font-sans">
                  {preview.thumb.info}
                </pre>
              )}
              <button
                type="button"
                onClick={() => onOpenFile(selectedFile, addAsLayer)}
                className="mt-1 px-3 py-1.5 text-xs bg-[#005a9e] hover:bg-[#0b6ebd] text-white rounded font-medium self-start"
              >
                {addAsLayer ? 'Add Layer' : 'Open'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
