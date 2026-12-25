import { BIOMES } from "@/engine/catalog";
import type { BiomeId, SimEvent, TileType } from "@/engine/types";

type ZzfxFn = (...parameters: Array<number | undefined>) => unknown;

interface ZzfxModule {
  zzfx: ZzfxFn;
  ZZFX: {
    volume: number;
    audioContext?: AudioContext;
  };
}

let audioMuted = false;
let audioCtx: AudioContext | null = null;
let zzfxModule: ZzfxModule | null = null;
let zzfxLoading: Promise<ZzfxModule | null> | null = null;

let lastPaintNoteMs = 0;
let lastHitSfxMs = 0;
let lastLandSfxMs = 0;

function hasWebAudio(): boolean {
  return typeof window !== "undefined" && typeof AudioContext === "function";
}

function getOrCreateContext(): AudioContext | null {
  if (!hasWebAudio()) return null;
  try {
    if (!audioCtx) {
      audioCtx = zzfxModule?.ZZFX.audioContext ?? new AudioContext();
    }
    if (zzfxModule?.ZZFX && zzfxModule.ZZFX.audioContext !== audioCtx) {
      const oldCtx = zzfxModule.ZZFX.audioContext;
      zzfxModule.ZZFX.audioContext = audioCtx;
      if (oldCtx && oldCtx !== audioCtx && oldCtx.state !== "closed") {
        void oldCtx.close().catch(() => {});
      }
    }
    if (audioCtx.state === "suspended") {
      void audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  } catch {
    return null;
  }
}

function loadZzfx(): Promise<ZzfxModule | null> {
  if (!hasWebAudio()) return Promise.resolve(null);
  if (zzfxModule) return Promise.resolve(zzfxModule);
  if (!zzfxLoading) {
    // zzfx v1.4.0 instantiates `new AudioContext` at module evaluation time,
    // so lazy dynamic import keeps SSR/Node completely safe.
    zzfxLoading = (
      // @ts-expect-error -- zzfx v1.4.0 ships without bundled TypeScript declarations
      import("zzfx") as Promise<ZzfxModule>
    )
      .then((mod) => {
        zzfxModule = mod;
        if (mod.ZZFX) {
          mod.ZZFX.volume = 0.28;
          if (audioCtx && mod.ZZFX.audioContext !== audioCtx) {
            const oldCtx = mod.ZZFX.audioContext;
            mod.ZZFX.audioContext = audioCtx;
            if (oldCtx && oldCtx !== audioCtx && oldCtx.state !== "closed") {
              void oldCtx.close().catch(() => {});
            }
          } else if (!audioCtx && mod.ZZFX.audioContext) {
            audioCtx = mod.ZZFX.audioContext;
          }
        }
        return mod;
      })
      .catch(() => null);
  }
  return zzfxLoading;
}

function playZzfx(params: Array<number | undefined>): void {
  if (audioMuted || !hasWebAudio()) return;
  try {
    getOrCreateContext();
    if (zzfxModule) {
      zzfxModule.zzfx(...params);
      return;
    }
    const queuedAt = Date.now();
    void loadZzfx().then((mod) => {
      if (!mod || audioMuted || Date.now() - queuedAt > 140) return;
      try {
        const ctx = getOrCreateContext();
        if (ctx && ctx.state === "suspended") {
          void ctx.resume().catch(() => {});
        }
        mod.zzfx(...params);
      } catch {
        // Ignore playback errors in restricted contexts.
      }
    });
  } catch {
    // Never throw from audio synthesis.
  }
}

function playTone(
  freq: number,
  durationSec: number,
  waveform: OscillatorType,
  gainPeak: number,
  endFreq?: number,
  lowpassHz?: number
): void {
  if (audioMuted) return;
  const ctx = getOrCreateContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = waveform;
    osc.frequency.setValueAtTime(Math.max(40, freq), now);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        now + durationSec
      );
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    if (lowpassHz !== undefined) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(lowpassHz, now);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  } catch {
    // Ignore Web Audio errors when blocked or unsupported.
  }
}

export function setAudioMuted(muted: boolean): void {
  const wasMuted = audioMuted;
  audioMuted = muted;
  if (wasMuted && !muted && bgmActive && audioCtx) {
    bgmNextStepTime = audioCtx.currentTime + 0.05;
  }
}

export function isAudioMuted(): boolean {
  return audioMuted;
}

export function unlockAudio(): void {
  if (!hasWebAudio()) return;
  try {
    const ctx = getOrCreateContext();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    void loadZzfx();
  } catch {
    // Safe no-op if blocked.
  }
}

export function playSimEvent(ev: SimEvent): void {
  if (audioMuted || !hasWebAudio()) return;

  const now = typeof performance !== "undefined" ? performance.now() : Date.now();

  switch (ev.type) {
    case "jump":
      if (ev.doubleJump) {
        playZzfx([0.72, 0.03, 420, 0.004, 0.04, 0.11, 0, 1.0, 22, 0, 140, 0.04]);
      } else if (ev.wall) {
        playZzfx([0.65, 0.04, 340, 0.005, 0.04, 0.09, 1, 1.3, 18]);
      } else {
        playZzfx([0.7, 0.04, 240, 0.005, 0.04, 0.11, 0, 1.1, 16]);
      }
      break;
    case "land":
      if (ev.impactSpeed < 4.5 || now - lastLandSfxMs < 90) break;
      lastLandSfxMs = now;
      playZzfx([
        Math.min(0.45, 0.16 + ev.impactSpeed * 0.015),
        0.05,
        115,
        0.002,
        0.01,
        0.06,
        4,
        1.2,
        -6,
      ]);
      break;
    case "bounce":
      playZzfx([0.85, 0.03, 210, 0.005, 0.08, 0.18, 0, 1.0, 26, 0, 180, 0.06]);
      break;
    case "dash":
      playZzfx([0.55, 0.05, 420, 0.004, 0.04, 0.11, 4, 0.8, -14, 0, 0, 0, 0, 0.4]);
      break;
    case "coin":
      playZzfx([0.75, 0.02, 740, 0.004, 0.05, 0.16, 0, 0.9, 0, 0, 320, 0.055]);
      break;
    case "shoot":
      if (ev.fromPlayer) {
        playZzfx([0.5, 0.04, 620, 0.002, 0.02, 0.07, 2, 1.2, -32]);
      } else {
        playZzfx([0.38, 0.05, 310, 0.004, 0.03, 0.09, 5, 1.0, -16]);
      }
      break;
    case "hit":
      if (now - lastHitSfxMs < 45) break;
      lastHitSfxMs = now;
      playZzfx([0.4, 0.06, 260, 0.001, 0.01, 0.05, 3, 1.4, -18, 0, 0, 0, 0, 0.35]);
      break;
    case "stomp":
      if (ev.killed) {
        playZzfx([0.85, 0.03, 180, 0.004, 0.05, 0.14, 1, 1.1, 20, 0, 220, 0.05]);
      } else {
        playZzfx([0.7, 0.04, 210, 0.003, 0.03, 0.09, 1, 1.2, 12]);
      }
      break;
    case "crate_break":
      playZzfx([0.75, 0.06, 175, 0.002, 0.03, 0.11, 4, 1.6, -12, 0, 0, 0, 0, 0.7]);
      break;
    case "crumble_shake":
      playZzfx([0.28, 0.08, 120, 0.002, 0.02, 0.05, 4, 1.8, -2, 0, 0, 0, 0, 0.5]);
      break;
    case "crumble_fall":
      playZzfx([0.48, 0.05, 160, 0.004, 0.06, 0.14, 2, 1.4, -16]);
      break;
    case "crumble_respawn":
      playZzfx([0.35, 0.03, 390, 0.004, 0.03, 0.08, 0, 1.0, 10]);
      break;
    case "heal":
      playZzfx([0.65, 0.02, 520, 0.01, 0.06, 0.18, 0, 0.85, 4, 0, 180, 0.07]);
      break;
    case "hurt":
      playZzfx([0.85, 0.05, 195, 0.004, 0.06, 0.18, 2, 1.6, -18, 0, 0, 0, 0, 0.45]);
      break;
    case "portal":
      playZzfx([0.65, 0.02, 440, 0.01, 0.08, 0.24, 0, 0.9, 14, 0, 260, 0.08]);
      break;
    case "victory":
      playTone(523.25, 0.12, "triangle", 0.09);
      setTimeout(() => playTone(659.25, 0.12, "triangle", 0.09), 80);
      setTimeout(() => playTone(783.99, 0.14, "triangle", 0.09), 160);
      setTimeout(() => playTone(1046.5, 0.28, "sine", 0.1), 245);
      break;
    case "defeat":
      playZzfx([0.8, 0.02, 310, 0.01, 0.12, 0.34, 2, 1.3, -10, 0, -90, 0.12]);
      break;
    case "chime":
      playZzfx([0.5, 0.02, 880, 0.008, 0.05, 0.28, 0, 0.8, 0, 0, 220, 0.06]);
      break;
    case "switch_toggle":
      playZzfx([
        0.7,
        0.02,
        ev.onOffState ? 520 : 380,
        0.002,
        0.03,
        0.08,
        1,
        1.1,
        ev.onOffState ? 14 : -12,
      ]);
      break;
    case "checkpoint":
      playTone(440, 0.1, "triangle", 0.08);
      setTimeout(() => playTone(554.37, 0.1, "triangle", 0.08), 70);
      setTimeout(() => playTone(659.25, 0.18, "sine", 0.09), 140);
      break;
    case "key_pickup":
      playZzfx([0.75, 0.02, 880, 0.004, 0.05, 0.16, 0, 0.85, 6, 0, 360, 0.05]);
      break;
    case "door_unlock":
      playZzfx([0.75, 0.03, 280, 0.005, 0.06, 0.18, 1, 1.2, 16, 0, 220, 0.06]);
      break;
    case "powerup":
      if (ev.kind === "boots") {
        playTone(523.25, 0.08, "triangle", 0.08, 659.25);
        setTimeout(() => playTone(783.99, 0.15, "sine", 0.09, 1046.5), 65);
      } else {
        playTone(440, 0.09, "sine", 0.08, 587.33);
        setTimeout(() => playTone(659.25, 0.18, "triangle", 0.09, 880), 70);
      }
      break;
    case "shield_break":
      playZzfx([0.8, 0.05, 520, 0.003, 0.05, 0.16, 4, 1.4, -22, 0, -140, 0.05, 0, 0.6]);
      break;
    case "boss_enrage":
      playZzfx([0.9, 0.04, 150, 0.01, 0.12, 0.28, 2, 1.5, -8, 0, 90, 0.09, 0, 0.4]);
      break;
    case "burst_fx":
      // Visual-only particle event; intentionally silent to prevent audio spam.
      break;
  }
}

export function playPaintNote(
  tileType: TileType,
  gridY: number,
  rows: number,
  biome: BiomeId,
  streakStep: number
): void {
  if (audioMuted || !hasWebAudio()) return;

  const nowMs =
    typeof performance !== "undefined" ? performance.now() : Date.now();
  if (nowMs - lastPaintNoteMs < 65) return;
  lastPaintNoteMs = nowMs;

  const scale =
    BIOMES[biome]?.pentatonicScaleHz ?? BIOMES.citadel.pentatonicScaleHz;
  const maxRow = Math.max(1, rows - 1);
  const clampedY = Math.max(0, Math.min(maxRow, gridY));
  const normHeight = 1 - clampedY / maxRow;
  const baseIdx = Math.round(normHeight * (scale.length - 1));
  const nudge = Math.max(0, Math.trunc(streakStep)) % 3;
  const idx = Math.max(0, Math.min(scale.length - 1, baseIdx + (nudge === 2 ? 1 : 0)));
  const freq = scale[idx] ?? 440;

  if (tileType === "coin" || tileType === "portal" || tileType === "ice" || tileType === "spawn" || tileType === "torch") {
    playTone(freq * (tileType === "coin" ? 1.5 : 1), 0.16, "sine", 0.065, freq * (tileType === "portal" ? 1.25 : tileType === "coin" ? 1.51 : 1.0));
  } else if (tileType === "lava" || tileType === "crate" || tileType === "bounce") {
    const wave: OscillatorType = tileType === "crate" ? "square" : "sawtooth";
    const end = tileType === "bounce" ? freq * 1.4 : freq * 0.92;
    playTone(freq * 0.75, 0.12, wave, 0.045, end, tileType === "lava" ? 900 : 1400);
  } else {
    playTone(freq * 0.75, 0.11, "triangle", 0.065, freq * 0.74);
  }
}

export function playEraseNote(): void {
  if (audioMuted || !hasWebAudio()) return;
  playTone(210, 0.08, "triangle", 0.055, 115);
}

export function playUndoNote(): void {
  if (audioMuted || !hasWebAudio()) return;
  playTone(392, 0.09, "sine", 0.055, 293.66);
}

export function playModeSwitch(toPlay: boolean): void {
  if (audioMuted || !hasWebAudio()) return;
  if (toPlay) {
    playTone(392, 0.08, "triangle", 0.075, 440);
    setTimeout(() => playTone(587.33, 0.14, "sine", 0.08, 659.25), 55);
  } else {
    playTone(523.25, 0.08, "triangle", 0.065, 440);
    setTimeout(() => playTone(329.63, 0.14, "sine", 0.065, 293.66), 55);
  }
}

// ---------------------------------------------------------------------------
// Adaptive Procedural Background Music (Single-Clock Lookahead Step Sequencer)
// ---------------------------------------------------------------------------

type BgmMode = "build" | "play";

interface BiomeMusicDef {
  bpm: number;
  buildArp: number[];
  playLead: number[];
  playBass: number[];
  hatSteps: number[];
  kickSteps: number[];
}

const BIOME_MUSIC: Record<BiomeId, BiomeMusicDef> = {
  citadel: {
    bpm: 126,
    buildArp: [0, -1, 2, -1, 4, -1, 5, -1, 4, -1, 2, -1, 3, -1, 1, -1],
    playLead: [0, 2, 4, -1, 5, 4, 2, -1, 3, 5, 7, -1, 6, 4, 5, -1],
    playBass: [0, -1, -1, 0, 2, -1, -1, 2, 3, -1, -1, 3, 1, -1, 4, -1],
    kickSteps: [0, 4, 8, 12],
    hatSteps: [2, 6, 10, 14, 15],
  },
  magma: {
    bpm: 138,
    buildArp: [0, -1, 3, -1, 4, -1, 2, -1, 0, -1, 5, -1, 3, -1, 1, -1],
    playLead: [0, 0, 3, 2, 5, -1, 4, 2, 0, 2, 4, 5, 7, -1, 5, 3],
    playBass: [0, -1, 0, -1, 1, -1, 0, -1, 2, -1, 2, -1, 3, -1, 1, -1],
    kickSteps: [0, 3, 6, 8, 10, 12],
    hatSteps: [2, 4, 7, 10, 11, 14, 15],
  },
  glacier: {
    bpm: 118,
    buildArp: [5, -1, -1, 4, 2, -1, -1, 0, 6, -1, -1, 4, 3, -1, -1, 1],
    playLead: [5, -1, 7, 6, 4, -1, 2, 4, 5, 7, 8, -1, 7, 5, 4, -1],
    playBass: [0, -1, -1, -1, 2, -1, -1, -1, 4, -1, -1, -1, 3, -1, 1, -1],
    kickSteps: [0, 8, 12],
    hatSteps: [2, 6, 10, 14],
  },
  ruins: {
    bpm: 128,
    buildArp: [0, -1, 1, -1, 3, -1, 4, -1, 2, -1, 5, -1, 3, -1, 0, -1],
    playLead: [0, 3, 2, -1, 4, 5, 7, -1, 5, 4, 2, -1, 3, 1, 2, -1],
    playBass: [0, -1, 2, -1, 3, -1, 0, -1, 1, -1, 3, -1, 4, -1, 2, -1],
    kickSteps: [0, 4, 7, 10, 12],
    hatSteps: [2, 6, 8, 11, 14, 15],
  },
};

const BGM_LOOKAHEAD_SEC = 0.12;
const BGM_INTERVAL_MS = 45;

let bgmTimerId: ReturnType<typeof setInterval> | null = null;
let bgmActive = false;
let bgmBiome: BiomeId = "citadel";
let bgmMode: BgmMode = "build";
let bgmStep = 0;
let bgmNextStepTime = 0;
let bgmNoiseBuffer: AudioBuffer | null = null;

function getNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
  if (bgmNoiseBuffer && bgmNoiseBuffer.sampleRate === ctx.sampleRate) {
    return bgmNoiseBuffer;
  }
  try {
    const len = Math.floor(ctx.sampleRate * 0.08);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    bgmNoiseBuffer = buf;
    return buf;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  when: number,
  freq: number,
  durationSec: number,
  waveform: OscillatorType,
  gainPeak: number,
  lowpassHz: number,
  endFreq?: number
): void {
  try {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = waveform;
    osc.frequency.setValueAtTime(Math.max(40, freq), when);
    if (endFreq !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(40, endFreq),
        when + durationSec
      );
    }

    filter.type = "lowpass";
    filter.frequency.setValueAtTime(lowpassHz, when);

    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(gainPeak, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + durationSec);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(when);
    osc.stop(when + durationSec + 0.02);
  } catch {
    // Ignore scheduling errors if context closes mid-tick.
  }
}

function scheduleHat(ctx: AudioContext, when: number, gainPeak: number): void {
  const buf = getNoiseBuffer(ctx);
  if (!buf) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(5200, when);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(when);
    src.stop(when + 0.055);
  } catch {
    // Ignore noise scheduling errors.
  }
}

function scheduleBgmStep(ctx: AudioContext, stepIdx: number, when: number): void {
  const pattern = BIOME_MUSIC[bgmBiome] ?? BIOME_MUSIC.citadel;
  const scale =
    BIOMES[bgmBiome]?.pentatonicScaleHz ?? BIOMES.citadel.pentatonicScaleHz;
  const stepDur = 60 / pattern.bpm / 4; // 16th-note step length

  if (bgmMode === "build") {
    const noteIdx = pattern.buildArp[stepIdx];
    if (noteIdx >= 0) {
      const freq = scale[noteIdx % scale.length] ?? 261.63;
      const isGlacier = bgmBiome === "glacier";
      scheduleTone(
        ctx,
        when,
        freq,
        stepDur * 2.2,
        isGlacier ? "sine" : "triangle",
        0.028,
        1500
      );
    }
    if (stepIdx % 8 === 0) {
      const rootIdx = stepIdx === 0 ? 0 : 2;
      const rootFreq = (scale[rootIdx] ?? 261.63) * 0.5;
      scheduleTone(ctx, when, rootFreq, stepDur * 7.2, "sine", 0.02, 720);
    }
    return;
  }

  // Play mode: energetic lead + punchy octave bass + crisp kick/hat pulse
  const leadIdx = pattern.playLead[stepIdx];
  if (leadIdx >= 0) {
    const freq = scale[leadIdx % scale.length] ?? 440;
    const wave: OscillatorType =
      bgmBiome === "magma" ? "square" : bgmBiome === "glacier" ? "sine" : "triangle";
    scheduleTone(ctx, when, freq, stepDur * 1.45, wave, 0.036, 3400);
  }

  const bassIdx = pattern.playBass[stepIdx];
  if (bassIdx >= 0) {
    const bassFreq = (scale[bassIdx % 5] ?? 220) * 0.5;
    scheduleTone(ctx, when, bassFreq, stepDur * 1.85, "triangle", 0.052, 920);
  }

  if (pattern.kickSteps.includes(stepIdx)) {
    scheduleTone(ctx, when, 138, 0.11, "sine", 0.055, 420, 44);
  }

  if (pattern.hatSteps.includes(stepIdx)) {
    scheduleHat(ctx, when, 0.024);
  }
}

function tickBgmScheduler(): void {
  if (!bgmActive || !hasWebAudio()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (audioMuted) return;

  const ctx = getOrCreateContext();
  if (!ctx || ctx.state !== "running") return;

  const pattern = BIOME_MUSIC[bgmBiome] ?? BIOME_MUSIC.citadel;
  const stepSec = 60 / pattern.bpm / 4;

  // Prevent catch-up bursts after tab pause or unmute
  if (bgmNextStepTime < ctx.currentTime - 0.1 || bgmNextStepTime === 0) {
    bgmNextStepTime = ctx.currentTime + 0.04;
  }

  while (bgmNextStepTime < ctx.currentTime + BGM_LOOKAHEAD_SEC) {
    scheduleBgmStep(ctx, bgmStep, bgmNextStepTime);
    bgmNextStepTime += stepSec;
    bgmStep = (bgmStep + 1) % 16;
  }
}

export function startBgm(biome: BiomeId, mode: BgmMode): void {
  bgmBiome = BIOME_MUSIC[biome] ? biome : "citadel";
  bgmMode = mode;
  bgmActive = true;
  if (!hasWebAudio()) return;

  const ctx = getOrCreateContext();
  if (ctx && bgmNextStepTime < ctx.currentTime) {
    bgmNextStepTime = ctx.currentTime + 0.05;
  }

  if (!bgmTimerId) {
    bgmTimerId = setInterval(tickBgmScheduler, BGM_INTERVAL_MS);
  }
  tickBgmScheduler();
}

export function setBgmMode(mode: BgmMode): void {
  bgmMode = mode;
}

export function setBgmBiome(biome: BiomeId): void {
  if (BIOME_MUSIC[biome]) {
    bgmBiome = biome;
  }
}

export function stopBgm(): void {
  bgmActive = false;
  if (bgmTimerId !== null) {
    clearInterval(bgmTimerId);
    bgmTimerId = null;
  }
  bgmNextStepTime = 0;
  bgmStep = 0;
}

