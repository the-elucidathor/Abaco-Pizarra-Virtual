// V1.11.10-1: Pila de historial interno para editores activos (ecuación, texto enriquecido y celda de tabla)

export type EditorHistoryBurstKind = 'type' | 'delete' | 'discrete';

export interface EditorHistoryOptions {
  maxEntries?: number;
  burstMs?: number;
}

export class EditorHistoryStack<T> {
  private past: T[] = [];
  private future: T[] = [];
  private lastKind: EditorHistoryBurstKind | null = null;
  private lastAt = 0;
  private readonly maxEntries: number;
  private readonly burstMs: number;

  constructor(options?: EditorHistoryOptions) {
    this.maxEntries = options?.maxEntries ?? 120;
    this.burstMs = options?.burstMs ?? 700;
  }

  reset(): void {
    this.past = [];
    this.future = [];
    this.lastKind = null;
    this.lastAt = 0;
  }

  breakBurst(): void {
    this.lastKind = null;
    this.lastAt = 0;
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  /**
   * Registra una instantánea previa antes de aplicar un cambio dentro del editor.
   * Agrupa ráfagas continuas de escritura o borrado dentro de `burstMs`.
   */
  recordBeforeChange(snapshot: T, kind: EditorHistoryBurstKind = 'discrete', now = Date.now()): boolean {
    const canCoalesce =
      kind !== 'discrete' &&
      this.lastKind === kind &&
      this.past.length > 0 &&
      now - this.lastAt <= this.burstMs;

    this.lastKind = kind;
    this.lastAt = now;

    if (canCoalesce) {
      this.future = [];
      return false;
    }

    this.past.push(snapshot);
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    this.future = [];
    return true;
  }

  undo(currentSnapshot: T): T | null {
    if (this.past.length === 0) return null;
    const prev = this.past.pop()!;
    this.future.push(currentSnapshot);
    if (this.future.length > this.maxEntries) {
      this.future.shift();
    }
    this.breakBurst();
    return prev;
  }

  redo(currentSnapshot: T): T | null {
    if (this.future.length === 0) return null;
    const next = this.future.pop()!;
    this.past.push(currentSnapshot);
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    this.breakBurst();
    return next;
  }
}
