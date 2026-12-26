import {
  getEntitySpec,
  isHostileBehaviors,
  isSolidCode,
  ONEWAY_CODES,
} from "@/engine/catalog";
import { mulberry32, traceRailPath } from "@/engine/grid";
import {
  FIXED_DT,
  TileCode,
  type GhostState,
  type GridPoint,
  type LevelDocV1,
  type PlayHudSnapshot,
  type SimEntity,
  type SimEvent,
  type SimInput,
  type SimPlayer,
  type SimShot,
  type SimWorld,
} from "@/engine/types";

const PLAYER_W = 0.65;
const PLAYER_H = 0.8;
const EPS = 1e-4;

// Design-first jump & forgiveness tuning constants
const FALL_GRAV_MULT = 1.75;
const LOW_JUMP_GRAV_MULT = 2.6;
const MAX_FALL_SPEED = 22;
const COYOTE_TIME = 0.1;
const JUMP_BUFFER_TIME = 0.12;
const APEX_HANG_VY = 2.2;
const APEX_GRAV_MULT = 0.55;
const APEX_SPEED_MULT = 1.12;
const CORNER_CORRECTION = 0.22;

// Wall movement
const WALL_PROBE_DIST = 0.08;
const WALL_SLIDE_MAX_FALL = 3.8;
const WALL_COYOTE_TIME = 0.08;
const WALL_JUMP_VY_MULT = 0.94;
const WALL_JUMP_VX_MULT = 1.15;
const WALL_JUMP_LOCK_TIME = 0.14;

// Dash
const DASH_DURATION = 0.14;
const DASH_SPEED = 17.5;
const DASH_COOLDOWN = 0.28;

// Tiles & combat
const ONEWAY_TOLERANCE = 0.08;
const DROP_THROUGH_TIME = 0.18;
const CRUMBLE_SHAKE_TIME = 0.42;
const CRUMBLE_FALL_TIME = 2.8;
const BOUNCE_VY_MULT = 1.38;
const LAVA_BOUNCE_VY_MULT = 0.65;
const LAVA_INVULN_TIME = 0.9;
const ENTITY_INVULN_TIME = 0.85;
const PLAYER_SHOOT_COOLDOWN = 0.22;
const PLAYER_SHOT_SPEED = 15;
const ENEMY_SHOT_SPEED = 8.2;
const MAX_GHOST_SAMPLES = 900;
const CONVEYOR_SPEED = 3.4;
const DOUBLE_JUMP_VY_MULT = 0.92;
const SWITCH_COOLDOWN_TIME = 0.28;
const SPIKE_KNOCKBACK_VY = -9.5;
const BOSS_ENRAGE_MULT = 1.4;

interface TractionProfile {
  accel: number;
  decel: number;
  turn: number;
  maxMult: number;
}

const GROUND_TRACTION: TractionProfile = {
  accel: 52,
  decel: 60,
  turn: 80,
  maxMult: 1.0,
};

const AIR_TRACTION: TractionProfile = {
  accel: 34,
  decel: 16,
  turn: 44,
  maxMult: 1.0,
};

const ICE_TRACTION: TractionProfile = {
  accel: 12,
  decel: 4.0,
  turn: 10,
  maxMult: 1.18,
};

interface JumpMetrics {
  speed: number;
  v0: number;
  gRise: number;
  gFall: number;
  gLowJump: number;
}

function deriveJumpMetrics(sim: {
  playerConfig: LevelDocV1["player"];
}): JumpMetrics {
  const speed = Math.max(0.5, sim.playerConfig.speed);
  const jumpHeight = Math.max(0.5, sim.playerConfig.jumpHeight);
  const timeToApex = Math.max(0.08, sim.playerConfig.timeToApex);
  const v0 = -(2 * jumpHeight) / timeToApex;
  const gRise = (2 * jumpHeight) / (timeToApex * timeToApex);
  return {
    speed,
    v0,
    gRise,
    gFall: FALL_GRAV_MULT * gRise,
    gLowJump: LOW_JUMP_GRAV_MULT * gRise,
  };
}

function moveToward(current: number, target: number, maxDelta: number): number {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

function aabbOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function getRuntimeTile(sim: SimWorld, gx: number, gy: number): number {
  if (gx < 0 || gx >= sim.cols || gy < 0 || gy >= sim.rows) {
    return TileCode.EMPTY;
  }
  const idx = gy * sim.cols + gx;
  if (sim.hiddenTiles.has(idx)) return TileCode.EMPTY;
  return sim.map[idx] ?? TileCode.EMPTY;
}

function isRuntimeSolid(sim: SimWorld, gx: number, gy: number): boolean {
  if (gx < 0 || gx >= sim.cols || gy < 0 || gy >= sim.rows) return false;
  const idx = gy * sim.cols + gx;
  if (sim.hiddenTiles.has(idx)) return false;
  const code = sim.map[idx] ?? TileCode.EMPTY;
  if (code === TileCode.PHASE_RED) {
    const powered = sim.poweredCells.has(idx);
    return powered ? !sim.onOffState : sim.onOffState;
  }
  if (code === TileCode.PHASE_BLUE) {
    const powered = sim.poweredCells.has(idx);
    return powered ? sim.onOffState : !sim.onOffState;
  }
  if (code === TileCode.LOCK_DOOR) {
    return !sim.poweredCells.has(idx);
  }
  return isSolidCode(code);
}

function isRuntimeOneway(sim: SimWorld, gx: number, gy: number): boolean {
  return ONEWAY_CODES.has(getRuntimeTile(sim, gx, gy));
}

function isCellSolidAt(
  map: ArrayLike<number>,
  cols: number,
  rows: number,
  gx: number,
  gy: number
): boolean {
  if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return false;
  const code = map[gy * cols + gx] ?? TileCode.EMPTY;
  return isSolidCode(code) || code === TileCode.PHASE_RED;
}

function isCellOnewayAt(
  map: ArrayLike<number>,
  cols: number,
  rows: number,
  gx: number,
  gy: number
): boolean {
  if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return false;
  return ONEWAY_CODES.has(map[gy * cols + gx] ?? TileCode.EMPTY);
}

function findSpawnCell(
  map: ArrayLike<number>,
  cols: number,
  rows: number
): GridPoint {
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      if (map[gy * cols + gx] === TileCode.SPAWN) {
        return { x: gx, y: gy };
      }
    }
  }
  return { x: Math.min(2, Math.max(0, cols - 1)), y: Math.max(0, rows - 3) };
}

function detectWallDir(sim: SimWorld, p: SimPlayer): -1 | 0 | 1 {
  if (!sim.playerConfig.canWallJump || p.onGround) return 0;
  const yTop = Math.floor(p.y + 0.08);
  const yBot = Math.floor(p.y + p.h - 0.08);
  const rightGx = Math.floor(p.x + p.w + WALL_PROBE_DIST);
  for (let gy = yTop; gy <= yBot; gy++) {
    if (isRuntimeSolid(sim, rightGx, gy)) return 1;
  }
  const leftGx = Math.floor(p.x - WALL_PROBE_DIST);
  for (let gy = yTop; gy <= yBot; gy++) {
    if (isRuntimeSolid(sim, leftGx, gy)) return -1;
  }
  return 0;
}

function areaHasSolid(
  sim: SimWorld,
  x: number,
  y: number,
  w: number,
  h: number
): boolean {
  if (x < 0 || x + w > sim.cols) return true;
  const minX = Math.floor(x + EPS);
  const maxX = Math.floor(x + w - EPS);
  const minY = Math.floor(y + EPS);
  const maxY = Math.floor(y + h - EPS);
  for (let gy = minY; gy <= maxY; gy++) {
    for (let gx = minX; gx <= maxX; gx++) {
      if (isRuntimeSolid(sim, gx, gy)) return true;
    }
  }
  return false;
}

function probeStandingFloor(
  sim: SimWorld,
  x: number,
  y: number,
  w: number,
  h: number
): { onGround: boolean; tileCode: number } {
  const bottom = y + h;
  const footGy = Math.floor(bottom + EPS);
  const nearest = Math.round(bottom);
  if (Math.abs(bottom - nearest) > 0.02) {
    return { onGround: false, tileCode: TileCode.EMPTY };
  }
  const checkGy = footGy === nearest ? nearest : Math.floor(bottom + 0.02);
  const minGx = Math.floor(x + EPS);
  const maxGx = Math.floor(x + w - EPS);
  const centerGx = Math.floor(x + w * 0.5);
  let foundCode: number = TileCode.EMPTY;

  for (let gx = minGx; gx <= maxGx; gx++) {
    const code = getRuntimeTile(sim, gx, checkGy);
    if (isRuntimeSolid(sim, gx, checkGy) || isRuntimeOneway(sim, gx, checkGy)) {
      if (foundCode === TileCode.EMPTY || gx === centerGx) {
        foundCode = code;
      }
    }
  }
  return { onGround: foundCode !== TileCode.EMPTY, tileCode: foundCode };
}

function nextGhostState(p: SimPlayer): GhostState {
  if (p.dashTimer > 0) return "dash";
  if (!p.onGround && p.wallDir !== 0 && p.vy > 0) return "wall";
  if (!p.onGround && p.vy < 0) return "jump";
  if (!p.onGround && p.vy >= 0) return "fall";
  return "run";
}

function pushGhostSample(sim: SimWorld, state: GhostState): void {
  const p = sim.player;
  sim.ghostTrail.push({
    x: p.x + p.w * 0.5,
    y: p.y + p.h * 0.5,
    vx: p.vx,
    vy: p.vy,
    state,
    t: Number(sim.elapsedSec.toFixed(3)),
    facing: p.facing,
  });
  if (sim.ghostTrail.length > MAX_GHOST_SAMPLES) {
    sim.ghostTrail.shift();
  }
}

function damagePlayer(
  sim: SimWorld,
  amount: number,
  invulnSec: number,
  events: SimEvent[]
): void {
  const p = sim.player;
  if (p.invulnTimer > 0 || amount <= 0) return;
  if (p.hasShield) {
    p.hasShield = false;
    p.invulnTimer = 0.9;
    p.hitFlashTimer = 0.22;
    events.push({
      type: "shield_break",
      x: p.x + p.w * 0.5,
      y: p.y + p.h * 0.5,
    });
    return;
  }
  p.hp = Math.max(0, p.hp - amount);
  p.invulnTimer = invulnSec;
  p.hitFlashTimer = 0.22;
  events.push({
    type: "hurt",
    x: p.x + p.w * 0.5,
    y: p.y + p.h * 0.5,
    amount,
  });
}

function getConveyorVelocity(sim: SimWorld, tileCode: number): number {
  if (tileCode === TileCode.CONVEYOR_R) {
    return sim.onOffState ? CONVEYOR_SPEED : -CONVEYOR_SPEED;
  }
  if (tileCode === TileCode.CONVEYOR_L) {
    return sim.onOffState ? -CONVEYOR_SPEED : CONVEYOR_SPEED;
  }
  return 0;
}

function triggerOnOffSwitch(
  sim: SimWorld,
  gx: number,
  gy: number,
  events: SimEvent[]
): void {
  if (sim.switchCooldown > 0) return;
  sim.onOffState = !sim.onOffState;
  sim.switchCooldown = SWITCH_COOLDOWN_TIME;
  events.push({
    type: "switch_toggle",
    gx,
    gy,
    onOffState: sim.onOffState,
  });
}

function tryUnlockDoorAt(
  sim: SimWorld,
  gx: number,
  gy: number,
  events: SimEvent[]
): boolean {
  if (sim.player.keys <= 0) return false;
  if (getRuntimeTile(sim, gx, gy) !== TileCode.LOCK_DOOR) return false;
  if (!isRuntimeSolid(sim, gx, gy)) return false;

  sim.player.keys--;
  const startIdx = gy * sim.cols + gx;
  sim.hiddenTiles.add(startIdx);
  const queue: GridPoint[] = [{ x: gx, y: gy }];
  const dirs: ReadonlyArray<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let head = 0;
  while (head < queue.length && queue.length < 32) {
    const cur = queue[head++];
    for (let i = 0; i < dirs.length; i++) {
      const nx = cur.x + dirs[i][0];
      const ny = cur.y + dirs[i][1];
      if (nx < 0 || nx >= sim.cols || ny < 0 || ny >= sim.rows) continue;
      const nIdx = ny * sim.cols + nx;
      if (sim.hiddenTiles.has(nIdx)) continue;
      if (sim.map[nIdx] === TileCode.LOCK_DOOR) {
        sim.hiddenTiles.add(nIdx);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  events.push({ type: "door_unlock", gx, gy });
  return true;
}

function markPlatesOverlappedBy(
  sim: SimWorld,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const minGx = Math.floor(x + EPS);
  const maxGx = Math.floor(x + w - EPS);
  const minGy = Math.floor(y + EPS);
  const maxGy = Math.floor(y + h - EPS);
  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      if (getRuntimeTile(sim, gx, gy) === TileCode.PLATE) {
        sim.pressedPlates.add(gy * sim.cols + gx);
      }
    }
  }
}

function evaluateSignals(sim: SimWorld): void {
  sim.pressedPlates.clear();
  sim.activeWireIds.clear();
  sim.poweredCells.clear();

  const p = sim.player;
  markPlatesOverlappedBy(sim, p.x, p.y, p.w, p.h);
  for (let i = 0; i < sim.entities.length; i++) {
    const e = sim.entities[i];
    if (!e.alive) continue;
    markPlatesOverlappedBy(sim, e.x, e.y, e.w, e.h);
  }

  for (let i = 0; i < sim.wires.length; i++) {
    const wire = sim.wires[i];
    const fx = wire.from.x;
    const fy = wire.from.y;
    const tx = wire.to.x;
    const ty = wire.to.y;
    if (
      fx < 0 ||
      fx >= sim.cols ||
      fy < 0 ||
      fy >= sim.rows ||
      tx < 0 ||
      tx >= sim.cols ||
      ty < 0 ||
      ty >= sim.rows
    ) {
      continue;
    }
    const fromIdx = fy * sim.cols + fx;
    const fromCode = getRuntimeTile(sim, fx, fy);
    const energized =
      (fromCode === TileCode.PLATE && sim.pressedPlates.has(fromIdx)) ||
      (fromCode === TileCode.SWITCH_ONOFF && sim.onOffState === false);
    if (energized) {
      sim.activeWireIds.add(wire.id);
      sim.poweredCells.add(ty * sim.cols + tx);
    }
  }
}

function checkBossEnrage(e: SimEntity, events: SimEvent[]): void {
  if (
    e.isBoss &&
    !e.enraged &&
    e.hp > 0 &&
    e.hp <= Math.ceil(e.maxHp * 0.5)
  ) {
    e.enraged = true;
    events.push({
      type: "boss_enrage",
      x: e.x + e.w * 0.5,
      y: e.y + e.h * 0.5,
    });
  }
}

function grantEntityDrop(
  sim: SimWorld,
  e: SimEntity,
  events: SimEvent[]
): void {
  const drop = e.cfg.drop;
  if (!drop || drop === "none") return;
  const cx = e.x + e.w * 0.5;
  const cy = e.y + e.h * 0.5;
  if (drop === "key") {
    sim.player.keys++;
    events.push({ type: "key_pickup", x: cx, y: cy });
  } else if (drop === "heart") {
    if (sim.player.hp < sim.player.maxHp) {
      sim.player.hp = Math.min(sim.player.maxHp, sim.player.hp + 1);
    }
    events.push({ type: "heal", x: cx, y: cy, amount: 1 });
  } else if (drop === "coin") {
    sim.player.score += 100;
    events.push({ type: "coin", x: cx, y: cy, value: 100 });
  }
}

function breakCrateTile(
  sim: SimWorld,
  gx: number,
  gy: number,
  events: SimEvent[]
): void {
  const idx = gy * sim.cols + gx;
  sim.map[idx] = TileCode.EMPTY;
  sim.hiddenTiles.add(idx);
  sim.player.score += 25;
  events.push({ type: "crate_break", x: gx + 0.5, y: gy + 0.5 });
}

function performGroundJump(
  p: SimPlayer,
  v0: number,
  events: SimEvent[]
): void {
  p.vy = v0;
  p.onGround = false;
  p.coyoteTimer = 0;
  p.jumpBufferTimer = 0;
  p.lastJumpWasWall = false;
  p.standingTileCode = TileCode.EMPTY;
  events.push({ type: "jump", x: p.x + p.w * 0.5, y: p.y + p.h });
}

export function createSimWorld(
  level: LevelDocV1,
  spawnOverride?: GridPoint | null
): SimWorld {
  const cols = level.cols;
  const rows = level.rows;
  const map = new Uint8Array(cols * rows);
  const srcPlay = level.layers.play;
  const copyLen = Math.min(map.length, srcPlay.length);
  for (let i = 0; i < copyLen; i++) {
    map[i] = srcPlay[i] ?? TileCode.EMPTY;
  }

  const rng = mulberry32(level.seed);
  const usingTestPin = spawnOverride != null;
  const spawnCell = spawnOverride ?? findSpawnCell(map, cols, rows);
  const startX = Math.max(
    0,
    Math.min(cols - PLAYER_W, spawnCell.x + (1 - PLAYER_W) * 0.5)
  );
  const startY = Math.max(0, spawnCell.y + (1 - PLAYER_H));

  let gemsTotal = 0;
  for (let i = 0; i < map.length; i++) {
    if (map[i] === TileCode.COIN) gemsTotal++;
  }

  const entities: SimEntity[] = level.entities.map((cfg) => {
    const spec = getEntitySpec(cfg.archetype);
    const behaviors = cfg.behaviors.map((b) => ({ ...b }));
    const hostile = isHostileBehaviors(behaviors);
    const isBoss = Boolean(cfg.isBoss);
    const baseSize = cfg.size > 0 ? cfg.size : spec.size;
    const w = isBoss ? baseSize * 1.4 : baseSize;
    const h = isBoss ? baseSize * 1.4 : baseSize;
    const maxHp = Math.max(1, cfg.hp);

    const cx = cfg.x + w * 0.5;
    const cy = cfg.y + h * 0.5;
    const railGx = Math.floor(cx);
    const railGy = Math.floor(cy);
    const railPath =
      traceRailPath(map, cols, rows, railGx, railGy) ??
      traceRailPath(map, cols, rows, railGx, railGy + 1);
    let railProgress = 0;
    if (railPath && railPath.length >= 2) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let r = 0; r < railPath.length; r++) {
        const pt = railPath[r];
        const d = Math.hypot(pt.x + 0.5 - cx, pt.y + 0.5 - cy);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = r;
        }
      }
      railProgress = bestIdx;
    }

    return {
      id: cfg.id,
      cfg: { ...cfg, behaviors },
      x: cfg.x,
      y: cfg.y,
      prevX: cfg.x,
      prevY: cfg.y,
      vx: 0,
      vy: 0,
      w,
      h,
      homeX: cfg.x,
      homeY: cfg.y,
      dir: 1,
      timer: 0,
      shootCooldown: 0.4 + rng() * 0.6,
      touchCooldown: 0,
      hitFlashTimer: 0,
      orbitPhase: rng() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      alive: true,
      onGround: false,
      floater: spec.floater,
      hostile,
      isBoss,
      enraged: false,
      railPath,
      railProgress,
      railDir: 1,
    };
  });

  const hostilesTotal = entities.reduce(
    (sum, e) => sum + (e.hostile ? 1 : 0),
    0
  );

  const playerConfig = { ...level.player };
  const maxHp = Math.max(1, Math.round(playerConfig.maxHp));

  const player: SimPlayer = {
    x: startX,
    y: startY,
    prevX: startX,
    prevY: startY,
    w: PLAYER_W,
    h: PLAYER_H,
    vx: 0,
    vy: 0,
    facing: 1,
    onGround: false,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    wallDir: 0,
    wallCoyoteTimer: 0,
    wallCoyoteDir: 0,
    wallJumpLockTimer: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashDirX: 1,
    dashDirY: 0,
    canAirDash: true,
    dropThroughTimer: 0,
    invulnTimer: 0,
    hitFlashTimer: 0,
    shootCooldown: 0,
    hp: maxHp,
    maxHp,
    score: 0,
    standingTileCode: TileCode.EMPTY,
    lastJumpWasWall: false,
    keys: 0,
    hasDoubleJump: false,
    airJumpsLeft: 0,
    hasShield: false,
  };

  const sim: SimWorld = {
    cols,
    rows,
    seed: level.seed >>> 0,
    rngState: level.seed >>> 0,
    winCondition: level.winCondition,
    playerConfig,
    map,
    hiddenTiles: new Set<number>(),
    crumbling: new Map(),
    onOffState: true,
    switchCooldown: 0,
    checkpoint: null,
    checkpointReviveUsed: false,
    wires: level.wires
      ? level.wires.map((w) => ({
          ...w,
          from: { ...w.from },
          to: { ...w.to },
        }))
      : [],
    activeWireIds: new Set<string>(),
    poweredCells: new Set<number>(),
    pressedPlates: new Set<number>(),
    tick: 0,
    elapsedSec: 0,
    hitstopTicks: 0,
    nextShotId: 1,
    gemsTotal,
    gemsGot: 0,
    hostilesTotal,
    hostilesDefeated: 0,
    ended: false,
    won: false,
    usingTestPin,
    player,
    entities,
    shots: [],
    ghostTrail: [],
  };

  evaluateSignals(sim);

  const floorProbe = probeStandingFloor(
    sim,
    player.x,
    player.y,
    player.w,
    player.h
  );
  if (floorProbe.onGround) {
    player.onGround = true;
    player.standingTileCode = floorProbe.tileCode;
    player.coyoteTimer = COYOTE_TIME;
  }

  return sim;
}

function updatePlayerMovement(
  sim: SimWorld,
  input: SimInput,
  dt: number,
  metrics: JumpMetrics,
  events: SimEvent[]
): void {
  const p = sim.player;
  const { speed, v0, gRise, gFall, gLowJump } = metrics;

  p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
  p.wallCoyoteTimer = Math.max(0, p.wallCoyoteTimer - dt);
  p.wallJumpLockTimer = Math.max(0, p.wallJumpLockTimer - dt);
  p.dashCooldown = Math.max(0, p.dashCooldown - dt);
  p.dropThroughTimer = Math.max(0, p.dropThroughTimer - dt);
  p.invulnTimer = Math.max(0, p.invulnTimer - dt);
  p.hitFlashTimer = Math.max(0, p.hitFlashTimer - dt);
  p.shootCooldown = Math.max(0, p.shootCooldown - dt);

  const moveX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  const moveY = (input.down ? 1 : 0) - (input.up ? 1 : 0);

  if (moveX !== 0 && p.dashTimer <= 0 && p.wallJumpLockTimer <= 0) {
    p.facing = moveX > 0 ? 1 : -1;
  }

  // Jump input / one-way drop-through
  if (input.jumpPressed) {
    if (
      input.down &&
      p.onGround &&
      p.standingTileCode === TileCode.ONEWAY
    ) {
      p.dropThroughTimer = DROP_THROUGH_TIME;
      p.onGround = false;
      p.coyoteTimer = 0;
      p.jumpBufferTimer = 0;
      p.standingTileCode = TileCode.EMPTY;
      p.y += 0.02;
      p.vy = Math.max(p.vy, 1.5);
    } else {
      p.jumpBufferTimer = JUMP_BUFFER_TIME;
    }
  }

  // Directional dash (8-way, defaults to facing horizontal)
  if (
    sim.playerConfig.canDash &&
    input.dashPressed &&
    p.dashCooldown <= 0 &&
    p.dashTimer <= 0 &&
    (p.onGround || p.canAirDash)
  ) {
    let dx = moveX;
    let dy = moveY;
    if (dx === 0 && dy === 0) {
      dx = p.facing;
      dy = 0;
    } else {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
    }
    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTimer = DASH_DURATION;
    p.dashCooldown = DASH_COOLDOWN;
    p.vx = dx * DASH_SPEED;
    p.vy = dy * DASH_SPEED;
    if (!p.onGround) {
      p.canAirDash = false;
    }
    p.onGround = false;
    p.coyoteTimer = 0;
    p.standingTileCode = TileCode.EMPTY;
    events.push({
      type: "dash",
      x: p.x + p.w * 0.5,
      y: p.y + p.h * 0.5,
      dirX: dx,
      dirY: dy,
    });
  }

  const dashActiveBefore = p.dashTimer > 0;
  let dashEndedThisTick = false;

  if (p.dashTimer > 0) {
    p.dashTimer = Math.max(0, p.dashTimer - dt);
    p.vx = p.dashDirX * DASH_SPEED;
    p.vy = p.dashDirY * DASH_SPEED;
    if (dashActiveBefore && p.dashTimer === 0) {
      dashEndedThisTick = true;
    }
  } else {
    const traction = !p.onGround
      ? AIR_TRACTION
      : p.standingTileCode === TileCode.ICE
      ? ICE_TRACTION
      : GROUND_TRACTION;

    const inApex = !p.onGround && Math.abs(p.vy) < APEX_HANG_VY;
    const maxSpeed =
      speed * traction.maxMult * (inApex ? APEX_SPEED_MULT : 1.0);

    if (p.wallJumpLockTimer > 0) {
      if (moveX !== 0) {
        p.vx = moveToward(p.vx, moveX * maxSpeed, traction.accel * 0.25 * dt);
      }
    } else if (moveX !== 0) {
      const targetVx = moveX * maxSpeed;
      const turning = p.vx !== 0 && Math.sign(p.vx) !== Math.sign(moveX);
      const rate = turning ? traction.turn : traction.accel;
      p.vx = moveToward(p.vx, targetVx, rate * dt);
    } else {
      p.vx = moveToward(p.vx, 0, traction.decel * dt);
    }

    p.wallDir = detectWallDir(sim, p);
    if (p.wallDir !== 0) {
      p.wallCoyoteTimer = WALL_COYOTE_TIME;
      p.wallCoyoteDir = p.wallDir;
    }

    // Consume buffered jump if grounded, within coyote time, wall-jumping, or double-jumping
    if (p.jumpBufferTimer > 0) {
      if (p.onGround || p.coyoteTimer > 0) {
        performGroundJump(p, v0, events);
      } else if (
        sim.playerConfig.canWallJump &&
        (p.wallDir !== 0 || p.wallCoyoteTimer > 0)
      ) {
        const wDir = p.wallDir !== 0 ? p.wallDir : p.wallCoyoteDir;
        if (wDir !== 0) {
          p.vy = v0 * WALL_JUMP_VY_MULT;
          p.vx = -wDir * speed * WALL_JUMP_VX_MULT;
          p.facing = (-wDir) as 1 | -1;
          p.wallJumpLockTimer = WALL_JUMP_LOCK_TIME;
          p.wallCoyoteTimer = 0;
          p.jumpBufferTimer = 0;
          p.lastJumpWasWall = true;
          p.airJumpsLeft = p.hasDoubleJump ? 1 : 0;
          events.push({
            type: "jump",
            x: p.x + p.w * 0.5,
            y: p.y + p.h * 0.5,
            wall: true,
          });
        }
      } else if (
        p.coyoteTimer <= 0 &&
        p.wallCoyoteTimer <= 0 &&
        p.airJumpsLeft > 0
      ) {
        p.vy = v0 * DOUBLE_JUMP_VY_MULT;
        p.airJumpsLeft--;
        p.jumpBufferTimer = 0;
        p.lastJumpWasWall = false;
        p.onGround = false;
        p.standingTileCode = TileCode.EMPTY;
        events.push({
          type: "jump",
          x: p.x + p.w * 0.5,
          y: p.y + p.h,
          doubleJump: true,
        });
      }
    }

    // Asymmetric gravity + variable jump height + apex hang
    const apexAfterJump = !p.onGround && Math.abs(p.vy) < APEX_HANG_VY;
    let grav =
      p.vy < 0
        ? !input.jumpHeld && !p.lastJumpWasWall
          ? gLowJump
          : gRise
        : gFall;
    if (apexAfterJump) grav *= APEX_GRAV_MULT;

    p.vy = Math.min(MAX_FALL_SPEED, p.vy + grav * dt);

    // Wall-slide cap when pressing toward adjacent wall while falling
    const pressingTowardWall =
      (p.wallDir === 1 && input.right) || (p.wallDir === -1 && input.left);
    if (p.wallDir !== 0 && pressingTowardWall && p.vy > WALL_SLIDE_MAX_FALL) {
      p.vy = WALL_SLIDE_MAX_FALL;
    }
  }

  // Axis 1: Horizontal move (including conveyor belt carry) & solid collision
  const beltVx =
    p.onGround && p.dashTimer <= 0
      ? getConveyorVelocity(sim, p.standingTileCode)
      : 0;
  const totalVx = p.vx + beltVx;
  p.x += totalVx * dt;
  const minGyH = Math.floor(p.y + EPS);
  const maxGyH = Math.floor(p.y + p.h - EPS);

  if (totalVx > 0) {
    const gx = Math.floor(p.x + p.w - EPS);
    for (let gy = minGyH; gy <= maxGyH; gy++) {
      if (isRuntimeSolid(sim, gx, gy)) {
        if (tryUnlockDoorAt(sim, gx, gy, events)) {
          continue;
        }
        p.x = gx - p.w;
        p.vx = 0;
        break;
      }
    }
  } else if (totalVx < 0) {
    const gx = Math.floor(p.x + EPS);
    for (let gy = minGyH; gy <= maxGyH; gy++) {
      if (isRuntimeSolid(sim, gx, gy)) {
        if (tryUnlockDoorAt(sim, gx, gy, events)) {
          continue;
        }
        p.x = gx + 1;
        p.vx = 0;
        break;
      }
    }
  }

  if (p.x < 0) {
    p.x = 0;
    if (p.vx < 0) p.vx = 0;
  } else if (p.x + p.w > sim.cols) {
    p.x = sim.cols - p.w;
    if (p.vx > 0) p.vx = 0;
  }

  // Axis 2: Vertical move, corner correction, one-way, spring, crumble, crate, switch
  const prevBottom = p.prevY + p.h;
  const wasOnGround = p.onGround;
  const vyBeforeMove = p.vy;
  p.y += p.vy * dt;
  p.onGround = false;
  p.standingTileCode = TileCode.EMPTY;

  let bouncedThisTick = false;

  if (p.vy < 0) {
    const gy = Math.floor(p.y + EPS);
    const leftGx = Math.floor(p.x + EPS);
    const rightGx = Math.floor(p.x + p.w - EPS);
    let leftHit = isRuntimeSolid(sim, leftGx, gy);
    if (leftHit && tryUnlockDoorAt(sim, leftGx, gy, events)) {
      leftHit = false;
    }
    let rightHit =
      rightGx !== leftGx ? isRuntimeSolid(sim, rightGx, gy) : leftHit;
    if (rightHit && rightGx !== leftGx && tryUnlockDoorAt(sim, rightGx, gy, events)) {
      rightHit = false;
    }

    if (leftHit || rightHit) {
      let corrected = false;
      if (leftHit && !rightHit) {
        const overlap = leftGx + 1 - p.x;
        const nudgedX = leftGx + 1;
        if (
          overlap > 0 &&
          overlap <= CORNER_CORRECTION &&
          !areaHasSolid(sim, nudgedX, p.y, p.w, p.h)
        ) {
          p.x = nudgedX;
          corrected = true;
        }
      } else if (rightHit && !leftHit) {
        const overlap = p.x + p.w - rightGx;
        const nudgedX = rightGx - p.w;
        if (
          overlap > 0 &&
          overlap <= CORNER_CORRECTION &&
          !areaHasSolid(sim, nudgedX, p.y, p.w, p.h)
        ) {
          p.x = nudgedX;
          corrected = true;
        }
      }

      if (!corrected) {
        if (leftHit && getRuntimeTile(sim, leftGx, gy) === TileCode.SWITCH_ONOFF) {
          triggerOnOffSwitch(sim, leftGx, gy, events);
        } else if (
          rightHit &&
          getRuntimeTile(sim, rightGx, gy) === TileCode.SWITCH_ONOFF
        ) {
          triggerOnOffSwitch(sim, rightGx, gy, events);
        }
        p.y = gy + 1;
        p.vy = 0;
      }
    }
  } else {
    const startGy = Math.max(0, Math.floor(prevBottom - ONEWAY_TOLERANCE));
    const endGy = Math.floor(p.y + p.h - EPS);
    const minGx = Math.floor(p.x + EPS);
    const maxGx = Math.floor(p.x + p.w - EPS);
    const centerGx = Math.floor(p.x + p.w * 0.5);

    let landGy = -1;
    let standingCode: number = TileCode.EMPTY;

    for (let gy = startGy; gy <= endGy; gy++) {
      let rowHit = false;
      for (let gx = minGx; gx <= maxGx; gx++) {
        const code = getRuntimeTile(sim, gx, gy);
        let solid = isRuntimeSolid(sim, gx, gy);
        if (solid && tryUnlockDoorAt(sim, gx, gy, events)) {
          solid = false;
        }
        const oneway =
          !solid &&
          ONEWAY_CODES.has(code) &&
          prevBottom <= gy + ONEWAY_TOLERANCE &&
          p.dropThroughTimer <= 0;
        if (solid || oneway) {
          rowHit = true;
          if (standingCode === TileCode.EMPTY || gx === centerGx) {
            standingCode = code;
          }
        }
      }
      if (rowHit) {
        landGy = gy;
        break;
      }
    }

    if (landGy >= 0) {
      p.y = landGy - p.h;
      p.onGround = true;
      p.standingTileCode = standingCode;
      p.coyoteTimer = COYOTE_TIME;
      p.lastJumpWasWall = false;
      p.canAirDash = true;
      p.airJumpsLeft = p.hasDoubleJump ? 1 : 0;
      p.wallDir = 0;
      p.wallCoyoteTimer = 0;

      // Inspect floor tile mechanics across player's footprint
      let hitBounce = false;
      let brokeCrate = false;

      for (let gx = minGx; gx <= maxGx; gx++) {
        const code = getRuntimeTile(sim, gx, landGy);
        if (code === TileCode.BOUNCE) {
          hitBounce = true;
        } else if (
          code === TileCode.CRATE &&
          input.down &&
          vyBeforeMove > 0 &&
          prevBottom <= landGy + ONEWAY_TOLERANCE
        ) {
          breakCrateTile(sim, gx, landGy, events);
          brokeCrate = true;
        } else if (code === TileCode.CRUMBLE) {
          const idx = landGy * sim.cols + gx;
          if (!sim.crumbling.has(idx)) {
            sim.crumbling.set(idx, {
              gx,
              gy: landGy,
              phase: "shaking",
              timer: CRUMBLE_SHAKE_TIME,
            });
            events.push({ type: "crumble_shake", gx, gy: landGy });
          }
        }
      }

      if (hitBounce) {
        p.vy = v0 * BOUNCE_VY_MULT;
        p.onGround = false;
        p.coyoteTimer = 0;
        p.standingTileCode = TileCode.EMPTY;
        p.canAirDash = true;
        p.airJumpsLeft = p.hasDoubleJump ? 1 : 0;
        p.lastJumpWasWall = false;
        bouncedThisTick = true;
        events.push({ type: "bounce", x: p.x + p.w * 0.5, y: landGy });
      } else if (brokeCrate) {
        p.vy = v0 * 0.5;
        p.onGround = false;
        p.standingTileCode = TileCode.EMPTY;
      } else {
        p.vy = 0;
        if (!wasOnGround && vyBeforeMove > 2.5) {
          events.push({
            type: "land",
            x: p.x + p.w * 0.5,
            y: landGy,
            impactSpeed: vyBeforeMove,
          });
        }
        // Zero-stall jump buffering upon landing
        if (
          p.jumpBufferTimer > 0 &&
          p.dashTimer <= 0 &&
          !(input.down && p.standingTileCode === TileCode.ONEWAY)
        ) {
          performGroundJump(p, v0, events);
        }
      }
    }
  }

  // Taper dash exit velocity slightly for crisp control
  if (dashEndedThisTick) {
    p.vx *= 0.65;
    if (p.vy < 0) p.vy *= 0.55;
  }

  if (!p.onGround && !bouncedThisTick) {
    const w = detectWallDir(sim, p);
    p.wallDir = w;
    if (w !== 0) {
      p.wallCoyoteTimer = WALL_COYOTE_TIME;
      p.wallCoyoteDir = w;
    }
  }
}

function updateCrumbleBlocks(
  sim: SimWorld,
  dt: number,
  events: SimEvent[]
): void {
  for (const [idx, state] of sim.crumbling) {
    state.timer -= dt;
    if (state.phase === "shaking" && state.timer <= 1e-6) {
      state.phase = "falling";
      state.timer = CRUMBLE_FALL_TIME;
      sim.hiddenTiles.add(idx);
      events.push({ type: "crumble_fall", gx: state.gx, gy: state.gy });
    } else if (state.phase === "falling" && state.timer <= 1e-6) {
      sim.hiddenTiles.delete(idx);
      sim.crumbling.delete(idx);
      events.push({ type: "crumble_respawn", gx: state.gx, gy: state.gy });
    }
  }
}

function checkInteractiveTiles(
  sim: SimWorld,
  v0: number,
  events: SimEvent[]
): boolean {
  const p = sim.player;
  const minGx = Math.floor(p.x + 0.05);
  const maxGx = Math.floor(p.x + p.w - 0.05);
  const minGy = Math.floor(p.y + 0.05);
  const maxGy = Math.floor(p.y + p.h - 0.05);
  let portalHit = false;

  for (let gy = minGy; gy <= maxGy; gy++) {
    for (let gx = minGx; gx <= maxGx; gx++) {
      const code = getRuntimeTile(sim, gx, gy);
      if (code === TileCode.COIN) {
        const idx = gy * sim.cols + gx;
        sim.map[idx] = TileCode.EMPTY;
        sim.hiddenTiles.add(idx);
        sim.gemsGot++;
        p.score += 100;
        events.push({
          type: "coin",
          x: gx + 0.5,
          y: gy + 0.5,
          value: 100,
        });
      } else if (code === TileCode.KEY) {
        const idx = gy * sim.cols + gx;
        sim.map[idx] = TileCode.EMPTY;
        sim.hiddenTiles.add(idx);
        p.keys++;
        p.score += 150;
        events.push({ type: "key_pickup", x: gx + 0.5, y: gy + 0.5 });
      } else if (code === TileCode.POWER_BOOTS) {
        const idx = gy * sim.cols + gx;
        sim.map[idx] = TileCode.EMPTY;
        sim.hiddenTiles.add(idx);
        p.hasDoubleJump = true;
        p.airJumpsLeft = 1;
        p.score += 100;
        events.push({
          type: "powerup",
          x: gx + 0.5,
          y: gy + 0.5,
          kind: "boots",
        });
      } else if (code === TileCode.POWER_SHIELD) {
        const idx = gy * sim.cols + gx;
        sim.map[idx] = TileCode.EMPTY;
        sim.hiddenTiles.add(idx);
        p.hasShield = true;
        p.score += 100;
        events.push({
          type: "powerup",
          x: gx + 0.5,
          y: gy + 0.5,
          kind: "shield",
        });
      } else if (code === TileCode.CHECKPOINT) {
        if (
          !sim.checkpoint ||
          sim.checkpoint.x !== gx ||
          sim.checkpoint.y !== gy
        ) {
          sim.checkpoint = { x: gx, y: gy };
          if (p.hp < p.maxHp) {
            p.hp = Math.min(p.maxHp, p.hp + 1);
          }
          events.push({ type: "checkpoint", gx, gy });
        }
      } else if (code === TileCode.LAVA) {
        if (p.invulnTimer <= 0) {
          damagePlayer(sim, 1, LAVA_INVULN_TIME, events);
          p.vy = v0 * LAVA_BOUNCE_VY_MULT;
          p.onGround = false;
          p.standingTileCode = TileCode.EMPTY;
          sim.hitstopTicks = Math.max(sim.hitstopTicks, 4);
        }
      } else if (code === TileCode.SPIKE) {
        if (p.invulnTimer <= 0) {
          damagePlayer(sim, 1, LAVA_INVULN_TIME, events);
          p.vy = SPIKE_KNOCKBACK_VY;
          p.onGround = false;
          p.standingTileCode = TileCode.EMPTY;
          sim.hitstopTicks = Math.max(sim.hitstopTicks, 4);
        }
      } else if (code === TileCode.PORTAL) {
        if (!portalHit) {
          portalHit = true;
          events.push({ type: "portal", x: gx + 0.5, y: gy + 0.5 });
        }
      }
    }
  }

  return portalHit;
}

function updateEntities(
  sim: SimWorld,
  input: SimInput,
  dt: number,
  metrics: JumpMetrics,
  events: SimEvent[]
): void {
  const p = sim.player;
  const pcx = p.x + p.w * 0.5;
  const pcy = p.y + p.h * 0.5;
  const { speed, v0, gRise } = metrics;

  for (let i = 0; i < sim.entities.length; i++) {
    const e = sim.entities[i];
    if (!e.alive) continue;

    const prevTimer = e.timer;
    e.timer += dt;
    e.shootCooldown = Math.max(0, e.shootCooldown - dt);
    e.touchCooldown = Math.max(0, e.touchCooldown - dt);
    e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);

    const speedMult = e.enraged ? BOSS_ENRAGE_MULT : 1.0;
    const isOnRail = Boolean(e.railPath && e.railPath.length >= 2);

    const ecx = e.x + e.w * 0.5;
    const ecy = e.y + e.h * 0.5;
    const dx = pcx - ecx;
    const dy = pcy - ecy;
    const dist = Math.hypot(dx, dy);
    const every2sTick = Math.floor(e.timer / 2) !== Math.floor(prevTimer / 2);

    let setHorizontal = false;
    let setVertical = false;

    for (let j = 0; j < e.cfg.behaviors.length; j++) {
      const rule = e.cfg.behaviors[j];
      if (!rule.enabled) continue;
      if (rule.trigger === "on_touch_player") continue;

      const active =
        rule.trigger === "always" ||
        (rule.trigger === "player_near" && dist < 8.5) ||
        (rule.trigger === "every_2s" && every2sTick);
      if (!active) continue;

      const param = rule.param || 1;
      if (
        isOnRail &&
        rule.action !== "shoot" &&
        rule.action !== "burst_fx"
      ) {
        continue;
      }

      switch (rule.action) {
        case "patrol": {
          e.vx = e.dir * e.cfg.speed * speedMult * param;
          setHorizontal = true;
          if (!e.floater && e.onGround) {
            const frontGx = Math.floor(
              e.dir > 0 ? e.x + e.w + 0.12 : e.x - 0.12
            );
            const belowGy = Math.floor(e.y + e.h + 0.15);
            const hasFloor =
              isRuntimeSolid(sim, frontGx, belowGy) ||
              isRuntimeOneway(sim, frontGx, belowGy);
            if (!hasFloor) {
              e.dir = (-e.dir) as 1 | -1;
              e.vx = e.dir * e.cfg.speed * speedMult * param;
            }
          }
          break;
        }
        case "chase": {
          if (dist > 0.2) {
            const spd = e.cfg.speed * speedMult * param;
            if (e.floater) {
              e.vx = (dx / dist) * spd;
              e.vy = (dy / dist) * spd;
              setHorizontal = true;
              setVertical = true;
            } else {
              e.dir = dx >= 0 ? 1 : -1;
              e.vx = e.dir * spd;
              setHorizontal = true;
            }
          }
          break;
        }
        case "flee": {
          if (dist > 0.01) {
            const spd = e.cfg.speed * speedMult * param;
            if (e.floater) {
              e.vx = -(dx / dist) * spd;
              e.vy = -(dy / dist) * spd;
              setHorizontal = true;
              setVertical = true;
            } else {
              e.dir = dx >= 0 ? -1 : 1;
              e.vx = e.dir * spd;
              setHorizontal = true;
            }
          }
          break;
        }
        case "orbit": {
          const spd = e.cfg.speed * speedMult * param;
          e.orbitPhase += dt * (1.2 + spd * 0.25);
          const tx = e.homeX + Math.cos(e.orbitPhase) * 1.4;
          const ty = e.homeY + Math.sin(e.orbitPhase * 1.5) * 0.7;
          e.vx = (tx - e.x) * 3.5;
          e.vy = (ty - e.y) * 3.5;
          setHorizontal = true;
          setVertical = true;
          break;
        }
        case "jump": {
          if (!e.floater && e.onGround) {
            e.vy = -8.5 * Math.max(0.5, param);
            e.onGround = false;
          }
          break;
        }
        case "shoot": {
          if (e.shootCooldown <= 0 && dist < 14) {
            e.shootCooldown = 1.4 / (Math.max(0.3, param) * speedMult);
            const inv = dist > 0.001 ? 1 / dist : 1;
            const sdx = dist > 0.001 ? dx * inv : e.dir;
            const sdy = dist > 0.001 ? dy * inv : 0;
            sim.shots.push({
              id: sim.nextShotId++,
              x: ecx,
              y: ecy,
              prevX: ecx,
              prevY: ecy,
              vx: sdx * ENEMY_SHOT_SPEED,
              vy: sdy * ENEMY_SHOT_SPEED,
              life: 2.6,
              fromPlayer: false,
            });
            events.push({
              type: "shoot",
              x: ecx,
              y: ecy,
              fromPlayer: false,
            });
          }
          break;
        }
        case "burst_fx": {
          events.push({
            type: "burst_fx",
            x: ecx,
            y: ecy,
            color: e.cfg.color,
          });
          break;
        }
        default:
          break;
      }
    }

    if (isOnRail && e.railPath) {
      const maxProg = e.railPath.length - 1;
      const railSpeed = Math.max(0.5, e.cfg.speed) * speedMult;
      e.railProgress += e.railDir * railSpeed * dt;
      if (e.railProgress >= maxProg) {
        e.railProgress = maxProg;
        e.railDir = -1;
      } else if (e.railProgress <= 0) {
        e.railProgress = 0;
        e.railDir = 1;
      }
      const segIdx = Math.min(
        maxProg - 1,
        Math.max(0, Math.floor(e.railProgress))
      );
      const frac = e.railProgress - segIdx;
      const a = e.railPath[segIdx];
      const b = e.railPath[segIdx + 1];
      const targetCx = a.x + 0.5 + (b.x - a.x) * frac;
      const targetCy = a.y + 0.5 + (b.y - a.y) * frac;
      e.x = targetCx - e.w * 0.5;
      e.y = targetCy - e.h * 0.5;
      e.vx = (e.x - e.prevX) / Math.max(dt, 1e-6);
      e.vy = (e.y - e.prevY) / Math.max(dt, 1e-6);
      if (Math.abs(e.vx) > 0.05) {
        e.dir = e.vx >= 0 ? 1 : -1;
      }
    } else {
      if (!setHorizontal) {
        e.vx = moveToward(e.vx, 0, 14 * dt);
      }
      if (e.floater && !setVertical) {
        e.vy = moveToward(e.vy, 0, 14 * dt);
      }
      if (!e.floater) {
        e.vy = Math.min(MAX_FALL_SPEED, e.vy + gRise * 1.2 * dt);
      }

      // Conveyor belt carry for grounded entities
      let entityBeltVx = 0;
      if (!e.floater && e.onGround) {
        const belowGy = Math.floor(e.y + e.h + 0.05);
        const centerGx = Math.floor(e.x + e.w * 0.5);
        entityBeltVx = getConveyorVelocity(
          sim,
          getRuntimeTile(sim, centerGx, belowGy)
        );
      }

      // Horizontal move & wall bounce
      const totalEvx = e.vx + entityBeltVx;
      e.x += totalEvx * dt;
      const minGyE = Math.floor(e.y + EPS);
      const maxGyE = Math.floor(e.y + e.h - EPS);
      if (totalEvx > 0) {
        const gx = Math.floor(e.x + e.w - EPS);
        for (let gy = minGyE; gy <= maxGyE; gy++) {
          if (isRuntimeSolid(sim, gx, gy)) {
            e.x = gx - e.w;
            e.dir = -1;
            e.vx = -Math.abs(e.vx);
            break;
          }
        }
      } else if (totalEvx < 0) {
        const gx = Math.floor(e.x + EPS);
        for (let gy = minGyE; gy <= maxGyE; gy++) {
          if (isRuntimeSolid(sim, gx, gy)) {
            e.x = gx + 1;
            e.dir = 1;
            e.vx = Math.abs(e.vx);
            break;
          }
        }
      }

      if (e.x < 0) {
        e.x = 0;
        e.dir = 1;
        e.vx = Math.abs(e.vx);
      } else if (e.x + e.w > sim.cols) {
        e.x = sim.cols - e.w;
        e.dir = -1;
        e.vx = -Math.abs(e.vx);
      }

      // Vertical move
      const prevEBottom = e.prevY + e.h;
      e.y += e.vy * dt;
      e.onGround = false;
      const minGxE = Math.floor(e.x + EPS);
      const maxGxE = Math.floor(e.x + e.w - EPS);

      if (e.vy < 0) {
        const gy = Math.floor(e.y + EPS);
        for (let gx = minGxE; gx <= maxGxE; gx++) {
          if (isRuntimeSolid(sim, gx, gy)) {
            e.y = gy + 1;
            e.vy = 0;
            break;
          }
        }
      } else {
        const gy = Math.floor(e.y + e.h - EPS);
        for (let gx = minGxE; gx <= maxGxE; gx++) {
          const solid = isRuntimeSolid(sim, gx, gy);
          const oneway =
            !e.floater &&
            !solid &&
            isRuntimeOneway(sim, gx, gy) &&
            prevEBottom <= gy + ONEWAY_TOLERANCE;
          if (solid || oneway) {
            e.y = gy - e.h;
            e.vy = 0;
            e.onGround = true;
            break;
          }
        }
      }

      if (e.y > sim.rows + 3) {
        e.alive = false;
        if (e.hostile) sim.hostilesDefeated++;
        continue;
      }
    }

    // Player <-> entity overlap (stomp or on_touch_player rules)
    if (aabbOverlap(p.x, p.y, p.w, p.h, e.x, e.y, e.w, e.h)) {
      if (e.hostile && p.vy > 0 && p.prevY + p.h <= e.y + e.h * 0.6) {
        p.vy = input.jumpHeld ? v0 * 0.95 : v0 * 0.68;
        p.y = Math.min(p.y, e.y - p.h);
        p.onGround = false;
        p.standingTileCode = TileCode.EMPTY;
        p.lastJumpWasWall = false;
        e.hp -= 2;
        e.hitFlashTimer = 0.14;
        sim.hitstopTicks = Math.max(sim.hitstopTicks, 4);
        const killed = e.hp <= 0;
        if (killed) {
          e.alive = false;
          sim.hostilesDefeated++;
          p.score += 150;
          grantEntityDrop(sim, e, events);
        } else {
          checkBossEnrage(e, events);
        }
        events.push({
          type: "stomp",
          x: e.x + e.w * 0.5,
          y: e.y + e.h * 0.5,
          color: e.cfg.color,
          killed,
        });
      } else if (e.touchCooldown <= 0) {
        for (let j = 0; j < e.cfg.behaviors.length; j++) {
          const rule = e.cfg.behaviors[j];
          if (!rule.enabled || rule.trigger !== "on_touch_player") continue;

          if (rule.action === "damage_player") {
            if (p.invulnTimer <= 0) {
              damagePlayer(
                sim,
                Math.max(1, Math.round(rule.param || 1)),
                ENTITY_INVULN_TIME,
                events
              );
              const pushDir =
                p.x + p.w * 0.5 >= e.x + e.w * 0.5 ? 1 : -1;
              p.vx = pushDir * speed * 0.8;
              p.vy = Math.min(p.vy, v0 * 0.45);
              p.onGround = false;
              e.touchCooldown = 0.35;
            }
          } else if (rule.action === "heal_player") {
            if (p.hp < p.maxHp) {
              const amount = Math.max(1, Math.round(rule.param || 1));
              p.hp = Math.min(p.maxHp, p.hp + amount);
              e.touchCooldown = 1.2;
              events.push({
                type: "heal",
                x: p.x + p.w * 0.5,
                y: p.y + p.h * 0.5,
                amount,
              });
            }
          } else if (rule.action === "play_chime") {
            e.touchCooldown = 0.8;
            events.push({
              type: "chime",
              x: e.x + e.w * 0.5,
              y: e.y + e.h * 0.5,
            });
          }
        }
      }
    }
  }
}

function updateShots(sim: SimWorld, dt: number, events: SimEvent[]): void {
  const p = sim.player;
  const kept: SimShot[] = [];

  for (let i = 0; i < sim.shots.length; i++) {
    const s = sim.shots[i];
    s.life -= dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;

    if (
      s.life <= 0 ||
      s.x < -1 ||
      s.x > sim.cols + 1 ||
      s.y < -1 ||
      s.y > sim.rows + 1
    ) {
      continue;
    }

    const gx = Math.floor(s.x);
    const gy = Math.floor(s.y);
    if (isRuntimeSolid(sim, gx, gy)) {
      const hitCode = getRuntimeTile(sim, gx, gy);
      if (s.fromPlayer && hitCode === TileCode.CRATE) {
        breakCrateTile(sim, gx, gy, events);
      } else if (s.fromPlayer && hitCode === TileCode.SWITCH_ONOFF) {
        triggerOnOffSwitch(sim, gx, gy, events);
      } else {
        events.push({
          type: "hit",
          x: s.x,
          y: s.y,
          color: s.fromPlayer ? "#fde68a" : "#fb7185",
        });
      }
      continue;
    }

    if (s.fromPlayer) {
      let consumed = false;
      for (let j = 0; j < sim.entities.length; j++) {
        const e = sim.entities[j];
        if (!e.alive) continue;
        if (
          aabbOverlap(
            s.x - 0.18,
            s.y - 0.18,
            0.36,
            0.36,
            e.x,
            e.y,
            e.w,
            e.h
          )
        ) {
          e.hp -= 1;
          e.hitFlashTimer = 0.14;
          events.push({
            type: "hit",
            x: s.x,
            y: s.y,
            color: e.cfg.color,
          });
          if (e.hp <= 0) {
            e.alive = false;
            if (e.hostile) sim.hostilesDefeated++;
            p.score += 100;
            sim.hitstopTicks = Math.max(sim.hitstopTicks, 3);
            grantEntityDrop(sim, e, events);
            events.push({
              type: "burst_fx",
              x: e.x + e.w * 0.5,
              y: e.y + e.h * 0.5,
              color: e.cfg.color,
            });
          } else {
            checkBossEnrage(e, events);
          }
          consumed = true;
          break;
        }
      }
      if (consumed) continue;
    } else if (
      p.invulnTimer <= 0 &&
      aabbOverlap(
        s.x - 0.16,
        s.y - 0.16,
        0.32,
        0.32,
        p.x,
        p.y,
        p.w,
        p.h
      )
    ) {
      damagePlayer(sim, 1, ENTITY_INVULN_TIME, events);
      continue;
    }

    kept.push(s);
  }

  sim.shots = kept;
}

export function stepSim(
  sim: SimWorld,
  input: SimInput,
  dt = FIXED_DT
): SimEvent[] {
  if (sim.ended) return [];
  if (sim.hitstopTicks > 0) {
    sim.hitstopTicks--;
    return [];
  }

  const events: SimEvent[] = [];
  sim.tick++;
  sim.elapsedSec += dt;
  sim.switchCooldown = Math.max(0, sim.switchCooldown - dt);

  // Record previous positions before any integration
  const p = sim.player;
  p.prevX = p.x;
  p.prevY = p.y;
  for (let i = 0; i < sim.entities.length; i++) {
    const e = sim.entities[i];
    e.prevX = e.x;
    e.prevY = e.y;
  }
  for (let i = 0; i < sim.shots.length; i++) {
    const s = sim.shots[i];
    s.prevX = s.x;
    s.prevY = s.y;
  }

  const metrics = deriveJumpMetrics(sim);

  updatePlayerMovement(sim, input, dt, metrics, events);
  updateCrumbleBlocks(sim, dt, events);
  const portalHit = checkInteractiveTiles(sim, metrics.v0, events);

  // Player blaster shot
  if (
    sim.playerConfig.canShoot &&
    input.shootPressed &&
    p.shootCooldown <= 0
  ) {
    p.shootCooldown = PLAYER_SHOOT_COOLDOWN;
    const sx = p.x + p.w * 0.5 + p.facing * (p.w * 0.55);
    const sy = p.y + p.h * 0.45;
    sim.shots.push({
      id: sim.nextShotId++,
      x: sx,
      y: sy,
      prevX: sx,
      prevY: sy,
      vx: p.facing * PLAYER_SHOT_SPEED,
      vy: 0,
      life: 1.8,
      fromPlayer: true,
    });
    events.push({ type: "shoot", x: sx, y: sy, fromPlayer: true });
  }

  updateEntities(sim, input, dt, metrics, events);
  updateShots(sim, dt, events);
  evaluateSignals(sim);

  // Win / Defeat / Checkpoint revive evaluation
  if (p.y > sim.rows + 2 || p.hp <= 0) {
    if (sim.checkpoint && !sim.checkpointReviveUsed) {
      const cp = sim.checkpoint;
      p.x = cp.x + 0.175;
      p.y = cp.y + 0.1;
      p.prevX = p.x;
      p.prevY = p.y;
      p.vx = 0;
      p.vy = 0;
      p.hp = p.maxHp;
      p.invulnTimer = 1.2;
      p.dashTimer = 0;
      p.onGround = false;
      sim.checkpointReviveUsed = true;
      events.push({ type: "checkpoint", gx: cp.x, gy: cp.y });
      events.push({
        type: "heal",
        x: p.x + p.w * 0.5,
        y: p.y + p.h * 0.5,
        amount: p.maxHp,
      });
    } else {
      sim.ended = true;
      sim.won = false;
      pushGhostSample(sim, "dead");
      events.push({
        type: "defeat",
        x: p.x + p.w * 0.5,
        y: Math.min(sim.rows, p.y + p.h * 0.5),
      });
      return events;
    }
  }

  const wonByPortal = sim.winCondition === "portal" && portalHit;
  const wonByCoins =
    sim.winCondition === "collect_all" &&
    sim.gemsTotal > 0 &&
    sim.gemsGot >= sim.gemsTotal;
  const wonByCombat =
    sim.winCondition === "defeat_all" &&
    sim.hostilesTotal > 0 &&
    sim.hostilesDefeated >= sim.hostilesTotal;

  if (wonByPortal || wonByCoins || wonByCombat) {
    sim.ended = true;
    sim.won = true;
    pushGhostSample(sim, nextGhostState(p));
    events.push({
      type: "victory",
      x: p.x + p.w * 0.5,
      y: p.y + p.h * 0.5,
    });
  } else if (sim.tick % 4 === 0) {
    pushGhostSample(sim, nextGhostState(p));
  }

  return events;
}

/**
 * Predicts a rightwards running full-jump arc from the given tile coordinate
 * (float tile centers) without mutating `level`.
 */
export function predictJumpArc(
  level: LevelDocV1,
  startTileX: number,
  startTileY: number
): Array<{ x: number; y: number }> {
  const { cols, rows } = level;
  const play = level.layers.play;
  const { speed, v0, gRise, gFall } = deriveJumpMetrics({
    playerConfig: level.player,
  });

  let x = startTileX + (1 - PLAYER_W) * 0.5;
  let y = startTileY + (1 - PLAYER_H);
  let vy = v0;
  const vx = speed;
  const dt = FIXED_DT;

  const points: Array<{ x: number; y: number }> = [
    { x: x + PLAYER_W * 0.5, y: y + PLAYER_H * 0.5 },
  ];

  for (let step = 0; step < 60; step++) {
    const prevBottom = y + PLAYER_H;
    const inApex = Math.abs(vy) < APEX_HANG_VY;
    const grav = (vy < 0 ? gRise : gFall) * (inApex ? APEX_GRAV_MULT : 1);
    const stepVx = vx * (inApex ? APEX_SPEED_MULT : 1);
    vy = Math.min(MAX_FALL_SPEED, vy + grav * dt);

    x += stepVx * dt;
    if (x < 0 || x + PLAYER_W > cols) break;

    // Horizontal solid block check
    let hitWall = false;
    const minGyH = Math.floor(y + EPS);
    const maxGyH = Math.floor(y + PLAYER_H - EPS);
    const frontGx = Math.floor(x + PLAYER_W - EPS);
    for (let gy = minGyH; gy <= maxGyH; gy++) {
      if (isCellSolidAt(play, cols, rows, frontGx, gy)) {
        hitWall = true;
        break;
      }
    }
    if (hitWall) break;

    y += vy * dt;
    if (y > rows + 2) break;

    // Vertical ceiling or floor/one-way hit
    const minGx = Math.floor(x + EPS);
    const maxGx = Math.floor(x + PLAYER_W - EPS);
    let stopped = false;

    if (vy < 0) {
      const ceilGy = Math.floor(y + EPS);
      for (let gx = minGx; gx <= maxGx; gx++) {
        if (isCellSolidAt(play, cols, rows, gx, ceilGy)) {
          y = ceilGy + 1;
          vy = 0;
          break;
        }
      }
    } else {
      const footGy = Math.floor(y + PLAYER_H - EPS);
      for (let gx = minGx; gx <= maxGx; gx++) {
        const solid = isCellSolidAt(play, cols, rows, gx, footGy);
        const oneway =
          !solid &&
          isCellOnewayAt(play, cols, rows, gx, footGy) &&
          prevBottom <= footGy + ONEWAY_TOLERANCE;
        if (solid || oneway) {
          y = footGy - PLAYER_H;
          stopped = true;
          break;
        }
      }
    }

    points.push({ x: x + PLAYER_W * 0.5, y: y + PLAYER_H * 0.5 });
    if (stopped) break;
  }

  return points;
}

export function getPlayHudSnapshot(sim: SimWorld): PlayHudSnapshot {
  const bossEnt = sim.entities.find((e) => e.alive && e.isBoss);
  const boss = bossEnt
    ? {
        name: `${bossEnt.cfg.archetype.toUpperCase()} BOSS`,
        hp: bossEnt.hp,
        maxHp: bossEnt.maxHp,
        enraged: bossEnt.enraged,
      }
    : null;

  return {
    hp: sim.player.hp,
    maxHp: sim.player.maxHp,
    score: sim.player.score,
    gemsGot: sim.gemsGot,
    gemsTotal: sim.gemsTotal,
    hostilesDefeated: sim.hostilesDefeated,
    hostilesTotal: sim.hostilesTotal,
    elapsedSec: sim.elapsedSec,
    dashReady:
      sim.playerConfig.canDash &&
      sim.player.dashCooldown <= 0 &&
      (sim.player.onGround || sim.player.canAirDash),
    ended: sim.ended,
    won: sim.won,
    usingTestPin: sim.usingTestPin,
    keys: sim.player.keys,
    hasDoubleJump: sim.player.hasDoubleJump,
    hasShield: sim.player.hasShield,
    onOffState: sim.onOffState,
    checkpointActive: Boolean(sim.checkpoint),
    boss,
  };
}
