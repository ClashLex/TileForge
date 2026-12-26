"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Crosshair,
  FolderOpen,
  Footprints,
  Grid3x3,
  Palette,
  Pencil,
  Play,
  Redo2,
  RefreshCw,
  RotateCcw,
  Ruler,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Shuffle,
  SlidersHorizontal,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  BIOME_LIST,
  BIOMES,
  STAGE_SIZE_PRESETS,
  STARTER_WORLDS,
} from "@/engine/catalog";
import { isClearCheckValid } from "@/engine/codec";
import type { LayerId, TiltPreset, WinCondition } from "@/engine/types";
import { formatClearTime, useEditorStore } from "@/store/editorStore";

const WIN_GOALS: { id: WinCondition; label: string; sub: string }[] = [
  { id: "portal", label: "Reach Portal", sub: "Finish gate" },
  { id: "collect_all", label: "Collect Every Gem", sub: "All gems" },
  { id: "defeat_all", label: "Defeat Every Hostile", sub: "Clear foes" },
];

const LAYERS: { id: LayerId; label: string; domId: string }[] = [
  { id: "bg", label: "BG", domId: "layer-bg-btn" },
  { id: "play", label: "PLAY", domId: "layer-play-btn" },
  { id: "fg", label: "FG", domId: "layer-fg-btn" },
];

const TILT_OPTIONS: { id: TiltPreset; label: string }[] = [
  { id: "flat", label: "FLAT" },
  { id: "classic", label: "CLASSIC" },
  { id: "diorama", label: "DIORAMA" },
];

export default function TopHud() {
  const mode = useEditorStore((s) => s.mode);
  const title = useEditorStore((s) => s.level.title);
  const biome = useEditorStore((s) => s.level.biome);
  const winCondition = useEditorStore((s) => s.level.winCondition);
  const cols = useEditorStore((s) => s.level.cols);
  const rows = useEditorStore((s) => s.level.rows);
  const popoverLevel = useEditorStore((s) => (s.worldPopoverOpen ? s.level : null));
  const activeLayer = useEditorStore((s) => s.activeLayer);
  const tiltPreset = useEditorStore((s) => s.tiltPreset);
  const showGrid = useEditorStore((s) => s.showGrid);
  const showGhostTrail = useEditorStore((s) => s.showGhostTrail);
  const showJumpRuler = useEditorStore((s) => s.showJumpRuler);
  const muted = useEditorStore((s) => s.muted);
  const hoverCell = useEditorStore((s) => s.hoverCell);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const undoLabel = useEditorStore((s) => s.undoLabel);
  const redoLabel = useEditorStore((s) => s.redoLabel);
  const worldPopoverOpen = useEditorStore((s) => s.worldPopoverOpen);
  const voxelPainterOpen = useEditorStore((s) => s.voxelPainterOpen);

  const setMode = useEditorStore((s) => s.setMode);
  const startPlay = useEditorStore((s) => s.startPlay);
  const setActiveLayer = useEditorStore((s) => s.setActiveLayer);
  const cycleActiveLayer = useEditorStore((s) => s.cycleActiveLayer);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setTiltPreset = useEditorStore((s) => s.setTiltPreset);
  const cycleTiltPreset = useEditorStore((s) => s.cycleTiltPreset);
  const toggleGhostTrail = useEditorStore((s) => s.toggleGhostTrail);
  const toggleJumpRuler = useEditorStore((s) => s.toggleJumpRuler);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const toggleMute = useEditorStore((s) => s.toggleMute);
  const openVoxelPainter = useEditorStore((s) => s.openVoxelPainter);
  const openCommandPalette = useEditorStore((s) => s.openCommandPalette);
  const openShareModal = useEditorStore((s) => s.openShareModal);
  const openProjectsDrawer = useEditorStore((s) => s.openProjectsDrawer);
  const setWorldPopoverOpen = useEditorStore((s) => s.setWorldPopoverOpen);
  const setTitle = useEditorStore((s) => s.setTitle);
  const setBiome = useEditorStore((s) => s.setBiome);
  const setWinCondition = useEditorStore((s) => s.setWinCondition);
  const loadStarter = useEditorStore((s) => s.loadStarter);
  const shuffleStage = useEditorStore((s) => s.shuffleStage);
  const resetFlatFloor = useEditorStore((s) => s.resetFlatFloor);
  const resizeStage = useEditorStore((s) => s.resizeStage);

  const [studioPopoverOpen, setStudioPopoverOpen] = useState(false);

  const worldPopoverRef = useRef<HTMLDivElement | null>(null);
  const worldTriggerRef = useRef<HTMLButtonElement | null>(null);
  const studioPopoverRef = useRef<HTMLDivElement | null>(null);
  const studioTriggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!worldPopoverOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        worldPopoverRef.current?.contains(target) ||
        worldTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setWorldPopoverOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setWorldPopoverOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [worldPopoverOpen, setWorldPopoverOpen]);

  useEffect(() => {
    if (!studioPopoverOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        studioPopoverRef.current?.contains(target) ||
        studioTriggerRef.current?.contains(target)
      ) {
        return;
      }
      setStudioPopoverOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setStudioPopoverOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [studioPopoverOpen]);

  const clearValid = useMemo(
    () => (popoverLevel ? isClearCheckValid(popoverLevel) : false),
    [popoverLevel]
  );

  if (mode === "play") return null;

  const activeBiome = BIOMES[biome] ?? BIOMES.citadel;
  const activeLayerMeta = LAYERS.find((l) => l.id === activeLayer) ?? LAYERS[1];
  const hasActiveOverlays =
    !showGrid || showGhostTrail || showJumpRuler || tiltPreset !== "classic";

  return (
    <>
      <header className="top-hud">
        {/* Left pill: Merged Brand + World Menu trigger */}
        <div className="top-group float-bar">
          <button
            ref={worldTriggerRef}
            id="world-menu-btn"
            type="button"
            className={`hud-btn world-menu-btn${worldPopoverOpen ? " active" : ""}`}
            aria-expanded={worldPopoverOpen}
            aria-controls="world-popover-panel"
            title="Stage settings, biomes, starter worlds, shuffle & library"
            onClick={() => {
              const next = !worldPopoverOpen;
              setWorldPopoverOpen(next);
              if (next) setStudioPopoverOpen(false);
            }}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              aria-hidden="true"
              className="brand-cube-svg"
            >
              <polygon points="12,2 21,7 12,12 3,7" fill="#38bdf8" />
              <polygon points="3,7 12,12 12,22 3,17" fill="#0e7490" />
              <polygon points="21,7 12,12 12,22 21,17" fill="#f59e0b" />
              <polygon
                points="12,5 16.5,7.5 12,10 7.5,7.5"
                fill="#e0f2fe"
                opacity="0.65"
              />
            </svg>
            <span
              className="swatch"
              style={{ background: activeBiome.accentHex }}
              aria-hidden="true"
            />
            <h1 className="brand-title-inline">{title || "Untitled Stage"}</h1>
            <ChevronDown size={13} className="world-chevron" />
          </button>
        </div>

        {/* Center pill: Mode switch + Play from cursor + Compact Layer switcher */}
        <div className="top-group float-bar">
          <div className="seg-group" role="group" aria-label="Studio mode">
            <button
              id="mode-edit-btn"
              type="button"
              className="seg-btn active"
              aria-pressed="true"
              onClick={() => setMode("build")}
            >
              <Pencil size={12} />
              <span>Edit</span>
            </button>
            <button
              id="mode-play-btn"
              type="button"
              className="seg-btn"
              aria-pressed="false"
              title="Playtest stage (Tab)"
              onClick={() => startPlay(null)}
            >
              <Play size={12} />
              <span>Play</span>
            </button>
          </div>

          <button
            id="play-cursor-btn"
            type="button"
            className="hud-btn icon-only hide-sm"
            title={
              hoverCell
                ? `Play from cell ${hoverCell.x}, ${hoverCell.y}`
                : "Play from cursor (hover a tile or press to start at spawn)"
            }
            aria-label="Play from cursor"
            onClick={() => startPlay(hoverCell)}
          >
            <Crosshair size={14} />
          </button>

          <div className="divider-v" />

          <div
            className="seg-group layer-seg-desktop"
            role="group"
            aria-label="Active layer"
          >
            {LAYERS.map((layer) => (
              <button
                key={layer.id}
                id={layer.domId}
                type="button"
                className={`seg-btn${activeLayer === layer.id ? " active" : ""}`}
                aria-pressed={activeLayer === layer.id}
                title={`Edit ${layer.label} layer ([ / ])`}
                onClick={() => setActiveLayer(layer.id)}
              >
                <span className="layer-dot" aria-hidden="true" />
                {layer.label}
              </button>
            ))}
          </div>

          <button
            id="layer-cycle-btn"
            type="button"
            className="hud-btn subtle-filled layer-cycle-mobile"
            title={`Active layer: ${activeLayerMeta.label}. Tap to cycle BG / PLAY / FG`}
            aria-label={`Active layer ${activeLayerMeta.label}, tap to cycle`}
            onClick={() => cycleActiveLayer(1)}
          >
            <span className="layer-dot active-dot" aria-hidden="true" />
            <span>{activeLayerMeta.label}</span>
          </button>
        </div>

        {/* Right pill: Undo/Redo + Unified View & Studio popover + Share CTA */}
        <div className="top-group float-bar">
          <button
            id="undo-btn"
            type="button"
            className="hud-btn icon-only"
            disabled={!canUndo}
            title={canUndo ? `Undo ${undoLabel ?? ""}` : "Undo"}
            aria-label="Undo"
            onClick={() => undo()}
          >
            <Undo2 size={15} />
          </button>

          <button
            id="redo-btn"
            type="button"
            className="hud-btn icon-only"
            disabled={!canRedo}
            title={canRedo ? `Redo ${redoLabel ?? ""}` : "Redo"}
            aria-label="Redo"
            onClick={() => redo()}
          >
            <Redo2 size={15} />
          </button>

          <button
            ref={studioTriggerRef}
            id="studio-menu-btn"
            type="button"
            className={`hud-btn icon-only studio-menu-btn${
              studioPopoverOpen ? " active" : ""
            }`}
            aria-expanded={studioPopoverOpen}
            aria-controls="studio-popover-panel"
            aria-label="View and Studio settings"
            title="View, camera tilt, overlays & studio tools"
            onClick={() => {
              const next = !studioPopoverOpen;
              setStudioPopoverOpen(next);
              if (next) setWorldPopoverOpen(false);
            }}
          >
            <SlidersHorizontal size={15} />
            {hasActiveOverlays ? (
              <span className="studio-active-dot" aria-hidden="true" />
            ) : null}
          </button>

          <button
            id="share-btn"
            type="button"
            className="hud-btn amber share-cta-btn"
            title="Share or export stage"
            aria-label="Share stage"
            onClick={() => openShareModal(true)}
          >
            <Share2 size={14} />
            <span className="share-label">Share</span>
          </button>
        </div>
      </header>

      {/* World & Stage Popover */}
      {worldPopoverOpen ? (
        <div
          ref={worldPopoverRef}
          id="world-popover-panel"
          className="popover-panel float-bar"
          role="dialog"
          aria-label="World settings"
        >
          <div>
            <label
              htmlFor="stage-title-input"
              className="section-label"
              style={{ display: "block" }}
            >
              Stage Title
            </label>
            <input
              id="stage-title-input"
              type="text"
              className="stage-title-input"
              value={title}
              maxLength={48}
              placeholder="Untitled Stage"
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="action-grid-2">
            <button
              id="shuffle-btn"
              type="button"
              className="hud-btn subtle-filled"
              title="Magic Shuffle (generate a fresh stage)"
              onClick={() => {
                shuffleStage();
                setWorldPopoverOpen(false);
              }}
            >
              <Shuffle size={14} />
              <span>Magic Shuffle</span>
            </button>
            <button
              id="library-btn"
              type="button"
              className="hud-btn subtle-filled"
              title="Open stage library"
              onClick={() => {
                openProjectsDrawer(true);
                setWorldPopoverOpen(false);
              }}
            >
              <FolderOpen size={14} />
              <span>Stage Library</span>
            </button>
          </div>

          <div>
            <div className="section-label">Starter Worlds</div>
            <div className="choice-stack">
              {STARTER_WORLDS.map((starter) => {
                const stBiome = BIOMES[starter.biome];
                return (
                  <button
                    key={starter.id}
                    id={`starter-${starter.id}`}
                    type="button"
                    className="choice-chip"
                    onClick={() => {
                      loadStarter(starter.id);
                      setWorldPopoverOpen(false);
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 8,
                        minWidth: 0,
                      }}
                    >
                      <span
                        className="swatch"
                        style={{ background: stBiome.accentHex }}
                        aria-hidden="true"
                      />
                      <span
                        style={{
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {starter.name}
                      </span>
                    </span>
                    <span className="choice-sub">{stBiome.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="section-label">Biome</div>
            <div className="choice-grid">
              {BIOME_LIST.map((b) => (
                <button
                  key={b.id}
                  id={`biome-${b.id}`}
                  type="button"
                  className={`choice-chip${biome === b.id ? " active" : ""}`}
                  aria-pressed={biome === b.id}
                  onClick={() => setBiome(b.id)}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                    <span
                      className="swatch"
                      style={{
                        background: `linear-gradient(135deg, ${b.skyBottom} 0%, ${b.accentHex} 100%)`,
                      }}
                      aria-hidden="true"
                    />
                    {b.shortLabel}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="section-label">Win Condition</div>
            <div className="choice-stack">
              {WIN_GOALS.map((goal) => (
                <button
                  key={goal.id}
                  id={`goal-${goal.id}-btn`}
                  type="button"
                  className={`choice-chip${winCondition === goal.id ? " active" : ""}`}
                  aria-pressed={winCondition === goal.id}
                  onClick={() => setWinCondition(goal.id)}
                >
                  <span>{goal.label}</span>
                  <span className="choice-sub">{goal.sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="section-label">Stage Size</div>
            <div
              className="seg-group studio-tilt-seg"
              role="group"
              aria-label="Stage size"
            >
              {STAGE_SIZE_PRESETS.map((preset) => {
                const isActive = cols === preset.cols && rows === preset.rows;
                return (
                  <button
                    key={preset.id}
                    id={`size-${preset.id}-btn`}
                    type="button"
                    className={`seg-btn${isActive ? " active" : ""}`}
                    aria-pressed={isActive}
                    title={preset.label}
                    onClick={() => {
                      resizeStage(preset.cols, preset.rows);
                      setWorldPopoverOpen(false);
                    }}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className={`clear-status-card ${clearValid ? "verified" : "unverified"}`}
            style={{ padding: "8px 10px", flexWrap: "wrap", gap: 8 }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                minWidth: 0,
                fontSize: 11,
                fontWeight: 600,
              }}
            >
              {clearValid && popoverLevel?.clearCheck ? (
                <>
                  <ShieldCheck size={14} style={{ flex: "none" }} />
                  <span>
                    Clear-Checked · {formatClearTime(popoverLevel.clearCheck.clearTimeSec)}
                  </span>
                </>
              ) : (
                <>
                  <ShieldAlert size={14} style={{ flex: "none" }} />
                  <span>Not clear-checked</span>
                </>
              )}
            </span>
            {!clearValid ? (
              <button
                id="world-verify-btn"
                type="button"
                className="hud-btn amber"
                style={{ height: 26, padding: "0 8px", fontSize: 11, flex: "none" }}
                onClick={() => {
                  setWorldPopoverOpen(false);
                  startPlay(null);
                }}
              >
                Play to Clear-Check
              </button>
            ) : null}
          </div>

          <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
            <button
              id="reset-floor-btn"
              type="button"
              className="hud-btn danger-text"
              style={{ width: "100%", border: "1px solid rgba(239,68,68,0.28)" }}
              onClick={() => {
                resetFlatFloor();
                setWorldPopoverOpen(false);
              }}
            >
              <RotateCcw size={14} />
              Reset Flat Floor
            </button>
          </div>
        </div>
      ) : null}

      {/* Unified View & Studio Popover */}
      {studioPopoverOpen ? (
        <div
          ref={studioPopoverRef}
          id="studio-popover-panel"
          className="popover-panel studio-popover float-bar"
          role="dialog"
          aria-label="View and Studio settings"
        >
          <div>
            <div className="studio-section-head">
              <span className="section-label" style={{ marginBottom: 0 }}>
                Camera Tilt
              </span>
              <button
                id="tilt-btn"
                type="button"
                className="studio-cycle-btn"
                title={`Cycle camera tilt (currently ${tiltPreset.toUpperCase()})`}
                aria-label="Cycle camera tilt preset"
                onClick={() => cycleTiltPreset()}
              >
                <RefreshCw size={11} />
                <span>{tiltPreset.toUpperCase()}</span>
              </button>
            </div>
            <div
              className="seg-group studio-tilt-seg"
              role="group"
              aria-label="Camera tilt preset"
            >
              {TILT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  id={`tilt-${opt.id}-btn`}
                  type="button"
                  className={`seg-btn${tiltPreset === opt.id ? " active" : ""}`}
                  aria-pressed={tiltPreset === opt.id}
                  onClick={() => setTiltPreset(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="section-label">Viewport Overlays</div>
            <div className="choice-stack">
              <button
                id="grid-toggle-btn"
                type="button"
                className={`studio-toggle-row${showGrid ? " active" : ""}`}
                aria-pressed={showGrid}
                onClick={() => toggleGrid()}
              >
                <span className="studio-row-left">
                  <Grid3x3 size={14} />
                  <span>Voxel Grid</span>
                </span>
                <span className="studio-row-right">
                  <span className={`studio-toggle-pill${showGrid ? " on" : ""}`} />
                </span>
              </button>

              <button
                id="ghost-toggle-btn"
                type="button"
                className={`studio-toggle-row${showGhostTrail ? " active" : ""}`}
                aria-pressed={showGhostTrail}
                onClick={() => toggleGhostTrail()}
              >
                <span className="studio-row-left">
                  <Footprints size={14} />
                  <span>Ghost Trail</span>
                </span>
                <span className="studio-row-right">
                  <span className="studio-key-hint">T</span>
                  <span className={`studio-toggle-pill${showGhostTrail ? " on" : ""}`} />
                </span>
              </button>

              <button
                id="ruler-toggle-btn"
                type="button"
                className={`studio-toggle-row${showJumpRuler ? " active" : ""}`}
                aria-pressed={showJumpRuler}
                onClick={() => toggleJumpRuler()}
              >
                <span className="studio-row-left">
                  <Ruler size={14} />
                  <span>Jump Ruler</span>
                </span>
                <span className="studio-row-right">
                  <span className="studio-key-hint">J</span>
                  <span className={`studio-toggle-pill${showJumpRuler ? " on" : ""}`} />
                </span>
              </button>
            </div>
          </div>

          <div>
            <div className="section-label">Studio &amp; Audio</div>
            <div className="choice-stack">
              <button
                id="voxel-painter-btn"
                type="button"
                className={`studio-toggle-row${voxelPainterOpen ? " active" : ""}`}
                aria-pressed={voxelPainterOpen}
                onClick={() => {
                  openVoxelPainter(true);
                  setStudioPopoverOpen(false);
                }}
              >
                <span className="studio-row-left">
                  <Palette size={14} />
                  <span>Voxel Painter 8×8</span>
                </span>
                <span className="studio-row-right">
                  <span className="choice-sub">Open</span>
                </span>
              </button>

              <button
                id="mute-btn"
                type="button"
                className={`studio-toggle-row${muted ? "" : " active"}`}
                aria-pressed={!muted}
                onClick={() => toggleMute()}
              >
                <span className="studio-row-left">
                  {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                  <span>Sound</span>
                </span>
                <span className="studio-row-right">
                  <span className="studio-key-hint">M</span>
                  <span className={`studio-toggle-pill${muted ? "" : " on"}`} />
                </span>
              </button>

              <button
                id="cmdk-btn"
                type="button"
                className="studio-toggle-row"
                onClick={() => {
                  openCommandPalette(true);
                  setStudioPopoverOpen(false);
                }}
              >
                <span className="studio-row-left">
                  <Search size={14} />
                  <span>Command Palette</span>
                </span>
                <span className="studio-row-right">
                  <span className="studio-key-hint">⌘K</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
