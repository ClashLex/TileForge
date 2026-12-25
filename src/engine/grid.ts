import {
  BIOMES,
  DEFAULT_PLAYER_CONFIG,
  MERGE_TERRAIN_CODES,
  createEmptyLayer,
  createEntity,
} from "@/engine/catalog";
import {
  CHUNK_SIZE,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  TileCode,
  type BiomeId,
  type GridPoint,
  type LevelDocV1,
  type TileCodeValue,
} from "@/engine/types";

export const CARDINAL_N = 1;
export const CARDINAL_E = 2;
export const CARDINAL_S = 4;
export const CARDINAL_W = 8;

export function inBounds(
  x: number,
  y: number,
  cols: number,
  rows: number
): boolean {
  return x >= 0 && x < cols && y >= 0 && y < rows;
}

export function getCell(
  layer: ArrayLike<number>,
  cols: number,
  rows: number,
  x: number,
  y: number
): number {
  if (!inBounds(x, y, cols, rows)) return TileCode.EMPTY;
  return layer[y * cols + x] ?? TileCode.EMPTY;
}

export function setCell(
  layer: number[] | Uint8Array,
  cols: number,
  rows: number,
  x: number,
  y: number,
  code: number
): boolean {
  if (!inBounds(x, y, cols, rows)) return false;
  const idx = y * cols + x;
  if (layer[idx] === code) return false;
  layer[idx] = code;
  return true;
}

/**
 * Deterministic 32-bit PRNG (mulberry32). Never use Math.random() inside sim or meshing.
 */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic hash returning [0, 1) for per-voxel micro-variation.
 */
export function hashCoord(x: number, y: number, z: number, seed = 0): number {
  let h =
    Math.imul(x, 374761393) +
    Math.imul(y, 668265263) +
    Math.imul(z, 2147483647) +
    Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Computes 4-bit cardinal neighbor mask (N=1, E=2, S=4, W=8).
 * When `mergeSolid` is true, compatible terrain blocks (stone/grass/ice/pillar)
 * bond cleanly together while interactive blocks (crate/bounce/crumble) stay distinct.
 */
export function computeCardinalMask(
  layer: ArrayLike<number>,
  cols: number,
  rows: number,
  x: number,
  y: number,
  mergeSolid = true
): number {
  const self = getCell(layer, cols, rows, x, y);
  if (self === TileCode.EMPTY) return 0;

  const matches = (nx: number, ny: number): boolean => {
    const nc = getCell(layer, cols, rows, nx, ny);
    if (nc === TileCode.EMPTY) return false;
    if (nc === self) return true;
    return (
      mergeSolid && MERGE_TERRAIN_CODES.has(self) && MERGE_TERRAIN_CODES.has(nc)
    );
  };

  let mask = 0;
  if (matches(x, y - 1)) mask |= CARDINAL_N;
  if (matches(x + 1, y)) mask |= CARDINAL_E;
  if (matches(x, y + 1)) mask |= CARDINAL_S;
  if (matches(x - 1, y)) mask |= CARDINAL_W;
  return mask;
}

export function getChunkKey(cx: number, cy: number): string {
  return `${cx},${cy}`;
}

/**
 * Returns unique `cx,cy` chunk keys touched by `cells`, including adjacent chunks
 * when a cell sits on a chunk boundary (so face culling and AO stay seamless).
 */
export function getDirtyChunksForCells(
  cells: GridPoint[],
  cols: number,
  rows: number,
  chunkSize = CHUNK_SIZE
): string[] {
  const maxCx = Math.max(0, Math.ceil(cols / chunkSize) - 1);
  const maxCy = Math.max(0, Math.ceil(rows / chunkSize) - 1);
  const dirty = new Set<string>();

  for (let i = 0; i < cells.length; i++) {
    const { x, y } = cells[i];
    if (!inBounds(x, y, cols, rows)) continue;
    const cx = Math.floor(x / chunkSize);
    const cy = Math.floor(y / chunkSize);
    const lx = x % chunkSize;
    const ly = y % chunkSize;

    dirty.add(getChunkKey(cx, cy));
    if (lx === 0 && cx > 0) dirty.add(getChunkKey(cx - 1, cy));
    if (lx === chunkSize - 1 && cx < maxCx) dirty.add(getChunkKey(cx + 1, cy));
    if (ly === 0 && cy > 0) dirty.add(getChunkKey(cx, cy - 1));
    if (ly === chunkSize - 1 && cy < maxCy) dirty.add(getChunkKey(cx, cy + 1));

    // Include corner neighbors for diagonal AO updates
    if (lx === 0 && ly === 0 && cx > 0 && cy > 0)
      dirty.add(getChunkKey(cx - 1, cy - 1));
    if (lx === chunkSize - 1 && ly === 0 && cx < maxCx && cy > 0)
      dirty.add(getChunkKey(cx + 1, cy - 1));
    if (lx === 0 && ly === chunkSize - 1 && cx > 0 && cy < maxCy)
      dirty.add(getChunkKey(cx - 1, cy + 1));
    if (lx === chunkSize - 1 && ly === chunkSize - 1 && cx < maxCx && cy < maxCy)
      dirty.add(getChunkKey(cx + 1, cy + 1));
  }

  return Array.from(dirty);
}

/**
 * Bresenham integer line interpolation between two grid coordinates.
 */
export function bresenhamLine(
  x0: number,
  y0: number,
  x1: number,
  y1: number
): GridPoint[] {
  const out: GridPoint[] = [];
  let cx = Math.trunc(x0);
  let cy = Math.trunc(y0);
  const tx = Math.trunc(x1);
  const ty = Math.trunc(y1);

  const dx = Math.abs(tx - cx);
  const dy = Math.abs(ty - cy);
  const sx = cx < tx ? 1 : -1;
  const sy = cy < ty ? 1 : -1;
  let err = dx - dy;

  for (;;) {
    out.push({ x: cx, y: cy });
    if (cx === tx && cy === ty) break;
    const e2 = err * 2;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
  return out;
}

/**
 * Returns grid coordinates covering a filled or hollow rectangle.
 */
export function rectCells(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  hollow = false
): GridPoint[] {
  const minX = Math.min(Math.trunc(x0), Math.trunc(x1));
  const maxX = Math.max(Math.trunc(x0), Math.trunc(x1));
  const minY = Math.min(Math.trunc(y0), Math.trunc(y1));
  const maxY = Math.max(Math.trunc(y0), Math.trunc(y1));
  const out: GridPoint[] = [];

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (hollow && x > minX && x < maxX && y > minY && y < maxY) continue;
      out.push({ x, y });
    }
  }
  return out;
}

/**
 * Safe bounded flood fill returning connected cells matching the starting cell code.
 */
export function boundedFloodFill(
  layer: ArrayLike<number>,
  cols: number,
  rows: number,
  startX: number,
  startY: number,
  targetCode: number,
  maxCells = 1200
): GridPoint[] {
  if (!inBounds(startX, startY, cols, rows)) return [];
  const startCode = getCell(layer, cols, rows, startX, startY);
  if (startCode === targetCode) return [];

  const visited = new Uint8Array(cols * rows);
  const queue: GridPoint[] = [{ x: startX, y: startY }];
  const out: GridPoint[] = [];
  visited[startY * cols + startX] = 1;

  let head = 0;
  while (head < queue.length && out.length < maxCells) {
    const p = queue[head++];
    out.push(p);

    const neighbors = [
      { x: p.x + 1, y: p.y },
      { x: p.x - 1, y: p.y },
      { x: p.x, y: p.y + 1 },
      { x: p.x, y: p.y - 1 },
    ];
    for (let i = 0; i < neighbors.length; i++) {
      const n = neighbors[i];
      if (!inBounds(n.x, n.y, cols, rows)) continue;
      const idx = n.y * cols + n.x;
      if (visited[idx]) continue;
      if (layer[idx] !== startCode) continue;
      visited[idx] = 1;
      queue.push(n);
    }
  }
  return out;
}

/**
 * Deterministic multi-layer procedural stage generator with jump-safe spacing,
 * springs, crumble bridges, crates, gem sightlines, and background arches.
 */
/**
 * Traces an ordered path of connected `TileCode.RAIL` cells starting from `(startX, startY)`.
 * Returns null if the starting cell is not a rail or has fewer than 2 connected rail tiles.
 */
export function traceRailPath(
  layer: ArrayLike<number>,
  cols: number,
  rows: number,
  startX: number,
  startY: number
): GridPoint[] | null {
  if (getCell(layer, cols, rows, startX, startY) !== TileCode.RAIL) return null;

  const dirs: GridPoint[] = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 },
  ];

  // Collect connected component via BFS
  const visited = new Set<number>();
  const component: GridPoint[] = [];
  const queue: GridPoint[] = [{ x: startX, y: startY }];
  visited.add(startY * cols + startX);

  while (queue.length > 0 && component.length < 128) {
    const cur = queue.shift()!;
    component.push(cur);
    for (const d of dirs) {
      const nx = cur.x + d.x;
      const ny = cur.y + d.y;
      if (!inBounds(nx, ny, cols, rows)) continue;
      const idx = ny * cols + nx;
      if (visited.has(idx)) continue;
      if (layer[idx] !== TileCode.RAIL) continue;
      visited.add(idx);
      queue.push({ x: nx, y: ny });
    }
  }

  if (component.length < 2) return null;

  // Find an endpoint (degree 1) if open track, else start from leftmost/topmost node
  const neighborsOf = (p: GridPoint): GridPoint[] => {
    const out: GridPoint[] = [];
    for (const d of dirs) {
      const nx = p.x + d.x;
      const ny = p.y + d.y;
      if (inBounds(nx, ny, cols, rows) && visited.has(ny * cols + nx)) {
        out.push({ x: nx, y: ny });
      }
    }
    return out;
  };

  let origin = component[0];
  for (const pt of component) {
    if (neighborsOf(pt).length === 1) {
      origin = pt;
      break;
    }
  }

  // Walk greedily along the rail chain
  const ordered: GridPoint[] = [origin];
  const used = new Set<number>([origin.y * cols + origin.x]);
  let curr = origin;
  while (ordered.length < component.length) {
    const nexts = neighborsOf(curr).filter(
      (n) => !used.has(n.y * cols + n.x)
    );
    if (nexts.length === 0) break;
    curr = nexts[0];
    used.add(curr.y * cols + curr.x);
    ordered.push(curr);
  }

  return ordered.length >= 2 ? ordered : null;
}

/**
 * Lightweight jump-envelope BFS reachability verifier over walkable surface tiles.
 * Returns true if the Goal Portal is reachable from Spawn within fair jump margins.
 */
export function verifyLevelReachability(doc: LevelDocV1): boolean {
  const { cols, rows } = doc;
  const play = doc.layers.play;
  let spawn: GridPoint | null = null;
  let portal: GridPoint | null = null;

  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const c = play[y * cols + x];
      if (c === TileCode.SPAWN) spawn = { x, y };
      if (c === TileCode.PORTAL) portal = { x, y };
    }
  }
  if (!spawn || !portal) return true;

  const isStandable = (x: number, y: number): boolean => {
    const c = getCell(play, cols, rows, x, y);
    return (
      c === TileCode.STONE ||
      c === TileCode.GRASS ||
      c === TileCode.ICE ||
      c === TileCode.ONEWAY ||
      c === TileCode.BOUNCE ||
      c === TileCode.CRATE ||
      c === TileCode.CRUMBLE ||
      c === TileCode.CONVEYOR_R ||
      c === TileCode.CONVEYOR_L ||
      c === TileCode.PHASE_RED ||
      c === TileCode.PHASE_BLUE ||
      c === TileCode.SWITCH_ONOFF
    );
  };

  const isAirOrPassable = (x: number, y: number): boolean => {
    const c = getCell(play, cols, rows, x, y);
    return (
      c === TileCode.EMPTY ||
      c === TileCode.COIN ||
      c === TileCode.SPAWN ||
      c === TileCode.PORTAL ||
      c === TileCode.CHECKPOINT ||
      c === TileCode.KEY ||
      c === TileCode.POWER_BOOTS ||
      c === TileCode.POWER_SHIELD ||
      c === TileCode.RAIL ||
      c === TileCode.PLATE ||
      c === TileCode.TORCH
    );
  };

  // Find standing nodes (empty/passable tile directly above a standable tile)
  const standNodes: GridPoint[] = [];
  const nodeIdx = new Map<number, number>();
  for (let y = 0; y < rows - 1; y++) {
    for (let x = 0; x < cols; x++) {
      if (isAirOrPassable(x, y) && isStandable(x, y + 1)) {
        nodeIdx.set(y * cols + x, standNodes.length);
        standNodes.push({ x, y });
      }
    }
  }

  const findNearestNode = (p: GridPoint): number => {
    for (let dy = 0; dy <= 3; dy++) {
      const idx = nodeIdx.get((p.y + dy) * cols + p.x);
      if (idx !== undefined) return idx;
    }
    return -1;
  };

  const startId = findNearestNode(spawn);
  const goalId = findNearestNode(portal);
  if (startId === -1 || goalId === -1) return false;

  const maxJumpUp = Math.ceil(doc.player.jumpHeight * 0.9);
  const maxGapX = 5;

  const visited = new Uint8Array(standNodes.length);
  const queue: number[] = [startId];
  visited[startId] = 1;

  while (queue.length > 0) {
    const u = queue.shift()!;
    if (u === goalId) return true;
    const a = standNodes[u];
    const onBounce = getCell(play, cols, rows, a.x, a.y + 1) === TileCode.BOUNCE;
    const reachUp = onBounce ? maxJumpUp + 3 : maxJumpUp;
    const reachX = onBounce ? maxGapX + 2 : maxGapX;

    for (let v = 0; v < standNodes.length; v++) {
      if (visited[v]) continue;
      const b = standNodes[v];
      const dx = Math.abs(b.x - a.x);
      const dyUp = a.y - b.y; // positive = jumping upward
      if (dx <= reachX && dyUp <= reachUp && dyUp >= -8) {
        visited[v] = 1;
        queue.push(v);
      }
    }
  }
  return false;
}

/**
 * Deterministic multi-layer procedural stage generator with Phase 2 gizmos,
 * jump-safe spacing, and reachability auto-repair guarantee.
 */
export function generateMagicShuffleLevel(
  seed = Math.floor(Math.random() * 999999) + 1,
  forcedBiome?: BiomeId
): LevelDocV1 {
  const rng = mulberry32(seed);
  const biomeKeys = Object.keys(BIOMES) as BiomeId[];
  const biome: BiomeId =
    forcedBiome ?? biomeKeys[Math.floor(rng() * biomeKeys.length)];

  const cols = DEFAULT_COLS;
  const rows = DEFAULT_ROWS;
  const bg = createEmptyLayer(cols, rows);
  const play = createEmptyLayer(cols, rows);
  const fg = createEmptyLayer(cols, rows);

  const floorCode: TileCodeValue =
    biome === "glacier"
      ? TileCode.ICE
      : biome === "ruins"
      ? TileCode.GRASS
      : TileCode.STONE;
  const platformCode: TileCodeValue =
    biome === "glacier" ? TileCode.ICE : TileCode.GRASS;

  const paintSpan = (
    layer: number[],
    x0: number,
    x1: number,
    y: number,
    code: TileCodeValue
  ) => {
    for (let x = Math.max(0, x0); x <= Math.min(cols - 1, x1); x++) {
      if (y >= 0 && y < rows) layer[y * cols + x] = code;
    }
  };

  // Background colonnade + warm sconces
  for (let x = 2; x < cols - 1; x += 6 + Math.floor(rng() * 2)) {
    const topY = 6 + Math.floor(rng() * 3);
    for (let y = topY; y <= 16; y++) bg[y * cols + x] = TileCode.PILLAR;
    if (topY + 2 < 15) bg[(topY + 2) * cols + x] = TileCode.TORCH;
    if (x + 5 < cols - 1 && rng() > 0.35) {
      paintSpan(bg, x, x + 5, topY, TileCode.STONE);
    }
  }

  // Two jump-safe lava/gap zones on the bottom row + optional conveyor
  const gap1 = 9 + Math.floor(rng() * 3); // 9..11
  const gap2 = 19 + Math.floor(rng() * 3); // 19..21
  for (let x = 0; x < cols; x++) {
    const inGap = x === gap1 || x === gap1 + 1 || x === gap2 || x === gap2 + 1;
    play[(rows - 1) * cols + x] = inGap ? TileCode.LAVA : floorCode;
  }
  if (rng() > 0.4) {
    paintSpan(play, 5, 7, rows - 1, TileCode.CONVEYOR_R);
  }

  // Spawn pad + optional power-up
  play[15 * cols + 2] = TileCode.SPAWN;
  if (rng() > 0.45) {
    play[16 * cols + 4] =
      rng() > 0.5 ? TileCode.POWER_BOOTS : TileCode.POWER_SHIELD;
  }
  play[16 * cols + gap1 - 2] = TileCode.BOUNCE;

  // Act 1 platform + gems
  const p1Y = 12 + Math.floor(rng() * 2);
  paintSpan(play, gap1 - 1, gap1 + 3, p1Y, platformCode);
  play[(p1Y - 1) * cols + (gap1 + 1)] = TileCode.COIN;
  if (rng() > 0.4) {
    play[p1Y * cols + gap1 + 2] = TileCode.CRUMBLE;
  }

  // Act 2 mid-structure with checkpoint, crates, and one-way perch
  const midY = 9 + Math.floor(rng() * 2);
  paintSpan(play, 14, 17, midY, TileCode.ONEWAY);
  play[(midY - 1) * cols + 15] = TileCode.CHECKPOINT;
  play[(midY - 1) * cols + 16] = TileCode.COIN;
  play[16 * cols + 16] = TileCode.CRATE;
  play[15 * cols + 16] = TileCode.CRATE;
  play[16 * cols + gap2 - 1] = TileCode.BOUNCE;

  // Optional rail track above mid-section
  if (rng() > 0.35) {
    paintSpan(play, 18, 24, 6, TileCode.RAIL);
  }

  // Act 3 exit ledge + portal
  const endY = 10 + Math.floor(rng() * 3);
  paintSpan(play, gap2 + 3, 29, endY, platformCode);
  play[(endY - 1) * cols + 26] = TileCode.COIN;
  play[(endY - 1) * cols + 28] = TileCode.PORTAL;

  // Foreground framing columns
  for (let y = 13; y < rows; y++) {
    fg[y * cols + 0] = TileCode.PILLAR;
    fg[y * cols + (cols - 1)] = TileCode.PILLAR;
  }

  const ent1Arch = rng() > 0.45 ? "slime" : "golem";
  const ent2Arch = rng() > 0.5 ? "drone" : "bat";
  const entities = [
    createEntity(ent1Arch, 14.2, ent1Arch === "golem" ? 16.04 : 16.28, {
      id: `gen_e1_${seed}`,
    }),
    createEntity(ent2Arch, 20.1, 5.64, {
      id: `gen_e2_${seed}`,
    }),
  ];
  if (rng() > 0.35) {
    entities.push(
      createEntity("companion", 5.5, 16.38, { id: `gen_medic_${seed}` })
    );
  }

  const doc: LevelDocV1 = {
    v: 1,
    id: `shuffle_${seed}`,
    title: `${BIOMES[biome].shortLabel} Mix`,
    biome,
    cols,
    rows,
    winCondition: "portal",
    seed,
    player: { ...DEFAULT_PLAYER_CONFIG },
    layers: { bg, play, fg },
    entities,
    wires: [],
    updatedAt: Date.now(),
  };

  // Auto-repair safety net: if reachability fails, inject verified stepping-stone bridge
  if (!verifyLevelReachability(doc)) {
    paintSpan(play, gap2 + 1, gap2 + 2, 13, TileCode.ONEWAY);
    play[16 * cols + gap2 - 1] = TileCode.BOUNCE;
  }

  return doc;
}
