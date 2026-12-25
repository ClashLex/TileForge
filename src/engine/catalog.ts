import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  TileCode,
  type BehaviorRule,
  type BiomeDef,
  type BiomeId,
  type EntityArchetype,
  type EntityCatalogItem,
  type EntityPlacement,
  type LevelDocV1,
  type PlayerConfig,
  type TileCatalogItem,
  type TileCodeValue,
  type TileType,
} from "@/engine/types";

export const DEFAULT_PLAYER_CONFIG: PlayerConfig = {
  speed: 7.4,
  jumpHeight: 3.45,
  timeToApex: 0.34,
  color: "#F59E0B",
  maxHp: 5,
  canShoot: true,
  canWallJump: true,
  canDash: true,
};

export const TILE_TYPE_TO_CODE: Record<TileType, TileCodeValue> = {
  empty: TileCode.EMPTY,
  stone: TileCode.STONE,
  grass: TileCode.GRASS,
  ice: TileCode.ICE,
  lava: TileCode.LAVA,
  bounce: TileCode.BOUNCE,
  crate: TileCode.CRATE,
  crumble: TileCode.CRUMBLE,
  oneway: TileCode.ONEWAY,
  coin: TileCode.COIN,
  portal: TileCode.PORTAL,
  spawn: TileCode.SPAWN,
  pillar: TileCode.PILLAR,
  torch: TileCode.TORCH,
};

export const CODE_TO_TILE_TYPE: Record<number, TileType> = {
  [TileCode.EMPTY]: "empty",
  [TileCode.STONE]: "stone",
  [TileCode.GRASS]: "grass",
  [TileCode.ICE]: "ice",
  [TileCode.LAVA]: "lava",
  [TileCode.BOUNCE]: "bounce",
  [TileCode.CRATE]: "crate",
  [TileCode.CRUMBLE]: "crumble",
  [TileCode.ONEWAY]: "oneway",
  [TileCode.COIN]: "coin",
  [TileCode.PORTAL]: "portal",
  [TileCode.SPAWN]: "spawn",
  [TileCode.PILLAR]: "pillar",
  [TileCode.TORCH]: "torch",
};

/** Full solid blocks that block movement from all 4 sides. */
export const SOLID_CODES = new Set<number>([
  TileCode.STONE,
  TileCode.GRASS,
  TileCode.ICE,
  TileCode.BOUNCE,
  TileCode.CRATE,
  TileCode.CRUMBLE,
]);

/** Terrain blocks that smart-merge visually via 4-bit cardinal auto-tiling. */
export const MERGE_TERRAIN_CODES = new Set<number>([
  TileCode.STONE,
  TileCode.GRASS,
  TileCode.ICE,
  TileCode.PILLAR,
]);

/** One-way pass-through platforms (land from above, drop with Down + Jump). */
export const ONEWAY_CODES = new Set<number>([TileCode.ONEWAY]);

/** Non-solid interactive tiles checked via overlap. */
export const INTERACTIVE_CODES = new Set<number>([
  TileCode.LAVA,
  TileCode.COIN,
  TileCode.PORTAL,
  TileCode.SPAWN,
]);

/** Decorative/dynamic tile codes rendered as bespoke meshes rather than opaque cubes. */
export const MESH_TILE_CODES = new Set<number>([
  TileCode.STONE,
  TileCode.GRASS,
  TileCode.ICE,
  TileCode.LAVA,
  TileCode.BOUNCE,
  TileCode.CRATE,
  TileCode.CRUMBLE,
  TileCode.ONEWAY,
  TileCode.PILLAR,
]);

export function tileTypeToCode(type: TileType): TileCodeValue {
  return TILE_TYPE_TO_CODE[type] ?? TileCode.EMPTY;
}

export function codeToTileType(code: number): TileType {
  return CODE_TO_TILE_TYPE[code] ?? "empty";
}

export function isSolidCode(code: number): boolean {
  return SOLID_CODES.has(code);
}

export function isOpaqueCode(code: number): boolean {
  return (
    code === TileCode.STONE ||
    code === TileCode.GRASS ||
    code === TileCode.ICE ||
    code === TileCode.CRATE ||
    code === TileCode.CRUMBLE
  );
}

export const BIOMES: Record<BiomeId, BiomeDef> = {
  citadel: {
    id: "citadel",
    label: "Sky Citadel",
    shortLabel: "Citadel",
    skyTop: 0x101c2f,
    skyBottom: "#1f3451",
    fog: 0x16253c,
    stoneColor: 0x3b4d66,
    stoneTop: 0x7c93b0,
    grassColor: 0x1d4034,
    grassTop: 0x10b981,
    pillarColor: 0x2b3a50,
    accent: 0xf59e0b,
    accentHex: "#f59e0b",
    portalColor: 0x2dd4bf,
    portalHex: "#2dd4bf",
    sun: 0xfff0cc,
    hemiTop: 0x9cd0ff,
    hemiBot: 0x1f2e42,
    // C major pentatonic across two warm octaves
    pentatonicScaleHz: [
      261.63, 293.66, 329.63, 392.0, 440.0,
      523.25, 587.33, 659.25, 783.99, 880.0,
    ],
  },
  magma: {
    id: "magma",
    label: "Magma Forge",
    shortLabel: "Magma",
    skyTop: 0x231014,
    skyBottom: "#3d1a16",
    fog: 0x2b1315,
    stoneColor: 0x452b2e,
    stoneTop: 0x855056,
    grassColor: 0x522814,
    grassTop: 0xf97316,
    pillarColor: 0x331f22,
    accent: 0xef4444,
    accentHex: "#ef4444",
    portalColor: 0xfbbf24,
    portalHex: "#fbbf24",
    sun: 0xffc6a3,
    hemiTop: 0xffa07a,
    hemiBot: 0x361614,
    // D minor pentatonic
    pentatonicScaleHz: [
      220.0, 261.63, 293.66, 329.63, 392.0,
      440.0, 523.25, 587.33, 659.25, 783.99,
    ],
  },
  glacier: {
    id: "glacier",
    label: "Glacier Vault",
    shortLabel: "Glacier",
    skyTop: 0x0b1f33,
    skyBottom: "#1b4464",
    fog: 0x12304a,
    stoneColor: 0x2c4863,
    stoneTop: 0x76a8cc,
    grassColor: 0x1a4f69,
    grassTop: 0x38bdf8,
    pillarColor: 0x20384f,
    accent: 0x38bdf8,
    accentHex: "#38bdf8",
    portalColor: 0x34d399,
    portalHex: "#34d399",
    sun: 0xe6f6ff,
    hemiTop: 0xbde8ff,
    hemiBot: 0x153147,
    // F Lydian-flavored pentatonic
    pentatonicScaleHz: [
      293.66, 329.63, 392.0, 440.0, 493.88,
      587.33, 659.25, 783.99, 880.0, 987.77,
    ],
  },
  ruins: {
    id: "ruins",
    label: "Emerald Ruins",
    shortLabel: "Ruins",
    skyTop: 0x0d211d,
    skyBottom: "#1d4239",
    fog: 0x14302a,
    stoneColor: 0x31453e,
    stoneTop: 0x678a7d,
    grassColor: 0x1b4735,
    grassTop: 0x34d399,
    pillarColor: 0x243630,
    accent: 0xfbbf24,
    accentHex: "#fbbf24",
    portalColor: 0x38bdf8,
    portalHex: "#38bdf8",
    sun: 0xfff5d1,
    hemiTop: 0xa7f3d0,
    hemiBot: 0x163129,
    // G major pentatonic
    pentatonicScaleHz: [
      246.94, 293.66, 329.63, 392.0, 493.88,
      587.33, 659.25, 783.99, 987.77, 1174.66,
    ],
  },
};

export const BIOME_LIST: BiomeDef[] = Object.values(BIOMES);

export const TILE_CATALOG: TileCatalogItem[] = [
  {
    id: "stone",
    code: TileCode.STONE,
    label: "Stone Block",
    shortLabel: "Stone",
    key: "1",
    defaultLayer: "play",
    color: "#475569",
    accentColor: "#94a3b8",
    category: "terrain",
    description: "Solid structural masonry with auto-capped edges.",
  },
  {
    id: "grass",
    code: TileCode.GRASS,
    label: "Turf Block",
    shortLabel: "Turf",
    key: "2",
    defaultLayer: "play",
    color: "#1e3a2f",
    accentColor: "#10b981",
    category: "terrain",
    description: "Rich topped terrain that drapes over exposed edges.",
  },
  {
    id: "ice",
    code: TileCode.ICE,
    label: "Ice Block",
    shortLabel: "Ice",
    key: "3",
    defaultLayer: "play",
    color: "#0ea5e9",
    accentColor: "#bae6fd",
    category: "terrain",
    description: "Low-friction slippery ice for high-momentum runs.",
  },
  {
    id: "oneway",
    code: TileCode.ONEWAY,
    label: "Ledge",
    shortLabel: "Ledge",
    key: "4",
    defaultLayer: "play",
    color: "#78573a",
    accentColor: "#d9b382",
    category: "mechanics",
    description: "Jump up through; hold Down + Jump to drop through.",
  },
  {
    id: "crumble",
    code: TileCode.CRUMBLE,
    label: "Crumble",
    shortLabel: "Crumble",
    key: "5",
    defaultLayer: "play",
    color: "#6b5548",
    accentColor: "#d6b28f",
    category: "mechanics",
    description: "Shakes and falls shortly after landing, then respawns.",
  },
  {
    id: "bounce",
    code: TileCode.BOUNCE,
    label: "Spring Pad",
    shortLabel: "Spring",
    key: "6",
    defaultLayer: "play",
    color: "#334155",
    accentColor: "#f59e0b",
    category: "mechanics",
    description: "Launches players high and refreshes air-dash.",
  },
  {
    id: "crate",
    code: TileCode.CRATE,
    label: "Crate",
    shortLabel: "Crate",
    key: "7",
    defaultLayer: "play",
    color: "#92400e",
    accentColor: "#fbbf24",
    category: "mechanics",
    description: "Destructible timber crate broken by shots or stomps.",
  },
  {
    id: "lava",
    code: TileCode.LAVA,
    label: "Lava Pool",
    shortLabel: "Lava",
    key: "8",
    defaultLayer: "play",
    color: "#b91c1c",
    accentColor: "#ffd246",
    category: "mechanics",
    description: "Molten hazard that hurts and bounces on contact.",
  },
  {
    id: "coin",
    code: TileCode.COIN,
    label: "Gem",
    shortLabel: "Gem",
    key: "9",
    defaultLayer: "play",
    color: "#f59e0b",
    accentColor: "#fde68a",
    category: "mechanics",
    description: "Collectible gem worth 100 points.",
  },
  {
    id: "portal",
    code: TileCode.PORTAL,
    label: "Goal Portal",
    shortLabel: "Portal",
    key: "0",
    defaultLayer: "play",
    color: "#14b8a6",
    accentColor: "#99f6e4",
    category: "utility",
    description: "Stage finish gate for Portal victory mode.",
  },
  {
    id: "spawn",
    code: TileCode.SPAWN,
    label: "Start Flag",
    shortLabel: "Spawn",
    key: "P",
    defaultLayer: "play",
    color: "#2dd4bf",
    accentColor: "#ece8da",
    category: "utility",
    description: "Player starting point (one active per stage).",
  },
  {
    id: "pillar",
    code: TileCode.PILLAR,
    label: "Pillar",
    shortLabel: "Pillar",
    key: "",
    defaultLayer: "bg",
    color: "#334155",
    accentColor: "#64748b",
    category: "decor",
    description: "Architectural column suited for background or framing.",
  },
  {
    id: "torch",
    code: TileCode.TORCH,
    label: "Torch",
    shortLabel: "Torch",
    key: "",
    defaultLayer: "bg",
    color: "#44403c",
    accentColor: "#fb923c",
    category: "decor",
    description: "Glowing sconce adding warm depth to scenes.",
  },
  {
    id: "empty",
    code: TileCode.EMPTY,
    label: "Erase",
    shortLabel: "Erase",
    key: "E",
    defaultLayer: "play",
    color: "#ef4444",
    accentColor: "#fca5a5",
    category: "utility",
    description: "Clears blocks on the active layer and overlapping actors.",
  },
];

export const ENTITY_CATALOG: EntityCatalogItem[] = [
  {
    archetype: "slime",
    label: "Slime",
    color: "#34D399",
    speed: 2.3,
    hp: 2,
    size: 0.72,
    floater: false,
    description: "Bouncing ground patroller.",
    behaviors: [
      { trigger: "always", action: "patrol", param: 1, enabled: true },
      { trigger: "every_2s", action: "jump", param: 1, enabled: true },
      { trigger: "on_touch_player", action: "damage_player", param: 1, enabled: true },
    ],
  },
  {
    archetype: "drone",
    label: "Drone",
    color: "#F59E0B",
    speed: 1.9,
    hp: 3,
    size: 0.72,
    floater: true,
    description: "Hovering sentinel that fires aimed pulses.",
    behaviors: [
      { trigger: "always", action: "orbit", param: 1, enabled: true },
      { trigger: "player_near", action: "shoot", param: 1.15, enabled: true },
    ],
  },
  {
    archetype: "bat",
    label: "Bat",
    color: "#38BDF8",
    speed: 3.1,
    hp: 2,
    size: 0.66,
    floater: true,
    description: "Swift swooper that chases nearby heroes.",
    behaviors: [
      { trigger: "player_near", action: "chase", param: 1.15, enabled: true },
      { trigger: "on_touch_player", action: "damage_player", param: 1, enabled: true },
    ],
  },
  {
    archetype: "golem",
    label: "Golem",
    color: "#EF4444",
    speed: 1.5,
    hp: 6,
    size: 0.96,
    floater: false,
    description: "Heavy bruiser with periodic ranged blasts.",
    behaviors: [
      { trigger: "always", action: "patrol", param: 0.85, enabled: true },
      { trigger: "every_2s", action: "shoot", param: 1.1, enabled: true },
      { trigger: "on_touch_player", action: "damage_player", param: 2, enabled: true },
    ],
  },
  {
    archetype: "companion",
    label: "Medic",
    color: "#2DD4BF",
    speed: 2.8,
    hp: 4,
    size: 0.62,
    floater: false,
    description: "Friendly helper that heals on touch.",
    behaviors: [
      { trigger: "player_near", action: "chase", param: 0.9, enabled: true },
      { trigger: "on_touch_player", action: "heal_player", param: 1, enabled: true },
    ],
  },
  {
    archetype: "crystal",
    label: "Orb",
    color: "#FBBF24",
    speed: 1.1,
    hp: 3,
    size: 0.66,
    floater: true,
    description: "Ambient hovering chime orb.",
    behaviors: [
      { trigger: "always", action: "orbit", param: 1, enabled: true },
      { trigger: "every_2s", action: "burst_fx", param: 1, enabled: true },
      { trigger: "on_touch_player", action: "play_chime", param: 1, enabled: true },
    ],
  },
];

export function cloneBehaviors(list: BehaviorRule[]): BehaviorRule[] {
  return list.map((b) => ({ ...b }));
}

export function getEntitySpec(archetype: string): EntityCatalogItem {
  return (
    ENTITY_CATALOG.find((e) => e.archetype === archetype) ?? ENTITY_CATALOG[0]
  );
}

export function isHostileBehaviors(behaviors: BehaviorRule[]): boolean {
  return behaviors.some(
    (b) => b.enabled && (b.action === "damage_player" || b.action === "shoot")
  );
}

let entityCounter = 1;

/**
 * Factory creating a valid EntityPlacement in tile units.
 * Always matches `spec.archetype` (fixing the legacy prototype's `e.id` bug).
 */
export function createEntity(
  archetype: EntityArchetype,
  tileX: number,
  tileY: number,
  overrides?: Partial<Omit<EntityPlacement, "archetype">>
): EntityPlacement {
  const spec = getEntitySpec(archetype);
  const id =
    overrides?.id ?? `ent_${archetype}_${entityCounter++}_${Math.round(tileX * 10)}_${Math.round(tileY * 10)}`;
  const size = overrides?.size ?? spec.size;
  return {
    id,
    archetype: spec.archetype,
    x: overrides?.x ?? tileX,
    y: overrides?.y ?? tileY,
    color: overrides?.color ?? spec.color,
    speed: overrides?.speed ?? spec.speed,
    hp: overrides?.hp ?? spec.hp,
    size,
    behaviors: overrides?.behaviors
      ? cloneBehaviors(overrides.behaviors)
      : cloneBehaviors(spec.behaviors),
  };
}

export function createEmptyLayer(
  cols = DEFAULT_COLS,
  rows = DEFAULT_ROWS
): number[] {
  return new Array<number>(cols * rows).fill(TileCode.EMPTY);
}

function fillRect(
  layer: number[],
  cols: number,
  rows: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  code: TileCodeValue
): void {
  const minX = Math.max(0, Math.min(x0, x1));
  const maxX = Math.min(cols - 1, Math.max(x0, x1));
  const minY = Math.max(0, Math.min(y0, y1));
  const maxY = Math.min(rows - 1, Math.max(y0, y1));
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      layer[y * cols + x] = code;
    }
  }
}

function put(
  layer: number[],
  cols: number,
  rows: number,
  x: number,
  y: number,
  code: TileCodeValue
): void {
  if (x < 0 || x >= cols || y < 0 || y >= rows) return;
  layer[y * cols + x] = code;
}

function buildStarterCitadel(): LevelDocV1 {
  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  // Background architectural arches & sconces
  for (const px of [2, 9, 16, 23, 29]) {
    fillRect(bg, cols, rows, px, 7, px, 16, TileCode.PILLAR);
    put(bg, cols, rows, px, 9, TileCode.TORCH);
  }
  fillRect(bg, cols, rows, 2, 7, 9, 7, TileCode.STONE);
  fillRect(bg, cols, rows, 16, 7, 23, 7, TileCode.STONE);
  fillRect(bg, cols, rows, 23, 9, 29, 9, TileCode.STONE);

  // Ground floor with two lava channels
  fillRect(play, cols, rows, 0, 17, 11, 17, TileCode.STONE);
  fillRect(play, cols, rows, 12, 17, 13, 17, TileCode.LAVA);
  fillRect(play, cols, rows, 14, 17, 20, 17, TileCode.STONE);
  fillRect(play, cols, rows, 21, 17, 22, 17, TileCode.LAVA);
  fillRect(play, cols, rows, 23, 17, 31, 17, TileCode.STONE);

  // Opening terraced ledge + spawn
  fillRect(play, cols, rows, 0, 16, 3, 16, TileCode.GRASS);
  put(play, cols, rows, 2, 15, TileCode.SPAWN);

  // First climb & gem arc
  fillRect(play, cols, rows, 6, 14, 8, 14, TileCode.GRASS);
  put(play, cols, rows, 7, 13, TileCode.COIN);
  put(play, cols, rows, 10, 16, TileCode.BOUNCE);

  // Mid crumble bridge & one-way shortcut
  fillRect(play, cols, rows, 11, 11, 12, 11, TileCode.GRASS);
  put(play, cols, rows, 13, 11, TileCode.CRUMBLE);
  put(play, cols, rows, 14, 11, TileCode.CRUMBLE);
  fillRect(play, cols, rows, 15, 11, 16, 11, TileCode.GRASS);
  put(play, cols, rows, 12, 10, TileCode.COIN);
  put(play, cols, rows, 13, 10, TileCode.COIN);

  // Crate stack + one-way upper ledge
  put(play, cols, rows, 17, 16, TileCode.CRATE);
  put(play, cols, rows, 17, 15, TileCode.CRATE);
  put(play, cols, rows, 18, 16, TileCode.CRATE);
  put(play, cols, rows, 19, 16, TileCode.BOUNCE);
  fillRect(play, cols, rows, 19, 12, 22, 12, TileCode.ONEWAY);
  put(play, cols, rows, 20, 11, TileCode.COIN);
  fillRect(play, cols, rows, 20, 9, 23, 9, TileCode.STONE);

  // Final citadel landing & portal
  fillRect(play, cols, rows, 25, 11, 29, 11, TileCode.GRASS);
  put(play, cols, rows, 26, 10, TileCode.COIN);
  put(play, cols, rows, 28, 10, TileCode.PORTAL);

  // Subtle foreground framing pillars at edges
  fillRect(fg, cols, rows, 0, 13, 0, 17, TileCode.PILLAR);
  fillRect(fg, cols, rows, 31, 12, 31, 17, TileCode.PILLAR);

  return {
    v: 1,
    id: "starter_citadel_ascent",
    title: "Citadel Ascent",
    biome: "citadel",
    cols,
    rows,
    winCondition: "portal",
    seed: 104729,
    player: { ...DEFAULT_PLAYER_CONFIG },
    layers: { bg, play, fg },
    entities: [
      createEntity("slime", 14.5, 16.28, { id: "cit_slime_1" }),
      createEntity("drone", 21.5, 6.2, { id: "cit_drone_1" }),
      createEntity("companion", 5.2, 16.38, { id: "cit_medic_1" }),
    ],
    updatedAt: 0,
  };
}

function buildStarterMagma(): LevelDocV1 {
  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  for (const px of [4, 12, 20, 27]) {
    fillRect(bg, cols, rows, px, 5, px, 16, TileCode.PILLAR);
    put(bg, cols, rows, px, 11, TileCode.TORCH);
  }
  fillRect(bg, cols, rows, 12, 6, 20, 6, TileCode.STONE);

  fillRect(play, cols, rows, 0, 17, 7, 17, TileCode.STONE);
  fillRect(play, cols, rows, 8, 17, 9, 17, TileCode.LAVA);
  fillRect(play, cols, rows, 10, 17, 21, 17, TileCode.STONE);
  fillRect(play, cols, rows, 22, 17, 23, 17, TileCode.LAVA);
  fillRect(play, cols, rows, 24, 17, 31, 17, TileCode.STONE);

  put(play, cols, rows, 2, 15, TileCode.SPAWN);
  put(play, cols, rows, 5, 16, TileCode.BOUNCE);
  put(play, cols, rows, 26, 16, TileCode.BOUNCE);

  fillRect(play, cols, rows, 10, 13, 13, 13, TileCode.STONE);
  fillRect(play, cols, rows, 18, 13, 21, 13, TileCode.STONE);
  fillRect(play, cols, rows, 14, 10, 17, 10, TileCode.ONEWAY);
  put(play, cols, rows, 15, 9, TileCode.COIN);
  put(play, cols, rows, 16, 9, TileCode.COIN);

  put(play, cols, rows, 11, 12, TileCode.CRATE);
  put(play, cols, rows, 20, 12, TileCode.CRATE);
  fillRect(play, cols, rows, 6, 9, 8, 9, TileCode.CRUMBLE);
  fillRect(play, cols, rows, 23, 9, 25, 9, TileCode.CRUMBLE);

  fillRect(fg, cols, rows, 0, 11, 0, 17, TileCode.PILLAR);
  fillRect(fg, cols, rows, 31, 11, 31, 17, TileCode.PILLAR);

  return {
    v: 1,
    id: "starter_magma_gauntlet",
    title: "Magma Gauntlet",
    biome: "magma",
    cols,
    rows,
    winCondition: "defeat_all",
    seed: 229937,
    player: {
      ...DEFAULT_PLAYER_CONFIG,
      color: "#38BDF8",
      maxHp: 6,
      speed: 7.8,
      jumpHeight: 3.6,
    },
    layers: { bg, play, fg },
    entities: [
      createEntity("golem", 15.5, 16.04, { id: "mag_golem_1" }),
      createEntity("bat", 19.0, 6.4, { id: "mag_bat_1" }),
      createEntity("slime", 11.2, 12.28, { id: "mag_slime_1", color: "#fb923c" }),
    ],
    updatedAt: 0,
  };
}

function buildStarterGlacier(): LevelDocV1 {
  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  for (const px of [5, 15, 25]) {
    fillRect(bg, cols, rows, px, 6, px, 16, TileCode.PILLAR);
    put(bg, cols, rows, px, 8, TileCode.TORCH);
  }

  // Long slippery ice runway!
  fillRect(play, cols, rows, 0, 17, 31, 17, TileCode.ICE);
  put(play, cols, rows, 2, 15, TileCode.SPAWN);
  put(play, cols, rows, 6, 16, TileCode.COIN);

  // Spring into high ice shelf
  put(play, cols, rows, 9, 16, TileCode.BOUNCE);
  fillRect(play, cols, rows, 11, 12, 15, 12, TileCode.ICE);
  put(play, cols, rows, 13, 11, TileCode.COIN);

  // Crumble expressway
  put(play, cols, rows, 16, 11, TileCode.CRUMBLE);
  put(play, cols, rows, 17, 11, TileCode.CRUMBLE);
  fillRect(play, cols, rows, 18, 10, 22, 10, TileCode.ICE);
  put(play, cols, rows, 20, 9, TileCode.COIN);

  // Lower return lane + crates
  put(play, cols, rows, 24, 16, TileCode.CRATE);
  put(play, cols, rows, 24, 15, TileCode.CRATE);
  put(play, cols, rows, 26, 16, TileCode.COIN);
  fillRect(play, cols, rows, 26, 12, 29, 12, TileCode.ONEWAY);
  put(play, cols, rows, 28, 11, TileCode.COIN);
  put(play, cols, rows, 17, 16, TileCode.COIN);

  fillRect(fg, cols, rows, 0, 14, 0, 17, TileCode.ICE);
  fillRect(fg, cols, rows, 31, 14, 31, 17, TileCode.ICE);

  return {
    v: 1,
    id: "starter_glacier_vault",
    title: "Glacier Gem Run",
    biome: "glacier",
    cols,
    rows,
    winCondition: "collect_all",
    seed: 334455,
    player: {
      ...DEFAULT_PLAYER_CONFIG,
      speed: 7.5,
      jumpHeight: 3.55,
    },
    layers: { bg, play, fg },
    entities: [
      createEntity("crystal", 15.5, 7.2, { id: "gla_orb_1" }),
      createEntity("slime", 21.0, 16.28, {
        id: "gla_slime_1",
        color: "#67E8F9",
        speed: 2.6,
      }),
    ],
    updatedAt: 0,
  };
}

function buildStarterRuins(): LevelDocV1 {
  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  for (const px of [3, 11, 19, 27]) {
    fillRect(bg, cols, rows, px, 6, px, 16, TileCode.PILLAR);
    put(bg, cols, rows, px, 10, TileCode.TORCH);
  }
  fillRect(bg, cols, rows, 3, 6, 11, 6, TileCode.STONE);
  fillRect(bg, cols, rows, 19, 7, 27, 7, TileCode.STONE);

  fillRect(play, cols, rows, 0, 17, 13, 17, TileCode.GRASS);
  fillRect(play, cols, rows, 14, 17, 16, 17, TileCode.LAVA);
  fillRect(play, cols, rows, 17, 17, 31, 17, TileCode.GRASS);

  put(play, cols, rows, 3, 15, TileCode.SPAWN);
  fillRect(play, cols, rows, 8, 14, 9, 14, TileCode.STONE);
  put(play, cols, rows, 10, 14, TileCode.BOUNCE);

  // Wall-jump chimney framing the ruins center
  fillRect(play, cols, rows, 13, 7, 13, 12, TileCode.STONE);
  fillRect(play, cols, rows, 17, 6, 17, 11, TileCode.STONE);
  fillRect(play, cols, rows, 14, 10, 16, 10, TileCode.ONEWAY);
  put(play, cols, rows, 15, 9, TileCode.COIN);
  put(play, cols, rows, 15, 6, TileCode.COIN);

  fillRect(play, cols, rows, 20, 12, 23, 12, TileCode.GRASS);
  put(play, cols, rows, 22, 11, TileCode.COIN);
  fillRect(play, cols, rows, 25, 14, 29, 14, TileCode.ONEWAY);
  put(play, cols, rows, 28, 13, TileCode.PORTAL);

  fillRect(fg, cols, rows, 0, 12, 0, 17, TileCode.PILLAR);
  fillRect(fg, cols, rows, 31, 13, 31, 17, TileCode.PILLAR);

  return {
    v: 1,
    id: "starter_ruins_temple",
    title: "Emerald Ruins",
    biome: "ruins",
    cols,
    rows,
    winCondition: "portal",
    seed: 518821,
    player: {
      ...DEFAULT_PLAYER_CONFIG,
      color: "#10B981",
      maxHp: 6,
    },
    layers: { bg, play, fg },
    entities: [
      createEntity("drone", 15.0, 5.2, { id: "rui_drone_1", color: "#FBBF24" }),
      createEntity("golem", 22.0, 16.04, { id: "rui_golem_1", color: "#34D399" }),
    ],
    updatedAt: 0,
  };
}

export interface StarterWorldEntry {
  id: string;
  name: string;
  subtitle: string;
  biome: BiomeId;
  build: () => LevelDocV1;
}

export const STARTER_WORLDS: StarterWorldEntry[] = [
  {
    id: "starter_citadel_ascent",
    name: "Citadel Ascent",
    subtitle: "Portal · Springs & Crumbles",
    biome: "citadel",
    build: buildStarterCitadel,
  },
  {
    id: "starter_magma_gauntlet",
    name: "Magma Gauntlet",
    subtitle: "Defeat All · Arena",
    biome: "magma",
    build: buildStarterMagma,
  },
  {
    id: "starter_glacier_vault",
    name: "Glacier Gem Run",
    subtitle: "All Gems · Ice Physics",
    biome: "glacier",
    build: buildStarterGlacier,
  },
  {
    id: "starter_ruins_temple",
    name: "Emerald Ruins",
    subtitle: "Portal · Wall-Jump Chimney",
    biome: "ruins",
    build: buildStarterRuins,
  },
];

export function cloneLevelDoc(doc: LevelDocV1): LevelDocV1 {
  return {
    ...doc,
    player: { ...doc.player },
    layers: {
      bg: doc.layers.bg.slice(),
      play: doc.layers.play.slice(),
      fg: doc.layers.fg.slice(),
    },
    entities: doc.entities.map((e) => ({
      ...e,
      behaviors: cloneBehaviors(e.behaviors),
    })),
  };
}

export function createFlatFloorLevel(
  biome: BiomeId = "citadel",
  id = `world_${Date.now()}`
): LevelDocV1 {
  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  const floorCode =
    biome === "glacier"
      ? TileCode.ICE
      : biome === "ruins"
      ? TileCode.GRASS
      : TileCode.STONE;
  fillRect(play, cols, rows, 0, rows - 1, cols - 1, rows - 1, floorCode);
  put(play, cols, rows, 2, rows - 3, TileCode.SPAWN);
  put(play, cols, rows, cols - 4, rows - 3, TileCode.PORTAL);

  return {
    v: 1,
    id,
    title: "Untitled Stage",
    biome,
    cols,
    rows,
    winCondition: "portal",
    seed: Math.floor(Math.random() * 999999) + 1,
    player: { ...DEFAULT_PLAYER_CONFIG },
    layers: { bg, play, fg },
    entities: [],
    updatedAt: Date.now(),
  };
}
