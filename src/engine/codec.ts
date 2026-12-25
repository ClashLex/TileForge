import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import {
  DEFAULT_PLAYER_CONFIG,
  createEmptyLayer,
  createEntity,
  getEntitySpec,
} from "@/engine/catalog";
import { parseAndMigrateLevel } from "@/engine/schema";
import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  TileCode,
  type BehaviorAction,
  type BehaviorRule,
  type BehaviorTrigger,
  type BiomeId,
  type CustomVoxelSprite,
  type EntityArchetype,
  type EntityDrop,
  type EntityPlacement,
  type LevelDocV1,
  type PlayerConfig,
  type VoxelSpriteTarget,
  type WinCondition,
  type WireColor,
  type WireLink,
} from "@/engine/types";

const HASH_PREFIX = "v1=";
const MAX_COMPRESSED_BYTES = 256 * 1024;
const MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024;
const MAX_GRID_CELLS = 256 * 256;
const CUSTOM_SPRITE_VOXELS = 512;

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const BASE64URL_LOOKUP = new Int16Array(128).fill(-1);
for (let i = 0; i < BASE64URL_ALPHABET.length; i++) {
  BASE64URL_LOOKUP[BASE64URL_ALPHABET.charCodeAt(i)] = i;
}

const BIOMES_ORDER: readonly BiomeId[] = ["citadel", "magma", "glacier", "ruins"];
const WINS_ORDER: readonly WinCondition[] = ["portal", "collect_all", "defeat_all"];
const ARCHETYPES_ORDER: readonly EntityArchetype[] = [
  "slime",
  "drone",
  "bat",
  "golem",
  "companion",
  "crystal",
];
const SPRITE_TARGETS_ORDER: readonly VoxelSpriteTarget[] = [
  "player",
  "slime",
  "drone",
  "bat",
  "golem",
  "companion",
  "crystal",
];
const WIRE_COLORS_ORDER: readonly WireColor[] = [
  "amber",
  "teal",
  "crimson",
  "sky",
];
const DROPS_ORDER: readonly EntityDrop[] = ["none", "coin", "key", "heart"];
const TRIGGERS_ORDER: readonly BehaviorTrigger[] = [
  "always",
  "player_near",
  "every_2s",
  "on_touch_player",
];
const ACTIONS_ORDER: readonly BehaviorAction[] = [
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
];

type PackedBehavior = [number, number, number, 0 | 1];

interface PackedEntityExtras {
  c?: string;
  s?: number;
  h?: number;
  z?: number;
  b?: PackedBehavior[];
  bs?: 0 | 1;
  dr?: number;
}

type PackedEntity =
  | [number, string, number, number]
  | [number, string, number, number, PackedEntityExtras];

type PackedWire =
  | [number, number, number, number, number]
  | [number, number, number, number, number, string];

interface PackedCustomSprite {
  p: string[];
  v: number[];
}

interface PackedPlayer {
  s?: number;
  j?: number;
  a?: number;
  c?: string;
  h?: number;
  sh?: 0 | 1;
  wj?: 0 | 1;
  d?: 0 | 1;
}

interface CompactPayloadV1 {
  i: string;
  t: string;
  b?: number;
  c?: number;
  r?: number;
  w?: number;
  sd: number;
  u?: number;
  p?: PackedPlayer;
  bg?: number[];
  pl: number[];
  fg?: number[];
  e?: PackedEntity[];
  wr?: PackedWire[];
  cs?: Record<string, PackedCustomSprite>;
}

/**
 * Pure Uint8Array -> RFC 4648 base64url encoder (no padding, works in Node & Browser).
 */
function bytesToBase64Url(bytes: Uint8Array): string {
  let out = "";
  const len = bytes.length;
  let i = 0;

  while (i + 2 < len) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63] +
      BASE64URL_ALPHABET[n & 63];
    i += 3;
  }

  const rem = len - i;
  if (rem === 1) {
    const n = bytes[i] << 16;
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63];
  } else if (rem === 2) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8);
    out +=
      BASE64URL_ALPHABET[(n >>> 18) & 63] +
      BASE64URL_ALPHABET[(n >>> 12) & 63] +
      BASE64URL_ALPHABET[(n >>> 6) & 63];
  }

  return out;
}

/**
 * Pure RFC 4648 base64url -> Uint8Array decoder. Returns null on invalid characters.
 */
function base64UrlToBytes(input: string): Uint8Array | null {
  const clean = input.replace(/=+$/, "");
  const len = clean.length;
  if (len === 0 || len % 4 === 1) return null;

  const byteLen = Math.floor((len * 3) / 4);
  const out = new Uint8Array(byteLen);

  let src = 0;
  let dst = 0;
  while (src + 3 < len) {
    const c0 = clean.charCodeAt(src);
    const c1 = clean.charCodeAt(src + 1);
    const c2 = clean.charCodeAt(src + 2);
    const c3 = clean.charCodeAt(src + 3);
    if (c0 >= 128 || c1 >= 128 || c2 >= 128 || c3 >= 128) return null;
    const v0 = BASE64URL_LOOKUP[c0];
    const v1 = BASE64URL_LOOKUP[c1];
    const v2 = BASE64URL_LOOKUP[c2];
    const v3 = BASE64URL_LOOKUP[c3];
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return null;
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6) | v3;
    out[dst++] = (n >>> 16) & 0xff;
    out[dst++] = (n >>> 8) & 0xff;
    out[dst++] = n & 0xff;
    src += 4;
  }

  const rem = len - src;
  if (rem === 2) {
    const c0 = clean.charCodeAt(src);
    const c1 = clean.charCodeAt(src + 1);
    if (c0 >= 128 || c1 >= 128) return null;
    const v0 = BASE64URL_LOOKUP[c0];
    const v1 = BASE64URL_LOOKUP[c1];
    if (v0 < 0 || v1 < 0) return null;
    const n = (v0 << 18) | (v1 << 12);
    out[dst++] = (n >>> 16) & 0xff;
  } else if (rem === 3) {
    const c0 = clean.charCodeAt(src);
    const c1 = clean.charCodeAt(src + 1);
    const c2 = clean.charCodeAt(src + 2);
    if (c0 >= 128 || c1 >= 128 || c2 >= 128) return null;
    const v0 = BASE64URL_LOOKUP[c0];
    const v1 = BASE64URL_LOOKUP[c1];
    const v2 = BASE64URL_LOOKUP[c2];
    if (v0 < 0 || v1 < 0 || v2 < 0) return null;
    const n = (v0 << 18) | (v1 << 12) | (v2 << 6);
    out[dst++] = (n >>> 16) & 0xff;
    out[dst++] = (n >>> 8) & 0xff;
  }

  return out;
}

/**
 * Run-length encodes a flat tile code array as `[code, runLen, code, runLen, ...]`.
 */
export function encodeRleLayer(cells: number[]): number[] {
  const len = cells.length;
  if (len === 0) return [];

  const out: number[] = [];
  let current = cells[0];
  let run = 1;

  for (let i = 1; i < len; i++) {
    const code = cells[i];
    if (code === current) {
      run++;
    } else {
      out.push(current, run);
      current = code;
      run = 1;
    }
  }
  out.push(current, run);
  return out;
}

/**
 * Decodes a compact RLE array `[code, runLen, ...]` into a flat array of length `expectedLen`.
 * Bounded strictly to `expectedLen` so malformed inputs cannot cause excessive allocations.
 */
export function decodeRleLayer(rle: number[], expectedLen: number): number[] {
  const targetLen = Math.max(0, Math.min(Math.trunc(expectedLen), MAX_GRID_CELLS));
  const out = new Array<number>(targetLen).fill(TileCode.EMPTY);
  if (!Array.isArray(rle) || targetLen === 0) return out;

  let writeIdx = 0;
  for (let i = 0; i + 1 < rle.length && writeIdx < targetLen; i += 2) {
    const code = rle[i];
    const run = rle[i + 1];
    if (
      typeof code !== "number" ||
      typeof run !== "number" ||
      !Number.isInteger(code) ||
      !Number.isInteger(run) ||
      run <= 0
    ) {
      break;
    }
    const end = Math.min(targetLen, writeIdx + run);
    for (; writeIdx < end; writeIdx++) {
      out[writeIdx] = code;
    }
  }
  return out;
}

function isStrictValidRle(
  rle: unknown,
  expectedLen: number,
  maxCode: number = TileCode.PLATE
): rle is number[] {
  if (!Array.isArray(rle) || rle.length % 2 !== 0) return false;
  let total = 0;
  for (let i = 0; i < rle.length; i += 2) {
    const code = rle[i];
    const run = rle[i + 1];
    if (
      typeof code !== "number" ||
      typeof run !== "number" ||
      !Number.isInteger(code) ||
      !Number.isInteger(run) ||
      code < 0 ||
      code > maxCode ||
      run <= 0
    ) {
      return false;
    }
    total += run;
    if (total > expectedLen) return false;
  }
  return total === expectedLen;
}

function isAllEmpty(cells: number[]): boolean {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] !== TileCode.EMPTY) return false;
  }
  return true;
}

function packPlayer(player: PlayerConfig): PackedPlayer | undefined {
  const packed: PackedPlayer = {};
  if (player.speed !== DEFAULT_PLAYER_CONFIG.speed) packed.s = player.speed;
  if (player.jumpHeight !== DEFAULT_PLAYER_CONFIG.jumpHeight)
    packed.j = player.jumpHeight;
  if (player.timeToApex !== DEFAULT_PLAYER_CONFIG.timeToApex)
    packed.a = player.timeToApex;
  if (player.color !== DEFAULT_PLAYER_CONFIG.color) packed.c = player.color;
  if (player.maxHp !== DEFAULT_PLAYER_CONFIG.maxHp) packed.h = player.maxHp;
  if (player.canShoot !== DEFAULT_PLAYER_CONFIG.canShoot)
    packed.sh = player.canShoot ? 1 : 0;
  if (player.canWallJump !== DEFAULT_PLAYER_CONFIG.canWallJump)
    packed.wj = player.canWallJump ? 1 : 0;
  if (player.canDash !== DEFAULT_PLAYER_CONFIG.canDash)
    packed.d = player.canDash ? 1 : 0;

  return Object.keys(packed).length > 0 ? packed : undefined;
}

function unpackPlayer(packed: unknown): PlayerConfig {
  const p =
    typeof packed === "object" && packed !== null && !Array.isArray(packed)
      ? (packed as Record<string, unknown>)
      : {};
  return {
    speed: typeof p.s === "number" ? p.s : DEFAULT_PLAYER_CONFIG.speed,
    jumpHeight: typeof p.j === "number" ? p.j : DEFAULT_PLAYER_CONFIG.jumpHeight,
    timeToApex: typeof p.a === "number" ? p.a : DEFAULT_PLAYER_CONFIG.timeToApex,
    color: typeof p.c === "string" ? p.c : DEFAULT_PLAYER_CONFIG.color,
    maxHp: typeof p.h === "number" ? p.h : DEFAULT_PLAYER_CONFIG.maxHp,
    canShoot:
      p.sh === 0 || p.sh === 1 ? p.sh === 1 : DEFAULT_PLAYER_CONFIG.canShoot,
    canWallJump:
      p.wj === 0 || p.wj === 1 ? p.wj === 1 : DEFAULT_PLAYER_CONFIG.canWallJump,
    canDash: p.d === 0 || p.d === 1 ? p.d === 1 : DEFAULT_PLAYER_CONFIG.canDash,
  };
}

function behaviorsEqual(a: BehaviorRule[], b: BehaviorRule[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].trigger !== b[i].trigger ||
      a[i].action !== b[i].action ||
      a[i].param !== b[i].param ||
      a[i].enabled !== b[i].enabled
    ) {
      return false;
    }
  }
  return true;
}

function packEntity(entity: EntityPlacement): PackedEntity {
  const spec = getEntitySpec(entity.archetype);
  const archIdx = Math.max(0, ARCHETYPES_ORDER.indexOf(entity.archetype));
  const extras: PackedEntityExtras = {};

  if (entity.color !== spec.color) extras.c = entity.color;
  if (entity.speed !== spec.speed) extras.s = entity.speed;
  if (entity.hp !== spec.hp) extras.h = entity.hp;
  if (entity.size !== spec.size) extras.z = entity.size;
  if (!behaviorsEqual(entity.behaviors, spec.behaviors)) {
    extras.b = entity.behaviors.map((rule) => [
      Math.max(0, TRIGGERS_ORDER.indexOf(rule.trigger)),
      Math.max(0, ACTIONS_ORDER.indexOf(rule.action)),
      rule.param,
      rule.enabled ? 1 : 0,
    ]);
  }
  if (entity.isBoss !== undefined) {
    extras.bs = entity.isBoss ? 1 : 0;
  }
  if (entity.drop !== undefined) {
    const dropIdx = DROPS_ORDER.indexOf(entity.drop);
    if (dropIdx >= 0) extras.dr = dropIdx;
  }

  if (Object.keys(extras).length > 0) {
    return [archIdx, entity.id, entity.x, entity.y, extras];
  }
  return [archIdx, entity.id, entity.x, entity.y];
}

function unpackEntities(packed: unknown): EntityPlacement[] | null {
  if (packed === undefined) return [];
  if (!Array.isArray(packed)) return null;

  const out: EntityPlacement[] = [];
  for (const item of packed) {
    if (!Array.isArray(item) || item.length < 4 || item.length > 5) return null;
    const [archIdx, id, x, y, rawExtras] = item;
    if (
      typeof archIdx !== "number" ||
      !Number.isInteger(archIdx) ||
      archIdx < 0 ||
      archIdx >= ARCHETYPES_ORDER.length ||
      typeof id !== "string" ||
      typeof x !== "number" ||
      typeof y !== "number"
    ) {
      return null;
    }

    const archetype = ARCHETYPES_ORDER[archIdx];
    const overrides: Partial<Omit<EntityPlacement, "archetype">> = { id, x, y };

    if (rawExtras !== undefined) {
      if (
        typeof rawExtras !== "object" ||
        rawExtras === null ||
        Array.isArray(rawExtras)
      ) {
        return null;
      }
      const ex = rawExtras as Record<string, unknown>;
      if (ex.c !== undefined) {
        if (typeof ex.c !== "string") return null;
        overrides.color = ex.c;
      }
      if (ex.s !== undefined) {
        if (typeof ex.s !== "number") return null;
        overrides.speed = ex.s;
      }
      if (ex.h !== undefined) {
        if (typeof ex.h !== "number") return null;
        overrides.hp = ex.h;
      }
      if (ex.z !== undefined) {
        if (typeof ex.z !== "number") return null;
        overrides.size = ex.z;
      }
      if (ex.b !== undefined) {
        if (!Array.isArray(ex.b)) return null;
        const behaviors: BehaviorRule[] = [];
        for (const tuple of ex.b) {
          if (!Array.isArray(tuple) || tuple.length !== 4) return null;
          const [tIdx, aIdx, param, enabled] = tuple;
          if (
            typeof tIdx !== "number" ||
            !Number.isInteger(tIdx) ||
            tIdx < 0 ||
            tIdx >= TRIGGERS_ORDER.length ||
            typeof aIdx !== "number" ||
            !Number.isInteger(aIdx) ||
            aIdx < 0 ||
            aIdx >= ACTIONS_ORDER.length ||
            typeof param !== "number" ||
            (enabled !== 0 && enabled !== 1)
          ) {
            return null;
          }
          behaviors.push({
            trigger: TRIGGERS_ORDER[tIdx],
            action: ACTIONS_ORDER[aIdx],
            param,
            enabled: enabled === 1,
          });
        }
        overrides.behaviors = behaviors;
      }
      if (ex.bs !== undefined) {
        if (ex.bs !== 0 && ex.bs !== 1) return null;
        overrides.isBoss = ex.bs === 1;
      }
      if (ex.dr !== undefined) {
        if (
          typeof ex.dr !== "number" ||
          !Number.isInteger(ex.dr) ||
          ex.dr < 0 ||
          ex.dr >= DROPS_ORDER.length
        ) {
          return null;
        }
        overrides.drop = DROPS_ORDER[ex.dr];
      }
    }

    const entity = createEntity(archetype, x, y, overrides);
    if (overrides.isBoss !== undefined) entity.isBoss = overrides.isBoss;
    if (overrides.drop !== undefined) entity.drop = overrides.drop;
    out.push(entity);
  }
  return out;
}

function packWires(wires: WireLink[] | undefined): PackedWire[] | undefined {
  if (!wires || wires.length === 0) return undefined;
  return wires.map((w) => {
    const colorIdx = Math.max(0, WIRE_COLORS_ORDER.indexOf(w.color));
    const defaultId = `w_${w.from.x}_${w.from.y}_${w.to.x}_${w.to.y}`;
    if (w.id && w.id !== defaultId) {
      return [w.from.x, w.from.y, w.to.x, w.to.y, colorIdx, w.id];
    }
    return [w.from.x, w.from.y, w.to.x, w.to.y, colorIdx];
  });
}

function unpackWires(packed: unknown): WireLink[] | undefined | null {
  if (packed === undefined) return undefined;
  if (!Array.isArray(packed) || packed.length > 64) return null;

  const out: WireLink[] = [];
  for (const item of packed) {
    if (!Array.isArray(item) || (item.length !== 5 && item.length !== 6)) {
      return null;
    }
    const [fx, fy, tx, ty, colorIdx, customId] = item;
    if (
      typeof fx !== "number" ||
      typeof fy !== "number" ||
      typeof tx !== "number" ||
      typeof ty !== "number" ||
      typeof colorIdx !== "number" ||
      !Number.isInteger(fx) ||
      !Number.isInteger(fy) ||
      !Number.isInteger(tx) ||
      !Number.isInteger(ty) ||
      !Number.isInteger(colorIdx) ||
      colorIdx < 0 ||
      colorIdx >= WIRE_COLORS_ORDER.length
    ) {
      return null;
    }
    if (customId !== undefined && (typeof customId !== "string" || customId.length === 0)) {
      return null;
    }
    const id = customId ?? `w_${fx}_${fy}_${tx}_${ty}`;
    out.push({
      id,
      from: { x: fx, y: fy },
      to: { x: tx, y: ty },
      color: WIRE_COLORS_ORDER[colorIdx],
    });
  }
  return out;
}

function packCustomSprites(
  sprites: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>> | undefined
): Record<string, PackedCustomSprite> | undefined {
  if (!sprites) return undefined;
  const out: Record<string, PackedCustomSprite> = {};
  for (const target of SPRITE_TARGETS_ORDER) {
    const sp = sprites[target];
    if (!sp) continue;
    out[target] = {
      p: sp.palette.slice(),
      v: encodeRleLayer(sp.voxels),
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function unpackCustomSprites(
  packed: unknown
): Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>> | undefined | null {
  if (packed === undefined) return undefined;
  if (typeof packed !== "object" || packed === null || Array.isArray(packed)) {
    return null;
  }
  const raw = packed as Record<string, unknown>;
  const out: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>> = {};
  let count = 0;

  for (const [key, val] of Object.entries(raw)) {
    if (!SPRITE_TARGETS_ORDER.includes(key as VoxelSpriteTarget)) return null;
    if (typeof val !== "object" || val === null || Array.isArray(val)) return null;
    const sp = val as Record<string, unknown>;
    if (
      !Array.isArray(sp.p) ||
      sp.p.length > 16 ||
      !sp.p.every((c) => typeof c === "string" && c.length > 0 && c.length <= 32)
    ) {
      return null;
    }
    if (!isStrictValidRle(sp.v, CUSTOM_SPRITE_VOXELS, 16)) {
      return null;
    }
    out[key as VoxelSpriteTarget] = {
      size: 8,
      palette: sp.p as string[],
      voxels: decodeRleLayer(sp.v, CUSTOM_SPRITE_VOXELS),
    };
    count++;
  }

  return count > 0 ? out : undefined;
}

/**
 * Compresses a LevelDocV1 into a compact URL-safe hash fragment (`v1=...`)
 * using RLE layer packing, stripped defaults, tuple-packed entities, and deflate level 9.
 */
export function encodeLevelToHash(level: LevelDocV1): string {
  const payload: CompactPayloadV1 = {
    i: level.id,
    t: level.title,
    sd: level.seed,
    pl: encodeRleLayer(level.layers.play),
  };

  const biomeIdx = BIOMES_ORDER.indexOf(level.biome);
  if (biomeIdx > 0) payload.b = biomeIdx;
  if (level.cols !== DEFAULT_COLS) payload.c = level.cols;
  if (level.rows !== DEFAULT_ROWS) payload.r = level.rows;
  const winIdx = WINS_ORDER.indexOf(level.winCondition);
  if (winIdx > 0) payload.w = winIdx;
  if (level.updatedAt !== 0) payload.u = level.updatedAt;

  const packedPlayer = packPlayer(level.player);
  if (packedPlayer) payload.p = packedPlayer;

  if (!isAllEmpty(level.layers.bg)) {
    payload.bg = encodeRleLayer(level.layers.bg);
  }
  if (!isAllEmpty(level.layers.fg)) {
    payload.fg = encodeRleLayer(level.layers.fg);
  }
  if (level.entities.length > 0) {
    payload.e = level.entities.map(packEntity);
  }
  const packedWires = packWires(level.wires);
  if (packedWires) {
    payload.wr = packedWires;
  }
  const packedSprites = packCustomSprites(level.customSprites);
  if (packedSprites) {
    payload.cs = packedSprites;
  }

  const jsonBytes = strToU8(JSON.stringify(payload));
  const compressed = deflateSync(jsonBytes, { level: 9 });
  return `${HASH_PREFIX}${bytesToBase64Url(compressed)}`;
}

/**
 * Decodes and validates a `v1=...` hash string (with or without leading `#`).
 * Never throws on malformed or corrupted input; returns `null` instead.
 */
export function decodeLevelFromHash(hash: string): LevelDocV1 | null {
  try {
    if (typeof hash !== "string") return null;
    const stripped = hash.trim().replace(/^#/, "");
    if (!stripped.startsWith(HASH_PREFIX)) return null;

    const encoded = stripped.slice(HASH_PREFIX.length);
    if (encoded.length === 0) return null;

    const compressed = base64UrlToBytes(encoded);
    if (!compressed || compressed.byteLength === 0) return null;
    if (compressed.byteLength > MAX_COMPRESSED_BYTES) return null;

    const inflated = inflateSync(compressed);
    if (inflated.byteLength > MAX_DECOMPRESSED_BYTES) return null;

    const parsed: unknown = JSON.parse(strFromU8(inflated));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    const raw = parsed as Record<string, unknown>;

    const cols = raw.c === undefined ? DEFAULT_COLS : raw.c;
    const rows = raw.r === undefined ? DEFAULT_ROWS : raw.r;
    if (
      typeof cols !== "number" ||
      typeof rows !== "number" ||
      !Number.isInteger(cols) ||
      !Number.isInteger(rows) ||
      cols < 4 ||
      cols > 256 ||
      rows < 4 ||
      rows > 256
    ) {
      return null;
    }
    const expectedLen = cols * rows;

    const biomeIdx = raw.b === undefined ? 0 : raw.b;
    const winIdx = raw.w === undefined ? 0 : raw.w;
    if (
      typeof biomeIdx !== "number" ||
      !Number.isInteger(biomeIdx) ||
      biomeIdx < 0 ||
      biomeIdx >= BIOMES_ORDER.length ||
      typeof winIdx !== "number" ||
      !Number.isInteger(winIdx) ||
      winIdx < 0 ||
      winIdx >= WINS_ORDER.length
    ) {
      return null;
    }

    if (!isStrictValidRle(raw.pl, expectedLen)) return null;
    if (raw.bg !== undefined && !isStrictValidRle(raw.bg, expectedLen)) {
      return null;
    }
    if (raw.fg !== undefined && !isStrictValidRle(raw.fg, expectedLen)) {
      return null;
    }

    const entities = unpackEntities(raw.e);
    if (entities === null) return null;

    const wires = unpackWires(raw.wr);
    if (wires === null) return null;

    const customSprites = unpackCustomSprites(raw.cs);
    if (customSprites === null) return null;

    const reconstructed: LevelDocV1 = {
      v: 1,
      id: typeof raw.i === "string" ? raw.i : "",
      title: typeof raw.t === "string" ? raw.t : "",
      biome: BIOMES_ORDER[biomeIdx],
      cols,
      rows,
      winCondition: WINS_ORDER[winIdx],
      seed: typeof raw.sd === "number" ? raw.sd : 0,
      player: unpackPlayer(raw.p),
      layers: {
        bg:
          raw.bg !== undefined
            ? decodeRleLayer(raw.bg, expectedLen)
            : createEmptyLayer(cols, rows),
        play: decodeRleLayer(raw.pl, expectedLen),
        fg:
          raw.fg !== undefined
            ? decodeRleLayer(raw.fg, expectedLen)
            : createEmptyLayer(cols, rows),
      },
      entities,
      updatedAt: typeof raw.u === "number" ? raw.u : 0,
      ...(wires !== undefined ? { wires } : {}),
      ...(customSprites !== undefined ? { customSprites } : {}),
    };

    const validated = parseAndMigrateLevel(reconstructed);
    return validated.ok ? validated.level : null;
  } catch {
    return null;
  }
}

const FNV_PRIME = 0x01000193;

/**
 * Computes a fast deterministic 64-bit hex fingerprint (dual 32-bit FNV-1a)
 * over level content (excluding `updatedAt`) for dirty tracking & autosave deduplication.
 */
export function computeLevelFingerprint(level: LevelDocV1): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;

  const mixInt = (n: number) => {
    const v = n | 0;
    h1 = Math.imul(h1 ^ (v & 0xffff), FNV_PRIME);
    h1 = Math.imul(h1 ^ (v >>> 16), FNV_PRIME);
    h2 = Math.imul(h2 ^ (v + 0x51), FNV_PRIME);
    h2 = Math.imul(h2 ^ (v >>> 8), FNV_PRIME);
  };

  const mixStr = (s: string) => {
    mixInt(s.length);
    for (let i = 0; i < s.length; i++) {
      const ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, FNV_PRIME);
      h2 = Math.imul(h2 ^ (ch + i), FNV_PRIME);
    }
  };

  const mixFloat = (f: number) => {
    mixInt(Math.round(f * 10000));
  };

  mixInt(level.v);
  mixStr(level.id);
  mixStr(level.title);
  mixStr(level.biome);
  mixInt(level.cols);
  mixInt(level.rows);
  mixStr(level.winCondition);
  mixInt(level.seed);

  const p = level.player;
  mixFloat(p.speed);
  mixFloat(p.jumpHeight);
  mixFloat(p.timeToApex);
  mixStr(p.color);
  mixInt(p.maxHp);
  mixInt((p.canShoot ? 1 : 0) | (p.canWallJump ? 2 : 0) | (p.canDash ? 4 : 0));

  const layers = [level.layers.bg, level.layers.play, level.layers.fg];
  for (let l = 0; l < layers.length; l++) {
    const arr = layers[l];
    mixInt(l + 1);
    mixInt(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      h1 = Math.imul(h1 ^ v, FNV_PRIME);
      h2 = Math.imul(h2 ^ (v ^ (i & 0xff)), FNV_PRIME);
    }
  }

  mixInt(level.entities.length);
  for (let i = 0; i < level.entities.length; i++) {
    const e = level.entities[i];
    mixStr(e.id);
    mixStr(e.archetype);
    mixFloat(e.x);
    mixFloat(e.y);
    mixStr(e.color);
    mixFloat(e.speed);
    mixInt(e.hp);
    mixFloat(e.size);
    mixInt(e.behaviors.length);
    for (let j = 0; j < e.behaviors.length; j++) {
      const b = e.behaviors[j];
      mixStr(b.trigger);
      mixStr(b.action);
      mixFloat(b.param);
      mixInt(b.enabled ? 1 : 0);
    }
    mixInt(e.isBoss ? 1 : 0);
    mixStr(e.drop ?? "none");
  }

  const wires = level.wires ?? [];
  mixInt(wires.length);
  for (let i = 0; i < wires.length; i++) {
    const w = wires[i];
    mixStr(w.id);
    mixInt(w.from.x);
    mixInt(w.from.y);
    mixInt(w.to.x);
    mixInt(w.to.y);
    mixStr(w.color);
  }

  const sprites = level.customSprites;
  if (sprites) {
    let spriteCount = 0;
    for (const target of SPRITE_TARGETS_ORDER) {
      if (sprites[target]) spriteCount++;
    }
    mixInt(spriteCount);
    for (const target of SPRITE_TARGETS_ORDER) {
      const sp = sprites[target];
      if (!sp) continue;
      mixStr(target);
      mixInt(sp.size);
      mixInt(sp.palette.length);
      for (let i = 0; i < sp.palette.length; i++) {
        mixStr(sp.palette[i]);
      }
      mixInt(sp.voxels.length);
      for (let i = 0; i < sp.voxels.length; i++) {
        const v = sp.voxels[i];
        h1 = Math.imul(h1 ^ v, FNV_PRIME);
        h2 = Math.imul(h2 ^ (v ^ (i & 0xff)), FNV_PRIME);
      }
    }
  } else {
    mixInt(0);
  }

  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}
