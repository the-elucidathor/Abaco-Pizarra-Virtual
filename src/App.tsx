import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopBar } from './components/TopBar';
import { BoardTabs } from './components/BoardTabs';
import { LeftToolbar } from './components/LeftToolbar';
import { RightInspector } from './components/RightInspector';
import { BottomBar } from './components/BottomBar';
import { CanvasStage } from './components/CanvasStage';
import { EquationRibbonBar } from './components/EquationRibbonBar';
import { FillRibbonBar } from './components/FillRibbonBar';
import { TableStatusBar, TableToolbar } from './components/TableToolbar';
import { TextRibbonBar } from './components/TextRibbonBar';
import type { ExportCropRect } from './components/modals/ExportModal';
import type {
  ArrayModalKind,
  ArrayModalSubmitPayload,
} from './components/modals/ArrayModal';
import type { NewBoardModalResult } from './components/modals/NewBoardModal';

// OPT: 1.1 — Carga diferida (code splitting) de modales pesados para reducir el bundle inicial
const EquationEditorModal = lazy(() =>
  import('./components/modals/EquationEditorModal').then((m) => ({
    default: m.EquationEditorModal,
  }))
);
const GraphEditorModal = lazy(() =>
  import('./components/modals/GraphEditorModal').then((m) => ({
    default: m.GraphEditorModal,
  }))
);
const ProjectManagerModal = lazy(() =>
  import('./components/modals/ProjectManagerModal').then((m) => ({
    default: m.ProjectManagerModal,
  }))
);
const ExportModal = lazy(() =>
  import('./components/modals/ExportModal').then((m) => ({
    default: m.ExportModal,
  }))
);
const SettingsModal = lazy(() =>
  import('./components/modals/SettingsModal').then((m) => ({
    default: m.SettingsModal,
  }))
);
const ArrayModal = lazy(() =>
  import('./components/modals/ArrayModal').then((m) => ({
    default: m.ArrayModal,
  }))
);
const NewBoardModal = lazy(() =>
  import('./components/modals/NewBoardModal').then((m) => ({
    default: m.NewBoardModal,
  }))
);
const SaveBlockModal = lazy(() =>
  import('./components/blocks/SaveBlockModal').then((m) => ({
    default: m.SaveBlockModal,
  }))
);
const LayerManagerModal = lazy(() =>
  import('./components/modals/LayerManagerModal').then((m) => ({
    default: m.LayerManagerModal,
  }))
);
import {
  DEFAULT_TOOL_OPTIONS,
  createEmptyBoard,
  createNewProject,
  createStarterProject,
} from './data/defaultTemplates';
import {
  MAX_SHEETS_PER_BOARD,
  computeCenteredViewportForPage,
  computePageFrameGeometry,
  findClosestSheetIndexForWorldY,
  findSheetIndexForObject,
  getSheetStridePx,
  getSheetY,
  getTotalSheetsHeight,
  isFixedSizeBoard,
  normalizarAjustesHoja,
  normalizarHojas,
} from './utils/boardSizes';
import {
  getLastOpenedProjectId,
  listProjectSummaries,
  loadProject,
  loadSettings,
  loadSheetWheelHintDismissed,
  saveProject,
  saveProjectDetailed,
  saveProjectViewportCacheSync,
  saveSettings,
  saveSheetWheelHintDismissed,
} from './services/storageService';
import {
  type PreparedBlockDraft,
  canSaveSelectionAsBlock,
  deleteCustomBlock,
  instantiateCustomBlockForBoard,
  listCustomBlocks,
  prepareBlockDraftFromSelection,
  renameCustomBlock,
  saveCustomBlock,
} from './services/customBlocksService';
import type {
  AppSettings,
  Board,
  BoardSheet,
  CanvasObject,
  CustomBlockRecord,
  DocumentObject,
  EquationObject,
  FillConfig,
  GraphObject,
  GroupRecord,
  Layer,
  LayerGroup,
  LineKind,
  LineObject,
  MatrixGroupKind,
  Point2D,
  ShapeObject,
  TableObject,
  TextObject,
  ToolId,
  ToolOptions,
  WhiteboardProject,
} from './types/whiteboard';
import {
  LINE_QUICK_VARIANTS,
  type LineQuickVariantId,
  getDefaultCapsForLineKind,
  syncLineKindAndStrokeStyle,
} from './utils/lineCaps';
import type {
  ActiveInlineEquationSession,
  InlineEquationRequest,
  RichTextEditorHandle,
} from './components/RichTextEditor';
import type { EquationNodeEditorHandle } from './components/nodes/EquationNodeView';
import {
  createQuickMarkerBundle,
  type QuickMarkerKind,
} from './utils/quickMarkers';
import { SAFE_MODE_BOOT_KEY } from './components/AppErrorBoundary';
import {
  type SelectionStyleSummary,
  applyAlignToAllParagraphs,
  applyStyleToAllParagraphs,
  convertProjectToSafeMode,
  createParagraphsFromPlainText,
  ensureTextParagraphs,
  getCaretRunStyle,
  getDefaultRunStyle,
  repairCorruptedTextObject,
  replaceRangeWithMathRun,
  resolveRunStyle,
  syncTextObjectFromParagraphs,
  validateAndNormalizeProject,
} from './utils/richText';
import {
  type TableCellCoord,
  type TableCellFormatSnapshot,
  type TableRangeClipboardData,
  addTableCol,
  addTableRow,
  applyCellFormatSnapshot,
  applyFormattingToTableCells,
  applyTableBorderPreset,
  applyTablePreset,
  autoFitAllTableColsAndRows,
  autoFitTableColWidth,
  autoFitTableRowHeight,
  captureCellFormatSnapshot,
  clearTableCellsContent,
  copyTableCellsRange,
  createTableObject,
  createTableObjectFromMatrix,
  duplicateTableRange,
  duplicateWholeTable,
  getTableCellsBatchSummary,
  hideTableCols,
  hideTableRows,
  mergeTableCells,
  moveTableCol,
  moveTableRow,
  normalizarTabla,
  parseClipboardTabularMatrix,
  pasteTableRangeClipboard,
  pasteTabularTextIntoTable,
  removeTableCols,
  removeTableRows,
  renameTable,
  setTableAutoFitContent,
  setTableCellRawValue,
  setTableCellsNumberFormat,
  setTableCellsWrapText,
  setTableColWidth,
  setTableColsWidth,
  setTableFrozenPanes,
  setTableRowHeight,
  setTableRowsHeight,
  setTableShowGridlines,
  showTableCols,
  showTableRows,
  sortTableByColumn,
  stepTableCellsDecimals,
  toggleTableCellsThousands,
  unmergeTableCells,
  updateTableCellParagraphs,
  updateTablePrintConfig,
} from './utils/tableUtils';
import { exportTableToPdf } from './utils/exportEngine';
import { getRememberedTextLang } from './utils/spellcheck/personalDictionary';
import {
  createPastedTextObject,
  extractCleanTextFromClipboard,
} from './utils/clipboardTextPaste';
import { clamp, formatDateTime, getObjectsBoundingBox, uid } from './utils/id';
import {
  type MathCursor,
  type MathSelectionRange,
  applySnippetAtCursor,
  applyStyleToLatexSelection,
  getInitialEditCursor,
  jumpToNextSlotCursor,
} from './utils/latexEditorEngine';
import { CadCommandBar } from './components/CadCommandBar';
import {
  type CadCommandId,
  type CadDraftingConfig,
  type CadResolvedCursor,
  type CadSessionState,
  type CadSnapKind,
  type PathArraySessionOptions,
  DEFAULT_CAD_CONFIG,
  FEATURE_TRACKING_ENABLED,
  INITIAL_CAD_SESSION,
} from './types/cad';
import { cadDistToWorldDist } from './utils/cad/cadCoords';
import { recomputeAssociativeDimensions } from './utils/cad/cadDimensions';
import {
  addObjectsToGroup,
  cloneObjectsWithGroupTree,
  createGroupFromSelection,
  dissolveSpecificGroup,
  ensureGroupsArray,
  getGroupMemberObjects,
  pruneEmptyGroups,
  removeObjectsFromGroup,
  renameGroup,
  translateCanvasObject,
  ungroupTopLevelSelection,
} from './utils/cad/cadGroups';
import {
  type EndpointAlignMode,
  alignSelectedGeometricEndpoints,
  createPolylineFromSelectedSegments,
  getObjectsWorldBoundingBox,
  joinCompatibleSegments,
  rotateCanvasObjectAroundPivot,
} from './utils/cad/cadTransform';
import {
  type ParametricArrayParamsInput,
  createParametricMatrix,
  extractWorldPathPoints,
  findTopLevelMatrixGroupForSelection,
  updateParametricMatrixGroup,
} from './utils/cad/cadArrays';
import {
  type CadCommandEffect,
  applyCadPointPick,
  executeCadCommandText,
  finishOrCloseCadSession,
  startCadCommandSession,
} from './utils/cad/cadSessionController';
import type { CadCatalogItem } from './utils/cad/cadCommandCatalog';
import type { CanvasContextActions } from './components/CanvasContextMenu';
import { computeSweptEraserResult } from './utils/partialEraser';
import { computeCadTrimSweepStep } from './utils/cad/cadCutExtend';
import {
  DEFAULT_FILL_CONFIG,
  normalizeFillConfig,
  resolveEffectiveShapeFillConfig,
  resolveShapeLayerColor,
} from './utils/fillUtils';
import {
  buildFillShapeFromFace,
  detectClosedRegionsFromSelection,
} from './utils/cad/cadRegionFill';
import {
  deriveCustomThemeTokens,
  getEffectiveBoardColors,
  isDarkThemePreset,
  resolveAdaptiveDrawColorForBoardBg,
} from './utils/themePalette';
import { PerfMonitorHud } from './components/PerfMonitorHud';
import { isOptEnabled } from './utils/optFlags';
import { publishCursorWorld } from './utils/cursorBus';
import { type BoardHistorySnapshot, captureBoardHistorySnapshot } from './utils/historySnapshot';
import {
  cloneClipboardEntriesForPaste,
  getInternalClipboard,
  getInternalClipboardMeta,
  hasInternalClipboard,
  markInternalClipboardBlurred,
  markSystemClipboardPreferred,
  setInternalClipboard,
} from './utils/internalClipboard';
import {
  SYSTEM_DEFAULT_LAYER_OPACITY,
  SYSTEM_DEFAULT_LAYER_STROKE_STYLE,
  SYSTEM_DEFAULT_LAYER_STROKE_WIDTH,
  buildEffectiveLayerMap,
  clearObjectByLayerFlag,
  duplicateLayerInBoard,
  getEffectiveToolByLayer,
  getNextUniqueGroupName,
  getNextUniqueLayerName,
  isDuplicateLayerGroupName,
  isDuplicateLayerName,
  isObjectEffectivelyLocked,
  isObjectLayerVisible,
  normalizeLayerName,
  resolveLayerDisplayColor,
  resolveLayerOpacity,
} from './utils/layerUtils';

// OPT: 1.1 — Carga diferida del lanzador rápido de comandos
const QuickCommandHud = lazy(() =>
  import('./components/QuickCommandHud').then((m) => ({
    default: m.QuickCommandHud,
  }))
);

const STATIC_CURSOR_ORIGIN: Point2D = { x: 0, y: 0 }; // OPT: 2.6
const CAD_CONFIG_STORAGE_KEY = 'abaco_cad_config_v1';

function loadCadConfig(): CadDraftingConfig {
  try {
    const raw = localStorage.getItem(CAD_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_CAD_CONFIG;
    const parsed = JSON.parse(raw) as Partial<CadDraftingConfig>;
    const rawMaxPts = Number(parsed.trackingMaxPoints);
    const rawTolPx = Number(parsed.trackingTolerancePx);
    return {
      ...DEFAULT_CAD_CONFIG,
      ...parsed,
      trackingEnabled:
        typeof parsed.trackingEnabled === 'boolean'
          ? parsed.trackingEnabled
          : DEFAULT_CAD_CONFIG.trackingEnabled,
      trackingMode:
        parsed.trackingMode === 'acquire' || parsed.trackingMode === 'auto'
          ? parsed.trackingMode
          : DEFAULT_CAD_CONFIG.trackingMode,
      trackingShowPolarAngles:
        typeof parsed.trackingShowPolarAngles === 'boolean'
          ? parsed.trackingShowPolarAngles
          : DEFAULT_CAD_CONFIG.trackingShowPolarAngles,
      trackingMaxPoints: Number.isFinite(rawMaxPts)
        ? Math.min(5, Math.max(1, Math.round(rawMaxPts)))
        : DEFAULT_CAD_CONFIG.trackingMaxPoints,
      trackingTolerancePx: Number.isFinite(rawTolPx)
        ? Math.min(20, Math.max(4, Math.round(rawTolPx)))
        : DEFAULT_CAD_CONFIG.trackingTolerancePx,
      trackingSnapFreehand:
        typeof parsed.trackingSnapFreehand === 'boolean'
          ? parsed.trackingSnapFreehand
          : DEFAULT_CAD_CONFIG.trackingSnapFreehand,
      osnapModes: {
        ...DEFAULT_CAD_CONFIG.osnapModes,
        ...(parsed.osnapModes || {}),
      },
    };
  } catch {
    return DEFAULT_CAD_CONFIG;
  }
}

async function computeImageBlobDigest(blob: Blob): Promise<string> {
  try {
    const buf = await blob.arrayBuffer();
    const bytes = new Uint8Array(buf);
    let hash = 2166136261;
    const step = Math.max(1, Math.floor(bytes.length / 4096));
    for (let i = 0; i < bytes.length; i += step) {
      hash ^= bytes[i];
      hash = Math.imul(hash, 16777619);
    }
    return `${blob.size}:${(hash >>> 0).toString(16)}`;
  } catch {
    return `${blob.size}:${blob.type}`;
  }
}

export default function App() {
  const [project, setProject] = useState<WhiteboardProject>(() =>
    validateAndNormalizeProject(createStarterProject()).project
  );
  const [loadingInit, setLoadingInit] = useState(true);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [activeTool, setActiveTool] = useState<ToolId>('select');
  const [toolOptions, setToolOptions] = useState<ToolOptions>(() => {
    const initSettings = loadSettings();
    const initialInk = getEffectiveBoardColors(
      initSettings.theme,
      initSettings.canvasBgMode,
      initSettings.canvasBgCustomColor,
      initSettings.customThemeColors
    ).defaultInk;
    return {
      ...DEFAULT_TOOL_OPTIONS,
      penColor: initialInk,
      shapeStrokeColor: initialInk,
      textColor: initialInk,
    };
  });
  const [cadConfig, setCadConfig] = useState<CadDraftingConfig>(() => loadCadConfig());
  const [cadSession, setCadSession] = useState<CadSessionState>(INITIAL_CAD_SESSION);
  const [cadInputValue, setCadInputValue] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  // V1.11.8-1 / V1.11.8-9: Portapapeles interno persistente a nivel de módulo y rastreo de puntero por ref sin useState
  const [clipboardRevision, setClipboardRevision] = useState(0);
  const canPasteInternal = useMemo(() => {
    void clipboardRevision;
    return hasInternalClipboard();
  }, [clipboardRevision]);
  const lastCanvasCursorWorldRef = useRef<Point2D | null>(null);
  const lastCanvasClickWorldRef = useRef<Point2D | null>(null);
  const contextMenuWorldRef = useRef<Point2D | null>(null);
  const handleCursorWorldChange = useCallback((pt: Point2D | null) => {
    lastCanvasCursorWorldRef.current = pt;
  }, []);
  const handleCanvasClickWorldPos = useCallback((pt: Point2D) => {
    lastCanvasClickWorldRef.current = pt;
  }, []);
  const handleContextMenuWorldPos = useCallback((pt: Point2D | null) => {
    contextMenuWorldRef.current = pt;
  }, []);
  // V1.11.9-fix: Callback estable para evitar re-renders o reinicios de interacción en CanvasStage
  const handleResolvedCursorChange = useCallback((cursor: CadResolvedCursor | null) => {
    lastResolvedCursorRef.current = cursor;
  }, []);
  const lastSeenImageDigestRef = useRef<{ digest: string; seenAt: number } | null>(null);
  const [cursorWorld, setCursorWorld] = useState<Point2D>({ x: 0, y: 0 });
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving' | 'unsaved'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(Date.now());
  const [leftCollapsed, setLeftCollapsed] = useState(false);
  const [rightCollapsed, setRightCollapsed] = useState(false);
  const [bottomBarsCollapsed, setBottomBarsCollapsed] = useState(false);
  const [autoTransparentPanels, setAutoTransparentPanels] = useState(false);
  const [cleanWorkMode, setCleanWorkMode] = useState(false);
  const [pointerOverCanvas, setPointerOverCanvas] = useState(false);
  const [panelHovered, setPanelHovered] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorToast, setErrorToast] = useState<string | null>(null);
  const [noticeToast, setNoticeToast] = useState<string | null>(null);
  const [sheetWheelHintVisible, setSheetWheelHintVisible] = useState(false);
  const sheetWheelHintTriggeredRef = useRef(false);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [editingEquationId, setEditingEquationId] = useState<string | null>(null);
  const [activeInlineEquation, setActiveInlineEquation] = useState<{
    objId: string;
    session: ActiveInlineEquationSession;
  } | null>(null);
  const [editingDimensionId, setEditingDimensionId] = useState<string | null>(null);
  const [editingTableCell, setEditingTableCell] = useState<{
    objectId: string;
    r: number;
    c: number;
  } | null>(null);
  const [pendingTableSize, setPendingTableSize] = useState<{
    rows: number;
    cols: number;
  } | null>(null);
  // V1.11.10-4: Marcador rápido pendiente de colocación con 1 clic en el lienzo
  const [pendingMarkerKind, setPendingMarkerKind] = useState<QuickMarkerKind | null>(null);
  const [equationCursor, setEquationCursor] = useState<MathCursor>({ path: [], offset: 0 });
  // V1.11.8-7d / V1.11.8-8: Subselección en editor de ecuaciones e instantánea para vista previa de color en cinta
  const [equationSelection, setEquationSelection] = useState<MathSelectionRange | null>(null);
  const eqRibbonColorSnapRef = useRef<CanvasObject[] | null>(null);
  // V1.11.9-18 / V1.11.9-19: Cinta de texto, instantánea de color y desplazamiento mínimo sin salto de lienzo
  const textRibbonColorSnapRef = useRef<TextObject['paragraphs'] | null>(null);
  const topRibbonOverlayRef = useRef<HTMLDivElement | null>(null);
  const lastRibbonPanKeyRef = useRef<string | null>(null);
  // V1.11.17 — Bloque 4: Barra contextual de Relleno / Sombreado (F)
  const [fillOpenContourNotice, setFillOpenContourNotice] = useState(false);
  const fillRibbonPreviewSnapRef = useRef<CanvasObject[] | null>(null);
  const fillEditSessionSnapRef = useRef<{
    idsKey: string;
    objects: CanvasObject[];
    undoLen: number;
  } | null>(null);
  // V1.11.9-5: Temporizador para agrupar ráfagas de movimiento con flechas (<600 ms) en 1 paso de historial
  const arrowBurstTimerRef = useRef<number | null>(null);
  const arrowBurstActiveRef = useRef(false);
  const [areaExportMode, setAreaExportMode] = useState(false);
  const [exportAreaRect, setExportAreaRect] = useState<ExportCropRect | null>(null);
  const [arrayModal, setArrayModal] = useState<{
    open: boolean;
    kind: ArrayModalKind;
    editingGroupId?: string | null;
  }>({ open: false, kind: 'rect', editingGroupId: null });
  const [arrayPickMode, setArrayPickMode] = useState<
    | 'polar-center'
    | 'path-object'
    | 'path-base-point'
    | 'path-draw-line'
    | 'select-objects'
    | null
  >(null);
  const [pickedPolarCenterWorld, setPickedPolarCenterWorld] = useState<Point2D | null>(null);
  const [pickedPathId, setPickedPathId] = useState<string | null>(null);
  const [pickedPathBasePointWorld, setPickedPathBasePointWorld] = useState<Point2D | null>(null);
  const [livePathArrayDraft, setLivePathArrayDraft] = useState<PathArraySessionOptions | null>(
    null
  );
  const matrixModalEditSnapSavedRef = useRef(false);
  const matrixInspectorPickGroupIdRef = useRef<string | null>(null);

  // Multi-sheet state (v1.11.2)
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [deleteSheetConfirm, setDeleteSheetConfirm] = useState<{
    sheetIndex: number;
    sheetNumber: number;
    ownedCount: number;
  } | null>(null);

  // History per board (objects + nested groups + sheets atomically)
  const [undoStack, setUndoStack] = useState<BoardHistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<BoardHistorySnapshot[]>([]);
  const undoStackRef = useRef<BoardHistorySnapshot[]>(undoStack);
  undoStackRef.current = undoStack;

  // Modals
  const [equationModal, setEquationModal] = useState<{
    open: boolean;
    editing?: EquationObject | null;
  }>({ open: false });
  const [inlineTextEquationModal, setInlineTextEquationModal] = useState<{
    objId: string;
    req: InlineEquationRequest;
  } | null>(null);
  const [graphModal, setGraphModal] = useState<{
    open: boolean;
    editing?: GraphObject | null;
  }>({ open: false });
  const [showProjectManager, setShowProjectManager] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showLayerManagerModal, setShowLayerManagerModal] = useState(false);
  const [newBoardModal, setNewBoardModal] = useState<{
    open: boolean;
    mode: 'board' | 'project';
    folderId?: string;
  }>({ open: false, mode: 'board' });
  const [customBlocks, setCustomBlocks] = useState<CustomBlockRecord[]>([]);
  const [saveBlockModal, setSaveBlockModal] = useState<{
    open: boolean;
    draft: PreparedBlockDraft | null;
  }>({ open: false, draft: null });

  const [inspectorTab, setInspectorTab] = useState<'props' | 'layers' | 'arrange'>('props');
  const [quickCmdOpen, setQuickCmdOpen] = useState(false);
  const [quickCmdAnchor, setQuickCmdAnchor] = useState<Point2D | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const equationInputRef = useRef<HTMLInputElement | null>(null);
  // V1.11.10-1: Referencia imperativa al editor en línea de ecuación para Ctrl+Z/Ctrl+Y interno y puntos de control
  const equationEditorRef = useRef<EquationNodeEditorHandle | null>(null);
  const activeRichTextEditorRef = useRef<RichTextEditorHandle | null>(null);
  const [richTextSummary, setRichTextSummary] = useState<SelectionStyleSummary | null>(null);
  const [selectedTableCellsByTableId, setSelectedTableCellsByTableId] = useState<
    Record<string, TableCellCoord[]>
  >({});
  const [clearTableCellSelVersion, setClearTableCellSelVersion] = useState(0);
  const [externalTableSelSync, setExternalTableSelSync] = useState<{
    tableId: string;
    cells: TableCellCoord[];
    version: number;
  } | null>(null);
  const [tableCellClipboard, setTableCellClipboard] = useState<{
    data: TableRangeClipboardData;
    copiedAt: number;
  } | null>(null);
  const tableCellClipboardRef = useRef<{
    data: TableRangeClipboardData;
    copiedAt: number;
  } | null>(null);
  tableCellClipboardRef.current = tableCellClipboard;
  const [tableFormatPainter, setTableFormatPainter] = useState<TableCellFormatSnapshot | null>(null);
  const [tableFindOpenVersion, setTableFindOpenVersion] = useState(0);
  const cadInputRef = useRef<HTMLInputElement | null>(null);
  const savedGridPatternRef = useRef<Board['backgroundPattern']>('grid');
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  // V1.11.10-12: Selector dedicado para importar tablas desde CSV / TSV / XLSX
  const tableImportInputRef = useRef<HTMLInputElement | null>(null);
  const pizarraOpenInputRef = useRef<HTMLInputElement | null>(null);
  const insertTableFromMatrixRef = useRef<
    ((matrix: string[][], targetWorld?: Point2D | null) => void) | null
  >(null);
  const processIncomingFilesRef = useRef<
    ((files: FileList | File[], worldX?: number, worldY?: number, options?: { preferTable?: boolean }) => Promise<void>) | null
  >(null);
  const insertPastedClipboardTextRef = useRef<
    ((rawPlainText: string, rawHtmlText: string, options?: { plainOnly?: boolean; targetWorld?: Point2D | null }) => boolean) | null
  >(null);
  const lastPointerStageRef = useRef<Point2D | null>(null);
  const lastResolvedCursorRef = useRef<CadResolvedCursor | null>(null);
  const cursorWorldRef = useRef<Point2D>({ x: 0, y: 0 }); // OPT: 2.6
  const projectRef = useRef(project);
  projectRef.current = project;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const dirtyRef = useRef(false);
  const viewportDirtyRef = useRef(false);
  const isCanvasInteractingRef = useRef(false); // OPT: 1.2
  const autoSaveDebounceTimerRef = useRef<number | null>(null); // OPT: 1.2
  const viewportPersistTimerRef = useRef<number | null>(null);
  const viewportAnimRafRef = useRef<number | null>(null);
  const prevEffectiveBoardRef = useRef({
    key: `${settings.theme}|${settings.canvasBgMode}|${settings.canvasBgCustomColor}|${settings.customThemeColors?.background ?? ''}|${settings.customThemeColors?.accent ?? ''}|${settings.customThemeColors?.text ?? ''}`,
    defaultInk: getEffectiveBoardColors(
      settings.theme,
      settings.canvasBgMode,
      settings.canvasBgCustomColor,
      settings.customThemeColors
    ).defaultInk,
  });
  const eraserSnapshotRef = useRef<{
    objects: CanvasObject[];
    groups: GroupRecord[];
  } | null>(null);
  const eraserModifiedRef = useRef(false);
  const cutSweepSnapshotRef = useRef<{
    objects: CanvasObject[];
    groups: GroupRecord[];
  } | null>(null);
  const cutSweepModifiedRef = useRef(false);

  // V1.11.8-14: Sincroniza tema de interfaz (incluyendo tokens CSS dinámicos del tema Personalizado con contraste WCAG),
  // color efectivo del lienzo y tintas predeterminadas.
  useEffect(() => {
    const rootEl = document.documentElement;
    rootEl.dataset.theme = settings.theme;
    rootEl.classList.toggle(
      'dark',
      isDarkThemePreset(settings.theme, settings.customThemeColors)
    );

    const customTokens = deriveCustomThemeTokens(settings.customThemeColors);
    const cssVarKeys = Object.keys(customTokens.cssVars) as Array<
      keyof typeof customTokens.cssVars
    >;
    if (settings.theme === 'custom') {
      for (const k of cssVarKeys) {
        rootEl.style.setProperty(k, customTokens.cssVars[k]);
      }
    } else {
      for (const k of cssVarKeys) {
        rootEl.style.removeProperty(k);
      }
    }

    saveSettings(settings);

    const nextKey = `${settings.theme}|${settings.canvasBgMode}|${settings.canvasBgCustomColor}|${settings.customThemeColors?.background ?? ''}|${settings.customThemeColors?.accent ?? ''}|${settings.customThemeColors?.text ?? ''}`;
    if (prevEffectiveBoardRef.current.key !== nextKey) {
      const prevInk = prevEffectiveBoardRef.current.defaultInk;
      const nextBoardColors = getEffectiveBoardColors(
        settings.theme,
        settings.canvasBgMode,
        settings.canvasBgCustomColor,
        settings.customThemeColors
      );
      prevEffectiveBoardRef.current = {
        key: nextKey,
        defaultInk: nextBoardColors.defaultInk,
      };
      setToolOptions((prev) => ({
        ...prev,
        penColor: resolveAdaptiveDrawColorForBoardBg(prev.penColor, prevInk, nextBoardColors),
        shapeStrokeColor: resolveAdaptiveDrawColorForBoardBg(
          prev.shapeStrokeColor,
          prevInk,
          nextBoardColors
        ),
        textColor: resolveAdaptiveDrawColorForBoardBg(
          prev.textColor,
          prevInk,
          nextBoardColors
        ),
      }));
    }
  }, [settings]);

  // Persist CAD configuration
  useEffect(() => {
    try {
      localStorage.setItem(CAD_CONFIG_STORAGE_KEY, JSON.stringify(cadConfig));
    } catch {
      // ignore storage quota
    }
  }, [cadConfig]);

  // Carga inicial de biblioteca global de bloques personalizados
  useEffect(() => {
    let active = true;
    void listCustomBlocks()
      .then((list) => {
        if (active) setCustomBlocks(list);
      })
      .catch(() => {
        // Ignorar fallo inicial de lectura de bloques
      });
    return () => {
      active = false;
    };
  }, []);

  // Validación previa al renderizado y recuperación automática en arranque (incluye modo seguro)
  const applyProjectValidation = useCallback((candidate: WhiteboardProject) => {
    let forceSafeMode = false;
    try {
      forceSafeMode = sessionStorage.getItem(SAFE_MODE_BOOT_KEY) === '1';
      if (forceSafeMode) sessionStorage.removeItem(SAFE_MODE_BOOT_KEY);
    } catch {
      forceSafeMode = false;
    }

    if (forceSafeMode) {
      const safeProj = convertProjectToSafeMode(candidate);
      setErrorToast('Proyecto abierto en modo seguro para proteger tu trabajo.');
      return safeProj;
    }

    const res = validateAndNormalizeProject(candidate);
    if (res.usedSafeMode) {
      setErrorToast('Se detectó un problema en el proyecto y se abrió en modo seguro.');
    } else if (res.repairedTextCount > 0) {
      setErrorToast(
        `Se normalizó el formato de ${res.repairedTextCount} cuadro(s) de texto automáticamente.`
      );
    }
    return res.project;
  }, []);

  // Manejadores globales para errores no capturados y promesas rechazadas sin derribar la interfaz
  useEffect(() => {
    const isViteHmrWsError = (msg: string, err: unknown): boolean => {
      if (/WebSocket closed without opened/i.test(msg)) return true;
      const stack = err instanceof Error ? err.stack || '' : '';
      return stack.includes('@vite/client') && /WebSocket/i.test(msg);
    };
    const onWindowError = (event: ErrorEvent) => {
      const msg = event.message || 'Error inesperado de ejecución';
      if (/ResizeObserver loop/i.test(msg) || isViteHmrWsError(msg, event.error)) return;
      console.error('[Ábaco] Error global capturado:', event.error || msg);
      setErrorToast(`Ocurrió un error (${msg}). Tus cambios recientes siguen a salvo.`);
    };
    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason =
        event.reason instanceof Error
          ? event.reason.message
          : typeof event.reason === 'string'
          ? event.reason
          : 'Operación asíncrona interrumpida';
      if (isViteHmrWsError(reason, event.reason)) {
        event.preventDefault();
        return;
      }
      console.error('[Ábaco] Promesa rechazada sin capturar:', event.reason);
      setErrorToast(`Aviso: ${reason}`);
    };
    window.addEventListener('error', onWindowError);
    window.addEventListener('unhandledrejection', onUnhandledRejection);
    return () => {
      window.removeEventListener('error', onWindowError);
      window.removeEventListener('unhandledrejection', onUnhandledRejection);
    };
  }, []);

  // Initial local session recovery
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const lastId = getLastOpenedProjectId();
        let loaded: WhiteboardProject | null = null;
        if (lastId) {
          loaded = await loadProject(lastId);
        }
        if (!loaded) {
          const summaries = await listProjectSummaries();
          if (summaries.length > 0) {
            loaded = await loadProject(summaries[0].id);
          }
        }
        if (!loaded) {
          const starter = createStarterProject();
          await saveProject(starter, true);
          loaded = starter;
        }
        if (active && loaded) {
          const validated = applyProjectValidation(loaded);
          setProject(validated);
          setLastSavedAt(validated.updatedAt);
          setSaveStatus('saved');
        }
      } catch (err) {
        console.error('[Ábaco] Error al cargar sesión inicial:', err);
        if (active) {
          const starter = validateAndNormalizeProject(createStarterProject()).project;
          setProject(starter);
          setErrorToast('Se cargó un tablero de respaldo tras un error al leer el almacenamiento.');
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [applyProjectValidation]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const activeBoard: Board = useMemo(() => {
    return (
      project.boards.find((b) => b.id === project.activeBoardId) || project.boards[0]
    );
  }, [project]);

  // V1.11.10-1: Referencia vigente del tablero activo, IDs recién creados y snapshots previos a edición para confirmar 1 paso al cerrar
  const activeBoardRef = useRef<Board>(activeBoard);
  activeBoardRef.current = activeBoard;
  const cadConfigRef = useRef<CadDraftingConfig>(cadConfig);
  cadConfigRef.current = cadConfig;
  const toolOptionsRef = useRef<ToolOptions>(toolOptions);
  toolOptionsRef.current = toolOptions;
  const editingTableCellRef = useRef(editingTableCell);
  editingTableCellRef.current = editingTableCell;
  const selectedTableCellsByTableIdRef = useRef(selectedTableCellsByTableId);
  selectedTableCellsByTableIdRef.current = selectedTableCellsByTableId;
  const tableFormatPainterRef = useRef<TableCellFormatSnapshot | null>(tableFormatPainter);
  tableFormatPainterRef.current = tableFormatPainter;
  const newlyCreatedObjectIdsRef = useRef<Set<string>>(new Set());
  const equationEditSnapRef = useRef<{
    id: string;
    isNew: boolean;
    objects: CanvasObject[];
    groups: GroupRecord[];
    initialSerialized: string;
  } | null>(null);
  const textEditSnapRef = useRef<{
    id: string;
    isNew: boolean;
    objects: CanvasObject[];
    groups: GroupRecord[];
    initialSerialized: string;
  } | null>(null);
  const tableCellEditSnapRef = useRef<{
    objectId: string;
    r: number;
    c: number;
    isNew: boolean;
    objects: CanvasObject[];
    groups: GroupRecord[];
    initialSerialized: string;
  } | null>(null);

  const selectedObjects = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const selectedSet = new Set(selectedIds);
    return activeBoard.objects.filter((o) => selectedSet.has(o.id));
  }, [activeBoard.objects, selectedIds]);
  const selectedObjectsRef = useRef<CanvasObject[]>(selectedObjects);
  selectedObjectsRef.current = selectedObjects;

  const selectedFillObjects = useMemo(() => {
    if (activeTool === 'fill' || selectedObjects.length === 0) return [];
    if (!selectedObjects.every((o): o is ShapeObject => o.type === 'shape' && Boolean(o.isFillObject))) {
      return [];
    }
    return selectedObjects;
  }, [activeTool, selectedObjects]);

  const selectedFillIdsKey = useMemo(
    () =>
      selectedFillObjects.length > 0
        ? selectedFillObjects
            .map((o) => o.id)
            .slice()
            .sort()
            .join('|')
        : '',
    [selectedFillObjects]
  );

  useEffect(() => {
    if (!selectedFillIdsKey) {
      fillEditSessionSnapRef.current = null;
      fillRibbonPreviewSnapRef.current = null;
      return;
    }
    if (
      !fillEditSessionSnapRef.current ||
      fillEditSessionSnapRef.current.idsKey !== selectedFillIdsKey
    ) {
      fillEditSessionSnapRef.current = {
        idsKey: selectedFillIdsKey,
        objects: activeBoard.objects,
        undoLen: undoStackRef.current.length,
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedFillIdsKey, activeBoard.id]);

  const selectedMatrixGroup = useMemo(
    () =>
      findTopLevelMatrixGroupForSelection(
        selectedIds,
        activeBoard.objects,
        ensureGroupsArray(activeBoard.groups)
      ),
    [selectedIds, activeBoard.objects, activeBoard.groups]
  );

  const canvasEditingTableCell = useMemo(
    () =>
      editingTableCell
        ? { r: editingTableCell.r, c: editingTableCell.c }
        : null,
    [editingTableCell]
  );

  const editingEquation = useMemo(() => {
    if (!editingEquationId) return null;
    return (
      activeBoard.objects.find(
        (o): o is EquationObject => o.id === editingEquationId && o.type === 'equation'
      ) || null
    );
  }, [activeBoard.objects, editingEquationId]);

  const editingText = useMemo(() => {
    if (!editingTextId) return null;
    return (
      activeBoard.objects.find(
        (o): o is TextObject => o.id === editingTextId && o.type === 'text'
      ) || null
    );
  }, [activeBoard.objects, editingTextId]);

  useEffect(() => {
    if (
      activeInlineEquation &&
      editingTextId !== activeInlineEquation.objId &&
      editingTableCell?.objectId !== activeInlineEquation.objId
    ) {
      setActiveInlineEquation(null);
    }
  }, [activeInlineEquation, editingTextId, editingTableCell?.objectId]);

  useEffect(() => {
    setEquationSelection(null);
    eqRibbonColorSnapRef.current = null;
  }, [editingEquationId]);

  const handleTableSelectedCellsChange = useCallback(
    (tableId: string, cells: TableCellCoord[]) => {
      setSelectedTableCellsByTableId((prev) => {
        const cur = prev[tableId] || [];
        if (
          cur.length === cells.length &&
          cur.every((pt, i) => pt.r === cells[i]?.r && pt.c === cells[i]?.c)
        ) {
          return prev;
        }
        if (cells.length === 0) {
          if (!(tableId in prev)) return prev;
          const next = { ...prev };
          delete next[tableId];
          return next;
        }
        return { ...prev, [tableId]: cells };
      });
    },
    []
  );


  // V1.11.9-19: Compensa mínimamente panY una única vez al abrir la cinta si el objeto editado quedaría tapado arriba
  useEffect(() => {
    const editingTableObj = editingTableCell
      ? activeBoard.objects.find((o) => o.id === editingTableCell.objectId) || null
      : null;
    const editedObj = editingEquation || editingText || editingTableObj;
    if (!editedObj) {
      lastRibbonPanKeyRef.current = null;
      return;
    }
    const key = `${activeBoard.id}|${editedObj.id}`;
    if (lastRibbonPanKeyRef.current === key) return;
    lastRibbonPanKeyRef.current = key;
    const raf = requestAnimationFrame(() => {
      const ribbonH = topRibbonOverlayRef.current?.offsetHeight || 56;
      const objScreenTop = editedObj.y * activeBoard.viewport.zoom + activeBoard.viewport.panY;
      if (objScreenTop < ribbonH + 8) {
        const deltaScreenY = Math.ceil(ribbonH + 8 - objScreenTop);
        mutateActiveBoard(
          (b) => ({
            ...b,
            viewport: { ...b.viewport, panY: b.viewport.panY + deltaScreenY },
          }),
          false,
          { persistViewport: true }
        );
      }
    });
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingEquationId, editingTextId, editingTableCell?.objectId, activeBoard.id]);

  const inlineRibbonEquation = useMemo<EquationObject | null>(() => {
    if (!activeInlineEquation || editingEquation) return null;
    return {
      id: `inline_${activeInlineEquation.objId}`,
      type: 'equation',
      layerId: activeBoard.activeLayerId,
      x: 0,
      y: 0,
      width: 200,
      height: 60,
      rotation: 0,
      opacity: 1,
      locked: false,
      zIndex: 0,
      latex: activeInlineEquation.session.latex,
      fontSize: activeInlineEquation.session.fontSize,
      color: activeInlineEquation.session.color,
      backgroundColor: 'transparent',
    };
  }, [activeInlineEquation, editingEquation, activeBoard.activeLayerId]);

  const activeBoardDefaultInk = useMemo(
    () =>
      getEffectiveBoardColors(
        settings.theme,
        settings.canvasBgMode,
        settings.canvasBgCustomColor,
        settings.customThemeColors
      ).defaultInk,
    [
      settings.theme,
      settings.canvasBgMode,
      settings.canvasBgCustomColor,
      settings.customThemeColors,
    ]
  );

  const activeBoardLayer = useMemo(
    () =>
      activeBoard.layers.find((l) => l.id === activeBoard.activeLayerId) ||
      activeBoard.layers[0],
    [activeBoard.layers, activeBoard.activeLayerId]
  );

  const activeLayerName = useMemo(() => {
    return activeBoardLayer?.name || 'Predeterminada';
  }, [activeBoardLayer]);

  // OPT: 1.2 — Autoguardado con debounce solo cuando dirtyRef=true y fuera de interacciones continuas
  const clearScheduledAutosave = useCallback(() => {
    if (autoSaveDebounceTimerRef.current !== null) {
      window.clearTimeout(autoSaveDebounceTimerRef.current);
      autoSaveDebounceTimerRef.current = null;
    }
  }, []);

  const clearScheduledViewportPersist = useCallback(() => {
    if (viewportPersistTimerRef.current !== null) {
      window.clearTimeout(viewportPersistTimerRef.current);
      viewportPersistTimerRef.current = null;
    }
  }, []);

  const persistViewportIfNeeded = useCallback(async () => {
    saveProjectViewportCacheSync(projectRef.current);
    if (!viewportDirtyRef.current || isCanvasInteractingRef.current) return;
    if (dirtyRef.current && !settingsRef.current.autoSaveEnabled) return;

    const alsoFlushingDirty = dirtyRef.current && settingsRef.current.autoSaveEnabled;
    viewportDirtyRef.current = false;
    if (alsoFlushingDirty) {
      dirtyRef.current = false;
    }

    try {
      const res = await saveProjectDetailed(projectRef.current, false, {
        skipVersionTrim: true,
      });
      if (!res.storageError) {
        setLastSavedAt(res.project.updatedAt);
        if (alsoFlushingDirty) {
          setSaveStatus(dirtyRef.current ? 'unsaved' : 'saved');
        }
      } else {
        viewportDirtyRef.current = true;
        if (alsoFlushingDirty) {
          dirtyRef.current = true;
          setSaveStatus('unsaved');
        }
      }
    } catch {
      viewportDirtyRef.current = true;
      if (alsoFlushingDirty) {
        dirtyRef.current = true;
      }
    }
  }, []);

  const scheduleViewportPersist = useCallback(() => {
    viewportDirtyRef.current = true;
    clearScheduledViewportPersist();
    viewportPersistTimerRef.current = window.setTimeout(() => {
      viewportPersistTimerRef.current = null;
      void persistViewportIfNeeded();
    }, 280);
  }, [clearScheduledViewportPersist, persistViewportIfNeeded]);

  const performAutosaveIfNeeded = useCallback(async () => {
    if (!settingsRef.current.autoSaveEnabled || !dirtyRef.current) return;
    if (isCanvasInteractingRef.current) return;
    setSaveStatus('saving');
    dirtyRef.current = false;
    viewportDirtyRef.current = false;
    clearScheduledViewportPersist();
    try {
      const res = await saveProjectDetailed(projectRef.current, false, {
        skipVersionTrim: true,
      });
      if (res.storageError) {
        setErrorToast(res.storageError);
        dirtyRef.current = true;
        setSaveStatus('unsaved');
      } else {
        setLastSavedAt(res.project.updatedAt);
        setSaveStatus(dirtyRef.current ? 'unsaved' : 'saved');
      }
    } catch {
      dirtyRef.current = true;
      setSaveStatus('unsaved');
    }
  }, [clearScheduledViewportPersist]);

  const flushProjectPersistence = useCallback(async () => {
    saveProjectViewportCacheSync(projectRef.current);
    clearScheduledAutosave();
    clearScheduledViewportPersist();

    if (dirtyRef.current && settingsRef.current.autoSaveEnabled) {
      dirtyRef.current = false;
      viewportDirtyRef.current = false;
      try {
        const res = await saveProjectDetailed(projectRef.current, false, {
          skipVersionTrim: true,
        });
        if (!res.storageError) {
          setLastSavedAt(res.project.updatedAt);
          setSaveStatus(dirtyRef.current ? 'unsaved' : 'saved');
        } else {
          dirtyRef.current = true;
        }
      } catch {
        dirtyRef.current = true;
      }
      return;
    }

    if (viewportDirtyRef.current && (!dirtyRef.current || settingsRef.current.autoSaveEnabled)) {
      viewportDirtyRef.current = false;
      try {
        const res = await saveProjectDetailed(projectRef.current, false, {
          skipVersionTrim: true,
        });
        if (!res.storageError) {
          setLastSavedAt(res.project.updatedAt);
        } else {
          viewportDirtyRef.current = true;
        }
      } catch {
        viewportDirtyRef.current = true;
      }
    }
  }, [clearScheduledAutosave, clearScheduledViewportPersist]);

  const scheduleDebouncedAutosave = useCallback(() => {
    clearScheduledAutosave();
    if (!settingsRef.current.autoSaveEnabled || !dirtyRef.current) return;
    const delayMs = Math.max(
      900,
      Math.min(4000, settingsRef.current.autoSaveIntervalSec * 350)
    );
    autoSaveDebounceTimerRef.current = window.setTimeout(() => {
      autoSaveDebounceTimerRef.current = null;
      void performAutosaveIfNeeded();
    }, delayMs);
  }, [clearScheduledAutosave, performAutosaveIfNeeded]);

  const markProjectDirty = useCallback(() => {
    dirtyRef.current = true;
    setSaveStatus('unsaved');
    scheduleDebouncedAutosave();
  }, [scheduleDebouncedAutosave]);

  const handleCanvasInteractionActiveChange = useCallback(
    (active: boolean) => {
      isCanvasInteractingRef.current = active;
      if (!active) {
        if (dirtyRef.current) {
          scheduleDebouncedAutosave();
        } else if (viewportDirtyRef.current) {
          scheduleViewportPersist();
        }
      }
    },
    [scheduleDebouncedAutosave, scheduleViewportPersist]
  );

  // OPT: 2.6 — Canal desacoplado de cursor (~30 Hz) sin provocar re-renders en App
  const handleCanvasCursorMove = useCallback((pt: Point2D) => {
    cursorWorldRef.current = pt;
    if (isOptEnabled('reactMemoThrottle')) {
      publishCursorWorld(pt);
    } else {
      setCursorWorld(pt);
    }
  }, []);

  const mutateActiveBoard = useCallback(
    (
      updater: (board: Board) => Board,
      markDirty = true,
      options?: { persistViewport?: boolean }
    ) => {
      // V1.11.10-1: Sincroniza inmediatamente la referencia para confirmaciones síncronas al cerrar/cambiar celda
      activeBoardRef.current = updater(activeBoardRef.current);
      setProject((prev) => ({
        ...prev,
        updatedAt: Date.now(),
        boards: prev.boards.map((b) => (b.id === prev.activeBoardId ? updater(b) : b)),
      }));
      if (markDirty) {
        markProjectDirty();
      } else if (options?.persistViewport) {
        scheduleViewportPersist();
      }
    },
    [markProjectDirty, scheduleViewportPersist]
  );

  const pushHistory = useCallback(
    (
      snapshotObjects: CanvasObject[],
      snapshotGroups?: GroupRecord[],
      snapshotSheets?: BoardSheet[]
    ) => {
      // V1.11.9-5: Cierra cualquier ráfaga de flechas activa al registrar un paso nuevo en historial
      if (arrowBurstTimerRef.current !== null) {
        window.clearTimeout(arrowBurstTimerRef.current);
        arrowBurstTimerRef.current = null;
      }
      arrowBurstActiveRef.current = false;
      // OPT: 2.7 — Captura estructural segura para evitar JSON.stringify/parse en cada trazo
      const clonedSnap = captureBoardHistorySnapshot(
        snapshotObjects,
        snapshotGroups ?? ensureGroupsArray(activeBoardRef.current.groups),
        snapshotSheets ?? activeBoardRef.current.sheets
      );
      setUndoStack((prev) => [...prev.slice(-59), clonedSnap]);
      setRedoStack([]);
    },
    []
  );

  // Auto-oculta los avisos discretos después de unos segundos
  useEffect(() => {
    if (!noticeToast) return;
    const t = setTimeout(() => setNoticeToast(null), 5000);
    return () => clearTimeout(t);
  }, [noticeToast]);

  // Escucha avisos discretos emitidos por controles tipográficos u otros subcomponentes
  useEffect(() => {
    const onAbacoNotice = (e: Event) => {
      const detail = (e as CustomEvent<{ message?: string }>).detail;
      if (detail?.message) {
        setNoticeToast(detail.message);
      }
    };
    window.addEventListener('abaco:notice', onAbacoNotice);
    return () => {
      window.removeEventListener('abaco:notice', onAbacoNotice);
      if (viewportAnimRafRef.current !== null) {
        window.cancelAnimationFrame(viewportAnimRafRef.current);
        viewportAnimRafRef.current = null;
      }
    };
  }, []);

  // OPT: 1.2 — Al activar autoguardado o cambiar de pestaña/visibilidad, programa o vacía respaldo pendiente
  useEffect(() => {
    if (!settings.autoSaveEnabled) {
      clearScheduledAutosave();
      return;
    }
    if (dirtyRef.current) {
      scheduleDebouncedAutosave();
    }
  }, [settings.autoSaveEnabled, settings.autoSaveIntervalSec, clearScheduledAutosave, scheduleDebouncedAutosave]);

  // Mantiene sincronizada la caché síncrona de zoom/pan ante cualquier cambio del proyecto
  useEffect(() => {
    if (loadingInit) return;
    saveProjectViewportCacheSync(project);
  }, [project, loadingInit]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushProjectPersistence();
      }
    };
    const onPageExit = () => {
      void flushProjectPersistence();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageExit);
    window.addEventListener('beforeunload', onPageExit);
    return () => {
      clearScheduledAutosave();
      clearScheduledViewportPersist();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageExit);
      window.removeEventListener('beforeunload', onPageExit);
    };
  }, [clearScheduledAutosave, clearScheduledViewportPersist, flushProjectPersistence]);

  const handleSaveNow = useCallback(async () => {
    clearScheduledAutosave();
    clearScheduledViewportPersist();
    setSaveStatus('saving');
    dirtyRef.current = false;
    viewportDirtyRef.current = false;
    try {
      const res = await saveProjectDetailed(projectRef.current, true);
      if (res.storageError) {
        setErrorToast(res.storageError);
        setSaveStatus('unsaved');
        return;
      }
      setLastSavedAt(res.project.updatedAt);
      setSaveStatus('saved');
      if (res.snapshotError) {
        setErrorToast(res.snapshotError);
      } else if (res.evictedSnapshots.length > 0) {
        const oldest = res.evictedSnapshots[0];
        const dateLabel =
          oldest.savedAt > 0 ? formatDateTime(oldest.savedAt) : 'fecha desconocida';
        setNoticeToast(`Se eliminó la versión más antigua (${dateLabel})`);
      }
    } catch {
      setSaveStatus('unsaved');
      setErrorToast(
        'No se pudo guardar la nueva versión en el historial. Las versiones anteriores siguen intactas.'
      );
    }
  }, [clearScheduledAutosave, clearScheduledViewportPersist]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    equationEditSnapRef.current = null;
    textEditSnapRef.current = null;
    tableCellEditSnapRef.current = null;
    newlyCreatedObjectIdsRef.current.clear();
    const previous = undoStack[undoStack.length - 1];
    // OPT: 2.7
    const currentSnap = captureBoardHistorySnapshot(
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups),
      activeBoard.sheets
    );
    setRedoStack((prev) => [...prev, currentSnap]);
    setUndoStack((prev) => prev.slice(0, -1));
    mutateActiveBoard((b) => ({
      ...b,
      objects: previous.objects,
      groups: previous.groups,
      ...(previous.sheets !== undefined ? { sheets: previous.sheets } : {}),
    }));
    if (editingTextId && previous.objects.some((o) => o.id === editingTextId)) {
      setSelectedIds([editingTextId]);
    } else {
      setEditingTextId(null);
      setSelectedIds([]);
    }
    setEditingEquationId((prev) =>
      prev && previous.objects.some((o) => o.id === prev) ? prev : null
    );
    setEditingTableCell((prev) =>
      prev && previous.objects.some((o) => o.id === prev.objectId) ? prev : null
    );
    setEditingDimensionId(null);
  }, [undoStack, activeBoard.objects, activeBoard.groups, activeBoard.sheets, mutateActiveBoard, editingTextId]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    equationEditSnapRef.current = null;
    textEditSnapRef.current = null;
    tableCellEditSnapRef.current = null;
    newlyCreatedObjectIdsRef.current.clear();
    const next = redoStack[redoStack.length - 1];
    // OPT: 2.7
    const currentSnap = captureBoardHistorySnapshot(
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups),
      activeBoard.sheets
    );
    setUndoStack((prev) => [...prev, currentSnap]);
    setRedoStack((prev) => prev.slice(0, -1));
    mutateActiveBoard((b) => ({
      ...b,
      objects: next.objects,
      groups: next.groups,
      ...(next.sheets !== undefined ? { sheets: next.sheets } : {}),
    }));
    if (editingTextId && next.objects.some((o) => o.id === editingTextId)) {
      setSelectedIds([editingTextId]);
    } else {
      setEditingTextId(null);
      setSelectedIds([]);
    }
    setEditingEquationId((prev) =>
      prev && next.objects.some((o) => o.id === prev) ? prev : null
    );
    setEditingTableCell((prev) =>
      prev && next.objects.some((o) => o.id === prev.objectId) ? prev : null
    );
    setEditingDimensionId(null);
  }, [redoStack, activeBoard.objects, activeBoard.groups, activeBoard.sheets, mutateActiveBoard, editingTextId]);

  const handleAddObject = useCallback(
    (obj: CanvasObject) => {
      // V1.11.10-1: Marca objetos recién creados para no duplicar la entrada en historial al cerrar su edición inicial
      newlyCreatedObjectIdsRef.current.add(obj.id);
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions([...b.objects, obj], cadConfig),
      }));
    },
    [activeBoard.objects, activeBoard.groups, cadConfig, mutateActiveBoard, pushHistory]
  );

  const handleUpdateObjects = useCallback(
    (ids: string[], updater: (obj: CanvasObject) => CanvasObject, recordHistory = true) => {
      if (ids.length === 0) return;
      if (recordHistory) {
        const currentBoard = activeBoardRef.current;
        pushHistory(currentBoard.objects, currentBoard.groups, currentBoard.sheets);
      }
      const idSet = new Set(ids);
      const currentCadConfig = cadConfigRef.current;
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions(
          b.objects.map((o) => (idSet.has(o.id) ? updater(o) : o)),
          currentCadConfig
        ),
      }));
    },
    [mutateActiveBoard, pushHistory]
  );

  const pushTableSelectionSync = useCallback((tableId: string, cells: TableCellCoord[]) => {
    setSelectedTableCellsByTableId((prev) => ({ ...prev, [tableId]: cells }));
    setExternalTableSelSync((prev) => ({
      tableId,
      cells,
      version: (prev?.version ?? 0) + 1,
    }));
  }, []);

  const handleTableCopyCells = useCallback(
    (tableId: string, coords: TableCellCoord[]) => {
      const tbl = activeBoardRef.current.objects.find(
        (o): o is TableObject => o.id === tableId && o.type === 'table'
      );
      if (!tbl || coords.length === 0) return;
      const clip = copyTableCellsRange(tbl, coords);
      if (!clip) return;
      const payload = { data: clip, copiedAt: Date.now() };
      tableCellClipboardRef.current = payload;
      setTableCellClipboard(payload);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(clip.tsv).catch(() => {});
      }
    },
    []
  );

  const handleTableCutCells = useCallback(
    (tableId: string, coords: TableCellCoord[]) => {
      const tbl = activeBoardRef.current.objects.find(
        (o): o is TableObject => o.id === tableId && o.type === 'table'
      );
      if (!tbl || coords.length === 0) return;
      const clip = copyTableCellsRange(tbl, coords);
      if (!clip) return;
      const payload = { data: clip, copiedAt: Date.now() };
      tableCellClipboardRef.current = payload;
      setTableCellClipboard(payload);
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(clip.tsv).catch(() => {});
      }
      handleUpdateObjects(
        [tableId],
        (o) => clearTableCellsContent(o as TableObject, coords),
        true
      );
    },
    [handleUpdateObjects]
  );

  const handleTablePasteCells = useCallback(
    (tableId: string, target: TableCellCoord) => {
      const clip = tableCellClipboardRef.current?.data;
      if (!clip) return;
      const tbl = activeBoardRef.current.objects.find(
        (o): o is TableObject => o.id === tableId && o.type === 'table'
      );
      if (!tbl) return;
      const res = pasteTableRangeClipboard(tbl, target.r, target.c, clip);
      handleUpdateObjects([tableId], () => res.table, true);
      if (res.pastedCoords.length > 0) {
        pushTableSelectionSync(tableId, res.pastedCoords);
      }
    },
    [handleUpdateObjects, pushTableSelectionSync]
  );

  const handleToggleTableFormatPainter = useCallback(() => {
    if (tableFormatPainterRef.current) {
      tableFormatPainterRef.current = null;
      setTableFormatPainter(null);
      return;
    }
    const currentSelectedObjects = selectedObjectsRef.current;
    const selTbl =
      currentSelectedObjects.length === 1 && currentSelectedObjects[0].type === 'table'
        ? (currentSelectedObjects[0] as TableObject)
        : null;
    if (!selTbl) {
      tableFormatPainterRef.current = null;
      setTableFormatPainter(null);
      return;
    }
    const latestTbl =
      activeBoardRef.current.objects.find(
        (o): o is TableObject => o.id === selTbl.id && o.type === 'table'
      ) ?? selTbl;
    const coords = selectedTableCellsByTableIdRef.current[latestTbl.id] || [];
    const curEditCell = editingTableCellRef.current;
    const pt =
      curEditCell?.objectId === latestTbl.id
        ? { r: curEditCell.r, c: curEditCell.c }
        : coords[0] || { r: 0, c: 0 };
    const nextSnap = captureCellFormatSnapshot(latestTbl, pt);
    tableFormatPainterRef.current = nextSnap;
    setTableFormatPainter(nextSnap);
  }, []);

  const handleTableApplyFormatPainter = useCallback(
    (tableId: string, coords: TableCellCoord[]) => {
      const snap = tableFormatPainterRef.current;
      if (!snap || coords.length === 0) return;
      handleUpdateObjects(
        [tableId],
        (o) => applyCellFormatSnapshot(o as TableObject, coords, snap),
        true
      );
      tableFormatPainterRef.current = null;
      setTableFormatPainter(null);
    },
    [handleUpdateObjects]
  );

  const handleDeleteObjects = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const idSet = new Set(ids);
      const { layerMap } = buildEffectiveLayerMap(activeBoard);
      const removable = activeBoard.objects.filter(
        (o) => idSet.has(o.id) && !isObjectEffectivelyLocked(o, layerMap)
      );
      if (removable.length === 0) return;
      const removeSet = new Set(removable.map((r) => r.id));
      // V1.11.9-7: Elimina automáticamente cotas desbloqueadas asociadas a los objetos borrados en la misma acción
      for (const o of activeBoard.objects) {
        if (o.type !== 'dimension' || removeSet.has(o.id)) continue;
        if (isObjectEffectivelyLocked(o, layerMap)) continue;
        if (
          (o.anchor1 && removeSet.has(o.anchor1.objectId)) ||
          (o.anchor2 && removeSet.has(o.anchor2.objectId)) ||
          (o.anchor3 && removeSet.has(o.anchor3.objectId))
        ) {
          removeSet.add(o.id);
        }
      }
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => {
        const remaining = recomputeAssociativeDimensions(
          b.objects.filter((o) => !removeSet.has(o.id)),
          cadConfig
        );
        return {
          ...b,
          objects: remaining,
          groups: pruneEmptyGroups(remaining, ensureGroupsArray(b.groups)),
        };
      });
      setSelectedIds((prev) => prev.filter((id) => !removeSet.has(id)));
      if (equationEditSnapRef.current && removeSet.has(equationEditSnapRef.current.id)) {
        equationEditSnapRef.current = null;
      }
      if (textEditSnapRef.current && removeSet.has(textEditSnapRef.current.id)) {
        textEditSnapRef.current = null;
      }
      if (tableCellEditSnapRef.current && removeSet.has(tableCellEditSnapRef.current.objectId)) {
        tableCellEditSnapRef.current = null;
      }
      setEditingTextId((prev) => (prev && removeSet.has(prev) ? null : prev));
      setEditingEquationId((prev) => (prev && removeSet.has(prev) ? null : prev));
      setEditingDimensionId((prev) => (prev && removeSet.has(prev) ? null : prev));
      setEditingTableCell((prev) => (prev && removeSet.has(prev.objectId) ? null : prev));
    },
    [
      activeBoard,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
    ]
  );

  // Callback estable para actualizar el resumen de selección sin provocar bucles de renderizado
  const handleRichTextSelectionSummaryChange = useCallback(
    (summary: SelectionStyleSummary | null) => {
      setRichTextSummary((prev) => (prev === null && summary === null ? prev : summary));
    },
    []
  );

  // V1.11.8-8: Registra una sola entrada de historial cuando termina la vista previa de color en texto enriquecido
  const handlePushTextParagraphsSnapshot = useCallback(
    (objId: string, snapshotParagraphs: TextObject['paragraphs']) => {
      try {
        if (!snapshotParagraphs) return;
        const currentBoard = activeBoardRef.current;
        const snapObjs = currentBoard.objects.map((o) =>
          o.id === objId && o.type === 'text'
            ? syncTextObjectFromParagraphs(o, snapshotParagraphs)
            : o
        );
        pushHistory(snapObjs, currentBoard.groups, currentBoard.sheets);
      } catch {
        // noop
      }
    },
    [pushHistory]
  );

  // Repara un cuadro de texto dañado de forma aislada sin perder el resto del tablero
  const handleRepairTextObject = useCallback(
    (id: string) => {
      handleUpdateObjects([id], (o) => repairCorruptedTextObject(o as TextObject), true);
      if (textEditSnapRef.current?.id === id) textEditSnapRef.current = null;
      setEditingTextId((prev) => (prev === id ? null : prev));
      setErrorToast('Cuadro de texto reparado correctamente.');
    },
    [handleUpdateObjects]
  );

  // Repara una tabla dañada normalizando filas/celdas sin afectar el resto del tablero
  const handleRepairTableObject = useCallback(
    (id: string) => {
      handleUpdateObjects([id], (o) => normalizarTabla(o), true);
      if (tableCellEditSnapRef.current?.objectId === id) tableCellEditSnapRef.current = null;
      setEditingTableCell((prev) => (prev && prev.objectId === id ? null : prev));
      setErrorToast('Tabla reparada correctamente.');
    },
    [handleUpdateObjects]
  );

  // V1.11.10-1: Al abrir/cerrar edición de texto o nota, confirma 1 solo paso en el historial general únicamente si hubo cambios
  const handleSetEditingTextId = useCallback(
    (nextId: string | null) => {
      const prevSnap = textEditSnapRef.current;
      if (prevSnap && prevSnap.id !== nextId) {
        try {
          activeRichTextEditorRef.current?.pushCheckpoint('discrete');
        } catch {
          // noop
        }
        textEditSnapRef.current = null;
        const wasNew = prevSnap.isNew;
        newlyCreatedObjectIdsRef.current.delete(prevSnap.id);
        if (!wasNew) {
          const curObj = activeBoardRef.current.objects.find((o) => o.id === prevSnap.id);
          if (curObj && JSON.stringify(curObj) !== prevSnap.initialSerialized) {
            pushHistory(prevSnap.objects, prevSnap.groups);
          }
        }
      }
      if (nextId && textEditSnapRef.current?.id !== nextId) {
        const isNew = newlyCreatedObjectIdsRef.current.has(nextId);
        const curBoard = activeBoardRef.current;
        const curObj = curBoard.objects.find((o) => o.id === nextId);
        textEditSnapRef.current = {
          id: nextId,
          isNew,
          objects: curBoard.objects,
          groups: ensureGroupsArray(curBoard.groups),
          initialSerialized: curObj ? JSON.stringify(curObj) : '',
        };
      }
      setEditingTextId(nextId);
    },
    [pushHistory]
  );

  // V1.11.10-1: Al abrir/cerrar edición de ecuación, confirma 1 solo paso en el historial general únicamente si hubo cambios
  const handleSetEditingEquationId = useCallback(
    (nextId: string | null) => {
      const prevSnap = equationEditSnapRef.current;
      if (prevSnap && prevSnap.id !== nextId) {
        equationEditSnapRef.current = null;
        const wasNew = prevSnap.isNew;
        newlyCreatedObjectIdsRef.current.delete(prevSnap.id);
        if (!wasNew) {
          const curObj = activeBoardRef.current.objects.find((o) => o.id === prevSnap.id);
          if (curObj && JSON.stringify(curObj) !== prevSnap.initialSerialized) {
            pushHistory(prevSnap.objects, prevSnap.groups);
          }
        }
      }
      if (nextId && equationEditSnapRef.current?.id !== nextId) {
        const isNew = newlyCreatedObjectIdsRef.current.has(nextId);
        const curBoard = activeBoardRef.current;
        const curObj = curBoard.objects.find((o) => o.id === nextId);
        equationEditSnapRef.current = {
          id: nextId,
          isNew,
          objects: curBoard.objects,
          groups: ensureGroupsArray(curBoard.groups),
          initialSerialized: curObj ? JSON.stringify(curObj) : '',
        };
      }
      setEditingEquationId(nextId);
    },
    [pushHistory]
  );

  // OPT: 2.6 / V1.11.10-1: Confirma 1 paso de historial al cerrar o cambiar de celda si la tabla cambió
  const handleSetEditingTableCell = useCallback(
    (tableId: string | null, cell: TableCellCoord | null) => {
      const next = tableId && cell ? { objectId: tableId, r: cell.r, c: cell.c } : null;
      const prevSnap = tableCellEditSnapRef.current;
      const sameCell = Boolean(
        prevSnap &&
          next &&
          prevSnap.objectId === next.objectId &&
          prevSnap.r === next.r &&
          prevSnap.c === next.c
      );
      if (prevSnap && !sameCell) {
        try {
          activeRichTextEditorRef.current?.pushCheckpoint('discrete');
        } catch {
          // noop
        }
        tableCellEditSnapRef.current = null;
        const wasNew = prevSnap.isNew;
        newlyCreatedObjectIdsRef.current.delete(prevSnap.objectId);
        if (!wasNew) {
          const curObj = activeBoardRef.current.objects.find((o) => o.id === prevSnap.objectId);
          if (curObj && JSON.stringify(curObj) !== prevSnap.initialSerialized) {
            pushHistory(prevSnap.objects, prevSnap.groups);
          }
        }
      }
      if (next && !sameCell) {
        const isNew = newlyCreatedObjectIdsRef.current.has(next.objectId);
        const curBoard = activeBoardRef.current;
        const curObj = curBoard.objects.find((o) => o.id === next.objectId);
        tableCellEditSnapRef.current = {
          objectId: next.objectId,
          r: next.r,
          c: next.c,
          isNew,
          objects: curBoard.objects,
          groups: ensureGroupsArray(curBoard.groups),
          initialSerialized: curObj ? JSON.stringify(curObj) : '',
        };
      }
      setEditingTableCell(next);
    },
    [pushHistory]
  );

  const handleOpenEquationModal = useCallback(
    (eq: EquationObject) => {
      handleSetEditingEquationId(null);
      setEquationSelection(null);
      setEquationModal({ open: true, editing: eq });
    },
    [handleSetEditingEquationId]
  );

  const handleRequestTextEquationEditor = useCallback(
    (objId: string, req: InlineEquationRequest) => {
      setInlineTextEquationModal({ objId, req });
    },
    []
  );

  const handleActiveInlineTextEquationChange = useCallback(
    (objId: string, session: ActiveInlineEquationSession | null) => {
      setActiveInlineEquation(session ? { objId, session } : null);
    },
    []
  );

  const handleApplyCutChanges = useCallback(
    (deleteIds: string[], addObjects: CanvasObject[]) => {
      if (deleteIds.length === 0 && addObjects.length === 0) return;
      const removeSet = new Set(deleteIds);
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => {
        const nextObjs = recomputeAssociativeDimensions(
          [...b.objects.filter((o) => !removeSet.has(o.id)), ...addObjects],
          cadConfig
        );
        return {
          ...b,
          objects: nextObjs,
          groups: pruneEmptyGroups(nextObjs, ensureGroupsArray(b.groups)),
        };
      });
      setSelectedIds([]);
    },
    [activeBoard.objects, activeBoard.groups, cadConfig, mutateActiveBoard, pushHistory]
  );

  const handleStartCutPass = useCallback(() => {
    cutSweepSnapshotRef.current = captureBoardHistorySnapshot(
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups)
    );
    cutSweepModifiedRef.current = false;
  }, [activeBoard.objects, activeBoard.groups]);

  const handleCutSweepStep = useCallback(
    (
      prevWorld: Point2D,
      currWorld: Point2D,
      hitTolerance: number,
      extendBoundaries: boolean
    ) => {
      setProject((prev) => {
        const board = prev.boards.find((b) => b.id === prev.activeBoardId);
        if (!board) return prev;
        const { layerMap } = buildEffectiveLayerMap(board);
        const unlockedVisible = board.objects.filter(
          (obj) =>
            isObjectLayerVisible(obj, layerMap) &&
            !isObjectEffectivelyLocked(obj, layerMap)
        );
        const nextZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
        const res = computeCadTrimSweepStep(
          prevWorld,
          currWorld,
          unlockedVisible,
          hitTolerance,
          nextZ,
          { extendBoundaries }
        );
        if (!res.changed) return prev;
        cutSweepModifiedRef.current = true;
        const removeSet = new Set(res.deleteIds);
        const nextObjects = [
          ...board.objects.filter((o) => !removeSet.has(o.id)),
          ...res.addObjects,
        ];
        return {
          ...prev,
          updatedAt: Date.now(),
          boards: prev.boards.map((b) =>
            b.id === prev.activeBoardId ? { ...b, objects: nextObjects } : b
          ),
        };
      });
    },
    []
  );

  const handleEndCutPass = useCallback(() => {
    const snap = cutSweepSnapshotRef.current;
    const didModify = cutSweepModifiedRef.current;
    cutSweepSnapshotRef.current = null;
    cutSweepModifiedRef.current = false;
    if (!didModify || !snap) return;

    pushHistory(snap.objects, snap.groups);
    mutateActiveBoard((b) => {
      const recomputed = recomputeAssociativeDimensions(b.objects, cadConfig);
      return {
        ...b,
        objects: recomputed,
        groups: pruneEmptyGroups(recomputed, ensureGroupsArray(b.groups)),
      };
    }, true);
    setSelectedIds([]);
  }, [cadConfig, mutateActiveBoard, pushHistory]);

  // Inicio de pasada completa de borrado parcial: guarda la instantánea previa al arrastre
  const handleStartEraserPass = useCallback(() => {
    // OPT: 2.7
    eraserSnapshotRef.current = captureBoardHistorySnapshot(
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups)
    );
    eraserModifiedRef.current = false;
  }, [activeBoard.objects, activeBoard.groups]);

  // Paso continuo del borrador parcial entre dos posiciones del mundo sin duplicar historial
  const handleEraserSweep = useCallback(
    (prevWorld: Point2D, currWorld: Point2D, radiusWorld: number) => {
      setProject((prev) => {
        const board = prev.boards.find((b) => b.id === prev.activeBoardId);
        if (!board) return prev;
        const { layerMap } = buildEffectiveLayerMap(board);
        const nextZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
        const res = computeSweptEraserResult(
          prevWorld,
          currWorld,
          radiusWorld,
          board.objects,
          nextZ,
          (obj) =>
            isObjectLayerVisible(obj, layerMap) &&
            !isObjectEffectivelyLocked(obj, layerMap)
        );
        if (!res.changed) return prev;
        eraserModifiedRef.current = true;
        const removeSet = new Set(res.deleteIds);
        const nextObjects = [
          ...board.objects.filter((o) => !removeSet.has(o.id)),
          ...res.addObjects,
        ];
        return {
          ...prev,
          updatedAt: Date.now(),
          boards: prev.boards.map((b) =>
            b.id === prev.activeBoardId ? { ...b, objects: nextObjects } : b
          ),
        };
      });
    },
    []
  );

  // Cierre de pasada de borrado: registra un único paso en el historial de deshacer/rehacer
  const handleEndEraserPass = useCallback(() => {
    const snap = eraserSnapshotRef.current;
    const didModify = eraserModifiedRef.current;
    eraserSnapshotRef.current = null;
    eraserModifiedRef.current = false;
    if (!didModify || !snap) return;

    pushHistory(snap.objects, snap.groups);
    mutateActiveBoard((b) => {
      const recomputed = recomputeAssociativeDimensions(b.objects, cadConfig);
      return {
        ...b,
        objects: recomputed,
        groups: pruneEmptyGroups(recomputed, ensureGroupsArray(b.groups)),
      };
    }, true);
    setSelectedIds([]);
  }, [cadConfig, mutateActiveBoard, pushHistory]);

  // CAD Command & Coordinate Engine Callbacks
  const updateCadConfig = useCallback(
    (patch: Partial<CadDraftingConfig>) => {
      setCadConfig((prev) => ({ ...prev, ...patch }));
      if (patch.gridSnap !== undefined) {
        mutateActiveBoard((b) => ({ ...b, snapToGrid: Boolean(patch.gridSnap) }), false);
      }
    },
    [mutateActiveBoard]
  );

  const toggleGridVisible = useCallback(
    (explicit?: boolean) => {
      mutateActiveBoard((b) => {
        const currentlyVisible = b.backgroundPattern !== 'blank';
        const nextVisible = explicit !== undefined ? explicit : !currentlyVisible;
        if (currentlyVisible) {
          savedGridPatternRef.current = b.backgroundPattern;
        }
        return {
          ...b,
          backgroundPattern: nextVisible
            ? savedGridPatternRef.current === 'blank'
              ? 'grid'
              : savedGridPatternRef.current
            : 'blank',
        };
      });
    },
    [mutateActiveBoard]
  );

  const canSaveCurrentSelectionAsBlock = useMemo(
    () => canSaveSelectionAsBlock(selectedObjects),
    [selectedObjects]
  );

  const handleOpenSaveBlockModal = useCallback(() => {
    const draft = prepareBlockDraftFromSelection(
      selectedObjects,
      ensureGroupsArray(activeBoard.groups)
    );
    if (!draft) {
      setNoticeToast(
        'Selecciona una agrupación, una polilínea o al menos 2 elementos válidos para guardar como bloque.'
      );
      return;
    }
    setSaveBlockModal({ open: true, draft });
  }, [selectedObjects, activeBoard.groups]);

  const handleSaveCustomBlock = useCallback(
    async (params: {
      name: string;
      overwriteBlockId?: string;
      replaceBlockId?: string;
    }): Promise<{ ok: boolean; error?: string }> => {
      if (!saveBlockModal.draft) {
        return { ok: false, error: 'No hay elementos seleccionados para guardar.' };
      }
      const res = await saveCustomBlock({
        name: params.name,
        draft: saveBlockModal.draft,
        overwriteBlockId: params.overwriteBlockId,
        replaceBlockId: params.replaceBlockId,
      });
      setCustomBlocks(res.blocks);
      if (!res.ok) {
        if (res.reason === 'empty-name') {
          return { ok: false, error: 'Escribe un nombre obligatorio para el bloque.' };
        }
        if (res.reason === 'duplicate-name') {
          return {
            ok: false,
            error: `Ya existe un bloque llamado «${res.existingDuplicate?.name || params.name}».`,
          };
        }
        if (res.reason === 'limit-reached') {
          return {
            ok: false,
            error: 'Se alcanzó el límite de 50 bloques. Selecciona uno para reemplazarlo.',
          };
        }
        return { ok: false, error: 'No se pudo guardar el bloque personalizado.' };
      }
      setNoticeToast(
        params.replaceBlockId
          ? `Bloque «${res.block?.name}» guardado reemplazando al anterior.`
          : params.overwriteBlockId
          ? `Bloque «${res.block?.name}» actualizado.`
          : `Bloque «${res.block?.name}» guardado en tu biblioteca.`
      );
      return { ok: true };
    },
    [saveBlockModal.draft]
  );

  const handleRenameCustomBlock = useCallback(
    async (blockId: string, nextName: string): Promise<{ ok: boolean; error?: string }> => {
      const res = await renameCustomBlock(blockId, nextName);
      setCustomBlocks(res.blocks);
      if (!res.ok) {
        if (res.reason === 'empty-name') {
          return { ok: false, error: 'El nombre es obligatorio.' };
        }
        if (res.reason === 'duplicate-name') {
          return { ok: false, error: 'Ya existe un bloque con ese nombre.' };
        }
        return { ok: false, error: 'No se pudo renombrar el bloque.' };
      }
      return { ok: true };
    },
    []
  );

  const handleDeleteCustomBlock = useCallback(async (blockId: string) => {
    const next = await deleteCustomBlock(blockId);
    setCustomBlocks(next);
  }, []);

  const handleInsertCustomBlock = useCallback(
    (blockOrId: CustomBlockRecord | string, dropWorld?: Point2D) => {
      const block =
        typeof blockOrId === 'string'
          ? customBlocks.find((b) => b.id === blockOrId)
          : blockOrId;
      if (!block || block.objects.length === 0) return;

      const rect = stageRef.current?.getBoundingClientRect();
      const centerWorld: Point2D = dropWorld ?? {
        x: ((rect?.width ?? 900) / 2 - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
        y: ((rect?.height ?? 600) / 2 - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
      };

      let targetLeft = centerWorld.x - block.width / 2;
      let targetTop = centerWorld.y - block.height / 2;

      if (
        isFixedSizeBoard(activeBoard) &&
        activeBoard.pageWidth &&
        activeBoard.pageHeight
      ) {
        const sheets = normalizarHojas(activeBoard);
        const sheetIdx = findClosestSheetIndexForWorldY(
          centerWorld.y,
          sheets.length,
          activeBoard.pageHeight
        );
        const sheetTop = getSheetY(sheetIdx, activeBoard.pageHeight);
        const sheetSettings = normalizarAjustesHoja(activeBoard);
        let minX = 0;
        let minY = sheetTop;
        let maxX = activeBoard.pageWidth;
        let maxY = sheetTop + activeBoard.pageHeight;

        if (sheetSettings.showFrame && sheetSettings.clipToFrame) {
          const frame = computePageFrameGeometry(
            activeBoard.pageWidth,
            activeBoard.pageHeight,
            activeBoard.gridSize || 28,
            sheetSettings.frameMarginMm,
            activeBoard.backgroundPattern
          );
          minX = frame.x;
          minY = sheetTop + frame.y;
          maxX = frame.x + frame.width;
          maxY = sheetTop + frame.y + frame.height;
        }

        if (maxX - minX >= block.width) {
          targetLeft = clamp(targetLeft, minX, maxX - block.width);
        } else {
          targetLeft = minX;
        }
        if (maxY - minY >= block.height) {
          targetTop = clamp(targetTop, minY, maxY - block.height);
        } else {
          targetTop = minY;
        }
      }

      const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
      const { clones, newGroups } = instantiateCustomBlockForBoard(block, {
        targetLeft,
        targetTop,
        layerId: activeBoard.activeLayerId,
        startZIndex: maxZ + 1,
      });
      if (clones.length === 0) return;

      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions([...b.objects, ...clones], cadConfig),
        groups: [...ensureGroupsArray(b.groups), ...newGroups],
      }));
      setSelectedIds(clones.map((c) => c.id));
      setActiveTool('select');
      setCadSession((prev) => ({
        ...prev,
        statusMessage: `Bloque "${block.name}" insertado`,
      }));
    },
    [
      activeBoard,
      cadConfig,
      customBlocks,
      mutateActiveBoard,
      pushHistory,
    ]
  );

  // V1.11.8-1: Copia y corte sobre almacenamiento persistente de módulo (sin escribir en navigator.clipboard)
  const handleCopy = useCallback(() => {
    if (selectedObjects.length === 0) return;
    try {
      const snap = captureBoardHistorySnapshot(
        selectedObjects,
        ensureGroupsArray(activeBoard.groups)
      );
      const res = setInternalClipboard(snap.objects, snap.groups);
      setClipboardRevision((r) => r + 1);
      if (res.skippedCount > 0) {
        setNoticeToast(
          res.storedCount === 0
            ? 'No se pudieron copiar los recursos seleccionados porque ya no están disponibles.'
            : `Se omitieron ${res.skippedCount} recurso(s) no válidos al copiar.`
        );
      }
    } catch {
      setErrorToast('No se pudieron copiar los elementos seleccionados.');
    }
  }, [selectedObjects, activeBoard.groups]);

  const handleCut = useCallback(() => {
    if (selectedObjects.length === 0) return;
    try {
      const snap = captureBoardHistorySnapshot(
        selectedObjects,
        ensureGroupsArray(activeBoard.groups)
      );
      const res = setInternalClipboard(snap.objects, snap.groups);
      setClipboardRevision((r) => r + 1);
      if (res.skippedCount > 0) {
        setNoticeToast(
          res.storedCount === 0
            ? 'No se pudieron cortar los recursos seleccionados porque ya no están disponibles.'
            : `Se omitieron ${res.skippedCount} recurso(s) no válidos al cortar.`
        );
      }
      handleDeleteObjects(selectedObjects.map((o) => o.id));
    } catch {
      setErrorToast('No se pudieron cortar los elementos seleccionados.');
    }
  }, [selectedObjects, activeBoard.groups, handleDeleteObjects]);

  // V1.11.8-1 / V1.11.8-9 / V1.11.10-12: Pegado centrado en el cursor/clic contextual (objetos internos o tablas/imágenes del portapapeles del sistema)
  const handlePaste = useCallback(
    (
      customSource?: { objects: CanvasObject[]; groups: GroupRecord[] },
      options?: { mode?: 'paste' | 'duplicate'; targetWorld?: Point2D | null }
    ) => {
      const pasteInternalSnapshot = (src: { objects: CanvasObject[]; groups: GroupRecord[] }) => {
        const isDuplicate = options?.mode === 'duplicate';
        const srcBox = getObjectsWorldBoundingBox(src.objects);
        let deltaX = 24;
        let deltaY = 24;

        if (!isDuplicate && srcBox) {
          const rect = stageRef.current?.getBoundingClientRect();
          const fallbackCenter: Point2D = {
            x: ((rect?.width ?? 900) / 2 - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
            y: ((rect?.height ?? 600) / 2 - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
          };
          const targetWorld =
            options?.targetWorld ??
            contextMenuWorldRef.current ??
            lastCanvasCursorWorldRef.current ??
            fallbackCenter;
          contextMenuWorldRef.current = null;

          deltaX = targetWorld.x - (srcBox.x + srcBox.width / 2);
          deltaY = targetWorld.y - (srcBox.y + srcBox.height / 2);

          if (
            isFixedSizeBoard(activeBoard) &&
            activeBoard.pageWidth &&
            activeBoard.pageHeight
          ) {
            const sheets = normalizarHojas(activeBoard);
            const sheetIdx = findClosestSheetIndexForWorldY(
              targetWorld.y,
              sheets.length,
              activeBoard.pageHeight
            );
            const sheetTop = getSheetY(sheetIdx, activeBoard.pageHeight);
            const sheetSettings = normalizarAjustesHoja(activeBoard);
            let minX = 0;
            let minY = sheetTop;
            let maxX = activeBoard.pageWidth;
            let maxY = sheetTop + activeBoard.pageHeight;

            if (sheetSettings.showFrame && sheetSettings.clipToFrame) {
              const frame = computePageFrameGeometry(
                activeBoard.pageWidth,
                activeBoard.pageHeight,
                activeBoard.gridSize || 28,
                sheetSettings.frameMarginMm,
                activeBoard.backgroundPattern
              );
              minX = frame.x;
              minY = sheetTop + frame.y;
              maxX = frame.x + frame.width;
              maxY = sheetTop + frame.y + frame.height;
            }

            let nextX = srcBox.x + deltaX;
            let nextY = srcBox.y + deltaY;
            if (maxX - minX >= srcBox.width) {
              nextX = clamp(nextX, minX, maxX - srcBox.width);
            } else {
              nextX = minX;
            }
            if (maxY - minY >= srcBox.height) {
              nextY = clamp(nextY, minY, maxY - srcBox.height);
            } else {
              nextY = minY;
            }

            deltaX = nextX - srcBox.x;
            deltaY = nextY - srcBox.y;
          }
        }

        const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
        const { clones, newGroups, skippedCount } = cloneClipboardEntriesForPaste(src, {
          deltaX,
          deltaY,
          layerId: activeBoard.activeLayerId,
          startZIndex: maxZ + 1,
        });

        if (skippedCount > 0) {
          setNoticeToast(
            clones.length === 0
              ? 'Los recursos copiados ya no están disponibles para pegar.'
              : `Se omitieron ${skippedCount} recurso(s) no válidos al pegar.`
          );
        }
        if (clones.length === 0) return;

        pushHistory(activeBoard.objects, activeBoard.groups);
        mutateActiveBoard((b) => ({
          ...b,
          objects: recomputeAssociativeDimensions([...b.objects, ...clones], cadConfig),
          groups: [...ensureGroupsArray(b.groups), ...newGroups],
        }));
        setSelectedIds(clones.map((c) => c.id));
      };

      try {
        if (customSource) {
          if (customSource.objects.length === 0) return;
          pasteInternalSnapshot(customSource);
          return;
        }

        const meta = getInternalClipboardMeta();
        const internalClip = getInternalClipboard();
        const preferInternal = Boolean(
          internalClip &&
            internalClip.objects.length > 0 &&
            meta.preferInternal &&
            !meta.blurredSinceCopy
        );

        if (preferInternal && internalClip) {
          pasteInternalSnapshot(internalClip);
          return;
        }

        // V1.11.10-12 / V1.11.15: Cuando se pulsa "Pegar aquí" o Editar -> Pegar tras copiar desde Excel/web/sistema, lee Async Clipboard API
        const rect = stageRef.current?.getBoundingClientRect();
        const targetPt: Point2D =
          options?.targetWorld ??
          contextMenuWorldRef.current ??
          lastCanvasClickWorldRef.current ??
          lastCanvasCursorWorldRef.current ?? {
            x: ((rect?.width ?? 900) / 2 - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
            y: ((rect?.height ?? 600) / 2 - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
          };

        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          void (async () => {
            let clipboardPermissionDenied = false;
            try {
              if (typeof navigator.clipboard.read === 'function') {
                const clipItems = await navigator.clipboard.read();
                let htmlText = '';
                let plainText = '';
                const imgFiles: File[] = [];
                for (const item of clipItems) {
                  if (!htmlText && item.types.includes('text/html')) {
                    const blob = await item.getType('text/html');
                    htmlText = await blob.text();
                  }
                  if (!plainText && item.types.includes('text/plain')) {
                    const blob = await item.getType('text/plain');
                    plainText = await blob.text();
                  }
                  const imgType = item.types.find((t) => t.startsWith('image/'));
                  if (imgType) {
                    const blob = await item.getType(imgType);
                    const ext = imgType.split('/')[1] || 'png';
                    imgFiles.push(new File([blob], `pegado.${ext}`, { type: imgType }));
                  }
                }
                const tabularMatrix = parseClipboardTabularMatrix(plainText, htmlText, {
                  requireTabForPlainText: true,
                });
                if (tabularMatrix && insertTableFromMatrixRef.current) {
                  contextMenuWorldRef.current = null;
                  markSystemClipboardPreferred();
                  insertTableFromMatrixRef.current(tabularMatrix, targetPt);
                  return;
                }
                if (imgFiles.length > 0 && processIncomingFilesRef.current) {
                  contextMenuWorldRef.current = null;
                  markSystemClipboardPreferred();
                  await processIncomingFilesRef.current(imgFiles, targetPt.x, targetPt.y);
                  return;
                }
                if (
                  (plainText.trim() || htmlText.trim()) &&
                  insertPastedClipboardTextRef.current?.(plainText, htmlText, {
                    targetWorld: targetPt,
                  })
                ) {
                  markSystemClipboardPreferred();
                  return;
                }
              } else if (typeof navigator.clipboard.readText === 'function') {
                const plainText = await navigator.clipboard.readText();
                const tabularMatrix = parseClipboardTabularMatrix(plainText, undefined, {
                  requireTabForPlainText: true,
                });
                if (tabularMatrix && insertTableFromMatrixRef.current) {
                  contextMenuWorldRef.current = null;
                  markSystemClipboardPreferred();
                  insertTableFromMatrixRef.current(tabularMatrix, targetPt);
                  return;
                }
                if (
                  plainText.trim() &&
                  insertPastedClipboardTextRef.current?.(plainText, '', {
                    targetWorld: targetPt,
                  })
                ) {
                  markSystemClipboardPreferred();
                  return;
                }
              }
            } catch {
              clipboardPermissionDenied = true;
            }

            if (internalClip && internalClip.objects.length > 0) {
              pasteInternalSnapshot(internalClip);
            } else if (clipboardPermissionDenied) {
              setNoticeToast(
                'El navegador bloqueó el acceso directo al portapapeles; usa Ctrl+V para pegar desde otra aplicación.'
              );
            }
          })();
          return;
        }

        if (internalClip && internalClip.objects.length > 0) {
          pasteInternalSnapshot(internalClip);
        }
      } catch {
        setErrorToast('No se pudieron pegar los elementos seleccionados.');
      }
    },
    [
      activeBoard,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
    ]
  );

  const handleDuplicate = useCallback(() => {
    if (selectedObjects.length === 0) return;
    handlePaste(
      {
        objects: selectedObjects,
        groups: ensureGroupsArray(activeBoard.groups),
      },
      { mode: 'duplicate' }
    );
  }, [selectedObjects, activeBoard.groups, handlePaste]);

  const handleSelectAll = useCallback(() => {
    const { layerMap } = buildEffectiveLayerMap(activeBoard);
    setSelectedIds(
      activeBoard.objects
        .filter(
          (o) =>
            isObjectLayerVisible(o, layerMap) &&
            !isObjectEffectivelyLocked(o, layerMap)
        )
        .map((o) => o.id)
    );
  }, [activeBoard]);

  const handleGroup = useCallback(() => {
    if (selectedIds.length < 2) return;
    const res = createGroupFromSelection(
      selectedIds,
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups)
    );
    if (!res.createdGroup) return;
    pushHistory(activeBoard.objects, activeBoard.groups);
    mutateActiveBoard((b) => ({
      ...b,
      objects: res.objects,
      groups: res.groups,
    }));
    setCadSession((prev) => ({
      ...prev,
      statusMessage: `Grupo "${res.createdGroup!.name}" creado`,
    }));
  }, [selectedIds, activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]);

  const handleUngroup = useCallback(() => {
    if (selectedIds.length === 0) return;
    const res = ungroupTopLevelSelection(
      selectedIds,
      activeBoard.objects,
      ensureGroupsArray(activeBoard.groups)
    );
    if (res.ungroupedCount === 0) return;
    pushHistory(activeBoard.objects, activeBoard.groups);
    mutateActiveBoard((b) => ({
      ...b,
      objects: res.objects,
      groups: res.groups,
    }));
    setCadSession((prev) => ({
      ...prev,
      statusMessage: 'Grupo desagrupado',
    }));
  }, [selectedIds, activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]);

  const handleRenameGroup = useCallback(
    (groupId: string, name: string) => {
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => ({
        ...b,
        groups: renameGroup(groupId, name, ensureGroupsArray(b.groups)),
      }));
    },
    [activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]
  );

  const handleDissolveGroup = useCallback(
    (groupId: string) => {
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => {
        const res = dissolveSpecificGroup(
          groupId,
          b.objects,
          ensureGroupsArray(b.groups)
        );
        return {
          ...b,
          objects: res.objects,
          groups: res.groups,
        };
      });
    },
    [activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]
  );

  const handleSelectGroup = useCallback(
    (groupId: string) => {
      const members = getGroupMemberObjects(
        groupId,
        activeBoard.objects,
        ensureGroupsArray(activeBoard.groups)
      );
      setSelectedIds(members.map((m) => m.id));
    },
    [activeBoard.objects, activeBoard.groups]
  );

  const handleAddSelectionToGroup = useCallback(
    (groupId: string) => {
      if (selectedIds.length === 0) return;
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => {
        const res = addObjectsToGroup(
          selectedIds,
          groupId,
          b.objects,
          ensureGroupsArray(b.groups)
        );
        return { ...b, objects: res.objects, groups: res.groups };
      });
    },
    [selectedIds, activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]
  );

  const handleRemoveFromGroup = useCallback(
    (objectIds: string[]) => {
      if (objectIds.length === 0) return;
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => {
        const res = removeObjectsFromGroup(
          objectIds,
          b.objects,
          ensureGroupsArray(b.groups)
        );
        return { ...b, objects: res.objects, groups: res.groups };
      });
    },
    [activeBoard.objects, activeBoard.groups, mutateActiveBoard, pushHistory]
  );

  const handleJoinSegments = useCallback(() => {
    const tolWorld = cadDistToWorldDist(cadSession.joinToleranceCad, cadConfig) || 8;
    const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
    const res = joinCompatibleSegments(
      selectedIds.length >= 2 ? selectedIds : null,
      activeBoard.objects,
      tolWorld,
      activeBoard.activeLayerId,
      maxZ
    );
    if (res.joinedIds.length === 0) {
      setCadSession((prev) => ({
        ...prev,
        statusMessage: 'No se encontraron segmentos contiguos dentro de la tolerancia.',
      }));
      return;
    }
    pushHistory(activeBoard.objects, activeBoard.groups);
    mutateActiveBoard((b) => {
      const nextObjs = recomputeAssociativeDimensions(res.objects, cadConfig);
      return {
        ...b,
        objects: nextObjs,
        groups: pruneEmptyGroups(nextObjs, ensureGroupsArray(b.groups)),
      };
    });
    setSelectedIds(res.joinedIds);
    setCadSession((prev) => ({
      ...prev,
      statusMessage: `${res.consumedCount} segmentos unidos en ${res.joinedIds.length} polilínea(s)`,
    }));
  }, [
    activeBoard.activeLayerId,
    activeBoard.groups,
    activeBoard.objects,
    cadConfig,
    cadSession.joinToleranceCad,
    mutateActiveBoard,
    pushHistory,
    selectedIds,
  ]);

  const syncToolbarToCadCommand = useCallback(
    (cmd: CadCommandId) => {
      handleSetEditingTextId(null);
      handleSetEditingEquationId(null);
      setEditingDimensionId(null);
      handleSetEditingTableCell(null, null);
      setPendingMarkerKind(null);
      setAreaExportMode(false);
      if (cmd === 'line') {
        // V1.11.17: El comando LIN siempre invoca Línea simple sin puntas ni variante previa de la barra lateral
        setToolOptions((p) => ({
          ...p,
          lineKind: 'line',
          shapeStrokeStyle: p.lineKind === 'dashed-line' ? 'solid' : p.shapeStrokeStyle,
          lineStartCap: 'none',
          lineEndCap: 'none',
        }));
        setActiveTool('line');
      } else if (cmd === 'pline') {
        // V1.11.16: Mantiene intactas lineStartCap/lineEndCap elegidas para la herramienta de líneas durante la sesión
        setToolOptions((p) => ({
          ...p,
          shapeKind: 'polyline',
        }));
        setActiveTool('shape');
      } else if (
        cmd === 'rectangle' ||
        cmd === 'circle' ||
        cmd === 'arc' ||
        cmd === 'polygon'
      ) {
        setToolOptions((p) => ({ ...p, shapeKind: cmd }));
        setActiveTool('shape');
      } else {
        setActiveTool('select');
      }
    },
    [handleSetEditingEquationId, handleSetEditingTableCell, handleSetEditingTextId]
  );

  // V1.11.9-10 / V1.11.9-11: Selecciona tipo de línea sincronizando estilo y restableciendo sus puntas por defecto
  const handleSelectLineKind = useCallback((kind: LineKind) => {
    setPendingMarkerKind(null);
    setCadSession(INITIAL_CAD_SESSION);
    setCadInputValue('');
    setToolOptions((p) => {
      const synced = syncLineKindAndStrokeStyle(p.lineKind, p.shapeStrokeStyle, {
        lineKind: kind,
      });
      const defCaps = getDefaultCapsForLineKind(synced.lineKind);
      return {
        ...p,
        lineKind: synced.lineKind,
        shapeStrokeStyle: synced.strokeStyle,
        lineStartCap: defCaps.startCap,
        lineEndCap: defCaps.endCap,
      };
    });
  }, []);

  // V1.11.9-11: Aplica una variante rápida de línea con puntas desde barra lateral, menú Insertar o inspector
  const handleSelectLineVariant = useCallback(
    (variantId: LineQuickVariantId) => {
      const variant = LINE_QUICK_VARIANTS.find((v) => v.id === variantId);
      if (!variant) return;
      handleSetEditingTextId(null);
      handleSetEditingEquationId(null);
      setEditingDimensionId(null);
      handleSetEditingTableCell(null, null);
      setPendingTableSize(null);
      setPendingMarkerKind(null);
      setAreaExportMode(false);
      setCadSession(INITIAL_CAD_SESSION);
      setCadInputValue('');
      setToolOptions((p) => ({
        ...p,
        lineKind: variant.lineKind,
        shapeStrokeStyle: variant.strokeStyle,
        lineStartCap: variant.startCap,
        lineEndCap: variant.endCap,
      }));
      setActiveTool('line');
    },
    [handleSetEditingEquationId, handleSetEditingTableCell, handleSetEditingTextId]
  );

  const buildCadCtx = useCallback(
    () => ({
      layerId: activeBoard.activeLayerId,
      zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
      toolOptions,
      activeLayer: activeBoardLayer,
      defaultInk: activeBoardDefaultInk,
    }),
    [
      activeBoard.activeLayerId,
      activeBoard.objects,
      activeBoardDefaultInk,
      activeBoardLayer,
      toolOptions,
    ]
  );

  const payloadToParametricParams = useCallback(
    (payload: ArrayModalSubmitPayload): ParametricArrayParamsInput => {
      if (payload.kind === 'rect') {
        return {
          kind: 'rect',
          rect: {
            rows: payload.rows,
            cols: payload.cols,
            dxWorld: payload.dxWorld,
            dyWorld: payload.dyWorld,
          },
        };
      }
      if (payload.kind === 'polar') {
        return {
          kind: 'polar',
          polar: {
            centerWorld: payload.centerWorld,
            count: payload.polarCount,
            totalAngleDeg: payload.totalAngleDeg,
            rotateItems: payload.rotateItems,
          },
        };
      }
      return {
        kind: 'path',
        path: {
          pathObjectId: payload.pathId,
          mode: payload.pathMode,
          count: payload.pathCount,
          spacingWorld: payload.pathSpacingWorld,
          alignToPath: payload.alignToPath,
          basePointMode: payload.pathBasePointMode,
          customBasePointWorld: payload.pathBasePointWorld,
          includeOriginalAtStart: payload.includeOriginalAtStart,
        },
      };
    },
    []
  );

  const handleUpdateMatrixGroup = useCallback(
    (groupId: string, params: ParametricArrayParamsInput, recordHistory = true) => {
      const curBoard = activeBoardRef.current;
      const res = updateParametricMatrixGroup(
        groupId,
        curBoard.objects,
        ensureGroupsArray(curBoard.groups),
        params,
        cadConfig,
        curBoard.activeLayerId
      );
      if (res.error) {
        setErrorToast(res.error);
        return false;
      }
      if (recordHistory) {
        pushHistory(curBoard.objects, curBoard.groups);
      }
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions(res.objects, cadConfig),
        groups: res.groups,
      }));
      if (res.selectIds.length > 0) {
        setSelectedIds(res.selectIds);
      }
      return true;
    },
    [cadConfig, mutateActiveBoard, pushHistory]
  );

  const handleUngroupMatrixGroup = useCallback(
    (groupId: string) => {
      handleDissolveGroup(groupId);
      setArrayPickMode(null);
      setLivePathArrayDraft(null);
      matrixInspectorPickGroupIdRef.current = null;
      matrixModalEditSnapSavedRef.current = false;
      setArrayModal((prev) =>
        prev.editingGroupId === groupId ? { open: false, kind: 'rect', editingGroupId: null } : prev
      );
      setCadSession((prev) => ({
        ...prev,
        statusMessage: 'Matriz desagrupada en objetos independientes',
      }));
    },
    [handleDissolveGroup]
  );

  const openMatrixModalForGroup = useCallback(
    (groupId: string, kind: MatrixGroupKind) => {
      setPickedPolarCenterWorld(null);
      setPickedPathId(null);
      setPickedPathBasePointWorld(null);
      setLivePathArrayDraft(null);
      setArrayPickMode(null);
      matrixInspectorPickGroupIdRef.current = null;
      matrixModalEditSnapSavedRef.current = false;
      setArrayModal({ open: true, kind, editingGroupId: groupId });
    },
    []
  );

  const openArrayModalForKind = useCallback(
    (kind: ArrayModalKind) => {
      if (selectedMatrixGroup?.matrix) {
        openMatrixModalForGroup(selectedMatrixGroup.id, kind);
        return;
      }
      setActiveTool('select');
      setPickedPolarCenterWorld(null);
      setPickedPathId(null);
      setPickedPathBasePointWorld(null);
      setLivePathArrayDraft(null);
      setArrayPickMode(null);
      matrixInspectorPickGroupIdRef.current = null;
      matrixModalEditSnapSavedRef.current = false;
      setArrayModal({ open: true, kind, editingGroupId: null });
    },
    [openMatrixModalForGroup, selectedMatrixGroup]
  );

  const applyCadEffect = useCallback(
    (effect: CadCommandEffect) => {
      setCadSession(effect.nextSession);

      if (effect.replaceObjects) {
        pushHistory(activeBoard.objects, activeBoard.groups);
        mutateActiveBoard((b) => ({
          ...b,
          objects: recomputeAssociativeDimensions(effect.replaceObjects!, cadConfig),
          groups: effect.updateGroups ?? ensureGroupsArray(b.groups),
        }));
      } else if (effect.addObjects && effect.addObjects.length > 0) {
        pushHistory(activeBoard.objects, activeBoard.groups);
        mutateActiveBoard((b) => ({
          ...b,
          objects: recomputeAssociativeDimensions(
            [...b.objects, ...effect.addObjects!],
            cadConfig
          ),
          groups: effect.updateGroups ?? ensureGroupsArray(b.groups),
        }));
      } else if (effect.updateGroups) {
        pushHistory(activeBoard.objects, activeBoard.groups);
        mutateActiveBoard((b) => ({
          ...b,
          groups: effect.updateGroups,
        }));
      }

      if (effect.deleteIds && effect.deleteIds.length > 0) {
        handleDeleteObjects(effect.deleteIds);
      }
      if (effect.selectIds) {
        setSelectedIds(effect.selectIds);
      }
      if (effect.startCommand) {
        syncToolbarToCadCommand(effect.startCommand);
      }
      if (effect.switchToSelect) {
        setActiveTool('select');
      }
      if (effect.updateOriginWorld) {
        setCadConfig((prev) => ({
          ...prev,
          originX: effect.updateOriginWorld!.x,
          originY: effect.updateOriginWorld!.y,
        }));
      }
      if (effect.openArrayModal) {
        openArrayModalForKind(effect.openArrayModal);
      }
      if (effect.errorNotice) {
        setErrorToast(effect.errorNotice);
      }
      if (effect.triggerAction === 'group') {
        handleGroup();
      } else if (effect.triggerAction === 'ungroup') {
        handleUngroup();
      } else if (effect.triggerAction === 'join') {
        handleJoinSegments();
      }
      if (effect.toggleAid) {
        const { aid, explicit } = effect.toggleAid;
        if (aid === 'grid') {
          toggleGridVisible(explicit);
        } else if (aid === 'ortho') {
          setCadConfig((prev) => {
            const next = explicit !== undefined ? explicit : !prev.ortho;
            return { ...prev, ortho: next, polar: next ? false : prev.polar };
          });
        } else if (aid === 'polar') {
          setCadConfig((prev) => {
            const next = explicit !== undefined ? explicit : !prev.polar;
            return { ...prev, polar: next, ortho: next ? false : prev.ortho };
          });
        } else if (aid === 'snap') {
          const next = explicit !== undefined ? explicit : !cadConfig.gridSnap;
          updateCadConfig({ gridSnap: next });
        } else if (aid === 'osnap') {
          setCadConfig((prev) => ({
            ...prev,
            osnapEnabled: explicit !== undefined ? explicit : !prev.osnapEnabled,
          }));
        } else if (aid === 'dyn') {
          setCadConfig((prev) => ({
            ...prev,
            dynInput: explicit !== undefined ? explicit : !prev.dynInput,
          }));
        }
      }
    },
    [
      activeBoard.objects,
      activeBoard.groups,
      cadConfig,
      handleDeleteObjects,
      handleGroup,
      handleJoinSegments,
      handleUngroup,
      mutateActiveBoard,
      openArrayModalForKind,
      pushHistory,
      syncToolbarToCadCommand,
      toggleGridVisible,
      updateCadConfig,
    ]
  );

  const handleCadStartCommand = useCallback(
    (cmd: CadCommandId) => {
      setCadInputValue('');
      if (cmd === 'array-rect') {
        openArrayModalForKind('rect');
        return;
      }
      if (cmd === 'array-polar') {
        openArrayModalForKind('polar');
        return;
      }
      if (cmd === 'array-path') {
        openArrayModalForKind('path');
        return;
      }
      if (cmd === 'group') {
        handleGroup();
        return;
      }
      if (cmd === 'ungroup') {
        handleUngroup();
        return;
      }
      if (cmd === 'join' && selectedIds.length >= 2) {
        handleJoinSegments();
        return;
      }
      syncToolbarToCadCommand(cmd);
      setCadSession(startCadCommandSession(cmd, toolOptions.polygonSides));
    },
    [
      handleGroup,
      handleJoinSegments,
      handleUngroup,
      openArrayModalForKind,
      selectedIds.length,
      syncToolbarToCadCommand,
      toolOptions.polygonSides,
    ]
  );

  const handleCadQuickStart = useCallback(
    (cmd: CadCommandId, firstPoint: Point2D) => {
      const init = startCadCommandSession(cmd, toolOptions.polygonSides);
      const effect = applyCadPointPick(
        init,
        firstPoint,
        cadConfig,
        buildCadCtx(),
        activeBoard.objects,
        ensureGroupsArray(activeBoard.groups),
        selectedIds
      );
      applyCadEffect(effect);
    },
    [
      activeBoard.objects,
      activeBoard.groups,
      applyCadEffect,
      buildCadCtx,
      cadConfig,
      selectedIds,
      toolOptions.polygonSides,
    ]
  );

  const handleCadPickPoint = useCallback(
    (worldPt: Point2D, pickedObjectId?: string | null) => {
      const effect = applyCadPointPick(
        cadSession,
        worldPt,
        cadConfig,
        buildCadCtx(),
        activeBoard.objects,
        ensureGroupsArray(activeBoard.groups),
        selectedIds,
        pickedObjectId
      );
      setCadInputValue('');
      applyCadEffect(effect);
    },
    [
      activeBoard.objects,
      activeBoard.groups,
      applyCadEffect,
      buildCadCtx,
      cadConfig,
      cadSession,
      selectedIds,
    ]
  );

  const handleCadSubmitCommand = useCallback(
    (raw: string) => {
      const trimmed = raw.trim();
      const upper = trimmed.toUpperCase();
      if (!trimmed && !cadSession.activeCommand && activeTool === 'fill') {
        setCadInputValue('');
        setActiveTool('select');
        return;
      }
      if (
        !cadSession.activeCommand &&
        (upper === 'F' ||
          upper === 'HATCH' ||
          upper === 'RELLENO' ||
          upper === 'SOMBREAR' ||
          upper === 'ACHURADO')
      ) {
        setCadInputValue('');
        setPendingMarkerKind(null);
        setSelectedIds([]);
        setActiveTool('fill');
        return;
      }
      const activeGuide =
        lastResolvedCursorRef.current?.tracking?.activeGuides[0] ?? null;
      const effect = executeCadCommandText(
        raw,
        cadSession,
        cursorWorldRef.current,
        cadConfig,
        buildCadCtx(),
        activeBoard.objects,
        ensureGroupsArray(activeBoard.groups),
        selectedIds,
        activeGuide
      );
      setCadInputValue('');
      applyCadEffect(effect);
    },
    [
      activeBoard.objects,
      activeBoard.groups,
      activeTool,
      applyCadEffect,
      buildCadCtx,
      cadConfig,
      cadSession,
      selectedIds,
    ]
  );

  const handleCadFinishSession = useCallback(
    (closePolyline: boolean) => {
      const effect = finishOrCloseCadSession(
        cadSession,
        closePolyline,
        buildCadCtx(),
        activeBoard.objects,
        selectedIds,
        cadConfig,
        ensureGroupsArray(activeBoard.groups)
      );
      setCadInputValue('');
      applyCadEffect(effect);
    },
    [
      activeBoard.objects,
      activeBoard.groups,
      applyCadEffect,
      buildCadCtx,
      cadConfig,
      cadSession,
      selectedIds,
    ]
  );

  const handleCadCancelSession = useCallback(() => {
    setCadInputValue('');
    setCadSession(INITIAL_CAD_SESSION);
    setActiveTool('select');
  }, []);

  const handleTrackingError = useCallback((err: unknown) => {
    console.error('[Ábaco] Error en rastreo de referencia (RAS):', err);
    setCadConfig((prev) => {
      if (!prev.trackingEnabled) return prev;
      return { ...prev, trackingEnabled: false };
    });
    setNoticeToast('Rastreo de referencia (RAS) desactivado tras un error inesperado.');
  }, []);

  const handleZOrder = useCallback(
    (action: 'front' | 'back' | 'forward' | 'backward') => {
      if (selectedIds.length === 0) return;
      pushHistory(activeBoard.objects);
      const selSet = new Set(selectedIds);
      const sorted = [...activeBoard.objects].sort((a, b) => a.zIndex - b.zIndex);
      if (action === 'front') {
        const maxZ = sorted[sorted.length - 1]?.zIndex ?? 0;
        let offset = 1;
        mutateActiveBoard((b) => ({
          ...b,
          objects: b.objects.map((o) => (selSet.has(o.id) ? { ...o, zIndex: maxZ + offset++ } : o)),
        }));
      } else if (action === 'back') {
        const minZ = sorted[0]?.zIndex ?? 1;
        let offset = 1;
        mutateActiveBoard((b) => ({
          ...b,
          objects: b.objects.map((o) =>
            selSet.has(o.id) ? { ...o, zIndex: minZ - selectedIds.length + offset++ - 1 } : o
          ),
        }));
      } else if (action === 'forward') {
        handleUpdateObjects(selectedIds, (o) => ({ ...o, zIndex: o.zIndex + 2 }), false);
      } else {
        handleUpdateObjects(selectedIds, (o) => ({ ...o, zIndex: o.zIndex - 2 }), false);
      }
    },
    [selectedIds, activeBoard.objects, mutateActiveBoard, pushHistory, handleUpdateObjects]
  );

  const handleAlign = useCallback(
    (axis: 'left' | 'center-h' | 'right' | 'top' | 'center-v' | 'bottom') => {
      if (selectedObjects.length < 2) return;
      const bbox = getObjectsBoundingBox(selectedObjects);
      if (!bbox) return;
      handleUpdateObjects(
        selectedObjects.map((o) => o.id),
        (o) => {
          switch (axis) {
            case 'left':
              return { ...o, x: bbox.x };
            case 'center-h':
              return { ...o, x: bbox.x + bbox.width / 2 - o.width / 2 };
            case 'right':
              return { ...o, x: bbox.x + bbox.width - o.width };
            case 'top':
              return { ...o, y: bbox.y };
            case 'center-v':
              return { ...o, y: bbox.y + bbox.height / 2 - o.height / 2 };
            case 'bottom':
              return { ...o, y: bbox.y + bbox.height - o.height };
          }
        },
        true
      );
    },
    [selectedObjects, handleUpdateObjects]
  );

  const handleDistribute = useCallback(
    (dir: 'horizontal' | 'vertical') => {
      if (selectedObjects.length < 3) return;
      const sorted = [...selectedObjects].sort((a, b) =>
        dir === 'horizontal' ? a.x - b.x : a.y - b.y
      );
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      if (dir === 'horizontal') {
        const totalWidth = sorted.reduce((acc, o) => acc + o.width, 0);
        const span = last.x + last.width - first.x;
        const gap = (span - totalWidth) / (sorted.length - 1);
        let curX = first.x;
        const nextPositions = new Map<string, number>();
        for (const o of sorted) {
          nextPositions.set(o.id, curX);
          curX += o.width + gap;
        }
        handleUpdateObjects(
          sorted.map((o) => o.id),
          (o) => ({ ...o, x: nextPositions.get(o.id) ?? o.x }),
          true
        );
      } else {
        const totalHeight = sorted.reduce((acc, o) => acc + o.height, 0);
        const span = last.y + last.height - first.y;
        const gap = (span - totalHeight) / (sorted.length - 1);
        let curY = first.y;
        const nextPositions = new Map<string, number>();
        for (const o of sorted) {
          nextPositions.set(o.id, curY);
          curY += o.height + gap;
        }
        handleUpdateObjects(
          sorted.map((o) => o.id),
          (o) => ({ ...o, y: nextPositions.get(o.id) ?? o.y }),
          true
        );
      }
    },
    [selectedObjects, handleUpdateObjects]
  );

  // Viewport helpers
  const zoomBy = useCallback(
    (factor: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      const cx = (rect?.width ?? 900) / 2;
      const cy = (rect?.height ?? 600) / 2;
      const oldZoom = activeBoard.viewport.zoom;
      const newZoom = clamp(oldZoom * factor, 0.12, 6);
      const wx = (cx - activeBoard.viewport.panX) / oldZoom;
      const wy = (cy - activeBoard.viewport.panY) / oldZoom;
      mutateActiveBoard(
        (b) => ({
          ...b,
          viewport: { panX: cx - wx * newZoom, panY: cy - wy * newZoom, zoom: newZoom },
        }),
        false,
        { persistViewport: true }
      );
    },
    [activeBoard.viewport, mutateActiveBoard]
  );

  // OPT: 2.6 — Callbacks estables en nivel superior (cumplen Rules of Hooks)
  const handleZoomIn = useCallback(() => zoomBy(1.15), [zoomBy]);
  const handleZoomOut = useCallback(() => zoomBy(1 / 1.15), [zoomBy]);

  const zoomReset = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    mutateActiveBoard(
      (b) => {
        if (isFixedSizeBoard(b) && b.pageWidth && b.pageHeight) {
          const sheets = normalizarHojas(b);
          const targetIdx = Math.max(0, Math.min(sheets.length - 1, activeSheetIndex));
          return {
            ...b,
            viewport: computeCenteredViewportForPage(
              b.pageWidth,
              b.pageHeight,
              rect?.width ?? 1000,
              rect?.height ?? 700,
              getSheetY(targetIdx, b.pageHeight)
            ),
          };
        }
        return { ...b, viewport: { panX: 80, panY: 60, zoom: 1 } };
      },
      false,
      { persistViewport: true }
    );
  }, [activeSheetIndex, mutateActiveBoard]);

  const fitContent = useCallback(() => {
    const objBbox = getObjectsBoundingBox(activeBoard.objects);
    const rect = stageRef.current?.getBoundingClientRect();
    const viewW = rect?.width ?? 1000;
    const viewH = rect?.height ?? 700;
    let bbox = objBbox;
    if (isFixedSizeBoard(activeBoard) && activeBoard.pageWidth && activeBoard.pageHeight) {
      const sheets = normalizarHojas(activeBoard);
      if (sheets.length > 1 || !objBbox) {
        const sheetsBox = {
          x: 0,
          y: 0,
          width: activeBoard.pageWidth,
          height: getTotalSheetsHeight(sheets.length, activeBoard.pageHeight),
        };
        if (!bbox) {
          bbox = sheetsBox;
        } else {
          const minX = Math.min(bbox.x, sheetsBox.x);
          const minY = Math.min(bbox.y, sheetsBox.y);
          const maxX = Math.max(bbox.x + bbox.width, sheetsBox.x + sheetsBox.width);
          const maxY = Math.max(bbox.y + bbox.height, sheetsBox.y + sheetsBox.height);
          bbox = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
        }
      }
    }
    if (!bbox) {
      zoomReset();
      return;
    }
    const pad = 60;
    const nextZoom = clamp(
      Math.min((viewW - pad * 2) / bbox.width, (viewH - pad * 2) / bbox.height),
      0.15,
      2.2
    );
    const panX = viewW / 2 - (bbox.x + bbox.width / 2) * nextZoom;
    const panY = viewH / 2 - (bbox.y + bbox.height / 2) * nextZoom;
    mutateActiveBoard(
      (b) => ({ ...b, viewport: { panX, panY, zoom: nextZoom } }),
      false,
      { persistViewport: true }
    );
  }, [activeBoard, mutateActiveBoard, zoomReset]);

  const smoothCenterViewportOnSheet = useCallback(
    (sheetIdx: number, pageW: number, pageH: number) => {
      try {
        if (viewportAnimRafRef.current !== null) {
          window.cancelAnimationFrame(viewportAnimRafRef.current);
          viewportAnimRafRef.current = null;
        }
        const rect = stageRef.current?.getBoundingClientRect();
        const targetVp = computeCenteredViewportForPage(
          pageW,
          pageH,
          rect?.width ?? 1000,
          rect?.height ?? 700,
          getSheetY(sheetIdx, pageH)
        );
        const curBoard =
          projectRef.current.boards.find((b) => b.id === projectRef.current.activeBoardId) ||
          projectRef.current.boards[0];
        const startVp = curBoard?.viewport ?? targetVp;
        const startTime = performance.now();
        const duration = 220;

        const step = (now: number) => {
          try {
            const elapsed = now - startTime;
            const t = Math.min(1, elapsed / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            const nextVp = {
              panX: startVp.panX + (targetVp.panX - startVp.panX) * eased,
              panY: startVp.panY + (targetVp.panY - startVp.panY) * eased,
              zoom: startVp.zoom + (targetVp.zoom - startVp.zoom) * eased,
            };
            mutateActiveBoard((b) => ({ ...b, viewport: nextVp }), false, {
              persistViewport: true,
            });
            if (t < 1) {
              viewportAnimRafRef.current = window.requestAnimationFrame(step);
            } else {
              viewportAnimRafRef.current = null;
            }
          } catch {
            viewportAnimRafRef.current = null;
          }
        };
        viewportAnimRafRef.current = window.requestAnimationFrame(step);
      } catch {
        try {
          const rect = stageRef.current?.getBoundingClientRect();
          const fallbackVp = computeCenteredViewportForPage(
            pageW,
            pageH,
            rect?.width ?? 1000,
            rect?.height ?? 700,
            getSheetY(sheetIdx, pageH)
          );
          mutateActiveBoard((b) => ({ ...b, viewport: fallbackVp }), false, {
            persistViewport: true,
          });
        } catch {
          // ignore
        }
      }
    },
    [mutateActiveBoard]
  );

  const handleAddSheetAfter = useCallback(
    (sheetIndex: number) => {
      try {
        if (!isFixedSizeBoard(activeBoard)) return;
        const sheets = normalizarHojas(activeBoard);
        if (sheets.length >= MAX_SHEETS_PER_BOARD) {
          setNoticeToast(`Máximo ${MAX_SHEETS_PER_BOARD} hojas por pizarrón.`);
          return;
        }
        const safeIdx = Math.max(0, Math.min(sheets.length - 1, sheetIndex));
        const pageW = activeBoard.pageWidth ?? 816;
        const pageH = activeBoard.pageHeight ?? 1056;
        const stride = getSheetStridePx(pageH);

        pushHistory(activeBoard.objects, activeBoard.groups, sheets);
        const newSheet: BoardSheet = { id: uid('sheet') };
        const nextSheets = [
          ...sheets.slice(0, safeIdx + 1),
          newSheet,
          ...sheets.slice(safeIdx + 1),
        ];

        mutateActiveBoard((b) => {
          const shifted = b.objects.map((obj) => {
            const owner = findSheetIndexForObject(obj, sheets.length, pageW, pageH);
            return owner > safeIdx ? translateCanvasObject(obj, 0, stride) : obj;
          });
          return {
            ...b,
            sheets: nextSheets,
            objects: recomputeAssociativeDimensions(shifted, cadConfig),
          };
        });

        setSelectedIds([]);
        equationEditSnapRef.current = null;
        textEditSnapRef.current = null;
        tableCellEditSnapRef.current = null;
        setEditingTextId(null);
        setEditingEquationId(null);
        setEditingDimensionId(null);
        setEditingTableCell(null);
        setActiveSheetIndex(safeIdx + 1);
        smoothCenterViewportOnSheet(safeIdx + 1, pageW, pageH);
      } catch (err) {
        console.error('[Ábaco] Error al agregar hoja:', err);
        setErrorToast('No se pudo agregar la nueva hoja.');
      }
    },
    [
      activeBoard,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
      smoothCenterViewportOnSheet,
    ]
  );

  const handleDuplicateSheet = useCallback(
    (sheetIndex: number) => {
      try {
        if (!isFixedSizeBoard(activeBoard)) return;
        const sheets = normalizarHojas(activeBoard);
        if (sheets.length >= MAX_SHEETS_PER_BOARD) {
          setNoticeToast(`Máximo ${MAX_SHEETS_PER_BOARD} hojas por pizarrón.`);
          return;
        }
        const safeIdx = Math.max(0, Math.min(sheets.length - 1, sheetIndex));
        const pageW = activeBoard.pageWidth ?? 816;
        const pageH = activeBoard.pageHeight ?? 1056;
        const stride = getSheetStridePx(pageH);

        pushHistory(activeBoard.objects, activeBoard.groups, sheets);
        const newSheet: BoardSheet = { id: uid('sheet') };
        const nextSheets = [
          ...sheets.slice(0, safeIdx + 1),
          newSheet,
          ...sheets.slice(safeIdx + 1),
        ];

        const curGroups = ensureGroupsArray(activeBoard.groups);
        const ownedSorted = activeBoard.objects
          .filter((obj) => findSheetIndexForObject(obj, sheets.length, pageW, pageH) === safeIdx)
          .sort((a, b) => a.zIndex - b.zIndex);
        const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
        const { clones, newGroups } = cloneObjectsWithGroupTree(
          ownedSorted,
          curGroups,
          0,
          stride,
          activeBoard.activeLayerId,
          maxZ + 1,
          { preserveLayerAndLock: true, keepGroupNames: true }
        );
        const normalizedClones = clones.map((c) =>
          c.type === 'table' ? normalizarTabla(c) : c
        );

        mutateActiveBoard((b) => {
          const shifted = b.objects.map((obj) => {
            const owner = findSheetIndexForObject(obj, sheets.length, pageW, pageH);
            return owner > safeIdx ? translateCanvasObject(obj, 0, stride) : obj;
          });
          return {
            ...b,
            sheets: nextSheets,
            objects: recomputeAssociativeDimensions(
              [...shifted, ...normalizedClones],
              cadConfig
            ),
            groups: [...ensureGroupsArray(b.groups), ...newGroups],
          };
        });

        setSelectedIds([]);
        equationEditSnapRef.current = null;
        textEditSnapRef.current = null;
        tableCellEditSnapRef.current = null;
        setEditingTextId(null);
        setEditingEquationId(null);
        setEditingDimensionId(null);
        setEditingTableCell(null);
        setActiveSheetIndex(safeIdx + 1);
        smoothCenterViewportOnSheet(safeIdx + 1, pageW, pageH);
      } catch (err) {
        console.error('[Ábaco] Error al duplicar hoja:', err);
        setErrorToast('No se pudo duplicar la hoja.');
      }
    },
    [
      activeBoard,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
      smoothCenterViewportOnSheet,
    ]
  );

  const handleRequestDeleteSheet = useCallback(
    (sheetIndex: number) => {
      try {
        if (!isFixedSizeBoard(activeBoard)) return;
        const sheets = normalizarHojas(activeBoard);
        if (sheets.length <= 1) return;
        const safeIdx = Math.max(0, Math.min(sheets.length - 1, sheetIndex));
        const pageW = activeBoard.pageWidth ?? 816;
        const pageH = activeBoard.pageHeight ?? 1056;
        const ownedCount = activeBoard.objects.filter(
          (obj) => findSheetIndexForObject(obj, sheets.length, pageW, pageH) === safeIdx
        ).length;
        setDeleteSheetConfirm({
          sheetIndex: safeIdx,
          sheetNumber: safeIdx + 1,
          ownedCount,
        });
      } catch (err) {
        console.error('[Ábaco] Error al preparar eliminación de hoja:', err);
      }
    },
    [activeBoard]
  );

  const confirmDeleteSheet = useCallback(() => {
    if (!deleteSheetConfirm) return;
    try {
      if (!isFixedSizeBoard(activeBoard)) {
        setDeleteSheetConfirm(null);
        return;
      }
      const sheets = normalizarHojas(activeBoard);
      const targetIdx = deleteSheetConfirm.sheetIndex;
      if (sheets.length <= 1 || targetIdx < 0 || targetIdx >= sheets.length) {
        setDeleteSheetConfirm(null);
        return;
      }
      const pageW = activeBoard.pageWidth ?? 816;
      const pageH = activeBoard.pageHeight ?? 1056;
      const stride = getSheetStridePx(pageH);

      pushHistory(activeBoard.objects, activeBoard.groups, sheets);
      const nextSheets = sheets.filter((_, idx) => idx !== targetIdx);
      const removedIds = new Set<string>();

      mutateActiveBoard((b) => {
        const remaining: CanvasObject[] = [];
        for (const obj of b.objects) {
          const owner = findSheetIndexForObject(obj, sheets.length, pageW, pageH);
          if (owner === targetIdx) {
            removedIds.add(obj.id);
          } else if (owner > targetIdx) {
            remaining.push(translateCanvasObject(obj, 0, -stride));
          } else {
            // Incluye elementos de hojas anteriores (owner < targetIdx) y elementos fuera de todas las hojas (owner === -1)
            remaining.push(obj);
          }
        }
        const recomputed = recomputeAssociativeDimensions(remaining, cadConfig);
        return {
          ...b,
          sheets: nextSheets,
          objects: recomputed,
          groups: pruneEmptyGroups(recomputed, ensureGroupsArray(b.groups)),
        };
      });

      setSelectedIds((prev) => prev.filter((id) => !removedIds.has(id)));
      if (equationEditSnapRef.current && removedIds.has(equationEditSnapRef.current.id)) {
        equationEditSnapRef.current = null;
      }
      if (textEditSnapRef.current && removedIds.has(textEditSnapRef.current.id)) {
        textEditSnapRef.current = null;
      }
      if (tableCellEditSnapRef.current && removedIds.has(tableCellEditSnapRef.current.objectId)) {
        tableCellEditSnapRef.current = null;
      }
      setEditingTextId((prev) => (prev && removedIds.has(prev) ? null : prev));
      setEditingEquationId((prev) => (prev && removedIds.has(prev) ? null : prev));
      setEditingDimensionId((prev) => (prev && removedIds.has(prev) ? null : prev));
      setEditingTableCell((prev) => (prev && removedIds.has(prev.objectId) ? null : prev));

      const focusIdx = Math.max(0, targetIdx - 1);
      setActiveSheetIndex(focusIdx);
      setDeleteSheetConfirm(null);
      smoothCenterViewportOnSheet(focusIdx, pageW, pageH);
    } catch (err) {
      console.error('[Ábaco] Error al eliminar hoja:', err);
      setDeleteSheetConfirm(null);
      setErrorToast('No se pudo eliminar la hoja.');
    }
  }, [
    activeBoard,
    cadConfig,
    deleteSheetConfirm,
    mutateActiveBoard,
    pushHistory,
    smoothCenterViewportOnSheet,
  ]);

  const toggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  }, []);

  const getViewportCenterWorld = useCallback(() => {
    const rect = stageRef.current?.getBoundingClientRect();
    const cx = (rect?.width ?? 900) / 2;
    const cy = (rect?.height ?? 600) / 2;
    return {
      x: (cx - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
      y: (cy - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
    };
  }, [activeBoard.viewport]);

  const startLiveEquation = useCallback(() => {
    const c = getViewportCenterWorld();
    const byLayer = getEffectiveToolByLayer(toolOptions);
    const effColor =
      byLayer.color && activeBoardLayer
        ? resolveLayerDisplayColor(activeBoardLayer, activeBoardDefaultInk)
        : toolOptions.textColor || activeBoardDefaultInk;
    const effOpacity =
      byLayer.opacity && activeBoardLayer ? resolveLayerOpacity(activeBoardLayer) : 1;
    // V1.11.8-7c: Ecuaciones nuevas con tamaño 12 por defecto sin afectar las existentes
    const newEq: EquationObject = {
      id: uid('eq'),
      type: 'equation',
      layerId: activeBoard.activeLayerId,
      x: c.x - 14,
      y: c.y - 12,
      width: 28,
      height: 24,
      rotation: 0,
      opacity: effOpacity,
      locked: false,
      zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
      latex: '\\square',
      fontSize: 12,
      color: effColor,
      backgroundColor: 'transparent',
      byLayer: { color: byLayer.color, opacity: byLayer.opacity },
    };
    handleSetEditingTextId(null);
    handleSetEditingTableCell(null, null);
    setPendingMarkerKind(null);
    handleAddObject(newEq);
    setSelectedIds([newEq.id]);
    setAreaExportMode(false);
    setEquationCursor({ path: [], offset: 0 });
    setEquationSelection(null);
    handleSetEditingEquationId(newEq.id);
    setActiveTool('select');
  }, [
    activeBoard.activeLayerId,
    activeBoard.objects,
    activeBoardDefaultInk,
    activeBoardLayer,
    getViewportCenterWorld,
    handleAddObject,
    handleSetEditingEquationId,
    handleSetEditingTableCell,
    handleSetEditingTextId,
    toolOptions,
  ]);

  const handleInsertTextObject = useCallback(() => {
    const c = getViewportCenterWorld();
    const byLayer = getEffectiveToolByLayer(toolOptions);
    const effColor =
      byLayer.color && activeBoardLayer
        ? resolveLayerDisplayColor(activeBoardLayer, activeBoardDefaultInk)
        : toolOptions.textColor;
    const effOpacity =
      byLayer.opacity && activeBoardLayer ? resolveLayerOpacity(activeBoardLayer) : 1;
    const obj: TextObject = {
      id: uid('txt'),
      type: 'text',
      layerId: activeBoard.activeLayerId,
      x: c.x - 120,
      y: c.y - 32,
      width: 240,
      height: 64,
      rotation: 0,
      opacity: effOpacity,
      locked: false,
      zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
      content: 'Cuadro de texto',
      // V1.11.8-4: Fuente por defecto Times New Roman para cuadros de texto nuevos
      fontFamily: 'times',
      fontSize: toolOptions.textFontSize,
      bold: false,
      italic: false,
      underline: false,
      align: 'left',
      color: effColor,
      backgroundColor: 'transparent',
      listStyle: 'none',
      widthMode: 'fixed',
      autoWidth: false,
      lang: getRememberedTextLang(settings.spellcheckDefaultLang),
      byLayer: { color: byLayer.color, opacity: byLayer.opacity },
      paragraphs: createParagraphsFromPlainText(
        'Cuadro de texto',
        {
          bold: false,
          italic: false,
          underline: false,
          strikethrough: false,
          fontSize: toolOptions.textFontSize,
          color: effColor,
          fontFamily: 'times',
        },
        'left'
      ),
    };
    handleSetEditingEquationId(null);
    handleSetEditingTableCell(null, null);
    setPendingMarkerKind(null);
    handleAddObject(obj);
    setSelectedIds([obj.id]);
    handleSetEditingTextId(obj.id);
    setActiveTool('select');
  }, [
    activeBoard.activeLayerId,
    activeBoard.objects,
    activeBoardDefaultInk,
    activeBoardLayer,
    getViewportCenterWorld,
    handleAddObject,
    handleSetEditingEquationId,
    handleSetEditingTableCell,
    handleSetEditingTextId,
    settings.spellcheckDefaultLang,
    toolOptions,
  ]);

  const handleInsertStickyObject = useCallback(() => {
    const c = getViewportCenterWorld();
    const obj = {
      id: uid('stk'),
      type: 'sticky' as const,
      layerId: activeBoard.activeLayerId,
      x: c.x - 105,
      y: c.y - 78,
      width: 210,
      height: 155,
      rotation: 0,
      opacity: 1,
      locked: false,
      zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
      content: 'Nota rápida...',
      backgroundColor: toolOptions.stickyColor,
      textColor: '#1e293b',
      fontSize: 14,
    };
    handleSetEditingEquationId(null);
    handleSetEditingTableCell(null, null);
    setPendingMarkerKind(null);
    handleAddObject(obj);
    setSelectedIds([obj.id]);
    handleSetEditingTextId(obj.id);
    setActiveTool('select');
  }, [
    activeBoard.activeLayerId,
    activeBoard.objects,
    getViewportCenterWorld,
    handleAddObject,
    handleSetEditingEquationId,
    handleSetEditingTableCell,
    handleSetEditingTextId,
    toolOptions.stickyColor,
  ]);

  // Inserta una nueva tabla editable (en el centro de la vista o en una posición clicada del lienzo)
  const handleInsertTable = useCallback(
    (rows: number, cols: number, mode: 'center' | 'click' = 'center', worldPos?: Point2D) => {
      const safeR = Math.max(1, Math.min(30, Math.round(rows || 3)));
      const safeC = Math.max(1, Math.min(15, Math.round(cols || 3)));
      setPendingMarkerKind(null);
      if (mode === 'click' && !worldPos) {
        setPendingTableSize({ rows: safeR, cols: safeC });
        setCadSession(INITIAL_CAD_SESSION);
        setCadInputValue('');
        setActiveTool('select');
        return;
      }
      const center = worldPos ?? getViewportCenterWorld();
      const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
      const byLayer = getEffectiveToolByLayer(toolOptions);
      const effColor =
        byLayer.color && activeBoardLayer
          ? resolveLayerDisplayColor(activeBoardLayer, activeBoardDefaultInk)
          : toolOptions.textColor;
      const effOpacity =
        byLayer.opacity && activeBoardLayer ? resolveLayerOpacity(activeBoardLayer) : 1;
      const tbl = createTableObject({
        rows: safeR,
        cols: safeC,
        layerId: activeBoard.activeLayerId,
        x: center.x,
        y: center.y,
        zIndex: maxZ,
        // V1.11.16: Tablas nuevas inician por defecto en Times New Roman 10 pt
        fontFamily: 'times',
        fontSize: 10,
        color: effColor,
        lang: getRememberedTextLang(settings.spellcheckDefaultLang),
      });
      const existingTablesCount = activeBoard.objects.filter((o) => o.type === 'table').length;
      const withLayerTbl: TableObject = {
        ...tbl,
        name: tbl.name || `Tabla ${existingTablesCount + 1}`,
        opacity: effOpacity,
        byLayer: { color: byLayer.color, opacity: byLayer.opacity },
      };
      // Si se inserta en el centro de pantalla, centra horizontal y verticalmente respecto a getViewportCenterWorld()
      const finalTbl = worldPos
        ? withLayerTbl
        : {
            ...withLayerTbl,
            x: Math.round(center.x - withLayerTbl.width / 2),
            y: Math.round(center.y - withLayerTbl.height / 2),
          };
      handleSetEditingTextId(null);
      handleSetEditingEquationId(null);
      setEditingDimensionId(null);
      handleAddObject(finalTbl);
      setPendingTableSize(null);
      setSelectedIds([finalTbl.id]);
      handleSetEditingTableCell(finalTbl.id, { r: 0, c: 0 });
      setActiveTool('select');
    },
    [
      activeBoard.activeLayerId,
      activeBoard.objects,
      activeBoardDefaultInk,
      activeBoardLayer,
      getViewportCenterWorld,
      handleAddObject,
      handleSetEditingEquationId,
      handleSetEditingTableCell,
      handleSetEditingTextId,
      settings.spellcheckDefaultLang,
      toolOptions,
    ]
  );

  // V1.11.10-4: Selecciona un marcador rápido para insertarlo con 1 clic en el lienzo
  const handleSelectPendingMarker = useCallback(
    (kind: QuickMarkerKind) => {
      handleSetEditingTextId(null);
      handleSetEditingEquationId(null);
      setEditingDimensionId(null);
      handleSetEditingTableCell(null, null);
      setPendingTableSize(null);
      setAreaExportMode(false);
      setCadSession(INITIAL_CAD_SESSION);
      setCadInputValue('');
      setActiveTool('select');
      setPendingMarkerKind(kind);
    },
    [handleSetEditingEquationId, handleSetEditingTableCell, handleSetEditingTextId]
  );

  // V1.11.10-4: Coloca el marcador rápido con 1 clic en la coordenada indicada (encima de cualquier elemento)
  const handlePlacePendingMarker = useCallback(
    (worldPt: Point2D) => {
      if (!pendingMarkerKind) return;
      const board = activeBoardRef.current;
      const maxZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
      const bundle = createQuickMarkerBundle(pendingMarkerKind, worldPt, {
        layerId: board.activeLayerId,
        zIndex: maxZ + 1,
        toolOptions,
      });
      pushHistory(board.objects, board.groups);
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions(
          [...b.objects, ...bundle.objects],
          cadConfig
        ),
        groups: bundle.group
          ? [...ensureGroupsArray(b.groups), bundle.group]
          : b.groups,
      }));
      setSelectedIds(bundle.selectedIds);
      setPendingMarkerKind(null);
      setActiveTool('select');
    },
    [cadConfig, mutateActiveBoard, pendingMarkerKind, pushHistory, toolOptions]
  );

  const handleCreatePolylineFromSelection = useCallback(() => {
    if (selectedIds.length < 2) return;
    const tolWorld = cadDistToWorldDist(cadSession.joinToleranceCad, cadConfig) || 8;
    const maxZ = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
    const res = createPolylineFromSelectedSegments(
      selectedIds,
      activeBoard.objects,
      tolWorld,
      activeBoard.activeLayerId,
      maxZ
    );
    if (!res.polylineId) {
      setCadSession((prev) => ({
        ...prev,
        statusMessage: 'Selecciona al menos dos líneas o polilíneas abiertas.',
      }));
      return;
    }
    pushHistory(activeBoard.objects, activeBoard.groups);
    mutateActiveBoard((b) => {
      const nextObjs = recomputeAssociativeDimensions(res.objects, cadConfig);
      return {
        ...b,
        objects: nextObjs,
        groups: pruneEmptyGroups(nextObjs, ensureGroupsArray(b.groups)),
      };
    });
    setSelectedIds([res.polylineId]);
    setCadSession((prev) => ({
      ...prev,
      statusMessage: `Polilínea creada a partir de ${res.consumedCount} segmento(s)`,
    }));
  }, [
    activeBoard.activeLayerId,
    activeBoard.groups,
    activeBoard.objects,
    cadConfig,
    cadSession.joinToleranceCad,
    mutateActiveBoard,
    pushHistory,
    selectedIds,
  ]);

  const handleAlignEndpoints = useCallback(
    (mode: EndpointAlignMode) => {
      if (selectedIds.length < 2) return;
      const res = alignSelectedGeometricEndpoints(selectedIds, activeBoard.objects, mode);
      if (res.alignedCount === 0) return;
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions(res.objects, cadConfig),
      }));
      setCadSession((prev) => ({
        ...prev,
        statusMessage: `Extremos alineados (${res.alignedCount} elemento(s))`,
      }));
    },
    [
      activeBoard.groups,
      activeBoard.objects,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
      selectedIds,
    ]
  );

  const handleFillClosedSelection = useCallback(
    (exitToolAfter?: unknown) => {
      if (selectedObjects.length === 0) return;
      const { layerMap } = buildEffectiveLayerMap(activeBoard);
      const unlockedTargets = selectedObjects.filter(
        (o) =>
          isObjectLayerVisible(o, layerMap) &&
          !isObjectEffectivelyLocked(o, layerMap)
      );
      const faces = detectClosedRegionsFromSelection(
        unlockedTargets,
        activeBoard.layers,
        activeBoard.layerGroups
      );
      if (faces.length === 0) {
        setNoticeToast('Contorno abierto: no se detectó un área cerrada en la selección.');
        return;
      }
      const cfg = normalizeFillConfig(toolOptions.fillOptions ?? DEFAULT_FILL_CONFIG);
      const inheritOpacity = getEffectiveToolByLayer(toolOptions).opacity;
      const sendBehind = toolOptions.fillSendBehindContours !== false;
      const activeInfo = layerMap.get(activeBoard.activeLayerId);
      const created = faces.map((face) => {
        const candidateInfo = face.contributorLayerIds[0]
          ? layerMap.get(face.contributorLayerIds[0])
          : undefined;
        const targetLayerId =
          candidateInfo && candidateInfo.effectiveVisible && !candidateInfo.effectiveLocked
            ? candidateInfo.layer.id
            : activeInfo && activeInfo.effectiveVisible && !activeInfo.effectiveLocked
            ? activeInfo.layer.id
            : activeBoard.activeLayerId;
        return buildFillShapeFromFace(
          face,
          cfg,
          targetLayerId,
          activeBoard.layers,
          activeBoardDefaultInk,
          undefined,
          inheritOpacity,
          sendBehind
        );
      });
      pushHistory(activeBoard.objects, activeBoard.groups);
      mutateActiveBoard((b) => ({
        ...b,
        objects: recomputeAssociativeDimensions([...b.objects, ...created], cadConfig),
      }));
      if (exitToolAfter === true) {
        setSelectedIds([]);
        setActiveTool('select');
      } else {
        setSelectedIds(created.map((c) => c.id));
      }
      setNoticeToast(
        created.length === 1
          ? 'Relleno aplicado al contorno cerrado.'
          : `Se rellenaron ${created.length} áreas cerradas.`
      );
    },
    [
      activeBoard,
      activeBoardDefaultInk,
      cadConfig,
      mutateActiveBoard,
      pushHistory,
      selectedObjects,
      toolOptions,
    ]
  );

  const applyFillConfigToShapeObj = useCallback(
    (shape: ShapeObject, nextCfg: FillConfig): ShapeObject => {
      const normalized = normalizeFillConfig(nextCfg);
      const effectiveColor =
        normalized.mode === 'none'
          ? 'transparent'
          : normalized.useLayerColor
          ? resolveShapeLayerColor(shape.layerId, activeBoard.layers, activeBoardDefaultInk)
          : normalized.color;
      return {
        ...shape,
        fillConfig: normalized,
        fillColor: effectiveColor,
      };
    },
    [activeBoard.layers, activeBoardDefaultInk]
  );

  const fillRibbonState = useMemo(() => {
    if (activeTool === 'fill') {
      const cfg = normalizeFillConfig(toolOptions.fillOptions ?? DEFAULT_FILL_CONFIG);
      const applyMode = toolOptions.fillApplyMode ?? 'point';
      let hasSelectionToFill = false;
      if (applyMode === 'selection' && selectedObjects.length > 0) {
        const { layerMap } = buildEffectiveLayerMap(activeBoard);
        const unlocked = selectedObjects.filter(
          (o) =>
            isObjectLayerVisible(o, layerMap) &&
            !isObjectEffectivelyLocked(o, layerMap)
        );
        hasSelectionToFill =
          unlocked.length > 0 &&
          detectClosedRegionsFromSelection(
            unlocked,
            activeBoard.layers,
            activeBoard.layerGroups
          ).length > 0;
      }
      return {
        contextKind: 'tool' as const,
        applyMode,
        config: cfg,
        isMixed: false,
        sendBehindContours: toolOptions.fillSendBehindContours !== false,
        hasSelectionToFill,
        selectionCount: selectedObjects.length,
      };
    }

    if (selectedFillObjects.length > 0) {
      const configs = selectedFillObjects.map((f) => resolveEffectiveShapeFillConfig(f));
      const first = configs[0];
      const isMixed = configs.some(
        (c) =>
          c.mode !== first.mode ||
          c.color !== first.color ||
          c.useLayerColor !== first.useLayerColor ||
          Math.abs(c.opacity - first.opacity) > 0.02 ||
          c.hatchPattern !== first.hatchPattern
      );
      const nonFills = activeBoard.objects.filter(
        (o) => !(o.type === 'shape' && Boolean(o.isFillObject))
      );
      const sendBehindContours = selectedFillObjects.every((f) => {
        const overlapping = nonFills.filter(
          (c) =>
            c.x <= f.x + f.width &&
            c.x + c.width >= f.x &&
            c.y <= f.y + f.height &&
            c.y + c.height >= f.y
        );
        const refList = overlapping.length > 0 ? overlapping : nonFills;
        if (refList.length === 0) return toolOptions.fillSendBehindContours !== false;
        const minZ = refList.reduce((m, c) => Math.min(m, c.zIndex), Infinity);
        return f.zIndex <= minZ;
      });
      return {
        contextKind: 'edit-object' as const,
        applyMode: (toolOptions.fillApplyMode ?? 'point') as 'point' | 'selection',
        config: first,
        isMixed,
        sendBehindContours,
        hasSelectionToFill: false,
        selectionCount: selectedFillObjects.length,
      };
    }

    return null;
  }, [
    activeTool,
    toolOptions.fillOptions,
    toolOptions.fillApplyMode,
    toolOptions.fillSendBehindContours,
    selectedObjects,
    selectedFillObjects,
    activeBoard,
  ]);

  const handleFillRibbonStartPreview = useCallback(() => {
    if (activeTool === 'fill' || selectedFillObjects.length === 0) return;
    fillRibbonPreviewSnapRef.current = activeBoard.objects;
  }, [activeBoard.objects, activeTool, selectedFillObjects.length]);

  const handleFillRibbonCancelPreview = useCallback(() => {
    const snap = fillRibbonPreviewSnapRef.current;
    fillRibbonPreviewSnapRef.current = null;
    if (!snap) return;
    const snapMap = new Map(snap.map((o) => [o.id, o]));
    handleUpdateObjects(
      snap.map((o) => o.id),
      (o) => snapMap.get(o.id) ?? o,
      false
    );
  }, [handleUpdateObjects]);

  const handleFillRibbonChangeConfig = useCallback(
    (nextCfg: FillConfig, recordHistory = true) => {
      if (activeTool === 'fill') {
        setToolOptions((prev) => ({ ...prev, fillOptions: nextCfg }));
        return;
      }
      if (selectedFillObjects.length === 0) return;
      const { layerMap } = buildEffectiveLayerMap(activeBoard);
      const editableIds = selectedFillObjects
        .filter((f) => !isObjectEffectivelyLocked(f, layerMap))
        .map((f) => f.id);
      if (editableIds.length === 0) return;
      handleUpdateObjects(
        editableIds,
        (o) => applyFillConfigToShapeObj(o as ShapeObject, nextCfg),
        recordHistory
      );
    },
    [
      activeBoard,
      activeTool,
      applyFillConfigToShapeObj,
      handleUpdateObjects,
      selectedFillObjects,
    ]
  );

  const handleFillRibbonPreviewConfig = useCallback(
    (nextCfg: FillConfig) => {
      handleFillRibbonChangeConfig(nextCfg, false);
    },
    [handleFillRibbonChangeConfig]
  );

  const handleFillRibbonCommitConfig = useCallback(
    (nextCfg: FillConfig) => {
      if (activeTool === 'fill') {
        setToolOptions((prev) => ({ ...prev, fillOptions: nextCfg }));
        return;
      }
      if (selectedFillObjects.length === 0) return;
      const { layerMap } = buildEffectiveLayerMap(activeBoard);
      const editableIds = selectedFillObjects
        .filter((f) => !isObjectEffectivelyLocked(f, layerMap))
        .map((f) => f.id);
      if (editableIds.length === 0) {
        fillRibbonPreviewSnapRef.current = null;
        return;
      }
      const snap = fillRibbonPreviewSnapRef.current;
      fillRibbonPreviewSnapRef.current = null;
      if (snap) {
        pushHistory(snap, activeBoard.groups);
        handleUpdateObjects(
          editableIds,
          (o) => applyFillConfigToShapeObj(o as ShapeObject, nextCfg),
          false
        );
      } else {
        handleUpdateObjects(
          editableIds,
          (o) => applyFillConfigToShapeObj(o as ShapeObject, nextCfg),
          true
        );
      }
    },
    [
      activeBoard,
      activeTool,
      applyFillConfigToShapeObj,
      handleUpdateObjects,
      pushHistory,
      selectedFillObjects,
    ]
  );

  const handleFillRibbonToggleSendBehind = useCallback(() => {
    if (activeTool === 'fill') {
      setToolOptions((prev) => ({
        ...prev,
        fillSendBehindContours: !(prev.fillSendBehindContours !== false),
      }));
      return;
    }
    if (selectedFillObjects.length === 0 || !fillRibbonState) return;
    const { layerMap } = buildEffectiveLayerMap(activeBoard);
    const editable = selectedFillObjects.filter(
      (f) => !isObjectEffectivelyLocked(f, layerMap)
    );
    if (editable.length === 0) return;
    const nextBehind = !fillRibbonState.sendBehindContours;
    const nonFills = activeBoard.objects.filter(
      (o) => !(o.type === 'shape' && Boolean(o.isFillObject))
    );
    const editableIds = editable.map((f) => f.id);
    handleUpdateObjects(
      editableIds,
      (o) => {
        const overlapping = nonFills.filter(
          (c) =>
            c.x <= o.x + o.width &&
            c.x + c.width >= o.x &&
            c.y <= o.y + o.height &&
            c.y + c.height >= o.y
        );
        const refList = overlapping.length > 0 ? overlapping : nonFills;
        if (refList.length === 0) return o;
        const targetZ = nextBehind
          ? Math.round(
              (refList.reduce((m, c) => Math.min(m, c.zIndex), Infinity) - 0.01) * 1000
            ) / 1000
          : Math.round(
              (refList.reduce((m, c) => Math.max(m, c.zIndex), -Infinity) + 0.01) * 1000
            ) / 1000;
        return { ...o, zIndex: targetZ };
      },
      true
    );
  }, [
    activeBoard,
    activeTool,
    fillRibbonState,
    handleUpdateObjects,
    selectedFillObjects,
  ]);

  const handleFillRibbonApplyOrFinish = useCallback(() => {
    if (activeTool === 'fill') {
      if ((toolOptions.fillApplyMode ?? 'point') === 'selection' && selectedObjects.length > 0) {
        handleFillClosedSelection(true);
        return;
      }
      setFillOpenContourNotice(false);
      setSelectedIds([]);
      setActiveTool('select');
      return;
    }
    fillEditSessionSnapRef.current = null;
    fillRibbonPreviewSnapRef.current = null;
    setSelectedIds([]);
  }, [activeTool, handleFillClosedSelection, selectedObjects.length, toolOptions.fillApplyMode]);

  const handleFillRibbonCancel = useCallback(() => {
    if (activeTool === 'fill') {
      setFillOpenContourNotice(false);
      setSelectedIds([]);
      setActiveTool('select');
      return;
    }
    const sessionSnap = fillEditSessionSnapRef.current;
    fillEditSessionSnapRef.current = null;
    fillRibbonPreviewSnapRef.current = null;
    if (sessionSnap) {
      const snapMap = new Map(sessionSnap.objects.map((o) => [o.id, o]));
      mutateActiveBoard(
        (b) => ({
          ...b,
          objects: recomputeAssociativeDimensions(
            b.objects.map((o) => snapMap.get(o.id) ?? o),
            cadConfig
          ),
        }),
        true
      );
      setUndoStack((prev) => prev.slice(0, sessionSnap.undoLen));
    }
    setSelectedIds([]);
  }, [activeTool, cadConfig, mutateActiveBoard]);

  const handleExecuteQuickCatalogItem = useCallback(
    (item: CadCatalogItem) => {
      setQuickCmdOpen(false);
      const exec = item.execution;
      if (exec.kind === 'cad') {
        handleCadSubmitCommand(exec.commandText);
        return;
      }
      if (exec.kind === 'shape-tool') {
        setCadSession(INITIAL_CAD_SESSION);
        setCadInputValue('');
        setToolOptions((p) => ({ ...p, shapeKind: exec.shapeKind }));
        setActiveTool('shape');
        return;
      }
      setCadSession(INITIAL_CAD_SESSION);
      setCadInputValue('');
      switch (exec.actionId) {
        case 'select':
          setActiveTool('select');
          break;
        case 'hand':
          setActiveTool('hand');
          break;
        case 'pen':
          setActiveTool('pen');
          break;
        case 'eraser':
          setActiveTool('eraser');
          break;
        case 'cut':
          setActiveTool('cut');
          break;
        case 'fill':
          setSelectedIds([]);
          setActiveTool('fill');
          break;
        case 'text':
          handleInsertTextObject();
          break;
        case 'sticky':
          handleInsertStickyObject();
          break;
        case 'equation':
          startLiveEquation();
          break;
        case 'graph':
          setGraphModal({ open: true, editing: null });
          break;
        case 'import-file':
          fileImportInputRef.current?.click();
          break;
        case 'export':
          setShowExportModal(true);
          break;
        case 'settings':
          setShowSettingsModal(true);
          break;
      }
    },
    [
      handleCadSubmitCommand,
      handleInsertStickyObject,
      handleInsertTextObject,
      startLiveEquation,
    ]
  );

  const insertEquationSnippet = useCallback(
    (snippet: string) => {
      if (!editingEquation) return;
      equationEditorRef.current?.pushCheckpoint('discrete');
      const next = applySnippetAtCursor(editingEquation.latex, equationCursor, snippet);
      handleUpdateObjects(
        [editingEquation.id],
        (o) => ({ ...(o as EquationObject), latex: next.latex }),
        false
      );
      setEquationCursor(next.cursor);
      requestAnimationFrame(() => {
        equationInputRef.current?.focus({ preventScroll: true });
      });
    },
    [editingEquation, equationCursor, handleUpdateObjects]
  );

  const jumpNextEquationPlaceholder = useCallback(() => {
    if (!editingEquation) return;
    setEquationCursor(jumpToNextSlotCursor(editingEquation.latex, equationCursor, false));
    requestAnimationFrame(() => {
      equationInputRef.current?.focus({ preventScroll: true });
    });
  }, [editingEquation, equationCursor]);

  // V1.11.10-12: Inserta una tabla editable construida desde Excel / CSV / portapapeles en una sola acción de historial
  const insertTableFromMatrix = useCallback(
    (matrix: string[][], targetWorld?: Point2D | null) => {
      const board = activeBoardRef.current;
      const rect = stageRef.current?.getBoundingClientRect();
      const fallbackCenter: Point2D = {
        x: ((rect?.width ?? 900) / 2 - board.viewport.panX) / board.viewport.zoom,
        y: ((rect?.height ?? 600) / 2 - board.viewport.panY) / board.viewport.zoom,
      };
      const center =
        targetWorld ??
        contextMenuWorldRef.current ??
        lastCanvasCursorWorldRef.current ??
        fallbackCenter;
      contextMenuWorldRef.current = null;

      const maxZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
      const { table, truncatedRows, truncatedCols } = createTableObjectFromMatrix(matrix, {
        x: center.x,
        y: center.y,
        layerId: board.activeLayerId,
        zIndex: maxZ,
        fontFamily: 'times',
        fontSize: 10,
        color: toolOptions.textColor,
        lang: getRememberedTextLang(settings.spellcheckDefaultLang),
      });

      let x = Math.round(center.x - table.width / 2);
      let y = Math.round(center.y - table.height / 2);

      if (isFixedSizeBoard(board) && board.pageWidth && board.pageHeight) {
        const sheets = normalizarHojas(board);
        const sheetIdx = findClosestSheetIndexForWorldY(
          center.y,
          sheets.length,
          board.pageHeight
        );
        const sheetTop = getSheetY(sheetIdx, board.pageHeight);
        const sheetSettings = normalizarAjustesHoja(board);
        let minX = 0;
        let minY = sheetTop;
        let maxX = board.pageWidth;
        let maxY = sheetTop + board.pageHeight;

        if (sheetSettings.showFrame && sheetSettings.clipToFrame) {
          const frame = computePageFrameGeometry(
            board.pageWidth,
            board.pageHeight,
            board.gridSize || 28,
            sheetSettings.frameMarginMm,
            board.backgroundPattern
          );
          minX = frame.x;
          minY = sheetTop + frame.y;
          maxX = frame.x + frame.width;
          maxY = sheetTop + frame.y + frame.height;
        }

        x = maxX - minX >= table.width ? clamp(x, minX, maxX - table.width) : minX;
        y = maxY - minY >= table.height ? clamp(y, minY, maxY - table.height) : minY;
      }

      const finalTable: TableObject = { ...table, x, y };
      handleSetEditingTextId(null);
      handleSetEditingEquationId(null);
      setEditingDimensionId(null);
      handleSetEditingTableCell(null, null);
      setPendingTableSize(null);
      setPendingMarkerKind(null);
      handleAddObject(finalTable);
      setSelectedIds([finalTable.id]);
      setActiveTool('select');

      if (truncatedRows > 0 || truncatedCols > 0) {
        setNoticeToast(
          `Tabla pegada/importada (máx. 30 filas × 15 columnas). Se omitieron ${truncatedRows} fila(s) y ${truncatedCols} columna(s) adicionales.`
        );
      }
    },
    [
      handleAddObject,
      handleSetEditingEquationId,
      handleSetEditingTableCell,
      handleSetEditingTextId,
      settings.spellcheckDefaultLang,
      toolOptions.textColor,
    ]
  );
  insertTableFromMatrixRef.current = insertTableFromMatrix;

  // V1.11.10-12: Convierte la hoja activa de un documento XLSX en tabla editable con una sola acción de historial
  const handleConvertDocumentToTable = useCallback(
    async (docId: string) => {
      const board = activeBoardRef.current;
      const doc = board.objects.find(
        (o): o is DocumentObject =>
          o.id === docId && o.type === 'document' && o.docKind === 'xlsx'
      );
      if (!doc || doc.locked || doc.isReferenceBackground) return;
      const textColor = toolOptionsRef.current.textColor;
      const defaultSpellcheckLang = settingsRef.current.spellcheckDefaultLang;
      try {
        const { createTableObjectFromDocumentSheet } = await import('./utils/documentImporter');
        const maxZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
        const { table, truncatedRows, truncatedCols } = createTableObjectFromDocumentSheet(
          doc,
          board.activeLayerId,
          Math.max(maxZ, doc.zIndex),
          {
            fontFamily: 'times',
            fontSize: 10,
            color: textColor,
            lang: getRememberedTextLang(defaultSpellcheckLang),
          }
        );
        const curBoard = activeBoardRef.current;
        if (!curBoard.objects.some((o) => o.id === docId)) return;
        const currentCadConfig = cadConfigRef.current;
        handleSetEditingTextId(null);
        handleSetEditingEquationId(null);
        setEditingDimensionId(null);
        handleSetEditingTableCell(null, null);
        pushHistory(curBoard.objects, curBoard.groups, curBoard.sheets);
        mutateActiveBoard((b) => ({
          ...b,
          objects: recomputeAssociativeDimensions(
            b.objects.map((o) => (o.id === docId ? table : o)),
            currentCadConfig
          ),
        }));
        setSelectedIds([table.id]);
        if (truncatedRows > 0 || truncatedCols > 0) {
          setNoticeToast(
            `Hoja convertida a tabla editable (máx. 30 × 15). Se omitieron ${truncatedRows} fila(s) y ${truncatedCols} columna(s) adicionales.`
          );
        }
      } catch {
        setErrorToast('No se pudo convertir la hoja de cálculo en una tabla editable.');
      }
    },
    [
      handleSetEditingEquationId,
      handleSetEditingTableCell,
      handleSetEditingTextId,
      mutateActiveBoard,
      pushHistory,
    ]
  );

  // Import external files (via drop, button, table import, or clipboard image paste)
  const processIncomingFiles = useCallback(
    async (
      files: FileList | File[],
      worldX?: number,
      worldY?: number,
      options?: { preferTable?: boolean }
    ) => {
      // OPT: 1.1 — Carga diferida del importador de archivos solo al importar
      const { importExternalFile } = await import('./utils/documentImporter');
      const center =
        worldX !== undefined && worldY !== undefined
          ? { x: worldX, y: worldY }
          : getViewportCenterWorld();
      let z = activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
      let truncWarning: { rows: number; cols: number } | null = null;

      const list = Array.from(files);
      for (let i = 0; i < list.length; i++) {
        try {
          const obj = await importExternalFile(
            list[i],
            center.x + i * 32,
            center.y + i * 32,
            activeBoard.activeLayerId,
            z++,
            {
              preferTable: options?.preferTable,
              fontFamily: 'times',
              fontSize: 10,
              color: toolOptions.textColor,
              lang: getRememberedTextLang(settings.spellcheckDefaultLang),
              onTableTruncated: (rows, cols) => {
                truncWarning = { rows, cols };
              },
            }
          );
          handleAddObject(obj);
          setSelectedIds([obj.id]);
        } catch (err) {
          setErrorToast(
            `No se pudo importar "${list[i].name}": ${err instanceof Error ? err.message : 'formato no compatible'}`
          );
        }
      }
      if (truncWarning) {
        const w = truncWarning as { rows: number; cols: number };
        setNoticeToast(
          `Tabla importada (máx. 30 × 15). Se omitieron ${w.rows} fila(s) y ${w.cols} columna(s) adicionales.`
        );
      }
    },
    [
      activeBoard.activeLayerId,
      activeBoard.objects,
      getViewportCenterWorld,
      handleAddObject,
      settings.spellcheckDefaultLang,
      toolOptions.textColor,
    ]
  );
  processIncomingFilesRef.current = processIncomingFiles;

  // V1.11.15: Crea e inserta un cuadro de texto limpio directamente desde texto/HTML del portapapeles en la coordenada indicada
  const insertPastedClipboardText = useCallback(
    (
      rawPlainText: string,
      rawHtmlText: string,
      options?: { plainOnly?: boolean; targetWorld?: Point2D | null }
    ): boolean => {
      const cleaned = extractCleanTextFromClipboard(rawPlainText, rawHtmlText, {
        plainOnly: Boolean(options?.plainOnly),
      });
      if (!cleaned.hasContent) return false;
      const rect = stageRef.current?.getBoundingClientRect();
      const fallbackCenter: Point2D = {
        x: ((rect?.width ?? 900) / 2 - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
        y: ((rect?.height ?? 600) / 2 - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
      };
      const targetPt =
        options?.targetWorld ??
        contextMenuWorldRef.current ??
        lastCanvasClickWorldRef.current ??
        lastCanvasCursorWorldRef.current ??
        fallbackCenter;
      contextMenuWorldRef.current = null;
      lastCanvasClickWorldRef.current = null;

      const pastedObj = createPastedTextObject({
        id: uid('txt'),
        board: activeBoard,
        cleaned,
        targetWorld: targetPt,
        fontSize: toolOptions.textFontSize,
        fontFamily: 'times',
        color: toolOptions.textColor,
        lang: getRememberedTextLang(settings.spellcheckDefaultLang),
      });
      handleSetEditingEquationId(null);
      handleSetEditingTableCell(null, null);
      handleSetEditingTextId(null);
      setPendingMarkerKind(null);
      handleAddObject(pastedObj);
      setSelectedIds([pastedObj.id]);
      setActiveTool('select');
      return true;
    },
    [
      activeBoard,
      handleAddObject,
      handleSetEditingEquationId,
      handleSetEditingTableCell,
      handleSetEditingTextId,
      settings.spellcheckDefaultLang,
      toolOptions.textColor,
      toolOptions.textFontSize,
    ]
  );
  insertPastedClipboardTextRef.current = insertPastedClipboardText;

  const handlePasteExternalText = useCallback((plainOnly: boolean) => {
    const rect = stageRef.current?.getBoundingClientRect();
    const fallbackCenter: Point2D = {
      x: ((rect?.width ?? 900) / 2 - activeBoard.viewport.panX) / activeBoard.viewport.zoom,
      y: ((rect?.height ?? 600) / 2 - activeBoard.viewport.panY) / activeBoard.viewport.zoom,
    };
    const capturedTarget =
      contextMenuWorldRef.current ??
      lastCanvasClickWorldRef.current ??
      lastCanvasCursorWorldRef.current ??
      fallbackCenter;
    contextMenuWorldRef.current = null;

    if (typeof navigator === 'undefined' || !navigator.clipboard) {
      setNoticeToast('El portapapeles directo no está disponible; usa Ctrl+V sobre el lienzo.');
      return;
    }

    void (async () => {
      try {
        let plainText = '';
        let htmlText = '';
        if (!plainOnly && typeof navigator.clipboard.read === 'function') {
          const clipItems = await navigator.clipboard.read();
          for (const item of clipItems) {
            if (!htmlText && item.types.includes('text/html')) {
              const blob = await item.getType('text/html');
              htmlText = await blob.text();
            }
            if (!plainText && item.types.includes('text/plain')) {
              const blob = await item.getType('text/plain');
              plainText = await blob.text();
            }
          }
        } else if (typeof navigator.clipboard.readText === 'function') {
          plainText = await navigator.clipboard.readText();
        } else if (typeof navigator.clipboard.read === 'function') {
          const clipItems = await navigator.clipboard.read();
          for (const item of clipItems) {
            if (!plainText && item.types.includes('text/plain')) {
              const blob = await item.getType('text/plain');
              plainText = await blob.text();
            }
          }
        }

        const inserted = insertPastedClipboardTextRef.current?.(
          plainText,
          plainOnly ? '' : htmlText,
          { plainOnly, targetWorld: capturedTarget }
        );
        if (inserted) {
          markSystemClipboardPreferred();
        } else {
          setNoticeToast('No se encontró texto legible en el portapapeles.');
        }
      } catch {
        setNoticeToast(
          'El navegador bloqueó el acceso directo al portapapeles; usa Ctrl+V sobre la pizarra.'
        );
      }
    })();
  }, [activeBoard.viewport.panX, activeBoard.viewport.panY, activeBoard.viewport.zoom]);

  // V1.11.8-1: Sincronización de eventos externos del portapapeles (capturas PNG internas o cambio de ventana)
  useEffect(() => {
    const onWindowBlur = () => {
      markInternalClipboardBlurred();
    };
    const onSystemClipboardUpdated = () => {
      markSystemClipboardPreferred();
    };
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('abaco:system-clipboard-updated', onSystemClipboardUpdated);
    return () => {
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('abaco:system-clipboard-updated', onSystemClipboardUpdated);
    };
  }, []);

  // Paste Excel tables, images/screenshots, plain/rich text, or internal whiteboard elements prioritizing the most recent copy source
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        editingTableCell ||
        (target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable ||
            Boolean(target.closest('[role="dialog"], [aria-modal="true"]'))))
      ) {
        return;
      }

      const rawPlainText = e.clipboardData?.getData('text/plain') || '';
      const plainText = rawPlainText.trim();
      const htmlText = e.clipboardData?.getData('text/html') || '';

      // V1.11.16: Si hay una tabla seleccionada con celdas seleccionadas, pegar celdas (fórmulas/TSV) dentro de la tabla
      const selTbl =
        selectedObjects.length === 1 && selectedObjects[0].type === 'table' && !selectedObjects[0].locked
          ? (selectedObjects[0] as TableObject)
          : null;
      const selTblCoords = selTbl ? selectedTableCellsByTableId[selTbl.id] || [] : [];
      if (selTbl && selTblCoords.length > 0) {
        const anchorPt = selTblCoords[0];
        const cellClip = tableCellClipboardRef.current;
        if (cellClip && (!plainText || plainText === cellClip.data.tsv.trim())) {
          e.preventDefault();
          handleTablePasteCells(selTbl.id, anchorPt);
          return;
        }
        const pastedExternal = pasteTabularTextIntoTable(
          selTbl,
          anchorPt.r,
          anchorPt.c,
          rawPlainText,
          htmlText
        );
        if (pastedExternal) {
          e.preventDefault();
          handleUpdateObjects([selTbl.id], () => pastedExternal.table, true);
          return;
        }
      }

      const meta = getInternalClipboardMeta();
      const internalClip = getInternalClipboard();
      const shouldPreferInternal = Boolean(
        internalClip &&
          internalClip.objects.length > 0 &&
          meta.preferInternal &&
          !meta.blurredSinceCopy
      );

      // V1.11.10-12: Detectar tabla copiada desde Excel / hoja de cálculo antes de revisar imágenes (Excel suele adjuntar PNG + HTML/TSV)
      const tabularMatrix = parseClipboardTabularMatrix(rawPlainText, htmlText, {
        requireTabForPlainText: true,
      });
      if (!shouldPreferInternal && tabularMatrix) {
        e.preventDefault();
        markSystemClipboardPreferred();
        const targetPt = lastCanvasClickWorldRef.current ?? lastCanvasCursorWorldRef.current;
        insertTableFromMatrix(tabularMatrix, targetPt);
        return;
      }

      const items = e.clipboardData?.items;
      const imageFiles: File[] = [];
      if (items) {
        for (const item of Array.from(items)) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) imageFiles.push(file);
          }
        }
      }

      if (imageFiles.length > 0) {
        // IMPORTANTE: Leer sincrónicamente preventDefault antes de esperar promesas si existe posibilidad de pegado
        e.preventDefault();
        const digest = await computeImageBlobDigest(imageFiles[0]);
        const seenBeforeCopy =
          lastSeenImageDigestRef.current !== null &&
          lastSeenImageDigestRef.current.digest === digest &&
          lastSeenImageDigestRef.current.seenAt < meta.copiedAt;
        const shouldPreferInternalOverStaleScreenshot = Boolean(
          internalClip &&
            internalClip.objects.length > 0 &&
            meta.preferInternal &&
            (!meta.blurredSinceCopy || seenBeforeCopy)
        );

        if (shouldPreferInternalOverStaleScreenshot && internalClip) {
          handlePaste(internalClip, { mode: 'paste' });
          return;
        }

        lastSeenImageDigestRef.current = { digest, seenAt: Date.now() };
        markSystemClipboardPreferred();
        const targetPt = lastCanvasClickWorldRef.current ?? lastCanvasCursorWorldRef.current;
        await processIncomingFiles(imageFiles, targetPt?.x, targetPt?.y);
        return;
      }

      if (
        (shouldPreferInternal ||
          (internalClip && internalClip.objects.length > 0 && !plainText && !htmlText.trim())) &&
        internalClip
      ) {
        e.preventDefault();
        handlePaste(internalClip, { mode: 'paste' });
        return;
      }

      // V1.11.15: Pegado directo de texto externo desde portapapeles sobre la pizarra sin recuadro previo
      if (plainText || htmlText.trim()) {
        const targetPt = lastCanvasClickWorldRef.current ?? lastCanvasCursorWorldRef.current;
        if (
          insertPastedClipboardTextRef.current?.(rawPlainText, htmlText, {
            targetWorld: targetPt,
          })
        ) {
          e.preventDefault();
          markSystemClipboardPreferred();
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [
    editingTableCell,
    handlePaste,
    insertTableFromMatrix,
    processIncomingFiles,
    selectedObjects,
    selectedTableCellsByTableId,
    handleTablePasteCells,
    handleUpdateObjects,
  ]);

  // Cierra la edición de celda si la tabla deja de estar seleccionada
  useEffect(() => {
    if (editingTableCell && !selectedIds.includes(editingTableCell.objectId)) {
      handleSetEditingTableCell(null, null);
    }
  }, [editingTableCell, handleSetEditingTableCell, selectedIds]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '.') {
        e.preventDefault();
        setCleanWorkMode((v) => !v);
        return;
      }

      if (e.key === 'Escape' && deleteSheetConfirm) {
        e.preventDefault();
        setDeleteSheetConfirm(null);
        return;
      }

      if (e.key === 'Escape' && arrayPickMode) {
        e.preventDefault();
        matrixInspectorPickGroupIdRef.current = null;
        setArrayPickMode(null);
        return;
      }

      if (e.key === 'Escape' && arrayModal.open && !arrayPickMode) {
        e.preventDefault();
        setArrayPickMode(null);
        setLivePathArrayDraft(null);
        matrixModalEditSnapSavedRef.current = false;
        setArrayModal({ open: false, kind: 'rect', editingGroupId: null });
        return;
      }

      // Function-key drafting toggles work globally even when CAD command bar is focused
      if (e.key === 'F3') {
        e.preventDefault();
        setCadConfig((prev) => ({ ...prev, osnapEnabled: !prev.osnapEnabled }));
        return;
      }
      if (e.key === 'F7') {
        e.preventDefault();
        toggleGridVisible();
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        setCadConfig((prev) => ({
          ...prev,
          ortho: !prev.ortho,
          polar: !prev.ortho ? false : prev.polar,
        }));
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        updateCadConfig({ gridSnap: !cadConfig.gridSnap });
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        setCadConfig((prev) => ({
          ...prev,
          polar: !prev.polar,
          ortho: !prev.polar ? false : prev.ortho,
        }));
        return;
      }
      if (
        FEATURE_TRACKING_ENABLED &&
        e.key === 'F11' &&
        e.shiftKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        e.preventDefault();
        setCadConfig((prev) => ({ ...prev, trackingEnabled: !prev.trackingEnabled }));
        return;
      }
      if (e.key === 'F12') {
        e.preventDefault();
        setCadConfig((prev) => ({ ...prev, dynInput: !prev.dynInput }));
        return;
      }

      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isTextInput) return;

      const ctrl = e.ctrlKey || e.metaKey;
      const hasActiveInlineEditor = Boolean(
        editingTextId || editingEquationId || editingDimensionId || editingTableCell
      );

      // V1.11.10-1 / V1.11.10-3: Si hay un editor en línea abierto y el foco se movió fuera del campo (p. ej. cinta/select/body),
      // redirige Ctrl+Z / Ctrl+Y al editor activo y bloquea los atajos globales del lienzo
      if (hasActiveInlineEditor) {
        const keyLower = e.key.toLowerCase();
        if (ctrl && (keyLower === 'z' || keyLower === 'y')) {
          e.preventDefault();
          if (editingEquationId) {
            if (keyLower === 'z' && !e.shiftKey) {
              equationEditorRef.current?.undo();
            } else {
              equationEditorRef.current?.redo();
            }
            equationInputRef.current?.focus({ preventScroll: true });
          } else if (editingTextId || editingTableCell) {
            if (keyLower === 'z' && !e.shiftKey) {
              activeRichTextEditorRef.current?.undo();
            } else {
              activeRichTextEditorRef.current?.redo();
            }
            activeRichTextEditorRef.current?.focus();
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          if (activeInlineEquation) {
            activeRichTextEditorRef.current?.finishInlineEquationEditing(true);
            return;
          }
          handleSetEditingEquationId(null);
          handleSetEditingTextId(null);
          setEditingDimensionId(null);
          handleSetEditingTableCell(null, null);
          return;
        }
        return;
      }

      if (target && target.tagName === 'SELECT') return;

      // V1.11.10-4: Esc cancela el modo de inserción de marcador rápido
      if (e.key === 'Escape' && pendingMarkerKind) {
        e.preventDefault();
        setPendingMarkerKind(null);
        return;
      }

      // V1.11.10-5: Esc limpia selección de celdas de tabla cuando no hay edición de texto activa
      if (
        e.key === 'Escape' &&
        !hasActiveInlineEditor &&
        selectedObjects.length === 1 &&
        selectedObjects[0].type === 'table' &&
        (selectedTableCellsByTableId[selectedObjects[0].id]?.length ?? 0) > 0
      ) {
        e.preventDefault();
        setClearTableCellSelVersion((v) => v + 1);
        return;
      }

      if (quickCmdOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setQuickCmdOpen(false);
        }
        return;
      }

      const anyBlockingModal =
        showSettingsModal ||
        showExportModal ||
        showProjectManager ||
        showLayerManagerModal ||
        newBoardModal.open ||
        saveBlockModal.open ||
        equationModal.open ||
        Boolean(inlineTextEquationModal) ||
        graphModal.open ||
        arrayModal.open ||
        Boolean(deleteSheetConfirm) ||
        Boolean(editingTextId || editingEquationId || editingDimensionId || editingTableCell);

      // V1.11.17 — Bloque 4: Confirmar (Enter) o Cancelar (Esc) edición contextual de relleno seleccionado
      if (
        !ctrl &&
        !e.altKey &&
        !anyBlockingModal &&
        !cadSession.activeCommand &&
        !cadSession.pickingOrigin &&
        activeTool !== 'fill' &&
        selectedFillObjects.length > 0
      ) {
        if (e.key === 'Enter') {
          e.preventDefault();
          handleFillRibbonApplyOrFinish();
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          handleFillRibbonCancel();
          return;
        }
      }

      const typingCoordinate =
        (cadSession.activeCommand || cadSession.pickingOrigin) &&
        cadInputValue.trim().length > 0 &&
        /^[0-9@+-]/.test(cadInputValue.trim());

      // Direct `;` Quick Command Launcher from drawing area (protected from modals/inputs/coordinate typing)
      if (!ctrl && !e.altKey && e.key === ';' && !anyBlockingModal && !typingCoordinate) {
        e.preventDefault();
        setQuickCmdAnchor(lastPointerStageRef.current);
        setQuickCmdOpen(true);
        return;
      }

      // Forward direct CAD numeric/coordinate/option typing to command bar when CAD tool is active
      if ((cadSession.activeCommand || cadSession.pickingOrigin) && !ctrl && !e.altKey) {
        if (e.key === 'Backspace') {
          e.preventDefault();
          setCadInputValue((v) => v.slice(0, -1));
          cadInputRef.current?.focus({ preventScroll: true });
          return;
        }
        if (e.key.length === 1 && /^[0-9a-zA-Z@<.,;+\-*]$/.test(e.key)) {
          e.preventDefault();
          setCadInputValue((v) => v + e.key);
          cadInputRef.current?.focus({ preventScroll: true });
          return;
        }
      }

      if (!ctrl && !e.altKey && (e.key === '/' || e.key === ':')) {
        e.preventDefault();
        cadInputRef.current?.focus({ preventScroll: true });
        return;
      }

      if (ctrl && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveNow();
        return;
      }
      if (ctrl && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
        if (selectedObjects.length === 1 && selectedObjects[0].type === 'table') {
          e.preventDefault();
          setTableFindOpenVersion((v) => v + 1);
          return;
        }
      }
      if (ctrl && e.key.toLowerCase() === 'c') {
        if (
          selectedObjects.length === 1 &&
          selectedObjects[0].type === 'table' &&
          (selectedTableCellsByTableId[selectedObjects[0].id]?.length ?? 0) > 0
        ) {
          e.preventDefault();
          handleTableCopyCells(
            selectedObjects[0].id,
            selectedTableCellsByTableId[selectedObjects[0].id]
          );
          return;
        }
        e.preventDefault();
        handleCopy();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'x') {
        if (
          selectedObjects.length === 1 &&
          selectedObjects[0].type === 'table' &&
          !selectedObjects[0].locked &&
          (selectedTableCellsByTableId[selectedObjects[0].id]?.length ?? 0) > 0
        ) {
          e.preventDefault();
          handleTableCutCells(
            selectedObjects[0].id,
            selectedTableCellsByTableId[selectedObjects[0].id]
          );
          return;
        }
        e.preventDefault();
        handleCut();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicate();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        handleSelectAll();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'g') {
        e.preventDefault();
        if (e.shiftKey) handleUngroup();
        else handleGroup();
        return;
      }
      // Atajos de formato de texto cuando hay cuadros de texto o celdas de tabla seleccionadas (fuera de edición)
      if (
        ctrl &&
        !anyBlockingModal &&
        (e.key.toLowerCase() === 'b' ||
          e.key.toLowerCase() === 'i' ||
          e.key.toLowerCase() === 'u' ||
          e.key.toLowerCase() === 'j')
      ) {
        if (
          selectedObjects.length === 1 &&
          selectedObjects[0].type === 'table' &&
          !selectedObjects[0].locked &&
          (selectedTableCellsByTableId[selectedObjects[0].id]?.length ?? 0) > 0 &&
          e.key.toLowerCase() !== 'j'
        ) {
          e.preventDefault();
          const tbl = selectedObjects[0] as TableObject;
          const coords = selectedTableCellsByTableId[tbl.id];
          const prop = e.key.toLowerCase() === 'b' ? 'bold' : e.key.toLowerCase() === 'i' ? 'italic' : 'underline';
          const sum = getTableCellsBatchSummary(tbl, coords);
          handleUpdateObjects(
            [tbl.id],
            (o) =>
              applyFormattingToTableCells(o as TableObject, coords, {
                stylePatch: { [prop]: sum?.[prop] !== true },
              }),
            true
          );
          return;
        }
        const editableTexts = selectedObjects.filter(
          (o): o is TextObject => o.type === 'text' && !o.locked
        );
        if (editableTexts.length > 0) {
          e.preventDefault();
          const keyL = e.key.toLowerCase();
          if (keyL === 'j') {
            handleUpdateObjects(
              editableTexts.map((t) => t.id),
              (o) => {
                const t = o as TextObject;
                return syncTextObjectFromParagraphs(
                  t,
                  applyAlignToAllParagraphs(
                    ensureTextParagraphs(t),
                    'justify',
                    getDefaultRunStyle(t)
                  )
                );
              },
              true
            );
          } else {
            const prop =
              keyL === 'b' ? 'bold' : keyL === 'i' ? 'italic' : 'underline';
            const allActive = editableTexts.every((t) =>
              ensureTextParagraphs(t).every((p) =>
                p.runs.every((r) => Boolean(r[prop] ?? t[prop]))
              )
            );
            handleUpdateObjects(
              editableTexts.map((t) => t.id),
              (o) => {
                const t = o as TextObject;
                return syncTextObjectFromParagraphs(
                  t,
                  applyStyleToAllParagraphs(
                    ensureTextParagraphs(t),
                    { [prop]: !allActive },
                    getDefaultRunStyle(t)
                  )
                );
              },
              true
            );
          }
          return;
        }
      }
      if (ctrl && (e.key === '+' || e.key === '=')) {
        e.preventDefault();
        zoomBy(1.15);
        return;
      }
      if (ctrl && e.key === '-') {
        e.preventDefault();
        zoomBy(1 / 1.15);
        return;
      }
      if (ctrl && e.key === '0') {
        e.preventDefault();
        zoomReset();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (
          selectedObjects.length === 1 &&
          selectedObjects[0].type === 'table' &&
          !selectedObjects[0].locked &&
          (selectedTableCellsByTableId[selectedObjects[0].id]?.length ?? 0) > 0
        ) {
          e.preventDefault();
          const tbl = selectedObjects[0] as TableObject;
          const coords = selectedTableCellsByTableId[tbl.id];
          handleUpdateObjects(
            [tbl.id],
            (o) => clearTableCellsContent(o as TableObject, coords),
            true
          );
          return;
        }
        if (selectedIds.length > 0) {
          e.preventDefault();
          handleDeleteObjects(selectedIds);
        }
        return;
      }

      // V1.11.9-5: Mover objetos seleccionados desbloqueados con flechas (1 u; Shift = 10 u) agrupando ráfagas (<600 ms) en 1 entrada
      if (
        !ctrl &&
        !e.altKey &&
        !anyBlockingModal &&
        !cadSession.activeCommand &&
        !cadSession.pickingOrigin &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        selectedIds.length > 0
      ) {
        const { layerMap } = buildEffectiveLayerMap(activeBoard);
        const movableIds = selectedObjects
          .filter((o) => !isObjectEffectivelyLocked(o, layerMap))
          .map((o) => o.id);
        if (movableIds.length > 0) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const shouldPushInitial = !arrowBurstActiveRef.current;
          if (arrowBurstTimerRef.current !== null) {
            window.clearTimeout(arrowBurstTimerRef.current);
          }
          if (shouldPushInitial) {
            pushHistory(activeBoard.objects, activeBoard.groups);
          }
          arrowBurstActiveRef.current = true;
          arrowBurstTimerRef.current = window.setTimeout(() => {
            arrowBurstTimerRef.current = null;
            arrowBurstActiveRef.current = false;
          }, 600);
          handleUpdateObjects(
            movableIds,
            (o) => translateCanvasObject(o, dx, dy),
            false
          );
          return;
        }
      }

      if (!ctrl && !e.altKey) {
        switch (e.key.toLowerCase()) {
          case 'v':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('select');
            break;
          case 'h':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('hand');
            break;
          case 'p':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('pen');
            break;
          case 'e':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('eraser');
            break;
          case 't':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('text');
            break;
          case 's':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('shape');
            break;
          case 'l':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('line');
            break;
          case 'c':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('cut');
            break;
          case 'f':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setSelectedIds([]);
            setActiveTool('fill');
            break;
          case 'n':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setActiveTool('sticky');
            break;
          case 'm':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            startLiveEquation();
            break;
          case 'g':
            setPendingMarkerKind(null);
            setCadSession(INITIAL_CAD_SESSION);
            setGraphModal({ open: true, editing: null });
            break;
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    arrayPickMode,
    cadConfig.gridSnap,
    cadSession.activeCommand,
    cadSession.pickingOrigin,
    toggleGridVisible,
    updateCadConfig,
    handleUndo,
    handleRedo,
    handleSaveNow,
    handleCopy,
    handleCut,
    handleDuplicate,
    handleSelectAll,
    handleGroup,
    handleUngroup,
    zoomBy,
    zoomReset,
    selectedIds,
    selectedObjects,
    activeBoard,
    pushHistory,
    handleUpdateObjects,
    handleDeleteObjects,
    handleSetEditingEquationId,
    handleSetEditingTableCell,
    handleSetEditingTextId,
    pendingMarkerKind,
    startLiveEquation,
    quickCmdOpen,
    showSettingsModal,
    showExportModal,
    showProjectManager,
    showLayerManagerModal,
    newBoardModal.open,
    saveBlockModal.open,
    equationModal.open,
    inlineTextEquationModal,
    graphModal.open,
    arrayModal.open,
    editingTextId,
    editingEquationId,
    editingDimensionId,
    editingTableCell,
    selectedTableCellsByTableId,
    handleTableCopyCells,
    handleTableCutCells,
    deleteSheetConfirm,
    cadInputValue,
    activeTool,
    selectedFillObjects.length,
    handleFillRibbonApplyOrFinish,
    handleFillRibbonCancel,
  ]);

  const handleOpenPizarraFile = async () => {
    const win = window as unknown as {
      electronDesktop?: {
        isDesktop: boolean;
        openPizarraFile: () => Promise<{ canceled: boolean; content?: string }>;
      };
    };
    if (win.electronDesktop?.isDesktop) {
      const res = await win.electronDesktop.openPizarraFile();
      if (!res.canceled && res.content) {
        try {
          const parsed = JSON.parse(res.content) as WhiteboardProject;
          if (parsed && Array.isArray(parsed.boards)) {
            await flushProjectPersistence();
            const loaded = applyProjectValidation({
              ...parsed,
              id: uid('proj'),
              updatedAt: Date.now(),
            });
            await saveProject(loaded, true);
            setProject(loaded);
            setUndoStack([]);
            setRedoStack([]);
            setSelectedIds([]);
            setActiveSheetIndex(0);
            dirtyRef.current = false;
            viewportDirtyRef.current = false;
            clearScheduledAutosave();
            clearScheduledViewportPersist();
            setSaveStatus('saved');
            setLastSavedAt(loaded.updatedAt);
          }
        } catch {
          setErrorToast('El archivo seleccionado no es un proyecto .pizarra válido.');
        }
      }
      return;
    }
    void flushProjectPersistence();
    pizarraOpenInputRef.current?.click();
  };

  const selectionCenterWorld = useMemo(() => {
    const bbox = getObjectsBoundingBox(selectedObjects);
    if (!bbox) return getViewportCenterWorld();
    return { x: bbox.x + bbox.width / 2, y: bbox.y + bbox.height / 2 };
  }, [selectedObjects, getViewportCenterWorld]);

  const candidateArrayPaths = useMemo(() => {
    const excludedMemberIds = arrayModal.editingGroupId
      ? new Set(
          getGroupMemberObjects(
            arrayModal.editingGroupId,
            activeBoard.objects,
            ensureGroupsArray(activeBoard.groups)
          ).map((o) => o.id)
        )
      : null;
    return activeBoard.objects.filter(
      (o) => (!excludedMemberIds || !excludedMemberIds.has(o.id)) && extractWorldPathPoints(o) !== null
    );
  }, [activeBoard.objects, activeBoard.groups, arrayModal.editingGroupId]);

  // V1.11.17: Administración completa de capas, grupos organizativos, apilamiento visual y aislamiento
  const handleLayerSelect = useCallback(
    (layerId: string) => {
      mutateActiveBoard(
        (b) => (b.layers.some((l) => l.id === layerId) ? { ...b, activeLayerId: layerId } : b),
        false
      );
    },
    [mutateActiveBoard]
  );

  const handleLayerAdd = useCallback(
    (groupId?: string) => {
      mutateActiveBoard((b) => {
        const validGroupId =
          groupId && b.layerGroups?.some((g) => g.id === groupId) ? groupId : undefined;
        const newLayer: Layer = {
          id: uid('layer'),
          name: getNextUniqueLayerName(b.layers, 'Capa'),
          visible: true,
          locked: false,
          strokeStyle: SYSTEM_DEFAULT_LAYER_STROKE_STYLE,
          strokeWidth: SYSTEM_DEFAULT_LAYER_STROKE_WIDTH,
          opacity: SYSTEM_DEFAULT_LAYER_OPACITY,
          isDefault: false,
          ...(validGroupId ? { groupId: validGroupId } : {}),
        };
        return {
          ...b,
          layers: [...b.layers, newLayer],
          activeLayerId: newLayer.id,
        };
      });
    },
    [mutateActiveBoard]
  );

  const handleLayerUpdate = useCallback(
    (layerId: string, patch: Partial<Layer>) => {
      let duplicateBlocked = false;
      mutateActiveBoard((b) => {
        const target = b.layers.find((l) => l.id === layerId);
        if (!target) return b;
        const nextPatch: Partial<Layer> = { ...patch };
        delete nextPatch.isDefault;
        if (nextPatch.name !== undefined) {
          const clean = normalizeLayerName(nextPatch.name);
          if (!clean || isDuplicateLayerName(b.layers, clean, layerId)) {
            duplicateBlocked = true;
            return b;
          }
          nextPatch.name = clean;
        }
        return {
          ...b,
          layers: b.layers.map((l) => (l.id === layerId ? { ...l, ...nextPatch } : l)),
        };
      });
      if (duplicateBlocked) {
        setNoticeToast('Ya existe una capa con ese nombre.');
        return;
      }
      if (patch.visible === false || patch.locked === true) {
        const layerObjIds = new Set(
          activeBoardRef.current.objects.filter((o) => o.layerId === layerId).map((o) => o.id)
        );
        if (layerObjIds.size > 0) {
          setSelectedIds((prev) => prev.filter((id) => !layerObjIds.has(id)));
        }
      }
    },
    [mutateActiveBoard]
  );

  const handleLayerDelete = useCallback(
    (layerId: string) => {
      const curBoard = activeBoardRef.current;
      const target = curBoard.layers.find((l) => l.id === layerId);
      if (!target || target.isDefault || curBoard.layers.length <= 1) {
        setNoticeToast('La capa predeterminada está protegida y no puede eliminarse.');
        return;
      }
      const remaining = curBoard.layers.filter((l) => l.id !== layerId);
      const fallbackLayer = remaining.find((l) => l.isDefault) || remaining[0];
      pushHistory(curBoard.objects, curBoard.groups);
      mutateActiveBoard((b) => {
        const bRemaining = b.layers.filter((l) => l.id !== layerId);
        const bFallback = bRemaining.find((l) => l.isDefault) || bRemaining[0];
        let nextIsolated = b.isolatedLayerState;
        if (nextIsolated) {
          if (nextIsolated.targetLayerId === layerId) {
            nextIsolated = undefined;
          } else {
            const nextPrevVis = { ...nextIsolated.previousVisibility };
            delete nextPrevVis[layerId];
            nextIsolated = { ...nextIsolated, previousVisibility: nextPrevVis };
          }
        }
        return {
          ...b,
          layers: bRemaining,
          activeLayerId: b.activeLayerId === layerId ? bFallback.id : b.activeLayerId,
          isolatedLayerState: nextIsolated,
          objects: b.objects.map((o) =>
            o.layerId === layerId ? { ...o, layerId: bFallback.id } : o
          ),
        };
      });
      setNoticeToast(`Capa "${target.name}" eliminada; sus elementos pasaron a "${fallbackLayer.name}".`);
    },
    [mutateActiveBoard, pushHistory]
  );

  const handleDuplicateLayer = useCallback(
    (layerId: string, includeObjects: boolean) => {
      const curBoard = activeBoardRef.current;
      const res = duplicateLayerInBoard(curBoard, layerId, { includeObjects });
      if (!res.newLayer) return;
      if (includeObjects && res.duplicatedObjectCount > 0) {
        pushHistory(curBoard.objects, curBoard.groups);
        mutateActiveBoard(() => ({
          ...res.nextBoard,
          objects: recomputeAssociativeDimensions(res.nextBoard.objects, cadConfig),
        }));
      } else {
        mutateActiveBoard(() => res.nextBoard);
      }
      setNoticeToast(
        includeObjects
          ? `Capa "${res.newLayer.name}" duplicada con ${res.duplicatedObjectCount} elemento(s).`
          : `Capa "${res.newLayer.name}" duplicada.`
      );
    },
    [cadConfig, mutateActiveBoard, pushHistory]
  );

  const handleReorderLayer = useCallback(
    (layerId: string, direction: 'up' | 'down' | 'top' | 'bottom') => {
      mutateActiveBoard((b) => {
        const idx = b.layers.findIndex((l) => l.id === layerId);
        if (idx < 0) return b;
        let targetIdx = idx;
        if (direction === 'up') targetIdx = Math.min(b.layers.length - 1, idx + 1);
        else if (direction === 'down') targetIdx = Math.max(0, idx - 1);
        else if (direction === 'top') targetIdx = b.layers.length - 1;
        else if (direction === 'bottom') targetIdx = 0;
        if (targetIdx === idx) return b;
        const copy = [...b.layers];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        return { ...b, layers: copy };
      });
    },
    [mutateActiveBoard]
  );

  const handleMoveLayerToIndex = useCallback(
    (layerId: string, targetIndex: number) => {
      mutateActiveBoard((b) => {
        const idx = b.layers.findIndex((l) => l.id === layerId);
        if (idx < 0) return b;
        const clamped = Math.max(0, Math.min(b.layers.length - 1, targetIndex));
        if (clamped === idx) return b;
        const copy = [...b.layers];
        const [item] = copy.splice(idx, 1);
        copy.splice(clamped, 0, item);
        return { ...b, layers: copy };
      });
    },
    [mutateActiveBoard]
  );

  const handleBatchLayerUpdate = useCallback(
    (layerIds: string[], patch: Partial<Layer>) => {
      if (layerIds.length === 0) return;
      const idSet = new Set(layerIds);
      const safePatch: Partial<Layer> = { ...patch };
      delete safePatch.name;
      delete safePatch.isDefault;
      mutateActiveBoard((b) => ({
        ...b,
        layers: b.layers.map((l) => (idSet.has(l.id) ? { ...l, ...safePatch } : l)),
      }));
      if (safePatch.visible === false || safePatch.locked === true) {
        const affectedObjIds = new Set(
          activeBoardRef.current.objects.filter((o) => idSet.has(o.layerId)).map((o) => o.id)
        );
        if (affectedObjIds.size > 0) {
          setSelectedIds((prev) => prev.filter((id) => !affectedObjIds.has(id)));
        }
      }
    },
    [mutateActiveBoard]
  );

  const handleBatchLayerDelete = useCallback(
    (layerIds: string[]) => {
      const curBoard = activeBoardRef.current;
      const reqSet = new Set(layerIds);
      const removable = curBoard.layers.filter((l) => reqSet.has(l.id) && !l.isDefault);
      if (removable.length === 0 || curBoard.layers.length - removable.length < 1) {
        setNoticeToast('La capa predeterminada está protegida y no puede eliminarse.');
        return;
      }
      const removeSet = new Set(removable.map((l) => l.id));
      const remaining = curBoard.layers.filter((l) => !removeSet.has(l.id));
      const fallbackLayer = remaining.find((l) => l.isDefault) || remaining[0];
      pushHistory(curBoard.objects, curBoard.groups);
      mutateActiveBoard((b) => {
        const bRemaining = b.layers.filter((l) => !removeSet.has(l.id));
        const bFallback = bRemaining.find((l) => l.isDefault) || bRemaining[0];
        let nextIsolated = b.isolatedLayerState;
        if (nextIsolated) {
          if (removeSet.has(nextIsolated.targetLayerId)) {
            nextIsolated = undefined;
          } else {
            const nextPrevVis = { ...nextIsolated.previousVisibility };
            for (const rid of removeSet) delete nextPrevVis[rid];
            nextIsolated = { ...nextIsolated, previousVisibility: nextPrevVis };
          }
        }
        return {
          ...b,
          layers: bRemaining,
          activeLayerId: removeSet.has(b.activeLayerId) ? bFallback.id : b.activeLayerId,
          isolatedLayerState: nextIsolated,
          objects: b.objects.map((o) =>
            removeSet.has(o.layerId) ? { ...o, layerId: bFallback.id } : o
          ),
        };
      });
      setNoticeToast(
        `Se eliminaron ${removable.length} capa(s); sus elementos pasaron a "${fallbackLayer.name}".`
      );
    },
    [mutateActiveBoard, pushHistory]
  );

  const handleBatchDuplicateLayers = useCallback(
    (layerIds: string[], includeObjects: boolean) => {
      if (layerIds.length === 0) return;
      const curBoard = activeBoardRef.current;
      let workingBoard = curBoard;
      let totalObjs = 0;
      let dupCount = 0;
      for (const lid of layerIds) {
        const res = duplicateLayerInBoard(workingBoard, lid, { includeObjects });
        if (res.newLayer) {
          workingBoard = res.nextBoard;
          totalObjs += res.duplicatedObjectCount;
          dupCount += 1;
        }
      }
      if (dupCount === 0) return;
      if (includeObjects && totalObjs > 0) {
        pushHistory(curBoard.objects, curBoard.groups);
        mutateActiveBoard(() => ({
          ...workingBoard,
          objects: recomputeAssociativeDimensions(workingBoard.objects, cadConfig),
        }));
      } else {
        mutateActiveBoard(() => workingBoard);
      }
      setNoticeToast(
        includeObjects
          ? `${dupCount} capa(s) duplicada(s) con ${totalObjs} elemento(s).`
          : `${dupCount} capa(s) duplicada(s).`
      );
    },
    [cadConfig, mutateActiveBoard, pushHistory]
  );

  const handleRestoreIsolation = useCallback(() => {
    mutateActiveBoard((b) => {
      if (!b.isolatedLayerState) return b;
      const { previousVisibility, previousGroupVisibility } = b.isolatedLayerState;
      return {
        ...b,
        isolatedLayerState: undefined,
        layers: b.layers.map((l) => ({
          ...l,
          visible: previousVisibility[l.id] ?? true,
        })),
        ...(b.layerGroups
          ? {
              layerGroups: b.layerGroups.map((g) => ({
                ...g,
                visible: previousGroupVisibility?.[g.id] ?? g.visible,
              })),
            }
          : {}),
      };
    });
  }, [mutateActiveBoard]);

  const handleIsolateLayer = useCallback(
    (layerId: string) => {
      const curBoard = activeBoardRef.current;
      if (curBoard.isolatedLayerState?.targetLayerId === layerId) {
        handleRestoreIsolation();
        return;
      }
      const target = curBoard.layers.find((l) => l.id === layerId);
      if (!target) return;
      mutateActiveBoard((b) => {
        const existingIso = b.isolatedLayerState;
        const previousVisibility: Record<string, boolean> = existingIso
          ? existingIso.previousVisibility
          : Object.fromEntries(b.layers.map((l) => [l.id, l.visible]));
        const previousGroupVisibility: Record<string, boolean> | undefined = existingIso
          ? existingIso.previousGroupVisibility
          : b.layerGroups
          ? Object.fromEntries(b.layerGroups.map((g) => [g.id, g.visible]))
          : undefined;
        const tLayer = b.layers.find((l) => l.id === layerId);
        return {
          ...b,
          activeLayerId: layerId,
          isolatedLayerState: {
            targetLayerId: layerId,
            previousVisibility,
            ...(previousGroupVisibility ? { previousGroupVisibility } : {}),
          },
          layers: b.layers.map((l) => ({
            ...l,
            visible: l.id === layerId,
          })),
          ...(b.layerGroups && tLayer?.groupId
            ? {
                layerGroups: b.layerGroups.map((g) =>
                  g.id === tLayer.groupId ? { ...g, visible: true } : g
                ),
              }
            : {}),
        };
      });
      const keepIds = new Set(
        curBoard.objects.filter((o) => o.layerId === layerId).map((o) => o.id)
      );
      setSelectedIds((prev) => prev.filter((id) => keepIds.has(id)));
      setNoticeToast(`Capa "${target.name}" aislada.`);
    },
    [handleRestoreIsolation, mutateActiveBoard]
  );

  const handleShowAllLayers = useCallback(() => {
    mutateActiveBoard((b) => ({
      ...b,
      isolatedLayerState: undefined,
      layers: b.layers.map((l) => ({ ...l, visible: true })),
      ...(b.layerGroups
        ? { layerGroups: b.layerGroups.map((g) => ({ ...g, visible: true })) }
        : {}),
    }));
  }, [mutateActiveBoard]);

  const handleSetAllLayersLocked = useCallback(
    (locked: boolean) => {
      mutateActiveBoard((b) => ({
        ...b,
        layers: b.layers.map((l) => ({ ...l, locked })),
      }));
      if (locked) {
        setSelectedIds([]);
      }
    },
    [mutateActiveBoard]
  );

  const handleSelectLayerObjects = useCallback((layerId: string) => {
    const curBoard = activeBoardRef.current;
    const { layerMap } = buildEffectiveLayerMap(curBoard);
    const info = layerMap.get(layerId);
    if (!info || !info.effectiveVisible || info.effectiveLocked) {
      setNoticeToast('La capa está oculta o bloqueada; no es posible seleccionar sus elementos.');
      return;
    }
    const ids = curBoard.objects
      .filter((o) => o.layerId === layerId && !o.locked)
      .map((o) => o.id);
    setSelectedIds(ids);
    if (ids.length === 0) {
      setNoticeToast(`La capa "${info.layer.name}" no tiene elementos desbloqueados.`);
    }
  }, []);

  const handleAssignObjectsToLayer = useCallback(
    (layerId: string) => {
      if (selectedIds.length === 0) return;
      const curBoard = activeBoardRef.current;
      const { layerMap } = buildEffectiveLayerMap(curBoard);
      const movableIds = selectedObjects
        .filter((o) => !isObjectEffectivelyLocked(o, layerMap))
        .map((o) => o.id);
      if (movableIds.length === 0) return;
      handleUpdateObjects(movableIds, (o) => ({ ...o, layerId }), true);
      const targetInfo = layerMap.get(layerId);
      if (targetInfo && (!targetInfo.effectiveVisible || targetInfo.effectiveLocked)) {
        const movedSet = new Set(movableIds);
        setSelectedIds((prev) => prev.filter((id) => !movedSet.has(id)));
      }
    },
    [handleUpdateObjects, selectedIds.length, selectedObjects]
  );

  const handleGroupCreate = useCallback(
    (name?: string, layerIds?: string[]) => {
      mutateActiveBoard((b) => {
        const existingGroups = b.layerGroups || [];
        const newGroup: LayerGroup = {
          id: uid('lgrp'),
          name: getNextUniqueGroupName(existingGroups, name || 'Grupo'),
          visible: true,
          locked: false,
          collapsed: false,
        };
        const moveSet = new Set(layerIds || []);
        return {
          ...b,
          layerGroups: [...existingGroups, newGroup],
          layers:
            moveSet.size > 0
              ? b.layers.map((l) => (moveSet.has(l.id) ? { ...l, groupId: newGroup.id } : l))
              : b.layers,
        };
      });
    },
    [mutateActiveBoard]
  );

  const handleGroupUpdate = useCallback(
    (groupId: string, patch: Partial<LayerGroup>) => {
      let duplicateBlocked = false;
      mutateActiveBoard((b) => {
        const existing = b.layerGroups || [];
        const target = existing.find((g) => g.id === groupId);
        if (!target) return b;
        const nextPatch: Partial<LayerGroup> = { ...patch };
        if (nextPatch.name !== undefined) {
          const clean = normalizeLayerName(nextPatch.name);
          if (!clean || isDuplicateLayerGroupName(existing, clean, groupId)) {
            duplicateBlocked = true;
            return b;
          }
          nextPatch.name = clean;
        }
        return {
          ...b,
          layerGroups: existing.map((g) => (g.id === groupId ? { ...g, ...nextPatch } : g)),
        };
      });
      if (duplicateBlocked) {
        setNoticeToast('Ya existe un grupo de capas con ese nombre.');
        return;
      }
      if (patch.visible === false || patch.locked === true) {
        const curBoard = activeBoardRef.current;
        const memberLayerIds = new Set(
          curBoard.layers.filter((l) => l.groupId === groupId).map((l) => l.id)
        );
        if (memberLayerIds.size > 0) {
          const objIds = new Set(
            curBoard.objects.filter((o) => memberLayerIds.has(o.layerId)).map((o) => o.id)
          );
          if (objIds.size > 0) {
            setSelectedIds((prev) => prev.filter((id) => !objIds.has(id)));
          }
        }
      }
    },
    [mutateActiveBoard]
  );

  const handleGroupDelete = useCallback(
    (groupId: string) => {
      mutateActiveBoard((b) => {
        const remaining = (b.layerGroups || []).filter((g) => g.id !== groupId);
        return {
          ...b,
          layerGroups: remaining.length > 0 ? remaining : undefined,
          layers: b.layers.map((l) =>
            l.groupId === groupId ? { ...l, groupId: undefined } : l
          ),
        };
      });
    },
    [mutateActiveBoard]
  );

  const handleMoveLayersToGroup = useCallback(
    (layerIds: string[], groupId: string | undefined) => {
      if (layerIds.length === 0) return;
      const idSet = new Set(layerIds);
      mutateActiveBoard((b) => {
        const validGroupId =
          groupId && b.layerGroups?.some((g) => g.id === groupId) ? groupId : undefined;
        return {
          ...b,
          layers: b.layers.map((l) =>
            idSet.has(l.id) ? { ...l, groupId: validGroupId } : l
          ),
        };
      });
    },
    [mutateActiveBoard]
  );

  const contextActions: CanvasContextActions = useMemo(
    () => ({
      onCopy: handleCopy,
      onPaste: () => handlePaste(undefined, { mode: 'paste' }),
      onPasteText: () => handlePasteExternalText(false),
      onPastePlainText: () => handlePasteExternalText(true),
      onDuplicate: handleDuplicate,
      onCut: handleCut,
      onDelete: () => handleDeleteObjects(selectedIds),
      onRotateBy: (deltaDeg: number) => {
        if (selectedIds.length === 0) return;
        const targets = selectedObjects.filter((o) => !o.locked && o.type !== 'dimension');
        if (targets.length === 0) return;
        if (targets.length === 1) {
          handleUpdateObjects(
            [targets[0].id],
            (o) => ({ ...o, rotation: ((o.rotation || 0) + deltaDeg) % 360 }),
            true
          );
          return;
        }
        const box = getObjectsWorldBoundingBox(targets);
        if (!box) return;
        const pivot = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        handleUpdateObjects(
          targets.map((t) => t.id),
          (o) => rotateCanvasObjectAroundPivot(o, pivot, deltaDeg, cadConfig),
          true
        );
      },
      onToggleLockSelection: (lock: boolean) => {
        if (selectedIds.length === 0) return;
        handleUpdateObjects(selectedIds, (o) => ({ ...o, locked: lock }), true);
      },
      onSetCommonColor: (color: string) => {
        if (selectedIds.length === 0) return;
        const { layerMap } = buildEffectiveLayerMap(activeBoardRef.current);
        handleUpdateObjects(
          selectedIds,
          (o) => {
            if (isObjectEffectivelyLocked(o, layerMap)) return o;
            const nextObj = clearObjectByLayerFlag(o, 'color');
            if (nextObj.type === 'text') {
              return syncTextObjectFromParagraphs(
                nextObj,
                applyStyleToAllParagraphs(
                  ensureTextParagraphs(nextObj),
                  { color },
                  getDefaultRunStyle(nextObj)
                )
              );
            }
            if (nextObj.type === 'stroke' || nextObj.type === 'equation') {
              return { ...nextObj, color };
            }
            // V1.11.8-17: DimensionObject usa strokeColor y textColor
            if (nextObj.type === 'dimension') {
              return { ...nextObj, strokeColor: color, textColor: color };
            }
            if (nextObj.type === 'shape' || nextObj.type === 'line') {
              return { ...nextObj, strokeColor: color };
            }
            if (nextObj.type === 'sticky') {
              return { ...nextObj, textColor: color };
            }
            return nextObj;
          },
          true
        );
      },
      onSetCommonStrokeWidth: (width: number) => {
        if (selectedIds.length === 0) return;
        const { layerMap } = buildEffectiveLayerMap(activeBoardRef.current);
        handleUpdateObjects(
          selectedIds,
          (o) => {
            if (isObjectEffectivelyLocked(o, layerMap)) return o;
            const nextObj = clearObjectByLayerFlag(o, 'strokeWidth');
            if (nextObj.type === 'stroke' || nextObj.type === 'shape' || nextObj.type === 'line') {
              return { ...nextObj, strokeWidth: width };
            }
            return nextObj;
          },
          true
        );
      },
      onGroup: handleGroup,
      onUngroup: handleUngroup,
      hasMatrixSelection: Boolean(selectedMatrixGroup?.matrix),
      onEditMatrix: selectedMatrixGroup?.matrix
        ? () => openMatrixModalForGroup(selectedMatrixGroup.id, selectedMatrixGroup.matrix!.kind)
        : undefined,
      onSaveAsBlock: handleOpenSaveBlockModal,
      onAlign: handleAlign,
      onDistribute: handleDistribute,
      onJoinSegments: handleJoinSegments,
      onCreatePolylineFromSelection: handleCreatePolylineFromSelection,
      onFillClosedSelection: handleFillClosedSelection,
      onAlignEndpoints: handleAlignEndpoints,
      onStartCadCommand: handleCadStartCommand,
      onSelectShapeAndDraw: (shapeKind) => {
        setCadSession(INITIAL_CAD_SESSION);
        setCadInputValue('');
        setToolOptions((p) => ({ ...p, shapeKind }));
        setActiveTool('shape');
      },
      onInsertText: handleInsertTextObject,
      onInsertSticky: handleInsertStickyObject,
      onInsertEquation: startLiveEquation,
      onInsertGraph: () => setGraphModal({ open: true, editing: null }),
      onInsertTable: (rows, cols) => handleInsertTable(rows, cols, 'center'),
      onImportExternalFile: () => fileImportInputRef.current?.click(),
      onToggleGridVisible: () => toggleGridVisible(),
      onToggleSnapToGrid: () => updateCadConfig({ gridSnap: !activeBoard.snapToGrid }),
      onToggleOsnap: () =>
        setCadConfig((prev) => ({ ...prev, osnapEnabled: !prev.osnapEnabled })),
      onToggleCoordinates: () =>
        mutateActiveBoard((b) => ({ ...b, showCoordinates: !b.showCoordinates })),
      onToggleOrtho: () =>
        setCadConfig((prev) => ({
          ...prev,
          ortho: !prev.ortho,
          polar: !prev.ortho ? false : prev.polar,
        })),
      onTogglePolar: () =>
        setCadConfig((prev) => ({
          ...prev,
          polar: !prev.polar,
          ortho: !prev.polar ? false : prev.ortho,
        })),
      onOpenSettings: () => setShowSettingsModal(true),
      onOpenInspectorTab: (tab) => {
        setCleanWorkMode(false);
        setRightCollapsed(false);
        setInspectorTab(tab);
      },
      onToggleLeftPanel: () => setLeftCollapsed((v) => !v),
      onToggleRightPanel: () => setRightCollapsed((v) => !v),
      onToggleBottomBars: () => setBottomBarsCollapsed((v) => !v),
      onToggleAutoTransparentPanels: () => setAutoTransparentPanels((v) => !v),
      onToggleCleanWorkMode: () => setCleanWorkMode((v) => !v),
      onAssignToLayer: handleAssignObjectsToLayer,
      onIsolateLayer: handleIsolateLayer,
      onRestoreLayerIsolation: handleRestoreIsolation,
    }),
    [
      activeBoard.snapToGrid,
      cadConfig,
      handleAlign,
      handleAlignEndpoints,
      handleAssignObjectsToLayer,
      handleCadStartCommand,
      handleCopy,
      handleCreatePolylineFromSelection,
      handleCut,
      handleDeleteObjects,
      handleDistribute,
      handleDuplicate,
      handleFillClosedSelection,
      handleGroup,
      handleInsertStickyObject,
      handleInsertTable,
      handleInsertTextObject,
      handleIsolateLayer,
      handleJoinSegments,
      handleOpenSaveBlockModal,
      handleRestoreIsolation,
      handleUngroup,
      handleUpdateObjects,
      mutateActiveBoard,
      openMatrixModalForGroup,
      selectedIds,
      selectedMatrixGroup,
      selectedObjects,
      startLiveEquation,
      toggleGridVisible,
      updateCadConfig,
    ]
  );

  const shouldFadePanels =
    !cleanWorkMode && autoTransparentPanels && pointerOverCanvas && !panelHovered;
  const panelFadeCls = shouldFadePanels
    ? 'opacity-25 transition-opacity duration-200'
    : 'opacity-100 transition-opacity duration-200';

  if (loadingInit) {
    return (
      <div className="h-screen w-screen flex items-center justify-center theme-bg text-sm">
        Cargando espacio de trabajo local...
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden theme-bg relative">
      {/* Top Menu & Action Bar */}
      {!cleanWorkMode && (
        <TopBar
          projectName={project.name}
          onRenameProject={(name) => {
            setProject((prev) => ({ ...prev, name, updatedAt: Date.now() }));
            markProjectDirty();
          }}
          saveStatus={saveStatus}
          canUndo={undoStack.length > 0}
          canRedo={redoStack.length > 0}
          backgroundPattern={activeBoard.backgroundPattern}
          showCoordinates={activeBoard.showCoordinates}
          snapToGrid={activeBoard.snapToGrid}
          leftCollapsed={leftCollapsed}
          rightCollapsed={rightCollapsed}
          bottomBarsCollapsed={bottomBarsCollapsed}
          autoTransparentPanels={autoTransparentPanels}
          cleanWorkMode={cleanWorkMode}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onSaveNow={handleSaveNow}
          onNewProject={() =>
            setNewBoardModal({ open: true, mode: 'project', folderId: 'general' })
          }
          onOpenProjectManager={() => {
            void flushProjectPersistence().finally(() => {
              setShowProjectManager(true);
            });
          }}
          onOpenFilePizarra={handleOpenPizarraFile}
          onDownloadPizarra={() => {
            void import('./utils/exportEngine')
              .then((m) => m.downloadProjectFile(projectRef.current))
              .catch(() => setErrorToast('No se pudo preparar la descarga .pizarra.'));
          }}
          onImportExternalFile={() => fileImportInputRef.current?.click()}
          onImportTableFile={() => tableImportInputRef.current?.click()}
          onOpenExport={() => setShowExportModal(true)}
          onStartAreaExport={() => {
            handleSetEditingTextId(null);
            handleSetEditingEquationId(null);
            setEditingDimensionId(null);
            handleSetEditingTableCell(null, null);
            setPendingMarkerKind(null);
            setShowExportModal(false);
            setAreaExportMode(true);
          }}
          onDownloadManual={() => {
            void import('./utils/userManualPdf')
              .then((m) => m.downloadUserManualPdf())
              .catch(() => setErrorToast('No se pudo generar el manual en PDF.'));
          }}
          onOpenSettings={() => setShowSettingsModal(true)}
          onCut={handleCut}
          onCopy={handleCopy}
          onPaste={() => handlePaste(undefined, { mode: 'paste' })}
          onDuplicate={handleDuplicate}
          onSelectAll={handleSelectAll}
          onDeleteSelection={() => handleDeleteObjects(selectedIds)}
          onGroup={handleGroup}
          onUngroup={handleUngroup}
          onZoomIn={() => zoomBy(1.15)}
          onZoomOut={() => zoomBy(1 / 1.15)}
          onZoomReset={zoomReset}
          onFitContent={fitContent}
          onToggleFullscreen={toggleFullscreen}
          onSetBackground={(pattern) => {
            if (pattern !== 'blank') {
              savedGridPatternRef.current = pattern;
            }
            mutateActiveBoard((b) => ({ ...b, backgroundPattern: pattern }));
          }}
          onToggleCoordinates={() =>
            mutateActiveBoard((b) => ({ ...b, showCoordinates: !b.showCoordinates }))
          }
          onToggleSnapToGrid={() => updateCadConfig({ gridSnap: !activeBoard.snapToGrid })}
          onToggleLeftPanel={() => setLeftCollapsed((v) => !v)}
          onToggleRightPanel={() => setRightCollapsed((v) => !v)}
          onToggleBottomBars={() => setBottomBarsCollapsed((v) => !v)}
          onToggleAutoTransparentPanels={() => setAutoTransparentPanels((v) => !v)}
          onToggleCleanWorkMode={() => setCleanWorkMode((v) => !v)}
          onSelectTool={(t) => {
            handleSetEditingTextId(null);
            handleSetEditingEquationId(null);
            setEditingDimensionId(null);
            handleSetEditingTableCell(null, null);
            setPendingTableSize(null);
            setPendingMarkerKind(null);
            setAreaExportMode(false);
            setCadSession(INITIAL_CAD_SESSION);
            setCadInputValue('');
            if (t === 'fill') setSelectedIds([]);
            setActiveTool(t);
          }}
          onStartCadCommand={handleCadStartCommand}
          onJoinSegments={handleJoinSegments}
          onInsertEquation={startLiveEquation}
          onInsertGraph={() => setGraphModal({ open: true, editing: null })}
          onInsertSticky={handleInsertStickyObject}
          onInsertText={handleInsertTextObject}
          onSelectLineVariant={handleSelectLineVariant}
          pendingMarkerKind={pendingMarkerKind}
          onSelectPendingMarker={handleSelectPendingMarker}
          layers={activeBoard.layers}
          layerGroups={activeBoard.layerGroups}
          activeLayerId={activeBoard.activeLayerId}
          isolatedLayerState={activeBoard.isolatedLayerState}
          defaultInk={activeBoardDefaultInk}
          onSelectLayer={handleLayerSelect}
          onUpdateLayer={handleLayerUpdate}
          onAddLayer={() => handleLayerAdd()}
          onIsolateLayer={handleIsolateLayer}
          onRestoreLayerIsolation={handleRestoreIsolation}
          onOpenLayerManager={() => setShowLayerManagerModal(true)}
        />
      )}

      {/* Multi-Board Tabs */}
      {!cleanWorkMode && (
        <BoardTabs
          boards={project.boards}
          activeBoardId={activeBoard.id}
          onSelectBoard={(boardId) => {
            handleSetEditingTableCell(null, null);
            if (document.activeElement instanceof HTMLElement && stageRef.current?.contains(document.activeElement)) {
              document.activeElement.blur();
            }
            setProject((prev) => ({
              ...prev,
              activeBoardId: boardId,
              updatedAt: Date.now(),
            }));
            scheduleViewportPersist();
            setSelectedIds([]);
            setSelectedTableCellsByTableId({});
            equationEditSnapRef.current = null;
            textEditSnapRef.current = null;
            tableCellEditSnapRef.current = null;
            newlyCreatedObjectIdsRef.current.clear();
            setEditingTextId(null);
            setEditingEquationId(null);
            setEditingDimensionId(null);
            setEditingTableCell(null);
            setPendingTableSize(null);
            setPendingMarkerKind(null);
            setAreaExportMode(false);
            setExportAreaRect(null);
            setCadSession(INITIAL_CAD_SESSION);
            setCadInputValue('');
            setUndoStack([]);
            setRedoStack([]);
            setActiveSheetIndex(0);
          }}
          onAddBoard={() => setNewBoardModal({ open: true, mode: 'board' })}
          onDuplicateBoard={(boardId) => {
            const src = project.boards.find((b) => b.id === boardId);
            if (!src) return;
            handleSetEditingTableCell(null, null);
            const copy: Board = {
              ...JSON.parse(JSON.stringify(src)),
              id: uid('board'),
              name: `${src.name} (Copia)`,
            };
            setProject((prev) => ({
              ...prev,
              activeBoardId: copy.id,
              boards: [...prev.boards, copy],
              updatedAt: Date.now(),
            }));
            dirtyRef.current = false;
            setActiveSheetIndex(0);
            markProjectDirty();
          }}
          onRenameBoard={(boardId, name) => {
            setProject((prev) => ({
              ...prev,
              boards: prev.boards.map((b) => (b.id === boardId ? { ...b, name } : b)),
              updatedAt: Date.now(),
            }));
            markProjectDirty();
          }}
          onDeleteBoard={(boardId) => {
            if (project.boards.length <= 1) return;
            handleSetEditingTableCell(null, null);
            setProject((prev) => {
              const remaining = prev.boards.filter((b) => b.id !== boardId);
              const nextActive =
                prev.activeBoardId === boardId ? remaining[0].id : prev.activeBoardId;
              return {
                ...prev,
                activeBoardId: nextActive,
                boards: remaining,
                updatedAt: Date.now(),
              };
            });
            setSelectedIds([]);
            setSelectedTableCellsByTableId({});
            setEditingTableCell(null);
            setActiveSheetIndex(0);
            markProjectDirty();
          }}
        />
      )}

      {/* Clean Work Mode Restore Button */}
      {cleanWorkMode && (
        <button
          type="button"
          data-export-ignore="true"
          onClick={() => setCleanWorkMode(false)}
          className="no-print fixed top-3 right-3 z-50 px-3 py-1.5 rounded-lg bg-slate-900/85 hover:bg-slate-900 text-white text-xs font-medium shadow-lg border border-slate-700 backdrop-blur-xs"
          title="Restaurar barras y paneles (Ctrl+.)"
        >
          Restaurar interfaz (Ctrl+.)
        </button>
      )}

      {/* Error Toast */}
      {errorToast && (
        <div className="no-print px-4 py-2 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-200 flex items-center justify-between">
          <span>{errorToast}</span>
          <button type="button" onClick={() => setErrorToast(null)} className="underline ml-4">
            Cerrar
          </button>
        </div>
      )}

      {/* Aviso discreto (toast) de historial de versiones */}
      {noticeToast && (
        <div
          role="status"
          className="no-print fixed bottom-10 right-4 z-[60] max-w-sm px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900/95 text-white text-xs shadow-xl flex items-center gap-3 backdrop-blur-md"
        >
          <span className="leading-snug">{noticeToast}</span>
          <button
            type="button"
            onClick={() => setNoticeToast(null)}
            className="text-slate-300 hover:text-white underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Sugerencia discreta de primer uso de la rueda en hojas de tamaño fijo */}
      {sheetWheelHintVisible && (
        <div
          role="status"
          data-sheet-wheel-hint="true"
          className="no-print fixed bottom-10 left-1/2 -translate-x-1/2 z-[55] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900/95 text-white text-xs shadow-xl flex items-center gap-3 backdrop-blur-md whitespace-nowrap"
        >
          <span>Rueda: desplazar · Ctrl + rueda: zoom</span>
          <button
            type="button"
            aria-label="Cerrar sugerencia"
            onClick={() => {
              setSheetWheelHintVisible(false);
              sheetWheelHintTriggeredRef.current = true;
              saveSheetWheelHintDismissed();
            }}
            className="text-slate-300 hover:text-white underline shrink-0"
          >
            Cerrar
          </button>
        </div>
      )}

      {/* Main 3-Column Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!cleanWorkMode && (
          <div
            className={`flex shrink-0 relative z-40 ${panelFadeCls}`}
            onMouseEnter={() => setPanelHovered(true)}
            onMouseLeave={() => setPanelHovered(false)}
            onFocusCapture={() => setPanelHovered(true)}
            onBlurCapture={() => setPanelHovered(false)}
          >
            <LeftToolbar
              activeTool={activeTool}
              activeShapeKind={toolOptions.shapeKind}
              activeLineKind={toolOptions.lineKind}
              activeLineStartCap={toolOptions.lineStartCap}
              activeLineEndCap={toolOptions.lineEndCap}
              pendingMarkerKind={pendingMarkerKind}
              collapsed={leftCollapsed}
              onToggleCollapse={() => setLeftCollapsed((v) => !v)}
              onSelectTool={(t) => {
                handleSetEditingTextId(null);
                handleSetEditingEquationId(null);
                setEditingDimensionId(null);
                handleSetEditingTableCell(null, null);
                setPendingTableSize(null);
                setPendingMarkerKind(null);
                setAreaExportMode(false);
                setCadSession(INITIAL_CAD_SESSION);
                setCadInputValue('');
                if (t === 'fill') setSelectedIds([]);
                setActiveTool(t);
              }}
              onSelectShapeKind={(kind) => {
                setPendingMarkerKind(null);
                setCadSession(INITIAL_CAD_SESSION);
                setCadInputValue('');
                setToolOptions((p) => ({ ...p, shapeKind: kind }));
              }}
              onSelectLineKind={handleSelectLineKind}
              onSelectLineVariant={handleSelectLineVariant}
              onSelectPendingMarker={handleSelectPendingMarker}
              onOpenEquationModal={startLiveEquation}
              onOpenGraphModal={() => {
                setPendingMarkerKind(null);
                setGraphModal({ open: true, editing: null });
              }}
              onImportFileClick={() => {
                setPendingMarkerKind(null);
                fileImportInputRef.current?.click();
              }}
              onImportTableFileClick={() => {
                setPendingMarkerKind(null);
                tableImportInputRef.current?.click();
              }}
              onInsertTable={(rows, cols, mode) => handleInsertTable(rows, cols, mode)}
              customBlocks={customBlocks}
              canSaveSelectionAsBlock={canSaveCurrentSelectionAsBlock}
              settings={settings}
              cadConfig={cadConfig}
              onRequestSaveBlock={handleOpenSaveBlockModal}
              onInsertCustomBlock={(blk) => handleInsertCustomBlock(blk)}
              onRenameCustomBlock={handleRenameCustomBlock}
              onDeleteCustomBlock={handleDeleteCustomBlock}
            />
          </div>
        )}

        {/* V1.11.9-fix: Restaurar flex-col en el área central para que CanvasStage ocupe el espacio disponible y CadCommandBar quede anclada abajo */}
        <div className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {/* V1.11.9-19 & V1.11.16: Cinta superior contextual compartida para Ecuación, Cuadro de texto y Barra integral de Tablas */}
          {(() => {
            const selectedSingleTable =
              selectedObjects.length === 1 && selectedObjects[0].type === 'table'
                ? (selectedObjects[0] as TableObject)
                : null;
            const activeTableRaw = editingTableCell
              ? activeBoard.objects.find(
                  (o): o is TableObject =>
                    o.id === editingTableCell.objectId && o.type === 'table'
                ) || selectedSingleTable
              : selectedSingleTable;

            const activeTableMeta = activeTableRaw
              ? (() => {
                  const safeTbl = normalizarTabla(activeTableRaw);
                  const storedSel = selectedTableCellsByTableId[safeTbl.id] || [];
                  const editCoord =
                    editingTableCell && editingTableCell.objectId === safeTbl.id
                      ? {
                          r: Math.max(0, Math.min(safeTbl.rows - 1, editingTableCell.r)),
                          c: Math.max(0, Math.min(safeTbl.cols - 1, editingTableCell.c)),
                        }
                      : null;
                  const targetCoords: TableCellCoord[] =
                    storedSel.length > 0
                      ? storedSel
                      : editCoord
                      ? [editCoord]
                      : [{ r: 0, c: 0 }];
                  const primaryPt = editCoord || targetCoords[0] || { r: 0, c: 0 };
                  const fallbackSummary = {
                    fontFamily: safeTbl.fontFamily ?? 'times',
                    fontSize: safeTbl.fontSize ?? 10,
                    bold: false,
                    italic: false,
                    underline: false,
                    strikethrough: false,
                    align: 'left' as const,
                    listStyle: 'none' as const,
                    verticalAlign: 'top' as const,
                    color: safeTbl.color || '#0f172a',
                    backgroundColor: 'auto',
                  };
                  const summary =
                    getTableCellsBatchSummary(safeTbl, targetCoords) || fallbackSummary;
                  return {
                    table: safeTbl,
                    selectedCells: storedSel.length > 0 ? storedSel : targetCoords,
                    targetCoords,
                    primaryPt,
                    editingCell: editCoord,
                    summary,
                  };
                })()
              : null;

            const showTopRibbon = Boolean(
              editingEquation ||
                (inlineRibbonEquation && activeInlineEquation) ||
                editingText ||
                activeTableMeta ||
                fillRibbonState
            );
            if (!showTopRibbon) return null;

            return (
              <div
                ref={topRibbonOverlayRef}
                data-export-ignore="true"
                className="no-print absolute top-0 left-0 right-0 z-30 pointer-events-none"
              >
                <div className="pointer-events-auto">
                  {editingEquation ? (
                    <EquationRibbonBar
                      equation={editingEquation}
                      placeholderCount={(editingEquation.latex.match(/\\square/g) || []).length}
                      hasSubselection={Boolean(
                        equationSelection && equationSelection.start !== equationSelection.end
                      )}
                      customSwatches={settings.customColorSwatches}
                      onUpdateCustomSwatches={(next) =>
                        setSettings((s) => ({ ...s, customColorSwatches: next }))
                      }
                      onStartColorPreview={() => {
                        equationEditorRef.current?.pushCheckpoint('discrete');
                        eqRibbonColorSnapRef.current = activeBoard.objects;
                      }}
                      onPreviewColor={(color) => {
                        handleUpdateObjects(
                          [editingEquation.id],
                          (o) => ({ ...(o as EquationObject), color }),
                          false
                        );
                      }}
                      onCommitColor={(color) => {
                        if (!eqRibbonColorSnapRef.current) {
                          equationEditorRef.current?.pushCheckpoint('discrete');
                        }
                        eqRibbonColorSnapRef.current = null;
                        handleUpdateObjects(
                          [editingEquation.id],
                          (o) => ({ ...(o as EquationObject), color }),
                          false
                        );
                        requestAnimationFrame(() => {
                          equationInputRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      onCancelColorPreview={() => {
                        const snap = eqRibbonColorSnapRef.current;
                        eqRibbonColorSnapRef.current = null;
                        if (!snap) return;
                        const snapMap = new Map(snap.map((o) => [o.id, o]));
                        handleUpdateObjects(
                          snap.map((o) => o.id),
                          (o) => snapMap.get(o.id) ?? o,
                          false
                        );
                      }}
                      onApplySelectionColor={(color) => {
                        try {
                          equationEditorRef.current?.pushCheckpoint('discrete');
                          const res = applyStyleToLatexSelection(
                            editingEquation.latex,
                            equationCursor,
                            equationSelection,
                            { color }
                          );
                          handleUpdateObjects(
                            [editingEquation.id],
                            (o) => ({ ...(o as EquationObject), latex: res.latex }),
                            false
                          );
                          setEquationCursor(res.cursor);
                          setEquationSelection(null);
                          requestAnimationFrame(() => {
                            equationInputRef.current?.focus({ preventScroll: true });
                          });
                        } catch {
                          // noop
                        }
                      }}
                      onApplySelectionRelativeSize={(sizeCmd) => {
                        try {
                          equationEditorRef.current?.pushCheckpoint('discrete');
                          const res = applyStyleToLatexSelection(
                            editingEquation.latex,
                            equationCursor,
                            equationSelection,
                            { sizeCmd }
                          );
                          handleUpdateObjects(
                            [editingEquation.id],
                            (o) => ({ ...(o as EquationObject), latex: res.latex }),
                            false
                          );
                          setEquationCursor(res.cursor);
                          setEquationSelection(null);
                          requestAnimationFrame(() => {
                            equationInputRef.current?.focus({ preventScroll: true });
                          });
                        } catch {
                          // noop
                        }
                      }}
                      onInsertSnippet={insertEquationSnippet}
                      onReplaceLatex={(latex) => {
                        equationEditorRef.current?.pushCheckpoint('discrete');
                        handleUpdateObjects(
                          [editingEquation.id],
                          (o) => ({ ...(o as EquationObject), latex }),
                          false
                        );
                        setEquationCursor(getInitialEditCursor(latex));
                        setEquationSelection(null);
                        requestAnimationFrame(() => {
                          equationInputRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      onUpdateMeta={(patch) => {
                        equationEditorRef.current?.pushCheckpoint('discrete');
                        handleUpdateObjects(
                          [editingEquation.id],
                          (o) => ({ ...(o as EquationObject), ...patch }),
                          false
                        );
                        requestAnimationFrame(() => {
                          equationInputRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      onJumpNextPlaceholder={jumpNextEquationPlaceholder}
                      onOpenExpandedModal={() => {
                        const eq = editingEquation;
                        handleSetEditingEquationId(null);
                        setEquationSelection(null);
                        setEquationModal({ open: true, editing: eq });
                      }}
                      onFinish={() => {
                        setEquationSelection(null);
                        handleSetEditingEquationId(null);
                      }}
                      onRestoreFocus={() => {
                        equationInputRef.current?.focus({ preventScroll: true });
                      }}
                    />
                  ) : inlineRibbonEquation && activeInlineEquation ? (
                    <EquationRibbonBar
                      equation={inlineRibbonEquation}
                      placeholderCount={(inlineRibbonEquation.latex.match(/\\square/g) || []).length}
                      inlineMode
                      displayMode={activeInlineEquation.session.displayMode}
                      customSwatches={settings.customColorSwatches}
                      onUpdateCustomSwatches={(next) =>
                        setSettings((s) => ({ ...s, customColorSwatches: next }))
                      }
                      onToggleDisplayMode={(displayMode) => {
                        activeRichTextEditorRef.current?.updateInlineEquationMeta({ displayMode });
                      }}
                      onInsertSnippet={(snippet) => {
                        activeRichTextEditorRef.current?.insertInlineEquationSnippet(snippet);
                      }}
                      onReplaceLatex={(latex) => {
                        activeRichTextEditorRef.current?.replaceInlineEquationLatex(latex);
                      }}
                      onUpdateMeta={(patch) => {
                        activeRichTextEditorRef.current?.updateInlineEquationMeta({
                          ...(patch.fontSize !== undefined ? { fontSize: patch.fontSize } : {}),
                          ...(patch.color ? { color: patch.color } : {}),
                        });
                      }}
                      onJumpNextPlaceholder={() => {
                        activeRichTextEditorRef.current?.jumpNextInlineEquationPlaceholder();
                      }}
                      onOpenExpandedModal={() => {
                        const { objId, session } = activeInlineEquation;
                        setInlineTextEquationModal({
                          objId,
                          req: {
                            initialLatex: session.latex,
                            displayMode: session.displayMode,
                            fontSize: session.fontSize,
                            color: session.color,
                            selectionRange: session.selectionRange,
                            isEditingExisting: true,
                          },
                        });
                      }}
                      onFinish={() => {
                        activeRichTextEditorRef.current?.finishInlineEquationEditing(true);
                      }}
                      onRestoreFocus={() => {
                        activeRichTextEditorRef.current?.focusInlineEquationInput();
                      }}
                    />
                  ) : editingText ? (
                    <TextRibbonBar
                      textObject={editingText}
                      summary={richTextSummary}
                      lang={editingText.lang ?? getRememberedTextLang(settings.spellcheckDefaultLang)}
                      customSwatches={settings.customColorSwatches}
                      onUpdateCustomSwatches={(next) =>
                        setSettings((s) => ({ ...s, customColorSwatches: next }))
                      }
                      onApplyStyle={(patch, opts) =>
                        activeRichTextEditorRef.current?.applyStyle(patch, opts)
                      }
                      onStepFontSize={(delta) =>
                        activeRichTextEditorRef.current?.stepFontSize(delta, { restoreFocus: true })
                      }
                      onApplyAlign={(align) =>
                        activeRichTextEditorRef.current?.applyAlign(align, { restoreFocus: true })
                      }
                      onChangeListStyle={(nextListStyle) => {
                        activeRichTextEditorRef.current?.applyListStyle(nextListStyle, {
                          restoreFocus: true,
                        });
                      }}
                      onChangeLang={(nextLang) => {
                        handleUpdateObjects(
                          [editingText.id],
                          (o) => ({ ...(o as TextObject), lang: nextLang }),
                          false
                        );
                        requestAnimationFrame(() => activeRichTextEditorRef.current?.focus());
                      }}
                      onStartColorPreview={() => {
                        activeRichTextEditorRef.current?.pushCheckpoint('discrete');
                        textRibbonColorSnapRef.current = editingText.paragraphs ?? null;
                      }}
                      onPreviewColor={(hex) => {
                        activeRichTextEditorRef.current?.applyStyle(
                          { color: hex },
                          { restoreFocus: false, recordHistory: false }
                        );
                      }}
                      onCommitColor={(hex) => {
                        textRibbonColorSnapRef.current = null;
                        activeRichTextEditorRef.current?.applyStyle(
                          { color: hex },
                          { restoreFocus: true, recordHistory: false }
                        );
                      }}
                      onCancelColorPreview={() => {
                        const snap = textRibbonColorSnapRef.current;
                        textRibbonColorSnapRef.current = null;
                        if (snap) {
                          handleUpdateObjects(
                            [editingText.id],
                            (o) => syncTextObjectFromParagraphs(o as TextObject, snap),
                            false
                          );
                        }
                      }}
                      onInsertEquation={() => {
                        activeRichTextEditorRef.current?.openInlineEquation();
                      }}
                      onFinish={() => handleSetEditingTextId(null)}
                      onCancelFocus={() => activeRichTextEditorRef.current?.focus()}
                    />
                  ) : activeTableMeta ? (
                    (() => {
                      const { table: safeTbl, selectedCells, targetCoords, primaryPt, editingCell, summary } =
                        activeTableMeta;
                      const isLiveCellEditor =
                        Boolean(editingCell) &&
                        Boolean(activeRichTextEditorRef.current) &&
                        selectedCells.length <= 1;
                      const uniqueRows = Array.from(new Set(targetCoords.map((pt) => pt.r)));
                      const uniqueCols = Array.from(new Set(targetCoords.map((pt) => pt.c)));
                      const minRow = Math.min(...uniqueRows);
                      const maxRow = Math.max(...uniqueRows);
                      const minCol = Math.min(...uniqueCols);
                      const maxCol = Math.max(...uniqueCols);
                      return (
                        <TableToolbar
                          table={safeTbl}
                          selectedCells={selectedCells}
                          activeCell={primaryPt}
                          editingCell={editingCell}
                          summary={
                            isLiveCellEditor && richTextSummary
                              ? {
                                  ...summary,
                                  fontFamily: richTextSummary.fontFamily,
                                  fontSize: richTextSummary.fontSize,
                                  bold: richTextSummary.bold,
                                  italic: richTextSummary.italic,
                                  underline: richTextSummary.underline,
                                  strikethrough: richTextSummary.strikethrough,
                                  align: richTextSummary.align,
                                  listStyle: richTextSummary.listStyle,
                                  color: richTextSummary.color,
                                }
                              : summary
                          }
                          canUndo={undoStack.length > 0}
                          canRedo={redoStack.length > 0}
                          canPasteCells={Boolean(tableCellClipboard)}
                          formatPainterActive={Boolean(tableFormatPainter)}
                          findOpenRequestVersion={tableFindOpenVersion}
                          documentName={safeTbl.name || 'Tabla 1'}
                          zoomPercent={Math.round(activeBoard.viewport.zoom * 100)}
                          customSwatches={settings.customColorSwatches}
                          onUpdateCustomSwatches={(next) =>
                            setSettings((s) => ({ ...s, customColorSwatches: next }))
                          }
                          onUndo={handleUndo}
                          onRedo={handleRedo}
                          onCutCells={() => handleTableCutCells(safeTbl.id, targetCoords)}
                          onCopyCells={() => handleTableCopyCells(safeTbl.id, targetCoords)}
                          onPasteCells={() => handleTablePasteCells(safeTbl.id, primaryPt)}
                          onToggleFormatPainter={handleToggleTableFormatPainter}
                          onClearCells={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => clearTableCellsContent(o as TableObject, targetCoords),
                              true
                            )
                          }
                          onSelectMatches={(matches) => pushTableSelectionSync(safeTbl.id, matches)}
                          onSelectCellRange={(coords) => pushTableSelectionSync(safeTbl.id, coords)}
                          onSetZoomPercent={(pct) => {
                            const targetZoom = Math.max(0.12, Math.min(6, pct / 100));
                            const curZoom = Math.max(0.12, activeBoard.viewport.zoom);
                            zoomBy(targetZoom / curZoom);
                          }}
                          onZoomReset={zoomReset}
                          onCommitCellFormulaOrValue={(r, c, rawValue) => {
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableCellRawValue(o as TableObject, r, c, rawValue),
                              true
                            );
                            if (editingTableCell?.objectId === safeTbl.id) {
                              handleSetEditingTableCell(null, null);
                            }
                          }}
                          onCancelFormulaEdit={() => {
                            if (editingTableCell?.objectId === safeTbl.id) {
                              handleSetEditingTableCell(null, null);
                            }
                          }}
                          onInsertRow={(where) => {
                            const idx = where === 'above' ? minRow : maxRow + 1;
                            const refIdx = where === 'above' ? minRow : maxRow;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => addTableRow(o as TableObject, idx, { refIndex: refIdx }),
                              true
                            );
                          }}
                          onInsertCol={(where) => {
                            const idx = where === 'left' ? minCol : maxCol + 1;
                            const refIdx = where === 'left' ? minCol : maxCol;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => addTableCol(o as TableObject, idx, { refIndex: refIdx }),
                              true
                            );
                          }}
                          onDeleteSelectedRows={() => {
                            if (safeTbl.rows <= 1) return;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => removeTableRows(o as TableObject, uniqueRows),
                              true
                            );
                            if (editingTableCell?.objectId === safeTbl.id) {
                              handleSetEditingTableCell(null, null);
                            }
                          }}
                          onDeleteSelectedCols={() => {
                            if (safeTbl.cols <= 1) return;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => removeTableCols(o as TableObject, uniqueCols),
                              true
                            );
                            if (editingTableCell?.objectId === safeTbl.id) {
                              handleSetEditingTableCell(null, null);
                            }
                          }}
                          onSetColWidth={(colIdx, widthPx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableColWidth(o as TableObject, colIdx, widthPx),
                              true
                            )
                          }
                          onSetRowHeight={(rowIdx, heightPx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableRowHeight(o as TableObject, rowIdx, heightPx),
                              true
                            )
                          }
                          onSetColsWidth={(colIndices, widthPx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableColsWidth(o as TableObject, colIndices, widthPx),
                              true
                            )
                          }
                          onSetRowsHeight={(rowIndices, heightPx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableRowsHeight(o as TableObject, rowIndices, heightPx),
                              true
                            )
                          }
                          onAutoFitCol={(colIdx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => autoFitTableColWidth(o as TableObject, colIdx),
                              true
                            )
                          }
                          onAutoFitRow={(rowIdx) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => autoFitTableRowHeight(o as TableObject, rowIdx),
                              true
                            )
                          }
                          onAutoFitAll={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => autoFitAllTableColsAndRows(o as TableObject),
                              true
                            )
                          }
                          onSetAutoFitContent={(enabled) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableAutoFitContent(o as TableObject, enabled),
                              true
                            )
                          }
                          onHideRows={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => hideTableRows(o as TableObject, uniqueRows),
                              true
                            )
                          }
                          onShowAllRows={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => showTableRows(o as TableObject),
                              true
                            )
                          }
                          onHideCols={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => hideTableCols(o as TableObject, uniqueCols),
                              true
                            )
                          }
                          onShowAllCols={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => showTableCols(o as TableObject),
                              true
                            )
                          }
                          onMoveRow={(delta) => {
                            const fromIdx = primaryPt.r;
                            const toIdx = Math.max(0, Math.min(safeTbl.rows - 1, fromIdx + delta));
                            if (fromIdx === toIdx) return;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => moveTableRow(o as TableObject, fromIdx, toIdx),
                              true
                            );
                            pushTableSelectionSync(safeTbl.id, [{ r: toIdx, c: primaryPt.c }]);
                          }}
                          onMoveCol={(delta) => {
                            const fromIdx = primaryPt.c;
                            const toIdx = Math.max(0, Math.min(safeTbl.cols - 1, fromIdx + delta));
                            if (fromIdx === toIdx) return;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => moveTableCol(o as TableObject, fromIdx, toIdx),
                              true
                            );
                            pushTableSelectionSync(safeTbl.id, [{ r: primaryPt.r, c: toIdx }]);
                          }}
                          onApplyStylePatch={(patch) => {
                            if (isLiveCellEditor) {
                              activeRichTextEditorRef.current?.applyStyle(patch, {
                                restoreFocus: true,
                              });
                              return;
                            }
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyFormattingToTableCells(o as TableObject, targetCoords, {
                                  stylePatch: patch,
                                }),
                              true
                            );
                          }}
                          onStepFontSize={(delta) => {
                            if (isLiveCellEditor) {
                              activeRichTextEditorRef.current?.stepFontSize(delta, {
                                restoreFocus: true,
                              });
                              return;
                            }
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyFormattingToTableCells(o as TableObject, targetCoords, {
                                  stepFontSizeDelta: delta,
                                }),
                              true
                            );
                          }}
                          onApplyAlign={(align) => {
                            if (isLiveCellEditor) {
                              activeRichTextEditorRef.current?.applyAlign(align, {
                                restoreFocus: true,
                              });
                              return;
                            }
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyFormattingToTableCells(o as TableObject, targetCoords, {
                                  align,
                                }),
                              true
                            );
                          }}
                          onApplyVerticalAlign={(verticalAlign) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyFormattingToTableCells(o as TableObject, targetCoords, {
                                  verticalAlign,
                                }),
                              true
                            )
                          }
                          onToggleWrapText={() => {
                            const cur =
                              safeTbl.cells[primaryPt.r]?.[primaryPt.c]?.wrapText !== false;
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableCellsWrapText(o as TableObject, targetCoords, !cur),
                              true
                            );
                          }}
                          onApplyFillColor={(color) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyFormattingToTableCells(o as TableObject, targetCoords, {
                                  backgroundColor: color === 'transparent' ? null : color,
                                }),
                              true
                            )
                          }
                          onMergeCells={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => mergeTableCells(o as TableObject, targetCoords),
                              true
                            )
                          }
                          onUnmergeCells={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => unmergeTableCells(o as TableObject, targetCoords),
                              true
                            )
                          }
                          onApplyBorderPreset={(preset, opts) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                applyTableBorderPreset(
                                  o as TableObject,
                                  targetCoords,
                                  preset,
                                  opts
                                ),
                              true
                            )
                          }
                          onSetNumberFormat={(kind) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                setTableCellsNumberFormat(o as TableObject, targetCoords, {
                                  kind,
                                }),
                              true
                            )
                          }
                          onStepDecimals={(delta) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => stepTableCellsDecimals(o as TableObject, targetCoords, delta),
                              true
                            )
                          }
                          onToggleThousands={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => toggleTableCellsThousands(o as TableObject, targetCoords),
                              true
                            )
                          }
                          onSortColumn={(direction) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => sortTableByColumn(o as TableObject, primaryPt.c, direction),
                              true
                            )
                          }
                          onApplyFilter={(col, operator, value) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => {
                                const t = o as TableObject;
                                const cur = t.filters || [];
                                return {
                                  ...t,
                                  filters: [...cur.filter((f) => f.col !== col), { col, operator, value }],
                                };
                              },
                              true
                            )
                          }
                          onClearFilters={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => {
                                const next = { ...(o as TableObject) };
                                delete next.filters;
                                return next;
                              },
                              true
                            )
                          }
                          onSetFrozenPanes={(frozenRows, frozenCols) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => setTableFrozenPanes(o as TableObject, frozenRows, frozenCols),
                              true
                            )
                          }
                          onAddConditionalRule={(rule) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => {
                                const t = o as TableObject;
                                const cur = t.conditionalRules || [];
                                return {
                                  ...t,
                                  conditionalRules: [...cur, { ...rule, id: uid('cond') }],
                                };
                              },
                              true
                            )
                          }
                          onRemoveConditionalRule={(id) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => {
                                const t = o as TableObject;
                                const nextRules = (t.conditionalRules || []).filter(
                                  (r) => r.id !== id
                                );
                                const next = { ...t };
                                if (nextRules.length > 0) next.conditionalRules = nextRules;
                                else delete next.conditionalRules;
                                return next;
                              },
                              true
                            )
                          }
                          onDuplicateRange={() => {
                            const res = duplicateTableRange(safeTbl, targetCoords);
                            handleUpdateObjects([safeTbl.id], () => res.table, true);
                            if (res.newCoords.length > 0) {
                              pushTableSelectionSync(safeTbl.id, res.newCoords);
                            }
                          }}
                          onDuplicateTable={() => {
                            const maxZ =
                              activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1;
                            const copy = duplicateWholeTable(safeTbl, maxZ);
                            handleAddObject(copy);
                            setSelectedIds([copy.id]);
                          }}
                          onReplaceTableMutation={(nextTable, recordHistory = true) =>
                            handleUpdateObjects([safeTbl.id], () => nextTable, recordHistory)
                          }
                          onCreateNewTable={(rows, cols) => handleInsertTable(rows, cols, 'center')}
                          onRenameTable={(name) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => renameTable(o as TableObject, name),
                              true
                            )
                          }
                          onApplyPreset={(preset) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => applyTablePreset(o as TableObject, preset),
                              true
                            )
                          }
                          onToggleGridlines={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) =>
                                setTableShowGridlines(
                                  o as TableObject,
                                  (o as TableObject).showGridlines === false
                                ),
                              true
                            )
                          }
                          onToggleHeaderRow={() =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => {
                                const t = o as TableObject;
                                return normalizarTabla({ ...t, hasHeaderRow: !t.hasHeaderRow });
                              },
                              true
                            )
                          }
                          onUpdatePrintConfig={(patch) =>
                            handleUpdateObjects(
                              [safeTbl.id],
                              (o) => updateTablePrintConfig(o as TableObject, patch),
                              true
                            )
                          }
                          onExportTablePdf={() => {
                            const safeName = (safeTbl.name || 'tabla')
                              .replace(/[^a-zA-Z0-9_-]+/g, '_')
                              .slice(0, 48);
                            void exportTableToPdf(safeTbl, `${safeName || 'tabla'}.pdf`);
                          }}
                          onFinishCellEdit={() => handleSetEditingTableCell(null, null)}
                        />
                      );
                    })()
                  ) : fillRibbonState ? (
                    <FillRibbonBar
                      contextKind={fillRibbonState.contextKind}
                      applyMode={fillRibbonState.applyMode}
                      onChangeApplyMode={(mode) => {
                        setFillOpenContourNotice(false);
                        setToolOptions((prev) => ({ ...prev, fillApplyMode: mode }));
                        if (activeTool !== 'fill') {
                          fillEditSessionSnapRef.current = null;
                          setSelectedIds([]);
                          setActiveTool('fill');
                        }
                      }}
                      config={fillRibbonState.config}
                      isMixed={fillRibbonState.isMixed}
                      sendBehindContours={fillRibbonState.sendBehindContours}
                      onToggleSendBehindContours={handleFillRibbonToggleSendBehind}
                      hasSelectionToFill={fillRibbonState.hasSelectionToFill}
                      selectionCount={fillRibbonState.selectionCount}
                      openContourNotice={
                        activeTool === 'fill' ? fillOpenContourNotice : false
                      }
                      layers={activeBoard.layers}
                      activeLayerId={
                        selectedFillObjects[0]?.layerId ?? activeBoard.activeLayerId
                      }
                      defaultInk={activeBoardDefaultInk}
                      customSwatches={settings.customColorSwatches}
                      onUpdateCustomSwatches={(next) =>
                        setSettings((s) => ({ ...s, customColorSwatches: next }))
                      }
                      onChangeConfig={handleFillRibbonChangeConfig}
                      onStartPreview={handleFillRibbonStartPreview}
                      onPreviewConfig={handleFillRibbonPreviewConfig}
                      onCommitConfig={handleFillRibbonCommitConfig}
                      onCancelPreview={handleFillRibbonCancelPreview}
                      onApplyOrFinish={handleFillRibbonApplyOrFinish}
                      onCancel={handleFillRibbonCancel}
                    />
                  ) : null}
                </div>
              </div>
            );
          })()}

          <CanvasStage
            board={activeBoard}
            theme={settings.theme}
            customThemeColors={settings.customThemeColors}
            canvasBgMode={settings.canvasBgMode}
            canvasBgCustomColor={settings.canvasBgCustomColor}
            adaptStrokeColorsToCanvasBg={settings.adaptStrokeColorsToCanvasBg}
            cursorSize={settings.cursorSize}
            cursorColor={settings.cursorColor}
            activeTool={activeTool}
            toolOptions={toolOptions}
            selectedIds={selectedIds}
            editingTextId={editingTextId}
            editingEquationId={editingEquationId}
            editingDimensionId={editingDimensionId}
            editingTableId={editingTableCell?.objectId ?? null}
            editingTableCell={canvasEditingTableCell}
            pendingTableSize={pendingTableSize}
            pendingMarkerKind={pendingMarkerKind}
            equationInputRef={equationInputRef}
            equationEditorRef={equationEditorRef}
            equationCursor={equationCursor}
            equationSelection={equationSelection}
            areaExportMode={areaExportMode}
            arrayPickMode={arrayPickMode}
            livePathArrayDraft={
              arrayModal.editingGroupId && arrayPickMode !== 'path-draw-line' && arrayPickMode !== 'path-object'
                ? null
                : livePathArrayDraft
            }
            pressureSensitivity={settings.pressureSensitivity}
            stageRef={stageRef}
            onSelectIds={setSelectedIds}
            onSetEditingTextId={handleSetEditingTextId}
            onSetEditingEquationId={handleSetEditingEquationId}
            onSetEditingDimensionId={setEditingDimensionId}
            onSetEditingTableCell={handleSetEditingTableCell}
            onPlacePendingTable={(worldPt) => {
              if (!pendingTableSize) return;
              handleInsertTable(pendingTableSize.rows, pendingTableSize.cols, 'center', worldPt);
            }}
            onCancelPendingTable={() => setPendingTableSize(null)}
            onPlacePendingMarker={handlePlacePendingMarker}
            onCancelPendingMarker={() => setPendingMarkerKind(null)}
            onEquationCursorChange={setEquationCursor}
            onEquationSelectionChange={setEquationSelection}
            onPushTextParagraphsSnapshot={handlePushTextParagraphsSnapshot}
            onOpenEquationModal={handleOpenEquationModal}
            onCompleteAreaExport={(rect) => {
              setExportAreaRect(rect);
              setAreaExportMode(false);
              setShowExportModal(true);
            }}
            onCancelAreaExport={() => setAreaExportMode(false)}
            onUpdateViewport={(vp) =>
              mutateActiveBoard((b) => ({ ...b, viewport: vp }), false, {
                persistViewport: true,
              })
            }
            onAddObject={handleAddObject}
            onUpdateObjects={handleUpdateObjects}
            onDeleteObjects={handleDeleteObjects}
            onStartEraserPass={handleStartEraserPass}
            onEraserSweep={handleEraserSweep}
            onEndEraserPass={handleEndEraserPass}
            onApplyCutChanges={handleApplyCutChanges}
            onStartCutPass={handleStartCutPass}
            onCutSweepStep={handleCutSweepStep}
            onEndCutPass={handleEndCutPass}
            onUpdateToolOptions={(patch) => setToolOptions((prev) => ({ ...prev, ...patch }))}
            onApplySelectionFill={() => handleFillClosedSelection(true)}
            onFillOpenNoticeChange={setFillOpenContourNotice}
            onCursorMove={handleCanvasCursorMove}
            onInteractionActiveChange={handleCanvasInteractionActiveChange}
            onCanvasPointerActivity={setPointerOverCanvas}
            onDoubleClickGraph={(gr) => setGraphModal({ open: true, editing: gr })}
            onDropFiles={(files, wx, wy) => processIncomingFiles(files, wx, wy)}
            onDropCustomBlock={(blockId, wx, wy) =>
              handleInsertCustomBlock(blockId, { x: wx, y: wy })
            }
            onSwitchToSelect={() => setActiveTool('select')}
            cadConfig={cadConfig}
            cadSession={cadSession}
            onCadPickPoint={handleCadPickPoint}
            onArrayPickCanvas={(worldPt, pickedObjId) => {
              const inspGroupId = matrixInspectorPickGroupIdRef.current;
              const inspGroup = inspGroupId
                ? ensureGroupsArray(activeBoard.groups).find((g) => g.id === inspGroupId) ?? null
                : null;
              if (arrayPickMode === 'polar-center') {
                if (inspGroup?.matrix?.polar) {
                  matrixInspectorPickGroupIdRef.current = null;
                  handleUpdateMatrixGroup(
                    inspGroup.id,
                    { kind: 'polar', polar: { ...inspGroup.matrix.polar, centerWorld: worldPt } },
                    true
                  );
                } else {
                  setPickedPolarCenterWorld(worldPt);
                }
                setArrayPickMode(null);
              } else if (arrayPickMode === 'path-base-point') {
                if (inspGroup?.matrix?.path) {
                  matrixInspectorPickGroupIdRef.current = null;
                  handleUpdateMatrixGroup(
                    inspGroup.id,
                    {
                      kind: 'path',
                      path: {
                        ...inspGroup.matrix.path,
                        basePointMode: 'custom',
                        customBasePointWorld: worldPt,
                      },
                    },
                    true
                  );
                } else {
                  setPickedPathBasePointWorld(worldPt);
                }
                setArrayPickMode(null);
              } else if (arrayPickMode === 'path-object') {
                const isPath =
                  pickedObjId &&
                  candidateArrayPaths.some((p) => p.id === pickedObjId);
                if (isPath && pickedObjId) {
                  if (inspGroup?.matrix?.path) {
                    matrixInspectorPickGroupIdRef.current = null;
                    handleUpdateMatrixGroup(
                      inspGroup.id,
                      {
                        kind: 'path',
                        path: { ...inspGroup.matrix.path, pathObjectId: pickedObjId },
                      },
                      true
                    );
                  } else {
                    setPickedPathId(pickedObjId);
                  }
                  setArrayPickMode(null);
                } else {
                  setErrorToast(
                    'Haz clic sobre una línea, polilínea, arco, círculo o trazo válido.'
                  );
                }
              }
            }}
            onCompleteArrayDrawPathLine={(p1, p2) => {
              const curBoard = activeBoardRef.current;
              const byLayer = getEffectiveToolByLayer(toolOptions);
              const strokeColor =
                byLayer.color && activeBoardLayer
                  ? resolveLayerDisplayColor(activeBoardLayer, activeBoardDefaultInk)
                  : toolOptions.shapeStrokeColor || activeBoardDefaultInk;
              const minX = Math.min(p1.x, p2.x);
              const minY = Math.min(p1.y, p2.y);
              const maxZ = curBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
              const lineObj: LineObject = {
                id: uid('ln'),
                type: 'line',
                layerId: curBoard.activeLayerId,
                x: minX,
                y: minY,
                width: Math.max(1, Math.abs(p2.x - p1.x)),
                height: Math.max(1, Math.abs(p2.y - p1.y)),
                rotation: 0,
                opacity: byLayer.opacity && activeBoardLayer ? resolveLayerOpacity(activeBoardLayer) : 1,
                locked: false,
                zIndex: maxZ + 1,
                lineKind: 'line',
                strokeColor,
                strokeWidth: 2,
                strokeStyle: 'solid',
                startCap: 'none',
                endCap: 'none',
                startPoint: { x: p1.x - minX, y: p1.y - minY },
                endPoint: { x: p2.x - minX, y: p2.y - minY },
                byLayer: { color: byLayer.color, opacity: byLayer.opacity },
              };
              const inspGroupId = matrixInspectorPickGroupIdRef.current;
              matrixInspectorPickGroupIdRef.current = null;
              pushHistory(curBoard.objects, curBoard.groups);
              const targetEditGroupId = inspGroupId || arrayModal.editingGroupId || null;
              mutateActiveBoard((b) => {
                const nextObjs = [...b.objects, lineObj];
                const curGroups = ensureGroupsArray(b.groups);
                const editGrp = targetEditGroupId
                  ? curGroups.find((g) => g.id === targetEditGroupId) ?? null
                  : null;
                if (editGrp?.matrix?.path) {
                  const res = updateParametricMatrixGroup(
                    editGrp.id,
                    nextObjs,
                    curGroups,
                    {
                      kind: 'path',
                      path: { ...editGrp.matrix.path, pathObjectId: lineObj.id },
                    },
                    cadConfig,
                    b.activeLayerId
                  );
                  if (!res.error) {
                    return {
                      ...b,
                      objects: recomputeAssociativeDimensions(res.objects, cadConfig),
                      groups: res.groups,
                    };
                  }
                }
                return {
                  ...b,
                  objects: nextObjs,
                };
              });
              setPickedPathId(lineObj.id);
              setArrayPickMode(null);
            }}
            onFinishArraySelectObjects={() => setArrayPickMode(null)}
            onCadQuickStart={handleCadQuickStart}
            onCadFinishSession={handleCadFinishSession}
            onCadCancelSession={handleCadCancelSession}
            leftCollapsed={leftCollapsed}
            rightCollapsed={rightCollapsed}
            bottomBarsCollapsed={bottomBarsCollapsed}
            autoTransparentPanels={autoTransparentPanels}
            cleanWorkMode={cleanWorkMode}
            contextActions={contextActions}
            onPointerStageMove={(pos) => {
              lastPointerStageRef.current = pos;
            }}
            renderQuickCommandHud={(stageSize) =>
              quickCmdOpen ? (
                <Suspense fallback={null}>
                  <QuickCommandHud
                    open={quickCmdOpen}
                    anchorStagePos={quickCmdAnchor}
                    stageSize={stageSize}
                    onExecuteItem={handleExecuteQuickCatalogItem}
                    onClose={() => setQuickCmdOpen(false)}
                  />
                </Suspense>
              ) : null
            }
            activeRichTextEditorRef={activeRichTextEditorRef}
            onRichTextSelectionSummaryChange={handleRichTextSelectionSummaryChange}
            onRequestTextEquationEditor={handleRequestTextEquationEditor}
            onActiveInlineTextEquationChange={handleActiveInlineTextEquationChange}
            onRepairTextObject={handleRepairTextObject}
            onRepairTableObject={handleRepairTableObject}
            spellcheckEnabled={settings.spellcheckEnabled}
            defaultSpellcheckLang={settings.spellcheckDefaultLang}
            onPushHistorySnapshot={(snapshotObjects) =>
              pushHistory(snapshotObjects, activeBoard.groups)
            }
            onUndo={handleUndo}
            onRedo={handleRedo}
            onResolvedCursorChange={handleResolvedCursorChange}
            onTrackingError={handleTrackingError}
            onAddSheetAfter={handleAddSheetAfter}
            onDuplicateSheet={handleDuplicateSheet}
            onRequestDeleteSheet={handleRequestDeleteSheet}
            onActiveSheetChange={setActiveSheetIndex}
            wheelScrollSheets={settings.wheelScrollSheets ?? true}
            hasOpenModal={Boolean(
              showSettingsModal ||
                showExportModal ||
                showProjectManager ||
                showLayerManagerModal ||
                newBoardModal.open ||
                saveBlockModal.open ||
                equationModal.open ||
                inlineTextEquationModal ||
                graphModal.open ||
                deleteSheetConfirm ||
                quickCmdOpen
            )}
            onFirstFixedSheetWheel={() => {
              try {
                if (sheetWheelHintTriggeredRef.current) return;
                sheetWheelHintTriggeredRef.current = true;
                if (!loadSheetWheelHintDismissed()) {
                  setSheetWheelHintVisible(true);
                }
              } catch {
                // Ignorar error de almacenamiento local
              }
            }}
            onCursorWorldChange={handleCursorWorldChange}
            onCanvasClickWorldPos={handleCanvasClickWorldPos}
            onContextMenuWorldPos={handleContextMenuWorldPos}
            canPaste={
              canPasteInternal ||
              (typeof navigator !== 'undefined' && Boolean(navigator.clipboard))
            }
            clearTableCellSelectionVersion={clearTableCellSelVersion}
            externalTableSelectedCells={externalTableSelSync}
            tableFormatPainterActive={Boolean(tableFormatPainter)}
            canPasteTableCells={Boolean(tableCellClipboard)}
            onTableSelectedCellsChange={handleTableSelectedCellsChange}
            onTableCutCells={handleTableCutCells}
            onTableCopyCells={handleTableCopyCells}
            onTablePasteCells={handleTablePasteCells}
            onToggleTableFormatPainter={handleToggleTableFormatPainter}
            onTableApplyFormatPainter={handleTableApplyFormatPainter}
            onConvertDocumentToTable={handleConvertDocumentToTable}
          />

          {(() => {
            if (
              editingEquation ||
              (inlineRibbonEquation && activeInlineEquation) ||
              editingText
            ) {
              return null;
            }
            const selectedSingleTable =
              selectedObjects.length === 1 && selectedObjects[0].type === 'table'
                ? (selectedObjects[0] as TableObject)
                : null;
            const activeTableRaw = editingTableCell
              ? activeBoard.objects.find(
                  (o): o is TableObject =>
                    o.id === editingTableCell.objectId && o.type === 'table'
                ) || selectedSingleTable
              : selectedSingleTable;
            if (!activeTableRaw) return null;
            const safeTbl = normalizarTabla(activeTableRaw);
            const storedSel = selectedTableCellsByTableId[safeTbl.id] || [];
            const editCoord =
              editingTableCell && editingTableCell.objectId === safeTbl.id
                ? {
                    r: Math.max(0, Math.min(safeTbl.rows - 1, editingTableCell.r)),
                    c: Math.max(0, Math.min(safeTbl.cols - 1, editingTableCell.c)),
                  }
                : null;
            const statusSelectedCells: TableCellCoord[] =
              storedSel.length > 0 ? storedSel : editCoord ? [editCoord] : [];
            const boardTables = activeBoard.objects.filter(
              (o): o is TableObject => o.type === 'table'
            );
            return (
              <TableStatusBar
                table={safeTbl}
                selectedCells={statusSelectedCells}
                zoomPercent={Math.round(activeBoard.viewport.zoom * 100)}
                tables={boardTables}
                onSelectTable={(tblId) => {
                  const targetTbl = boardTables.find((t) => t.id === tblId);
                  handleSetEditingTableCell(null, null);
                  setSelectedIds([tblId]);
                  if (targetTbl) {
                    const rect = stageRef.current?.getBoundingClientRect();
                    const viewW = rect?.width ?? 900;
                    const viewH = rect?.height ?? 600;
                    const z = Math.max(0.12, activeBoard.viewport.zoom);
                    const cx = targetTbl.x + targetTbl.width / 2;
                    const cy = targetTbl.y + targetTbl.height / 2;
                    const sx = cx * z + activeBoard.viewport.panX;
                    const sy = cy * z + activeBoard.viewport.panY;
                    if (sx < 60 || sx > viewW - 60 || sy < 60 || sy > viewH - 60) {
                      mutateActiveBoard(
                        (b) => ({
                          ...b,
                          viewport: {
                            ...b.viewport,
                            panX: viewW / 2 - cx * z,
                            panY: viewH / 2 - cy * z,
                          },
                        }),
                        false,
                        { persistViewport: true }
                      );
                    }
                  }
                }}
                onCreateNewTable={(rows, cols) => handleInsertTable(rows, cols, 'center')}
              />
            );
          })()}

          {!cleanWorkMode && !bottomBarsCollapsed && (
            <div
              className={`shrink-0 ${panelFadeCls}`}
              onMouseEnter={() => setPanelHovered(true)}
              onMouseLeave={() => setPanelHovered(false)}
              onFocusCapture={() => setPanelHovered(true)}
              onBlurCapture={() => setPanelHovered(false)}
            >
              <CadCommandBar
                session={cadSession}
                config={cadConfig}
                gridVisible={activeBoard.backgroundPattern !== 'blank'}
                selectedCount={selectedIds.length}
                inputValue={cadInputValue}
                inputRef={cadInputRef}
                onInputChange={setCadInputValue}
                onSubmitCommand={handleCadSubmitCommand}
                onCancelCommand={handleCadCancelSession}
                onTriggerOption={(code) => handleCadSubmitCommand(code)}
                onStartCommand={handleCadStartCommand}
                onToggleGridVisible={() => toggleGridVisible()}
                onUpdateConfig={updateCadConfig}
                onToggleOsnapMode={(mode: CadSnapKind) =>
                  setCadConfig((prev) => ({
                    ...prev,
                    osnapModes: {
                      ...prev.osnapModes,
                      [mode]: !prev.osnapModes[mode],
                    },
                  }))
                }
                onStartPickOrigin={() => {
                  setCadInputValue('');
                  setCadSession({
                    ...INITIAL_CAD_SESSION,
                    pickingOrigin: true,
                  });
                }}
              />
            </div>
          )}
        </div>

        {!cleanWorkMode && (
          <div
            className={`flex shrink-0 ${panelFadeCls}`}
            onMouseEnter={() => setPanelHovered(true)}
            onMouseLeave={() => setPanelHovered(false)}
            onFocusCapture={() => setPanelHovered(true)}
            onBlurCapture={() => setPanelHovered(false)}
          >
            <RightInspector
              board={activeBoard}
              settings={settings}
              cadConfig={cadConfig}
              activeTool={activeTool}
              toolOptions={toolOptions}
              selectedObjects={selectedObjects}
              collapsed={rightCollapsed}
              activeTab={inspectorTab}
              onChangeTab={setInspectorTab}
              activeCadCommand={cadSession.activeCommand}
              onSelectLineVariant={handleSelectLineVariant}
              editingTextId={editingTextId}
              editingTableCell={editingTableCell}
              selectedTableCells={
                selectedObjects.length === 1 && selectedObjects[0].type === 'table'
                  ? selectedTableCellsByTableId[selectedObjects[0].id] || []
                  : undefined
              }
              activeRichTextEditorRef={activeRichTextEditorRef}
              richTextSummary={richTextSummary}
              onConvertDocumentToTable={handleConvertDocumentToTable}
              onFillClosedSelection={handleFillClosedSelection}
              onToggleCollapse={() => setRightCollapsed((v) => !v)}
              onUpdateSettings={setSettings}
              onUpdateToolOptions={(patch) => setToolOptions((prev) => ({ ...prev, ...patch }))}
              onUpdateBoardMeta={(patch) => {
                // V1.11.8-15: Normaliza gridSize entre 8 y 100 px y sincroniza el paso SNAP cuando corresponde
                const normalizedPatch: Partial<Board> =
                  patch.gridSize !== undefined && Number.isFinite(patch.gridSize)
                    ? {
                        ...patch,
                        gridSize: Math.max(8, Math.min(100, Math.round(patch.gridSize))),
                      }
                    : patch;
                if (normalizedPatch.snapToGrid !== undefined || normalizedPatch.gridSize !== undefined) {
                  setCadConfig((prev) => ({
                    ...prev,
                    ...(normalizedPatch.snapToGrid !== undefined
                      ? { gridSnap: Boolean(normalizedPatch.snapToGrid) }
                      : {}),
                    ...(normalizedPatch.gridSize !== undefined && prev.unit === 'px'
                      ? { snapStep: normalizedPatch.gridSize }
                      : {}),
                  }));
                }
                const rect = stageRef.current?.getBoundingClientRect();
                mutateActiveBoard((b) => {
                  const prevFixed = isFixedSizeBoard(b);
                  const prevPageW = b.pageWidth ?? 816;
                  const prevPageH = b.pageHeight ?? 1056;
                  const next: Board = { ...b, ...normalizedPatch };
                  const nextFixed = isFixedSizeBoard(next);
                  const sheets = nextFixed ? normalizarHojas(next) : undefined;
                  if (sheets) {
                    next.sheets = sheets;
                  }
                  if (
                    prevFixed &&
                    nextFixed &&
                    next.pageHeight &&
                    next.pageHeight !== prevPageH &&
                    sheets &&
                    sheets.length > 1
                  ) {
                    const nextPageH = next.pageHeight;
                    const shifted = b.objects.map((obj) => {
                      const owner = findSheetIndexForObject(
                        obj,
                        sheets.length,
                        prevPageW,
                        prevPageH
                      );
                      if (owner >= 1) {
                        const deltaY = getSheetY(owner, nextPageH) - getSheetY(owner, prevPageH);
                        return deltaY !== 0 ? translateCanvasObject(obj, 0, deltaY) : obj;
                      }
                      return obj;
                    });
                    next.objects = recomputeAssociativeDimensions(shifted, cadConfig);
                  }
                  if (
                    b.objects.length === 0 &&
                    (patch.sizePreset !== undefined ||
                      patch.pageWidth !== undefined ||
                      patch.pageHeight !== undefined) &&
                    nextFixed &&
                    next.pageWidth &&
                    next.pageHeight
                  ) {
                    const focusIdx = sheets
                      ? Math.max(0, Math.min(sheets.length - 1, activeSheetIndex))
                      : 0;
                    next.viewport = computeCenteredViewportForPage(
                      next.pageWidth,
                      next.pageHeight,
                      rect?.width ?? 1000,
                      rect?.height ?? 700,
                      getSheetY(focusIdx, next.pageHeight)
                    );
                  }
                  return next;
                });
              }}
              onUpdateObjects={handleUpdateObjects}
              onPushHistorySnapshot={(snapshotObjects) =>
                pushHistory(snapshotObjects, activeBoard.groups)
              }
              onSelectIds={setSelectedIds}
              onStartEditingText={(id) => {
                setSelectedIds([id]);
                handleSetEditingEquationId(null);
                setEditingDimensionId(null);
                handleSetEditingTableCell(null, null);
                handleSetEditingTextId(id);
                setActiveTool('select');
              }}
              onDeleteSelected={() => handleDeleteObjects(selectedIds)}
              onDuplicateSelected={handleDuplicate}
              onGroupSelected={handleGroup}
              onUngroupSelected={handleUngroup}
              onRenameGroup={handleRenameGroup}
              onDissolveGroup={handleDissolveGroup}
              onSelectGroup={handleSelectGroup}
              onAddSelectionToGroup={handleAddSelectionToGroup}
              onRemoveFromGroup={handleRemoveFromGroup}
              onUpdateMatrixGroup={handleUpdateMatrixGroup}
              onOpenMatrixModal={openMatrixModalForGroup}
              onRequestMatrixPick={(groupId, mode) => {
                matrixInspectorPickGroupIdRef.current = groupId;
                setArrayPickMode(mode);
              }}
              onZOrder={handleZOrder}
              onAlign={handleAlign}
              onDistribute={handleDistribute}
              onOpenEquationEditor={(eq) => {
                handleSetEditingEquationId(null);
                setEquationModal({ open: true, editing: eq });
              }}
              onStartEditingEquation={(id) => {
                const eq = activeBoard.objects.find(
                  (o): o is EquationObject => o.id === id && o.type === 'equation'
                );
                setSelectedIds([id]);
                handleSetEditingTextId(null);
                setEditingDimensionId(null);
                handleSetEditingTableCell(null, null);
                if (eq) {
                  setEquationCursor(getInitialEditCursor(eq.latex));
                }
                handleSetEditingEquationId(id);
                setActiveTool('select');
              }}
              onOpenGraphEditor={(gr) => setGraphModal({ open: true, editing: gr })}
              onLayerAdd={handleLayerAdd}
              onLayerUpdate={handleLayerUpdate}
              onLayerDelete={handleLayerDelete}
              onLayerSelect={handleLayerSelect}
              onAssignToLayer={handleAssignObjectsToLayer}
              onOpenLayerManager={() => setShowLayerManagerModal(true)}
              onDuplicateLayer={handleDuplicateLayer}
              onReorderLayer={handleReorderLayer}
              onMoveLayerToIndex={handleMoveLayerToIndex}
              onBatchLayerUpdate={handleBatchLayerUpdate}
              onBatchLayerDelete={handleBatchLayerDelete}
              onBatchDuplicateLayers={handleBatchDuplicateLayers}
              onIsolateLayer={handleIsolateLayer}
              onRestoreIsolation={handleRestoreIsolation}
              onShowAllLayers={handleShowAllLayers}
              onSetAllLayersLocked={handleSetAllLayersLocked}
              onSelectLayerObjects={handleSelectLayerObjects}
              onGroupCreate={handleGroupCreate}
              onGroupUpdate={handleGroupUpdate}
              onGroupDelete={handleGroupDelete}
              onMoveLayersToGroup={handleMoveLayersToGroup}
            />
          </div>
        )}
      </div>

      {/* Bottom Status Bar */}
      {!cleanWorkMode && !bottomBarsCollapsed && (
        <div
          className={`shrink-0 ${panelFadeCls}`}
          onMouseEnter={() => setPanelHovered(true)}
          onMouseLeave={() => setPanelHovered(false)}
          onFocusCapture={() => setPanelHovered(true)}
          onBlurCapture={() => setPanelHovered(false)}
        >
          <BottomBar
            zoom={activeBoard.viewport.zoom}
            cursorWorld={
              isOptEnabled('reactMemoThrottle') ? STATIC_CURSOR_ORIGIN : cursorWorld
            }
            cadConfig={cadConfig}
            objectCount={activeBoard.objects.length}
            selectedCount={selectedIds.length}
            activeLayerName={activeLayerName}
            activeSheetNumber={isFixedSizeBoard(activeBoard) ? activeSheetIndex + 1 : undefined}
            totalSheets={
              isFixedSizeBoard(activeBoard) ? normalizarHojas(activeBoard).length : undefined
            }
            saveStatus={saveStatus}
            lastSavedAt={lastSavedAt}
            onZoomIn={handleZoomIn}
            onZoomOut={handleZoomOut}
            onZoomReset={zoomReset}
            onFitContent={fitContent}
            onToggleFullscreen={toggleFullscreen}
            isFullscreen={isFullscreen}
          />
        </div>
      )}

      {/* Hidden File Inputs */}
      <input
        ref={fileImportInputRef}
        type="file"
        multiple
        accept=".png,.jpg,.jpeg,.svg,.webp,.pdf,.docx,.xlsx,.xls,.csv,.tsv,.txt,.md"
        className="hidden"
        onChange={async (e) => {
          if (e.target.files && e.target.files.length > 0) {
            await processIncomingFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={tableImportInputRef}
        type="file"
        multiple
        accept=".csv,.tsv,.xlsx,.xls"
        className="hidden"
        onChange={async (e) => {
          if (e.target.files && e.target.files.length > 0) {
            await processIncomingFiles(e.target.files, undefined, undefined, {
              preferTable: true,
            });
          }
          e.target.value = '';
        }}
      />
      <input
        ref={pizarraOpenInputRef}
        type="file"
        accept=".pizarra,.json"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const text = await file.text();
            const parsed = JSON.parse(text) as WhiteboardProject;
            if (parsed && Array.isArray(parsed.boards)) {
              await flushProjectPersistence();
              const loaded = applyProjectValidation({
                ...parsed,
                id: uid('proj'),
                updatedAt: Date.now(),
              });
              await saveProject(loaded, true);
              setProject(loaded);
              setUndoStack([]);
              setRedoStack([]);
              setSelectedIds([]);
              setActiveSheetIndex(0);
              dirtyRef.current = false;
              viewportDirtyRef.current = false;
              clearScheduledAutosave();
              clearScheduledViewportPersist();
              setSaveStatus('saved');
              setLastSavedAt(loaded.updatedAt);
            }
          } catch {
            setErrorToast('El archivo seleccionado no es un proyecto .pizarra válido.');
          }
          e.target.value = '';
        }}
      />

      {/* OPT: 1.1 — Modales cargados de forma diferida dentro de Suspense */}
      <Suspense fallback={null}>
        {equationModal.open && (
          <EquationEditorModal
            initialEquation={equationModal.editing}
            onClose={() => setEquationModal({ open: false })}
            onConfirm={(data) => {
              if (equationModal.editing) {
                handleUpdateObjects(
                  [equationModal.editing.id],
                  (o) => ({ ...(o as EquationObject), ...data }),
                  true
                );
              } else {
                const center = getViewportCenterWorld();
                const byLayer = getEffectiveToolByLayer(toolOptions);
                const effOpacity =
                  byLayer.opacity && activeBoardLayer
                    ? resolveLayerOpacity(activeBoardLayer)
                    : 1;
                const newEq: EquationObject = {
                  id: uid('eq'),
                  type: 'equation',
                  layerId: activeBoard.activeLayerId,
                  x: center.x - 40,
                  y: center.y - 16,
                  width: 80,
                  height: 32,
                  rotation: 0,
                  opacity: effOpacity,
                  locked: false,
                  zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
                  ...data,
                  byLayer: { color: false, opacity: byLayer.opacity },
                };
                handleAddObject(newEq);
                setSelectedIds([newEq.id]);
                setActiveTool('select');
              }
              setEquationModal({ open: false });
            }}
          />
        )}

        {inlineTextEquationModal && (
          <EquationEditorModal
            inlineMode
            isEditingInline={inlineTextEquationModal.req.isEditingExisting}
            initialLatex={inlineTextEquationModal.req.initialLatex}
            initialDisplayMode={inlineTextEquationModal.req.displayMode}
            initialFontSize={inlineTextEquationModal.req.fontSize}
            initialColor={inlineTextEquationModal.req.color}
            onClose={() => {
              setInlineTextEquationModal(null);
              window.requestAnimationFrame(() => {
                activeRichTextEditorRef.current?.focus();
              });
            }}
            onConfirm={(data) => {
              const targetModal = inlineTextEquationModal;
              const mathPayload = {
                latex: data.latex,
                ...(data.displayMode ? { displayMode: true } : {}),
              };
              if (
                (editingTextId === targetModal.objId ||
                  editingTableCell?.objectId === targetModal.objId) &&
                activeRichTextEditorRef.current
              ) {
                activeRichTextEditorRef.current.insertOrUpdateMath(mathPayload, {
                  selectionRange: targetModal.req.selectionRange,
                  fontSize: data.fontSize,
                  color: data.color,
                  restoreFocus: true,
                });
              } else {
                handleUpdateObjects(
                  [targetModal.objId],
                  (o) => {
                    if (o.type === 'text') {
                      const t = o as TextObject;
                      const defaults = getDefaultRunStyle(t);
                      const paras = ensureTextParagraphs(t);
                      const caretStyle = getCaretRunStyle(
                        paras,
                        targetModal.req.selectionRange.start,
                        defaults
                      );
                      const activeStyle = resolveRunStyle(
                        { ...caretStyle, fontSize: data.fontSize, color: data.color },
                        defaults
                      );
                      const { paragraphs: next } = replaceRangeWithMathRun(
                        paras,
                        targetModal.req.selectionRange,
                        mathPayload,
                        activeStyle,
                        defaults
                      );
                      return syncTextObjectFromParagraphs(t, next);
                    }
                    return o;
                  },
                  true
                );
              }
              setInlineTextEquationModal(null);
            }}
          />
        )}

        {graphModal.open && (
          <GraphEditorModal
            initialGraph={graphModal.editing}
            onClose={() => setGraphModal({ open: false })}
            onConfirm={(data) => {
              if (graphModal.editing) {
                handleUpdateObjects(
                  [graphModal.editing.id],
                  (o) => ({ ...(o as GraphObject), ...data }),
                  true
                );
              } else {
                const center = getViewportCenterWorld();
                const newGraph: GraphObject = {
                  id: uid('graph'),
                  type: 'graph',
                  layerId: activeBoard.activeLayerId,
                  x: center.x - 240,
                  y: center.y - 180,
                  width: 480,
                  height: 360,
                  rotation: 0,
                  opacity: 1,
                  locked: false,
                  zIndex: activeBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0) + 1,
                  ...data,
                };
                handleAddObject(newGraph);
                setSelectedIds([newGraph.id]);
                setActiveTool('select');
              }
              setGraphModal({ open: false });
            }}
          />
        )}

        {showProjectManager && (
          <ProjectManagerModal
            currentProject={project}
            settings={settings}
            cadConfig={cadConfig}
            onBeforeSwitchProject={flushProjectPersistence}
            onSelectProject={(loaded) => {
              const validated = applyProjectValidation(loaded);
              setProject(validated);
              setUndoStack([]);
              setRedoStack([]);
              setSelectedIds([]);
              equationEditSnapRef.current = null;
              textEditSnapRef.current = null;
              tableCellEditSnapRef.current = null;
              newlyCreatedObjectIdsRef.current.clear();
              setEditingTextId(null);
              setEditingEquationId(null);
              setEditingDimensionId(null);
              setEditingTableCell(null);
              setPendingMarkerKind(null);
              setActiveSheetIndex(0);
              dirtyRef.current = false;
              viewportDirtyRef.current = false;
              clearScheduledAutosave();
              clearScheduledViewportPersist();
              setSaveStatus('saved');
              setLastSavedAt(validated.updatedAt);
            }}
            onSyncOpenProject={(updated) => {
              const validated = applyProjectValidation(updated);
              setProject((prev) => (prev.id === validated.id ? validated : prev));
              dirtyRef.current = false;
              setSaveStatus('saved');
              setLastSavedAt(validated.updatedAt);
            }}
            onRequestNewProject={(folderId) =>
              setNewBoardModal({ open: true, mode: 'project', folderId })
            }
            onNotifyToast={(msg, kind) => {
              if (kind === 'error') {
                setErrorToast(msg);
              } else {
                setNoticeToast(msg);
              }
            }}
            onClose={() => setShowProjectManager(false)}
          />
        )}

        {showExportModal && (
          <ExportModal
            project={project}
            board={activeBoard}
            settings={settings}
            cadConfig={cadConfig}
            activeSheetIndex={activeSheetIndex}
            selectedIds={selectedIds}
            stageElement={stageRef.current}
            areaRect={exportAreaRect}
            onStartAreaSelection={() => {
              setShowExportModal(false);
              handleSetEditingTextId(null);
              handleSetEditingEquationId(null);
              setEditingDimensionId(null);
              handleSetEditingTableCell(null, null);
              setPendingMarkerKind(null);
              setAreaExportMode(true);
            }}
            onClearAreaRect={() => setExportAreaRect(null)}
            onClose={() => setShowExportModal(false)}
          />
        )}

        {showSettingsModal && (
          <SettingsModal
            settings={settings}
            onUpdateSettings={setSettings}
            onClose={() => setShowSettingsModal(false)}
          />
        )}

        {arrayModal.open && (() => {
          const editingMatrixGroup = arrayModal.editingGroupId
            ? ensureGroupsArray(activeBoard.groups).find(
                (g) => g.id === arrayModal.editingGroupId
              ) ?? null
            : null;
          return (
            <div className={arrayPickMode ? 'hidden' : undefined}>
              <ArrayModal
                open={true}
                kind={arrayModal.kind}
                selectedCount={selectedIds.length}
                selectionCenterWorld={selectionCenterWorld}
                cadConfig={cadConfig}
                candidatePaths={candidateArrayPaths}
                editingGroup={editingMatrixGroup}
                pickedCenterWorld={pickedPolarCenterWorld}
                pickedPathId={pickedPathId}
                pickedPathBasePointWorld={pickedPathBasePointWorld}
                initialPathDraft={
                  livePathArrayDraft ??
                  (cadSession.activeCommand === 'array-path' ? cadSession.pathArray : null)
                }
                onChangeKind={(k) => {
                  if (k !== 'path') setLivePathArrayDraft(null);
                  setArrayModal((prev) => ({ ...prev, kind: k }));
                }}
                onRequestPickPolarCenter={() => {
                  matrixInspectorPickGroupIdRef.current = null;
                  setArrayPickMode('polar-center');
                }}
                onRequestPickPathObject={() => {
                  matrixInspectorPickGroupIdRef.current = null;
                  setArrayPickMode('path-object');
                }}
                onRequestDrawPathLine={() => {
                  matrixInspectorPickGroupIdRef.current = null;
                  setArrayPickMode('path-draw-line');
                }}
                onRequestPickPathBasePoint={() => {
                  matrixInspectorPickGroupIdRef.current = null;
                  setArrayPickMode('path-base-point');
                }}
                onRequestSelectObjects={() => {
                  matrixInspectorPickGroupIdRef.current = null;
                  setActiveTool('select');
                  setArrayPickMode('select-objects');
                }}
                onPathDraftChange={setLivePathArrayDraft}
                onLiveUpdateMatrix={(groupId, payload) => {
                  const shouldPush = !matrixModalEditSnapSavedRef.current;
                  const ok = handleUpdateMatrixGroup(
                    groupId,
                    payloadToParametricParams(payload),
                    shouldPush
                  );
                  if (ok && shouldPush) {
                    matrixModalEditSnapSavedRef.current = true;
                  }
                }}
                onUngroupMatrix={handleUngroupMatrixGroup}
                onClose={() => {
                  setArrayPickMode(null);
                  setLivePathArrayDraft(null);
                  matrixModalEditSnapSavedRef.current = false;
                  setArrayModal({ open: false, kind: 'rect', editingGroupId: null });
                }}
                onSubmit={(payload: ArrayModalSubmitPayload) => {
                  if (editingMatrixGroup?.matrix) {
                    const shouldPush = !matrixModalEditSnapSavedRef.current;
                    handleUpdateMatrixGroup(
                      editingMatrixGroup.id,
                      payloadToParametricParams(payload),
                      shouldPush
                    );
                    setArrayPickMode(null);
                    setLivePathArrayDraft(null);
                    matrixModalEditSnapSavedRef.current = false;
                    setArrayModal({ open: false, kind: 'rect', editingGroupId: null });
                    setCadSession((prev) => ({
                      ...prev,
                      statusMessage: 'Matriz paramétrica actualizada',
                    }));
                    return;
                  }

                  const curBoard = activeBoardRef.current;
                  const maxZ = curBoard.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
                  const curGroups = ensureGroupsArray(curBoard.groups);
                  const res = createParametricMatrix(
                    selectedObjects,
                    curBoard.objects,
                    curGroups,
                    payloadToParametricParams(payload),
                    cadConfig,
                    curBoard.activeLayerId,
                    maxZ + 1
                  );

                  if (res.error) {
                    setErrorToast(res.error);
                  } else if (res.createdGroup) {
                    pushHistory(curBoard.objects, curBoard.groups);
                    mutateActiveBoard((b) => ({
                      ...b,
                      objects: recomputeAssociativeDimensions(res.objects, cadConfig),
                      groups: res.groups,
                    }));
                    setSelectedIds(res.selectIds);
                    if (cadSession.activeCommand === 'array-path') {
                      setCadSession({
                        ...INITIAL_CAD_SESSION,
                        statusMessage: `Matriz por camino agrupada (${res.selectIds.length} elemento(s))`,
                      });
                      setActiveTool('select');
                    } else {
                      setCadSession((prev) => ({
                        ...prev,
                        statusMessage: `${res.createdGroup!.name} creada (${res.selectIds.length} elemento(s) editables)`,
                      }));
                    }
                  }
                  setArrayPickMode(null);
                  setLivePathArrayDraft(null);
                  matrixModalEditSnapSavedRef.current = false;
                  setArrayModal({ open: false, kind: 'rect', editingGroupId: null });
                }}
              />
            </div>
          );
        })()}

        {newBoardModal.open && (
          <NewBoardModal
            mode={newBoardModal.mode}
            defaultName={
              newBoardModal.mode === 'project'
                ? 'Nuevo Proyecto'
                : `Tablero ${project.boards.length + 1}`
            }
            defaultBackground={activeBoard.backgroundPattern}
            onConfirm={async (res: NewBoardModalResult) => {
              const rect = stageRef.current?.getBoundingClientRect();
              const boardOpts = {
                sizePreset: res.sizePreset,
                pageOrientation: res.pageOrientation,
                customWidthPx: res.customWidthPx,
                customHeightPx: res.customHeightPx,
                backgroundPattern: res.backgroundPattern,
                viewportWidth: rect?.width ?? 1000,
                viewportHeight: rect?.height ?? 700,
              };

              if (newBoardModal.mode === 'project') {
                await flushProjectPersistence();
                const proj = createNewProject(
                  res.name,
                  newBoardModal.folderId || 'general',
                  'Tablero 1',
                  settings.defaultGridSize,
                  boardOpts
                );
                await saveProject(proj, true);
                setProject(proj);
                setUndoStack([]);
                setRedoStack([]);
                setSelectedIds([]);
                equationEditSnapRef.current = null;
                textEditSnapRef.current = null;
                tableCellEditSnapRef.current = null;
                newlyCreatedObjectIdsRef.current.clear();
                setEditingTextId(null);
                setEditingEquationId(null);
                setEditingDimensionId(null);
                setEditingTableCell(null);
                setPendingMarkerKind(null);
                setAreaExportMode(false);
                setExportAreaRect(null);
                setActiveSheetIndex(0);
                dirtyRef.current = false;
                viewportDirtyRef.current = false;
                clearScheduledAutosave();
                clearScheduledViewportPersist();
                setSaveStatus('saved');
                setLastSavedAt(proj.updatedAt);
              } else {
                const nb = createEmptyBoard(res.name, settings.defaultGridSize, boardOpts);
                setProject((prev) => ({
                  ...prev,
                  activeBoardId: nb.id,
                  boards: [...prev.boards, nb],
                  updatedAt: Date.now(),
                }));
                setSelectedIds([]);
                equationEditSnapRef.current = null;
                textEditSnapRef.current = null;
                tableCellEditSnapRef.current = null;
                newlyCreatedObjectIdsRef.current.clear();
                setEditingTextId(null);
                setEditingEquationId(null);
                setEditingDimensionId(null);
                setEditingTableCell(null);
                setPendingMarkerKind(null);
                setAreaExportMode(false);
                setExportAreaRect(null);
                setUndoStack([]);
                setRedoStack([]);
                setActiveSheetIndex(0);
                markProjectDirty();
              }
              setNewBoardModal({ open: false, mode: 'board' });
            }}
            onClose={() => setNewBoardModal({ open: false, mode: 'board' })}
          />
        )}

        {saveBlockModal.open && (
          <SaveBlockModal
            isOpen={saveBlockModal.open}
            draft={saveBlockModal.draft}
            existingBlocks={customBlocks}
            settings={settings}
            cadConfig={cadConfig}
            onSave={handleSaveCustomBlock}
            onClose={() => setSaveBlockModal({ open: false, draft: null })}
          />
        )}

        {showLayerManagerModal && (
          <LayerManagerModal
            isOpen={showLayerManagerModal}
            boardName={activeBoard.name}
            onClose={() => setShowLayerManagerModal(false)}
            layers={activeBoard.layers}
            layerGroups={activeBoard.layerGroups}
            activeLayerId={activeBoard.activeLayerId}
            isolatedLayerState={activeBoard.isolatedLayerState}
            objects={activeBoard.objects}
            selectedObjectIds={selectedIds}
            defaultInk={activeBoardDefaultInk}
            onLayerSelect={handleLayerSelect}
            onLayerAdd={handleLayerAdd}
            onLayerUpdate={handleLayerUpdate}
            onLayerDelete={handleLayerDelete}
            onDuplicateLayer={handleDuplicateLayer}
            onReorderLayer={handleReorderLayer}
            onMoveLayerToIndex={handleMoveLayerToIndex}
            onBatchLayerUpdate={handleBatchLayerUpdate}
            onBatchLayerDelete={handleBatchLayerDelete}
            onBatchDuplicateLayers={handleBatchDuplicateLayers}
            onIsolateLayer={handleIsolateLayer}
            onRestoreIsolation={handleRestoreIsolation}
            onShowAllLayers={handleShowAllLayers}
            onSetAllLayersLocked={handleSetAllLayersLocked}
            onSelectLayerObjects={handleSelectLayerObjects}
            onAssignObjectsToLayer={handleAssignObjectsToLayer}
            onGroupCreate={handleGroupCreate}
            onGroupUpdate={handleGroupUpdate}
            onGroupDelete={handleGroupDelete}
            onMoveLayersToGroup={handleMoveLayersToGroup}
          />
        )}
      </Suspense>

      {/* Confirmación discreta para eliminar hoja */}
      {deleteSheetConfirm && (
        <div
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-sheet-dialog-title"
          onClick={() => setDeleteSheetConfirm(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl theme-panel border shadow-2xl p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-sheet-dialog-title"
              className="text-sm font-semibold theme-text"
            >
              Eliminar hoja {deleteSheetConfirm.sheetNumber}
            </h3>
            <p className="mt-2 text-xs theme-muted leading-relaxed">
              Se eliminará la hoja {deleteSheetConfirm.sheetNumber} y su contenido. Puedes deshacer con Ctrl+Z.
            </p>
            {deleteSheetConfirm.ownedCount > 0 && (
              <p className="mt-1.5 text-[11px] theme-muted">
                Elementos en esta hoja: {deleteSheetConfirm.ownedCount}
              </p>
            )}
            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteSheetConfirm(null)}
                className="px-3 py-1.5 rounded-lg text-xs border theme-border theme-text hover:bg-slate-500/10"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDeleteSheet}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-600 hover:bg-red-700 text-white"
              >
                Eliminar hoja
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Medidor interno opcional (?perf=1 o localStorage abaco_perf=1; oculto por defecto) */}
      <PerfMonitorHud />
    </div>
  );
}
