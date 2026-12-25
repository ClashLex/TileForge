import type {
  BiomeId,
  EditorTool,
  EntityArchetype,
  EntityPlacement,
  GhostSample,
  GridPoint,
  LayerId,
  LevelDocV1,
  PlayHudSnapshot,
  ProjectSummary,
  StudioMode,
  TileType,
  TiltPreset,
  WinCondition,
} from "@/engine/types";

export interface EngineCallbacks {
  onTileCellsChanged?: (
    layer: LayerId,
    cells: GridPoint[],
    level: LevelDocV1,
    isErase?: boolean
  ) => void;
  onLevelReplaced?: (level: LevelDocV1) => void;
  onEntitiesChanged?: (entities: EntityPlacement[]) => void;
  onRequestThumbnail?: () => Promise<Blob | null>;
}

export interface EditorStoreState {
  level: LevelDocV1;
  projectId: string;
  dirty: boolean;
  projects: ProjectSummary[];
  storageReady: boolean;

  mode: StudioMode;
  activeLayer: LayerId;
  activeTool: EditorTool;
  activeTile: TileType;
  activeEntity: EntityArchetype;
  brushSize: 1 | 2;

  tiltPreset: TiltPreset;
  showGrid: boolean;
  showGhostTrail: boolean;
  showJumpRuler: boolean;
  muted: boolean;

  hoverCell: GridPoint | null;
  testPin: GridPoint | null;
  lastGhostTrail: GhostSample[];
  playHud: PlayHudSnapshot;

  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;

  worldPopoverOpen: boolean;
  commandPaletteOpen: boolean;
  shareModalOpen: boolean;
  projectsDrawerOpen: boolean;
  radialOpen: boolean;
  radialPos: { x: number; y: number };
  toast: string | null;
  hintDismissed: boolean;

  // Engine listener hooks (imperative bridge to avoid React 60Hz re-renders)
  registerEngineCallbacks: (callbacks: EngineCallbacks) => void;
  clearEngineCallbacks: () => void;

  // Mode & playtesting
  setMode: (mode: StudioMode) => void;
  startPlay: (fromCursor?: GridPoint | null) => void;
  stopPlay: () => void;
  restartPlay: () => void;
  setTestPin: (pin: GridPoint | null) => void;
  updatePlayHud: (snap: PlayHudSnapshot) => void;
  setLastGhostTrail: (samples: GhostSample[]) => void;

  // Editing tool state
  setActiveLayer: (layer: LayerId) => void;
  cycleActiveLayer: (dir: 1 | -1) => void;
  setActiveTool: (tool: EditorTool) => void;
  selectTile: (tile: TileType, autoRouteLayer?: boolean) => void;
  selectEntity: (archetype: EntityArchetype) => void;
  setBrushSize: (size: 1 | 2) => void;
  setHoverCell: (cell: GridPoint | null) => void;

  // Viewport & overlays
  setTiltPreset: (preset: TiltPreset) => void;
  cycleTiltPreset: () => void;
  toggleGrid: () => void;
  toggleGhostTrail: () => void;
  toggleJumpRuler: () => void;
  toggleMute: () => void;

  // Direct transactional world mutations (called by ViewportCanvas)
  beginTileStroke: (label: string, layer?: LayerId) => void;
  paintTileCell: (
    x: number,
    y: number,
    tile: TileType,
    layer?: LayerId
  ) => boolean;
  paintTileCellsBatch: (
    cells: GridPoint[],
    tile: TileType,
    label: string,
    layer?: LayerId
  ) => boolean;
  commitTileStroke: () => void;
  cancelTileStroke: () => void;
  placeEntityAt: (archetype: EntityArchetype, gx: number, gy: number) => boolean;
  eraseAt: (gx: number, gy: number, layer?: LayerId) => boolean;
  pickCellSample: (
    gx: number,
    gy: number
  ) => { tile: TileType; layer: LayerId } | null;

  // Level metadata & generators
  setBiome: (biome: BiomeId) => void;
  setWinCondition: (goal: WinCondition) => void;
  setTitle: (title: string) => void;
  loadLevel: (doc: LevelDocV1, projectId?: string, pushUndo?: boolean) => void;
  loadStarter: (starterId: string) => void;
  shuffleStage: () => void;
  resetFlatFloor: () => void;

  // Undo / Redo
  undo: () => void;
  redo: () => void;

  // UI chrome & modals
  pushToast: (msg: string) => void;
  setWorldPopoverOpen: (open: boolean) => void;
  openCommandPalette: (open: boolean) => void;
  openShareModal: (open: boolean) => void;
  openProjectsDrawer: (open: boolean) => void;
  setRadialState: (open: boolean, pos?: { x: number; y: number }) => void;
  dismissHint: () => void;

  // Local-first library
  initLibrary: () => Promise<void>;
  refreshProjects: () => Promise<void>;
  createNewProject: () => Promise<void>;
  openProject: (id: string) => Promise<void>;
  duplicateProject: (id: string) => Promise<void>;
  deleteProject: (id: string) => Promise<void>;
  saveCurrentProject: (thumbnailBlob?: Blob | null) => Promise<void>;
}
