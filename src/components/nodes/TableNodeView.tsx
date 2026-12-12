import React, { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Eraser,
  GripVertical,
  Heading,
  Move,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type {
  RichTextParagraph,
  SpellcheckLanguage,
  TableCellData,
  TableObject,
} from '../../types/whiteboard';
import {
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
  clearTableCellsContent,
  getTableDefaultRunStyle,
  normalizarTabla,
  pasteTabularTextIntoTable,
  recomputeTableOuterSize,
  removeTableCol,
  removeTableRow,
  updateTableCellParagraphs,
} from '../../utils/tableUtils';
import {
  type ActiveInlineEquationSession,
  type InlineEquationRequest,
  RichTextEditor,
  type RichTextEditorHandle,
  RichTextViewer,
} from '../RichTextEditor';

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
          className="w-full h-full min-h-[76px] rounded-md border border-amber-500/60 bg-amber-50/95 dark:bg-amber-950/90 text-amber-900 dark:text-amber-100 p-3 flex flex-col items-start justify-center gap-2 shadow-sm text-xs"
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
            <span>Error al mostrar esta tabla</span>
          </div>
          <p className="text-[11px] opacity-85">
            La tabla contiene datos incompatibles. El resto de la pizarra sigue operativa.
          </p>
          <button
            type="button"
            onClick={() => this.props.onRepair(this.props.objectId)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-medium transition-colors"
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
  resolveDisplayColor: (color: string) => string;
  onSelectObject: () => void;
  onStartDragObject: (e: React.PointerEvent) => void;
  onSetEditingCell: (cell: TableCellCoord | null) => void;
  onSelectedCellsChange?: (tableId: string, cells: TableCellCoord[]) => void;
  onUpdateTable: (nextTable: TableObject, recordHistory: boolean) => void;
  onCommitTableWithSnapshot: (snapshotBefore: TableObject, nextTable: TableObject) => void;
  onDeleteTable: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  dockBarBottom?: boolean;
  // V1.11.10-5 & V1.11.10-7: Conexión de celdas con cinta superior y editor de ecuaciones
  onRequestEquationEditor?: (req: InlineEquationRequest) => void;
  onActiveInlineEquationChange?: (session: ActiveInlineEquationSession | null) => void;
  onSelectionSummaryChange?: (summary: SelectionStyleSummary) => void;
}

// V1.11.10-1: Celda individual memorizada para que editar una celda no redibuje las demás
interface TableCellViewProps {
  rIdx: number;
  cIdx: number;
  cell: TableCellData;
  rowH: number;
  colW: number;
  isHeader: boolean;
  isSelected: boolean;
  isEditingThisCell: boolean;
  isCellInSelection: boolean;
  headerBg: string;
  defaults: ResolvedTextRunStyle;
  activeLang: SpellcheckLanguage;
  spellcheckEnabled: boolean;
  activeCellEditorRef?: React.RefObject<RichTextEditorHandle | null>;
  resolveCellTextColor: (color: string) => string;
  onCellPointerDown: (rIdx: number, cIdx: number, e: React.PointerEvent<HTMLTableCellElement>) => void;
  onCellPointerEnter: (rIdx: number, cIdx: number) => void;
  onCellDoubleClick: (rIdx: number, cIdx: number, e: React.MouseEvent<HTMLTableCellElement>) => void;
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
  isHeader,
  isSelected,
  isEditingThisCell,
  isCellInSelection,
  headerBg,
  defaults,
  activeLang,
  spellcheckEnabled,
  activeCellEditorRef,
  resolveCellTextColor,
  onCellPointerDown,
  onCellPointerEnter,
  onCellDoubleClick,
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
  const paragraphs = useMemo(
    () => normalizarContenidoTexto(cell?.paragraphs, defaults, safeAlign, listStyle),
    [cell?.paragraphs, defaults, safeAlign, listStyle]
  );
  const compactTight = rowH < 28 || colW < 48;
  const compactScale = compactTight
    ? Math.max(0.4, Math.min(1, rowH / 28, colW / 44))
    : 1;

  // V1.11.10-8: Relleno individual de celda con precedencia sobre encabezado
  const cellFill = cell?.backgroundColor
    ? cell.backgroundColor === 'transparent'
      ? 'transparent'
      : cell.backgroundColor
    : isHeader
    ? headerBg
    : 'transparent';

  const justifyContent =
    vAlign === 'middle' ? 'center' : vAlign === 'bottom' ? 'flex-end' : 'flex-start';

  return (
    <td
      onPointerDown={(e) => onCellPointerDown(rIdx, cIdx, e)}
      onPointerEnter={() => onCellPointerEnter(rIdx, cIdx)}
      onDoubleClick={(e) => onCellDoubleClick(rIdx, cIdx, e)}
      data-table-cell={`${rIdx}:${cIdx}`}
      className="relative align-top p-0"
      style={{
        border: 'none',
        padding: 0,
        backgroundColor: cellFill,
        width: colW,
        height: rowH,
        boxSizing: 'border-box',
      }}
    >
      {/* V1.11.10-5: Resaltado de selección de celda con color de acento excluido de exportaciones */}
      {isSelected && isCellInSelection && !isEditingThisCell && (
        <div
          data-export-ignore="true"
          className="pointer-events-none absolute inset-0 table-cell-selected-highlight z-10"
        />
      )}

      <div
        className="w-full flex flex-col overflow-hidden"
        style={{
          height: rowH,
          maxHeight: rowH,
          justifyContent,
        }}
      >
        <div data-table-cell-measure="1" className="w-full">
          {isEditingThisCell ? (
            // V1.11.10-7: Sin barra flotante oscura; usa la cinta superior unificada con listas y Ecuación
            <RichTextEditor
              ref={activeCellEditorRef}
              paragraphs={paragraphs}
              defaults={defaults}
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
                onChangeCellParagraphs(rIdx, cIdx, nextParas, defaults, recordHistory)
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
              defaults={defaults}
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

// OPT: 2.6 — Vista interactiva de tabla memorizada cuando sus props no cambian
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
  resolveDisplayColor,
  onSelectObject,
  onStartDragObject,
  onSetEditingCell,
  onSelectedCellsChange,
  onUpdateTable,
  onCommitTableWithSnapshot,
  onDeleteTable,
  onUndo,
  onRedo,
  dockBarBottom = false,
  onRequestEquationEditor,
  onActiveInlineEquationChange,
  onSelectionSummaryChange,
}) => {
  // Normaliza antes de cada renderizado para blindar filas irregulares o datos incompletos
  const table = useMemo(() => normalizarTabla(obj), [obj]);

  // V1.11.10-5: Selección soporta clic, arrastre rectangular, Shift+clic y Ctrl/Cmd+clic no contiguo
  const [selectedCoords, setSelectedCoords] = useState<TableCellCoord[]>([]);
  const [anchorCell, setAnchorCell] = useState<TableCellCoord | null>(null);
  const [isSelectingRange, setIsSelectingRange] = useState(false);

  // V1.11.10-9: Resaltado azul solo mientras el cursor pasa o arrastra sobre un divisor activo
  const [hoveredDivider, setHoveredDivider] = useState<{ kind: 'col' | 'row'; index: number } | null>(null);
  const [activeDivider, setActiveDivider] = useState<{ kind: 'col' | 'row'; index: number } | null>(null);

  const rowRefs = useRef<(HTMLTableRowElement | null)[]>([]);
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

  const onSelectObjectRef = useRef(onSelectObject);
  onSelectObjectRef.current = onSelectObject;
  const onSetEditingCellRef = useRef(onSetEditingCell);
  onSetEditingCellRef.current = onSetEditingCell;
  const onUpdateTableRef = useRef(onUpdateTable);
  onUpdateTableRef.current = onUpdateTable;
  const onSelectedCellsChangeRef = useRef(onSelectedCellsChange);
  onSelectedCellsChangeRef.current = onSelectedCellsChange;

  // Limpia selección interna de celdas y divisores al deseleccionar el objeto tabla
  useEffect(() => {
    if (!isSelected) {
      setSelectedCoords([]);
      setAnchorCell(null);
      setIsSelectingRange(false);
      setHoveredDivider(null);
      setActiveDivider(null);
    }
  }, [isSelected]);

  // Limpia selección de celdas cuando el usuario pulsa Esc sin estar editando una celda
  useEffect(() => {
    if (clearSelectionVersion > 0) {
      setSelectedCoords([]);
      setAnchorCell(null);
      setIsSelectingRange(false);
    }
  }, [clearSelectionVersion]);

  // Cuando cambia dimensiones (p.ej. eliminar fila/columna), depurar coordenadas fuera de rango
  useEffect(() => {
    setSelectedCoords((prev) => {
      const next = dedupeCoords(prev, table.rows, table.cols);
      return next.length === prev.length ? prev : next;
    });
    if (anchorCell && (anchorCell.r >= table.rows || anchorCell.c >= table.cols)) {
      setAnchorCell(null);
    }
  }, [table.rows, table.cols, anchorCell]);

  // Al entrar a editar una celda concreta, reflejarla como selección actual
  useEffect(() => {
    if (activeEditingCell) {
      setAnchorCell(activeEditingCell);
      setSelectedCoords([activeEditingCell]);
    }
  }, [activeEditingCell]);

  // Finaliza selección por arrastre de celdas al soltar el botón en cualquier lugar
  useEffect(() => {
    if (!isSelectingRange) return;
    const onUp = () => {
      setIsSelectingRange(false);
      dragBaseCoordsRef.current = [];
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isSelectingRange]);

  // V1.11.10-5: Sincroniza celdas seleccionadas hacia el panel de propiedades
  const effectiveSelectedCells: TableCellCoord[] = useMemo(() => {
    if (activeEditingCell) return [activeEditingCell];
    return selectedCoords;
  }, [activeEditingCell, selectedCoords]);

  useEffect(() => {
    onSelectedCellsChangeRef.current?.(table.id, isSelected ? effectiveSelectedCells : []);
  }, [table.id, isSelected, effectiveSelectedCells]);

  // V1.11.10-5: Auto-expande la fila solo cuando su contenido real (texto, lista o KaTeX) supera rowHeights[rIdx]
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

  // V1.11.10-5 / V1.11.10-7: Al editar, aplicar formato por lotes o cambiar listas/tipografía, expandir filas si el contenido crece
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

  const primaryCell: TableCellCoord | null =
    activeEditingCell || anchorCell || effectiveSelectedCells[0] || null;
  const activeLang: SpellcheckLanguage = table.lang ?? defaultSpellcheckLang;

  // V1.11.10-1: Estilos base memorizados para conservar referencias estables entre celdas no editadas
  const headerDefaults = useMemo(
    () => getTableDefaultRunStyle(table, true),
    [table.fontFamily, table.fontSize, table.color]
  );
  const bodyDefaults = useMemo(
    () => getTableDefaultRunStyle(table, false),
    [table.fontFamily, table.fontSize, table.color]
  );

  // Paleta de tabla adaptada dinámicamente al tema activo y al color actual del lienzo
  const tableBg = isDarkSurface
    ? 'rgba(15, 23, 42, 0.82)'
    : 'rgba(255, 255, 255, 0.94)';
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

  // Mide la altura mínima real de contenido en una fila para evitar recortar texto al estrechar filas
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

  // V1.11.10-9: Arrastre fluido con rAF para ajustar únicamente la columna seleccionada
  const startColResize = (e: React.PointerEvent, colIdx: number) => {
    if (locked) return;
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
      if (dividerRafRef.current !== null) {
        cancelAnimationFrame(dividerRafRef.current);
        dividerRafRef.current = null;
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

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // V1.11.10-9: Arrastre fluido con rAF para ajustar únicamente la fila seleccionada respetando su contenido
  const startRowResize = (e: React.PointerEvent, rowIdx: number) => {
    if (locked) return;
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
      if (dividerRafRef.current !== null) {
        cancelAnimationFrame(dividerRafRef.current);
        dividerRafRef.current = null;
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

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // Mueve la edición a otra celda concreta (y selecciona también su coordenada)
  const focusCellEditor = (r: number, c: number) => {
    const clampedR = Math.max(0, Math.min(tableRef.current.rows - 1, r));
    const clampedC = Math.max(0, Math.min(tableRef.current.cols - 1, c));
    const coord = { r: clampedR, c: clampedC };
    setAnchorCell(coord);
    setSelectedCoords([coord]);
    onSetEditingCell(coord);
  };

  // Maneja navegación con Tab, Shift+Tab, Enter y flechas dentro de la celda activa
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

    return false;
  }, []);

  // V1.11.10-5: Manejadores estables con soporte de clic, arrastre rectangular, Shift+clic y Ctrl/Cmd+clic
  const handleCellPointerDown = useCallback(
    (rIdx: number, cIdx: number, e: React.PointerEvent<HTMLTableCellElement>) => {
      if (lockedRef.current) return;
      if (!isSelectedRef.current) return;
      const curEdit = activeEditingCellRef.current;
      if (curEdit?.r === rIdx && curEdit?.c === cIdx) {
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      const curTable = tableRef.current;
      const coord: TableCellCoord = { r: rIdx, c: cIdx };
      const isCtrlToggle = e.ctrlKey || e.metaKey;

      onSetEditingCellRef.current(null);

      if (e.shiftKey && anchorCellRef.current) {
        const rect = buildRectCoords(anchorCellRef.current, coord, curTable.rows, curTable.cols);
        if (isCtrlToggle) {
          setSelectedCoords(dedupeCoords([...selectedCoordsRef.current, ...rect], curTable.rows, curTable.cols));
        } else {
          setSelectedCoords(rect);
        }
        setIsSelectingRange(false);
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
    []
  );

  const handleCellPointerEnter = useCallback((rIdx: number, cIdx: number) => {
    if (isSelectingRangeRef.current && !lockedRef.current && anchorCellRef.current) {
      const curTable = tableRef.current;
      setSelectedCoords(
        buildRectCoords(anchorCellRef.current, { r: rIdx, c: cIdx }, curTable.rows, curTable.cols)
      );
    }
  }, []);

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

  const handleCellChangeLang = useCallback((nextLang: SpellcheckLanguage) => {
    onUpdateTableRef.current({ ...tableRef.current, lang: nextLang }, false);
  }, []);

  const handleCellChangeParagraphs = useCallback(
    (
      rIdx: number,
      cIdx: number,
      nextParas: RichTextParagraph[],
      cellDefaults: ResolvedTextRunStyle,
      recordHistory: boolean
    ) => {
      const updated = updateTableCellParagraphs(
        tableRef.current,
        rIdx,
        cIdx,
        nextParas,
        cellDefaults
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

  // Maneja borrado de contenido cuando hay varias celdas seleccionadas fuera del modo de escritura
  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (activeEditingCell) return;
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      effectiveSelectedCells.length > 0 &&
      !locked
    ) {
      e.preventDefault();
      e.stopPropagation();
      onUpdateTable(clearTableCellsContent(table, effectiveSelectedCells), true);
    }
  };

  const isOnLastCell =
    Boolean(activeEditingCell) &&
    activeEditingCell?.r === table.rows - 1 &&
    activeEditingCell?.c === table.cols - 1;

  // V1.11.10-6 & V1.11.10-10: Coordenadas acumuladas exactas de columnas y filas para rejilla SVG contenida y divisores
  const { colOffsets, rowOffsets } = useMemo(() => {
    const cOff: number[] = [0];
    let accX = 0;
    for (let c = 0; c < table.cols; c++) {
      accX += table.colWidths[c] ?? TABLE_RESIZE_MIN_COL_WIDTH;
      cOff.push(accX);
    }
    const rOff: number[] = [0];
    let accY = 0;
    for (let r = 0; r < table.rows; r++) {
      accY += table.rowHeights[r] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
      rOff.push(accY);
    }
    return { colOffsets: cOff, rowOffsets: rOff };
  }, [table.colWidths, table.cols, table.rowHeights, table.rows]);

  const colPositions = colOffsets.slice(1);
  const rowPositions = rowOffsets.slice(1);

  return (
    <div
      tabIndex={isSelected ? 0 : -1}
      onKeyDown={handleContainerKeyDown}
      className="relative w-full h-full select-none outline-none"
    >
      {/* Asidero superior izquierdo para arrastrar toda la tabla incluso cuando está seleccionada */}
      {isSelected && !locked && (
        <div
          data-export-ignore="true"
          onPointerDown={(e) => {
            e.stopPropagation();
            onSetEditingCell(null);
            onStartDragObject(e);
          }}
          title="Mover tabla"
          className="absolute -left-6 top-0 w-5 h-6 rounded-l border border-r-0 border-blue-600 bg-blue-600 text-white flex items-center justify-center cursor-grab active:cursor-grabbing shadow-xs z-30"
        >
          <GripVertical className="w-3 h-3" />
        </div>
      )}

      {/* Mini barra contextual compacta de estructura de tabla (se oculta al escribir en una celda para no tapar filas vecinas) */}
      {isSelected && !locked && !activeEditingCell && (
        <div
          data-export-ignore="true"
          onPointerDown={(e) => e.stopPropagation()}
          className={`no-print absolute ${
            dockBarBottom ? 'top-full mt-2' : '-top-11'
          } left-0 flex items-center gap-1 px-2 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 shadow-xl z-40 whitespace-nowrap text-[11px] text-slate-800 dark:text-slate-100`}
        >
          <button
            type="button"
            onPointerDown={(e) => {
              e.stopPropagation();
              onSetEditingCell(null);
              onStartDragObject(e);
            }}
            title="Arrastrar tabla"
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800 cursor-grab active:cursor-grabbing"
          >
            <Move className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            disabled={table.rows >= TABLE_MAX_ROWS}
            onClick={() => {
              const targetR = primaryCell ? primaryCell.r + 1 : table.rows;
              onUpdateTable(addTableRow(table, targetR), true);
            }}
            title="Agregar fila"
            className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 font-medium inline-flex items-center gap-0.5"
          >
            <Plus className="w-3 h-3" />
            Fila
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            disabled={table.rows <= 1}
            onClick={() => {
              const targetR = primaryCell ? primaryCell.r : table.rows - 1;
              onSetEditingCell(null);
              setAnchorCell(null);
              setSelectedCoords([]);
              onUpdateTable(removeTableRow(table, targetR), true);
            }}
            title="Eliminar fila actual"
            className="px-1.5 py-0.5 rounded hover:bg-red-50 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 disabled:opacity-40 font-medium"
          >
            -Fila
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            disabled={table.cols >= TABLE_MAX_COLS}
            onClick={() => {
              const targetC = primaryCell ? primaryCell.c + 1 : table.cols;
              onUpdateTable(addTableCol(table, targetC), true);
            }}
            title="Agregar columna"
            className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 font-medium inline-flex items-center gap-0.5"
          >
            <Plus className="w-3 h-3" />
            Col
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            disabled={table.cols <= 1}
            onClick={() => {
              const targetC = primaryCell ? primaryCell.c : table.cols - 1;
              onSetEditingCell(null);
              setAnchorCell(null);
              setSelectedCoords([]);
              onUpdateTable(removeTableCol(table, targetC), true);
            }}
            title="Eliminar columna actual"
            className="px-1.5 py-0.5 rounded hover:bg-red-50 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 disabled:opacity-40 font-medium"
          >
            -Col
          </button>

          <span className="w-px h-4 bg-slate-200 dark:bg-slate-700" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onUpdateTable({ ...table, hasHeaderRow: !table.hasHeaderRow }, true)
            }
            title="Activar o desactivar fila de encabezado"
            className={`px-1.5 py-0.5 rounded inline-flex items-center gap-1 font-medium ${
              table.hasHeaderRow
                ? 'bg-blue-600 text-white'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Heading className="w-3 h-3" />
            Encab.
          </button>

          {effectiveSelectedCells.length > 0 && (
            <>
              <span className="w-px h-4 bg-slate-200 dark:bg-slate-700" />
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  onUpdateTable(clearTableCellsContent(table, effectiveSelectedCells), true)
                }
                title={`Vaciar contenido de ${effectiveSelectedCells.length} celda(s)`}
                className="px-1.5 py-0.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-0.5"
              >
                <Eraser className="w-3 h-3" />
                Vaciar
              </button>
            </>
          )}

          <span className="w-px h-4 bg-slate-200 dark:bg-slate-700" />
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onDeleteTable}
            title="Eliminar tabla (Supr)"
            className="p-1 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Aviso discreto cuando el cursor está en la última celda indicando que Tab agrega una fila */}
      {isSelected && isOnLastCell && !locked && table.rows < TABLE_MAX_ROWS && (
        <div
          data-export-ignore="true"
          className="no-print absolute -bottom-6 right-0 px-2 py-0.5 rounded bg-slate-900/90 text-white text-[10px] shadow pointer-events-none whitespace-nowrap z-30"
        >
          Pulsa Tab para agregar una fila nueva
        </div>
      )}

      {/* V1.11.10-6 & V1.11.10-10: Contenedor recortado al tamaño exacto + cuadrícula SVG compartida */}
      <div
        className="relative box-border overflow-hidden"
        style={{
          width: table.width,
          height: table.height,
          backgroundColor: tableBg,
        }}
      >
        <table
          className="border-collapse table-fixed"
          style={{
            width: table.width,
            height: table.height,
            border: 'none',
            borderSpacing: 0,
          }}
        >
          <colgroup>
            {table.colWidths.map((w, cIdx) => (
              <col key={cIdx} style={{ width: w }} />
            ))}
          </colgroup>
          <tbody>
            {table.cells.map((row, rIdx) => {
              const isHeader = table.hasHeaderRow && rIdx === 0;
              const rowH = table.rowHeights[rIdx] ?? TABLE_RESIZE_MIN_ROW_HEIGHT;
              return (
                <tr
                  key={rIdx}
                  ref={(el) => {
                    rowRefs.current[rIdx] = el;
                  }}
                  style={{ height: rowH }}
                >
                  {row.map((cell, cIdx) => {
                    const isEditingThisCell =
                      activeEditingCell?.r === rIdx && activeEditingCell?.c === cIdx;
                    const isCellInSelection = selectedCellSet.has(`${rIdx}:${cIdx}`);
                    const defaults = isHeader ? headerDefaults : bodyDefaults;
                    const colW = table.colWidths[cIdx] ?? TABLE_RESIZE_MIN_COL_WIDTH;

                    return (
                      <TableCellView
                        key={cell?.id || `${rIdx}-${cIdx}`}
                        rIdx={rIdx}
                        cIdx={cIdx}
                        cell={cell}
                        rowH={rowH}
                        colW={colW}
                        isHeader={isHeader}
                        isSelected={isSelected}
                        isEditingThisCell={isEditingThisCell}
                        isCellInSelection={isCellInSelection}
                        headerBg={headerBg}
                        defaults={defaults}
                        activeLang={activeLang}
                        spellcheckEnabled={spellcheckEnabled}
                        activeCellEditorRef={isEditingThisCell ? activeCellEditorRef : undefined}
                        resolveCellTextColor={resolveCellTextColor}
                        onCellPointerDown={handleCellPointerDown}
                        onCellPointerEnter={handleCellPointerEnter}
                        onCellDoubleClick={handleCellDoubleClick}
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

        {/* Capa vectorial de bordes compartidos contenida exactamente dentro del marco */}
        <svg
          width={table.width}
          height={table.height}
          viewBox={`0 0 ${table.width} ${table.height}`}
          className="pointer-events-none absolute inset-0 z-10"
        >
          {/* Aristas horizontales (r = 0..rows, c = 0..cols-1) */}
          {Array.from({ length: table.rows + 1 }).map((_, r) =>
            Array.from({ length: table.cols }).map((__, c) => {
              const edge = table.hBorders?.[`${r}:${c}`];
              if (edge?.style === 'none') return null;
              const isOuter = r === 0 || r === table.rows;
              const strokeW = edge?.width ?? (isOuter ? 1.5 : 1);
              const strokeStyle = edge?.style ?? 'solid';
              const strokeColor = edge?.color
                ? resolveDisplayColor(edge.color)
                : borderColor;
              const yRaw = rowOffsets[r] ?? table.height;
              const y =
                r === 0
                  ? Math.min(strokeW / 2, 1.5)
                  : r === table.rows
                  ? table.height - Math.min(strokeW / 2, 1.5)
                  : yRaw;
              return (
                <line
                  key={`hb-${r}-${c}`}
                  x1={colOffsets[c]}
                  y1={y}
                  x2={colOffsets[c + 1]}
                  y2={y}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={borderDashArray(strokeStyle, strokeW)}
                  strokeLinecap={strokeStyle === 'dotted' ? 'round' : 'butt'}
                />
              );
            })
          )}
          {/* Aristas verticales (r = 0..rows-1, c = 0..cols) */}
          {Array.from({ length: table.rows }).map((_, r) =>
            Array.from({ length: table.cols + 1 }).map((__, c) => {
              const edge = table.vBorders?.[`${r}:${c}`];
              if (edge?.style === 'none') return null;
              const isOuter = c === 0 || c === table.cols;
              const strokeW = edge?.width ?? (isOuter ? 1.5 : 1);
              const strokeStyle = edge?.style ?? 'solid';
              const strokeColor = edge?.color
                ? resolveDisplayColor(edge.color)
                : borderColor;
              const xRaw = colOffsets[c] ?? table.width;
              const x =
                c === 0
                  ? Math.min(strokeW / 2, 1.5)
                  : c === table.cols
                  ? table.width - Math.min(strokeW / 2, 1.5)
                  : xRaw;
              return (
                <line
                  key={`vb-${r}-${c}`}
                  x1={x}
                  y1={rowOffsets[r]}
                  x2={x}
                  y2={rowOffsets[r + 1]}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={borderDashArray(strokeStyle, strokeW)}
                  strokeLinecap={strokeStyle === 'dotted' ? 'round' : 'butt'}
                />
              );
            })
          )}
        </svg>
      </div>

      {/* V1.11.10-9: Divisores de columnas y filas con línea azul visible solo durante hover o arrastre */}
      {isSelected && !locked && (
        <div
          data-export-ignore="true"
          onPointerLeave={() => {
            if (!activeDivider) setHoveredDivider(null);
          }}
          className="pointer-events-none absolute inset-0 z-20"
        >
          {colPositions.map((xPos, colIdx) => {
            const isHighlighted =
              (activeDivider?.kind === 'col' && activeDivider.index === colIdx) ||
              (!activeDivider && hoveredDivider?.kind === 'col' && hoveredDivider.index === colIdx);
            return (
              <div
                key={`col-res-${colIdx}`}
                onPointerDown={(e) => startColResize(e, colIdx)}
                onPointerEnter={() => setHoveredDivider({ kind: 'col', index: colIdx })}
                onPointerLeave={() => {
                  setHoveredDivider((cur) =>
                    cur?.kind === 'col' && cur.index === colIdx ? null : cur
                  );
                }}
                title="Arrastrar para ajustar ancho de columna"
                style={{ left: xPos - 3, top: 0, width: 6, height: table.height }}
                className="pointer-events-auto absolute cursor-col-resize bg-transparent flex justify-center"
              >
                {isHighlighted && (
                  <div className="h-full w-[2px] bg-blue-500 pointer-events-none" />
                )}
              </div>
            );
          })}
          {rowPositions.map((yPos, rowIdx) => {
            const isHighlighted =
              (activeDivider?.kind === 'row' && activeDivider.index === rowIdx) ||
              (!activeDivider && hoveredDivider?.kind === 'row' && hoveredDivider.index === rowIdx);
            return (
              <div
                key={`row-res-${rowIdx}`}
                onPointerDown={(e) => startRowResize(e, rowIdx)}
                onPointerEnter={() => setHoveredDivider({ kind: 'row', index: rowIdx })}
                onPointerLeave={() => {
                  setHoveredDivider((cur) =>
                    cur?.kind === 'row' && cur.index === rowIdx ? null : cur
                  );
                }}
                title="Arrastrar para ajustar alto de fila"
                style={{ left: 0, top: yPos - 3, width: table.width, height: 6 }}
                className="pointer-events-auto absolute cursor-row-resize bg-transparent flex items-center"
              >
                {isHighlighted && (
                  <div className="w-full h-[2px] bg-blue-500 pointer-events-none" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
