"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import PlayHud, {
  type PlayCampaignProps,
  type PlayTouchAction,
} from "@/components/PlayHud";
import {
  playModeSwitch,
  playSimEvent,
  setAudioMuted,
  setBgmBiome,
  startBgm,
  stopBgm,
  unlockAudio,
} from "@/engine/audio";
import { cloneLevelDoc, STARTER_WORLDS } from "@/engine/catalog";
import { decodeLevelFromHash, encodeLevelToHash } from "@/engine/codec";
import {
  createSimWorld,
  getPlayHudSnapshot,
  stepSim,
} from "@/engine/physics";
import { TileForgeEngine } from "@/engine/renderer/TileForgeEngine";
import {
  FIXED_DT,
  type LevelDocV1,
  type PlayHudSnapshot,
  type SimInput,
  type SimWorld,
  type TiltPreset,
} from "@/engine/types";

interface PlayerClientProps {
  embed?: boolean;
}

const TILT_ORDER: TiltPreset[] = ["diorama", "classic", "flat"];
const CAMPAIGN_STAGES = STARTER_WORLDS.map((w) => ({ id: w.id, name: w.name }));

function makeEmptyHud(level: LevelDocV1): PlayHudSnapshot {
  return {
    hp: level.player.maxHp,
    maxHp: level.player.maxHp,
    score: 0,
    gemsGot: 0,
    gemsTotal: 0,
    hostilesDefeated: 0,
    hostilesTotal: 0,
    elapsedSec: 0,
    dashReady: true,
    ended: false,
    won: false,
    usingTestPin: false,
  };
}

export default function PlayerClient({ embed = false }: PlayerClientProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const simRef = useRef<SimWorld | null>(null);
  const engineRef = useRef<TileForgeEngine | null>(null);
  const levelRef = useRef<LevelDocV1 | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const queuedRef = useRef({ jump: false, dash: false, shoot: false });
  const bgmStartedRef = useRef(false);

  const [level, setLevel] = useState<LevelDocV1 | null>(null);
  const [hud, setHud] = useState<PlayHudSnapshot | null>(null);
  const [muted, setMuted] = useState(false);
  const [tiltPreset, setTiltPreset] = useState<TiltPreset>("diorama");
  const [remixHref, setRemixHref] = useState<string>("/");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Campaign mode state (active when loaded without #v1=... hash)
  const [isCampaign, setIsCampaign] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [clearedIndices, setClearedIndices] = useState<number[]>([]);
  const [campaignScore, setCampaignScore] = useState(0);

  const ensureBgm = useCallback((biome: LevelDocV1["biome"]) => {
    unlockAudio();
    if (!bgmStartedRef.current) {
      bgmStartedRef.current = true;
      startBgm(biome, "play");
    } else {
      setBgmBiome(biome);
    }
  }, []);

  // Resolve initial level from URL hash (#v1=...) or campaign (?preset=... / default stage 0)
  useEffect(() => {
    const hash = window.location.hash || "";
    const params = new URLSearchParams(window.location.search);
    const presetParam = params.get("preset");

    let resolved: LevelDocV1 | null = null;
    if (hash.includes("v1=")) {
      resolved = decodeLevelFromHash(hash);
      if (!resolved) {
        setErrorMsg("This share link appears incomplete or damaged.");
        return;
      }
      setIsCampaign(false);
      setRemixHref(`/#${encodeLevelToHash(resolved)}`);
    } else {
      const idx = presetParam
        ? Math.max(
            0,
            STARTER_WORLDS.findIndex((w) => w.id === presetParam)
          )
        : 0;
      setIsCampaign(!embed);
      setStageIndex(idx);
      resolved = cloneLevelDoc(STARTER_WORLDS[idx].build());
      setRemixHref(`/#${encodeLevelToHash(resolved)}`);
    }

    document.title = `${resolved.title} — TileForge 2.5D`;
    levelRef.current = resolved;
    setLevel(resolved);
    setHud(makeEmptyHud(resolved));
  }, [embed]);

  const loadCampaignStage = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(STARTER_WORLDS.length - 1, idx));
      const next = cloneLevelDoc(STARTER_WORLDS[clamped].build());
      levelRef.current = next;
      setStageIndex(clamped);
      setLevel(next);
      setHud(makeEmptyHud(next));
      setRemixHref(`/#${encodeLevelToHash(next)}`);
      document.title = `${next.title} — TileForge 2.5D`;
      setBgmBiome(next.biome);
      heldKeysRef.current.clear();
      queuedRef.current = { jump: false, dash: false, shoot: false };
      if (bgmStartedRef.current) {
        playModeSwitch(true);
      }
    },
    []
  );

  const handleSelectStage = useCallback(
    (idx: number) => {
      if (idx === stageIndex) return;
      loadCampaignStage(idx);
    },
    [stageIndex, loadCampaignStage]
  );

  const handleNextStage = useCallback(() => {
    const scoreToAdd = simRef.current?.player.score ?? 0;
    setClearedIndices((prev) =>
      prev.includes(stageIndex) ? prev : [...prev, stageIndex]
    );
    setCampaignScore((prev) => prev + scoreToAdd);
    if (stageIndex < STARTER_WORLDS.length - 1) {
      loadCampaignStage(stageIndex + 1);
    }
  }, [stageIndex, loadCampaignStage]);

  const handleRestartCampaign = useCallback(() => {
    setClearedIndices([]);
    setCampaignScore(0);
    loadCampaignStage(0);
  }, [loadCampaignStage]);

  const restartRun = useCallback(() => {
    const lv = levelRef.current;
    const engine = engineRef.current;
    if (!lv || !engine) return;
    ensureBgm(lv.biome);
    const nextSim = createSimWorld(lv, null);
    simRef.current = nextSim;
    queuedRef.current = { jump: false, dash: false, shoot: false };
    engine.enterPlayMode(nextSim, lv);
    setHud(getPlayHudSnapshot(nextSim));
    playModeSwitch(true);
  }, [ensureBgm]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !level) return;

    let engine = engineRef.current;
    if (!engine) {
      try {
        engine = new TileForgeEngine(canvas);
        engineRef.current = engine;
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Unable to start player graphics."
        );
        return;
      }
    }

    engine.syncFullLevel(level);
    engine.setTiltPreset(tiltPreset);
    engine.setOverlayFlags({
      showGrid: false,
      showGhostTrail: false,
      showJumpRuler: false,
    });
    engine.resize();
    setBgmBiome(level.biome);

    const initialSim = createSimWorld(level, null);
    simRef.current = initialSim;
    engine.enterPlayMode(initialSim, level);
    setHud(getPlayHudSnapshot(initialSim));

    let rafId = 0;
    let lastTs = 0;
    let acc = 0;
    let hudAccum = 0;
    let lastHudKey = "";
    let hidden = false;

    const onPointerDown = () => {
      ensureBgm(level.biome);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      ensureBgm(level.biome);
      if (
        e.code === "Space" ||
        e.code === "ArrowUp" ||
        e.code === "ArrowDown" ||
        e.code === "ArrowLeft" ||
        e.code === "ArrowRight"
      ) {
        e.preventDefault();
      }
      if (e.code === "KeyM" && !e.repeat) {
        setMuted((m) => {
          setAudioMuted(!m);
          return !m;
        });
        return;
      }
      if (e.code === "KeyQ" && !e.repeat) {
        setTiltPreset((prev) => {
          const next =
            TILT_ORDER[(TILT_ORDER.indexOf(prev) + 1) % TILT_ORDER.length];
          engine?.setTiltPreset(next);
          return next;
        });
        return;
      }
      if (e.code === "KeyR" && !e.repeat) {
        restartRun();
        return;
      }

      heldKeysRef.current.add(e.code);
      if (
        !e.repeat &&
        (e.code === "Space" || e.code === "KeyW" || e.code === "ArrowUp")
      ) {
        queuedRef.current.jump = true;
      }
      if (
        !e.repeat &&
        (e.code === "ShiftLeft" ||
          e.code === "ShiftRight" ||
          e.code === "KeyK")
      ) {
        queuedRef.current.dash = true;
      }
      if (!e.repeat && (e.code === "KeyF" || e.code === "KeyJ")) {
        queuedRef.current.shoot = true;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      heldKeysRef.current.delete(e.code);
    };
    const onBlur = () => heldKeysRef.current.clear();
    const onResize = () => engine?.resize();
    const onVisibility = () => {
      hidden = document.hidden;
      if (!hidden) lastTs = 0;
    };

    canvas.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);

    const frame = (ts: number) => {
      rafId = window.requestAnimationFrame(frame);
      if (hidden || !engine) return;
      if (!lastTs) lastTs = ts;
      const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
      lastTs = ts;

      const sim = simRef.current;
      if (!sim) return;
      acc += dt;
      const events = [];

      while (acc >= FIXED_DT) {
        const keys = heldKeysRef.current;
        const input: SimInput = {
          left: keys.has("KeyA") || keys.has("ArrowLeft"),
          right: keys.has("KeyD") || keys.has("ArrowRight"),
          up: keys.has("KeyW") || keys.has("ArrowUp"),
          down: keys.has("KeyS") || keys.has("ArrowDown"),
          jumpHeld:
            keys.has("Space") || keys.has("KeyW") || keys.has("ArrowUp"),
          jumpPressed: queuedRef.current.jump,
          dashPressed: queuedRef.current.dash,
          shootPressed: queuedRef.current.shoot,
        };
        queuedRef.current.jump = false;
        queuedRef.current.dash = false;
        queuedRef.current.shoot = false;

        const out = stepSim(sim, input, FIXED_DT);
        for (let i = 0; i < out.length; i++) {
          events.push(out[i]);
          playSimEvent(out[i]);
        }
        acc -= FIXED_DT;
      }

      engine.renderSimFrame(
        sim,
        Math.max(0, Math.min(1, acc / FIXED_DT)),
        events,
        dt
      );

      hudAccum += dt;
      const snap = getPlayHudSnapshot(sim);
      const key = `${snap.hp}|${snap.score}|${snap.gemsGot}|${snap.hostilesDefeated}|${snap.dashReady}|${snap.ended}|${snap.won}|${snap.keys ?? 0}|${snap.hasDoubleJump ? 1 : 0}|${snap.hasShield ? 1 : 0}|${snap.boss ? `${snap.boss.hp}:${snap.boss.enraged ? 1 : 0}` : "none"}`;
      if (key !== lastHudKey || hudAccum >= 0.1) {
        lastHudKey = key;
        hudAccum = 0;
        setHud(snap);
      }
    };

    rafId = window.requestAnimationFrame(frame);

    return () => {
      window.cancelAnimationFrame(rafId);
      canvas.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // Intentionally exclude tiltPreset so cycling tilt updates the live engine without restarting the stage
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, restartRun, ensureBgm]);

  // Dispose WebGL renderer and stop BGM only when leaving PlayerClient
  useEffect(() => {
    return () => {
      stopBgm();
      engineRef.current?.dispose();
      engineRef.current = null;
      simRef.current = null;
    };
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((m) => {
      setAudioMuted(!m);
      return !m;
    });
  }, []);

  const handleCycleTilt = useCallback(() => {
    setTiltPreset((prev) => {
      const next =
        TILT_ORDER[(TILT_ORDER.indexOf(prev) + 1) % TILT_ORDER.length];
      engineRef.current?.setTiltPreset(next);
      return next;
    });
  }, []);

  const handleTouchInput = useCallback(
    (action: PlayTouchAction, pressed: boolean) => {
      if (levelRef.current) {
        ensureBgm(levelRef.current.biome);
      }
      const keys = heldKeysRef.current;
      if (action === "left") {
        if (pressed) keys.add("ArrowLeft");
        else keys.delete("ArrowLeft");
      } else if (action === "right") {
        if (pressed) keys.add("ArrowRight");
        else keys.delete("ArrowRight");
      } else if (action === "jump") {
        if (pressed) {
          keys.add("Space");
          queuedRef.current.jump = true;
        } else {
          keys.delete("Space");
        }
      } else if (action === "dash" && pressed) {
        queuedRef.current.dash = true;
      } else if (action === "shoot" && pressed) {
        queuedRef.current.shoot = true;
      }
    },
    [ensureBgm]
  );

  const campaignProps = useMemo<PlayCampaignProps | undefined>(() => {
    if (!isCampaign || embed) return undefined;
    return {
      stageIndex,
      totalStages: STARTER_WORLDS.length,
      stageTitle: STARTER_WORLDS[stageIndex]?.name ?? "Stage",
      clearedIndices,
      totalScore: campaignScore,
      stages: CAMPAIGN_STAGES,
      onSelectStage: handleSelectStage,
      onNextStage: handleNextStage,
      onRestartCampaign: handleRestartCampaign,
    };
  }, [
    isCampaign,
    embed,
    stageIndex,
    clearedIndices,
    campaignScore,
    handleSelectStage,
    handleNextStage,
    handleRestartCampaign,
  ]);

  if (errorMsg) {
    return (
      <main className="player-center-card" role="alert">
        <div className="modal-card compact">
          <h1 className="modal-title">Unable to Load Stage</h1>
          <p className="modal-desc">{errorMsg}</p>
          <a
            href="/"
            className="hud-btn primary"
            style={{ textDecoration: "none" }}
          >
            Open Builder
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="studio-root">
      <h1 className="sr-only">{level ? level.title : "TileForge Player"}</h1>
      <canvas
        id="player-canvas"
        ref={canvasRef}
        className="viewport-canvas is-playing"
        aria-label={level ? `${level.title} playable stage` : "Playable stage"}
      />
      {hud && level ? (
        <PlayHud
          embed={embed}
          hudOverride={hud}
          winCondition={level.winCondition}
          muted={muted}
          onToggleMute={handleToggleMute}
          tiltPreset={tiltPreset}
          onCycleTilt={handleCycleTilt}
          onRestart={restartRun}
          onTouchInput={handleTouchInput}
          remixHref={embed ? undefined : remixHref}
          campaign={campaignProps}
        />
      ) : null}
    </main>
  );
}
