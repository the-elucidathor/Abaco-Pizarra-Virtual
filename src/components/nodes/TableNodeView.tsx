import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpDown,
  Clipboard,
  ClipboardCopy,
  Combine,
  Eraser,
  Eye,
  EyeOff,
  GripVertical,
  Maximize2,
  Paintbrush,
  Plus,
  RotateCcw,
  Scissors,
  Split,
  Trash2,
} from 'lucide-react';
import type {
  RichTextParagraph,
  SpellcheckLanguage,
  TableCellData,
  TableCellRangeRef,
  TableNumberFormatKind,
  TableObject,
} from '../../types/whiteboard';
import {
  createParagraphsFromPlainText,
  normalizarContenidoTexto,
  paragraphsToPlainText,
  isMathRun,
  type ResolvedTextRunStyle,
  type SelectionStyleSummary,
} from '../../utils/richText';
import {
  TABLE_MAX_COLS,
  TABLE_MAX_ROWS,
  TABLE_RESIZE_MIN_COL_WIDTH,
  TABLE_RESIZE_MIN_ROW_HEIGHT,
  type TableCellCoord,
  addTableCol,
  addTableRow,
  applyTableAutofill,
  autoFitTableColWidth,
  autoFitTableRowHeight,
  clearTableCellsContent,
  doesRowMatchTableFilters,
  evaluateCellConditionalStyle,
  getTableDefaultRunStyle,
  hideTableCols,
  hideTableRows,
  mergeTableCells,
  normalizarTabla,
  pasteTabularTextIntoTable,
  recalculateAndNormalizeTable,
  recomputeTableOuterSize,
  removeTableCols,
  removeTableRows,
  setTableCellsNumberFormat,
  showTableCols,
  showTableRows,
  sortTableByColumn,
  unmergeTableCells,
  updateTableCellParagraphs,
} from '../../utils/tableUtils';
import {
  colIndexToLetters,
  formatCellRef,
  formatRangeRef,
  isFormulaString,
  parseCellRefToken,
} from '../../utils/tableFormulaEngine';
import {
  type ActiveInlineEquationSession,
  type InlineEquationRequest,
  RichTextEditor,
  type RichTextEditorHandle,
  RichTextViewer,
} from '../RichTextEditor';
import { TableSelectionMiniBar } from '../TableToolbar';

// Error Boundary dedicado por tabla: aísla fallos para mostrar un aviso discreto sin afectar la pizarra
interface TableErrorBoundaryProps {
  objectId: string;
  resetKey: string;
  onRepair: (id: string) => void;
  children: React.ReactNode;
}

interface TableErrorBoundaryState {
  hasError: boolean;
}

export class TableErrorBoundary extends Component<
  TableErrorBoundaryProps,
  TableErrorBoundaryState
> {
  state: TableErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): TableErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Ábaco] Error aislado en tabla:', error, info.componentStack);
  }

  componentDidUpdate(prevProps: TableErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="w-full h-full min-h-[76px] rounded-md border theme-border theme-surface p-3 flex flex-col items-start justify-center gap-2 shadow-sm text-xs"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: '#d97706' }} />
            <span>Error al mostrar esta tabla</span>
          </div>
          <p className="text-[11px] theme-text-muted">
            La tabla contiene datos incompatibles. El resto de la pizarra sigue operativa.
          </p>
          <button
            type="button"
            onClick={() => this.props.onRepair(this.props.objectId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded theme-accent-btn text-[11px] font-medium transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Reparar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface TableNodeViewProps {
  obj: TableObject;
  isSelected: boolean;
  locked: boolean;
  zoom: number;
  isDarkSurface: boolean;
  spellcheckEnabled: boolean;
  defaultSpellcheckLang: SpellcheckLanguage;
  activeEditingCell: TableCellCoord | null;
  activeCellEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  clearSelectionVersion?: number;
  externalSelectedCells?: { tableId: string; cells: TableCellCoord[]; version: number } | null;
  formatPainterActive?: boolean;
  canPasteCells?: boolean;
  resolveDisplayColor: (color: string) => string;
  onSelectObject: () => void;
  onStartDragObject: (e: React.PointerEvent) => void;
  onSetEditingCell: (cell: TableCellCoord | null) => void;
  onSelectedCellsChange?: (tableId: string, cells: TableCellCoord[]) => void;
  onUpdateTable: (nextTable: TableObject, recordHistory: boolean) => void;
  onCommitTableWithSnapshot: (snapshotBefore: TableObject, nextTable: TableObject) => void;
  onDeleteTable?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onCutCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onCopyCells?: (tableId: string, cells: TableCellCoord[]) => void;
  onPasteCells?: (tableId: string, target: TableCellCoord) => void;
  onToggleFormatPainter?: () => void;
  onApplyFormatPainterToCells?: (tableId: string, cells: TableCellCoord[]) => void;
  dockBarBottom?: boolean;
  onRequestEquationEditor?: (req: InlineEquationRequest) => void;
  onActiveInlineEquationChange?: (session: ActiveInlineEquationSession | null) => void;
  onSelectionSummaryChange?: (summary: SelectionStyleSummary) => void;
}

interface TableCellViewProps {
  rIdx: number;
  cIdx: number;
  cell: TableCellData;
  rowH: number;
  colW: number;
  rowSpan: number;
  colSpan: number;
  isHeader: boolean;
  isSelected: boolean;
  isEditingThisCell: boolean;
  isCellInSelection: boolean;
  isCellInAutofillPreview: boolean;
  stickyTop?: number;
  stickyLeft?: number;
  stickyZ?: number;
  stickyBg?: string;
  headerBg: string;
  defaults: ResolvedTextRunStyle;
  condStyle: { backgroundColor?: string; textColor?: string; bold?: boolean } | null;
  activeLang: SpellcheckLanguage;
  spellcheckEnabled: boolean;
  activeCellEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  resolveCellTextColor: (color: string) => string;
  onCellPointerDown: (rIdx: number, cIdx: number, e: React.PointerEvent<HTMLTableCellElement>) => void;
  onCellMouseDown: (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => void;
  onCellPointerEnter: (rIdx: number, cIdx: number) => void;
  onCellDoubleClick: (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => void;
  onCellContextMenu: (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => void;
  onChangeLang: (nextLang: SpellcheckLanguage) => void;
  onChangeCellParagraphs: (
    rIdx: number,
    cIdx: number,
    nextParas: RichTextParagraph[],
    defaults: ResolvedTextRunStyle,
    recordHistory: boolean
  ) => void;
  onCellKeyDown: (
    rIdx: number,
    cIdx: number,
    e: React.KeyboardEvent<HTMLDivElement>,
    info: {
      atStart: boolean;
      atEnd: boolean;
      hasSelection: boolean;
      flush: () => RichTextParagraph[];
    }
  ) => boolean;
  onCellPaste: (rIdx: number, cIdx: number, plain: string, html: string) => boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onFinishEditingCell: () => void;
  onRequestEquationEditor?: (req: InlineEquationRequest) => void;
  onActiveInlineEquationChange?: (session: ActiveInlineEquationSession | null) => void;
  onSelectionSummaryChange?: (summary: SelectionStyleSummary) => void;
}

const TableCellView: React.FC<TableCellViewProps> = React.memo(({
  rIdx,
  cIdx,
  cell,
  rowH,
  colW,
  rowSpan,
  colSpan,
  isHeader,
  isSelected,
  isEditingThisCell,
  isCellInSelection,
  isCellInAutofillPreview,
  stickyTop,
  stickyLeft,
  stickyZ,
  stickyBg,
  headerBg,
  defaults,
  condStyle,
  activeLang,
  spellcheckEnabled,
  activeCellEditorRef,
  resolveCellTextColor,
  onCellPointerDown,
  onCellMouseDown,
  onCellPointerEnter,
  onCellDoubleClick,
  onCellContextMenu,
  onChangeLang,
  onChangeCellParagraphs,
  onCellKeyDown,
  onCellPaste,
  onUndo,
  onRedo,
  onFinishEditingCell,
  onRequestEquationEditor,
  onActiveInlineEquationChange,
  onSelectionSummaryChange,
}) => {
  const safeAlign = cell?.align || 'left';
  const vAlign = cell?.verticalAlign || 'top';
  const listStyle = cell?.listStyle ?? 'none';
  const wrapText = cell?.wrapText !== false;

  const effectiveDefaults = useMemo<ResolvedTextRunStyle>(() => {
    if (!condStyle || (!condStyle.textColor && !condStyle.bold)) return defaults;
    return {
      ...defaults,
      ...(condStyle.textColor ? { color: condStyle.textColor } : {}),
      ...(condStyle.bold ? { bold: true } : {}),
    };
  }, [defaults, condStyle]);

  // Al editar una celda con fórmula evaluada, mostrar la fórmula cruda; si ya está en edición en vivo, conservar los párrafos actuales para mantener índices exactos
  const paragraphs = useMemo(() => {
    const rawParasPlain = paragraphsToPlainText(cell?.paragraphs);
    if (isEditingThisCell && cell?.formula && rawParasPlain.trim() !== cell.formula) {
      const firstRun = cell.paragraphs?.[0]?.runs?.[0];
      const editDefaults: ResolvedTextRunStyle = {
        ...effectiveDefaults,
        fontFamily: firstRun?.fontFamily ?? effectiveDefaults.fontFamily,
        fontSize: firstRun?.fontSize ?? effectiveDefaults.fontSize,
        bold: firstRun?.bold ?? effectiveDefaults.bold,
        italic: firstRun?.italic ?? effectiveDefaults.italic,
        underline: firstRun?.underline ?? effectiveDefaults.underline,
        color: firstRun?.color ?? effectiveDefaults.color,
      };
      return createParagraphsFromPlainText(cell.formula, editDefaults, safeAlign);
    }
    const base = normalizarContenidoTexto(cell?.paragraphs, effectiveDefaults, safeAlign, listStyle);
    if (condStyle && (condStyle.textColor || condStyle.bold) && !isEditingThisCell) {
      return base.map((p) => ({
        ...p,
        runs: p.runs.map((run) => ({
          ...run,
          ...(condStyle.textColor ? { color: condStyle.textColor } : {}),
          ...(condStyle.bold ? { bold: true } : {}),
        })),
      }));
    }
    return base;
  }, [
    isEditingThisCell,
    cell?.formula,
    cell?.paragraphs,
    effectiveDefaults,
    safeAlign,
    listStyle,
    condStyle,
  ]);

  const compactTight = rowH < 28 || colW < 48;
  const compactScale = compactTight
    ? Math.max(0.4, Math.min(1, rowH / 28, colW / 44))
    : 1;

  const cellFill = condStyle?.backgroundColor
    ? condStyle.backgroundColor
    : cell?.backgroundColor
    ? cell.backgroundColor === 'transparent'
      ? 'transparent'
      : cell.backgroundColor
    : isHeader
    ? headerBg
    : stickyTop !== undefined || stickyLeft !== undefined
    ? stickyBg || 'transparent'
    : 'transparent';

  const justifyContent =
    vAlign === 'middle' ? 'center' : vAlign === 'bottom' ? 'flex-end' : 'flex-start';

  const isSticky = stickyTop !== undefined || stickyLeft !== undefined;

  return (
    <td
      rowSpan={rowSpan > 1 ? rowSpan : undefined}
      colSpan={colSpan > 1 ? colSpan : undefined}
      onPointerDown={(e) => onCellPointerDown(rIdx, cIdx, e)}
      onMouseDown={(e) => onCellMouseDown(rIdx, cIdx, e)}
      onPointerEnter={() => onCellPointerEnter(rIdx, cIdx)}
      onDoubleClick={(e) => onCellDoubleClick(rIdx, cIdx, e)}
      onContextMenu={(e) => onCellContextMenu(rIdx, cIdx, e)}
      data-table-cell={`${rIdx}:${cIdx}`}
      title={cell?.evalErrorTooltip || undefined}
      className="relative align-top p-0"
      style={{
        border: 'none',
        padding: 0,
        backgroundColor: cellFill,
        width: colW,
        height: rowH,
        boxSizing: 'border-box',
        ...(isSticky
          ? {
              position: 'sticky',
              top: stickyTop,
              left: stickyLeft,
              zIndex: stickyZ ?? 15,
            }
          : {}),
      }}
    >
      {/* Resaltado de selección de celda con color de acento excluido de exportaciones */}
      {isSelected && isCellInSelection && !isEditingThisCell && (
        <div
          data-export-ignore="true"
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--ui-accent) 16%, transparent)',
          }}
        />
      )}

      {/* Previsualización de rango destino al arrastrar controlador de relleno */}
      {isSelected && isCellInAutofillPreview && !isEditingThisCell && (
        <div
          data-export-ignore="true"
          className="pointer-events-none absolute inset-0 z-10 border border-dashed"
          style={{
            borderColor: 'var(--ui-accent)',
            backgroundColor: 'color-mix(in srgb, var(--ui-accent) 10%, transparent)',
          }}
        />
      )}

      {/* Indicador visual discreto de error de fórmula con tooltip explicativo */}
      {cell?.evalError && !isEditingThisCell && (
        <div
          data-export-ignore="true"
          title={cell.evalErrorTooltip || cell.evalError}
          className="absolute top-0 right-0 w-0 h-0 z-20 pointer-events-auto"
          style={{
            borderLeft: '7px solid transparent',
            borderTop: '7px solid #dc2626',
          }}
        />
      )}

      <div
        className="w-full flex flex-col overflow-hidden"
        style={{
          height: rowH,
          maxHeight: rowH,
          justifyContent,
          whiteSpace: wrapText || isEditingThisCell ? 'normal' : 'nowrap',
        }}
      >
        <div
          data-table-cell-measure="1"
          className="w-full"
          style={!wrapText && !isEditingThisCell ? { overflow: 'hidden', textOverflow: 'ellipsis' } : undefined}
        >
          {isEditingThisCell ? (
            <RichTextEditor
              ref={activeCellEditorRef}
              paragraphs={paragraphs}
              defaults={effectiveDefaults}
              defaultAlign={safeAlign}
              listStyle={listStyle}
              backgroundColor="transparent"
              autoWidth={false}
              compactCell
              lang={activeLang}
              spellcheckEnabled={spellcheckEnabled}
              showToolbar={false}
              showListControls={true}
              showDoneButton={false}
              autoFocus={true}
              placeholderDefaultsToSelectAll={[]}
              resolveColor={resolveCellTextColor}
              onChangeLang={onChangeLang}
              onChangeParagraphs={(nextParas, recordHistory) =>
                onChangeCellParagraphs(rIdx, cIdx, nextParas, effectiveDefaults, recordHistory)
              }
              onTableCellKeyDown={(ev, info) => onCellKeyDown(rIdx, cIdx, ev, info)}
              onTablePaste={(plain, html) => onCellPaste(rIdx, cIdx, plain, html)}
              onUndo={onUndo}
              onRedo={onRedo}
              onFinish={onFinishEditingCell}
              onRequestEquationEditor={onRequestEquationEditor}
              onActiveInlineEquationChange={onActiveInlineEquationChange}
              onSelectionSummaryChange={onSelectionSummaryChange}
            />
          ) : (
            <RichTextViewer
              paragraphs={paragraphs}
              defaults={effectiveDefaults}
              defaultAlign={safeAlign}
              listStyle={listStyle}
              backgroundColor="transparent"
              autoWidth={false}
              compactCell
              compactTight={compactTight}
              compactScale={compactScale}
              resolveColor={resolveCellTextColor}
            />
          )}
        </div>
      </div>
    </td>
  );
});

function buildRectCoords(a: TableCellCoord, b: TableCellCoord, rows: number, cols: number): TableCellCoord[] {
  const minR = Math.max(0, Math.min(a.r, b.r));
  const maxR = Math.min(rows - 1, Math.max(a.r, b.r));
  const minC = Math.max(0, Math.min(a.c, b.c));
  const maxC = Math.min(cols - 1, Math.max(a.c, b.c));
  const list: TableCellCoord[] = [];
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      list.push({ r, c });
    }
  }
  return list;
}

function dedupeCoords(coords: TableCellCoord[], rows: number, cols: number): TableCellCoord[] {
  const seen = new Set<string>();
  const out: TableCellCoord[] = [];
  for (const pt of coords) {
    if (pt.r < 0 || pt.r >= rows || pt.c < 0 || pt.c >= cols) continue;
    const k = `${pt.r}:${pt.c}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ r: pt.r, c: pt.c });
  }
  return out;
}

function borderDashArray(style: 'solid' | 'dashed' | 'dotted', width: number): string | undefined {
  if (style === 'dashed') return `${Math.max(4, width * 4)} ${Math.max(3, width * 2.5)}`;
  if (style === 'dotted') return `${Math.max(1, width)} ${Math.max(2, width * 2)}`;
  return undefined;
}

const FORMULA_REF_HIGHLIGHT_COLORS = [
  '#2563eb',
  '#16a34a',
  '#9333ea',
  '#ea580c',
  '#0891b2',
  '#db2777',
];

interface FormulaHighlightBox {
  key: string;
  r1: number;
  c1: number;
  r2: number;
  c2: number;
  color: string;
}

function extractFormulaHighlightRanges(
  formulaText: string,
  maxRows: number,
  maxCols: number
): FormulaHighlightBox[] {
  if (!isFormulaString(formulaText)) return [];
  const sanitized = formulaText.replace(/"(?:\\.|[^"\\])*"/g, (m) => ' '.repeat(m.length));
  const rx = /(\$?[A-Za-z]{1,3}\$?\d+)(?:\s*:\s*(\$?[A-Za-z]{1,3}\$?\d+))?/g;
  const seen = new Set<string>();
  const out: FormulaHighlightBox[] = [];
  let match: RegExpExecArray | null;
  while ((match = rx.exec(sanitized)) !== null) {
    const prevCh = match.index > 0 ? sanitized[match.index - 1] : '';
    const nextCh = sanitized[match.index + match[0].length] ?? '';
    if (/[A-Za-z0-9_$]/.test(prevCh) || nextCh === '(') continue;
    const startRef = parseCellRefToken(match[1]);
    if (!startRef) continue;
    const endRef = match[2] ? parseCellRefToken(match[2]) : startRef;
    if (!endRef) continue;
    const r1 = Math.min(startRef.r, endRef.r);
    const r2 = Math.max(startRef.r, endRef.r);
    const c1 = Math.min(startRef.c, endRef.c);
    const c2 = Math.max(startRef.c, endRef.c);
    if (r1 < 0 || c1 < 0 || r2 >= maxRows || c2 >= maxCols) continue;
    const key = `${r1}:${c1}:${r2}:${c2}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      r1,
      c1,
      r2,
      c2,
      color: FORMULA_REF_HIGHLIGHT_COLORS[out.length % FORMULA_REF_HIGHLIGHT_COLORS.length],
    });
  }
  return out;
}

const FORMULA_PICK_BEFORE_OPERATOR_RE = /[=+\-*/^(,;:<>&%]\s*$/;

type TableContextMenuState =
  | { kind: 'cell'; x: number; y: number; r: number; c: number }
  | { kind: 'col'; x: number; y: number; colIdx: number }
  | { kind: 'row'; x: number; y: number; rowIdx: number };

export const TableNodeView: React.FC<TableNodeViewProps> = React.memo(({
  obj,
  isSelected,
  locked,
  zoom,
  isDarkSurface,
  spellcheckEnabled,
  defaultSpellcheckLang,
  activeEditingCell,
  activeCellEditorRef,
  clearSelectionVersion = 0,
  externalSelectedCells = null,
  formatPainterActive = false,
  canPasteCells = false,
  resolveDisplayColor,
  onSelectObject,
  onStartDragObject,
  onSetEditingCell,
  onSelectedCellsChange,
  onUpdateTable,
  onCommitTableWithSnapshot,
  onUndo,
  onRedo,
  onCutCells,
  onCopyCells,
  onPasteCells,
  onToggleFormatPainter,
  onApplyFormatPainterToCells,
  onRequestEquationEditor,
  onActiveInlineEquationChange,
  onSelectionSummaryChange,
}) => {
  const table = useMemo(() => normalizarTabla(obj), [obj]);

  const [selectedCoords, setSelectedCoords] = useState<TableCellCoord[]>([]);
  const [anchorCell, setAnchorCell] = useState<TableCellCoord | null>(null);
  const [isSelectingRange, setIsSelectingRange] = useState(false);

  const [hoveredDivider, setHoveredDivider] = useState<{ kind: 'col' | 'row'; index: number } | null>(null);
  const [activeDivider, setActiveDivider] = useState<{ kind: 'col' | 'row'; index: number } | null>(null);
  const [autofillTargetRect, setAutofillTargetRect] = useState<TableCellRangeRef | null>(null);
  const [contextMenu, setContextMenu] = useState<TableContextMenuState | null>(null);
  const [liveEditingFormulaText, setLiveEditingFormulaText] = useState<string>('');
  const [isFormulaPickingRange, setIsFormulaPickingRange] = useState(false);
  const [formulaPickPreviewRect, setFormulaPickPreviewRect] = useState<TableCellRangeRef | null>(null);

  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fallbackCellEditorRef = useRef<RichTextEditorHandle | null>(null);
  const resolvedCellEditorRef = activeCellEditorRef ?? fallbackCellEditorRef;
  const resolvedCellEditorRefHolder = useRef(resolvedCellEditorRef);
  resolvedCellEditorRefHolder.current = resolvedCellEditorRef;

  const tableRef = useRef<TableObject>(table);
  tableRef.current = table;
  const activeEditingCellRef = useRef(activeEditingCell);
  activeEditingCellRef.current = activeEditingCell;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const isSelectedRef = useRef(isSelected);
  isSelectedRef.current = isSelected;
  const anchorCellRef = useRef(anchorCell);
  anchorCellRef.current = anchorCell;
  const selectedCoordsRef = useRef(selectedCoords);
  selectedCoordsRef.current = selectedCoords;
  const isSelectingRangeRef = useRef(isSelectingRange);
  isSelectingRangeRef.current = isSelectingRange;
  const dragBaseCoordsRef = useRef<TableCellCoord[]>([]);
  const dividerRafRef = useRef<number | null>(null);
  const formatPainterActiveRef = useRef(formatPainterActive);
  formatPainterActiveRef.current = formatPainterActive;

  const formulaPickSpanRef = useRef<{ start: number; end: number } | null>(null);
  const formulaPickAnchorRef = useRef<TableCellCoord | null>(null);
  const isFormulaPickingRef = useRef(false);
  isFormulaPickingRef.current = isFormulaPickingRange;
  const lastFormulaPickRangeTextRef = useRef('');
  const isProgrammaticFormulaPickRef = useRef(false);
  const suppressBlurMouseDownRef = useRef(false);

  const onSelectObjectRef = useRef(onSelectObject);
  onSelectObjectRef.current = onSelectObject;
  const onSetEditingCellRef = useRef(onSetEditingCell);
  onSetEditingCellRef.current = onSetEditingCell;
  const onUpdateTableRef = useRef(onUpdateTable);
  onUpdateTableRef.current = onUpdateTable;
  const onSelectedCellsChangeRef = useRef(onSelectedCellsChange);
  onSelectedCellsChangeRef.current = onSelectedCellsChange;
  const onApplyFormatPainterRef = useRef(onApplyFormatPainterToCells);
  onApplyFormatPainterRef.current = onApplyFormatPainterToCells;

  const activeResizeCleanupRef = useRef<(() => void) | null>(null);
  const activeAutofillCleanupRef = useRef<(() => void) | null>(null);

  // Al salir de edición de una celda con fórmula sin recálculo previo, recalcular toda la tabla
  const prevEditingCellRef = useRef<TableCellCoord | null>(activeEditingCell);
  useEffect(() => {
    const prev = prevEditingCellRef.current;
    prevEditingCellRef.current = activeEditingCell;
    if (prev && (!activeEditingCell || activeEditingCell.r !== prev.r || activeEditingCell.c !== prev.c)) {
      const cur = tableRef.current;
      const prevCell = cur.cells[prev.r]?.[prev.c];
      if (prevCell && (prevCell.formula || cur.cells.some((row) => row.some((c) => Boolean(c.formula))))) {
        const recalculated = recalculateAndNormalizeTable(cur);
        if (recalculated !== cur) {
          onUpdateTableRef.current(recalculated, false);
        }
      }
    }
  }, [activeEditingCell]);

  // Limpia selección interna, divisores, autofill y menús al deseleccionar o bloquear la tabla
  useEffect(() => {
    if (!isSelected || locked) {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
      activeAutofillCleanupRef.current?.();
      activeAutofillCleanupRef.current = null;
      setSelectedCoords([]);
      setAnchorCell(null);
      setIsSelectingRange(false);
      setHoveredDivider(null);
      setActiveDivider(null);
      setAutofillTargetRect(null);
      setContextMenu(null);
      setLiveEditingFormulaText('');
      setIsFormulaPickingRange(false);
      setFormulaPickPreviewRect(null);
      formulaPickSpanRef.current = null;
      formulaPickAnchorRef.current = null;
      isFormulaPickingRef.current = false;
      lastFormulaPickRangeTextRef.current = '';
      suppressBlurMouseDownRef.current = false;
    }
  }, [isSelected, locked]);

  useEffect(() => {
    return () => {
      activeResizeCleanupRef.current?.();
      activeResizeCleanupRef.current = null;
      activeAutofillCleanupRef.current?.();
      activeAutofillCleanupRef.current = null;
    };
  }, []);

  // Sincroniza selección solicitada desde la barra superior (Buscar/Reemplazar, Pegar, Duplicar rango)
  const lastExtVerRef = useRef(0);
  useEffect(() => {
    if (
      externalSelectedCells &&
      externalSelectedCells.tableId === table.id &&
      externalSelectedCells.version !== lastExtVerRef.current
    ) {
      lastExtVerRef.current = externalSelectedCells.version;
      const valid = dedupeCoords(externalSelectedCells.cells, table.rows, table.cols);
      setSelectedCoords(valid);
      setAnchorCell(valid[0] ?? null);
    }
  }, [externalSelectedCells, table.id, table.rows, table.cols]);

  useEffect(() => {
    if (clearSelectionVersion > 0) {
      setSelectedCoords([]);
      setAnchorCell(null);
      setIsSelectingRange(false);
    }
  }, [clearSelectionVersion]);

  useEffect(() => {
    setSelectedCoords((prev) => {
      const next = dedupeCoords(prev, table.rows, table.cols);
      return next.length === prev.length ? prev : next;
    });
    if (anchorCell && (anchorCell.r >= table.rows || anchorCell.c >= table.cols)) {
      setAnchorCell(null);
    }
  }, [table.rows, table.cols, anchorCell]);

  useEffect(() => {
    formulaPickSpanRef.current = null;
    formulaPickAnchorRef.current = null;
    isFormulaPickingRef.current = false;
    lastFormulaPickRangeTextRef.current = '';
    suppressBlurMouseDownRef.current = false;
    setIsFormulaPickingRange(false);
    setFormulaPickPreviewRect(null);
    if (activeEditingCell) {
      const cur = tableRef.current;
      const cell = cur.cells[activeEditingCell.r]?.[activeEditingCell.c];
      const initialText = cell?.formula || paragraphsToPlainText(cell?.paragraphs || []);
      setLiveEditingFormulaText(initialText);
      setAnchorCell(activeEditingCell);
      setSelectedCoords([activeEditingCell]);
    } else {
      setLiveEditingFormulaText('');
    }
  }, [activeEditingCell]);

  // Finaliza selección por arrastre de referencias de fórmula al soltar el botón o perder foco
  useEffect(() => {
    if (!isFormulaPickingRange) return;
    const finishPick = () => {
      isFormulaPickingRef.current = false;
      setIsFormulaPickingRange(false);
      setFormulaPickPreviewRect(null);
      requestAnimationFrame(() => {
        resolvedCellEditorRefHolder.current.current?.focus();
      });
    };
    const onVis = () => {
      if (document.hidden) finishPick();
    };
    window.addEventListener('pointerup', finishPick);
    window.addEventListener('pointercancel', finishPick);
    window.addEventListener('blur', finishPick);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pointerup', finishPick);
      window.removeEventListener('pointercancel', finishPick);
      window.removeEventListener('blur', finishPick);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isFormulaPickingRange]);

  // Finaliza selección por arrastre de celdas al soltar el botón, perder foco o cambiar visibilidad
  useEffect(() => {
    if (!isSelectingRange) return;
    const onUp = () => {
      setIsSelectingRange(false);
      dragBaseCoordsRef.current = [];
      if (formatPainterActiveRef.current && selectedCoordsRef.current.length > 0) {
        onApplyFormatPainterRef.current?.(tableRef.current.id, selectedCoordsRef.current);
      }
    };
    const onVis = () => {
      if (document.hidden) onUp();
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onUp);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onUp);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isSelectingRange]);

  // Cerrar menú contextual al hacer clic fuera o pulsar Esc
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') close();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [contextMenu]);

  const effectiveSelectedCells: TableCellCoord[] = useMemo(() => {
    if (activeEditingCell) return [activeEditingCell];
    return selectedCoords;
  }, [activeEditingCell, selectedCoords]);

  useEffect(() => {
    onSelectedCellsChangeRef.current?.(table.id, isSelected ? effectiveSelectedCells : []);
  }, [table.id, isSelected, effectiveSelectedCells]);

  // Filas y columnas visibles (descartando ocultas y filtradas)
  const hiddenColSet = useMemo(() => new Set(table.hiddenCols || []), [table.hiddenCols]);
  const hiddenRowSet = useMemo(() => new Set(table.hiddenRows || []), [table.hiddenRows]);

  const visibleColIndices = useMemo(() => {
    const out: number[] = [];
    for (let c = 0; c < table.cols; c++) {
      if (!hiddenColSet.has(c)) out.push(c);
    }
    return out.length > 0 ? out : [0];
  }, [table.cols, hiddenColSet]);

  const visibleRowIndices = useMemo(() => {
    const out: number[] = [];
    for (let r = 0; r < table.rows; r++) {
      if (hiddenRowSet.has(r)) continue;
      if (!doesRowMatchTableFilters(table, r)) continue;
      out.push(r);
    }
    return out.length > 0 ? out : [0];
  }, [table, hiddenRowSet]);

  const visibleColPosMap = useMemo(() => {
    const m = new Map<number, number>();
    visibleColIndices.forEach((cIdx, visIdx) => m.set(cIdx, visIdx));
    return m;
  }, [visibleColIndices]);

  const visibleRowPosMap = useMemo(() => {
    const m = new Map<number, number>();
    visibleRowIndices.forEach((rIdx, visIdx) => m.set(rIdx, visIdx));
    return m;
  }, [visibleRowIndices]);

  // Coordenadas acumuladas exactas sobre filas y columnas visibles
  const { visibleColOffsets, visibleRowOffsets, visibleWidth, visibleHeight } = useMemo(() => {
    const cOff: number[] = [0];
    let accX = 0;
    for (const c of visibleColIndices) {
      accX += table.colWidths[c] ?? TABLE_RESIZE_MIN_COL_WIDTH;
      cOff.push(accX);
    }
    const rOff: number[] = [0];
    let accY = 0;
    for (const r of visibleRowIndices) {
      accY += table.rowHeights[r] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
      rOff.push(accY);
    }
    return {
      visibleColOffsets: cOff,
      visibleRowOffsets: rOff,
      visibleWidth: accX,
      visibleHeight: accY,
    };
  }, [visibleColIndices, visibleRowIndices, table.colWidths, table.rowHeights]);

  // Auto-expande fila si su contenido crece
  const syncMeasuredRowHeights = useCallback(
    (targetRowIdx?: number) => {
      if (locked) return;
      const cur = tableRef.current;
      let changed = false;
      const nextHeights = cur.rowHeights.map((storedH, rIdx) => {
        if (targetRowIdx !== undefined && rIdx !== targetRowIdx) return storedH;
        const tr = rowRefs.current[rIdx];
        if (!tr) return storedH;
        const rowCells = cur.cells[rIdx] || [];
        const hasContent = rowCells.some((c) => {
          if (c?.content?.trim()) return true;
          return (c?.paragraphs || []).some(
            (p) =>
              paragraphsToPlainText([p]).trim().length > 0 ||
              (p.runs || []).some((run) => isMathRun(run))
          );
        });
        if (!hasContent) return storedH;
        let maxMeasured = 0;
        tr.querySelectorAll('[data-table-cell-measure="1"]').forEach((node) => {
          if (node instanceof HTMLElement) {
            maxMeasured = Math.max(maxMeasured, Math.ceil(node.scrollHeight));
          }
        });
        if (maxMeasured > storedH + 1 && storedH >= TABLE_RESIZE_MIN_ROW_HEIGHT) {
          changed = true;
          return maxMeasured;
        }
        return storedH;
      });
      if (changed) {
        onUpdateTable(
          recomputeTableOuterSize({
            ...cur,
            rowHeights: nextHeights,
          }),
          false
        );
      }
    },
    [locked, onUpdateTable]
  );

  useEffect(() => {
    if (locked) return;
    if (activeEditingCell) {
      const raf = requestAnimationFrame(() => syncMeasuredRowHeights(activeEditingCell.r));
      return () => cancelAnimationFrame(raf);
    }
    const raf = requestAnimationFrame(() => syncMeasuredRowHeights());
    return () => cancelAnimationFrame(raf);
  }, [
    locked,
    activeEditingCell,
    table.cells,
    table.colWidths,
    table.fontSize,
    table.fontFamily,
    table.hasHeaderRow,
    syncMeasuredRowHeights,
  ]);

  const selectedCellSet = useMemo(
    () => new Set(effectiveSelectedCells.map((pt) => `${pt.r}:${pt.c}`)),
    [effectiveSelectedCells]
  );

  const selectedRowSet = useMemo(
    () => new Set(effectiveSelectedCells.map((pt) => pt.r)),
    [effectiveSelectedCells]
  );

  const selectedColSet = useMemo(
    () => new Set(effectiveSelectedCells.map((pt) => pt.c)),
    [effectiveSelectedCells]
  );

  const primaryCell: TableCellCoord | null =
    activeEditingCell || anchorCell || effectiveSelectedCells[0] || null;
  const activeLang: SpellcheckLanguage = table.lang ?? defaultSpellcheckLang;

  const headerDefaults = useMemo(
    () => getTableDefaultRunStyle(table, true),
    [table.fontFamily, table.fontSize, table.color]
  );
  const bodyDefaults = useMemo(
    () => getTableDefaultRunStyle(table, false),
    [table.fontFamily, table.fontSize, table.color]
  );

  const tableBg = isDarkSurface
    ? 'rgba(15, 23, 42, 0.88)'
    : 'rgba(255, 255, 255, 0.96)';
  const headerBg =
    table.headerFillColor ||
    (isDarkSurface ? 'rgba(37, 99, 235, 0.24)' : 'rgba(226, 232, 240, 0.86)');
  const borderColor =
    table.borderColor ||
    (isDarkSurface ? 'rgba(203, 213, 225, 0.34)' : 'rgba(15, 23, 42, 0.28)');

  const resolveCellTextColor = useCallback(
    (c: string) => resolveDisplayColor(c),
    [resolveDisplayColor]
  );

  const measureRowMinContentHeight = useCallback((rowIdx: number, cur: TableObject): number => {
    const tr = rowRefs.current[rowIdx];
    const rowCells = cur.cells[rowIdx] || [];
    const hasNonEmpty = rowCells.some((c) => {
      if (c?.content?.trim()) return true;
      return (c?.paragraphs || []).some(
        (p) =>
          paragraphsToPlainText([p]).trim().length > 0 ||
          (p.runs || []).some((run) => isMathRun(run))
      );
    });
    if (!hasNonEmpty || !tr) return TABLE_RESIZE_MIN_ROW_HEIGHT;
    let maxH = TABLE_RESIZE_MIN_ROW_HEIGHT;
    tr.querySelectorAll('[data-table-cell-measure="1"]').forEach((node) => {
      if (node instanceof HTMLElement) {
        maxH = Math.max(maxH, Math.ceil(node.scrollHeight));
      }
    });
    return maxH;
  }, []);

  // Redimensionar columna desde divisor
  const startColResize = (e: React.PointerEvent, colIdx: number) => {
    if (locked || e.button !== 0) return;
    activeResizeCleanupRef.current?.();
    e.preventDefault();
    e.stopPropagation();
    onSelectObject();
    const startX = e.clientX;
    const snapshot = normalizarTabla(tableRef.current);
    const initialW = snapshot.colWidths[colIdx] ?? 120;
    setActiveDivider({ kind: 'col', index: colIdx });

    let pendingWidth: number | null = null;
    const flushMove = () => {
      dividerRafRef.current = null;
      if (pendingWidth === null) return;
      const nextColWidths = [...snapshot.colWidths];
      nextColWidths[colIdx] = pendingWidth;
      pendingWidth = null;
      onUpdateTableRef.current(
        recomputeTableOuterSize({
          ...tableRef.current,
          colWidths: nextColWidths,
        }),
        false
      );
    };

    const onMove = (ev: PointerEvent) => {
      const dxWorld = (ev.clientX - startX) / Math.max(0.15, zoom);
      pendingWidth = Math.max(TABLE_RESIZE_MIN_COL_WIDTH, Math.round(initialW + dxWorld));
      if (dividerRafRef.current === null) {
        dividerRafRef.current = requestAnimationFrame(flushMove);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      document.removeEventListener('visibilitychange', onVis);
      if (dividerRafRef.current !== null) {
        cancelAnimationFrame(dividerRafRef.current);
        dividerRafRef.current = null;
      }
      if (activeResizeCleanupRef.current === cleanup) {
        activeResizeCleanupRef.current = null;
      }
      setActiveDivider(null);
      setHoveredDivider(null);
    };

    const onUp = () => {
      if (pendingWidth !== null) flushMove();
      cleanup();
      onCommitTableWithSnapshot(snapshot, normalizarTabla(tableRef.current));
    };

    const onCancel = () => {
      cleanup();
      onUpdateTableRef.current(snapshot, false);
    };

    const onVis = () => {
      if (document.hidden) onCancel();
    };

    activeResizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    document.addEventListener('visibilitychange', onVis);
  };

  // Redimensionar fila desde divisor
  const startRowResize = (e: React.PointerEvent, rowIdx: number) => {
    if (locked || e.button !== 0) return;
    activeResizeCleanupRef.current?.();
    e.preventDefault();
    e.stopPropagation();
    onSelectObject();
    const startY = e.clientY;
    const snapshot = normalizarTabla(tableRef.current);
    const initialH = snapshot.rowHeights[rowIdx] ?? 40;
    const minContentH = measureRowMinContentHeight(rowIdx, snapshot);
    setActiveDivider({ kind: 'row', index: rowIdx });

    let pendingHeight: number | null = null;
    const flushMove = () => {
      dividerRafRef.current = null;
      if (pendingHeight === null) return;
      const nextRowHeights = [...snapshot.rowHeights];
      nextRowHeights[rowIdx] = pendingHeight;
      pendingHeight = null;
      onUpdateTableRef.current(
        recomputeTableOuterSize({
          ...tableRef.current,
          rowHeights: nextRowHeights,
        }),
        false
      );
    };

    const onMove = (ev: PointerEvent) => {
      const dyWorld = (ev.clientY - startY) / Math.max(0.15, zoom);
      pendingHeight = Math.max(minContentH, Math.round(initialH + dyWorld));
      if (dividerRafRef.current === null) {
        dividerRafRef.current = requestAnimationFrame(flushMove);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      document.removeEventListener('visibilitychange', onVis);
      if (dividerRafRef.current !== null) {
        cancelAnimationFrame(dividerRafRef.current);
        dividerRafRef.current = null;
      }
      if (activeResizeCleanupRef.current === cleanup) {
        activeResizeCleanupRef.current = null;
      }
      setActiveDivider(null);
      setHoveredDivider(null);
    };

    const onUp = () => {
      if (pendingHeight !== null) flushMove();
      cleanup();
      onCommitTableWithSnapshot(snapshot, normalizarTabla(tableRef.current));
    };

    const onCancel = () => {
      cleanup();
      onUpdateTableRef.current(snapshot, false);
    };

    const onVis = () => {
      if (document.hidden) onCancel();
    };

    activeResizeCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    document.addEventListener('visibilitychange', onVis);
  };

  // Mueve el editor a otra celda (resuelve celdas fusionadas al ancla)
  const focusCellEditor = (r: number, c: number) => {
    const cur = tableRef.current;
    const clampedR = Math.max(0, Math.min(cur.rows - 1, r));
    const clampedC = Math.max(0, Math.min(cur.cols - 1, c));
    const cell = cur.cells[clampedR]?.[clampedC];
    const target = cell?.mergedInto ? cell.mergedInto : { r: clampedR, c: clampedC };
    setAnchorCell(target);
    setSelectedCoords([target]);
    onSetEditingCell(target);
  };

  // Determina si al hacer clic en otra celda o cabecera se debe insertar/reemplazar una referencia de fórmula
  const resolveFormulaPickTarget = useCallback(():
    | { mode: 'replace'; replaceRange: { start: number; end: number } }
    | { mode: 'insert'; replaceRange: { start: number; end: number } }
    | null => {
    if (lockedRef.current || !isSelectedRef.current) return null;
    if (!activeEditingCellRef.current) return null;
    const editor = resolvedCellEditorRefHolder.current.current;
    if (!editor) return null;
    const plain = editor.getPlainText();
    if (!isFormulaString(plain)) return null;
    const sel = editor.getSelectionRange();
    const start = Math.max(0, Math.min(plain.length, Math.min(sel.start, sel.end)));
    const end = Math.max(start, Math.min(plain.length, Math.max(sel.start, sel.end)));

    const prevSpan = formulaPickSpanRef.current;
    if (
      prevSpan &&
      prevSpan.end <= plain.length &&
      ((start === prevSpan.end && end === prevSpan.end) ||
        (start === prevSpan.start && end === prevSpan.end))
    ) {
      return { mode: 'replace', replaceRange: { ...prevSpan } };
    }

    const beforeCaret = plain.slice(0, start);
    if (FORMULA_PICK_BEFORE_OPERATOR_RE.test(beforeCaret)) {
      return { mode: 'insert', replaceRange: { start, end } };
    }

    return null;
  }, []);

  const applyFormulaPickText = useCallback(
    (
      refText: string,
      replaceRange: { start: number; end: number },
      previewRect: TableCellRangeRef | null
    ) => {
      const editor = resolvedCellEditorRefHolder.current.current;
      if (!editor) return;
      isProgrammaticFormulaPickRef.current = true;
      try {
        const nextSpan = editor.insertTextAt(refText, {
          replaceRange,
          restoreFocus: true,
        });
        formulaPickSpanRef.current = nextSpan;
        lastFormulaPickRangeTextRef.current = refText;
        setFormulaPickPreviewRect(previewRect);
      } finally {
        isProgrammaticFormulaPickRef.current = false;
      }
    },
    []
  );

  // Teclas dentro del editor de celda: defiere evaluación mientras escribe y recalcula al confirmar con Enter/Tab
  const handleCellKeyDown = useCallback((
    r: number,
    c: number,
    e: React.KeyboardEvent<HTMLDivElement>,
    info: {
      atStart: boolean;
      atEnd: boolean;
      hasSelection: boolean;
      flush: () => RichTextParagraph[];
    }
  ): boolean => {
    const curTable = tableRef.current;
    const isModifierOnly =
      e.key === 'Shift' || e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt';
    if (!isModifierOnly) {
      formulaPickSpanRef.current = null;
      if (!e.shiftKey) {
        formulaPickAnchorRef.current = null;
      }
    }

    const editorPlain = resolvedCellEditorRefHolder.current.current?.getPlainText() ?? '';
    const isEditingFormula = isFormulaString(editorPlain);

    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const flushed = info.flush();
      const cellDefaults = getTableDefaultRunStyle(
        curTable,
        curTable.hasHeaderRow && r === 0
      );
      let updated = updateTableCellParagraphs(curTable, r, c, flushed, cellDefaults);

      if (e.shiftKey) {
        if (c > 0) {
          onUpdateTableRef.current(updated, false);
          focusCellEditor(r, c - 1);
        } else if (r > 0) {
          onUpdateTableRef.current(updated, false);
          focusCellEditor(r - 1, updated.cols - 1);
        }
        return true;
      }

      if (c + 1 < updated.cols) {
        onUpdateTableRef.current(updated, false);
        focusCellEditor(r, c + 1);
      } else if (r + 1 < updated.rows) {
        onUpdateTableRef.current(updated, false);
        focusCellEditor(r + 1, 0);
      } else if (updated.rows < TABLE_MAX_ROWS) {
        updated = addTableRow(updated);
        onUpdateTableRef.current(updated, false);
        focusCellEditor(updated.rows - 1, 0);
      }
      return true;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      e.stopPropagation();
      const flushed = info.flush();
      const cellDefaults = getTableDefaultRunStyle(
        curTable,
        curTable.hasHeaderRow && r === 0
      );
      const updated = updateTableCellParagraphs(curTable, r, c, flushed, cellDefaults);
      onUpdateTableRef.current(updated, false);
      if (r + 1 < updated.rows) {
        focusCellEditor(r + 1, c);
      } else {
        onSetEditingCellRef.current(null);
      }
      return true;
    }

    // Al editar una fórmula ('='), las flechas permanecen dentro del texto de la fórmula para mover el cursor sin salir de la celda
    if (!isEditingFormula) {
      if (e.key === 'ArrowLeft' && info.atStart && !info.hasSelection) {
        if (c > 0 || r > 0) {
          e.preventDefault();
          e.stopPropagation();
          info.flush();
          if (c > 0) focusCellEditor(r, c - 1);
          else focusCellEditor(r - 1, curTable.cols - 1);
          return true;
        }
      }

      if (e.key === 'ArrowRight' && info.atEnd && !info.hasSelection) {
        if (c + 1 < curTable.cols || r + 1 < curTable.rows) {
          e.preventDefault();
          e.stopPropagation();
          info.flush();
          if (c + 1 < curTable.cols) focusCellEditor(r, c + 1);
          else focusCellEditor(r + 1, 0);
          return true;
        }
      }

      if (e.key === 'ArrowUp' && info.atStart && !info.hasSelection && r > 0) {
        e.preventDefault();
        e.stopPropagation();
        info.flush();
        focusCellEditor(r - 1, c);
        return true;
      }

      if (e.key === 'ArrowDown' && info.atEnd && !info.hasSelection && r + 1 < curTable.rows) {
        e.preventDefault();
        e.stopPropagation();
        info.flush();
        focusCellEditor(r + 1, c);
        return true;
      }
    }

    return false;
  }, []);

  const handleCellMouseDown = useCallback(
    (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => {
      if (e.button !== 0 || lockedRef.current || !isSelectedRef.current) return;
      const curEdit = activeEditingCellRef.current;
      if (!curEdit) return;
      const curTable = tableRef.current;
      const target = curTable.cells[rIdx]?.[cIdx]?.mergedInto ?? { r: rIdx, c: cIdx };
      if (target.r === curEdit.r && target.c === curEdit.c) return;
      if (suppressBlurMouseDownRef.current || resolveFormulaPickTarget() !== null) {
        suppressBlurMouseDownRef.current = false;
        e.preventDefault();
        e.stopPropagation();
      }
    },
    [resolveFormulaPickTarget]
  );

  const handleCellPointerDown = useCallback(
    (rIdx: number, cIdx: number, e: React.PointerEvent<HTMLTableCellElement>) => {
      if (e.button === 1) return;
      if (lockedRef.current) return;
      if (!isSelectedRef.current) return;
      const curEdit = activeEditingCellRef.current;
      const curTable = tableRef.current;
      const target = curTable.cells[rIdx]?.[cIdx]?.mergedInto ?? { r: rIdx, c: cIdx };

      if (curEdit && curEdit.r === target.r && curEdit.c === target.c) {
        formulaPickSpanRef.current = null;
        formulaPickAnchorRef.current = null;
        e.stopPropagation();
        return;
      }

      e.stopPropagation();
      setContextMenu(null);

      // En modo edición de fórmula después de '=' u operador, seleccionar otra celda inserta su referencia (ej. A1 o A1:B3) sin cerrar el editor
      if (e.button === 0 && curEdit) {
        const pick = resolveFormulaPickTarget();
        if (pick) {
          suppressBlurMouseDownRef.current = true;
          requestAnimationFrame(() => {
            suppressBlurMouseDownRef.current = false;
          });
          e.preventDefault();
          const useRangeAnchor =
            e.shiftKey && pick.mode === 'replace' && formulaPickAnchorRef.current;
          const anchor = useRangeAnchor ? formulaPickAnchorRef.current! : target;
          if (!useRangeAnchor) {
            formulaPickAnchorRef.current = target;
          }
          const refText = useRangeAnchor
            ? formatRangeRef(anchor.r, anchor.c, target.r, target.c)
            : formatCellRef(target.r, target.c);
          const previewRect: TableCellRangeRef = {
            r1: Math.min(anchor.r, target.r),
            c1: Math.min(anchor.c, target.c),
            r2: Math.max(anchor.r, target.r),
            c2: Math.max(anchor.c, target.c),
          };
          applyFormulaPickText(refText, pick.replaceRange, previewRect);
          isFormulaPickingRef.current = true;
          setIsFormulaPickingRange(true);
          return;
        }
      }

      if (e.button === 2) {
        const alreadyIn = selectedCoordsRef.current.some((pt) => pt.r === rIdx && pt.c === cIdx);
        if (!alreadyIn) {
          const coord: TableCellCoord = { r: rIdx, c: cIdx };
          setAnchorCell(coord);
          setSelectedCoords([coord]);
        }
        return;
      }
      if (e.button !== 0) return;
      const coord: TableCellCoord = { r: rIdx, c: cIdx };
      const isCtrlToggle = e.ctrlKey || e.metaKey;

      onSetEditingCellRef.current(null);

      if (e.shiftKey && anchorCellRef.current) {
        const rect = buildRectCoords(anchorCellRef.current, coord, curTable.rows, curTable.cols);
        const nextSel = isCtrlToggle
          ? dedupeCoords([...selectedCoordsRef.current, ...rect], curTable.rows, curTable.cols)
          : rect;
        setSelectedCoords(nextSel);
        setIsSelectingRange(false);
        if (formatPainterActiveRef.current) {
          onApplyFormatPainterRef.current?.(curTable.id, nextSel);
        }
        return;
      }

      if (isCtrlToggle) {
        const exists = selectedCoordsRef.current.some((pt) => pt.r === rIdx && pt.c === cIdx);
        const nextList = exists
          ? selectedCoordsRef.current.filter((pt) => !(pt.r === rIdx && pt.c === cIdx))
          : [...selectedCoordsRef.current, coord];
        setSelectedCoords(nextList);
        setAnchorCell(coord);
        dragBaseCoordsRef.current = nextList;
        setIsSelectingRange(false);
        return;
      }

      setAnchorCell(coord);
      setSelectedCoords([coord]);
      dragBaseCoordsRef.current = [];
      setIsSelectingRange(true);
    },
    [applyFormulaPickText, resolveFormulaPickTarget]
  );

  const handleCellPointerEnter = useCallback(
    (rIdx: number, cIdx: number) => {
      if (
        isFormulaPickingRef.current &&
        !lockedRef.current &&
        activeEditingCellRef.current &&
        formulaPickAnchorRef.current &&
        formulaPickSpanRef.current
      ) {
        const curTable = tableRef.current;
        const curEdit = activeEditingCellRef.current;
        const target = curTable.cells[rIdx]?.[cIdx]?.mergedInto ?? { r: rIdx, c: cIdx };
        if (target.r === curEdit.r && target.c === curEdit.c) return;
        const anchor = formulaPickAnchorRef.current;
        const rangeText = formatRangeRef(anchor.r, anchor.c, target.r, target.c);
        if (rangeText === lastFormulaPickRangeTextRef.current) return;
        const previewRect: TableCellRangeRef = {
          r1: Math.min(anchor.r, target.r),
          c1: Math.min(anchor.c, target.c),
          r2: Math.max(anchor.r, target.r),
          c2: Math.max(anchor.c, target.c),
        };
        applyFormulaPickText(rangeText, formulaPickSpanRef.current, previewRect);
        return;
      }
      if (isSelectingRangeRef.current && !lockedRef.current && anchorCellRef.current) {
        const curTable = tableRef.current;
        setSelectedCoords(
          buildRectCoords(anchorCellRef.current, { r: rIdx, c: cIdx }, curTable.rows, curTable.cols)
        );
      }
    },
    [applyFormulaPickText]
  );

  const handleCellDoubleClick = useCallback(
    (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => {
      if (lockedRef.current) return;
      e.stopPropagation();
      onSelectObjectRef.current();
      const coord = { r: rIdx, c: cIdx };
      setAnchorCell(coord);
      setSelectedCoords([coord]);
      onSetEditingCellRef.current(coord);
    },
    []
  );

  const handleCellContextMenu = useCallback(
    (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => {
      if (lockedRef.current || !isSelectedRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      const alreadyIn = selectedCoordsRef.current.some((pt) => pt.r === rIdx && pt.c === cIdx);
      if (!alreadyIn) {
        const coord = { r: rIdx, c: cIdx };
        setAnchorCell(coord);
        setSelectedCoords([coord]);
      }
      setContextMenu({ kind: 'cell', x: e.clientX, y: e.clientY, r: rIdx, c: cIdx });
    },
    []
  );

  const handleCellChangeLang = useCallback((nextLang: SpellcheckLanguage) => {
    onUpdateTableRef.current({ ...tableRef.current, lang: nextLang }, false);
  }, []);

  // Durante escritura en vivo diferimos evaluación de fórmulas para no reemplazar '=SUMA(' a mitad de escritura
  const handleCellChangeParagraphs = useCallback(
    (
      rIdx: number,
      cIdx: number,
      nextParas: RichTextParagraph[],
      cellDefaults: ResolvedTextRunStyle,
      recordHistory: boolean
    ) => {
      const plain = paragraphsToPlainText(nextParas);
      if (!isProgrammaticFormulaPickRef.current) {
        formulaPickSpanRef.current = null;
        formulaPickAnchorRef.current = null;
      }
      const curEdit = activeEditingCellRef.current;
      if (curEdit && curEdit.r === rIdx && curEdit.c === cIdx) {
        setLiveEditingFormulaText(plain);
      }
      const isLiveTypingFormula = plain.trimStart().startsWith('=');
      const updated = updateTableCellParagraphs(
        tableRef.current,
        rIdx,
        cIdx,
        nextParas,
        cellDefaults,
        undefined,
        { deferFormulaEval: isLiveTypingFormula }
      );
      onUpdateTableRef.current(updated, recordHistory);
      requestAnimationFrame(() => syncMeasuredRowHeights(rIdx));
    },
    [syncMeasuredRowHeights]
  );

  const handleCellPaste = useCallback(
    (rIdx: number, cIdx: number, plain: string, html: string): boolean => {
      const res = pasteTabularTextIntoTable(
        tableRef.current,
        rIdx,
        cIdx,
        plain,
        html
      );
      if (!res) return false;
      onUpdateTableRef.current(res.table, false);
      onSetEditingCellRef.current(null);
      const endR = Math.min(res.table.rows - 1, rIdx + res.matrix.length - 1);
      const endC = Math.min(
        res.table.cols - 1,
        cIdx + Math.max(1, ...res.matrix.map((rowItems) => rowItems.length)) - 1
      );
      setAnchorCell({ r: rIdx, c: cIdx });
      setSelectedCoords(
        buildRectCoords({ r: rIdx, c: cIdx }, { r: endR, c: endC }, res.table.rows, res.table.cols)
      );
      return true;
    },
    []
  );

  const handleFinishEditingCell = useCallback(() => {
    onSetEditingCellRef.current(null);
  }, []);

  // Escritura directa sin modal y borrado rápido con Supr/Backspace sobre celdas seleccionadas
  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (activeEditingCell || locked || !isSelected) return;
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      effectiveSelectedCells.length > 0
    ) {
      e.preventDefault();
      e.stopPropagation();
      onUpdateTable(clearTableCellsContent(table, effectiveSelectedCells), true);
      return;
    }

    // Navegación con flechas entre celdas seleccionadas
    if (
      primaryCell &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      (e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown')
    ) {
      e.preventDefault();
      e.stopPropagation();
      const dr = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
      const dc = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
      const nextR = Math.max(0, Math.min(table.rows - 1, primaryCell.r + dr));
      const nextC = Math.max(0, Math.min(table.cols - 1, primaryCell.c + dc));
      const target = table.cells[nextR]?.[nextC]?.mergedInto ?? { r: nextR, c: nextC };
      if (e.shiftKey && anchorCell) {
        setSelectedCoords(buildRectCoords(anchorCell, target, table.rows, table.cols));
      } else {
        setAnchorCell(target);
        setSelectedCoords([target]);
      }
      return;
    }

    if (e.key === 'Enter' && primaryCell) {
      e.preventDefault();
      e.stopPropagation();
      onSetEditingCell(primaryCell);
      return;
    }

    // Escritura directa al pulsar cualquier carácter imprimible con celda seleccionada
    if (
      primaryCell &&
      e.key.length === 1 &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      e.key !== ';'
    ) {
      e.preventDefault();
      e.stopPropagation();
      const isHdr = table.hasHeaderRow && primaryCell.r === 0;
      const defaults = getTableDefaultRunStyle(table, isHdr);
      const nextParas = createParagraphsFromPlainText(
        e.key,
        defaults,
        table.cells[primaryCell.r]?.[primaryCell.c]?.align || 'left'
      );
      const updated = updateTableCellParagraphs(
        table,
        primaryCell.r,
        primaryCell.c,
        nextParas,
        defaults,
        undefined,
        { deferFormulaEval: true }
      );
      onUpdateTable(updated, false);
      onSetEditingCell(primaryCell);
    }
  };

  // Rectángulo activo de selección sobre el grid completo y su caja visible
  const selectionRangeRect = useMemo((): TableCellRangeRef | null => {
    if (effectiveSelectedCells.length === 0) return null;
    let r1 = Infinity;
    let c1 = Infinity;
    let r2 = -Infinity;
    let c2 = -Infinity;
    for (const pt of effectiveSelectedCells) {
      if (pt.r < r1) r1 = pt.r;
      if (pt.c < c1) c1 = pt.c;
      if (pt.r > r2) r2 = pt.r;
      if (pt.c > c2) c2 = pt.c;
    }
    if (!Number.isFinite(r1)) return null;
    return { r1, c1, r2, c2 };
  }, [effectiveSelectedCells]);

  const selectionVisualBox = useMemo(() => {
    if (!selectionRangeRect) return null;
    let minVisC = Infinity;
    let maxVisC = -Infinity;
    let minVisR = Infinity;
    let maxVisR = -Infinity;
    for (let c = selectionRangeRect.c1; c <= selectionRangeRect.c2; c++) {
      const vc = visibleColPosMap.get(c);
      if (vc !== undefined) {
        if (vc < minVisC) minVisC = vc;
        if (vc > maxVisC) maxVisC = vc;
      }
    }
    for (let r = selectionRangeRect.r1; r <= selectionRangeRect.r2; r++) {
      const vr = visibleRowPosMap.get(r);
      if (vr !== undefined) {
        if (vr < minVisR) minVisR = vr;
        if (vr > maxVisR) maxVisR = vr;
      }
    }
    if (!Number.isFinite(minVisC) || !Number.isFinite(minVisR)) return null;
    const x1 = visibleColOffsets[minVisC] ?? 0;
    const x2 = visibleColOffsets[maxVisC + 1] ?? visibleWidth;
    const y1 = visibleRowOffsets[minVisR] ?? 0;
    const y2 = visibleRowOffsets[maxVisR + 1] ?? visibleHeight;
    return { x: x1, y: y1, width: Math.max(8, x2 - x1), height: Math.max(8, y2 - y1) };
  }, [
    selectionRangeRect,
    visibleColPosMap,
    visibleRowPosMap,
    visibleColOffsets,
    visibleRowOffsets,
    visibleWidth,
    visibleHeight,
  ]);

  // Cajas visuales de las referencias de celda/rango presentes en la fórmula en edición
  const formulaHighlightBoxes = useMemo(() => {
    if (!isSelected || !activeEditingCell || !isFormulaString(liveEditingFormulaText)) {
      return [];
    }
    const ranges = extractFormulaHighlightRanges(liveEditingFormulaText, table.rows, table.cols);
    const out: Array<{
      key: string;
      x: number;
      y: number;
      width: number;
      height: number;
      color: string;
      isActiveDrag: boolean;
    }> = [];
    for (const item of ranges) {
      let minVisC = Infinity;
      let maxVisC = -Infinity;
      let minVisR = Infinity;
      let maxVisR = -Infinity;
      for (let c = item.c1; c <= item.c2; c++) {
        const vc = visibleColPosMap.get(c);
        if (vc !== undefined) {
          if (vc < minVisC) minVisC = vc;
          if (vc > maxVisC) maxVisC = vc;
        }
      }
      for (let r = item.r1; r <= item.r2; r++) {
        const vr = visibleRowPosMap.get(r);
        if (vr !== undefined) {
          if (vr < minVisR) minVisR = vr;
          if (vr > maxVisR) maxVisR = vr;
        }
      }
      if (!Number.isFinite(minVisC) || !Number.isFinite(minVisR)) continue;
      const x1 = visibleColOffsets[minVisC] ?? 0;
      const x2 = visibleColOffsets[maxVisC + 1] ?? visibleWidth;
      const y1 = visibleRowOffsets[minVisR] ?? 0;
      const y2 = visibleRowOffsets[maxVisR + 1] ?? visibleHeight;
      const isActiveDrag = Boolean(
        formulaPickPreviewRect &&
          formulaPickPreviewRect.r1 === item.r1 &&
          formulaPickPreviewRect.c1 === item.c1 &&
          formulaPickPreviewRect.r2 === item.r2 &&
          formulaPickPreviewRect.c2 === item.c2
      );
      out.push({
        key: item.key,
        x: x1,
        y: y1,
        width: Math.max(8, x2 - x1),
        height: Math.max(8, y2 - y1),
        color: item.color,
        isActiveDrag,
      });
    }
    return out;
  }, [
    isSelected,
    activeEditingCell,
    liveEditingFormulaText,
    table.rows,
    table.cols,
    visibleColPosMap,
    visibleRowPosMap,
    visibleColOffsets,
    visibleRowOffsets,
    visibleWidth,
    visibleHeight,
    formulaPickPreviewRect,
  ]);

  // Arrastre del controlador de relleno inteligente (autofill corner handle)
  const startAutofillDrag = (e: React.PointerEvent) => {
    if (locked || e.button !== 0 || !selectionRangeRect) return;
    activeAutofillCleanupRef.current?.();
    e.preventDefault();
    e.stopPropagation();

    const srcRect = { ...selectionRangeRect };
    let currentTarget: TableCellRangeRef = { ...srcRect };

    const updateTargetFromPoint = (clientX: number, clientY: number) => {
      const el = document.elementFromPoint(clientX, clientY);
      const td = el?.closest?.('[data-table-cell]') as HTMLElement | null;
      if (!td) return;
      const attr = td.getAttribute('data-table-cell');
      if (!attr) return;
      const [rs, cs] = attr.split(':').map(Number);
      if (!Number.isFinite(rs) || !Number.isFinite(cs)) return;

      const dRowDown = rs - srcRect.r2;
      const dRowUp = srcRect.r1 - rs;
      const dColRight = cs - srcRect.c2;
      const dColLeft = srcRect.c1 - cs;
      const maxVert = Math.max(dRowDown, dRowUp, 0);
      const maxHoriz = Math.max(dColRight, dColLeft, 0);

      if (maxVert >= maxHoriz && maxVert > 0) {
        currentTarget =
          dRowDown >= dRowUp
            ? { r1: srcRect.r1, c1: srcRect.c1, r2: rs, c2: srcRect.c2 }
            : { r1: rs, c1: srcRect.c1, r2: srcRect.r2, c2: srcRect.c2 };
      } else if (maxHoriz > 0) {
        currentTarget =
          dColRight >= dColLeft
            ? { r1: srcRect.r1, c1: srcRect.c1, r2: srcRect.r2, c2: cs }
            : { r1: srcRect.r1, c1: cs, r2: srcRect.r2, c2: srcRect.c2 };
      } else {
        currentTarget = { ...srcRect };
      }
      setAutofillTargetRect(currentTarget);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('blur', onCancel);
      document.removeEventListener('visibilitychange', onVis);
      if (activeAutofillCleanupRef.current === cleanup) {
        activeAutofillCleanupRef.current = null;
      }
      setAutofillTargetRect(null);
    };

    const onMove = (ev: PointerEvent) => updateTargetFromPoint(ev.clientX, ev.clientY);

    const onUp = () => {
      const target = currentTarget;
      cleanup();
      if (
        target.r1 !== srcRect.r1 ||
        target.r2 !== srcRect.r2 ||
        target.c1 !== srcRect.c1 ||
        target.c2 !== srcRect.c2
      ) {
        const snap = normalizarTabla(tableRef.current);
        const res = applyTableAutofill(snap, srcRect, target);
        onCommitTableWithSnapshot(snap, res.table);
        setSelectedCoords(buildRectCoords({ r: target.r1, c: target.c1 }, { r: target.r2, c: target.c2 }, res.table.rows, res.table.cols));
      }
    };

    const onCancel = () => cleanup();
    const onVis = () => {
      if (document.hidden) onCancel();
    };

    activeAutofillCleanupRef.current = cleanup;
    setAutofillTargetRect(srcRect);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    document.addEventListener('visibilitychange', onVis);
  };

  // Mapeo de propietario de celda fusionada para suprimir bordes interiores cruzando el span
  const mergeOwnerMatrix = useMemo(() => {
    const owners: string[][] = [];
    for (let r = 0; r < table.rows; r++) {
      const rowArr: string[] = [];
      for (let c = 0; c < table.cols; c++) {
        const cell = table.cells[r]?.[c];
        if (cell?.mergedInto) {
          rowArr.push(`${cell.mergedInto.r}:${cell.mergedInto.c}`);
        } else {
          rowArr.push(`${r}:${c}`);
        }
      }
      owners.push(rowArr);
    }
    return owners;
  }, [table.rows, table.cols, table.cells]);

  const frozenRowsCount = Math.max(0, Math.min(table.rows - 1, table.frozenRows ?? 0));
  const frozenColsCount = Math.max(0, Math.min(table.cols - 1, table.frozenCols ?? 0));
  const hasFreezePanes = frozenRowsCount > 0 || frozenColsCount > 0;
  const useFrozenScrollBox =
    hasFreezePanes && isSelected && (visibleHeight > 460 || visibleWidth > 760);

  const isOnLastCell =
    Boolean(activeEditingCell) &&
    activeEditingCell?.r === table.rows - 1 &&
    activeEditingCell?.c === table.cols - 1;

  // Gaps de filas/columnas ocultas para ofrecer un botón rápido "Mostrar" directamente en cabecera
  const hiddenColsAfterGap = useMemo(() => {
    const gaps = new Map<number, number[]>();
    if ((table.hiddenCols?.length ?? 0) === 0) return gaps;
    let prev = -1;
    for (const vc of visibleColIndices) {
      if (vc - prev > 1) {
        const list: number[] = [];
        for (let k = prev + 1; k < vc; k++) list.push(k);
        gaps.set(vc, list);
      }
      prev = vc;
    }
    if (table.cols - 1 - prev > 0) {
      const lastVc = visibleColIndices[visibleColIndices.length - 1];
      const list = gaps.get(lastVc) || [];
      for (let k = prev + 1; k < table.cols; k++) list.push(k);
      gaps.set(lastVc, list);
    }
    return gaps;
  }, [table.hiddenCols, table.cols, visibleColIndices]);

  const hiddenRowsAfterGap = useMemo(() => {
    const gaps = new Map<number, number[]>();
    if ((table.hiddenRows?.length ?? 0) === 0) return gaps;
    let prev = -1;
    for (const vr of visibleRowIndices) {
      if (vr - prev > 1) {
        const list: number[] = [];
        for (let k = prev + 1; k < vr; k++) {
          if (hiddenRowSet.has(k)) list.push(k);
        }
        if (list.length > 0) gaps.set(vr, list);
      }
      prev = vr;
    }
    if (table.rows - 1 - prev > 0) {
      const lastVr = visibleRowIndices[visibleRowIndices.length - 1];
      const list = gaps.get(lastVr) || [];
      for (let k = prev + 1; k < table.rows; k++) {
        if (hiddenRowSet.has(k)) list.push(k);
      }
      if (list.length > 0) gaps.set(lastVr, list);
    }
    return gaps;
  }, [table.hiddenRows, table.rows, visibleRowIndices, hiddenRowSet]);

  const menuBtnCls =
    'w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-left text-[11px] hover:bg-black/5 dark:hover:bg-white/10 transition-colors';

  return (
    <div
      ref={containerRef}
      tabIndex={isSelected ? 0 : -1}
      onKeyDown={handleContainerKeyDown}
      className="relative w-full h-full select-none outline-none"
    >
      {/* Asidero izquierdo para mover la tabla */}
      {isSelected && !locked && (
        <div
          data-export-ignore="true"
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.stopPropagation();
            onSetEditingCell(null);
            onStartDragObject(e);
          }}
          title="Mover tabla"
          className="absolute -left-6 -top-[23px] w-6 h-[22px] rounded-tl border flex items-center justify-center cursor-grab active:cursor-grabbing shadow-xs z-30 theme-accent-btn"
          style={{ borderColor: 'var(--ui-accent)' }}
        >
          <GripVertical className="w-3 h-3" />
        </div>
      )}

      {/* Cabeceras de columnas (A, B, C...) cuando la tabla está seleccionada */}
      {isSelected && !locked && (
        <div
          data-export-ignore="true"
          className="no-print absolute left-0 -top-[23px] h-[22px] flex z-20"
          style={{ width: visibleWidth }}
        >
          {visibleColIndices.map((cIdx, visIdx) => {
            const colW = table.colWidths[cIdx] ?? TABLE_RESIZE_MIN_COL_WIDTH;
            const isColSel = selectedColSet.has(cIdx);
            const hiddenList = hiddenColsAfterGap.get(cIdx);
            return (
              <div
                key={`chdr-${cIdx}`}
                onMouseDown={(e) => {
                  if (
                    e.button === 0 &&
                    activeEditingCellRef.current &&
                    activeEditingCellRef.current.c !== cIdx &&
                    (suppressBlurMouseDownRef.current || resolveFormulaPickTarget() !== null)
                  ) {
                    suppressBlurMouseDownRef.current = false;
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                onPointerDown={(e) => {
                  if (e.button === 1) return;
                  e.stopPropagation();
                  if (
                    e.button === 0 &&
                    activeEditingCellRef.current &&
                    activeEditingCellRef.current.c !== cIdx
                  ) {
                    const pick = resolveFormulaPickTarget();
                    if (pick) {
                      suppressBlurMouseDownRef.current = true;
                      requestAnimationFrame(() => {
                        suppressBlurMouseDownRef.current = false;
                      });
                      e.preventDefault();
                      const useRangeAnchor =
                        e.shiftKey && pick.mode === 'replace' && formulaPickAnchorRef.current;
                      const minC = useRangeAnchor
                        ? Math.min(formulaPickAnchorRef.current!.c, cIdx)
                        : cIdx;
                      const maxC = useRangeAnchor
                        ? Math.max(formulaPickAnchorRef.current!.c, cIdx)
                        : cIdx;
                      if (!useRangeAnchor) {
                        formulaPickAnchorRef.current = { r: 0, c: cIdx };
                      }
                      const refText = formatRangeRef(0, minC, table.rows - 1, maxC);
                      applyFormulaPickText(refText, pick.replaceRange, {
                        r1: 0,
                        c1: minC,
                        r2: table.rows - 1,
                        c2: maxC,
                      });
                      requestAnimationFrame(() => {
                        resolvedCellEditorRefHolder.current.current?.focus();
                      });
                      return;
                    }
                  }
                  onSetEditingCell(null);
                  if (e.button === 2) {
                    const colCoords = Array.from({ length: table.rows }, (_, r) => ({ r, c: cIdx }));
                    setAnchorCell({ r: 0, c: cIdx });
                    setSelectedCoords(colCoords);
                    return;
                  }
                  const colCoords = Array.from({ length: table.rows }, (_, r) => ({ r, c: cIdx }));
                  if (e.shiftKey && anchorCell) {
                    setSelectedCoords(
                      buildRectCoords(
                        { r: 0, c: anchorCell.c },
                        { r: table.rows - 1, c: cIdx },
                        table.rows,
                        table.cols
                      )
                    );
                  } else if (e.ctrlKey || e.metaKey) {
                    setSelectedCoords(dedupeCoords([...selectedCoords, ...colCoords], table.rows, table.cols));
                  } else {
                    setAnchorCell({ r: 0, c: cIdx });
                    setSelectedCoords(colCoords);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ kind: 'col', x: e.clientX, y: e.clientY, colIdx: cIdx });
                }}
                style={{
                  width: colW,
                  borderColor: 'var(--ui-border)',
                  backgroundColor: isColSel
                    ? 'color-mix(in srgb, var(--ui-accent) 22%, var(--ui-surface-alt))'
                    : 'var(--ui-surface-alt)',
                  color: isColSel ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                }}
                className="relative h-full border-t border-r first:border-l flex items-center justify-center text-[10px] font-semibold cursor-pointer"
                title={`Columna ${colIndexToLetters(cIdx)} (clic para seleccionar, doble clic en borde para autoajustar)`}
              >
                {hiddenList && hiddenList.length > 0 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTable(showTableCols(table, hiddenList), true);
                    }}
                    title="Mostrar columnas ocultas"
                    className="absolute left-0.5 px-0.5 rounded text-[9px] theme-accent-btn leading-tight"
                  >
                    ↔
                  </button>
                )}
                <span>{colIndexToLetters(cIdx)}</span>
                <div
                  onPointerDown={(e) => startColResize(e, cIdx)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onUpdateTable(autoFitTableColWidth(table, cIdx), true);
                  }}
                  title="Arrastrar para cambiar ancho o doble clic para autoajustar"
                  className="absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:opacity-100 opacity-0"
                  style={{
                    backgroundColor: 'var(--ui-accent)',
                    opacity: visIdx >= 0 && activeDivider?.kind === 'col' && activeDivider.index === cIdx ? 1 : undefined,
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Cabeceras de filas (1, 2, 3...) cuando la tabla está seleccionada */}
      {isSelected && !locked && (
        <div
          data-export-ignore="true"
          className="no-print absolute -left-6 top-0 w-6 flex flex-col z-20"
          style={{ height: visibleHeight }}
        >
          {visibleRowIndices.map((rIdx) => {
            const rowH = table.rowHeights[rIdx] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
            const isRowSel = selectedRowSet.has(rIdx);
            const hiddenList = hiddenRowsAfterGap.get(rIdx);
            return (
              <div
                key={`rhdr-${rIdx}`}
                onMouseDown={(e) => {
                  if (
                    e.button === 0 &&
                    activeEditingCellRef.current &&
                    activeEditingCellRef.current.r !== rIdx &&
                    (suppressBlurMouseDownRef.current || resolveFormulaPickTarget() !== null)
                  ) {
                    suppressBlurMouseDownRef.current = false;
                    e.preventDefault();
                    e.stopPropagation();
                  }
                }}
                onPointerDown={(e) => {
                  if (e.button === 1) return;
                  e.stopPropagation();
                  if (
                    e.button === 0 &&
                    activeEditingCellRef.current &&
                    activeEditingCellRef.current.r !== rIdx
                  ) {
                    const pick = resolveFormulaPickTarget();
                    if (pick) {
                      suppressBlurMouseDownRef.current = true;
                      requestAnimationFrame(() => {
                        suppressBlurMouseDownRef.current = false;
                      });
                      e.preventDefault();
                      const useRangeAnchor =
                        e.shiftKey && pick.mode === 'replace' && formulaPickAnchorRef.current;
                      const minR = useRangeAnchor
                        ? Math.min(formulaPickAnchorRef.current!.r, rIdx)
                        : rIdx;
                      const maxR = useRangeAnchor
                        ? Math.max(formulaPickAnchorRef.current!.r, rIdx)
                        : rIdx;
                      if (!useRangeAnchor) {
                        formulaPickAnchorRef.current = { r: rIdx, c: 0 };
                      }
                      const refText = formatRangeRef(minR, 0, maxR, table.cols - 1);
                      applyFormulaPickText(refText, pick.replaceRange, {
                        r1: minR,
                        c1: 0,
                        r2: maxR,
                        c2: table.cols - 1,
                      });
                      requestAnimationFrame(() => {
                        resolvedCellEditorRefHolder.current.current?.focus();
                      });
                      return;
                    }
                  }
                  onSetEditingCell(null);
                  if (e.button === 2) {
                    const rowCoords = Array.from({ length: table.cols }, (_, c) => ({ r: rIdx, c }));
                    setAnchorCell({ r: rIdx, c: 0 });
                    setSelectedCoords(rowCoords);
                    return;
                  }
                  const rowCoords = Array.from({ length: table.cols }, (_, c) => ({ r: rIdx, c }));
                  if (e.shiftKey && anchorCell) {
                    setSelectedCoords(
                      buildRectCoords(
                        { r: anchorCell.r, c: 0 },
                        { r: rIdx, c: table.cols - 1 },
                        table.rows,
                        table.cols
                      )
                    );
                  } else if (e.ctrlKey || e.metaKey) {
                    setSelectedCoords(dedupeCoords([...selectedCoords, ...rowCoords], table.rows, table.cols));
                  } else {
                    setAnchorCell({ r: rIdx, c: 0 });
                    setSelectedCoords(rowCoords);
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({ kind: 'row', x: e.clientX, y: e.clientY, rowIdx: rIdx });
                }}
                style={{
                  height: rowH,
                  borderColor: 'var(--ui-border)',
                  backgroundColor: isRowSel
                    ? 'color-mix(in srgb, var(--ui-accent) 22%, var(--ui-surface-alt))'
                    : 'var(--ui-surface-alt)',
                  color: isRowSel ? 'var(--ui-accent-text)' : 'var(--ui-text-muted)',
                }}
                className="relative w-full border-l border-b first:border-t flex items-center justify-center text-[10px] font-semibold cursor-pointer"
                title={`Fila ${rIdx + 1} (clic para seleccionar, doble clic en borde para autoajustar)`}
              >
                {hiddenList && hiddenList.length > 0 && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateTable(showTableRows(table, hiddenList), true);
                    }}
                    title="Mostrar filas ocultas"
                    className="absolute top-0.5 px-0.5 rounded text-[8px] theme-accent-btn leading-none"
                  >
                    ↕
                  </button>
                )}
                <span>{rIdx + 1}</span>
                <div
                  onPointerDown={(e) => startRowResize(e, rIdx)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onUpdateTable(autoFitTableRowHeight(table, rIdx), true);
                  }}
                  title="Arrastrar para cambiar alto o doble clic para autoajustar"
                  className="absolute left-0 bottom-0 w-full h-1.5 cursor-row-resize hover:opacity-100 opacity-0"
                  style={{
                    backgroundColor: 'var(--ui-accent)',
                    opacity: activeDivider?.kind === 'row' && activeDivider.index === rIdx ? 1 : undefined,
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Esquina superior izquierda: seleccionar toda la tabla */}
      {isSelected && !locked && (
        <button
          type="button"
          data-export-ignore="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSetEditingCell(null);
            const all = buildRectCoords(
              { r: 0, c: 0 },
              { r: table.rows - 1, c: table.cols - 1 },
              table.rows,
              table.cols
            );
            setAnchorCell({ r: 0, c: 0 });
            setSelectedCoords(all);
          }}
          title="Seleccionar toda la tabla"
          className="no-print absolute -left-6 -top-[23px] w-6 h-[22px] opacity-0 cursor-pointer z-40"
        />
      )}

      {/* Aviso discreto cuando el cursor está en la última celda indicando que Tab agrega una fila */}
      {isSelected && isOnLastCell && !locked && table.rows < TABLE_MAX_ROWS && (
        <div
          data-export-ignore="true"
          className="no-print absolute -bottom-6 right-0 px-2 py-0.5 rounded theme-surface border theme-border theme-text text-[10px] shadow pointer-events-none whitespace-nowrap z-30"
        >
          Pulsa Tab para agregar una fila nueva
        </div>
      )}

      {/* Contenedor principal de tabla con soporte de paneles inmovilizados */}
      <div
        onWheel={(e) => {
          if (!useFrozenScrollBox) return;
          const el = e.currentTarget;
          const canScrollY = el.scrollHeight > el.clientHeight + 2;
          const canScrollX = el.scrollWidth > el.clientWidth + 2;
          if (canScrollY || canScrollX) {
            e.stopPropagation();
          }
        }}
        className={`relative box-border ${useFrozenScrollBox ? 'overflow-auto' : 'overflow-hidden'}`}
        style={{
          width: useFrozenScrollBox ? Math.min(visibleWidth, 760) : visibleWidth,
          height: useFrozenScrollBox ? Math.min(visibleHeight, 460) : visibleHeight,
          backgroundColor: tableBg,
        }}
      >
        <table
          className="border-collapse table-fixed"
          style={{
            width: visibleWidth,
            height: visibleHeight,
            border: 'none',
            borderSpacing: 0,
          }}
        >
          <colgroup>
            {visibleColIndices.map((cIdx) => (
              <col key={cIdx} style={{ width: table.colWidths[cIdx] ?? TABLE_RESIZE_MIN_COL_WIDTH }} />
            ))}
          </colgroup>
          <tbody>
            {visibleRowIndices.map((rIdx, visRowIdx) => {
              const row = table.cells[rIdx] || [];
              const isHeader = table.hasHeaderRow && rIdx === 0;
              const rowH = table.rowHeights[rIdx] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
              const stickyRowTop =
                hasFreezePanes && rIdx < frozenRowsCount ? visibleRowOffsets[visRowIdx] : undefined;

              return (
                <tr
                  key={rIdx}
                  ref={(el) => {
                    rowRefs.current[rIdx] = el;
                  }}
                  style={{ height: rowH }}
                >
                  {visibleColIndices.map((cIdx, visColIdx) => {
                    const cell = row[cIdx];
                    if (!cell || cell.mergedInto) return null;

                    const rawRowSpan = Math.max(1, cell.rowSpan ?? 1);
                    const rawColSpan = Math.max(1, cell.colSpan ?? 1);

                    let spanW = 0;
                    let visibleColSpanCount = 0;
                    for (let dc = 0; dc < rawColSpan && cIdx + dc < table.cols; dc++) {
                      if (!hiddenColSet.has(cIdx + dc)) {
                        spanW += table.colWidths[cIdx + dc] ?? TABLE_RESIZE_MIN_COL_WIDTH;
                        visibleColSpanCount++;
                      }
                    }
                    let spanH = 0;
                    let visibleRowSpanCount = 0;
                    for (let dr = 0; dr < rawRowSpan && rIdx + dr < table.rows; dr++) {
                      if (!hiddenRowSet.has(rIdx + dr)) {
                        spanH += table.rowHeights[rIdx + dr] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
                        visibleRowSpanCount++;
                      }
                    }

                    const isEditingThisCell =
                      activeEditingCell?.r === rIdx && activeEditingCell?.c === cIdx;
                    const isCellInSelection = selectedCellSet.has(`${rIdx}:${cIdx}`);
                    const isCellInAutofillPreview = Boolean(
                      autofillTargetRect &&
                        rIdx >= autofillTargetRect.r1 &&
                        rIdx <= autofillTargetRect.r2 &&
                        cIdx >= autofillTargetRect.c1 &&
                        cIdx <= autofillTargetRect.c2 &&
                        !isCellInSelection
                    );
                    const defaults = isHeader ? headerDefaults : bodyDefaults;
                    const condStyle = evaluateCellConditionalStyle(table, rIdx, cIdx);
                    const stickyColLeft =
                      hasFreezePanes && cIdx < frozenColsCount ? visibleColOffsets[visColIdx] : undefined;
                    const stickyZ =
                      stickyRowTop !== undefined && stickyColLeft !== undefined
                        ? 22
                        : stickyRowTop !== undefined || stickyColLeft !== undefined
                        ? 16
                        : undefined;

                    return (
                      <TableCellView
                        key={cell?.id || `${rIdx}-${cIdx}`}
                        rIdx={rIdx}
                        cIdx={cIdx}
                        cell={cell}
                        rowH={Math.max(rowH, spanH)}
                        colW={Math.max(table.colWidths[cIdx] ?? TABLE_RESIZE_MIN_COL_WIDTH, spanW)}
                        rowSpan={Math.max(1, visibleRowSpanCount)}
                        colSpan={Math.max(1, visibleColSpanCount)}
                        isHeader={isHeader}
                        isSelected={isSelected}
                        isEditingThisCell={isEditingThisCell}
                        isCellInSelection={isCellInSelection}
                        isCellInAutofillPreview={isCellInAutofillPreview}
                        stickyTop={stickyRowTop}
                        stickyLeft={stickyColLeft}
                        stickyZ={stickyZ}
                        stickyBg={tableBg}
                        headerBg={headerBg}
                        defaults={defaults}
                        condStyle={condStyle}
                        activeLang={activeLang}
                        spellcheckEnabled={spellcheckEnabled}
                        activeCellEditorRef={isEditingThisCell ? resolvedCellEditorRef : undefined}
                        resolveCellTextColor={resolveCellTextColor}
                        onCellPointerDown={handleCellPointerDown}
                        onCellMouseDown={handleCellMouseDown}
                        onCellPointerEnter={handleCellPointerEnter}
                        onCellDoubleClick={handleCellDoubleClick}
                        onCellContextMenu={handleCellContextMenu}
                        onChangeLang={handleCellChangeLang}
                        onChangeCellParagraphs={handleCellChangeParagraphs}
                        onCellKeyDown={handleCellKeyDown}
                        onCellPaste={handleCellPaste}
                        onUndo={onUndo}
                        onRedo={onRedo}
                        onFinishEditingCell={handleFinishEditingCell}
                        onRequestEquationEditor={onRequestEquationEditor}
                        onActiveInlineEquationChange={onActiveInlineEquationChange}
                        onSelectionSummaryChange={onSelectionSummaryChange}
                      />
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Capa vectorial de bordes compartidos y divisores de inmovilización */}
        <svg
          width={visibleWidth}
          height={visibleHeight}
          viewBox={`0 0 ${visibleWidth} ${visibleHeight}`}
          className="pointer-events-none absolute inset-0 z-10"
        >
          {/* Aristas horizontales */}
          {Array.from({ length: visibleRowIndices.length + 1 }).map((_, visR) => {
            const rAbove = visR > 0 ? visibleRowIndices[visR - 1] : null;
            const rBelow = visR < visibleRowIndices.length ? visibleRowIndices[visR] : null;
            const edgeRowKey = rBelow !== null ? rBelow : (rAbove ?? 0) + 1;
            const isOuter = visR === 0 || visR === visibleRowIndices.length;

            return visibleColIndices.map((cIdx, visC) => {
              // Si las celdas arriba y abajo pertenecen al mismo span fusionado, omitir borde interior
              if (
                rAbove !== null &&
                rBelow !== null &&
                mergeOwnerMatrix[rAbove]?.[cIdx] === mergeOwnerMatrix[rBelow]?.[cIdx]
              ) {
                return null;
              }
              const edge = table.hBorders?.[`${edgeRowKey}:${cIdx}`];
              if (edge?.style === 'none') return null;
              if (!edge && table.showGridlines === false && !isOuter) return null;

              const strokeW = edge?.width ?? (isOuter ? 1.5 : 1);
              const strokeStyle = edge?.style ?? 'solid';
              const strokeColor = edge?.color
                ? resolveDisplayColor(edge.color)
                : borderColor;
              const yRaw = visibleRowOffsets[visR] ?? visibleHeight;
              const y =
                visR === 0
                  ? Math.min(strokeW / 2, 1.5)
                  : visR === visibleRowIndices.length
                  ? visibleHeight - Math.min(strokeW / 2, 1.5)
                  : yRaw;

              return (
                <line
                  key={`hb-${visR}-${cIdx}`}
                  x1={visibleColOffsets[visC]}
                  y1={y}
                  x2={visibleColOffsets[visC + 1]}
                  y2={y}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={borderDashArray(strokeStyle, strokeW)}
                  strokeLinecap={strokeStyle === 'dotted' ? 'round' : 'butt'}
                />
              );
            });
          })}

          {/* Aristas verticales */}
          {visibleRowIndices.map((rIdx, visR) =>
            Array.from({ length: visibleColIndices.length + 1 }).map((__, visC) => {
              const cLeft = visC > 0 ? visibleColIndices[visC - 1] : null;
              const cRight = visC < visibleColIndices.length ? visibleColIndices[visC] : null;
              const edgeColKey = cRight !== null ? cRight : (cLeft ?? 0) + 1;
              const isOuter = visC === 0 || visC === visibleColIndices.length;

              if (
                cLeft !== null &&
                cRight !== null &&
                mergeOwnerMatrix[rIdx]?.[cLeft] === mergeOwnerMatrix[rIdx]?.[cRight]
              ) {
                return null;
              }

              const edge = table.vBorders?.[`${rIdx}:${edgeColKey}`];
              if (edge?.style === 'none') return null;
              if (!edge && table.showGridlines === false && !isOuter) return null;

              const strokeW = edge?.width ?? (isOuter ? 1.5 : 1);
              const strokeStyle = edge?.style ?? 'solid';
              const strokeColor = edge?.color
                ? resolveDisplayColor(edge.color)
                : borderColor;
              const xRaw = visibleColOffsets[visC] ?? visibleWidth;
              const x =
                visC === 0
                  ? Math.min(strokeW / 2, 1.5)
                  : visC === visibleColIndices.length
                  ? visibleWidth - Math.min(strokeW / 2, 1.5)
                  : xRaw;

              return (
                <line
                  key={`vb-${rIdx}-${visC}`}
                  x1={x}
                  y1={visibleRowOffsets[visR]}
                  x2={x}
                  y2={visibleRowOffsets[visR + 1]}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={borderDashArray(strokeStyle, strokeW)}
                  strokeLinecap={strokeStyle === 'dotted' ? 'round' : 'butt'}
                />
              );
            })
          )}

          {/* Líneas indicadoras de paneles inmovilizados */}
          {frozenRowsCount > 0 && visibleRowOffsets[frozenRowsCount] !== undefined && (
            <line
              x1={0}
              y1={visibleRowOffsets[frozenRowsCount]}
              x2={visibleWidth}
              y2={visibleRowOffsets[frozenRowsCount]}
              stroke="var(--ui-accent)"
              strokeWidth={2}
              strokeOpacity={0.75}
            />
          )}
          {frozenColsCount > 0 && visibleColOffsets[frozenColsCount] !== undefined && (
            <line
              x1={visibleColOffsets[frozenColsCount]}
              y1={0}
              x2={visibleColOffsets[frozenColsCount]}
              y2={visibleHeight}
              stroke="var(--ui-accent)"
              strokeWidth={2}
              strokeOpacity={0.75}
            />
          )}
        </svg>

        {/* Resaltado de referencias de celdas/rangos durante edición de fórmula ('=') */}
        {isSelected &&
          !locked &&
          activeEditingCell &&
          formulaHighlightBoxes.map((box) => (
            <div
              key={`fref-${box.key}`}
              data-export-ignore="true"
              className="pointer-events-none absolute z-20"
              style={{
                left: box.x,
                top: box.y,
                width: box.width,
                height: box.height,
                border: box.isActiveDrag
                  ? `2px solid ${box.color}`
                  : `1.5px dashed ${box.color}`,
                backgroundColor: `${box.color}18`,
                boxSizing: 'border-box',
              }}
            />
          ))}

        {/* Contorno activo de selección + Controlador de relleno (Autofill corner handle) */}
        {isSelected && !locked && !activeEditingCell && selectionVisualBox && (
          <div
            data-export-ignore="true"
            className="pointer-events-none absolute z-20"
            style={{
              left: selectionVisualBox.x,
              top: selectionVisualBox.y,
              width: selectionVisualBox.width,
              height: selectionVisualBox.height,
              border: '2px solid var(--ui-accent)',
              boxSizing: 'border-box',
            }}
          >
            <div
              data-export-ignore="true"
              onPointerDown={startAutofillDrag}
              title="Arrastrar para autorrellenar serie o copiar fórmula desplazando referencias"
              className="pointer-events-auto absolute -right-[5px] -bottom-[5px] w-[9px] h-[9px] cursor-crosshair border"
              style={{
                backgroundColor: 'var(--ui-accent)',
                borderColor: 'var(--ui-surface)',
              }}
            />
          </div>
        )}
      </div>

      {/* Mini-barra flotante oscura sobre la selección de celdas (se oculta al deseleccionar o editar texto) */}
      {isSelected &&
        !locked &&
        !activeEditingCell &&
        selectionVisualBox &&
        effectiveSelectedCells.length > 0 && (
          <TableSelectionMiniBar
            table={table}
            selectedCells={effectiveSelectedCells}
            zoom={zoom}
            x={
              useFrozenScrollBox
                ? Math.min(selectionVisualBox.x, Math.max(0, Math.min(visibleWidth, 760) - 40))
                : selectionVisualBox.x
            }
            y={
              useFrozenScrollBox
                ? Math.min(selectionVisualBox.y, Math.min(visibleHeight, 460))
                : selectionVisualBox.y
            }
            onUpdateTable={onUpdateTable}
          />
        )}

      {/* Divisores de columnas y filas dentro de la tabla con autoajuste al hacer doble clic */}
      {isSelected &&
        !locked &&
        !isFormulaPickingRange &&
        !(activeEditingCell && isFormulaString(liveEditingFormulaText)) && (
        <div
          data-export-ignore="true"
          onPointerLeave={() => {
            if (!activeDivider) setHoveredDivider(null);
          }}
          className="pointer-events-none absolute inset-0 z-20"
          style={{ width: visibleWidth, height: visibleHeight }}
        >
          {visibleColIndices.map((cIdx, visC) => {
            const xPos = visibleColOffsets[visC + 1];
            const isHighlighted =
              (activeDivider?.kind === 'col' && activeDivider.index === cIdx) ||
              (!activeDivider && hoveredDivider?.kind === 'col' && hoveredDivider.index === cIdx);
            return (
              <div
                key={`col-res-${cIdx}`}
                onPointerDown={(e) => startColResize(e, cIdx)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onUpdateTable(autoFitTableColWidth(table, cIdx), true);
                }}
                onPointerEnter={() => setHoveredDivider({ kind: 'col', index: cIdx })}
                onPointerLeave={() => {
                  setHoveredDivider((cur) =>
                    cur?.kind === 'col' && cur.index === cIdx ? null : cur
                  );
                }}
                title="Arrastrar ancho de columna o doble clic para autoajustar"
                style={{ left: xPos - 3, top: 0, width: 6, height: visibleHeight }}
                className="pointer-events-auto absolute cursor-col-resize bg-transparent flex justify-center"
              >
                {isHighlighted && (
                  <div
                    className="h-full w-[2px] pointer-events-none"
                    style={{ backgroundColor: 'var(--ui-accent)' }}
                  />
                )}
              </div>
            );
          })}
          {visibleRowIndices.map((rIdx, visR) => {
            const yPos = visibleRowOffsets[visR + 1];
            const isHighlighted =
              (activeDivider?.kind === 'row' && activeDivider.index === rIdx) ||
              (!activeDivider && hoveredDivider?.kind === 'row' && hoveredDivider.index === rIdx);
            return (
              <div
                key={`row-res-${rIdx}`}
                onPointerDown={(e) => startRowResize(e, rIdx)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onUpdateTable(autoFitTableRowHeight(table, rIdx), true);
                }}
                onPointerEnter={() => setHoveredDivider({ kind: 'row', index: rIdx })}
                onPointerLeave={() => {
                  setHoveredDivider((cur) =>
                    cur?.kind === 'row' && cur.index === rIdx ? null : cur
                  );
                }}
                title="Arrastrar alto de fila o doble clic para autoajustar"
                style={{ left: 0, top: yPos - 3, width: visibleWidth, height: 6 }}
                className="pointer-events-auto absolute cursor-row-resize bg-transparent flex items-center"
              >
                {isHighlighted && (
                  <div
                    className="w-full h-[2px] pointer-events-none"
                    style={{ backgroundColor: 'var(--ui-accent)' }}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Menú contextual de celda o cabecera (renderizado en Portal con variables del tema) */}
      {contextMenu &&
        createPortal(
          <div
            data-export-ignore="true"
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-[120] w-56 rounded-lg border theme-border theme-surface shadow-2xl p-1.5 text-xs theme-text"
            style={{
              left: Math.min(window.innerWidth - 236, Math.max(8, contextMenu.x)),
              top: Math.min(window.innerHeight - 340, Math.max(8, contextMenu.y)),
            }}
          >
            {contextMenu.kind === 'cell' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    onCutCells?.(table.id, effectiveSelectedCells);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Scissors size={13} /> Cortar <span className="ml-auto theme-text-muted">Ctrl+X</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCopyCells?.(table.id, effectiveSelectedCells);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <ClipboardCopy size={13} /> Copiar <span className="ml-auto theme-text-muted">Ctrl+C</span>
                </button>
                <button
                  type="button"
                  disabled={!canPasteCells}
                  onClick={() => {
                    onPasteCells?.(table.id, { r: contextMenu.r, c: contextMenu.c });
                    setContextMenu(null);
                  }}
                  className={`${menuBtnCls} disabled:opacity-40`}
                >
                  <Clipboard size={13} /> Pegar <span className="ml-auto theme-text-muted">Ctrl+V</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleFormatPainter?.();
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Paintbrush size={13} /> Copiar formato (Brocha)
                </button>
                <div className="my-1 border-t theme-border" />
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableRow(table, contextMenu.r), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar fila arriba
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableRow(table, contextMenu.r + 1), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar fila abajo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableCol(table, contextMenu.c), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar col izquierda
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableCol(table, contextMenu.c + 1), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar col derecha
                </button>
                <div className="my-1 border-t theme-border" />
                {effectiveSelectedCells.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTable(mergeTableCells(table, effectiveSelectedCells), true);
                      setContextMenu(null);
                    }}
                    className={menuBtnCls}
                  >
                    <Combine size={13} /> Combinar celdas
                  </button>
                )}
                {effectiveSelectedCells.some((pt) => {
                  const cl = table.cells[pt.r]?.[pt.c];
                  return Boolean(cl && ((cl.rowSpan ?? 1) > 1 || (cl.colSpan ?? 1) > 1 || cl.mergedInto));
                }) && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTable(unmergeTableCells(table, effectiveSelectedCells), true);
                      setContextMenu(null);
                    }}
                    className={menuBtnCls}
                  >
                    <Split size={13} /> Separar celdas
                  </button>
                )}
                <div className="px-2.5 py-1 flex items-center gap-1">
                  {(
                    [
                      ['general', 'Gen'],
                      ['number', 'Num'],
                      ['percent', '%'],
                      ['currency', '$'],
                    ] as [TableNumberFormatKind, string][]
                  ).map(([kind, lbl]) => (
                    <button
                      key={kind}
                      type="button"
                      onClick={() => {
                        onUpdateTable(
                          setTableCellsNumberFormat(table, effectiveSelectedCells, { kind }),
                          true
                        );
                        setContextMenu(null);
                      }}
                      className="flex-1 py-0.5 rounded border theme-border theme-surface-alt text-[10px] font-medium hover:opacity-80"
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(clearTableCellsContent(table, effectiveSelectedCells), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Eraser size={13} /> Vaciar contenido
                </button>
              </>
            )}

            {contextMenu.kind === 'col' && (
              <>
                <div className="px-2.5 py-1 text-[10px] font-semibold theme-text-muted">
                  Columna {colIndexToLetters(contextMenu.colIdx)}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableCol(table, contextMenu.colIdx), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar col izquierda
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableCol(table, contextMenu.colIdx + 1), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar col derecha
                </button>
                <button
                  type="button"
                  disabled={table.cols <= 1}
                  onClick={() => {
                    onUpdateTable(removeTableCols(table, [contextMenu.colIdx]), true);
                    setContextMenu(null);
                  }}
                  className={`${menuBtnCls} disabled:opacity-40`}
                >
                  <Trash2 size={13} /> Eliminar columna
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(hideTableCols(table, [contextMenu.colIdx]), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <EyeOff size={13} /> Ocultar columna
                </button>
                {(table.hiddenCols?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTable(showTableCols(table), true);
                      setContextMenu(null);
                    }}
                    className={menuBtnCls}
                  >
                    <Eye size={13} /> Mostrar columnas ocultas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(autoFitTableColWidth(table, contextMenu.colIdx), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Maximize2 size={13} /> Autoajustar ancho
                </button>
                <div className="my-1 border-t theme-border" />
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(sortTableByColumn(table, contextMenu.colIdx, 'asc'), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <ArrowUpDown size={13} /> Ordenar A → Z
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(sortTableByColumn(table, contextMenu.colIdx, 'desc'), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <ArrowUpDown size={13} /> Ordenar Z → A
                </button>
              </>
            )}

            {contextMenu.kind === 'row' && (
              <>
                <div className="px-2.5 py-1 text-[10px] font-semibold theme-text-muted">
                  Fila {contextMenu.rowIdx + 1}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableRow(table, contextMenu.rowIdx), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar fila arriba
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(addTableRow(table, contextMenu.rowIdx + 1), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Plus size={13} /> Insertar fila abajo
                </button>
                <button
                  type="button"
                  disabled={table.rows <= 1}
                  onClick={() => {
                    onUpdateTable(removeTableRows(table, [contextMenu.rowIdx]), true);
                    setContextMenu(null);
                  }}
                  className={`${menuBtnCls} disabled:opacity-40`}
                >
                  <Trash2 size={13} /> Eliminar fila
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(hideTableRows(table, [contextMenu.rowIdx]), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <EyeOff size={13} /> Ocultar fila
                </button>
                {(table.hiddenRows?.length ?? 0) > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateTable(showTableRows(table), true);
                      setContextMenu(null);
                    }}
                    className={menuBtnCls}
                  >
                    <Eye size={13} /> Mostrar filas ocultas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onUpdateTable(autoFitTableRowHeight(table, contextMenu.rowIdx), true);
                    setContextMenu(null);
                  }}
                  className={menuBtnCls}
                >
                  <Maximize2 size={13} /> Autoajustar alto
                </button>
              </>
            )}
          </div>,
          document.body
        )}
    </div>
  );
});
