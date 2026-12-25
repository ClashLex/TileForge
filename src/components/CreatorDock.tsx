"use client";

import React, { useEffect, useState } from "react";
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
import { ENTITY_CATALOG, TILE_CATALOG } from "@/engine/catalog";
import type { EditorTool, EntityArchetype, TileType } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

export function TileVoxelIcon({
  id,
  size = 22,
}: {
  id: TileType;
  size?: number;
}) {
  switch (id) {
    case "stone":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#475569" />
          <rect x="3" y="4" width="18" height="5" rx="2" fill="#94a3b8" />
          <path
            d="M3 12.5h18M11 9v3.5M7 12.5v4.5M15.5 12.5v8.5"
            stroke="#293548"
            strokeWidth="1.2"
          />
          <rect
            x="3"
            y="4"
            width="18"
            height="17"
            rx="2.5"
            fill="none"
            stroke="rgba(255,255,255,0.2)"
            strokeWidth="0.9"
          />
        </svg>
      );
    case "grass":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="5" width="18" height="16" rx="2.5" fill="#1e3a2f" />
          <path
            d="M3 6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5V10l-3 1.4-2.8-1.2L12 11.8 8.8 10 6 11.4 3 10V6.5z"
            fill="#10b981"
          />
          <path d="M5.5 4h13a2 2 0 0 1 2 1.6H3.5A2 2 0 0 1 5.5 4z" fill="#6ee7b7" />
          <rect x="6" y="15" width="3" height="2" rx="0.5" fill="#13261f" />
          <rect x="14" y="16" width="4" height="2" rx="0.5" fill="#13261f" />
        </svg>
      );
    case "ice":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#0284c7" />
          <rect x="3" y="4" width="18" height="5" rx="2" fill="#7dd3fc" />
          <path d="M6 11l4.5-4.5M8.5 17l8-8M14 18.5l4-4" stroke="#e0f2fe" strokeWidth="1.5" strokeLinecap="round" opacity="0.85" />
          <rect
            x="3"
            y="4"
            width="18"
            height="17"
            rx="2.5"
            fill="none"
            stroke="#bae6fd"
            strokeWidth="0.9"
            opacity="0.7"
          />
        </svg>
      );
    case "oneway":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="7" width="20" height="5.5" rx="1.5" fill="#92633d" />
          <rect x="2" y="7" width="20" height="2.4" rx="1" fill="#d9b382" />
          <path d="M8 12.5v3M16 12.5v3" stroke="#634227" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M12 19v-4m0 0l-2.2 2.2M12 15l2.2 2.2" stroke="#cbd5e1" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
        </svg>
      );
    case "crumble":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#6b5548" />
          <rect x="3" y="4" width="18" height="4.5" rx="2" fill="#d6b28f" />
          <path
            d="M11.5 4l-1.5 5 3.5 3-2 4.5 1 4.5M10 9L5.5 12M13.5 12l4.5 1.5"
            stroke="#2a1f19"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </svg>
      );
    case "bounce":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="15" width="16" height="6" rx="1.5" fill="#334155" />
          <path d="M7 15l10-3-10-2.5L17 7" stroke="#94a3b8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <rect x="3" y="4.5" width="18" height="4.5" rx="2" fill="#f59e0b" />
          <rect x="5" y="5.2" width="14" height="1.5" rx="0.7" fill="#fde68a" />
        </svg>
      );
    case "crate":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2" fill="#92400e" />
          <rect x="5.5" y="6.5" width="13" height="12" fill="#b45309" />
          <path d="M5.5 6.5l13 12M18.5 6.5l-13 12" stroke="#78350f" strokeWidth="2" />
          <rect
            x="3.5"
            y="4.5"
            width="17"
            height="16"
            rx="1.8"
            fill="none"
            stroke="#fbbf24"
            strokeWidth="1.5"
          />
        </svg>
      );
    case "lava":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="7" width="18" height="14" rx="2" fill="#991b1b" />
          <path
            d="M3 10.5c2-2 4-2 6 0s4 2 6 0 4-2 6 0V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8.5z"
            fill="#dc2626"
          />
          <path
            d="M3 11.5c2-1.8 4-1.8 6 0s4 1.8 6 0 4-1.8 6 0"
            stroke="#fbbf24"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
          <circle cx="8" cy="16" r="1.4" fill="#fde047" />
          <circle cx="15.5" cy="15.5" r="1.1" fill="#fb923c" />
        </svg>
      );
    case "coin":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <polygon points="12,3 20,10.5 12,21 4,10.5" fill="#f59e0b" />
          <polygon points="12,3 20,10.5 12,10.5" fill="#fde68a" />
          <polygon points="12,3 4,10.5 12,10.5" fill="#fbbf24" />
          <polygon points="12,21 4,10.5 12,12.2" fill="#b45309" />
          <polygon points="12,21 20,10.5 12,12.2" fill="#d97706" />
        </svg>
      );
    case "portal":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="3" width="16" height="18" rx="8" fill="#0f766e" />
          <rect x="6.5" y="5.5" width="11" height="13" rx="5.5" fill="#2dd4bf" />
          <rect x="9" y="8" width="6" height="8" rx="3" fill="#ccfbf1" />
        </svg>
      );
    case "spawn":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="18.5" width="16" height="2.8" rx="1" fill="#475569" />
          <rect x="7" y="4" width="2.2" height="15" rx="1" fill="#e2e8f0" />
          <path d="M9.2 4.5h9.5l-2.6 3.5 2.6 3.5H9.2z" fill="#2dd4bf" />
          <path d="M9.2 4.5h5v7h-5z" fill="#99f6e4" opacity="0.45" />
        </svg>
      );
    case "pillar":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="3" width="14" height="3.2" rx="1" fill="#64748b" />
          <rect x="7" y="6.2" width="10" height="11.6" fill="#334155" />
          <path d="M10 6.5v11M14 6.5v11" stroke="#475569" strokeWidth="1.2" />
          <rect x="5" y="17.8" width="14" height="3.2" rx="1" fill="#64748b" />
        </svg>
      );
    case "torch":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="10.2" y="11" width="3.6" height="9.5" rx="1" fill="#57534e" />
          <rect x="8.5" y="10.5" width="7" height="2.6" rx="0.8" fill="#78716c" />
          <path
            d="M12 3c2.8 2.4 4.2 4.5 4.2 6.2a4.2 4.2 0 1 1-8.4 0c0-1.7 1.4-3.8 4.2-6.2z"
            fill="#f97316"
          />
          <path
            d="M12 5.6c1.5 1.4 2.2 2.7 2.2 3.8a2.2 2.2 0 1 1-4.4 0c0-1.1.7-2.4 2.2-3.8z"
            fill="#fde047"
          />
        </svg>
      );
    case "switch_onoff":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#1e293b" />
          <path d="M5.5 4h6.5v17H5.5A2.5 2.5 0 0 1 3 18.5v-12A2.5 2.5 0 0 1 5.5 4z" fill="#dc2626" />
          <path d="M12 4h6.5A2.5 2.5 0 0 1 21 6.5v12a2.5 2.5 0 0 1-2.5 2.5H12V4z" fill="#0284c7" />
          <circle cx="7.5" cy="12.5" r="2.2" fill="#fee2e2" />
          <rect x="15.4" y="10.2" width="2.2" height="4.6" rx="1" fill="#e0f2fe" />
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
        </svg>
      );
    case "phase_red":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#dc2626" />
          <rect x="6" y="7" width="12" height="11" rx="1.5" fill="#991b1b" stroke="#fca5a5" strokeWidth="1.2" strokeDasharray="3 2" />
          <circle cx="12" cy="12.5" r="2.2" fill="#fecaca" />
        </svg>
      );
    case "phase_blue":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="4" width="18" height="17" rx="2.5" fill="#0284c7" />
          <rect x="6" y="7" width="12" height="11" rx="1.5" fill="#075985" stroke="#7dd3fc" strokeWidth="1.2" strokeDasharray="3 2" />
          <rect x="10" y="10.5" width="4" height="4" rx="0.8" fill="#e0f2fe" />
        </svg>
      );
    case "spike":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="18" width="19" height="3" rx="1" fill="#334155" />
          <polygon points="3.5,18 6.5,6.5 9.5,18" fill="#cbd5e1" />
          <polygon points="9,18 12,5 15,18" fill="#e2e8f0" />
          <polygon points="14.5,18 17.5,6.5 20.5,18" fill="#cbd5e1" />
          <polygon points="11.1,8.8 12,5 12.9,8.8" fill="#f87171" />
          <polygon points="5.7,9.8 6.5,6.5 7.3,9.8" fill="#f87171" />
          <polygon points="16.7,9.8 17.5,6.5 18.3,9.8" fill="#f87171" />
        </svg>
      );
    case "conveyor_r":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="6.5" width="19" height="12" rx="4" fill="#334155" stroke="#64748b" strokeWidth="1.2" />
          <path d="M7.5 9.5l3 3-3 3M13 9.5l3 3-3 3" stroke="#f59e0b" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="6" cy="12.5" r="1.3" fill="#94a3b8" />
          <circle cx="18" cy="12.5" r="1.3" fill="#94a3b8" />
        </svg>
      );
    case "conveyor_l":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="6.5" width="19" height="12" rx="4" fill="#334155" stroke="#64748b" strokeWidth="1.2" />
          <path d="M16.5 9.5l-3 3 3 3M11 9.5l-3 3 3 3" stroke="#2dd4bf" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none" />
          <circle cx="6" cy="12.5" r="1.3" fill="#94a3b8" />
          <circle cx="18" cy="12.5" r="1.3" fill="#94a3b8" />
        </svg>
      );
    case "rail":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="10.2" width="20" height="3.6" rx="1.2" fill="#94a3b8" />
          <rect x="2" y="10.2" width="20" height="1.4" rx="0.7" fill="#e2e8f0" />
          <rect x="5" y="8" width="2.4" height="8" rx="0.8" fill="#475569" />
          <rect x="10.8" y="8" width="2.4" height="8" rx="0.8" fill="#475569" />
          <rect x="16.6" y="8" width="2.4" height="8" rx="0.8" fill="#475569" />
          <circle cx="6.2" cy="12" r="0.9" fill="#38bdf8" />
          <circle cx="17.8" cy="12" r="0.9" fill="#38bdf8" />
        </svg>
      );
    case "plate":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3" y="17" width="18" height="4" rx="1.2" fill="#475569" />
          <rect x="5" y="13.5" width="14" height="3.8" rx="1.2" fill="#2dd4bf" />
          <rect x="7" y="14.2" width="10" height="1.3" rx="0.6" fill="#ccfbf1" />
          <path d="M12 5.5v5.5m0 0l-2.6-2.4M12 11l2.6-2.4" stroke="#94a3b8" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </svg>
      );
    case "checkpoint":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="18.5" width="14" height="2.6" rx="1" fill="#334155" />
          <rect x="10.8" y="7" width="2.4" height="12" rx="1" fill="#cbd5e1" />
          <polygon points="12,3 17,8 12,13 7,8" fill="#10b981" />
          <polygon points="12,5 14.8,8 12,11 9.2,8" fill="#a7f3d0" />
        </svg>
      );
    case "key":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="8" cy="12" r="4.5" fill="none" stroke="#fbbf24" strokeWidth="2.6" />
          <circle cx="8" cy="12" r="1.4" fill="#fde68a" />
          <path d="M12.2 12h8.3M17 12v3.2M20 12v2.4" stroke="#f59e0b" strokeWidth="2.4" strokeLinecap="round" />
        </svg>
      );
    case "lock_door":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17.5" rx="2.2" fill="#92400e" stroke="#fbbf24" strokeWidth="1.5" />
          <rect x="6" y="6" width="12" height="12.5" rx="1.2" fill="#78350f" />
          <circle cx="12" cy="11" r="2.2" fill="#fde047" />
          <path d="M11.1 12.6h1.8l.6 3.4h-3z" fill="#fde047" />
        </svg>
      );
    case "power_boots":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 5h6v8.5l5 1.8a2 2 0 0 1 1.3 1.9V19H6.5V5.5A.5.5 0 0 1 7 5z" fill="#0284c7" />
          <rect x="6.5" y="17.2" width="12.8" height="2.6" rx="1" fill="#38bdf8" />
          <path d="M4 9.5l3-1.5v3.5l-3 1.5z" fill="#bae6fd" />
          <path d="M8.5 8h3.5M8.5 11h3.5" stroke="#e0f2fe" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case "power_shield":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l7.5 3v5.5c0 4.8-3.1 8.4-7.5 9.8-4.4-1.4-7.5-5-7.5-9.8V6L12 3z" fill="#059669" stroke="#6ee7b7" strokeWidth="1.4" />
          <path d="M12 5.6l5 2v3.9c0 3.4-2.1 6-5 7.1V5.6z" fill="#34d399" opacity="0.45" />
        </svg>
      );
    case "empty":
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect
            x="4"
            y="4"
            width="16"
            height="16"
            rx="3"
            fill="rgba(239,68,68,0.14)"
            stroke="#ef4444"
            strokeWidth="1.6"
            strokeDasharray="3 2"
          />
          <path
            d="M8.5 8.5l7 7M15.5 8.5l-7 7"
            stroke="#fca5a5"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function EntityVoxelIcon({
  archetype,
  color,
  size = 22,
}: {
  archetype: EntityArchetype;
  color: string;
  size?: number;
}) {
  switch (archetype) {
    case "slime":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M4 15.5C4 9.8 7.5 6.5 12 6.5s8 3.3 8 9v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2z"
            fill={color}
          />
          <rect x="7" y="8.8" width="4" height="2" rx="1" fill="rgba(255,255,255,0.45)" />
          <rect x="7.8" y="13" width="2.4" height="3.2" rx="0.8" fill="#0b111b" />
          <rect x="13.8" y="13" width="2.4" height="3.2" rx="0.8" fill="#0b111b" />
        </svg>
      );
    case "drone":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="10.5" width="3.5" height="3.5" rx="1" fill="#64748b" />
          <rect x="18" y="10.5" width="3.5" height="3.5" rx="1" fill="#64748b" />
          <rect x="5.5" y="6.5" width="13" height="11" rx="2.5" fill={color} />
          <rect x="7.5" y="9.5" width="9" height="4.2" rx="1.2" fill="#0f172a" />
          <circle cx="12" cy="11.6" r="1.6" fill="#fef08a" />
          <path d="M12 6.5V4" stroke="#cbd5e1" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "bat":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M2 10l5-1 2 4H6L2 10zM22 10l-5-1-2 4h3l4-3z"
            fill={color}
            opacity="0.85"
          />
          <polygon points="8,8.5 9.5,5 11.2,8" fill={color} />
          <polygon points="16,8.5 14.5,5 12.8,8" fill={color} />
          <rect x="7.5" y="8" width="9" height="8" rx="2.5" fill={color} />
          <rect x="9.3" y="11" width="1.8" height="2" rx="0.5" fill="#0b111b" />
          <rect x="12.9" y="11" width="1.8" height="2" rx="0.5" fill="#0b111b" />
        </svg>
      );
    case "golem":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2.5" y="7" width="3.8" height="11" rx="1.2" fill={color} opacity="0.85" />
          <rect x="17.7" y="7" width="3.8" height="11" rx="1.2" fill={color} opacity="0.85" />
          <rect x="6" y="4.5" width="12" height="15" rx="2" fill={color} />
          <rect x="7.5" y="8" width="9" height="3" rx="0.8" fill="#1f1215" />
          <rect x="8.8" y="8.8" width="2.2" height="1.4" rx="0.4" fill="#fde047" />
          <rect x="13" y="8.8" width="2.2" height="1.4" rx="0.4" fill="#fde047" />
          <rect x="9.5" y="13.5" width="5" height="3" rx="0.8" fill="#7f1d1d" />
        </svg>
      );
    case "companion":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <rect x="5" y="5.5" width="14" height="13" rx="3" fill={color} />
          <rect x="10.4" y="8" width="3.2" height="8" rx="0.8" fill="#ecfdf5" />
          <rect x="8" y="10.4" width="8" height="3.2" rx="0.8" fill="#ecfdf5" />
        </svg>
      );
    case "crystal":
    default:
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
          <ellipse
            cx="12"
            cy="12.5"
            rx="9"
            ry="3.6"
            transform="rotate(-18 12 12.5)"
            fill="none"
            stroke="rgba(255,255,255,0.45)"
            strokeWidth="1.2"
          />
          <polygon points="12,3.5 18,12 12,20.5 6,12" fill={color} />
          <polygon points="12,3.5 18,12 12,12" fill="#fef3c7" opacity="0.7" />
        </svg>
      );
  }
}

const TOOL_BUTTONS: {
  id: EditorTool;
  domId: string;
  label: string;
  shortcut: string;
  Icon: React.ComponentType<{ size?: number }>;
}[] = [
  { id: "brush", domId: "tool-brush-btn", label: "Brush", shortcut: "B", Icon: Paintbrush },
  { id: "eraser", domId: "tool-eraser-btn", label: "Eraser", shortcut: "E", Icon: Eraser },
  { id: "rect", domId: "tool-rect-btn", label: "Rect", shortcut: "R", Icon: Square },
  { id: "line", domId: "tool-line-btn", label: "Line", shortcut: "L", Icon: Slash },
  { id: "fill", domId: "tool-fill-btn", label: "Fill", shortcut: "G", Icon: PaintBucket },
  { id: "eyedropper", domId: "tool-eyedropper-btn", label: "Pick", shortcut: "I", Icon: Pipette },
  { id: "select", domId: "tool-select-btn", label: "Select / Inspect", shortcut: "V", Icon: MousePointer2 },
  { id: "wire", domId: "tool-wire-btn", label: "Wire Contraptions", shortcut: "W", Icon: Cable },
];

const BLOCK_ITEMS = TILE_CATALOG.filter((item) => item.category !== "gizmos");
const GIZMO_ITEMS = TILE_CATALOG.filter((item) => item.category === "gizmos");

export default function CreatorDock() {
  const mode = useEditorStore((s) => s.mode);
  const activeLayer = useEditorStore((s) => s.activeLayer);
  const activeTool = useEditorStore((s) => s.activeTool);
  const activeTile = useEditorStore((s) => s.activeTile);
  const activeEntity = useEditorStore((s) => s.activeEntity);
  const brushSize = useEditorStore((s) => s.brushSize);
  const hoverCell = useEditorStore((s) => s.hoverCell);
  const wireDraftFrom = useEditorStore((s) => s.wireDraftFrom);
  const setActiveTool = useEditorStore((s) => s.setActiveTool);
  const setBrushSize = useEditorStore((s) => s.setBrushSize);
  const selectTile = useEditorStore((s) => s.selectTile);
  const selectEntity = useEditorStore((s) => s.selectEntity);

  const [tab, setTab] = useState<"blocks" | "gizmos" | "entities">("blocks");

  useEffect(() => {
    if (activeTool === "entity") {
      setTab("entities");
    }
  }, [activeTool]);

  useEffect(() => {
    if (
      activeTool === "entity" ||
      activeTool === "select" ||
      activeTool === "wire" ||
      activeTile === "empty"
    ) {
      return;
    }
    const item = TILE_CATALOG.find((t) => t.id === activeTile);
    if (!item) return;
    setTab(item.category === "gizmos" ? "gizmos" : "blocks");
  }, [activeTile, activeTool]);

  if (mode === "play") return null;

  const toolLabel =
    activeTool === "entity"
      ? "Entity"
      : TOOL_BUTTONS.find((t) => t.id === activeTool)?.label ?? "Brush";
  const currentTileItem = TILE_CATALOG.find((t) => t.id === activeTile);
  const currentEntityItem = ENTITY_CATALOG.find((e) => e.archetype === activeEntity);
  const activeSelectionLabel =
    activeTool === "entity"
      ? currentEntityItem?.label ?? activeEntity
      : activeTool === "eraser"
      ? "Erase"
      : currentTileItem?.label ?? activeTile;

  const activeTileItems = tab === "gizmos" ? GIZMO_ITEMS : BLOCK_ITEMS;

  return (
    <div className="dock-wrap">
      <div className="dock-readout">
        {activeTool === "wire" ? (
          <>
            <strong>Wire Mode</strong> ·{" "}
            {wireDraftFrom
              ? `From (${wireDraftFrom.x}, ${wireDraftFrom.y}) → Click target (Gate/Phase)`
              : "Click sensor (Plate/Switch) then target (Gate/Phase)"}{" "}
            · Right-click to clear wire
          </>
        ) : activeTool === "select" ? (
          <>
            <strong>Select Mode</strong> · Click any actor to edit rules &amp; boss settings
          </>
        ) : (
          <>
            <strong>{toolLabel}</strong> · {activeSelectionLabel} ·{" "}
            <strong>{activeLayer.toUpperCase()}</strong> ·{" "}
            {hoverCell ? `cell ${hoverCell.x}, ${hoverCell.y}` : "L-Drag Paint"} ·{" "}
            R-Drag Erase · Space Pan · Hold Q Wheel · Tab Play
          </>
        )}
      </div>

      <div className="creator-dock float-bar" role="toolbar" aria-label="Creator dock">
        <div className="dock-tools-row">
          {TOOL_BUTTONS.map(({ id, domId, label, shortcut, Icon }) => (
            <button
              key={id}
              id={domId}
              type="button"
              className={`tool-icon-btn${activeTool === id ? " active" : ""}`}
              title={`${label} (${shortcut})`}
              aria-label={label}
              aria-pressed={activeTool === id}
              onClick={() => {
                setActiveTool(id);
                if (
                  id !== "entity" &&
                  id !== "eraser" &&
                  id !== "eyedropper" &&
                  id !== "select" &&
                  id !== "wire" &&
                  tab === "entities"
                ) {
                  setTab("blocks");
                }
              }}
            >
              <Icon size={16} />
            </button>
          ))}

          <div className="seg-group" aria-label="Brush size">
            <button
              id="brush-1-btn"
              type="button"
              className={`seg-btn${brushSize === 1 ? " active" : ""}`}
              title="1x1 brush size"
              aria-pressed={brushSize === 1}
              onClick={() => setBrushSize(1)}
            >
              1x
            </button>
            <button
              id="brush-2-btn"
              type="button"
              className={`seg-btn${brushSize === 2 ? " active" : ""}`}
              title="2x2 brush size"
              aria-pressed={brushSize === 2}
              onClick={() => setBrushSize(2)}
            >
              2x
            </button>
          </div>
        </div>

        <div className="divider-v" />

        <div className="seg-group" role="tablist" aria-label="Palette category">
          <button
            id="cat-blocks-btn"
            type="button"
            role="tab"
            className={`seg-btn${tab === "blocks" ? " active" : ""}`}
            aria-selected={tab === "blocks"}
            onClick={() => setTab("blocks")}
          >
            Blocks
          </button>
          <button
            id="cat-gizmos-btn"
            type="button"
            role="tab"
            className={`seg-btn${tab === "gizmos" ? " active" : ""}`}
            aria-selected={tab === "gizmos"}
            onClick={() => setTab("gizmos")}
          >
            Gizmos
          </button>
          <button
            id="cat-entities-btn"
            type="button"
            role="tab"
            className={`seg-btn${tab === "entities" ? " active" : ""}`}
            aria-selected={tab === "entities"}
            onClick={() => setTab("entities")}
          >
            Entities
          </button>
        </div>

        <div className="divider-v" />

        <div
          className="palette-row"
          role="group"
          aria-label={
            tab === "blocks" ? "Blocks" : tab === "gizmos" ? "Gizmos" : "Entities"
          }
        >
          {tab !== "entities"
            ? activeTileItems.map((item) => {
                const isSelected =
                  activeTool !== "entity" &&
                  activeTool !== "select" &&
                  activeTool !== "wire" &&
                  (item.id === "empty"
                    ? activeTool === "eraser" || activeTile === "empty"
                    : activeTool !== "eraser" && activeTile === item.id);
                return (
                  <button
                    key={item.id}
                    id={`tile-slot-${item.id}`}
                    type="button"
                    className={`slot-btn${isSelected ? " active" : ""}`}
                    title={`${item.label}${item.key ? ` (${item.key})` : ""} — ${item.description}`}
                    aria-label={item.label}
                    aria-pressed={isSelected}
                    onClick={() => selectTile(item.id)}
                  >
                    {item.key ? <span className="slot-key">{item.key}</span> : null}
                    <TileVoxelIcon id={item.id} size={22} />
                    <span className="slot-label">{item.shortLabel}</span>
                  </button>
                );
              })
            : ENTITY_CATALOG.map((ent) => {
                const isSelected =
                  activeTool === "entity" && activeEntity === ent.archetype;
                return (
                  <button
                    key={ent.archetype}
                    id={`entity-slot-${ent.archetype}`}
                    type="button"
                    className={`slot-btn${isSelected ? " active" : ""}`}
                    title={`${ent.label} — ${ent.description}`}
                    aria-label={ent.label}
                    aria-pressed={isSelected}
                    onClick={() => selectEntity(ent.archetype)}
                  >
                    <EntityVoxelIcon
                      archetype={ent.archetype}
                      color={ent.color}
                      size={22}
                    />
                    <span className="slot-label">{ent.label}</span>
                  </button>
                );
              })}
        </div>
      </div>
    </div>
  );
}
