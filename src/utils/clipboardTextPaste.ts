import type {
  Board,
  ParagraphListStyle,
  Point2D,
  RichTextParagraph,
  SpellcheckLanguage,
  TextFontFamily,
  TextObject,
} from '../types/whiteboard';
import {
  computePageFrameGeometry,
  findClosestSheetIndexForWorldY,
  getSheetY,
  isFixedSizeBoard,
  normalizarAjustesHoja,
  normalizarHojas,
} from './boardSizes';
import {
  createParagraphsFromPlainText,
  normalizeListStyle,
  syncTextObjectFromParagraphs,
} from './richText';
import { getTextFontCss } from './textFonts';

export interface ClipboardParagraphDraft {
  text: string;
  listStyle: ParagraphListStyle;
}

export interface CleanedClipboardTextResult {
  plainText: string;
  paragraphs: ClipboardParagraphDraft[];
  hasContent: boolean;
}

const DEFAULT_MAX_PASTE_WIDTH = 520;
const MIN_SHORT_PASTE_WIDTH = 216;
const EDITOR_HORIZONTAL_CHROME_PX = 22;
const EDITOR_VERTICAL_CHROME_PX = 18;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  nbsp: ' ',
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  ndash: '–',
  mdash: '—',
  times: '×',
  middot: '·',
  divide: '÷',
  plusmn: '±',
  deg: '°',
  le: '≤',
  ge: '≥',
  ne: '≠',
  asymp: '≈',
  infin: '∞',
  radic: '√',
  sum: '∑',
  int: '∫',
  Delta: 'Δ',
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  sigma: 'σ',
  phi: 'φ',
  omega: 'ω',
  Omega: 'Ω',
  Oslash: 'Ø',
  oslash: 'ø',
  sup2: '²',
  sup3: '³',
};

function decodeHtmlEntitiesFallback(input: string): string {
  return input.replace(/&([a-zA-Z]+|#\d+|#x[\da-fA-F]+);/g, (full, entity: string) => {
    if (entity in NAMED_HTML_ENTITIES) return NAMED_HTML_ENTITIES[entity];
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const cp = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
    }
    if (entity.startsWith('#')) {
      const cp = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 ? String.fromCodePoint(cp) : full;
    }
    return full;
  });
}

/**
 * Normaliza texto plano preservando acentos, ñ, saltos de línea y todos los símbolos técnicos/matemáticos.
 */
export function normalizePlainClipboardString(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const unifiedNewlines = raw.replace(/\r\n?/g, '\n');
  // Elimina caracteres de control invisibles sin afectar \n, \t ni símbolos Unicode matemáticos/técnicos
  // eslint-disable-next-line no-control-regex
  const cleanedChars = unifiedNewlines
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\t+/g, '  ');

  const lines = cleanedChars.split('\n').map((line) => line.replace(/[ \f\v]+$/g, ''));

  // Recorta líneas vacías sobrantes al inicio/fin y colapsa más de 2 saltos consecutivos
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();

  const collapsed: string[] = [];
  let consecutiveEmpty = 0;
  for (const line of lines) {
    if (line.trim() === '') {
      consecutiveEmpty += 1;
      if (consecutiveEmpty <= 1) collapsed.push('');
    } else {
      consecutiveEmpty = 0;
      collapsed.push(line);
    }
  }
  return collapsed.join('\n');
}

function extractParagraphsFromHtmlDom(rawHtml: string): ClipboardParagraphDraft[] | null {
  if (typeof DOMParser === 'undefined') return null;
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    const body = doc.body;
    if (!body) return null;

    // Eliminar estilos, scripts y metadatos incrustados (Word/Chrome/PDF)
    body.querySelectorAll('style, script, meta, link, title, head, noscript').forEach((el) => {
      el.remove();
    });

    const drafts: ClipboardParagraphDraft[] = [];
    let currentBuf = '';

    const flushBuffer = (listStyle: ParagraphListStyle = 'none') => {
      const normalized = normalizePlainClipboardString(currentBuf);
      currentBuf = '';
      if (!normalized) return;
      for (const subLine of normalized.split('\n')) {
        if (subLine.trim().length > 0 || listStyle === 'none') {
          drafts.push({ text: subLine, listStyle });
        }
      }
    };

    const BLOCK_TAGS = new Set([
      'P',
      'DIV',
      'H1',
      'H2',
      'H3',
      'H4',
      'H5',
      'H6',
      'BLOCKQUOTE',
      'PRE',
      'SECTION',
      'ARTICLE',
      'HEADER',
      'FOOTER',
      'TR',
    ]);

    const walkInlineOnly = (node: Node): string => {
      if (node.nodeType === 3) {
        return node.textContent || '';
      }
      if (node.nodeType !== 1) return '';
      const el = node as Element;
      const tag = el.tagName.toUpperCase();
      if (tag === 'BR') return '\n';
      if (tag === 'STYLE' || tag === 'SCRIPT') return '';
      let acc = '';
      el.childNodes.forEach((child) => {
        acc += walkInlineOnly(child);
      });
      return acc;
    };

    const walk = (node: Node, activeListStyle: ParagraphListStyle) => {
      if (node.nodeType === 3) {
        currentBuf += node.textContent || '';
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as Element;
      const tag = el.tagName.toUpperCase();

      if (tag === 'BR') {
        currentBuf += '\n';
        return;
      }
      if (tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NOSCRIPT') {
        return;
      }
      if (tag === 'UL' || tag === 'OL') {
        flushBuffer(activeListStyle);
        const listKind: ParagraphListStyle = tag === 'OL' ? 'numbered' : 'bullet';
        el.childNodes.forEach((child) => {
          walk(child, listKind);
        });
        return;
      }
      if (tag === 'LI') {
        flushBuffer('none');
        const liText = normalizePlainClipboardString(walkInlineOnly(el)).replace(/\n+/g, ' ').trim();
        if (liText.length > 0) {
          drafts.push({
            text: liText,
            listStyle: activeListStyle === 'none' ? 'bullet' : activeListStyle,
          });
        }
        return;
      }
      if (tag === 'TD' || tag === 'TH') {
        el.childNodes.forEach((child) => walk(child, activeListStyle));
        currentBuf += '  ';
        return;
      }
      if (BLOCK_TAGS.has(tag)) {
        const hasChildBlocks = Array.from(el.children).some((c) => {
          const ct = c.tagName.toUpperCase();
          return BLOCK_TAGS.has(ct) || ct === 'UL' || ct === 'OL' || ct === 'LI';
        });
        if (!hasChildBlocks) {
          flushBuffer(activeListStyle);
          el.childNodes.forEach((child) => {
            walk(child, activeListStyle);
          });
          flushBuffer(activeListStyle);
          return;
        }
        flushBuffer(activeListStyle);
        el.childNodes.forEach((child) => walk(child, activeListStyle));
        flushBuffer(activeListStyle);
        return;
      }

      el.childNodes.forEach((child) => walk(child, activeListStyle));
    };

    walk(body, 'none');
    flushBuffer('none');

    // Recorta párrafos vacíos en los extremos
    while (drafts.length > 0 && drafts[0].text.trim() === '') drafts.shift();
    while (drafts.length > 0 && drafts[drafts.length - 1].text.trim() === '') drafts.pop();

    return drafts.length > 0 ? drafts : null;
  } catch {
    return null;
  }
}

function extractParagraphsFromHtmlRegexFallback(rawHtml: string): ClipboardParagraphDraft[] | null {
  if (!rawHtml || typeof rawHtml !== 'string') return null;
  const cleaned = rawHtml
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  const drafts: ClipboardParagraphDraft[] = [];
  // Detecta bloques simples <li>, <p>, <div>, <h1..6>, <br>
  const withMarkers = cleaned
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|blockquote|pre|tr|section|article)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n@@LI@@')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeHtmlEntitiesFallback(withMarkers);
  const isOrderedOnly = /<ol\b/i.test(cleaned) && !/<ul\b/i.test(cleaned);
  for (const rawLine of decoded.split('\n')) {
    const isLi = rawLine.startsWith('@@LI@@');
    const lineText = normalizePlainClipboardString(isLi ? rawLine.slice(6) : rawLine);
    if (isLi) {
      if (lineText.trim()) {
        drafts.push({
          text: lineText.trim(),
          listStyle: isOrderedOnly ? 'numbered' : 'bullet',
        });
      }
    } else if (lineText.trim()) {
      drafts.push({ text: lineText, listStyle: 'none' });
    }
  }
  return drafts.length > 0 ? drafts : null;
}

/**
 * Limpia el texto del portapapeles (HTML externo o texto plano), eliminando estilos basura
 * (fondos, fuentes externas o tamaños desproporcionados) y conservando caracteres especiales
 * y estructura limpia de párrafos o listas.
 */
export function extractCleanTextFromClipboard(
  rawPlainText: string,
  rawHtmlText?: string,
  options?: { plainOnly?: boolean }
): CleanedClipboardTextResult {
  const normalizedPlain = normalizePlainClipboardString(rawPlainText || '');
  const plainLines = normalizedPlain ? normalizedPlain.split('\n') : [];

  if (!options?.plainOnly && rawHtmlText && /<[a-z][\s\S]*>/i.test(rawHtmlText)) {
    const htmlDrafts =
      extractParagraphsFromHtmlDom(rawHtmlText) ?? extractParagraphsFromHtmlRegexFallback(rawHtmlText);
    if (htmlDrafts && htmlDrafts.length > 0) {
      const hasLists = htmlDrafts.some((d) => d.listStyle !== 'none');
      const htmlPlain = htmlDrafts.map((d) => d.text).join('\n');
      // Si el HTML perdió saltos de línea respecto a text/plain sin aportar listas, prioriza text/plain limpio
      if (
        !hasLists &&
        plainLines.length > 1 &&
        htmlDrafts.length <= 1 &&
        normalizedPlain.trim().length > 0
      ) {
        return {
          plainText: normalizedPlain,
          paragraphs: plainLines.map((line) => ({ text: line, listStyle: 'none' })),
          hasContent: normalizedPlain.trim().length > 0,
        };
      }
      return {
        plainText: htmlPlain,
        paragraphs: htmlDrafts,
        hasContent: htmlDrafts.some((d) => d.text.trim().length > 0),
      };
    }
  }

  if (!normalizedPlain) {
    return { plainText: '', paragraphs: [], hasContent: false };
  }

  return {
    plainText: normalizedPlain,
    paragraphs: plainLines.map((line) => ({ text: line, listStyle: 'none' })),
    hasContent: normalizedPlain.trim().length > 0,
  };
}

let cachedMeasureCanvasCtx: CanvasRenderingContext2D | null | undefined;

function measureLineWidthPx(
  line: string,
  fontSize: number,
  fontFamily: TextFontFamily
): number {
  if (!line) return 0;
  try {
    if (cachedMeasureCanvasCtx === undefined && typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      cachedMeasureCanvasCtx = canvas.getContext('2d');
    }
    if (cachedMeasureCanvasCtx) {
      cachedMeasureCanvasCtx.font = `${fontSize}px ${getTextFontCss(fontFamily)}`;
      const w = cachedMeasureCanvasCtx.measureText(line).width;
      if (Number.isFinite(w) && w >= 0) return w;
    }
  } catch {
    // Fallback heurístico en entornos sin Canvas 2D
  }
  return line.length * fontSize * 0.56;
}

export interface PastedTextBoxDimensions {
  width: number;
  height: number;
  widthMode: 'fixed';
}

/**
 * Calcula un ancho inicial equilibrado y una altura inicial acoplada al contenido:
 * - Textos cortos: ancho ajustado al contenido con mínimo legible (~200–240 px).
 * - Párrafos o textos largos: máximo equilibrado (~460–560 px o ancho útil de hoja fija) con salto automático.
 */
export function computePastedTextBoxDimensions(
  paragraphs: ClipboardParagraphDraft[],
  options: {
    fontSize: number;
    fontFamily: TextFontFamily;
    maxUsableWidth?: number;
  }
): PastedTextBoxDimensions {
  const safeFontSize =
    typeof options.fontSize === 'number' && Number.isFinite(options.fontSize) && options.fontSize > 0
      ? options.fontSize
      : 16;
  const hasAnyList = paragraphs.some((p) => p.listStyle !== 'none');
  const listExtraPad = hasAnyList ? Math.max(22, safeFontSize * 1.55) : 0;

  const usableMax =
    typeof options.maxUsableWidth === 'number' && Number.isFinite(options.maxUsableWidth)
      ? Math.max(MIN_SHORT_PASTE_WIDTH, Math.min(540, Math.floor(options.maxUsableWidth)))
      : DEFAULT_MAX_PASTE_WIDTH;

  let maxLinePx = 0;
  for (const p of paragraphs) {
    const w = measureLineWidthPx(p.text, safeFontSize, options.fontFamily);
    if (w > maxLinePx) maxLinePx = w;
  }

  const naturalBoxWidth = Math.ceil(maxLinePx + EDITOR_HORIZONTAL_CHROME_PX + listExtraPad + 6);
  const width = Math.max(MIN_SHORT_PASTE_WIDTH, Math.min(usableMax, naturalBoxWidth));
  const innerLineBudget = Math.max(80, width - EDITOR_HORIZONTAL_CHROME_PX - listExtraPad);

  let wrappedLines = 0;
  for (const p of paragraphs) {
    if (!p.text.trim()) {
      wrappedLines += 1;
      continue;
    }
    const linePx = measureLineWidthPx(p.text, safeFontSize, options.fontFamily);
    wrappedLines += Math.max(1, Math.ceil(linePx / innerLineBudget));
  }
  wrappedLines = Math.max(1, wrappedLines);

  const lineHeightPx = safeFontSize * 1.38;
  const height = Math.max(40, Math.ceil(wrappedLines * lineHeightPx + EDITOR_VERTICAL_CHROME_PX));

  return {
    width,
    height,
    widthMode: 'fixed',
  };
}

export function createPastedTextObject(params: {
  id: string;
  board: Board;
  cleaned: CleanedClipboardTextResult;
  targetWorld: Point2D;
  fontSize: number;
  fontFamily?: TextFontFamily;
  color: string;
  lang: SpellcheckLanguage;
}): TextObject {
  const { id, board, cleaned, targetWorld, fontSize, color, lang } = params;
  const fontFamily: TextFontFamily = params.fontFamily || 'times';

  const fixedBoard =
    isFixedSizeBoard(board) && Boolean(board.pageWidth) && Boolean(board.pageHeight);
  let minX = -Infinity;
  let minY = -Infinity;
  let maxX = Infinity;
  let maxY = Infinity;
  let maxUsableWidth: number | undefined;

  if (fixedBoard && board.pageWidth && board.pageHeight) {
    const sheets = normalizarHojas(board);
    const sheetIdx = findClosestSheetIndexForWorldY(
      targetWorld.y,
      sheets.length,
      board.pageHeight
    );
    const sheetTop = getSheetY(sheetIdx, board.pageHeight);
    const sheetSettings = normalizarAjustesHoja(board);
    minX = 16;
    minY = sheetTop + 16;
    maxX = board.pageWidth - 16;
    maxY = sheetTop + board.pageHeight - 16;

    if (sheetSettings.showFrame && sheetSettings.clipToFrame) {
      const frame = computePageFrameGeometry(
        board.pageWidth,
        board.pageHeight,
        board.gridSize || 28,
        sheetSettings.frameMarginMm,
        board.backgroundPattern
      );
      minX = frame.x + 10;
      minY = sheetTop + frame.y + 10;
      maxX = frame.x + frame.width - 10;
      maxY = sheetTop + frame.y + frame.height - 10;
    }
    maxUsableWidth = Math.max(MIN_SHORT_PASTE_WIDTH, maxX - minX);
  }

  const dims = computePastedTextBoxDimensions(cleaned.paragraphs, {
    fontSize,
    fontFamily,
    maxUsableWidth,
  });

  let x = Number.isFinite(targetWorld.x) ? Math.round(targetWorld.x) : 0;
  let y = Number.isFinite(targetWorld.y) ? Math.round(targetWorld.y) : 0;

  if (fixedBoard) {
    if (maxX - minX >= dims.width) {
      x = Math.max(minX, Math.min(x, maxX - dims.width));
    } else {
      x = minX;
    }
    if (maxY - minY >= dims.height) {
      y = Math.max(minY, Math.min(y, maxY - dims.height));
    } else {
      y = minY;
    }
  }

  const baseDefaults = {
    bold: false,
    italic: false,
    underline: false,
    strikethrough: false,
    fontSize,
    color,
    fontFamily,
  };

  const builtParagraphs: RichTextParagraph[] = cleaned.paragraphs.map((draft) => {
    const [single] = createParagraphsFromPlainText(
      draft.text,
      baseDefaults,
      'left',
      normalizeListStyle(draft.listStyle, 'none')
    );
    return single;
  });

  const maxZ = board.objects.reduce((m, o) => Math.max(m, o.zIndex), 0);
  const initialObj: TextObject = {
    id,
    type: 'text',
    layerId: board.activeLayerId,
    x,
    y,
    width: dims.width,
    height: dims.height,
    rotation: 0,
    opacity: 1,
    locked: false,
    zIndex: maxZ + 1,
    content: cleaned.plainText,
    fontFamily,
    fontSize,
    bold: false,
    italic: false,
    underline: false,
    align: 'left',
    color,
    backgroundColor: 'transparent',
    listStyle: 'none',
    widthMode: dims.widthMode,
    autoWidth: false,
    lang,
    paragraphs: builtParagraphs,
  };

  return syncTextObjectFromParagraphs(initialObj, builtParagraphs);
}
