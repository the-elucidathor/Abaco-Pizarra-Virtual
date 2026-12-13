import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Blocks,
  Check,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AppSettings, CustomBlockRecord } from '../../types/whiteboard';
import type { CadDraftingConfig } from '../../types/cad';
import {
  blockNameKey,
  MAX_CUSTOM_BLOCKS,
  normalizeBlockName,
} from '../../services/customBlocksService';
import { BlockThumbPreview } from './BlockThumbPreview';

interface BlocksSidebarPanelProps {
  blocks: CustomBlockRecord[];
  canSaveSelection: boolean;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  onRequestSaveSelection: () => void;
  onInsertBlock: (block: CustomBlockRecord) => void;
  onRenameBlock: (
    blockId: string,
    nextName: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onDeleteBlock: (blockId: string) => Promise<void>;
  onClose: () => void;
}

export const BlocksSidebarPanel: React.FC<BlocksSidebarPanelProps> = ({
  blocks,
  canSaveSelection,
  settings,
  cadConfig,
  onRequestSaveSelection,
  onInsertBlock,
  onRenameBlock,
  onDeleteBlock,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('[data-block-menu-root="true"]')) return;
      setOpenMenuId(null);
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [openMenuId]);

  useEffect(() => {
    if (renamingId) {
      const id = window.requestAnimationFrame(() => {
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
      });
      return () => window.cancelAnimationFrame(id);
    }
  }, [renamingId]);

  const filteredBlocks = useMemo(() => {
    const q = blockNameKey(searchQuery);
    if (!q) return blocks;
    return blocks.filter((b) => blockNameKey(b.name).includes(q));
  }, [blocks, searchQuery]);

  const startRename = (blk: CustomBlockRecord) => {
    setOpenMenuId(null);
    setConfirmDeleteId(null);
    setRenamingId(blk.id);
    setRenameValue(blk.name);
    setRenameError(null);
  };

  const commitRename = async (blk: CustomBlockRecord) => {
    const clean = normalizeBlockName(renameValue);
    if (!clean) {
      setRenameError('El nombre es obligatorio.');
      return;
    }
    if (clean === blk.name) {
      setRenamingId(null);
      setRenameError(null);
      return;
    }
    const res = await onRenameBlock(blk.id, clean);
    if (!res.ok) {
      setRenameError(res.error || 'Ya existe un bloque con ese nombre.');
      return;
    }
    setRenamingId(null);
    setRenameError(null);
  };

  return (
    <div
      ref={panelRef}
      className="blk-theme-scope blk-panel fixed left-16 top-16 w-[328px] max-w-[calc(100vw-5rem)] max-h-[calc(100vh-5.5rem)] rounded-xl shadow-2xl flex flex-col z-50 overflow-hidden"
      role="region"
      aria-label="Panel de bloques personalizados"
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3.5 py-2.5 border-b shrink-0 gap-2"
        style={{
          backgroundColor: 'var(--blk-surface-alt)',
          borderColor: 'var(--blk-border-subtle)',
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Blocks
            className="w-4 h-4 shrink-0"
            style={{ color: 'var(--blk-accent-text)' }}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold truncate">Bloques</span>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <span
            className="text-xs font-medium tabular-nums"
            style={{ color: 'var(--blk-muted)' }}
            title={`${blocks.length} de ${MAX_CUSTOM_BLOCKS} bloques guardados`}
          >
            {blocks.length} / {MAX_CUSTOM_BLOCKS}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="blk-row-btn blk-focus p-1 rounded-md"
            style={{ color: 'var(--blk-muted)' }}
            title="Cerrar panel"
            aria-label="Cerrar panel de bloques"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Save selection CTA + Search */}
      <div
        className="p-3 border-b space-y-2.5 shrink-0"
        style={{ borderColor: 'var(--blk-border-subtle)' }}
      >
        <button
          type="button"
          disabled={!canSaveSelection}
          onClick={onRequestSaveSelection}
          title={
            canSaveSelection
              ? 'Guardar la agrupación, polilínea o selección actual como bloque reutilizable'
              : 'Selecciona una agrupación, polilínea o 2 o más elementos en el lienzo'
          }
          className="theme-accent-btn blk-focus w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          <span>Guardar selección</span>
        </button>

        {blocks.length > 0 && (
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--blk-muted)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar bloques..."
              aria-label="Buscar bloques por nombre"
              className="blk-input blk-focus w-full h-8 pl-8 pr-7 rounded-lg text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Limpiar búsqueda"
                className="blk-focus absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded"
                style={{ color: 'var(--blk-muted)' }}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Block cards or empty states */}
      <div className="p-3 overflow-y-auto panel-scroll flex-1 min-h-[160px]">
        {blocks.length === 0 ? (
          <div className="py-7 px-3 text-center space-y-2.5">
            <div
              className="w-10 h-10 rounded-xl mx-auto flex items-center justify-center border"
              style={{
                backgroundColor: 'var(--blk-card-bg)',
                borderColor: 'var(--blk-border)',
                color: 'var(--blk-accent-text)',
              }}
            >
              <Blocks className="w-5 h-5" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold">Sin bloques guardados todavía</p>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--blk-muted)' }}>
              Selecciona una agrupación, polilínea o 2 o más elementos en el lienzo y pulsa{' '}
              <strong>«+ Guardar selección»</strong> o clic derecho →{' '}
              <strong>«Guardar como bloque...»</strong>.
            </p>
          </div>
        ) : filteredBlocks.length === 0 ? (
          <div className="py-7 px-3 text-center space-y-2.5">
            <p className="text-xs" style={{ color: 'var(--blk-muted)' }}>
              No se encontraron bloques para «{searchQuery}».
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="blk-row-btn blk-focus px-3 min-h-[32px] rounded-lg border text-xs font-medium"
              style={{ borderColor: 'var(--blk-border)' }}
            >
              Limpiar búsqueda
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filteredBlocks.map((blk) => {
              const isRenaming = renamingId === blk.id;
              const isConfirmDelete = confirmDeleteId === blk.id;
              const isMenuOpen = openMenuId === blk.id;

              return (
                <div
                  key={blk.id}
                  draggable={!isRenaming && !isConfirmDelete}
                  onDragStart={(e) => {
                    if (isRenaming || isConfirmDelete) {
                      e.preventDefault();
                      return;
                    }
                    e.dataTransfer.setData('text/abaco-block', blk.id);
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  className="blk-card group relative rounded-lg flex flex-col overflow-visible"
                >
                  {/* Visual preview trigger */}
                  <div className="relative h-[76px] w-full rounded-t-[7px] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => onInsertBlock(blk)}
                      title={`Insertar «${blk.name}» en el lienzo (o arrástralo)`}
                      className="blk-focus w-full h-full block text-left cursor-pointer"
                    >
                      <BlockThumbPreview
                        objects={blk.objects}
                        width={blk.width}
                        height={blk.height}
                        settings={settings}
                        cadConfig={cadConfig}
                        padding={8}
                      />
                    </button>

                    {/* Quick hover/focus delete action */}
                    {!isConfirmDelete && !isRenaming && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId(null);
                          setConfirmDeleteId(blk.id);
                        }}
                        title="Eliminar bloque"
                        aria-label={`Eliminar bloque ${blk.name}`}
                        className="blk-focus absolute top-1.5 right-1.5 w-6 h-6 rounded-md border flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                        style={{
                          backgroundColor: 'color-mix(in srgb, var(--blk-surface) 92%, transparent)',
                          borderColor: 'var(--blk-border)',
                          color: 'var(--blk-danger-text)',
                        }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  {/* Card footer / inline rename / inline delete confirmation */}
                  {isConfirmDelete ? (
                    <div
                      className="p-2 border-t space-y-1.5 rounded-b-[7px]"
                      style={{
                        borderColor: 'var(--blk-border-subtle)',
                        backgroundColor: 'var(--blk-danger-bg)',
                      }}
                    >
                      <p className="text-[11px] font-medium leading-tight">
                        ¿Eliminar «{blk.name}»?
                      </p>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteBlock(blk.id);
                            setConfirmDeleteId(null);
                          }}
                          className="blk-focus flex-1 min-h-[26px] px-1.5 rounded border text-[11px] font-semibold"
                          style={{
                            borderColor: 'var(--blk-danger-text)',
                            color: 'var(--blk-danger-text)',
                          }}
                        >
                          Eliminar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="blk-row-btn blk-focus flex-1 min-h-[26px] px-1.5 rounded border text-[11px]"
                          style={{ borderColor: 'var(--blk-border)' }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : isRenaming ? (
                    <div
                      className="p-1.5 border-t space-y-1"
                      style={{ borderColor: 'var(--blk-border-subtle)' }}
                    >
                      <div className="flex items-center gap-1">
                        <input
                          ref={renameInputRef}
                          type="text"
                          maxLength={80}
                          value={renameValue}
                          onChange={(e) => {
                            setRenameValue(e.target.value);
                            setRenameError(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void commitRename(blk);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              setRenamingId(null);
                              setRenameError(null);
                            }
                          }}
                          aria-label="Nuevo nombre del bloque"
                          className="blk-input blk-focus flex-1 min-w-0 h-7 px-1.5 rounded text-[11px]"
                        />
                        <button
                          type="button"
                          onClick={() => void commitRename(blk)}
                          aria-label="Confirmar nombre"
                          className="theme-accent-btn blk-focus w-7 h-7 rounded flex items-center justify-center shrink-0"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {renameError && (
                        <p
                          className="text-[10px] leading-tight"
                          style={{ color: 'var(--blk-danger-text)' }}
                        >
                          {renameError}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div
                      className="px-2 py-1.5 border-t flex items-center justify-between gap-1"
                      style={{ borderColor: 'var(--blk-border-subtle)' }}
                    >
                      <button
                        type="button"
                        onClick={() => onInsertBlock(blk)}
                        className="blk-focus min-w-0 flex-1 text-left rounded"
                        title={`${blk.name} — Clic para insertar o arrastra al lienzo`}
                      >
                        <div className="text-[11px] font-semibold truncate">{blk.name}</div>
                        <div
                          className="text-[10px] tabular-nums"
                          style={{ color: 'var(--blk-muted)' }}
                        >
                          {blk.objects.length} elem.
                        </div>
                      </button>

                      {/* Overflow actions menu */}
                      <div className="relative shrink-0" data-block-menu-root="true">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenMenuId(isMenuOpen ? null : blk.id);
                          }}
                          aria-label={`Acciones de ${blk.name}`}
                          aria-expanded={isMenuOpen}
                          aria-haspopup="menu"
                          className="blk-row-btn blk-focus w-6 h-6 rounded flex items-center justify-center"
                          style={{ color: 'var(--blk-muted)' }}
                        >
                          <MoreHorizontal className="w-3.5 h-3.5" />
                        </button>

                        {isMenuOpen && (
                          <div
                            role="menu"
                            className="blk-panel absolute right-0 bottom-7 w-40 rounded-lg shadow-xl p-1 z-30 space-y-0.5"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                onInsertBlock(blk);
                              }}
                              className="blk-row-btn blk-focus w-full px-2 py-1.5 rounded text-left text-[11px] flex items-center gap-2 whitespace-nowrap"
                            >
                              <Plus className="w-3 h-3 shrink-0" />
                              <span>Insertar en lienzo</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => startRename(blk)}
                              className="blk-row-btn blk-focus w-full px-2 py-1.5 rounded text-left text-[11px] flex items-center gap-2 whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3 shrink-0" />
                              <span>Renombrar</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenMenuId(null);
                                setConfirmDeleteId(blk.id);
                              }}
                              className="blk-row-btn blk-focus w-full px-2 py-1.5 rounded text-left text-[11px] flex items-center gap-2 whitespace-nowrap"
                              style={{ color: 'var(--blk-danger-text)' }}
                            >
                              <Trash2 className="w-3 h-3 shrink-0" />
                              <span>Eliminar</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
