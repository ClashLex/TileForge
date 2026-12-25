import type { Metadata } from "next";
import StudioClient from "@/components/StudioClient";

export const metadata: Metadata = {
  title: "TileForge 2.5D — Diorama Game Builder",
  description:
    "Create, playtest, and share crisp 2.5D voxel platformer worlds with layered auto-tiling and instant share links.",
};

export default function HomePage() {
  return <StudioClient />;
}
