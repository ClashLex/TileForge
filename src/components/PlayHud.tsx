"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  ChevronDown,
  Crown,
  Flag,
  Footprints,
  Gem,
  Ghost,
  KeyRound,
  MapPin,
  Pencil,
  RotateCcw,
  Share2,
  Shield,
  Swords,
  Volume2,
  VolumeX,
} from "lucide-react";
import type {
  MedalTier,
  PlayHudSnapshot,
  StageRecord,
  TiltPreset,
  WinCondition,
} from "@/engine/types";
import { useEditorStore } from "@/store/editorStore";

export type PlayTouchAction = "left" | "right" | "jump" | "dash" | "shoot";

export interface PlayCampaignProps {
  stageIndex: number;
  totalStages: number;
  stageTitle: string;
  clearedIndices: number[];
  totalScore: number;
  stages: Array<{ id: string; name: string; recordKey?: string }>;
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
  parTimeSec?: number;
  bestTimeSec?: number | null;
  bestMedal?: MedalTier;
  runMedal?: MedalTier;
  isNewBest?: boolean;
  clearChecked?: boolean;
  hasGhost?: boolean;
  ghostVisible?: boolean;
  onToggleGhost?: () => void;
  stageRecords?: Record<string, StageRecord>;
  playlistTitle?: string;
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
  onTouchInput,
  campaign,
  parTimeSec,
  bestTimeSec,
  bestMedal,
  runMedal,
  isNewBest,
  clearChecked,
  hasGhost,
  ghostVisible = true,
  onToggleGhost,
  stageRecords,
  playlistTitle,
}: PlayHudProps) {
  const mode = useEditorStore((s) => s.mode);
  const storeHud = useEditorStore((s) => s.playHud);
  const storeWinCondition = useEditorStore((s) => s.level.winCondition);
  const storeMuted = useEditorStore((s) => s.muted);
  const storeRestart = useEditorStore((s) => s.restartPlay);
  const storeStopPlay = useEditorStore((s) => s.stopPlay);
  const storeOpenShare = useEditorStore((s) => s.openShareModal);
  const storeToggleMute = useEditorStore((s) => s.toggleMute);

  const [hintFaded, setHintFaded] = useState(false);
  const [showTouchPad, setShowTouchPad] = useState(false);
  const [campaignMenuOpen, setCampaignMenuOpen] = useState(false);
  const campaignMobileRef = useRef<HTMLDivElement | null>(null);

  const active = Boolean(hudOverride) || mode === "play";
  const hud = hudOverride ?? storeHud;
  const winCondition = winConditionProp ?? storeWinCondition;
  const muted = mutedProp ?? storeMuted;

  const handleRestart = onRestart ?? storeRestart;
  const handleBackToEdit =
    onBackToEdit ?? (hudOverride ? undefined : storeStopPlay);
  const handleShare =
    onShare ?? (hudOverride ? undefined : () => storeOpenShare(true));
  const handleToggleMute = onToggleMute ?? storeToggleMute;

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
    if (!campaignMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (campaignMobileRef.current?.contains(e.target as Node)) return;
      setCampaignMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCampaignMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [campaignMenuOpen]);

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

  const goalValue =
    winCondition === "collect_all"
      ? `${hud.gemsGot}/${hud.gemsTotal}`
      : winCondition === "defeat_all"
      ? `${hud.hostilesDefeated}/${hud.hostilesTotal}`
      : "PORTAL";
  const goalTitle =
    winCondition === "collect_all"
      ? `Gems collected: ${hud.gemsGot} of ${hud.gemsTotal}`
      : winCondition === "defeat_all"
      ? `Hostiles defeated: ${hud.hostilesDefeated} of ${hud.hostilesTotal}`
      : "Goal: Reach the portal";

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

          <div className="vital-item" title={goalTitle}>
            {winCondition === "collect_all" ? (
              <Gem size={13} style={{ color: "var(--amber)" }} />
            ) : winCondition === "defeat_all" ? (
              <Swords size={13} style={{ color: "#f87171" }} />
            ) : (
              <Flag size={13} style={{ color: "var(--teal)" }} />
            )}
            <span>{goalValue}</span>
          </div>

          <div className="vital-item" title="Elapsed time">
            <span>{formatTimer(hud.elapsedSec)}</span>
          </div>

          <div
            className="vital-item"
            title={hud.dashReady ? "Dash ready" : "Dash recharging"}
            aria-label={hud.dashReady ? "Dash ready" : "Dash recharging"}
          >
            <span
              className={`dash-pip${hud.dashReady ? " ready" : ""}`}
              aria-hidden="true"
            />
          </div>

          <div className="vital-item hide-xs" title={`Score: ${hud.score}`}>
            <span>{hud.score}</span>
            <span className="vital-label vital-pts-soft">PTS</span>
          </div>

          {(hud.keys ?? 0) > 0 ? (
            <div
              id="hud-keys-badge"
              className="vital-micro-badge"
              style={{ color: "var(--amber)" }}
              title={`Golden Keys: ${hud.keys}`}
              aria-label={`Keys: ${hud.keys}`}
            >
              <KeyRound size={13} />
              <span>{hud.keys}</span>
            </div>
          ) : null}

          {hud.hasDoubleJump ? (
            <div
              id="hud-boots-badge"
              className="vital-micro-badge"
              style={{ color: "#38bdf8" }}
              title="Air Boots active (double jump)"
              aria-label="Air Boots active"
            >
              <Footprints size={13} />
            </div>
          ) : null}

          {hud.hasShield ? (
            <div
              id="hud-shield-badge"
              className="vital-micro-badge"
              style={{ color: "#34d399" }}
              title="Energy Shield active (absorbs 1 hit)"
              aria-label="Energy Shield active"
            >
              <Shield size={13} />
            </div>
          ) : null}

          {hud.usingTestPin ? (
            <div
              className="vital-micro-badge"
              style={{ color: "var(--teal)" }}
              title="Testing from cursor pin"
              aria-label="Testing from cursor pin"
            >
              <MapPin size={13} />
            </div>
          ) : null}
        </div>

        {campaign && !embed ? (
          <>
            <nav
              id="campaign-stage-bar"
              className="campaign-bar campaign-desktop float-bar"
              aria-label="Campaign stages"
            >
              <div className="stage-pips">
                {campaign.stages.map((st, idx) => {
                  const isActive = idx === campaign.stageIndex;
                  const isCleared = campaign.clearedIndices.includes(idx);
                  const rec = stageRecords?.[st.recordKey ?? st.id];
                  const medal =
                    rec?.medal && rec.medal !== "none" ? rec.medal : null;
                  const pipTitle = medal
                    ? `Stage ${idx + 1}: ${st.name} · ${medal.toUpperCase()} (${formatTimer(rec!.bestTimeSec)})`
                    : rec
                    ? `Stage ${idx + 1}: ${st.name} · Best ${formatTimer(rec.bestTimeSec)}`
                    : `Stage ${idx + 1}: ${st.name}`;
                  return (
                    <button
                      key={st.id}
                      id={`campaign-stage-${idx + 1}-btn`}
                      type="button"
                      className={`stage-pip${isActive ? " active" : ""}${
                        isCleared ? " cleared" : ""
                      }${medal ? ` medal-${medal}` : ""}`}
                      title={pipTitle}
                      aria-current={isActive ? "step" : undefined}
                      onClick={() => campaign.onSelectStage(idx)}
                    >
                      {isCleared && !isActive ? (
                        <Check size={11} strokeWidth={2.75} />
                      ) : (
                        idx + 1
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="divider-v" />
              <span className="campaign-title">{campaign.stageTitle}</span>
            </nav>

            <div
              ref={campaignMobileRef}
              className="campaign-mobile-wrap"
            >
              <button
                id="campaign-mobile-btn"
                type="button"
                className="campaign-mobile-btn float-bar"
                aria-expanded={campaignMenuOpen}
                aria-label={`Stage ${campaign.stageIndex + 1} of ${campaign.totalStages}: ${campaign.stageTitle}. Tap to switch stages`}
                onClick={() => setCampaignMenuOpen((prev) => !prev)}
              >
                <span className="campaign-step">
                  {campaign.stageIndex + 1}/{campaign.totalStages}
                </span>
                <span className="campaign-mobile-title">
                  {campaign.stageTitle}
                </span>
                <ChevronDown size={12} />
              </button>

              {campaignMenuOpen ? (
                <div
                  className="campaign-mobile-popover float-bar"
                  role="menu"
                  aria-label="Select campaign stage"
                >
                  {playlistTitle ? (
                    <div
                      className="section-label"
                      style={{
                        padding: "2px 6px 4px",
                        marginBottom: 0,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {playlistTitle}
                    </div>
                  ) : null}
                  {campaign.stages.map((st, idx) => {
                    const isActive = idx === campaign.stageIndex;
                    const isCleared = campaign.clearedIndices.includes(idx);
                    const rec = stageRecords?.[st.recordKey ?? st.id];
                    const medal =
                      rec?.medal && rec.medal !== "none" ? rec.medal : null;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        role="menuitem"
                        className={`choice-chip${isActive ? " active" : ""}`}
                        onClick={() => {
                          campaign.onSelectStage(idx);
                          setCampaignMenuOpen(false);
                        }}
                      >
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 7, minWidth: 0 }}>
                          <span className="campaign-step">{idx + 1}</span>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                            {st.name}
                          </span>
                        </span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flex: "none" }}>
                          {medal ? (
                            <span className={`medal-pill ${medal}`}>
                              {medal.toUpperCase()}
                            </span>
                          ) : rec ? (
                            <span className="choice-sub">
                              {formatTimer(rec.bestTimeSec)}
                            </span>
                          ) : null}
                          {isCleared ? (
                            <Check size={12} style={{ color: "var(--emerald)", flex: "none" }} />
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="top-group float-bar play-actions-bar">
          <button
            id="play-restart-btn"
            type="button"
            className="hud-btn icon-only"
            title="Restart stage (R)"
            aria-label="Restart stage"
            onClick={() => handleRestart()}
          >
            <RotateCcw size={14} />
          </button>

          {hasGhost && onToggleGhost ? (
            <button
              id="play-ghost-btn"
              type="button"
              className={`hud-btn icon-only hide-sm${ghostVisible ? " active" : ""}`}
              aria-pressed={Boolean(ghostVisible)}
              title={ghostVisible ? "Hide ghost runner" : "Show ghost runner"}
              aria-label={ghostVisible ? "Hide ghost runner" : "Show ghost runner"}
              onClick={() => onToggleGhost()}
            >
              <Ghost size={15} />
            </button>
          ) : null}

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
              <span>EDIT</span>
            </button>
          ) : null}

          {showTouchPad && remixHref && !hud.ended ? (
            <a
              id="remix-btn"
              href={remixHref}
              className="hud-btn amber play-remix-inline"
              target={embed ? "_blank" : undefined}
              rel={embed ? "noopener noreferrer" : undefined}
            >
              Remix
            </a>
          ) : null}
        </div>
      </div>

      {hud.boss ? (
        <div
          id="boss-health-bar"
          className="boss-bar-wrap"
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
              <span className="boss-hp-readout">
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

      {!showTouchPad && remixHref && !hud.ended ? (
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

            {hud.won &&
            ((runMedal && runMedal !== "none") || isNewBest || clearChecked) ? (
              <div className="end-badges-row">
                {runMedal && runMedal !== "none" ? (
                  <span
                    id="end-medal-badge"
                    className={`medal-pill ${runMedal}`}
                  >
                    <Award size={11} />
                    {runMedal.toUpperCase()}
                  </span>
                ) : null}
                {isNewBest ? (
                  <span className="new-best-pill">NEW BEST</span>
                ) : null}
                {clearChecked ? (
                  <span className="clear-chip">
                    <CheckCircle2 size={11} />
                    Clear-Checked
                  </span>
                ) : null}
              </div>
            ) : null}

            {hud.won &&
            (parTimeSec !== undefined ||
              (bestTimeSec !== undefined && bestTimeSec !== null)) ? (
              <div className="end-meta-line">
                {[
                  parTimeSec !== undefined
                    ? `Par: ${formatTimer(parTimeSec)}`
                    : null,
                  bestTimeSec !== undefined && bestTimeSec !== null
                    ? `Best: ${formatTimer(bestTimeSec)}${
                        bestMedal && bestMedal !== "none"
                          ? ` (${bestMedal.toUpperCase()})`
                          : ""
                      }`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </div>
            ) : null}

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

            {hud.won && hasGhost && onToggleGhost ? (
              <button
                id="end-ghost-toggle-btn"
                type="button"
                className={`hud-btn subtle-filled${ghostVisible ? " active" : ""}`}
                style={{ width: "100%" }}
                aria-pressed={Boolean(ghostVisible)}
                onClick={() => onToggleGhost()}
              >
                <Ghost size={13} />
                {ghostVisible ? "Ghost Runner: ON" : "Ghost Runner: OFF"}
              </button>
            ) : null}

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
