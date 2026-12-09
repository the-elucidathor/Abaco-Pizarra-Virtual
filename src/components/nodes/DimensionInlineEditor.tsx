import React, { useEffect, useRef, useState } from 'react';
import type { TextFontFamily } from '../../types/whiteboard';
import { getTextFontCss } from '../../utils/textFonts';

// V1.11.12: Paleta rápida de caracteres especiales técnicos para el mini editor de cotas
export const DIMENSION_SPECIAL_SYMBOLS: { char: string; title: string }[] = [
  { char: 'Δ', title: 'Delta mayúscula (Δ)' },
  { char: 'α', title: 'Alfa (α)' },
  { char: 'β', title: 'Beta (β)' },
  { char: 'γ', title: 'Gamma (γ)' },
  { char: 'θ', title: 'Theta (θ)' },
  { char: 'λ', title: 'Lambda (λ)' },
  { char: 'μ', title: 'Mu (μ)' },
  { char: 'σ', title: 'Sigma (σ)' },
  { char: 'ϕ', title: 'Phi (ϕ)' },
  { char: 'φ', title: 'Phi variante (φ)' },
  { char: 'ω', title: 'Omega (ω)' },
  { char: 'Ø', title: 'Diámetro (Ø)' },
  { char: '∅', title: 'Conjunto vacío / diámetro alt. (∅)' },
  { char: '±', title: 'Más menos (±)' },
  { char: '≈', title: 'Aproximado (≈)' },
  { char: '≤', title: 'Menor o igual (≤)' },
  { char: '≥', title: 'Mayor o igual (≥)' },
  { char: '°', title: 'Grados (°)' },
  { char: '×', title: 'Por (×)' },
  { char: '·', title: 'Punto medio (·)' },
];

interface DimensionInlineEditorProps {
  left: number;
  top: number;
  fontSize: number;
  fontFamily?: TextFontFamily;
  value: string;
  placeholder: string;
  onChange: (next: string) => void;
  onCommit: (finalValue: string) => void;
  onCancel: () => void;
}

export const DimensionInlineEditor: React.FC<DimensionInlineEditorProps> = ({
  left,
  top,
  fontSize,
  fontFamily,
  value,
  placeholder,
  onChange,
  onCommit,
  onCancel,
}) => {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      try {
        el.focus({ preventScroll: true });
        el.select();
      } catch {
        // noop
      }
    });
  }, []);

  const insertSymbolAtCaret = (symbol: string) => {
    const el = inputRef.current;
    const cur = latestValueRef.current;
    const start = el?.selectionStart ?? cur.length;
    const end = el?.selectionEnd ?? start;
    const nextVal = cur.slice(0, start) + symbol + cur.slice(end);
    const nextCaret = start + symbol.length;
    onChange(nextVal);
    setPaletteOpen(false);
    requestAnimationFrame(() => {
      const target = inputRef.current;
      if (!target) return;
      try {
        target.focus({ preventScroll: true });
        target.setSelectionRange(nextCaret, nextCaret);
      } catch {
        // noop
      }
    });
  };

  return (
    <div
      ref={wrapRef}
      data-export-ignore="true"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      style={{
        left,
        top,
        transform: 'translate(-50%, -50%)',
      }}
      className="no-print absolute z-50 flex items-center"
    >
      <input
        ref={inputRef}
        autoFocus
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            e.preventDefault();
            onCommit(latestValueRef.current);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            if (paletteOpen) {
              setPaletteOpen(false);
            } else {
              onCancel();
            }
          }
        }}
        onBlur={(e) => {
          const nextTarget = e.relatedTarget as Node | null;
          if (wrapRef.current && nextTarget && wrapRef.current.contains(nextTarget)) {
            return;
          }
          onCommit(latestValueRef.current);
        }}
        placeholder={placeholder}
        title="Texto personalizado de cota (dejar vacío para cálculo automático)"
        style={{
          fontSize: `${Math.max(11, fontSize)}px`,
          fontFamily: fontFamily ? getTextFontCss(fontFamily) : undefined,
        }}
        className="w-28 px-1.5 py-0.5 text-center font-mono-tabular font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-2 border-blue-600 rounded shadow-lg outline-none"
      />

      {/* Botón compacto junto al campo para insertar símbolos técnicos sin cerrar ni perder el foco */}
      <button
        type="button"
        tabIndex={-1}
        aria-expanded={paletteOpen}
        aria-label="Insertar símbolo técnico"
        title="Insertar símbolo técnico (Δ, α, θ, Ø, ±, °...)"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onClick={(e) => {
          e.stopPropagation();
          setPaletteOpen((v) => !v);
          requestAnimationFrame(() => {
            inputRef.current?.focus({ preventScroll: true });
          });
        }}
        className={`absolute left-full top-1/2 -translate-y-1/2 ml-1 h-6 px-1.5 rounded border text-xs font-semibold shadow-md flex items-center justify-center transition-colors ${
          paletteOpen
            ? 'bg-blue-600 text-white border-blue-600'
            : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-blue-500 hover:bg-blue-50 dark:hover:bg-slate-800'
        }`}
      >
        Δ▾
      </button>

      {paletteOpen && (
        <div
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 w-48 theme-surface border border-slate-300 dark:border-slate-700 rounded-lg shadow-2xl p-1.5 z-50"
        >
          <div className="px-1 pb-1 mb-1 border-b theme-border text-[10px] font-semibold uppercase tracking-wide opacity-70">
            Símbolos de cota
          </div>
          <div className="grid grid-cols-5 gap-1">
            {DIMENSION_SPECIAL_SYMBOLS.map((sym) => (
              <button
                key={sym.char}
                type="button"
                tabIndex={-1}
                title={sym.title}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  insertSymbolAtCaret(sym.char);
                }}
                className="h-7 rounded border theme-border hover:bg-blue-50 dark:hover:bg-slate-800 hover:border-blue-500 text-sm font-medium flex items-center justify-center transition-colors"
              >
                {sym.char}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
