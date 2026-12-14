import React, { useEffect } from 'react';
import { Layers, X } from 'lucide-react';
import { LayerManagerPanel, type LayerManagerPanelProps } from '../LayerManagerPanel';

export interface LayerManagerModalProps extends Omit<LayerManagerPanelProps, 'variant' | 'onOpenModal'> {
  isOpen: boolean;
  boardName?: string;
  onClose: () => void;
}

export const LayerManagerModal: React.FC<LayerManagerModalProps> = ({
  isOpen,
  boardName,
  onClose,
  ...panelProps
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{
        backgroundColor: 'color-mix(in srgb, var(--ui-bg) 52%, rgba(0, 0, 0, 0.56))',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl h-[78vh] max-h-[680px] rounded-2xl border shadow-2xl flex flex-col overflow-hidden"
        style={{
          backgroundColor: 'var(--ui-surface)',
          borderColor: 'var(--ui-border)',
          color: 'var(--ui-text)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-3 shrink-0"
          style={{
            backgroundColor: 'var(--ui-surface-alt)',
            borderColor: 'var(--ui-border)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'var(--ui-accent-soft)',
                borderColor: 'var(--ui-accent)',
                color: 'var(--ui-accent-text)',
              }}
            >
              <Layers className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold truncate">Administrador de capas</h2>
              {boardName && (
                <p
                  className="text-[11px] truncate"
                  style={{ color: 'var(--ui-text-muted)' }}
                >
                  Tablero: {boardName} · Propiedades Por capa, grupos y orden visual
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Cerrar administrador de capas (Esc)"
            className="p-1.5 rounded-lg border opacity-80 hover:opacity-100 transition-opacity"
            style={{
              backgroundColor: 'var(--ui-surface)',
              borderColor: 'var(--ui-border)',
              color: 'var(--ui-text)',
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-4 flex flex-col">
          <LayerManagerPanel {...panelProps} variant="modal" />
        </div>
      </div>
    </div>
  );
};
