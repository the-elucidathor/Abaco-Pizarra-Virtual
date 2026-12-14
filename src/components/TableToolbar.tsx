// V1.11.17: Editor de tablas compacto de 4 zonas, adaptable a los 9 temas vía variables CSS
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Clipboard,
  Combine,
  Copy,
  CopyPlus,
  Eraser,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Grid3X3,
  HelpCircle,
  Highlighter,
  Maximize2,
  MoreVertical,
  PaintRoller,
  Pin,
  Plus,
  Printer,
  Redo2,
  Ruler,
  Scissors,
  Search,
  Sparkles,
  Split,
  Strikethrough,
  Table2,
  Trash2,
  Undo2,
  WrapText,
  X,
} from 'lucide-react';
import type {
  TableBorderLineStyle,
  TableBorderPresetId,
  TableCellRangeRef,
  TableConditionOperator,
  TableConditionalRule,
  TableFilterOperator,
  TableNumberFormatKind,
  TableObject,
  TablePresetId,
  TablePrintConfig,
  TableVerticalAlign,
  TextAlign,
  TextFontFamily,
} from '../types/whiteboard';
import { type TableCellCoord, type TableCellsBatchSummary } from '../utils/tableUtils';
import {
  colIndexToLetters,
  formatCellRef,
  formatRangeRef,
  parseCellRefToken,
  parseNumericFromText,
} from '../utils/tableFormulaEngine';
import { TEXT_FONT_OPTIONS } from '../utils/textFonts';
import { ColorSwatchPicker } from './ColorSwatchPicker';
import { FontSizeInput } from './FontSizeInput';

export interface TableToolbarProps {
  table: TableObject;
  selectedCells: TableCellCoord[];
  activeCell: TableCellCoord | null;
  editingCell: TableCellCoord | null;
  summary: TableCellsBatchSummary;
  canUndo: boolean;
  canRedo: boolean;
  canPasteCells: boolean;
  formatPainterActive: boolean;
  findOpenRequestVersion?: number;
  documentName?: string;
  zoomPercent?: number;
  customSwatches?: string[];
  onUpdateCustomSwatches?: (next: string[]) => void;

  // Edición y portapapeles
  onUndo: () => void;
  onRedo: () => void;
  onCutCells: () => void;
  onCopyCells: () => void;
  onPasteCells: () => void;
  onToggleFormatPainter: () => void;
  onClearCells: () => void;
  onSelectMatches: (matches: TableCellCoord[]) => void;
  onSelectCellRange?: (coords: TableCellCoord[]) => void;

  // Barra de fórmulas
  onCommitCellFormulaOrValue: (r: number, c: number, rawValue: string) => void;
  onCancelFormulaEdit?: () => void;

  // Zoom del tablero / tabla
  onSetZoomPercent?: (pct: number) => void;
  onZoomReset?: () => void;

  // Filas y columnas + control numérico de tamaño
  onInsertRow: (where: 'above' | 'below') => void;
  onInsertCol: (where: 'left' | 'right') => void;
  onDeleteSelectedRows: () => void;
  onDeleteSelectedCols: () => void;
  onSetColWidth: (colIdx: number, widthPx: number) => void;
  onSetRowHeight: (rowIdx: number, heightPx: number) => void;
  onSetColsWidth?: (colIndices: number[], widthPx: number) => void;
  onSetRowsHeight?: (rowIndices: number[], heightPx: number) => void;
  onAutoFitCol: (colIdx: number) => void;
  onAutoFitRow: (rowIdx: number) => void;
  onAutoFitAll?: () => void;
  onSetAutoFitContent?: (enabled: boolean) => void;
  onHideRows: () => void;
  onShowAllRows: () => void;
  onHideCols: () => void;
  onShowAllCols: () => void;
  onMoveRow: (delta: -1 | 1) => void;
  onMoveCol: (delta: -1 | 1) => void;

  // Formato y estilo
  onApplyStylePatch: (patch: {
    fontFamily?: TextFontFamily;
    fontSize?: number;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    color?: string;
  }) => void;
  onStepFontSize: (delta: number) => void;
  onApplyAlign: (align: TextAlign) => void;
  onApplyVerticalAlign: (vAlign: TableVerticalAlign) => void;
  onToggleWrapText: () => void;
  onApplyFillColor: (color: string) => void;

  // Fusión, bordes y formato numérico
  onMergeCells: () => void;
  onUnmergeCells: () => void;
  onApplyBorderPreset: (
    preset: TableBorderPresetId,
    opts?: { color?: string; style?: TableBorderLineStyle; width?: number }
  ) => void;
  onSetNumberFormat: (kind: TableNumberFormatKind) => void;
  onStepDecimals: (delta: 1 | -1) => void;
  onToggleThousands: () => void;

  // Datos y análisis
  onSortColumn: (direction: 'asc' | 'desc') => void;
  onApplyFilter: (col: number, operator: TableFilterOperator, value: string) => void;
  onClearFilters: () => void;
  onSetFrozenPanes: (frozenRows: number, frozenCols: number) => void;
  onAddConditionalRule: (rule: Omit<TableConditionalRule, 'id'>) => void;
  onRemoveConditionalRule: (id: string) => void;
  onDuplicateRange: () => void;
  onDuplicateTable: () => void;

  // Estructura, apariencia e impresión PDF
  onReplaceTableMutation: (nextTable: TableObject, recordHistory?: boolean) => void;
  onCreateNewTable: (rows: number, cols: number) => void;
  onRenameTable: (name: string) => void;
  onApplyPreset: (preset: TablePresetId) => void;
  onToggleGridlines: () => void;
  onToggleHeaderRow: () => void;
  onUpdatePrintConfig: (patch: Partial<TablePrintConfig>) => void;
  onExportTablePdf: () => void;
  onFinishCellEdit?: () => void;
}

type TopMenuKey =
  | 'archivo'
  | 'editar'
  | 'ver'
  | 'insertar'
  | 'formato'
  | 'datos'
  | 'herramientas'
  | 'ayuda';

type OpenPopoverKey =
  | null
  | `menu:${TopMenuKey}`
  | 'find'
  | 'zoom'
  | 'numFmt'
  | 'borders'
  | 'hAlign'
  | 'vAlign'
  | 'sort'
  | 'filter'
  | 'overflow'
  | 'sizeControl'
  | 'freeze'
  | 'cond'
  | 'tableSetup'
  | 'newTable'
  | 'print'
  | 'nameBox'
  | 'help';

const NUMBER_FORMAT_OPTIONS: { value: TableNumberFormatKind; label: string; hint: string }[] = [
  { value: 'general', label: 'General', hint: 'Automático' },
  { value: 'number', label: 'Número', hint: '1,234' },
  { value: 'decimal', label: 'Decimal', hint: '1,234.00' },
  { value: 'percent', label: 'Porcentaje', hint: '12.0 %' },
  { value: 'currency', label: 'Moneda', hint: '$1,234.00' },
  { value: 'date', label: 'Fecha', hint: 'dd/mm/aaaa' },
  { value: 'text', label: 'Texto', hint: 'Literal' },
];

const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200];

const TOP_MENU_ITEMS: { key: TopMenuKey; label: string }[] = [
  { key: 'archivo', label: 'Archivo' },
  { key: 'editar', label: 'Editar' },
  { key: 'ver', label: 'Ver' },
  { key: 'insertar', label: 'Insertar' },
  { key: 'formato', label: 'Formato' },
  { key: 'datos', label: 'Datos' },
  { key: 'herramientas', label: 'Herramientas' },
  { key: 'ayuda', label: 'Ayuda' },
];

export const TableToolbar: React.FC<TableToolbarProps> = ({
  table,
  selectedCells,
  activeCell,
  editingCell,
  summary,
  canUndo,
  canRedo,
  canPasteCells,
  formatPainterActive,
  findOpenRequestVersion = 0,
  documentName,
  zoomPercent = 100,
  customSwatches,
  onUpdateCustomSwatches,
  onUndo,
  onRedo,
  onCutCells,
  onCopyCells,
  onPasteCells,
  onToggleFormatPainter,
  onClearCells,
  onSelectMatches,
  onSelectCellRange,
  onCommitCellFormulaOrValue,
  onCancelFormulaEdit,
  onSetZoomPercent,
  onZoomReset,
  onInsertRow,
  onInsertCol,
  onDeleteSelectedRows,
  onDeleteSelectedCols,
  onSetColWidth,
  onSetRowHeight,
  onSetColsWidth,
  onSetRowsHeight,
  onAutoFitCol,
  onAutoFitRow,
  onAutoFitAll,
  onSetAutoFitContent,
  onHideRows,
  onShowAllRows,
  onHideCols,
  onShowAllCols,
  onMoveRow,
  onMoveCol,
  onApplyStylePatch,
  onStepFontSize,
  onApplyAlign,
  onApplyVerticalAlign,
  onToggleWrapText,
  onApplyFillColor,
  onMergeCells,
  onUnmergeCells,
  onApplyBorderPreset,
  onSetNumberFormat,
  onStepDecimals,
  onToggleThousands,
  onSortColumn,
  onApplyFilter,
  onClearFilters,
  onSetFrozenPanes,
  onAddConditionalRule,
  onRemoveConditionalRule,
  onDuplicateRange,
  onDuplicateTable,
  onReplaceTableMutation,
  onCreateNewTable,
  onRenameTable,
  onApplyPreset,
  onToggleGridlines,
  onToggleHeaderRow,
  onUpdatePrintConfig,
  onExportTablePdf,
  onFinishCellEdit,
}) => {
  const [openMenu, setOpenMenu] = useState<OpenPopoverKey>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const primaryCoord: TableCellCoord = useMemo(() => {
    if (editingCell) return editingCell;
    if (activeCell) return activeCell;
    if (selectedCells.length > 0) return selectedCells[0];
    return { r: 0, c: 0 };
  }, [editingCell, activeCell, selectedCells]);

  const effectiveBounds = useMemo((): TableCellRangeRef => {
    if (selectedCells.length === 0) {
      return {
        r1: primaryCoord.r,
        c1: primaryCoord.c,
        r2: primaryCoord.r,
        c2: primaryCoord.c,
      };
    }
    let r1 = Infinity;
    let c1 = Infinity;
    let r2 = -Infinity;
    let c2 = -Infinity;
    for (const pt of selectedCells) {
      if (pt.r < r1) r1 = pt.r;
      if (pt.c < c1) c1 = pt.c;
      if (pt.r > r2) r2 = pt.r;
      if (pt.c > c2) c2 = pt.c;
    }
    return { r1, c1, r2, c2 };
  }, [selectedCells, primaryCoord]);

  const selectedColIndices = useMemo(() => {
    const s = new Set<number>();
    for (const pt of selectedCells) s.add(pt.c);
    if (s.size === 0) s.add(primaryCoord.c);
    return Array.from(s).sort((a, b) => a - b);
  }, [selectedCells, primaryCoord.c]);

  const selectedRowIndices = useMemo(() => {
    const s = new Set<number>();
    for (const pt of selectedCells) s.add(pt.r);
    if (s.size === 0) s.add(primaryCoord.r);
    return Array.from(s).sort((a, b) => a - b);
  }, [selectedCells, primaryCoord.r]);

  const selectionRefLabel = useMemo(() => {
    if (selectedCells.length <= 1) {
      return formatCellRef(primaryCoord.r, primaryCoord.c);
    }
    return formatRangeRef(
      effectiveBounds.r1,
      effectiveBounds.c1,
      effectiveBounds.r2,
      effectiveBounds.c2
    );
  }, [selectedCells.length, primaryCoord, effectiveBounds]);

  const activeCellObj = table.cells[primaryCoord.r]?.[primaryCoord.c];
  const activeRawValue = activeCellObj?.formula || activeCellObj?.content || '';

  // Barra de fórmulas
  const [formulaDraft, setFormulaDraft] = useState(activeRawValue);
  const [formulaDirty, setFormulaDirty] = useState(false);
  const formulaInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!formulaDirty) {
      setFormulaDraft(activeRawValue);
    }
  }, [activeRawValue, primaryCoord.r, primaryCoord.c, table.id, formulaDirty]);

  useEffect(() => {
    setFormulaDraft(activeRawValue);
    setFormulaDirty(false);
  }, [primaryCoord.r, primaryCoord.c, table.id]);

  useEffect(() => {
    if (findOpenRequestVersion > 0) {
      setOpenMenu('find');
    }
  }, [findOpenRequestVersion]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  // Edición inline de título de tabla
  const [editingTitle, setEditingTitle] = useState(false);
  const [nameDraft, setNameDraft] = useState(table.name || documentName || 'Tabla 1');
  useEffect(() => {
    setNameDraft(table.name || documentName || 'Tabla 1');
    setEditingTitle(false);
  }, [table.id, table.name, documentName]);

  // Cuadro de nombres (ir a celda/rango)
  const [nameBoxJumpDraft, setNameBoxJumpDraft] = useState(selectionRefLabel);
  useEffect(() => {
    setNameBoxJumpDraft(selectionRefLabel);
  }, [selectionRefLabel]);

  // Estados de popovers secundarios
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');
  const [findMatchCase, setFindMatchCase] = useState(false);
  const [findFeedback, setFindFeedback] = useState<string | null>(null);

  const [borderStyle, setBorderStyle] = useState<'solid' | 'dashed' | 'dotted'>('solid');
  const [borderWidth, setBorderWidth] = useState(1);
  const [borderColor, setBorderColor] = useState('#334155');

  const [filterOp, setFilterOp] = useState<TableFilterOperator>('contains');
  const [filterVal, setFilterVal] = useState('');

  const [condOp, setCondOp] = useState<TableConditionOperator>('gt');
  const [condVal1, setCondVal1] = useState('0');
  const [condVal2, setCondVal2] = useState('100');
  const [condBg, setCondBg] = useState('#fef08a');
  const [condTextColor, setCondTextColor] = useState('#713f12');
  const [condBold, setCondBold] = useState(true);

  const [hoverNewGrid, setHoverNewGrid] = useState<{ r: number; c: number }>({ r: 4, c: 4 });

  // Control numérico de ancho de columna y alto de fila (selección y toda la tabla)
  const currentColW = table.colWidths[primaryCoord.c] ?? 120;
  const currentRowH = table.rowHeights[primaryCoord.r] ?? 36;
  const avgTableColW = useMemo(() => {
    if (!table.colWidths.length) return 120;
    return Math.round(table.colWidths.reduce((a, b) => a + b, 0) / table.colWidths.length);
  }, [table.colWidths]);
  const avgTableRowH = useMemo(() => {
    if (!table.rowHeights.length) return 36;
    return Math.round(table.rowHeights.reduce((a, b) => a + b, 0) / table.rowHeights.length);
  }, [table.rowHeights]);

  const [colWInput, setColWInput] = useState(String(currentColW));
  const [rowHInput, setRowHInput] = useState(String(currentRowH));
  const [allColsWInput, setAllColsWInput] = useState(String(avgTableColW));
  const [allRowsHInput, setAllRowsHInput] = useState(String(avgTableRowH));

  useEffect(() => {
    setColWInput(String(currentColW));
  }, [currentColW, primaryCoord.c]);
  useEffect(() => {
    setRowHInput(String(currentRowH));
  }, [currentRowH, primaryCoord.r]);
  useEffect(() => {
    setAllColsWInput(String(avgTableColW));
  }, [avgTableColW]);
  useEffect(() => {
    setAllRowsHInput(String(avgTableRowH));
  }, [avgTableRowH]);

  const autoFitContent = table.autoFitContent !== false;
  const activeWrapText = activeCellObj?.wrapText !== false;
  const activeNumberKind: TableNumberFormatKind = activeCellObj?.numberFormat?.kind ?? 'general';
  const activePrintConfig: TablePrintConfig = table.printConfig || {
    orientation: 'portrait',
    marginMm: 12,
    printArea: 'all',
    scalingMode: 'fit-width',
  };

  const activeFont = summary.fontFamily;
  const activeSize = summary.fontSize;
  const activeColor = summary.color === 'mixed' ? '#0f172a' : summary.color;
  const activeFill =
    summary.backgroundColor === 'mixed'
      ? 'transparent'
      : summary.backgroundColor || 'transparent';

  const hasHiddenRows = (table.hiddenRows?.length ?? 0) > 0;
  const hasHiddenCols = (table.hiddenCols?.length ?? 0) > 0;
  const hasMergedSelected = useMemo(
    () =>
      selectedCells.some((pt) => {
        const cell = table.cells[pt.r]?.[pt.c];
        return Boolean(
          cell && ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1 || cell.mergedInto)
        );
      }),
    [selectedCells, table.cells]
  );

  const btnCls = (active?: boolean | 'mixed', outlined = false) =>
    [
      'tb-btn',
      outlined ? 'tb-btn-outlined' : '',
      active === true || active === 'mixed' ? 'tb-btn-active' : '',
    ]
      .filter(Boolean)
      .join(' ');

  const commitFormulaBar = () => {
    onCommitCellFormulaOrValue(primaryCoord.r, primaryCoord.c, formulaDraft);
    setFormulaDirty(false);
  };

  const cancelFormulaBar = () => {
    setFormulaDraft(activeRawValue);
    setFormulaDirty(false);
    onCancelFormulaEdit?.();
    formulaInputRef.current?.blur();
  };

  const jumpToRefString = (rawRef: string) => {
    if (!onSelectCellRange) return false;
    const trimmed = rawRef.trim().toUpperCase();
    if (!trimmed) return false;
    const parts = trimmed.split(':');
    if (parts.length === 1) {
      const parsed = parseCellRefToken(parts[0]);
      if (!parsed) return false;
      const r = Math.max(0, Math.min(table.rows - 1, parsed.r));
      const c = Math.max(0, Math.min(table.cols - 1, parsed.c));
      onSelectCellRange([{ r, c }]);
      return true;
    }
    if (parts.length === 2) {
      const p1 = parseCellRefToken(parts[0]);
      const p2 = parseCellRefToken(parts[1]);
      if (!p1 || !p2) return false;
      const r1 = Math.max(0, Math.min(table.rows - 1, Math.min(p1.r, p2.r)));
      const r2 = Math.max(0, Math.min(table.rows - 1, Math.max(p1.r, p2.r)));
      const c1 = Math.max(0, Math.min(table.cols - 1, Math.min(p1.c, p2.c)));
      const c2 = Math.max(0, Math.min(table.cols - 1, Math.max(p1.c, p2.c)));
      const coords: TableCellCoord[] = [];
      for (let r = r1; r <= r2; r++) {
        for (let c = c1; c <= c2; c++) {
          coords.push({ r, c });
        }
      }
      onSelectCellRange(coords);
      return true;
    }
    return false;
  };

  const populatedCellRefs = useMemo(() => {
    const out: { ref: string; preview: string; r: number; c: number }[] = [];
    for (let r = 0; r < table.rows && out.length < 18; r++) {
      for (let c = 0; c < table.cols && out.length < 18; c++) {
        const cell = table.cells[r]?.[c];
        if (!cell || cell.mergedInto) continue;
        const txt = (cell.content || cell.formula || '').trim();
        if (!txt) continue;
        out.push({
          ref: formatCellRef(r, c),
          preview: txt.slice(0, 22),
          r,
          c,
        });
      }
    }
    return out;
  }, [table.cells, table.rows, table.cols]);

  const handleFindRun = async (mode: 'find' | 'replaceOne' | 'replaceAll') => {
    if (!findQuery) return;
    const { findInTable, replaceInTable } = await import('../utils/tableUtils');
    if (mode === 'find') {
      const matches = findInTable(table, findQuery, findMatchCase);
      onSelectMatches(matches);
      setFindFeedback(
        matches.length > 0
          ? `${matches.length} coincidencia(s) encontrada(s)`
          : 'Sin coincidencias en la tabla'
      );
      return;
    }
    if (mode === 'replaceOne') {
      const matches = findInTable(table, findQuery, findMatchCase);
      const target =
        matches.find((m) => m.r === primaryCoord.r && m.c === primaryCoord.c) || matches[0];
      if (!target) {
        setFindFeedback('Sin coincidencias para reemplazar');
        return;
      }
      const res = replaceInTable(table, findQuery, replaceQuery, {
        matchCase: findMatchCase,
        targetCoord: target,
      });
      if (res.count > 0) {
        onReplaceTableMutation(res.table, true);
        setFindFeedback('1 coincidencia reemplazada');
      }
      return;
    }
    const res = replaceInTable(table, findQuery, replaceQuery, {
      matchCase: findMatchCase,
    });
    if (res.count > 0) {
      onReplaceTableMutation(res.table, true);
      setFindFeedback(`${res.count} coincidencia(s) reemplazada(s)`);
    } else {
      setFindFeedback('Sin coincidencias para reemplazar');
    }
  };

  const applySelectionWidth = () => {
    const n = Number(colWInput);
    if (!Number.isFinite(n)) return;
    if (onSetColsWidth && selectedColIndices.length > 1) {
      onSetColsWidth(selectedColIndices, n);
    } else {
      onSetColWidth(primaryCoord.c, n);
    }
  };

  const applySelectionHeight = () => {
    const n = Number(rowHInput);
    if (!Number.isFinite(n)) return;
    if (onSetRowsHeight && selectedRowIndices.length > 1) {
      onSetRowsHeight(selectedRowIndices, n);
    } else {
      onSetRowHeight(primaryCoord.r, n);
    }
  };

  const applyAllColsWidth = () => {
    const n = Number(allColsWInput);
    if (!Number.isFinite(n)) return;
    const allCols = Array.from({ length: table.cols }, (_, i) => i);
    if (onSetColsWidth) {
      onSetColsWidth(allCols, n);
    } else {
      allCols.forEach((c) => onSetColWidth(c, n));
    }
  };

  const applyAllRowsHeight = () => {
    const n = Number(allRowsHInput);
    if (!Number.isFinite(n)) return;
    const allRows = Array.from({ length: table.rows }, (_, i) => i);
    if (onSetRowsHeight) {
      onSetRowsHeight(allRows, n);
    } else {
      allRows.forEach((r) => onSetRowHeight(r, n));
    }
  };

  const insertFormulaTemplate = (fnName: string) => {
    const rangeStr =
      selectedCells.length > 1
        ? formatRangeRef(
            effectiveBounds.r1,
            effectiveBounds.c1,
            effectiveBounds.r2,
            effectiveBounds.c2
          )
        : formatRangeRef(0, primaryCoord.c, Math.max(0, primaryCoord.r - 1), primaryCoord.c);
    setFormulaDraft(`=${fnName}(${rangeStr})`);
    setFormulaDirty(true);
    setOpenMenu(null);
    requestAnimationFrame(() => formulaInputRef.current?.focus());
  };

  const activeAlignIcon =
    summary.align === 'center' ? (
      <AlignCenter size={14} />
    ) : summary.align === 'right' ? (
      <AlignRight size={14} />
    ) : summary.align === 'justify' ? (
      <AlignJustify size={14} />
    ) : (
      <AlignLeft size={14} />
    );

  const verticalAlignLabel =
    summary.verticalAlign === 'middle'
      ? 'Med'
      : summary.verticalAlign === 'bottom'
      ? 'Inf'
      : 'Sup';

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
      className="no-print tb-root relative z-30 select-none shadow-xs"
    >
      {/* 1. Cabecera superior minimalista */}
      <div className="tb-topbar flex items-center justify-between gap-2 px-3 h-10">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="tb-brand-badge" title="Editor de tablas de cálculo">
            <Table2 size={14} />
          </div>

          {editingTitle ? (
            <input
              type="text"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  onRenameTable(nameDraft);
                  setEditingTitle(false);
                } else if (e.key === 'Escape') {
                  setNameDraft(table.name || documentName || 'Tabla 1');
                  setEditingTitle(false);
                }
              }}
              onBlur={() => {
                onRenameTable(nameDraft);
                setEditingTitle(false);
              }}
              autoFocus
              className="tb-input !h-6 w-36 text-[13px] font-semibold"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="px-1.5 py-0.5 rounded-md text-[13px] font-semibold truncate max-w-[160px] hover:bg-[var(--tb-hover)] cursor-pointer"
              title="Haz clic para renombrar la tabla"
            >
              {table.name || documentName || 'Tabla 1'}
            </button>
          )}

          {/* 8 menús desplegables compactos */}
          <nav
            className="flex items-center gap-0.5 ml-1 relative"
            aria-label="Menús del editor de tablas"
          >
            {TOP_MENU_ITEMS.map((item) => {
              const menuId: OpenPopoverKey = `menu:${item.key}`;
              const isOpen = openMenu === menuId;
              return (
                <div key={item.key} className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenMenu(isOpen ? null : menuId)}
                    className={`tb-menubar-btn ${isOpen ? 'tb-menubar-btn-active' : ''}`}
                  >
                    {item.label}
                  </button>

                  {isOpen && (
                    <div
                      className="tb-menu-dropdown absolute left-0 top-[28px] z-50 w-60 p-1.5 space-y-0.5"
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      {item.key === 'archivo' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('newTable')}
                          >
                            <span className="flex items-center gap-2">
                              <FileSpreadsheet size={13} /> Nueva tabla...
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onDuplicateTable();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <CopyPlus size={13} /> Duplicar tabla
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              setEditingTitle(true);
                              setOpenMenu(null);
                            }}
                          >
                            <span>Renombrar tabla</span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('print')}
                          >
                            <span className="flex items-center gap-2">
                              <Printer size={13} /> Configurar página y PDF...
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item font-semibold"
                            onClick={() => {
                              setOpenMenu(null);
                              onExportTablePdf();
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Printer size={13} /> Exportar tabla a PDF
                            </span>
                          </button>
                        </>
                      )}

                      {item.key === 'editar' && (
                        <>
                          <button
                            type="button"
                            disabled={!canUndo}
                            className="tb-menu-item"
                            onClick={() => {
                              onUndo();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Undo2 size={13} /> Deshacer
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+Z</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canRedo}
                            className="tb-menu-item"
                            onClick={() => {
                              onRedo();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Redo2 size={13} /> Rehacer
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+Y</span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onCutCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Scissors size={13} /> Cortar celdas
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+X</span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onCopyCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Copy size={13} /> Copiar celdas
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+C</span>
                          </button>
                          <button
                            type="button"
                            disabled={!canPasteCells}
                            className="tb-menu-item"
                            onClick={() => {
                              onPasteCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Clipboard size={13} /> Pegar celdas
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+V</span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onToggleFormatPainter();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <PaintRoller size={13} />{' '}
                              {formatPainterActive ? 'Desactivar copiar formato' : 'Copiar formato'}
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('find')}
                          >
                            <span className="flex items-center gap-2">
                              <Search size={13} /> Buscar y reemplazar...
                            </span>
                            <span className="text-[11px] opacity-60">Ctrl+F</span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onClearCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Eraser size={13} /> Vaciar celdas
                            </span>
                            <span className="text-[11px] opacity-60">Supr</span>
                          </button>
                        </>
                      )}

                      {item.key === 'ver' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={onToggleGridlines}
                          >
                            <span className="flex items-center gap-2">
                              <Grid3X3 size={13} /> Líneas de cuadrícula
                            </span>
                            {table.showGridlines !== false && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={onToggleHeaderRow}
                          >
                            <span className="flex items-center gap-2">
                              <Table2 size={13} /> Fila 1 como encabezado
                            </span>
                            {table.hasHeaderRow && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('freeze')}
                          >
                            <span className="flex items-center gap-2">
                              <Pin size={13} /> Inmovilizar filas/cols...
                            </span>
                            {((table.frozenRows ?? 0) > 0 || (table.frozenCols ?? 0) > 0) && (
                              <span className="text-[11px] opacity-70">
                                {table.frozenRows ?? 0}F·{table.frozenCols ?? 0}C
                              </span>
                            )}
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide opacity-65">
                            Zoom del tablero ({zoomPercent}%)
                          </div>
                          <div className="grid grid-cols-3 gap-1 px-1 pb-1">
                            {[75, 100, 125].map((pct) => (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => {
                                  onSetZoomPercent?.(pct);
                                  setOpenMenu(null);
                                }}
                                className={btnCls(Math.abs(zoomPercent - pct) <= 2, true)}
                              >
                                {pct} %
                              </button>
                            ))}
                          </div>
                          {onZoomReset && (
                            <button
                              type="button"
                              className="tb-menu-item"
                              onClick={() => {
                                onZoomReset();
                                setOpenMenu(null);
                              }}
                            >
                              <span>Restablecer vista</span>
                            </button>
                          )}
                        </>
                      )}

                      {item.key === 'insertar' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onInsertRow('above');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Plus size={13} /> Fila encima
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onInsertRow('below');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Plus size={13} /> Fila debajo
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onInsertCol('left');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Plus size={13} /> Columna a la izquierda
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onInsertCol('right');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Plus size={13} /> Columna a la derecha
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onDeleteSelectedRows();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Trash2 size={13} /> Eliminar fila(s) seleccionada(s)
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onDeleteSelectedCols();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Trash2 size={13} /> Eliminar columna(s) seleccionada(s)
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            disabled={selectedCells.length < 2}
                            className="tb-menu-item"
                            onClick={() => {
                              onMergeCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Combine size={13} /> Combinar celdas
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={!hasMergedSelected}
                            className="tb-menu-item"
                            onClick={() => {
                              onUnmergeCells();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <Split size={13} /> Separar celdas
                            </span>
                          </button>
                        </>
                      )}

                      {item.key === 'formato' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('sizeControl')}
                          >
                            <span className="flex items-center gap-2">
                              <Ruler size={13} /> Tamaño de celdas y tabla...
                            </span>
                            <span className="text-[10px] opacity-70">
                              {autoFitContent ? 'Auto' : 'Fijo'}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('tableSetup')}
                          >
                            <span className="flex items-center gap-2">
                              <Sparkles size={13} /> Estilos predefinidos de tabla...
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('borders')}
                          >
                            <span className="flex items-center gap-2">
                              <Grid3X3 size={13} /> Bordes personalizados...
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => onApplyStylePatch({ bold: summary.bold !== true })}
                          >
                            <span>Negrita</span>
                            {summary.bold === true && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => onApplyStylePatch({ italic: summary.italic !== true })}
                          >
                            <span>Cursiva</span>
                            {summary.italic === true && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() =>
                              onApplyStylePatch({ underline: summary.underline !== true })
                            }
                          >
                            <span>Subrayado</span>
                            {summary.underline === true && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() =>
                              onApplyStylePatch({
                                strikethrough: summary.strikethrough !== true,
                              })
                            }
                          >
                            <span>Tachado</span>
                            {summary.strikethrough === true && <Check size={13} />}
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={onToggleWrapText}
                          >
                            <span>Ajustar texto en celda</span>
                            {activeWrapText && <Check size={13} />}
                          </button>
                        </>
                      )}

                      {item.key === 'datos' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onSortColumn('asc');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <ArrowUpDown size={13} /> Ordenar columna A→Z
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onSortColumn('desc');
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <ArrowUpDown size={13} /> Ordenar columna Z→A
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('filter')}
                          >
                            <span className="flex items-center gap-2">
                              <Filter size={13} /> Filtrar columna...
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={(table.filters?.length ?? 0) === 0}
                            className="tb-menu-item"
                            onClick={() => {
                              onClearFilters();
                              setOpenMenu(null);
                            }}
                          >
                            <span>Quitar todos los filtros</span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('cond')}
                          >
                            <span className="flex items-center gap-2">
                              <Highlighter size={13} /> Formato condicional...
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onHideRows();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <EyeOff size={13} /> Ocultar fila(s)
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onHideCols();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <EyeOff size={13} /> Ocultar columna(s)
                            </span>
                          </button>
                          {hasHiddenRows && (
                            <button
                              type="button"
                              className="tb-menu-item"
                              onClick={() => {
                                onShowAllRows();
                                setOpenMenu(null);
                              }}
                            >
                              <span className="flex items-center gap-2">
                                <Eye size={13} /> Mostrar filas ({table.hiddenRows?.length})
                              </span>
                            </button>
                          )}
                          {hasHiddenCols && (
                            <button
                              type="button"
                              className="tb-menu-item"
                              onClick={() => {
                                onShowAllCols();
                                setOpenMenu(null);
                              }}
                            >
                              <span className="flex items-center gap-2">
                                <Eye size={13} /> Mostrar columnas ({table.hiddenCols?.length})
                              </span>
                            </button>
                          )}
                        </>
                      )}

                      {item.key === 'herramientas' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('find')}
                          >
                            <span className="flex items-center gap-2">
                              <Search size={13} /> Buscar y reemplazar...
                            </span>
                          </button>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => {
                              onDuplicateRange();
                              setOpenMenu(null);
                            }}
                          >
                            <span className="flex items-center gap-2">
                              <CopyPlus size={13} /> Duplicar rango debajo
                            </span>
                          </button>
                          <div className="my-1 border-t border-[var(--tb-border)]" />
                          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide opacity-65">
                            Insertar fórmula rápida
                          </div>
                          {['SUMA', 'PROMEDIO', 'CONTAR', 'MIN', 'MAX'].map((fn) => (
                            <button
                              key={fn}
                              type="button"
                              className="tb-menu-item font-mono text-[11px]"
                              onClick={() => insertFormulaTemplate(fn)}
                            >
                              <span>={fn}(...)</span>
                            </button>
                          ))}
                        </>
                      )}

                      {item.key === 'ayuda' && (
                        <>
                          <button
                            type="button"
                            className="tb-menu-item"
                            onClick={() => setOpenMenu('help')}
                          >
                            <span className="flex items-center gap-2">
                              <HelpCircle size={13} /> Guía de fórmulas y atajos
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* Botones principales a la derecha */}
        <div className="flex items-center gap-1.5 shrink-0">
          {editingCell && onFinishCellEdit && (
            <button
              type="button"
              onClick={onFinishCellEdit}
              className={btnCls(true, true)}
              title="Confirmar celda y cerrar vista de edición"
            >
              <Check size={13} />
              <span>Listo</span>
            </button>
          )}
          <div className="inline-flex items-center">
            <button
              type="button"
              onClick={onExportTablePdf}
              className="tb-btn-primary !rounded-r-none"
              title="Exportar tabla a PDF"
            >
              <span>Exportar PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'print' ? null : 'print'))}
              className="tb-btn-primary !px-1.5 !rounded-l-none border-l border-current/25"
              title="Configurar página, márgenes y área de exportación PDF"
            >
              <ChevronDown size={12} />
            </button>
          </div>
        </div>
      </div>

      {/* 2. Barra de herramientas tipo píldora redondeada (fila principal + subfila contextual) */}
      <div className="tb-pill-wrap">
        <div className="tb-pill-bar">
          {/* Fila principal */}
          <div className="tb-pill-main">
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'find' ? null : 'find'))}
              className={`${btnCls(openMenu === 'find')} !w-7 !px-0`}
              title="Buscar y reemplazar (Ctrl+F)"
            >
              <Search size={14} />
            </button>

            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              className={`${btnCls(false)} !w-7 !px-0`}
              title="Deshacer (Ctrl+Z)"
            >
              <Undo2 size={14} />
            </button>

            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              className={`${btnCls(false)} !w-7 !px-0`}
              title="Rehacer (Ctrl+Y)"
            >
              <Redo2 size={14} />
            </button>

            <button
              type="button"
              onClick={onToggleFormatPainter}
              className={`${btnCls(formatPainterActive)} !w-7 !px-0`}
              title="Copiar formato (rodillo)"
            >
              <PaintRoller size={14} />
            </button>

            <div className="tb-vsep" />

            {/* Zoom de tabla / tablero */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'zoom' ? null : 'zoom'))}
              className={`${btnCls(openMenu === 'zoom')} tabular-nums`}
              title="Zoom de la hoja"
            >
              <span>{zoomPercent} %</span>
              <ChevronDown size={11} className="opacity-70" />
            </button>

            <div className="tb-vsep" />

            {/* Formatos numéricos rápidos */}
            <button
              type="button"
              onClick={() => onSetNumberFormat('currency')}
              className={`${btnCls(activeNumberKind === 'currency')} !px-2`}
              title="Formato Moneda ($)"
            >
              $
            </button>
            <button
              type="button"
              onClick={() => onSetNumberFormat('percent')}
              className={`${btnCls(activeNumberKind === 'percent')} !px-2`}
              title="Formato Porcentaje (%)"
            >
              %
            </button>
            <button
              type="button"
              onClick={() => onStepDecimals(-1)}
              className={`${btnCls(false)} !px-1.5 font-mono text-[11px]`}
              title="Disminuir decimales"
            >
              .0←
            </button>
            <button
              type="button"
              onClick={() => onStepDecimals(1)}
              className={`${btnCls(false)} !px-1.5 font-mono text-[11px]`}
              title="Aumentar decimales"
            >
              .00
            </button>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'numFmt' ? null : 'numFmt'))}
              className={`${btnCls(openMenu === 'numFmt')} font-mono text-[11px]`}
              title="Más formatos de número"
            >
              <span>123</span>
              <ChevronDown size={11} className="opacity-70" />
            </button>

            <div className="tb-vsep" />

            {/* Familia tipográfica */}
            <select
              value={activeFont === 'mixed' ? '__mixed__' : activeFont}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => {
                if (e.target.value === '__mixed__') return;
                onApplyStylePatch({ fontFamily: e.target.value as TextFontFamily });
              }}
              className="tb-select max-w-[132px]"
              title="Familia tipográfica"
            >
              {activeFont === 'mixed' && (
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

            {/* Tamaño de fuente (- 10 +) */}
            <div className="flex items-center h-[26px] rounded-[6px] border border-[var(--tb-border)] bg-[var(--tb-control-bg)] px-0.5 shrink-0">
              <button
                type="button"
                onClick={() => onStepFontSize(-1)}
                className="tb-btn !h-5 !w-5 !px-0 text-[12px]"
                title="Disminuir tamaño de fuente"
              >
                −
              </button>
              <FontSizeInput
                variant="toolbar"
                min={5}
                max={96}
                value={activeSize}
                onCommit={(size) => onApplyStylePatch({ fontSize: size })}
                onStep={(delta) => onStepFontSize(delta)}
                className="!w-8 !h-5 !border-0 !bg-transparent !text-[12px] !font-medium !text-[var(--tb-text)] !shadow-none"
              />
              <button
                type="button"
                onClick={() => onStepFontSize(1)}
                className="tb-btn !h-5 !w-5 !px-0 text-[12px]"
                title="Aumentar tamaño de fuente"
              >
                +
              </button>
            </div>

            <div className="tb-vsep" />

            {/* Estilos: B, I, U, S (tachado) */}
            <button
              type="button"
              onClick={() => onApplyStylePatch({ bold: summary.bold !== true })}
              className={`${btnCls(summary.bold)} !w-7 !px-0 font-bold`}
              title="Negrita (Ctrl+B)"
            >
              B
            </button>
            <button
              type="button"
              onClick={() => onApplyStylePatch({ italic: summary.italic !== true })}
              className={`${btnCls(summary.italic)} !w-7 !px-0 italic font-serif`}
              title="Cursiva (Ctrl+I)"
            >
              I
            </button>
            <button
              type="button"
              onClick={() => onApplyStylePatch({ underline: summary.underline !== true })}
              className={`${btnCls(summary.underline)} !w-7 !px-0 underline`}
              title="Subrayado (Ctrl+U)"
            >
              U
            </button>
            <button
              type="button"
              onClick={() => onApplyStylePatch({ strikethrough: summary.strikethrough !== true })}
              className={`${btnCls(summary.strikethrough)} !w-7 !px-0`}
              title="Tachado"
            >
              <Strikethrough size={13} />
            </button>

            {/* Color de texto y relleno de celda */}
            <ColorSwatchPicker
              value={activeColor}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              onCommitColor={(color) => onApplyStylePatch({ color })}
              compact
              title="Color de texto"
              label="A"
              buttonClassName="h-[26px] px-1.5"
            />
            <ColorSwatchPicker
              value={activeFill}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              allowTransparent
              onCommitColor={(color) => onApplyFillColor(color)}
              compact
              title="Color de relleno de celda"
              buttonClassName="h-[26px] px-1.5"
            />

            <div className="tb-vsep" />

            {/* Bordes y Combinar/Separar */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'borders' ? null : 'borders'))}
              className={`${btnCls(openMenu === 'borders')} !w-7 !px-0`}
              title="Bordes por lado"
            >
              <Grid3X3 size={14} />
            </button>

            <button
              type="button"
              disabled={selectedCells.length < 2 && !hasMergedSelected}
              onClick={() => {
                if (hasMergedSelected && selectedCells.length < 2) {
                  onUnmergeCells();
                } else {
                  onMergeCells();
                }
              }}
              className={`${btnCls(hasMergedSelected)} !w-7 !px-0`}
              title={
                hasMergedSelected && selectedCells.length < 2
                  ? 'Separar celdas combinadas'
                  : 'Combinar celdas seleccionadas'
              }
            >
              {hasMergedSelected && selectedCells.length < 2 ? (
                <Split size={14} />
              ) : (
                <Combine size={14} />
              )}
            </button>
            {hasMergedSelected && selectedCells.length >= 2 && (
              <button
                type="button"
                onClick={onUnmergeCells}
                className={`${btnCls(false)} !w-7 !px-0`}
                title="Separar celdas combinadas"
              >
                <Split size={14} />
              </button>
            )}

            <div className="tb-vsep" />

            {/* Alineación horizontal ▾ */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'hAlign' ? null : 'hAlign'))}
              className={btnCls(openMenu === 'hAlign')}
              title="Alineación horizontal"
            >
              {activeAlignIcon}
              <ChevronDown size={11} className="opacity-70" />
            </button>

            {/* Alineación vertical (Sup / Medio / Inf ▾) */}
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'vAlign' ? null : 'vAlign'))}
              className={btnCls(openMenu === 'vAlign')}
              title="Alineación vertical"
            >
              <span>{verticalAlignLabel}</span>
              <ChevronDown size={11} className="opacity-70" />
            </button>

            {/* Ajuste de texto */}
            <button
              type="button"
              onClick={onToggleWrapText}
              className={`${btnCls(activeWrapText)} !w-7 !px-0`}
              title="Ajustar texto dentro de la celda"
            >
              <WrapText size={14} />
            </button>
          </div>

          {/* Subfila contextual compacta */}
          <div className="tb-pill-subrow">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'sort' ? null : 'sort'))}
                className={btnCls(openMenu === 'sort')}
                title="Ordenar columna activa"
              >
                <span>Ordenar</span>
                <ChevronDown size={11} className="opacity-70" />
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'filter' ? null : 'filter'))}
                className={btnCls(openMenu === 'filter' || (table.filters?.length ?? 0) > 0)}
                title="Filtrar columna activa"
              >
                <span>Filtro</span>
                {(table.filters?.length ?? 0) > 0 && (
                  <span className="ml-0.5 px-1 rounded-full text-[10px] font-semibold bg-[var(--tb-primary-bg)] text-[var(--tb-primary-text)] tabular-nums">
                    {table.filters!.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'overflow' ? null : 'overflow'))}
                className={`${btnCls(openMenu === 'overflow')} !w-7 !px-0`}
                title="Más opciones (formato condicional, inmovilizar, cuadrícula, autoajuste y filas/cols)"
              >
                <MoreVertical size={14} />
              </button>
            </div>

            {/* Indicador compacto y acceso rápido de control de tamaño */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setOpenMenu((m) => (m === 'sizeControl' ? null : 'sizeControl'))}
                className={btnCls(openMenu === 'sizeControl')}
                title="Editar ancho de columna, alto de fila y modo de tamaño"
              >
                <Ruler size={12} />
                <span className="tabular-nums">
                  {colIndexToLetters(primaryCoord.c)}: {currentColW}px · F{primaryCoord.r + 1}:{' '}
                  {currentRowH}px
                </span>
                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--tb-seg-bg)]">
                  {autoFitContent ? 'Al contenido' : 'Tamaño fijo'}
                </span>
                <ChevronDown size={11} className="opacity-70" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Barra de fórmulas independiente */}
      <div className="tb-formulabar flex items-center gap-2 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'nameBox' ? null : 'nameBox'))}
          className="tb-namebox"
          title="Cuadro de nombres: celda o rango activo (haz clic para ir a una referencia)"
        >
          <span>{selectionRefLabel}</span>
          <ChevronDown size={11} className="opacity-70" />
        </button>

        <span
          className="text-[13px] font-serif italic font-semibold text-[var(--tb-text-muted)] px-1 shrink-0"
          title={'Barra de fórmulas: inicia con \'=\' para cálculos (ej. =SUMA(A1:B4), =SI(B2>10; "OK"; "Bajo"))'}
        >
          fx
        </span>

        <input
          ref={formulaInputRef}
          type="text"
          value={formulaDraft}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            setFormulaDraft(e.target.value);
            setFormulaDirty(true);
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              commitFormulaBar();
              formulaInputRef.current?.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelFormulaBar();
            }
          }}
          placeholder="Valor o fórmula, p. ej. =SUMA(A1:B4)"
          className={`tb-input flex-1 min-w-0 font-mono ${
            activeCellObj?.evalError ? 'tb-input-error' : ''
          }`}
        />

        <button
          type="button"
          onClick={commitFormulaBar}
          className={`${btnCls(false, true)} !w-7 !px-0`}
          title="Confirmar valor o fórmula (Enter)"
        >
          <Check size={14} />
        </button>
        <button
          type="button"
          onClick={cancelFormulaBar}
          className={`${btnCls(false, true)} !w-7 !px-0`}
          title="Cancelar edición (Esc)"
        >
          <X size={14} />
        </button>

        {activeCellObj?.evalError && (
          <span
            className="tb-error-badge"
            title={activeCellObj.evalErrorTooltip || activeCellObj.evalError}
          >
            {activeCellObj.evalError}
          </span>
        )}
      </div>

      {/* Popovers contextuales */}
      {openMenu === 'nameBox' && (
        <div
          className="tb-popover absolute left-3 top-[152px] z-50 w-64 p-2.5 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Ir a celda o rango</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={nameBoxJumpDraft}
              onChange={(e) => setNameBoxJumpDraft(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  if (jumpToRefString(nameBoxJumpDraft)) {
                    setOpenMenu(null);
                  }
                }
              }}
              placeholder="Ej. B3 o A1:C4"
              className="tb-input flex-1 font-mono uppercase"
              autoFocus
            />
            <button
              type="button"
              onClick={() => {
                if (jumpToRefString(nameBoxJumpDraft)) {
                  setOpenMenu(null);
                }
              }}
              className="tb-btn-primary !h-7 !px-2.5"
            >
              Ir
            </button>
          </div>
          {onSelectCellRange && (
            <button
              type="button"
              onClick={() => {
                const coords: TableCellCoord[] = [];
                for (let r = 0; r < table.rows; r++) {
                  for (let c = 0; c < table.cols; c++) {
                    coords.push({ r, c });
                  }
                }
                onSelectCellRange(coords);
                setOpenMenu(null);
              }}
              className={`${btnCls(false, true)} w-full justify-between`}
            >
              <span>Seleccionar toda la tabla</span>
              <span className="font-mono text-[10px] opacity-70">
                A1:{formatCellRef(table.rows - 1, table.cols - 1)}
              </span>
            </button>
          )}
          {populatedCellRefs.length > 0 && (
            <div className="border-t border-[var(--tb-border)] pt-1.5 max-h-40 overflow-y-auto space-y-0.5">
              {populatedCellRefs.map((item) => (
                <button
                  key={item.ref}
                  type="button"
                  onClick={() => {
                    onSelectCellRange?.([{ r: item.r, c: item.c }]);
                    setOpenMenu(null);
                  }}
                  className="tb-menu-item !min-h-[24px] !py-0.5"
                >
                  <span className="font-mono font-semibold">{item.ref}</span>
                  <span className="truncate opacity-75 text-[11px]">{item.preview}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {openMenu === 'find' && (
        <div
          className="tb-popover absolute left-3 top-[92px] z-50 w-80 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Buscar y reemplazar en tabla</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <input
            type="text"
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter') void handleFindRun('find');
            }}
            placeholder="Buscar texto o fórmula..."
            className="tb-input w-full"
            autoFocus
          />
          <input
            type="text"
            value={replaceQuery}
            onChange={(e) => setReplaceQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
            placeholder="Reemplazar por..."
            className="tb-input w-full"
          />
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--tb-text-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={findMatchCase}
              onChange={(e) => setFindMatchCase(e.target.checked)}
            />
            Coincidir mayúsculas y minúsculas
          </label>
          {findFeedback && (
            <div className="text-[11px] text-[var(--tb-text-muted)]">{findFeedback}</div>
          )}
          <div className="flex items-center justify-end gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => void handleFindRun('find')}
              className={btnCls(false, true)}
            >
              Buscar
            </button>
            <button
              type="button"
              onClick={() => void handleFindRun('replaceOne')}
              className={btnCls(false, true)}
            >
              Reemplazar
            </button>
            <button
              type="button"
              onClick={() => void handleFindRun('replaceAll')}
              className="tb-btn-primary !h-7"
            >
              Reemplazar todo
            </button>
          </div>
        </div>
      )}

      {openMenu === 'zoom' && (
        <div
          className="tb-popover absolute left-32 top-[92px] z-50 w-40 p-1.5 space-y-0.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {ZOOM_PRESETS.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => {
                onSetZoomPercent?.(pct);
                setOpenMenu(null);
              }}
              className="tb-menu-item tabular-nums"
            >
              <span>{pct} %</span>
              {Math.abs(zoomPercent - pct) <= 2 && <Check size={12} />}
            </button>
          ))}
          {onZoomReset && (
            <>
              <div className="my-1 border-t border-[var(--tb-border)]" />
              <button
                type="button"
                onClick={() => {
                  onZoomReset();
                  setOpenMenu(null);
                }}
                className="tb-menu-item"
              >
                <span>Restablecer</span>
              </button>
            </>
          )}
        </div>
      )}

      {openMenu === 'numFmt' && (
        <div
          className="tb-popover absolute left-56 top-[92px] z-50 w-56 p-1.5 space-y-0.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {NUMBER_FORMAT_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onSetNumberFormat(opt.value);
                setOpenMenu(null);
              }}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-1.5">
                {activeNumberKind === opt.value ? (
                  <Check size={12} />
                ) : (
                  <span className="w-3 inline-block" />
                )}
                <span>{opt.label}</span>
              </span>
              <span className="text-[11px] opacity-65 font-mono tabular-nums">{opt.hint}</span>
            </button>
          ))}
          <div className="my-1 border-t border-[var(--tb-border)]" />
          <button
            type="button"
            onClick={() => {
              onToggleThousands();
              setOpenMenu(null);
            }}
            className="tb-menu-item"
          >
            <span>Separador de miles (1,000)</span>
            {Boolean(activeCellObj?.numberFormat?.thousandsSeparator) && <Check size={12} />}
          </button>
        </div>
      )}

      {openMenu === 'borders' && (
        <div
          className="tb-popover absolute right-48 top-[92px] z-50 w-72 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Bordes del rango</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['all', 'Todos'],
                ['outer', 'Exterior'],
                ['inner', 'Interior'],
                ['top', 'Superior'],
                ['bottom', 'Inferior'],
                ['left', 'Izquierdo'],
                ['right', 'Derecho'],
                ['none', 'Sin bordes'],
              ] as const
            ).map(([presetId, label]) => (
              <button
                key={presetId}
                type="button"
                onClick={() =>
                  onApplyBorderPreset(presetId, {
                    color: borderColor,
                    style: borderStyle,
                    width: borderWidth,
                  })
                }
                className={btnCls(false, true)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 flex items-center gap-2">
            <select
              value={borderStyle}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setBorderStyle(e.target.value as 'solid' | 'dashed' | 'dotted')}
              className="tb-select flex-1"
            >
              <option value="solid">Sólido</option>
              <option value="dashed">Discontinuo</option>
              <option value="dotted">Punteado</option>
            </select>
            <select
              value={borderWidth}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setBorderWidth(Number(e.target.value))}
              className="tb-select w-16"
            >
              <option value={1}>1 px</option>
              <option value={2}>2 px</option>
              <option value={3}>3 px</option>
              <option value={4}>4 px</option>
            </select>
            <ColorSwatchPicker
              value={borderColor}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              onCommitColor={setBorderColor}
              compact
              title="Color de borde"
              buttonClassName="h-[26px] px-1.5"
            />
          </div>
        </div>
      )}

      {openMenu === 'hAlign' && (
        <div
          className="tb-popover absolute right-40 top-[92px] z-50 w-44 p-1.5 space-y-0.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {(
            [
              ['left', 'Izquierda', <AlignLeft key="l" size={13} />],
              ['center', 'Centro', <AlignCenter key="c" size={13} />],
              ['right', 'Derecha', <AlignRight key="r" size={13} />],
              ['justify', 'Justificar', <AlignJustify key="j" size={13} />],
            ] as const
          ).map(([val, label, icon]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                onApplyAlign(val);
                setOpenMenu(null);
              }}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                {icon} {label}
              </span>
              {summary.align === val && <Check size={12} />}
            </button>
          ))}
        </div>
      )}

      {openMenu === 'vAlign' && (
        <div
          className="tb-popover absolute right-24 top-[92px] z-50 w-40 p-1.5 space-y-0.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {(
            [
              ['top', 'Superior (Sup)'],
              ['middle', 'Medio (Med)'],
              ['bottom', 'Inferior (Inf)'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              onClick={() => {
                onApplyVerticalAlign(val);
                setOpenMenu(null);
              }}
              className="tb-menu-item"
            >
              <span>{label}</span>
              {summary.verticalAlign === val && <Check size={12} />}
            </button>
          ))}
        </div>
      )}

      {openMenu === 'sort' && (
        <div
          className="tb-popover absolute left-4 top-[118px] z-50 w-52 p-1.5 space-y-0.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onSortColumn('asc');
              setOpenMenu(null);
            }}
            className="tb-menu-item"
          >
            <span className="flex items-center gap-2">
              <ArrowUpDown size={13} /> Ordenar col {colIndexToLetters(primaryCoord.c)} (A→Z)
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onSortColumn('desc');
              setOpenMenu(null);
            }}
            className="tb-menu-item"
          >
            <span className="flex items-center gap-2">
              <ArrowUpDown size={13} /> Ordenar col {colIndexToLetters(primaryCoord.c)} (Z→A)
            </span>
          </button>
        </div>
      )}

      {openMenu === 'filter' && (
        <div
          className="tb-popover absolute left-20 top-[118px] z-50 w-72 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              Filtrar columna {colIndexToLetters(primaryCoord.c)}
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <select
            value={filterOp}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setFilterOp(e.target.value as TableFilterOperator)}
            className="tb-select w-full"
          >
            <option value="contains">Contiene texto</option>
            <option value="equals">Igual a</option>
            <option value="not_equals">Distinto de</option>
            <option value="gt">Mayor que (&gt;)</option>
            <option value="gte">Mayor o igual (&ge;)</option>
            <option value="lt">Menor que (&lt;)</option>
            <option value="lte">Menor o igual (&le;)</option>
            <option value="non_empty">No vacío</option>
            <option value="empty">Vacío</option>
          </select>
          {filterOp !== 'empty' && filterOp !== 'non_empty' && (
            <input
              type="text"
              value={filterVal}
              onChange={(e) => setFilterVal(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Valor del filtro..."
              className="tb-input w-full"
            />
          )}
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                onClearFilters();
                setOpenMenu(null);
              }}
              className={btnCls(false, true)}
            >
              Quitar filtros ({table.filters?.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => {
                onApplyFilter(primaryCoord.c, filterOp, filterVal);
                setOpenMenu(null);
              }}
              className="tb-btn-primary !h-7"
            >
              Aplicar filtro
            </button>
          </div>
        </div>
      )}

      {openMenu === 'overflow' && (
        <div
          className="tb-popover absolute left-36 top-[118px] z-50 w-72 p-2.5 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between px-1">
            <span className="font-semibold">Opciones adicionales</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>

          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => setOpenMenu('cond')}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Highlighter size={13} /> Formato condicional
              </span>
              {(table.conditionalRules?.length ?? 0) > 0 && (
                <span className="text-[11px] opacity-70">{table.conditionalRules!.length}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu('freeze')}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Pin size={13} /> Inmovilizar filas/columnas
              </span>
              {((table.frozenRows ?? 0) > 0 || (table.frozenCols ?? 0) > 0) && (
                <span className="text-[11px] opacity-70">
                  {table.frozenRows ?? 0}F·{table.frozenCols ?? 0}C
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={onToggleGridlines}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Grid3X3 size={13} /> Líneas de cuadrícula
              </span>
              {table.showGridlines !== false && <Check size={13} />}
            </button>

            <button
              type="button"
              onClick={onToggleHeaderRow}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Table2 size={13} /> Fila 1 como encabezado
              </span>
              {table.hasHeaderRow && <Check size={13} />}
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu('tableSetup')}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Sparkles size={13} /> Estilos de tabla predefinidos
              </span>
            </button>

            <button
              type="button"
              onClick={() => setOpenMenu('sizeControl')}
              className="tb-menu-item"
            >
              <span className="flex items-center gap-2">
                <Ruler size={13} /> Control numérico de tamaño
              </span>
            </button>
          </div>

          <div className="border-t border-[var(--tb-border)] pt-2 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onAutoFitCol(primaryCoord.c)}
              className={btnCls(false, true)}
            >
              <Maximize2 size={12} /> Autoajustar col
            </button>
            <button
              type="button"
              onClick={() => onAutoFitRow(primaryCoord.r)}
              className={btnCls(false, true)}
            >
              <Maximize2 size={12} /> Autoajustar fila
            </button>
            <button
              type="button"
              onClick={() => onInsertRow('above')}
              className={btnCls(false, true)}
            >
              + Fila arriba
            </button>
            <button
              type="button"
              onClick={() => onInsertCol('left')}
              className={btnCls(false, true)}
            >
              + Col izquierda
            </button>
            <button
              type="button"
              onClick={onDeleteSelectedRows}
              className={btnCls(false, true)}
            >
              <Trash2 size={12} /> Eliminar fila(s)
            </button>
            <button
              type="button"
              onClick={onDeleteSelectedCols}
              className={btnCls(false, true)}
            >
              <Trash2 size={12} /> Eliminar col(s)
            </button>
          </div>

          <div className="border-t border-[var(--tb-border)] pt-2 flex items-center justify-between gap-1">
            <span className="text-[11px] text-[var(--tb-text-muted)]">Mover:</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onMoveRow(-1)}
                className={btnCls(false, true)}
                title="Mover fila arriba"
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                onClick={() => onMoveRow(1)}
                className={btnCls(false, true)}
                title="Mover fila abajo"
              >
                <ArrowDown size={12} />
              </button>
              <button
                type="button"
                onClick={() => onMoveCol(-1)}
                className={btnCls(false, true)}
                title="Mover col izquierda"
              >
                <ArrowLeft size={12} />
              </button>
              <button
                type="button"
                onClick={() => onMoveCol(1)}
                className={btnCls(false, true)}
                title="Mover col derecha"
              >
                <ArrowRight size={12} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                onClearCells();
                setOpenMenu(null);
              }}
              className={btnCls(false, true)}
              title="Vaciar contenido de celdas"
            >
              <Eraser size={12} />
            </button>
          </div>
        </div>
      )}

      {openMenu === 'sizeControl' && (
        <div
          className="tb-popover absolute right-4 top-[118px] z-50 w-80 p-3 space-y-3 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Tamaño de celdas y modo de ajuste</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>

          {/* Selector explícito de modo de ajuste */}
          <div className="space-y-1">
            <div className="text-[11px] text-[var(--tb-text-muted)]">Comportamiento de tamaño</div>
            <div className="tb-seg w-full grid grid-cols-2">
              <button
                type="button"
                onClick={() => onSetAutoFitContent?.(true)}
                className={`tb-seg-btn ${autoFitContent ? 'tb-seg-btn-active' : ''}`}
              >
                Ajustar al contenido
              </button>
              <button
                type="button"
                onClick={() => onSetAutoFitContent?.(false)}
                className={`tb-seg-btn ${!autoFitContent ? 'tb-seg-btn-active' : ''}`}
              >
                Tamaño fijo / personalizado
              </button>
            </div>
          </div>

          {/* Selección actual */}
          <div className="border-t border-[var(--tb-border)] pt-2 space-y-1.5">
            <div className="text-[11px] font-semibold">
              Selección actual (
              {selectedColIndices.length > 1
                ? `${selectedColIndices.length} cols`
                : `Col ${colIndexToLetters(primaryCoord.c)}`}{' '}
              ·{' '}
              {selectedRowIndices.length > 1
                ? `${selectedRowIndices.length} filas`
                : `Fila ${primaryCoord.r + 1}`}
              )
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">Ancho col (px)</div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={28}
                    max={800}
                    value={colWInput}
                    onChange={(e) => setColWInput(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') applySelectionWidth();
                    }}
                    onBlur={applySelectionWidth}
                    className="tb-input w-16 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => onAutoFitCol(primaryCoord.c)}
                    className={btnCls(false, true)}
                    title="Autoajustar ancho de columna al contenido"
                  >
                    Auto
                  </button>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">Alto fila (px)</div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={20}
                    max={600}
                    value={rowHInput}
                    onChange={(e) => setRowHInput(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') applySelectionHeight();
                    }}
                    onBlur={applySelectionHeight}
                    className="tb-input w-16 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={() => onAutoFitRow(primaryCoord.r)}
                    className={btnCls(false, true)}
                    title="Autoajustar alto de fila al contenido"
                  >
                    Auto
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Toda la tabla */}
          <div className="border-t border-[var(--tb-border)] pt-2 space-y-1.5">
            <div className="text-[11px] font-semibold">
              Toda la tabla ({table.rows} × {table.cols})
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">
                  Todas las cols (px)
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={28}
                    max={800}
                    value={allColsWInput}
                    onChange={(e) => setAllColsWInput(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') applyAllColsWidth();
                    }}
                    className="tb-input w-16 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={applyAllColsWidth}
                    className={btnCls(false, true)}
                    title="Aplicar ancho a todas las columnas"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">
                  Todas las filas (px)
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={20}
                    max={600}
                    value={allRowsHInput}
                    onChange={(e) => setAllRowsHInput(e.target.value)}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') applyAllRowsHeight();
                    }}
                    className="tb-input w-16 tabular-nums"
                  />
                  <button
                    type="button"
                    onClick={applyAllRowsHeight}
                    className={btnCls(false, true)}
                    title="Aplicar alto a todas las filas"
                  >
                    Aplicar
                  </button>
                </div>
              </div>
            </div>
            {onAutoFitAll && (
              <button
                type="button"
                onClick={onAutoFitAll}
                className={`${btnCls(false, true)} w-full`}
              >
                <Maximize2 size={12} />
                <span>Autoajustar toda la tabla al contenido</span>
              </button>
            )}
          </div>
        </div>
      )}

      {openMenu === 'freeze' && (
        <div
          className="tb-popover absolute left-36 top-[118px] z-50 w-64 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Inmovilizar paneles</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-[var(--tb-text-muted)] block">
                Filas superiores
              </span>
              <input
                type="number"
                min={0}
                max={Math.max(0, table.rows - 1)}
                value={table.frozenRows ?? 0}
                onChange={(e) =>
                  onSetFrozenPanes(Number(e.target.value) || 0, table.frozenCols ?? 0)
                }
                onKeyDown={(e) => e.stopPropagation()}
                className="tb-input w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[10px] text-[var(--tb-text-muted)] block">
                Cols izquierdas
              </span>
              <input
                type="number"
                min={0}
                max={Math.max(0, table.cols - 1)}
                value={table.frozenCols ?? 0}
                onChange={(e) =>
                  onSetFrozenPanes(table.frozenRows ?? 0, Number(e.target.value) || 0)
                }
                onKeyDown={(e) => e.stopPropagation()}
                className="tb-input w-full"
              />
            </label>
          </div>
          <div className="flex items-center justify-between gap-1 pt-1">
            <button
              type="button"
              onClick={() => {
                onSetFrozenPanes(primaryCoord.r, primaryCoord.c);
                setOpenMenu(null);
              }}
              className={btnCls(false, true)}
            >
              Hasta {formatCellRef(primaryCoord.r, primaryCoord.c)}
            </button>
            <button
              type="button"
              onClick={() => {
                onSetFrozenPanes(0, 0);
                setOpenMenu(null);
              }}
              className={btnCls(false, true)}
            >
              Liberar
            </button>
          </div>
        </div>
      )}

      {openMenu === 'cond' && (
        <div
          className="tb-popover absolute left-36 top-[118px] z-50 w-80 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Formato condicional ({selectionRefLabel})</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <select
              value={condOp}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => setCondOp(e.target.value as TableConditionOperator)}
              className="tb-select col-span-2"
            >
              <option value="gt">Mayor que (&gt;)</option>
              <option value="gte">Mayor o igual (&ge;)</option>
              <option value="lt">Menor que (&lt;)</option>
              <option value="lte">Menor o igual (&le;)</option>
              <option value="between">Entre dos valores</option>
              <option value="eq">Igual a (=)</option>
              <option value="neq">Distinto de (!=)</option>
              <option value="contains">Contiene texto</option>
            </select>
            <input
              type="text"
              value={condVal1}
              onChange={(e) => setCondVal1(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Valor 1"
              className="tb-input"
            />
            {condOp === 'between' && (
              <input
                type="text"
                value={condVal2}
                onChange={(e) => setCondVal2(e.target.value)}
                onKeyDown={(e) => e.stopPropagation()}
                placeholder="Valor 2"
                className="tb-input"
              />
            )}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-[var(--tb-text-muted)]">Estilo:</span>
            <ColorSwatchPicker
              value={condBg}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              onCommitColor={setCondBg}
              compact
              title="Color de fondo condicional"
              buttonClassName="h-[26px] px-1.5"
            />
            <ColorSwatchPicker
              value={condTextColor}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              onCommitColor={setCondTextColor}
              compact
              title="Color de texto condicional"
              label="A"
              buttonClassName="h-[26px] px-1.5"
            />
            <button
              type="button"
              onClick={() => setCondBold((b) => !b)}
              className={`${btnCls(condBold)} !w-7 !px-0 font-bold`}
              title="Negrita condicional"
            >
              B
            </button>
            <button
              type="button"
              onClick={() =>
                onAddConditionalRule({
                  range: effectiveBounds,
                  operator: condOp,
                  value1: condVal1,
                  value2: condOp === 'between' ? condVal2 : undefined,
                  backgroundColor: condBg,
                  textColor: condTextColor,
                  bold: condBold,
                })
              }
              className="tb-btn-primary !h-7 ml-auto"
            >
              Agregar regla
            </button>
          </div>
          {(table.conditionalRules?.length ?? 0) > 0 && (
            <div className="border-t border-[var(--tb-border)] pt-2 max-h-32 overflow-y-auto space-y-1">
              {table.conditionalRules!.map((rule) => (
                <div
                  key={rule.id}
                  className="flex items-center justify-between px-2 py-1 rounded bg-[var(--tb-seg-bg)] text-[11px]"
                >
                  <span className="truncate">
                    {formatRangeRef(rule.range.r1, rule.range.c1, rule.range.r2, rule.range.c2)}:{' '}
                    {rule.operator} {rule.value1}
                    {rule.value2 ? `..${rule.value2}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onRemoveConditionalRule(rule.id)}
                    className="p-0.5 rounded hover:opacity-75"
                    title="Eliminar regla"
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {openMenu === 'tableSetup' && (
        <div
          className="tb-popover absolute left-48 top-[118px] z-50 w-72 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Estilo y configuración de tabla</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div>
            <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">Estilos predefinidos</div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['default', 'Estándar'],
                  ['header-accent', 'Cabecera acento'],
                  ['banded', 'Filas alternas'],
                  ['minimal-tech', 'Minimal técnico'],
                ] as const
              ).map(([presetId, label]) => (
                <button
                  key={presetId}
                  type="button"
                  onClick={() => onApplyPreset(presetId)}
                  className={btnCls((table.preset || 'default') === presetId, true)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 flex flex-col gap-1.5">
            <label className="flex items-center justify-between cursor-pointer">
              <span>Mostrar líneas de cuadrícula</span>
              <input
                type="checkbox"
                checked={table.showGridlines !== false}
                onChange={onToggleGridlines}
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>Fila 1 como encabezado</span>
              <input
                type="checkbox"
                checked={table.hasHeaderRow}
                onChange={onToggleHeaderRow}
              />
            </label>
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 flex justify-between">
            <button
              type="button"
              onClick={() => {
                onDuplicateTable();
                setOpenMenu(null);
              }}
              className={btnCls(false, true)}
            >
              <CopyPlus size={12} /> Duplicar tabla completa
            </button>
          </div>
        </div>
      )}

      {openMenu === 'newTable' && (
        <div
          className="tb-popover absolute left-48 top-[42px] z-50 w-52 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              Nueva tabla {hoverNewGrid.r} × {hoverNewGrid.c}
            </span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-8 gap-1">
            {Array.from({ length: 64 }, (_, idx) => {
              const r = Math.floor(idx / 8) + 1;
              const c = (idx % 8) + 1;
              const active = r <= hoverNewGrid.r && c <= hoverNewGrid.c;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onMouseEnter={() => setHoverNewGrid({ r, c })}
                  onClick={() => {
                    onCreateNewTable(r, c);
                    setOpenMenu(null);
                  }}
                  className="w-4 h-4 rounded-xs border transition-colors"
                  style={{
                    borderColor: active ? 'var(--ui-accent)' : 'var(--tb-border)',
                    backgroundColor: active ? 'var(--tb-active-bg)' : 'var(--tb-seg-bg)',
                  }}
                  title={`${r} filas × ${c} columnas`}
                />
              );
            })}
          </div>
        </div>
      )}

      {openMenu === 'print' && (
        <div
          className="tb-popover absolute right-3 top-[42px] z-50 w-72 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Impresión y PDF de tabla</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onUpdatePrintConfig({ orientation: 'portrait' })}
              className={btnCls(activePrintConfig.orientation === 'portrait', true)}
            >
              Vertical
            </button>
            <button
              type="button"
              onClick={() => onUpdatePrintConfig({ orientation: 'landscape' })}
              className={btnCls(activePrintConfig.orientation === 'landscape', true)}
            >
              Horizontal
            </button>
          </div>
          <label className="flex items-center justify-between">
            <span className="text-[var(--tb-text-muted)]">Márgenes (mm)</span>
            <input
              type="number"
              min={0}
              max={40}
              value={activePrintConfig.marginMm}
              onChange={(e) =>
                onUpdatePrintConfig({ marginMm: Number(e.target.value) || 0 })
              }
              onKeyDown={(e) => e.stopPropagation()}
              className="tb-input w-16"
            />
          </label>
          <div className="space-y-1">
            <span className="text-[10px] text-[var(--tb-text-muted)] block">
              Área de impresión
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  onUpdatePrintConfig({ printArea: 'all', printRange: undefined })
                }
                className={btnCls(activePrintConfig.printArea === 'all', true)}
              >
                Tabla completa
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdatePrintConfig({
                    printArea: 'range',
                    printRange: effectiveBounds,
                  })
                }
                className={btnCls(activePrintConfig.printArea === 'range', true)}
              >
                Rango ({selectionRefLabel})
              </button>
            </div>
          </div>
          <div className="space-y-1">
            <span className="text-[10px] text-[var(--tb-text-muted)] block">Escala</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onUpdatePrintConfig({ scalingMode: '100' })}
                className={btnCls(activePrintConfig.scalingMode === '100', true)}
              >
                Tamaño 100%
              </button>
              <button
                type="button"
                onClick={() => onUpdatePrintConfig({ scalingMode: 'fit-width' })}
                className={btnCls(activePrintConfig.scalingMode === 'fit-width', true)}
              >
                Ajustar al ancho
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onExportTablePdf();
            }}
            className="tb-btn-primary w-full !h-8"
          >
            <Printer size={13} />
            <span>Exportar tabla a PDF</span>
          </button>
        </div>
      )}

      {openMenu === 'help' && (
        <div
          className="tb-popover absolute left-80 top-[42px] z-50 w-80 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Guía rápida de cálculo y atajos</span>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              className="tb-btn !h-6 !w-6 !px-0"
            >
              <X size={13} />
            </button>
          </div>
          <div className="space-y-1 text-[11px] text-[var(--tb-text-muted)]">
            <p>
              <strong className="text-[var(--tb-text)]">Fórmulas:</strong> inicia con{' '}
              <span className="font-mono">=</span> (ej.{' '}
              <span className="font-mono">=SUMA(A1:B4)</span>,{' '}
              <span className="font-mono">=PROMEDIO(C1:C6)</span>,{' '}
              <span className="font-mono">=SI(A1&gt;10; &quot;OK&quot;; &quot;Bajo&quot;)</span>).
            </p>
            <p>
              <strong className="text-[var(--tb-text)]">Autorrelleno:</strong> arrastra el cuadro
              de la esquina inferior derecha de la selección para extender series o fórmulas.
            </p>
            <p>
              <strong className="text-[var(--tb-text)]">Redimensionar:</strong> arrastra las
              divisiones entre letras (<span className="font-mono">A|B</span>) o números (
              <span className="font-mono">1|2</span>), o usa el control numérico{' '}
              <span className="font-mono">Formato → Tamaño</span>.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

// 4. Barra inferior de hojas y métricas en vivo del editor de tablas
export interface TableStatusBarProps {
  table: TableObject;
  selectedCells: TableCellCoord[];
  zoomPercent: number;
  tables?: TableObject[];
  onSelectTable?: (tableId: string) => void;
  onCreateNewTable?: (rows: number, cols: number) => void;
}

function formatStatusStat(val: number): string {
  if (!Number.isFinite(val)) return '0';
  const rounded = Math.round(val * 10000) / 10000;
  return Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toLocaleString('es-ES', { maximumFractionDigits: 4 });
}

export const TableStatusBar: React.FC<TableStatusBarProps> = ({
  table,
  selectedCells,
  zoomPercent,
  tables,
  onSelectTable,
  onCreateNewTable,
}) => {
  const stats = useMemo(() => {
    let sum = 0;
    let numericCount = 0;
    const seen = new Set<string>();
    for (const pt of selectedCells) {
      const key = `${pt.r}:${pt.c}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const cell = table.cells[pt.r]?.[pt.c];
      if (!cell || cell.mergedInto || cell.evalError) continue;
      const num = parseNumericFromText(cell.content || '');
      if (num !== null) {
        sum += num;
        numericCount++;
      }
    }
    return {
      cellCount: seen.size,
      numericCount,
      sumText: formatStatusStat(sum),
      avgText: numericCount > 0 ? formatStatusStat(sum / numericCount) : '—',
    };
  }, [table.cells, selectedCells]);

  const sheetTables = tables && tables.length > 0 ? tables : [table];

  return (
    <div
      data-export-ignore="true"
      onPointerDown={(e) => e.stopPropagation()}
      className="no-print tb-statusbar h-8 px-3 flex items-center justify-between gap-3 text-[11px] select-none shrink-0 z-20 tabular-nums"
    >
      {/* Pestañas inferiores de tablas/hojas del tablero */}
      <div className="flex items-center gap-1 min-w-0 overflow-x-auto canvas-no-scrollbar">
        {sheetTables.map((tbl, idx) => {
          const isActive = tbl.id === table.id;
          return (
            <button
              key={tbl.id}
              type="button"
              onClick={() => onSelectTable?.(tbl.id)}
              className={`tb-sheet-tab ${isActive ? 'tb-sheet-tab-active' : ''}`}
              title={`Ir a ${tbl.name || `Hoja ${idx + 1}`}`}
            >
              <span>{tbl.name || `Hoja ${idx + 1}`}</span>
            </button>
          );
        })}
        {onCreateNewTable && (
          <button
            type="button"
            onClick={() => onCreateNewTable(4, 4)}
            className="tb-btn !h-6 !w-6 !px-0"
            title="Crear una nueva tabla en el tablero"
          >
            <Plus size={12} />
          </button>
        )}
      </div>

      {/* Métricas en vivo de selección y dimensiones */}
      <div className="flex items-center gap-3.5 shrink-0">
        {stats.numericCount > 0 && (
          <>
            <span>Suma: {stats.sumText}</span>
            <span>Promedio: {stats.avgText}</span>
          </>
        )}
        <span>Cuenta: {stats.numericCount > 0 ? stats.numericCount : stats.cellCount}</span>
        <span>
          {table.rows} {table.rows === 1 ? 'fila' : 'filas'} × {table.cols}{' '}
          {table.cols === 1 ? 'columna' : 'columnas'}
        </span>
        <span>{zoomPercent} %</span>
      </div>
    </div>
  );
};
