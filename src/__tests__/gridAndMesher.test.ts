import { describe, expect, it } from "vitest";
import { BIOMES, STARTER_WORLDS, createEmptyLayer } from "@/engine/catalog";
import {
  CARDINAL_E,
  CARDINAL_N,
  CARDINAL_S,
  CARDINAL_W,
  boundedFloodFill,
  bresenhamLine,
  computeCardinalMask,
  generateMagicShuffleLevel,
  getDirtyChunksForCells,
  rectCells,
  setCell,
  traceRailPath,
  verifyLevelReachability,
} from "@/engine/grid";
import {
  buildChunkGeometryData,
  computeVertexAo,
  createThreeGeometryFromChunkData,
  shouldFlipQuad,
} from "@/engine/renderer/chunkMesher";
import { CHUNK_SIZE, TileCode } from "@/engine/types";

describe("grid helpers", () => {
  it("computes 4-bit cardinal auto-tile masks accurately", () => {
    const cols = 8;
    const rows = 8;
    const layer = createEmptyLayer(cols, rows);

    // Isolated block = 0
    setCell(layer, cols, rows, 2, 2, TileCode.STONE);
    expect(computeCardinalMask(layer, cols, rows, 2, 2)).toBe(0);

    // Fully surrounded stone block = 15 (N|E|S|W)
    setCell(layer, cols, rows, 5, 5, TileCode.STONE);
    setCell(layer, cols, rows, 5, 4, TileCode.STONE);
    setCell(layer, cols, rows, 6, 5, TileCode.STONE);
    setCell(layer, cols, rows, 5, 6, TileCode.STONE);
    setCell(layer, cols, rows, 4, 5, TileCode.STONE);
    expect(computeCardinalMask(layer, cols, rows, 5, 5)).toBe(
      CARDINAL_N | CARDINAL_E | CARDINAL_S | CARDINAL_W
    );
    expect(computeCardinalMask(layer, cols, rows, 5, 5)).toBe(15);

    // GRASS + STONE merge cleanly when mergeSolid = true
    const mergeLayer = createEmptyLayer(cols, rows);
    setCell(mergeLayer, cols, rows, 3, 3, TileCode.GRASS);
    setCell(mergeLayer, cols, rows, 3, 2, TileCode.STONE); // North
    setCell(mergeLayer, cols, rows, 4, 3, TileCode.ICE); // East
    expect(computeCardinalMask(mergeLayer, cols, rows, 3, 3, true)).toBe(
      CARDINAL_N | CARDINAL_E
    );
    expect(computeCardinalMask(mergeLayer, cols, rows, 3, 3, false)).toBe(0);

    // CRATE stays separate from STONE and GRASS
    setCell(mergeLayer, cols, rows, 1, 1, TileCode.CRATE);
    setCell(mergeLayer, cols, rows, 1, 0, TileCode.STONE);
    setCell(mergeLayer, cols, rows, 2, 1, TileCode.GRASS);
    setCell(mergeLayer, cols, rows, 1, 2, TileCode.ICE);
    setCell(mergeLayer, cols, rows, 0, 1, TileCode.STONE);
    expect(computeCardinalMask(mergeLayer, cols, rows, 1, 1, true)).toBe(0);

    // Adjacent CRATE matches CRATE
    setCell(mergeLayer, cols, rows, 2, 1, TileCode.CRATE);
    expect(computeCardinalMask(mergeLayer, cols, rows, 1, 1, true)).toBe(
      CARDINAL_E
    );
  });

  it("interpolates lines cleanly with bresenhamLine", () => {
    expect(bresenhamLine(2, 3, 2, 3)).toEqual([{ x: 2, y: 3 }]);

    const horiz = bresenhamLine(1, 4, 4, 4);
    expect(horiz).toEqual([
      { x: 1, y: 4 },
      { x: 2, y: 4 },
      { x: 3, y: 4 },
      { x: 4, y: 4 },
    ]);

    const diag = bresenhamLine(0, 0, 3, 3);
    expect(diag).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
    ]);

    const rev = bresenhamLine(3, 4, 1, 2);
    expect(rev[0]).toEqual({ x: 3, y: 4 });
    expect(rev[rev.length - 1]).toEqual({ x: 1, y: 2 });
    expect(rev.length).toBe(3);
  });

  it("builds filled and hollow rectangles with rectCells", () => {
    const filled = rectCells(3, 4, 1, 2, false);
    expect(filled.length).toBe(9);

    const hollow = rectCells(1, 2, 3, 4, true);
    expect(hollow.length).toBe(8);
    expect(hollow.some((p) => p.x === 2 && p.y === 3)).toBe(false);
    expect(hollow.some((p) => p.x === 1 && p.y === 2)).toBe(true);
    expect(hollow.some((p) => p.x === 3 && p.y === 4)).toBe(true);
  });

  it("performs bounded flood fill without overflowing", () => {
    const cols = 6;
    const rows = 6;
    const layer = createEmptyLayer(cols, rows);
    // Wall boxing off (0..1, 0..1)
    setCell(layer, cols, rows, 2, 0, TileCode.STONE);
    setCell(layer, cols, rows, 2, 1, TileCode.STONE);
    setCell(layer, cols, rows, 0, 2, TileCode.STONE);
    setCell(layer, cols, rows, 1, 2, TileCode.STONE);
    setCell(layer, cols, rows, 2, 2, TileCode.STONE);

    const fill = boundedFloodFill(layer, cols, rows, 0, 0, TileCode.GRASS);
    expect(fill.length).toBe(4);
    expect(fill).toContainEqual({ x: 0, y: 0 });
    expect(fill).toContainEqual({ x: 1, y: 1 });
    expect(fill.some((p) => p.x === 3 && p.y === 3)).toBe(false);

    // Same target code returns empty
    expect(
      boundedFloodFill(layer, cols, rows, 2, 0, TileCode.STONE)
    ).toEqual([]);

    // Respects maxCells bound
    const capped = boundedFloodFill(
      layer,
      cols,
      rows,
      5,
      5,
      TileCode.ICE,
      5
    );
    expect(capped.length).toBe(5);
  });

  it("computes dirty chunks including border and corner neighbors", () => {
    const cols = 32;
    const rows = 32;

    // Strictly interior cell
    expect(
      getDirtyChunksForCells([{ x: 5, y: 5 }], cols, rows, CHUNK_SIZE)
    ).toEqual(["0,0"]);

    // Right edge of chunk (0,0) pulls in neighbor (1,0)
    const border = getDirtyChunksForCells(
      [{ x: 15, y: 5 }],
      cols,
      rows,
      CHUNK_SIZE
    ).sort();
    expect(border).toEqual(["0,0", "1,0"]);

    // Bottom-right corner of chunk (0,0) pulls in E, S, and diagonal SE
    const corner = getDirtyChunksForCells(
      [{ x: 15, y: 15 }],
      cols,
      rows,
      CHUNK_SIZE
    ).sort();
    expect(corner).toEqual(["0,0", "0,1", "1,0", "1,1"]);
  });

  it("generates valid, deterministic multi-layer stages with spawn and portal", () => {
    const levelA = generateMagicShuffleLevel(424242, "citadel");
    const levelB = generateMagicShuffleLevel(424242, "citadel");

    expect(levelA.biome).toBe("citadel");
    expect(levelA.layers.play).toEqual(levelB.layers.play);
    expect(levelA.layers.bg).toEqual(levelB.layers.bg);
    expect(levelA.layers.fg).toEqual(levelB.layers.fg);

    const expectedLen = levelA.cols * levelA.rows;
    expect(levelA.layers.bg.length).toBe(expectedLen);
    expect(levelA.layers.play.length).toBe(expectedLen);
    expect(levelA.layers.fg.length).toBe(expectedLen);

    expect(levelA.layers.bg.some((c) => c !== TileCode.EMPTY)).toBe(true);
    expect(levelA.layers.play.some((c) => c !== TileCode.EMPTY)).toBe(true);
    expect(levelA.layers.fg.some((c) => c !== TileCode.EMPTY)).toBe(true);

    expect(levelA.layers.play.includes(TileCode.SPAWN)).toBe(true);
    expect(levelA.layers.play.includes(TileCode.PORTAL)).toBe(true);
    expect(levelA.entities.length).toBeGreaterThan(0);

    for (const biome of ["citadel", "magma", "glacier", "ruins"] as const) {
      const l = generateMagicShuffleLevel(777, biome);
      expect(l.biome).toBe(biome);
      expect(l.layers.play.includes(TileCode.SPAWN)).toBe(true);
      expect(l.layers.play.includes(TileCode.PORTAL)).toBe(true);
    }
  });
});

describe("chunkMesher", () => {
  it("computes 4-level vertex AO and quad-flip decisions correctly", () => {
    expect(computeVertexAo(false, false, false)).toBe(3);
    expect(computeVertexAo(true, false, false)).toBe(2);
    expect(computeVertexAo(false, true, false)).toBe(2);
    expect(computeVertexAo(false, false, true)).toBe(2);
    expect(computeVertexAo(true, false, true)).toBe(1);
    expect(computeVertexAo(false, true, true)).toBe(1);
    expect(computeVertexAo(true, true, false)).toBe(0);
    expect(computeVertexAo(true, true, true)).toBe(0);

    // Flip when diagonal (0,2) is darker than diagonal (1,3)
    expect(shouldFlipQuad(0, 3, 3, 3)).toBe(true);
    expect(shouldFlipQuad(0, 3, 0, 3)).toBe(true);
    expect(shouldFlipQuad(3, 0, 3, 3)).toBe(false);
    expect(shouldFlipQuad(3, 3, 3, 3)).toBe(false);
  });

  it("culls interior faces shared between adjacent opaque blocks", () => {
    const cols = 16;
    const rows = 16;

    // Two separated stone blocks (zero shared faces)
    const separated = createEmptyLayer(cols, rows);
    setCell(separated, cols, rows, 2, 5, TileCode.STONE);
    setCell(separated, cols, rows, 5, 5, TileCode.STONE);
    const sepData = buildChunkGeometryData(
      separated,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      123
    );

    // Two adjacent stone blocks (1 shared vertical seam = 2 opposing faces culled)
    const adjacent = createEmptyLayer(cols, rows);
    setCell(adjacent, cols, rows, 2, 5, TileCode.STONE);
    setCell(adjacent, cols, rows, 3, 5, TileCode.STONE);
    const adjData = buildChunkGeometryData(
      adjacent,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      123
    );

    expect(adjData.triangleCount).toBeLessThan(sepData.triangleCount);
    // At least the 2 opposing main-body side faces (4 triangles) + cap side faces culled!
    expect(sepData.triangleCount - adjData.triangleCount).toBeGreaterThanOrEqual(4);

    // Verify a 4x4 block of solid stones has massive interior face culling (>50% side faces removed)
    const single = createEmptyLayer(cols, rows);
    setCell(single, cols, rows, 4, 4, TileCode.STONE);
    const singleData = buildChunkGeometryData(
      single,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      99
    );

    const grid4x4 = createEmptyLayer(cols, rows);
    for (let y = 4; y < 8; y++) {
      for (let x = 4; x < 8; x++) {
        setCell(grid4x4, cols, rows, x, y, TileCode.STONE);
      }
    }
    const gridData = buildChunkGeometryData(
      grid4x4,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      99
    );

    // Naive 16 separate stones would be 16 * singleData.triangleCount.
    // Culled 4x4 eliminates all 24 interior shared edges (48 culled faces)!
    expect(gridData.triangleCount).toBeLessThan(singleData.triangleCount * 16 * 0.55);

    // Sanity-check BufferAttribute lengths & valid indices & Node BufferGeometry creation
    const vertCount = gridData.positions.length / 3;
    expect(gridData.normals.length).toBe(gridData.positions.length);
    expect(gridData.colors.length).toBe(gridData.positions.length);
    expect(gridData.triangleCount).toBe(gridData.indices.length / 3);
    for (let i = 0; i < gridData.indices.length; i++) {
      expect(gridData.indices[i]).toBeLessThan(vertCount);
    }

    const geo = createThreeGeometryFromChunkData(gridData);
    expect(geo.getAttribute("position").count).toBe(vertCount);
    expect(geo.index?.count).toBe(gridData.indices.length);
    geo.dispose();
  });

  it("produces emissive geometry for lava and bounce pads and respects hiddenTiles", () => {
    const cols = 16;
    const rows = 16;
    const layer = createEmptyLayer(cols, rows);
    setCell(layer, cols, rows, 2, 10, TileCode.LAVA);
    setCell(layer, cols, rows, 4, 10, TileCode.BOUNCE);
    setCell(layer, cols, rows, 6, 10, TileCode.CRATE);

    const visibleData = buildChunkGeometryData(
      layer,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.magma,
      1
    );
    expect(visibleData.emissiveTriangleCount).toBeGreaterThan(0);
    expect(visibleData.triangleCount).toBeGreaterThan(0);

    // Hide crate index (10 * 16 + 6)
    const hidden = new Set<number>([10 * cols + 6]);
    const hiddenData = buildChunkGeometryData(
      layer,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.magma,
      1,
      hidden
    );
    expect(hiddenData.triangleCount).toBeLessThan(visibleData.triangleCount);
  });

  it("meshes Phase 2 PHASE_RED and PHASE_BLUE differently when onOffState flips", () => {
    const cols = 16;
    const rows = 16;

    const redOnly = createEmptyLayer(cols, rows);
    setCell(redOnly, cols, rows, 4, 8, TileCode.PHASE_RED);

    const redSolid = buildChunkGeometryData(
      redOnly,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      7,
      undefined,
      { onOffState: true }
    );
    const redIntangible = buildChunkGeometryData(
      redOnly,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      7,
      undefined,
      { onOffState: false }
    );

    expect(redSolid.triangleCount).toBeGreaterThan(0);
    expect(redIntangible.triangleCount).toBeGreaterThan(0);
    // Solid block is 1 full box (12 tris) + 5 emissive quads; intangible is 4 thin hollow frame bars (44 tris) + 4 corner pips
    expect(redIntangible.triangleCount).not.toBe(redSolid.triangleCount);
    expect(redIntangible.emissiveTriangleCount).not.toBe(
      redSolid.emissiveTriangleCount
    );

    // PHASE_BLUE should be the exact mirror of PHASE_RED
    const blueOnly = createEmptyLayer(cols, rows);
    setCell(blueOnly, cols, rows, 4, 8, TileCode.PHASE_BLUE);

    const blueIntangible = buildChunkGeometryData(
      blueOnly,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      7,
      undefined,
      { onOffState: true }
    );
    const blueSolid = buildChunkGeometryData(
      blueOnly,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      7,
      undefined,
      { onOffState: false }
    );

    expect(blueSolid.triangleCount).toBe(redSolid.triangleCount);
    expect(blueIntangible.triangleCount).toBe(redIntangible.triangleCount);
  });

  it("meshes Phase 2 gizmos (SPIKE, RAIL, LOCK_DOOR, CONVEYOR_R, SWITCH_ONOFF, PLATE) cleanly", () => {
    const cols = 16;
    const rows = 16;

    const gizmos = [
      TileCode.SPIKE,
      TileCode.RAIL,
      TileCode.LOCK_DOOR,
      TileCode.CONVEYOR_R,
      TileCode.CONVEYOR_L,
      TileCode.SWITCH_ONOFF,
      TileCode.PLATE,
    ];

    for (const code of gizmos) {
      const layer = createEmptyLayer(cols, rows);
      setCell(layer, cols, rows, 5, 10, code);
      const data = buildChunkGeometryData(
        layer,
        cols,
        rows,
        0,
        0,
        "play",
        BIOMES.citadel,
        11
      );
      expect(data.triangleCount).toBeGreaterThan(0);
      const vertCount = data.positions.length / 3;
      expect(data.normals.length).toBe(data.positions.length);
      expect(data.colors.length).toBe(data.positions.length);
      for (let i = 0; i < data.indices.length; i++) {
        expect(data.indices[i]).toBeLessThan(vertCount);
      }
      if (code !== TileCode.RAIL) {
        expect(data.emissiveTriangleCount).toBeGreaterThan(0);
      }
    }

    // Connected L-shaped RAIL produces more geometry than a single isolated rail
    const railSingle = createEmptyLayer(cols, rows);
    setCell(railSingle, cols, rows, 5, 5, TileCode.RAIL);
    const railSingleData = buildChunkGeometryData(
      railSingle,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      1
    );

    const railCorner = createEmptyLayer(cols, rows);
    setCell(railCorner, cols, rows, 5, 5, TileCode.RAIL);
    setCell(railCorner, cols, rows, 6, 5, TileCode.RAIL);
    setCell(railCorner, cols, rows, 5, 4, TileCode.RAIL);
    const railCornerData = buildChunkGeometryData(
      railCorner,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      1
    );
    expect(railCornerData.triangleCount).toBeGreaterThan(
      railSingleData.triangleCount * 2
    );

    // Powered LOCK_DOOR removes its inner bars and emissive keyhole
    const doorLayer = createEmptyLayer(cols, rows);
    setCell(doorLayer, cols, rows, 6, 10, TileCode.LOCK_DOOR);
    const lockedDoor = buildChunkGeometryData(
      doorLayer,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      1
    );
    const openDoor = buildChunkGeometryData(
      doorLayer,
      cols,
      rows,
      0,
      0,
      "play",
      BIOMES.citadel,
      1,
      undefined,
      { onOffState: true, poweredCells: new Set([10 * cols + 6]) }
    );
    expect(lockedDoor.emissiveTriangleCount).toBeGreaterThan(0);
    expect(openDoor.emissiveTriangleCount).toBe(0);
    expect(openDoor.triangleCount).toBeLessThan(lockedDoor.triangleCount);
  });
});

describe("Phase 2 rail tracing & reachability verification", () => {
  it("traces horizontal and L-shaped rail paths and returns null for isolated rails", () => {
    const cols = 12;
    const rows = 12;

    // Isolated single rail -> null
    const isolated = createEmptyLayer(cols, rows);
    setCell(isolated, cols, rows, 4, 4, TileCode.RAIL);
    expect(traceRailPath(isolated, cols, rows, 4, 4)).toBeNull();
    expect(traceRailPath(isolated, cols, rows, 1, 1)).toBeNull();

    // Horizontal rail of length 4
    const horiz = createEmptyLayer(cols, rows);
    for (let x = 2; x <= 5; x++) {
      setCell(horiz, cols, rows, x, 6, TileCode.RAIL);
    }
    const horizPath = traceRailPath(horiz, cols, rows, 3, 6);
    expect(horizPath).not.toBeNull();
    expect(horizPath?.length).toBe(4);
    expect(horizPath).toContainEqual({ x: 2, y: 6 });
    expect(horizPath).toContainEqual({ x: 5, y: 6 });

    // L-shaped rail (3 horizontal + 3 vertical = 5 unique cells)
    const lShape = createEmptyLayer(cols, rows);
    setCell(lShape, cols, rows, 2, 2, TileCode.RAIL);
    setCell(lShape, cols, rows, 3, 2, TileCode.RAIL);
    setCell(lShape, cols, rows, 4, 2, TileCode.RAIL);
    setCell(lShape, cols, rows, 4, 3, TileCode.RAIL);
    setCell(lShape, cols, rows, 4, 4, TileCode.RAIL);
    const lPath = traceRailPath(lShape, cols, rows, 4, 2);
    expect(lPath).not.toBeNull();
    expect(lPath?.length).toBe(5);
    // Endpoints should be (2,2) and (4,4) in either order
    const first = lPath![0];
    const last = lPath![lPath!.length - 1];
    expect([first, last]).toContainEqual({ x: 2, y: 2 });
    expect([first, last]).toContainEqual({ x: 4, y: 4 });
  });

  it("verifies reachability for all 5 STARTER_WORLDS and generated Magic Shuffle stages", () => {
    expect(STARTER_WORLDS.length).toBe(5);
    for (const starter of STARTER_WORLDS) {
      const doc = starter.build();
      expect(verifyLevelReachability(doc)).toBe(true);
    }

    const biomes = ["citadel", "magma", "glacier", "ruins"] as const;
    for (let i = 0; i < biomes.length; i++) {
      const doc = generateMagicShuffleLevel(1001 + i * 37, biomes[i]);
      expect(verifyLevelReachability(doc)).toBe(true);
    }
  });
});
