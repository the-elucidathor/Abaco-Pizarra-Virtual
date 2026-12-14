// V1.11.17 — Bloque 4: Barra de herramientas contextual compacta para Relleno y Sombreado Técnico / Hatch (F)
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Crosshair,
  Droplet,
  Layers,
  PaintBucket,
  SendToBack,
  SlidersHorizontal,
  SquareDashedMousePointer,
  X,
} from 'lucide-react';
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

export type FillApplyMode = 'point' | 'selection';

export interface FillRibbonBarProps {
  /** 'tool' cuando la herramienta F está activa; 'edit-object' cuando se edita un relleno existente seleccionado */
  contextKind: 'tool' | 'edit-object';
  applyMode: FillApplyMode;
  onChangeApplyMode: (mode: FillApplyMode) => void;
  config: FillConfig;
  isMixed?: boolean;
  sendBehindContours: boolean;
  onToggleSendBehindContours: () => void;
  hasSelectionToFill?: boolean;
  selectionCount?: number;
  openContourNotice?: boolean;
  layers: Layer[];
  activeLayerId: string;
  defaultInk: string;
  customSwatches?: string[];
  onUpdateCustomSwatches?: (next: string[]) => void;
  onChangeConfig: (next: FillConfig, recordHistory?: boolean) => void;
  onStartPreview?: () => void;
  onPreviewConfig?: (next: FillConfig) => void;
  onCommitConfig?: (next: FillConfig) => void;
  onCancelPreview?: () => void;
  onApplyOrFinish: () => void;
  onCancel: () => void;
}

type OpenFillPopover = null | 'hatch' | 'opacity' | 'angle' | 'spacing' | 'strokeWidth';

interface HatchPatternCatalogItem {
  id: HatchPatternKind;
  label: string;
  shortLabel: string;
  description: string;
  rotatable: boolean;
  defaultAngle?: number;
}

const HATCH_PATTERN_ITEMS: HatchPatternCatalogItem[] = [
  {
    id: 'lines',
    label: 'Líneas 45°',
    shortLabel: 'Líneas',
    description: 'Líneas paralelas inclinadas',
    rotatable: true,
    defaultAngle: 45,
  },
  {
    id: 'crosshatch',
    label: 'Crosshatch',
    shortLabel: 'Cruzado',
    description: 'Cuadrícula cruzada ortogonal al ángulo',
    rotatable: true,
  },
  {
    id: 'horizontal',
    label: 'Horizontales',
    shortLabel: 'Horiz.',
    description: 'Líneas horizontales paralelas (0°)',
    rotatable: false,
  },
  {
    id: 'vertical',
    label: 'Verticales',
    shortLabel: 'Vert.',
    description: 'Líneas verticales paralelas (90°)',
    rotatable: false,
  },
  {
    id: 'dots',
    label: 'Punteado técnico',
    shortLabel: 'Puntos',
    description: 'Trama punteada regular',
    rotatable: false,
  },
  {
    id: 'structural',
    label: 'Estructural',
    shortLabel: 'Estruct.',
    description: 'Retícula estructural triangulada',
    rotatable: true,
    defaultAngle: 0,
  },
];

const HATCH_QUICK_ANGLES = [0, 45, -45, 90];
const GRADIENT_QUICK_ANGLES = [0, 45, 90, 135];
const OPACITY_QUICK_STEPS = [15, 25, 50, 75, 100];

function renderHatchThumbnailSvg(
  pattern: HatchPatternKind,
  uidPrefix: string,
  color: string,
  angle: number,
  compact = false
) {
  const patId = `${uidPrefix}-${pattern}`;
  const w = compact ? 28 : 72;
  const h = compact ? 18 : 36;
  const step = compact ? 5 : 8;
  const sw = compact ? 1.15 : 1.25;
  const effectiveAngle =
    pattern === 'horizontal'
      ? 0
      : pattern === 'vertical'
      ? 90
      : pattern === 'structural'
      ? 0
      : pattern === 'lines'
      ? angle || 45
      : angle;

  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className="block rounded-xs shrink-0"
      aria-hidden="true"
    >
      <defs>
        {pattern === 'dots' ? (
          <pattern id={patId} width={step} height={step} patternUnits="userSpaceOnUse">
            <circle cx={step / 2} cy={step / 2} r={compact ? 1 : 1.25} fill={color} />
          </pattern>
        ) : pattern === 'structural' ? (
          <pattern
            id={patId}
            width={step * 1.5}
            height={step}
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${-effectiveAngle})`}
          >
            <line x1={0} y1={0} x2={step * 1.5} y2={0} stroke={color} strokeWidth={sw} />
            <line x1={0} y1={step} x2={step * 1.5} y2={step} stroke={color} strokeWidth={sw} />
            <line x1={0} y1={0} x2={0} y2={step} stroke={color} strokeWidth={sw} />
            <line
              x1={step * 1.5}
              y1={0}
              x2={step * 1.5}
              y2={step}
              stroke={color}
              strokeWidth={sw}
            />
            <line x1={0} y1={step} x2={step * 1.5} y2={0} stroke={color} strokeWidth={sw} />
          </pattern>
        ) : (
          <pattern
            id={patId}
            width={step}
            height={step}
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${-effectiveAngle})`}
          >
            <line x1={0} y1={step / 2} x2={step} y2={step / 2} stroke={color} strokeWidth={sw} />
            {pattern === 'crosshatch' && (
              <line x1={step / 2} y1={0} x2={step / 2} y2={step} stroke={color} strokeWidth={sw} />
            )}
          </pattern>
        )}
      </defs>
      <rect
        x={0.5}
        y={0.5}
        width={w - 1}
        height={h - 1}
        rx={compact ? 3 : 5}
        fill={`url(#${patId})`}
        stroke="currentColor"
        strokeOpacity={0.28}
        strokeWidth={1}
      />
    </svg>
  );
}

export const FillRibbonBar: React.FC<FillRibbonBarProps> = React.memo(
  ({
    contextKind,
    applyMode,
    onChangeApplyMode,
    config,
    isMixed = false,
    sendBehindContours,
    onToggleSendBehindContours,
    hasSelectionToFill = false,
    selectionCount = 0,
    openContourNotice = false,
    layers,
    activeLayerId,
    defaultInk,
    customSwatches,
    onUpdateCustomSwatches,
    onChangeConfig,
    onStartPreview,
    onPreviewConfig,
    onCommitConfig,
    onCancelPreview,
    onApplyOrFinish,
    onCancel,
  }) => {
    const safe = useMemo(() => normalizeFillConfig(config), [config]);
    const effectiveMode: Exclude<FillMode, 'none'> =
      safe.mode === 'none' ? 'solid' : safe.mode;

    const [openPopover, setOpenPopover] = useState<OpenFillPopover>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const sliderSnapActiveRef = useRef(false);

    const [angleDraft, setAngleDraft] = useState(
      String(
        Math.round(effectiveMode === 'gradient' ? safe.gradientAngle : safe.hatchAngle)
      )
    );
    const [spacingDraft, setSpacingDraft] = useState(String(Math.round(safe.hatchSpacing)));
    const [strokeDraft, setStrokeDraft] = useState(String(safe.hatchStrokeWidth));

    useEffect(() => {
      setAngleDraft(
        String(
          Math.round(effectiveMode === 'gradient' ? safe.gradientAngle : safe.hatchAngle)
        )
      );
    }, [effectiveMode, safe.gradientAngle, safe.hatchAngle]);

    useEffect(() => {
      setSpacingDraft(String(Math.round(safe.hatchSpacing)));
    }, [safe.hatchSpacing]);

    useEffect(() => {
      setStrokeDraft(String(safe.hatchStrokeWidth));
    }, [safe.hatchStrokeWidth]);

    useEffect(() => {
      if (!openPopover) return;
      const onDown = (e: PointerEvent) => {
        if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
          setOpenPopover(null);
        }
      };
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setOpenPopover(null);
        }
      };
      window.addEventListener('pointerdown', onDown, true);
      window.addEventListener('keydown', onKey, true);
      return () => {
        window.removeEventListener('pointerdown', onDown, true);
        window.removeEventListener('keydown', onKey, true);
      };
    }, [openPopover]);

    const resolvedLayerColor = useMemo(
      () => resolveShapeLayerColor(activeLayerId, layers, defaultInk),
      [activeLayerId, layers, defaultInk]
    );

    const primaryDisplayColor = safe.useLayerColor ? resolvedLayerColor : safe.color;

    const patchConfig = (patch: Partial<FillConfig>, recordHistory = true) => {
      const next = normalizeFillConfig({
        ...safe,
        mode: effectiveMode,
        ...patch,
      });
      onChangeConfig(next, recordHistory);
    };

    const handleSliderStart = () => {
      if (!onStartPreview || sliderSnapActiveRef.current) return;
      sliderSnapActiveRef.current = true;
      onStartPreview();
    };

    const handleSliderMove = (patch: Partial<FillConfig>) => {
      const next = normalizeFillConfig({
        ...safe,
        mode: effectiveMode,
        ...patch,
      });
      if (onPreviewConfig) {
        onPreviewConfig(next);
      } else {
        onChangeConfig(next, false);
      }
    };

    const handleSliderEnd = (patch: Partial<FillConfig>) => {
      const next = normalizeFillConfig({
        ...safe,
        mode: effectiveMode,
        ...patch,
      });
      if (sliderSnapActiveRef.current && onCommitConfig) {
        sliderSnapActiveRef.current = false;
        onCommitConfig(next);
      } else {
        sliderSnapActiveRef.current = false;
        onChangeConfig(next, true);
      }
    };

    const activePatternMeta =
      HATCH_PATTERN_ITEMS.find((p) => p.id === safe.hatchPattern) ?? HATCH_PATTERN_ITEMS[0];
    const angleEnabled =
      effectiveMode === 'hatch'
        ? activePatternMeta.rotatable
        : effectiveMode === 'gradient' && safe.gradientKind === 'linear';
    const currentAngle = Math.round(
      effectiveMode === 'gradient' ? safe.gradientAngle : safe.hatchAngle
    );

    const commitAngleDraft = () => {
      const n = Number(angleDraft.replace(',', '.'));
      if (!Number.isFinite(n)) {
        setAngleDraft(String(currentAngle));
        return;
      }
      if (effectiveMode === 'gradient') {
        patchConfig({ gradientAngle: n });
      } else {
        patchConfig({ hatchAngle: Math.max(-180, Math.min(180, n)) });
      }
    };

    const commitSpacingDraft = () => {
      const n = Number(spacingDraft.replace(',', '.'));
      if (!Number.isFinite(n)) {
        setSpacingDraft(String(Math.round(safe.hatchSpacing)));
        return;
      }
      patchConfig({ hatchSpacing: Math.max(4, Math.min(80, n)) });
    };

    const commitStrokeDraft = () => {
      const n = Number(strokeDraft.replace(',', '.'));
      if (!Number.isFinite(n)) {
        setStrokeDraft(String(safe.hatchStrokeWidth));
        return;
      }
      patchConfig({ hatchStrokeWidth: Math.max(0.5, Math.min(8, Math.round(n * 2) / 2)) });
    };

    const opacityPct = Math.round(safe.opacity * 100);

    const segGroupStyle: React.CSSProperties = {
      backgroundColor: 'var(--ui-surface-alt)',
      borderColor: 'var(--ui-border)',
    };

    const activeAccentBtnStyle: React.CSSProperties = {
      backgroundColor: 'var(--ui-accent)',
      color: 'var(--ui-accent-btn-text)',
      borderColor: 'var(--ui-accent)',
    };

    const activeSoftBtnStyle: React.CSSProperties = {
      backgroundColor: 'color-mix(in srgb, var(--ui-accent) 18%, var(--ui-surface))',
      borderColor: 'var(--ui-accent)',
      color: 'var(--ui-text)',
    };

    const idleSurfaceBtnStyle: React.CSSProperties = {
      backgroundColor: 'var(--ui-surface)',
      borderColor: 'var(--ui-border)',
      color: 'var(--ui-text)',
    };

    const mutedTextStyle: React.CSSProperties = {
      color: 'color-mix(in srgb, var(--ui-text) 76%, var(--ui-surface))',
    };

    const applyButtonLabel =
      contextKind === 'tool' && applyMode === 'selection' && hasSelectionToFill
        ? 'Aplicar'
        : 'Listo';

    return (
      <div
        ref={rootRef}
        data-export-ignore="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          const tag = (e.target as HTMLElement)?.tagName;
          if (tag !== 'INPUT' && tag !== 'SELECT' && tag !== 'TEXTAREA') {
            e.preventDefault();
          }
        }}
        onContextMenu={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--ui-surface)',
          borderColor: 'var(--ui-border)',
          color: 'var(--ui-text)',
        }}
        className="no-print relative z-30 border-b px-2.5 py-1.5 select-none shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 text-xs">
          {/* Bloque izquierdo: Modos, Tipo, Patrón, Color, Opacidad, Geometría y Orden */}
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {/* 1. Modo de aplicación */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg border gap-0.5 shrink-0"
              style={segGroupStyle}
            >
              <button
                type="button"
                onClick={() => onChangeApplyMode('point')}
                style={
                  contextKind === 'tool' && applyMode === 'point'
                    ? activeAccentBtnStyle
                    : { color: 'var(--ui-text)' }
                }
                className="h-[26px] px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                title="Detectar punto interno: haz clic dentro de cualquier área cerrada por líneas, polilíneas, arcos o figuras"
              >
                <Crosshair className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">Punto interno</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeApplyMode('selection')}
                style={
                  contextKind === 'tool' && applyMode === 'selection'
                    ? activeAccentBtnStyle
                    : { color: 'var(--ui-text)' }
                }
                className="h-[26px] px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                title="Rellenar selección / contorno cerrado: aplica el relleno a las figuras cerradas o contornos seleccionados"
              >
                <SquareDashedMousePointer className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden 2xl:inline">Selección</span>
              </button>
            </div>

            <div className="w-px h-5 shrink-0" style={{ backgroundColor: 'var(--ui-border)' }} />

            {/* 2. Tipo de relleno: Sólido / Degradado / Achurado */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg border gap-0.5 shrink-0"
              style={segGroupStyle}
            >
              {(
                [
                  {
                    id: 'solid',
                    label: 'Sólido',
                    title: 'Relleno sólido uniforme',
                    icon: (
                      <span
                        className="w-3 h-3 rounded-[2px] inline-block shrink-0"
                        style={{ backgroundColor: 'currentColor' }}
                      />
                    ),
                  },
                  {
                    id: 'gradient',
                    label: 'Degradado',
                    title: 'Relleno con degradado lineal o radial',
                    icon: (
                      <span
                        className="w-3 h-3 rounded-[2px] inline-block shrink-0 border border-current"
                        style={{
                          background:
                            'linear-gradient(135deg, currentColor 0%, transparent 100%)',
                        }}
                      />
                    ),
                  },
                  {
                    id: 'hatch',
                    label: 'Achurado',
                    title: 'Sombreado técnico / Hatch (patrones de ingeniería)',
                    icon: (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 13 13"
                        className="shrink-0"
                        aria-hidden="true"
                      >
                        <rect
                          x="1"
                          y="1"
                          width="11"
                          height="11"
                          rx="1.5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.2"
                        />
                        <line x1="2" y1="8" x2="8" y2="2" stroke="currentColor" strokeWidth="1.2" />
                        <line x1="4" y1="11" x2="11" y2="4" stroke="currentColor" strokeWidth="1.2" />
                      </svg>
                    ),
                  },
                ] as const
              ).map((m) => {
                const active = !isMixed && effectiveMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() =>
                      patchConfig({
                        mode: m.id,
                        opacity:
                          safe.mode === 'none' ? DEFAULT_FILL_CONFIG.opacity : safe.opacity,
                      })
                    }
                    style={active ? activeAccentBtnStyle : { color: 'var(--ui-text)' }}
                    className="h-[26px] px-2 rounded-md inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                    title={m.title}
                  >
                    {m.icon}
                    <span className="hidden lg:inline">{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Sub-selector visual de patrón Achurado o Lineal/Radial en Degradado */}
            {effectiveMode === 'hatch' && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    setOpenPopover((p) => (p === 'hatch' ? null : 'hatch'))
                  }
                  style={openPopover === 'hatch' ? activeSoftBtnStyle : idleSurfaceBtnStyle}
                  className="h-[28px] px-1.5 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer"
                  title={`Patrón técnico: ${activePatternMeta.label} — haz clic para elegir otro patrón`}
                >
                  <span style={{ color: 'var(--ui-text)' }}>
                    {renderHatchThumbnailSvg(
                      safe.hatchPattern,
                      'fill-ribbon-btn',
                      'currentColor',
                      safe.hatchAngle,
                      true
                    )}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 opacity-75" />
                </button>

                {openPopover === 'hatch' && (
                  <div
                    style={{
                      backgroundColor: 'var(--ui-surface)',
                      borderColor: 'var(--ui-border)',
                      color: 'var(--ui-text)',
                    }}
                    className="absolute left-0 top-[34px] z-50 w-[268px] p-2.5 rounded-xl border shadow-xl"
                  >
                    <div
                      className="text-[10.5px] font-semibold uppercase tracking-wide mb-2 px-0.5"
                      style={mutedTextStyle}
                    >
                      Patrones de achurado técnico
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {HATCH_PATTERN_ITEMS.map((item) => {
                        const active = safe.hatchPattern === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              patchConfig({
                                hatchPattern: item.id,
                                ...(item.defaultAngle !== undefined
                                  ? { hatchAngle: item.defaultAngle }
                                  : {}),
                              });
                              setOpenPopover(null);
                            }}
                            style={active ? activeSoftBtnStyle : idleSurfaceBtnStyle}
                            className="p-1.5 rounded-lg border flex flex-col items-center gap-1 transition-colors cursor-pointer text-center"
                            title={item.description}
                          >
                            <div
                              className="w-full flex items-center justify-center rounded py-0.5"
                              style={{
                                backgroundColor: 'var(--ui-surface-alt)',
                                color: 'var(--ui-text)',
                              }}
                            >
                              {renderHatchThumbnailSvg(
                                item.id,
                                'fill-ribbon-grid',
                                'currentColor',
                                item.defaultAngle ?? safe.hatchAngle,
                                false
                              )}
                            </div>
                            <span className="text-[10px] font-medium leading-tight truncate w-full">
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {effectiveMode === 'gradient' && (
              <div
                className="inline-flex items-center p-0.5 rounded-lg border gap-0.5 shrink-0"
                style={segGroupStyle}
              >
                {(['linear', 'radial'] as GradientKind[]).map((gk) => {
                  const active = safe.gradientKind === gk;
                  return (
                    <button
                      key={gk}
                      type="button"
                      onClick={() => patchConfig({ gradientKind: gk })}
                      style={active ? activeAccentBtnStyle : { color: 'var(--ui-text)' }}
                      className="h-[26px] px-2 rounded-md text-[11px] font-medium transition-colors cursor-pointer"
                      title={gk === 'linear' ? 'Degradado lineal' : 'Degradado radial'}
                    >
                      {gk === 'linear' ? 'Lineal' : 'Radial'}
                    </button>
                  );
                })}
              </div>
            )}

            <div className="w-px h-5 shrink-0" style={{ backgroundColor: 'var(--ui-border)' }} />

            {/* 3. Color principal, "Por capa" y color secundario en degradado */}
            <div className="inline-flex items-center gap-1 shrink-0">
              <ColorSwatchPicker
                compact
                value={isMixed ? 'mixed' : primaryDisplayColor}
                customSwatches={customSwatches}
                onUpdateCustomSwatches={onUpdateCustomSwatches}
                onStartPreview={onStartPreview}
                onPreviewColor={(c) => {
                  const next = normalizeFillConfig({
                    ...safe,
                    mode: effectiveMode,
                    color: c,
                    useLayerColor: false,
                  });
                  if (onPreviewConfig) onPreviewConfig(next);
                  else onChangeConfig(next, false);
                }}
                onCommitColor={(c) => {
                  const next = normalizeFillConfig({
                    ...safe,
                    mode: effectiveMode,
                    color: c,
                    useLayerColor: false,
                  });
                  if (onCommitConfig) onCommitConfig(next);
                  else onChangeConfig(next, true);
                }}
                onCancelPreview={onCancelPreview}
                title={
                  effectiveMode === 'gradient'
                    ? 'Color inicial del degradado'
                    : 'Color principal del relleno / achurado'
                }
                buttonClassName="h-[28px]"
              />

              <button
                type="button"
                onClick={() => patchConfig({ useLayerColor: !safe.useLayerColor })}
                style={safe.useLayerColor ? activeSoftBtnStyle : idleSurfaceBtnStyle}
                className="h-[28px] px-2 rounded-lg border inline-flex items-center gap-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                title="Por capa: hereda automáticamente el color de la capa activa"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>Por capa</span>
              </button>

              {effectiveMode === 'gradient' && (
                <>
                  <ColorSwatchPicker
                    compact
                    disabled={safe.secondaryTransparent}
                    value={safe.secondaryTransparent ? 'transparent' : safe.secondaryColor}
                    customSwatches={customSwatches}
                    onUpdateCustomSwatches={onUpdateCustomSwatches}
                    onStartPreview={onStartPreview}
                    onPreviewColor={(c) => {
                      const next = normalizeFillConfig({
                        ...safe,
                        mode: effectiveMode,
                        secondaryColor: c,
                        secondaryTransparent: false,
                      });
                      if (onPreviewConfig) onPreviewConfig(next);
                      else onChangeConfig(next, false);
                    }}
                    onCommitColor={(c) => {
                      const next = normalizeFillConfig({
                        ...safe,
                        mode: effectiveMode,
                        secondaryColor: c,
                        secondaryTransparent: false,
                      });
                      if (onCommitConfig) onCommitConfig(next);
                      else onChangeConfig(next, true);
                    }}
                    onCancelPreview={onCancelPreview}
                    title="Color secundario del degradado"
                    buttonClassName="h-[28px]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      patchConfig({ secondaryTransparent: !safe.secondaryTransparent })
                    }
                    style={
                      safe.secondaryTransparent ? activeSoftBtnStyle : idleSurfaceBtnStyle
                    }
                    className="h-[28px] px-1.5 rounded-lg border text-[10.5px] font-medium transition-colors cursor-pointer whitespace-nowrap"
                    title="Degradar hacia transparente en el segundo extremo"
                  >
                    Transp.
                  </button>
                </>
              )}
            </div>

            <div className="w-px h-5 shrink-0" style={{ backgroundColor: 'var(--ui-border)' }} />

            {/* 4. Opacidad / Transparencia */}
            <div className="relative inline-flex items-center gap-1.5 shrink-0">
              <span
                className="inline-flex items-center"
                style={mutedTextStyle}
                title="Opacidad del relleno (5%–100%)"
              >
                <Droplet className="w-3.5 h-3.5" />
              </span>
              <input
                type="range"
                min={5}
                max={100}
                step={5}
                value={opacityPct}
                onPointerDown={handleSliderStart}
                onChange={(e) =>
                  handleSliderMove({
                    opacity: Math.max(0.05, Math.min(1, Number(e.target.value) / 100)),
                  })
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
                className="w-16 cursor-pointer"
                title={`Opacidad: ${opacityPct}%`}
              />
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === 'opacity' ? null : 'opacity'))
                }
                style={openPopover === 'opacity' ? activeSoftBtnStyle : idleSurfaceBtnStyle}
                className="h-[28px] min-w-[42px] px-1.5 rounded-lg border text-[11px] font-mono-tabular font-medium cursor-pointer"
                title="Elegir paso rápido de opacidad (15%, 25%, 50%, 75%, 100%)"
              >
                {opacityPct}%
              </button>

              {openPopover === 'opacity' && (
                <div
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                  className="absolute right-0 top-[34px] z-50 p-1.5 rounded-xl border shadow-xl flex items-center gap-1"
                >
                  {OPACITY_QUICK_STEPS.map((pct) => {
                    const active = Math.abs(opacityPct - pct) <= 2;
                    return (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          patchConfig({ opacity: pct / 100 });
                          setOpenPopover(null);
                        }}
                        style={active ? activeAccentBtnStyle : idleSurfaceBtnStyle}
                        className="px-2 py-1 rounded-md border text-[11px] font-mono-tabular font-medium cursor-pointer"
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 5. Parámetros geométricos (Ángulo en Achurado/Degradado lineal; Espaciado y Grosor en Achurado) */}
            {(effectiveMode === 'hatch' ||
              (effectiveMode === 'gradient' && safe.gradientKind === 'linear')) && (
              <>
                <div
                  className="w-px h-5 shrink-0"
                  style={{ backgroundColor: 'var(--ui-border)' }}
                />

                {/* Ángulo + presets rápidos */}
                <div className="relative inline-flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={!angleEnabled}
                    onClick={() =>
                      setOpenPopover((p) => (p === 'angle' ? null : 'angle'))
                    }
                    style={
                      openPopover === 'angle' ? activeSoftBtnStyle : idleSurfaceBtnStyle
                    }
                    className="h-[28px] px-2 rounded-lg border inline-flex items-center gap-1 text-[11px] font-mono-tabular font-medium disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                    title={
                      angleEnabled
                        ? 'Ángulo del patrón / degradado (°)'
                        : 'Este patrón tiene orientación fija'
                    }
                  >
                    <span className="opacity-75">∠</span>
                    <span>{currentAngle}°</span>
                    <ChevronDown className="w-3 h-3 opacity-70" />
                  </button>

                  {angleEnabled && (
                    <div
                      className="hidden sm:inline-flex items-center p-0.5 rounded-lg border gap-0.5"
                      style={segGroupStyle}
                    >
                      {(effectiveMode === 'gradient'
                        ? GRADIENT_QUICK_ANGLES
                        : HATCH_QUICK_ANGLES
                      ).map((ang) => {
                        const active = currentAngle === ang;
                        return (
                          <button
                            key={ang}
                            type="button"
                            onClick={() =>
                              patchConfig(
                                effectiveMode === 'gradient'
                                  ? { gradientAngle: ang }
                                  : { hatchAngle: ang }
                              )
                            }
                            style={
                              active ? activeAccentBtnStyle : { color: 'var(--ui-text)' }
                            }
                            className="h-[24px] px-1.5 rounded text-[10.5px] font-mono-tabular font-medium transition-colors cursor-pointer"
                            title={`Rotar a ${ang}°`}
                          >
                            {ang}°
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {openPopover === 'angle' && angleEnabled && (
                    <div
                      style={{
                        backgroundColor: 'var(--ui-surface)',
                        borderColor: 'var(--ui-border)',
                        color: 'var(--ui-text)',
                      }}
                      className="absolute left-0 top-[34px] z-50 w-52 p-2.5 rounded-xl border shadow-xl space-y-2"
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <span style={mutedTextStyle}>Ángulo (°)</span>
                        <input
                          type="number"
                          min={effectiveMode === 'gradient' ? 0 : -180}
                          max={effectiveMode === 'gradient' ? 360 : 180}
                          value={angleDraft}
                          onChange={(e) => setAngleDraft(e.target.value)}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              commitAngleDraft();
                              setOpenPopover(null);
                            }
                          }}
                          onBlur={commitAngleDraft}
                          style={idleSurfaceBtnStyle}
                          className="w-16 h-7 rounded border px-2 text-xs font-mono-tabular"
                        />
                      </div>
                      <input
                        type="range"
                        min={effectiveMode === 'gradient' ? 0 : -180}
                        max={effectiveMode === 'gradient' ? 360 : 180}
                        step={5}
                        value={currentAngle}
                        onPointerDown={handleSliderStart}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          handleSliderMove(
                            effectiveMode === 'gradient'
                              ? { gradientAngle: v }
                              : { hatchAngle: v }
                          );
                        }}
                        onPointerUp={(e) => {
                          const v = Number((e.target as HTMLInputElement).value);
                          handleSliderEnd(
                            effectiveMode === 'gradient'
                              ? { gradientAngle: v }
                              : { hatchAngle: v }
                          );
                        }}
                        style={{ accentColor: 'var(--ui-accent)' }}
                        className="w-full cursor-pointer"
                      />
                    </div>
                  )}
                </div>

                {/* Espaciado y Grosor (solo en Achurado) */}
                {effectiveMode === 'hatch' && (
                  <>
                    {/* Espaciado / Escala */}
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenPopover((p) => (p === 'spacing' ? null : 'spacing'))
                        }
                        style={
                          openPopover === 'spacing'
                            ? activeSoftBtnStyle
                            : idleSurfaceBtnStyle
                        }
                        className="h-[28px] px-2 rounded-lg border inline-flex items-center gap-1 text-[11px] font-mono-tabular font-medium cursor-pointer"
                        title="Espaciado entre líneas · 4–80 px"
                      >
                        <SlidersHorizontal className="w-3 h-3 opacity-75" />
                        <span>{Math.round(safe.hatchSpacing)} px</span>
                      </button>

                      {openPopover === 'spacing' && (
                        <div
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            borderColor: 'var(--ui-border)',
                            color: 'var(--ui-text)',
                          }}
                          className="absolute left-0 top-[34px] z-50 w-56 p-2.5 rounded-xl border shadow-xl space-y-2"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span style={mutedTextStyle}>Espaciado (4–80 px)</span>
                            <input
                              type="number"
                              min={4}
                              max={80}
                              value={spacingDraft}
                              onChange={(e) => setSpacingDraft(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  commitSpacingDraft();
                                  setOpenPopover(null);
                                }
                              }}
                              onBlur={commitSpacingDraft}
                              style={idleSurfaceBtnStyle}
                              className="w-16 h-7 rounded border px-2 text-xs font-mono-tabular"
                            />
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={80}
                            step={1}
                            value={safe.hatchSpacing}
                            onPointerDown={handleSliderStart}
                            onChange={(e) =>
                              handleSliderMove({ hatchSpacing: Number(e.target.value) })
                            }
                            onPointerUp={(e) =>
                              handleSliderEnd({
                                hatchSpacing: Number((e.target as HTMLInputElement).value),
                              })
                            }
                            style={{ accentColor: 'var(--ui-accent)' }}
                            className="w-full cursor-pointer"
                          />
                        </div>
                      )}
                    </div>

                    {/* Grosor de línea del patrón */}
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenPopover((p) =>
                            p === 'strokeWidth' ? null : 'strokeWidth'
                          )
                        }
                        style={
                          openPopover === 'strokeWidth'
                            ? activeSoftBtnStyle
                            : idleSurfaceBtnStyle
                        }
                        className="h-[28px] px-2 rounded-lg border inline-flex items-center gap-1 text-[11px] font-mono-tabular font-medium cursor-pointer"
                        title="Grosor de línea del patrón · 0.5–8 px"
                      >
                        <span className="text-[11px] opacity-75">≡</span>
                        <span>{safe.hatchStrokeWidth.toFixed(1)} px</span>
                      </button>

                      {openPopover === 'strokeWidth' && (
                        <div
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            borderColor: 'var(--ui-border)',
                            color: 'var(--ui-text)',
                          }}
                          className="absolute left-0 top-[34px] z-50 w-56 p-2.5 rounded-xl border shadow-xl space-y-2"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span style={mutedTextStyle}>Grosor (0.5–8 px)</span>
                            <input
                              type="number"
                              min={0.5}
                              max={8}
                              step={0.5}
                              value={strokeDraft}
                              onChange={(e) => setStrokeDraft(e.target.value)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') {
                                  commitStrokeDraft();
                                  setOpenPopover(null);
                                }
                              }}
                              onBlur={commitStrokeDraft}
                              style={idleSurfaceBtnStyle}
                              className="w-16 h-7 rounded border px-2 text-xs font-mono-tabular"
                            />
                          </div>
                          <input
                            type="range"
                            min={0.5}
                            max={8}
                            step={0.5}
                            value={safe.hatchStrokeWidth}
                            onPointerDown={handleSliderStart}
                            onChange={(e) =>
                              handleSliderMove({
                                hatchStrokeWidth: Number(e.target.value),
                              })
                            }
                            onPointerUp={(e) =>
                              handleSliderEnd({
                                hatchStrokeWidth: Number(
                                  (e.target as HTMLInputElement).value
                                ),
                              })
                            }
                            style={{ accentColor: 'var(--ui-accent)' }}
                            className="w-full cursor-pointer"
                          />
                        </div>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            <div className="w-px h-5 shrink-0" style={{ backgroundColor: 'var(--ui-border)' }} />

            {/* 6a. Orden de apilamiento: Enviar detrás de contornos */}
            <button
              type="button"
              onClick={onToggleSendBehindContours}
              style={sendBehindContours ? activeSoftBtnStyle : idleSurfaceBtnStyle}
              className="h-[28px] px-2 rounded-lg border inline-flex items-center gap-1.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap"
              title="Enviar detrás de contornos (mantiene visibles los ejes, cotas y trazos principales)"
            >
              <SendToBack className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline">Detrás de contornos</span>
            </button>

            {openContourNotice && (
              <span
                style={{
                  backgroundColor: 'var(--ui-surface-alt)',
                  borderColor: 'var(--ui-border)',
                  color: 'var(--ui-text)',
                }}
                className="h-[26px] px-2 rounded-md border inline-flex items-center text-[10.5px] font-medium whitespace-nowrap"
              >
                Contorno abierto
              </span>
            )}

            {contextKind === 'tool' &&
              applyMode === 'selection' &&
              !openContourNotice && (
                <span
                  style={mutedTextStyle}
                  className="text-[10.5px] whitespace-nowrap hidden xl:inline"
                >
                  {selectionCount > 0
                    ? `${selectionCount} sel.`
                    : 'Selecciona un contorno'}
                </span>
              )}
          </div>

          {/* Bloque derecho: Cancelar (Esc) + Listo / Aplicar (Enter) */}
          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onCancel}
              style={idleSurfaceBtnStyle}
              className="h-[28px] px-2.5 rounded-lg border inline-flex items-center gap-1 text-[11px] font-medium transition-colors hover:opacity-90 cursor-pointer whitespace-nowrap"
              title={
                contextKind === 'edit-object'
                  ? 'Cancelar cambios en este relleno (Esc)'
                  : 'Salir de la herramienta Relleno / Hatch (Esc)'
              }
            >
              <X className="w-3.5 h-3.5 shrink-0" />
              <span>Cancelar</span>
              <kbd
                className="text-[9.5px] opacity-70 font-mono hidden sm:inline"
              >
                Esc
              </kbd>
            </button>

            <button
              type="button"
              onClick={onApplyOrFinish}
              style={activeAccentBtnStyle}
              className="h-[28px] px-2.5 rounded-lg border inline-flex items-center gap-1 text-[11px] font-semibold transition-opacity hover:opacity-95 cursor-pointer whitespace-nowrap"
              title={
                applyButtonLabel === 'Aplicar'
                  ? 'Aplicar relleno a la selección y finalizar (Enter)'
                  : 'Confirmar y cerrar barra de relleno (Enter)'
              }
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>{applyButtonLabel}</span>
              <kbd className="text-[9.5px] opacity-85 font-mono hidden sm:inline">
                Enter
              </kbd>
            </button>
          </div>
        </div>
      </div>
    );
  }
);
