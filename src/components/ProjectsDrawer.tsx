"use client";

import React, { useEffect, useState } from "react";
import { Copy, ExternalLink, ListOrdered, Plus, Trash2, X } from "lucide-react";
import { BIOMES, STAGE_SIZE_PRESETS, STARTER_WORLDS } from "@/engine/catalog";
import { encodePlaylistToHash } from "@/engine/codec";
import type { LevelDocV1, StageSizePresetId } from "@/engine/types";
import { formatClearTime, useEditorStore } from "@/store/editorStore";
import { loadProject } from "@/store/storage";

const MAX_PLAYLIST_STAGES = 5;

function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return "Saved";
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

function hexFromInt(n: number): string {
  return `#${n.toString(16).padStart(6, "0")}`;
}

async function copyTextWithFallback(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "true");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }
}

export default function ProjectsDrawer() {
  const projectsDrawerOpen = useEditorStore((s) => s.projectsDrawerOpen);
  const projects = useEditorStore((s) => s.projects);
  const projectId = useEditorStore((s) => s.projectId);
  const openProjectsDrawer = useEditorStore((s) => s.openProjectsDrawer);
  const createNewProject = useEditorStore((s) => s.createNewProject);
  const openProject = useEditorStore((s) => s.openProject);
  const duplicateProject = useEditorStore((s) => s.duplicateProject);
  const deleteProject = useEditorStore((s) => s.deleteProject);
  const loadStarter = useEditorStore((s) => s.loadStarter);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [newSizePreset, setNewSizePreset] = useState<StageSizePresetId>("standard");
  const [playlistMode, setPlaylistMode] = useState(false);
  const [playlistTitle, setPlaylistTitle] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [playlistBusy, setPlaylistBusy] = useState(false);

  useEffect(() => {
    if (!projectsDrawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        openProjectsDrawer(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [projectsDrawerOpen, openProjectsDrawer]);

  // Keep playlist selection synced if saved projects are deleted.
  useEffect(() => {
    setSelectedIds((prev) => {
      const valid = new Set(projects.map((p) => p.id));
      const next = prev.filter((id) => valid.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [projects]);

  if (!projectsDrawerOpen) return null;

  const togglePlaylistSelection = (id: string) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((item) => item !== id);
      }
      if (prev.length >= MAX_PLAYLIST_STAGES) {
        pushToast(`Up to ${MAX_PLAYLIST_STAGES} stages per playlist`);
        return prev;
      }
      return [...prev, id];
    });
  };

  const buildPlaylistUrl = async (): Promise<string | null> => {
    if (selectedIds.length < 2) return null;
    const loaded = await Promise.all(selectedIds.map((id) => loadProject(id)));
    const docs = loaded.filter((doc): doc is LevelDocV1 => doc !== null);
    if (docs.length < 2) {
      pushToast("Select at least 2 valid stages");
      return null;
    }
    const hash = encodePlaylistToHash(playlistTitle || "TileForge Playlist", docs);
    return `${window.location.origin}/play#${hash}`;
  };

  const handleCopyPlaylistLink = async () => {
    if (playlistBusy || selectedIds.length < 2) return;
    setPlaylistBusy(true);
    try {
      const url = await buildPlaylistUrl();
      if (!url) return;
      await copyTextWithFallback(url);
      pushToast("Playlist link copied");
    } catch {
      pushToast("Could not build playlist link");
    } finally {
      setPlaylistBusy(false);
    }
  };

  const handleOpenPlaylist = async () => {
    if (playlistBusy || selectedIds.length < 2) return;
    setPlaylistBusy(true);
    try {
      const url = await buildPlaylistUrl();
      if (!url) return;
      window.open(url, "_blank", "noopener,noreferrer");
      pushToast("Opened playlist player");
    } catch {
      pushToast("Could not open playlist");
    } finally {
      setPlaylistBusy(false);
    }
  };

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Stage library"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          openProjectsDrawer(false);
        }
      }}
    >
      <aside className="drawer-panel">
        <div className="modal-head">
          <h2 className="modal-title">Stage Library</h2>
          <button
            id="close-library-btn"
            type="button"
            className="hud-btn icon-only"
            aria-label="Close library"
            onClick={() => openProjectsDrawer(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div className="size-preset-grid" role="group" aria-label="New stage size">
            {STAGE_SIZE_PRESETS.map((preset) => (
              <button
                key={preset.id}
                id={`new-size-${preset.id}-btn`}
                type="button"
                className={`choice-chip${newSizePreset === preset.id ? " active" : ""}`}
                aria-pressed={newSizePreset === preset.id}
                title={preset.label}
                style={{ justifyContent: "center", padding: "6px 6px", fontSize: 11 }}
                onClick={() => setNewSizePreset(preset.id)}
              >
                {preset.shortLabel}
              </button>
            ))}
          </div>

          <button
            id="new-project-btn"
            type="button"
            className="hud-btn primary"
            style={{ width: "100%" }}
            onClick={() => {
              void createNewProject(newSizePreset);
            }}
          >
            <Plus size={15} />
            New Stage
          </button>
        </div>

        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 6,
            }}
          >
            <span className="section-label" style={{ marginBottom: 0 }}>
              Saved Stages
            </span>
            <button
              id="playlist-mode-btn"
              type="button"
              className={`hud-btn${playlistMode ? " active" : " subtle-filled"}`}
              style={{ height: 26, padding: "0 8px", fontSize: 11 }}
              aria-pressed={playlistMode}
              onClick={() => setPlaylistMode((v) => !v)}
            >
              <ListOrdered size={12} />
              <span>{playlistMode ? "Done" : "Playlist"}</span>
            </button>
          </div>

          {playlistMode ? (
            <div className="playlist-toolbar">
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <input
                  id="playlist-title-input"
                  type="text"
                  className="stage-title-input"
                  value={playlistTitle}
                  maxLength={80}
                  placeholder="My World Playlist"
                  aria-label="Playlist title"
                  onChange={(e) => setPlaylistTitle(e.target.value)}
                />
                <span className="choice-sub" style={{ flex: "none", fontWeight: 700 }}>
                  {selectedIds.length}/{MAX_PLAYLIST_STAGES}
                </span>
              </div>
              <div className="action-row" style={{ marginTop: 6 }}>
                <button
                  id="copy-playlist-link-btn"
                  type="button"
                  className="hud-btn amber"
                  style={{ flex: 1, height: 30, fontSize: 11 }}
                  disabled={selectedIds.length < 2 || playlistBusy}
                  onClick={() => void handleCopyPlaylistLink()}
                >
                  <Copy size={12} />
                  Copy Playlist Link
                </button>
                <button
                  id="open-playlist-btn"
                  type="button"
                  className="hud-btn subtle-filled"
                  style={{ flex: 1, height: 30, fontSize: 11 }}
                  disabled={selectedIds.length < 2 || playlistBusy}
                  onClick={() => void handleOpenPlaylist()}
                >
                  <ExternalLink size={12} />
                  Play Playlist
                </button>
              </div>
            </div>
          ) : null}

          {projects.length === 0 ? (
            <div className="modal-desc" style={{ padding: "8px 0" }}>
              Your saved stages appear here automatically as you build.
            </div>
          ) : (
            <div className="project-list">
              {projects.map((proj) => {
                const biome = BIOMES[proj.biome] ?? BIOMES.citadel;
                const isActive = proj.id === projectId;
                const selectedIdx = selectedIds.indexOf(proj.id);
                const isSelected = selectedIdx >= 0;
                const openOrToggle = () => {
                  if (playlistMode) {
                    togglePlaylistSelection(proj.id);
                    return;
                  }
                  void openProject(proj.id);
                  openProjectsDrawer(false);
                };

                return (
                  <div
                    key={proj.id}
                    className={`project-row${isActive ? " active" : ""}`}
                  >
                    {playlistMode ? (
                      <button
                        type="button"
                        className={`playlist-check-btn${isSelected ? " active" : ""}`}
                        aria-pressed={isSelected}
                        aria-label={`${isSelected ? "Remove" : "Add"} ${proj.title} ${isSelected ? "from" : "to"} playlist`}
                        onClick={() => togglePlaylistSelection(proj.id)}
                      >
                        {isSelected ? selectedIdx + 1 : ""}
                      </button>
                    ) : null}

                    <button
                      id={`open-project-${proj.id}`}
                      type="button"
                      className="project-thumb"
                      style={{
                        padding: 0,
                        cursor: "pointer",
                        background: `linear-gradient(180deg, ${hexFromInt(
                          biome.skyTop
                        )} 0%, ${biome.skyBottom} 58%, ${hexFromInt(
                          biome.grassTop
                        )} 58%, ${hexFromInt(biome.stoneColor)} 100%)`,
                      }}
                      aria-label={
                        playlistMode
                          ? `Toggle ${proj.title} in playlist`
                          : `Open ${proj.title}`
                      }
                      onClick={openOrToggle}
                    >
                      {proj.thumbnailUrl ? (
                        <img src={proj.thumbnailUrl} alt={proj.title} />
                      ) : null}
                    </button>

                    <div
                      role="button"
                      tabIndex={0}
                      className="project-meta"
                      onClick={openOrToggle}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openOrToggle();
                        }
                      }}
                    >
                      <div className="project-name">{proj.title || "Untitled Stage"}</div>
                      <div
                        className="project-sub"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <span>
                          {biome.shortLabel} · {proj.cols ?? 32}×{proj.rows ?? 18} ·{" "}
                          {formatRelativeTime(proj.updatedAt)}
                        </span>
                        {proj.clearChecked ? (
                          <span
                            className="clear-chip"
                            title={
                              proj.clearTimeSec
                                ? `Clear-Checked in ${formatClearTime(proj.clearTimeSec)}`
                                : "Clear-Checked"
                            }
                          >
                            CLEAR
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                      <button
                        id={`dup-project-${proj.id}`}
                        type="button"
                        className="hud-btn icon-only"
                        title="Duplicate stage"
                        aria-label={`Duplicate ${proj.title}`}
                        onClick={() => {
                          void duplicateProject(proj.id);
                        }}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        id={`del-project-${proj.id}`}
                        type="button"
                        className="hud-btn icon-only danger-text"
                        title="Delete stage"
                        aria-label={`Delete ${proj.title}`}
                        onClick={() => {
                          void deleteProject(proj.id);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div className="section-label">Starter Worlds</div>
          <div className="choice-stack">
            {STARTER_WORLDS.map((starter) => {
              const stBiome = BIOMES[starter.biome];
              return (
                <button
                  key={starter.id}
                  id={`drawer-starter-${starter.id}`}
                  type="button"
                  className="choice-chip"
                  onClick={() => {
                    loadStarter(starter.id);
                    openProjectsDrawer(false);
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <span
                      className="swatch"
                      style={{ background: stBiome.accentHex }}
                      aria-hidden="true"
                    />
                    <span style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                      <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                        {starter.name}
                      </span>
                      <span className="choice-sub" style={{ fontSize: 9.5 }}>
                        {starter.subtitle}
                      </span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </aside>
    </div>
  );
}
