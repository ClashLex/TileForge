import type { Metadata } from "next";
import PlayerClient from "@/components/PlayerClient";

export const metadata: Metadata = {
  title: "Embed — TileForge 2.5D",
  description: "Embedded TileForge 2.5D playable stage.",
};

export default function EmbedPage() {
  return <PlayerClient embed={true} />;
}
