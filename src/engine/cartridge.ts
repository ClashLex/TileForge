import { BIOMES } from "@/engine/catalog";
import {
  decodeLevelFromHash,
  encodeLevelToHash,
  getStageParTime,
  isClearCheckValid,
} from "@/engine/codec";
import { parseAndMigrateLevel } from "@/engine/schema";
import type { LevelDocV1, WinCondition } from "@/engine/types";

export const CARTRIDGE_CHUNK_KEYWORD = "TileForge";

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const TEXT_CHUNK_TYPE = new Uint8Array([0x74, 0x45, 0x58, 0x74]); // "tEXt"
const KEYWORD_BYTES = encodeAscii(CARTRIDGE_CHUNK_KEYWORD);

// Precompute IEEE 802.3 CRC-32 lookup table.
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(bytes: Uint8Array, start = 0, end = bytes.length): number {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

function decodeAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = "";
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function writeUint32BE(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = (value >>> 24) & 0xff;
  bytes[offset + 1] = (value >>> 16) & 0xff;
  bytes[offset + 2] = (value >>> 8) & 0xff;
  bytes[offset + 3] = value & 0xff;
}

function hasPngSignature(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_SIGNATURE.length) return false;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function matchesCartridgeKeyword(
  bytes: Uint8Array,
  dataStart: number,
  dataLen: number
): boolean {
  if (dataLen < KEYWORD_BYTES.length + 1) return false;
  for (let i = 0; i < KEYWORD_BYTES.length; i++) {
    if (bytes[dataStart + i] !== KEYWORD_BYTES[i]) return false;
  }
  return bytes[dataStart + KEYWORD_BYTES.length] === 0;
}

function buildCartridgeTextChunk(hash: string): Uint8Array {
  const hashBytes = encodeAscii(hash);
  const dataLen = KEYWORD_BYTES.length + 1 + hashBytes.length;
  const chunk = new Uint8Array(12 + dataLen);

  writeUint32BE(chunk, 0, dataLen);
  chunk.set(TEXT_CHUNK_TYPE, 4);
  chunk.set(KEYWORD_BYTES, 8);
  chunk[8 + KEYWORD_BYTES.length] = 0;
  chunk.set(hashBytes, 8 + KEYWORD_BYTES.length + 1);

  // CRC covers chunk type (4 bytes) + chunk data (dataLen bytes).
  const crc = crc32(chunk, 4, 8 + dataLen);
  writeUint32BE(chunk, 8 + dataLen, crc);
  return chunk;
}

/**
 * Embeds a TileForge LevelDocV1 as a `tEXt` chunk (`TileForge\0<v1=...>`)
 * immediately before `IEND`, stripping any previous `TileForge` chunk.
 */
export function embedLevelInPngBytes(
  pngBytes: Uint8Array,
  level: LevelDocV1
): Uint8Array {
  if (!hasPngSignature(pngBytes)) {
    throw new Error("Invalid PNG signature.");
  }

  const hash = encodeLevelToHash(level);
  const newChunk = buildCartridgeTextChunk(hash);

  const pieces: Uint8Array[] = [PNG_SIGNATURE];
  let totalLen = PNG_SIGNATURE.length;
  let offset = PNG_SIGNATURE.length;
  let inserted = false;

  while (offset < pngBytes.length) {
    if (offset + 12 > pngBytes.length) {
      throw new Error("Truncated PNG chunk header.");
    }
    const dataLen = readUint32BE(pngBytes, offset);
    if (dataLen > pngBytes.length - offset - 12) {
      throw new Error("Truncated PNG chunk payload.");
    }
    const chunkEnd = offset + 12 + dataLen;
    const type = decodeAscii(pngBytes, offset + 4, offset + 8);

    if (type === "tEXt" && matchesCartridgeKeyword(pngBytes, offset + 8, dataLen)) {
      offset = chunkEnd;
      continue;
    }

    if (type === "IEND") {
      pieces.push(newChunk);
      totalLen += newChunk.length;
      inserted = true;
      const iendSlice = pngBytes.subarray(offset, chunkEnd);
      pieces.push(iendSlice);
      totalLen += iendSlice.length;
      offset = chunkEnd;
      break;
    }

    const slice = pngBytes.subarray(offset, chunkEnd);
    pieces.push(slice);
    totalLen += slice.length;
    offset = chunkEnd;
  }

  if (!inserted) {
    throw new Error("Invalid PNG: missing IEND chunk.");
  }

  const out = new Uint8Array(totalLen);
  let writeOffset = 0;
  for (const piece of pieces) {
    out.set(piece, writeOffset);
    writeOffset += piece.length;
  }
  return out;
}

/**
 * Extracts and decodes a TileForge `tEXt` cartridge chunk from PNG bytes.
 * Returns `null` safely on malformed, truncated, or non-cartridge PNGs.
 */
export function extractLevelFromPngBytes(pngBytes: Uint8Array): LevelDocV1 | null {
  try {
    if (!hasPngSignature(pngBytes)) return null;

    let offset = PNG_SIGNATURE.length;
    while (offset + 12 <= pngBytes.length) {
      const dataLen = readUint32BE(pngBytes, offset);
      if (dataLen > pngBytes.length - offset - 12) return null;

      const dataStart = offset + 8;
      const type = decodeAscii(pngBytes, offset + 4, dataStart);

      if (type === "tEXt" && matchesCartridgeKeyword(pngBytes, dataStart, dataLen)) {
        const valueStart = dataStart + KEYWORD_BYTES.length + 1;
        const valueEnd = dataStart + dataLen;
        const payload = decodeAscii(pngBytes, valueStart, valueEnd);
        return decodeLevelFromHash(payload);
      }

      if (type === "IEND") {
        break;
      }

      offset += 12 + dataLen;
    }
    return null;
  } catch {
    return null;
  }
}

function formatCartridgeTime(sec: number): string {
  const totalTenths = Math.round(Math.max(0, sec) * 10);
  const mins = Math.floor(totalTenths / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

function formatWinCondition(winCondition: WinCondition): string {
  switch (winCondition) {
    case "collect_all":
      return "Collect All";
    case "defeat_all":
      return "Defeat All";
    default:
      return "Goal Portal";
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text.length;
  while (cut > 1 && ctx.measureText(`${text.slice(0, cut)}…`).width > maxWidth) {
    cut--;
  }
  return `${text.slice(0, cut)}…`;
}

/**
 * Renders a collectible 768x512 hardware cartridge PNG card and embeds
 * the compressed TileForge level payload inside its `tEXt` chunk.
 */
export async function renderCartridgeCardPng(
  level: LevelDocV1,
  thumbnailBlob: Blob | null
): Promise<Blob> {
  const width = 768;
  const height = 512;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas for cartridge rendering.");
  }

  const biome = BIOMES[level.biome];
  const clearValid = isClearCheckValid(level);
  const stampText = clearValid
    ? `CLEAR-CHECKED · ${formatCartridgeTime(level.clearCheck!.clearTimeSec)}`
    : `PAR ${formatCartridgeTime(getStageParTime(level))}`;

  // Outer shell background
  const shellGrad = ctx.createLinearGradient(0, 0, 0, height);
  shellGrad.addColorStop(0, "#131d2d");
  shellGrad.addColorStop(1, "#0b111b");
  drawRoundedRect(ctx, 2, 2, width - 4, height - 4, 24);
  ctx.fillStyle = shellGrad;
  ctx.fill();

  // Subtle bevel border
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  ctx.stroke();

  drawRoundedRect(ctx, 10, 10, width - 20, height - 20, 18);
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
  ctx.stroke();

  // Biome accent top bar (clipped to outer rounded shell)
  ctx.save();
  drawRoundedRect(ctx, 2, 2, width - 4, height - 4, 24);
  ctx.clip();
  ctx.fillStyle = biome.accentHex;
  ctx.fillRect(0, 0, width, 8);
  ctx.restore();

  // Left and right hardware grip ribs
  for (let i = 0; i < 12; i++) {
    const ry = 104 + i * 24;
    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    drawRoundedRect(ctx, 22, ry, 34, 9, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
    ctx.fillRect(24, ry + 7, 30, 1.5);

    ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
    drawRoundedRect(ctx, width - 56, ry, 34, 9, 4);
    ctx.fill();
    ctx.fillStyle = "rgba(148, 163, 184, 0.12)";
    ctx.fillRect(width - 54, ry + 7, 30, 1.5);
  }

  // Header brand + cartridge pill
  ctx.textBaseline = "middle";
  ctx.font = "700 18px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#f8fafc";
  ctx.fillText("TILEFORGE 2.5D", 80, 41);

  const brandWidth = ctx.measureText("TILEFORGE 2.5D").width;
  const pillX = 80 + brandWidth + 14;
  ctx.font = "700 11px ui-sans-serif, system-ui, sans-serif";
  const pillLabel = "CARTRIDGE";
  const pillW = ctx.measureText(pillLabel).width + 18;
  drawRoundedRect(ctx, pillX, 29, pillW, 24, 12);
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = biome.accentHex;
  ctx.stroke();
  ctx.fillStyle = biome.accentHex;
  ctx.fillText(pillLabel, pillX + 9, 41);

  // Clear-check or Par badge on header right
  ctx.font = "700 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  const badgeW = ctx.measureText(stampText).width + 24;
  const badgeX = width - 80 - badgeW;
  drawRoundedRect(ctx, badgeX, 27, badgeW, 28, 14);
  if (clearValid) {
    ctx.fillStyle = "rgba(16, 185, 129, 0.16)";
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = "#10b981";
    ctx.stroke();
    ctx.fillStyle = "#34d399";
  } else {
    ctx.fillStyle = "rgba(51, 65, 85, 0.45)";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(148, 163, 184, 0.35)";
    ctx.stroke();
    ctx.fillStyle = "#cbd5e1";
  }
  ctx.fillText(stampText, badgeX + 12, 41);

  // 16:9 viewport frame (608x342 centered)
  const vpX = 80;
  const vpY = 68;
  const vpW = 608;
  const vpH = 342;

  ctx.save();
  drawRoundedRect(ctx, vpX, vpY, vpW, vpH, 12);
  ctx.fillStyle = "#060a11";
  ctx.fill();
  ctx.clip();

  let bitmap: ImageBitmap | null = null;
  if (thumbnailBlob && typeof createImageBitmap === "function") {
    try {
      bitmap = await createImageBitmap(thumbnailBlob);
      const scale = Math.max(vpW / bitmap.width, vpH / bitmap.height);
      const drawW = bitmap.width * scale;
      const drawH = bitmap.height * scale;
      const drawX = vpX + (vpW - drawW) / 2;
      const drawY = vpY + (vpH - drawH) / 2;
      ctx.drawImage(bitmap, drawX, drawY, drawW, drawH);
    } catch {
      bitmap = null;
    } finally {
      bitmap?.close();
    }
  }

  if (!bitmap) {
    // Fallback biome gradient + crisp tile grid pattern
    const skyTopHex = `#${biome.skyTop.toString(16).padStart(6, "0")}`;
    const vpGrad = ctx.createLinearGradient(0, vpY, 0, vpY + vpH);
    vpGrad.addColorStop(0, skyTopHex);
    vpGrad.addColorStop(1, biome.skyBottom);
    ctx.fillStyle = vpGrad;
    ctx.fillRect(vpX, vpY, vpW, vpH);

    ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
    ctx.lineWidth = 1;
    for (let gx = vpX + 38; gx < vpX + vpW; gx += 38) {
      ctx.beginPath();
      ctx.moveTo(gx, vpY);
      ctx.lineTo(gx, vpY + vpH);
      ctx.stroke();
    }
    for (let gy = vpY + 38; gy < vpY + vpH; gy += 38) {
      ctx.beginPath();
      ctx.moveTo(vpX, gy);
      ctx.lineTo(vpX + vpW, gy);
      ctx.stroke();
    }

    ctx.textAlign = "center";
    ctx.font = "700 20px ui-sans-serif, system-ui, sans-serif";
    ctx.fillStyle = "rgba(248, 250, 252, 0.85)";
    ctx.fillText(biome.label.toUpperCase(), vpX + vpW / 2, vpY + vpH / 2 - 8);
    ctx.font = "500 13px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(203, 213, 225, 0.7)";
    ctx.fillText(`${level.cols}×${level.rows} STAGE`, vpX + vpW / 2, vpY + vpH / 2 + 18);
    ctx.textAlign = "left";
  }

  ctx.restore();

  // Viewport bezel outline
  drawRoundedRect(ctx, vpX, vpY, vpW, vpH, 12);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.32)";
  ctx.stroke();

  // Bottom metadata strip
  const stripY = 424;
  drawRoundedRect(ctx, 80, stripY, 608, 54, 10);
  ctx.fillStyle = "rgba(15, 23, 42, 0.75)";
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.font = "700 20px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#f8fafc";
  const safeTitle = truncateText(ctx, level.title, 330);
  ctx.fillText(safeTitle, 96, stripY + 21);

  const wireCount = level.wires?.length ?? 0;
  const metaLine = `${biome.shortLabel} · ${level.cols}×${level.rows} · ${formatWinCondition(level.winCondition)}`;
  ctx.font = "500 12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#94a3b8";
  ctx.fillText(metaLine, 96, stripY + 40);

  ctx.textAlign = "right";
  ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#cbd5e1";
  ctx.fillText(`${level.entities.length} ENTITIES`, 672, stripY + 21);
  ctx.fillStyle = wireCount > 0 ? biome.accentHex : "#64748b";
  ctx.fillText(`${wireCount} WIRES`, 672, stripY + 40);

  // Footer callout
  ctx.textAlign = "center";
  ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "rgba(148, 163, 184, 0.72)";
  ctx.fillText("DROP PNG ON TILEFORGE TO PLAY", width / 2, 495);

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("Failed to encode cartridge canvas as PNG."));
      }
    }, "image/png");
  });

  const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
  const embedded = embedLevelInPngBytes(rawBytes, level);
  return new Blob([embedded as BlobPart], { type: "image/png" });
}

/**
 * Reads an uploaded PNG cartridge or JSON level export into a validated LevelDocV1.
 */
export async function readStageFile(
  file: File
): Promise<
  | { ok: true; level: LevelDocV1; source: "png" | "json" }
  | { ok: false; error: string }
> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const looksPng =
      hasPngSignature(bytes) ||
      file.type === "image/png" ||
      file.name.toLowerCase().endsWith(".png");

    if (looksPng) {
      const level = extractLevelFromPngBytes(bytes);
      if (!level) {
        return {
          ok: false,
          error: "This PNG does not contain a valid TileForge stage cartridge.",
        };
      }
      return { ok: true, level, source: "png" };
    }

    const text = new TextDecoder("utf-8").decode(bytes);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return { ok: false, error: "Could not parse stage JSON file." };
    }

    const validated = parseAndMigrateLevel(parsed);
    if (!validated.ok) {
      return validated;
    }
    return { ok: true, level: validated.level, source: "json" };
  } catch {
    return { ok: false, error: "Could not read stage file." };
  }
}
