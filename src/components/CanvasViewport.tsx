import React, { useEffect, useRef, useState } from 'react';
import type {
  EmbroideryLayer,
  NodeSelection,
  Pos2,
  ViewMode,
} from '../types/embroidery';
import {
  combinedBounds,
  layerBaseSize,
  layerContainsPesPoint,
  layerInverseTransformPoint,
  layerTransformPoint,
  rebuildLayerFromVectorPaths,
  sampleSegmentPolyline,
} from '../engine/design';
import {
  getActiveTransformHandles,
  makeViewportTransform,
  renderMainCanvas,
  screenToPes,
  toScreen,
  type ViewportTransform,
} from '../engine/renderer';
import type { Rgb } from '../engine/palette';

type DragMode =
  | 'none'
  | 'moveLayer'
  | 'resizeLayer'
  | 'rotateLayer'
  | 'panCanvas'
  | 'dragNode'
  | 'dragHandleIn'
  | 'dragHandleOut';

interface Props {
  layers: EmbroideryLayer[];
  activeLayerIdx: number | null;
  setActiveLayerIdx: (idx: number | null) => void;
  updateLayer: (idx: number, fn: (l: EmbroideryLayer) => EmbroideryLayer) => void;
  nodeEditMode: boolean;
  selectedNode: NodeSelection | null;
  setSelectedNode: (sel: NodeSelection | null) => void;
  deleteSelectedNode: () => void;
  lockAspect: boolean;
  bg: Rgb;
  mode: ViewMode;
  density: number;
  showJumps: boolean;
  zoom: number;
  setZoom: React.Dispatch<React.SetStateAction<number>>;
  offset: Pos2;
  setOffset: React.Dispatch<React.SetStateAction<Pos2>>;
  fitPending: boolean;
  setFitPending: (v: boolean) => void;
  onDropFiles: (files: FileList) => void;
}

export const CanvasViewport: React.FC<Props> = ({
  layers,
  activeLayerIdx,
  setActiveLayerIdx,
  updateLayer,
  nodeEditMode,
  selectedNode,
  setSelectedNode,
  deleteSelectedNode,
  lockAspect,
  bg,
  mode,
  density,
  showJumps,
  zoom,
  setZoom,
  offset,
  setOffset,
  fitPending,
  setFitPending,
  onDropFiles,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 800, height: 600 });
  const [cursorStyle, setCursorStyle] = useState<string>('default');
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  const dragRef = useRef<{
    mode: DragMode;
    lastX: number;
    lastY: number;
    accumX: number;
    accumY: number;
    startAngle: number;
    startRotation: number;
    pointerButton: number;
  }>({
    mode: 'none',
    lastX: 0,
    lastY: 0,
    accumX: 0,
    accumY: 0,
    startAngle: 0,
    startRotation: 0,
    pointerButton: 0,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        setSize({ width: w, height: h });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fit to window when requested
  useEffect(() => {
    if (!fitPending) return;
    const bounds = combinedBounds(layers);
    if (!bounds) {
      setFitPending(false);
      return;
    }
    const margin = 30;
    const bw = Math.max(1, bounds.max.x - bounds.min.x);
    const bh = Math.max(1, bounds.max.y - bounds.min.y);
    const fx = Math.max(1, size.width - 2 * margin) / bw;
    const fy = Math.max(1, size.height - 2 * margin) / bh;
    setZoom(Math.max(0.01, Math.min(500, Math.min(fx, fy))));
    setOffset({ x: 0, y: 0 });
    setFitPending(false);
  }, [fitPending, layers, size.width, size.height, setZoom, setOffset, setFitPending]);

  // Draw canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.scale(dpr, dpr);
    renderMainCanvas({
      ctx,
      width: size.width,
      height: size.height,
      layers,
      activeLayerIdx,
      nodeEditMode,
      selectedNode,
      bg,
      mode,
      density,
      showJumps,
      zoom,
      offset,
    });
    ctx.restore();
  }, [
    size,
    layers,
    activeLayerIdx,
    nodeEditMode,
    selectedNode,
    bg,
    mode,
    density,
    showJumps,
    zoom,
    offset,
  ]);

  const getVt = (): ViewportTransform | null => {
    const bounds = combinedBounds(layers);
    if (!bounds) return null;
    return makeViewportTransform(size.width, size.height, bounds.min, bounds.max, zoom, offset);
  };

  const localPos = (e: React.MouseEvent): Pos2 => {
    const rect = containerRef.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const vt = getVt();
    if (!vt) return;
    const pos = localPos(e);

    if (e.button === 1) {
      e.preventDefault();
      dragRef.current = {
        ...dragRef.current,
        mode: 'panCanvas',
        lastX: pos.x,
        lastY: pos.y,
        pointerButton: 1,
      };
      setCursorStyle('grabbing');
      return;
    }
    if (e.button !== 0) return;

    dragRef.current.lastX = pos.x;
    dragRef.current.lastY = pos.y;
    dragRef.current.pointerButton = 0;

    if (nodeEditMode && activeLayerIdx !== null) {
      const layer = layers[activeLayerIdx];
      if (layer && layer.vectorPaths) {
        // Priority 1: Bezier handles of selected node
        if (selectedNode) {
          const vp = layer.vectorPaths[selectedNode.pathIdx];
          const node = vp?.nodes[selectedNode.nodeIdx];
          if (node) {
            if (node.handleIn.x !== 0 || node.handleIn.y !== 0) {
              const hs = toScreen(
                vt,
                layerTransformPoint(layer, {
                  x: node.pos.x + node.handleIn.x,
                  y: node.pos.y + node.handleIn.y,
                }),
              );
              if (Math.hypot(pos.x - hs.x, pos.y - hs.y) <= 11) {
                dragRef.current.mode = 'dragHandleIn';
                return;
              }
            }
            if (node.handleOut.x !== 0 || node.handleOut.y !== 0) {
              const hs = toScreen(
                vt,
                layerTransformPoint(layer, {
                  x: node.pos.x + node.handleOut.x,
                  y: node.pos.y + node.handleOut.y,
                }),
              );
              if (Math.hypot(pos.x - hs.x, pos.y - hs.y) <= 11) {
                dragRef.current.mode = 'dragHandleOut';
                return;
              }
            }
          }
        }
        // Priority 2: anchor nodes
        for (let pi = 0; pi < layer.vectorPaths.length; pi++) {
          const vp = layer.vectorPaths[pi];
          for (let ni = 0; ni < vp.nodes.length; ni++) {
            const sp = toScreen(vt, layerTransformPoint(layer, vp.nodes[ni].pos));
            if (Math.hypot(pos.x - sp.x, pos.y - sp.y) <= 10) {
              setSelectedNode({ pathIdx: pi, nodeIdx: ni });
              dragRef.current.mode = 'dragNode';
              return;
            }
          }
        }
      }
      dragRef.current.mode = 'panCanvas';
      return;
    }

    // Normal mode
    if (activeLayerIdx !== null) {
      const layer = layers[activeLayerIdx];
      if (layer && layer.visible) {
        const { resizeHandle, rotateHandle } = getActiveTransformHandles(layer, vt);
        if (Math.hypot(pos.x - rotateHandle.x, pos.y - rotateHandle.y) <= 14) {
          const base = layerBaseSize(layer);
          const centerPes = {
            x: layer.design.min.x + layer.offsetX + base.x * layer.scaleX * 0.5,
            y: layer.design.min.y + layer.offsetY + base.y * layer.scaleY * 0.5,
          };
          const centerScreen = toScreen(vt, centerPes);
          dragRef.current.mode = 'rotateLayer';
          dragRef.current.startAngle = Math.atan2(
            pos.y - centerScreen.y,
            pos.x - centerScreen.x,
          );
          dragRef.current.startRotation = layer.rotation;
          setCursorStyle('grabbing');
          return;
        }
        if (Math.hypot(pos.x - resizeHandle.x, pos.y - resizeHandle.y) <= 14) {
          dragRef.current.mode = 'resizeLayer';
          setCursorStyle('nwse-resize');
          return;
        }
      }
    }

    const pPes = screenToPes(vt, pos);
    let clickedLayer: number | null = null;
    if (activeLayerIdx !== null && layers[activeLayerIdx]?.visible) {
      if (layerContainsPesPoint(layers[activeLayerIdx], pPes)) {
        clickedLayer = activeLayerIdx;
      }
    }
    if (clickedLayer === null) {
      for (let i = layers.length - 1; i >= 0; i--) {
        if (layers[i].visible && layerContainsPesPoint(layers[i], pPes)) {
          clickedLayer = i;
          break;
        }
      }
    }
    setActiveLayerIdx(clickedLayer);
    if (clickedLayer !== null) {
      dragRef.current.mode = 'moveLayer';
      dragRef.current.accumX = 0;
      dragRef.current.accumY = 0;
    } else {
      dragRef.current.mode = 'panCanvas';
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const pos = localPos(e);
    const vt = getVt();
    const d = dragRef.current;

    if (d.mode === 'none') {
      if (!vt || nodeEditMode || activeLayerIdx === null) {
        setCursorStyle('default');
        return;
      }
      const layer = layers[activeLayerIdx];
      if (layer && layer.visible) {
        const { resizeHandle, rotateHandle } = getActiveTransformHandles(layer, vt);
        if (Math.hypot(pos.x - resizeHandle.x, pos.y - resizeHandle.y) <= 12) {
          setCursorStyle('nwse-resize');
          return;
        }
        if (Math.hypot(pos.x - rotateHandle.x, pos.y - rotateHandle.y) <= 12) {
          setCursorStyle('grab');
          return;
        }
      }
      setCursorStyle('default');
      return;
    }

    const dxScreen = pos.x - d.lastX;
    const dyScreen = pos.y - d.lastY;
    d.lastX = pos.x;
    d.lastY = pos.y;

    if (d.mode === 'panCanvas') {
      setOffset((prev) => ({ x: prev.x + dxScreen, y: prev.y + dyScreen }));
      return;
    }

    if (!vt || activeLayerIdx === null) return;

    if (d.mode === 'moveLayer') {
      d.accumX += dxScreen / zoom;
      d.accumY += dyScreen / zoom;
      const dx = Math.trunc(d.accumX);
      const dy = Math.trunc(d.accumY);
      if (dx !== 0 || dy !== 0) {
        d.accumX -= dx;
        d.accumY -= dy;
        updateLayer(activeLayerIdx, (l) => ({
          ...l,
          offsetX: l.offsetX + dx,
          offsetY: l.offsetY + dy,
        }));
      }
    } else if (d.mode === 'rotateLayer') {
      const layer = layers[activeLayerIdx];
      if (!layer) return;
      const base = layerBaseSize(layer);
      const centerPes = {
        x: layer.design.min.x + layer.offsetX + base.x * layer.scaleX * 0.5,
        y: layer.design.min.y + layer.offsetY + base.y * layer.scaleY * 0.5,
      };
      const centerScreen = toScreen(vt, centerPes);
      const curAngle = Math.atan2(pos.y - centerScreen.y, pos.x - centerScreen.x);
      const deltaDeg = ((curAngle - d.startAngle) * 180) / Math.PI;
      let newRot = d.startRotation + deltaDeg;
      if (e.shiftKey) {
        const snap = Math.round(newRot / 45) * 45;
        if (Math.abs(newRot - snap) < 5) newRot = snap;
      }
      newRot = ((newRot % 360) + 360) % 360;
      updateLayer(activeLayerIdx, (l) => ({ ...l, rotation: newRot }));
    } else if (d.mode === 'resizeLayer') {
      const pPes = screenToPes(vt, pos);
      const keepRatio = lockAspect !== e.shiftKey;
      updateLayer(activeLayerIdx, (l) => {
        const base = layerBaseSize(l);
        const centerPes = {
          x: l.design.min.x + l.offsetX + base.x * l.scaleX * 0.5,
          y: l.design.min.y + l.offsetY + base.y * l.scaleY * 0.5,
        };
        const relX = pPes.x - centerPes.x;
        const relY = pPes.y - centerPes.y;
        const rad = (-l.rotation * Math.PI) / 180;
        const cosR = Math.cos(rad);
        const sinR = Math.sin(rad);
        const unrotX = relX * cosR - relY * sinR;
        const unrotY = relX * sinR + relY * cosR;
        const targetW = Math.max(10, Math.abs(unrotX * 2));
        const targetH = Math.max(10, Math.abs(unrotY * 2));
        if (keepRatio) {
          const s = Math.max(0.05, Math.min(20, Math.max(targetW / base.x, targetH / base.y)));
          return { ...l, scaleX: s, scaleY: s };
        }
        return {
          ...l,
          scaleX: Math.max(0.05, Math.min(20, targetW / base.x)),
          scaleY: Math.max(0.05, Math.min(20, targetH / base.y)),
        };
      });
    } else if (d.mode === 'dragNode' && selectedNode) {
      const pPes = screenToPes(vt, pos);
      updateLayer(activeLayerIdx, (l) => {
        if (!l.vectorPaths) return l;
        const localPos2 = layerInverseTransformPoint(l, pPes);
        const vpaths = l.vectorPaths.map((vp, pi) =>
          pi !== selectedNode.pathIdx
            ? vp
            : {
                ...vp,
                nodes: vp.nodes.map((n, ni) =>
                  ni !== selectedNode.nodeIdx ? n : { ...n, pos: localPos2 },
                ),
              },
        );
        return rebuildLayerFromVectorPaths({ ...l, vectorPaths: vpaths });
      });
    } else if (
      (d.mode === 'dragHandleIn' || d.mode === 'dragHandleOut') &&
      selectedNode
    ) {
      const pPes = screenToPes(vt, pos);
      const breakSym = e.altKey;
      const isIn = d.mode === 'dragHandleIn';
      updateLayer(activeLayerIdx, (l) => {
        if (!l.vectorPaths) return l;
        const localPos2 = layerInverseTransformPoint(l, pPes);
        const vpaths = l.vectorPaths.map((vp, pi) =>
          pi !== selectedNode.pathIdx
            ? vp
            : {
                ...vp,
                nodes: vp.nodes.map((n, ni) => {
                  if (ni !== selectedNode.nodeIdx) return n;
                  const delta = { x: localPos2.x - n.pos.x, y: localPos2.y - n.pos.y };
                  if (isIn) {
                    let handleOut = n.handleOut;
                    if (!breakSym && (handleOut.x !== 0 || handleOut.y !== 0)) {
                      const outLen = Math.hypot(handleOut.x, handleOut.y);
                      const inLen = Math.hypot(delta.x, delta.y);
                      if (inLen > 1e-4) {
                        handleOut = {
                          x: (-delta.x / inLen) * outLen,
                          y: (-delta.y / inLen) * outLen,
                        };
                      }
                    }
                    return { ...n, handleIn: delta, handleOut };
                  } else {
                    let handleIn = n.handleIn;
                    if (!breakSym && (handleIn.x !== 0 || handleIn.y !== 0)) {
                      const inLen = Math.hypot(handleIn.x, handleIn.y);
                      const outLen = Math.hypot(delta.x, delta.y);
                      if (outLen > 1e-4) {
                        handleIn = {
                          x: (-delta.x / outLen) * inLen,
                          y: (-delta.y / outLen) * inLen,
                        };
                      }
                    }
                    return { ...n, handleOut: delta, handleIn };
                  }
                }),
              },
        );
        return rebuildLayerFromVectorPaths({ ...l, vectorPaths: vpaths });
      });
    }
  };

  const handleMouseUp = () => {
    dragRef.current.mode = 'none';
    setCursorStyle('default');
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!nodeEditMode) {
      setFitPending(true);
      return;
    }
    const vt = getVt();
    if (!vt || activeLayerIdx === null) return;
    const layer = layers[activeLayerIdx];
    if (!layer || !layer.vectorPaths) return;

    const clickPos = localPos(e);
    const localClick = layerInverseTransformPoint(layer, screenToPes(vt, clickPos));

    let best: {
      pi: number;
      insertIdx: number;
      dist: number;
      proj: Pos2;
      isBezier: boolean;
    } | null = null;

    for (let pi = 0; pi < layer.vectorPaths.length; pi++) {
      const vp = layer.vectorPaths[pi];
      const segCount = vp.closed ? vp.nodes.length : Math.max(0, vp.nodes.length - 1);
      for (let si = 0; si < segCount; si++) {
        const n0 = vp.nodes[si];
        const n1 = vp.nodes[(si + 1) % vp.nodes.length];
        const isBezier =
          n0.handleOut.x !== 0 ||
          n0.handleOut.y !== 0 ||
          n1.handleIn.x !== 0 ||
          n1.handleIn.y !== 0;
        const poly = sampleSegmentPolyline(n0, n1);
        for (let k = 0; k + 1 < poly.length; k++) {
          const a = poly[k];
          const b = poly[k + 1];
          const abx = b.x - a.x;
          const aby = b.y - a.y;
          const l2 = abx * abx + aby * aby;
          const t =
            l2 > 1e-6
              ? Math.max(0, Math.min(1, ((localClick.x - a.x) * abx + (localClick.y - a.y) * aby) / l2))
              : 0;
          const proj = { x: a.x + abx * t, y: a.y + aby * t };
          const screenPt = toScreen(vt, layerTransformPoint(layer, proj));
          const sd = Math.hypot(clickPos.x - screenPt.x, clickPos.y - screenPt.y);
          if (sd <= 12 && (!best || sd < best.dist)) {
            best = { pi, insertIdx: si + 1, dist: sd, proj, isBezier };
          }
        }
      }
    }

    if (best) {
      const { pi, insertIdx, proj, isBezier } = best;
      const hin = isBezier ? { x: -15, y: 0 } : { x: 0, y: 0 };
      const hout = isBezier ? { x: 15, y: 0 } : { x: 0, y: 0 };
      updateLayer(activeLayerIdx, (l) => {
        if (!l.vectorPaths) return l;
        const vpaths = l.vectorPaths.map((vp, idx) => {
          if (idx !== pi) return vp;
          const nodes = vp.nodes.slice();
          nodes.splice(insertIdx, 0, { pos: proj, handleIn: hin, handleOut: hout });
          return { ...vp, nodes };
        });
        return rebuildLayerFromVectorPaths({ ...l, vectorPaths: vpaths });
      });
      setSelectedNode({ pathIdx: pi, nodeIdx: insertIdx });
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!nodeEditMode) return;
    e.preventDefault();
    const vt = getVt();
    if (!vt || activeLayerIdx === null) return;
    const layer = layers[activeLayerIdx];
    if (!layer || !layer.vectorPaths) return;

    const clickPos = localPos(e);
    for (let pi = 0; pi < layer.vectorPaths.length; pi++) {
      const vp = layer.vectorPaths[pi];
      for (let ni = 0; ni < vp.nodes.length; ni++) {
        const sp = toScreen(vt, layerTransformPoint(layer, vp.nodes[ni].pos));
        if (Math.hypot(clickPos.x - sp.x, clickPos.y - sp.y) <= 10) {
          setSelectedNode({ pathIdx: pi, nodeIdx: ni });
          // Perform immediate deletion of that node
          const targetPi = pi;
          const targetNi = ni;
          updateLayer(activeLayerIdx, (l) => {
            if (!l.vectorPaths) return l;
            const vpTarget = l.vectorPaths[targetPi];
            if (!vpTarget) return l;
            const nextVpaths = l.vectorPaths.slice();
            if (vpTarget.nodes.length > 2) {
              const nodes = vpTarget.nodes.slice();
              nodes.splice(targetNi, 1);
              nextVpaths[targetPi] = { ...vpTarget, nodes };
              setSelectedNode({ pathIdx: targetPi, nodeIdx: Math.max(0, targetNi - 1) });
            } else if (nextVpaths.length > 1) {
              nextVpaths.splice(targetPi, 1);
              setSelectedNode(null);
            } else {
              return l;
            }
            return rebuildLayerFromVectorPaths({ ...l, vectorPaths: nextVpaths });
          });
          return;
        }
      }
    }
    void deleteSelectedNode;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    const pos = localPos(e);
    const factor = Math.exp(-e.deltaY * 0.0015);
    if (Math.abs(factor - 1) <= 1e-6) return;
    const newZoom = Math.max(0.01, Math.min(500, zoom * factor));
    const ratio = newZoom / zoom;
    const px = pos.x - size.width * 0.5;
    const py = pos.y - size.height * 0.5;
    setOffset((prev) => ({
      x: px - (px - prev.x) * ratio,
      y: py - (py - prev.y) * ratio,
    }));
    setZoom(newZoom);
  };

  return (
    <div
      ref={containerRef}
      className="relative flex-1 h-full overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onDropFiles(e.dataTransfer.files);
        }
      }}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height, cursor: cursorStyle }}
        className="block w-full h-full"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
        onWheel={handleWheel}
      />
      {isDraggingOver && (
        <div className="pointer-events-none absolute inset-0 border-2 border-dashed border-[#3ca0ff] bg-[#3ca0ff]/10 flex items-center justify-center">
          <div className="bg-[#1b1b1b]/90 px-4 py-2 rounded border border-[#3ca0ff] text-sm text-[#e5e5e5]">
            Drop .pes, .svg, or .png file to open / add layer
          </div>
        </div>
      )}
    </div>
  );
};
