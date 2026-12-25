import type { Metadata } from "next";
import PlayerClient from "@/components/PlayerClient";

export const metadata: Metadata = {
  title: "Play — TileForge 2.5D",
  description: "Play shared TileForge 2.5D voxel platformer stages instantly.",
};

export default function PlayPage() {
  return <PlayerClient embed={false} />;
}
