// V1.11.9-16: Exportador PDF híbrido (vectores nativos + texto seleccionable + respaldo DOM selectivo por objeto)
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { jsPDF } from 'jspdf';
import type {
  AppSettings,
  Board,
  CanvasObject,
  DimensionObject,
  DocumentObject,
  EquationObject,
  ImageObject,
  LineObject,
  Point2D,
  ShapeObject,
  StickyObject,
  StrokeObject,
  TableObject,
  TextFontFamily,
  TextObject,
  TextRun,
} from '../types/whiteboard';
import { DEFAULT_CAD_CONFIG, type CadDraftingConfig } from '../types/cad';
import {
  type PageFrameGeometry,
  computePageFrameGeometry,
  findSheetIndexForObject,
  normalizarAjustesHoja,
} from './boardSizes';
import { computeDimensionMetrics } from './cad/cadDimensions';
import { DimensionSvgContent } from './cad/cadDimensionsSvg';
import { getRotatedObjectWorldBounds } from './cad/cadTransform';
import {
  renderEndpointCapSvg,
  resolveLineEndpointCaps,
  resolveLineStrokeDash,
  trimPolylineEndpointsForCaps,
  trimSegmentEndpointsForCaps,
} from './lineCaps';
import {
  getDefaultRunStyle,
  normalizarContenidoTexto,
  normalizeListStyle,
  normalizeTextAlign,
  resolveRunStyle,
  resolveTextWidthMode,
  type ResolvedTextRunStyle,
} from './richText';
import { renderShapeSvgElement } from './shapeRenderer';
import { getStrokeSvgPath } from './strokePathCache';
import { renderSvgToPdf } from './svgToPdfVector';
import { getShapeCutPolygonWorld, localToWorld } from './geometryCad';
import { isFillableShapeObject, normalizeFillConfig, resolveShapeLayerColor } from './fillUtils';
import {
  doesRowMatchTableFilters,
  getTableDefaultRunStyle,
  normalizarTabla,
} from './tableUtils';
import {
  adaptStrokeColorForCanvasBg,
  getEffectiveBoardColors,
  getFrameBorderStroke,
} from './themePalette';
import {
  buildEffectiveLayerMap,
  getLayerStackComparator,
  isObjectLayerVisible,
  resolveLayerDisplayColor,
  resolveObjectEffectiveAppearance,
  withTextEffectiveColor,
} from './layerUtils';

const TEXT_AUTO_MAX_WIDTH = 600;

export type PdfExportBgMode = 'board' | 'transparent' | 'white';

export interface PdfExportContext {
  board: Board;
  settings?: AppSettings;
  cadConfig?: CadDraftingConfig;
}

export interface PdfViewportSpec {
  worldOriginX: number;
  worldOriginY: number;
  worldW: number;
  worldH: number;
  widthMm: number;
  heightMm: number;
  scalePxToMm: number;
  isFixedPage: boolean;
  sheetIndex?: number;
  totalSheets?: number;
  excludeFrame?: boolean;
}

export interface PdfRasterCaptureOptions {
  colorOverride?: string;
}

export interface PdfRasterCaptureResult {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  offsetX?: number;
  offsetY?: number;
  // V1.11.10-perf: Alias estable para deduplicar XObjects en jsPDF cuando se repiten fórmulas o imágenes
  cacheAlias?: string;
}

export interface PdfRasterCaptureHelper {
  captureObjectFallback: (
    obj: CanvasObject,
    options?: PdfRasterCaptureOptions
  ) => Promise<PdfRasterCaptureResult | null>;
  getDomElement?: (id: string) => HTMLElement | null;
  prewarmResources?: () => Promise<void>;
}

type Rgb = [number, number, number];

const DECORATIVE_FONTS = new Set<TextFontFamily>([
  'comic-sans',
  'tahoma',
  'acme',
  'alatsi',
]);

function mapFontToPdf(ff: TextFontFamily | undefined): 'helvetica' | 'times' | 'courier' {
  if (ff === 'mono') return 'courier';
  if (ff === 'serif' || ff === 'times') return 'times';
  return 'helvetica';
}

function pdfFontStyle(bold: boolean, italic: boolean): 'normal' | 'bold' | 'italic' | 'bolditalic' {
  if (bold && italic) return 'bolditalic';
  if (bold) return 'bold';
  if (italic) return 'italic';
  return 'normal';
}

function parseColorRgb(raw: string, bgRgb: Rgb = [255, 255, 255]): { rgb: Rgb; visible: boolean } {
  const val = (raw || '').trim().toLowerCase();
  if (!val || val === 'none' || val === 'transparent') {
    return { rgb: bgRgb, visible: false };
  }
  const blend = (r: number, g: number, b: number, a: number): Rgb => {
    const k = Math.max(0, Math.min(1, a));
    return [
      Math.round(bgRgb[0] * (1 - k) + r * k),
      Math.round(bgRgb[1] * (1 - k) + g * k),
      Math.round(bgRgb[2] * (1 - k) + b * k),
    ];
  };

  if (val.startsWith('#')) {
    const h = val.slice(1);
    let r = 15;
    let g = 23;
    let b = 42;
    if (h.length === 3) {
      r = parseInt(h[0] + h[0], 16);
      g = parseInt(h[1] + h[1], 16);
      b = parseInt(h[2] + h[2], 16);
    } else if (h.length >= 6) {
      r = parseInt(h.slice(0, 2), 16);
      g = parseInt(h.slice(2, 4), 16);
      b = parseInt(h.slice(4, 6), 16);
    }
    return { rgb: [r || 0, g || 0, b || 0], visible: true };
  }

  const m = val.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (m) {
    const r = Number(m[1]);
    const g = Number(m[2]);
    const b = Number(m[3]);
    const a = m[4] !== undefined ? Number(m[4]) : 1;
    return { rgb: blend(r, g, b, a), visible: a > 0.01 };
  }

  return { rgb: [15, 23, 42], visible: true };
}

// V1.11.11-grid: Redondea coordenadas en mm a 4 decimales para evitar deriva y ruido decimal en operadores PDF
function roundPdfMm(v: number): number {
  return Math.round(v * 10000) / 10000;
}

// V1.11.11-grid: Conserva el matiz del tema reforzando ligeramente la definición de líneas finas vectoriales sobre el fondo PDF
function parseCrispPatternRgb(raw: string, bgRgb: Rgb): { rgb: Rgb; visible: boolean } {
  const val = (raw || '').trim().toLowerCase();
  if (!val || val === 'none' || val === 'transparent') {
    return { rgb: bgRgb, visible: false };
  }

  const rgbaMatch = val.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/
  );
  if (rgbaMatch) {
    const r = Number(rgbaMatch[1]);
    const g = Number(rgbaMatch[2]);
    const b = Number(rgbaMatch[3]);
    const a = rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1;
    if (a <= 0.01) return { rgb: bgRgb, visible: false };
    const k = a < 0.99 ? Math.min(0.55, Math.max(a, a * 1.75 + 0.04)) : 1;
    return {
      rgb: [
        Math.round(bgRgb[0] * (1 - k) + r * k),
        Math.round(bgRgb[1] * (1 - k) + g * k),
        Math.round(bgRgb[2] * (1 - k) + b * k),
      ],
      visible: true,
    };
  }

  const base = parseColorRgb(raw, bgRgb);
  if (!base.visible) return base;
  const boost = 1.8;
  return {
    rgb: [
      Math.max(0, Math.min(255, Math.round(bgRgb[0] + (base.rgb[0] - bgRgb[0]) * boost))),
      Math.max(0, Math.min(255, Math.round(bgRgb[1] + (base.rgb[1] - bgRgb[1]) * boost))),
      Math.max(0, Math.min(255, Math.round(bgRgb[2] + (base.rgb[2] - bgRgb[2]) * boost))),
    ],
    visible: true,
  };
}

function getTextDomMeasure(
  obj: TextObject,
  captureHelper?: PdfRasterCaptureHelper
): { width: number; height: number } | null {
  if (typeof document === 'undefined') return null;
  // V1.11.9-16 & V1.11.10-perf: Reutiliza índice DOM O(1) cuando está disponible
  let el = captureHelper?.getDomElement?.(obj.id) ?? null;
  if (!el) {
    const escapedId = CSS.escape(obj.id);
    el = (document.querySelector(`[data-canvas-obj-id="${escapedId}"]`) ||
      document.querySelector(`[data-object-id="${escapedId}"]`)) as HTMLElement | null;
  }
  if (!el) return null;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  if (w > 4 && h > 4) return { width: w, height: h };
  return null;
}

const WINANSI_SPECIAL_MAP: Record<string, string> = {
  '∑': 'sum',
  '∫': 'int',
  '∬': 'iint',
  '∭': 'iiint',
  '∮': 'oint',
  '∏': 'prod',
  '√': 'sqrt',
  '∞': 'inf',
  '≤': '<=',
  '≥': '>=',
  '≠': '!=',
  '≈': '~=',
  '≡': '===',
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇒': '=>',
  '⇔': '<=>',
  '∆': 'Delta',
  'Δ': 'Delta',
  'Σ': 'Sigma',
  'Ω': 'Omega',
  'Π': 'Pi',
  'Θ': 'Theta',
  'Φ': 'Phi',
  'Ψ': 'Psi',
  'α': 'alpha',
  'β': 'beta',
  'γ': 'gamma',
  'δ': 'delta',
  'ε': 'epsilon',
  'θ': 'theta',
  'λ': 'lambda',
  'μ': 'mu',
  'π': 'pi',
  'ρ': 'rho',
  'σ': 'sigma',
  'τ': 'tau',
  'φ': 'phi',
  'ω': 'omega',
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '⁰': '0',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '−': '-',
  '–': '-',
  '—': '-',
  '•': '-',
  '\uFFFC': '',
};

const WINANSI_ALLOWED_HIGH = new Set(['€', '•', '–', '—', '‘', '’', '“', '”', '™', '…', '‰']);

export function sanitizePdfWinAnsiText(raw: string): string {
  if (!raw) return '';
  let out = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 32 && code <= 255) {
      out += ch;
    } else if (WINANSI_ALLOWED_HIGH.has(ch)) {
      out += ch;
    } else if (WINANSI_SPECIAL_MAP[ch] !== undefined) {
      out += WINANSI_SPECIAL_MAP[ch];
    } else if (ch === '\n' || ch === '\r' || ch === '\t') {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function readBalancedGroup(src: string, openIdx: number, openCh = '{', closeCh = '}'): { content: string; endIdx: number } | null {
  if (src[openIdx] !== openCh) return null;
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length) {
      i += 1;
      continue;
    }
    if (ch === openCh) depth += 1;
    else if (ch === closeCh) {
      depth -= 1;
      if (depth === 0) {
        return { content: src.slice(openIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

function replaceCommandWithArgs(
  src: string,
  cmd: string,
  argCount: number,
  replacer: (args: string[]) => string
): string {
  let result = '';
  let i = 0;
  while (i < src.length) {
    if (src.startsWith(cmd, i)) {
      const nextCh = src[i + cmd.length];
      if (!nextCh || !/[a-zA-Z]/.test(nextCh)) {
        let cur = i + cmd.length;
        const args: string[] = [];
        let ok = true;
        for (let a = 0; a < argCount; a += 1) {
          while (cur < src.length && /\s/.test(src[cur])) cur += 1;
          const grp = readBalancedGroup(src, cur, '{', '}');
          if (!grp) {
            ok = false;
            break;
          }
          args.push(grp.content);
          cur = grp.endIdx;
        }
        if (ok) {
          result += replacer(args);
          i = cur;
          continue;
        }
      }
    }
    result += src[i];
    i += 1;
  }
  return result;
}

// V1.11.10-perf: Caché acotada para evitar re-parsear fórmulas LaTeX repetidas en capa buscable PDF
const SEARCHABLE_LATEX_CACHE = new Map<string, string>();
const MAX_SEARCHABLE_LATEX_CACHE = 500;

// V1.11.9-16: Convierte LaTeX a texto legible compatible con WinAnsi para capa buscable/seleccionable en PDF
export function latexToSearchablePdfText(rawLatex: string): string {
  if (!rawLatex || typeof rawLatex !== 'string') return '';
  const cached = SEARCHABLE_LATEX_CACHE.get(rawLatex);
  if (cached !== undefined) return cached;
  let s = rawLatex.trim();
  if (!s) return '';

  // Expande comandos estructurales anidados iterativamente
  for (let pass = 0; pass < 4; pass += 1) {
    const prev = s;
    s = replaceCommandWithArgs(s, '\\frac', 2, ([num, den]) => {
      const n = num.trim();
      const d = den.trim();
      const wrapN = n.length > 1 && !/^[a-zA-Z0-9._]+$/.test(n) ? `(${n})` : n;
      const wrapD = d.length > 1 && !/^[a-zA-Z0-9._]+$/.test(d) ? `(${d})` : d;
      return `${wrapN}/${wrapD}`;
    });
    s = replaceCommandWithArgs(s, '\\dfrac', 2, ([num, den]) => `(${num.trim()})/(${den.trim()})`);
    s = replaceCommandWithArgs(s, '\\tfrac', 2, ([num, den]) => `${num.trim()}/${den.trim()}`);
    s = replaceCommandWithArgs(s, '\\binom', 2, ([top, bot]) => `C(${top.trim()}, ${bot.trim()})`);
    for (const txtCmd of ['\\text', '\\textbf', '\\textit', '\\mathrm', '\\mathbf', '\\mathcal', '\\mathbb', '\\operatorname']) {
      s = replaceCommandWithArgs(s, txtCmd, 1, ([inner]) => ` ${inner} `);
    }
    for (const accCmd of ['\\vec', '\\overrightarrow', '\\hat', '\\overline', '\\underline', '\\dot', '\\ddot', '\\boxed', '\\fbox', '\\cancel', '\\bcancel', '\\xcancel', '\\sout']) {
      s = replaceCommandWithArgs(s, accCmd, 1, ([inner]) => inner);
    }
    s = replaceCommandWithArgs(s, '\\sqrt', 1, ([rad]) => `sqrt(${rad.trim()})`);
    if (s === prev) break;
  }

  s = s
    .replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^}]*)\}/g, 'sqrt[$1]($2)')
    .replace(/\\left\s*\./g, '')
    .replace(/\\right\s*\./g, '')
    .replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '')
    .replace(/\\(?:displaystyle|textstyle|scriptstyle|tiny|scriptsize|footnotesize|small|normalsize|large|Large|LARGE|huge|Huge)\b/g, '')
    .replace(/\\color\s*\{[^}]*\}/g, '')
    .replace(/\\square\b/g, '')
    .replace(/\\begin\{[^}]+\}/g, ' ')
    .replace(/\\end\{[^}]+\}/g, ' ')
    .replace(/\\\\/g, ' ; ')
    .replace(/&/g, ' ');

  const cmdMap: Record<string, string> = {
    '\\sum': 'sum',
    '\\int': 'int',
    '\\iint': 'iint',
    '\\iiint': 'iiint',
    '\\oint': 'oint',
    '\\prod': 'prod',
    '\\lim': 'lim',
    '\\max': 'max',
    '\\min': 'min',
    '\\sin': 'sin',
    '\\cos': 'cos',
    '\\tan': 'tan',
    '\\cot': 'cot',
    '\\sec': 'sec',
    '\\csc': 'csc',
    '\\log': 'log',
    '\\ln': 'ln',
    '\\exp': 'exp',
    '\\times': '×',
    '\\cdot': '·',
    '\\div': '÷',
    '\\pm': '±',
    '\\mp': '-/+',
    '\\leq': '<=',
    '\\le': '<=',
    '\\geq': '>=',
    '\\ge': '>=',
    '\\neq': '!=',
    '\\ne': '!=',
    '\\approx': '~=',
    '\\equiv': '===',
    '\\infty': 'inf',
    '\\rightarrow': '->',
    '\\to': '->',
    '\\leftarrow': '<-',
    '\\leftrightarrow': '<->',
    '\\Rightarrow': '=>',
    '\\Leftrightarrow': '<=>',
    '\\circ': '°',
    '\\degree': '°',
    '\\alpha': 'alpha',
    '\\beta': 'beta',
    '\\gamma': 'gamma',
    '\\delta': 'delta',
    '\\epsilon': 'epsilon',
    '\\varepsilon': 'epsilon',
    '\\theta': 'theta',
    '\\vartheta': 'theta',
    '\\lambda': 'lambda',
    '\\mu': 'mu',
    '\\nu': 'nu',
    '\\xi': 'xi',
    '\\pi': 'pi',
    '\\rho': 'rho',
    '\\sigma': 'sigma',
    '\\tau': 'tau',
    '\\phi': 'phi',
    '\\varphi': 'phi',
    '\\psi': 'psi',
    '\\omega': 'omega',
    '\\Gamma': 'Gamma',
    '\\Delta': 'Delta',
    '\\Theta': 'Theta',
    '\\Lambda': 'Lambda',
    '\\Xi': 'Xi',
    '\\Pi': 'Pi',
    '\\Sigma': 'Sigma',
    '\\Phi': 'Phi',
    '\\Psi': 'Psi',
    '\\Omega': 'Omega',
    '\\partial': 'd',
    '\\nabla': 'nabla',
    '\\forall': 'forall',
    '\\exists': 'exists',
    '\\in': 'in',
    '\\notin': 'notin',
    '\\subset': 'subset',
    '\\cup': 'U',
    '\\cap': 'cap',
    '\\quad': ' ',
    '\\qquad': ' ',
  };

  s = s.replace(/\\[a-zA-Z]+/g, (tok) => (cmdMap[tok] !== undefined ? ` ${cmdMap[tok]} ` : ` ${tok.slice(1)} `));
  s = s
    .replace(/\\[,;:!\s]/g, ' ')
    .replace(/\\([%$#&_{}])/g, '$1')
    .replace(/[{}]/g, '')
    .replace(/\^\s*°/g, '°')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .replace(/\s+/g, ' ')
    .trim();

  const out = sanitizePdfWinAnsiText(s);
  if (SEARCHABLE_LATEX_CACHE.size >= MAX_SEARCHABLE_LATEX_CACHE) {
    SEARCHABLE_LATEX_CACHE.clear();
  }
  SEARCHABLE_LATEX_CACHE.set(rawLatex, out);
  return out;
}

// V1.11.9-16: Detecta símbolos fuera de WinAnsi (∑, ≤, α, →, −, etc.) para capturarlos fielmente desde DOM
const NON_WINANSI_TEXT_RE = /[^\u0000-\u00FF€•–—‘’“”™…‰\r\n\t]/;

function toWinAnsiPreservingSpaces(raw: string): string {
  if (!raw || !NON_WINANSI_TEXT_RE.test(raw)) return raw;
  let out = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 255 || WINANSI_ALLOWED_HIGH.has(ch) || ch === '\n' || ch === '\r' || ch === '\t') {
      out += ch;
    } else if (WINANSI_SPECIAL_MAP[ch] !== undefined) {
      out += WINANSI_SPECIAL_MAP[ch];
    }
  }
  return out;
}

export function needsTextRasterFallback(obj: TextObject): boolean {
  const defaults = getDefaultRunStyle(obj);
  if (DECORATIVE_FONTS.has(defaults.fontFamily)) return true;
  const defaultListStyle = normalizeListStyle(obj.listStyle, 'none');
  const paragraphs = normalizarContenidoTexto(
    Array.isArray(obj.paragraphs) && obj.paragraphs.length > 0 ? obj.paragraphs : obj.content,
    defaults,
    normalizeTextAlign(obj.align, 'left'),
    defaultListStyle
  );
  for (const p of paragraphs) {
    for (const run of p.runs || []) {
      if (run.math) return true;
      if (run.text && NON_WINANSI_TEXT_RE.test(run.text)) return true;
      const st = resolveRunStyle(run, defaults);
      if (DECORATIVE_FONTS.has(st.fontFamily)) return true;
    }
  }
  return false;
}

export function needsDimensionRasterFallback(obj: DimensionObject): boolean {
  return Boolean(obj.fontFamily && DECORATIVE_FONTS.has(obj.fontFamily));
}

function boxesIntersect(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number
): boolean {
  return ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
}

function rotatePointAround(px: number, py: number, cx: number, cy: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

function drawPolygonWorld(
  doc: jsPDF,
  ptsWorld: [number, number][],
  toX: (wx: number) => number,
  toY: (wy: number) => number,
  flag: 'F' | 'S' | 'FD'
): void {
  if (ptsWorld.length < 3) return;
  doc.moveTo(toX(ptsWorld[0][0]), toY(ptsWorld[0][1]));
  for (let i = 1; i < ptsWorld.length; i += 1) {
    doc.lineTo(toX(ptsWorld[i][0]), toY(ptsWorld[i][1]));
  }
  doc.close();
  if (flag === 'FD') doc.fillStroke();
  else if (flag === 'F') doc.fill();
  else doc.stroke();
}

function renderBackgroundPatternAndAxesVector(
  doc: jsPDF,
  board: Board,
  settings: AppSettings | undefined,
  bgMode: PdfExportBgMode,
  vp: PdfViewportSpec
): { sheetBgRgb: Rgb; sheetBgHex: string; hasFrame: boolean; shouldClipToFrame: boolean; pageFrame: PageFrameGeometry | null } {
  const theme = settings?.theme ?? 'light';
  const boardTheme = getEffectiveBoardColors(
    theme,
    settings?.canvasBgMode ?? 'auto',
    settings?.canvasBgCustomColor ?? '#ffffff',
    settings?.customThemeColors
  );
  const frameBorderStroke = getFrameBorderStroke(boardTheme);

  const sheetBgHex = bgMode === 'board' ? boardTheme.boardBg : '#ffffff';
  const sheetBgRgb = parseColorRgb(sheetBgHex, [255, 255, 255]).rgb;

  if (bgMode !== 'transparent') {
    doc.setFillColor(...sheetBgRgb);
    doc.rect(0, 0, vp.widthMm, vp.heightMm, 'F');
  }

  const sheetSettings = normalizarAjustesHoja(board);
  const pageFrame = vp.isFixedPage
    ? computePageFrameGeometry(
        vp.worldW,
        vp.worldH,
        board.gridSize || 28,
        sheetSettings.frameMarginMm,
        board.backgroundPattern
      )
    : null;
  const hasFrame = Boolean(
    vp.isFixedPage &&
      bgMode !== 'transparent' &&
      !vp.excludeFrame &&
      sheetSettings.showFrame &&
      pageFrame
  );
  const shouldClipToFrame = Boolean(
    vp.isFixedPage &&
      !vp.excludeFrame &&
      sheetSettings.showFrame &&
      sheetSettings.clipToFrame &&
      pageFrame
  );

  if (bgMode === 'transparent') {
    return { sheetBgRgb, sheetBgHex, hasFrame: false, shouldClipToFrame, pageFrame };
  }

  const gSize = Math.max(8, Math.min(100, board.gridSize || 24));
  const toX = (wx: number) => roundPdfMm((wx - vp.worldOriginX) * vp.scalePxToMm);
  const toY = (wy: number) => roundPdfMm((wy - vp.worldOriginY) * vp.scalePxToMm);

  const gridStrokeStr =
    bgMode === 'white' ? 'rgba(15, 23, 42, 0.14)' : boardTheme.gridStroke;
  const linedStrokeStr =
    bgMode === 'white' ? 'rgba(37, 99, 235, 0.22)' : boardTheme.linedStroke;
  const dotFillStr =
    bgMode === 'white' ? 'rgba(15, 23, 42, 0.28)' : boardTheme.dotFill;
  const axisStrokeStr =
    bgMode === 'white' ? 'rgba(15, 23, 42, 0.50)' : boardTheme.axisStroke;
  const axisTextStr = bgMode === 'white' ? '#334155' : boardTheme.axisText;

  const areaX = vp.isFixedPage
    ? vp.worldOriginX + (hasFrame && pageFrame ? pageFrame.x : 0)
    : vp.worldOriginX;
  const areaY = vp.isFixedPage
    ? vp.worldOriginY + (hasFrame && pageFrame ? pageFrame.y : 0)
    : vp.worldOriginY;
  const areaW = vp.isFixedPage && hasFrame && pageFrame ? pageFrame.width : vp.worldW;
  const areaH = vp.isFixedPage && hasFrame && pageFrame ? pageFrame.height : vp.worldH;

  if (board.backgroundPattern !== 'blank') {
    doc.saveGraphicsState();
    doc.rect(
      toX(areaX),
      toY(areaY),
      roundPdfMm(areaW * vp.scalePxToMm),
      roundPdfMm(areaH * vp.scalePxToMm),
      null
    );
    doc.clip();
    doc.discardPath();
    // V1.11.11-grid: Terminación recta, uniones nítidas y trazado continuo sólido sin grosor grueso difuso
    doc.setLineCap(0);
    doc.setLineJoin(0);
    doc.setLineDashPattern([], 0);

    if (board.backgroundPattern === 'grid') {
      const col = parseCrispPatternRgb(gridStrokeStr, sheetBgRgb);
      if (col.visible) {
        doc.setDrawColor(...col.rgb);
        // V1.11.11-grid: Trazo fino vectorial calibrado en papel (~0.27 pt en 96 DPI) para evitar líneas borrosas por subpíxeles
        doc.setLineWidth(roundPdfMm(Math.max(0.088, Math.min(0.115, 0.36 * vp.scalePxToMm))));
        const startX = vp.isFixedPage
          ? areaX
          : Math.floor(areaX / gSize) * gSize;
        const startY = vp.isFixedPage
          ? areaY
          : Math.floor(areaY / gSize) * gSize;
        const x1Mm = toX(areaX);
        const x2Mm = toX(areaX + areaW);
        const y1Mm = toY(areaY);
        const y2Mm = toY(areaY + areaH);
        let hasGridPath = false;

        for (let i = 0; ; i += 1) {
          const x = startX + i * gSize;
          if (x > areaX + areaW + 0.5) break;
          // V1.11.11-grid: Evita líneas perimetrales recortadas a la mitad debajo del marco exterior
          if (hasFrame && (Math.abs(x - areaX) < 0.05 || Math.abs(x - (areaX + areaW)) < 0.05)) {
            continue;
          }
          const xMm = toX(x);
          doc.moveTo(xMm, y1Mm);
          doc.lineTo(xMm, y2Mm);
          hasGridPath = true;
        }
        for (let j = 0; ; j += 1) {
          const y = startY + j * gSize;
          if (y > areaY + areaH + 0.5) break;
          if (hasFrame && (Math.abs(y - areaY) < 0.05 || Math.abs(y - (areaY + areaH)) < 0.05)) {
            continue;
          }
          const yMm = toY(y);
          doc.moveTo(x1Mm, yMm);
          doc.lineTo(x2Mm, yMm);
          hasGridPath = true;
        }
        if (hasGridPath) {
          doc.stroke();
        }
      }
    } else if (board.backgroundPattern === 'lined') {
      const col = parseCrispPatternRgb(linedStrokeStr, sheetBgRgb);
      if (col.visible) {
        doc.setDrawColor(...col.rgb);
        // V1.11.11-grid: Renglones finos vectoriales con precisión submilimétrica
        doc.setLineWidth(roundPdfMm(Math.max(0.095, Math.min(0.13, 0.42 * vp.scalePxToMm))));
        const startY = vp.isFixedPage
          ? areaY + gSize
          : Math.floor(areaY / gSize) * gSize;
        const x1Mm = toX(areaX);
        const x2Mm = toX(areaX + areaW);
        let hasLinedPath = false;
        for (let j = 0; ; j += 1) {
          const y = startY + j * gSize;
          if (y > areaY + areaH + 0.5) break;
          if (hasFrame && Math.abs(y - (areaY + areaH)) < 0.05) {
            continue;
          }
          const yMm = toY(y);
          doc.moveTo(x1Mm, yMm);
          doc.lineTo(x2Mm, yMm);
          hasLinedPath = true;
        }
        if (hasLinedPath) {
          doc.stroke();
        }
      }
    } else if (board.backgroundPattern === 'dotted') {
      const col = parseCrispPatternRgb(dotFillStr, sheetBgRgb);
      if (col.visible) {
        doc.setFillColor(...col.rgb);
        const dotR = roundPdfMm(
          Math.max(0.18, Math.min(0.45, (gSize <= 12 ? 0.95 : 1.25) * vp.scalePxToMm))
        );
        const startX = vp.isFixedPage
          ? areaX + 1.5
          : Math.floor(areaX / gSize) * gSize + 1.5;
        const startY = vp.isFixedPage
          ? areaY + 1.5
          : Math.floor(areaY / gSize) * gSize + 1.5;
        for (let i = 0; ; i += 1) {
          const x = startX + i * gSize;
          if (x > areaX + areaW) break;
          const xMm = toX(x);
          for (let j = 0; ; j += 1) {
            const y = startY + j * gSize;
            if (y > areaY + areaH) break;
            doc.circle(xMm, toY(y), dotR, 'F');
          }
        }
      }
    } else if (board.backgroundPattern === 'isometric') {
      const col = parseCrispPatternRgb(gridStrokeStr, sheetBgRgb);
      if (col.visible) {
        doc.setDrawColor(...col.rgb);
        // V1.11.11-grid: Malla isométrica vectorial nítida
        doc.setLineWidth(roundPdfMm(Math.max(0.088, Math.min(0.115, 0.36 * vp.scalePxToMm))));
        const isoW = gSize * 1.732;
        const isoH = gSize;
        const baseX = vp.isFixedPage ? areaX : Math.floor(areaX / isoW) * isoW;
        const baseY = vp.isFixedPage ? areaY : Math.floor(areaY / isoH) * isoH;
        let hasIsoPath = false;
        for (let i = -1; ; i += 1) {
          const x = baseX + i * isoW;
          if (x > areaX + areaW + isoW) break;
          const x0Mm = toX(x);
          const xHalfMm = toX(x + isoW / 2);
          const x1Mm = toX(x + isoW);
          for (let j = -1; ; j += 1) {
            const y = baseY + j * isoH;
            if (y > areaY + areaH + isoH) break;
            const y0Mm = toY(y);
            const y1Mm = toY(y + isoH);
            doc.moveTo(x0Mm, y0Mm);
            doc.lineTo(x1Mm, y1Mm);
            doc.moveTo(x1Mm, y0Mm);
            doc.lineTo(x0Mm, y1Mm);
            doc.moveTo(xHalfMm, y0Mm);
            doc.lineTo(xHalfMm, y1Mm);
            hasIsoPath = true;
          }
        }
        if (hasIsoPath) {
          doc.stroke();
        }
      }
    }
    doc.restoreGraphicsState();
  }

  if (board.showCoordinates) {
    const axisCol = parseColorRgb(axisStrokeStr, sheetBgRgb);
    const axisTxtCol = parseColorRgb(axisTextStr, sheetBgRgb);
    const cx = vp.isFixedPage ? vp.worldOriginX + vp.worldW / 2 : 0;
    const cy = vp.isFixedPage ? vp.worldOriginY + vp.worldH / 2 : 0;

    if (axisCol.visible) {
      doc.setDrawColor(...axisCol.rgb);
      doc.setLineWidth(Math.max(0.14, 1.1 * vp.scalePxToMm));
      if (cy >= areaY && cy <= areaY + areaH) {
        doc.line(toX(areaX), toY(cy), toX(areaX + areaW), toY(cy));
        for (let x = cx; x <= areaX + areaW; x += gSize) {
          if (x >= areaX) doc.line(toX(x), toY(cy - 4), toX(x), toY(cy + 4));
        }
        for (let x = cx - gSize; x >= areaX; x -= gSize) {
          if (x <= areaX + areaW) doc.line(toX(x), toY(cy - 4), toX(x), toY(cy + 4));
        }
      }
      if (cx >= areaX && cx <= areaX + areaW) {
        doc.line(toX(cx), toY(areaY), toX(cx), toY(areaY + areaH));
        for (let y = cy; y <= areaY + areaH; y += gSize) {
          if (y >= areaY) doc.line(toX(cx - 4), toY(y), toX(cx + 4), toY(y));
        }
        for (let y = cy - gSize; y >= areaY; y -= gSize) {
          if (y <= areaY + areaH) doc.line(toX(cx - 4), toY(y), toX(cx + 4), toY(y));
        }
      }
    }

    if (axisTxtCol.visible && cx >= areaX && cx <= areaX + areaW && cy >= areaY && cy <= areaY + areaH) {
      doc.setFont('courier', 'normal');
      doc.setFontSize(Math.max(5.5, 10 * vp.scalePxToMm * 2.83465));
      doc.setTextColor(...axisTxtCol.rgb);
      doc.text('(0,0)', toX(cx + 6), toY(cy - 6));
    }
  }

  return { sheetBgRgb, sheetBgHex, hasFrame, shouldClipToFrame, pageFrame };
}

function buildLineSvgMarkup(
  line: LineObject,
  resolveColor: (c: string) => string
): { markup: string; w: number; h: number } {
  const w = Math.max(1, line.width);
  const h = Math.max(1, line.height);
  const { startPoint: s, endPoint: end } = line;
  const strokeCol = resolveColor(line.strokeColor);
  const dash = resolveLineStrokeDash(line.strokeStyle, line.lineKind);
  const { startCap, endCap } = resolveLineEndpointCaps(line);
  const ctrl = line.controlPoint || { x: (s.x + end.x) / 2, y: (s.y + end.y) / 2 - 36 };
  const midX = (s.x + end.x) / 2;

  const renderSegmentTick = (at: Point2D, other: Point2D, key: string) => {
    const ang = Math.atan2(other.y - at.y, other.x - at.x) + Math.PI / 2;
    const tick = 6;
    return React.createElement('line', {
      key,
      x1: at.x - tick * Math.cos(ang),
      y1: at.y - tick * Math.sin(ang),
      x2: at.x + tick * Math.cos(ang),
      y2: at.y + tick * Math.sin(ang),
      stroke: strokeCol,
      strokeWidth: line.strokeWidth,
      strokeLinecap: 'round',
    });
  };

  let inner: React.ReactNode = null;
  if (line.lineKind === 'connector') {
    const [ts] = trimSegmentEndpointsForCaps(s, ctrl, startCap, 'none', line.strokeWidth);
    const [, tend] = trimSegmentEndpointsForCaps(ctrl, end, 'none', endCap, line.strokeWidth);
    inner = React.createElement(
      React.Fragment,
      null,
      React.createElement('path', {
        d: `M ${ts.x} ${ts.y} Q ${ctrl.x} ${ctrl.y} ${tend.x} ${tend.y}`,
        fill: 'none',
        stroke: strokeCol,
        strokeWidth: line.strokeWidth,
        strokeDasharray: dash,
        strokeLinecap: 'round',
      }),
      renderEndpointCapSvg(startCap, ctrl, s, strokeCol, line.strokeWidth, 'cs'),
      renderEndpointCapSvg(endCap, ctrl, end, strokeCol, line.strokeWidth, 'ce')
    );
  } else if (line.lineKind === 'orthogonal') {
    const orthoPts: Point2D[] = [s, { x: midX, y: s.y }, { x: midX, y: end.y }, end];
    const trimmed = trimPolylineEndpointsForCaps(orthoPts, startCap, endCap, line.strokeWidth);
    const startDirTarget =
      orthoPts.find((p, i) => i > 0 && Math.hypot(p.x - s.x, p.y - s.y) > 1e-4) || end;
    const endDirSource =
      [...orthoPts]
        .reverse()
        .find((p, i) => i > 0 && Math.hypot(p.x - end.x, p.y - end.y) > 1e-4) || s;
    inner = React.createElement(
      React.Fragment,
      null,
      React.createElement('polyline', {
        points: trimmed.map((p) => `${p.x},${p.y}`).join(' '),
        fill: 'none',
        stroke: strokeCol,
        strokeWidth: line.strokeWidth,
        strokeDasharray: dash,
        strokeLinejoin: 'round',
        strokeLinecap: 'round',
      }),
      renderEndpointCapSvg(startCap, startDirTarget, s, strokeCol, line.strokeWidth, 'os'),
      renderEndpointCapSvg(endCap, endDirSource, end, strokeCol, line.strokeWidth, 'oe')
    );
  } else {
    const [ts, tend] = trimSegmentEndpointsForCaps(s, end, startCap, endCap, line.strokeWidth);
    inner = React.createElement(
      React.Fragment,
      null,
      React.createElement('line', {
        x1: ts.x,
        y1: ts.y,
        x2: tend.x,
        y2: tend.y,
        stroke: strokeCol,
        strokeWidth: line.strokeWidth,
        strokeDasharray: dash,
        strokeLinecap: 'round',
      }),
      renderEndpointCapSvg(startCap, end, s, strokeCol, line.strokeWidth, 'ls'),
      renderEndpointCapSvg(endCap, s, end, strokeCol, line.strokeWidth, 'le'),
      line.lineKind === 'segment' && startCap === 'none'
        ? renderSegmentTick(s, end, 'ts')
        : null,
      line.lineKind === 'segment' && endCap === 'none'
        ? renderSegmentTick(end, s, 'te')
        : null
    );
  }

  const content =
    line.rotation && Math.abs(line.rotation) > 0.1
      ? React.createElement('g', { transform: `rotate(${line.rotation} ${w / 2} ${h / 2})` }, inner)
      : inner;

  const markup = renderToStaticMarkup(
    React.createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: w,
        height: h,
        viewBox: `0 0 ${w} ${h}`,
        shapeRendering: 'geometricPrecision',
      },
      content
    )
  );
  return { markup, w, h };
}

function buildShapeSvgMarkup(
  shape: ShapeObject,
  resolveColor: (c: string) => string
): { markup: string; w: number; h: number; hasVisibleStroke: boolean } {
  const w = Math.max(10, shape.width);
  const h = Math.max(10, shape.height);
  const inner = renderShapeSvgElement(shape.shapeKind, w, h, {
    strokeColor: resolveColor(shape.strokeColor),
    fillColor: shape.fillColor,
    strokeWidth: shape.strokeWidth,
    strokeStyle: shape.strokeStyle,
    cornerRadius: shape.cornerRadius,
    polygonSides: shape.polygonSides,
    arcStartAngle: shape.arcStartAngle,
    arcEndAngle: shape.arcEndAngle,
    customPoints: shape.customPoints,
    customVertices: shape.customVertices,
    customHoles: shape.customHoles,
    flipX: shape.flipX,
    flipY: shape.flipY,
    startCap: shape.startCap,
    endCap: shape.endCap,
  });

  const hasVisibleStroke =
    shape.strokeColor !== 'transparent' &&
    shape.strokeColor !== 'none' &&
    shape.strokeWidth > 0;
  const content =
    shape.rotation && Math.abs(shape.rotation) > 0.1
      ? React.createElement('g', { transform: `rotate(${shape.rotation} ${w / 2} ${h / 2})` }, inner)
      : inner;

  const markup = renderToStaticMarkup(
    React.createElement(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        width: w,
        height: h,
        viewBox: `0 0 ${w} ${h}`,
        shapeRendering: 'geometricPrecision',
      },
      content
    )
  );
  return { markup, w, h, hasVisibleStroke };
}

function getRoundedRectFillRingsWorld(obj: ShapeObject): Point2D[] {
  const w = Math.max(10, obj.width);
  const h = Math.max(10, obj.height);
  const hasVisibleStroke =
    obj.strokeColor !== 'transparent' &&
    obj.strokeColor !== 'none' &&
    obj.strokeWidth > 0;
  const sw = hasVisibleStroke ? obj.strokeWidth : 0;
  const pad = sw / 2 + 2;
  const iw = Math.max(6, w - pad * 2);
  const ih = Math.max(6, h - pad * 2);
  const rxRaw =
    obj.shapeKind === 'rounded-rect'
      ? Math.min(iw, ih) * 0.22
      : Math.max(0, obj.cornerRadius || 0);
  const r = Math.min(rxRaw, iw / 2, ih / 2);
  if (r <= 0.5) {
    return [
      localToWorld({ x: pad, y: pad }, obj),
      localToWorld({ x: pad + iw, y: pad }, obj),
      localToWorld({ x: pad + iw, y: pad + ih }, obj),
      localToWorld({ x: pad, y: pad + ih }, obj),
    ];
  }
  const localPts: Point2D[] = [];
  const steps = 6;
  const corners = [
    { cx: pad + iw - r, cy: pad + r, start: -Math.PI / 2, end: 0 },
    { cx: pad + iw - r, cy: pad + ih - r, start: 0, end: Math.PI / 2 },
    { cx: pad + r, cy: pad + ih - r, start: Math.PI / 2, end: Math.PI },
    { cx: pad + r, cy: pad + r, start: Math.PI, end: (Math.PI * 3) / 2 },
  ];
  for (const c of corners) {
    for (let i = 0; i <= steps; i += 1) {
      const ang = c.start + ((c.end - c.start) * i) / steps;
      localPts.push({ x: c.cx + r * Math.cos(ang), y: c.cy + r * Math.sin(ang) });
    }
  }
  return localPts.map((p) => localToWorld(p, obj));
}

function getShapeWorldFillRings(obj: ShapeObject): Point2D[][] {
  let outer: Point2D[] = [];
  if (
    obj.shapeKind === 'rounded-rect' ||
    ((obj.shapeKind === 'rectangle' || obj.shapeKind === 'square') &&
      (obj.cornerRadius || 0) > 0.5)
  ) {
    outer = getRoundedRectFillRingsWorld(obj);
  } else {
    const poly = getShapeCutPolygonWorld(obj);
    if (poly && poly.pts.length >= 3) {
      outer = poly.pts;
    }
  }
  if (outer.length < 3) return [];
  const rings: Point2D[][] = [outer];
  if (obj.customHoles && obj.customHoles.length > 0) {
    const w = Math.max(10, obj.width);
    const h = Math.max(10, obj.height);
    for (const hole of obj.customHoles) {
      if (hole.length < 3) continue;
      rings.push(
        hole.map((pt) =>
          localToWorld(
            {
              x: obj.flipX ? w - pt.x : pt.x,
              y: obj.flipY ? h - pt.y : pt.y,
            },
            obj
          )
        )
      );
    }
  }
  return rings;
}

function renderAdvancedShapeToPdf(
  doc: jsPDF,
  obj: ShapeObject,
  vp: PdfViewportSpec,
  sheetBgRgb: Rgb,
  resolveColor: (c: string) => string,
  board: Board,
  GStateCtor: (new (p: Record<string, unknown>) => unknown) | undefined,
  objOpacity: number,
  defaultInk = '#0f172a'
): void {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;

  const cfg = obj.fillConfig ? normalizeFillConfig(obj.fillConfig) : null;
  const rings = getShapeWorldFillRings(obj);

  if (cfg && cfg.mode !== 'none' && rings.length > 0 && isFillableShapeObject(obj)) {
    const ownerLayer = (board.layers || []).find((l) => l.id === obj.layerId);
    const layerColorRaw = ownerLayer
      ? resolveLayerDisplayColor(
          ownerLayer,
          obj.strokeColor !== 'transparent' && obj.strokeColor !== 'none'
            ? defaultInk
            : defaultInk
        )
      : resolveShapeLayerColor(
          obj.layerId,
          board.layers,
          obj.strokeColor !== 'transparent' && obj.strokeColor !== 'none'
            ? obj.strokeColor
            : cfg.color
        );
    const primaryRaw = cfg.useLayerColor ? resolveColor(layerColorRaw) : cfg.color;
    const primaryParsed = parseColorRgb(primaryRaw, sheetBgRgb);
    const combinedOpacity = Math.max(0.05, Math.min(1, cfg.opacity * objOpacity));

    const emitRings = (ringList: Point2D[][]) => {
      for (const ring of ringList) {
        if (ring.length < 3) continue;
        doc.moveTo(toX(ring[0].x), toY(ring[0].y));
        for (let i = 1; i < ring.length; i += 1) {
          doc.lineTo(toX(ring[i].x), toY(ring[i].y));
        }
        doc.close();
      }
    };

    const outer = rings[0];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of outer) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    if (primaryParsed.visible) {
      doc.saveGraphicsState();
      try {
        if (GStateCtor) {
          doc.setGState(
            new GStateCtor({
              opacity: combinedOpacity,
              'stroke-opacity': combinedOpacity,
            }) as never
          );
        }

        if (cfg.mode === 'solid') {
          doc.setFillColor(...primaryParsed.rgb);
          emitRings(rings);
          doc.fillEvenOdd();
        } else if (cfg.mode === 'gradient') {
          emitRings(rings);
          doc.clipEvenOdd();
          doc.discardPath();

          const secRgb = cfg.secondaryTransparent
            ? primaryParsed.rgb
            : parseColorRgb(cfg.secondaryColor, sheetBgRgb).rgb;

          if (cfg.gradientKind === 'radial') {
            const cx = (minX + maxX) / 2;
            const cy = (minY + maxY) / 2;
            const rxMax = Math.max(2, (maxX - minX) * 0.55);
            const ryMax = Math.max(2, (maxY - minY) * 0.55);
            const steps = 28;
            const segs = 32;
            for (let k = steps; k >= 1; k -= 1) {
              const tOuter = k / steps;
              const tInner = (k - 1) / steps;
              const tMid = (tOuter + tInner) * 0.5;
              const r = Math.round(primaryParsed.rgb[0] * (1 - tMid) + secRgb[0] * tMid);
              const g = Math.round(primaryParsed.rgb[1] * (1 - tMid) + secRgb[1] * tMid);
              const b = Math.round(primaryParsed.rgb[2] * (1 - tMid) + secRgb[2] * tMid);
              if (cfg.secondaryTransparent && GStateCtor) {
                const alphaStep = Math.max(0.01, combinedOpacity * (1 - tMid));
                doc.setGState(new GStateCtor({ opacity: alphaStep }) as never);
              }
              doc.setFillColor(r, g, b);
              const outerRing: Point2D[] = [];
              for (let s = 0; s < segs; s += 1) {
                const ang = (s * 2 * Math.PI) / segs;
                outerRing.push({
                  x: cx + rxMax * tOuter * Math.cos(ang),
                  y: cy + ryMax * tOuter * Math.sin(ang),
                });
              }
              if (k === 1) {
                emitRings([outerRing]);
              } else {
                const innerRing: Point2D[] = [];
                for (let s = 0; s < segs; s += 1) {
                  const ang = (s * 2 * Math.PI) / segs;
                  innerRing.push({
                    x: cx + rxMax * tInner * Math.cos(ang),
                    y: cy + ryMax * tInner * Math.sin(ang),
                  });
                }
                emitRings([outerRing, innerRing]);
              }
              doc.fillEvenOdd();
            }
          } else {
            const rad = (cfg.gradientAngle * Math.PI) / 180;
            const ux = Math.cos(rad);
            const uy = Math.sin(rad);
            const nx = -uy;
            const ny = ux;
            let minU = Infinity;
            let maxU = -Infinity;
            let minN = Infinity;
            let maxN = -Infinity;
            for (const p of outer) {
              const pu = p.x * ux + p.y * uy;
              const pn = p.x * nx + p.y * ny;
              if (pu < minU) minU = pu;
              if (pu > maxU) maxU = pu;
              if (pn < minN) minN = pn;
              if (pn > maxN) maxN = pn;
            }
            const spanU = Math.max(1, maxU - minU);
            const padN = 4;
            const n0 = minN - padN;
            const n1 = maxN + padN;
            const steps = 48;
            for (let k = 0; k < steps; k += 1) {
              const tMid = (k + 0.5) / steps;
              const u0 = minU + (spanU * k) / steps - 0.15;
              const u1 = minU + (spanU * (k + 1)) / steps + 0.15;
              const r = Math.round(primaryParsed.rgb[0] * (1 - tMid) + secRgb[0] * tMid);
              const g = Math.round(primaryParsed.rgb[1] * (1 - tMid) + secRgb[1] * tMid);
              const b = Math.round(primaryParsed.rgb[2] * (1 - tMid) + secRgb[2] * tMid);
              if (cfg.secondaryTransparent && GStateCtor) {
                const alphaStep = Math.max(0.01, combinedOpacity * (1 - tMid));
                doc.setGState(new GStateCtor({ opacity: alphaStep }) as never);
              }
              doc.setFillColor(r, g, b);
              const quad: [number, number][] = [
                [u0 * ux + n0 * nx, u0 * uy + n0 * ny],
                [u1 * ux + n0 * nx, u1 * uy + n0 * ny],
                [u1 * ux + n1 * nx, u1 * uy + n1 * ny],
                [u0 * ux + n1 * nx, u0 * uy + n1 * ny],
              ];
              drawPolygonWorld(doc, quad, toX, toY, 'F');
            }
          }
        } else if (cfg.mode === 'hatch') {
          emitRings(rings);
          doc.clipEvenOdd();
          doc.discardPath();

          const step = Math.max(4, Math.min(80, cfg.hatchSpacing));
          const sw = Math.max(0.5, Math.min(8, cfg.hatchStrokeWidth));
          const angle =
            cfg.hatchPattern === 'horizontal'
              ? 0
              : cfg.hatchPattern === 'vertical'
              ? 90
              : cfg.hatchAngle;

          if (cfg.hatchPattern === 'dots') {
            doc.setFillColor(...primaryParsed.rgb);
            const rMm = Math.max(0.75, Math.min(step * 0.35, sw * 0.85)) * vp.scalePxToMm;
            const startX = Math.floor(minX / step) * step + step / 2;
            const startY = Math.floor(minY / step) * step + step / 2;
            for (let px = startX; px <= maxX + step; px += step) {
              for (let py = startY; py <= maxY + step; py += step) {
                doc.circle(toX(px), toY(py), rMm, 'F');
              }
            }
          } else {
            doc.setDrawColor(...primaryParsed.rgb);
            doc.setLineWidth(Math.max(0.08, sw * vp.scalePxToMm));
            const drawFamily = (deg: number, familyStep = step) => {
              const rad = (-deg * Math.PI) / 180;
              const ux = Math.cos(rad);
              const uy = Math.sin(rad);
              const nx = -uy;
              const ny = ux;
              let minN = Infinity;
              let maxN = -Infinity;
              let minU = Infinity;
              let maxU = -Infinity;
              for (const p of outer) {
                const pn = p.x * nx + p.y * ny;
                const pu = p.x * ux + p.y * uy;
                if (pn < minN) minN = pn;
                if (pn > maxN) maxN = pn;
                if (pu < minU) minU = pu;
                if (pu > maxU) maxU = pu;
              }
              const u0 = minU - familyStep;
              const u1 = maxU + familyStep;
              const startN = Math.floor(minN / familyStep) * familyStep;
              for (let nVal = startN; nVal <= maxN + familyStep; nVal += familyStep) {
                const p1x = nVal * nx + u0 * ux;
                const p1y = nVal * ny + u0 * uy;
                const p2x = nVal * nx + u1 * ux;
                const p2y = nVal * ny + u1 * uy;
                doc.line(toX(p1x), toY(p1y), toX(p2x), toY(p2y));
              }
            };
            if (cfg.hatchPattern === 'structural') {
              const tw = step * 1.5;
              const th = step;
              const diagStep = (tw * th) / Math.hypot(tw, th);
              const diagDeg = cfg.hatchAngle + (Math.atan2(th, tw) * 180) / Math.PI;
              drawFamily(cfg.hatchAngle, th);
              drawFamily(cfg.hatchAngle + 90, tw);
              drawFamily(diagDeg, diagStep);
            } else {
              drawFamily(angle);
              if (cfg.hatchPattern === 'crosshatch') {
                drawFamily(angle + 90);
              }
            }
          }
        }
      } finally {
        doc.restoreGraphicsState();
      }
    }
  }

  // Draw border stroke cleanly on top if visible
  const hasVisibleStroke =
    obj.strokeColor !== 'transparent' &&
    obj.strokeColor !== 'none' &&
    obj.strokeWidth > 0;
  if (hasVisibleStroke) {
    const strokeOnly: ShapeObject = {
      ...obj,
      fillColor: 'transparent',
      fillConfig: undefined,
    };
    const svg = buildShapeSvgMarkup(strokeOnly, resolveColor);
    renderSvgToPdf(
      doc,
      svg.markup,
      toX(obj.x),
      toY(obj.y),
      svg.w * vp.scalePxToMm,
      svg.h * vp.scalePxToMm
    );
  }
}

function buildStrokeSvgMarkup(
  stroke: StrokeObject,
  resolveColor: (c: string) => string
): { markup: string; w: number; h: number } | null {
  const d = getStrokeSvgPath(stroke.points);
  if (!d) return null;
  const w = Math.max(1, stroke.width);
  const h = Math.max(1, stroke.height);
  const dash =
    stroke.strokeStyle === 'dashed'
      ? `${stroke.strokeWidth * 2.5} ${stroke.strokeWidth * 2}`
      : stroke.strokeStyle === 'dotted'
      ? `1 ${stroke.strokeWidth * 2.2}`
      : undefined;
  const pathEl = React.createElement('path', {
    d,
    fill: 'none',
    stroke: resolveColor(stroke.color),
    strokeWidth: stroke.strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    strokeDasharray: dash,
  });
  const content =
    stroke.rotation && Math.abs(stroke.rotation) > 0.1
      ? React.createElement(
          'g',
          { transform: `rotate(${stroke.rotation} ${w / 2} ${h / 2})` },
          pathEl
        )
      : pathEl;
  const markup = renderToStaticMarkup(
    React.createElement(
      'svg',
      { xmlns: 'http://www.w3.org/2000/svg', width: w, height: h, viewBox: `0 0 ${w} ${h}` },
      content
    )
  );
  return { markup, w, h };
}

function buildDimensionSvgMarkup(
  dim: DimensionObject,
  cadConfig: CadDraftingConfig,
  resolveColor: (c: string) => string,
  strokeWidthOverride?: number
): { markup: string; w: number; h: number } {
  const w = Math.max(10, dim.width);
  const h = Math.max(10, dim.height);
  const metrics = computeDimensionMetrics(dim, cadConfig);
  const inner = React.createElement(DimensionSvgContent, {
    metrics,
    strokeColor: resolveColor(dim.strokeColor),
    textColor: resolveColor(dim.textColor),
    fontSize: dim.fontSize,
    fontFamily: dim.fontFamily,
    originX: dim.x,
    originY: dim.y,
    strokeWidth: strokeWidthOverride,
    extStrokeColor: dim.extStrokeColor ? resolveColor(dim.extStrokeColor) : undefined,
    extStrokeWidth: dim.extStrokeWidth,
    extStrokeStyle: dim.extStrokeStyle,
    dimStrokeColor: dim.dimStrokeColor ? resolveColor(dim.dimStrokeColor) : undefined,
    dimStrokeWidth: dim.dimStrokeWidth,
    dimStrokeStyle: dim.dimStrokeStyle,
  });
  const content =
    dim.rotation && Math.abs(dim.rotation) > 0.1
      ? React.createElement('g', { transform: `rotate(${dim.rotation} ${w / 2} ${h / 2})` }, inner)
      : inner;
  const markup = renderToStaticMarkup(
    React.createElement(
      'svg',
      { xmlns: 'http://www.w3.org/2000/svg', width: w, height: h, viewBox: `0 0 ${w} ${h}` },
      content
    )
  );
  return { markup, w, h };
}

interface StyledTokenSegment {
  text: string;
  style: ResolvedTextRunStyle;
}

interface WrappedStyledLine {
  segs: StyledTokenSegment[];
  isHardBreakOrLast: boolean;
}

function trimTrailingSpacesOnSoftLine(line: StyledTokenSegment[]): StyledTokenSegment[] {
  const out = line.map((s) => ({ ...s }));
  while (out.length > 0) {
    const last = out[out.length - 1];
    const trimmed = last.text.replace(/ +$/, '');
    if (trimmed.length === 0) {
      out.pop();
    } else {
      last.text = trimmed;
      break;
    }
  }
  return out;
}

function wrapStyledRunsToLines(
  doc: jsPDF,
  runs: TextRun[],
  prefix: string,
  defaults: ResolvedTextRunStyle,
  maxWidthWorld: number,
  scalePxToMm: number
): WrappedStyledLine[] {
  const maxWidthMm = Math.max(4, maxWidthWorld * scalePxToMm);
  const firstStyle = resolveRunStyle(runs[0] || { text: '' }, defaults);

  // V1.11.9-16: Convierte runs en tokens preservando saltos explícitos y sangría inicial como whitespace-pre-wrap
  const tokens: StyledTokenSegment[] = [];
  if (prefix) {
    tokens.push({ text: prefix, style: firstStyle });
  }
  for (const run of runs) {
    if (run.math) continue;
    const style = resolveRunStyle(run, defaults);
    const normalized = toWinAnsiPreservingSpaces(
      (run.text || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ')
    );
    const parts = normalized.split(/(\n|[ ]+)/);
    for (const part of parts) {
      if (part.length > 0) {
        tokens.push({ text: part, style });
      }
    }
  }

  if (tokens.length === 0) return [{ segs: [], isHardBreakOrLast: true }];

  // V1.11.10-perf: Caché de ancho de tokens y seguimiento de fuente activa para evitar llamadas repetidas a setFont/getTextWidth
  const widthCache = new Map<string, number>();
  let activeFontKey = '';
  let activePt = -1;
  const measureSegMm = (seg: StyledTokenSegment): number => {
    const pt = Math.max(1.5, seg.style.fontSize * scalePxToMm * 2.83465);
    const pdfFont = mapFontToPdf(seg.style.fontFamily);
    const pdfStyle = pdfFontStyle(seg.style.bold, seg.style.italic);
    const fontKey = `${pdfFont}:${pdfStyle}`;
    const cacheKey = `${fontKey}:${pt.toFixed(2)}:${seg.text}`;
    const cached = widthCache.get(cacheKey);
    if (cached !== undefined) return cached;
    if (activeFontKey !== fontKey) {
      doc.setFont(pdfFont, pdfStyle);
      activeFontKey = fontKey;
    }
    if (activePt !== pt) {
      doc.setFontSize(pt);
      activePt = pt;
    }
    const measured = doc.getTextWidth(seg.text);
    widthCache.set(cacheKey, measured);
    return measured;
  };

  const lines: WrappedStyledLine[] = [];
  let curLine: StyledTokenSegment[] = [];
  let curWidthMm = 0;
  let atExplicitLineStart = true;

  for (const tok of tokens) {
    if (tok.text === '\n') {
      lines.push({ segs: curLine, isHardBreakOrLast: true });
      curLine = [];
      curWidthMm = 0;
      atExplicitLineStart = true;
      continue;
    }

    const wMm = measureSegMm(tok);
    const isSpace = /^[ ]+$/.test(tok.text);

    if (curLine.length > 0 && curWidthMm + wMm > maxWidthMm && !isSpace) {
      lines.push({
        segs: trimTrailingSpacesOnSoftLine(curLine),
        isHardBreakOrLast: false,
      });
      curLine = [tok];
      curWidthMm = wMm;
      atExplicitLineStart = false;
    } else if (!isSpace || curLine.length > 0 || atExplicitLineStart) {
      // Fusiona con segmento adyacente si comparte exactamente el mismo estilo
      const prev = curLine[curLine.length - 1];
      if (
        prev &&
        prev.style.fontFamily === tok.style.fontFamily &&
        prev.style.fontSize === tok.style.fontSize &&
        prev.style.bold === tok.style.bold &&
        prev.style.italic === tok.style.italic &&
        prev.style.underline === tok.style.underline &&
        prev.style.color === tok.style.color
      ) {
        prev.text += tok.text;
      } else {
        curLine.push({ text: tok.text, style: tok.style });
      }
      curWidthMm += wMm;
      if (!isSpace) {
        atExplicitLineStart = false;
      }
    }
  }
  if (curLine.length > 0 || lines.length === 0 || atExplicitLineStart) {
    lines.push({ segs: curLine, isHardBreakOrLast: true });
  }
  return lines;
}

function renderTextObjectVector(
  doc: jsPDF,
  obj: TextObject,
  vp: PdfViewportSpec,
  sheetBgRgb: Rgb,
  resolveColor: (c: string) => string,
  captureHelper?: PdfRasterCaptureHelper
): void {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;

  const domMeasure = getTextDomMeasure(obj, captureHelper);
  const isAuto = resolveTextWidthMode(obj) === 'auto';
  const boxW = domMeasure
    ? domMeasure.width
    : isAuto
    ? Math.max(64, Math.min(TEXT_AUTO_MAX_WIDTH, obj.width || TEXT_AUTO_MAX_WIDTH))
    : Math.max(20, obj.width);
  const boxH = domMeasure ? domMeasure.height : Math.max(20, obj.height);
  const rotDeg = obj.rotation || 0;
  const cxWorld = obj.x + boxW / 2;
  const cyWorld = obj.y + boxH / 2;

  const hasBg = obj.backgroundColor && obj.backgroundColor !== 'transparent';
  if (hasBg) {
    const bgCol = parseColorRgb(obj.backgroundColor, sheetBgRgb);
    if (bgCol.visible) {
      doc.setFillColor(...bgCol.rgb);
      if (Math.abs(rotDeg) > 0.25) {
        const corners: [number, number][] = [
          rotatePointAround(obj.x, obj.y, cxWorld, cyWorld, rotDeg),
          rotatePointAround(obj.x + boxW, obj.y, cxWorld, cyWorld, rotDeg),
          rotatePointAround(obj.x + boxW, obj.y + boxH, cxWorld, cyWorld, rotDeg),
          rotatePointAround(obj.x, obj.y + boxH, cxWorld, cyWorld, rotDeg),
        ];
        drawPolygonWorld(doc, corners, toX, toY, 'F');
      } else {
        doc.roundedRect(
          toX(obj.x),
          toY(obj.y),
          boxW * vp.scalePxToMm,
          boxH * vp.scalePxToMm,
          4 * vp.scalePxToMm,
          4 * vp.scalePxToMm,
          'F'
        );
      }
    }
  }

  const defaults = getDefaultRunStyle(obj);
  const safeAlign = normalizeTextAlign(obj.align, 'left');
  const defaultListStyle = normalizeListStyle(obj.listStyle, 'none');
  const paragraphs = normalizarContenidoTexto(
    Array.isArray(obj.paragraphs) && obj.paragraphs.length > 0 ? obj.paragraphs : obj.content,
    defaults,
    safeAlign,
    defaultListStyle
  );

  // RichTextViewer usa border-2 (2px) + p-1.5 (6px) = 8 px de relleno
  const padPx = 8;
  const contentMaxW = Math.max(12, boxW - padPx * 2);
  let cursorYWorld = obj.y + padPx;
  let numberedCounter = 0;

  paragraphs.forEach((p) => {
    const pListStyle = normalizeListStyle(p.listStyle, defaultListStyle);
    if (pListStyle === 'numbered') {
      numberedCounter += 1;
    } else {
      numberedCounter = 0;
    }

    const visualAlign = normalizeTextAlign(p.align, safeAlign);
    const runs = Array.isArray(p.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
    const firstStyle = resolveRunStyle(runs[0] || { text: '' }, defaults);

    const useInsideMarker =
      pListStyle !== 'none' && (visualAlign === 'center' || visualAlign === 'right');
    const inlinePrefix = useInsideMarker
      ? pListStyle === 'bullet'
        ? '• '
        : `${numberedCounter}. `
      : '';
    const pIndentWorld =
      pListStyle === 'none' || useInsideMarker
        ? 0
        : pListStyle === 'bullet'
        ? Math.max(12, Math.round(firstStyle.fontSize * 1.45 * 10) / 10)
        : Math.max(
            14,
            Math.round(firstStyle.fontSize * (numberedCounter >= 10 ? 2.05 : 1.65) * 10) / 10
          );
    const availLineW = Math.max(12, contentMaxW - pIndentWorld);
    // V1.11.9-16: Tolerancia de +2 px en cajas auto ajustadas por DOM para evitar saltos espurios entre métricas web y Type1
    const wrapMaxW =
      isAuto && domMeasure && boxW < TEXT_AUTO_MAX_WIDTH - 4 ? availLineW + 2 : availLineW;

    const wrappedLines = wrapStyledRunsToLines(
      doc,
      runs,
      inlinePrefix,
      defaults,
      wrapMaxW,
      vp.scalePxToMm
    );

    wrappedLines.forEach((wrappedLine, lineIdx) => {
      const lineSegs = wrappedLine.segs;
      const maxFsPx = lineSegs.reduce(
        (m, s) => Math.max(m, s.style.fontSize),
        defaults.fontSize
      );
      const lineHeightPx = maxFsPx * 1.375;

      // Dibuja la viñeta o número en el margen izquierdo (sangría francesa) de la primera línea
      if (lineIdx === 0 && pListStyle !== 'none' && !useInsideMarker) {
        const markerColRaw = hasBg ? firstStyle.color : resolveColor(firstStyle.color);
        const markerCol = parseColorRgb(markerColRaw, sheetBgRgb);
        const markerBaselineYWorld =
          cursorYWorld + (lineSegs.length > 0 ? maxFsPx : defaults.fontSize) * 0.92;

        if (pListStyle === 'bullet') {
          const bulletRadiusWorld = Math.max(1.3, Math.min(3.4, firstStyle.fontSize * 0.145));
          const bulletCenterXWorld =
            obj.x +
            padPx +
            Math.max(
              bulletRadiusWorld + 1,
              pIndentWorld - Math.max(6, firstStyle.fontSize * 0.55)
            );
          const bulletCenterYWorld = markerBaselineYWorld - firstStyle.fontSize * 0.3;
          const [bx, by] =
            Math.abs(rotDeg) > 0.25
              ? rotatePointAround(
                  bulletCenterXWorld,
                  bulletCenterYWorld,
                  cxWorld,
                  cyWorld,
                  rotDeg
                )
              : [bulletCenterXWorld, bulletCenterYWorld];
          doc.setFillColor(...markerCol.rgb);
          doc.circle(toX(bx), toY(by), bulletRadiusWorld * vp.scalePxToMm, 'F');
        } else {
          const markerText = `${numberedCounter}.`;
          const pt = Math.max(1.5, firstStyle.fontSize * vp.scalePxToMm * 2.83465);
          doc.setFont(
            mapFontToPdf(firstStyle.fontFamily),
            pdfFontStyle(firstStyle.bold, firstStyle.italic)
          );
          doc.setFontSize(pt);
          doc.setTextColor(...markerCol.rgb);
          const markerWWorld = doc.getTextWidth(markerText) / vp.scalePxToMm;
          const markerXWorld =
            obj.x +
            padPx +
            Math.max(0, pIndentWorld - Math.max(4, firstStyle.fontSize * 0.3) - markerWWorld);
          const [mx, my] =
            Math.abs(rotDeg) > 0.25
              ? rotatePointAround(markerXWorld, markerBaselineYWorld, cxWorld, cyWorld, rotDeg)
              : [markerXWorld, markerBaselineYWorld];
          if (Math.abs(rotDeg) > 0.25) {
            doc.text(markerText, toX(mx), toY(my), { angle: -rotDeg });
          } else {
            doc.text(markerText, toX(mx), toY(my));
          }
        }
      }

      if (lineSegs.length === 0) {
        cursorYWorld += maxFsPx * 1.35;
        return;
      }

      const isActiveJustifyLine =
        visualAlign === 'justify' && !wrappedLine.isHardBreakOrLast;
      const renderSegs: StyledTokenSegment[] = isActiveJustifyLine
        ? lineSegs.flatMap((seg) =>
            seg.text
              .split(/([ ]+)/)
              .filter((part) => part.length > 0)
              .map((part) => ({ text: part, style: seg.style }))
          )
        : lineSegs;

      // Medición de segmentos en mm para alinear o distribuir espacios en modo justificado
      let totalLineWidthMm = 0;
      const segWidthsMm = renderSegs.map((seg) => {
        const pt = Math.max(1.5, seg.style.fontSize * vp.scalePxToMm * 2.83465);
        doc.setFont(
          mapFontToPdf(seg.style.fontFamily),
          pdfFontStyle(seg.style.bold, seg.style.italic)
        );
        doc.setFontSize(pt);
        const w = doc.getTextWidth(seg.text);
        totalLineWidthMm += w;
        return w;
      });

      const totalLineWidthWorld = totalLineWidthMm / vp.scalePxToMm;
      const baseLineXWorld = obj.x + padPx + pIndentWorld;
      let startXWorld = baseLineXWorld;
      let extraPerGapWorld = 0;
      let firstContentIdx = 0;

      if (isActiveJustifyLine) {
        firstContentIdx = renderSegs.findIndex((seg) => !/^[ ]+$/.test(seg.text));
        if (firstContentIdx >= 0) {
          let justifyGapCount = 0;
          for (let i = firstContentIdx + 1; i < renderSegs.length - 1; i += 1) {
            if (/^[ ]+$/.test(renderSegs[i].text)) {
              justifyGapCount += 1;
            }
          }
          const extraWorld = availLineW - totalLineWidthWorld;
          if (extraWorld > 0.2 && justifyGapCount > 0 && extraWorld < availLineW * 0.65) {
            extraPerGapWorld = extraWorld / justifyGapCount;
          }
        }
      } else if (visualAlign === 'center') {
        startXWorld = baseLineXWorld + Math.max(0, (availLineW - totalLineWidthWorld) / 2);
      } else if (visualAlign === 'right') {
        startXWorld = baseLineXWorld + Math.max(0, availLineW - totalLineWidthWorld);
      }

      // Línea base dentro del renglón (~80% del tamaño de fuente desde el tope de línea)
      const baselineYWorld = cursorYWorld + maxFsPx * 0.92;
      let xRunWorld = startXWorld;

      renderSegs.forEach((seg, sIdx) => {
        const pt = Math.max(1.5, seg.style.fontSize * vp.scalePxToMm * 2.83465);
        const rawCol = hasBg ? seg.style.color : resolveColor(seg.style.color);
        const col = parseColorRgb(rawCol, sheetBgRgb);
        doc.setFont(
          mapFontToPdf(seg.style.fontFamily),
          pdfFontStyle(seg.style.bold, seg.style.italic)
        );
        doc.setFontSize(pt);
        doc.setTextColor(...col.rgb);

        const segWidthWorld = segWidthsMm[sIdx] / vp.scalePxToMm;
        const isSpaceSeg = /^[ ]+$/.test(seg.text);
        const isJustifyGap =
          isActiveJustifyLine &&
          isSpaceSeg &&
          sIdx > firstContentIdx &&
          sIdx < renderSegs.length - 1;
        const advanceWorld = segWidthWorld + (isJustifyGap ? extraPerGapWorld : 0);

        if (!isSpaceSeg || !isActiveJustifyLine) {
          const [rx, ry] =
            Math.abs(rotDeg) > 0.25
              ? rotatePointAround(xRunWorld, baselineYWorld, cxWorld, cyWorld, rotDeg)
              : [xRunWorld, baselineYWorld];

          if (Math.abs(rotDeg) > 0.25) {
            doc.text(seg.text, toX(rx), toY(ry), { angle: -rotDeg });
          } else {
            doc.text(seg.text, toX(rx), toY(ry));
          }
        }

        const prevUnderline = sIdx > 0 && Boolean(renderSegs[sIdx - 1].style.underline);
        const nextUnderline =
          sIdx + 1 < renderSegs.length && Boolean(renderSegs[sIdx + 1].style.underline);
        const shouldDrawUnderline =
          seg.style.underline &&
          (!isSpaceSeg || (prevUnderline && nextUnderline));

        if (shouldDrawUnderline) {
          const uy = baselineYWorld + Math.max(1, seg.style.fontSize * 0.12);
          const spanEndWorld = xRunWorld + advanceWorld;
          const [ux1, uy1] =
            Math.abs(rotDeg) > 0.25
              ? rotatePointAround(xRunWorld, uy, cxWorld, cyWorld, rotDeg)
              : [xRunWorld, uy];
          const [ux2, uy2] =
            Math.abs(rotDeg) > 0.25
              ? rotatePointAround(spanEndWorld, uy, cxWorld, cyWorld, rotDeg)
              : [spanEndWorld, uy];
          doc.setDrawColor(...col.rgb);
          doc.setLineWidth(Math.max(0.14, seg.style.fontSize * 0.06 * vp.scalePxToMm));
          doc.line(toX(ux1), toY(uy1), toX(ux2), toY(uy2));
        }

        xRunWorld += advanceWorld;
      });

      cursorYWorld += lineHeightPx;
    });
  });
}

function renderStickyObjectVector(
  doc: jsPDF,
  obj: StickyObject,
  vp: PdfViewportSpec,
  sheetBgRgb: Rgb
): void {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const w = Math.max(20, obj.width);
  const h = Math.max(20, obj.height);
  const rotDeg = obj.rotation || 0;
  const cxWorld = obj.x + w / 2;
  const cyWorld = obj.y + h / 2;

  const bgCol = parseColorRgb(obj.backgroundColor || '#fef08a', sheetBgRgb);
  doc.setFillColor(...bgCol.rgb);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(Math.max(0.15, 0.8 * vp.scalePxToMm));

  if (Math.abs(rotDeg) > 0.25) {
    const corners: [number, number][] = [
      rotatePointAround(obj.x, obj.y, cxWorld, cyWorld, rotDeg),
      rotatePointAround(obj.x + w, obj.y, cxWorld, cyWorld, rotDeg),
      rotatePointAround(obj.x + w, obj.y + h, cxWorld, cyWorld, rotDeg),
      rotatePointAround(obj.x, obj.y + h, cxWorld, cyWorld, rotDeg),
    ];
    drawPolygonWorld(doc, corners, toX, toY, 'FD');
  } else {
    doc.roundedRect(
      toX(obj.x),
      toY(obj.y),
      w * vp.scalePxToMm,
      h * vp.scalePxToMm,
      6 * vp.scalePxToMm,
      6 * vp.scalePxToMm,
      'FD'
    );
  }

  const text = typeof obj.content === 'string' ? obj.content : '';
  if (!text.trim()) return;
  const fs = obj.fontSize || 14;
  const pt = Math.max(4.5, fs * vp.scalePxToMm * 2.83465);
  const txtCol = parseColorRgb(obj.textColor || '#1e293b', bgCol.rgb);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(pt);
  doc.setTextColor(...txtCol.rgb);

  const pad = 12;
  const maxWidthMm = Math.max(8, (w - pad * 2) * vp.scalePxToMm);
  const lineH = fs * 1.375;
  let curY = obj.y + pad + fs * 0.92;

  for (const rawLine of text.split(/\r?\n/)) {
    const lines: string[] = rawLine.length === 0 ? [''] : doc.splitTextToSize(rawLine, maxWidthMm);
    for (const ln of lines) {
      if (curY > obj.y + h - pad * 0.3) break;
      if (ln) {
        const [rx, ry] =
          Math.abs(rotDeg) > 0.25
            ? rotatePointAround(obj.x + pad, curY, cxWorld, cyWorld, rotDeg)
            : [obj.x + pad, curY];
        if (Math.abs(rotDeg) > 0.25) {
          doc.text(ln, toX(rx), toY(ry), { angle: -rotDeg });
        } else {
          doc.text(ln, toX(rx), toY(ry));
        }
      }
      curY += lineH;
    }
  }
}

function detectImageFormat(src: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = src.slice(0, 48).toLowerCase();
  if (lower.includes('image/jpeg') || lower.includes('image/jpg')) return 'JPEG';
  if (lower.includes('image/webp')) return 'WEBP';
  return 'PNG';
}

async function embedFallbackRaster(
  doc: jsPDF,
  obj: CanvasObject,
  dataUrl: string,
  boxW: number,
  boxH: number,
  vp: PdfViewportSpec,
  offsetX = 0,
  offsetY = 0,
  cacheAlias?: string,
  rotatedCache?: Map<string, string>
): Promise<void> {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const fmt = detectImageFormat(dataUrl);
  const rotDeg = obj.rotation || 0;
  const drawX = obj.x + offsetX;
  const drawY = obj.y + offsetY;

  if (Math.abs(rotDeg) <= 0.25) {
    doc.addImage(
      dataUrl,
      fmt,
      toX(drawX),
      toY(drawY),
      boxW * vp.scalePxToMm,
      boxH * vp.scalePxToMm,
      cacheAlias,
      'FAST'
    );
    return;
  }

  // Si está rotado y hay DOM disponible, rasteriza rotación centrada limpia
  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const rad = (rotDeg * Math.PI) / 180;
      const absCos = Math.abs(Math.cos(rad));
      const absSin = Math.abs(Math.sin(rad));
      const rotW = boxW * absCos + boxH * absSin;
      const rotH = boxW * absSin + boxH * absCos;
      const rotAlias = cacheAlias ? `${cacheAlias}::rot::${Math.round(rotDeg * 100)}` : undefined;
      let rotDataUrl = rotAlias && rotatedCache ? rotatedCache.get(rotAlias) : undefined;

      if (!rotDataUrl) {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = (e) => reject(e);
          img.src = dataUrl;
        });
        const maxRotScale = Math.min(8, 4096 / Math.max(1, rotW, rotH));
        const scale = Math.max(1, Math.min(maxRotScale, img.width / Math.max(1, boxW)));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(rotW * scale));
        canvas.height = Math.max(1, Math.round(rotH * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.translate(canvas.width / 2, canvas.height / 2);
          ctx.rotate(rad);
          ctx.drawImage(
            img,
            (-boxW * scale) / 2,
            (-boxH * scale) / 2,
            boxW * scale,
            boxH * scale
          );
          rotDataUrl = canvas.toDataURL('image/png');
          canvas.width = 0;
          canvas.height = 0;
          if (rotAlias && rotatedCache) {
            rotatedCache.set(rotAlias, rotDataUrl);
          }
        }
      }

      if (rotDataUrl) {
        // V1.11.9-16: Centrar usando drawX/drawY para respetar offsetX/offsetY en objetos rotados
        const cx = drawX + boxW / 2;
        const cy = drawY + boxH / 2;
        doc.addImage(
          rotDataUrl,
          'PNG',
          toX(cx - rotW / 2),
          toY(cy - rotH / 2),
          rotW * vp.scalePxToMm,
          rotH * vp.scalePxToMm,
          rotAlias,
          'FAST'
        );
        return;
      }
    } catch {
      // Si falla rotación en canvas, incrusta caja base sin girar
    }
  }

  doc.addImage(
    dataUrl,
    fmt,
    toX(drawX),
    toY(drawY),
    boxW * vp.scalePxToMm,
    boxH * vp.scalePxToMm,
    cacheAlias,
    'FAST'
  );
}

// V1.11.9-16: Capa de texto invisible seleccionable/buscable sobre ecuaciones rasterizadas
function renderEquationSearchableTextLayer(
  doc: jsPDF,
  obj: EquationObject,
  vp: PdfViewportSpec
): void {
  const searchText = latexToSearchablePdfText(obj.latex || '');
  if (!searchText) return;
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const boxW = Math.max(16, obj.width);
  const boxH = Math.max(14, obj.height);
  const maxWidthMm = Math.max(4, (boxW - 4) * vp.scalePxToMm);
  const basePt = Math.max(4.5, (obj.fontSize || 14) * vp.scalePxToMm * 2.83465);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(basePt);
  const rawWidthMm = doc.getTextWidth(searchText);
  const fitPt =
    rawWidthMm > maxWidthMm && rawWidthMm > 0
      ? Math.max(3.5, basePt * (maxWidthMm / rawWidthMm))
      : basePt;
  doc.setFontSize(fitPt);

  const cx = obj.x + boxW / 2;
  const baselineWorldY = obj.y + boxH / 2 + (fitPt / (vp.scalePxToMm * 2.83465)) * 0.34;
  const rotDeg = obj.rotation || 0;
  const [rx, ry] =
    Math.abs(rotDeg) > 0.25
      ? rotatePointAround(cx, baselineWorldY, obj.x + boxW / 2, obj.y + boxH / 2, rotDeg)
      : [cx, baselineWorldY];

  doc.text(searchText, toX(rx), toY(ry), {
    align: 'center',
    renderingMode: 'invisible',
    ...(Math.abs(rotDeg) > 0.25 ? { angle: -rotDeg } : {}),
  });
}

// V1.11.9-16: Respaldo vectorial/textual cuando una ecuación se exporta sin DOM disponible
function renderEquationVectorFallback(
  doc: jsPDF,
  obj: EquationObject,
  vp: PdfViewportSpec,
  sheetBgRgb: Rgb,
  resolveColor: (c: string) => string
): void {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const w = Math.max(16, obj.width);
  const h = Math.max(14, obj.height);
  const hasBg = obj.backgroundColor && obj.backgroundColor !== 'transparent';
  if (hasBg) {
    const bgCol = parseColorRgb(obj.backgroundColor, sheetBgRgb);
    if (bgCol.visible) {
      doc.setFillColor(...bgCol.rgb);
      doc.roundedRect(
        toX(obj.x),
        toY(obj.y),
        w * vp.scalePxToMm,
        h * vp.scalePxToMm,
        3 * vp.scalePxToMm,
        3 * vp.scalePxToMm,
        'F'
      );
    }
  }
  const label = latexToSearchablePdfText(obj.latex || '') || sanitizePdfWinAnsiText(obj.latex || '');
  if (!label) return;
  const rawCol = hasBg ? obj.color : resolveColor(obj.color);
  const col = parseColorRgb(rawCol, sheetBgRgb);
  const basePt = Math.max(5, (obj.fontSize || 14) * vp.scalePxToMm * 2.83465);
  doc.setFont('times', 'italic');
  doc.setFontSize(basePt);
  const maxWidthMm = Math.max(6, (w - 4) * vp.scalePxToMm);
  const measured = doc.getTextWidth(label);
  const fitPt =
    measured > maxWidthMm && measured > 0 ? Math.max(4, basePt * (maxWidthMm / measured)) : basePt;
  doc.setFontSize(fitPt);
  doc.setTextColor(...col.rgb);
  const rotDeg = obj.rotation || 0;
  doc.text(label, toX(obj.x + w / 2), toY(obj.y + h / 2 + (obj.fontSize || 14) * 0.34), {
    align: 'center',
    ...(Math.abs(rotDeg) > 0.25 ? { angle: -rotDeg } : {}),
  });
}

// V1.11.9-16: Capa de texto invisible seleccionable/buscable para cajas de texto con matemáticas inline o fuentes decorativas
function renderTextSearchableFallbackLayer(
  doc: jsPDF,
  obj: TextObject,
  vp: PdfViewportSpec,
  captureHelper?: PdfRasterCaptureHelper
): void {
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const domMeasure = getTextDomMeasure(obj, captureHelper);
  const isAuto = resolveTextWidthMode(obj) === 'auto';
  const boxW = domMeasure
    ? domMeasure.width
    : isAuto
    ? Math.max(64, Math.min(TEXT_AUTO_MAX_WIDTH, obj.width || TEXT_AUTO_MAX_WIDTH))
    : Math.max(20, obj.width);
  const boxH = domMeasure ? domMeasure.height : Math.max(20, obj.height);
  const defaults = getDefaultRunStyle(obj);
  const safeAlign = normalizeTextAlign(obj.align, 'left');
  const defaultListStyle = normalizeListStyle(obj.listStyle, 'none');
  const paragraphs = normalizarContenidoTexto(
    Array.isArray(obj.paragraphs) && obj.paragraphs.length > 0 ? obj.paragraphs : obj.content,
    defaults,
    safeAlign,
    defaultListStyle
  );
  const padPx = 8;
  const maxWidthMm = Math.max(8, (boxW - padPx * 2) * vp.scalePxToMm);
  const rotDeg = obj.rotation || 0;
  const cxWorld = obj.x + boxW / 2;
  const cyWorld = obj.y + boxH / 2;
  let cursorYWorld = obj.y + padPx;
  let numberedCounter = 0;

  paragraphs.forEach((p) => {
    const pListStyle = normalizeListStyle(p.listStyle, defaultListStyle);
    if (pListStyle === 'numbered') {
      numberedCounter += 1;
    } else {
      numberedCounter = 0;
    }
    const prefix =
      pListStyle === 'bullet' ? '- ' : pListStyle === 'numbered' ? `${numberedCounter}. ` : '';
    const runs = Array.isArray(p.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
    const plain =
      prefix +
      runs
        .map((r) => (r.math ? latexToSearchablePdfText(r.math.latex) : sanitizePdfWinAnsiText(r.text || '')))
        .join('');
    const fs = runs.reduce((m, r) => Math.max(m, resolveRunStyle(r, defaults).fontSize), defaults.fontSize);
    const pt = Math.max(4, fs * vp.scalePxToMm * 2.83465);
    doc.setFont(mapFontToPdf(defaults.fontFamily), pdfFontStyle(defaults.bold, defaults.italic));
    doc.setFontSize(pt);
    const wrapped: string[] = plain.trim() ? doc.splitTextToSize(plain.trim(), maxWidthMm) : [''];
    for (const line of wrapped) {
      if (line.trim()) {
        const baselineYWorld = cursorYWorld + fs * 0.92;
        const [rx, ry] =
          Math.abs(rotDeg) > 0.25
            ? rotatePointAround(obj.x + padPx, baselineYWorld, cxWorld, cyWorld, rotDeg)
            : [obj.x + padPx, baselineYWorld];
        doc.text(line, toX(rx), toY(ry), {
          renderingMode: 'invisible',
          ...(Math.abs(rotDeg) > 0.25 ? { angle: -rotDeg } : {}),
        });
      }
      cursorYWorld += fs * 1.375;
    }
  });
}

// V1.11.10-10: Capa de texto invisible seleccionable/buscable para tablas exportadas con respaldo visual
function renderTableSearchableTextLayer(
  doc: jsPDF,
  rawTable: TableObject,
  vp: PdfViewportSpec
): void {
  const table = normalizarTabla(rawTable);
  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;
  const rotDeg = table.rotation || 0;
  const cxWorld = table.x + table.width / 2;
  const cyWorld = table.y + table.height / 2;
  const padX = 8;
  const padY = 6;

  const hiddenColSet = new Set(table.hiddenCols || []);
  const hiddenRowSet = new Set(table.hiddenRows || []);

  const colOffsets: number[] = [];
  let accX = 0;
  for (let c = 0; c < table.cols; c += 1) {
    colOffsets.push(accX);
    if (!hiddenColSet.has(c)) {
      accX += table.colWidths[c] ?? 0;
    }
  }

  let accY = 0;
  for (let r = 0; r < table.rows; r += 1) {
    if (hiddenRowSet.has(r) || !doesRowMatchTableFilters(table, r)) {
      continue;
    }
    const rowH = table.rowHeights[r] ?? 0;
    const isHeaderRow = Boolean(table.hasHeaderRow && r === 0);
    const cellDefaults = getTableDefaultRunStyle(table, isHeaderRow);
    const rowCells = table.cells[r] || [];

    for (let c = 0; c < table.cols; c += 1) {
      if (hiddenColSet.has(c)) continue;
      const cell = rowCells[c];
      if (!cell || cell.mergedInto) continue;
      const spanC = Math.max(1, cell.colSpan ?? 1);
      let colW = 0;
      for (let dc = 0; dc < spanC && c + dc < table.cols; dc++) {
        if (!hiddenColSet.has(c + dc)) colW += table.colWidths[c + dc] ?? 0;
      }
      const cellX = table.x + colOffsets[c];
      const cellY = table.y + accY;
      const maxWidthMm = Math.max(4, (colW - padX * 2) * vp.scalePxToMm);
      const cellAlign = normalizeTextAlign(cell.align, 'left');
      const vAlign = cell.verticalAlign || 'top';
      const cellListDefault = normalizeListStyle(cell.listStyle, 'none');
      const paragraphs = normalizarContenidoTexto(
        Array.isArray(cell.paragraphs) && cell.paragraphs.length > 0 ? cell.paragraphs : cell.content,
        cellDefaults,
        cellAlign,
        cellListDefault
      );

      const preparedLines: Array<{
        lines: string[];
        fs: number;
        fontFamily: string;
        bold: boolean;
        italic: boolean;
      }> = [];
      let totalBlockHeight = 0;
      let cellNumberedCounter = 0;

      paragraphs.forEach((p) => {
        const pListStyle = normalizeListStyle(p.listStyle, cellListDefault);
        if (pListStyle === 'numbered') {
          cellNumberedCounter += 1;
        } else {
          cellNumberedCounter = 0;
        }
        const prefix =
          pListStyle === 'bullet'
            ? '- '
            : pListStyle === 'numbered'
            ? `${cellNumberedCounter}. `
            : '';
        const runs = Array.isArray(p.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
        const leadStyle = resolveRunStyle(runs[0], cellDefaults);
        const plain =
          prefix +
          runs
            .map((run) =>
              run.math
                ? latexToSearchablePdfText(run.math.latex)
                : sanitizePdfWinAnsiText(run.text || '')
            )
            .join('');
        const fs = runs.reduce(
          (m, run) => Math.max(m, resolveRunStyle(run, cellDefaults).fontSize),
          cellDefaults.fontSize
        );
        const pt = Math.max(3.5, fs * vp.scalePxToMm * 2.83465);
        doc.setFont(
          mapFontToPdf(leadStyle.fontFamily),
          pdfFontStyle(leadStyle.bold, leadStyle.italic)
        );
        doc.setFontSize(pt);
        const trimmed = plain.trim();
        const wrapped: string[] = trimmed ? doc.splitTextToSize(trimmed, maxWidthMm) : [''];
        preparedLines.push({
          lines: wrapped,
          fs,
          fontFamily: leadStyle.fontFamily,
          bold: leadStyle.bold,
          italic: leadStyle.italic,
        });
        totalBlockHeight += wrapped.length * fs * 1.32;
      });

      const innerAvailH = Math.max(0, rowH - padY * 2);
      const vOffset =
        vAlign === 'middle'
          ? Math.max(0, (innerAvailH - totalBlockHeight) / 2)
          : vAlign === 'bottom'
          ? Math.max(0, innerAvailH - totalBlockHeight)
          : 0;
      let cursorYWorld = cellY + padY + vOffset;

      for (const block of preparedLines) {
        const pt = Math.max(3.5, block.fs * vp.scalePxToMm * 2.83465);
        doc.setFont(
          mapFontToPdf(block.fontFamily as TableObject['fontFamily']),
          pdfFontStyle(block.bold, block.italic)
        );
        doc.setFontSize(pt);
        for (const line of block.lines) {
          if (cursorYWorld > cellY + rowH - 2) break;
          if (line.trim()) {
            const baselineYWorld = cursorYWorld + block.fs * 0.9;
            const anchorX =
              cellAlign === 'center'
                ? cellX + colW / 2
                : cellAlign === 'right'
                ? cellX + colW - padX
                : cellX + padX;
            const [rx, ry] =
              Math.abs(rotDeg) > 0.25
                ? rotatePointAround(anchorX, baselineYWorld, cxWorld, cyWorld, rotDeg)
                : [anchorX, baselineYWorld];
            doc.text(line, toX(rx), toY(ry), {
              renderingMode: 'invisible',
              ...(cellAlign === 'center' || cellAlign === 'right' ? { align: cellAlign } : {}),
              ...(Math.abs(rotDeg) > 0.25 ? { angle: -rotDeg } : {}),
            });
          }
          cursorYWorld += block.fs * 1.32;
        }
      }
    }
    accY += rowH;
  }
}

/**
 * V1.11.9-16: Renderiza una página completa del PDF mediante vectores puros, texto seleccionable
 * y respaldo rasterizado selectivo únicamente para objetos complejos (ecuaciones, gráficas, tablas, fuentes decorativas).
 */
export async function renderBoardPageToVectorPdf(
  doc: jsPDF,
  ctx: PdfExportContext,
  vp: PdfViewportSpec,
  bgMode: PdfExportBgMode,
  captureHelper?: PdfRasterCaptureHelper
): Promise<void> {
  const { board, settings, cadConfig = DEFAULT_CAD_CONFIG } = ctx;
  const { sheetBgRgb, sheetBgHex, hasFrame, shouldClipToFrame, pageFrame } =
    renderBackgroundPatternAndAxesVector(doc, board, settings, bgMode, vp);

  const adaptStrokeColors = Boolean(settings?.adaptStrokeColorsToCanvasBg ?? true);
  const resolveColor = (color: string): string => {
    if (!adaptStrokeColors) return color;
    const refBg = bgMode === 'board' ? sheetBgHex : '#ffffff';
    return adaptStrokeColorForCanvasBg(color, refBg);
  };

  const toX = (wx: number) => (wx - vp.worldOriginX) * vp.scalePxToMm;
  const toY = (wy: number) => (wy - vp.worldOriginY) * vp.scalePxToMm;

  const { layerMap } = buildEffectiveLayerMap(board);
  const defaultInk = getEffectiveBoardColors(
    settings?.theme ?? 'light',
    settings?.canvasBgMode ?? 'auto',
    settings?.canvasBgCustomColor ?? '#ffffff',
    settings?.customThemeColors
  ).defaultInk;
  const resolveEffectiveForPdf = (rawObj: CanvasObject): { obj: CanvasObject; strokeWidthForDim: number } => {
    const app = resolveObjectEffectiveAppearance(rawObj, layerMap, defaultInk);
    if (rawObj.type === 'stroke') {
      return {
        obj: {
          ...rawObj,
          color: app.color,
          strokeWidth: app.strokeWidth,
          strokeStyle: app.strokeStyle,
          opacity: app.opacity,
        },
        strokeWidthForDim: app.strokeWidth,
      };
    }
    if (rawObj.type === 'shape') {
      return {
        obj: {
          ...rawObj,
          strokeColor: app.strokeColor,
          strokeWidth: app.strokeWidth,
          strokeStyle: app.strokeStyle,
          opacity: app.opacity,
        },
        strokeWidthForDim: app.strokeWidth,
      };
    }
    if (rawObj.type === 'line') {
      return {
        obj: {
          ...rawObj,
          strokeColor: app.strokeColor,
          strokeWidth: app.strokeWidth,
          strokeStyle: app.strokeStyle,
          opacity: app.opacity,
        },
        strokeWidthForDim: app.strokeWidth,
      };
    }
    if (rawObj.type === 'dimension') {
      return {
        obj: {
          ...rawObj,
          strokeColor: app.strokeColor,
          textColor: app.textColor,
          extStrokeColor: app.inheritsColor ? undefined : rawObj.extStrokeColor,
          dimStrokeColor: app.inheritsColor ? undefined : rawObj.dimStrokeColor,
          dimStrokeWidth: app.inheritsStrokeWidth ? app.strokeWidth : rawObj.dimStrokeWidth,
          dimStrokeStyle: app.inheritsStrokeStyle ? app.strokeStyle : rawObj.dimStrokeStyle,
          opacity: app.opacity,
        },
        strokeWidthForDim: app.strokeWidth,
      };
    }
    if (rawObj.type === 'text') {
      const tinted = app.inheritsColor ? withTextEffectiveColor(rawObj, app.color) : rawObj;
      return {
        obj: { ...tinted, opacity: app.opacity },
        strokeWidthForDim: 1,
      };
    }
    if (rawObj.type === 'equation') {
      return {
        obj: { ...rawObj, color: app.color, opacity: app.opacity },
        strokeWidthForDim: 1,
      };
    }
    if (rawObj.type === 'sticky') {
      return {
        obj: { ...rawObj, textColor: app.textColor, opacity: app.opacity },
        strokeWidthForDim: 1,
      };
    }
    if (rawObj.type === 'table') {
      return {
        obj: {
          ...rawObj,
          color: app.inheritsColor ? app.color : rawObj.color,
          borderColor: app.inheritsColor ? app.strokeColor : rawObj.borderColor,
          opacity: app.opacity,
        },
        strokeWidthForDim: 1,
      };
    }
    return {
      obj: { ...rawObj, opacity: app.opacity },
      strokeWidthForDim: 1,
    };
  };

  const totalSheets = vp.totalSheets ?? 1;
  const pageWidthPx = vp.worldW;
  const pageHeightPx = vp.worldH;

  const objectsToRender = board.objects
    .filter((o) => {
      if (!isObjectLayerVisible(o, layerMap)) return false;
      if (
        shouldClipToFrame &&
        vp.isFixedPage &&
        vp.sheetIndex !== undefined &&
        totalSheets > 1
      ) {
        const ownerIdx = findSheetIndexForObject(o, totalSheets, pageWidthPx, pageHeightPx);
        if (ownerIdx >= 0 && ownerIdx !== vp.sheetIndex) return false;
      }
      const bounds = getRotatedObjectWorldBounds(o);
      return boxesIntersect(
        bounds.x,
        bounds.y,
        bounds.width,
        bounds.height,
        vp.worldOriginX - 40,
        vp.worldOriginY - 40,
        vp.worldW + 80,
        vp.worldH + 80
      );
    })
    .sort(getLayerStackComparator(board.layers || []));

  if (shouldClipToFrame && pageFrame) {
    doc.saveGraphicsState();
    doc.rect(
      pageFrame.x * vp.scalePxToMm,
      pageFrame.y * vp.scalePxToMm,
      pageFrame.width * vp.scalePxToMm,
      pageFrame.height * vp.scalePxToMm,
      null
    );
    doc.clip();
    doc.discardPath();
  }

  const GStateCtor = (doc as unknown as { GState?: new (p: Record<string, unknown>) => unknown })
    .GState;

  // V1.11.10-perf: Pre-captura objetos que requieren rasterización en lotes concurrentes acotados antes del bucle secuencial zIndex
  const rotatedCache = new Map<string, string>();
  const prewarmedCaps = new Map<string, PdfRasterCaptureResult | null>();
  const getFallbackCapture = async (
    targetObj: CanvasObject,
    colorOverride?: string
  ): Promise<PdfRasterCaptureResult | null> => {
    if (!captureHelper) return null;
    const key = colorOverride ? `${targetObj.id}::${colorOverride}` : targetObj.id;
    if (prewarmedCaps.has(key)) {
      return prewarmedCaps.get(key) ?? null;
    }
    const res = await captureHelper.captureObjectFallback(
      targetObj,
      colorOverride ? { colorOverride } : undefined
    );
    prewarmedCaps.set(key, res);
    return res;
  };

  if (captureHelper) {
    const fallbackTasks: Array<() => Promise<void>> = [];
    for (const rawObj of objectsToRender) {
      const { obj } = resolveEffectiveForPdf(rawObj);
      if (obj.type === 'dimension' && needsDimensionRasterFallback(obj)) {
        fallbackTasks.push(async () => {
          await getFallbackCapture(obj);
        });
      } else if (obj.type === 'text' && needsTextRasterFallback(obj)) {
        fallbackTasks.push(async () => {
          await getFallbackCapture(obj);
        });
      } else if (obj.type === 'equation') {
        const eqObj = obj as EquationObject;
        const colorOverride =
          eqObj.backgroundColor === 'transparent' ? resolveColor(eqObj.color) : undefined;
        fallbackTasks.push(async () => {
          await getFallbackCapture(eqObj, colorOverride);
        });
      } else if (obj.type === 'document' && !(obj as DocumentObject).renderedPageDataUrl) {
        fallbackTasks.push(async () => {
          await getFallbackCapture(obj);
        });
      } else if (obj.type === 'graph' || obj.type === 'table') {
        fallbackTasks.push(async () => {
          await getFallbackCapture(obj);
        });
      }
    }
    if (fallbackTasks.length > 0) {
      await captureHelper.prewarmResources?.();
      const CONCURRENCY = 3;
      for (let i = 0; i < fallbackTasks.length; i += CONCURRENCY) {
        const slice = fallbackTasks.slice(i, i + CONCURRENCY);
        await Promise.all(slice.map((run) => run()));
        if (i + CONCURRENCY < fallbackTasks.length && typeof window !== 'undefined') {
          await new Promise<void>((r) => window.setTimeout(r, 0));
        }
      }
    }
  }

  for (let idx = 0; idx < objectsToRender.length; idx += 1) {
    const rawObj = objectsToRender[idx];
    const { obj, strokeWidthForDim } = resolveEffectiveForPdf(rawObj);
    if (idx > 0 && idx % 80 === 0 && typeof window !== 'undefined') {
      await new Promise<void>((r) => window.setTimeout(r, 0));
    }
    const opacity = typeof obj.opacity === 'number' ? Math.max(0, Math.min(1, obj.opacity)) : 1;
    const useOpacityState = Boolean(opacity < 0.99 && GStateCtor);
    if (useOpacityState && GStateCtor) {
      doc.saveGraphicsState();
      doc.setGState(
        new GStateCtor({
          opacity,
          'stroke-opacity': opacity,
        }) as never
      );
    }

    try {
      if (obj.type === 'stroke') {
        const svg = buildStrokeSvgMarkup(obj, resolveColor);
        if (svg) {
          renderSvgToPdf(
            doc,
            svg.markup,
            toX(obj.x),
            toY(obj.y),
            svg.w * vp.scalePxToMm,
            svg.h * vp.scalePxToMm
          );
        }
      } else if (obj.type === 'shape') {
        const hasAdvancedFill = Boolean(
          (obj.fillConfig && obj.fillConfig.mode !== 'none') ||
            (obj.customHoles && obj.customHoles.length > 0)
        );
        if (hasAdvancedFill) {
          renderAdvancedShapeToPdf(
            doc,
            obj,
            vp,
            sheetBgRgb,
            resolveColor,
            board,
            GStateCtor,
            opacity,
            defaultInk
          );
        } else {
          const svg = buildShapeSvgMarkup(obj, resolveColor);
          if (svg.hasVisibleStroke || (obj.fillColor && obj.fillColor !== 'transparent' && obj.fillColor !== 'none')) {
            renderSvgToPdf(
              doc,
              svg.markup,
              toX(obj.x),
              toY(obj.y),
              svg.w * vp.scalePxToMm,
              svg.h * vp.scalePxToMm
            );
          }
        }
      } else if (obj.type === 'line') {
        const svg = buildLineSvgMarkup(obj, resolveColor);
        renderSvgToPdf(
          doc,
          svg.markup,
          toX(obj.x),
          toY(obj.y),
          svg.w * vp.scalePxToMm,
          svg.h * vp.scalePxToMm
        );
      } else if (obj.type === 'dimension') {
        if (!needsDimensionRasterFallback(obj)) {
          const svg = buildDimensionSvgMarkup(obj, cadConfig, resolveColor, strokeWidthForDim);
          renderSvgToPdf(
            doc,
            svg.markup,
            toX(obj.x),
            toY(obj.y),
            svg.w * vp.scalePxToMm,
            svg.h * vp.scalePxToMm
          );
        } else if (captureHelper) {
          const cap = await getFallbackCapture(obj);
          if (cap) {
            await embedFallbackRaster(
              doc,
              obj,
              cap.dataUrl,
              cap.widthPx,
              cap.heightPx,
              vp,
              cap.offsetX,
              cap.offsetY,
              cap.cacheAlias,
              rotatedCache
            );
          }
        }
      } else if (obj.type === 'text') {
        if (!needsTextRasterFallback(obj)) {
          renderTextObjectVector(doc, obj, vp, sheetBgRgb, resolveColor, captureHelper);
        } else if (captureHelper) {
          const cap = await getFallbackCapture(obj);
          if (cap) {
            await embedFallbackRaster(
              doc,
              obj,
              cap.dataUrl,
              cap.widthPx,
              cap.heightPx,
              vp,
              cap.offsetX,
              cap.offsetY,
              cap.cacheAlias,
              rotatedCache
            );
            renderTextSearchableFallbackLayer(doc, obj, vp, captureHelper);
          } else {
            renderTextObjectVector(doc, obj, vp, sheetBgRgb, resolveColor, captureHelper);
          }
        } else {
          renderTextObjectVector(doc, obj, vp, sheetBgRgb, resolveColor, captureHelper);
        }
      } else if (obj.type === 'equation') {
        const eqObj = obj as EquationObject;
        const colorOverride =
          eqObj.backgroundColor === 'transparent' ? resolveColor(eqObj.color) : undefined;
        const cap = captureHelper ? await getFallbackCapture(eqObj, colorOverride) : null;
        if (cap) {
          await embedFallbackRaster(
            doc,
            eqObj,
            cap.dataUrl,
            cap.widthPx,
            cap.heightPx,
            vp,
            cap.offsetX,
            cap.offsetY,
            cap.cacheAlias,
            rotatedCache
          );
          renderEquationSearchableTextLayer(doc, eqObj, vp);
        } else {
          renderEquationVectorFallback(doc, eqObj, vp, sheetBgRgb, resolveColor);
        }
      } else if (obj.type === 'sticky') {
        renderStickyObjectVector(doc, obj, vp, sheetBgRgb);
      } else if (obj.type === 'image') {
        const imgObj = obj as ImageObject;
        if (imgObj.src) {
          await embedFallbackRaster(
            doc,
            imgObj,
            imgObj.src,
            imgObj.width,
            imgObj.height,
            vp,
            0,
            0,
            `img:${imgObj.id}`,
            rotatedCache
          );
        }
      } else if (obj.type === 'document') {
        const docObj = obj as DocumentObject;
        if (docObj.renderedPageDataUrl) {
          await embedFallbackRaster(
            doc,
            docObj,
            docObj.renderedPageDataUrl,
            docObj.width,
            docObj.height,
            vp,
            0,
            0,
            `doc:${docObj.id}:${docObj.currentPage ?? 1}`,
            rotatedCache
          );
        } else if (captureHelper) {
          const cap = await getFallbackCapture(docObj);
          if (cap) {
            await embedFallbackRaster(
              doc,
              docObj,
              cap.dataUrl,
              cap.widthPx,
              cap.heightPx,
              vp,
              cap.offsetX,
              cap.offsetY,
              cap.cacheAlias,
              rotatedCache
            );
          }
        }
      } else if (captureHelper) {
        // Objetos complejos (graph, table) usan respaldo selectivo por objeto
        const cap = await getFallbackCapture(obj);
        if (cap) {
          await embedFallbackRaster(
            doc,
            obj,
            cap.dataUrl,
            cap.widthPx,
            cap.heightPx,
            vp,
            cap.offsetX,
            cap.offsetY,
            cap.cacheAlias,
            rotatedCache
          );
          // V1.11.10-10: Capa de texto seleccionable/buscable para tablas exportadas
          if (obj.type === 'table') {
            renderTableSearchableTextLayer(doc, obj as TableObject, vp);
          }
        }
      }
    } finally {
      if (useOpacityState) {
        doc.restoreGraphicsState();
      }
    }
  }

  if (shouldClipToFrame && pageFrame) {
    doc.restoreGraphicsState();
  }

  if (hasFrame && pageFrame) {
    const theme = settings?.theme ?? 'light';
    const boardTheme = getEffectiveBoardColors(
      theme,
      settings?.canvasBgMode ?? 'auto',
      settings?.canvasBgCustomColor ?? '#ffffff',
      settings?.customThemeColors
    );
    const frameStr =
      bgMode === 'white' ? 'rgba(15, 23, 42, 0.34)' : getFrameBorderStroke(boardTheme);
    const frameCol = parseColorRgb(frameStr, sheetBgRgb);
    if (frameCol.visible) {
      doc.setDrawColor(...frameCol.rgb);
      // V1.11.11-grid: Marco vectorial nítido y proporcionado sobre la cuadrícula
      doc.setLineWidth(roundPdfMm(Math.max(0.18, Math.min(0.32, 1.05 * vp.scalePxToMm))));
      doc.setLineCap(0);
      doc.setLineJoin(0);
      doc.setLineDashPattern([], 0);
      doc.rect(
        roundPdfMm(pageFrame.x * vp.scalePxToMm),
        roundPdfMm(pageFrame.y * vp.scalePxToMm),
        roundPdfMm(pageFrame.width * vp.scalePxToMm),
        roundPdfMm(pageFrame.height * vp.scalePxToMm),
        'S'
      );
    }
  }
}
