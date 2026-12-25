"use client";

import React, { useEffect } from "react";
import { Copy, Plus, Trash2, X } from "lucide-react";
import { BIOMES, STARTER_WORLDS } from "@/engine/catalog";
import { useEditorStore } from "@/store/editorStore";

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

  if (!projectsDrawerOpen) return null;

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

        <button
          id="new-project-btn"
          type="button"
          className="hud-btn primary"
          style={{ width: "100%" }}
          onClick={() => {
            void createNewProject();
          }}
        >
          <Plus size={15} />
          New Stage
        </button>

        <div>
          <div className="section-label">Saved Stages</div>
          {projects.length === 0 ? (
            <div className="modal-desc" style={{ padding: "8px 0" }}>
              Your saved stages appear here automatically as you build.
            </div>
          ) : (
            <div className="project-list">
              {projects.map((proj) => {
                const biome = BIOMES[proj.biome] ?? BIOMES.citadel;
                const isActive = proj.id === projectId;
                return (
                  <div
                    key={proj.id}
                    className={`project-row${isActive ? " active" : ""}`}
                  >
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
                      aria-label={`Open ${proj.title}`}
                      onClick={() => {
                        void openProject(proj.id);
                        openProjectsDrawer(false);
                      }}
                    >
                      {proj.thumbnailUrl ? (
                        <img src={proj.thumbnailUrl} alt={proj.title} />
                      ) : null}
                    </button>

                    <div
                      role="button"
                      tabIndex={0}
                      className="project-meta"
                      onClick={() => {
                        void openProject(proj.id);
                        openProjectsDrawer(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          void openProject(proj.id);
                          openProjectsDrawer(false);
                        }
                      }}
                    >
                      <div className="project-name">{proj.title || "Untitled Stage"}</div>
                      <div className="project-sub">
                        {biome.shortLabel} · {formatRelativeTime(proj.updatedAt)}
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
