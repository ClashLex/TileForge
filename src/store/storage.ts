import Dexie, { type EntityTable } from "dexie";
import { cloneLevelDoc } from "@/engine/catalog";
import { parseAndMigrateLevel } from "@/engine/schema";
import type { BiomeId, LevelDocV1, ProjectSummary } from "@/engine/types";

export interface StoredProjectRow {
  id: string;
  title: string;
  biome: BiomeId;
  updatedAt: number;
  doc: LevelDocV1;
}

export interface StoredThumbnailRow {
  projectId: string;
  blob: Blob;
}

class TileForgeDB extends Dexie {
  projects!: EntityTable<StoredProjectRow, "id">;
  thumbnails!: EntityTable<StoredThumbnailRow, "projectId">;

  constructor() {
    super("TileForgeDB");
    this.version(1).stores({
      projects: "id, title, biome, updatedAt",
      thumbnails: "projectId",
    });
  }
}

let dbInstance: TileForgeDB | null = null;
let useMemoryFallback = typeof indexedDB === "undefined";

const memoryProjects = new Map<string, StoredProjectRow>();
const memoryThumbnails = new Map<string, Blob>();
const thumbnailUrlCache = new Map<string, { blob: Blob; url: string }>();

function getDb(): TileForgeDB | null {
  if (useMemoryFallback || typeof indexedDB === "undefined") {
    useMemoryFallback = true;
    return null;
  }
  if (!dbInstance) {
    try {
      dbInstance = new TileForgeDB();
    } catch {
      useMemoryFallback = true;
      return null;
    }
  }
  return dbInstance;
}

function getOrCreateThumbnailUrl(
  projectId: string,
  blob: Blob | undefined
): string | undefined {
  if (!blob) {
    revokeThumbnailUrl(projectId);
    return undefined;
  }
  if (typeof URL === "undefined" || typeof URL.createObjectURL !== "function") {
    return undefined;
  }
  const existing = thumbnailUrlCache.get(projectId);
  if (existing && existing.blob === blob) {
    return existing.url;
  }
  if (existing) {
    URL.revokeObjectURL(existing.url);
  }
  const url = URL.createObjectURL(blob);
  thumbnailUrlCache.set(projectId, { blob, url });
  return url;
}

function revokeThumbnailUrl(projectId: string): void {
  const existing = thumbnailUrlCache.get(projectId);
  if (existing) {
    if (
      typeof URL !== "undefined" &&
      typeof URL.revokeObjectURL === "function"
    ) {
      URL.revokeObjectURL(existing.url);
    }
    thumbnailUrlCache.delete(projectId);
  }
}

export function revokeAllThumbnailUrls(): void {
  for (const projectId of Array.from(thumbnailUrlCache.keys())) {
    revokeThumbnailUrl(projectId);
  }
}

export async function listProjects(): Promise<ProjectSummary[]> {
  const db = getDb();
  if (db) {
    try {
      const [rows, thumbs] = await Promise.all([
        db.projects.orderBy("updatedAt").reverse().toArray(),
        db.thumbnails.toArray(),
      ]);
      const thumbMap = new Map<string, Blob>();
      for (const thumb of thumbs) {
        thumbMap.set(thumb.projectId, thumb.blob);
      }

      const activeIds = new Set<string>();
      const summaries = rows.map((row): ProjectSummary => {
        activeIds.add(row.id);
        return {
          id: row.id,
          title: row.title,
          biome: row.biome,
          updatedAt: row.updatedAt,
          thumbnailUrl: getOrCreateThumbnailUrl(row.id, thumbMap.get(row.id)),
        };
      });

      for (const cachedId of Array.from(thumbnailUrlCache.keys())) {
        if (!activeIds.has(cachedId)) revokeThumbnailUrl(cachedId);
      }
      return summaries;
    } catch {
      useMemoryFallback = true;
    }
  }

  return Array.from(memoryProjects.values())
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((row) => ({
      id: row.id,
      title: row.title,
      biome: row.biome,
      updatedAt: row.updatedAt,
      thumbnailUrl: getOrCreateThumbnailUrl(row.id, memoryThumbnails.get(row.id)),
    }));
}

export async function loadProject(id: string): Promise<LevelDocV1 | null> {
  const db = getDb();
  if (db) {
    try {
      const row = await db.projects.get(id);
      if (!row) return null;
      const parsed = parseAndMigrateLevel(row.doc);
      return parsed.ok ? parsed.level : null;
    } catch {
      useMemoryFallback = true;
    }
  }

  const row = memoryProjects.get(id);
  if (!row) return null;
  const parsed = parseAndMigrateLevel(row.doc);
  return parsed.ok ? parsed.level : cloneLevelDoc(row.doc);
}

export async function saveProject(
  doc: LevelDocV1,
  thumbnailBlob?: Blob | null
): Promise<void> {
  const cloned = cloneLevelDoc(doc);
  const row: StoredProjectRow = {
    id: cloned.id,
    title: cloned.title,
    biome: cloned.biome,
    updatedAt: cloned.updatedAt || Date.now(),
    doc: cloned,
  };
  cloned.updatedAt = row.updatedAt;

  const db = getDb();
  if (db) {
    try {
      await db.transaction("rw", db.projects, db.thumbnails, async () => {
        await db.projects.put(row);
        if (thumbnailBlob instanceof Blob) {
          await db.thumbnails.put({ projectId: row.id, blob: thumbnailBlob });
        }
      });
      if (thumbnailBlob instanceof Blob) {
        getOrCreateThumbnailUrl(row.id, thumbnailBlob);
      }
      return;
    } catch {
      useMemoryFallback = true;
    }
  }

  memoryProjects.set(row.id, row);
  if (thumbnailBlob instanceof Blob) {
    memoryThumbnails.set(row.id, thumbnailBlob);
    getOrCreateThumbnailUrl(row.id, thumbnailBlob);
  }
}

export async function deleteProject(id: string): Promise<void> {
  revokeThumbnailUrl(id);
  const db = getDb();
  if (db) {
    try {
      await db.transaction("rw", db.projects, db.thumbnails, async () => {
        await db.projects.delete(id);
        await db.thumbnails.delete(id);
      });
      return;
    } catch {
      useMemoryFallback = true;
    }
  }

  memoryProjects.delete(id);
  memoryThumbnails.delete(id);
}

export async function duplicateProject(id: string): Promise<LevelDocV1 | null> {
  const source = await loadProject(id);
  if (!source) return null;

  let thumbBlob: Blob | null = null;
  const db = getDb();
  if (db) {
    try {
      const thumb = await db.thumbnails.get(id);
      thumbBlob = thumb?.blob ?? null;
    } catch {
      useMemoryFallback = true;
    }
  } else {
    thumbBlob = memoryThumbnails.get(id) ?? null;
  }

  const copySuffix = " (Copy)";
  const baseTitle = source.title.slice(0, 120 - copySuffix.length);
  const copyId = `world_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const copyDoc: LevelDocV1 = {
    ...cloneLevelDoc(source),
    id: copyId,
    title: `${baseTitle}${copySuffix}`,
    updatedAt: Date.now(),
  };

  await saveProject(copyDoc, thumbBlob);
  return cloneLevelDoc(copyDoc);
}
