"use client";

import React, { useEffect, useRef } from "react";
import {
  Box,
  ChevronDown,
  Crosshair,
  FolderOpen,
  Footprints,
  Grid3x3,
  Palette,
  Pencil,
  Play,
  Redo2,
  RotateCcw,
  Ruler,
  Search,
  Share2,
  Shuffle,
  Undo2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { BIOME_LIST, BIOMES, STARTER_WORLDS } from "@/engine/catalog";
import type { LayerId, WinCondition } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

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

export default function TopHud() {
  const mode = useEditorStore((s) => s.mode);
  const title = useEditorStore((s) => s.level.title);
  const biome = useEditorStore((s) => s.level.biome);
  const winCondition = useEditorStore((s) => s.level.winCondition);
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
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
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

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!worldPopoverOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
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

  if (mode === "play") return null;

  const activeBiome = BIOMES[biome] ?? BIOMES.citadel;

  return (
    <>
      <header className="top-hud">
        {/* Left group: Brand + World settings + Shuffle + Library */}
        <div className="top-group float-bar">
          <div className="brand-mark">
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <polygon points="12,2 21,7 12,12 3,7" fill="#38bdf8" />
              <polygon points="3,7 12,12 12,22 3,17" fill="#0e7490" />
              <polygon points="21,7 12,12 12,22 21,17" fill="#f59e0b" />
              <polygon points="12,5 16.5,7.5 12,10 7.5,7.5" fill="#e0f2fe" opacity="0.65" />
            </svg>
            <div>
              <h1 className="brand-title">TILEFORGE</h1>
              <div className="brand-sub">2.5D Studio</div>
            </div>
          </div>

          <button
            ref={triggerRef}
            id="world-menu-btn"
            type="button"
            className={`hud-btn subtle-filled${worldPopoverOpen ? " active" : ""}`}
            aria-expanded={worldPopoverOpen}
            aria-controls="world-popover-panel"
            title="Stage settings, biomes, and starter worlds"
            onClick={() => setWorldPopoverOpen(!worldPopoverOpen)}
          >
            <span
              className="swatch"
              style={{ background: activeBiome.accentHex }}
              aria-hidden="true"
            />
            <span
              style={{
                maxWidth: 96,
                overflow: "hidden",
                textOverflow: "ellipsis",
                display: "inline-block",
              }}
            >
              {title || "Untitled Stage"}
            </span>
            <ChevronDown size={13} />
          </button>

          <button
            id="shuffle-btn"
            type="button"
            className="hud-btn icon-only"
            title="Magic Shuffle (generate a fresh stage)"
            aria-label="Magic Shuffle"
            onClick={() => shuffleStage()}
          >
            <Shuffle size={15} />
          </button>

          <button
            id="library-btn"
            type="button"
            className="hud-btn"
            title="Open stage library"
            aria-label="Open stage library"
            onClick={() => openProjectsDrawer(true)}
          >
            <FolderOpen size={15} />
            <span className="btn-label hide-lg">Library</span>
          </button>
        </div>

        {/* Center group: Mode switch + Play from cursor + Layer switch */}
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
              Edit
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
              Play
            </button>
          </div>

          <button
            id="play-cursor-btn"
            type="button"
            className="hud-btn icon-only"
            title={
              hoverCell
                ? `Play from cell ${hoverCell.x}, ${hoverCell.y}`
                : "Play from cursor (hover a tile or press to start at spawn)"
            }
            aria-label="Play from cursor"
            onClick={() => startPlay(hoverCell)}
          >
            <Crosshair size={15} />
          </button>

          <div className="divider-v" />

          <div className="seg-group" role="group" aria-label="Active layer">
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
        </div>

        {/* Right group: History + Camera/Overlays + Mute + Command Palette + Share */}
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

          <div className="divider-v hide-sm" />

          <button
            id="tilt-btn"
            type="button"
            className="hud-btn hide-sm"
            title="Cycle camera tilt preset"
            onClick={() => cycleTiltPreset()}
          >
            <Box size={14} />
            <span className="btn-label hide-lg">{tiltPreset.toUpperCase()}</span>
          </button>

          <button
            id="ghost-toggle-btn"
            type="button"
            className={`hud-btn icon-only hide-sm${showGhostTrail ? " active" : ""}`}
            aria-pressed={showGhostTrail}
            aria-label="Toggle ghost trail"
            title="Toggle ghost trail (T)"
            onClick={() => toggleGhostTrail()}
          >
            <Footprints size={14} />
          </button>

          <button
            id="ruler-toggle-btn"
            type="button"
            className={`hud-btn icon-only hide-sm${showJumpRuler ? " active" : ""}`}
            aria-pressed={showJumpRuler}
            aria-label="Toggle jump ruler"
            title="Toggle jump ruler (J)"
            onClick={() => toggleJumpRuler()}
          >
            <Ruler size={14} />
          </button>

          <button
            id="grid-toggle-btn"
            type="button"
            className={`hud-btn icon-only hide-sm${showGrid ? " active" : ""}`}
            aria-pressed={showGrid}
            aria-label="Toggle voxel grid"
            title="Toggle voxel grid"
            onClick={() => toggleGrid()}
          >
            <Grid3x3 size={14} />
          </button>

          <button
            id="voxel-painter-btn"
            type="button"
            className={`hud-btn icon-only hide-sm${voxelPainterOpen ? " active" : ""}`}
            aria-pressed={voxelPainterOpen}
            aria-label="Custom Voxel Painter"
            title="Custom Voxel Painter"
            onClick={() => openVoxelPainter(true)}
          >
            <Palette size={14} />
          </button>

          <button
            id="mute-btn"
            type="button"
            className={`hud-btn icon-only${muted ? "" : " active"}`}
            aria-pressed={!muted}
            title={muted ? "Unmute sound (M)" : "Mute sound (M)"}
            aria-label={muted ? "Unmute sound" : "Mute sound"}
            onClick={() => toggleMute()}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          <div className="divider-v" />

          <button
            id="cmdk-btn"
            type="button"
            className="hud-btn subtle-filled"
            title="Open command palette (⌘K / Ctrl+K)"
            onClick={() => openCommandPalette(true)}
          >
            <Search size={13} />
            <span className="btn-label">⌘K</span>
          </button>

          <button
            id="share-btn"
            type="button"
            className="hud-btn amber"
            title="Share or export stage"
            onClick={() => openShareModal(true)}
          >
            <Share2 size={14} />
            <span className="btn-label">Share</span>
          </button>
        </div>
      </header>

      {worldPopoverOpen ? (
        <div
          ref={popoverRef}
          id="world-popover-panel"
          className="popover-panel float-bar"
          role="dialog"
          aria-label="World settings"
        >
          <div>
            <label htmlFor="stage-title-input" className="section-label" style={{ display: "block" }}>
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

          <div>
            <div className="section-label">Starter Levels</div>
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
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                      <span
                        className="swatch"
                        style={{ background: stBiome.accentHex }}
                        aria-hidden="true"
                      />
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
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
    </>
  );
}
