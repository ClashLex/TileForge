"use client";

import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  Box,
  Check,
  Crown,
  Footprints,
  KeyRound,
  Pencil,
  RotateCcw,
  Share2,
  Shield,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { PlayHudSnapshot, TiltPreset, WinCondition } from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

export type PlayTouchAction = "left" | "right" | "jump" | "dash" | "shoot";

export interface PlayCampaignProps {
  stageIndex: number;
  totalStages: number;
  stageTitle: string;
  clearedIndices: number[];
  totalScore: number;
  stages: Array<{ id: string; name: string }>;
  onSelectStage: (idx: number) => void;
  onNextStage: () => void;
  onRestartCampaign: () => void;
}

export interface PlayHudProps {
  embed?: boolean;
  onRestart?: () => void;
  onBackToEdit?: () => void;
  onShare?: () => void;
  remixHref?: string;
  hudOverride?: PlayHudSnapshot;
  winCondition?: WinCondition;
  muted?: boolean;
  onToggleMute?: () => void;
  tiltPreset?: TiltPreset;
  onCycleTilt?: () => void;
  onTouchInput?: (action: PlayTouchAction, pressed: boolean) => void;
  campaign?: PlayCampaignProps;
}

function formatTimer(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${String(mins).padStart(2, "0")}:${String(whole).padStart(2, "0")}.${tenths}`;
}

export default function PlayHud({
  embed = false,
  onRestart,
  onBackToEdit,
  onShare,
  remixHref,
  hudOverride,
  winCondition: winConditionProp,
  muted: mutedProp,
  onToggleMute,
  tiltPreset: tiltPresetProp,
  onCycleTilt,
  onTouchInput,
  campaign,
}: PlayHudProps) {
  const mode = useEditorStore((s) => s.mode);
  const storeHud = useEditorStore((s) => s.playHud);
  const storeWinCondition = useEditorStore((s) => s.level.winCondition);
  const storeMuted = useEditorStore((s) => s.muted);
  const storeTiltPreset = useEditorStore((s) => s.tiltPreset);
  const storeRestart = useEditorStore((s) => s.restartPlay);
  const storeStopPlay = useEditorStore((s) => s.stopPlay);
  const storeOpenShare = useEditorStore((s) => s.openShareModal);
  const storeToggleMute = useEditorStore((s) => s.toggleMute);
  const storeCycleTilt = useEditorStore((s) => s.cycleTiltPreset);

  const [hintFaded, setHintFaded] = useState(false);
  const [showTouchPad, setShowTouchPad] = useState(false);

  const active = Boolean(hudOverride) || mode === "play";
  const hud = hudOverride ?? storeHud;
  const winCondition = winConditionProp ?? storeWinCondition;
  const muted = mutedProp ?? storeMuted;
  const tiltPreset = tiltPresetProp ?? storeTiltPreset;

  const handleRestart = onRestart ?? storeRestart;
  const handleBackToEdit =
    onBackToEdit ?? (hudOverride ? undefined : storeStopPlay);
  const handleShare =
    onShare ?? (hudOverride ? undefined : () => storeOpenShare(true));
  const handleToggleMute = onToggleMute ?? storeToggleMute;
  const handleCycleTilt = onCycleTilt ?? storeCycleTilt;

  useEffect(() => {
    const updateTouchVisibility = () => {
      const coarse =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(pointer: coarse)").matches;
      setShowTouchPad(coarse || window.innerWidth <= 900);
    };
    updateTouchVisibility();
    window.addEventListener("resize", updateTouchVisibility);
    return () => window.removeEventListener("resize", updateTouchVisibility);
  }, []);

  useEffect(() => {
    if (!active || embed || hud.ended) return;
    setHintFaded(false);
    const timer = window.setTimeout(() => setHintFaded(true), 4600);
    const fadeOnInput = () => setHintFaded(true);
    window.addEventListener("keydown", fadeOnInput, { once: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", fadeOnInput);
    };
  }, [active, embed, hud.ended, campaign?.stageIndex]);

  if (!active) return null;

  const totalHearts = Math.max(1, Math.min(12, Math.round(hud.maxHp)));
  const currentHp = Math.max(0, Math.min(totalHearts, Math.ceil(hud.hp)));
  const lowHp = currentHp > 0 && currentHp <= 2;

  const goalLabel =
    winCondition === "collect_all"
      ? "GEMS"
      : winCondition === "defeat_all"
      ? "FOES"
      : "GOAL";
  const goalValue =
    winCondition === "collect_all"
      ? `${hud.gemsGot}/${hud.gemsTotal}`
      : winCondition === "defeat_all"
      ? `${hud.hostilesDefeated}/${hud.hostilesTotal}`
      : "PORTAL";

  const isFinalCampaignStage =
    Boolean(campaign) &&
    campaign!.stageIndex >= campaign!.totalStages - 1;
  const hasNextCampaignStage =
    Boolean(campaign) &&
    campaign!.stageIndex < campaign!.totalStages - 1;

  const touchBind = (action: PlayTouchAction) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      onTouchInput?.(action, true);
    },
    onPointerUp: () => onTouchInput?.(action, false),
    onPointerCancel: () => onTouchInput?.(action, false),
    onPointerLeave: () => onTouchInput?.(action, false),
  });

  return (
    <>
      <div className="play-hud-top">
        <div className="vitals-bar float-bar" aria-label="Player status">
          <div
            className={`hearts-row${lowHp ? " low-hp" : ""}`}
            aria-label={`Health ${currentHp} of ${totalHearts}`}
          >
            {Array.from({ length: totalHearts }).map((_, i) => {
              const filled = i < currentHp;
              return (
                <svg
                  key={i}
                  className={`heart-pip${filled ? " filled" : ""}`}
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    d="M12 20.6l-1.35-1.23C5.86 15.02 2.7 12.16 2.7 8.65 2.7 5.79 4.95 3.6 7.8 3.6c1.6 0 3.14.74 4.2 1.92C13.06 4.34 14.6 3.6 16.2 3.6c2.85 0 5.1 2.19 5.1 5.05 0 3.51-3.16 6.37-7.95 10.72L12 20.6z"
                    fill={filled ? "#ef4444" : "rgba(255,255,255,0.16)"}
                    stroke={filled ? "#fca5a5" : "rgba(255,255,255,0.12)"}
                    strokeWidth="0.9"
                  />
                </svg>
              );
            })}
          </div>

          <div className="divider-v" />

          <div className="vital-item">
            <span className="vital-label">{goalLabel}</span>
            <span>{goalValue}</span>
          </div>

          <div className="vital-item">
            <span className="vital-label">PTS</span>
            <span>{hud.score}</span>
          </div>

          <div
            className="vital-item hide-sm"
            title={hud.dashReady ? "Dash ready" : "Dash recharging"}
          >
            <span
              className={`dash-pip${hud.dashReady ? " ready" : ""}`}
              aria-hidden="true"
            />
            <span className="vital-label">DASH</span>
          </div>

          <div className="vital-item">
            <span>{formatTimer(hud.elapsedSec)}</span>
          </div>

          {(hud.keys ?? 0) > 0 ? (
            <div
              id="hud-keys-badge"
              className="vital-item"
              style={{ color: "var(--amber)" }}
              title={`Golden Keys: ${hud.keys}`}
            >
              <KeyRound size={13} />
              <span>KEY x{hud.keys}</span>
            </div>
          ) : null}

          {hud.hasDoubleJump ? (
            <div
              id="hud-boots-badge"
              className="vital-item"
              style={{ color: "#38bdf8" }}
              title="Air Boots active (double jump)"
            >
              <Footprints size={13} />
              <span className="vital-label" style={{ color: "#38bdf8" }}>
                BOOTS
              </span>
            </div>
          ) : null}

          {hud.hasShield ? (
            <div
              id="hud-shield-badge"
              className="vital-item"
              style={{ color: "#34d399" }}
              title="Energy Shield active (absorbs 1 hit)"
            >
              <Shield size={13} />
              <span className="vital-label" style={{ color: "#34d399" }}>
                SHIELD
              </span>
            </div>
          ) : null}

          {hud.usingTestPin ? (
            <div className="vital-item" title="Testing from cursor pin">
              <span className="vital-label" style={{ color: "var(--teal)" }}>
                PIN
              </span>
            </div>
          ) : null}
        </div>

        {campaign && !embed ? (
          <nav
            id="campaign-stage-bar"
            className="campaign-bar float-bar"
            aria-label="Campaign stages"
          >
            <div className="stage-pips">
              {campaign.stages.map((st, idx) => {
                const isActive = idx === campaign.stageIndex;
                const isCleared = campaign.clearedIndices.includes(idx);
                return (
                  <button
                    key={st.id}
                    id={`campaign-stage-${idx + 1}-btn`}
                    type="button"
                    className={`stage-pip${isActive ? " active" : ""}${
                      isCleared ? " cleared" : ""
                    }`}
                    title={`Stage ${idx + 1}: ${st.name}`}
                    aria-current={isActive ? "step" : undefined}
                    onClick={() => campaign.onSelectStage(idx)}
                  >
                    {isCleared && !isActive ? (
                      <Check size={12} strokeWidth={2.75} />
                    ) : (
                      idx + 1
                    )}
                  </button>
                );
              })}
            </div>
            <div className="divider-v" />
            <span className="campaign-title">
              <span className="campaign-step">
                {campaign.stageIndex + 1}/{campaign.totalStages}
              </span>{" "}
              {campaign.stageTitle}
            </span>
          </nav>
        ) : null}

        <div className="top-group float-bar">
          <button
            id="play-restart-btn"
            type="button"
            className="hud-btn"
            title="Restart stage (R)"
            onClick={() => handleRestart()}
          >
            <RotateCcw size={14} />
            <span className="btn-label">R</span>
          </button>

          <button
            id="play-tilt-btn"
            type="button"
            className="hud-btn hide-sm"
            title="Cycle camera tilt preset"
            onClick={() => handleCycleTilt()}
          >
            <Box size={14} />
            <span className="btn-label hide-lg">
              {tiltPreset.toUpperCase()}
            </span>
          </button>

          <button
            id="play-mute-btn"
            type="button"
            className={`hud-btn icon-only${muted ? "" : " active"}`}
            aria-pressed={!muted}
            title={muted ? "Unmute sound (M)" : "Mute sound (M)"}
            aria-label={muted ? "Unmute sound" : "Mute sound"}
            onClick={() => handleToggleMute()}
          >
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          {!embed && handleBackToEdit ? (
            <button
              id="play-edit-btn"
              type="button"
              className="hud-btn subtle-filled"
              title="Back to builder (Tab)"
              onClick={() => handleBackToEdit()}
            >
              <Pencil size={13} />
              EDIT
            </button>
          ) : null}
        </div>
      </div>

      {hud.boss ? (
        <div
          id="boss-health-bar"
          className="boss-bar-wrap float-bar"
          role="status"
          aria-label={`Boss ${hud.boss.name} health ${Math.ceil(hud.boss.hp)} of ${Math.ceil(hud.boss.maxHp)}`}
        >
          <div className="boss-bar-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Crown size={13} style={{ color: "var(--amber)" }} />
              {hud.boss.name}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              {hud.boss.enraged ? (
                <span className="boss-enrage-tag">ENRAGED</span>
              ) : null}
              <span className="vital-label" style={{ color: "var(--text)" }}>
                {Math.max(0, Math.ceil(hud.boss.hp))}/
                {Math.max(1, Math.ceil(hud.boss.maxHp))}
              </span>
            </span>
          </div>
          <div className="boss-bar-track">
            <div
              className={`boss-bar-fill${hud.boss.enraged ? " enraged" : ""}`}
              style={{
                width: `${Math.max(
                  0,
                  Math.min(
                    100,
                    (hud.boss.hp / Math.max(1, hud.boss.maxHp)) * 100
                  )
                )}%`,
              }}
            />
          </div>
        </div>
      ) : null}

      {!embed && !hud.ended ? (
        <div
          className={`play-hint-pill float-bar${hintFaded ? " faded" : ""}`}
          aria-hidden={hintFaded}
        >
          <span>
            <span className="kbd">A/D</span>Move
          </span>
          <span>
            <span className="kbd">Space</span>Jump
          </span>
          <span>
            <span className="kbd">Shift</span>Dash
          </span>
          <span>
            <span className="kbd">F</span>Blast
          </span>
          <span>
            <span className="kbd">R</span>Restart
          </span>
          {handleBackToEdit ? (
            <span>
              <span className="kbd">Tab</span>Edit
            </span>
          ) : null}
        </div>
      ) : null}

      {showTouchPad && !hud.ended && onTouchInput ? (
        <div className="touch-pad visible" aria-label="Touch controls">
          <div className="touch-cluster">
            <button
              id="touch-left-btn"
              type="button"
              className="touch-btn"
              aria-label="Move left"
              {...touchBind("left")}
            >
              &lt;
            </button>
            <button
              id="touch-right-btn"
              type="button"
              className="touch-btn"
              aria-label="Move right"
              {...touchBind("right")}
            >
              &gt;
            </button>
          </div>
          <div className="touch-cluster">
            <button
              id="touch-dash-btn"
              type="button"
              className="touch-btn dash"
              aria-label="Dash"
              {...touchBind("dash")}
            >
              DASH
            </button>
            <button
              id="touch-shoot-btn"
              type="button"
              className="touch-btn blast"
              aria-label="Blast"
              {...touchBind("shoot")}
            >
              F
            </button>
            <button
              id="touch-jump-btn"
              type="button"
              className="touch-btn jump"
              aria-label="Jump"
              {...touchBind("jump")}
            >
              UP
            </button>
          </div>
        </div>
      ) : null}

      {remixHref && !hud.ended ? (
        <a
          id="remix-btn"
          href={remixHref}
          className="hud-btn amber remix-fab"
          target={embed ? "_blank" : undefined}
          rel={embed ? "noopener noreferrer" : undefined}
        >
          {campaign ? "Build / Remix" : "Remix"}
        </a>
      ) : null}

      {hud.ended ? (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Run complete"
        >
          <div className="modal-card compact">
            <div className={`end-badge ${hud.won ? "won" : "lost"}`}>
              {hud.won && isFinalCampaignStage
                ? "Campaign Clear"
                : hud.won
                ? "Stage Clear"
                : "Defeated"}
            </div>
            <h2 className="modal-title">
              {hud.won && isFinalCampaignStage
                ? "Campaign Complete!"
                : hud.won
                ? "Victory!"
                : "Try Again"}
            </h2>
            <div className="end-score-line">
              {hud.won && isFinalCampaignStage && campaign
                ? `${campaign.totalScore + hud.score} TOTAL PTS · ${formatTimer(
                    hud.elapsedSec
                  )}`
                : `${hud.score} PTS · ${formatTimer(hud.elapsedSec)}`}
            </div>

            {hud.won && hasNextCampaignStage && campaign ? (
              <>
                <button
                  id="end-next-stage-btn"
                  type="button"
                  className="hud-btn primary"
                  style={{ width: "100%" }}
                  onClick={() => campaign.onNextStage()}
                >
                  NEXT STAGE
                  <ArrowRight size={14} />
                </button>
                <button
                  id="end-retry-btn"
                  type="button"
                  className="hud-btn subtle-filled"
                  style={{ width: "100%" }}
                  onClick={() => handleRestart()}
                >
                  <RotateCcw size={14} />
                  Replay Stage
                </button>
              </>
            ) : hud.won && isFinalCampaignStage && campaign ? (
              <>
                <button
                  id="end-campaign-retry-btn"
                  type="button"
                  className="hud-btn primary"
                  style={{ width: "100%" }}
                  onClick={() => campaign.onRestartCampaign()}
                >
                  <RotateCcw size={14} />
                  PLAY CAMPAIGN AGAIN
                </button>
                <a
                  id="end-build-own-link"
                  href="/"
                  className="hud-btn amber"
                  style={{ width: "100%", textDecoration: "none" }}
                >
                  <Pencil size={13} />
                  BUILD YOUR OWN WORLD
                </a>
              </>
            ) : (
              <button
                id="end-retry-btn"
                type="button"
                className="hud-btn primary"
                style={{ width: "100%" }}
                onClick={() => handleRestart()}
              >
                <RotateCcw size={14} />
                PLAY AGAIN
              </button>
            )}

            {(!embed && handleBackToEdit) || handleShare ? (
              <div className="action-grid-2">
                {!embed && handleBackToEdit ? (
                  <button
                    id="end-build-btn"
                    type="button"
                    className="hud-btn subtle-filled"
                    onClick={() => handleBackToEdit()}
                  >
                    <Pencil size={13} />
                    BUILDER
                  </button>
                ) : (
                  <span />
                )}
                {handleShare ? (
                  <button
                    id="end-share-btn"
                    type="button"
                    className="hud-btn amber"
                    onClick={() => handleShare()}
                  >
                    <Share2 size={13} />
                    SHARE
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
