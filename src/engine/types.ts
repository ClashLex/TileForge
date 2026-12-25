/**
 * Shared types and locked contracts for TileForge 2.5D.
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
  | "torch";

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
} as const;

export type TileCodeValue = (typeof TileCode)[keyof typeof TileCode];

export type EntityArchetype =
  | "slime"
  | "drone"
  | "bat"
  | "golem"
  | "companion"
  | "crystal";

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
  /** Square bounding size in tile units (e.g. 0.7 for slime). */
  size: number;
  behaviors: BehaviorRule[];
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
}

export type StudioMode = "build" | "play";
export type EditorTool =
  | "brush"
  | "eraser"
  | "rect"
  | "line"
  | "fill"
  | "eyedropper"
  | "entity";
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
}

export type SimEvent =
  | { type: "jump"; x: number; y: number; wall?: boolean }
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
  | { type: "burst_fx"; x: number; y: number; color: string };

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
}

export interface ProjectSummary {
  id: string;
  title: string;
  biome: BiomeId;
  updatedAt: number;
  thumbnailUrl?: string;
  presetId?: string;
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
  alive: boolean;
  onGround: boolean;
  floater: boolean;
  hostile: boolean;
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
  /** Indices of removed coins / broken crates / fallen crumble tiles. */
  hiddenTiles: Set<number>;
  /** Active crumbling blocks keyed by cell index. */
  crumbling: Map<number, CrumbleTileState>;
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

export interface GridPoint {
  x: number;
  y: number;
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
  category: "terrain" | "mechanics" | "decor" | "utility";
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
