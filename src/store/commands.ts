import { cloneBehaviors, cloneLevelDoc } from "@/engine/catalog";
import type {
  EntityPlacement,
  GridPoint,
  LayerId,
  LevelDocV1,
} from "@/engine/types";

export interface CommandResult {
  layer?: LayerId;
  dirtyCells: GridPoint[];
  fullReplace?: LevelDocV1;
  entitiesChanged?: boolean;
}

export interface Command {
  readonly label: string;
  undo(level: LevelDocV1): CommandResult;
  redo(level: LevelDocV1): CommandResult;
}

export function cloneEntityList(list: EntityPlacement[]): EntityPlacement[] {
  return list.map((entity) => ({
    ...entity,
    behaviors: cloneBehaviors(entity.behaviors),
  }));
}

/**
 * Compact command storing tile edits on one layer as flat `[idx, prevCode, nextCode]` triples.
 */
export class TileDeltaCommand implements Command {
  public readonly label: string;
  public readonly layer: LayerId;
  public readonly deltas: Int32Array;

  constructor(label: string, layer: LayerId, deltas: Int32Array) {
    this.label = label;
    this.layer = layer;
    this.deltas = deltas;
  }

  undo(level: LevelDocV1): CommandResult {
    const arr = level.layers[this.layer];
    const cols = level.cols;
    const dirtyCells: GridPoint[] = [];

    for (let i = this.deltas.length - 3; i >= 0; i -= 3) {
      const idx = this.deltas[i];
      const prevCode = this.deltas[i + 1];
      if (idx < 0 || idx >= arr.length) continue;
      arr[idx] = prevCode;
      dirtyCells.push({ x: idx % cols, y: Math.floor(idx / cols) });
    }

    return { layer: this.layer, dirtyCells };
  }

  redo(level: LevelDocV1): CommandResult {
    const arr = level.layers[this.layer];
    const cols = level.cols;
    const dirtyCells: GridPoint[] = [];

    for (let i = 0; i + 2 < this.deltas.length; i += 3) {
      const idx = this.deltas[i];
      const nextCode = this.deltas[i + 2];
      if (idx < 0 || idx >= arr.length) continue;
      arr[idx] = nextCode;
      dirtyCells.push({ x: idx % cols, y: Math.floor(idx / cols) });
    }

    return { layer: this.layer, dirtyCells };
  }
}

/**
 * Command capturing entity list additions, removals, or edits.
 */
export class EntityListCommand implements Command {
  public readonly label: string;
  private readonly before: EntityPlacement[];
  private readonly after: EntityPlacement[];

  constructor(
    label: string,
    before: EntityPlacement[],
    after: EntityPlacement[]
  ) {
    this.label = label;
    this.before = cloneEntityList(before);
    this.after = cloneEntityList(after);
  }

  undo(level: LevelDocV1): CommandResult {
    level.entities = cloneEntityList(this.before);
    return { dirtyCells: [], entitiesChanged: true };
  }

  redo(level: LevelDocV1): CommandResult {
    level.entities = cloneEntityList(this.after);
    return { dirtyCells: [], entitiesChanged: true };
  }
}

/**
 * Snapshot command used for biome swaps, preset loads, shuffles, resets, and imports
 * so every level field (tiles, metadata, biome, winCondition, entities) undoes cleanly.
 */
export class FullLevelCommand implements Command {
  public readonly label: string;
  private readonly before: LevelDocV1;
  private readonly after: LevelDocV1;

  constructor(label: string, before: LevelDocV1, after: LevelDocV1) {
    this.label = label;
    this.before = cloneLevelDoc(before);
    this.after = cloneLevelDoc(after);
  }

  undo(_level: LevelDocV1): CommandResult {
    return {
      dirtyCells: [],
      fullReplace: cloneLevelDoc(this.before),
      entitiesChanged: true,
    };
  }

  redo(_level: LevelDocV1): CommandResult {
    return {
      dirtyCells: [],
      fullReplace: cloneLevelDoc(this.after),
      entitiesChanged: true,
    };
  }
}

interface ActiveTileStroke {
  label: string;
  layer: LayerId;
  changes: Map<number, { prev: number; next: number }>;
}

export interface HistoryStatus {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

/**
 * Bounded command history (default 150 steps) with transactional drag-stroke coalescing.
 */
export class CommandHistory {
  private readonly maxSteps: number;
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private activeStroke: ActiveTileStroke | null = null;

  constructor(maxSteps = 150) {
    this.maxSteps = Math.max(1, maxSteps);
  }

  beginTileStroke(label: string, layer: LayerId): void {
    if (this.activeStroke) {
      this.commitTileStroke();
    }
    this.activeStroke = {
      label,
      layer,
      changes: new Map(),
    };
  }

  isStrokeActive(): boolean {
    return this.activeStroke !== null;
  }

  getActiveStrokeLayer(): LayerId | null {
    return this.activeStroke?.layer ?? null;
  }

  recordTileChange(idx: number, prevCode: number, nextCode: number): void {
    if (!this.activeStroke) return;
    const existing = this.activeStroke.changes.get(idx);
    if (existing) {
      // Preserve true original prevCode if cell is repainted inside the same stroke.
      existing.next = nextCode;
      return;
    }
    if (prevCode === nextCode) return;
    this.activeStroke.changes.set(idx, { prev: prevCode, next: nextCode });
  }

  commitTileStroke(): TileDeltaCommand | null {
    if (!this.activeStroke) return null;
    const stroke = this.activeStroke;
    this.activeStroke = null;

    const entries: Array<[number, number, number]> = [];
    for (const [idx, pair] of stroke.changes.entries()) {
      if (pair.prev !== pair.next) {
        entries.push([idx, pair.prev, pair.next]);
      }
    }

    if (entries.length === 0) {
      return null;
    }

    const deltas = new Int32Array(entries.length * 3);
    for (let i = 0; i < entries.length; i++) {
      const base = i * 3;
      deltas[base] = entries[i][0];
      deltas[base + 1] = entries[i][1];
      deltas[base + 2] = entries[i][2];
    }

    const cmd = new TileDeltaCommand(stroke.label, stroke.layer, deltas);
    this.push(cmd);
    return cmd;
  }

  cancelTileStroke(level: LevelDocV1): CommandResult | null {
    if (!this.activeStroke) return null;
    const stroke = this.activeStroke;
    this.activeStroke = null;

    const arr = level.layers[stroke.layer];
    const cols = level.cols;
    const dirtyCells: GridPoint[] = [];

    for (const [idx, pair] of stroke.changes.entries()) {
      if (idx < 0 || idx >= arr.length) continue;
      if (arr[idx] !== pair.prev) {
        arr[idx] = pair.prev;
        dirtyCells.push({ x: idx % cols, y: Math.floor(idx / cols) });
      }
    }

    return { layer: stroke.layer, dirtyCells };
  }

  push(cmd: Command): void {
    this.undoStack.push(cmd);
    if (this.undoStack.length > this.maxSteps) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  undo(level: LevelDocV1): CommandResult | null {
    const cmd = this.undoStack.pop();
    if (!cmd) return null;
    const result = cmd.undo(level);
    this.redoStack.push(cmd);
    return result;
  }

  redo(level: LevelDocV1): CommandResult | null {
    const cmd = this.redoStack.pop();
    if (!cmd) return null;
    const result = cmd.redo(level);
    this.undoStack.push(cmd);
    return result;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.activeStroke = null;
  }

  getStatus(): HistoryStatus {
    const topUndo = this.undoStack[this.undoStack.length - 1];
    const topRedo = this.redoStack[this.redoStack.length - 1];
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoLabel: topUndo?.label ?? null,
      redoLabel: topRedo?.label ?? null,
    };
  }
}
