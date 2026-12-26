"use client";

import React, { Component, useEffect } from "react";
import dynamic from "next/dynamic";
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
