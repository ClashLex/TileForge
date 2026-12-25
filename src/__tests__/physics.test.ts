import { describe, expect, it } from "vitest";
import {
  DEFAULT_PLAYER_CONFIG,
  createEmptyLayer,
  createEntity,
} from "@/engine/catalog";
import {
  createSimWorld,
  getPlayHudSnapshot,
  predictJumpArc,
  stepSim,
} from "@/engine/physics";
import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  FIXED_DT,
  TileCode,
  type LevelDocV1,
  type SimEvent,
  type SimInput,
} from "@/engine/types";
import {
  isAudioMuted,
  playEraseNote,
  playModeSwitch,
  playPaintNote,
  playSimEvent,
  playUndoNote,
  setAudioMuted,
  setBgmBiome,
  setBgmMode,
  startBgm,
  stopBgm,
  unlockAudio,
} from "@/engine/audio";

const IDLE: SimInput = {
  left: false,
  right: false,
  up: false,
  down: false,
  jumpHeld: false,
  jumpPressed: false,
  dashPressed: false,
  shootPressed: false,
};

function makeLevel(
  mutator?: (play: number[], level: LevelDocV1) => void,
  cols = DEFAULT_COLS,
  rows = DEFAULT_ROWS
): LevelDocV1 {
  const play = createEmptyLayer(cols, rows);
  const level: LevelDocV1 = {
    v: 1,
    id: "test_level",
    title: "Test Level",
    biome: "citadel",
    cols,
    rows,
    winCondition: "portal",
    seed: 12345,
    player: { ...DEFAULT_PLAYER_CONFIG },
    layers: {
      bg: createEmptyLayer(cols, rows),
      play,
      fg: createEmptyLayer(cols, rows),
    },
    entities: [],
    updatedAt: 0,
  };
  mutator?.(play, level);
  return level;
}

function setTile(
  play: number[],
  cols: number,
  x: number,
  y: number,
  code: number
): void {
  play[y * cols + x] = code;
}

function fillRow(
  play: number[],
  cols: number,
  y: number,
  x0: number,
  x1: number,
  code: number
): void {
  for (let x = x0; x <= x1; x++) {
    setTile(play, cols, x, y, code);
  }
}

describe("physics simulation", () => {
  it("is strictly deterministic and does not mutate the source level", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 25, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      setTile(play, doc.cols, 3, 14, TileCode.COIN);
      doc.entities.push(createEntity("slime", 10, 14.28, { id: "s1" }));
    });
    const playSnapshot = level.layers.play.slice();

    const run = () => {
      const sim = createSimWorld(level);
      const events: SimEvent[] = [];
      for (let t = 0; t < 180; t++) {
        const input: SimInput = {
          ...IDLE,
          right: t < 120,
          jumpPressed: t === 15 || t === 75,
          jumpHeld: (t >= 15 && t < 35) || (t >= 75 && t < 95),
          dashPressed: t === 50,
          shootPressed: t === 60,
        };
        events.push(...stepSim(sim, input, FIXED_DT));
      }
      return { sim, events };
    };

    const a = run();
    const b = run();

    expect(level.layers.play).toEqual(playSnapshot);
    expect(a.sim.player.x).toBe(b.sim.player.x);
    expect(a.sim.player.y).toBe(b.sim.player.y);
    expect(a.sim.player.score).toBe(b.sim.player.score);
    expect(a.sim.gemsGot).toBe(1);
    expect(a.sim.rngState).toBe(b.sim.rngState);
    expect(a.sim.ghostTrail).toEqual(b.sim.ghostTrail);
    expect(a.events).toEqual(b.events);
  });

  it("supports coyote time 4 ticks after walking off a ledge", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 12, 0, 4, TileCode.STONE);
      setTile(play, doc.cols, 4, 11, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);
    sim.player.x = 4.95; // barely on edge of tile 4
    sim.player.onGround = true;

    let airborneTicks = 0;
    let walkedOff = false;
    let jumped = false;

    for (let t = 0; t < 30; t++) {
      const pressJump = walkedOff && airborneTicks === 4;
      const evs = stepSim(
        sim,
        {
          ...IDLE,
          right: !walkedOff,
          jumpPressed: pressJump,
          jumpHeld: pressJump,
        },
        FIXED_DT
      );
      if (evs.some((e) => e.type === "jump")) {
        jumped = true;
        break;
      }
      if (!sim.player.onGround) {
        walkedOff = true;
        airborneTicks++;
      }
    }

    expect(walkedOff).toBe(true);
    expect(jumped).toBe(true);
    expect(sim.player.vy).toBeLessThan(0);
  });

  it("supports jump buffering 4 ticks before landing", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 10, TileCode.STONE);
      setTile(play, doc.cols, 4, 13, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);
    sim.player.x = 4.1;
    sim.player.y = 13.0;
    sim.player.vy = 2.0;
    sim.player.onGround = false;
    sim.player.coyoteTimer = 0;

    // Measure exact ticks until landing without pressing jump
    const probe = createSimWorld(level);
    probe.player.x = 4.1;
    probe.player.y = 13.0;
    probe.player.vy = 2.0;
    probe.player.onGround = false;
    probe.player.coyoteTimer = 0;

    let ticksToLand = 0;
    while (!probe.player.onGround && ticksToLand < 60) {
      stepSim(probe, IDLE, FIXED_DT);
      ticksToLand++;
    }
    expect(ticksToLand).toBeGreaterThanOrEqual(6);

    let pressedOnce = false;
    let jumped = false;
    for (let t = 1; t <= ticksToLand; t++) {
      const press = t === ticksToLand - 4;
      if (press) pressedOnce = true;
      const evs = stepSim(
        sim,
        { ...IDLE, jumpPressed: press, jumpHeld: t >= ticksToLand - 4 },
        FIXED_DT
      );
      if (evs.some((e) => e.type === "jump")) jumped = true;
    }

    expect(pressedOnce).toBe(true);
    expect(jumped).toBe(true);
    expect(sim.player.vy).toBeLessThan(0);
  });

  it("slides significantly further on ICE than on STONE", () => {
    const measureSlide = (floorCode: number): number => {
      const level = makeLevel((play, doc) => {
        fillRow(play, doc.cols, 15, 0, 31, floorCode);
        setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      });
      const sim = createSimWorld(level);
      // Accelerate right for 35 ticks
      for (let t = 0; t < 35; t++) {
        stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
      }
      const releaseX = sim.player.x;
      // Release and coast for 90 ticks
      for (let t = 0; t < 90; t++) {
        stepSim(sim, IDLE, FIXED_DT);
      }
      return sim.player.x - releaseX;
    };

    const stoneSlide = measureSlide(TileCode.STONE);
    const iceSlide = measureSlide(TileCode.ICE);

    expect(iceSlide).toBeGreaterThan(stoneSlide * 3);
  });

  it("handles one-way platforms (pass up, land from above, drop with down+jump)", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 12, TileCode.STONE);
      fillRow(play, doc.cols, 12, 3, 7, TileCode.ONEWAY);
      setTile(play, doc.cols, 5, 14, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);

    // Jump up through the one-way ledge from below
    let minY = sim.player.y;
    for (let t = 0; t < 45; t++) {
      stepSim(sim, { ...IDLE, jumpPressed: t === 0, jumpHeld: t < 20 }, FIXED_DT);
      minY = Math.min(minY, sim.player.y);
      if (t > 20 && sim.player.onGround) break;
    }

    expect(minY).toBeLessThan(12 - sim.player.h);
    expect(sim.player.onGround).toBe(true);
    expect(sim.player.standingTileCode).toBe(TileCode.ONEWAY);
    expect(sim.player.y).toBeCloseTo(12 - sim.player.h, 3);

    // Drop through with down + jumpPressed
    stepSim(sim, { ...IDLE, down: true, jumpPressed: true }, FIXED_DT);
    for (let t = 0; t < 20; t++) {
      stepSim(sim, { ...IDLE, down: true }, FIXED_DT);
    }

    expect(sim.player.y).toBeGreaterThan(12.2);
  });

  it("runs the full crumble block lifecycle (shake -> fall/hidden -> respawn)", () => {
    const level = makeLevel((play, doc) => {
      setTile(play, doc.cols, 5, 15, TileCode.CRUMBLE);
      fillRow(play, doc.cols, 17, 0, 10, TileCode.STONE);
      setTile(play, doc.cols, 5, 14, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);
    const crumbleIdx = 15 * level.cols + 5;

    const allEvents: SimEvent[] = [];
    let sawHidden = false;
    let sawShake = false;
    let sawFall = false;
    let sawRespawn = false;

    for (let t = 0; t < 260; t++) {
      const evs = stepSim(sim, IDLE, FIXED_DT);
      allEvents.push(...evs);
      if (evs.some((e) => e.type === "crumble_shake")) sawShake = true;
      if (evs.some((e) => e.type === "crumble_fall")) sawFall = true;
      if (evs.some((e) => e.type === "crumble_respawn")) sawRespawn = true;
      if (sim.hiddenTiles.has(crumbleIdx)) sawHidden = true;
    }

    expect(sawShake).toBe(true);
    expect(sawFall).toBe(true);
    expect(sawHidden).toBe(true);
    expect(sawRespawn).toBe(true);
    expect(sim.hiddenTiles.has(crumbleIdx)).toBe(false);
    expect(sim.crumbling.has(crumbleIdx)).toBe(false);
  });

  it("applies head-bonk corner correction and preserves upward velocity", () => {
    const level = makeLevel((play, doc) => {
      setTile(play, doc.cols, 5, 10, TileCode.STONE);
      setTile(play, doc.cols, 5, 14, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);
    // Player spans x = [5.85, 6.50], overlapping left ceiling tile 5 by 0.15 (<= 0.22)
    sim.player.x = 5.85;
    sim.player.y = 11.02;
    sim.player.onGround = false;
    sim.player.vy = -12;

    stepSim(sim, { ...IDLE, jumpHeld: true }, FIXED_DT);

    expect(sim.player.x).toBeCloseTo(6.0, 4);
    expect(sim.player.vy).toBeLessThan(-9);
  });

  it("handles Mario-style stomp bounce and crate break by player shot", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      setTile(play, doc.cols, 12, 14, TileCode.CRATE);
      doc.entities.push(
        createEntity("slime", 6, 14.28, { id: "stomp_slime", hp: 2 })
      );
    });
    const sim = createSimWorld(level);

    // Position player right above slime, falling downward
    sim.player.x = 6.0;
    sim.player.y = 13.35;
    sim.player.vy = 5.0;
    sim.player.onGround = false;

    let stomped = false;
    for (let t = 0; t < 10; t++) {
      const evs = stepSim(sim, IDLE, FIXED_DT);
      if (evs.some((e) => e.type === "stomp" && e.killed)) {
        stomped = true;
        break;
      }
    }

    expect(stomped).toBe(true);
    expect(sim.player.vy).toBeLessThan(0);
    expect(sim.hostilesDefeated).toBe(1);
    expect(sim.player.score).toBe(150);

    // Let hitstop clear, then shoot right toward crate at (12, 14)
    sim.hitstopTicks = 0;
    sim.player.x = 8.0;
    sim.player.y = 14.2;
    sim.player.facing = 1;
    sim.player.onGround = true;
    sim.player.vy = 0;

    let crateBroken = false;
    for (let t = 0; t < 40; t++) {
      const evs = stepSim(sim, { ...IDLE, shootPressed: t === 0 }, FIXED_DT);
      if (evs.some((e) => e.type === "crate_break")) {
        crateBroken = true;
        break;
      }
    }

    const crateIdx = 14 * level.cols + 12;
    expect(crateBroken).toBe(true);
    expect(sim.hiddenTiles.has(crateIdx)).toBe(true);
  });

  it("predicts a valid parabolic jump arc without mutating the level", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
    });
    const arc = predictJumpArc(level, 2, 14);

    expect(arc.length).toBeGreaterThan(10);
    expect(arc.length).toBeLessThanOrEqual(61);
    const startY = arc[0].y;
    const minY = Math.min(...arc.map((p) => p.y));
    const endX = arc[arc.length - 1].x;

    expect(minY).toBeLessThan(startY - 2.0);
    expect(endX).toBeGreaterThan(arc[0].x + 2.0);
    for (const pt of arc) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }

    const sim = createSimWorld(level, { x: 4, y: 14 });
    const hud = getPlayHudSnapshot(sim);
    expect(hud.usingTestPin).toBe(true);
    expect(hud.hp).toBe(level.player.maxHp);
  });

  it("keeps audio helpers completely SSR-safe in Node", () => {
    expect(() => {
      setAudioMuted(true);
      expect(isAudioMuted()).toBe(true);
      setAudioMuted(false);
      expect(isAudioMuted()).toBe(false);
      unlockAudio();
      playSimEvent({ type: "jump", x: 1, y: 2 });
      playSimEvent({ type: "victory", x: 1, y: 2 });
      playPaintNote("stone", 10, 18, "citadel", 1);
      playEraseNote();
      playUndoNote();
      playModeSwitch(true);
      startBgm("citadel", "build");
      setBgmMode("play");
      setBgmBiome("magma");
      setAudioMuted(true);
      setAudioMuted(false);
      stopBgm();
    }).not.toThrow();
  });
});
