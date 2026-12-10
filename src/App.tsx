import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  EmbroideryLayer,
  NodeSelection,
  OptimizeOptions,
  OptimizeReport,
  PesVersion,
  Pos2,
  VectorizeOptions,
  ViewMode,
  WorkspaceFile,
} from './types/embroidery';
import {
  ACTUAL_SIZE_ZOOM,
  buildDesign,
  combinedBounds,
  ensureLayerVectorPaths,
  layerFromPaths,
  layerTransformPoint,
  makeLayerFromStitches,
  mergeLayersData,
  rebuildLayerFromVectorPaths,
} from './engine/design';
import { detectPesVersion, exportPes, parsePes, pesVersionLabel } from './engine/pesIo';
import { parseSvgToVectorPaths, pathsToSvg, transformPaths } from './engine/svgIo';
import { defaultOptimizeOptions, optimize } from './engine/optimize';
import { defaultVectorizeOptions, vectorizePngBytes } from './engine/vectorize';
import { exportPngBlob } from './engine/renderer';
import { createInitialWorkspaceFiles } from './engine/samples';
import type { Rgb } from './engine/palette';
import { MenuBar } from './components/MenuBar';
import { Toolbar } from './components/Toolbar';
import { CanvasViewport } from './components/CanvasViewport';
import { LayersPanel } from './components/LayersPanel';
import { FileBrowser } from './components/FileBrowser';
import { AboutDialog, OptimizeDialog, VectorizeDialog } from './components/Dialogs';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function getExt(name: string): 'pes' | 'svg' | 'png' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pes')) return 'pes';
  if (lower.endsWith('.svg')) return 'svg';
  if (lower.endsWith('.png')) return 'png';
  return null;
}

function fileStem(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function App() {
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceFile[]>([]);
  const [currentFileId, setCurrentFileId] = useState<string | null>(null);
  const [layers, setLayers] = useState<EmbroideryLayer[]>([]);
  const [activeLayerIdx, setActiveLayerIdx] = useState<number | null>(null);
  const [clipboard, setClipboard] = useState<EmbroideryLayer | null>(null);

  const [lockAspect, setLockAspect] = useState(true);
  const [nodeEditMode, setNodeEditMode] = useState(false);
  const [selectedNode, setSelectedNode] = useState<NodeSelection | null>(null);

  const [zoom, setZoom] = useState(1.0);
  const [offset, setOffset] = useState<Pos2>({ x: 0, y: 0 });
  const [fitPending, setFitPending] = useState(true);

  const [bg, setBg] = useState<Rgb>([190, 190, 195]);
  const [density, setDensity] = useState(1.0);
  const [showJumps, setShowJumps] = useState(false);
  const [mode, setMode] = useState<ViewMode>('embroidery');
  const [exportScale, setExportScale] = useState(3.0);

  const [browserState, setBrowserState] = useState<{ open: boolean; addAsLayer: boolean }>({
    open: false,
    addAsLayer: false,
  });
  const [showAbout, setShowAbout] = useState(false);
  const [traceDialog, setTraceDialog] = useState<{
    file: WorkspaceFile;
    opts: VectorizeOptions;
    append: boolean;
  } | null>(null);

  const [optDialog, setOptDialog] = useState(false);
  const [optOpts, setOptOpts] = useState<OptimizeOptions>(defaultOptimizeOptions);
  const [optOnExport, setOptOnExport] = useState(true);
  const [optReport, setOptReport] = useState<OptimizeReport | null>(null);
  const [status, setStatus] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingInputAppendRef = useRef<boolean>(false);

  const installLayer = useCallback(
    (layer: EmbroideryLayer, file: WorkspaceFile, append: boolean) => {
      if (!append) {
        setLayers([layer]);
        setActiveLayerIdx(0);
        setCurrentFileId(file.id);
        setFitPending(true);
      } else {
        setLayers((prev) => {
          const next = [...prev, layer];
          setActiveLayerIdx(next.length - 1);
          return next;
        });
      }
      setSelectedNode(null);
      setBrowserState((b) => ({ ...b, open: false }));
    },
    [],
  );

  const loadWorkspaceFile = useCallback(
    (file: WorkspaceFile, append: boolean) => {
      if (file.ext === 'png') {
        setBrowserState((b) => ({ ...b, open: false }));
        setTraceDialog({ file, opts: defaultVectorizeOptions(), append });
        return;
      }
      try {
        if (file.ext === 'svg') {
          const vpaths = parseSvgToVectorPaths(file.bytes);
          const layer = layerFromPaths(file.name, vpaths);
          installLayer(layer, file, append);
          setStatus('');
        } else {
          const { stitches, palette } = parsePes(file.bytes);
          const layer = makeLayerFromStitches(file.name, stitches, palette, null);
          const ver = detectPesVersion(file.bytes);
          installLayer(layer, file, append);
          setStatus(ver ? `Loaded ${ver}` : '');
        }
      } catch (err) {
        setStatus(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
    [installLayer],
  );

  // Load built-in sample designs on first mount
  useEffect(() => {
    let active = true;
    createInitialWorkspaceFiles().then((samples) => {
      if (!active) return;
      setWorkspaceFiles(samples);
      if (samples.length > 0) {
        loadWorkspaceFile(samples[0], false);
      }
    });
    return () => {
      active = false;
    };
  }, [loadWorkspaceFile]);

  const handleSystemFiles = async (fileList: FileList, append: boolean) => {
    const newEntries: WorkspaceFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const ext = getExt(f.name);
      if (!ext) continue;
      const ab = await f.arrayBuffer();
      const bytes = new Uint8Array(ab);
      newEntries.push({
        id: `user-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name,
        folder: 'opened',
        ext,
        bytes,
        sizeKb: bytes.byteLength / 1024,
      });
    }
    if (newEntries.length === 0) {
      setStatus('Unsupported file format (expected .pes, .svg, or .png)');
      return;
    }
    setWorkspaceFiles((prev) => [...prev, ...newEntries]);
    loadWorkspaceFile(newEntries[0], append);
  };

  const finishTrace = async () => {
    if (!traceDialog) return;
    const { file, opts, append } = traceDialog;
    setTraceDialog(null);
    try {
      const paths = await vectorizePngBytes(file.bytes, opts);
      const layer = layerFromPaths(file.name, paths);
      installLayer(layer, file, append);
      setFitPending(true);
      setStatus(`Vectorized into ${paths.length} paths`);
    } catch (err) {
      setStatus(`Vectorize failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const updateLayer = useCallback(
    (idx: number, fn: (l: EmbroideryLayer) => EmbroideryLayer) => {
      setLayers((prev) => prev.map((l, i) => (i === idx ? fn(l) : l)));
    },
    [],
  );

  const stepFile = useCallback(
    (delta: number) => {
      if (workspaceFiles.length === 0) return;
      const idx = Math.max(
        0,
        workspaceFiles.findIndex((f) => f.id === currentFileId),
      );
      const n = workspaceFiles.length;
      const nextIdx = (((idx + delta) % n) + n) % n;
      loadWorkspaceFile(workspaceFiles[nextIdx], false);
    },
    [workspaceFiles, currentFileId, loadWorkspaceFile],
  );

  // Layer clipboard & editing
  const copyLayer = useCallback(() => {
    if (activeLayerIdx === null || !layers[activeLayerIdx]) return;
    const l = layers[activeLayerIdx];
    setClipboard(structuredClone(l));
    setStatus(`Copied layer "${l.name}"`);
  }, [activeLayerIdx, layers]);

  const deleteLayer = useCallback(() => {
    if (activeLayerIdx === null || activeLayerIdx >= layers.length) return;
    setLayers((prev) => {
      const next = prev.filter((_, i) => i !== activeLayerIdx);
      setActiveLayerIdx(next.length > 0 ? next.length - 1 : null);
      return next;
    });
    setSelectedNode(null);
  }, [activeLayerIdx, layers.length]);

  const cutLayer = useCallback(() => {
    if (activeLayerIdx === null) return;
    copyLayer();
    deleteLayer();
  }, [activeLayerIdx, copyLayer, deleteLayer]);

  const pasteLayer = useCallback(() => {
    if (!clipboard) return;
    const cloned: EmbroideryLayer = {
      ...structuredClone(clipboard),
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      offsetX: clipboard.offsetX + 100,
      offsetY: clipboard.offsetY + 100,
      name: `${clipboard.name} copy`,
    };
    setLayers((prev) => {
      const next = [...prev, cloned];
      setActiveLayerIdx(next.length - 1);
      if (next.length === 1) setFitPending(true);
      return next;
    });
    setSelectedNode(null);
  }, [clipboard]);

  // Node editor actions
  const deleteSelectedNode = useCallback(() => {
    if (activeLayerIdx === null || !selectedNode) return;
    updateLayer(activeLayerIdx, (layer) => {
      if (!layer.vectorPaths) return layer;
      const vp = layer.vectorPaths[selectedNode.pathIdx];
      if (!vp) return layer;
      const nextVpaths = layer.vectorPaths.slice();
      if (vp.nodes.length > 2 && selectedNode.nodeIdx < vp.nodes.length) {
        const nodes = vp.nodes.slice();
        nodes.splice(selectedNode.nodeIdx, 1);
        nextVpaths[selectedNode.pathIdx] = { ...vp, nodes };
        setSelectedNode({
          pathIdx: selectedNode.pathIdx,
          nodeIdx: Math.max(0, selectedNode.nodeIdx - 1),
        });
        return rebuildLayerFromVectorPaths({ ...layer, vectorPaths: nextVpaths });
      } else if (vp.nodes.length <= 2 && nextVpaths.length > 1) {
        nextVpaths.splice(selectedNode.pathIdx, 1);
        setSelectedNode(null);
        return rebuildLayerFromVectorPaths({ ...layer, vectorPaths: nextVpaths });
      }
      return layer;
    });
  }, [activeLayerIdx, selectedNode, updateLayer]);

  const toggleSelectedNodeBezier = useCallback(() => {
    if (activeLayerIdx === null || !selectedNode) return;
    updateLayer(activeLayerIdx, (layer) => {
      if (!layer.vectorPaths) return layer;
      const vp = layer.vectorPaths[selectedNode.pathIdx];
      if (!vp || selectedNode.nodeIdx >= vp.nodes.length) return layer;
      const nodes = vp.nodes.slice();
      const node = { ...nodes[selectedNode.nodeIdx] };
      const isCurved =
        node.handleIn.x !== 0 ||
        node.handleIn.y !== 0 ||
        node.handleOut.x !== 0 ||
        node.handleOut.y !== 0;
      if (isCurved) {
        node.handleIn = { x: 0, y: 0 };
        node.handleOut = { x: 0, y: 0 };
      } else {
        const count = nodes.length;
        const prevPos =
          selectedNode.nodeIdx > 0
            ? nodes[selectedNode.nodeIdx - 1].pos
            : vp.closed
              ? nodes[count - 1].pos
              : { x: node.pos.x - 20, y: node.pos.y };
        const nextPos =
          selectedNode.nodeIdx + 1 < count
            ? nodes[selectedNode.nodeIdx + 1].pos
            : vp.closed
              ? nodes[0].pos
              : { x: node.pos.x + 20, y: node.pos.y };
        const tangent = {
          x: (nextPos.x - prevPos.x) * 0.25,
          y: (nextPos.y - prevPos.y) * 0.25,
        };
        node.handleIn = { x: -tangent.x, y: -tangent.y };
        node.handleOut = tangent;
      }
      nodes[selectedNode.nodeIdx] = node;
      const nextVpaths = layer.vectorPaths.slice();
      nextVpaths[selectedNode.pathIdx] = { ...vp, nodes };
      return rebuildLayerFromVectorPaths({ ...layer, vectorPaths: nextVpaths });
    });
  }, [activeLayerIdx, selectedNode, updateLayer]);

  // Exports
  const savePes = (ver: PesVersion) => {
    if (layers.length === 0) return;
    const curFile = workspaceFiles.find((f) => f.id === currentFileId);
    const stem = curFile ? fileStem(curFile.name) : 'merged';
    const filename = `${stem}_merged.pes`;
    try {
      const { bytes, report } = exportPes(
        layers,
        ver,
        stem,
        optOnExport ? optOpts : null,
      );
      triggerDownload(
        new Blob([bytes as BlobPart], { type: 'application/octet-stream' }),
        filename,
      );
      if (report) {
        const warn = report.hoop === null ? ', WARNING: larger than 300 x 200 mm' : '';
        setStatus(
          `Exported ${pesVersionLabel(ver)}: ${filename} (${report.stitchesBefore} → ${report.stitchesAfter} stitches, ${report.jumpsBefore} → ${report.jumpsAfter} jumps${warn})`,
        );
      } else {
        setStatus(`Exported ${pesVersionLabel(ver)}: ${filename}`);
      }
    } catch (err) {
      setStatus(`PES export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const savePng = async () => {
    if (layers.length === 0) return;
    const curFile = workspaceFiles.find((f) => f.id === currentFileId);
    const filename = curFile ? `${fileStem(curFile.name)}.png` : 'design.png';
    try {
      const blob = await exportPngBlob(
        layers,
        exportScale,
        bg,
        mode === 'flat',
        density,
      );
      triggerDownload(blob, filename);
      setStatus(`Saved ${filename}`);
    } catch (err) {
      setStatus(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const saveSvg = () => {
    if (activeLayerIdx === null || !layers[activeLayerIdx]) return;
    const layer = ensureLayerVectorPaths(layers[activeLayerIdx]);
    const world = transformPaths(layer.vectorPaths ?? [], (p) =>
      layerTransformPoint(layer, p),
    );
    const svg = pathsToSvg(world);
    const filename = `${fileStem(layer.name)}.svg`;
    triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), filename);
    setStatus(`Saved ${filename}`);
  };

  // Optimizer
  const analyzeOptimization = () => {
    try {
      const { stitches, palette } = mergeLayersData(layers);
      const { report } = optimize(stitches, palette, optOpts);
      setOptReport(report);
    } catch (err) {
      setStatus(`Analyze failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const applyOptimization = () => {
    let before = 0;
    let after = 0;
    setLayers((prev) =>
      prev.map((l) => {
        const { stitches, palette, report } = optimize(l.stitches, l.palette, optOpts);
        if (stitches.length === 0) return l;
        before += report.stitchesBefore;
        after += report.stitchesAfter;
        const oldMin = l.design.min;
        const newDesign = buildDesign(stitches, palette);
        const deltaX = newDesign.min.x - oldMin.x;
        const deltaY = newDesign.min.y - oldMin.y;
        return {
          ...l,
          offsetX: l.offsetX + Math.round(deltaX * l.scaleX),
          offsetY: l.offsetY + Math.round(deltaY * l.scaleY),
          stitches,
          palette,
          design: newDesign,
          vectorPaths: null,
        };
      }),
    );
    setNodeEditMode(false);
    setSelectedNode(null);
    setStatus(`Optimized: ${before} → ${after} stitches`);
    analyzeOptimization();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setBrowserState((b) => ({ open: !b.open, addAsLayer: e.shiftKey }));
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        copyLayer();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        cutLayer();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        pasteLayer();
      } else if (!nodeEditMode && (e.key === 'ArrowRight' || e.key === 'PageDown')) {
        stepFile(1);
      } else if (!nodeEditMode && (e.key === 'ArrowLeft' || e.key === 'PageUp')) {
        stepFile(-1);
      } else if (e.key.toLowerCase() === 'f') {
        setFitPending(true);
      } else if (e.key === 'Escape') {
        setBrowserState((b) => ({ ...b, open: false }));
        setSelectedNode(null);
      } else if (nodeEditMode && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        deleteSelectedNode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    copyLayer,
    cutLayer,
    pasteLayer,
    stepFile,
    nodeEditMode,
    deleteSelectedNode,
  ]);

  const bounds = combinedBounds(layers);
  const totalStitches = layers
    .filter((l) => l.visible)
    .reduce((sum, l) => sum + l.design.stitchCount, 0);
  const totalBlocks = layers
    .filter((l) => l.visible)
    .reduce((sum, l) => sum + l.design.colorBlocks, 0);

  return (
    <div className="w-screen h-screen flex flex-col bg-[#1b1b1b] text-[#d4d4d4] overflow-hidden">
      <input
        ref={fileInputRef}
        type="file"
        accept=".pes,.svg,.png"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleSystemFiles(e.target.files, pendingInputAppendRef.current);
          }
          e.target.value = '';
        }}
      />

      <MenuBar
        hasLayers={layers.length > 0}
        hasActiveLayer={activeLayerIdx !== null}
        hasClipboard={clipboard !== null}
        exportScale={exportScale}
        setExportScale={setExportScale}
        mode={mode}
        setMode={setMode}
        showJumps={showJumps}
        setShowJumps={setShowJumps}
        bg={bg}
        setBg={setBg}
        onOpenBrowser={(addLayer) =>
          setBrowserState((b) =>
            b.open && b.addAsLayer === addLayer
              ? { open: false, addAsLayer: false }
              : { open: true, addAsLayer: addLayer },
          )
        }
        onOpenSystemDialog={(addLayer) => {
          pendingInputAppendRef.current = addLayer;
          fileInputRef.current?.click();
        }}
        onSavePes={savePes}
        onSavePng={savePng}
        onSaveSvg={saveSvg}
        onCopyLayer={copyLayer}
        onCutLayer={cutLayer}
        onPasteLayer={pasteLayer}
        onDeleteLayer={deleteLayer}
        onOpenOptimizer={() => setOptDialog(true)}
        onFit={() => setFitPending(true)}
        onActualSize={() => {
          setZoom(ACTUAL_SIZE_ZOOM);
          setOffset({ x: 0, y: 0 });
        }}
        onOpenAbout={() => setShowAbout(true)}
      />

      <Toolbar
        hasLayers={layers.length > 0}
        hasActiveLayer={activeLayerIdx !== null}
        fileCount={workspaceFiles.length}
        nodeEditMode={nodeEditMode}
        hasSelectedNode={selectedNode !== null}
        mode={mode}
        setMode={setMode}
        density={density}
        setDensity={setDensity}
        showJumps={showJumps}
        setShowJumps={setShowJumps}
        bg={bg}
        setBg={setBg}
        onAddLayer={() => setBrowserState({ open: true, addAsLayer: true })}
        onStep={stepFile}
        onToggleNodeEdit={() => {
          const next = !nodeEditMode;
          setNodeEditMode(next);
          if (next && activeLayerIdx !== null) {
            updateLayer(activeLayerIdx, ensureLayerVectorPaths);
          } else {
            setSelectedNode(null);
          }
        }}
        onToggleNodeBezier={toggleSelectedNodeBezier}
        onDeleteNode={deleteSelectedNode}
        onFit={() => setFitPending(true)}
        onActualSize={() => {
          setZoom(ACTUAL_SIZE_ZOOM);
          setOffset({ x: 0, y: 0 });
        }}
      />

      {/* Main workspace area */}
      <div className="flex-1 flex overflow-hidden min-h-0">
        {browserState.open ? (
          <FileBrowser
            files={workspaceFiles}
            currentFileId={currentFileId}
            addAsLayer={browserState.addAsLayer}
            onOpenFile={loadWorkspaceFile}
            onSystemDialog={(append) => {
              pendingInputAppendRef.current = append;
              fileInputRef.current?.click();
            }}
            onClose={() => setBrowserState({ open: false, addAsLayer: false })}
          />
        ) : (
          <>
            {/* Left files sidebar */}
            {workspaceFiles.length > 0 && (
              <aside className="w-[200px] shrink-0 bg-[#1b1b1b] border-r border-[#333333] flex flex-col h-full">
                <div className="px-2.5 py-1.5 border-b border-[#333333] font-semibold text-xs text-[#e5e5e5]">
                  Files in folder
                </div>
                <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
                  {workspaceFiles.map((f) => {
                    const selected = f.id === currentFileId;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => !selected && loadWorkspaceFile(f, false)}
                        className={`w-full text-left px-2 py-1 rounded text-xs truncate ${
                          selected
                            ? 'bg-[#005a9e] text-white'
                            : 'text-[#cccccc] hover:bg-[#2c2c2c]'
                        }`}
                        title={f.name}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>
              </aside>
            )}

            {/* Central canvas */}
            <CanvasViewport
              layers={layers}
              activeLayerIdx={activeLayerIdx}
              setActiveLayerIdx={setActiveLayerIdx}
              updateLayer={updateLayer}
              nodeEditMode={nodeEditMode}
              selectedNode={selectedNode}
              setSelectedNode={setSelectedNode}
              deleteSelectedNode={deleteSelectedNode}
              lockAspect={lockAspect}
              bg={bg}
              mode={mode}
              density={density}
              showJumps={showJumps}
              zoom={zoom}
              setZoom={setZoom}
              offset={offset}
              setOffset={setOffset}
              fitPending={fitPending}
              setFitPending={setFitPending}
              onDropFiles={(files) => handleSystemFiles(files, layers.length > 0)}
            />

            {/* Right layers sidebar */}
            {layers.length > 0 && (
              <LayersPanel
                layers={layers}
                activeLayerIdx={activeLayerIdx}
                onSelectLayer={(idx) => {
                  setActiveLayerIdx(idx);
                  setSelectedNode(null);
                  if (nodeEditMode) {
                    updateLayer(idx, ensureLayerVectorPaths);
                  }
                }}
                onUpdateLayer={updateLayer}
                onSwapLayers={(a, b) => {
                  setLayers((prev) => {
                    const next = prev.slice();
                    const tmp = next[a];
                    next[a] = next[b];
                    next[b] = tmp;
                    return next;
                  });
                  if (activeLayerIdx === a) setActiveLayerIdx(b);
                  else if (activeLayerIdx === b) setActiveLayerIdx(a);
                }}
                onRemoveLayer={(idx) => {
                  setLayers((prev) => {
                    const next = prev.filter((_, i) => i !== idx);
                    setActiveLayerIdx(next.length > 0 ? next.length - 1 : null);
                    return next;
                  });
                  setSelectedNode(null);
                }}
                onAddLayer={() => setBrowserState({ open: true, addAsLayer: true })}
                lockAspect={lockAspect}
                setLockAspect={setLockAspect}
              />
            )}
          </>
        )}
      </div>

      {/* Bottom status bar */}
      <footer className="h-6 bg-[#1b1b1b] border-t border-[#333333] px-2.5 flex items-center gap-3 text-xs overflow-hidden whitespace-nowrap">
        {nodeEditMode ? (
          <span className="text-[#64d2ff]">
            NODE MODE: Drag nodes/Bezier handles | Double-click segment to add node | Right-click or Del to remove | Alt+drag handle to break tangent
          </span>
        ) : bounds ? (
          <span className="text-[#cccccc]">
            {layers.length} layer(s)  |  {totalStitches} stitches  |  {totalBlocks} colors  |  {' '}
            {((bounds.max.x - bounds.min.x) / 10).toFixed(1)} x{' '}
            {((bounds.max.y - bounds.min.y) / 10).toFixed(1)} mm  |  {' '}
            {Math.round((zoom / ACTUAL_SIZE_ZOOM) * 100)}%
          </span>
        ) : null}
        {status && (
          <>
            <span className="text-[#444444]">|</span>
            <span className="text-[#e6a050] truncate">{status}</span>
          </>
        )}
      </footer>

      {showAbout && <AboutDialog onClose={() => setShowAbout(false)} />}

      {traceDialog && (
        <VectorizeDialog
          fileName={traceDialog.file.name}
          opts={traceDialog.opts}
          setOpts={(opts) => setTraceDialog({ ...traceDialog, opts })}
          onVectorize={finishTrace}
          onCancel={() => setTraceDialog(null)}
        />
      )}

      {optDialog && (
        <OptimizeDialog
          opts={optOpts}
          setOpts={setOptOpts}
          optOnExport={optOnExport}
          setOptOnExport={setOptOnExport}
          report={optReport}
          onAnalyze={analyzeOptimization}
          onApply={applyOptimization}
          onClose={() => setOptDialog(false)}
        />
      )}
    </div>
  );
}

export default App;
