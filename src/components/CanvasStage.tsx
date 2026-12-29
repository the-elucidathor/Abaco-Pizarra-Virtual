import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Copy, FlipHorizontal2, FlipVertical2, Plus, Trash2 } from 'lucide-react';
import type {
  Board,
  CanvasBackgroundColorMode,
  CanvasObject,
  CustomThemeColors,
  DimensionObject,
  DocumentObject,
  EquationObject,
  GraphObject,
  LineObject,
  Point2D,
  ShapeObject,
  SpellcheckLanguage,
  StickyObject,
  StrokeObject,
  TableObject,
  TextObject,
  ThemePreset,
  ToolId,
  ToolOptions,
} from '../types/whiteboard';
import { clamp, snapValue, uid } from '../utils/id';
import { EquationNodeView, type EquationNodeEditorHandle } from './nodes/EquationNodeView';
import { GraphNodeView } from './nodes/GraphNodeView';
import { DocumentNodeView } from './nodes/DocumentNodeView';
import { TableErrorBoundary, TableNodeView } from './nodes/TableNodeView';
import {
  estimateTableRowMinHeights,
  normalizarTabla,
  scaleTableFromInitial,
  type TableCellCoord,
} from '../utils/tableUtils';
import { is3DSolidShape, renderShapeSvgElement } from '../utils/shapeRenderer';
import {
  type MathCursor,
  type MathSelectionRange,
  getInitialEditCursor,
} from '../utils/latexEditorEngine';
import {
  type Solid3DHandleMeta,
  buildLineObjectFromWorldEndpoints,
  buildPolylineShapeFromWorldPoints,
  buildShapeObjectFromWorldPolygon,
  getArcGeometryWorld,
  getShapeEditableGeometry,
  localToWorld,
  solveArcCurvatureFromEndpoints,
  worldToLocal,
} from '../utils/geometryCad';
import {
  type CadCutExtendPreview,
  buildWorldArcSvgPath,
  computeCadExtendAtPoint,
  computeCadTrimAtPoint,
} from '../utils/cad/cadCutExtend';
import {
  buildPolygonWithHolesSvgPath,
  DEFAULT_FILL_CONFIG,
  normalizeFillConfig,
  resolveShapeLayerColor,
} from '../utils/fillUtils';
import {
  type DetectedPlanarFace,
  buildFillShapeFromFace,
  detectClosedRegionAtPoint,
  detectClosedRegionsFromSelection,
} from '../utils/cad/cadRegionFill';
import {
  buildEffectiveLayerMap,
  getEffectiveToolByLayer,
  getLayerStackComparator,
  isObjectEffectivelyLocked,
  isObjectLayerVisible,
  resolveLayerDisplayColor,
  resolveLayerOpacity,
  resolveLayerStrokeStyle,
  resolveLayerStrokeWidth,
} from '../utils/layerUtils';
import {
  type ActiveInlineEquationSession,
  type InlineEquationRequest,
  RichTextEditor,
  type RichTextEditorHandle,
  RichTextViewer,
  TEXT_AUTO_MAX_WIDTH,
} from './RichTextEditor';
import { TextObjectErrorBoundary } from './TextObjectErrorBoundary';
import {
  type SelectionStyleSummary,
  applyListStyleToAllParagraphs,
  createParagraphsFromPlainText,
  getDefaultRunStyle,
  normalizarContenidoTexto,
  normalizeTextAlign,
  repairCorruptedTextObject,
  resolveTextWidthMode,
  syncTextObjectFromParagraphs,
} from '../utils/richText';
import { getRememberedTextLang } from '../utils/spellcheck/personalDictionary';
import {
  type CanvasCursorKind,
  getContrastCanvasCursor,
  getThemeCursorPalette,
} from '../utils/canvasCursor';
import {
  MAX_SHEETS_PER_BOARD,
  clampFixedBoardViewportPan,
  computePageFrameGeometry,
  findClosestSheetIndexForWorldY,
  findSheetIndexForObject,
  getBoardSizeSummary,
  getSheetY,
  isFixedSizeBoard,
  normalizarAjustesHoja,
  normalizarHojas,
  normalizeWheelDelta,
  pxToMm,
} from '../utils/boardSizes';
import {
  adaptStrokeColorForCanvasBg,
  getEffectiveBoardColors,
  getFrameBorderStroke,
} from '../utils/themePalette';
import {
  type CadCommandId,
  type CadDraftingConfig,
  type CadResolvedCursor,
  type CadSessionState,
  type PathArraySessionOptions,
  FEATURE_TRACKING_ENABLED,
} from '../types/cad';
import {
  type HerramientaResolucionPunto,
  type SnapHysteresisState,
  findNearestSegmentToPoint,
  findObjectNearWorldPoint,
  resolverPunto,
} from '../utils/cad/cadSnap';
import {
  type TrackingSessionState,
  clearTrackingSessionState,
  createTrackingSessionState,
} from '../utils/cad/cadTracking';
import {
  type SelfSnapGeometry,
  hasOtherObjectEndpointNearPoint,
  queryObjectsInWorldBox,
} from '../utils/cad/cadSpatialIndex';
import { cadDistToWorldDist } from '../utils/cad/cadCoords';
import {
  applyDimensionManualOffsetDrag,
  getDimensionLineOffset,
  getDimensionOffsetHandleCursor,
  getDimensionOffsetHandleWorld,
  resolveLinearAxisMode,
  withDimensionTextOffsetX,
} from '../utils/cad/cadDimensions';
import {
  getDefaultCapsForLineKind,
  renderEndpointCapSvg,
  resolveLineEndpointCaps,
  resolveLineStrokeDash,
  syncLineKindAndStrokeStyle,
  trimPolylineEndpointsForCaps,
  trimSegmentEndpointsForCaps,
} from '../utils/lineCaps';
import { DimensionSvgContent } from '../utils/cad/cadDimensionsSvg';
import { expandSelectionToGroups, getTopLevelGroupId } from '../utils/cad/cadGroups';
import {
  findTopTightHitObjectAtPoint,
  getCachedDimensionMetrics,
  getObjectTightCachedBounds,
  isPointOnObjectTightHitbox,
} from '../utils/cad/cadHitTest';
import {
  getObjectsWorldBoundingBox,
  getRotatedObjectWorldBounds,
  rotateCanvasObjectAroundPivot,
  scaleCanvasObjectInBox,
  type WorldBoxRect,
} from '../utils/cad/cadTransform';
import { getCadBasePoint } from '../utils/cad/cadSessionController';
import { CadDynamicHud, CadWorldOverlay } from './CadCanvasOverlay';
import {
  type CanvasContextActions,
  CanvasContextMenu,
} from './CanvasContextMenu';
import { InfiniteBoardBgLayer, StaticObjectsLayer } from './CanvasStageLayers';
import { DimensionInlineEditor } from './nodes/DimensionInlineEditor';
import { safeRunOpt } from '../utils/optFlags';
import { isPerfMonitorEnabled, recordPerfAction, setPerfCounts } from '../utils/perfMonitor';
import { filterVisibleObjectsInViewport } from '../utils/viewportCulling';
import { captureBoardHistorySnapshot } from '../utils/historySnapshot';
// V1.11.10-2 / V1.11.10-4: Caché de límites ajustados de texto y marcadores rápidos
import { getCachedTextTightLocalBox } from '../utils/textTightBoundsCache';
import { type QuickMarkerKind, getQuickMarkerLabel } from '../utils/quickMarkers';

// V1.11.11: Envolvente mundial que respeta los límites ajustados (tight bounds) de textos transparentes para guías y selección grupal
function getTightAwareObjectWorldBounds(obj: CanvasObject): WorldBoxRect {
  if (
    obj.type === 'text' &&
    (!obj.backgroundColor || obj.backgroundColor === 'transparent')
  ) {
    const tight = getCachedTextTightLocalBox(obj);
    if (tight) {
      const rot = obj.rotation || 0;
      if (Math.abs(rot % 360) < 1e-5) {
        return {
          x: obj.x + tight.x,
          y: obj.y + tight.y,
          width: Math.max(1, tight.width),
          height: Math.max(1, tight.height),
        };
      }
      const corners = [
        localToWorld({ x: tight.x, y: tight.y }, obj),
        localToWorld({ x: tight.x + tight.width, y: tight.y }, obj),
        localToWorld({ x: tight.x + tight.width, y: tight.y + tight.height }, obj),
        localToWorld({ x: tight.x, y: tight.y + tight.height }, obj),
      ];
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const c of corners) {
        if (c.x < minX) minX = c.x;
        if (c.y < minY) minY = c.y;
        if (c.x > maxX) maxX = c.x;
        if (c.y > maxY) maxY = c.y;
      }
      return {
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
      };
    }
  }
  return getRotatedObjectWorldBounds(obj);
}

function getTightAwareObjectsWorldBoundingBox(objects: CanvasObject[]): WorldBoxRect | null {
  if (objects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const obj of objects) {
    const b = getTightAwareObjectWorldBounds(obj);
    if (b.x < minX) minX = b.x;
    if (b.y < minY) minY = b.y;
    if (b.x + b.width > maxX) maxX = b.x + b.width;
    if (b.y + b.height > maxY) maxY = b.y + b.height;
  }
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

// Comprueba si un elemento editable (cuadro de texto, nota o celda) tiene contenido realmente desplazable
function isEditableWithScrollableContent(el: Element): boolean {
  try {
    // Las celdas de tabla no deben secuestrar la rueda del lienzo al salir parcial o totalmente del viewport
    if (el.closest('[data-table-cell]')) return false;
    const editableHost = el.closest('[contenteditable="true"], textarea');
    if (!editableHost) return false;
    let cur: Element | null = el;
    while (cur && cur !== document.body) {
      if (cur instanceof HTMLElement) {
        const style = window.getComputedStyle(cur);
        const overflowY = style.overflowY;
        const overflowX = style.overflowX;
        const canY =
          cur.tagName === 'TEXTAREA' || overflowY === 'auto' || overflowY === 'scroll';
        const canX = overflowX === 'auto' || overflowX === 'scroll';
        if (
          (canY && cur.scrollHeight > cur.clientHeight + 1) ||
          (canX && cur.scrollWidth > cur.clientWidth + 1)
        ) {
          return true;
        }
      }
      if (cur === editableHost || cur.hasAttribute('data-canvas-obj-id')) break;
      cur = cur.parentElement;
    }
    return false;
  } catch {
    return false;
  }
}

// Determina si el evento de rueda proviene de una zona desplazable interna (p. ej. PDF/DOCX/XLSX/TXT o listas) sin Ctrl/Cmd
export function shouldIgnoreCanvasWheel(
  target: EventTarget | null,
  ctrlKey: boolean,
  metaKey: boolean
): boolean {
  // Ctrl+rueda y pellizco de touchpad (ctrlKey=true) siempre hacen zoom del lienzo
  if (ctrlKey || metaKey) return false;
  if (!target) return false;
  const el =
    typeof Element !== 'undefined' && target instanceof Element
      ? target
      : (target as { parentElement?: Element | null })?.parentElement ?? null;
  if (!el || typeof el.closest !== 'function') return false;
  if (el.closest('[role="dialog"], [aria-modal="true"]')) return true;
  if (el.closest('[data-scrollable-content]')) return true;
  if (isEditableWithScrollableContent(el)) return true;
  return false;
}

interface CanvasStageProps {
  board: Board;
  theme: ThemePreset;
  // V1.11.8-14: Colores personalizados del usuario para el tema 'custom'
  customThemeColors?: CustomThemeColors;
  canvasBgMode: CanvasBackgroundColorMode;
  canvasBgCustomColor: string;
  adaptStrokeColorsToCanvasBg: boolean;
  cursorSize: number;
  cursorColor: string;
  activeTool: ToolId;
  toolOptions: ToolOptions;
  selectedIds: string[];
  editingTextId: string | null;
  editingEquationId: string | null;
  editingDimensionId?: string | null;
  editingTableId?: string | null;
  editingTableCell?: TableCellCoord | null;
  pendingTableSize?: { rows: number; cols: number } | null;
  // V1.11.10-4: Marcador rápido pendiente de colocación con un clic
  pendingMarkerKind?: QuickMarkerKind | null;
  equationInputRef: React.RefObject<HTMLInputElement | null>;
  // V1.11.10-1: Controlador imperativo del editor de ecuación activo
  equationEditorRef?: React.RefObject<EquationNodeEditorHandle | null>;
  equationCursor: MathCursor;
  // V1.11.8-7d: Rango de subselección en editor de ecuaciones
  equationSelection?: MathSelectionRange | null;
  areaExportMode: boolean;
  arrayPickMode?:
    | 'polar-center'
    | 'path-object'
    | 'path-base-point'
    | 'path-draw-line'
    | 'select-objects'
    | null;
  livePathArrayDraft?: PathArraySessionOptions | null;
  pressureSensitivity: boolean;
  stageRef: React.RefObject<HTMLDivElement | null>;
  onSelectIds: (ids: string[]) => void;
  onSetEditingTextId: (id: string | null) => void;
  onSetEditingEquationId: (id: string | null) => void;
  onSetEditingDimensionId?: (id: string | null) => void;
  onSetEditingTableCell?: (tableId: string | null, cell: TableCellCoord | null) => void;
  onPlacePendingTable?: (worldPt: Point2D) => void;
  onCancelPendingTable?: () => void;
  onPlacePendingMarker?: (worldPt: Point2D) => void;
  onCancelPendingMarker?: () => void;
  onEquationCursorChange: (cursor: MathCursor) => void;
  onEquationSelectionChange?: (selection: MathSelectionRange | null) => void;
  onOpenEquationModal: (obj: EquationObject) => void;
  onCompleteAreaExport: (rect: { x: number; y: number; width: number; height: number }) => void;
  onCancelAreaExport: () => void;
  onUpdateViewport: (viewport: Board['viewport']) => void;
  onAddObject: (obj: CanvasObject) => void;
  onUpdateObjects: (
    ids: string[],
    updater: (obj: CanvasObject) => CanvasObject,
    recordHistory?: boolean
  ) => void;
  onDeleteObjects: (ids: string[]) => void;
  onStartEraserPass: () => void;
  onEraserSweep: (prevWorld: Point2D, currWorld: Point2D, radiusWorld: number) => void;
  onEndEraserPass: () => void;
  onApplyCutChanges: (deleteIds: string[], addObjects: CanvasObject[]) => void;
  onStartCutPass?: () => void;
  onCutSweepStep?: (
    prevWorld: Point2D,
    currWorld: Point2D,
    hitTolerance: number,
    extendBoundaries: boolean
  ) => void;
  onEndCutPass?: () => void;
  onUpdateToolOptions?: (patch: Partial<ToolOptions>) => void;
  onApplySelectionFill?: () => void;
  onFillOpenNoticeChange?: (open: boolean) => void;
  onCursorMove: (worldPos: Point2D) => void;
  onCanvasPointerActivity?: (overCanvas: boolean) => void;
  onDoubleClickGraph: (obj: GraphObject) => void;
  onDropFiles: (files: FileList, worldX: number, worldY: number) => void;
  onDropCustomBlock?: (blockId: string, worldX: number, worldY: number) => void;
  onSwitchToSelect: () => void;
  cadConfig: CadDraftingConfig;
  cadSession: CadSessionState;
  onCadPickPoint: (worldPt: Point2D, pickedObjectId?: string | null) => void;
  onArrayPickCanvas?: (worldPt: Point2D, pickedObjectId: string | null) => void;
  onCompleteArrayDrawPathLine?: (p1: Point2D, p2: Point2D) => void;
  onFinishArraySelectObjects?: () => void;
  onCadQuickStart: (cmd: CadCommandId, firstPoint: Point2D) => void;
  onCadFinishSession: (closePolyline: boolean) => void;
  onCadCancelSession: () => void;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  bottomBarsCollapsed: boolean;
  autoTransparentPanels: boolean;
  cleanWorkMode: boolean;
  contextActions: CanvasContextActions;
  onPointerStageMove?: (stagePos: Point2D | null) => void;
  renderQuickCommandHud?: (stageSize: { width: number; height: number }) => React.ReactNode;
  activeRichTextEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  onRichTextSelectionSummaryChange?: (summary: SelectionStyleSummary | null) => void;
  onPushTextParagraphsSnapshot?: (
    objId: string,
    snapshotParagraphs: TextObject['paragraphs']
  ) => void;
  onRepairTextObject?: (id: string) => void;
  onRepairTableObject?: (id: string) => void;
  onPushHistorySnapshot?: (snapshotObjects: CanvasObject[]) => void;
  onRequestTextEquationEditor?: (objId: string, req: InlineEquationRequest) => void;
  onActiveInlineTextEquationChange?: (
    objId: string,
    session: ActiveInlineEquationSession | null
  ) => void;
  spellcheckEnabled?: boolean;
  defaultSpellcheckLang?: SpellcheckLanguage;
  onUndo?: () => void;
  onRedo?: () => void;
  onResolvedCursorChange?: (cursor: CadResolvedCursor | null) => void;
  onTrackingError?: (err: unknown) => void;
  onInteractionActiveChange?: (active: boolean) => void; // OPT: 1.2
  onAddSheetAfter?: (sheetIndex: number) => void;
  onDuplicateSheet?: (sheetIndex: number) => void;
  onRequestDeleteSheet?: (sheetIndex: number) => void;
  onActiveSheetChange?: (sheetIndex: number) => void;
  wheelScrollSheets?: boolean;
  hasOpenModal?: boolean;
  onFirstFixedSheetWheel?: () => void;
  // V1.11.8-9 / V1.11.8-1: Coordenada de puntero por ref para pegado en cursor y pegado en menú contextual
  onCursorWorldChange?: (worldPos: Point2D | null) => void;
  onCanvasClickWorldPos?: (worldPos: Point2D) => void;
  onContextMenuWorldPos?: (worldPos: Point2D | null) => void;
  canPaste?: boolean;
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
  // V1.11.10-12: Convierte la hoja activa de un documento XLSX en una tabla editable
  onConvertDocumentToTable?: (docId: string) => void;
}

type HandleDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

interface InteractionState {
  mode:
    | 'none'
    | 'pan'
    | 'pen'
    | 'eraser'
    | 'drag-objects'
    | 'resize'
    | 'rotate'
    | 'group-resize'
    | 'group-rotate'
    | 'marquee'
    | 'draw-shape'
    | 'draw-line'
    | 'draw-text'
    | 'drag-vertex'
    | 'drag-arc-sagitta'
    | 'drag-line-point'
    | 'drag-dimension-offset'
    | 'drag-dimension-text'
    | 'draw-cut';
  startClient: Point2D;
  startWorld: Point2D;
  startViewport: Board['viewport'];
  initialObjects?: Record<
    string,
    {
      x: number;
      y: number;
      width: number;
      height: number;
      rotation: number;
      customVertices?: Point2D[];
      customPoints?: Point2D[];
      startPoint?: Point2D;
      endPoint?: Point2D;
      controlPoint?: Point2D;
      p1?: Point2D;
      p2?: Point2D;
      p3?: Point2D;
      offsetPt?: Point2D;
      dimAnchoredExternal?: boolean;
      initialDimension?: DimensionObject;
      dimLockLinearAxis?: 'horizontal' | 'vertical' | 'aligned';
      dimInitHandle?: Point2D;
      isShape?: boolean;
      flipX?: boolean;
      flipY?: boolean;
      tableColWidths?: number[];
      tableRowHeights?: number[];
      tableMinRowHeights?: number[];
      fontSize?: number;
    }
  >;
  groupBox?: WorldBoxRect;
  groupFullObjects?: Record<string, CanvasObject>;
  groupPivot?: Point2D;
  groupDeltaDeg?: number;
  handleDir?: HandleDir;
  targetId?: string;
  draftPoints?: Point2D[];
  currentWorld?: Point2D;
  erasedAny?: boolean;
  shiftKey?: boolean;
  vertexIndex?: number;
  initialWorldVertices?: Point2D[];
  vertexMode?: 'polygon' | 'polyline' | 'curve' | 'ellipse-cardinal' | 'solid-3d';
  solidHandle?: Solid3DHandleMeta;
  arcEndpoints?: { start: Point2D; end: Point2D; fallbackSign: 1 | -1 };
  linePointRole?: 'start' | 'end' | 'control';
  initialLinePoints?: { start: Point2D; end: Point2D; control?: Point2D };
  initialDimension?: DimensionObject;
  dimLockLinearAxis?: 'horizontal' | 'vertical' | 'aligned';
}

function buildSmoothSvgPath(points: Point2D[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)} L ${(points[0].x + 0.5).toFixed(1)} ${points[0].y.toFixed(1)}`;
  }
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    d += ` Q ${points[i].x.toFixed(1)} ${points[i].y.toFixed(1)} ${midX.toFixed(1)} ${midY.toFixed(1)}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export const CanvasStage: React.FC<CanvasStageProps> = ({
  board,
  theme,
  customThemeColors,
  canvasBgMode,
  canvasBgCustomColor,
  adaptStrokeColorsToCanvasBg,
  cursorSize,
  cursorColor,
  activeTool,
  toolOptions,
  selectedIds,
  editingTextId,
  editingEquationId,
  editingDimensionId,
  editingTableId,
  editingTableCell,
  pendingTableSize,
  pendingMarkerKind = null,
  equationInputRef,
  equationEditorRef,
  equationCursor,
  equationSelection = null,
  areaExportMode,
  arrayPickMode,
  livePathArrayDraft = null,
  pressureSensitivity,
  stageRef,
  onSelectIds,
  onSetEditingTextId,
  onSetEditingEquationId,
  onSetEditingDimensionId,
  onSetEditingTableCell,
  onPlacePendingTable,
  onCancelPendingTable,
  onPlacePendingMarker,
  onCancelPendingMarker,
  onEquationCursorChange,
  onEquationSelectionChange,
  onOpenEquationModal,
  onCompleteAreaExport,
  onCancelAreaExport,
  onUpdateViewport,
  onAddObject,
  onUpdateObjects,
  onDeleteObjects,
  onStartEraserPass,
  onEraserSweep,
  onEndEraserPass,
  onApplyCutChanges,
  onStartCutPass,
  onCutSweepStep,
  onEndCutPass,
  onUpdateToolOptions,
  onCursorMove,
  onCanvasPointerActivity,
  onDoubleClickGraph,
  onDropFiles,
  onDropCustomBlock,
  onSwitchToSelect,
  cadConfig,
  cadSession,
  onCadPickPoint,
  onArrayPickCanvas,
  onCompleteArrayDrawPathLine,
  onFinishArraySelectObjects,
  onCadQuickStart,
  onCadFinishSession,
  onCadCancelSession,
  leftCollapsed,
  rightCollapsed,
  bottomBarsCollapsed,
  autoTransparentPanels,
  cleanWorkMode,
  contextActions,
  onPointerStageMove,
  renderQuickCommandHud,
  activeRichTextEditorRef,
  onRichTextSelectionSummaryChange,
  onPushTextParagraphsSnapshot,
  onRepairTextObject,
  onRepairTableObject,
  onPushHistorySnapshot,
  onRequestTextEquationEditor,
  onActiveInlineTextEquationChange,
  spellcheckEnabled = true,
  defaultSpellcheckLang = 'es',
  onUndo,
  onRedo,
  onResolvedCursorChange,
  onTrackingError,
  onInteractionActiveChange,
  onAddSheetAfter,
  onDuplicateSheet,
  onRequestDeleteSheet,
  onActiveSheetChange,
  wheelScrollSheets = true,
  hasOpenModal = false,
  onFirstFixedSheetWheel,
  onCursorWorldChange,
  onCanvasClickWorldPos,
  onContextMenuWorldPos,
  canPaste = false,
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
  onApplySelectionFill,
  onFillOpenNoticeChange,
}) => {
  const [interaction, setInteraction] = useState<InteractionState>({
    mode: 'none',
    startClient: { x: 0, y: 0 },
    startWorld: { x: 0, y: 0 },
    startViewport: board.viewport,
  });
  const [spacePressed, setSpacePressed] = useState(false);
  const [eraserCursor, setEraserCursor] = useState<Point2D | null>(null);
  const [trimPreview, setTrimPreview] = useState<CadCutExtendPreview | null>(null);
  const [cutShiftHeld, setCutShiftHeld] = useState(false);
  const [fillPreview, setFillPreview] = useState<{
    face: DetectedPlanarFace | null;
    status: 'closed' | 'open';
    worldPt: Point2D;
  } | null>(null);
  const [fillOpenClickNotice, setFillOpenClickNotice] = useState(false);
  const fillNoticeTimerRef = useRef<number | null>(null);
  const [arrayDrawPathStart, setArrayDrawPathStart] = useState<Point2D | null>(null);
  useEffect(() => {
    if (arrayPickMode !== 'path-draw-line') {
      setArrayDrawPathStart(null);
    }
  }, [arrayPickMode]);
  const [liveCadCursor, setLiveCadCursor] = useState<CadResolvedCursor | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isBlockDragOver, setIsBlockDragOver] = useState(false);
  const [dimOverrideDraft, setDimOverrideDraft] = useState('');
  const [elementMenuAnchor, setElementMenuAnchor] = useState<{ x: number; y: number } | null>(null);
  const [boardContextAnchor, setBoardContextAnchor] = useState<{ x: number; y: number } | null>(null);
  const [areaDrag, setAreaDrag] = useState<{
    startClient: Point2D;
    currentClient: Point2D;
  } | null>(null);

  const [stageSize, setStageSize] = useState({ width: 1200, height: 800 });
  // V1.11.10-2: Revisión para refrescar marcos de selección cuando cambia la medición ceñida en caché de un TextObject
  const [, setTextTightVersion] = useState(0);
  const handleTextTightBoundsMeasured = useCallback(() => {
    setTextTightVersion((v) => v + 1);
  }, []);
  // V1.11.15: Sincroniza la altura persistida del TextObject con su altura real de contenido fuera de edición
  const onUpdateObjectsRef = useRef(onUpdateObjects);
  onUpdateObjectsRef.current = onUpdateObjects;
  const stableSyncTextHeight = useCallback((id: string, nextHeight: number) => {
    const safeH = Math.max(28, Math.ceil(nextHeight));
    onUpdateObjectsRef.current(
      [id],
      (o) =>
        o.type === 'text' && Math.abs((Number.isFinite(o.height) ? o.height : 0) - safeH) > 1
          ? { ...o, height: safeH }
          : o,
      false
    );
  }, []);
  const hasInlineEditorOpen = Boolean(
    editingTextId || editingEquationId || editingDimensionId || (editingTableId && editingTableCell)
  );
  const capturedPointerRef = useRef<{ target: Element; pointerId: number } | null>(null);
  const captureStagePointer = useCallback(
    (target: Element | null | undefined, pointerId: number) => {
      if (!target || typeof (target as HTMLElement).setPointerCapture !== 'function') return;
      try {
        (target as HTMLElement).setPointerCapture(pointerId);
        capturedPointerRef.current = { target, pointerId };
      } catch {
        // ignore if pointer is no longer active
      }
    },
    []
  );
  const releaseCapturedPointer = useCallback(
    (explicitTarget?: Element | null, explicitPointerId?: number) => {
      const tracked = capturedPointerRef.current;
      capturedPointerRef.current = null;
      if (tracked) {
        try {
          const el = tracked.target as HTMLElement;
          if (
            typeof el.hasPointerCapture === 'function' &&
            el.hasPointerCapture(tracked.pointerId)
          ) {
            el.releasePointerCapture(tracked.pointerId);
          } else if (typeof el.releasePointerCapture === 'function') {
            el.releasePointerCapture(tracked.pointerId);
          }
        } catch {
          // ignore if already released
        }
      }
      if (explicitTarget && typeof explicitPointerId === 'number') {
        try {
          const el = explicitTarget as HTMLElement;
          if (
            typeof el.hasPointerCapture === 'function' &&
            el.hasPointerCapture(explicitPointerId)
          ) {
            el.releasePointerCapture(explicitPointerId);
          }
        } catch {
          // ignore
        }
      }
    },
    []
  );
  const stageSizeRef = useRef({ width: 1200, height: 800 });
  const editingTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hasMovedRef = useRef(false);
  // V1.11.8-7b: Identificadores en arrastre sin provocar setState por cada frame de pointermove
  const draggingIdsRef = useRef<Set<string> | null>(null);
  const [draggingIdSet, setDraggingIdSet] = useState<Set<string> | null>(null);
  const dragPreviewRef = useRef<{
    usesTransformPreview: boolean;
    nodes: Map<string, { el: HTMLElement; baseTransform: string; baseWillChange: string }>;
    groupEl: HTMLElement | null;
    groupBaseTransform: string;
    groupBaseWillChange: string;
    deltas: Map<string, { dx: number; dy: number }>;
  } | null>(null);
  const preTransformSnapshotRef = useRef<CanvasObject[] | null>(null);
  const resizeTextMinHeightRef = useRef<number>(36);
  const hoverRefSegmentRef = useRef<[Point2D, Point2D] | null>(null);
  const eraserLastWorldRef = useRef<Point2D | null>(null);
  const cutLastWorldRef = useRef<Point2D | null>(null);
  const cutDraggedRef = useRef(false);
  const cutSweepActiveRef = useRef(false);
  const cutShiftHeldRef = useRef(false);
  const onEndCutPassRef = useRef(onEndCutPass);
  onEndCutPassRef.current = onEndCutPass;
  // Estado de histéresis para estabilizar SNAP/SP/RAS entre movimientos consecutivos
  const snapHysteresisRef = useRef<SnapHysteresisState>({});
  // Estado de rastreo de referencia (puntos adquiridos y candidato en espera)
  const trackingStateRef = useRef<TrackingSessionState>(createTrackingSessionState());
  const acquireTimerRef = useRef<number | null>(null);
  const acquireCandidateRef = useRef<string | null>(null);
  const lastPointerClientRef = useRef<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
  } | null>(null);
  // Planificación por fotograma (rAF) para previsualización fluida sin estelas
  // OPT: 2.1 — Ciclo rAF único coalescente con buffer de muestras de lápiz
  const rafMoveRef = useRef<number | null>(null);
  const pendingPointerMoveRef = useRef<{
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    pressure?: number;
  } | null>(null);
  const pendingPenSamplesRef = useRef<
    { clientX: number; clientY: number; shiftKey: boolean; pressure: number }[]
  >([]);
  const processPendingMoveRef = useRef<() => void>(() => {});
  const executeMoveForWheelRef = useRef<() => void>(() => {});
  const liveViewportRef = useRef<Board['viewport']>(board.viewport);
  const wheelAnimRef = useRef<{
    rafId: number | null;
    targetPanX: number;
    targetPanY: number;
    currentPanX: number;
    currentPanY: number;
    zoom: number;
    lastTickTime: number;
    boardId: string;
  }>({
    rafId: null,
    targetPanX: board.viewport.panX,
    targetPanY: board.viewport.panY,
    currentPanX: board.viewport.panX,
    currentPanY: board.viewport.panY,
    zoom: board.viewport.zoom,
    lastTickTime: 0,
    boardId: board.id,
  });
  const [exportOrPrintActive, setExportOrPrintActive] = useState(false); // OPT: 2.3
  const [printActive, setPrintActive] = useState(false);
  const boardObjectsRef = useRef(board.objects);
  boardObjectsRef.current = board.objects;
  const dragVertexLatestRef = useRef<{
    id: string;
    verts: Point2D[];
    targetVertIdx: number;
  } | null>(null);
  // V1.11.8-11: Referencias imperativas para guías temporales de alineación durante arrastre (cero useState en pointermove)
  const dragGuidesSvgRef = useRef<SVGSVGElement | null>(null);
  const dragGuideXRef = useRef<SVGLineElement | null>(null);
  const dragGuideYRef = useRef<SVGLineElement | null>(null);
  const dragGuideSessionRef = useRef<{
    initBox: WorldBoxRect;
    candidates: {
      minX: number;
      cx: number;
      maxX: number;
      minY: number;
      cy: number;
      maxY: number;
    }[];
  } | null>(null);

  // V1.11.10-11: Variable CSS imperativa de sobremuestreo KaTeX (--abaco-eq-ss) al estabilizarse el zoom (cero re-renders en rueda/zoom)
  const worldLayerRef = useRef<HTMLDivElement | null>(null);
  const eqCrispZoomTimerRef = useRef<number | null>(null);
  const lastAppliedEqSsRef = useRef<string>('1');

  useEffect(() => {
    const el = worldLayerRef.current;
    if (!el) return;
    if (exportOrPrintActive || printActive) {
      if (eqCrispZoomTimerRef.current !== null) {
        window.clearTimeout(eqCrispZoomTimerRef.current);
        eqCrispZoomTimerRef.current = null;
      }
      if (lastAppliedEqSsRef.current !== '1') {
        lastAppliedEqSsRef.current = '1';
        el.style.setProperty('--abaco-eq-ss', '1');
      }
      return;
    }

    const z = board.viewport.zoom;
    const nextTier = z > 2.5 ? '4' : z > 1.35 ? '2' : '1';
    if (eqCrispZoomTimerRef.current !== null) {
      window.clearTimeout(eqCrispZoomTimerRef.current);
    }
    eqCrispZoomTimerRef.current = window.setTimeout(() => {
      eqCrispZoomTimerRef.current = null;
      const targetEl = worldLayerRef.current;
      if (!targetEl) return;
      if (lastAppliedEqSsRef.current !== nextTier) {
        lastAppliedEqSsRef.current = nextTier;
        targetEl.style.setProperty('--abaco-eq-ss', nextTier);
      }
    }, 140);
  }, [board.viewport.zoom, exportOrPrintActive, printActive]);

  useEffect(() => {
    return () => {
      if (eqCrispZoomTimerRef.current !== null) {
        window.clearTimeout(eqCrispZoomTimerRef.current);
      }
    };
  }, []);

  const clearDragAlignmentGuides = useCallback(() => {
    dragGuideSessionRef.current = null;
    if (dragGuidesSvgRef.current) {
      dragGuidesSvgRef.current.style.display = 'none';
    }
    if (dragGuideXRef.current) {
      dragGuideXRef.current.style.display = 'none';
    }
    if (dragGuideYRef.current) {
      dragGuideYRef.current.style.display = 'none';
    }
  }, []);

  // Sincroniza liveViewportRef cuando no hay interpolación activa (o si cambió externamente tablero/zoom/pan)
  const animState = wheelAnimRef.current;
  if (animState.rafId === null) {
    liveViewportRef.current = board.viewport;
  } else if (
    animState.boardId !== board.id ||
    Math.abs(board.viewport.zoom - animState.zoom) > 1e-4
  ) {
    cancelAnimationFrame(animState.rafId);
    animState.rafId = null;
    liveViewportRef.current = board.viewport;
  }

  const cancelWheelAnimation = useCallback(() => {
    const st = wheelAnimRef.current;
    if (st.rafId !== null) {
      cancelAnimationFrame(st.rafId);
      st.rafId = null;
    }
  }, []);

  // V1.11.9-17 / V1.11.9-fix: Ref estable para evitar que re-renders de App cambien la identidad de forceResetInteraction y aborten arrastres activos
  const onResolvedCursorChangeRef = useRef(onResolvedCursorChange);
  onResolvedCursorChangeRef.current = onResolvedCursorChange;

  const updateLiveCadCursor = (resolved: CadResolvedCursor | null) => {
    setLiveCadCursor(resolved);
    onResolvedCursorChangeRef.current?.(resolved);
  };

  const clearAcquireDwellTimer = () => {
    if (acquireTimerRef.current !== null) {
      window.clearTimeout(acquireTimerRef.current);
      acquireTimerRef.current = null;
    }
    acquireCandidateRef.current = null;
  };

  // V1.11.9-17: Referencia reactiva al modo actual y reinicio centralizado ante cualquier pérdida de puntero, foco o cancelación
  const interactionModeRef = useRef<InteractionState['mode']>('none');
  interactionModeRef.current = interaction.mode;

  const clearDragTransformPreview = useCallback(() => {
    const preview = dragPreviewRef.current;
    if (!preview) return;
    for (const entry of preview.nodes.values()) {
      if (entry.el.isConnected) {
        entry.el.style.transform = entry.baseTransform;
        entry.el.style.willChange = entry.baseWillChange;
      }
    }
    if (preview.groupEl && preview.groupEl.isConnected) {
      preview.groupEl.style.transform = preview.groupBaseTransform;
      preview.groupEl.style.willChange = preview.groupBaseWillChange;
    }
    dragPreviewRef.current = null;
  }, []);

  const forceResetInteraction = useCallback(() => {
    try {
      releaseCapturedPointer();
      if (rafMoveRef.current !== null) {
        cancelAnimationFrame(rafMoveRef.current);
        rafMoveRef.current = null;
      }
      pendingPointerMoveRef.current = null;
      pendingPenSamplesRef.current = [];
      clearAcquireDwellTimer();
      clearDragAlignmentGuides();
      clearDragTransformPreview();
      snapHysteresisRef.current = {};
      preTransformSnapshotRef.current = null;
      dragVertexLatestRef.current = null;
      hasMovedRef.current = false;
      eraserLastWorldRef.current = null;
      if (cutSweepActiveRef.current) {
        onEndCutPassRef.current?.();
      }
      cutLastWorldRef.current = null;
      cutDraggedRef.current = false;
      cutSweepActiveRef.current = false;
      if (draggingIdsRef.current) {
        draggingIdsRef.current = null;
        setDraggingIdSet(null);
      }
      clearTrackingSessionState(trackingStateRef.current);
      setLiveCadCursor((prev) => {
        if (prev !== null) onResolvedCursorChangeRef.current?.(null);
        return null;
      });
      setAreaDrag(null);
      setInteraction((prev) =>
        prev.mode === 'none'
          ? prev
          : {
              mode: 'none',
              startClient: { x: 0, y: 0 },
              startWorld: { x: 0, y: 0 },
              startViewport: liveViewportRef.current,
            }
      );
    } catch {
      // fallback silencioso
    }
  }, [clearDragAlignmentGuides, clearDragTransformPreview, releaseCapturedPointer]);

  // Geometría y ajustes normalizados de hoja fija y marco (protegido contra datos incompletos)
  const fixedPage = isFixedSizeBoard(board)
    ? { width: board.pageWidth!, height: board.pageHeight! }
    : null;
  const sheets = useMemo(() => {
    if (!fixedPage) return [];
    return normalizarHojas(board);
  }, [fixedPage?.width, fixedPage?.height, board.sheets]);
  // V1.11.8-15: Tamaño de cuadrícula ajustable (8 px a 100 px) en todos los fondos y modos
  const gSize = Math.max(
    8,
    Math.min(100, Number.isFinite(board.gridSize) ? Math.round(board.gridSize) : 28)
  );
  const sheetSettings = useMemo(
    () => normalizarAjustesHoja(board),
    [board.showFrame, board.frameMarginMm, board.clipToFrame]
  );
  const pageFrame = useMemo(() => {
    if (!fixedPage || !sheetSettings.showFrame) return null;
    try {
      return computePageFrameGeometry(
        fixedPage.width,
        fixedPage.height,
        gSize,
        sheetSettings.frameMarginMm,
        board.backgroundPattern
      );
    } catch (err) {
      console.error('[Ábaco] Error al calcular el marco de la hoja:', err);
      return null;
    }
  }, [
    fixedPage?.width,
    fixedPage?.height,
    sheetSettings.showFrame,
    sheetSettings.frameMarginMm,
    gSize,
    board.backgroundPattern,
  ]);
  const snapOffsetX = pageFrame ? pageFrame.x : 0;
  const snapOffsetY = pageFrame ? pageFrame.y : 0;
  const getSnapOffsetYForWorld = useCallback(
    (worldY: number) => {
      if (!fixedPage || sheets.length <= 1) return snapOffsetY;
      const idx = findClosestSheetIndexForWorldY(worldY, sheets.length, fixedPage.height);
      return getSheetY(idx, fixedPage.height) + snapOffsetY;
    },
    [fixedPage?.height, sheets.length, snapOffsetY]
  );
  const shouldClipToFrame = Boolean(
    fixedPage && sheetSettings.showFrame && sheetSettings.clipToFrame && pageFrame
  );

  useEffect(() => {
    if (!cadSession.activeCommand) {
      hoverRefSegmentRef.current = null;
    }
  }, [cadSession.activeCommand]);

  useEffect(() => {
    if (activeTool !== 'cut') {
      setTrimPreview(null);
      setCutShiftHeld(false);
      cutShiftHeldRef.current = false;
    }
    if (activeTool !== 'fill') {
      setFillPreview(null);
      setFillOpenClickNotice(false);
      onFillOpenNoticeChange?.(false);
      if (fillNoticeTimerRef.current !== null) {
        window.clearTimeout(fillNoticeTimerRef.current);
        fillNoticeTimerRef.current = null;
      }
    }
  }, [activeTool, onFillOpenNoticeChange]);

  useEffect(() => {
    return () => {
      if (fillNoticeTimerRef.current !== null) {
        window.clearTimeout(fillNoticeTimerRef.current);
        fillNoticeTimerRef.current = null;
      }
    };
  }, []);

  // Limpia cualquier previsualización residual, guía temporal, rastreo, histéresis o interacción activa al cambiar herramienta/modal/foco
  useEffect(() => {
    forceResetInteraction();
  }, [
    forceResetInteraction,
    activeTool,
    toolOptions.shapeKind,
    cadSession.activeCommand,
    cadConfig.trackingEnabled,
    cadConfig.trackingMode,
  ]);

  // V1.11.9-17 / V1.11.10-3: Limpia interacciones activas y spacePressed al abrir modales/editores, perder foco, ocultarse la pestaña o pulsar Escape
  useEffect(() => {
    if (hasOpenModal || hasInlineEditorOpen) {
      setSpacePressed(false);
    }
    if (hasOpenModal) {
      forceResetInteraction();
    }
  }, [hasOpenModal, hasInlineEditorOpen, forceResetInteraction]);

  const onSetEditingTableCellRef = useRef(onSetEditingTableCell);
  onSetEditingTableCellRef.current = onSetEditingTableCell;

  const blurOffscreenStageEditor = useCallback(() => {
    try {
      const stageEl = stageRef.current;
      if (stageEl) {
        if (stageEl.scrollLeft !== 0 || stageEl.scrollTop !== 0) {
          stageEl.scrollLeft = 0;
          stageEl.scrollTop = 0;
        }
        const active = document.activeElement;
        if (
          active instanceof HTMLElement &&
          stageEl.contains(active) &&
          (active.isContentEditable ||
            active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA')
        ) {
          active.blur();
        }
      }
      const sel = window.getSelection?.();
      if (sel && sel.rangeCount > 0 && stageEl && sel.anchorNode && stageEl.contains(sel.anchorNode)) {
        sel.removeAllRanges();
      }
    } catch {
      // ignore
    }
  }, [stageRef]);

  // Cierra limpiamente el editor de celda si la celda sale del viewport tras pan/zoom o si desaparece la tabla
  useEffect(() => {
    if (!editingTableId || !editingTableCell) return;
    const tbl = board.objects.find((o) => o.id === editingTableId && o.type === 'table') as
      | TableObject
      | undefined;
    if (!tbl) {
      blurOffscreenStageEditor();
      onSetEditingTableCellRef.current?.(null, null);
      return;
    }
    const normTbl = normalizarTabla(tbl);
    const { r, c } = editingTableCell;
    if (r < 0 || r >= normTbl.rows || c < 0 || c >= normTbl.cols) {
      blurOffscreenStageEditor();
      onSetEditingTableCellRef.current?.(null, null);
      return;
    }
    let lx = 0;
    for (let ci = 0; ci < c; ci++) lx += normTbl.colWidths[ci] ?? 120;
    let ly = 0;
    for (let ri = 0; ri < r; ri++) ly += normTbl.rowHeights[ri] ?? 40;
    const cw = normTbl.colWidths[c] ?? 120;
    const ch = normTbl.rowHeights[r] ?? 40;
    const corners = [
      localToWorld({ x: lx, y: ly }, normTbl),
      localToWorld({ x: lx + cw, y: ly }, normTbl),
      localToWorld({ x: lx + cw, y: ly + ch }, normTbl),
      localToWorld({ x: lx, y: ly + ch }, normTbl),
    ];
    const { panX, panY, zoom } = board.viewport;
    let minSx = Infinity;
    let minSy = Infinity;
    let maxSx = -Infinity;
    let maxSy = -Infinity;
    for (const pt of corners) {
      const sx = pt.x * zoom + panX;
      const sy = pt.y * zoom + panY;
      if (sx < minSx) minSx = sx;
      if (sy < minSy) minSy = sy;
      if (sx > maxSx) maxSx = sx;
      if (sy > maxSy) maxSy = sy;
    }
    const isOutsideViewport =
      maxSx <= 4 || minSx >= stageSize.width - 4 || maxSy <= 4 || minSy >= stageSize.height - 4;
    if (isOutsideViewport) {
      blurOffscreenStageEditor();
      onSetEditingTableCellRef.current?.(null, null);
    }
  }, [
    editingTableId,
    editingTableCell,
    board.id,
    board.objects,
    board.viewport.panX,
    board.viewport.panY,
    board.viewport.zoom,
    stageSize.width,
    stageSize.height,
    blurOffscreenStageEditor,
  ]);

  useEffect(() => {
    const onBlur = () => {
      setSpacePressed(false);
      forceResetInteraction();
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        setSpacePressed(false);
        forceResetInteraction();
      }
    };
    const onWindowEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSpacePressed(false);
        forceResetInteraction();
        if (editingTableId || editingTableCell) {
          blurOffscreenStageEditor();
          onSetEditingTableCellRef.current?.(null, null);
        }
      }
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('keydown', onWindowEscape, true);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('keydown', onWindowEscape, true);
    };
  }, [forceResetInteraction, editingTableId, editingTableCell, blurOffscreenStageEditor]);

  // Cierra menú contextual de elemento o pizarra si cambia selección, herramienta, modo de edición o interacción
  useEffect(() => {
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
  }, [
    selectedIds,
    activeTool,
    editingTextId,
    editingEquationId,
    editingDimensionId,
    editingTableId,
    editingTableCell,
    hasOpenModal,
  ]);

  // OPT: 1.2 — Informa a App si hay interacción continua activa para diferir autoguardado
  useEffect(() => {
    onInteractionActiveChange?.(interaction.mode !== 'none');
    if (interaction.mode !== 'none') {
      setElementMenuAnchor(null);
      setBoardContextAnchor(null);
    }
  }, [interaction.mode, onInteractionActiveChange]);

  // OPT: 2.3 — Fuerza montaje completo de elementos fuera de vista durante exportación o impresión
  useEffect(() => {
    const onExportState = (ev: Event) => {
      const detail = (ev as CustomEvent<{ exporting?: boolean }>).detail;
      setExportOrPrintActive(Boolean(detail?.exporting));
    };
    const onBeforePrint = () => {
      flushSync(() => {
        setExportOrPrintActive(true);
        setPrintActive(true);
      });
    };
    const onAfterPrint = () => {
      setExportOrPrintActive(false);
      setPrintActive(false);
    };
    window.addEventListener('abaco:export-state', onExportState);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('afterprint', onAfterPrint);
    return () => {
      window.removeEventListener('abaco:export-state', onExportState);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('afterprint', onAfterPrint);
    };
  }, []);

  useEffect(() => {
    snapHysteresisRef.current = {};
  }, [cadConfig.ortho, cadConfig.polar, cadConfig.gridSnap, board.snapToGrid]);

  useEffect(() => {
    return () => {
      if (rafMoveRef.current !== null) {
        cancelAnimationFrame(rafMoveRef.current);
        rafMoveRef.current = null;
      }
      cancelWheelAnimation();
      pendingPenSamplesRef.current = [];
      clearAcquireDwellTimer();
    };
  }, [cancelWheelAnimation]);

  useEffect(() => {
    if (!editingTextId) {
      onRichTextSelectionSummaryChange?.(null);
      return;
    }
    const raf = requestAnimationFrame(() => {
      const el = editingTextareaRef.current;
      if (el) {
        el.focus({ preventScroll: true });
        if (
          el.value === 'Escribe aquí...' ||
          el.value === 'Nueva nota...' ||
          el.value === 'Cuadro de texto'
        ) {
          el.select();
        } else {
          const len = el.value.length;
          el.setSelectionRange(len, len);
        }
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingTextId, onRichTextSelectionSummaryChange]);

  useEffect(() => {
    if (!editingEquationId) return;
    const raf = requestAnimationFrame(() => {
      equationInputRef.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [editingEquationId, equationInputRef]);

  useEffect(() => {
    if (!areaExportMode) {
      setAreaDrag(null);
    }
  }, [areaExportMode]);

  useEffect(() => {
    const updateSize = () => {
      if (stageRef.current) {
        const rect = stageRef.current.getBoundingClientRect();
        const next = { width: Math.max(100, rect.width), height: Math.max(100, rect.height) };
        stageSizeRef.current = next;
        setStageSize((prev) =>
          Math.abs(prev.width - next.width) < 1 && Math.abs(prev.height - next.height) < 1
            ? prev
            : next
        );
      }
    };
    updateSize();
    const ro =
      typeof ResizeObserver !== 'undefined' && stageRef.current
        ? new ResizeObserver(updateSize)
        : null;
    if (ro && stageRef.current) {
      ro.observe(stageRef.current);
    }
    window.addEventListener('resize', updateSize);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [stageRef]);

  const activeSheetIndex = useMemo(() => {
    if (!fixedPage || sheets.length === 0) return 0;
    const centerWorldY =
      (stageSize.height / 2 - board.viewport.panY) / Math.max(0.05, board.viewport.zoom);
    return findClosestSheetIndexForWorldY(centerWorldY, sheets.length, fixedPage.height);
  }, [fixedPage?.height, sheets.length, stageSize.height, board.viewport.panY, board.viewport.zoom]);

  useEffect(() => {
    if (!fixedPage) return;
    onActiveSheetChange?.(activeSheetIndex);
  }, [fixedPage, activeSheetIndex, onActiveSheetChange]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setElementMenuAnchor(null);
        setBoardContextAnchor(null);
      }

      if (e.key === 'Escape' && areaExportMode) {
        e.preventDefault();
        setAreaDrag(null);
        onCancelAreaExport();
        return;
      }

      if (e.key === 'Escape' && pendingTableSize) {
        e.preventDefault();
        onCancelPendingTable?.();
        return;
      }

      // V1.11.10-4: Escape cancela el marcador rápido pendiente
      if (e.key === 'Escape' && pendingMarkerKind) {
        e.preventDefault();
        onCancelPendingMarker?.();
        return;
      }

      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (ctrlOrMeta && (e.key === '0' || e.key === '+' || e.key === '=' || e.key === '-')) {
        cancelWheelAnimation();
      }

      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      // V1.11.10-3: Ignora atajos de lienzo cuando hay un editor inline o modal abierto aunque el foco se haya desplazado
      if (isInput || hasInlineEditorOpen || hasOpenModal) return;

      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault();
        setSpacePressed(true);
      }
      if (e.key === 'Enter' && arrayPickMode === 'select-objects') {
        e.preventDefault();
        onFinishArraySelectObjects?.();
        return;
      }
      if (e.key === 'Enter' && cadSession.activeCommand) {
        e.preventDefault();
        onCadFinishSession(false);
      }
      if (e.key === 'Escape' && (cadSession.activeCommand || cadSession.pickingOrigin)) {
        e.preventDefault();
        onCadCancelSession();
        return;
      }
      if ((e.key === 'Escape' || e.key === 'Enter') && activeTool === 'fill') {
        if (
          e.key === 'Enter' &&
          target &&
          (target.tagName === 'BUTTON' || target.tagName === 'SELECT')
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (
          e.key === 'Enter' &&
          (toolOptions.fillApplyMode ?? 'point') === 'selection' &&
          selectedIds.length > 0 &&
          onApplySelectionFill
        ) {
          setFillPreview(null);
          setFillOpenClickNotice(false);
          onFillOpenNoticeChange?.(false);
          forceResetInteraction();
          onApplySelectionFill();
          return;
        }
        setFillPreview(null);
        setFillOpenClickNotice(false);
        onFillOpenNoticeChange?.(false);
        forceResetInteraction();
        onSwitchToSelect();
        return;
      }
      if (e.key === 'Escape' && activeTool === 'cut') {
        e.preventDefault();
        setTrimPreview(null);
        setCutShiftHeld(false);
        cutShiftHeldRef.current = false;
        forceResetInteraction();
        onSwitchToSelect();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setSpacePressed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activeTool,
    arrayPickMode,
    cadSession.activeCommand,
    cadSession.pickingOrigin,
    onCadFinishSession,
    onCadCancelSession,
    onFinishArraySelectObjects,
    forceResetInteraction,
    onSwitchToSelect,
    toolOptions.fillApplyMode,
    selectedIds.length,
    onApplySelectionFill,
    onFillOpenNoticeChange,
    areaExportMode,
    onCancelAreaExport,
    pendingTableSize,
    onCancelPendingTable,
    pendingMarkerKind,
    onCancelPendingMarker,
    hasInlineEditorOpen,
    hasOpenModal,
  ]);

  const screenToWorld = (clientX: number, clientY: number): Point2D => {
    const rect = stageRef.current?.getBoundingClientRect();
    const left = rect?.left ?? 0;
    const top = rect?.top ?? 0;
    const vp = liveViewportRef.current;
    return {
      x: (clientX - left - vp.panX) / vp.zoom,
      y: (clientY - top - vp.panY) / vp.zoom,
    };
  };

  const layerMap = useMemo(
    () => buildEffectiveLayerMap(board).layerMap,
    [board.layers, board.layerGroups]
  );

  const activeLayer = useMemo(
    () => board.layers.find((l) => l.id === board.activeLayerId) ?? board.layers[0],
    [board.layers, board.activeLayerId]
  );

  const visibleObjects = useMemo(() => {
    return [...board.objects]
      .filter((o) => isObjectLayerVisible(o, layerMap))
      .sort(getLayerStackComparator(board.layers));
  }, [board.objects, board.layers, layerMap]);

  // OPT: 2.3 — Culling por viewport + caché de BBox sin afectar selección, edición ni exportación
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const pinnedVisibleIds = useMemo(() => {
    const pinned = new Set<string>(selectedIds);
    if (editingTextId) pinned.add(editingTextId);
    if (editingEquationId) pinned.add(editingEquationId);
    if (editingDimensionId) pinned.add(editingDimensionId);
    if (editingTableId) pinned.add(editingTableId);
    return pinned;
  }, [selectedIds, editingTextId, editingEquationId, editingDimensionId, editingTableId]);

  const prevRenderedObjectsRef = useRef<{ boardId: string; objects: CanvasObject[] } | null>(null);

  const renderedObjects = useMemo(() => {
    const previousForBoard =
      !exportOrPrintActive && prevRenderedObjectsRef.current?.boardId === board.id
        ? prevRenderedObjectsRef.current.objects
        : undefined;
    const next = filterVisibleObjectsInViewport(
      visibleObjects,
      board.viewport,
      stageSize.width,
      stageSize.height,
      pinnedVisibleIds,
      exportOrPrintActive,
      previousForBoard
    );
    prevRenderedObjectsRef.current = exportOrPrintActive
      ? null
      : { boardId: board.id, objects: next };
    return next;
  }, [
    board.id,
    visibleObjects,
    board.viewport.panX,
    board.viewport.panY,
    board.viewport.zoom,
    stageSize.width,
    stageSize.height,
    pinnedVisibleIds,
    exportOrPrintActive,
  ]);

  useEffect(() => {
    setPerfCounts(visibleObjects.length, renderedObjects.length);
  }, [visibleObjects.length, renderedObjects.length]);

  const nextZIndex = useMemo(() => {
    return board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
  }, [board.objects]);

  const isObjLocked = (obj: CanvasObject) => isObjectEffectivelyLocked(obj, layerMap);

  // Esc sale de la herramienta Cortar (y Shift alterna en tiempo real entre Recortar y Extender)
  useEffect(() => {
    if (activeTool !== 'cut') return;
    const refreshHoverForShift = (shiftActive: boolean) => {
      if (interactionModeRef.current !== 'none' || !lastPointerClientRef.current) return;
      const lp = lastPointerClientRef.current;
      const rect = stageRef.current?.getBoundingClientRect();
      const vp = liveViewportRef.current;
      const worldPt = {
        x: (lp.clientX - (rect?.left ?? 0) - vp.panX) / vp.zoom,
        y: (lp.clientY - (rect?.top ?? 0) - vp.panY) / vp.zoom,
      };
      const unlockedVisible = visibleObjects.filter((o) => !isObjLocked(o));
      const extBoundaries = toolOptions.cutExtendBoundaries ?? true;
      const tol = 14 / vp.zoom;
      const res = shiftActive
        ? computeCadExtendAtPoint(worldPt, unlockedVisible, tol, nextZIndex, {
            extendBoundaries: extBoundaries,
          })
        : computeCadTrimAtPoint(worldPt, unlockedVisible, tol, nextZIndex, {
            extendBoundaries: extBoundaries,
          });
      setTrimPreview(res?.preview ?? null);
    };
    const onCutKeyDown = (e: KeyboardEvent) => {
      if (hasInlineEditorOpen || hasOpenModal) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        setTrimPreview(null);
        setCutShiftHeld(false);
        cutShiftHeldRef.current = false;
        forceResetInteraction();
        onSwitchToSelect();
        return;
      }
      if (e.key === 'Shift' && !cutShiftHeldRef.current) {
        cutShiftHeldRef.current = true;
        setCutShiftHeld(true);
        refreshHoverForShift(true);
      }
    };
    const onCutKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && cutShiftHeldRef.current) {
        cutShiftHeldRef.current = false;
        setCutShiftHeld(false);
        refreshHoverForShift(false);
      }
    };
    window.addEventListener('keydown', onCutKeyDown);
    window.addEventListener('keyup', onCutKeyUp);
    return () => {
      window.removeEventListener('keydown', onCutKeyDown);
      window.removeEventListener('keyup', onCutKeyUp);
    };
  }, [
    activeTool,
    board.viewport.zoom,
    visibleObjects,
    nextZIndex,
    toolOptions.cutExtendBoundaries,
    hasInlineEditorOpen,
    hasOpenModal,
    forceResetInteraction,
    onSwitchToSelect,
    stageRef,
  ]);

  // Refresca la previsualización al cambiar el modo Extender / No extender en Cortar
  useEffect(() => {
    if (activeTool !== 'cut' || interactionModeRef.current !== 'none' || !lastPointerClientRef.current) {
      return;
    }
    const lp = lastPointerClientRef.current;
    const rect = stageRef.current?.getBoundingClientRect();
    const vp = liveViewportRef.current;
    const worldPt = {
      x: (lp.clientX - (rect?.left ?? 0) - vp.panX) / vp.zoom,
      y: (lp.clientY - (rect?.top ?? 0) - vp.panY) / vp.zoom,
    };
    const unlockedVisible = visibleObjects.filter((o) => !isObjLocked(o));
    const extBoundaries = toolOptions.cutExtendBoundaries ?? true;
    const tol = 14 / vp.zoom;
    const res = cutShiftHeldRef.current
      ? computeCadExtendAtPoint(worldPt, unlockedVisible, tol, nextZIndex, {
          extendBoundaries: extBoundaries,
        })
      : computeCadTrimAtPoint(worldPt, unlockedVisible, tol, nextZIndex, {
          extendBoundaries: extBoundaries,
        });
    setTrimPreview(res?.preview ?? null);
  }, [activeTool, toolOptions.cutExtendBoundaries, visibleObjects, nextZIndex, stageRef]);

  // Mapea la herramienta activa o comando CAD para determinar si aplica ORT/SP o proporción 1:1
  const getActiveHerramientaResolver = (
    interactionModeOverride?: InteractionState['mode']
  ): HerramientaResolucionPunto => {
    const mode = interactionModeOverride ?? interaction.mode;
    if (mode === 'draw-line') {
      return toolOptions.lineKind === 'arrow' || toolOptions.lineKind === 'double-arrow'
        ? 'arrow'
        : 'line';
    }
    if (mode === 'draw-shape') {
      if (
        toolOptions.shapeKind === 'rectangle' ||
        toolOptions.shapeKind === 'triangle' ||
        toolOptions.shapeKind === 'ellipse' ||
        toolOptions.shapeKind === 'polygon'
      ) {
        return toolOptions.shapeKind;
      }
      return 'shape';
    }
    if (cadSession.activeCommand) {
      if (cadSession.activeCommand === 'line' || cadSession.activeCommand === 'pline') {
        return cadSession.activeCommand;
      }
      if (
        cadSession.activeCommand === 'rectangle' ||
        cadSession.activeCommand === 'circle' ||
        cadSession.activeCommand === 'arc' ||
        cadSession.activeCommand === 'polygon'
      ) {
        return cadSession.activeCommand;
      }
      if (cadSession.activeCommand.startsWith('dim-') || cadSession.activeCommand === 'mirror') {
        return 'measure';
      }
      return 'free';
    }
    if (activeTool === 'line') {
      return toolOptions.lineKind === 'arrow' || toolOptions.lineKind === 'double-arrow'
        ? 'arrow'
        : 'line';
    }
    if (activeTool === 'shape') {
      if (
        toolOptions.shapeKind === 'rectangle' ||
        toolOptions.shapeKind === 'triangle' ||
        toolOptions.shapeKind === 'ellipse' ||
        toolOptions.shapeKind === 'polygon'
      ) {
        return toolOptions.shapeKind;
      }
      if (toolOptions.shapeKind === 'polyline') {
        return 'pline';
      }
      return 'shape';
    }
    return 'free';
  };

  // Punto único de entrada hacia resolverPunto para previsualización y confirmación final
  const resolvePointWithCad = (
    puntoEntrada: Point2D,
    baseWorld: Point2D | null,
    shiftKey = false,
    isWorldInput = true,
    herramientaOverride?: HerramientaResolucionPunto,
    excludeObjectIds?: string[],
    selfSnapGeometry?: SelfSnapGeometry | null
  ): CadResolvedCursor => {
    const herramienta = herramientaOverride ?? getActiveHerramientaResolver();
    const worldHintY = isWorldInput
      ? puntoEntrada.y
      : screenToWorld(puntoEntrada.x, puntoEntrada.y).y;
    const sheetOriginY = fixedPage
      ? getSnapOffsetYForWorld(worldHintY)
      : pageFrame
      ? pageFrame.y
      : 0;
    const vpNow = liveViewportRef.current;
    return resolverPunto(puntoEntrada, baseWorld, herramienta, {
      config: cadConfig,
      viewport: vpNow,
      stageRect: stageRef.current?.getBoundingClientRect() ?? null,
      isWorldInput,
      visibleObjects,
      zoom: vpNow.zoom,
      shapeKind: toolOptions.shapeKind,
      shiftKey,
      gridSnapOverride: board.snapToGrid,
      hoverRefSegment: hoverRefSegmentRef.current,
      hysteresisState: snapHysteresisRef.current,
      gridOriginWorld: fixedPage
        ? { x: pageFrame ? pageFrame.x : 0, y: sheetOriginY }
        : pageFrame
        ? { x: pageFrame.x, y: pageFrame.y }
        : null,
      boardGridStepWorld: gSize,
      trackingState:
        FEATURE_TRACKING_ENABLED && cadConfig.trackingEnabled
          ? trackingStateRef.current
          : null,
      excludeObjectIds,
      draftPolylinePoints:
        cadSession.activeCommand === 'pline' ? cadSession.points : undefined,
      selfSnapGeometry,
      chainLineIds:
        cadSession.activeCommand === 'line' && cadSession.lastLineIds.length > 0
          ? cadSession.lastLineIds
          : undefined,
      nowMs: Date.now(),
      onTrackingError,
    });
  };

  // En modo "Por adquisición", dispara una re-evaluación automática al cumplirse los 400 ms sin requerir otro movimiento
  const scheduleAcquireDwellIfNeeded = (
    baseWorld: Point2D | null,
    herramientaOverride?: HerramientaResolucionPunto,
    excludeObjectIds?: string[],
    selfSnapGeometry?: SelfSnapGeometry | null
  ) => {
    const candId = trackingStateRef.current.hoverCandidateId;
    if (
      !FEATURE_TRACKING_ENABLED ||
      !cadConfig.trackingEnabled ||
      cadConfig.trackingMode !== 'acquire' ||
      !candId ||
      !lastPointerClientRef.current
    ) {
      clearAcquireDwellTimer();
      return;
    }
    if (acquireCandidateRef.current === candId && acquireTimerRef.current !== null) {
      return;
    }
    clearAcquireDwellTimer();
    acquireCandidateRef.current = candId;
    const elapsed = Date.now() - trackingStateRef.current.hoverStartMs;
    const delay = Math.max(20, 410 - elapsed);
    acquireTimerRef.current = window.setTimeout(() => {
      acquireTimerRef.current = null;
      acquireCandidateRef.current = null;
      const last = lastPointerClientRef.current;
      if (!last) return;
      const resolved = resolvePointWithCad(
        { x: last.clientX, y: last.clientY },
        baseWorld,
        last.shiftKey,
        false,
        herramientaOverride,
        excludeObjectIds,
        selfSnapGeometry
      );
      updateLiveCadCursor(resolved);
    }, delay);
  };

  const applyLegacyWheelZoom = (e: WheelEvent, rect: DOMRect) => {
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;
    const vp = liveViewportRef.current;
    const factor = e.deltaY < 0 ? 1.09 : 1 / 1.09;
    const oldZoom = vp.zoom;
    const newZoom = clamp(oldZoom * factor, 0.12, 6);
    const worldX = (mouseX - vp.panX) / oldZoom;
    const worldY = (mouseY - vp.panY) / oldZoom;
    const nextVp = {
      panX: mouseX - worldX * newZoom,
      panY: mouseY - worldY * newZoom,
      zoom: newZoom,
    };
    liveViewportRef.current = nextVp;
    onUpdateViewport(nextVp);
    executeMoveForWheelRef.current();
  };

  const handleNativeWheel = (e: WheelEvent) => {
    try {
      // Si hay una ventana modal abierta, la rueda no debe afectar ni interceptar la pizarra
      if (hasOpenModal) return;

      // Si el cursor está dentro de un archivo importado, diálogo o texto editable con scroll real (sin Ctrl/Cmd), solo desplaza ese contenido
      if (shouldIgnoreCanvasWheel(e.target, e.ctrlKey, e.metaKey)) {
        e.stopPropagation();
        return;
      }

      e.preventDefault();
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;

      // En Espacio infinito o cuando el usuario desactiva la opción en Configuración, conserva el zoom directo con la rueda
      if (!fixedPage || !wheelScrollSheets) {
        cancelWheelAnimation();
        applyLegacyWheelZoom(e, rect);
        return;
      }

      onFirstFixedSheetWheel?.();

      const { dx, dy } = normalizeWheelDelta(e, rect.height);
      const isZoomGesture = e.ctrlKey || e.metaKey;

      if (isZoomGesture) {
        cancelWheelAnimation();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;
        const vp = liveViewportRef.current;
        const oldZoom = vp.zoom;
        const zoomSteps = clamp(-dy / 100, -3, 3);
        const factor = Math.pow(1.09, zoomSteps);
        const newZoom = clamp(oldZoom * factor, 0.12, 6);
        const worldX = (mouseX - vp.panX) / oldZoom;
        const worldY = (mouseY - vp.panY) / oldZoom;
        const rawPanX = mouseX - worldX * newZoom;
        const rawPanY = mouseY - worldY * newZoom;

        const clamped = clampFixedBoardViewportPan(
          rawPanX,
          rawPanY,
          newZoom,
          fixedPage.width,
          fixedPage.height,
          sheets.length,
          rect.width,
          rect.height
        );

        const nextVp = clamped
          ? { panX: clamped.panX, panY: clamped.panY, zoom: newZoom }
          : { panX: rawPanX, panY: rawPanY, zoom: newZoom };

        liveViewportRef.current = nextVp;
        onUpdateViewport(nextVp);
        executeMoveForWheelRef.current();
        return;
      }

      const st = wheelAnimRef.current;
      const isActiveAnim = st.rafId !== null && st.boardId === board.id;
      const basePanX = isActiveAnim ? st.targetPanX : liveViewportRef.current.panX;
      const basePanY = isActiveAnim ? st.targetPanY : liveViewportRef.current.panY;
      const curZoom = liveViewportRef.current.zoom;

      const clampedTarget = clampFixedBoardViewportPan(
        basePanX - dx,
        basePanY - dy,
        curZoom,
        fixedPage.width,
        fixedPage.height,
        sheets.length,
        rect.width,
        rect.height
      );

      if (!clampedTarget) {
        cancelWheelAnimation();
        applyLegacyWheelZoom(e, rect);
        return;
      }

      const startPanX = isActiveAnim ? st.currentPanX : liveViewportRef.current.panX;
      const startPanY = isActiveAnim ? st.currentPanY : liveViewportRef.current.panY;

      if (
        Math.abs(clampedTarget.panX - startPanX) < 0.25 &&
        Math.abs(clampedTarget.panY - startPanY) < 0.25
      ) {
        return;
      }

      st.boardId = board.id;
      st.zoom = curZoom;
      st.currentPanX = startPanX;
      st.currentPanY = startPanY;
      st.targetPanX = clampedTarget.panX;
      st.targetPanY = clampedTarget.panY;

      if (st.rafId === null) {
        st.lastTickTime = performance.now();
        const stepWheel = (now: number) => {
          try {
            const dt = Math.max(4, Math.min(48, now - st.lastTickTime));
            st.lastTickTime = now;
            // Interpolación suave (~90 ms) sin retraso inicial ni rebotes
            const alpha = 1 - Math.exp(-dt / 24);
            const remX = st.targetPanX - st.currentPanX;
            const remY = st.targetPanY - st.currentPanY;
            const done = Math.hypot(remX, remY) < 0.45;
            const nextPanX = done ? st.targetPanX : st.currentPanX + remX * alpha;
            const nextPanY = done ? st.targetPanY : st.currentPanY + remY * alpha;
            st.currentPanX = nextPanX;
            st.currentPanY = nextPanY;

            const nextVp = { panX: nextPanX, panY: nextPanY, zoom: st.zoom };
            liveViewportRef.current = nextVp;
            onUpdateViewport(nextVp);
            executeMoveForWheelRef.current();

            if (done) {
              st.rafId = null;
            } else {
              st.rafId = requestAnimationFrame(stepWheel);
            }
          } catch (animErr) {
            console.error('[Ábaco] Error durante desplazamiento suave con rueda:', animErr);
            st.rafId = null;
          }
        };
        st.rafId = requestAnimationFrame(stepWheel);
      }
    } catch (err) {
      console.error('[Ábaco] Error al procesar rueda del ratón, restaurando comportamiento anterior:', err);
      cancelWheelAnimation();
      try {
        const rect = stageRef.current?.getBoundingClientRect();
        if (rect && !hasOpenModal) {
          e.preventDefault();
          applyLegacyWheelZoom(e, rect);
        }
      } catch {
        // Ignorar fallo secundario
      }
    }
  };

  const nativeWheelRef = useRef(handleNativeWheel);
  nativeWheelRef.current = handleNativeWheel;

  // Registra el listener de rueda con { passive: false } para poder alternar entre scroll interno y zoom Ctrl+rueda
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const listener = (ev: WheelEvent) => nativeWheelRef.current(ev);
    el.addEventListener('wheel', listener, { passive: false });
    return () => {
      el.removeEventListener('wheel', listener);
    };
  }, [stageRef]);

  // Ejecuta el borrado parcial continuo entre la posición anterior y la actual en coordenadas del mundo
  const sweepEraserTo = (wp: Point2D, isInitialPoint = false) => {
    const threshold = toolOptions.eraserRadius / board.viewport.zoom;
    const prevWorld = isInitialPoint ? wp : eraserLastWorldRef.current ?? wp;
    eraserLastWorldRef.current = wp;
    onEraserSweep(prevWorld, wp, threshold);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    // V1.11.9-17: Limpieza defensiva si quedó una interacción huérfana previa sin soltar
    if (interactionModeRef.current !== 'none') {
      forceResetInteraction();
    }

    if (areaExportMode) {
      if (e.button !== 0) return;
      e.preventDefault();
      captureStagePointer(e.currentTarget, e.pointerId);
      setAreaDrag({
        startClient: { x: e.clientX, y: e.clientY },
        currentClient: { x: e.clientX, y: e.clientY },
      });
      return;
    }

    if (editingTextId) {
      onSetEditingTextId(null);
    }
    if (editingEquationId) {
      // V1.11.10-1: El cierre único de ecuación confirma 1 solo paso en App si hubo cambios reales
      onEquationSelectionChange?.(null);
      onSetEditingEquationId(null);
    }
    if (editingDimensionId) {
      onSetEditingDimensionId?.(null);
    }

    if (editingTableId || editingTableCell) {
      blurOffscreenStageEditor();
      onSetEditingTableCell?.(null, null);
    }

    const world = screenToWorld(e.clientX, e.clientY);

    // Middle mouse or Hand tool or Spacebar -> Pan
    if (e.button === 1 || activeTool === 'hand' || spacePressed) {
      cancelWheelAnimation();
      e.preventDefault();
      captureStagePointer(e.currentTarget, e.pointerId);
      setInteraction({
        mode: 'pan',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: world,
        startViewport: board.viewport,
      });
      return;
    }

    if (e.button !== 0) return;

    onCanvasClickWorldPos?.(world);

    // Colocación interactiva de tabla donde el usuario haga clic
    if (pendingTableSize && onPlacePendingTable) {
      e.preventDefault();
      const sx = snapValue(world.x, gSize, board.snapToGrid, snapOffsetX);
      const sy = snapValue(world.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(world.y));
      onPlacePendingTable({ x: sx, y: sy });
      return;
    }

    // V1.11.10-4: Colocación en 1 clic de marcador rápido en cualquier zona (incluso encima de tablas/imágenes)
    if (pendingMarkerKind && onPlacePendingMarker) {
      e.preventDefault();
      const sx = snapValue(world.x, gSize, board.snapToGrid, snapOffsetX);
      const sy = snapValue(world.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(world.y));
      onPlacePendingMarker({ x: sx, y: sy });
      return;
    }

    // Interactive Canvas Pick for Polar/Path Array Modal
    if (arrayPickMode && arrayPickMode !== 'select-objects') {
      e.preventDefault();
      if (arrayPickMode === 'path-draw-line') {
        const resolved = resolvePointWithCad(
          { x: e.clientX, y: e.clientY },
          arrayDrawPathStart,
          e.shiftKey,
          false,
          'line'
        );
        if (!arrayDrawPathStart) {
          setArrayDrawPathStart(resolved.world);
        } else if (
          Math.hypot(
            resolved.world.x - arrayDrawPathStart.x,
            resolved.world.y - arrayDrawPathStart.y
          ) >= 3
        ) {
          const p1 = arrayDrawPathStart;
          setArrayDrawPathStart(null);
          onCompleteArrayDrawPathLine?.(p1, resolved.world);
        }
        return;
      }
      const resolved = resolvePointWithCad({ x: e.clientX, y: e.clientY }, null, e.shiftKey, false);
      const pickRadius = 16 / Math.max(0.2, board.viewport.zoom);
      let pickedId: string | null = null;
      if (arrayPickMode === 'path-object') {
        const nonSelected = visibleObjects.filter((o) => !selectedIds.includes(o.id));
        pickedId =
          (resolved.snap?.objectId && !selectedIds.includes(resolved.snap.objectId)
            ? resolved.snap.objectId
            : null) ??
          findObjectNearWorldPoint(resolved.world, nonSelected, pickRadius)?.id ??
          resolved.snap?.objectId ??
          findObjectNearWorldPoint(resolved.world, visibleObjects, pickRadius)?.id ??
          null;
      } else {
        pickedId =
          resolved.snap?.objectId ??
          findObjectNearWorldPoint(resolved.world, visibleObjects, pickRadius)?.id ??
          null;
      }
      onArrayPickCanvas?.(resolved.world, pickedId);
      return;
    }

    // CAD Pick Origin Mode
    if (cadSession.pickingOrigin) {
      e.preventDefault();
      const resolved = resolvePointWithCad({ x: e.clientX, y: e.clientY }, null, e.shiftKey, false);
      onCadPickPoint(resolved.world, resolved.snap?.objectId ?? null);
      return;
    }

    // Active CAD Precision Command Mode
    if (cadSession.activeCommand) {
      e.preventDefault();
      if (
        e.detail >= 2 &&
        cadSession.activeCommand === 'pline' &&
        cadSession.points.length >= 2
      ) {
        onCadFinishSession(false);
        return;
      }
      const baseWorld = getCadBasePoint(cadSession);
      const resolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        baseWorld,
        e.shiftKey,
        false
      );
      if (cadSession.activeCommand === 'pline' && cadSession.points.length >= 3) {
        const startPt = cadSession.points[0];
        const closeTol = Math.max(0.5, 8 / Math.max(0.2, board.viewport.zoom));
        const isClosingClick =
          Boolean(resolved.snap?.isPolylineStart) ||
          Math.hypot(resolved.world.x - startPt.x, resolved.world.y - startPt.y) <= closeTol ||
          Math.hypot(world.x - startPt.x, world.y - startPt.y) <= closeTol;
        if (isClosingClick) {
          snapHysteresisRef.current = {};
          onCadFinishSession(true);
          return;
        }
      }
      const pickedId =
        resolved.snap?.objectId ??
        findObjectNearWorldPoint(
          resolved.world,
          visibleObjects,
          16 / Math.max(0.2, board.viewport.zoom)
        )?.id ??
        null;
      snapHysteresisRef.current = {};
      onCadPickPoint(resolved.world, pickedId);
      return;
    }

    // Polyline multi-click CAD mode
    if (activeTool === 'shape' && toolOptions.shapeKind === 'polyline') {
      e.preventDefault();
      const resolved = resolvePointWithCad({ x: e.clientX, y: e.clientY }, null, e.shiftKey, false);
      snapHysteresisRef.current = {};
      onCadQuickStart('pline', resolved.world);
      return;
    }

    // Pen Tool (por defecto guías solo visuales; si trackingSnapFreehand está activo, ajusta al punto resuelto)
    if (activeTool === 'pen') {
      captureStagePointer(e.currentTarget, e.pointerId);
      const pressure = pressureSensitivity && e.pressure > 0 ? e.pressure : 0.5;
      const resolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        null,
        e.shiftKey,
        false,
        'free'
      );
      updateLiveCadCursor(resolved);
      const startPt =
        cadConfig.trackingEnabled &&
        cadConfig.trackingSnapFreehand &&
        resolved.tracking?.snappedPoint
          ? resolved.tracking.snappedPoint
          : world;
      setInteraction({
        mode: 'pen',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: startPt,
        startViewport: board.viewport,
        draftPoints: [{ x: startPt.x, y: startPt.y, pressure }],
      });
      return;
    }

    // Herramienta Borrador parcial (inicia pasada atómica para deshacer en 1 paso)
    if (activeTool === 'eraser') {
      captureStagePointer(e.currentTarget, e.pointerId);
      onStartEraserPass();
      sweepEraserTo(world, true);
      setInteraction({
        mode: 'eraser',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: world,
        startViewport: board.viewport,
      });
      return;
    }

    // Herramienta Texto: permite clic simple (ancho automático) o arrastre (ancho fijo)
    if (activeTool === 'text') {
      e.preventDefault();
      captureStagePointer(e.currentTarget, e.pointerId);
      const sx = snapValue(world.x, gSize, board.snapToGrid, snapOffsetX);
      const sy = snapValue(world.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(world.y));
      setInteraction({
        mode: 'draw-text',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: { x: sx, y: sy },
        currentWorld: { x: sx, y: sy },
        startViewport: board.viewport,
      });
      return;
    }

    // Sticky Note Tool
    if (activeTool === 'sticky') {
      e.preventDefault();
      const sx = snapValue(world.x - 105, gSize, board.snapToGrid, snapOffsetX);
      const sy = snapValue(
        world.y - 80,
        gSize,
        board.snapToGrid,
        getSnapOffsetYForWorld(world.y - 80)
      );
      const toolByLayer = getEffectiveToolByLayer(toolOptions);
      const stickyObj: StickyObject = {
        id: uid('stk'),
        type: 'sticky',
        layerId: board.activeLayerId,
        x: sx,
        y: sy,
        width: 210,
        height: 155,
        rotation: 0,
        opacity: toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1,
        locked: false,
        zIndex: nextZIndex,
        content: 'Nueva nota...',
        backgroundColor: toolOptions.stickyColor,
        textColor: '#1e293b',
        fontSize: 14,
        byLayer: { opacity: toolByLayer.opacity },
      };
      onAddObject(stickyObj);
      onSelectIds([stickyObj.id]);
      onSetEditingTextId(stickyObj.id);
      onSwitchToSelect();
      return;
    }

    // Inicio de arrastre de figuras (primer punto resuelto con la función centralizada)
    if (activeTool === 'shape') {
      captureStagePointer(e.currentTarget, e.pointerId);
      snapHysteresisRef.current = {};
      const resolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        null,
        e.shiftKey,
        false,
        getActiveHerramientaResolver('draw-shape')
      );
      updateLiveCadCursor(resolved);
      setInteraction({
        mode: 'draw-shape',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: resolved.world,
        currentWorld: resolved.world,
        startViewport: board.viewport,
        shiftKey: e.shiftKey,
      });
      return;
    }

    // Inicio de arrastre de líneas/flechas (primer punto resuelto con la función centralizada)
    if (activeTool === 'line') {
      captureStagePointer(e.currentTarget, e.pointerId);
      snapHysteresisRef.current = {};
      const resolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        null,
        e.shiftKey,
        false,
        getActiveHerramientaResolver('draw-line')
      );
      updateLiveCadCursor(resolved);
      setInteraction({
        mode: 'draw-line',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: resolved.world,
        currentWorld: resolved.world,
        startViewport: board.viewport,
        shiftKey: e.shiftKey,
      });
      return;
    }

    // Equation Tool (click to place and immediately edit in real time on the board)
    if (activeTool === 'equation') {
      e.preventDefault();
      const sx = snapValue(world.x, gSize, board.snapToGrid, snapOffsetX);
      const sy = snapValue(world.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(world.y));
      const toolByLayer = getEffectiveToolByLayer(toolOptions);
      const resolvedEqColor =
        toolByLayer.color && activeLayer
          ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
          : toolOptions.textColor || '#0f172a';
      const resolvedEqOpacity =
        toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;
      // V1.11.8-7c: Ecuaciones nuevas con tamaño 12 y caja proporcionada
      const eqObj: EquationObject = {
        id: uid('eq'),
        type: 'equation',
        layerId: board.activeLayerId,
        x: sx,
        y: sy,
        width: 28,
        height: 24,
        rotation: 0,
        opacity: resolvedEqOpacity,
        locked: false,
        zIndex: nextZIndex,
        latex: '\\square',
        fontSize: 12,
        color: resolvedEqColor,
        backgroundColor: 'transparent',
        byLayer: { color: toolByLayer.color, opacity: toolByLayer.opacity },
      };
      onAddObject(eqObj);
      onSelectIds([eqObj.id]);
      onEquationCursorChange({ path: [], offset: 0 });
      onEquationSelectionChange?.(null);
      onSetEditingEquationId(eqObj.id);
      onSwitchToSelect();
      return;
    }

    // Cut / Trim / Extend Tool (clic o barrido continuo; permanece activa hasta Esc o clic derecho)
    if (activeTool === 'cut') {
      e.preventDefault();
      captureStagePointer(e.currentTarget, e.pointerId);
      cutLastWorldRef.current = world;
      cutDraggedRef.current = false;
      cutSweepActiveRef.current = false;
      cutShiftHeldRef.current = e.shiftKey;
      setCutShiftHeld(e.shiftKey);
      setInteraction({
        mode: 'draw-cut',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: world,
        currentWorld: world,
        startViewport: board.viewport,
        shiftKey: e.shiftKey,
      });
      return;
    }

    // Area Fill / Technical Hatch Tool (detección por punto interno o selección de contornos)
    if (activeTool === 'fill') {
      if ((toolOptions.fillApplyMode ?? 'point') === 'selection') {
        if (!e.shiftKey) {
          onSelectIds([]);
        }
        captureStagePointer(e.currentTarget, e.pointerId);
        setInteraction({
          mode: 'marquee',
          startClient: { x: e.clientX, y: e.clientY },
          startWorld: world,
          currentWorld: world,
          startViewport: board.viewport,
        });
        return;
      }
      e.preventDefault();
      const face = detectClosedRegionAtPoint(world, visibleObjects, board.layers, board.layerGroups);
      if (face) {
        const toolByLayer = getEffectiveToolByLayer(toolOptions);
        const cfg = normalizeFillConfig(toolOptions.fillOptions ?? DEFAULT_FILL_CONFIG);
        const sendBehind = toolOptions.fillSendBehindContours !== false;
        const fillShape = buildFillShapeFromFace(
          face,
          cfg,
          board.activeLayerId,
          board.layers,
          boardTheme.defaultInk,
          undefined,
          toolByLayer.opacity,
          sendBehind
        );
        onAddObject(fillShape);
        setFillOpenClickNotice(false);
        onFillOpenNoticeChange?.(false);
        if (fillNoticeTimerRef.current !== null) {
          window.clearTimeout(fillNoticeTimerRef.current);
          fillNoticeTimerRef.current = null;
        }
      } else {
        setFillOpenClickNotice(true);
        onFillOpenNoticeChange?.(true);
        if (fillNoticeTimerRef.current !== null) {
          window.clearTimeout(fillNoticeTimerRef.current);
        }
        fillNoticeTimerRef.current = window.setTimeout(() => {
          fillNoticeTimerRef.current = null;
          setFillOpenClickNotice(false);
          onFillOpenNoticeChange?.(false);
        }, 2600);
      }
      return;
    }

    // Select Tool -> Empty Canvas Marquee
    if (activeTool === 'select') {
      if (!e.shiftKey) {
        onSelectIds([]);
      }
      captureStagePointer(e.currentTarget, e.pointerId);
      setInteraction({
        mode: 'marquee',
        startClient: { x: e.clientX, y: e.clientY },
        startWorld: world,
        currentWorld: world,
        startViewport: board.viewport,
      });
    }
  };

  // OPT: 2.1 — Procesamiento de movimiento coalescido (por defecto en rAF; síncrono si se desactiva la bandera)
  const executeImmediateInteractiveMove = (pending: {
    clientX: number;
    clientY: number;
    shiftKey: boolean;
    pressure?: number;
  }) => {
    const world = screenToWorld(pending.clientX, pending.clientY);

    if (interaction.mode === 'pan') {
      const dx = pending.clientX - interaction.startClient.x;
      const dy = pending.clientY - interaction.startClient.y;
      onUpdateViewport({
        ...interaction.startViewport,
        panX: interaction.startViewport.panX + dx,
        panY: interaction.startViewport.panY + dy,
      });
      return;
    }

    if (interaction.mode === 'pen') {
      const samples =
        pendingPenSamplesRef.current.length > 0
          ? pendingPenSamplesRef.current
          : [
              {
                clientX: pending.clientX,
                clientY: pending.clientY,
                shiftKey: pending.shiftKey,
                pressure: pending.pressure ?? 0.5,
              },
            ];
      pendingPenSamplesRef.current = [];
      const lastSample = samples[samples.length - 1];
      lastPointerClientRef.current = {
        clientX: lastSample.clientX,
        clientY: lastSample.clientY,
        shiftKey: lastSample.shiftKey,
      };
      const resolved = resolvePointWithCad(
        { x: lastSample.clientX, y: lastSample.clientY },
        null,
        lastSample.shiftKey,
        false,
        'free'
      );
      updateLiveCadCursor(resolved);
      scheduleAcquireDwellIfNeeded(null, 'free');

      const appendedPoints = samples.map((s, idx) => {
        if (
          idx === samples.length - 1 &&
          cadConfig.trackingEnabled &&
          cadConfig.trackingSnapFreehand &&
          resolved.tracking?.snappedPoint
        ) {
          return {
            x: resolved.tracking.snappedPoint.x,
            y: resolved.tracking.snappedPoint.y,
            pressure: s.pressure,
          };
        }
        const sw = screenToWorld(s.clientX, s.clientY);
        return { x: sw.x, y: sw.y, pressure: s.pressure };
      });
      setInteraction((prev) => ({
        ...prev,
        draftPoints: [...(prev.draftPoints || []), ...appendedPoints],
      }));
      return;
    }

    if (interaction.mode === 'eraser') {
      setEraserCursor(world);
      sweepEraserTo(world, false);
      return;
    }

    if (
      interaction.mode === 'none' ||
      interaction.mode === 'draw-shape' ||
      interaction.mode === 'draw-line' ||
      interaction.mode === 'draw-text' ||
      interaction.mode === 'draw-cut' ||
      interaction.mode === 'marquee'
    ) {
      const dragBase =
        interaction.mode === 'draw-line' || interaction.mode === 'draw-shape'
          ? interaction.startWorld
          : arrayPickMode === 'path-draw-line' && arrayDrawPathStart
          ? arrayDrawPathStart
          : null;
      const baseWorld = cadSession.activeCommand ? getCadBasePoint(cadSession) : dragBase;

      if (
        cadConfig.osnapEnabled &&
        cadConfig.osnapModes.parallel &&
        (cadSession.activeCommand || dragBase)
      ) {
        const hoveredSeg = findNearestSegmentToPoint(
          world,
          visibleObjects,
          12 / Math.max(0.2, board.viewport.zoom)
        );
        if (hoveredSeg) {
          hoverRefSegmentRef.current = hoveredSeg;
        }
      }

      lastPointerClientRef.current = pending;

      const resolvedToolHint =
        activeTool === 'pen'
          ? 'free'
          : arrayPickMode === 'path-draw-line'
          ? 'line'
          : undefined;
      const resolved = resolvePointWithCad(
        { x: pending.clientX, y: pending.clientY },
        baseWorld,
        pending.shiftKey,
        false,
        resolvedToolHint
      );
      updateLiveCadCursor(resolved);
      scheduleAcquireDwellIfNeeded(baseWorld, resolvedToolHint);
      onCursorMove(resolved.world);

      if (activeTool === 'eraser') {
        setEraserCursor(world);
      } else if (eraserCursor) {
        setEraserCursor(null);
      }

      if (activeTool === 'cut' && interaction.mode === 'none') {
        if (pending.shiftKey !== cutShiftHeldRef.current) {
          cutShiftHeldRef.current = pending.shiftKey;
          setCutShiftHeld(pending.shiftKey);
        }
        const unlockedVisible = visibleObjects.filter((o) => !isObjLocked(o));
        const extBoundaries = toolOptions.cutExtendBoundaries ?? true;
        const tol = 14 / board.viewport.zoom;
        const res = pending.shiftKey
          ? computeCadExtendAtPoint(world, unlockedVisible, tol, nextZIndex, {
              extendBoundaries: extBoundaries,
            })
          : computeCadTrimAtPoint(world, unlockedVisible, tol, nextZIndex, {
              extendBoundaries: extBoundaries,
            });
        setTrimPreview(res?.preview ?? null);
      }

      if (
        activeTool === 'fill' &&
        (toolOptions.fillApplyMode ?? 'point') === 'point' &&
        interaction.mode === 'none'
      ) {
        const face = detectClosedRegionAtPoint(world, visibleObjects, board.layers, board.layerGroups);
        setFillPreview({
          face,
          status: face ? 'closed' : 'open',
          worldPt: world,
        });
      } else if (fillPreview) {
        setFillPreview(null);
      }

      if (interaction.mode === 'draw-cut') {
        const dragScreenDist = Math.hypot(
          pending.clientX - interaction.startClient.x,
          pending.clientY - interaction.startClient.y
        );
        if (dragScreenDist >= 6 && !cutDraggedRef.current) {
          cutDraggedRef.current = true;
          cutSweepActiveRef.current = true;
          setTrimPreview(null);
          onStartCutPass?.();
        }
        if (cutDraggedRef.current && cutSweepActiveRef.current) {
          const prevW = cutLastWorldRef.current ?? interaction.startWorld;
          cutLastWorldRef.current = world;
          const extBoundaries = toolOptions.cutExtendBoundaries ?? true;
          onCutSweepStep?.(prevW, world, 12 / board.viewport.zoom, extBoundaries);
        }
        setInteraction((prev) => ({
          ...prev,
          currentWorld: world,
          shiftKey: pending.shiftKey,
        }));
        return;
      }

      if (interaction.mode === 'draw-shape' || interaction.mode === 'draw-line') {
        setInteraction((prev) => ({
          ...prev,
          currentWorld: resolved.world,
          shiftKey: pending.shiftKey,
        }));
        return;
      }

      if (interaction.mode === 'marquee') {
        setInteraction((prev) => ({ ...prev, currentWorld: world }));
        return;
      }

      if (interaction.mode === 'draw-text') {
        const sx = snapValue(world.x, gSize, board.snapToGrid, snapOffsetX);
        const sy = snapValue(world.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(world.y));
        setInteraction((prev) => ({ ...prev, currentWorld: { x: sx, y: sy } }));
      }
      return;
    }

    if (interaction.mode === 'drag-objects' && interaction.initialObjects) {
      if (
        !hasMovedRef.current &&
        Math.hypot(
          pending.clientX - interaction.startClient.x,
          pending.clientY - interaction.startClient.y
        ) < 3
      ) {
        return;
      }
      hasMovedRef.current = true;
      const ids = Object.keys(interaction.initialObjects);
      // V1.11.8-7b: Marca una sola vez al iniciar el movimiento real para translucidez al arrastrar
      if (!draggingIdsRef.current) {
        const draggedSet = new Set(ids);
        draggingIdsRef.current = draggedSet;
        setDraggingIdSet(draggedSet);
      }
      lastPointerClientRef.current = {
        clientX: pending.clientX,
        clientY: pending.clientY,
        shiftKey: pending.shiftKey,
      };
      const resolved =
        cadConfig.trackingEnabled || cadConfig.osnapEnabled || cadConfig.ortho || cadConfig.polar
          ? resolvePointWithCad(
              { x: pending.clientX, y: pending.clientY },
              interaction.startWorld,
              pending.shiftKey,
              false,
              'free',
              ids
            )
          : null;
      if (resolved) {
        updateLiveCadCursor(resolved);
        scheduleAcquireDwellIfNeeded(interaction.startWorld, 'free', ids);
      }
      const useResolvedDelta = Boolean(
        resolved && (resolved.snap || resolved.tracking?.snappedPoint || resolved.guide)
      );
      let dx =
        (useResolvedDelta && resolved ? resolved.world.x : world.x) - interaction.startWorld.x;
      let dy =
        (useResolvedDelta && resolved ? resolved.world.y : world.y) - interaction.startWorld.y;

      // V1.11.8-11: Guías de alineación al arrastrar cuadros de texto, agrupaciones y ecuaciones
      const guideSession = dragGuideSessionRef.current;
      const guideSvg = dragGuidesSvgRef.current;
      const guideXLine = dragGuideXRef.current;
      const guideYLine = dragGuideYRef.current;
      let matchedXLine: { coord: number; minY: number; maxY: number } | null = null;
      let matchedYLine: { coord: number; minX: number; maxX: number } | null = null;

      if (guideSession && guideSession.candidates.length > 0) {
        try {
          const zoomNow = Math.max(0.15, liveViewportRef.current.zoom || 1);
          const tolWorld = 6 / zoomNow;
          const baseBox = guideSession.initBox;

          let evalDx = dx;
          let evalDy = dy;
          if (!useResolvedDelta && board.snapToGrid && ids.length > 0) {
            const firstInit = interaction.initialObjects[ids[0]];
            if (firstInit) {
              const sNx = snapValue(firstInit.x + dx, gSize, true, snapOffsetX);
              const sNy = snapValue(
                firstInit.y + dy,
                gSize,
                true,
                getSnapOffsetYForWorld(firstInit.y + dy)
              );
              evalDx = sNx - firstInit.x;
              evalDy = sNy - firstInit.y;
            }
          }

          const movedMinX = baseBox.x + evalDx;
          const movedCx = baseBox.x + baseBox.width / 2 + evalDx;
          const movedMaxX = baseBox.x + baseBox.width + evalDx;
          const movedMinY = baseBox.y + evalDy;
          const movedCy = baseBox.y + baseBox.height / 2 + evalDy;
          const movedMaxY = baseBox.y + baseBox.height + evalDy;

          let bestXDist = tolWorld;
          let bestSnapDx = 0;
          let bestXCand: (typeof guideSession.candidates)[number] | null = null;
          let bestXTarget = 0;

          let bestYDist = tolWorld;
          let bestSnapDy = 0;
          let bestYCand: (typeof guideSession.candidates)[number] | null = null;
          let bestYTarget = 0;

          const cands = guideSession.candidates;
          for (let i = 0; i < cands.length; i++) {
            const c = cands[i];
            const candXs = [c.minX, c.cx, c.maxX];
            const movedXs = [movedMinX, movedCx, movedMaxX];
            for (let a = 0; a < 3; a++) {
              for (let b = 0; b < 3; b++) {
                const diff = candXs[b] - movedXs[a];
                const ad = Math.abs(diff);
                if (ad < bestXDist) {
                  bestXDist = ad;
                  bestSnapDx = diff;
                  bestXTarget = candXs[b];
                  bestXCand = c;
                }
              }
            }

            const candYs = [c.minY, c.cy, c.maxY];
            const movedYs = [movedMinY, movedCy, movedMaxY];
            for (let a = 0; a < 3; a++) {
              for (let b = 0; b < 3; b++) {
                const diff = candYs[b] - movedYs[a];
                const ad = Math.abs(diff);
                if (ad < bestYDist) {
                  bestYDist = ad;
                  bestSnapDy = diff;
                  bestYTarget = candYs[b];
                  bestYCand = c;
                }
              }
            }
          }

          const canApplyMagneticSnap = !board.snapToGrid && !useResolvedDelta;
          if (bestXCand) {
            if (canApplyMagneticSnap) dx += bestSnapDx;
            const spanPad = 18 / zoomNow;
            const fMinY = movedMinY + (canApplyMagneticSnap ? 0 : 0);
            const fMaxY = movedMaxY;
            matchedXLine = {
              coord: bestXTarget,
              minY: Math.min(fMinY, bestXCand.minY) - spanPad,
              maxY: Math.max(fMaxY, bestXCand.maxY) + spanPad,
            };
          }
          if (bestYCand) {
            if (canApplyMagneticSnap) dy += bestSnapDy;
            const spanPad = 18 / zoomNow;
            const adjDx = canApplyMagneticSnap && bestXCand ? bestSnapDx : 0;
            const fMinX = movedMinX + adjDx;
            const fMaxX = movedMaxX + adjDx;
            matchedYLine = {
              coord: bestYTarget,
              minX: Math.min(fMinX, bestYCand.minX) - spanPad,
              maxX: Math.max(fMaxX, bestYCand.maxX) + spanPad,
            };
          }
        } catch {
          // Protege el arrastre fluido ante cualquier error de medición de guías
        }
      }

      if (guideSvg && guideXLine && guideYLine) {
        const zoomNow = Math.max(0.15, liveViewportRef.current.zoom || 1);
        const dashStr = `${(5 / zoomNow).toFixed(2)} ${(3.5 / zoomNow).toFixed(2)}`;
        const swStr = String((1.25 / zoomNow).toFixed(2));
        if (matchedXLine || matchedYLine) {
          guideSvg.style.display = 'block';
          if (matchedXLine) {
            guideXLine.style.display = 'block';
            guideXLine.setAttribute('x1', String(matchedXLine.coord));
            guideXLine.setAttribute('x2', String(matchedXLine.coord));
            guideXLine.setAttribute('y1', String(matchedXLine.minY));
            guideXLine.setAttribute('y2', String(matchedXLine.maxY));
            guideXLine.setAttribute('stroke-width', swStr);
            guideXLine.setAttribute('stroke-dasharray', dashStr);
          } else {
            guideXLine.style.display = 'none';
          }
          if (matchedYLine) {
            guideYLine.style.display = 'block';
            guideYLine.setAttribute('y1', String(matchedYLine.coord));
            guideYLine.setAttribute('y2', String(matchedYLine.coord));
            guideYLine.setAttribute('x1', String(matchedYLine.minX));
            guideYLine.setAttribute('x2', String(matchedYLine.maxX));
            guideYLine.setAttribute('stroke-width', swStr);
            guideYLine.setAttribute('stroke-dasharray', dashStr);
          } else {
            guideYLine.style.display = 'none';
          }
        } else {
          guideSvg.style.display = 'none';
        }
      }

      const dragPreview = dragPreviewRef.current;
      if (dragPreview && dragPreview.usesTransformPreview) {
        const stageEl = stageRef.current;
        const escapeAttr = (val: string) =>
          typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
            ? CSS.escape(val)
            : val.replace(/["\\]/g, '\\$&');
        let initMinX = Infinity;
        let initMinY = Infinity;
        let movedMinX = Infinity;
        let movedMinY = Infinity;

        for (let i = 0; i < ids.length; i++) {
          const id = ids[i];
          const init = interaction.initialObjects[id];
          if (!init) continue;
          const nx =
            useResolvedDelta || !board.snapToGrid
              ? init.x + dx
              : snapValue(init.x + dx, gSize, true, snapOffsetX);
          const ny =
            useResolvedDelta || !board.snapToGrid
              ? init.y + dy
              : snapValue(init.y + dy, gSize, true, getSnapOffsetYForWorld(init.y + dy));
          const ddx = nx - init.x;
          const ddy = ny - init.y;
          dragPreview.deltas.set(id, { dx: ddx, dy: ddy });

          if (init.x < initMinX) initMinX = init.x;
          if (init.y < initMinY) initMinY = init.y;
          if (nx < movedMinX) movedMinX = nx;
          if (ny < movedMinY) movedMinY = ny;

          if (stageEl) {
            const escapedId = escapeAttr(id);
            const objKey = `obj:${id}`;
            let objEntry = dragPreview.nodes.get(objKey);
            if (!objEntry || !objEntry.el.isConnected) {
              const el = stageEl.querySelector<HTMLElement>(`[data-canvas-obj-id="${escapedId}"]`);
              if (el) {
                objEntry = {
                  el,
                  baseTransform: el.style.transform || '',
                  baseWillChange: el.style.willChange || '',
                };
                el.style.willChange = 'transform';
                dragPreview.nodes.set(objKey, objEntry);
              }
            }
            if (objEntry) {
              objEntry.el.style.transform = objEntry.baseTransform
                ? `translate3d(${ddx}px, ${ddy}px, 0) ${objEntry.baseTransform}`
                : `translate3d(${ddx}px, ${ddy}px, 0)`;
            }

            const selKey = `sel:${id}`;
            let selEntry = dragPreview.nodes.get(selKey);
            if (!selEntry || !selEntry.el.isConnected) {
              const selEl = stageEl.querySelector<HTMLElement>(`[data-sel-obj-id="${escapedId}"]`);
              if (selEl) {
                selEntry = {
                  el: selEl,
                  baseTransform: selEl.style.transform || '',
                  baseWillChange: selEl.style.willChange || '',
                };
                selEl.style.willChange = 'transform';
                dragPreview.nodes.set(selKey, selEntry);
              }
            }
            if (selEntry) {
              selEntry.el.style.transform = selEntry.baseTransform
                ? `translate3d(${ddx}px, ${ddy}px, 0) ${selEntry.baseTransform}`
                : `translate3d(${ddx}px, ${ddy}px, 0)`;
            }
          }
        }

        if (ids.length > 1 && stageEl && Number.isFinite(initMinX) && Number.isFinite(movedMinX)) {
          if (!dragPreview.groupEl || !dragPreview.groupEl.isConnected) {
            const grpEl = stageEl.querySelector<HTMLElement>('[data-group-sel-frame="true"]');
            if (grpEl) {
              dragPreview.groupEl = grpEl;
              dragPreview.groupBaseTransform = grpEl.style.transform || '';
              dragPreview.groupBaseWillChange = grpEl.style.willChange || '';
              grpEl.style.willChange = 'transform';
            }
          }
          if (dragPreview.groupEl) {
            const gdx = movedMinX - initMinX;
            const gdy = movedMinY - initMinY;
            dragPreview.groupEl.style.transform = dragPreview.groupBaseTransform
              ? `translate3d(${gdx}px, ${gdy}px, 0) ${dragPreview.groupBaseTransform}`
              : `translate3d(${gdx}px, ${gdy}px, 0)`;
          }
        }
        return;
      }

      onUpdateObjects(
        ids,
        (obj) => {
          const init = interaction.initialObjects![obj.id];
          if (!init) return obj;
          const nx =
            useResolvedDelta || !board.snapToGrid
              ? init.x + dx
              : snapValue(init.x + dx, gSize, true, snapOffsetX);
          const ny =
            useResolvedDelta || !board.snapToGrid
              ? init.y + dy
              : snapValue(init.y + dy, gSize, true, getSnapOffsetYForWorld(init.y + dy));
          if (
            obj.type === 'dimension' &&
            init.dimAnchoredExternal &&
            init.initialDimension &&
            init.dimInitHandle
          ) {
            return applyDimensionManualOffsetDrag(
              init.initialDimension,
              { x: init.dimInitHandle.x + dx, y: init.dimInitHandle.y + dy },
              cadConfig,
              {
                shiftKey: pending.shiftKey,
                lockLinearAxis: init.dimLockLinearAxis,
              }
            );
          }
          if (obj.type === 'dimension' && init.p1 && init.p2 && init.offsetPt) {
            const ddx = nx - init.x;
            const ddy = ny - init.y;
            return {
              ...obj,
              x: nx,
              y: ny,
              p1: { x: init.p1.x + ddx, y: init.p1.y + ddy },
              p2: { x: init.p2.x + ddx, y: init.p2.y + ddy },
              p3: init.p3 ? { x: init.p3.x + ddx, y: init.p3.y + ddy } : undefined,
              offsetPt: { x: init.offsetPt.x + ddx, y: init.offsetPt.y + ddy },
            };
          }
          return {
            ...obj,
            x: nx,
            y: ny,
          };
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'resize' &&
      interaction.targetId &&
      interaction.handleDir &&
      interaction.initialObjects
    ) {
      const init = interaction.initialObjects[interaction.targetId];
      if (!init) return;
      hasMovedRef.current = true;
      const dx = world.x - interaction.startWorld.x;
      const dy = world.y - interaction.startWorld.y;
      const dir = interaction.handleDir;
      let nextX = init.x;
      let nextY = init.y;
      let nextW = init.width;
      let nextH = init.height;
      let flippedX = false;
      let flippedY = false;

      if (dir.includes('e')) {
        const rawW = init.width + dx;
        if (init.isShape && rawW < 0) {
          flippedX = true;
          nextW = Math.max(20, -rawW);
          nextX = init.x - nextW;
        } else {
          nextW = Math.max(20, rawW);
        }
      }
      if (dir.includes('s')) {
        const rawH = init.height + dy;
        if (init.isShape && rawH < 0) {
          flippedY = true;
          nextH = Math.max(20, -rawH);
          nextY = init.y - nextH;
        } else {
          nextH = Math.max(20, rawH);
        }
      }
      if (dir.includes('w')) {
        const rawW = init.width - dx;
        if (init.isShape && rawW < 0) {
          flippedX = true;
          nextW = Math.max(20, -rawW);
          nextX = init.x + init.width;
        } else {
          const candW = Math.max(20, rawW);
          nextX = init.x + (init.width - candW);
          nextW = candW;
        }
      }
      if (dir.includes('n')) {
        const rawH = init.height - dy;
        if (init.isShape && rawH < 0) {
          flippedY = true;
          nextH = Math.max(20, -rawH);
          nextY = init.y + init.height;
        } else {
          const candH = Math.max(20, rawH);
          nextY = init.y + (init.height - candH);
          nextH = candH;
        }
      }

      if (
        pending.shiftKey &&
        (dir === 'nw' || dir === 'ne' || dir === 'se' || dir === 'sw')
      ) {
        const ratio = init.height / Math.max(1, init.width);
        nextH = Math.max(20, Math.round(nextW * ratio));
        if (dir.includes('n') && !flippedY) {
          nextY = init.y + (init.height - nextH);
        } else if (dir.includes('s') && flippedY) {
          nextY = init.y - nextH;
        }
      }

      let enforcedMinTextHeight = resizeTextMinHeightRef.current;
      let liveMeasuredTextHeight: number | null = null;
      const objHost = stageRef.current?.querySelector(
        `[data-canvas-obj-id="${interaction.targetId}"]`
      ) as HTMLElement | null;
      const measureEl = objHost?.querySelector(
        '[data-rt-content-measure="true"]'
      ) as HTMLElement | null;
      if (measureEl) {
        const clampedPreviewW = Math.max(24, nextW);
        const prevHostW = objHost ? objHost.style.width : '';
        const prevHostMinW = objHost ? objHost.style.minWidth : '';
        const prevHostMaxW = objHost ? objHost.style.maxWidth : '';
        const prevHostMinH = objHost ? objHost.style.minHeight : '';
        const prevMeasureW = measureEl.style.width;
        const prevMeasureMinW = measureEl.style.minWidth;
        const prevMeasureMaxW = measureEl.style.maxWidth;
        try {
          const wPx = `${clampedPreviewW}px`;
          if (objHost) {
            objHost.style.width = wPx;
            objHost.style.minWidth = '0px';
            objHost.style.maxWidth = 'none';
            objHost.style.minHeight = '28px';
          }
          measureEl.style.width = wPx;
          measureEl.style.minWidth = '0px';
          measureEl.style.maxWidth = 'none';
          liveMeasuredTextHeight = Math.max(28, Math.ceil(measureEl.offsetHeight));
          enforcedMinTextHeight = liveMeasuredTextHeight;
        } finally {
          if (objHost) {
            objHost.style.width = prevHostW;
            objHost.style.minWidth = prevHostMinW;
            objHost.style.maxWidth = prevHostMaxW;
            objHost.style.minHeight = prevHostMinH;
          }
          measureEl.style.width = prevMeasureW;
          measureEl.style.minWidth = prevMeasureMinW;
          measureEl.style.maxWidth = prevMeasureMaxW;
        }
      }

      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          const sx = nextW / Math.max(1, init.width);
          const sy = nextH / Math.max(1, init.height);
          const updatedBase = {
            ...obj,
            x: snapValue(nextX, gSize, board.snapToGrid, snapOffsetX),
            y: snapValue(nextY, gSize, board.snapToGrid, getSnapOffsetYForWorld(nextY)),
            width: nextW,
            height: nextH,
          };
          if (updatedBase.type === 'shape') {
            return {
              ...updatedBase,
              customVertices: init.customVertices?.map((p) => ({ x: p.x * sx, y: p.y * sy })),
              customPoints: init.customPoints?.map((p) => ({ x: p.x * sx, y: p.y * sy })),
              flipX: flippedX ? !init.flipX : init.flipX,
              flipY: flippedY ? !init.flipY : init.flipY,
            };
          }
          if (updatedBase.type === 'line') {
            return {
              ...updatedBase,
              startPoint: init.startPoint
                ? { x: init.startPoint.x * sx, y: init.startPoint.y * sy }
                : updatedBase.startPoint,
              endPoint: init.endPoint
                ? { x: init.endPoint.x * sx, y: init.endPoint.y * sy }
                : updatedBase.endPoint,
              controlPoint: init.controlPoint
                ? { x: init.controlPoint.x * sx, y: init.controlPoint.y * sy }
                : updatedBase.controlPoint,
            };
          }
          if (updatedBase.type === 'text') {
            // V1.11.15: Altura acoplada en tiempo real al contenido real al ensanchar/estrechar (crece y encoge sin espacio muerto)
            const touchedWidth = dir.includes('e') || dir.includes('w');
            const clampedW = Math.max(24, nextW);
            const clampedH = liveMeasuredTextHeight ?? Math.max(28, enforcedMinTextHeight);
            const adjustedX = dir.includes('w')
              ? snapValue(init.x + (init.width - clampedW), gSize, board.snapToGrid, snapOffsetX)
              : init.x;
            const adjustedY = dir.includes('n')
              ? init.y + (init.height - clampedH)
              : init.y;
            const nextMode = touchedWidth ? 'fixed' : resolveTextWidthMode(updatedBase);
            return {
              ...updatedBase,
              x: adjustedX,
              y: adjustedY,
              width: clampedW,
              height: clampedH,
              widthMode: nextMode,
              autoWidth: nextMode === 'auto',
            };
          }
          if (updatedBase.type === 'table') {
            // V1.11.10-9: Escalado desde dimensiones iniciales para evitar deriva al encoger y regresar
            const curTable = updatedBase as TableObject;
            const scaled = scaleTableFromInitial(
              init.tableColWidths || curTable.colWidths,
              init.tableRowHeights || curTable.rowHeights,
              curTable,
              nextW,
              nextH,
              init.tableMinRowHeights
            );
            const anchoredX = dir.includes('w') ? init.x + (init.width - scaled.width) : scaled.x;
            const anchoredY = dir.includes('n') ? init.y + (init.height - scaled.height) : scaled.y;
            return {
              ...scaled,
              x: anchoredX,
              y: anchoredY,
            };
          }
          if (updatedBase.type === 'equation') {
            const baseFontSize = init.fontSize ?? updatedBase.fontSize ?? 12;
            const scaleRatio = Math.max(0.25, Math.min(8, Math.max(sx, sy)));
            return {
              ...updatedBase,
              fontSize: Math.max(8, Math.min(96, Math.round(baseFontSize * scaleRatio))),
            };
          }
          return updatedBase;
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'drag-vertex' &&
      interaction.targetId &&
      interaction.vertexIndex !== undefined &&
      interaction.initialWorldVertices
    ) {
      hasMovedRef.current = true;
      const targetVertIdx = interaction.vertexIndex;
      const baseVtx =
        interaction.vertexMode === 'polyline' && targetVertIdx > 0
          ? interaction.initialWorldVertices[targetVertIdx - 1]
          : interaction.initialWorldVertices[targetVertIdx];
      const vtxTool: HerramientaResolucionPunto =
        interaction.vertexMode === 'polyline' ? 'pline' : 'free';
      lastPointerClientRef.current = {
        clientX: pending.clientX,
        clientY: pending.clientY,
        shiftKey: pending.shiftKey,
      };
      let vtxSelfSnap: SelfSnapGeometry | null = null;
      if (
        (interaction.vertexMode === 'polyline' || interaction.vertexMode === 'polygon') &&
        interaction.initialWorldVertices.length >= 2
      ) {
        const initVerts = interaction.initialWorldVertices;
        const isClosed = interaction.vertexMode === 'polygon';
        const segCount = isClosed ? initVerts.length : initVerts.length - 1;
        const ownVertices: { point: Point2D; isStart?: boolean }[] = [];
        for (let i = 0; i < initVerts.length; i++) {
          if (i === targetVertIdx) continue;
          ownVertices.push({
            point: initVerts[i],
            isStart:
              interaction.vertexMode === 'polyline' &&
              initVerts.length >= 4 &&
              (i === 0 || (targetVertIdx === 0 && i === initVerts.length - 1)),
          });
        }
        const ownSegments: [Point2D, Point2D][] = [];
        for (let i = 0; i < segCount; i++) {
          const nextIdx = (i + 1) % initVerts.length;
          if (i === targetVertIdx || nextIdx === targetVertIdx) continue;
          if (
            Math.hypot(initVerts[nextIdx].x - initVerts[i].x, initVerts[nextIdx].y - initVerts[i].y) >
            1e-3
          ) {
            ownSegments.push([initVerts[i], initVerts[nextIdx]]);
          }
        }
        vtxSelfSnap = {
          objectId: interaction.targetId,
          vertices: ownVertices,
          segments: ownSegments,
        };
      }
      const resolvedVtx = resolvePointWithCad(
        { x: pending.clientX, y: pending.clientY },
        baseVtx,
        pending.shiftKey,
        false,
        vtxTool,
        [interaction.targetId],
        vtxSelfSnap
      );
      updateLiveCadCursor(resolvedVtx);
      scheduleAcquireDwellIfNeeded(baseVtx, vtxTool, [interaction.targetId], vtxSelfSnap);
      const sx = resolvedVtx.world.x;
      const sy = resolvedVtx.world.y;
      const updatedVerts = interaction.initialWorldVertices.map((pt, i) =>
        i === targetVertIdx ? { x: sx, y: sy } : pt
      );
      if (interaction.vertexMode === 'polyline') {
        dragVertexLatestRef.current = {
          id: interaction.targetId,
          verts: updatedVerts,
          targetVertIdx,
        };
      } else {
        dragVertexLatestRef.current = null;
      }

      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          if (obj.type !== 'shape') return obj;
          if (
            interaction.vertexMode === 'solid-3d' &&
            interaction.solidHandle &&
            interaction.initialObjects?.[obj.id]
          ) {
            const init = interaction.initialObjects[obj.id];
            const hMeta = interaction.solidHandle;
            const pad = obj.strokeWidth / 2 + 2;
            const minIW = Math.max(8, 24 - pad * 2);
            const minIH = Math.max(8, 24 - pad * 2);
            const isRotated = Math.abs(init.rotation || 0) >= 1e-4;
            const targetPt = isRotated
              ? (() => {
                  const lp = worldToLocal({ x: sx, y: sy }, init);
                  return { x: init.x + lp.x, y: init.y + lp.y };
                })()
              : { x: sx, y: sy };

            let nx = init.x;
            let ny = init.y;
            let nw = init.width;
            let nh = init.height;
            let nextFlipX = Boolean(init.flipX);
            let nextFlipY = Boolean(init.flipY);

            if (hMeta.roleX === 'left') {
              const rightEdge = init.x + init.width;
              const innerRight = rightEdge - pad;
              const denomX = Math.max(0.15, 1 - hMeta.alphaX);
              const signedIW = (innerRight - targetPt.x) / denomX;
              if (signedIW < 0) {
                nextFlipX = !init.flipX;
                const nextIW = Math.max(minIW, (targetPt.x - innerRight) / denomX);
                nw = nextIW + pad * 2;
                nx = innerRight - pad;
              } else {
                const nextIW = Math.max(minIW, signedIW);
                nw = nextIW + pad * 2;
                nx = rightEdge - nw;
              }
            } else if (hMeta.roleX === 'right') {
              const innerLeft = init.x + pad;
              const denomX = Math.max(0.15, hMeta.alphaX);
              const signedIW = (targetPt.x - innerLeft) / denomX;
              if (signedIW < 0) {
                nextFlipX = !init.flipX;
                const nextIW = Math.max(minIW, (innerLeft - targetPt.x) / denomX);
                nw = nextIW + pad * 2;
                nx = innerLeft + pad - nw;
              } else {
                const nextIW = Math.max(minIW, signedIW);
                nw = nextIW + pad * 2;
              }
            }

            if (hMeta.roleY === 'top') {
              const bottomEdge = init.y + init.height;
              const innerBottom = bottomEdge - pad;
              const denomY = Math.max(0.15, 1 - hMeta.alphaY);
              const signedIH = (innerBottom - targetPt.y) / denomY;
              if (signedIH < 0) {
                nextFlipY = !init.flipY;
                const nextIH = Math.max(minIH, (targetPt.y - innerBottom) / denomY);
                nh = nextIH + pad * 2;
                ny = innerBottom - pad;
              } else {
                const nextIH = Math.max(minIH, signedIH);
                nh = nextIH + pad * 2;
                ny = bottomEdge - nh;
              }
            } else if (hMeta.roleY === 'bottom') {
              const innerTop = init.y + pad;
              const denomY = Math.max(0.15, hMeta.alphaY);
              const signedIH = (targetPt.y - innerTop) / denomY;
              if (signedIH < 0) {
                nextFlipY = !init.flipY;
                const nextIH = Math.max(minIH, (innerTop - targetPt.y) / denomY);
                nh = nextIH + pad * 2;
                ny = innerTop + pad - nh;
              } else {
                const nextIH = Math.max(minIH, signedIH);
                nh = nextIH + pad * 2;
              }
            }

            let finalX = nx;
            let finalY = ny;
            if (isRotated) {
              const rad = ((init.rotation || 0) * Math.PI) / 180;
              const cos = Math.cos(rad);
              const sin = Math.sin(rad);
              const dCx = nx + nw / 2 - (init.x + init.width / 2);
              const dCy = ny + nh / 2 - (init.y + init.height / 2);
              const wCx = init.x + init.width / 2 + (dCx * cos - dCy * sin);
              const wCy = init.y + init.height / 2 + (dCx * sin + dCy * cos);
              finalX = wCx - nw / 2;
              finalY = wCy - nh / 2;
            }

            return {
              ...obj,
              x: finalX,
              y: finalY,
              width: nw,
              height: nh,
              flipX: nextFlipX,
              flipY: nextFlipY,
            };
          }
          if (interaction.vertexMode === 'ellipse-cardinal' && interaction.initialObjects?.[obj.id]) {
            const init = interaction.initialObjects[obj.id];
            const pad = obj.strokeWidth / 2 + 2;
            let nx = init.x;
            let ny = init.y;
            let nw = init.width;
            let nh = init.height;
            if (targetVertIdx === 0) {
              const bot = init.y + init.height;
              ny = Math.min(bot - 20, sy - pad);
              nh = bot - ny;
            } else if (targetVertIdx === 1) {
              nw = Math.max(20, sx + pad - init.x);
            } else if (targetVertIdx === 2) {
              nh = Math.max(20, sy + pad - init.y);
            } else if (targetVertIdx === 3) {
              const right = init.x + init.width;
              nx = Math.min(right - 20, sx - pad);
              nw = right - nx;
            }
            return { ...obj, x: nx, y: ny, width: nw, height: nh };
          }
          if (interaction.vertexMode === 'polyline') {
            return buildPolylineShapeFromWorldPoints(obj, updatedVerts, obj.id, obj.zIndex);
          }
          if (interaction.vertexMode === 'curve') {
            const pad = obj.strokeWidth / 2 + 2;
            let minX = Infinity;
            let minY = Infinity;
            let maxX = -Infinity;
            let maxY = -Infinity;
            for (const p of updatedVerts) {
              minX = Math.min(minX, p.x);
              minY = Math.min(minY, p.y);
              maxX = Math.max(maxX, p.x);
              maxY = Math.max(maxY, p.y);
            }
            const x = minX - pad;
            const y = minY - pad;
            return {
              ...obj,
              shapeKind: 'curve',
              x,
              y,
              width: Math.max(16, maxX - minX + pad * 2),
              height: Math.max(16, maxY - minY + pad * 2),
              rotation: 0,
              customPoints: updatedVerts.map((p) => ({ x: p.x - x, y: p.y - y })),
            };
          }
          return buildShapeObjectFromWorldPolygon(obj, updatedVerts, obj.id, obj.zIndex);
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'drag-line-point' &&
      interaction.targetId &&
      interaction.linePointRole &&
      interaction.initialLinePoints
    ) {
      hasMovedRef.current = true;
      const initPts = interaction.initialLinePoints;
      const anchor =
        interaction.linePointRole === 'start'
          ? initPts.end
          : interaction.linePointRole === 'end'
          ? initPts.start
          : null;
      const lpTool: HerramientaResolucionPunto =
        interaction.linePointRole === 'control' ? 'free' : 'line';
      lastPointerClientRef.current = {
        clientX: pending.clientX,
        clientY: pending.clientY,
        shiftKey: pending.shiftKey,
      };
      const resolvedLp = resolvePointWithCad(
        { x: pending.clientX, y: pending.clientY },
        anchor,
        pending.shiftKey,
        false,
        lpTool,
        [interaction.targetId]
      );
      updateLiveCadCursor(resolvedLp);
      scheduleAcquireDwellIfNeeded(anchor, lpTool, [interaction.targetId]);

      let nextX = resolvedLp.world.x;
      let nextY = resolvedLp.world.y;

      if (
        pending.shiftKey &&
        anchor &&
        interaction.linePointRole !== 'control' &&
        !resolvedLp.snap &&
        !resolvedLp.tracking?.snappedPoint
      ) {
        const dx = nextX - anchor.x;
        const dy = nextY - anchor.y;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const snapAng = Math.round((Math.atan2(dy, dx) * 180) / Math.PI / 15) * (Math.PI / 12);
          nextX = anchor.x + len * Math.cos(snapAng);
          nextY = anchor.y + len * Math.sin(snapAng);
        }
      }

      const movedPt = { x: nextX, y: nextY };
      const s = interaction.linePointRole === 'start' ? movedPt : initPts.start;
      const end = interaction.linePointRole === 'end' ? movedPt : initPts.end;
      const ctrl = interaction.linePointRole === 'control' ? movedPt : initPts.control;

      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          if (obj.type !== 'line') return obj;
          return buildLineObjectFromWorldEndpoints(obj, s, end, obj.id, obj.zIndex, ctrl);
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'drag-arc-sagitta' &&
      interaction.targetId &&
      interaction.arcEndpoints
    ) {
      hasMovedRef.current = true;
      const { start, end, fallbackSign } = interaction.arcEndpoints;
      lastPointerClientRef.current = {
        clientX: pending.clientX,
        clientY: pending.clientY,
        shiftKey: pending.shiftKey,
      };
      const resolvedSag = resolvePointWithCad(
        { x: pending.clientX, y: pending.clientY },
        null,
        pending.shiftKey,
        false,
        'free',
        [interaction.targetId]
      );
      updateLiveCadCursor(resolvedSag);
      scheduleAcquireDwellIfNeeded(null, 'free', [interaction.targetId]);
      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          if (obj.type !== 'shape' || obj.shapeKind !== 'arc') return obj;
          return solveArcCurvatureFromEndpoints(start, end, resolvedSag.world, obj, fallbackSign).shape;
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'drag-dimension-offset' &&
      interaction.targetId &&
      interaction.initialDimension
    ) {
      hasMovedRef.current = true;
      const initDim = interaction.initialDimension;
      lastPointerClientRef.current = {
        clientX: pending.clientX,
        clientY: pending.clientY,
        shiftKey: pending.shiftKey,
      };
      const resolvedDimOff = resolvePointWithCad(
        { x: pending.clientX, y: pending.clientY },
        null,
        pending.shiftKey,
        false,
        'free',
        [interaction.targetId]
      );
      updateLiveCadCursor(resolvedDimOff);
      scheduleAcquireDwellIfNeeded(null, 'free', [interaction.targetId]);
      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          if (obj.type !== 'dimension') return obj;
          return applyDimensionManualOffsetDrag(initDim, resolvedDimOff.world, cadConfig, {
            shiftKey: pending.shiftKey,
            lockLinearAxis: interaction.dimLockLinearAxis,
          });
        },
        false
      );
      return;
    }

    // V1.11.9-14: Arrastra horizontalmente la etiqueta de cota sin mover líneas ni provocar re-renders fuera del rAF
    if (
      interaction.mode === 'drag-dimension-text' &&
      interaction.targetId &&
      interaction.initialDimension
    ) {
      hasMovedRef.current = true;
      const initDim = interaction.initialDimension;
      const deltaWorldX = world.x - interaction.startWorld.x;
      let rawNextOffsetX = (initDim.textOffsetX ?? 0) + deltaWorldX;
      if (pending.shiftKey) {
        rawNextOffsetX = Math.round(rawNextOffsetX / 10) * 10;
      }
      onUpdateObjects(
        [interaction.targetId],
        (obj) => {
          if (obj.type !== 'dimension') return obj;
          return withDimensionTextOffsetX(initDim, rawNextOffsetX, cadConfig);
        },
        false
      );
      return;
    }

    if (interaction.mode === 'rotate' && interaction.targetId && interaction.initialObjects) {
      const init = interaction.initialObjects[interaction.targetId];
      if (!init) return;
      hasMovedRef.current = true;
      const cx = init.x + init.width / 2;
      const cy = init.y + init.height / 2;
      const angleRad = Math.atan2(world.y - cy, world.x - cx);
      let deg = (angleRad * 180) / Math.PI + 90;
      if (pending.shiftKey) {
        deg = Math.round(deg / 15) * 15;
      }
      onUpdateObjects(
        [interaction.targetId],
        (obj) => ({ ...obj, rotation: Math.round(deg) }),
        false
      );
      return;
    }

    if (
      interaction.mode === 'group-resize' &&
      interaction.handleDir &&
      interaction.groupBox &&
      interaction.groupFullObjects
    ) {
      hasMovedRef.current = true;
      const initBox = interaction.groupBox;
      const dx = world.x - interaction.startWorld.x;
      const dy = world.y - interaction.startWorld.y;
      const dir = interaction.handleDir;
      let nextX = initBox.x;
      let nextY = initBox.y;
      let nextW = initBox.width;
      let nextH = initBox.height;

      if (dir.includes('e')) {
        nextW = Math.max(20, initBox.width + dx);
      }
      if (dir.includes('s')) {
        nextH = Math.max(20, initBox.height + dy);
      }
      if (dir.includes('w')) {
        const candW = Math.max(20, initBox.width - dx);
        nextX = initBox.x + (initBox.width - candW);
        nextW = candW;
      }
      if (dir.includes('n')) {
        const candH = Math.max(20, initBox.height - dy);
        nextY = initBox.y + (initBox.height - candH);
        nextH = candH;
      }

      if (
        pending.shiftKey &&
        (dir === 'nw' || dir === 'ne' || dir === 'se' || dir === 'sw')
      ) {
        const ratio = initBox.height / Math.max(1, initBox.width);
        nextH = Math.max(20, nextW * ratio);
        if (dir.includes('n')) {
          nextY = initBox.y + (initBox.height - nextH);
        }
      }

      const nextBox: WorldBoxRect = {
        x: nextX,
        y: nextY,
        width: nextW,
        height: nextH,
      };
      const ids = Object.keys(interaction.groupFullObjects);
      onUpdateObjects(
        ids,
        (obj) => {
          const initObj = interaction.groupFullObjects![obj.id];
          if (!initObj) return obj;
          return scaleCanvasObjectInBox(
            initObj,
            initBox,
            nextBox,
            cadConfig,
            true,
            interaction.groupFullObjects
          );
        },
        false
      );
      return;
    }

    if (
      interaction.mode === 'group-rotate' &&
      interaction.groupPivot &&
      interaction.groupFullObjects
    ) {
      hasMovedRef.current = true;
      const pivot = interaction.groupPivot;
      const startAng = Math.atan2(
        interaction.startWorld.y - pivot.y,
        interaction.startWorld.x - pivot.x
      );
      const currAng = Math.atan2(world.y - pivot.y, world.x - pivot.x);
      let deltaDeg = ((currAng - startAng) * 180) / Math.PI;
      while (deltaDeg > 180) deltaDeg -= 360;
      while (deltaDeg < -180) deltaDeg += 360;
      if (pending.shiftKey) {
        deltaDeg = Math.round(deltaDeg / 15) * 15;
      } else {
        deltaDeg = Math.round(deltaDeg * 10) / 10;
      }
      setInteraction((prev) =>
        prev.mode === 'group-rotate' ? { ...prev, groupDeltaDeg: deltaDeg } : prev
      );
      const ids = Object.keys(interaction.groupFullObjects);
      onUpdateObjects(
        ids,
        (obj) => {
          const initObj = interaction.groupFullObjects![obj.id];
          if (!initObj) return obj;
          return rotateCanvasObjectAroundPivot(initObj, pivot, deltaDeg, cadConfig);
        },
        false
      );
    }
  };

  // Procesa la previsualización o arrastre agrupado por fotograma (rAF)
  processPendingMoveRef.current = () => {
    const pending = pendingPointerMoveRef.current;
    if (!pending) return;
    pendingPointerMoveRef.current = null;
    if (isPerfMonitorEnabled()) {
      const t0 = performance.now();
      executeImmediateInteractiveMove(pending);
      recordPerfAction('canvasRender', performance.now() - t0);
    } else {
      executeImmediateInteractiveMove(pending);
    }
  };

  // Recalcula previsualización, arrastre y rastreo RAS cuando la rueda desplaza o hace zoom sin mover el ratón
  executeMoveForWheelRef.current = () => {
    const last = lastPointerClientRef.current;
    if (!last || interaction.mode === 'pan') return;
    if (
      interaction.mode !== 'none' ||
      Boolean(cadSession.activeCommand) ||
      activeTool === 'cut' ||
      activeTool === 'fill' ||
      activeTool === 'eraser'
    ) {
      executeImmediateInteractiveMove({
        clientX: last.clientX,
        clientY: last.clientY,
        shiftKey: last.shiftKey,
      });
    } else {
      const resolved = resolvePointWithCad(
        { x: last.clientX, y: last.clientY },
        null,
        last.shiftKey,
        false,
        activeTool === 'pen' ? 'free' : undefined
      );
      onCursorMove(resolved.world);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (rect) {
      onPointerStageMove?.({ x: e.clientX - rect.left, y: e.clientY - rect.top });
    }
    // V1.11.8-9: Registra coordenada mundial actual del puntero exclusivamente mediante ref en App
    onCursorWorldChange?.(screenToWorld(e.clientX, e.clientY));
    if (areaExportMode && areaDrag) {
      setAreaDrag((prev) =>
        prev ? { ...prev, currentClient: { x: e.clientX, y: e.clientY } } : prev
      );
      return;
    }

    const pressure =
      interaction.mode === 'pen'
        ? pressureSensitivity && e.pressure > 0
          ? e.pressure
          : 0.5
        : undefined;
    const sample = {
      clientX: e.clientX,
      clientY: e.clientY,
      shiftKey: e.shiftKey,
      pressure,
    };

    const scheduleSingleRaf = () => {
      if (interaction.mode === 'pen') {
        pendingPenSamplesRef.current.push({
          clientX: sample.clientX,
          clientY: sample.clientY,
          shiftKey: sample.shiftKey,
          pressure: sample.pressure ?? 0.5,
        });
      }
      pendingPointerMoveRef.current = sample;
      if (rafMoveRef.current === null) {
        rafMoveRef.current = requestAnimationFrame(() => {
          rafMoveRef.current = null;
          processPendingMoveRef.current();
        });
      }
    };

    const legacyMoveFallback = () => {
      if (
        interaction.mode === 'none' ||
        interaction.mode === 'draw-shape' ||
        interaction.mode === 'draw-line' ||
        interaction.mode === 'draw-text' ||
        interaction.mode === 'draw-cut' ||
        interaction.mode === 'marquee'
      ) {
        pendingPointerMoveRef.current = sample;
        if (rafMoveRef.current === null) {
          rafMoveRef.current = requestAnimationFrame(() => {
            rafMoveRef.current = null;
            processPendingMoveRef.current();
          });
        }
        return;
      }
      executeImmediateInteractiveMove(sample);
    };

    // OPT: 2.1 — Coalescencia en un único ciclo requestAnimationFrame con respaldo automático
    safeRunOpt('rafCycle', scheduleSingleRaf, legacyMoveFallback);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    // Garantiza la liberación del puntero incluso ante retornos tempranos
    releaseCapturedPointer(e.currentTarget, e.pointerId);

    // Cancela cualquier rAF pendiente para resolver el punto final de forma síncrona y exacta
    const pendingBeforeUp = pendingPointerMoveRef.current;
    const pendingPenTail = pendingPenSamplesRef.current;
    if (rafMoveRef.current !== null) {
      cancelAnimationFrame(rafMoveRef.current);
      rafMoveRef.current = null;
    }
    pendingPointerMoveRef.current = null;
    pendingPenSamplesRef.current = [];

    if (areaExportMode && areaDrag) {
      const stageRect = stageRef.current?.getBoundingClientRect();
      const x1 = Math.min(areaDrag.startClient.x, areaDrag.currentClient.x);
      const y1 = Math.min(areaDrag.startClient.y, areaDrag.currentClient.y);
      const x2 = Math.max(areaDrag.startClient.x, areaDrag.currentClient.x);
      const y2 = Math.max(areaDrag.startClient.y, areaDrag.currentClient.y);
      setAreaDrag(null);
      if (stageRect && x2 - x1 >= 10 && y2 - y1 >= 10) {
        onCompleteAreaExport({
          x: Math.max(0, x1 - stageRect.left),
          y: Math.max(0, y1 - stageRect.top),
          width: Math.min(stageRect.width, x2 - stageRect.left) - Math.max(0, x1 - stageRect.left),
          height: Math.min(stageRect.height, y2 - stageRect.top) - Math.max(0, y1 - stageRect.top),
        });
      }
      return;
    }

    if (interaction.mode === 'none') return;

    if (interaction.mode === 'pen' && interaction.draftPoints && interaction.draftPoints.length > 0) {
      // OPT: 2.1 — Incorpora muestras finales del búfer antes de cerrar el trazo
      const flushedTail = pendingPenTail.map((s) => {
        const w = screenToWorld(s.clientX, s.clientY);
        return { x: w.x, y: w.y, pressure: s.pressure };
      });
      const pts =
        flushedTail.length > 0 ? [...interaction.draftPoints, ...flushedTail] : interaction.draftPoints;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const p of pts) {
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      const w = Math.max(8, maxX - minX);
      const h = Math.max(8, maxY - minY);
      const localPts = pts.map((p) => ({
        x: p.x - minX,
        y: p.y - minY,
        pressure: p.pressure,
      }));
      const toolByLayer = getEffectiveToolByLayer(toolOptions);
      const isHighlighter = Boolean(toolOptions.penHighlighter);
      const strokeByLayer = isHighlighter
        ? { color: false, strokeStyle: false, strokeWidth: false, opacity: false }
        : { ...toolByLayer };
      const strokeObj: StrokeObject = {
        id: uid('str'),
        type: 'stroke',
        layerId: board.activeLayerId,
        x: minX,
        y: minY,
        width: w,
        height: h,
        rotation: 0,
        opacity:
          strokeByLayer.opacity && activeLayer
            ? resolveLayerOpacity(activeLayer)
            : toolOptions.penOpacity,
        locked: false,
        zIndex: nextZIndex,
        points: localPts,
        color:
          strokeByLayer.color && activeLayer
            ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
            : toolOptions.penColor,
        strokeWidth:
          strokeByLayer.strokeWidth && activeLayer
            ? resolveLayerStrokeWidth(activeLayer)
            : toolOptions.penWidth,
        strokeStyle:
          strokeByLayer.strokeStyle && activeLayer
            ? resolveLayerStrokeStyle(activeLayer)
            : toolOptions.penStyle,
        isHighlighter: toolOptions.penHighlighter,
        byLayer: strokeByLayer,
      };
      onAddObject(strokeObj);
    }

    if (interaction.mode === 'draw-shape') {
      const p1 = interaction.startWorld;
      const finalResolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        p1,
        e.shiftKey,
        false,
        getActiveHerramientaResolver('draw-shape')
      );
      const p2 = finalResolved.world;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.abs(p2.x - p1.x);
      const height = Math.abs(p2.y - p1.y);

      // Tolerancia mínima para descartar figuras degeneradas (clic sin arrastre o lado ≈ 0)
      const stepWorld = cadDistToWorldDist(Math.max(0.01, cadConfig.snapStep || 10), cadConfig);
      const snapOn = cadConfig.gridSnap || board.snapToGrid;
      const minDegenerateTol = Math.max(3, snapOn ? Math.min(stepWorld * 0.5, 6) : 3);

      if (width >= minDegenerateTol && height >= minDegenerateTol) {
        const toolByLayer = getEffectiveToolByLayer(toolOptions);
        const shapeObj: ShapeObject = {
          id: uid('shp'),
          type: 'shape',
          shapeKind: toolOptions.shapeKind,
          layerId: board.activeLayerId,
          x,
          y,
          width,
          height,
          rotation: 0,
          opacity:
            toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1,
          locked: false,
          zIndex: nextZIndex,
          strokeColor:
            toolByLayer.color && activeLayer
              ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
              : toolOptions.shapeStrokeColor,
          fillColor: toolOptions.shapeFillColor,
          strokeWidth:
            toolByLayer.strokeWidth && activeLayer
              ? resolveLayerStrokeWidth(activeLayer)
              : toolOptions.shapeStrokeWidth,
          strokeStyle:
            toolByLayer.strokeStyle && activeLayer
              ? resolveLayerStrokeStyle(activeLayer)
              : toolOptions.shapeStrokeStyle,
          cornerRadius: 0,
          polygonSides: toolOptions.polygonSides,
          arcStartAngle: 0,
          arcEndAngle: 220,
          byLayer: { ...toolByLayer },
        };
        onAddObject(shapeObj);
        onSelectIds([shapeObj.id]);
        onSwitchToSelect();
      }
    }

    if (interaction.mode === 'draw-line') {
      const p1 = interaction.startWorld;
      const finalResolved = resolvePointWithCad(
        { x: e.clientX, y: e.clientY },
        p1,
        e.shiftKey,
        false,
        getActiveHerramientaResolver('draw-line')
      );
      const p2 = finalResolved.world;
      if (Math.hypot(p2.x - p1.x, p2.y - p1.y) < 3) {
        onCadQuickStart('line', p1);
        snapHysteresisRef.current = {};
        updateLiveCadCursor(null);
        try {
          (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        setInteraction({
          mode: 'none',
          startClient: { x: 0, y: 0 },
          startWorld: { x: 0, y: 0 },
          startViewport: board.viewport,
        });
        return;
      }
      const toolByLayer = getEffectiveToolByLayer(toolOptions);
      const effStrokeWidth =
        toolByLayer.strokeWidth && activeLayer
          ? resolveLayerStrokeWidth(activeLayer)
          : toolOptions.shapeStrokeWidth;
      const effStrokeColor =
        toolByLayer.color && activeLayer
          ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
          : toolOptions.shapeStrokeColor;
      const effStrokeStyle =
        toolByLayer.strokeStyle && activeLayer
          ? resolveLayerStrokeStyle(activeLayer)
          : toolOptions.shapeStrokeStyle;
      const effOpacity =
        toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;

      // V1.11.9-20: Envolvente centrada simétricamente para líneas verticales/horizontales delgadas
      const minX = Math.min(p1.x, p2.x);
      const minY = Math.min(p1.y, p2.y);
      const maxX = Math.max(p1.x, p2.x);
      const maxY = Math.max(p1.y, p2.y);
      const rawW = maxX - minX;
      const rawH = maxY - minY;
      const minExtent = Math.max(4, effStrokeWidth || 2);
      const width = Math.max(minExtent, rawW);
      const height = Math.max(minExtent, rawH);
      const x = minX - (width - rawW) / 2;
      const y = minY - (height - rawH) / 2;
      const startPt = { x: p1.x - x, y: p1.y - y };
      const endPt = { x: p2.x - x, y: p2.y - y };

      const syncedLine = syncLineKindAndStrokeStyle(
        toolOptions.lineKind,
        effStrokeStyle,
        {}
      );
      const isForcedDashedVariant = toolOptions.lineKind === 'dashed-line';
      const defCaps = getDefaultCapsForLineKind(syncedLine.lineKind);
      const lineObj: LineObject = {
        id: uid('line'),
        type: 'line',
        lineKind: syncedLine.lineKind,
        layerId: board.activeLayerId,
        x,
        y,
        width,
        height,
        rotation: 0,
        opacity: effOpacity,
        locked: false,
        zIndex: nextZIndex,
        startPoint: startPt,
        endPoint: endPt,
        controlPoint:
          syncedLine.lineKind === 'connector'
            ? { x: (startPt.x + endPt.x) / 2, y: Math.min(startPt.y, endPt.y) - 40 }
            : undefined,
        strokeColor: effStrokeColor,
        strokeWidth: effStrokeWidth,
        strokeStyle: syncedLine.strokeStyle,
        // V1.11.9-11: Puntas inicial y final configuradas antes de insertar
        startCap: toolOptions.lineStartCap ?? defCaps.startCap,
        endCap: toolOptions.lineEndCap ?? defCaps.endCap,
        byLayer: {
          color: toolByLayer.color,
          strokeStyle: isForcedDashedVariant ? false : toolByLayer.strokeStyle,
          strokeWidth: toolByLayer.strokeWidth,
          opacity: toolByLayer.opacity,
        },
      };
      onAddObject(lineObj);
      onSelectIds([lineObj.id]);
      onSwitchToSelect();
    }

    if (interaction.mode === 'marquee') {
      // V1.11.9-fix: Usar punto final real o muestra pendiente para no perder selecciones rápidas antes del rAF
      const curW = pendingBeforeUp
        ? screenToWorld(pendingBeforeUp.clientX, pendingBeforeUp.clientY)
        : screenToWorld(e.clientX, e.clientY);
      if (curW) {
        const x1 = Math.min(interaction.startWorld.x, curW.x);
        const y1 = Math.min(interaction.startWorld.y, curW.y);
        const x2 = Math.max(interaction.startWorld.x, curW.x);
        const y2 = Math.max(interaction.startWorld.y, curW.y);

        if (x2 - x1 > 4 || y2 - y1 > 4) {
          const hitSet = new Set<string>();
          const groups = board.groups ?? [];
          // OPT: 2.4 / V1.11.8-6 — Consulta espacial uniforme previa + cotas para lazo de selección (mantiene caja completa)
          const spatialCandidates = safeRunOpt(
            'spatialIndex',
            () => queryObjectsInWorldBox(visibleObjects, x1, y1, x2, y2),
            () => visibleObjects
          );
          const candidateMap = new Map<string, CanvasObject>();
          for (const obj of spatialCandidates) candidateMap.set(obj.id, obj);
          for (const obj of visibleObjects) {
            if (obj.type === 'dimension' && !candidateMap.has(obj.id)) {
              candidateMap.set(obj.id, obj);
            }
          }
          for (const obj of candidateMap.values()) {
            if (isObjLocked(obj)) continue;
            if (
              obj.x <= x2 &&
              obj.x + obj.width >= x1 &&
              obj.y <= y2 &&
              obj.y + obj.height >= y1
            ) {
              for (const gid of expandSelectionToGroups(obj, visibleObjects, groups)) {
                hitSet.add(gid);
              }
            }
          }
          onSelectIds(Array.from(hitSet));
        }
      }
    }

    if (interaction.mode === 'draw-cut') {
      const worldUp = screenToWorld(e.clientX, e.clientY);
      const extBoundaries = toolOptions.cutExtendBoundaries ?? true;
      const unlockedVisible = visibleObjects.filter((o) => !isObjLocked(o));
      if (cutDraggedRef.current && cutSweepActiveRef.current) {
        const prevW = cutLastWorldRef.current ?? interaction.startWorld;
        onCutSweepStep?.(prevW, worldUp, 12 / board.viewport.zoom, extBoundaries);
        onEndCutPass?.();
      } else {
        const tol = 14 / board.viewport.zoom;
        const isExtend = e.shiftKey || Boolean(interaction.shiftKey);
        const res = isExtend
          ? computeCadExtendAtPoint(interaction.startWorld, unlockedVisible, tol, nextZIndex, {
              extendBoundaries: extBoundaries,
            })
          : computeCadTrimAtPoint(interaction.startWorld, unlockedVisible, tol, nextZIndex, {
              extendBoundaries: extBoundaries,
            });
        if (res) {
          onApplyCutChanges([res.targetId], res.replacements);
        }
      }
      cutLastWorldRef.current = null;
      cutDraggedRef.current = false;
      cutSweepActiveRef.current = false;
      setTrimPreview(null);
    }

    if (interaction.mode === 'eraser') {
      sweepEraserTo(screenToWorld(e.clientX, e.clientY), false);
      eraserLastWorldRef.current = null;
      onEndEraserPass();
    }

    if (interaction.mode === 'draw-text') {
      const p1 = interaction.startWorld;
      const p2 = interaction.currentWorld ?? screenToWorld(e.clientX, e.clientY);
      const sx2 = snapValue(p2.x, gSize, board.snapToGrid, snapOffsetX);
      const sy2 = snapValue(p2.y, gSize, board.snapToGrid, getSnapOffsetYForWorld(p2.y));
      const dragDistScreen = Math.hypot(
        e.clientX - interaction.startClient.x,
        e.clientY - interaction.startClient.y
      );
      const rawW = Math.abs(sx2 - p1.x);
      const rawH = Math.abs(sy2 - p1.y);
      const isDragBox = dragDistScreen >= 8 && rawW >= 24;
      const defaultAutoHeight = Math.max(40, Math.round(toolOptions.textFontSize * 1.45 + 18));

      const toolByLayer = getEffectiveToolByLayer(toolOptions);
      const effTextColor =
        toolByLayer.color && activeLayer
          ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
          : toolOptions.textColor;
      const effTextOpacity =
        toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;

      const textObj: TextObject = {
        id: uid('txt'),
        type: 'text',
        layerId: board.activeLayerId,
        x: isDragBox ? Math.min(p1.x, sx2) : p1.x,
        y: isDragBox ? Math.min(p1.y, sy2) : p1.y,
        width: isDragBox ? Math.max(80, Math.round(rawW)) : 160,
        height: isDragBox ? Math.max(defaultAutoHeight, Math.round(rawH)) : defaultAutoHeight,
        rotation: 0,
        opacity: effTextOpacity,
        locked: false,
        zIndex: nextZIndex,
        content: 'Escribe aquí...',
        // V1.11.8-4: Cuadros de texto nuevos con Times New Roman por defecto
        fontFamily: 'times',
        fontSize: toolOptions.textFontSize,
        bold: false,
        italic: false,
        underline: false,
        align: 'left',
        color: effTextColor,
        backgroundColor: 'transparent',
        listStyle: 'none',
        widthMode: isDragBox ? 'fixed' : 'auto',
        autoWidth: !isDragBox,
        lang: getRememberedTextLang(defaultSpellcheckLang),
        byLayer: { color: toolByLayer.color, opacity: toolByLayer.opacity },
        paragraphs: createParagraphsFromPlainText(
          'Escribe aquí...',
          {
            bold: false,
            italic: false,
            underline: false,
            strikethrough: false,
            fontSize: toolOptions.textFontSize,
            color: effTextColor,
            fontFamily: 'times',
          },
          'left'
        ),
      };
      onAddObject(textObj);
      onSelectIds([textObj.id]);
      onSetEditingTextId(textObj.id);
      onSwitchToSelect();
    }

    // Confirma historial atómico tras mover, redimensionar, rotar o editar vértices
    if (
      (interaction.mode === 'resize' || interaction.mode === 'group-resize') &&
      hasMovedRef.current &&
      (interaction.initialObjects || interaction.groupFullObjects)
    ) {
      const ids = interaction.initialObjects
        ? Object.keys(interaction.initialObjects)
        : Object.keys(interaction.groupFullObjects || {});
      const targetId = interaction.targetId;
      const preSnap = preTransformSnapshotRef.current;
      preTransformSnapshotRef.current = null;

      if (interaction.mode === 'resize' && targetId) {
        const objHost = stageRef.current?.querySelector(
          `[data-canvas-obj-id="${targetId}"]`
        ) as HTMLElement | null;
        const measureEl = objHost?.querySelector(
          '[data-rt-content-measure="true"]'
        ) as HTMLElement | null;
        if (measureEl) {
          const finalH = Math.max(28, Math.ceil(measureEl.offsetHeight));
          const resizeDir = interaction.handleDir || '';
          const initSnap = interaction.initialObjects?.[targetId];
          onUpdateObjects(
            [targetId],
            (o) => {
              if (o.type !== 'text') return o;
              if (Math.abs((Number.isFinite(o.height) ? o.height : 0) - finalH) <= 1) {
                return o;
              }
              return {
                ...o,
                height: finalH,
                y:
                  resizeDir.includes('n') && initSnap
                    ? initSnap.y + (initSnap.height - finalH)
                    : o.y,
              };
            },
            false
          );
        }
      }

      if (preSnap && onPushHistorySnapshot) {
        onPushHistorySnapshot(preSnap);
        onUpdateObjects(ids, (o) => o, false);
      } else {
        onUpdateObjects(ids, (o) => o, true);
      }
    } else if (
      ((interaction.mode === 'drag-objects' && hasMovedRef.current) ||
        (interaction.mode === 'rotate' && hasMovedRef.current) ||
        (interaction.mode === 'group-rotate' && hasMovedRef.current) ||
        (interaction.mode === 'drag-vertex' && hasMovedRef.current) ||
        (interaction.mode === 'drag-arc-sagitta' && hasMovedRef.current) ||
        (interaction.mode === 'drag-line-point' && hasMovedRef.current) ||
        (interaction.mode === 'drag-dimension-offset' && hasMovedRef.current) ||
        (interaction.mode === 'drag-dimension-text' && hasMovedRef.current)) &&
      (interaction.initialObjects || interaction.groupFullObjects)
    ) {
      const ids = interaction.initialObjects
        ? Object.keys(interaction.initialObjects)
        : Object.keys(interaction.groupFullObjects || {});
      const preSnap = preTransformSnapshotRef.current;
      preTransformSnapshotRef.current = null;
      const latestDragPoly = dragVertexLatestRef.current;
      dragVertexLatestRef.current = null;

      let closedPolylineVerts: Point2D[] | null = null;
      if (
        interaction.mode === 'drag-vertex' &&
        interaction.vertexMode === 'polyline' &&
        interaction.targetId &&
        latestDragPoly &&
        latestDragPoly.id === interaction.targetId &&
        latestDragPoly.verts.length >= 4
      ) {
        const verts = latestDragPoly.verts;
        const lastIdx = verts.length - 1;
        if (latestDragPoly.targetVertIdx === 0 || latestDragPoly.targetVertIdx === lastIdx) {
          const closeTol = Math.max(0.5, 2 / Math.max(0.2, board.viewport.zoom));
          if (Math.hypot(verts[0].x - verts[lastIdx].x, verts[0].y - verts[lastIdx].y) <= closeTol) {
            closedPolylineVerts =
              latestDragPoly.targetVertIdx === 0 ? verts.slice(1) : verts.slice(0, -1);
          }
        }
      }

      const dragPreview = dragPreviewRef.current;
      const finalDragDeltas =
        interaction.mode === 'drag-objects' &&
        hasMovedRef.current &&
        dragPreview &&
        dragPreview.usesTransformPreview &&
        dragPreview.deltas.size > 0
          ? new Map(dragPreview.deltas)
          : null;
      const dragInitSnapshot = finalDragDeltas ? interaction.initialObjects : undefined;
      const applyDragDeltas = (obj: CanvasObject): CanvasObject => {
        if (!finalDragDeltas || !dragInitSnapshot) return obj;
        const delta = finalDragDeltas.get(obj.id);
        const init = dragInitSnapshot[obj.id];
        if (!delta || !init) return obj;
        const nx = init.x + delta.dx;
        const ny = init.y + delta.dy;
        if (obj.type === 'dimension' && init.p1 && init.p2 && init.offsetPt) {
          return {
            ...obj,
            x: nx,
            y: ny,
            p1: { x: init.p1.x + delta.dx, y: init.p1.y + delta.dy },
            p2: { x: init.p2.x + delta.dx, y: init.p2.y + delta.dy },
            p3: init.p3 ? { x: init.p3.x + delta.dx, y: init.p3.y + delta.dy } : undefined,
            offsetPt: { x: init.offsetPt.x + delta.dx, y: init.offsetPt.y + delta.dy },
          };
        }
        return {
          ...obj,
          x: nx,
          y: ny,
        };
      };

      if (preSnap && onPushHistorySnapshot) {
        onPushHistorySnapshot(preSnap);
        if (closedPolylineVerts && closedPolylineVerts.length >= 3 && interaction.targetId) {
          onUpdateObjects(
            [interaction.targetId],
            (obj) => {
              if (obj.type !== 'shape') return obj;
              return {
                ...buildShapeObjectFromWorldPolygon(obj, closedPolylineVerts, obj.id, obj.zIndex),
                startCap: undefined,
                endCap: undefined,
              };
            },
            false
          );
        } else {
          onUpdateObjects(ids, applyDragDeltas, false);
        }
      } else if (closedPolylineVerts && closedPolylineVerts.length >= 3 && interaction.targetId) {
        onUpdateObjects(
          [interaction.targetId],
          (obj) => {
            if (obj.type !== 'shape') return obj;
            return {
              ...buildShapeObjectFromWorldPolygon(obj, closedPolylineVerts, obj.id, obj.zIndex),
              startCap: undefined,
              endCap: undefined,
            };
          },
          true
        );
      } else {
        onUpdateObjects(ids, applyDragDeltas, true);
      }
    }

    clearDragTransformPreview();
    preTransformSnapshotRef.current = null;
    dragVertexLatestRef.current = null;
    if (draggingIdsRef.current) {
      draggingIdsRef.current = null;
      setDraggingIdSet(null);
    }

    hasMovedRef.current = false;
    snapHysteresisRef.current = {};
    clearDragAlignmentGuides();
    clearAcquireDwellTimer();
    if (
      interaction.mode === 'pen' ||
      interaction.mode === 'draw-shape' ||
      interaction.mode === 'draw-line' ||
      interaction.mode === 'drag-objects' ||
      interaction.mode === 'drag-vertex' ||
      interaction.mode === 'drag-line-point' ||
      interaction.mode === 'drag-arc-sagitta' ||
      interaction.mode === 'drag-dimension-offset'
    ) {
      clearTrackingSessionState(trackingStateRef.current);
      updateLiveCadCursor(null);
    } else {
      setLiveCadCursor((prev) => {
        const next = prev ? { ...prev, guide: null } : null;
        onResolvedCursorChangeRef.current?.(next);
        return next;
      });
    }

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore if not captured
    }

    setInteraction({
      mode: 'none',
      startClient: { x: 0, y: 0 },
      startWorld: { x: 0, y: 0 },
      startViewport: board.viewport,
    });
  };

  const handleObjectPointerDown = (
    e: React.PointerEvent,
    obj: CanvasObject,
    forceDragEvenIfEditing = false
  ) => {
    if (areaExportMode || pendingTableSize || pendingMarkerKind) return;
    if (
      cadSession.activeCommand ||
      cadSession.pickingOrigin ||
      (arrayPickMode && arrayPickMode !== 'select-objects')
    )
      return;
    const isFillSelectionMode =
      activeTool === 'fill' && (toolOptions.fillApplyMode ?? 'point') === 'selection';
    if ((activeTool !== 'select' && !isFillSelectionMode) || spacePressed) return;

    if (e.button === 1) return;

    const world = screenToWorld(e.clientX, e.clientY);

    // Let active inline textarea, equation editor, cell editor, or dimension input handle left/right clicks natively
    if (
      !forceDragEvenIfEditing &&
      (editingTextId === obj.id ||
        editingEquationId === obj.id ||
        editingDimensionId === obj.id ||
        (editingTableId === obj.id && Boolean(editingTableCell)))
    ) {
      e.stopPropagation();
      return;
    }

    // V1.11.9-4: Verifica hitbox geométrico y límites DOM reales de texto/ecuación (+3.5 px pantalla) para traspasar zonas vacías
    let targetObj = obj;
    if (!forceDragEvenIfEditing && (e.button === 0 || e.button === 2)) {
      const tightHit = findTopTightHitDomAware(
        e.clientX,
        e.clientY,
        world,
        e.shiftKey
      );
      if (!tightHit) {
        return;
      }
      targetObj = tightHit;
    }

    if (editingTextId && editingTextId !== targetObj.id) {
      onSetEditingTextId(null);
    }
    if (editingEquationId && editingEquationId !== targetObj.id) {
      // V1.11.10-1: El cierre único de ecuación confirma 1 solo paso en App si hubo cambios reales
      onEquationSelectionChange?.(null);
      onSetEditingEquationId(null);
    }
    if (editingDimensionId && editingDimensionId !== targetObj.id) {
      onSetEditingDimensionId?.(null);
    }
    if (editingTableId && (editingTableId !== targetObj.id || forceDragEvenIfEditing)) {
      onSetEditingTableCell?.(null, null);
    }

    // Reference locked background lets clicks pass through to canvas unless Shift-clicked
    if (
      (targetObj.type === 'image' || targetObj.type === 'document') &&
      targetObj.isReferenceBackground &&
      !e.shiftKey
    ) {
      return;
    }

    // El clic derecho abre menú contextual únicamente si el elemento ya estaba seleccionado
    if (e.button === 2) {
      e.stopPropagation();
      return;
    }
    if (e.button !== 0) return;

    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    e.stopPropagation();

    let nextSelected: string[];
    const groupMembers = expandSelectionToGroups(targetObj, visibleObjects, board.groups ?? []);

    if (e.shiftKey) {
      const already = selectedIds.includes(targetObj.id);
      nextSelected = already
        ? selectedIds.filter((id) => !groupMembers.includes(id))
        : Array.from(new Set([...selectedIds, ...groupMembers]));
    } else if (selectedIds.includes(targetObj.id)) {
      nextSelected = selectedIds;
    } else {
      nextSelected = groupMembers;
    }

    onSelectIds(nextSelected);

    if (isFillSelectionMode) return;

    if (isObjLocked(targetObj)) return;

    const initialObjects: NonNullable<InteractionState['initialObjects']> = {};
    const draggedObjs: CanvasObject[] = [];
    const nextSelectedSet = new Set(nextSelected);
    const boardObjIdSet = new Set(board.objects.map((bo) => bo.id));
    for (const o of visibleObjects) {
      if (nextSelectedSet.has(o.id) && !isObjLocked(o)) {
        draggedObjs.push(o);
        let dimAnchoredExternal = false;
        let dimInitHandle: Point2D | undefined;
        let dimLockLinearAxis: 'horizontal' | 'vertical' | 'aligned' | undefined;
        if (o.type === 'dimension') {
          dimAnchoredExternal = Boolean(
            (o.anchor1 &&
              boardObjIdSet.has(o.anchor1.objectId) &&
              !nextSelectedSet.has(o.anchor1.objectId)) ||
              (o.anchor2 &&
                boardObjIdSet.has(o.anchor2.objectId) &&
                !nextSelectedSet.has(o.anchor2.objectId)) ||
              (o.anchor3 &&
                boardObjIdSet.has(o.anchor3.objectId) &&
                !nextSelectedSet.has(o.anchor3.objectId))
          );
          if (dimAnchoredExternal) {
            const dm = getCachedDimensionMetrics(o, cadConfig);
            dimInitHandle = getDimensionOffsetHandleWorld(o, dm);
            if (o.dimKind === 'linear') {
              dimLockLinearAxis = resolveLinearAxisMode(o.p1, o.p2, o.offsetPt, o.linearAxis);
            }
          }
        }
        initialObjects[o.id] = {
          x: o.x,
          y: o.y,
          width: o.width,
          height: o.height,
          rotation: o.rotation,
          p1: o.type === 'dimension' ? { ...o.p1 } : undefined,
          p2: o.type === 'dimension' ? { ...o.p2 } : undefined,
          p3: o.type === 'dimension' && o.p3 ? { ...o.p3 } : undefined,
          offsetPt: o.type === 'dimension' ? { ...o.offsetPt } : undefined,
          dimAnchoredExternal,
          initialDimension: dimAnchoredExternal && o.type === 'dimension' ? { ...o } : undefined,
          dimLockLinearAxis,
          dimInitHandle,
        };
      }
    }

    // V1.11.8-11: Precachea hasta 200 candidatos visibles para guías de alineación al arrastrar textos, ecuaciones o agrupaciones
    clearDragAlignmentGuides();
    const shouldShowDragGuides =
      draggedObjs.length > 0 &&
      (draggedObjs.some((o) => o.type === 'text' || o.type === 'equation') ||
        draggedObjs.some((o) => Boolean(o.groupId)));
    if (shouldShowDragGuides) {
      try {
        const initBox = getTightAwareObjectsWorldBoundingBox(draggedObjs);
        if (initBox) {
          const vp = liveViewportRef.current;
          const sz = stageSizeRef.current;
          const zoomNow = Math.max(0.1, vp.zoom || 1);
          const viewMinX = -vp.panX / zoomNow;
          const viewMinY = -vp.panY / zoomNow;
          const viewMaxX = viewMinX + sz.width / zoomNow;
          const viewMaxY = viewMinY + sz.height / zoomNow;
          const draggedIds = draggedObjs.map((o) => o.id);
          const draggedIdSet = new Set(draggedIds);

          const nearby = queryObjectsInWorldBox(
            visibleObjects,
            viewMinX,
            viewMinY,
            viewMaxX,
            viewMaxY,
            draggedIds
          );
          const candidates: {
            minX: number;
            cx: number;
            maxX: number;
            minY: number;
            cy: number;
            maxY: number;
          }[] = [];

          for (let i = 0; i < nearby.length && candidates.length < 200; i++) {
            const cObj = nearby[i];
            const b = getTightAwareObjectWorldBounds(cObj);
            candidates.push({
              minX: b.x,
              cx: b.x + b.width / 2,
              maxX: b.x + b.width,
              minY: b.y,
              cy: b.y + b.height / 2,
              maxY: b.y + b.height,
            });
          }

          if (candidates.length < 200) {
            for (let i = 0; i < visibleObjects.length && candidates.length < 200; i++) {
              const cObj = visibleObjects[i];
              if (cObj.type !== 'dimension' || draggedIdSet.has(cObj.id)) continue;
              const tb = getObjectTightCachedBounds(cObj, cadConfig);
              if (
                tb.maxX < viewMinX ||
                tb.minX > viewMaxX ||
                tb.maxY < viewMinY ||
                tb.minY > viewMaxY
              ) {
                continue;
              }
              const dm = getCachedDimensionMetrics(cObj, cadConfig).bbox;
              candidates.push({
                minX: dm.x,
                cx: dm.x + dm.width / 2,
                maxX: dm.x + dm.width,
                minY: dm.y,
                cy: dm.y + dm.height / 2,
                maxY: dm.y + dm.height,
              });
            }
          }

          if (candidates.length > 0) {
            dragGuideSessionRef.current = { initBox, candidates };
          }
        }
      } catch {
        dragGuideSessionRef.current = null;
      }
    }

    // Cotas ancladas a objetos externos o cotas externas dependientes de un objeto movido requieren recálculo/deformación en vivo
    const hasExternalAnchoredDraggedDim = draggedObjs.some(
      (o) => o.type === 'dimension' && Boolean(initialObjects[o.id]?.dimAnchoredExternal)
    );
    const hasExternalDependentDim = board.objects.some(
      (o) =>
        o.type === 'dimension' &&
        !nextSelectedSet.has(o.id) &&
        ((o.anchor1 && nextSelectedSet.has(o.anchor1.objectId)) ||
          (o.anchor2 && nextSelectedSet.has(o.anchor2.objectId)) ||
          (o.anchor3 && nextSelectedSet.has(o.anchor3.objectId)))
    );
    const hasDraggedAnchoredDimWithGridSnap =
      board.snapToGrid &&
      draggedObjs.some(
        (o) => o.type === 'dimension' && Boolean(o.anchor1 || o.anchor2 || o.anchor3)
      );
    const usesTransformPreview =
      !hasExternalAnchoredDraggedDim &&
      !hasExternalDependentDim &&
      !hasDraggedAnchoredDimWithGridSnap;
    clearDragTransformPreview();
    dragPreviewRef.current = {
      usesTransformPreview,
      nodes: new Map(),
      groupEl: null,
      groupBaseTransform: '',
      groupBaseWillChange: '',
      deltas: new Map(),
    };

    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    hasMovedRef.current = false;
    setInteraction({
      mode: 'drag-objects',
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects,
    });
  };

  // Regla de prioridad entre manejadores y extremos cercanos de otros objetos (<10 px / <5 px)
  const tryYieldCloseHandleClick = (
    e: React.PointerEvent,
    handleWorld: Point2D,
    obj: CanvasObject,
    siblingHandlesWorld: Point2D[] = []
  ): boolean => {
    if (e.altKey || activeTool !== 'select' || cadSession.activeCommand || cadSession.pickingOrigin) {
      return false;
    }
    const clickWorld = screenToWorld(e.clientX, e.clientY);
    const zoom = Math.max(0.1, board.viewport.zoom);
    const distToHandlePx =
      Math.hypot(clickWorld.x - handleWorld.x, clickWorld.y - handleWorld.y) * zoom;
    // Si el cursor está a menos de 5 px del centro del manejador, el manejador mantiene prioridad absoluta
    if (distToHandlePx < 5) return false;

    const tol10World = 10 / zoom;
    const nearSibling = siblingHandlesWorld.some(
      (other) => Math.hypot(other.x - handleWorld.x, other.y - handleWorld.y) < tol10World
    );
    const nearOtherEndpoint = hasOtherObjectEndpointNearPoint(
      handleWorld,
      visibleObjects,
      obj.id,
      tol10World
    );
    if (!nearSibling && !nearOtherEndpoint) return false;

    // Permite seleccionar/arrastrar el otro objeto subyacente si hay uno cercano distinto al actual
    if (nearOtherEndpoint) {
      const otherObjs = visibleObjects.filter((o) => o.id !== obj.id && !isObjLocked(o));
      const underlying = findObjectNearWorldPoint(clickWorld, otherObjs, 12 / zoom);
      if (underlying) {
        handleObjectPointerDown(e, underlying);
        return true;
      }
    }
    if (nearSibling) {
      handleObjectPointerDown(e, obj);
      return true;
    }
    return false;
  };

  const handleResizeHandleDown = (
    e: React.PointerEvent,
    obj: CanvasObject,
    dir: HandleDir,
    handleWorld?: Point2D,
    siblingHandlesWorld?: Point2D[]
  ) => {
    if (handleWorld && tryYieldCloseHandleClick(e, handleWorld, obj, siblingHandlesWorld)) {
      return;
    }
    e.stopPropagation();
    if (isObjLocked(obj)) return;
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    // OPT: 2.7 — Captura incremental/compartida al iniciar redimensionamiento sin clonar buffers pesados
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;

    const hostEl = e.currentTarget.closest('[data-canvas-obj-id]') as HTMLElement | null;
    const measureEl = hostEl?.querySelector(
      '[data-rt-content-measure="true"]'
    ) as HTMLElement | null;
    resizeTextMinHeightRef.current =
      obj.type === 'text' && measureEl
        ? Math.max(28, Math.ceil(measureEl.offsetHeight))
        : 20;

    const measuredWidth =
      obj.type === 'text' && resolveTextWidthMode(obj) === 'auto'
        ? Math.max(64, hostEl?.offsetWidth ?? obj.width)
        : obj.width;
    const measuredHeight =
      obj.type === 'text' && measureEl
        ? Math.max(28, Math.ceil(measureEl.offsetHeight))
        : obj.type === 'text'
        ? Math.max(28, hostEl?.offsetHeight ?? obj.height)
        : obj.height;

    const normalizedTbl = obj.type === 'table' ? normalizarTabla(obj) : null;

    setInteraction({
      mode: 'resize',
      handleDir: dir,
      targetId: obj.id,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: measuredWidth,
          height: measuredHeight,
          rotation: obj.rotation,
          customVertices: obj.type === 'shape' ? obj.customVertices : undefined,
          customPoints: obj.type === 'shape' ? obj.customPoints : undefined,
          startPoint: obj.type === 'line' ? obj.startPoint : undefined,
          endPoint: obj.type === 'line' ? obj.endPoint : undefined,
          controlPoint: obj.type === 'line' ? obj.controlPoint : undefined,
          isShape: obj.type === 'shape',
          flipX: obj.type === 'shape' ? Boolean(obj.flipX) : undefined,
          flipY: obj.type === 'shape' ? Boolean(obj.flipY) : undefined,
          fontSize: obj.type === 'equation' ? obj.fontSize : undefined,
          tableColWidths: normalizedTbl ? [...normalizedTbl.colWidths] : undefined,
          tableRowHeights: normalizedTbl ? [...normalizedTbl.rowHeights] : undefined,
          tableMinRowHeights: normalizedTbl
            ? (() => {
                // V1.11.10-9: Considera altura real renderizada (p. ej. fórmulas/multilínea) una sola vez al iniciar arrastre
                const est = estimateTableRowMinHeights(normalizedTbl);
                const host =
                  typeof document !== 'undefined'
                    ? document.querySelector(`[data-canvas-obj-id="${obj.id}"]`)
                    : null;
                if (!host) return est;
                return est.map((minH, rIdx) => {
                  let measured = minH;
                  host
                    .querySelectorAll(`[data-table-cell^="${rIdx}:"] [data-table-cell-measure="1"]`)
                    .forEach((cellNode) => {
                      if (cellNode instanceof HTMLElement) {
                        measured = Math.max(measured, Math.ceil(cellNode.scrollHeight));
                      }
                    });
                  return measured;
                });
              })()
            : undefined,
        },
      },
    });
  };

  const handleRotateHandleDown = (e: React.PointerEvent, obj: CanvasObject) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    if (isObjLocked(obj)) return;
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    setInteraction({
      mode: 'rotate',
      targetId: obj.id,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
        },
      },
    });
  };

  const handleGroupResizeHandleDown = (
    e: React.PointerEvent,
    dir: HandleDir,
    box: WorldBoxRect
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    const unlockedMembers = selectedVisibleObjects.filter((o) => !isObjLocked(o));
    if (unlockedMembers.length === 0) return;
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    const groupFullObjects: Record<string, CanvasObject> = {};
    for (const o of unlockedMembers) {
      groupFullObjects[o.id] = { ...o };
    }
    setInteraction({
      mode: 'group-resize',
      handleDir: dir,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      groupBox: { ...box },
      groupFullObjects,
    });
  };

  const handleGroupRotateHandleDown = (e: React.PointerEvent, box: WorldBoxRect) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    const unlockedMembers = selectedVisibleObjects.filter((o) => !isObjLocked(o));
    if (unlockedMembers.length === 0) return;
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    const groupFullObjects: Record<string, CanvasObject> = {};
    for (const o of unlockedMembers) {
      groupFullObjects[o.id] = { ...o };
    }
    setInteraction({
      mode: 'group-rotate',
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      groupBox: { ...box },
      groupPivot: { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      groupDeltaDeg: 0,
      groupFullObjects,
    });
  };

  const handleVertexHandleDown = (
    e: React.PointerEvent,
    obj: ShapeObject,
    vertexIndex: number,
    isEdgeMidpoint = false
  ) => {
    const geom = getShapeEditableGeometry(obj);
    if (!geom) return;
    const preWorldVerts = geom.vertices.map((p) => localToWorld(p, obj));
    if (!isEdgeMidpoint && preWorldVerts[vertexIndex]) {
      const others = preWorldVerts.filter((_, idx) => idx !== vertexIndex);
      if (tryYieldCloseHandleClick(e, preWorldVerts[vertexIndex], obj, others)) {
        return;
      }
    }
    e.stopPropagation();
    if (isObjLocked(obj)) return;

    // Alt + Click on a vertex deletes that vertex when above minimum count
    if (e.altKey && !isEdgeMidpoint) {
      const minVerts = geom.mode === 'polyline' ? 2 : 3;
      if (
        (geom.mode === 'polygon' || geom.mode === 'polyline') &&
        geom.vertices.length > minVerts
      ) {
        const remainingWorld = geom.vertices
          .filter((_, idx) => idx !== vertexIndex)
          .map((p) => localToWorld(p, obj));
        onUpdateObjects(
          [obj.id],
          (cur) => {
            const sObj = cur as ShapeObject;
            return geom.mode === 'polyline'
              ? buildPolylineShapeFromWorldPoints(sObj, remainingWorld, sObj.id, sObj.zIndex)
              : buildShapeObjectFromWorldPolygon(sObj, remainingWorld, sObj.id, sObj.zIndex);
          },
          true
        );
      }
      return;
    }

    let worldVerts = preWorldVerts;
    let activeIdx = vertexIndex;

    if (isEdgeMidpoint) {
      const a = worldVerts[vertexIndex];
      const b = worldVerts[(vertexIndex + 1) % worldVerts.length];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      worldVerts = [
        ...worldVerts.slice(0, vertexIndex + 1),
        mid,
        ...worldVerts.slice(vertexIndex + 1),
      ];
      activeIdx = vertexIndex + 1;
    }

    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = isEdgeMidpoint;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;

    setInteraction({
      mode: 'drag-vertex',
      targetId: obj.id,
      vertexIndex: activeIdx,
      initialWorldVertices: worldVerts,
      vertexMode: geom.mode,
      solidHandle: geom.solidHandles?.[activeIdx],
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
          isShape: true,
          flipX: Boolean(obj.flipX),
          flipY: Boolean(obj.flipY),
        },
      },
    });
  };

  const handleArcSagittaDown = (e: React.PointerEvent, obj: ShapeObject) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (isObjLocked(obj)) return;
    const arcGeom = getArcGeometryWorld(obj);
    if (arcGeom.chordLength < 2 || arcGeom.sweepDeg >= 359.5) return;
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;

    setInteraction({
      mode: 'drag-arc-sagitta',
      targetId: obj.id,
      arcEndpoints: {
        start: arcGeom.startPoint,
        end: arcGeom.endPoint,
        fallbackSign: arcGeom.sagittaSign,
      },
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
          isShape: true,
          flipX: Boolean(obj.flipX),
          flipY: Boolean(obj.flipY),
        },
      },
    });
  };

  const handleLinePointDown = (
    e: React.PointerEvent,
    obj: LineObject,
    role: 'start' | 'end' | 'control'
  ) => {
    const startW = localToWorld(obj.startPoint, obj);
    const endW = localToWorld(obj.endPoint, obj);
    const defaultCtrl = {
      x: (obj.startPoint.x + obj.endPoint.x) / 2,
      y: (obj.startPoint.y + obj.endPoint.y) / 2 - 36,
    };
    const ctrlW =
      obj.lineKind === 'connector'
        ? localToWorld(obj.controlPoint || defaultCtrl, obj)
        : undefined;
    const handlePt = role === 'start' ? startW : role === 'end' ? endW : ctrlW ?? startW;
    const siblings = [startW, endW, ...(ctrlW ? [ctrlW] : [])].filter(
      (pt) => pt !== handlePt
    );
    if (tryYieldCloseHandleClick(e, handlePt, obj, siblings)) {
      return;
    }
    e.stopPropagation();
    if (isObjLocked(obj)) return;
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;

    setInteraction({
      mode: 'drag-line-point',
      targetId: obj.id,
      linePointRole: role,
      initialLinePoints: { start: startW, end: endW, control: ctrlW },
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
        },
      },
    });
  };

  // V1.11.8-2: Manejador manual para desplazar la línea de cota directamente sobre la pizarra
  const handleDimensionOffsetDown = (e: React.PointerEvent, obj: DimensionObject) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (isObjLocked(obj)) return;
    setElementMenuAnchor(null);
    setBoardContextAnchor(null);
    const world = screenToWorld(e.clientX, e.clientY);
    captureStagePointer(stageRef.current, e.pointerId);
    hasMovedRef.current = false;
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    const lockLinearAxis =
      obj.dimKind === 'linear'
        ? resolveLinearAxisMode(obj.p1, obj.p2, obj.offsetPt, obj.linearAxis)
        : undefined;
    setInteraction({
      mode: 'drag-dimension-offset',
      targetId: obj.id,
      initialDimension: { ...obj },
      dimLockLinearAxis: lockLinearAxis,
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
        },
      },
    });
  };

  // V1.11.9-14: Inicia arrastre horizontal del texto de cota (1 solo paso en historial al soltar)
  const handleDimensionTextDown = (e: React.PointerEvent, obj: DimensionObject) => {
    if (e.button !== 0 || isObjLocked(obj)) return;
    e.stopPropagation();
    preTransformSnapshotRef.current = captureBoardHistorySnapshot(
      board.objects,
      board.groups ?? []
    ).objects;
    hasMovedRef.current = false;
    const world = screenToWorld(e.clientX, e.clientY);
    try {
      captureStagePointer(stageRef.current, e.pointerId);
    } catch {
      // ignore
    }
    setInteraction({
      mode: 'drag-dimension-text',
      targetId: obj.id,
      initialDimension: { ...obj },
      startClient: { x: e.clientX, y: e.clientY },
      startWorld: world,
      startViewport: board.viewport,
      initialObjects: {
        [obj.id]: {
          x: obj.x,
          y: obj.y,
          width: obj.width,
          height: obj.height,
          rotation: obj.rotation,
        },
      },
    });
  };

  const renderShapeSvg = (obj: ShapeObject) => {
    const w = Math.max(10, obj.width);
    const h = Math.max(10, obj.height);
    const strokeColor = resolveDisplayStrokeColor(obj.strokeColor);
    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
        {renderShapeSvgElement(obj.shapeKind, w, h, {
          strokeColor,
          fillColor: obj.fillColor,
          strokeWidth: obj.strokeWidth,
          strokeStyle: obj.strokeStyle,
          cornerRadius: obj.cornerRadius,
          polygonSides: obj.polygonSides,
          arcStartAngle: obj.arcStartAngle,
          arcEndAngle: obj.arcEndAngle,
          customPoints: obj.customPoints,
          customVertices: obj.customVertices,
          flipX: obj.flipX,
          flipY: obj.flipY,
          // V1.11.9-11: Puntas inicial y final en polilíneas abiertas
          startCap: obj.startCap,
          endCap: obj.endCap,
        })}
      </svg>
    );
  };

  const renderLineSvg = (obj: LineObject) => {
    // V1.11.9-20: Conserva viewBox proporcional cuando width/height reales son menores a 10
    const w = Math.max(1, obj.width);
    const h = Math.max(1, obj.height);
    const { startPoint: s, endPoint: end } = obj;
    const strokeCol = resolveDisplayStrokeColor(obj.strokeColor);
    // V1.11.9-10: Respeta el estilo sólido aunque el tipo previo fuera discontinua
    const dash = resolveLineStrokeDash(obj.strokeStyle, obj.lineKind);
    // V1.11.9-11: Resuelve puntas configurables en ambos extremos
    const { startCap, endCap } = resolveLineEndpointCaps(obj);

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
          strokeWidth={obj.strokeWidth}
        />
      );
    };

    const ctrl = obj.controlPoint || { x: (s.x + end.x) / 2, y: (s.y + end.y) / 2 - 36 };
    const midX = (s.x + end.x) / 2;

    return (
      <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
        {obj.lineKind === 'connector' ? (
          <>
            {(() => {
              const [ts] = trimSegmentEndpointsForCaps(
                s,
                ctrl,
                startCap,
                'none',
                obj.strokeWidth
              );
              const [, tend] = trimSegmentEndpointsForCaps(
                ctrl,
                end,
                'none',
                endCap,
                obj.strokeWidth
              );
              return (
                <path
                  d={`M ${ts.x} ${ts.y} Q ${ctrl.x} ${ctrl.y} ${tend.x} ${tend.y}`}
                  fill="none"
                  stroke={strokeCol}
                  strokeWidth={obj.strokeWidth}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                />
              );
            })()}
            {renderEndpointCapSvg(startCap, ctrl, s, strokeCol, obj.strokeWidth, 'conn-s')}
            {renderEndpointCapSvg(endCap, ctrl, end, strokeCol, obj.strokeWidth, 'conn-e')}
          </>
        ) : obj.lineKind === 'orthogonal' ? (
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
                obj.strokeWidth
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
                    strokeWidth={obj.strokeWidth}
                    strokeDasharray={dash}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {renderEndpointCapSvg(
                    startCap,
                    startDirTarget,
                    s,
                    strokeCol,
                    obj.strokeWidth,
                    'ortho-s'
                  )}
                  {renderEndpointCapSvg(
                    endCap,
                    endDirSource,
                    end,
                    strokeCol,
                    obj.strokeWidth,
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
                obj.strokeWidth
              );
              return (
                <line
                  x1={ts.x}
                  y1={ts.y}
                  x2={tend.x}
                  y2={tend.y}
                  stroke={strokeCol}
                  strokeWidth={obj.strokeWidth}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                />
              );
            })()}
            {renderEndpointCapSvg(startCap, end, s, strokeCol, obj.strokeWidth, 'line-s')}
            {renderEndpointCapSvg(endCap, s, end, strokeCol, obj.strokeWidth, 'line-e')}
            {obj.lineKind === 'segment' && (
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

  // V1.11.9-11: Previsualización elástica con puntas elegidas y estilo activo sin estado adicional
  const renderLiveDrawLinePreview = (p1: Point2D, p2: Point2D) => {
    const toolByLayer = getEffectiveToolByLayer(toolOptions);
    const baseStyle =
      toolByLayer.strokeStyle && activeLayer
        ? resolveLayerStrokeStyle(activeLayer)
        : toolOptions.shapeStrokeStyle;
    const synced = syncLineKindAndStrokeStyle(
      toolOptions.lineKind,
      baseStyle,
      {}
    );
    const defCaps = getDefaultCapsForLineKind(synced.lineKind);
    const startCap = toolOptions.lineStartCap ?? defCaps.startCap;
    const endCap = toolOptions.lineEndCap ?? defCaps.endCap;
    const rawColor =
      toolByLayer.color && activeLayer
        ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
        : toolOptions.shapeStrokeColor;
    const strokeCol = resolveDisplayStrokeColor(rawColor);
    const sw =
      toolByLayer.strokeWidth && activeLayer
        ? resolveLayerStrokeWidth(activeLayer)
        : toolOptions.shapeStrokeWidth;
    const op =
      toolByLayer.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;
    const dash = resolveLineStrokeDash(synced.strokeStyle, synced.lineKind);
    const [tp1, tp2] = trimSegmentEndpointsForCaps(p1, p2, startCap, endCap, sw);
    return (
      <svg
        data-export-ignore="true"
        shapeRendering="geometricPrecision"
        className="overflow-visible pointer-events-none absolute top-0 left-0 z-30"
        width={1}
        height={1}
        style={{ opacity: op }}
      >
        <line
          x1={tp1.x}
          y1={tp1.y}
          x2={tp2.x}
          y2={tp2.y}
          stroke={strokeCol}
          strokeWidth={sw}
          strokeDasharray={dash}
          strokeLinecap="round"
        />
        {renderEndpointCapSvg(startCap, p2, p1, strokeCol, sw, 'pv-line-s')}
        {renderEndpointCapSvg(endCap, p1, p2, strokeCol, sw, 'pv-line-e')}
      </svg>
    );
  };

  const renderDimensionNode = (obj: DimensionObject) => {
    const w = Math.max(10, obj.width);
    const h = Math.max(10, obj.height);
    const metrics = getCachedDimensionMetrics(obj, cadConfig);
    const isEditing = editingDimensionId === obj.id;
    const commitOverride = (val: string) => {
      const cleaned = val.trim();
      const nextOverride =
        !cleaned || cleaned === metrics.formattedLabel ? undefined : cleaned;
      onUpdateObjects(
        [obj.id],
        (o) => ({ ...(o as DimensionObject), textOverride: nextOverride }),
        true
      );
      onSetEditingDimensionId?.(null);
    };

    return (
      <div className="relative w-full h-full">
        <svg width="100%" height="100%" viewBox={`0 0 ${w} ${h}`} className="overflow-visible block">
          <DimensionSvgContent
            metrics={metrics}
            strokeColor={resolveDisplayStrokeColor(obj.strokeColor)}
            textColor={resolveDisplayStrokeColor(obj.textColor)}
            fontSize={obj.fontSize}
            fontFamily={obj.fontFamily}
            originX={obj.x}
            originY={obj.y}
            hideLabel={isEditing}
            extStrokeColor={obj.extStrokeColor ? resolveDisplayStrokeColor(obj.extStrokeColor) : undefined}
            extStrokeWidth={obj.extStrokeWidth}
            extStrokeStyle={obj.extStrokeStyle}
            dimStrokeColor={obj.dimStrokeColor ? resolveDisplayStrokeColor(obj.dimStrokeColor) : undefined}
            dimStrokeWidth={obj.dimStrokeWidth}
            dimStrokeStyle={obj.dimStrokeStyle}
          />
        </svg>
        {isEditing && (
          <DimensionInlineEditor
            left={metrics.textPos.x - obj.x}
            top={metrics.textPos.y - obj.y}
            fontSize={obj.fontSize}
            fontFamily={obj.fontFamily}
            value={dimOverrideDraft}
            placeholder={metrics.formattedLabel}
            onChange={setDimOverrideDraft}
            onCommit={commitOverride}
            onCancel={() => onSetEditingDimensionId?.(null)}
          />
        )}
      </div>
    );
  };

  const handleRepairTextBox = (objectId: string) => {
    if (onRepairTextObject) {
      onRepairTextObject(objectId);
      return;
    }
    onUpdateObjects([objectId], (o) => repairCorruptedTextObject(o as TextObject), true);
  };

  // V1.11.9-4 / V1.11.10-2: Descarta clics en áreas transparentes sin contenido visual de texto o ecuación (~3.5 px por línea real)
  const isClientPointInsideDomContent = (
    obj: CanvasObject,
    clientX: number,
    clientY: number
  ): boolean => {
    try {
      if (obj.type !== 'equation' && obj.type !== 'text') return true;
      if (obj.backgroundColor && obj.backgroundColor !== 'transparent') return true;
      const host = stageRef.current?.querySelector(
        `[data-canvas-obj-id="${obj.id}"]`
      ) as HTMLElement | null;
      if (!host) return true;
      const margin = 3.5;
      const hitRect = (r: DOMRect) =>
        r.width > 0.5 &&
        r.height > 0.5 &&
        clientX >= r.left - margin &&
        clientX <= r.right + margin &&
        clientY >= r.top - margin &&
        clientY <= r.bottom + margin;

      if (obj.type === 'equation') {
        const tightEl =
          (host.querySelector('.katex-html') as HTMLElement | null) ||
          (host.querySelector('.katex-error') as HTMLElement | null) ||
          (host.querySelector('.katex') as HTMLElement | null) ||
          (host.querySelector('[data-tight-content="eq"]') as HTMLElement | null);
        if (!tightEl) return true;
        return hitRect(tightEl.getBoundingClientRect());
      }

      const contentSpans = Array.from(
        host.querySelectorAll<HTMLElement>('[data-rt-r], [data-rt-math="1"], [data-rt-prefix="1"]')
      );
      let checkedNonEmpty = false;
      for (const sp of contentSpans) {
        const isMath = sp.hasAttribute('data-rt-math');
        if ((sp.textContent || '').length === 0 && !isMath) {
          continue;
        }
        checkedNonEmpty = true;
        const target = isMath
          ? (sp.querySelector<HTMLElement>('.katex-html') ||
              sp.querySelector<HTMLElement>('.katex') ||
              sp.querySelector<HTMLElement>('code') ||
              sp)
          : sp;
        const rects = target.getClientRects();
        for (let i = 0; i < rects.length; i++) {
          if (hitRect(rects[i])) return true;
        }
        if (isMath && rects.length === 0 && hitRect(target.getBoundingClientRect())) {
          return true;
        }
      }
      if (!checkedNonEmpty) {
        const emptyEl = host.querySelector<HTMLElement>('[data-rt-empty="1"]');
        if (emptyEl) {
          const rects = emptyEl.getClientRects();
          for (let i = 0; i < rects.length; i++) {
            if (hitRect(rects[i])) return true;
          }
        }
        const fallbackEl = host.querySelector('[data-rt-content-measure="true"]') as HTMLElement | null;
        return fallbackEl ? hitRect(fallbackEl.getBoundingClientRect()) : true;
      }
      return false;
    } catch {
      return true;
    }
  };

  const findTopTightHitDomAware = (
    clientX: number,
    clientY: number,
    world: Point2D,
    includeRefBg: boolean
  ): CanvasObject | null => {
    const excludeIds = new Set<string>();
    for (let guard = 0; guard < 12; guard++) {
      const hit = findTopTightHitObjectAtPoint(
        world,
        visibleObjects,
        board.viewport.zoom,
        cadConfig,
        { includeRefBg, excludeIds }
      );
      if (!hit) return null;
      if (isClientPointInsideDomContent(hit, clientX, clientY)) {
        return hit;
      }
      excludeIds.add(hit.id);
    }
    return null;
  };

  // OPT: 2.6 — Manejadores estables para preservar memoización React.memo de cada elemento en StaticObjectsLayer
  const handleObjectDoubleClick = (
    e: React.MouseEvent,
    obj: CanvasObject,
    locked: boolean
  ) => {
    if (cadSession.activeCommand || cadSession.pickingOrigin || arrayPickMode) return;
    const world = screenToWorld(e.clientX, e.clientY);
    const tightHit = findTopTightHitDomAware(e.clientX, e.clientY, world, false);
    if (!tightHit) return;
    const targetObj = tightHit;
    const targetLocked = targetObj.id === obj.id ? locked : isObjLocked(targetObj);
    e.stopPropagation();

    if (targetObj.type === 'text' || targetObj.type === 'sticky') {
      if (!targetLocked) onSetEditingTextId(targetObj.id);
    } else if (targetObj.type === 'equation') {
      if (!targetLocked) {
        onSelectIds([targetObj.id]);
        onEquationCursorChange(getInitialEditCursor(targetObj.latex));
        onSetEditingEquationId(targetObj.id);
      }
    } else if (targetObj.type === 'dimension') {
      if (!targetLocked) {
        const m = getCachedDimensionMetrics(targetObj, cadConfig);
        setDimOverrideDraft(targetObj.textOverride ?? m.formattedLabel);
        onSelectIds([targetObj.id]);
        onSetEditingDimensionId?.(targetObj.id);
      }
    } else if (targetObj.type === 'graph') {
      onDoubleClickGraph(targetObj);
    }
  };

  // V1.11.8-17 / V1.11.9-4: Abre menú contextual solo si el clic derecho toca un elemento seleccionado (los interiores vacíos traspasan)
  const tryOpenSelectionContextMenu = (
    e: React.MouseEvent,
    candidateObj?: CanvasObject
  ): boolean => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[contenteditable="true"], textarea, input, select')) {
      return true;
    }
    const world = screenToWorld(e.clientX, e.clientY);
    onContextMenuWorldPos?.(world);

    const isPointCommandActive = Boolean(
      cadSession.activeCommand ||
        cadSession.pickingOrigin ||
        arrayPickMode ||
        pendingTableSize ||
        pendingMarkerKind ||
        areaExportMode ||
        activeTool !== 'select'
    );
    if (isPointCommandActive || interaction.mode !== 'none') {
      return false;
    }

    const tightHit = findTopTightHitDomAware(
      e.clientX,
      e.clientY,
      world,
      e.shiftKey
    );

    const hitsSelectedObject = Boolean(
      tightHit
        ? selectedIdSet.has(tightHit.id)
        : candidateObj &&
            selectedIdSet.has(candidateObj.id) &&
            isClientPointInsideDomContent(candidateObj, e.clientX, e.clientY) &&
            isPointOnObjectTightHitbox(world, candidateObj, board.viewport.zoom, cadConfig)
    );

    if (!hitsSelectedObject) {
      return false;
    }

    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return false;
    setBoardContextAnchor(null);
    setElementMenuAnchor({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
    return true;
  };

  const tryOpenEmptyBoardContextMenu = (e: React.MouseEvent): boolean => {
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[contenteditable="true"], textarea, input, select')) {
      return false;
    }
    const world = screenToWorld(e.clientX, e.clientY);
    onContextMenuWorldPos?.(world);
    const isPointCommandActive = Boolean(
      cadSession.activeCommand ||
        cadSession.pickingOrigin ||
        arrayPickMode ||
        pendingTableSize ||
        pendingMarkerKind ||
        areaExportMode ||
        activeTool !== 'select'
    );
    if (isPointCommandActive || interaction.mode !== 'none') {
      return false;
    }
    const tightHit = findTopTightHitDomAware(
      e.clientX,
      e.clientY,
      world,
      e.shiftKey
    );
    if (tightHit) {
      return false;
    }
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return false;
    e.preventDefault();
    e.stopPropagation();
    setElementMenuAnchor(null);
    setBoardContextAnchor({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
    return true;
  };

  const handleObjectContextMenu = (e: React.MouseEvent, obj: CanvasObject) => {
    const handled = tryOpenSelectionContextMenu(e, obj);
    if (!handled) {
      const targetEl = e.target as HTMLElement | null;
      if (targetEl?.closest('[contenteditable="true"], textarea, input, select')) {
        return;
      }
      if (tryOpenEmptyBoardContextMenu(e)) {
        return;
      }
      e.preventDefault();
      setElementMenuAnchor(null);
      setBoardContextAnchor(null);
    }
  };

  const itemHandlersRef = useRef({
    pointerDown: handleObjectPointerDown,
    doubleClick: handleObjectDoubleClick,
    contextMenu: handleObjectContextMenu,
    repairText: handleRepairTextBox,
  });
  itemHandlersRef.current = {
    pointerDown: handleObjectPointerDown,
    doubleClick: handleObjectDoubleClick,
    contextMenu: handleObjectContextMenu,
    repairText: handleRepairTextBox,
  };

  const stableObjectPointerDown = useCallback(
    (e: React.PointerEvent, obj: CanvasObject, forceDragEvenIfEditing?: boolean) =>
      itemHandlersRef.current.pointerDown(e, obj, forceDragEvenIfEditing),
    []
  );
  const stableObjectDoubleClick = useCallback(
    (e: React.MouseEvent, obj: CanvasObject, locked: boolean) =>
      itemHandlersRef.current.doubleClick(e, obj, locked),
    []
  );
  const stableObjectContextMenu = useCallback(
    (e: React.MouseEvent, obj: CanvasObject) =>
      itemHandlersRef.current.contextMenu(e, obj),
    []
  );
  const stableRepairTextBox = useCallback(
    (id: string) => itemHandlersRef.current.repairText(id),
    []
  );
  const stableCommitTableWithSnapshot = useCallback(
    (objId: string, snapshotBefore: TableObject, nextTable: TableObject) => {
      if (onPushHistorySnapshot) {
        const preObjects = boardObjectsRef.current.map((item) =>
          item.id === objId ? snapshotBefore : item
        );
        onPushHistorySnapshot(preObjects);
        onUpdateObjects([objId], () => nextTable, false);
      } else {
        onUpdateObjects([objId], () => nextTable, true);
      }
    },
    [onPushHistorySnapshot, onUpdateObjects]
  );

  const renderTextContent = (obj: TextObject) => {
    const defaults = getDefaultRunStyle(obj);
    const safeAlign = normalizeTextAlign(obj?.align, 'left');
    const isAuto = resolveTextWidthMode(obj) === 'auto';
    const isLegacyUntagged = obj?.widthMode === undefined && obj?.autoWidth === undefined;
    const effectiveMaxAutoWidth = isLegacyUntagged
      ? Math.max(TEXT_AUTO_MAX_WIDTH, Number.isFinite(obj.width) ? obj.width : TEXT_AUTO_MAX_WIDTH)
      : TEXT_AUTO_MAX_WIDTH;
    const activeLang = obj.lang ?? getRememberedTextLang(defaultSpellcheckLang);
    const paragraphs = normalizarContenidoTexto(
      Array.isArray(obj?.paragraphs) && obj.paragraphs.length > 0
        ? obj.paragraphs
        : obj?.content,
      defaults,
      safeAlign,
      obj.listStyle || 'none'
    );
    const resolveTextColor = (color: string) =>
      obj.backgroundColor === 'transparent' ? resolveDisplayStrokeColor(color) : color;
    const isEditingThis = editingTextId === obj.id;
    const resetKey = `${isEditingThis ? 'edit' : 'view'}-${typeof obj.content === 'string' ? obj.content.length : 'invalid'}-${Array.isArray(obj.paragraphs) ? obj.paragraphs.length : 'none'}`;

    return (
      <TextObjectErrorBoundary
        objectId={obj.id}
        resetKey={resetKey}
        onRepair={handleRepairTextBox}
      >
        {isEditingThis ? (
          <RichTextEditor
            ref={activeRichTextEditorRef}
            showToolbar={false}
            paragraphs={paragraphs}
            defaults={defaults}
            defaultAlign={safeAlign}
            listStyle={obj.listStyle}
            backgroundColor={obj.backgroundColor}
            autoWidth={isAuto}
            maxAutoWidth={effectiveMaxAutoWidth}
            lang={activeLang}
            spellcheckEnabled={spellcheckEnabled}
            resolveColor={resolveTextColor}
            onChangeParagraphs={(nextParagraphs, recordHistory) =>
              onUpdateObjects(
                [obj.id],
                (o) => syncTextObjectFromParagraphs(o as TextObject, nextParagraphs),
                recordHistory
              )
            }
            onChangeListStyle={(nextListStyle) => {
              onUpdateObjects(
                [obj.id],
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
                true
              );
              requestAnimationFrame(() => activeRichTextEditorRef?.current?.focus());
            }}
            onChangeLang={(nextLang) => {
              onUpdateObjects(
                [obj.id],
                (o) => ({ ...(o as TextObject), lang: nextLang }),
                false
              );
            }}
            onSelectionSummaryChange={(summary) =>
              onRichTextSelectionSummaryChange?.(summary)
            }
            onAutoSizeChange={({ width, height }) => {
              const curHeight = Number.isFinite(obj.height) ? obj.height : 40;
              const curWidth = Number.isFinite(obj.width) ? obj.width : 160;
              const nextHeight = Math.max(28, height);
              const nextWidth =
                isAuto && width !== undefined ? Math.max(64, width) : curWidth;

              if (
                Math.abs(nextHeight - curHeight) > 1 ||
                (isAuto && Math.abs(nextWidth - curWidth) > 1)
              ) {
                onUpdateObjects(
                  [obj.id],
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
            listStyle={obj.listStyle}
            backgroundColor={obj.backgroundColor}
            autoWidth={isAuto}
            maxAutoWidth={effectiveMaxAutoWidth}
            resolveColor={resolveTextColor}
          />
        )}
      </TextObjectErrorBoundary>
    );
  };

  // Identificadores de patrón SVG de fondo (las variables fixedPage/gSize ya fueron inicializadas arriba)
  const patternId = `bg-pattern-${board.id}-${board.backgroundPattern}`;
  const pagePatternId = `page-bg-pattern-${board.id}-${board.backgroundPattern}`;

  const cursorKind: CanvasCursorKind =
    areaExportMode ||
    (arrayPickMode && arrayPickMode !== 'select-objects') ||
    pendingTableSize ||
    pendingMarkerKind ||
    cadSession.activeCommand ||
    cadSession.pickingOrigin
      ? 'crosshair'
      : interaction.mode === 'pan'
      ? 'grabbing'
      : spacePressed || activeTool === 'hand'
      ? 'grab'
      : activeTool === 'pen' ||
        activeTool === 'shape' ||
        activeTool === 'line' ||
        activeTool === 'cut' ||
        (activeTool === 'fill' && (toolOptions.fillApplyMode ?? 'point') === 'point')
      ? 'crosshair'
      : activeTool === 'eraser'
      ? 'eraser'
      : activeTool === 'text' || activeTool === 'equation'
      ? 'text'
      : 'default';

  // V1.11.8-14: Paleta efectiva del lienzo con soporte para el tema personalizado
  const boardTheme = useMemo(
    () =>
      getEffectiveBoardColors(
        theme,
        canvasBgMode,
        canvasBgCustomColor,
        customThemeColors
      ),
    [theme, canvasBgMode, canvasBgCustomColor, customThemeColors]
  );
  const frameBorderStroke = useMemo(
    () => getFrameBorderStroke(boardTheme),
    [boardTheme]
  );

  // Memoriza el generador SVG de papel y marco por hoja (con ID único por hoja para evitar colisiones de patrón)
  const renderFixedSheetSvgLayer = useCallback(
    (sheetIndex: number) => {
      if (!fixedPage) return null;
      try {
        const hasFrame = Boolean(sheetSettings.showFrame && pageFrame);
        const areaX = hasFrame && pageFrame ? pageFrame.x : 0;
        const areaY = hasFrame && pageFrame ? pageFrame.y : 0;
        const areaW = hasFrame && pageFrame ? pageFrame.width : fixedPage.width;
        const areaH = hasFrame && pageFrame ? pageFrame.height : fixedPage.height;
        const patId = `${pagePatternId}-s${sheetIndex}`;

        return (
          <svg
            width={fixedPage.width}
            height={fixedPage.height}
            className="block pointer-events-none"
          >
            {board.backgroundPattern !== 'blank' && (
              <>
                <defs>
                  {board.backgroundPattern === 'grid' && (
                    <pattern
                      id={patId}
                      x={areaX}
                      y={areaY}
                      width={gSize}
                      height={gSize}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        data-export-role="grid-stroke"
                        d={`M ${gSize} 0 L 0 0 0 ${gSize}`}
                        fill="none"
                        stroke={boardTheme.gridStroke}
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                      />
                    </pattern>
                  )}
                  {board.backgroundPattern === 'lined' && (
                    <pattern
                      id={patId}
                      x={areaX}
                      y={areaY}
                      width={gSize}
                      height={gSize}
                      patternUnits="userSpaceOnUse"
                    >
                      <line
                        data-export-role="lined-stroke"
                        x1={0}
                        y1={gSize}
                        x2={gSize}
                        y2={gSize}
                        stroke={boardTheme.linedStroke}
                        strokeWidth={1}
                        vectorEffect="non-scaling-stroke"
                      />
                    </pattern>
                  )}
                  {board.backgroundPattern === 'dotted' && (
                    <pattern
                      id={patId}
                      x={areaX}
                      y={areaY}
                      width={gSize}
                      height={gSize}
                      patternUnits="userSpaceOnUse"
                    >
                      <circle
                        data-export-role="dot-fill"
                        cx={1.5}
                        cy={1.5}
                        r={gSize <= 12 ? 0.95 : 1.25}
                        fill={boardTheme.dotFill}
                      />
                    </pattern>
                  )}
                  {board.backgroundPattern === 'isometric' && (
                    <pattern
                      id={patId}
                      x={areaX}
                      y={areaY}
                      width={gSize * 1.732}
                      height={gSize}
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        data-export-role="grid-stroke"
                        d={`M 0 0 L ${gSize * 1.732} ${gSize} M ${gSize * 1.732} 0 L 0 ${gSize} M ${(gSize * 1.732) / 2} 0 L ${(gSize * 1.732) / 2} ${gSize}`}
                        fill="none"
                        stroke={boardTheme.gridStroke}
                        strokeWidth={0.85}
                        vectorEffect="non-scaling-stroke"
                      />
                    </pattern>
                  )}
                </defs>
                <rect
                  x={areaX}
                  y={areaY}
                  width={areaW}
                  height={areaH}
                  fill={`url(#${patId})`}
                />
              </>
            )}

            {hasFrame && pageFrame && (
              <rect
                data-board-frame="true"
                data-export-role="frame-stroke"
                x={pageFrame.x}
                y={pageFrame.y}
                width={pageFrame.width}
                height={pageFrame.height}
                fill="none"
                stroke={frameBorderStroke}
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                shapeRendering="crispEdges"
              />
            )}
          </svg>
        );
      } catch (err) {
        // Protección contra fallos en dibujo del marco: muestra la hoja sin marco sin romper la pizarra
        console.error('[Ábaco] Error al renderizar el marco de hoja:', err);
        return null;
      }
    },
    [
      fixedPage?.width,
      fixedPage?.height,
      sheetSettings.showFrame,
      pageFrame,
      gSize,
      board.backgroundPattern,
      pagePatternId,
      boardTheme.gridStroke,
      boardTheme.linedStroke,
      boardTheme.dotFill,
      frameBorderStroke,
    ]
  );

  // Particiona los elementos por hoja cuando "Recortar dibujo al marco" está activo con múltiples hojas
  const clippedSheetBuckets = useMemo(() => {
    if (!fixedPage || !shouldClipToFrame || !pageFrame || sheets.length <= 1) {
      return null;
    }
    const bySheet: CanvasObject[][] = Array.from({ length: sheets.length }, () => []);
    const unowned: CanvasObject[] = [];
    for (const obj of renderedObjects) {
      const idx = findSheetIndexForObject(obj, sheets.length, fixedPage.width, fixedPage.height);
      if (idx >= 0 && idx < sheets.length) {
        bySheet[idx].push(obj);
      } else {
        unowned.push(obj);
      }
    }
    return { bySheet, unowned };
  }, [fixedPage?.width, fixedPage?.height, shouldClipToFrame, pageFrame, sheets.length, renderedObjects]);

  // Si el usuario activó "Adaptar colores de trazos al fondo", ajusta dinámicamente solo los trazos con bajo contraste
  const resolveDisplayStrokeColor = (color: string): string =>
    adaptStrokeColorsToCanvasBg
      ? adaptStrokeColorForCanvasBg(color, boardTheme.boardBg)
      : color;

  const stageCursorCss = useMemo(
    () =>
      getContrastCanvasCursor(
        theme,
        cursorKind,
        cursorSize,
        cursorColor,
        boardTheme.isDarkSurface,
        customThemeColors
      ),
    [theme, cursorKind, cursorSize, cursorColor, boardTheme.isDarkSurface, customThemeColors]
  );
  const cursorPalette = useMemo(
    () =>
      getThemeCursorPalette(
        theme,
        cursorColor,
        boardTheme.isDarkSurface,
        customThemeColors
      ),
    [theme, cursorColor, boardTheme.isDarkSurface, customThemeColors]
  );

  const selectedVisibleObjects = useMemo(() => {
    const selSet = new Set(selectedIds);
    return visibleObjects.filter((o) => selSet.has(o.id));
  }, [visibleObjects, selectedIds]);

  const fillSelectionPreviewFaces = useMemo(() => {
    if (activeTool !== 'fill' || (toolOptions.fillApplyMode ?? 'point') !== 'selection') {
      return [];
    }
    const unlockedSel = selectedVisibleObjects.filter((o) => !isObjLocked(o));
    if (unlockedSel.length === 0) return [];
    return detectClosedRegionsFromSelection(unlockedSel, board.layers, board.layerGroups);
  }, [
    activeTool,
    toolOptions.fillApplyMode,
    selectedVisibleObjects,
    board.layers,
    board.layerGroups,
  ]);

  const groupWorldBox = useMemo(() => {
    if (selectedVisibleObjects.length <= 1) return null;
    return getTightAwareObjectsWorldBoundingBox(selectedVisibleObjects);
  }, [selectedVisibleObjects]);

  // V1.11.8-13: Oculta recuadros punteados individuales internos de elementos pertenecientes a grupos cuando se muestra el marco unificado
  const hiddenGroupMemberOutlineIds = useMemo(() => {
    const hidden = new Set<string>();
    if (selectedVisibleObjects.length <= 1) return hidden;
    const safeGroups = board.groups ?? [];
    const topGroupCounts = new Map<string, number>();
    const topGroupByObj = new Map<string, string>();
    for (const o of selectedVisibleObjects) {
      if (!o.groupId) continue;
      const topId = getTopLevelGroupId(o.groupId, safeGroups);
      topGroupByObj.set(o.id, topId);
      topGroupCounts.set(topId, (topGroupCounts.get(topId) ?? 0) + 1);
    }
    for (const [objId, topId] of topGroupByObj.entries()) {
      if ((topGroupCounts.get(topId) ?? 0) >= 2) {
        hidden.add(objId);
      }
    }
    return hidden;
  }, [selectedVisibleObjects, board.groups]);

  const singleSelected =
    selectedIds.length === 1 ? visibleObjects.find((o) => o.id === selectedIds[0]) : null;

  const areaOverlayRect = (() => {
    if (!areaDrag || !stageRef.current) return null;
    const sr = stageRef.current.getBoundingClientRect();
    const x1 = Math.max(0, Math.min(areaDrag.startClient.x, areaDrag.currentClient.x) - sr.left);
    const y1 = Math.max(0, Math.min(areaDrag.startClient.y, areaDrag.currentClient.y) - sr.top);
    const x2 = Math.min(sr.width, Math.max(areaDrag.startClient.x, areaDrag.currentClient.x) - sr.left);
    const y2 = Math.min(sr.height, Math.max(areaDrag.startClient.y, areaDrag.currentClient.y) - sr.top);
    return { x: x1, y: y1, width: Math.max(1, x2 - x1), height: Math.max(1, y2 - y1) };
  })();

  return (
    <div
      ref={stageRef}
      onScroll={(e) => {
        // Evita desplazamiento interno silencioso de overflow-hidden al enfocar celdas parcialmente fuera del viewport
        if (e.currentTarget.scrollLeft !== 0 || e.currentTarget.scrollTop !== 0) {
          e.currentTarget.scrollLeft = 0;
          e.currentTarget.scrollTop = 0;
        }
      }}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={(e) => {
        releaseCapturedPointer(e.currentTarget, e.pointerId);
        forceResetInteraction();
      }}
      onLostPointerCapture={() => {
        capturedPointerRef.current = null;
        forceResetInteraction();
      }}
      onContextMenu={(e) => {
        if (activeTool === 'cut') {
          e.preventDefault();
          e.stopPropagation();
          setTrimPreview(null);
          setCutShiftHeld(false);
          cutShiftHeldRef.current = false;
          forceResetInteraction();
          onSwitchToSelect();
          return;
        }
        if (activeTool === 'fill') {
          e.preventDefault();
          e.stopPropagation();
          setFillPreview(null);
          setFillOpenClickNotice(false);
          onFillOpenNoticeChange?.(false);
          forceResetInteraction();
          onSwitchToSelect();
          return;
        }
        if (tryOpenSelectionContextMenu(e)) {
          return;
        }
        if (tryOpenEmptyBoardContextMenu(e)) {
          return;
        }
        e.preventDefault();
        onContextMenuWorldPos?.(screenToWorld(e.clientX, e.clientY));
        setElementMenuAnchor(null);
        setBoardContextAnchor(null);
      }}
      onPointerEnter={() => onCanvasPointerActivity?.(true)}
      onPointerLeave={() => {
        if (rafMoveRef.current !== null) {
          cancelAnimationFrame(rafMoveRef.current);
          rafMoveRef.current = null;
        }
        clearAcquireDwellTimer();
        pendingPointerMoveRef.current = null;
        pendingPenSamplesRef.current = [];
        if (interaction.mode === 'none') {
          clearDragAlignmentGuides();
          updateLiveCadCursor(null);
        }
        onCanvasPointerActivity?.(false);
        onPointerStageMove?.(null);
        onCursorWorldChange?.(null);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        const types = Array.from(e.dataTransfer.types || []);
        if (types.includes('text/abaco-block')) {
          setIsBlockDragOver(true);
          setIsDragOver(false);
        } else {
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => {
        setIsDragOver(false);
        setIsBlockDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        setIsBlockDragOver(false);
        const blockId = e.dataTransfer.getData('text/abaco-block');
        if (blockId) {
          const w = screenToWorld(e.clientX, e.clientY);
          onDropCustomBlock?.(blockId, w.x, w.y);
          return;
        }
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          const w = screenToWorld(e.clientX, e.clientY);
          onDropFiles(e.dataTransfer.files, w.x, w.y);
        }
      }}
      data-print-stage="true"
      data-fixed-page={fixedPage ? 'true' : undefined}
      style={{
        cursor: stageCursorCss,
        backgroundColor: fixedPage ? boardTheme.surroundingBg : boardTheme.boardBg,
      }}
      // V1.11.9-fix: min-w-0 min-h-0 asegura que el lienzo conserve sus dimensiones dentro del contenedor flex-col
      className="relative flex-1 min-w-0 min-h-0 overflow-hidden select-none touch-none"
    >
      {/* Regla de impresión exacta 1:1 para hojas de tamaño fijo sin escalado ni recorte de margen */}
      {fixedPage && (
        <style>{`
          @media print {
            @page {
              size: ${pxToMm(fixedPage.width).toFixed(2)}mm ${pxToMm(fixedPage.height).toFixed(2)}mm;
              margin: 0;
            }
            ${
              sheets.length > 1
                ? `
            [data-print-stage="true"][data-fixed-page="true"] {
              position: static !important;
              width: ${fixedPage.width}px !important;
              height: auto !important;
              overflow: visible !important;
              background: transparent !important;
              flex: none !important;
            }
            [data-print-stage="true"][data-fixed-page="true"] > [data-world-layer="true"] {
              position: static !important;
              transform: none !important;
              width: ${fixedPage.width}px !important;
              height: auto !important;
            }
            `
                : `
            [data-print-stage="true"][data-fixed-page="true"] {
              position: fixed !important;
              left: 0 !important;
              top: 0 !important;
              width: ${fixedPage.width}px !important;
              height: ${fixedPage.height}px !important;
              overflow: hidden !important;
              background: transparent !important;
            }
            [data-print-stage="true"][data-fixed-page="true"] > [data-world-layer="true"] {
              transform: none !important;
              left: 0 !important;
              top: 0 !important;
              width: ${fixedPage.width}px !important;
              height: ${fixedPage.height}px !important;
            }
            `
            }
            [data-board-background="true"] {
              box-shadow: none !important;
            }
          }
        `}</style>
      )}
      {/* OPT: 1.5 & 2.2 — Capa memoizada de fondo infinito y ejes */}
      <InfiniteBoardBgLayer
        hasFixedPage={Boolean(fixedPage)}
        backgroundPattern={board.backgroundPattern}
        showCoordinates={board.showCoordinates}
        patternId={patternId}
        gSize={gSize}
        panX={board.viewport.panX}
        panY={board.viewport.panY}
        zoom={board.viewport.zoom}
        gridStroke={boardTheme.gridStroke}
        linedStroke={boardTheme.linedStroke}
        dotFill={boardTheme.dotFill}
        axisStroke={boardTheme.axisStroke}
        axisText={boardTheme.axisText}
      />

      {/* World Transform Layer */}
      <div
        ref={worldLayerRef}
        data-world-layer="true"
        className="absolute top-0 left-0 origin-top-left"
        style={{
          transform: `translate(${board.viewport.panX}px, ${board.viewport.panY}px) scale(${board.viewport.zoom})`,
        }}
      >
        <div data-world-sheet-root="true" className="relative">
        {printActive && fixedPage && sheets.length > 1 ? (
          <>
            {sheets.map((sheet, sheetIdx) => {
              const sheetY = getSheetY(sheetIdx, fixedPage.height);
              return (
                <div
                  key={`print-sheet-${sheet.id}`}
                  className={`print-sheet-page ${
                    sheetIdx < sheets.length - 1 ? 'print-sheet-page-break' : ''
                  }`}
                  style={{
                    position: 'relative',
                    width: fixedPage.width,
                    height: fixedPage.height,
                    overflow: 'hidden',
                    backgroundColor: boardTheme.boardBg,
                  }}
                >
                  <div
                    data-board-background="true"
                    data-export-role="sheet-bg"
                    className="absolute inset-0 pointer-events-none overflow-hidden"
                    style={{ backgroundColor: boardTheme.boardBg }}
                  >
                    {renderFixedSheetSvgLayer(sheetIdx)}
                    {sheetIdx === 0 && board.showCoordinates && (
                      <svg
                        width={fixedPage.width}
                        height={fixedPage.height}
                        className="absolute inset-0 pointer-events-none"
                      >
                        <defs>
                          <pattern
                            id={`${pagePatternId}-print-axis-x-${sheetIdx}`}
                            x={fixedPage.width / 2}
                            y={fixedPage.height / 2 - 4}
                            width={gSize}
                            height={8}
                            patternUnits="userSpaceOnUse"
                          >
                            <line x1={0} y1={0} x2={0} y2={8} stroke={boardTheme.axisStroke} strokeWidth={1} />
                          </pattern>
                          <pattern
                            id={`${pagePatternId}-print-axis-y-${sheetIdx}`}
                            x={fixedPage.width / 2 - 4}
                            y={fixedPage.height / 2}
                            width={8}
                            height={gSize}
                            patternUnits="userSpaceOnUse"
                          >
                            <line x1={0} y1={0} x2={8} y2={0} stroke={boardTheme.axisStroke} strokeWidth={1} />
                          </pattern>
                        </defs>
                        <line
                          data-export-role="axis-stroke"
                          x1={0}
                          y1={fixedPage.height / 2}
                          x2={fixedPage.width}
                          y2={fixedPage.height / 2}
                          stroke={boardTheme.axisStroke}
                          strokeWidth={1.2}
                          vectorEffect="non-scaling-stroke"
                        />
                        <rect
                          x={0}
                          y={fixedPage.height / 2 - 4}
                          width={fixedPage.width}
                          height={8}
                          fill={`url(#${pagePatternId}-print-axis-x-${sheetIdx})`}
                        />
                        <line
                          data-export-role="axis-stroke"
                          x1={fixedPage.width / 2}
                          y1={0}
                          x2={fixedPage.width / 2}
                          y2={fixedPage.height}
                          stroke={boardTheme.axisStroke}
                          strokeWidth={1.2}
                          vectorEffect="non-scaling-stroke"
                        />
                        <rect
                          x={fixedPage.width / 2 - 4}
                          y={0}
                          width={8}
                          height={fixedPage.height}
                          fill={`url(#${pagePatternId}-print-axis-y-${sheetIdx})`}
                        />
                        <text
                          data-export-role="axis-text"
                          x={fixedPage.width / 2 + 6}
                          y={fixedPage.height / 2 - 6}
                          fill={boardTheme.axisText}
                          fontSize={10}
                          fontFamily="var(--font-mono)"
                        >
                          (0,0)
                        </text>
                      </svg>
                    )}
                  </div>
                  <div
                    style={
                      shouldClipToFrame && pageFrame
                        ? {
                            position: 'absolute',
                            left: pageFrame.x,
                            top: pageFrame.y,
                            width: pageFrame.width,
                            height: pageFrame.height,
                            overflow: 'hidden',
                            pointerEvents: 'none',
                          }
                        : {
                            position: 'absolute',
                            inset: 0,
                            overflow: 'hidden',
                            pointerEvents: 'none',
                          }
                    }
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: shouldClipToFrame && pageFrame ? -pageFrame.x : 0,
                        top: shouldClipToFrame && pageFrame ? -(sheetY + pageFrame.y) : -sheetY,
                        pointerEvents: 'none',
                      }}
                    >
                      <StaticObjectsLayer
                        objects={visibleObjects}
                        selectedIdSet={selectedIdSet}
                        layerMap={layerMap}
                        defaultInk={boardTheme.defaultInk}
                        disablePointerEvents={true}
                        editingTextId={null}
                        editingEquationId={null}
                        editingDimensionId={null}
                        editingTableId={null}
                        editingTableCell={null}
                        equationCursor={equationCursor}
                        dimOverrideDraft=""
                        zoom={1}
                        shouldClipToFrame={shouldClipToFrame}
                        pageFrameY={sheetY + (pageFrame ? pageFrame.y : 0)}
                        cadConfig={cadConfig}
                        isDarkSurface={boardTheme.isDarkSurface}
                        boardBg={boardTheme.boardBg}
                        adaptStrokeColorsToCanvasBg={adaptStrokeColorsToCanvasBg}
                        spellcheckEnabled={false}
                        defaultSpellcheckLang={defaultSpellcheckLang}
                        editingTextareaRef={editingTextareaRef}
                        equationInputRef={equationInputRef}
                        activeRichTextEditorRef={activeRichTextEditorRef}
                        onObjectPointerDown={stableObjectPointerDown}
                        onObjectDoubleClick={stableObjectDoubleClick}
                        onUpdateObjects={onUpdateObjects}
                        onSelectIds={onSelectIds}
                        onDeleteObjects={onDeleteObjects}
                        onSetEditingTextId={onSetEditingTextId}
                        onSetEditingEquationId={onSetEditingEquationId}
                        onSetEditingDimensionId={onSetEditingDimensionId}
                        onSetEditingTableCell={onSetEditingTableCell}
                        onEquationCursorChange={onEquationCursorChange}
                        onOpenEquationModal={onOpenEquationModal}
                        onRichTextSelectionSummaryChange={onRichTextSelectionSummaryChange}
                        onRepairTextBox={stableRepairTextBox}
                        onRepairTableObject={onRepairTableObject}
                        onCommitTableWithSnapshot={stableCommitTableWithSnapshot}
                        onDimOverrideDraftChange={setDimOverrideDraft}
                        onUndo={onUndo}
                        onRedo={onRedo}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        ) : (
          <>
        {/* Fixed-Size Page Sheets & Action Bars */}
        {fixedPage &&
          sheets.map((sheet, sheetIdx) => {
            const sheetY = getSheetY(sheetIdx, fixedPage.height);
            const invScreenScale = 1 / Math.max(0.2, board.viewport.zoom);
            const atSheetLimit = sheets.length >= MAX_SHEETS_PER_BOARD;
            const onlyOneSheet = sheets.length <= 1;
            return (
              <React.Fragment key={sheet.id}>
                {sheetIdx === 0 && (
                  <div
                    data-export-ignore="true"
                    className="no-print absolute left-0 pointer-events-none text-[11px] font-medium font-mono-tabular whitespace-nowrap select-none"
                    style={{
                      color: boardTheme.axisText,
                      top: sheetY - 22 * invScreenScale,
                      transform: `scale(${invScreenScale})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    {getBoardSizeSummary(board)}
                  </div>
                )}

                <div
                  data-export-ignore="true"
                  className="no-print absolute pointer-events-none text-[11px] font-medium font-mono-tabular whitespace-nowrap select-none"
                  style={{
                    color: boardTheme.axisText,
                    left: fixedPage.width,
                    top: sheetY - 22 * invScreenScale,
                    transform: `translateX(-100%) scale(${invScreenScale})`,
                    transformOrigin: 'top right',
                  }}
                >
                  Hoja {sheetIdx + 1}
                </div>

                <div
                  data-board-background="true"
                  data-export-role="sheet-bg"
                  data-sheet-index={sheetIdx}
                  className="absolute left-0 shadow-[0_10px_34px_rgba(15,23,42,0.18)] ring-1 ring-black/20 pointer-events-none overflow-hidden"
                  style={{
                    top: sheetY,
                    width: fixedPage.width,
                    height: fixedPage.height,
                    backgroundColor: boardTheme.boardBg,
                  }}
                >
                  {renderFixedSheetSvgLayer(sheetIdx)}

                  {sheetIdx === 0 && board.showCoordinates && (
                    <svg
                      width={fixedPage.width}
                      height={fixedPage.height}
                      className="absolute inset-0 pointer-events-none"
                    >
                      <defs>
                        <pattern
                          id={`${pagePatternId}-axis-x-${sheetIdx}`}
                          x={fixedPage.width / 2}
                          y={fixedPage.height / 2 - 4}
                          width={gSize}
                          height={8}
                          patternUnits="userSpaceOnUse"
                        >
                          <line x1={0} y1={0} x2={0} y2={8} stroke={boardTheme.axisStroke} strokeWidth={1} />
                        </pattern>
                        <pattern
                          id={`${pagePatternId}-axis-y-${sheetIdx}`}
                          x={fixedPage.width / 2 - 4}
                          y={fixedPage.height / 2}
                          width={8}
                          height={gSize}
                          patternUnits="userSpaceOnUse"
                        >
                          <line x1={0} y1={0} x2={8} y2={0} stroke={boardTheme.axisStroke} strokeWidth={1} />
                        </pattern>
                      </defs>
                      <line
                        data-export-role="axis-stroke"
                        x1={0}
                        y1={fixedPage.height / 2}
                        x2={fixedPage.width}
                        y2={fixedPage.height / 2}
                        stroke={boardTheme.axisStroke}
                        strokeWidth={1.2}
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x={0}
                        y={fixedPage.height / 2 - 4}
                        width={fixedPage.width}
                        height={8}
                        fill={`url(#${pagePatternId}-axis-x-${sheetIdx})`}
                      />
                      <line
                        data-export-role="axis-stroke"
                        x1={fixedPage.width / 2}
                        y1={0}
                        x2={fixedPage.width / 2}
                        y2={fixedPage.height}
                        stroke={boardTheme.axisStroke}
                        strokeWidth={1.2}
                        vectorEffect="non-scaling-stroke"
                      />
                      <rect
                        x={fixedPage.width / 2 - 4}
                        y={0}
                        width={8}
                        height={fixedPage.height}
                        fill={`url(#${pagePatternId}-axis-y-${sheetIdx})`}
                      />
                      <text
                        data-export-role="axis-text"
                        x={fixedPage.width / 2 + 6}
                        y={fixedPage.height / 2 - 6}
                        fill={boardTheme.axisText}
                        fontSize={10}
                        fontFamily="var(--font-mono)"
                      >
                        (0,0)
                      </text>
                    </svg>
                  )}
                </div>

                {/* Barra discreta de acciones por hoja (tamaño constante sin importar zoom, no exportable/imprimible) */}
                {!exportOrPrintActive && (
                  <div
                    data-export-ignore="true"
                    data-sheet-toolbar={sheetIdx}
                    role="toolbar"
                    aria-label={`Acciones de hoja ${sheetIdx + 1}`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    className="no-print pointer-events-auto absolute z-30 flex items-center gap-1 rounded-lg border px-1.5 py-1 whitespace-nowrap select-none"
                    style={{
                      left: fixedPage.width / 2,
                      top: sheetY + fixedPage.height + 10 * invScreenScale,
                      transform: `translateX(-50%) scale(${invScreenScale})`,
                      transformOrigin: 'top center',
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      color: '#1e293b',
                      boxShadow: '0 4px 14px rgba(15, 23, 42, 0.14)',
                    }}
                  >
                    <button
                      type="button"
                      disabled={atSheetLimit}
                      onClick={() => onAddSheetAfter?.(sheetIdx)}
                      title={
                        atSheetLimit
                          ? `Límite máximo de ${MAX_SHEETS_PER_BOARD} hojas alcanzado`
                          : 'Agregar una hoja en blanco después de esta'
                      }
                      aria-label={`Agregar hoja después de la hoja ${sheetIdx + 1}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+ Hoja</span>
                    </button>
                    <span className="w-px h-3.5 bg-slate-200" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={atSheetLimit}
                      onClick={() => onDuplicateSheet?.(sheetIdx)}
                      title={
                        atSheetLimit
                          ? `Límite máximo de ${MAX_SHEETS_PER_BOARD} hojas alcanzado`
                          : 'Duplicar esta hoja con todo su contenido'
                      }
                      aria-label={`Duplicar hoja ${sheetIdx + 1}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicar</span>
                    </button>
                    <span className="w-px h-3.5 bg-slate-200" aria-hidden="true" />
                    <button
                      type="button"
                      disabled={onlyOneSheet}
                      onClick={() => onRequestDeleteSheet?.(sheetIdx)}
                      title={
                        onlyOneSheet
                          ? 'No se puede eliminar la única hoja del pizarrón'
                          : `Eliminar hoja ${sheetIdx + 1} y su contenido`
                      }
                      aria-label={`Eliminar hoja ${sheetIdx + 1}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-red-500"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Eliminar</span>
                    </button>
                  </div>
                )}
              </React.Fragment>
            );
          })}

        {/* Capa de elementos con recorte opcional al área útil del marco (por hoja en pizarrones multihoja) */}
        {clippedSheetBuckets && fixedPage && pageFrame ? (
          <>
            {clippedSheetBuckets.unowned.length > 0 && (
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  overflow: 'visible',
                  pointerEvents: 'none',
                }}
              >
                <StaticObjectsLayer
                  objects={clippedSheetBuckets.unowned}
                  selectedIdSet={selectedIdSet}
                  draggingIdSet={draggingIdSet}
                  layerMap={layerMap}
                  defaultInk={boardTheme.defaultInk}
                  disablePointerEvents={
                    activeTool === 'pen' ||
                    activeTool === 'eraser' ||
                    activeTool === 'cut' ||
                    activeTool === 'fill' ||
                    Boolean(pendingTableSize) ||
                    Boolean(pendingMarkerKind)
                  }
                  editingTextId={editingTextId}
                  editingEquationId={editingEquationId}
                  editingDimensionId={editingDimensionId}
                  editingTableId={editingTableId}
                  editingTableCell={editingTableCell}
                  equationCursor={equationCursor}
                  equationSelection={equationSelection}
                  dimOverrideDraft={dimOverrideDraft}
                  zoom={board.viewport.zoom}
                  shouldClipToFrame={false}
                  pageFrameY={null}
                  cadConfig={cadConfig}
                  isDarkSurface={boardTheme.isDarkSurface}
                  boardBg={boardTheme.boardBg}
                  adaptStrokeColorsToCanvasBg={adaptStrokeColorsToCanvasBg}
                  spellcheckEnabled={spellcheckEnabled}
                  defaultSpellcheckLang={defaultSpellcheckLang}
                  editingTextareaRef={editingTextareaRef}
                  equationInputRef={equationInputRef}
                  equationEditorRef={equationEditorRef}
                  activeRichTextEditorRef={activeRichTextEditorRef}
                  onTextTightBoundsMeasured={handleTextTightBoundsMeasured}
                  onSyncTextHeight={stableSyncTextHeight}
                  onObjectPointerDown={stableObjectPointerDown}
                  onObjectDoubleClick={stableObjectDoubleClick}
                  onObjectContextMenu={stableObjectContextMenu}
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
                  onRepairTextBox={stableRepairTextBox}
                  onRepairTableObject={onRepairTableObject}
                  onCommitTableWithSnapshot={stableCommitTableWithSnapshot}
                  clearTableCellSelectionVersion={clearTableCellSelectionVersion}
                  onTableSelectedCellsChange={onTableSelectedCellsChange}
                  onConvertDocumentToTable={onConvertDocumentToTable}
                  onDimOverrideDraftChange={setDimOverrideDraft}
                  onUndo={onUndo}
                  onRedo={onRedo}
                />
              </div>
            )}
            {sheets.map((sheet, sheetIdx) => {
              const sheetY = getSheetY(sheetIdx, fixedPage.height);
              const sheetObjs = clippedSheetBuckets.bySheet[sheetIdx] || [];
              if (sheetObjs.length === 0) return null;
              return (
                <div
                  key={`clip-sheet-${sheet.id}`}
                  data-frame-clip-layer="true"
                  style={{
                    position: 'absolute',
                    left: pageFrame.x,
                    top: sheetY + pageFrame.y,
                    width: pageFrame.width,
                    height: pageFrame.height,
                    overflow: 'hidden',
                    pointerEvents: 'none',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: -pageFrame.x,
                      top: -(sheetY + pageFrame.y),
                      pointerEvents: 'none',
                    }}
                  >
                    <StaticObjectsLayer
                      objects={sheetObjs}
                      selectedIdSet={selectedIdSet}
                      draggingIdSet={draggingIdSet}
                      layerMap={layerMap}
                      defaultInk={boardTheme.defaultInk}
                      disablePointerEvents={
                        activeTool === 'pen' ||
                        activeTool === 'eraser' ||
                        activeTool === 'cut' ||
                        activeTool === 'fill' ||
                        Boolean(pendingTableSize) ||
                        Boolean(pendingMarkerKind)
                      }
                      editingTextId={exportOrPrintActive || printActive ? null : editingTextId}
                      editingEquationId={exportOrPrintActive || printActive ? null : editingEquationId}
                      editingDimensionId={exportOrPrintActive || printActive ? null : editingDimensionId}
                      editingTableId={exportOrPrintActive || printActive ? null : editingTableId}
                      editingTableCell={exportOrPrintActive || printActive ? null : editingTableCell}
                      equationCursor={equationCursor}
                      equationSelection={equationSelection}
                      dimOverrideDraft={dimOverrideDraft}
                      zoom={board.viewport.zoom}
                      shouldClipToFrame={shouldClipToFrame}
                      pageFrameY={sheetY + pageFrame.y}
                      cadConfig={cadConfig}
                      isDarkSurface={boardTheme.isDarkSurface}
                      boardBg={boardTheme.boardBg}
                      adaptStrokeColorsToCanvasBg={adaptStrokeColorsToCanvasBg}
                      spellcheckEnabled={spellcheckEnabled}
                      defaultSpellcheckLang={defaultSpellcheckLang}
                      editingTextareaRef={editingTextareaRef}
                      equationInputRef={equationInputRef}
                      equationEditorRef={equationEditorRef}
                      activeRichTextEditorRef={activeRichTextEditorRef}
                      onTextTightBoundsMeasured={handleTextTightBoundsMeasured}
                      onSyncTextHeight={stableSyncTextHeight}
                      onObjectPointerDown={stableObjectPointerDown}
                      onObjectDoubleClick={stableObjectDoubleClick}
                      onObjectContextMenu={stableObjectContextMenu}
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
                      onRepairTextBox={stableRepairTextBox}
                      onRepairTableObject={onRepairTableObject}
                      onCommitTableWithSnapshot={stableCommitTableWithSnapshot}
                      clearTableCellSelectionVersion={clearTableCellSelectionVersion}
                      onTableSelectedCellsChange={onTableSelectedCellsChange}
                      onConvertDocumentToTable={onConvertDocumentToTable}
                      onDimOverrideDraftChange={setDimOverrideDraft}
                      onUndo={onUndo}
                      onRedo={onRedo}
                    />
                  </div>
                </div>
              );
            })}
            {/* Previsualización de trazo/figura/línea activa sin recorte entre hojas */}
            {interaction.mode === 'pen' && interaction.draftPoints && (() => {
              const eff = getEffectiveToolByLayer(toolOptions);
              const isHl = Boolean(toolOptions.penHighlighter);
              const col = !isHl && eff.color && activeLayer
                ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
                : toolOptions.penColor;
              const sw = !isHl && eff.strokeWidth && activeLayer
                ? resolveLayerStrokeWidth(activeLayer)
                : toolOptions.penWidth;
              const op = !isHl && eff.opacity && activeLayer
                ? resolveLayerOpacity(activeLayer)
                : toolOptions.penOpacity;
              return (
              <svg className="overflow-visible pointer-events-none absolute top-0 left-0" width={1} height={1}>
                <path
                  d={buildSmoothSvgPath(interaction.draftPoints)}
                  fill="none"
                  stroke={resolveDisplayStrokeColor(col)}
                  strokeWidth={sw}
                  strokeOpacity={op}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              );
            })()}
            {interaction.mode === 'draw-shape' &&
              interaction.currentWorld &&
              (() => {
                const p1 = interaction.startWorld;
                const p2 = interaction.currentWorld;
                const x = Math.min(p1.x, p2.x);
                const y = Math.min(p1.y, p2.y);
                const w = Math.abs(p2.x - p1.x);
                const h = Math.abs(p2.y - p1.y);
                if (w < 1 && h < 1) return null;
                const safeW = Math.max(1, w);
                const safeH = Math.max(1, h);
                const eff = getEffectiveToolByLayer(toolOptions);
                const col = eff.color && activeLayer
                  ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
                  : toolOptions.shapeStrokeColor;
                const sw = eff.strokeWidth && activeLayer
                  ? resolveLayerStrokeWidth(activeLayer)
                  : toolOptions.shapeStrokeWidth;
                const st = eff.strokeStyle && activeLayer
                  ? resolveLayerStrokeStyle(activeLayer)
                  : toolOptions.shapeStrokeStyle;
                const op = eff.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;
                return (
                  <svg
                    data-export-ignore="true"
                    shapeRendering="geometricPrecision"
                    className="overflow-visible pointer-events-none absolute top-0 left-0 z-30"
                    style={{ left: x, top: y, opacity: op }}
                    width={safeW}
                    height={safeH}
                    viewBox={`0 0 ${safeW} ${safeH}`}
                  >
                    {renderShapeSvgElement(toolOptions.shapeKind, safeW, safeH, {
                      strokeColor: resolveDisplayStrokeColor(col),
                      fillColor: toolOptions.shapeFillColor,
                      strokeWidth: sw,
                      strokeStyle: st,
                      polygonSides: toolOptions.polygonSides,
                      arcStartAngle: 0,
                      arcEndAngle: 220,
                    })}
                  </svg>
                );
              })()}
            {interaction.mode === 'draw-line' &&
              interaction.currentWorld &&
              renderLiveDrawLinePreview(interaction.startWorld, interaction.currentWorld)}
          </>
        ) : (
        <div
          data-frame-clip-layer="true"
          style={
            shouldClipToFrame && pageFrame
              ? {
                  position: 'absolute',
                  left: pageFrame.x,
                  top: pageFrame.y,
                  width: pageFrame.width,
                  height: pageFrame.height,
                  overflow: 'hidden',
                  pointerEvents: 'none',
                }
              : {
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: 0,
                  height: 0,
                  overflow: 'visible',
                  pointerEvents: 'none',
                }
          }
        >
          <div
            style={{
              position: 'absolute',
              left: shouldClipToFrame && pageFrame ? -pageFrame.x : 0,
              top: shouldClipToFrame && pageFrame ? -pageFrame.y : 0,
              pointerEvents: 'none',
            }}
          >
        {/* OPT: 1.5, 2.2, 2.3, 2.5, 2.6 — Capa memoizada de contenido estático con culling */}
        <StaticObjectsLayer
          objects={renderedObjects}
          selectedIdSet={selectedIdSet}
          draggingIdSet={draggingIdSet}
          layerMap={layerMap}
          defaultInk={boardTheme.defaultInk}
          disablePointerEvents={
            activeTool === 'pen' ||
            activeTool === 'eraser' ||
            activeTool === 'cut' ||
            activeTool === 'fill' ||
            Boolean(pendingTableSize) ||
            Boolean(pendingMarkerKind)
          }
          editingTextId={exportOrPrintActive || printActive ? null : editingTextId}
          editingEquationId={exportOrPrintActive || printActive ? null : editingEquationId}
          editingDimensionId={exportOrPrintActive || printActive ? null : editingDimensionId}
          editingTableId={exportOrPrintActive || printActive ? null : editingTableId}
          editingTableCell={exportOrPrintActive || printActive ? null : editingTableCell}
          equationCursor={equationCursor}
          equationSelection={equationSelection}
          dimOverrideDraft={dimOverrideDraft}
          zoom={board.viewport.zoom}
          shouldClipToFrame={shouldClipToFrame}
          pageFrameY={pageFrame ? pageFrame.y : null}
          cadConfig={cadConfig}
          isDarkSurface={boardTheme.isDarkSurface}
          boardBg={boardTheme.boardBg}
          adaptStrokeColorsToCanvasBg={adaptStrokeColorsToCanvasBg}
          spellcheckEnabled={spellcheckEnabled}
          defaultSpellcheckLang={defaultSpellcheckLang}
          editingTextareaRef={editingTextareaRef}
          equationInputRef={equationInputRef}
          equationEditorRef={equationEditorRef}
          activeRichTextEditorRef={activeRichTextEditorRef}
          onTextTightBoundsMeasured={handleTextTightBoundsMeasured}
          onSyncTextHeight={stableSyncTextHeight}
          onObjectPointerDown={stableObjectPointerDown}
          onObjectDoubleClick={stableObjectDoubleClick}
          onObjectContextMenu={stableObjectContextMenu}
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
          onRepairTextBox={stableRepairTextBox}
          onRepairTableObject={onRepairTableObject}
          onCommitTableWithSnapshot={stableCommitTableWithSnapshot}
          clearTableCellSelectionVersion={clearTableCellSelectionVersion}
          externalTableSelectedCells={externalTableSelectedCells}
          tableFormatPainterActive={tableFormatPainterActive}
          canPasteTableCells={canPasteTableCells}
          onTableSelectedCellsChange={onTableSelectedCellsChange}
          onTableCutCells={onTableCutCells}
          onTableCopyCells={onTableCopyCells}
          onTablePasteCells={onTablePasteCells}
          onToggleTableFormatPainter={onToggleTableFormatPainter}
          onTableApplyFormatPainter={onTableApplyFormatPainter}
          onConvertDocumentToTable={onConvertDocumentToTable}
          onDimOverrideDraftChange={setDimOverrideDraft}
          onUndo={onUndo}
          onRedo={onRedo}
        />

        {interaction.mode === 'pen' && interaction.draftPoints && (() => {
          const eff = getEffectiveToolByLayer(toolOptions);
          const isHl = Boolean(toolOptions.penHighlighter);
          const col = !isHl && eff.color && activeLayer
            ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
            : toolOptions.penColor;
          const sw = !isHl && eff.strokeWidth && activeLayer
            ? resolveLayerStrokeWidth(activeLayer)
            : toolOptions.penWidth;
          const op = !isHl && eff.opacity && activeLayer
            ? resolveLayerOpacity(activeLayer)
            : toolOptions.penOpacity;
          return (
          <svg className="overflow-visible pointer-events-none absolute top-0 left-0" width={1} height={1}>
            <path
              d={buildSmoothSvgPath(interaction.draftPoints)}
              fill="none"
              stroke={resolveDisplayStrokeColor(col)}
              strokeWidth={sw}
              strokeOpacity={op}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          );
        })()}

        {interaction.mode === 'draw-shape' &&
          interaction.currentWorld &&
          (() => {
            const p1 = interaction.startWorld;
            const p2 = interaction.currentWorld;
            const x = Math.min(p1.x, p2.x);
            const y = Math.min(p1.y, p2.y);
            const w = Math.abs(p2.x - p1.x);
            const h = Math.abs(p2.y - p1.y);
            if (w < 1 && h < 1) return null;
            const safeW = Math.max(1, w);
            const safeH = Math.max(1, h);
            const eff = getEffectiveToolByLayer(toolOptions);
            const col = eff.color && activeLayer
              ? resolveLayerDisplayColor(activeLayer, boardTheme.defaultInk)
              : toolOptions.shapeStrokeColor;
            const sw = eff.strokeWidth && activeLayer
              ? resolveLayerStrokeWidth(activeLayer)
              : toolOptions.shapeStrokeWidth;
            const st = eff.strokeStyle && activeLayer
              ? resolveLayerStrokeStyle(activeLayer)
              : toolOptions.shapeStrokeStyle;
            const op = eff.opacity && activeLayer ? resolveLayerOpacity(activeLayer) : 1;
            return (
              <svg
                data-export-ignore="true"
                shapeRendering="geometricPrecision"
                className="overflow-visible pointer-events-none absolute top-0 left-0 z-30"
                style={{ left: x, top: y, opacity: op }}
                width={safeW}
                height={safeH}
                viewBox={`0 0 ${safeW} ${safeH}`}
              >
                {renderShapeSvgElement(toolOptions.shapeKind, safeW, safeH, {
                  strokeColor: resolveDisplayStrokeColor(col),
                  fillColor: toolOptions.shapeFillColor,
                  strokeWidth: sw,
                  strokeStyle: st,
                  polygonSides: toolOptions.polygonSides,
                  arcStartAngle: 0,
                  arcEndAngle: 220,
                })}
              </svg>
            );
          })()}

        {interaction.mode === 'draw-line' &&
          interaction.currentWorld &&
          renderLiveDrawLinePreview(interaction.startWorld, interaction.currentWorld)}
          </div>
        </div>
        )}
        </>
        )}

        {/* OPT: 2.2 — Contornos y manejadores solo sobre los objetos seleccionados (evita recorrer todo visibleObjects) */}
        {selectedVisibleObjects.map((obj) => {
          const locked = isObjLocked(obj);
          const zoomNow = Math.max(0.1, board.viewport.zoom);
          const invZ = 1 / zoomNow;
          // Oculta y desactiva por completo los manejadores cuando hay comando CAD/selección de puntos o herramienta distinta de Selección
          const isPointCommandActive = Boolean(
            cadSession.activeCommand ||
              cadSession.pickingOrigin ||
              arrayPickMode ||
              pendingTableSize ||
              pendingMarkerKind ||
              areaExportMode ||
              activeTool !== 'select'
          );
          const showSelectionOutline =
            !hiddenGroupMemberOutlineIds.has(obj.id) &&
            editingEquationId !== obj.id &&
            editingDimensionId !== obj.id &&
            !(editingTableId === obj.id && Boolean(editingTableCell));
          const handlesEnabled = !isPointCommandActive && !locked && singleSelected?.id === obj.id;
          const showSolidMirrorBar =
            handlesEnabled &&
            interaction.mode === 'none' &&
            obj.type === 'shape' &&
            is3DSolidShape(obj.shapeKind);
          const showShapeVertices = handlesEnabled && obj.type === 'shape';
          const showLineHandles = handlesEnabled && obj.type === 'line';
          const showDimensionOffsetHandle =
            handlesEnabled && editingDimensionId !== obj.id && obj.type === 'dimension';

          // V1.11.9-20 / V1.11.10-2: Caja local ajustada para líneas y cuadros de texto transparentes
          let selLocalX = 0;
          let selLocalY = 0;
          let selLocalW = obj.width;
          let selLocalH = obj.height;
          if (obj.type === 'line') {
            const sp = obj.startPoint;
            const ep = obj.endPoint;
            const linePad = Math.max(2, (obj.strokeWidth || 2) / 2);
            const lPts = [sp, ep];
            if (obj.lineKind === 'connector' && obj.controlPoint) {
              lPts.push(obj.controlPoint);
            }
            let lMinX = Infinity;
            let lMinY = Infinity;
            let lMaxX = -Infinity;
            let lMaxY = -Infinity;
            for (const p of lPts) {
              lMinX = Math.min(lMinX, p.x - linePad);
              lMinY = Math.min(lMinY, p.y - linePad);
              lMaxX = Math.max(lMaxX, p.x + linePad);
              lMaxY = Math.max(lMaxY, p.y + linePad);
            }
            selLocalX = lMinX;
            selLocalY = lMinY;
            selLocalW = Math.max(4, lMaxX - lMinX);
            selLocalH = Math.max(4, lMaxY - lMinY);
          } else if (
            obj.type === 'text' &&
            (!obj.backgroundColor || obj.backgroundColor === 'transparent') &&
            editingTextId !== obj.id
          ) {
            const tight = getCachedTextTightLocalBox(obj);
            if (tight) {
              const pad = 3.5 * invZ;
              selLocalX = tight.x - pad;
              selLocalY = tight.y - pad;
              selLocalW = Math.max(12 * invZ, tight.width + pad * 2);
              selLocalH = Math.max(12 * invZ, tight.height + pad * 2);
            }
          }

          // Detección de líneas o cajas muy delgadas (< 14 px en pantalla) para no amontonar cuadros de redimensionamiento
          const isThinLine =
            obj.type === 'line' &&
            (Math.abs(obj.endPoint.x - obj.startPoint.x) * zoomNow < 14 ||
              Math.abs(obj.endPoint.y - obj.startPoint.y) * zoomNow < 14 ||
              obj.width * zoomNow <= 17 ||
              obj.height * zoomNow <= 17);
          const isThinWidth = selLocalW * zoomNow < 14;
          const isThinHeight = selLocalH * zoomNow < 14;

          if (
            !showSelectionOutline &&
            !showSolidMirrorBar &&
            !showShapeVertices &&
            !showLineHandles &&
            !showDimensionOffsetHandle
          ) {
            return null;
          }

          const resizePositions: [HandleDir, string, number, number][] = [
            ['nw', 'cursor-nwse-resize', 0, 0],
            ['n', 'cursor-ns-resize', selLocalW / 2, 0],
            ['ne', 'cursor-nesw-resize', selLocalW, 0],
            ['e', 'cursor-ew-resize', selLocalW, selLocalH / 2],
            ['se', 'cursor-nwse-resize', selLocalW, selLocalH],
            ['s', 'cursor-ns-resize', selLocalW / 2, selLocalH],
            ['sw', 'cursor-nesw-resize', 0, selLocalH],
            ['w', 'cursor-ew-resize', 0, selLocalH / 2],
          ];
          const visibleResizeDirs =
            isThinLine || obj.type === 'table'
              ? []
              : resizePositions.filter(([dir]) => {
                  if (isThinWidth && isThinHeight) return dir === 'se';
                  if (isThinHeight && (dir === 'e' || dir === 'w')) return false;
                  if (isThinWidth && (dir === 'n' || dir === 's')) return false;
                  return true;
                });
          const resizeWorldPts = visibleResizeDirs.map(([, , lx, ly]) =>
            localToWorld({ x: selLocalX + lx, y: selLocalY + ly }, obj)
          );

          return (
            <div
              key={`sel-${obj.id}`}
              data-sel-obj-id={obj.id}
              data-export-ignore="true"
              style={{
                position: 'absolute',
                left: obj.x,
                top: obj.y,
                width: obj.width,
                height: obj.height,
                transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                transformOrigin: 'center center',
                zIndex: obj.zIndex + 1000,
                pointerEvents: 'none',
              }}
            >
              {showSelectionOutline && (
                <div
                  className="absolute pointer-events-none"
                  style={{
                    left: selLocalX,
                    top: selLocalY,
                    width: selLocalW,
                    height: selLocalH,
                    borderStyle:
                      selectedVisibleObjects.length > 1 || locked || obj.type === 'dimension'
                        ? 'dashed'
                        : 'solid',
                    borderWidth: `${(selectedVisibleObjects.length > 1 ? 1 : 1.5) * invZ}px`,
                    borderColor: locked
                      ? '#f59e0b'
                      : obj.type === 'dimension'
                      ? '#0ea5e9'
                      : selectedVisibleObjects.length > 1
                      ? 'rgba(37, 99, 235, 0.45)'
                      : '#2563eb',
                  }}
                >
                  {handlesEnabled && obj.type !== 'dimension' && (
                    <>
                      {/* V1.11.10-10: Bordes del marco de tabla arrastrables para mover toda la tabla sin estorbar celdas */}
                      {obj.type === 'table' && selectedVisibleObjects.length === 1 && !locked && (
                        <>
                          <div
                            title="Mover tabla"
                            onPointerDown={(e) => handleObjectPointerDown(e, obj, true)}
                            style={{ left: 8 * invZ, right: 8 * invZ, top: -3 * invZ, height: 6 * invZ }}
                            className="pointer-events-auto absolute cursor-move"
                          />
                          <div
                            title="Mover tabla"
                            onPointerDown={(e) => handleObjectPointerDown(e, obj, true)}
                            style={{ left: 8 * invZ, right: 8 * invZ, bottom: -3 * invZ, height: 6 * invZ }}
                            className="pointer-events-auto absolute cursor-move"
                          />
                          <div
                            title="Mover tabla"
                            onPointerDown={(e) => handleObjectPointerDown(e, obj, true)}
                            style={{ top: 8 * invZ, bottom: 8 * invZ, left: -3 * invZ, width: 6 * invZ }}
                            className="pointer-events-auto absolute cursor-move"
                          />
                          <div
                            title="Mover tabla"
                            onPointerDown={(e) => handleObjectPointerDown(e, obj, true)}
                            style={{ top: 8 * invZ, bottom: 8 * invZ, right: -3 * invZ, width: 6 * invZ }}
                            className="pointer-events-auto absolute cursor-move"
                          />
                        </>
                      )}

                      {/* Manejador de rotación centrado respecto al contorno visible (tamaño constante 10 px con zona de clic de 16 px) */}
                      <div
                        style={{
                          left: selLocalW / 2,
                          top: -22 * invZ,
                          width: `${1.5 * invZ}px`,
                          height: `${22 * invZ}px`,
                          transform: 'translateX(-50%)',
                        }}
                        className="absolute bg-blue-600 pointer-events-none"
                      />
                      <div
                        onPointerDown={(e) => handleRotateHandleDown(e, obj)}
                        title="Rotar objeto (Shift: múltiplos de 15°)"
                        style={{
                          left: selLocalW / 2,
                          top: -24 * invZ,
                          width: 16,
                          height: 16,
                          transform: `translate(-50%, -50%) scale(${invZ})`,
                        }}
                        className="pointer-events-auto absolute flex items-center justify-center cursor-grab group/hdl"
                      >
                        <span
                          className="w-[10px] h-[10px] rounded-full bg-white border-[1.5px] border-blue-600 transition-transform group-hover/hdl:scale-115"
                          style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.28)' }}
                        />
                      </div>

                      {visibleResizeDirs.map(([dir, cursorCls, lx, ly], rIdx) => {
                        const thisWorld = resizeWorldPts[rIdx];
                        const siblings = resizeWorldPts.filter((_, j) => j !== rIdx);
                        return (
                          <div
                            key={dir}
                            onPointerDown={(e) =>
                              handleResizeHandleDown(e, obj, dir, thisWorld, siblings)
                            }
                            style={{
                              left: lx,
                              top: ly,
                              width: 16,
                              height: 16,
                              transform: `translate(-50%, -50%) scale(${invZ})`,
                            }}
                            className={`pointer-events-auto absolute flex items-center justify-center group/hdl ${cursorCls}`}
                          >
                            <span
                              className="w-[8px] h-[8px] rounded-[1.5px] bg-white border-[1.5px] border-blue-600 transition-transform group-hover/hdl:scale-115"
                              style={{ boxShadow: '0 0 0 1px rgba(255,255,255,0.7), 0 1px 2px rgba(15,23,42,0.25)' }}
                            />
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>
              )}

              {showSolidMirrorBar && obj.type === 'shape' && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    left: obj.width / 2,
                    top: obj.height + 10 * invZ,
                    transform: `translateX(-50%) scale(${invZ})`,
                    transformOrigin: 'top center',
                  }}
                  className="pointer-events-auto absolute flex items-center gap-1 px-1.5 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 shadow-lg z-40 whitespace-nowrap"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateObjects(
                        [obj.id],
                        (o) => ({ ...(o as ShapeObject), flipX: !(o as ShapeObject).flipX }),
                        true
                      )
                    }
                    title="Invertir horizontalmente (espejo)"
                    className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                      obj.flipX
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>H</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateObjects(
                        [obj.id],
                        (o) => ({ ...(o as ShapeObject), flipY: !(o as ShapeObject).flipY }),
                        true
                      )
                    }
                    title="Invertir verticalmente (espejo)"
                    className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                      obj.flipY
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <FlipVertical2 className="w-3.5 h-3.5" />
                    <span>V</span>
                  </button>
                </div>
              )}

              {showShapeVertices &&
                obj.type === 'shape' &&
                (() => {
                  const geom = getShapeEditableGeometry(obj);
                  if (!geom) return null;
                  const edgeCount = geom.closed ? geom.vertices.length : geom.vertices.length - 1;
                  return (
                    <div className="absolute inset-0 pointer-events-none">
                      {geom.canInsertEdgeMidpoints &&
                        Array.from({ length: edgeCount }).map((_, idx) => {
                          const a = geom.vertices[idx];
                          const b = geom.vertices[(idx + 1) % geom.vertices.length];
                          const screenEdgeLen = Math.hypot(b.x - a.x, b.y - a.y) * zoomNow;
                          if (screenEdgeLen < 22) return null;
                          const mx = (a.x + b.x) / 2;
                          const my = (a.y + b.y) / 2;
                          return (
                            <div
                              key={`mid-${idx}`}
                              onPointerDown={(e) => handleVertexHandleDown(e, obj, idx, true)}
                              title="Arrastrar arista para añadir y mover un nuevo vértice"
                              style={{
                                left: mx,
                                top: my,
                                width: 16,
                                height: 16,
                                transform: `translate(-50%, -50%) scale(${invZ})`,
                              }}
                              className="pointer-events-auto absolute flex items-center justify-center opacity-85 hover:opacity-100 cursor-copy group/hdl"
                            >
                              <span
                                className="w-[7px] h-[7px] rounded-full bg-white border-[1.5px] border-pink-600 transition-transform group-hover/hdl:scale-115"
                                style={{ boxShadow: '0 0 0 1px rgba(15,23,42,0.35)' }}
                              />
                            </div>
                          );
                        })}
                      {geom.vertices.map((pt, idx) => (
                        <div
                          key={`vtx-${idx}`}
                          onPointerDown={(e) => handleVertexHandleDown(e, obj, idx, false)}
                          title={
                            geom.mode === 'ellipse-cardinal'
                              ? 'Arrastrar punto de arista para ajustar dimensión'
                              : geom.mode === 'solid-3d'
                              ? 'Arrastrar punto de arista 3D para cambiar tamaño manteniendo profundidad'
                              : 'Arrastrar vértice para deformar figura (Alt+clic para eliminar)'
                          }
                          style={{
                            left: pt.x,
                            top: pt.y,
                            width: 16,
                            height: 16,
                            transform: `translate(-50%, -50%) scale(${invZ})`,
                          }}
                          className="pointer-events-auto absolute flex items-center justify-center cursor-move group/hdl"
                        >
                          <span
                            className="w-[9px] h-[9px] rounded-full bg-[#e11d74] border-[1.5px] border-white transition-transform group-hover/hdl:scale-115"
                            style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 2px rgba(0,0,0,0.28)' }}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })()}

              {handlesEnabled &&
                obj.type === 'shape' &&
                obj.shapeKind === 'arc' &&
                (() => {
                  const arcGeom = getArcGeometryWorld(obj);
                  if (arcGeom.chordLength < 2 || arcGeom.sweepDeg >= 359.5) return null;
                  return (
                    <div className="absolute inset-0 pointer-events-none">
                      <div
                        onPointerDown={(e) => handleArcSagittaDown(e, obj)}
                        title="Arrastrar para ajustar curvatura y radio del arco manteniendo sus extremos"
                        style={{
                          left: arcGeom.midLocal.x,
                          top: arcGeom.midLocal.y,
                          width: 18,
                          height: 18,
                          transform: `translate(-50%, -50%) scale(${invZ})`,
                        }}
                        className="pointer-events-auto absolute flex items-center justify-center cursor-move group/hdl"
                      >
                        <span
                          className="w-[10px] h-[10px] rounded-full bg-[#0284c7] border-[1.5px] border-white transition-transform group-hover/hdl:scale-125"
                          style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 3px rgba(0,0,0,0.35)' }}
                        />
                      </div>
                    </div>
                  );
                })()}

              {showLineHandles && obj.type === 'line' && (
                <div className="absolute inset-0 pointer-events-none">
                  <div
                    onPointerDown={(e) => handleLinePointDown(e, obj, 'start')}
                    title="Arrastrar extremo inicial (Shift: ángulos cada 15°)"
                    style={{
                      left: obj.startPoint.x,
                      top: obj.startPoint.y,
                      width: 16,
                      height: 16,
                      transform: `translate(-50%, -50%) scale(${invZ})`,
                    }}
                    className="pointer-events-auto absolute flex items-center justify-center cursor-move group/hdl"
                  >
                    <span
                      className="w-[9px] h-[9px] rounded-full bg-[#e11d74] border-[1.5px] border-white transition-transform group-hover/hdl:scale-115"
                      style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 2px rgba(0,0,0,0.28)' }}
                    />
                  </div>
                  <div
                    onPointerDown={(e) => handleLinePointDown(e, obj, 'end')}
                    title="Arrastrar extremo final (Shift: ángulos cada 15°)"
                    style={{
                      left: obj.endPoint.x,
                      top: obj.endPoint.y,
                      width: 16,
                      height: 16,
                      transform: `translate(-50%, -50%) scale(${invZ})`,
                    }}
                    className="pointer-events-auto absolute flex items-center justify-center cursor-move group/hdl"
                  >
                    <span
                      className="w-[9px] h-[9px] rounded-full bg-[#e11d74] border-[1.5px] border-white transition-transform group-hover/hdl:scale-115"
                      style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 2px rgba(0,0,0,0.28)' }}
                    />
                  </div>
                  {obj.lineKind === 'connector' && (
                    <div
                      onPointerDown={(e) => handleLinePointDown(e, obj, 'control')}
                      title="Arrastrar punto de curvatura"
                      style={{
                        left:
                          obj.controlPoint?.x ??
                          (obj.startPoint.x + obj.endPoint.x) / 2,
                        top:
                          obj.controlPoint?.y ??
                          (obj.startPoint.y + obj.endPoint.y) / 2 - 36,
                        width: 16,
                        height: 16,
                        transform: `translate(-50%, -50%) scale(${invZ})`,
                      }}
                      className="pointer-events-auto absolute flex items-center justify-center cursor-move group/hdl"
                    >
                      <span
                        className="w-[9px] h-[9px] rounded-full bg-amber-400 border-[1.5px] border-white transition-transform group-hover/hdl:scale-115"
                        style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 2px rgba(0,0,0,0.28)' }}
                      />
                    </div>
                  )}
                </div>
              )}

              {showDimensionOffsetHandle &&
                obj.type === 'dimension' &&
                (() => {
                  const dm = getCachedDimensionMetrics(obj, cadConfig);
                  const handlePt = getDimensionOffsetHandleWorld(obj, dm);
                  const cursorStyle = getDimensionOffsetHandleCursor(obj);
                  const isDraggingOffset =
                    interaction.mode === 'drag-dimension-offset' && interaction.targetId === obj.id;
                  const liveOffsetInfo = isDraggingOffset
                    ? getDimensionLineOffset(obj, cadConfig)
                    : null;
                  const labelX = dm.textPos.x - obj.x;
                  const labelY = dm.textPos.y - obj.y;
                  const awaySign = dm.textPos.y <= handlePt.y ? -1 : 1;
                  const textHandleTop =
                    labelY + awaySign * ((obj.fontSize || 12) * 0.62 + 12) * invZ;
                  const isDraggingText =
                    interaction.mode === 'drag-dimension-text' && interaction.targetId === obj.id;
                  const liveTextOffsetX = Math.round((obj.textOffsetX ?? 0) * 10) / 10;
                  return (
                    <>
                      <div
                        onPointerDown={(e) => handleDimensionOffsetDown(e, obj)}
                        title="Arrastrar para desplazar línea de cota (Shift: incrementos de 10 px)"
                        style={{
                          left: handlePt.x - obj.x,
                          top: handlePt.y - obj.y,
                          width: 18,
                          height: 18,
                          cursor: cursorStyle,
                          transform: `translate(-50%, -50%) scale(${invZ})`,
                        }}
                        className="pointer-events-auto absolute flex items-center justify-center group/hdl z-20"
                      >
                        <span
                          className="w-[10px] h-[10px] rotate-45 rounded-[2px] bg-[#0ea5e9] border-[1.5px] border-white transition-transform group-hover/hdl:scale-125"
                          style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 3px rgba(0,0,0,0.32)' }}
                        />
                        {liveOffsetInfo && (
                          <span
                            className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-mono-tabular whitespace-nowrap shadow"
                          >
                            {Math.round(liveOffsetInfo.value)} px
                          </span>
                        )}
                      </div>
                      {/* V1.11.9-14: Asa horizontal para desplazar el texto de cota */}
                      <div
                        onPointerDown={(e) => handleDimensionTextDown(e, obj)}
                        title="Arrastrar horizontalmente para mover el texto de cota (Shift: incrementos de 10 px)"
                        style={{
                          left: labelX,
                          top: textHandleTop,
                          width: 24,
                          height: 16,
                          cursor: 'ew-resize',
                          transform: `translate(-50%, -50%) scale(${invZ})`,
                        }}
                        className="pointer-events-auto absolute flex items-center justify-center group/hdl z-20"
                      >
                        <span
                          className="px-1 h-[12px] rounded-full bg-indigo-500 border-[1.5px] border-white text-white text-[9px] leading-none font-bold flex items-center justify-center transition-transform group-hover/hdl:scale-115"
                          style={{ boxShadow: '0 0 0 1px #0f172a, 0 1px 3px rgba(0,0,0,0.32)' }}
                        >
                          ↔
                        </span>
                        {isDraggingText && (
                          <span
                            className={`pointer-events-none absolute ${
                              awaySign < 0 ? '-top-6' : 'top-5'
                            } left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-slate-900/90 text-white text-[10px] font-mono-tabular whitespace-nowrap shadow`}
                          >
                            {liveTextOffsetX > 0 ? `+${liveTextOffsetX}` : liveTextOffsetX} px
                          </span>
                        )}
                      </div>
                    </>
                  );
                })()}
            </div>
          );
        })}

        {/* Marco unificado y manejadores solidarios de escala/rotación para grupos o selección múltiple */}
        {selectedVisibleObjects.length > 1 &&
          (() => {
            const frameBox =
              interaction.mode === 'group-rotate' && interaction.groupBox
                ? interaction.groupBox
                : groupWorldBox;
            if (!frameBox) return null;
            const frameRotation =
              interaction.mode === 'group-rotate' ? interaction.groupDeltaDeg ?? 0 : 0;
            const zoomNow = Math.max(0.1, board.viewport.zoom);
            const invZ = 1 / zoomNow;
            const isPointCommandActive = Boolean(
              cadSession.activeCommand ||
                cadSession.pickingOrigin ||
                arrayPickMode ||
                pendingTableSize ||
                pendingMarkerKind ||
                areaExportMode ||
                activeTool !== 'select'
            );
            const unlockedCount = selectedVisibleObjects.filter((o) => !isObjLocked(o)).length;
            const groupHandlesEnabled = !isPointCommandActive && unlockedCount > 0;
            const maxZ = selectedVisibleObjects.reduce((m, o) => Math.max(m, o.zIndex), 0);
            const groupResizeDirs: [HandleDir, string, number, number][] = [
              ['nw', 'cursor-nwse-resize', 0, 0],
              ['n', 'cursor-ns-resize', frameBox.width / 2, 0],
              ['ne', 'cursor-nesw-resize', frameBox.width, 0],
              ['e', 'cursor-ew-resize', frameBox.width, frameBox.height / 2],
              ['se', 'cursor-nwse-resize', frameBox.width, frameBox.height],
              ['s', 'cursor-ns-resize', frameBox.width / 2, frameBox.height],
              ['sw', 'cursor-nesw-resize', 0, frameBox.height],
              ['w', 'cursor-ew-resize', 0, frameBox.height / 2],
            ];
            return (
              <div
                key="group-selection-frame"
                data-group-sel-frame="true"
                data-export-ignore="true"
                style={{
                  position: 'absolute',
                  left: frameBox.x,
                  top: frameBox.y,
                  width: frameBox.width,
                  height: frameBox.height,
                  transform: frameRotation ? `rotate(${frameRotation}deg)` : undefined,
                  transformOrigin: 'center center',
                  zIndex: maxZ + 1005,
                  pointerEvents: 'none',
                }}
              >
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    borderStyle: 'solid',
                    borderWidth: `${1.5 * invZ}px`,
                    borderColor: unlockedCount > 0 ? '#2563eb' : '#f59e0b',
                  }}
                >
                  {groupHandlesEnabled && (
                    <>
                      <div
                        style={{
                          left: frameBox.width / 2,
                          top: -22 * invZ,
                          width: `${1.5 * invZ}px`,
                          height: `${22 * invZ}px`,
                          transform: 'translateX(-50%)',
                        }}
                        className="absolute bg-blue-600 pointer-events-none"
                      />
                      <div
                        onPointerDown={(e) => handleGroupRotateHandleDown(e, frameBox)}
                        title="Rotar grupo solidariamente (Shift: múltiplos de 15°)"
                        style={{
                          left: frameBox.width / 2,
                          top: -24 * invZ,
                          width: 16,
                          height: 16,
                          transform: `translate(-50%, -50%) scale(${invZ})`,
                        }}
                        className="pointer-events-auto absolute flex items-center justify-center cursor-grab group/hdl"
                      >
                        <span
                          className="w-[10px] h-[10px] rounded-full bg-white border-[1.5px] border-blue-600 transition-transform group-hover/hdl:scale-115"
                          style={{ boxShadow: '0 1px 2px rgba(15,23,42,0.28)' }}
                        />
                      </div>

                      {groupResizeDirs.map(([dir, cursorCls, lx, ly]) => (
                        <div
                          key={dir}
                          onPointerDown={(e) => handleGroupResizeHandleDown(e, dir, frameBox)}
                          style={{
                            left: lx,
                            top: ly,
                            width: 16,
                            height: 16,
                            transform: `translate(-50%, -50%) scale(${invZ})`,
                          }}
                          className={`pointer-events-auto absolute flex items-center justify-center group/hdl ${cursorCls}`}
                        >
                          <span
                            className="w-[8px] h-[8px] rounded-[1.5px] bg-white border-[1.5px] border-blue-600 transition-transform group-hover/hdl:scale-115"
                            style={{ boxShadow: '0 0 0 1px rgba(255,255,255,0.7), 0 1px 2px rgba(15,23,42,0.25)' }}
                          />
                        </div>
                      ))}
                    </>
                  )}
                </div>
              </div>
            );
          })()}

        {/* Live Draft Previews */}
        <CadWorldOverlay
          viewport={board.viewport}
          cadConfig={cadConfig}
          cadSession={cadSession}
          resolvedCursor={liveCadCursor}
          toolOptions={toolOptions}
          layerId={board.activeLayerId}
          activeLayer={activeLayer}
          objects={visibleObjects}
          groups={board.groups ?? []}
          selectedIds={selectedIds}
          livePathArrayDraft={livePathArrayDraft}
          arrayPickMode={arrayPickMode}
          arrayDrawPathStart={arrayDrawPathStart}
          boardTheme={boardTheme}
          stageSize={stageSize}
          onTrackingError={onTrackingError}
        />

        {interaction.mode === 'marquee' && interaction.currentWorld && (
          <div
            className="absolute border border-blue-600 bg-blue-500/10 pointer-events-none"
            style={{
              left: Math.min(interaction.startWorld.x, interaction.currentWorld.x),
              top: Math.min(interaction.startWorld.y, interaction.currentWorld.y),
              width: Math.abs(interaction.currentWorld.x - interaction.startWorld.x),
              height: Math.abs(interaction.currentWorld.y - interaction.startWorld.y),
            }}
          />
        )}

        {interaction.mode === 'draw-text' &&
          interaction.currentWorld &&
          Math.abs(interaction.currentWorld.x - interaction.startWorld.x) >= 6 && (
            <div
              data-export-ignore="true"
              className="absolute border-2 border-dashed border-blue-600 bg-blue-500/5 rounded pointer-events-none"
              style={{
                left: Math.min(interaction.startWorld.x, interaction.currentWorld.x),
                top: Math.min(interaction.startWorld.y, interaction.currentWorld.y),
                width: Math.abs(interaction.currentWorld.x - interaction.startWorld.x),
                height: Math.max(
                  40,
                  Math.abs(interaction.currentWorld.y - interaction.startWorld.y)
                ),
              }}
            />
          )}

        {activeTool === 'eraser' && eraserCursor && (
          <div
            data-export-ignore="true"
            className="absolute rounded-full pointer-events-none"
            style={{
              left: eraserCursor.x - toolOptions.eraserRadius / board.viewport.zoom,
              top: eraserCursor.y - toolOptions.eraserRadius / board.viewport.zoom,
              width: (toolOptions.eraserRadius * 2) / board.viewport.zoom,
              height: (toolOptions.eraserRadius * 2) / board.viewport.zoom,
              border: `2px solid ${cursorPalette.fill}`,
              boxShadow: `0 0 0 1.5px ${cursorPalette.halo}, inset 0 0 0 1px ${cursorPalette.halo}`,
              backgroundColor: boardTheme.isDarkSurface
                ? 'rgba(255, 255, 255, 0.16)'
                : 'rgba(255, 255, 255, 0.35)',
            }}
          />
        )}

        {/* Previsualización CAD de Recortar / Extender */}
        {activeTool === 'cut' && interaction.mode === 'none' && trimPreview && (
          <svg
            data-export-ignore="true"
            className="overflow-visible pointer-events-none absolute top-0 left-0 z-40"
            width={1}
            height={1}
            shapeRendering="geometricPrecision"
          >
            {trimPreview.highlightArc && (
              <path
                d={buildWorldArcSvgPath(trimPreview.highlightArc)}
                fill="none"
                stroke={trimPreview.mode === 'extend' ? '#0284c7' : '#ef4444'}
                strokeWidth={3.6 / board.viewport.zoom}
                strokeDasharray={
                  trimPreview.mode === 'extend'
                    ? `${6 / board.viewport.zoom} ${4 / board.viewport.zoom}`
                    : undefined
                }
                strokeLinecap="round"
              />
            )}
            {trimPreview.highlightSegments.map(([a, b], i) => (
              <line
                key={i}
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={trimPreview.mode === 'extend' ? '#0284c7' : '#ef4444'}
                strokeWidth={3.6 / board.viewport.zoom}
                strokeDasharray={
                  trimPreview.mode === 'extend'
                    ? `${6 / board.viewport.zoom} ${4 / board.viewport.zoom}`
                    : undefined
                }
                strokeLinecap="round"
              />
            ))}
            {trimPreview.intersectionPoints.map((pt, i) => (
              <circle
                key={i}
                cx={pt.x}
                cy={pt.y}
                r={5 / board.viewport.zoom}
                fill={trimPreview.mode === 'extend' ? '#10b981' : '#f97316'}
                stroke="#ffffff"
                strokeWidth={1.5 / board.viewport.zoom}
              />
            ))}
          </svg>
        )}

        {/* Previsualización en vivo de Relleno / Sombreado (Hatch) por punto interno o selección */}
        {activeTool === 'fill' &&
          interaction.mode === 'none' &&
          (() => {
            const facesToPreview =
              (toolOptions.fillApplyMode ?? 'point') === 'selection'
                ? fillSelectionPreviewFaces
                : fillPreview?.status === 'closed' && fillPreview.face
                ? [fillPreview.face]
                : [];
            if (facesToPreview.length === 0) return null;
            const liveFillCfg = normalizeFillConfig(
              toolOptions.fillOptions ?? DEFAULT_FILL_CONFIG
            );
            const effMode = liveFillCfg.mode === 'none' ? 'solid' : liveFillCfg.mode;
            const previewCfg = { ...liveFillCfg, mode: effMode };
            const rawLayerColor = resolveShapeLayerColor(
              board.activeLayerId,
              board.layers,
              boardTheme.defaultInk
            );
            const effLayerColor = resolveDisplayStrokeColor(rawLayerColor);
            const zoomSafe = Math.max(0.1, board.viewport.zoom);
            return facesToPreview.map((face, idx) => {
              const pad = 2;
              const fx = face.bbox.minX - pad;
              const fy = face.bbox.minY - pad;
              const fw = Math.max(10, face.bbox.maxX - face.bbox.minX + pad * 2);
              const fh = Math.max(10, face.bbox.maxY - face.bbox.minY + pad * 2);
              const localVerts = face.polygon.map((p) => ({ x: p.x - fx, y: p.y - fy }));
              const localHoles =
                face.holes.length > 0
                  ? face.holes.map((hole) =>
                      hole.map((p) => ({ x: p.x - fx, y: p.y - fy }))
                    )
                  : undefined;
              return (
                <React.Fragment key={`fill-preview-${face.id}-${idx}`}>
                  <svg
                    data-export-ignore="true"
                    className="overflow-visible pointer-events-none absolute z-40"
                    style={{ left: fx, top: fy, width: fw, height: fh }}
                    viewBox={`0 0 ${fw} ${fh}`}
                    shapeRendering="geometricPrecision"
                  >
                    {renderShapeSvgElement('custom-polygon', fw, fh, {
                      strokeColor: 'transparent',
                      fillColor: previewCfg.useLayerColor
                        ? effLayerColor
                        : previewCfg.color,
                      strokeWidth: 0,
                      strokeStyle: 'solid',
                      customVertices: localVerts,
                      customHoles: localHoles,
                      fillConfig: previewCfg,
                      layerColor: effLayerColor,
                      svgUid: `fill-live-preview-${idx}`,
                    })}
                  </svg>
                  <svg
                    data-export-ignore="true"
                    className="overflow-visible pointer-events-none absolute top-0 left-0 z-40"
                    width={1}
                    height={1}
                    shapeRendering="geometricPrecision"
                  >
                    <path
                      d={buildPolygonWithHolesSvgPath(face.polygon, face.holes)}
                      fillRule="evenodd"
                      fill="none"
                      stroke="var(--ui-accent)"
                      strokeWidth={2 / zoomSafe}
                      strokeDasharray={`${6 / zoomSafe} ${3 / zoomSafe}`}
                      strokeLinejoin="round"
                    />
                  </svg>
                </React.Fragment>
              );
            });
          })()}

        {/* V1.11.8-11: Capa temporal de guías de alineación durante el arrastre (actualización directa vía refs) */}
        <svg
          ref={dragGuidesSvgRef}
          data-export-ignore="true"
          className="overflow-visible pointer-events-none absolute top-0 left-0 z-50"
          width={1}
          height={1}
          style={{ display: 'none' }}
        >
          <line
            ref={dragGuideXRef}
            stroke="var(--ui-accent, #2563eb)"
            strokeLinecap="round"
            style={{ display: 'none' }}
          />
          <line
            ref={dragGuideYRef}
            stroke="var(--ui-accent, #2563eb)"
            strokeLinecap="round"
            style={{ display: 'none' }}
          />
        </svg>
        </div>
      </div>

      {/* Dynamic CAD Coordinate & Dimension HUD near Cursor */}
      <CadDynamicHud
        viewport={board.viewport}
        stageSize={stageSizeRef.current}
        cadConfig={cadConfig}
        cadSession={cadSession}
        resolvedCursor={liveCadCursor}
        dragBaseWorld={
          interaction.mode === 'draw-line' || interaction.mode === 'draw-shape'
            ? interaction.startWorld
            : arrayPickMode === 'path-draw-line' && arrayDrawPathStart
            ? arrayDrawPathStart
            : interaction.mode === 'drag-line-point' && interaction.initialLinePoints
            ? interaction.linePointRole === 'start'
              ? interaction.initialLinePoints.end
              : interaction.linePointRole === 'end'
              ? interaction.initialLinePoints.start
              : null
            : null
        }
      />

      {/* Interactive Array Canvas Pick Hint */}
      {arrayPickMode && (
        <div
          data-export-ignore="true"
          className="absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-xs px-3.5 py-1.5 rounded-lg shadow-lg flex items-center gap-3 z-30 border border-slate-700 pointer-events-none whitespace-nowrap"
        >
          <span>
            {arrayPickMode === 'polar-center'
              ? 'Haz clic en la pizarra para fijar el centro de la matriz polar'
              : arrayPickMode === 'path-base-point'
              ? 'Haz clic en la pizarra (usa RG □ △ ○ ◇) para marcar el punto base de los objetos'
              : arrayPickMode === 'path-draw-line'
              ? arrayDrawPathStart
                ? 'Haz clic en el punto final de la línea de seguimiento (Esc para cancelar)'
                : 'Haz clic en el punto inicial para trazar la línea de seguimiento en cualquier ángulo'
              : arrayPickMode === 'select-objects'
              ? `Haz clic o arrastra para seleccionar elementos · Shift+clic agrega/quita (${selectedIds.length})`
              : 'Haz clic sobre una línea, trazo libre o figura para usarla como camino'}
          </span>
          {arrayPickMode === 'select-objects' && onFinishArraySelectObjects && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onFinishArraySelectObjects}
              className="pointer-events-auto h-6 px-2.5 rounded theme-accent-btn font-medium text-[11px]"
            >
              Listo ({selectedIds.length})
            </button>
          )}
        </div>
      )}

      {/* Barra contextual de herramienta Cortar / Extender (adaptada al tema activo) */}
      {activeTool === 'cut' && !areaExportMode && !arrayPickMode && (
        <div
          data-export-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.stopPropagation()}
          style={{
            backgroundColor: 'var(--ui-surface)',
            borderColor: 'var(--ui-border)',
            color: 'var(--ui-text)',
          }}
          className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 text-[11px] px-2.5 py-1.5 rounded-xl shadow-lg flex items-center gap-2.5 z-30 border whitespace-nowrap"
        >
          <span className="font-semibold">
            {cutShiftHeld ? 'Alargar (Shift)' : 'Cortar (CAD)'}
          </span>
          <div
            style={{
              backgroundColor: 'var(--ui-surface-alt)',
              borderColor: 'var(--ui-border)',
            }}
            className="flex items-center p-0.5 rounded-lg border gap-0.5"
          >
            <button
              type="button"
              onClick={() => onUpdateToolOptions?.({ cutExtendBoundaries: true })}
              style={
                (toolOptions.cutExtendBoundaries ?? true)
                  ? {
                      backgroundColor: 'var(--ui-accent)',
                      color: 'var(--ui-accent-btn-text)',
                    }
                  : { color: 'var(--ui-text-muted)' }
              }
              className="px-2 py-0.5 rounded text-[11px] font-medium transition"
              title="Proyectar aristas de corte hasta sus cruces imaginarios"
            >
              Extender
            </button>
            <button
              type="button"
              onClick={() => onUpdateToolOptions?.({ cutExtendBoundaries: false })}
              style={
                !(toolOptions.cutExtendBoundaries ?? true)
                  ? {
                      backgroundColor: 'var(--ui-accent)',
                      color: 'var(--ui-accent-btn-text)',
                    }
                  : { color: 'var(--ui-text-muted)' }
              }
              className="px-2 py-0.5 rounded text-[11px] font-medium transition"
              title="Recortar o alargar solo con intersecciones físicas reales"
            >
              No extender
            </button>
          </div>
          <span style={{ color: 'var(--ui-text-muted)' }}>
            Clic o arrastra · Shift+clic alarga · Esc o clic derecho para salir
          </span>
        </div>
      )}

      {/* Indicador discreto junto al cursor para la herramienta Relleno / Sombreado (F) */}
      {activeTool === 'fill' &&
        !areaExportMode &&
        !arrayPickMode &&
        (toolOptions.fillApplyMode ?? 'point') === 'point' &&
        interaction.mode === 'none' &&
        fillPreview &&
        (fillPreview.status === 'closed' || fillOpenClickNotice) && (() => {
          const sx = fillPreview.worldPt.x * board.viewport.zoom + board.viewport.panX;
          const sy = fillPreview.worldPt.y * board.viewport.zoom + board.viewport.panY;
          const left = Math.max(12, Math.min(stageSize.width - 170, sx + 16));
          const top = Math.max(54, Math.min(stageSize.height - 42, sy + 18));
          const isClosed = fillPreview.status === 'closed';
          return (
            <div
              data-export-ignore="true"
              style={{
                left,
                top,
                backgroundColor: 'var(--ui-surface)',
                borderColor: isClosed ? 'var(--ui-accent)' : 'var(--ui-border)',
                color: 'var(--ui-text)',
              }}
              className="pointer-events-none absolute z-40 px-2.5 py-1 rounded-lg border shadow-md text-[11px] font-medium whitespace-nowrap flex items-center gap-1.5"
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{
                  backgroundColor: isClosed ? 'var(--ui-accent)' : 'var(--ui-text-muted)',
                }}
              />
              <span>{isClosed ? 'Clic para rellenar' : 'Contorno abierto'}</span>
            </div>
          );
        })()}

      {/* Area Export Interactive Crop Overlay */}
      {areaExportMode && (
        <div
          data-export-ignore="true"
          className="absolute inset-0 z-40 pointer-events-none"
        >
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-xs px-3.5 py-2 rounded-lg shadow-xl flex items-center gap-3 z-50 border border-slate-700"
          >
            <span>
              Arrastra sobre la pizarra para marcar el área a exportar · Esc para cancelar
            </span>
            <button
              type="button"
              onClick={() => {
                setAreaDrag(null);
                onCancelAreaExport();
              }}
              className="px-2.5 py-1 bg-slate-700 hover:bg-slate-600 rounded text-[11px] font-medium"
            >
              Cancelar
            </button>
          </div>

          {areaOverlayRect && (
            <div
              className="absolute border-2 border-blue-500 border-dashed pointer-events-none"
              style={{
                left: areaOverlayRect.x,
                top: areaOverlayRect.y,
                width: areaOverlayRect.width,
                height: areaOverlayRect.height,
                boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.42)',
              }}
            >
              <div className="absolute -bottom-6 right-0 px-2 py-0.5 rounded bg-slate-900 text-white text-[10px] font-mono-tabular whitespace-nowrap shadow">
                {Math.round(areaOverlayRect.width)} × {Math.round(areaOverlayRect.height)} px
              </div>
            </div>
          )}
        </div>
      )}

      {/* Drag & Drop File Overlay */}
      {isDragOver && (
        <div
          data-export-ignore="true"
          className="absolute inset-0 bg-blue-600/15 border-4 border-dashed border-blue-600 flex items-center justify-center z-40 pointer-events-none"
        >
          <div className="bg-white dark:bg-slate-900 px-6 py-4 rounded-xl shadow-xl text-sm font-semibold text-blue-700 dark:text-blue-300">
            Suelta aquí imágenes (PNG, JPG, SVG) o documentos (PDF, DOCX, XLSX, TXT)
          </div>
        </div>
      )}

      {/* Drag & Drop Custom Block Overlay */}
      {isBlockDragOver && (
        <div
          data-export-ignore="true"
          className="blk-theme-scope absolute inset-0 border-2 border-dashed flex items-center justify-center z-40 pointer-events-none"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--blk-accent) 10%, transparent)',
            borderColor: 'var(--blk-accent)',
          }}
        >
          <div
            className="blk-panel px-5 py-3 rounded-xl shadow-xl text-xs font-semibold"
            style={{ borderColor: 'var(--blk-accent)' }}
          >
            Suelta aquí para insertar el bloque en el lienzo
          </div>
        </div>
      )}

      {/* Aviso de colocación interactiva de tabla por clic en el lienzo */}
      {pendingTableSize && (
        <div
          data-export-ignore="true"
          className="no-print absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-xs px-3.5 py-1.5 rounded-lg shadow-lg flex items-center gap-3 z-30 border border-slate-700"
        >
          <span>
            Haz clic en la pizarra para colocar la tabla ({pendingTableSize.rows}×
            {pendingTableSize.cols}) · Esc para cancelar
          </span>
          <button
            type="button"
            onClick={() => onCancelPendingTable?.()}
            className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[11px]"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Aviso de colocación interactiva de marcador rápido por clic en el lienzo (V1.11.10-4) */}
      {pendingMarkerKind && (
        <div
          data-export-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          className="no-print absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/95 text-white text-xs px-3.5 py-1.5 rounded-lg shadow-lg flex items-center gap-3 z-30 border border-slate-700"
        >
          <span>
            Haz clic en la pizarra para colocar: {getQuickMarkerLabel(pendingMarkerKind)} · Esc para cancelar
          </span>
          <button
            type="button"
            onClick={() => onCancelPendingMarker?.()}
            className="px-2 py-0.5 rounded bg-slate-700 hover:bg-slate-600 text-[11px]"
          >
            Cancelar
          </button>
        </div>
      )}

      {/* Right-Click Contextual Menu for Selected Elements + Empty-Canvas Quick Menu */}
      <CanvasContextMenu
        selectedObjects={selectedVisibleObjects}
        elementMenuAnchor={elementMenuAnchor}
        boardContextAnchor={boardContextAnchor}
        onCloseElementMenu={() => setElementMenuAnchor(null)}
        onCloseBoardMenu={() => setBoardContextAnchor(null)}
        stageSize={stageSize}
        hidden={
          interaction.mode !== 'none' ||
          Boolean(
            editingTextId ||
              editingEquationId ||
              editingDimensionId ||
              (editingTableId && editingTableCell)
          ) ||
          areaExportMode ||
          Boolean(pendingTableSize) ||
          Boolean(pendingMarkerKind) ||
          Boolean(arrayPickMode) ||
          Boolean(cadSession.activeCommand || cadSession.pickingOrigin) ||
          (selectedVisibleObjects.length > 0 && activeTool !== 'select')
        }
        backgroundPattern={board.backgroundPattern}
        showCoordinates={board.showCoordinates}
        snapToGrid={board.snapToGrid}
        cadConfig={cadConfig}
        leftCollapsed={leftCollapsed}
        rightCollapsed={rightCollapsed}
        bottomBarsCollapsed={bottomBarsCollapsed}
        autoTransparentPanels={autoTransparentPanels}
        cleanWorkMode={cleanWorkMode}
        canPaste={canPaste}
        layers={board.layers}
        activeLayerId={board.activeLayerId}
        isolatedLayerState={board.isolatedLayerState}
        defaultInk={boardTheme.defaultInk}
        actions={contextActions}
      />

      {/* Direct ; Quick Command Execution HUD */}
      {renderQuickCommandHud?.(stageSize)}
    </div>
  );
};
