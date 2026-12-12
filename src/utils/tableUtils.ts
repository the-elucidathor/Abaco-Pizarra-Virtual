import type {
  ParagraphListStyle,
  RichTextParagraph,
  SpellcheckLanguage,
  TableBorderEdge,
  TableBorderLineStyle,
  TableBorderPresetId,
  TableCellData,
  TableObject,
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

// Límites y dimensiones base para tablas editables en coordenadas del mundo
export const TABLE_MAX_ROWS = 30;
export const TABLE_MAX_COLS = 15;
export const TABLE_MIN_COL_WIDTH = 56;
export const TABLE_MIN_ROW_HEIGHT = 34;
// V1.11.8-16: Mínimos compactos para compatibilidad retroactiva de tablas ya compactadas
export const TABLE_COMPACT_MIN_COL_WIDTH = 8;
export const TABLE_COMPACT_MIN_ROW_HEIGHT = 8;
export const TABLE_COMPACT_MIN_OUTER_SIZE = 40;
// V1.11.10-9: Mínimos seguros al redimensionar tablas sin NaN ni colapso de texto
export const TABLE_RESIZE_MIN_COL_WIDTH = 24;
export const TABLE_RESIZE_MIN_ROW_HEIGHT = 18;
// V1.11.10-5: Estilo tipográfico por defecto en tablas nuevas y celdas sin fuente explícita
export const TABLE_DEFAULT_FONT_SIZE = 12;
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

  return {
    id: typeof rec.id === 'string' && rec.id.trim() ? rec.id : fallbackId || uid('cel'),
    content,
    paragraphs,
    align: normalizeTextAlign(paragraphs[0]?.align, align),
    ...(verticalAlign ? { verticalAlign } : {}),
    ...(listStyle ? { listStyle } : {}),
    ...(backgroundColor ? { backgroundColor } : {}),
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

  const totalWidth = colWidths.reduce((sum, w) => sum + w, 0);
  const totalHeight = rowHeights.reduce((sum, h) => sum + h, 0);

  return {
    id:
      typeof raw.id === 'string' && raw.id.trim() ? raw.id : uid('tbl'),
    type: 'table',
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
  // V1.11.10-5: Tablas nuevas usan Times New Roman 12 por defecto salvo indicación explícita
  const fontSize = clampTextFontSize(opts.fontSize ?? TABLE_DEFAULT_FONT_SIZE);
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

// Inserta una fila vacía en la posición indicada (por defecto al final)
export function addTableRow(tableInput: TableObject, atIndex?: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.rows >= TABLE_MAX_ROWS) return table;
  const insertIdx =
    typeof atIndex === 'number' && Number.isFinite(atIndex)
      ? Math.max(0, Math.min(table.rows, Math.round(atIndex)))
      : table.rows;
  const defaults = getTableDefaultRunStyle(
    table,
    table.hasHeaderRow && insertIdx === 0
  );
  const newRow: TableCellData[] = Array.from({ length: table.cols }, () => ({
    id: uid('cel'),
    content: '',
    paragraphs: createParagraphsFromPlainText('', defaults, 'left'),
    align: 'left',
  }));
  const cells = [
    ...table.cells.slice(0, insertIdx),
    newRow,
    ...table.cells.slice(insertIdx),
  ];
  const rowHeights = [
    ...table.rowHeights.slice(0, insertIdx),
    TABLE_DEFAULT_ROW_HEIGHT,
    ...table.rowHeights.slice(insertIdx),
  ];
  const hBorders = remapBordersOnRowInsert(table.hBorders, insertIdx);
  const vBorders = remapBordersOnRowInsert(table.vBorders, insertIdx);
  return recomputeTableOuterSize({
    ...table,
    rows: cells.length,
    cells,
    rowHeights,
    hBorders,
    vBorders,
  });
}

// Elimina la fila indicada (siempre conserva al menos 1 fila)
export function removeTableRow(tableInput: TableObject, rowIndex: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.rows <= 1) return table;
  const idx = Math.max(0, Math.min(table.rows - 1, Math.round(rowIndex)));
  const cells = table.cells.filter((_, r) => r !== idx);
  const rowHeights = table.rowHeights.filter((_, r) => r !== idx);
  const hBorders = remapBordersOnRowDelete(table.hBorders, idx, true);
  const vBorders = remapBordersOnRowDelete(table.vBorders, idx, false);
  return recomputeTableOuterSize({
    ...table,
    rows: cells.length,
    cells,
    rowHeights,
    hBorders,
    vBorders,
  });
}

// Inserta una columna vacía en la posición indicada (por defecto al final)
export function addTableCol(tableInput: TableObject, atIndex?: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.cols >= TABLE_MAX_COLS) return table;
  const insertIdx =
    typeof atIndex === 'number' && Number.isFinite(atIndex)
      ? Math.max(0, Math.min(table.cols, Math.round(atIndex)))
      : table.cols;
  const cells = table.cells.map((row, r) => {
    const defaults = getTableDefaultRunStyle(table, table.hasHeaderRow && r === 0);
    const newCell: TableCellData = {
      id: uid('cel'),
      content: '',
      paragraphs: createParagraphsFromPlainText('', defaults, 'left'),
      align: 'left',
    };
    return [...row.slice(0, insertIdx), newCell, ...row.slice(insertIdx)];
  });
  const colWidths = [
    ...table.colWidths.slice(0, insertIdx),
    TABLE_DEFAULT_COL_WIDTH,
    ...table.colWidths.slice(insertIdx),
  ];
  const hBorders = remapBordersOnColInsert(table.hBorders, insertIdx);
  const vBorders = remapBordersOnColInsert(table.vBorders, insertIdx);
  return recomputeTableOuterSize({
    ...table,
    cols: colWidths.length,
    cells,
    colWidths,
    hBorders,
    vBorders,
  });
}

// Elimina la columna indicada (siempre conserva al menos 1 columna)
export function removeTableCol(tableInput: TableObject, colIndex: number): TableObject {
  const table = normalizarTabla(tableInput);
  if (table.cols <= 1) return table;
  const idx = Math.max(0, Math.min(table.cols - 1, Math.round(colIndex)));
  const cells = table.cells.map((row) => row.filter((_, c) => c !== idx));
  const colWidths = table.colWidths.filter((_, c) => c !== idx);
  const hBorders = remapBordersOnColDelete(table.hBorders, idx, false);
  const vBorders = remapBordersOnColDelete(table.vBorders, idx, true);
  return recomputeTableOuterSize({
    ...table,
    cols: colWidths.length,
    cells,
    colWidths,
    hBorders,
    vBorders,
  });
}

// V1.11.10-5 / V1.11.10-7: Actualiza párrafos y opcionalmente estilo de lista de una celda manteniendo sincronizado texto plano y alineación
export function updateTableCellParagraphs(
  tableInput: TableObject,
  r: number,
  c: number,
  paragraphs: RichTextParagraph[],
  cellDefaults?: ResolvedTextRunStyle,
  listStyle?: 'none' | 'bullet' | 'numbered'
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
          if (resolvedListStyle) {
            updated.listStyle = resolvedListStyle;
          } else {
            delete updated.listStyle;
          }
          return updated;
        })
  );
  return {
    ...table,
    cells: nextCells,
  };
}

// Vacía el contenido de las celdas especificadas en una sola operación atómica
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
      return {
        ...cell,
        content: '',
        paragraphs: createParagraphsFromPlainText('', defaults, align),
      };
    })
  );
  return {
    ...table,
    cells: nextCells,
  };
}

// V1.11.10-5 / V1.11.10-8: Resumen agregado de formato sobre 1 o varias celdas seleccionadas ('mixed' si difieren)
export interface TableCellsBatchSummary {
  fontFamily: TextFontFamily | 'mixed';
  fontSize: number | 'mixed';
  bold: boolean | 'mixed';
  italic: boolean | 'mixed';
  underline: boolean | 'mixed';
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
    style?: 'solid' | 'dashed' | 'dotted';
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

  const baseStyle: 'solid' | 'dashed' | 'dotted' = opts?.style ?? 'solid';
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
  const fontSize = clampTextFontSize(opts.fontSize ?? TABLE_DEFAULT_FONT_SIZE);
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

  return { table: nextTable, matrix };
}
