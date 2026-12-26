"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Play,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { readStageFile, renderCartridgeCardPng } from "@/engine/cartridge";
import { encodeLevelToHash, isClearCheckValid } from "@/engine/codec";
import { formatClearTime, useEditorStore } from "@/store/editorStore";

function slugifyTitle(title: string): string {
  const cleaned = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "tileforge-stage";
}

export default function ShareModal() {
  const shareModalOpen = useEditorStore((s) => s.shareModalOpen);
  const level = useEditorStore((s) => s.level);
  const openShareModal = useEditorStore((s) => s.openShareModal);
  const startPlay = useEditorStore((s) => s.startPlay);
  const loadLevel = useEditorStore((s) => s.loadLevel);
  const captureThumbnail = useEditorStore((s) => s.captureThumbnail);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [origin, setOrigin] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<"url" | "embed" | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [cartridgeBlob, setCartridgeBlob] = useState<Blob | null>(null);
  const [cartridgeUrl, setCartridgeUrl] = useState<string | null>(null);
  const [cartridgeLoading, setCartridgeLoading] = useState(false);
  const [cartridgeError, setCartridgeError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!shareModalOpen) return;
    setOrigin(window.location.origin);
    setImportError(null);
    setCopiedTarget(null);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        openShareModal(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [shareModalOpen, openShareModal]);

  useEffect(() => {
    if (!shareModalOpen) {
      setCartridgeBlob(null);
      setCartridgeUrl(null);
      setCartridgeLoading(false);
      setCartridgeError(null);
      return;
    }

    let cancelled = false;
    let localUrl: string | null = null;
    setCartridgeLoading(true);
    setCartridgeError(null);
    setCartridgeBlob(null);
    setCartridgeUrl(null);

    void (async () => {
      try {
        const thumbBlob = await captureThumbnail();
        if (cancelled) return;
        const pngBlob = await renderCartridgeCardPng(level, thumbBlob);
        if (cancelled) return;
        localUrl = URL.createObjectURL(pngBlob);
        setCartridgeBlob(pngBlob);
        setCartridgeUrl(localUrl);
      } catch {
        if (!cancelled) {
          setCartridgeError("Could not generate cartridge preview.");
        }
      } finally {
        if (!cancelled) {
          setCartridgeLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (localUrl) {
        URL.revokeObjectURL(localUrl);
      }
    };
  }, [shareModalOpen, level, captureThumbnail]);

  const hash = useMemo(() => {
    if (!shareModalOpen) return "";
    return encodeLevelToHash(level);
  }, [shareModalOpen, level]);

  const clearValid = useMemo(() => {
    if (!shareModalOpen) return false;
    return isClearCheckValid(level);
  }, [shareModalOpen, level]);

  if (!shareModalOpen) return null;

  const shareUrl = `${origin}/play#${hash}`;
  const embedCode = `<iframe src="${origin}/embed#${hash}" width="800" height="450" style="border:0;border-radius:12px" allowfullscreen></iframe>`;
  const charCount = hash.length;
  const linkStatus =
    charCount <= 4000 ? "instant link" : charCount <= 12000 ? "shareable link" : "large stage · file backup advised";

  const copyText = async (text: string, target: "url" | "embed", toastMsg: string) => {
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
    setCopiedTarget(target);
    pushToast(toastMsg);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedTarget(null);
      copyTimerRef.current = null;
    }, 1800);
  };

  const handleExportCartridge = () => {
    if (!cartridgeBlob) return;
    const url = URL.createObjectURL(cartridgeBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slugifyTitle(level.title)}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast("Cartridge PNG downloaded");
  };

  const handleExportFile = () => {
    const blob = new Blob([JSON.stringify(level, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${slugifyTitle(level.title)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast("Stage file exported");
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setImportError(null);

    try {
      const result = await readStageFile(file);
      if (!result.ok) {
        setImportError(result.error);
        return;
      }

      loadLevel(result.level, undefined, true);
      openShareModal(false);
      pushToast(
        `Imported ${result.source === "png" ? "cartridge" : "stage"} "${result.level.title}"`
      );
    } catch {
      setImportError("Could not read that file. Please try another stage export.");
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Share stage"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          openShareModal(false);
        }
      }}
    >
      <div className="modal-card">
        <div className="modal-head">
          <div>
            <h2 className="modal-title">Share Stage</h2>
            <p className="modal-desc">
              Share a playable link, download a PNG cartridge, embed, or back up JSON.
            </p>
          </div>
          <button
            id="close-share-btn"
            type="button"
            className="hud-btn icon-only"
            aria-label="Close share dialog"
            onClick={() => openShareModal(false)}
          >
            <X size={16} />
          </button>
        </div>

        <div className={`clear-status-card ${clearValid ? "verified" : "unverified"}`}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              minWidth: 0,
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {clearValid ? (
              <>
                <ShieldCheck size={16} style={{ flex: "none" }} />
                <span>
                  Clear-Checked · {formatClearTime(level.clearCheck!.clearTimeSec)} · Creator Ghost Embedded
                </span>
              </>
            ) : (
              <>
                <ShieldAlert size={16} style={{ flex: "none" }} />
                <span>Not clear-checked since last edit</span>
              </>
            )}
          </span>
          {!clearValid ? (
            <button
              id="verify-clear-btn"
              type="button"
              className="hud-btn amber"
              style={{ flex: "none" }}
              onClick={() => {
                openShareModal(false);
                startPlay(null);
              }}
            >
              <Play size={13} />
              Verify Now
            </button>
          ) : null}
        </div>

        <div id="cartridge-section" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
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
              PNG Cartridge
            </span>
            <span className="choice-sub">768×512 · drop to play</span>
          </div>
          <div className="cartridge-preview-frame">
            {cartridgeUrl ? (
              <img
                src={cartridgeUrl}
                className="cartridge-preview-img"
                alt={`${level.title || "Untitled Stage"} cartridge preview`}
              />
            ) : cartridgeError ? (
              <span className="choice-sub" role="alert">
                {cartridgeError}
              </span>
            ) : (
              <span className="choice-sub">
                {cartridgeLoading ? "Rendering cartridge preview..." : "Preparing preview..."}
              </span>
            )}
          </div>
          <div className="action-row" style={{ marginTop: 8 }}>
            <button
              id="export-cartridge-btn"
              type="button"
              className="hud-btn amber"
              disabled={!cartridgeBlob || cartridgeLoading}
              onClick={handleExportCartridge}
            >
              <Download size={14} />
              Download Cartridge (.png)
            </button>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              marginBottom: 5,
            }}
          >
            <span className="section-label" style={{ marginBottom: 0 }}>
              Playable Link
            </span>
            <span className="choice-sub">
              {charCount.toLocaleString()} chars · {linkStatus}
            </span>
          </div>
          <div className="code-box" aria-label="Share link preview">
            {shareUrl}
          </div>
          <div className="action-row" style={{ marginTop: 8 }}>
            <button
              id="copy-share-url-btn"
              type="button"
              className="hud-btn amber"
              onClick={() => void copyText(shareUrl, "url", "Playable link copied")}
            >
              {copiedTarget === "url" ? <Check size={14} /> : <Copy size={14} />}
              {copiedTarget === "url" ? "Copied Link" : "Copy Link"}
            </button>

            <a
              id="open-play-link-btn"
              href={shareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hud-btn subtle-filled"
              style={{ textDecoration: "none" }}
            >
              <ExternalLink size={14} />
              Open Player
            </a>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div className="section-label">Embed Code</div>
          <div className="code-box" aria-label="Embed snippet preview">
            {embedCode}
          </div>
          <div className="action-row" style={{ marginTop: 8 }}>
            <button
              id="copy-embed-btn"
              type="button"
              className="hud-btn subtle-filled"
              onClick={() => void copyText(embedCode, "embed", "Embed code copied")}
            >
              {copiedTarget === "embed" ? <Check size={14} /> : <Code2 size={14} />}
              {copiedTarget === "embed" ? "Copied Embed" : "Copy Embed"}
            </button>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
          <div className="section-label">File Backup</div>
          <div className="action-row">
            <button
              id="export-json-btn"
              type="button"
              className="hud-btn subtle-filled"
              onClick={handleExportFile}
            >
              <Download size={14} />
              Export JSON
            </button>

            <button
              id="import-json-btn"
              type="button"
              className="hud-btn subtle-filled"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={14} />
              Import Cartridge / JSON
            </button>
            <input
              ref={fileInputRef}
              id="import-json-input"
              type="file"
              accept="image/png,.png,application/json,.json"
              className="sr-only"
              onChange={(e) => void handleImportFile(e)}
            />
          </div>

          {importError ? (
            <div
              role="alert"
              style={{
                marginTop: 10,
                padding: "8px 10px",
                borderRadius: "var(--radius-sm)",
                background: "var(--danger-soft)",
                border: "1px solid rgba(239, 68, 68, 0.35)",
                color: "#fecaca",
                fontSize: 12,
                lineHeight: 1.4,
              }}
            >
              {importError}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
