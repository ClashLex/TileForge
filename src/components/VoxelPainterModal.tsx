"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Eraser,
  FlipHorizontal2,
  RotateCcw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { VOXEL_PALETTE } from "@/engine/catalog";
import type { CustomVoxelSprite, VoxelSpriteTarget } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

const TARGETS: { id: VoxelSpriteTarget; label: string }[] = [
  { id: "player", label: "Hero" },
  { id: "slime", label: "Slime" },
  { id: "drone", label: "Drone" },
  { id: "bat", label: "Bat" },
  { id: "golem", label: "Golem" },
  { id: "companion", label: "Medic" },
  { id: "crystal", label: "Orb" },
];

function voxelIndex(x: number, y: number, z: number): number {
  return y * 64 + z * 8 + x;
}

function buildStarterVoxels(target: VoxelSpriteTarget): number[] {
  const v = new Array<number>(512).fill(0);
  const fillBox = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
    colorIdx: number
  ) => {
    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (x >= 0 && x < 8 && y >= 0 && y < 8 && z >= 0 && z < 8) {
            v[voxelIndex(x, y, z)] = colorIdx;
          }
        }
      }
    }
  };

  switch (target) {
    case "player":
      // Boots
      fillBox(2, 2, 0, 1, 3, 4, 11);
      fillBox(5, 5, 0, 1, 3, 4, 11);
      // Torso
      fillBox(2, 5, 2, 4, 2, 5, 1);
      // Head
      fillBox(2, 5, 5, 7, 2, 5, 7);
      // Visor
      fillBox(2, 5, 6, 6, 5, 5, 6);
      break;
    case "slime":
      fillBox(1, 6, 0, 3, 1, 6, 3);
      fillBox(2, 5, 4, 4, 2, 5, 3);
      // Eyes
      v[voxelIndex(2, 2, 6)] = 12;
      v[voxelIndex(5, 2, 6)] = 12;
      break;
    case "drone":
      fillBox(2, 5, 2, 5, 2, 5, 1);
      fillBox(1, 1, 3, 4, 3, 4, 10);
      fillBox(6, 6, 3, 4, 3, 4, 10);
      fillBox(3, 4, 3, 4, 5, 5, 7);
      break;
    case "bat":
      fillBox(2, 5, 2, 5, 3, 4, 6);
      fillBox(0, 1, 3, 4, 3, 4, 5);
      fillBox(6, 7, 3, 4, 3, 4, 5);
      v[voxelIndex(2, 6, 3)] = 6;
      v[voxelIndex(5, 6, 3)] = 6;
      v[voxelIndex(3, 4, 4)] = 12;
      v[voxelIndex(4, 4, 4)] = 12;
      break;
    case "golem":
      fillBox(1, 6, 0, 6, 2, 5, 2);
      fillBox(0, 0, 2, 5, 3, 4, 11);
      fillBox(7, 7, 2, 5, 3, 4, 11);
      v[voxelIndex(2, 5, 5)] = 7;
      v[voxelIndex(5, 5, 5)] = 7;
      break;
    case "companion":
      fillBox(2, 5, 1, 5, 2, 5, 4);
      v[voxelIndex(3, 3, 5)] = 9;
      v[voxelIndex(4, 3, 5)] = 9;
      v[voxelIndex(3, 4, 5)] = 9;
      v[voxelIndex(3, 2, 5)] = 9;
      break;
    case "crystal":
    default:
      fillBox(3, 4, 1, 6, 3, 4, 7);
      fillBox(2, 5, 3, 4, 2, 5, 1);
      break;
  }

  return v;
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return hex;
  const r = Math.min(255, Math.max(0, Math.round(((num >> 16) & 255) * factor)));
  const g = Math.min(255, Math.max(0, Math.round(((num >> 8) & 255) * factor)));
  const b = Math.min(255, Math.max(0, Math.round((num & 255) * factor)));
  return `rgb(${r},${g},${b})`;
}

export default function VoxelPainterModal() {
  const voxelPainterOpen = useEditorStore((s) => s.voxelPainterOpen);
  const voxelPainterTarget = useEditorStore((s) => s.voxelPainterTarget);
  const customSprites = useEditorStore((s) => s.level.customSprites);
  const openVoxelPainter = useEditorStore((s) => s.openVoxelPainter);
  const saveCustomSprite = useEditorStore((s) => s.saveCustomSprite);

  const [target, setTarget] = useState<VoxelSpriteTarget>(voxelPainterTarget);
  const [voxels, setVoxels] = useState<number[]>(() =>
    buildStarterVoxels(voxelPainterTarget)
  );
  const [sliceY, setSliceY] = useState<number>(3);
  const [activeColorIdx, setActiveColorIdx] = useState<number>(1);
  const [mirrorX, setMirrorX] = useState<boolean>(true);

  const dragModeRef = useRef<"paint" | "erase" | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const voxelsRef = useRef<number[]>(voxels);
  const sliceYRef = useRef<number>(sliceY);

  voxelsRef.current = voxels;
  sliceYRef.current = sliceY;

  // Sync target when modal opens from external trigger
  useEffect(() => {
    if (voxelPainterOpen) {
      setTarget(voxelPainterTarget);
    }
  }, [voxelPainterOpen, voxelPainterTarget]);

  // Load existing custom sprite or starter template when target changes or modal opens
  useEffect(() => {
    if (!voxelPainterOpen) return;
    const existing = customSprites?.[target];
    if (existing && Array.isArray(existing.voxels) && existing.voxels.length === 512) {
      setVoxels([...existing.voxels]);
    } else {
      setVoxels(buildStarterVoxels(target));
    }
  }, [voxelPainterOpen, target, customSprites]);

  // Global pointer-up to finish drag painting + Escape to close
  useEffect(() => {
    if (!voxelPainterOpen) return;
    const handlePointerUp = () => {
      dragModeRef.current = null;
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        openVoxelPainter(false);
      }
    };
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [voxelPainterOpen, openVoxelPainter]);

  // Live rotating 2.5D/isometric HTML5 2D canvas preview (0 extra WebGL contexts)
  useEffect(() => {
    if (!voxelPainterOpen) return;
    let rafId = 0;
    let angle = 0.65;

    const renderFrame = () => {
      const canvas = previewCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          // Subtle studio backdrop gradient
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, "#101a2a");
          grad.addColorStop(1, "#090f1a");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, h);

          angle += 0.012;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          const pitch = 0.48;
          const cosP = Math.cos(pitch);
          const sinP = Math.sin(pitch);
          const scale = Math.min(w, h) * 0.088;
          const cx0 = w * 0.5;
          const cy0 = h * 0.54;

          const project = (vx: number, vy: number, vz: number) => {
            const x = vx - 4;
            const y = vy - 4;
            const z = vz - 4;
            const rx = x * cosA - z * sinA;
            const rz = x * sinA + z * cosA;
            const py = y * cosP - rz * sinP;
            const pz = y * sinP + rz * cosP;
            return {
              sx: cx0 + rx * scale,
              sy: cy0 - py * scale,
              depth: pz,
            };
          };

          // Subtle floor plate outline at y = 0
          const f0 = project(0, 0, 0);
          const f1 = project(8, 0, 0);
          const f2 = project(8, 0, 8);
          const f3 = project(0, 0, 8);
          ctx.beginPath();
          ctx.moveTo(f0.sx, f0.sy);
          ctx.lineTo(f1.sx, f1.sy);
          ctx.lineTo(f2.sx, f2.sy);
          ctx.lineTo(f3.sx, f3.sy);
          ctx.closePath();
          ctx.strokeStyle = "rgba(148, 163, 184, 0.22)";
          ctx.lineWidth = 1;
          ctx.stroke();

          // Collect filled voxels and sort back-to-front (painter's algorithm)
          const data = voxelsRef.current;
          const activeY = sliceYRef.current;
          const filled: {
            x: number;
            y: number;
            z: number;
            colorIdx: number;
            depth: number;
          }[] = [];

          for (let y = 0; y < 8; y++) {
            for (let z = 0; z < 8; z++) {
              for (let x = 0; x < 8; x++) {
                const c = data[voxelIndex(x, y, z)];
                if (!c) continue;
                const center = project(x + 0.5, y + 0.5, z + 0.5);
                filled.push({ x, y, z, colorIdx: c, depth: center.depth });
              }
            }
          }

          filled.sort((a, b) => a.depth - b.depth);

          // Camera direction in model space (approx) to pick visible side faces
          const camX = -sinA;
          const camZ = cosA;

          const drawQuad = (
            p0: { sx: number; sy: number },
            p1: { sx: number; sy: number },
            p2: { sx: number; sy: number },
            p3: { sx: number; sy: number },
            fill: string,
            stroke?: string
          ) => {
            ctx.beginPath();
            ctx.moveTo(p0.sx, p0.sy);
            ctx.lineTo(p1.sx, p1.sy);
            ctx.lineTo(p2.sx, p2.sy);
            ctx.lineTo(p3.sx, p3.sy);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
            if (stroke) {
              ctx.strokeStyle = stroke;
              ctx.lineWidth = 0.6;
              ctx.stroke();
            }
          };

          for (let i = 0; i < filled.length; i++) {
            const { x, y, z, colorIdx } = filled[i];
            const hex = VOXEL_PALETTE[(colorIdx - 1) % VOXEL_PALETTE.length] ?? "#f59e0b";
            const isSlice = y === activeY;
            const outline = isSlice
              ? "rgba(255,255,255,0.28)"
              : "rgba(0,0,0,0.22)";

            const p000 = project(x, y, z);
            const p100 = project(x + 1, y, z);
            const p101 = project(x + 1, y, z + 1);
            const p001 = project(x, y, z + 1);
            const p010 = project(x, y + 1, z);
            const p110 = project(x + 1, y + 1, z);
            const p111 = project(x + 1, y + 1, z + 1);
            const p011 = project(x, y + 1, z + 1);

            // X-facing side
            if (camX >= 0) {
              drawQuad(p100, p101, p111, p110, shadeHex(hex, 0.78), outline);
            } else {
              drawQuad(p000, p001, p011, p010, shadeHex(hex, 0.78), outline);
            }

            // Z-facing side
            if (camZ >= 0) {
              drawQuad(p001, p101, p111, p011, shadeHex(hex, 0.62), outline);
            } else {
              drawQuad(p000, p100, p110, p010, shadeHex(hex, 0.62), outline);
            }

            // Top face (+Y)
            drawQuad(p010, p110, p111, p011, shadeHex(hex, 1.05), outline);
          }
        }
      }
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [voxelPainterOpen]);

  if (!voxelPainterOpen) return null;

  const paintCell = (x: number, z: number, colorVal: number) => {
    setVoxels((prev) => {
      const idx = voxelIndex(x, sliceY, z);
      const mirrorIdx = mirrorX ? voxelIndex(7 - x, sliceY, z) : idx;
      if (prev[idx] === colorVal && prev[mirrorIdx] === colorVal) {
        return prev;
      }
      const next = [...prev];
      next[idx] = colorVal;
      if (mirrorX) {
        next[mirrorIdx] = colorVal;
      }
      return next;
    });
  };

  const handleCellPointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    x: number,
    z: number
  ) => {
    e.preventDefault();
    const isErase = e.button === 2 || activeColorIdx === 0;
    dragModeRef.current = isErase ? "erase" : "paint";
    paintCell(x, z, isErase ? 0 : activeColorIdx);
  };

  const handleCellPointerEnter = (x: number, z: number) => {
    if (!dragModeRef.current) return;
    paintCell(x, z, dragModeRef.current === "erase" ? 0 : activeColorIdx);
  };

  const handleClearSlice = () => {
    setVoxels((prev) => {
      const next = [...prev];
      for (let z = 0; z < 8; z++) {
        for (let x = 0; x < 8; x++) {
          next[voxelIndex(x, sliceY, z)] = 0;
        }
      }
      return next;
    });
  };

  const handleResetDefault = () => {
    saveCustomSprite(target, null);
    setVoxels(buildStarterVoxels(target));
  };

  const handleSave = () => {
    const sprite: CustomVoxelSprite = {
      size: 8,
      palette: [...VOXEL_PALETTE],
      voxels: [...voxels],
    };
    saveCustomSprite(target, sprite);
    openVoxelPainter(false);
  };

  // Build rows from z = 7 (top) down to z = 0 (bottom)
  const rows = [7, 6, 5, 4, 3, 2, 1, 0];
  const cols = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Custom Voxel Painter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          openVoxelPainter(false);
        }
      }}
    >
      <div className="modal-card painter-card">
        <div className="modal-head">
          <div>
            <h2 className="modal-title">Voxel Painter (8×8×8)</h2>
            <p className="modal-desc" style={{ fontSize: 11.5 }}>
              Sculpt custom actor models layer by layer. Left-drag paints, right-click erases.
            </p>
          </div>
          <button
            id="painter-close-btn"
            type="button"
            className="hud-btn icon-only"
            title="Close Voxel Painter"
            aria-label="Close Voxel Painter"
            onClick={() => openVoxelPainter(false)}
          >
            <X size={16} />
          </button>
        </div>

        {/* Target selector row */}
        <div className="preset-pills" role="tablist" aria-label="Model target">
          {TARGETS.map((t) => {
            const isSelected = target === t.id;
            const hasCustom = Boolean(customSprites?.[t.id]);
            return (
              <button
                key={t.id}
                id={`painter-target-${t.id}`}
                type="button"
                role="tab"
                className="mini-pill"
                aria-selected={isSelected}
                style={
                  isSelected
                    ? {
                        background: "var(--accent-soft)",
                        borderColor: "rgba(14, 165, 233, 0.55)",
                        color: "#f0f9ff",
                      }
                    : undefined
                }
                onClick={() => setTarget(t.id)}
              >
                {t.label}
                {hasCustom ? " •" : ""}
              </button>
            );
          })}
        </div>

        <div className="painter-body">
          {/* Left: 8x8 Y-slice grid */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <div
              className="voxel-grid-8"
              onContextMenu={(e) => e.preventDefault()}
              aria-label={`Voxel slice layer ${sliceY + 1}`}
            >
              {rows.map((z) =>
                cols.map((x) => {
                  const val = voxels[voxelIndex(x, sliceY, z)];
                  const belowVal =
                    sliceY > 0 ? voxels[voxelIndex(x, sliceY - 1, z)] : 0;
                  const fillHex =
                    val > 0
                      ? VOXEL_PALETTE[(val - 1) % VOXEL_PALETTE.length]
                      : undefined;
                  const ghostHex =
                    !val && belowVal > 0
                      ? VOXEL_PALETTE[(belowVal - 1) % VOXEL_PALETTE.length]
                      : undefined;

                  return (
                    <button
                      key={`${x}-${z}`}
                      id={`painter-cell-${x}-${z}`}
                      type="button"
                      className="voxel-cell-btn"
                      aria-label={`Cell ${x}, ${z} on layer ${sliceY + 1}`}
                      style={
                        fillHex
                          ? {
                              background: fillHex,
                              borderColor: "rgba(255,255,255,0.3)",
                            }
                          : ghostHex
                          ? {
                              background: ghostHex,
                              opacity: 0.22,
                            }
                          : undefined
                      }
                      onPointerDown={(e) => handleCellPointerDown(e, x, z)}
                      onPointerEnter={() => handleCellPointerEnter(x, z)}
                    />
                  );
                })
              )}
            </div>

            <div className="action-row" style={{ justifyContent: "space-between", alignItems: "center" }}>
              <button
                id="painter-mirror-btn"
                type="button"
                className={`hud-btn${mirrorX ? " active" : " subtle-filled"}`}
                style={{ height: 30, fontSize: 11.5 }}
                aria-pressed={mirrorX}
                onClick={() => setMirrorX((v) => !v)}
              >
                <FlipHorizontal2 size={13} />
                X-Mirror: {mirrorX ? "ON" : "OFF"}
              </button>

              <button
                id="painter-clear-slice-btn"
                type="button"
                className="hud-btn subtle-filled"
                style={{ height: 30, fontSize: 11.5 }}
                onClick={handleClearSlice}
              >
                <Trash2 size={13} />
                Clear Slice
              </button>
            </div>
          </div>

          {/* Right sidebar: Live preview, Y-slice, palette, actions */}
          <div className="painter-sidebar">
            <div className="painter-preview-box">
              <canvas
                ref={previewCanvasRef}
                width={200}
                height={150}
                className="painter-preview-canvas"
                aria-label="Live rotating 3D voxel preview"
              />
            </div>

            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 4,
                }}
              >
                <span className="section-label" style={{ marginBottom: 0 }}>
                  Layer {sliceY + 1} / 8
                </span>
                <div style={{ display: "inline-flex", gap: 4 }}>
                  <button
                    id="painter-slice-prev-btn"
                    type="button"
                    className="hud-btn icon-only subtle-filled"
                    style={{ width: 24, height: 24 }}
                    disabled={sliceY <= 0}
                    aria-label="Previous layer"
                    onClick={() => setSliceY((s) => Math.max(0, s - 1))}
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <button
                    id="painter-slice-next-btn"
                    type="button"
                    className="hud-btn icon-only subtle-filled"
                    style={{ width: 24, height: 24 }}
                    disabled={sliceY >= 7}
                    aria-label="Next layer"
                    onClick={() => setSliceY((s) => Math.min(7, s + 1))}
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
              <input
                id="painter-slice-slider"
                type="range"
                min={0}
                max={7}
                step={1}
                value={sliceY}
                style={{ width: "100%", accentColor: "var(--accent)" }}
                aria-label="Y slice layer"
                onChange={(e) => setSliceY(Number(e.target.value))}
              />
            </div>

            <div>
              <div className="section-label">Palette</div>
              <div className="swatch-row">
                {VOXEL_PALETTE.map((hex, i) => {
                  const colorIdx = i + 1;
                  const isSelected = activeColorIdx === colorIdx;
                  return (
                    <button
                      key={hex}
                      id={`painter-swatch-${colorIdx}`}
                      type="button"
                      className={`swatch-btn${isSelected ? " active" : ""}`}
                      style={{ background: hex }}
                      title={`Color ${colorIdx}`}
                      aria-label={`Palette color ${colorIdx}`}
                      aria-pressed={isSelected}
                      onClick={() => setActiveColorIdx(colorIdx)}
                    />
                  );
                })}
                <button
                  id="painter-swatch-erase"
                  type="button"
                  className={`swatch-btn${activeColorIdx === 0 ? " active" : ""}`}
                  style={{
                    background: "rgba(239,68,68,0.16)",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#fca5a5",
                  }}
                  title="Erase voxel"
                  aria-label="Erase voxel"
                  aria-pressed={activeColorIdx === 0}
                  onClick={() => setActiveColorIdx(0)}
                >
                  <Eraser size={12} />
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
              <button
                id="painter-save-btn"
                type="button"
                className="hud-btn primary"
                style={{ width: "100%" }}
                onClick={handleSave}
              >
                <Save size={14} />
                Save Model
              </button>
              <button
                id="painter-reset-btn"
                type="button"
                className="hud-btn subtle-filled"
                style={{ width: "100%" }}
                onClick={handleResetDefault}
              >
                <RotateCcw size={13} />
                Reset Default
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
