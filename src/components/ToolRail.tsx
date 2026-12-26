"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Cable,
  Eraser,
  MousePointer2,
  Paintbrush,
  PaintBucket,
  Pipette,
  Slash,
  Square,
} from "lucide-react";
import type { EditorTool } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

interface ToolDef {
  id: EditorTool;
  domId: string;
  label: string;
  shortLabel: string;
  shortcut: string;
  Icon: React.ComponentType<{ size?: number }>;
}

const DRAW_TOOLS: ToolDef[] = [
  { id: "brush", domId: "tool-brush-btn", label: "Brush", shortLabel: "Brush", shortcut: "B", Icon: Paintbrush },
  { id: "eraser", domId: "tool-eraser-btn", label: "Eraser", shortLabel: "Eraser", shortcut: "E", Icon: Eraser },
  { id: "rect", domId: "tool-rect-btn", label: "Rectangle", shortLabel: "Rect", shortcut: "U", Icon: Square },
  { id: "line", domId: "tool-line-btn", label: "Line", shortLabel: "Line", shortcut: "L", Icon: Slash },
  { id: "fill", domId: "tool-fill-btn", label: "Fill", shortLabel: "Fill", shortcut: "G", Icon: PaintBucket },
];

const UTILITY_TOOLS: ToolDef[] = [
  { id: "eyedropper", domId: "tool-eyedropper-btn", label: "Eyedropper", shortLabel: "Pick", shortcut: "I", Icon: Pipette },
  { id: "select", domId: "tool-select-btn", label: "Select / Inspect", shortLabel: "Select", shortcut: "V", Icon: MousePointer2 },
  { id: "wire", domId: "tool-wire-btn", label: "Wire Contraptions", shortLabel: "Wire", shortcut: "W", Icon: Cable },
];

const ALL_TOOLS: ToolDef[] = [...DRAW_TOOLS, ...UTILITY_TOOLS];

export default function ToolRail() {
  const mode = useEditorStore((s) => s.mode);
  const activeTool = useEditorStore((s) => s.activeTool);
  const brushSize = useEditorStore((s) => s.brushSize);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setBrushSize = useEditorStore((s) => s.setBrushSize);

  const [isMobile, setIsMobile] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const fabRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 767px), (max-height: 480px)");
    const sync = () => {
      setIsMobile(mq.matches);
      if (!mq.matches) setMobileOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        fabRef.current?.contains(target)
      ) {
        return;
      }
      setMobileOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMobileOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileOpen]);

  if (mode === "play") return null;

  const showBrushSize = activeTool === "brush" || activeTool === "eraser";
  const activeDef = ALL_TOOLS.find((t) => t.id === activeTool) ?? DRAW_TOOLS[0];
  const ActiveIcon = activeDef.Icon;

  if (isMobile) {
    return (
      <div className="mobile-tool-fab-wrap">
        {mobileOpen ? (
          <div
            ref={popoverRef}
            id="mobile-tool-popover"
            className="mobile-tool-popover float-bar"
            role="dialog"
            aria-label="Drawing tools"
          >
            <div className="mobile-tool-grid">
              {ALL_TOOLS.map(({ id, domId, label, shortLabel, shortcut, Icon }) => {
                const isActive = activeTool === id;
                return (
                  <button
                    key={id}
                    id={domId}
                    type="button"
                    className={`mobile-tool-item${isActive ? " active" : ""}`}
                    title={`${label} (${shortcut})`}
                    aria-label={label}
                    aria-pressed={isActive}
                    onClick={() => {
                      setActiveTool(id);
                      setMobileOpen(false);
                    }}
                  >
                    <Icon size={16} />
                    <span>{shortLabel}</span>
                  </button>
                );
              })}
            </div>

            {showBrushSize ? (
              <div className="mobile-tool-size-row">
                <span className="section-label" style={{ marginBottom: 0 }}>
                  Size
                </span>
                <div className="seg-group" aria-label="Brush size">
                  <button
                    id="brush-1-btn"
                    type="button"
                    className={`seg-btn${brushSize === 1 ? " active" : ""}`}
                    aria-pressed={brushSize === 1}
                    onClick={() => {
                      setBrushSize(1);
                      setMobileOpen(false);
                    }}
                  >
                    1x
                  </button>
                  <button
                    id="brush-2-btn"
                    type="button"
                    className={`seg-btn${brushSize === 2 ? " active" : ""}`}
                    aria-pressed={brushSize === 2}
                    onClick={() => {
                      setBrushSize(2);
                      setMobileOpen(false);
                    }}
                  >
                    2x
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        <button
          ref={fabRef}
          id="mobile-tool-fab"
          type="button"
          className={`mobile-tool-fab float-bar${mobileOpen ? " active" : ""}`}
          aria-expanded={mobileOpen}
          aria-controls="mobile-tool-popover"
          aria-label={`Active tool: ${activeDef.label}. Tap to switch tools`}
          title={`${activeDef.label} (${activeDef.shortcut})`}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          <ActiveIcon size={18} />
          {showBrushSize ? (
            <span className="fab-size-badge">{brushSize}x</span>
          ) : null}
        </button>
      </div>
    );
  }

  return (
    <aside
      className="tool-rail float-bar"
      role="toolbar"
      aria-orientation="vertical"
      aria-label="Drawing tools"
    >
      <div className="tool-rail-group">
        {DRAW_TOOLS.map(({ id, domId, label, shortcut, Icon }) => {
          const isActive = activeTool === id;
          return (
            <button
              key={id}
              id={domId}
              type="button"
              className={`tool-icon-btn${isActive ? " active" : ""}`}
              title={`${label} (${shortcut})`}
              aria-label={label}
              aria-pressed={isActive}
              onClick={() => setActiveTool(id)}
            >
              <Icon size={16} />
            </button>
          );
        })}
      </div>

      <div className="divider-h" />

      <div className="tool-rail-group">
        {UTILITY_TOOLS.map(({ id, domId, label, shortcut, Icon }) => {
          const isActive = activeTool === id;
          return (
            <button
              key={id}
              id={domId}
              type="button"
              className={`tool-icon-btn${isActive ? " active" : ""}`}
              title={`${label} (${shortcut})`}
              aria-label={label}
              aria-pressed={isActive}
              onClick={() => setActiveTool(id)}
            >
              <Icon size={16} />
            </button>
          );
        })}
      </div>

      {showBrushSize ? (
        <>
          <div className="divider-h" />
          <div className="rail-brush-group" role="group" aria-label="Brush size">
            <button
              id="brush-1-btn"
              type="button"
              className={`rail-size-btn${brushSize === 1 ? " active" : ""}`}
              title="1x1 brush size"
              aria-pressed={brushSize === 1}
              onClick={() => setBrushSize(1)}
            >
              1x
            </button>
            <button
              id="brush-2-btn"
              type="button"
              className={`rail-size-btn${brushSize === 2 ? " active" : ""}`}
              title="2x2 brush size"
              aria-pressed={brushSize === 2}
              onClick={() => setBrushSize(2)}
            >
              2x
            </button>
          </div>
        </>
      ) : null}
    </aside>
  );
}
