import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
// OPT: 1.1 — Carga diferida de KaTeX bajo demanda
import {
  renderKatexToStringLazy,
  renderLatexFallbackHtml,
  useKatexReady,
} from '../../utils/katexLoader';
import { Check, ChevronDown, GripVertical, Maximize2 } from 'lucide-react';
import type { EquationObject } from '../../types/whiteboard';
import { BUILTIN_EQUATIONS } from '../../utils/equationCatalog';
import {
  EditorHistoryStack,
  type EditorHistoryBurstKind,
} from '../../utils/editorHistory';
import {
  type MathCursor,
  type MathSelectionRange,
  applyBackspaceAtCursor,
  applyDeleteAtCursor,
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
  jumpToNextSlotCursor,
  parseLatexToAst,
  pasteLatexIntoEquation,
  renderInteractiveEquationHtml,
  stepCursorLeft,
  stepCursorRight,
  stepCursorVertical,
  stepShiftSelection,
} from '../../utils/latexEditorEngine';

// V1.11.9-4: Límites compactos ajustados al contenido real renderizado para evitar cajas sobredimensionadas
const MIN_EQ_WIDTH = 20;
const MIN_EQ_HEIGHT = 18;
const MAX_EQ_WIDTH = 680;
const MAX_EQ_HEIGHT = 420;

// V1.11.10-1: Controlador expuesto para Deshacer/Rehacer interno e hitos desde cinta/atajos globales
export interface EquationNodeEditorHandle {
  undo: () => boolean;
  redo: () => boolean;
  pushCheckpoint: (kind?: EditorHistoryBurstKind) => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  focus: () => void;
}

interface EquationInternalSnapshot {
  latex: string;
  cursor: MathCursor;
  selection: MathSelectionRange | null;
  fontSize: number;
  backgroundColor: string;
  color: string;
}

function cloneCursor(c: MathCursor): MathCursor {
  return {
    path: c.path.map((s) => ({ nodeIdx: s.nodeIdx, slot: s.slot })),
    offset: c.offset,
  };
}

function cloneSelection(s: MathSelectionRange | null): MathSelectionRange | null {
  if (!s) return null;
  return {
    path: s.path.map((st) => ({ nodeIdx: st.nodeIdx, slot: st.slot })),
    start: s.start,
    end: s.end,
  };
}

interface EquationNodeViewProps {
  obj: EquationObject;
  isEditing?: boolean;
  // V1.11.8-7b: Translucidez mientras se arrastra para ver ecuaciones debajo
  isDragging?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  cursor?: MathCursor;
  // V1.11.8-7d: Rango de subselección dentro de la ecuación
  selection?: MathSelectionRange | null;
  onCursorChange?: (cursor: MathCursor) => void;
  onSelectionChange?: (selection: MathSelectionRange | null) => void;
  onChangeLatex?: (latex: string, recordHistory?: boolean) => void;
  // V1.11.10-1: Permite actualizar metadatos sin registrar historial de pizarra mientras el editor sigue abierto
  onUpdateMeta?: (patch: Partial<EquationObject>, recordHistory?: boolean) => void;
  onAutoResize?: (width: number, height: number) => void;
  onFinishEditing?: () => void;
  onOpenFullModal?: () => void;
  onGripPointerDown?: (e: React.PointerEvent) => void;
}

const DEFAULT_CURSOR: MathCursor = { path: [], offset: 0 };

// OPT: 2.6 — Evita re-renderizar ecuaciones KaTeX cuando no cambian sus props
export const EquationNodeView = React.memo(React.forwardRef<EquationNodeEditorHandle, EquationNodeViewProps>(({
  obj,
  isEditing = false,
  isDragging = false,
  inputRef,
  cursor = DEFAULT_CURSOR,
  selection = null,
  onCursorChange,
  onSelectionChange,
  onChangeLatex,
  onUpdateMeta,
  onAutoResize,
  onFinishEditing,
  onOpenFullModal,
  onGripPointerDown,
}, ref) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const katexReady = useKatexReady();
  const rootRef = useRef<HTMLDivElement>(null);
  const katexWrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isComposingRef = useRef(false);
  const dragSelectingRef = useRef(false);
  const dragAnchorRef = useRef<MathCursor | null>(null);

  // V1.11.10-1: Historial interno propio de la sesión de edición de ecuación
  const internalHistoryRef = useRef(new EditorHistoryStack<EquationInternalSnapshot>({ maxEntries: 120, burstMs: 700 }));
  const prevEditingSessionRef = useRef<{ isEditing: boolean; id: string }>({ isEditing: false, id: obj.id });

  const captureSnapshot = useCallback((): EquationInternalSnapshot => ({
    latex: obj.latex,
    cursor: cloneCursor(cursor),
    selection: cloneSelection(selection),
    fontSize: obj.fontSize,
    backgroundColor: obj.backgroundColor,
    color: obj.color,
  }), [obj.latex, obj.fontSize, obj.backgroundColor, obj.color, cursor, selection]);

  const latestSnapshotRef = useRef<EquationInternalSnapshot>(captureSnapshot());
  latestSnapshotRef.current = captureSnapshot();

  const applySnapshot = useCallback((snap: EquationInternalSnapshot) => {
    const cur = latestSnapshotRef.current;
    if (snap.latex !== cur.latex) {
      onChangeLatex?.(snap.latex, false);
    }
    const metaPatch: Partial<EquationObject> = {};
    if (snap.fontSize !== cur.fontSize) metaPatch.fontSize = snap.fontSize;
    if (snap.backgroundColor !== cur.backgroundColor) metaPatch.backgroundColor = snap.backgroundColor;
    if (snap.color !== cur.color) metaPatch.color = snap.color;
    if (Object.keys(metaPatch).length > 0) {
      onUpdateMeta?.(metaPatch, false);
    }
    onSelectionChange?.(cloneSelection(snap.selection));
    onCursorChange?.(cloneCursor(snap.cursor));
  }, [onChangeLatex, onUpdateMeta, onSelectionChange, onCursorChange]);

  const pushInternalCheckpoint = useCallback((kind: EditorHistoryBurstKind = 'discrete') => {
    internalHistoryRef.current.recordBeforeChange(
      {
        latex: latestSnapshotRef.current.latex,
        cursor: cloneCursor(latestSnapshotRef.current.cursor),
        selection: cloneSelection(latestSnapshotRef.current.selection),
        fontSize: latestSnapshotRef.current.fontSize,
        backgroundColor: latestSnapshotRef.current.backgroundColor,
        color: latestSnapshotRef.current.color,
      },
      kind
    );
  }, []);

  const performUndo = useCallback((): boolean => {
    const prev = internalHistoryRef.current.undo({
      latex: latestSnapshotRef.current.latex,
      cursor: cloneCursor(latestSnapshotRef.current.cursor),
      selection: cloneSelection(latestSnapshotRef.current.selection),
      fontSize: latestSnapshotRef.current.fontSize,
      backgroundColor: latestSnapshotRef.current.backgroundColor,
      color: latestSnapshotRef.current.color,
    });
    if (!prev) return false;
    applySnapshot(prev);
    return true;
  }, [applySnapshot]);

  const performRedo = useCallback((): boolean => {
    const next = internalHistoryRef.current.redo({
      latex: latestSnapshotRef.current.latex,
      cursor: cloneCursor(latestSnapshotRef.current.cursor),
      selection: cloneSelection(latestSnapshotRef.current.selection),
      fontSize: latestSnapshotRef.current.fontSize,
      backgroundColor: latestSnapshotRef.current.backgroundColor,
      color: latestSnapshotRef.current.color,
    });
    if (!next) return false;
    applySnapshot(next);
    return true;
  }, [applySnapshot]);

  useImperativeHandle(ref, () => ({
    undo: performUndo,
    redo: performRedo,
    pushCheckpoint: pushInternalCheckpoint,
    canUndo: () => internalHistoryRef.current.canUndo(),
    canRedo: () => internalHistoryRef.current.canRedo(),
    focus: () => {
      try {
        inputRef?.current?.focus({ preventScroll: true });
      } catch {
        // noop
      }
    },
  }), [performUndo, performRedo, pushInternalCheckpoint, inputRef]);

  useEffect(() => {
    const prev = prevEditingSessionRef.current;
    if (isEditing && (!prev.isEditing || prev.id !== obj.id)) {
      internalHistoryRef.current.reset();
    } else if (!isEditing && prev.isEditing) {
      internalHistoryRef.current.reset();
    }
    prevEditingSessionRef.current = { isEditing, id: obj.id };
  }, [isEditing, obj.id]);

  useEffect(() => {
    if (!isEditing) {
      setMenuOpen(false);
      dragSelectingRef.current = false;
      dragAnchorRef.current = null;
    }
  }, [isEditing]);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen]);

  const html = useMemo(() => {
    if (isEditing) {
      return renderInteractiveEquationHtml(obj.latex || '\\square', cursor, true, selection);
    }
    try {
      const rendered = renderKatexToStringLazy(obj.latex || '\\text{Ecuación}', {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
      if (rendered !== null) return rendered;
      return renderLatexFallbackHtml(obj.latex || '');
    } catch {
      return renderLatexFallbackHtml(obj.latex || '');
    }
  }, [obj.latex, isEditing, cursor, selection, katexReady]);

  const onAutoResizeRef = useRef(onAutoResize);
  onAutoResizeRef.current = onAutoResize;
  const lastAutoResizeRef = useRef<{
    key: string;
    lastW: number;
    lastH: number;
    count: number;
  } | null>(null);

  // V1.11.9-4 / V1.11.17: Recalcula dimensiones reales del contenedor KaTeX tanto en vista como en edición sin desplazar el origen (x, y)
  useLayoutEffect(() => {
    const el = katexWrapRef.current;
    const rootEl = rootRef.current;
    if (!el || !rootEl || !onAutoResizeRef.current) return;

    const ssRaw = !isEditing
      ? window.getComputedStyle(el).getPropertyValue('--abaco-eq-ss')
      : '';
    const ssParsed = Number.parseFloat(ssRaw);
    const ss = !isEditing && Number.isFinite(ssParsed) && ssParsed > 0 ? ssParsed : 1;

    const layoutW = Math.max(el.offsetWidth, el.scrollWidth) / ss;
    const layoutH = Math.max(el.offsetHeight, el.scrollHeight) / ss;

    let measuredVisualW = 0;
    let measuredVisualH = 0;

    if (Math.abs(obj.rotation || 0) < 0.05) {
      const rootRect = rootEl.getBoundingClientRect();
      const stageScaleX =
        rootEl.offsetWidth > 0 && rootRect.width > 0 ? rootRect.width / rootEl.offsetWidth : 1;
      const stageScaleY =
        rootEl.offsetHeight > 0 && rootRect.height > 0 ? rootRect.height / rootEl.offsetHeight : 1;

      const katexRoot =
        (el.querySelector('.katex-html') as HTMLElement | null) ??
        (el.querySelector('.katex-error') as HTMLElement | null) ??
        (el.querySelector('.katex') as HTMLElement | null) ??
        (el.firstElementChild as HTMLElement | null) ??
        el;

      const targets: HTMLElement[] = [katexRoot];
      if (isEditing) {
        const slotEl = el.querySelector('.eq-active-slot') as HTMLElement | null;
        const caretEl = el.querySelector('.eq-caret-marker') as HTMLElement | null;
        if (slotEl) targets.push(slotEl);
        if (caretEl) targets.push(caretEl);
      }

      let minLeft = Infinity;
      let maxRight = -Infinity;
      let minTop = Infinity;
      let maxBottom = -Infinity;
      for (const node of targets) {
        const r = node.getBoundingClientRect();
        if (r.width <= 0.1 && r.height <= 0.1) continue;
        minLeft = Math.min(minLeft, r.left);
        maxRight = Math.max(maxRight, r.right);
        minTop = Math.min(minTop, r.top);
        maxBottom = Math.max(maxBottom, r.bottom);
      }

      if (Number.isFinite(minLeft) && Number.isFinite(maxRight)) {
        measuredVisualW = (maxRight - minLeft) / Math.max(0.05, stageScaleX);
      }
      if (Number.isFinite(minTop) && Number.isFinite(maxBottom)) {
        measuredVisualH = (maxBottom - minTop) / Math.max(0.05, stageScaleY);
      }
    }

    const contentW = Math.max(layoutW, measuredVisualW);
    const contentH = Math.max(layoutH, measuredVisualH);
    // px-1.5 (12px) + 2px border; py-1 (8px) + 2px border — idéntico en vista y edición
    const rawW = Math.ceil(contentW + 14);
    const rawH = Math.ceil(contentH + 10);
    const neededW = Math.min(MAX_EQ_WIDTH, Math.max(MIN_EQ_WIDTH, rawW));
    const neededH = Math.min(MAX_EQ_HEIGHT, Math.max(MIN_EQ_HEIGHT, rawH));
    if (Math.abs(neededW - obj.width) > 1 || Math.abs(neededH - obj.height) > 1) {
      const key = `${obj.id}|${html}|${isEditing ? 1 : 0}|${obj.fontSize}|${obj.rotation || 0}|${katexReady ? 1 : 0}`;
      const prevEmit = lastAutoResizeRef.current;
      if (prevEmit && prevEmit.key === key) {
        if ((prevEmit.lastW === neededW && prevEmit.lastH === neededH) || prevEmit.count >= 2) {
          return;
        }
        lastAutoResizeRef.current = {
          key,
          lastW: neededW,
          lastH: neededH,
          count: prevEmit.count + 1,
        };
      } else {
        lastAutoResizeRef.current = {
          key,
          lastW: neededW,
          lastH: neededH,
          count: 1,
        };
      }
      onAutoResizeRef.current(neededW, neededH);
    }
  }, [obj.id, html, isEditing, obj.fontSize, obj.width, obj.height, obj.rotation, katexReady]);

  // V1.11.8-7d / V1.11.16: Resuelve punto del AST bajo coordenadas de puntero para clic y arrastre bidireccional
  const resolveAtomPoint = useCallback(
    (clientX: number, clientY: number, isDrag = false): MathCursor | null => {
      const container = katexWrapRef.current;
      if (!container) return null;
      const htmlRoot = container.querySelector('.katex-html');
      if (!htmlRoot) return null;

      const targetEl = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
      let matchedEl = targetEl?.closest('[data-p][data-i]') as HTMLElement | null;
      if (matchedEl && !htmlRoot.contains(matchedEl)) {
        matchedEl = null;
      }

      if (!matchedEl) {
        const atoms = Array.from(htmlRoot.querySelectorAll<HTMLElement>('[data-p][data-i]'));
        if (atoms.length === 0) {
          return { path: [], offset: 0 };
        }

        const rootRect = htmlRoot.getBoundingClientRect();
        if (clientX < rootRect.left - 8) {
          return { path: [], offset: 0 };
        }
        if (clientX > rootRect.right + 8) {
          const ast = parseLatexToAst(obj.latex);
          return { path: [], offset: ast.length };
        }

        let bestDist = Infinity;
        for (const atom of atoms) {
          const r = atom.getBoundingClientRect();
          if (r.width === 0 && r.height === 0) continue;
          const dx =
            clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
          const dy =
            clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
          const dist = dx + dy * 2.5;
          if (dist < bestDist) {
            bestDist = dist;
            matchedEl = atom;
          }
        }
      }

      if (!matchedEl) return null;

      const path = decodePath(matchedEl.getAttribute('data-p') || 'r');
      const idx = Number(matchedEl.getAttribute('data-i') || '0');
      const isSlot = matchedEl.getAttribute('data-s') === '1';

      if (isSlot) {
        if (isDrag) {
          const ast = parseLatexToAst(obj.latex);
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
    },
    [obj.latex]
  );

  // V1.11.8-7d / V1.11.16: Arrastre bidireccional (izquierda↔derecha) dentro de la ecuación
  useEffect(() => {
    if (!isEditing) return;
    const handleWindowMouseMove = (ev: MouseEvent) => {
      if (!dragSelectingRef.current || !dragAnchorRef.current) return;
      const pt = resolveAtomPoint(ev.clientX, ev.clientY, true);
      if (!pt) return;
      const res = buildBidirectionalMathSelection(obj.latex, dragAnchorRef.current, pt);
      onSelectionChange?.(res.selection);
      onCursorChange?.(res.cursor);
    };
    const handleWindowMouseUp = () => {
      dragSelectingRef.current = false;
    };
    window.addEventListener('mousemove', handleWindowMouseMove);
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleWindowMouseMove);
      window.removeEventListener('mouseup', handleWindowMouseUp);
    };
  }, [isEditing, obj.latex, resolveAtomPoint, onCursorChange, onSelectionChange]);

  const handleSurfaceMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    // V1.11.10-3: Evita desplazamientos de foco al pulsar la superficie de la ecuación
    try {
      inputRef?.current?.focus({ preventScroll: true });
    } catch {
      // noop
    }
    internalHistoryRef.current.breakBurst();
    const pt = resolveAtomPoint(e.clientX, e.clientY, false);
    if (!pt) return;

    if (e.shiftKey) {
      dragAnchorRef.current = cursor;
      const res = buildBidirectionalMathSelection(obj.latex, cursor, pt);
      onSelectionChange?.(res.selection);
      onCursorChange?.(res.cursor);
      return;
    }

    dragSelectingRef.current = true;
    dragAnchorRef.current = pt;
    onSelectionChange?.(null);
    onCursorChange?.(pt);
  };

  const commitTextChunk = (raw: string) => {
    if (!raw || !onChangeLatex || !onCursorChange) return;
    // V1.11.10-1: Registra punto de deshacer interno antes de modificar el AST
    pushInternalCheckpoint('type');
    // V1.11.9-1: Respeta la subselección activa (p. ej. reemplazo o conversión a fracción con '/')
    const next = applyTextInputAtCursor(obj.latex, cursor, raw, selection);
    onSelectionChange?.(null);
    onChangeLatex(next.latex, false);
    onCursorChange(next.cursor);
  };

  const handleHiddenKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    e.stopPropagation();

    if (e.key === 'Escape') {
      e.preventDefault();
      onSelectionChange?.(null);
      onFinishEditing?.();
      return;
    }

    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    const lowerKey = e.key.toLowerCase();

    // V1.11.10-1: Deshacer y Rehacer internos dentro del editor de ecuaciones sin afectar el lienzo
    if (ctrlOrMeta && !e.altKey && lowerKey === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        performRedo();
      } else {
        performUndo();
      }
      return;
    }

    if (ctrlOrMeta && !e.altKey && lowerKey === 'y') {
      e.preventDefault();
      performRedo();
      return;
    }

    // V1.11.8-7d: Ctrl/Cmd+A selecciona toda la secuencia activa para aplicar estilo o color parcial
    if (ctrlOrMeta && lowerKey === 'a') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      const ast = parseLatexToAst(obj.latex);
      const seq = getSeqAtPath(ast, cursor.path);
      if (seq && seq.length > 0) {
        onSelectionChange?.({ path: cursor.path, start: 0, end: seq.length });
        onCursorChange?.({ path: cursor.path, offset: seq.length });
      }
      return;
    }

    // V1.11.9-1: Copiar fragmento seleccionado en formato LaTeX reutilizable dentro o fuera de Ábaco
    if (ctrlOrMeta && lowerKey === 'c') {
      if (selection && selection.start !== selection.end) {
        e.preventDefault();
        const sliceTex = getLatexSelectionSlice(obj.latex, selection);
        if (sliceTex) copyLatexTextToClipboard(sliceTex);
      }
      return;
    }

    // V1.11.9-1: Cortar fragmento seleccionado en formato LaTeX
    if (ctrlOrMeta && lowerKey === 'x') {
      if (selection && selection.start !== selection.end && onChangeLatex && onCursorChange) {
        e.preventDefault();
        // V1.11.10-1: Guarda estado previo interno sin registrar en historial global
        pushInternalCheckpoint('discrete');
        const sliceTex = getLatexSelectionSlice(obj.latex, selection);
        if (sliceTex) copyLatexTextToClipboard(sliceTex);
        const del = deleteLatexSelection(obj.latex, cursor, selection);
        onSelectionChange?.(null);
        onChangeLatex(del.latex, false);
        onCursorChange(del.cursor);
      }
      return;
    }

    // Espacio: espacio visible persistente (\ ); Shift+Espacio: espacio fino (\,)
    if (e.key === ' ' || e.code === 'Space') {
      e.preventDefault();
      if (!onChangeLatex || !onCursorChange) return;
      // V1.11.10-1: Agrupa espacio dentro de la ráfaga de escritura
      pushInternalCheckpoint('type');
      onSelectionChange?.(null);
      const next = insertMathSpaceAtCursor(
        obj.latex,
        cursor,
        e.shiftKey ? 'thin' : 'normal'
      );
      onChangeLatex(next.latex, false);
      onCursorChange(next.cursor);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      if (!onCursorChange) return;
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange(jumpToNextSlotCursor(obj.latex, cursor, e.shiftKey));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      if (obj.latex.includes('\\square') && !e.ctrlKey && !e.metaKey) {
        onCursorChange?.(jumpToNextSlotCursor(obj.latex, cursor, false));
      } else {
        onFinishEditing?.();
      }
      return;
    }

    // V1.11.8-7d / V1.11.16: Shift+Izquierda / Shift+Derecha bidireccional incluso entre contenedores anidados
    if (e.key === 'ArrowLeft' && e.shiftKey) {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      const res = stepShiftSelection(obj.latex, cursor, selection, 'left');
      onSelectionChange?.(res.selection);
      onCursorChange?.(res.cursor);
      return;
    }

    if (e.key === 'ArrowRight' && e.shiftKey) {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      const res = stepShiftSelection(obj.latex, cursor, selection, 'right');
      onSelectionChange?.(res.selection);
      onCursorChange?.(res.cursor);
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange?.(stepCursorLeft(obj.latex, cursor));
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange?.(stepCursorRight(obj.latex, cursor));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange?.(stepCursorVertical(obj.latex, cursor, 'up'));
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange?.(stepCursorVertical(obj.latex, cursor, 'down'));
      return;
    }

    if (e.key === 'Home') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      onCursorChange?.({
        path: cursor.offset === 0 ? [] : cursor.path,
        offset: 0,
      });
      return;
    }

    if (e.key === 'End') {
      e.preventDefault();
      internalHistoryRef.current.breakBurst();
      onSelectionChange?.(null);
      const ast = parseLatexToAst(obj.latex);
      const seq = getSeqAtPath(ast, cursor.path);
      onCursorChange?.({
        path: cursor.path,
        offset: seq ? seq.length : ast.length,
      });
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (!onChangeLatex || !onCursorChange) return;
      if (selection && selection.start !== selection.end) {
        // V1.11.10-1: Checkpoint discreto al borrar una subselección
        pushInternalCheckpoint('discrete');
        const del = deleteLatexSelection(obj.latex, cursor, selection);
        onSelectionChange?.(null);
        onChangeLatex(del.latex, false);
        onCursorChange(del.cursor);
        return;
      }
      pushInternalCheckpoint('delete');
      onSelectionChange?.(null);
      const next = applyBackspaceAtCursor(obj.latex, cursor);
      onChangeLatex(next.latex, false);
      onCursorChange(next.cursor);
      return;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      if (!onChangeLatex || !onCursorChange) return;
      if (selection && selection.start !== selection.end) {
        pushInternalCheckpoint('discrete');
        const del = deleteLatexSelection(obj.latex, cursor, selection);
        onSelectionChange?.(null);
        onChangeLatex(del.latex, false);
        onCursorChange(del.cursor);
        return;
      }
      pushInternalCheckpoint('delete');
      onSelectionChange?.(null);
      const next = applyDeleteAtCursor(obj.latex, cursor);
      onChangeLatex(next.latex, false);
      onCursorChange(next.cursor);
    }
  };

  if (!isEditing) {
    return (
      <div
        ref={rootRef}
        className={`w-full h-full flex items-center justify-center px-1.5 py-1 rounded-md overflow-visible select-none katex-canvas-node ${
          obj.backgroundColor === 'transparent'
            ? 'border border-transparent'
            : 'border border-slate-200/80 dark:border-slate-700/80 shadow-xs'
        }`}
        style={{
          backgroundColor:
            isDragging || obj.backgroundColor === 'transparent'
              ? 'transparent'
              : obj.backgroundColor,
          color: obj.color,
          fontSize: `${obj.fontSize}px`,
          opacity: isDragging ? 0.65 : undefined,
        }}
      >
        {/* V1.11.10-11: Contenedor interno sin max-w-full para mantener escalado nítido con zoom alto */}
        <div
          ref={katexWrapRef}
          data-tight-content="eq"
          className="eq-zoom-crisp-inner shrink-0 whitespace-nowrap overflow-visible canvas-no-scrollbar"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>
    );
  }

  // V1.11.8-7b & 7e / V1.11.9-4 / V1.11.17: Mismo relleno simétrico px-1.5 py-1 que en vista para evitar saltos al entrar o salir de edición
  return (
    <div
      ref={rootRef}
      className={`relative w-full h-full flex items-center justify-center px-1.5 py-1 rounded-md overflow-visible select-none katex-canvas-node border border-blue-600 shadow-[0_0_0_1px_rgba(37,99,235,0.22)] ${
        isDragging ? 'opacity-65' : ''
      }`}
      style={{
        backgroundColor:
          isDragging || obj.backgroundColor === 'transparent'
            ? 'transparent'
            : obj.backgroundColor,
        color: obj.color,
        fontSize: `${obj.fontSize}px`,
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* Input oculto para capturar escritura directa e IME */}
      <input
        ref={inputRef}
        type="text"
        aria-label="Entrada directa de ecuación"
        value=""
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        onCompositionStart={() => {
          isComposingRef.current = true;
        }}
        onCompositionEnd={(e) => {
          isComposingRef.current = false;
          const val = (e.target as HTMLInputElement).value;
          (e.target as HTMLInputElement).value = '';
          if (val) commitTextChunk(val);
        }}
        onChange={(e) => {
          if (isComposingRef.current) return;
          const val = e.target.value;
          e.target.value = '';
          if (val) commitTextChunk(val);
        }}
        onPaste={(e) => {
          const text = e.clipboardData?.getData('text/plain') || getInternalLatexClipboard();
          if (text && onChangeLatex && onCursorChange) {
            e.preventDefault();
            e.stopPropagation();
            // V1.11.10-1: Registra punto interno antes de pegar sin tocar el historial del lienzo
            pushInternalCheckpoint('discrete');
            const pasted = pasteLatexIntoEquation(obj.latex, cursor, selection, text);
            onSelectionChange?.(null);
            onChangeLatex(pasted.latex, false);
            onCursorChange(pasted.cursor);
          }
        }}
        onKeyDown={handleHiddenKeyDown}
        className="opacity-0 absolute w-px h-px pointer-events-none -z-10"
      />

      {/* V1.11.8-7a: Grip de arrastre libre funcional incluso durante edición activa */}
      <div
        data-export-ignore="true"
        onPointerDown={(e) => {
          e.stopPropagation();
          onGripPointerDown?.(e);
        }}
        title="Arrastrar ecuación"
        className="absolute -left-5 top-0 w-5 h-6 bg-slate-200/90 hover:bg-slate-300 border border-slate-400 border-r-0 rounded-l-xs flex items-center justify-center cursor-grab active:cursor-grabbing text-slate-600"
      >
        <GripVertical className="w-3 h-3" />
      </div>

      {/* Superficie interactiva KaTeX con scroll interno cuando excede los límites */}
      <div
        data-scrollable-content="true"
        style={{ overscrollBehavior: 'contain' }}
        className={`w-full h-full flex ${
          obj.width >= MAX_EQ_WIDTH || obj.height >= MAX_EQ_HEIGHT
            ? 'overflow-auto'
            : 'items-center justify-center overflow-visible'
        } canvas-no-scrollbar cursor-text`}
        onMouseDown={handleSurfaceMouseDown}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          ref={katexWrapRef}
          className={`${
            obj.width >= MAX_EQ_WIDTH || obj.height >= MAX_EQ_HEIGHT ? 'm-auto' : 'shrink-0'
          } whitespace-nowrap select-none`}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      </div>

      {/* Control flotante de opciones rápidas (fuera de flujo para no tapar ecuaciones vecinas) */}
      <div ref={menuRef} data-export-ignore="true" className="absolute -right-5 top-0 z-50">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setMenuOpen((v) => !v)}
          title="Opciones rápidas de ecuación"
          className="w-5 h-6 bg-slate-100/90 hover:bg-slate-200 border border-slate-400 border-l-0 rounded-r-xs flex items-center justify-center text-slate-700"
        >
          <ChevronDown className="w-3.5 h-3.5" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 top-full mt-1 w-56 theme-surface border rounded-lg shadow-xl py-1 z-50 text-xs text-slate-800 dark:text-slate-100">
            <div className="px-3 py-1 text-[10px] font-semibold uppercase opacity-60">
              Fondo de ecuación
            </div>
            <div className="px-3 pb-1.5 flex gap-1.5">
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  // V1.11.10-1: Cambio de fondo dentro del editor queda en pila interna
                  pushInternalCheckpoint('discrete');
                  onUpdateMeta?.({ backgroundColor: 'transparent' }, false);
                  setMenuOpen(false);
                }}
                className={`flex-1 py-1 rounded border text-[11px] ${
                  obj.backgroundColor === 'transparent'
                    ? 'theme-accent-soft border-current font-medium'
                    : 'theme-border'
                }`}
              >
                Transparente
              </button>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  pushInternalCheckpoint('discrete');
                  onUpdateMeta?.({ backgroundColor: '#ffffff' }, false);
                  setMenuOpen(false);
                }}
                className={`flex-1 py-1 rounded border text-[11px] ${
                  obj.backgroundColor === '#ffffff'
                    ? 'theme-accent-soft border-current font-medium'
                    : 'theme-border'
                }`}
              >
                Blanco
              </button>
            </div>
            <div className="my-1 border-t theme-border" />
            <div className="px-3 py-1 text-[10px] font-semibold uppercase opacity-60">
              Ecuaciones rápidas
            </div>
            <div
              data-scrollable-content="true"
              style={{ overscrollBehavior: 'contain' }}
              className="max-h-36 overflow-y-auto panel-scroll overscroll-contain"
            >
              {BUILTIN_EQUATIONS.slice(0, 6).map((eq) => (
                <button
                  key={eq.name}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    // V1.11.10-1: Plantilla rápida dentro de la pila interna del editor
                    pushInternalCheckpoint('discrete');
                    onSelectionChange?.(null);
                    onChangeLatex?.(eq.latex, false);
                    onCursorChange?.(getInitialEditCursor(eq.latex));
                    setMenuOpen(false);
                  }}
                  className="w-full text-left px-3 py-1.5 text-[11px] hover:bg-black/5 dark:hover:bg-white/10 truncate"
                >
                  {eq.name}
                </button>
              ))}
            </div>
            <div className="my-1 border-t theme-border" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setMenuOpen(false);
                onOpenFullModal?.();
              }}
              className="w-full text-left px-3 py-1.5 text-[11px] hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1.5"
            >
              <Maximize2 className="w-3 h-3" />
              Editor LaTeX ampliado...
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setMenuOpen(false);
                onFinishEditing?.();
              }}
              className="w-full text-left px-3 py-1.5 text-[11px] font-medium hover:bg-black/5 dark:hover:bg-white/10 flex items-center gap-1.5"
            >
              <Check className="w-3 h-3" />
              Finalizar edición (Esc)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}));

