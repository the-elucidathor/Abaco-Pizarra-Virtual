import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FolderPlus,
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
  listFolders,
  listProjectSummaries,
  listSnapshots,
  loadProject,
  MAX_PROJECT_VERSIONS,
  restoreBackupJson,
  restoreSnapshotWithCheckpoint,
  saveProject,
  saveProjectDetailed,
} from '../../services/storageService';
import { createEmptyBoard, createNewProject } from '../../data/defaultTemplates';
import { getPresetInfo, isFixedSizeBoard } from '../../utils/boardSizes';
import { formatBytes, formatDateTime, uid } from '../../utils/id';
import { BoardPreviewCanvas } from './BoardPreviewCanvas';

interface ProjectManagerModalProps {
  currentProject: WhiteboardProject;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  onSelectProject: (project: WhiteboardProject) => void;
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

const NotebookFolderGlyph: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    aria-hidden="true"
    className="shrink-0"
  >
    <rect
      x="2"
      y="1.5"
      width="12"
      height="13"
      rx="2"
      fill="var(--pm-folder-fill)"
    />
    <rect
      x="2"
      y="1.5"
      width="2.6"
      height="13"
      rx="1"
      fill="var(--pm-folder-ink)"
      opacity="0.28"
    />
    <path
      d="M6.6 5.3h3.6M6.6 8h3.6M6.6 10.7h2.4"
      stroke="var(--pm-folder-ink)"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  currentProject,
  settings,
  cadConfig = DEFAULT_CAD_CONFIG,
  onSelectProject,
  onBeforeSwitchProject,
  onRequestNewProject,
  onNotifyToast,
  onClose,
}) => {
  const [tab, setTab] = useState<'projects' | 'versions'>('projects');
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(currentProject.id);
  const [selectedProjectFull, setSelectedProjectFull] =
    useState<WhiteboardProject>(currentProject);
  const [selectedBoardId, setSelectedBoardId] = useState<string>(currentProject.activeBoardId);
  const [snapshots, setSnapshots] = useState<ProjectSnapshotMeta[]>([]);

  const [viewFilter, setViewFilter] = useState<'all' | 'favorites' | 'folder'>('all');
  const [activeFolderFilterId, setActiveFolderFilterId] = useState<string>('general');
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [boardSortAlpha, setBoardSortAlpha] = useState(false);

  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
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
  const selectedProjectIdRef = useRef<string>(selectedProjectId);
  selectedProjectIdRef.current = selectedProjectId;

  const refreshData = useCallback(async (focusProjectId?: string) => {
    try {
      const targetId = focusProjectId || selectedProjectIdRef.current;
      const [fList, pList, sList] = await Promise.all([
        listFolders(),
        listProjectSummaries(),
        listSnapshots(targetId),
      ]);
      const safeFolders = Array.isArray(fList) ? fList : [];
      const safeProjects = Array.isArray(pList) ? pList : [];
      setFolders(safeFolders);
      setProjects(safeProjects);
      if (targetId === selectedProjectIdRef.current) {
        setSnapshots(Array.isArray(sList) ? sList : []);
      }
      setRecentIds(getRecentOpenedProjectIds());

      setExpandedFolders((prev) => {
        const next = { ...prev };
        for (const f of safeFolders) {
          if (next[f.id] === undefined) next[f.id] = true;
        }
        return next;
      });
    } catch {
      setStatusMessage('No se pudo actualizar completamente la lista local.');
    }
  }, []);

  useEffect(() => {
    refreshData(selectedProjectIdRef.current);
  }, [refreshData]);

  // Keep selectedProjectFull and snapshots synced cleanly on selectedProjectId change (race-safe)
  useEffect(() => {
    let cancelled = false;
    listSnapshots(selectedProjectId)
      .then((sList) => {
        if (!cancelled) {
          setSnapshots(Array.isArray(sList) ? sList : []);
        }
      })
      .catch(() => {
        if (!cancelled) setSnapshots([]);
      });

    if (selectedProjectId === currentProject.id) {
      setSelectedProjectFull(currentProject);
      setSelectedBoardId((prev) =>
        currentProject.boards.some((b) => b.id === prev)
          ? prev
          : currentProject.activeBoardId || currentProject.boards[0]?.id || ''
      );
      return () => {
        cancelled = true;
      };
    }

    loadProject(selectedProjectId).then((loaded) => {
      if (cancelled || !loaded) return;
      setSelectedProjectFull(loaded);
      setSelectedBoardId((prev) =>
        loaded.boards.some((b) => b.id === prev)
          ? prev
          : loaded.activeBoardId || loaded.boards[0]?.id || ''
      );
    });
    return () => {
      cancelled = true;
    };
  }, [selectedProjectId, currentProject]);

  // Close overflow menu on outside click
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

  // Global keyboard shortcuts inside modal: Ctrl/Cmd+K, Escape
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
        if (actionsMenuOpen) {
          setActionsMenuOpen(false);
          return;
        }
        if (confirmDeleteId) {
          setConfirmDeleteId(null);
          return;
        }
        if (renamingId) {
          setRenamingId(null);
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
  }, [actionsMenuOpen, confirmDeleteId, renamingId, creatingFolder, onClose]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (normalizedQuery) {
        return p.name.toLowerCase().includes(normalizedQuery);
      }
      if (viewFilter === 'favorites' && !p.favorite) return false;
      if (viewFilter === 'folder' && (p.folderId || 'general') !== activeFolderFilterId) {
        return false;
      }
      return true;
    });
  }, [projects, viewFilter, activeFolderFilterId, normalizedQuery]);

  // Lista ordenada visualmente para navegación con flechas (↑/↓) y búsqueda
  const navigableProjects = useMemo(() => {
    if (viewFilter === 'favorites' && !normalizedQuery) {
      return filteredProjects;
    }
    const ordered: ProjectSummary[] = [];
    const seen = new Set<string>();
    for (const folder of folders) {
      const matches = projects.filter(
        (p) =>
          (p.folderId || 'general') === folder.id &&
          (!normalizedQuery || p.name.toLowerCase().includes(normalizedQuery))
      );
      for (const p of matches) {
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
  }, [folders, projects, filteredProjects, viewFilter, normalizedQuery]);

  // Mantener un proyecto válido seleccionado cuando cambia un filtro o búsqueda
  useEffect(() => {
    if (filteredProjects.length === 0) return;
    if (!filteredProjects.some((p) => p.id === selectedProjectId)) {
      const nextProj = filteredProjects[0];
      const nextFolderId = nextProj.folderId || 'general';
      setSelectedProjectId(nextProj.id);
      setExpandedFolders((prev) =>
        prev[nextFolderId] === true ? prev : { ...prev, [nextFolderId]: true }
      );
    }
  }, [filteredProjects, selectedProjectId]);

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
    const list = Array.isArray(selectedProjectFull?.boards) ? selectedProjectFull.boards : [];
    if (!boardSortAlpha) return list;
    return [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [selectedProjectFull?.boards, boardSortAlpha]);

  const selectedBoardIndex = useMemo(() => {
    const raw = selectedProjectFull?.boards || [];
    const idx = raw.findIndex((b) => b.id === selectedBoardId);
    return idx >= 0 ? idx : 0;
  }, [selectedProjectFull?.boards, selectedBoardId]);

  const selectedBoard: Board | null = useMemo(() => {
    const raw = selectedProjectFull?.boards || [];
    return raw.find((b) => b.id === selectedBoardId) || raw[0] || null;
  }, [selectedProjectFull?.boards, selectedBoardId]);

  const persistProjectMutation = async (
    updatedProject: WhiteboardProject,
    createSnap = false
  ): Promise<WhiteboardProject> => {
    const saved = await saveProject(updatedProject, createSnap);
    setSelectedProjectFull(saved);
    if (saved.id === currentProject.id) {
      onSelectProject(saved);
    }
    await refreshData(saved.id);
    return saved;
  };

  const handleSelectProjectRow = useCallback(
    (id: string, options?: { keepDrawer?: boolean }) => {
      const target = projects.find((p) => p.id === id);
      const targetFolderId = target?.folderId || 'general';
      setSelectedProjectId(id);
      setExpandedFolders((prev) =>
        prev[targetFolderId] === true ? prev : { ...prev, [targetFolderId]: true }
      );
      if (viewFilter === 'folder' && activeFolderFilterId !== targetFolderId) {
        setActiveFolderFilterId(targetFolderId);
      } else if (viewFilter === 'favorites' && target && !target.favorite) {
        setViewFilter('all');
      }
      setActionsMenuOpen(false);
      setConfirmDeleteId(null);
      setRenamingId(null);
      if (!options?.keepDrawer) {
        setMobileSidebarOpen(false);
      }
    },
    [projects, viewFilter, activeFolderFilterId]
  );

  const handleOpenProject = async (id: string, boardIdToActivate?: string) => {
    await onBeforeSwitchProject?.();
    let loaded = id === currentProject.id ? selectedProjectFull : await loadProject(id);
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
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) {
      setCreatingFolder(false);
      return;
    }
    const created = await createFolder(newFolderName.trim());
    setNewFolderName('');
    setCreatingFolder(false);
    setExpandedFolders((prev) => ({ ...prev, [created.id]: true }));
    await refreshData();
  };

  const handleDeleteFolder = async (folderId: string) => {
    if (folderId === 'general') return;
    const inFolder = projects.filter((p) => p.folderId === folderId);
    for (const summary of inFolder) {
      const full = await loadProject(summary.id);
      if (full) {
        const moved = { ...full, folderId: 'general' };
        await saveProject(moved, false);
        if (moved.id === currentProject.id) onSelectProject(moved);
      }
    }
    await deleteFolder(folderId);
    if (viewFilter === 'folder' && activeFolderFilterId === folderId) {
      setViewFilter('all');
    }
    await refreshData();
  };

  const handleCreateProject = async (overrideFolderId?: string) => {
    const targetFolder =
      overrideFolderId ||
      (viewFilter === 'folder' ? activeFolderFilterId : selectedProjectFull?.folderId || 'general');
    await onBeforeSwitchProject?.();
    if (onRequestNewProject) {
      onClose();
      onRequestNewProject(targetFolder);
      return;
    }
    const proj = createNewProject(`Proyecto ${projects.length + 1}`, targetFolder);
    await saveProject(proj, true);
    onSelectProject(proj);
    onClose();
  };

  const handleDuplicateProject = async (id: string) => {
    const orig = id === currentProject.id ? currentProject : await loadProject(id);
    if (!orig) return;
    const copy: WhiteboardProject = {
      ...JSON.parse(JSON.stringify(orig)),
      id: uid('proj'),
      name: `${orig.name} (Copia)`,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await saveProject(copy, true);
    setStatusMessage(`Proyecto duplicado: ${copy.name}`);
    setSelectedProjectId(copy.id);
    await refreshData(copy.id);
  };

  const handleRenameCommit = async (id: string) => {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    const orig = id === currentProject.id ? currentProject : await loadProject(id);
    if (orig && orig.name !== trimmed) {
      await persistProjectMutation({ ...orig, name: trimmed }, false);
    }
    setRenamingId(null);
  };

  const handleMoveFolder = async (id: string, folderId: string) => {
    const orig = id === currentProject.id ? currentProject : await loadProject(id);
    if (!orig || orig.folderId === folderId) return;
    await persistProjectMutation({ ...orig, folderId }, false);
    const destName = folderMap.get(folderId)?.name || folderId;
    setStatusMessage(`Proyecto movido a «${destName}».`);
    setActionsMenuOpen(false);
  };

  const handleToggleFavorite = async (id: string) => {
    const orig = id === currentProject.id ? currentProject : await loadProject(id);
    if (!orig) return;
    const nextFav = !orig.favorite;
    await persistProjectMutation({ ...orig, favorite: nextFav }, false);
    setActionsMenuOpen(false);
  };

  const handleChangeProjectColor = async (id: string, color: ProjectTabColor) => {
    const orig = id === currentProject.id ? currentProject : await loadProject(id);
    if (!orig) return;
    await persistProjectMutation({ ...orig, color }, false);
  };

  const handleDeleteProject = async (id: string) => {
    if (projects.length <= 1) {
      setStatusMessage('Debe existir al menos un proyecto local.');
      setConfirmDeleteId(null);
      return;
    }
    await deleteProject(id);
    const remaining = projects.filter((p) => p.id !== id);
    if (id === currentProject.id && remaining.length > 0) {
      const nextProj = await loadProject(remaining[0].id);
      if (nextProj) {
        onSelectProject(nextProj);
        setSelectedProjectId(nextProj.id);
      }
    } else if (remaining.length > 0) {
      setSelectedProjectId(remaining[0].id);
    }
    setConfirmDeleteId(null);
    setActionsMenuOpen(false);
    await refreshData(remaining[0]?.id);
  };

  const handleAddBoard = async () => {
    const proj =
      selectedProjectFull.id === currentProject.id
        ? currentProject
        : await loadProject(selectedProjectFull.id);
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
  };

  const handleReorderBoard = async (sourceId: string, targetId: string) => {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const proj =
      selectedProjectFull.id === currentProject.id
        ? currentProject
        : await loadProject(selectedProjectFull.id);
    if (!proj) return;
    const list = [...proj.boards];
    const fromIdx = list.findIndex((b) => b.id === sourceId);
    const toIdx = list.findIndex((b) => b.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    setBoardSortAlpha(false);
    await persistProjectMutation({ ...proj, boards: list }, false);
  };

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
    const targetProj =
      selectedProjectFull.id === currentProject.id
        ? currentProject
        : await loadProject(selectedProjectFull.id);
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
    const targetProj =
      selectedProjectFull.id === currentProject.id
        ? currentProject
        : await loadProject(selectedProjectFull.id);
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

      setSelectedProjectFull(res.restoredProject);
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
      const curIdx = list.findIndex((p) => p.id === selectedProjectId);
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
      const match = list.find((p) => p.id === selectedProjectId) || list[0];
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
    () => projects.find((p) => p.id === selectedProjectId),
    [projects, selectedProjectId]
  );

  const selectedSizeBytes = useMemo(() => {
    if (selectedSummary?.sizeBytes) return selectedSummary.sizeBytes;
    try {
      return new Blob([JSON.stringify(selectedProjectFull)]).size;
    } catch {
      return 0;
    }
  }, [selectedSummary?.sizeBytes, selectedProjectFull]);

  const selectedProjectColorHex = resolveProjectColorHex(
    selectedProjectFull.id,
    selectedProjectFull.color ?? selectedSummary?.color
  );

  const selectedFolderName =
    folderMap.get(selectedProjectFull.folderId || 'general')?.name || 'General';

  const isSelectedCurrentOpen = selectedProjectFull.id === currentProject.id;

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
                  {snapshots.length} de {MAX_PROJECT_VERSIONS}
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
                        const isSel = rp.id === selectedProjectId;
                        const barColor = resolveProjectColorHex(rp.id, rp.color);
                        return (
                          <button
                            key={`recent-${rp.id}`}
                            type="button"
                            onClick={() => handleSelectProjectRow(rp.id)}
                            onDoubleClick={() => handleOpenProject(rp.id)}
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
                          if (e.key === 'Enter') handleCreateFolder();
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
                        onClick={handleCreateFolder}
                        aria-label="Confirmar carpeta"
                        className="theme-accent-btn pm-focus w-8 h-8 rounded-md flex items-center justify-center shrink-0"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="space-y-1">
                    {folders.map((folder) => {
                      const folderProjects = projects.filter(
                        (p) =>
                          (p.folderId || 'general') === folder.id &&
                          (!normalizedQuery || p.name.toLowerCase().includes(normalizedQuery))
                      );
                      const totalInFolder = projects.filter(
                        (p) => (p.folderId || 'general') === folder.id
                      ).length;
                      const isExpanded = normalizedQuery
                        ? folderProjects.length > 0
                        : expandedFolders[folder.id] !== false;
                      const isFolderSelected =
                        viewFilter === 'folder' && activeFolderFilterId === folder.id;
                      const isDragTarget = dragOverFolderId === folder.id;

                      return (
                        <div
                          key={folder.id}
                          onDragOver={(e) => {
                            if (!draggingProjectId) return;
                            e.preventDefault();
                            if (dragOverFolderId !== folder.id) {
                              setDragOverFolderId(folder.id);
                            }
                          }}
                          onDragLeave={() => {
                            if (dragOverFolderId === folder.id) setDragOverFolderId(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const pid = e.dataTransfer.getData('text/abaco-project') || draggingProjectId;
                            setDragOverFolderId(null);
                            setDraggingProjectId(null);
                            if (pid) handleMoveFolder(pid, folder.id);
                          }}
                          className="rounded-lg transition-colors"
                          style={{
                            boxShadow: isDragTarget
                              ? 'inset 0 0 0 2px var(--pm-accent)'
                              : undefined,
                            backgroundColor: isDragTarget ? 'var(--pm-selected-bg)' : undefined,
                          }}
                        >
                          <div className="group flex items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedFolders((prev) => ({
                                  ...prev,
                                  [folder.id]: !isExpanded,
                                }));
                              }}
                              aria-label={
                                isExpanded ? `Contraer ${folder.name}` : `Expandir ${folder.name}`
                              }
                              className="pm-row-btn pm-focus w-6 h-8 rounded flex items-center justify-center shrink-0"
                              style={{ color: 'var(--pm-muted)' }}
                            >
                              {isExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setViewFilter('folder');
                                setActiveFolderFilterId(folder.id);
                                setExpandedFolders((prev) => ({ ...prev, [folder.id]: true }));
                              }}
                              className={`pm-row-btn pm-focus flex-1 min-w-0 min-h-[34px] px-1.5 rounded-lg flex items-center justify-between gap-2 text-xs ${
                                isFolderSelected ? 'pm-row-selected font-semibold' : 'font-medium'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <NotebookFolderGlyph />
                                <span className="truncate">{folder.name}</span>
                              </span>
                              <span
                                className="tabular-nums text-[11px] shrink-0"
                                style={{ color: 'var(--pm-muted)' }}
                              >
                                {totalInFolder}
                              </span>
                            </button>

                            {folder.id !== 'general' && (
                              <button
                                type="button"
                                onClick={() => handleDeleteFolder(folder.id)}
                                aria-label={`Eliminar carpeta ${folder.name}`}
                                title="Eliminar carpeta (mueve sus proyectos a General)"
                                className="opacity-0 group-hover:opacity-100 focus:opacity-100 pm-focus w-7 h-7 rounded flex items-center justify-center shrink-0"
                                style={{ color: 'var(--pm-danger-text)' }}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>

                          {isExpanded && (
                            <div className="pl-5 pr-0.5 py-0.5 space-y-0.5">
                              {folderProjects.map((proj) => {
                                const isSel = proj.id === selectedProjectId;
                                const isOpen = proj.id === currentProject.id;
                                const barHex = resolveProjectColorHex(proj.id, proj.color);
                                return (
                                  <button
                                    key={proj.id}
                                    ref={(el) => {
                                      if (el) {
                                        projectButtonRefs.current.set(proj.id, el);
                                      } else {
                                        projectButtonRefs.current.delete(proj.id);
                                      }
                                    }}
                                    type="button"
                                    draggable
                                    onDragStart={(e) => {
                                      setDraggingProjectId(proj.id);
                                      e.dataTransfer.setData('text/abaco-project', proj.id);
                                      e.dataTransfer.effectAllowed = 'move';
                                    }}
                                    onDragEnd={() => {
                                      setDraggingProjectId(null);
                                      setDragOverFolderId(null);
                                    }}
                                    onClick={() => handleSelectProjectRow(proj.id)}
                                    onDoubleClick={() => handleOpenProject(proj.id)}
                                    className={`pm-row-btn pm-focus w-full min-h-[34px] px-2 rounded-lg flex items-center justify-between gap-2 text-xs text-left ${
                                      isSel ? 'pm-row-selected font-semibold' : 'font-medium'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <span
                                        className="w-1 h-4 rounded-full shrink-0"
                                        style={{ backgroundColor: barHex }}
                                        aria-hidden="true"
                                      />
                                      <span className="truncate">{proj.name}</span>
                                    </span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                      {proj.favorite && (
                                        <Star
                                          className="w-3 h-3"
                                          style={{ color: 'var(--pm-accent-text)' }}
                                          fill="currentColor"
                                          aria-label="Favorito"
                                        />
                                      )}
                                      {isOpen && (
                                        <span
                                          className="w-2 h-2 rounded-full"
                                          style={{ backgroundColor: 'var(--pm-accent)' }}
                                          title="Proyecto abierto actualmente"
                                        />
                                      )}
                                      <span
                                        className="tabular-nums text-[11px]"
                                        style={{ color: 'var(--pm-muted)' }}
                                      >
                                        {proj.boardCount}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}

                              {folderProjects.length === 0 && !normalizedQuery && (
                                <div className="px-2 py-1.5 flex items-center justify-between text-[11px]">
                                  <span style={{ color: 'var(--pm-muted)' }}>Carpeta vacía</span>
                                  <button
                                    type="button"
                                    onClick={() => handleCreateProject(folder.id)}
                                    className="pm-focus font-medium hover:underline"
                                    style={{ color: 'var(--pm-accent-text)' }}
                                  >
                                    Crear aquí
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* + Nuevo proyecto */}
                  <button
                    type="button"
                    onClick={() => handleCreateProject()}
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
                      onClick={handleExportFullBackup}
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

            {/* CENTER PANEL: Boards of Selected Project (~250 px) */}
            <section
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
                  onClick={handleAddBoard}
                  className="pm-row-btn pm-focus flex-1 min-h-[40px] px-3 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap"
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
                  onClick={() => setBoardSortAlpha((v) => !v)}
                  aria-label="Ordenar tableros"
                  title={
                    boardSortAlpha
                      ? 'Orden alfabético activo (clic para orden original)'
                      : 'Ordenar tableros alfabéticamente'
                  }
                  className={`pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 ${
                    boardSortAlpha ? 'pm-row-selected' : ''
                  }`}
                  style={{ borderColor: 'var(--pm-border)' }}
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto panel-scroll p-2.5 space-y-1.5">
                {displayedBoards.map((board) => {
                  const originalIdx = selectedProjectFull.boards.findIndex(
                    (b) => b.id === board.id
                  );
                  const isActiveBoard = board.id === selectedBoard?.id;
                  const isDropTarget = dragOverBoardId === board.id && draggingBoardId !== board.id;

                  return (
                    <button
                      key={board.id}
                      type="button"
                      draggable={!boardSortAlpha}
                      onDragStart={(e) => {
                        setDraggingBoardId(board.id);
                        e.dataTransfer.setData('text/abaco-board', board.id);
                        e.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragOver={(e) => {
                        if (!draggingBoardId || boardSortAlpha) return;
                        e.preventDefault();
                        if (dragOverBoardId !== board.id) setDragOverBoardId(board.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverBoardId === board.id) setDragOverBoardId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const src = e.dataTransfer.getData('text/abaco-board') || draggingBoardId;
                        setDraggingBoardId(null);
                        setDragOverBoardId(null);
                        if (src) handleReorderBoard(src, board.id);
                      }}
                      onDragEnd={() => {
                        setDraggingBoardId(null);
                        setDragOverBoardId(null);
                      }}
                      onClick={() => setSelectedBoardId(board.id)}
                      onDoubleClick={() => handleOpenProject(selectedProjectFull.id, board.id)}
                      className={`pm-row-btn pm-focus w-full min-h-[54px] px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-left ${
                        isActiveBoard ? 'pm-row-selected' : ''
                      }`}
                      style={{
                        boxShadow: isDropTarget
                          ? 'inset 0 2px 0 0 var(--pm-accent)'
                          : undefined,
                      }}
                    >
                      <div
                        className="w-[46px] h-[34px] rounded-md border overflow-hidden shrink-0"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        <BoardPreviewCanvas
                          board={board}
                          settings={settings}
                          cadConfig={cadConfig}
                          variant="thumb"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold truncate">{board.name}</div>
                        <div
                          className="text-[11px] tabular-nums mt-0.5"
                          style={{ color: 'var(--pm-muted)' }}
                        >
                          Tablero {originalIdx + 1}
                        </div>
                      </div>
                    </button>
                  );
                })}

                {displayedBoards.length === 0 && (
                  <div className="p-4 text-center space-y-2">
                    <p className="text-xs" style={{ color: 'var(--pm-muted)' }}>
                      Este proyecto aún no tiene tableros.
                    </p>
                    <button
                      type="button"
                      onClick={handleAddBoard}
                      className="theme-accent-btn pm-focus px-3 min-h-[36px] rounded-lg text-xs font-medium"
                    >
                      Crear primer tablero
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleAddBoard}
                  className="pm-row-btn pm-focus w-full min-h-[38px] mt-1 px-3 rounded-lg flex items-center gap-2 text-xs font-medium"
                  style={{ color: 'var(--pm-accent-text)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Nuevo tablero</span>
                </button>
              </div>

              <div
                className="px-3 py-2 text-[11px] border-t shrink-0"
                style={{
                  borderColor: 'var(--pm-border-subtle)',
                  color: 'var(--pm-muted)',
                }}
              >
                {boardSortAlpha ? 'Vista ordenada A–Z' : 'Arrastra para reordenar'}
              </div>
            </section>

            {/* RIGHT PANEL: Project Header, Live Board Preview, Project Version History */}
            <main className="pm-detail flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden">
              {filteredProjects.length === 0 ? (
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
                  <div className="flex items-center gap-2 mt-4">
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
                        handleCreateProject(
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
                        {renamingId === selectedProjectFull.id ? (
                          <div className="flex items-center gap-2 max-w-md">
                            <input
                              autoFocus
                              type="text"
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={() => handleRenameCommit(selectedProjectFull.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleRenameCommit(selectedProjectFull.id);
                                if (e.key === 'Escape') {
                                  e.stopPropagation();
                                  setRenamingId(null);
                                }
                              }}
                              aria-label="Nuevo nombre del proyecto"
                              className="pm-input pm-focus w-full h-9 px-2.5 rounded-lg text-base font-bold"
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 min-w-0 flex-wrap">
                            <h3 className="text-xl font-bold tracking-tight truncate">
                              {selectedProjectFull.name}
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
                            {selectedProjectFull.boards.length}{' '}
                            {selectedProjectFull.boards.length === 1 ? 'tablero' : 'tableros'}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Modificado {formatHeaderModifiedDate(selectedProjectFull.updatedAt)}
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
                          handleOpenProject(selectedProjectFull.id, selectedBoard?.id)
                        }
                        className="theme-accent-btn pm-focus px-4 min-h-[40px] rounded-lg text-xs font-semibold whitespace-nowrap"
                      >
                        Abrir proyecto
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setRenamingId(selectedProjectFull.id);
                          setRenameValue(selectedProjectFull.name);
                        }}
                        aria-label="Renombrar proyecto"
                        title="Renombrar proyecto"
                        className="pm-row-btn pm-focus w-10 h-10 rounded-lg border flex items-center justify-center"
                        style={{ borderColor: 'var(--pm-border)' }}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDuplicateProject(selectedProjectFull.id)}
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
                              onClick={() => handleToggleFavorite(selectedProjectFull.id)}
                              className="pm-row-btn pm-focus w-full min-h-[36px] px-2.5 rounded-lg flex items-center gap-2 text-xs font-medium text-left"
                            >
                              <Star
                                className="w-3.5 h-3.5"
                                style={{
                                  color: selectedProjectFull.favorite
                                    ? 'var(--pm-accent-text)'
                                    : 'var(--pm-muted)',
                                }}
                                fill={selectedProjectFull.favorite ? 'currentColor' : 'none'}
                              />
                              <span>
                                {selectedProjectFull.favorite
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
                                        handleChangeProjectColor(selectedProjectFull.id, col.id)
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
                                  value={selectedProjectFull.folderId || 'general'}
                                  onChange={(e) =>
                                    handleMoveFolder(selectedProjectFull.id, e.target.value)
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
                              {confirmDeleteId === selectedProjectFull.id ? (
                                <div
                                  className="p-2 rounded-lg space-y-2"
                                  style={{ backgroundColor: 'var(--pm-danger-bg)' }}
                                >
                                  <p className="text-[11px] font-medium">
                                    ¿Eliminar «{selectedProjectFull.name}» permanentemente?
                                  </p>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteProject(selectedProjectFull.id)}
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
                                  onClick={() => setConfirmDeleteId(selectedProjectFull.id)}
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
                        {snapshots.length}{' '}
                        {snapshots.length === 1 ? 'versión guardada' : 'versiones guardadas'}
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
                            {formatCompactTimestamp(selectedProjectFull.updatedAt)}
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
                      {snapshots.map((snap) => (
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
                              onClick={() => handleRestoreSnapshot(snap.snapshotId)}
                              className="pm-row-btn pm-focus min-w-[68px] min-h-[30px] px-2.5 rounded-md border text-xs font-medium"
                              style={{ borderColor: 'var(--pm-border)' }}
                            >
                              Restaurar
                            </button>
                          </div>
                        </div>
                      ))}

                      {snapshots.length === 0 && (
                        <div
                          className="px-3 py-2 text-[11px] flex items-center justify-between"
                          style={{ color: 'var(--pm-muted)' }}
                        >
                          <span>Sin versiones previas guardadas todavía.</span>
                          <button
                            type="button"
                            onClick={handleCreateManualSnapshot}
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
                  Historial de versiones ({snapshots.length} de {MAX_PROJECT_VERSIONS}) —{' '}
                  {selectedProjectFull.name}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--pm-muted)' }}>
                  Se conservan las últimas {MAX_PROJECT_VERSIONS} versiones. Al guardar una nueva,
                  se elimina la más antigua.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCreateManualSnapshot}
                className="theme-accent-btn pm-focus flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Guardar versión ahora</span>
              </button>
            </div>

            <div
              className="flex-1 overflow-y-auto panel-scroll rounded-xl border divide-y"
              style={{ borderColor: 'var(--pm-border)' }}
            >
              {snapshots.map((snap) => (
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
                    onClick={() => handleRestoreSnapshot(snap.snapshotId)}
                    className="pm-row-btn pm-focus flex items-center gap-1.5 px-3 min-h-[36px] text-xs font-medium border rounded-lg whitespace-nowrap shrink-0"
                    style={{ borderColor: 'var(--pm-border)' }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restaurar versión</span>
                  </button>
                </div>
              ))}
              {snapshots.length === 0 && (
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
      </div>
    </div>
  );
};
