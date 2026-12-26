/**
 * Shared types and locked contracts for TileForge 2.5D (Phase 1 + Phase 2).
 *
 * Coordinate system (Grid / Sim):
 * - Origin (0, 0) is the TOP-LEFT corner of the level grid.
 * - +X moves RIGHT (0 .. cols).
 * - +Y moves DOWN (0 .. rows; floor is typically y = rows - 1).
 * - Entity x, y, w, h and PlayerConfig speeds/heights are expressed in TILE UNITS
 *   (1 tile unit = 1 voxel block in the 3D world = TILE_PX legacy pixels).
 *
 * 3D World coordinate mapping (used by the renderer):
 * - worldX = simX
 * - worldY = rows - simY
 * - Tile cell (gx, gy) spans worldX in [gx, gx + 1], worldY in [rows - 1 - gy, rows - gy],
 *   centered at (gx + 0.5, rows - 1 - gy + 0.5).
 */

export const DEFAULT_COLS = 32;
export const DEFAULT_ROWS = 18;
export const CHUNK_SIZE = 16;
export const FIXED_DT = 1 / 60;
export const TILE_PX = 40;

export type LayerId = "bg" | "play" | "fg";
export type BiomeId = "citadel" | "magma" | "glacier" | "ruins";
export type WinCondition = "portal" | "collect_all" | "defeat_all";
export type WireColor = "amber" | "teal" | "crimson" | "sky";
export type EntityDrop = "none" | "coin" | "key" | "heart";

export type TileType =
  | "empty"
  | "stone"
  | "grass"
  | "ice"
  | "lava"
  | "bounce"
  | "crate"
  | "crumble"
  | "oneway"
  | "coin"
  | "portal"
  | "spawn"
  | "pillar"
  | "torch"
  | "switch_onoff"
  | "phase_red"
  | "phase_blue"
  | "spike"
  | "conveyor_r"
  | "conveyor_l"
  | "checkpoint"
  | "key"
  | "lock_door"
  | "rail"
  | "power_boots"
  | "power_shield"
  | "plate";

export const TileCode = {
  EMPTY: 0,
  STONE: 1,
  GRASS: 2,
  ICE: 3,
  LAVA: 4,
  BOUNCE: 5,
  CRATE: 6,
  CRUMBLE: 7,
  ONEWAY: 8,
  COIN: 9,
  PORTAL: 10,
  SPAWN: 11,
  PILLAR: 12,
  TORCH: 13,
  // Phase 2 combinatorial gizmos & power-ups (strictly additive for v1 compatibility)
  SWITCH_ONOFF: 14,
  PHASE_RED: 15,
  PHASE_BLUE: 16,
  SPIKE: 17,
  CONVEYOR_R: 18,
  CONVEYOR_L: 19,
  CHECKPOINT: 20,
  KEY: 21,
  LOCK_DOOR: 22,
  RAIL: 23,
  POWER_BOOTS: 24,
  POWER_SHIELD: 25,
  PLATE: 26,
} as const;

export type TileCodeValue = (typeof TileCode)[keyof typeof TileCode];

export type EntityArchetype =
  | "slime"
  | "drone"
  | "bat"
  | "golem"
  | "companion"
  | "crystal";

export type VoxelSpriteTarget = "player" | EntityArchetype;

export type BehaviorTrigger =
  | "always"
  | "player_near"
  | "every_2s"
  | "on_touch_player";

export type BehaviorAction =
  | "patrol"
  | "chase"
  | "flee"
  | "jump"
  | "orbit"
  | "shoot"
  | "damage_player"
  | "heal_player"
  | "burst_fx"
  | "play_chime";

export interface BehaviorRule {
  trigger: BehaviorTrigger;
  action: BehaviorAction;
  param: number;
  enabled: boolean;
}

export interface EntityPlacement {
  id: string;
  archetype: EntityArchetype;
  /** Left edge in tile units (0..cols). */
  x: number;
  /** Top edge in tile units (0..rows). */
  y: number;
  color: string;
  /** Movement speed in tiles/sec. */
  speed: number;
  hp: number;
  /** Square bounding size in tile units (e.g. 0.72 for slime). */
  size: number;
  behaviors: BehaviorRule[];
  /** Phase 2: Promoted boss gets 1.45x scale, golden crown, boss HP bar, and <50% HP enrage. */
  isBoss?: boolean;
  /** Phase 2: Item dropped when defeated. */
  drop?: EntityDrop;
}

export interface GridPoint {
  x: number;
  y: number;
}

export interface WireLink {
  id: string;
  from: GridPoint;
  to: GridPoint;
  color: WireColor;
}

/**
 * Compact 8x8x8 custom voxel model (512 cells: 0 = air, 1..N = palette index 1-based).
 * Stored flat in Y-major order: idx = y * 64 + z * 8 + x.
 */
export interface CustomVoxelSprite {
  size: 8;
  palette: string[];
  voxels: number[];
}

export interface PlayerConfig {
  /** Max horizontal run speed in tiles/sec. */
  speed: number;
  /** Peak jump height in tile units. */
  jumpHeight: number;
  /** Seconds from takeoff to jump apex. */
  timeToApex: number;
  color: string;
  maxHp: number;
  canShoot: boolean;
  canWallJump: boolean;
  canDash: boolean;
}

export interface LevelLayers {
  bg: number[];
  play: number[];
  fg: number[];
}

export type MedalTier = "none" | "bronze" | "silver" | "gold";
export type StageSizePresetId = "standard" | "wide" | "tower";

export interface ClearCheckMeta {
  fingerprint: string;
  clearTimeSec: number;
  clearedAt: number;
}

export interface PackedGhostFrame {
  t: number;
  x: number;
  y: number;
  f: 1 | -1;
  s: GhostState;
}

export interface StageRecord {
  stageKey: string;
  bestTimeSec: number;
  bestScore: number;
  medal: MedalTier;
  updatedAt: number;
  ghost?: PackedGhostFrame[];
}

export interface LevelDocV1 {
  v: 1;
  id: string;
  title: string;
  biome: BiomeId;
  cols: number;
  rows: number;
  winCondition: WinCondition;
  seed: number;
  player: PlayerConfig;
  layers: LevelLayers;
  entities: EntityPlacement[];
  updatedAt: number;
  /** Phase 2 optional spatial signal wires (sensor cell -> actuator cell). */
  wires?: WireLink[];
  /** Phase 2 optional 8x8x8 custom voxel models keyed by target ("player" | archetype). */
  customSprites?: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>>;
  /** Phase 3 optional creator clear-check verification stamp. */
  clearCheck?: ClearCheckMeta;
  /** Phase 3 optional packed creator ghost replay frames. */
  creatorGhost?: PackedGhostFrame[];
}

export type StudioMode = "build" | "play";
export type EditorTool =
  | "brush"
  | "eraser"
  | "rect"
  | "line"
  | "fill"
  | "eyedropper"
  | "entity"
  | "select"
  | "wire";
export type TiltPreset = "classic" | "diorama" | "flat";

export type GhostState = "run" | "jump" | "fall" | "wall" | "dash" | "dead";

export interface GhostSample {
  /** Center X in tile units. */
  x: number;
  /** Center Y in tile units (top-left origin). */
  y: number;
  vx: number;
  vy: number;
  state: GhostState;
  /** Optional elapsed timestamp (seconds) for live ghost racing. */
  t?: number;
  /** Optional facing direction (1 = right, -1 = left). */
  facing?: 1 | -1;
}

export type SimEvent =
  | { type: "jump"; x: number; y: number; wall?: boolean; doubleJump?: boolean }
  | { type: "land"; x: number; y: number; impactSpeed: number }
  | { type: "bounce"; x: number; y: number }
  | { type: "dash"; x: number; y: number; dirX: number; dirY: number }
  | { type: "coin"; x: number; y: number; value: number }
  | { type: "shoot"; x: number; y: number; fromPlayer: boolean }
  | { type: "hit"; x: number; y: number; color: string }
  | { type: "stomp"; x: number; y: number; color: string; killed: boolean }
  | { type: "crate_break"; x: number; y: number }
  | { type: "crumble_shake"; gx: number; gy: number }
  | { type: "crumble_fall"; gx: number; gy: number }
  | { type: "crumble_respawn"; gx: number; gy: number }
  | { type: "heal"; x: number; y: number; amount: number }
  | { type: "hurt"; x: number; y: number; amount: number }
  | { type: "portal"; x: number; y: number }
  | { type: "victory"; x: number; y: number }
  | { type: "defeat"; x: number; y: number }
  | { type: "chime"; x: number; y: number }
  | { type: "burst_fx"; x: number; y: number; color: string }
  // Phase 2 events
  | { type: "switch_toggle"; gx: number; gy: number; onOffState: boolean }
  | { type: "checkpoint"; gx: number; gy: number }
  | { type: "key_pickup"; x: number; y: number }
  | { type: "door_unlock"; gx: number; gy: number }
  | { type: "powerup"; x: number; y: number; kind: "boots" | "shield" }
  | { type: "shield_break"; x: number; y: number }
  | { type: "boss_enrage"; x: number; y: number };

export interface BossHudInfo {
  name: string;
  hp: number;
  maxHp: number;
  enraged: boolean;
}

export interface PlayHudSnapshot {
  hp: number;
  maxHp: number;
  score: number;
  gemsGot: number;
  gemsTotal: number;
  hostilesDefeated: number;
  hostilesTotal: number;
  elapsedSec: number;
  dashReady: boolean;
  ended: boolean;
  won: boolean;
  usingTestPin: boolean;
  // Phase 2 vitals
  keys?: number;
  hasDoubleJump?: boolean;
  hasShield?: boolean;
  onOffState?: boolean;
  checkpointActive?: boolean;
  boss?: BossHudInfo | null;
}

export interface ProjectSummary {
  id: string;
  title: string;
  biome: BiomeId;
  updatedAt: number;
  thumbnailUrl?: string;
  presetId?: string;
  cols?: number;
  rows?: number;
  clearChecked?: boolean;
  clearTimeSec?: number;
}

export interface SimInput {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  jumpHeld: boolean;
  jumpPressed: boolean;
  dashPressed: boolean;
  shootPressed: boolean;
}

export interface SimPlayer {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  onGround: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  wallDir: -1 | 0 | 1;
  wallCoyoteTimer: number;
  wallCoyoteDir: -1 | 0 | 1;
  wallJumpLockTimer: number;
  dashTimer: number;
  dashCooldown: number;
  dashDirX: number;
  dashDirY: number;
  canAirDash: boolean;
  dropThroughTimer: number;
  invulnTimer: number;
  hitFlashTimer: number;
  shootCooldown: number;
  hp: number;
  maxHp: number;
  score: number;
  standingTileCode: number;
  lastJumpWasWall: boolean;
  // Phase 2 abilities & pickups
  keys: number;
  hasDoubleJump: boolean;
  airJumpsLeft: number;
  hasShield: boolean;
}

export interface SimEntity {
  id: string;
  cfg: EntityPlacement;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  homeX: number;
  homeY: number;
  dir: 1 | -1;
  timer: number;
  shootCooldown: number;
  touchCooldown: number;
  hitFlashTimer: number;
  orbitPhase: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  onGround: boolean;
  floater: boolean;
  hostile: boolean;
  // Phase 2 boss & rail tracking
  isBoss: boolean;
  enraged: boolean;
  railPath: GridPoint[] | null;
  railProgress: number;
  railDir: 1 | -1;
}

export interface SimShot {
  id: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
  fromPlayer: boolean;
}

export interface CrumbleTileState {
  gx: number;
  gy: number;
  phase: "shaking" | "falling";
  timer: number;
}

export interface SimWorld {
  cols: number;
  rows: number;
  seed: number;
  rngState: number;
  winCondition: WinCondition;
  playerConfig: PlayerConfig;
  /** Mutable runtime copy of play layer tile codes (never mutates LevelDocV1). */
  map: Uint8Array;
  /** Indices of removed coins / broken crates / fallen crumble / unlocked doors / collected pickups. */
  hiddenTiles: Set<number>;
  /** Active crumbling blocks keyed by cell index. */
  crumbling: Map<number, CrumbleTileState>;
  /** Phase 2 global ON/OFF switch channel (true = RED solid, false = BLUE solid). */
  onOffState: boolean;
  /** Cooldown preventing rapid switch flutter. */
  switchCooldown: number;
  /** Active checkpoint cell if touched. */
  checkpoint: GridPoint | null;
  checkpointReviveUsed: boolean;
  /** Spatial wires copied from level. */
  wires: WireLink[];
  /** Wire IDs currently energized this tick (for antline glow). */
  activeWireIds: Set<string>;
  /** Cell indices currently energized by an incoming wire. */
  poweredCells: Set<number>;
  /** Cell indices of active pressed pressure plates. */
  pressedPlates: Set<number>;
  tick: number;
  elapsedSec: number;
  hitstopTicks: number;
  nextShotId: number;
  gemsTotal: number;
  gemsGot: number;
  hostilesTotal: number;
  hostilesDefeated: number;
  ended: boolean;
  won: boolean;
  usingTestPin: boolean;
  player: SimPlayer;
  entities: SimEntity[];
  shots: SimShot[];
  ghostTrail: GhostSample[];
}

export interface TileCatalogItem {
  id: TileType;
  code: TileCodeValue;
  label: string;
  shortLabel: string;
  key: string;
  defaultLayer: LayerId;
  color: string;
  accentColor: string;
  category: "terrain" | "mechanics" | "gizmos" | "decor" | "utility";
  description: string;
}

export interface EntityCatalogItem {
  archetype: EntityArchetype;
  label: string;
  color: string;
  /** Speed in tiles/sec. */
  speed: number;
  hp: number;
  /** Size in tile units. */
  size: number;
  floater: boolean;
  description: string;
  behaviors: BehaviorRule[];
}

export interface BiomeDef {
  id: BiomeId;
  label: string;
  shortLabel: string;
  skyTop: number;
  skyBottom: string;
  fog: number;
  stoneColor: number;
  stoneTop: number;
  grassColor: number;
  grassTop: number;
  pillarColor: number;
  accent: number;
  accentHex: string;
  portalColor: number;
  portalHex: string;
  sun: number;
  hemiTop: number;
  hemiBot: number;
  /** Pentatonic scale frequencies (Hz) for musical tile painting. */
  pentatonicScaleHz: number[];
}
