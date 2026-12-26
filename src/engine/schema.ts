import { z } from "zod";
import {
  DEFAULT_PLAYER_CONFIG,
  TILE_TYPE_TO_CODE,
  createEmptyLayer,
  createEntity,
  getEntitySpec,
  tileTypeToCode,
} from "@/engine/catalog";
import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  TILE_PX,
  TileCode,
  type BehaviorAction,
  type BehaviorRule,
  type BehaviorTrigger,
  type BiomeId,
  type ClearCheckMeta,
  type CustomVoxelSprite,
  type EntityArchetype,
  type EntityDrop,
  type EntityPlacement,
  type GhostState,
  type GridPoint,
  type LayerId,
  type LevelDocV1,
  type PackedGhostFrame,
  type PlayerConfig,
  type TileType,
  type VoxelSpriteTarget,
  type WinCondition,
  type WireColor,
  type WireLink,
} from "@/engine/types";

const MAX_TILE_CODE = TileCode.PLATE;
const MIN_GRID_DIM = 4;
const MAX_GRID_DIM = 256;

const BIOME_VALUES = ["citadel", "magma", "glacier", "ruins"] as const;
const WIN_CONDITION_VALUES = ["portal", "collect_all", "defeat_all"] as const;
const ARCHETYPE_VALUES = [
  "slime",
  "drone",
  "bat",
  "golem",
  "companion",
  "crystal",
] as const;
const VOXEL_SPRITE_TARGET_VALUES = [
  "player",
  "slime",
  "drone",
  "bat",
  "golem",
  "companion",
  "crystal",
] as const;
const ENTITY_DROP_VALUES = ["none", "coin", "key", "heart"] as const;
const WIRE_COLOR_VALUES = ["amber", "teal", "crimson", "sky"] as const;
const TRIGGER_VALUES = [
  "always",
  "player_near",
  "every_2s",
  "on_touch_player",
] as const;
const ACTION_VALUES = [
  "patrol",
  "chase",
  "flee",
  "jump",
  "orbit",
  "shoot",
  "damage_player",
  "heal_player",
  "burst_fx",
  "play_chime",
] as const;

export const BiomeIdSchema = z.enum(BIOME_VALUES);
export const WinConditionSchema = z.enum(WIN_CONDITION_VALUES);
export const EntityArchetypeSchema = z.enum(ARCHETYPE_VALUES);
export const VoxelSpriteTargetSchema = z.enum(
  VOXEL_SPRITE_TARGET_VALUES
) satisfies z.ZodType<VoxelSpriteTarget>;
export const EntityDropSchema = z.enum(
  ENTITY_DROP_VALUES
) satisfies z.ZodType<EntityDrop>;
export const WireColorSchema = z.enum(
  WIRE_COLOR_VALUES
) satisfies z.ZodType<WireColor>;
export const BehaviorTriggerSchema = z.enum(TRIGGER_VALUES);
export const BehaviorActionSchema = z.enum(ACTION_VALUES);

export const GridPointSchema = z.object({
  x: z.number().int().min(0).max(MAX_GRID_DIM),
  y: z.number().int().min(0).max(MAX_GRID_DIM),
}) satisfies z.ZodType<GridPoint>;

export const WireLinkSchema = z.object({
  id: z.string().min(1).max(128),
  from: GridPointSchema,
  to: GridPointSchema,
  color: WireColorSchema,
}) satisfies z.ZodType<WireLink>;

export const CustomVoxelSpriteSchema = z.object({
  size: z.literal(8),
  palette: z.array(z.string().min(1).max(32)).max(16),
  voxels: z.array(z.number().int().min(0).max(16)).length(512),
}) satisfies z.ZodType<CustomVoxelSprite>;

export const BehaviorRuleSchema = z.object({
  trigger: BehaviorTriggerSchema,
  action: BehaviorActionSchema,
  param: z.number().finite().min(-100).max(100),
  enabled: z.boolean(),
}) satisfies z.ZodType<BehaviorRule>;

export const EntityPlacementSchema = z.object({
  id: z.string().min(1).max(128),
  archetype: EntityArchetypeSchema,
  x: z.number().finite().min(-4).max(MAX_GRID_DIM + 4),
  y: z.number().finite().min(-4).max(MAX_GRID_DIM + 4),
  color: z.string().min(1).max(32),
  speed: z.number().finite().min(0).max(40),
  hp: z.number().finite().int().min(1).max(999),
  size: z.number().finite().positive().max(8),
  behaviors: z.array(BehaviorRuleSchema).max(32),
  isBoss: z.boolean().optional(),
  drop: EntityDropSchema.optional(),
}) satisfies z.ZodType<EntityPlacement>;

export const PlayerConfigSchema = z.object({
  speed: z.number().finite().positive().max(40),
  jumpHeight: z.number().finite().positive().max(24),
  timeToApex: z.number().finite().positive().max(5),
  color: z.string().min(1).max(32),
  maxHp: z.number().finite().int().min(1).max(99),
  canShoot: z.boolean(),
  canWallJump: z.boolean(),
  canDash: z.boolean(),
}) satisfies z.ZodType<PlayerConfig>;

const LayerArraySchema = z
  .array(z.number().int().min(0).max(MAX_TILE_CODE))
  .max(MAX_GRID_DIM * MAX_GRID_DIM);

export const LevelLayersSchema = z.object({
  bg: LayerArraySchema,
  play: LayerArraySchema,
  fg: LayerArraySchema,
});

export const GhostStateSchema = z.enum([
  "run",
  "jump",
  "fall",
  "wall",
  "dash",
  "dead",
]) satisfies z.ZodType<GhostState>;

export const ClearCheckMetaSchema = z.object({
  fingerprint: z.string().min(8).max(32),
  clearTimeSec: z.number().finite().positive().max(36000),
  clearedAt: z.number().finite().min(0),
}) satisfies z.ZodType<ClearCheckMeta>;

export const PackedGhostFrameSchema = z.object({
  t: z.number().finite().min(0).max(36000),
  x: z.number().finite().min(-4).max(MAX_GRID_DIM + 4),
  y: z.number().finite().min(-4).max(MAX_GRID_DIM + 4),
  f: z.union([z.literal(1), z.literal(-1)]),
  s: GhostStateSchema,
}) satisfies z.ZodType<PackedGhostFrame>;

export const LevelDocV1Schema = z
  .object({
    v: z.literal(1),
    id: z.string().min(1).max(128),
    title: z.string().min(1).max(120),
    biome: BiomeIdSchema,
    cols: z.number().int().min(MIN_GRID_DIM).max(MAX_GRID_DIM),
    rows: z.number().int().min(MIN_GRID_DIM).max(MAX_GRID_DIM),
    winCondition: WinConditionSchema,
    seed: z.number().finite().int(),
    player: PlayerConfigSchema,
    layers: LevelLayersSchema,
    entities: z.array(EntityPlacementSchema).max(500),
    updatedAt: z.number().finite().min(0),
    wires: z.array(WireLinkSchema).max(64).optional(),
    customSprites: z
      .partialRecord(VoxelSpriteTargetSchema, CustomVoxelSpriteSchema.optional())
      .optional(),
    clearCheck: ClearCheckMetaSchema.optional(),
    creatorGhost: z.array(PackedGhostFrameSchema).max(600).optional(),
  })
  .superRefine((doc, ctx) => {
    const expected = doc.cols * doc.rows;
    const layerNames: LayerId[] = ["bg", "play", "fg"];
    for (const layerName of layerNames) {
      if (doc.layers[layerName].length !== expected) {
        ctx.addIssue({
          code: "custom",
          path: ["layers", layerName],
          message: `Layer "${layerName}" must have length ${expected} (cols * rows), got ${doc.layers[layerName].length}.`,
        });
      }
    }
  }) satisfies z.ZodType<LevelDocV1>;

const LegacyRawSchema = z.object({
  id: z.string().optional(),
  title: z.string().optional(),
  name: z.string().optional(),
  biome: z.string().optional(),
  seed: z.number().optional(),
  updatedAt: z.number().optional(),
  world: z
    .object({
      cols: z.number().optional(),
      rows: z.number().optional(),
      gravity: z.number().optional(),
      jumpForce: z.number().optional(),
      winCondition: z.string().optional(),
      player: z.record(z.string(), z.unknown()).optional(),
      tiles: z.array(z.record(z.string(), z.unknown())),
      bg: z.array(z.unknown()).optional(),
      fg: z.array(z.unknown()).optional(),
      entities: z.array(z.record(z.string(), z.unknown())).optional(),
    })
    .loose(),
});

const LEGACY_TILE_ALIASES: Record<string, TileType> = {
  gem: "coin",
  gold: "coin",
  star: "coin",
  spring: "bounce",
  pad: "bounce",
  ledge: "oneway",
  platform: "oneway",
  turf: "grass",
  dirt: "grass",
  block: "stone",
  brick: "stone",
  wall: "stone",
  hazard: "lava",
  spike: "lava",
  spikes: "lava",
  goal: "portal",
  exit: "portal",
  start: "spawn",
  player: "spawn",
  column: "pillar",
  sconce: "torch",
  light: "torch",
  air: "empty",
};

const VALID_BIOME_SET = new Set<string>(BIOME_VALUES);
const VALID_ARCHETYPE_SET = new Set<string>(ARCHETYPE_VALUES);
const VALID_TRIGGER_SET = new Set<string>(TRIGGER_VALUES);
const VALID_ACTION_SET = new Set<string>(ACTION_VALUES);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function resolveBiome(rawBiome: unknown): BiomeId {
  if (typeof rawBiome !== "string") return "citadel";
  const normalized = rawBiome.trim().toLowerCase();
  if (VALID_BIOME_SET.has(normalized)) return normalized as BiomeId;
  if (normalized.includes("lava") || normalized.includes("fire")) return "magma";
  if (normalized.includes("ice") || normalized.includes("snow")) return "glacier";
  if (normalized.includes("emerald") || normalized.includes("jungle")) return "ruins";
  return "citadel";
}

function resolveWinCondition(rawWin: unknown): WinCondition {
  if (typeof rawWin !== "string") return "portal";
  const normalized = rawWin.trim().toLowerCase();
  if (normalized === "portal" || normalized === "goal" || normalized === "exit") {
    return "portal";
  }
  if (
    normalized === "collect_all" ||
    normalized === "collect" ||
    normalized === "gems" ||
    normalized === "coins"
  ) {
    return "collect_all";
  }
  if (
    normalized === "defeat_all" ||
    normalized === "defeat" ||
    normalized === "enemies"
  ) {
    return "defeat_all";
  }
  return "portal";
}

function resolveTileType(rawType: unknown): TileType | null {
  if (typeof rawType !== "string") return null;
  const normalized = rawType.trim().toLowerCase();
  if (Object.prototype.hasOwnProperty.call(TILE_TYPE_TO_CODE, normalized)) {
    return normalized as TileType;
  }
  return LEGACY_TILE_ALIASES[normalized] ?? null;
}

function resolveArchetype(ent: Record<string, unknown>): EntityArchetype {
  const candidates = [ent.archetype, ent.type, ent.kind, ent.id];
  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const normalized = candidate.trim().toLowerCase();
    if (VALID_ARCHETYPE_SET.has(normalized)) {
      return normalized as EntityArchetype;
    }
    for (const known of ARCHETYPE_VALUES) {
      if (normalized.includes(known)) {
        return known;
      }
    }
  }
  return "slime";
}

function sanitizeBehaviors(rawBehaviors: unknown): BehaviorRule[] | undefined {
  if (!Array.isArray(rawBehaviors)) return undefined;
  const out: BehaviorRule[] = [];
  for (const item of rawBehaviors) {
    if (!isRecord(item)) continue;
    const trigger = typeof item.trigger === "string" ? item.trigger.trim() : "";
    const action = typeof item.action === "string" ? item.action.trim() : "";
    if (!VALID_TRIGGER_SET.has(trigger) || !VALID_ACTION_SET.has(action)) {
      continue;
    }
    const rawParam = finiteNumber(item.param) ?? 1;
    out.push({
      trigger: trigger as BehaviorTrigger,
      action: action as BehaviorAction,
      param: clamp(rawParam, -100, 100),
      enabled: typeof item.enabled === "boolean" ? item.enabled : true,
    });
    if (out.length >= 32) break;
  }
  return out.length > 0 ? out : undefined;
}

function derivePlayerConfig(
  rawPlayer: Record<string, unknown> | undefined,
  worldGravity: unknown,
  worldJumpForce: unknown
): PlayerConfig {
  const rawJumpForce =
    finiteNumber(rawPlayer?.jumpForce) ?? finiteNumber(worldJumpForce);
  const rawGravity =
    finiteNumber(rawPlayer?.gravity) ?? finiteNumber(worldGravity);

  let jumpHeight = DEFAULT_PLAYER_CONFIG.jumpHeight;
  let timeToApex = DEFAULT_PLAYER_CONFIG.timeToApex;

  if (
    rawJumpForce !== null &&
    rawGravity !== null &&
    Math.abs(rawJumpForce) > 0 &&
    Math.abs(rawGravity) > 0
  ) {
    const absGravity = Math.abs(rawGravity);
    const absJump = Math.abs(rawJumpForce);
    // Support both per-frame (60Hz px/frame^2) and per-second (px/s^2) legacy constants.
    const gravityPxPerSec2 = absGravity < 20 ? absGravity * 3600 : absGravity;
    const jumpPxPerSec = absGravity < 20 ? absJump * 60 : absJump;

    const derivedApex = jumpPxPerSec / gravityPxPerSec2;
    const derivedHeightPx =
      (jumpPxPerSec * jumpPxPerSec) / (2 * gravityPxPerSec2);
    const derivedHeightTiles = derivedHeightPx / TILE_PX;

    if (Number.isFinite(derivedApex) && derivedApex > 0) {
      timeToApex = clamp(Number(derivedApex.toFixed(3)), 0.15, 1.2);
    }
    if (Number.isFinite(derivedHeightTiles) && derivedHeightTiles > 0) {
      jumpHeight = clamp(Number(derivedHeightTiles.toFixed(3)), 1.2, 10);
    }
  } else {
    const directJumpHeight = finiteNumber(rawPlayer?.jumpHeight);
    if (directJumpHeight !== null && directJumpHeight > 0) {
      jumpHeight = clamp(directJumpHeight, 1.2, 10);
    }
    const directApex = finiteNumber(rawPlayer?.timeToApex);
    if (directApex !== null && directApex > 0) {
      timeToApex = clamp(directApex, 0.15, 1.2);
    }
  }

  let speed = DEFAULT_PLAYER_CONFIG.speed;
  const rawSpeed = finiteNumber(rawPlayer?.speed);
  if (rawSpeed !== null && rawSpeed > 0) {
    const scaled = rawSpeed > 30 ? rawSpeed / TILE_PX : rawSpeed;
    speed = clamp(Number(scaled.toFixed(3)), 2, 20);
  }

  const rawMaxHp = finiteNumber(rawPlayer?.maxHp) ?? finiteNumber(rawPlayer?.hp);
  const maxHp =
    rawMaxHp !== null && rawMaxHp > 0
      ? clamp(Math.round(rawMaxHp), 1, 99)
      : DEFAULT_PLAYER_CONFIG.maxHp;

  const color =
    typeof rawPlayer?.color === "string" && rawPlayer.color.trim().length > 0
      ? rawPlayer.color.trim().slice(0, 32)
      : DEFAULT_PLAYER_CONFIG.color;

  return {
    speed,
    jumpHeight,
    timeToApex,
    color,
    maxHp,
    canShoot:
      typeof rawPlayer?.canShoot === "boolean"
        ? rawPlayer.canShoot
        : DEFAULT_PLAYER_CONFIG.canShoot,
    canWallJump:
      typeof rawPlayer?.canWallJump === "boolean"
        ? rawPlayer.canWallJump
        : DEFAULT_PLAYER_CONFIG.canWallJump,
    canDash:
      typeof rawPlayer?.canDash === "boolean"
        ? rawPlayer.canDash
        : DEFAULT_PLAYER_CONFIG.canDash,
  };
}

function writeLegacyTilesIntoLayer(
  items: unknown[],
  cols: number,
  rows: number,
  layers: { bg: number[]; play: number[]; fg: number[] },
  defaultLayer: LayerId
): void {
  for (const item of items) {
    if (!isRecord(item)) continue;
    const rawX = finiteNumber(item.x);
    const rawY = finiteNumber(item.y);
    if (rawX === null || rawY === null) continue;
    const x = Math.trunc(rawX);
    const y = Math.trunc(rawY);
    if (x < 0 || x >= cols || y < 0 || y >= rows) continue;

    const tileType = resolveTileType(item.type);
    if (!tileType) continue;

    let targetLayer: LayerId = defaultLayer;
    if (item.layer === "bg" || item.layer === "play" || item.layer === "fg") {
      targetLayer = item.layer;
    }

    layers[targetLayer][y * cols + x] = tileTypeToCode(tileType);
  }
}

function formatZodIssues(error: z.ZodError): string {
  const first = error.issues[0];
  if (!first) return "Invalid level schema.";
  const path = first.path.length > 0 ? `${first.path.join(".")}: ` : "";
  return `Invalid level data (${path}${first.message})`;
}

/**
 * Validates a LevelDocV1 payload strictly with Zod v4, or detects and migrates
 * legacy single-file HTML prototype JSON exports into a valid LevelDocV1.
 */
export function parseAndMigrateLevel(
  raw: unknown
): { ok: true; level: LevelDocV1 } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: "Level JSON must be an object." };
  }

  const direct = LevelDocV1Schema.safeParse(raw);
  if (direct.success) {
    return { ok: true, level: direct.data };
  }

  // If the document already declares schema version 1, report its exact error.
  if (raw.v === 1) {
    return { ok: false, error: formatZodIssues(direct.error) };
  }

  const legacy = LegacyRawSchema.safeParse(raw);
  if (!legacy.success) {
    if ("world" in raw) {
      return {
        ok: false,
        error: `Invalid legacy level format: ${formatZodIssues(legacy.error)}`,
      };
    }
    return {
      ok: false,
      error: `Unrecognized level format (expected v: 1 or legacy { world: { tiles } }). ${formatZodIssues(direct.error)}`,
    };
  }

  const data = legacy.data;
  const world = data.world;

  const cols = clamp(
    Math.round(finiteNumber(world.cols) ?? DEFAULT_COLS),
    MIN_GRID_DIM,
    MAX_GRID_DIM
  );
  const rows = clamp(
    Math.round(finiteNumber(world.rows) ?? DEFAULT_ROWS),
    MIN_GRID_DIM,
    MAX_GRID_DIM
  );

  const layers = {
    bg: createEmptyLayer(cols, rows),
    play: createEmptyLayer(cols, rows),
    fg: createEmptyLayer(cols, rows),
  };

  if (Array.isArray(world.bg)) {
    writeLegacyTilesIntoLayer(world.bg, cols, rows, layers, "bg");
  }
  writeLegacyTilesIntoLayer(world.tiles, cols, rows, layers, "play");
  if (Array.isArray(world.fg)) {
    writeLegacyTilesIntoLayer(world.fg, cols, rows, layers, "fg");
  }

  const player = derivePlayerConfig(world.player, world.gravity, world.jumpForce);

  const usedIds = new Set<string>();
  const entities: EntityPlacement[] = [];
  if (Array.isArray(world.entities)) {
    for (let i = 0; i < world.entities.length && entities.length < 500; i++) {
      const rawEnt = world.entities[i];
      if (!isRecord(rawEnt)) continue;

      const archetype = resolveArchetype(rawEnt);
      const spec = getEntitySpec(archetype);

      const rawSize = finiteNumber(rawEnt.size);
      const size =
        rawSize !== null && rawSize > 0
          ? clamp(Number((rawSize / TILE_PX).toFixed(4)), 0.3, 4)
          : spec.size;

      const rawX = finiteNumber(rawEnt.x);
      const rawY = finiteNumber(rawEnt.y);
      const maxX = Math.max(0, cols - size);
      const maxY = Math.max(0, rows - size);
      const x =
        rawX !== null
          ? clamp(Number((rawX / TILE_PX).toFixed(4)), 0, maxX)
          : clamp(cols / 2, 0, maxX);
      const y =
        rawY !== null
          ? clamp(Number((rawY / TILE_PX).toFixed(4)), 0, maxY)
          : clamp(rows - 2 - size, 0, maxY);

      const rawSpeed = finiteNumber(rawEnt.speed);
      const speed =
        rawSpeed !== null && rawSpeed >= 0
          ? clamp(Number((rawSpeed / TILE_PX).toFixed(4)), 0, 25)
          : spec.speed;

      const rawHp = finiteNumber(rawEnt.hp);
      const hp =
        rawHp !== null && rawHp > 0 ? clamp(Math.round(rawHp), 1, 999) : spec.hp;

      const color =
        typeof rawEnt.color === "string" && rawEnt.color.trim().length > 0
          ? rawEnt.color.trim().slice(0, 32)
          : spec.color;

      let id =
        typeof rawEnt.id === "string" && rawEnt.id.trim().length > 0
          ? rawEnt.id.trim().slice(0, 128)
          : `migrated_${archetype}_${i + 1}`;
      if (usedIds.has(id)) {
        let suffix = 2;
        while (usedIds.has(`${id}_${suffix}`)) suffix++;
        id = `${id}_${suffix}`.slice(0, 128);
      }
      usedIds.add(id);

      const behaviors = sanitizeBehaviors(rawEnt.behaviors);
      entities.push(
        createEntity(archetype, x, y, {
          id,
          x,
          y,
          color,
          speed,
          hp,
          size,
          ...(behaviors ? { behaviors } : {}),
        })
      );
    }
  }

  const rawTitle = (data.title ?? data.name ?? "Imported Legacy Stage").trim();
  const title = rawTitle.length > 0 ? rawTitle.slice(0, 120) : "Imported Legacy Stage";
  const rawId = (data.id ?? `legacy_${Date.now()}`).trim();
  const id = rawId.length > 0 ? rawId.slice(0, 128) : `legacy_${Date.now()}`;
  const rawSeed = finiteNumber(data.seed);
  const seed = rawSeed !== null ? Math.trunc(rawSeed) : 104729;
  const rawUpdatedAt = finiteNumber(data.updatedAt);
  const updatedAt = rawUpdatedAt !== null && rawUpdatedAt >= 0 ? rawUpdatedAt : 0;

  const migrated: LevelDocV1 = {
    v: 1,
    id,
    title,
    biome: resolveBiome(data.biome),
    cols,
    rows,
    winCondition: resolveWinCondition(world.winCondition),
    seed,
    player,
    layers,
    entities,
    updatedAt,
  };

  const checked = LevelDocV1Schema.safeParse(migrated);
  if (!checked.success) {
    return {
      ok: false,
      error: `Migration produced invalid level: ${formatZodIssues(checked.error)}`,
    };
  }
  return { ok: true, level: checked.data };
}
