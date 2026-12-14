import React, { useMemo, useRef } from 'react';
import type {
  FillConfig,
  FillMode,
  GradientKind,
  HatchPatternKind,
  Layer,
} from '../types/whiteboard';
import {
  DEFAULT_FILL_CONFIG,
  normalizeFillConfig,
  resolveShapeLayerColor,
} from '../utils/fillUtils';
import { ColorSwatchPicker } from './ColorSwatchPicker';

interface FillStylePanelProps {
  config: FillConfig;
  isMixed?: boolean;
  allowNone?: boolean;
  disabled?: boolean;
  compact?: boolean;
  title?: string;
  layers?: Layer[];
  activeLayerId?: string;
  defaultInk?: string;
  customSwatches?: string[];
  onUpdateCustomSwatches?: (next: string[]) => void;
  onChange: (next: FillConfig, recordHistory?: boolean) => void;
  onStartColorPreview?: () => void;
  onPreviewConfig?: (next: FillConfig) => void;
  onCommitConfig?: (next: FillConfig) => void;
  onCancelColorPreview?: () => void;
}

const MODE_OPTIONS: { id: FillMode; label: string }[] = [
  { id: 'none', label: 'Ninguno' },
  { id: 'solid', label: 'Sólido' },
  { id: 'gradient', label: 'Degradado' },
  { id: 'hatch', label: 'Achurado' },
];

const HATCH_PATTERN_OPTIONS: { id: HatchPatternKind; label: string }[] = [
  { id: 'lines', label: 'Líneas' },
  { id: 'crosshatch', label: 'Cruzado' },
  { id: 'horizontal', label: 'Horiz.' },
  { id: 'vertical', label: 'Vert.' },
  { id: 'dots', label: 'Puntos' },
  { id: 'structural', label: 'Estruct.' },
];

const HATCH_ANGLE_PRESETS = [0, 30, 45, 60, 90, -45];
const GRADIENT_ANGLE_PRESETS = [0, 45, 90, 135, 180];

export const FillStylePanel: React.FC<FillStylePanelProps> = ({
  config,
  isMixed = false,
  allowNone = true,
  disabled = false,
  compact = false,
  title,
  layers,
  activeLayerId,
  defaultInk = '#1e293b',
  customSwatches,
  onUpdateCustomSwatches,
  onChange,
  onStartColorPreview,
  onPreviewConfig,
  onCommitConfig,
  onCancelColorPreview,
}) => {
  const safe = useMemo(() => normalizeFillConfig(config), [config]);
  const sliderSnapActiveRef = useRef(false);

  const visibleModes = allowNone ? MODE_OPTIONS : MODE_OPTIONS.filter((m) => m.id !== 'none');

  const resolvedLayerColor = useMemo(
    () => resolveShapeLayerColor(activeLayerId || '', layers, defaultInk),
    [activeLayerId, layers, defaultInk]
  );

  const patchConfig = (patch: Partial<FillConfig>, recordHistory = true) => {
    const next = normalizeFillConfig({ ...safe, ...patch });
    onChange(next, recordHistory);
  };

  const handleSliderStart = () => {
    if (!onStartColorPreview || sliderSnapActiveRef.current) return;
    sliderSnapActiveRef.current = true;
    onStartColorPreview();
  };

  const handleSliderMove = (patch: Partial<FillConfig>) => {
    const next = normalizeFillConfig({ ...safe, ...patch });
    if (onPreviewConfig) {
      onPreviewConfig(next);
    } else {
      onChange(next, false);
    }
  };

  const handleSliderEnd = (patch: Partial<FillConfig>) => {
    const next = normalizeFillConfig({ ...safe, ...patch });
    if (sliderSnapActiveRef.current && onCommitConfig) {
      sliderSnapActiveRef.current = false;
      onCommitConfig(next);
    } else {
      sliderSnapActiveRef.current = false;
      onChange(next, true);
    }
  };

  const primaryDisplayColor = safe.useLayerColor ? resolvedLayerColor : safe.color;

  return (
    <div className="space-y-2.5 text-xs" style={{ color: 'var(--ui-text)' }}>
      {title && (
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--ui-text-muted)' }}
          >
            {title}
          </span>
          {isMixed && (
            <span
              className="text-[10px] font-medium px-1.5 py-0.5 rounded border"
              style={{
                borderColor: 'var(--ui-border)',
                backgroundColor: 'var(--ui-surface-alt)',
                color: 'var(--ui-text-muted)',
              }}
            >
              Mixto
            </span>
          )}
        </div>
      )}

      {/* Tipo de relleno */}
      <div
        className={`grid gap-1 p-0.5 rounded-lg border ${
          visibleModes.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
        style={{
          backgroundColor: 'var(--ui-surface-alt)',
          borderColor: 'var(--ui-border)',
        }}
      >
        {visibleModes.map((m) => {
          const isActive = !isMixed && safe.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              onClick={() =>
                patchConfig({
                  mode: m.id,
                  opacity:
                    safe.mode === 'none' && m.id !== 'none'
                      ? DEFAULT_FILL_CONFIG.opacity
                      : safe.opacity,
                })
              }
              style={
                isActive
                  ? {
                      backgroundColor: 'var(--ui-accent)',
                      color: 'var(--ui-accent-btn-text)',
                    }
                  : { color: 'var(--ui-text-muted)' }
              }
              className="px-1.5 py-1 rounded text-[11px] font-medium transition-colors disabled:opacity-45 truncate cursor-pointer"
              title={`Relleno: ${m.label}`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      {safe.mode !== 'none' && (
        <div className="space-y-2.5">
          {/* Color principal + Por capa */}
          <div className="flex items-center justify-between gap-2">
            <span style={{ color: 'var(--ui-text-muted)' }}>
              {safe.mode === 'gradient' ? 'Color inicial' : 'Color de relleno'}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => patchConfig({ useLayerColor: !safe.useLayerColor })}
                style={
                  safe.useLayerColor
                    ? {
                        backgroundColor: 'var(--ui-accent-soft)',
                        borderColor: 'var(--ui-accent)',
                        color: 'var(--ui-text)',
                      }
                    : {
                        backgroundColor: 'var(--ui-surface)',
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text-muted)',
                      }
                }
                className="px-2 py-1 rounded border text-[10.5px] font-medium transition-colors disabled:opacity-45 cursor-pointer"
                title="Heredar el color configurado en la capa activa"
              >
                Por capa
              </button>
              <ColorSwatchPicker
                compact={compact}
                disabled={disabled}
                value={isMixed ? 'mixed' : primaryDisplayColor}
                customSwatches={customSwatches}
                onUpdateCustomSwatches={onUpdateCustomSwatches}
                onStartPreview={onStartColorPreview}
                onPreviewColor={(c) => {
                  const next = normalizeFillConfig({
                    ...safe,
                    color: c,
                    useLayerColor: false,
                  });
                  if (onPreviewConfig) onPreviewConfig(next);
                  else onChange(next, false);
                }}
                onCommitColor={(c) => {
                  const next = normalizeFillConfig({
                    ...safe,
                    color: c,
                    useLayerColor: false,
                  });
                  if (onCommitConfig) onCommitConfig(next);
                  else onChange(next, true);
                }}
                onCancelPreview={onCancelColorPreview}
                title="Color principal del relleno"
              />
            </div>
          </div>

          {/* Opciones específicas de Degradado */}
          {safe.mode === 'gradient' && (
            <div
              className="space-y-2 p-2 rounded-lg border"
              style={{
                backgroundColor: 'var(--ui-surface-alt)',
                borderColor: 'var(--ui-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--ui-text-muted)' }}>Tipo</span>
                <div className="grid grid-cols-2 gap-1 w-36">
                  {(['linear', 'radial'] as GradientKind[]).map((gk) => {
                    const active = safe.gradientKind === gk;
                    return (
                      <button
                        key={gk}
                        type="button"
                        disabled={disabled}
                        onClick={() => patchConfig({ gradientKind: gk })}
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--ui-accent)',
                                color: 'var(--ui-accent-btn-text)',
                              }
                            : {
                                backgroundColor: 'var(--ui-surface)',
                                borderColor: 'var(--ui-border)',
                                color: 'var(--ui-text)',
                              }
                        }
                        className="px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer"
                      >
                        {gk === 'linear' ? 'Lineal' : 'Radial'}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span style={{ color: 'var(--ui-text-muted)' }}>Color final</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      patchConfig({ secondaryTransparent: !safe.secondaryTransparent })
                    }
                    style={
                      safe.secondaryTransparent
                        ? {
                            backgroundColor: 'var(--ui-accent-soft)',
                            borderColor: 'var(--ui-accent)',
                            color: 'var(--ui-text)',
                          }
                        : {
                            backgroundColor: 'var(--ui-surface)',
                            borderColor: 'var(--ui-border)',
                            color: 'var(--ui-text-muted)',
                          }
                    }
                    className="px-2 py-1 rounded border text-[10.5px] font-medium transition-colors cursor-pointer"
                    title="Degradar hacia transparente"
                  >
                    Transparente
                  </button>
                  <ColorSwatchPicker
                    compact
                    disabled={disabled || safe.secondaryTransparent}
                    value={
                      safe.secondaryTransparent ? 'transparent' : safe.secondaryColor
                    }
                    customSwatches={customSwatches}
                    onUpdateCustomSwatches={onUpdateCustomSwatches}
                    onStartPreview={onStartColorPreview}
                    onPreviewColor={(c) => {
                      const next = normalizeFillConfig({
                        ...safe,
                        secondaryColor: c,
                        secondaryTransparent: false,
                      });
                      if (onPreviewConfig) onPreviewConfig(next);
                      else onChange(next, false);
                    }}
                    onCommitColor={(c) => {
                      const next = normalizeFillConfig({
                        ...safe,
                        secondaryColor: c,
                        secondaryTransparent: false,
                      });
                      if (onCommitConfig) onCommitConfig(next);
                      else onChange(next, true);
                    }}
                    onCancelPreview={onCancelColorPreview}
                    title="Segundo color del degradado"
                  />
                </div>
              </div>

              {safe.gradientKind === 'linear' && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--ui-text-muted)' }}>Ángulo (°)</span>
                    <input
                      type="number"
                      min={0}
                      max={360}
                      disabled={disabled}
                      value={Math.round(safe.gradientAngle)}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) patchConfig({ gradientAngle: n });
                      }}
                      style={{
                        backgroundColor: 'var(--ui-surface)',
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text)',
                      }}
                      className="w-16 rounded border px-1.5 py-0.5 text-xs font-mono-tabular"
                    />
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {GRADIENT_ANGLE_PRESETS.map((ang) => {
                      const active = Math.round(safe.gradientAngle) === ang;
                      return (
                        <button
                          key={ang}
                          type="button"
                          disabled={disabled}
                          onClick={() => patchConfig({ gradientAngle: ang })}
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--ui-accent)',
                                  color: 'var(--ui-accent-btn-text)',
                                  borderColor: 'var(--ui-accent)',
                                }
                              : {
                                  backgroundColor: 'var(--ui-surface)',
                                  borderColor: 'var(--ui-border)',
                                  color: 'var(--ui-text-muted)',
                                }
                          }
                          className="px-1.5 py-0.5 rounded border text-[10px] font-mono-tabular cursor-pointer"
                        >
                          {ang}°
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Opciones específicas de Achurado / Hatch */}
          {safe.mode === 'hatch' && (
            <div
              className="space-y-2 p-2 rounded-lg border"
              style={{
                backgroundColor: 'var(--ui-surface-alt)',
                borderColor: 'var(--ui-border)',
              }}
            >
              <div className="space-y-1">
                <span style={{ color: 'var(--ui-text-muted)' }}>Patrón técnico</span>
                <div className="grid grid-cols-3 gap-1">
                  {HATCH_PATTERN_OPTIONS.map((hp) => {
                    const active = safe.hatchPattern === hp.id;
                    return (
                      <button
                        key={hp.id}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          patchConfig({
                            hatchPattern: hp.id,
                            ...(hp.id === 'structural'
                              ? { hatchAngle: 0 }
                              : hp.id === 'lines' && safe.hatchPattern === 'structural'
                              ? { hatchAngle: 45 }
                              : {}),
                          })
                        }
                        style={
                          active
                            ? {
                                backgroundColor: 'var(--ui-accent)',
                                color: 'var(--ui-accent-btn-text)',
                                borderColor: 'var(--ui-accent)',
                              }
                            : {
                                backgroundColor: 'var(--ui-surface)',
                                borderColor: 'var(--ui-border)',
                                color: 'var(--ui-text)',
                              }
                        }
                        className="px-1.5 py-1 rounded border text-[10.5px] font-medium truncate cursor-pointer"
                      >
                        {hp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(safe.hatchPattern === 'lines' ||
                safe.hatchPattern === 'crosshatch' ||
                safe.hatchPattern === 'structural') && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ color: 'var(--ui-text-muted)' }}>Ángulo (°)</span>
                    <input
                      type="number"
                      min={-180}
                      max={180}
                      disabled={disabled}
                      value={Math.round(safe.hatchAngle)}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n)) patchConfig({ hatchAngle: n });
                      }}
                      style={{
                        backgroundColor: 'var(--ui-surface)',
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text)',
                      }}
                      className="w-16 rounded border px-1.5 py-0.5 text-xs font-mono-tabular"
                    />
                  </div>
                  <div className="flex items-center gap-1 flex-wrap">
                    {HATCH_ANGLE_PRESETS.map((ang) => {
                      const active = Math.round(safe.hatchAngle) === ang;
                      return (
                        <button
                          key={ang}
                          type="button"
                          disabled={disabled}
                          onClick={() => patchConfig({ hatchAngle: ang })}
                          style={
                            active
                              ? {
                                  backgroundColor: 'var(--ui-accent)',
                                  color: 'var(--ui-accent-btn-text)',
                                  borderColor: 'var(--ui-accent)',
                                }
                              : {
                                  backgroundColor: 'var(--ui-surface)',
                                  borderColor: 'var(--ui-border)',
                                  color: 'var(--ui-text-muted)',
                                }
                          }
                          className="px-1.5 py-0.5 rounded border text-[10px] font-mono-tabular cursor-pointer"
                        >
                          {ang}°
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--ui-text-muted)' }}>Separación</span>
                  <span className="font-mono-tabular text-[11px]">
                    {Math.round(safe.hatchSpacing)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={80}
                  step={1}
                  disabled={disabled}
                  value={safe.hatchSpacing}
                  onPointerDown={handleSliderStart}
                  onChange={(e) => handleSliderMove({ hatchSpacing: Number(e.target.value) })}
                  onPointerUp={(e) =>
                    handleSliderEnd({ hatchSpacing: Number((e.target as HTMLInputElement).value) })
                  }
                  style={{ accentColor: 'var(--ui-accent)' }}
                  className="w-full"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span style={{ color: 'var(--ui-text-muted)' }}>Grosor de patrón</span>
                  <span className="font-mono-tabular text-[11px]">
                    {safe.hatchStrokeWidth.toFixed(1)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={6}
                  step={0.5}
                  disabled={disabled}
                  value={safe.hatchStrokeWidth}
                  onPointerDown={handleSliderStart}
                  onChange={(e) =>
                    handleSliderMove({ hatchStrokeWidth: Number(e.target.value) })
                  }
                  onPointerUp={(e) =>
                    handleSliderEnd({
                      hatchStrokeWidth: Number((e.target as HTMLInputElement).value),
                    })
                  }
                  style={{ accentColor: 'var(--ui-accent)' }}
                  className="w-full"
                />
              </div>
            </div>
          )}

          {/* Opacidad del relleno */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span style={{ color: 'var(--ui-text-muted)' }}>Opacidad</span>
              <span className="font-mono-tabular text-[11px]">
                {Math.round(safe.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              disabled={disabled}
              value={Math.round(safe.opacity * 100)}
              onPointerDown={handleSliderStart}
              onChange={(e) =>
                handleSliderMove({ opacity: Math.max(0.05, Math.min(1, Number(e.target.value) / 100)) })
              }
              onPointerUp={(e) =>
                handleSliderEnd({
                  opacity: Math.max(
                    0.05,
                    Math.min(1, Number((e.target as HTMLInputElement).value) / 100)
                  ),
                })
              }
              style={{ accentColor: 'var(--ui-accent)' }}
              className="w-full"
            />
          </div>
        </div>
      )}
    </div>
  );
};
