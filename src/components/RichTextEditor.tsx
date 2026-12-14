import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  List,
  ListOrdered,
  Sigma,
  Strikethrough,
  Underline,
} from 'lucide-react';
import type {
  ParagraphListStyle,
  RichTextParagraph,
  SpellcheckLanguage,
  TextAlign,
  TextFontFamily,
  TextRun,
  TextRunMath,
  TextRunStyle,
} from '../types/whiteboard';
import { TEXT_FONT_OPTIONS, getTextFontCss } from '../utils/textFonts';
import {
  INLINE_MATH_PLACEHOLDER,
  type ResolvedTextRunStyle,
  type SelectionStyleSummary,
  type TextSelectionRange,
  applyInlineStyleToRange,
  applyParagraphAlignToRange,
  applyParagraphListStyleToRange,
  flatOffsetToParagraphPos,
  getCaretRunStyle,
  getSelectionStyleSummary,
  insertParagraphsAtRange,
  insertTextAtRange,
  isMathRun,
  normalizarContenidoTexto,
  normalizeListStyle,
  normalizeParagraphs,
  normalizeTextAlign,
  paragraphsToPlainText,
  parseSanitizedHtmlToParagraphs,
  removeRangeFromParagraphs,
  replaceRangeWithMathRun,
  replaceWordPreservingRunStyle,
  resolveRunStyle,
  sanitizeRunMath,
  sanitizeStoredFontSize,
  stepFontSizeInRange,
  stepFontSizeValue,
  toggleParagraphListStyleInRange,
} from '../utils/richText';
// V1.11.10-1: Historial interno de editores para Deshacer/Rehacer local sin afectar el historial global del lienzo
import {
  EditorHistoryStack,
  type EditorHistoryBurstKind,
} from '../utils/editorHistory';
import {
  renderKatexToStringLazy,
  renderLatexFallbackHtml,
  useKatexReady,
} from '../utils/katexLoader';
import {
  type MathCursor,
  type MathSelectionRange,
  applyBackspaceAtCursor,
  applyDeleteAtCursor,
  applySnippetAtCursor,
  applyTextInputAtCursor,
  buildBidirectionalMathSelection,
  copyLatexTextToClipboard,
  decodePath,
  deleteLatexSelection,
  getInitialEditCursor,
  getInternalLatexClipboard,
  getLatexSelectionSlice,
  getSeqAtPath,
  insertMathSpaceAtCursor,
  isLatexEquationEffectivelyEmpty,
  jumpToNextSlotCursor,
  parseLatexToAst,
  pasteLatexIntoEquation,
  renderInteractiveEquationHtml,
  stepCursorLeft,
  stepCursorRight,
  stepCursorVertical,
  stepShiftSelection,
} from '../utils/latexEditorEngine';
import {
  type DictionaryStatus,
  addWordToPersonalDictionaryAndEngine,
  applySuggestionCase,
  ensureDictionaryLoaded,
  findMisspelledTokens,
  getDictionaryStatus,
  getSpellSuggestions,
  ignoreWordForSession,
  subscribeDictionaryStatus,
} from '../utils/spellcheck/spellcheckEngine';
import {
  setRememberedTextLang,
  subscribePersonalDictionary,
} from '../utils/spellcheck/personalDictionary';
import {
  SpellcheckContextMenu,
  type SpellcheckContextMenuState,
} from './SpellcheckContextMenu';
import { FontSizeInput } from './FontSizeInput';
import { ColorSwatchPicker } from './ColorSwatchPicker';

// Ancho máximo por defecto (en coordenadas del mundo) antes de hacer salto de línea en modo automático
export const TEXT_AUTO_MAX_WIDTH = 600;

const SPELL_HIGHLIGHT_NAME = 'abaco-spell-error';

interface MisspelledDomEntry {
  word: string;
  start: number;
  end: number;
  range: Range;
}

interface FallbackWaveRect {
  left: number;
  top: number;
  width: number;
}

export interface InlineEquationRequest {
  initialLatex: string;
  displayMode: boolean;
  fontSize: number;
  color: string;
  selectionRange: TextSelectionRange;
  isEditingExisting: boolean;
}

export interface ActiveInlineEquationSession {
  latex: string;
  displayMode: boolean;
  fontSize: number;
  color: string;
  selectionRange: TextSelectionRange;
  cursor: MathCursor;
  // V1.11.9-6: Subselección AST dentro del editor matemático embebido
  selection?: MathSelectionRange | null;
}

// Interfaz imperativa expuesta para controlar el editor desde barras externas (p. ej. Inspector, cinta de ecuaciones o celdas)
export interface RichTextEditorHandle {
  applyStyle: (
    patch: Partial<TextRunStyle>,
    options?: { restoreFocus?: boolean; recordHistory?: boolean }
  ) => void;
  stepFontSize: (delta: number, options?: { restoreFocus?: boolean }) => void;
  applyAlign: (align: TextAlign, options?: { restoreFocus?: boolean }) => void;
  applyListStyle: (
    listStyle: ParagraphListStyle | 'toggle-bullet' | 'toggle-numbered',
    options?: { restoreFocus?: boolean }
  ) => void;
  insertOrUpdateMath: (
    math: TextRunMath,
    options?: {
      selectionRange?: TextSelectionRange;
      fontSize?: number;
      color?: string;
      restoreFocus?: boolean;
    }
  ) => void;
  // V1.11.9-18: Permite abrir ecuación en tiempo real desde la cinta superior TextRibbonBar
  openInlineEquation: () => void;
  insertInlineEquationSnippet: (snippet: string) => void;
  replaceInlineEquationLatex: (latex: string) => void;
  updateInlineEquationMeta: (patch: {
    fontSize?: number;
    color?: string;
    displayMode?: boolean;
  }) => void;
  jumpNextInlineEquationPlaceholder: () => void;
  finishInlineEquationEditing: (restoreTextCaret?: boolean) => void;
  focusInlineEquationInput: () => void;
  getSelectionSummary: () => SelectionStyleSummary;
  getSelectionRange: () => TextSelectionRange;
  getPlainText: () => string;
  insertTextAt: (
    text: string,
    options?: {
      replaceRange?: TextSelectionRange;
      selectInserted?: boolean;
      restoreFocus?: boolean;
    }
  ) => TextSelectionRange;
  focus: () => void;
  // V1.11.10-1: Controladores de historial interno dentro del editor de texto/celda/ecuación embebida
  undo: () => boolean;
  redo: () => boolean;
  pushCheckpoint: (kind?: EditorHistoryBurstKind) => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
}

export interface RichTextViewerProps {
  paragraphs: RichTextParagraph[];
  defaults: ResolvedTextRunStyle;
  defaultAlign: TextAlign;
  listStyle?: 'none' | 'bullet' | 'numbered';
  backgroundColor?: string;
  autoWidth?: boolean;
  maxAutoWidth?: number;
  resolveColor?: (color: string) => string;
  compactCell?: boolean;
  // V1.11.8-16: Ajustes visuales compactos cuando la celda de tabla es reducida por debajo del tamaño estándar
  compactTight?: boolean;
  compactScale?: number;
  className?: string;
}

interface ParagraphRenderGroup {
  kind: ParagraphListStyle;
  items: Array<{ p: RichTextParagraph; pIdx: number }>;
}

function groupParagraphsForRender(
  paragraphs: RichTextParagraph[],
  fallbackListStyle: ParagraphListStyle
): ParagraphRenderGroup[] {
  const groups: ParagraphRenderGroup[] = [];
  paragraphs.forEach((p, pIdx) => {
    const kind = normalizeListStyle(p?.listStyle, fallbackListStyle);
    const prev = groups[groups.length - 1];
    if (prev && prev.kind === kind && kind !== 'none') {
      prev.items.push({ p, pIdx });
    } else {
      groups.push({ kind, items: [{ p, pIdx }] });
    }
  });
  return groups;
}

function computeListPaddingPx(
  kind: 'bullet' | 'numbered',
  items: Array<{ p: RichTextParagraph }>,
  defaults: ResolvedTextRunStyle,
  scale = 1
): number {
  let maxFs = defaults.fontSize;
  for (const { p } of items) {
    const firstRun = Array.isArray(p?.runs) && p.runs.length > 0 ? p.runs[0] : { text: '' };
    const st = resolveRunStyle(firstRun, defaults);
    if (st.fontSize > maxFs) maxFs = st.fontSize;
  }
  const scaledFs = maxFs * scale;
  if (kind === 'bullet') {
    return Math.max(12, Math.round(scaledFs * 1.45 * 10) / 10);
  }
  const digits = String(Math.max(1, items.length)).length;
  const mult = digits >= 3 ? 2.45 : digits === 2 ? 2.05 : 1.65;
  return Math.max(14, Math.round(scaledFs * mult * 10) / 10);
}

// OPT: 2.6 — Visor memorizado de texto enriquecido por párrafos y tramos (sin edición)
export const RichTextViewer: React.FC<RichTextViewerProps> = React.memo(({
  paragraphs,
  defaults,
  defaultAlign,
  listStyle = 'none',
  backgroundColor = 'transparent',
  autoWidth = false,
  maxAutoWidth = TEXT_AUTO_MAX_WIDTH,
  resolveColor,
  compactCell = false,
  compactTight = false,
  compactScale = 1,
  className = '',
}) => {
  const katexReady = useKatexReady();
  const safeScale =
    typeof compactScale === 'number' && Number.isFinite(compactScale)
      ? Math.max(0.35, Math.min(1, compactScale))
      : 1;
  // V1.11.9-15: Tamaño mínimo 5 px también al escalar visor de celda
  const scaledPx = (px: number) => `${Math.max(5, Math.round(px * safeScale * 10) / 10)}px`;
  const normalized = useMemo(
    () => normalizarContenidoTexto(paragraphs, defaults, defaultAlign, listStyle),
    [paragraphs, defaults, defaultAlign, listStyle]
  );

  const mapColor = useCallback(
    (c: string) => (resolveColor ? resolveColor(c) : c),
    [resolveColor]
  );

  const renderMathHtml = useCallback(
    (latex: string, displayMode: boolean) => {
      void katexReady;
      try {
        return (
          renderKatexToStringLazy(latex || '\\square', {
            displayMode,
            throwOnError: false,
            strict: false,
            trust: false,
          }) ?? renderLatexFallbackHtml(latex)
        );
      } catch {
        return renderLatexFallbackHtml(latex);
      }
    },
    [katexReady]
  );

  const isAllEmpty =
    normalized.length <= 1 &&
    !normalized.some((p) =>
      (p?.runs || []).some((r) => isMathRun(r) || (r.text || '').length > 0)
    );
  const isSingleBlockMathOnly =
    normalized.length === 1 &&
    Array.isArray(normalized[0]?.runs) &&
    normalized[0].runs.length === 1 &&
    isMathRun(normalized[0].runs[0]) &&
    Boolean(normalized[0].runs[0].math?.displayMode);

  const renderParagraphInner = (p: RichTextParagraph) => {
    const safeRuns = Array.isArray(p?.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
    const isEmpty =
      safeRuns.length === 1 && safeRuns[0].text.length === 0 && !isMathRun(safeRuns[0]);
    const firstStyle = resolveRunStyle(safeRuns[0], defaults);
    if (isEmpty) {
      return (
        <span
          data-rt-empty="1"
          style={{
            fontFamily: getTextFontCss(firstStyle.fontFamily),
            fontSize: scaledPx(firstStyle.fontSize),
          }}
        >
          {'\u200B'}
        </span>
      );
    }
    return safeRuns.map((run, rIdx) => {
      const st = resolveRunStyle(run, defaults);
      if (isMathRun(run) && run.math) {
        const isBlockMath = Boolean(run.math.displayMode);
        return (
          <span
            key={rIdx}
            data-rt-math="1"
            className={`katex-canvas-node ${
              isBlockMath
                ? `flex justify-center w-full ${isSingleBlockMathOnly ? 'my-0' : 'my-0.5'}`
                : 'inline-flex align-middle mx-0.5'
            }`}
            style={{
              fontFamily: getTextFontCss(st.fontFamily),
              fontSize: scaledPx(st.fontSize),
              color: mapColor(st.color),
            }}
            dangerouslySetInnerHTML={{
              __html: renderMathHtml(run.math.latex, isBlockMath),
            }}
          />
        );
      }
      const textDeco = [
        st.underline ? 'underline' : '',
        st.strikethrough ? 'line-through' : '',
      ]
        .filter(Boolean)
        .join(' ') || 'none';
      return (
        <span
          key={rIdx}
          data-rt-r={rIdx}
          style={{
            fontFamily: getTextFontCss(st.fontFamily),
            fontSize: scaledPx(st.fontSize),
            fontWeight: st.bold ? 700 : 400,
            fontStyle: st.italic ? 'italic' : 'normal',
            textDecoration: textDeco,
            color: mapColor(st.color),
          }}
        >
          {run.text}
        </span>
      );
    });
  };

  const renderGroups = useMemo(
    () => groupParagraphsForRender(normalized, normalizeListStyle(listStyle, 'none')),
    [normalized, listStyle]
  );

  return (
    <div
      className={`w-full ${compactCell ? 'min-h-0' : 'min-h-full rounded'} ${className}`}
      style={{
        backgroundColor: backgroundColor === 'transparent' ? 'transparent' : backgroundColor,
      }}
    >
      {/* El borde transparente de 2px iguala exactamente la caja del RichTextEditor para evitar saltos al entrar/salir de edición */}
      <div
        data-rt-content-measure="true"
        className={`rt-viewer-surface box-border ${
          compactTight
            ? 'border border-transparent px-0.5 py-0 leading-none'
            : `border-2 border-transparent ${
                compactCell ? 'px-1.5 py-1' : 'p-1.5'
              } leading-snug`
        } overflow-visible select-none whitespace-pre-wrap break-words ${
          autoWidth ? (isAllEmpty ? 'min-w-[64px]' : 'min-w-[24px]') : 'w-full'
        }`}
        style={{
          fontFamily: getTextFontCss(defaults.fontFamily),
          fontSize: scaledPx(defaults.fontSize),
          ...(autoWidth
            ? {
                width: 'fit-content',
                maxWidth: `${maxAutoWidth}px`,
              }
            : {}),
        }}
      >
        {renderGroups.map((group, gIdx) => {
          if (group.kind === 'bullet' || group.kind === 'numbered') {
            const ListTag = group.kind === 'numbered' ? 'ol' : 'ul';
            const padLeft = computeListPaddingPx(group.kind, group.items, defaults, safeScale);
            return (
              <ListTag
                key={`g-${gIdx}`}
                className={group.kind === 'numbered' ? 'rt-list-ol' : 'rt-list-ul'}
                style={{ paddingLeft: `${padLeft}px` }}
              >
                {group.items.map(({ p, pIdx }) => {
                  const visualAlign = normalizeTextAlign(p?.align, defaultAlign);
                  const safeRuns =
                    Array.isArray(p?.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
                  const firstStyle = resolveRunStyle(safeRuns[0], defaults);
                  const firstTextRun = safeRuns.find((r) => !isMathRun(r));
                  const markerStyle = firstTextRun
                    ? resolveRunStyle(firstTextRun, defaults)
                    : firstStyle;
                  return (
                    <li
                      key={pIdx}
                      data-rt-p={pIdx}
                      data-list-style={group.kind}
                      data-rt-align={visualAlign}
                      style={
                        {
                          margin: 0,
                          padding: 0,
                          textAlign: visualAlign,
                          textAlignLast: visualAlign === 'justify' ? 'left' : undefined,
                          minHeight: compactTight ? '1em' : '1.35em',
                          color: mapColor(markerStyle.color),
                          fontFamily: getTextFontCss(firstStyle.fontFamily),
                          fontSize: scaledPx(firstStyle.fontSize),
                          '--rt-prefix-font': getTextFontCss(markerStyle.fontFamily),
                          '--rt-prefix-size': scaledPx(markerStyle.fontSize),
                          '--rt-prefix-color': mapColor(markerStyle.color),
                        } as React.CSSProperties
                      }
                    >
                      {renderParagraphInner(p)}
                    </li>
                  );
                })}
              </ListTag>
            );
          }

          const { p, pIdx } = group.items[0];
          const visualAlign = normalizeTextAlign(p?.align, defaultAlign);
          return (
            <div
              key={pIdx}
              data-rt-p={pIdx}
              data-list-style="none"
              data-rt-align={visualAlign}
              style={{
                margin: 0,
                padding: 0,
                textAlign: visualAlign,
                textAlignLast: visualAlign === 'justify' ? 'left' : undefined,
                minHeight: compactTight ? '1em' : '1.35em',
              }}
            >
              {renderParagraphInner(p)}
            </div>
          );
        })}
      </div>
    </div>
  );
});


export interface RichTextEditorProps {
  paragraphs: RichTextParagraph[];
  defaults: ResolvedTextRunStyle;
  defaultAlign: TextAlign;
  listStyle?: 'none' | 'bullet' | 'numbered';
  backgroundColor?: string;
  autoWidth?: boolean;
  maxAutoWidth?: number;
  lang?: SpellcheckLanguage;
  spellcheckEnabled?: boolean;
  showToolbar?: boolean;
  showListControls?: boolean;
  showDoneButton?: boolean;
  autoFocus?: boolean;
  selectAllOnFocus?: boolean;
  placeholderDefaultsToSelectAll?: string[];
  resolveColor?: (color: string) => string;
  onChangeParagraphs: (nextParagraphs: RichTextParagraph[], recordHistory: boolean) => void;
  onPushParagraphsSnapshot?: (snapshotParagraphs: RichTextParagraph[]) => void;
  onChangeListStyle?: (nextListStyle: 'none' | 'bullet' | 'numbered') => void;
  onChangeLang?: (nextLang: SpellcheckLanguage) => void;
  onSelectionSummaryChange?: (summary: SelectionStyleSummary) => void;
  onAutoHeightChange?: (requiredHeight: number) => void;
  onAutoSizeChange?: (size: { width?: number; height: number }) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onFinish?: () => void;
  onRequestEquationEditor?: (req: InlineEquationRequest) => void;
  onActiveInlineEquationChange?: (session: ActiveInlineEquationSession | null) => void;
  // Opciones cuando el editor corre embebido dentro de una celda de tabla
  compactCell?: boolean;
  onTableCellKeyDown?: (
    e: React.KeyboardEvent<HTMLDivElement>,
    info: {
      atStart: boolean;
      atEnd: boolean;
      hasSelection: boolean;
      flush: () => RichTextParagraph[];
    }
  ) => boolean;
  onTablePaste?: (plain: string, html: string) => boolean;
  className?: string;
}

// Compara dos resúmenes para evitar actualizaciones redundantes o bucles de render
function summariesEqual(a: SelectionStyleSummary | null, b: SelectionStyleSummary): boolean {
  if (!a) return false;
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strikethrough === b.strikethrough &&
    a.fontSize === b.fontSize &&
    String(a.color).toLowerCase() === String(b.color).toLowerCase() &&
    a.fontFamily === b.fontFamily &&
    a.align === b.align &&
    a.listStyle === b.listStyle &&
    a.isCollapsed === b.isCollapsed
  );
}

// Obtiene en orden de documento los bloques de párrafo (incluyendo <li> dentro de <ul>/<ol>)
function getEditableBlockElements(container: HTMLElement): HTMLElement[] {
  const blocks: HTMLElement[] = [];
  for (let i = 0; i < container.childNodes.length; i++) {
    const ch = container.childNodes[i];
    if (ch.nodeType !== 1) continue;
    const el = ch as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'UL' || tag === 'OL') {
      for (let j = 0; j < el.childNodes.length; j++) {
        const sub = el.childNodes[j];
        if (sub.nodeType !== 1) continue;
        const subEl = sub as HTMLElement;
        const subTag = subEl.tagName.toUpperCase();
        if (
          subEl.hasAttribute('data-rt-p') ||
          subTag === 'LI' ||
          subTag === 'DIV' ||
          subTag === 'P'
        ) {
          blocks.push(subEl);
        }
      }
    } else if (
      el.hasAttribute('data-rt-p') ||
      tag === 'DIV' ||
      tag === 'P' ||
      tag === 'LI'
    ) {
      blocks.push(el);
    }
  }
  return blocks;
}

// Genera firma estable para comparar si el contenido o formato visual cambió externamente
function buildParagraphsSignature(
  paragraphs: RichTextParagraph[],
  defaultAlign: TextAlign,
  listStyle: string,
  autoWidth: boolean
): string {
  return JSON.stringify({ paragraphs, defaultAlign, listStyle, autoWidth });
}

// Verifica de forma segura si un nodo pertenece al contenedor activo
function isNodeInsideContainer(container: HTMLElement | null, node: Node | null): boolean {
  if (!container || !node) return false;
  try {
    return container === node || container.contains(node);
  } catch {
    return false;
  }
}

// Limpia el subrayado nativo de CSS Custom Highlight API sin tocar el DOM editable
function clearCssSpellHighlight(): void {
  try {
    const cssObj =
      typeof CSS !== 'undefined'
        ? (CSS as unknown as { highlights?: Map<string, unknown> })
        : null;
    cssObj?.highlights?.delete(SPELL_HIGHLIGHT_NAME);
  } catch {
    // Ignorar si la API no existe
  }
}

// Lee nodos de texto dentro del DOM del editor y construye Ranges sobre palabras mal escritas sin modificar el DOM
function collectSpellcheckRangesFromDom(
  container: HTMLElement,
  lang: SpellcheckLanguage
): MisspelledDomEntry[] {
  const entries: MisspelledDomEntry[] = [];
  const blockNodes = getEditableBlockElements(container);

  const blocks = blockNodes.length > 0 ? blockNodes : [container];
  let flatCursor = 0;

  for (let bIdx = 0; bIdx < blocks.length; bIdx++) {
    const blk = blocks[bIdx];
    const textSegments: { node: Text; start: number; end: number }[] = [];
    let blkText = '';

    const walkText = (node: Node) => {
      if (node.nodeType === 3) {
        const raw = node.textContent || '';
        const cleaned = raw.replace(/\u200B/g, '').replace(/\u00a0/g, ' ');
        if (raw.length > 0) {
          textSegments.push({
            node: node as Text,
            start: blkText.length,
            end: blkText.length + cleaned.length,
          });
          blkText += cleaned;
        }
        return;
      }
      if (node.nodeType !== 1) return;
      const el = node as HTMLElement;
      if (el.getAttribute('data-rt-br') === '1') return;
      if (el.getAttribute('data-rt-math') === '1') {
        blkText += INLINE_MATH_PLACEHOLDER;
        return;
      }
      for (let i = 0; i < el.childNodes.length; i++) {
        walkText(el.childNodes[i]);
      }
    };

    walkText(blk);

    if (blkText.length > 0) {
      const misspelled = findMisspelledTokens(blkText, lang);
      for (const tk of misspelled) {
        let startNode: Text | null = null;
        let startOffset = 0;
        let endNode: Text | null = null;
        let endOffset = 0;

        for (const seg of textSegments) {
          if (!startNode && tk.start >= seg.start && tk.start < seg.end) {
            startNode = seg.node;
            startOffset = tk.start - seg.start;
          }
          if (tk.end > seg.start && tk.end <= seg.end) {
            endNode = seg.node;
            endOffset = tk.end - seg.start;
            break;
          }
        }

        if (startNode && endNode) {
          try {
            const range = document.createRange();
            const safeStart = Math.min(startOffset, (startNode.textContent || '').length);
            const safeEnd = Math.min(endOffset, (endNode.textContent || '').length);
            range.setStart(startNode, safeStart);
            range.setEnd(endNode, safeEnd);
            if (!range.collapsed) {
              entries.push({
                word: tk.word,
                start: flatCursor + tk.start,
                end: flatCursor + tk.end,
                range,
              });
            }
          } catch {
            // Omitir rango transitorio inválido
          }
        }
      }
    }

    flatCursor += blkText.length + 1; // +1 por salto de línea entre párrafos
  }

  return entries;
}

// Lee el estilo de un elemento inline del DOM (soporta spans propios y etiquetas creadas por el navegador)
function readStyleFromElement(
  el: HTMLElement,
  parentStyle: ResolvedTextRunStyle
): ResolvedTextRunStyle {
  const tag = el.tagName.toUpperCase();
  const dataBold = el.getAttribute('data-bold');
  const dataItalic = el.getAttribute('data-italic');
  const dataUnderline = el.getAttribute('data-underline');
  const dataStrike = el.getAttribute('data-strikethrough');
  const dataSize = el.getAttribute('data-font-size');
  const dataColor = el.getAttribute('data-color');
  const dataFont = el.getAttribute('data-font-family');

  let bold =
    dataBold !== null
      ? dataBold === '1'
      : parentStyle.bold || tag === 'B' || tag === 'STRONG';
  let italic =
    dataItalic !== null
      ? dataItalic === '1'
      : parentStyle.italic || tag === 'I' || tag === 'EM';
  let underline =
    dataUnderline !== null
      ? dataUnderline === '1'
      : parentStyle.underline || tag === 'U' || tag === 'INS';
  let strikethrough =
    dataStrike !== null
      ? dataStrike === '1'
      : parentStyle.strikethrough || tag === 'S' || tag === 'STRIKE' || tag === 'DEL';

  if (dataBold === null && el.style.fontWeight) {
    const fw = el.style.fontWeight.toLowerCase();
    const n = Number.parseInt(fw, 10);
    if (fw === 'bold' || (!Number.isNaN(n) && n >= 600)) bold = true;
    else if (fw === 'normal' || (!Number.isNaN(n) && n < 500)) bold = false;
  }
  if (dataItalic === null && el.style.fontStyle) {
    italic = el.style.fontStyle === 'italic' || el.style.fontStyle === 'oblique';
  }
  if (dataUnderline === null && el.style.textDecoration) {
    underline = el.style.textDecoration.includes('underline');
  }
  if (dataStrike === null && el.style.textDecoration) {
    strikethrough = el.style.textDecoration.includes('line-through');
  }

  const fontSize =
    dataSize !== null
      ? sanitizeStoredFontSize(Number(dataSize), parentStyle.fontSize)
      : el.style.fontSize
      ? sanitizeStoredFontSize(Number.parseFloat(el.style.fontSize), parentStyle.fontSize)
      : parentStyle.fontSize;

  const color =
    dataColor && dataColor.trim()
      ? dataColor.trim()
      : parentStyle.color;

  const fontFamily =
    dataFont && dataFont.trim()
      ? (dataFont as TextFontFamily)
      : parentStyle.fontFamily;

  return resolveRunStyle(
    { bold, italic, underline, strikethrough, fontSize, color, fontFamily },
    parentStyle
  );
}

// Lee párrafos y tramos directamente del DOM no controlado sin perder estilo, alineación ni tipo de lista
function readParagraphsFromEditableDom(
  container: HTMLElement,
  defaults: ResolvedTextRunStyle,
  defaultAlign: TextAlign,
  emptyFallbackStyle?: ResolvedTextRunStyle,
  defaultListStyle: ParagraphListStyle = 'none'
): RichTextParagraph[] {
  const safeDefaults = resolveRunStyle(defaults, defaults);
  const safeEmptyStyle = emptyFallbackStyle
    ? resolveRunStyle(emptyFallbackStyle, safeDefaults)
    : safeDefaults;
  const safeDefaultAlign = normalizeTextAlign(defaultAlign, 'left');
  const safeDefaultList = normalizeListStyle(defaultListStyle, 'none');
  const blockEntries: Array<{ el: HTMLElement; listStyle: ParagraphListStyle }> = [];
  let looseNodes: Node[] = [];

  const flushLooseNodes = () => {
    if (looseNodes.length === 0) return;
    const wrapper = document.createElement('div');
    looseNodes.forEach((n) => wrapper.appendChild(n.cloneNode(true)));
    blockEntries.push({ el: wrapper, listStyle: 'none' });
    looseNodes = [];
  };

  const collectRunsFromNode = (
    node: Node,
    inherited: ResolvedTextRunStyle,
    out: TextRun[]
  ) => {
    if (node.nodeType === 3) {
      const txt = (node.textContent || '')
        .replace(/\u200B/g, '')
        .replace(/\u00a0/g, ' ');
      if (txt.length > 0) {
        out.push({ text: txt, ...inherited });
      }
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'BR') return;

    if (el.getAttribute('data-rt-math') === '1') {
      const nextStyle = readStyleFromElement(el, inherited);
      const latex = el.getAttribute('data-latex') ?? '';
      const displayMode = el.getAttribute('data-display') === '1';
      out.push({
        text: INLINE_MATH_PLACEHOLDER,
        ...nextStyle,
        math: { latex, ...(displayMode ? { displayMode: true } : {}) },
      });
      return;
    }

    const nextStyle = readStyleFromElement(el, inherited);
    for (let i = 0; i < el.childNodes.length; i++) {
      collectRunsFromNode(el.childNodes[i], nextStyle, out);
    }
  };

  for (let i = 0; i < container.childNodes.length; i++) {
    const child = container.childNodes[i];
    if (child.nodeType === 1) {
      const el = child as HTMLElement;
      const tag = el.tagName.toUpperCase();
      if (tag === 'UL' || tag === 'OL') {
        flushLooseNodes();
        const containerList: ParagraphListStyle = tag === 'OL' ? 'numbered' : 'bullet';
        for (let j = 0; j < el.childNodes.length; j++) {
          const sub = el.childNodes[j];
          if (sub.nodeType !== 1) continue;
          const subEl = sub as HTMLElement;
          const subTag = subEl.tagName.toUpperCase();
          if (
            subEl.hasAttribute('data-rt-p') ||
            subTag === 'LI' ||
            subTag === 'DIV' ||
            subTag === 'P'
          ) {
            const lsAttr = subEl.getAttribute('data-list-style');
            const ls = lsAttr
              ? normalizeListStyle(lsAttr, containerList)
              : containerList;
            blockEntries.push({ el: subEl, listStyle: ls });
          }
        }
        continue;
      }
      if (el.hasAttribute('data-rt-p') || tag === 'DIV' || tag === 'P' || tag === 'LI') {
        flushLooseNodes();
        const lsAttr = el.getAttribute('data-list-style');
        const ls = lsAttr
          ? normalizeListStyle(lsAttr, 'none')
          : tag === 'LI'
          ? 'bullet'
          : 'none';
        blockEntries.push({ el, listStyle: ls });
        continue;
      }
    }
    looseNodes.push(child);
  }

  const parsed: RichTextParagraph[] = [];

  for (const { el: block, listStyle: blkListStyle } of blockEntries) {
    const alignAttr =
      block.getAttribute('data-rt-align') || block.style.textAlign || safeDefaultAlign;
    const align = normalizeTextAlign(alignAttr, safeDefaultAlign);
    const runs: TextRun[] = [];
    collectRunsFromNode(block, safeDefaults, runs);
    if (runs.length === 0) {
      const firstSpan = block.querySelector('[data-rt-r]') as HTMLElement | null;
      const emptyStyle = firstSpan
        ? readStyleFromElement(firstSpan, safeEmptyStyle)
        : safeEmptyStyle;
      runs.push({ text: '', ...emptyStyle });
    }
    parsed.push({ align, listStyle: blkListStyle, runs });
  }

  if (looseNodes.length > 0) {
    const runs: TextRun[] = [];
    for (const n of looseNodes) {
      collectRunsFromNode(n, safeDefaults, runs);
    }
    parsed.push({
      align: safeDefaultAlign,
      listStyle: 'none',
      runs: runs.length > 0 ? runs : [{ text: '', ...safeEmptyStyle }],
    });
  }

  return normalizeParagraphs(parsed, safeEmptyStyle, safeDefaultAlign, safeDefaultList);
}

// Mide la longitud lógica en el modelo de un nodo DOM (tratando cada ecuación embebida como 1 carácter atómico)
function measureDomNodeLength(node: Node): number {
  if (node.nodeType === 3) {
    return (node.textContent || '').replace(/\u200B/g, '').replace(/\u00a0/g, ' ').length;
  }
  if (node.nodeType !== 1) return 0;
  const el = node as HTMLElement;
  if (el.getAttribute('data-rt-br') === '1') return 0;
  if (el.getAttribute('data-rt-math') === '1') return 1;
  let sum = 0;
  for (let i = 0; i < el.childNodes.length; i++) {
    sum += measureDomNodeLength(el.childNodes[i]);
  }
  return sum;
}

function measureOffsetBeforePoint(
  root: Node,
  targetNode: Node,
  targetOffset: number
): { found: boolean; count: number } {
  if (root === targetNode) {
    if (root.nodeType === 3) {
      const sliced = (root.textContent || '')
        .slice(0, targetOffset)
        .replace(/\u200B/g, '')
        .replace(/\u00a0/g, ' ');
      return { found: true, count: sliced.length };
    }
    if (root.nodeType === 1 && (root as HTMLElement).getAttribute('data-rt-math') === '1') {
      return { found: true, count: targetOffset > 0 ? 1 : 0 };
    }
    let acc = 0;
    const limit = Math.min(targetOffset, root.childNodes.length);
    for (let i = 0; i < limit; i++) {
      acc += measureDomNodeLength(root.childNodes[i]);
    }
    return { found: true, count: acc };
  }
  // V1.11.10-6: Si un nodo de texto no es el destino, sumar toda su longitud antes de seguir con el siguiente span
  if (root.nodeType === 3) {
    return {
      found: false,
      count: measureDomNodeLength(root),
    };
  }
  if (root.nodeType === 1) {
    const el = root as HTMLElement;
    if (el.getAttribute('data-rt-br') === '1') {
      return { found: el.contains(targetNode), count: 0 };
    }
    if (el.getAttribute('data-rt-math') === '1') {
      if (el.contains(targetNode)) {
        return { found: true, count: 1 };
      }
      return { found: false, count: 1 };
    }
  }
  let acc = 0;
  for (let i = 0; i < root.childNodes.length; i++) {
    const res = measureOffsetBeforePoint(root.childNodes[i], targetNode, targetOffset);
    acc += res.count;
    if (res.found) return { found: true, count: acc };
  }
  return { found: false, count: acc };
}

// Lee el rango lineal [start, end] de la selección de forma segura (nunca lanza aunque rangeCount sea 0 o esté fuera)
function readDomSelectionRange(
  container: HTMLElement | null,
  fallbackParagraphs: RichTextParagraph[]
): TextSelectionRange | null {
  try {
    if (!container || typeof window === 'undefined' || !window.getSelection) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;

    const range = sel.getRangeAt(0);
    if (!range) return null;

    const anchorNode = sel.anchorNode || range.startContainer;
    const focusNode = sel.focusNode || range.endContainer;
    if (
      !isNodeInsideContainer(container, anchorNode) ||
      !isNodeInsideContainer(container, focusNode)
    ) {
      return null;
    }

    const getOffsetForPoint = (targetNode: Node, targetOffset: number): number => {
      const pBlocks = getEditableBlockElements(container);
      const activeBlocks = pBlocks.length > 0 ? pBlocks : [container];

      if (
        targetNode === container ||
        (targetNode.nodeType === 1 &&
          ((targetNode as HTMLElement).tagName.toUpperCase() === 'UL' ||
            (targetNode as HTMLElement).tagName.toUpperCase() === 'OL'))
      ) {
        const parentEl = targetNode as HTMLElement;
        const limit = Math.min(targetOffset, parentEl.childNodes.length);
        let targetChild: Node | null =
          limit < parentEl.childNodes.length ? parentEl.childNodes[limit] : null;
        if (!targetChild && parentEl !== container) {
          const nextSibling = parentEl.nextSibling;
          targetChild = nextSibling;
        }
        let totalBefore = 0;
        for (let i = 0; i < activeBlocks.length; i++) {
          const blk = activeBlocks[i];
          if (targetChild && (blk === targetChild || blk.contains(targetChild) || targetChild.contains(blk))) {
            return totalBefore;
          }
          if (i > 0) totalBefore += 1;
          totalBefore += measureDomNodeLength(blk);
        }
        return totalBefore;
      }

      let total = 0;
      for (let i = 0; i < activeBlocks.length; i++) {
        const blk = activeBlocks[i];
        if (i > 0) total += 1;
        if (blk === targetNode || blk.contains(targetNode)) {
          return total + measureOffsetBeforePoint(blk, targetNode, targetOffset).count;
        }
        total += measureDomNodeLength(blk);
      }

      const fallbackLen = paragraphsToPlainText(fallbackParagraphs).length;
      return Math.min(total, fallbackLen);
    };

    const a = getOffsetForPoint(anchorNode!, sel.anchorOffset);
    const f = getOffsetForPoint(focusNode!, sel.focusOffset);
    return { start: Math.min(a, f), end: Math.max(a, f) };
  } catch {
    return null;
  }
}

// V1.11.11: Lee selección con dirección (anchor -> focus) para soportar Shift+Flechas al cruzar chips matemáticos
function readDomDirectionalSelection(
  container: HTMLElement | null,
  fallbackParagraphs: RichTextParagraph[]
): { start: number; end: number; anchor: number; focus: number } | null {
  try {
    if (!container || typeof window === 'undefined' || !window.getSelection) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!range) return null;
    const anchorNode = sel.anchorNode || range.startContainer;
    const focusNode = sel.focusNode || range.endContainer;
    if (
      !isNodeInsideContainer(container, anchorNode) ||
      !isNodeInsideContainer(container, focusNode)
    ) {
      return null;
    }

    const getOffsetForPoint = (targetNode: Node, targetOffset: number): number => {
      const pBlocks = getEditableBlockElements(container);
      const activeBlocks = pBlocks.length > 0 ? pBlocks : [container];

      if (
        targetNode === container ||
        (targetNode.nodeType === 1 &&
          ((targetNode as HTMLElement).tagName.toUpperCase() === 'UL' ||
            (targetNode as HTMLElement).tagName.toUpperCase() === 'OL'))
      ) {
        const parentEl = targetNode as HTMLElement;
        const limit = Math.min(targetOffset, parentEl.childNodes.length);
        let targetChild: Node | null =
          limit < parentEl.childNodes.length ? parentEl.childNodes[limit] : null;
        if (!targetChild && parentEl !== container) {
          targetChild = parentEl.nextSibling;
        }
        let totalBefore = 0;
        for (let i = 0; i < activeBlocks.length; i++) {
          const blk = activeBlocks[i];
          if (targetChild && (blk === targetChild || blk.contains(targetChild) || targetChild.contains(blk))) {
            return totalBefore;
          }
          if (i > 0) totalBefore += 1;
          totalBefore += measureDomNodeLength(blk);
        }
        return totalBefore;
      }

      let total = 0;
      for (let i = 0; i < activeBlocks.length; i++) {
        const blk = activeBlocks[i];
        if (i > 0) total += 1;
        if (blk === targetNode || blk.contains(targetNode)) {
          return total + measureOffsetBeforePoint(blk, targetNode, targetOffset).count;
        }
        total += measureDomNodeLength(blk);
      }

      const fallbackLen = paragraphsToPlainText(fallbackParagraphs).length;
      return Math.min(total, fallbackLen);
    };

    const anchor = getOffsetForPoint(anchorNode!, sel.anchorOffset);
    const focus = getOffsetForPoint(focusNode!, sel.focusOffset);
    return {
      start: Math.min(anchor, focus),
      end: Math.max(anchor, focus),
      anchor,
      focus,
    };
  } catch {
    return null;
  }
}

// V1.11.11: Resuelve el estilo de texto (preservando color original del cuadro/párrafo) alrededor de ecuaciones inline
function getTextStyleForMathBoundary(
  paragraphs: RichTextParagraph[],
  flatOffset: number,
  defaults: ResolvedTextRunStyle,
  fallbackStyle?: ResolvedTextRunStyle
): ResolvedTextRunStyle {
  const pos = flatOffsetToParagraphPos(paragraphs, flatOffset);
  const p = paragraphs[pos.paragraphIndex];
  const fallback = resolveRunStyle(fallbackStyle ?? defaults, defaults);
  if (!p || !Array.isArray(p.runs) || p.runs.length === 0) return fallback;

  let acc = 0;
  let nearestBefore: TextRun | null = null;
  let nearestAfter: TextRun | null = null;
  for (const r of p.runs) {
    const rStart = acc;
    const rEnd = acc + r.text.length;
    acc = rEnd;
    if (!isMathRun(r)) {
      if (pos.localOffset >= rStart && pos.localOffset <= rEnd && r.text.length > 0) {
        return resolveRunStyle(r, defaults);
      }
      if (rEnd <= pos.localOffset) {
        nearestBefore = r;
      } else if (!nearestAfter && rStart >= pos.localOffset) {
        nearestAfter = r;
      }
    }
  }
  if (nearestBefore) return resolveRunStyle(nearestBefore, defaults);
  if (nearestAfter) return resolveRunStyle(nearestAfter, defaults);

  // Si el párrafo solo contiene ecuaciones, buscar tramo de texto en párrafos cercanos
  for (let i = pos.paragraphIndex - 1; i >= 0; i--) {
    const nonMath = (paragraphs[i]?.runs || []).find((r) => !isMathRun(r));
    if (nonMath) return resolveRunStyle(nonMath, defaults);
  }
  for (let i = pos.paragraphIndex + 1; i < paragraphs.length; i++) {
    const nonMath = (paragraphs[i]?.runs || []).find((r) => !isMathRun(r));
    if (nonMath) return resolveRunStyle(nonMath, defaults);
  }
  return fallback;
}

// V1.11.11: Detecta si el cursor está inmediatamente antes o después de un run matemático atómico
function getMathBoundaryInfo(
  paragraphs: RichTextParagraph[],
  flatOffset: number
): {
  beforeIsMath: boolean;
  afterIsMath: boolean;
  paragraphIndex: number;
  localOffset: number;
  paragraphLength: number;
} {
  const pos = flatOffsetToParagraphPos(paragraphs, flatOffset);
  const p = paragraphs[pos.paragraphIndex];
  if (!p || !Array.isArray(p.runs)) {
    return {
      beforeIsMath: false,
      afterIsMath: false,
      paragraphIndex: pos.paragraphIndex,
      localOffset: pos.localOffset,
      paragraphLength: 0,
    };
  }
  let acc = 0;
  let beforeIsMath = false;
  let afterIsMath = false;
  for (const r of p.runs) {
    const len = r.text.length;
    if (isMathRun(r)) {
      if (pos.localOffset === acc + 1) beforeIsMath = true;
      if (pos.localOffset === acc) afterIsMath = true;
    }
    acc += len;
  }
  return {
    beforeIsMath,
    afterIsMath,
    paragraphIndex: pos.paragraphIndex,
    localOffset: pos.localOffset,
    paragraphLength: acc,
  };
}

// V1.11.11: Elimina anclas vacías previas o promueve anclas que ya recibieron caracteres reales
function cleanupCaretAnchors(container: HTMLElement): void {
  const anchors = Array.from(container.querySelectorAll<HTMLElement>('[data-rt-caret-anchor="1"]'));
  for (const anchor of anchors) {
    const raw = anchor.textContent || '';
    const clean = raw.replace(/\u200B/g, '');
    if (clean.length === 0) {
      anchor.remove();
    } else {
      anchor.removeAttribute('data-rt-caret-anchor');
      if (raw.includes('\u200B')) {
        const walker = document.createTreeWalker(anchor, NodeFilter.SHOW_TEXT);
        let t = walker.nextNode() as Text | null;
        while (t) {
          if ((t.textContent || '').includes('\u200B')) {
            t.textContent = (t.textContent || '').replace(/\u200B/g, '');
          }
          t = walker.nextNode() as Text | null;
        }
      }
    }
  }
}

// V1.11.11: Crea un span editable ancla con el estilo/color exacto del texto para evitar nodos desnudos junto a .rt-math-chip
function createStyledCaretAnchorSpan(
  style: ResolvedTextRunStyle,
  resolveColor?: (c: string) => string
): HTMLSpanElement {
  const mapColor = (c: string) => (resolveColor ? resolveColor(c) : c);
  const span = document.createElement('span');
  span.setAttribute('data-rt-r', 'anchor');
  span.setAttribute('data-rt-caret-anchor', '1');
  span.setAttribute('data-bold', style.bold ? '1' : '0');
  span.setAttribute('data-italic', style.italic ? '1' : '0');
  span.setAttribute('data-underline', style.underline ? '1' : '0');
  span.setAttribute('data-strikethrough', style.strikethrough ? '1' : '0');
  span.setAttribute('data-font-size', String(style.fontSize));
  span.setAttribute('data-color', style.color);
  span.setAttribute('data-font-family', style.fontFamily);

  span.style.fontFamily = getTextFontCss(style.fontFamily);
  span.style.fontSize = `${style.fontSize}px`;
  span.style.fontWeight = style.bold ? '700' : '400';
  span.style.fontStyle = style.italic ? 'italic' : 'normal';
  span.style.textDecoration =
    [style.underline ? 'underline' : '', style.strikethrough ? 'line-through' : '']
      .filter(Boolean)
      .join(' ') || 'none';
  span.style.color = mapColor(style.color);
  span.appendChild(document.createTextNode('\u200B'));
  return span;
}

// Restaura la selección del navegador a partir de offsets lineales [start, end] de forma segura
function writeDomSelectionRange(
  container: HTMLElement | null,
  paragraphs: RichTextParagraph[],
  start: number,
  end: number,
  anchorStyle?: ResolvedTextRunStyle,
  resolveColor?: (c: string) => string,
  directional?: { anchor: number; focus: number }
): void {
  try {
    if (!container || typeof window === 'undefined' || !window.getSelection) return;
    const sel = window.getSelection();
    if (!sel) return;

    // V1.11.11: Limpia anclas de cursor anteriores para no acumular \u200B huérfanos
    cleanupCaretAnchors(container);

    const findEdgeTextNode = (node: Node | null, atEnd: boolean): Text | null => {
      if (!node) return null;
      if (node.nodeType === 3) return node as Text;
      if (node.nodeType !== 1) return null;
      const el = node as HTMLElement;
      if (el.getAttribute('data-rt-math') === '1' || el.getAttribute('data-rt-br') === '1') {
        return null;
      }
      const list: Text[] = [];
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let cur = walker.nextNode() as Text | null;
      while (cur) {
        if (!cur.parentElement?.closest('[data-rt-math="1"]')) {
          list.push(cur);
        }
        cur = walker.nextNode() as Text | null;
      }
      if (list.length === 0) return null;
      return atEnd ? list[list.length - 1] : list[0];
    };

    const findTextPointInside = (
      node: Node,
      targetCleanOffset: number
    ): { node: Node; offset: number } | null => {
      if (node.nodeType === 3) {
        const raw = node.textContent || '';
        let cleanCount = 0;
        let rawOffset = 0;
        while (rawOffset < raw.length && cleanCount < targetCleanOffset) {
          if (raw[rawOffset] !== '\u200B') cleanCount++;
          rawOffset++;
        }
        return { node, offset: rawOffset };
      }
      if (node.nodeType !== 1) return null;
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      let cur = walker.nextNode() as Text | null;
      let remaining = targetCleanOffset;
      let lastText: Text | null = null;
      while (cur) {
        if (!cur.parentElement?.closest('[data-rt-math="1"]')) {
          lastText = cur;
          const cleanLen = (cur.textContent || '').replace(/\u200B/g, '').length;
          if (remaining <= cleanLen) {
            return findTextPointInside(cur, remaining);
          }
          remaining -= cleanLen;
        }
        cur = walker.nextNode() as Text | null;
      }
      if (lastText) {
        return { node: lastText, offset: (lastText.textContent || '').length };
      }
      return null;
    };

    const isCollapsed = start === end && !directional;

    const findPoint = (
      flatOffset: number,
      allowCreateAnchor: boolean
    ): { node: Node; offset: number } | null => {
      const pos = flatOffsetToParagraphPos(paragraphs, flatOffset);
      const pEl = container.querySelector(`[data-rt-p="${pos.paragraphIndex}"]`) as HTMLElement | null;
      if (!pEl) return null;

      const childNodes = Array.from(pEl.childNodes);
      if (childNodes.length === 0) return { node: pEl, offset: 0 };

      let acc = 0;
      for (let cIdx = 0; cIdx < childNodes.length; cIdx++) {
        const child = childNodes[cIdx];
        const isMathEl =
          child.nodeType === 1 && (child as HTMLElement).getAttribute('data-rt-math') === '1';

        if (isMathEl) {
          if (pos.localOffset <= acc) {
            const prev = cIdx > 0 ? childNodes[cIdx - 1] : null;
            if (
              prev &&
              !(prev.nodeType === 1 && (prev as HTMLElement).getAttribute('data-rt-math') === '1')
            ) {
              const prevTxt = findEdgeTextNode(prev, true);
              if (prevTxt) {
                return { node: prevTxt, offset: (prevTxt.textContent || '').length };
              }
            }
            if (allowCreateAnchor && anchorStyle) {
              const anchorSpan = createStyledCaretAnchorSpan(anchorStyle, resolveColor);
              pEl.insertBefore(anchorSpan, child);
              return { node: anchorSpan.firstChild!, offset: 1 };
            }
            return { node: pEl, offset: cIdx };
          }
          if (pos.localOffset === acc + 1) {
            const next = cIdx + 1 < childNodes.length ? childNodes[cIdx + 1] : null;
            if (
              next &&
              !(next.nodeType === 1 && (next as HTMLElement).getAttribute('data-rt-math') === '1')
            ) {
              const nextTxt = findEdgeTextNode(next, false);
              if (nextTxt) {
                return { node: nextTxt, offset: 0 };
              }
            }
            if (allowCreateAnchor && anchorStyle) {
              const anchorSpan = createStyledCaretAnchorSpan(anchorStyle, resolveColor);
              pEl.insertBefore(anchorSpan, child.nextSibling);
              return { node: anchorSpan.firstChild!, offset: 1 };
            }
            return { node: pEl, offset: cIdx + 1 };
          }
          acc += 1;
          continue;
        }

        const cleanLen = measureDomNodeLength(child);
        if (cleanLen > 0 && pos.localOffset <= acc + cleanLen) {
          const pt = findTextPointInside(child, Math.max(0, pos.localOffset - acc));
          if (pt) return pt;
        } else if (cleanLen === 0 && pos.localOffset <= acc) {
          if (child.nodeType === 1) {
            const txt = findEdgeTextNode(child, false);
            if (txt) return { node: txt, offset: (txt.textContent || '').length };
            return { node: child, offset: 0 };
          }
          return { node: child, offset: 0 };
        }
        acc += cleanLen;
      }

      const lastChild = pEl.lastChild;
      if (
        lastChild &&
        lastChild.nodeType === 1 &&
        (lastChild as HTMLElement).getAttribute('data-rt-math') === '1'
      ) {
        if (allowCreateAnchor && anchorStyle) {
          const anchorSpan = createStyledCaretAnchorSpan(anchorStyle, resolveColor);
          pEl.appendChild(anchorSpan);
          return { node: anchorSpan.firstChild!, offset: 1 };
        }
        return { node: pEl, offset: pEl.childNodes.length };
      }
      const lastTxt = findEdgeTextNode(lastChild, true);
      if (lastTxt) {
        return { node: lastTxt, offset: (lastTxt.textContent || '').length };
      }
      return lastChild && lastChild.nodeType === 1
        ? { node: lastChild, offset: 0 }
        : { node: pEl, offset: 0 };
    };

    if (directional && typeof sel.setBaseAndExtent === 'function') {
      const aPt = findPoint(directional.anchor, false);
      const fPt = findPoint(directional.focus, false);
      if (!aPt || !fPt) return;
      sel.setBaseAndExtent(aPt.node, aPt.offset, fPt.node, fPt.offset);
      return;
    }

    const sPt = findPoint(Math.min(start, end), isCollapsed);
    const ePt = isCollapsed ? sPt : findPoint(Math.max(start, end), false);
    if (!sPt || !ePt) return;

    const range = document.createRange();
    range.setStart(sPt.node, sPt.offset);
    range.setEnd(ePt.node, ePt.offset);
    sel.removeAllRanges();
    sel.addRange(range);
  } catch {
    // Ignorar error transitorio si el nodo fue reemplazado
  }
}

// Renderiza el HTML KaTeX de un tramo matemático (estático o interactivo con cursor y selección viva)
function renderInlineMathSpanHtml(
  latex: string,
  isBlockMath: boolean,
  activeCursor: MathCursor | null,
  activeSelection?: MathSelectionRange | null
): string {
  if (activeCursor) {
    return renderInteractiveEquationHtml(
      latex || '\\square',
      activeCursor,
      isBlockMath,
      activeSelection ?? null
    );
  }
  try {
    return (
      renderKatexToStringLazy(latex || '\\square', {
        displayMode: isBlockMath,
        throwOnError: false,
        strict: false,
        trust: false,
      }) ?? renderLatexFallbackHtml(latex)
    );
  } catch {
    return renderLatexFallbackHtml(latex);
  }
}

// Sincroniza imperativamente el DOM interno del contentEditable solo en montaje o comandos externos
function syncEditableDom(
  container: HTMLElement,
  paragraphs: RichTextParagraph[],
  defaults: ResolvedTextRunStyle,
  defaultAlign: TextAlign,
  listStyle: 'none' | 'bullet' | 'numbered',
  _autoWidth: boolean,
  resolveColor?: (c: string) => string,
  activeInlineMath?: ActiveInlineEquationSession | null
): void {
  const mapColor = (c: string) => (resolveColor ? resolveColor(c) : c);
  const isSingleBlockMathOnly =
    paragraphs.length === 1 &&
    Array.isArray(paragraphs[0]?.runs) &&
    paragraphs[0].runs.length === 1 &&
    isMathRun(paragraphs[0].runs[0]) &&
    Boolean(paragraphs[0].runs[0].math?.displayMode);
  const frag = document.createDocumentFragment();
  const renderGroups = groupParagraphsForRender(
    paragraphs,
    normalizeListStyle(listStyle, 'none')
  );
  let flatOffset = 0;

  const buildParagraphBlockElement = (
    p: RichTextParagraph,
    pIdx: number,
    blockKind: ParagraphListStyle
  ): HTMLElement => {
    if (pIdx > 0) flatOffset += 1;
    const pEl = document.createElement(blockKind === 'none' ? 'div' : 'li');
    pEl.setAttribute('data-rt-p', String(pIdx));
    pEl.setAttribute('data-list-style', blockKind);
    const visualAlign = normalizeTextAlign(p.align, defaultAlign);
    pEl.setAttribute('data-rt-align', visualAlign);

    const runs = Array.isArray(p.runs) && p.runs.length > 0 ? p.runs : [{ text: '' }];
    const isEmptyLine =
      runs.length === 1 && runs[0].text.length === 0 && !isMathRun(runs[0]);
    const firstStyle = resolveRunStyle(runs[0], defaults);
    const firstTextRun = runs.find((r) => !isMathRun(r));
    const paraTextColor = firstTextRun
      ? resolveRunStyle(firstTextRun, defaults).color
      : defaults.color;

    pEl.style.margin = '0';
    pEl.style.padding = '0';
    pEl.style.textAlign = visualAlign;
    pEl.style.textAlignLast = visualAlign === 'justify' ? 'left' : '';
    pEl.style.minHeight = '1.35em';
    // V1.11.11: Color explícito en cada bloque de párrafo para nunca heredar --ui-text blanco en tema oscuro
    pEl.style.color = mapColor(paraTextColor);

    if (blockKind !== 'none') {
      const markerStyle = firstTextRun ? resolveRunStyle(firstTextRun, defaults) : firstStyle;
      pEl.style.setProperty('--rt-prefix-font', getTextFontCss(markerStyle.fontFamily));
      pEl.style.setProperty('--rt-prefix-size', `${markerStyle.fontSize}px`);
      pEl.style.setProperty('--rt-prefix-color', mapColor(markerStyle.color));
      pEl.style.fontFamily = getTextFontCss(firstStyle.fontFamily);
      pEl.style.fontSize = `${firstStyle.fontSize}px`;
    } else if (isEmptyLine) {
      pEl.style.fontFamily = getTextFontCss(firstStyle.fontFamily);
      pEl.style.fontSize = `${firstStyle.fontSize}px`;
    }

    runs.forEach((run, rIdx) => {
      const span = document.createElement('span');
      span.setAttribute('data-rt-r', String(rIdx));
      const st = resolveRunStyle(run, defaults);

      span.setAttribute('data-bold', st.bold ? '1' : '0');
      span.setAttribute('data-italic', st.italic ? '1' : '0');
      span.setAttribute('data-underline', st.underline ? '1' : '0');
      span.setAttribute('data-strikethrough', st.strikethrough ? '1' : '0');
      span.setAttribute('data-font-size', String(st.fontSize));
      span.setAttribute('data-color', st.color);
      span.setAttribute('data-font-family', st.fontFamily);

      span.style.fontFamily = getTextFontCss(st.fontFamily);
      span.style.fontSize = `${st.fontSize}px`;
      span.style.fontWeight = st.bold ? '700' : '400';
      span.style.fontStyle = st.italic ? 'italic' : 'normal';
      span.style.textDecoration =
        [st.underline ? 'underline' : '', st.strikethrough ? 'line-through' : '']
          .filter(Boolean)
          .join(' ') || 'none';
      span.style.color = mapColor(st.color);

      if (isMathRun(run) && run.math) {
        // V1.11.11: Evita síntesis tipográfica (faux-bold/italic) sobre KaTeX conservando data-* para el texto adyacente
        span.style.fontWeight = '400';
        span.style.fontStyle = 'normal';
        span.style.textDecoration = 'none';
        const isBlockMath = Boolean(run.math.displayMode);
        const isActiveInline = Boolean(
          activeInlineMath && flatOffset === activeInlineMath.selectionRange.start
        );
        span.setAttribute('data-rt-math', '1');
        span.setAttribute('data-latex', run.math.latex);
        span.setAttribute('data-display', isBlockMath ? '1' : '0');
        span.setAttribute('contenteditable', 'false');
        if (isActiveInline) {
          span.setAttribute('data-rt-active-math', '1');
        }
        span.title = isActiveInline
          ? 'Escriba directamente para editar (Esc para terminar)'
          : 'Clic para editar ecuación';
        span.className = `katex-canvas-node rt-math-chip cursor-pointer select-none ${
          isActiveInline ? 'rt-math-chip-active ' : ''
        }${
          isBlockMath
            ? `flex justify-center w-full ${isSingleBlockMathOnly ? 'my-0' : 'my-0.5'}`
            : 'inline-flex align-middle mx-0.5'
        }`;
        span.innerHTML = renderInlineMathSpanHtml(
          run.math.latex,
          isBlockMath,
          isActiveInline && activeInlineMath ? activeInlineMath.cursor : null,
          isActiveInline && activeInlineMath ? activeInlineMath.selection : null
        );
        flatOffset += 1;
      } else if (isEmptyLine) {
        const br = document.createElement('br');
        br.setAttribute('data-rt-br', '1');
        span.appendChild(br);
      } else {
        span.appendChild(document.createTextNode(run.text));
        flatOffset += run.text.length;
      }
      pEl.appendChild(span);
    });

    return pEl;
  };

  for (const group of renderGroups) {
    if (group.kind === 'bullet' || group.kind === 'numbered') {
      const listEl = document.createElement(group.kind === 'numbered' ? 'ol' : 'ul');
      listEl.className = group.kind === 'numbered' ? 'rt-list-ol' : 'rt-list-ul';
      const padLeft = computeListPaddingPx(group.kind, group.items, defaults, 1);
      listEl.style.paddingLeft = `${padLeft}px`;
      for (const { p, pIdx } of group.items) {
        listEl.appendChild(buildParagraphBlockElement(p, pIdx, group.kind));
      }
      frag.appendChild(listEl);
    } else {
      const { p, pIdx } = group.items[0];
      frag.appendChild(buildParagraphBlockElement(p, pIdx, 'none'));
    }
  }

  container.replaceChildren(frag);
}

// Editor reutilizable de texto enriquecido con ajuste automático/fijo y corrector ortográfico no intrusivo
export const RichTextEditor = forwardRef<RichTextEditorHandle, RichTextEditorProps>(
  (
    {
      paragraphs,
      defaults,
      defaultAlign,
      listStyle = 'none',
      backgroundColor = 'transparent',
      autoWidth = false,
      maxAutoWidth = TEXT_AUTO_MAX_WIDTH,
      lang = 'es',
      spellcheckEnabled = true,
      showToolbar = true,
      showListControls = true,
      showDoneButton = true,
      autoFocus = true,
      selectAllOnFocus,
      placeholderDefaultsToSelectAll = ['Escribe aquí...', 'Nueva nota...', 'Cuadro de texto'],
      resolveColor,
      onChangeParagraphs,
      onPushParagraphsSnapshot,
      onChangeListStyle: _onChangeListStyle,
      onChangeLang,
      onSelectionSummaryChange,
      onAutoHeightChange,
      onAutoSizeChange,
      onUndo,
      onRedo,
      onFinish,
      onRequestEquationEditor,
      onActiveInlineEquationChange,
      compactCell = false,
      onTableCellKeyDown,
      onTablePaste,
      className = '',
    },
    ref
  ) => {
    const katexReady = useKatexReady();
    const normalizedParagraphs = useMemo(
      () => normalizarContenidoTexto(paragraphs, defaults, defaultAlign, listStyle),
      [paragraphs, defaults, defaultAlign, listStyle]
    );
    const plainText = useMemo(
      () => paragraphsToPlainText(normalizedParagraphs),
      [normalizedParagraphs]
    );
    const propSignature = useMemo(
      () =>
        buildParagraphsSignature(
          normalizedParagraphs,
          defaultAlign,
          listStyle,
          autoWidth
        ) + `|kx:${katexReady ? 1 : 0}`,
      [normalizedParagraphs, defaultAlign, listStyle, autoWidth, katexReady]
    );

    const defaultsRef = useRef(defaults);
    defaultsRef.current = defaults;
    const defaultAlignRef = useRef(defaultAlign);
    defaultAlignRef.current = defaultAlign;
    const resolveColorRef = useRef(resolveColor);
    resolveColorRef.current = resolveColor;
    const onChangeParagraphsRef = useRef(onChangeParagraphs);
    onChangeParagraphsRef.current = onChangeParagraphs;
    const onSelectionSummaryChangeRef = useRef(onSelectionSummaryChange);
    onSelectionSummaryChangeRef.current = onSelectionSummaryChange;
    const onAutoHeightChangeRef = useRef(onAutoHeightChange);
    onAutoHeightChangeRef.current = onAutoHeightChange;
    const onAutoSizeChangeRef = useRef(onAutoSizeChange);
    onAutoSizeChangeRef.current = onAutoSizeChange;
    const onActiveInlineEquationChangeRef = useRef(onActiveInlineEquationChange);
    onActiveInlineEquationChangeRef.current = onActiveInlineEquationChange;

    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const editableRef = useRef<HTMLDivElement | null>(null);
    const toolbarRef = useRef<HTMLDivElement | null>(null);
    const inlineEqInputRef = useRef<HTMLInputElement | null>(null);
    const inlineEqComposingRef = useRef(false);
    const inlineEqEmptyDeleteArmedRef = useRef(false);
    // V1.11.9-6: Arrastre de selección AST dentro de ecuaciones embebidas
    const inlineEqDragSelectingRef = useRef(false);
    const inlineEqDragAnchorRef = useRef<MathCursor | null>(null);
    const inlineEqDragMovedRef = useRef(false);
    const inlineEqDragHandlersRef = useRef<{
      move?: (ev: MouseEvent) => void;
      up?: () => void;
    }>({});
    // V1.11.9-9: Escala inversa y posicionamiento seguro de barra flotante cuando showToolbar=true
    const [toolbarAdjust, setToolbarAdjust] = useState<{
      invScale: number;
      offsetX: number;
      placeBelow: boolean;
    }>({ invScale: 1, offsetX: 0, placeBelow: false });
    const composingRef = useRef(false);
    const domInitializedRef = useRef(false);
    const lastDomSignatureRef = useRef<string>('');
    const pendingExternalSyncRef = useRef(false);
    const inputDebounceRef = useRef<number | null>(null);
    const spellDebounceRef = useRef<number | null>(null);
    const dirtyFromInputRef = useRef(false);

    const pendingStyleRef = useRef<Partial<TextRunStyle> | null>(null);
    // V1.11.9-21: Conserva último estilo activo conocido para evitar volver a Times 12 al vaciar el cuadro
    const lastKnownActiveStyleRef = useRef<ResolvedTextRunStyle>(
      resolveRunStyle(defaults, defaults)
    );
    const lastSelectionRef = useRef<TextSelectionRange>({
      start: plainText.length,
      end: plainText.length,
    });
    const desiredSelectionRef = useRef<TextSelectionRange | null>(null);
    const restoreFocusAfterSyncRef = useRef(false);
    const typingBurstRef = useRef(false);
    const initializedFocusRef = useRef(false);
    const paragraphsRef = useRef(normalizedParagraphs);
    paragraphsRef.current = normalizedParagraphs;
    const [activeInlineMath, setActiveInlineMath] =
      useState<ActiveInlineEquationSession | null>(null);
    const activeInlineMathRef = useRef<ActiveInlineEquationSession | null>(null);
    activeInlineMathRef.current = activeInlineMath;
    const colorPreviewSnapshotRef = useRef<RichTextParagraph[] | null>(null);

    // Estado del corrector ortográfico (completamente aislado en el editor)
    const misspelledEntriesRef = useRef<MisspelledDomEntry[]>([]);
    const [fallbackWaveRects, setFallbackWaveRects] = useState<FallbackWaveRect[]>([]);
    const [dictStatus, setDictStatus] = useState<DictionaryStatus>(() =>
      getDictionaryStatus(lang)
    );
    const [spellMenu, setSpellMenu] = useState<SpellcheckContextMenuState | null>(null);

    const lastMeasuredRef = useRef<{ width?: number; height: number } | null>(null);

    // V1.11.10-1: Pila de historial interno para editor de texto / celda / ecuación embebida
    interface RichTextInternalSnapshot {
      paragraphs: RichTextParagraph[];
      selection: TextSelectionRange;
      inlineMath: ActiveInlineEquationSession | null;
    }
    const internalHistoryRef = useRef(
      new EditorHistoryStack<RichTextInternalSnapshot>({ maxEntries: 120, burstMs: 700 })
    );
    const lastRecordedBurstKindRef = useRef<EditorHistoryBurstKind | null>(null);

    const cloneRichParagraphs = useCallback((paras: RichTextParagraph[]): RichTextParagraph[] => {
      return paras.map((p) => ({
        ...p,
        runs: (p.runs || []).map((r) => ({
          ...r,
          ...(r.math ? { math: { ...r.math } } : {}),
        })),
      }));
    }, []);

    const cloneInlineMathSession = useCallback(
      (session: ActiveInlineEquationSession | null): ActiveInlineEquationSession | null => {
        if (!session) return null;
        return {
          ...session,
          selectionRange: { ...session.selectionRange },
          cursor: {
            path: session.cursor.path.map((s) => ({ ...s })),
            offset: session.cursor.offset,
          },
          selection: session.selection
            ? {
                path: session.selection.path.map((s) => ({ ...s })),
                start: session.selection.start,
                end: session.selection.end,
              }
            : null,
        };
      },
      []
    );

    const pushInternalCheckpoint = useCallback(
      (
        kind: EditorHistoryBurstKind = 'discrete',
        overrideParagraphs?: RichTextParagraph[],
        overrideSelection?: TextSelectionRange
      ) => {
        const snap: RichTextInternalSnapshot = {
          paragraphs: cloneRichParagraphs(overrideParagraphs ?? paragraphsRef.current),
          selection: { ...(overrideSelection ?? lastSelectionRef.current) },
          inlineMath: cloneInlineMathSession(activeInlineMathRef.current),
        };
        internalHistoryRef.current.recordBeforeChange(snap, kind);
        lastRecordedBurstKindRef.current = kind;
      },
      [cloneInlineMathSession, cloneRichParagraphs]
    );

    // OPT: 1.6 — Reporta ancho (en modo automático) y alto evitando emitir mediciones duplicadas
    const notifyMeasuredSize = useCallback(
      (el: HTMLElement | null) => {
        if (!el) return;
        try {
          // V1.11.11: offsetHeight coincide exactamente con [data-rt-content-measure].offsetHeight (incluye border-2 sin recortar 4 px)
          const measuredHeight = Math.max(28, Math.ceil(el.offsetHeight));
          const hasDomContent =
            Boolean(el.querySelector('[data-rt-math="1"]')) ||
            (el.textContent || '').replace(/\u200B/g, '').trim().length > 0;
          const minAutoW = hasDomContent ? 24 : 64;
          const measuredWidth = autoWidth
            ? Math.max(minAutoW, Math.min(maxAutoWidth, Math.ceil(el.offsetWidth)))
            : undefined;
          const prev = lastMeasuredRef.current;
          if (prev && prev.height === measuredHeight && prev.width === measuredWidth) {
            return;
          }
          lastMeasuredRef.current = { width: measuredWidth, height: measuredHeight };
          onAutoSizeChangeRef.current?.({
            width: measuredWidth,
            height: measuredHeight,
          });
          onAutoHeightChangeRef.current?.(measuredHeight);
        } catch {
          // Nunca fallar al medir tamaño del cuadro
        }
      },
      [autoWidth, maxAutoWidth]
    );

    const computeSummary = useCallback(
      (sel: TextSelectionRange, pending: Partial<TextRunStyle> | null): SelectionStyleSummary =>
        getSelectionStyleSummary(
          paragraphsRef.current,
          sel,
          pending,
          defaultsRef.current
        ),
      []
    );

    const initialSummary = useMemo(
      () =>
        getSelectionStyleSummary(
          normalizedParagraphs,
          lastSelectionRef.current,
          pendingStyleRef.current,
          defaults
        ),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      []
    );
    const [summary, setSummary] = useState<SelectionStyleSummary>(initialSummary);
    const lastEmittedSummaryRef = useRef<SelectionStyleSummary>(initialSummary);

    const refreshSummary = useCallback((sourceParagraphs?: RichTextParagraph[]) => {
      const paras = sourceParagraphs ?? paragraphsRef.current;
      const next = getSelectionStyleSummary(
        paras,
        lastSelectionRef.current,
        pendingStyleRef.current,
        defaultsRef.current
      );
      // V1.11.9-21: Recordar últimos valores concretos mientras haya texto o estilo pendiente
      if (paragraphsToPlainText(paras).length > 0 || pendingStyleRef.current) {
        const prevKnown = lastKnownActiveStyleRef.current;
        lastKnownActiveStyleRef.current = {
          bold: next.bold === 'mixed' ? prevKnown.bold : next.bold,
          italic: next.italic === 'mixed' ? prevKnown.italic : next.italic,
          underline: next.underline === 'mixed' ? prevKnown.underline : next.underline,
          strikethrough:
            next.strikethrough === 'mixed' ? prevKnown.strikethrough : next.strikethrough,
          fontSize: next.fontSize === 'mixed' ? prevKnown.fontSize : next.fontSize,
          color: next.color === 'mixed' ? prevKnown.color : next.color,
          fontFamily: next.fontFamily === 'mixed' ? prevKnown.fontFamily : next.fontFamily,
        };
      }
      if (summariesEqual(lastEmittedSummaryRef.current, next)) {
        return;
      }
      lastEmittedSummaryRef.current = next;
      setSummary(next);
      onSelectionSummaryChangeRef.current?.(next);
    }, []);

    // Ejecuta la comprobación ortográfica no intrusiva sobre el DOM actual del cuadro activo
    const runSpellcheckNow = useCallback(() => {
      try {
        if (!spellcheckEnabled || composingRef.current) {
          misspelledEntriesRef.current = [];
          clearCssSpellHighlight();
          setFallbackWaveRects([]);
          return;
        }
        const el = editableRef.current;
        const wrap = wrapperRef.current;
        if (!el) return;

        const entries = collectSpellcheckRangesFromDom(el, lang);
        misspelledEntriesRef.current = entries;

        if (entries.length === 0) {
          clearCssSpellHighlight();
          setFallbackWaveRects([]);
          return;
        }

        // Intenta primero CSS Custom Highlight API para cero sobrecarga de DOM
        let appliedNative = false;
        try {
          const win = window as unknown as {
            Highlight?: new (...ranges: Range[]) => unknown;
          };
          const cssObj =
            typeof CSS !== 'undefined'
              ? (CSS as unknown as { highlights?: Map<string, unknown> })
              : null;
          if (cssObj?.highlights && typeof win.Highlight === 'function') {
            const hl = new win.Highlight(...entries.map((e) => e.range));
            cssObj.highlights.set(SPELL_HIGHLIGHT_NAME, hl);
            appliedNative = true;
            setFallbackWaveRects([]);
          }
        } catch {
          appliedNative = false;
        }

        // Respaldo mediante capa superpuesta en coordenadas del mundo si no existe CSS.highlights
        if (!appliedNative && wrap) {
          clearCssSpellHighlight();
          const wrapRect = wrap.getBoundingClientRect();
          const scaleX =
            wrapRect.width > 0 ? wrapRect.width / Math.max(1, wrap.offsetWidth) : 1;
          const scaleY =
            wrapRect.height > 0 ? wrapRect.height / Math.max(1, wrap.offsetHeight) : 1;
          const rects: FallbackWaveRect[] = [];
          for (const entry of entries) {
            const clientRects = entry.range.getClientRects();
            for (let i = 0; i < clientRects.length; i++) {
              const r = clientRects[i];
              if (r.width < 1 || r.height < 1) continue;
              rects.push({
                left: (r.left - wrapRect.left) / scaleX,
                top: (r.bottom - wrapRect.top) / scaleY - 2,
                width: r.width / scaleX,
              });
            }
          }
          setFallbackWaveRects(rects);
        }
      } catch {
        // Si algo falla en el motor o resaltado, se desactiva en silencio manteniendo el editor intacto
        misspelledEntriesRef.current = [];
        clearCssSpellHighlight();
        setFallbackWaveRects([]);
      }
    }, [lang, spellcheckEnabled]);

    const scheduleSpellcheck = useCallback(
      (delayMs = 300) => {
        if (spellDebounceRef.current !== null) {
          window.clearTimeout(spellDebounceRef.current);
          spellDebounceRef.current = null;
        }
        if (!spellcheckEnabled) {
          clearCssSpellHighlight();
          setFallbackWaveRects([]);
          misspelledEntriesRef.current = [];
          return;
        }
        spellDebounceRef.current = window.setTimeout(() => {
          spellDebounceRef.current = null;
          runSpellcheckNow();
        }, delayMs);
      },
      [runSpellcheckNow, spellcheckEnabled]
    );

    // Carga diferida del diccionario Hunspell solo cuando el editor está activo y habilitado
    useEffect(() => {
      if (!spellcheckEnabled) {
        clearCssSpellHighlight();
        setFallbackWaveRects([]);
        misspelledEntriesRef.current = [];
        return;
      }
      setDictStatus(getDictionaryStatus(lang));
      let active = true;
      const unsubStatus = subscribeDictionaryStatus((changedLang, nextStatus) => {
        if (!active || changedLang !== lang) return;
        setDictStatus(nextStatus);
        if (nextStatus === 'ready' || nextStatus === 'fallback') {
          scheduleSpellcheck(60);
        }
      });
      const unsubPersonal = subscribePersonalDictionary(() => {
        if (active) scheduleSpellcheck(40);
      });

      void ensureDictionaryLoaded(lang).then((st) => {
        if (active) {
          setDictStatus(st);
          scheduleSpellcheck(60);
        }
      });

      return () => {
        active = false;
        unsubStatus();
        unsubPersonal();
      };
    }, [lang, scheduleSpellcheck, spellcheckEnabled]);

    // Limpia temporizadores, sesión matemática viva y subrayados visuales al salir de edición o desmontar
    useEffect(() => {
      return () => {
        if (inputDebounceRef.current !== null) {
          window.clearTimeout(inputDebounceRef.current);
          inputDebounceRef.current = null;
        }
        if (spellDebounceRef.current !== null) {
          window.clearTimeout(spellDebounceRef.current);
          spellDebounceRef.current = null;
        }
        if (inlineEqDragHandlersRef.current.move) {
          window.removeEventListener('mousemove', inlineEqDragHandlersRef.current.move);
        }
        if (inlineEqDragHandlersRef.current.up) {
          window.removeEventListener('mouseup', inlineEqDragHandlersRef.current.up);
        }
        onActiveInlineEquationChangeRef.current?.(null);
        clearCssSpellHighlight();
      };
    }, []);

    // Lee el DOM no controlado y lo sincroniza al estado de React sin reescribir el DOM del usuario
    const flushDomInput = useCallback(
      (forceCommit = false) => {
        if (inputDebounceRef.current !== null) {
          window.clearTimeout(inputDebounceRef.current);
          inputDebounceRef.current = null;
        }
        const el = editableRef.current;
        if (!el || (!dirtyFromInputRef.current && !forceCommit)) {
          return paragraphsRef.current;
        }
        dirtyFromInputRef.current = false;

        const emptyFallback = resolveRunStyle(
          { ...lastKnownActiveStyleRef.current, ...(pendingStyleRef.current || {}) },
          defaultsRef.current
        );
        const domParagraphs = readParagraphsFromEditableDom(
          el,
          defaultsRef.current,
          defaultAlignRef.current,
          emptyFallback,
          normalizeListStyle(listStyle, 'none')
        );
        // V1.11.9-21: Si el usuario vació todo el texto, retener estilo pendiente para la siguiente tecla
        if (paragraphsToPlainText(domParagraphs).length === 0 && !pendingStyleRef.current) {
          pendingStyleRef.current = { ...emptyFallback };
        }
        const domSig = buildParagraphsSignature(
          domParagraphs,
          defaultAlignRef.current,
          listStyle,
          autoWidth
        );
        const curSig = buildParagraphsSignature(
          paragraphsRef.current,
          defaultAlignRef.current,
          listStyle,
          autoWidth
        );

        const domSel = readDomSelectionRange(el, domParagraphs);
        if (domSel) {
          lastSelectionRef.current = domSel;
        }

        if (domSig !== curSig) {
          paragraphsRef.current = domParagraphs;
          lastDomSignatureRef.current = domSig;
          typingBurstRef.current = true;
          // V1.11.10-1: Sincroniza el texto al estado sin registrar pasos intermedios en el historial global
          onChangeParagraphsRef.current(domParagraphs, false);
        }

        refreshSummary(domParagraphs);
        notifyMeasuredSize(el);
        return domParagraphs;
      },
      [autoWidth, listStyle, notifyMeasuredSize, refreshSummary]
    );

    // Selección inicial al montar el editor sobre un cuadro de texto
    useEffect(() => {
      if (!autoFocus || initializedFocusRef.current) return;
      initializedFocusRef.current = true;
      const len = plainText.length;
      const shouldSelectAll =
        (selectAllOnFocus ?? !compactCell) ||
        placeholderDefaultsToSelectAll.includes(plainText);
      const initSel: TextSelectionRange = shouldSelectAll
        ? { start: 0, end: len }
        : { start: len, end: len };
      lastSelectionRef.current = initSel;
      desiredSelectionRef.current = initSel;
      restoreFocusAfterSyncRef.current = true;

      const raf = requestAnimationFrame(() => {
        const el = editableRef.current;
        if (!el) return;
        el.focus({ preventScroll: true });
        const initStyle = getTextStyleForMathBoundary(
          paragraphsRef.current,
          initSel.start,
          defaultsRef.current,
          lastKnownActiveStyleRef.current
        );
        writeDomSelectionRange(
          el,
          paragraphsRef.current,
          initSel.start,
          initSel.end,
          initStyle,
          resolveColorRef.current
        );
        el.scrollLeft = 0;
        el.scrollTop = 0;
        refreshSummary();
        scheduleSpellcheck(120);
      });
      return () => cancelAnimationFrame(raf);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Sincroniza el DOM ÚNICAMENTE al montar o cuando llega un cambio externo (deshacer/rehacer o comando de formato)
    useLayoutEffect(() => {
      const el = editableRef.current;
      if (!el || composingRef.current) return;

      const isFocused = document.activeElement === el;
      const shouldSyncDom =
        !domInitializedRef.current ||
        (propSignature !== lastDomSignatureRef.current &&
          (!isFocused || pendingExternalSyncRef.current));

      if (shouldSyncDom) {
        syncEditableDom(
          el,
          normalizedParagraphs,
          defaultsRef.current,
          defaultAlign,
          listStyle,
          autoWidth,
          resolveColorRef.current,
          activeInlineMathRef.current
        );
        domInitializedRef.current = true;
        lastDomSignatureRef.current = propSignature;
        pendingExternalSyncRef.current = false;

        const maxLen = plainText.length;
        const targetSel = desiredSelectionRef.current;
        if (targetSel) {
          const clampedStart = Math.max(0, Math.min(maxLen, targetSel.start));
          const clampedEnd = Math.max(0, Math.min(maxLen, targetSel.end));
          lastSelectionRef.current = { start: clampedStart, end: clampedEnd };
          if (restoreFocusAfterSyncRef.current) {
            el.focus({ preventScroll: true });
          }
          if (document.activeElement === el || restoreFocusAfterSyncRef.current) {
            const anchorStyle = getTextStyleForMathBoundary(
              normalizedParagraphs,
              clampedStart,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            writeDomSelectionRange(
              el,
              normalizedParagraphs,
              clampedStart,
              clampedEnd,
              anchorStyle,
              resolveColorRef.current
            );
            el.scrollLeft = 0;
            el.scrollTop = 0;
          }
          desiredSelectionRef.current = null;
          restoreFocusAfterSyncRef.current = false;
        } else {
          lastSelectionRef.current = {
            start: Math.min(lastSelectionRef.current.start, maxLen),
            end: Math.min(lastSelectionRef.current.end, maxLen),
          };
          if (document.activeElement === el) {
            const anchorStyle = getTextStyleForMathBoundary(
              normalizedParagraphs,
              lastSelectionRef.current.start,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            writeDomSelectionRange(
              el,
              normalizedParagraphs,
              lastSelectionRef.current.start,
              lastSelectionRef.current.end,
              anchorStyle,
              resolveColorRef.current
            );
            el.scrollLeft = 0;
            el.scrollTop = 0;
          }
        }
        scheduleSpellcheck(80);
      } else if (pendingExternalSyncRef.current && !activeInlineMathRef.current) {
        // V1.11.11: Si el modelo no cambió de firma al cerrar/confirmar ecuación, igualmente restaurar foco y ancla
        pendingExternalSyncRef.current = false;
        const targetSel = desiredSelectionRef.current;
        if (targetSel) {
          const maxLen = plainText.length;
          const clampedStart = Math.max(0, Math.min(maxLen, targetSel.start));
          const clampedEnd = Math.max(0, Math.min(maxLen, targetSel.end));
          lastSelectionRef.current = { start: clampedStart, end: clampedEnd };
          if (restoreFocusAfterSyncRef.current) {
            el.focus({ preventScroll: true });
          }
          if (document.activeElement === el || restoreFocusAfterSyncRef.current) {
            const anchorStyle = getTextStyleForMathBoundary(
              normalizedParagraphs,
              clampedStart,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            writeDomSelectionRange(
              el,
              normalizedParagraphs,
              clampedStart,
              clampedEnd,
              anchorStyle,
              resolveColorRef.current
            );
            el.scrollLeft = 0;
            el.scrollTop = 0;
          }
          desiredSelectionRef.current = null;
          restoreFocusAfterSyncRef.current = false;
        }
      }

      refreshSummary(normalizedParagraphs);
      notifyMeasuredSize(el);
    }, [
      normalizedParagraphs,
      plainText,
      propSignature,
      defaultAlign,
      listStyle,
      autoWidth,
      notifyMeasuredSize,
      refreshSummary,
      scheduleSpellcheck,
    ]);

    // Garantiza que al desmontarse el editor (pan/zoom fuera del viewport o cambio de tablero) no quede foco ni selección atrapada
    useEffect(() => {
      return () => {
        try {
          const el = editableRef.current;
          const eqIn = inlineEqInputRef.current;
          if (el && document.activeElement === el) el.blur();
          if (eqIn && document.activeElement === eqIn) eqIn.blur();
          const sel = window.getSelection?.();
          if (sel && sel.rangeCount > 0 && el && sel.anchorNode && el.contains(sel.anchorNode)) {
            sel.removeAllRanges();
          }
        } catch {
          // ignore
        }
      };
    }, []);

    // V1.11.15: Observa cambios de ancho/altura del área editable (redimensionamiento lateral, fuentes o KaTeX) para mantener obj.height sincronizado
    useEffect(() => {
      const el = editableRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(() => {
        notifyMeasuredSize(el);
      });
      ro.observe(el);
      return () => ro.disconnect();
    }, [notifyMeasuredSize]);

    // Sincroniza el cursor vivo de la ecuación activa dentro del DOM sin reconstruir todo el cuadro
    useLayoutEffect(() => {
      const el = editableRef.current;
      if (!el) return;
      const mathSpans = Array.from(el.querySelectorAll<HTMLElement>('[data-rt-math="1"]'));
      if (mathSpans.length === 0) return;

      const pBlocks = getEditableBlockElements(el);
      const activeBlocks = pBlocks.length > 0 ? pBlocks : [el];

      for (const span of mathSpans) {
        let flatStart = -1;
        let acc = 0;
        for (let i = 0; i < activeBlocks.length; i++) {
          if (i > 0) acc += 1;
          const blk = activeBlocks[i];
          if (blk.contains(span)) {
            flatStart = acc + measureOffsetBeforePoint(blk, span, 0).count;
            break;
          }
          acc += measureDomNodeLength(blk);
        }
        const isTarget = Boolean(
          activeInlineMath && flatStart === activeInlineMath.selectionRange.start
        );
        if (isTarget && activeInlineMath) {
          span.setAttribute('data-rt-active-math', '1');
          span.setAttribute('data-display', activeInlineMath.displayMode ? '1' : '0');
          span.setAttribute('data-latex', activeInlineMath.latex);
          const isSingleBlock =
            paragraphsRef.current.length === 1 &&
            Array.isArray(paragraphsRef.current[0]?.runs) &&
            paragraphsRef.current[0].runs.length === 1 &&
            Boolean(activeInlineMath.displayMode);
          span.className = `katex-canvas-node rt-math-chip rt-math-chip-active cursor-pointer select-none ${
            activeInlineMath.displayMode
              ? `flex justify-center w-full ${isSingleBlock ? 'my-0' : 'my-0.5'}`
              : 'inline-flex align-middle mx-0.5'
          }`;
          span.title = 'Escriba directamente para editar (Esc para terminar)';
          span.innerHTML = renderInlineMathSpanHtml(
            activeInlineMath.latex,
            activeInlineMath.displayMode,
            activeInlineMath.cursor,
            activeInlineMath.selection
          );
        } else if (span.getAttribute('data-rt-active-math') === '1') {
          span.removeAttribute('data-rt-active-math');
          span.classList.remove('rt-math-chip-active');
          span.title = 'Clic para editar ecuación';
          const latex = span.getAttribute('data-latex') || '\\square';
          const isBlockMath = span.getAttribute('data-display') === '1';
          span.innerHTML = renderInlineMathSpanHtml(latex, isBlockMath, null, null);
        }
      }
      notifyMeasuredSize(el);
    }, [activeInlineMath, katexReady, notifyMeasuredSize]);

    // V1.11.16: Mantener el foco en el input oculto de ecuación inline siempre que la sesión esté activa
    useEffect(() => {
      if (!activeInlineMath) {
        inlineEqEmptyDeleteArmedRef.current = false;
        return;
      }
      const ensureInlineFocus = () => {
        if (!activeInlineMathRef.current) return;
        const activeEl = document.activeElement;
        if (
          !activeEl ||
          activeEl === document.body ||
          activeEl === wrapperRef.current ||
          activeEl === editableRef.current ||
          editableRef.current?.contains(activeEl)
        ) {
          inlineEqInputRef.current?.focus({ preventScroll: true });
        }
      };
      ensureInlineFocus();
      const raf = requestAnimationFrame(ensureInlineFocus);
      return () => cancelAnimationFrame(raf);
    }, [activeInlineMath]);

    // V1.11.9-9: Mantiene barra flotante (tablas/celdas) a tamaño legible y dentro del viewport
    useLayoutEffect(() => {
      if (!showToolbar) return;
      const updateToolbarLayout = () => {
        const wrap = wrapperRef.current;
        const tb = toolbarRef.current;
        if (!wrap || !tb) return;
        const wrapRect = wrap.getBoundingClientRect();
        const rawScale =
          wrap.offsetWidth > 0 ? wrapRect.width / wrap.offsetWidth : 1;
        const clampedScale = Math.max(0.15, Math.min(6, Number.isFinite(rawScale) ? rawScale : 1));
        const invScale = Math.round((1 / clampedScale) * 1000) / 1000;
        const tbScreenW = tb.offsetWidth * invScale * clampedScale; // = tb.offsetWidth * (invScale * clampedScale) ≈ tb.offsetWidth
        const tbScreenH = tb.offsetHeight || 40;
        const margin = 8;
        const minLeft = margin;
        const maxRight = Math.max(margin + 120, window.innerWidth - margin);
        let shiftScreenX = 0;
        if (wrapRect.left + tbScreenW > maxRight) {
          shiftScreenX = maxRight - (wrapRect.left + tbScreenW);
        }
        if (wrapRect.left + shiftScreenX < minLeft) {
          shiftScreenX = minLeft - wrapRect.left;
        }
        const offsetX = Math.round(shiftScreenX / clampedScale);
        const placeBelow = wrapRect.top < tbScreenH + 10;
        setToolbarAdjust((prev) =>
          Math.abs(prev.invScale - invScale) < 0.005 &&
          Math.abs(prev.offsetX - offsetX) <= 1 &&
          prev.placeBelow === placeBelow
            ? prev
            : { invScale, offsetX, placeBelow }
        );
      };
      updateToolbarLayout();
      let ro: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined' && wrapperRef.current) {
        ro = new ResizeObserver(() => updateToolbarLayout());
        ro.observe(wrapperRef.current);
      }
      window.addEventListener('resize', updateToolbarLayout);
      return () => {
        ro?.disconnect();
        window.removeEventListener('resize', updateToolbarLayout);
      };
    }, [showToolbar, summary, lang, dictStatus, activeInlineMath]);

    // Escucha cambios de selección nativos con validación segura dentro del editor
    useEffect(() => {
      const onSelectionChange = () => {
        if (composingRef.current) return;
        const el = editableRef.current;
        if (!el) return;
        // V1.11.10-6: Ignorar cambios de selección del DOM mientras el foco esté en barras o inputs externos
        if (document.activeElement !== el && !el.contains(document.activeElement)) return;
        const sel = readDomSelectionRange(el, paragraphsRef.current);
        if (!sel) return;

        const prev = lastSelectionRef.current;
        if (prev.start !== sel.start || prev.end !== sel.end) {
          // V1.11.9-21: Al quedar el cuadro vacío, conservar estilo pendiente heredado
          if (paragraphsToPlainText(paragraphsRef.current).length > 0) {
            pendingStyleRef.current = null;
          }
          lastSelectionRef.current = sel;
          refreshSummary();
        }
      };

      document.addEventListener('selectionchange', onSelectionChange);
      return () => document.removeEventListener('selectionchange', onSelectionChange);
    }, [refreshSummary]);

    const captureCurrentSelection = useCallback(
      (overrideParagraphs?: RichTextParagraph[]): TextSelectionRange => {
        const el = editableRef.current;
        if (el && (document.activeElement === el || el.contains(document.activeElement))) {
          const domSel = readDomSelectionRange(
            el,
            overrideParagraphs ?? paragraphsRef.current
          );
          if (domSel) {
            lastSelectionRef.current = domSel;
            return domSel;
          }
        }
        return lastSelectionRef.current;
      },
      []
    );

    const applyStyle = useCallback(
      (
        patch: Partial<TextRunStyle>,
        options?: { restoreFocus?: boolean; recordHistory?: boolean }
      ) => {
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        const restoreFocus = options?.restoreFocus ?? true;
        const recordHistory = options?.recordHistory ?? true;

        if (sel.start === sel.end) {
          const base =
            paragraphsToPlainText(latestParagraphs).length === 0
              ? lastKnownActiveStyleRef.current
              : getTextStyleForMathBoundary(
                  latestParagraphs,
                  sel.start,
                  defaultsRef.current,
                  lastKnownActiveStyleRef.current
                );
          const mergedPending = {
            ...base,
            ...(pendingStyleRef.current || {}),
            ...patch,
          };
          pendingStyleRef.current = mergedPending;
          lastKnownActiveStyleRef.current = resolveRunStyle(
            mergedPending,
            defaultsRef.current
          );
          refreshSummary(latestParagraphs);
          if (restoreFocus) {
            const el = editableRef.current;
            if (el) {
              el.focus({ preventScroll: true });
              writeDomSelectionRange(
                el,
                latestParagraphs,
                sel.start,
                sel.end,
                lastKnownActiveStyleRef.current,
                resolveColorRef.current
              );
            }
          }
          return;
        }

        if (recordHistory) {
          pushInternalCheckpoint('discrete', latestParagraphs, sel);
        }
        typingBurstRef.current = false;
        pendingStyleRef.current = null;
        lastKnownActiveStyleRef.current = resolveRunStyle(
          { ...lastKnownActiveStyleRef.current, ...patch },
          defaultsRef.current
        );
        const next = applyInlineStyleToRange(
          latestParagraphs,
          sel,
          patch,
          defaultsRef.current
        );
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: sel.start, end: sel.end };
        restoreFocusAfterSyncRef.current = restoreFocus;
        onChangeParagraphsRef.current(next, false);
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint, refreshSummary]
    );

    const stepFontSize = useCallback(
      (delta: number, options?: { restoreFocus?: boolean }) => {
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        const restoreFocus = options?.restoreFocus ?? true;

        if (sel.start === sel.end) {
          const base =
            paragraphsToPlainText(latestParagraphs).length === 0
              ? lastKnownActiveStyleRef.current
              : getTextStyleForMathBoundary(
                  latestParagraphs,
                  sel.start,
                  defaultsRef.current,
                  lastKnownActiveStyleRef.current
                );
          const curSize = pendingStyleRef.current?.fontSize ?? base.fontSize;
          const nextSize = stepFontSizeValue(curSize, delta);
          pendingStyleRef.current = {
            ...base,
            ...(pendingStyleRef.current || {}),
            fontSize: nextSize,
          };
          lastKnownActiveStyleRef.current = {
            ...lastKnownActiveStyleRef.current,
            fontSize: nextSize,
          };
          refreshSummary(latestParagraphs);
          if (restoreFocus) {
            const el = editableRef.current;
            if (el) {
              el.focus({ preventScroll: true });
              writeDomSelectionRange(
                el,
                latestParagraphs,
                sel.start,
                sel.end,
                lastKnownActiveStyleRef.current,
                resolveColorRef.current
              );
            }
          }
          return;
        }

        pushInternalCheckpoint('discrete', latestParagraphs, sel);
        typingBurstRef.current = false;
        pendingStyleRef.current = null;
        const next = stepFontSizeInRange(
          latestParagraphs,
          sel,
          delta,
          defaultsRef.current
        );
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: sel.start, end: sel.end };
        restoreFocusAfterSyncRef.current = restoreFocus;
        onChangeParagraphsRef.current(next, false);
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint, refreshSummary]
    );

    const applyAlign = useCallback(
      (align: TextAlign, options?: { restoreFocus?: boolean }) => {
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        const restoreFocus = options?.restoreFocus ?? true;
        pushInternalCheckpoint('discrete', latestParagraphs, sel);
        typingBurstRef.current = false;
        const next = applyParagraphAlignToRange(
          latestParagraphs,
          sel,
          align,
          defaultsRef.current
        );
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: sel.start, end: sel.end };
        restoreFocusAfterSyncRef.current = restoreFocus;
        onChangeParagraphsRef.current(next, false);
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint]
    );

    const applyListStyle = useCallback(
      (
        targetStyle: ParagraphListStyle | 'toggle-bullet' | 'toggle-numbered',
        options?: { restoreFocus?: boolean }
      ) => {
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        const restoreFocus = options?.restoreFocus ?? true;
        pushInternalCheckpoint('discrete', latestParagraphs, sel);
        typingBurstRef.current = false;
        const next =
          targetStyle === 'toggle-bullet'
            ? toggleParagraphListStyleInRange(latestParagraphs, sel, 'bullet', defaultsRef.current)
            : targetStyle === 'toggle-numbered'
            ? toggleParagraphListStyleInRange(latestParagraphs, sel, 'numbered', defaultsRef.current)
            : applyParagraphListStyleToRange(
                latestParagraphs,
                sel,
                targetStyle,
                defaultsRef.current
              );
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: sel.start, end: sel.end };
        restoreFocusAfterSyncRef.current = restoreFocus;
        onChangeParagraphsRef.current(next, false);
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint]
    );

    const insertOrUpdateMath = useCallback(
      (
        math: TextRunMath,
        options?: {
          selectionRange?: TextSelectionRange;
          fontSize?: number;
          color?: string;
          restoreFocus?: boolean;
        }
      ) => {
        const latestParagraphs = flushDomInput(false);
        const sel = options?.selectionRange ?? captureCurrentSelection(latestParagraphs);
        const restoreFocus = options?.restoreFocus ?? true;
        const base = getCaretRunStyle(latestParagraphs, sel.start, defaultsRef.current);
        const activeStyle = resolveRunStyle(
          {
            ...base,
            ...(pendingStyleRef.current || {}),
            ...(options?.fontSize !== undefined ? { fontSize: options.fontSize } : {}),
            ...(options?.color ? { color: options.color } : {}),
          },
          defaultsRef.current
        );
        const safeMath = sanitizeRunMath(math);
        if (!safeMath) return;

        pushInternalCheckpoint('discrete', latestParagraphs, sel);
        typingBurstRef.current = false;
        pendingStyleRef.current = null;
        const { paragraphs: next, caretOffset } = replaceRangeWithMathRun(
          latestParagraphs,
          sel,
          safeMath,
          activeStyle,
          defaultsRef.current
        );
        if (activeInlineMathRef.current) {
          const cur = activeInlineMathRef.current;
          const updatedSession: ActiveInlineEquationSession = {
            ...cur,
            ...(options?.fontSize !== undefined ? { fontSize: options.fontSize } : {}),
            ...(options?.color ? { color: options.color } : {}),
            latex: safeMath.latex,
            displayMode: Boolean(safeMath.displayMode),
            cursor: getInitialEditCursor(safeMath.latex),
          };
          activeInlineMathRef.current = updatedSession;
          setActiveInlineMath(updatedSession);
          onActiveInlineEquationChangeRef.current?.(updatedSession);
          pendingExternalSyncRef.current = true;
          desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
          restoreFocusAfterSyncRef.current = false;
          onChangeParagraphsRef.current(next, false);
          if (restoreFocus) {
            requestAnimationFrame(() => {
              inlineEqInputRef.current?.focus({ preventScroll: true });
            });
          }
          return;
        }
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
        restoreFocusAfterSyncRef.current = restoreFocus;
        onChangeParagraphsRef.current(next, false);
        if (restoreFocus) {
          const postStyle = getTextStyleForMathBoundary(
            next,
            caretOffset,
            defaultsRef.current,
            lastKnownActiveStyleRef.current
          );
          lastKnownActiveStyleRef.current = postStyle;
          requestAnimationFrame(() => {
            if (activeInlineMathRef.current) return;
            const el = editableRef.current;
            if (!el) return;
            el.focus({ preventScroll: true });
            writeDomSelectionRange(
              el,
              paragraphsRef.current,
              caretOffset,
              caretOffset,
              postStyle,
              resolveColorRef.current
            );
            el.scrollLeft = 0;
            el.scrollTop = 0;
            refreshSummary(paragraphsRef.current);
          });
        }
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint, refreshSummary]
    );

    const insertTextAt = useCallback(
      (
        text: string,
        options?: {
          replaceRange?: TextSelectionRange;
          selectInserted?: boolean;
          restoreFocus?: boolean;
        }
      ): TextSelectionRange => {
        const latestParagraphs = flushDomInput(false);
        const rawRange = options?.replaceRange ?? captureCurrentSelection(latestParagraphs);
        const maxLen = paragraphsToPlainText(latestParagraphs).length;
        const clampedStart = Math.max(0, Math.min(maxLen, Math.min(rawRange.start, rawRange.end)));
        const clampedEnd = Math.max(
          clampedStart,
          Math.min(maxLen, Math.max(rawRange.start, rawRange.end))
        );
        const targetRange: TextSelectionRange = { start: clampedStart, end: clampedEnd };

        pushInternalCheckpoint('discrete', latestParagraphs, targetRange);

        const caretBase = getTextStyleForMathBoundary(
          latestParagraphs,
          targetRange.start,
          defaultsRef.current,
          lastKnownActiveStyleRef.current
        );
        const activeStyle = resolveRunStyle(
          { ...caretBase, ...(pendingStyleRef.current || {}) },
          defaultsRef.current
        );
        pendingStyleRef.current = null;
        lastKnownActiveStyleRef.current = activeStyle;

        const { paragraphs: next, caretOffset } = insertTextAtRange(
          latestParagraphs,
          targetRange,
          text,
          activeStyle,
          defaultsRef.current
        );

        const insertedRange: TextSelectionRange = {
          start: clampedStart,
          end: caretOffset,
        };
        const finalSel: TextSelectionRange = options?.selectInserted
          ? insertedRange
          : { start: caretOffset, end: caretOffset };

        lastSelectionRef.current = finalSel;
        desiredSelectionRef.current = finalSel;
        restoreFocusAfterSyncRef.current = options?.restoreFocus ?? true;
        pendingExternalSyncRef.current = true;
        typingBurstRef.current = false;
        onChangeParagraphsRef.current(next, false);
        return insertedRange;
      },
      [captureCurrentSelection, flushDomInput, pushInternalCheckpoint]
    );

    const applyInlineEquationUpdate = useCallback(
      (
        nextSession: ActiveInlineEquationSession,
        _recordHistory = false,
        syncParagraph = true
      ) => {
        activeInlineMathRef.current = nextSession;
        setActiveInlineMath(nextSession);
        onActiveInlineEquationChangeRef.current?.(nextSession);
        if (!syncParagraph) return;

        const base = getCaretRunStyle(
          paragraphsRef.current,
          nextSession.selectionRange.start,
          defaultsRef.current
        );
        const activeStyle = resolveRunStyle(
          {
            ...base,
            fontSize: nextSession.fontSize,
            color: nextSession.color,
          },
          defaultsRef.current
        );
        const safeMath: TextRunMath = {
          latex: nextSession.latex || '\\square',
          ...(nextSession.displayMode ? { displayMode: true } : {}),
        };
        const { paragraphs: next } = replaceRangeWithMathRun(
          paragraphsRef.current,
          nextSession.selectionRange,
          safeMath,
          activeStyle,
          defaultsRef.current
        );
        paragraphsRef.current = next;
        lastSelectionRef.current = nextSession.selectionRange;
        onChangeParagraphsRef.current(next, false);
      },
      []
    );

    const focusInlineEquationInput = useCallback(() => {
      inlineEqInputRef.current?.focus({ preventScroll: true });
    }, []);

    const finishInlineEquationEditing = useCallback(
      (restoreTextCaret = true, targetCaretOffset?: number) => {
        const cur = activeInlineMathRef.current;
        if (!cur) return;
        const caretTarget =
          targetCaretOffset !== undefined ? targetCaretOffset : cur.selectionRange.end;
        const targetParagraphs = paragraphsRef.current;
        const textStyle = getTextStyleForMathBoundary(
          targetParagraphs,
          caretTarget,
          defaultsRef.current,
          lastKnownActiveStyleRef.current
        );

        inlineEqEmptyDeleteArmedRef.current = false;
        activeInlineMathRef.current = null;
        setActiveInlineMath(null);
        onActiveInlineEquationChangeRef.current?.(null);
        internalHistoryRef.current.breakBurst();
        pendingStyleRef.current = null;
        lastKnownActiveStyleRef.current = textStyle;

        if (restoreTextCaret) {
          // V1.11.11: Devolver foco explícito a editableRef y anclar el cursor en un nodo de texto estilizado fuera de .rt-math-chip
          lastSelectionRef.current = { start: caretTarget, end: caretTarget };
          desiredSelectionRef.current = { start: caretTarget, end: caretTarget };
          restoreFocusAfterSyncRef.current = true;
          pendingExternalSyncRef.current = true;
        }
        onChangeParagraphsRef.current(targetParagraphs, false);

        if (restoreTextCaret) {
          const restoreFocusAndCaret = () => {
            if (activeInlineMathRef.current) return;
            const el = editableRef.current;
            if (!el) return;
            el.focus({ preventScroll: true });
            writeDomSelectionRange(
              el,
              paragraphsRef.current,
              caretTarget,
              caretTarget,
              textStyle,
              resolveColorRef.current
            );
            el.scrollLeft = 0;
            el.scrollTop = 0;
            refreshSummary(paragraphsRef.current);
          };
          restoreFocusAndCaret();
          requestAnimationFrame(restoreFocusAndCaret);
        }
      },
      [refreshSummary]
    );

    const insertInlineEquationSnippet = useCallback(
      (snippet: string) => {
        const cur = activeInlineMathRef.current;
        if (!cur) return;
        pushInternalCheckpoint('discrete');
        const next = applySnippetAtCursor(cur.latex, cur.cursor, snippet, cur.selection);
        applyInlineEquationUpdate(
          { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
          false,
          true
        );
        requestAnimationFrame(() => {
          inlineEqInputRef.current?.focus({ preventScroll: true });
        });
      },
      [applyInlineEquationUpdate, pushInternalCheckpoint]
    );

    const replaceInlineEquationLatex = useCallback(
      (latex: string) => {
        const cur = activeInlineMathRef.current;
        if (!cur) return;
        pushInternalCheckpoint('discrete');
        applyInlineEquationUpdate(
          {
            ...cur,
            latex: latex || '\\square',
            cursor: getInitialEditCursor(latex || '\\square'),
            selection: null,
          },
          false,
          true
        );
        requestAnimationFrame(() => {
          inlineEqInputRef.current?.focus({ preventScroll: true });
        });
      },
      [applyInlineEquationUpdate, pushInternalCheckpoint]
    );

    const updateInlineEquationMeta = useCallback(
      (patch: { fontSize?: number; color?: string; displayMode?: boolean }) => {
        const cur = activeInlineMathRef.current;
        if (!cur) return;
        pushInternalCheckpoint('discrete');
        if (patch.displayMode !== undefined) {
          pendingExternalSyncRef.current = true;
        }
        applyInlineEquationUpdate(
          {
            ...cur,
            ...(patch.fontSize !== undefined
              ? { fontSize: sanitizeStoredFontSize(patch.fontSize, cur.fontSize) }
              : {}),
            ...(patch.color ? { color: patch.color } : {}),
            ...(patch.displayMode !== undefined ? { displayMode: patch.displayMode } : {}),
          },
          false,
          true
        );
        requestAnimationFrame(() => {
          inlineEqInputRef.current?.focus({ preventScroll: true });
        });
      },
      [applyInlineEquationUpdate, pushInternalCheckpoint]
    );

    const jumpNextInlineEquationPlaceholder = useCallback(() => {
      const cur = activeInlineMathRef.current;
      if (!cur) return;
      internalHistoryRef.current.breakBurst();
      const nextCursor = jumpToNextSlotCursor(cur.latex, cur.cursor, false);
      applyInlineEquationUpdate({ ...cur, cursor: nextCursor, selection: null }, false, false);
      requestAnimationFrame(() => {
        inlineEqInputRef.current?.focus({ preventScroll: true });
      });
    }, [applyInlineEquationUpdate]);

    // V1.11.10-1: Deshacer y Rehacer internos para texto y ecuaciones embebidas sin modificar la pila global
    const applyInternalSnapshot = useCallback(
      (snap: RichTextInternalSnapshot) => {
        const nextParas = cloneRichParagraphs(snap.paragraphs);
        const nextInline = cloneInlineMathSession(snap.inlineMath);
        pendingStyleRef.current = null;
        typingBurstRef.current = false;
        dirtyFromInputRef.current = false;
        if (inputDebounceRef.current !== null) {
          window.clearTimeout(inputDebounceRef.current);
          inputDebounceRef.current = null;
        }
        paragraphsRef.current = nextParas;
        lastSelectionRef.current = { ...snap.selection };
        activeInlineMathRef.current = nextInline;
        setActiveInlineMath(nextInline);
        onActiveInlineEquationChangeRef.current?.(nextInline);
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { ...snap.selection };
        restoreFocusAfterSyncRef.current = !nextInline;
        onChangeParagraphsRef.current(nextParas, false);
        refreshSummary(nextParas);
        if (nextInline) {
          requestAnimationFrame(() => {
            inlineEqInputRef.current?.focus({ preventScroll: true });
          });
        }
      },
      [cloneInlineMathSession, cloneRichParagraphs, refreshSummary]
    );

    const performInternalUndo = useCallback((): boolean => {
      const latestParagraphs = dirtyFromInputRef.current
        ? flushDomInput(false)
        : paragraphsRef.current;
      const latestSel = activeInlineMathRef.current
        ? lastSelectionRef.current
        : captureCurrentSelection(latestParagraphs);
      const currentSnap: RichTextInternalSnapshot = {
        paragraphs: cloneRichParagraphs(latestParagraphs),
        selection: { ...latestSel },
        inlineMath: cloneInlineMathSession(activeInlineMathRef.current),
      };
      const prev = internalHistoryRef.current.undo(currentSnap);
      if (!prev) return false;
      applyInternalSnapshot(prev);
      return true;
    }, [applyInternalSnapshot, captureCurrentSelection, cloneInlineMathSession, cloneRichParagraphs, flushDomInput]);

    const performInternalRedo = useCallback((): boolean => {
      const latestParagraphs = dirtyFromInputRef.current
        ? flushDomInput(false)
        : paragraphsRef.current;
      const latestSel = activeInlineMathRef.current
        ? lastSelectionRef.current
        : captureCurrentSelection(latestParagraphs);
      const currentSnap: RichTextInternalSnapshot = {
        paragraphs: cloneRichParagraphs(latestParagraphs),
        selection: { ...latestSel },
        inlineMath: cloneInlineMathSession(activeInlineMathRef.current),
      };
      const next = internalHistoryRef.current.redo(currentSnap);
      if (!next) return false;
      applyInternalSnapshot(next);
      return true;
    }, [applyInternalSnapshot, captureCurrentSelection, cloneInlineMathSession, cloneRichParagraphs, flushDomInput]);

    useImperativeHandle(
      ref,
      () => ({
        applyStyle,
        stepFontSize,
        applyAlign,
        applyListStyle,
        insertOrUpdateMath,
        openInlineEquation: () => openEquationForCurrentSelection(),
        insertInlineEquationSnippet,
        replaceInlineEquationLatex,
        updateInlineEquationMeta,
        jumpNextInlineEquationPlaceholder,
        finishInlineEquationEditing,
        focusInlineEquationInput,
        getSelectionSummary: () =>
          computeSummary(lastSelectionRef.current, pendingStyleRef.current),
        getSelectionRange: () => {
          const latestParagraphs = dirtyFromInputRef.current
            ? flushDomInput(false)
            : paragraphsRef.current;
          return activeInlineMathRef.current
            ? lastSelectionRef.current
            : captureCurrentSelection(latestParagraphs);
        },
        getPlainText: () => paragraphsToPlainText(flushDomInput(false)),
        insertTextAt,
        focus: () => {
          if (activeInlineMathRef.current && inlineEqInputRef.current) {
            inlineEqInputRef.current.focus({ preventScroll: true });
            return;
          }
          const el = editableRef.current;
          if (!el) return;
          el.focus({ preventScroll: true });
          const focusStyle = getTextStyleForMathBoundary(
            paragraphsRef.current,
            lastSelectionRef.current.start,
            defaultsRef.current,
            lastKnownActiveStyleRef.current
          );
          writeDomSelectionRange(
            el,
            paragraphsRef.current,
            lastSelectionRef.current.start,
            lastSelectionRef.current.end,
            focusStyle,
            resolveColorRef.current
          );
        },
        undo: performInternalUndo,
        redo: performInternalRedo,
        pushCheckpoint: (kind: EditorHistoryBurstKind = 'discrete') => {
          const latestParagraphs = dirtyFromInputRef.current
            ? flushDomInput(false)
            : paragraphsRef.current;
          const latestSel = activeInlineMathRef.current
            ? lastSelectionRef.current
            : captureCurrentSelection(latestParagraphs);
          pushInternalCheckpoint(kind, latestParagraphs, latestSel);
        },
        canUndo: () => internalHistoryRef.current.canUndo(),
        canRedo: () => internalHistoryRef.current.canRedo(),
      }),
      [
        applyAlign,
        applyListStyle,
        applyStyle,
        captureCurrentSelection,
        computeSummary,
        finishInlineEquationEditing,
        flushDomInput,
        focusInlineEquationInput,
        insertInlineEquationSnippet,
        insertOrUpdateMath,
        insertTextAt,
        jumpNextInlineEquationPlaceholder,
        performInternalRedo,
        performInternalUndo,
        pushInternalCheckpoint,
        replaceInlineEquationLatex,
        stepFontSize,
        updateInlineEquationMeta,
      ]
    );

    const handleBeforeInput = (e: React.FormEvent<HTMLDivElement>) => {
      if (activeInlineMathRef.current) {
        e.preventDefault();
        e.stopPropagation();
        inlineEqInputRef.current?.focus({ preventScroll: true });
        return;
      }
      if (composingRef.current) return;
      const native = e.nativeEvent as InputEvent;
      const inputType = native.inputType || '';
      const isDeleteInput = inputType.startsWith('delete');
      const isDiscreteInput =
        inputType === 'insertFromPaste' ||
        inputType === 'insertFromDrop' ||
        inputType === 'insertFromYank' ||
        inputType.startsWith('format');
      const burstKind: EditorHistoryBurstKind = isDiscreteInput
        ? 'discrete'
        : isDeleteInput
        ? 'delete'
        : 'type';

      if (
        (inputType === 'insertText' || inputType === 'insertReplacementText') &&
        typeof native.data === 'string' &&
        native.data.length > 0
      ) {
        const winSel = window.getSelection?.();
        const anchorNode = winSel?.anchorNode ?? null;
        const anchorEl = anchorNode
          ? anchorNode.nodeType === 1
            ? (anchorNode as HTMLElement)
            : anchorNode.parentElement
          : null;
        const insideStyledSpan = Boolean(
          anchorEl?.closest?.('[data-rt-r]') && !anchorEl?.closest?.('[data-rt-math="1"]')
        );

        // V1.11.11: Si hay estilo pendiente O el cursor cayó fuera de un span estilizado (p. ej. tras un chip matemático),
        // insertar el texto con el color y tipografía originales del cuadro para evitar texto blanco sin estilo
        if (pendingStyleRef.current || !insideStyledSpan) {
          e.preventDefault();
          const latestParagraphs = flushDomInput(false);
          const sel = captureCurrentSelection(latestParagraphs);
          pushInternalCheckpoint('type', latestParagraphs, sel);
          const caretBase = getTextStyleForMathBoundary(
            latestParagraphs,
            sel.start,
            defaultsRef.current,
            lastKnownActiveStyleRef.current
          );
          const activeStyle = resolveRunStyle(
            { ...caretBase, ...(pendingStyleRef.current || {}) },
            defaultsRef.current
          );
          pendingStyleRef.current = null;
          lastKnownActiveStyleRef.current = activeStyle;

          const { paragraphs: next, caretOffset } = insertTextAtRange(
            latestParagraphs,
            sel,
            native.data,
            activeStyle,
            defaultsRef.current
          );
          pendingExternalSyncRef.current = true;
          desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
          restoreFocusAfterSyncRef.current = true;
          typingBurstRef.current = true;
          onChangeParagraphsRef.current(next, false);
          return;
        }
      }

      // V1.11.10-1: Captura estado previo en la pila interna antes de mutaciones nativas de contentEditable
      if (inputType !== 'historyUndo' && inputType !== 'historyRedo') {
        const shouldSyncBefore =
          dirtyFromInputRef.current &&
          (burstKind === 'discrete' || lastRecordedBurstKindRef.current !== burstKind);
        const baseParas = shouldSyncBefore ? flushDomInput(false) : paragraphsRef.current;
        const baseSel = captureCurrentSelection(baseParas);
        pushInternalCheckpoint(burstKind, baseParas, baseSel);
      }
    };

    const handleInput = () => {
      if (composingRef.current) return;
      dirtyFromInputRef.current = true;
      setSpellMenu(null);
      notifyMeasuredSize(editableRef.current);
      if (inputDebounceRef.current !== null) {
        window.clearTimeout(inputDebounceRef.current);
      }
      inputDebounceRef.current = window.setTimeout(() => {
        flushDomInput(false);
      }, 90);
      // Debounce de ~300 ms al terminar de escribir para no afectar el rendimiento de escritura
      scheduleSpellcheck(300);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (activeInlineMathRef.current) {
        e.preventDefault();
        inlineEqInputRef.current?.focus({ preventScroll: true });
        return;
      }
      if (composingRef.current) return;

      const ctrl = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      if (ctrl && keyLower === 'b') {
        e.preventDefault();
        const nextBold = summary.bold === true ? false : true;
        applyStyle({ bold: nextBold }, { restoreFocus: true });
        return;
      }
      if (ctrl && keyLower === 'i') {
        e.preventDefault();
        const nextItalic = summary.italic === true ? false : true;
        applyStyle({ italic: nextItalic }, { restoreFocus: true });
        return;
      }
      if (ctrl && keyLower === 'u') {
        e.preventDefault();
        const nextUnderline = summary.underline === true ? false : true;
        applyStyle({ underline: nextUnderline }, { restoreFocus: true });
        return;
      }
      if (ctrl && keyLower === 'j') {
        e.preventDefault();
        applyAlign('justify', { restoreFocus: true });
        return;
      }
      if (ctrl && keyLower === 'z') {
        e.preventDefault();
        // V1.11.10-1: Deshacer/Rehacer interno en editor de texto y celda sin afectar la pizarra
        if (e.shiftKey) performInternalRedo();
        else performInternalUndo();
        return;
      }
      if (ctrl && keyLower === 'y') {
        e.preventDefault();
        performInternalRedo();
        return;
      }

      if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'Home' ||
        e.key === 'End'
      ) {
        internalHistoryRef.current.breakBurst();
      }

      // V1.11.11: Navegación con ArrowLeft/ArrowRight y Backspace/Delete sin atascos en fronteras contentEditable="false"
      if (
        !ctrl &&
        !e.altKey &&
        editableRef.current &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      ) {
        const el = editableRef.current;
        const latestParagraphs = dirtyFromInputRef.current
          ? flushDomInput(false)
          : paragraphsRef.current;
        const dirSel =
          readDomDirectionalSelection(el, latestParagraphs) ?? {
            ...captureCurrentSelection(latestParagraphs),
            anchor: lastSelectionRef.current.start,
            focus: lastSelectionRef.current.end,
          };

        if (!e.shiftKey && dirSel.start === dirSel.end) {
          const boundary = getMathBoundaryInfo(latestParagraphs, dirSel.start);
          if (e.key === 'ArrowLeft' && boundary.beforeIsMath) {
            e.preventDefault();
            const nextOffset = Math.max(0, dirSel.start - 1);
            const anchorStyle = getTextStyleForMathBoundary(
              latestParagraphs,
              nextOffset,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            lastSelectionRef.current = { start: nextOffset, end: nextOffset };
            pendingStyleRef.current = null;
            writeDomSelectionRange(
              el,
              latestParagraphs,
              nextOffset,
              nextOffset,
              anchorStyle,
              resolveColorRef.current
            );
            refreshSummary(latestParagraphs);
            return;
          }
          if (e.key === 'ArrowRight' && boundary.afterIsMath) {
            e.preventDefault();
            const nextOffset = dirSel.start + 1;
            const anchorStyle = getTextStyleForMathBoundary(
              latestParagraphs,
              nextOffset,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            lastSelectionRef.current = { start: nextOffset, end: nextOffset };
            pendingStyleRef.current = null;
            writeDomSelectionRange(
              el,
              latestParagraphs,
              nextOffset,
              nextOffset,
              anchorStyle,
              resolveColorRef.current
            );
            refreshSummary(latestParagraphs);
            return;
          }
        } else if (e.shiftKey) {
          const focusBoundary = getMathBoundaryInfo(latestParagraphs, dirSel.focus);
          if (e.key === 'ArrowLeft' && focusBoundary.beforeIsMath) {
            e.preventDefault();
            const nextFocus = Math.max(0, dirSel.focus - 1);
            const nextSel = {
              start: Math.min(dirSel.anchor, nextFocus),
              end: Math.max(dirSel.anchor, nextFocus),
            };
            lastSelectionRef.current = nextSel;
            writeDomSelectionRange(
              el,
              latestParagraphs,
              nextSel.start,
              nextSel.end,
              undefined,
              resolveColorRef.current,
              { anchor: dirSel.anchor, focus: nextFocus }
            );
            refreshSummary(latestParagraphs);
            return;
          }
          if (e.key === 'ArrowRight' && focusBoundary.afterIsMath) {
            e.preventDefault();
            const totalLen = paragraphsToPlainText(latestParagraphs).length;
            const nextFocus = Math.min(totalLen, dirSel.focus + 1);
            const nextSel = {
              start: Math.min(dirSel.anchor, nextFocus),
              end: Math.max(dirSel.anchor, nextFocus),
            };
            lastSelectionRef.current = nextSel;
            writeDomSelectionRange(
              el,
              latestParagraphs,
              nextSel.start,
              nextSel.end,
              undefined,
              resolveColorRef.current,
              { anchor: dirSel.anchor, focus: nextFocus }
            );
            refreshSummary(latestParagraphs);
            return;
          }
        }
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (spellMenu) {
          setSpellMenu(null);
          return;
        }
        flushDomInput(false);
        typingBurstRef.current = false;
        editableRef.current?.blur();
        onFinish?.();
        return;
      }

      // V1.11.9-21: Al borrar todo el texto seleccionado con Backspace/Delete, preservar el estilo del objeto/selección
      if ((e.key === 'Backspace' || e.key === 'Delete') && editableRef.current) {
        const curSel = readDomSelectionRange(editableRef.current, paragraphsRef.current);
        const totalLen = paragraphsToPlainText(paragraphsRef.current).length;
        if (curSel && curSel.start === 0 && curSel.end >= totalLen && totalLen > 0) {
          const selSum = getSelectionStyleSummary(
            paragraphsRef.current,
            curSel,
            pendingStyleRef.current,
            defaultsRef.current
          );
          const prevKnown = lastKnownActiveStyleRef.current;
          const preserved: ResolvedTextRunStyle = {
            bold: selSum.bold === 'mixed' ? prevKnown.bold : selSum.bold,
            italic: selSum.italic === 'mixed' ? prevKnown.italic : selSum.italic,
            underline: selSum.underline === 'mixed' ? prevKnown.underline : selSum.underline,
            strikethrough:
              selSum.strikethrough === 'mixed'
                ? prevKnown.strikethrough
                : selSum.strikethrough,
            fontSize: selSum.fontSize === 'mixed' ? prevKnown.fontSize : selSum.fontSize,
            color: selSum.color === 'mixed' ? prevKnown.color : selSum.color,
            fontFamily: selSum.fontFamily === 'mixed' ? prevKnown.fontFamily : selSum.fontFamily,
          };
          lastKnownActiveStyleRef.current = preserved;
          pendingStyleRef.current = { ...preserved };
        } else if (!e.shiftKey && !ctrl && !e.altKey && curSel && curSel.start === curSel.end) {
          // V1.11.11: Si el cursor está adyacente a un chip matemático (p. ej. sobre el ancla \u200B), borrar el chip atómico directamente
          const latestParagraphs = dirtyFromInputRef.current
            ? flushDomInput(false)
            : paragraphsRef.current;
          const boundary = getMathBoundaryInfo(latestParagraphs, curSel.start);
          const removeRange: TextSelectionRange | null =
            e.key === 'Backspace' && boundary.beforeIsMath
              ? { start: curSel.start - 1, end: curSel.start }
              : e.key === 'Delete' && boundary.afterIsMath
              ? { start: curSel.start, end: curSel.start + 1 }
              : null;
          if (removeRange) {
            e.preventDefault();
            pushInternalCheckpoint('delete', latestParagraphs, curSel);
            const { paragraphs: next, caretOffset } = removeRangeFromParagraphs(
              latestParagraphs,
              removeRange,
              defaultsRef.current
            );
            const postStyle = getTextStyleForMathBoundary(
              next,
              caretOffset,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            lastKnownActiveStyleRef.current = postStyle;
            pendingStyleRef.current = null;
            typingBurstRef.current = false;
            pendingExternalSyncRef.current = true;
            desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
            restoreFocusAfterSyncRef.current = true;
            onChangeParagraphsRef.current(next, false);
            return;
          }

          // Al pulsar Backspace al inicio (offset 0) de un elemento de lista, salir de la lista en ese párrafo antes de fusionar
          if (e.key === 'Backspace') {
            const pos = flatOffsetToParagraphPos(latestParagraphs, curSel.start);
            const curP = latestParagraphs[pos.paragraphIndex];
            if (
              pos.localOffset === 0 &&
              curP &&
              normalizeListStyle(curP.listStyle, 'none') !== 'none'
            ) {
              e.preventDefault();
              pushInternalCheckpoint('discrete', latestParagraphs, curSel);
              const next = applyParagraphListStyleToRange(
                latestParagraphs,
                curSel,
                'none',
                defaultsRef.current
              );
              typingBurstRef.current = false;
              pendingExternalSyncRef.current = true;
              desiredSelectionRef.current = { start: curSel.start, end: curSel.end };
              restoreFocusAfterSyncRef.current = true;
              onChangeParagraphsRef.current(next, false);
              return;
            }
          }
        }
      }

      // V1.11.10-7: Shift+Enter inserta un salto de párrafo limpio (preserva estilo y viñetas/numeración en celdas y cuadros)
      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        pushInternalCheckpoint('discrete', latestParagraphs, sel);
        const caretBase = getTextStyleForMathBoundary(
          latestParagraphs,
          sel.start,
          defaultsRef.current,
          lastKnownActiveStyleRef.current
        );
        const activeStyle = resolveRunStyle(
          { ...caretBase, ...(pendingStyleRef.current || {}) },
          defaultsRef.current
        );
        const { paragraphs: next, caretOffset } = insertTextAtRange(
          latestParagraphs,
          sel,
          '\n',
          activeStyle,
          defaultsRef.current
        );
        pendingStyleRef.current = { ...activeStyle };
        typingBurstRef.current = false;
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
        restoreFocusAfterSyncRef.current = true;
        onChangeParagraphsRef.current(next, false);
        return;
      }

      // Delega navegación entre celdas (Tab, Shift+Tab, Enter, flechas) cuando está dentro de una tabla
      if (onTableCellKeyDown) {
        const el = editableRef.current;
        const selRange = readDomSelectionRange(el, paragraphsRef.current);
        const totalLen = paragraphsToPlainText(paragraphsRef.current).length;
        const atStart = selRange ? selRange.start === 0 && selRange.end === 0 : false;
        const atEnd = selRange
          ? selRange.start >= totalLen && selRange.end >= totalLen
          : false;
        const hasSelection = selRange ? selRange.end > selRange.start : false;
        const handled = onTableCellKeyDown(e, {
          atStart,
          atEnd,
          hasSelection,
          flush: () => flushDomInput(false),
        });
        if (handled) {
          return;
        }
      }

      // En cuadros de texto normales, Enter dentro de una lista crea un nuevo <li> limpio o sale de la lista si el ítem está vacío
      if (!onTableCellKeyDown && e.key === 'Enter' && !e.shiftKey && !ctrl && !e.altKey) {
        const latestParagraphs = flushDomInput(false);
        const sel = captureCurrentSelection(latestParagraphs);
        const pos = flatOffsetToParagraphPos(latestParagraphs, sel.start);
        const curP = latestParagraphs[pos.paragraphIndex];
        const curListStyle = normalizeListStyle(curP?.listStyle, 'none');
        if (curP && curListStyle !== 'none') {
          e.preventDefault();
          const isCurEmpty =
            sel.start === sel.end &&
            (curP.runs || []).every((r) => !isMathRun(r) && (r.text || '').length === 0);
          pushInternalCheckpoint('discrete', latestParagraphs, sel);
          if (isCurEmpty) {
            const next = applyParagraphListStyleToRange(
              latestParagraphs,
              sel,
              'none',
              defaultsRef.current
            );
            typingBurstRef.current = false;
            pendingExternalSyncRef.current = true;
            desiredSelectionRef.current = { start: sel.start, end: sel.end };
            restoreFocusAfterSyncRef.current = true;
            onChangeParagraphsRef.current(next, false);
            return;
          }
          const caretBase = getTextStyleForMathBoundary(
            latestParagraphs,
            sel.start,
            defaultsRef.current,
            lastKnownActiveStyleRef.current
          );
          const activeStyle = resolveRunStyle(
            { ...caretBase, ...(pendingStyleRef.current || {}) },
            defaultsRef.current
          );
          const { paragraphs: next, caretOffset } = insertTextAtRange(
            latestParagraphs,
            sel,
            '\n',
            activeStyle,
            defaultsRef.current
          );
          pendingStyleRef.current = { ...activeStyle };
          typingBurstRef.current = false;
          pendingExternalSyncRef.current = true;
          desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
          restoreFocusAfterSyncRef.current = true;
          onChangeParagraphsRef.current(next, false);
          return;
        }
      }

      // V1.11.11: Respaldo para ArrowUp/ArrowDown cuando Blink queda detenido junto a un chip contentEditable="false"
      if (
        !ctrl &&
        !e.altKey &&
        !e.shiftKey &&
        editableRef.current &&
        (e.key === 'ArrowUp' || e.key === 'ArrowDown')
      ) {
        const el = editableRef.current;
        const latestParas = dirtyFromInputRef.current
          ? flushDomInput(false)
          : paragraphsRef.current;
        const beforeSel = readDomSelectionRange(el, latestParas);
        const winSel = window.getSelection?.();
        const beforeNode = winSel?.focusNode ?? null;
        const beforeOffset = winSel?.focusOffset ?? 0;
        const boundary = beforeSel ? getMathBoundaryInfo(latestParas, beforeSel.start) : null;
        const inAnchor =
          beforeNode &&
          (beforeNode.nodeType === 1
            ? (beforeNode as HTMLElement).closest?.('[data-rt-caret-anchor="1"]')
            : beforeNode.parentElement?.closest?.('[data-rt-caret-anchor="1"]'));

        if (
          beforeSel &&
          beforeSel.start === beforeSel.end &&
          (boundary?.beforeIsMath || boundary?.afterIsMath || Boolean(inAnchor))
        ) {
          const arrowDir = e.key;
          requestAnimationFrame(() => {
            const liveEl = editableRef.current;
            if (!liveEl || document.activeElement !== liveEl || activeInlineMathRef.current) return;
            const liveWin = window.getSelection?.();
            if (
              !liveWin ||
              liveWin.rangeCount === 0 ||
              liveWin.focusNode !== beforeNode ||
              liveWin.focusOffset !== beforeOffset
            ) {
              return;
            }
            const curParas = paragraphsRef.current;
            const pos = flatOffsetToParagraphPos(curParas, beforeSel.start);
            const targetPIdx =
              arrowDir === 'ArrowUp'
                ? pos.paragraphIndex - 1
                : pos.paragraphIndex + 1;
            if (targetPIdx < 0 || targetPIdx >= curParas.length) return;

            let pStart = 0;
            for (let i = 0; i < targetPIdx; i++) {
              pStart += curParas[i].runs.reduce((s, r) => s + r.text.length, 0) + 1;
            }
            const targetLen = curParas[targetPIdx].runs.reduce((s, r) => s + r.text.length, 0);
            const targetOffset = pStart + Math.min(targetLen, pos.localOffset);
            const anchorStyle = getTextStyleForMathBoundary(
              curParas,
              targetOffset,
              defaultsRef.current,
              lastKnownActiveStyleRef.current
            );
            lastSelectionRef.current = { start: targetOffset, end: targetOffset };
            writeDomSelectionRange(
              liveEl,
              curParas,
              targetOffset,
              targetOffset,
              anchorStyle,
              resolveColorRef.current
            );
            refreshSummary(curParas);
          });
        }
      }
    };

    const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();

      const html = e.clipboardData?.getData('text/html') ?? '';
      const plain = e.clipboardData?.getData('text/plain') ?? '';

      // Si se pega un rango tabular desde editores externos o de hojas de cálculo dentro de una tabla, delega la expansión multicelda
      if (onTablePaste && onTablePaste(plain, html)) {
        typingBurstRef.current = false;
        pendingStyleRef.current = null;
        return;
      }

      const latestParagraphs = flushDomInput(false);
      const sel = captureCurrentSelection(latestParagraphs);
      const caretBase = getCaretRunStyle(latestParagraphs, sel.start, defaultsRef.current);
      const baseStyle = resolveRunStyle(
        { ...caretBase, ...(pendingStyleRef.current || {}) },
        defaultsRef.current
      );

      const pastedParagraphs = parseSanitizedHtmlToParagraphs(html, plain, baseStyle, {
        allowSpanStyles: false,
      });
      const { paragraphs: next, caretOffset } = insertParagraphsAtRange(
        latestParagraphs,
        sel,
        pastedParagraphs,
        defaultsRef.current
      );

      pushInternalCheckpoint('discrete', latestParagraphs, sel);
      typingBurstRef.current = false;
      pendingStyleRef.current = null;
      pendingExternalSyncRef.current = true;
      desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
      restoreFocusAfterSyncRef.current = true;
      onChangeParagraphsRef.current(next, false);
    };

    const handleCompositionStart = () => {
      const latestParagraphs = flushDomInput(false);
      const sel = captureCurrentSelection(latestParagraphs);
      pushInternalCheckpoint('type', latestParagraphs, sel);
      composingRef.current = true;
    };

    const handleCompositionEnd = () => {
      composingRef.current = false;
      dirtyFromInputRef.current = true;
      handleInput();
    };

    // Detecta clic derecho sobre una palabra marcada en rojo y despliega sugerencias personalizadas
    const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
      try {
        if (!spellcheckEnabled) return;
        const el = editableRef.current;
        if (!el) return;

        // Asegura que el índice del DOM coincide con los últimos cambios escritos
        const freshEntries = collectSpellcheckRangesFromDom(el, lang);
        misspelledEntriesRef.current = freshEntries;
        if (freshEntries.length === 0) return;

        const cx = e.clientX;
        const cy = e.clientY;
        let hit: MisspelledDomEntry | null = null;

        if (cx > 0 || cy > 0) {
          for (const entry of freshEntries) {
            const rects = entry.range.getClientRects();
            for (let i = 0; i < rects.length; i++) {
              const r = rects[i];
              if (
                cx >= r.left - 3 &&
                cx <= r.right + 3 &&
                cy >= r.top - 4 &&
                cy <= r.bottom + 5
              ) {
                hit = entry;
                break;
              }
            }
            if (hit) break;
          }
        }

        // Respaldo para tecla de menú contextual si el cursor está dentro de una palabra con error
        if (!hit && cx === 0 && cy === 0) {
          const sel = readDomSelectionRange(el, paragraphsRef.current);
          if (sel) {
            hit =
              freshEntries.find(
                (entry) => sel.start >= entry.start && sel.start <= entry.end
              ) ?? null;
          }
        }

        if (!hit) {
          setSpellMenu(null);
          return; // Fuera de palabra subrayada: conserva el menú normal del navegador/pizarra
        }

        e.preventDefault();
        e.stopPropagation();

        flushDomInput(false);
        const suggestions = getSpellSuggestions(hit.word, lang, 5);
        const hitRect = hit.range.getBoundingClientRect();
        setSpellMenu({
          x: cx > 0 ? cx : hitRect.left,
          y: cy > 0 ? cy : hitRect.bottom + 4,
          word: hit.word,
          start: hit.start,
          end: hit.end,
          suggestions,
        });
      } catch {
        setSpellMenu(null);
      }
    };

    // Reemplaza la palabra errónea preservando estilo de tramo y capitalización como un único paso de Deshacer
    const handleSelectSuggestion = useCallback(
      (suggestion: string) => {
        if (!spellMenu) return;
        const targetMenu = spellMenu;
        setSpellMenu(null);

        const latestParagraphs = flushDomInput(false);
        const currentPlain = paragraphsToPlainText(latestParagraphs);
        let start = targetMenu.start;
        let end = targetMenu.end;

        // Verifica si el desplazamiento sigue apuntando exactamente a la palabra marcada
        if (currentPlain.slice(start, end) !== targetMenu.word) {
          const idx = currentPlain.indexOf(targetMenu.word);
          if (idx === -1) return;
          start = idx;
          end = idx + targetMenu.word.length;
        }

        const cased = applySuggestionCase(targetMenu.word, suggestion);
        const { paragraphs: next, caretOffset } = replaceWordPreservingRunStyle(
          latestParagraphs,
          start,
          end,
          cased,
          defaultsRef.current
        );

        pushInternalCheckpoint('discrete', latestParagraphs);
        typingBurstRef.current = false;
        pendingStyleRef.current = null;
        pendingExternalSyncRef.current = true;
        desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
        restoreFocusAfterSyncRef.current = true;
        onChangeParagraphsRef.current(next, false);
      },
      [flushDomInput, pushInternalCheckpoint, spellMenu]
    );

    const handleIgnoreWord = useCallback(
      (word: string) => {
        setSpellMenu(null);
        ignoreWordForSession(word, lang);
        runSpellcheckNow();
        editableRef.current?.focus({ preventScroll: true });
      },
      [lang, runSpellcheckNow]
    );

    const handleAddToPersonalDict = useCallback(
      (word: string) => {
        setSpellMenu(null);
        addWordToPersonalDictionaryAndEngine(word);
        runSpellcheckNow();
        editableRef.current?.focus({ preventScroll: true });
      },
      [runSpellcheckNow]
    );

    const toggleStyleButtonClass = (state: boolean | 'mixed') => {
      if (state === true) {
        return 'bg-blue-600 text-white';
      }
      if (state === 'mixed') {
        return 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-100 border border-dashed border-slate-400 dark:border-slate-500';
      }
      return 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800';
    };

    const alignButtonClass = (al: TextAlign) =>
      summary.align === al
        ? 'bg-blue-600 text-white'
        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800';

    const safeFontValue =
      summary.fontFamily === 'mixed'
        ? '__mixed__'
        : summary.fontFamily || defaults.fontFamily || 'sans';
    const safeFontSizeInput: number | 'mixed' =
      summary.fontSize === 'mixed'
        ? 'mixed'
        : sanitizeStoredFontSize(summary.fontSize || defaults.fontSize || 18);
    const safeColorValue =
      summary.color === 'mixed'
        ? defaults.color || '#0f172a'
        : summary.color || defaults.color || '#0f172a';
    const resolvedCaretColor = (resolveColor ? resolveColor(safeColorValue) : safeColorValue) || '#2563eb';

    const openEquationForCurrentSelection = () => {
      if (activeInlineMathRef.current) {
        inlineEqInputRef.current?.focus({ preventScroll: true });
        return;
      }
      const latestParagraphs = flushDomInput(false);
      const sel = captureCurrentSelection(latestParagraphs);
      const activeSummary = getSelectionStyleSummary(
        latestParagraphs,
        sel,
        pendingStyleRef.current,
        defaultsRef.current
      );
      const fontSize =
        activeSummary.fontSize === 'mixed'
          ? defaultsRef.current.fontSize
          : activeSummary.fontSize || defaultsRef.current.fontSize;
      const color =
        activeSummary.color === 'mixed'
          ? defaultsRef.current.color
          : activeSummary.color || defaultsRef.current.color;

      const base = getCaretRunStyle(latestParagraphs, sel.start, defaultsRef.current);
      const activeStyle = resolveRunStyle(
        {
          ...base,
          ...(pendingStyleRef.current || {}),
          fontSize,
          color,
        },
        defaultsRef.current
      );

      pushInternalCheckpoint('discrete', latestParagraphs, sel);
      typingBurstRef.current = false;
      pendingStyleRef.current = null;
      const initialLatex = '\\square';
      const { paragraphs: next, caretOffset } = replaceRangeWithMathRun(
        latestParagraphs,
        sel,
        { latex: initialLatex },
        activeStyle,
        defaultsRef.current
      );
      const mathRange: TextSelectionRange = {
        start: Math.max(0, caretOffset - 1),
        end: caretOffset,
      };
      const session: ActiveInlineEquationSession = {
        latex: initialLatex,
        displayMode: false,
        fontSize: activeStyle.fontSize,
        color: activeStyle.color,
        selectionRange: mathRange,
        cursor: { path: [], offset: 0 },
      };

      activeInlineMathRef.current = session;
      setActiveInlineMath(session);
      onActiveInlineEquationChangeRef.current?.(session);

      paragraphsRef.current = next;
      lastSelectionRef.current = mathRange;
      pendingExternalSyncRef.current = true;
      restoreFocusAfterSyncRef.current = false;
      onChangeParagraphsRef.current(next, false);

      inlineEqInputRef.current?.focus({ preventScroll: true });
      requestAnimationFrame(() => {
        inlineEqInputRef.current?.focus({ preventScroll: true });
      });
    };

    const resolveClickedMathCursor = (
      mathSpan: HTMLElement,
      latex: string,
      clientX: number,
      clientY: number,
      isDrag = false
    ): MathCursor => {
      const htmlRoot = mathSpan.querySelector('.katex-html');
      if (!htmlRoot) return getInitialEditCursor(latex);

      let matchedEl = (
        document.elementFromPoint(clientX, clientY)?.closest?.('[data-p][data-i]') ?? null
      ) as HTMLElement | null;
      if (matchedEl && !htmlRoot.contains(matchedEl)) {
        matchedEl = null;
      }
      if (!matchedEl) {
        const atoms = Array.from(htmlRoot.querySelectorAll<HTMLElement>('[data-p][data-i]'));
        if (atoms.length === 0) return { path: [], offset: 0 };

        const rootRect = htmlRoot.getBoundingClientRect();
        if (clientX < rootRect.left - 8) return { path: [], offset: 0 };
        if (clientX > rootRect.right + 8) {
          return { path: [], offset: parseLatexToAst(latex).length };
        }
        let bestDist = Infinity;
        for (const atom of atoms) {
          const r = atom.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
          const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
          const dist = dx + dy * 2.5;
          if (dist < bestDist) {
            bestDist = dist;
            matchedEl = atom;
          }
        }
      }
      if (!matchedEl) return getInitialEditCursor(latex);
      const path = decodePath(matchedEl.getAttribute('data-p') || 'r');
      const idx = Number(matchedEl.getAttribute('data-i') || '0');
      const isSlot = matchedEl.getAttribute('data-s') === '1';
      if (isSlot) {
        if (isDrag) {
          const ast = parseLatexToAst(latex);
          const seq = getSeqAtPath(ast, path);
          if (seq && !(seq.length === 1 && seq[0].kind === 'slot')) {
            const rect = matchedEl.getBoundingClientRect();
            const goAfter = clientX >= rect.left + rect.width / 2;
            return { path, offset: goAfter ? idx + 1 : idx };
          }
        }
        return { path, offset: idx };
      }
      const rect = matchedEl.getBoundingClientRect();
      const goAfter = clientX >= rect.left + rect.width / 2;
      return { path, offset: goAfter ? idx + 1 : idx };
    };

    const handleEditableMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
      internalHistoryRef.current.breakBurst();
      inlineEqEmptyDeleteArmedRef.current = false;
      const target = e.target as HTMLElement | null;
      const mathSpan = target?.closest?.('[data-rt-math="1"]') as HTMLElement | null;
      if (mathSpan && editableRef.current?.contains(mathSpan)) {
        // Evita que contentEditable robe el foco del input oculto de ecuación
        e.preventDefault();
        e.stopPropagation();
        inlineEqInputRef.current?.focus({ preventScroll: true });

        // V1.11.9-6 / V1.11.16: Arrastre de selección AST bidireccional dentro de ecuación embebida activa
        if (mathSpan.getAttribute('data-rt-active-math') === '1' && activeInlineMathRef.current) {
          const curActive = activeInlineMathRef.current;
          const anchor = resolveClickedMathCursor(
            mathSpan,
            curActive.latex,
            e.clientX,
            e.clientY,
            false
          );
          if (e.shiftKey) {
            inlineEqDragAnchorRef.current = curActive.cursor;
            const res = buildBidirectionalMathSelection(
              curActive.latex,
              curActive.cursor,
              anchor
            );
            applyInlineEquationUpdate(
              { ...curActive, cursor: res.cursor, selection: res.selection },
              false,
              false
            );
            return;
          }

          inlineEqDragSelectingRef.current = true;
          inlineEqDragAnchorRef.current = anchor;
          inlineEqDragMovedRef.current = false;
          applyInlineEquationUpdate(
            { ...curActive, cursor: anchor, selection: null },
            false,
            false
          );

          if (inlineEqDragHandlersRef.current.move) {
            window.removeEventListener('mousemove', inlineEqDragHandlersRef.current.move);
          }
          if (inlineEqDragHandlersRef.current.up) {
            window.removeEventListener('mouseup', inlineEqDragHandlersRef.current.up);
          }

          const onMove = (ev: MouseEvent) => {
            if (!inlineEqDragSelectingRef.current || !inlineEqDragAnchorRef.current) return;
            const liveCur = activeInlineMathRef.current;
            if (!liveCur) return;
            const liveSpan = editableRef.current?.querySelector(
              '[data-rt-active-math="1"]'
            ) as HTMLElement | null;
            if (!liveSpan) return;
            const pt = resolveClickedMathCursor(
              liveSpan,
              liveCur.latex,
              ev.clientX,
              ev.clientY,
              true
            );
            const res = buildBidirectionalMathSelection(
              liveCur.latex,
              inlineEqDragAnchorRef.current,
              pt
            );
            if (res.selection || inlineEqDragMovedRef.current) {
              if (res.selection) inlineEqDragMovedRef.current = true;
              applyInlineEquationUpdate(
                {
                  ...liveCur,
                  cursor: res.cursor,
                  selection: res.selection,
                },
                false,
                false
              );
            }
          };

          const onUp = () => {
            inlineEqDragSelectingRef.current = false;
            inlineEqDragAnchorRef.current = null;
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            inlineEqDragHandlersRef.current = {};
          };

          inlineEqDragHandlersRef.current = { move: onMove, up: onUp };
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        }
        return;
      }
      if (activeInlineMathRef.current) {
        finishInlineEquationEditing(false);
      }
    };

    const handleEditableClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement | null;
      const mathSpan = target?.closest?.('[data-rt-math="1"]') as HTMLElement | null;
      const container = editableRef.current;
      if (!mathSpan || !container || !container.contains(mathSpan)) return;
      e.preventDefault();
      e.stopPropagation();

      // V1.11.9-6: Conservar rango recién arrastrado sin colapsarlo en el clic final
      if (inlineEqDragMovedRef.current && mathSpan.getAttribute('data-rt-active-math') === '1') {
        inlineEqDragMovedRef.current = false;
        inlineEqInputRef.current?.focus({ preventScroll: true });
        return;
      }

      flushDomInput(false);
      const pBlocks = getEditableBlockElements(container);
      const activeBlocks = pBlocks.length > 0 ? pBlocks : [container];
      let flatStart = 0;
      let found = false;
      for (let i = 0; i < activeBlocks.length; i++) {
        if (i > 0) flatStart += 1;
        const blk = activeBlocks[i];
        if (blk.contains(mathSpan)) {
          const res = measureOffsetBeforePoint(blk, mathSpan, 0);
          flatStart += res.count;
          found = true;
          break;
        }
        flatStart += measureDomNodeLength(blk);
      }
      if (!found) return;

      const latex = mathSpan.getAttribute('data-latex') ?? '\\square';
      const displayMode = mathSpan.getAttribute('data-display') === '1';
      const fontSize = sanitizeStoredFontSize(
        Number(mathSpan.getAttribute('data-font-size')) || defaultsRef.current.fontSize,
        defaultsRef.current.fontSize
      );
      const color = mathSpan.getAttribute('data-color') || defaultsRef.current.color;

      const isAlreadyActive =
        activeInlineMathRef.current &&
        activeInlineMathRef.current.selectionRange.start === flatStart;
      const nextCursor = isAlreadyActive
        ? resolveClickedMathCursor(mathSpan, latex, e.clientX, e.clientY)
        : getInitialEditCursor(latex);

      const session: ActiveInlineEquationSession = {
        latex,
        displayMode,
        fontSize,
        color,
        selectionRange: { start: flatStart, end: flatStart + 1 },
        cursor: nextCursor,
        selection: null,
      };
      activeInlineMathRef.current = session;
      setActiveInlineMath(session);
      onActiveInlineEquationChangeRef.current?.(session);
      lastSelectionRef.current = session.selectionRange;
      inlineEqInputRef.current?.focus({ preventScroll: true });
    };

    const commitInlineMathTextChunk = (raw: string) => {
      const cur = activeInlineMathRef.current;
      if (!raw || !cur) return;
      inlineEqEmptyDeleteArmedRef.current = false;
      pushInternalCheckpoint('type');
      // V1.11.9-2 / V1.11.9-6: Respeta subselección y bloques entre paréntesis balanceados
      const next = applyTextInputAtCursor(cur.latex, cur.cursor, raw, cur.selection);
      applyInlineEquationUpdate(
        { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
        false,
        true
      );
    };

    const handleInlineEqKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      e.stopPropagation();
      const cur = activeInlineMathRef.current;
      if (!cur) return;
      if (e.key !== 'Backspace' && e.key !== 'Delete' && e.key !== 'Shift' && e.key !== 'Control' && e.key !== 'Alt' && e.key !== 'Meta') {
        inlineEqEmptyDeleteArmedRef.current = false;
      }

      const ctrl = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();
      if (ctrl && keyLower === 'z') {
        e.preventDefault();
        // V1.11.10-1: Deshacer/Rehacer interno en ecuación embebida sin cerrar ni tocar el historial global
        if (e.shiftKey) performInternalRedo();
        else performInternalUndo();
        return;
      }
      if (ctrl && keyLower === 'y') {
        e.preventDefault();
        performInternalRedo();
        return;
      }

      // V1.11.9-6: Selección completa, copia, corte y reemplazo AST en ecuación embebida
      if (ctrl && keyLower === 'a') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        const ast = parseLatexToAst(cur.latex);
        const seq = getSeqAtPath(ast, cur.cursor.path);
        const path = seq ? cur.cursor.path : [];
        const len = seq ? seq.length : ast.length;
        const endCursor: MathCursor = { path, offset: len };
        applyInlineEquationUpdate(
          {
            ...cur,
            cursor: endCursor,
            selection: len > 0 ? { path, start: 0, end: len } : null,
          },
          false,
          false
        );
        return;
      }

      if (ctrl && keyLower === 'c') {
        e.preventDefault();
        const slice =
          cur.selection && cur.selection.start !== cur.selection.end
            ? getLatexSelectionSlice(cur.latex, cur.selection)
            : cur.latex;
        copyLatexTextToClipboard(slice);
        return;
      }

      if (ctrl && keyLower === 'x') {
        e.preventDefault();
        pushInternalCheckpoint('discrete');
        if (cur.selection && cur.selection.start !== cur.selection.end) {
          const slice = getLatexSelectionSlice(cur.latex, cur.selection);
          copyLatexTextToClipboard(slice);
          const next = deleteLatexSelection(cur.latex, cur.cursor, cur.selection);
          applyInlineEquationUpdate(
            { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
            false,
            true
          );
        } else {
          copyLatexTextToClipboard(cur.latex);
          applyInlineEquationUpdate(
            { ...cur, latex: '\\square', cursor: { path: [], offset: 0 }, selection: null },
            false,
            true
          );
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        finishInlineEquationEditing(true);
        return;
      }

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        pushInternalCheckpoint('type');
        const base =
          cur.selection && cur.selection.start !== cur.selection.end
            ? deleteLatexSelection(cur.latex, cur.cursor, cur.selection)
            : { latex: cur.latex, cursor: cur.cursor };
        const next = insertMathSpaceAtCursor(
          base.latex,
          base.cursor,
          e.shiftKey ? 'thin' : 'normal'
        );
        applyInlineEquationUpdate(
          { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
          false,
          true
        );
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        const nextCursor = jumpToNextSlotCursor(cur.latex, cur.cursor, e.shiftKey);
        applyInlineEquationUpdate({ ...cur, cursor: nextCursor, selection: null }, false, false);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        if (cur.latex.includes('\\square') && !ctrl) {
          const nextCursor = jumpToNextSlotCursor(cur.latex, cur.cursor, false);
          applyInlineEquationUpdate({ ...cur, cursor: nextCursor, selection: null }, false, false);
        } else {
          finishInlineEquationEditing(true);
        }
        return;
      }

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        if (e.shiftKey) {
          const res = stepShiftSelection(cur.latex, cur.cursor, cur.selection, 'left');
          applyInlineEquationUpdate(
            { ...cur, cursor: res.cursor, selection: res.selection },
            false,
            false
          );
          return;
        }
        if (cur.selection && cur.selection.start !== cur.selection.end) {
          const collapsedOffset = Math.min(cur.selection.start, cur.selection.end);
          applyInlineEquationUpdate(
            { ...cur, cursor: { path: cur.selection.path, offset: collapsedOffset }, selection: null },
            false,
            false
          );
          return;
        }
        if (!ctrl && !e.altKey && cur.cursor.path.length === 0 && cur.cursor.offset === 0) {
          finishInlineEquationEditing(true, cur.selectionRange.start);
          return;
        }
        applyInlineEquationUpdate(
          { ...cur, cursor: stepCursorLeft(cur.latex, cur.cursor), selection: null },
          false,
          false
        );
        return;
      }

      if (e.key === 'ArrowRight') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        if (e.shiftKey) {
          const res = stepShiftSelection(cur.latex, cur.cursor, cur.selection, 'right');
          applyInlineEquationUpdate(
            { ...cur, cursor: res.cursor, selection: res.selection },
            false,
            false
          );
          return;
        }
        if (cur.selection && cur.selection.start !== cur.selection.end) {
          const collapsedOffset = Math.max(cur.selection.start, cur.selection.end);
          applyInlineEquationUpdate(
            { ...cur, cursor: { path: cur.selection.path, offset: collapsedOffset }, selection: null },
            false,
            false
          );
          return;
        }
        const ast = parseLatexToAst(cur.latex);
        const isEmptySingleSlot = ast.length === 1 && ast[0].kind === 'slot';
        if (
          !ctrl &&
          !e.altKey &&
          cur.cursor.path.length === 0 &&
          (cur.cursor.offset >= ast.length || isEmptySingleSlot)
        ) {
          finishInlineEquationEditing(true, cur.selectionRange.end);
          return;
        }
        applyInlineEquationUpdate(
          { ...cur, cursor: stepCursorRight(cur.latex, cur.cursor), selection: null },
          false,
          false
        );
        return;
      }

      if (e.key === 'ArrowUp') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        applyInlineEquationUpdate(
          { ...cur, cursor: stepCursorVertical(cur.latex, cur.cursor, 'up'), selection: null },
          false,
          false
        );
        return;
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        applyInlineEquationUpdate(
          { ...cur, cursor: stepCursorVertical(cur.latex, cur.cursor, 'down'), selection: null },
          false,
          false
        );
        return;
      }

      if (e.key === 'Home') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        applyInlineEquationUpdate(
          {
            ...cur,
            cursor: {
              path: cur.cursor.offset === 0 ? [] : cur.cursor.path,
              offset: 0,
            },
            selection: null,
          },
          false,
          false
        );
        return;
      }

      if (e.key === 'End') {
        e.preventDefault();
        internalHistoryRef.current.breakBurst();
        const ast = parseLatexToAst(cur.latex);
        const seq = getSeqAtPath(ast, cur.cursor.path);
        applyInlineEquationUpdate(
          {
            ...cur,
            cursor: {
              path: cur.cursor.path,
              offset: seq ? seq.length : ast.length,
            },
            selection: null,
          },
          false,
          false
        );
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        const hasRange = Boolean(cur.selection && cur.selection.start !== cur.selection.end);
        if (hasRange && cur.selection) {
          inlineEqEmptyDeleteArmedRef.current = false;
          pushInternalCheckpoint('discrete');
          const next = deleteLatexSelection(cur.latex, cur.cursor, cur.selection);
          applyInlineEquationUpdate(
            { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
            false,
            true
          );
          return;
        }

        // V1.11.16: Nunca expulsar del editor al borrar contenido; solo quitar nodo vacío en 2.ª pulsación explícita
        if (isLatexEquationEffectivelyEmpty(cur.latex)) {
          if (!inlineEqEmptyDeleteArmedRef.current) {
            inlineEqEmptyDeleteArmedRef.current = true;
            try {
              window.dispatchEvent(
                new CustomEvent('abaco:notice', {
                  detail: {
                    message: 'Ecuación vacía: pulsa Borrar de nuevo para quitarla o Esc para volver al texto',
                  },
                })
              );
            } catch {
              // noop
            }
            return;
          }

          inlineEqEmptyDeleteArmedRef.current = false;
          const latestParagraphs = paragraphsRef.current;
          pushInternalCheckpoint('delete', latestParagraphs, cur.selectionRange);
          const { paragraphs: nextParas, caretOffset } = removeRangeFromParagraphs(
            latestParagraphs,
            cur.selectionRange,
            defaultsRef.current
          );
          const postStyle = getTextStyleForMathBoundary(
            nextParas,
            caretOffset,
            defaultsRef.current,
            lastKnownActiveStyleRef.current
          );
          activeInlineMathRef.current = null;
          setActiveInlineMath(null);
          onActiveInlineEquationChangeRef.current?.(null);
          internalHistoryRef.current.breakBurst();
          pendingStyleRef.current = null;
          lastKnownActiveStyleRef.current = postStyle;
          paragraphsRef.current = nextParas;
          lastSelectionRef.current = { start: caretOffset, end: caretOffset };
          desiredSelectionRef.current = { start: caretOffset, end: caretOffset };
          restoreFocusAfterSyncRef.current = true;
          pendingExternalSyncRef.current = true;
          onChangeParagraphsRef.current(nextParas, false);
          requestAnimationFrame(() => {
            if (activeInlineMathRef.current) return;
            const el = editableRef.current;
            if (!el) return;
            el.focus({ preventScroll: true });
            writeDomSelectionRange(
              el,
              paragraphsRef.current,
              caretOffset,
              caretOffset,
              postStyle,
              resolveColorRef.current
            );
            refreshSummary(paragraphsRef.current);
          });
          return;
        }

        inlineEqEmptyDeleteArmedRef.current = false;
        pushInternalCheckpoint('delete');
        const next =
          e.key === 'Backspace'
            ? applyBackspaceAtCursor(cur.latex, cur.cursor)
            : applyDeleteAtCursor(cur.latex, cur.cursor);
        applyInlineEquationUpdate(
          { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
          false,
          true
        );
      }
    };

    return (
      <div
        ref={wrapperRef}
        onMouseDown={(e) => {
          if (e.target === wrapperRef.current) {
            e.preventDefault();
            if (activeInlineMathRef.current) {
              finishInlineEquationEditing(true);
              return;
            }
            const el = editableRef.current;
            if (el) {
              el.focus({ preventScroll: true });
              const sel = lastSelectionRef.current;
              writeDomSelectionRange(el, paragraphsRef.current, sel.start, sel.end);
              el.scrollLeft = 0;
              el.scrollTop = 0;
            }
          }
        }}
        className={`relative w-full ${compactCell ? 'min-h-0' : 'min-h-full rounded'} ${className}`}
        style={{
          backgroundColor: backgroundColor === 'transparent' ? 'transparent' : backgroundColor,
        }}
      >
        {showToolbar && (
          <div
            ref={toolbarRef}
            data-export-ignore="true"
            onPointerDown={(e) => {
              e.stopPropagation();
              const target = e.target as HTMLElement;
              if (target.tagName !== 'SELECT' && target.tagName !== 'INPUT') {
                e.preventDefault();
              }
            }}
            style={{
              left: toolbarAdjust.offsetX,
              transform: `scale(${toolbarAdjust.invScale})`,
              transformOrigin: toolbarAdjust.placeBelow ? 'top left' : 'bottom left',
            }}
            className={`absolute ${
              toolbarAdjust.placeBelow ? 'top-full mt-2' : 'bottom-full mb-2'
            } flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg z-50 whitespace-nowrap`}
          >
            <select
              value={safeFontValue}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onChange={(e) => {
                if (e.target.value === '__mixed__') return;
                applyStyle(
                  { fontFamily: e.target.value as TextFontFamily },
                  { restoreFocus: true }
                );
              }}
              className="text-[11px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-1.5 py-0.5 text-slate-800 dark:text-slate-100 max-w-[145px]"
              title={
                summary.fontFamily === 'mixed'
                  ? 'Tipografía mixta en la selección'
                  : 'Tipografía'
              }
            >
              {summary.fontFamily === 'mixed' && (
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

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => stepFontSize(-2, { restoreFocus: true })}
              className="px-1.5 py-0.5 text-xs rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              title="Reducir tamaño"
            >
              A-
            </button>
            <FontSizeInput
              variant="toolbar"
              value={safeFontSizeInput}
              onCommit={(nextSize) =>
                applyStyle({ fontSize: nextSize }, { restoreFocus: true })
              }
              onCancelFocus={() => {
                const el = editableRef.current;
                if (el) {
                  el.focus({ preventScroll: true });
                  const sel = lastSelectionRef.current;
                  writeDomSelectionRange(el, paragraphsRef.current, sel.start, sel.end);
                }
              }}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => stepFontSize(2, { restoreFocus: true })}
              className="px-1.5 py-0.5 text-xs rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
              title="Aumentar tamaño"
            >
              A+
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                applyStyle(
                  { bold: summary.bold === true ? false : true },
                  { restoreFocus: true }
                )
              }
              className={`p-1 rounded ${toggleStyleButtonClass(summary.bold)}`}
              title={
                summary.bold === 'mixed'
                  ? 'Negrita mixta — clic para aplicar a toda la selección (Ctrl+B)'
                  : 'Negrita (Ctrl+B)'
              }
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                applyStyle(
                  { italic: summary.italic === true ? false : true },
                  { restoreFocus: true }
                )
              }
              className={`p-1 rounded ${toggleStyleButtonClass(summary.italic)}`}
              title={
                summary.italic === 'mixed'
                  ? 'Cursiva mixta — clic para aplicar a toda la selección (Ctrl+I)'
                  : 'Cursiva (Ctrl+I)'
              }
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                applyStyle(
                  { underline: summary.underline === true ? false : true },
                  { restoreFocus: true }
                )
              }
              className={`p-1 rounded ${toggleStyleButtonClass(summary.underline)}`}
              title={
                summary.underline === 'mixed'
                  ? 'Subrayado mixto — clic para aplicar a toda la selección (Ctrl+U)'
                  : 'Subrayado (Ctrl+U)'
              }
            >
              <Underline className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                applyStyle(
                  { strikethrough: summary.strikethrough === true ? false : true },
                  { restoreFocus: true }
                )
              }
              className={`p-1 rounded ${toggleStyleButtonClass(summary.strikethrough)}`}
              title={
                summary.strikethrough === 'mixed'
                  ? 'Tachado mixto — clic para aplicar a toda la selección'
                  : 'Tachado'
              }
            >
              <Strikethrough className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />

            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlign('left', { restoreFocus: true })}
              className={`p-1 rounded ${alignButtonClass('left')}`}
              title="Alinear a la izquierda"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlign('center', { restoreFocus: true })}
              className={`p-1 rounded ${alignButtonClass('center')}`}
              title="Centrar"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlign('right', { restoreFocus: true })}
              className={`p-1 rounded ${alignButtonClass('right')}`}
              title="Alinear a la derecha"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlign('justify', { restoreFocus: true })}
              className={`p-1 rounded ${alignButtonClass('justify')}`}
              title={
                autoWidth
                  ? 'Justificar (Ctrl+J) — aplica a párrafos con salto de línea'
                  : 'Justificar (Ctrl+J)'
              }
            >
              <AlignJustify className="w-3.5 h-3.5" />
            </button>

            {showListControls && (
              <>
                <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyListStyle('toggle-bullet', { restoreFocus: true })}
                  className={`p-1 rounded ${toggleStyleButtonClass(
                    summary.listStyle === 'bullet'
                      ? true
                      : summary.listStyle === 'mixed'
                      ? 'mixed'
                      : false
                  )}`}
                  title={
                    summary.listStyle === 'mixed'
                      ? 'Viñetas mixtas — clic para aplicar a la selección'
                      : 'Viñetas'
                  }
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => applyListStyle('toggle-numbered', { restoreFocus: true })}
                  className={`p-1 rounded ${toggleStyleButtonClass(
                    summary.listStyle === 'numbered'
                      ? true
                      : summary.listStyle === 'mixed'
                      ? 'mixed'
                      : false
                  )}`}
                  title={
                    summary.listStyle === 'mixed'
                      ? 'Lista numerada mixta — clic para aplicar a la selección'
                      : 'Lista numerada'
                  }
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            {/* V1.11.8-5 & V1.11.8-8: Paleta rápida de 18 + 4 con vista previa rAF y 1 acción de historial */}
            <ColorSwatchPicker
              compact
              value={summary.color === 'mixed' ? 'mixed' : safeColorValue}
              title={
                summary.color === 'mixed'
                  ? 'Colores mixtos — selecciona un color para unificar'
                  : 'Color de texto'
              }
              onStartPreview={() => {
                colorPreviewSnapshotRef.current = flushDomInput(false);
              }}
              onPreviewColor={(hex) => {
                applyStyle({ color: hex }, { restoreFocus: false, recordHistory: false });
              }}
              onCommitColor={(hex) => {
                const snap = colorPreviewSnapshotRef.current;
                colorPreviewSnapshotRef.current = null;
                if (snap) {
                  pushInternalCheckpoint('discrete', snap);
                  applyStyle({ color: hex }, { restoreFocus: true, recordHistory: false });
                } else {
                  applyStyle({ color: hex }, { restoreFocus: true, recordHistory: true });
                }
              }}
              onCancelPreview={() => {
                const snap = colorPreviewSnapshotRef.current;
                colorPreviewSnapshotRef.current = null;
                if (snap) {
                  pendingExternalSyncRef.current = true;
                  onChangeParagraphsRef.current(snap, false);
                }
              }}
            />

            {!compactCell && (onActiveInlineEquationChange || onRequestEquationEditor) && (
              <>
                <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={openEquationForCurrentSelection}
                  title="Insertar ecuación matemática en tiempo real dentro del texto"
                  className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
                    activeInlineMath
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-600 dark:hover:text-blue-300'
                  }`}
                >
                  <Sigma className="w-3.5 h-3.5" />
                  <span>Ecuación</span>
                </button>
              </>
            )}

            {/* Selector rápido de idioma ES / MX / EN para el corrector ortográfico */}
            {onChangeLang && (
              <>
                <span className="w-px h-4 bg-slate-200 dark:bg-slate-700 mx-0.5" />
                <div
                  className="inline-flex items-center rounded border border-slate-200 dark:border-slate-700 overflow-hidden"
                  title="Idioma del corrector ortográfico"
                >
                  {(
                    [
                      ['es', 'ES', 'Español (general)'],
                      ['es-MX', 'MX', 'Español (México)'],
                      ['en-US', 'EN', 'Inglés (EE. UU.)'],
                    ] as const
                  ).map(([code, label, fullTitle]) => (
                    <button
                      key={code}
                      type="button"
                      title={fullTitle}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setRememberedTextLang(code);
                        onChangeLang(code);
                        requestAnimationFrame(() => {
                          editableRef.current?.focus({ preventScroll: true });
                        });
                      }}
                      className={`px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                        lang === code
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}

            {spellcheckEnabled && dictStatus === 'loading' && (
              <span className="text-[10px] italic text-slate-500 dark:text-slate-400 px-1">
                Cargando diccionario…
              </span>
            )}

            {showDoneButton && onFinish && (
              <button
                type="button"
                onClick={() => {
                  flushDomInput(false);
                  onFinish();
                }}
                className="ml-1 px-2 py-0.5 text-[11px] font-medium bg-blue-600 text-white rounded hover:bg-blue-700"
              >
                Listo
              </button>
            )}
          </div>
        )}

        {/* Input oculto para capturar teclado e IME en tiempo real dentro de ecuaciones en texto */}
        <input
          ref={inlineEqInputRef}
          type="text"
          tabIndex={-1}
          aria-label="Entrada en tiempo real de ecuación dentro del texto"
          value=""
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          onCompositionStart={() => {
            inlineEqComposingRef.current = true;
          }}
          onCompositionEnd={(e) => {
            inlineEqComposingRef.current = false;
            const val = (e.target as HTMLInputElement).value;
            (e.target as HTMLInputElement).value = '';
            if (val) commitInlineMathTextChunk(val);
          }}
          onChange={(e) => {
            if (inlineEqComposingRef.current) return;
            const val = e.target.value;
            e.target.value = '';
            if (val) commitInlineMathTextChunk(val);
          }}
          onPaste={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const cur = activeInlineMathRef.current;
            if (!cur) return;
            const pasted =
              e.clipboardData?.getData('text/plain') || getInternalLatexClipboard();
            if (!pasted) return;
            pushInternalCheckpoint('discrete');
            const next = pasteLatexIntoEquation(cur.latex, cur.cursor, cur.selection, pasted);
            applyInlineEquationUpdate(
              { ...cur, latex: next.latex, cursor: next.cursor, selection: null },
              false,
              true
            );
          }}
          onKeyDown={handleInlineEqKeyDown}
          className="opacity-0 absolute w-px h-px pointer-events-none -z-10"
        />

        {/* Área editable con fondo transparente para alinear el texto respecto al patrón del lienzo */}
        <div
          ref={editableRef}
          data-rt-content-measure="true"
          contentEditable
          suppressContentEditableWarning
          spellCheck={false}
          onBeforeInput={handleBeforeInput}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          onMouseDown={handleEditableMouseDown}
          onClick={handleEditableClick}
          onContextMenu={handleContextMenu}
          onCompositionStart={handleCompositionStart}
          onCompositionEnd={handleCompositionEnd}
          onPointerDown={(e) => {
            if (e.button !== 1) {
              e.stopPropagation();
            }
          }}
          onMouseUp={() => {
            const sel = captureCurrentSelection();
            const el = editableRef.current;
            const winSel = window.getSelection?.();
            if (
              el &&
              !activeInlineMathRef.current &&
              winSel &&
              winSel.isCollapsed &&
              winSel.anchorNode &&
              winSel.anchorNode.nodeType === 1 &&
              el.contains(winSel.anchorNode) &&
              measureDomNodeLength(el) > 0
            ) {
              const anchorStyle = getTextStyleForMathBoundary(
                paragraphsRef.current,
                sel.start,
                defaultsRef.current,
                lastKnownActiveStyleRef.current
              );
              writeDomSelectionRange(
                el,
                paragraphsRef.current,
                sel.start,
                sel.end,
                anchorStyle,
                resolveColorRef.current
              );
            }
            refreshSummary();
          }}
          onKeyUp={() => {
            captureCurrentSelection();
            refreshSummary();
          }}
          onBlur={() => {
            // V1.11.10-6: No sobrescribir lastSelectionRef en blur para preservar selección parcial al usar la cinta
            flushDomInput(false);
          }}
          className={`rt-editable-surface canvas-no-scrollbar box-border overflow-visible outline-none select-text cursor-text leading-snug whitespace-pre-wrap break-words bg-transparent ${
            compactCell
              ? 'w-full min-h-0 border-2 border-transparent px-1.5 py-1 shadow-[inset_0_0_0_2px_#3b82f6]'
              : `border-2 border-transparent shadow-[inset_0_0_0_2px_#2563eb,0_0_0_1px_rgba(37,99,235,0.2)] rounded p-1.5 ${
                  autoWidth
                    ? normalizedParagraphs.length <= 1 &&
                      !normalizedParagraphs.some((p) =>
                        (p.runs || []).some((r) => isMathRun(r) || (r.text || '').length > 0)
                      )
                      ? 'min-w-[64px]'
                      : 'min-w-[24px]'
                    : 'w-full'
                }`
          }`}
          style={{
            fontFamily: getTextFontCss(defaults.fontFamily),
            fontSize: `${defaults.fontSize}px`,
            // V1.11.11: Color explícito para evitar herencia de --ui-text blanco en tema oscuro
            color: resolveColor ? resolveColor(defaults.color) : defaults.color,
            caretColor: resolvedCaretColor,
            ...(autoWidth
              ? {
                  width: 'fit-content',
                  maxWidth: `${maxAutoWidth}px`,
                }
              : {}),
          }}
        />

        {/* Capa superpuesta de respaldo para subrayados ondulados si CSS.highlights no está disponible */}
        {fallbackWaveRects.length > 0 && (
          <div
            data-export-ignore="true"
            className="pointer-events-none absolute inset-0 overflow-visible"
          >
            {fallbackWaveRects.map((rect, idx) => (
              <svg
                key={idx}
                width={Math.max(4, rect.width)}
                height={4}
                style={{
                  position: 'absolute',
                  left: rect.left,
                  top: rect.top,
                }}
                className="overflow-visible"
              >
                <defs>
                  <pattern
                    id={`spell-wave-${idx}`}
                    width={6}
                    height={4}
                    patternUnits="userSpaceOnUse"
                  >
                    <path
                      d="M 0 2 Q 1.5 0 3 2 T 6 2"
                      fill="none"
                      stroke="#dc2626"
                      strokeWidth={1.3}
                    />
                  </pattern>
                </defs>
                <rect
                  width={Math.max(4, rect.width)}
                  height={4}
                  fill={`url(#spell-wave-${idx})`}
                />
              </svg>
            ))}
          </div>
        )}

        {/* Menú contextual personalizado con sugerencias, Ignorar y Agregar al diccionario */}
        <SpellcheckContextMenu
          menu={spellMenu}
          onSelectSuggestion={handleSelectSuggestion}
          onIgnoreWord={handleIgnoreWord}
          onAddToDictionary={handleAddToPersonalDict}
          onClose={() => setSpellMenu(null)}
        />
      </div>
    );
  }
);

RichTextEditor.displayName = 'RichTextEditor';
