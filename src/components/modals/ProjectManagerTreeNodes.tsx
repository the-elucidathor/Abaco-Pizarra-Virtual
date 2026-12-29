// V1.11.18 — Bloque 1: Nodos memoizados del árbol, edición inline y menú contextual del Gestor de Archivos
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Star, Trash2 } from 'lucide-react';
import type {
  AppSettings,
  Board,
  FolderRecord,
  ProjectSummary,
} from '../../types/whiteboard';
import type { CadDraftingConfig } from '../../types/cad';
import { BoardPreviewCanvas } from './BoardPreviewCanvas';

export interface PmInlineRenameTarget {
  kind: 'folder' | 'project' | 'board' | 'detail-project';
  id: string;
}

export interface PmContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void;
}

export interface PmContextMenuState {
  x: number;
  y: number;
  title?: string;
  items: PmContextMenuItem[];
}

export const NotebookFolderGlyph: React.FC = React.memo(() => (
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
));

interface PmInlineRenameInputProps {
  value: string;
  ariaLabel: string;
  error?: string | null;
  className?: string;
  onChange: (next: string) => void;
  onCommit: (currentVal: string) => void;
  onCancel: () => void;
}

export const PmInlineRenameInput: React.FC<PmInlineRenameInputProps> = React.memo(
  ({ value, ariaLabel, error, className, onChange, onCommit, onCancel }) => {
    const inputRef = useRef<HTMLInputElement>(null);
    const handledRef = useRef(false);
    const valueRef = useRef(value);
    valueRef.current = value;

    useEffect(() => {
      const el = inputRef.current;
      if (!el) return;
      el.focus();
      el.select();
    }, []);

    return (
      <div
        className="w-full min-w-0 flex flex-col gap-0.5"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          aria-label={ariaLabel}
          aria-invalid={Boolean(error)}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (handledRef.current) return;
            handledRef.current = true;
            onCommit(valueRef.current);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              if (handledRef.current) return;
              handledRef.current = true;
              onCommit(valueRef.current);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              if (handledRef.current) return;
              handledRef.current = true;
              onCancel();
            }
          }}
          className={`pm-input pm-focus w-full min-w-0 rounded-md px-1.5 text-xs font-medium ${
            className || 'h-7'
          }`}
          style={{
            borderColor: error ? 'var(--pm-danger-text)' : 'var(--pm-accent)',
            boxShadow: error
              ? '0 0 0 2px color-mix(in srgb, var(--pm-danger-text) 22%, transparent)'
              : '0 0 0 2px color-mix(in srgb, var(--pm-accent) 22%, transparent)',
          }}
        />
        {error && (
          <span
            role="alert"
            className="text-[10px] leading-tight truncate px-0.5"
            style={{ color: 'var(--pm-danger-text)' }}
          >
            {error}
          </span>
        )}
      </div>
    );
  }
);

interface PmContextMenuProps {
  menu: PmContextMenuState;
  onClose: () => void;
}

export const PmContextMenu: React.FC<PmContextMenuProps> = React.memo(({ menu, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; top: number }>({
    left: menu.x,
    top: menu.y,
  });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setCoords({
      left: Math.min(Math.max(pad, menu.x), maxLeft),
      top: Math.min(Math.max(pad, menu.y), maxTop),
    });
  }, [menu.x, menu.y, menu.items.length]);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    const onScrollOrResize = () => onClose();

    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('blur', onScrollOrResize);
    return () => {
      window.removeEventListener('mousedown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('blur', onScrollOrResize);
    };
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={menu.title || 'Acciones del elemento'}
      className="pm-popover fixed z-[80] min-w-[196px] max-w-[260px] rounded-xl shadow-2xl p-1.5 space-y-0.5 select-none"
      style={{ left: coords.left, top: coords.top }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.title && (
        <div
          className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider truncate border-b mb-1"
          style={{
            color: 'var(--pm-muted)',
            borderColor: 'var(--pm-border-subtle)',
          }}
        >
          {menu.title}
        </div>
      )}
      {menu.items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && (
            <div
              className="my-1 border-t"
              style={{ borderColor: 'var(--pm-border-subtle)' }}
            />
          )}
          <button
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              onClose();
              item.onSelect();
            }}
            className="pm-row-btn pm-focus w-full min-h-[34px] px-2.5 rounded-lg flex items-center gap-2 text-xs font-medium text-left disabled:opacity-45 disabled:pointer-events-none"
            style={{
              color: item.danger ? 'var(--pm-danger-text)' : 'var(--pm-text)',
            }}
          >
            {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
            <span className="truncate">{item.label}</span>
          </button>
        </React.Fragment>
      ))}
    </div>
  );
});

interface PmProjectRowProps {
  project: ProjectSummary;
  colorHex: string;
  isSelected: boolean;
  isOpen: boolean;
  isRenaming: boolean;
  renameValue: string;
  renameError: string | null;
  onRegisterRef: (id: string, el: HTMLButtonElement | null) => void;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onDragStartProject: (id: string) => void;
  onDragEndProject: () => void;
  onContextMenuProject: (e: React.MouseEvent, project: ProjectSummary) => void;
  onRenameChange: (next: string) => void;
  onRenameCommit: (currentVal: string) => void;
  onRenameCancel: () => void;
}

export const PmProjectRow: React.FC<PmProjectRowProps> = React.memo(
  ({
    project,
    colorHex,
    isSelected,
    isOpen,
    isRenaming,
    renameValue,
    renameError,
    onRegisterRef,
    onSelect,
    onOpen,
    onDragStartProject,
    onDragEndProject,
    onContextMenuProject,
    onRenameChange,
    onRenameCommit,
    onRenameCancel,
  }) => {
    if (isRenaming) {
      return (
        <div
          className="pm-row-selected w-full min-h-[34px] px-2 py-1 rounded-lg flex items-center gap-2"
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <span
            className="w-1 h-4 rounded-full shrink-0"
            style={{ backgroundColor: colorHex }}
            aria-hidden="true"
          />
          <PmInlineRenameInput
            value={renameValue}
            ariaLabel={`Editar nombre de ${project.name}`}
            error={renameError}
            className="h-7"
            onChange={onRenameChange}
            onCommit={onRenameCommit}
            onCancel={onRenameCancel}
          />
        </div>
      );
    }

    return (
      <button
        ref={(el) => onRegisterRef(project.id, el)}
        type="button"
        draggable
        onDragStart={(e) => {
          onDragStartProject(project.id);
          e.dataTransfer.setData('text/abaco-project', project.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={onDragEndProject}
        onClick={() => onSelect(project.id)}
        onDoubleClick={() => onOpen(project.id)}
        onContextMenu={(e) => onContextMenuProject(e, project)}
        title={`${project.name} (clic derecho para opciones)`}
        className={`pm-row-btn pm-focus w-full min-h-[34px] px-2 rounded-lg flex items-center justify-between gap-2 text-xs text-left ${
          isSelected ? 'pm-row-selected font-semibold' : 'font-medium'
        }`}
      >
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="w-1 h-4 rounded-full shrink-0"
            style={{ backgroundColor: colorHex }}
            aria-hidden="true"
          />
          <span className="truncate">{project.name}</span>
        </span>
        <span className="flex items-center gap-1.5 shrink-0">
          {project.favorite && (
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
            {project.boardCount}
          </span>
        </span>
      </button>
    );
  }
);

interface PmFolderNodeProps {
  folder: FolderRecord;
  folderProjects: ProjectSummary[];
  totalInFolder: number;
  isExpanded: boolean;
  isFolderSelected: boolean;
  isDragTarget: boolean;
  isRenamingFolder: boolean;
  activeProjectId: string;
  openProjectId: string;
  renamingTarget: PmInlineRenameTarget | null;
  renameValue: string;
  renameError: string | null;
  hasSearchQuery: boolean;
  draggingProjectId: string | null;
  resolveColorHex: (projectId: string, color?: ProjectSummary['color']) => string;
  onToggleExpand: (folderId: string) => void;
  onSelectFolder: (folderId: string) => void;
  onDeleteFolder: (folderId: string) => void;
  onCreateProjectInFolder: (folderId: string) => void;
  onDragOverFolder: (folderId: string) => void;
  onDragLeaveFolder: (folderId: string) => void;
  onDropProjectOnFolder: (projectId: string, folderId: string) => void;
  onContextMenuFolder: (e: React.MouseEvent, folder: FolderRecord) => void;
  onRegisterProjectRef: (id: string, el: HTMLButtonElement | null) => void;
  onSelectProject: (id: string) => void;
  onOpenProject: (id: string) => void;
  onDragStartProject: (id: string) => void;
  onDragEndProject: () => void;
  onContextMenuProject: (e: React.MouseEvent, project: ProjectSummary) => void;
  onRenameChange: (next: string) => void;
  onRenameCommit: (currentVal: string) => void;
  onRenameCancel: () => void;
}

export const PmFolderNode: React.FC<PmFolderNodeProps> = React.memo(
  ({
    folder,
    folderProjects,
    totalInFolder,
    isExpanded,
    isFolderSelected,
    isDragTarget,
    isRenamingFolder,
    activeProjectId,
    openProjectId,
    renamingTarget,
    renameValue,
    renameError,
    hasSearchQuery,
    draggingProjectId,
    resolveColorHex,
    onToggleExpand,
    onSelectFolder,
    onDeleteFolder,
    onCreateProjectInFolder,
    onDragOverFolder,
    onDragLeaveFolder,
    onDropProjectOnFolder,
    onContextMenuFolder,
    onRegisterProjectRef,
    onSelectProject,
    onOpenProject,
    onDragStartProject,
    onDragEndProject,
    onContextMenuProject,
    onRenameChange,
    onRenameCommit,
    onRenameCancel,
  }) => {
    return (
      <div
        onDragOver={(e) => {
          if (!draggingProjectId) return;
          e.preventDefault();
          onDragOverFolder(folder.id);
        }}
        onDragLeave={() => onDragLeaveFolder(folder.id)}
        onDrop={(e) => {
          e.preventDefault();
          const pid = e.dataTransfer.getData('text/abaco-project') || draggingProjectId;
          if (pid) {
            onDropProjectOnFolder(pid, folder.id);
          } else {
            onDragLeaveFolder(folder.id);
          }
        }}
        className="rounded-lg transition-colors"
        style={{
          boxShadow: isDragTarget ? 'inset 0 0 0 2px var(--pm-accent)' : undefined,
          backgroundColor: isDragTarget ? 'var(--pm-selected-bg)' : undefined,
        }}
      >
        <div
          className="group flex items-center gap-0.5"
          onContextMenu={(e) => {
            if (!isRenamingFolder) {
              onContextMenuFolder(e, folder);
            }
          }}
        >
          <button
            type="button"
            onClick={() => onToggleExpand(folder.id)}
            aria-label={isExpanded ? `Contraer ${folder.name}` : `Expandir ${folder.name}`}
            aria-expanded={isExpanded}
            className="pm-row-btn pm-focus w-6 h-8 rounded flex items-center justify-center shrink-0"
            style={{ color: 'var(--pm-muted)' }}
          >
            {isExpanded ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {isRenamingFolder ? (
            <div className="flex-1 min-w-0 px-1.5 py-1 flex items-center gap-2 pm-row-selected rounded-lg">
              <NotebookFolderGlyph />
              <PmInlineRenameInput
                value={renameValue}
                ariaLabel={`Editar nombre de carpeta ${folder.name}`}
                error={renameError}
                className="h-7"
                onChange={onRenameChange}
                onCommit={onRenameCommit}
                onCancel={onRenameCancel}
              />
            </div>
          ) : (
            <button
              type="button"
              onClick={() => onSelectFolder(folder.id)}
              onDoubleClick={() => onToggleExpand(folder.id)}
              title={`${folder.name} (clic derecho para editar nombre)`}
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
          )}

          {folder.id !== 'general' && !isRenamingFolder && (
            <button
              type="button"
              onClick={() => onDeleteFolder(folder.id)}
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
            {folderProjects.map((proj) => (
              <PmProjectRow
                key={proj.id}
                project={proj}
                colorHex={resolveColorHex(proj.id, proj.color)}
                isSelected={proj.id === activeProjectId}
                isOpen={proj.id === openProjectId}
                isRenaming={renamingTarget?.kind === 'project' && renamingTarget.id === proj.id}
                renameValue={renameValue}
                renameError={
                  renamingTarget?.kind === 'project' && renamingTarget.id === proj.id
                    ? renameError
                    : null
                }
                onRegisterRef={onRegisterProjectRef}
                onSelect={onSelectProject}
                onOpen={onOpenProject}
                onDragStartProject={onDragStartProject}
                onDragEndProject={onDragEndProject}
                onContextMenuProject={onContextMenuProject}
                onRenameChange={onRenameChange}
                onRenameCommit={onRenameCommit}
                onRenameCancel={onRenameCancel}
              />
            ))}

            {folderProjects.length === 0 && !hasSearchQuery && (
              <div className="px-2 py-1.5 flex items-center justify-between text-[11px]">
                <span style={{ color: 'var(--pm-muted)' }}>Carpeta vacía</span>
                <button
                  type="button"
                  onClick={() => onCreateProjectInFolder(folder.id)}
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
  }
);

interface PmBoardRowProps {
  board: Board;
  originalIndex: number;
  projectId: string;
  settings?: AppSettings;
  cadConfig: CadDraftingConfig;
  isActive: boolean;
  isDropTarget: boolean;
  isDraggable: boolean;
  isRenaming: boolean;
  renameValue: string;
  renameError: string | null;
  onSelect: (boardId: string) => void;
  onOpen: (projectId: string, boardId: string) => void;
  onDragStartBoard: (boardId: string) => void;
  onDragOverBoard: (boardId: string) => void;
  onDragLeaveBoard: (boardId: string) => void;
  onDropBoard: (sourceBoardId: string, targetBoardId: string) => void;
  onDragEndBoard: () => void;
  onContextMenuBoard: (e: React.MouseEvent, board: Board) => void;
  onRenameChange: (next: string) => void;
  onRenameCommit: (currentVal: string) => void;
  onRenameCancel: () => void;
}

export const PmBoardRow: React.FC<PmBoardRowProps> = React.memo(
  ({
    board,
    originalIndex,
    projectId,
    settings,
    cadConfig,
    isActive,
    isDropTarget,
    isDraggable,
    isRenaming,
    renameValue,
    renameError,
    onSelect,
    onOpen,
    onDragStartBoard,
    onDragOverBoard,
    onDragLeaveBoard,
    onDropBoard,
    onDragEndBoard,
    onContextMenuBoard,
    onRenameChange,
    onRenameCommit,
    onRenameCancel,
  }) => {
    if (isRenaming) {
      return (
        <div
          className="pm-row-selected w-full min-h-[54px] px-2.5 py-2 rounded-lg flex items-center gap-2.5"
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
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
            <PmInlineRenameInput
              value={renameValue}
              ariaLabel={`Editar nombre de tablero ${board.name}`}
              error={renameError}
              className="h-7"
              onChange={onRenameChange}
              onCommit={onRenameCommit}
              onCancel={onRenameCancel}
            />
          </div>
        </div>
      );
    }

    return (
      <button
        type="button"
        draggable={isDraggable}
        onDragStart={(e) => {
          onDragStartBoard(board.id);
          e.dataTransfer.setData('text/abaco-board', board.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragOver={(e) => {
          if (!isDraggable) return;
          e.preventDefault();
          onDragOverBoard(board.id);
        }}
        onDragLeave={() => onDragLeaveBoard(board.id)}
        onDrop={(e) => {
          e.preventDefault();
          const src = e.dataTransfer.getData('text/abaco-board');
          onDropBoard(src, board.id);
        }}
        onDragEnd={onDragEndBoard}
        onClick={() => onSelect(board.id)}
        onDoubleClick={() => onOpen(projectId, board.id)}
        onContextMenu={(e) => onContextMenuBoard(e, board)}
        title={`${board.name} (clic derecho para opciones)`}
        className={`pm-row-btn pm-focus w-full min-h-[54px] px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-left ${
          isActive ? 'pm-row-selected' : ''
        }`}
        style={{
          boxShadow: isDropTarget ? 'inset 0 2px 0 0 var(--pm-accent)' : undefined,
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
            Tablero {originalIndex + 1}
          </div>
        </div>
      </button>
    );
  }
);
