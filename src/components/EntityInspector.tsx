"use client";

import React from "react";
import {
  Crown,
  Eye,
  EyeOff,
  Palette,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { EntityVoxelIcon } from "@/components/CreatorDock";
import {
  BEHAVIOR_PRESETS,
  VOXEL_PALETTE,
  cloneBehaviors,
  getEntitySpec,
} from "@/engine/catalog";
import type {
  BehaviorAction,
  BehaviorRule,
  BehaviorTrigger,
  EntityDrop,
} from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

const TRIGGER_OPTIONS: { value: BehaviorTrigger; label: string }[] = [
  { value: "always", label: "Always" },
  { value: "player_near", label: "Player Near" },
  { value: "every_2s", label: "Every 2s" },
  { value: "on_touch_player", label: "On Touch Player" },
];

const ACTION_OPTIONS: { value: BehaviorAction; label: string }[] = [
  { value: "patrol", label: "Patrol" },
  { value: "chase", label: "Chase" },
  { value: "flee", label: "Flee" },
  { value: "jump", label: "Jump" },
  { value: "orbit", label: "Orbit" },
  { value: "shoot", label: "Shoot" },
  { value: "damage_player", label: "Damage Player" },
  { value: "heal_player", label: "Heal Player" },
  { value: "burst_fx", label: "Burst FX" },
  { value: "play_chime", label: "Play Chime" },
];

const DROP_OPTIONS: { value: EntityDrop; label: string }[] = [
  { value: "none", label: "None" },
  { value: "coin", label: "Gem" },
  { value: "key", label: "Golden Key" },
  { value: "heart", label: "Heart" },
];

export default function EntityInspector() {
  const mode = useEditorStore((s) => s.mode);
  const selectedEntityId = useEditorStore((s) => s.selectedEntityId);
  const entities = useEditorStore((s) => s.level.entities);
  const selectPlacedEntity = useEditorStore((s) => s.selectPlacedEntity);
  const updatePlacedEntity = useEditorStore((s) => s.updatePlacedEntity);
  const deletePlacedEntity = useEditorStore((s) => s.deletePlacedEntity);
  const openVoxelPainter = useEditorStore((s) => s.openVoxelPainter);

  if (mode !== "build" || !selectedEntityId) return null;

  const entity = entities.find((e) => e.id === selectedEntityId);
  if (!entity) return null;

  const spec = getEntitySpec(entity.archetype);
  const swatches = VOXEL_PALETTE.slice(0, 8);

  const handleToggleBoss = () => {
    const nextBoss = !entity.isBoss;
    const nextHp = nextBoss ? Math.max(6, entity.hp) : entity.hp;
    updatePlacedEntity(
      entity.id,
      { isBoss: nextBoss, hp: nextHp },
      nextBoss ? "Promote to boss" : "Demote boss"
    );
  };

  const handleUpdateRule = (index: number, patch: Partial<BehaviorRule>) => {
    const nextRules = entity.behaviors.map((rule, i) =>
      i === index ? { ...rule, ...patch } : rule
    );
    updatePlacedEntity(entity.id, { behaviors: nextRules }, "Update rule");
  };

  const handleDeleteRule = (index: number) => {
    const nextRules = entity.behaviors.filter((_, i) => i !== index);
    updatePlacedEntity(entity.id, { behaviors: nextRules }, "Remove rule");
  };

  const handleAddRule = () => {
    const nextRules: BehaviorRule[] = [
      ...entity.behaviors,
      { trigger: "always", action: "patrol", param: 1, enabled: true },
    ];
    updatePlacedEntity(entity.id, { behaviors: nextRules }, "Add rule");
  };

  return (
    <aside
      id="entity-inspector"
      className="inspector-panel float-bar"
      aria-label="Entity inspector"
    >
      <div className="inspector-head">
        <div className="inspector-title">
          <EntityVoxelIcon
            archetype={entity.archetype}
            color={entity.color}
            size={18}
          />
          <span>{spec.label}</span>
          {entity.isBoss ? (
            <span className="boss-enrage-tag">BOSS</span>
          ) : null}
        </div>
        <button
          id="inspector-close-btn"
          type="button"
          className="hud-btn icon-only"
          style={{ width: 28, height: 28 }}
          title="Close inspector"
          aria-label="Close inspector"
          onClick={() => selectPlacedEntity(null)}
        >
          <X size={14} />
        </button>
      </div>

      <button
        id="inspector-boss-toggle"
        type="button"
        className={`toggle-chip${entity.isBoss ? " active" : ""}`}
        aria-pressed={Boolean(entity.isBoss)}
        onClick={handleToggleBoss}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          <Crown size={14} />
          Promote to Boss
        </span>
        <span className="choice-sub" style={{ color: "inherit" }}>
          {entity.isBoss ? "ON" : "OFF"}
        </span>
      </button>

      <div>
        <div className="section-label">Tint Color</div>
        <div className="swatch-row">
          {swatches.map((hex, i) => {
            const isSelected =
              entity.color.toLowerCase() === hex.toLowerCase();
            return (
              <button
                key={hex}
                id={`inspector-color-${i}`}
                type="button"
                className={`swatch-btn${isSelected ? " active" : ""}`}
                style={{ background: hex }}
                title={`Set color ${hex}`}
                aria-label={`Color ${hex}`}
                aria-pressed={isSelected}
                onClick={() =>
                  updatePlacedEntity(entity.id, { color: hex }, "Change color")
                }
              />
            );
          })}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
        <label className="field-row" htmlFor="inspector-hp-slider">
          <span>HP</span>
          <input
            id="inspector-hp-slider"
            type="range"
            min={1}
            max={20}
            step={1}
            value={Math.max(1, Math.min(20, Math.round(entity.hp)))}
            onChange={(e) =>
              updatePlacedEntity(
                entity.id,
                { hp: Number(e.target.value) },
                "Change HP"
              )
            }
          />
          <span className="field-val">{Math.round(entity.hp)}</span>
        </label>

        <label className="field-row" htmlFor="inspector-speed-slider">
          <span>Speed</span>
          <input
            id="inspector-speed-slider"
            type="range"
            min={0.5}
            max={6.0}
            step={0.1}
            value={Math.max(0.5, Math.min(6.0, Number(entity.speed.toFixed(1))))}
            onChange={(e) =>
              updatePlacedEntity(
                entity.id,
                { speed: Number(e.target.value) },
                "Change speed"
              )
            }
          />
          <span className="field-val">{entity.speed.toFixed(1)}</span>
        </label>

        <label className="field-row" htmlFor="inspector-drop-select">
          <span>Drop on Defeat</span>
          <select
            id="inspector-drop-select"
            className="rule-select"
            style={{ maxWidth: 132 }}
            value={entity.drop ?? "none"}
            onChange={(e) =>
              updatePlacedEntity(
                entity.id,
                { drop: e.target.value as EntityDrop },
                "Change defeat drop"
              )
            }
          >
            {DROP_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div>
        <div className="section-label">Quick Presets</div>
        <div className="preset-pills">
          {BEHAVIOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              id={`inspector-preset-${preset.id}`}
              type="button"
              className="mini-pill"
              onClick={() =>
                updatePlacedEntity(
                  entity.id,
                  { behaviors: cloneBehaviors(preset.behaviors) },
                  `Apply ${preset.label} preset`
                )
              }
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 5,
          }}
        >
          <span className="section-label" style={{ marginBottom: 0 }}>
            WHEN → DO Rules
          </span>
          <button
            id="inspector-add-rule-btn"
            type="button"
            className="mini-pill"
            style={{ display: "inline-flex", alignItems: "center", gap: 3 }}
            onClick={handleAddRule}
          >
            <Plus size={11} />
            Add Rule
          </button>
        </div>

        <div className="rule-list">
          {entity.behaviors.length === 0 ? (
            <div className="choice-sub" style={{ padding: "6px 2px" }}>
              No behavior rules yet. Add one or pick a preset.
            </div>
          ) : (
            entity.behaviors.map((rule, idx) => (
              <div
                key={`${entity.id}-rule-${idx}`}
                className="rule-card"
                style={{ opacity: rule.enabled ? 1 : 0.48 }}
              >
                <div className="rule-card-row">
                  <span className="rule-tag">WHEN</span>
                  <select
                    id={`inspector-rule-trigger-${idx}`}
                    className="rule-select"
                    aria-label={`Rule ${idx + 1} trigger`}
                    value={rule.trigger}
                    onChange={(e) =>
                      handleUpdateRule(idx, {
                        trigger: e.target.value as BehaviorTrigger,
                      })
                    }
                  >
                    {TRIGGER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <button
                    id={`inspector-rule-toggle-${idx}`}
                    type="button"
                    className="hud-btn icon-only"
                    style={{ width: 24, height: 24 }}
                    title={rule.enabled ? "Disable rule" : "Enable rule"}
                    aria-label={rule.enabled ? "Disable rule" : "Enable rule"}
                    aria-pressed={rule.enabled}
                    onClick={() =>
                      handleUpdateRule(idx, { enabled: !rule.enabled })
                    }
                  >
                    {rule.enabled ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                  <button
                    id={`inspector-rule-delete-${idx}`}
                    type="button"
                    className="hud-btn icon-only danger-text"
                    style={{ width: 24, height: 24 }}
                    title="Delete rule"
                    aria-label="Delete rule"
                    onClick={() => handleDeleteRule(idx)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>

                <div className="rule-card-row">
                  <span className="rule-tag do-tag">DO</span>
                  <select
                    id={`inspector-rule-action-${idx}`}
                    className="rule-select"
                    aria-label={`Rule ${idx + 1} action`}
                    value={rule.action}
                    onChange={(e) =>
                      handleUpdateRule(idx, {
                        action: e.target.value as BehaviorAction,
                      })
                    }
                  >
                    {ACTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      <div
        className="action-grid-2"
        style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}
      >
        <button
          id="inspector-paint-voxel-btn"
          type="button"
          className="hud-btn subtle-filled"
          style={{ padding: "0 8px", fontSize: 11.5 }}
          onClick={() => openVoxelPainter(true, entity.archetype)}
        >
          <Palette size={13} />
          Paint Voxel
        </button>

        <button
          id="inspector-delete-entity-btn"
          type="button"
          className="hud-btn danger-text"
          style={{
            padding: "0 8px",
            fontSize: 11.5,
            border: "1px solid rgba(239,68,68,0.28)",
          }}
          onClick={() => deletePlacedEntity(entity.id)}
        >
          <Trash2 size={13} />
          Delete Actor
        </button>
      </div>
    </aside>
  );
}
