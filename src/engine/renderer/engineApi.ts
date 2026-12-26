import type {
  CustomVoxelSprite,
  EntityPlacement,
  GhostSample,
  GridPoint,
  LayerId,
  LevelDocV1,
  PackedGhostFrame,
  PlayerConfig,
  SimEvent,
  SimWorld,
  TileType,
  TiltPreset,
  VoxelSpriteTarget,
  WireColor,
  WireLink,
} from "@/engine/types";

export interface OverlayFlags {
  showGrid: boolean;
  showGhostTrail: boolean;
  showJumpRuler: boolean;
}

export interface ITileForgeEngine {
  syncFullLevel(level: LevelDocV1): void;
  applyDirtyCells(
    layer: LayerId,
    cells: GridPoint[],
    level: LevelDocV1
  ): void;
  syncEntities(entities: EntityPlacement[]): void;
  /** Phase 2: Sync 3D Bezier signal wires in build/play mode. */
  syncWires(wires: WireLink[]): void;
  /** Phase 2: Live draft wire preview from sensor cell to hovered cell. */
  setWireDraft(from: GridPoint | null, to: GridPoint | null, color?: WireColor): void;
  /** Phase 2: Highlight currently selected entity in build mode. */
  setSelectedEntity(entityId: string | null): void;
  /** Phase 2: Sync custom 8x8x8 voxel sprites for hero/archetypes. */
  syncCustomSprites(
    sprites: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>>
  ): void;
  setActiveLayer(layer: LayerId): void;
  setTiltPreset(preset: TiltPreset): void;
  setOverlayFlags(opts: OverlayFlags): void;
  setGhostTrail(samples: GhostSample[]): void;
  setPlayGhost(frames: PackedGhostFrame[] | null): void;
  setPlayGhostVisible(visible: boolean): void;
  setHoverPreview(
    cell: GridPoint | null,
    tile: TileType | null,
    previewCells?: GridPoint[],
    showJumpFrom?: GridPoint | null,
    playerCfg?: PlayerConfig
  ): void;
  setTestPin(pin: GridPoint | null): void;
  enterPlayMode(sim: SimWorld, level: LevelDocV1): void;
  exitPlayMode(level: LevelDocV1, keepCameraOn?: GridPoint): void;
  renderSimFrame(
    sim: SimWorld,
    alpha: number,
    events: SimEvent[],
    dt: number
  ): void;
  /** Pure visual idle frame for build mode. */
  renderBuildFrame(dt: number): void;
  pickGridCell(clientX: number, clientY: number): GridPoint | null;
  orbitBy(dx: number, dy: number): void;
  panBy(dx: number, dy: number): void;
  zoomAt(clientX: number, clientY: number, deltaY: number): void;
  zoomByFactor(clientX: number, clientY: number, factor: number): void;
  captureThumbnailBlob(): Promise<Blob | null>;
  triggerPlacementPop(
    layer: LayerId,
    x: number,
    y: number,
    colorHex: number,
    isErase?: boolean
  ): void;
  resize(): void;
  dispose(): void;
}
