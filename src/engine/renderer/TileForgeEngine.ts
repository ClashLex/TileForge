import * as THREE from "three";
import {
  BIOMES,
  DEFAULT_PLAYER_CONFIG,
  TILE_CATALOG,
  isSolidCode,
} from "@/engine/catalog";
import {
  getChunkKey,
  getDirtyChunksForCells,
  hashCoord,
} from "@/engine/grid";
import {
  applySquashStretch,
  createActorLibrary,
  type ActorLibrary,
  type AnimatedTileKind,
} from "@/engine/renderer/actorBuilder";
import {
  LAYER_DEPTH,
  LAYER_Z,
  buildChunkGeometryData,
  createThreeEmissiveGeometryFromChunkData,
  createThreeGeometryFromChunkData,
  type PhaseMeshState,
} from "@/engine/renderer/chunkMesher";
import type {
  ITileForgeEngine,
  OverlayFlags,
} from "@/engine/renderer/engineApi";
import { ParticlePool } from "@/engine/renderer/particlePool";
import {
  CHUNK_SIZE,
  TileCode,
  type BiomeDef,
  type CustomVoxelSprite,
  type EntityArchetype,
  type EntityPlacement,
  type GhostSample,
  type GridPoint,
  type LayerId,
  type LevelDocV1,
  type PackedGhostFrame,
  type PlayerConfig,
  type SimEvent,
  type SimWorld,
  type TileType,
  type TiltPreset,
  type VoxelSpriteTarget,
  type WireColor,
  type WireLink,
} from "@/engine/types";

const LAYER_IDS: readonly LayerId[] = ["bg", "play", "fg"];

const SHADOW_MAP_SIZE = 1536;
const SHADOW_EXTENT = 24;
const CAMERA_DISTANCE = 48;
const MAX_PREVIEW_CELLS = 1200;
const MAX_SHOT_INSTANCES = 64;
const EMBER_COUNT = 72;

const TILT_PRESETS: Record<TiltPreset, { yaw: number; pitch: number }> = {
  classic: { yaw: 16, pitch: 18 },
  diorama: { yaw: 28, pitch: 26 },
  flat: { yaw: 0, pitch: 2 },
};

const WIRE_COLOR_HEX: Record<WireColor, number> = {
  amber: 0xf59e0b,
  teal: 0x2dd4bf,
  crimson: 0xef4444,
  sky: 0x38bdf8,
};

const TILE_COLOR_MAP: Map<string, number> = new Map(
  TILE_CATALOG.map((item) => [item.id, parseInt(item.accentColor.slice(1), 16)])
);

function hasFilledVoxels(sprite?: CustomVoxelSprite): boolean {
  if (!sprite || !sprite.voxels || sprite.voxels.length === 0) return false;
  for (let i = 0; i < sprite.voxels.length; i++) {
    if (sprite.voxels[i] > 0) return true;
  }
  return false;
}

function isCollectibleAnimCode(code: number): boolean {
  return (
    code === TileCode.COIN ||
    code === TileCode.KEY ||
    code === TileCode.POWER_BOOTS ||
    code === TileCode.POWER_SHIELD
  );
}

function isPhaseSensitiveCode(code: number): boolean {
  return (
    code === TileCode.PHASE_RED ||
    code === TileCode.PHASE_BLUE ||
    code === TileCode.SWITCH_ONOFF ||
    code === TileCode.CONVEYOR_R ||
    code === TileCode.CONVEYOR_L
  );
}

interface ChunkEntry {
  cx: number;
  cy: number;
  solidMesh: THREE.Mesh;
  emissiveMesh: THREE.Mesh | null;
}

interface AnimTileEntry {
  idx: number;
  gx: number;
  gy: number;
  kind: AnimatedTileKind;
  group: THREE.Group;
  phase: number;
}

interface WireVisualEntry {
  tubeMat: THREE.MeshBasicMaterial;
  portMats: THREE.MeshBasicMaterial[];
  baseColor: number;
}

interface PlacementPop {
  mesh: THREE.Mesh;
  age: number;
  duration: number;
}

interface PredictedPoint {
  x: number;
  y: number;
}

/**
 * Lightweight self-contained jump-arc predictor (independent of physics.ts)
 * derived directly from PlayerConfig kinematic parameters.
 */
function predictJumpArcLocal(
  originX: number,
  originYWorld: number,
  cfg: PlayerConfig,
  dir: 1 | -1,
  steps = 22
): PredictedPoint[] {
  const h = Math.max(0.5, cfg.jumpHeight);
  const tApex = Math.max(0.12, cfg.timeToApex);
  const speed = Math.max(1, cfg.speed);
  const gravity = (2 * h) / (tApex * tApex);
  const v0 = (2 * h) / tApex;
  const totalT = tApex * 2.35;

  const pts: PredictedPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * totalT;
    const dx = dir * speed * t;
    const dy = v0 * t - 0.5 * gravity * t * t;
    pts.push({ x: originX + dx, y: originYWorld + dy });
  }
  return pts;
}

function makeSkyGradientTexture(biome: BiomeDef): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    const topHex = `#${biome.skyTop.toString(16).padStart(6, "0")}`;
    grad.addColorStop(0, topHex);
    grad.addColorStop(0.62, biome.skyBottom);
    grad.addColorStop(1, topHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 4, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeDropShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(
      size / 2,
      size / 2,
      2,
      size / 2,
      size / 2,
      size / 2
    );
    g.addColorStop(0, "rgba(0, 0, 0, 0.72)");
    g.addColorStop(0.55, "rgba(0, 0, 0, 0.34)");
    g.addColorStop(1, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class TileForgeEngine implements ITileForgeEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.OrthographicCamera;
  private readonly actors: ActorLibrary;
  private readonly particles: ParticlePool;

  // Lights
  private readonly sunLight: THREE.DirectionalLight;
  private readonly sunTarget: THREE.Object3D;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly sunDirNorm = new THREE.Vector3(0.46, 0.76, 0.45).normalize();
  private readonly sunRight = new THREE.Vector3();
  private readonly sunUp = new THREE.Vector3();

  // Atmosphere & stage framing
  private skyTexture: THREE.CanvasTexture | null = null;
  private readonly monolithGroup = new THREE.Group();
  private readonly monolithPositions: { mesh: THREE.Mesh; baseX: number; baseY: number; depthFactor: number }[] = [];
  private readonly pedestalGroup = new THREE.Group();
  private readonly emberGeometry: THREE.BufferGeometry;
  private readonly emberMaterial: THREE.PointsMaterial;
  private readonly emberPoints: THREE.Points;
  private readonly emberSeeds = new Float32Array(EMBER_COUNT * 4);

  // Layer scene groups & materials
  private readonly layerGroups: Record<LayerId, THREE.Group>;
  private readonly layerAnimGroups: Record<LayerId, THREE.Group>;
  private readonly layerSolidMats: Record<LayerId, THREE.MeshStandardMaterial>;
  private readonly layerEmissiveMats: Record<LayerId, THREE.MeshBasicMaterial>;
  private readonly layerCurOpacity: Record<LayerId, number> = {
    bg: 0.72,
    play: 1.0,
    fg: 0.22,
  };
  private readonly layerChunks: Record<LayerId, Map<string, ChunkEntry>> = {
    bg: new Map(),
    play: new Map(),
    fg: new Map(),
  };
  private readonly animTiles: Record<LayerId, Map<number, AnimTileEntry>> = {
    bg: new Map(),
    play: new Map(),
    fg: new Map(),
  };

  // Actors & dynamic play visuals
  private readonly entityGroup = new THREE.Group();
  private readonly entityMeshes = new Map<
    string,
    {
      group: THREE.Group;
      archetype: string;
      color: string;
      isBoss: boolean;
      customSprite: CustomVoxelSprite | undefined;
    }
  >();
  private playerMesh: THREE.Group | null = null;
  private playerMeshColor = "";
  private playerMeshCustomSprite: CustomVoxelSprite | undefined = undefined;
  private playerShieldBubble: THREE.Group | null = null;
  private playerSquashY = 1;
  private playerSquashVel = 0;

  // Phase 3 holographic live play ghost runner
  private playGhostFrames: PackedGhostFrame[] | null = null;
  private playGhostVisible = true;
  private ghostRunnerMesh: THREE.Group | null = null;
  private ghostRunnerRing: THREE.Mesh | null = null;
  private ghostRunnerMat: THREE.MeshStandardMaterial | null = null;
  private ghostRingMat: THREE.MeshBasicMaterial | null = null;

  // Phase 2 spatial signal wires (visible in both Build and Play modes)
  private readonly wireGroup = new THREE.Group();
  private readonly wireEntries = new Map<string, WireVisualEntry>();
  private currentWires: WireLink[] = [];
  private customSprites: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>> = {};

  private readonly shotGeometry: THREE.BoxGeometry;
  private readonly shotMaterial: THREE.MeshBasicMaterial;
  private readonly shotMesh: THREE.InstancedMesh;

  private readonly shadowTexture: THREE.CanvasTexture;
  private readonly shadowGeometry: THREE.PlaneGeometry;
  private readonly shadowMaterial: THREE.MeshBasicMaterial;
  private readonly dropShadow: THREE.Mesh;

  private readonly crumbleOverlayGroup = new THREE.Group();
  private readonly crumbleOverlayGeo: THREE.BoxGeometry;
  private readonly crumbleOverlayMat: THREE.MeshStandardMaterial;
  private readonly crumbleOverlays = new Map<number, THREE.Mesh>();

  private readonly popGroup = new THREE.Group();
  private readonly popGeo: THREE.BoxGeometry;
  private readonly pops: PlacementPop[] = [];

  // Build-mode overlays
  private readonly overlayGroup = new THREE.Group();
  private gridLines: THREE.LineSegments | null = null;
  private readonly hoverGroup = new THREE.Group();
  private hoverWire: THREE.LineSegments | null = null;
  private readonly hoverWireMat: THREE.LineBasicMaterial;
  private readonly previewGeo: THREE.BoxGeometry;
  private readonly previewMat: THREE.MeshBasicMaterial;
  private readonly previewInstanced: THREE.InstancedMesh;
  private readonly ghostGroup = new THREE.Group();
  private readonly jumpArcGroup = new THREE.Group();
  private readonly testPinGroup = new THREE.Group();
  private readonly wireDraftGroup = new THREE.Group();
  private readonly selectedEntityGroup = new THREE.Group();
  private selectedEntityId: string | null = null;

  // State mirrors for clean context-restore & mode switches
  private currentLevel: LevelDocV1 | null = null;
  private currentBiome: BiomeDef = BIOMES.citadel;
  private currentEntities: EntityPlacement[] = [];
  private activeLayer: LayerId = "play";
  private mode: "build" | "play" = "build";
  private tiltPreset: TiltPreset = "classic";
  private overlayFlags: OverlayFlags = {
    showGrid: true,
    showGhostTrail: true,
    showJumpRuler: true,
  };
  private ghostSamples: GhostSample[] = [];
  private testPin: GridPoint | null = null;
  private hoverCell: GridPoint | null = null;
  private hoverTile: TileType | null = null;
  private hoverPreviewCells: GridPoint[] = [];
  private hoverJumpFrom: GridPoint | null = null;
  private hoverPlayerCfg: PlayerConfig = DEFAULT_PLAYER_CONFIG;

  private appliedPlayHidden = new Set<number>();
  private appliedCoinHidden = new Set<number>();
  private appliedOnOffState = true;
  private appliedPoweredCells = new Set<number>();
  private appliedPressedPlates = new Set<number>();
  private activeCheckpointIdx = -1;

  // Camera rig state
  private targetYaw = TILT_PRESETS.classic.yaw;
  private targetPitch = TILT_PRESETS.classic.pitch;
  private curYaw = TILT_PRESETS.classic.yaw;
  private curPitch = TILT_PRESETS.classic.pitch;
  private targetCamX = 16;
  private targetCamY = 9;
  private curCamX = 16;
  private curCamY = 9;
  private targetZoom = 1;
  private curZoom = 1;
  private targetBaseHalfH = 11;
  private curBaseHalfH = 11;
  private shakeIntensity = 0;
  private elapsed = 0;

  // Scratch math objects (zero per-frame allocations)
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly pickPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly pickHit = new THREE.Vector3();
  private readonly tmpMat4 = new THREE.Matrix4();
  private readonly tmpVec3 = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpScale = new THREE.Vector3();
  private readonly snappedTarget = new THREE.Vector3();

  private contextLost = false;
  private disposed = false;

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = (): void => {
    if (this.disposed) return;
    this.contextLost = false;
    this.rebuildAfterContextRestore();
  };

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    this.renderer.setPixelRatio(Math.min(dpr, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(this.currentBiome.fog, 0.0095);

    this.camera = new THREE.OrthographicCamera(-16, 16, 9, -9, 0.1, 160);

    this.actors = createActorLibrary();
    this.particles = new ParticlePool(512);

    // Precompute sun basis vectors for shimmer-free shadow-texel snapping.
    this.sunRight.set(0, 1, 0).cross(this.sunDirNorm).normalize();
    this.sunUp.copy(this.sunDirNorm).cross(this.sunRight).normalize();

    // Lighting rig: single tightly-fitted shadow key light + cool hemi + rim light.
    this.sunLight = new THREE.DirectionalLight(this.currentBiome.sun, 2.35);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.sunLight.shadow.camera.left = -SHADOW_EXTENT;
    this.sunLight.shadow.camera.right = SHADOW_EXTENT;
    this.sunLight.shadow.camera.top = SHADOW_EXTENT;
    this.sunLight.shadow.camera.bottom = -SHADOW_EXTENT;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 96;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.04;
    this.sunTarget = new THREE.Object3D();
    this.sunLight.target = this.sunTarget;
    this.scene.add(this.sunTarget);
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(
      this.currentBiome.hemiTop,
      this.currentBiome.hemiBot,
      1.0
    );
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(this.currentBiome.portalColor, 0.65);
    this.rimLight.position.set(-28, 12, -26);
    this.rimLight.castShadow = false;
    this.scene.add(this.rimLight);

    // Atmosphere groups
    this.scene.add(this.monolithGroup);
    this.scene.add(this.pedestalGroup);

    // Rising ambient biome embers
    this.emberGeometry = new THREE.BufferGeometry();
    const emberPos = new Float32Array(EMBER_COUNT * 3);
    for (let i = 0; i < EMBER_COUNT; i++) {
      this.emberSeeds[i * 4 + 0] = Math.random(); // x frac
      this.emberSeeds[i * 4 + 1] = Math.random(); // y frac
      this.emberSeeds[i * 4 + 2] = -6 + Math.random() * 10; // z
      this.emberSeeds[i * 4 + 3] = 0.35 + Math.random() * 0.75; // rise speed
      emberPos[i * 3 + 0] = this.emberSeeds[i * 4 + 0] * 36 - 2;
      emberPos[i * 3 + 1] = this.emberSeeds[i * 4 + 1] * 22 - 1;
      emberPos[i * 3 + 2] = this.emberSeeds[i * 4 + 2];
    }
    this.emberGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(emberPos, 3)
    );
    this.emberMaterial = new THREE.PointsMaterial({
      color: this.currentBiome.accent,
      size: 0.22,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.emberPoints = new THREE.Points(this.emberGeometry, this.emberMaterial);
    this.emberPoints.frustumCulled = false;
    this.scene.add(this.emberPoints);

    // Layer groups & materials
    this.layerGroups = {
      bg: new THREE.Group(),
      play: new THREE.Group(),
      fg: new THREE.Group(),
    };
    this.layerAnimGroups = {
      bg: new THREE.Group(),
      play: new THREE.Group(),
      fg: new THREE.Group(),
    };
    this.layerSolidMats = {
      bg: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.88,
        metalness: 0.06,
        transparent: true,
        opacity: this.layerCurOpacity.bg,
        depthWrite: false,
      }),
      play: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.72,
        metalness: 0.10,
        transparent: false,
        opacity: this.layerCurOpacity.play,
        depthWrite: true,
      }),
      fg: new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.78,
        metalness: 0.10,
        transparent: true,
        opacity: this.layerCurOpacity.fg,
        depthWrite: false,
      }),
    };
    this.layerEmissiveMats = {
      bg: new THREE.MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        transparent: true,
        opacity: this.layerCurOpacity.bg,
        depthWrite: false,
      }),
      play: new THREE.MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        transparent: false,
        opacity: this.layerCurOpacity.play,
        depthWrite: true,
      }),
      fg: new THREE.MeshBasicMaterial({
        vertexColors: true,
        toneMapped: false,
        transparent: true,
        opacity: this.layerCurOpacity.fg,
        depthWrite: false,
      }),
    };

    for (const id of LAYER_IDS) {
      this.layerGroups[id].name = `layer_${id}`;
      this.layerAnimGroups[id].name = `layer_anim_${id}`;
      this.scene.add(this.layerGroups[id]);
      this.scene.add(this.layerAnimGroups[id]);
    }

    this.scene.add(this.crumbleOverlayGroup);
    this.crumbleOverlayGeo = new THREE.BoxGeometry(1.01, 1.01, LAYER_DEPTH.play + 0.03);
    this.crumbleOverlayMat = new THREE.MeshStandardMaterial({
      color: 0xd4a373,
      roughness: 0.85,
      metalness: 0.06,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.35,
    });

    this.scene.add(this.entityGroup);
    this.scene.add(this.popGroup);
    this.popGeo = new THREE.BoxGeometry(1, 1, 1);

    // Instanced projectile pool
    this.shotGeometry = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    this.shotMaterial = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      toneMapped: false,
    });
    this.shotMesh = new THREE.InstancedMesh(
      this.shotGeometry,
      this.shotMaterial,
      MAX_SHOT_INSTANCES
    );
    this.shotMesh.frustumCulled = false;
    this.shotMesh.count = 0;
    this.shotMesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_SHOT_INSTANCES * 3),
      3
    );
    this.shotMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.shotMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.shotMesh);

    // Projected player drop shadow
    this.shadowTexture = makeDropShadowTexture();
    this.shadowGeometry = new THREE.PlaneGeometry(1.05, 0.65);
    this.shadowGeometry.rotateX(-Math.PI / 2);
    this.shadowMaterial = new THREE.MeshBasicMaterial({
      map: this.shadowTexture,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    });
    this.dropShadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
    this.dropShadow.visible = false;
    this.dropShadow.renderOrder = 2;
    this.scene.add(this.dropShadow);

    // Particles
    this.scene.add(this.particles.mesh);

    // Build-mode overlays
    this.hoverWireMat = new THREE.LineBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.92,
    });
    this.previewGeo = new THREE.BoxGeometry(0.96, 0.96, 1.0);
    this.previewMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.previewInstanced = new THREE.InstancedMesh(
      this.previewGeo,
      this.previewMat,
      MAX_PREVIEW_CELLS
    );
    this.previewInstanced.frustumCulled = false;
    this.previewInstanced.count = 0;
    this.hoverGroup.add(this.previewInstanced);

    this.scene.add(this.wireGroup);

    this.overlayGroup.add(this.hoverGroup);
    this.overlayGroup.add(this.ghostGroup);
    this.overlayGroup.add(this.jumpArcGroup);
    this.overlayGroup.add(this.testPinGroup);
    this.overlayGroup.add(this.wireDraftGroup);
    this.overlayGroup.add(this.selectedEntityGroup);
    this.scene.add(this.overlayGroup);

    this.rebuildHoverWire();
    this.applyBiomeAtmosphere(this.currentBiome, 104729);
    this.updateLayerOpacities(1);

    canvas.addEventListener("webglcontextlost", this.onContextLost, false);
    canvas.addEventListener("webglcontextrestored", this.onContextRestored, false);

    this.resize();
  }

  syncFullLevel(level: LevelDocV1): void {
    if (this.disposed) return;
    const isNewStage =
      !this.currentLevel ||
      this.currentLevel.id !== level.id ||
      this.currentLevel.cols !== level.cols ||
      this.currentLevel.rows !== level.rows;

    this.currentLevel = level;
    this.currentBiome = BIOMES[level.biome] ?? BIOMES.citadel;
    this.currentEntities = level.entities;

    this.applyBiomeAtmosphere(this.currentBiome, level.seed);
    this.rebuildPedestal(level.cols, level.rows);
    this.rebuildGridOverlay(level.cols, level.rows);

    this.appliedPlayHidden.clear();
    this.appliedCoinHidden.clear();
    this.appliedOnOffState = true;
    this.appliedPoweredCells.clear();
    this.appliedPressedPlates.clear();
    this.activeCheckpointIdx = -1;
    this.clearCrumbleOverlays();

    for (const layerId of LAYER_IDS) {
      this.clearLayerChunks(layerId);
      this.clearLayerAnimTiles(layerId);
      const layerData = level.layers[layerId];
      const maxCx = Math.ceil(level.cols / CHUNK_SIZE);
      const maxCy = Math.ceil(level.rows / CHUNK_SIZE);

      for (let cy = 0; cy < maxCy; cy++) {
        for (let cx = 0; cx < maxCx; cx++) {
          this.rebuildChunk(layerId, cx, cy, layerData, level.cols, level.rows);
        }
      }
      this.syncLayerAnimTiles(layerId, layerData, level.cols, level.rows);
    }

    this.customSprites = level.customSprites ? { ...level.customSprites } : {};
    if (this.playerMeshCustomSprite !== this.customSprites.player) {
      this.disposePlayerMesh();
    }
    this.syncEntities(level.entities);
    this.syncWires(level.wires ?? []);
    this.rebuildGhostTrail();
    this.rebuildTestPin();
    this.rebuildJumpArc();
    this.rebuildSelectedEntityOverlay();

    if (isNewStage) {
      const baseHalfH = this.computeBaseHalfHeight();
      this.targetBaseHalfH = baseHalfH;
      this.curBaseHalfH = baseHalfH;
      this.targetZoom = 1;
      this.curZoom = 1;

      const { aspect } = this.getViewportMetrics();
      const halfW = baseHalfH * aspect;
      const viewW = halfW * 2;

      let camX = level.cols * 0.5;
      const camY = level.rows * 0.5;

      if (viewW < level.cols) {
        let spawnX = Math.min(4, level.cols * 0.25);
        const playLayer = level.layers.play;
        for (let idx = 0; idx < playLayer.length; idx++) {
          if (playLayer[idx] === TileCode.SPAWN) {
            spawnX = (idx % level.cols) + 0.5;
            break;
          }
        }
        const marginX = Math.max(0.5, halfW - 0.5);
        const minCamX = Math.min(level.cols * 0.5, marginX);
        const maxCamX = Math.max(level.cols * 0.5, level.cols - marginX);
        camX = THREE.MathUtils.clamp(spawnX, minCamX, maxCamX);
      }

      this.targetCamX = camX;
      this.targetCamY = camY;
      this.curCamX = camX;
      this.curCamY = camY;
      this.updateCameraFrustum();
      this.updateCameraTransform(true);
    }
  }

  applyDirtyCells(
    layer: LayerId,
    cells: GridPoint[],
    level: LevelDocV1
  ): void {
    if (this.disposed || cells.length === 0) return;
    this.currentLevel = level;
    const layerData = level.layers[layer];
    const dirtyKeys = getDirtyChunksForCells(cells, level.cols, level.rows, CHUNK_SIZE);

    for (const key of dirtyKeys) {
      const [cxStr, cyStr] = key.split(",");
      const cx = Number(cxStr);
      const cy = Number(cyStr);
      this.rebuildChunk(
        layer,
        cx,
        cy,
        layerData,
        level.cols,
        level.rows,
        layer === "play" && this.mode === "play" ? this.appliedPlayHidden : undefined,
        layer === "play" && this.mode === "play"
          ? {
              onOffState: this.appliedOnOffState,
              poweredCells: this.appliedPoweredCells,
              pressedPlates: this.appliedPressedPlates,
            }
          : undefined
      );
    }

    // Update any animated tile entries touched directly by cells.
    const map = this.animTiles[layer];
    const parent = this.layerAnimGroups[layer];
    for (let i = 0; i < cells.length; i++) {
      const { x: gx, y: gy } = cells[i];
      if (gx < 0 || gx >= level.cols || gy < 0 || gy >= level.rows) continue;
      const idx = gy * level.cols + gx;
      const code = layerData[idx];
      const existing = map.get(idx);
      const kind = this.codeToAnimKind(code);

      if (existing && existing.kind !== kind) {
        parent.remove(existing.group);
        map.delete(idx);
      }
      if (kind && (!existing || existing.kind !== kind)) {
        const group = this.actors.buildAnimatedTile(kind, this.currentBiome);
        group.position.set(gx + 0.5, level.rows - 1 - gy + 0.5, LAYER_Z[layer]);
        parent.add(group);
        map.set(idx, {
          idx,
          gx,
          gy,
          kind,
          group,
          phase: hashCoord(gx, gy, 7, level.seed) * Math.PI * 2,
        });
      }
    }
  }

  syncEntities(entities: EntityPlacement[]): void {
    if (this.disposed) return;
    this.currentEntities = entities;

    const keepIds = new Set<string>();
    for (const ent of entities) {
      keepIds.add(ent.id);
      const existing = this.entityMeshes.get(ent.id);
      const isBoss = Boolean(ent.isBoss);
      const customSprite = this.customSprites[ent.archetype];
      if (
        !existing ||
        existing.archetype !== ent.archetype ||
        existing.color !== ent.color ||
        existing.isBoss !== isBoss ||
        existing.customSprite !== customSprite
      ) {
        if (existing) {
          this.entityGroup.remove(existing.group);
        }
        const group = this.buildEntityGroup(ent.archetype, ent.color, isBoss);
        group.scale.setScalar(ent.size);
        group.userData.baseScale = ent.size;
        this.entityGroup.add(group);
        this.entityMeshes.set(ent.id, {
          group,
          archetype: ent.archetype,
          color: ent.color,
          isBoss,
          customSprite,
        });
      }
    }

    for (const [id, entry] of this.entityMeshes.entries()) {
      if (!keepIds.has(id)) {
        this.entityGroup.remove(entry.group);
        this.entityMeshes.delete(id);
      }
    }

    if (this.mode === "build" && this.currentLevel) {
      this.positionBuildModeEntities(this.currentLevel.rows, entities);
      this.rebuildSelectedEntityOverlay();
    }
  }

  syncWires(wires: WireLink[]): void {
    if (this.disposed) return;
    this.currentWires = wires;
    this.clearGroupDisposables(this.wireGroup);
    this.wireEntries.clear();

    if (!this.currentLevel || wires.length === 0) return;

    const rows = this.currentLevel.rows;
    const z = LAYER_Z.play + 0.66;
    const portGeo = new THREE.BoxGeometry(0.22, 0.22, 0.14);

    for (let i = 0; i < wires.length; i++) {
      const w = wires[i];
      const baseColor = WIRE_COLOR_HEX[w.color] ?? WIRE_COLOR_HEX.amber;
      const sx = w.from.x + 0.5;
      const sy = rows - 1 - w.from.y + 0.5;
      const ex = w.to.x + 0.5;
      const ey = rows - 1 - w.to.y + 0.5;

      const dist = Math.hypot(ex - sx, ey - sy);
      const arch = THREE.MathUtils.clamp(dist * 0.22, 0.45, 2.25);
      const mid = new THREE.Vector3(
        (sx + ex) * 0.5,
        (sy + ey) * 0.5 + arch,
        z + 0.08
      );
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(sx, sy, z),
        mid,
        new THREE.Vector3(ex, ey, z)
      );

      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.042, 6, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: this.mode === "play" ? 0.26 : 0.86,
        depthWrite: false,
        toneMapped: false,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      this.wireGroup.add(tube);

      const portMatFrom = new THREE.MeshBasicMaterial({
        color: baseColor,
        transparent: true,
        opacity: this.mode === "play" ? 0.45 : 0.96,
        toneMapped: false,
      });
      const portMatTo = portMatFrom.clone();
      const pFrom = new THREE.Mesh(portGeo, portMatFrom);
      pFrom.position.set(sx, sy, z);
      pFrom.rotation.z = Math.PI / 4;
      const pTo = new THREE.Mesh(portGeo, portMatTo);
      pTo.position.set(ex, ey, z);
      this.wireGroup.add(pFrom, pTo);

      this.wireEntries.set(w.id, {
        tubeMat,
        portMats: [portMatFrom, portMatTo],
        baseColor,
      });
    }
  }

  setWireDraft(
    from: GridPoint | null,
    to: GridPoint | null,
    color: WireColor = "amber"
  ): void {
    if (this.disposed) return;
    this.clearGroupDisposables(this.wireDraftGroup);
    if (!this.currentLevel || !from || !to) {
      this.wireDraftGroup.visible = false;
      return;
    }

    const rows = this.currentLevel.rows;
    const z = LAYER_Z.play + 0.70;
    const hex = WIRE_COLOR_HEX[color] ?? WIRE_COLOR_HEX.amber;

    const sx = from.x + 0.5;
    const sy = rows - 1 - from.y + 0.5;
    const ex = to.x + 0.5;
    const ey = rows - 1 - to.y + 0.5;
    const dist = Math.hypot(ex - sx, ey - sy);
    const arch = THREE.MathUtils.clamp(dist * 0.22, 0.45, 2.25);

    const curve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(sx, sy, z),
      new THREE.Vector3((sx + ex) * 0.5, (sy + ey) * 0.5 + arch, z + 0.08),
      new THREE.Vector3(ex, ey, z)
    );

    const pts = curve.getPoints(28);
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineDashedMaterial({
      color: hex,
      dashSize: 0.24,
      gapSize: 0.14,
      transparent: true,
      opacity: 0.95,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    line.computeLineDistances();
    this.wireDraftGroup.add(line);

    const nodeGeo = new THREE.BoxGeometry(0.26, 0.26, 0.16);
    const nodeMat = new THREE.MeshBasicMaterial({
      color: hex,
      toneMapped: false,
    });
    const startNode = new THREE.Mesh(nodeGeo, nodeMat);
    startNode.position.set(sx, sy, z);
    startNode.rotation.z = Math.PI / 4;
    const endNode = new THREE.Mesh(nodeGeo, nodeMat);
    endNode.position.set(ex, ey, z);
    this.wireDraftGroup.add(startNode, endNode);

    this.wireDraftGroup.visible = this.mode === "build";
  }

  setSelectedEntity(entityId: string | null): void {
    if (this.disposed) return;
    this.selectedEntityId = entityId;
    this.rebuildSelectedEntityOverlay();
  }

  syncCustomSprites(
    sprites: Partial<Record<VoxelSpriteTarget, CustomVoxelSprite>>
  ): void {
    if (this.disposed) return;
    this.customSprites = { ...sprites };
    if (this.playerMeshCustomSprite !== this.customSprites.player) {
      this.disposePlayerMesh();
    }
    this.syncEntities(this.currentEntities);
  }

  setActiveLayer(layer: LayerId): void {
    if (this.activeLayer === layer) return;
    this.activeLayer = layer;
    this.rebuildHoverWire();
    if (this.currentLevel) {
      this.rebuildGridOverlay(this.currentLevel.cols, this.currentLevel.rows);
    }
    this.updateHoverVisuals();
  }

  setTiltPreset(preset: TiltPreset): void {
    this.tiltPreset = preset;
    const cfg = TILT_PRESETS[preset] ?? TILT_PRESETS.classic;
    this.targetYaw = cfg.yaw;
    this.targetPitch = cfg.pitch;
  }

  setOverlayFlags(opts: OverlayFlags): void {
    this.overlayFlags = { ...opts };
    if (this.gridLines) {
      this.gridLines.visible = this.mode === "build" && opts.showGrid;
    }
    this.ghostGroup.visible = this.mode === "build" && opts.showGhostTrail;
    this.jumpArcGroup.visible = this.mode === "build" && opts.showJumpRuler;
  }

  setGhostTrail(samples: GhostSample[]): void {
    this.ghostSamples = samples;
    this.rebuildGhostTrail();
  }

  setPlayGhost(frames: PackedGhostFrame[] | null): void {
    this.playGhostFrames = frames && frames.length >= 2 ? frames : null;
    if (!this.playGhostFrames && this.ghostRunnerMesh) {
      this.ghostRunnerMesh.visible = false;
    }
  }

  setPlayGhostVisible(visible: boolean): void {
    this.playGhostVisible = visible;
    if (!visible && this.ghostRunnerMesh) {
      this.ghostRunnerMesh.visible = false;
    }
  }

  setHoverPreview(
    cell: GridPoint | null,
    tile: TileType | null,
    previewCells?: GridPoint[],
    showJumpFrom?: GridPoint | null,
    playerCfg?: PlayerConfig
  ): void {
    this.hoverCell = cell;
    this.hoverTile = tile;
    this.hoverPreviewCells = previewCells ?? [];
    this.hoverJumpFrom = showJumpFrom ?? null;
    if (playerCfg) {
      this.hoverPlayerCfg = playerCfg;
    }
    this.updateHoverVisuals();
    this.rebuildJumpArc();
  }

  setTestPin(pin: GridPoint | null): void {
    this.testPin = pin;
    this.rebuildTestPin();
  }

  enterPlayMode(sim: SimWorld, level: LevelDocV1): void {
    if (this.disposed) return;
    this.mode = "play";
    this.currentLevel = level;
    this.overlayGroup.visible = false;
    this.appliedPlayHidden.clear();
    this.appliedCoinHidden.clear();
    this.appliedOnOffState = true;
    this.appliedPoweredCells.clear();
    this.appliedPressedPlates.clear();
    this.activeCheckpointIdx = -1;
    this.resetCheckpointVisuals();
    this.clearCrumbleOverlays();
    this.particles.clear();

    this.ensurePlayerMesh(sim.playerConfig.color);
    if (this.playerMesh) {
      this.playerMesh.visible = true;
    }
    if (this.playerShieldBubble) {
      this.playerShieldBubble.visible = sim.player.hasShield;
    }
    this.playerSquashY = 1;
    this.playerSquashVel = 0;

    // Initial framing toward player spawn.
    const { aspect } = this.getViewportMetrics();
    const isPortrait = aspect < 0.85;
    const px = sim.player.x + sim.player.w * 0.5;
    const py = sim.rows - (sim.player.y + sim.player.h * 0.5);
    this.targetBaseHalfH = this.computeBaseHalfHeight("play");
    this.targetZoom = 1.0;
    this.targetCamX = px;
    this.targetCamY = py + (isPortrait ? -1.1 : 0.6);

    this.syncDynamicPlayTiles(sim, level.layers.play);
    this.updateWirePlayVisuals(sim);
    this.updateCheckpointVisuals(sim);
    this.syncPlayEntities(sim, 1);
  }

  exitPlayMode(level: LevelDocV1, keepCameraOn?: GridPoint): void {
    if (this.disposed) return;
    this.mode = "build";
    this.currentLevel = level;
    this.overlayGroup.visible = true;
    this.dropShadow.visible = false;
    this.shotMesh.count = 0;
    if (this.playerMesh) {
      this.playerMesh.visible = false;
    }
    if (this.playerShieldBubble) {
      this.playerShieldBubble.visible = false;
    }
    if (this.ghostRunnerMesh) {
      this.ghostRunnerMesh.visible = false;
    }
    this.clearCrumbleOverlays();
    this.resetCheckpointVisuals();
    this.resetWireBuildVisuals();

    // Restore any chunks touched by hidden crates/crumbles/doors, phase flips, powered cells, or plates during play.
    const restoreCells: GridPoint[] = [];
    for (const idx of this.appliedPlayHidden) {
      restoreCells.push({
        x: idx % level.cols,
        y: Math.floor(idx / level.cols),
      });
    }
    for (const idx of this.appliedPoweredCells) {
      restoreCells.push({
        x: idx % level.cols,
        y: Math.floor(idx / level.cols),
      });
    }
    for (const idx of this.appliedPressedPlates) {
      restoreCells.push({
        x: idx % level.cols,
        y: Math.floor(idx / level.cols),
      });
    }
    if (!this.appliedOnOffState) {
      const playLayer = level.layers.play;
      for (let idx = 0; idx < playLayer.length; idx++) {
        if (isPhaseSensitiveCode(playLayer[idx])) {
          restoreCells.push({
            x: idx % level.cols,
            y: Math.floor(idx / level.cols),
          });
        }
      }
    }

    this.appliedPlayHidden.clear();
    this.appliedPoweredCells.clear();
    this.appliedPressedPlates.clear();
    this.appliedOnOffState = true;

    if (restoreCells.length > 0) {
      const dirtyKeys = getDirtyChunksForCells(
        restoreCells,
        level.cols,
        level.rows,
        CHUNK_SIZE
      );
      for (const key of dirtyKeys) {
        const [cxStr, cyStr] = key.split(",");
        this.rebuildChunk(
          "play",
          Number(cxStr),
          Number(cyStr),
          level.layers.play,
          level.cols,
          level.rows
        );
      }
    }

    // Restore hidden collectible animated tiles (coins, keys, powerups).
    for (const idx of this.appliedCoinHidden) {
      const entry = this.animTiles.play.get(idx);
      if (entry) entry.group.visible = true;
    }
    this.appliedCoinHidden.clear();

    this.syncEntities(level.entities);
    this.setOverlayFlags(this.overlayFlags);

    this.targetBaseHalfH = this.computeBaseHalfHeight("build");
    this.targetZoom = 1.0;

    if (keepCameraOn) {
      const { aspect } = this.getViewportMetrics();
      const buildHalfH = this.targetBaseHalfH;
      const buildHalfW = buildHalfH * aspect;
      if (buildHalfW * 2 >= level.cols) {
        this.targetCamX = level.cols * 0.5;
      } else {
        const marginX = Math.max(0.5, buildHalfW - 0.5);
        this.targetCamX = THREE.MathUtils.clamp(
          keepCameraOn.x,
          Math.min(level.cols * 0.5, marginX),
          Math.max(level.cols * 0.5, level.cols - marginX)
        );
      }
      if (buildHalfH * 2 >= level.rows) {
        this.targetCamY = level.rows * 0.5;
      } else {
        const marginY = Math.max(0.5, buildHalfH - 0.5);
        this.targetCamY = THREE.MathUtils.clamp(
          level.rows - keepCameraOn.y,
          Math.min(level.rows * 0.5, marginY),
          Math.max(level.rows * 0.5, level.rows - marginY)
        );
      }
    } else {
      this.targetCamX = level.cols * 0.5;
      this.targetCamY = level.rows * 0.5;
    }
  }

  renderSimFrame(
    sim: SimWorld,
    alpha: number,
    events: SimEvent[],
    dt: number
  ): void {
    if (this.disposed || this.contextLost) return;
    const safeDt = Math.min(Math.max(dt, 0.001), 0.08);
    this.elapsed += safeDt;

    if (this.currentLevel) {
      this.syncDynamicPlayTiles(sim, this.currentLevel.layers.play);
    }

    this.processSimEvents(sim, events);
    this.syncPlayEntities(sim, alpha);
    this.updatePlayGhost(sim);
    this.updateShots(sim, alpha);
    this.updateCrumbleOverlays(sim);
    this.updateWirePlayVisuals(sim);
    this.updateCheckpointVisuals(sim);

    // Player camera tracking with look-ahead & dynamic viewport-aware stage clamping.
    const px = THREE.MathUtils.lerp(sim.player.prevX, sim.player.x, alpha) + sim.player.w * 0.5;
    const py = THREE.MathUtils.lerp(sim.player.prevY, sim.player.y, alpha) + sim.player.h * 0.5;
    const { aspect } = this.getViewportMetrics();
    const isPortrait = aspect < 0.85;
    const halfH = this.curBaseHalfH / this.curZoom;
    const halfW = halfH * aspect;

    const maxLookX = isPortrait ? 1.4 : 2.6;
    const lookX = THREE.MathUtils.clamp(sim.player.vx * 0.24, -maxLookX, maxLookX);
    const lookY = isPortrait ? -1.1 : 0.55;

    const marginX = Math.max(0.6, halfW - 0.6);
    const minX = sim.cols <= marginX * 2 ? sim.cols * 0.5 : marginX;
    const maxX = sim.cols <= marginX * 2 ? sim.cols * 0.5 : sim.cols - marginX;

    const marginY = Math.max(0.8, halfH - 0.8);
    let minY: number;
    let maxY: number;
    if (sim.rows <= marginY * 2) {
      const baseY = sim.rows * 0.5 + (isPortrait ? -1.1 : 0);
      minY = baseY;
      maxY = baseY;
    } else {
      minY = Math.max(0.8, marginY - (isPortrait ? 1.4 : 0));
      maxY = Math.max(minY, sim.rows - marginY);
    }

    this.targetCamX = THREE.MathUtils.clamp(px + lookX, minX, maxX);
    this.targetCamY = THREE.MathUtils.clamp(sim.rows - py + lookY, minY, maxY);

    // Fade foreground layer smoothly when player approaches any fg block.
    const playerNearFg = this.isPlayerNearFg(sim.player.x + sim.player.w * 0.5, sim.player.y + sim.player.h * 0.5);
    this.updateLayerOpacities(safeDt, playerNearFg);

    this.updateCameraRig(safeDt);
    this.updateShadowLight();
    this.updateParallaxAndEmbers(safeDt);
    this.updateAnimatedTiles(safeDt);
    this.updatePlacementPops(safeDt);
    this.particles.update(safeDt, 1.0);

    this.renderer.render(this.scene, this.camera);
  }

  renderBuildFrame(dt: number): void {
    if (this.disposed || this.contextLost) return;
    const safeDt = Math.min(Math.max(dt, 0.001), 0.08);
    this.elapsed += safeDt;

    this.updateLayerOpacities(safeDt, false);
    this.updateCameraRig(safeDt);
    this.updateShadowLight();
    this.updateParallaxAndEmbers(safeDt);
    this.updateAnimatedTiles(safeDt);
    this.updateBuildEntitiesIdle(safeDt);
    this.updatePlacementPops(safeDt);
    this.updateOverlayPulse();
    this.particles.update(safeDt, 0.5);

    this.renderer.render(this.scene, this.camera);
  }

  pickGridCell(clientX: number, clientY: number): GridPoint | null {
    if (!this.currentLevel || this.disposed) return null;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.ndc, this.camera);
    const frontZ = LAYER_Z[this.activeLayer] + LAYER_DEPTH[this.activeLayer] * 0.5;
    this.pickPlane.constant = -frontZ;

    if (!this.raycaster.ray.intersectPlane(this.pickPlane, this.pickHit)) {
      return null;
    }

    const gx = Math.floor(this.pickHit.x);
    const gy = Math.floor(this.currentLevel.rows - this.pickHit.y);
    if (gx < 0 || gx >= this.currentLevel.cols || gy < 0 || gy >= this.currentLevel.rows) {
      return null;
    }
    return { x: gx, y: gy };
  }

  orbitBy(dx: number, dy: number): void {
    this.targetYaw = THREE.MathUtils.clamp(this.targetYaw - dx * 0.25, -48, 48);
    this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.22, -8, 52);
  }

  panBy(dx: number, dy: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const h = Math.max(1, rect.height);
    const viewH = (this.curBaseHalfH * 2) / this.curZoom;
    const unitsPerPx = viewH / h;
    this.targetCamX -= dx * unitsPerPx;
    this.targetCamY += dy * unitsPerPx;
  }

  zoomByFactor(clientX: number, clientY: number, factor: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    if (!Number.isFinite(factor) || factor <= 0) return;

    const oldZoom = this.targetZoom;
    const newZoom = THREE.MathUtils.clamp(oldZoom * factor, 0.42, 3.2);
    if (newZoom === oldZoom) return;

    // Anchor zoom smoothly around cursor or pinch midpoint NDC offset.
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    const aspect = rect.width / rect.height;
    const oldHalfH = this.targetBaseHalfH / oldZoom;
    const newHalfH = this.targetBaseHalfH / newZoom;

    this.targetCamX += nx * aspect * (oldHalfH - newHalfH);
    this.targetCamY += ny * (oldHalfH - newHalfH);
    this.targetZoom = newZoom;
  }

  zoomAt(clientX: number, clientY: number, deltaY: number): void {
    const factor = deltaY > 0 ? 0.90 : 1.11;
    this.zoomByFactor(clientX, clientY, factor);
  }

  async captureThumbnailBlob(): Promise<Blob | null> {
    if (this.disposed || this.contextLost || !this.currentLevel) return null;

    const prevOverlayVis = this.overlayGroup.visible;
    const prevShadowVis = this.dropShadow.visible;
    const prevCamPos = this.camera.position.clone();
    const prevCamQuat = this.camera.quaternion.clone();
    const prevLeft = this.camera.left;
    const prevRight = this.camera.right;
    const prevTop = this.camera.top;
    const prevBottom = this.camera.bottom;
    const prevTarget = this.sunTarget.position.clone();
    const prevSunPos = this.sunLight.position.clone();

    try {
      this.overlayGroup.visible = false;
      this.dropShadow.visible = false;

      const thumbW = 480;
      const thumbH = 270;
      const aspect = thumbW / thumbH;
      const cols = this.currentLevel.cols;
      const rows = this.currentLevel.rows;
      const cx = cols * 0.5;
      const cy = rows * 0.5;

      const halfH = Math.max(rows * 0.54, (cols * 0.54) / aspect);
      const halfW = halfH * aspect;
      this.camera.left = -halfW;
      this.camera.right = halfW;
      this.camera.top = halfH;
      this.camera.bottom = -halfH;

      const yaw = THREE.MathUtils.degToRad(16);
      const pitch = THREE.MathUtils.degToRad(15);
      this.camera.position.set(
        cx + CAMERA_DISTANCE * Math.cos(pitch) * Math.sin(yaw),
        cy + CAMERA_DISTANCE * Math.sin(pitch),
        CAMERA_DISTANCE * Math.cos(pitch) * Math.cos(yaw)
      );
      this.camera.lookAt(cx, cy, 0);
      this.camera.updateProjectionMatrix();

      this.renderer.render(this.scene, this.camera);

      const offscreen = document.createElement("canvas");
      offscreen.width = thumbW;
      offscreen.height = thumbH;
      const ctx = offscreen.getContext("2d");
      if (!ctx) return null;

      // Cover-fit WebGL canvas into 480x270 thumbnail.
      const src = this.renderer.domElement;
      const srcAspect = src.width / Math.max(1, src.height);
      let sx = 0;
      let sy = 0;
      let sw = src.width;
      let sh = src.height;
      if (srcAspect > aspect) {
        sw = src.height * aspect;
        sx = (src.width - sw) * 0.5;
      } else {
        sh = src.width / aspect;
        sy = (src.height - sh) * 0.5;
      }
      ctx.drawImage(src, sx, sy, sw, sh, 0, 0, thumbW, thumbH);

      return await new Promise<Blob | null>((resolve) => {
        offscreen.toBlob((blob) => resolve(blob), "image/webp", 0.85);
      });
    } finally {
      this.overlayGroup.visible = prevOverlayVis;
      this.dropShadow.visible = prevShadowVis;
      this.camera.position.copy(prevCamPos);
      this.camera.quaternion.copy(prevCamQuat);
      this.camera.left = prevLeft;
      this.camera.right = prevRight;
      this.camera.top = prevTop;
      this.camera.bottom = prevBottom;
      this.camera.updateProjectionMatrix();
      this.sunTarget.position.copy(prevTarget);
      this.sunLight.position.copy(prevSunPos);
    }
  }

  triggerPlacementPop(
    layer: LayerId,
    x: number,
    y: number,
    colorHex: number,
    isErase = false
  ): void {
    if (this.disposed || !this.currentLevel) return;
    const wx = x + 0.5;
    const wy = this.currentLevel.rows - 1 - y + 0.5;
    const wz = LAYER_Z[layer];

    this.particles.spawnBurst(
      wx,
      wy,
      wz + LAYER_DEPTH[layer] * 0.35,
      isErase ? 10 : 7,
      colorHex,
      isErase ? 4.4 : 3.2,
      isErase ? 0.14 : 0.11
    );

    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: isErase ? 0.65 : 0.52,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.popGeo, mat);
    mesh.position.set(wx, wy, wz);
    mesh.scale.set(
      isErase ? 1.05 : 1.18,
      isErase ? 1.05 : 1.18,
      LAYER_DEPTH[layer] + 0.08
    );
    this.popGroup.add(mesh);
    this.pops.push({ mesh, age: 0, duration: isErase ? 0.18 : 0.22 });
  }

  resize(): void {
    if (this.disposed) return;
    const parent = this.canvas.parentElement;
    const width = Math.max(1, parent?.clientWidth || this.canvas.clientWidth || 1280);
    const height = Math.max(1, parent?.clientHeight || this.canvas.clientHeight || 720);
    this.renderer.setSize(width, height, false);
    const baseHalfH = this.computeBaseHalfHeight();
    this.targetBaseHalfH = baseHalfH;
    this.curBaseHalfH = baseHalfH;
    this.updateCameraFrustum();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onContextRestored);

    for (const id of LAYER_IDS) {
      this.clearLayerChunks(id);
      this.clearLayerAnimTiles(id);
      this.layerSolidMats[id].dispose();
      this.layerEmissiveMats[id].dispose();
    }

    this.clearGroupDisposables(this.monolithGroup);
    this.clearGroupDisposables(this.pedestalGroup);
    this.clearGroupDisposables(this.ghostGroup);
    this.clearGroupDisposables(this.jumpArcGroup);
    this.clearGroupDisposables(this.testPinGroup);
    this.clearGroupDisposables(this.wireGroup);
    this.clearGroupDisposables(this.wireDraftGroup);
    this.clearGroupDisposables(this.selectedEntityGroup);
    this.wireEntries.clear();

    if (this.gridLines) {
      this.gridLines.geometry.dispose();
      (this.gridLines.material as THREE.Material).dispose();
      this.gridLines = null;
    }
    if (this.hoverWire) {
      this.hoverWire.geometry.dispose();
      this.hoverWire = null;
    }
    this.hoverWireMat.dispose();
    this.previewGeo.dispose();
    this.previewMat.dispose();

    this.clearCrumbleOverlays();
    this.crumbleOverlayGeo.dispose();
    this.crumbleOverlayMat.dispose();

    for (const p of this.pops) {
      (p.mesh.material as THREE.Material).dispose();
    }
    this.pops.length = 0;
    this.popGeo.dispose();

    this.shotGeometry.dispose();
    this.shotMaterial.dispose();
    this.shadowGeometry.dispose();
    this.shadowMaterial.dispose();
    this.shadowTexture.dispose();

    this.emberGeometry.dispose();
    this.emberMaterial.dispose();

    if (this.skyTexture) {
      this.skyTexture.dispose();
      this.skyTexture = null;
    }

    if (this.ghostRunnerRing) {
      this.ghostRunnerRing.geometry.dispose();
      this.ghostRunnerRing = null;
    }
    if (this.ghostRunnerMat) {
      this.ghostRunnerMat.dispose();
      this.ghostRunnerMat = null;
    }
    if (this.ghostRingMat) {
      this.ghostRingMat.dispose();
      this.ghostRingMat = null;
    }
    if (this.ghostRunnerMesh) {
      this.entityGroup.remove(this.ghostRunnerMesh);
      this.ghostRunnerMesh = null;
    }

    this.actors.dispose();
    this.particles.dispose();
    this.scene.clear();
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------------------
  // Private builders & helpers
  // ---------------------------------------------------------------------------

  private rebuildAfterContextRestore(): void {
    if (this.currentLevel) {
      const level = this.currentLevel;
      this.currentLevel = null;
      this.syncFullLevel(level);
    }
    this.resize();
  }

  private getViewportMetrics(): { width: number; height: number; aspect: number } {
    const rect = this.canvas.getBoundingClientRect();
    const parent = this.canvas.parentElement;
    const width = Math.max(
      1,
      rect.width || this.canvas.clientWidth || parent?.clientWidth || 1280
    );
    const height = Math.max(
      1,
      rect.height || this.canvas.clientHeight || parent?.clientHeight || 720
    );
    return { width, height, aspect: width / height };
  }

  private computeBaseHalfHeight(mode: "build" | "play" = this.mode): number {
    const rows = this.currentLevel?.rows ?? 18;
    const cols = this.currentLevel?.cols ?? 32;
    const { width, height, aspect } = this.getViewportMetrics();
    const isCompactLandscape = height <= 500 && aspect >= 1.2;
    const isPortrait = aspect < 0.85;

    if (mode === "play") {
      const basePlayH = isCompactLandscape
        ? Math.min(rows + 0.5, 10.0)
        : Math.min(rows + 0.6, 12.0);
      const minPlayW =
        width < 600
          ? Math.min(cols + 0.6, 10.2)
          : Math.min(cols + 0.6, 12.0);
      const viewH = Math.max(basePlayH, minPlayW / Math.max(0.35, aspect));
      return viewH * 0.5;
    }

    if (isPortrait) {
      const targetBuildW =
        width < 600
          ? Math.min(cols + 1.5, 12.5)
          : Math.min(cols + 1.5, 18.0);
      const viewH = Math.max(rows + 2.0, targetBuildW / Math.max(0.35, aspect));
      return viewH * 0.5;
    }

    if (isCompactLandscape) {
      const viewH = Math.min(rows + 2.4, 15.0);
      return viewH * 0.5;
    }

    const viewH = Math.max(rows + 3.6, (cols + 2.4) / Math.max(0.5, aspect));
    return viewH * 0.5;
  }

  private updateCameraFrustum(): void {
    const { aspect } = this.getViewportMetrics();
    const halfH = this.curBaseHalfH / this.curZoom;
    const halfW = halfH * aspect;

    this.camera.left = -halfW;
    this.camera.right = halfW;
    this.camera.top = halfH;
    this.camera.bottom = -halfH;
    this.camera.updateProjectionMatrix();
  }

  private updateCameraRig(dt: number): void {
    const damp = 1 - Math.exp(-8.5 * dt);
    const zoomDamp = 1 - Math.exp(-9.0 * dt);
    this.curYaw += (this.targetYaw - this.curYaw) * damp;
    this.curPitch += (this.targetPitch - this.curPitch) * damp;
    this.curCamX += (this.targetCamX - this.curCamX) * damp;
    this.curCamY += (this.targetCamY - this.curCamY) * damp;

    let frustumDirty = false;
    if (Math.abs(this.targetBaseHalfH - this.curBaseHalfH) > 0.0004) {
      this.curBaseHalfH += (this.targetBaseHalfH - this.curBaseHalfH) * zoomDamp;
      frustumDirty = true;
    }
    if (Math.abs(this.targetZoom - this.curZoom) > 0.0004) {
      this.curZoom += (this.targetZoom - this.curZoom) * zoomDamp;
      frustumDirty = true;
    }
    if (frustumDirty) {
      this.updateCameraFrustum();
    }

    if (this.shakeIntensity > 0.001) {
      this.shakeIntensity = Math.max(0, this.shakeIntensity - dt * 1.9);
    } else {
      this.shakeIntensity = 0;
    }

    this.updateCameraTransform(false);
  }

  private updateCameraTransform(snap: boolean): void {
    const sx =
      !snap && this.shakeIntensity > 0
        ? (Math.random() - 0.5) * this.shakeIntensity
        : 0;
    const sy =
      !snap && this.shakeIntensity > 0
        ? (Math.random() - 0.5) * this.shakeIntensity
        : 0;

    const tx = this.curCamX + sx;
    const ty = this.curCamY + sy;
    const yaw = THREE.MathUtils.degToRad(this.curYaw);
    const pitch = THREE.MathUtils.degToRad(this.curPitch);

    this.camera.position.set(
      tx + CAMERA_DISTANCE * Math.cos(pitch) * Math.sin(yaw),
      ty + CAMERA_DISTANCE * Math.sin(pitch),
      CAMERA_DISTANCE * Math.cos(pitch) * Math.cos(yaw)
    );
    this.camera.lookAt(tx, ty, 0);
  }

  private updateShadowLight(): void {
    // Snap shadow camera target to light-space texel increments to stop shadow shimmer.
    const texelSize = (SHADOW_EXTENT * 2) / SHADOW_MAP_SIZE;
    this.tmpVec3.set(this.curCamX, this.curCamY, 0);
    const rx = Math.round(this.tmpVec3.dot(this.sunRight) / texelSize) * texelSize;
    const uy = Math.round(this.tmpVec3.dot(this.sunUp) / texelSize) * texelSize;
    const dz = this.tmpVec3.dot(this.sunDirNorm);

    this.snappedTarget
      .set(0, 0, 0)
      .addScaledVector(this.sunRight, rx)
      .addScaledVector(this.sunUp, uy)
      .addScaledVector(this.sunDirNorm, dz);

    this.sunTarget.position.copy(this.snappedTarget);
    this.sunLight.position
      .copy(this.snappedTarget)
      .addScaledVector(this.sunDirNorm, 42);
  }

  private applyBiomeAtmosphere(biome: BiomeDef, seed: number): void {
    if (this.skyTexture) {
      this.skyTexture.dispose();
    }
    this.skyTexture = makeSkyGradientTexture(biome);
    this.scene.background = this.skyTexture;
    this.scene.fog = new THREE.FogExp2(biome.fog, 0.0095);

    this.sunLight.color.setHex(biome.sun);
    this.hemiLight.color.setHex(biome.hemiTop);
    this.hemiLight.groundColor.setHex(biome.hemiBot);
    this.rimLight.color.setHex(biome.portalColor);
    this.emberMaterial.color.setHex(biome.accent);

    // Rebuild parallax distant monolith silhouettes
    this.clearGroupDisposables(this.monolithGroup);
    this.monolithPositions.length = 0;

    const cols = this.currentLevel?.cols ?? 32;
    const rows = this.currentLevel?.rows ?? 18;
    const baseMat = new THREE.MeshStandardMaterial({
      color: biome.pillarColor,
      roughness: 0.92,
      metalness: 0.05,
    });
    const capMat = new THREE.MeshBasicMaterial({
      color: biome.accent,
      transparent: true,
      opacity: 0.35,
    });

    for (let i = 0; i < 14; i++) {
      const h1 = hashCoord(i, 3, 1, seed);
      const h2 = hashCoord(i, 7, 2, seed);
      const w = 1.6 + h1 * 3.4;
      const h = 8 + h2 * 18;
      const z = -9 - h1 * 18;
      const bx = -6 + (i / 13) * (cols + 12) + (h2 - 0.5) * 3;
      const by = -4 + h * 0.5;

      const geo = new THREE.BoxGeometry(w, h, w * 0.65);
      const mesh = new THREE.Mesh(geo, baseMat);
      mesh.position.set(bx, by, z);
      this.monolithGroup.add(mesh);

      if (h2 > 0.62) {
        const capGeo = new THREE.BoxGeometry(w * 0.55, 0.25, w * 0.55);
        const cap = new THREE.Mesh(capGeo, capMat);
        cap.position.set(0, h * 0.5 + 0.14, 0);
        mesh.add(cap);
      }

      const depthFactor = 0.08 + ((-z - 9) / 18) * 0.22;
      this.monolithPositions.push({ mesh, baseX: bx, baseY: by + rows * 0.08, depthFactor });
    }
  }

  private rebuildPedestal(cols: number, rows: number): void {
    this.clearGroupDisposables(this.pedestalGroup);
    const slabGeo = new THREE.BoxGeometry(cols + 1.8, 0.92, 4.9);
    const slabMat = new THREE.MeshStandardMaterial({
      color: this.currentBiome.pillarColor,
      roughness: 0.86,
      metalness: 0.12,
    });
    const slab = new THREE.Mesh(slabGeo, slabMat);
    slab.position.set(cols * 0.5, -0.47, 0);
    slab.receiveShadow = true;
    this.pedestalGroup.add(slab);

    const trimGeo = new THREE.BoxGeometry(cols + 2.0, 0.14, 5.05);
    const trimMat = new THREE.MeshStandardMaterial({
      color: this.currentBiome.stoneTop,
      roughness: 0.62,
      metalness: 0.24,
    });
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.set(cols * 0.5, -0.04, 0);
    trim.receiveShadow = true;
    this.pedestalGroup.add(trim);

    // Subtle glowing floor edge seam indicating play plane depth.
    const seamGeo = new THREE.BoxGeometry(cols + 0.2, 0.05, 0.08);
    const seamMat = new THREE.MeshBasicMaterial({
      color: this.currentBiome.accent,
      transparent: true,
      opacity: 0.55,
      toneMapped: false,
    });
    const seam = new THREE.Mesh(seamGeo, seamMat);
    seam.position.set(cols * 0.5, 0.03, LAYER_DEPTH.play * 0.5 + 0.06);
    this.pedestalGroup.add(seam);

    void rows;
  }

  private rebuildChunk(
    layerId: LayerId,
    cx: number,
    cy: number,
    layerData: ArrayLike<number>,
    cols: number,
    rows: number,
    hiddenTiles?: ReadonlySet<number>,
    phaseState?: PhaseMeshState
  ): void {
    const map = this.layerChunks[layerId];
    const parent = this.layerGroups[layerId];
    const key = getChunkKey(cx, cy);
    const prev = map.get(key);
    if (prev) {
      parent.remove(prev.solidMesh);
      prev.solidMesh.geometry.dispose();
      if (prev.emissiveMesh) {
        parent.remove(prev.emissiveMesh);
        prev.emissiveMesh.geometry.dispose();
      }
      map.delete(key);
    }

    const seed = this.currentLevel?.seed ?? 0;
    const data = buildChunkGeometryData(
      layerData,
      cols,
      rows,
      cx,
      cy,
      layerId,
      this.currentBiome,
      seed,
      hiddenTiles,
      phaseState
    );

    if (data.triangleCount <= 0 && data.emissiveTriangleCount <= 0) {
      return;
    }

    const solidGeo = createThreeGeometryFromChunkData(data);
    const solidMesh = new THREE.Mesh(solidGeo, this.layerSolidMats[layerId]);
    solidMesh.castShadow = layerId !== "bg";
    solidMesh.receiveShadow = true;
    parent.add(solidMesh);

    let emissiveMesh: THREE.Mesh | null = null;
    const emGeo = createThreeEmissiveGeometryFromChunkData(data);
    if (emGeo) {
      emissiveMesh = new THREE.Mesh(emGeo, this.layerEmissiveMats[layerId]);
      emissiveMesh.castShadow = false;
      emissiveMesh.receiveShadow = false;
      parent.add(emissiveMesh);
    }

    map.set(key, { cx, cy, solidMesh, emissiveMesh });
  }

  private clearLayerChunks(layerId: LayerId): void {
    const map = this.layerChunks[layerId];
    const parent = this.layerGroups[layerId];
    for (const entry of map.values()) {
      parent.remove(entry.solidMesh);
      entry.solidMesh.geometry.dispose();
      if (entry.emissiveMesh) {
        parent.remove(entry.emissiveMesh);
        entry.emissiveMesh.geometry.dispose();
      }
    }
    map.clear();
  }

  private codeToAnimKind(code: number): AnimatedTileKind | null {
    switch (code) {
      case TileCode.COIN:
        return "coin";
      case TileCode.PORTAL:
        return "portal";
      case TileCode.SPAWN:
        return "spawn";
      case TileCode.TORCH:
        return "torch";
      case TileCode.CHECKPOINT:
        return "checkpoint";
      case TileCode.KEY:
        return "key";
      case TileCode.POWER_BOOTS:
        return "power_boots";
      case TileCode.POWER_SHIELD:
        return "power_shield";
      default:
        return null;
    }
  }

  private syncLayerAnimTiles(
    layerId: LayerId,
    layerData: ArrayLike<number>,
    cols: number,
    rows: number
  ): void {
    const map = this.animTiles[layerId];
    const parent = this.layerAnimGroups[layerId];
    const seed = this.currentLevel?.seed ?? 0;

    for (let gy = 0; gy < rows; gy++) {
      for (let gx = 0; gx < cols; gx++) {
        const idx = gy * cols + gx;
        const kind = this.codeToAnimKind(layerData[idx]);
        if (!kind) continue;
        const group = this.actors.buildAnimatedTile(kind, this.currentBiome);
        group.position.set(gx + 0.5, rows - 1 - gy + 0.5, LAYER_Z[layerId]);
        parent.add(group);
        map.set(idx, {
          idx,
          gx,
          gy,
          kind,
          group,
          phase: hashCoord(gx, gy, 7, seed) * Math.PI * 2,
        });
      }
    }
  }

  private clearLayerAnimTiles(layerId: LayerId): void {
    const parent = this.layerAnimGroups[layerId];
    while (parent.children.length > 0) {
      parent.remove(parent.children[0]);
    }
    this.animTiles[layerId].clear();
  }

  private updateLayerOpacities(dt: number, playerNearFg = false): void {
    const targets: Record<LayerId, number> =
      this.mode === "play"
        ? {
            bg: 0.85,
            play: 1.0,
            fg: playerNearFg ? 0.28 : 0.45,
          }
        : {
            bg: this.activeLayer === "bg" ? 1.0 : 0.72,
            play: this.activeLayer === "play" ? 1.0 : 0.42,
            fg: this.activeLayer === "fg" ? 1.0 : 0.22,
          };

    const k = 1 - Math.exp(-10 * dt);
    for (const id of LAYER_IDS) {
      const prev = this.layerCurOpacity[id];
      const next = prev + (targets[id] - prev) * k;
      this.layerCurOpacity[id] = Math.abs(targets[id] - next) < 0.005 ? targets[id] : next;
      const op = this.layerCurOpacity[id];
      const wantTrans = op < 0.995;

      const sMat = this.layerSolidMats[id];
      sMat.opacity = op;
      if (sMat.transparent !== wantTrans) {
        sMat.transparent = wantTrans;
        sMat.depthWrite = !wantTrans;
        sMat.needsUpdate = true;
      }

      const eMat = this.layerEmissiveMats[id];
      eMat.opacity = op;
      if (eMat.transparent !== wantTrans) {
        eMat.transparent = wantTrans;
        eMat.depthWrite = !wantTrans;
        eMat.needsUpdate = true;
      }

      // Dim animated tiles (e.g., bg torches) cleanly when unfocused.
      this.layerAnimGroups[id].visible = op > 0.08;
    }
  }

  private isPlayerNearFg(px: number, py: number): boolean {
    if (!this.currentLevel) return false;
    const fg = this.currentLevel.layers.fg;
    const cols = this.currentLevel.cols;
    const rows = this.currentLevel.rows;
    const cx = Math.floor(px);
    const cy = Math.floor(py);
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const gx = cx + dx;
        const gy = cy + dy;
        if (gx < 0 || gx >= cols || gy < 0 || gy >= rows) continue;
        if (fg[gy * cols + gx] !== TileCode.EMPTY) return true;
      }
    }
    return false;
  }

  private disposePlayerMesh(): void {
    if (this.playerMesh) {
      this.entityGroup.remove(this.playerMesh);
      this.playerMesh = null;
      this.playerMeshColor = "";
      this.playerMeshCustomSprite = undefined;
      this.playerShieldBubble = null;
    }
  }

  private buildEntityGroup(
    archetype: EntityArchetype,
    colorHex: string,
    isBoss: boolean
  ): THREE.Group {
    const custom = this.customSprites[archetype];
    if (hasFilledVoxels(custom) && custom) {
      const anchorBottom =
        archetype === "slime" ||
        archetype === "golem" ||
        archetype === "companion";
      const group = this.actors.buildCustomVoxelMesh(custom, anchorBottom);
      if (isBoss) {
        this.actors.attachBossCrown(group, anchorBottom ? 0.92 : 0.48);
      }
      return group;
    }
    return this.actors.buildEntity(archetype, colorHex, isBoss);
  }

  private ensurePlayerMesh(colorHex: string): void {
    const custom = this.customSprites.player;
    if (
      this.playerMesh &&
      this.playerMeshColor === colorHex &&
      this.playerMeshCustomSprite === custom
    ) {
      return;
    }
    this.disposePlayerMesh();
    this.playerMesh =
      hasFilledVoxels(custom) && custom
        ? this.actors.buildCustomVoxelMesh(custom, true)
        : this.actors.buildPlayer(colorHex);
    this.playerMeshColor = colorHex;
    this.playerMeshCustomSprite = custom;

    const bubble = this.actors.buildShieldBubble();
    bubble.visible = false;
    this.playerMesh.add(bubble);
    this.playerShieldBubble = bubble;

    this.entityGroup.add(this.playerMesh);
  }

  private ensureGhostRunnerMesh(): void {
    if (this.ghostRunnerMesh) return;
    const mesh = this.actors.buildPlayer("#38bdf8");
    mesh.name = "play_ghost_runner";

    const runnerMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.55,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      roughness: 0.25,
    });
    mesh.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.material = runnerMat;
        obj.castShadow = false;
        obj.receiveShadow = false;
      }
    });

    const ringGeo = new THREE.RingGeometry(0.24, 0.36, 20);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(0, 0.03, 0);
    mesh.add(ring);

    mesh.visible = false;
    this.entityGroup.add(mesh);
    this.ghostRunnerMesh = mesh;
    this.ghostRunnerRing = ring;
    this.ghostRunnerMat = runnerMat;
    this.ghostRingMat = ringMat;
  }

  private updatePlayGhost(sim: SimWorld): void {
    const frames = this.playGhostFrames;
    if (!this.playGhostVisible || !frames || frames.length < 2) {
      if (this.ghostRunnerMesh) {
        this.ghostRunnerMesh.visible = false;
      }
      return;
    }

    const t = sim.elapsedSec;
    const lastFrame = frames[frames.length - 1];
    if (t > lastFrame.t + 0.5) {
      if (this.ghostRunnerMesh) {
        this.ghostRunnerMesh.visible = false;
      }
      return;
    }

    this.ensureGhostRunnerMesh();
    const mesh = this.ghostRunnerMesh;
    if (!mesh) return;

    let a = frames[0];
    let b = frames[0];
    let frac = 0;

    if (t >= lastFrame.t) {
      a = lastFrame;
      b = lastFrame;
    } else if (t > frames[0].t) {
      let lo = 0;
      let hi = frames.length - 2;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (frames[mid + 1].t < t) {
          lo = mid + 1;
        } else if (frames[mid].t > t) {
          hi = mid - 1;
        } else {
          lo = mid;
          break;
        }
      }
      const idx = THREE.MathUtils.clamp(lo, 0, frames.length - 2);
      a = frames[idx];
      b = frames[idx + 1];
      const span = b.t - a.t;
      frac = span > 1e-6 ? THREE.MathUtils.clamp((t - a.t) / span, 0, 1) : 0;
    }

    const ix = THREE.MathUtils.lerp(a.x, b.x, frac);
    const iy = THREE.MathUtils.lerp(a.y, b.y, frac);
    const wyBottom = sim.rows - (iy + sim.player.h * 0.5);

    mesh.position.set(ix, wyBottom, LAYER_Z.play - 0.08);
    mesh.scale.setScalar(sim.player.h);
    mesh.visible = true;

    const activeFrame = frac >= 1 ? b : a;
    const targetRotY = activeFrame.f > 0 ? 0.92 : -0.92;
    mesh.rotation.y += (targetRotY - mesh.rotation.y) * 0.28;

    const swing =
      activeFrame.s === "run" && t <= lastFrame.t
        ? Math.sin(this.elapsed * 16) * 0.65
        : activeFrame.s === "jump"
        ? 0.35
        : activeFrame.s === "fall"
        ? -0.28
        : 0;
    const leftLeg = mesh.userData.leftLeg as THREE.Object3D | undefined;
    const rightLeg = mesh.userData.rightLeg as THREE.Object3D | undefined;
    const leftArm = mesh.userData.leftArm as THREE.Object3D | undefined;
    const rightArm = mesh.userData.rightArm as THREE.Object3D | undefined;
    if (leftLeg) leftLeg.rotation.x = swing;
    if (rightLeg) rightLeg.rotation.x = -swing;
    if (leftArm) leftArm.rotation.x = -swing * 0.85;
    if (rightArm) rightArm.rotation.x = swing * 0.85;

    const fade =
      t > lastFrame.t ? THREE.MathUtils.clamp(1 - (t - lastFrame.t) / 0.5, 0, 1) : 1;
    if (this.ghostRunnerMat) {
      this.ghostRunnerMat.opacity = 0.42 * fade;
    }
    if (this.ghostRingMat) {
      this.ghostRingMat.opacity = 0.5 * fade;
    }
  }

  private syncDynamicPlayTiles(sim: SimWorld, playLayer: ArrayLike<number>): void {
    const desiredSolidHidden = new Set<number>();
    const desiredCoinsHidden = new Set<number>();

    for (const idx of sim.hiddenTiles) {
      const code = playLayer[idx];
      if (isCollectibleAnimCode(code)) {
        desiredCoinsHidden.add(idx);
      } else {
        desiredSolidHidden.add(idx);
      }
    }
    for (const [idx, state] of sim.crumbling.entries()) {
      if (state.phase === "shaking") {
        desiredSolidHidden.add(idx);
      }
    }

    // Diff animated collectibles (coins, keys, boots, shield — fast visible toggle, zero chunk rebuild).
    for (const idx of desiredCoinsHidden) {
      if (!this.appliedCoinHidden.has(idx)) {
        const entry = this.animTiles.play.get(idx);
        if (entry) entry.group.visible = false;
        this.appliedCoinHidden.add(idx);
      }
    }
    for (const idx of this.appliedCoinHidden) {
      if (!desiredCoinsHidden.has(idx)) {
        const entry = this.animTiles.play.get(idx);
        if (entry) entry.group.visible = true;
        this.appliedCoinHidden.delete(idx);
      }
    }

    // Diff solid tiles, ON/OFF phase state, powered cells, and pressed plates (rebuild only affected 16x16 chunks!).
    const changedCells: GridPoint[] = [];
    for (const idx of desiredSolidHidden) {
      if (!this.appliedPlayHidden.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }
    for (const idx of this.appliedPlayHidden) {
      if (!desiredSolidHidden.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }

    if (sim.onOffState !== this.appliedOnOffState) {
      this.appliedOnOffState = sim.onOffState;
      for (let idx = 0; idx < playLayer.length; idx++) {
        if (isPhaseSensitiveCode(playLayer[idx])) {
          changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
        }
      }
    }

    for (const idx of sim.poweredCells) {
      if (!this.appliedPoweredCells.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }
    for (const idx of this.appliedPoweredCells) {
      if (!sim.poweredCells.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }

    for (const idx of sim.pressedPlates) {
      if (!this.appliedPressedPlates.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }
    for (const idx of this.appliedPressedPlates) {
      if (!sim.pressedPlates.has(idx)) {
        changedCells.push({ x: idx % sim.cols, y: Math.floor(idx / sim.cols) });
      }
    }

    if (changedCells.length > 0) {
      this.appliedPlayHidden = desiredSolidHidden;
      this.appliedPoweredCells = new Set(sim.poweredCells);
      this.appliedPressedPlates = new Set(sim.pressedPlates);
      const phaseState: PhaseMeshState = {
        onOffState: sim.onOffState,
        poweredCells: this.appliedPoweredCells,
        pressedPlates: this.appliedPressedPlates,
      };
      const dirtyKeys = getDirtyChunksForCells(
        changedCells,
        sim.cols,
        sim.rows,
        CHUNK_SIZE
      );
      for (const key of dirtyKeys) {
        const [cxStr, cyStr] = key.split(",");
        this.rebuildChunk(
          "play",
          Number(cxStr),
          Number(cyStr),
          playLayer,
          sim.cols,
          sim.rows,
          this.appliedPlayHidden,
          phaseState
        );
      }
    }
  }

  private updateCrumbleOverlays(sim: SimWorld): void {
    const active = new Set<number>();
    for (const [idx, state] of sim.crumbling.entries()) {
      if (state.phase !== "shaking") continue;
      active.add(idx);
      let mesh = this.crumbleOverlays.get(idx);
      if (!mesh) {
        mesh = new THREE.Mesh(this.crumbleOverlayGeo, this.crumbleOverlayMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.crumbleOverlayGroup.add(mesh);
        this.crumbleOverlays.set(idx, mesh);
      }
      const jx = Math.sin(this.elapsed * 58 + idx) * 0.06;
      const jy = Math.cos(this.elapsed * 47 + idx * 1.7) * 0.035;
      mesh.position.set(
        state.gx + 0.5 + jx,
        sim.rows - 1 - state.gy + 0.5 + jy,
        LAYER_Z.play
      );
    }

    for (const [idx, mesh] of this.crumbleOverlays.entries()) {
      if (!active.has(idx)) {
        this.crumbleOverlayGroup.remove(mesh);
        this.crumbleOverlays.delete(idx);
      }
    }
  }

  private clearCrumbleOverlays(): void {
    for (const mesh of this.crumbleOverlays.values()) {
      this.crumbleOverlayGroup.remove(mesh);
    }
    this.crumbleOverlays.clear();
  }

  private processSimEvents(sim: SimWorld, events: SimEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case "jump":
          this.playerSquashY = ev.doubleJump ? 1.38 : ev.wall ? 1.24 : 1.32;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.1,
            ev.doubleJump ? 10 : 6,
            ev.doubleJump ? 0x38bdf8 : 0xe2e8f0,
            ev.doubleJump ? 4.2 : 2.8,
            0.11
          );
          break;
        case "land": {
          const squash = THREE.MathUtils.clamp(
            0.90 - ev.impactSpeed * 0.015,
            0.66,
            0.88
          );
          this.playerSquashY = squash;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.15, 7, 0xcbd5e1, 3.0, 0.10);
          break;
        }
        case "bounce":
          this.playerSquashY = 1.48;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.15,
            14,
            this.currentBiome.accent,
            5.8,
            0.14
          );
          break;
        case "dash":
          this.playerSquashY = 0.78;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.1,
            10,
            this.currentBiome.portalColor,
            4.8,
            0.13
          );
          break;
        case "coin":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.25, 12, 0xfbbf24, 4.6, 0.13);
          break;
        case "crate_break":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.25, 16, 0xb45309, 5.8, 0.16);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.16);
          break;
        case "crumble_fall":
          this.particles.spawnBurst(
            ev.gx + 0.5,
            sim.rows - 1 - ev.gy + 0.5,
            0.25,
            12,
            0xb08968,
            4.2,
            0.15
          );
          break;
        case "crumble_respawn":
          this.particles.spawnBurst(
            ev.gx + 0.5,
            sim.rows - 1 - ev.gy + 0.5,
            0.25,
            6,
            0xe2e8f0,
            2.4,
            0.10
          );
          break;
        case "shoot":
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.2,
            4,
            ev.fromPlayer ? 0x5eead4 : 0xfb7185,
            3.2,
            0.09
          );
          break;
        case "hit":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.25, 8, ev.color, 4.5, 0.12);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.12);
          break;
        case "stomp":
          this.playerSquashY = 1.36;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.25,
            ev.killed ? 18 : 10,
            ev.color,
            5.6,
            0.14
          );
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.22);
          break;
        case "hurt":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.3, 14, 0xef4444, 5.2, 0.14);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.34);
          break;
        case "heal":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.25, 12, 0x2dd4bf, 4.2, 0.12);
          break;
        case "portal":
        case "victory":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.35, 32, this.currentBiome.portalColor, 7.2, 0.16);
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.35, 22, 0xfbbf24, 6.4, 0.14);
          break;
        case "defeat":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.35, 28, 0xef4444, 6.8, 0.16);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.42);
          break;
        case "chime":
        case "burst_fx":
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.2,
            10,
            ev.type === "burst_fx" ? ev.color : 0xfde047,
            4.0,
            0.11
          );
          break;
        // Phase 2 juicy feedback events
        case "switch_toggle":
          this.particles.spawnBurst(
            ev.gx + 0.5,
            sim.rows - 1 - ev.gy + 0.5,
            0.3,
            18,
            ev.onOffState ? 0xef4444 : 0x38bdf8,
            5.4,
            0.14
          );
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.14);
          break;
        case "checkpoint":
          this.particles.spawnBurst(
            ev.gx + 0.5,
            sim.rows - 1 - ev.gy + 0.5,
            0.3,
            22,
            0x34d399,
            5.8,
            0.14
          );
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.10);
          break;
        case "key_pickup":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.3, 16, 0xfde047, 5.2, 0.14);
          break;
        case "door_unlock":
          this.particles.spawnBurst(
            ev.gx + 0.5,
            sim.rows - 1 - ev.gy + 0.5,
            0.3,
            22,
            0xfbbf24,
            6.2,
            0.16
          );
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.20);
          break;
        case "powerup":
          this.playerSquashY = 1.38;
          this.playerSquashVel = 0;
          this.particles.spawnBurst(
            ev.x,
            sim.rows - ev.y,
            0.3,
            20,
            ev.kind === "boots" ? 0x38bdf8 : 0x34d399,
            5.6,
            0.14
          );
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.12);
          break;
        case "shield_break":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.32, 24, 0x6ee7b7, 6.8, 0.15);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.26);
          break;
        case "boss_enrage":
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.35, 30, 0xef4444, 7.2, 0.17);
          this.particles.spawnBurst(ev.x, sim.rows - ev.y, 0.35, 18, 0xfbbf24, 6.0, 0.15);
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.38);
          break;
        default:
          break;
      }
    }
  }

  private syncPlayEntities(sim: SimWorld, alpha: number): void {
    // Player spring squash-stretch + articulated limb animation
    const p = sim.player;
    this.ensurePlayerMesh(sim.playerConfig.color);
    if (this.playerMesh) {
      const ix = THREE.MathUtils.lerp(p.prevX, p.x, alpha);
      const iy = THREE.MathUtils.lerp(p.prevY, p.y, alpha);
      const wx = ix + p.w * 0.5;
      const wyBottom = sim.rows - (iy + p.h);

      this.playerMesh.position.set(wx, wyBottom, LAYER_Z.play);
      const baseScale = p.h;
      this.playerMesh.scale.setScalar(baseScale);
      // Slight 3/4 turn toward viewer so crest & visor both read clearly.
      const targetRotY = p.facing > 0 ? 0.92 : -0.92;
      this.playerMesh.rotation.y += (targetRotY - this.playerMesh.rotation.y) * 0.28;
      this.playerMesh.visible =
        p.invulnTimer <= 0 || Math.floor(this.elapsed * 20) % 2 === 0;

      if (this.playerShieldBubble) {
        this.playerShieldBubble.visible = p.hasShield;
        if (p.hasShield) {
          this.playerShieldBubble.rotation.y = this.elapsed * 1.4;
          const pulse = 1 + Math.sin(this.elapsed * 6) * 0.04;
          this.playerShieldBubble.scale.setScalar(pulse);
        }
      }

      // Return squash-and-stretch spring smoothly toward 1.0.
      const springForce = (1.0 - this.playerSquashY) * 140 - this.playerSquashVel * 14;
      this.playerSquashVel += springForce * (1 / 60);
      this.playerSquashY = THREE.MathUtils.clamp(
        this.playerSquashY + this.playerSquashVel * (1 / 60),
        0.58,
        1.65
      );
      const rig = this.playerMesh.userData.rig as THREE.Group | undefined;
      if (rig) {
        applySquashStretch(rig, this.playerSquashY);
      }

      const speedRatio = Math.min(1, Math.abs(p.vx) / Math.max(1, sim.playerConfig.speed));
      const swing = p.onGround
        ? Math.sin(this.elapsed * 16) * 0.72 * speedRatio
        : p.vy < 0
        ? 0.42
        : -0.35;
      const leftLeg = this.playerMesh.userData.leftLeg as THREE.Object3D | undefined;
      const rightLeg = this.playerMesh.userData.rightLeg as THREE.Object3D | undefined;
      const leftArm = this.playerMesh.userData.leftArm as THREE.Object3D | undefined;
      const rightArm = this.playerMesh.userData.rightArm as THREE.Object3D | undefined;
      if (leftLeg) leftLeg.rotation.x = swing;
      if (rightLeg) rightLeg.rotation.x = -swing;
      if (leftArm) leftArm.rotation.x = -swing * 0.85;
      if (rightArm) rightArm.rotation.x = swing * 0.85;

      // Update projected drop shadow directly underneath player.
      this.updateDropShadow(sim, wx, iy + p.h);
    }

    // Dynamic sim entities
    for (const ent of sim.entities) {
      let entry = this.entityMeshes.get(ent.id);
      const customSprite = this.customSprites[ent.cfg.archetype];
      if (
        !entry ||
        entry.isBoss !== ent.isBoss ||
        entry.customSprite !== customSprite
      ) {
        if (entry) {
          this.entityGroup.remove(entry.group);
        }
        const group = this.buildEntityGroup(
          ent.cfg.archetype,
          ent.cfg.color,
          ent.isBoss
        );
        group.userData.baseScale = ent.cfg.size;
        this.entityGroup.add(group);
        entry = {
          group,
          archetype: ent.cfg.archetype,
          color: ent.cfg.color,
          isBoss: ent.isBoss,
          customSprite,
        };
        this.entityMeshes.set(ent.id, entry);
      }
      entry.group.visible = ent.alive;
      if (!ent.alive) continue;

      const ex = THREE.MathUtils.lerp(ent.prevX, ent.x, alpha);
      const ey = THREE.MathUtils.lerp(ent.prevY, ent.y, alpha);
      const wx = ex + ent.w * 0.5;
      const anchorBottom = Boolean(entry.group.userData.anchorBottom);
      const wy = anchorBottom
        ? sim.rows - (ey + ent.h)
        : sim.rows - (ey + ent.h * 0.5);

      entry.group.position.set(wx, wy, LAYER_Z.play);
      entry.group.scale.setScalar(ent.cfg.size);
      entry.group.rotation.y = ent.dir > 0 ? 0.45 : -0.45;

      const rig = entry.group.userData.rig as THREE.Group | undefined;
      if (ent.cfg.archetype === "slime" && rig) {
        const pulse = 1 + Math.sin(this.elapsed * 7 + ent.orbitPhase) * 0.10;
        applySquashStretch(rig, ent.onGround ? pulse : 1.18);
      } else if (ent.cfg.archetype === "drone") {
        const rotor = entry.group.userData.rotor as THREE.Object3D | undefined;
        if (rotor) rotor.rotation.y += 0.35;
      } else if (ent.cfg.archetype === "bat") {
        const flap = Math.sin(this.elapsed * 18 + ent.orbitPhase) * 0.65;
        const lw = entry.group.userData.leftWing as THREE.Object3D | undefined;
        const rw = entry.group.userData.rightWing as THREE.Object3D | undefined;
        if (lw) lw.rotation.z = flap;
        if (rw) rw.rotation.z = -flap;
      } else if (ent.cfg.archetype === "golem" || ent.cfg.archetype === "companion") {
        const walk = Math.sin(this.elapsed * 9 + ent.orbitPhase) * 0.45 * Math.min(1, Math.abs(ent.vx));
        const ll = entry.group.userData.leftLeg as THREE.Object3D | undefined;
        const rl = entry.group.userData.rightLeg as THREE.Object3D | undefined;
        if (ll) ll.rotation.x = walk;
        if (rl) rl.rotation.x = -walk;
        const halo = entry.group.userData.halo as THREE.Object3D | undefined;
        if (halo) {
          halo.rotation.y += 0.04;
          halo.position.y = 0.90 + Math.sin(this.elapsed * 5 + ent.orbitPhase) * 0.04;
        }
      } else if (ent.cfg.archetype === "crystal") {
        const ring = entry.group.userData.outerRing as THREE.Object3D | undefined;
        const dia = entry.group.userData.diamond as THREE.Object3D | undefined;
        if (ring) ring.rotation.y += 0.05;
        if (dia) dia.rotation.y -= 0.03;
      }
    }
  }

  private updateDropShadow(sim: SimWorld, playerWorldX: number, playerBottomSimY: number): void {
    const gx = Math.floor(playerWorldX);
    if (gx < 0 || gx >= sim.cols) {
      this.dropShadow.visible = false;
      return;
    }

    const startGy = Math.max(0, Math.floor(playerBottomSimY - 0.05));
    let hitGy = -1;
    for (let gy = startGy; gy < sim.rows; gy++) {
      const idx = gy * sim.cols + gx;
      if (sim.hiddenTiles.has(idx)) continue;
      const code = sim.map[idx];
      const isPhaseSolid =
        (code === TileCode.PHASE_RED && sim.onOffState) ||
        (code === TileCode.PHASE_BLUE && !sim.onOffState);
      if (isSolidCode(code) || code === TileCode.ONEWAY || isPhaseSolid) {
        hitGy = gy;
        break;
      }
    }

    if (hitGy === -1) {
      this.dropShadow.visible = false;
      return;
    }

    const dist = Math.max(0, hitGy - playerBottomSimY);
    const scale = THREE.MathUtils.clamp(1 - dist * 0.095, 0.28, 1.0);
    this.dropShadow.visible = true;
    this.dropShadow.position.set(playerWorldX, sim.rows - hitGy + 0.025, LAYER_Z.play);
    this.dropShadow.scale.set(scale, 1, scale);
    this.shadowMaterial.opacity = THREE.MathUtils.clamp(0.55 - dist * 0.05, 0.14, 0.55);
  }

  private updateShots(sim: SimWorld, alpha: number): void {
    const count = Math.min(sim.shots.length, MAX_SHOT_INSTANCES);
    this.shotMesh.count = count;
    if (count === 0) return;

    for (let i = 0; i < count; i++) {
      const s = sim.shots[i];
      const sx = THREE.MathUtils.lerp(s.prevX, s.x, alpha);
      const sy = THREE.MathUtils.lerp(s.prevY, s.y, alpha);
      this.tmpVec3.set(sx, sim.rows - sy, LAYER_Z.play + 0.08);
      this.tmpQuat.setFromAxisAngle(
        this.sunUp,
        this.elapsed * 9 + s.id
      );
      this.tmpScale.setScalar(s.fromPlayer ? 0.92 : 1.05);
      this.tmpMat4.compose(this.tmpVec3, this.tmpQuat, this.tmpScale);
      this.shotMesh.setMatrixAt(i, this.tmpMat4);

      this.tmpColor.setHex(s.fromPlayer ? 0x5eead4 : 0xfb7185);
      this.shotMesh.setColorAt(i, this.tmpColor);
    }

    this.shotMesh.instanceMatrix.needsUpdate = true;
    if (this.shotMesh.instanceColor) {
      this.shotMesh.instanceColor.needsUpdate = true;
    }
  }

  private positionBuildModeEntities(rows: number, entities: EntityPlacement[]): void {
    for (const ent of entities) {
      const entry = this.entityMeshes.get(ent.id);
      if (!entry) continue;
      entry.group.visible = true;
      const wx = ent.x + ent.size * 0.5;
      const anchorBottom = Boolean(entry.group.userData.anchorBottom);
      const wy = anchorBottom
        ? rows - (ent.y + ent.size)
        : rows - (ent.y + ent.size * 0.5);
      entry.group.position.set(wx, wy, LAYER_Z.play);
      entry.group.rotation.y = 0.42;
    }
  }

  private updateBuildEntitiesIdle(dt: number): void {
    const rows = this.currentLevel?.rows ?? 18;
    for (let i = 0; i < this.currentEntities.length; i++) {
      const ent = this.currentEntities[i];
      const entry = this.entityMeshes.get(ent.id);
      if (!entry) continue;
      const phase = i * 1.3;
      const anchorBottom = Boolean(entry.group.userData.anchorBottom);
      const wy = anchorBottom
        ? rows - (ent.y + ent.size)
        : rows - (ent.y + ent.size * 0.5) + Math.sin(this.elapsed * 3 + phase) * 0.08;
      entry.group.position.y = wy;

      if (ent.archetype === "drone") {
        const rotor = entry.group.userData.rotor as THREE.Object3D | undefined;
        if (rotor) rotor.rotation.y += dt * 10;
      } else if (ent.archetype === "bat") {
        const flap = Math.sin(this.elapsed * 10 + phase) * 0.45;
        const lw = entry.group.userData.leftWing as THREE.Object3D | undefined;
        const rw = entry.group.userData.rightWing as THREE.Object3D | undefined;
        if (lw) lw.rotation.z = flap;
        if (rw) rw.rotation.z = -flap;
      } else if (ent.archetype === "crystal") {
        const ring = entry.group.userData.outerRing as THREE.Object3D | undefined;
        if (ring) ring.rotation.y += dt * 2.2;
      }
    }
  }

  private updateAnimatedTiles(dt: number): void {
    for (const id of LAYER_IDS) {
      for (const entry of this.animTiles[id].values()) {
        if (!entry.group.visible) continue;
        if (entry.kind === "coin" || entry.kind === "key" || entry.kind === "power_shield") {
          const spin = entry.group.userData.spin as THREE.Object3D | undefined;
          if (spin) {
            spin.rotation.y += dt * (entry.kind === "key" ? 2.2 : 2.6);
            spin.position.y = Math.sin(this.elapsed * 3.8 + entry.phase) * 0.09;
          }
        } else if (entry.kind === "power_boots") {
          const hover = entry.group.userData.hover as THREE.Object3D | undefined;
          if (hover) {
            hover.position.y = Math.sin(this.elapsed * 4.2 + entry.phase) * 0.11;
            hover.rotation.y = Math.sin(this.elapsed * 2.0 + entry.phase) * 0.35;
          }
        } else if (entry.kind === "portal") {
          const ring = entry.group.userData.innerRing as THREE.Object3D | undefined;
          const vortex = entry.group.userData.vortex as THREE.Object3D | undefined;
          if (ring) ring.rotation.z -= dt * 2.2;
          if (vortex) {
            const p = 0.94 + Math.sin(this.elapsed * 5 + entry.phase) * 0.06;
            vortex.scale.set(p, p, 1);
          }
        } else if (entry.kind === "spawn" || entry.kind === "checkpoint") {
          const flag = entry.group.userData.flag as THREE.Object3D | undefined;
          if (flag) {
            flag.rotation.y = Math.sin(this.elapsed * 4.5 + entry.phase) * 0.16;
          }
        } else if (entry.kind === "torch") {
          const flame = entry.group.userData.flame as THREE.Object3D | undefined;
          if (flame) {
            const s = 0.9 + Math.sin(this.elapsed * 14 + entry.phase) * 0.14;
            flame.scale.set(s, 0.92 + Math.cos(this.elapsed * 19 + entry.phase) * 0.18, s);
          }
        }
      }
    }
  }

  private updateParallaxAndEmbers(dt: number): void {
    const cx = this.currentLevel ? this.currentLevel.cols * 0.5 : 16;
    const cy = this.currentLevel ? this.currentLevel.rows * 0.5 : 9;
    const offX = this.curCamX - cx;
    const offY = this.curCamY - cy;

    for (let i = 0; i < this.monolithPositions.length; i++) {
      const m = this.monolithPositions[i];
      m.mesh.position.x = m.baseX + offX * m.depthFactor;
      m.mesh.position.y = m.baseY + offY * (m.depthFactor * 0.5);
    }

    const posAttr = this.emberGeometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const width = (this.currentLevel?.cols ?? 32) + 8;
    const height = (this.currentLevel?.rows ?? 18) + 6;
    for (let i = 0; i < EMBER_COUNT; i++) {
      const spd = this.emberSeeds[i * 4 + 3];
      arr[i * 3 + 1] += spd * dt;
      arr[i * 3 + 0] += Math.sin(this.elapsed * 0.9 + i) * 0.25 * dt;
      if (arr[i * 3 + 1] > height) {
        arr[i * 3 + 1] = -2;
        arr[i * 3 + 0] = -4 + Math.random() * width;
      }
    }
    posAttr.needsUpdate = true;
  }

  private updatePlacementPops(dt: number): void {
    let i = 0;
    while (i < this.pops.length) {
      const p = this.pops[i];
      p.age += dt;
      if (p.age >= p.duration) {
        this.popGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.pops.splice(i, 1);
        continue;
      }
      const t = p.age / p.duration;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - t) * 0.58;
      const s = 1 + Math.sin(t * Math.PI) * 0.24 - t * 0.12;
      p.mesh.scale.set(s, s, LAYER_DEPTH.play * s);
      i++;
    }
  }

  private rebuildGridOverlay(cols: number, rows: number): void {
    if (this.gridLines) {
      this.overlayGroup.remove(this.gridLines);
      this.gridLines.geometry.dispose();
      (this.gridLines.material as THREE.Material).dispose();
      this.gridLines = null;
    }

    const z = LAYER_Z[this.activeLayer] + LAYER_DEPTH[this.activeLayer] * 0.5 + 0.015;
    const positions: number[] = [];
    const colors: number[] = [];

    const minor = new THREE.Color(0x94a3b8);
    const major = new THREE.Color(0xe2e8f0);

    for (let x = 0; x <= cols; x++) {
      const c = x % 4 === 0 ? major : minor;
      positions.push(x, 0, z, x, rows, z);
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }
    for (let y = 0; y <= rows; y++) {
      const c = y % 4 === 0 ? major : minor;
      positions.push(0, y, z, cols, y, z);
      colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const mat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.gridLines = new THREE.LineSegments(geo, mat);
    this.gridLines.visible = this.mode === "build" && this.overlayFlags.showGrid;
    this.overlayGroup.add(this.gridLines);
  }

  private rebuildHoverWire(): void {
    if (this.hoverWire) {
      this.hoverGroup.remove(this.hoverWire);
      this.hoverWire.geometry.dispose();
      this.hoverWire = null;
    }
    const box = new THREE.BoxGeometry(1.03, 1.03, LAYER_DEPTH[this.activeLayer] + 0.06);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    this.hoverWire = new THREE.LineSegments(edges, this.hoverWireMat);
    this.hoverWire.visible = Boolean(this.hoverCell);
    this.hoverGroup.add(this.hoverWire);
  }

  private updateHoverVisuals(): void {
    const rows = this.currentLevel?.rows ?? 18;
    const z = LAYER_Z[this.activeLayer];
    const isErase = this.hoverTile === "empty";
    const colHex = isErase
      ? 0xef4444
      : (this.hoverTile && TILE_COLOR_MAP.get(this.hoverTile)) ?? this.currentBiome.accent;

    this.hoverWireMat.color.setHex(colHex);
    this.previewMat.color.setHex(colHex);

    if (this.hoverWire) {
      if (this.hoverCell) {
        this.hoverWire.visible = true;
        this.hoverWire.position.set(
          this.hoverCell.x + 0.5,
          rows - 1 - this.hoverCell.y + 0.5,
          z
        );
      } else {
        this.hoverWire.visible = false;
      }
    }

    const cells = this.hoverPreviewCells;
    const count = Math.min(cells.length, MAX_PREVIEW_CELLS);
    this.previewInstanced.count = count;
    if (count > 0) {
      const depth = LAYER_DEPTH[this.activeLayer] + 0.03;
      this.tmpQuat.identity();
      this.tmpScale.set(1, 1, depth);
      for (let i = 0; i < count; i++) {
        const pt = cells[i];
        this.tmpVec3.set(pt.x + 0.5, rows - 1 - pt.y + 0.5, z);
        this.tmpMat4.compose(this.tmpVec3, this.tmpQuat, this.tmpScale);
        this.previewInstanced.setMatrixAt(i, this.tmpMat4);
      }
      this.previewInstanced.instanceMatrix.needsUpdate = true;
    }
  }

  private rebuildGhostTrail(): void {
    this.clearGroupDisposables(this.ghostGroup);
    if (!this.currentLevel || this.ghostSamples.length < 2) {
      this.ghostGroup.visible = false;
      return;
    }

    const rows = this.currentLevel.rows;
    const z = LAYER_Z.play + 0.65;
    const pts: THREE.Vector3[] = [];
    const apexes: THREE.Vector3[] = [];

    for (let i = 0; i < this.ghostSamples.length; i++) {
      const s = this.ghostSamples[i];
      const v = new THREE.Vector3(s.x, rows - s.y, z);
      pts.push(v);
      if (i > 0 && this.ghostSamples[i - 1].vy < 0 && s.vy >= 0 && s.state !== "dead") {
        apexes.push(v.clone());
      }
    }

    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts);
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
    });
    this.ghostGroup.add(new THREE.Line(lineGeo, lineMat));

    if (apexes.length > 0) {
      const markerGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
      const markerMat = new THREE.MeshBasicMaterial({
        color: 0xfde047,
        toneMapped: false,
      });
      for (const a of apexes) {
        const m = new THREE.Mesh(markerGeo, markerMat);
        m.position.copy(a);
        m.rotation.set(Math.PI / 4, 0, Math.PI / 4);
        this.ghostGroup.add(m);
      }
    }

    const last = this.ghostSamples[this.ghostSamples.length - 1];
    if (last && last.state === "dead") {
      const xGeo = new THREE.BoxGeometry(0.56, 0.11, 0.10);
      const xMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        toneMapped: false,
      });
      const bar1 = new THREE.Mesh(xGeo, xMat);
      bar1.position.set(last.x, rows - last.y, z + 0.04);
      bar1.rotation.z = Math.PI / 4;
      const bar2 = new THREE.Mesh(xGeo, xMat);
      bar2.position.set(last.x, rows - last.y, z + 0.04);
      bar2.rotation.z = -Math.PI / 4;
      this.ghostGroup.add(bar1, bar2);
    }

    this.ghostGroup.visible = this.mode === "build" && this.overlayFlags.showGhostTrail;
  }

  private rebuildJumpArc(): void {
    this.clearGroupDisposables(this.jumpArcGroup);
    if (
      !this.currentLevel ||
      !this.overlayFlags.showJumpRuler ||
      !this.hoverJumpFrom
    ) {
      this.jumpArcGroup.visible = false;
      return;
    }

    const rows = this.currentLevel.rows;
    const cols = this.currentLevel.cols;
    const fx = this.hoverJumpFrom.x;
    const fy = this.hoverJumpFrom.y;
    const standingCode =
      fx >= 0 && fx < cols && fy >= 0 && fy < rows
        ? this.currentLevel.layers.play[fy * cols + fx]
        : TileCode.EMPTY;
    const ox = fx + 0.5;
    const oy =
      isSolidCode(standingCode) || standingCode === TileCode.ONEWAY
        ? rows - fy + 0.06
        : rows - 1 - fy + 0.06;
    const z = LAYER_Z.play + 0.68;

    const rightPts = predictJumpArcLocal(ox, oy, this.hoverPlayerCfg, 1, 22);
    const dotGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const rightMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.78,
      toneMapped: false,
    });
    for (let i = 0; i < rightPts.length; i++) {
      const pt = rightPts[i];
      if (pt.y < 0 || pt.x < 0 || pt.x > this.currentLevel.cols) continue;
      const dot = new THREE.Mesh(dotGeo, rightMat);
      dot.position.set(pt.x, pt.y, z);
      this.jumpArcGroup.add(dot);
    }

    // Subtle secondary leftward arc for symmetric reach readability
    const leftPts = predictJumpArcLocal(ox, oy, this.hoverPlayerCfg, -1, 14);
    const leftMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.34,
      toneMapped: false,
    });
    for (let i = 1; i < leftPts.length; i++) {
      const pt = leftPts[i];
      if (pt.y < 0 || pt.x < 0 || pt.x > this.currentLevel.cols) continue;
      const dot = new THREE.Mesh(dotGeo, leftMat);
      dot.position.set(pt.x, pt.y, z);
      dot.scale.setScalar(0.8);
      this.jumpArcGroup.add(dot);
    }

    this.jumpArcGroup.visible = this.mode === "build" && this.overlayFlags.showJumpRuler;
  }

  private rebuildTestPin(): void {
    this.clearGroupDisposables(this.testPinGroup);
    if (!this.currentLevel || !this.testPin) {
      this.testPinGroup.visible = false;
      return;
    }

    const rows = this.currentLevel.rows;
    const px = this.testPin.x + 0.5;
    const py = rows - 1 - this.testPin.y + 0.5;
    const z = LAYER_Z.play + 0.66;

    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(px, py - 0.5, z),
      new THREE.Vector3(px, py + 1.05, z),
    ]);
    const lineMat = new THREE.LineDashedMaterial({
      color: 0x22d3ee,
      dashSize: 0.16,
      gapSize: 0.10,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(lineGeo, lineMat);
    line.computeLineDistances();
    this.testPinGroup.add(line);

    const gemGeo = new THREE.BoxGeometry(0.32, 0.32, 0.16);
    const gemMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      toneMapped: false,
    });
    const beacon = new THREE.Mesh(gemGeo, gemMat);
    beacon.name = "pin_beacon";
    beacon.position.set(px, py + 1.05, z);
    beacon.rotation.z = Math.PI / 4;
    this.testPinGroup.add(beacon);

    this.testPinGroup.visible = true;
  }

  private rebuildSelectedEntityOverlay(): void {
    this.clearGroupDisposables(this.selectedEntityGroup);
    if (!this.currentLevel || !this.selectedEntityId) {
      this.selectedEntityGroup.visible = false;
      return;
    }

    const ent = this.currentEntities.find((e) => e.id === this.selectedEntityId);
    if (!ent) {
      this.selectedEntityGroup.visible = false;
      return;
    }

    const rows = this.currentLevel.rows;
    const scaleBoost = ent.isBoss ? 1.42 : 1.0;
    const w = Math.max(0.75, ent.size * scaleBoost) + 0.28;
    const h = Math.max(0.75, ent.size * scaleBoost) + 0.28;
    const cx = ent.x + ent.size * 0.5;
    const cy = rows - (ent.y + ent.size * 0.5);
    const z = LAYER_Z.play;

    const ringGroup = new THREE.Group();
    ringGroup.name = "selected_entity_ring";
    ringGroup.position.set(cx, cy, z);

    const boxGeo = new THREE.BoxGeometry(w, h, 1.16);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    const wireMat = new THREE.LineBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.95,
    });
    const frame = new THREE.LineSegments(edges, wireMat);
    ringGroup.add(frame);

    // Glowing teal pedestal ring under the selected actor
    const ringGeo = new THREE.RingGeometry(w * 0.48, w * 0.58, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
    });
    const pedestalRing = new THREE.Mesh(ringGeo, ringMat);
    pedestalRing.position.set(0, -h * 0.48, 0);
    ringGroup.add(pedestalRing);

    this.selectedEntityGroup.add(ringGroup);
    this.selectedEntityGroup.visible = this.mode === "build";
  }

  private updateWirePlayVisuals(sim: SimWorld): void {
    if (this.wireEntries.size === 0) return;
    const pulse = 0.78 + Math.sin(this.elapsed * 14) * 0.22;
    for (const [id, entry] of this.wireEntries.entries()) {
      const energized = sim.activeWireIds.has(id);
      if (energized) {
        entry.tubeMat.opacity = pulse;
        entry.tubeMat.color.setHex(entry.baseColor).lerp(this.tmpColor.setHex(0xffffff), 0.35);
        for (const pm of entry.portMats) {
          pm.opacity = 1.0;
          pm.color.setHex(0xffffff);
        }
      } else {
        entry.tubeMat.opacity = 0.24;
        entry.tubeMat.color.setHex(entry.baseColor);
        for (const pm of entry.portMats) {
          pm.opacity = 0.42;
          pm.color.setHex(entry.baseColor);
        }
      }
    }
  }

  private resetWireBuildVisuals(): void {
    for (const entry of this.wireEntries.values()) {
      entry.tubeMat.opacity = 0.86;
      entry.tubeMat.color.setHex(entry.baseColor);
      for (const pm of entry.portMats) {
        pm.opacity = 0.96;
        pm.color.setHex(entry.baseColor);
      }
    }
  }

  private updateCheckpointVisuals(sim: SimWorld): void {
    const desiredIdx = sim.checkpoint
      ? sim.checkpoint.y * sim.cols + sim.checkpoint.x
      : -1;
    if (desiredIdx === this.activeCheckpointIdx) return;

    if (this.activeCheckpointIdx >= 0) {
      const prev = this.animTiles.play.get(this.activeCheckpointIdx);
      const prevMat = prev?.group.userData.flagMat as
        | THREE.MeshStandardMaterial
        | undefined;
      if (prevMat) {
        prevMat.color.setHex(0x64748b);
        prevMat.emissive.setHex(0x0f766e);
        prevMat.emissiveIntensity = 0.35;
      }
    }

    this.activeCheckpointIdx = desiredIdx;
    if (desiredIdx >= 0) {
      const next = this.animTiles.play.get(desiredIdx);
      const nextMat = next?.group.userData.flagMat as
        | THREE.MeshStandardMaterial
        | undefined;
      if (nextMat) {
        nextMat.color.setHex(0x10b981);
        nextMat.emissive.setHex(0x34d399);
        nextMat.emissiveIntensity = 1.55;
      }
    }
  }

  private resetCheckpointVisuals(): void {
    for (const entry of this.animTiles.play.values()) {
      if (entry.kind !== "checkpoint") continue;
      const mat = entry.group.userData.flagMat as
        | THREE.MeshStandardMaterial
        | undefined;
      if (mat) {
        mat.color.setHex(0x64748b);
        mat.emissive.setHex(0x0f766e);
        mat.emissiveIntensity = 0.35;
      }
    }
    this.activeCheckpointIdx = -1;
  }

  private updateOverlayPulse(): void {
    const beacon = this.testPinGroup.getObjectByName("pin_beacon");
    if (beacon) {
      beacon.rotation.y = this.elapsed * 2.4;
    }
    const selRing = this.selectedEntityGroup.getObjectByName("selected_entity_ring");
    if (selRing) {
      const s = 1 + Math.sin(this.elapsed * 5.2) * 0.035;
      selRing.scale.setScalar(s);
    }
  }

  private clearGroupDisposables(group: THREE.Group): void {
    const seenGeos = new Set<THREE.BufferGeometry>();
    const seenMats = new Set<THREE.Material>();

    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.LineSegments) {
        if (obj.geometry) seenGeos.add(obj.geometry);
        if (Array.isArray(obj.material)) {
          for (const m of obj.material) seenMats.add(m);
        } else if (obj.material) {
          seenMats.add(obj.material);
        }
      }
    });

    while (group.children.length > 0) {
      group.remove(group.children[0]);
    }
    for (const g of seenGeos) g.dispose();
    for (const m of seenMats) m.dispose();
  }
}
