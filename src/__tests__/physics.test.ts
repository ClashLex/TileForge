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
import { GamepadPoller } from "@/engine/gamepad";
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
      playSimEvent({ type: "jump", x: 1, y: 2, doubleJump: true });
      playSimEvent({ type: "victory", x: 1, y: 2 });
      playSimEvent({ type: "switch_toggle", gx: 2, gy: 3, onOffState: false });
      playSimEvent({ type: "checkpoint", gx: 4, gy: 5 });
      playSimEvent({ type: "key_pickup", x: 3, y: 4 });
      playSimEvent({ type: "door_unlock", gx: 6, gy: 7 });
      playSimEvent({ type: "powerup", x: 2, y: 2, kind: "boots" });
      playSimEvent({ type: "powerup", x: 2, y: 2, kind: "shield" });
      playSimEvent({ type: "shield_break", x: 2, y: 2 });
      playSimEvent({ type: "boss_enrage", x: 8, y: 8 });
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

  it("toggles Red/Blue Phase block solidity when ON/OFF switch is flipped", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      // Switch above player for head-bonk, plus another switch to shoot
      setTile(play, doc.cols, 2, 12, TileCode.SWITCH_ONOFF);
      // Red phase wall at x=5, Blue phase wall at x=8
      setTile(play, doc.cols, 5, 14, TileCode.PHASE_RED);
      setTile(play, doc.cols, 8, 14, TileCode.PHASE_BLUE);
    });
    const sim = createSimWorld(level);

    // Initially onOffState is true: RED is solid, BLUE is passable
    expect(sim.onOffState).toBe(true);
    sim.player.x = 4.2;
    sim.player.y = 14.2;
    for (let t = 0; t < 20; t++) {
      stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
    }
    expect(sim.player.x + sim.player.w).toBeLessThanOrEqual(5.001);

    // Move under switch at (2, 12) and head-bonk it
    sim.player.x = 2.15;
    sim.player.y = 13.05;
    sim.player.vx = 0;
    sim.player.vy = -12;
    sim.player.onGround = false;
    let toggled = false;
    for (let t = 0; t < 5; t++) {
      const evs = stepSim(sim, { ...IDLE, jumpHeld: true }, FIXED_DT);
      if (evs.some((e) => e.type === "switch_toggle" && !e.onOffState)) {
        toggled = true;
        break;
      }
    }
    expect(toggled).toBe(true);
    expect(sim.onOffState).toBe(false);

    // Now RED at x=5 is passable, and BLUE at x=8 is solid!
    sim.player.x = 4.2;
    sim.player.y = 14.2;
    sim.player.vy = 0;
    sim.player.onGround = true;
    for (let t = 0; t < 45; t++) {
      stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
    }
    expect(sim.player.x).toBeGreaterThan(5.5);
    expect(sim.player.x + sim.player.w).toBeLessThanOrEqual(8.001);

    // Wait out cooldown and shoot a switch at (10, 12) to flip back ON
    sim.map[14 * level.cols + 10] = TileCode.SWITCH_ONOFF;
    sim.switchCooldown = 0;
    sim.player.x = 6.0;
    sim.player.y = 14.2;
    sim.player.facing = 1;
    // Clear BLUE at x=8 so shot reaches switch at x=10
    sim.map[14 * level.cols + 8] = TileCode.EMPTY;
    let shotToggled = false;
    for (let t = 0; t < 35; t++) {
      const evs = stepSim(sim, { ...IDLE, shootPressed: t === 0 }, FIXED_DT);
      if (evs.some((e) => e.type === "switch_toggle" && e.onOffState)) {
        shotToggled = true;
        break;
      }
    }
    expect(shotToggled).toBe(true);
    expect(sim.onOffState).toBe(true);
  });

  it("carries player on conveyor belts and reverses direction when ON/OFF flips", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.CONVEYOR_R);
      setTile(play, doc.cols, 8, 14, TileCode.SPAWN);
    });
    const sim = createSimWorld(level);
    const startX = sim.player.x;

    // Idle on CONVEYOR_R with onOffState = true -> moves right
    for (let t = 0; t < 30; t++) {
      stepSim(sim, IDLE, FIXED_DT);
    }
    const afterRightX = sim.player.x;
    expect(afterRightX).toBeGreaterThan(startX + 1.2);

    // Flip ON/OFF -> conveyor reverses and pushes left
    sim.onOffState = false;
    for (let t = 0; t < 30; t++) {
      stepSim(sim, IDLE, FIXED_DT);
    }
    expect(sim.player.x).toBeLessThan(afterRightX - 1.2);
  });

  it("grants Air Boots double-jump and Energy Shield 1-hit absorption on Spike contact", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      setTile(play, doc.cols, 3, 14, TileCode.POWER_BOOTS);
      setTile(play, doc.cols, 4, 14, TileCode.POWER_SHIELD);
      setTile(play, doc.cols, 7, 14, TileCode.SPIKE);
    });
    const sim = createSimWorld(level);

    // Walk right to pick up Boots and Shield
    let gotBoots = false;
    let gotShield = false;
    for (let t = 0; t < 35; t++) {
      const evs = stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
      if (evs.some((e) => e.type === "powerup" && e.kind === "boots")) {
        gotBoots = true;
      }
      if (evs.some((e) => e.type === "powerup" && e.kind === "shield")) {
        gotShield = true;
      }
    }
    expect(gotBoots).toBe(true);
    expect(gotShield).toBe(true);
    expect(sim.player.hasDoubleJump).toBe(true);
    expect(sim.player.hasShield).toBe(true);

    // Jump once, wait until coyote expires in mid-air, then double-jump
    stepSim(sim, { ...IDLE, jumpPressed: true, jumpHeld: true }, FIXED_DT);
    for (let t = 0; t < 12; t++) {
      stepSim(sim, { ...IDLE, jumpHeld: true }, FIXED_DT);
    }
    const doubleJumpEvs = stepSim(
      sim,
      { ...IDLE, jumpPressed: true, jumpHeld: true },
      FIXED_DT
    );
    expect(
      doubleJumpEvs.some((e) => e.type === "jump" && e.doubleJump === true)
    ).toBe(true);
    expect(sim.player.airJumpsLeft).toBe(0);

    // Overlap spike at (7, 14) with Shield active -> shield absorbs hit, HP intact
    const hpBefore = sim.player.hp;
    sim.player.x = 7.1;
    sim.player.y = 14.1;
    sim.player.vy = 0;
    sim.player.invulnTimer = 0;
    const spikeEvs1 = stepSim(sim, IDLE, FIXED_DT);
    expect(spikeEvs1.some((e) => e.type === "shield_break")).toBe(true);
    expect(sim.player.hasShield).toBe(false);
    expect(sim.player.hp).toBe(hpBefore);
    expect(sim.player.vy).toBeLessThan(-8);

    // Overlap spike again after invuln expires -> takes 1 HP damage
    sim.hitstopTicks = 0;
    sim.player.invulnTimer = 0;
    sim.player.x = 7.1;
    sim.player.y = 14.1;
    sim.player.vy = 0;
    const spikeEvs2 = stepSim(sim, IDLE, FIXED_DT);
    expect(spikeEvs2.some((e) => e.type === "hurt")).toBe(true);
    expect(sim.player.hp).toBe(hpBefore - 1);
  });

  it("unlocks a 2-tile Key Gate with a Golden Key and opens a wired Key Gate via Pressure Plate", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      setTile(play, doc.cols, 3, 14, TileCode.KEY);
      // 2-tile tall key gate at x=5, y=13..14
      setTile(play, doc.cols, 5, 13, TileCode.LOCK_DOOR);
      setTile(play, doc.cols, 5, 14, TileCode.LOCK_DOOR);
      // Pressure plate at (8, 14) wired to Key Gate at (11, 14)
      setTile(play, doc.cols, 8, 14, TileCode.PLATE);
      setTile(play, doc.cols, 11, 14, TileCode.LOCK_DOOR);
      doc.wires = [
        {
          id: "w_plate_door",
          from: { x: 8, y: 14 },
          to: { x: 11, y: 14 },
          color: "teal",
        },
      ];
    });
    const sim = createSimWorld(level);

    // Walk right: collect key at x=3 and unlock 2-tile gate at x=5
    let pickedKey = false;
    let unlockedDoor = false;
    for (let t = 0; t < 45; t++) {
      const evs = stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
      if (evs.some((e) => e.type === "key_pickup")) pickedKey = true;
      if (evs.some((e) => e.type === "door_unlock")) unlockedDoor = true;
    }
    expect(pickedKey).toBe(true);
    expect(unlockedDoor).toBe(true);
    expect(sim.player.keys).toBe(0);
    expect(sim.hiddenTiles.has(14 * level.cols + 5)).toBe(true);
    expect(sim.hiddenTiles.has(13 * level.cols + 5)).toBe(true);
    expect(sim.player.x).toBeGreaterThan(5.5);

    // Stand on Pressure Plate at (8, 14) -> energizes wire & opens gate at (11, 14)
    sim.player.x = 8.15;
    sim.player.y = 14.2;
    stepSim(sim, IDLE, FIXED_DT);
    expect(sim.pressedPlates.has(14 * level.cols + 8)).toBe(true);
    expect(sim.activeWireIds.has("w_plate_door")).toBe(true);
    expect(sim.poweredCells.has(14 * level.cols + 11)).toBe(true);

    // Place a slime on the plate so it stays held while player walks through x=11
    sim.entities.push({
      ...createSimWorld(
        makeLevel((p, d) => {
          d.entities.push(createEntity("slime", 8.1, 14.28, { id: "plate_slime" }));
        })
      ).entities[0],
    });
    sim.player.x = 10.2;
    sim.player.y = 14.2;
    for (let t = 0; t < 25; t++) {
      stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
    }
    expect(sim.player.x).toBeGreaterThan(11.3);
  });

  it("glides rail-riding entities smoothly along connected RAIL tiles", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      fillRow(play, doc.cols, 10, 6, 10, TileCode.RAIL);
      doc.entities.push(
        createEntity("drone", 6.14, 10.14, { id: "rail_drone", speed: 4.0 })
      );
    });
    const sim = createSimWorld(level);
    const drone = sim.entities[0];
    expect(drone.railPath).not.toBeNull();
    expect(drone.railPath!.length).toBe(5);

    const startX = drone.x;
    let maxX = startX;
    let bounced = false;
    for (let t = 0; t < 90; t++) {
      stepSim(sim, IDLE, FIXED_DT);
      maxX = Math.max(maxX, drone.x);
      if (drone.railDir === -1) bounced = true;
    }

    expect(maxX).toBeGreaterThan(startX + 3.0);
    expect(bounced).toBe(true);
    // Stays vertically centered on rail row y=10
    expect(drone.y + drone.h * 0.5).toBeCloseTo(10.5, 2);
  });

  it("handles Boss enrage at <= 50% HP, Boss HUD info, drop, and Checkpoint revive", () => {
    const level = makeLevel((play, doc) => {
      fillRow(play, doc.cols, 15, 0, 20, TileCode.STONE);
      setTile(play, doc.cols, 2, 14, TileCode.SPAWN);
      setTile(play, doc.cols, 4, 14, TileCode.CHECKPOINT);
      doc.entities.push({
        ...createEntity("golem", 10, 13.6, {
          id: "boss_golem",
          hp: 6,
        }),
        isBoss: true,
        drop: "key",
      });
    });
    const sim = createSimWorld(level);
    const boss = sim.entities[0];
    expect(boss.isBoss).toBe(true);
    expect(boss.maxHp).toBe(6);
    expect(boss.w).toBeCloseTo(boss.cfg.size * 1.4, 4);

    let hud = getPlayHudSnapshot(sim);
    expect(hud.boss).toEqual({
      name: "GOLEM BOSS",
      hp: 6,
      maxHp: 6,
      enraged: false,
    });
    expect(hud.checkpointActive).toBe(false);

    // Activate checkpoint at (4, 14) with 3 HP -> heals to 4 HP
    sim.player.hp = 3;
    sim.player.x = 4.15;
    sim.player.y = 14.2;
    const cpEvs = stepSim(sim, IDLE, FIXED_DT);
    expect(cpEvs.some((e) => e.type === "checkpoint")).toBe(true);
    expect(sim.checkpoint).toEqual({ x: 4, y: 14 });
    expect(sim.player.hp).toBe(4);
    expect(getPlayHudSnapshot(sim).checkpointActive).toBe(true);

    // Shoot boss 3 times (6 -> 3 HP <= 50%) to trigger enrage
    sim.player.x = 7.0;
    sim.player.y = 14.2;
    sim.player.facing = 1;
    let enragedEvent = false;
    for (let shot = 0; shot < 3; shot++) {
      sim.player.shootCooldown = 0;
      for (let t = 0; t < 25; t++) {
        sim.hitstopTicks = 0;
        const evs = stepSim(sim, { ...IDLE, shootPressed: t === 0 }, FIXED_DT);
        if (evs.some((e) => e.type === "boss_enrage")) enragedEvent = true;
        if (boss.hp === 6 - (shot + 1)) break;
      }
    }
    expect(enragedEvent).toBe(true);
    expect(boss.enraged).toBe(true);
    hud = getPlayHudSnapshot(sim);
    expect(hud.boss?.enraged).toBe(true);
    expect(hud.boss?.hp).toBe(3);

    // Defeat boss -> drops key
    let droppedKey = false;
    for (let shot = 0; shot < 4; shot++) {
      sim.player.shootCooldown = 0;
      for (let t = 0; t < 25; t++) {
        sim.hitstopTicks = 0;
        const evs = stepSim(sim, { ...IDLE, shootPressed: t === 0 }, FIXED_DT);
        if (evs.some((e) => e.type === "key_pickup")) droppedKey = true;
        if (!boss.alive) break;
      }
      if (!boss.alive) break;
    }
    expect(boss.alive).toBe(false);
    expect(droppedKey).toBe(true);
    expect(sim.player.keys).toBe(1);
    expect(getPlayHudSnapshot(sim).boss).toBeNull();

    // Lethal fall revives player at checkpoint once, second lethal fall ends in defeat
    sim.hitstopTicks = 0;
    sim.player.y = sim.rows + 5;
    const reviveEvs = stepSim(sim, IDLE, FIXED_DT);
    expect(sim.ended).toBe(false);
    expect(sim.checkpointReviveUsed).toBe(true);
    expect(sim.player.hp).toBe(sim.player.maxHp);
    expect(sim.player.x).toBeCloseTo(4.175, 3);
    expect(reviveEvs.some((e) => e.type === "checkpoint")).toBe(true);
    expect(reviveEvs.some((e) => e.type === "heal")).toBe(true);

    sim.player.y = sim.rows + 5;
    const defeatEvs = stepSim(sim, IDLE, FIXED_DT);
    expect(sim.ended).toBe(true);
    expect(sim.won).toBe(false);
    expect(defeatEvs.some((e) => e.type === "defeat")).toBe(true);
  });
});

describe("Phase 3: Ghost trail timestamps & GamepadPoller", () => {
  it("records finite t and facing on ghostTrail samples and appends a final sample on victory", () => {
    const level = makeLevel((play, lvl) => {
      lvl.winCondition = "portal";
      for (let x = 0; x < 16; x++) {
        setTile(play, lvl.cols, x, 15, TileCode.STONE);
      }
      setTile(play, lvl.cols, 2, 14, TileCode.SPAWN);
      setTile(play, lvl.cols, 6, 14, TileCode.PORTAL);
    });

    const sim = createSimWorld(level);

    // Run left briefly to verify facing = -1 is recorded on a sample tick
    for (let i = 0; i < 4; i++) {
      stepSim(sim, { ...IDLE, left: true }, FIXED_DT);
    }
    expect(sim.ghostTrail.length).toBeGreaterThanOrEqual(1);
    expect(sim.ghostTrail[0].facing).toBe(-1);
    expect(Number.isFinite(sim.ghostTrail[0].t)).toBe(true);

    // Step forward right toward portal; verify every sample has finite t & valid facing
    for (let i = 0; i < 8; i++) {
      stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
    }
    const beforeVictoryCount = sim.ghostTrail.length;

    // Place player just before portal on a non-multiple-of-4 tick so only the victory branch pushes
    while (sim.tick % 4 === 3) {
      stepSim(sim, IDLE, FIXED_DT);
    }
    const countRightBeforeWin = sim.ghostTrail.length;
    sim.player.x = 6.0;
    sim.player.y = 14.1;
    const winEvs = stepSim(sim, { ...IDLE, right: true }, FIXED_DT);
    expect(sim.tick % 4).not.toBe(0);
    expect(sim.ended).toBe(true);
    expect(sim.won).toBe(true);
    expect(winEvs.some((e) => e.type === "victory")).toBe(true);
    expect(sim.ghostTrail.length).toBe(countRightBeforeWin + 1);
    expect(sim.ghostTrail.length).toBeGreaterThan(beforeVictoryCount);

    for (const s of sim.ghostTrail) {
      expect(typeof s.t).toBe("number");
      expect(Number.isFinite(s.t)).toBe(true);
      expect(s.facing === 1 || s.facing === -1).toBe(true);
    }

    const last = sim.ghostTrail[sim.ghostTrail.length - 1];
    expect(last.t).toBe(Number(sim.elapsedSec.toFixed(3)));
    expect(last.x).toBeCloseTo(sim.player.x + sim.player.w * 0.5, 5);
    expect(last.y).toBeCloseTo(sim.player.y + sim.player.h * 0.5, 5);
    expect(last.facing).toBe(sim.player.facing);
  });

  it("returns disconnected sample when navigator.getGamepads is absent", () => {
    const nav = globalThis.navigator;
    const originalDescriptor = Object.getOwnPropertyDescriptor(nav, "getGamepads");
    Object.defineProperty(nav, "getGamepads", {
      value: undefined,
      configurable: true,
    });
    try {
      const poller = new GamepadPoller();
      expect(poller.poll()).toEqual({
        left: false,
        right: false,
        up: false,
        down: false,
        jumpHeld: false,
        jumpPressed: false,
        dashPressed: false,
        shootPressed: false,
        restartPressed: false,
        connected: false,
      });
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(nav, "getGamepads", originalDescriptor);
      } else {
        delete (nav as { getGamepads?: unknown }).getGamepads;
      }
    }
  });

  it("edge-triggers action buttons, honors 0.28 stick deadzone, and clears edges on reset", () => {
    const nav = globalThis.navigator;
    const originalDescriptor = Object.getOwnPropertyDescriptor(nav, "getGamepads");

    const makePad = (
      axes: number[],
      buttons: Array<{ pressed?: boolean; value?: number }>
    ): Gamepad => {
      const fullButtons = Array.from({ length: 16 }, (_, idx) => {
        const b = buttons[idx];
        const pressed = Boolean(b?.pressed);
        const value = b?.value ?? (pressed ? 1 : 0);
        return { pressed, touched: pressed || value > 0, value };
      });
      return {
        connected: true,
        axes,
        buttons: fullButtons,
      } as unknown as Gamepad;
    };

    let currentPads: Array<Gamepad | null> = [null];
    Object.defineProperty(nav, "getGamepads", {
      value: () => currentPads,
      configurable: true,
    });

    try {
      const poller = new GamepadPoller();

      // Within deadzone (<= 0.28)
      currentPads = [makePad([0.28, -0.28], [])];
      let s = poller.poll();
      expect(s.connected).toBe(true);
      expect(s.left).toBe(false);
      expect(s.right).toBe(false);
      expect(s.up).toBe(false);
      expect(s.down).toBe(false);

      // Outside deadzone (> 0.28)
      currentPads = [makePad([0.29, -0.5], [])];
      s = poller.poll();
      expect(s.right).toBe(true);
      expect(s.up).toBe(true);
      expect(s.left).toBe(false);
      expect(s.down).toBe(false);

      // D-pad buttons 12..15
      const dpadButtons: Array<{ pressed?: boolean; value?: number }> = [];
      dpadButtons[13] = { pressed: true };
      dpadButtons[14] = { pressed: true };
      currentPads = [makePad([0, 0], dpadButtons)];
      s = poller.poll();
      expect(s.down).toBe(true);
      expect(s.left).toBe(true);

      // Press jump (0), shoot (1), analog dash trigger (6 value=0.6, pressed=false), restart (8)
      const actionButtons: Array<{ pressed?: boolean; value?: number }> = [];
      actionButtons[0] = { pressed: true };
      actionButtons[1] = { pressed: true };
      actionButtons[6] = { pressed: false, value: 0.6 };
      actionButtons[8] = { pressed: true };
      currentPads = [makePad([0, 0], actionButtons)];
      s = poller.poll();
      expect(s.jumpHeld).toBe(true);
      expect(s.jumpPressed).toBe(true);
      expect(s.shootPressed).toBe(true);
      expect(s.dashPressed).toBe(true);
      expect(s.restartPressed).toBe(true);

      // Held on next frame: edge flags clear, jumpHeld remains true
      s = poller.poll();
      expect(s.jumpHeld).toBe(true);
      expect(s.jumpPressed).toBe(false);
      expect(s.shootPressed).toBe(false);
      expect(s.dashPressed).toBe(false);
      expect(s.restartPressed).toBe(false);

      // Reset clears edge state so held buttons fire edge again
      poller.reset();
      s = poller.poll();
      expect(s.jumpPressed).toBe(true);
      expect(s.shootPressed).toBe(true);
      expect(s.dashPressed).toBe(true);
      expect(s.restartPressed).toBe(true);

      // Disconnect returns clean empty sample
      currentPads = [];
      s = poller.poll();
      expect(s.connected).toBe(false);
      expect(s.jumpHeld).toBe(false);
      expect(s.jumpPressed).toBe(false);
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(nav, "getGamepads", originalDescriptor);
      } else {
        delete (nav as { getGamepads?: unknown }).getGamepads;
      }
    }
  });
});
