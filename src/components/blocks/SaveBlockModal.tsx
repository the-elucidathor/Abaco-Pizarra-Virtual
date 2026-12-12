import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Blocks, Check, Search, X } from 'lucide-react';
import type { AppSettings, CustomBlockRecord } from '../../types/whiteboard';
import type { CadDraftingConfig } from '../../types/cad';
import {
  blockNameKey,
  MAX_CUSTOM_BLOCKS,
  normalizeBlockName,
  type PreparedBlockDraft,
} from '../../services/customBlocksService';
import { BlockThumbPreview } from './BlockThumbPreview';

interface SaveBlockModalProps {
  isOpen: boolean;
  draft: PreparedBlockDraft | null;
  existingBlocks: CustomBlockRecord[];
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  onSave: (params: {
    name: string;
    overwriteBlockId?: string;
    replaceBlockId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

export const SaveBlockModal: React.FC<SaveBlockModalProps> = ({
  isOpen,
  draft,
  existingBlocks,
  settings,
  cadConfig,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateTarget, setDuplicateTarget] = useState<CustomBlockRecord | null>(null);
  const [replaceBlockId, setReplaceBlockId] = useState<string | null>(null);
  const [replaceSearch, setReplaceSearch] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const isAtLimit = existingBlocks.length >= MAX_CUSTOM_BLOCKS;

  useEffect(() => {
    if (!isOpen) return;
    setName('');
    setErrorMsg(null);
    setDuplicateTarget(null);
    setReplaceBlockId(null);
    setReplaceSearch('');
    setIsSaving(false);
    const id = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [isOpen, draft]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isOpen, onClose]);

  const cleanName = useMemo(() => normalizeBlockName(name), [name]);
  const liveDuplicate = useMemo(() => {
    if (!cleanName) return null;
    const key = blockNameKey(cleanName);
    return existingBlocks.find((b) => blockNameKey(b.name) === key) || null;
  }, [cleanName, existingBlocks]);

  const filteredReplaceCandidates = useMemo(() => {
    const q = blockNameKey(replaceSearch);
    if (!q) return existingBlocks;
    return existingBlocks.filter((b) => blockNameKey(b.name).includes(q));
  }, [existingBlocks, replaceSearch]);

  if (!isOpen || !draft) return null;

  const needsReplacementSelection = isAtLimit && !liveDuplicate;
  const activeDuplicate = duplicateTarget || liveDuplicate;

  const handleConfirmSave = async (opts?: {
    overwriteBlockId?: string;
    replaceId?: string;
  }) => {
    if (isSaving) return;
    if (!cleanName) {
      setErrorMsg('Escribe un nombre obligatorio para guardar el bloque.');
      inputRef.current?.focus();
      return;
    }

    if (liveDuplicate && !opts?.overwriteBlockId && !opts?.replaceId) {
      setDuplicateTarget(liveDuplicate);
      setErrorMsg(null);
      return;
    }

    const chosenReplaceId = opts?.replaceId ?? replaceBlockId ?? undefined;
    if (needsReplacementSelection && !chosenReplaceId) {
      setErrorMsg(
        'Se alcanzó el límite de 50 bloques. Selecciona un bloque existente para reemplazarlo.'
      );
      return;
    }

    setIsSaving(true);
    setErrorMsg(null);
    const res = await onSave({
      name: cleanName,
      overwriteBlockId: opts?.overwriteBlockId,
      replaceBlockId: chosenReplaceId,
    });
    setIsSaving(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'No se pudo guardar el bloque.');
      return;
    }
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-[80] flex items-center justify-center p-4 pm-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-block-modal-title"
      onClick={onClose}
    >
      <div
        className="blk-theme-scope blk-panel w-full max-w-lg rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--blk-border-subtle)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Blocks
              className="w-4.5 h-4.5 shrink-0"
              style={{ color: 'var(--blk-accent-text)' }}
              aria-hidden="true"
            />
            <h2 id="save-block-modal-title" className="text-sm font-semibold truncate">
              Guardar como bloque personalizado
            </h2>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <span
              className="text-xs font-medium tabular-nums"
              style={{ color: 'var(--blk-muted)' }}
            >
              {existingBlocks.length} / {MAX_CUSTOM_BLOCKS}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar diálogo"
              className="blk-row-btn blk-focus p-1.5 rounded-lg"
              style={{ color: 'var(--blk-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto panel-scroll">
          {/* Preview card */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium">Vista previa de la selección</span>
              <span className="tabular-nums" style={{ color: 'var(--blk-muted)' }}>
                {draft.objects.length}{' '}
                {draft.objects.length === 1 ? 'elemento' : 'elementos'}
                {draft.hasAssociativeDimensions ? ' · Cotas vinculadas' : ''}
              </span>
            </div>
            <div
              className="w-full h-36 rounded-lg border overflow-hidden"
              style={{ borderColor: 'var(--blk-border)' }}
            >
              <BlockThumbPreview
                objects={draft.objects}
                width={draft.width}
                height={draft.height}
                settings={settings}
                cadConfig={cadConfig}
                padding={16}
              />
            </div>
          </div>

          {/* Required Name Field */}
          <form
            id="save-block-form"
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmSave();
            }}
            className="space-y-1.5"
          >
            <label htmlFor="blk-name-input" className="block text-xs font-medium">
              Nombre del bloque <span style={{ color: 'var(--blk-danger-text)' }}>*</span>
            </label>
            <input
              ref={inputRef}
              id="blk-name-input"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDuplicateTarget(null);
                setErrorMsg(null);
              }}
              placeholder="Ej. Armadura tipo Pratt, Viga apoyada..."
              className="blk-input blk-focus w-full h-10 px-3 rounded-lg text-sm"
            />
          </form>

          {/* Duplicate name warning */}
          {activeDuplicate && (
            <div
              className="p-3 rounded-lg border space-y-2.5"
              style={{
                backgroundColor: 'var(--blk-warn-bg)',
                borderColor: 'color-mix(in srgb, var(--blk-warn-text) 38%, transparent)',
              }}
              role="alert"
            >
              <div className="flex items-start gap-2 text-xs leading-relaxed">
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--blk-warn-text)' }}
                />
                <span>
                  Ya existe un bloque llamado <strong>«{activeDuplicate.name}»</strong>. ¿Deseas
                  sobrescribirlo con esta selección o usar otro nombre?
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setDuplicateTarget(null);
                    inputRef.current?.focus();
                    inputRef.current?.select();
                  }}
                  className="blk-row-btn blk-focus min-h-[34px] px-3 rounded-lg border text-xs font-medium whitespace-nowrap"
                  style={{ borderColor: 'var(--blk-border)' }}
                >
                  Cambiar nombre
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    void handleConfirmSave({ overwriteBlockId: activeDuplicate.id })
                  }
                  className="theme-accent-btn blk-focus min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap"
                >
                  Sobrescribir bloque
                </button>
              </div>
            </div>
          )}

          {/* 50-block limit replacement flow */}
          {needsReplacementSelection && (
            <div
              className="p-3 rounded-lg border space-y-2.5"
              style={{
                backgroundColor: 'var(--blk-warn-bg)',
                borderColor: 'color-mix(in srgb, var(--blk-warn-text) 38%, transparent)',
              }}
              role="alert"
            >
              <div className="flex items-start gap-2 text-xs leading-relaxed">
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--blk-warn-text)' }}
                />
                <span>
                  Alcanzaste el límite de <strong>50 / 50 bloques</strong>. Selecciona un bloque
                  existente para eliminarlo y reemplazarlo por el nuevo, o cancela sin perder tu
                  selección.
                </span>
              </div>

              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--blk-muted)' }}
                />
                <input
                  type="text"
                  value={replaceSearch}
                  onChange={(e) => setReplaceSearch(e.target.value)}
                  placeholder="Filtrar bloque a reemplazar..."
                  aria-label="Filtrar bloque a reemplazar"
                  className="blk-input blk-focus w-full h-8 pl-8 pr-3 rounded-md text-xs"
                />
              </div>

              <div
                className="max-h-44 overflow-y-auto panel-scroll rounded-lg border divide-y"
                style={{
                  backgroundColor: 'var(--blk-surface)',
                  borderColor: 'var(--blk-border)',
                }}
              >
                {filteredReplaceCandidates.map((blk) => {
                  const selected = replaceBlockId === blk.id;
                  return (
                    <button
                      key={blk.id}
                      type="button"
                      onClick={() => {
                        setReplaceBlockId(blk.id);
                        setErrorMsg(null);
                      }}
                      className="blk-row-btn blk-focus w-full px-2.5 py-2 flex items-center gap-2.5 text-left"
                      style={{
                        borderColor: 'var(--blk-border-subtle)',
                        backgroundColor: selected ? 'var(--blk-selected-bg)' : undefined,
                      }}
                    >
                      <div
                        className="w-11 h-8 rounded border overflow-hidden shrink-0"
                        style={{ borderColor: 'var(--blk-border)' }}
                      >
                        <BlockThumbPreview
                          objects={blk.objects}
                          width={blk.width}
                          height={blk.height}
                          settings={settings}
                          cadConfig={cadConfig}
                          padding={3}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate">{blk.name}</div>
                        <div
                          className="text-[11px] tabular-nums"
                          style={{ color: 'var(--blk-muted)' }}
                        >
                          {blk.objects.length}{' '}
                          {blk.objects.length === 1 ? 'elemento' : 'elementos'}
                        </div>
                      </div>
                      <div
                        className="w-4.5 h-4.5 rounded-full border flex items-center justify-center shrink-0"
                        style={{
                          borderColor: selected ? 'var(--blk-accent)' : 'var(--blk-border)',
                          backgroundColor: selected ? 'var(--blk-accent)' : 'transparent',
                          color: 'var(--blk-accent-btn-text)',
                        }}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </div>
                    </button>
                  );
                })}
                {filteredReplaceCandidates.length === 0 && (
                  <div
                    className="px-3 py-4 text-center text-xs"
                    style={{ color: 'var(--blk-muted)' }}
                  >
                    Sin coincidencias para «{replaceSearch}».
                  </div>
                )}
              </div>
            </div>
          )}

          {errorMsg && (
            <p
              className="text-xs font-medium px-3 py-2 rounded-lg"
              style={{
                backgroundColor: 'var(--blk-danger-bg)',
                color: 'var(--blk-danger-text)',
              }}
              role="status"
            >
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-end gap-2.5 shrink-0"
          style={{ borderColor: 'var(--blk-border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="blk-row-btn blk-focus min-h-[38px] px-4 rounded-lg border text-xs font-medium whitespace-nowrap"
            style={{ borderColor: 'var(--blk-border)' }}
          >
            Cancelar
          </button>
          {!activeDuplicate && (
            <button
              type="submit"
              form="save-block-form"
              disabled={isSaving || (needsReplacementSelection && !replaceBlockId)}
              className="theme-accent-btn blk-focus min-h-[38px] px-4 rounded-lg text-xs font-semibold whitespace-nowrap disabled:opacity-45 disabled:pointer-events-none"
            >
              {needsReplacementSelection
                ? isSaving
                  ? 'Reemplazando...'
                  : 'Reemplazar y guardar'
                : isSaving
                ? 'Guardando...'
                : 'Guardar bloque'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
