import React, { useState } from 'react';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Bold,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FlipVertical2,
  Grid,
  Group,
  Italic,
  Layers,
  List,
  ListOrdered,
  Lock,
  Minus,
  Orbit,
  PaintBucket,
  Plus,
  Route,
  Sliders,
  Trash2,
  Underline,
  Ungroup,
  Unlock,
} from 'lucide-react';
import type {
  AppSettings,
  BackgroundPattern,
  Board,
  BoardSizePreset,
  CanvasObject,
  DimensionObject,
  DocumentObject,
  EquationObject,
  FillConfig,
  GraphObject,
  GroupRecord,
  ImageObject,
  Layer,
  LayerGroup,
  LayerPropertyInheritance,
  LineEndpointCap,
  LineKind,
  LineObject,
  MatrixGroupKind,
  PageOrientation,
  ShapeObject,
  StickyObject,
  StrokeObject,
  StrokeStyle,
  TableBorderPresetId,
  TableObject,
  TableVerticalAlign,
  TextFontFamily,
  TextObject,
  ToolId,
  ToolOptions,
} from '../types/whiteboard';
import {
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  type TableCellCoord,
  addTableCol,
  addTableRow,
  applyFormattingToTableCells,
  applyTableBorderPreset,
  estimateTableRowMinHeights,
  getTableCellsBatchSummary,
  normalizarTabla,
  removeTableCol,
  removeTableRow,
  scaleTableFromInitial,
  updateSelectedTableBordersAppearance,
} from '../utils/tableUtils';
import type { CadCommandId, CadDraftingConfig, CadLinearDimAxis } from '../types/cad';
import {
  computeDimensionMetrics,
  getDimensionLineOffset,
  withDimensionLineOffset,
  withDimensionTextOffsetX,
} from '../utils/cad/cadDimensions';
import {
  LINE_ENDPOINT_CAP_OPTIONS,
  LINE_QUICK_VARIANTS,
  type LineQuickVariantId,
  getDefaultCapsForLineKind,
  renderQuickLineVariantPreviewSvg,
  resolveEffectiveLineStrokeStyle,
  resolveLineEndpointCaps,
  resolvePolylineCaps,
  syncLineKindAndStrokeStyle,
} from '../utils/lineCaps';
import {
  ensureGroupsArray,
  getGroupMemberObjects,
  translateCanvasObject,
} from '../utils/cad/cadGroups';
import {
  extractWorldPathPoints,
  findTopLevelMatrixGroupForSelection,
  type ParametricArrayParamsInput,
} from '../utils/cad/cadArrays';
import {
  cadDistToWorldDist,
  cadToWorld,
  formatCadNumber,
  getUnitShortLabel,
  worldDistToCadDist,
  worldToCad,
} from '../utils/cad/cadCoords';
import {
  getObjectsWorldBoundingBox,
  rotateCanvasObjectAroundPivot,
  scaleCanvasObjectInBox,
} from '../utils/cad/cadTransform';
import { TEXT_FONT_OPTIONS, getTextFontCss } from '../utils/textFonts';
import {
  BOARD_SIZE_PRESETS,
  MAX_FRAME_MARGIN_MM,
  MIN_FRAME_MARGIN_MM,
  clampCustomDimensionPx,
  getBoardSizeSummary,
  isFixedSizeBoard,
  normalizarAjustesHoja,
  resolveBoardDimensions,
} from '../utils/boardSizes';
import { CanvasColorPickerControl } from './CanvasColorPickerControl';
import { ColorSwatchPicker } from './ColorSwatchPicker';
import { FillStylePanel } from './FillStylePanel';
import { FontSizeInput } from './FontSizeInput';
import {
  DEFAULT_FILL_CONFIG,
  isFillableShapeObject,
  normalizeFillConfig,
  resolveEffectiveShapeFillConfig,
  resolveShapeLayerColor,
} from '../utils/fillUtils';
import { getSelectionContextCapabilities } from '../utils/cad/cadContextActions';
import { getEffectiveBoardColors } from '../utils/themePalette';
import type { RichTextEditorHandle } from './RichTextEditor';
import type { SpellcheckLanguage, TextAlign } from '../types/whiteboard';
import {
  type SelectionStyleSummary,
  applyAlignToAllParagraphs,
  applyListStyleToAllParagraphs,
  applyStyleToAllParagraphs,
  clampTextFontSize,
  createParagraphsFromPlainText,
  ensureTextParagraphs,
  formatFontSizeDisplay,
  getDefaultRunStyle,
  getSelectionStyleSummary,
  normalizarContenidoTexto,
  paragraphsToPlainText,
  resolveTextWidthMode,
  sanitizeStoredFontSize,
  stepFontSizeValue,
  syncTextObjectFromParagraphs,
} from '../utils/richText';
import { setRememberedTextLang } from '../utils/spellcheck/personalDictionary';
import {
  buildEffectiveLayerMap,
  clearObjectByLayerFlag,
  getEffectiveToolByLayer,
  resolveLayerDisplayColor,
  resolveLayerOpacity,
  resolveLayerStrokeStyle,
  resolveLayerStrokeWidth,
  resolveObjectEffectiveAppearance,
  updateObjectByLayerFlag,
  withTextEffectiveColor,
} from '../utils/layerUtils';
import { LayerManagerPanel } from './LayerManagerPanel';

interface RightInspectorProps {
  board: Board;
  settings: AppSettings;
  cadConfig: CadDraftingConfig;
  activeTool: ToolId;
  toolOptions: ToolOptions;
  selectedObjects: CanvasObject[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onUpdateToolOptions: (patch: Partial<ToolOptions>) => void;
  onUpdateBoardMeta: (patch: Partial<Board>) => void;
  onUpdateObjects: (
    ids: string[],
    updater: (obj: CanvasObject) => CanvasObject,
    recordHistory?: boolean
  ) => void;
  onPushHistorySnapshot?: (snapshotObjects: CanvasObject[]) => void;
  onSelectIds: (ids: string[]) => void;
  onStartEditingText: (id: string) => void;
  onDeleteSelected: () => void;
  onDuplicateSelected: () => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onDissolveGroup: (groupId: string) => void;
  onSelectGroup: (groupId: string) => void;
  onAddSelectionToGroup: (groupId: string) => void;
  onRemoveFromGroup: (objectIds: string[]) => void;
  onZOrder: (action: 'front' | 'back' | 'forward' | 'backward') => void;
  onAlign: (axis: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom') => void;
  onDistribute: (dir: 'horizontal' | 'vertical') => void;
  onOpenEquationEditor: (obj: EquationObject) => void;
  onStartEditingEquation: (id: string) => void;
  onOpenGraphEditor: (obj: GraphObject) => void;
  onLayerAdd: (groupId?: string) => void;
  onLayerUpdate: (layerId: string, patch: Partial<Layer>) => void;
  onLayerDelete: (layerId: string) => void;
  onLayerSelect: (layerId: string) => void;
  onAssignToLayer: (layerId: string) => void;
  onOpenLayerManager?: () => void;
  onDuplicateLayer?: (layerId: string, includeObjects: boolean) => void;
  onReorderLayer?: (layerId: string, direction: 'up' | 'down' | 'top' | 'bottom') => void;
  onMoveLayerToIndex?: (layerId: string, targetIndex: number) => void;
  onBatchLayerUpdate?: (layerIds: string[], patch: Partial<Layer>) => void;
  onBatchLayerDelete?: (layerIds: string[]) => void;
  onBatchDuplicateLayers?: (layerIds: string[], includeObjects: boolean) => void;
  onIsolateLayer?: (layerId: string) => void;
  onRestoreIsolation?: () => void;
  onShowAllLayers?: () => void;
  onSetAllLayersLocked?: (locked: boolean) => void;
  onSelectLayerObjects?: (layerId: string) => void;
  onGroupCreate?: (name?: string, layerIds?: string[]) => void;
  onGroupUpdate?: (groupId: string, patch: Partial<LayerGroup>) => void;
  onGroupDelete?: (groupId: string) => void;
  onMoveLayersToGroup?: (layerIds: string[], groupId: string | undefined) => void;
  activeTab?: 'props' | 'layers' | 'arrange';
  onChangeTab?: (tab: 'props' | 'layers' | 'arrange') => void;
  // V1.11.9-11: Comando CAD activo y selector de variante rápida de línea antes de dibujar
  activeCadCommand?: CadCommandId | null;
  onSelectLineVariant?: (variantId: LineQuickVariantId) => void;
  editingTextId?: string | null;
  editingTableCell?: { objectId: string; r: number; c: number } | null;
  selectedTableCells?: TableCellCoord[];
  activeRichTextEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  richTextSummary?: SelectionStyleSummary | null;
  // V1.11.10-12: Convertir hoja XLSX a tabla editable
  onConvertDocumentToTable?: (docId: string) => void;
  // V1.11.16: Rellenar contorno cerrado desde selección/agrupación
  onFillClosedSelection?: () => void;
  // V1.11.17: Edición directa de matrices paramétricas agrupadas
  onUpdateMatrixGroup?: (
    groupId: string,
    params: ParametricArrayParamsInput,
    recordHistory?: boolean
  ) => void;
  onOpenMatrixModal?: (groupId: string, kind: MatrixGroupKind) => void;
  onRequestMatrixPick?: (
    groupId: string,
    mode: 'polar-center' | 'path-object' | 'path-base-point' | 'path-draw-line'
  ) => void;
}

const COLOR_SWATCHES = [
  '#0f172a',
  '#2563eb',
  '#dc2626',
  '#059669',
  '#d97706',
  '#7c3aed',
  '#0284c7',
  '#ffffff',
];

const STICKY_COLORS = [
  { name: 'Amarillo', bg: '#fef08a' },
  { name: 'Celeste', bg: '#bae6fd' },
  { name: 'Menta', bg: '#bbf7d0' },
  { name: 'Rosa', bg: '#fecdd3' },
  { name: 'Lavanda', bg: '#e9d5ff' },
  { name: 'Marfil', bg: '#f1f5f9' },
];

// OPT: 2.6 — Evita re-renderizar el inspector ante cambios ajenos (movimiento de cursor, zoom)
export const RightInspector: React.FC<RightInspectorProps> = React.memo((props) => {
  const [localTab, setLocalTab] = useState<'props' | 'layers' | 'arrange'>('props');
  const tab = props.activeTab ?? localTab;
  const setTab = (next: 'props' | 'layers' | 'arrange') => {
    setLocalTab(next);
    props.onChangeTab?.(next);
  };
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupRotInput, setGroupRotInput] = useState('15');
  const [marginDraft, setMarginDraft] = useState<string | null>(null);
  const [gridSizeDraft, setGridSizeDraft] = useState<string | null>(null);
  const [tableWidthDraft, setTableWidthDraft] = useState<string | null>(null);
  const [tableHeightDraft, setTableHeightDraft] = useState<string | null>(null);
  const tableDimSnapRef = React.useRef<CanvasObject[] | null>(null);
  const tableDimInitRef = React.useRef<{
    id: string;
    colWidths: number[];
    rowHeights: number[];
    minRowHeights: number[];
  } | null>(null);
  // V1.11.10-10: Menú desplegable de bordes para tablas y apariencia activa de borde
  const [borderMenuOpen, setBorderMenuOpen] = useState(false);
  const [borderLineColor, setBorderLineColor] = useState<string>('auto');
  const [borderLineStyle, setBorderLineStyle] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [borderLineWidth, setBorderLineWidth] = useState<number>(1);
  // V1.11.8-8: Instantáneas previas al arrastre de color o grosor para 1 sola entrada en historial
  const colorPreviewSnapRef = React.useRef<CanvasObject[] | null>(null);
  const strokeWidthSnapRef = React.useRef<CanvasObject[] | null>(null);
  const selectedSingleId = props.selectedObjects.length === 1 ? props.selectedObjects[0].id : null;
  React.useEffect(() => {
    setBorderMenuOpen(false);
  }, [selectedSingleId]);
  const selectedIds = props.selectedObjects.map((o) => o.id);
  const selectedMatrixGroup = React.useMemo(
    () =>
      findTopLevelMatrixGroupForSelection(
        selectedIds,
        props.board.objects,
        ensureGroupsArray(props.board.groups)
      ),
    [props.selectedObjects, props.board.objects, props.board.groups]
  );

  const updateCustomSwatches = (next: string[]) => {
    try {
      props.onUpdateSettings({
        ...props.settings,
        customColorSwatches: next,
      });
    } catch {
      // noop
    }
  };

  const startObjectColorPreview = () => {
    try {
      colorPreviewSnapRef.current = props.board.objects;
    } catch {
      colorPreviewSnapRef.current = null;
    }
  };

  const cancelObjectColorPreview = () => {
    try {
      const snap = colorPreviewSnapRef.current;
      colorPreviewSnapRef.current = null;
      if (!snap) return;
      const snapMap = new Map(snap.map((o) => [o.id, o]));
      props.onUpdateObjects(
        snap.map((o) => o.id),
        (o) => snapMap.get(o.id) ?? o,
        false
      );
    } catch {
      // noop
    }
  };

  const commitObjectColorWithPreview = (
    ids: string[],
    updater: (obj: CanvasObject) => CanvasObject
  ) => {
    try {
      const snap = colorPreviewSnapRef.current;
      colorPreviewSnapRef.current = null;
      if (snap && props.onPushHistorySnapshot) {
        props.onPushHistorySnapshot(snap);
        props.onUpdateObjects(ids, updater, false);
      } else {
        props.onUpdateObjects(ids, updater, true);
      }
    } catch {
      props.onUpdateObjects(ids, updater, true);
    }
  };

  if (props.collapsed) {
    return (
      <div className="no-print w-7 theme-surface border-l flex flex-col items-center py-2 shrink-0 z-20">
        <button
          type="button"
          onClick={props.onToggleCollapse}
          title="Expandir panel derecho"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-70"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
      </div>
    );
  }

  const single = props.selectedObjects.length === 1 ? props.selectedObjects[0] : null;
  const defaultInk = getEffectiveBoardColors(
    props.settings.theme,
    props.settings.canvasBgMode,
    props.settings.canvasBgCustomColor,
    props.settings.customThemeColors
  ).defaultInk;
  const applyFillConfigToShape = (shape: ShapeObject, nextCfg: FillConfig): ShapeObject => {
    const normalized = normalizeFillConfig(nextCfg);
    const effectiveColor =
      normalized.mode === 'none'
        ? 'transparent'
        : normalized.useLayerColor
        ? resolveShapeLayerColor(shape.layerId, props.board.layers, defaultInk)
        : normalized.color;
    return {
      ...shape,
      fillConfig: normalized,
      fillColor: effectiveColor,
    };
  };
  const { layerMap } = buildEffectiveLayerMap(props.board);
  const activeLayer =
    props.board.layers.find((l) => l.id === props.board.activeLayerId) ?? props.board.layers[0];
  const singleAppearance = single
    ? resolveObjectEffectiveAppearance(single, layerMap, defaultInk)
    : null;
  const toolByLayer = getEffectiveToolByLayer(props.toolOptions);

  const toggleToolByLayer = (prop: keyof LayerPropertyInheritance) => {
    props.onUpdateToolOptions({
      toolByLayer: {
        ...toolByLayer,
        [prop]: !toolByLayer[prop],
      },
    });
  };

  const applyObjectByLayerToggle = (
    ids: string[],
    prop: keyof LayerPropertyInheritance,
    enable: boolean
  ) => {
    props.onUpdateObjects(
      ids,
      (obj) => {
        const layer = props.board.layers.find((l) => l.id === obj.layerId);
        let next = updateObjectByLayerFlag(obj, prop, enable);
        if (enable && layer) {
          const lColor = resolveLayerDisplayColor(layer, defaultInk);
          const lStyle = resolveLayerStrokeStyle(layer);
          const lWidth = resolveLayerStrokeWidth(layer);
          const lOp = resolveLayerOpacity(layer);
          if (prop === 'color') {
            if (next.type === 'stroke' || next.type === 'equation') {
              next = { ...next, color: lColor };
            } else if (next.type === 'shape' || next.type === 'line') {
              next = { ...next, strokeColor: lColor };
            } else if (next.type === 'dimension') {
              next = { ...next, strokeColor: lColor, textColor: lColor };
            } else if (next.type === 'sticky') {
              next = { ...next, textColor: lColor };
            } else if (next.type === 'text') {
              next = withTextEffectiveColor(next, lColor);
            } else if (next.type === 'table') {
              next = { ...next, color: lColor, borderColor: lColor };
            }
          } else if (prop === 'strokeStyle') {
            if (next.type === 'stroke' || next.type === 'shape') {
              next = { ...next, strokeStyle: lStyle };
            } else if (next.type === 'line') {
              const synced = syncLineKindAndStrokeStyle(next.lineKind, next.strokeStyle, {
                strokeStyle: lStyle,
              });
              next = { ...next, lineKind: synced.lineKind, strokeStyle: synced.strokeStyle };
            } else if (next.type === 'dimension') {
              next = { ...next, dimStrokeStyle: lStyle, extStrokeStyle: lStyle };
            }
          } else if (prop === 'strokeWidth') {
            if (next.type === 'stroke' || next.type === 'shape' || next.type === 'line') {
              next = { ...next, strokeWidth: lWidth };
            } else if (next.type === 'dimension') {
              next = { ...next, dimStrokeWidth: lWidth };
            }
          } else if (prop === 'opacity') {
            next = { ...next, opacity: lOp };
          }
        }
        return next;
      },
      true
    );
  };

  const groupBox =
    !single && props.selectedObjects.length > 1
      ? getObjectsWorldBoundingBox(props.selectedObjects)
      : null;
  const anyLocked = props.selectedObjects.some((o) => o.locked);
  const hasGroup = props.selectedObjects.some((o) => Boolean(o.groupId));
  const unlockedSelectedIds = props.selectedObjects.filter((o) => !o.locked).map((o) => o.id);

  const objectTypeLabel = (obj: CanvasObject) => {
    switch (obj.type) {
      case 'stroke':
        return 'Trazo libre';
      case 'shape':
        if (obj.isFillObject) return 'Relleno / Sombreado';
        return obj.shapeKind === 'custom-polygon'
          ? 'Figura (Polígono editado)'
          : `Figura (${obj.shapeKind})`;
      case 'line':
        return `Línea (${obj.lineKind})`;
      case 'text':
        return 'Cuadro de texto';
      case 'sticky':
        return 'Nota adhesiva';
      case 'equation':
        return 'Ecuación matemática';
      case 'graph':
        return 'Gráfica cartesiana';
      case 'image':
        return `Imagen: ${obj.name}`;
      case 'document':
        return `Documento ${obj.docKind.toUpperCase()}: ${obj.fileName}`;
      case 'dimension':
        return `Cota (${obj.dimKind})`;
      case 'table':
        return `Tabla (${obj.rows}×${obj.cols})`;
    }
  };

  return (
    <aside
      className={`no-print ${
        tab === 'layers' ? 'w-[356px]' : 'w-72'
      } theme-surface border-l flex flex-col shrink-0 z-20 select-none`}
    >
      {/* Header & Tabs */}
      <div className="px-2.5 py-2 border-b theme-border flex items-center justify-between gap-1">
        <div className="flex items-center gap-0.5 p-0.5 theme-surface-alt rounded-lg flex-1">
          <button
            type="button"
            onClick={() => setTab('props')}
            className={`flex-1 flex items-center justify-center gap-1 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
              tab === 'props'
                ? 'theme-surface shadow-xs'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <Sliders className="w-3 h-3" />
            Propiedades
          </button>
          <button
            type="button"
            onClick={() => setTab('layers')}
            className={`flex-1 flex items-center justify-center gap-1 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
              tab === 'layers'
                ? 'theme-surface shadow-xs'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            <Layers className="w-3 h-3" />
            Capas
          </button>
          <button
            type="button"
            onClick={() => setTab('arrange')}
            className={`flex-1 flex items-center justify-center gap-1 py-1 text-[11px] font-medium rounded-md whitespace-nowrap ${
              tab === 'arrange'
                ? 'theme-surface shadow-xs'
                : 'opacity-70 hover:opacity-100'
            }`}
          >
            Orden
          </button>
        </div>
        <button
          type="button"
          onClick={props.onToggleCollapse}
          title="Contraer panel derecho"
          className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 opacity-65 hover:opacity-100 shrink-0"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Content */}
      <div className="flex-1 overflow-y-auto panel-scroll p-3.5 space-y-4 text-xs">
        {tab === 'props' && (
          <>
            {/* Active Tool Config when Pen / Eraser / Shape / Line / Sticky / Text */}
            {(props.activeTool === 'pen' || props.activeTool === 'eraser') && (
              <div className="space-y-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {props.activeTool === 'pen' ? 'Herramienta Lápiz' : 'Herramienta Borrador'}
                </div>

                {props.activeTool === 'eraser' ? (
                  <div>
                    <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                      <span>Radio del borrador</span>
                      <span className="font-mono-tabular">{props.toolOptions.eraserRadius} px</span>
                    </label>
                    <input
                      type="range"
                      min={6}
                      max={60}
                      value={props.toolOptions.eraserRadius}
                      onChange={(e) =>
                        props.onUpdateToolOptions({ eraserRadius: Number(e.target.value) })
                      }
                      className="w-full accent-blue-600"
                    />
                  </div>
                ) : (
                  <>
                    {/* V1.11.8-5: Paleta rápida 18 + 4 personalizados para herramienta lápiz */}
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color del trazo</span>
                      <ColorSwatchPicker
                        value={props.toolOptions.penColor}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onPreviewColor={(c) => props.onUpdateToolOptions({ penColor: c })}
                        onCommitColor={(c) => props.onUpdateToolOptions({ penColor: c })}
                        title="Color del trazo"
                      />
                    </div>

                    <div>
                      <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                        <span>Grosor</span>
                        <span className="font-mono-tabular">{props.toolOptions.penWidth} px</span>
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={36}
                        value={props.toolOptions.penWidth}
                        onChange={(e) =>
                          props.onUpdateToolOptions({ penWidth: Number(e.target.value) })
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>

                    <div>
                      <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                        <span>Opacidad</span>
                        <span className="font-mono-tabular">
                          {Math.round(props.toolOptions.penOpacity * 100)}%
                        </span>
                      </label>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={props.toolOptions.penOpacity}
                        onChange={(e) =>
                          props.onUpdateToolOptions({ penOpacity: Number(e.target.value) })
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                      <select
                        value={props.toolOptions.penStyle}
                        onChange={(e) =>
                          props.onUpdateToolOptions({ penStyle: e.target.value as StrokeStyle })
                        }
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      >
                        <option value="solid">Sólido</option>
                        <option value="dashed">Discontinuo</option>
                        <option value="dotted">Punteado</option>
                      </select>
                    </div>

                    <label className="flex items-center justify-between cursor-pointer pt-1">
                      <span className="text-slate-600 dark:text-slate-400">Modo marcador resaltador</span>
                      <input
                        type="checkbox"
                        checked={props.toolOptions.penHighlighter}
                        onChange={(e) =>
                          props.onUpdateToolOptions({
                            penHighlighter: e.target.checked,
                            penOpacity: e.target.checked ? 0.38 : 1,
                            penWidth: e.target.checked ? 14 : 3,
                          })
                        }
                        className="accent-blue-600"
                      />
                    </label>

                    {!props.toolOptions.penHighlighter && activeLayer && (
                      <div
                        className="pt-2 border-t space-y-1.5"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <div className="flex items-center justify-between text-[10px] opacity-75">
                          <span>Heredar de capa ({activeLayer.name})</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              ['color', 'Color'],
                              ['strokeStyle', 'Línea'],
                              ['strokeWidth', 'Grosor'],
                              ['opacity', 'Opac.'],
                            ] as const
                          ).map(([propKey, lbl]) => {
                            const active = toolByLayer[propKey];
                            return (
                              <button
                                key={propKey}
                                type="button"
                                onClick={() => toggleToolByLayer(propKey)}
                                className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                                style={{
                                  backgroundColor: active ? 'var(--ui-accent-soft)' : 'transparent',
                                  borderColor: active ? 'var(--ui-accent)' : 'var(--ui-border)',
                                  color: active ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                                }}
                                title={`${active ? 'Usando propiedad Por capa' : 'Usando valor manual del lápiz'}: ${lbl}`}
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {props.activeTool === 'cut' && (() => {
              const extendBoundaries = props.toolOptions.cutExtendBoundaries ?? true;
              return (
                <div className="space-y-2.5 pb-3 border-b border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Herramienta Cortar / Alargar (CAD)
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-medium opacity-85">
                      Límites de aristas
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onUpdateToolOptions({ cutExtendBoundaries: true })}
                        className={`px-2 py-1.5 rounded border text-xs font-medium transition-colors ${
                          extendBoundaries
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        Extender
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onUpdateToolOptions({ cutExtendBoundaries: false })}
                        className={`px-2 py-1.5 rounded border text-xs font-medium transition-colors ${
                          !extendBoundaries
                            ? 'border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        No extender
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] opacity-80 leading-relaxed">
                    <strong>Recortar:</strong> Haz clic o arrastra el cursor sobre varios tramos entre intersecciones para eliminarlos en una pasada.
                  </p>
                  <p className="text-[11px] opacity-80 leading-relaxed">
                    <strong>Alargar (Shift + clic):</strong> Mantén <strong>Shift</strong> y haz clic cerca de un extremo para extenderlo hasta el límite más cercano.
                  </p>
                  <p className="text-[11px] opacity-70 leading-relaxed">
                    La herramienta permanece activa hasta pulsar <strong>Esc</strong> o hacer clic derecho.
                  </p>
                </div>
              );
            })()}

            {props.activeTool === 'fill' && !single && props.selectedObjects.length === 0 && (() => {
              const fillOpts = normalizeFillConfig(props.toolOptions.fillOptions ?? DEFAULT_FILL_CONFIG);
              return (
                <div
                  className="space-y-2.5 pb-3 border-b"
                  style={{ borderColor: 'var(--ui-border)' }}
                >
                  <FillStylePanel
                    title="Relleno y Sombreado (Hatch)"
                    allowNone={false}
                    config={fillOpts}
                    layers={props.board.layers}
                    activeLayerId={props.board.activeLayerId}
                    defaultInk={defaultInk}
                    customSwatches={props.settings.customColorSwatches}
                    onUpdateCustomSwatches={updateCustomSwatches}
                    onChange={(next) => props.onUpdateToolOptions({ fillOptions: next })}
                  />
                  <p className="text-[11px] opacity-75 leading-relaxed">
                    Haz clic dentro de cualquier área cerrada (líneas, polilíneas, arcos o figuras visibles) para crear un relleno o sombreado técnico.
                  </p>
                  <p className="text-[10.5px] opacity-65 leading-relaxed">
                    La herramienta permanece activa hasta pulsar <strong>Enter</strong>, <strong>Esc</strong> o hacer clic derecho.
                  </p>
                </div>
              );
            })()}

            {(props.activeTool === 'shape' ||
              props.activeTool === 'line' ||
              props.activeCadCommand === 'line' ||
              props.activeCadCommand === 'pline') &&
              !single && (() => {
                // V1.11.9-11: Controles previos al dibujo para líneas, flechas y polilíneas (PL / LIN)
                const isPolylinePreDraw =
                  props.activeCadCommand === 'pline' ||
                  (props.activeTool === 'shape' && props.toolOptions.shapeKind === 'polyline');
                const isLineToolPreDraw =
                  props.activeTool === 'line' || props.activeCadCommand === 'line';
                const isLineOrPolylinePreDraw = isLineToolPreDraw || isPolylinePreDraw;
                const preStartCap: LineEndpointCap = isPolylinePreDraw
                  ? props.toolOptions.polylineStartCap ?? 'none'
                  : props.toolOptions.lineStartCap ??
                    getDefaultCapsForLineKind(props.toolOptions.lineKind).startCap;
                const preEndCap: LineEndpointCap = isPolylinePreDraw
                  ? props.toolOptions.polylineEndCap ?? 'none'
                  : props.toolOptions.lineEndCap ??
                    getDefaultCapsForLineKind(props.toolOptions.lineKind).endCap;
                const effectivePreLineStyle = isLineToolPreDraw
                  ? resolveEffectiveLineStrokeStyle(
                      props.toolOptions.shapeStrokeStyle,
                      props.toolOptions.lineKind
                    )
                  : props.toolOptions.shapeStrokeStyle;

                return (
                  <div className="space-y-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Estilo de creación
                    </div>

                    {isLineToolPreDraw && (
                      <div className="space-y-1.5">
                        <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                          Variantes rápidas
                        </span>
                        <div className="grid grid-cols-2 gap-1">
                          {LINE_QUICK_VARIANTS.map((variant) => {
                            const active =
                              preStartCap === variant.startCap &&
                              preEndCap === variant.endCap &&
                              effectivePreLineStyle === variant.strokeStyle &&
                              props.toolOptions.lineKind === variant.lineKind;
                            return (
                              <button
                                key={variant.id}
                                type="button"
                                title={variant.label}
                                onClick={() => {
                                  if (props.onSelectLineVariant) {
                                    props.onSelectLineVariant(variant.id);
                                  } else {
                                    props.onUpdateToolOptions({
                                      lineKind: variant.lineKind,
                                      lineStartCap: variant.startCap,
                                      lineEndCap: variant.endCap,
                                      shapeStrokeStyle: variant.strokeStyle,
                                    });
                                  }
                                }}
                                className={`flex items-center gap-1.5 px-1.5 py-1 rounded border text-[10px] text-left transition-colors ${
                                  active
                                    ? 'theme-accent-soft border-current ring-1 ring-current/40 font-medium'
                                    : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <span className="shrink-0 w-6 h-4 flex items-center justify-center [&>svg]:w-6 [&>svg]:h-4">
                                  {renderQuickLineVariantPreviewSvg(variant, 'currentColor')}
                                </span>
                                <span className="truncate">{variant.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color de contorno</span>
                      <ColorSwatchPicker
                        value={props.toolOptions.shapeStrokeColor}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onPreviewColor={(c) => props.onUpdateToolOptions({ shapeStrokeColor: c })}
                        onCommitColor={(c) => props.onUpdateToolOptions({ shapeStrokeColor: c })}
                        title="Color de contorno"
                      />
                    </div>
                    {props.activeTool === 'shape' && !isPolylinePreDraw && (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Relleno</span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                props.onUpdateToolOptions({ shapeFillColor: 'transparent' })
                              }
                              className={`px-2 py-0.5 rounded border text-[11px] ${
                                props.toolOptions.shapeFillColor === 'transparent'
                                  ? 'border-blue-600 bg-blue-50 text-blue-700'
                                  : 'border-slate-300 text-slate-600'
                              }`}
                            >
                              Sin relleno
                            </button>
                            <ColorSwatchPicker
                              compact
                              allowTransparent
                              value={props.toolOptions.shapeFillColor}
                              customSwatches={props.settings.customColorSwatches}
                              onUpdateCustomSwatches={updateCustomSwatches}
                              onPreviewColor={(c) => props.onUpdateToolOptions({ shapeFillColor: c })}
                              onCommitColor={(c) => props.onUpdateToolOptions({ shapeFillColor: c })}
                              title="Color de relleno"
                            />
                          </div>
                        </div>
                        {props.toolOptions.shapeKind === 'polygon' && (
                          <div className="flex items-center justify-between">
                            <span className="text-slate-600 dark:text-slate-400">Lados del polígono</span>
                            <input
                              type="number"
                              min={3}
                              max={24}
                              value={props.toolOptions.polygonSides}
                              onChange={(e) =>
                                props.onUpdateToolOptions({
                                  polygonSides: Math.max(3, Math.min(24, Number(e.target.value))),
                                })
                              }
                              className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                            />
                          </div>
                        )}
                      </>
                    )}
                    <div>
                      <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                        <span>Grosor</span>
                        <span className="font-mono-tabular">{props.toolOptions.shapeStrokeWidth} px</span>
                      </label>
                      <input
                        type="range"
                        min={1}
                        max={16}
                        value={props.toolOptions.shapeStrokeWidth}
                        onChange={(e) =>
                          props.onUpdateToolOptions({ shapeStrokeWidth: Number(e.target.value) })
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                    {isLineOrPolylinePreDraw && (
                      <>
                        {/* V1.11.9-10: Estilo sincronizado con Tipo antes de dibujar */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                          <select
                            value={effectivePreLineStyle}
                            onChange={(e) => {
                              const nextStyle = e.target.value as StrokeStyle;
                              if (isLineToolPreDraw) {
                                const synced = syncLineKindAndStrokeStyle(
                                  props.toolOptions.lineKind,
                                  effectivePreLineStyle,
                                  { strokeStyle: nextStyle }
                                );
                                props.onUpdateToolOptions({
                                  lineKind: synced.lineKind,
                                  shapeStrokeStyle: synced.strokeStyle,
                                });
                              } else {
                                props.onUpdateToolOptions({ shapeStrokeStyle: nextStyle });
                              }
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="solid">Sólido</option>
                            <option value="dashed">Discontinuo</option>
                            <option value="dotted">Punteado</option>
                          </select>
                        </div>
                        {/* V1.11.9-11 / V1.11.16: Puntas de inicio y fin antes de insertar */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Punta inicial</span>
                          <select
                            value={preStartCap}
                            onChange={(e) =>
                              props.onUpdateToolOptions(
                                isPolylinePreDraw
                                  ? { polylineStartCap: e.target.value as LineEndpointCap }
                                  : { lineStartCap: e.target.value as LineEndpointCap }
                              )
                            }
                            className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Punta final</span>
                          <select
                            value={preEndCap}
                            onChange={(e) =>
                              props.onUpdateToolOptions(
                                isPolylinePreDraw
                                  ? { polylineEndCap: e.target.value as LineEndpointCap }
                                  : { lineEndCap: e.target.value as LineEndpointCap }
                              )
                            }
                            className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </>
                    )}

                    {activeLayer && (
                      <div
                        className="pt-2 border-t space-y-1.5"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <div className="flex items-center justify-between text-[10px] opacity-75">
                          <span>Heredar de capa ({activeLayer.name})</span>
                        </div>
                        <div className="grid grid-cols-4 gap-1">
                          {(
                            [
                              ['color', 'Color'],
                              ['strokeStyle', 'Línea'],
                              ['strokeWidth', 'Grosor'],
                              ['opacity', 'Opac.'],
                            ] as const
                          ).map(([propKey, lbl]) => {
                            const active = toolByLayer[propKey];
                            return (
                              <button
                                key={propKey}
                                type="button"
                                onClick={() => toggleToolByLayer(propKey)}
                                className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                                style={{
                                  backgroundColor: active ? 'var(--ui-accent-soft)' : 'transparent',
                                  borderColor: active ? 'var(--ui-accent)' : 'var(--ui-border)',
                                  color: active ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                                }}
                                title={`${active ? 'Usando propiedad Por capa' : 'Usando valor manual de herramienta'}: ${lbl}`}
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

            {/* Selected Object Properties */}
            {props.selectedObjects.length > 0 ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {single
                      ? objectTypeLabel(single)
                      : `${props.selectedObjects.length} elementos seleccionados`}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        props.onUpdateObjects(selectedIds, (o) => ({ ...o, locked: !anyLocked }))
                      }
                      title={anyLocked ? 'Desbloquear' : 'Bloquear'}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      {anyLocked ? <Lock className="w-3.5 h-3.5 text-amber-600" /> : <Unlock className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={props.onDuplicateSelected}
                      title="Duplicar (Ctrl+D)"
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={props.onDeleteSelected}
                      title="Eliminar (Supr)"
                      className="p-1 rounded hover:bg-red-100 text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Capa asignada y herencia "Por capa" */}
                {(() => {
                  const selLayerIds = Array.from(new Set(props.selectedObjects.map((o) => o.layerId)));
                  const currentLayerVal = selLayerIds.length === 1 ? selLayerIds[0] : '__mixed__';
                  const compatibleColor = props.selectedObjects.filter(
                    (o) => o.type !== 'image' && o.type !== 'document' && o.type !== 'graph'
                  );
                  const compatibleStyle = props.selectedObjects.filter(
                    (o) =>
                      o.type === 'stroke' ||
                      o.type === 'shape' ||
                      o.type === 'line' ||
                      o.type === 'dimension'
                  );
                  const compatibleWidth = props.selectedObjects.filter(
                    (o) =>
                      (o.type === 'shape' && !o.isFillObject) ||
                      o.type === 'stroke' ||
                      o.type === 'line' ||
                      o.type === 'dimension'
                  );

                  const isAllInherited = (
                    items: CanvasObject[],
                    prop: keyof LayerPropertyInheritance
                  ) => items.length > 0 && items.every((o) => Boolean(o.byLayer?.[prop]));

                  return (
                    <div
                      className="rounded-lg border p-2 space-y-2"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--ui-surface-alt) 45%, var(--ui-surface))',
                        borderColor: 'var(--ui-border)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium opacity-80 shrink-0">Capa</span>
                        <select
                          value={currentLayerVal}
                          onChange={(e) => {
                            if (e.target.value !== '__mixed__') {
                              props.onAssignToLayer(e.target.value);
                            }
                          }}
                          className="flex-1 min-w-0 rounded border px-2 py-1 text-[11px] outline-none"
                          style={{
                            backgroundColor: 'var(--ui-surface)',
                            borderColor: 'var(--ui-border)',
                            color: 'var(--ui-text)',
                          }}
                        >
                          {currentLayerVal === '__mixed__' && (
                            <option value="__mixed__" disabled>
                              Varias capas
                            </option>
                          )}
                          {[...props.board.layers].reverse().map((l) => (
                            <option key={l.id} value={l.id}>
                              {l.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[10px] opacity-70">Propiedades Por capa</div>
                        <div className="grid grid-cols-4 gap-1">
                          {compatibleColor.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const cur = isAllInherited(compatibleColor, 'color');
                                applyObjectByLayerToggle(
                                  compatibleColor.map((o) => o.id),
                                  'color',
                                  !cur
                                );
                              }}
                              className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                              style={{
                                backgroundColor: isAllInherited(compatibleColor, 'color')
                                  ? 'var(--ui-accent-soft)'
                                  : 'transparent',
                                borderColor: isAllInherited(compatibleColor, 'color')
                                  ? 'var(--ui-accent)'
                                  : 'var(--ui-border)',
                                color: isAllInherited(compatibleColor, 'color')
                                  ? 'var(--ui-accent-text)'
                                  : 'var(--ui-text-muted)',
                              }}
                              title="Heredar Color de la capa"
                            >
                              Color
                            </button>
                          )}
                          {compatibleStyle.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const cur = isAllInherited(compatibleStyle, 'strokeStyle');
                                applyObjectByLayerToggle(
                                  compatibleStyle.map((o) => o.id),
                                  'strokeStyle',
                                  !cur
                                );
                              }}
                              className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                              style={{
                                backgroundColor: isAllInherited(compatibleStyle, 'strokeStyle')
                                  ? 'var(--ui-accent-soft)'
                                  : 'transparent',
                                borderColor: isAllInherited(compatibleStyle, 'strokeStyle')
                                  ? 'var(--ui-accent)'
                                  : 'var(--ui-border)',
                                color: isAllInherited(compatibleStyle, 'strokeStyle')
                                  ? 'var(--ui-accent-text)'
                                  : 'var(--ui-text-muted)',
                              }}
                              title="Heredar Tipo de línea de la capa"
                            >
                              Línea
                            </button>
                          )}
                          {compatibleWidth.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const cur = isAllInherited(compatibleWidth, 'strokeWidth');
                                applyObjectByLayerToggle(
                                  compatibleWidth.map((o) => o.id),
                                  'strokeWidth',
                                  !cur
                                );
                              }}
                              className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                              style={{
                                backgroundColor: isAllInherited(compatibleWidth, 'strokeWidth')
                                  ? 'var(--ui-accent-soft)'
                                  : 'transparent',
                                borderColor: isAllInherited(compatibleWidth, 'strokeWidth')
                                  ? 'var(--ui-accent)'
                                  : 'var(--ui-border)',
                                color: isAllInherited(compatibleWidth, 'strokeWidth')
                                  ? 'var(--ui-accent-text)'
                                  : 'var(--ui-text-muted)',
                              }}
                              title="Heredar Grosor de la capa"
                            >
                              Grosor
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              const cur = isAllInherited(props.selectedObjects, 'opacity');
                              applyObjectByLayerToggle(selectedIds, 'opacity', !cur);
                            }}
                            className="py-1 px-1 rounded border text-[10px] font-medium truncate"
                            style={{
                              backgroundColor: isAllInherited(props.selectedObjects, 'opacity')
                                ? 'var(--ui-accent-soft)'
                                : 'transparent',
                              borderColor: isAllInherited(props.selectedObjects, 'opacity')
                                ? 'var(--ui-accent)'
                                : 'var(--ui-border)',
                              color: isAllInherited(props.selectedObjects, 'opacity')
                                ? 'var(--ui-accent-text)'
                                : 'var(--ui-text-muted)',
                            }}
                            title="Heredar Opacidad de la capa"
                          >
                            Opac.
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Single Object Geometry (V1.11.8-2: traslación real de puntos para cotas) */}
                {single && (
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Posición X</label>
                      <input
                        type="number"
                        value={Math.round(single.x)}
                        onChange={(e) => {
                          const nextX = Number(e.target.value);
                          if (!Number.isFinite(nextX)) return;
                          if (single.type === 'dimension') {
                            const dx = nextX - single.x;
                            if (Math.abs(dx) < 1e-4) return;
                            props.onUpdateObjects([single.id], (o) =>
                              translateCanvasObject(o, dx, 0)
                            );
                            return;
                          }
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            x: nextX,
                          }));
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Posición Y</label>
                      <input
                        type="number"
                        value={Math.round(single.y)}
                        onChange={(e) => {
                          const nextY = Number(e.target.value);
                          if (!Number.isFinite(nextY)) return;
                          if (single.type === 'dimension') {
                            const dy = nextY - single.y;
                            if (Math.abs(dy) < 1e-4) return;
                            props.onUpdateObjects([single.id], (o) =>
                              translateCanvasObject(o, 0, dy)
                            );
                            return;
                          }
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            y: nextY,
                          }));
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Ancho</label>
                      <input
                        type="number"
                        min={single.type === 'table' ? 40 : 10}
                        disabled={single.type === 'dimension'}
                        title={
                          single.type === 'dimension'
                            ? 'Calculado automáticamente por los puntos de la cota'
                            : single.type === 'table'
                            ? 'Ancho total de tabla (mínimo compacto 40 px)'
                            : undefined
                        }
                        value={
                          single.type === 'table' && tableWidthDraft !== null
                            ? tableWidthDraft
                            : Math.round(single.width)
                        }
                        onFocus={() => {
                          if (single.type === 'table') {
                            tableDimSnapRef.current = props.board.objects;
                            const norm = normalizarTabla(single);
                            tableDimInitRef.current = {
                              id: norm.id,
                              colWidths: [...norm.colWidths],
                              rowHeights: [...norm.rowHeights],
                              minRowHeights: estimateTableRowMinHeights(norm),
                            };
                          }
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (single.type === 'table') {
                            setTableWidthDraft(raw);
                            if (raw.trim() === '') return;
                            const num = Number(raw);
                            if (!Number.isFinite(num) || num < 40) return;
                            const initTracks =
                              tableDimInitRef.current?.id === single.id
                                ? tableDimInitRef.current
                                : null;
                            // V1.11.10-9: Escala proporcionalmente desde pistas iniciales sin deformación acumulada
                            props.onUpdateObjects(
                              [single.id],
                              (o) => {
                                const cur = normalizarTabla(o as TableObject);
                                return scaleTableFromInitial(
                                  initTracks ? initTracks.colWidths : cur.colWidths,
                                  initTracks ? initTracks.rowHeights : cur.rowHeights,
                                  cur,
                                  Math.max(40, Math.round(num)),
                                  cur.height,
                                  initTracks?.minRowHeights
                                );
                              },
                              false
                            );
                            return;
                          }
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            width: Math.max(10, Number(raw)),
                          }));
                        }}
                        onBlur={() => {
                          if (single.type !== 'table') return;
                          const raw = tableWidthDraft;
                          setTableWidthDraft(null);
                          const snap = tableDimSnapRef.current;
                          const initTracks =
                            tableDimInitRef.current?.id === single.id
                              ? tableDimInitRef.current
                              : null;
                          tableDimSnapRef.current = null;
                          tableDimInitRef.current = null;
                          if (raw !== null && raw.trim() !== '') {
                            const num = Number(raw);
                            const finalW = Number.isFinite(num)
                              ? Math.max(40, Math.round(num))
                              : single.width;
                            const applyWidth = (o: CanvasObject) => {
                              const cur = normalizarTabla(o as TableObject);
                              return scaleTableFromInitial(
                                initTracks ? initTracks.colWidths : cur.colWidths,
                                initTracks ? initTracks.rowHeights : cur.rowHeights,
                                cur,
                                finalW,
                                cur.height,
                                initTracks?.minRowHeights
                              );
                            };
                            if (snap && props.onPushHistorySnapshot) {
                              props.onPushHistorySnapshot(snap);
                              props.onUpdateObjects([single.id], applyWidth, false);
                            } else {
                              props.onUpdateObjects([single.id], applyWidth, true);
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && single.type === 'table') {
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Alto</label>
                      <input
                        type="number"
                        min={single.type === 'table' ? 40 : 10}
                        disabled={single.type === 'dimension'}
                        title={
                          single.type === 'dimension'
                            ? 'Calculado automáticamente por los puntos de la cota'
                            : single.type === 'table'
                            ? 'Alto total de tabla (mínimo compacto 40 px)'
                            : undefined
                        }
                        value={
                          single.type === 'table' && tableHeightDraft !== null
                            ? tableHeightDraft
                            : Math.round(single.height)
                        }
                        onFocus={() => {
                          if (single.type === 'table') {
                            tableDimSnapRef.current = props.board.objects;
                            const norm = normalizarTabla(single);
                            tableDimInitRef.current = {
                              id: norm.id,
                              colWidths: [...norm.colWidths],
                              rowHeights: [...norm.rowHeights],
                              minRowHeights: estimateTableRowMinHeights(norm),
                            };
                          }
                        }}
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (single.type === 'table') {
                            setTableHeightDraft(raw);
                            if (raw.trim() === '') return;
                            const num = Number(raw);
                            if (!Number.isFinite(num) || num < 40) return;
                            const initTracks =
                              tableDimInitRef.current?.id === single.id
                                ? tableDimInitRef.current
                                : null;
                            // V1.11.10-9: Escala proporcionalmente desde pistas iniciales sin deformación acumulada
                            props.onUpdateObjects(
                              [single.id],
                              (o) => {
                                const cur = normalizarTabla(o as TableObject);
                                return scaleTableFromInitial(
                                  initTracks ? initTracks.colWidths : cur.colWidths,
                                  initTracks ? initTracks.rowHeights : cur.rowHeights,
                                  cur,
                                  cur.width,
                                  Math.max(40, Math.round(num)),
                                  initTracks?.minRowHeights
                                );
                              },
                              false
                            );
                            return;
                          }
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            height: Math.max(10, Number(raw)),
                          }));
                        }}
                        onBlur={() => {
                          if (single.type !== 'table') return;
                          const raw = tableHeightDraft;
                          setTableHeightDraft(null);
                          const snap = tableDimSnapRef.current;
                          const initTracks =
                            tableDimInitRef.current?.id === single.id
                              ? tableDimInitRef.current
                              : null;
                          tableDimSnapRef.current = null;
                          tableDimInitRef.current = null;
                          if (raw !== null && raw.trim() !== '') {
                            const num = Number(raw);
                            const finalH = Number.isFinite(num)
                              ? Math.max(40, Math.round(num))
                              : single.height;
                            const applyHeight = (o: CanvasObject) => {
                              const cur = normalizarTabla(o as TableObject);
                              return scaleTableFromInitial(
                                initTracks ? initTracks.colWidths : cur.colWidths,
                                initTracks ? initTracks.rowHeights : cur.rowHeights,
                                cur,
                                cur.width,
                                finalH,
                                initTracks?.minRowHeights
                              );
                            };
                            if (snap && props.onPushHistorySnapshot) {
                              props.onPushHistorySnapshot(snap);
                              props.onUpdateObjects([single.id], applyHeight, false);
                            } else {
                              props.onUpdateObjects([single.id], applyHeight, true);
                            }
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && single.type === 'table') {
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-500 mb-0.5">Rotación (°)</label>
                      <input
                        type="number"
                        disabled={single.type === 'dimension'}
                        title={
                          single.type === 'dimension'
                            ? 'La orientación depende de los puntos de la cota'
                            : undefined
                        }
                        value={Math.round(single.rotation)}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            rotation: Number(e.target.value),
                          }))
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-0.5">
                        <label className="block text-[10px] text-slate-500">Opacidad (%)</label>
                        {singleAppearance?.inheritsOpacity && (
                          <span
                            className="text-[9px] px-1 rounded"
                            style={{
                              backgroundColor: 'var(--ui-accent-soft)',
                              color: 'var(--ui-accent-text)',
                            }}
                          >
                            Por capa
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min={5}
                        max={100}
                        value={Math.round((singleAppearance?.opacity ?? single.opacity) * 100)}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...clearObjectByLayerFlag(o, 'opacity'),
                            opacity: Math.max(0.05, Math.min(1, Number(e.target.value) / 100)),
                          }))
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                      />
                    </div>
                  </div>
                )}

                {/* Editable Parametric Matrix Group Properties */}
                {selectedMatrixGroup && selectedMatrixGroup.matrix && props.onUpdateMatrixGroup && (() => {
                  const matrix = selectedMatrixGroup.matrix!;
                  const unit = getUnitShortLabel(props.cadConfig.unit);
                  const dec = Math.min(2, props.cadConfig.decimals);
                  const groupId = selectedMatrixGroup.id;
                  const matrixMemberIds = new Set(
                    getGroupMemberObjects(
                      groupId,
                      props.board.objects,
                      ensureGroupsArray(props.board.groups)
                    ).map((o) => o.id)
                  );
                  const pathCandidates = props.board.objects.filter(
                    (o) => !matrixMemberIds.has(o.id) && extractWorldPathPoints(o) !== null
                  );
                  const KindIcon =
                    matrix.kind === 'rect' ? Grid : matrix.kind === 'polar' ? Orbit : Route;
                  const kindLabel =
                    matrix.kind === 'rect'
                      ? 'Rectangular'
                      : matrix.kind === 'polar'
                      ? 'Polar'
                      : 'Camino';

                  return (
                    <div
                      className="rounded-lg border p-2.5 space-y-2.5 mb-2"
                      style={{
                        borderColor: 'var(--ui-border)',
                        backgroundColor: 'var(--ui-surface-alt)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <KindIcon className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ui-accent)' }} />
                          <span className="text-[11px] font-semibold truncate">
                            Matriz paramétrica ({kindLabel})
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {props.onOpenMatrixModal && (
                            <button
                              type="button"
                              onClick={() => props.onOpenMatrixModal?.(groupId, matrix.kind)}
                              className="px-2 py-0.5 rounded border theme-border text-[10.5px] font-medium hover:bg-black/5 dark:hover:bg-white/10"
                              title="Abrir el menú flotante de matriz"
                            >
                              Panel
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => props.onDissolveGroup(groupId)}
                            className="px-2 py-0.5 rounded border border-amber-500/40 text-amber-600 dark:text-amber-400 text-[10.5px] font-medium hover:bg-amber-500/10 flex items-center gap-1"
                            title="Desagrupar matriz en objetos independientes"
                          >
                            <Ungroup className="w-3 h-3" />
                            Desagrupar
                          </button>
                        </div>
                      </div>

                      {matrix.kind === 'rect' && matrix.rect && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-0.5">
                            <span className="text-[10px] opacity-75 block">Filas</span>
                            <input
                              type="number"
                              min={1}
                              max={40}
                              value={matrix.rect.rows}
                              onChange={(e) => {
                                const rows = Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1)));
                                props.onUpdateMatrixGroup?.(
                                  groupId,
                                  { kind: 'rect', rect: { ...matrix.rect!, rows } },
                                  true
                                );
                              }}
                              className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] opacity-75 block">Columnas</span>
                            <input
                              type="number"
                              min={1}
                              max={40}
                              value={matrix.rect.cols}
                              onChange={(e) => {
                                const cols = Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1)));
                                props.onUpdateMatrixGroup?.(
                                  groupId,
                                  { kind: 'rect', rect: { ...matrix.rect!, cols } },
                                  true
                                );
                              }}
                              className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] opacity-75 block">Espaciado X ({unit})</span>
                            <input
                              type="number"
                              step="any"
                              value={Number(
                                formatCadNumber(
                                  worldDistToCadDist(matrix.rect.dxWorld, props.cadConfig),
                                  dec
                                )
                              )}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isFinite(v)) return;
                                props.onUpdateMatrixGroup?.(
                                  groupId,
                                  {
                                    kind: 'rect',
                                    rect: {
                                      ...matrix.rect!,
                                      dxWorld: cadDistToWorldDist(v, props.cadConfig),
                                    },
                                  },
                                  true
                                );
                              }}
                              className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] opacity-75 block">Espaciado Y ({unit})</span>
                            <input
                              type="number"
                              step="any"
                              value={Number(
                                formatCadNumber(
                                  worldDistToCadDist(
                                    props.cadConfig.yAxisUp
                                      ? -matrix.rect.dyWorld
                                      : matrix.rect.dyWorld,
                                    props.cadConfig
                                  ),
                                  dec
                                )
                              )}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                if (!Number.isFinite(v)) return;
                                const rawWorld = cadDistToWorldDist(v, props.cadConfig);
                                props.onUpdateMatrixGroup?.(
                                  groupId,
                                  {
                                    kind: 'rect',
                                    rect: {
                                      ...matrix.rect!,
                                      dyWorld: props.cadConfig.yAxisUp ? -rawWorld : rawWorld,
                                    },
                                  },
                                  true
                                );
                              }}
                              className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                            />
                          </label>
                        </div>
                      )}

                      {matrix.kind === 'polar' && matrix.polar && (() => {
                        const cCad = worldToCad(matrix.polar.centerWorld, props.cadConfig);
                        return (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-2">
                              <label className="space-y-0.5">
                                <span className="text-[10px] opacity-75 block">Centro X ({unit})</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={Number(cCad.x.toFixed(dec))}
                                  onChange={(e) => {
                                    const x = Number(e.target.value);
                                    if (!Number.isFinite(x)) return;
                                    const nextCenter = cadToWorld({ x, y: cCad.y }, props.cadConfig);
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      { kind: 'polar', polar: { ...matrix.polar!, centerWorld: nextCenter } },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] opacity-75 block">Centro Y ({unit})</span>
                                <input
                                  type="number"
                                  step="any"
                                  value={Number(cCad.y.toFixed(dec))}
                                  onChange={(e) => {
                                    const y = Number(e.target.value);
                                    if (!Number.isFinite(y)) return;
                                    const nextCenter = cadToWorld({ x: cCad.x, y }, props.cadConfig);
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      { kind: 'polar', polar: { ...matrix.polar!, centerWorld: nextCenter } },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] opacity-75 block">Cantidad</span>
                                <input
                                  type="number"
                                  min={2}
                                  max={120}
                                  value={matrix.polar.count}
                                  onChange={(e) => {
                                    const count = Math.max(2, Math.min(120, Math.round(Number(e.target.value) || 2)));
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      { kind: 'polar', polar: { ...matrix.polar!, count } },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                              <label className="space-y-0.5">
                                <span className="text-[10px] opacity-75 block">Ángulo (°)</span>
                                <input
                                  type="number"
                                  min={-360}
                                  max={360}
                                  step="any"
                                  value={matrix.polar.totalAngleDeg}
                                  onChange={(e) => {
                                    const totalAngleDeg = Number(e.target.value);
                                    if (!Number.isFinite(totalAngleDeg)) return;
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      { kind: 'polar', polar: { ...matrix.polar!, totalAngleDeg } },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                            </div>
                            {props.onRequestMatrixPick && (
                              <button
                                type="button"
                                onClick={() => props.onRequestMatrixPick?.(groupId, 'polar-center')}
                                className="w-full h-7 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1.5 text-[11px] font-medium"
                              >
                                <Crosshair className="w-3 h-3" />
                                Elegir centro en pizarra
                              </button>
                            )}
                            <label className="flex items-center justify-between text-[11px] cursor-pointer">
                              <span>Rotar elementos alrededor del centro</span>
                              <input
                                type="checkbox"
                                checked={matrix.polar.rotateItems}
                                onChange={(e) =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    {
                                      kind: 'polar',
                                      polar: { ...matrix.polar!, rotateItems: e.target.checked },
                                    },
                                    true
                                  )
                                }
                              />
                            </label>
                          </div>
                        );
                      })()}

                      {matrix.kind === 'path' && matrix.path && (() => {
                        const pCfg = matrix.path!;
                        return (
                          <div className="space-y-2">
                            <label className="space-y-0.5 block">
                              <span className="text-[10px] opacity-75 block">Camino / Línea guía</span>
                              <select
                                value={pCfg.pathObjectId}
                                onChange={(e) =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    { kind: 'path', path: { ...pCfg, pathObjectId: e.target.value } },
                                    true
                                  )
                                }
                                className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950"
                              >
                                {pathCandidates.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {objectTypeLabel(p)}
                                  </option>
                                ))}
                              </select>
                            </label>
                            {props.onRequestMatrixPick && (
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => props.onRequestMatrixPick?.(groupId, 'path-object')}
                                  className="h-7 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1 text-[10.5px] font-medium"
                                >
                                  <Crosshair className="w-3 h-3" />
                                  Elegir línea
                                </button>
                                <button
                                  type="button"
                                  onClick={() => props.onRequestMatrixPick?.(groupId, 'path-draw-line')}
                                  className="h-7 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center gap-1 text-[10.5px] font-medium"
                                >
                                  <Minus className="w-3 h-3 -rotate-45" />
                                  Trazar línea
                                </button>
                              </div>
                            )}
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    { kind: 'path', path: { ...pCfg, mode: 'count' } },
                                    true
                                  )
                                }
                                className={`py-1 px-2 rounded border text-[10.5px] font-medium ${
                                  pCfg.mode === 'count'
                                    ? 'theme-accent-soft border-current'
                                    : 'theme-border'
                                }`}
                              >
                                Por cantidad
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    { kind: 'path', path: { ...pCfg, mode: 'spacing' } },
                                    true
                                  )
                                }
                                className={`py-1 px-2 rounded border text-[10.5px] font-medium ${
                                  pCfg.mode === 'spacing'
                                    ? 'theme-accent-soft border-current'
                                    : 'theme-border'
                                }`}
                              >
                                Por distancia
                              </button>
                            </div>
                            {pCfg.mode === 'count' ? (
                              <label className="space-y-0.5 block">
                                <span className="text-[10px] opacity-75 block">Cantidad de elementos</span>
                                <input
                                  type="number"
                                  min={2}
                                  max={80}
                                  value={pCfg.count}
                                  onChange={(e) => {
                                    const count = Math.max(2, Math.min(80, Math.round(Number(e.target.value) || 2)));
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      { kind: 'path', path: { ...pCfg, count } },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                            ) : (
                              <label className="space-y-0.5 block">
                                <span className="text-[10px] opacity-75 block">Separación ({unit})</span>
                                <input
                                  type="number"
                                  min={1}
                                  step="any"
                                  value={Number(
                                    formatCadNumber(
                                      worldDistToCadDist(pCfg.spacingWorld, props.cadConfig),
                                      dec
                                    )
                                  )}
                                  onChange={(e) => {
                                    const v = Number(e.target.value);
                                    if (!Number.isFinite(v) || v <= 0) return;
                                    props.onUpdateMatrixGroup?.(
                                      groupId,
                                      {
                                        kind: 'path',
                                        path: {
                                          ...pCfg,
                                          spacingWorld: Math.max(4, cadDistToWorldDist(v, props.cadConfig)),
                                        },
                                      },
                                      true
                                    );
                                  }}
                                  className="w-full h-7 px-2 rounded border theme-border bg-white dark:bg-slate-950 font-mono-tabular"
                                />
                              </label>
                            )}
                            <label className="flex items-center justify-between text-[11px] cursor-pointer">
                              <span>Alinear orientación al ángulo del camino</span>
                              <input
                                type="checkbox"
                                checked={pCfg.alignToPath}
                                onChange={(e) =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    { kind: 'path', path: { ...pCfg, alignToPath: e.target.checked } },
                                    true
                                  )
                                }
                              />
                            </label>
                            <label className="flex items-center justify-between text-[11px] cursor-pointer">
                              <span>Incluir original en el inicio</span>
                              <input
                                type="checkbox"
                                checked={pCfg.includeOriginalAtStart}
                                onChange={(e) =>
                                  props.onUpdateMatrixGroup?.(
                                    groupId,
                                    {
                                      kind: 'path',
                                      path: { ...pCfg, includeOriginalAtStart: e.target.checked },
                                    },
                                    true
                                  )
                                }
                              />
                            </label>
                          </div>
                        );
                      })()}
                    </div>
                  );
                })()}

                {/* Multi-Object / Group Joint Geometry */}
                {!single && groupBox && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Posición X</label>
                        <input
                          type="number"
                          disabled={unlockedSelectedIds.length === 0}
                          value={Math.round(groupBox.x)}
                          onChange={(e) => {
                            const nextX = Number(e.target.value);
                            if (!Number.isFinite(nextX)) return;
                            const dx = nextX - groupBox.x;
                            if (Math.abs(dx) < 1e-4) return;
                            props.onUpdateObjects(unlockedSelectedIds, (o) =>
                              translateCanvasObject(o, dx, 0)
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Posición Y</label>
                        <input
                          type="number"
                          disabled={unlockedSelectedIds.length === 0}
                          value={Math.round(groupBox.y)}
                          onChange={(e) => {
                            const nextY = Number(e.target.value);
                            if (!Number.isFinite(nextY)) return;
                            const dy = nextY - groupBox.y;
                            if (Math.abs(dy) < 1e-4) return;
                            props.onUpdateObjects(unlockedSelectedIds, (o) =>
                              translateCanvasObject(o, 0, dy)
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Ancho total</label>
                        <input
                          type="number"
                          min={20}
                          disabled={unlockedSelectedIds.length === 0}
                          value={Math.round(groupBox.width)}
                          onChange={(e) => {
                            const nextW = Math.max(20, Number(e.target.value));
                            if (!Number.isFinite(nextW)) return;
                            const nextBox = { ...groupBox, width: nextW };
                            const groupMap = new Map(
                              props.selectedObjects.filter((o) => !o.locked).map((o) => [o.id, o])
                            );
                            props.onUpdateObjects(unlockedSelectedIds, (o) =>
                              scaleCanvasObjectInBox(o, groupBox, nextBox, props.cadConfig, true, groupMap)
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500 mb-0.5">Alto total</label>
                        <input
                          type="number"
                          min={20}
                          disabled={unlockedSelectedIds.length === 0}
                          value={Math.round(groupBox.height)}
                          onChange={(e) => {
                            const nextH = Math.max(20, Number(e.target.value));
                            if (!Number.isFinite(nextH)) return;
                            const nextBox = { ...groupBox, height: nextH };
                            const groupMap = new Map(
                              props.selectedObjects.filter((o) => !o.locked).map((o) => [o.id, o])
                            );
                            props.onUpdateObjects(unlockedSelectedIds, (o) =>
                              scaleCanvasObjectInBox(o, groupBox, nextBox, props.cadConfig, true, groupMap)
                            );
                          }}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular disabled:opacity-50"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <label className="block text-[10px] text-slate-500">
                        Rotación solidaria alrededor del pivote del grupo
                      </label>
                      <div className="grid grid-cols-4 gap-1">
                        {[-90, -15, 15, 90].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            disabled={unlockedSelectedIds.length === 0}
                            onClick={() => {
                              const pivot = {
                                x: groupBox.x + groupBox.width / 2,
                                y: groupBox.y + groupBox.height / 2,
                              };
                              props.onUpdateObjects(unlockedSelectedIds, (o) =>
                                rotateCanvasObjectAroundPivot(o, pivot, deg, props.cadConfig)
                              );
                            }}
                            className="py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-[11px] font-mono-tabular"
                          >
                            {deg > 0 ? `+${deg}°` : `${deg}°`}
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          value={groupRotInput}
                          onChange={(e) => setGroupRotInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              const deg = Number(groupRotInput);
                              if (!Number.isFinite(deg) || deg === 0 || unlockedSelectedIds.length === 0) return;
                              const pivot = {
                                x: groupBox.x + groupBox.width / 2,
                                y: groupBox.y + groupBox.height / 2,
                              };
                              props.onUpdateObjects(unlockedSelectedIds, (o) =>
                                rotateCanvasObjectAroundPivot(o, pivot, deg, props.cadConfig)
                              );
                            }
                          }}
                          className="flex-1 min-w-0 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                          placeholder="Ángulo (°)"
                        />
                        <button
                          type="button"
                          disabled={unlockedSelectedIds.length === 0}
                          onClick={() => {
                            const deg = Number(groupRotInput);
                            if (!Number.isFinite(deg) || deg === 0) return;
                            const pivot = {
                              x: groupBox.x + groupBox.width / 2,
                              y: groupBox.y + groupBox.height / 2,
                            };
                            props.onUpdateObjects(unlockedSelectedIds, (o) =>
                              rotateCanvasObjectAroundPivot(o, pivot, deg, props.cadConfig)
                            );
                          }}
                          className="px-2.5 py-1 rounded theme-accent-btn text-[11px] font-medium disabled:opacity-40"
                        >
                          Rotar
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={props.onGroupSelected}
                        className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-medium"
                      >
                        <Group className="w-3.5 h-3.5" />
                        Agrupar
                      </button>
                      <button
                        type="button"
                        disabled={!hasGroup}
                        onClick={props.onUngroupSelected}
                        className="flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 text-[11px] font-medium"
                      >
                        <Ungroup className="w-3.5 h-3.5" />
                        Desagrupar
                      </button>
                    </div>

                    {props.onFillClosedSelection &&
                      getSelectionContextCapabilities(props.selectedObjects).canFillClosedSelection && (
                        <button
                          type="button"
                          onClick={props.onFillClosedSelection}
                          style={{
                            borderColor: 'var(--ui-border)',
                            backgroundColor: 'var(--ui-surface-alt)',
                            color: 'var(--ui-text)',
                          }}
                          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-[11px] font-medium hover:opacity-90 cursor-pointer"
                          title="Detectar región cerrada en la selección y aplicar relleno o achurado"
                        >
                          <PaintBucket className="w-3.5 h-3.5" style={{ color: 'var(--ui-accent)' }} />
                          <span>Rellenar contorno cerrado</span>
                        </button>
                      )}

                    {/* V1.11.8-3: Propiedades comunes aplicables en selección múltiple */}
                    {(() => {
                      const multiTargets =
                        unlockedSelectedIds.length > 0
                          ? props.selectedObjects.filter((o) => !o.locked)
                          : props.selectedObjects;
                      const multiDisabled = unlockedSelectedIds.length === 0;

                      const resolveUniform = <T,>(
                        vals: (T | 'mixed')[],
                        normalize?: (v: T) => string | number
                      ): T | 'mixed' => {
                        if (vals.length === 0) return 'mixed';
                        const first = vals[0];
                        if (first === 'mixed') return 'mixed';
                        const firstKey = normalize ? normalize(first) : first;
                        for (let i = 1; i < vals.length; i++) {
                          const v = vals[i];
                          if (v === 'mixed') return 'mixed';
                          const k = normalize ? normalize(v) : v;
                          if (k !== firstKey) return 'mixed';
                        }
                        return first;
                      };

                      const strokeObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'shape' ||
                          o.type === 'line' ||
                          o.type === 'stroke' ||
                          o.type === 'dimension' ||
                          o.type === 'table'
                      );
                      const strokeIds = strokeObjs.map((o) => o.id);
                      const commonStrokeColor = resolveUniform<string>(
                        strokeObjs.map(
                          (o) => resolveObjectEffectiveAppearance(o, layerMap, defaultInk).strokeColor
                        ),
                        (v) => v.trim().toLowerCase()
                      );
                      const applyMultiStrokeColor = (color: string, recordHistory = true) => {
                        try {
                          props.onUpdateObjects(
                            strokeIds,
                            (o) => {
                              const cleared = clearObjectByLayerFlag(o, 'color');
                              if (cleared.type === 'shape' || cleared.type === 'line' || cleared.type === 'dimension') {
                                return { ...cleared, strokeColor: color };
                              }
                              if (cleared.type === 'stroke') return { ...cleared, color };
                              if (cleared.type === 'table') return { ...cleared, borderColor: color };
                              return cleared;
                            },
                            recordHistory
                          );
                        } catch {
                          // noop
                        }
                      };

                      const fillObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'sticky' ||
                          o.type === 'equation' ||
                          o.type === 'graph' ||
                          o.type === 'text'
                      );
                      const fillIds = fillObjs.map((o) => o.id);
                      const commonFillColor = resolveUniform<string>(
                        fillObjs.map((o) => o.backgroundColor),
                        (v) => v.trim().toLowerCase()
                      );
                      const fillableShapeObjs = multiTargets.filter(
                        (o): o is ShapeObject => o.type === 'shape' && isFillableShapeObject(o)
                      );
                      const fillableShapeIds = fillableShapeObjs.map((o) => o.id);
                      const commonShapeFillConfig: FillConfig =
                        fillableShapeObjs.length > 0
                          ? resolveEffectiveShapeFillConfig(fillableShapeObjs[0])
                          : DEFAULT_FILL_CONFIG;
                      const isShapeFillModeMixed =
                        fillableShapeObjs.length > 1 &&
                        new Set(
                          fillableShapeObjs.map((s) => resolveEffectiveShapeFillConfig(s).mode)
                        ).size > 1;
                      const applyMultiShapeFillConfig = (
                        nextCfg: FillConfig,
                        recordHistory = true
                      ) => {
                        try {
                          props.onUpdateObjects(
                            fillableShapeIds,
                            (o) =>
                              o.type === 'shape' && isFillableShapeObject(o)
                                ? applyFillConfigToShape(o, nextCfg)
                                : o,
                            recordHistory
                          );
                        } catch {
                          // noop
                        }
                      };
                      const applyMultiFillColor = (color: string, recordHistory = true) => {
                        try {
                          props.onUpdateObjects(
                            fillIds,
                            (o) => {
                              if (o.type === 'shape') return { ...o, fillColor: color };
                              if (
                                o.type === 'sticky' ||
                                o.type === 'equation' ||
                                o.type === 'graph' ||
                                o.type === 'text'
                              ) {
                                return { ...o, backgroundColor: color };
                              }
                              return o;
                            },
                            recordHistory
                          );
                        } catch {
                          // noop
                        }
                      };

                      const textColorObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'text' ||
                          o.type === 'sticky' ||
                          o.type === 'equation' ||
                          o.type === 'dimension' ||
                          o.type === 'table'
                      );
                      const textColorIds = textColorObjs.map((o) => o.id);
                      const commonTextColor = resolveUniform<string>(
                        textColorObjs.map((o) => {
                          if (o.type === 'text') {
                            if (o.byLayer?.color) {
                              return resolveObjectEffectiveAppearance(o, layerMap, defaultInk).color;
                            }
                            const d = getDefaultRunStyle(o);
                            const p = ensureTextParagraphs(o);
                            const s = getSelectionStyleSummary(
                              p,
                              { start: 0, end: (o.content ?? '').length },
                              null,
                              d
                            );
                            return s.color;
                          }
                          return resolveObjectEffectiveAppearance(o, layerMap, defaultInk).textColor;
                        }),
                        (v) => v.trim().toLowerCase()
                      );
                      const applyMultiTextColor = (color: string, recordHistory = true) => {
                        try {
                          props.onUpdateObjects(
                            textColorIds,
                            (o) => {
                              const cleared = clearObjectByLayerFlag(o, 'color');
                              if (cleared.type === 'text') {
                                const nextP = applyStyleToAllParagraphs(
                                  ensureTextParagraphs(cleared),
                                  { color },
                                  getDefaultRunStyle(cleared)
                                );
                                return syncTextObjectFromParagraphs(cleared, nextP);
                              }
                              if (cleared.type === 'sticky' || cleared.type === 'dimension') {
                                return { ...cleared, textColor: color };
                              }
                              if (cleared.type === 'equation' || cleared.type === 'table') {
                                return { ...cleared, color };
                              }
                              return cleared;
                            },
                            recordHistory
                          );
                        } catch {
                          // noop
                        }
                      };

                      const widthObjs = multiTargets.filter(
                        (o) => o.type === 'shape' || o.type === 'line' || o.type === 'stroke'
                      );
                      const widthIds = widthObjs.map((o) => o.id);
                      const commonWidth = resolveUniform<number>(
                        widthObjs.map(
                          (o) => resolveObjectEffectiveAppearance(o, layerMap, defaultInk).strokeWidth
                        ),
                        (v) => Math.round(v * 100) / 100
                      );
                      const applyMultiWidth = (w: number, recordHistory = true) => {
                        try {
                          const clampedW = Math.max(0.25, Math.min(36, w));
                          props.onUpdateObjects(
                            widthIds,
                            (o) => {
                              const cleared = clearObjectByLayerFlag(o, 'strokeWidth');
                              return cleared.type === 'shape' ||
                                cleared.type === 'line' ||
                                cleared.type === 'stroke'
                                ? { ...cleared, strokeWidth: clampedW }
                                : cleared;
                            },
                            recordHistory
                          );
                        } catch {
                          // noop
                        }
                      };

                      // V1.11.16 + V1.11.17: Tipo / patrón de línea común con soporte real de "Por capa"
                      const lineStyleObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'shape' ||
                          o.type === 'line' ||
                          o.type === 'stroke' ||
                          o.type === 'dimension'
                      );
                      const lineStyleIds = lineStyleObjs.map((o) => o.id);
                      const allLineStyleByLayer =
                        lineStyleObjs.length > 0 &&
                        lineStyleObjs.every((o) => Boolean(o.byLayer?.strokeStyle));
                      const commonLineStyle = resolveUniform<StrokeStyle>(
                        lineStyleObjs.map(
                          (o) => resolveObjectEffectiveAppearance(o, layerMap, defaultInk).strokeStyle
                        )
                      );
                      const applyMultiLineStyle = (nextVal: StrokeStyle | 'by-layer') => {
                        try {
                          props.onUpdateObjects(
                            lineStyleIds,
                            (o) => {
                              if (nextVal === 'by-layer') {
                                const layer = props.board.layers.find((l) => l.id === o.layerId);
                                const lStyle = resolveLayerStrokeStyle(layer);
                                const withFlag = updateObjectByLayerFlag(o, 'strokeStyle', true);
                                if (withFlag.type === 'line') {
                                  const synced = syncLineKindAndStrokeStyle(
                                    withFlag.lineKind,
                                    withFlag.strokeStyle,
                                    { strokeStyle: lStyle }
                                  );
                                  return {
                                    ...withFlag,
                                    lineKind: synced.lineKind,
                                    strokeStyle: synced.strokeStyle,
                                  };
                                }
                                if (withFlag.type === 'shape' || withFlag.type === 'stroke') {
                                  return { ...withFlag, strokeStyle: lStyle };
                                }
                                if (withFlag.type === 'dimension') {
                                  return {
                                    ...withFlag,
                                    dimStrokeStyle: lStyle,
                                    extStrokeStyle: lStyle,
                                  };
                                }
                                return withFlag;
                              }

                              const cleared = clearObjectByLayerFlag(o, 'strokeStyle');
                              if (cleared.type === 'line') {
                                const synced = syncLineKindAndStrokeStyle(
                                  cleared.lineKind,
                                  cleared.strokeStyle,
                                  { strokeStyle: nextVal }
                                );
                                return {
                                  ...cleared,
                                  lineKind: synced.lineKind,
                                  strokeStyle: synced.strokeStyle,
                                };
                              }
                              if (cleared.type === 'shape' || cleared.type === 'stroke') {
                                return { ...cleared, strokeStyle: nextVal };
                              }
                              if (cleared.type === 'dimension') {
                                return {
                                  ...cleared,
                                  dimStrokeStyle: nextVal,
                                  extStrokeStyle: nextVal,
                                };
                              }
                              return cleared;
                            },
                            true
                          );
                        } catch {
                          // noop
                        }
                      };

                      const fontObjs = multiTargets.filter(
                        (o) => o.type === 'text' || o.type === 'table' || o.type === 'dimension'
                      );
                      const fontIds = fontObjs.map((o) => o.id);
                      const commonFont = resolveUniform<TextFontFamily>(
                        fontObjs.map((o) => {
                          if (o.type === 'text') {
                            const d = getDefaultRunStyle(o);
                            const p = ensureTextParagraphs(o);
                            return getSelectionStyleSummary(
                              p,
                              { start: 0, end: (o.content ?? '').length },
                              null,
                              d
                            ).fontFamily;
                          }
                          if (o.type === 'table') return normalizarTabla(o).fontFamily;
                          return o.fontFamily ?? 'mono';
                        })
                      );
                      const applyMultiFont = (fontFamily: TextFontFamily) => {
                        try {
                          props.onUpdateObjects(
                            fontIds,
                            (o) => {
                              if (o.type === 'text') {
                                const nextP = applyStyleToAllParagraphs(
                                  ensureTextParagraphs(o),
                                  { fontFamily },
                                  getDefaultRunStyle(o)
                                );
                                return syncTextObjectFromParagraphs(o, nextP);
                              }
                              if (o.type === 'table' || o.type === 'dimension') {
                                return { ...o, fontFamily };
                              }
                              return o;
                            },
                            true
                          );
                        } catch {
                          // noop
                        }
                      };

                      const sizeObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'text' ||
                          o.type === 'sticky' ||
                          o.type === 'equation' ||
                          o.type === 'dimension' ||
                          o.type === 'table'
                      );
                      const sizeIds = sizeObjs.map((o) => o.id);
                      const commonFontSize = resolveUniform<number>(
                        sizeObjs.map((o) => {
                          if (o.type === 'text') {
                            const d = getDefaultRunStyle(o);
                            const p = ensureTextParagraphs(o);
                            const s = getSelectionStyleSummary(
                              p,
                              { start: 0, end: (o.content ?? '').length },
                              null,
                              d
                            ).fontSize;
                            return s === 'mixed' ? 'mixed' : sanitizeStoredFontSize(s, d.fontSize);
                          }
                          return sanitizeStoredFontSize(o.fontSize, 12);
                        }),
                        (v) => Math.round(v * 10) / 10
                      );
                      const applyMultiFontSize = (nextSize: number) => {
                        try {
                          const clamped = clampTextFontSize(nextSize);
                          props.onUpdateObjects(
                            sizeIds,
                            (o) => {
                              if (o.type === 'text') {
                                const nextP = applyStyleToAllParagraphs(
                                  ensureTextParagraphs(o),
                                  { fontSize: clamped },
                                  getDefaultRunStyle(o)
                                );
                                return syncTextObjectFromParagraphs(o, nextP);
                              }
                              if (
                                o.type === 'sticky' ||
                                o.type === 'equation' ||
                                o.type === 'dimension' ||
                                o.type === 'table'
                              ) {
                                return { ...o, fontSize: clamped };
                              }
                              return o;
                            },
                            true
                          );
                        } catch {
                          // noop
                        }
                      };

                      // V1.11.9-11: Edición simultánea de puntas inicial/final en una sola acción de deshacer
                      const capObjs = multiTargets.filter(
                        (o) =>
                          o.type === 'line' ||
                          (o.type === 'shape' && o.shapeKind === 'polyline')
                      );
                      const capIds = capObjs.map((o) => o.id);
                      const commonStartCap = resolveUniform<LineEndpointCap>(
                        capObjs.map((o) =>
                          o.type === 'line'
                            ? resolveLineEndpointCaps(o).startCap
                            : resolvePolylineCaps(o as ShapeObject).startCap
                        )
                      );
                      const commonEndCap = resolveUniform<LineEndpointCap>(
                        capObjs.map((o) =>
                          o.type === 'line'
                            ? resolveLineEndpointCaps(o).endCap
                            : resolvePolylineCaps(o as ShapeObject).endCap
                        )
                      );
                      const applyMultiCap = (side: 'start' | 'end', cap: LineEndpointCap) => {
                        try {
                          props.onUpdateObjects(
                            capIds,
                            (o) => {
                              if (o.type === 'line') {
                                const cur = resolveLineEndpointCaps(o);
                                return {
                                  ...o,
                                  startCap: side === 'start' ? cap : cur.startCap,
                                  endCap: side === 'end' ? cap : cur.endCap,
                                };
                              }
                              if (o.type === 'shape' && o.shapeKind === 'polyline') {
                                const cur = resolvePolylineCaps(o);
                                return {
                                  ...o,
                                  startCap: side === 'start' ? cap : cur.startCap,
                                  endCap: side === 'end' ? cap : cur.endCap,
                                };
                              }
                              return o;
                            },
                            true
                          );
                        } catch {
                          // noop
                        }
                      };

                      if (
                        strokeObjs.length === 0 &&
                        fillObjs.length === 0 &&
                        fillableShapeObjs.length === 0 &&
                        textColorObjs.length === 0 &&
                        widthObjs.length === 0 &&
                        lineStyleObjs.length === 0 &&
                        fontObjs.length === 0 &&
                        sizeObjs.length === 0 &&
                        capObjs.length === 0
                      ) {
                        return null;
                      }

                      return (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                            Propiedades comunes
                          </div>

                          {strokeObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Color de trazo
                              </span>
                              <ColorSwatchPicker
                                disabled={multiDisabled}
                                value={commonStrokeColor}
                                customSwatches={props.settings.customColorSwatches}
                                onUpdateCustomSwatches={updateCustomSwatches}
                                onStartPreview={startObjectColorPreview}
                                onPreviewColor={(c) => applyMultiStrokeColor(c, false)}
                                onCommitColor={(c) => {
                                  const snap = colorPreviewSnapRef.current;
                                  colorPreviewSnapRef.current = null;
                                  if (snap && props.onPushHistorySnapshot) {
                                    props.onPushHistorySnapshot(snap);
                                    applyMultiStrokeColor(c, false);
                                  } else {
                                    applyMultiStrokeColor(c, true);
                                  }
                                }}
                                onCancelPreview={cancelObjectColorPreview}
                                title={
                                  commonStrokeColor === 'mixed'
                                    ? 'Colores mixtos — clic para unificar'
                                    : 'Color de trazo común'
                                }
                              />
                            </div>
                          )}

                          {fillObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Fondo común
                              </span>
                              <ColorSwatchPicker
                                disabled={multiDisabled}
                                allowTransparent={fillObjs.some((o) => o.type !== 'sticky')}
                                value={commonFillColor}
                                customSwatches={props.settings.customColorSwatches}
                                onUpdateCustomSwatches={updateCustomSwatches}
                                onStartPreview={startObjectColorPreview}
                                onPreviewColor={(c) => applyMultiFillColor(c, false)}
                                onCommitColor={(c) => {
                                  const snap = colorPreviewSnapRef.current;
                                  colorPreviewSnapRef.current = null;
                                  if (snap && props.onPushHistorySnapshot) {
                                    props.onPushHistorySnapshot(snap);
                                    applyMultiFillColor(c, false);
                                  } else {
                                    applyMultiFillColor(c, true);
                                  }
                                }}
                                onCancelPreview={cancelObjectColorPreview}
                                title={
                                  commonFillColor === 'mixed'
                                    ? 'Rellenos mixtos — clic para unificar'
                                    : 'Color de fondo común'
                                }
                              />
                            </div>
                          )}

                          {fillableShapeObjs.length > 0 && (
                            <div
                              className="pt-2 border-t"
                              style={{ borderColor: 'var(--ui-border)' }}
                            >
                              <FillStylePanel
                                title="Relleno y sombreado de figuras"
                                compact
                                disabled={multiDisabled}
                                isMixed={isShapeFillModeMixed}
                                config={commonShapeFillConfig}
                                layers={props.board.layers}
                                activeLayerId={
                                  fillableShapeObjs[0]?.layerId ?? props.board.activeLayerId
                                }
                                defaultInk={defaultInk}
                                customSwatches={props.settings.customColorSwatches}
                                onUpdateCustomSwatches={updateCustomSwatches}
                                onChange={(nextCfg, recordHistory = true) =>
                                  applyMultiShapeFillConfig(nextCfg, recordHistory)
                                }
                                onStartColorPreview={startObjectColorPreview}
                                onPreviewConfig={(nextCfg) =>
                                  applyMultiShapeFillConfig(nextCfg, false)
                                }
                                onCommitConfig={(nextCfg) => {
                                  const snap = colorPreviewSnapRef.current;
                                  colorPreviewSnapRef.current = null;
                                  if (snap && props.onPushHistorySnapshot) {
                                    props.onPushHistorySnapshot(snap);
                                    applyMultiShapeFillConfig(nextCfg, false);
                                  } else {
                                    applyMultiShapeFillConfig(nextCfg, true);
                                  }
                                }}
                                onCancelColorPreview={cancelObjectColorPreview}
                              />
                            </div>
                          )}

                          {textColorObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Color de texto
                              </span>
                              <ColorSwatchPicker
                                disabled={multiDisabled}
                                value={commonTextColor}
                                customSwatches={props.settings.customColorSwatches}
                                onUpdateCustomSwatches={updateCustomSwatches}
                                onStartPreview={startObjectColorPreview}
                                onPreviewColor={(c) => applyMultiTextColor(c, false)}
                                onCommitColor={(c) => {
                                  const snap = colorPreviewSnapRef.current;
                                  colorPreviewSnapRef.current = null;
                                  if (snap && props.onPushHistorySnapshot) {
                                    props.onPushHistorySnapshot(snap);
                                    applyMultiTextColor(c, false);
                                  } else {
                                    applyMultiTextColor(c, true);
                                  }
                                }}
                                onCancelPreview={cancelObjectColorPreview}
                                title={
                                  commonTextColor === 'mixed'
                                    ? 'Colores de texto mixtos — clic para unificar'
                                    : 'Color de texto común'
                                }
                              />
                            </div>
                          )}

                          {widthObjs.length > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-600 dark:text-slate-400">
                                  Grosor (px)
                                </span>
                                <input
                                  type="number"
                                  min={1}
                                  max={36}
                                  disabled={multiDisabled}
                                  value={commonWidth === 'mixed' ? '' : commonWidth}
                                  placeholder={commonWidth === 'mixed' ? 'Mixto' : undefined}
                                  onChange={(e) => {
                                    const n = Number(e.target.value);
                                    if (Number.isFinite(n)) applyMultiWidth(n, true);
                                  }}
                                  className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular text-xs disabled:opacity-50"
                                />
                              </div>
                              <input
                                type="range"
                                min={1}
                                max={24}
                                disabled={multiDisabled}
                                value={commonWidth === 'mixed' ? 3 : Math.min(24, Math.max(1, commonWidth))}
                                onPointerDown={() => {
                                  strokeWidthSnapRef.current = props.board.objects;
                                }}
                                onChange={(e) => applyMultiWidth(Number(e.target.value), false)}
                                onPointerUp={() => {
                                  const snap = strokeWidthSnapRef.current;
                                  strokeWidthSnapRef.current = null;
                                  if (snap && props.onPushHistorySnapshot) {
                                    props.onPushHistorySnapshot(snap);
                                    props.onUpdateObjects(widthIds, (o) => o, false);
                                  }
                                }}
                                className="w-full accent-blue-600 disabled:opacity-50"
                              />
                            </div>
                          )}

                          {lineStyleObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Tipo de línea
                              </span>
                              <select
                                disabled={multiDisabled}
                                value={
                                  allLineStyleByLayer
                                    ? 'by-layer'
                                    : commonLineStyle === 'mixed'
                                    ? '__mixed__'
                                    : commonLineStyle
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === '__mixed__') return;
                                  applyMultiLineStyle(val as StrokeStyle | 'by-layer');
                                }}
                                className="max-w-[148px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs disabled:opacity-50"
                              >
                                {commonLineStyle === 'mixed' && !allLineStyleByLayer && (
                                  <option value="__mixed__" disabled>
                                    Mixto
                                  </option>
                                )}
                                <option value="solid">Sólida / Continua</option>
                                <option value="dashed">Discontinua</option>
                                <option value="dotted">Punteada</option>
                                <option value="by-layer">Por capa</option>
                              </select>
                            </div>
                          )}

                          {fontObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Tipografía
                              </span>
                              <select
                                disabled={multiDisabled}
                                value={commonFont === 'mixed' ? '__mixed__' : commonFont}
                                onChange={(e) => {
                                  if (e.target.value === '__mixed__') return;
                                  applyMultiFont(e.target.value as TextFontFamily);
                                }}
                                className="max-w-[148px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs disabled:opacity-50"
                              >
                                {commonFont === 'mixed' && (
                                  <option value="__mixed__" disabled>
                                    Mixta
                                  </option>
                                )}
                                {TEXT_FONT_OPTIONS.map((f) => (
                                  <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}

                          {sizeObjs.length > 0 && (
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-slate-600 dark:text-slate-400">
                                Tamaño de letra (px)
                              </span>
                              <div className="w-20">
                                <FontSizeInput
                                  variant="inspector"
                                  min={5}
                                  max={96}
                                  value={commonFontSize}
                                  onCommit={(nextSize) => applyMultiFontSize(nextSize)}
                                  onStep={(delta) => {
                                    const base =
                                      typeof commonFontSize === 'number' ? commonFontSize : 12;
                                    applyMultiFontSize(stepFontSizeValue(base, delta));
                                  }}
                                />
                              </div>
                            </div>
                          )}

                          {capObjs.length > 0 && (
                            <>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-600 dark:text-slate-400">
                                  Punta inicial
                                </span>
                                <select
                                  disabled={multiDisabled}
                                  value={commonStartCap === 'mixed' ? '__mixed__' : commonStartCap}
                                  onChange={(e) => {
                                    if (e.target.value === '__mixed__') return;
                                    applyMultiCap('start', e.target.value as LineEndpointCap);
                                  }}
                                  className="max-w-[148px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs disabled:opacity-50"
                                >
                                  {commonStartCap === 'mixed' && (
                                    <option value="__mixed__" disabled>
                                      Mixta
                                    </option>
                                  )}
                                  {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-600 dark:text-slate-400">
                                  Punta final
                                </span>
                                <select
                                  disabled={multiDisabled}
                                  value={commonEndCap === 'mixed' ? '__mixed__' : commonEndCap}
                                  onChange={(e) => {
                                    if (e.target.value === '__mixed__') return;
                                    applyMultiCap('end', e.target.value as LineEndpointCap);
                                  }}
                                  className="max-w-[148px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs disabled:opacity-50"
                                >
                                  {commonEndCap === 'mixed' && (
                                    <option value="__mixed__" disabled>
                                      Mixta
                                    </option>
                                  )}
                                  {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Specific: Shape */}
                {single?.type === 'shape' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color de borde</span>
                      <ColorSwatchPicker
                        value={singleAppearance?.strokeColor ?? single.strokeColor}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onStartPreview={startObjectColorPreview}
                        onPreviewColor={(c) =>
                          props.onUpdateObjects(
                            [single.id],
                            (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as ShapeObject),
                              strokeColor: c,
                            }),
                            false
                          )
                        }
                        onCommitColor={(c) =>
                          commitObjectColorWithPreview([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'color') as ShapeObject),
                            strokeColor: c,
                          }))
                        }
                        onCancelPreview={cancelObjectColorPreview}
                        title="Color de borde"
                      />
                    </div>
                    {isFillableShapeObject(single) && (
                      <div
                        className="pt-2 border-t"
                        style={{ borderColor: 'var(--ui-border)' }}
                      >
                        <FillStylePanel
                          title="Relleno / Sombreado"
                          compact
                          config={resolveEffectiveShapeFillConfig(single)}
                          layers={props.board.layers}
                          activeLayerId={single.layerId}
                          defaultInk={defaultInk}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onChange={(nextCfg, recordHistory = true) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => applyFillConfigToShape(o as ShapeObject, nextCfg),
                              recordHistory
                            )
                          }
                          onStartColorPreview={startObjectColorPreview}
                          onPreviewConfig={(nextCfg) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => applyFillConfigToShape(o as ShapeObject, nextCfg),
                              false
                            )
                          }
                          onCommitConfig={(nextCfg) =>
                            commitObjectColorWithPreview([single.id], (o) =>
                              applyFillConfigToShape(o as ShapeObject, nextCfg)
                            )
                          }
                          onCancelColorPreview={cancelObjectColorPreview}
                        />
                      </div>
                    )}
                    {single.shapeKind === 'polyline' &&
                      props.onFillClosedSelection &&
                      getSelectionContextCapabilities([single]).canFillClosedSelection && (
                        <button
                          type="button"
                          onClick={props.onFillClosedSelection}
                          style={{
                            borderColor: 'var(--ui-border)',
                            backgroundColor: 'var(--ui-surface-alt)',
                            color: 'var(--ui-text)',
                          }}
                          className="w-full flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-[11px] font-medium hover:opacity-90 cursor-pointer"
                          title="Detectar si esta polilínea forma un área cerrada y aplicar relleno"
                        >
                          <PaintBucket className="w-3.5 h-3.5" style={{ color: 'var(--ui-accent)' }} />
                          <span>Rellenar contorno cerrado</span>
                        </button>
                      )}
                    <div>
                      <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                        <span>Grosor</span>
                        <span className="font-mono-tabular">
                          {singleAppearance?.strokeWidth ?? single.strokeWidth} px
                        </span>
                      </label>
                      <input
                        type="range"
                        min={0.5}
                        max={16}
                        step={0.5}
                        value={singleAppearance?.strokeWidth ?? single.strokeWidth}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'strokeWidth') as ShapeObject),
                            strokeWidth: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                      <select
                        value={singleAppearance?.strokeStyle ?? single.strokeStyle}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'strokeStyle') as ShapeObject),
                            strokeStyle: e.target.value as StrokeStyle,
                          }))
                        }
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      >
                        <option value="solid">Sólido</option>
                        <option value="dashed">Discontinuo</option>
                        <option value="dotted">Punteado</option>
                      </select>
                    </div>
                    {/* V1.11.9-11: Puntas de inicio y fin para polilíneas editadas */}
                    {single.shapeKind === 'polyline' && (() => {
                      const polyCaps = resolvePolylineCaps(single);
                      return (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-400">Punta inicial</span>
                            <select
                              value={polyCaps.startCap}
                              onChange={(e) =>
                                props.onUpdateObjects([single.id], (o) => ({
                                  ...(o as ShapeObject),
                                  startCap: e.target.value as LineEndpointCap,
                                  endCap: polyCaps.endCap,
                                }))
                              }
                              className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                            >
                              {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-400">Punta final</span>
                            <select
                              value={polyCaps.endCap}
                              onChange={(e) =>
                                props.onUpdateObjects([single.id], (o) => ({
                                  ...(o as ShapeObject),
                                  startCap: polyCaps.startCap,
                                  endCap: e.target.value as LineEndpointCap,
                                }))
                              }
                              className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                            >
                              {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      );
                    })()}
                    <div className="space-y-1.5 pt-1">
                      <span className="block text-slate-600 dark:text-slate-400">
                        Reflejar / Invertir (espejo)
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as ShapeObject),
                              flipX: !(o as ShapeObject).flipX,
                            }))
                          }
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                            single.flipX
                              ? 'theme-accent-soft border-current ring-1 ring-current/40'
                              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <FlipHorizontal2 className="w-3.5 h-3.5" />
                          <span>Horizontal</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as ShapeObject),
                              flipY: !(o as ShapeObject).flipY,
                            }))
                          }
                          className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded border text-[11px] font-medium transition-colors ${
                            single.flipY
                              ? 'theme-accent-soft border-current ring-1 ring-current/40'
                              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          <FlipVertical2 className="w-3.5 h-3.5" />
                          <span>Vertical</span>
                        </button>
                      </div>
                    </div>
                    {single.shapeKind === 'polygon' && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Número de lados</span>
                        <input
                          type="number"
                          min={3}
                          max={24}
                          value={single.polygonSides || 6}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as ShapeObject),
                              polygonSides: Math.max(3, Math.min(24, Number(e.target.value))),
                            }))
                          }
                          className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                        />
                      </div>
                    )}
                    {single.shapeKind === 'arc' && (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500">Ángulo inicio (°)</label>
                          <input
                            type="number"
                            value={single.arcStartAngle ?? 0}
                            onChange={(e) =>
                              props.onUpdateObjects([single.id], (o) => ({
                                ...(o as ShapeObject),
                                arcStartAngle: Number(e.target.value),
                              }))
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500">Ángulo fin (°)</label>
                          <input
                            type="number"
                            value={single.arcEndAngle ?? 220}
                            onChange={(e) =>
                              props.onUpdateObjects([single.id], (o) => ({
                                ...(o as ShapeObject),
                                arcEndAngle: Number(e.target.value),
                              }))
                            }
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Specific: Line */}
                {single?.type === 'line' && (() => {
                  const effectiveStyle =
                    singleAppearance?.strokeStyle ??
                    resolveEffectiveLineStrokeStyle(single.strokeStyle, single.lineKind);
                  const lineCaps = resolveLineEndpointCaps(single);
                  return (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      {/* V1.11.9-10: Tipo y Estilo sincronizados bidireccionalmente sin alterar líneas existentes */}
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Tipo</span>
                        <select
                          value={single.lineKind}
                          onChange={(e) => {
                            const nextKind = e.target.value as LineKind;
                            props.onUpdateObjects([single.id], (o) => {
                              const cur = clearObjectByLayerFlag(o, 'strokeStyle') as LineObject;
                              const synced = syncLineKindAndStrokeStyle(
                                cur.lineKind,
                                cur.strokeStyle,
                                { lineKind: nextKind }
                              );
                              const nextDefaultCaps = getDefaultCapsForLineKind(synced.lineKind);
                              return {
                                ...cur,
                                lineKind: synced.lineKind,
                                strokeStyle: synced.strokeStyle,
                                startCap: nextDefaultCaps.startCap,
                                endCap: nextDefaultCaps.endCap,
                              };
                            });
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                        >
                          <option value="line">Línea recta</option>
                          <option value="segment">Segmento acotado</option>
                          <option value="dashed-line">Línea discontinua</option>
                          <option value="arrow">Flecha simple</option>
                          <option value="double-arrow">Flecha doble</option>
                          <option value="vector">Vector dirigido</option>
                          <option value="connector">Conector curvo</option>
                          <option value="orthogonal">Conector ortogonal</option>
                        </select>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Color</span>
                        <ColorSwatchPicker
                          value={singleAppearance?.strokeColor ?? single.strokeColor}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => ({
                                ...(clearObjectByLayerFlag(o, 'color') as LineObject),
                                strokeColor: c,
                              }),
                              false
                            )
                          }
                          onCommitColor={(c) =>
                            commitObjectColorWithPreview([single.id], (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as LineObject),
                              strokeColor: c,
                            }))
                          }
                          onCancelPreview={cancelObjectColorPreview}
                          title="Color de línea"
                        />
                      </div>
                      <div>
                        <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                          <span>Grosor</span>
                          <span className="font-mono-tabular">
                            {singleAppearance?.strokeWidth ?? single.strokeWidth} px
                          </span>
                        </label>
                        <input
                          type="range"
                          min={0.5}
                          max={14}
                          step={0.5}
                          value={singleAppearance?.strokeWidth ?? single.strokeWidth}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(clearObjectByLayerFlag(o, 'strokeWidth') as LineObject),
                              strokeWidth: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                        <select
                          value={effectiveStyle}
                          onChange={(e) => {
                            const nextStyle = e.target.value as StrokeStyle;
                            props.onUpdateObjects([single.id], (o) => {
                              const cur = clearObjectByLayerFlag(o, 'strokeStyle') as LineObject;
                              const synced = syncLineKindAndStrokeStyle(
                                cur.lineKind,
                                cur.strokeStyle,
                                { strokeStyle: nextStyle }
                              );
                              return {
                                ...cur,
                                lineKind: synced.lineKind,
                                strokeStyle: synced.strokeStyle,
                              };
                            });
                          }}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                        >
                          <option value="solid">Sólido</option>
                          <option value="dashed">Discontinuo</option>
                          <option value="dotted">Punteado</option>
                        </select>
                      </div>
                      {/* V1.11.9-11: Puntas inicial y final editables en líneas y flechas */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">Punta inicial</span>
                        <select
                          value={lineCaps.startCap}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => {
                              const cur = o as LineObject;
                              const resolved = resolveLineEndpointCaps(cur);
                              return {
                                ...cur,
                                startCap: e.target.value as LineEndpointCap,
                                endCap: resolved.endCap,
                              };
                            })
                          }
                          className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        >
                          {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">Punta final</span>
                        <select
                          value={lineCaps.endCap}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => {
                              const cur = o as LineObject;
                              const resolved = resolveLineEndpointCaps(cur);
                              return {
                                ...cur,
                                startCap: resolved.startCap,
                                endCap: e.target.value as LineEndpointCap,
                              };
                            })
                          }
                          className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        >
                          {LINE_ENDPOINT_CAP_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })()}

                {/* Specific: Stroke */}
                {single?.type === 'stroke' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color de trazo</span>
                      <ColorSwatchPicker
                        value={singleAppearance?.color ?? single.color}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onStartPreview={startObjectColorPreview}
                        onPreviewColor={(c) =>
                          props.onUpdateObjects(
                            [single.id],
                            (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as StrokeObject),
                              color: c,
                            }),
                            false
                          )
                        }
                        onCommitColor={(c) =>
                          commitObjectColorWithPreview([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'color') as StrokeObject),
                            color: c,
                          }))
                        }
                        onCancelPreview={cancelObjectColorPreview}
                        title="Color de trazo"
                      />
                    </div>
                    <div>
                      <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                        <span>Grosor</span>
                        <span className="font-mono-tabular">
                          {singleAppearance?.strokeWidth ?? single.strokeWidth} px
                        </span>
                      </label>
                      <input
                        type="range"
                        min={0.5}
                        max={36}
                        step={0.5}
                        value={singleAppearance?.strokeWidth ?? single.strokeWidth}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'strokeWidth') as StrokeObject),
                            strokeWidth: Number(e.target.value),
                          }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                      <select
                        value={singleAppearance?.strokeStyle ?? single.strokeStyle}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'strokeStyle') as StrokeObject),
                            strokeStyle: e.target.value as StrokeStyle,
                          }))
                        }
                        className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                      >
                        <option value="solid">Sólido</option>
                        <option value="dashed">Discontinuo</option>
                        <option value="dotted">Punteado</option>
                      </select>
                    </div>
                  </div>
                )}

                {/* Specific: Text */}
                {single?.type === 'text' && (() => {
                  const isEditingThisText = props.editingTextId === single.id;
                  const textDefaults = getDefaultRunStyle(single);
                  const textParagraphs = normalizarContenidoTexto(
                    Array.isArray(single.paragraphs) && single.paragraphs.length > 0
                      ? single.paragraphs
                      : single.content,
                    textDefaults,
                    single.align || 'left',
                    single.listStyle || 'none'
                  );
                  const safeContent =
                    typeof single.content === 'string'
                      ? single.content
                      : paragraphsToPlainText(textParagraphs);
                  const textSummary: SelectionStyleSummary =
                    isEditingThisText && props.richTextSummary
                      ? props.richTextSummary
                      : getSelectionStyleSummary(
                          textParagraphs,
                          { start: 0, end: safeContent.length },
                          null,
                          textDefaults
                        );
                  const safeFontValue =
                    textSummary.fontFamily === 'mixed'
                      ? '__mixed__'
                      : textSummary.fontFamily || textDefaults.fontFamily || 'sans';
                  const safeFontSizeValue: number | 'mixed' =
                    textSummary.fontSize === 'mixed'
                      ? 'mixed'
                      : sanitizeStoredFontSize(
                          typeof textSummary.fontSize === 'number' &&
                            Number.isFinite(textSummary.fontSize)
                            ? textSummary.fontSize
                            : textDefaults.fontSize
                        );
                  const safeColorDisplay =
                    textSummary.color === 'mixed'
                      ? 'conic-gradient(#ef4444, #eab308, #22c55e, #3b82f6, #ef4444)'
                      : textSummary.color || textDefaults.color || '#0f172a';
                  const safeColorInputValue =
                    textSummary.color === 'mixed'
                      ? textDefaults.color || '#0f172a'
                      : textSummary.color || textDefaults.color || '#0f172a';

                  // Aplica formato sobre la selección activa si se edita en lienzo, o sobre todo el texto si está seleccionado como objeto
                  const applyTextInline = (
                    patch: Parameters<typeof applyStyleToAllParagraphs>[1],
                    restoreFocus = false,
                    recordHistory = true
                  ) => {
                    if (isEditingThisText && props.activeRichTextEditorRef?.current) {
                      props.activeRichTextEditorRef.current.applyStyle(patch, {
                        restoreFocus,
                        recordHistory,
                      });
                      return;
                    }
                    props.onUpdateObjects(
                      [single.id],
                      (o) => {
                        const t = (patch.color !== undefined
                          ? clearObjectByLayerFlag(o, 'color')
                          : o) as TextObject;
                        const nextP = applyStyleToAllParagraphs(
                          ensureTextParagraphs(t),
                          patch,
                          getDefaultRunStyle(t)
                        );
                        return syncTextObjectFromParagraphs(t, nextP);
                      },
                      recordHistory
                    );
                  };

                  const applyTextAlign = (al: TextAlign, restoreFocus = false) => {
                    if (isEditingThisText && props.activeRichTextEditorRef?.current) {
                      props.activeRichTextEditorRef.current.applyAlign(al, {
                        restoreFocus,
                      });
                      return;
                    }
                    props.onUpdateObjects([single.id], (o) => {
                      const t = o as TextObject;
                      const nextP = applyAlignToAllParagraphs(
                        ensureTextParagraphs(t),
                        al,
                        getDefaultRunStyle(t)
                      );
                      return syncTextObjectFromParagraphs(t, nextP);
                    });
                  };

                  const applyTextListStyle = (
                    target: 'toggle-bullet' | 'toggle-numbered',
                    restoreFocus = false
                  ) => {
                    if (isEditingThisText && props.activeRichTextEditorRef?.current) {
                      props.activeRichTextEditorRef.current.applyListStyle(target, {
                        restoreFocus,
                      });
                      return;
                    }
                    const targetKind = target === 'toggle-bullet' ? 'bullet' : 'numbered';
                    props.onUpdateObjects([single.id], (o) => {
                      const t = o as TextObject;
                      const paras = ensureTextParagraphs(t);
                      const allMatch =
                        paras.length > 0 &&
                        paras.every((p) => (p.listStyle || 'none') === targetKind);
                      const nextP = applyListStyleToAllParagraphs(
                        paras,
                        allMatch ? 'none' : targetKind,
                        getDefaultRunStyle(t)
                      );
                      return syncTextObjectFromParagraphs(t, nextP);
                    });
                  };

                  const styleBtnCls = (val: boolean | 'mixed') => {
                    if (val === true) return 'bg-blue-600 text-white border-blue-600';
                    if (val === 'mixed') {
                      return 'bg-slate-200 dark:bg-slate-700 border-dashed border-slate-400 dark:border-slate-500 text-slate-700 dark:text-slate-100';
                    }
                    return 'border-slate-300 dark:border-slate-700';
                  };

                  return (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                            Contenido
                          </label>
                          <button
                            type="button"
                            onClick={() => props.onStartEditingText(single.id)}
                            className="text-[11px] font-medium text-blue-600 hover:underline"
                          >
                            {isEditingThisText ? 'Editando en lienzo' : 'Editar en lienzo'}
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={safeContent}
                          disabled={isEditingThisText}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => {
                              const t = o as TextObject;
                              const nextParagraphs = createParagraphsFromPlainText(
                                e.target.value,
                                getDefaultRunStyle(t),
                                t.align
                              );
                              return syncTextObjectFromParagraphs(t, nextParagraphs);
                            })
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 text-xs disabled:opacity-60"
                          placeholder="Escribe el texto..."
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Tipografía
                          </label>
                          <select
                            value={safeFontValue}
                            onChange={(e) => {
                              if (e.target.value === '__mixed__') return;
                              applyTextInline(
                                {
                                  fontFamily: e.target.value as TextObject['fontFamily'],
                                },
                                false
                              );
                            }}
                            className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                          >
                            {textSummary.fontFamily === 'mixed' && (
                              <option value="__mixed__" disabled>
                                Mixta
                              </option>
                            )}
                            {TEXT_FONT_OPTIONS.map((f) => (
                              <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">
                            Tamaño (px)
                          </label>
                          <FontSizeInput
                            variant="inspector"
                            value={safeFontSizeValue}
                            onCommit={(nextSize) =>
                              applyTextInline({ fontSize: nextSize }, isEditingThisText)
                            }
                            onStep={(delta) => {
                              if (isEditingThisText && props.activeRichTextEditorRef?.current) {
                                props.activeRichTextEditorRef.current.stepFontSize(delta, {
                                  restoreFocus: true,
                                });
                                return;
                              }
                              const base =
                                typeof safeFontSizeValue === 'number'
                                  ? safeFontSizeValue
                                  : textDefaults.fontSize;
                              applyTextInline(
                                { fontSize: stepFontSizeValue(base, delta) },
                                false
                              );
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              applyTextInline(
                                { bold: textSummary.bold === true ? false : true },
                                isEditingThisText
                              )
                            }
                            className={`p-1.5 rounded border ${styleBtnCls(textSummary.bold)}`}
                            title={
                              textSummary.bold === 'mixed'
                                ? 'Negrita mixta — clic para unificar (Ctrl+B)'
                                : 'Negrita (Ctrl+B)'
                            }
                          >
                            <Bold className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              applyTextInline(
                                { italic: textSummary.italic === true ? false : true },
                                isEditingThisText
                              )
                            }
                            className={`p-1.5 rounded border ${styleBtnCls(textSummary.italic)}`}
                            title={
                              textSummary.italic === 'mixed'
                                ? 'Cursiva mixta — clic para unificar (Ctrl+I)'
                                : 'Cursiva (Ctrl+I)'
                            }
                          >
                            <Italic className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              applyTextInline(
                                {
                                  underline: textSummary.underline === true ? false : true,
                                },
                                isEditingThisText
                              )
                            }
                            className={`p-1.5 rounded border ${styleBtnCls(
                              textSummary.underline
                            )}`}
                            title={
                              textSummary.underline === 'mixed'
                                ? 'Subrayado mixto — clic para unificar (Ctrl+U)'
                                : 'Subrayado (Ctrl+U)'
                            }
                          >
                            <Underline className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => applyTextListStyle('toggle-bullet', isEditingThisText)}
                            className={`p-1.5 rounded border ${styleBtnCls(
                              textSummary.listStyle === 'bullet'
                                ? true
                                : textSummary.listStyle === 'mixed'
                                ? 'mixed'
                                : false
                            )}`}
                            title={
                              textSummary.listStyle === 'mixed'
                                ? 'Viñetas mixtas — clic para aplicar'
                                : 'Viñetas'
                            }
                          >
                            <List className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => applyTextListStyle('toggle-numbered', isEditingThisText)}
                            className={`p-1.5 rounded border ${styleBtnCls(
                              textSummary.listStyle === 'numbered'
                                ? true
                                : textSummary.listStyle === 'mixed'
                                ? 'mixed'
                                : false
                            )}`}
                            title={
                              textSummary.listStyle === 'mixed'
                                ? 'Lista numerada mixta — clic para aplicar'
                                : 'Lista numerada'
                            }
                          >
                            <ListOrdered className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Alineación</span>
                        <div className="flex items-center gap-1">
                          {(
                            [
                              ['left', 'Izquierda', AlignLeft],
                              ['center', 'Centrar', AlignCenter],
                              ['right', 'Derecha', AlignRight],
                              ['justify', 'Justificar (Ctrl+J)', AlignJustify],
                            ] as const
                          ).map(([al, label, Icon]) => (
                            <button
                              key={al}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => applyTextAlign(al, isEditingThisText)}
                              title={label}
                              className={`p-1.5 rounded border ${
                                textSummary.align === al
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'border-slate-300 dark:border-slate-700'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Modo de ancho: automático ('auto') frente a fijo ('fixed') */}
                      <label className="flex items-center justify-between cursor-pointer">
                        <span className="text-slate-600 dark:text-slate-400">
                          Ancho automático
                        </span>
                        <input
                          type="checkbox"
                          checked={resolveTextWidthMode(single) === 'auto'}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            props.onUpdateObjects([single.id], (o) => {
                              const prev = o as TextObject;
                              return {
                                ...prev,
                                widthMode: checked ? 'auto' : 'fixed',
                                autoWidth: checked,
                                width: Math.max(64, prev.width || 240),
                              };
                            });
                          }}
                          className="accent-blue-600 rounded"
                        />
                      </label>

                      {/* Idioma del corrector ortográfico por cuadro de texto */}
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">
                          Idioma (ortografía)
                        </span>
                        <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden">
                          {(
                            [
                              ['es', 'ES', 'Español (general)'],
                              ['es-MX', 'MX', 'Español (México)'],
                              ['en-US', 'EN', 'Inglés (EE. UU.)'],
                            ] as const
                          ).map(([langCode, shortLabel, titleLabel]) => {
                            const activeLang: SpellcheckLanguage =
                              single.lang === 'en-US' ||
                              single.lang === 'es-MX' ||
                              single.lang === 'es'
                                ? single.lang
                                : props.settings.spellcheckDefaultLang;
                            const isActive = activeLang === langCode;
                            return (
                              <button
                                key={langCode}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setRememberedTextLang(langCode);
                                  props.onUpdateObjects([single.id], (o) => ({
                                    ...(o as TextObject),
                                    lang: langCode,
                                  }));
                                }}
                                title={`Idioma de corrector: ${titleLabel}`}
                                className={`px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                  isActive
                                    ? 'bg-blue-600 text-white'
                                    : 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                {shortLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">
                          Color de texto
                        </span>
                        <ColorSwatchPicker
                          value={
                            singleAppearance?.inheritsColor
                              ? singleAppearance.color
                              : textSummary.color === 'mixed'
                              ? 'mixed'
                              : safeColorInputValue
                          }
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) => applyTextInline({ color: c }, false, false)}
                          onCommitColor={(c) => {
                            const snap = colorPreviewSnapRef.current;
                            colorPreviewSnapRef.current = null;
                            if (snap && props.onPushHistorySnapshot) {
                              props.onPushHistorySnapshot(snap);
                              applyTextInline({ color: c }, false, false);
                            } else {
                              applyTextInline({ color: c }, false, true);
                            }
                          }}
                          onCancelPreview={cancelObjectColorPreview}
                          title={
                            textSummary.color === 'mixed'
                              ? 'Colores mixtos — clic para unificar'
                              : 'Color de texto'
                          }
                        />
                      </div>
                    </div>
                  );
                })()}

                {/* Specific: Table */}
                {single?.type === 'table' && (() => {
                  const safeTable = normalizarTabla(single);
                  const activeLang: SpellcheckLanguage =
                    safeTable.lang === 'en-US' ||
                    safeTable.lang === 'es-MX' ||
                    safeTable.lang === 'es'
                      ? safeTable.lang
                      : props.settings.spellcheckDefaultLang;
                  const validSelectedCells = (props.selectedTableCells || []).filter(
                    (pt) => pt.r >= 0 && pt.r < safeTable.rows && pt.c >= 0 && pt.c < safeTable.cols
                  );
                  const allTableCells: TableCellCoord[] = [];
                  for (let r = 0; r < safeTable.rows; r++) {
                    for (let c = 0; c < safeTable.cols; c++) {
                      allTableCells.push({ r, c });
                    }
                  }
                  const borderTargets =
                    validSelectedCells.length > 0 ? validSelectedCells : allTableCells;
                  const batchSummary =
                    validSelectedCells.length > 0
                      ? getTableCellsBatchSummary(safeTable, validSelectedCells)
                      : null;
                  const isEditingSingleCell = Boolean(
                    validSelectedCells.length === 1 &&
                      props.editingTableCell &&
                      props.editingTableCell.objectId === single.id &&
                      props.editingTableCell.r === validSelectedCells[0].r &&
                      props.editingTableCell.c === validSelectedCells[0].c &&
                      props.activeRichTextEditorRef?.current
                  );
                  const liveSummary =
                    isEditingSingleCell && props.richTextSummary ? props.richTextSummary : null;
                  const displayCellFont =
                    liveSummary?.fontFamily ?? batchSummary?.fontFamily ?? safeTable.fontFamily;
                  const displayCellSize =
                    liveSummary?.fontSize ?? batchSummary?.fontSize ?? safeTable.fontSize;
                  const displayCellBold = liveSummary?.bold ?? batchSummary?.bold ?? false;
                  const displayCellItalic = liveSummary?.italic ?? batchSummary?.italic ?? false;
                  const displayCellUnderline =
                    liveSummary?.underline ?? batchSummary?.underline ?? false;
                  const displayCellAlign = liveSummary?.align ?? batchSummary?.align ?? 'left';
                  const displayCellListStyle =
                    liveSummary?.listStyle ?? batchSummary?.listStyle ?? 'none';
                  const displayCellColor =
                    liveSummary?.color ?? batchSummary?.color ?? safeTable.color;

                  const applyBatchCellStyle = (
                    patch: Partial<{
                      fontFamily: TextFontFamily;
                      fontSize: number;
                      bold: boolean;
                      italic: boolean;
                      underline: boolean;
                      color: string;
                    }>,
                    recordHistory = true
                  ) => {
                    if (isEditingSingleCell && props.activeRichTextEditorRef?.current) {
                      props.activeRichTextEditorRef.current.applyStyle(patch, {
                        restoreFocus: true,
                        recordHistory,
                      });
                      return;
                    }
                    if (validSelectedCells.length === 0) return;
                    props.onUpdateObjects(
                      [single.id],
                      (o) =>
                        applyFormattingToTableCells(
                          normalizarTabla(o as TableObject),
                          validSelectedCells,
                          { stylePatch: patch }
                        ),
                      recordHistory
                    );
                  };

                  const stepBatchCellFontSize = (delta: number) => {
                    if (isEditingSingleCell && props.activeRichTextEditorRef?.current) {
                      props.activeRichTextEditorRef.current.stepFontSize(delta, {
                        restoreFocus: true,
                      });
                      return;
                    }
                    if (validSelectedCells.length === 0) return;
                    props.onUpdateObjects(
                      [single.id],
                      (o) =>
                        applyFormattingToTableCells(
                          normalizarTabla(o as TableObject),
                          validSelectedCells,
                          { stepFontSizeDelta: delta }
                        ),
                      true
                    );
                  };

                  const toggleBtnCls = (val: boolean | 'mixed') => {
                    if (val === true) return 'theme-accent-btn border-transparent';
                    if (val === 'mixed') return 'theme-accent-soft border-current';
                    return 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10';
                  };

                  const BORDER_PRESETS: Array<
                    | { kind: 'divider'; id: string }
                    | { kind: 'preset'; id: TableBorderPresetId; label: string }
                  > = [
                    { kind: 'preset', id: 'bottom', label: 'Borde inferior' },
                    { kind: 'preset', id: 'top', label: 'Borde superior' },
                    { kind: 'preset', id: 'left', label: 'Borde izquierdo' },
                    { kind: 'preset', id: 'right', label: 'Borde derecho' },
                    { kind: 'divider', id: 'div1' },
                    { kind: 'preset', id: 'none', label: 'Sin borde' },
                    { kind: 'preset', id: 'all', label: 'Todos los bordes' },
                    { kind: 'preset', id: 'outer', label: 'Bordes externos' },
                    { kind: 'preset', id: 'outer-thick', label: 'Borde exterior grueso' },
                    { kind: 'divider', id: 'div2' },
                    { kind: 'preset', id: 'bottom-thick', label: 'Borde inferior grueso' },
                    { kind: 'preset', id: 'top-bottom', label: 'Borde superior e inferior' },
                    {
                      kind: 'preset',
                      id: 'top-bottom-thick',
                      label: 'Borde superior e inferior grueso',
                    },
                  ];

                  const renderPresetMiniIcon = (presetId: TableBorderPresetId) => {
                    const top =
                      presetId === 'top' ||
                      presetId === 'all' ||
                      presetId === 'outer' ||
                      presetId === 'outer-thick' ||
                      presetId === 'top-bottom' ||
                      presetId === 'top-bottom-thick';
                    const bottom =
                      presetId === 'bottom' ||
                      presetId === 'bottom-thick' ||
                      presetId === 'all' ||
                      presetId === 'outer' ||
                      presetId === 'outer-thick' ||
                      presetId === 'top-bottom' ||
                      presetId === 'top-bottom-thick';
                    const left =
                      presetId === 'left' ||
                      presetId === 'all' ||
                      presetId === 'outer' ||
                      presetId === 'outer-thick';
                    const right =
                      presetId === 'right' ||
                      presetId === 'all' ||
                      presetId === 'outer' ||
                      presetId === 'outer-thick';
                    const inner = presetId === 'all';
                    const thickOuter = presetId === 'outer-thick';
                    const thickBottom =
                      presetId === 'bottom-thick' || presetId === 'top-bottom-thick';
                    return (
                      <svg width="16" height="16" viewBox="0 0 16 16" className="shrink-0">
                        <rect
                          x="2"
                          y="2"
                          width="12"
                          height="12"
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.25"
                          strokeWidth="0.75"
                          strokeDasharray="1.5 1.5"
                        />
                        <line
                          x1="8"
                          y1="2"
                          x2="8"
                          y2="14"
                          stroke="currentColor"
                          strokeOpacity={inner ? 0.95 : 0.25}
                          strokeWidth={inner ? 1.1 : 0.75}
                          strokeDasharray={inner ? undefined : '1.5 1.5'}
                        />
                        <line
                          x1="2"
                          y1="8"
                          x2="14"
                          y2="8"
                          stroke="currentColor"
                          strokeOpacity={inner ? 0.95 : 0.25}
                          strokeWidth={inner ? 1.1 : 0.75}
                          strokeDasharray={inner ? undefined : '1.5 1.5'}
                        />
                        {top && (
                          <line
                            x1="2"
                            y1="2"
                            x2="14"
                            y2="2"
                            stroke="currentColor"
                            strokeWidth={thickOuter ? 2.2 : 1.3}
                          />
                        )}
                        {bottom && (
                          <line
                            x1="2"
                            y1="14"
                            x2="14"
                            y2="14"
                            stroke="currentColor"
                            strokeWidth={thickOuter || thickBottom ? 2.2 : 1.3}
                          />
                        )}
                        {left && (
                          <line
                            x1="2"
                            y1="2"
                            x2="2"
                            y2="14"
                            stroke="currentColor"
                            strokeWidth={thickOuter ? 2.2 : 1.3}
                          />
                        )}
                        {right && (
                          <line
                            x1="14"
                            y1="2"
                            x2="14"
                            y2="14"
                            stroke="currentColor"
                            strokeWidth={thickOuter ? 2.2 : 1.3}
                          />
                        )}
                      </svg>
                    );
                  };

                  return (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      {/* V1.11.10-5 / V1.11.10-8 / V1.11.10-10: Formato en lote, relleno y bordes sobre celdas seleccionadas */}
                      {batchSummary && (
                        <div className="rounded-lg border theme-border theme-surface-alt p-2.5 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold">
                              Celdas seleccionadas ({validSelectedCells.length})
                            </span>
                            <span className="text-[10px] opacity-65">
                              {validSelectedCells.length === 1
                                ? `F${validSelectedCells[0].r + 1}·C${validSelectedCells[0].c + 1}`
                                : 'Lote'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Tipografía</span>
                            <select
                              value={
                                displayCellFont === 'mixed' ? '__mixed__' : displayCellFont
                              }
                              onChange={(e) => {
                                if (e.target.value === '__mixed__') return;
                                applyBatchCellStyle(
                                  { fontFamily: e.target.value as TextFontFamily },
                                  true
                                );
                              }}
                              className="rounded border theme-border theme-surface px-2 py-1 text-xs max-w-[140px]"
                            >
                              {displayCellFont === 'mixed' && (
                                <option value="__mixed__" disabled>
                                  Mixta
                                </option>
                              )}
                              {TEXT_FONT_OPTIONS.map((f) => (
                                <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
                                  {f.label}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Tamaño (px)</span>
                            <div className="flex items-center gap-1 border theme-border rounded theme-surface px-1 py-0.5">
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => stepBatchCellFontSize(-2)}
                                className="px-1.5 py-0.5 text-[11px] rounded hover:bg-black/5 dark:hover:bg-white/10"
                                title="Reducir tamaño"
                              >
                                A-
                              </button>
                              <FontSizeInput
                                variant="inspector"
                                min={5}
                                max={96}
                                value={
                                  displayCellSize === 'mixed'
                                    ? 'mixed'
                                    : sanitizeStoredFontSize(displayCellSize, 12)
                                }
                                onCommit={(nextSize) =>
                                  applyBatchCellStyle({ fontSize: nextSize }, true)
                                }
                                onStep={(delta) => stepBatchCellFontSize(delta)}
                                ariaLabel="Tamaño de fuente en celdas"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => stepBatchCellFontSize(2)}
                                className="px-1.5 py-0.5 text-[11px] rounded hover:bg-black/5 dark:hover:bg-white/10"
                                title="Aumentar tamaño"
                              >
                                A+
                              </button>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  applyBatchCellStyle(
                                    { bold: displayCellBold === true ? false : true },
                                    true
                                  )
                                }
                                className={`p-1.5 rounded border ${toggleBtnCls(displayCellBold)}`}
                                title="Negrita"
                              >
                                <Bold className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  applyBatchCellStyle(
                                    { italic: displayCellItalic === true ? false : true },
                                    true
                                  )
                                }
                                className={`p-1.5 rounded border ${toggleBtnCls(displayCellItalic)}`}
                                title="Cursiva"
                              >
                                <Italic className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  applyBatchCellStyle(
                                    { underline: displayCellUnderline === true ? false : true },
                                    true
                                  )
                                }
                                className={`p-1.5 rounded border ${toggleBtnCls(
                                  displayCellUnderline
                                )}`}
                                title="Subrayado"
                              >
                                <Underline className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <ColorSwatchPicker
                              compact
                              value={
                                displayCellColor === 'mixed'
                                  ? 'mixed'
                                  : displayCellColor || '#0f172a'
                              }
                              customSwatches={props.settings.customColorSwatches}
                              onUpdateCustomSwatches={updateCustomSwatches}
                              onStartPreview={startObjectColorPreview}
                              onPreviewColor={(c) => {
                                if (isEditingSingleCell && props.activeRichTextEditorRef?.current) {
                                  props.activeRichTextEditorRef.current.applyStyle(
                                    { color: c },
                                    { restoreFocus: false, recordHistory: false }
                                  );
                                } else {
                                  applyBatchCellStyle({ color: c }, false);
                                }
                              }}
                              onCommitColor={(c) => {
                                if (isEditingSingleCell && props.activeRichTextEditorRef?.current) {
                                  colorPreviewSnapRef.current = null;
                                  props.activeRichTextEditorRef.current.applyStyle(
                                    { color: c },
                                    { restoreFocus: true, recordHistory: true }
                                  );
                                } else {
                                  commitObjectColorWithPreview([single.id], (o) =>
                                    applyFormattingToTableCells(
                                      normalizarTabla(o as TableObject),
                                      validSelectedCells,
                                      { stylePatch: { color: c } }
                                    )
                                  );
                                }
                              }}
                              onCancelPreview={cancelObjectColorPreview}
                              title="Color de texto de celda"
                            />
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Alineación</span>
                            <div className="flex items-center gap-1">
                              {(
                                [
                                  ['left', AlignLeft, 'Izquierda'],
                                  ['center', AlignCenter, 'Centrar'],
                                  ['right', AlignRight, 'Derecha'],
                                  ['justify', AlignJustify, 'Justificar'],
                                ] as const
                              ).map(([al, Icon, tip]) => (
                                <button
                                  key={al}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    if (
                                      isEditingSingleCell &&
                                      props.activeRichTextEditorRef?.current
                                    ) {
                                      props.activeRichTextEditorRef.current.applyAlign(al, {
                                        restoreFocus: true,
                                      });
                                    } else {
                                      props.onUpdateObjects(
                                        [single.id],
                                        (o) =>
                                          applyFormattingToTableCells(
                                            normalizarTabla(o as TableObject),
                                            validSelectedCells,
                                            { align: al }
                                          ),
                                        true
                                      );
                                    }
                                  }}
                                  className={`p-1 rounded border ${
                                    displayCellAlign === al
                                      ? 'theme-accent-btn border-transparent'
                                      : 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10'
                                  }`}
                                  title={tip}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Listas</span>
                            <div className="flex items-center gap-1">
                              {(
                                [
                                  ['bullet', 'toggle-bullet', List, 'Lista con viñetas'],
                                  ['numbered', 'toggle-numbered', ListOrdered, 'Lista numerada'],
                                ] as const
                              ).map(([mode, toggleMode, Icon, tip]) => (
                                <button
                                  key={mode}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    if (
                                      isEditingSingleCell &&
                                      props.activeRichTextEditorRef?.current
                                    ) {
                                      props.activeRichTextEditorRef.current.applyListStyle(
                                        toggleMode,
                                        { restoreFocus: true }
                                      );
                                    } else {
                                      const nextListStyle =
                                        displayCellListStyle === mode ? 'none' : mode;
                                      props.onUpdateObjects(
                                        [single.id],
                                        (o) =>
                                          applyFormattingToTableCells(
                                            normalizarTabla(o as TableObject),
                                            validSelectedCells,
                                            { listStyle: nextListStyle }
                                          ),
                                        true
                                      );
                                    }
                                  }}
                                  className={`p-1 rounded border ${toggleBtnCls(
                                    displayCellListStyle === mode
                                      ? true
                                      : displayCellListStyle === 'mixed'
                                      ? 'mixed'
                                      : false
                                  )}`}
                                  title={tip}
                                >
                                  <Icon className="w-3.5 h-3.5" />
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Vertical</span>
                            <div className="flex items-center gap-1">
                              {(
                                [
                                  ['top', 'Alinear arriba'],
                                  ['middle', 'Centrar verticalmente'],
                                  ['bottom', 'Alinear abajo'],
                                ] as Array<[TableVerticalAlign, string]>
                              ).map(([va, tip]) => (
                                <button
                                  key={va}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    props.onUpdateObjects(
                                      [single.id],
                                      (o) =>
                                        applyFormattingToTableCells(
                                          normalizarTabla(o as TableObject),
                                          validSelectedCells,
                                          { verticalAlign: va }
                                        ),
                                      true
                                    )
                                  }
                                  className={`p-1 rounded border ${
                                    batchSummary.verticalAlign === va
                                      ? 'theme-accent-btn border-transparent'
                                      : 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10'
                                  }`}
                                  title={tip}
                                >
                                  <svg width="14" height="14" viewBox="0 0 14 14">
                                    <line
                                      x1="2"
                                      y1={va === 'top' ? 3 : va === 'middle' ? 6 : 9}
                                      x2="12"
                                      y2={va === 'top' ? 3 : va === 'middle' ? 6 : 9}
                                      stroke="currentColor"
                                      strokeWidth="1.4"
                                    />
                                    <line
                                      x1="3.5"
                                      y1={va === 'top' ? 6 : va === 'middle' ? 9 : 11.5}
                                      x2="10.5"
                                      y2={va === 'top' ? 6 : va === 'middle' ? 9 : 11.5}
                                      stroke="currentColor"
                                      strokeWidth="1.4"
                                    />
                                  </svg>
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="opacity-75 text-[11px]">Relleno de celda</span>
                            <div className="flex items-center gap-1.5">
                              {batchSummary.backgroundColor &&
                                batchSummary.backgroundColor !== 'auto' && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    props.onUpdateObjects([single.id], (o) =>
                                      applyFormattingToTableCells(
                                        normalizarTabla(o as TableObject),
                                        validSelectedCells,
                                        { backgroundColor: 'auto' }
                                      )
                                    )
                                  }
                                  className="text-[10px] text-blue-600 hover:underline"
                                >
                                  Auto
                                </button>
                              )}
                              <ColorSwatchPicker
                                compact
                                allowAuto
                                autoLabel="Auto"
                                allowTransparent
                                value={
                                  batchSummary.backgroundColor === 'mixed'
                                    ? 'mixed'
                                    : batchSummary.backgroundColor || 'auto'
                                }
                                customSwatches={props.settings.customColorSwatches}
                                onUpdateCustomSwatches={updateCustomSwatches}
                                onStartPreview={startObjectColorPreview}
                                onPreviewColor={(c) =>
                                  props.onUpdateObjects(
                                    [single.id],
                                    (o) =>
                                      applyFormattingToTableCells(
                                        normalizarTabla(o as TableObject),
                                        validSelectedCells,
                                        { backgroundColor: c === 'auto' ? 'auto' : c }
                                      ),
                                    false
                                  )
                                }
                                onCommitColor={(c) =>
                                  commitObjectColorWithPreview([single.id], (o) =>
                                    applyFormattingToTableCells(
                                      normalizarTabla(o as TableObject),
                                      validSelectedCells,
                                      { backgroundColor: c === 'auto' ? 'auto' : c }
                                    )
                                  )
                                }
                                onCancelPreview={cancelObjectColorPreview}
                                title="Color de relleno para celdas seleccionadas"
                              />
                            </div>
                          </div>
                        </div>
                      )}

                      {/* V1.11.10-10: Menú desplegable de bordes adaptado al estilo visual de Ábaco */}
                      <div className="relative">
                        <div className="flex items-center justify-between gap-2">
                          <span className="opacity-75 text-[11px]">Bordes</span>
                          <button
                            type="button"
                            onClick={() => setBorderMenuOpen((v) => !v)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10 text-[11px] font-medium"
                          >
                            {renderPresetMiniIcon('all')}
                            <span>Bordes</span>
                            <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                          </button>
                        </div>

                        {borderMenuOpen && (
                          <div className="mt-1.5 rounded-lg border theme-border theme-surface shadow-xl p-2 space-y-1.5 z-30">
                            <div className="text-[10px] font-semibold uppercase tracking-wider opacity-60 px-1">
                              Aplicar a{' '}
                              {validSelectedCells.length > 0
                                ? `${validSelectedCells.length} celda(s)`
                                : 'toda la tabla'}
                            </div>
                            <div className="space-y-0.5 max-h-60 overflow-y-auto pr-0.5">
                              {BORDER_PRESETS.map((item) =>
                                item.kind === 'divider' ? (
                                  <div
                                    key={item.id}
                                    className="my-1 border-t theme-border opacity-60"
                                  />
                                ) : (
                                  <button
                                    key={item.id}
                                    type="button"
                                    onClick={() => {
                                      props.onUpdateObjects(
                                        [single.id],
                                        (o) =>
                                          applyTableBorderPreset(
                                            normalizarTabla(o as TableObject),
                                            borderTargets,
                                            item.id,
                                            {
                                              color:
                                                borderLineColor === 'auto'
                                                  ? undefined
                                                  : borderLineColor,
                                              style: borderLineStyle,
                                              width: borderLineWidth,
                                            }
                                          ),
                                        true
                                      );
                                      setBorderMenuOpen(false);
                                    }}
                                    className="w-full flex items-center gap-2 px-2 py-1 rounded text-left text-[11px] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                                  >
                                    {renderPresetMiniIcon(item.id)}
                                    <span className="truncate">{item.label}</span>
                                  </button>
                                )
                              )}
                            </div>

                            <div className="pt-1.5 border-t theme-border space-y-1.5">
                              <div className="flex items-center justify-between gap-2 px-1">
                                <span className="text-[10px] opacity-75">Color de línea</span>
                                <ColorSwatchPicker
                                  compact
                                  allowAuto
                                  autoLabel="Auto"
                                  value={borderLineColor}
                                  customSwatches={props.settings.customColorSwatches}
                                  onUpdateCustomSwatches={updateCustomSwatches}
                                  onStartPreview={startObjectColorPreview}
                                  onPreviewColor={(c) => {
                                    setBorderLineColor(c);
                                    props.onUpdateObjects(
                                      [single.id],
                                      (o) =>
                                        updateSelectedTableBordersAppearance(
                                          normalizarTabla(o as TableObject),
                                          borderTargets,
                                          { color: c === 'auto' ? undefined : c }
                                        ),
                                      false
                                    );
                                  }}
                                  onCommitColor={(c) => {
                                    setBorderLineColor(c);
                                    commitObjectColorWithPreview([single.id], (o) =>
                                      updateSelectedTableBordersAppearance(
                                        normalizarTabla(o as TableObject),
                                        borderTargets,
                                        { color: c === 'auto' ? undefined : c }
                                      )
                                    );
                                  }}
                                  onCancelPreview={cancelObjectColorPreview}
                                  title="Color de línea de borde"
                                />
                              </div>

                              <div className="flex items-center justify-between gap-2 px-1">
                                <span className="text-[10px] opacity-75">Estilo</span>
                                <div className="inline-flex rounded border theme-border overflow-hidden">
                                  {(
                                    [
                                      ['solid', 'Sólida'],
                                      ['dashed', 'Guiones'],
                                      ['dotted', 'Puntos'],
                                    ] as Array<['solid' | 'dashed' | 'dotted', string]>
                                  ).map(([st, lbl]) => (
                                    <button
                                      key={st}
                                      type="button"
                                      onClick={() => {
                                        setBorderLineStyle(st);
                                        props.onUpdateObjects(
                                          [single.id],
                                          (o) =>
                                            updateSelectedTableBordersAppearance(
                                              normalizarTabla(o as TableObject),
                                              borderTargets,
                                              { style: st }
                                            ),
                                          true
                                        );
                                      }}
                                      className={`px-1.5 py-0.5 text-[10px] font-medium ${
                                        borderLineStyle === st
                                          ? 'theme-accent-btn'
                                          : 'theme-surface hover:bg-black/5 dark:hover:bg-white/10'
                                      }`}
                                    >
                                      {lbl}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="flex items-center justify-between gap-2 px-1">
                                <span className="text-[10px] opacity-75">Grosor</span>
                                <div className="inline-flex rounded border theme-border overflow-hidden">
                                  {[1, 2, 3].map((w) => (
                                    <button
                                      key={w}
                                      type="button"
                                      onClick={() => {
                                        setBorderLineWidth(w);
                                        props.onUpdateObjects(
                                          [single.id],
                                          (o) =>
                                            updateSelectedTableBordersAppearance(
                                              normalizarTabla(o as TableObject),
                                              borderTargets,
                                              { width: w }
                                            ),
                                          true
                                        );
                                      }}
                                      className={`px-2 py-0.5 text-[10px] font-medium ${
                                        borderLineWidth === w
                                          ? 'theme-accent-btn'
                                          : 'theme-surface hover:bg-black/5 dark:hover:bg-white/10'
                                      }`}
                                    >
                                      {w} px
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={safeTable.rows >= TABLE_MAX_ROWS}
                          onClick={() =>
                            props.onUpdateObjects([single.id], () => addTableRow(safeTable))
                          }
                          className="py-1 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-[11px] font-medium"
                        >
                          + Fila
                        </button>
                        <button
                          type="button"
                          disabled={safeTable.rows <= 1}
                          onClick={() =>
                            props.onUpdateObjects([single.id], () =>
                              removeTableRow(safeTable, safeTable.rows - 1)
                            )
                          }
                          className="py-1 px-2 rounded border theme-border hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 disabled:opacity-40 text-[11px] font-medium"
                        >
                          - Fila
                        </button>
                        <button
                          type="button"
                          disabled={safeTable.cols >= TABLE_MAX_COLS}
                          onClick={() =>
                            props.onUpdateObjects([single.id], () => addTableCol(safeTable))
                          }
                          className="py-1 px-2 rounded border theme-border hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-40 text-[11px] font-medium"
                        >
                          + Columna
                        </button>
                        <button
                          type="button"
                          disabled={safeTable.cols <= 1}
                          onClick={() =>
                            props.onUpdateObjects([single.id], () =>
                              removeTableCol(safeTable, safeTable.cols - 1)
                            )
                          }
                          className="py-1 px-2 rounded border theme-border hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 dark:text-red-400 disabled:opacity-40 text-[11px] font-medium"
                        >
                          - Columna
                        </button>
                      </div>

                      <label className="flex items-center justify-between cursor-pointer">
                        <span className="text-slate-600 dark:text-slate-400">
                          Fila de encabezado
                        </span>
                        <input
                          type="checkbox"
                          checked={safeTable.hasHeaderRow}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as TableObject),
                              hasHeaderRow: e.target.checked,
                            }))
                          }
                          className="accent-blue-600 rounded"
                        />
                      </label>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Tipografía base</span>
                        <select
                          value={safeTable.fontFamily}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as TableObject),
                              fontFamily: e.target.value as TableObject['fontFamily'],
                            }))
                          }
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        >
                          {TEXT_FONT_OPTIONS.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400 mb-1">
                          <span>Tamaño base (px)</span>
                          <div className="w-20">
                            <FontSizeInput
                              variant="inspector"
                              value={sanitizeStoredFontSize(safeTable.fontSize, 12)}
                              onCommit={(nextSize) =>
                                props.onUpdateObjects([single.id], (o) => ({
                                  ...(o as TableObject),
                                  fontSize: nextSize,
                                }))
                              }
                            />
                          </div>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={96}
                          step={0.5}
                          value={Math.max(5, Math.min(96, safeTable.fontSize))}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as TableObject),
                              fontSize: clampTextFontSize(Number(e.target.value)),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Color de texto base</span>
                        <ColorSwatchPicker
                          value={safeTable.color || '#0f172a'}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => ({ ...(o as TableObject), color: c }),
                              false
                            )
                          }
                          onCommitColor={(c) =>
                            commitObjectColorWithPreview([single.id], (o) => ({
                              ...(o as TableObject),
                              color: c,
                            }))
                          }
                          onCancelPreview={cancelObjectColorPreview}
                          title="Color de texto base"
                        />
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Fondo encabezado</span>
                        <div className="flex items-center gap-1.5">
                          {safeTable.headerFillColor && (
                            <button
                              type="button"
                              onClick={() =>
                                props.onUpdateObjects([single.id], (o) => ({
                                  ...(o as TableObject),
                                  headerFillColor: undefined,
                                }))
                              }
                              className="text-[10px] text-blue-600 hover:underline"
                            >
                              Auto
                            </button>
                          )}
                          <ColorSwatchPicker
                            compact
                            allowAuto
                            autoLabel="Auto"
                            value={safeTable.headerFillColor || 'auto'}
                            customSwatches={props.settings.customColorSwatches}
                            onUpdateCustomSwatches={updateCustomSwatches}
                            onStartPreview={startObjectColorPreview}
                            onPreviewColor={(c) =>
                              props.onUpdateObjects(
                                [single.id],
                                (o) => ({
                                  ...(o as TableObject),
                                  headerFillColor: c === 'auto' ? undefined : c,
                                }),
                                false
                              )
                            }
                            onCommitColor={(c) =>
                              commitObjectColorWithPreview([single.id], (o) => ({
                                ...(o as TableObject),
                                headerFillColor: c === 'auto' ? undefined : c,
                              }))
                            }
                            onCancelPreview={cancelObjectColorPreview}
                            title="Color de fondo del encabezado"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">
                          Idioma (ortografía)
                        </span>
                        <div className="inline-flex rounded border border-slate-300 dark:border-slate-700 overflow-hidden">
                          {(
                            [
                              ['es', 'ES', 'Español (general)'],
                              ['es-MX', 'MX', 'Español (México)'],
                              ['en-US', 'EN', 'Inglés (EE. UU.)'],
                            ] as const
                          ).map(([langCode, shortLabel, titleLabel]) => (
                            <button
                              key={langCode}
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() => {
                                setRememberedTextLang(langCode);
                                props.onUpdateObjects([single.id], (o) => ({
                                  ...(o as TableObject),
                                  lang: langCode,
                                }));
                              }}
                              title={`Idioma de corrector: ${titleLabel}`}
                              className={`px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                                activeLang === langCode
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {shortLabel}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Specific: Sticky Note */}
                {single?.type === 'sticky' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Contenido de nota
                        </label>
                        <button
                          type="button"
                          onClick={() => props.onStartEditingText(single.id)}
                          className="text-[11px] font-medium text-blue-600 hover:underline"
                        >
                          Editar en lienzo
                        </button>
                      </div>
                      <textarea
                        rows={3}
                        value={typeof single.content === 'string' ? single.content : ''}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(o as StickyObject),
                            content: e.target.value,
                          }))
                        }
                        className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 text-xs"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-slate-600 dark:text-slate-400">
                          Color de nota
                        </label>
                        <ColorSwatchPicker
                          compact
                          value={single.backgroundColor}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => ({ ...(o as StickyObject), backgroundColor: c }),
                              false
                            )
                          }
                          onCommitColor={(c) =>
                            commitObjectColorWithPreview([single.id], (o) => ({
                              ...(o as StickyObject),
                              backgroundColor: c,
                            }))
                          }
                          onCancelPreview={cancelObjectColorPreview}
                          title="Color personalizado de nota"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {STICKY_COLORS.map((sc) => (
                          <button
                            key={sc.bg}
                            type="button"
                            title={sc.name}
                            onClick={() =>
                              props.onUpdateObjects([single.id], (o) => ({
                                ...(o as StickyObject),
                                backgroundColor: sc.bg,
                              }))
                            }
                            className={`w-6 h-6 rounded border-2 ${
                              single.backgroundColor === sc.bg
                                ? 'border-blue-600 scale-110'
                                : 'border-slate-300'
                            }`}
                            style={{ backgroundColor: sc.bg }}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color de texto</span>
                      <ColorSwatchPicker
                        compact
                        value={singleAppearance?.textColor ?? single.textColor}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onStartPreview={startObjectColorPreview}
                        onPreviewColor={(c) =>
                          props.onUpdateObjects(
                            [single.id],
                            (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as StickyObject),
                              textColor: c,
                            }),
                            false
                          )
                        }
                        onCommitColor={(c) =>
                          commitObjectColorWithPreview([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'color') as StickyObject),
                            textColor: c,
                          }))
                        }
                        onCancelPreview={cancelObjectColorPreview}
                        title="Color de texto de nota"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400 mb-1">
                        <span>Tamaño de fuente (px)</span>
                        <div className="w-20">
                          <FontSizeInput
                            variant="inspector"
                            value={sanitizeStoredFontSize(single.fontSize, 14)}
                            onCommit={(nextSize) =>
                              props.onUpdateObjects([single.id], (o) => ({
                                ...(o as StickyObject),
                                fontSize: nextSize,
                              }))
                            }
                          />
                        </div>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={96}
                        step={0.5}
                        value={Math.max(5, Math.min(96, single.fontSize))}
                        onChange={(e) =>
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(o as StickyObject),
                            fontSize: clampTextFontSize(Number(e.target.value)),
                          }))
                        }
                        className="w-full accent-blue-600"
                      />
                      <span className="sr-only">{formatFontSizeDisplay(single.fontSize)} px</span>
                    </div>
                  </div>
                )}

                {/* Specific: Equation */}
                {single?.type === 'equation' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <label className="block text-slate-600 dark:text-slate-400">
                      Expresión LaTeX
                    </label>
                    <textarea
                      rows={3}
                      value={single.latex}
                      onChange={(e) =>
                        props.onUpdateObjects([single.id], (o) => ({
                          ...(o as EquationObject),
                          latex: e.target.value,
                        }))
                      }
                      className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-2 font-mono-tabular text-xs"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-600 dark:text-slate-400">Tamaño (px)</span>
                      <div className="w-20">
                        <FontSizeInput
                          variant="inspector"
                          min={5}
                          max={96}
                          value={sanitizeStoredFontSize(single.fontSize, 12)}
                          onCommit={(nextSize) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as EquationObject),
                              fontSize: nextSize,
                            }))
                          }
                          onStep={(delta) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as EquationObject),
                              fontSize: stepFontSizeValue(
                                sanitizeStoredFontSize((o as EquationObject).fontSize, 12),
                                delta
                              ),
                            }))
                          }
                        />
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Color de tinta</span>
                      <ColorSwatchPicker
                        value={singleAppearance?.color ?? single.color}
                        customSwatches={props.settings.customColorSwatches}
                        onUpdateCustomSwatches={updateCustomSwatches}
                        onStartPreview={startObjectColorPreview}
                        onPreviewColor={(c) =>
                          props.onUpdateObjects(
                            [single.id],
                            (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as EquationObject),
                              color: c,
                            }),
                            false
                          )
                        }
                        onCommitColor={(c) =>
                          commitObjectColorWithPreview([single.id], (o) => ({
                            ...(clearObjectByLayerFlag(o, 'color') as EquationObject),
                            color: c,
                          }))
                        }
                        onCancelPreview={cancelObjectColorPreview}
                        title="Color de tinta de la ecuación"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Fondo</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as EquationObject),
                              backgroundColor: 'transparent',
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] ${
                            single.backgroundColor === 'transparent'
                              ? 'theme-accent-soft border-current font-medium'
                              : 'theme-border'
                          }`}
                        >
                          Transparente
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as EquationObject),
                              backgroundColor: '#ffffff',
                            }))
                          }
                          className={`px-2 py-0.5 rounded border text-[11px] ${
                            single.backgroundColor === '#ffffff'
                              ? 'theme-accent-soft border-current font-medium'
                              : 'theme-border'
                          }`}
                        >
                          Blanco
                        </button>
                        <ColorSwatchPicker
                          compact
                          allowTransparent
                          value={single.backgroundColor}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) =>
                            props.onUpdateObjects(
                              [single.id],
                              (o) => ({ ...(o as EquationObject), backgroundColor: c }),
                              false
                            )
                          }
                          onCommitColor={(c) =>
                            commitObjectColorWithPreview([single.id], (o) => ({
                              ...(o as EquationObject),
                              backgroundColor: c,
                            }))
                          }
                          onCancelPreview={cancelObjectColorPreview}
                          title="Color de fondo de ecuación"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => props.onStartEditingEquation(single.id)}
                        className="py-2 px-2.5 rounded-lg theme-accent-btn font-medium text-[11px]"
                      >
                        Editar en pizarra
                      </button>
                      <button
                        type="button"
                        onClick={() => props.onOpenEquationEditor(single)}
                        className="py-2 px-2.5 rounded-lg border theme-border hover:bg-black/5 dark:hover:bg-white/10 font-medium text-[11px]"
                      >
                        Editor ampliado
                      </button>
                    </div>
                  </div>
                )}

                {/* Specific: Graph */}
                {single?.type === 'graph' && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-slate-500">X Mín</label>
                        <input
                          type="number"
                          value={single.xMin}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as GraphObject),
                              xMin: Number(e.target.value),
                            }))
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">X Máx</label>
                        <input
                          type="number"
                          value={single.xMax}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as GraphObject),
                              xMax: Number(e.target.value),
                            }))
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Y Mín</label>
                        <input
                          type="number"
                          value={single.yMin}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as GraphObject),
                              yMin: Number(e.target.value),
                            }))
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-slate-500">Y Máx</label>
                        <input
                          type="number"
                          value={single.yMax}
                          onChange={(e) =>
                            props.onUpdateObjects([single.id], (o) => ({
                              ...(o as GraphObject),
                              yMax: Number(e.target.value),
                            }))
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onOpenGraphEditor(single)}
                      className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium"
                    >
                      Editar funciones, puntos y vectores
                    </button>
                  </div>
                )}

                {/* Specific: Image / Document */}
                {(single?.type === 'image' || single?.type === 'document') && (
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-slate-700 dark:text-slate-300">
                        Bloquear como fondo de referencia
                      </span>
                      <input
                        type="checkbox"
                        checked={Boolean(single.isReferenceBackground)}
                        onChange={(e) => {
                          const lockAsBg = e.target.checked;
                          props.onUpdateObjects([single.id], (o) => ({
                            ...(o as ImageObject | DocumentObject),
                            isReferenceBackground: lockAsBg,
                            locked: lockAsBg,
                            zIndex: lockAsBg ? 0 : o.zIndex,
                          }));
                        }}
                        className="accent-blue-600"
                      />
                    </label>
                    {single.type === 'image' && (
                      <button
                        type="button"
                        onClick={() => {
                          const ratio = single.naturalHeight / Math.max(1, single.naturalWidth);
                          props.onUpdateObjects([single.id], (o) => ({
                            ...o,
                            height: Math.round(o.width * ratio),
                          }));
                        }}
                        className="w-full py-1.5 px-3 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        Restablecer proporción original
                      </button>
                    )}
                    {/* V1.11.10-12: Convierte la hoja activa de Excel en una tabla editable */}
                    {single.type === 'document' &&
                      single.docKind === 'xlsx' &&
                      !single.isReferenceBackground &&
                      props.onConvertDocumentToTable && (
                        <button
                          type="button"
                          onClick={() => props.onConvertDocumentToTable?.(single.id)}
                          className="w-full py-1.5 px-3 rounded border border-blue-500/40 theme-accent-soft hover:opacity-90 font-medium text-xs"
                          title="Convierte la hoja activa de Excel en una tabla editable con formato Times New Roman 12"
                        >
                          Convertir hoja a tabla editable
                        </button>
                      )}
                  </div>
                )}

                {/* Specific: Dimension (V1.11.8-2: tipografía, tamaño unificado y desplazamiento editable) */}
                {single?.type === 'dimension' && (() => {
                  const dim = single as DimensionObject;
                  const metrics = computeDimensionMetrics(dim, props.cadConfig);
                  const dimOffsetInfo = getDimensionLineOffset(dim, props.cadConfig);
                  const kindNames: Record<DimensionObject['dimKind'], string> = {
                    linear: 'Lineal (ACL)',
                    aligned: 'Alineada (ACA)',
                    angular: 'Angular (ANG)',
                    radial: 'Radial (RAD)',
                    diametral: 'Diametral (DIA)',
                    ordinate: 'Por coordenadas (COR)',
                  };
                  return (
                    <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Tipo de cota</span>
                        <span className="px-2 py-0.5 rounded theme-accent-soft text-[11px] font-semibold">
                          {kindNames[dim.dimKind]}
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-600 dark:text-slate-400">Medida calculada</span>
                        <span className="font-mono-tabular font-semibold">{metrics.formattedLabel}</span>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <label className="text-[11px] text-slate-600 dark:text-slate-400">
                            Texto personalizado
                          </label>
                          {dim.textOverride && (
                            <button
                              type="button"
                              onClick={() =>
                                props.onUpdateObjects([dim.id], (o) => ({
                                  ...(o as DimensionObject),
                                  textOverride: undefined,
                                }))
                              }
                              className="text-[10px] text-blue-600 hover:underline"
                            >
                              Restablecer automático
                            </button>
                          )}
                        </div>
                        <input
                          type="text"
                          value={dim.textOverride ?? ''}
                          placeholder={metrics.formattedLabel}
                          onChange={(e) =>
                            props.onUpdateObjects([dim.id], (o) => ({
                              ...(o as DimensionObject),
                              textOverride: e.target.value,
                            }))
                          }
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular text-xs"
                        />
                        <p className="text-[10px] opacity-65">
                          También puedes hacer doble clic sobre la cota en la pizarra para editar el texto.
                        </p>
                      </div>

                      {(dim.dimKind === 'linear' || dim.dimKind === 'aligned') && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Eje / Dirección</span>
                          <select
                            value={dim.dimKind === 'aligned' ? 'aligned' : dim.linearAxis ?? 'auto'}
                            onChange={(e) => {
                              const nextAxis = e.target.value as CadLinearDimAxis;
                              props.onUpdateObjects([dim.id], (o) => {
                                const cur = o as DimensionObject;
                                const updatedDim: DimensionObject =
                                  nextAxis === 'aligned'
                                    ? {
                                        ...cur,
                                        dimKind: 'aligned',
                                        linearAxis: undefined,
                                      }
                                    : {
                                        ...cur,
                                        dimKind: 'linear',
                                        linearAxis: nextAxis,
                                      };
                                const nextMetrics = computeDimensionMetrics(
                                  updatedDim,
                                  props.cadConfig
                                );
                                return {
                                  ...updatedDim,
                                  x: nextMetrics.bbox.x,
                                  y: nextMetrics.bbox.y,
                                  width: nextMetrics.bbox.width,
                                  height: nextMetrics.bbox.height,
                                };
                              });
                            }}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                          >
                            <option value="auto">Automático (H/V/Alineada)</option>
                            <option value="horizontal">Horizontal</option>
                            <option value="vertical">Vertical</option>
                            <option value="aligned">Alineada (dirección del elemento)</option>
                          </select>
                        </div>
                      )}

                      {dim.dimKind === 'ordinate' && (
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Coordenada</span>
                          <select
                            value={dim.ordinateAxis ?? 'x'}
                            onChange={(e) =>
                              props.onUpdateObjects([dim.id], (o) => ({
                                ...(o as DimensionObject),
                                ordinateAxis: e.target.value as 'x' | 'y',
                              }))
                            }
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1"
                          >
                            <option value="x">Coordenada X</option>
                            <option value="y">Coordenada Y</option>
                          </select>
                        </div>
                      )}

                      {dimOffsetInfo !== null && (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">
                            {dimOffsetInfo.label}
                          </span>
                          <input
                            type="number"
                            min={dimOffsetInfo.min}
                            max={dimOffsetInfo.max}
                            step={1}
                            value={Math.round(dimOffsetInfo.value * 100) / 100}
                            onChange={(e) => {
                              const nextVal = Number(e.target.value);
                              if (!Number.isFinite(nextVal)) return;
                              props.onUpdateObjects([dim.id], (o) =>
                                withDimensionLineOffset(
                                  o as DimensionObject,
                                  nextVal,
                                  props.cadConfig
                                )
                              );
                            }}
                            className="w-24 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular text-xs"
                          />
                        </div>
                      )}

                      {/* V1.11.9-14: Desplazamiento horizontal del texto de cota con botón Centrar */}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">
                          Posición H texto (px)
                        </span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={-600}
                            max={600}
                            step={1}
                            value={Math.round(dim.textOffsetX ?? 0)}
                            onChange={(e) => {
                              const nextX = Number(e.target.value);
                              if (!Number.isFinite(nextX)) return;
                              props.onUpdateObjects([dim.id], (o) =>
                                withDimensionTextOffsetX(
                                  o as DimensionObject,
                                  nextX,
                                  props.cadConfig
                                )
                              );
                            }}
                            className="w-20 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 font-mono-tabular text-xs"
                          />
                          <button
                            type="button"
                            disabled={Math.abs(dim.textOffsetX ?? 0) < 0.5}
                            onClick={() =>
                              props.onUpdateObjects([dim.id], (o) =>
                                withDimensionTextOffsetX(
                                  o as DimensionObject,
                                  0,
                                  props.cadConfig
                                )
                              )
                            }
                            title="Centrar texto de cota"
                            className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                          >
                            Centrar
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">Color general</span>
                        <ColorSwatchPicker
                          value={singleAppearance?.strokeColor ?? dim.strokeColor}
                          customSwatches={props.settings.customColorSwatches}
                          onUpdateCustomSwatches={updateCustomSwatches}
                          onStartPreview={startObjectColorPreview}
                          onPreviewColor={(c) =>
                            props.onUpdateObjects(
                              [dim.id],
                              (o) => ({
                                ...(clearObjectByLayerFlag(o, 'color') as DimensionObject),
                                strokeColor: c,
                                textColor: c,
                              }),
                              false
                            )
                          }
                          onCommitColor={(c) =>
                            commitObjectColorWithPreview([dim.id], (o) => ({
                              ...(clearObjectByLayerFlag(o, 'color') as DimensionObject),
                              strokeColor: c,
                              textColor: c,
                            }))
                          }
                          onCancelPreview={cancelObjectColorPreview}
                          title="Color general de cota"
                        />
                      </div>

                      {/* Estilo de línea de cota y flechas */}
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Línea de cota y flechas
                          </span>
                          {dim.dimStrokeColor && (
                            <button
                              type="button"
                              onClick={() =>
                                props.onUpdateObjects([dim.id], (o) => ({
                                  ...(o as DimensionObject),
                                  dimStrokeColor: undefined,
                                }))
                              }
                              className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Igualar
                            </button>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Color</span>
                          <ColorSwatchPicker
                            value={
                              dim.dimStrokeColor ||
                              singleAppearance?.strokeColor ||
                              dim.strokeColor
                            }
                            customSwatches={props.settings.customColorSwatches}
                            onUpdateCustomSwatches={updateCustomSwatches}
                            onStartPreview={startObjectColorPreview}
                            onPreviewColor={(c) =>
                              props.onUpdateObjects(
                                [dim.id],
                                (o) => ({
                                  ...(o as DimensionObject),
                                  dimStrokeColor: c,
                                }),
                                false
                              )
                            }
                            onCommitColor={(c) =>
                              commitObjectColorWithPreview([dim.id], (o) => ({
                                ...(o as DimensionObject),
                                dimStrokeColor: c,
                              }))
                            }
                            onCancelPreview={cancelObjectColorPreview}
                            title="Color de línea de cota y flechas"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                          <select
                            value={singleAppearance?.strokeStyle ?? dim.dimStrokeStyle ?? 'solid'}
                            onChange={(e) =>
                              props.onUpdateObjects([dim.id], (o) => ({
                                ...(clearObjectByLayerFlag(o, 'strokeStyle') as DimensionObject),
                                dimStrokeStyle: e.target.value as StrokeStyle,
                              }))
                            }
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="solid">Sólido</option>
                            <option value="dashed">Discontinuo</option>
                            <option value="dotted">Punteado</option>
                          </select>
                        </div>
                        <div>
                          <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                            <span>Grosor</span>
                            <span className="font-mono-tabular">
                              {(singleAppearance?.strokeWidth ?? dim.dimStrokeWidth ?? 1.4).toFixed(1)} px
                            </span>
                          </label>
                          <input
                            type="range"
                            min={0.6}
                            max={6}
                            step={0.2}
                            value={singleAppearance?.strokeWidth ?? dim.dimStrokeWidth ?? 1.4}
                            onChange={(e) =>
                              props.onUpdateObjects([dim.id], (o) => ({
                                ...(clearObjectByLayerFlag(o, 'strokeWidth') as DimensionObject),
                                dimStrokeWidth: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-blue-600"
                          />
                        </div>
                      </div>

                      {/* Estilo de líneas auxiliares */}
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                            Líneas auxiliares
                          </span>
                          {dim.extStrokeColor && (
                            <button
                              type="button"
                              onClick={() =>
                                props.onUpdateObjects([dim.id], (o) => ({
                                  ...(o as DimensionObject),
                                  extStrokeColor: undefined,
                                }))
                              }
                              className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              Igualar
                            </button>
                          )}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600 dark:text-slate-400">Color</span>
                          <ColorSwatchPicker
                            value={dim.extStrokeColor || dim.strokeColor}
                            customSwatches={props.settings.customColorSwatches}
                            onUpdateCustomSwatches={updateCustomSwatches}
                            onStartPreview={startObjectColorPreview}
                            onPreviewColor={(c) =>
                              props.onUpdateObjects(
                                [dim.id],
                                (o) => ({
                                  ...(o as DimensionObject),
                                  extStrokeColor: c,
                                }),
                                false
                              )
                            }
                            onCommitColor={(c) =>
                              commitObjectColorWithPreview([dim.id], (o) => ({
                                ...(o as DimensionObject),
                                extStrokeColor: c,
                              }))
                            }
                            onCancelPreview={cancelObjectColorPreview}
                            title="Color de líneas auxiliares"
                          />
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600 dark:text-slate-400">Estilo</span>
                          <select
                            value={dim.extStrokeStyle ?? 'solid'}
                            onChange={(e) =>
                              props.onUpdateObjects([dim.id], (o) => ({
                                ...(o as DimensionObject),
                                extStrokeStyle: e.target.value as StrokeStyle,
                              }))
                            }
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="solid">Sólido</option>
                            <option value="dashed">Discontinuo</option>
                            <option value="dotted">Punteado</option>
                          </select>
                        </div>
                        <div>
                          <label className="flex justify-between text-slate-600 dark:text-slate-400 mb-1">
                            <span>Grosor</span>
                            <span className="font-mono-tabular">
                              {(dim.extStrokeWidth ?? Math.max(0.9, (dim.dimStrokeWidth ?? 1.4) * 0.78)).toFixed(1)}{' '}
                              px
                            </span>
                          </label>
                          <input
                            type="range"
                            min={0.6}
                            max={6}
                            step={0.2}
                            value={
                              dim.extStrokeWidth ??
                              Math.round(Math.max(0.9, (dim.dimStrokeWidth ?? 1.4) * 0.78) * 10) / 10
                            }
                            onChange={(e) =>
                              props.onUpdateObjects([dim.id], (o) => ({
                                ...(o as DimensionObject),
                                extStrokeWidth: Number(e.target.value),
                              }))
                            }
                            className="w-full accent-blue-600"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">Tipografía</span>
                        <select
                          value={dim.fontFamily ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            props.onUpdateObjects([dim.id], (o) => ({
                              ...(o as DimensionObject),
                              fontFamily: val ? (val as TextFontFamily) : undefined,
                            }));
                          }}
                          style={{
                            fontFamily: dim.fontFamily ? getTextFontCss(dim.fontFamily) : undefined,
                          }}
                          className="max-w-[152px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                        >
                          <option value="">Monoespacio (Predeterminado)</option>
                          {TEXT_FONT_OPTIONS.map((f) => (
                            <option key={f.id} value={f.id} style={{ fontFamily: f.css }}>
                              {f.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 text-slate-600 dark:text-slate-400 mb-1">
                          <span>Tamaño de etiqueta (px)</span>
                          <div className="w-20">
                            <FontSizeInput
                              variant="inspector"
                              min={5}
                              max={96}
                              value={sanitizeStoredFontSize(dim.fontSize, 12)}
                              onCommit={(nextSize) =>
                                props.onUpdateObjects([dim.id], (o) => ({
                                  ...(o as DimensionObject),
                                  fontSize: nextSize,
                                }))
                              }
                              onStep={(delta) =>
                                props.onUpdateObjects([dim.id], (o) => ({
                                  ...(o as DimensionObject),
                                  fontSize: stepFontSizeValue(
                                    sanitizeStoredFontSize((o as DimensionObject).fontSize, 12),
                                    delta
                                  ),
                                }))
                              }
                            />
                          </div>
                        </div>
                        <input
                          type="range"
                          min={5}
                          max={96}
                          step={0.5}
                          value={Math.max(5, Math.min(96, dim.fontSize))}
                          onChange={(e) =>
                            props.onUpdateObjects([dim.id], (o) => ({
                              ...(o as DimensionObject),
                              fontSize: clampTextFontSize(Number(e.target.value)),
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                    </div>
                  );
                })()}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Propiedades del tablero
                </div>

                {/* Page Size Preset & Orientation */}
                <div className="space-y-2 pb-2.5 border-b border-slate-200 dark:border-slate-800">
                  <label className="block text-slate-600 dark:text-slate-400">
                    Tamaño de la pizarra
                  </label>
                  <select
                    value={props.board.sizePreset ?? 'infinite'}
                    onChange={(e) => {
                      const nextPreset = e.target.value as BoardSizePreset;
                      const resolved = resolveBoardDimensions(
                        nextPreset,
                        props.board.pageOrientation ?? 'portrait',
                        props.board.pageWidth ?? 1000,
                        props.board.pageHeight ?? 750
                      );
                      props.onUpdateBoardMeta(resolved);
                    }}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                  >
                    {BOARD_SIZE_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>

                  {isFixedSizeBoard(props.board) && (
                    <>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(
                          [
                            ['portrait', 'Vertical'],
                            ['landscape', 'Horizontal'],
                          ] as [PageOrientation, string][]
                        ).map(([ori, label]) => {
                          const activeOri =
                            (props.board.pageOrientation ??
                              ((props.board.pageWidth ?? 0) > (props.board.pageHeight ?? 0)
                                ? 'landscape'
                                : 'portrait')) === ori;
                          return (
                            <button
                              key={ori}
                              type="button"
                              onClick={() => {
                                const preset = props.board.sizePreset ?? 'letter';
                                if (preset === 'custom') {
                                  const w = props.board.pageWidth ?? 1000;
                                  const h = props.board.pageHeight ?? 750;
                                  const nextW = ori === 'landscape' ? Math.max(w, h) : Math.min(w, h);
                                  const nextH = ori === 'landscape' ? Math.min(w, h) : Math.max(w, h);
                                  props.onUpdateBoardMeta({
                                    pageWidth: nextW,
                                    pageHeight: nextH,
                                    pageOrientation: ori,
                                  });
                                } else {
                                  props.onUpdateBoardMeta(resolveBoardDimensions(preset, ori));
                                }
                              }}
                              className={`py-1 px-2 rounded border text-[11px] font-medium ${
                                activeOri
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      {props.board.sizePreset === 'custom' && (
                        <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                          <div>
                            <label className="block text-[10px] text-slate-500">Ancho (px)</label>
                            <input
                              type="number"
                              min={200}
                              max={6000}
                              value={props.board.pageWidth ?? 1000}
                              onChange={(e) => {
                                const w = clampCustomDimensionPx(Number(e.target.value));
                                const h = props.board.pageHeight ?? 750;
                                props.onUpdateBoardMeta({
                                  pageWidth: w,
                                  pageOrientation: w > h ? 'landscape' : 'portrait',
                                });
                              }}
                              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono-tabular"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-slate-500">Alto (px)</label>
                            <input
                              type="number"
                              min={200}
                              max={6000}
                              value={props.board.pageHeight ?? 750}
                              onChange={(e) => {
                                const h = clampCustomDimensionPx(Number(e.target.value));
                                const w = props.board.pageWidth ?? 1000;
                                props.onUpdateBoardMeta({
                                  pageHeight: h,
                                  pageOrientation: w > h ? 'landscape' : 'portrait',
                                });
                              }}
                              className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs font-mono-tabular"
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div className="text-[10px] text-slate-500 font-mono-tabular">
                    {getBoardSizeSummary(props.board)}
                  </div>

                  {isFixedSizeBoard(props.board) && (() => {
                    const sheetCfg = normalizarAjustesHoja(props.board);
                    return (
                      <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                        <label className="flex items-center justify-between cursor-pointer">
                          <span className="text-slate-600 dark:text-slate-400">
                            Mostrar marco
                          </span>
                          <input
                            type="checkbox"
                            checked={sheetCfg.showFrame}
                            onChange={(e) =>
                              props.onUpdateBoardMeta({ showFrame: e.target.checked })
                            }
                            className="accent-blue-600"
                          />
                        </label>

                        <div className={sheetCfg.showFrame ? '' : 'opacity-50 pointer-events-none'}>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <label
                              htmlFor="board-frame-margin-mm"
                              className="text-slate-600 dark:text-slate-400"
                            >
                              Margen (mm)
                            </label>
                            <input
                              id="board-frame-margin-mm"
                              type="number"
                              min={MIN_FRAME_MARGIN_MM}
                              max={MAX_FRAME_MARGIN_MM}
                              step={1}
                              value={marginDraft ?? String(sheetCfg.frameMarginMm)}
                              onChange={(e) => {
                                const raw = e.target.value;
                                setMarginDraft(raw);
                                if (raw.trim() === '') return;
                                const v = Number(raw);
                                if (!Number.isFinite(v)) return;
                                const nextMargin = normalizarAjustesHoja({
                                  frameMarginMm: v,
                                }).frameMarginMm;
                                props.onUpdateBoardMeta({ frameMarginMm: nextMargin });
                              }}
                              onBlur={() => setMarginDraft(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  (e.currentTarget as HTMLInputElement).blur();
                                }
                              }}
                              className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-0.5 text-xs font-mono-tabular text-right"
                            />
                          </div>
                          <input
                            type="range"
                            min={MIN_FRAME_MARGIN_MM}
                            max={MAX_FRAME_MARGIN_MM}
                            step={1}
                            value={sheetCfg.frameMarginMm}
                            onChange={(e) =>
                              props.onUpdateBoardMeta({
                                frameMarginMm: normalizarAjustesHoja({
                                  frameMarginMm: Number(e.target.value),
                                }).frameMarginMm,
                              })
                            }
                            className="w-full accent-blue-600"
                          />
                        </div>

                        <label
                          className={`flex items-center justify-between cursor-pointer ${
                            sheetCfg.showFrame ? '' : 'opacity-50 pointer-events-none'
                          }`}
                          title="Oculta trazos, figuras y textos fuera del área útil sin eliminarlos"
                        >
                          <span className="text-slate-600 dark:text-slate-400">
                            Recortar dibujo al marco
                          </span>
                          <input
                            type="checkbox"
                            checked={sheetCfg.clipToFrame}
                            onChange={(e) =>
                              props.onUpdateBoardMeta({ clipToFrame: e.target.checked })
                            }
                            className="accent-blue-600"
                          />
                        </label>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">
                    Fondo del lienzo
                  </label>
                  <select
                    value={props.board.backgroundPattern}
                    onChange={(e) =>
                      props.onUpdateBoardMeta({
                        backgroundPattern: e.target.value as BackgroundPattern,
                      })
                    }
                    className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5"
                  >
                    <option value="blank">Blanco liso</option>
                    <option value="grid">Cuadriculado</option>
                    <option value="lined">Rayado</option>
                    <option value="dotted">Punteado</option>
                    <option value="isometric">Isométrico</option>
                  </select>
                </div>

                {/* V1.11.8-14: Selector independiente para el color de fondo del lienzo con soporte para tema personalizado */}
                <div className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40">
                  <CanvasColorPickerControl
                    compact
                    theme={props.settings.theme}
                    customThemeColors={props.settings.customThemeColors}
                    mode={props.settings.canvasBgMode}
                    customColor={props.settings.canvasBgCustomColor}
                    adaptStrokeColors={props.settings.adaptStrokeColorsToCanvasBg}
                    onChangeMode={(canvasBgMode) =>
                      props.onUpdateSettings({ ...props.settings, canvasBgMode })
                    }
                    onChangeCustomColor={(canvasBgCustomColor) =>
                      props.onUpdateSettings({
                        ...props.settings,
                        canvasBgMode: 'custom',
                        canvasBgCustomColor,
                      })
                    }
                    onChangeAdaptStrokeColors={(adaptStrokeColorsToCanvasBg) =>
                      props.onUpdateSettings({
                        ...props.settings,
                        adaptStrokeColorsToCanvasBg,
                      })
                    }
                  />
                </div>
                {/* V1.11.8-15: Tamaño de cuadrícula ajustable (8 a 100 px) en todos los patrones y modos */}
                {(() => {
                  const currentGridSize =
                    typeof props.board.gridSize === 'number' &&
                    Number.isFinite(props.board.gridSize)
                      ? Math.max(8, Math.min(100, Math.round(props.board.gridSize)))
                      : 28;
                  return (
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label
                          htmlFor="board-grid-size-px"
                          className="text-slate-600 dark:text-slate-400"
                        >
                          Tamaño de cuadrícula
                        </label>
                        <div className="flex items-center gap-1">
                          <input
                            id="board-grid-size-px"
                            type="number"
                            min={8}
                            max={100}
                            step={1}
                            value={gridSizeDraft ?? String(currentGridSize)}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setGridSizeDraft(raw);
                              if (raw.trim() === '') return;
                              const val = Number(raw);
                              if (!Number.isFinite(val)) return;
                              if (val >= 8 && val <= 100) {
                                props.onUpdateBoardMeta({ gridSize: Math.round(val) });
                              }
                            }}
                            onBlur={() => {
                              if (gridSizeDraft !== null && gridSizeDraft.trim() !== '') {
                                const val = Number(gridSizeDraft);
                                if (Number.isFinite(val)) {
                                  props.onUpdateBoardMeta({
                                    gridSize: Math.max(8, Math.min(100, Math.round(val))),
                                  });
                                }
                              }
                              setGridSizeDraft(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.currentTarget as HTMLInputElement).blur();
                              }
                            }}
                            className="w-16 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-0.5 text-xs font-mono-tabular text-right"
                          />
                          <span className="text-[11px] text-slate-500">px</span>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={100}
                        step={1}
                        value={currentGridSize}
                        onChange={(e) => {
                          setGridSizeDraft(null);
                          props.onUpdateBoardMeta({
                            gridSize: Math.max(8, Math.min(100, Math.round(Number(e.target.value)))),
                          });
                        }}
                        className="w-full accent-blue-600"
                      />
                    </div>
                  );
                })()}
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-600 dark:text-slate-400">
                    Mostrar sistema de coordenadas
                  </span>
                  <input
                    type="checkbox"
                    checked={props.board.showCoordinates}
                    onChange={(e) =>
                      props.onUpdateBoardMeta({ showCoordinates: e.target.checked })
                    }
                    className="accent-blue-600"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-slate-600 dark:text-slate-400">
                    Ajustar objetos a la cuadrícula
                  </span>
                  <input
                    type="checkbox"
                    checked={props.board.snapToGrid}
                    onChange={(e) =>
                      props.onUpdateBoardMeta({ snapToGrid: e.target.checked })
                    }
                    className="accent-blue-600"
                  />
                </label>
                <p className="text-[11px] text-slate-400 pt-2">
                  Selecciona cualquier objeto del lienzo para inspeccionar y editar sus propiedades aquí.
                </p>
              </div>
            )}
          </>
        )}

        {tab === 'layers' && (
          <div className="space-y-3 flex flex-col min-h-full">
            {selectedIds.length > 0 && (
              <div
                className="p-2 rounded-lg border space-y-1"
                style={{
                  backgroundColor: 'var(--ui-accent-soft)',
                  borderColor: 'var(--ui-accent)',
                  color: 'var(--ui-accent-text)',
                }}
              >
                <label className="block text-[11px] font-medium">
                  Mover selección ({selectedIds.length}) a capa:
                </label>
                <select
                  value={props.selectedObjects[0]?.layerId || props.board.activeLayerId}
                  onChange={(e) => props.onAssignToLayer(e.target.value)}
                  className="w-full rounded border px-2 py-1 text-xs outline-none"
                  style={{
                    backgroundColor: 'var(--ui-surface)',
                    borderColor: 'var(--ui-border)',
                    color: 'var(--ui-text)',
                  }}
                >
                  {[...props.board.layers].reverse().map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex-1 min-h-[340px] flex flex-col">
              <LayerManagerPanel
                layers={props.board.layers}
                layerGroups={props.board.layerGroups}
                activeLayerId={props.board.activeLayerId}
                isolatedLayerState={props.board.isolatedLayerState}
                objects={props.board.objects}
                selectedObjectIds={selectedIds}
                defaultInk={defaultInk}
                variant="sidebar"
                onOpenModal={props.onOpenLayerManager}
                onLayerSelect={props.onLayerSelect}
                onLayerAdd={props.onLayerAdd}
                onLayerUpdate={props.onLayerUpdate}
                onLayerDelete={props.onLayerDelete}
                onDuplicateLayer={
                  props.onDuplicateLayer ?? (() => undefined)
                }
                onReorderLayer={
                  props.onReorderLayer ?? (() => undefined)
                }
                onMoveLayerToIndex={props.onMoveLayerToIndex}
                onBatchLayerUpdate={
                  props.onBatchLayerUpdate ?? (() => undefined)
                }
                onBatchLayerDelete={
                  props.onBatchLayerDelete ?? (() => undefined)
                }
                onBatchDuplicateLayers={
                  props.onBatchDuplicateLayers ?? (() => undefined)
                }
                onIsolateLayer={
                  props.onIsolateLayer ?? (() => undefined)
                }
                onRestoreIsolation={
                  props.onRestoreIsolation ?? (() => undefined)
                }
                onShowAllLayers={
                  props.onShowAllLayers ?? (() => undefined)
                }
                onSetAllLayersLocked={
                  props.onSetAllLayersLocked ?? (() => undefined)
                }
                onSelectLayerObjects={
                  props.onSelectLayerObjects ?? (() => undefined)
                }
                onAssignObjectsToLayer={props.onAssignToLayer}
                onGroupCreate={
                  props.onGroupCreate ?? (() => undefined)
                }
                onGroupUpdate={
                  props.onGroupUpdate ?? (() => undefined)
                }
                onGroupDelete={
                  props.onGroupDelete ?? (() => undefined)
                }
                onMoveLayersToGroup={
                  props.onMoveLayersToGroup ?? (() => undefined)
                }
              />
            </div>

            {/* Administración de grupos (incluye grupos anidados) */}
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--ui-border)' }}>
              <div className="flex items-center justify-between">
                <span
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--ui-text-muted)' }}
                >
                  Grupos de objetos
                </span>
                {selectedIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={props.onGroupSelected}
                    className="flex items-center gap-1 px-2 py-0.5 rounded theme-accent-soft text-[11px] font-medium"
                  >
                    <Group className="w-3 h-3" />
                    Agrupar sel.
                  </button>
                )}
              </div>

              {(() => {
                const groupsList = ensureGroupsArray(props.board.groups);
                if (groupsList.length === 0) {
                  return (
                    <p className="text-[11px] opacity-65">
                      No hay grupos creados. Selecciona 2 o más objetos y pulsa Agrupar (Ctrl+G).
                    </p>
                  );
                }

                const renderGroupNode = (grp: GroupRecord, depth: number): React.ReactNode => {
                  const childGroups = groupsList.filter((g) => g.parentGroupId === grp.id);
                  const directMembers = props.board.objects.filter((o) => o.groupId === grp.id);
                  const allMembers = getGroupMemberObjects(grp.id, props.board.objects, groupsList);
                  const isGrpSelected =
                    allMembers.length > 0 && allMembers.every((m) => selectedIds.includes(m.id));

                  return (
                    <div
                      key={grp.id}
                      style={{ marginLeft: depth * 10 }}
                      className={`rounded-lg border p-2 space-y-1.5 ${
                        isGrpSelected
                          ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/20'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        {editingGroupId === grp.id ? (
                          <input
                            autoFocus
                            type="text"
                            value={groupNameDraft}
                            onChange={(e) => setGroupNameDraft(e.target.value)}
                            onBlur={() => {
                              if (groupNameDraft.trim()) {
                                props.onRenameGroup(grp.id, groupNameDraft.trim());
                              }
                              setEditingGroupId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (groupNameDraft.trim()) {
                                  props.onRenameGroup(grp.id, groupNameDraft.trim());
                                }
                                setEditingGroupId(null);
                              }
                            }}
                            className="flex-1 min-w-0 px-1.5 py-0.5 text-xs border border-blue-500 rounded bg-white dark:bg-slate-900"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => props.onSelectGroup(grp.id)}
                            onDoubleClick={() => {
                              setEditingGroupId(grp.id);
                              setGroupNameDraft(grp.name);
                            }}
                            title="Clic para seleccionar grupo, doble clic para renombrar"
                            className="flex-1 text-left font-medium truncate flex items-center gap-1.5"
                          >
                            <Group className="w-3 h-3 shrink-0 opacity-75" />
                            <span className="truncate">{grp.name}</span>
                            <span className="text-[10px] opacity-60 tabular-nums shrink-0">
                              ({allMembers.length})
                            </span>
                          </button>
                        )}
                        <div className="flex items-center gap-0.5 shrink-0">
                          {selectedIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => props.onAddSelectionToGroup(grp.id)}
                              title="Agregar objetos seleccionados a este grupo"
                              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 text-blue-600"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => props.onDissolveGroup(grp.id)}
                            title="Desagrupar este grupo"
                            className="p-1 rounded hover:bg-red-100 text-red-500"
                          >
                            <Ungroup className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {directMembers.length > 0 && (
                        <div className="pl-2 space-y-0.5 max-h-24 overflow-y-auto panel-scroll">
                          {directMembers.map((m) => (
                            <div
                              key={m.id}
                              className="flex items-center justify-between gap-1 text-[10px] px-1.5 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10"
                            >
                              <button
                                type="button"
                                onClick={() => props.onSelectIds([m.id])}
                                className="truncate text-left flex-1 opacity-80 hover:opacity-100"
                              >
                                {objectTypeLabel(m)}
                              </button>
                              <button
                                type="button"
                                onClick={() => props.onRemoveFromGroup([m.id])}
                                title="Retirar del grupo"
                                className="px-1 rounded text-red-500 hover:bg-red-100 shrink-0"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      {childGroups.map((cg) => renderGroupNode(cg, depth + 1))}
                    </div>
                  );
                };

                const rootGroups = groupsList.filter(
                  (g) => !g.parentGroupId || !groupsList.some((p) => p.id === g.parentGroupId)
                );
                return <div className="space-y-1.5">{rootGroups.map((g) => renderGroupNode(g, 0))}</div>;
              })()}
            </div>
          </div>
        )}

        {tab === 'arrange' && (
          <div className="space-y-4">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Orden de apilamiento
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => props.onZOrder('front')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ArrowUpToLine className="w-3.5 h-3.5" />
                  Al frente
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => props.onZOrder('back')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  Al fondo
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => props.onZOrder('forward')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                  Adelantar
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => props.onZOrder('backward')}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                  Atrasar
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Agrupación
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={props.onGroupSelected}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Group className="w-3.5 h-3.5" />
                  Agrupar
                </button>
                <button
                  type="button"
                  disabled={!hasGroup}
                  onClick={props.onUngroupSelected}
                  className="flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  <Ungroup className="w-3.5 h-3.5" />
                  Desagrupar
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Alinear selección (≥ 2 objetos)
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('left')}
                  title="Alinear izquierda"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignStartHorizontal className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('center-h')}
                  title="Centrar horizontalmente"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignCenterHorizontal className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('right')}
                  title="Alinear derecha"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignEndHorizontal className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('top')}
                  title="Alinear arriba"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignStartVertical className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('center-v')}
                  title="Centrar verticalmente"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignCenterVertical className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 2}
                  onClick={() => props.onAlign('bottom')}
                  title="Alinear abajo"
                  className="p-2 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 flex justify-center"
                >
                  <AlignEndVertical className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Distribuir uniformemente (≥ 3 objetos)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={selectedIds.length < 3}
                  onClick={() => props.onDistribute('horizontal')}
                  className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  Horizontalmente
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length < 3}
                  onClick={() => props.onDistribute('vertical')}
                  className="px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
                >
                  Verticalmente
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});

