// OPT: 1.5, 2.2, 2.5, 2.6 — Capas memorizadas e independientes para fondo y objetos estáticos del lienzo
import React from 'react';
import type {
  Board,
  CanvasObject,
  DimensionObject,
  DocumentObject,
  EquationObject,
  GraphObject,
  LineObject,
  Point2D,
  ShapeObject,
  SpellcheckLanguage,
  StickyObject,
  TableObject,
  TextObject,
} from '../types/whiteboard';
import { type CadDraftingConfig, DEFAULT_CAD_CONFIG } from '../types/cad';
import { getCachedDimensionMetrics } from '../utils/cad/cadHitTest';
import { DimensionSvgContent } from '../utils/cad/cadDimensionsSvg';
import {
  getInitialEditCursor,
  type MathCursor,
  type MathSelectionRange,
} from '../utils/latexEditorEngine';
import { getTextFontCss } from '../utils/textFonts';
import { isOptEnabled } from '../utils/optFlags';
import {
  type SelectionStyleSummary,
  applyListStyleToAllParagraphs,
  getDefaultRunStyle,
  normalizarContenidoTexto,
  normalizeTextAlign,
  resolveTextWidthMode,
  syncTextObjectFromParagraphs,
} from '../utils/richText';
import {
  renderEndpointCapSvg,
  resolveLineEndpointCaps,
  resolveLineStrokeDash,
  trimPolylineEndpointsForCaps,
  trimSegmentEndpointsForCaps,
} from '../utils/lineCaps';
import { renderShapeSvgElement } from '../utils/shapeRenderer';
import { getRememberedTextLang } from '../utils/spellcheck/personalDictionary';
import { getStrokeSvgPath } from '../utils/strokePathCache';
import type { TableCellCoord } from '../utils/tableUtils';
import { adaptStrokeColorForCanvasBg } from '../utils/themePalette';
import {
  type ActiveInlineEquationSession,
  type InlineEquationRequest,
  RichTextEditor,
  type RichTextEditorHandle,
  RichTextViewer,
  TEXT_AUTO_MAX_WIDTH,
} from './RichTextEditor';
import { TextObjectErrorBoundary } from './TextObjectErrorBoundary';
import { DimensionInlineEditor } from './nodes/DimensionInlineEditor';
import { DocumentNodeView } from './nodes/DocumentNodeView';
import { EquationNodeView, type EquationNodeEditorHandle } from './nodes/EquationNodeView';
import { GraphNodeView } from './nodes/GraphNodeView';
import { TableErrorBoundary, TableNodeView } from './nodes/TableNodeView';
// V1.11.10-2: Caché de área de selección ajustada al texto real
import { useKatexReady } from '../utils/katexLoader';
import {
  buildTextTightMeasureKey,
  getCachedTextTightLocalBox,
  measureTextHostTightLocalBox,
  setCachedTextTightLocalBox,
  tightLocalBoxesEqual,
} from '../utils/textTightBoundsCache';
import {
  type LayerEffectiveInfo,
  type ResolvedObjectAppearance,
  isObjectEffectivelyLocked,
  resolveLayerDisplayColor,
  resolveObjectEffectiveAppearance,
  withTextEffectiveColor,
} from '../utils/layerUtils';

const DEFAULT_EQ_CURSOR: MathCursor = { path: [], offset: 0 };

export interface InfiniteBoardBgLayerProps {
  hasFixedPage: boolean;
  backgroundPattern: Board['backgroundPattern'];
  showCoordinates: boolean;
  patternId: string;
  gSize: number;
  panX: number;
  panY: number;
  zoom: number;
  gridStroke: string;
  linedStroke: string;
  dotFill: string;
  axisStroke: string;
  axisText: string;
}

// OPT: 2.2 — Capa de fondo infinito aislada en React.memo
export const InfiniteBoardBgLayer = React.memo<InfiniteBoardBgLayerProps>(
  ({
    hasFixedPage,
    backgroundPattern,
    showCoordinates,
    patternId,
    gSize,
    panX,
    panY,
    zoom,
    gridStroke,
    linedStroke,
    dotFill,
    axisStroke,
    axisText,
  }) => {
    if (hasFixedPage) return null;
    return (
      <>
        {backgroundPattern !== 'blank' && (
          <svg
            data-board-background="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            <defs>
              {backgroundPattern === 'grid' && (
                <pattern
                  id={patternId}
                  width={gSize * zoom}
                  height={gSize * zoom}
                  patternUnits="userSpaceOnUse"
                  x={panX}
                  y={panY}
                >
                  <path
                    data-export-role="grid-stroke"
                    d={`M ${gSize * zoom} 0 L 0 0 0 ${gSize * zoom}`}
                    fill="none"
                    stroke={gridStroke}
                    strokeWidth={1}
                  />
                </pattern>
              )}
              {backgroundPattern === 'lined' && (
                <pattern
                  id={patternId}
                  width={gSize * zoom}
                  height={gSize * zoom}
                  patternUnits="userSpaceOnUse"
                  x={panX}
                  y={panY}
                >
                  <line
                    data-export-role="lined-stroke"
                    x1={0}
                    y1={gSize * zoom}
                    x2={gSize * zoom}
                    y2={gSize * zoom}
                    stroke={linedStroke}
                    strokeWidth={1}
                  />
                </pattern>
              )}
              {backgroundPattern === 'dotted' && (
                <pattern
                  id={patternId}
                  width={gSize * zoom}
                  height={gSize * zoom}
                  patternUnits="userSpaceOnUse"
                  x={panX}
                  y={panY}
                >
                  <circle
                    data-export-role="dot-fill"
                    cx={1.5}
                    cy={1.5}
                    r={gSize <= 12 ? 0.95 : 1.25}
                    fill={dotFill}
                  />
                </pattern>
              )}
              {backgroundPattern === 'isometric' && (
                <pattern
                  id={patternId}
                  width={gSize * zoom * 1.732}
                  height={gSize * zoom}
                  patternUnits="userSpaceOnUse"
                  x={panX}
                  y={panY}
                >
                  <path
                    data-export-role="grid-stroke"
                    d={`M 0 0 L ${gSize * zoom * 1.732} ${gSize * zoom} M ${gSize * zoom * 1.732} 0 L 0 ${gSize * zoom} M ${(gSize * zoom * 1.732) / 2} 0 L ${(gSize * zoom * 1.732) / 2} ${gSize * zoom}`}
                    fill="none"
                    stroke={gridStroke}
                    strokeWidth={0.85}
                  />
                </pattern>
              )}
            </defs>
            <rect width="100%" height="100%" fill={`url(#${patternId})`} />
          </svg>
        )}

        {showCoordinates && (
          <svg
            data-board-background="true"
            className="absolute inset-0 w-full h-full pointer-events-none"
          >
            {/* V1.11.8-15: Marcas de escala sincronizadas con gSize mediante patrones SVG sin sobrecarga DOM */}
            <defs>
              <pattern
                id={`${patternId}-axis-ticks-x`}
                x={panX}
                y={panY - 4}
                width={Math.max(4, gSize * zoom)}
                height={8}
                patternUnits="userSpaceOnUse"
              >
                <line x1={0} y1={0} x2={0} y2={8} stroke={axisStroke} strokeWidth={1} />
              </pattern>
              <pattern
                id={`${patternId}-axis-ticks-y`}
                x={panX - 4}
                y={panY}
                width={8}
                height={Math.max(4, gSize * zoom)}
                patternUnits="userSpaceOnUse"
              >
                <line x1={0} y1={0} x2={8} y2={0} stroke={axisStroke} strokeWidth={1} />
              </pattern>
            </defs>
            <line
              data-export-role="axis-stroke"
              x1={0}
              y1={panY}
              x2="100%"
              y2={panY}
              stroke={axisStroke}
              strokeWidth={1.2}
            />
            <rect
              x={0}
              y={panY - 4}
              width="100%"
              height={8}
              fill={`url(#${patternId}-axis-ticks-x)`}
            />
            <line
              data-export-role="axis-stroke"
              x1={panX}
              y1={0}
              x2={panX}
              y2="100%"
              stroke={axisStroke}
              strokeWidth={1.2}
            />
            <rect
              x={panX - 4}
              y={0}
              width={8}
              height="100%"
              fill={`url(#${patternId}-axis-ticks-y)`}
            />
            <text
              data-export-role="axis-text"
              x={panX + 6}
              y={panY - 6}
              fill={axisText}
              fontSize={10}
              fontFamily="var(--font-mono)"
            >
              (0,0)
            </text>
          </svg>
        )}
      </>
    );
  },
  (prev, next) => {
    if (!isOptEnabled('layeredRender')) return false;
    return (
      prev.hasFixedPage === next.hasFixedPage &&
      prev.backgroundPattern === next.backgroundPattern &&
      prev.showCoordinates === next.showCoordinates &&
      prev.patternId === next.patternId &&
      prev.gSize === next.gSize &&
      prev.panX === next.panX &&
      prev.panY === next.panY &&
      prev.zoom === next.zoom &&
      prev.gridStroke === next.gridStroke &&
      prev.linedStroke === next.linedStroke &&
      prev.dotFill === next.dotFill &&
      prev.axisStroke === next.axisStroke &&
      prev.axisText === next.axisText
    );
  }
);

InfiniteBoardBgLayer.displayName = 'InfiniteBoardBgLayer';

interface CanvasObjectItemProps {
  obj: CanvasObject;
  isSelected: boolean;
  // V1.11.8-7b: Estado de arrastre del elemento
  isDragging?: boolean;
  locked: boolean;
  disablePointerEvents: boolean;
  isEditingText: boolean;
  isEditingEquation: boolean;
  isEditingDimension: boolean;
  activeTableCell: TableCellCoord | null;
  equationCursor: MathCursor;
  // V1.11.8-7d: Subselección activa en editor de ecuaciones
  equationSelection?: MathSelectionRange | null;
  dimOverrideDraft: string;
  tableZoom: number;
  tableDockBarBottom: boolean;
  cadConfigForDim: CadDraftingConfig;
  layerColor?: string;
  appearance: ResolvedObjectAppearance;
  stackZIndex: number;
  isDarkSurface: boolean;
  boardBg: string;
  adaptStrokeColorsToCanvasBg: boolean;
  spellcheckEnabled: boolean;
  defaultSpellcheckLang: SpellcheckLanguage;
  editingTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  equationInputRef: React.RefObject<HTMLInputElement | null>;
  // V1.11.10-1: Controlador imperativo del editor de ecuación activo
  equationEditorRef?: React.RefObject<EquationNodeEditorHandle | null>;
  activeRichTextEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  // V1.11.10-2: Medición ceñida de texto usando ref de zoom para no invalidar React.memo durante zoom/pan
  measureZoomRef?: React.RefObject<number>;
  onTextTightBoundsMeasured?: () => void;
  onSyncTextHeight?: (id: string, height: number) => void;
  onObjectPointerDown: (
    e: React.PointerEvent,
    obj: CanvasObject,
    forceDragEvenIfEditing?: boolean
  ) => void;
  onObjectDoubleClick: (e: React.MouseEvent, obj: CanvasObject, locked: boolean) => void;
  onObjectContextMenu?: (e: React.MouseEvent, obj: CanvasObject) => void;
  onUpdateObjects: (
    ids: string[],
    updater: (obj: CanvasObject) => CanvasObject,
    recordHistory?: boolean
  ) => void;
  onSelectIds: (ids: string[]) => void;
  onDeleteObjects: (ids: string[]) => void;
  onSetEditingTextId: (id: string | null) => void;
  onSetEditingEquationId: (id: string | null) => void;
  onSetEditingDimensionId?: (id: string | null) => void;
  onSetEditingTableCell?: (tableId: string | null, cell: TableCellCoord | null) => void;
  onEquationCursorChange: (cursor: MathCursor) => void;
  onEquationSelectionChange?: (selection: MathSelectionRange | null) => void;
  onOpenEquationModal: (obj: EquationObject) => void;
  onRequestTextEquationEditor?: (objId: string, req: InlineEquationRequest) => void;
  onActiveInlineTextEquationChange?: (
    objId: string,
    session: ActiveInlineEquationSession | null
  ) => void;
  onRichTextSelectionSummaryChange?: (summary: SelectionStyleSummary | null) => void;
  onPushTextParagraphsSnapshot?: (
    objId: string,
    snapshotParagraphs: TextObject['paragraphs']
  ) => void;
  onRepairTextBox: (id: string) => void;
  onRepairTableObject?: (id: string) => void;
  onCommitTableWithSnapshot: (
    objId: string,
    snapshotBefore: TableObject,
    nextTable: TableObject
  ) => void;
  clearTableCellSelectionVersion?: number;
  externalTableSelectedCells?: { tableId: string; cells: TableCellCoord[]; version: number } | null;
  tableFormatPainterActive?: boolean;
  canPasteTableCells?: boolean;
  onTableSelectedCellsChange?: (tableId: string, cells: TableCellCoord[]) => void;
  onTableCutCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onTableCopyCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onTablePasteCells?: (tableId: string, target: TableCellCoord) => void;
  onToggleTableFormatPainter?: () => void;
  onTableApplyFormatPainter?: (tableId: string, cells: TableCellCoord[]) => void;
  onConvertDocumentToTable?: (docId: string) => void;
  onDimOverrideDraftChange: (val: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

const CanvasObjectItem = React.memo<CanvasObjectItemProps>(
  ({
    obj,
    isSelected,
    isDragging = false,
    locked,
    disablePointerEvents,
    isEditingText,
    isEditingEquation,
    isEditingDimension,
    activeTableCell,
    equationCursor,
    equationSelection = null,
    dimOverrideDraft,
    tableZoom,
    tableDockBarBottom,
    cadConfigForDim,
    layerColor,
    appearance,
    stackZIndex,
    isDarkSurface,
    boardBg,
    adaptStrokeColorsToCanvasBg,
    spellcheckEnabled,
    defaultSpellcheckLang,
    editingTextareaRef,
    equationInputRef,
    equationEditorRef,
    activeRichTextEditorRef,
    measureZoomRef,
    onTextTightBoundsMeasured,
    onSyncTextHeight,
    onObjectPointerDown,
    onObjectDoubleClick,
    onObjectContextMenu,
    onUpdateObjects,
    onSelectIds,
    onDeleteObjects,
    onSetEditingTextId,
    onSetEditingEquationId,
    onSetEditingDimensionId,
    onSetEditingTableCell,
    onEquationCursorChange,
    onEquationSelectionChange,
    onOpenEquationModal,
    onRequestTextEquationEditor,
    onActiveInlineTextEquationChange,
    onRichTextSelectionSummaryChange,
    onPushTextParagraphsSnapshot,
    onRepairTextBox,
    onRepairTableObject,
    onCommitTableWithSnapshot,
    clearTableCellSelectionVersion = 0,
    externalTableSelectedCells = null,
    tableFormatPainterActive = false,
    canPasteTableCells = false,
    onTableSelectedCellsChange,
    onTableCutCells,
    onTableCopyCells,
    onTablePasteCells,
    onToggleTableFormatPainter,
    onTableApplyFormatPainter,
    onConvertDocumentToTable,
    onDimOverrideDraftChange,
    onUndo,
    onRedo,
  }) => {
    const itemRef = React.useRef<HTMLDivElement>(null);
    const katexReady = useKatexReady();
    const resolveDisplayStrokeColor = (color: string): string =>
      adaptStrokeColorsToCanvasBg ? adaptStrokeColorForCanvasBg(color, boardBg) : color;

    const handleTableRequestEq = React.useCallback(
      (req: InlineEquationRequest) => {
        onRequestTextEquationEditor?.(obj.id, req);
      },
      [obj.id, onRequestTextEquationEditor]
    );
    const handleTableInlineEqChange = React.useCallback(
      (session: ActiveInlineEquationSession | null) => {
        onActiveInlineTextEquationChange?.(obj.id, session);
      },
      [obj.id, onActiveInlineTextEquationChange]
    );
    const handleTableSummaryChange = React.useCallback(
      (summary: SelectionStyleSummary) => {
        onRichTextSelectionSummaryChange?.(summary);
      },
      [onRichTextSelectionSummaryChange]
    );

    const isRefBg =
      (obj.type === 'image' || obj.type === 'document') && obj.isReferenceBackground;

    // V1.11.10-2 / V1.11.15: Mide límites ceñidos y sincroniza la altura real del cuadro de texto con su contenido
    const textTightKey =
      obj.type === 'text' && !isEditingText ? buildTextTightMeasureKey(obj, katexReady) : '';
    const lastTextHeightSyncRef = React.useRef<{
      key: string;
      lastH: number;
      count: number;
    } | null>(null);
    const lastTightNotifyKeyRef = React.useRef<string>('');
    React.useLayoutEffect(() => {
      if (obj.type !== 'text' || isEditingText || isDragging) return;
      const host = itemRef.current;
      if (!host) return;
      const syncKey = `${obj.id}|${textTightKey}`;
      const measureEl = host.querySelector<HTMLElement>('[data-rt-content-measure="true"]');
      if (measureEl && !locked && onSyncTextHeight) {
        const measuredH = Math.max(28, Math.ceil(measureEl.offsetHeight));
        if (
          Number.isFinite(measuredH) &&
          Math.abs(measuredH - (Number.isFinite(obj.height) ? obj.height : 0)) > 1
        ) {
          const prevSync = lastTextHeightSyncRef.current;
          const shouldSkip =
            prevSync &&
            prevSync.key === syncKey &&
            (prevSync.lastH === measuredH || prevSync.count >= 2);
          if (!shouldSkip) {
            lastTextHeightSyncRef.current =
              prevSync && prevSync.key === syncKey
                ? { key: syncKey, lastH: measuredH, count: prevSync.count + 1 }
                : { key: syncKey, lastH: measuredH, count: 1 };
            onSyncTextHeight(obj.id, measuredH);
          }
        }
      }
      const curZoom = measureZoomRef?.current ?? 1;
      const prev = getCachedTextTightLocalBox(obj, katexReady);
      const measured = measureTextHostTightLocalBox(host, obj, curZoom);
      if (measured) {
        setCachedTextTightLocalBox(obj, measured, katexReady);
        if (isSelected && !tightLocalBoxesEqual(prev, measured)) {
          const notifyKey = `${syncKey}|${Math.round(curZoom * 100)}|${Math.round(measured.x)},${Math.round(measured.y)},${Math.round(measured.width)}x${Math.round(measured.height)}`;
          if (lastTightNotifyKeyRef.current !== notifyKey) {
            lastTightNotifyKeyRef.current = notifyKey;
            onTextTightBoundsMeasured?.();
          }
        }
      }
    }, [
      textTightKey,
      isEditingText,
      isDragging,
      isSelected,
      locked,
      katexReady,
      obj,
      measureZoomRef,
      onTextTightBoundsMeasured,
      onSyncTextHeight,
    ]);

    const renderShapeSvg = (shape: ShapeObject) => {
      const w = Math.max(10, shape.width);
      const h = Math.max(10, shape.height);
      const strokeColor = resolveDisplayStrokeColor(appearance.strokeColor);
      const effectiveLayerColor = layerColor ? resolveDisplayStrokeColor(layerColor) : undefined;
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
            strokeWidth: appearance.strokeWidth,
            strokeStyle: appearance.strokeStyle,
            cornerRadius: shape.cornerRadius,
            polygonSides: shape.polygonSides,
            arcStartAngle: shape.arcStartAngle,
            arcEndAngle: shape.arcEndAngle,
            customPoints: shape.customPoints,
            customVertices: shape.customVertices,
            customHoles: shape.customHoles,
            flipX: shape.flipX,
            flipY: shape.flipY,
            // V1.11.9-11: Puntas inicial y final en polilíneas abiertas
            startCap: shape.startCap,
            endCap: shape.endCap,
            fillConfig: shape.fillConfig,
            layerColor: effectiveLayerColor,
            svgUid: `stage-${shape.id}`,
          })}
        </svg>
      );
    };

    const renderLineSvg = (line: LineObject) => {
      // V1.11.9-20: Evita aplastar viewBox cuando una línea ortogonal/vertical compacta tiene width/height < 10
      const w = Math.max(1, line.width);
      const h = Math.max(1, line.height);
      const { startPoint: s, endPoint: end } = line;
      const strokeCol = resolveDisplayStrokeColor(appearance.strokeColor);
      const sw = appearance.strokeWidth;
      // V1.11.9-10: Respeta el estilo sólido cuando el usuario lo selecciona aunque el tipo previo fuera discontinua
      const dash = resolveLineStrokeDash(appearance.strokeStyle, line.lineKind);
      // V1.11.9-11: Resuelve puntas configurables manteniendo compatibilidad total con líneas/flechas existentes
      const { startCap, endCap } = resolveLineEndpointCaps(line);

      const renderSegmentTick = (at: Point2D, other: Point2D) => {
        const ang = Math.atan2(other.y - at.y, other.x - at.x) + Math.PI / 2;
        const tick = 6;
        return (
          <line
            x1={at.x - tick * Math.cos(ang)}
            y1={at.y - tick * Math.sin(ang)}
            x2={at.x + tick * Math.cos(ang)}
            y2={at.y + tick * Math.sin(ang)}
            stroke={strokeCol}
            strokeWidth={sw}
            strokeLinecap="round"
          />
        );
      };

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
                const [ts] = trimSegmentEndpointsForCaps(
                  s,
                  ctrl,
                  startCap,
                  'none',
                  sw
                );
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
              {renderEndpointCapSvg(startCap, ctrl, s, strokeCol, sw, 'conn-s')}
              {renderEndpointCapSvg(endCap, ctrl, end, strokeCol, sw, 'conn-e')}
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
                      'ortho-s'
                    )}
                    {renderEndpointCapSvg(
                      endCap,
                      endDirSource,
                      end,
                      strokeCol,
                      sw,
                      'ortho-e'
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
              {renderEndpointCapSvg(startCap, end, s, strokeCol, sw, 'line-s')}
              {renderEndpointCapSvg(endCap, s, end, strokeCol, sw, 'line-e')}
              {line.lineKind === 'segment' && (
                <>
                  {startCap === 'none' && renderSegmentTick(s, end)}
                  {endCap === 'none' && renderSegmentTick(end, s)}
                </>
              )}
            </>
          )}
        </svg>
      );
    };

    const renderDimensionNode = (dim: DimensionObject) => {
      const w = Math.max(10, dim.width);
      const h = Math.max(10, dim.height);
      const metrics = getCachedDimensionMetrics(dim, cadConfigForDim);
      const commitOverride = (val: string) => {
        const cleaned = val.trim();
        const nextOverride =
          !cleaned || cleaned === metrics.formattedLabel ? undefined : cleaned;
        onUpdateObjects(
          [dim.id],
          (o) => ({ ...(o as DimensionObject), textOverride: nextOverride }),
          true
        );
        onSetEditingDimensionId?.(null);
      };

      return (
        <div className="relative w-full h-full">
          <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
            {/* V1.11.8-2: Tipografía opcional de cota */}
            <DimensionSvgContent
              metrics={metrics}
              strokeColor={resolveDisplayStrokeColor(appearance.strokeColor)}
              textColor={resolveDisplayStrokeColor(appearance.textColor)}
              fontSize={dim.fontSize}
              fontFamily={dim.fontFamily}
              originX={dim.x}
              originY={dim.y}
              strokeWidth={appearance.strokeWidth}
              hideLabel={isEditingDimension}
              extStrokeColor={
                dim.extStrokeColor && !appearance.inheritsColor
                  ? resolveDisplayStrokeColor(dim.extStrokeColor)
                  : undefined
              }
              extStrokeWidth={dim.extStrokeWidth}
              extStrokeStyle={dim.extStrokeStyle}
              dimStrokeColor={
                dim.dimStrokeColor && !appearance.inheritsColor
                  ? resolveDisplayStrokeColor(dim.dimStrokeColor)
                  : undefined
              }
              dimStrokeWidth={
                appearance.inheritsStrokeWidth ? appearance.strokeWidth : dim.dimStrokeWidth
              }
              dimStrokeStyle={
                appearance.inheritsStrokeStyle ? appearance.strokeStyle : dim.dimStrokeStyle
              }
            />
          </svg>
          {isEditingDimension && (
            <DimensionInlineEditor
              left={metrics.textPos.x - dim.x}
              top={metrics.textPos.y - dim.y}
              fontSize={dim.fontSize}
              fontFamily={dim.fontFamily}
              value={dimOverrideDraft}
              placeholder={metrics.formattedLabel}
              onChange={onDimOverrideDraftChange}
              onCommit={commitOverride}
              onCancel={() => onSetEditingDimensionId?.(null)}
            />
          )}
        </div>
      );
    };

    const renderTextContent = (txtRaw: TextObject) => {
      const txt = appearance.inheritsColor ? withTextEffectiveColor(txtRaw, appearance.color) : txtRaw;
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
      const activeLang = txt.lang ?? getRememberedTextLang(defaultSpellcheckLang);
      const paragraphs = normalizarContenidoTexto(
        Array.isArray(txt?.paragraphs) && txt.paragraphs.length > 0
          ? txt.paragraphs
          : txt?.content,
        defaults,
        safeAlign,
        txt.listStyle || 'none'
      );
      const resolveTextColor = (color: string) =>
        txt.backgroundColor === 'transparent' ? resolveDisplayStrokeColor(color) : color;
      const resetKey = `${isEditingText ? 'edit' : 'view'}-${typeof txt.content === 'string' ? txt.content.length : 'invalid'}-${Array.isArray(txt.paragraphs) ? txt.paragraphs.length : 'none'}`;

      return (
        <TextObjectErrorBoundary
          objectId={txt.id}
          resetKey={resetKey}
          onRepair={onRepairTextBox}
        >
          {isEditingText ? (
            <RichTextEditor
              ref={activeRichTextEditorRef}
              showToolbar={false}
              paragraphs={paragraphs}
              defaults={defaults}
              defaultAlign={safeAlign}
              listStyle={txt.listStyle}
              backgroundColor={txt.backgroundColor}
              autoWidth={isAuto}
              maxAutoWidth={effectiveMaxAutoWidth}
              lang={activeLang}
              spellcheckEnabled={spellcheckEnabled}
              resolveColor={resolveTextColor}
              onChangeParagraphs={(nextParagraphs, recordHistory) =>
                onUpdateObjects(
                  [txt.id],
                  (o) => syncTextObjectFromParagraphs(o as TextObject, nextParagraphs),
                  recordHistory
                )
              }
              onPushParagraphsSnapshot={
                onPushTextParagraphsSnapshot
                  ? (snapParagraphs) => onPushTextParagraphsSnapshot(txt.id, snapParagraphs)
                  : undefined
              }
              onChangeListStyle={(nextListStyle) => {
                // V1.11.10-1: El cambio de viñetas/numeración se deshace localmente dentro del editor sin fragmentar la pizarra
                onUpdateObjects(
                  [txt.id],
                  (o) => {
                    const t = o as TextObject;
                    const tDefaults = getDefaultRunStyle(t);
                    const baseParas = normalizarContenidoTexto(
                      Array.isArray(t.paragraphs) && t.paragraphs.length > 0 ? t.paragraphs : t.content,
                      tDefaults,
                      normalizeTextAlign(t.align, 'left'),
                      t.listStyle || 'none'
                    );
                    return syncTextObjectFromParagraphs(
                      t,
                      applyListStyleToAllParagraphs(baseParas, nextListStyle, tDefaults)
                    );
                  },
                  false
                );
                requestAnimationFrame(() => activeRichTextEditorRef?.current?.focus());
              }}
              onChangeLang={(nextLang) => {
                onUpdateObjects(
                  [txt.id],
                  (o) => ({ ...(o as TextObject), lang: nextLang }),
                  false
                );
              }}
              onSelectionSummaryChange={(summary) =>
                onRichTextSelectionSummaryChange?.(summary)
              }
              onRequestEquationEditor={
                onRequestTextEquationEditor
                  ? (req) => onRequestTextEquationEditor(txt.id, req)
                  : undefined
              }
              onActiveInlineEquationChange={
                onActiveInlineTextEquationChange
                  ? (session) => onActiveInlineTextEquationChange(txt.id, session)
                  : undefined
              }
              onAutoSizeChange={({ width, height }) => {
                const curHeight = Number.isFinite(txt.height) ? txt.height : 40;
                const curWidth = Number.isFinite(txt.width) ? txt.width : 160;
                const hasTextOrMath = paragraphs.some((p) =>
                  (p.runs || []).some((r) => Boolean(r.math) || (r.text || '').length > 0)
                );
                const minAutoW = hasTextOrMath ? 24 : 64;
                // V1.11.15: Altura acoplada al contenido real tanto al crecer como al encoger
                const nextHeight = Math.max(28, height);
                const nextWidth =
                  isAuto && width !== undefined ? Math.max(minAutoW, width) : curWidth;

                if (
                  Math.abs(nextHeight - curHeight) > 1 ||
                  (isAuto && Math.abs(nextWidth - curWidth) > 1)
                ) {
                  onUpdateObjects(
                    [txt.id],
                    (o) => ({
                      ...(o as TextObject),
                      width: isAuto && width !== undefined ? nextWidth : o.width,
                      height: nextHeight,
                    }),
                    false
                  );
                }
              }}
              onUndo={onUndo}
              onRedo={onRedo}
              onFinish={() => onSetEditingTextId(null)}
            />
          ) : (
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
          )}
        </TextObjectErrorBoundary>
      );
    };

    return (
      <div
        ref={itemRef}
        data-canvas-obj-id={obj.id}
        onPointerDown={(e) => onObjectPointerDown(e, obj)}
        onDoubleClick={(e) => onObjectDoubleClick(e, obj, locked)}
        onContextMenu={onObjectContextMenu ? (e) => onObjectContextMenu(e, obj) : undefined}
        style={{
          position: 'absolute',
          left: obj.x,
          top: obj.y,
          width:
            obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
              ? 'fit-content'
              : obj.width,
          minWidth:
            obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
              ? (Array.isArray(obj.paragraphs)
                  ? obj.paragraphs.some((p) =>
                      (p.runs || []).some((r) => Boolean(r.math) || (r.text || '').length > 0)
                    )
                  : Boolean((obj.content || '').length > 0))
                ? 24
                : 64
              : undefined,
          maxWidth:
            obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
              ? obj.widthMode === undefined && obj.autoWidth === undefined
                ? Math.max(TEXT_AUTO_MAX_WIDTH, obj.width || TEXT_AUTO_MAX_WIDTH)
                : TEXT_AUTO_MAX_WIDTH
              : undefined,
          // V1.11.15: Los cuadros de texto ajustan su altura libremente al contenido real (permite crecer y encoger)
          ...(obj.type === 'text'
            ? { minHeight: 28, height: 'auto' }
            : { height: obj.height }),
          opacity: appearance.opacity,
          transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
          transformOrigin: 'center center',
          zIndex: stackZIndex,
          pointerEvents: disablePointerEvents || isRefBg ? 'none' : 'auto',
        }}
        className="group"
      >
        {obj.type === 'stroke' && (
          <svg
            width="100%"
            height="100%"
            viewBox={`0 0 ${Math.max(1, obj.width)} ${Math.max(1, obj.height)}`}
            className="overflow-visible block"
            style={
              obj.isHighlighter
                ? { mixBlendMode: isDarkSurface ? 'screen' : 'multiply' }
                : undefined
            }
          >
            {/* OPT: 2.5 — Caché SVG por trazo */}
            <path
              d={getStrokeSvgPath(obj.points)}
              fill="none"
              stroke={resolveDisplayStrokeColor(appearance.strokeColor)}
              strokeWidth={appearance.strokeWidth}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray={
                appearance.strokeStyle === 'dashed'
                  ? `${appearance.strokeWidth * 2.5} ${appearance.strokeWidth * 2}`
                  : appearance.strokeStyle === 'dotted'
                  ? `1 ${appearance.strokeWidth * 2.2}`
                  : undefined
              }
            />
          </svg>
        )}

        {obj.type === 'shape' && renderShapeSvg(obj)}

        {obj.type === 'line' && renderLineSvg(obj)}

        {obj.type === 'dimension' && renderDimensionNode(obj)}

        {obj.type === 'text' && renderTextContent(obj)}

        {obj.type === 'table' && (() => {
          const rawRows = Array.isArray((obj as Partial<TableObject>)?.cells)
            ? (obj as Partial<TableObject>).cells!.length
            : 0;
          const resetKey = `${obj.rows ?? 0}x${obj.cols ?? 0}-${rawRows}-${isSelected ? '1' : '0'}`;
          const effectiveTableObj: TableObject = appearance.inheritsColor
            ? { ...obj, color: appearance.color, borderColor: appearance.strokeColor }
            : obj;
          return (
            <TableErrorBoundary
              objectId={obj.id}
              resetKey={resetKey}
              onRepair={(tid) => onRepairTableObject?.(tid)}
            >
              <TableNodeView
                obj={effectiveTableObj}
                isSelected={isSelected}
                locked={locked}
                zoom={tableZoom}
                isDarkSurface={isDarkSurface}
                spellcheckEnabled={spellcheckEnabled}
                defaultSpellcheckLang={defaultSpellcheckLang}
                activeEditingCell={activeTableCell}
                activeCellEditorRef={activeRichTextEditorRef}
                clearSelectionVersion={clearTableCellSelectionVersion}
                externalSelectedCells={externalTableSelectedCells}
                formatPainterActive={tableFormatPainterActive}
                canPasteCells={canPasteTableCells}
                resolveDisplayColor={resolveDisplayStrokeColor}
                onSelectObject={() => onSelectIds([obj.id])}
                onStartDragObject={(e) => onObjectPointerDown(e, obj, true)}
                onSetEditingCell={(cell) =>
                  onSetEditingTableCell?.(cell ? obj.id : null, cell)
                }
                onSelectedCellsChange={onTableSelectedCellsChange}
                onUpdateTable={(nextTable, recordHistory) =>
                  onUpdateObjects([obj.id], () => nextTable, recordHistory)
                }
                onCommitTableWithSnapshot={(snapshotBefore, nextTable) =>
                  onCommitTableWithSnapshot(obj.id, snapshotBefore, nextTable)
                }
                onDeleteTable={() => onDeleteObjects([obj.id])}
                onUndo={onUndo}
                onRedo={onRedo}
                onCutCells={onTableCutCells}
                onCopyCells={onTableCopyCells}
                onPasteCells={onTablePasteCells}
                onToggleFormatPainter={onToggleTableFormatPainter}
                onApplyFormatPainterToCells={onTableApplyFormatPainter}
                dockBarBottom={tableDockBarBottom}
                onRequestEquationEditor={
                  onRequestTextEquationEditor ? handleTableRequestEq : undefined
                }
                onActiveInlineEquationChange={
                  onActiveInlineTextEquationChange ? handleTableInlineEqChange : undefined
                }
                onSelectionSummaryChange={
                  onRichTextSelectionSummaryChange ? handleTableSummaryChange : undefined
                }
              />
            </TableErrorBoundary>
          );
        })()}

        {obj.type === 'sticky' && (
          <div
            className="w-full h-full rounded-md shadow-md border border-black/10 p-3 flex flex-col"
            style={{
              backgroundColor: obj.backgroundColor,
              color: appearance.textColor,
            }}
          >
            {isEditingText ? (
              <textarea
                ref={editingTextareaRef}
                value={typeof obj.content === 'string' ? obj.content : ''}
                onChange={(e) =>
                  onUpdateObjects(
                    [obj.id],
                    (o) => ({ ...(o as StickyObject), content: e.target.value }),
                    false
                  )
                }
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape') {
                    // V1.11.10-1: El guardado único ocurre al cerrar mediante onSetEditingTextId(null)
                    onSetEditingTextId(null);
                  }
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="w-full h-full p-0 m-0 border-0 resize-none bg-transparent outline-none select-text cursor-text leading-snug canvas-no-scrollbar"
                style={{ fontFamily: 'inherit', fontSize: `${obj.fontSize}px`, color: appearance.textColor }}
              />
            ) : (
              <div
                className="w-full h-full p-0 m-0 border-0 whitespace-pre-wrap break-words overflow-hidden leading-snug"
                style={{ fontFamily: 'inherit', fontSize: `${obj.fontSize}px` }}
              >
                {typeof obj.content === 'string' ? obj.content : ''}
              </div>
            )}
          </div>
        )}

        {obj.type === 'equation' && (
          <EquationNodeView
            ref={isEditingEquation ? equationEditorRef : undefined}
            obj={
              adaptStrokeColorsToCanvasBg && obj.backgroundColor === 'transparent'
                ? { ...obj, color: resolveDisplayStrokeColor(appearance.color) }
                : appearance.inheritsColor
                ? { ...obj, color: appearance.color }
                : obj
            }
            isEditing={isEditingEquation}
            isDragging={isDragging}
            inputRef={isEditingEquation ? equationInputRef : undefined}
            cursor={equationCursor}
            selection={isEditingEquation ? equationSelection : null}
            onCursorChange={onEquationCursorChange}
            onSelectionChange={isEditingEquation ? onEquationSelectionChange : undefined}
            onChangeLatex={(latex, recordHistory) =>
              onUpdateObjects(
                [obj.id],
                (o) => ({ ...(o as EquationObject), latex }),
                Boolean(recordHistory)
              )
            }
            onUpdateMeta={(patch, recordHistory) =>
              onUpdateObjects(
                [obj.id],
                (o) => ({ ...(o as EquationObject), ...patch }),
                Boolean(recordHistory)
              )
            }
            onAutoResize={
              disablePointerEvents
                ? undefined
                : (width, height) =>
                    onUpdateObjects(
                      [obj.id],
                      (o) => ({ ...(o as EquationObject), width, height }),
                      false
                    )
            }
            onFinishEditing={() => {
              // V1.11.10-1: El cierre confirma una sola acción de historial usando la instantánea previa en App
              onSetEditingEquationId(null);
            }}
            onOpenFullModal={() => onOpenEquationModal(obj)}
            // V1.11.8-7a: El tirador superior izquierdo inicia arrastre incluso en modo edición
            onGripPointerDown={(e) => onObjectPointerDown(e, obj, true)}
          />
        )}

        {obj.type === 'graph' && <GraphNodeView obj={obj} />}

        {obj.type === 'image' && (
          <img
            src={obj.src}
            alt={obj.name}
            draggable={false}
            className="w-full h-full object-contain select-none pointer-events-none"
          />
        )}

        {obj.type === 'document' && (
          <DocumentNodeView
            obj={obj}
            onUpdateDocument={(docId, patch) =>
              onUpdateObjects(
                [docId],
                (o) => ({ ...(o as DocumentObject), ...patch }),
                true
              )
            }
            onConvertToTable={onConvertDocumentToTable}
          />
        )}
      </div>
    );
  },
  (prev, next) => {
    if (!isOptEnabled('layeredRender')) return false;
    return (
      prev.obj === next.obj &&
      prev.isSelected === next.isSelected &&
      prev.isDragging === next.isDragging &&
      prev.locked === next.locked &&
      prev.disablePointerEvents === next.disablePointerEvents &&
      prev.isEditingText === next.isEditingText &&
      prev.isEditingEquation === next.isEditingEquation &&
      prev.isEditingDimension === next.isEditingDimension &&
      prev.activeTableCell === next.activeTableCell &&
      prev.equationCursor === next.equationCursor &&
      prev.equationSelection === next.equationSelection &&
      prev.dimOverrideDraft === next.dimOverrideDraft &&
      prev.tableZoom === next.tableZoom &&
      prev.tableDockBarBottom === next.tableDockBarBottom &&
      prev.cadConfigForDim === next.cadConfigForDim &&
      prev.layerColor === next.layerColor &&
      prev.stackZIndex === next.stackZIndex &&
      prev.appearance.color === next.appearance.color &&
      prev.appearance.strokeColor === next.appearance.strokeColor &&
      prev.appearance.textColor === next.appearance.textColor &&
      prev.appearance.strokeWidth === next.appearance.strokeWidth &&
      prev.appearance.strokeStyle === next.appearance.strokeStyle &&
      prev.appearance.opacity === next.appearance.opacity &&
      prev.appearance.inheritsColor === next.appearance.inheritsColor &&
      prev.appearance.inheritsStrokeStyle === next.appearance.inheritsStrokeStyle &&
      prev.appearance.inheritsStrokeWidth === next.appearance.inheritsStrokeWidth &&
      prev.appearance.inheritsOpacity === next.appearance.inheritsOpacity &&
      prev.isDarkSurface === next.isDarkSurface &&
      prev.boardBg === next.boardBg &&
      prev.adaptStrokeColorsToCanvasBg === next.adaptStrokeColorsToCanvasBg &&
      prev.spellcheckEnabled === next.spellcheckEnabled &&
      prev.defaultSpellcheckLang === next.defaultSpellcheckLang &&
      prev.onObjectPointerDown === next.onObjectPointerDown &&
      prev.onObjectDoubleClick === next.onObjectDoubleClick &&
      prev.onObjectContextMenu === next.onObjectContextMenu &&
      prev.onRequestTextEquationEditor === next.onRequestTextEquationEditor &&
      prev.onActiveInlineTextEquationChange === next.onActiveInlineTextEquationChange &&
      prev.onEquationSelectionChange === next.onEquationSelectionChange &&
      prev.onPushTextParagraphsSnapshot === next.onPushTextParagraphsSnapshot &&
      prev.onUpdateObjects === next.onUpdateObjects &&
      prev.equationEditorRef === next.equationEditorRef &&
      prev.onTextTightBoundsMeasured === next.onTextTightBoundsMeasured &&
      prev.clearTableCellSelectionVersion === next.clearTableCellSelectionVersion &&
      prev.externalTableSelectedCells === next.externalTableSelectedCells &&
      prev.tableFormatPainterActive === next.tableFormatPainterActive &&
      prev.canPasteTableCells === next.canPasteTableCells &&
      prev.onTableSelectedCellsChange === next.onTableSelectedCellsChange &&
      prev.onTableCutCells === next.onTableCutCells &&
      prev.onTableCopyCells === next.onTableCopyCells &&
      prev.onTablePasteCells === next.onTablePasteCells &&
      prev.onToggleTableFormatPainter === next.onToggleTableFormatPainter &&
      prev.onTableApplyFormatPainter === next.onTableApplyFormatPainter &&
      prev.onConvertDocumentToTable === next.onConvertDocumentToTable
    );
  }
);

CanvasObjectItem.displayName = 'CanvasObjectItem';

export interface StaticObjectsLayerProps {
  objects: CanvasObject[];
  selectedIdSet: Set<string>;
  draggingIdSet?: Set<string> | null;
  layerMap: Map<string, LayerEffectiveInfo>;
  defaultInk?: string;
  disablePointerEvents: boolean;
  editingTextId: string | null;
  editingEquationId: string | null;
  editingDimensionId?: string | null;
  editingTableId?: string | null;
  editingTableCell?: TableCellCoord | null;
  equationCursor: MathCursor;
  equationSelection?: MathSelectionRange | null;
  dimOverrideDraft: string;
  zoom: number;
  shouldClipToFrame: boolean;
  pageFrameY: number | null;
  cadConfig: CadDraftingConfig;
  isDarkSurface: boolean;
  boardBg: string;
  adaptStrokeColorsToCanvasBg: boolean;
  spellcheckEnabled: boolean;
  defaultSpellcheckLang: SpellcheckLanguage;
  editingTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  equationInputRef: React.RefObject<HTMLInputElement | null>;
  equationEditorRef?: React.RefObject<EquationNodeEditorHandle | null>;
  activeRichTextEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  onTextTightBoundsMeasured?: () => void;
  onSyncTextHeight?: (id: string, height: number) => void;
  onObjectPointerDown: (
    e: React.PointerEvent,
    obj: CanvasObject,
    forceDragEvenIfEditing?: boolean
  ) => void;
  onObjectDoubleClick: (e: React.MouseEvent, obj: CanvasObject, locked: boolean) => void;
  onObjectContextMenu?: (e: React.MouseEvent, obj: CanvasObject) => void;
  onUpdateObjects: (
    ids: string[],
    updater: (obj: CanvasObject) => CanvasObject,
    recordHistory?: boolean
  ) => void;
  onSelectIds: (ids: string[]) => void;
  onDeleteObjects: (ids: string[]) => void;
  onSetEditingTextId: (id: string | null) => void;
  onSetEditingEquationId: (id: string | null) => void;
  onSetEditingDimensionId?: (id: string | null) => void;
  onSetEditingTableCell?: (tableId: string | null, cell: TableCellCoord | null) => void;
  onEquationCursorChange: (cursor: MathCursor) => void;
  onEquationSelectionChange?: (selection: MathSelectionRange | null) => void;
  onOpenEquationModal: (obj: EquationObject) => void;
  onRequestTextEquationEditor?: (objId: string, req: InlineEquationRequest) => void;
  onActiveInlineTextEquationChange?: (
    objId: string,
    session: ActiveInlineEquationSession | null
  ) => void;
  onRichTextSelectionSummaryChange?: (summary: SelectionStyleSummary | null) => void;
  onPushTextParagraphsSnapshot?: (
    objId: string,
    snapshotParagraphs: TextObject['paragraphs']
  ) => void;
  onRepairTextBox: (id: string) => void;
  onRepairTableObject?: (id: string) => void;
  onCommitTableWithSnapshot: (
    objId: string,
    snapshotBefore: TableObject,
    nextTable: TableObject
  ) => void;
  clearTableCellSelectionVersion?: number;
  externalTableSelectedCells?: { tableId: string; cells: TableCellCoord[]; version: number } | null;
  tableFormatPainterActive?: boolean;
  canPasteTableCells?: boolean;
  onTableSelectedCellsChange?: (tableId: string, cells: TableCellCoord[]) => void;
  onTableCutCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onTableCopyCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onTablePasteCells?: (tableId: string, target: TableCellCoord) => void;
  onToggleTableFormatPainter?: () => void;
  onTableApplyFormatPainter?: (tableId: string, cells: TableCellCoord[]) => void;
  onConvertDocumentToTable?: (docId: string) => void;
  onDimOverrideDraftChange: (val: string) => void;
  onUndo?: () => void;
  onRedo?: () => void;
}

// OPT: 1.5 & 2.2 — Capa de contenido estático separada de borradores y guías interactivas
export const StaticObjectsLayer = React.memo<StaticObjectsLayerProps>(
  ({
    objects,
    selectedIdSet,
    draggingIdSet = null,
    layerMap,
    defaultInk,
    disablePointerEvents,
    editingTextId,
    editingEquationId,
    editingDimensionId,
    editingTableId,
    editingTableCell,
    equationCursor,
    equationSelection = null,
    dimOverrideDraft,
    zoom,
    shouldClipToFrame,
    pageFrameY,
    cadConfig,
    isDarkSurface,
    boardBg,
    adaptStrokeColorsToCanvasBg,
    spellcheckEnabled,
    defaultSpellcheckLang,
    editingTextareaRef,
    equationInputRef,
    equationEditorRef,
    activeRichTextEditorRef,
    onTextTightBoundsMeasured,
    onSyncTextHeight,
    onObjectPointerDown,
    onObjectDoubleClick,
    onObjectContextMenu,
    onUpdateObjects,
    onSelectIds,
    onDeleteObjects,
    onSetEditingTextId,
    onSetEditingEquationId,
    onSetEditingDimensionId,
    onSetEditingTableCell,
    onEquationCursorChange,
    onEquationSelectionChange,
    onOpenEquationModal,
    onRequestTextEquationEditor,
    onActiveInlineTextEquationChange,
    onRichTextSelectionSummaryChange,
    onPushTextParagraphsSnapshot,
    onRepairTextBox,
    onRepairTableObject,
    onCommitTableWithSnapshot,
    clearTableCellSelectionVersion = 0,
    externalTableSelectedCells = null,
    tableFormatPainterActive = false,
    canPasteTableCells = false,
    onTableSelectedCellsChange,
    onTableCutCells,
    onTableCopyCells,
    onTablePasteCells,
    onToggleTableFormatPainter,
    onTableApplyFormatPainter,
    onConvertDocumentToTable,
    onDimOverrideDraftChange,
    onUndo,
    onRedo,
  }) => {
    const zoomRef = React.useRef(zoom);
    zoomRef.current = zoom;
    const resolvedDefaultInk = defaultInk || (isDarkSurface ? '#f1f5f9' : '#0f172a');
    return (
      <>
        {objects.map((obj) => {
          const isSelected = selectedIdSet.has(obj.id);
          const isDragging = Boolean(draggingIdSet?.has(obj.id));
          const layerInfo = layerMap.get(obj.layerId);
          const locked = isObjectEffectivelyLocked(obj, layerMap);
          const appearance = resolveObjectEffectiveAppearance(obj, layerMap, resolvedDefaultInk);
          const effectiveLayerColor = layerInfo
            ? resolveLayerDisplayColor(layerInfo.layer, resolvedDefaultInk)
            : undefined;
          const stackZIndex = (layerInfo?.orderIndex ?? 0) * 1000000 + obj.zIndex;
          const isEq = editingEquationId === obj.id;
          const isDim = editingDimensionId === obj.id;
          const isTblEditing = editingTableId === obj.id ? editingTableCell ?? null : null;

          return (
            <CanvasObjectItem
              key={obj.id}
              obj={obj}
              isSelected={isSelected}
              isDragging={isDragging}
              locked={locked}
              disablePointerEvents={disablePointerEvents}
              isEditingText={editingTextId === obj.id}
              isEditingEquation={isEq}
              isEditingDimension={isDim}
              activeTableCell={isTblEditing}
              equationCursor={isEq ? equationCursor : DEFAULT_EQ_CURSOR}
              equationSelection={isEq ? equationSelection : null}
              dimOverrideDraft={isDim ? dimOverrideDraft : ''}
              tableZoom={obj.type === 'table' ? zoom : 1}
              tableDockBarBottom={
                obj.type === 'table' &&
                Boolean(shouldClipToFrame && pageFrameY !== null && obj.y < pageFrameY + 52)
              }
              cadConfigForDim={obj.type === 'dimension' ? cadConfig : DEFAULT_CAD_CONFIG}
              layerColor={obj.type === 'shape' ? effectiveLayerColor : undefined}
              appearance={appearance}
              stackZIndex={stackZIndex}
              isDarkSurface={isDarkSurface}
              boardBg={boardBg}
              adaptStrokeColorsToCanvasBg={adaptStrokeColorsToCanvasBg}
              spellcheckEnabled={spellcheckEnabled}
              defaultSpellcheckLang={defaultSpellcheckLang}
              editingTextareaRef={editingTextareaRef}
              equationInputRef={equationInputRef}
              equationEditorRef={isEq ? equationEditorRef : undefined}
              activeRichTextEditorRef={activeRichTextEditorRef}
              measureZoomRef={obj.type === 'text' ? zoomRef : undefined}
              onTextTightBoundsMeasured={
                obj.type === 'text' ? onTextTightBoundsMeasured : undefined
              }
              onSyncTextHeight={obj.type === 'text' ? onSyncTextHeight : undefined}
              onObjectPointerDown={onObjectPointerDown}
              onObjectDoubleClick={onObjectDoubleClick}
              onObjectContextMenu={onObjectContextMenu}
              onUpdateObjects={onUpdateObjects}
              onSelectIds={onSelectIds}
              onDeleteObjects={onDeleteObjects}
              onSetEditingTextId={onSetEditingTextId}
              onSetEditingEquationId={onSetEditingEquationId}
              onSetEditingDimensionId={onSetEditingDimensionId}
              onSetEditingTableCell={onSetEditingTableCell}
              onEquationCursorChange={onEquationCursorChange}
              onEquationSelectionChange={onEquationSelectionChange}
              onOpenEquationModal={onOpenEquationModal}
              onRequestTextEquationEditor={onRequestTextEquationEditor}
              onActiveInlineTextEquationChange={onActiveInlineTextEquationChange}
              onRichTextSelectionSummaryChange={onRichTextSelectionSummaryChange}
              onPushTextParagraphsSnapshot={onPushTextParagraphsSnapshot}
              onRepairTextBox={onRepairTextBox}
              onRepairTableObject={onRepairTableObject}
              onCommitTableWithSnapshot={onCommitTableWithSnapshot}
              clearTableCellSelectionVersion={isSelected ? clearTableCellSelectionVersion : 0}
              externalTableSelectedCells={
                externalTableSelectedCells && externalTableSelectedCells.tableId === obj.id
                  ? externalTableSelectedCells
                  : null
              }
              tableFormatPainterActive={isSelected ? tableFormatPainterActive : false}
              canPasteTableCells={canPasteTableCells}
              onTableSelectedCellsChange={onTableSelectedCellsChange}
              onTableCutCells={onTableCutCells}
              onTableCopyCells={onTableCopyCells}
              onTablePasteCells={onTablePasteCells}
              onToggleTableFormatPainter={onToggleTableFormatPainter}
              onTableApplyFormatPainter={onTableApplyFormatPainter}
              onConvertDocumentToTable={obj.type === 'document' ? onConvertDocumentToTable : undefined}
              onDimOverrideDraftChange={onDimOverrideDraftChange}
              onUndo={onUndo}
              onRedo={onRedo}
            />
          );
        })}
      </>
    );
  }
);

StaticObjectsLayer.displayName = 'StaticObjectsLayer';

export { getInitialEditCursor };
