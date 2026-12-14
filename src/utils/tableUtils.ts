import type {
  ParagraphListStyle,
  RichTextParagraph,
  SpellcheckLanguage,
  TableBorderEdge,
  TableBorderLineStyle,
  TableBorderPresetId,
  TableCellData,
  TableCellRangeRef,
  TableConditionalRule,
  TableFilterRule,
  TableFormulaErrorCode,
  TableNumberFormat,
  TableNumberFormatKind,
  TableObject,
  TablePresetId,
  TablePrintConfig,
  TableVerticalAlign,
  TextAlign,
  TextFontFamily,
  TextRunStyle,
} from '../types/whiteboard';
import { uid } from './id';
import {
  type ResolvedTextRunStyle,
  applyAlignToAllParagraphs,
  applyListStyleToAllParagraphs,
  applyStyleToAllParagraphs,
  clampTextFontSize,
  createParagraphsFromPlainText,
  deriveAggregateListStyle,
  getSelectionStyleSummary,
  isMathRun,
  normalizarContenidoTexto,
  normalizeParagraphs,
  normalizeTextAlign,
  paragraphsToPlainText,
  sanitizeStoredFontSize,
  stepFontSizeInRange,
  stepFontSizeValue,
} from './richText';
import { isValidSpellcheckLanguage } from './spellcheck/personalDictionary';
import { normalizeTextFontFamily } from './textFonts';
// OPT: 1.6 — Caché WeakMap para evitar re-normalizar tablas inmutadas en cada cuadro
import { getOrComputeNormalizedTable } from './textMeasureCache';
import {
  formatCellDisplayValue,
  generateAutofillStep,
  isFormulaString,
  parseNumericFromText,
  recalculateTableFormulas,
  remapFormulaIndices,
  shiftFormulaReferences,
} from './tableFormulaEngine';

// Límites y dimensiones base para tablas editables en coordenadas del mundo
export const TABLE_MAX_ROWS = 100;
export const TABLE_MAX_COLS = 26;
export const TABLE_MIN_COL_WIDTH = 56;
export const TABLE_MIN_ROW_HEIGHT = 34;
// V1.11.8-16: Mínimos compactos para compatibilidad retroactiva de tablas ya compactadas
export const TABLE_COMPACT_MIN_COL_WIDTH = 8;
export const TABLE_COMPACT_MIN_ROW_HEIGHT = 8;
export const TABLE_COMPACT_MIN_OUTER_SIZE = 40;
// V1.11.10-9: Mínimos seguros al redimensionar tablas sin NaN ni colapso de texto
export const TABLE_RESIZE_MIN_COL_WIDTH = 24;
export const TABLE_RESIZE_MIN_ROW_HEIGHT = 18;
// V1.11.10-5: Estilo tipográfico por defecto (12 pt legado en tablas sin valor guardado; 10 pt en tablas nuevas)
export const TABLE_DEFAULT_FONT_SIZE = 12;
export const TABLE_NEW_DEFAULT_FONT_SIZE = 10;
export const TABLE_DEFAULT_FONT_FAMILY: TextFontFamily = 'times';
export const TABLE_DEFAULT_COL_WIDTH = 132;
export const TABLE_DEFAULT_ROW_HEIGHT = 40;

export interface TableCellCoord {
  r: number;
  c: number;
}

// V1.11.10-5: Resuelve el estilo por defecto de una celda usando la configuración base de la tabla (Times New Roman 12 por defecto)
export function getTableDefaultRunStyle(
  table?: Partial<Pick<TableObject, 'fontSize' | 'color' | 'fontFamily'>>,
  isHeaderCell = false
): ResolvedTextRunStyle {
  const fontSize = sanitizeStoredFontSize(
    typeof table?.fontSize === 'number' && Number.isFinite(table.fontSize)
      ? table.fontSize
      : TABLE_DEFAULT_FONT_SIZE,
    TABLE_DEFAULT_FONT_SIZE
  );
  const color =
    typeof table?.color === 'string' && table.color.trim()
      ? table.color
      : '#0f172a';
  const fontFamily: TextFontFamily = table?.fontFamily
    ? normalizeTextFontFamily(table.fontFamily)
    : TABLE_DEFAULT_FONT_FAMILY;
  return {
    bold: isHeaderCell,
    italic: false,
    underline: false,
    strikethrough: false,
    fontSize,
    color,
    fontFamily,
  };
}

// V1.11.10-5 / V1.11.10-8: Normaliza alineación vertical, estilo de lista y color de fondo opcionales de celda
export function normalizeTableVerticalAlign(
  val: unknown,
  fallback: TableVerticalAlign = 'top'
): TableVerticalAlign {
  if (val === 'top' || val === 'middle' || val === 'bottom') return val;
  return fallback;
}

function normalizeTableCellListStyle(
  val: unknown
): 'none' | 'bullet' | 'numbered' | undefined {
  if (val === 'bullet' || val === 'numbered') return val;
  return undefined;
}

function normalizeNumberFormat(raw: unknown): TableNumberFormat | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const f = raw as Partial<TableNumberFormat>;
  const validKinds: TableNumberFormatKind[] = [
    'general',
    'number',
    'decimal',
    'percent',
    'currency',
    'date',
    'text',
  ];
  const kind: TableNumberFormatKind =
    f.kind && validKinds.includes(f.kind) ? f.kind : 'general';
  const decimals =
    typeof f.decimals === 'number' && Number.isFinite(f.decimals)
      ? Math.max(0, Math.min(8, Math.round(f.decimals)))
      : undefined;
  const thousandsSeparator =
    typeof f.thousandsSeparator === 'boolean' ? f.thousandsSeparator : undefined;
  const currencySymbol =
    typeof f.currencySymbol === 'string' && f.currencySymbol.trim()
      ? f.currencySymbol.trim().slice(0, 6)
      : undefined;
  if (
    kind === 'general' &&
    decimals === undefined &&
    thousandsSeparator === undefined &&
    !currencySymbol
  ) {
    return undefined;
  }
  return {
    kind,
    ...(decimals !== undefined ? { decimals } : {}),
    ...(thousandsSeparator !== undefined ? { thousandsSeparator } : {}),
    ...(currencySymbol ? { currencySymbol } : {}),
  };
}

// Normaliza una celda individual garantizando contenido enriquecido válido y seguro
export function normalizeTableCell(
  rawCell: unknown,
  defaults: ResolvedTextRunStyle,
  fallbackId?: string
): TableCellData {
  const rec =
    rawCell && typeof rawCell === 'object' ? (rawCell as Partial<TableCellData>) : {};
  const align = normalizeTextAlign(rec.align, 'left');
  const legacyListStyle = normalizeTableCellListStyle(rec.listStyle);
  const source =
    Array.isArray(rec.paragraphs) && rec.paragraphs.length > 0
      ? rec.paragraphs
      : typeof rec.content === 'string'
      ? rec.content
      : '';
  const paragraphs = normalizarContenidoTexto(source, defaults, align, legacyListStyle || 'none');
  const content = paragraphsToPlainText(paragraphs);
  const verticalAlign =
    rec.verticalAlign === 'middle' || rec.verticalAlign === 'bottom'
      ? rec.verticalAlign
      : undefined;
  const aggregateList = deriveAggregateListStyle(paragraphs, 'none');
  const listStyle = aggregateList !== 'none' ? aggregateList : undefined;
  const backgroundColor =
    typeof rec.backgroundColor === 'string' && rec.backgroundColor.trim()
      ? rec.backgroundColor.trim()
      : undefined;
  const formula =
    typeof rec.formula === 'string' && isFormulaString(rec.formula)
      ? rec.formula.trim()
      : undefined;
  const evalError =
    rec.evalError === '#CICLO!' ||
    rec.evalError === '#DIV/0!' ||
    rec.evalError === '#REF!' ||
    rec.evalError === '#VALOR!'
      ? (rec.evalError as TableFormulaErrorCode)
      : undefined;
  const evalErrorTooltip =
    evalError && typeof rec.evalErrorTooltip === 'string' && rec.evalErrorTooltip.trim()
      ? rec.evalErrorTooltip.trim()
      : undefined;
  const numberFormat = normalizeNumberFormat(rec.numberFormat);
  const wrapText = typeof rec.wrapText === 'boolean' ? rec.wrapText : undefined;
  const rowSpan =
    typeof rec.rowSpan === 'number' && Number.isFinite(rec.rowSpan) && rec.rowSpan > 1
      ? Math.round(rec.rowSpan)
      : undefined;
  const colSpan =
    typeof rec.colSpan === 'number' && Number.isFinite(rec.colSpan) && rec.colSpan > 1
      ? Math.round(rec.colSpan)
      : undefined;
  const mergedInto =
    rec.mergedInto &&
    typeof rec.mergedInto === 'object' &&
    typeof rec.mergedInto.r === 'number' &&
    typeof rec.mergedInto.c === 'number' &&
    rec.mergedInto.r >= 0 &&
    rec.mergedInto.c >= 0
      ? { r: Math.round(rec.mergedInto.r), c: Math.round(rec.mergedInto.c) }
      : undefined;

  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : fallbackId || uid('cel'),
    content,
    paragraphs,
    align: normalizeTextAlign(paragraphs[0]?.align, align),
    ...(verticalAlign ? { verticalAlign } : {}),
    ...(listStyle ? { listStyle } : {}),
    ...(backgroundColor ? { backgroundColor } : {}),
    ...(formula ? { formula } : {}),
    ...(evalError ? { evalError } : {}),
    ...(evalErrorTooltip ? { evalErrorTooltip } : {}),
    ...(numberFormat ? { numberFormat } : {}),
    ...(wrapText !== undefined ? { wrapText } : {}),
    ...(rowSpan ? { rowSpan } : {}),
    ...(colSpan ? { colSpan } : {}),
    ...(mergedInto ? { mergedInto } : {}),
  };
}

// Detecta si unos datos crudos de tabla presentan corrupción estructural grave (ej. filas desiguales o celdas inválidas)
export function hasTableStructuralCorruption(valor: unknown): boolean {
  if (!valor || typeof valor !== 'object') return true;
  const t = valor as Partial<TableObject>;
  if (!Array.isArray(t.cells) || t.cells.length === 0) return true;
  const expectedCols =
    typeof t.cols === 'number' && Number.isFinite(t.cols) && t.cols > 0
      ? Math.round(t.cols)
      : Array.isArray(t.cells[0])
      ? t.cells[0].length
      : 0;
  if (expectedCols <= 0) return true;
  for (const row of t.cells) {
    if (!Array.isArray(row) || row.length !== expectedCols) return true;
    for (const cell of row) {
      if (!cell || typeof cell !== 'object') return true;
    }
  }
  return false;
}

// Normaliza cualquier entrada (null, filas irregulares, celdas rotas, tipos erróneos) y SIEMPRE devuelve una TableObject válida
export function normalizarTabla(
  valor: unknown,
  fallbackMeta?: Partial<Pick<TableObject, 'layerId' | 'x' | 'y' | 'zIndex' | 'lang'>>
): TableObject {
  if (valor && typeof valor === 'object' && !fallbackMeta) {
    return getOrComputeNormalizedTable(valor as object, () =>
      normalizarTablaUncached(valor)
    );
  }
  return normalizarTablaUncached(valor, fallbackMeta);
}

function normalizarTablaUncached(
  valor: unknown,
  fallbackMeta?: Partial<Pick<TableObject, 'layerId' | 'x' | 'y' | 'zIndex' | 'lang'>>
): TableObject {
  const raw =
    valor && typeof valor === 'object' ? (valor as Partial<TableObject>) : {};

  const rawRowsList = Array.isArray(raw.cells) ? raw.cells : [];
  const maxColsInRawRows = rawRowsList.reduce(
    (max, r) => (Array.isArray(r) ? Math.max(max, r.length) : max),
    0
  );

  const declaredRows =
    typeof raw.rows === 'number' && Number.isFinite(raw.rows) ? Math.round(raw.rows) : 0;
  const declaredCols =
    typeof raw.cols === 'number' && Number.isFinite(raw.cols) ? Math.round(raw.cols) : 0;

  const rows = Math.max(
    1,
    Math.min(TABLE_MAX_ROWS, declaredRows || rawRowsList.length || 3)
  );
  const cols = Math.max(
    1,
    Math.min(TABLE_MAX_COLS, declaredCols || maxColsInRawRows || 3)
  );

  // V1.11.10-5: Conserva fuentes explícitas en .pizarra existentes y usa Times New Roman 12 por defecto cuando no existen
  const fontSize = sanitizeStoredFontSize(
    typeof raw.fontSize === 'number' && Number.isFinite(raw.fontSize)
      ? raw.fontSize
      : TABLE_DEFAULT_FONT_SIZE,
    TABLE_DEFAULT_FONT_SIZE
  );
  const fontFamily = raw.fontFamily
    ? normalizeTextFontFamily(raw.fontFamily)
    : TABLE_DEFAULT_FONT_FAMILY;
  const hasHeaderRow = typeof raw.hasHeaderRow === 'boolean' ? raw.hasHeaderRow : true;
  const color =
    typeof raw.color === 'string' && raw.color.trim() ? raw.color : undefined;
  const baseDefaults = getTableDefaultRunStyle({ fontSize, fontFamily, color }, false);

  // V1.11.8-16: Preserva tamaños existentes exactamente y permite compactar hasta el mínimo compacto (8 px por columna/fila)
  const colWidths: number[] = Array.from({ length: cols }, (_, c) => {
    const val = Array.isArray(raw.colWidths) ? raw.colWidths[c] : undefined;
    return typeof val === 'number' && Number.isFinite(val)
      ? Math.max(TABLE_COMPACT_MIN_COL_WIDTH, Math.round(val))
      : TABLE_DEFAULT_COL_WIDTH;
  });

  const rowHeights: number[] = Array.from({ length: rows }, (_, r) => {
    const val = Array.isArray(raw.rowHeights) ? raw.rowHeights[r] : undefined;
    return typeof val === 'number' && Number.isFinite(val)
      ? Math.max(TABLE_COMPACT_MIN_ROW_HEIGHT, Math.round(val))
      : TABLE_DEFAULT_ROW_HEIGHT;
  });

  const cells: TableCellData[][] = Array.from({ length: rows }, (_, r) => {
    const srcRow = Array.isArray(rawRowsList[r]) ? rawRowsList[r] : [];
    const cellDefaults = getTableDefaultRunStyle(
      { fontSize, fontFamily, color },
      hasHeaderRow && r === 0
    );
    return Array.from({ length: cols }, (__, c) =>
      normalizeTableCell(srcRow[c], cellDefaults)
    );
  });

  // V1.11.10-10: Normaliza bordes compartidos opcionales dentro de límites válidos
  const normalizeBorderMap = (
    rawMap: unknown,
    maxR: number,
    maxC: number
  ): Record<string, TableBorderEdge> | undefined => {
    if (!rawMap || typeof rawMap !== 'object') return undefined;
    const out: Record<string, TableBorderEdge> = {};
    let count = 0;
    for (const [key, val] of Object.entries(rawMap as Record<string, unknown>)) {
      const m = /^(\d+):(\d+)$/.exec(key);
      if (!m || !val || typeof val !== 'object') continue;
      const er = Number(m[1]);
      const ec = Number(m[2]);
      if (er < 0 || er > maxR || ec < 0 || ec > maxC) continue;
      const v = val as Partial<TableBorderEdge>;
      const style: TableBorderLineStyle =
        v.style === 'solid' || v.style === 'dashed' || v.style === 'dotted' || v.style === 'none'
          ? v.style
          : 'solid';
      const width =
        typeof v.width === 'number' && Number.isFinite(v.width)
          ? Math.max(1, Math.min(6, Math.round(v.width)))
          : undefined;
      const edgeColor =
        typeof v.color === 'string' && v.color.trim() ? v.color.trim() : undefined;
      out[key] = {
        style,
        ...(width !== undefined ? { width } : {}),
        ...(edgeColor ? { color: edgeColor } : {}),
      };
      count++;
    }
    return count > 0 ? out : undefined;
  };

  const hBorders = normalizeBorderMap(raw.hBorders, rows, cols - 1);
  const vBorders = normalizeBorderMap(raw.vBorders, rows - 1, cols);

  const normalizeIndexList = (list: unknown, max: number): number[] | undefined => {
    if (!Array.isArray(list)) return undefined;
    const set = new Set<number>();
    for (const v of list) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        const idx = Math.round(v);
        if (idx >= 0 && idx < max) set.add(idx);
      }
    }
    // Nunca ocultar todas las filas/columnas
    if (set.size === 0 || set.size >= max) return undefined;
    return Array.from(set).sort((a, b) => a - b);
  };

  const clampRange = (rng: unknown): TableCellRangeRef | undefined => {
    if (!rng || typeof rng !== 'object') return undefined;
    const r = rng as Partial<TableCellRangeRef>;
    if (
      typeof r.r1 !== 'number' ||
      typeof r.c1 !== 'number' ||
      typeof r.r2 !== 'number' ||
      typeof r.c2 !== 'number'
    ) {
      return undefined;
    }
    const r1 = Math.max(0, Math.min(rows - 1, Math.round(Math.min(r.r1, r.r2))));
    const r2 = Math.max(0, Math.min(rows - 1, Math.round(Math.max(r.r1, r.r2))));
    const c1 = Math.max(0, Math.min(cols - 1, Math.round(Math.min(r.c1, r.c2))));
    const c2 = Math.max(0, Math.min(cols - 1, Math.round(Math.max(r.c1, r.c2))));
    return { r1, c1, r2, c2 };
  };

  const hiddenRows = normalizeIndexList(raw.hiddenRows, rows);
  const hiddenCols = normalizeIndexList(raw.hiddenCols, cols);
  const frozenRows =
    typeof raw.frozenRows === 'number' && Number.isFinite(raw.frozenRows) && raw.frozenRows > 0
      ? Math.min(rows - 1, Math.round(raw.frozenRows))
      : undefined;
  const frozenCols =
    typeof raw.frozenCols === 'number' && Number.isFinite(raw.frozenCols) && raw.frozenCols > 0
      ? Math.min(cols - 1, Math.round(raw.frozenCols))
      : undefined;
  const showGridlines =
    typeof raw.showGridlines === 'boolean' ? raw.showGridlines : undefined;
  const preset: TablePresetId | undefined =
    raw.preset === 'default' ||
    raw.preset === 'header-accent' ||
    raw.preset === 'banded' ||
    raw.preset === 'minimal-tech'
      ? raw.preset
      : undefined;

  const conditionalRules: TableConditionalRule[] | undefined = Array.isArray(
    raw.conditionalRules
  )
    ? raw.conditionalRules
        .filter((rule): rule is TableConditionalRule => Boolean(rule && typeof rule === 'object'))
        .map((rule) => {
          const range = clampRange(rule.range);
          if (!range) return null;
          return {
            id: typeof rule.id === 'string' && rule.id ? rule.id : uid('crule'),
            range,
            operator: rule.operator || 'gt',
            value1: typeof rule.value1 === 'string' ? rule.value1 : String(rule.value1 ?? ''),
            ...(rule.value2 !== undefined ? { value2: String(rule.value2) } : {}),
            ...(rule.backgroundColor ? { backgroundColor: rule.backgroundColor } : {}),
            ...(rule.textColor ? { textColor: rule.textColor } : {}),
            ...(rule.bold ? { bold: true } : {}),
          };
        })
        .filter((x): x is TableConditionalRule => Boolean(x))
    : undefined;

  const filters: TableFilterRule[] | undefined = Array.isArray(raw.filters)
    ? raw.filters
        .filter(
          (f): f is TableFilterRule =>
            Boolean(f && typeof f === 'object' && typeof f.col === 'number' && f.col >= 0 && f.col < cols)
        )
        .map((f) => ({
          col: Math.round(f.col),
          operator: f.operator || 'contains',
          value: typeof f.value === 'string' ? f.value : String(f.value ?? ''),
        }))
    : undefined;

  const printConfig: TablePrintConfig | undefined =
    raw.printConfig && typeof raw.printConfig === 'object'
      ? {
          orientation:
            raw.printConfig.orientation === 'landscape' ? 'landscape' : 'portrait',
          marginMm:
            typeof raw.printConfig.marginMm === 'number' &&
            Number.isFinite(raw.printConfig.marginMm)
              ? Math.max(0, Math.min(40, Math.round(raw.printConfig.marginMm)))
              : 10,
          printArea: raw.printConfig.printArea === 'range' ? 'range' : 'all',
          ...(clampRange(raw.printConfig.printRange)
            ? { printRange: clampRange(raw.printConfig.printRange) }
            : {}),
          scalingMode:
            raw.printConfig.scalingMode === 'fit-width' ? 'fit-width' : '100',
        }
      : undefined;

  // Validar límites de merges para que ninguna celda apunte fuera de la tabla
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = cells[r][c];
      if (cell.mergedInto) {
        const mr = cell.mergedInto.r;
        const mc = cell.mergedInto.c;
        const anchor = cells[mr]?.[mc];
        const inside =
          anchor &&
          r >= mr &&
          r < mr + (anchor.rowSpan ?? 1) &&
          c >= mc &&
          c < mc + (anchor.colSpan ?? 1) &&
          !(r === mr && c === mc);
        if (!inside) {
          delete cell.mergedInto;
        }
      }
      if (cell.rowSpan || cell.colSpan) {
        const rs = Math.max(1, Math.min(rows - r, cell.rowSpan ?? 1));
        const cs = Math.max(1, Math.min(cols - c, cell.colSpan ?? 1));
        if (rs <= 1) delete cell.rowSpan;
        else cell.rowSpan = rs;
        if (cs <= 1) delete cell.colSpan;
        else cell.colSpan = cs;
      }
    }
  }

  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);
  const totalHeight = rowHeights.reduce((sum, h) => sum + h, 0);

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim() ? raw.id : uid('tbl'),
    type: 'table',
    ...(typeof raw.name === 'string' && raw.name.trim() ? { name: raw.name.trim() } : {}),
    layerId:
      typeof raw.layerId === 'string' && raw.layerId.trim()
        ? raw.layerId
        : fallbackMeta?.layerId || 'layer_main',
    groupId: typeof raw.groupId === 'string' ? raw.groupId : undefined,
    x:
      typeof raw.x === 'number' && Number.isFinite(raw.x)
        ? raw.x
        : fallbackMeta?.x ?? 0,
    y:
      typeof raw.y === 'number' && Number.isFinite(raw.y)
        ? raw.y
        : fallbackMeta?.y ?? 0,
    width: Math.max(TABLE_COMPACT_MIN_OUTER_SIZE, totalWidth),
    height: Math.max(TABLE_COMPACT_MIN_OUTER_SIZE, totalHeight),
    rotation:
      typeof raw.rotation === 'number' && Number.isFinite(raw.rotation)
        ? raw.rotation
        : 0,
    opacity:
      typeof raw.opacity === 'number' && Number.isFinite(raw.opacity)
        ? Math.max(0.05, Math.min(1, raw.opacity))
        : 1,
    locked: Boolean(raw.locked),
    zIndex:
      typeof raw.zIndex === 'number' && Number.isFinite(raw.zIndex)
        ? raw.zIndex
        : fallbackMeta?.zIndex ?? 1,
    rows,
    cols,
    colWidths,
    rowHeights,
    cells,
    hasHeaderRow,
    fontSize: baseDefaults.fontSize,
    fontFamily: baseDefaults.fontFamily,
    color,
    borderColor:
      typeof raw.borderColor === 'string' && raw.borderColor.trim()
        ? raw.borderColor
        : undefined,
    headerFillColor:
      typeof raw.headerFillColor === 'string' && raw.headerFillColor.trim()
        ? raw.headerFillColor
        : undefined,
    lang: isValidSpellcheckLanguage(raw.lang)
      ? raw.lang
      : isValidSpellcheckLanguage(fallbackMeta?.lang)
      ? fallbackMeta.lang
      : undefined,
    ...(hBorders ? { hBorders } : {}),
    ...(vBorders ? { vBorders } : {}),
    ...(hiddenRows ? { hiddenRows } : {}),
    ...(hiddenCols ? { hiddenCols } : {}),
    ...(frozenRows ? { frozenRows } : {}),
    ...(frozenCols ? { frozenCols } : {}),
    ...(showGridlines !== undefined ? { showGridlines } : {}),
    ...(preset ? { preset } : {}),
    ...(conditionalRules && conditionalRules.length > 0 ? { conditionalRules } : {}),
    ...(filters && filters.length > 0 ? { filters } : {}),
    ...(printConfig ? { printConfig } : {}),
    ...(typeof raw.autoFitContent === 'boolean' ? { autoFitContent: raw.autoFitContent } : {}),
  };
}

// Crea una nueva tabla vacía centrada o en posición explícita con dimensiones seguras
export function createTableObject(opts: {
  x: number;
  y: number;
  rows: number;
  cols: number;
  layerId: string;
  zIndex: number;
  hasHeaderRow?: boolean;
  fontSize?: number;
  fontFamily?: TextFontFamily;
  color?: string;
  lang?: SpellcheckLanguage;
}): TableObject {
  const safeRows = Math.max(1, Math.min(TABLE_MAX_ROWS, Math.round(opts.rows)));
  const safeCols = Math.max(1, Math.min(TABLE_MAX_COLS, Math.round(opts.cols)));
  const hasHeaderRow = opts.hasHeaderRow ?? true;
  // Tablas nuevas usan Times New Roman 10 pt por defecto salvo indicación explícita
  const fontSize = clampTextFontSize(opts.fontSize ?? TABLE_NEW_DEFAULT_FONT_SIZE);
  const fontFamily = opts.fontFamily
    ? normalizeTextFontFamily(opts.fontFamily)
    : TABLE_DEFAULT_FONT_FAMILY;
  const colWidths = Array.from({ length: safeCols }, () => TABLE_DEFAULT_COL_WIDTH);
  const rowHeights = Array.from({ length: safeRows }, () => TABLE_DEFAULT_ROW_HEIGHT);

  const cells: TableCellData[][] = Array.from({ length: safeRows }, (_, r) => {
    const defaults = getTableDefaultRunStyle(
      { fontSize, fontFamily, color: opts.color },
      hasHeaderRow && r === 0
    );
    return Array.from({ length: safeCols }, () => ({
      id: uid('cel'),
      content: '',
      paragraphs: createParagraphsFromPlainText('', defaults, 'left'),
      align: 'left' as TextAlign,
    }));
  });

  const width = colWidths.reduce((a, b) => a + b, 0);
  const height = rowHeights.reduce((a, b) => a + b, 0);

  return {
    id: uid('tbl'),
    type: 'table',
    layerId: opts.layerId,
    x: opts.x,
    y: opts.y,
    width,
    height,
    rotation: 0,
    opacity: 1,
    locked: false,
    zIndex: opts.zIndex,
    rows: safeRows,
    cols: safeCols,
    colWidths,
    rowHeights,
    cells,
    hasHeaderRow,
    fontSize,
    fontFamily,
    color: opts.color,
    lang: opts.lang,
  };
}

// Recalcula width y height de la tabla a partir de sus colWidths y rowHeights
export function recomputeTableOuterSize(table: TableObject): TableObject {
  const width = table.colWidths.reduce(
    (sum, w) => sum + Math.max(TABLE_COMPACT_MIN_COL_WIDTH, Math.round(w)),
    0
  );
  const height = table.rowHeights.reduce(
    (sum, h) => sum + Math.max(TABLE_COMPACT_MIN_ROW_HEIGHT, Math.round(h)),
    0
  );
  return {
    ...table,
    width: Math.max(TABLE_COMPACT_MIN_OUTER_SIZE, Math.round(width)),
    height: Math.max(TABLE_COMPACT_MIN_OUTER_SIZE, Math.round(height)),
  };
}

// V1.11.10-10: Desplaza claves de bordes compartidos al insertar o eliminar filas/columnas
function remapBordersOnRowInsert(
  borders: Record<string, TableBorderEdge> | undefined,
  insertIdx: number
): Record<string, TableBorderEdge> | undefined {
  if (!borders) return undefined;
  const next: Record<string, TableBorderEdge> = {};
  for (const [key, val] of Object.entries(borders)) {
    const [rStr, cStr] = key.split(':');
    const r = Number(rStr);
    const c = Number(cStr);
    const nr = r >= insertIdx ? r + 1 : r;
    next[`${nr}:${c}`] = val;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function remapBordersOnRowDelete(
  borders: Record<string, TableBorderEdge> | undefined,
  delIdx: number,
  isHorizontal: boolean
): Record<string, TableBorderEdge> | undefined {
  if (!borders) return undefined;
  const next: Record<string, TableBorderEdge> = {};
  for (const [key, val] of Object.entries(borders)) {
    const [rStr, cStr] = key.split(':');
    const r = Number(rStr);
    const c = Number(cStr);
    if (isHorizontal) {
      if (r === delIdx + 1) continue;
      const nr = r > delIdx ? r - 1 : r;
      next[`${nr}:${c}`] = val;
    } else {
      if (r === delIdx) continue;
      const nr = r > delIdx ? r - 1 : r;
      next[`${nr}:${c}`] = val;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function remapBordersOnColInsert(
  borders: Record<string, TableBorderEdge> | undefined,
  insertIdx: number
): Record<string, TableBorderEdge> | undefined {
  if (!borders) return undefined;
  const next: Record<string, TableBorderEdge> = {};
  for (const [key, val] of Object.entries(borders)) {
    const [rStr, cStr] = key.split(':');
    const r = Number(rStr);
    const c = Number(cStr);
    const nc = c >= insertIdx ? c + 1 : c;
    next[`${r}:${nc}`] = val;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function remapBordersOnColDelete(
  borders: Record<string, TableBorderEdge> | undefined,
  delIdx: number,
  isVertical: boolean
): Record<string, TableBorderEdge> | undefined {
  if (!borders) return undefined;
  const next: Record<string, TableBorderEdge> = {};
  for (const [key, val] of Object.entries(borders)) {
    const [rStr, cStr] = key.split(':');
    const r = Number(rStr);
    const c = Number(cStr);
    if (isVertical) {
      if (c === delIdx + 1) continue;
      const nc = c > delIdx ? c - 1 : c;
      next[`${r}:${nc}`] = val;
    } else {
      if (c === delIdx) continue;
      const nc = c > delIdx ? c - 1 : c;
      next[`${r}:${nc}`] = val;
    }
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

// Crea una celda heredando el formato visual completo (fuente, relleno, alineación, ajuste y formato numérico) de una celda de referencia
function createInheritedEmptyCell(
  table: TableObject,
  targetRowIdx: number,
  refCell: TableCellData | undefined,
  refIsHeader: boolean
): TableCellData {
  const targetIsHeader = table.hasHeaderRow && targetRowIdx === 0;
  const fallbackDefaults = getTableDefaultRunStyle(table, targetIsHeader);
  if (!refCell) {
    return {
      id: uid('cel'),
      content: '',
      paragraphs: createParagraphsFromPlainText('', fallbackDefaults, 'left'),
      align: 'left',
    };
  }
  const refDefaults = getTableDefaultRunStyle(table, refIsHeader);
  const firstRun = refCell.paragraphs?.[0]?.runs?.[0];
  const inheritedStyle: ResolvedTextRunStyle = {
    fontFamily: firstRun?.fontFamily
      ? normalizeTextFontFamily(firstRun.fontFamily)
      : refDefaults.fontFamily,
    fontSize: sanitizeStoredFontSize(
      firstRun?.fontSize ?? refDefaults.fontSize,
      refDefaults.fontSize
    ),
    bold: firstRun?.bold ?? refDefaults.bold,
    italic: firstRun?.italic ?? refDefaults.italic,
    underline: firstRun?.underline ?? refDefaults.underline,
    strikethrough: Boolean(firstRun?.strikethrough ?? refDefaults.strikethrough),
    color:
      typeof firstRun?.color === 'string' && firstRun.color.trim()
        ? firstRun.color
        : refDefaults.color,
  };
  const align = normalizeTextAlign(refCell.align, 'left');
  const out: TableCellData = {
    id: uid('cel'),
    content: '',
    paragraphs: createParagraphsFromPlainText('', inheritedStyle, align, refCell.listStyle || 'none'),
    align,
  };
  if (refCell.verticalAlign) out.verticalAlign = refCell.verticalAlign;
  if (refCell.listStyle && refCell.listStyle !== 'none') out.listStyle = refCell.listStyle;
  if (refCell.backgroundColor) out.backgroundColor = refCell.backgroundColor;
  if (refCell.wrapText !== undefined) out.wrapText = refCell.wrapText;
  if (refCell.numberFormat) out.numberFormat = { ...refCell.numberFormat };
  return out;
}

// Inserta una fila vacía en la posición indicada heredando formato visual, bordes y altura de la fila adyacente
export function addTableRow(
  tableInput: TableObject,
  atIndex?: number,
  opts?: { refIndex?: number; inheritStyle?: boolean }
): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.rows >= TABLE_MAX_ROWS) return table;
  const insertIdx =
    typeof atIndex === 'number' && Number.isFinite(atIndex)
      ? Math.max(0, Math.min(table.rows, Math.round(atIndex)))
      : table.rows;
  const inheritStyle = opts?.inheritStyle !== false;
  const refIdx =
    typeof opts?.refIndex === 'number' &&
    Number.isFinite(opts.refIndex) &&
    opts.refIndex >= 0 &&
    opts.refIndex < table.rows
      ? Math.round(opts.refIndex)
      : insertIdx > 0
      ? insertIdx - 1
      : 0;
  const refIsHeader = table.hasHeaderRow && refIdx === 0;

  const newRow: TableCellData[] = Array.from({ length: table.cols }, (_, c) =>
    createInheritedEmptyCell(
      table,
      insertIdx,
      inheritStyle ? table.cells[refIdx]?.[c] : undefined,
      refIsHeader
    )
  );
  const rowMapper = (r: number) => (r >= insertIdx ? r + 1 : r);
  const cells = [
    ...table.cells.slice(0, insertIdx),
    newRow,
    ...table.cells.slice(insertIdx),
  ].map((row) =>
    row.map((cell) => {
      const next: TableCellData = { ...cell };
      if (next.formula) {
        next.formula = remapFormulaIndices(next.formula, rowMapper, (c) => c);
      }
      if (next.mergedInto && next.mergedInto.r >= insertIdx) {
        next.mergedInto = { r: next.mergedInto.r + 1, c: next.mergedInto.c };
      }
      return next;
    })
  );
  // Si se insertó dentro de un bloque combinado verticalmente, expandir rowSpan del ancla
  for (let r = 0; r < insertIdx; r++) {
    for (let c = 0; c < table.cols; c++) {
      const anchor = cells[r]?.[c];
      if (anchor?.rowSpan && r + anchor.rowSpan > insertIdx) {
        anchor.rowSpan += 1;
        const spanC = anchor.colSpan ?? 1;
        for (let cc = c; cc < c + spanC; cc++) {
          if (cells[insertIdx]?.[cc]) {
            cells[insertIdx][cc].mergedInto = { r, c };
          }
        }
      }
    }
  }
  const refRowHeight =
    inheritStyle && typeof table.rowHeights[refIdx] === 'number' && Number.isFinite(table.rowHeights[refIdx])
      ? table.rowHeights[refIdx]
      : TABLE_DEFAULT_ROW_HEIGHT;
  const rowHeights = [
    ...table.rowHeights.slice(0, insertIdx),
    refRowHeight,
    ...table.rowHeights.slice(insertIdx),
  ];
  let hBorders = remapBordersOnRowInsert(table.hBorders, insertIdx);
  let vBorders = remapBordersOnRowInsert(table.vBorders, insertIdx);

  if (inheritStyle) {
    const mappedRefRow = refIdx >= insertIdx ? refIdx + 1 : refIdx;
    if (vBorders) {
      const nextV = { ...vBorders };
      for (let c = 0; c <= table.cols; c++) {
        const edge = nextV[`${mappedRefRow}:${c}`];
        if (edge) nextV[`${insertIdx}:${c}`] = { ...edge };
      }
      vBorders = nextV;
    }
    if (hBorders) {
      const nextH = { ...hBorders };
      for (let c = 0; c < table.cols; c++) {
        if (insertIdx === 0) {
          const oldTop = nextH[`1:${c}`];
          if (oldTop) nextH[`0:${c}`] = { ...oldTop };
        } else if (insertIdx === table.rows) {
          const prevBot = nextH[`${table.rows}:${c}`];
          if (prevBot) nextH[`${table.rows + 1}:${c}`] = { ...prevBot };
        } else {
          const refBottomOrTop =
            nextH[`${insertIdx + 1}:${c}`] ??
            nextH[`${mappedRefRow}:${c}`] ??
            nextH[`${mappedRefRow + 1}:${c}`];
          if (refBottomOrTop) nextH[`${insertIdx}:${c}`] = { ...refBottomOrTop };
        }
      }
      hBorders = nextH;
    }
  }

  const hiddenRows = table.hiddenRows?.map((r) => (r >= insertIdx ? r + 1 : r));
  const conditionalRules = table.conditionalRules?.map((rule) => ({
    ...rule,
    range: {
      ...rule.range,
      r1: rule.range.r1 >= insertIdx ? rule.range.r1 + 1 : rule.range.r1,
      r2: rule.range.r2 >= insertIdx ? rule.range.r2 + 1 : rule.range.r2,
    },
  }));
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      rows: cells.length,
      cells,
      rowHeights,
      hBorders,
      vBorders,
      ...(hiddenRows && hiddenRows.length > 0 ? { hiddenRows } : {}),
      ...(conditionalRules ? { conditionalRules } : {}),
    })
  );
}

// Elimina la fila indicada (siempre conserva al menos 1 fila) actualizando fórmulas y merges
export function removeTableRow(tableInput: TableObject, rowIndex: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.rows <= 1) return table;
  const idx = Math.max(0, Math.min(table.rows - 1, Math.round(rowIndex)));
  const rowMapper = (r: number) => (r === idx ? null : r > idx ? r - 1 : r);
  // Deshacer merges que afecten únicamente a la fila eliminada o reducir rowSpan
  const workingCells = table.cells.map((row) => row.map((cell) => ({ ...cell })));
  for (let c = 0; c < table.cols; c++) {
    const victim = workingCells[idx]?.[c];
    if (victim?.rowSpan && victim.rowSpan > 1 && idx + 1 < workingCells.length) {
      const nextAnchor = workingCells[idx + 1][c];
      if (nextAnchor) {
        nextAnchor.rowSpan = victim.rowSpan - 1;
        if (victim.colSpan && victim.colSpan > 1) nextAnchor.colSpan = victim.colSpan;
        delete nextAnchor.mergedInto;
        for (let r = idx + 1; r < Math.min(workingCells.length, idx + victim.rowSpan); r++) {
          for (let cc = c; cc < c + (victim.colSpan ?? 1); cc++) {
            if (!(r === idx + 1 && cc === c) && workingCells[r]?.[cc]) {
              workingCells[r][cc].mergedInto = { r: idx + 1, c };
            }
          }
        }
      }
    } else if (victim?.mergedInto) {
      const a = workingCells[victim.mergedInto.r]?.[victim.mergedInto.c];
      if (a && a.rowSpan && a.rowSpan > 1 && victim.mergedInto.c === c) {
        a.rowSpan = Math.max(1, a.rowSpan - 1);
      }
    }
  }
  const cells = workingCells
    .filter((_, r) => r !== idx)
    .map((row) =>
      row.map((cell) => {
        const next: TableCellData = { ...cell };
        if (next.formula) {
          next.formula = remapFormulaIndices(next.formula, rowMapper, (c) => c);
        }
        if (next.mergedInto && next.mergedInto.r > idx) {
          next.mergedInto = { r: next.mergedInto.r - 1, c: next.mergedInto.c };
        }
        return next;
      })
    );
  const rowHeights = table.rowHeights.filter((_, r) => r !== idx);
  const hBorders = remapBordersOnRowDelete(table.hBorders, idx, true);
  const vBorders = remapBordersOnRowDelete(table.vBorders, idx, false);
  const hiddenRows = table.hiddenRows
    ?.filter((r) => r !== idx)
    .map((r) => (r > idx ? r - 1 : r));
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      rows: cells.length,
      cells,
      rowHeights,
      hBorders,
      vBorders,
      hiddenRows: hiddenRows && hiddenRows.length > 0 ? hiddenRows : undefined,
      frozenRows:
        table.frozenRows && table.frozenRows >= cells.length
          ? Math.max(0, cells.length - 1) || undefined
          : table.frozenRows,
    })
  );
}

// Inserta una columna vacía en la posición indicada heredando formato visual, bordes y ancho de la columna adyacente
export function addTableCol(
  tableInput: TableObject,
  atIndex?: number,
  opts?: { refIndex?: number; inheritStyle?: boolean }
): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.cols >= TABLE_MAX_COLS) return table;
  const insertIdx =
    typeof atIndex === 'number' && Number.isFinite(atIndex)
      ? Math.max(0, Math.min(table.cols, Math.round(atIndex)))
      : table.cols;
  const inheritStyle = opts?.inheritStyle !== false;
  const refIdx =
    typeof opts?.refIndex === 'number' &&
    Number.isFinite(opts.refIndex) &&
    opts.refIndex >= 0 &&
    opts.refIndex < table.cols
      ? Math.round(opts.refIndex)
      : insertIdx > 0
      ? insertIdx - 1
      : 0;
  const colMapper = (c: number) => (c >= insertIdx ? c + 1 : c);
  const cells = table.cells.map((row, r) => {
    const newCell = createInheritedEmptyCell(
      table,
      r,
      inheritStyle ? row[refIdx] : undefined,
      table.hasHeaderRow && r === 0
    );
    return [...row.slice(0, insertIdx), newCell, ...row.slice(insertIdx)].map((cell) => {
      const next: TableCellData = { ...cell };
      if (next.formula) {
        next.formula = remapFormulaIndices(next.formula, (rr) => rr, colMapper);
      }
      if (next.mergedInto && next.mergedInto.c >= insertIdx) {
        next.mergedInto = { r: next.mergedInto.r, c: next.mergedInto.c + 1 };
      }
      return next;
    });
  });
  for (let r = 0; r < table.rows; r++) {
    for (let c = 0; c < insertIdx; c++) {
      const anchor = cells[r]?.[c];
      if (anchor?.colSpan && c + anchor.colSpan > insertIdx) {
        anchor.colSpan += 1;
        const spanR = anchor.rowSpan ?? 1;
        for (let rr = r; rr < r + spanR; rr++) {
          if (cells[rr]?.[insertIdx]) {
            cells[rr][insertIdx].mergedInto = { r, c };
          }
        }
      }
    }
  }
  const refColWidth =
    inheritStyle && typeof table.colWidths[refIdx] === 'number' && Number.isFinite(table.colWidths[refIdx])
      ? table.colWidths[refIdx]
      : TABLE_DEFAULT_COL_WIDTH;
  const colWidths = [
    ...table.colWidths.slice(0, insertIdx),
    refColWidth,
    ...table.colWidths.slice(insertIdx),
  ];
  let hBorders = remapBordersOnColInsert(table.hBorders, insertIdx);
  let vBorders = remapBordersOnColInsert(table.vBorders, insertIdx);

  if (inheritStyle) {
    const mappedRefCol = refIdx >= insertIdx ? refIdx + 1 : refIdx;
    if (hBorders) {
      const nextH = { ...hBorders };
      for (let r = 0; r <= table.rows; r++) {
        const edge = nextH[`${r}:${mappedRefCol}`];
        if (edge) nextH[`${r}:${insertIdx}`] = { ...edge };
      }
      hBorders = nextH;
    }
    if (vBorders) {
      const nextV = { ...vBorders };
      for (let r = 0; r < table.rows; r++) {
        if (insertIdx === 0) {
          const oldLeft = nextV[`${r}:1`];
          if (oldLeft) nextV[`${r}:0`] = { ...oldLeft };
        } else if (insertIdx === table.cols) {
          const prevRight = nextV[`${r}:${table.cols}`];
          if (prevRight) nextV[`${r}:${table.cols + 1}`] = { ...prevRight };
        } else {
          const refSide =
            nextV[`${r}:${insertIdx + 1}`] ??
            nextV[`${r}:${mappedRefCol}`] ??
            nextV[`${r}:${mappedRefCol + 1}`];
          if (refSide) nextV[`${r}:${insertIdx}`] = { ...refSide };
        }
      }
      vBorders = nextV;
    }
  }

  const hiddenCols = table.hiddenCols?.map((c) => (c >= insertIdx ? c + 1 : c));
  const filters = table.filters?.map((f) => ({
    ...f,
    col: f.col >= insertIdx ? f.col + 1 : f.col,
  }));
  const conditionalRules = table.conditionalRules?.map((rule) => ({
    ...rule,
    range: {
      ...rule.range,
      c1: rule.range.c1 >= insertIdx ? rule.range.c1 + 1 : rule.range.c1,
      c2: rule.range.c2 >= insertIdx ? rule.range.c2 + 1 : rule.range.c2,
    },
  }));
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      cols: colWidths.length,
      cells,
      colWidths,
      hBorders,
      vBorders,
      ...(hiddenCols && hiddenCols.length > 0 ? { hiddenCols } : {}),
      ...(filters ? { filters } : {}),
      ...(conditionalRules ? { conditionalRules } : {}),
    })
  );
}

// Elimina la columna indicada (siempre conserva al menos 1 columna) actualizando fórmulas
export function removeTableCol(tableInput: TableObject, colIndex: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.cols <= 1) return table;
  const idx = Math.max(0, Math.min(table.cols - 1, Math.round(colIndex)));
  const colMapper = (c: number) => (c === idx ? null : c > idx ? c - 1 : c);
  const workingCells = table.cells.map((row) => row.map((cell) => ({ ...cell })));
  for (let r = 0; r < table.rows; r++) {
    const victim = workingCells[r]?.[idx];
    if (victim?.colSpan && victim.colSpan > 1 && idx + 1 < table.cols) {
      const nextAnchor = workingCells[r][idx + 1];
      if (nextAnchor) {
        nextAnchor.colSpan = victim.colSpan - 1;
        if (victim.rowSpan && victim.rowSpan > 1) nextAnchor.rowSpan = victim.rowSpan;
        delete nextAnchor.mergedInto;
        for (let rr = r; rr < r + (victim.rowSpan ?? 1); rr++) {
          for (let c = idx + 1; c < Math.min(table.cols, idx + victim.colSpan); c++) {
            if (!(rr === r && c === idx + 1) && workingCells[rr]?.[c]) {
              workingCells[rr][c].mergedInto = { r, c: idx + 1 };
            }
          }
        }
      }
    } else if (victim?.mergedInto) {
      const a = workingCells[victim.mergedInto.r]?.[victim.mergedInto.c];
      if (a && a.colSpan && a.colSpan > 1 && victim.mergedInto.r === r) {
        a.colSpan = Math.max(1, a.colSpan - 1);
      }
    }
  }
  const cells = workingCells.map((row) =>
    row
      .filter((_, c) => c !== idx)
      .map((cell) => {
        const next: TableCellData = { ...cell };
        if (next.formula) {
          next.formula = remapFormulaIndices(next.formula, (r) => r, colMapper);
        }
        if (next.mergedInto && next.mergedInto.c > idx) {
          next.mergedInto = { r: next.mergedInto.r, c: next.mergedInto.c - 1 };
        }
        return next;
      })
  );
  const colWidths = table.colWidths.filter((_, c) => c !== idx);
  const hBorders = remapBordersOnColDelete(table.hBorders, idx, false);
  const vBorders = remapBordersOnColDelete(table.vBorders, idx, true);
  const hiddenCols = table.hiddenCols
    ?.filter((c) => c !== idx)
    .map((c) => (c > idx ? c - 1 : c));
  const filters = table.filters
    ?.filter((f) => f.col !== idx)
    .map((f) => ({ ...f, col: f.col > idx ? f.col - 1 : f.col }));
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      cols: colWidths.length,
      cells,
      colWidths,
      hBorders,
      vBorders,
      hiddenCols: hiddenCols && hiddenCols.length > 0 ? hiddenCols : undefined,
      filters: filters && filters.length > 0 ? filters : undefined,
      frozenCols:
        table.frozenCols && table.frozenCols >= colWidths.length
          ? Math.max(0, colWidths.length - 1) || undefined
          : table.frozenCols,
    })
  );
}

// V1.11.10-5 / V1.11.10-7: Actualiza párrafos y opcionalmente estilo de lista de una celda manteniendo sincronizado texto plano y alineación
export function updateTableCellParagraphs(
  tableInput: TableObject,
  r: number,
  c: number,
  paragraphs: RichTextParagraph[],
  cellDefaults?: ResolvedTextRunStyle,
  listStyle?: 'none' | 'bullet' | 'numbered',
  opts?: { deferFormulaEval?: boolean }
): TableObject {
  const table = normalizarTabla(tableInput);
  if (r < 0 || r >= table.rows || c < 0 || c >= table.cols) return table;
  const defaults =
    cellDefaults || getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
  const existing = table.cells[r][c];
  let normalized = normalizeParagraphs(
    paragraphs,
    defaults,
    existing?.align || 'left',
    existing?.listStyle || 'none'
  );
  if (listStyle !== undefined) {
    normalized = applyListStyleToAllParagraphs(normalized, listStyle, defaults);
  }
  const plain = paragraphsToPlainText(normalized);
  const nextAlign = normalizeTextAlign(normalized[0]?.align, existing?.align || 'left');
  const aggregateList = deriveAggregateListStyle(normalized, 'none');
  const resolvedListStyle =
    listStyle !== undefined
      ? normalizeTableCellListStyle(listStyle)
      : aggregateList !== 'none'
      ? aggregateList
      : undefined;

  const hasFormulaText = isFormulaString(plain);

  const nextCells = table.cells.map((row, rIdx) =>
    rIdx !== r
      ? row
      : row.map((cell, cIdx) => {
          if (cIdx !== c) return cell;
          const updated: TableCellData = {
            ...cell,
            content: plain,
            paragraphs: normalized,
            align: nextAlign,
          };
          if (hasFormulaText) {
            updated.formula = plain.trim();
          } else {
            delete updated.formula;
            delete updated.evalError;
            delete updated.evalErrorTooltip;
          }
          if (resolvedListStyle) {
            updated.listStyle = resolvedListStyle;
          } else {
            delete updated.listStyle;
          }
          return updated;
        })
  );

  const nextTable: TableObject = {
    ...table,
    cells: nextCells,
  };
  if (opts?.deferFormulaEval) {
    return nextTable;
  }
  return recalculateAndNormalizeTable(nextTable);
}

// Vacía el contenido (y fórmula) de las celdas especificadas preservando estilos y bordes
export function clearTableCellsContent(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableObject {
  const table = normalizarTabla(tableInput);
  const keySet = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (keySet.size === 0) return table;
  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (!keySet.has(`${r}:${c}`)) return cell;
      const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
      const align = cell.align || 'left';
      const cleaned: TableCellData = {
        ...cell,
        content: '',
        paragraphs: createParagraphsFromPlainText('', defaults, align),
      };
      delete cleaned.formula;
      delete cleaned.evalError;
      delete cleaned.evalErrorTooltip;
      return cleaned;
    })
  );
  return recalculateAndNormalizeTable({
    ...table,
    cells: nextCells,
  });
}

// V1.11.10-5 / V1.11.10-8: Resumen agregado de formato sobre 1 o varias celdas seleccionadas ('mixed' si difieren)
export interface TableCellsBatchSummary {
  fontFamily: TextFontFamily | 'mixed';
  fontSize: number | 'mixed';
  bold: boolean | 'mixed';
  italic: boolean | 'mixed';
  underline: boolean | 'mixed';
  strikethrough: boolean | 'mixed';
  align: TextAlign | 'mixed';
  listStyle: ParagraphListStyle | 'mixed';
  verticalAlign: TableVerticalAlign | 'mixed';
  color: string | 'mixed';
  backgroundColor: string | 'mixed';
}

export function getTableCellsBatchSummary(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableCellsBatchSummary | null {
  const table = normalizarTabla(tableInput);
  const validCoords = coords.filter(
    (pt) => pt.r >= 0 && pt.r < table.rows && pt.c >= 0 && pt.c < table.cols
  );
  if (validCoords.length === 0) return null;

  const fonts = new Set<TextFontFamily>();
  const sizes = new Set<number>();
  const bolds = new Set<boolean>();
  const italics = new Set<boolean>();
  const underlines = new Set<boolean>();
  const strikes = new Set<boolean>();
  const aligns = new Set<TextAlign>();
  const listStyles = new Set<ParagraphListStyle>();
  const vAligns = new Set<TableVerticalAlign>();
  const colors = new Set<string>();
  const bgColors = new Set<string>();

  for (const { r, c } of validCoords) {
    const cell = table.cells[r][c];
    const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
    const align = normalizeTextAlign(cell?.align, 'left');
    const paras = normalizarContenidoTexto(
      cell?.paragraphs,
      defaults,
      align,
      cell?.listStyle || 'none'
    );
    const plain = paragraphsToPlainText(paras);
    const cellSum = getSelectionStyleSummary(
      paras,
      { start: 0, end: plain.length },
      null,
      defaults
    );

    if (cellSum.fontFamily === 'mixed') {
      fonts.add('sans');
      fonts.add('times');
    } else {
      fonts.add(cellSum.fontFamily);
    }

    if (cellSum.fontSize === 'mixed') {
      sizes.add(-1);
      sizes.add(-2);
    } else {
      sizes.add(sanitizeStoredFontSize(cellSum.fontSize, defaults.fontSize));
    }

    if (cellSum.bold === 'mixed') {
      bolds.add(true);
      bolds.add(false);
    } else {
      bolds.add(cellSum.bold);
    }

    if (cellSum.italic === 'mixed') {
      italics.add(true);
      italics.add(false);
    } else {
      italics.add(cellSum.italic);
    }

    if (cellSum.underline === 'mixed') {
      underlines.add(true);
      underlines.add(false);
    } else {
      underlines.add(cellSum.underline);
    }

    if (cellSum.strikethrough === 'mixed') {
      strikes.add(true);
      strikes.add(false);
    } else {
      strikes.add(cellSum.strikethrough);
    }

    if (cellSum.align === 'mixed') {
      aligns.add('left');
      aligns.add('center');
    } else {
      aligns.add(cellSum.align);
    }

    if (cellSum.listStyle === 'mixed') {
      listStyles.add('none');
      listStyles.add('bullet');
    } else {
      listStyles.add(cellSum.listStyle);
    }

    vAligns.add(normalizeTableVerticalAlign(cell?.verticalAlign, 'top'));

    if (cellSum.color === 'mixed') {
      colors.add('__m1__');
      colors.add('__m2__');
    } else {
      colors.add(cellSum.color.trim().toLowerCase());
    }

    const bg = cell?.backgroundColor ? cell.backgroundColor.trim().toLowerCase() : 'auto';
    bgColors.add(bg);
  }

  return {
    fontFamily: fonts.size === 1 ? Array.from(fonts)[0] : 'mixed',
    fontSize: sizes.size === 1 ? Array.from(sizes)[0] : 'mixed',
    bold: bolds.size === 1 ? Array.from(bolds)[0] : 'mixed',
    italic: italics.size === 1 ? Array.from(italics)[0] : 'mixed',
    underline: underlines.size === 1 ? Array.from(underlines)[0] : 'mixed',
    strikethrough: strikes.size === 1 ? Array.from(strikes)[0] : 'mixed',
    align: aligns.size === 1 ? Array.from(aligns)[0] : 'mixed',
    listStyle: listStyles.size === 1 ? Array.from(listStyles)[0] : 'mixed',
    verticalAlign: vAligns.size === 1 ? Array.from(vAligns)[0] : 'mixed',
    color: colors.size === 1 ? Array.from(colors)[0] : 'mixed',
    backgroundColor: bgColors.size === 1 ? Array.from(bgColors)[0] : 'mixed',
  };
}

// Aplica estilo en línea, alineación horizontal/vertical, listas y/o color de fondo sobre un conjunto de celdas seleccionadas
export function applyFormattingToTableCells(
  tableInput: TableObject,
  coords: TableCellCoord[],
  opts: {
    stylePatch?: Partial<TextRunStyle>;
    stepFontSizeDelta?: number;
    align?: TextAlign;
    listStyle?: ParagraphListStyle;
    verticalAlign?: TableVerticalAlign;
    backgroundColor?: string | null;
  }
): TableObject {
  const table = normalizarTabla(tableInput);
  const keySet = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (keySet.size === 0) return table;

  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (!keySet.has(`${r}:${c}`)) return cell;
      const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
      let paras = normalizarContenidoTexto(
        cell.paragraphs,
        defaults,
        cell.align || 'left',
        cell.listStyle || 'none'
      );
      if (opts.stylePatch) {
        paras = applyStyleToAllParagraphs(paras, opts.stylePatch, defaults);
      }
      if (
        typeof opts.stepFontSizeDelta === 'number' &&
        Number.isFinite(opts.stepFontSizeDelta) &&
        opts.stepFontSizeDelta !== 0
      ) {
        const plainLen = paragraphsToPlainText(paras).length;
        if (plainLen > 0) {
          paras = stepFontSizeInRange(
            paras,
            { start: 0, end: plainLen },
            opts.stepFontSizeDelta,
            defaults
          );
        } else {
          const curFs = sanitizeStoredFontSize(
            paras[0]?.runs?.[0]?.fontSize ?? defaults.fontSize,
            defaults.fontSize
          );
          paras = applyStyleToAllParagraphs(
            paras,
            { fontSize: stepFontSizeValue(curFs, opts.stepFontSizeDelta) },
            defaults
          );
        }
      }
      if (opts.align) {
        paras = applyAlignToAllParagraphs(paras, opts.align, defaults);
      }
      if (opts.listStyle !== undefined) {
        paras = applyListStyleToAllParagraphs(paras, opts.listStyle, defaults);
      }
      const nextVerticalAlign =
        opts.verticalAlign !== undefined
          ? opts.verticalAlign === 'top'
            ? undefined
            : opts.verticalAlign
          : cell.verticalAlign;

      let nextBg = cell.backgroundColor;
      if (opts.backgroundColor !== undefined) {
        if (
          opts.backgroundColor === null ||
          opts.backgroundColor === 'auto' ||
          opts.backgroundColor === ''
        ) {
          nextBg = undefined;
        } else {
          nextBg = opts.backgroundColor;
        }
      }

      const aggregateList = deriveAggregateListStyle(paras, 'none');
      const nextCellListStyle =
        opts.listStyle !== undefined
          ? normalizeTableCellListStyle(opts.listStyle)
          : aggregateList !== 'none'
          ? aggregateList
          : undefined;

      const updated: TableCellData = {
        ...cell,
        content: paragraphsToPlainText(paras),
        paragraphs: paras,
        align: opts.align || normalizeTextAlign(paras[0]?.align, cell.align || 'left'),
      };
      if (nextCellListStyle) {
        updated.listStyle = nextCellListStyle;
      } else {
        delete updated.listStyle;
      }
      if (nextVerticalAlign) {
        updated.verticalAlign = nextVerticalAlign;
      } else {
        delete updated.verticalAlign;
      }
      if (nextBg) {
        updated.backgroundColor = nextBg;
      } else {
        delete updated.backgroundColor;
      }
      return updated;
    })
  );

  return {
    ...table,
    cells: nextCells,
  };
}

// V1.11.10-10: Aplica preajustes y apariencia de bordes sobre aristas compartidas únicas (prevalece la última aplicada)
export function applyTableBorderPreset(
  tableInput: TableObject,
  coords: TableCellCoord[],
  preset: TableBorderPresetId,
  opts?: {
    color?: string;
    style?: TableBorderLineStyle;
    width?: number;
  }
): TableObject {
  const table = normalizarTabla(tableInput);
  const valid = coords.filter(
    (pt) => pt.r >= 0 && pt.r < table.rows && pt.c >= 0 && pt.c < table.cols
  );
  if (valid.length === 0) return table;

  const selSet = new Set(valid.map((pt) => `${pt.r}:${pt.c}`));
  const nextH: Record<string, TableBorderEdge> = { ...(table.hBorders || {}) };
  const nextV: Record<string, TableBorderEdge> = { ...(table.vBorders || {}) };

  const baseStyle: TableBorderLineStyle = opts?.style ?? 'solid';
  const baseWidth = Math.max(1, Math.min(6, Math.round(opts?.width ?? 1)));
  const thickWidth = Math.max(2, Math.min(6, baseWidth + 1));
  const baseColor =
    typeof opts?.color === 'string' && opts.color.trim() && opts.color !== 'auto'
      ? opts.color.trim()
      : undefined;

  const makeEdge = (widthOverride?: number, styleOverride?: TableBorderLineStyle): TableBorderEdge => {
    const st = styleOverride ?? baseStyle;
    if (st === 'none') return { style: 'none' };
    const w = Math.max(1, Math.min(6, Math.round(widthOverride ?? baseWidth)));
    return {
      style: st,
      width: w,
      ...(baseColor ? { color: baseColor } : {}),
    };
  };

  for (const { r, c } of valid) {
    const topAdj = selSet.has(`${r - 1}:${c}`);
    const botAdj = selSet.has(`${r + 1}:${c}`);
    const leftAdj = selSet.has(`${r}:${c - 1}`);
    const rightAdj = selSet.has(`${r}:${c + 1}`);

    switch (preset) {
      case 'bottom':
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge();
        break;
      case 'bottom-thick':
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge(thickWidth);
        break;
      case 'top':
        if (!topAdj) nextH[`${r}:${c}`] = makeEdge();
        break;
      case 'left':
        if (!leftAdj) nextV[`${r}:${c}`] = makeEdge();
        break;
      case 'right':
        if (!rightAdj) nextV[`${r}:${c + 1}`] = makeEdge();
        break;
      case 'top-bottom':
        if (!topAdj) nextH[`${r}:${c}`] = makeEdge();
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge();
        break;
      case 'top-bottom-thick':
        if (!topAdj) nextH[`${r}:${c}`] = makeEdge(baseWidth);
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge(thickWidth);
        break;
      case 'outer':
        if (!topAdj) nextH[`${r}:${c}`] = makeEdge();
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge();
        if (!leftAdj) nextV[`${r}:${c}`] = makeEdge();
        if (!rightAdj) nextV[`${r}:${c + 1}`] = makeEdge();
        break;
      case 'outer-thick':
        if (!topAdj) nextH[`${r}:${c}`] = makeEdge(thickWidth);
        if (!botAdj) nextH[`${r + 1}:${c}`] = makeEdge(thickWidth);
        if (!leftAdj) nextV[`${r}:${c}`] = makeEdge(thickWidth);
        if (!rightAdj) nextV[`${r}:${c + 1}`] = makeEdge(thickWidth);
        break;
      case 'inner':
        if (topAdj) nextH[`${r}:${c}`] = makeEdge();
        if (botAdj) nextH[`${r + 1}:${c}`] = makeEdge();
        if (leftAdj) nextV[`${r}:${c}`] = makeEdge();
        if (rightAdj) nextV[`${r}:${c + 1}`] = makeEdge();
        break;
      case 'all':
        nextH[`${r}:${c}`] = makeEdge();
        nextH[`${r + 1}:${c}`] = makeEdge();
        nextV[`${r}:${c}`] = makeEdge();
        nextV[`${r}:${c + 1}`] = makeEdge();
        break;
      case 'none':
        nextH[`${r}:${c}`] = makeEdge(1, 'none');
        nextH[`${r + 1}:${c}`] = makeEdge(1, 'none');
        nextV[`${r}:${c}`] = makeEdge(1, 'none');
        nextV[`${r}:${c + 1}`] = makeEdge(1, 'none');
        break;
    }
  }

  const out: TableObject = { ...table };
  if (Object.keys(nextH).length > 0) out.hBorders = nextH;
  else delete out.hBorders;
  if (Object.keys(nextV).length > 0) out.vBorders = nextV;
  else delete out.vBorders;
  return out;
}

// V1.11.10-10: Actualiza color, estilo o grosor de las aristas visibles del rango seleccionado
export function updateSelectedTableBordersAppearance(
  tableInput: TableObject,
  coords: TableCellCoord[],
  patch: { color?: string; style?: 'solid' | 'dashed' | 'dotted'; width?: number }
): TableObject {
  const table = normalizarTabla(tableInput);
  const valid = coords.filter(
    (pt) => pt.r >= 0 && pt.r < table.rows && pt.c >= 0 && pt.c < table.cols
  );
  if (valid.length === 0) return table;

  const nextH: Record<string, TableBorderEdge> = { ...(table.hBorders || {}) };
  const nextV: Record<string, TableBorderEdge> = { ...(table.vBorders || {}) };
  const hKeys = new Set<string>();
  const vKeys = new Set<string>();

  for (const { r, c } of valid) {
    hKeys.add(`${r}:${c}`);
    hKeys.add(`${r + 1}:${c}`);
    vKeys.add(`${r}:${c}`);
    vKeys.add(`${r}:${c + 1}`);
  }

  const updateMap = (map: Record<string, TableBorderEdge>, keys: Set<string>) => {
    for (const key of keys) {
      const prev = map[key];
      if (prev && prev.style === 'none') continue;
      const nextColor =
        patch.color !== undefined
          ? patch.color === 'auto' || !patch.color.trim()
            ? undefined
            : patch.color.trim()
          : prev?.color;
      const nextStyle = patch.style ?? prev?.style ?? 'solid';
      const nextWidth =
        patch.width !== undefined
          ? Math.max(1, Math.min(6, Math.round(patch.width)))
          : prev?.width ?? 1;
      map[key] = {
        style: nextStyle,
        width: nextWidth,
        ...(nextColor ? { color: nextColor } : {}),
      };
    }
  };

  updateMap(nextH, hKeys);
  updateMap(nextV, vKeys);

  return {
    ...table,
    hBorders: nextH,
    vBorders: nextV,
  };
}

// V1.11.10-9: Distribuye longitudes enteras proporcionales desde pistas iniciales con método de resto mayor sin deriva acumulada
function distributeTableTrackSizes(
  initial: number[],
  targetTotal: number,
  minPerTrack: number | number[]
): number[] {
  const count = initial.length;
  if (count === 0) return [];
  const mins = initial.map((_, i) =>
    Math.max(
      1,
      Math.round(Array.isArray(minPerTrack) ? minPerTrack[i] ?? 1 : minPerTrack)
    )
  );
  const sumMins = mins.reduce((a, b) => a + b, 0);
  const safeTarget = Math.max(
    sumMins,
    Number.isFinite(targetTotal) ? Math.round(targetTotal) : sumMins
  );
  const safeInitial = initial.map((v) =>
    typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 1
  );

  // Asignación iterativa respetando mínimos individuales (water-filling proporcional + resto mayor)
  const locked = new Array<boolean>(count).fill(false);
  const result = new Array<number>(count).fill(0);
  let remainingBudget = safeTarget;

  for (let pass = 0; pass < count; pass++) {
    let freeInitialSum = 0;
    for (let i = 0; i < count; i++) {
      if (!locked[i]) freeInitialSum += safeInitial[i];
    }
    if (freeInitialSum <= 0) break;

    let newlyLocked = false;
    for (let i = 0; i < count; i++) {
      if (locked[i]) continue;
      const raw = (safeInitial[i] / freeInitialSum) * remainingBudget;
      if (raw < mins[i]) {
        locked[i] = true;
        result[i] = mins[i];
        remainingBudget -= mins[i];
        newlyLocked = true;
      }
    }
    if (!newlyLocked) break;
  }

  // Distribuye el presupuesto restante entre pistas libres con método del resto mayor
  const freeIndices: number[] = [];
  let freeInitialSum = 0;
  for (let i = 0; i < count; i++) {
    if (!locked[i]) {
      freeIndices.push(i);
      freeInitialSum += safeInitial[i];
    }
  }

  if (freeIndices.length > 0) {
    const exacts = freeIndices.map((idx) =>
      freeInitialSum > 0
        ? (safeInitial[idx] / freeInitialSum) * Math.max(0, remainingBudget)
        : remainingBudget / freeIndices.length
    );
    const floors = exacts.map((v, k) => Math.max(mins[freeIndices[k]], Math.floor(v)));
    let leftover = Math.max(0, remainingBudget - floors.reduce((a, b) => a + b, 0));
    const order = freeIndices
      .map((_, k) => ({ k, rem: exacts[k] - Math.floor(exacts[k]) }))
      .sort((a, b) => b.rem - a.rem);
    for (let j = 0; j < order.length && leftover > 0; j++) {
      floors[order[j].k] += 1;
      leftover -= 1;
    }
    freeIndices.forEach((idx, k) => {
      result[idx] = floors[k];
    });
  }

  return result;
}

// Estima altura mínima segura de cada fila según el contenido textual/matemático cuando tiene texto
export function estimateTableRowMinHeights(tableInput: TableObject): number[] {
  const table = normalizarTabla(tableInput);
  return table.cells.map((row, r) => {
    const hasContent = row.some((c) => {
      if (c?.content?.trim()) return true;
      return (c?.paragraphs || []).some((p) =>
        (p?.runs || []).some((run) => isMathRun(run) || Boolean(run?.text?.trim()))
      );
    });
    if (!hasContent) return TABLE_RESIZE_MIN_ROW_HEIGHT;
    let maxLineMin = TABLE_RESIZE_MIN_ROW_HEIGHT;
    for (let c = 0; c < row.length; c++) {
      const cell = row[c];
      const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
      const paras = normalizarContenidoTexto(
        cell?.paragraphs,
        defaults,
        cell?.align || 'left',
        cell?.listStyle || 'none'
      );
      let maxFs = defaults.fontSize;
      for (const p of paras) {
        for (const run of p.runs || []) {
          const fs = sanitizeStoredFontSize(
            run.fontSize ?? defaults.fontSize,
            defaults.fontSize
          );
          if (fs > maxFs) maxFs = fs;
        }
      }
      const needed = Math.ceil(maxFs * 1.35 + 10);
      if (needed > maxLineMin) maxLineMin = needed;
    }
    return maxLineMin;
  });
}

// V1.11.10-9: Escala proporcionalmente desde las pistas iniciales del arrastre para restaurar proporciones exactas al volver
export function scaleTableFromInitial(
  initialColWidths: number[],
  initialRowHeights: number[],
  tableInput: TableObject,
  targetWidth: number,
  targetHeight: number,
  minRowHeights?: number[]
): TableObject {
  const table = normalizarTabla(tableInput);
  const baseCols =
    initialColWidths.length === table.cols ? initialColWidths : table.colWidths;
  const baseRows =
    initialRowHeights.length === table.rows ? initialRowHeights : table.rowHeights;
  const rowMins =
    minRowHeights && minRowHeights.length === table.rows
      ? minRowHeights.map((h) => Math.max(TABLE_RESIZE_MIN_ROW_HEIGHT, Math.round(h)))
      : estimateTableRowMinHeights(table);

  const minW = Math.max(
    TABLE_COMPACT_MIN_OUTER_SIZE,
    table.cols * TABLE_RESIZE_MIN_COL_WIDTH
  );
  const minH = Math.max(
    TABLE_COMPACT_MIN_OUTER_SIZE,
    rowMins.reduce((a, b) => a + b, 0)
  );
  const safeTargetW = Math.max(
    minW,
    Number.isFinite(targetWidth) ? Math.round(targetWidth) : minW
  );
  const safeTargetH = Math.max(
    minH,
    Number.isFinite(targetHeight) ? Math.round(targetHeight) : minH
  );

  const colWidths = distributeTableTrackSizes(
    baseCols,
    safeTargetW,
    TABLE_RESIZE_MIN_COL_WIDTH
  );
  const rowHeights = distributeTableTrackSizes(baseRows, safeTargetH, rowMins);

  return recomputeTableOuterSize({
    ...table,
    colWidths,
    rowHeights,
  });
}

// Escala proporcionalmente colWidths y rowHeights al redimensionar la tabla desde los manejadores exteriores o el inspector
export function scaleTableToDimensions(
  tableInput: TableObject,
  targetWidth: number,
  targetHeight: number
): TableObject {
  const table = normalizarTabla(tableInput);
  return scaleTableFromInitial(
    table.colWidths,
    table.rowHeights,
    table,
    targetWidth,
    targetHeight
  );
}

// V1.11.10-12: Extrae texto de celda HTML conservando saltos de línea (<br>, <p>, <div>)
function extractHtmlTableCellText(cellEl: Element): string {
  try {
    const clone = cellEl.cloneNode(true) as Element;
    clone.querySelectorAll('br').forEach((br) => {
      br.replaceWith('\n');
    });
    clone.querySelectorAll('p, div, li').forEach((blk, idx) => {
      if (idx > 0 && blk.previousSibling) {
        blk.parentNode?.insertBefore(document.createTextNode('\n'), blk);
      }
    });
    return (clone.textContent || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    return (cellEl.textContent || '').replace(/\u00a0/g, ' ').trim();
  }
}

// Analiza texto tabular proveniente de editores de texto u hojas de cálculo externas (tabuladores, saltos de línea o HTML <table>)
export function parseClipboardTabularMatrix(
  plainText: string,
  htmlText?: string,
  options?: { requireTabForPlainText?: boolean }
): string[][] | null {
  const safeHtml = typeof htmlText === 'string' ? htmlText : '';
  const safePlain = typeof plainText === 'string' ? plainText : '';

  // 1) Si el portapapeles incluye un <table> HTML válido lo decodificamos con DOMParser
  if (
    safeHtml.includes('<table') &&
    typeof DOMParser !== 'undefined'
  ) {
    try {
      const doc = new DOMParser().parseFromString(safeHtml, 'text/html');
      const tableEl = doc.querySelector('table');
      if (tableEl) {
        const rows: string[][] = [];
        tableEl.querySelectorAll('tr').forEach((tr) => {
          const cells: string[] = [];
          tr.querySelectorAll(':scope > th, :scope > td').forEach((td) => {
            const text = extractHtmlTableCellText(td);
            const rawSpan = parseInt(td.getAttribute('colspan') || '1', 10);
            const span = Number.isFinite(rawSpan)
              ? Math.max(1, Math.min(TABLE_MAX_COLS, rawSpan))
              : 1;
            cells.push(text);
            for (let s = 1; s < span; s++) {
              cells.push('');
            }
          });
          if (cells.length === 0) {
            tr.querySelectorAll('th, td').forEach((td) => {
              cells.push(extractHtmlTableCellText(td));
            });
          }
          if (cells.length > 0) rows.push(cells);
        });
        if (
          rows.length > 1 ||
          (rows.length === 1 && rows[0].length > 1)
        ) {
          return rows;
        }
      }
    } catch {
      // Continuar con el analizador de texto plano TSV
    }
  }

  // 2) Análisis TSV estándar (tabuladores + saltos de línea, respetando comillas de hojas de cálculo)
  const normalized = safePlain.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.includes('\t') && !normalized.includes('\n')) {
    return null;
  }
  // V1.11.10-12: Al pegar directo sobre el lienzo sin tabla activa, exigir tabulador si no hay <table> HTML para no romper texto normal multilínea
  if (options?.requireTabForPlainText && !normalized.includes('\t')) {
    return null;
  }

  // Quita únicamente el salto de línea final que las hojas de cálculo suelen anexar al copiar un rango
  const trimmedTrailingNl = normalized.endsWith('\n')
    ? normalized.slice(0, -1)
    : normalized;
  if (!trimmedTrailingNl) return null;

  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmedTrailingNl.length; i++) {
    const ch = trimmedTrailingNl[i];
    const next = trimmedTrailingNl[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === '\t') {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cell);
      matrix.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  row.push(cell);
  matrix.push(row);

  const isMultiCell =
    matrix.length > 1 || matrix.some((r) => r.length > 1);
  return isMultiCell ? matrix : null;
}

// V1.11.10-12: Analizador ligero RFC-4180 para archivos tabulares (.csv / .tsv) sin dependencias externas
export function parseDelimitedTableText(
  rawText: string,
  explicitDelimiter?: ',' | ';' | '\t'
): string[][] {
  const clean = (typeof rawText === 'string' ? rawText : '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  if (!clean.trim()) return [['']];

  let delimiter: ',' | ';' | '\t' = explicitDelimiter || ',';
  if (!explicitDelimiter) {
    const sampleLines = clean
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 8);
    const counts: Record<',' | ';' | '\t', number> = { ',': 0, ';': 0, '\t': 0 };
    for (const line of sampleLines) {
      let q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          q = !q;
        } else if (!q && (ch === ',' || ch === ';' || ch === '\t')) {
          counts[ch]++;
        }
      }
    }
    if (counts['\t'] > counts[','] && counts['\t'] >= counts[';']) {
      delimiter = '\t';
    } else if (counts[';'] > counts[',']) {
      delimiter = ';';
    } else {
      delimiter = ',';
    }
  }

  const trimmed = clean.endsWith('\n') ? clean.slice(0, -1) : clean;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      continue;
    }
    cell += ch;
  }
  row.push(cell);
  rows.push(row);

  while (rows.length > 1 && rows[rows.length - 1].every((c) => c === '')) {
    rows.pop();
  }
  return rows.length > 0 ? rows : [['']];
}

// V1.11.10-12: Construye una TableObject completa desde una matriz de Excel/CSV/portapapeles con Times New Roman 12 por defecto
export function createTableObjectFromMatrix(
  rawMatrix: string[][],
  opts: {
    x: number;
    y: number;
    layerId: string;
    zIndex: number;
    hasHeaderRow?: boolean;
    fontSize?: number;
    fontFamily?: TextFontFamily;
    color?: string;
    lang?: SpellcheckLanguage;
    maxTotalWidth?: number;
  }
): {
  table: TableObject;
  truncatedRows: number;
  truncatedCols: number;
} {
  const sourceRows = Array.isArray(rawMatrix) && rawMatrix.length > 0 ? rawMatrix : [['']];
  const rawMaxCols = Math.max(1, ...sourceRows.map((r) => (Array.isArray(r) ? r.length : 0)));
  const safeRows = Math.max(1, Math.min(TABLE_MAX_ROWS, sourceRows.length));
  const safeCols = Math.max(1, Math.min(TABLE_MAX_COLS, rawMaxCols));
  const truncatedRows = Math.max(0, sourceRows.length - safeRows);
  const truncatedCols = Math.max(0, rawMaxCols - safeCols);

  const hasHeaderRow = opts.hasHeaderRow ?? safeRows > 1;
  const fontSize = clampTextFontSize(opts.fontSize ?? TABLE_NEW_DEFAULT_FONT_SIZE);
  const fontFamily = opts.fontFamily
    ? normalizeTextFontFamily(opts.fontFamily)
    : TABLE_DEFAULT_FONT_FAMILY;

  // Anchos iniciales ajustados al contenido por columna (respetando límites cómodos y ancho máximo opcional)
  const rawColWidths: number[] = Array.from({ length: safeCols }, (_, c) => {
    let maxLineChars = 4;
    for (let r = 0; r < safeRows; r++) {
      const val = String(sourceRows[r]?.[c] ?? '');
      const lines = val.split(/\r?\n/);
      for (const ln of lines) {
        if (ln.length > maxLineChars) maxLineChars = ln.length;
      }
    }
    return Math.max(72, Math.min(240, Math.round(maxLineChars * 7.6 + 26)));
  });

  const maxTotalW = Math.max(360, opts.maxTotalWidth ?? 1080);
  const rawTotalW = rawColWidths.reduce((sum, w) => sum + w, 0);
  const colWidths =
    rawTotalW > maxTotalW
      ? rawColWidths.map((w) =>
          Math.max(56, Math.round((w / rawTotalW) * maxTotalW))
        )
      : rawColWidths;

  const rowHeights: number[] = Array.from({ length: safeRows }, (_, r) => {
    let maxLines = 1;
    for (let c = 0; c < safeCols; c++) {
      const val = String(sourceRows[r]?.[c] ?? '');
      if (!val) continue;
      const charsPerLine = Math.max(6, Math.floor((colWidths[c] - 14) / 7.2));
      const explicitLines = val.split(/\r?\n/);
      let wrappedCount = 0;
      for (const ln of explicitLines) {
        wrappedCount += Math.max(1, Math.ceil(ln.length / charsPerLine));
      }
      if (wrappedCount > maxLines) maxLines = wrappedCount;
    }
    return Math.max(TABLE_DEFAULT_ROW_HEIGHT, Math.min(220, maxLines * 17 + 16));
  });

  const cells: TableCellData[][] = Array.from({ length: safeRows }, (_, r) => {
    const defaults = getTableDefaultRunStyle(
      { fontSize, fontFamily, color: opts.color },
      hasHeaderRow && r === 0
    );
    return Array.from({ length: safeCols }, (__, c) => {
      const textVal = String(sourceRows[r]?.[c] ?? '');
      const paras = createParagraphsFromPlainText(textVal, defaults, 'left');
      return {
        id: uid('cel'),
        content: paragraphsToPlainText(paras),
        paragraphs: paras,
        align: 'left' as TextAlign,
      };
    });
  });

  const baseTable: TableObject = {
    id: uid('tbl'),
    type: 'table',
    layerId: opts.layerId,
    x: Math.round(opts.x),
    y: Math.round(opts.y),
    width: colWidths.reduce((a, b) => a + b, 0),
    height: rowHeights.reduce((a, b) => a + b, 0),
    rotation: 0,
    opacity: 1,
    locked: false,
    zIndex: opts.zIndex,
    rows: safeRows,
    cols: safeCols,
    colWidths,
    rowHeights,
    cells,
    hasHeaderRow,
    fontSize,
    fontFamily,
    color: opts.color,
    lang: opts.lang,
  };

  return {
    table: normalizarTabla(baseTable),
    truncatedRows,
    truncatedCols,
  };
}

// Pega una matriz tabular a partir de la celda (startR, startC), expandiendo filas y columnas si hace falta
export function pasteTabularTextIntoTable(
  tableInput: TableObject,
  startR: number,
  startC: number,
  plainText: string,
  htmlText?: string
): { table: TableObject; matrix: string[][] } | null {
  const matrix = parseClipboardTabularMatrix(plainText, htmlText);
  if (!matrix || matrix.length === 0) return null;

  let table = normalizarTabla(tableInput);
  const safeR = Math.max(0, Math.min(table.rows - 1, startR));
  const safeC = Math.max(0, Math.min(table.cols - 1, startC));

  const matrixMaxCols = matrix.reduce((m, r) => Math.max(m, r.length), 1);
  const neededRows = Math.min(TABLE_MAX_ROWS, safeR + matrix.length);
  const neededCols = Math.min(TABLE_MAX_COLS, safeC + matrixMaxCols);

  while (table.rows < neededRows) {
    table = addTableRow(table);
  }
  while (table.cols < neededCols) {
    table = addTableCol(table);
  }

  let nextTable = table;
  for (let mr = 0; mr < matrix.length; mr++) {
    const tr = safeR + mr;
    if (tr >= nextTable.rows) break;
    const mRow = matrix[mr];
    for (let mc = 0; mc < mRow.length; mc++) {
      const tc = safeC + mc;
      if (tc >= nextTable.cols) break;
      const defaults = getTableDefaultRunStyle(
        nextTable,
        nextTable.hasHeaderRow && tr === 0
      );
      const existingAlign = nextTable.cells[tr]?.[tc]?.align || 'left';
      const valText = mRow[mc] ?? '';
      const paras = createParagraphsFromPlainText(valText, defaults, existingAlign);
      nextTable = updateTableCellParagraphs(nextTable, tr, tc, paras, defaults);
    }
  }

  return { table: recalculateAndNormalizeTable(nextTable), matrix };
}

// ---------- V1.11.16: Motor de operaciones completas de hoja de cálculo ----------

// Sincroniza el texto mostrado dentro de los párrafos de una celda preservando el formato dominante de sus runs
export function syncCellDisplayParagraphs(
  cell: TableCellData,
  displayText: string,
  isHeader: boolean,
  table: TableObject
): TableCellData {
  const defaults = getTableDefaultRunStyle(table, isHeader);
  const firstRunStyle = cell.paragraphs?.[0]?.runs?.[0];
  const mergedStyle: ResolvedTextRunStyle = {
    bold: firstRunStyle?.bold ?? defaults.bold,
    italic: firstRunStyle?.italic ?? defaults.italic,
    underline: firstRunStyle?.underline ?? defaults.underline,
    strikethrough: firstRunStyle?.strikethrough ?? defaults.strikethrough,
    fontSize: sanitizeStoredFontSize(firstRunStyle?.fontSize ?? defaults.fontSize, defaults.fontSize),
    color: firstRunStyle?.color || defaults.color,
    fontFamily: firstRunStyle?.fontFamily
      ? normalizeTextFontFamily(firstRunStyle.fontFamily)
      : defaults.fontFamily,
  };
  const align = normalizeTextAlign(cell.align, 'left');
  const nextParas = createParagraphsFromPlainText(displayText, mergedStyle, align);
  return {
    ...cell,
    content: displayText,
    paragraphs: nextParas,
  };
}

export function recalculateAndNormalizeTable(tableInput: TableObject): TableObject {
  const normalized = normalizarTabla(tableInput);
  return recalculateTableFormulas(normalized, syncCellDisplayParagraphs);
}

// Establece el valor crudo de una celda (texto literal o fórmula con '=') y recalcula dependencias
export function setTableCellRawValue(
  tableInput: TableObject,
  r: number,
  c: number,
  rawValue: string
): TableObject {
  const table = normalizarTabla(tableInput);
  if (r < 0 || r >= table.rows || c < 0 || c >= table.cols) return table;
  const trimmed = rawValue.trimStart();
  const nextCells = table.cells.map((row, rIdx) =>
    rIdx !== r
      ? row
      : row.map((cell, cIdx) => {
          if (cIdx !== c) return cell;
          if (trimmed.startsWith('=')) {
            return {
              ...cell,
              formula: trimmed.trim(),
            };
          }
          const clean = syncCellDisplayParagraphs(
            cell,
            rawValue,
            table.hasHeaderRow && rIdx === 0,
            table
          );
          delete clean.formula;
          delete clean.evalError;
          delete clean.evalErrorTooltip;
          return clean;
        })
  );
  return recalculateAndNormalizeTable({
    ...table,
    cells: nextCells,
  });
}

// Elimina múltiples filas seleccionadas manteniendo al menos 1 fila y ajustando referencias
export function removeTableRows(tableInput: TableObject, rowIndices: number[]): TableObject {
  let table = normalizarTabla(tableInput);
  const uniqueDesc = Array.from(
    new Set(rowIndices.filter((r) => r >= 0 && r < table.rows))
  ).sort((a, b) => b - a);
  for (const r of uniqueDesc) {
    if (table.rows <= 1) break;
    table = removeTableRow(table, r);
  }
  return table;
}

// Elimina múltiples columnas seleccionadas manteniendo al menos 1 columna y ajustando referencias
export function removeTableCols(tableInput: TableObject, colIndices: number[]): TableObject {
  let table = normalizarTabla(tableInput);
  const uniqueDesc = Array.from(
    new Set(colIndices.filter((c) => c >= 0 && c < table.cols))
  ).sort((a, b) => b - a);
  for (const c of uniqueDesc) {
    if (table.cols <= 1) break;
    table = removeTableCol(table, c);
  }
  return table;
}

// Reordena una fila de fromIdx a toIdx manteniendo intactas todas las referencias de fórmulas
export function moveTableRow(
  tableInput: TableObject,
  fromIdx: number,
  toIdx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    fromIdx >= table.rows ||
    toIdx < 0 ||
    toIdx >= table.rows
  ) {
    return table;
  }
  const order = Array.from({ length: table.rows }, (_, i) => i);
  const [moved] = order.splice(fromIdx, 1);
  order.splice(toIdx, 0, moved);
  const oldToNew = new Map<number, number>();
  order.forEach((oldR, newR) => oldToNew.set(oldR, newR));

  const nextCells = order.map((oldR) =>
    table.cells[oldR].map((cell) => {
      const copy: TableCellData = { ...cell };
      if (copy.formula) {
        copy.formula = remapFormulaIndices(
          copy.formula,
          (r) => oldToNew.get(r) ?? null,
          (c) => c
        );
      }
      if (copy.mergedInto) {
        copy.mergedInto = {
          r: oldToNew.get(copy.mergedInto.r) ?? copy.mergedInto.r,
          c: copy.mergedInto.c,
        };
      }
      return copy;
    })
  );
  const nextRowHeights = order.map((oldR) => table.rowHeights[oldR]);
  const nextHiddenRows = table.hiddenRows?.map((r) => oldToNew.get(r) ?? r).sort((a, b) => a - b);
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      cells: nextCells,
      rowHeights: nextRowHeights,
      ...(nextHiddenRows && nextHiddenRows.length > 0 ? { hiddenRows: nextHiddenRows } : {}),
    })
  );
}

// Reordena una columna de fromIdx a toIdx manteniendo intactas todas las referencias de fórmulas
export function moveTableCol(
  tableInput: TableObject,
  fromIdx: number,
  toIdx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  if (
    fromIdx === toIdx ||
    fromIdx < 0 ||
    fromIdx >= table.cols ||
    toIdx < 0 ||
    toIdx >= table.cols
  ) {
    return table;
  }
  const order = Array.from({ length: table.cols }, (_, i) => i);
  const [moved] = order.splice(fromIdx, 1);
  order.splice(toIdx, 0, moved);
  const oldToNew = new Map<number, number>();
  order.forEach((oldC, newC) => oldToNew.set(oldC, newC));

  const nextCells = table.cells.map((row) =>
    order.map((oldC) => {
      const copy: TableCellData = { ...row[oldC] };
      if (copy.formula) {
        copy.formula = remapFormulaIndices(
          copy.formula,
          (r) => r,
          (c) => oldToNew.get(c) ?? null
        );
      }
      if (copy.mergedInto) {
        copy.mergedInto = {
          r: copy.mergedInto.r,
          c: oldToNew.get(copy.mergedInto.c) ?? copy.mergedInto.c,
        };
      }
      return copy;
    })
  );
  const nextColWidths = order.map((oldC) => table.colWidths[oldC]);
  const nextHiddenCols = table.hiddenCols?.map((c) => oldToNew.get(c) ?? c).sort((a, b) => a - b);
  const nextFilters = table.filters?.map((f) => ({ ...f, col: oldToNew.get(f.col) ?? f.col }));
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      cells: nextCells,
      colWidths: nextColWidths,
      ...(nextHiddenCols && nextHiddenCols.length > 0 ? { hiddenCols: nextHiddenCols } : {}),
      ...(nextFilters ? { filters: nextFilters } : {}),
    })
  );
}

// Ocultar o mostrar filas/columnas manteniendo al menos una pista visible
export function hideTableRows(tableInput: TableObject, rowIndices: number[]): TableObject {
  const table = normalizarTabla(tableInput);
  const nextSet = new Set(table.hiddenRows || []);
  for (const r of rowIndices) {
    if (r >= 0 && r < table.rows && nextSet.size + 1 < table.rows) {
      nextSet.add(r);
    }
  }
  const hiddenRows = Array.from(nextSet).sort((a, b) => a - b);
  return { ...table, hiddenRows: hiddenRows.length > 0 ? hiddenRows : undefined };
}

export function showTableRows(tableInput: TableObject, rowIndices?: number[]): TableObject {
  const table = normalizarTabla(tableInput);
  if (!table.hiddenRows || table.hiddenRows.length === 0) return table;
  if (!rowIndices || rowIndices.length === 0) {
    const next = { ...table };
    delete next.hiddenRows;
    return next;
  }
  const removeSet = new Set(rowIndices);
  const remaining = table.hiddenRows.filter((r) => !removeSet.has(r));
  const next = { ...table };
  if (remaining.length > 0) next.hiddenRows = remaining;
  else delete next.hiddenRows;
  return next;
}

export function hideTableCols(tableInput: TableObject, colIndices: number[]): TableObject {
  const table = normalizarTabla(tableInput);
  const nextSet = new Set(table.hiddenCols || []);
  for (const c of colIndices) {
    if (c >= 0 && c < table.cols && nextSet.size + 1 < table.cols) {
      nextSet.add(c);
    }
  }
  const hiddenCols = Array.from(nextSet).sort((a, b) => a - b);
  return { ...table, hiddenCols: hiddenCols.length > 0 ? hiddenCols : undefined };
}

export function showTableCols(tableInput: TableObject, colIndices?: number[]): TableObject {
  const table = normalizarTabla(tableInput);
  if (!table.hiddenCols || table.hiddenCols.length === 0) return table;
  if (!colIndices || colIndices.length === 0) {
    const next = { ...table };
    delete next.hiddenCols;
    return next;
  }
  const removeSet = new Set(colIndices);
  const remaining = table.hiddenCols.filter((c) => !removeSet.has(c));
  const next = { ...table };
  if (remaining.length > 0) next.hiddenCols = remaining;
  else delete next.hiddenCols;
  return next;
}

// Dimensionamiento numérico explícito y autoajuste al contenido
export function setTableColWidth(
  tableInput: TableObject,
  colIdx: number,
  widthPx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  if (colIdx < 0 || colIdx >= table.cols) return table;
  const colWidths = [...table.colWidths];
  colWidths[colIdx] = Math.max(TABLE_RESIZE_MIN_COL_WIDTH, Math.min(800, Math.round(widthPx)));
  return recomputeTableOuterSize({ ...table, colWidths });
}

export function setTableRowHeight(
  tableInput: TableObject,
  rowIdx: number,
  heightPx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  if (rowIdx < 0 || rowIdx >= table.rows) return table;
  const rowHeights = [...table.rowHeights];
  rowHeights[rowIdx] = Math.max(TABLE_RESIZE_MIN_ROW_HEIGHT, Math.min(600, Math.round(heightPx)));
  return recomputeTableOuterSize({ ...table, rowHeights });
}

function measureTextLinePx(text: string, fontSize: number, bold: boolean): number {
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.font = `${bold ? 'bold ' : ''}${fontSize}px sans-serif`;
        return ctx.measureText(text).width;
      }
    } catch {
      // fallback
    }
  }
  return text.length * fontSize * 0.62;
}

export function autoFitTableColWidth(tableInput: TableObject, colIdx: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (colIdx < 0 || colIdx >= table.cols) return table;
  let maxW = TABLE_MIN_COL_WIDTH;
  for (let r = 0; r < table.rows; r++) {
    const cell = table.cells[r]?.[colIdx];
    if (!cell || cell.mergedInto || (cell.colSpan && cell.colSpan > 1)) continue;
    const text = cell.content || '';
    if (!text) continue;
    const fs = cell.paragraphs?.[0]?.runs?.[0]?.fontSize ?? table.fontSize;
    const bold = Boolean(cell.paragraphs?.[0]?.runs?.[0]?.bold ?? (table.hasHeaderRow && r === 0));
    for (const line of text.split(/\r?\n/)) {
      const w = Math.ceil(measureTextLinePx(line, fs, bold)) + 20;
      if (w > maxW) maxW = w;
    }
  }
  return setTableColWidth(table, colIdx, Math.min(480, maxW));
}

export function setTableColsWidth(
  tableInput: TableObject,
  colIndices: number[],
  widthPx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  const clamped = Math.max(TABLE_RESIZE_MIN_COL_WIDTH, Math.min(800, Math.round(widthPx)));
  const targets =
    colIndices.length > 0
      ? new Set(colIndices.filter((c) => c >= 0 && c < table.cols))
      : new Set(Array.from({ length: table.cols }, (_, i) => i));
  if (targets.size === 0) return table;
  const colWidths = table.colWidths.map((w, idx) => (targets.has(idx) ? clamped : w));
  return recomputeTableOuterSize({ ...table, colWidths });
}

export function setTableRowsHeight(
  tableInput: TableObject,
  rowIndices: number[],
  heightPx: number
): TableObject {
  const table = normalizarTabla(tableInput);
  const clamped = Math.max(TABLE_RESIZE_MIN_ROW_HEIGHT, Math.min(600, Math.round(heightPx)));
  const targets =
    rowIndices.length > 0
      ? new Set(rowIndices.filter((r) => r >= 0 && r < table.rows))
      : new Set(Array.from({ length: table.rows }, (_, i) => i));
  if (targets.size === 0) return table;
  const rowHeights = table.rowHeights.map((h, idx) => (targets.has(idx) ? clamped : h));
  return recomputeTableOuterSize({ ...table, rowHeights });
}

export function setTableAutoFitContent(
  tableInput: TableObject,
  autoFitContent: boolean
): TableObject {
  return {
    ...normalizarTabla(tableInput),
    autoFitContent,
  };
}

export function autoFitAllTableColsAndRows(tableInput: TableObject): TableObject {
  let table = normalizarTabla(tableInput);
  for (let c = 0; c < table.cols; c++) {
    table = autoFitTableColWidth(table, c);
  }
  for (let r = 0; r < table.rows; r++) {
    table = autoFitTableRowHeight(table, r);
  }
  return table;
}

export function autoFitTableRowHeight(tableInput: TableObject, rowIdx: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (rowIdx < 0 || rowIdx >= table.rows) return table;
  let maxH = TABLE_DEFAULT_ROW_HEIGHT;
  for (let c = 0; c < table.cols; c++) {
    const cell = table.cells[rowIdx]?.[c];
    if (!cell || cell.mergedInto) continue;
    const text = cell.content || '';
    const fs = cell.paragraphs?.[0]?.runs?.[0]?.fontSize ?? table.fontSize;
    const bold = Boolean(cell.paragraphs?.[0]?.runs?.[0]?.bold ?? (table.hasHeaderRow && rowIdx === 0));
    const colW = Math.max(24, (table.colWidths[c] ?? 120) - 12);
    const wrap = cell.wrapText !== false;
    const lines = text.split(/\r?\n/);
    let visualLines = 0;
    for (const ln of lines) {
      if (!wrap) {
        visualLines += 1;
      } else {
        const lineW = Math.max(1, measureTextLinePx(ln, fs, bold));
        visualLines += Math.max(1, Math.ceil(lineW / colW));
      }
    }
    const needed = Math.ceil(Math.max(1, visualLines) * fs * 1.42 + 12);
    if (needed > maxH) maxH = needed;
  }
  return setTableRowHeight(table, rowIdx, Math.min(420, maxH));
}

// Fusión y separación de celdas conservando valor superior izquierdo
export function mergeTableCells(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableObject {
  const table = normalizarTabla(tableInput);
  if (coords.length < 2) return table;
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  for (const pt of coords) {
    if (pt.r < minR) minR = pt.r;
    if (pt.r > maxR) maxR = pt.r;
    if (pt.c < minC) minC = pt.c;
    if (pt.c > maxC) maxC = pt.c;
  }
  minR = Math.max(0, minR);
  maxR = Math.min(table.rows - 1, maxR);
  minC = Math.max(0, minC);
  maxC = Math.min(table.cols - 1, maxC);
  const rowSpan = maxR - minR + 1;
  const colSpan = maxC - minC + 1;
  if (rowSpan <= 1 && colSpan <= 1) return table;

  // Primero deshace cualquier merge previo que intersecte el área
  let working = unmergeTableCells(table, coords);
  const nextCells = working.cells.map((row) => row.map((cell) => ({ ...cell })));
  const anchor = nextCells[minR][minC];

  // Si la celda superior izquierda está vacía, rescatar el primer contenido no vacío del rango
  if (!anchor.content.trim() && !anchor.formula) {
    outer: for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const candidate = nextCells[r][c];
        if (candidate.formula || candidate.content.trim()) {
          anchor.content = candidate.content;
          anchor.paragraphs = candidate.paragraphs;
          if (candidate.formula) anchor.formula = candidate.formula;
          break outer;
        }
      }
    }
  }
  anchor.rowSpan = rowSpan > 1 ? rowSpan : undefined;
  anchor.colSpan = colSpan > 1 ? colSpan : undefined;
  delete anchor.mergedInto;

  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      if (r === minR && c === minC) continue;
      const defaults = getTableDefaultRunStyle(working, working.hasHeaderRow && r === 0);
      const cell = nextCells[r][c];
      cell.content = '';
      cell.paragraphs = createParagraphsFromPlainText('', defaults, cell.align || 'left');
      delete cell.formula;
      delete cell.evalError;
      delete cell.evalErrorTooltip;
      delete cell.rowSpan;
      delete cell.colSpan;
      cell.mergedInto = { r: minR, c: minC };
    }
  }

  return recalculateAndNormalizeTable({
    ...working,
    cells: nextCells,
  });
}

export function unmergeTableCells(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableObject {
  const table = normalizarTabla(tableInput);
  if (coords.length === 0) return table;
  const nextCells = table.cells.map((row) => row.map((cell) => ({ ...cell })));
  const clearAnchor = (ar: number, ac: number) => {
    const a = nextCells[ar]?.[ac];
    if (!a) return;
    const rs = a.rowSpan ?? 1;
    const cs = a.colSpan ?? 1;
    delete a.rowSpan;
    delete a.colSpan;
    for (let r = ar; r < Math.min(table.rows, ar + rs); r++) {
      for (let c = ac; c < Math.min(table.cols, ac + cs); c++) {
        if (nextCells[r]?.[c]) {
          delete nextCells[r][c].mergedInto;
        }
      }
    }
  };
  for (const pt of coords) {
    const cell = nextCells[pt.r]?.[pt.c];
    if (!cell) continue;
    if (cell.mergedInto) {
      clearAnchor(cell.mergedInto.r, cell.mergedInto.c);
    } else if ((cell.rowSpan ?? 1) > 1 || (cell.colSpan ?? 1) > 1) {
      clearAnchor(pt.r, pt.c);
    }
  }
  return recalculateAndNormalizeTable({
    ...table,
    cells: nextCells,
  });
}

// Ajuste de texto (wrapText) y formato numérico
export function setTableCellsWrapText(
  tableInput: TableObject,
  coords: TableCellCoord[],
  wrapText: boolean
): TableObject {
  const table = normalizarTabla(tableInput);
  const set = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (set.size === 0) return table;
  return {
    ...table,
    cells: table.cells.map((row, r) =>
      row.map((cell, c) =>
        set.has(`${r}:${c}`) ? { ...cell, wrapText } : cell
      )
    ),
  };
}

export function setTableCellsNumberFormat(
  tableInput: TableObject,
  coords: TableCellCoord[],
  fmt: TableNumberFormat
): TableObject {
  const table = normalizarTabla(tableInput);
  const set = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (set.size === 0) return table;
  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (!set.has(`${r}:${c}`)) return cell;
      const next: TableCellData = { ...cell, numberFormat: { ...fmt } };
      if (!cell.formula) {
        const n = parseNumericFromText(cell.content);
        if (n !== null && fmt.kind !== 'text') {
          const formatted = formatCellDisplayValue(n, fmt);
          return syncCellDisplayParagraphs(next, formatted, table.hasHeaderRow && r === 0, table);
        }
      }
      return next;
    })
  );
  return recalculateAndNormalizeTable({
    ...table,
    cells: nextCells,
  });
}

export function stepTableCellsDecimals(
  tableInput: TableObject,
  coords: TableCellCoord[],
  delta: 1 | -1
): TableObject {
  const table = normalizarTabla(tableInput);
  const set = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (set.size === 0) return table;
  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (!set.has(`${r}:${c}`)) return cell;
      const curKind: TableNumberFormatKind =
        cell.numberFormat?.kind && cell.numberFormat.kind !== 'general'
          ? cell.numberFormat.kind
          : 'decimal';
      const curDec =
        cell.numberFormat?.decimals ??
        (curKind === 'number' ? 0 : curKind === 'percent' ? 1 : 2);
      const nextDec = Math.max(0, Math.min(8, curDec + delta));
      const fmt: TableNumberFormat = {
        ...(cell.numberFormat || {}),
        kind: curKind,
        decimals: nextDec,
      };
      const next = { ...cell, numberFormat: fmt };
      if (!cell.formula) {
        const n = parseNumericFromText(cell.content);
        if (n !== null) {
          return syncCellDisplayParagraphs(
            next,
            formatCellDisplayValue(n, fmt),
            table.hasHeaderRow && r === 0,
            table
          );
        }
      }
      return next;
    })
  );
  return recalculateAndNormalizeTable({ ...table, cells: nextCells });
}

export function toggleTableCellsThousands(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableObject {
  const table = normalizarTabla(tableInput);
  const set = new Set(coords.map((pt) => `${pt.r}:${pt.c}`));
  if (set.size === 0) return table;
  const first = coords[0];
  const refCell = table.cells[first.r]?.[first.c];
  const nextSep = !(refCell?.numberFormat?.thousandsSeparator ?? false);
  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (!set.has(`${r}:${c}`)) return cell;
      const curKind: TableNumberFormatKind =
        cell.numberFormat?.kind && cell.numberFormat.kind !== 'general'
          ? cell.numberFormat.kind
          : 'number';
      const fmt: TableNumberFormat = {
        ...(cell.numberFormat || {}),
        kind: curKind,
        thousandsSeparator: nextSep,
      };
      const next = { ...cell, numberFormat: fmt };
      if (!cell.formula) {
        const n = parseNumericFromText(cell.content);
        if (n !== null) {
          return syncCellDisplayParagraphs(
            next,
            formatCellDisplayValue(n, fmt),
            table.hasHeaderRow && r === 0,
            table
          );
        }
      }
      return next;
    })
  );
  return recalculateAndNormalizeTable({ ...table, cells: nextCells });
}

// Brocha de formato (Format Painter)
export interface TableCellFormatSnapshot {
  stylePatch: Partial<TextRunStyle>;
  align: TextAlign;
  verticalAlign?: TableVerticalAlign;
  listStyle?: 'none' | 'bullet' | 'numbered';
  backgroundColor?: string;
  wrapText?: boolean;
  numberFormat?: TableNumberFormat;
  borders: {
    top?: TableBorderEdge;
    bottom?: TableBorderEdge;
    left?: TableBorderEdge;
    right?: TableBorderEdge;
  };
}

export function captureCellFormatSnapshot(
  tableInput: TableObject,
  coord: TableCellCoord
): TableCellFormatSnapshot | null {
  const table = normalizarTabla(tableInput);
  const cell = table.cells[coord.r]?.[coord.c];
  if (!cell) return null;
  const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && coord.r === 0);
  const firstRun = cell.paragraphs?.[0]?.runs?.[0];
  return {
    stylePatch: {
      fontFamily: firstRun?.fontFamily
        ? normalizeTextFontFamily(firstRun.fontFamily)
        : defaults.fontFamily,
      fontSize: sanitizeStoredFontSize(firstRun?.fontSize ?? defaults.fontSize, defaults.fontSize),
      bold: firstRun?.bold ?? defaults.bold,
      italic: firstRun?.italic ?? defaults.italic,
      underline: firstRun?.underline ?? defaults.underline,
      strikethrough: firstRun?.strikethrough ?? defaults.strikethrough,
      color: firstRun?.color || defaults.color,
    },
    align: cell.align || 'left',
    verticalAlign: cell.verticalAlign,
    listStyle: cell.listStyle,
    backgroundColor: cell.backgroundColor,
    wrapText: cell.wrapText,
    numberFormat: cell.numberFormat ? { ...cell.numberFormat } : undefined,
    borders: {
      top: table.hBorders?.[`${coord.r}:${coord.c}`],
      bottom: table.hBorders?.[`${coord.r + 1}:${coord.c}`],
      left: table.vBorders?.[`${coord.r}:${coord.c}`],
      right: table.vBorders?.[`${coord.r}:${coord.c + 1}`],
    },
  };
}

export function applyCellFormatSnapshot(
  tableInput: TableObject,
  coords: TableCellCoord[],
  snapshot: TableCellFormatSnapshot
): TableObject {
  let table = applyFormattingToTableCells(tableInput, coords, {
    stylePatch: snapshot.stylePatch,
    align: snapshot.align,
    verticalAlign: snapshot.verticalAlign ?? 'top',
    listStyle: snapshot.listStyle ?? 'none',
    backgroundColor: snapshot.backgroundColor ?? null,
  });
  if (snapshot.wrapText !== undefined) {
    table = setTableCellsWrapText(table, coords, snapshot.wrapText);
  }
  if (snapshot.numberFormat) {
    table = setTableCellsNumberFormat(table, coords, snapshot.numberFormat);
  }
  const nextH = { ...(table.hBorders || {}) };
  const nextV = { ...(table.vBorders || {}) };
  for (const { r, c } of coords) {
    if (snapshot.borders.top) nextH[`${r}:${c}`] = { ...snapshot.borders.top };
    if (snapshot.borders.bottom) nextH[`${r + 1}:${c}`] = { ...snapshot.borders.bottom };
    if (snapshot.borders.left) nextV[`${r}:${c}`] = { ...snapshot.borders.left };
    if (snapshot.borders.right) nextV[`${r}:${c + 1}`] = { ...snapshot.borders.right };
  }
  return recalculateAndNormalizeTable({
    ...table,
    ...(Object.keys(nextH).length > 0 ? { hBorders: nextH } : {}),
    ...(Object.keys(nextV).length > 0 ? { vBorders: nextV } : {}),
  });
}

// Portapapeles interno de rango de celdas (conserva fórmulas y las desplaza relativamente al pegar)
export interface TableRangeClipboardCell {
  content: string;
  formula?: string;
  paragraphs: RichTextParagraph[];
  align?: TextAlign;
  verticalAlign?: TableVerticalAlign;
  listStyle?: 'none' | 'bullet' | 'numbered';
  backgroundColor?: string;
  numberFormat?: TableNumberFormat;
  wrapText?: boolean;
}

export interface TableRangeClipboardData {
  sourceRow: number;
  sourceCol: number;
  rows: number;
  cols: number;
  cells: (TableRangeClipboardCell | null)[][];
  tsv: string;
}

export function copyTableCellsRange(
  tableInput: TableObject,
  coords: TableCellCoord[]
): TableRangeClipboardData | null {
  const table = normalizarTabla(tableInput);
  if (coords.length === 0) return null;
  let minR = Infinity;
  let maxR = -Infinity;
  let minC = Infinity;
  let maxC = -Infinity;
  const set = new Set<string>();
  for (const pt of coords) {
    if (pt.r < 0 || pt.r >= table.rows || pt.c < 0 || pt.c >= table.cols) continue;
    set.add(`${pt.r}:${pt.c}`);
    if (pt.r < minR) minR = pt.r;
    if (pt.r > maxR) maxR = pt.r;
    if (pt.c < minC) minC = pt.c;
    if (pt.c > maxC) maxC = pt.c;
  }
  if (!Number.isFinite(minR)) return null;
  const cells: (TableRangeClipboardCell | null)[][] = [];
  const tsvRows: string[] = [];
  for (let r = minR; r <= maxR; r++) {
    const rowArr: (TableRangeClipboardCell | null)[] = [];
    const tsvCols: string[] = [];
    for (let c = minC; c <= maxC; c++) {
      if (!set.has(`${r}:${c}`)) {
        rowArr.push(null);
        tsvCols.push('');
        continue;
      }
      const cell = table.cells[r][c];
      rowArr.push({
        content: cell.content,
        formula: cell.formula,
        paragraphs: JSON.parse(JSON.stringify(cell.paragraphs)),
        align: cell.align,
        verticalAlign: cell.verticalAlign,
        listStyle: cell.listStyle,
        backgroundColor: cell.backgroundColor,
        numberFormat: cell.numberFormat ? { ...cell.numberFormat } : undefined,
        wrapText: cell.wrapText,
      });
      tsvCols.push(cell.formula || cell.content);
    }
    cells.push(rowArr);
    tsvRows.push(tsvCols.join('\t'));
  }
  return {
    sourceRow: minR,
    sourceCol: minC,
    rows: maxR - minR + 1,
    cols: maxC - minC + 1,
    cells,
    tsv: tsvRows.join('\n'),
  };
}

export function pasteTableRangeClipboard(
  tableInput: TableObject,
  targetR: number,
  targetC: number,
  clip: TableRangeClipboardData
): { table: TableObject; pastedCoords: TableCellCoord[] } {
  let table = normalizarTabla(tableInput);
  const safeR = Math.max(0, Math.min(TABLE_MAX_ROWS - 1, targetR));
  const safeC = Math.max(0, Math.min(TABLE_MAX_COLS - 1, targetC));
  const neededRows = Math.min(TABLE_MAX_ROWS, safeR + clip.rows);
  const neededCols = Math.min(TABLE_MAX_COLS, safeC + clip.cols);
  while (table.rows < neededRows) table = addTableRow(table);
  while (table.cols < neededCols) table = addTableCol(table);

  const dRow = safeR - clip.sourceRow;
  const dCol = safeC - clip.sourceCol;
  const nextCells = table.cells.map((row) => row.map((cell) => ({ ...cell })));
  const pastedCoords: TableCellCoord[] = [];

  for (let mr = 0; mr < clip.rows; mr++) {
    const tr = safeR + mr;
    if (tr >= table.rows) break;
    for (let mc = 0; mc < clip.cols; mc++) {
      const tc = safeC + mc;
      if (tc >= table.cols) break;
      const src = clip.cells[mr]?.[mc];
      if (!src) continue;
      const targetCell = nextCells[tr][tc];
      const nextFormula = src.formula
        ? shiftFormulaReferences(src.formula, dRow, dCol)
        : undefined;
      nextCells[tr][tc] = {
        ...targetCell,
        content: src.content,
        paragraphs: JSON.parse(JSON.stringify(src.paragraphs)),
        align: src.align || targetCell.align,
        ...(src.verticalAlign ? { verticalAlign: src.verticalAlign } : {}),
        ...(src.listStyle ? { listStyle: src.listStyle } : {}),
        ...(src.backgroundColor ? { backgroundColor: src.backgroundColor } : {}),
        ...(src.numberFormat ? { numberFormat: { ...src.numberFormat } } : {}),
        ...(src.wrapText !== undefined ? { wrapText: src.wrapText } : {}),
        ...(nextFormula ? { formula: nextFormula } : {}),
      };
      if (!nextFormula) {
        delete nextCells[tr][tc].formula;
        delete nextCells[tr][tc].evalError;
        delete nextCells[tr][tc].evalErrorTooltip;
      }
      pastedCoords.push({ r: tr, c: tc });
    }
  }

  return {
    table: recalculateAndNormalizeTable({ ...table, cells: nextCells }),
    pastedCoords,
  };
}

// Duplica un rango seleccionado justo debajo (o a la derecha si está al borde) desplazando fórmulas
export function duplicateTableRange(
  tableInput: TableObject,
  coords: TableCellCoord[]
): { table: TableObject; newCoords: TableCellCoord[] } {
  const clip = copyTableCellsRange(tableInput, coords);
  if (!clip) return { table: normalizarTabla(tableInput), newCoords: coords };
  const targetR = Math.min(TABLE_MAX_ROWS - clip.rows, clip.sourceRow + clip.rows);
  const res = pasteTableRangeClipboard(tableInput, targetR, clip.sourceCol, clip);
  return { table: res.table, newCoords: res.pastedCoords };
}

// Controlador de relleno inteligente (series numéricas, días/meses, prefijos y fórmulas)
export function applyTableAutofill(
  tableInput: TableObject,
  sourceRange: TableCellRangeRef,
  targetRange: TableCellRangeRef
): { table: TableObject; filledCoords: TableCellCoord[] } {
  const table = normalizarTabla(tableInput);
  const nextCells = table.cells.map((row) => row.map((cell) => ({ ...cell })));
  const filledCoords: TableCellCoord[] = [];

  const fillDown = targetRange.r2 > sourceRange.r2;
  const fillUp = targetRange.r1 < sourceRange.r1;
  const fillRight = !fillDown && !fillUp && targetRange.c2 > sourceRange.c2;
  const fillLeft = !fillDown && !fillUp && !fillRight && targetRange.c1 < sourceRange.c1;

  const copyCellStyleTo = (src: TableCellData, dst: TableCellData, r: number, raw: string, isF: boolean): TableCellData => {
    const out: TableCellData = syncCellDisplayParagraphs(
      {
        ...dst,
        align: src.align,
        verticalAlign: src.verticalAlign,
        listStyle: src.listStyle,
        backgroundColor: src.backgroundColor,
        numberFormat: src.numberFormat ? { ...src.numberFormat } : undefined,
        wrapText: src.wrapText,
      },
      raw,
      table.hasHeaderRow && r === 0,
      table
    );
    if (isF) {
      out.formula = raw;
    } else {
      delete out.formula;
      delete out.evalError;
      delete out.evalErrorTooltip;
    }
    return out;
  };

  if (fillDown || fillUp) {
    for (let c = sourceRange.c1; c <= sourceRange.c2; c++) {
      const entries: { raw: string; isFormula: boolean; row: number; col: number; src: TableCellData }[] = [];
      for (let r = sourceRange.r1; r <= sourceRange.r2; r++) {
        const cell = table.cells[r][c];
        entries.push({
          raw: cell.formula || cell.content,
          isFormula: Boolean(cell.formula),
          row: r,
          col: c,
          src: cell,
        });
      }
      if (fillDown) {
        let step = 1;
        for (let r = sourceRange.r2 + 1; r <= targetRange.r2; r++, step++) {
          const gen = generateAutofillStep(entries, step, r, c);
          const srcRef = entries[(step - 1) % entries.length].src;
          nextCells[r][c] = copyCellStyleTo(srcRef, nextCells[r][c], r, gen.value, gen.isFormula);
          filledCoords.push({ r, c });
        }
      } else {
        const revEntries = [...entries].reverse();
        let step = 1;
        for (let r = sourceRange.r1 - 1; r >= targetRange.r1; r--, step++) {
          const gen = generateAutofillStep(revEntries, step, r, c);
          const srcRef = revEntries[(step - 1) % revEntries.length].src;
          nextCells[r][c] = copyCellStyleTo(srcRef, nextCells[r][c], r, gen.value, gen.isFormula);
          filledCoords.push({ r, c });
        }
      }
    }
  } else if (fillRight || fillLeft) {
    for (let r = sourceRange.r1; r <= sourceRange.r2; r++) {
      const entries: { raw: string; isFormula: boolean; row: number; col: number; src: TableCellData }[] = [];
      for (let c = sourceRange.c1; c <= sourceRange.c2; c++) {
        const cell = table.cells[r][c];
        entries.push({
          raw: cell.formula || cell.content,
          isFormula: Boolean(cell.formula),
          row: r,
          col: c,
          src: cell,
        });
      }
      if (fillRight) {
        let step = 1;
        for (let c = sourceRange.c2 + 1; c <= targetRange.c2; c++, step++) {
          const gen = generateAutofillStep(entries, step, r, c);
          const srcRef = entries[(step - 1) % entries.length].src;
          nextCells[r][c] = copyCellStyleTo(srcRef, nextCells[r][c], r, gen.value, gen.isFormula);
          filledCoords.push({ r, c });
        }
      } else {
        const revEntries = [...entries].reverse();
        let step = 1;
        for (let c = sourceRange.c1 - 1; c >= targetRange.c1; c--, step++) {
          const gen = generateAutofillStep(revEntries, step, r, c);
          const srcRef = revEntries[(step - 1) % revEntries.length].src;
          nextCells[r][c] = copyCellStyleTo(srcRef, nextCells[r][c], r, gen.value, gen.isFormula);
          filledCoords.push({ r, c });
        }
      }
    }
  }

  for (let r = targetRange.r1; r <= targetRange.r2; r++) {
    for (let c = targetRange.c1; c <= targetRange.c2; c++) {
      if (
        r >= sourceRange.r1 &&
        r <= sourceRange.r2 &&
        c >= sourceRange.c1 &&
        c <= sourceRange.c2
      ) {
        filledCoords.push({ r, c });
      }
    }
  }

  return {
    table: recalculateAndNormalizeTable({ ...table, cells: nextCells }),
    filledCoords,
  };
}

// Buscar y reemplazar dentro de la tabla activa
export function findInTable(
  tableInput: TableObject,
  query: string,
  matchCase = false
): TableCellCoord[] {
  const table = normalizarTabla(tableInput);
  if (!query) return [];
  const needle = matchCase ? query : query.toLowerCase();
  const matches: TableCellCoord[] = [];
  for (let r = 0; r < table.rows; r++) {
    for (let c = 0; c < table.cols; c++) {
      const cell = table.cells[r][c];
      if (cell.mergedInto) continue;
      const hay = cell.formula || cell.content || '';
      const normHay = matchCase ? hay : hay.toLowerCase();
      if (normHay.includes(needle)) {
        matches.push({ r, c });
      }
    }
  }
  return matches;
}

export function replaceInTable(
  tableInput: TableObject,
  query: string,
  replacement: string,
  opts?: { matchCase?: boolean; targetCoord?: TableCellCoord }
): { table: TableObject; count: number } {
  const table = normalizarTabla(tableInput);
  if (!query) return { table, count: 0 };
  const matchCase = Boolean(opts?.matchCase);
  const escapeReg = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escapeReg(query), matchCase ? 'g' : 'gi');
  let count = 0;

  const nextCells = table.cells.map((row, r) =>
    row.map((cell, c) => {
      if (opts?.targetCoord && (opts.targetCoord.r !== r || opts.targetCoord.c !== c)) {
        return cell;
      }
      if (cell.mergedInto) return cell;
      const hay = cell.formula || cell.content || '';
      if (!re.test(hay)) return cell;
      re.lastIndex = 0;
      const replaced = hay.replace(re, () => {
        count++;
        return replacement;
      });
      if (isFormulaString(replaced)) {
        return { ...cell, formula: replaced.trim() };
      }
      const clean = syncCellDisplayParagraphs(cell, replaced, table.hasHeaderRow && r === 0, table);
      delete clean.formula;
      delete clean.evalError;
      delete clean.evalErrorTooltip;
      return clean;
    })
  );

  return {
    table: count > 0 ? recalculateAndNormalizeTable({ ...table, cells: nextCells }) : table,
    count,
  };
}

// Ordenación por columna (numérica inteligente o alfabética) respetando fila de encabezado y actualizando fórmulas
export function sortTableByColumn(
  tableInput: TableObject,
  colIdx: number,
  direction: 'asc' | 'desc'
): TableObject {
  const table = normalizarTabla(tableInput);
  if (colIdx < 0 || colIdx >= table.cols || table.rows <= 1) return table;
  const startRow = table.hasHeaderRow && table.rows > 1 ? 1 : 0;
  const dataIndices = Array.from(
    { length: table.rows - startRow },
    (_, i) => startRow + i
  );
  dataIndices.sort((ra, rb) => {
    const va = table.cells[ra][colIdx]?.content?.trim() ?? '';
    const vb = table.cells[rb][colIdx]?.content?.trim() ?? '';
    if (!va && !vb) return 0;
    if (!va) return 1;
    if (!vb) return -1;
    const na = parseNumericFromText(va);
    const nb = parseNumericFromText(vb);
    let cmp = 0;
    if (na !== null && nb !== null) {
      cmp = na - nb;
    } else {
      cmp = va.localeCompare(vb, 'es', { numeric: true, sensitivity: 'base' });
    }
    return direction === 'asc' ? cmp : -cmp;
  });

  const order = [
    ...Array.from({ length: startRow }, (_, i) => i),
    ...dataIndices,
  ];
  const oldToNew = new Map<number, number>();
  order.forEach((oldR, newR) => oldToNew.set(oldR, newR));

  const nextCells = order.map((oldR) =>
    table.cells[oldR].map((cell) => {
      const copy: TableCellData = { ...cell };
      if (copy.formula) {
        copy.formula = remapFormulaIndices(
          copy.formula,
          (r) => oldToNew.get(r) ?? null,
          (c) => c
        );
      }
      return copy;
    })
  );
  const nextRowHeights = order.map((oldR) => table.rowHeights[oldR]);
  return recalculateAndNormalizeTable(
    recomputeTableOuterSize({
      ...table,
      cells: nextCells,
      rowHeights: nextRowHeights,
    })
  );
}

// Evaluación de filtros activos por fila (no destructivo)
export function doesRowMatchTableFilters(table: TableObject, rIdx: number): boolean {
  if (table.hasHeaderRow && rIdx === 0) return true;
  if (!table.filters || table.filters.length === 0) return true;
  for (const rule of table.filters) {
    const cellText = (table.cells[rIdx]?.[rule.col]?.content ?? '').trim();
    const ruleVal = rule.value.trim();
    const cellNum = parseNumericFromText(cellText);
    const ruleNum = parseNumericFromText(ruleVal);

    switch (rule.operator) {
      case 'non_empty':
        if (!cellText) return false;
        break;
      case 'empty':
        if (cellText !== '') return false;
        break;
      case 'contains':
        if (!cellText.toLowerCase().includes(ruleVal.toLowerCase())) return false;
        break;
      case 'equals':
        if (cellNum !== null && ruleNum !== null) {
          if (Math.abs(cellNum - ruleNum) > 1e-9) return false;
        } else if (cellText.toLowerCase() !== ruleVal.toLowerCase()) {
          return false;
        }
        break;
      case 'not_equals':
        if (cellNum !== null && ruleNum !== null) {
          if (Math.abs(cellNum - ruleNum) <= 1e-9) return false;
        } else if (cellText.toLowerCase() === ruleVal.toLowerCase()) {
          return false;
        }
        break;
      case 'gt':
        if (cellNum === null || ruleNum === null || !(cellNum > ruleNum)) return false;
        break;
      case 'gte':
        if (cellNum === null || ruleNum === null || !(cellNum >= ruleNum)) return false;
        break;
      case 'lt':
        if (cellNum === null || ruleNum === null || !(cellNum < ruleNum)) return false;
        break;
      case 'lte':
        if (cellNum === null || ruleNum === null || !(cellNum <= ruleNum)) return false;
        break;
    }
  }
  return true;
}

// Evaluación de reglas de formato condicional sobre una celda concreta
export function evaluateCellConditionalStyle(
  table: TableObject,
  r: number,
  c: number
): { backgroundColor?: string; textColor?: string; bold?: boolean } | null {
  if (!table.conditionalRules || table.conditionalRules.length === 0) return null;
  const cell = table.cells[r]?.[c];
  if (!cell || cell.evalError) return null;
  const text = (cell.content ?? '').trim();
  const num = parseNumericFromText(text);
  let matched: { backgroundColor?: string; textColor?: string; bold?: boolean } | null = null;

  for (const rule of table.conditionalRules) {
    if (
      r < rule.range.r1 ||
      r > rule.range.r2 ||
      c < rule.range.c1 ||
      c > rule.range.c2
    ) {
      continue;
    }
    const v1 = rule.value1.trim();
    const v2 = (rule.value2 ?? '').trim();
    const n1 = parseNumericFromText(v1);
    const n2 = parseNumericFromText(v2);
    let ok = false;

    switch (rule.operator) {
      case 'gt':
        ok = num !== null && n1 !== null && num > n1;
        break;
      case 'gte':
        ok = num !== null && n1 !== null && num >= n1;
        break;
      case 'lt':
        ok = num !== null && n1 !== null && num < n1;
        break;
      case 'lte':
        ok = num !== null && n1 !== null && num <= n1;
        break;
      case 'between':
        if (num !== null && n1 !== null && n2 !== null) {
          const lo = Math.min(n1, n2);
          const hi = Math.max(n1, n2);
          ok = num >= lo && num <= hi;
        }
        break;
      case 'eq':
        ok =
          num !== null && n1 !== null
            ? Math.abs(num - n1) <= 1e-9
            : text.toLowerCase() === v1.toLowerCase();
        break;
      case 'neq':
        ok =
          num !== null && n1 !== null
            ? Math.abs(num - n1) > 1e-9
            : text.toLowerCase() !== v1.toLowerCase();
        break;
      case 'contains':
        ok = v1 !== '' && text.toLowerCase().includes(v1.toLowerCase());
        break;
    }
    if (ok) {
      matched = {
        ...(rule.backgroundColor ? { backgroundColor: rule.backgroundColor } : {}),
        ...(rule.textColor ? { textColor: rule.textColor } : {}),
        ...(rule.bold ? { bold: true } : {}),
      };
    }
  }
  return matched;
}

// Preajustes visuales profesionales de tabla
export function applyTablePreset(
  tableInput: TableObject,
  preset: TablePresetId
): TableObject {
  const table = normalizarTabla(tableInput);
  const allCoords: TableCellCoord[] = [];
  for (let r = 0; r < table.rows; r++) {
    for (let c = 0; c < table.cols; c++) {
      allCoords.push({ r, c });
    }
  }

  if (preset === 'default') {
    const clean = {
      ...table,
      preset,
      hasHeaderRow: true,
      showGridlines: true,
      headerFillColor: undefined,
      borderColor: undefined,
      cells: table.cells.map((row) =>
        row.map((cell) => {
          const c = { ...cell };
          delete c.backgroundColor;
          return c;
        })
      ),
    };
    delete clean.hBorders;
    delete clean.vBorders;
    return recalculateAndNormalizeTable(clean);
  }

  if (preset === 'header-accent') {
    const nextH: Record<string, TableBorderEdge> = {};
    const nextV: Record<string, TableBorderEdge> = {};
    for (let c = 0; c < table.cols; c++) {
      nextH[`0:${c}`] = { style: 'solid', width: 2, color: '#1d4ed8' };
      nextH[`1:${c}`] = { style: 'solid', width: 2, color: '#1d4ed8' };
      nextH[`${table.rows}:${c}`] = { style: 'solid', width: 2, color: '#1d4ed8' };
    }
    for (let r = 0; r < table.rows; r++) {
      nextV[`${r}:0`] = { style: 'solid', width: 2, color: '#1d4ed8' };
      nextV[`${r}:${table.cols}`] = { style: 'solid', width: 2, color: '#1d4ed8' };
    }
    return recalculateAndNormalizeTable({
      ...table,
      preset,
      hasHeaderRow: true,
      showGridlines: true,
      headerFillColor: 'rgba(37, 99, 235, 0.18)',
      hBorders: nextH,
      vBorders: nextV,
    });
  }

  if (preset === 'banded') {
    const nextH: Record<string, TableBorderEdge> = {};
    const nextV: Record<string, TableBorderEdge> = {};
    for (let r = 0; r <= table.rows; r++) {
      for (let c = 0; c < table.cols; c++) {
        nextH[`${r}:${c}`] = {
          style: 'solid',
          width: r === 0 || r === 1 || r === table.rows ? 2 : 1,
          color: '#64748b',
        };
      }
    }
    for (let r = 0; r < table.rows; r++) {
      for (let c = 0; c <= table.cols; c++) {
        nextV[`${r}:${c}`] =
          c === 0 || c === table.cols
            ? { style: 'solid', width: 1, color: '#64748b' }
            : { style: 'none' };
      }
    }
    const nextCells = table.cells.map((row, r) =>
      row.map((cell) => {
        const copy = { ...cell };
        if (r === 0) {
          delete copy.backgroundColor;
        } else if (r % 2 === 0) {
          copy.backgroundColor = 'rgba(148, 163, 184, 0.14)';
        } else {
          delete copy.backgroundColor;
        }
        return copy;
      })
    );
    return recalculateAndNormalizeTable({
      ...table,
      preset,
      hasHeaderRow: true,
      showGridlines: true,
      headerFillColor: 'rgba(15, 23, 42, 0.14)',
      hBorders: nextH,
      vBorders: nextV,
      cells: nextCells,
    });
  }

  // 'minimal-tech'
  const nextH: Record<string, TableBorderEdge> = {};
  const nextV: Record<string, TableBorderEdge> = {};
  for (let r = 0; r <= table.rows; r++) {
    for (let c = 0; c < table.cols; c++) {
      nextH[`${r}:${c}`] =
        r === 0 || r === 1 || r === table.rows
          ? { style: 'solid', width: 1, color: '#475569' }
          : { style: 'dashed', width: 1, color: '#94a3b8' };
    }
  }
  for (let r = 0; r < table.rows; r++) {
    for (let c = 0; c <= table.cols; c++) {
      nextV[`${r}:${c}`] = { style: 'none' };
    }
  }
  return recalculateAndNormalizeTable({
    ...table,
    preset,
    hasHeaderRow: true,
    showGridlines: false,
    headerFillColor: 'transparent',
    hBorders: nextH,
    vBorders: nextV,
  });
}

// Helpers de metadatos, inmovilización de paneles, configuración de impresión PDF y duplicación de tabla completa
export function renameTable(tableInput: TableObject, name: string): TableObject {
  const clean = name.trim();
  const next = { ...normalizarTabla(tableInput) };
  if (clean) next.name = clean.slice(0, 64);
  else delete next.name;
  return next;
}

export function setTableShowGridlines(tableInput: TableObject, show: boolean): TableObject {
  return {
    ...normalizarTabla(tableInput),
    showGridlines: show,
  };
}

export function setTableFrozenPanes(
  tableInput: TableObject,
  frozenRows: number,
  frozenCols: number
): TableObject {
  const table = normalizarTabla(tableInput);
  const safeR = Math.max(0, Math.min(table.rows - 1, Math.round(frozenRows)));
  const safeC = Math.max(0, Math.min(table.cols - 1, Math.round(frozenCols)));
  const next: TableObject = { ...table };
  if (safeR > 0) next.frozenRows = safeR;
  else delete next.frozenRows;
  if (safeC > 0) next.frozenCols = safeC;
  else delete next.frozenCols;
  return next;
}

export function updateTablePrintConfig(
  tableInput: TableObject,
  patch: Partial<TablePrintConfig>
): TableObject {
  const table = normalizarTabla(tableInput);
  const prev: TablePrintConfig = table.printConfig || {
    orientation: 'portrait',
    marginMm: 12,
    printArea: 'all',
    scalingMode: 'fit-width',
  };
  return {
    ...table,
    printConfig: {
      ...prev,
      ...patch,
      marginMm: Math.max(0, Math.min(40, Math.round(patch.marginMm ?? prev.marginMm))),
    },
  };
}

export function duplicateWholeTable(
  tableInput: TableObject,
  zIndex: number,
  offsetX = 36,
  offsetY = 36
): TableObject {
  const src = JSON.parse(JSON.stringify(normalizarTabla(tableInput))) as TableObject;
  return normalizarTabla({
    ...src,
    id: uid('tbl'),
    x: Math.round(src.x + offsetX),
    y: Math.round(src.y + offsetY),
    zIndex,
    name: src.name ? `${src.name} (copia)` : undefined,
    cells: src.cells.map((row) =>
      row.map((cell) => ({
        ...cell,
        id: uid('cel'),
      }))
    ),
  });
}


