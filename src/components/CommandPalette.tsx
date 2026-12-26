"use client";

import React, { useState } from "react";
import { Command } from "cmdk";
import {
  Box,
  Cable,
  FolderOpen,
  Footprints,
  Ghost,
  Grid3x3,
  ImageDown,
  Maximize2,
  MousePointer2,
  Palette,
  Play,
  Redo2,
  RotateCcw,
  Ruler,
  Share2,
  Shuffle,
  Undo2,
  Volume2,
} from "lucide-react";
import { EntityVoxelIcon, TileVoxelIcon } from "@/components/CreatorDock";
import {
  BIOME_LIST,
  BIOMES,
  ENTITY_CATALOG,
  STARTER_WORLDS,
  TILE_CATALOG,
} from "@/engine/catalog";
import { useEditorStore } from "@/store/editorStore";

export default function CommandPalette() {
  const commandPaletteOpen = useEditorStore((s) => s.commandPaletteOpen);
  const canUndo = useEditorStore((s) => s.canUndo);
  const canRedo = useEditorStore((s) => s.canRedo);
  const openCommandPalette = useEditorStore((s) => s.openCommandPalette);
  const startPlay = useEditorStore((s) => s.startPlay);
  const shuffleStage = useEditorStore((s) => s.shuffleStage);
  const openShareModal = useEditorStore((s) => s.openShareModal);
  const openProjectsDrawer = useEditorStore((s) => s.openProjectsDrawer);
  const openVoxelPainter = useEditorStore((s) => s.openVoxelPainter);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const resetFlatFloor = useEditorStore((s) => s.resetFlatFloor);
  const resizeStage = useEditorStore((s) => s.resizeStage);
  const toggleGhostTrail = useEditorStore((s) => s.toggleGhostTrail);
  const togglePlayGhostVisible = useEditorStore((s) => s.togglePlayGhostVisible);
  const toggleJumpRuler = useEditorStore((s) => s.toggleJumpRuler);
  const toggleGrid = useEditorStore((s) => s.toggleGrid);
  const toggleMute = useEditorStore((s) => s.toggleMute);
  const cycleTiltPreset = useEditorStore((s) => s.cycleTiltPreset);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const selectTile = useEditorStore((s) => s.selectTile);
  const selectEntity = useEditorStore((s) => s.selectEntity);
  const setBiome = useEditorStore((s) => s.setBiome);
  const loadStarter = useEditorStore((s) => s.loadStarter);

  const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(
    null
  );

  if (!commandPaletteOpen) return null;

  const run = (fn: () => void) => {
    openCommandPalette(false);
    fn();
  };

  return (
    <div
      ref={setPortalContainer}
      className="cmdk-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          openCommandPalette(false);
        }
      }}
    >
      {portalContainer ? (
        <Command.Dialog
          open={commandPaletteOpen}
          onOpenChange={openCommandPalette}
          label="Command Menu"
          container={portalContainer}
          overlayClassName="sr-only"
          contentClassName="cmdk-dialog"
        >
          <Command.Input
            id="cmdk-search-input"
            className="cmdk-input"
            placeholder="Search actions, blocks, entities, biomes, or starters..."
            autoFocus
          />
          <Command.List className="cmdk-list">
            <Command.Empty className="cmdk-empty">
              No matching commands.
            </Command.Empty>

            <Command.Group heading="Actions">
              <Command.Item
                value="Playtest Stage"
                keywords={["play", "run", "test"]}
                onSelect={() => run(() => startPlay(null))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Play size={14} />
                  Playtest
                </span>
                <span className="kbd">Tab</span>
              </Command.Item>

              <Command.Item
                value="Magic Shuffle"
                keywords={["generate", "random", "procedural"]}
                onSelect={() => run(() => shuffleStage())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Shuffle size={14} />
                  Magic Shuffle
                </span>
              </Command.Item>

              <Command.Item
                value="Share Link"
                keywords={["export", "embed", "copy", "url", "json"]}
                onSelect={() => run(() => openShareModal(true))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Share2 size={14} />
                  Share Link
                </span>
              </Command.Item>

              <Command.Item
                value="Export PNG Cartridge"
                keywords={["cartridge", "png", "image", "card", "download", "share"]}
                onSelect={() => run(() => openShareModal(true))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <ImageDown size={14} />
                  Export PNG Cartridge
                </span>
              </Command.Item>

              <Command.Item
                value="Open Library"
                keywords={["projects", "saved", "worlds", "load"]}
                onSelect={() => run(() => openProjectsDrawer(true))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <FolderOpen size={14} />
                  Open Library
                </span>
              </Command.Item>

              <Command.Item
                value="Resize: Wide Run (48×18)"
                keywords={["resize", "size", "wide", "48", "18", "stage"]}
                onSelect={() => run(() => resizeStage(48, 18))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Maximize2 size={14} />
                  Resize: Wide Run (48×18)
                </span>
              </Command.Item>

              <Command.Item
                value="Resize: Sky Tower (24×28)"
                keywords={["resize", "size", "tower", "tall", "vertical", "24", "28", "stage"]}
                onSelect={() => run(() => resizeStage(24, 28))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Maximize2 size={14} />
                  Resize: Sky Tower (24×28)
                </span>
              </Command.Item>

              <Command.Item
                value="Reset Flat Floor"
                keywords={["clear", "blank", "empty"]}
                onSelect={() => run(() => resetFlatFloor())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <RotateCcw size={14} />
                  Reset Flat Floor
                </span>
              </Command.Item>

              <Command.Item
                value="Toggle Ghost Runner"
                keywords={["ghost", "runner", "replay", "race", "pb", "speedrun"]}
                onSelect={() => run(() => togglePlayGhostVisible())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Ghost size={14} />
                  Toggle Ghost Runner
                </span>
              </Command.Item>

              <Command.Item
                value="Toggle Ghost Trail"
                keywords={["onion", "path", "replay"]}
                onSelect={() => run(() => toggleGhostTrail())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Footprints size={14} />
                  Toggle Ghost Trail
                </span>
                <span className="kbd">T</span>
              </Command.Item>

              <Command.Item
                value="Toggle Jump Ruler"
                keywords={["arc", "measure", "reach"]}
                onSelect={() => run(() => toggleJumpRuler())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Ruler size={14} />
                  Toggle Jump Ruler
                </span>
                <span className="kbd">J</span>
              </Command.Item>

              <Command.Item
                value="Toggle Grid"
                keywords={["lines", "cells", "snap"]}
                onSelect={() => run(() => toggleGrid())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Grid3x3 size={14} />
                  Toggle Grid
                </span>
              </Command.Item>

              <Command.Item
                value="Cycle Camera Tilt"
                keywords={["classic", "diorama", "flat", "angle", "view"]}
                onSelect={() => run(() => cycleTiltPreset())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Box size={14} />
                  Cycle Camera Tilt
                </span>
              </Command.Item>

              <Command.Item
                value="Toggle Sound Mute"
                keywords={["audio", "volume", "sfx"]}
                onSelect={() => run(() => toggleMute())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Volume2 size={14} />
                  Toggle Mute
                </span>
                <span className="kbd">M</span>
              </Command.Item>

              <Command.Item
                value="Open Voxel Painter"
                keywords={["voxel", "sprite", "model", "paint", "custom", "8x8"]}
                onSelect={() => run(() => openVoxelPainter(true))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Palette size={14} />
                  Open Voxel Painter
                </span>
              </Command.Item>

              <Command.Item
                value="Select / Inspect Tool"
                keywords={["select", "inspect", "entity", "rules", "boss"]}
                onSelect={() => run(() => setActiveTool("select"))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <MousePointer2 size={14} />
                  Select / Inspect Tool
                </span>
                <span className="kbd">V</span>
              </Command.Item>

              <Command.Item
                value="Wire Contraptions Tool"
                keywords={["wire", "signal", "logic", "plate", "gate", "connect"]}
                onSelect={() => run(() => setActiveTool("wire"))}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Cable size={14} />
                  Wire Contraptions Tool
                </span>
                <span className="kbd">W</span>
              </Command.Item>

              <Command.Item
                value="Undo"
                disabled={!canUndo}
                onSelect={() => run(() => undo())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Undo2 size={14} />
                  Undo
                </span>
                <span className="kbd">⌘Z</span>
              </Command.Item>

              <Command.Item
                value="Redo"
                disabled={!canRedo}
                onSelect={() => run(() => redo())}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                  <Redo2 size={14} />
                  Redo
                </span>
                <span className="kbd">⌘Y</span>
              </Command.Item>
            </Command.Group>

            <Command.Group heading="Blocks">
              {TILE_CATALOG.filter((item) => item.category !== "gizmos").map((item) => (
                <Command.Item
                  key={item.id}
                  value={`Block ${item.label}`}
                  keywords={[item.id, item.shortLabel, item.category, item.description]}
                  onSelect={() => run(() => selectTile(item.id))}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                    <TileVoxelIcon id={item.id} size={18} />
                    {item.label}
                  </span>
                  {item.key ? <span className="kbd">{item.key}</span> : null}
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Gizmos & Power-Ups">
              {TILE_CATALOG.filter((item) => item.category === "gizmos").map((item) => (
                <Command.Item
                  key={item.id}
                  value={`Gizmo ${item.label}`}
                  keywords={[item.id, item.shortLabel, item.category, item.description, "gizmo"]}
                  onSelect={() => run(() => selectTile(item.id))}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                    <TileVoxelIcon id={item.id} size={18} />
                    {item.label}
                  </span>
                  <span className="choice-sub">Gizmo</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Entities">
              {ENTITY_CATALOG.map((ent) => (
                <Command.Item
                  key={ent.archetype}
                  value={`Entity ${ent.label}`}
                  keywords={[ent.archetype, ent.description]}
                  onSelect={() => run(() => selectEntity(ent.archetype))}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                    <EntityVoxelIcon
                      archetype={ent.archetype}
                      color={ent.color}
                      size={18}
                    />
                    {ent.label}
                  </span>
                  <span className="choice-sub">Actor</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Biomes">
              {BIOME_LIST.map((b) => (
                <Command.Item
                  key={b.id}
                  value={`Biome ${b.label}`}
                  keywords={[b.id, b.shortLabel, "theme"]}
                  onSelect={() => run(() => setBiome(b.id))}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                    <span
                      className="swatch"
                      style={{
                        background: `linear-gradient(135deg, ${b.skyBottom} 0%, ${b.accentHex} 100%)`,
                      }}
                      aria-hidden="true"
                    />
                    {b.label}
                  </span>
                  <span className="choice-sub">Theme</span>
                </Command.Item>
              ))}
            </Command.Group>

            <Command.Group heading="Starter Worlds">
              {STARTER_WORLDS.map((starter) => (
                <Command.Item
                  key={starter.id}
                  value={`Starter ${starter.name}`}
                  keywords={[starter.biome, starter.subtitle, "preset"]}
                  onSelect={() => run(() => loadStarter(starter.id))}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
                    <span
                      className="swatch"
                      style={{ background: BIOMES[starter.biome].accentHex }}
                      aria-hidden="true"
                    />
                    {starter.name}
                  </span>
                  <span className="choice-sub">{starter.subtitle}</span>
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command.Dialog>
      ) : null}
    </div>
  );
}
