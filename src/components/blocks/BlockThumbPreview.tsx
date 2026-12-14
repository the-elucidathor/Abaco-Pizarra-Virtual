import React, { useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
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

export interface BlockThumbPreviewProps {
  objects: CanvasObject[];
  width: number;
  height: number;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
  className?: string;
  padding?: number;
}

const BlockEquationThumb: React.FC<{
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

const BlockTableThumb: React.FC<{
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
        fontSize: `${obj.fontSize || 14}px`,
      }}
    >
      <table
        className="border-collapse table-fixed"
        style={{ width: colWidths.reduce((s, w) => s + w, 0) || '100%' }}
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
                const defaults = {
                  fontFamily: obj.fontFamily || 'sans',
                  fontSize: obj.fontSize || 14,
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
                      verticalAlign: cell?.verticalAlign || 'middle',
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

export const BlockThumbPreview: React.FC<BlockThumbPreviewProps> = React.memo(
  ({
    objects,
    width,
    height,
    settings,
    cadConfig = DEFAULT_CAD_CONFIG,
    className = '',
    padding = 12,
  }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const [boxSize, setBoxSize] = useState<{ w: number; h: number }>({ w: 132, h: 74 });

    useEffect(() => {
      const el = containerRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const update = () => {
        const w = el.clientWidth || el.getBoundingClientRect().width;
        const h = el.clientHeight || el.getBoundingClientRect().height;
        if (w > 8 && h > 8) {
          setBoxSize({ w, h });
        }
      };
      update();
      const observer = new ResizeObserver(update);
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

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

    const sortedObjects = useMemo(
      () => [...objects].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0)),
      [objects]
    );

    const bounds = useMemo(() => {
      if (sortedObjects.length === 0) {
        return { x: 0, y: 0, width: Math.max(24, width), height: Math.max(24, height) };
      }
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const obj of sortedObjects) {
        const w = Math.max(4, Number.isFinite(obj.width) ? obj.width : 20);
        const h = Math.max(4, Number.isFinite(obj.height) ? obj.height : 20);
        minX = Math.min(minX, obj.x);
        minY = Math.min(minY, obj.y);
        maxX = Math.max(maxX, obj.x + w);
        maxY = Math.max(maxY, obj.y + h);
      }
      const rawW = Math.max(24, maxX - minX);
      const rawH = Math.max(24, maxY - minY);
      const padX = Math.max(10, rawW * 0.06);
      const padY = Math.max(10, rawH * 0.06);
      return {
        x: minX - padX,
        y: minY - padY,
        width: rawW + padX * 2,
        height: rawH + padY * 2,
      };
    }, [sortedObjects, width, height]);

    const availW = Math.max(24, boxSize.w - padding * 2);
    const availH = Math.max(24, boxSize.h - padding * 2);
    const scale = Math.min(
      availW / Math.max(1, bounds.width),
      availH / Math.max(1, bounds.height),
      2
    );
    const scaledW = bounds.width * scale;
    const scaledH = bounds.height * scale;
    const offsetX = (boxSize.w - scaledW) / 2;
    const offsetY = (boxSize.h - scaledH) / 2;

    const renderLine = (line: LineObject) => {
      const w = Math.max(1, line.width);
      const h = Math.max(1, line.height);
      const { startPoint: s, endPoint: end } = line;
      const strokeCol = resolveDisplayColor(line.strokeColor);
      const dash = resolveLineStrokeDash(line.strokeStyle, line.lineKind);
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
              {renderEndpointCapSvg(startCap, ctrl, s, strokeCol, line.strokeWidth, 'bconn-s')}
              {renderEndpointCapSvg(endCap, ctrl, end, strokeCol, line.strokeWidth, 'bconn-e')}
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
                      'bortho-s'
                    )}
                    {renderEndpointCapSvg(
                      endCap,
                      endDirSource,
                      end,
                      strokeCol,
                      line.strokeWidth,
                      'bortho-e'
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
              {renderEndpointCapSvg(startCap, end, s, strokeCol, line.strokeWidth, 'bline-s')}
              {renderEndpointCapSvg(endCap, s, end, strokeCol, line.strokeWidth, 'bline-e')}
            </>
          )}
        </svg>
      );
    };

    const renderDimension = (dim: DimensionObject) => {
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
            extStrokeColor={dim.extStrokeColor ? resolveDisplayColor(dim.extStrokeColor) : undefined}
            extStrokeWidth={dim.extStrokeWidth}
            extStrokeStyle={dim.extStrokeStyle}
            dimStrokeColor={dim.dimStrokeColor ? resolveDisplayColor(dim.dimStrokeColor) : undefined}
            dimStrokeWidth={dim.dimStrokeWidth}
            dimStrokeStyle={dim.dimStrokeStyle}
          />
        </svg>
      );
    };

    const renderText = (txt: TextObject) => {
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

    const renderShape = (shape: ShapeObject) => {
      const w = Math.max(10, shape.width);
      const h = Math.max(10, shape.height);
      const strokeColor = resolveDisplayColor(shape.strokeColor);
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
            strokeWidth: shape.strokeWidth,
            strokeStyle: shape.strokeStyle,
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
            svgUid: `blk-${shape.id}`,
          })}
        </svg>
      );
    };

    return (
      <div
        ref={containerRef}
        className={`relative w-full h-full overflow-hidden select-none pointer-events-none ${className}`}
        style={{ backgroundColor: boardColors.boardBg }}
      >
        <div
          style={{
            position: 'absolute',
            left: offsetX,
            top: offsetY,
            width: bounds.width,
            height: bounds.height,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {sortedObjects.map((obj) => (
            <div
              key={obj.id}
              style={{
                position: 'absolute',
                left: obj.x - bounds.x,
                top: obj.y - bounds.y,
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

              {obj.type === 'shape' && renderShape(obj)}
              {obj.type === 'line' && renderLine(obj)}
              {obj.type === 'dimension' && renderDimension(obj)}
              {obj.type === 'text' && renderText(obj)}

              {obj.type === 'sticky' && (
                <div
                  className="w-full h-full rounded-md shadow-sm border p-3 overflow-hidden leading-snug whitespace-pre-wrap break-words"
                  style={{
                    backgroundColor: obj.backgroundColor,
                    color: obj.textColor,
                    borderColor: 'var(--blk-border-subtle)',
                    fontSize: `${obj.fontSize}px`,
                  }}
                >
                  {typeof obj.content === 'string' ? obj.content : ''}
                </div>
              )}

              {obj.type === 'equation' && (
                <BlockEquationThumb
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
                    style={{ borderColor: 'var(--blk-border)' }}
                  />
                ) : (
                  <div
                    className="w-full h-full rounded border flex items-center justify-center p-2 text-center text-xs font-medium"
                    style={{
                      backgroundColor: 'var(--blk-card-bg)',
                      borderColor: 'var(--blk-border)',
                      color: 'var(--blk-text)',
                    }}
                  >
                    {obj.fileName}
                  </div>
                ))}

              {obj.type === 'table' && (
                <BlockTableThumb
                  obj={obj}
                  resolveColor={resolveDisplayColor}
                  defaultInk={boardColors.defaultInk}
                />
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }
);

BlockThumbPreview.displayName = 'BlockThumbPreview';
