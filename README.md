# TileForge 2.5D

A browser-based **2.5D voxel diorama platformer and level studio** featuring a custom face-culled Three.js engine, deterministic 60Hz platformer physics, layered auto-tiling, adaptive procedural audio, and zero-backend URL sharing.

## Highlights

- **4-Stage Playable Campaign (`/play`)**: Jump straight into *Citadel Ascent*, *Magma Gauntlet*, *Glacier Gem Run*, and *Emerald Ruins* with stage progression, score carryover, instant restart (`R`), and touch controls.
- **2.5D Diorama Level Studio (`/`)**: Sculpt across 3 depth layers (`BG` / `PLAY` / `FG`) with 4-bit cardinal auto-tiling, baked per-vertex ambient occlusion, brush/rect/line/fill/eyedropper tools, radial wheel (`Q`), command palette (`⌘K` / `Ctrl+K`), transactional undo/redo, jump-arc ruler (`J`), last-run ghost trail (`T`), and Magic Shuffle stage generation.
- **Crisp Deterministic Physics**: Fixed-timestep `60Hz` kinematic controller featuring coyote time, jump buffering, variable jump height, apex hang, head-bonk corner correction, wall-slide & wall-jump, 8-way dash, slippery ice traction, one-way platform drop-through, crumbling blocks, bounce springs, destructible crates, and Mario-style stomp combat.
- **Adaptive Procedural Audio**: Zero-asset arcade SFX (`zzfx`) plus a single-clock Web Audio step sequencer that shifts seamlessly between relaxed `Build` marimba arpeggios and energetic `Play` chiptune grooves across all 4 biomes, alongside pentatonic musical tile painting.
- **Instant Share & Embed Links (`/play#v1=...`, `/embed#v1=...`)**: RLE + `fflate` deflated `base64url` stage links (starter worlds compress to ~340–400 characters) plus JSON export/import and local browser project storage.

## Controls

| Mode | Action | Keys / Input |
| :--- | :--- | :--- |
| **Play** | Move | `A` / `D` or `←` / `→` |
| **Play** | Jump / Wall-Jump | `Space`, `W`, or `↑` (hold `↓` + Jump to drop through ledges) |
| **Play** | 8-Way Dash | `Shift` or `K` |
| **Play** | Blast | `F` or `J` |
| **Play** | Restart Stage | `R` |
| **Studio** | Toggle Edit ↔ Play | `Tab` (`Shift+Tab` plays from hovered cell) |
| **Studio** | Paint / Quick Erase | `Left-Drag` / `Right-Drag` |
| **Studio** | Pan / Tilt / Zoom | `Space + Drag` / `Alt + Right-Drag` / `Wheel` |
| **Studio** | Tools | `B` Brush · `E` Erase · `U` Rect · `L` Line · `G` Fill · `I` Eyedropper |
| **Studio** | Radial Wheel / Palette | Hold `Q` / `Cmd+K` (`Ctrl+K`) |
| **Studio** | Layers / Overlays | `[` `]` Layers · `T` Ghost Trail · `J` Jump Ruler · `M` Mute |

## Local Development

```bash
bun install
bun run dev
```

Visit `http://localhost:8080` for the **Studio** or `http://localhost:8080/play` for the **4-Stage Campaign**.

## Verification

```bash
bun run test
bun run typecheck
bun run build
```

## Deploying to Vercel

1. Import the `ClashLex/TileForge` repository in Vercel.
2. Keep the default Next.js framework preset (no database or environment variables required).
3. Deploy — share `/play` for instant gameplay or `/` for the full level studio.
