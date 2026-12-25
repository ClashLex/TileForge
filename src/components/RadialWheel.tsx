"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { TileVoxelIcon } from "@/components/CreatorDock";
import { TILE_CATALOG } from "@/engine/catalog";
import type { TileType } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

const WHEEL_TILES: TileType[] = [
  "stone",
  "grass",
  "ice",
  "oneway",
  "crumble",
  "bounce",
  "crate",
  "empty",
];

const SIZE = 224;
const CENTER = SIZE / 2;
const OUTER_R = 104;
const INNER_R = 28;
const DEADZONE_R = 24;
const SLICE_RAD = (Math.PI * 2) / WHEEL_TILES.length;
const START_ANGLE = -Math.PI / 2 - SLICE_RAD / 2;

function describeWedgePath(index: number): string {
  const a0 = START_ANGLE + index * SLICE_RAD;
  const a1 = a0 + SLICE_RAD;
  const x0o = CENTER + OUTER_R * Math.cos(a0);
  const y0o = CENTER + OUTER_R * Math.sin(a0);
  const x1o = CENTER + OUTER_R * Math.cos(a1);
  const y1o = CENTER + OUTER_R * Math.sin(a1);
  const x1i = CENTER + INNER_R * Math.cos(a1);
  const y1i = CENTER + INNER_R * Math.sin(a1);
  const x0i = CENTER + INNER_R * Math.cos(a0);
  const y0i = CENTER + INNER_R * Math.sin(a0);

  return [
    `M ${x0o.toFixed(2)} ${y0o.toFixed(2)}`,
    `A ${OUTER_R} ${OUTER_R} 0 0 1 ${x1o.toFixed(2)} ${y1o.toFixed(2)}`,
    `L ${x1i.toFixed(2)} ${y1i.toFixed(2)}`,
    `A ${INNER_R} ${INNER_R} 0 0 0 ${x0i.toFixed(2)} ${y0i.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function hitTestWedge(clientX: number, clientY: number, originX: number, originY: number): number {
  const dx = clientX - originX;
  const dy = clientY - originY;
  if (Math.hypot(dx, dy) < DEADZONE_R) {
    return -1;
  }
  const angle = Math.atan2(dy, dx);
  let normalized = angle - START_ANGLE;
  while (normalized < 0) normalized += Math.PI * 2;
  while (normalized >= Math.PI * 2) normalized -= Math.PI * 2;
  return Math.floor(normalized / SLICE_RAD) % WHEEL_TILES.length;
}

export default function RadialWheel() {
  const radialOpen = useEditorStore((s) => s.radialOpen);
  const radialPos = useEditorStore((s) => s.radialPos);
  const selectTile = useEditorStore((s) => s.selectTile);
  const setRadialState = useEditorStore((s) => s.setRadialState);

  const [hoveredIdx, setHoveredIdx] = useState<number>(-1);
  const hoveredRef = useRef<number>(-1);
  const committedRef = useRef(false);

  const centerPos = useMemo(() => {
    if (typeof window === "undefined") {
      return { x: radialPos.x, y: radialPos.y };
    }
    const pad = CENTER + 12;
    return {
      x: Math.max(pad, Math.min(window.innerWidth - pad, radialPos.x)),
      y: Math.max(pad, Math.min(window.innerHeight - pad, radialPos.y)),
    };
  }, [radialPos.x, radialPos.y]);

  useEffect(() => {
    if (!radialOpen) {
      setHoveredIdx(-1);
      hoveredRef.current = -1;
      committedRef.current = false;
      return;
    }

    const onMove = (e: PointerEvent) => {
      const idx = hitTestWedge(e.clientX, e.clientY, centerPos.x, centerPos.y);
      hoveredRef.current = idx;
      setHoveredIdx(idx);
    };

    const commitAndClose = (clientX?: number, clientY?: number) => {
      if (committedRef.current) return;
      committedRef.current = true;
      const idx =
        typeof clientX === "number" && typeof clientY === "number"
          ? hitTestWedge(clientX, clientY, centerPos.x, centerPos.y)
          : hoveredRef.current;
      if (idx >= 0 && idx < WHEEL_TILES.length) {
        selectTile(WHEEL_TILES[idx]);
      }
      setRadialState(false);
    };

    const onPointerUp = (e: PointerEvent) => {
      commitAndClose(e.clientX, e.clientY);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        committedRef.current = true;
        setRadialState(false);
      }
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [radialOpen, centerPos.x, centerPos.y, selectTile, setRadialState]);

  if (!radialOpen) return null;

  const activeItem =
    hoveredIdx >= 0
      ? TILE_CATALOG.find((t) => t.id === WHEEL_TILES[hoveredIdx])
      : null;

  return (
    <div
      id="radial-wheel-overlay"
      className="radial-overlay"
      role="menu"
      aria-label="Quick block wheel"
      onPointerMove={(e) => {
        const idx = hitTestWedge(e.clientX, e.clientY, centerPos.x, centerPos.y);
        hoveredRef.current = idx;
        setHoveredIdx(idx);
      }}
      onClick={(e) => {
        if (committedRef.current) return;
        committedRef.current = true;
        const idx = hitTestWedge(e.clientX, e.clientY, centerPos.x, centerPos.y);
        if (idx >= 0 && idx < WHEEL_TILES.length) {
          selectTile(WHEEL_TILES[idx]);
        }
        setRadialState(false);
      }}
    >
      <div
        className="radial-wheel"
        style={{ left: centerPos.x, top: centerPos.y }}
      >
        <svg width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden="true">
          {WHEEL_TILES.map((tileId, idx) => {
            const isHovered = hoveredIdx === idx;
            const isErase = tileId === "empty";
            return (
              <path
                key={tileId}
                d={describeWedgePath(idx)}
                fill={
                  isHovered
                    ? isErase
                      ? "rgba(239, 68, 68, 0.34)"
                      : "rgba(14, 165, 233, 0.34)"
                    : "rgba(13, 19, 29, 0.9)"
                }
                stroke={
                  isHovered
                    ? isErase
                      ? "#f87171"
                      : "#38bdf8"
                    : "rgba(255, 255, 255, 0.14)"
                }
                strokeWidth={isHovered ? 1.8 : 1}
              />
            );
          })}
          <circle
            cx={CENTER}
            cy={CENTER}
            r={DEADZONE_R}
            fill="rgba(11, 17, 27, 0.95)"
            stroke="rgba(255, 255, 255, 0.16)"
            strokeWidth="1"
          />
        </svg>

        {WHEEL_TILES.map((tileId, idx) => {
          const mid = START_ANGLE + idx * SLICE_RAD + SLICE_RAD / 2;
          const r = (INNER_R + OUTER_R) / 2;
          const lx = CENTER + r * Math.cos(mid);
          const ly = CENTER + r * Math.sin(mid);
          const meta = TILE_CATALOG.find((t) => t.id === tileId);
          return (
            <div
              key={tileId}
              style={{
                position: "absolute",
                left: lx,
                top: ly,
                transform: "translate(-50%, -50%)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 2,
                pointerEvents: "none",
              }}
            >
              <TileVoxelIcon id={tileId} size={20} />
              <span
                style={{
                  fontSize: 9,
                  fontWeight: 700,
                  color: hoveredIdx === idx ? "#f8fafc" : "#cbd5e1",
                  letterSpacing: "0.02em",
                  lineHeight: 1,
                }}
              >
                {meta?.shortLabel ?? tileId}
              </span>
            </div>
          );
        })}

        <div
          style={{
            position: "absolute",
            left: CENTER,
            top: CENTER,
            transform: "translate(-50%, -50%)",
            fontSize: 8.5,
            fontWeight: 700,
            letterSpacing: "0.06em",
            textTransform: "uppercase",
            color: activeItem ? "var(--text)" : "var(--text-muted)",
            fontFamily: 'var(--font-mono), "JetBrains Mono", monospace',
            pointerEvents: "none",
            textAlign: "center",
            width: 44,
            lineHeight: 1.15,
          }}
        >
          {activeItem ? activeItem.shortLabel : "CANCEL"}
        </div>
      </div>
    </div>
  );
}
