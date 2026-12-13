// V1.11.16: Barra contextual integral rediseñada del editor de tablas, barra de fórmulas, barra de estado y mini-barra flotante
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  Check,
  ChevronDown,
  Combine,
  CopyPlus,
  Eraser,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Filter,
  Grid3X3,
  Highlighter,
  Maximize2,
  Paintbrush,
  Pin,
  Plus,
  Printer,
  Redo2,
  Search,
  Sparkles,
  Split,
  Table2,
  Trash2,
  Undo2,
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
import {
  applyFormattingToTableCells,
  applyTableBorderPreset,
  getTableCellsBatchSummary,
  mergeTableCells,
  sortTableByColumn,
  unmergeTableCells,
  type TableCellCoord,
  type TableCellsBatchSummary,
} from '../utils/tableUtils';
import {
  colIndexToLetters,
  formatCellRef,
  formatRangeRef,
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

  // Barra de fórmulas
  onCommitCellFormulaOrValue: (r: number, c: number, rawValue: string) => void;
  onCancelFormulaEdit?: () => void;

  // Filas y columnas
  onInsertRow: (where: 'above' | 'below') => void;
  onInsertCol: (where: 'left' | 'right') => void;
  onDeleteSelectedRows: () => void;
  onDeleteSelectedCols: () => void;
  onSetColWidth: (colIdx: number, widthPx: number) => void;
  onSetRowHeight: (rowIdx: number, heightPx: number) => void;
  onAutoFitCol: (colIdx: number) => void;
  onAutoFitRow: (rowIdx: number) => void;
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

type TableRibbonTab = 'inicio' | 'insertar' | 'datos' | 'formato' | 'vista';

type OpenMenuKey =
  | null
  | 'find'
  | 'rowsCols'
  | 'borders'
  | 'filter'
  | 'freeze'
  | 'cond'
  | 'tableSetup'
  | 'newTable'
  | 'print';

const NUMBER_FORMAT_OPTIONS: { value: TableNumberFormatKind; label: string }[] = [
  { value: 'general', label: 'General' },
  { value: 'number', label: 'Número' },
  { value: 'decimal', label: 'Decimal' },
  { value: 'percent', label: 'Porcentaje' },
  { value: 'currency', label: 'Moneda' },
  { value: 'date', label: 'Fecha' },
  { value: 'text', label: 'Texto' },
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
  onCommitCellFormulaOrValue,
  onCancelFormulaEdit,
  onInsertRow,
  onInsertCol,
  onDeleteSelectedRows,
  onDeleteSelectedCols,
  onSetColWidth,
  onSetRowHeight,
  onAutoFitCol,
  onAutoFitRow,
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
  const [activeTab, setActiveTab] = useState<TableRibbonTab>('inicio');
  const [openMenu, setOpenMenu] = useState<OpenMenuKey>(null);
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
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [openMenu]);

  // Estados locales de popovers y edición inline de nombre
  const [editingTitle, setEditingTitle] = useState(false);
  const [nameDraft, setNameDraft] = useState(table.name || documentName || 'Tabla 1');
  useEffect(() => {
    setNameDraft(table.name || documentName || 'Tabla 1');
    setEditingTitle(false);
  }, [table.id, table.name, documentName]);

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

  const currentColW = table.colWidths[primaryCoord.c] ?? 120;
  const currentRowH = table.rowHeights[primaryCoord.r] ?? 36;
  const [colWInput, setColWInput] = useState(String(currentColW));
  const [rowHInput, setRowHInput] = useState(String(currentRowH));
  useEffect(() => {
    setColWInput(String(currentColW));
  }, [currentColW, primaryCoord.c]);
  useEffect(() => {
    setRowHInput(String(currentRowH));
  }, [currentRowH, primaryCoord.r]);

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

  const segBtnCls = (active?: boolean | 'mixed') =>
    ['tb-seg-btn', active === true ? 'tb-seg-btn-active' : ''].filter(Boolean).join(' ');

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

  const renderFontGroup = () => (
    <div className="tb-group">
      <div className="flex items-center gap-1 h-7">
        <select
          value={activeFont === 'mixed' ? '__mixed__' : activeFont}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => {
            if (e.target.value === '__mixed__') return;
            onApplyStylePatch({ fontFamily: e.target.value as TextFontFamily });
          }}
          className="tb-select max-w-[132px]"
          title="Tipografía"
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

        <div className="flex items-center h-7 rounded-[6px] border border-[var(--tb-border)] bg-[var(--tb-bg)] px-0.5">
          <button
            type="button"
            onClick={() => onStepFontSize(-1)}
            className="tb-btn !h-6 !px-1.5 text-[11px]"
            title="Reducir tamaño de fuente"
          >
            A−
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
            className="tb-btn !h-6 !px-1.5 text-[11px]"
            title="Aumentar tamaño de fuente"
          >
            A+
          </button>
        </div>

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

        <ColorSwatchPicker
          value={activeColor}
          customSwatches={customSwatches}
          onUpdateCustomSwatches={onUpdateCustomSwatches}
          onCommitColor={(color) => onApplyStylePatch({ color })}
          compact
          title="Color de texto"
          label="A"
          buttonClassName="h-7 px-1.5"
        />

        <ColorSwatchPicker
          value={activeFill}
          customSwatches={customSwatches}
          onUpdateCustomSwatches={onUpdateCustomSwatches}
          allowTransparent
          onCommitColor={(color) => onApplyFillColor(color)}
          compact
          title="Color de relleno de celda"
          buttonClassName="h-7 px-1.5"
        />
      </div>
      <div className="tb-group-label">Fuente</div>
    </div>
  );

  const renderAlignmentGroup = () => (
    <div className="tb-group">
      <div className="flex items-center gap-1.5 h-7">
        <div className="tb-seg" role="group" aria-label="Alineación horizontal">
          <button
            type="button"
            onClick={() => onApplyAlign('left')}
            className={segBtnCls(summary.align === 'left')}
            title="Alinear a la izquierda"
          >
            <AlignLeft size={13} />
          </button>
          <button
            type="button"
            onClick={() => onApplyAlign('center')}
            className={segBtnCls(summary.align === 'center')}
            title="Centrar horizontalmente"
          >
            <AlignCenter size={13} />
          </button>
          <button
            type="button"
            onClick={() => onApplyAlign('right')}
            className={segBtnCls(summary.align === 'right')}
            title="Alinear a la derecha"
          >
            <AlignRight size={13} />
          </button>
        </div>

        <div className="tb-seg" role="group" aria-label="Alineación vertical">
          <button
            type="button"
            onClick={() => onApplyVerticalAlign('top')}
            className={segBtnCls(summary.verticalAlign === 'top')}
            title="Alinear arriba"
          >
            Sup
          </button>
          <button
            type="button"
            onClick={() => onApplyVerticalAlign('middle')}
            className={segBtnCls(summary.verticalAlign === 'middle')}
            title="Alinear al medio"
          >
            Med
          </button>
          <button
            type="button"
            onClick={() => onApplyVerticalAlign('bottom')}
            className={segBtnCls(summary.verticalAlign === 'bottom')}
            title="Alinear abajo"
          >
            Inf
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleWrapText}
          className={btnCls(activeWrapText)}
          title="Ajustar texto dentro de la celda"
        >
          <span>Ajustar texto</span>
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
          className={btnCls(hasMergedSelected)}
          title={
            hasMergedSelected && selectedCells.length < 2
              ? 'Separar celdas combinadas'
              : 'Combinar celdas seleccionadas'
          }
        >
          <span>{hasMergedSelected && selectedCells.length < 2 ? 'Separar' : 'Combinar'}</span>
        </button>
        {hasMergedSelected && selectedCells.length >= 2 && (
          <button
            type="button"
            onClick={onUnmergeCells}
            className={btnCls(false)}
            title="Separar celdas combinadas"
          >
            <Split size={12} />
            <span>Separar</span>
          </button>
        )}
      </div>
      <div className="tb-group-label">Alineación</div>
    </div>
  );

  const renderNumberGroup = (includeThousands = false) => (
    <div className="tb-group">
      <div className="flex items-center gap-1 h-7">
        <select
          value={activeNumberKind}
          onPointerDown={(e) => e.stopPropagation()}
          onChange={(e) => onSetNumberFormat(e.target.value as TableNumberFormatKind)}
          className="tb-select min-w-[84px]"
          title="Formato de número"
        >
          {NUMBER_FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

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
          onClick={() => onSetNumberFormat('currency')}
          className={`${btnCls(activeNumberKind === 'currency')} !px-2`}
          title="Formato Moneda ($)"
        >
          $
        </button>
        {includeThousands && (
          <button
            type="button"
            onClick={onToggleThousands}
            className={`${btnCls(Boolean(activeCellObj?.numberFormat?.thousandsSeparator))} !px-2 font-mono`}
            title="Separador de miles (1,000)"
          >
            0,0
          </button>
        )}
        <button
          type="button"
          onClick={() => onStepDecimals(-1)}
          className={`${btnCls(false)} !px-1.5 font-mono text-[11px]`}
          title="Quitar decimal"
        >
          .0←
        </button>
        <button
          type="button"
          onClick={() => onStepDecimals(1)}
          className={`${btnCls(false)} !px-1.5 font-mono text-[11px]`}
          title="Agregar decimal"
        >
          .0→
        </button>
      </div>
      <div className="tb-group-label">Número</div>
    </div>
  );

  const renderClipboardGroup = () => (
    <div className="tb-group">
      <div className="flex items-center gap-0.5 h-7">
        <button
          type="button"
          disabled={!canPasteCells}
          onClick={onPasteCells}
          className={btnCls(false)}
          title="Pegar celdas (Ctrl+V)"
        >
          <span>Pegar</span>
        </button>
        <button
          type="button"
          onClick={onCutCells}
          className={btnCls(false)}
          title="Cortar celdas (Ctrl+X)"
        >
          <span>Cortar</span>
        </button>
        <button
          type="button"
          onClick={onCopyCells}
          className={btnCls(false)}
          title="Copiar celdas (Ctrl+C)"
        >
          <span>Copiar</span>
        </button>
        <button
          type="button"
          onClick={onToggleFormatPainter}
          className={btnCls(formatPainterActive)}
          title="Copiar formato (brocha): activa y haz clic en la celda o rango destino"
        >
          <span>Copiar formato</span>
        </button>
      </div>
      <div className="tb-group-label">Portapapeles</div>
    </div>
  );

  const renderCellsGroup = () => (
    <div className="tb-group">
      <div className="flex items-center gap-0.5 h-7">
        <button
          type="button"
          onClick={() => onInsertRow('below')}
          className={btnCls(false)}
          title="Insertar fila debajo"
        >
          <span>+ Fila</span>
        </button>
        <button
          type="button"
          onClick={() => onInsertCol('right')}
          className={btnCls(false)}
          title="Insertar columna a la derecha"
        >
          <span>+ Col</span>
        </button>
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'rowsCols' ? null : 'rowsCols'))}
          className={btnCls(openMenu === 'rowsCols')}
          title="Administrar filas y columnas (insertar, eliminar, tamaño, ocultar y mover)"
        >
          <span>Filas/Cols</span>
          <ChevronDown size={11} className="opacity-70" />
        </button>
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'borders' ? null : 'borders'))}
          className={btnCls(openMenu === 'borders')}
          title="Bordes de celda"
        >
          <span>Bordes</span>
          <ChevronDown size={11} className="opacity-70" />
        </button>
        <button
          type="button"
          onClick={() => setOpenMenu((m) => (m === 'tableSetup' ? null : 'tableSetup'))}
          className={btnCls(openMenu === 'tableSetup')}
          title="Estilo de tabla, nombre, cuadrícula y duplicar"
        >
          <span>Estilo</span>
          <ChevronDown size={11} className="opacity-70" />
        </button>
        <button
          type="button"
          onClick={onClearCells}
          className={`${btnCls(false)} !px-1.5`}
          title="Borrar contenido sin quitar estilos (Supr)"
        >
          <Eraser size={13} />
        </button>
      </div>
      <div className="tb-group-label">Celdas</div>
    </div>
  );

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
      {/* 1. Barra superior */}
      <div className="tb-topbar flex items-center justify-between gap-3 px-3 h-9">
        <div className="flex items-center gap-1.5 min-w-0">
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
          <div className="tb-vsep mx-1" />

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
              className="tb-input !h-6 w-32 text-xs font-semibold"
            />
          ) : (
            <button
              type="button"
              onClick={() => setEditingTitle(true)}
              className="px-1.5 py-0.5 rounded text-[12px] font-semibold truncate max-w-[150px] hover:bg-[var(--tb-hover)]"
              title="Haz clic para renombrar la tabla"
            >
              {table.name || documentName || 'Tabla 1'}
            </button>
          )}

          <nav className="flex items-center gap-0.5 ml-2" aria-label="Pestañas del editor de tablas">
            {(
              [
                ['inicio', 'Inicio'],
                ['insertar', 'Insertar'],
                ['datos', 'Datos'],
                ['formato', 'Formato'],
                ['vista', 'Vista'],
              ] as [TableRibbonTab, string][]
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`tb-tab ${activeTab === tabId ? 'tb-tab-active' : ''}`}
              >
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'find' ? null : 'find'))}
            className="tb-search-box min-w-[168px] justify-between"
            title="Buscar y reemplazar en tabla (Ctrl+F / Ctrl+H)"
          >
            <span className="flex items-center gap-1.5">
              <Search size={13} />
              <span>{findQuery ? findQuery : 'Buscar en la tabla'}</span>
            </span>
            <span className="text-[11px] opacity-75">Ctrl+F</span>
          </button>

          <button
            type="button"
            onClick={() => setOpenMenu((m) => (m === 'newTable' ? null : 'newTable'))}
            className={btnCls(openMenu === 'newTable', true)}
            title="Insertar una nueva tabla"
          >
            <FileSpreadsheet size={13} />
            <span>Nueva</span>
          </button>

          <div className="inline-flex items-center">
            <button
              type="button"
              onClick={onExportTablePdf}
              className="tb-btn-primary !rounded-r-none"
              title="Exportar tabla a PDF"
            >
              <Printer size={13} />
              <span>Exportar PDF</span>
            </button>
            <button
              type="button"
              onClick={() => setOpenMenu((m) => (m === 'print' ? null : 'print'))}
              className="tb-btn-primary !px-1.5 !rounded-l-none border-l border-white/25"
              title="Configurar página, márgenes y área de exportación PDF"
            >
              <ChevronDown size={12} />
            </button>
          </div>

          {editingCell && onFinishCellEdit && (
            <button
              type="button"
              onClick={onFinishCellEdit}
              className={btnCls(true)}
              title="Confirmar celda y salir de edición (Esc)"
            >
              <Check size={13} />
              <span>Listo</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Cinta de una sola fila con grupos etiquetados y separadores verticales */}
      <div className="tb-ribbon flex items-stretch flex-nowrap overflow-x-auto px-1">
        {activeTab === 'inicio' && (
          <>
            {renderClipboardGroup()}
            <div className="tb-group-sep" />
            {renderFontGroup()}
            <div className="tb-group-sep" />
            {renderAlignmentGroup()}
            <div className="tb-group-sep" />
            {renderNumberGroup(false)}
            <div className="tb-group-sep" />
            {renderCellsGroup()}
          </>
        )}

        {activeTab === 'insertar' && (
          <>
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'newTable' ? null : 'newTable'))}
                  className={btnCls(openMenu === 'newTable')}
                  title="Insertar nueva tabla eligiendo filas y columnas"
                >
                  <FileSpreadsheet size={13} />
                  <span>Nueva tabla</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onDuplicateTable}
                  className={btnCls(false)}
                  title="Duplicar tabla completa en el lienzo"
                >
                  <CopyPlus size={13} />
                  <span>Duplicar tabla</span>
                </button>
                <button
                  type="button"
                  onClick={onDuplicateRange}
                  className={btnCls(false)}
                  title="Duplicar rango seleccionado debajo"
                >
                  <CopyPlus size={13} />
                  <span>Duplicar rango</span>
                </button>
              </div>
              <div className="tb-group-label">Tablas</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button type="button" onClick={() => onInsertRow('above')} className={btnCls(false)}>
                  <Plus size={12} />
                  <span>Fila arriba</span>
                </button>
                <button type="button" onClick={() => onInsertRow('below')} className={btnCls(false)}>
                  <Plus size={12} />
                  <span>Fila debajo</span>
                </button>
                <button type="button" onClick={() => onInsertCol('left')} className={btnCls(false)}>
                  <Plus size={12} />
                  <span>Col izq.</span>
                </button>
                <button type="button" onClick={() => onInsertCol('right')} className={btnCls(false)}>
                  <Plus size={12} />
                  <span>Col der.</span>
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelectedRows}
                  className={btnCls(false)}
                  title="Eliminar fila(s) seleccionada(s)"
                >
                  <Trash2 size={12} />
                  <span>Eliminar fila</span>
                </button>
                <button
                  type="button"
                  onClick={onDeleteSelectedCols}
                  className={btnCls(false)}
                  title="Eliminar columna(s) seleccionada(s)"
                >
                  <Trash2 size={12} />
                  <span>Eliminar col</span>
                </button>
              </div>
              <div className="tb-group-label">Filas y columnas</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  disabled={selectedCells.length < 2}
                  onClick={onMergeCells}
                  className={btnCls(false)}
                >
                  <Combine size={13} />
                  <span>Combinar</span>
                </button>
                <button
                  type="button"
                  disabled={!hasMergedSelected}
                  onClick={onUnmergeCells}
                  className={btnCls(false)}
                >
                  <Split size={13} />
                  <span>Separar</span>
                </button>
                <button type="button" onClick={onClearCells} className={btnCls(false)}>
                  <Eraser size={13} />
                  <span>Borrar contenido</span>
                </button>
              </div>
              <div className="tb-group-label">Celdas</div>
            </div>
          </>
        )}

        {activeTab === 'datos' && (
          <>
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => onSortColumn('asc')}
                  className={btnCls(false)}
                  title="Ordenar columna activa ascendente (A→Z / 0→9)"
                >
                  <ArrowUpDown size={13} />
                  <span>Ordenar A→Z</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSortColumn('desc')}
                  className={btnCls(false)}
                  title="Ordenar columna activa descendente (Z→A / 9→0)"
                >
                  <ArrowUpDown size={13} />
                  <span>Ordenar Z→A</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'filter' ? null : 'filter'))}
                  className={btnCls(openMenu === 'filter' || (table.filters?.length ?? 0) > 0)}
                  title="Filtrar filas por columna"
                >
                  <Filter size={13} />
                  <span>Filtro</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  disabled={(table.filters?.length ?? 0) === 0}
                  onClick={onClearFilters}
                  className={btnCls(false)}
                  title="Quitar todos los filtros activos"
                >
                  <span>Quitar filtros</span>
                </button>
              </div>
              <div className="tb-group-label">Ordenar y filtrar</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'freeze' ? null : 'freeze'))}
                  className={btnCls(
                    openMenu === 'freeze' ||
                      (table.frozenRows ?? 0) > 0 ||
                      (table.frozenCols ?? 0) > 0
                  )}
                  title="Inmovilizar filas o columnas superiores/izquierdas"
                >
                  <Pin size={13} />
                  <span>Inmovilizar</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'cond' ? null : 'cond'))}
                  className={btnCls(
                    openMenu === 'cond' || (table.conditionalRules?.length ?? 0) > 0
                  )}
                  title="Formato condicional por reglas de valor"
                >
                  <Highlighter size={13} />
                  <span>Formato condicional</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
              </div>
              <div className="tb-group-label">Análisis</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={onDuplicateRange}
                  className={btnCls(false)}
                  title="Duplicar rango seleccionado debajo desplazando fórmulas"
                >
                  <CopyPlus size={13} />
                  <span>Duplicar rango</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'find' ? null : 'find'))}
                  className={btnCls(openMenu === 'find')}
                  title="Buscar y reemplazar en tabla (Ctrl+F)"
                >
                  <Search size={13} />
                  <span>Buscar</span>
                </button>
              </div>
              <div className="tb-group-label">Herramientas</div>
            </div>
          </>
        )}

        {activeTab === 'formato' && (
          <>
            {renderFontGroup()}
            <div className="tb-group-sep" />
            {renderAlignmentGroup()}
            <div className="tb-group-sep" />
            {renderNumberGroup(true)}
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'borders' ? null : 'borders'))}
                  className={btnCls(openMenu === 'borders')}
                >
                  <Grid3X3 size={13} />
                  <span>Bordes</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  onClick={onToggleFormatPainter}
                  className={btnCls(formatPainterActive)}
                >
                  <Paintbrush size={13} />
                  <span>Copiar formato</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'tableSetup' ? null : 'tableSetup'))}
                  className={btnCls(openMenu === 'tableSetup')}
                >
                  <Sparkles size={13} />
                  <span>Estilo</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
              </div>
              <div className="tb-group-label">Bordes y estilo</div>
            </div>
          </>
        )}

        {activeTab === 'vista' && (
          <>
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={onToggleGridlines}
                  className={btnCls(table.showGridlines !== false)}
                  title="Mostrar u ocultar líneas de cuadrícula"
                >
                  <Grid3X3 size={13} />
                  <span>Cuadrícula</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleHeaderRow}
                  className={btnCls(table.hasHeaderRow)}
                  title="Usar fila 1 como encabezado"
                >
                  <Table2 size={13} />
                  <span>Fila encabezado</span>
                </button>
              </div>
              <div className="tb-group-label">Mostrar</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'freeze' ? null : 'freeze'))}
                  className={btnCls(
                    openMenu === 'freeze' ||
                      (table.frozenRows ?? 0) > 0 ||
                      (table.frozenCols ?? 0) > 0
                  )}
                >
                  <Pin size={13} />
                  <span>Inmovilizar</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button
                  type="button"
                  disabled={!hasHiddenRows}
                  onClick={onShowAllRows}
                  className={btnCls(false)}
                >
                  <Eye size={13} />
                  <span>Mostrar filas</span>
                </button>
                <button
                  type="button"
                  disabled={!hasHiddenCols}
                  onClick={onShowAllCols}
                  className={btnCls(false)}
                >
                  <Eye size={13} />
                  <span>Mostrar cols</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAutoFitCol(primaryCoord.c)}
                  className={btnCls(false)}
                >
                  <Maximize2 size={13} />
                  <span>Autoajustar col</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAutoFitRow(primaryCoord.r)}
                  className={btnCls(false)}
                >
                  <Maximize2 size={13} />
                  <span>Autoajustar fila</span>
                </button>
              </div>
              <div className="tb-group-label">Paneles y tamaño</div>
            </div>
            <div className="tb-group-sep" />
            <div className="tb-group">
              <div className="flex items-center gap-1 h-7">
                <button
                  type="button"
                  onClick={() => setOpenMenu((m) => (m === 'print' ? null : 'print'))}
                  className={btnCls(openMenu === 'print')}
                >
                  <Printer size={13} />
                  <span>Configurar PDF</span>
                  <ChevronDown size={11} className="opacity-70" />
                </button>
                <button type="button" onClick={onExportTablePdf} className="tb-btn-primary">
                  <Printer size={13} />
                  <span>Exportar PDF</span>
                </button>
              </div>
              <div className="tb-group-label">Impresión</div>
            </div>
          </>
        )}
      </div>

      {/* 3. Barra de fórmulas independiente */}
      <div className="tb-formulabar flex items-center gap-2 px-3 py-1.5">
        <div className="tb-namebox" title="Celda o rango seleccionado">
          {selectionRefLabel}
        </div>
        <span
          className="text-[12px] font-serif italic font-semibold text-[var(--tb-text-muted)] px-1 shrink-0"
          title={'Barra de fórmulas: inicia con \'=\' para cálculos (ej. =SUMA(A1:A5), =SI(B2>10; "OK"; "Bajo"))'}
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
          className="tb-input flex-1 min-w-0 font-mono"
          style={{
            borderColor: activeCellObj?.evalError ? '#dc2626' : undefined,
          }}
        />
        <button
          type="button"
          onClick={commitFormulaBar}
          className={btnCls(false, true)}
          title="Aceptar valor o fórmula (Enter)"
        >
          <Check size={13} />
        </button>
        <button
          type="button"
          onClick={cancelFormulaBar}
          className={btnCls(false, true)}
          title="Cancelar edición (Esc)"
        >
          <X size={13} />
        </button>
        {activeCellObj?.evalError && (
          <span
            className="px-2 py-0.5 rounded text-[11px] font-semibold border border-[#dc2626] bg-red-50 text-red-700 shrink-0"
            title={activeCellObj.evalErrorTooltip || activeCellObj.evalError}
          >
            {activeCellObj.evalError}
          </span>
        )}
      </div>

      {/* Popovers contextuales (misma lógica intacta) */}
      {openMenu === 'find' && (
        <div
          className="tb-popover absolute right-4 top-[42px] z-50 w-80 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Buscar y reemplazar en tabla</span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
          {findFeedback && <div className="text-[11px] text-[var(--tb-text-muted)]">{findFeedback}</div>}
          <div className="flex items-center justify-end gap-1.5 pt-1">
            <button type="button" onClick={() => void handleFindRun('find')} className={btnCls(false, true)}>
              Buscar
            </button>
            <button type="button" onClick={() => void handleFindRun('replaceOne')} className={btnCls(false, true)}>
              Reemplazar
            </button>
            <button type="button" onClick={() => void handleFindRun('replaceAll')} className="tb-btn-primary">
              Reemplazar todo
            </button>
          </div>
        </div>
      )}

      {openMenu === 'rowsCols' && (
        <div
          className="tb-popover absolute right-40 top-[92px] z-50 w-80 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              Filas y columnas ({formatCellRef(primaryCoord.r, primaryCoord.c)})
            </span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button type="button" onClick={() => onInsertRow('above')} className={btnCls(false, true)}>
              + Fila arriba
            </button>
            <button type="button" onClick={() => onInsertRow('below')} className={btnCls(false, true)}>
              + Fila abajo
            </button>
            <button type="button" onClick={() => onInsertCol('left')} className={btnCls(false, true)}>
              + Col izquierda
            </button>
            <button type="button" onClick={() => onInsertCol('right')} className={btnCls(false, true)}>
              + Col derecha
            </button>
            <button type="button" onClick={onDeleteSelectedRows} className={btnCls(false, true)}>
              <Trash2 size={12} /> Eliminar fila(s)
            </button>
            <button type="button" onClick={onDeleteSelectedCols} className={btnCls(false, true)}>
              <Trash2 size={12} /> Eliminar col(s)
            </button>
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 grid grid-cols-2 gap-2">
            <div>
              <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">
                Ancho col {colIndexToLetters(primaryCoord.c)} (px)
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={28}
                  max={800}
                  value={colWInput}
                  onChange={(e) => setColWInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      const n = Number(colWInput);
                      if (Number.isFinite(n)) onSetColWidth(primaryCoord.c, n);
                    }
                  }}
                  onBlur={() => {
                    const n = Number(colWInput);
                    if (Number.isFinite(n)) onSetColWidth(primaryCoord.c, n);
                  }}
                  className="tb-input w-16"
                />
                <button
                  type="button"
                  onClick={() => onAutoFitCol(primaryCoord.c)}
                  className={btnCls(false, true)}
                  title="Autoajustar ancho"
                >
                  <Maximize2 size={11} /> Auto
                </button>
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--tb-text-muted)] mb-1">
                Alto fila {primaryCoord.r + 1} (px)
              </div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={20}
                  max={600}
                  value={rowHInput}
                  onChange={(e) => setRowHInput(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      const n = Number(rowHInput);
                      if (Number.isFinite(n)) onSetRowHeight(primaryCoord.r, n);
                    }
                  }}
                  onBlur={() => {
                    const n = Number(rowHInput);
                    if (Number.isFinite(n)) onSetRowHeight(primaryCoord.r, n);
                  }}
                  className="tb-input w-16"
                />
                <button
                  type="button"
                  onClick={() => onAutoFitRow(primaryCoord.r)}
                  className={btnCls(false, true)}
                  title="Autoajustar alto"
                >
                  <Maximize2 size={11} /> Auto
                </button>
              </div>
            </div>
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 grid grid-cols-2 gap-1.5">
            <button type="button" onClick={onHideRows} className={btnCls(false, true)}>
              <EyeOff size={12} /> Ocultar fila(s)
            </button>
            <button type="button" onClick={onHideCols} className={btnCls(false, true)}>
              <EyeOff size={12} /> Ocultar col(s)
            </button>
            {hasHiddenRows && (
              <button type="button" onClick={onShowAllRows} className={btnCls(false, true)}>
                <Eye size={12} /> Mostrar filas ({table.hiddenRows?.length})
              </button>
            )}
            {hasHiddenCols && (
              <button type="button" onClick={onShowAllCols} className={btnCls(false, true)}>
                <Eye size={12} /> Mostrar cols ({table.hiddenCols?.length})
              </button>
            )}
          </div>
          <div className="border-t border-[var(--tb-border)] pt-2 flex items-center justify-between gap-1">
            <span className="text-[10px] text-[var(--tb-text-muted)]">Reordenar:</span>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => onMoveRow(-1)} className={btnCls(false, true)} title="Mover fila arriba">
                <ArrowUp size={12} />
              </button>
              <button type="button" onClick={() => onMoveRow(1)} className={btnCls(false, true)} title="Mover fila abajo">
                <ArrowDown size={12} />
              </button>
              <button type="button" onClick={() => onMoveCol(-1)} className={btnCls(false, true)} title="Mover col izquierda">
                <ArrowLeft size={12} />
              </button>
              <button type="button" onClick={() => onMoveCol(1)} className={btnCls(false, true)} title="Mover col derecha">
                <ArrowRight size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      {openMenu === 'borders' && (
        <div
          className="tb-popover absolute right-24 top-[92px] z-50 w-72 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Bordes del rango</span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
              buttonClassName="h-7 px-1.5"
            />
          </div>
        </div>
      )}

      {openMenu === 'filter' && (
        <div
          className="tb-popover absolute left-52 top-[92px] z-50 w-72 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              Filtrar columna {colIndexToLetters(primaryCoord.c)}
            </span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
              className="tb-btn-primary"
            >
              Aplicar filtro
            </button>
          </div>
        </div>
      )}

      {openMenu === 'freeze' && (
        <div
          className="tb-popover absolute left-72 top-[92px] z-50 w-64 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Inmovilizar paneles</span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
              <X size={13} />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10px] text-[var(--tb-text-muted)] block">Filas superiores</span>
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
              <span className="text-[10px] text-[var(--tb-text-muted)] block">Cols izquierdas</span>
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
          className="tb-popover absolute left-96 top-[92px] z-50 w-80 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Formato condicional ({selectionRefLabel})</span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
              buttonClassName="h-7 px-1.5"
            />
            <ColorSwatchPicker
              value={condTextColor}
              customSwatches={customSwatches}
              onUpdateCustomSwatches={onUpdateCustomSwatches}
              onCommitColor={setCondTextColor}
              compact
              title="Color de texto condicional"
              label="A"
              buttonClassName="h-7 px-1.5"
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
              className="tb-btn-primary ml-auto"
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
                    className="p-0.5 rounded hover:text-red-500"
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
          className="tb-popover absolute right-8 top-[92px] z-50 w-72 p-3 space-y-2.5 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">Estilo y configuración de tabla</span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
          className="tb-popover absolute right-24 top-[42px] z-50 w-52 p-3 space-y-2 text-xs"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold">
              Nueva tabla {hoverNewGrid.r} × {hoverNewGrid.c}
            </span>
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
                    borderColor: active ? '#2563eb' : 'var(--tb-border)',
                    backgroundColor: active ? '#dbeafe' : 'var(--tb-seg-bg)',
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
            <button type="button" onClick={() => setOpenMenu(null)} className="tb-btn !h-6 !w-6 !px-0">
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
            <span className="text-[10px] text-[var(--tb-text-muted)] block">Área de impresión</span>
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
    </div>
  );
};

// 4. Barra de estado inferior del editor de tablas
export interface TableStatusBarProps {
  table: TableObject;
  selectedCells: TableCellCoord[];
  zoomPercent: number;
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

  return (
    <div
      data-export-ignore="true"
      onPointerDown={(e) => e.stopPropagation()}
      className="no-print tb-statusbar h-7 px-4 flex items-center justify-between gap-4 text-[11px] select-none shrink-0 z-20 tabular-nums"
    >
      <div className="flex items-center gap-4 min-w-0 truncate">
        <span>
          {stats.cellCount}{' '}
          {stats.cellCount === 1 ? 'celda seleccionada' : 'celdas seleccionadas'}
        </span>
        <span>Suma: {stats.sumText}</span>
        <span>Promedio: {stats.avgText}</span>
        <span>Cuenta: {stats.numericCount}</span>
      </div>
      <div className="flex items-center gap-4 shrink-0">
        <span>
          {table.rows} {table.rows === 1 ? 'fila' : 'filas'} × {table.cols}{' '}
          {table.cols === 1 ? 'columna' : 'columnas'}
        </span>
        <span>{zoomPercent} %</span>
      </div>
    </div>
  );
};

// 5. Mini-barra flotante oscura sobre la selección de celdas (se oculta al deseleccionar)
export interface TableSelectionMiniBarProps {
  table: TableObject;
  selectedCells: TableCellCoord[];
  zoom: number;
  x: number;
  y: number;
  onUpdateTable: (nextTable: TableObject, recordHistory: boolean) => void;
}

const MINI_FILL_SWATCHES = [
  '#ffffff',
  '#f1f5f9',
  '#dbeafe',
  '#dcfce7',
  '#fef9c3',
  '#fee2e2',
  '#f3e8ff',
  '#ffedd5',
];

export const TableSelectionMiniBar: React.FC<TableSelectionMiniBarProps> = ({
  table,
  selectedCells,
  zoom,
  x,
  y,
  onUpdateTable,
}) => {
  const [miniMenu, setMiniMenu] = useState<'fill' | 'borders' | 'filter' | null>(null);
  const [miniFilterOp, setMiniFilterOp] = useState<TableFilterOperator>('contains');
  const [miniFilterVal, setMiniFilterVal] = useState('');
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!miniMenu) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setMiniMenu(null);
      }
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [miniMenu]);

  const summary = useMemo(
    () => getTableCellsBatchSummary(table, selectedCells),
    [table, selectedCells]
  );

  const hasMerged = useMemo(
    () =>
      selectedCells.some((pt) => {
        const cell = table.cells[pt.r]?.[pt.c];
        return Boolean(
          cell && ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1 || cell.mergedInto)
        );
      }),
    [selectedCells, table.cells]
  );

  const primaryCol = selectedCells[0]?.c ?? 0;
  const invScale = 1 / Math.max(0.25, Math.min(3, zoom || 1));
  const anchorTop = y < 28 ? -32 : y - 10;

  return (
    <div
      ref={wrapRef}
      data-export-ignore="true"
      onPointerDown={(e) => {
        e.stopPropagation();
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag !== 'INPUT' && tag !== 'SELECT') {
          e.preventDefault();
        }
      }}
      className="no-print absolute z-40 pointer-events-auto"
      style={{
        left: Math.max(0, x),
        top: anchorTop,
        transform: `translateY(-100%) scale(${invScale})`,
        transformOrigin: 'left bottom',
      }}
    >
      <div className="tb-minibar">
        <button
          type="button"
          onClick={() =>
            onUpdateTable(
              applyFormattingToTableCells(table, selectedCells, {
                stylePatch: { bold: summary?.bold !== true },
              }),
              true
            )
          }
          className={`tb-minibar-btn !px-2 font-bold ${
            summary?.bold === true ? 'tb-minibar-btn-active' : ''
          }`}
          title="Negrita (Ctrl+B)"
        >
          B
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateTable(
              applyFormattingToTableCells(table, selectedCells, {
                stylePatch: { italic: summary?.italic !== true },
              }),
              true
            )
          }
          className={`tb-minibar-btn !px-2 italic font-serif ${
            summary?.italic === true ? 'tb-minibar-btn-active' : ''
          }`}
          title="Cursiva (Ctrl+I)"
        >
          I
        </button>
        <button
          type="button"
          onClick={() =>
            onUpdateTable(
              applyFormattingToTableCells(table, selectedCells, {
                stylePatch: { underline: summary?.underline !== true },
              }),
              true
            )
          }
          className={`tb-minibar-btn !px-2 underline ${
            summary?.underline === true ? 'tb-minibar-btn-active' : ''
          }`}
          title="Subrayado (Ctrl+U)"
        >
          U
        </button>

        <div className="tb-minibar-sep" />

        <button
          type="button"
          onClick={() => setMiniMenu((m) => (m === 'fill' ? null : 'fill'))}
          className={`tb-minibar-btn ${miniMenu === 'fill' ? 'tb-minibar-btn-active' : ''}`}
          title="Color de relleno"
        >
          Relleno
        </button>
        <button
          type="button"
          onClick={() => setMiniMenu((m) => (m === 'borders' ? null : 'borders'))}
          className={`tb-minibar-btn ${miniMenu === 'borders' ? 'tb-minibar-btn-active' : ''}`}
          title="Bordes"
        >
          Bordes
        </button>
        <button
          type="button"
          disabled={selectedCells.length < 2 && !hasMerged}
          onClick={() =>
            onUpdateTable(
              hasMerged && selectedCells.length < 2
                ? unmergeTableCells(table, selectedCells)
                : mergeTableCells(table, selectedCells),
              true
            )
          }
          className={`tb-minibar-btn ${hasMerged ? 'tb-minibar-btn-active' : ''}`}
          title={hasMerged && selectedCells.length < 2 ? 'Separar celdas' : 'Combinar celdas'}
        >
          {hasMerged && selectedCells.length < 2 ? 'Separar' : 'Combinar'}
        </button>

        <div className="tb-minibar-sep" />

        <button
          type="button"
          onClick={() => onUpdateTable(sortTableByColumn(table, primaryCol, 'asc'), true)}
          className="tb-minibar-btn"
          title="Ordenar columna ascendente (A→Z)"
        >
          A→Z
        </button>
        <button
          type="button"
          onClick={() => setMiniMenu((m) => (m === 'filter' ? null : 'filter'))}
          className={`tb-minibar-btn ${
            miniMenu === 'filter' || (table.filters?.length ?? 0) > 0
              ? 'tb-minibar-btn-active'
              : ''
          }`}
          title="Filtrar columna"
        >
          Filtro
        </button>
      </div>

      {miniMenu === 'fill' && (
        <div className="tb-popover mt-1.5 p-2 w-48 space-y-1.5 text-xs">
          <div className="grid grid-cols-4 gap-1.5">
            {MINI_FILL_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => {
                  onUpdateTable(
                    applyFormattingToTableCells(table, selectedCells, { backgroundColor: hex }),
                    true
                  );
                  setMiniMenu(null);
                }}
                className="h-6 rounded border border-[var(--tb-border)]"
                style={{ backgroundColor: hex }}
                title={hex}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              onUpdateTable(
                applyFormattingToTableCells(table, selectedCells, { backgroundColor: null }),
                true
              );
              setMiniMenu(null);
            }}
            className="tb-btn tb-btn-outlined w-full !h-6 text-[11px]"
          >
            Sin relleno
          </button>
        </div>
      )}

      {miniMenu === 'borders' && (
        <div className="tb-popover mt-1.5 p-2 w-48 grid grid-cols-2 gap-1 text-xs">
          {(
            [
              ['all', 'Todos'],
              ['outer', 'Exterior'],
              ['inner', 'Interior'],
              ['none', 'Sin bordes'],
            ] as const
          ).map(([presetId, label]) => (
            <button
              key={presetId}
              type="button"
              onClick={() => {
                onUpdateTable(applyTableBorderPreset(table, selectedCells, presetId), true);
                setMiniMenu(null);
              }}
              className="tb-btn tb-btn-outlined !h-6 text-[11px]"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {miniMenu === 'filter' && (
        <div className="tb-popover mt-1.5 p-2.5 w-60 space-y-1.5 text-xs">
          <div className="font-semibold text-[11px]">
            Filtrar col {colIndexToLetters(primaryCol)}
          </div>
          <select
            value={miniFilterOp}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => setMiniFilterOp(e.target.value as TableFilterOperator)}
            className="tb-select w-full !h-7 text-[11px]"
          >
            <option value="contains">Contiene</option>
            <option value="equals">Igual a</option>
            <option value="gt">Mayor que (&gt;)</option>
            <option value="lt">Menor que (&lt;)</option>
            <option value="non_empty">No vacío</option>
            <option value="empty">Vacío</option>
          </select>
          {miniFilterOp !== 'empty' && miniFilterOp !== 'non_empty' && (
            <input
              type="text"
              value={miniFilterVal}
              onChange={(e) => setMiniFilterVal(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder="Valor..."
              className="tb-input w-full !h-7 text-[11px]"
            />
          )}
          <div className="flex justify-between gap-1 pt-0.5">
            <button
              type="button"
              onClick={() => {
                const next = { ...table };
                delete next.filters;
                onUpdateTable(next, true);
                setMiniMenu(null);
              }}
              className="tb-btn tb-btn-outlined !h-6 text-[11px]"
            >
              Quitar
            </button>
            <button
              type="button"
              onClick={() => {
                const cur = table.filters || [];
                onUpdateTable(
                  {
                    ...table,
                    filters: [
                      ...cur.filter((f) => f.col !== primaryCol),
                      { col: primaryCol, operator: miniFilterOp, value: miniFilterVal },
                    ],
                  },
                  true
                );
                setMiniMenu(null);
              }}
              className="tb-btn-primary !h-6 text-[11px]"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
