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
  computePageFrameGeometry,
  getSheetY,
  getTotalSheetsHeight,
  isFixedSizeBoard,
  normalizarAjustesHoja,
  normalizarHojas,
} from '../../utils/boardSizes';
import {
  adaptStrokeColorForCanvasBg,
  getEffectiveBoardColors,
  getFrameBorderStroke,
} from '../../utils/themePalette';
import { RichTextViewer, TEXT_AUTO_MAX_WIDTH } from '../RichTextEditor';
import { GraphNodeView } from '../nodes/GraphNodeView';
import {
  buildEffectiveLayerMap,
  getLayerStackComparator,
  isObjectLayerVisible,
  resolveLayerDisplayColor,
  resolveObjectEffectiveAppearance,
  withTextEffectiveColor,
} from '../../utils/layerUtils';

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

  if (isFixedSizeBoard(board) && board.pageWidth && board.pageHeight) {
    return {
      x: 0,
      y: 0,
      width: board.pageWidth,
      height: board.pageHeight,
    };
  }
  return null;
}

function computeFixedBoardThumbBounds(
  board: Board,
  visibleObjects: CanvasObject[]
): { x: number; y: number; width: number; height: number } {
  const pageW = board.pageWidth || 816;
  const pageH = board.pageHeight || 1056;
  // Encuadra usando el ancho real de la hoja para que la miniatura no colapse a una línea vertical
  const targetH = pageH > pageW ? Math.min(pageH, Math.round(pageW * 0.85)) : pageH;

  if (visibleObjects.length === 0 || targetH >= pageH) {
    return { x: 0, y: 0, width: pageW, height: targetH };
  }

  // Si hay objetos dentro de la parte superior de la Hoja 1, encuadra desde arriba (y = 0)
  const hasTopSheet1Content = visibleObjects.some(
    (obj) => obj.y < targetH && obj.y + Math.max(4, obj.height || 0) > 0
  );
  if (hasTopSheet1Content) {
    return { x: 0, y: 0, width: pageW, height: targetH };
  }

  // Si el contenido empieza más abajo en la hoja o en otra hoja, enfoca esa zona manteniendo el ancho de hoja
  const sorted = visibleObjects.slice().sort((a, b) => a.y - b.y);
  const firstObj = sorted[0];
  const sheets = normalizarHojas(board);
  const sheetIdx = Math.max(
    0,
    Math.min(sheets.length - 1, Math.floor(Math.max(0, firstObj.y) / (pageH + 76)))
  );
  const sheetTop = getSheetY(sheetIdx, pageH);
  const maxLocalTop = Math.max(0, pageH - targetH);
  const localTop = Math.max(0, Math.min(maxLocalTop, firstObj.y - sheetTop - targetH * 0.15));
  return {
    x: 0,
    y: sheetTop + localTop,
    width: pageW,
    height: targetH,
  };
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
                  strikethrough: false,
                };
                const paragraphs = normalizarContenidoTexto(
                  Array.isArray(cell?.paragraphs) && cell.paragraphs.length > 0
                    ? cell.paragraphs
                    : cell?.content || '',
                  defaults,
                  cellAlign,
                  cell?.listStyle || 'none'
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

    const isFixedBoard = Boolean(board && isFixedSizeBoard(board));

    useEffect(() => {
      if (variant !== 'preview') return;
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const update = () => {
        const w = el.clientWidth || el.getBoundingClientRect().width;
        const h = el.clientHeight || el.getBoundingClientRect().height;
        if (w > 10 && h > 10) {
          setBoxSize({ w, h });
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, [variant, isFixedBoard, board?.id]);

    useEffect(() => {
      if (variant !== 'preview') return;
      if (containerRef.current) {
        containerRef.current.scrollTop = 0;
      }
    }, [board?.id, isFixedBoard, variant]);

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

    const layerData = useMemo(
      () =>
        board
          ? buildEffectiveLayerMap(board)
          : { layerMap: new Map(), groupMap: new Map() },
      [board]
    );

    const visibleObjects = useMemo(() => {
      if (!board) return [] as CanvasObject[];
      return (board.objects || [])
        .filter((o) => isObjectLayerVisible(o, layerData.layerMap))
        .slice()
        .sort(getLayerStackComparator(board.layers || []));
    }, [board, layerData]);

    const sheets = useMemo(
      () => (isFixedBoard && board ? normalizarHojas(board) : []),
      [board, isFixedBoard]
    );
    const sheetSettings = useMemo(
      () => (isFixedBoard && board ? normalizarAjustesHoja(board) : null),
      [board, isFixedBoard]
    );
    const pageW = isFixedBoard && board?.pageWidth ? board.pageWidth : 816;
    const pageH = isFixedBoard && board?.pageHeight ? board.pageHeight : 1056;
    const sheetCount = Math.max(1, sheets.length);
    const totalSheetsH = isFixedBoard ? getTotalSheetsHeight(sheetCount, pageH) : 0;
    const pageFrame = useMemo(() => {
      if (!isFixedBoard || !board || !sheetSettings) return null;
      return computePageFrameGeometry(
        pageW,
        pageH,
        board.gridSize || 28,
        sheetSettings.frameMarginMm,
        board.backgroundPattern
      );
    }, [board, isFixedBoard, pageH, pageW, sheetSettings]);

    const bounds = useMemo(() => {
      if (!board) return null;
      if (isFixedBoard) {
        return computeFixedBoardThumbBounds(board, visibleObjects);
      }
      return computeBoardContentBounds(board, visibleObjects);
    }, [board, isFixedBoard, visibleObjects]);

    const frameBorderStroke = useMemo(() => getFrameBorderStroke(boardColors), [boardColors]);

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
      const thumbObjects = isFixedBoard
        ? visibleObjects.filter(
            (obj) =>
              obj.y + Math.max(4, obj.height || 0) >= vb.y &&
              obj.y <= vb.y + vb.height &&
              obj.x + Math.max(4, obj.width || 0) >= 0 &&
              obj.x <= pageW
          )
        : visibleObjects;
      return (
        <svg
          viewBox={`${vb.x} ${vb.y} ${Math.max(1, vb.width)} ${Math.max(1, vb.height)}`}
          preserveAspectRatio="xMidYMid meet"
          className={`block w-full h-full select-none pointer-events-none ${className}`}
          style={{ backgroundColor: boardColors.boardBg }}
          aria-hidden="true"
        >
          {isFixedBoard && (
            <rect
              x={0}
              y={vb.y}
              width={pageW}
              height={vb.height}
              fill="none"
              stroke={frameBorderStroke}
              strokeWidth={Math.max(6, pageW * 0.018)}
              opacity={0.45}
            />
          )}
          {thumbObjects.length === 0 ? (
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
            thumbObjects.map((obj) => {
              const strokeW = Math.max(1.8, Math.min(vb.width, vb.height) * 0.015);
              const app = resolveObjectEffectiveAppearance(
                obj,
                layerData.layerMap,
                boardColors.defaultInk
              );
              const layerInfo = layerData.layerMap.get(obj.layerId);
              const layerDisplayCol = layerInfo
                ? resolveLayerDisplayColor(layerInfo.layer, boardColors.defaultInk)
                : undefined;
              if (obj.type === 'stroke') {
                return (
                  <g
                    key={obj.id}
                    transform={`translate(${obj.x}, ${obj.y})`}
                    opacity={app.opacity}
                  >
                    <path
                      d={getStrokeSvgPath(obj.points)}
                      fill="none"
                      stroke={resolveDisplayColor(app.strokeColor)}
                      strokeWidth={Math.max(app.strokeWidth || 2, strokeW)}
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
                    opacity={app.opacity}
                  >
                    {renderShapeSvgElement(
                      shp.shapeKind,
                      Math.max(6, shp.width),
                      Math.max(6, shp.height),
                      {
                        strokeColor: resolveDisplayColor(app.strokeColor),
                        fillColor: shp.fillColor,
                        strokeWidth: Math.max(app.strokeWidth || 2, strokeW),
                        strokeStyle: app.strokeStyle,
                        cornerRadius: shp.cornerRadius,
                        polygonSides: shp.polygonSides,
                        arcStartAngle: shp.arcStartAngle,
                        arcEndAngle: shp.arcEndAngle,
                        customPoints: shp.customPoints,
                        customVertices: shp.customVertices,
                        customHoles: shp.customHoles,
                        flipX: shp.flipX,
                        flipY: shp.flipY,
                        startCap: shp.startCap,
                        endCap: shp.endCap,
                        fillConfig: shp.fillConfig,
                        layerColor: layerDisplayCol ? resolveDisplayColor(layerDisplayCol) : undefined,
                        svgUid: `thumb-${board.id}-${shp.id}`,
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
                    stroke={resolveDisplayColor(app.strokeColor)}
                    strokeWidth={Math.max(app.strokeWidth || 2, strokeW)}
                    strokeLinecap="round"
                    opacity={app.opacity}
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
                    opacity={app.opacity}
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
                    stroke={obj.type === 'table' ? resolveDisplayColor(app.strokeColor) : boardColors.defaultInk}
                    strokeWidth={strokeW}
                    opacity={Math.min(0.7, app.opacity)}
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
                  fill={resolveDisplayColor(app.color || boardColors.defaultInk)}
                  opacity={Math.min(0.72, app.opacity)}
                />
              );
            })
          )}
        </svg>
      );
    }

    // variant === 'preview'
    const patternId = `pm-prev-grid-${board.id}`;

    const renderPreviewShape = (shape: ShapeObject) => {
      const w = Math.max(10, shape.width);
      const h = Math.max(10, shape.height);
      const app = resolveObjectEffectiveAppearance(
        shape,
        layerData.layerMap,
        boardColors.defaultInk
      );
      const strokeColor = resolveDisplayColor(app.strokeColor);
      const layerInfo = layerData.layerMap.get(shape.layerId);
      const layerCol = layerInfo
        ? resolveLayerDisplayColor(layerInfo.layer, boardColors.defaultInk)
        : undefined;
      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          shapeRendering="geometricPrecision"
          className="overflow-visible block"
        >
          {renderShapeSvgElement(shape.shapeKind, w, h, {
            strokeColor,
            fillColor: shape.fillColor,
            strokeWidth: app.strokeWidth,
            strokeStyle: app.strokeStyle,
            cornerRadius: shape.cornerRadius,
            polygonSides: shape.polygonSides,
            arcStartAngle: shape.arcStartAngle,
            arcEndAngle: shape.arcEndAngle,
            customPoints: shape.customPoints,
            customVertices: shape.customVertices,
            customHoles: shape.customHoles,
            flipX: shape.flipX,
            flipY: shape.flipY,
            startCap: shape.startCap,
            endCap: shape.endCap,
            fillConfig: shape.fillConfig,
            layerColor: layerCol ? resolveDisplayColor(layerCol) : undefined,
            svgUid: `prev-${board.id}-${shape.id}`,
          })}
        </svg>
      );
    };

    const renderPreviewLine = (line: LineObject) => {
      const w = Math.max(1, line.width);
      const h = Math.max(1, line.height);
      const { startPoint: s, endPoint: end } = line;
      const app = resolveObjectEffectiveAppearance(line, layerData.layerMap, boardColors.defaultInk);
      const strokeCol = resolveDisplayColor(app.strokeColor);
      const sw = app.strokeWidth;
      const dash = resolveLineStrokeDash(app.strokeStyle, line.lineKind);
      const { startCap, endCap } = resolveLineEndpointCaps(line);
      const ctrl = line.controlPoint || { x: (s.x + end.x) / 2, y: (s.y + end.y) / 2 - 36 };
      const midX = (s.x + end.x) / 2;

      return (
        <svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${w} ${h}`}
          shapeRendering="geometricPrecision"
          className="overflow-visible block"
        >
          {line.lineKind === 'connector' ? (
            <>
              {(() => {
                const [ts] = trimSegmentEndpointsForCaps(s, ctrl, startCap, 'none', sw);
                const [, tend] = trimSegmentEndpointsForCaps(
                  ctrl,
                  end,
                  'none',
                  endCap,
                  sw
                );
                return (
                  <path
                    d={`M ${ts.x} ${ts.y} Q ${ctrl.x} ${ctrl.y} ${tend.x} ${tend.y}`}
                    fill="none"
                    stroke={strokeCol}
                    strokeWidth={sw}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                );
              })()}
              {renderEndpointCapSvg(startCap, ctrl, s, strokeCol, sw, 'pconn-s')}
              {renderEndpointCapSvg(endCap, ctrl, end, strokeCol, sw, 'pconn-e')}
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
                  sw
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
                      strokeWidth={sw}
                      strokeDasharray={dash}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {renderEndpointCapSvg(
                      startCap,
                      startDirTarget,
                      s,
                      strokeCol,
                      sw,
                      'portho-s'
                    )}
                    {renderEndpointCapSvg(
                      endCap,
                      endDirSource,
                      end,
                      strokeCol,
                      sw,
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
                  sw
                );
                return (
                  <line
                    x1={ts.x}
                    y1={ts.y}
                    x2={tend.x}
                    y2={tend.y}
                    stroke={strokeCol}
                    strokeWidth={sw}
                    strokeDasharray={dash}
                    strokeLinecap="round"
                  />
                );
              })()}
              {renderEndpointCapSvg(startCap, end, s, strokeCol, sw, 'pline-s')}
              {renderEndpointCapSvg(endCap, s, end, strokeCol, sw, 'pline-e')}
            </>
          )}
        </svg>
      );
    };

    const renderPreviewDimension = (dim: DimensionObject) => {
      const w = Math.max(10, dim.width);
      const h = Math.max(10, dim.height);
      const metrics = getCachedDimensionMetrics(dim, cadConfig);
      const app = resolveObjectEffectiveAppearance(dim, layerData.layerMap, boardColors.defaultInk);
      return (
        <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
          <DimensionSvgContent
            metrics={metrics}
            strokeColor={resolveDisplayColor(app.strokeColor)}
            textColor={resolveDisplayColor(app.textColor)}
            fontSize={dim.fontSize}
            fontFamily={dim.fontFamily}
            originX={dim.x}
            originY={dim.y}
            strokeWidth={app.strokeWidth}
            extStrokeColor={
              dim.extStrokeColor && !app.inheritsColor
                ? resolveDisplayColor(dim.extStrokeColor)
                : undefined
            }
            extStrokeWidth={dim.extStrokeWidth}
            extStrokeStyle={dim.extStrokeStyle}
            dimStrokeColor={
              dim.dimStrokeColor && !app.inheritsColor
                ? resolveDisplayColor(dim.dimStrokeColor)
                : undefined
            }
            dimStrokeWidth={app.inheritsStrokeWidth ? app.strokeWidth : dim.dimStrokeWidth}
            dimStrokeStyle={app.inheritsStrokeStyle ? app.strokeStyle : dim.dimStrokeStyle}
          />
        </svg>
      );
    };

    const renderPreviewText = (txtRaw: TextObject) => {
      const app = resolveObjectEffectiveAppearance(txtRaw, layerData.layerMap, boardColors.defaultInk);
      const txt = app.inheritsColor ? withTextEffectiveColor(txtRaw, app.color) : txtRaw;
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
        safeAlign,
        txt.listStyle || 'none'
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

    const renderPatternDefs = (
      id: string,
      stepX: number,
      stepY: number,
      strokeW: number,
      dotRadius: number,
      originX = 0,
      originY = 0
    ) => (
      <defs>
        {board.backgroundPattern === 'grid' && (
          <pattern
            id={id}
            x={originX}
            y={originY}
            width={stepX}
            height={stepY}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${stepX} 0 L 0 0 0 ${stepY}`}
              fill="none"
              stroke={boardColors.gridStroke}
              strokeWidth={strokeW}
            />
          </pattern>
        )}
        {board.backgroundPattern === 'lined' && (
          <pattern
            id={id}
            x={originX}
            y={originY}
            width={stepX}
            height={stepY}
            patternUnits="userSpaceOnUse"
          >
            <line
              x1={0}
              y1={stepY}
              x2={stepX}
              y2={stepY}
              stroke={boardColors.linedStroke}
              strokeWidth={strokeW}
            />
          </pattern>
        )}
        {board.backgroundPattern === 'dotted' && (
          <pattern
            id={id}
            x={originX}
            y={originY}
            width={stepX}
            height={stepY}
            patternUnits="userSpaceOnUse"
          >
            <circle cx={stepX / 2} cy={stepY / 2} r={dotRadius} fill={boardColors.dotFill} />
          </pattern>
        )}
        {board.backgroundPattern === 'isometric' && (
          <pattern
            id={id}
            x={originX}
            y={originY}
            width={stepX}
            height={stepY}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M 0 0 L ${stepX} ${stepY} M ${stepX} 0 L 0 ${stepY}`}
              fill="none"
              stroke={boardColors.gridStroke}
              strokeWidth={strokeW * 0.85}
            />
          </pattern>
        )}
      </defs>
    );

    const renderPreviewObject = (obj: CanvasObject, originX: number, originY: number) => {
      const app = resolveObjectEffectiveAppearance(obj, layerData.layerMap, boardColors.defaultInk);
      const layerInfo = layerData.layerMap.get(obj.layerId);
      const stackZ = (layerInfo?.orderIndex ?? 0) * 1000000 + obj.zIndex;
      return (
      <div
        key={obj.id}
        style={{
          position: 'absolute',
          left: obj.x - originX,
          top: obj.y - originY,
          width:
            obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
              ? 'fit-content'
              : obj.width,
          height: obj.type === 'text' ? 'auto' : obj.height,
          opacity: app.opacity,
          transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
          transformOrigin: 'center center',
          zIndex: stackZ,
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
                      stroke={resolveDisplayColor(app.strokeColor)}
                      strokeWidth={app.strokeWidth}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={
                        app.strokeStyle === 'dashed'
                          ? `${app.strokeWidth * 2.5} ${app.strokeWidth * 2}`
                          : app.strokeStyle === 'dotted'
                          ? `1 ${app.strokeWidth * 2.2}`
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
                      color: app.textColor,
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
                        ? resolveDisplayColor(app.color)
                        : app.color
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
            obj={
              app.inheritsColor
                ? { ...obj, color: app.color, borderColor: app.strokeColor }
                : obj
            }
            resolveColor={resolveDisplayColor}
            defaultInk={boardColors.defaultInk}
          />
        )}
      </div>
      );
    };

    if (isFixedBoard) {
      const availW = Math.max(140, boxSize.w - 32);
      const fixedScale = Math.min(availW / Math.max(1, pageW), 1.35);
      const scaledPageW = pageW * fixedScale;
      const scaledTotalH = totalSheetsH * fixedScale;
      const vPad =
        scaledTotalH < boxSize.h - 24
          ? Math.max(12, Math.floor((boxSize.h - scaledTotalH) / 2))
          : 16;
      const worldGridY = Math.max(8, Math.min(100, Math.round(board.gridSize || 28)));
      const worldGridX =
        board.backgroundPattern === 'isometric' ? worldGridY * 1.732 : worldGridY;
      const worldGridStroke = Math.min(1.6, 0.9 / Math.max(0.35, fixedScale));
      const worldDotR = Math.min(2, 1.1 / Math.max(0.4, fixedScale));
      const frameStrokeW = Math.max(1, 1 / Math.max(0.4, fixedScale));

      return (
        <div
          ref={containerRef}
          className={`relative w-full h-full overflow-y-auto overflow-x-hidden select-none panel-scroll ${className}`}
          style={{ backgroundColor: boardColors.surroundingBg }}
        >
          <div
            className="w-full flex justify-center pointer-events-none"
            style={{
              paddingTop: vPad,
              paddingBottom: vPad,
              paddingLeft: 16,
              paddingRight: 16,
            }}
          >
            <div
              style={{
                position: 'relative',
                width: scaledPageW,
                height: scaledTotalH,
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: pageW,
                  height: totalSheetsH,
                  transform: `scale(${fixedScale})`,
                  transformOrigin: 'top left',
                }}
              >
                {sheets.map((sheet, idx) => {
                  const sheetTop = getSheetY(idx, pageH);
                  const sheetPatternId = `${patternId}-s${idx}`;
                  return (
                    <div
                      key={sheet.id || idx}
                      style={{
                        position: 'absolute',
                        left: 0,
                        top: sheetTop,
                        width: pageW,
                        height: pageH,
                        backgroundColor: boardColors.boardBg,
                        border: `1px solid ${frameBorderStroke}`,
                        borderRadius: 3,
                        boxShadow:
                          '0 2px 10px color-mix(in srgb, var(--pm-text) 12%, transparent)',
                        overflow: 'hidden',
                      }}
                    >
                      {(board.backgroundPattern !== 'blank' ||
                        (sheetSettings?.showFrame && pageFrame)) && (
                        <svg
                          className="absolute inset-0 w-full h-full pointer-events-none"
                          viewBox={`0 0 ${pageW} ${pageH}`}
                          aria-hidden="true"
                        >
                          {board.backgroundPattern !== 'blank' &&
                            renderPatternDefs(
                              sheetPatternId,
                              worldGridX,
                              worldGridY,
                              worldGridStroke,
                              worldDotR,
                              pageFrame ? pageFrame.x : 0,
                              pageFrame ? pageFrame.y : 0
                            )}
                          {board.backgroundPattern !== 'blank' && (
                            <rect
                              x={pageFrame ? pageFrame.x : 0}
                              y={pageFrame ? pageFrame.y : 0}
                              width={pageFrame ? pageFrame.width : pageW}
                              height={pageFrame ? pageFrame.height : pageH}
                              fill={`url(#${sheetPatternId})`}
                              opacity={0.62}
                            />
                          )}
                          {sheetSettings?.showFrame && pageFrame && (
                            <rect
                              x={pageFrame.x}
                              y={pageFrame.y}
                              width={pageFrame.width}
                              height={pageFrame.height}
                              fill="none"
                              stroke={frameBorderStroke}
                              strokeWidth={frameStrokeW}
                              opacity={0.85}
                            />
                          )}
                        </svg>
                      )}
                    </div>
                  );
                })}

                {visibleObjects.length > 0 && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      overflow: 'hidden',
                    }}
                  >
                    {visibleObjects.map((obj) => renderPreviewObject(obj, 0, 0))}
                  </div>
                )}
              </div>
            </div>
          </div>

          {visibleObjects.length === 0 && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-4">
              <span
                className="text-xs font-medium px-3 py-1.5 rounded-md border"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--pm-card-bg) 90%, transparent)',
                  borderColor: 'var(--pm-border)',
                  color: 'var(--pm-muted)',
                }}
              >
                Tablero sin contenido aún
              </span>
            </div>
          )}
        </div>
      );
    }

    // Tablero infinito / libre: conserva el encuadre centrado completo al contenedor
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
    const gridStep = Math.max(12, Math.min(64, (board.gridSize || 28) * scale));

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden select-none pointer-events-none ${className}`}
        style={{ backgroundColor: boardColors.boardBg }}
      >
        {board.backgroundPattern !== 'blank' && (
          <svg className="absolute inset-0 w-full h-full opacity-55" aria-hidden="true">
            {renderPatternDefs(
              patternId,
              board.backgroundPattern === 'isometric' ? gridStep * 1.732 : gridStep,
              gridStep,
              1,
              1.1
            )}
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
            {visibleObjects.map((obj) =>
              renderPreviewObject(obj, contentBounds.x, contentBounds.y)
            )}
          </div>
        )}
      </div>
    );
  }
);

BoardPreviewCanvas.displayName = 'BoardPreviewCanvas';
