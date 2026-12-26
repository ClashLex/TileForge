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
import { readStageFile } from "@/engine/cartridge";
import { cloneLevelDoc, STARTER_WORLDS } from "@/engine/catalog";
import {
  computeLevelFingerprint,
  computeMedalTier,
  decodeLevelFromHash,
  decodePlaylistFromHash,
  encodeLevelToHash,
  getStageParTime,
  isClearCheckValid,
  packGhostFrames,
} from "@/engine/codec";
import { GamepadPoller } from "@/engine/gamepad";
import {
  createSimWorld,
  getPlayHudSnapshot,
  stepSim,
} from "@/engine/physics";
import { TileForgeEngine } from "@/engine/renderer/TileForgeEngine";
import {
  FIXED_DT,
  type LevelDocV1,
  type MedalTier,
  type PlayHudSnapshot,
  type SimInput,
  type SimWorld,
  type StageRecord,
  type TiltPreset,
} from "@/engine/types";
import {
  getStageRecord,
  listStageRecords,
  saveStageRecordIfBetter,
} from "@/store/storage";

interface PlayerClientProps {
  embed?: boolean;
}

const TILT_ORDER: TiltPreset[] = ["diorama", "classic", "flat"];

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
  const ghostVisibleRef = useRef(true);
  const victoryRecordedRef = useRef(false);
  const dragDepthRef = useRef(0);
  const dropErrorTimerRef = useRef<number | null>(null);

  const [level, setLevel] = useState<LevelDocV1 | null>(null);
  const [hud, setHud] = useState<PlayHudSnapshot | null>(null);
  const [muted, setMuted] = useState(false);
  const [tiltPreset, setTiltPreset] = useState<TiltPreset>("diorama");
  const [remixHref, setRemixHref] = useState<string>("/");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);

  // Campaign / custom playlist mode state
  const [customStages, setCustomStages] = useState<LevelDocV1[] | null>(null);
  const [playlistTitle, setPlaylistTitle] = useState<string | undefined>(
    undefined
  );
  const [isCampaign, setIsCampaign] = useState(false);
  const [stageIndex, setStageIndex] = useState(0);
  const [clearedIndices, setClearedIndices] = useState<number[]>([]);
  const [campaignScore, setCampaignScore] = useState(0);

  // Phase 3 records, medals, ghost runner, and drag-and-drop state
  const [stageRecords, setStageRecords] = useState<Record<string, StageRecord>>(
    {}
  );
  const [bestRecord, setBestRecord] = useState<StageRecord | null>(null);
  const [runMedal, setRunMedal] = useState<MedalTier>("none");
  const [isNewBest, setIsNewBest] = useState(false);
  const [hasGhost, setHasGhost] = useState(false);
  const [ghostVisible, setGhostVisible] = useState(true);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const ensureBgm = useCallback((biome: LevelDocV1["biome"]) => {
    unlockAudio();
    if (!bgmStartedRef.current) {
      bgmStartedRef.current = true;
      startBgm(biome, "play");
    } else {
      setBgmBiome(biome);
    }
  }, []);

  // Resolve initial level from URL hash (#p1=..., #v1=...) or campaign (?preset=... / default stage 0)
  useEffect(() => {
    const hash = window.location.hash || "";
    const params = new URLSearchParams(window.location.search);
    const presetParam = params.get("preset");

    let resolved: LevelDocV1 | null = null;
    if (hash.includes("p1=")) {
      const pl = decodePlaylistFromHash(hash);
      if (!pl || pl.levels.length === 0) {
        setErrorMsg("This playlist link appears incomplete or damaged.");
        return;
      }
      setCustomStages(pl.levels);
      setPlaylistTitle(pl.title);
      setIsCampaign(!embed);
      setStageIndex(0);
      setClearedIndices([]);
      setCampaignScore(0);
      resolved = cloneLevelDoc(pl.levels[0]);
      setRemixHref(`/#${encodeLevelToHash(resolved)}`);
    } else if (hash.includes("v1=")) {
      resolved = decodeLevelFromHash(hash);
      if (!resolved) {
        setErrorMsg("This share link appears incomplete or damaged.");
        return;
      }
      setCustomStages(null);
      setPlaylistTitle(undefined);
      setIsCampaign(false);
      setRemixHref(`/#${encodeLevelToHash(resolved)}`);
    } else {
      const idx = presetParam
        ? Math.max(
            0,
            STARTER_WORLDS.findIndex((w) => w.id === presetParam)
          )
        : 0;
      setCustomStages(null);
      setPlaylistTitle(undefined);
      setIsCampaign(!embed);
      setStageIndex(idx);
      resolved = cloneLevelDoc(STARTER_WORLDS[idx].build());
      setRemixHref(`/#${encodeLevelToHash(resolved)}`);
    }

    document.title = `${resolved.title} — TileForge 2.5D`;
    levelRef.current = resolved;
    setLevel(resolved);
    setHud(makeEmptyHud(resolved));

    let cancelled = false;
    void listStageRecords().then((recs) => {
      if (!cancelled) setStageRecords(recs);
    });
    return () => {
      cancelled = true;
    };
  }, [embed]);

  // Full-window drag-and-drop import for PNG cartridges and JSON stage files
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files"));

    const showDropError = (msg: string) => {
      setDropError(msg);
      if (dropErrorTimerRef.current !== null) {
        window.clearTimeout(dropErrorTimerRef.current);
      }
      dropErrorTimerRef.current = window.setTimeout(() => {
        setDropError(null);
        dropErrorTimerRef.current = null;
      }, 4200);
    };

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsDraggingFile(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setIsDraggingFile(false);
      }
    };

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;

      void readStageFile(file).then((result) => {
        if (!result.ok) {
          showDropError(result.error);
          return;
        }
        const loaded = result.level;
        setErrorMsg(null);
        setDropError(null);
        setCustomStages(null);
        setPlaylistTitle(undefined);
        setIsCampaign(false);
        setStageIndex(0);
        setClearedIndices([]);
        setCampaignScore(0);
        setRemixHref(`/#${encodeLevelToHash(loaded)}`);
        document.title = `${loaded.title} — TileForge 2.5D`;
        levelRef.current = loaded;
        setLevel(loaded);
        setHud(makeEmptyHud(loaded));
        heldKeysRef.current.clear();
        queuedRef.current = { jump: false, dash: false, shoot: false };
        if (bgmStartedRef.current) {
          setBgmBiome(loaded.biome);
          playModeSwitch(true);
        }
      });
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onDrop);
      if (dropErrorTimerRef.current !== null) {
        window.clearTimeout(dropErrorTimerRef.current);
        dropErrorTimerRef.current = null;
      }
    };
  }, []);

  const loadCampaignStage = useCallback(
    (idx: number) => {
      const total = customStages ? customStages.length : STARTER_WORLDS.length;
      const clamped = Math.max(0, Math.min(total - 1, idx));
      const next = customStages
        ? cloneLevelDoc(customStages[clamped])
        : cloneLevelDoc(STARTER_WORLDS[clamped].build());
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
    [customStages]
  );

  const handleSelectStage = useCallback(
    (idx: number) => {
      if (idx === stageIndex) return;
      loadCampaignStage(idx);
    },
    [stageIndex, loadCampaignStage]
  );

  const handleNextStage = useCallback(() => {
    const total = customStages ? customStages.length : STARTER_WORLDS.length;
    const scoreToAdd = simRef.current?.player.score ?? 0;
    setClearedIndices((prev) =>
      prev.includes(stageIndex) ? prev : [...prev, stageIndex]
    );
    setCampaignScore((prev) => prev + scoreToAdd);
    if (stageIndex < total - 1) {
      loadCampaignStage(stageIndex + 1);
    }
  }, [stageIndex, customStages, loadCampaignStage]);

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
    victoryRecordedRef.current = false;
    setRunMedal("none");
    setIsNewBest(false);
    const nextSim = createSimWorld(lv, null);
    simRef.current = nextSim;
    queuedRef.current = { jump: false, dash: false, shoot: false };
    engine.setPlayGhostVisible(ghostVisibleRef.current);
    engine.enterPlayMode(nextSim, lv);
    setHud(getPlayHudSnapshot(nextSim));
    playModeSwitch(true);
  }, [ensureBgm]);

  // Keep ghost visibility synchronized without restarting the active run
  useEffect(() => {
    ghostVisibleRef.current = ghostVisible;
    engineRef.current?.setPlayGhostVisible(ghostVisible);
  }, [ghostVisible]);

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

    const stageKey = computeLevelFingerprint(level);
    let cancelled = false;
    victoryRecordedRef.current = false;
    setRunMedal("none");
    setIsNewBest(false);
    setBestRecord(null);

    engine.syncFullLevel(level);
    engine.setTiltPreset(tiltPreset);
    engine.setOverlayFlags({
      showGrid: false,
      showGhostTrail: false,
      showJumpRuler: false,
    });
    const creatorGhost = isClearCheckValid(level)
      ? level.creatorGhost ?? null
      : null;
    engine.setPlayGhost(creatorGhost);
    engine.setPlayGhostVisible(ghostVisibleRef.current);
    setHasGhost(Boolean(creatorGhost && creatorGhost.length >= 2));
    engine.resize();
    setBgmBiome(level.biome);

    void getStageRecord(stageKey).then((rec) => {
      if (cancelled) return;
      if (rec) {
        setBestRecord(rec);
        setStageRecords((prev) => ({ ...prev, [stageKey]: rec }));
        if (rec.ghost && rec.ghost.length >= 2) {
          engine?.setPlayGhost(rec.ghost);
          setHasGhost(true);
        }
      }
    });

    const initialSim = createSimWorld(level, null);
    simRef.current = initialSim;
    engine.enterPlayMode(initialSim, level);
    setHud(getPlayHudSnapshot(initialSim));

    const gamepad = new GamepadPoller();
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
    const onBlur = () => {
      heldKeysRef.current.clear();
      gamepad.reset();
    };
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

      const gp = gamepad.poll();
      if (gp.restartPressed) {
        restartRun();
        return;
      }
      if (gp.jumpPressed || gp.dashPressed || gp.shootPressed) {
        ensureBgm(level.biome);
      }
      if (gp.jumpPressed) queuedRef.current.jump = true;
      if (gp.dashPressed) queuedRef.current.dash = true;
      if (gp.shootPressed) queuedRef.current.shoot = true;

      acc += dt;
      const events = [];

      while (acc >= FIXED_DT) {
        const keys = heldKeysRef.current;
        const input: SimInput = {
          left: keys.has("KeyA") || keys.has("ArrowLeft") || gp.left,
          right: keys.has("KeyD") || keys.has("ArrowRight") || gp.right,
          up: keys.has("KeyW") || keys.has("ArrowUp") || gp.up,
          down: keys.has("KeyS") || keys.has("ArrowDown") || gp.down,
          jumpHeld:
            keys.has("Space") ||
            keys.has("KeyW") ||
            keys.has("ArrowUp") ||
            gp.jumpHeld,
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

      if (sim.ended && sim.won && !victoryRecordedRef.current) {
        victoryRecordedRef.current = true;
        const par = getStageParTime(level);
        const medal = computeMedalTier(sim.elapsedSec, par);
        const ghost = packGhostFrames(sim.ghostTrail, 360);
        setRunMedal(medal);
        void saveStageRecordIfBetter(
          stageKey,
          sim.elapsedSec,
          sim.player.score,
          medal,
          ghost
        ).then(({ record, isNewBest: newBest }) => {
          if (cancelled) return;
          setBestRecord(record);
          setIsNewBest(newBest);
          setStageRecords((prev) => ({ ...prev, [stageKey]: record }));
          if (record.ghost && record.ghost.length >= 2) {
            engine?.setPlayGhost(record.ghost);
            setHasGhost(true);
          }
        });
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
      cancelled = true;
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

  const handleToggleGhost = useCallback(() => {
    setGhostVisible((prev) => !prev);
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

  const starterStagesMeta = useMemo(
    () =>
      STARTER_WORLDS.map((w) => {
        const doc = w.build();
        return {
          id: w.id,
          name: w.name,
          recordKey: computeLevelFingerprint(doc),
        };
      }),
    []
  );

  const activeStagesMeta = useMemo(() => {
    if (customStages) {
      return customStages.map((doc, idx) => ({
        id: doc.id || `stage_${idx + 1}`,
        name: doc.title || `Stage ${idx + 1}`,
        recordKey: computeLevelFingerprint(doc),
      }));
    }
    return starterStagesMeta;
  }, [customStages, starterStagesMeta]);

  const parTimeSec = useMemo(
    () => (level ? getStageParTime(level) : undefined),
    [level]
  );

  const clearChecked = useMemo(
    () => (level ? isClearCheckValid(level) : false),
    [level]
  );

  const campaignProps = useMemo<PlayCampaignProps | undefined>(() => {
    if (!isCampaign || embed) return undefined;
    return {
      stageIndex,
      totalStages: activeStagesMeta.length,
      stageTitle: activeStagesMeta[stageIndex]?.name ?? "Stage",
      clearedIndices,
      totalScore: campaignScore,
      stages: activeStagesMeta,
      onSelectStage: handleSelectStage,
      onNextStage: handleNextStage,
      onRestartCampaign: handleRestartCampaign,
    };
  }, [
    isCampaign,
    embed,
    stageIndex,
    activeStagesMeta,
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
          parTimeSec={parTimeSec}
          bestTimeSec={bestRecord?.bestTimeSec ?? null}
          bestMedal={bestRecord?.medal}
          runMedal={runMedal}
          isNewBest={isNewBest}
          clearChecked={clearChecked}
          hasGhost={hasGhost}
          ghostVisible={ghostVisible}
          onToggleGhost={handleToggleGhost}
          stageRecords={stageRecords}
          playlistTitle={playlistTitle}
        />
      ) : null}
      {isDraggingFile ? (
        <div id="player-drop-overlay" className="drop-overlay" role="status">
          <div className="drop-overlay-card">
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 6 }}>
              Drop PNG Cartridge or JSON Stage
            </div>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
              Release to load and play immediately
            </div>
          </div>
        </div>
      ) : null}
      {dropError ? (
        <div className="error-banner" role="alert">
          {dropError}
        </div>
      ) : null}
    </main>
  );
}
