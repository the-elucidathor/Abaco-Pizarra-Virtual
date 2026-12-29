// V1.11.18 — Bloque 1: Gestor de Archivos con persistencia de árbol, sincronización estricta y renombrado inline
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  History,
  Home,
  MoreHorizontal,
  PanelLeft,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  Board,
  FolderRecord,
  ProjectSnapshotMeta,
  ProjectSummary,
  ProjectTabColor,
  WhiteboardProject,
} from '../../types/whiteboard';
import { type CadDraftingConfig, DEFAULT_CAD_CONFIG } from '../../types/cad';
import {
  createFolder,
  deleteFolder,
  deleteProject,
  exportAllBackupJson,
  getRecentOpenedProjectIds,
  invalidateProjectReadCache,
  listFolders,
  listProjectSummaries,
  listSnapshots,
  loadProject,
  loadProjectManagerTreeState,
  MAX_PROJECT_VERSIONS,
  type ProjectManagerViewFilter,
  renameFolder,
  restoreBackupJson,
  restoreSnapshotWithCheckpoint,
  sanitizeFileSystemDisplayName,
  saveProject,
  saveProjectDetailed,
  saveProjectManagerTreeState,
} from '../../services/storageService';
import { createEmptyBoard, createNewProject } from '../../data/defaultTemplates';
import { getPresetInfo, isFixedSizeBoard } from '../../utils/boardSizes';
import { formatBytes, formatDateTime, uid } from '../../utils/id';
import { BoardPreviewCanvas } from './BoardPreviewCanvas';
import {
  PmBoardRow,
  PmContextMenu,
  type PmContextMenuItem,
  type PmContextMenuState,
  PmFolderNode,
  PmInlineRenameInput,
  type PmInlineRenameTarget,
} from './ProjectManagerTreeNodes';

interface ProjectManagerModalProps {
  currentProject: WhiteboardProject;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  onSelectProject: (project: WhiteboardProject) => void;
  /** Actualización en vivo de metadatos/tableros del proyecto abierto sin limpiar undo/redo */
  onSyncOpenProject?: (project: WhiteboardProject) => void;
  onBeforeSwitchProject?: () => Promise<void>;
  onRequestNewProject?: (folderId: string) => void;
  onNotifyToast?: (message: string, kind?: 'info' | 'error') => void;
  onClose: () => void;
}

// Excepción única permitida para datos: paleta fija de 5 colores para pestañas de proyecto
export const PROJECT_TAB_COLORS: {
  id: ProjectTabColor;
  label: string;
  hex: string;
}[] = [
  { id: 'blue', label: 'Azul', hex: '#3b82f6' },
  { id: 'teal', label: 'Verde azulado', hex: '#14b8a6' },
  { id: 'pink', label: 'Rosa', hex: '#ec4899' },
  { id: 'orange', label: 'Naranja', hex: '#f97316' },
  { id: 'violet', label: 'Violeta', hex: '#8b5cf6' },
];

export function resolveProjectColorHex(
  projectId: string,
  color?: ProjectTabColor
): string {
  const explicit = color ? PROJECT_TAB_COLORS.find((c) => c.id === color) : undefined;
  if (explicit) return explicit.hex;
  let hash = 0;
  for (let i = 0; i < projectId.length; i += 1) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return PROJECT_TAB_COLORS[hash % PROJECT_TAB_COLORS.length].hex;
}

function formatCompactTimestamp(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return 'Fecha desconocida';
  const date = new Date(ts);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const timeStr = date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (isToday) {
    return `Hoy, ${timeStr}`;
  }
  const dayStr = date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
  });
  return `${dayStr}, ${timeStr}`;
}

function formatHeaderModifiedDate(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  const date = new Date(ts);
  return `${date.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })}, ${date.toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
  })}`;
}

function buildProjectSummaryFromFull(
  proj: WhiteboardProject,
  fallbackSize?: number
): ProjectSummary {
  let sizeBytes = fallbackSize;
  try {
    sizeBytes = new Blob([JSON.stringify(proj)]).size;
  } catch {
    // Mantener tamaño previo si falla la serialización
  }
  return {
    id: proj.id,
    name: proj.name,
    folderId: proj.folderId || 'general',
    color: proj.color,
    favorite: Boolean(proj.favorite),
    boardCount: Array.isArray(proj.boards) ? proj.boards.length : 0,
    updatedAt: proj.updatedAt,
    createdAt: proj.createdAt,
    sizeBytes,
  };
}

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  currentProject,
  settings,
  cadConfig = DEFAULT_CAD_CONFIG,
  onSelectProject,
  onSyncOpenProject,
  onBeforeSwitchProject,
  onRequestNewProject,
  onNotifyToast,
  onClose,
}) => {
  // V1.11.18: Restaurar síncronamente el estado persistido del árbol antes del primer render
  const initialTreeState = useMemo(() => loadProjectManagerTreeState(), []);

  const [tab, setTab] = useState<'projects' | 'versions'>('projects');
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [hasLoadedCatalog, setHasLoadedCatalog] = useState(false);

  const [selectedProjectId, setSelectedProjectId] = useState<string>(currentProject.id);
  const [loadedProjectMap, setLoadedProjectMap] = useState<Map<string, WhiteboardProject>>(() => {
    const m = new Map<string, WhiteboardProject>();
    m.set(currentProject.id, currentProject);
    return m;
  });
  const [loadingProjectId, setLoadingProjectId] = useState<string | null>(null);
  const [selectedBoardId, setSelectedBoardId] = useState<string>(currentProject.activeBoardId);
  const [snapshots, setSnapshots] = useState<ProjectSnapshotMeta[]>([]);
  const [snapshotsProjectId, setSnapshotsProjectId] = useState<string>('');

  const [viewFilter, setViewFilter] = useState<ProjectManagerViewFilter>(
    initialTreeState.viewFilter
  );
  const [activeFolderFilterId, setActiveFolderFilterId] = useState<string>(
    initialTreeState.activeFolderFilterId
  );
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>(
    initialTreeState.expandedFolders
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [boardSortAlpha, setBoardSortAlpha] = useState(false);

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingTarget, setRenamingTarget] = useState<PmInlineRenameTarget | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<PmContextMenuState | null>(null);

  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [recentIds, setRecentIds] = useState<string[]>(() => getRecentOpenedProjectIds());

  // Responsive sidebar toggle (< 900px)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  // Drag & drop states
  const [draggingProjectId, setDraggingProjectId] = useState<string | null>(null);
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [draggingBoardId, setDraggingBoardId] = useState<string | null>(null);
  const [dragOverBoardId, setDragOverBoardId] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const pizarraInputRef = useRef<HTMLInputElement>(null);
  const actionsMenuRef = useRef<HTMLDivElement>(null);
  const projectButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  // Secuenciadores para cancelar/descartar lecturas asíncronas desfasadas
  const refreshSeqRef = useRef(0);
  const loadProjectSeqRef = useRef(0);
  const snapshotsSeqRef = useRef(0);

  // Refs estables para callbacks memoizados
  const foldersRef = useRef(folders);
  foldersRef.current = folders;
  const projectsRef = useRef(projects);
  projectsRef.current = projects;
  const currentProjectRef = useRef(currentProject);
  currentProjectRef.current = currentProject;
  const viewFilterRef = useRef(viewFilter);
  viewFilterRef.current = viewFilter;
  const activeFolderFilterIdRef = useRef(activeFolderFilterId);
  activeFolderFilterIdRef.current = activeFolderFilterId;
  const loadedProjectMapRef = useRef(loadedProjectMap);
  loadedProjectMapRef.current = loadedProjectMap;
  const selectedProjectIdRef = useRef(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;
  const draggingBoardIdRef = useRef(draggingBoardId);
  draggingBoardIdRef.current = draggingBoardId;

  // Persistir inmediatamente cualquier cambio del árbol (expandido/colapsado + filtro activo)
  useEffect(() => {
    saveProjectManagerTreeState({
      expandedFolders,
      viewFilter,
      activeFolderFilterId,
    });
  }, [expandedFolders, viewFilter, activeFolderFilterId]);

  // Mantener la copia en memoria del proyecto abierto sincronizada
  useEffect(() => {
    setLoadedProjectMap((prev) => {
      if (prev.get(currentProject.id) === currentProject) return prev;
      const next = new Map(prev);
      next.set(currentProject.id, currentProject);
      return next;
    });
  }, [currentProject]);

  const syncOpenProjectInApp = useCallback(
    (updated: WhiteboardProject) => {
      if (updated.id !== currentProjectRef.current.id) return;
      if (onSyncOpenProject) {
        onSyncOpenProject(updated);
      } else {
        onSelectProject(updated);
      }
    },
    [onSyncOpenProject, onSelectProject]
  );

  const upsertProjectSummary = useCallback((summary: ProjectSummary) => {
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === summary.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = summary;
        return next;
      }
      return [summary, ...prev];
    });
  }, []);

  const cacheLoadedProject = useCallback((proj: WhiteboardProject) => {
    setLoadedProjectMap((prev) => {
      const next = new Map(prev);
      next.set(proj.id, proj);
      return next;
    });
  }, []);

  const refreshData = useCallback(async (focusProjectId?: string) => {
    const seq = ++refreshSeqRef.current;
    try {
      const targetSnapId =
        focusProjectId !== undefined ? focusProjectId : selectedProjectIdRef.current;
      const [fList, pList, sList] = await Promise.all([
        listFolders(),
        listProjectSummaries(),
        targetSnapId ? listSnapshots(targetSnapId) : Promise.resolve([] as ProjectSnapshotMeta[]),
      ]);
      if (seq !== refreshSeqRef.current) return;

      const safeFolders = Array.isArray(fList) ? fList : [];
      const safeProjects = Array.isArray(pList) ? pList : [];
      setFolders(safeFolders);
      setProjects(safeProjects);
      setHasLoadedCatalog(true);
      setRecentIds(getRecentOpenedProjectIds());

      if (targetSnapId && targetSnapId === selectedProjectIdRef.current) {
        setSnapshots(Array.isArray(sList) ? sList : []);
        setSnapshotsProjectId(targetSnapId);
      }

      // Reconciliación estricta del filtro si la carpeta guardada ya no existe
      if (
        viewFilterRef.current === 'folder' &&
        safeFolders.length > 0 &&
        !safeFolders.some((f) => f.id === activeFolderFilterIdRef.current)
      ) {
        setViewFilter('all');
        setActiveFolderFilterId('general');
      }

      // Preservar estrictamente true/false guardados; solo inicializar carpetas nuevas no vistas
      setExpandedFolders((prev) => {
        let changed = false;
        const next: Record<string, boolean> = { ...prev };
        for (const f of safeFolders) {
          if (typeof next[f.id] !== 'boolean') {
            next[f.id] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    } catch {
      if (seq === refreshSeqRef.current) {
        setStatusMessage('No se pudo actualizar completamente la lista local.');
        setHasLoadedCatalog(true);
      }
    }
  }, []);

  useEffect(() => {
    void refreshData(selectedProjectIdRef.current);
  }, [refreshData]);

  // Agrupación estricta de proyectos por folderId (una sola pasada memoizada)
  const projectsByFolderId = useMemo(() => {
    const map = new Map<string, ProjectSummary[]>();
    for (const f of folders) {
      map.set(f.id, []);
    }
    const validFolderIds = new Set(folders.map((f) => f.id));
    for (const p of projects) {
      const rawFolderId = p.folderId || 'general';
      const targetKey = validFolderIds.has(rawFolderId) || folders.length === 0 ? rawFolderId : 'general';
      const bucket = map.get(targetKey);
      if (bucket) {
        bucket.push(p);
      } else {
        map.set(targetKey, [p]);
      }
    }
    return map;
  }, [folders, projects]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    if (normalizedQuery) {
      return projects.filter((p) => p.name.toLowerCase().includes(normalizedQuery));
    }
    if (viewFilter === 'favorites') {
      return projects.filter((p) => Boolean(p.favorite));
    }
    if (viewFilter === 'folder') {
      return projectsByFolderId.get(activeFolderFilterId) || [];
    }
    return projects;
  }, [projects, projectsByFolderId, viewFilter, activeFolderFilterId, normalizedQuery]);

  // V1.11.18: El proyecto activo SIEMPRE está estrictamente acotado al alcance visible (filteredProjects)
  const activeProjectId = useMemo(() => {
    if (!hasLoadedCatalog) {
      // Mientras carga inicialmente el catálogo, mantener el proyecto abierto solo si no hay filtro de carpeta vacía
      return viewFilter === 'folder' ? '' : selectedProjectId;
    }
    if (filteredProjects.length === 0) return '';
    if (filteredProjects.some((p) => p.id === selectedProjectId)) {
      return selectedProjectId;
    }
    return filteredProjects[0].id;
  }, [hasLoadedCatalog, filteredProjects, selectedProjectId, viewFilter]);

  // Sincronizar selectedProjectId con activeProjectId cuando cambia el filtro o se vacía una carpeta
  useEffect(() => {
    if (!hasLoadedCatalog) return;
    if (activeProjectId !== selectedProjectId) {
      setSelectedProjectId(activeProjectId);
    }
  }, [hasLoadedCatalog, activeProjectId, selectedProjectId]);

  const activeProjectFull: WhiteboardProject | null = useMemo(() => {
    if (!activeProjectId) return null;
    const hit = loadedProjectMap.get(activeProjectId);
    if (hit && hit.id === activeProjectId) return hit;
    if (activeProjectId === currentProject.id) return currentProject;
    return null;
  }, [activeProjectId, loadedProjectMap, currentProject]);

  // Carga cancelable/race-safe del proyecto activo y sus snapshots
  useEffect(() => {
    if (!activeProjectId) {
      loadProjectSeqRef.current += 1;
      snapshotsSeqRef.current += 1;
      setLoadingProjectId(null);
      setSnapshots([]);
      setSnapshotsProjectId('');
      setSelectedBoardId('');
      return;
    }

    const snapSeq = ++snapshotsSeqRef.current;
    listSnapshots(activeProjectId)
      .then((sList) => {
        if (snapSeq !== snapshotsSeqRef.current) return;
        setSnapshots(Array.isArray(sList) ? sList : []);
        setSnapshotsProjectId(activeProjectId);
      })
      .catch(() => {
        if (snapSeq !== snapshotsSeqRef.current) return;
        setSnapshots([]);
        setSnapshotsProjectId(activeProjectId);
      });

    if (activeProjectId === currentProjectRef.current.id) {
      loadProjectSeqRef.current += 1;
      setLoadingProjectId(null);
      const openProj = currentProjectRef.current;
      setSelectedBoardId((prev) =>
        openProj.boards.some((b) => b.id === prev)
          ? prev
          : openProj.activeBoardId || openProj.boards[0]?.id || ''
      );
      return;
    }

    const cached = loadedProjectMapRef.current.get(activeProjectId);
    if (cached && cached.id === activeProjectId) {
      setLoadingProjectId(null);
      setSelectedBoardId((prev) =>
        cached.boards.some((b) => b.id === prev)
          ? prev
          : cached.activeBoardId || cached.boards[0]?.id || ''
      );
    } else {
      setLoadingProjectId(activeProjectId);
    }

    const projSeq = ++loadProjectSeqRef.current;
    loadProject(activeProjectId)
      .then((loaded) => {
        if (projSeq !== loadProjectSeqRef.current) return;
        setLoadingProjectId(null);
        if (!loaded || loaded.id !== activeProjectId) return;
        cacheLoadedProject(loaded);
        setSelectedBoardId((prev) =>
          loaded.boards.some((b) => b.id === prev)
            ? prev
            : loaded.activeBoardId || loaded.boards[0]?.id || ''
        );
      })
      .catch(() => {
        if (projSeq !== loadProjectSeqRef.current) return;
        setLoadingProjectId(null);
      });
  }, [activeProjectId, cacheLoadedProject]);

  // Mantener selectedBoardId coherente con activeProjectFull
  useEffect(() => {
    if (!activeProjectFull) return;
    if (!activeProjectFull.boards.some((b) => b.id === selectedBoardId)) {
      setSelectedBoardId(activeProjectFull.activeBoardId || activeProjectFull.boards[0]?.id || '');
    }
  }, [activeProjectFull, selectedBoardId]);

  // Cerrar menú overflow (⋯) al hacer clic fuera
  useEffect(() => {
    if (!actionsMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (actionsMenuRef.current && !actionsMenuRef.current.contains(e.target as Node)) {
        setActionsMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    return () => window.removeEventListener('mousedown', onPointerDown);
  }, [actionsMenuOpen]);

  // Atajos globales dentro del modal: Ctrl/Cmd+K y Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setTab('projects');
        setMobileSidebarOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (actionsMenuOpen) {
          setActionsMenuOpen(false);
          return;
        }
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
          return;
        }
        if (renamingTarget) {
          setRenamingTarget(null);
          setRenameError(null);
          return;
        }
        if (creatingFolder) {
          setCreatingFolder(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [contextMenu, actionsMenuOpen, confirmDeleteId, renamingTarget, creatingFolder, onClose]);

  const navigableProjects = useMemo(() => {
    if (viewFilter === 'favorites' && !normalizedQuery) {
      return filteredProjects;
    }
    const ordered: ProjectSummary[] = [];
    const seen = new Set<string>();
    for (const folder of folders) {
      const list = projectsByFolderId.get(folder.id) || [];
      for (const p of list) {
        if (normalizedQuery && !p.name.toLowerCase().includes(normalizedQuery)) continue;
        if (!seen.has(p.id)) {
          seen.add(p.id);
          ordered.push(p);
        }
      }
    }
    for (const p of filteredProjects) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        ordered.push(p);
      }
    }
    return ordered;
  }, [folders, projectsByFolderId, filteredProjects, viewFilter, normalizedQuery]);

  const favoritesCount = useMemo(
    () => projects.filter((p) => Boolean(p.favorite)).length,
    [projects]
  );

  const recentProjects = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const ordered: ProjectSummary[] = [];
    for (const id of recentIds) {
      const hit = byId.get(id);
      if (hit && !ordered.some((o) => o.id === hit.id)) {
        ordered.push(hit);
      }
      if (ordered.length >= 2) break;
    }
    if (ordered.length < 2) {
      for (const p of projects) {
        if (!ordered.some((o) => o.id === p.id)) {
          ordered.push(p);
        }
        if (ordered.length >= 2) break;
      }
    }
    return ordered;
  }, [projects, recentIds]);

  const folderMap = useMemo(() => {
    const m = new Map<string, FolderRecord>();
    for (const f of folders) m.set(f.id, f);
    return m;
  }, [folders]);

  const displayedBoards = useMemo(() => {
    if (!activeProjectFull) return [] as Board[];
    const list = Array.isArray(activeProjectFull.boards) ? activeProjectFull.boards : [];
    if (!boardSortAlpha) return list;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [activeProjectFull, boardSortAlpha]);

  const selectedBoardIndex = useMemo(() => {
    const raw = activeProjectFull?.boards || [];
    const idx = raw.findIndex((b) => b.id === selectedBoardId);
    return idx >= 0 ? idx : 0;
  }, [activeProjectFull, selectedBoardId]);

  const selectedBoard: Board | null = useMemo(() => {
    const raw = activeProjectFull?.boards || [];
    return raw.find((b) => b.id === selectedBoardId) || raw[0] || null;
  }, [activeProjectFull, selectedBoardId]);

  const activeSnapshots = snapshotsProjectId === activeProjectId ? snapshots : [];

  const persistProjectMutation = useCallback(
    async (
      updatedProject: WhiteboardProject,
      createSnap = false
    ): Promise<WhiteboardProject> => {
      const saved = await saveProject(updatedProject, createSnap);
      cacheLoadedProject(saved);
      upsertProjectSummary(buildProjectSummaryFromFull(saved));
      syncOpenProjectInApp(saved);
      if (createSnap && saved.id === selectedProjectIdRef.current) {
        const snapSeq = ++snapshotsSeqRef.current;
        listSnapshots(saved.id)
          .then((list) => {
            if (snapSeq !== snapshotsSeqRef.current) return;
            setSnapshots(Array.isArray(list) ? list : []);
            setSnapshotsProjectId(saved.id);
          })
          .catch(() => {});
      }
      return saved;
    },
    [cacheLoadedProject, upsertProjectSummary, syncOpenProjectInApp]
  );

  const registerProjectRef = useCallback((id: string, el: HTMLButtonElement | null) => {
    if (el) {
      projectButtonRefs.current.set(id, el);
    } else {
      projectButtonRefs.current.delete(id);
    }
  }, []);

  const handleToggleFolderExpand = useCallback((folderId: string) => {
    setExpandedFolders((prev) => {
      const current = prev[folderId] !== false;
      return { ...prev, [folderId]: !current };
    });
  }, []);

  const handleSelectFolderFilter = useCallback((folderId: string) => {
    setViewFilter('folder');
    setActiveFolderFilterId(folderId);
    setActionsMenuOpen(false);
    setConfirmDeleteId(null);
    setContextMenu(null);
    setRenamingTarget(null);
    setRenameError(null);
    // Actualizar selección inmediatamente según los proyectos REALES de esa carpeta
    const folderProjects = projectsRef.current.filter(
      (p) => (p.folderId || 'general') === folderId
    );
    if (folderProjects.length === 0) {
      setSelectedProjectId('');
      setSelectedBoardId('');
    } else if (!folderProjects.some((p) => p.id === selectedProjectIdRef.current)) {
      setSelectedProjectId(folderProjects[0].id);
    }
  }, []);

  const handleSelectProjectRow = useCallback(
    (id: string, options?: { keepDrawer?: boolean }) => {
      const target = projectsRef.current.find((p) => p.id === id);
      const targetFolderId = target?.folderId || 'general';
      setSelectedProjectId(id);
      if (viewFilterRef.current === 'folder' && activeFolderFilterIdRef.current !== targetFolderId) {
        setActiveFolderFilterId(targetFolderId);
      } else if (viewFilterRef.current === 'favorites' && target && !target.favorite) {
        setViewFilter('all');
      }
      setActionsMenuOpen(false);
      setConfirmDeleteId(null);
      setContextMenu(null);
      setRenamingTarget(null);
      setRenameError(null);
      if (!options?.keepDrawer) {
        setMobileSidebarOpen(false);
      }
    },
    []
  );

  const handleOpenProject = useCallback(
    async (id: string, boardIdToActivate?: string) => {
      if (!id) return;
      await onBeforeSwitchProject?.();
      let loaded =
        id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(id) || (await loadProject(id));
      if (!loaded) return;
      if (
        boardIdToActivate &&
        loaded.boards.some((b) => b.id === boardIdToActivate) &&
        loaded.activeBoardId !== boardIdToActivate
      ) {
        loaded = await saveProject({ ...loaded, activeBoardId: boardIdToActivate }, false);
      }
      onSelectProject(loaded);
      onClose();
    },
    [onBeforeSwitchProject, onSelectProject, onClose]
  );

  const handleCreateFolder = async () => {
    const clean = sanitizeFileSystemDisplayName(newFolderName);
    if (!clean) {
      setCreatingFolder(false);
      setNewFolderName('');
      return;
    }
    if (folders.some((f) => f.name.trim().toLowerCase() === clean.toLowerCase())) {
      setStatusMessage(`Ya existe una carpeta llamada «${clean}».`);
      return;
    }
    const created = await createFolder(clean);
    setNewFolderName('');
    setCreatingFolder(false);
    setFolders((prev) => [...prev, created]);
    setExpandedFolders((prev) => ({ ...prev, [created.id]: true }));
    setStatusMessage(`Carpeta «${created.name}» creada.`);
  };

  const handleDeleteFolder = useCallback(
    async (folderId: string) => {
      if (folderId === 'general') return;
      const inFolder = projectsRef.current.filter(
        (p) => (p.folderId || 'general') === folderId
      );
      for (const summary of inFolder) {
        const full =
          summary.id === currentProjectRef.current.id
            ? currentProjectRef.current
            : await loadProject(summary.id);
        if (full) {
          const moved = { ...full, folderId: 'general' };
          const saved = await saveProject(moved, false);
          cacheLoadedProject(saved);
          upsertProjectSummary(buildProjectSummaryFromFull(saved));
          syncOpenProjectInApp(saved);
        }
      }
      await deleteFolder(folderId);
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      setExpandedFolders((prev) => {
        if (!(folderId in prev)) return prev;
        const next = { ...prev };
        delete next[folderId];
        return next;
      });
      if (viewFilterRef.current === 'folder' && activeFolderFilterIdRef.current === folderId) {
        setViewFilter('all');
        setActiveFolderFilterId('general');
      }
      setStatusMessage('Carpeta eliminada. Sus proyectos se movieron a General.');
    },
    [cacheLoadedProject, upsertProjectSummary, syncOpenProjectInApp]
  );

  const handleCreateProject = useCallback(
    async (overrideFolderId?: string) => {
      const fallbackFolder =
        activeProjectFull?.folderId ||
        (viewFilterRef.current === 'folder' ? activeFolderFilterIdRef.current : 'general');
      const targetFolder = overrideFolderId || fallbackFolder || 'general';
      await onBeforeSwitchProject?.();
      if (onRequestNewProject) {
        onClose();
        onRequestNewProject(targetFolder);
        return;
      }
      const proj = createNewProject(`Proyecto ${projectsRef.current.length + 1}`, targetFolder);
      await saveProject(proj, true);
      onSelectProject(proj);
      onClose();
    },
    [activeProjectFull?.folderId, onBeforeSwitchProject, onRequestNewProject, onSelectProject, onClose]
  );

  const handleDuplicateProject = useCallback(
    async (id: string) => {
      const orig =
        id === currentProjectRef.current.id ? currentProjectRef.current : await loadProject(id);
      if (!orig) return;
      const copy: WhiteboardProject = {
        ...JSON.parse(JSON.stringify(orig)),
        id: uid('proj'),
        name: `${orig.name} (Copia)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const saved = await saveProject(copy, true);
      cacheLoadedProject(saved);
      upsertProjectSummary(buildProjectSummaryFromFull(saved));
      setStatusMessage(`Proyecto duplicado: ${saved.name}`);
      if (viewFilterRef.current === 'folder' && activeFolderFilterIdRef.current !== (saved.folderId || 'general')) {
        setActiveFolderFilterId(saved.folderId || 'general');
      }
      setSelectedProjectId(saved.id);
    },
    [cacheLoadedProject, upsertProjectSummary]
  );

  const startInlineRename = useCallback(
    (target: PmInlineRenameTarget, initialName: string) => {
      setContextMenu(null);
      setActionsMenuOpen(false);
      setRenameError(null);
      setRenameValue(initialName);
      setRenamingTarget(target);
    },
    []
  );

  const cancelInlineRename = useCallback(() => {
    setRenamingTarget(null);
    setRenameError(null);
  }, []);

  const handleRenameChange = useCallback((next: string) => {
    setRenameValue(next);
    setRenameError(null);
  }, []);

  const handleInlineRenameCommit = useCallback(
    async (rawInput: string) => {
      const target = renamingTarget;
      if (!target) return;

      const clean = sanitizeFileSystemDisplayName(rawInput);
      if (!clean) {
        const msg = 'El nombre no puede estar vacío.';
        setRenameError(msg);
        setStatusMessage(msg);
        setRenamingTarget(null);
        setRenameError(null);
        return;
      }

      if (target.kind === 'folder') {
        const currentFolder = foldersRef.current.find((f) => f.id === target.id);
        if (!currentFolder) {
          setRenamingTarget(null);
          return;
        }
        if (currentFolder.name === clean) {
          setRenamingTarget(null);
          return;
        }
        const dup = foldersRef.current.some(
          (f) => f.id !== target.id && f.name.trim().toLowerCase() === clean.toLowerCase()
        );
        if (dup) {
          const msg = `Ya existe una carpeta llamada «${clean}».`;
          setStatusMessage(msg);
          onNotifyToast?.(msg, 'error');
          setRenamingTarget(null);
          setRenameError(null);
          return;
        }
        // Actualización optimista inmediata en memoria
        setFolders((prev) => prev.map((f) => (f.id === target.id ? { ...f, name: clean } : f)));
        setRenamingTarget(null);
        setRenameError(null);
        try {
          const savedFolder = await renameFolder(target.id, clean);
          setFolders((prev) => prev.map((f) => (f.id === target.id ? savedFolder : f)));
          setStatusMessage(`Carpeta renombrada a «${savedFolder.name}».`);
        } catch {
          setFolders((prev) =>
            prev.map((f) => (f.id === target.id ? currentFolder : f))
          );
          setStatusMessage('No se pudo renombrar la carpeta.');
        }
        return;
      }

      if (target.kind === 'project' || target.kind === 'detail-project') {
        const summary = projectsRef.current.find((p) => p.id === target.id);
        if (!summary) {
          setRenamingTarget(null);
          return;
        }
        if (summary.name === clean) {
          setRenamingTarget(null);
          return;
        }
        const folderId = summary.folderId || 'general';
        const dup = projectsRef.current.some(
          (p) =>
            p.id !== target.id &&
            (p.folderId || 'general') === folderId &&
            p.name.trim().toLowerCase() === clean.toLowerCase()
        );
        if (dup) {
          const msg = `Ya existe un proyecto llamado «${clean}» en esta carpeta.`;
          setStatusMessage(msg);
          onNotifyToast?.(msg, 'error');
          setRenamingTarget(null);
          setRenameError(null);
          return;
        }
        setRenamingTarget(null);
        setRenameError(null);
        const orig =
          target.id === currentProjectRef.current.id
            ? currentProjectRef.current
            : loadedProjectMapRef.current.get(target.id) || (await loadProject(target.id));
        if (!orig) return;
        const saved = await persistProjectMutation({ ...orig, name: clean }, false);
        setStatusMessage(`Proyecto renombrado a «${saved.name}».`);
        return;
      }

      if (target.kind === 'board') {
        const proj = activeProjectFull;
        if (!proj) {
          setRenamingTarget(null);
          return;
        }
        const board = proj.boards.find((b) => b.id === target.id);
        if (!board || board.name === clean) {
          setRenamingTarget(null);
          return;
        }
        const dup = proj.boards.some(
          (b) => b.id !== target.id && b.name.trim().toLowerCase() === clean.toLowerCase()
        );
        if (dup) {
          const msg = `Ya existe un tablero llamado «${clean}» en este proyecto.`;
          setStatusMessage(msg);
          onNotifyToast?.(msg, 'error');
          setRenamingTarget(null);
          setRenameError(null);
          return;
        }
        setRenamingTarget(null);
        setRenameError(null);
        const freshProj =
          proj.id === currentProjectRef.current.id
            ? currentProjectRef.current
            : loadedProjectMapRef.current.get(proj.id) || (await loadProject(proj.id));
        if (!freshProj) return;
        const nextBoards = freshProj.boards.map((b) =>
          b.id === target.id ? { ...b, name: clean } : b
        );
        await persistProjectMutation({ ...freshProj, boards: nextBoards }, false);
        setStatusMessage(`Tablero renombrado a «${clean}».`);
      }
    },
    [renamingTarget, activeProjectFull, persistProjectMutation, onNotifyToast]
  );

  const handleMoveFolder = useCallback(
    async (id: string, folderId: string) => {
      const orig =
        id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(id) || (await loadProject(id));
      if (!orig || (orig.folderId || 'general') === folderId) return;
      await persistProjectMutation({ ...orig, folderId }, false);
      const destName = folderMap.get(folderId)?.name || folderId;
      setStatusMessage(`Proyecto movido a «${destName}».`);
      setActionsMenuOpen(false);
    },
    [folderMap, persistProjectMutation]
  );

  const handleToggleFavorite = useCallback(
    async (id: string) => {
      const orig =
        id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(id) || (await loadProject(id));
      if (!orig) return;
      await persistProjectMutation({ ...orig, favorite: !orig.favorite }, false);
      setActionsMenuOpen(false);
    },
    [persistProjectMutation]
  );

  const handleChangeProjectColor = useCallback(
    async (id: string, color: ProjectTabColor) => {
      const orig =
        id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(id) || (await loadProject(id));
      if (!orig) return;
      await persistProjectMutation({ ...orig, color }, false);
    },
    [persistProjectMutation]
  );

  const handleDeleteProject = useCallback(
    async (id: string) => {
      if (projectsRef.current.length <= 1) {
        setStatusMessage('Debe existir al menos un proyecto local.');
        setConfirmDeleteId(null);
        return;
      }
      await deleteProject(id);
      const remaining = projectsRef.current.filter((p) => p.id !== id);
      setProjects(remaining);
      setLoadedProjectMap((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
      if (id === currentProjectRef.current.id && remaining.length > 0) {
        const nextProj = await loadProject(remaining[0].id);
        if (nextProj) {
          cacheLoadedProject(nextProj);
          onSelectProject(nextProj);
          setSelectedProjectId(nextProj.id);
        }
      } else if (remaining.length > 0 && selectedProjectIdRef.current === id) {
        setSelectedProjectId(remaining[0].id);
      }
      setConfirmDeleteId(null);
      setActionsMenuOpen(false);
      setStatusMessage('Proyecto eliminado.');
    },
    [cacheLoadedProject, onSelectProject]
  );

  const handleAddBoard = useCallback(async () => {
    if (!activeProjectFull) return;
    const proj =
      activeProjectFull.id === currentProjectRef.current.id
        ? currentProjectRef.current
        : loadedProjectMapRef.current.get(activeProjectFull.id) ||
          (await loadProject(activeProjectFull.id));
    if (!proj) return;
    const newBoard = createEmptyBoard(
      `Tablero ${proj.boards.length + 1}`,
      settings?.defaultGridSize ?? 28
    );
    const updated: WhiteboardProject = {
      ...proj,
      activeBoardId: newBoard.id,
      boards: [...proj.boards, newBoard],
    };
    await persistProjectMutation(updated, false);
    setBoardSortAlpha(false);
    setSelectedBoardId(newBoard.id);
    setStatusMessage(`Tablero «${newBoard.name}» agregado a ${proj.name}.`);
  }, [activeProjectFull, settings?.defaultGridSize, persistProjectMutation]);

  const handleDuplicateBoard = useCallback(
    async (boardId: string) => {
      if (!activeProjectFull) return;
      const proj =
        activeProjectFull.id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(activeProjectFull.id) ||
            (await loadProject(activeProjectFull.id));
      if (!proj) return;
      const idx = proj.boards.findIndex((b) => b.id === boardId);
      if (idx < 0) return;
      const origBoard = proj.boards[idx];
      const copyBoard: Board = {
        ...JSON.parse(JSON.stringify(origBoard)),
        id: uid('brd'),
        name: `${origBoard.name} (Copia)`,
      };
      const nextBoards = [...proj.boards];
      nextBoards.splice(idx + 1, 0, copyBoard);
      await persistProjectMutation(
        { ...proj, boards: nextBoards, activeBoardId: copyBoard.id },
        false
      );
      setSelectedBoardId(copyBoard.id);
      setStatusMessage(`Tablero duplicado: «${copyBoard.name}».`);
    },
    [activeProjectFull, persistProjectMutation]
  );

  const handleDeleteBoard = useCallback(
    async (boardId: string) => {
      if (!activeProjectFull) return;
      const proj =
        activeProjectFull.id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(activeProjectFull.id) ||
            (await loadProject(activeProjectFull.id));
      if (!proj || proj.boards.length <= 1) {
        setStatusMessage('Cada proyecto debe conservar al menos un tablero.');
        return;
      }
      const nextBoards = proj.boards.filter((b) => b.id !== boardId);
      const nextActive =
        proj.activeBoardId === boardId ? nextBoards[0].id : proj.activeBoardId;
      await persistProjectMutation({ ...proj, boards: nextBoards, activeBoardId: nextActive }, false);
      setSelectedBoardId(nextActive);
      setStatusMessage('Tablero eliminado.');
    },
    [activeProjectFull, persistProjectMutation]
  );

  const handleReorderBoard = useCallback(
    async (sourceId: string, targetId: string) => {
      if (!activeProjectFull || !sourceId || !targetId || sourceId === targetId) return;
      const proj =
        activeProjectFull.id === currentProjectRef.current.id
          ? currentProjectRef.current
          : loadedProjectMapRef.current.get(activeProjectFull.id) ||
            (await loadProject(activeProjectFull.id));
      if (!proj) return;
      const list = [...proj.boards];
      const fromIdx = list.findIndex((b) => b.id === sourceId);
      const toIdx = list.findIndex((b) => b.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      setBoardSortAlpha(false);
      await persistProjectMutation({ ...proj, boards: list }, false);
    },
    [activeProjectFull, persistProjectMutation]
  );

  // Handlers de menú contextual (clic derecho)
  const handleContextMenuFolder = useCallback(
    (e: React.MouseEvent, folder: FolderRecord) => {
      e.preventDefault();
      e.stopPropagation();
      const items: PmContextMenuItem[] = [
        {
          id: 'rename',
          label: 'Editar nombre',
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => startInlineRename({ kind: 'folder', id: folder.id }, folder.name),
        },
        {
          id: 'new-project',
          label: 'Nuevo proyecto aquí',
          icon: <Plus className="w-3.5 h-3.5" />,
          onSelect: () => {
            void handleCreateProject(folder.id);
          },
        },
      ];
      if (folder.id !== 'general') {
        items.push({
          id: 'delete',
          label: 'Eliminar carpeta',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          dividerBefore: true,
          onSelect: () => {
            void handleDeleteFolder(folder.id);
          },
        });
      }
      setContextMenu({ x: e.clientX, y: e.clientY, title: folder.name, items });
    },
    [startInlineRename, handleCreateProject, handleDeleteFolder]
  );

  const handleContextMenuProject = useCallback(
    (e: React.MouseEvent, project: ProjectSummary) => {
      e.preventDefault();
      e.stopPropagation();
      const items: PmContextMenuItem[] = [
        {
          id: 'open',
          label: 'Abrir proyecto',
          icon: <FolderOpen className="w-3.5 h-3.5" />,
          onSelect: () => {
            void handleOpenProject(project.id);
          },
        },
        {
          id: 'rename',
          label: 'Editar nombre',
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => startInlineRename({ kind: 'project', id: project.id }, project.name),
        },
        {
          id: 'duplicate',
          label: 'Duplicar',
          icon: <Copy className="w-3.5 h-3.5" />,
          onSelect: () => {
            void handleDuplicateProject(project.id);
          },
        },
        {
          id: 'favorite',
          label: project.favorite ? 'Quitar de favoritos' : 'Marcar como favorito',
          icon: (
            <Star
              className="w-3.5 h-3.5"
              fill={project.favorite ? 'currentColor' : 'none'}
            />
          ),
          onSelect: () => {
            void handleToggleFavorite(project.id);
          },
        },
        {
          id: 'delete',
          label: 'Eliminar proyecto',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          dividerBefore: true,
          disabled: projectsRef.current.length <= 1,
          onSelect: () => {
            void handleDeleteProject(project.id);
          },
        },
      ];
      setContextMenu({ x: e.clientX, y: e.clientY, title: project.name, items });
    },
    [
      handleOpenProject,
      startInlineRename,
      handleDuplicateProject,
      handleToggleFavorite,
      handleDeleteProject,
    ]
  );

  const handleContextMenuBoard = useCallback(
    (e: React.MouseEvent, board: Board) => {
      e.preventDefault();
      e.stopPropagation();
      if (!activeProjectFull) return;
      const canDelete = activeProjectFull.boards.length > 1;
      const items: PmContextMenuItem[] = [
        {
          id: 'open',
          label: 'Abrir tablero',
          icon: <ExternalLink className="w-3.5 h-3.5" />,
          onSelect: () => {
            void handleOpenProject(activeProjectFull.id, board.id);
          },
        },
        {
          id: 'rename',
          label: 'Editar nombre',
          icon: <Pencil className="w-3.5 h-3.5" />,
          onSelect: () => startInlineRename({ kind: 'board', id: board.id }, board.name),
        },
        {
          id: 'duplicate',
          label: 'Duplicar tablero',
          icon: <Copy className="w-3.5 h-3.5" />,
          onSelect: () => {
            void handleDuplicateBoard(board.id);
          },
        },
        {
          id: 'delete',
          label: 'Eliminar tablero',
          icon: <Trash2 className="w-3.5 h-3.5" />,
          danger: true,
          dividerBefore: true,
          disabled: !canDelete,
          onSelect: () => {
            void handleDeleteBoard(board.id);
          },
        },
      ];
      setContextMenu({ x: e.clientX, y: e.clientY, title: board.name, items });
    },
    [activeProjectFull, handleOpenProject, startInlineRename, handleDuplicateBoard, handleDeleteBoard]
  );

  // Drag & drop callbacks memoizados
  const handleDragOverFolder = useCallback((folderId: string) => {
    setDragOverFolderId((prev) => (prev === folderId ? prev : folderId));
  }, []);

  const handleDragLeaveFolder = useCallback((folderId: string) => {
    setDragOverFolderId((prev) => (prev === folderId ? null : prev));
  }, []);

  const handleDropProjectOnFolder = useCallback(
    (projectId: string, folderId: string) => {
      setDragOverFolderId(null);
      setDraggingProjectId(null);
      void handleMoveFolder(projectId, folderId);
    },
    [handleMoveFolder]
  );

  const handleDragStartProject = useCallback((id: string) => {
    setDraggingProjectId(id);
  }, []);

  const handleDragEndProject = useCallback(() => {
    setDraggingProjectId(null);
    setDragOverFolderId(null);
  }, []);

  const handleDragStartBoard = useCallback((boardId: string) => {
    setDraggingBoardId(boardId);
  }, []);

  const handleDragOverBoard = useCallback((boardId: string) => {
    if (!draggingBoardIdRef.current) return;
    setDragOverBoardId((prev) => (prev === boardId ? prev : boardId));
  }, []);

  const handleDragLeaveBoard = useCallback((boardId: string) => {
    setDragOverBoardId((prev) => (prev === boardId ? null : prev));
  }, []);

  const handleDropBoard = useCallback(
    (sourceFromTransfer: string, targetBoardId: string) => {
      const src = sourceFromTransfer || draggingBoardIdRef.current || '';
      setDraggingBoardId(null);
      setDragOverBoardId(null);
      if (src) {
        void handleReorderBoard(src, targetBoardId);
      }
    },
    [handleReorderBoard]
  );

  const handleDragEndBoard = useCallback(() => {
    setDraggingBoardId(null);
    setDragOverBoardId(null);
  }, []);

  const handleExportFullBackup = async () => {
    const json = await exportAllBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `respaldo-abaco-pizarra-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatusMessage('Copia de seguridad local descargada.');
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restoredCount = await restoreBackupJson(text);
      invalidateProjectReadCache();
      setStatusMessage(`Se restauraron ${restoredCount} proyecto(s) desde la copia de seguridad.`);
      await refreshData();
    } catch {
      setStatusMessage('No se pudo leer el archivo de respaldo seleccionado.');
    }
    e.target.value = '';
  };

  const handleImportPizarra = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as WhiteboardProject;
      if (parsed && Array.isArray(parsed.boards)) {
        await onBeforeSwitchProject?.();
        const imported: WhiteboardProject = {
          ...parsed,
          id: uid('proj'),
          updatedAt: Date.now(),
        };
        await saveProject(imported, true);
        onSelectProject(imported);
        onClose();
      }
    } catch {
      setStatusMessage('El archivo seleccionado no tiene un formato .pizarra válido.');
    }
    e.target.value = '';
  };

  const handleCreateManualSnapshot = async () => {
    if (!activeProjectFull) return;
    const targetProj =
      activeProjectFull.id === currentProject.id
        ? currentProject
        : loadedProjectMap.get(activeProjectFull.id) || (await loadProject(activeProjectFull.id));
    if (!targetProj) return;
    try {
      const res = await saveProjectDetailed(targetProj, true, { snapshotKind: 'manual' });
      if (res.snapshotError) {
        setStatusMessage(res.snapshotError);
        onNotifyToast?.(res.snapshotError, 'error');
        await refreshData(targetProj.id);
        return;
      }
      if (res.evictedSnapshots.length > 0) {
        const oldest = res.evictedSnapshots[0];
        const dateLabel =
          oldest.savedAt > 0 ? formatDateTime(oldest.savedAt) : 'fecha desconocida';
        const msg = `Se eliminó la versión más antigua (${dateLabel})`;
        setStatusMessage(`Versión guardada. ${msg}.`);
        onNotifyToast?.(msg, 'info');
      } else {
        setStatusMessage('Versión guardada en el historial local.');
        onNotifyToast?.('Versión guardada en el historial local.', 'info');
      }
      await refreshData(targetProj.id);
    } catch {
      const errMsg =
        'No se pudo guardar la nueva versión en el historial. Las versiones anteriores siguen intactas.';
      setStatusMessage(errMsg);
      onNotifyToast?.(errMsg, 'error');
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (!activeProjectFull) return;
    const targetProj =
      activeProjectFull.id === currentProject.id
        ? currentProject
        : loadedProjectMap.get(activeProjectFull.id) || (await loadProject(activeProjectFull.id));
    if (!targetProj) return;
    try {
      const res = await restoreSnapshotWithCheckpoint(targetProj, snapshotId);
      if (!res.ok || !res.restoredProject) {
        const errMsg =
          res.warningMessage ||
          'No se pudo restaurar la versión seleccionada. Las demás versiones se mantienen intactas.';
        setStatusMessage(errMsg);
        onNotifyToast?.(errMsg, 'error');
        return;
      }

      cacheLoadedProject(res.restoredProject);
      upsertProjectSummary(buildProjectSummaryFromFull(res.restoredProject));
      if (res.restoredProject.id === currentProject.id) {
        onSelectProject(res.restoredProject);
      }

      if (res.evictedSnapshots.length > 0) {
        const oldest = res.evictedSnapshots[0];
        const dateLabel =
          oldest.savedAt > 0 ? formatDateTime(oldest.savedAt) : 'fecha desconocida';
        onNotifyToast?.(
          `Versión restaurada. Se eliminó la versión más antigua (${dateLabel})`,
          'info'
        );
      } else if (res.warningMessage) {
        onNotifyToast?.(res.warningMessage, 'info');
      } else {
        onNotifyToast?.(
          res.checkpointSaved
            ? 'Versión anterior restaurada. Se conservó el estado previo como punto de control.'
            : 'Versión anterior restaurada correctamente.',
          'info'
        );
      }

      if (res.restoredProject.id === currentProject.id) {
        onClose();
      } else {
        setStatusMessage(`Versión restaurada en «${res.restoredProject.name}».`);
        await refreshData(res.restoredProject.id);
      }
    } catch {
      const errMsg =
        'No se pudo restaurar la versión seleccionada. Las versiones guardadas siguen intactas.';
      setStatusMessage(errMsg);
      onNotifyToast?.(errMsg, 'error');
    }
  };

  const handleProjectListKeyDown = (e: React.KeyboardEvent, list: ProjectSummary[]) => {
    const targetEl = e.target as HTMLElement | null;
    const isSearchInput = targetEl === searchInputRef.current;
    const isOtherFormField =
      !isSearchInput &&
      targetEl !== null &&
      (targetEl.tagName === 'INPUT' ||
        targetEl.tagName === 'TEXTAREA' ||
        targetEl.tagName === 'SELECT');
    if (isOtherFormField || list.length === 0) return;

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const curIdx = list.findIndex((p) => p.id === activeProjectId);
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + list.length) % list.length;
      const nextProj = list[nextIdx];
      handleSelectProjectRow(nextProj.id, { keepDrawer: true });
      requestAnimationFrame(() => {
        const btn = projectButtonRefs.current.get(nextProj.id);
        btn?.scrollIntoView({ block: 'nearest' });
        if (!isSearchInput) {
          btn?.focus();
        }
      });
      return;
    }

    if (e.key === 'Enter' && isSearchInput) {
      e.preventDefault();
      const match = list.find((p) => p.id === activeProjectId) || list[0];
      if (match) {
        handleSelectProjectRow(match.id);
        requestAnimationFrame(() => {
          const btn = projectButtonRefs.current.get(match.id);
          btn?.scrollIntoView({ block: 'nearest' });
          btn?.focus();
        });
      }
    }
  };

  const handleBoardListKeyDown = (e: React.KeyboardEvent) => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl && (targetEl.tagName === 'INPUT' || targetEl.tagName === 'TEXTAREA')) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    if (displayedBoards.length === 0) return;
    e.preventDefault();
    const curIdx = displayedBoards.findIndex((b) => b.id === selectedBoardId);
    const delta = e.key === 'ArrowDown' ? 1 : -1;
    const nextIdx =
      curIdx < 0 ? 0 : (curIdx + delta + displayedBoards.length) % displayedBoards.length;
    setSelectedBoardId(displayedBoards[nextIdx].id);
  };

  const selectedSummary = useMemo(
    () => (activeProjectId ? projects.find((p) => p.id === activeProjectId) : undefined),
    [projects, activeProjectId]
  );

  const selectedSizeBytes = useMemo(() => {
    if (selectedSummary?.sizeBytes) return selectedSummary.sizeBytes;
    if (!activeProjectFull) return 0;
    try {
      return new Blob([JSON.stringify(activeProjectFull)]).size;
    } catch {
      return 0;
    }
  }, [selectedSummary?.sizeBytes, activeProjectFull]);

  const selectedProjectColorHex = activeProjectFull
    ? resolveProjectColorHex(activeProjectFull.id, activeProjectFull.color ?? selectedSummary?.color)
    : '';

  const selectedFolderName = activeProjectFull
    ? folderMap.get(activeProjectFull.folderId || 'general')?.name || 'General'
    : '';

  const isSelectedCurrentOpen = Boolean(activeProjectFull && activeProjectFull.id === currentProject.id);

  const closeContextMenu = useCallback(() => setContextMenu(null), []);

  const isProjectLoading = Boolean(activeProjectId && loadingProjectId === activeProjectId && !activeProjectFull);

  return (
    <div
      className="pm-modal-root pm-backdrop fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-modal-title"
    >
      <div className="pm-shell w-full max-w-[1160px] h-[88vh] max-h-[840px] rounded-xl shadow-2xl flex flex-col overflow-hidden relative">
        {/* Hidden file inputs */}
        <input
          ref={pizarraInputRef}
          type="file"
          accept=".pizarra,.json"
          onChange={handleImportPizarra}
          className="hidden"
        />
        <input
          ref={backupInputRef}
          type="file"
          accept=".json"
          onChange={handleImportBackup}
          className="hidden"
        />

        {/* Top Header */}
        <header
          className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b shrink-0 flex-wrap"
          style={{ borderColor: 'var(--pm-border)' }}
        >
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            {tab === 'projects' && (
              <button
                type="button"
                onClick={() => setMobileSidebarOpen((v) => !v)}
                aria-label="Mostrar u ocultar carpetas y respaldo"
                title="Carpetas y respaldo"
                className="min-[900px]:hidden pm-row-btn pm-focus w-10 h-10 rounded-lg flex items-center justify-center border"
                style={{ borderColor: 'var(--pm-border)' }}
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
            <h2 id="pm-modal-title" className="text-base font-bold tracking-tight truncate">
              Proyectos locales y recuperación
            </h2>

            <nav
              aria-label="Vistas del gestor"
              className="flex items-center gap-1 p-1 rounded-lg border"
              style={{
                backgroundColor: 'var(--pm-input-bg)',
                borderColor: 'var(--pm-border-subtle)',
              }}
            >
              <button
                type="button"
                onClick={() => setTab('projects')}
                className="pm-focus px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap flex items-center gap-2 transition-colors"
                style={{
                  backgroundColor: tab === 'projects' ? 'var(--pm-selected-bg)' : 'transparent',
                  color: tab === 'projects' ? 'var(--pm-text)' : 'var(--pm-muted)',
                  boxShadow:
                    tab === 'projects' ? 'inset 0 0 0 1px var(--pm-selected-border)' : 'none',
                }}
              >
                <span>Mis proyectos</span>
                <span
                  className="tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--pm-hover-bg)',
                    color: 'var(--pm-text)',
                  }}
                >
                  {projects.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('versions')}
                className="pm-focus px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap flex items-center gap-2 transition-colors"
                style={{
                  backgroundColor: tab === 'versions' ? 'var(--pm-selected-bg)' : 'transparent',
                  color: tab === 'versions' ? 'var(--pm-text)' : 'var(--pm-muted)',
                  boxShadow:
                    tab === 'versions' ? 'inset 0 0 0 1px var(--pm-selected-border)' : 'none',
                }}
              >
                <History className="w-3.5 h-3.5" />
                <span>Historial de versiones</span>
                <span
                  className="tabular-nums text-[11px] font-semibold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: 'var(--pm-hover-bg)',
                    color: 'var(--pm-muted)',
                  }}
                >
                  {activeSnapshots.length} de {MAX_PROJECT_VERSIONS}
                </span>
              </button>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => pizarraInputRef.current?.click()}
              title="Importar un archivo .pizarra desde tu equipo"
              className="pm-row-btn pm-focus flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-medium rounded-lg border whitespace-nowrap"
              style={{ borderColor: 'var(--pm-border)' }}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Abrir .pizarra</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar ventana"
              title="Cerrar (Esc)"
              className="pm-row-btn pm-focus w-10 h-10 rounded-lg flex items-center justify-center"
              style={{ color: 'var(--pm-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Optional unobtrusive status bar */}
        {statusMessage && (
          <div
            role="status"
            className="px-5 py-2 border-b text-xs flex items-center justify-between gap-3 shrink-0"
            style={{
              backgroundColor: 'var(--pm-selected-bg)',
              borderColor: 'var(--pm-border)',
              color: 'var(--pm-text)',
            }}
          >
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="pm-focus underline font-medium text-xs shrink-0"
            >
              Ocultar
            </button>
          </div>
        )}

        {tab === 'projects' ? (
          <div className="flex-1 flex min-h-0 relative overflow-hidden">
            {/* Mobile backdrop when sidebar drawer is open under 900px */}
            {mobileSidebarOpen && (
              <div
                onClick={() => setMobileSidebarOpen(false)}
                className="min-[900px]:hidden absolute inset-0 z-20 pm-backdrop"
                aria-hidden="true"
              />
            )}

            {/* LEFT PANEL: Search, Quick Views, Recents, Folders, Backup Card (~270 px) */}
            <aside
              className={`pm-sidebar w-[270px] shrink-0 border-r flex flex-col min-h-0 z-30 transition-transform ${
                mobileSidebarOpen
                  ? 'max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:left-0 max-[900px]:shadow-2xl'
                  : 'max-[900px]:hidden'
              }`}
              onKeyDown={(e) => handleProjectListKeyDown(e, navigableProjects)}
            >
              {/* Search box */}
              <div className="p-3 pb-2">
                <div className="relative flex items-center">
                  <Search
                    className="w-3.5 h-3.5 absolute left-2.5 pointer-events-none"
                    style={{ color: 'var(--pm-muted)' }}
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar..."
                    aria-label="Buscar proyectos locales"
                    className="pm-input pm-focus w-full pl-8 pr-14 h-9 rounded-lg text-xs"
                  />
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpiar búsqueda"
                      className="pm-focus absolute right-2 p-1 rounded"
                      style={{ color: 'var(--pm-muted)' }}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  ) : (
                    <kbd className="pm-kbd absolute right-2 px-1.5 py-0.5 rounded text-[10px] font-medium pointer-events-none">
                      Ctrl K
                    </kbd>
                  )}
                </div>
              </div>

              {/* Scrollable navigation area */}
              <div className="flex-1 overflow-y-auto panel-scroll px-2.5 pb-2 space-y-1">
                {/* Quick filters */}
                <button
                  type="button"
                  onClick={() => {
                    setViewFilter('all');
                    setMobileSidebarOpen(false);
                  }}
                  className={`pm-row-btn pm-focus w-full min-h-[36px] px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs font-medium ${
                    viewFilter === 'all' ? 'pm-row-selected font-semibold' : ''
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Home className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--pm-muted)' }} />
                    <span className="truncate">Todos los proyectos</span>
                  </span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--pm-muted)' }}>
                    {projects.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setViewFilter('favorites');
                    setMobileSidebarOpen(false);
                  }}
                  className={`pm-row-btn pm-focus w-full min-h-[36px] px-2.5 rounded-lg flex items-center justify-between gap-2 text-xs font-medium ${
                    viewFilter === 'favorites' ? 'pm-row-selected font-semibold' : ''
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Star className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--pm-muted)' }} />
                    <span className="truncate">Favoritos</span>
                  </span>
                  <span className="tabular-nums text-[11px]" style={{ color: 'var(--pm-muted)' }}>
                    {favoritesCount}
                  </span>
                </button>

                {/* RECIENTES */}
                {recentProjects.length > 0 && (
                  <div className="pt-2">
                    <div
                      className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--pm-muted)' }}
                    >
                      Recientes
                    </div>
                    <div className="space-y-0.5">
                      {recentProjects.map((rp) => {
                        const isSel = rp.id === activeProjectId;
                        const barColor = resolveProjectColorHex(rp.id, rp.color);
                        return (
                          <button
                            key={`recent-${rp.id}`}
                            type="button"
                            onClick={() => handleSelectProjectRow(rp.id)}
                            onDoubleClick={() => handleOpenProject(rp.id)}
                            onContextMenu={(e) => handleContextMenuProject(e, rp)}
                            title={`${rp.name} (clic derecho para opciones)`}
                            className={`pm-row-btn pm-focus w-full min-h-[34px] px-2.5 rounded-lg flex items-center gap-2.5 text-xs text-left ${
                              isSel ? 'pm-row-selected font-semibold' : 'font-medium'
                            }`}
                          >
                            <span
                              className="w-1 h-4 rounded-full shrink-0"
                              style={{ backgroundColor: barColor }}
                              aria-hidden="true"
                            />
                            <span className="truncate flex-1">{rp.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div
                  className="my-2 border-t"
                  style={{ borderColor: 'var(--pm-border-subtle)' }}
                />

                {/* CARPETAS */}
                <div>
                  <div className="flex items-center justify-between px-2.5 py-1">
                    <span
                      className="text-[10px] font-semibold uppercase tracking-wider"
                      style={{ color: 'var(--pm-muted)' }}
                    >
                      Carpetas
                    </span>
                    <button
                      type="button"
                      onClick={() => setCreatingFolder((v) => !v)}
                      aria-label="Crear nueva carpeta"
                      title="Nueva carpeta"
                      className="pm-row-btn pm-focus w-7 h-7 rounded-md flex items-center justify-center"
                      style={{ color: 'var(--pm-muted)' }}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {creatingFolder && (
                    <div className="px-1.5 pb-2 flex items-center gap-1">
                      <input
                        autoFocus
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleCreateFolder();
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setCreatingFolder(false);
                            setNewFolderName('');
                          }
                        }}
                        placeholder="Nombre de carpeta..."
                        aria-label="Nombre de la nueva carpeta"
                        className="pm-input pm-focus flex-1 min-w-0 h-8 px-2 rounded-md text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => void handleCreateFolder()}
                        aria-label="Confirmar carpeta"
                        className="theme-accent-btn pm-focus w-8 h-8 rounded-md flex items-center justify-center shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    {folders.map((folder) => {
                      const rawFolderProjects = projectsByFolderId.get(folder.id) || [];
                      const visibleFolderProjects = normalizedQuery
                        ? rawFolderProjects.filter((p) =>
                            p.name.toLowerCase().includes(normalizedQuery)
                          )
                        : rawFolderProjects;
                      const isExpanded = normalizedQuery
                        ? visibleFolderProjects.length > 0
                        : expandedFolders[folder.id] !== false;
                      const isFolderSelected =
                        viewFilter === 'folder' && activeFolderFilterId === folder.id;

                      return (
                        <PmFolderNode
                          key={folder.id}
                          folder={folder}
                          folderProjects={visibleFolderProjects}
                          totalInFolder={rawFolderProjects.length}
                          isExpanded={isExpanded}
                          isFolderSelected={isFolderSelected}
                          isDragTarget={dragOverFolderId === folder.id}
                          isRenamingFolder={
                            renamingTarget?.kind === 'folder' && renamingTarget.id === folder.id
                          }
                          activeProjectId={activeProjectId}
                          openProjectId={currentProject.id}
                          renamingTarget={renamingTarget}
                          renameValue={renameValue}
                          renameError={renameError}
                          hasSearchQuery={Boolean(normalizedQuery)}
                          draggingProjectId={draggingProjectId}
                          resolveColorHex={resolveProjectColorHex}
                          onToggleExpand={handleToggleFolderExpand}
                          onSelectFolder={handleSelectFolderFilter}
                          onDeleteFolder={(fid) => void handleDeleteFolder(fid)}
                          onCreateProjectInFolder={(fid) => void handleCreateProject(fid)}
                          onDragOverFolder={handleDragOverFolder}
                          onDragLeaveFolder={handleDragLeaveFolder}
                          onDropProjectOnFolder={handleDropProjectOnFolder}
                          onContextMenuFolder={handleContextMenuFolder}
                          onRegisterProjectRef={registerProjectRef}
                          onSelectProject={handleSelectProjectRow}
                          onOpenProject={(pid) => void handleOpenProject(pid)}
                          onDragStartProject={handleDragStartProject}
                          onDragEndProject={handleDragEndProject}
                          onContextMenuProject={handleContextMenuProject}
                          onRenameChange={handleRenameChange}
                          onRenameCommit={(val) => void handleInlineRenameCommit(val)}
                          onRenameCancel={cancelInlineRename}
                        />
                      );
                    })}
                  </div>

                  {/* + Nuevo proyecto */}
                  <button
                    type="button"
                    onClick={() => void handleCreateProject()}
                    className="pm-row-btn pm-focus w-full min-h-[38px] mt-2 px-3 rounded-lg flex items-center gap-2 text-xs font-medium"
                    style={{ color: 'var(--pm-accent-text)' }}
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nuevo proyecto</span>
                  </button>
                </div>
              </div>

              {/* Pinned bottom Backup & Recovery card */}
              <div className="p-2.5 pt-1 shrink-0">
                <div className="pm-card rounded-xl p-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck
                      className="w-4 h-4 shrink-0"
                      style={{ color: 'var(--pm-success-text)' }}
                    />
                    <span className="text-xs font-semibold">Respaldo y recuperación</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-2.5">
                    <button
                      type="button"
                      onClick={() => void handleExportFullBackup()}
                      title="Descargar copia de seguridad de todos los proyectos"
                      className="pm-row-btn pm-focus min-h-[36px] px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap"
                      style={{ borderColor: 'var(--pm-border)' }}
                    >
                      <Download className="w-3 h-3 shrink-0" />
                      <span>Crear copia</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => backupInputRef.current?.click()}
                      title="Restaurar proyectos desde un archivo de respaldo JSON"
                      className="pm-row-btn pm-focus min-h-[36px] px-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap"
                      style={{ borderColor: 'var(--pm-border)' }}
                    >
                      <Archive className="w-3 h-3 shrink-0" />
                      <span>Restaurar</span>
                    </button>
                  </div>
                </div>
              </div>
            </aside>

            {/* CENTER PANEL: Boards strictly scoped to the selected project (~250 px) */}
            <section
              key={`boards-pane-${activeProjectId || 'empty'}`}
              aria-label="Tableros del proyecto seleccionado"
              className="pm-center w-[250px] max-sm:w-[200px] shrink-0 border-r flex flex-col min-h-0"
              onKeyDown={handleBoardListKeyDown}
            >
              <div
                className="p-3 border-b flex items-center gap-2 shrink-0"
                style={{ borderColor: 'var(--pm-border)' }}
              >
                <button
                  type="button"
                  disabled={!activeProjectFull}
                  onClick={() => void handleAddBoard()}
                  className="pm-row-btn pm-focus flex-1 min-h-[40px] px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
                  style={{
                    backgroundColor: 'var(--pm-card-bg)',
                    borderColor: 'var(--pm-border)',
                  }}
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Agregar tablero</span>
                </button>
                <button
                  type="button"
                  disabled={!activeProjectFull}
                  onClick={() => setBoardSortAlpha((v) => !v)}
                  aria-label="Ordenar tableros"
                  title={
                    boardSortAlpha
                      ? 'Orden alfabético activo (clic para orden original)'
                      : 'Ordenar tableros alfabéticamente'
                  }
                  className={`pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 disabled:opacity-45 disabled:pointer-events-none ${
                    boardSortAlpha ? 'pm-row-selected' : ''
                  }`}
                  style={{ borderColor: 'var(--pm-border)' }}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto panel-scroll p-2.5 space-y-1.5">
                {!activeProjectId ? (
                  <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center px-3 gap-1.5">
                    <FolderOpen
                      className="w-5 h-5"
                      style={{ color: 'var(--pm-muted)', opacity: 0.7 }}
                    />
                    <p className="text-xs font-medium" style={{ color: 'var(--pm-muted)' }}>
                      Sin proyecto seleccionado
                    </p>
                    <p
                      className="text-[11px] leading-snug"
                      style={{ color: 'var(--pm-muted)', opacity: 0.8 }}
                    >
                      {viewFilter === 'folder'
                        ? 'Esta carpeta no contiene tableros todavía.'
                        : 'Selecciona un proyecto para ver sus tableros.'}
                    </p>
                  </div>
                ) : isProjectLoading ? (
                  <div className="space-y-1.5 py-1" aria-busy="true">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-[54px] rounded-lg border animate-pulse"
                        style={{
                          backgroundColor: 'var(--pm-card-bg)',
                          borderColor: 'var(--pm-border-subtle)',
                        }}
                      />
                    ))}
                  </div>
                ) : (
                  <>
                    {displayedBoards.map((board) => {
                      const originalIdx = activeProjectFull
                        ? activeProjectFull.boards.findIndex((b) => b.id === board.id)
                        : 0;
                      return (
                        <PmBoardRow
                          key={`${activeProjectId}-${board.id}`}
                          board={board}
                          originalIndex={originalIdx >= 0 ? originalIdx : 0}
                          projectId={activeProjectId}
                          settings={settings}
                          cadConfig={cadConfig}
                          isActive={board.id === selectedBoard?.id}
                          isDropTarget={
                            dragOverBoardId === board.id && draggingBoardId !== board.id
                          }
                          isDraggable={!boardSortAlpha}
                          isRenaming={
                            renamingTarget?.kind === 'board' && renamingTarget.id === board.id
                          }
                          renameValue={renameValue}
                          renameError={
                            renamingTarget?.kind === 'board' && renamingTarget.id === board.id
                              ? renameError
                              : null
                          }
                          onSelect={setSelectedBoardId}
                          onOpen={(pid, bid) => void handleOpenProject(pid, bid)}
                          onDragStartBoard={handleDragStartBoard}
                          onDragOverBoard={handleDragOverBoard}
                          onDragLeaveBoard={handleDragLeaveBoard}
                          onDropBoard={handleDropBoard}
                          onDragEndBoard={handleDragEndBoard}
                          onContextMenuBoard={handleContextMenuBoard}
                          onRenameChange={handleRenameChange}
                          onRenameCommit={(val) => void handleInlineRenameCommit(val)}
                          onRenameCancel={cancelInlineRename}
                        />
                      );
                    })}

                    {activeProjectFull && displayedBoards.length === 0 && (
                      <div className="p-4 text-center space-y-2">
                        <p className="text-xs" style={{ color: 'var(--pm-muted)' }}>
                          Este proyecto aún no tiene tableros.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleAddBoard()}
                          className="theme-accent-btn pm-focus px-3 min-h-[36px] rounded-lg text-xs font-medium"
                        >
                          Crear primer tablero
                        </button>
                      </div>
                    )}

                    {activeProjectFull && (
                      <button
                        type="button"
                        onClick={() => void handleAddBoard()}
                        className="pm-row-btn pm-focus w-full min-h-[38px] mt-1 px-3 rounded-lg flex items-center gap-2 text-xs font-medium"
                        style={{ color: 'var(--pm-accent-text)' }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nuevo tablero</span>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div
                className="px-3 py-2 text-[11px] border-t shrink-0"
                style={{
                  borderColor: 'var(--pm-border-subtle)',
                  color: 'var(--pm-muted)',
                }}
              >
                {!activeProjectId
                  ? 'Carpeta vacía o sin selección'
                  : boardSortAlpha
                  ? 'Vista ordenada A–Z'
                  : 'Arrastra para reordenar · clic derecho'}
              </div>
            </section>

            {/* RIGHT PANEL: Project Header, Live Board Preview, Project Version History */}
            <main
              key={`detail-pane-${activeProjectId || 'empty'}`}
              className="pm-detail flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden"
            >
              {filteredProjects.length === 0 || !activeProjectId ? (
                <div className="flex-1 flex flex-col items-center justify-center p-8 text-center max-w-sm mx-auto">
                  <div
                    className="w-12 h-12 rounded-xl flex items-center justify-center mb-3 border"
                    style={{
                      backgroundColor: 'var(--pm-card-bg)',
                      borderColor: 'var(--pm-border)',
                      color: 'var(--pm-muted)',
                    }}
                  >
                    {viewFilter === 'favorites' ? (
                      <Star className="w-5 h-5" />
                    ) : (
                      <Search className="w-5 h-5" />
                    )}
                  </div>
                  <h3 className="text-sm font-semibold">
                    {normalizedQuery
                      ? `Sin coincidencias para «${searchQuery.trim()}»`
                      : viewFilter === 'favorites'
                      ? 'No tienes proyectos favoritos aún'
                      : 'No hay proyectos en esta carpeta'}
                  </h3>
                  <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--pm-muted)' }}>
                    {normalizedQuery
                      ? 'Prueba con otro nombre o limpia el filtro de búsqueda.'
                      : viewFilter === 'favorites'
                      ? 'Marca un proyecto como favorito desde su menú de opciones para acceder rápido aquí.'
                      : 'Crea un nuevo proyecto aquí o arrastra uno desde otra carpeta.'}
                  </p>
                  <div className="flex items-center gap-2 mt-4 flex-wrap justify-center">
                    {normalizedQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="pm-row-btn pm-focus px-4 min-h-[40px] rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        Limpiar búsqueda
                      </button>
                    )}
                    {viewFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setViewFilter('all')}
                        className="pm-row-btn pm-focus px-4 min-h-[40px] rounded-lg border text-xs font-medium"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        Ver todos los proyectos
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleCreateProject(
                          viewFilter === 'folder' ? activeFolderFilterId : 'general'
                        )
                      }
                      className="theme-accent-btn pm-focus px-4 min-h-[40px] rounded-lg text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Nuevo proyecto</span>
                    </button>
                  </div>
                </div>
              ) : !activeProjectFull ? (
                <div className="flex-1 flex items-center justify-center p-8 text-xs" style={{ color: 'var(--pm-muted)' }}>
                  Cargando proyecto...
                </div>
              ) : (
                <>
                  {/* Detail Header */}
                  <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-4 flex-wrap shrink-0">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <span
                        className="w-1 h-9 rounded-full shrink-0 mt-0.5"
                        style={{ backgroundColor: selectedProjectColorHex }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        {renamingTarget?.kind === 'detail-project' &&
                        renamingTarget.id === activeProjectFull.id ? (
                          <div className="max-w-md">
                            <PmInlineRenameInput
                              value={renameValue}
                              ariaLabel="Nuevo nombre del proyecto"
                              error={renameError}
                              className="h-9 text-base font-bold px-2.5"
                              onChange={handleRenameChange}
                              onCommit={(val) => void handleInlineRenameCommit(val)}
                              onCancel={cancelInlineRename}
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <h3 className="text-xl font-bold tracking-tight truncate">
                              {activeProjectFull.name}
                            </h3>
                            {isSelectedCurrentOpen && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                                style={{
                                  backgroundColor: 'var(--pm-selected-bg)',
                                  color: 'var(--pm-accent-text)',
                                  boxShadow: 'inset 0 0 0 1px var(--pm-selected-border)',
                                }}
                              >
                                Abierto
                              </span>
                            )}
                          </div>
                        )}

                        <div
                          className="text-xs mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums"
                          style={{ color: 'var(--pm-muted)' }}
                        >
                          <span>{selectedFolderName}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            {activeProjectFull.boards.length}{' '}
                            {activeProjectFull.boards.length === 1 ? 'tablero' : 'tableros'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Modificado {formatHeaderModifiedDate(activeProjectFull.updatedAt)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatBytes(selectedSizeBytes)}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void handleOpenProject(activeProjectFull.id, selectedBoard?.id)
                        }
                        className="theme-accent-btn pm-focus px-4 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap"
                      >
                        Abrir proyecto
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          startInlineRename(
                            { kind: 'detail-project', id: activeProjectFull.id },
                            activeProjectFull.name
                          )
                        }
                        aria-label="Renombrar proyecto"
                        title="Renombrar proyecto"
                        className="pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleDuplicateProject(activeProjectFull.id)}
                        aria-label="Duplicar proyecto"
                        title="Duplicar proyecto"
                        className="pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        <Copy className="w-4 h-4" />
                      </button>

                      {/* Overflow menu ⋯ */}
                      <div className="relative" ref={actionsMenuRef}>
                        <button
                          type="button"
                          onClick={() => {
                            setActionsMenuOpen((v) => !v);
                            setConfirmDeleteId(null);
                          }}
                          aria-label="Más acciones del proyecto"
                          aria-expanded={actionsMenuOpen}
                          title="Más acciones"
                          className="pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center"
                          style={{ borderColor: 'var(--pm-border)' }}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        {actionsMenuOpen && (
                          <div
                            role="menu"
                            className="pm-popover absolute right-0 top-11 w-64 rounded-xl shadow-2xl p-2 z-40 space-y-1.5"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => void handleToggleFavorite(activeProjectFull.id)}
                              className="pm-row-btn pm-focus w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs font-medium text-left"
                            >
                              <Star
                                className="w-3.5 h-3.5"
                                style={{
                                  color: activeProjectFull.favorite
                                    ? 'var(--pm-accent-text)'
                                    : 'var(--pm-muted)',
                                }}
                                fill={activeProjectFull.favorite ? 'currentColor' : 'none'}
                              />
                              <span>
                                {activeProjectFull.favorite
                                  ? 'Quitar de favoritos'
                                  : 'Marcar como favorito'}
                              </span>
                            </button>

                            <div
                              className="border-t pt-1.5"
                              style={{ borderColor: 'var(--pm-border-subtle)' }}
                            >
                              <div
                                className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider"
                                style={{ color: 'var(--pm-muted)' }}
                              >
                                Color de pestaña
                              </div>
                              <div className="px-2.5 py-1 flex items-center gap-2">
                                {PROJECT_TAB_COLORS.map((col) => {
                                  const isCurCol = selectedProjectColorHex === col.hex;
                                  return (
                                    <button
                                      key={col.id}
                                      type="button"
                                      onClick={() =>
                                        void handleChangeProjectColor(activeProjectFull.id, col.id)
                                      }
                                      aria-label={`Color ${col.label}`}
                                      title={col.label}
                                      className="pm-focus w-6 h-6 rounded-full flex items-center justify-center transition-transform hover:scale-110"
                                      style={{
                                        backgroundColor: col.hex,
                                        boxShadow: isCurCol
                                          ? '0 0 0 2px var(--pm-shell-bg), 0 0 0 4px var(--pm-text)'
                                          : undefined,
                                      }}
                                    >
                                      {isCurCol && (
                                        <Check className="w-3 h-3" style={{ color: 'white' }} />
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            <div
                              className="border-t pt-1.5"
                              style={{ borderColor: 'var(--pm-border-subtle)' }}
                            >
                              <label
                                htmlFor="pm-move-folder-select"
                                className="block px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider"
                                style={{ color: 'var(--pm-muted)' }}
                              >
                                Mover a carpeta
                              </label>
                              <div className="px-2 pb-1">
                                <select
                                  id="pm-move-folder-select"
                                  value={activeProjectFull.folderId || 'general'}
                                  onChange={(e) =>
                                    void handleMoveFolder(activeProjectFull.id, e.target.value)
                                  }
                                  className="pm-input pm-focus w-full h-8 px-2 rounded-md text-xs"
                                >
                                  {folders.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div
                              className="border-t pt-1.5"
                              style={{ borderColor: 'var(--pm-border-subtle)' }}
                            >
                              {confirmDeleteId === activeProjectFull.id ? (
                                <div
                                  className="p-2 rounded-lg space-y-2"
                                  style={{ backgroundColor: 'var(--pm-danger-bg)' }}
                                >
                                  <p className="text-[11px] font-medium">
                                    ¿Eliminar «{activeProjectFull.name}» permanentemente?
                                  </p>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleDeleteProject(activeProjectFull.id)}
                                      className="pm-focus flex-1 min-h-[32px] px-2 rounded-md text-xs font-semibold border"
                                      style={{
                                        borderColor: 'var(--pm-danger-text)',
                                        color: 'var(--pm-danger-text)',
                                      }}
                                    >
                                      Eliminar
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="pm-row-btn pm-focus flex-1 min-h-[32px] px-2 rounded-md text-xs font-medium border"
                                      style={{ borderColor: 'var(--pm-border)' }}
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => setConfirmDeleteId(activeProjectFull.id)}
                                  className="pm-row-btn pm-focus w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs font-medium text-left"
                                  style={{ color: 'var(--pm-danger-text)' }}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Eliminar proyecto</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Live Board Preview Frame */}
                  <div className="px-5 flex-1 min-h-[190px] flex flex-col">
                    <div
                      className="flex-1 min-h-0 rounded-xl border overflow-hidden flex flex-col"
                      style={{ borderColor: 'var(--pm-border)' }}
                    >
                      <div
                        className="px-3.5 py-2 border-b flex items-center justify-between gap-2 shrink-0"
                        style={{
                          backgroundColor: 'var(--pm-card-bg)',
                          borderColor: 'var(--pm-border-subtle)',
                        }}
                      >
                        <span className="text-xs font-medium truncate">
                          Vista previa - {selectedBoard?.name || `Tablero ${selectedBoardIndex + 1}`}
                        </span>
                        {selectedBoard && (
                          <span
                            className="text-[11px] tabular-nums shrink-0"
                            style={{ color: 'var(--pm-muted)' }}
                          >
                            {isFixedSizeBoard(selectedBoard)
                              ? `${getPresetInfo(selectedBoard.sizePreset).shortLabel} · `
                              : ''}
                            {selectedBoard.objects.length}{' '}
                            {selectedBoard.objects.length === 1 ? 'elemento' : 'elementos'}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-h-0 relative">
                        <BoardPreviewCanvas
                          board={selectedBoard}
                          settings={settings}
                          cadConfig={cadConfig}
                          variant="preview"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Embedded Version History of the Selected Project */}
                  <section
                    aria-label="Historial de este proyecto"
                    className="px-5 py-3.5 shrink-0 flex flex-col gap-2 max-h-[215px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold">Historial de este proyecto</h4>
                      <span
                        className="text-[11px] tabular-nums"
                        style={{ color: 'var(--pm-muted)' }}
                      >
                        {activeSnapshots.length}{' '}
                        {activeSnapshots.length === 1 ? 'versión guardada' : 'versiones guardadas'}
                      </span>
                    </div>

                    <div className="overflow-y-auto panel-scroll space-y-1 pr-0.5">
                      {/* Current state row */}
                      <div
                        className="min-h-[38px] px-3 py-1.5 rounded-lg flex items-center justify-between gap-3 border"
                        style={{
                          backgroundColor: 'var(--pm-card-bg)',
                          borderColor: 'var(--pm-border-subtle)',
                        }}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Clock
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: 'var(--pm-muted)' }}
                          />
                          <span className="text-xs font-semibold truncate">Versión actual</span>
                        </div>
                        <div className="flex items-center gap-4 shrink-0 text-xs tabular-nums">
                          <span style={{ color: 'var(--pm-muted)' }}>
                            {formatCompactTimestamp(activeProjectFull.updatedAt)}
                          </span>
                          <span style={{ color: 'var(--pm-muted)' }}>
                            {formatBytes(selectedSizeBytes)}
                          </span>
                          <span
                            className="font-semibold text-right min-w-[68px]"
                            style={{ color: 'var(--pm-accent-text)' }}
                          >
                            En uso
                          </span>
                        </div>
                      </div>

                      {/* Saved snapshot rows */}
                      {activeSnapshots.map((snap) => (
                        <div
                          key={snap.snapshotId}
                          className="pm-row-btn min-h-[38px] px-3 py-1.5 rounded-lg flex items-center justify-between gap-3 border"
                          style={{ borderColor: 'var(--pm-border-subtle)' }}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Clock
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: 'var(--pm-muted)' }}
                            />
                            <span className="text-xs font-medium truncate">
                              {snap.snapshotKind === 'manual' ? 'Versión manual' : 'Autoguardado'}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 shrink-0 text-xs tabular-nums">
                            <span style={{ color: 'var(--pm-muted)' }}>
                              {formatCompactTimestamp(snap.savedAt)}
                            </span>
                            <span style={{ color: 'var(--pm-muted)' }}>
                              {snap.sizeBytes ? formatBytes(snap.sizeBytes) : `${snap.boardCount} tab.`}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleRestoreSnapshot(snap.snapshotId)}
                              className="pm-row-btn pm-focus min-w-[68px] min-h-[30px] px-2.5 rounded-md border text-xs font-medium"
                              style={{ borderColor: 'var(--pm-border)' }}
                            >
                              Restaurar
                            </button>
                          </div>
                        </div>
                      ))}

                      {activeSnapshots.length === 0 && (
                        <div
                          className="px-3 py-2 text-[11px] flex items-center justify-between"
                          style={{ color: 'var(--pm-muted)' }}
                        >
                          <span>Sin versiones previas guardadas todavía.</span>
                          <button
                            type="button"
                            onClick={() => void handleCreateManualSnapshot()}
                            className="pm-focus font-medium hover:underline"
                            style={{ color: 'var(--pm-accent-text)' }}
                          >
                            Guardar versión ahora
                          </button>
                        </div>
                      )}
                    </div>
                  </section>
                </>
              )}
            </main>
          </div>
        ) : (
          /* TAB 2: Full Version History Manager */
          <div className="pm-detail flex-1 flex flex-col p-5 overflow-hidden">
            <div className="flex items-center justify-between mb-3 gap-4 flex-wrap">
              <div>
                <h3 className="text-sm font-semibold">
                  Historial de versiones ({activeSnapshots.length} de {MAX_PROJECT_VERSIONS}) —{' '}
                  {activeProjectFull?.name || 'Sin proyecto'}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--pm-muted)' }}>
                  Se conservan las últimas {MAX_PROJECT_VERSIONS} versiones. Al guardar una nueva,
                  se elimina la más antigua.
                </p>
              </div>
              <button
                type="button"
                disabled={!activeProjectFull}
                onClick={() => void handleCreateManualSnapshot()}
                className="theme-accent-btn pm-focus flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 disabled:opacity-45"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar versión ahora</span>
              </button>
            </div>

            <div
              className="flex-1 overflow-y-auto panel-scroll rounded-xl border divide-y"
              style={{ borderColor: 'var(--pm-border)' }}
            >
              {activeSnapshots.map((snap) => (
                <div
                  key={snap.snapshotId}
                  className="px-4 py-3 flex items-center justify-between gap-4"
                  style={{ borderColor: 'var(--pm-border-subtle)' }}
                >
                  <div>
                    <div className="text-xs font-semibold">
                      {snap.name || 'Proyecto sin título'}{' '}
                      <span
                        className="ml-1.5 text-[11px] font-normal"
                        style={{ color: 'var(--pm-muted)' }}
                      >
                        · {snap.snapshotKind === 'manual' ? 'Versión manual' : 'Autoguardado'}
                      </span>
                    </div>
                    <div
                      className="text-[11px] tabular-nums mt-0.5"
                      style={{ color: 'var(--pm-muted)' }}
                    >
                      Guardado el{' '}
                      {snap.savedAt > 0 ? formatDateTime(snap.savedAt) : 'fecha desconocida'} ·{' '}
                      {snap.boardCount || 0} tablero(s)
                      {snap.sizeBytes ? ` · ${formatBytes(snap.sizeBytes)}` : ''}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRestoreSnapshot(snap.snapshotId)}
                    className="pm-row-btn pm-focus flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium border rounded-lg whitespace-nowrap shrink-0"
                    style={{ borderColor: 'var(--pm-border)' }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar versión</span>
                  </button>
                </div>
              ))}
              {activeSnapshots.length === 0 && (
                <div className="p-10 text-center space-y-2">
                  <p className="text-xs" style={{ color: 'var(--pm-muted)' }}>
                    Aún no hay instantáneas registradas para este proyecto. Pulsa «Guardar versión
                    ahora» para crear una.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Right-click context menu */}
        {contextMenu && <PmContextMenu menu={contextMenu} onClose={closeContextMenu} />}
      </div>
    </div>
  );
};
