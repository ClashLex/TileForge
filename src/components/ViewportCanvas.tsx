"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  playEraseNote,
  playModeSwitch,
  playPaintNote,
  playSimEvent,
  playUndoNote,
  setAudioMuted,
  setBgmBiome,
  setBgmMode,
  startBgm,
  stopBgm,
  unlockAudio,
} from "@/engine/audio";
import { codeToTileType, TILE_CATALOG, tileTypeToCode } from "@/engine/catalog";
import {
  computeLevelFingerprint,
  isClearCheckValid,
  packGhostFrames,
} from "@/engine/codec";
import { GamepadPoller } from "@/engine/gamepad";
import {
  boundedFloodFill,
  bresenhamLine,
  rectCells,
} from "@/engine/grid";
import {
  createSimWorld,
  getPlayHudSnapshot,
  stepSim,
} from "@/engine/physics";
import { TileForgeEngine } from "@/engine/renderer/TileForgeEngine";
import {
  FIXED_DT,
  type GridPoint,
  type LayerId,
  type SimInput,
  type SimWorld,
  type TileType,
} from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";
import { getStageRecord } from "@/store/storage";

const TILE_COLOR_INT: Record<TileType, number> = (() => {
  const map = {} as Record<TileType, number>;
  for (const item of TILE_CATALOG) {
    map[item.id] = parseInt(item.accentColor.replace("#", ""), 16) || 0x94a3b8;
  }
  return map;
})();

const BLOCK_HOTKEYS: Record<string, TileType> = (() => {
  const map: Record<string, TileType> = {};
  for (const item of TILE_CATALOG) {
    if (item.key && item.id !== "empty") {
      map[item.key.toUpperCase()] = item.id;
    }
  }
  return map;
})();

function expandBrush(
  center: GridPoint,
  size: 1 | 2,
  cols: number,
  rows: number
): GridPoint[] {
  if (size === 1) return [center];
  const pts: GridPoint[] = [];
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) {
      const x = center.x + dx;
      const y = center.y + dy;
      if (x >= 0 && x < cols && y >= 0 && y < rows) {
        pts.push({ x, y });
      }
    }
  }
  return pts;
}

export default function ViewportCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mode = useEditorStore((s) => s.mode);
  const [dragVisual, setDragVisual] = useState<"none" | "pan" | "orbit">(
    "none"
  );
  const [webglError, setWebglError] = useState<string | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let engine: TileForgeEngine;
    try {
      engine = new TileForgeEngine(canvas);
    } catch (err) {
      setWebglError(
        err instanceof Error
          ? err.message
          : "Graphics context could not be initialized."
      );
      return;
    }

    const initialState = useEditorStore.getState();
    setAudioMuted(initialState.muted);
    engine.syncFullLevel(initialState.level);
    engine.setActiveLayer(initialState.activeLayer);
    engine.setTiltPreset(initialState.tiltPreset);
    engine.setOverlayFlags({
      showGrid: initialState.showGrid,
      showGhostTrail: initialState.showGhostTrail,
      showJumpRuler: initialState.showJumpRuler,
    });
    engine.setGhostTrail(initialState.lastGhostTrail);
    engine.setTestPin(initialState.testPin);
    engine.resize();

    // Imperative bridge refs (zero React re-renders during 60-120fps loop)
    const gamepad = new GamepadPoller();
    let sim: SimWorld | null = null;
    let clearRecorded = false;
    let ghostSessionToken = 0;
    let accumulator = 0;
    let lastTs = 0;
    let hudEmitAccum = 0;
    let lastHudKey = "";
    let isInternalHudPush = false;
    let pausedHidden = false;
    let rafId = 0;

    // Input state
    const heldKeys = new Set<string>();
    let jumpQueued = false;
    let dashQueued = false;
    let shootQueued = false;
    let spaceHeld = false;

    // Build drag state
    type DragKind = "none" | "brush" | "quick-erase" | "rect" | "line" | "pan" | "orbit";
    let dragKind: DragKind = "none";
    let dragAnchor: GridPoint | null = null;
    let lastPaintCell: GridPoint | null = null;
    let prevPtrX = 0;
    let prevPtrY = 0;
    let paintStreak = 0;
    let lastPaintMs = 0;
    let activeHoverCell: GridPoint | null = null;
    let radialKeyHeld = false;
    let lastRadialPos = { x: 0, y: 0 };

    // Touch pinch state
    const activePointers = new Map<number, { x: number; y: number }>();
    let pinchActive = false;
    let prevPinchCenterX = 0;
    let prevPinchCenterY = 0;
    let prevPinchDist = 0;
    let strokeStartMs = 0;

    const getPinchMetrics = (): { cx: number; cy: number; dist: number } | null => {
      if (activePointers.size < 2) return null;
      const iter = activePointers.values();
      const p1 = iter.next().value;
      const p2 = iter.next().value;
      if (!p1 || !p2) return null;
      return {
        cx: (p1.x + p2.x) * 0.5,
        cy: (p1.y + p2.y) * 0.5,
        dist: Math.hypot(p2.x - p1.x, p2.y - p1.y),
      };
    };

    const updateHoverVisuals = (
      cell: GridPoint | null,
      previewCells?: GridPoint[]
    ) => {
      const st = useEditorStore.getState();
      if (st.mode !== "build") {
        engine.setHoverPreview(null, null);
        return;
      }
      const tileForPreview: TileType | null =
        st.activeTool === "eraser" || dragKind === "quick-erase"
          ? "empty"
          : st.activeTool === "entity"
          ? null
          : st.activeTile;
      const expandedPreview =
        previewCells ??
        (cell &&
        (st.activeTool === "brush" || st.activeTool === "eraser") &&
        st.brushSize === 2
          ? expandBrush(cell, 2, st.level.cols, st.level.rows)
          : cell && st.activeTool === "fill"
          ? boundedFloodFill(
              st.level.layers[st.activeLayer],
              st.level.cols,
              st.level.rows,
              cell.x,
              cell.y,
              tileTypeToCode(st.activeTile),
              600
            )
          : undefined);

      engine.setHoverPreview(
        cell,
        tileForPreview,
        expandedPreview,
        st.showJumpRuler && cell ? cell : null,
        st.level.player
      );
    };

    const startSimSession = () => {
      const st = useEditorStore.getState();
      clearRecorded = false;
      const token = ++ghostSessionToken;
      sim = createSimWorld(st.level, st.testPin);
      accumulator = 0;
      hudEmitAccum = 0;
      lastHudKey = "";
      jumpQueued = false;
      dashQueued = false;
      shootQueued = false;
      engine.setHoverPreview(null, null);
      engine.setPlayGhost(
        isClearCheckValid(st.level) ? st.level.creatorGhost ?? null : null
      );
      engine.setPlayGhostVisible(st.playGhostVisible);
      void getStageRecord(computeLevelFingerprint(st.level)).then((rec) => {
        if (token !== ghostSessionToken || !sim) return;
        if (rec?.ghost && rec.ghost.length >= 2) {
          engine.setPlayGhost(rec.ghost);
        }
      });
      engine.enterPlayMode(sim, st.level);
      const snap = getPlayHudSnapshot(sim);
      isInternalHudPush = true;
      st.updatePlayHud(snap);
      isInternalHudPush = false;
      playModeSwitch(true);
    };

    const stopSimSession = () => {
      const st = useEditorStore.getState();
      ghostSessionToken++;
      engine.setPlayGhost(null);
      const keepCam = sim
        ? {
            x: sim.player.x + sim.player.w * 0.5,
            y: sim.player.y + sim.player.h * 0.5,
          }
        : undefined;
      const trail = sim ? sim.ghostTrail.slice() : [];
      sim = null;
      accumulator = 0;
      heldKeys.clear();
      jumpQueued = false;
      dashQueued = false;
      shootQueued = false;
      st.setLastGhostTrail(trail);
      engine.setGhostTrail(trail);
      engine.exitPlayMode(st.level, keepCam);
      playModeSwitch(false);
    };

    const triggerPop = (
      layer: LayerId,
      cells: GridPoint[],
      isErase?: boolean
    ) => {
      if (cells.length === 0 || cells.length > 18) return;
      const st = useEditorStore.getState();
      const col = isErase
        ? 0xef4444
        : TILE_COLOR_INT[st.activeTile] ?? 0x94a3b8;
      for (let i = 0; i < cells.length; i++) {
        engine.triggerPlacementPop(layer, cells[i].x, cells[i].y, col, isErase);
      }
    };

    // Register direct imperative callbacks so store mutations bypass React reconciliation
    initialState.registerEngineCallbacks({
      onTileCellsChanged(layer, cells, level, isErase) {
        engine.applyDirtyCells(layer, cells, level);
        triggerPop(layer, cells, isErase);
      },
      onLevelReplaced(level) {
        engine.syncFullLevel(level);
        engine.setGhostTrail(useEditorStore.getState().lastGhostTrail);
      },
      onEntitiesChanged(entities) {
        engine.syncEntities(entities);
      },
      onWiresChanged(wires) {
        engine.syncWires(wires);
      },
      onCustomSpritesChanged(sprites) {
        engine.syncCustomSprites(sprites);
      },
      onRequestThumbnail() {
        return engine.captureThumbnailBlob();
      },
    });

    let bgmStarted = false;
    const ensureBgm = () => {
      unlockAudio();
      const st = useEditorStore.getState();
      if (!bgmStarted) {
        bgmStarted = true;
        startBgm(st.level.biome, st.mode);
      } else {
        setBgmBiome(st.level.biome);
        setBgmMode(st.mode);
      }
    };

    // React strictly to discrete store transitions
    const unsubStore = useEditorStore.subscribe((st, prev) => {
      if (st.muted !== prev.muted) {
        setAudioMuted(st.muted);
      }
      if (st.level.biome !== prev.level.biome) {
        setBgmBiome(st.level.biome);
      }
      if (st.selectedEntityId !== prev.selectedEntityId) {
        engine.setSelectedEntity(st.selectedEntityId);
      }
      if (
        st.wireDraftFrom !== prev.wireDraftFrom ||
        st.activeWireColor !== prev.activeWireColor
      ) {
        engine.setWireDraft(
          st.wireDraftFrom,
          activeHoverCell,
          st.activeWireColor
        );
      }
      if (st.mode !== prev.mode) {
        setBgmMode(st.mode);
        if (st.mode === "play") startSimSession();
        else stopSimSession();
      } else if (
        st.mode === "play" &&
        !isInternalHudPush &&
        st.playHud !== prev.playHud &&
        st.playHud.elapsedSec === 0 &&
        !st.playHud.ended
      ) {
        // External restart trigger (Restart button or Play Again)
        startSimSession();
      }
      if (st.activeLayer !== prev.activeLayer) {
        engine.setActiveLayer(st.activeLayer);
        updateHoverVisuals(activeHoverCell);
      }
      if (st.tiltPreset !== prev.tiltPreset) {
        engine.setTiltPreset(st.tiltPreset);
      }
      if (
        st.showGrid !== prev.showGrid ||
        st.showGhostTrail !== prev.showGhostTrail ||
        st.showJumpRuler !== prev.showJumpRuler
      ) {
        engine.setOverlayFlags({
          showGrid: st.showGrid,
          showGhostTrail: st.showGhostTrail,
          showJumpRuler: st.showJumpRuler,
        });
        updateHoverVisuals(activeHoverCell);
      }
      if (st.lastGhostTrail !== prev.lastGhostTrail) {
        engine.setGhostTrail(st.lastGhostTrail);
      }
      if (st.playGhostVisible !== prev.playGhostVisible) {
        engine.setPlayGhostVisible(st.playGhostVisible);
      }
      if (st.testPin !== prev.testPin) {
        engine.setTestPin(st.testPin);
      }
      if (
        st.activeTile !== prev.activeTile ||
        st.activeTool !== prev.activeTool ||
        st.brushSize !== prev.brushSize
      ) {
        if (st.activeTool !== "wire" && st.wireDraftFrom) {
          st.setWireDraftFrom(null);
        }
        updateHoverVisuals(activeHoverCell);
      }
    });

    // Touch controls custom event listener from PlayHud
    const onTouchEvent = (ev: Event) => {
      const custom = ev as CustomEvent<{
        action: "left" | "right" | "jump" | "dash" | "shoot";
        pressed: boolean;
      }>;
      const { action, pressed } = custom.detail;
      ensureBgm();
      if (action === "left") {
        if (pressed) heldKeys.add("ArrowLeft");
        else heldKeys.delete("ArrowLeft");
      } else if (action === "right") {
        if (pressed) heldKeys.add("ArrowRight");
        else heldKeys.delete("ArrowRight");
      } else if (action === "jump") {
        if (pressed) {
          heldKeys.add("Space");
          jumpQueued = true;
        } else {
          heldKeys.delete("Space");
        }
      } else if (action === "dash" && pressed) {
        dashQueued = true;
      } else if (action === "shoot" && pressed) {
        shootQueued = true;
      }
    };
    window.addEventListener("tileforge:touch", onTouchEvent);

    const paintBrushAt = (
      from: GridPoint | null,
      to: GridPoint,
      isErase: boolean
    ) => {
      const st = useEditorStore.getState();
      const line = from ? bresenhamLine(from.x, from.y, to.x, to.y) : [to];
      let anyChanged = false;
      const nowMs = performance.now();
      if (nowMs - lastPaintMs > 460) paintStreak = 0;

      for (let i = 0; i < line.length; i++) {
        const pt = line[i];
        const pts = expandBrush(
          pt,
          st.brushSize,
          st.level.cols,
          st.level.rows
        );
        for (let j = 0; j < pts.length; j++) {
          const c = pts[j];
          if (isErase) {
            if (st.eraseAt(c.x, c.y, st.activeLayer)) {
              anyChanged = true;
            }
          } else if (
            st.paintTileCell(c.x, c.y, st.activeTile, st.activeLayer)
          ) {
            anyChanged = true;
          }
        }
      }
      if (anyChanged) {
        lastPaintMs = nowMs;
        if (isErase) {
          playEraseNote();
        } else {
          playPaintNote(
            st.activeTile,
            to.y,
            st.level.rows,
            st.level.biome,
            paintStreak++
          );
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    const onPointerDown = (e: PointerEvent) => {
      ensureBgm();
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      lastRadialPos = { x: e.clientX, y: e.clientY };

      const st = useEditorStore.getState();
      if (st.worldPopoverOpen) st.setWorldPopoverOpen(false);
      if (st.radialOpen) return;

      canvas.setPointerCapture(e.pointerId);
      prevPtrX = e.clientX;
      prevPtrY = e.clientY;

      // Multi-touch midpoint pan + continuous pinch-to-zoom
      if (activePointers.size >= 2) {
        if (dragKind === "brush" || dragKind === "quick-erase") {
          if (performance.now() - strokeStartMs < 140) {
            st.cancelTileStroke();
          } else {
            st.commitTileStroke();
          }
        }
        dragAnchor = null;
        lastPaintCell = null;
        updateHoverVisuals(null);
        pinchActive = true;
        dragKind = "pan";
        setDragVisual("pan");
        const m = getPinchMetrics();
        if (m) {
          prevPinchCenterX = m.cx;
          prevPinchCenterY = m.cy;
          prevPinchDist = m.dist;
        }
        return;
      }

      if (e.button === 1 || (e.button === 0 && spaceHeld)) {
        dragKind = "pan";
        setDragVisual("pan");
        return;
      }
      if (e.altKey && e.button === 2) {
        dragKind = "orbit";
        setDragVisual("orbit");
        return;
      }
      if (st.mode === "play") {
        if (e.button === 2) {
          dragKind = "orbit";
          setDragVisual("orbit");
        }
        return;
      }

      // Build mode interactions
      const cell = engine.pickGridCell(e.clientX, e.clientY);
      if (!cell) {
        if (e.button === 2) {
          dragKind = "orbit";
          setDragVisual("orbit");
        }
        return;
      }

      activeHoverCell = cell;
      st.setHoverCell(cell);
      st.dismissHint();

      // Wire tool right-click removes wires attached to hovered cell
      if (e.button === 2 && st.activeTool === "wire") {
        if (st.wireDraftFrom) {
          st.setWireDraftFrom(null);
        } else if (st.removeWireAtCell(cell)) {
          playEraseNote();
        }
        return;
      }

      // Right-drag: instant quick-erase!
      if (e.button === 2) {
        st.beginTileStroke("Quick Erase", st.activeLayer);
        strokeStartMs = performance.now();
        dragKind = "quick-erase";
        lastPaintCell = cell;
        paintBrushAt(null, cell, true);
        updateHoverVisuals(cell);
        return;
      }

      if (e.button !== 0) return;

      // Select / Inspect tool: pick placed entity near clicked cell
      if (st.activeTool === "select") {
        const cx = cell.x + 0.5;
        const cy = cell.y + 0.5;
        let bestId: string | null = null;
        let bestDist = 1.1;
        for (const ent of st.level.entities) {
          const ex = ent.x + ent.size * 0.5;
          const ey = ent.y + ent.size * 0.5;
          const dist = Math.hypot(ex - cx, ey - cy);
          if (dist < bestDist) {
            bestDist = dist;
            bestId = ent.id;
          }
        }
        st.selectPlacedEntity(bestId);
        if (bestId) {
          playPaintNote("portal", cell.y, st.level.rows, st.level.biome, 1);
        }
        return;
      }

      // Wire tool: click sensor cell then click target actuator cell
      if (st.activeTool === "wire") {
        if (!st.wireDraftFrom) {
          st.setWireDraftFrom(cell);
          playPaintNote("portal", cell.y, st.level.rows, st.level.biome, 0);
        } else {
          if (st.addWireLink(st.wireDraftFrom, cell, st.activeWireColor)) {
            playPaintNote("coin", cell.y, st.level.rows, st.level.biome, 2);
          }
          st.setWireDraftFrom(null);
        }
        return;
      }

      // Alt + Left-click = temporary Eyedropper
      if (e.altKey || st.activeTool === "eyedropper") {
        const sample = st.pickCellSample(cell.x, cell.y);
        if (sample) {
          st.selectTile(sample.tile, false);
          st.setActiveLayer(sample.layer);
          st.pushToast(`Picked ${sample.tile} (${sample.layer.toUpperCase()})`);
          playUndoNote();
        }
        return;
      }

      if (st.activeTool === "entity") {
        if (st.placeEntityAt(st.activeEntity, cell.x, cell.y)) {
          playPaintNote("coin", cell.y, st.level.rows, st.level.biome, 3);
        }
        return;
      }

      if (st.activeTool === "fill") {
        const code = tileTypeToCode(st.activeTile);
        const target = boundedFloodFill(
          st.level.layers[st.activeLayer],
          st.level.cols,
          st.level.rows,
          cell.x,
          cell.y,
          code,
          1200
        );
        if (target.length > 0) {
          st.paintTileCellsBatch(
            target,
            st.activeTile,
            `Fill ${st.activeTile} (${target.length})`,
            st.activeLayer
          );
          playPaintNote(st.activeTile, cell.y, st.level.rows, st.level.biome, 2);
        }
        return;
      }

      if (st.activeTool === "rect") {
        dragKind = "rect";
        dragAnchor = cell;
        updateHoverVisuals(cell, [cell]);
        return;
      }

      if (st.activeTool === "line") {
        dragKind = "line";
        dragAnchor = cell;
        updateHoverVisuals(cell, [cell]);
        return;
      }

      if (st.activeTool === "eraser") {
        st.beginTileStroke(`Erase (${st.activeLayer.toUpperCase()})`, st.activeLayer);
        strokeStartMs = performance.now();
        dragKind = "quick-erase";
        lastPaintCell = cell;
        paintBrushAt(null, cell, true);
        updateHoverVisuals(cell);
        return;
      }

      // Default: interpolated brush
      st.beginTileStroke(`Paint ${st.activeTile}`, st.activeLayer);
      strokeStartMs = performance.now();
      dragKind = "brush";
      lastPaintCell = cell;
      paintBrushAt(null, cell, false);
      updateHoverVisuals(cell);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (activePointers.has(e.pointerId)) {
        activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (pinchActive && activePointers.size >= 2) {
        const m = getPinchMetrics();
        if (m) {
          const pdx = m.cx - prevPinchCenterX;
          const pdy = m.cy - prevPinchCenterY;
          if (pdx !== 0 || pdy !== 0) {
            engine.panBy(pdx, pdy);
          }
          if (prevPinchDist > 8 && m.dist > 8) {
            engine.zoomByFactor(m.cx, m.cy, m.dist / prevPinchDist);
          }
          prevPinchCenterX = m.cx;
          prevPinchCenterY = m.cy;
          prevPinchDist = m.dist;
        }
        return;
      }

      const dx = e.clientX - prevPtrX;
      const dy = e.clientY - prevPtrY;
      prevPtrX = e.clientX;
      prevPtrY = e.clientY;
      lastRadialPos = { x: e.clientX, y: e.clientY };

      if (dragKind === "orbit") {
        engine.orbitBy(dx, dy);
        return;
      }
      if (dragKind === "pan") {
        engine.panBy(dx, dy);
        return;
      }

      const st = useEditorStore.getState();
      if (st.mode !== "build") return;

      const cell = engine.pickGridCell(e.clientX, e.clientY);
      activeHoverCell = cell;
      if (
        (cell?.x ?? -1) !== (st.hoverCell?.x ?? -1) ||
        (cell?.y ?? -1) !== (st.hoverCell?.y ?? -1)
      ) {
        st.setHoverCell(cell);
      }

      if (!cell) {
        if (st.wireDraftFrom) {
          engine.setWireDraft(st.wireDraftFrom, null, st.activeWireColor);
        }
        updateHoverVisuals(null);
        return;
      }

      if (st.wireDraftFrom) {
        engine.setWireDraft(st.wireDraftFrom, cell, st.activeWireColor);
      }

      if (dragKind === "brush" || dragKind === "quick-erase") {
        if (
          !lastPaintCell ||
          lastPaintCell.x !== cell.x ||
          lastPaintCell.y !== cell.y
        ) {
          paintBrushAt(lastPaintCell, cell, dragKind === "quick-erase");
          lastPaintCell = cell;
        }
        updateHoverVisuals(cell);
        return;
      }

      if (dragKind === "rect" && dragAnchor) {
        const preview = rectCells(
          dragAnchor.x,
          dragAnchor.y,
          cell.x,
          cell.y,
          e.shiftKey
        );
        updateHoverVisuals(cell, preview);
        return;
      }

      if (dragKind === "line" && dragAnchor) {
        const preview = bresenhamLine(
          dragAnchor.x,
          dragAnchor.y,
          cell.x,
          cell.y
        );
        updateHoverVisuals(cell, preview);
        return;
      }

      updateHoverVisuals(cell);
    };

    const finishDrag = (e?: PointerEvent) => {
      if (e) activePointers.delete(e.pointerId);

      if (pinchActive) {
        if (activePointers.size >= 2) {
          const m = getPinchMetrics();
          if (m) {
            prevPinchCenterX = m.cx;
            prevPinchCenterY = m.cy;
            prevPinchDist = m.dist;
          }
          return;
        }
        pinchActive = false;
        prevPinchDist = 0;
        dragKind = "none";
        dragAnchor = null;
        lastPaintCell = null;
        setDragVisual("none");
        if (activePointers.size === 1) {
          const remaining = activePointers.values().next().value;
          if (remaining) {
            prevPtrX = remaining.x;
            prevPtrY = remaining.y;
          }
        }
        updateHoverVisuals(activeHoverCell);
        return;
      }

      const st = useEditorStore.getState();

      if (dragKind === "brush" || dragKind === "quick-erase") {
        st.commitTileStroke();
      } else if (dragKind === "rect" && dragAnchor && activeHoverCell) {
        const cells = rectCells(
          dragAnchor.x,
          dragAnchor.y,
          activeHoverCell.x,
          activeHoverCell.y,
          e?.shiftKey ?? false
        );
        st.paintTileCellsBatch(
          cells,
          st.activeTile,
          `Rect ${st.activeTile} (${cells.length})`,
          st.activeLayer
        );
        playPaintNote(
          st.activeTile,
          activeHoverCell.y,
          st.level.rows,
          st.level.biome,
          2
        );
      } else if (dragKind === "line" && dragAnchor && activeHoverCell) {
        const cells = bresenhamLine(
          dragAnchor.x,
          dragAnchor.y,
          activeHoverCell.x,
          activeHoverCell.y
        );
        st.paintTileCellsBatch(
          cells,
          st.activeTile,
          `Line ${st.activeTile} (${cells.length})`,
          st.activeLayer
        );
        playPaintNote(
          st.activeTile,
          activeHoverCell.y,
          st.level.rows,
          st.level.biome,
          1
        );
      }

      dragKind = "none";
      dragAnchor = null;
      lastPaintCell = null;
      setDragVisual("none");
      updateHoverVisuals(activeHoverCell);
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      engine.zoomAt(e.clientX, e.clientY, e.deltaY);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      const st = useEditorStore.getState();

      // Command palette always accessible via Cmd/Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyK") {
        e.preventDefault();
        st.openCommandPalette(!st.commandPaletteOpen);
        return;
      }

      if (inInput) return;

      // Global mute
      if (e.code === "KeyM" && !e.metaKey && !e.ctrlKey) {
        st.toggleMute();
        return;
      }

      // Tab: instant zero-latency Edit <-> Play toggle (Shift+Tab: Play from Cursor!)
      if (e.code === "Tab") {
        e.preventDefault();
        ensureBgm();
        if (st.mode === "build") {
          st.startPlay(e.shiftKey ? activeHoverCell : null);
        } else {
          st.stopPlay();
        }
        return;
      }

      if (e.code === "Escape") {
        if (st.commandPaletteOpen) {
          st.openCommandPalette(false);
          return;
        }
        if (st.voxelPainterOpen) {
          st.openVoxelPainter(false);
          return;
        }
        if (st.shareModalOpen) {
          st.openShareModal(false);
          return;
        }
        if (st.projectsDrawerOpen) {
          st.openProjectsDrawer(false);
          return;
        }
        if (st.worldPopoverOpen) {
          st.setWorldPopoverOpen(false);
          return;
        }
        if (st.radialOpen) {
          st.setRadialState(false);
          return;
        }
        if (st.wireDraftFrom) {
          st.setWireDraftFrom(null);
          return;
        }
        if (st.selectedEntityId) {
          st.selectPlacedEntity(null);
          return;
        }
        if (dragKind === "brush" || dragKind === "quick-erase") {
          st.cancelTileStroke();
          dragKind = "none";
          lastPaintCell = null;
          return;
        }
        if (st.mode === "play") {
          st.stopPlay();
          return;
        }
        return;
      }

      if (st.mode === "build") {
        if (e.code === "Space") {
          spaceHeld = true;
          e.preventDefault();
          return;
        }

        if ((e.metaKey || e.ctrlKey) && e.code === "KeyZ") {
          e.preventDefault();
          if (e.shiftKey) st.redo();
          else st.undo();
          playUndoNote();
          return;
        }
        if ((e.metaKey || e.ctrlKey) && e.code === "KeyY") {
          e.preventDefault();
          st.redo();
          playUndoNote();
          return;
        }

        if (e.code === "KeyQ" && !e.repeat && !radialKeyHeld) {
          radialKeyHeld = true;
          const rect = canvas.getBoundingClientRect();
          const cx =
            lastRadialPos.x || rect.left + rect.width * 0.5;
          const cy =
            lastRadialPos.y || rect.top + rect.height * 0.5;
          st.setRadialState(true, { x: cx, y: cy });
          return;
        }

        if (e.metaKey || e.ctrlKey || e.altKey) return;

        // Tool hotkeys
        if (e.code === "KeyB") {
          st.setActiveTool("brush");
          return;
        }
        if (e.code === "KeyE") {
          st.setActiveTool("eraser");
          return;
        }
        if (e.code === "KeyU") {
          st.setActiveTool("rect");
          return;
        }
        if (e.code === "KeyL") {
          st.setActiveTool("line");
          return;
        }
        if (e.code === "KeyG") {
          st.setActiveTool("fill");
          return;
        }
        if (e.code === "KeyI") {
          st.setActiveTool("eyedropper");
          return;
        }
        if (e.code === "KeyV") {
          st.setActiveTool("select");
          return;
        }
        if (e.code === "KeyW") {
          st.setActiveTool("wire");
          return;
        }
        if (e.code === "BracketLeft") {
          st.cycleActiveLayer(-1);
          return;
        }
        if (e.code === "BracketRight") {
          st.cycleActiveLayer(1);
          return;
        }
        if (e.code === "KeyJ") {
          st.toggleJumpRuler();
          return;
        }
        if (e.code === "KeyT") {
          st.toggleGhostTrail();
          return;
        }

        const keyUpper = e.key.toUpperCase();
        if (BLOCK_HOTKEYS[keyUpper]) {
          st.selectTile(BLOCK_HOTKEYS[keyUpper]);
          return;
        }
        return;
      }

      // Play mode controls
      if (
        e.code === "Space" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight"
      ) {
        e.preventDefault();
      }
      if (e.code === "KeyR" && !e.repeat) {
        st.restartPlay();
        return;
      }
      if (e.code === "KeyQ" && !e.repeat) {
        st.cycleTiltPreset();
        return;
      }

      heldKeys.add(e.code);
      if (
        !e.repeat &&
        (e.code === "Space" || e.code === "KeyW" || e.code === "ArrowUp")
      ) {
        ensureBgm();
        jumpQueued = true;
      }
      if (
        !e.repeat &&
        (e.code === "ShiftLeft" ||
          e.code === "ShiftRight" ||
          e.code === "KeyK")
      ) {
        ensureBgm();
        dashQueued = true;
      }
      if (!e.repeat && (e.code === "KeyF" || e.code === "KeyJ")) {
        ensureBgm();
        shootQueued = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === "Space") spaceHeld = false;
      if (e.code === "KeyQ" && radialKeyHeld) {
        radialKeyHeld = false;
        useEditorStore.getState().setRadialState(false);
      }
      heldKeys.delete(e.code);
    };

    const onBlur = () => {
      heldKeys.clear();
      gamepad.reset();
      spaceHeld = false;
      radialKeyHeld = false;
      activePointers.clear();
      pinchActive = false;
      prevPinchDist = 0;
      if (dragKind !== "none") finishDrag();
    };

    const onResize = () => engine.resize();
    const onVisibility = () => {
      pausedHidden = document.hidden;
      if (!pausedHidden) lastTs = 0;
    };

    canvas.addEventListener("contextmenu", onContextMenu);
    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    canvas.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);

    // Expose tiny helper for verifying active hover/play state if needed without globals bloat
    const animate = (ts: number) => {
      rafId = window.requestAnimationFrame(animate);
      if (pausedHidden) return;
      if (!lastTs) lastTs = ts;
      const rawDt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      if (sim) {
        const gp = gamepad.poll();
        if (gp.restartPressed) {
          useEditorStore.getState().restartPlay();
          return;
        }
        if (gp.jumpPressed || gp.dashPressed || gp.shootPressed) {
          ensureBgm();
        }
        if (gp.jumpPressed) jumpQueued = true;
        if (gp.dashPressed) dashQueued = true;
        if (gp.shootPressed) shootQueued = true;

        accumulator += rawDt;
        const frameEvents = [];

        while (accumulator >= FIXED_DT) {
          const input: SimInput = {
            left: heldKeys.has("KeyA") || heldKeys.has("ArrowLeft") || gp.left,
            right: heldKeys.has("KeyD") || heldKeys.has("ArrowRight") || gp.right,
            up: heldKeys.has("KeyW") || heldKeys.has("ArrowUp") || gp.up,
            down: heldKeys.has("KeyS") || heldKeys.has("ArrowDown") || gp.down,
            jumpHeld:
              heldKeys.has("Space") ||
              heldKeys.has("KeyW") ||
              heldKeys.has("ArrowUp") ||
              gp.jumpHeld,
            jumpPressed: jumpQueued,
            dashPressed: dashQueued,
            shootPressed: shootQueued,
          };
          jumpQueued = false;
          dashQueued = false;
          shootQueued = false;

          const stepEvents = stepSim(sim, input, FIXED_DT);
          for (let i = 0; i < stepEvents.length; i++) {
            const ev = stepEvents[i];
            frameEvents.push(ev);
            playSimEvent(ev);
          }
          accumulator -= FIXED_DT;
        }

        if (sim.ended && sim.won && !clearRecorded) {
          clearRecorded = true;
          if (!sim.usingTestPin) {
            const packed = packGhostFrames(sim.ghostTrail, 160);
            useEditorStore.getState().recordCreatorClear(sim.elapsedSec, packed);
          }
        }

        const alpha = Math.max(0, Math.min(1, accumulator / FIXED_DT));
        engine.renderSimFrame(sim, alpha, frameEvents, rawDt);

        // Throttled HUD emission: emit immediately on discrete changes, else ~10Hz for timer
        hudEmitAccum += rawDt;
        const snap = getPlayHudSnapshot(sim);
        const key = `${snap.hp}|${snap.maxHp}|${snap.score}|${snap.gemsGot}|${snap.hostilesDefeated}|${snap.dashReady}|${snap.ended}|${snap.won}|${snap.keys ?? 0}|${snap.hasDoubleJump ? 1 : 0}|${snap.hasShield ? 1 : 0}|${snap.boss ? `${snap.boss.hp}:${snap.boss.enraged ? 1 : 0}` : "none"}`;
        if (key !== lastHudKey || hudEmitAccum >= 0.1) {
          lastHudKey = key;
          hudEmitAccum = 0;
          isInternalHudPush = true;
          useEditorStore.getState().updatePlayHud(snap);
          isInternalHudPush = false;
        }
      } else {
        engine.renderBuildFrame(rawDt);
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      unsubStore();
      useEditorStore.getState().clearEngineCallbacks();
      canvas.removeEventListener("contextmenu", onContextMenu);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      canvas.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("tileforge:touch", onTouchEvent);
      document.removeEventListener("visibilitychange", onVisibility);
      stopBgm();
      engine.dispose();
    };
  }, []);

  if (webglError) {
    return (
      <div className="player-center-card" role="alert">
        <div className="modal-card compact">
          <div className="modal-title">Graphics Unavailable</div>
          <p className="modal-desc">{webglError}</p>
        </div>
      </div>
    );
  }

  return (
    <canvas
      id="scene-canvas"
      ref={canvasRef}
      className={`viewport-canvas${mode === "play" ? " is-playing" : ""}${
        dragVisual === "pan" ? " is-panning" : ""
      }${dragVisual === "orbit" ? " is-orbiting" : ""}`}
      aria-label="TileForge 2.5D interactive level canvas"
    />
  );
}
