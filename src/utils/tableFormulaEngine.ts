import type {
  TableCellData,
  TableFormulaErrorCode,
  TableNumberFormat,
  TableObject,
} from '../types/whiteboard';

export type FormulaScalar = number | string | boolean;

export interface FormulaEvalOutcome {
  ok: boolean;
  value?: FormulaScalar;
  error?: TableFormulaErrorCode;
  tooltip?: string;
}

class FormulaEvalError extends Error {
  code: TableFormulaErrorCode;
  tooltip: string;
  constructor(code: TableFormulaErrorCode, tooltip: string) {
    super(tooltip);
    this.code = code;
    this.tooltip = tooltip;
  }
}

export function colIndexToLetters(col: number): string {
  if (!Number.isFinite(col) || col < 0) return 'A';
  let n = Math.floor(col);
  let out = '';
  while (n >= 0) {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}

export function lettersToColIndex(letters: string): number {
  const clean = letters.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(clean)) return -1;
  let col = 0;
  for (let i = 0; i < clean.length; i++) {
    col = col * 26 + (clean.charCodeAt(i) - 64);
  }
  return col - 1;
}

export function formatCellRef(
  r: number,
  c: number,
  absCol = false,
  absRow = false
): string {
  return `${absCol ? '$' : ''}${colIndexToLetters(c)}${absRow ? '$' : ''}${r + 1}`;
}

export function formatRangeRef(r1: number, c1: number, r2: number, c2: number): string {
  const minR = Math.min(r1, r2);
  const maxR = Math.max(r1, r2);
  const minC = Math.min(c1, c2);
  const maxC = Math.max(c1, c2);
  if (minR === maxR && minC === maxC) {
    return formatCellRef(minR, minC);
  }
  return `${formatCellRef(minR, minC)}:${formatCellRef(maxR, maxC)}`;
}

export interface ParsedCellRef {
  r: number;
  c: number;
  absCol: boolean;
  absRow: boolean;
}

export function parseCellRefToken(token: string): ParsedCellRef | null {
  const m = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(token.trim());
  if (!m) return null;
  const absCol = m[1] === '$';
  const c = lettersToColIndex(m[2]);
  const absRow = m[3] === '$';
  const r = Number.parseInt(m[4], 10) - 1;
  if (c < 0 || !Number.isFinite(r) || r < 0) return null;
  return { r, c, absCol, absRow };
}

export function isFormulaString(val: string | undefined | null): boolean {
  return typeof val === 'string' && val.trimStart().startsWith('=');
}

// Extrae valor numérico si la cadena representa un número (soporta $, %, separador de miles)
export function parseNumericFromText(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  const pct = /^([+-]?\d[\d,\s]*(?:\.\d+)?)\s*%$/.exec(trimmed);
  if (pct) {
    const clean = pct[1].replace(/[\s,]/g, '');
    const n = Number(clean);
    return Number.isFinite(n) ? n / 100 : null;
  }
  const curr = /^[\$€£¥MXNUSD\s]*([+-]?\d{1,3}(?:,\d{3})*(?:\.\d+)?|\d+(?:\.\d+)?)\s*$/.exec(
    trimmed
  );
  if (curr) {
    const clean = curr[1].replace(/,/g, '');
    const n = Number(clean);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function formatCellDisplayValue(
  rawValue: FormulaScalar,
  fmt?: TableNumberFormat
): string {
  if (typeof rawValue === 'boolean') {
    return rawValue ? 'VERDADERO' : 'FALSO';
  }
  const kind = fmt?.kind ?? 'general';
  if (kind === 'text') {
    return String(rawValue);
  }

  const numeric =
    typeof rawValue === 'number'
      ? rawValue
      : parseNumericFromText(String(rawValue));

  if (kind === 'date') {
    const str = String(rawValue).trim();
    if (!str) return '';
    const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(str);
    if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
    const d = numeric !== null ? new Date(numeric) : new Date(str);
    if (!Number.isNaN(d.getTime())) {
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yyyy = d.getFullYear();
      return `${dd}/${mm}/${yyyy}`;
    }
    return str;
  }

  if (numeric === null || !Number.isFinite(numeric)) {
    return String(rawValue);
  }

  if (kind === 'general') {
    const rounded = Math.abs(numeric) < 1e-12 ? 0 : Math.round(numeric * 1e10) / 1e10;
    return String(rounded);
  }

  const decimals =
    typeof fmt?.decimals === 'number' && Number.isFinite(fmt.decimals)
      ? Math.max(0, Math.min(8, Math.round(fmt.decimals)))
      : kind === 'number'
      ? 0
      : kind === 'percent'
      ? 1
      : 2;

  const useGrouping = fmt?.thousandsSeparator ?? (kind === 'currency' || kind === 'number');

  if (kind === 'percent') {
    const scaled = numeric * 100;
    const formatted = scaled.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping,
    });
    return `${formatted}%`;
  }

  if (kind === 'currency') {
    const sym = fmt?.currencySymbol || '$';
    const absVal = Math.abs(numeric).toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: fmt?.thousandsSeparator ?? true,
    });
    return numeric < 0 ? `-${sym}${absVal}` : `${sym}${absVal}`;
  }

  return numeric.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping,
  });
}

// ---------- Lexer & Recursive Descent Parser (sin eval ni new Function) ----------

type TokenType =
  | 'number'
  | 'string'
  | 'ident'
  | 'cell'
  | 'op'
  | 'lparen'
  | 'rparen'
  | 'colon'
  | 'sep'
  | 'eof';

interface Token {
  type: TokenType;
  value: string;
  start: number;
  end: number;
}

function tokenizeFormula(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const len = expr.length;

  while (i < len) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i++;
      let str = '';
      let closed = false;
      while (i < len) {
        if (expr[i] === '"') {
          if (i + 1 < len && expr[i + 1] === '"') {
            str += '"';
            i += 2;
            continue;
          }
          closed = true;
          i++;
          break;
        }
        str += expr[i];
        i++;
      }
      if (!closed) {
        throw new FormulaEvalError('#VALOR!', 'Cadena de texto sin comillas de cierre.');
      }
      tokens.push({ type: 'string', value: str, start, end: i });
      continue;
    }

    if (/\d/.test(ch) || (ch === '.' && i + 1 < len && /\d/.test(expr[i + 1]))) {
      const start = i;
      while (i < len && /[\d.]/.test(expr[i])) i++;
      if (i < len && (expr[i] === 'e' || expr[i] === 'E')) {
        const expNext = expr[i + 1];
        if (/\d/.test(expNext || '') || ((expNext === '+' || expNext === '-') && /\d/.test(expr[i + 2] || ''))) {
          i++;
          if (expr[i] === '+' || expr[i] === '-') i++;
          while (i < len && /\d/.test(expr[i])) i++;
        }
      }
      if (i < len && expr[i] === '%') {
        const num = Number(expr.slice(start, i)) / 100;
        i++;
        tokens.push({ type: 'number', value: String(num), start, end: i });
      } else {
        tokens.push({ type: 'number', value: expr.slice(start, i), start, end: i });
      }
      continue;
    }

    if (ch === '$' || /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ_]/.test(ch)) {
      const start = i;
      while (i < len && /[\$A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_.]/.test(expr[i])) {
        i++;
      }
      const raw = expr.slice(start, i);
      if (parseCellRefToken(raw)) {
        tokens.push({ type: 'cell', value: raw, start, end: i });
      } else {
        tokens.push({ type: 'ident', value: raw, start, end: i });
      }
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ':', start: i, end: i + 1 });
      i++;
      continue;
    }
    if (ch === ',' || ch === ';') {
      tokens.push({ type: 'sep', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'op', value: two, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    if ('+-*/^=<> &'.includes(ch) && ch !== ' ') {
      tokens.push({ type: 'op', value: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    if (ch === '#') {
      const errMatch = /^#(?:CICLO!|DIV\/0!|REF!|VALOR!)/i.exec(expr.slice(i));
      if (errMatch) {
        const code = errMatch[0].toUpperCase() as TableFormulaErrorCode;
        throw new FormulaEvalError(code, `Referencia con error previo (${code}).`);
      }
    }

    throw new FormulaEvalError('#VALOR!', `Carácter no válido en fórmula: "${ch}".`);
  }

  tokens.push({ type: 'eof', value: '', start: len, end: len });
  return tokens;
}

type EvalArg =
  | { kind: 'scalar'; value: FormulaScalar }
  | { kind: 'range'; cells: FormulaScalar[] };

function normalizeFunctionName(name: string): string {
  return name
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function toNumericOperand(val: FormulaScalar): number {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) throw new FormulaEvalError('#VALOR!', 'Resultado numérico no finito.');
    return val;
  }
  if (typeof val === 'boolean') return val ? 1 : 0;
  const trimmed = val.trim();
  if (trimmed === '') return 0;
  const parsed = parseNumericFromText(trimmed);
  if (parsed === null) {
    throw new FormulaEvalError('#VALOR!', `No se puede operar numéricamente con "${trimmed}".`);
  }
  return parsed;
}

function collectNumericValuesFromArgs(args: EvalArg[], skipEmptyAndStringsInRange = true): number[] {
  const nums: number[] = [];
  for (const arg of args) {
    if (arg.kind === 'range') {
      for (const cellVal of arg.cells) {
        if (typeof cellVal === 'number') {
          if (Number.isFinite(cellVal)) nums.push(cellVal);
        } else if (typeof cellVal === 'string') {
          if (cellVal.trim() === '') continue;
          const n = parseNumericFromText(cellVal);
          if (n !== null) nums.push(n);
          else if (!skipEmptyAndStringsInRange) {
            throw new FormulaEvalError('#VALOR!', `Valor no numérico en rango: "${cellVal}".`);
          }
        }
      }
    } else {
      const v = arg.value;
      if (typeof v === 'number') {
        if (Number.isFinite(v)) nums.push(v);
      } else if (typeof v === 'boolean') {
        nums.push(v ? 1 : 0);
      } else if (v.trim() !== '') {
        nums.push(toNumericOperand(v));
      }
    }
  }
  return nums;
}

function toBooleanCondition(val: FormulaScalar): boolean {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const upper = val.trim().toUpperCase();
  if (upper === '' || upper === 'FALSE' || upper === 'FALSO' || upper === '0') return false;
  if (upper === 'TRUE' || upper === 'VERDADERO') return true;
  const n = parseNumericFromText(val);
  if (n !== null) return n !== 0;
  return true;
}

function compareScalars(a: FormulaScalar, b: FormulaScalar, op: string): boolean {
  const numA = typeof a === 'number' ? a : typeof a === 'string' && a.trim() !== '' ? parseNumericFromText(a) : null;
  const numB = typeof b === 'number' ? b : typeof b === 'string' && b.trim() !== '' ? parseNumericFromText(b) : null;

  let cmp = 0;
  if (numA !== null && numB !== null) {
    cmp = numA === numB ? 0 : numA < numB ? -1 : 1;
  } else if (typeof a === 'boolean' && typeof b === 'boolean') {
    cmp = a === b ? 0 : a ? 1 : -1;
  } else {
    const sa = String(a).toLowerCase();
    const sb = String(b).toLowerCase();
    cmp = sa === sb ? 0 : sa < sb ? -1 : 1;
  }

  switch (op) {
    case '=':
      return cmp === 0;
    case '<>':
    case '!=':
      return cmp !== 0;
    case '<':
      return cmp < 0;
    case '<=':
      return cmp <= 0;
    case '>':
      return cmp > 0;
    case '>=':
      return cmp >= 0;
    default:
      return false;
  }
}

function invokeFormulaFunction(rawName: string, args: EvalArg[]): FormulaScalar {
  const fn = normalizeFunctionName(rawName);
  switch (fn) {
    case 'SUMA':
    case 'SUM': {
      const nums = collectNumericValuesFromArgs(args);
      return nums.reduce((acc, v) => acc + v, 0);
    }
    case 'PROMEDIO':
    case 'AVERAGE': {
      const nums = collectNumericValuesFromArgs(args);
      if (nums.length === 0) {
        throw new FormulaEvalError('#DIV/0!', 'PROMEDIO no encontró valores numéricos en el rango.');
      }
      return nums.reduce((acc, v) => acc + v, 0) / nums.length;
    }
    case 'MAXIMO':
    case 'MAX': {
      const nums = collectNumericValuesFromArgs(args);
      return nums.length > 0 ? Math.max(...nums) : 0;
    }
    case 'MINIMO':
    case 'MIN': {
      const nums = collectNumericValuesFromArgs(args);
      return nums.length > 0 ? Math.min(...nums) : 0;
    }
    case 'CONTAR':
    case 'COUNT': {
      const nums = collectNumericValuesFromArgs(args);
      return nums.length;
    }
    case 'SI':
    case 'IF': {
      if (args.length < 2 || args.length > 3) {
        throw new FormulaEvalError('#VALOR!', 'La función SI/IF requiere 2 o 3 argumentos.');
      }
      if (args[0].kind !== 'scalar') {
        throw new FormulaEvalError('#VALOR!', 'La condición de SI/IF debe ser un valor o comparación.');
      }
      const cond = toBooleanCondition(args[0].value);
      const chosen = cond ? args[1] : args[2];
      if (!chosen) return false;
      if (chosen.kind !== 'scalar') {
        throw new FormulaEvalError('#VALOR!', 'SI/IF no puede devolver un rango completo como resultado único.');
      }
      return chosen.value;
    }
    case 'REDONDEAR':
    case 'ROUND': {
      if (args.length < 1 || args.length > 2) {
        throw new FormulaEvalError('#VALOR!', 'REDONDEAR/ROUND requiere 1 o 2 argumentos.');
      }
      if (args[0].kind !== 'scalar') {
        throw new FormulaEvalError('#VALOR!', 'El primer argumento de REDONDEAR/ROUND debe ser numérico.');
      }
      const num = toNumericOperand(args[0].value);
      const dec =
        args.length === 2
          ? args[1].kind === 'scalar'
            ? Math.trunc(toNumericOperand(args[1].value))
            : 0
          : 0;
      const factor = Math.pow(10, Math.max(-6, Math.min(10, dec)));
      return Math.round((num + Number.EPSILON) * factor) / factor;
    }
    default:
      throw new FormulaEvalError('#VALOR!', `Función no reconocida: "${rawName}".`);
  }
}

function evaluateAst(
  expr: string,
  rows: number,
  cols: number,
  resolveCellValue: (r: number, c: number) => FormulaScalar
): FormulaScalar {
  const tokens = tokenizeFormula(expr);
  let pos = 0;

  const peek = (): Token => tokens[pos] || tokens[tokens.length - 1];
  const consume = (): Token => {
    const t = peek();
    pos++;
    return t;
  };

  const expectScalar = (arg: EvalArg): FormulaScalar => {
    if (arg.kind === 'range') {
      throw new FormulaEvalError('#VALOR!', 'Se esperaba un valor único y se recibió un rango.');
    }
    return arg.value;
  };

  const parseComparison = (): EvalArg => {
    let left = parseConcat();
    while (
      peek().type === 'op' &&
      ['=', '<>', '!=', '<', '<=', '>', '>='].includes(peek().value)
    ) {
      const op = consume().value;
      const right = parseConcat();
      left = {
        kind: 'scalar',
        value: compareScalars(expectScalar(left), expectScalar(right), op),
      };
    }
    return left;
  };

  const parseConcat = (): EvalArg => {
    let left = parseAddSub();
    while (peek().type === 'op' && peek().value === '&') {
      consume();
      const right = parseAddSub();
      left = {
        kind: 'scalar',
        value: `${String(expectScalar(left))}${String(expectScalar(right))}`,
      };
    }
    return left;
  };

  const parseAddSub = (): EvalArg => {
    let left = parseMulDiv();
    while (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const right = parseMulDiv();
      const a = toNumericOperand(expectScalar(left));
      const b = toNumericOperand(expectScalar(right));
      left = { kind: 'scalar', value: op === '+' ? a + b : a - b };
    }
    return left;
  };

  const parseMulDiv = (): EvalArg => {
    let left = parsePower();
    while (peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = consume().value;
      const right = parsePower();
      const a = toNumericOperand(expectScalar(left));
      const b = toNumericOperand(expectScalar(right));
      if (op === '/') {
        if (Math.abs(b) < 1e-15) {
          throw new FormulaEvalError('#DIV/0!', 'División entre cero.');
        }
        left = { kind: 'scalar', value: a / b };
      } else {
        left = { kind: 'scalar', value: a * b };
      }
    }
    return left;
  };

  const parsePower = (): EvalArg => {
    const base = parseUnary();
    if (peek().type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePower();
      const a = toNumericOperand(expectScalar(base));
      const b = toNumericOperand(expectScalar(exp));
      const res = Math.pow(a, b);
      if (!Number.isFinite(res)) {
        throw new FormulaEvalError('#VALOR!', 'Potencia fuera de rango numérico.');
      }
      return { kind: 'scalar', value: res };
    }
    return base;
  };

  const parseUnary = (): EvalArg => {
    if (peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = consume().value;
      const val = expectScalar(parseUnary());
      const num = toNumericOperand(val);
      return { kind: 'scalar', value: op === '-' ? -num : num };
    }
    return parsePrimary();
  };

  const parsePrimary = (): EvalArg => {
    const t = peek();
    if (t.type === 'number') {
      consume();
      const num = Number(t.value);
      if (!Number.isFinite(num)) {
        throw new FormulaEvalError('#VALOR!', `Número inválido: "${t.value}".`);
      }
      return { kind: 'scalar', value: num };
    }
    if (t.type === 'string') {
      consume();
      return { kind: 'scalar', value: t.value };
    }
    if (t.type === 'lparen') {
      consume();
      const inner = parseComparison();
      if (peek().type !== 'rparen') {
        throw new FormulaEvalError('#VALOR!', 'Falta paréntesis de cierre ")".');
      }
      consume();
      return inner;
    }
    if (t.type === 'cell') {
      consume();
      const ref1 = parseCellRefToken(t.value);
      if (!ref1 || ref1.r >= rows || ref1.c >= cols) {
        throw new FormulaEvalError('#REF!', `Referencia fuera de tabla: ${t.value.toUpperCase()}.`);
      }
      if (peek().type === 'colon') {
        consume();
        const t2 = peek();
        if (t2.type !== 'cell') {
          throw new FormulaEvalError('#REF!', 'Se esperaba una celda de fin después de ":".');
        }
        consume();
        const ref2 = parseCellRefToken(t2.value);
        if (!ref2 || ref2.r >= rows || ref2.c >= cols) {
          throw new FormulaEvalError('#REF!', `Rango fuera de tabla: ${t.value}:${t2.value}.`);
        }
        const minR = Math.min(ref1.r, ref2.r);
        const maxR = Math.max(ref1.r, ref2.r);
        const minC = Math.min(ref1.c, ref2.c);
        const maxC = Math.max(ref1.c, ref2.c);
        const cells: FormulaScalar[] = [];
        for (let r = minR; r <= maxR; r++) {
          for (let c = minC; c <= maxC; c++) {
            cells.push(resolveCellValue(r, c));
          }
        }
        return { kind: 'range', cells };
      }
      return { kind: 'scalar', value: resolveCellValue(ref1.r, ref1.c) };
    }
    if (t.type === 'ident') {
      consume();
      const upper = normalizeFunctionName(t.value);
      if (peek().type === 'lparen') {
        consume();
        const args: EvalArg[] = [];
        if (peek().type !== 'rparen') {
          while (true) {
            args.push(parseComparison());
            if (peek().type === 'sep') {
              consume();
              continue;
            }
            break;
          }
        }
        if (peek().type !== 'rparen') {
          throw new FormulaEvalError('#VALOR!', `Falta ")" al cerrar la función ${t.value}.`);
        }
        consume();
        return { kind: 'scalar', value: invokeFormulaFunction(t.value, args) };
      }
      if (upper === 'TRUE' || upper === 'VERDADERO') {
        return { kind: 'scalar', value: true };
      }
      if (upper === 'FALSE' || upper === 'FALSO') {
        return { kind: 'scalar', value: false };
      }
      throw new FormulaEvalError('#REF!', `Referencia o identificador no válido: "${t.value}".`);
    }

    throw new FormulaEvalError('#VALOR!', 'Expresión incompleta o sintaxis incorrecta.');
  };

  const result = parseComparison();
  if (peek().type !== 'eof') {
    throw new FormulaEvalError('#VALOR!', `Token inesperado en fórmula: "${peek().value}".`);
  }
  return expectScalar(result);
}

// Evalúa todas las fórmulas de una tabla usando grafo de dependencias con detección de ciclos y recálculo en cascada
export function recalculateTableFormulas(
  table: TableObject,
  syncCellText: (
    cell: TableCellData,
    displayText: string,
    isHeader: boolean,
    table: TableObject
  ) => TableCellData
): TableObject {
  const rows = table.rows;
  const cols = table.cols;
  const cache = new Map<string, FormulaEvalOutcome>();
  const visiting = new Set<string>();

  const evalCell = (r: number, c: number): FormulaEvalOutcome => {
    if (r < 0 || r >= rows || c < 0 || c >= cols) {
      return { ok: false, error: '#REF!', tooltip: 'Referencia fuera de los límites de la tabla.' };
    }
    const key = `${r}:${c}`;
    const cached = cache.get(key);
    if (cached) return cached;

    if (visiting.has(key)) {
      return {
        ok: false,
        error: '#CICLO!',
        tooltip: `Referencia circular detectada en la celda ${formatCellRef(r, c)}.`,
      };
    }

    const cell = table.cells[r]?.[c];
    if (!cell) return { ok: true, value: '' };

    const rawFormula = isFormulaString(cell.formula)
      ? cell.formula!.trim()
      : isFormulaString(cell.content)
      ? cell.content.trim()
      : null;

    if (!rawFormula) {
      const trimmed = (cell.content ?? '').trim();
      const num = parseNumericFromText(trimmed);
      const outcome: FormulaEvalOutcome = {
        ok: true,
        value: cell.numberFormat?.kind === 'text' ? cell.content ?? '' : num !== null ? num : cell.content ?? '',
      };
      cache.set(key, outcome);
      return outcome;
    }

    visiting.add(key);
    let outcome: FormulaEvalOutcome;
    try {
      const expr = rawFormula.slice(1);
      if (!expr.trim()) {
        throw new FormulaEvalError('#VALOR!', 'Fórmula vacía después de "=".');
      }
      const val = evaluateAst(expr, rows, cols, (depR, depC) => {
        const depRes = evalCell(depR, depC);
        if (!depRes.ok) {
          throw new FormulaEvalError(
            depRes.error || '#VALOR!',
            depRes.tooltip || `Error en la celda referenciada ${formatCellRef(depR, depC)}.`
          );
        }
        return depRes.value ?? '';
      });
      outcome = { ok: true, value: val };
    } catch (err) {
      if (err instanceof FormulaEvalError) {
        outcome = { ok: false, error: err.code, tooltip: err.tooltip };
      } else {
        outcome = { ok: false, error: '#VALOR!', tooltip: 'Error al evaluar la fórmula.' };
      }
    } finally {
      visiting.delete(key);
    }

    cache.set(key, outcome);
    return outcome;
  };

  let changed = false;
  const nextCells = table.cells.map((row, rIdx) =>
    row.map((cell, cIdx) => {
      const hasFormula = isFormulaString(cell.formula) || isFormulaString(cell.content);
      if (!hasFormula) {
        if (cell.evalError || cell.evalErrorTooltip) {
          changed = true;
          const clean = { ...cell };
          delete clean.evalError;
          delete clean.evalErrorTooltip;
          return clean;
        }
        // Si tiene formato numérico explícito sobre valor literal, reformatear si hace falta
        if (cell.numberFormat && cell.numberFormat.kind !== 'general' && cell.numberFormat.kind !== 'text') {
          const n = parseNumericFromText(cell.content);
          if (n !== null) {
            const formatted = formatCellDisplayValue(n, cell.numberFormat);
            if (formatted !== cell.content) {
              changed = true;
              return syncCellText(cell, formatted, table.hasHeaderRow && rIdx === 0, table);
            }
          }
        }
        return cell;
      }

      const canonicalFormula = (cell.formula || cell.content).trim();
      const res = evalCell(rIdx, cIdx);
      const displayText = res.ok
        ? formatCellDisplayValue(res.value ?? '', cell.numberFormat)
        : res.error || '#VALOR!';

      const needsFormulaField = cell.formula !== canonicalFormula;
      const needsErrorField =
        res.ok
          ? Boolean(cell.evalError || cell.evalErrorTooltip)
          : cell.evalError !== res.error || cell.evalErrorTooltip !== res.tooltip;
      const needsTextUpdate = cell.content !== displayText;

      if (!needsFormulaField && !needsErrorField && !needsTextUpdate) {
        return cell;
      }

      changed = true;
      let updated = needsTextUpdate
        ? syncCellText(cell, displayText, table.hasHeaderRow && rIdx === 0, table)
        : { ...cell };
      updated.formula = canonicalFormula;
      if (res.ok) {
        delete updated.evalError;
        delete updated.evalErrorTooltip;
      } else {
        updated.evalError = res.error;
        updated.evalErrorTooltip = res.tooltip;
      }
      return updated;
    })
  );

  return changed ? { ...table, cells: nextCells } : table;
}

// Reemplaza referencias de celda dentro de una fórmula respetando cadenas entre comillas y signos $
function rewriteFormulaTokens(
  formula: string,
  mapper: (ref: ParsedCellRef) => string
): string {
  if (!isFormulaString(formula)) return formula;
  let out = '=';
  const expr = formula.slice(1);
  let i = 0;
  while (i < expr.length) {
    if (expr[i] === '"') {
      const start = i;
      i++;
      while (i < expr.length) {
        if (expr[i] === '"') {
          i++;
          if (expr[i] === '"') {
            i++;
            continue;
          }
          break;
        }
        i++;
      }
      out += expr.slice(start, i);
      continue;
    }
    if (expr[i] === '$' || /[A-Za-z]/.test(expr[i])) {
      const start = i;
      while (i < expr.length && /[\$A-Za-z0-9]/.test(expr[i])) {
        i++;
      }
      const tok = expr.slice(start, i);
      // Evita confundir nombre de función seguido de '('
      if (expr[i] !== '(') {
        const parsed = parseCellRefToken(tok);
        if (parsed) {
          out += mapper(parsed);
          continue;
        }
      }
      out += tok;
      continue;
    }
    out += expr[i];
    i++;
  }
  return out;
}

export function shiftFormulaReferences(formula: string, dRow: number, dCol: number): string {
  if ((dRow === 0 && dCol === 0) || !isFormulaString(formula)) return formula;
  return rewriteFormulaTokens(formula, (ref) => {
    const nextC = ref.absCol ? ref.c : ref.c + dCol;
    const nextR = ref.absRow ? ref.r : ref.r + dRow;
    if (nextC < 0 || nextR < 0) return '#REF!';
    return formatCellRef(nextR, nextC, ref.absCol, ref.absRow);
  });
}

export function remapFormulaIndices(
  formula: string,
  rowMap: (r: number) => number | null,
  colMap: (c: number) => number | null
): string {
  if (!isFormulaString(formula)) return formula;
  return rewriteFormulaTokens(formula, (ref) => {
    const nr = rowMap(ref.r);
    const nc = colMap(ref.c);
    if (nr === null || nc === null || nr < 0 || nc < 0) return '#REF!';
    return formatCellRef(nr, nc, ref.absCol, ref.absRow);
  });
}

const WEEKDAYS_ES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const WEEKDAYS_EN = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const MONTHS_ES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];
const MONTHS_EN = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

function matchSequenceCase(sample: string, target: string): string {
  if (sample === sample.toUpperCase()) return target.toUpperCase();
  if (sample[0] && sample[0] === sample[0].toUpperCase()) {
    return target.charAt(0).toUpperCase() + target.slice(1);
  }
  return target;
}

// Genera valores/fórmulas inteligentes al arrastrar el controlador de relleno (autofill handle)
export function generateAutofillStep(
  sourceEntries: { raw: string; isFormula: boolean; row: number; col: number }[],
  stepIndex: number,
  targetRow: number,
  targetCol: number
): { value: string; isFormula: boolean } {
  if (sourceEntries.length === 0) return { value: '', isFormula: false };
  const idxInSource = ((stepIndex - 1) % sourceEntries.length + sourceEntries.length) % sourceEntries.length;
  const baseEntry = sourceEntries[idxInSource];

  if (baseEntry.isFormula || isFormulaString(baseEntry.raw)) {
    return {
      value: shiftFormulaReferences(
        baseEntry.raw,
        targetRow - baseEntry.row,
        targetCol - baseEntry.col
      ),
      isFormula: true,
    };
  }

  // Serie numérica: si hay >= 2 números, proyecta progresión aritmética; si hay 1 número, suma +1 por paso
  const numericSources = sourceEntries.map((s) => parseNumericFromText(s.raw));
  if (numericSources.every((n) => n !== null)) {
    const nums = numericSources as number[];
    const delta = nums.length >= 2 ? nums[nums.length - 1] - nums[nums.length - 2] : 1;
    const last = nums[nums.length - 1];
    const nextVal = Math.round((last + delta * stepIndex) * 1e10) / 1e10;
    return { value: String(nextVal), isFormula: false };
  }

  // Serie de días o meses
  if (sourceEntries.length === 1) {
    const trimmed = baseEntry.raw.trim();
    const lower = trimmed.toLowerCase();
    for (const seq of [WEEKDAYS_ES, WEEKDAYS_EN, MONTHS_ES, MONTHS_EN]) {
      const pos = seq.indexOf(lower);
      if (pos >= 0) {
        const nextWord = seq[(pos + stepIndex) % seq.length];
        return { value: matchSequenceCase(trimmed, nextWord), isFormula: false };
      }
    }
    // Prefijo + número final (ej. "Paso 1" -> "Paso 2", "F-01" -> "F-02")
    const trailingNum = /^(.*?)(\d+)$/.exec(trimmed);
    if (trailingNum) {
      const prefix = trailingNum[1];
      const numStr = trailingNum[2];
      const nextN = Number.parseInt(numStr, 10) + stepIndex;
      const padded =
        numStr.length > 1 && numStr.startsWith('0')
          ? String(Math.max(0, nextN)).padStart(numStr.length, '0')
          : String(nextN);
      return { value: `${prefix}${padded}`, isFormula: false };
    }
  }

  return { value: baseEntry.raw, isFormula: false };
}
