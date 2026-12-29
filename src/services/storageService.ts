import type {
  AppSettings,
  CustomBlockRecord,
  CustomThemeColors,
  FolderRecord,
  ProjectSnapshotMeta,
  ProjectSummary,
  WhiteboardProject,
} from '../types/whiteboard';
import { validateAndNormalizeProject } from '../utils/richText';
import { APP_VERSION } from '../version';

export const MAX_PROJECT_VERSIONS = 5;

const DB_NAME = 'abaco-pizarra-db';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_FOLDERS = 'folders';
const STORE_SNAPSHOTS = 'snapshots';
const STORE_CUSTOM_BLOCKS = 'custom_blocks';
const SETTINGS_KEY = 'abaco_settings_v1';
const LAST_PROJECT_KEY = 'abaco_last_project_id_v1';
const RECENT_PROJECTS_KEY = 'abaco_recent_projects_v1';
const LAST_BACKUP_AT_KEY = 'abaco_last_backup_at_v1';
const VIEWPORT_CACHE_KEY = 'abaco_viewport_cache_v1';
const CUSTOM_BLOCKS_FALLBACK_KEY = 'abaco_custom_blocks_v1';
const PM_TREE_STATE_KEY = 'abaco_pm_tree_state_v1';
const MAX_CACHED_VIEWPORT_PROJECTS = 50;

export type ProjectManagerViewFilter = 'all' | 'favorites' | 'folder';

export interface ProjectManagerTreeState {
  expandedFolders: Record<string, boolean>;
  viewFilter: ProjectManagerViewFilter;
  activeFolderFilterId: string;
}

const DEFAULT_PM_TREE_STATE: ProjectManagerTreeState = {
  expandedFolders: {},
  viewFilter: 'all',
  activeFolderFilterId: 'general',
};

export function sanitizeFileSystemDisplayName(raw: string): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '')
    .trim();
}

export function loadProjectManagerTreeState(): ProjectManagerTreeState {
  try {
    const raw = localStorage.getItem(PM_TREE_STATE_KEY);
    if (!raw) return { ...DEFAULT_PM_TREE_STATE, expandedFolders: {} };
    const parsed = JSON.parse(raw) as Partial<ProjectManagerTreeState> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PM_TREE_STATE, expandedFolders: {} };
    }
    const expandedFolders: Record<string, boolean> = {};
    if (parsed.expandedFolders && typeof parsed.expandedFolders === 'object') {
      for (const [key, val] of Object.entries(parsed.expandedFolders)) {
        if (typeof key === 'string' && key.trim() && typeof val === 'boolean') {
          expandedFolders[key] = val;
        }
      }
    }
    const viewFilter: ProjectManagerViewFilter =
      parsed.viewFilter === 'favorites' || parsed.viewFilter === 'folder'
        ? parsed.viewFilter
        : 'all';
    const activeFolderFilterId =
      typeof parsed.activeFolderFilterId === 'string' && parsed.activeFolderFilterId.trim()
        ? parsed.activeFolderFilterId.trim()
        : 'general';
    return {
      expandedFolders,
      viewFilter,
      activeFolderFilterId,
    };
  } catch {
    return { ...DEFAULT_PM_TREE_STATE, expandedFolders: {} };
  }
}

export function saveProjectManagerTreeState(state: ProjectManagerTreeState): void {
  try {
    const sanitizedExpanded: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(state.expandedFolders || {})) {
      if (typeof key === 'string' && key.trim() && typeof val === 'boolean') {
        sanitizedExpanded[key] = val;
      }
    }
    const payload: ProjectManagerTreeState = {
      expandedFolders: sanitizedExpanded,
      viewFilter:
        state.viewFilter === 'favorites' || state.viewFilter === 'folder'
          ? state.viewFilter
          : 'all',
      activeFolderFilterId:
        typeof state.activeFolderFilterId === 'string' && state.activeFolderFilterId.trim()
          ? state.activeFolderFilterId.trim()
          : 'general',
    };
    localStorage.setItem(PM_TREE_STATE_KEY, JSON.stringify(payload));
  } catch {
    // Ignorar error de cuota en localStorage
  }
}

// V1.11.18: Deduplicación en vuelo de lecturas IPC/HTTP para evitar llamadas redundantes
let inFlightFoldersPromise: Promise<FolderRecord[]> | null = null;
let inFlightSummariesPromise: Promise<ProjectSummary[]> | null = null;
const inFlightLoadProjectPromises = new Map<string, Promise<WhiteboardProject | null>>();
const inFlightSnapshotsPromises = new Map<string, Promise<ProjectSnapshotMeta[]>>();

export function invalidateProjectReadCache(projectId?: string): void {
  inFlightSummariesPromise = null;
  if (projectId) {
    inFlightLoadProjectPromises.delete(projectId);
    inFlightSnapshotsPromises.delete(projectId);
  } else {
    inFlightLoadProjectPromises.clear();
    inFlightSnapshotsPromises.clear();
  }
}

export function invalidateFolderReadCache(): void {
  inFlightFoldersPromise = null;
}

interface StoredSnapshot {
  snapshotId: string;
  projectId: string;
  savedAt: number;
  snapshotKind?: 'auto' | 'manual';
  project: WhiteboardProject;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        const snapStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'snapshotId' });
        snapStore.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CUSTOM_BLOCKS)) {
        db.createObjectStore(STORE_CUSTOM_BLOCKS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Clave de persistencia para las secciones abiertas en el acordeón de Configuración
const SETTINGS_OPEN_SECTIONS_KEY = 'abaco_settings_open_sections_v1';

// V1.11.8-5: Ranuras personalizables por defecto para la paleta rápida
export const DEFAULT_CUSTOM_COLOR_SWATCHES: string[] = [
  '#0f172a',
  '#2563eb',
  '#dc2626',
  '#059669',
];

// V1.11.8-14: Valores por defecto para el tema "Personalizado"
export const DEFAULT_CUSTOM_THEME_COLORS: CustomThemeColors = {
  background: '#f8fafc',
  accent: '#2563eb',
  text: '#0f172a',
};

// Valores predeterminados de configuración general (incluye color del lienzo automático)
export const defaultSettings: AppSettings = {
  theme: 'light',
  canvasBgMode: 'auto',
  canvasBgCustomColor: '#ffffff',
  adaptStrokeColorsToCanvasBg: false,
  autoSaveEnabled: true,
  autoSaveIntervalSec: 12,
  pressureSensitivity: true,
  defaultGridSize: 28,
  cursorSize: 28,
  cursorColor: 'auto',
  spellcheckEnabled: true,
  spellcheckDefaultLang: 'es',
  wheelScrollSheets: true,
  customColorSwatches: [...DEFAULT_CUSTOM_COLOR_SWATCHES],
  customThemeColors: { ...DEFAULT_CUSTOM_THEME_COLORS },
};

const VALID_THEMES = new Set([
  'light',
  'dark',
  'warm',
  'cool',
  'nature',
  'blueprint',
  'sepia',
  'neon',
  'custom',
]);

const VALID_CANVAS_BG_MODES = new Set([
  'auto',
  'white',
  'graphite',
  'chalkboard',
  'cream',
  'custom',
]);

// Valida formato hexadecimal de 6 dígitos (#RRGGBB) para color personalizado
function isValidHex6(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return defaultSettings;
    const parsed = JSON.parse(raw);
    const merged = { ...defaultSettings, ...parsed };
    // V1.11.8-14: Fallback silencioso al tema por defecto si estaba guardado 'aurora' u otro inválido
    if (!VALID_THEMES.has(merged.theme)) {
      merged.theme = 'light';
    }
    if (!VALID_CANVAS_BG_MODES.has(merged.canvasBgMode)) {
      merged.canvasBgMode = 'auto';
    }
    merged.canvasBgCustomColor = isValidHex6(merged.canvasBgCustomColor)
      ? merged.canvasBgCustomColor.trim()
      : '#ffffff';
    merged.adaptStrokeColorsToCanvasBg = Boolean(merged.adaptStrokeColorsToCanvasBg);
    // V1.11.8-15: Normaliza tamaño base de cuadrícula en rango [8, 100]
    merged.defaultGridSize =
      typeof merged.defaultGridSize === 'number' && Number.isFinite(merged.defaultGridSize)
        ? Math.max(8, Math.min(100, Math.round(merged.defaultGridSize)))
        : 28;
    merged.cursorSize =
      typeof merged.cursorSize === 'number' && Number.isFinite(merged.cursorSize)
        ? Math.max(20, Math.min(48, Math.round(merged.cursorSize)))
        : 28;
    if (typeof merged.cursorColor !== 'string' || !merged.cursorColor.trim()) {
      merged.cursorColor = 'auto';
    }
    merged.spellcheckEnabled =
      typeof merged.spellcheckEnabled === 'boolean' ? merged.spellcheckEnabled : true;
    merged.spellcheckDefaultLang =
      merged.spellcheckDefaultLang === 'en-US' ||
      merged.spellcheckDefaultLang === 'es-MX' ||
      merged.spellcheckDefaultLang === 'es'
        ? merged.spellcheckDefaultLang
        : 'es';
    merged.wheelScrollSheets =
      typeof merged.wheelScrollSheets === 'boolean' ? merged.wheelScrollSheets : true;
    // V1.11.8-5: Normaliza exactamente 4 ranuras de color personalizadas válidas
    const rawCustom = Array.isArray(parsed.customColorSwatches) ? parsed.customColorSwatches : [];
    merged.customColorSwatches = DEFAULT_CUSTOM_COLOR_SWATCHES.map((fallback, idx) =>
      isValidHex6(rawCustom[idx]) ? rawCustom[idx].trim().toLowerCase() : fallback
    );
    // V1.11.8-14: Normaliza los 3 colores del tema Personalizado
    const rawCustomTheme =
      parsed.customThemeColors && typeof parsed.customThemeColors === 'object'
        ? (parsed.customThemeColors as Partial<CustomThemeColors>)
        : {};
    merged.customThemeColors = {
      background: isValidHex6(rawCustomTheme.background)
        ? rawCustomTheme.background.trim().toLowerCase()
        : DEFAULT_CUSTOM_THEME_COLORS.background,
      accent: isValidHex6(rawCustomTheme.accent)
        ? rawCustomTheme.accent.trim().toLowerCase()
        : DEFAULT_CUSTOM_THEME_COLORS.accent,
      text: isValidHex6(rawCustomTheme.text)
        ? rawCustomTheme.text.trim().toLowerCase()
        : DEFAULT_CUSTOM_THEME_COLORS.text,
    };
    return merged;
  } catch {
    return defaultSettings;
  }
}

export function saveSettings(settings: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

// Carga las secciones abiertas del panel de configuración; por defecto solo abre la primera ('appearance')
export function loadSettingsOpenSections(
  validIds: readonly string[],
  defaultOpenIds: readonly string[] = ['appearance']
): string[] {
  try {
    const raw = localStorage.getItem(SETTINGS_OPEN_SECTIONS_KEY);
    if (raw === null) return [...defaultOpenIds];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...defaultOpenIds];
    const validSet = new Set(validIds);
    return parsed.filter((id): id is string => typeof id === 'string' && validSet.has(id));
  } catch {
    return [...defaultOpenIds];
  }
}

// Guarda en localStorage la lista actual de secciones desplegadas en Configuración
export function saveSettingsOpenSections(openIds: string[]): void {
  try {
    localStorage.setItem(SETTINGS_OPEN_SECTIONS_KEY, JSON.stringify(openIds));
  } catch {
    // Ignorar error de cuota en almacenamiento local
  }
}

const SHEET_WHEEL_HINT_DISMISSED_KEY = 'abaco_sheet_wheel_hint_dismissed_v1';

// Indica si el usuario ya cerró la sugerencia discreta de navegación con rueda en hojas fijas
export function loadSheetWheelHintDismissed(): boolean {
  try {
    return localStorage.getItem(SHEET_WHEEL_HINT_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

// Marca como cerrada de forma permanente la sugerencia discreta de rueda en hojas fijas
export function saveSheetWheelHintDismissed(): void {
  try {
    localStorage.setItem(SHEET_WHEEL_HINT_DISMISSED_KEY, '1');
  } catch {
    // Ignorar error de almacenamiento local
  }
}

export function getLastOpenedProjectId(): string | null {
  try {
    return localStorage.getItem(LAST_PROJECT_KEY);
  } catch {
    return null;
  }
}

export function getRecentOpenedProjectIds(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_KEY);
    if (!raw) {
      const last = getLastOpenedProjectId();
      return last ? [last] : [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

export function recordRecentOpenedProjectId(id: string): void {
  if (!id) return;
  try {
    const prev = getRecentOpenedProjectIds().filter((existing) => existing !== id);
    const next = [id, ...prev].slice(0, 6);
    localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(next));
  } catch {
    // Ignorar fallo de cuota en localStorage
  }
}

export function setLastOpenedProjectId(id: string): void {
  try {
    localStorage.setItem(LAST_PROJECT_KEY, id);
    recordRecentOpenedProjectId(id);
  } catch {
    // Ignorar fallo de cuota en localStorage
  }
}

export function getLastBackupTimestamp(): number | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_AT_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? num : null;
  } catch {
    return null;
  }
}

export function setLastBackupTimestamp(ts = Date.now()): void {
  try {
    if (Number.isFinite(ts) && ts > 0) {
      localStorage.setItem(LAST_BACKUP_AT_KEY, String(Math.round(ts)));
    }
  } catch {
    // Ignorar fallo de cuota en localStorage
  }
}

export async function getLocalStorageUsageBytes(): Promise<number> {
  try {
    const [projects, snapshots] = await Promise.all([
      idbGetAll<WhiteboardProject>(STORE_PROJECTS),
      idbGetAll<StoredSnapshot>(STORE_SNAPSHOTS),
    ]);
    let total = 0;
    for (const p of projects) {
      total += new Blob([JSON.stringify(p)]).size;
    }
    for (const s of snapshots) {
      total += new Blob([JSON.stringify(s)]).size;
    }
    return total;
  } catch {
    return 0;
  }
}

interface CachedViewportEntry {
  panX: number;
  panY: number;
  zoom: number;
}

interface CachedProjectViewports {
  updatedAt: number;
  activeBoardId: string;
  viewports: Record<string, CachedViewportEntry>;
}

function readViewportCacheMap(): Record<string, CachedProjectViewports> {
  try {
    const raw = localStorage.getItem(VIEWPORT_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedProjectViewports>) : {};
  } catch {
    return {};
  }
}

function writeViewportCacheMap(map: Record<string, CachedProjectViewports>): void {
  try {
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt || 0) - (a[1]?.updatedAt || 0))
      .slice(0, MAX_CACHED_VIEWPORT_PROJECTS);
    localStorage.setItem(VIEWPORT_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignorar error de cuota en localStorage
  }
}

// Guarda de forma síncrona el zoom/pan de cada tablero del proyecto para sobrevivir cierres abruptos
export function saveProjectViewportCacheSync(project: WhiteboardProject): void {
  if (!project?.id || !Array.isArray(project.boards)) return;
  const viewports: Record<string, CachedViewportEntry> = {};
  for (const board of project.boards) {
    if (!board?.id || !board.viewport) continue;
    const { panX, panY, zoom } = board.viewport;
    if (
      Number.isFinite(panX) &&
      Number.isFinite(panY) &&
      Number.isFinite(zoom) &&
      zoom > 0
    ) {
      viewports[board.id] = { panX, panY, zoom };
    }
  }
  const map = readViewportCacheMap();
  map[project.id] = {
    updatedAt:
      typeof project.updatedAt === 'number' && Number.isFinite(project.updatedAt)
        ? project.updatedAt
        : Date.now(),
    activeBoardId: project.activeBoardId,
    viewports,
  };
  writeViewportCacheMap(map);
}

export function deleteProjectViewportCacheSync(projectId: string): void {
  if (!projectId) return;
  const map = readViewportCacheMap();
  if (projectId in map) {
    delete map[projectId];
    writeViewportCacheMap(map);
  }
}

export function applyCachedViewportsToProject(project: WhiteboardProject): WhiteboardProject {
  if (!project?.id || !Array.isArray(project.boards)) return project;
  const map = readViewportCacheMap();
  const cached = map[project.id];
  if (!cached || cached.updatedAt < (project.updatedAt || 0)) {
    return project;
  }

  let changed = false;
  const nextBoards = project.boards.map((board) => {
    const vp = cached.viewports?.[board.id];
    if (
      vp &&
      Number.isFinite(vp.panX) &&
      Number.isFinite(vp.panY) &&
      Number.isFinite(vp.zoom) &&
      vp.zoom > 0 &&
      (vp.panX !== board.viewport.panX ||
        vp.panY !== board.viewport.panY ||
        vp.zoom !== board.viewport.zoom)
    ) {
      changed = true;
      return { ...board, viewport: { panX: vp.panX, panY: vp.panY, zoom: vp.zoom } };
    }
    return board;
  });

  const nextActiveBoardId =
    cached.activeBoardId && nextBoards.some((b) => b.id === cached.activeBoardId)
      ? cached.activeBoardId
      : project.activeBoardId;

  if (!changed && nextActiveBoardId === project.activeBoardId) {
    return project;
  }

  return {
    ...project,
    activeBoardId: nextActiveBoardId,
    boards: nextBoards,
    updatedAt: Math.max(project.updatedAt || 0, cached.updatedAt),
  };
}

const DEFAULT_FOLDERS: FolderRecord[] = [
  { id: 'general', name: 'General', createdAt: 1700000000000 },
  { id: 'clases', name: 'Clases y Apuntes', createdAt: 1700000000001 },
  { id: 'diagramas', name: 'Diagramas Técnicos', createdAt: 1700000000002 },
];

function canSyncWithLocalServer(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.protocol === 'http:' || window.location.protocol === 'https:';
}

export async function listFolders(): Promise<FolderRecord[]> {
  if (inFlightFoldersPromise) {
    return inFlightFoldersPromise;
  }
  const task = (async () => {
    if (canSyncWithLocalServer()) {
      try {
        const res = await fetch('/api/folders');
        if (res.ok) {
          const data: FolderRecord[] = await res.json();
          for (const f of data) {
            await idbPut(STORE_FOLDERS, f).catch(() => {});
          }
          return data.length > 0 ? data : DEFAULT_FOLDERS;
        }
      } catch {
        // Offline fallback to IndexedDB
      }
    }
    const local = await idbGetAll<FolderRecord>(STORE_FOLDERS);
    if (local.length === 0) {
      for (const f of DEFAULT_FOLDERS) {
        await idbPut(STORE_FOLDERS, f);
      }
      return DEFAULT_FOLDERS;
    }
    return local;
  })().finally(() => {
    if (inFlightFoldersPromise === task) {
      inFlightFoldersPromise = null;
    }
  });
  inFlightFoldersPromise = task;
  return task;
}

export async function createFolder(name: string): Promise<FolderRecord> {
  const cleanName = sanitizeFileSystemDisplayName(name);
  const folder: FolderRecord = {
    id: `fld_${Date.now().toString(36)}`,
    name: cleanName || name.trim(),
    createdAt: Date.now(),
  };
  await idbPut(STORE_FOLDERS, folder);
  invalidateFolderReadCache();
  if (canSyncWithLocalServer()) {
    try {
      await fetch('/api/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(folder),
      });
    } catch {
      // Offline safe
    }
  }
  return folder;
}

export async function renameFolder(id: string, nextName: string): Promise<FolderRecord> {
  const cleanName = sanitizeFileSystemDisplayName(nextName);
  if (!cleanName) {
    throw new Error('El nombre de la carpeta no puede estar vacío.');
  }
  const existing = await idbGet<FolderRecord>(STORE_FOLDERS, id);
  const updated: FolderRecord = existing
    ? { ...existing, name: cleanName }
    : { id, name: cleanName, createdAt: Date.now() };
  await idbPut(STORE_FOLDERS, updated);
  invalidateFolderReadCache();
  if (canSyncWithLocalServer()) {
    try {
      const res = await fetch(`/api/folders/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanName }),
      });
      if (res.ok) {
        const serverFolder = (await res.json()) as FolderRecord;
        await idbPut(STORE_FOLDERS, serverFolder).catch(() => {});
        return serverFolder;
      }
    } catch {
      // Offline safe
    }
  }
  return updated;
}

export async function deleteFolder(id: string): Promise<void> {
  await idbDelete(STORE_FOLDERS, id);
  invalidateFolderReadCache();
  if (canSyncWithLocalServer()) {
    try {
      await fetch(`/api/folders/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Offline safe
    }
  }
}

export async function listProjectSummaries(): Promise<ProjectSummary[]> {
  if (inFlightSummariesPromise) {
    return inFlightSummariesPromise;
  }
  const task = (async () => {
    const localProjects = await idbGetAll<WhiteboardProject>(STORE_PROJECTS);
    const map = new Map<string, ProjectSummary>();

    for (const p of localProjects) {
      const sizeBytes = new Blob([JSON.stringify(p)]).size;
      map.set(p.id, {
        id: p.id,
        name: p.name,
        folderId: p.folderId || 'general',
        color: p.color,
        favorite: Boolean(p.favorite),
        boardCount: p.boards.length,
        updatedAt: p.updatedAt,
        createdAt: p.createdAt,
        sizeBytes,
      });
    }

    if (canSyncWithLocalServer()) {
      try {
        const res = await fetch('/api/projects');
        if (res.ok) {
          const serverList: ProjectSummary[] = await res.json();
          for (const s of serverList) {
            const existing = map.get(s.id);
            if (!existing || s.updatedAt > existing.updatedAt) {
              map.set(s.id, { ...s, folderId: s.folderId || 'general' });
            }
          }
        }
      } catch {
        // Offline fallback uses local IndexedDB
      }
    }

    return Array.from(map.values()).sort((a, b) => b.updatedAt - a.updatedAt);
  })().finally(() => {
    if (inFlightSummariesPromise === task) {
      inFlightSummariesPromise = null;
    }
  });
  inFlightSummariesPromise = task;
  return task;
}

export interface SaveProjectOptions {
  skipVersionTrim?: boolean;
  snapshotKind?: 'auto' | 'manual';
  /** Permite pruebas o simulación controlada de error al guardar historial sin perder versiones previas */
  __simulateSnapshotWriteFailure?: boolean;
}

export interface SaveProjectResult {
  project: WhiteboardProject;
  snapshotSaved: boolean;
  snapshotError: string | null;
  evictedSnapshots: ProjectSnapshotMeta[];
  storageError: string | null;
}

export interface RestoreSnapshotResult {
  ok: boolean;
  restoredProject: WhiteboardProject | null;
  checkpointSaved: boolean;
  evictedSnapshots: ProjectSnapshotMeta[];
  warningMessage: string | null;
}

let snapshotSeqCounter = 0;

function createUniqueSnapshotId(ts: number): string {
  snapshotSeqCounter = (snapshotSeqCounter + 1) % 10000;
  return `snap_${ts}_${snapshotSeqCounter.toString().padStart(4, '0')}`;
}

function normalizeSnapshotMeta(raw: Partial<StoredSnapshot> | Partial<ProjectSnapshotMeta> | null | undefined): ProjectSnapshotMeta | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const snapId = typeof raw.snapshotId === 'string' ? raw.snapshotId.trim() : '';
    if (!snapId) return null;
    const proj = 'project' in raw ? (raw.project as Partial<WhiteboardProject> | undefined) : undefined;
    const rawSavedAt =
      typeof raw.savedAt === 'number' && Number.isFinite(raw.savedAt)
        ? raw.savedAt
        : typeof proj?.updatedAt === 'number' && Number.isFinite(proj.updatedAt)
        ? proj.updatedAt
        : 0;
    const boardCount =
      'boardCount' in raw && typeof raw.boardCount === 'number' && Number.isFinite(raw.boardCount)
        ? Math.max(0, raw.boardCount)
        : Array.isArray(proj?.boards)
        ? proj.boards.length
        : 0;
    const name =
      'name' in raw && typeof raw.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : typeof proj?.name === 'string' && proj.name.trim()
        ? proj.name.trim()
        : 'Proyecto sin título';
    const rawSize =
      'sizeBytes' in raw && typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes)
        ? raw.sizeBytes
        : proj
        ? new Blob([JSON.stringify(proj)]).size
        : undefined;
    const snapshotKind: 'auto' | 'manual' =
      'snapshotKind' in raw && raw.snapshotKind === 'manual' ? 'manual' : 'auto';
    return {
      snapshotId: snapId,
      savedAt: rawSavedAt,
      boardCount,
      name,
      sizeBytes: rawSize,
      snapshotKind,
    };
  } catch {
    return null;
  }
}

// Selecciona las versiones más recientes a conservar y las más antiguas a eliminar (FIFO)
export function selectSnapshotsToKeepAndEvict<
  T extends { snapshotId: string; savedAt: number }
>(
  snapshots: T[],
  maxVersions = MAX_PROJECT_VERSIONS,
  protectedSnapshotId?: string
): { keep: T[]; evict: T[] } {
  const validLimit = Math.max(1, maxVersions);
  const sortedDesc = [...snapshots].sort((a, b) => {
    const timeDiff = (b.savedAt || 0) - (a.savedAt || 0);
    if (timeDiff !== 0) return timeDiff;
    if (protectedSnapshotId) {
      if (a.snapshotId === protectedSnapshotId && b.snapshotId !== protectedSnapshotId) return -1;
      if (b.snapshotId === protectedSnapshotId && a.snapshotId !== protectedSnapshotId) return 1;
    }
    return b.snapshotId.localeCompare(a.snapshotId);
  });

  const keep = sortedDesc.slice(0, validLimit);
  const evict = sortedDesc
    .slice(validLimit)
    .sort((a, b) => (a.savedAt || 0) - (b.savedAt || 0));
  return { keep, evict };
}

async function deleteSnapshotEverywhere(projectId: string, snapshotId: string): Promise<void> {
  try {
    await idbDelete(STORE_SNAPSHOTS, snapshotId);
  } catch {
    // Ignorar fallo individual al limpiar snapshot en IndexedDB
  }
  if (canSyncWithLocalServer()) {
    try {
      await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapshotId)}`,
        { method: 'DELETE' }
      );
    } catch {
      // Modo sin conexión seguro
    }
  }
}

export async function saveProjectDetailed(
  project: WhiteboardProject,
  createSnapshot = false,
  options: SaveProjectOptions = {}
): Promise<SaveProjectResult> {
  const now = Date.now();
  const updated: WhiteboardProject = {
    ...project,
    appVersion: APP_VERSION,
    updatedAt: now,
  };

  let storageError: string | null = null;
  try {
    await idbPut(STORE_PROJECTS, updated);
    invalidateProjectReadCache(updated.id);
    setLastOpenedProjectId(updated.id);
    saveProjectViewportCacheSync(updated);
  } catch (err) {
    console.error('[Ábaco] Error al guardar el proyecto localmente:', err);
    storageError =
      'No se pudo guardar el proyecto en el almacenamiento local (posible falta de espacio).';
    return {
      project: updated,
      snapshotSaved: false,
      snapshotError: createSnapshot
        ? 'No se pudo guardar la versión en el historial; las versiones anteriores siguen intactas.'
        : null,
      evictedSnapshots: [],
      storageError,
    };
  }

  let snapshotSaved = false;
  let snapshotError: string | null = null;
  let evictedSnapshots: ProjectSnapshotMeta[] = [];
  let createdSnapId: string | undefined;

  if (createSnapshot) {
    // Paso 1: Guardar la nueva versión ANTES de eliminar cualquier versión antigua
    const snapId = createUniqueSnapshotId(now);
    const snap: StoredSnapshot = {
      snapshotId: snapId,
      projectId: updated.id,
      savedAt: now,
      snapshotKind: options.snapshotKind === 'manual' ? 'manual' : 'auto',
      project: JSON.parse(JSON.stringify(updated)) as WhiteboardProject,
    };
    try {
      if (options.__simulateSnapshotWriteFailure) {
        throw new Error('Simulated snapshot storage quota failure');
      }
      await idbPut(STORE_SNAPSHOTS, snap);
      snapshotSaved = true;
      createdSnapId = snapId;
    } catch (err) {
      console.error('[Ábaco] Error al guardar versión en historial:', err);
      snapshotError =
        'No se pudo guardar la nueva versión en el historial (almacenamiento lleno o no disponible). Las versiones anteriores permanecen intactas.';
    }
  }

  // Paso 2: Sincronizar con el servidor local si aplica (solo crea snapshot en servidor si el guardado local tuvo éxito)
  if (canSyncWithLocalServer()) {
    try {
      const query = new URLSearchParams({
        snapshot: String(Boolean(createSnapshot && snapshotSaved)),
      });
      if (createdSnapId) {
        query.set('snapshotId', createdSnapId);
        query.set('snapshotKind', options.snapshotKind === 'manual' ? 'manual' : 'auto');
      }
      await fetch(`/api/projects/${encodeURIComponent(updated.id)}?${query.toString()}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated),
      });
    } catch {
      // Modo sin conexión: IndexedDB ya persistió el proyecto y la instantánea
    }
  }

  // Paso 3: Aplicar regla FIFO (máximo 5 versiones) únicamente si no hubo error de guardado
  const shouldTrim =
    (createSnapshot && snapshotSaved) || (!createSnapshot && !options.skipVersionTrim);

  if (shouldTrim) {
    try {
      const allSnapshots = await listSnapshots(updated.id);
      if (allSnapshots.length > MAX_PROJECT_VERSIONS) {
        const { evict } = selectSnapshotsToKeepAndEvict(
          allSnapshots,
          MAX_PROJECT_VERSIONS,
          createdSnapId
        );
        for (const oldSnap of evict) {
          await deleteSnapshotEverywhere(updated.id, oldSnap.snapshotId);
        }
        evictedSnapshots = evict;
      }
    } catch (err) {
      console.error('[Ábaco] Error al depurar versiones antiguas:', err);
      if (!snapshotError) {
        snapshotError =
          'Se guardó el proyecto, pero ocurrió un aviso al actualizar el límite del historial.';
      }
    }
  }

  return {
    project: updated,
    snapshotSaved,
    snapshotError,
    evictedSnapshots,
    storageError,
  };
}

export async function saveProject(
  project: WhiteboardProject,
  createSnapshot = false,
  options?: SaveProjectOptions
): Promise<WhiteboardProject> {
  const res = await saveProjectDetailed(project, createSnapshot, options);
  return res.project;
}

export async function loadProject(id: string): Promise<WhiteboardProject | null> {
  if (!id) return null;
  const existing = inFlightLoadProjectPromises.get(id);
  if (existing) return existing;

  const task = (async () => {
    const local = await idbGet<WhiteboardProject>(STORE_PROJECTS, id);
    if (canSyncWithLocalServer()) {
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(id)}`);
        if (res.ok) {
          const serverProj: WhiteboardProject = await res.json();
          if (!local || serverProj.updatedAt >= local.updatedAt) {
            await idbPut(STORE_PROJECTS, serverProj);
            return applyCachedViewportsToProject(validateAndNormalizeProject(serverProj).project);
          }
        }
      } catch {
        // Offline safe
      }
    }
    return local ? applyCachedViewportsToProject(validateAndNormalizeProject(local).project) : null;
  })().finally(() => {
    if (inFlightLoadProjectPromises.get(id) === task) {
      inFlightLoadProjectPromises.delete(id);
    }
  });
  inFlightLoadProjectPromises.set(id, task);
  return task;
}

export async function deleteProject(id: string): Promise<void> {
  invalidateProjectReadCache(id);
  deleteProjectViewportCacheSync(id);
  await idbDelete(STORE_PROJECTS, id);
  try {
    const allLocal = await idbGetAll<StoredSnapshot>(STORE_SNAPSHOTS);
    for (const s of allLocal) {
      if (s?.projectId === id && s?.snapshotId) {
        await idbDelete(STORE_SNAPSHOTS, s.snapshotId).catch(() => {});
      }
    }
  } catch {
    // Ignorar error al limpiar instantáneas locales del proyecto eliminado
  }
  if (canSyncWithLocalServer()) {
    try {
      await fetch(`/api/projects/${encodeURIComponent(id)}`, { method: 'DELETE' });
    } catch {
      // Offline safe
    }
  }
}

export async function listSnapshots(projectId: string): Promise<ProjectSnapshotMeta[]> {
  if (!projectId) return [];
  const existing = inFlightSnapshotsPromises.get(projectId);
  if (existing) return existing;

  const task = (async () => {
    const localMap = new Map<string, ProjectSnapshotMeta>();

    try {
      const allLocal = await idbGetAll<StoredSnapshot>(STORE_SNAPSHOTS);
      for (const s of allLocal) {
        if (!s || s.projectId !== projectId) continue;
        const normalized = normalizeSnapshotMeta(s);
        if (normalized) {
          localMap.set(normalized.snapshotId, normalized);
        }
      }
    } catch (err) {
      console.error('[Ábaco] Error al leer historial local de versiones:', err);
    }

    if (canSyncWithLocalServer()) {
      try {
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/snapshots`);
        if (res.ok) {
          const serverSnaps: unknown = await res.json();
          if (Array.isArray(serverSnaps)) {
            for (const s of serverSnaps) {
              const normalized = normalizeSnapshotMeta(s as Partial<ProjectSnapshotMeta>);
              if (normalized) {
                localMap.set(normalized.snapshotId, normalized);
              }
            }
          }
        }
      } catch {
        // Offline safe
      }
    }

    return Array.from(localMap.values()).sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
  })().finally(() => {
    if (inFlightSnapshotsPromises.get(projectId) === task) {
      inFlightSnapshotsPromises.delete(projectId);
    }
  });
  inFlightSnapshotsPromises.set(projectId, task);
  return task;
}

export async function loadSnapshot(
  projectId: string,
  snapshotId: string
): Promise<WhiteboardProject | null> {
  try {
    const local = await idbGet<StoredSnapshot>(STORE_SNAPSHOTS, snapshotId);
    if (local && local.project && typeof local.project === 'object') {
      return validateAndNormalizeProject(local.project).project;
    }
  } catch (err) {
    console.error('[Ábaco] Error al cargar versión local:', err);
  }

  if (canSyncWithLocalServer()) {
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(projectId)}/snapshots/${encodeURIComponent(snapshotId)}`
      );
      if (res.ok) {
        const data = await res.json();
        return data?.project && typeof data.project === 'object'
          ? validateAndNormalizeProject(data.project as WhiteboardProject).project
          : null;
      }
    } catch {
      // Offline safe
    }
  }
  return null;
}

// Restaura una versión guardando primero el estado actual como punto de control recuperable (máx 5 FIFO)
export async function restoreSnapshotWithCheckpoint(
  currentProject: WhiteboardProject,
  snapshotId: string,
  options: SaveProjectOptions = {}
): Promise<RestoreSnapshotResult> {
  try {
    const restored = await loadSnapshot(currentProject.id, snapshotId);
    if (!restored) {
      return {
        ok: false,
        restoredProject: null,
        checkpointSaved: false,
        evictedSnapshots: [],
        warningMessage: 'No se pudo cargar la versión seleccionada o sus datos están incompletos.',
      };
    }

    // Guarda el estado actual como punto de control antes de restaurar (si hay espacio)
    let checkpointSaved = false;
    let evictedSnapshots: ProjectSnapshotMeta[] = [];
    let checkpointWarning: string | null = null;
    try {
      const checkpointRes = await saveProjectDetailed(currentProject, true, options);
      checkpointSaved = checkpointRes.snapshotSaved;
      evictedSnapshots = checkpointRes.evictedSnapshots;
      checkpointWarning = checkpointRes.snapshotError;
    } catch {
      checkpointWarning =
        'Se restauró la versión, aunque no fue posible guardar el punto de control previo.';
    }

    const activeRes = await saveProjectDetailed(restored, false, {
      skipVersionTrim: true,
    });
    return {
      ok: !activeRes.storageError,
      restoredProject: activeRes.project,
      checkpointSaved,
      evictedSnapshots,
      warningMessage: activeRes.storageError || checkpointWarning,
    };
  } catch (err) {
    console.error('[Ábaco] Error al restaurar versión:', err);
    return {
      ok: false,
      restoredProject: null,
      checkpointSaved: false,
      evictedSnapshots: [],
      warningMessage:
        'Ocurrió un error al restaurar la versión. Las demás versiones se mantienen intactas.',
    };
  }
}

export async function exportAllBackupJson(): Promise<string> {
  const folders = await listFolders();
  const summaries = await listProjectSummaries();
  const projects: WhiteboardProject[] = [];
  for (const s of summaries) {
    const p = await loadProject(s.id);
    if (p) projects.push(p);
  }
  const exportedAt = Date.now();
  setLastBackupTimestamp(exportedAt);
  return JSON.stringify(
    {
      format: 'abaco-pizarra-backup-v1',
      appVersion: APP_VERSION,
      exportedAt,
      folders,
      projects,
    },
    null,
    2
  );
}

export async function restoreBackupJson(rawJson: string): Promise<number> {
  const parsed = JSON.parse(rawJson);
  if (Array.isArray(parsed.folders)) {
    for (const f of parsed.folders as FolderRecord[]) {
      await idbPut(STORE_FOLDERS, f);
    }
    invalidateFolderReadCache();
  }
  let count = 0;
  if (Array.isArray(parsed.projects)) {
    for (const p of parsed.projects as WhiteboardProject[]) {
      if (p && p.id && Array.isArray(p.boards)) {
        await saveProject(validateAndNormalizeProject(p).project, false);
        count++;
      }
    }
  }
  invalidateProjectReadCache();
  setLastBackupTimestamp(Date.now());
  return count;
}

function readCustomBlocksFallback(): CustomBlockRecord[] {
  try {
    const raw = localStorage.getItem(CUSTOM_BLOCKS_FALLBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomBlockRecord[]) : [];
  } catch {
    return [];
  }
}

function writeCustomBlocksFallback(blocks: CustomBlockRecord[]): void {
  try {
    localStorage.setItem(CUSTOM_BLOCKS_FALLBACK_KEY, JSON.stringify(blocks));
  } catch {
    // Ignorar error de cuota en localStorage
  }
}

export async function readRawCustomBlocks(): Promise<CustomBlockRecord[]> {
  try {
    const list = await idbGetAll<CustomBlockRecord>(STORE_CUSTOM_BLOCKS);
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
    const fallback = readCustomBlocksFallback();
    if (fallback.length > 0) {
      for (const blk of fallback) {
        await idbPut(STORE_CUSTOM_BLOCKS, blk).catch(() => {});
      }
      return fallback;
    }
    return list;
  } catch {
    return readCustomBlocksFallback();
  }
}

export async function putRawCustomBlock(block: CustomBlockRecord): Promise<void> {
  try {
    await idbPut(STORE_CUSTOM_BLOCKS, block);
    const all = await idbGetAll<CustomBlockRecord>(STORE_CUSTOM_BLOCKS);
    writeCustomBlocksFallback(all);
  } catch {
    const fallback = readCustomBlocksFallback().filter((b) => b.id !== block.id);
    fallback.push(block);
    writeCustomBlocksFallback(fallback);
  }
}

export async function deleteRawCustomBlock(blockId: string): Promise<void> {
  try {
    await idbDelete(STORE_CUSTOM_BLOCKS, blockId);
    const all = await idbGetAll<CustomBlockRecord>(STORE_CUSTOM_BLOCKS);
    writeCustomBlocksFallback(all);
  } catch {
    const fallback = readCustomBlocksFallback().filter((b) => b.id !== blockId);
    writeCustomBlocksFallback(fallback);
  }
}

