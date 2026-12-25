import * as THREE from "three";
import {
  BIOMES,
  MERGE_TERRAIN_CODES,
  isOpaqueCode,
} from "@/engine/catalog";
import {
  CARDINAL_E,
  CARDINAL_N,
  CARDINAL_S,
  CARDINAL_W,
  computeCardinalMask,
  hashCoord,
} from "@/engine/grid";
import {
  CHUNK_SIZE,
  TileCode,
  type BiomeDef,
  type BiomeId,
  type LayerId,
} from "@/engine/types";

export const LAYER_Z: Record<LayerId, number> = {
  bg: -1.25,
  play: 0,
  fg: 1.25,
};

export const LAYER_DEPTH: Record<LayerId, number> = {
  bg: 0.96,
  play: 1.12,
  fg: 0.85,
};

/** 4-level ambient occlusion brightness multiplier curve (0=occluded corner, 3=open). */
export const AO_CURVE: readonly [number, number, number, number] = [
  0.48,
  0.70,
  0.86,
  1.0,
];

export interface ChunkMeshData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
  triangleCount: number;
  emissivePositions: Float32Array;
  emissiveNormals: Float32Array;
  emissiveColors: Float32Array;
  emissiveIndices: Uint32Array;
  emissiveTriangleCount: number;
}

/**
 * 0fps voxel corner ambient occlusion formula returning integer level 0..3.
 */
export function computeVertexAo(
  side1: boolean | number,
  side2: boolean | number,
  corner: boolean | number
): number {
  const s1 = side1 ? 1 : 0;
  const s2 = side2 ? 1 : 0;
  const c = corner ? 1 : 0;
  if (s1 && s2) return 0;
  return 3 - (s1 + s2 + c);
}

/**
 * Mandatory quad-flip test to prevent asymmetric dark AO diagonal creases.
 * Returns true when flipping from diagonal (0,2) to (1,3) yields smoother shading.
 */
export function shouldFlipQuad(
  ao0: number,
  ao1: number,
  ao2: number,
  ao3: number
): boolean {
  return ao0 + ao2 < ao1 + ao3;
}

interface MeshAccumulator {
  positions: number[];
  normals: number[];
  colors: number[];
  indices: number[];
}

function createAccumulator(): MeshAccumulator {
  return {
    positions: [],
    normals: [],
    colors: [],
    indices: [],
  };
}

interface RgbLinear {
  r: number;
  g: number;
  b: number;
}

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexToLinearRgb(hex: number): RgbLinear {
  const r = srgbChannelToLinear(((hex >> 16) & 0xff) / 255);
  const g = srgbChannelToLinear(((hex >> 8) & 0xff) / 255);
  const b = srgbChannelToLinear((hex & 0xff) / 255);
  return { r, g, b };
}

function tintLinear(
  base: RgbLinear,
  mulR: number,
  mulG: number,
  mulB: number
): RgbLinear {
  return {
    r: Math.min(1, Math.max(0, base.r * mulR)),
    g: Math.min(1, Math.max(0, base.g * mulG)),
    b: Math.min(1, Math.max(0, base.b * mulB)),
  };
}

function mixLinear(a: RgbLinear, b: RgbLinear, t: number): RgbLinear {
  const u = 1 - t;
  return {
    r: a.r * u + b.r * t,
    g: a.g * u + b.g * t,
    b: a.b * u + b.b * t,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function pushQuad(
  acc: MeshAccumulator,
  x0: number, y0: number, z0: number,
  x1: number, y1: number, z1: number,
  x2: number, y2: number, z2: number,
  x3: number, y3: number, z3: number,
  nx: number, ny: number, nz: number,
  color: RgbLinear,
  ao0 = 3,
  ao1 = 3,
  ao2 = 3,
  ao3 = 3,
  shade0 = 1,
  shade1 = 1,
  shade2 = 1,
  shade3 = 1
): void {
  const baseIdx = acc.positions.length / 3;

  acc.positions.push(
    x0, y0, z0,
    x1, y1, z1,
    x2, y2, z2,
    x3, y3, z3
  );
  acc.normals.push(
    nx, ny, nz,
    nx, ny, nz,
    nx, ny, nz,
    nx, ny, nz
  );

  const m0 = AO_CURVE[ao0 & 3] * shade0;
  const m1 = AO_CURVE[ao1 & 3] * shade1;
  const m2 = AO_CURVE[ao2 & 3] * shade2;
  const m3 = AO_CURVE[ao3 & 3] * shade3;

  acc.colors.push(
    clamp01(color.r * m0), clamp01(color.g * m0), clamp01(color.b * m0),
    clamp01(color.r * m1), clamp01(color.g * m1), clamp01(color.b * m1),
    clamp01(color.r * m2), clamp01(color.g * m2), clamp01(color.b * m2),
    clamp01(color.r * m3), clamp01(color.g * m3), clamp01(color.b * m3)
  );

  if (shouldFlipQuad(ao0, ao1, ao2, ao3)) {
    acc.indices.push(
      baseIdx + 1, baseIdx + 2, baseIdx + 3,
      baseIdx + 1, baseIdx + 3, baseIdx + 0
    );
  } else {
    acc.indices.push(
      baseIdx + 0, baseIdx + 1, baseIdx + 2,
      baseIdx + 0, baseIdx + 2, baseIdx + 3
    );
  }
}

interface BoxFaceOpts {
  skipN?: boolean;
  skipS?: boolean;
  skipE?: boolean;
  skipW?: boolean;
  skipFront?: boolean;
  skipBack?: boolean;
  sideColor?: RgbLinear;
  topColor?: RgbLinear;
  bottomColor?: RgbLinear;
  frontAo?: [number, number, number, number];
  topAo?: [number, number, number, number];
  bottomAo?: [number, number, number, number];
  rightAo?: [number, number, number, number];
  leftAo?: [number, number, number, number];
  frontShade?: [number, number, number, number];
}

function pushBox(
  acc: MeshAccumulator,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  baseColor: RgbLinear,
  opts: BoxFaceOpts = {}
): void {
  const sideColor = opts.sideColor ?? tintLinear(baseColor, 0.90, 0.90, 0.92);
  const topColor = opts.topColor ?? baseColor;
  const bottomColor = opts.bottomColor ?? tintLinear(baseColor, 0.72, 0.72, 0.76);
  const frontColor = baseColor;
  const backColor = tintLinear(baseColor, 0.80, 0.81, 0.86);

  if (!opts.skipFront) {
    const ao = opts.frontAo ?? [3, 3, 3, 3];
    const sh = opts.frontShade ?? [1, 1, 1, 1];
    pushQuad(
      acc,
      x0, y0, z1,
      x1, y0, z1,
      x1, y1, z1,
      x0, y1, z1,
      0, 0, 1,
      frontColor,
      ao[0], ao[1], ao[2], ao[3],
      sh[0], sh[1], sh[2], sh[3]
    );
  }
  if (!opts.skipBack) {
    const ao = opts.frontAo ?? [3, 3, 3, 3];
    pushQuad(
      acc,
      x1, y0, z0,
      x0, y0, z0,
      x0, y1, z0,
      x1, y1, z0,
      0, 0, -1,
      backColor,
      ao[1], ao[0], ao[3], ao[2]
    );
  }
  if (!opts.skipN) {
    const ao = opts.topAo ?? [3, 3, 3, 3];
    pushQuad(
      acc,
      x0, y1, z1,
      x1, y1, z1,
      x1, y1, z0,
      x0, y1, z0,
      0, 1, 0,
      topColor,
      ao[0], ao[1], ao[2], ao[3]
    );
  }
  if (!opts.skipS) {
    const ao = opts.bottomAo ?? [3, 3, 3, 3];
    pushQuad(
      acc,
      x0, y0, z0,
      x1, y0, z0,
      x1, y0, z1,
      x0, y0, z1,
      0, -1, 0,
      bottomColor,
      ao[0], ao[1], ao[2], ao[3]
    );
  }
  if (!opts.skipE) {
    const ao = opts.rightAo ?? [3, 3, 3, 3];
    pushQuad(
      acc,
      x1, y0, z1,
      x1, y0, z0,
      x1, y1, z0,
      x1, y1, z1,
      1, 0, 0,
      sideColor,
      ao[0], ao[1], ao[2], ao[3]
    );
  }
  if (!opts.skipW) {
    const ao = opts.leftAo ?? [3, 3, 3, 3];
    pushQuad(
      acc,
      x0, y0, z0,
      x0, y0, z1,
      x0, y1, z1,
      x0, y1, z0,
      -1, 0, 0,
      sideColor,
      ao[0], ao[1], ao[2], ao[3]
    );
  }
}

/**
 * Computes a chunk mesh in pure typed arrays (100% WebGL-free & Node unit-testable).
 *
 * Uses:
 * - Interior face culling across adjacent opaque blocks (`isOpaqueCode`).
 * - 4-bit cardinal auto-tiling (`computeCardinalMask`).
 * - 4-level per-vertex corner AO with mandatory quad-flip fix (`shouldFlipQuad`).
 * - Deterministic per-voxel tonal micro-jitter (`hashCoord`).
 */
export function buildChunkGeometryData(
  layerData: ArrayLike<number>,
  cols: number,
  rows: number,
  cx: number,
  cy: number,
  layerId: LayerId,
  biomeOrId: BiomeDef | BiomeId,
  seed = 0,
  hiddenTiles?: ReadonlySet<number>
): ChunkMeshData {
  const biome = typeof biomeOrId === "string" ? BIOMES[biomeOrId] : biomeOrId;
  const solid = createAccumulator();
  const emissive = createAccumulator();

  const startX = cx * CHUNK_SIZE;
  const endX = Math.min(cols, startX + CHUNK_SIZE);
  const startY = cy * CHUNK_SIZE;
  const endY = Math.min(rows, startY + CHUNK_SIZE);

  const zCenter = LAYER_Z[layerId];
  const halfDepth = LAYER_DEPTH[layerId] * 0.5;
  const z0 = zCenter - halfDepth;
  const z1 = zCenter + halfDepth;

  // Instant atmospheric depth separation per layer.
  const layerTintR = layerId === "bg" ? 0.62 : layerId === "fg" ? 0.90 : 1.0;
  const layerTintG = layerId === "bg" ? 0.67 : layerId === "fg" ? 0.93 : 1.0;
  const layerTintB = layerId === "bg" ? 0.78 : layerId === "fg" ? 0.98 : 1.0;

  const getCode = (gx: number, gy: number): number => {
    if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) return TileCode.EMPTY;
    const idx = gy * cols + gx;
    if (hiddenTiles && hiddenTiles.has(idx)) return TileCode.EMPTY;
    return layerData[idx] ?? TileCode.EMPTY;
  };

  const isOcc = (gx: number, gy: number): boolean => isOpaqueCode(getCode(gx, gy));

  const getMask = (gx: number, gy: number): number => {
    if (!hiddenTiles || hiddenTiles.size === 0) {
      return computeCardinalMask(layerData, cols, rows, gx, gy, true);
    }
    const self = getCode(gx, gy);
    if (self === TileCode.EMPTY) return 0;
    const matches = (nx: number, ny: number): boolean => {
      const nc = getCode(nx, ny);
      if (nc === TileCode.EMPTY) return false;
      if (nc === self) return true;
      return MERGE_TERRAIN_CODES.has(self) && MERGE_TERRAIN_CODES.has(nc);
    };
    let mask = 0;
    if (matches(gx, gy - 1)) mask |= CARDINAL_N;
    if (matches(gx + 1, gy)) mask |= CARDINAL_E;
    if (matches(gx, gy + 1)) mask |= CARDINAL_S;
    if (matches(gx - 1, gy)) mask |= CARDINAL_W;
    return mask;
  };

  // Pre-convert biome base colors to linear RGB.
  const stoneBase = hexToLinearRgb(biome.stoneColor);
  const stoneTop = hexToLinearRgb(biome.stoneTop);
  const grassCore = hexToLinearRgb(biome.grassColor);
  const grassTop = hexToLinearRgb(biome.grassTop);
  const pillarBase = hexToLinearRgb(biome.pillarColor);
  const accentCol = hexToLinearRgb(biome.accent);

  const iceCore = hexToLinearRgb(0x3b8ec4);
  const iceTop = hexToLinearRgb(0xc7eeff);
  const iceEdge = hexToLinearRgb(0xe8f9ff);
  const crateWood = hexToLinearRgb(0x8a5123);
  const crateDark = hexToLinearRgb(0x593112);
  const crateGold = hexToLinearRgb(0xe8ad38);
  const crumbleBase = hexToLinearRgb(0x7c5f4e);
  const crumbleTop = hexToLinearRgb(0xc49f7d);
  const crumbleCrack = hexToLinearRgb(0x33241c);
  const timberBase = hexToLinearRgb(0x875e3b);
  const timberTop = hexToLinearRgb(0xcba374);
  const timberDark = hexToLinearRgb(0x4b311d);
  const bounceBase = hexToLinearRgb(0x354356);
  const bouncePiston = hexToLinearRgb(0x1b232e);
  const bounceCapHi = hexToLinearRgb(0xfde68a);
  const lavaDeep = hexToLinearRgb(0x7c1d13);
  const lavaBright = hexToLinearRgb(0xff6b1a);
  const lavaHot = hexToLinearRgb(0xffdd57);
  const darkMetal = hexToLinearRgb(0x232d3b);

  const layerIndexSeed = layerId === "bg" ? 1 : layerId === "play" ? 2 : 3;

  for (let gy = startY; gy < endY; gy++) {
    for (let gx = startX; gx < endX; gx++) {
      const code = getCode(gx, gy);
      if (
        code === TileCode.EMPTY ||
        code === TileCode.COIN ||
        code === TileCode.PORTAL ||
        code === TileCode.SPAWN ||
        code === TileCode.TORCH
      ) {
        continue;
      }

      const x0 = gx;
      const x1 = gx + 1;
      const y0 = rows - 1 - gy;
      const y1 = rows - gy;

      // Deterministic ±4% tonal micro-jitter per cell.
      const jitter = 0.96 + hashCoord(gx, gy, layerIndexSeed, seed) * 0.08;
      const jR = layerTintR * jitter;
      const jG = layerTintG * jitter;
      const jB = layerTintB * jitter;

      const mask = getMask(gx, gy);
      const hasN = (mask & CARDINAL_N) !== 0;
      const hasE = (mask & CARDINAL_E) !== 0;
      const hasS = (mask & CARDINAL_S) !== 0;
      const hasW = (mask & CARDINAL_W) !== 0;

      // Opaque neighbor occlusion flags for interior face culling & concave AO.
      const occN = isOcc(gx, gy - 1);
      const occE = isOcc(gx + 1, gy);
      const occS = isOcc(gx, gy + 1);
      const occW = isOcc(gx - 1, gy);
      const occNW = isOcc(gx - 1, gy - 1);
      const occNE = isOcc(gx + 1, gy - 1);
      const occSW = isOcc(gx - 1, gy + 1);
      const occSE = isOcc(gx + 1, gy + 1);

      // True 3D concave crease AO for exposed perpendicular faces (top/bottom/left/right).
      const topAoL = computeVertexAo(occNW, false, false);
      const topAoR = computeVertexAo(occNE, false, false);
      const topAo: [number, number, number, number] = [topAoL, topAoR, topAoR, topAoL];

      const botAoL = computeVertexAo(occSW, false, false);
      const botAoR = computeVertexAo(occSE, false, false);
      const bottomAo: [number, number, number, number] = [botAoL, botAoR, botAoR, botAoL];

      const rightAoB = computeVertexAo(occSE, false, false);
      const rightAoT = computeVertexAo(occNE, false, false);
      const rightAo: [number, number, number, number] = [rightAoB, rightAoB, rightAoT, rightAoT];

      const leftAoB = computeVertexAo(occSW, false, false);
      const leftAoT = computeVertexAo(occNW, false, false);
      const leftAo: [number, number, number, number] = [leftAoB, leftAoB, leftAoT, leftAoT];

      // Subtle grounding gradient for vertical faces without creating coplanar stripes.
      const frontShade: [number, number, number, number] = [
        occS ? 0.94 : 0.90,
        occS ? 0.94 : 0.90,
        occN ? 0.98 : 1.03,
        occN ? 0.98 : 1.03,
      ];

      switch (code) {
        case TileCode.STONE: {
          const bodyCol = tintLinear(stoneBase, jR, jG, jB);
          const capCol = tintLinear(stoneTop, jR, jG, jB);
          pushBox(solid, x0, x1, y0, y1, z0, z1, bodyCol, {
            skipN: occN,
            skipS: occS,
            skipE: occE,
            skipW: occW,
            topColor: capCol,
            topAo,
            bottomAo,
            rightAo,
            leftAo,
            frontShade,
          });

          // Crisp beveled cap rim on exposed top edge.
          if (!hasN && !occN) {
            const ovW = !hasW ? 0.028 : 0;
            const ovE = !hasE ? 0.028 : 0;
            const ovZ = 0.028;
            pushBox(
              solid,
              x0 - ovW,
              x1 + ovE,
              y1 - 0.14,
              y1 + 0.018,
              z0 - ovZ,
              z1 + ovZ,
              tintLinear(capCol, 1.06, 1.06, 1.06),
              {
                skipS: false,
                skipE: hasE && !ovE,
                skipW: hasW && !ovW,
                topColor: tintLinear(capCol, 1.12, 1.12, 1.12),
                sideColor: tintLinear(capCol, 0.90, 0.91, 0.95),
              }
            );
          }

          // Subtle architectural mortar groove on occasional front stone faces for handcrafted texture.
          if (hashCoord(gx, gy, 17, seed) > 0.62) {
            const lipW = 0.68;
            const lipH = 0.07;
            const lx = x0 + 0.14 + hashCoord(gx, gy, 29, seed) * 0.12;
            const ly = y0 + 0.24 + hashCoord(gx, gy, 37, seed) * 0.42;
            pushQuad(
              solid,
              lx, ly, z1 + 0.008,
              lx + lipW * 0.85, ly, z1 + 0.008,
              lx + lipW * 0.85, ly + lipH, z1 + 0.008,
              lx, ly + lipH, z1 + 0.008,
              0, 0, 1,
              tintLinear(bodyCol, 0.78, 0.79, 0.84)
            );
          }
          break;
        }

        case TileCode.GRASS: {
          const coreCol = tintLinear(grassCore, jR, jG, jB);
          const turfCol = tintLinear(grassTop, jR, jG, jB);
          pushBox(solid, x0, x1, y0, y1, z0, z1, coreCol, {
            skipN: occN,
            skipS: occS,
            skipE: occE,
            skipW: occW,
            topColor: turfCol,
            topAo,
            bottomAo,
            rightAo,
            leftAo,
            frontShade: [
              occS ? 0.92 : 0.86,
              occS ? 0.92 : 0.86,
              !hasN && !occN ? 0.78 : 0.96, // overhang shadow under grass cap!
              !hasN && !occN ? 0.78 : 0.96,
            ],
          });

          // Vibrant overhanging grass cap slab when top is exposed.
          if (!hasN && !occN) {
            const ovW = !hasW ? 0.042 : 0;
            const ovE = !hasE ? 0.042 : 0;
            const ovZ = 0.042;
            pushBox(
              solid,
              x0 - ovW,
              x1 + ovE,
              y1 - 0.21,
              y1 + 0.024,
              z0 - ovZ,
              z1 + ovZ,
              turfCol,
              {
                skipE: hasE && !ovE,
                skipW: hasW && !ovW,
                topColor: tintLinear(turfCol, 1.12, 1.14, 1.08),
                sideColor: tintLinear(turfCol, 0.84, 0.88, 0.85),
                bottomColor: tintLinear(turfCol, 0.56, 0.62, 0.56),
              }
            );
            // Stepped front tuft lip for unmistakable voxel charm.
            const tuftCount = 2;
            for (let t = 0; t < tuftCount; t++) {
              const th = 0.09 + hashCoord(gx, gy, 51 + t, seed) * 0.09;
              const tw = 0.26 + hashCoord(gx, gy, 61 + t, seed) * 0.14;
              const tx = x0 + 0.08 + t * 0.44;
              pushBox(
                solid,
                tx,
                Math.min(x1 - 0.04, tx + tw),
                y1 - 0.21 - th,
                y1 - 0.20,
                z1 + 0.005,
                z1 + ovZ + 0.002,
                tintLinear(turfCol, 0.92, 0.95, 0.92),
                { skipBack: true, skipN: true }
              );
            }
          }
          break;
        }

        case TileCode.ICE: {
          const bodyCol = tintLinear(iceCore, jR, jG, jB);
          const capCol = tintLinear(iceTop, jR, jG, jB);
          const edgeCol = tintLinear(iceEdge, jR, jG, jB);
          pushBox(solid, x0, x1, y0, y1, z0, z1, bodyCol, {
            skipN: occN,
            skipS: occS,
            skipE: occE,
            skipW: occW,
            topColor: capCol,
            sideColor: tintLinear(bodyCol, 1.08, 1.14, 1.22),
            topAo,
            bottomAo,
            rightAo,
            leftAo,
            frontShade: [0.95, 0.95, 1.08, 1.08],
          });

          // Crystalline bright edge bevels & shimmer highlight band.
          if (!hasN && !occN) {
            const ovW = !hasW ? 0.02 : 0;
            const ovE = !hasE ? 0.02 : 0;
            pushBox(
              solid,
              x0 - ovW,
              x1 + ovE,
              y1 - 0.11,
              y1 + 0.015,
              z0 - 0.02,
              z1 + 0.02,
              edgeCol,
              {
                skipE: hasE && !ovE,
                skipW: hasW && !ovW,
                topColor: edgeCol,
              }
            );
          }
          // Bright diagonal facet sheen on front face.
          pushQuad(
            solid,
            x0 + 0.14, y0 + 0.22, z1 + 0.012,
            x0 + 0.28, y0 + 0.22, z1 + 0.012,
            x0 + 0.68, y1 - 0.20, z1 + 0.012,
            x0 + 0.54, y1 - 0.20, z1 + 0.012,
            0, 0, 1,
            mixLinear(bodyCol, edgeCol, 0.72)
          );
          pushQuad(
            solid,
            x0 + 0.44, y0 + 0.18, z1 + 0.012,
            x0 + 0.53, y0 + 0.18, z1 + 0.012,
            x0 + 0.84, y1 - 0.34, z1 + 0.012,
            x0 + 0.75, y1 - 0.34, z1 + 0.012,
            0, 0, 1,
            mixLinear(bodyCol, edgeCol, 0.58)
          );
          break;
        }

        case TileCode.ONEWAY: {
          // Crisp timber bridge plank near the top of the cell (centerY + 0.35..0.50).
          const py0 = y0 + 0.85;
          const py1 = y1;
          const ovW = !hasW ? -0.02 : 0;
          const ovE = !hasE ? -0.02 : 0;
          pushBox(
            solid,
            x0 - ovW,
            x1 + ovE,
            py0,
            py1,
            zCenter - halfDepth * 0.86,
            zCenter + halfDepth * 0.86,
            tintLinear(timberBase, jR, jG, jB),
            {
              topColor: tintLinear(timberTop, jR, jG, jB),
              bottomColor: tintLinear(timberDark, jR, jG, jB),
              skipE: hasE,
              skipW: hasW,
            }
          );
          // Iron/timber side brackets under exposed plank ends.
          if (!hasW) {
            pushBox(
              solid,
              x0 + 0.06,
              x0 + 0.22,
              y0 + 0.62,
              py0,
              zCenter - halfDepth * 0.66,
              zCenter + halfDepth * 0.66,
              tintLinear(darkMetal, layerTintR, layerTintG, layerTintB),
              { skipN: true }
            );
          }
          if (!hasE) {
            pushBox(
              solid,
              x1 - 0.22,
              x1 - 0.06,
              y0 + 0.62,
              py0,
              zCenter - halfDepth * 0.66,
              zCenter + halfDepth * 0.66,
              tintLinear(darkMetal, layerTintR, layerTintG, layerTintB),
              { skipN: true }
            );
          }
          // Subtle top plank divider seam.
          pushBox(
            solid,
            x0 + 0.46,
            x0 + 0.54,
            py0 - 0.03,
            py0,
            zCenter - halfDepth * 0.78,
            zCenter + halfDepth * 0.78,
            tintLinear(timberDark, layerTintR, layerTintG, layerTintB),
            { skipN: true }
          );
          break;
        }

        case TileCode.CRUMBLE: {
          const bodyCol = tintLinear(crumbleBase, jR, jG, jB);
          const capCol = tintLinear(crumbleTop, jR, jG, jB);
          const crackCol = tintLinear(crumbleCrack, layerTintR, layerTintG, layerTintB);

          pushBox(solid, x0, x1, y0, y1, z0, z1, bodyCol, {
            skipN: occN,
            skipS: occS,
            skipE: occE,
            skipW: occW,
            topColor: capCol,
            topAo,
            bottomAo,
            rightAo,
            leftAo,
            frontShade: [0.92, 0.92, 1.0, 1.0],
          });

          // Distinct stepped fracture lines so players instantly recognize crumbling blocks.
          pushQuad(
            solid,
            x0 + 0.22, y1 - 0.02, z1 + 0.014,
            x0 + 0.30, y1 - 0.02, z1 + 0.014,
            x0 + 0.52, y0 + 0.48, z1 + 0.014,
            x0 + 0.44, y0 + 0.48, z1 + 0.014,
            0, 0, 1,
            crackCol
          );
          pushQuad(
            solid,
            x0 + 0.44, y0 + 0.50, z1 + 0.014,
            x0 + 0.52, y0 + 0.50, z1 + 0.014,
            x0 + 0.72, y0 + 0.08, z1 + 0.014,
            x0 + 0.64, y0 + 0.08, z1 + 0.014,
            0, 0, 1,
            crackCol
          );
          pushQuad(
            solid,
            x0 + 0.48, y0 + 0.50, z1 + 0.014,
            x0 + 0.84, y0 + 0.66, z1 + 0.014,
            x0 + 0.80, y0 + 0.72, z1 + 0.014,
            x0 + 0.44, y0 + 0.56, z1 + 0.014,
            0, 0, 1,
            crackCol
          );
          if (!occN) {
            pushQuad(
              solid,
              x0 + 0.20, y1 + 0.012, z1 - 0.14,
              x0 + 0.28, y1 + 0.012, z1 - 0.14,
              x0 + 0.76, y1 + 0.012, z0 + 0.18,
              x0 + 0.68, y1 + 0.012, z0 + 0.18,
              0, 1, 0,
              crackCol
            );
          }
          break;
        }

        case TileCode.BOUNCE: {
          // Heavy steel base plate.
          pushBox(
            solid,
            x0 + 0.04,
            x1 - 0.04,
            y0,
            y0 + 0.26,
            zCenter - halfDepth * 0.88,
            zCenter + halfDepth * 0.88,
            tintLinear(bounceBase, jR, jG, jB),
            { topColor: tintLinear(bounceBase, 1.15, 1.15, 1.20) }
          );
          // Dark spring piston shaft.
          pushBox(
            solid,
            x0 + 0.28,
            x1 - 0.28,
            y0 + 0.26,
            y0 + 0.62,
            zCenter - halfDepth * 0.46,
            zCenter + halfDepth * 0.46,
            tintLinear(bouncePiston, layerTintR, layerTintG, layerTintB)
          );
          // Coil collar accent.
          pushBox(
            solid,
            x0 + 0.20,
            x1 - 0.20,
            y0 + 0.39,
            y0 + 0.49,
            zCenter - halfDepth * 0.56,
            zCenter + halfDepth * 0.56,
            tintLinear(accentCol, 0.85, 0.85, 0.85)
          );
          // Glowing biome-accent spring cap pad.
          pushBox(
            emissive,
            x0 + 0.05,
            x1 - 0.05,
            y0 + 0.62,
            y0 + 0.88,
            zCenter - halfDepth * 0.84,
            zCenter + halfDepth * 0.84,
            accentCol,
            {
              topColor: mixLinear(accentCol, bounceCapHi, 0.55),
              sideColor: tintLinear(accentCol, 0.90, 0.90, 0.90),
            }
          );
          break;
        }

        case TileCode.CRATE: {
          const woodCol = tintLinear(crateWood, jR, jG, jB);
          const goldCol = tintLinear(crateGold, layerTintR, layerTintG, layerTintB);
          const darkCol = tintLinear(crateDark, layerTintR, layerTintG, layerTintB);

          // Full 1x1 solid core so interior face culling against stones/crates has zero gaps.
          pushBox(solid, x0, x1, y0, y1, z0, z1, woodCol, {
            skipN: occN,
            skipS: occS,
            skipE: occE,
            skipW: occW,
            topColor: tintLinear(woodCol, 1.12, 1.08, 1.02),
            topAo,
            bottomAo,
            rightAo,
            leftAo,
            frontShade,
          });

          // Crisp golden border trim frames + diagonal cross-brace on front face (and top if exposed).
          const fw = 0.11;
          const tz = z1 + 0.014;
          // Front border bars
          pushQuad(solid, x0, y0, tz, x1, y0, tz, x1, y0 + fw, tz, x0, y0 + fw, tz, 0, 0, 1, goldCol);
          pushQuad(solid, x0, y1 - fw, tz, x1, y1 - fw, tz, x1, y1, tz, x0, y1, tz, 0, 0, 1, goldCol);
          pushQuad(solid, x0, y0 + fw, tz, x0 + fw, y0 + fw, tz, x0 + fw, y1 - fw, tz, x0, y1 - fw, tz, 0, 0, 1, goldCol);
          pushQuad(solid, x1 - fw, y0 + fw, tz, x1, y0 + fw, tz, x1, y1 - fw, tz, x1 - fw, y1 - fw, tz, 0, 0, 1, goldCol);
          // Front diagonal brace
          pushQuad(
            solid,
            x0 + fw, y0 + fw + 0.02, tz - 0.004,
            x0 + fw + 0.12, y0 + fw + 0.02, tz - 0.004,
            x1 - fw, y1 - fw - 0.02, tz - 0.004,
            x1 - fw - 0.12, y1 - fw - 0.02, tz - 0.004,
            0, 0, 1,
            goldCol
          );
          // Dark plank grooves inside crate
          pushQuad(
            solid,
            x0 + fw, y0 + 0.34, tz - 0.008,
            x1 - fw, y0 + 0.34, tz - 0.008,
            x1 - fw, y0 + 0.38, tz - 0.008,
            x0 + fw, y0 + 0.38, tz - 0.008,
            0, 0, 1,
            darkCol
          );
          pushQuad(
            solid,
            x0 + fw, y0 + 0.62, tz - 0.008,
            x1 - fw, y0 + 0.62, tz - 0.008,
            x1 - fw, y0 + 0.66, tz - 0.008,
            x0 + fw, y0 + 0.66, tz - 0.008,
            0, 0, 1,
            darkCol
          );
          // Back border bars
          const bz = z0 - 0.012;
          pushQuad(solid, x1, y0, bz, x0, y0, bz, x0, y0 + fw, bz, x1, y0 + fw, bz, 0, 0, -1, tintLinear(goldCol, 0.85, 0.85, 0.85));
          pushQuad(solid, x1, y1 - fw, bz, x0, y1 - fw, bz, x0, y1, bz, x1, y1, bz, 0, 0, -1, tintLinear(goldCol, 0.85, 0.85, 0.85));

          if (!occN) {
            const ty = y1 + 0.012;
            pushQuad(solid, x0, ty, z1, x1, ty, z1, x1, ty, z1 - fw, x0, ty, z1 - fw, 0, 1, 0, goldCol);
            pushQuad(solid, x0, ty, z0 + fw, x1, ty, z0 + fw, x1, ty, z0, x0, ty, z0, 0, 1, 0, goldCol);
            pushQuad(solid, x0, ty, z1 - fw, x0 + fw, ty, z1 - fw, x0 + fw, ty, z0 + fw, x0, ty, z0 + fw, 0, 1, 0, goldCol);
            pushQuad(solid, x1 - fw, ty, z1 - fw, x1, ty, z1 - fw, x1, ty, z0 + fw, x1 - fw, ty, z0 + fw, 0, 1, 0, goldCol);
          }
          break;
        }

        case TileCode.LAVA: {
          // Recessed molten base block.
          const lz0 = z0 + 0.03;
          const lz1 = z1 - 0.03;
          pushBox(emissive, x0, x1, y0, y1 - 0.24, lz0, lz1, lavaDeep, {
            topColor: lavaBright,
            sideColor: mixLinear(lavaDeep, lavaBright, 0.55),
            skipE: getCode(gx + 1, gy) === TileCode.LAVA,
            skipW: getCode(gx - 1, gy) === TileCode.LAVA,
          });
          // Separate slightly brighter molten glowing surface strip on top.
          const stripJitter = hashCoord(gx, gy, 91, seed) * 0.04;
          pushBox(
            emissive,
            x0,
            x1,
            y1 - 0.26,
            y1 - 0.16 + stripJitter,
            lz0 + 0.01,
            lz1 - 0.01,
            lavaBright,
            {
              topColor: mixLinear(lavaBright, lavaHot, 0.65),
              skipE: getCode(gx + 1, gy) === TileCode.LAVA,
              skipW: getCode(gx - 1, gy) === TileCode.LAVA,
            }
          );
          break;
        }

        case TileCode.PILLAR: {
          // Recessed architectural column: width 0.72, depth 0.66 centered in cell.
          const px0 = x0 + 0.14;
          const px1 = x1 - 0.14;
          const pz0 = zCenter - 0.33;
          const pz1 = zCenter + 0.33;
          const col = tintLinear(pillarBase, jR, jG, jB);

          pushBox(solid, px0, px1, y0, y1, pz0, pz1, col, {
            skipN: hasN,
            skipS: hasS,
            sideColor: tintLinear(col, 0.84, 0.85, 0.90),
          });
          // Vertical fluted rib center accent on front/back.
          pushBox(
            solid,
            x0 + 0.37,
            x1 - 0.37,
            y0,
            y1,
            pz1,
            pz1 + 0.04,
            tintLinear(col, 1.14, 1.14, 1.16),
            { skipBack: true, skipN: hasN, skipS: hasS }
          );
          // Flared capital when top is exposed.
          if (!hasN) {
            pushBox(
              solid,
              x0 + 0.04,
              x1 - 0.04,
              y1 - 0.16,
              y1,
              zCenter - 0.42,
              zCenter + 0.42,
              tintLinear(col, 1.22, 1.22, 1.25)
            );
          }
          // Stepped plinth base when bottom is exposed.
          if (!hasS) {
            pushBox(
              solid,
              x0 + 0.04,
              x1 - 0.04,
              y0,
              y0 + 0.16,
              zCenter - 0.42,
              zCenter + 0.42,
              tintLinear(col, 1.15, 1.15, 1.18)
            );
          }
          break;
        }

        default:
          break;
      }
    }
  }

  return {
    positions: new Float32Array(solid.positions),
    normals: new Float32Array(solid.normals),
    colors: new Float32Array(solid.colors),
    indices: new Uint32Array(solid.indices),
    triangleCount: Math.floor(solid.indices.length / 3),
    emissivePositions: new Float32Array(emissive.positions),
    emissiveNormals: new Float32Array(emissive.normals),
    emissiveColors: new Float32Array(emissive.colors),
    emissiveIndices: new Uint32Array(emissive.indices),
    emissiveTriangleCount: Math.floor(emissive.indices.length / 3),
  };
}

/**
 * Converts plain typed-array ChunkMeshData into a Three.js BufferGeometry.
 */
export function createThreeGeometryFromChunkData(
  data: ChunkMeshData
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(data.colors, 3));
  geo.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Converts glowing sub-mesh buffers (lava surface, bounce pads) into a BufferGeometry,
 * or returns null when this chunk contains no emissive blocks.
 */
export function createThreeEmissiveGeometryFromChunkData(
  data: ChunkMeshData
): THREE.BufferGeometry | null {
  if (data.emissiveTriangleCount <= 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    "position",
    new THREE.BufferAttribute(data.emissivePositions, 3)
  );
  geo.setAttribute(
    "normal",
    new THREE.BufferAttribute(data.emissiveNormals, 3)
  );
  geo.setAttribute(
    "color",
    new THREE.BufferAttribute(data.emissiveColors, 3)
  );
  geo.setIndex(new THREE.BufferAttribute(data.emissiveIndices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}
