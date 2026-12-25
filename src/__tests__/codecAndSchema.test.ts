import { describe, expect, it } from "vitest";
import { STARTER_WORLDS, cloneLevelDoc, createEntity } from "@/engine/catalog";
import {
  computeLevelFingerprint,
  decodeLevelFromHash,
  decodeRleLayer,
  encodeLevelToHash,
  encodeRleLayer,
} from "@/engine/codec";
import { parseAndMigrateLevel } from "@/engine/schema";
import {
  TILE_PX,
  TileCode,
  type CustomVoxelSprite,
  type LevelDocV1,
} from "@/engine/types";
import {
  CommandHistory,
  EntityListCommand,
  FullLevelCommand,
} from "@/store/commands";
import { useEditorStore } from "@/store/editorStore";
import * as storage from "@/store/storage";

describe("codec RLE and URL hash serialization", () => {
  it("round-trips RLE layers accurately", () => {
    const sample = [0, 0, 0, 1, 1, 2, 0, 0, 13, 13, 13, 13];
    const encoded = encodeRleLayer(sample);
    expect(encoded).toEqual([0, 3, 1, 2, 2, 1, 0, 2, 13, 4]);
    expect(decodeRleLayer(encoded, sample.length)).toEqual(sample);
  });

  it("round-trips all 5 starter worlds with exact layers, entities, biome, wires, and metadata", () => {
    expect(STARTER_WORLDS.length).toBeGreaterThanOrEqual(5);
    for (const starter of STARTER_WORLDS) {
      const original = starter.build();
      const hash = encodeLevelToHash(original);
      expect(hash.startsWith("v1=")).toBe(true);

      const decoded = decodeLevelFromHash(`#${hash}`);
      expect(decoded).not.toBeNull();
      expect(decoded).toEqual(original);
    }
  });

  it("round-trips Clockwork Citadel (wires, boss, drop, rails, ON/OFF gizmos) under 1600 chars", () => {
    const clockwork = cloneLevelDoc(
      STARTER_WORLDS.find((s) => s.name === "Clockwork Citadel")!.build()
    );
    // Explicitly ensure boss & drop flags are present on the arena golem
    const boss = clockwork.entities.find((e) => e.id === "clk_boss_golem");
    expect(boss).toBeDefined();
    if (boss) {
      boss.isBoss = true;
      boss.drop = "key";
    }

    const hash = encodeLevelToHash(clockwork);
    expect(hash.startsWith("v1=")).toBe(true);
    expect(hash.length).toBeLessThan(1600);

    const decoded = decodeLevelFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded).toEqual(clockwork);
    expect(decoded?.wires).toHaveLength(2);
    const decodedBoss = decoded?.entities.find((e) => e.id === "clk_boss_golem");
    expect(decodedBoss?.isBoss).toBe(true);
    expect(decodedBoss?.drop).toBe("key");
    expect(decoded?.layers.play).toContain(TileCode.SWITCH_ONOFF);
    expect(decoded?.layers.play).toContain(TileCode.PHASE_RED);
    expect(decoded?.layers.play).toContain(TileCode.PHASE_BLUE);
    expect(decoded?.layers.play).toContain(TileCode.RAIL);
    expect(decoded?.layers.play).toContain(TileCode.PLATE);
  });

  it("round-trips custom 8x8x8 customSprites with exact voxel fidelity", () => {
    const level = cloneLevelDoc(STARTER_WORLDS[0].build());
    const voxels = new Array<number>(512).fill(0);
    for (let y = 0; y < 8; y++) {
      for (let z = 0; z < 8; z++) {
        for (let x = 0; x < 8; x++) {
          if (x === 0 || x === 7 || y === 0 || y === 7) {
            voxels[y * 64 + z * 8 + x] = 1;
          } else if (x === 3 && y === 4 && z === 7) {
            voxels[y * 64 + z * 8 + x] = 2;
          }
        }
      }
    }
    const playerSprite: CustomVoxelSprite = {
      size: 8,
      palette: ["#f59e0b", "#38bdf8", "#f8fafc"],
      voxels,
    };
    level.customSprites = { player: playerSprite };

    const hash = encodeLevelToHash(level);
    const decoded = decodeLevelFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.customSprites?.player).toEqual(playerSprite);
    expect(decoded?.customSprites?.player?.voxels).toHaveLength(512);
    expect(decoded?.customSprites?.player?.voxels[4 * 64 + 7 * 8 + 3]).toBe(2);
  });

  it("round-trips customized player settings and customized entity behaviors", () => {
    const custom: LevelDocV1 = cloneLevelDoc(STARTER_WORLDS[0].build());
    custom.updatedAt = 1735000000000;
    custom.player.canShoot = false;
    custom.player.jumpHeight = 4.25;
    custom.entities.push(
      createEntity("slime", 8.5, 13.28, {
        id: "custom_slime",
        color: "#A855F7",
        speed: 4.5,
        hp: 7,
        size: 0.9,
        behaviors: [
          { trigger: "player_near", action: "flee", param: 1.5, enabled: true },
          { trigger: "every_2s", action: "burst_fx", param: 0.5, enabled: false },
        ],
      })
    );

    const hash = encodeLevelToHash(custom);
    const decoded = decodeLevelFromHash(hash);
    // Note: cloneLevelDoc sets wires: [], while codec omits empty wires
    expect({ ...decoded, wires: decoded?.wires ?? [] }).toEqual(custom);
  });

  it("keeps Citadel Ascent compressed hash string strictly under 1600 chars", () => {
    const citadel = STARTER_WORLDS.find((s) => s.name === "Citadel Ascent")!.build();
    const hash = encodeLevelToHash(citadel);
    expect(hash.length).toBeLessThan(1600);
  });

  it("returns null without throwing on malformed hashes", () => {
    const malformed = [
      "",
      "#",
      "v2=abc",
      "v1=",
      "v1=!!!not-base64!!!",
      "#v1=eJzLz00FAA",
      "v1=YWJj",
      "random garbage string",
      "v1=" + "A".repeat(200),
    ];
    for (const input of malformed) {
      expect(() => decodeLevelFromHash(input)).not.toThrow();
      expect(decodeLevelFromHash(input)).toBeNull();
    }
  });

  it("computes deterministic content fingerprints ignoring updatedAt and tracking Phase 2 fields", () => {
    const a = STARTER_WORLDS[0].build();
    const b = cloneLevelDoc(a);
    b.updatedAt = 9999999;

    expect(computeLevelFingerprint(a)).toBe(computeLevelFingerprint(b));

    b.layers.play[10] = TileCode.CRATE;
    expect(computeLevelFingerprint(a)).not.toBe(computeLevelFingerprint(b));

    const c = cloneLevelDoc(a);
    c.wires = [
      { id: "w_1_2_3_4", from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, color: "teal" },
    ];
    expect(computeLevelFingerprint(a)).not.toBe(computeLevelFingerprint(c));

    const d = cloneLevelDoc(a);
    const voxels = new Array<number>(512).fill(0);
    voxels[0] = 1;
    d.customSprites = {
      slime: { size: 8, palette: ["#34d399"], voxels },
    };
    expect(computeLevelFingerprint(a)).not.toBe(computeLevelFingerprint(d));
  });
});

describe("schema validation and legacy prototype migration", () => {
  it("accepts valid LevelDocV1 objects directly", () => {
    const valid = STARTER_WORLDS[1].build();
    const res = parseAndMigrateLevel(valid);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.level).toEqual(valid);
    }
  });

  it("rejects invalid v1 levels with a readable error message", () => {
    const broken = cloneLevelDoc(STARTER_WORLDS[0].build());
    broken.layers.play = broken.layers.play.slice(0, 10);
    const res = parseAndMigrateLevel(broken);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.length).toBeGreaterThan(10);
      expect(res.error).toContain("layers.play");
    }
  });

  it("migrates legacy HTML prototype JSON (pixel coords, missing archetype, absent bg/fg)", () => {
    const legacyJson = {
      biome: "Magma",
      title: "Old Forge",
      world: {
        cols: 20,
        rows: 12,
        gravity: 1600,
        winCondition: "collect_all",
        player: {
          jumpForce: 640,
          speed: 280,
          color: "#38BDF8",
          maxHp: 4,
        },
        tiles: [
          { x: 0, y: 11, type: "stone" },
          { x: 1, y: 11, type: "grass" },
          { x: 2, y: 11, type: "ice" },
          { x: 3, y: 11, type: "lava" },
          { x: 4, y: 10, type: "bounce" },
          { x: 5, y: 10, type: "crate" },
          { x: 6, y: 9, type: "coin" },
          { x: 2, y: 9, type: "spawn" },
          { x: 18, y: 10, type: "portal" },
          { x: 99, y: 99, type: "stone" }, // out of bounds -> clamped/skipped
          { x: 7, y: 10, type: "nonexistent_tile" },
        ],
        entities: [
          {
            // Missing archetype — should be repaired using id hint
            id: "drone_old_1",
            x: 8 * TILE_PX,
            y: 5 * TILE_PX,
            size: 28,
            speed: 80,
            hp: 3,
          },
          {
            // Completely missing archetype and uninformative id -> repaired to slime
            id: "ent_99",
            x: 9999,
            y: 9999,
            size: 32,
            speed: 120,
          },
        ],
      },
    };

    const res = parseAndMigrateLevel(legacyJson);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const { level } = res;
    expect(level.v).toBe(1);
    expect(level.title).toBe("Old Forge");
    expect(level.biome).toBe("magma");
    expect(level.cols).toBe(20);
    expect(level.rows).toBe(12);
    expect(level.winCondition).toBe("collect_all");

    // bg/fg absent -> filled with empty TileCode.EMPTY arrays of length cols * rows
    expect(level.layers.bg).toHaveLength(20 * 12);
    expect(level.layers.fg).toHaveLength(20 * 12);
    expect(level.layers.bg.every((c) => c === TileCode.EMPTY)).toBe(true);
    expect(level.layers.fg.every((c) => c === TileCode.EMPTY)).toBe(true);

    // Tile mapping verification
    expect(level.layers.play[11 * 20 + 0]).toBe(TileCode.STONE);
    expect(level.layers.play[11 * 20 + 1]).toBe(TileCode.GRASS);
    expect(level.layers.play[11 * 20 + 2]).toBe(TileCode.ICE);
    expect(level.layers.play[11 * 20 + 3]).toBe(TileCode.LAVA);
    expect(level.layers.play[10 * 20 + 4]).toBe(TileCode.BOUNCE);
    expect(level.layers.play[10 * 20 + 5]).toBe(TileCode.CRATE);
    expect(level.layers.play[9 * 20 + 6]).toBe(TileCode.COIN);
    expect(level.layers.play[9 * 20 + 2]).toBe(TileCode.SPAWN);
    expect(level.layers.play[10 * 20 + 18]).toBe(TileCode.PORTAL);

    // Derived jump physics from jumpForce=640, gravity=1600
    expect(level.player.timeToApex).toBeCloseTo(640 / 1600, 3);
    expect(level.player.jumpHeight).toBeCloseTo((640 * 640) / (2 * 1600 * TILE_PX), 3);
    expect(level.player.speed).toBeCloseTo(280 / TILE_PX, 3);
    expect(level.player.maxHp).toBe(4);

    // Entities converted from px -> tile units and archetypes repaired
    expect(level.entities).toHaveLength(2);
    expect(level.entities[0].archetype).toBe("drone");
    expect(level.entities[0].x).toBeCloseTo(8, 3);
    expect(level.entities[0].y).toBeCloseTo(5, 3);
    expect(level.entities[0].size).toBeCloseTo(28 / TILE_PX, 3);
    expect(level.entities[0].speed).toBeCloseTo(80 / TILE_PX, 3);

    expect(level.entities[1].archetype).toBe("slime");
    expect(level.entities[1].size).toBeCloseTo(32 / TILE_PX, 3);
    expect(level.entities[1].x).toBeLessThanOrEqual(level.cols - level.entities[1].size);
    expect(level.entities[1].y).toBeLessThanOrEqual(level.rows - level.entities[1].size);
  });
});

describe("CommandHistory transactional strokes and full-level undo", () => {
  it("preserves original prev code across repaints and skips no-op strokes", () => {
    const level = cloneLevelDoc(STARTER_WORLDS[0].build());
    const history = new CommandHistory(150);

    // Paint cell 0 repeatedly in one stroke: 0 -> 1 -> 2 -> 3
    history.beginTileStroke("Brush", "play");
    level.layers.play[0] = TileCode.STONE;
    history.recordTileChange(0, TileCode.EMPTY, TileCode.STONE);
    level.layers.play[0] = TileCode.GRASS;
    history.recordTileChange(0, TileCode.STONE, TileCode.GRASS);
    level.layers.play[0] = TileCode.ICE;
    history.recordTileChange(0, TileCode.GRASS, TileCode.ICE);

    const cmd = history.commitTileStroke();
    expect(cmd).not.toBeNull();
    expect(cmd?.deltas).toEqual(new Int32Array([0, TileCode.EMPTY, TileCode.ICE]));
    expect(history.getStatus().canUndo).toBe(true);

    // No-op stroke: paint cell 1 from 0 -> 5 -> 0
    history.beginTileStroke("Noop", "play");
    history.recordTileChange(1, TileCode.EMPTY, TileCode.BOUNCE);
    history.recordTileChange(1, TileCode.BOUNCE, TileCode.EMPTY);
    const noopCmd = history.commitTileStroke();
    expect(noopCmd).toBeNull();

    // Undo restores cell 0 directly to original EMPTY
    const undoRes = history.undo(level);
    expect(undoRes?.dirtyCells).toEqual([{ x: 0, y: 0 }]);
    expect(level.layers.play[0]).toBe(TileCode.EMPTY);
    expect(history.getStatus().canUndo).toBe(false);
    expect(history.getStatus().canRedo).toBe(true);

    // Redo reapplies ICE
    const redoRes = history.redo(level);
    expect(redoRes?.dirtyCells).toEqual([{ x: 0, y: 0 }]);
    expect(level.layers.play[0]).toBe(TileCode.ICE);
  });

  it("undoes FullLevelCommand restoring biome, winCondition, tiles, and entities", () => {
    const before = cloneLevelDoc(STARTER_WORLDS[0].build());
    const after = cloneLevelDoc(before);
    after.biome = "glacier";
    after.winCondition = "collect_all";
    after.layers.play[42] = TileCode.LAVA;
    after.entities.push(createEntity("bat", 10, 5, { id: "new_bat" }));

    const history = new CommandHistory();
    history.push(new FullLevelCommand("Transform", before, after));

    const undone = history.undo(after);
    expect(undone?.fullReplace).toBeDefined();
    expect(undone?.fullReplace?.biome).toBe("citadel");
    expect(undone?.fullReplace?.winCondition).toBe("portal");
    expect(undone?.fullReplace?.layers.play[42]).toBe(TileCode.EMPTY);
    expect(undone?.fullReplace?.entities).toHaveLength(before.entities.length);

    const redone = history.redo(before);
    expect(redone?.fullReplace?.biome).toBe("glacier");
    expect(redone?.fullReplace?.winCondition).toBe("collect_all");
    expect(redone?.fullReplace?.layers.play[42]).toBe(TileCode.LAVA);
  });

  it("undoes and redoes EntityListCommand cleanly", () => {
    const level = cloneLevelDoc(STARTER_WORLDS[0].build());
    const before = level.entities.map((e) => ({ ...e }));
    const after = [...before, createEntity("crystal", 12, 8, { id: "orb_test" })];

    const history = new CommandHistory();
    history.push(new EntityListCommand("Add Orb", before, after));
    level.entities = after;

    const undone = history.undo(level);
    expect(undone?.entitiesChanged).toBe(true);
    expect(level.entities).toHaveLength(before.length);

    const redone = history.redo(level);
    expect(redone?.entitiesChanged).toBe(true);
    expect(level.entities).toHaveLength(after.length);
  });
});

describe("editorStore Phase 2 actions (wires, entity inspector, voxel painter, undo/redo)", () => {
  it("adds/removes wire links, rejects self/duplicate wires, and supports undo/redo", () => {
    const store = useEditorStore.getState();
    store.loadLevel(STARTER_WORLDS[0].build(), "test_p2_wires", false);

    // Reject self-wire
    expect(useEditorStore.getState().addWireLink({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(
      false
    );

    // Add valid wire
    expect(
      useEditorStore.getState().addWireLink({ x: 4, y: 12 }, { x: 10, y: 12 }, "amber")
    ).toBe(true);
    expect(useEditorStore.getState().level.wires).toHaveLength(1);
    expect(useEditorStore.getState().level.wires?.[0]).toEqual({
      id: "w_4_12_10_12",
      from: { x: 4, y: 12 },
      to: { x: 10, y: 12 },
      color: "amber",
    });
    expect(useEditorStore.getState().dirty).toBe(true);

    // Reject duplicate wire
    expect(
      useEditorStore.getState().addWireLink({ x: 4, y: 12 }, { x: 10, y: 12 }, "teal")
    ).toBe(false);

    // Undo / redo wire addition
    useEditorStore.getState().undo();
    expect(useEditorStore.getState().level.wires ?? []).toHaveLength(0);

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().level.wires).toHaveLength(1);

    // Remove wire at endpoint
    expect(useEditorStore.getState().removeWireAtCell({ x: 10, y: 12 })).toBe(true);
    expect(useEditorStore.getState().level.wires ?? []).toHaveLength(0);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().level.wires).toHaveLength(1);
  });

  it("selects, updates (boss/drop/hp), deletes placed entities with undo/redo", () => {
    const base = STARTER_WORLDS[0].build();
    useEditorStore.getState().loadLevel(base, "test_p2_entities", false);
    const targetId = useEditorStore.getState().level.entities[0].id;

    useEditorStore.getState().selectPlacedEntity(targetId);
    expect(useEditorStore.getState().selectedEntityId).toBe(targetId);

    useEditorStore.getState().updatePlacedEntity(
      targetId,
      { hp: 12, isBoss: true, drop: "heart" },
      "Promote Boss"
    );
    const updated = useEditorStore
      .getState()
      .level.entities.find((e) => e.id === targetId);
    expect(updated?.hp).toBe(12);
    expect(updated?.isBoss).toBe(true);
    expect(updated?.drop).toBe("heart");

    useEditorStore.getState().undo();
    const reverted = useEditorStore
      .getState()
      .level.entities.find((e) => e.id === targetId);
    expect(reverted?.hp).toBe(base.entities[0].hp);
    expect(reverted?.isBoss).toBeUndefined();

    useEditorStore.getState().redo();
    expect(
      useEditorStore.getState().level.entities.find((e) => e.id === targetId)?.isBoss
    ).toBe(true);

    useEditorStore.getState().deletePlacedEntity(targetId);
    expect(useEditorStore.getState().selectedEntityId).toBeNull();
    expect(
      useEditorStore.getState().level.entities.some((e) => e.id === targetId)
    ).toBe(false);

    useEditorStore.getState().undo();
    expect(
      useEditorStore.getState().level.entities.some((e) => e.id === targetId)
    ).toBe(true);
  });

  it("saves and resets custom voxel sprites with undo/redo and auto-routes gizmos to play layer", () => {
    useEditorStore
      .getState()
      .loadLevel(STARTER_WORLDS[0].build(), "test_p2_sprites", false);

    // Auto-route Phase 2 gizmos from bg to play layer
    useEditorStore.getState().setActiveLayer("bg");
    useEditorStore.getState().selectTile("switch_onoff");
    expect(useEditorStore.getState().activeLayer).toBe("play");

    const voxels = new Array<number>(512).fill(0);
    voxels[0] = 1;
    const sprite: CustomVoxelSprite = {
      size: 8,
      palette: ["#f59e0b"],
      voxels,
    };

    useEditorStore.getState().openVoxelPainter(true, "player");
    expect(useEditorStore.getState().voxelPainterOpen).toBe(true);
    expect(useEditorStore.getState().voxelPainterTarget).toBe("player");

    useEditorStore.getState().saveCustomSprite("player", sprite);
    expect(useEditorStore.getState().level.customSprites?.player).toEqual(sprite);
    expect(useEditorStore.getState().dirty).toBe(true);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().level.customSprites?.player).toBeUndefined();

    useEditorStore.getState().redo();
    expect(useEditorStore.getState().level.customSprites?.player).toEqual(sprite);

    // Resetting removes custom sprite
    useEditorStore.getState().saveCustomSprite("player", null);
    expect(useEditorStore.getState().level.customSprites?.player).toBeUndefined();
  });
});

describe("storage in-memory fallback in Node environment", () => {
  it("saves, loads, lists, duplicates, and deletes projects without indexedDB", async () => {
    const doc = cloneLevelDoc(STARTER_WORLDS[0].build());
    doc.id = "test_proj_1";
    doc.updatedAt = 1000;

    await storage.saveProject(doc);
    const loaded = await storage.loadProject("test_proj_1");
    expect(loaded).toEqual(doc);

    const copy = await storage.duplicateProject("test_proj_1");
    expect(copy).not.toBeNull();
    expect(copy?.title).toBe(`${doc.title} (Copy)`);

    const list = await storage.listProjects();
    expect(list.some((p) => p.id === "test_proj_1")).toBe(true);
    expect(list.some((p) => p.id === copy?.id)).toBe(true);

    await storage.deleteProject("test_proj_1");
    if (copy) await storage.deleteProject(copy.id);
    expect(await storage.loadProject("test_proj_1")).toBeNull();
  });
});
