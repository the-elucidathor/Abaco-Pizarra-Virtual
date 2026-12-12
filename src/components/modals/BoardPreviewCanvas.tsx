import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  Board,
  CanvasObject,
  DimensionObject,
  EquationObject,
  LineObject,
  Point2D,
  ShapeObject,
  TableObject,
  TextObject,
} from '../../types/whiteboard';
import { type CadDraftingConfig, DEFAULT_CAD_CONFIG } from '../../types/cad';
import { getCachedDimensionMetrics } from '../../utils/cad/cadHitTest';
import { DimensionSvgContent } from '../../utils/cad/cadDimensionsSvg';
import {
  renderKatexToStringLazy,
  renderLatexFallbackHtml,
  useKatexReady,
} from '../../utils/katexLoader';
import {
  renderEndpointCapSvg,
  resolveLineEndpointCaps,
  resolveLineStrokeDash,
  trimPolylineEndpointsForCaps,
  trimSegmentEndpointsForCaps,
} from '../../utils/lineCaps';
import {
  getDefaultRunStyle,
  normalizarContenidoTexto,
  normalizeTextAlign,
  resolveTextWidthMode,
} from '../../utils/richText';
import { renderShapeSvgElement } from '../../utils/shapeRenderer';
import { getStrokeSvgPath } from '../../utils/strokePathCache';
import { getTextFontCss } from '../../utils/textFonts';
import {
  adaptStrokeColorForCanvasBg,
  getEffectiveBoardColors,
} from '../../utils/themePalette';
import { RichTextViewer, TEXT_AUTO_MAX_WIDTH } from '../RichTextEditor';
import { GraphNodeView } from '../nodes/GraphNodeView';

export interface BoardPreviewCanvasProps {
  board: Board | null | undefined;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  variant: 'thumb' | 'preview';
  className?: string;
}

const DEFAULT_FONT_SIZE = 14;

function computeBoardContentBounds(
  board: Board,
  visibleObjects: CanvasObject[]
): { x: number; y: number; width: number; height: number } | null {
  if (visibleObjects.length > 0) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const obj of visibleObjects) {
      const w = Math.max(4, Number.isFinite(obj.width) ? obj.width : 20);
      const h = Math.max(4, Number.isFinite(obj.height) ? obj.height : 20);
      minX = Math.min(minX, obj.x);
      minY = Math.min(minY, obj.y);
      maxX = Math.max(maxX, obj.x + w);
      maxY = Math.max(maxY, obj.y + h);
    }
    if (Number.isFinite(minX) && Number.isFinite(minY)) {
      const rawW = Math.max(40, maxX - minX);
      const rawH = Math.max(40, maxY - minY);
      const padX = Math.max(24, rawW * 0.08);
      const padY = Math.max(24, rawH * 0.08);
      return {
        x: minX - padX,
        y: minY - padY,
        width: rawW + padX * 2,
        height: rawH + padY * 2,
      };
    }
  }

  if (board.sizePreset && board.sizePreset !== 'infinite' && board.pageWidth && board.pageHeight) {
    return {
      x: 0,
      y: 0,
      width: board.pageWidth,
      height: board.pageHeight,
    };
  }
  return null;
}

const ReadOnlyEquationPreview: React.FC<{
  obj: EquationObject;
  resolvedColor: string;
}> = ({ obj, resolvedColor }) => {
  const katexReady = useKatexReady();
  const html = useMemo(() => {
    void katexReady;
    const tex = obj.latex || '\\square';
    return renderKatexToStringLazy(tex, { displayMode: true }) ?? renderLatexFallbackHtml(tex);
  }, [obj.latex, katexReady]);

  return (
    <div
      className="w-full h-full flex items-center justify-center overflow-hidden katex-canvas-node"
      style={{
        color: resolvedColor,
        backgroundColor: obj.backgroundColor === 'transparent' ? 'transparent' : obj.backgroundColor,
        fontSize: `${Math.max(10, obj.fontSize || 18)}px`,
        borderRadius: '6px',
        padding: '4px 8px',
      }}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
};

const ReadOnlyTablePreview: React.FC<{
  obj: TableObject;
  resolveColor: (c: string) => string;
  defaultInk: string;
}> = ({ obj, resolveColor, defaultInk }) => {
  const rows = Array.isArray(obj.cells) ? obj.cells : [];
  const colWidths = Array.isArray(obj.colWidths) ? obj.colWidths : [];
  const rowHeights = Array.isArray(obj.rowHeights) ? obj.rowHeights : [];
  const textCol = obj.color ? resolveColor(obj.color) : defaultInk;
  const borderCol = obj.borderColor ? resolveColor(obj.borderColor) : 'currentColor';

  return (
    <div
      className="w-full h-full overflow-hidden rounded-sm"
      style={{
        color: textCol,
        fontFamily: getTextFontCss(obj.fontFamily || 'sans'),
        fontSize: `${obj.fontSize || DEFAULT_FONT_SIZE}px`,
      }}
    >
      <table
        className="border-collapse table-fixed"
        style={{
          width: colWidths.reduce((s, w) => s + w, 0) || '100%',
        }}
      >
        <tbody>
          {rows.map((row, rIdx) => (
            <tr
              key={rIdx}
              style={{
                height: rowHeights[rIdx] || undefined,
                backgroundColor:
                  rIdx === 0 && obj.hasHeaderRow && obj.headerFillColor
                    ? obj.headerFillColor
                    : undefined,
                fontWeight: rIdx === 0 && obj.hasHeaderRow ? 600 : undefined,
              }}
            >
              {row.map((cell, cIdx) => {
                const cellAlign = normalizeTextAlign(cell?.align, 'left');
                const vAlign = cell?.verticalAlign || 'middle';
                const defaults = {
                  fontFamily: obj.fontFamily || 'sans',
                  fontSize: obj.fontSize || DEFAULT_FONT_SIZE,
                  color: textCol,
                  bold: rIdx === 0 && obj.hasHeaderRow,
                  italic: false,
                  underline: false,
                };
                const paragraphs = normalizarContenidoTexto(
                  Array.isArray(cell?.paragraphs) && cell.paragraphs.length > 0
                    ? cell.paragraphs
                    : cell?.content || '',
                  defaults,
                  cellAlign
                );
                return (
                  <td
                    key={cell?.id || `${rIdx}-${cIdx}`}
                    style={{
                      width: colWidths[cIdx] || undefined,
                      border: `1px solid ${borderCol}`,
                      padding: '4px 6px',
                      verticalAlign: vAlign,
                      backgroundColor:
                        cell?.backgroundColor && cell.backgroundColor !== 'transparent'
                          ? cell.backgroundColor
                          : undefined,
                    }}
                  >
                    <RichTextViewer
                      paragraphs={paragraphs}
                      defaults={defaults}
                      defaultAlign={cellAlign}
                      listStyle={cell?.listStyle || 'none'}
                      backgroundColor="transparent"
                      autoWidth={false}
                      resolveColor={resolveColor}
                    />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const BoardPreviewCanvas: React.FC<BoardPreviewCanvasProps> = React.memo(
  ({ board, settings, cadConfig = DEFAULT_CAD_CONFIG, variant, className = '' }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({
      w: variant === 'thumb' ? 48 : 520,
      h: variant === 'thumb' ? 34 : 280,
    });

    useEffect(() => {
      if (variant !== 'preview') return;
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 10 && rect.height > 10) {
          setBoxSize({ w: rect.width, h: rect.height });
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, [variant]);

    const boardColors = useMemo(
      () =>
        getEffectiveBoardColors(
          settings?.theme ?? 'light',
          settings?.canvasBgMode ?? 'auto',
          settings?.canvasBgCustomColor,
          settings?.customThemeColors
        ),
      [
        settings?.theme,
        settings?.canvasBgMode,
        settings?.canvasBgCustomColor,
        settings?.customThemeColors,
      ]
    );

    const adaptColors = Boolean(settings?.adaptStrokeColorsToCanvasBg);
    const resolveDisplayColor = useMemo(
      () => (col: string) =>
        adaptColors ? adaptStrokeColorForCanvasBg(col, boardColors.boardBg) : col,
      [adaptColors, boardColors.boardBg]
    );

    const visibleObjects = useMemo(() => {
      if (!board) return [] as CanvasObject[];
      const layerMap = new Map<string, boolean>();
      for (const l of board.layers || []) {
        layerMap.set(l.id, l.visible !== false);
      }
      return (board.objects || [])
        .filter((o) => layerMap.get(o.layerId) !== false)
        .slice()
        .sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
    }, [board]);

    const bounds = useMemo(() => {
      if (!board) return null;
      return computeBoardContentBounds(board, visibleObjects);
    }, [board, visibleObjects]);

    if (!board) {
      return (
        <div
          className={`flex items-center justify-center rounded-md select-none ${className}`}
          style={{
            backgroundColor: 'var(--pm-card-bg)',
            color: 'var(--pm-muted)',
          }}
        >
          <span className="text-xs">Sin tablero</span>
        </div>
      );
    }

    if (variant === 'thumb') {
      const vb = bounds || { x: 0, y: 0, width: 120, height: 80 };
      return (
        <svg
          viewBox={`${vb.x} ${vb.y} ${Math.max(1, vb.width)} ${Math.max(1, vb.height)}`}
          preserveAspectRatio="xMidYMid meet"
          className={`block w-full h-full select-none pointer-events-none ${className}`}
          style={{ backgroundColor: boardColors.boardBg }}
          aria-hidden="true"
        >
          {visibleObjects.length === 0 ? (
            <line
              x1={vb.x + vb.width * 0.22}
              y1={vb.y + vb.height * 0.5}
              x2={vb.x + vb.width * 0.78}
              y2={vb.y + vb.height * 0.5}
              stroke="var(--pm-accent)"
              strokeWidth={Math.max(2, vb.height * 0.08)}
              strokeLinecap="round"
              opacity={0.75}
            />
          ) : (
            visibleObjects.map((obj) => {
              const strokeW = Math.max(1.8, Math.min(vb.width, vb.height) * 0.015);
              if (obj.type === 'stroke') {
                return (
                  <g
                    key={obj.id}
                    transform={`translate(${obj.x}, ${obj.y})`}
                    opacity={obj.opacity}
                  >
                    <path
                      d={getStrokeSvgPath(obj.points)}
                      fill="none"
                      stroke={resolveDisplayColor(obj.color)}
                      strokeWidth={Math.max(obj.strokeWidth || 2, strokeW)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                );
              }
              if (obj.type === 'shape') {
                const shp = obj as ShapeObject;
                return (
                  <g
                    key={obj.id}
                    transform={`translate(${shp.x}, ${shp.y})`}
                    opacity={shp.opacity}
                  >
                    {renderShapeSvgElement(
                      shp.shapeKind,
                      Math.max(6, shp.width),
                      Math.max(6, shp.height),
                      {
                        strokeColor: resolveDisplayColor(shp.strokeColor),
                        fillColor: shp.fillColor,
                        strokeWidth: Math.max(shp.strokeWidth || 2, strokeW),
                        strokeStyle: shp.strokeStyle,
                        cornerRadius: shp.cornerRadius,
                        polygonSides: shp.polygonSides,
                        arcStartAngle: shp.arcStartAngle,
                        arcEndAngle: shp.arcEndAngle,
                        customPoints: shp.customPoints,
                        customVertices: shp.customVertices,
                        flipX: shp.flipX,
                        flipY: shp.flipY,
                        startCap: shp.startCap,
                        endCap: shp.endCap,
                      }
                    )}
                  </g>
                );
              }
              if (obj.type === 'line') {
                const ln = obj as LineObject;
                return (
                  <line
                    key={obj.id}
                    x1={ln.x + ln.startPoint.x}
                    y1={ln.y + ln.startPoint.y}
                    x2={ln.x + ln.endPoint.x}
                    y2={ln.y + ln.endPoint.y}
                    stroke={resolveDisplayColor(ln.strokeColor)}
                    strokeWidth={Math.max(ln.strokeWidth || 2, strokeW)}
                    strokeLinecap="round"
                    opacity={ln.opacity}
                  />
                );
              }
              if (obj.type === 'sticky') {
                return (
                  <rect
                    key={obj.id}
                    x={obj.x}
                    y={obj.y}
                    width={Math.max(6, obj.width)}
                    height={Math.max(6, obj.height)}
                    rx={Math.max(2, Math.min(obj.width, obj.height) * 0.08)}
                    fill={obj.backgroundColor}
                    opacity={obj.opacity}
                  />
                );
              }
              if (obj.type === 'graph' || obj.type === 'table' || obj.type === 'image' || obj.type === 'document') {
                return (
                  <rect
                    key={obj.id}
                    x={obj.x}
                    y={obj.y}
                    width={Math.max(8, obj.width)}
                    height={Math.max(8, obj.height)}
                    rx={Math.max(2, strokeW)}
                    fill="none"
                    stroke={boardColors.defaultInk}
                    strokeWidth={strokeW}
                    opacity={0.7}
                  />
                );
              }
              return (
                <rect
                  key={obj.id}
                  x={obj.x}
                  y={obj.y + Math.max(4, obj.height * 0.25)}
                  width={Math.max(10, obj.width)}
                  height={Math.max(4, obj.height * 0.45)}
                  rx={Math.max(2, obj.height * 0.12)}
                  fill={resolveDisplayColor('color' in obj && obj.color ? obj.color : boardColors.defaultInk)}
                  opacity={0.72}
                />
              );
            })
          )}
        </svg>
      );
    }

    // variant === 'preview'
    const contentBounds = bounds || { x: 0, y: 0, width: 800, height: 480 };
    const availW = Math.max(120, boxSize.w - 28);
    const availH = Math.max(80, boxSize.h - 28);
    const scale = Math.min(
      availW / Math.max(1, contentBounds.width),
      availH / Math.max(1, contentBounds.height),
      2.2
    );
    const scaledW = contentBounds.width * scale;
    const scaledH = contentBounds.height * scale;
    const offsetX = (boxSize.w - scaledW) / 2;
    const offsetY = (boxSize.h - scaledH) / 2;
    const patternId = `pm-prev-grid-${board.id}`;
    const gridStep = Math.max(12, Math.min(64, (board.gridSize || 28) * scale));

    const renderPreviewShape = (shape: ShapeObject) => {
      const w = Math.max(10, shape.width);
      const h = Math.max(10, shape.height);
      const strokeColor = resolveDisplayColor(shape.strokeColor);
      return (
        <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
          {renderShapeSvgElement(shape.shapeKind, w, h, {
            strokeColor,
            fillColor: shape.fillColor,
            strokeWidth: shape.strokeWidth,
            strokeStyle: shape.strokeStyle,
            cornerRadius: shape.cornerRadius,
            polygonSides: shape.polygonSides,
            arcStartAngle: shape.arcStartAngle,
            arcEndAngle: shape.arcEndAngle,
            customPoints: shape.customPoints,
            customVertices: shape.customVertices,
            flipX: shape.flipX,
            flipY: shape.flipY,
            startCap: shape.startCap,
            endCap: shape.endCap,
          })}
        </svg>
      );
    };

    const renderPreviewLine = (line: LineObject) => {
      const w = Math.max(1, line.width);
      const h = Math.max(1, line.height);
      const { startPoint: s, endPoint: end } = line;
      const strokeCol = resolveDisplayColor(line.strokeColor);
      const dash = resolveLineStrokeDash(line.strokeStyle, line.lineKind);
      const { startCap, endCap } = resolveLineEndpointCaps(line);
      const ctrl = line.controlPoint || { x: (s.x + end.x) / 2, y: (s.y + end.y) / 2 - 36 };
      const midX = (s.x + end.x) / 2;

      return (
        <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
          {line.lineKind === 'connector' ? (
            <>
              {(() => {
                const [ts] = trimSegmentEndpointsForCaps(s, ctrl, startCap, 'none', line.strokeWidth);
                const [, tend] = trimSegmentEndpointsForCaps(
                  ctrl,
                  end,
                  'none',
                  endCap,
                  line.strokeWidth
                );
                return (
                  <path
                    d={`M ${ts.x} ${ts.y} Q ${ctrl.x} ${ctrl.y} ${tend.x} ${tend.y}`}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={line.strokeWidth}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                );
              })()}
              {renderEndpointCapSvg(startCap, ctrl, s, strokeCol, line.strokeWidth, 'pconn-s')}
              {renderEndpointCapSvg(endCap, ctrl, end, strokeCol, line.strokeWidth, 'pconn-e')}
            </>
          ) : line.lineKind === 'orthogonal' ? (
            <>
              {(() => {
                const orthoPts: Point2D[] = [
                  s,
                  { x: midX, y: s.y },
                  { x: midX, y: end.y },
                  end,
                ];
                const trimmedOrtho = trimPolylineEndpointsForCaps(
                  orthoPts,
                  startCap,
                  endCap,
                  line.strokeWidth
                );
                const startDirTarget =
                  orthoPts.find((p, i) => i > 0 && Math.hypot(p.x - s.x, p.y - s.y) > 1e-4) ||
                  end;
                const endDirSource =
                  [...orthoPts]
                    .reverse()
                    .find((p, i) => i > 0 && Math.hypot(p.x - end.x, p.y - end.y) > 1e-4) || s;
                return (
                  <>
                    <polyline
                      points={trimmedOrtho.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke={strokeCol}
                      strokeWidth={line.strokeWidth}
                      strokeDasharray={dash}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {renderEndpointCapSvg(
                      startCap,
                      startDirTarget,
                      s,
                      strokeCol,
                      line.strokeWidth,
                      'portho-s'
                    )}
                    {renderEndpointCapSvg(
                      endCap,
                      endDirSource,
                      end,
                      strokeCol,
                      line.strokeWidth,
                      'portho-e'
                    )}
                  </>
                );
              })()}
            </>
          ) : (
            <>
              {(() => {
                const [ts, tend] = trimSegmentEndpointsForCaps(
                  s,
                  end,
                  startCap,
                  endCap,
                  line.strokeWidth
                );
                return (
                  <line
                    x1={ts.x}
                    y1={ts.y}
                    x2={tend.x}
                    y2={tend.y}
                    stroke={strokeCol}
                    strokeWidth={line.strokeWidth}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                );
              })()}
              {renderEndpointCapSvg(startCap, end, s, strokeCol, line.strokeWidth, 'pline-s')}
              {renderEndpointCapSvg(endCap, s, end, strokeCol, line.strokeWidth, 'pline-e')}
            </>
          )}
        </svg>
      );
    };

    const renderPreviewDimension = (dim: DimensionObject) => {
      const w = Math.max(10, dim.width);
      const h = Math.max(10, dim.height);
      const metrics = getCachedDimensionMetrics(dim, cadConfig);
      return (
        <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
          <DimensionSvgContent
            metrics={metrics}
            strokeColor={resolveDisplayColor(dim.strokeColor)}
            textColor={resolveDisplayColor(dim.textColor)}
            fontSize={dim.fontSize}
            fontFamily={dim.fontFamily}
            originX={dim.x}
            originY={dim.y}
          />
        </svg>
      );
    };

    const renderPreviewText = (txt: TextObject) => {
      const defaults = getDefaultRunStyle(txt);
      const safeAlign = normalizeTextAlign(txt?.align, 'left');
      const isAuto = resolveTextWidthMode(txt) === 'auto';
      const isLegacyUntagged = txt?.widthMode === undefined && txt?.autoWidth === undefined;
      const effectiveMaxAutoWidth = isLegacyUntagged
        ? Math.max(
            TEXT_AUTO_MAX_WIDTH,
            Number.isFinite(txt.width) ? txt.width : TEXT_AUTO_MAX_WIDTH
          )
        : TEXT_AUTO_MAX_WIDTH;
      const paragraphs = normalizarContenidoTexto(
        Array.isArray(txt?.paragraphs) && txt.paragraphs.length > 0
          ? txt.paragraphs
          : txt?.content,
        defaults,
        safeAlign
      );
      const resolveTextColor = (color: string) =>
        txt.backgroundColor === 'transparent' ? resolveDisplayColor(color) : color;

      return (
        <RichTextViewer
          paragraphs={paragraphs}
          defaults={defaults}
          defaultAlign={safeAlign}
          listStyle={txt.listStyle}
          backgroundColor={txt.backgroundColor}
          autoWidth={isAuto}
          maxAutoWidth={effectiveMaxAutoWidth}
          resolveColor={resolveTextColor}
        />
      );
    };

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden select-none pointer-events-none ${className}`}
        style={{ backgroundColor: boardColors.boardBg }}
      >
        {board.backgroundPattern !== 'blank' && (
          <svg className="absolute inset-0 w-full h-full opacity-55" aria-hidden="true">
            <defs>
              {board.backgroundPattern === 'grid' && (
                <pattern id={patternId} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
                  <path
                    d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`}
                    fill="none"
                    stroke={boardColors.gridStroke}
                    strokeWidth={1}
                  />
                </pattern>
              )}
              {board.backgroundPattern === 'lined' && (
                <pattern id={patternId} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
                  <line
                    x1={0}
                    y1={gridStep}
                    x2={gridStep}
                    y2={gridStep}
                    stroke={boardColors.linedStroke}
                    strokeWidth={1}
                  />
                </pattern>
              )}
              {board.backgroundPattern === 'dotted' && (
                <pattern id={patternId} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
                  <circle cx={gridStep / 2} cy={gridStep / 2} r={1.1} fill={boardColors.dotFill} />
                </pattern>
              )}
              {board.backgroundPattern === 'isometric' && (
                <pattern
                  id={patternId}
                  width={gridStep * 1.732}
                  height={gridStep}
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d={`M 0 0 L ${gridStep * 1.732} ${gridStep} M ${gridStep * 1.732} 0 L 0 ${gridStep}`}
                    fill="none"
                    stroke={boardColors.gridStroke}
                    strokeWidth={0.85}
                  />
                </pattern>
              )}
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>
        )}

        {visibleObjects.length === 0 ? (
          <div className="relative z-10 w-full h-full flex items-center justify-center p-4">
            <span
              className="text-xs font-medium px-3 py-1.5 rounded-md border"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--pm-card-bg) 88%, transparent)',
                borderColor: 'var(--pm-border)',
                color: 'var(--pm-muted)',
              }}
            >
              Tablero sin contenido aún
            </span>
          </div>
        ) : (
          <div
            style={{
              position: 'absolute',
              left: offsetX,
              top: offsetY,
              width: contentBounds.width,
              height: contentBounds.height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          >
            {visibleObjects.map((obj) => (
              <div
                key={obj.id}
                style={{
                  position: 'absolute',
                  left: obj.x - contentBounds.x,
                  top: obj.y - contentBounds.y,
                  width:
                    obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
                      ? 'fit-content'
                      : obj.width,
                  height: obj.type === 'text' ? 'auto' : obj.height,
                  opacity: obj.opacity,
                  transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                  transformOrigin: 'center center',
                  zIndex: obj.zIndex,
                }}
              >
                {obj.type === 'stroke' && (
                  <svg
                    width="100%"
                    height="100%"
                    viewBox={`0 0 ${Math.max(1, obj.width)} ${Math.max(1, obj.height)}`}
                    className="overflow-visible block"
                    style={
                      obj.isHighlighter
                        ? { mixBlendMode: boardColors.isDarkSurface ? 'screen' : 'multiply' }
                        : undefined
                    }
                  >
                    <path
                      d={getStrokeSvgPath(obj.points)}
                      fill="none"
                      stroke={resolveDisplayColor(obj.color)}
                      strokeWidth={obj.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        obj.strokeStyle === 'dashed'
                          ? `${obj.strokeWidth * 2.5} ${obj.strokeWidth * 2}`
                          : obj.strokeStyle === 'dotted'
                          ? `1 ${obj.strokeWidth * 2.2}`
                          : undefined
                      }
                    />
                  </svg>
                )}

                {obj.type === 'shape' && renderPreviewShape(obj)}
                {obj.type === 'line' && renderPreviewLine(obj)}
                {obj.type === 'dimension' && renderPreviewDimension(obj)}
                {obj.type === 'text' && renderPreviewText(obj)}

                {obj.type === 'sticky' && (
                  <div
                    className="w-full h-full rounded-md shadow-sm border p-3 overflow-hidden leading-snug whitespace-pre-wrap break-words"
                    style={{
                      backgroundColor: obj.backgroundColor,
                      color: obj.textColor,
                      borderColor: 'var(--pm-border-subtle)',
                      fontSize: `${obj.fontSize}px`,
                    }}
                  >
                    {typeof obj.content === 'string' ? obj.content : ''}
                  </div>
                )}

                {obj.type === 'equation' && (
                  <ReadOnlyEquationPreview
                    obj={obj}
                    resolvedColor={
                      obj.backgroundColor === 'transparent'
                        ? resolveDisplayColor(obj.color)
                        : obj.color
                    }
                  />
                )}

                {obj.type === 'graph' && <GraphNodeView obj={obj} />}

                {obj.type === 'image' && (
                  <img
                    src={obj.src}
                    alt={obj.name}
                    draggable={false}
                    className="w-full h-full object-contain block"
                  />
                )}

                {obj.type === 'document' &&
                  (obj.renderedPageDataUrl ? (
                    <img
                      src={obj.renderedPageDataUrl}
                      alt={obj.fileName}
                      draggable={false}
                      className="w-full h-full object-contain block rounded border"
                      style={{ borderColor: 'var(--pm-border)' }}
                    />
                  ) : (
                    <div
                      className="w-full h-full rounded border flex items-center justify-center p-2 text-center text-xs font-medium"
                      style={{
                        backgroundColor: 'var(--pm-card-bg)',
                        borderColor: 'var(--pm-border)',
                        color: 'var(--pm-text)',
                      }}
                    >
                      {obj.fileName}
                    </div>
                  ))}

                {obj.type === 'table' && (
                  <ReadOnlyTablePreview
                    obj={obj}
                    resolveColor={resolveDisplayColor}
                    defaultInk={boardColors.defaultInk}
                  />
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }
);

BoardPreviewCanvas.displayName = 'BoardPreviewCanvas';
