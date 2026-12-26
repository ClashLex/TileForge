import { create } from "zustand";
import {
  BIOMES,
  STAGE_SIZE_PRESETS,
  STARTER_WORLDS,
  cloneLevelDoc,
  codeToTileType,
  createEntity,
  createFlatFloorLevel,
  getEntitySpec,
  resizeLevelDoc,
  tileTypeToCode,
} from "@/engine/catalog";
import { computeLevelFingerprint } from "@/engine/codec";
import { generateMagicShuffleLevel, inBounds } from "@/engine/grid";
import {
  TileCode,
  type BiomeId,
  type CustomVoxelSprite,
  type EditorTool,
  type EntityArchetype,
  type GridPoint,
  type LayerId,
  type LevelDocV1,
  type PackedGhostFrame,
  type PlayHudSnapshot,
  type StageSizePresetId,
  type TileType,
  type TiltPreset,
  type VoxelSpriteTarget,
  type WinCondition,
  type WireColor,
  type WireLink,
} from "@/engine/types";
import {
  CommandHistory,
  EntityListCommand,
  FullLevelCommand,
  TileDeltaCommand,
  cloneEntityList,
} from "@/store/commands";
import * as storage from "@/store/storage";
import type { EditorStoreState, EngineCallbacks } from "@/store/storeTypes";

const LAYER_ORDER: readonly LayerId[] = ["bg", "play", "fg"];
const TILT_ORDER: readonly TiltPreset[] = ["classic", "diorama", "flat"];
const PLAY_ONLY_TILES = new Set<TileType>([
  "spawn",
  "portal",
  "coin",
  "bounce",
  "lava",
  "crumble",
  "oneway",
  "switch_onoff",
  "phase_red",
  "phase_blue",
  "spike",
  "conveyor_r",
  "conveyor_l",
  "checkpoint",
  "key",
  "lock_door",
  "rail",
  "power_boots",
  "power_shield",
  "plate",
]);

const AUTOSAVE_DEBOUNCE_MS = 900;
const TOAST_DURATION_MS = 2400;

function makeInitialPlayHud(level: LevelDocV1): PlayHudSnapshot {
  return {
    hp: level.player.maxHp,
    maxHp: level.player.maxHp,
    score: 0,
    gemsGot: 0,
    gemsTotal: 0,
    hostilesDefeated: 0,
    hostilesTotal: 0,
    elapsedSec: 0,
    dashReady: true,
    ended: false,
    won: false,
    usingTestPin: false,
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function formatClearTime(sec: number): string {
  const totalTenths = Math.round(Math.max(0, sec) * 10);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

// Imperative runtime handles kept outside Zustand reactive state.
const history = new CommandHistory(150);
let engineCallbacks: EngineCallbacks = {};
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;

const initialLevel = cloneLevelDoc(STARTER_WORLDS[0].build());
let lastSavedFingerprint = computeLevelFingerprint(initialLevel);

function clearAutosaveTimer(): void {
  if (autosaveTimer !== null) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
}

function cloneWorkingLevelForCommand(level: LevelDocV1): LevelDocV1 {
  return cloneLevelDoc(level);
}

export const useEditorStore = create<EditorStoreState>((set, get) => {
  const scheduleAutosave = () => {
    clearAutosaveTimer();
    if (get().mode === "play") return;

    autosaveTimer = setTimeout(() => {
      autosaveTimer = null;
      const state = get();
      if (state.mode === "play") return;
      const currentFp = computeLevelFingerprint(state.level);
      if (currentFp === lastSavedFingerprint && !state.dirty) return;
      void state.saveCurrentProject();
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  const syncAfterMutation = (
    nextLevel: LevelDocV1,
    scheduleSave = true
  ) => {
    const status = history.getStatus();
    const fp = computeLevelFingerprint(nextLevel);
    const isDirty = fp !== lastSavedFingerprint;
    set({
      level: nextLevel,
      dirty: isDirty,
      canUndo: status.canUndo,
      canRedo: status.canRedo,
      undoLabel: status.undoLabel,
      redoLabel: status.redoLabel,
    });
    if (isDirty && scheduleSave) {
      scheduleAutosave();
    } else if (!isDirty) {
      clearAutosaveTimer();
    }
  };

  const applySingleTileChange = (
    level: LevelDocV1,
    layer: LayerId,
    x: number,
    y: number,
    nextCode: number,
    dirtyCells: GridPoint[]
  ): boolean => {
    const cols = level.cols;
    const rows = level.rows;
    if (!inBounds(x, y, cols, rows)) return false;

    const arr = level.layers[layer];
    const targetIdx = y * cols + x;
    let changed = false;

    // Enforce a single active spawn flag on the play layer inside the same stroke.
    if (layer === "play" && nextCode === TileCode.SPAWN) {
      for (let i = 0; i < arr.length; i++) {
        if (i !== targetIdx && arr[i] === TileCode.SPAWN) {
          arr[i] = TileCode.EMPTY;
          history.recordTileChange(i, TileCode.SPAWN, TileCode.EMPTY);
          dirtyCells.push({ x: i % cols, y: Math.floor(i / cols) });
          changed = true;
        }
      }
    }

    const prevCode = arr[targetIdx];
    if (prevCode !== nextCode) {
      arr[targetIdx] = nextCode;
      history.recordTileChange(targetIdx, prevCode, nextCode);
      dirtyCells.push({ x, y });
      changed = true;
    }

    return changed;
  };

  const replaceLevelWithUndo = (
    label: string,
    nextDoc: LevelDocV1,
    toastMsg?: string
  ) => {
    const state = get();
    if (history.isStrokeActive()) {
      history.cancelTileStroke(state.level);
    }

    const before = cloneLevelDoc(state.level);
    const after = cloneLevelDoc({
      ...nextDoc,
      updatedAt: Date.now(),
    });

    history.push(new FullLevelCommand(label, before, after));
    const status = history.getStatus();
    const fp = computeLevelFingerprint(after);
    const isDirty = fp !== lastSavedFingerprint;

    const nextPin =
      state.testPin && inBounds(state.testPin.x, state.testPin.y, after.cols, after.rows)
        ? state.testPin
        : null;

    set({
      level: after,
      dirty: isDirty,
      mode: "build",
      selectedEntityId: null,
      wireDraftFrom: null,
      testPin: nextPin,
      lastGhostTrail: [],
      playHud: makeInitialPlayHud(after),
      canUndo: status.canUndo,
      canRedo: status.canRedo,
      undoLabel: status.undoLabel,
      redoLabel: status.redoLabel,
    });

    engineCallbacks.onLevelReplaced?.(after);
    if (isDirty) scheduleAutosave();
    if (toastMsg) get().pushToast(toastMsg);
  };

  return {
    level: initialLevel,
    projectId: initialLevel.id,
    dirty: false,
    projects: [],
    storageReady: false,

    mode: "build",
    activeLayer: "play",
    activeTool: "brush",
    activeTile: "stone",
    activeEntity: "slime",
    brushSize: 1,

    selectedEntityId: null,
    wireDraftFrom: null,
    activeWireColor: "teal",
    voxelPainterOpen: false,
    voxelPainterTarget: "player",

    tiltPreset: "diorama",
    showGrid: true,
    showGhostTrail: true,
    showJumpRuler: false,
    playGhostVisible: true,
    muted: false,

    hoverCell: null,
    testPin: null,
    lastGhostTrail: [],
    playHud: makeInitialPlayHud(initialLevel),

    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,

    worldPopoverOpen: false,
    commandPaletteOpen: false,
    shareModalOpen: false,
    projectsDrawerOpen: false,
    radialOpen: false,
    radialPos: { x: 0, y: 0 },
    toast: null,
    hintDismissed: false,

    registerEngineCallbacks(callbacks) {
      engineCallbacks = callbacks;
    },

    clearEngineCallbacks() {
      engineCallbacks = {};
    },

    setMode(mode) {
      if (mode === "play") {
        get().startPlay();
      } else {
        get().stopPlay();
      }
    },

    startPlay(fromCursor) {
      const state = get();
      if (history.isStrokeActive()) {
        const reverted = history.cancelTileStroke(state.level);
        if (reverted && reverted.layer && reverted.dirtyCells.length > 0) {
          engineCallbacks.onTileCellsChanged?.(
            reverted.layer,
            reverted.dirtyCells,
            state.level,
            false
          );
        }
      }
      clearAutosaveTimer();
      set({
        mode: "play",
        selectedEntityId: null,
        wireDraftFrom: null,
        voxelPainterOpen: false,
        testPin: fromCursor !== undefined ? fromCursor : state.testPin,
        worldPopoverOpen: false,
        commandPaletteOpen: false,
        shareModalOpen: false,
        projectsDrawerOpen: false,
        radialOpen: false,
        playHud: makeInitialPlayHud(state.level),
      });
    },

    stopPlay() {
      const state = get();
      set({ mode: "build" });
      if (state.dirty) {
        scheduleAutosave();
      }
    },

    restartPlay() {
      const state = get();
      set({
        mode: "play",
        playHud: makeInitialPlayHud(state.level),
      });
    },

    setTestPin(pin) {
      set({ testPin: pin });
    },

    updatePlayHud(snap) {
      set({ playHud: snap });
    },

    setLastGhostTrail(samples) {
      set({ lastGhostTrail: samples });
    },

    setActiveLayer(layer) {
      if (get().activeLayer === layer) return;
      set({ activeLayer: layer });
    },

    cycleActiveLayer(dir) {
      const idx = LAYER_ORDER.indexOf(get().activeLayer);
      const nextIdx = (idx + dir + LAYER_ORDER.length) % LAYER_ORDER.length;
      set({ activeLayer: LAYER_ORDER[nextIdx] });
    },

    setActiveTool(tool: EditorTool) {
      set({ activeTool: tool });
    },

    selectTile(tile: TileType, autoRouteLayer = true) {
      const state = get();
      let nextLayer = state.activeLayer;

      if (autoRouteLayer) {
        if (PLAY_ONLY_TILES.has(tile) && state.activeLayer !== "play") {
          nextLayer = "play";
        } else if (tile === "torch" && state.activeLayer === "fg") {
          nextLayer = "bg";
        }
      }

      let nextTool = state.activeTool;
      if (tile === "empty") {
        nextTool = "eraser";
      } else if (
        nextTool === "eraser" ||
        nextTool === "entity" ||
        nextTool === "eyedropper" ||
        nextTool === "select" ||
        nextTool === "wire"
      ) {
        nextTool = "brush";
      }

      set({
        activeTile: tile,
        activeLayer: nextLayer,
        activeTool: nextTool,
      });
    },

    selectEntity(archetype: EntityArchetype) {
      set({
        activeEntity: archetype,
        activeTool: "entity",
      });
    },

    setBrushSize(size) {
      set({ brushSize: size });
    },

    setHoverCell(cell) {
      const prev = get().hoverCell;
      if (prev === cell) return;
      if (prev && cell && prev.x === cell.x && prev.y === cell.y) return;
      set({ hoverCell: cell });
    },

    selectPlacedEntity(entityId) {
      if (entityId === null) {
        set({ selectedEntityId: null });
        return;
      }
      const exists = get().level.entities.some((e) => e.id === entityId);
      set({ selectedEntityId: exists ? entityId : null });
    },

    updatePlacedEntity(entityId, patch, label) {
      const state = get();
      const level = state.level;
      if (!level.entities.some((e) => e.id === entityId)) return;

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const before = cloneEntityList(level.entities);
      const after = before.map((ent) => {
        if (ent.id !== entityId) return ent;
        return {
          ...ent,
          ...patch,
          id: ent.id,
          behaviors: patch.behaviors
            ? patch.behaviors.map((b) => ({ ...b }))
            : ent.behaviors.map((b) => ({ ...b })),
        };
      });

      history.push(new EntityListCommand(label ?? "Edit Entity", before, after));

      const nextLevel: LevelDocV1 = {
        ...level,
        entities: after,
        updatedAt: Date.now(),
      };
      engineCallbacks.onEntitiesChanged?.(after);
      syncAfterMutation(nextLevel);
    },

    deletePlacedEntity(entityId) {
      const state = get();
      const level = state.level;
      if (!level.entities.some((e) => e.id === entityId)) return;

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const before = cloneEntityList(level.entities);
      const after = cloneEntityList(
        level.entities.filter((e) => e.id !== entityId)
      );

      history.push(new EntityListCommand("Delete Entity", before, after));

      const nextLevel: LevelDocV1 = {
        ...level,
        entities: after,
        updatedAt: Date.now(),
      };
      if (state.selectedEntityId === entityId) {
        set({ selectedEntityId: null });
      }
      engineCallbacks.onEntitiesChanged?.(after);
      syncAfterMutation(nextLevel);
    },

    setWireDraftFrom(cell) {
      set({ wireDraftFrom: cell ? { x: cell.x, y: cell.y } : null });
    },

    setActiveWireColor(color: WireColor) {
      set({ activeWireColor: color });
    },

    addWireLink(from, to, color) {
      const state = get();
      const level = state.level;
      if (
        !inBounds(from.x, from.y, level.cols, level.rows) ||
        !inBounds(to.x, to.y, level.cols, level.rows)
      ) {
        return false;
      }
      if (from.x === to.x && from.y === to.y) {
        return false;
      }

      const existing = level.wires ?? [];
      if (existing.length >= 64) {
        return false;
      }
      const isDuplicate = existing.some(
        (w) =>
          w.from.x === from.x &&
          w.from.y === from.y &&
          w.to.x === to.x &&
          w.to.y === to.y
      );
      if (isDuplicate) {
        return false;
      }

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const before = cloneLevelDoc(level);
      const after = cloneLevelDoc(level);
      const wireColor = color ?? state.activeWireColor;
      const newWire: WireLink = {
        id: `w_${from.x}_${from.y}_${to.x}_${to.y}`,
        from: { x: from.x, y: from.y },
        to: { x: to.x, y: to.y },
        color: wireColor,
      };
      after.wires = [...(after.wires ?? []), newWire];
      after.updatedAt = Date.now();

      history.push(new FullLevelCommand("Add wire", before, after));
      set({ wireDraftFrom: null });
      engineCallbacks.onWiresChanged?.(after.wires);
      syncAfterMutation(after);
      get().pushToast("Connected wire");
      return true;
    },

    removeWireAtCell(cell) {
      const state = get();
      const level = state.level;
      const existing = level.wires ?? [];
      const remaining = existing.filter(
        (w) =>
          !(
            (w.from.x === cell.x && w.from.y === cell.y) ||
            (w.to.x === cell.x && w.to.y === cell.y)
          )
      );
      if (remaining.length === existing.length) {
        return false;
      }

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const before = cloneLevelDoc(level);
      const after = cloneLevelDoc(level);
      after.wires = remaining.map((w) => ({
        id: w.id,
        from: { ...w.from },
        to: { ...w.to },
        color: w.color,
      }));
      after.updatedAt = Date.now();

      history.push(new FullLevelCommand("Remove wire", before, after));
      engineCallbacks.onWiresChanged?.(after.wires);
      syncAfterMutation(after);
      return true;
    },

    openVoxelPainter(open, target) {
      set((s) => ({
        voxelPainterOpen: open,
        voxelPainterTarget: target ?? s.voxelPainterTarget,
      }));
    },

    saveCustomSprite(target: VoxelSpriteTarget, sprite: CustomVoxelSprite | null) {
      const state = get();
      const level = state.level;

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const before = cloneLevelDoc(level);
      const after = cloneLevelDoc(level);
      const nextSprites: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>> = {
        ...(after.customSprites ?? {}),
      };

      if (sprite === null) {
        delete nextSprites[target];
      } else {
        nextSprites[target] = {
          size: sprite.size,
          palette: sprite.palette.slice(),
          voxels: sprite.voxels.slice(),
        };
      }

      after.customSprites =
        Object.keys(nextSprites).length > 0 ? nextSprites : undefined;
      after.updatedAt = Date.now();

      const label = sprite ? `Custom ${target} model` : `Reset ${target} model`;
      history.push(new FullLevelCommand(label, before, after));
      engineCallbacks.onCustomSpritesChanged?.(after.customSprites ?? {});
      engineCallbacks.onLevelReplaced?.(after);
      syncAfterMutation(after);
      get().pushToast("Saved custom voxel model");
    },

    setTiltPreset(preset) {
      set({ tiltPreset: preset });
    },

    cycleTiltPreset() {
      const idx = TILT_ORDER.indexOf(get().tiltPreset);
      set({ tiltPreset: TILT_ORDER[(idx + 1) % TILT_ORDER.length] });
    },

    toggleGrid() {
      set((s) => ({ showGrid: !s.showGrid }));
    },

    toggleGhostTrail() {
      set((s) => ({ showGhostTrail: !s.showGhostTrail }));
    },

    toggleJumpRuler() {
      set((s) => ({ showJumpRuler: !s.showJumpRuler }));
    },

    togglePlayGhostVisible() {
      set((s) => ({ playGhostVisible: !s.playGhostVisible }));
    },

    toggleMute() {
      set((s) => ({ muted: !s.muted }));
    },

    beginTileStroke(label, layer) {
      const state = get();
      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) {
          syncAfterMutation(state.level);
        }
      }
      history.beginTileStroke(label, layer ?? state.activeLayer);
    },

    paintTileCell(x, y, tile, layer) {
      const state = get();
      const targetLayer = history.isStrokeActive()
        ? (history.getActiveStrokeLayer() ?? layer ?? state.activeLayer)
        : (layer ?? state.activeLayer);
      const nextCode = tileTypeToCode(tile);
      const dirtyCells: GridPoint[] = [];

      const openedTransient = !history.isStrokeActive();
      if (openedTransient) {
        history.beginTileStroke(
          tile === "empty" ? "Erase" : `Paint ${tile}`,
          targetLayer
        );
      }

      const changed = applySingleTileChange(
        state.level,
        targetLayer,
        x,
        y,
        nextCode,
        dirtyCells
      );

      if (changed) {
        const nextLevel: LevelDocV1 = {
          ...state.level,
          layers: { ...state.level.layers },
          updatedAt: Date.now(),
        };
        engineCallbacks.onTileCellsChanged?.(
          targetLayer,
          dirtyCells,
          nextLevel,
          nextCode === TileCode.EMPTY
        );

        if (openedTransient) {
          history.commitTileStroke();
          syncAfterMutation(nextLevel);
        } else {
          set({ level: nextLevel, dirty: true });
        }
        return true;
      }

      if (openedTransient) {
        history.commitTileStroke();
      }
      return false;
    },

    paintTileCellsBatch(cells, tile, label, layer) {
      if (cells.length === 0) return false;
      const state = get();
      const targetLayer = layer ?? state.activeLayer;

      if (history.isStrokeActive()) {
        history.commitTileStroke();
      }

      const nextCode = tileTypeToCode(tile);
      const dirtyCells: GridPoint[] = [];
      history.beginTileStroke(label, targetLayer);

      let anyChanged = false;
      for (let i = 0; i < cells.length; i++) {
        const cell = cells[i];
        if (
          applySingleTileChange(
            state.level,
            targetLayer,
            cell.x,
            cell.y,
            nextCode,
            dirtyCells
          )
        ) {
          anyChanged = true;
        }
      }

      const cmd = history.commitTileStroke();
      if (!anyChanged || !cmd) {
        return false;
      }

      const nextLevel: LevelDocV1 = {
        ...state.level,
        layers: { ...state.level.layers },
        updatedAt: Date.now(),
      };

      // Deduplicate dirty cells before notifying renderer.
      const seen = new Set<number>();
      const uniqueDirty: GridPoint[] = [];
      for (let i = 0; i < dirtyCells.length; i++) {
        const pt = dirtyCells[i];
        const key = pt.y * nextLevel.cols + pt.x;
        if (!seen.has(key)) {
          seen.add(key);
          uniqueDirty.push(pt);
        }
      }

      engineCallbacks.onTileCellsChanged?.(
        targetLayer,
        uniqueDirty,
        nextLevel,
        nextCode === TileCode.EMPTY
      );
      syncAfterMutation(nextLevel);
      return true;
    },

    commitTileStroke() {
      const cmd = history.commitTileStroke();
      if (cmd) {
        syncAfterMutation(get().level);
      }
    },

    cancelTileStroke() {
      const state = get();
      const reverted = history.cancelTileStroke(state.level);
      if (reverted && reverted.layer && reverted.dirtyCells.length > 0) {
        const nextLevel: LevelDocV1 = {
          ...state.level,
          layers: { ...state.level.layers },
        };
        engineCallbacks.onTileCellsChanged?.(
          reverted.layer,
          reverted.dirtyCells,
          nextLevel,
          false
        );
        syncAfterMutation(nextLevel, false);
      }
    },

    placeEntityAt(archetype, gx, gy) {
      const state = get();
      const level = state.level;
      if (!inBounds(gx, gy, level.cols, level.rows)) return false;

      if (history.isStrokeActive()) {
        const committed = history.commitTileStroke();
        if (committed) syncAfterMutation(level);
      }

      const spec = getEntitySpec(archetype);
      const x = clamp(
        Number((gx + 0.5 - spec.size / 2).toFixed(4)),
        0,
        Math.max(0, level.cols - spec.size)
      );
      const y = clamp(
        Number((gy + 1 - spec.size).toFixed(4)),
        0,
        Math.max(0, level.rows - spec.size)
      );

      const before = cloneEntityList(level.entities);
      const placed = createEntity(archetype, x, y);
      const after = [...cloneEntityList(level.entities), placed];

      history.push(new EntityListCommand(`Place ${spec.label}`, before, after));

      const nextLevel: LevelDocV1 = {
        ...level,
        entities: after,
        updatedAt: Date.now(),
      };
      engineCallbacks.onEntitiesChanged?.(after);
      syncAfterMutation(nextLevel);
      return true;
    },

    eraseAt(gx, gy, layer) {
      const state = get();
      const level = state.level;
      if (!inBounds(gx, gy, level.cols, level.rows)) return false;

      const strokeActive = history.isStrokeActive();
      const targetLayer = strokeActive
        ? (history.getActiveStrokeLayer() ?? layer ?? state.activeLayer)
        : (layer ?? state.activeLayer);

      const idx = gy * level.cols + gx;
      const arr = level.layers[targetLayer];
      const prevCode = arr[idx];
      const hasTile = prevCode !== TileCode.EMPTY;

      const matchingEntityIndices =
        targetLayer === "play"
          ? level.entities.filter((e) => {
              const cx = e.x + e.size / 2;
              const cy = e.y + e.size / 2;
              return Math.floor(cx) === gx && Math.floor(cy) === gy;
            })
          : [];
      const hasEntities = matchingEntityIndices.length > 0;

      if (!hasTile && !hasEntities) return false;

      if (strokeActive) {
        if (hasTile) {
          arr[idx] = TileCode.EMPTY;
          history.recordTileChange(idx, prevCode, TileCode.EMPTY);
        }

        let nextEntities = level.entities;
        if (hasEntities) {
          const before = cloneEntityList(level.entities);
          const removeIds = new Set(matchingEntityIndices.map((e) => e.id));
          nextEntities = cloneEntityList(
            level.entities.filter((e) => !removeIds.has(e.id))
          );
          history.push(new EntityListCommand("Erase Entity", before, nextEntities));
        }

        const nextLevel: LevelDocV1 = {
          ...level,
          layers: { ...level.layers },
          entities: nextEntities,
          updatedAt: Date.now(),
        };
        if (hasTile) {
          engineCallbacks.onTileCellsChanged?.(
            targetLayer,
            [{ x: gx, y: gy }],
            nextLevel,
            true
          );
        }
        if (hasEntities) {
          engineCallbacks.onEntitiesChanged?.(nextEntities);
        }
        set({ level: nextLevel, dirty: true });
        return true;
      }

      // Single click (no open stroke): push one atomic undo command.
      if (hasTile && hasEntities) {
        const before = cloneLevelDoc(level);
        const after = cloneLevelDoc(level);
        after.layers[targetLayer][idx] = TileCode.EMPTY;
        const removeIds = new Set(matchingEntityIndices.map((e) => e.id));
        after.entities = cloneEntityList(
          after.entities.filter((e) => !removeIds.has(e.id))
        );
        after.updatedAt = Date.now();
        history.push(new FullLevelCommand("Erase", before, after));
        engineCallbacks.onTileCellsChanged?.(
          targetLayer,
          [{ x: gx, y: gy }],
          after,
          true
        );
        engineCallbacks.onEntitiesChanged?.(after.entities);
        syncAfterMutation(after);
        return true;
      }

      if (hasTile) {
        const nextArr = arr.slice();
        nextArr[idx] = TileCode.EMPTY;
        const deltas = new Int32Array([idx, prevCode, TileCode.EMPTY]);
        history.push(new TileDeltaCommand("Erase", targetLayer, deltas));
        const nextLevel: LevelDocV1 = {
          ...level,
          layers: {
            ...level.layers,
            [targetLayer]: nextArr,
          },
          updatedAt: Date.now(),
        };
        engineCallbacks.onTileCellsChanged?.(
          targetLayer,
          [{ x: gx, y: gy }],
          nextLevel,
          true
        );
        syncAfterMutation(nextLevel);
        return true;
      }

      const before = cloneEntityList(level.entities);
      const removeIds = new Set(matchingEntityIndices.map((e) => e.id));
      const after = cloneEntityList(
        level.entities.filter((e) => !removeIds.has(e.id))
      );
      history.push(new EntityListCommand("Erase Entity", before, after));
      const nextLevel: LevelDocV1 = {
        ...level,
        entities: after,
        updatedAt: Date.now(),
      };
      engineCallbacks.onEntitiesChanged?.(after);
      syncAfterMutation(nextLevel);
      return true;
    },

    pickCellSample(gx, gy) {
      const { level, activeLayer } = get();
      if (!inBounds(gx, gy, level.cols, level.rows)) return null;
      const idx = gy * level.cols + gx;

      const activeCode = level.layers[activeLayer][idx];
      if (activeCode !== TileCode.EMPTY) {
        return { tile: codeToTileType(activeCode), layer: activeLayer };
      }

      const probeOrder: LayerId[] = ["fg", "play", "bg"];
      for (const layer of probeOrder) {
        const code = level.layers[layer][idx];
        if (code !== TileCode.EMPTY) {
          return { tile: codeToTileType(code), layer };
        }
      }
      return null;
    },

    setBiome(biome: BiomeId) {
      const state = get();
      if (state.level.biome === biome) return;
      replaceLevelWithUndo(
        `Biome: ${BIOMES[biome].shortLabel}`,
        { ...cloneLevelDoc(state.level), biome },
        `Switched to ${BIOMES[biome].label}`
      );
    },

    setWinCondition(goal: WinCondition) {
      const state = get();
      if (state.level.winCondition === goal) return;
      replaceLevelWithUndo(`Goal: ${goal}`, {
        ...cloneLevelDoc(state.level),
        winCondition: goal,
      });
    },

    setTitle(title: string) {
      const state = get();
      const cleaned = title.trim().slice(0, 120) || "Untitled Stage";
      if (cleaned === state.level.title) return;
      replaceLevelWithUndo("Rename Stage", {
        ...cloneLevelDoc(state.level),
        title: cleaned,
      });
    },

    loadLevel(doc, projectId, pushUndo = true) {
      const cloned = cloneLevelDoc(doc);
      const nextProjectId = projectId ?? cloned.id;
      cloned.id = nextProjectId;

      if (pushUndo) {
        set({ projectId: nextProjectId });
        replaceLevelWithUndo(`Load ${cloned.title}`, cloned);
        return;
      }

      history.clear();
      clearAutosaveTimer();
      lastSavedFingerprint = computeLevelFingerprint(cloned);

      set({
        level: cloned,
        projectId: nextProjectId,
        dirty: false,
        mode: "build",
        selectedEntityId: null,
        wireDraftFrom: null,
        testPin: null,
        lastGhostTrail: [],
        playHud: makeInitialPlayHud(cloned),
        canUndo: false,
        canRedo: false,
        undoLabel: null,
        redoLabel: null,
      });
      engineCallbacks.onLevelReplaced?.(cloned);
    },

    loadStarter(starterId) {
      const entry = STARTER_WORLDS.find((s) => s.id === starterId);
      if (!entry) return;
      const doc = cloneLevelDoc(entry.build());
      doc.id = get().projectId;
      replaceLevelWithUndo(`Load ${entry.name}`, doc, `Loaded ${entry.name}`);
    },

    shuffleStage() {
      const seed = Math.floor(Math.random() * 999999) + 1;
      const doc = generateMagicShuffleLevel(seed);
      doc.id = get().projectId;
      replaceLevelWithUndo("Magic Shuffle", doc, `Shuffled ${doc.title}`);
    },

    resetFlatFloor() {
      const state = get();
      const doc = createFlatFloorLevel(state.level.biome, state.projectId);
      replaceLevelWithUndo("Reset Stage", doc, "Reset to flat floor");
    },

    resizeStage(cols, rows) {
      const state = get();
      if (state.level.cols === cols && state.level.rows === rows) return;
      const resized = resizeLevelDoc(state.level, cols, rows);
      replaceLevelWithUndo(
        `Resize ${resized.cols}×${resized.rows}`,
        resized,
        `Resized stage to ${resized.cols}×${resized.rows}`
      );
    },

    recordCreatorClear(clearTimeSec, ghostFrames) {
      const state = get();
      const fp = computeLevelFingerprint(state.level);
      const stamped = cloneLevelDoc(state.level);
      const cleanTime = Number(Math.max(0.01, clearTimeSec).toFixed(2));
      const cleanGhost = ghostFrames.slice(0, 160).map((g) => ({ ...g }));
      stamped.clearCheck = {
        fingerprint: fp,
        clearTimeSec: cleanTime,
        clearedAt: Date.now(),
      };
      stamped.creatorGhost = cleanGhost;
      stamped.updatedAt = Date.now();
      lastSavedFingerprint = fp;
      set({ level: stamped, dirty: false });
      void storage.saveProject(stamped).then(() => get().refreshProjects());
      void storage.saveStageRecordIfBetter(
        fp,
        cleanTime,
        state.playHud.score,
        "gold",
        cleanGhost
      );
      get().pushToast(`Clear-Checked! ${formatClearTime(cleanTime)}`);
    },

    captureThumbnail() {
      if (!engineCallbacks.onRequestThumbnail) {
        return Promise.resolve(null);
      }
      return engineCallbacks.onRequestThumbnail().catch(() => null);
    },

    undo() {
      const state = get();
      if (history.isStrokeActive()) {
        history.cancelTileStroke(state.level);
      }

      const working = cloneWorkingLevelForCommand(state.level);
      const res = history.undo(working);
      if (!res) return;

      const nextLevel = res.fullReplace ?? working;
      if (res.fullReplace) {
        engineCallbacks.onWiresChanged?.(nextLevel.wires ?? []);
        engineCallbacks.onCustomSpritesChanged?.(nextLevel.customSprites ?? {});
        engineCallbacks.onLevelReplaced?.(nextLevel);
      } else {
        if (res.layer && res.dirtyCells.length > 0) {
          engineCallbacks.onTileCellsChanged?.(
            res.layer,
            res.dirtyCells,
            nextLevel,
            false
          );
        }
        if (res.entitiesChanged) {
          engineCallbacks.onEntitiesChanged?.(nextLevel.entities);
        }
      }

      if (
        state.selectedEntityId &&
        !nextLevel.entities.some((e) => e.id === state.selectedEntityId)
      ) {
        set({ selectedEntityId: null });
      }
      if (res.fullReplace && state.wireDraftFrom !== null) {
        set({ wireDraftFrom: null });
      }

      syncAfterMutation(nextLevel);
    },

    redo() {
      const state = get();
      if (history.isStrokeActive()) {
        history.cancelTileStroke(state.level);
      }

      const working = cloneWorkingLevelForCommand(state.level);
      const res = history.redo(working);
      if (!res) return;

      const nextLevel = res.fullReplace ?? working;
      if (res.fullReplace) {
        engineCallbacks.onWiresChanged?.(nextLevel.wires ?? []);
        engineCallbacks.onCustomSpritesChanged?.(nextLevel.customSprites ?? {});
        engineCallbacks.onLevelReplaced?.(nextLevel);
      } else {
        if (res.layer && res.dirtyCells.length > 0) {
          engineCallbacks.onTileCellsChanged?.(
            res.layer,
            res.dirtyCells,
            nextLevel,
            false
          );
        }
        if (res.entitiesChanged) {
          engineCallbacks.onEntitiesChanged?.(nextLevel.entities);
        }
      }

      if (
        state.selectedEntityId &&
        !nextLevel.entities.some((e) => e.id === state.selectedEntityId)
      ) {
        set({ selectedEntityId: null });
      }
      if (res.fullReplace && state.wireDraftFrom !== null) {
        set({ wireDraftFrom: null });
      }

      syncAfterMutation(nextLevel);
    },

    pushToast(msg) {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
      set({ toast: msg });
      toastTimer = setTimeout(() => {
        toastTimer = null;
        set({ toast: null });
      }, TOAST_DURATION_MS);
    },

    setWorldPopoverOpen(open) {
      set({ worldPopoverOpen: open });
    },

    openCommandPalette(open) {
      set({ commandPaletteOpen: open });
    },

    openShareModal(open) {
      set({ shareModalOpen: open });
    },

    openProjectsDrawer(open) {
      set({ projectsDrawerOpen: open });
    },

    setRadialState(open, pos) {
      set((s) => ({
        radialOpen: open,
        radialPos: pos ?? s.radialPos,
      }));
    },

    dismissHint() {
      set({ hintDismissed: true });
    },

    async initLibrary() {
      let existing = await storage.listProjects();
      if (existing.length === 0) {
        const seedDoc = cloneLevelDoc(get().level);
        seedDoc.id = get().projectId;
        seedDoc.updatedAt = Date.now();
        await storage.saveProject(seedDoc);
        lastSavedFingerprint = computeLevelFingerprint(seedDoc);
        existing = await storage.listProjects();
      }
      set({ projects: existing, storageReady: true });
    },

    async refreshProjects() {
      const projects = await storage.listProjects();
      set({ projects });
    },

    async createNewProject(sizePreset = "standard") {
      const preset =
        STAGE_SIZE_PRESETS.find((p) => p.id === sizePreset) ??
        STAGE_SIZE_PRESETS[0];
      const id = `world_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const doc = createFlatFloorLevel("citadel", id, preset.cols, preset.rows);
      await storage.saveProject(doc);
      get().loadLevel(doc, id, false);
      await get().refreshProjects();
      set({ projectsDrawerOpen: false });
      get().pushToast(`Created ${preset.label} stage`);
    },

    async openProject(id) {
      const doc = await storage.loadProject(id);
      if (!doc) {
        get().pushToast("Project not found");
        return;
      }
      get().loadLevel(doc, id, false);
      set({ projectsDrawerOpen: false });
      get().pushToast(`Opened ${doc.title}`);
    },

    async duplicateProject(id) {
      const copy = await storage.duplicateProject(id);
      if (!copy) {
        get().pushToast("Could not duplicate project");
        return;
      }
      await get().refreshProjects();
      get().pushToast(`Duplicated ${copy.title}`);
    },

    async deleteProject(id) {
      await storage.deleteProject(id);
      const remaining = await storage.listProjects();
      set({ projects: remaining });

      if (get().projectId === id) {
        if (remaining.length > 0) {
          const next = await storage.loadProject(remaining[0].id);
          if (next) {
            get().loadLevel(next, remaining[0].id, false);
          }
        } else {
          const starter = cloneLevelDoc(STARTER_WORLDS[0].build());
          starter.updatedAt = Date.now();
          await storage.saveProject(starter);
          get().loadLevel(starter, starter.id, false);
          await get().refreshProjects();
        }
      }
      get().pushToast("Project deleted");
    },

    async saveCurrentProject(thumbnailBlob) {
      const state = get();
      const docToSave: LevelDocV1 = {
        ...cloneLevelDoc(state.level),
        id: state.projectId,
        updatedAt: Date.now(),
      };
      const savedFp = computeLevelFingerprint(docToSave);

      let resolvedThumb: Blob | null = null;
      if (thumbnailBlob === undefined) {
        if (engineCallbacks.onRequestThumbnail) {
          try {
            resolvedThumb = await engineCallbacks.onRequestThumbnail();
          } catch {
            resolvedThumb = null;
          }
        }
      } else {
        resolvedThumb = thumbnailBlob;
      }

      await storage.saveProject(docToSave, resolvedThumb);
      lastSavedFingerprint = savedFp;

      const currentFp = computeLevelFingerprint(get().level);
      set({ dirty: currentFp !== savedFp });
      await get().refreshProjects();
    },
  };
});
