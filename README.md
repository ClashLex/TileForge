# TileForge 2.5D

A browser-based **2.5D voxel diorama platformer and super game builder** featuring a custom face-culled Three.js engine, deterministic 60Hz platformer physics, layered auto-tiling, spatial 3D contraption wiring, a visual `WHEN → DO` entity & boss inspector, an `8×8×8` custom voxel painter, adaptive procedural audio, and zero-backend URL sharing.

**Live App:**
- **Playable 5-Stage Campaign:** [https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/play](https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/play)
- **2.5D Diorama Level Studio:** [https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/](https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/)

## Highlights

- **5-Stage Playable Campaign (`/play`)**: Play straight through *Citadel Ascent*, *Magma Gauntlet*, *Glacier Gem Run*, *Emerald Ruins*, and *Clockwork Citadel* (featuring rails, ON/OFF contraptions, wired gates, power-ups, and a promoted Boss encounter) with stage progression, score carryover, instant restart (`R`), touch controls, and Gamepad API support.
- **2.5D Diorama Level Studio (`/`)**: Sculpt across 3 depth layers (`BG` / `PLAY` / `FG`) with custom Stage Size presets (`32×18`, `48×18`, `24×28`), 4-bit cardinal auto-tiling, baked per-vertex ambient occlusion, a floating Tool Rail (collapsing to a Tool FAB on mobile/compact screens), a unified View & Studio popover (camera tilt, overlays, 8×8 Voxel Painter, audio, command palette), radial wheel (`Q`), transactional undo/redo, jump-arc ruler (`J`), last-run ghost trail (`T`), and reachability-verified Magic Shuffle stage generation.
- **PNG Cartridge Export & Drag-and-Drop Import**: Export any stage as a collectible `768×512` PNG cartridge with embedded compressed level data (including clear-check metadata and creator ghost), and drag-and-drop `.png` cartridges or `.json` files onto `/` or `/play` to load immediately.
- **Creator Clear-Check, Speedrun Medals & Personal Bests**: Beat your own stage in Studio playtest to earn a fingerprint-verified **Clear-Checked** stamp and embed a creator ghost. In `/play`, chase **Gold / Silver / Bronze** speedrun medals against par times with persistent local **Personal Best** tracking across campaign and custom stages.
- **Live 3D Ghost Runner Racing**: Race live in 3D against your saved Personal Best ghost—or the creator's embedded clear-check ghost—with a quick toggle button in `/play`.
- **Multi-Stage World Playlists (`/play#p1=...`)**: Bundle up to 5 saved projects from the Studio drawer into a single shareable `#p1=...` playlist link playable sequentially in `/play` with stage pips, medal dots, and score carryover.
- **Plug-and-Play Gamepad API Support**: Connect a standard controller for zero-config gameplay (left stick / D-pad movement, Jump, Dash, Blast, and Restart) in both Studio playtesting and `/play`.
- **Super Toybox Gizmos & Power-Ups**: ON/OFF switches, Red/Blue phase blocks, razor spikes, reversible conveyor belts, auto-connecting rail tracks (any placed entity rides the rail), pressure plates, checkpoints with 1-time revive, golden keys & sealed key gates, Air Boots (double jump), and Energy Shield (1-hit absorb).
- **Spatial 3D Wiring, `WHEN → DO` Inspector & Boss Configurator**: Press `W` to draw glowing 3D Bezier wires between sensors (plates/switches) and actuators (gates/phase blocks) with live play-mode antlines. Press `V` to select any placed actor to customize HP, speed, color, defeat drops, `WHEN → DO` behavior rule cards, 1-click behavior presets, or **Promote to Boss** (1.42× scale, golden crown, boss health bar, and `<50%` HP enrage).
- **In-App `8×8×8` Voxel Painter**: Customize the hero or any enemy archetype slice-by-slice with X-mirror symmetry and a live rotating 2.5D preview—custom voxel models render directly in the diorama and travel inside `#v1=...` share links.
- **Crisp Deterministic Physics**: Fixed-timestep `60Hz` kinematic controller featuring coyote time, jump buffering, variable jump height, apex hang, head-bonk corner correction, wall-slide & wall-jump, 8-way dash, double jump, slippery ice traction, one-way platform drop-through, crumbling blocks, bounce springs, destructible crates, and Mario-style stomp combat.
- **Adaptive Procedural Audio**: Zero-asset arcade SFX (`zzfx`) plus a single-clock Web Audio step sequencer that shifts seamlessly between relaxed `Build` marimba arpeggios and energetic `Play` chiptune grooves across all 4 biomes, alongside pentatonic musical tile painting.
- **Instant Share & Embed Links (`/play#v1=...`, `/play#p1=...`, `/embed#v1=...`)**: RLE + `fflate` deflated `base64url` stage & playlist links (including wires, bosses, clear-check stamps, creator ghosts, and custom voxel sprites) plus PNG cartridge and JSON export/import with local browser project storage.

## Controls

| Mode | Action | Keys / Input |
| :--- | :--- | :--- |
| **Play** | Move | `A` / `D`, `←` / `→`, or Gamepad Left Stick / D-pad |
| **Play** | Jump / Double-Jump / Wall-Jump | `Space`, `W`, `↑`, or Gamepad `A` / Bottom (hold `↓` + Jump to drop through ledges) |
| **Play** | 8-Way Dash | `Shift`, `K`, or Gamepad Shoulder / Trigger (`LB`/`RB`/`LT`/`RT`) |
| **Play** | Blast | `F`, `J`, or Gamepad `B` / `X` |
| **Play** | Restart Stage | `R` or Gamepad `Select` / `Back` |
| **Play** | Import Cartridge / Stage | Drag-and-drop `.png` cartridge or `.json` file onto `/` or `/play` |
| **Studio** | Toggle Edit ↔ Play | `Tab` (`Shift+Tab` plays from hovered cell) |
| **Studio** | Paint / Quick Erase | `Left-Drag` / `Right-Drag` |
| **Studio** | Pan / Tilt / Zoom | `Space + Drag` / `Alt + Right-Drag` / `Wheel` (mobile: two-finger pan & pinch-to-zoom) |
| **Studio** | Sculpt Tools (Tool Rail / Mobile FAB) | `B` Brush · `E` Erase · `U` Rect · `L` Line · `G` Fill · `I` Eyedropper |
| **Studio** | Inspect & Wire Tools | `V` Select / Inspect Actor · `W` Wire Sensor → Actuator (Right-click removes wire) |
| **Studio** | Radial Wheel / Palette | Hold `Q` / `Cmd+K` (`Ctrl+K`) |
| **Studio** | Layers / Overlays | `[` `]` Layers · `T` Ghost Trail · `J` Jump Ruler · `M` Mute (or View & Studio menu) |

## Local Development

```bash
bun install
bun run dev
```

Visit `http://localhost:8080` for the **Studio** or `http://localhost:8080/play` for the **5-Stage Campaign**.

## Verification

```bash
bun run test
bun run typecheck
bun run build
```

## Deploying to Vercel

1. Import `ClashLex/TileForge` in Vercel (live at [https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/](https://tile-forge-ido1s14do-clashlexs-projects.vercel.app/)).
2. Keep the default Next.js framework preset (no database or environment variables required).
3. Push updates to `main` to trigger automatic production builds—share `/play` for instant gameplay or `/` for the full level studio.
