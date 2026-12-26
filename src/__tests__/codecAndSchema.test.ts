import { describe, expect, it } from "vitest";
import {
  CARTRIDGE_CHUNK_KEYWORD,
  embedLevelInPngBytes,
  extractLevelFromPngBytes,
} from "@/engine/cartridge";
import {
  STARTER_PAR_TIMES,
  STARTER_WORLDS,
  cloneLevelDoc,
  createEntity,
  resizeLevelDoc,
} from "@/engine/catalog";
import {
  computeLevelFingerprint,
  computeMedalTier,
  decodeLevelFromHash,
  decodePlaylistFromHash,
  decodeRleLayer,
  encodeLevelToHash,
  encodePlaylistToHash,
  encodeRleLayer,
  getStageParTime,
  isClearCheckValid,
  packGhostFrames,
} from "@/engine/codec";
import { parseAndMigrateLevel } from "@/engine/schema";
import {
  TILE_PX,
  TileCode,
  type CustomVoxelSprite,
  type GhostSample,
  type LevelDocV1,
  type PackedGhostFrame,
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

  it("populates clearCheck/dimension fields in listProjects and tracks stage records", async () => {
    const doc = cloneLevelDoc(STARTER_WORLDS[0].build());
    doc.id = "test_proj_p3_rec";
    doc.updatedAt = 2000;
    doc.clearCheck = {
      fingerprint: computeLevelFingerprint(doc),
      clearTimeSec: 14.25,
      clearedAt: 1735200000000,
    };

    await storage.saveProject(doc);
    const list = await storage.listProjects();
    const entry = list.find((p) => p.id === "test_proj_p3_rec");
    expect(entry?.cols).toBe(doc.cols);
    expect(entry?.rows).toBe(doc.rows);
    expect(entry?.clearChecked).toBe(true);
    expect(entry?.clearTimeSec).toBe(14.25);

    const ghost1: PackedGhostFrame[] = [{ t: 0, x: 2, y: 15, f: 1, s: "run" }];
    const first = await storage.saveStageRecordIfBetter(
      "stage_key_test",
      20.5,
      500,
      "silver",
      ghost1
    );
    expect(first.isNewBest).toBe(true);
    expect(first.record.bestTimeSec).toBe(20.5);
    expect(first.record.medal).toBe("silver");

    // Slower time with higher score keeps old bestTimeSec and ghost, upgrades score
    const slower = await storage.saveStageRecordIfBetter(
      "stage_key_test",
      25.0,
      900,
      "bronze",
      [{ t: 0, x: 9, y: 9, f: -1, s: "fall" }]
    );
    expect(slower.isNewBest).toBe(false);
    expect(slower.record.bestTimeSec).toBe(20.5);
    expect(slower.record.bestScore).toBe(900);
    expect(slower.record.medal).toBe("silver");
    expect(slower.record.ghost).toEqual(ghost1);

    // Faster time replaces bestTimeSec and ghost, preserves max score & medal
    const ghost2: PackedGhostFrame[] = [{ t: 0, x: 2, y: 15, f: 1, s: "dash" }];
    const faster = await storage.saveStageRecordIfBetter(
      "stage_key_test",
      15.2,
      700,
      "gold",
      ghost2
    );
    expect(faster.isNewBest).toBe(true);
    expect(faster.record.bestTimeSec).toBe(15.2);
    expect(faster.record.bestScore).toBe(900);
    expect(faster.record.medal).toBe("gold");
    expect(faster.record.ghost).toEqual(ghost2);

    expect(await storage.getStageRecord("stage_key_test")).toEqual(faster.record);
    const allRecords = await storage.listStageRecords();
    expect(allRecords["stage_key_test"]).toEqual(faster.record);

    await storage.deleteProject("test_proj_p3_rec");
  });
});

describe("Phase 3 clear-check, medals, ghost packing, and playlists", () => {
  it("round-trips clearCheck and creatorGhost with fingerprint invariance and invalidates on edit", () => {
    const base = cloneLevelDoc(STARTER_WORLDS[0].build());
    const fp = computeLevelFingerprint(base);

    const withMeta = cloneLevelDoc(base);
    withMeta.clearCheck = {
      fingerprint: fp,
      clearTimeSec: 12.34,
      clearedAt: 1735100000000,
    };
    withMeta.creatorGhost = [
      { t: 0, x: 2.5, y: 15.0, f: 1, s: "run" },
      { t: 0.45, x: 5.25, y: 12.75, f: 1, s: "jump" },
      { t: 1.12, x: 8.1, y: 13.5, f: -1, s: "dash" },
    ];

    expect(computeLevelFingerprint(withMeta)).toBe(fp);
    expect(isClearCheckValid(withMeta)).toBe(true);
    expect(getStageParTime(withMeta)).toBe(12.34);

    const hash = encodeLevelToHash(withMeta);
    const decoded = decodeLevelFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.clearCheck).toEqual(withMeta.clearCheck);
    expect(decoded?.creatorGhost).toEqual(withMeta.creatorGhost);
    expect(decoded ? isClearCheckValid(decoded) : false).toBe(true);

    // Changing a single tile auto-invalidates the clear-check stamp and falls back to starter par time
    if (decoded) {
      decoded.layers.play[5] = TileCode.STONE;
      expect(isClearCheckValid(decoded)).toBe(false);
      expect(getStageParTime(decoded)).toBe(STARTER_PAR_TIMES[decoded.id]);
    }
  });

  it("computes gold, silver, bronze, and none medal thresholds accurately", () => {
    const par = 20;
    expect(computeMedalTier(18, par)).toBe("gold");
    expect(computeMedalTier(21, par)).toBe("gold"); // exact 1.05x
    expect(computeMedalTier(21.01, par)).toBe("silver");
    expect(computeMedalTier(26, par)).toBe("silver"); // exact 1.30x
    expect(computeMedalTier(26.01, par)).toBe("bronze");
    expect(computeMedalTier(35, par)).toBe("bronze"); // exact 1.75x
    expect(computeMedalTier(35.01, par)).toBe("none");
  });

  it("packs and uniformly downsamples ghost frames while preserving first and last frames", () => {
    const samples: GhostSample[] = Array.from({ length: 300 }, (_, i) => ({
      x: i * 0.1,
      y: 10 + (i % 5) * 0.2,
      vx: i % 2 === 0 ? 2 : -1.5,
      vy: 0,
      state: i === 0 ? "run" : i === 299 ? "dash" : "jump",
      t: i === 299 ? 20.5 : undefined,
      facing: i === 0 ? 1 : undefined,
    }));

    const packed = packGhostFrames(samples, 160);
    expect(packed).toHaveLength(160);
    expect(packed[0]).toEqual({ t: 0, x: 0, y: 10, f: 1, s: "run" });
    expect(packed[159]).toEqual({
      t: 20.5,
      x: 29.9,
      y: 10.8,
      f: -1,
      s: "dash",
    });
  });

  it("round-trips playlists and rejects malformed playlist hashes", () => {
    const levels = STARTER_WORLDS.slice(0, 3).map((s) => s.build());
    const hash = encodePlaylistToHash("  Speedrun Pack  ", levels);
    expect(hash.startsWith("p1=")).toBe(true);

    const decoded = decodePlaylistFromHash(`#${hash}`);
    expect(decoded).not.toBeNull();
    expect(decoded?.title).toBe("Speedrun Pack");
    expect(decoded?.levels).toHaveLength(3);
    expect(decoded?.levels).toEqual(levels);

    // Rejects invalid inputs without throwing
    const badInputs = [
      "",
      "#",
      "v1=abc",
      "p1=",
      "p1=!!!bad!!!",
      encodePlaylistToHash("Empty", []),
    ];
    for (const bad of badInputs) {
      expect(() => decodePlaylistFromHash(bad)).not.toThrow();
      expect(decodePlaylistFromHash(bad)).toBeNull();
    }
  });
});

describe("PNG cartridge binary embedding and resizeLevelDoc", () => {
  // Minimal valid 1x1 transparent RGBA PNG fixture (67 bytes).
  const MINIMAL_PNG = new Uint8Array(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64"
    )
  );

  function countCartridgeChunks(pngBytes: Uint8Array): number {
    let count = 0;
    let offset = 8;
    const prefix = `${CARTRIDGE_CHUNK_KEYWORD}\0`;
    while (offset + 12 <= pngBytes.length) {
      const len =
        ((pngBytes[offset] << 24) |
          (pngBytes[offset + 1] << 16) |
          (pngBytes[offset + 2] << 8) |
          pngBytes[offset + 3]) >>>
        0;
      if (len > pngBytes.length - offset - 12) break;
      const type = String.fromCharCode(
        pngBytes[offset + 4],
        pngBytes[offset + 5],
        pngBytes[offset + 6],
        pngBytes[offset + 7]
      );
      if (type === "tEXt" && len >= prefix.length) {
        const text = String.fromCharCode(
          ...pngBytes.subarray(offset + 8, offset + 8 + prefix.length)
        );
        if (text === prefix) count++;
      }
      if (type === "IEND") break;
      offset += 12 + len;
    }
    return count;
  }

  it("embeds and extracts levels in PNG bytes, replacing prior TileForge chunks", () => {
    const first = STARTER_WORLDS[0].build();
    const second = STARTER_WORLDS[2].build();

    const cart1 = embedLevelInPngBytes(MINIMAL_PNG, first);
    expect(countCartridgeChunks(cart1)).toBe(1);
    expect(extractLevelFromPngBytes(cart1)).toEqual(first);

    const cart2 = embedLevelInPngBytes(cart1, second);
    expect(countCartridgeChunks(cart2)).toBe(1);
    expect(extractLevelFromPngBytes(cart2)).toEqual(second);
  });

  it("returns null safely on plain, truncated, or corrupt PNG bytes", () => {
    expect(extractLevelFromPngBytes(MINIMAL_PNG)).toBeNull();
    expect(extractLevelFromPngBytes(new Uint8Array([]))).toBeNull();
    expect(extractLevelFromPngBytes(new Uint8Array([1, 2, 3, 4]))).toBeNull();
    const embedded = embedLevelInPngBytes(MINIMAL_PNG, STARTER_WORLDS[0].build());
    expect(extractLevelFromPngBytes(embedded.subarray(0, 30))).toBeNull();
    expect(() =>
      embedLevelInPngBytes(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]), STARTER_WORLDS[0].build())
    ).toThrow();
  });

  it("resizeLevelDoc anchors floors to the bottom, preserves spawn, and clears clearCheck/creatorGhost", () => {
    const original = cloneLevelDoc(STARTER_WORLDS[0].build());
    original.clearCheck = {
      fingerprint: computeLevelFingerprint(original),
      clearTimeSec: 15.5,
      clearedAt: 1735200000000,
    };
    original.creatorGhost = [{ t: 0, x: 2, y: 15, f: 1, s: "run" }];

    // Expand height 18 -> 28 and narrow width 32 -> 24
    const resized = resizeLevelDoc(original, 24, 28);
    expect(resized.cols).toBe(24);
    expect(resized.rows).toBe(28);
    expect(resized.clearCheck).toBeUndefined();
    expect(resized.creatorGhost).toBeUndefined();

    // Bottom floor row should remain aligned at row 27 (was row 17)
    expect(resized.layers.play[27 * 24 + 0]).toBe(TileCode.STONE);
    expect(resized.layers.play[27 * 24 + 12]).toBe(TileCode.LAVA);
    // Spawn remains present
    expect(resized.layers.play).toContain(TileCode.SPAWN);
    // Entities shifted downward by rowOffset (+10)
    const origSlime = original.entities.find((e) => e.id === "cit_slime_1");
    const nextSlime = resized.entities.find((e) => e.id === "cit_slime_1");
    expect(origSlime).toBeDefined();
    expect(nextSlime?.y).toBeCloseTo((origSlime?.y ?? 0) + 10, 4);
  });
});
