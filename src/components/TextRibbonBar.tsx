// V1.11.9-18: Cinta superior contextual para edición de cuadros de texto enriquecido sin barra flotante invasiva
import React from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Italic,
  List,
  ListOrdered,
  Sigma,
  Underline,
} from 'lucide-react';
import type {
  SpellcheckLanguage,
  TextAlign,
  TextFontFamily,
  TextObject,
  TextRunStyle,
} from '../types/whiteboard';
import type { SelectionStyleSummary } from '../utils/richText';
import { TEXT_FONT_OPTIONS } from '../utils/textFonts';
import { ColorSwatchPicker } from './ColorSwatchPicker';
import { FontSizeInput } from './FontSizeInput';

interface TextRibbonBarProps {
  textObject: TextObject;
  summary: SelectionStyleSummary | null;
  lang: SpellcheckLanguage;
  customSwatches?: string[];
  onUpdateCustomSwatches?: (next: string[]) => void;
  onApplyStyle: (
    patch: Partial<TextRunStyle>,
    options?: { restoreFocus?: boolean; recordHistory?: boolean }
  ) => void;
  onStepFontSize: (delta: number) => void;
  onApplyAlign: (align: TextAlign) => void;
  onChangeListStyle: (next: 'none' | 'bullet' | 'numbered') => void;
  onChangeLang: (next: SpellcheckLanguage) => void;
  onStartColorPreview: () => void;
  onPreviewColor: (hex: string) => void;
  onCommitColor: (hex: string) => void;
  onCancelColorPreview: () => void;
  onInsertEquation: () => void;
  onFinish: () => void;
  onCancelFocus?: () => void;
}

// V1.11.9-18 / OPT: 2.6 — Cinta superior de formato de texto memorizada, replicando estética de EquationRibbonBar
export const TextRibbonBar: React.FC<TextRibbonBarProps> = React.memo(({
  textObject,
  summary,
  lang,
  customSwatches,
  onUpdateCustomSwatches,
  onApplyStyle,
  onStepFontSize,
  onApplyAlign,
  onChangeListStyle,
  onChangeLang,
  onStartColorPreview,
  onPreviewColor,
  onCommitColor,
  onCancelColorPreview,
  onInsertEquation,
  onFinish,
  onCancelFocus,
}) => {
  const activeFont = summary?.fontFamily ?? textObject.fontFamily;
  const safeFontValue = activeFont === 'mixed' ? '__mixed__' : activeFont;
  // V1.11.10-6: Mostrar estado neutro ('mixed') en el campo numérico cuando hay tamaños mezclados
  const activeSize: number | 'mixed' =
    summary?.fontSize === 'mixed'
      ? 'mixed'
      : summary?.fontSize ?? textObject.fontSize;
  const activeColor =
    summary?.color === 'mixed'
      ? 'mixed'
      : typeof summary?.color === 'string'
      ? summary.color
      : textObject.color;
  const boldState = summary ? summary.bold : textObject.bold;
  const italicState = summary ? summary.italic : textObject.italic;
  const underlineState = summary ? summary.underline : textObject.underline;
  const alignState = summary ? summary.align : textObject.align;
  const isAutoWidth =
    textObject.widthMode === 'auto' ||
    (textObject.widthMode === undefined && Boolean(textObject.autoWidth ?? true));

  const toggleBtnCls = (val: boolean | 'mixed') => {
    if (val === true) return 'theme-accent-btn border-transparent';
    if (val === 'mixed') return 'theme-accent-soft border-current';
    return 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10';
  };

  const alignBtnCls = (a: TextAlign) =>
    alignState === a
      ? 'theme-accent-btn border-transparent'
      : 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10';

  return (
    <div
      data-export-ignore="true"
      onPointerDown={(e) => {
        e.stopPropagation();
        const target = e.target as HTMLElement;
        if (target.tagName !== 'SELECT' && target.tagName !== 'INPUT') {
          e.preventDefault();
        }
      }}
      className="no-print relative z-30 border-b theme-border theme-surface-alt px-3 py-1.5 select-none shadow-xs"
    >
      <div className="flex flex-wrap xl:flex-nowrap items-center gap-2">
        {/* Tipografía + Tamaño (V1.11.9-15: 5-96 px) */}
        <div className="flex items-center gap-1.5 pr-2 border-r theme-border shrink-0">
          <select
            value={safeFontValue}
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onChange={(e) => {
              if (e.target.value === '__mixed__') return;
              onApplyStyle({ fontFamily: e.target.value as TextFontFamily }, { restoreFocus: true });
            }}
            className="text-[11px] rounded border theme-border theme-surface px-2 py-1 h-8 max-w-[155px]"
            title={
              activeFont === 'mixed'
                ? 'Tipografía mixta en la selección'
                : 'Tipografía del texto'
            }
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

          <div className="flex items-center gap-0.5 border theme-border rounded theme-surface px-1 py-0.5 h-8">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onStepFontSize(-2)}
              className="px-1.5 py-0.5 text-[11px] rounded hover:bg-black/5 dark:hover:bg-white/10"
              title="Reducir tamaño de fuente"
            >
              A-
            </button>
            <FontSizeInput
              variant="toolbar"
              min={5}
              max={96}
              value={activeSize}
              onCommit={(nextSize) => onApplyStyle({ fontSize: nextSize }, { restoreFocus: true })}
              onStep={(delta) => onStepFontSize(delta)}
              onCancelFocus={onCancelFocus}
              ariaLabel="Tamaño de texto (px)"
              title="Tamaño de fuente (5–96 px)"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onStepFontSize(2)}
              className="px-1.5 py-0.5 text-[11px] rounded hover:bg-black/5 dark:hover:bg-white/10"
              title="Aumentar tamaño de fuente"
            >
              A+
            </button>
          </div>
        </div>

        {/* Estilos de carácter */}
        <div className="flex items-center gap-1 pr-2 border-r theme-border shrink-0">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onApplyStyle({ bold: boldState === true ? false : true }, { restoreFocus: true })
            }
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${toggleBtnCls(boldState)}`}
            title={
              boldState === 'mixed'
                ? 'Negrita mixta — clic para unificar (Ctrl+B)'
                : 'Negrita (Ctrl+B)'
            }
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onApplyStyle({ italic: italicState === true ? false : true }, { restoreFocus: true })
            }
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${toggleBtnCls(italicState)}`}
            title={
              italicState === 'mixed'
                ? 'Cursiva mixta — clic para unificar (Ctrl+I)'
                : 'Cursiva (Ctrl+I)'
            }
          >
            <Italic className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onApplyStyle(
                { underline: underlineState === true ? false : true },
                { restoreFocus: true }
              )
            }
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${toggleBtnCls(underlineState)}`}
            title={
              underlineState === 'mixed'
                ? 'Subrayado mixto — clic para unificar (Ctrl+U)'
                : 'Subrayado (Ctrl+U)'
            }
          >
            <Underline className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Alineación y listas */}
        <div className="flex items-center gap-1 pr-2 border-r theme-border shrink-0">
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyAlign('left')}
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${alignBtnCls('left')}`}
            title="Alinear a la izquierda"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyAlign('center')}
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${alignBtnCls('center')}`}
            title="Centrar"
          >
            <AlignCenter className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyAlign('right')}
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${alignBtnCls('right')}`}
            title="Alinear a la derecha"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onApplyAlign('justify')}
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${alignBtnCls('justify')}`}
            title={
              isAutoWidth
                ? 'Justificar (Ctrl+J) — desactiva ancho automático para ver efecto'
                : 'Justificar (Ctrl+J)'
            }
          >
            <AlignJustify className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onChangeListStyle(textObject.listStyle === 'bullet' ? 'none' : 'bullet')
            }
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${
              textObject.listStyle === 'bullet'
                ? 'theme-accent-btn border-transparent'
                : 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Viñetas"
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() =>
              onChangeListStyle(textObject.listStyle === 'numbered' ? 'none' : 'numbered')
            }
            className={`p-1.5 rounded border h-8 w-8 flex items-center justify-center transition-colors ${
              textObject.listStyle === 'numbered'
                ? 'theme-accent-btn border-transparent'
                : 'theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10'
            }`}
            title="Lista numerada"
          >
            <ListOrdered className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Color, Ecuación en texto, Idioma y Listo */}
        <div className="flex items-center gap-1.5 flex-wrap shrink-0 ml-auto">
          <ColorSwatchPicker
            compact
            value={activeColor}
            customSwatches={customSwatches}
            onUpdateCustomSwatches={onUpdateCustomSwatches}
            title={
              activeColor === 'mixed'
                ? 'Colores mixtos — selecciona un color para unificar'
                : 'Color de texto'
            }
            onStartPreview={onStartColorPreview}
            onPreviewColor={onPreviewColor}
            onCommitColor={onCommitColor}
            onCancelPreview={onCancelColorPreview}
          />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onInsertEquation}
            className="flex items-center gap-1 px-2 py-1 rounded border theme-border theme-surface hover:bg-black/5 dark:hover:bg-white/10 h-8 text-[11px] font-medium whitespace-nowrap"
            title="Insertar o editar ecuación matemática dentro del texto"
          >
            <Sigma className="w-3.5 h-3.5" />
            <span>Ecuación</span>
          </button>

          <div
            className="inline-flex items-center rounded border theme-border theme-surface overflow-hidden h-8"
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
                onClick={() => onChangeLang(code)}
                className={`px-2 h-full text-[10px] font-semibold transition-colors ${
                  lang === code
                    ? 'theme-accent-btn'
                    : 'hover:bg-black/5 dark:hover:bg-white/10 opacity-85'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onFinish}
            className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium theme-accent-btn h-8 whitespace-nowrap shrink-0"
            title="Finalizar edición de texto (Esc)"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Listo</span>
          </button>
        </div>
      </div>
    </div>
  );
});
