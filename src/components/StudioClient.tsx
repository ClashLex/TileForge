"use client";

import React, { Component, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { Upload } from "lucide-react";
import CommandPalette from "@/components/CommandPalette";
import CreatorDock from "@/components/CreatorDock";
import EntityInspector from "@/components/EntityInspector";
import PlayHud from "@/components/PlayHud";
import ProjectsDrawer from "@/components/ProjectsDrawer";
import RadialWheel from "@/components/RadialWheel";
import ShareModal from "@/components/ShareModal";
import ToolRail from "@/components/ToolRail";
import TopHud from "@/components/TopHud";
import VoxelPainterModal from "@/components/VoxelPainterModal";
import { readStageFile } from "@/engine/cartridge";
import { decodeLevelFromHash } from "@/engine/codec";
import { useEditorStore } from "@/store/editorStore";

const ViewportCanvas = dynamic(() => import("@/components/ViewportCanvas"), {
  ssr: false,
  loading: () => (
    <div className="player-center-card">
      <div className="modal-desc">Preparing diorama studio...</div>
    </div>
  ),
});

interface BoundaryState {
  hasError: boolean;
  message: string;
}

class StudioErrorBoundary extends Component<
  { children: React.ReactNode },
  BoundaryState
> {
  state: BoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return {
      hasError: true,
      message: error?.message || "Unexpected studio error.",
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="player-center-card" role="alert">
          <div className="modal-card compact">
            <div className="modal-title">Studio Interrupted</div>
            <p className="modal-desc">{this.state.message}</p>
            <button
              id="reload-studio-btn"
              className="hud-btn primary"
              type="button"
              onClick={() => window.location.reload()}
            >
              Reload Studio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function StudioClient() {
  const toast = useEditorStore((s) => s.toast);
  const [draggingFile, setDraggingFile] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    const store = useEditorStore.getState();
    const rawHash = window.location.hash || "";
    if (rawHash.includes("v1=")) {
      const decoded = decodeLevelFromHash(rawHash);
      if (decoded) {
        store.loadLevel(decoded, decoded.id, false);
        store.pushToast(`Loaded shared stage: ${decoded.title}`);
        void store.refreshProjects();
        return;
      }
    }
    void store.initLibrary();
  }, []);

  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Array.from(e.dataTransfer?.types ?? []).includes("Files");

    const onDragEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setDraggingFile(true);
    };

    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = "copy";
      }
    };

    const onDragLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) {
        setDraggingFile(false);
      }
    };

    const onDragEnd = () => {
      dragDepthRef.current = 0;
      setDraggingFile(false);
    };

    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepthRef.current = 0;
      setDraggingFile(false);

      const file = e.dataTransfer?.files?.[0];
      if (!file) return;

      const store = useEditorStore.getState();
      void readStageFile(file).then((res) => {
        if (res.ok) {
          store.loadLevel(res.level, undefined, true);
          store.pushToast(
            `Loaded ${res.source === "png" ? "cartridge" : "stage"}: ${res.level.title}`
          );
        } else {
          store.pushToast(res.error);
        }
      });
    };

    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("dragend", onDragEnd);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("dragend", onDragEnd);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  const handleTouchInput = (
    action: "left" | "right" | "jump" | "dash" | "shoot",
    pressed: boolean
  ) => {
    window.dispatchEvent(
      new CustomEvent("tileforge:touch", { detail: { action, pressed } })
    );
  };

  return (
    <StudioErrorBoundary>
      <main className="studio-root">
        <ViewportCanvas />
        <div className="hud-layer">
          <TopHud />
          <ToolRail />
          <EntityInspector />
          <CreatorDock />
          <PlayHud onTouchInput={handleTouchInput} />
          <RadialWheel />
          <CommandPalette />
          <ShareModal />
          <ProjectsDrawer />
          <VoxelPainterModal />
          {draggingFile ? (
            <div id="studio-drop-overlay" className="drop-overlay" role="status">
              <div className="drop-overlay-card">
                <Upload size={28} />
                <div className="modal-title" style={{ marginTop: 4 }}>
                  Drop Cartridge or Stage JSON
                </div>
                <p className="modal-desc">
                  Release to import into TileForge Studio
                </p>
              </div>
            </div>
          ) : null}
          {toast ? (
            <div id="studio-toast" className="toast-pill float-bar" role="status">
              {toast}
            </div>
          ) : null}
        </div>
      </main>
    </StudioErrorBoundary>
  );
}
