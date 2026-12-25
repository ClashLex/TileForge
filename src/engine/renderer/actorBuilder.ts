import * as THREE from "three";
import type {
  BiomeDef,
  CustomVoxelSprite,
  EntityArchetype,
  TileType,
} from "@/engine/types";

export type AnimatedTileKind = Extract<
  TileType,
  | "coin"
  | "portal"
  | "spawn"
  | "torch"
  | "checkpoint"
  | "key"
  | "power_boots"
  | "power_shield"
>;

export interface ActorLibrary {
  sharedBox: THREE.BoxGeometry;
  buildPlayer(colorHex: string): THREE.Group;
  buildEntity(
    archetype: EntityArchetype,
    colorHex: string,
    isBoss?: boolean
  ): THREE.Group;
  buildCustomVoxelMesh(
    sprite: CustomVoxelSprite,
    anchorBottom?: boolean
  ): THREE.Group;
  attachBossCrown(group: THREE.Group, topY?: number): void;
  buildShieldBubble(): THREE.Group;
  buildAnimatedTile(kind: AnimatedTileKind, biome: BiomeDef): THREE.Group;
  dispose(): void;
}

/**
 * Volume-preserving spring squash & stretch helper.
 * Preserves `scaleX * scaleY * scaleZ === 1` (relative to `group.userData.baseScale`).
 */
export function applySquashStretch(
  group: THREE.Object3D,
  scaleY: number
): void {
  const clampedY = Math.max(0.5, Math.min(1.85, scaleY));
  const sxz = 1 / Math.sqrt(Math.max(0.5, clampedY));
  const base =
    typeof group.userData.baseScale === "number" ? group.userData.baseScale : 1;
  group.scale.set(base * sxz, base * clampedY, base * sxz);
}

/**
 * Creates a reusable actor & animated-tile factory backed by a single shared unit
 * BoxGeometry and cached MeshStandardMaterials for fast draw calls and clean disposal.
 */
export function createActorLibrary(): ActorLibrary {
  const sharedBox = new THREE.BoxGeometry(1, 1, 1);
  const shieldGeo = new THREE.IcosahedronGeometry(0.68, 1);
  const shieldEdgesGeo = new THREE.EdgesGeometry(shieldGeo);
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();
  const ownedMaterials: THREE.Material[] = [];
  let disposed = false;

  const getMat = (
    colorHex: string | number,
    opts?: {
      roughness?: number;
      metalness?: number;
      emissive?: string | number;
      emissiveIntensity?: number;
      transparent?: boolean;
      opacity?: number;
    }
  ): THREE.MeshStandardMaterial => {
    const colKey =
      typeof colorHex === "number"
        ? colorHex.toString(16).padStart(6, "0")
        : colorHex.toLowerCase();
    const emKey =
      opts?.emissive === undefined
        ? "none"
        : typeof opts.emissive === "number"
        ? opts.emissive.toString(16).padStart(6, "0")
        : opts.emissive.toLowerCase();
    const r = opts?.roughness ?? 0.62;
    const m = opts?.metalness ?? 0.08;
    const ei = opts?.emissiveIntensity ?? 0;
    const tr = opts?.transparent ? 1 : 0;
    const op = opts?.opacity ?? 1;
    const key = `${colKey}|${r}|${m}|${emKey}|${ei}|${tr}|${op}`;

    const existing = materialCache.get(key);
    if (existing) return existing;

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(colorHex),
      roughness: r,
      metalness: m,
      emissive:
        opts?.emissive !== undefined
          ? new THREE.Color(opts.emissive)
          : new THREE.Color(0x000000),
      emissiveIntensity: ei,
      transparent: Boolean(opts?.transparent),
      opacity: op,
    });
    materialCache.set(key, mat);
    return mat;
  };

  const part = (
    sx: number,
    sy: number,
    sz: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.MeshStandardMaterial,
    castShadow = true,
    receiveShadow = false
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(sharedBox, mat);
    mesh.scale.set(sx, sy, sz);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  };

  const buildPlayer = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_player";
    root.userData.anchorBottom = true;

    const rig = new THREE.Group();
    rig.name = "player_rig";
    root.add(rig);
    root.userData.rig = rig;

    const bodyMat = getMat(colorHex, { roughness: 0.48, metalness: 0.14 });
    const darkMat = getMat(0x1f2937, { roughness: 0.72, metalness: 0.18 });
    const bootMat = getMat(0x111827, { roughness: 0.65, metalness: 0.25 });
    const packMat = getMat(0x334155, { roughness: 0.62, metalness: 0.28 });
    const goldMat = getMat(0xfbbf24, {
      roughness: 0.35,
      metalness: 0.65,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.22,
    });
    const visorBase = getMat(0x0f172a, { roughness: 0.28, metalness: 0.4 });
    const eyeMat = getMat(0x99f6e4, {
      roughness: 0.15,
      metalness: 0.1,
      emissive: 0x5eead4,
      emissiveIntensity: 1.35,
    });
    const crestHi = getMat(0xfef3c7, {
      roughness: 0.35,
      metalness: 0.15,
      emissive: colorHex,
      emissiveIntensity: 0.2,
    });

    // Animated legs pivoted at hip so swings look natural.
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.14, 0.28, 0);
    leftLeg.add(part(0.19, 0.20, 0.21, 0, -0.10, 0, darkMat));
    leftLeg.add(part(0.21, 0.10, 0.25, 0, -0.23, 0.02, bootMat));
    rig.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.14, 0.28, 0);
    rightLeg.add(part(0.19, 0.20, 0.21, 0, -0.10, 0, darkMat));
    rightLeg.add(part(0.21, 0.10, 0.25, 0, -0.23, 0.02, bootMat));
    rig.add(rightLeg);

    // Torso & utility belt
    rig.add(part(0.50, 0.33, 0.33, 0, 0.46, 0, bodyMat));
    rig.add(part(0.54, 0.09, 0.36, 0, 0.31, 0, darkMat));
    rig.add(part(0.15, 0.09, 0.06, 0, 0.31, 0.19, goldMat, false));

    // Tiny swinging arms
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.32, 0.56, 0);
    leftArm.add(part(0.14, 0.26, 0.16, 0, -0.11, 0, bodyMat));
    rig.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.32, 0.56, 0);
    rightArm.add(part(0.14, 0.26, 0.16, 0, -0.11, 0, bodyMat));
    rig.add(rightArm);

    // Backpack with glowing power strip
    rig.add(part(0.36, 0.28, 0.18, 0, 0.48, -0.23, packMat));
    rig.add(part(0.18, 0.10, 0.05, 0, 0.49, -0.32, eyeMat, false));

    // Head, visor strip, and bright eyes
    rig.add(part(0.46, 0.34, 0.38, 0, 0.78, 0.01, bodyMat));
    rig.add(part(0.42, 0.16, 0.08, 0, 0.77, 0.19, visorBase, false));
    rig.add(part(0.10, 0.08, 0.05, -0.10, 0.77, 0.23, eyeMat, false));
    rig.add(part(0.10, 0.08, 0.05, 0.10, 0.77, 0.23, eyeMat, false));

    // Crest cap silhouette
    rig.add(part(0.24, 0.12, 0.44, 0, 0.99, 0.02, crestHi));
    rig.add(part(0.12, 0.14, 0.30, 0, 1.07, -0.05, goldMat));

    root.userData.leftLeg = leftLeg;
    root.userData.rightLeg = rightLeg;
    root.userData.leftArm = leftArm;
    root.userData.rightArm = rightArm;
    return root;
  };

  const buildSlime = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_slime";
    root.userData.anchorBottom = true;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const outerMat = getMat(colorHex, {
      roughness: 0.26,
      metalness: 0.05,
      emissive: colorHex,
      emissiveIntensity: 0.14,
      transparent: true,
      opacity: 0.92,
    });
    const innerMat = getMat(colorHex, {
      roughness: 0.4,
      metalness: 0.1,
      emissive: colorHex,
      emissiveIntensity: 0.38,
    });
    const eyeMat = getMat(0xf8fafc, {
      roughness: 0.15,
      emissive: 0xffffff,
      emissiveIntensity: 0.85,
    });
    const pupilMat = getMat(0x0f172a, { roughness: 0.25 });

    // Tiered rounded voxel cube silhouette
    rig.add(part(0.94, 0.46, 0.86, 0, 0.23, 0, outerMat));
    rig.add(part(0.84, 0.28, 0.78, 0, 0.56, 0, outerMat));
    rig.add(part(0.62, 0.16, 0.58, 0, 0.76, 0, outerMat));
    // Inner glowing nucleus
    rig.add(part(0.46, 0.34, 0.42, 0, 0.34, 0, innerMat, false));
    // Bright eyes + pupils
    rig.add(part(0.16, 0.18, 0.06, -0.20, 0.48, 0.42, eyeMat, false));
    rig.add(part(0.16, 0.18, 0.06, 0.20, 0.48, 0.42, eyeMat, false));
    rig.add(part(0.08, 0.10, 0.04, -0.20, 0.46, 0.45, pupilMat, false));
    rig.add(part(0.08, 0.10, 0.04, 0.20, 0.46, 0.45, pupilMat, false));
    return root;
  };

  const buildDrone = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_drone";
    root.userData.anchorBottom = false;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const hullMat = getMat(0x334155, { roughness: 0.42, metalness: 0.58 });
    const trimMat = getMat(colorHex, {
      roughness: 0.38,
      metalness: 0.32,
      emissive: colorHex,
      emissiveIntensity: 0.25,
    });
    const lensMat = getMat(0xfffbeb, {
      roughness: 0.1,
      emissive: colorHex,
      emissiveIntensity: 1.8,
    });
    const bladeMat = getMat(0x94a3b8, { roughness: 0.35, metalness: 0.72 });

    // Tilted diamond core
    const core = new THREE.Group();
    core.rotation.set(Math.PI / 4, 0, Math.PI / 4);
    core.add(part(0.54, 0.54, 0.54, 0, 0, 0, hullMat));
    core.add(part(0.60, 0.18, 0.60, 0, 0, 0, trimMat));
    rig.add(core);

    // Side thruster pods
    rig.add(part(0.18, 0.24, 0.32, -0.44, -0.02, 0, hullMat));
    rig.add(part(0.18, 0.24, 0.32, 0.44, -0.02, 0, hullMat));

    // Glowing front lens
    rig.add(part(0.24, 0.20, 0.12, 0, 0, 0.34, hullMat, false));
    rig.add(part(0.16, 0.12, 0.08, 0, 0, 0.40, lensMat, false));

    // Spinning top rotor bar
    const rotor = new THREE.Group();
    rotor.position.set(0, 0.48, 0);
    rotor.add(part(0.10, 0.14, 0.10, 0, -0.05, 0, hullMat));
    rotor.add(part(0.96, 0.05, 0.13, 0, 0.02, 0, bladeMat));
    rotor.add(part(0.13, 0.05, 0.96, 0, 0.02, 0, bladeMat));
    rig.add(rotor);
    root.userData.rotor = rotor;
    return root;
  };

  const buildBat = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_bat";
    root.userData.anchorBottom = false;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const bodyMat = getMat(0x1e293b, { roughness: 0.68, metalness: 0.12 });
    const wingMat = getMat(colorHex, {
      roughness: 0.45,
      metalness: 0.15,
      emissive: colorHex,
      emissiveIntensity: 0.18,
    });
    const eyeMat = getMat(0xfef08a, {
      roughness: 0.15,
      emissive: 0xfacc15,
      emissiveIntensity: 1.5,
    });

    // Core & ears
    rig.add(part(0.38, 0.36, 0.36, 0, 0, 0, bodyMat));
    rig.add(part(0.11, 0.16, 0.10, -0.12, 0.24, 0.02, wingMat));
    rig.add(part(0.11, 0.16, 0.10, 0.12, 0.24, 0.02, wingMat));

    // Glowing eyes
    rig.add(part(0.08, 0.08, 0.05, -0.09, 0.04, 0.19, eyeMat, false));
    rig.add(part(0.08, 0.08, 0.05, 0.09, 0.04, 0.19, eyeMat, false));

    // Hinged voxel wings
    const leftWing = new THREE.Group();
    leftWing.position.set(-0.18, 0.04, 0);
    leftWing.add(part(0.26, 0.22, 0.08, -0.13, 0.04, 0, wingMat));
    leftWing.add(part(0.26, 0.18, 0.06, -0.35, 0.10, 0, wingMat));
    leftWing.add(part(0.18, 0.12, 0.05, -0.52, 0.02, 0, bodyMat));
    rig.add(leftWing);

    const rightWing = new THREE.Group();
    rightWing.position.set(0.18, 0.04, 0);
    rightWing.add(part(0.26, 0.22, 0.08, 0.13, 0.04, 0, wingMat));
    rightWing.add(part(0.26, 0.18, 0.06, 0.35, 0.10, 0, wingMat));
    rightWing.add(part(0.18, 0.12, 0.05, 0.52, 0.02, 0, bodyMat));
    rig.add(rightWing);

    root.userData.leftWing = leftWing;
    root.userData.rightWing = rightWing;
    return root;
  };

  const buildGolem = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_golem";
    root.userData.anchorBottom = true;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const stoneMat = getMat(0x475569, { roughness: 0.82, metalness: 0.18 });
    const armorMat = getMat(colorHex, {
      roughness: 0.58,
      metalness: 0.26,
      emissive: colorHex,
      emissiveIntensity: 0.14,
    });
    const eyeMat = getMat(0xfef08a, {
      roughness: 0.1,
      emissive: 0xf97316,
      emissiveIntensity: 1.7,
    });

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.22, 0.28, 0);
    leftLeg.add(part(0.28, 0.28, 0.36, 0, -0.14, 0, stoneMat));
    rig.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.22, 0.28, 0);
    rightLeg.add(part(0.28, 0.28, 0.36, 0, -0.14, 0, stoneMat));
    rig.add(rightLeg);

    // Massive chest + bulky armored shoulders
    rig.add(part(0.76, 0.44, 0.54, 0, 0.50, 0, stoneMat));
    rig.add(part(0.32, 0.16, 0.08, 0, 0.50, 0.28, armorMat, false));
    rig.add(part(0.26, 0.34, 0.50, -0.46, 0.59, 0, armorMat));
    rig.add(part(0.26, 0.34, 0.50, 0.46, 0.59, 0, armorMat));

    // Heavy fists
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.48, 0.44, 0);
    leftArm.add(part(0.22, 0.36, 0.28, 0, -0.18, 0.04, stoneMat));
    rig.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.48, 0.44, 0);
    rightArm.add(part(0.22, 0.36, 0.28, 0, -0.18, 0.04, stoneMat));
    rig.add(rightArm);

    // Heavy brow head & glowing eyes
    rig.add(part(0.48, 0.28, 0.42, 0, 0.86, 0.04, stoneMat));
    rig.add(part(0.13, 0.07, 0.06, -0.11, 0.86, 0.25, eyeMat, false));
    rig.add(part(0.13, 0.07, 0.06, 0.11, 0.86, 0.25, eyeMat, false));

    root.userData.leftLeg = leftLeg;
    root.userData.rightLeg = rightLeg;
    root.userData.leftArm = leftArm;
    root.userData.rightArm = rightArm;
    return root;
  };

  const buildCompanion = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_companion";
    root.userData.anchorBottom = true;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const shellMat = getMat(0xf1f5f9, { roughness: 0.42, metalness: 0.12 });
    const tealMat = getMat(colorHex, {
      roughness: 0.35,
      metalness: 0.15,
      emissive: colorHex,
      emissiveIntensity: 0.32,
    });
    const crossMat = getMat(0x99f6e4, {
      roughness: 0.15,
      emissive: colorHex,
      emissiveIntensity: 1.45,
    });
    const eyeMat = getMat(0x0f172a, { roughness: 0.25 });

    // Little stub legs
    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.15, 0.18, 0);
    leftLeg.add(part(0.18, 0.18, 0.20, 0, -0.09, 0, tealMat));
    rig.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.15, 0.18, 0);
    rightLeg.add(part(0.18, 0.18, 0.20, 0, -0.09, 0, tealMat));
    rig.add(rightLeg);

    // Friendly plump white medic shell + visor eyes
    rig.add(part(0.66, 0.56, 0.56, 0, 0.46, 0, shellMat));
    rig.add(part(0.70, 0.10, 0.60, 0, 0.30, 0, tealMat));
    rig.add(part(0.10, 0.12, 0.05, -0.14, 0.54, 0.29, eyeMat, false));
    rig.add(part(0.10, 0.12, 0.05, 0.14, 0.54, 0.29, eyeMat, false));
    // Front medic emblem cross
    rig.add(part(0.20, 0.07, 0.05, 0, 0.30, 0.31, crossMat, false));
    rig.add(part(0.07, 0.20, 0.05, 0, 0.30, 0.31, crossMat, false));

    // Floating cap with bright glowing cross halo
    const halo = new THREE.Group();
    halo.position.set(0, 0.90, 0);
    halo.add(part(0.46, 0.10, 0.42, 0, 0, 0, tealMat));
    halo.add(part(0.28, 0.08, 0.08, 0, 0.10, 0, crossMat, false));
    halo.add(part(0.08, 0.08, 0.28, 0, 0.10, 0, crossMat, false));
    rig.add(halo);

    root.userData.leftLeg = leftLeg;
    root.userData.rightLeg = rightLeg;
    root.userData.halo = halo;
    return root;
  };

  const buildCrystal = (colorHex: string): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_crystal";
    root.userData.anchorBottom = false;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const coreMat = getMat(colorHex, {
      roughness: 0.15,
      metalness: 0.25,
      emissive: colorHex,
      emissiveIntensity: 1.35,
    });
    const highlightMat = getMat(0xfef9c3, {
      roughness: 0.1,
      metalness: 0.1,
      emissive: 0xfde047,
      emissiveIntensity: 1.6,
    });

    // Glowing rotated diamond orb
    const diamond = new THREE.Group();
    diamond.rotation.set(Math.PI / 4, 0, Math.PI / 4);
    diamond.add(part(0.50, 0.50, 0.50, 0, 0, 0, coreMat, false));
    rig.add(diamond);

    const outerRing = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2;
      const shard = part(
        0.13,
        0.13,
        0.13,
        Math.cos(angle) * 0.52,
        Math.sin(angle) * 0.08,
        Math.sin(angle) * 0.52,
        highlightMat,
        false
      );
      shard.rotation.set(Math.PI / 4, angle, Math.PI / 4);
      outerRing.add(shard);
    }
    rig.add(outerRing);
    root.userData.outerRing = outerRing;
    root.userData.diamond = diamond;
    return root;
  };

  const attachBossCrown = (group: THREE.Group, topY?: number): void => {
    const rig = (group.userData.rig as THREE.Group | undefined) ?? group;
    const crownY =
      topY ??
      (typeof group.userData.crownTopY === "number"
        ? group.userData.crownTopY
        : 0.92);

    // Scale boss rig 1.42x and store baseScale so applySquashStretch preserves boss scale
    rig.scale.setScalar(1.42);
    rig.userData.baseScale = 1.42;

    const goldMat = getMat(0xfbbf24, {
      roughness: 0.22,
      metalness: 0.72,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
    });
    const gemMat = getMat(0xef4444, {
      roughness: 0.14,
      metalness: 0.2,
      emissive: 0xf87171,
      emissiveIntensity: 1.5,
    });

    const crown = new THREE.Group();
    crown.name = "boss_crown";
    crown.position.set(0, crownY, 0);
    // Golden band
    crown.add(part(0.46, 0.11, 0.40, 0, 0, 0, goldMat));
    // 3 glowing prongs (left, taller center, right)
    crown.add(part(0.10, 0.17, 0.10, -0.16, 0.12, 0.12, goldMat, false));
    crown.add(part(0.11, 0.23, 0.11, 0, 0.15, 0.14, goldMat, false));
    crown.add(part(0.10, 0.17, 0.10, 0.16, 0.12, 0.12, goldMat, false));
    // Back spikes for 3D silhouette
    crown.add(part(0.10, 0.14, 0.10, -0.14, 0.10, -0.13, goldMat, false));
    crown.add(part(0.10, 0.14, 0.10, 0.14, 0.10, -0.13, goldMat, false));
    // Front crimson crown jewel
    crown.add(part(0.10, 0.08, 0.06, 0, 0.02, 0.21, gemMat, false));

    rig.add(crown);
    group.userData.bossCrown = crown;
    group.userData.isBoss = true;
  };

  const buildCustomVoxelMesh = (
    sprite: CustomVoxelSprite,
    anchorBottom = true
  ): THREE.Group => {
    const root = new THREE.Group();
    root.name = "actor_custom_voxel";
    root.userData.anchorBottom = anchorBottom;
    root.userData.isCustomVoxel = true;
    root.userData.crownTopY = anchorBottom ? 0.92 : 0.48;

    const rig = new THREE.Group();
    root.add(rig);
    root.userData.rig = rig;

    const unit = 0.11; // 8 * 0.11 = 0.88 normalized height
    const size = sprite.size || 8;
    const voxels = sprite.voxels;
    const palette = sprite.palette;

    for (let y = 0; y < size; y++) {
      for (let z = 0; z < size; z++) {
        for (let x = 0; x < size; x++) {
          const val = voxels[y * 64 + z * 8 + x] ?? 0;
          if (val <= 0) continue;
          const hex = palette[val - 1] ?? "#f59e0b";
          const mat = getMat(hex, { roughness: 0.46, metalness: 0.14 });
          const px = (x - (size - 1) * 0.5) * unit;
          const py = anchorBottom
            ? (y + 0.5) * unit
            : (y - (size - 1) * 0.5) * unit;
          const pz = (z - (size - 1) * 0.5) * unit;
          rig.add(part(unit, unit, unit, px, py, pz, mat, true, false));
        }
      }
    }
    return root;
  };

  const buildShieldBubble = (): THREE.Group => {
    const group = new THREE.Group();
    group.name = "player_shield_bubble";
    group.position.set(0, 0.54, 0);

    const shellMat = getMat(0x10b981, {
      roughness: 0.12,
      metalness: 0.1,
      emissive: 0x34d399,
      emissiveIntensity: 0.95,
      transparent: true,
      opacity: 0.24,
    });
    shellMat.depthWrite = false;

    const shell = new THREE.Mesh(shieldGeo, shellMat);
    shell.castShadow = false;
    shell.receiveShadow = false;
    group.add(shell);

    const wireMat = new THREE.LineBasicMaterial({
      color: 0x6ee7b7,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
    });
    ownedMaterials.push(wireMat);
    const wire = new THREE.LineSegments(shieldEdgesGeo, wireMat);
    group.add(wire);

    group.userData.shell = shell;
    group.userData.wire = wire;
    return group;
  };

  const buildEntity = (
    archetype: EntityArchetype,
    colorHex: string,
    isBoss = false
  ): THREE.Group => {
    let group: THREE.Group;
    let crownY = 0.90;
    switch (archetype) {
      case "slime":
        group = buildSlime(colorHex);
        crownY = 0.88;
        break;
      case "drone":
        group = buildDrone(colorHex);
        crownY = 0.58;
        break;
      case "bat":
        group = buildBat(colorHex);
        crownY = 0.36;
        break;
      case "golem":
        group = buildGolem(colorHex);
        crownY = 1.04;
        break;
      case "companion":
        group = buildCompanion(colorHex);
        crownY = 1.06;
        break;
      case "crystal":
        group = buildCrystal(colorHex);
        crownY = 0.44;
        break;
      default:
        group = buildSlime(colorHex);
        crownY = 0.88;
        break;
    }
    group.userData.crownTopY = crownY;
    if (isBoss) {
      attachBossCrown(group, crownY);
    }
    return group;
  };

  const buildAnimatedTile = (
    kind: AnimatedTileKind,
    biome: BiomeDef
  ): THREE.Group => {
    const root = new THREE.Group();
    root.name = `tile_${kind}`;

    if (kind === "coin") {
      const gemMat = getMat(0xf59e0b, {
        roughness: 0.16,
        metalness: 0.4,
        emissive: 0xfbbf24,
        emissiveIntensity: 1.05,
      });
      const glintMat = getMat(0xfef3c7, {
        roughness: 0.08,
        metalness: 0.2,
        emissive: 0xfde68a,
        emissiveIntensity: 1.5,
      });
      const spin = new THREE.Group();
      const d1 = part(0.36, 0.36, 0.22, 0, 0, 0, gemMat, false);
      d1.rotation.z = Math.PI / 4;
      const d2 = part(0.20, 0.20, 0.28, 0, 0, 0, glintMat, false);
      d2.rotation.z = Math.PI / 4;
      spin.add(d1, d2);
      root.add(spin);
      root.userData.spin = spin;
      return root;
    }

    if (kind === "portal") {
      const stoneMat = getMat(biome.stoneTop, { roughness: 0.72, metalness: 0.15 });
      const glowMat = getMat(biome.portalColor, {
        roughness: 0.14,
        metalness: 0.1,
        emissive: biome.portalColor,
        emissiveIntensity: 1.6,
        transparent: true,
        opacity: 0.85,
      });
      const rimMat = getMat(0xe0f2fe, {
        roughness: 0.1,
        emissive: biome.portalColor,
        emissiveIntensity: 1.9,
      });
      // Base, pillars, lintel framing 1.15 tall portal gate centered in cell.
      root.add(part(1.06, 0.18, 0.68, 0, -0.41, 0, stoneMat, true, true));
      root.add(part(0.20, 1.06, 0.56, -0.42, 0.12, 0, stoneMat, true));
      root.add(part(0.20, 1.06, 0.56, 0.42, 0.12, 0, stoneMat, true));
      root.add(part(1.08, 0.22, 0.66, 0, 0.68, 0, stoneMat, true));
      // Glowing vortex pane & inner rotating diamond
      const vortex = part(0.64, 0.90, 0.14, 0, 0.12, 0, glowMat, false);
      root.add(vortex);
      const innerRing = new THREE.Group();
      innerRing.position.set(0, 0.12, 0.09);
      const diamond = part(0.30, 0.30, 0.06, 0, 0, 0, rimMat, false);
      diamond.rotation.z = Math.PI / 4;
      innerRing.add(diamond);
      root.add(innerRing);
      root.userData.vortex = vortex;
      root.userData.innerRing = innerRing;
      return root;
    }

    if (kind === "spawn") {
      const baseMat = getMat(0x334155, { roughness: 0.72, metalness: 0.2 });
      const poleMat = getMat(0x94a3b8, { roughness: 0.4, metalness: 0.62 });
      const flagMat = getMat(0x2dd4bf, {
        roughness: 0.35,
        emissive: 0x14b8a6,
        emissiveIntensity: 0.85,
      });
      const tipMat = getMat(0xecfeff, {
        roughness: 0.2,
        emissive: 0x5eead4,
        emissiveIntensity: 1.2,
      });
      root.add(part(0.84, 0.14, 0.64, 0, -0.43, 0, baseMat, true, true));
      root.add(part(0.09, 1.06, 0.09, -0.26, 0.14, 0, poleMat, true));
      const flag = new THREE.Group();
      flag.position.set(-0.21, 0.48, 0);
      flag.add(part(0.56, 0.30, 0.06, 0.28, 0, 0, flagMat, false));
      flag.add(part(0.18, 0.14, 0.08, 0.14, 0.02, 0, tipMat, false));
      root.add(flag);
      root.add(part(0.15, 0.15, 0.15, -0.26, 0.70, 0, tipMat, false));
      root.userData.flag = flag;
      return root;
    }

    if (kind === "checkpoint") {
      const baseMat = getMat(0x1e293b, { roughness: 0.72, metalness: 0.28 });
      const poleMat = getMat(0xcbd5e1, { roughness: 0.35, metalness: 0.65 });
      // Per-instance flag material so Play mode can swap its glow to bright emerald when activated
      const flagMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x64748b),
        roughness: 0.32,
        metalness: 0.15,
        emissive: new THREE.Color(0x0f766e),
        emissiveIntensity: 0.35,
      });
      ownedMaterials.push(flagMat);

      root.add(part(0.76, 0.14, 0.58, 0, -0.43, 0, baseMat, true, true));
      root.add(part(0.08, 1.02, 0.08, -0.22, 0.12, 0, poleMat, true));

      const flag = new THREE.Group();
      flag.position.set(-0.18, 0.42, 0);
      const flagMesh = part(0.52, 0.34, 0.06, 0.26, 0, 0, flagMat, false);
      flag.add(flagMesh);
      root.add(flag);

      const finial = part(0.14, 0.14, 0.14, -0.22, 0.66, 0, flagMat, false);
      finial.rotation.z = Math.PI / 4;
      root.add(finial);

      root.userData.flag = flag;
      root.userData.flagMesh = flagMesh;
      root.userData.flagMat = flagMat;
      return root;
    }

    if (kind === "key") {
      const goldMat = getMat(0xf59e0b, {
        roughness: 0.2,
        metalness: 0.75,
        emissive: 0xfbbf24,
        emissiveIntensity: 0.85,
      });
      const glintMat = getMat(0xfef08a, {
        roughness: 0.12,
        metalness: 0.4,
        emissive: 0xfde047,
        emissiveIntensity: 1.45,
      });
      const spin = new THREE.Group();
      // Hollow square key bow (ring)
      spin.add(part(0.28, 0.07, 0.09, -0.18, 0.12, 0, goldMat, false));
      spin.add(part(0.28, 0.07, 0.09, -0.18, -0.12, 0, goldMat, false));
      spin.add(part(0.07, 0.28, 0.09, -0.30, 0, 0, goldMat, false));
      spin.add(part(0.07, 0.28, 0.09, -0.06, 0, 0, goldMat, false));
      // Shaft + 2 teeth
      spin.add(part(0.42, 0.09, 0.09, 0.15, 0, 0, glintMat, false));
      spin.add(part(0.08, 0.14, 0.08, 0.20, -0.10, 0, goldMat, false));
      spin.add(part(0.08, 0.17, 0.08, 0.32, -0.11, 0, glintMat, false));
      root.add(spin);
      root.userData.spin = spin;
      return root;
    }

    if (kind === "power_boots") {
      const bootMat = getMat(0x0284c7, {
        roughness: 0.3,
        metalness: 0.25,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.65,
      });
      const soleMat = getMat(0x0f172a, { roughness: 0.65, metalness: 0.2 });
      const wingMat = getMat(0xe0f2fe, {
        roughness: 0.12,
        emissive: 0x38bdf8,
        emissiveIntensity: 1.5,
      });
      const hover = new THREE.Group();
      // Left & right winged boots
      for (const sx of [-0.17, 0.17]) {
        const dir = sx < 0 ? -1 : 1;
        hover.add(part(0.18, 0.24, 0.22, sx, 0.04, 0, bootMat, false));
        hover.add(part(0.20, 0.11, 0.28, sx, -0.10, 0.03, soleMat, false));
        // Stepped sky-blue heel wing
        hover.add(part(0.18, 0.10, 0.06, sx + dir * 0.14, 0.10, -0.06, wingMat, false));
        hover.add(part(0.14, 0.08, 0.05, sx + dir * 0.19, 0.18, -0.06, wingMat, false));
      }
      root.add(hover);
      root.userData.hover = hover;
      return root;
    }

    if (kind === "power_shield") {
      const coreMat = getMat(0x10b981, {
        roughness: 0.12,
        metalness: 0.2,
        emissive: 0x34d399,
        emissiveIntensity: 1.4,
      });
      const shellMat = getMat(0x6ee7b7, {
        roughness: 0.1,
        metalness: 0.1,
        emissive: 0x10b981,
        emissiveIntensity: 0.9,
        transparent: true,
        opacity: 0.42,
      });
      const spin = new THREE.Group();
      const core = part(0.26, 0.26, 0.26, 0, 0, 0, coreMat, false);
      core.rotation.set(Math.PI / 4, 0, Math.PI / 4);
      const outer = part(0.46, 0.46, 0.46, 0, 0, 0, shellMat, false);
      outer.rotation.set(Math.PI / 4, Math.PI / 4, 0);
      spin.add(core, outer);
      root.add(spin);
      root.userData.spin = spin;
      return root;
    }

    // Torch sconce
    const ironMat = getMat(0x27272a, { roughness: 0.62, metalness: 0.65 });
    const woodMat = getMat(0x78350f, { roughness: 0.85, metalness: 0.05 });
    const flameOuter = getMat(0xf97316, {
      roughness: 0.2,
      emissive: 0xf97316,
      emissiveIntensity: 1.75,
    });
    const flameInner = getMat(0xfef08a, {
      roughness: 0.1,
      emissive: 0xfacc15,
      emissiveIntensity: 2.2,
    });
    root.add(part(0.24, 0.12, 0.20, 0, -0.24, -0.18, ironMat, false));
    root.add(part(0.13, 0.48, 0.13, 0, -0.04, -0.08, woodMat, false));
    const flame = new THREE.Group();
    flame.position.set(0, 0.28, -0.08);
    flame.add(part(0.22, 0.26, 0.22, 0, 0.06, 0, flameOuter, false));
    flame.add(part(0.13, 0.18, 0.13, 0, 0.12, 0, flameInner, false));
    root.add(flame);
    root.userData.flame = flame;
    return root;
  };

  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    for (const mat of materialCache.values()) {
      mat.dispose();
    }
    materialCache.clear();
    for (const mat of ownedMaterials) {
      mat.dispose();
    }
    ownedMaterials.length = 0;
    shieldEdgesGeo.dispose();
    shieldGeo.dispose();
    sharedBox.dispose();
  };

  return {
    sharedBox,
    buildPlayer,
    buildEntity,
    buildCustomVoxelMesh,
    attachBossCrown,
    buildShieldBubble,
    buildAnimatedTile,
    dispose,
  };
}

/**
 * Standalone helper building a centered 3D voxel mesh from an 8x8x8 CustomVoxelSprite.
 * Prefer `actorLibrary.buildCustomVoxelMesh(...)` inside the engine so materials & unit boxes are shared.
 */
export function buildCustomVoxelMesh(
  sprite: CustomVoxelSprite,
  anchorBottom = true
): THREE.Group {
  const root = new THREE.Group();
  root.name = "actor_custom_voxel";
  root.userData.anchorBottom = anchorBottom;
  root.userData.isCustomVoxel = true;
  root.userData.crownTopY = anchorBottom ? 0.92 : 0.48;

  const rig = new THREE.Group();
  root.add(rig);
  root.userData.rig = rig;

  const unit = 0.11;
  const size = sprite.size || 8;
  const sharedBox = new THREE.BoxGeometry(1, 1, 1);
  const mats = new Map<string, THREE.MeshStandardMaterial>();

  for (let y = 0; y < size; y++) {
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const val = sprite.voxels[y * 64 + z * 8 + x] ?? 0;
        if (val <= 0) continue;
        const hex = sprite.palette[val - 1] ?? "#f59e0b";
        let mat = mats.get(hex);
        if (!mat) {
          mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(hex),
            roughness: 0.46,
            metalness: 0.14,
          });
          mats.set(hex, mat);
        }
        const mesh = new THREE.Mesh(sharedBox, mat);
        mesh.scale.set(unit, unit, unit);
        mesh.position.set(
          (x - (size - 1) * 0.5) * unit,
          anchorBottom
            ? (y + 0.5) * unit
            : (y - (size - 1) * 0.5) * unit,
          (z - (size - 1) * 0.5) * unit
        );
        mesh.castShadow = true;
        rig.add(mesh);
      }
    }
  }
  return root;
}
