"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Upload,
  X,
} from "lucide-react";
import { encodeLevelToHash } from "@/engine/codec";
import { parseAndMigrateLevel } from "@/engine/schema";
import { useEditorStore } from "@/store/editorStore";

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
  const loadLevel = useEditorStore((s) => s.loadLevel);
  const pushToast = useEditorStore((s) => s.pushToast);

  const [origin, setOrigin] = useState("");
  const [copiedTarget, setCopiedTarget] = useState<"url" | "embed" | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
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

  const hash = useMemo(() => {
    if (!shareModalOpen) return "";
    return encodeLevelToHash(level);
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
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        setImportError("That file is not valid stage JSON.");
        return;
      }

      const result = parseAndMigrateLevel(parsed);
      if (!result.ok) {
        setImportError(result.error);
        return;
      }

      loadLevel(result.level, undefined, true);
      openShareModal(false);
      pushToast(`Imported "${result.level.title}"`);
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
              Send a playable link, embed this stage anywhere, or save a backup file.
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

        <div>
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
              Import JSON
            </button>
            <input
              ref={fileInputRef}
              id="import-json-input"
              type="file"
              accept="application/json,.json"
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
