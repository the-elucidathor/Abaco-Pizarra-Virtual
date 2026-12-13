// OPT: 1.1 — Carga diferida de KaTeX bajo demanda
import { renderKatexToStringLazy, renderLatexFallbackHtml } from './katexLoader';

export interface CursorStep {
  nodeIdx: number;
  slot: string;
}

export interface MathCursor {
  path: CursorStep[];
  offset: number;
}

// V1.11.8-7: Rango de subselección dentro de una misma secuencia del AST de ecuación
export interface MathSelectionRange {
  path: CursorStep[];
  start: number;
  end: number;
}

export const MATH_RELATIVE_SIZE_OPTIONS = [
  { cmd: '\\tiny', label: 'Muy pequeño' },
  { cmd: '\\scriptsize', label: 'Subíndice' },
  { cmd: '\\footnotesize', label: 'Nota' },
  { cmd: '\\small', label: 'Pequeño' },
  { cmd: '\\normalsize', label: 'Normal' },
  { cmd: '\\large', label: 'Grande' },
  { cmd: '\\Large', label: 'Más grande' },
  { cmd: '\\LARGE', label: 'Enorme' },
  { cmd: '\\huge', label: 'Gigante' },
  { cmd: '\\Huge', label: 'Máximo' },
] as const;

const MATH_RELATIVE_SIZE_SET = new Set<string>(
  MATH_RELATIVE_SIZE_OPTIONS.map((o) => o.cmd)
);

export type MathNode =
  | { kind: 'char'; value: string }
  | { kind: 'cmd'; tex: string }
  | { kind: 'slot' }
  | { kind: 'frac'; cmd?: '\\frac' | '\\dfrac' | '\\tfrac'; num: MathNode[]; den: MathNode[] }
  | { kind: 'binom'; top: MathNode[]; bot: MathNode[] }
  | { kind: 'sqrt'; deg?: MathNode[]; rad: MathNode[] }
  | { kind: 'supsub'; sub?: MathNode[]; sup?: MathNode[] }
  | { kind: 'accent'; cmd: string; body: MathNode[] }
  | { kind: 'oversub'; cmd: string; a: MathNode[]; b: MathNode[] }
  | { kind: 'delim'; left: string; right: string; body: MathNode[] }
  | { kind: 'env'; env: string; rows: MathNode[][][] }
  | { kind: 'styled'; styleKind: 'color' | 'size'; cmd: string; body: MathNode[] }
  | { kind: 'raw'; tex: string };

const LARGE_OP_CMDS = new Set([
  '\\sum',
  '\\prod',
  '\\coprod',
  '\\int',
  '\\iint',
  '\\iiint',
  '\\oint',
  '\\bigcup',
  '\\bigcap',
  '\\lim',
  '\\max',
  '\\min',
]);

const ACCENT_CMDS = new Set([
  '\\vec',
  '\\overrightarrow',
  '\\hat',
  '\\overline',
  '\\underline',
  '\\dot',
  '\\ddot',
  '\\xrightarrow',
  '\\mathrm',
  '\\boxed',
  '\\fbox',
  '\\cancel',
  '\\bcancel',
  '\\xcancel',
  '\\sout',
]);

// Entornos de alineación donde las celdas vacías antes o después de '&' (p. ej. ' &= ...') no deben rellenarse con \square
const ALIGNED_ENVS = new Set(['aligned', 'align', 'align*', 'alignedat']);

const RAW_ARG_CMDS = new Set([
  '\\mathbb',
  '\\mathbf',
  '\\mathcal',
  '\\text',
  '\\textbf',
  '\\textit',
]);

// V1.11.12: Comandos de tamaño explícito de delimitador (\big|, \Big|, \bigg|, \Bigg|, etc.) deben unirse a su delimitador para no romperse al envolverlos en \htmlData
const DELIM_SIZE_CMDS = new Set([
  '\\big',
  '\\Big',
  '\\bigg',
  '\\Bigg',
  '\\bigl',
  '\\Bigl',
  '\\biggl',
  '\\Biggl',
  '\\bigr',
  '\\Bigr',
  '\\biggr',
  '\\Biggr',
  '\\bigm',
  '\\Bigm',
  '\\biggm',
  '\\Biggm',
]);

export function cursorsEqual(a: MathCursor, b: MathCursor): boolean {
  if (a.offset !== b.offset || a.path.length !== b.path.length) return false;
  for (let i = 0; i < a.path.length; i++) {
    if (a.path[i].nodeIdx !== b.path[i].nodeIdx || a.path[i].slot !== b.path[i].slot) {
      return false;
    }
  }
  return true;
}

export function cloneAst(nodes: MathNode[]): MathNode[] {
  return JSON.parse(JSON.stringify(nodes)) as MathNode[];
}

// ---------------- PARSER ----------------

interface ParserState {
  src: string;
  pos: number;
}

function skipSpaces(st: ParserState): void {
  while (st.pos < st.src.length && /\s/.test(st.src[st.pos])) {
    st.pos++;
  }
}

function readBalanced(st: ParserState, openChar: string, closeChar: string): string {
  if (st.src[st.pos] !== openChar) return '';
  st.pos++;
  let depth = 1;
  const start = st.pos;
  while (st.pos < st.src.length && depth > 0) {
    const ch = st.src[st.pos];
    if (ch === '\\' && st.pos + 1 < st.src.length) {
      st.pos += 2;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) depth--;
    if (depth > 0) st.pos++;
  }
  const inner = st.src.slice(start, st.pos);
  if (st.src[st.pos] === closeChar) st.pos++;
  return inner;
}

function readCommandName(st: ParserState): string {
  // st.src[st.pos] === '\\'
  st.pos++;
  if (st.pos >= st.src.length) return '\\';
  const ch = st.src[st.pos];
  if (!/[a-zA-Z]/.test(ch)) {
    st.pos++;
    return '\\' + ch;
  }
  let name = '\\';
  while (st.pos < st.src.length && /[a-zA-Z]/.test(st.src[st.pos])) {
    name += st.src[st.pos];
    st.pos++;
  }
  return name;
}

function readArgSeq(st: ParserState): MathNode[] {
  skipSpaces(st);
  if (st.pos >= st.src.length) return [{ kind: 'slot' }];
  if (st.src[st.pos] === '{') {
    const inner = readBalanced(st, '{', '}');
    const parsed = parseSequence(inner);
    return parsed.length > 0 ? parsed : [{ kind: 'slot' }];
  }
  const single = readSingleNode(st);
  return single ? [single] : [{ kind: 'slot' }];
}

function readDelimiterToken(st: ParserState): string {
  skipSpaces(st);
  if (st.pos >= st.src.length) return '.';
  if (st.src[st.pos] === '\\') {
    return readCommandName(st);
  }
  return st.src[st.pos++];
}

function splitEnvCells(body: string, envName?: string): MathNode[][][] {
  // Split by \\ outside nested braces/environments
  const rowsRaw: string[] = [];
  let depth = 0;
  let last = 0;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '\\' && i + 1 < body.length) {
      if (depth === 0 && body[i + 1] === '\\') {
        rowsRaw.push(body.slice(last, i));
        i++;
        last = i + 1;
      } else {
        i++;
      }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') depth = Math.max(0, depth - 1);
  }
  rowsRaw.push(body.slice(last));

  const isAlignedEnv = Boolean(envName && ALIGNED_ENVS.has(envName));

  return rowsRaw.map((rowStr) => {
    const cellsRaw: string[] = [];
    let d = 0;
    let l = 0;
    for (let i = 0; i < rowStr.length; i++) {
      const ch = rowStr[i];
      if (ch === '\\' && i + 1 < rowStr.length) {
        i++;
        continue;
      }
      if (ch === '{') d++;
      else if (ch === '}') d = Math.max(0, d - 1);
      else if (d === 0 && ch === '&') {
        cellsRaw.push(rowStr.slice(l, i));
        l = i + 1;
      }
    }
    cellsRaw.push(rowStr.slice(l));
    return cellsRaw.map((c) => {
      const parsed = parseSequence(c);
      if (parsed.length > 0) return parsed;
      return isAlignedEnv ? [] : [{ kind: 'slot' }];
    });
  });
}

function readSingleNode(st: ParserState, stopOnRight = false): MathNode | null {
  skipSpaces(st);
  if (st.pos >= st.src.length) return null;

  const ch = st.src[st.pos];

  if (ch === '}') {
    st.pos++;
    return null;
  }

  if (ch === '{') {
    const inner = readBalanced(st, '{', '}');
    const styledGroup = tryParseStyledGroup(inner);
    if (styledGroup) return styledGroup;
    const seq = parseSequence(inner);
    if (seq.length === 0) return { kind: 'slot' };
    if (seq.length === 1) return seq[0];
    return { kind: 'raw', tex: `{${inner}}` };
  }

  if (ch === '^' || ch === '_') {
    const node: MathNode = { kind: 'supsub' };
    while (st.pos < st.src.length) {
      skipSpaces(st);
      const marker = st.src[st.pos];
      if (marker === '^' && !node.sup) {
        st.pos++;
        node.sup = readArgSeq(st);
      } else if (marker === '_' && !node.sub) {
        st.pos++;
        node.sub = readArgSeq(st);
      } else {
        break;
      }
    }
    return node;
  }

  if (ch === '\\') {
    const savePos = st.pos;
    const cmd = readCommandName(st);

    if (cmd === '\\right') {
      if (stopOnRight) {
        st.pos = savePos;
        return null;
      }
      const d = readDelimiterToken(st);
      if (!d || d === '.') return null;
      return d.startsWith('\\') ? { kind: 'cmd', tex: d } : { kind: 'char', value: d };
    }

    if (cmd === '\\square') {
      return { kind: 'slot' };
    }

    if (cmd === '\\frac' || cmd === '\\dfrac' || cmd === '\\tfrac') {
      const num = readArgSeq(st);
      const den = readArgSeq(st);
      return {
        kind: 'frac',
        ...(cmd !== '\\frac' ? { cmd } : {}),
        num,
        den,
      };
    }

    if (cmd === '\\binom') {
      const top = readArgSeq(st);
      const bot = readArgSeq(st);
      return { kind: 'binom', top, bot };
    }

    if (cmd === '\\sqrt') {
      skipSpaces(st);
      let deg: MathNode[] | undefined;
      if (st.src[st.pos] === '[') {
        const degStr = readBalanced(st, '[', ']');
        const parsedDeg = parseSequence(degStr);
        deg = parsedDeg.length > 0 ? parsedDeg : [{ kind: 'slot' }];
      }
      const rad = readArgSeq(st);
      return { kind: 'sqrt', deg, rad };
    }

    if (cmd === '\\textcolor') {
      skipSpaces(st);
      const colorRaw = st.src[st.pos] === '{' ? readBalanced(st, '{', '}') : '';
      const safeColor = sanitizeMathColorToken(colorRaw) ?? '#0f172a';
      const body = readArgSeq(st);
      return { kind: 'styled', styleKind: 'color', cmd: safeColor, body };
    }

    if (MATH_RELATIVE_SIZE_SET.has(cmd)) {
      skipSpaces(st);
      if (st.src[st.pos] === '{') {
        const body = readArgSeq(st);
        return { kind: 'styled', styleKind: 'size', cmd, body };
      }
      return { kind: 'cmd', tex: cmd };
    }

    if (ACCENT_CMDS.has(cmd)) {
      const body = readArgSeq(st);
      return { kind: 'accent', cmd, body };
    }

    if (cmd === '\\overset') {
      const a = readArgSeq(st);
      const b = readArgSeq(st);
      return { kind: 'oversub', cmd, a, b };
    }

    if (cmd === '\\underbrace') {
      const a = readArgSeq(st);
      skipSpaces(st);
      let b: MathNode[] = [{ kind: 'slot' }];
      if (st.src[st.pos] === '_') {
        st.pos++;
        b = readArgSeq(st);
      }
      return { kind: 'oversub', cmd, a, b };
    }

    if (cmd === '\\left') {
      const leftDelim = readDelimiterToken(st);
      const body: MathNode[] = [];
      let rightDelim = '.';
      while (st.pos < st.src.length) {
        skipSpaces(st);
        if (st.src.startsWith('\\right', st.pos) && !/[a-zA-Z]/.test(st.src[st.pos + 6] || '')) {
          st.pos += 6;
          rightDelim = readDelimiterToken(st);
          break;
        }
        const n = readSingleNode(st, true);
        if (!n) break;
        body.push(n);
      }
      return {
        kind: 'delim',
        left: leftDelim,
        right: rightDelim,
        body: body.length > 0 ? body : [{ kind: 'slot' }],
      };
    }

    if (cmd === '\\begin') {
      skipSpaces(st);
      const envName = readBalanced(st, '{', '}').trim();
      const endTag = `\\end{${envName}}`;
      const endIdx = st.src.indexOf(endTag, st.pos);
      if (endIdx !== -1) {
        const inner = st.src.slice(st.pos, endIdx);
        st.pos = endIdx + endTag.length;
        return {
          kind: 'env',
          env: envName,
          rows: splitEnvCells(inner, envName),
        };
      }
      return { kind: 'raw', tex: `\\begin{${envName}}` };
    }

    if (DELIM_SIZE_CMDS.has(cmd)) {
      const d = readDelimiterToken(st);
      return { kind: 'cmd', tex: `${cmd}${d}` };
    }

    if (RAW_ARG_CMDS.has(cmd)) {
      skipSpaces(st);
      if (st.src[st.pos] === '{') {
        const arg = readBalanced(st, '{', '}');
        return { kind: 'raw', tex: `${cmd}{${arg}}` };
      }
    }

    return { kind: 'cmd', tex: cmd };
  }

  st.pos++;
  return { kind: 'char', value: ch };
}

// Recorta espacios ASCII de los extremos sin destruir comandos de espacio escapado ('\ ') al final
function trimMathSource(src: string): string {
  const leadTrimmed = src.replace(/^[ \t\r\n]+/, '');
  let end = leadTrimmed.length;
  while (end > 0 && /[ \t\r\n]/.test(leadTrimmed[end - 1])) {
    if (leadTrimmed[end - 1] === ' ') {
      let backslashes = 0;
      for (let k = end - 2; k >= 0 && leadTrimmed[k] === '\\'; k--) {
        backslashes++;
      }
      if (backslashes % 2 === 1) break;
    }
    end--;
  }
  return leadTrimmed.slice(0, end);
}

// V1.11.8-7: Sanitiza tokens de color para \textcolor / \color evitando inyecciones
function sanitizeMathColorToken(raw: string): string | null {
  const t = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(t)) return t.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(t)) {
    return `#${t[1]}${t[1]}${t[2]}${t[2]}${t[3]}${t[3]}`.toLowerCase();
  }
  if (/^[a-zA-Z]{2,20}$/.test(t)) return t;
  return null;
}

// V1.11.8-7: Reconoce grupos con estilo nativo KaTeX: {\large ...} o {\color{#hex} ...}
function tryParseStyledGroup(inner: string): MathNode | null {
  const trimmed = trimMathSource(inner);
  if (!trimmed.startsWith('\\')) return null;
  const st: ParserState = { src: trimmed, pos: 0 };
  const cmd = readCommandName(st);
  if (cmd === '\\color') {
    skipSpaces(st);
    const colorRaw = st.src[st.pos] === '{' ? readBalanced(st, '{', '}') : '';
    const safeColor = sanitizeMathColorToken(colorRaw);
    if (!safeColor) return null;
    const rest = trimmed.slice(st.pos);
    const body = parseSequence(rest);
    return {
      kind: 'styled',
      styleKind: 'color',
      cmd: safeColor,
      body: body.length > 0 ? body : [{ kind: 'slot' }],
    };
  }
  if (MATH_RELATIVE_SIZE_SET.has(cmd)) {
    const rest = trimmed.slice(st.pos);
    if (!rest.trim()) return null;
    const body = parseSequence(rest);
    return {
      kind: 'styled',
      styleKind: 'size',
      cmd,
      body: body.length > 0 ? body : [{ kind: 'slot' }],
    };
  }
  return null;
}

function parseSequence(src: string): MathNode[] {
  const st: ParserState = { src: trimMathSource(src), pos: 0 };
  const result: MathNode[] = [];
  while (st.pos < st.src.length) {
    skipSpaces(st);
    if (st.pos >= st.src.length) break;
    if (st.src[st.pos] === '{') {
      const inner = readBalanced(st, '{', '}');
      const styledGroup = tryParseStyledGroup(inner);
      if (styledGroup) {
        result.push(styledGroup);
        continue;
      }
      const innerNodes = parseSequence(inner);
      if (innerNodes.length === 0) {
        result.push({ kind: 'slot' });
      } else {
        result.push(...innerNodes);
      }
      continue;
    }
    const n = readSingleNode(st);
    if (n) {
      // Merge adjacent supsub nodes (e.g. a_{0}^{n} or a^{n}_{0})
      const prev = result[result.length - 1];
      if (n.kind === 'supsub' && prev?.kind === 'supsub') {
        if (n.sub && !prev.sub) {
          prev.sub = n.sub;
          continue;
        }
        if (n.sup && !prev.sup) {
          prev.sup = n.sup;
          continue;
        }
      }
      result.push(n);
    }
  }
  return result;
}

export function parseLatexToAst(latex: string): MathNode[] {
  const parsed = parseSequence(latex || '');
  return parsed.length > 0 ? parsed : [{ kind: 'slot' }];
}

// ---------------- SERIALIZER ----------------

function needsSpaceAfterCmd(cmdTex: string, nextStr: string): boolean {
  if (!/(?:^|\\)[a-zA-Z]+$/.test(cmdTex)) return false;
  if (!nextStr) return false;
  return /^[a-zA-Z]/.test(nextStr);
}

export function serializeAstToLatex(nodes: MathNode[]): string {
  if (!nodes || nodes.length === 0) return '\\square';
  const parts: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    parts.push(serializeNode(node));
  }
  let out = '';
  for (let i = 0; i < parts.length; i++) {
    const cur = parts[i];
    const next = parts[i + 1] || '';
    out += cur;
    if (nodes[i].kind === 'cmd' && needsSpaceAfterCmd(nodes[i].kind === 'cmd' ? (nodes[i] as { kind: 'cmd'; tex: string }).tex : '', next)) {
      out += ' ';
    } else if (nodes[i].kind === 'slot' && /^[a-zA-Z]/.test(next)) {
      out += ' ';
    }
  }
  return out;
}

function serializeNode(node: MathNode): string {
  switch (node.kind) {
    case 'char':
      return node.value;
    case 'cmd':
      return node.tex;
    case 'slot':
      return '\\square';
    case 'raw':
      return node.tex;
    case 'frac': {
      const fracCmd = node.cmd || '\\frac';
      return `${fracCmd}{${serializeAstToLatex(node.num)}}{${serializeAstToLatex(node.den)}}`;
    }
    case 'binom':
      return `\\binom{${serializeAstToLatex(node.top)}}{${serializeAstToLatex(node.bot)}}`;
    case 'sqrt':
      return node.deg
        ? `\\sqrt[${serializeAstToLatex(node.deg)}]{${serializeAstToLatex(node.rad)}}`
        : `\\sqrt{${serializeAstToLatex(node.rad)}}`;
    case 'supsub': {
      let s = '';
      if (node.sub) s += `_{${serializeAstToLatex(node.sub)}}`;
      if (node.sup) s += `^{${serializeAstToLatex(node.sup)}}`;
      return s;
    }
    case 'accent':
      return `${node.cmd}{${serializeAstToLatex(node.body)}}`;
    case 'oversub':
      if (node.cmd === '\\underbrace') {
        return `\\underbrace{${serializeAstToLatex(node.a)}}_{${serializeAstToLatex(node.b)}}`;
      }
      return `${node.cmd}{${serializeAstToLatex(node.a)}}{${serializeAstToLatex(node.b)}}`;
    case 'delim':
      return `\\left${node.left || '.'} ${serializeAstToLatex(node.body)} \\right${node.right || '.'}`;
    case 'env': {
      const isAlignedEnv = ALIGNED_ENVS.has(node.env);
      const rowStrs = node.rows.map((r) =>
        r
          .map((c) => (isAlignedEnv && c.length === 0 ? '' : serializeAstToLatex(c)))
          .join(' & ')
      );
      return `\\begin{${node.env}} ${rowStrs.join(' \\\\ ')} \\end{${node.env}}`;
    }
    case 'styled': {
      const bodyStr = serializeAstToLatex(node.body);
      if (node.styleKind === 'color') {
        return `\\textcolor{${node.cmd}}{${bodyStr}}`;
      }
      return `{${node.cmd} ${bodyStr}}`;
    }
  }
}

// ---------------- CHILD CONTAINER METADATA ----------------

export function getChildSlots(node: MathNode): { slot: string; seq: MathNode[] }[] {
  switch (node.kind) {
    case 'frac':
      return [
        { slot: 'num', seq: node.num },
        { slot: 'den', seq: node.den },
      ];
    case 'binom':
      return [
        { slot: 'top', seq: node.top },
        { slot: 'bot', seq: node.bot },
      ];
    case 'sqrt':
      return node.deg
        ? [
            { slot: 'deg', seq: node.deg },
            { slot: 'rad', seq: node.rad },
          ]
        : [{ slot: 'rad', seq: node.rad }];
    case 'supsub': {
      const list: { slot: string; seq: MathNode[] }[] = [];
      if (node.sub) list.push({ slot: 'sub', seq: node.sub });
      if (node.sup) list.push({ slot: 'sup', seq: node.sup });
      return list;
    }
    case 'accent':
      return [{ slot: 'body', seq: node.body }];
    case 'oversub':
      return [
        { slot: 'a', seq: node.a },
        { slot: 'b', seq: node.b },
      ];
    case 'delim':
      return [{ slot: 'body', seq: node.body }];
    case 'env': {
      const list: { slot: string; seq: MathNode[] }[] = [];
      for (let r = 0; r < node.rows.length; r++) {
        for (let c = 0; c < node.rows[r].length; c++) {
          list.push({ slot: `${r}.${c}`, seq: node.rows[r][c] });
        }
      }
      return list;
    }
    case 'styled':
      return [{ slot: 'body', seq: node.body }];
    default:
      return [];
  }
}

export function getSeqAtPath(root: MathNode[], path: CursorStep[]): MathNode[] | null {
  let cur = root;
  for (const step of path) {
    const node = cur[step.nodeIdx];
    if (!node) return null;
    const found = getChildSlots(node).find((s) => s.slot === step.slot);
    if (!found) return null;
    cur = found.seq;
  }
  return cur;
}

export function clampCursor(root: MathNode[], cursor: MathCursor): MathCursor {
  const seq = getSeqAtPath(root, cursor.path);
  if (!seq) {
    return { path: [], offset: root.length };
  }
  if (seq.length === 1 && seq[0].kind === 'slot') {
    return { path: cursor.path, offset: 0 };
  }
  return {
    path: cursor.path,
    offset: Math.max(0, Math.min(seq.length, cursor.offset)),
  };
}

export function isLatexEquationEffectivelyEmpty(latex: string): boolean {
  const ast = parseLatexToAst(latex);
  return isSubtreeAllEmpty(ast);
}

// ---------------- INTERACTIVE RENDERING ----------------

export function encodePath(path: CursorStep[]): string {
  if (path.length === 0) return 'r';
  return path.map((s) => `${s.nodeIdx}-${s.slot}`).join('_');
}

export function decodePath(encoded: string): CursorStep[] {
  if (!encoded || encoded === 'r') return [];
  return encoded.split('_').map((seg) => {
    const dash = seg.indexOf('-');
    return {
      nodeIdx: Number(seg.slice(0, dash)),
      slot: seg.slice(dash + 1),
    };
  });
}

function pathEqual(a: CursorStep[], b: CursorStep[]): boolean {
  return (
    a.length === b.length &&
    a.every((s, idx) => s.nodeIdx === b[idx].nodeIdx && s.slot === b[idx].slot)
  );
}

function renderSeqForEditing(
  nodes: MathNode[],
  path: CursorStep[],
  cursor: MathCursor,
  selection?: MathSelectionRange | null
): string {
  const pathKey = encodePath(path);
  const isActiveSeq = pathEqual(path, cursor.path);
  const hasSelInSeq =
    Boolean(selection) &&
    selection!.start !== selection!.end &&
    pathEqual(path, selection!.path);
  const selLo = hasSelInSeq ? Math.max(0, Math.min(selection!.start, selection!.end)) : -1;
  const selHi = hasSelInSeq ? Math.min(nodes.length, Math.max(selection!.start, selection!.end)) : -1;

  const pieces: string[] = [];
  const selectedPieces: string[] = [];

  const pushPiece = (nodeIdx: number, texPiece: string) => {
    if (hasSelInSeq && nodeIdx >= selLo && nodeIdx < selHi) {
      selectedPieces.push(texPiece);
      if (nodeIdx === selHi - 1) {
        pieces.push(`\\htmlClass{eq-sel-range}{${selectedPieces.join(' ')}}`);
        selectedPieces.length = 0;
      }
    } else {
      pieces.push(texPiece);
    }
  };

  for (let i = 0; i <= nodes.length; i++) {
    if (isActiveSeq && cursor.offset === i) {
      const atSlot = nodes[i]?.kind === 'slot';
      if (!atSlot) {
        pieces.push('\\htmlClass{eq-caret-marker}{\\kern0pt}');
      }
    }
    if (i === nodes.length) break;

    const node = nodes[i];
    const children = getChildSlots(node);

    if (children.length === 0) {
      if (node.kind === 'slot') {
        const isCurrentSlot = isActiveSeq && cursor.offset === i;
        if (isCurrentSlot) {
          pushPiece(
            i,
            `\\htmlData{p=${pathKey},i=${i},s=1}{\\htmlClass{eq-active-slot}{\\square}}\\htmlClass{eq-caret-marker}{\\kern0pt}`
          );
        } else {
          pushPiece(i, `\\htmlData{p=${pathKey},i=${i},s=1}{\\square}`);
        }
      } else {
        const inner = serializeNode(node);
        if (node.kind === 'cmd' && LARGE_OP_CMDS.has(node.tex)) {
          pushPiece(i, `\\mathop{\\htmlData{p=${pathKey},i=${i}}{${inner}}}`);
        } else {
          pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{${inner}}`);
        }
      }
    } else {
      switch (node.kind) {
        case 'frac': {
          const fracCmd = node.cmd || '\\frac';
          const numTex = renderSeqForEditing(node.num, [...path, { nodeIdx: i, slot: 'num' }], cursor, selection);
          const denTex = renderSeqForEditing(node.den, [...path, { nodeIdx: i, slot: 'den' }], cursor, selection);
          pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{${fracCmd}{${numTex}}{${denTex}}}`);
          break;
        }
        case 'binom': {
          const topTex = renderSeqForEditing(node.top, [...path, { nodeIdx: i, slot: 'top' }], cursor, selection);
          const botTex = renderSeqForEditing(node.bot, [...path, { nodeIdx: i, slot: 'bot' }], cursor, selection);
          pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{\\binom{${topTex}}{${botTex}}}`);
          break;
        }
        case 'sqrt': {
          const radTex = renderSeqForEditing(node.rad, [...path, { nodeIdx: i, slot: 'rad' }], cursor, selection);
          if (node.deg) {
            const degTex = renderSeqForEditing(node.deg, [...path, { nodeIdx: i, slot: 'deg' }], cursor, selection);
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{\\sqrt[${degTex}]{${radTex}}}`);
          } else {
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{\\sqrt{${radTex}}}`);
          }
          break;
        }
        case 'supsub': {
          let s = '';
          if (node.sub) {
            const subTex = renderSeqForEditing(node.sub, [...path, { nodeIdx: i, slot: 'sub' }], cursor, selection);
            s += `_{${subTex}}`;
          }
          if (node.sup) {
            const supTex = renderSeqForEditing(node.sup, [...path, { nodeIdx: i, slot: 'sup' }], cursor, selection);
            s += `^{${supTex}}`;
          }
          pushPiece(i, s);
          break;
        }
        case 'accent': {
          const bodyTex = renderSeqForEditing(node.body, [...path, { nodeIdx: i, slot: 'body' }], cursor, selection);
          pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{${node.cmd}{${bodyTex}}}`);
          break;
        }
        case 'oversub': {
          const aTex = renderSeqForEditing(node.a, [...path, { nodeIdx: i, slot: 'a' }], cursor, selection);
          const bTex = renderSeqForEditing(node.b, [...path, { nodeIdx: i, slot: 'b' }], cursor, selection);
          if (node.cmd === '\\underbrace') {
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{\\underbrace{${aTex}}_{${bTex}}}`);
          } else {
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{${node.cmd}{${aTex}}{${bTex}}}`);
          }
          break;
        }
        case 'delim': {
          const bodyTex = renderSeqForEditing(node.body, [...path, { nodeIdx: i, slot: 'body' }], cursor, selection);
          pushPiece(
            i,
            `\\htmlData{p=${pathKey},i=${i}}{\\left${node.left || '.'} ${bodyTex} \\right${node.right || '.'}}`
          );
          break;
        }
        case 'env': {
          const isAlignedEnv = ALIGNED_ENVS.has(node.env);
          const rowStrs = node.rows.map((r, rIdx) =>
            r
              .map((c, cIdx) => {
                if (isAlignedEnv && c.length === 0) {
                  const cellPath = [...path, { nodeIdx: i, slot: `${rIdx}.${cIdx}` }];
                  return pathEqual(cellPath, cursor.path)
                    ? '\\htmlClass{eq-caret-marker}{\\kern0pt}'
                    : '';
                }
                return renderSeqForEditing(
                  c,
                  [...path, { nodeIdx: i, slot: `${rIdx}.${cIdx}` }],
                  cursor,
                  selection
                );
              })
              .join(' & ')
          );
          pushPiece(i, `\\begin{${node.env}} ${rowStrs.join(' \\\\ ')} \\end{${node.env}}`);
          break;
        }
        case 'styled': {
          const bodyTex = renderSeqForEditing(
            node.body,
            [...path, { nodeIdx: i, slot: 'body' }],
            cursor,
            selection
          );
          if (node.styleKind === 'color') {
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{\\textcolor{${node.cmd}}{${bodyTex}}}`);
          } else {
            pushPiece(i, `\\htmlData{p=${pathKey},i=${i}}{{${node.cmd} ${bodyTex}}}`);
          }
          break;
        }
      }
    }
  }

  return pieces.join(' ');
}

// Escapa caracteres HTML para mostrar el código LaTeX plano de forma segura ante fallos de render
function escapeEquationPlainHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderInteractiveEquationHtml(
  latex: string,
  cursor: MathCursor,
  displayMode = true,
  selection?: MathSelectionRange | null
): string {
  const ast = parseLatexToAst(latex);
  const clamped = clampCursor(ast, cursor);
  const editTex = renderSeqForEditing(ast, [], clamped, selection);
  try {
    const renderedEdit = renderKatexToStringLazy(editTex || '\\square', {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: (context) =>
        context.command === '\\htmlClass' || context.command === '\\htmlData',
    });
    if (renderedEdit !== null) return renderedEdit;
    return renderLatexFallbackHtml(latex || '\\square');
  } catch {
    try {
      const renderedPlain = renderKatexToStringLazy(latex || '\\square', {
        displayMode,
        throwOnError: false,
        strict: false,
      });
      if (renderedPlain !== null) return renderedPlain;
      return renderLatexFallbackHtml(latex || '');
    } catch {
      return `<code class="font-mono text-xs break-all">${escapeEquationPlainHtml(latex || '')}</code>`;
    }
  }
}

// ---------------- PLACEHOLDERS & NAVIGATION ----------------

export function countAstPlaceholders(nodes: MathNode[]): number {
  let count = 0;
  for (const n of nodes) {
    if (n.kind === 'slot') count++;
    for (const ch of getChildSlots(n)) {
      count += countAstPlaceholders(ch.seq);
    }
  }
  return count;
}

export function findAllSlotCursors(nodes: MathNode[], basePath: CursorStep[] = []): MathCursor[] {
  const list: MathCursor[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.kind === 'slot') {
      list.push({ path: basePath, offset: i });
    }
    for (const ch of getChildSlots(n)) {
      list.push(...findAllSlotCursors(ch.seq, [...basePath, { nodeIdx: i, slot: ch.slot }]));
    }
  }
  return list;
}

export function getInitialEditCursor(latex: string): MathCursor {
  const ast = parseLatexToAst(latex);
  const slots = findAllSlotCursors(ast);
  if (slots.length > 0) return slots[0];
  return { path: [], offset: ast.length };
}

export function jumpToNextSlotCursor(
  latex: string,
  cursor: MathCursor,
  backwards = false
): MathCursor {
  const ast = parseLatexToAst(latex);
  const slots = findAllSlotCursors(ast);
  if (slots.length === 0) return cursor;

  // Determine linear order of slots vs current cursor
  const orderedStops = collectAllStops(ast);
  const curIdx = orderedStops.findIndex((s) => cursorsEqual(s, cursor));

  if (!backwards) {
    for (const stopIdx of orderedStops.keys()) {
      if (stopIdx > curIdx) {
        const match = slots.find((sl) => cursorsEqual(sl, orderedStops[stopIdx]));
        if (match) return match;
      }
    }
    return slots[0];
  } else {
    for (let stopIdx = orderedStops.length - 1; stopIdx >= 0; stopIdx--) {
      if (stopIdx < curIdx) {
        const match = slots.find((sl) => cursorsEqual(sl, orderedStops[stopIdx]));
        if (match) return match;
      }
    }
    return slots[slots.length - 1];
  }
}

function collectAllStops(nodes: MathNode[], basePath: CursorStep[] = []): MathCursor[] {
  const stops: MathCursor[] = [];
  if (nodes.length === 1 && nodes[0].kind === 'slot') {
    // Un hueco único vacío solo tiene una parada efectiva (antes del hueco) para evitar doble pulsación de flecha
    stops.push({ path: basePath, offset: 0 });
    return stops;
  }
  for (let i = 0; i <= nodes.length; i++) {
    stops.push({ path: basePath, offset: i });
    if (i < nodes.length) {
      const children = getChildSlots(nodes[i]);
      for (const ch of children) {
        stops.push(...collectAllStops(ch.seq, [...basePath, { nodeIdx: i, slot: ch.slot }]));
      }
    }
  }
  return stops;
}

export function stepCursorLeft(latex: string, cursor: MathCursor): MathCursor {
  const ast = parseLatexToAst(latex);
  const clamped = clampCursor(ast, cursor);
  const stops = collectAllStops(ast);
  const idx = stops.findIndex((s) => cursorsEqual(s, clamped));
  if (idx > 0) {
    // Skip redundant stop immediately after single slot when stepping onto slot
    return stops[idx - 1];
  }
  return clamped;
}

export function stepCursorRight(latex: string, cursor: MathCursor): MathCursor {
  const ast = parseLatexToAst(latex);
  const clamped = clampCursor(ast, cursor);
  const stops = collectAllStops(ast);
  const idx = stops.findIndex((s) => cursorsEqual(s, clamped));
  if (idx >= 0 && idx < stops.length - 1) {
    return stops[idx + 1];
  }
  return clamped;
}

export function stepCursorVertical(
  latex: string,
  cursor: MathCursor,
  dir: 'up' | 'down'
): MathCursor {
  const ast = parseLatexToAst(latex);
  const clamped = clampCursor(ast, cursor);

  // Walk from deepest path outward to find a parent that supports vertical navigation
  for (let depth = clamped.path.length - 1; depth >= 0; depth--) {
    const parentPath = clamped.path.slice(0, depth);
    const step = clamped.path[depth];
    const parentSeq = getSeqAtPath(ast, parentPath);
    const node = parentSeq?.[step.nodeIdx];
    if (!node) continue;

    if (node.kind === 'frac') {
      if (step.slot === 'num' && dir === 'down') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'den' }],
          offset: Math.min(clamped.offset, node.den.length),
        });
      }
      if (step.slot === 'den' && dir === 'up') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'num' }],
          offset: Math.min(clamped.offset, node.num.length),
        });
      }
    }

    if (node.kind === 'binom') {
      if (step.slot === 'top' && dir === 'down') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'bot' }],
          offset: Math.min(clamped.offset, node.bot.length),
        });
      }
      if (step.slot === 'bot' && dir === 'up') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'top' }],
          offset: Math.min(clamped.offset, node.top.length),
        });
      }
    }

    if (node.kind === 'supsub') {
      if (step.slot === 'sup' && dir === 'down') {
        if (node.sub) {
          return clampCursor(ast, {
            path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'sub' }],
            offset: Math.min(clamped.offset, node.sub.length),
          });
        }
        return { path: parentPath, offset: step.nodeIdx + 1 };
      }
      if (step.slot === 'sub' && dir === 'up') {
        if (node.sup) {
          return clampCursor(ast, {
            path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'sup' }],
            offset: Math.min(clamped.offset, node.sup.length),
          });
        }
        return { path: parentPath, offset: step.nodeIdx + 1 };
      }
    }

    if (node.kind === 'oversub') {
      if (step.slot === 'a' && dir === 'down') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'b' }],
          offset: Math.min(clamped.offset, node.b.length),
        });
      }
      if (step.slot === 'b' && dir === 'up') {
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'a' }],
          offset: Math.min(clamped.offset, node.a.length),
        });
      }
    }

    if (node.kind === 'env') {
      const [rStr, cStr] = step.slot.split('.');
      const r = Number(rStr);
      const c = Number(cStr);
      const nextR = dir === 'up' ? r - 1 : r + 1;
      if (nextR >= 0 && nextR < node.rows.length) {
        const colIdx = Math.min(c, node.rows[nextR].length - 1);
        return clampCursor(ast, {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: `${nextR}.${colIdx}` }],
          offset: Math.min(clamped.offset, node.rows[nextR][colIdx].length),
        });
      }
    }
  }

  // Si está en una secuencia adyacente a una estructura vertical (fracción, potencia/subíndice, binomio), entrar al hueco correspondiente
  const curSeq = getSeqAtPath(ast, clamped.path);
  if (curSeq) {
    const candidates: Array<{ idx: number; fromAfter: boolean }> = [
      { idx: clamped.offset, fromAfter: false },
      { idx: clamped.offset - 1, fromAfter: true },
    ];
    for (const cand of candidates) {
      if (cand.idx < 0 || cand.idx >= curSeq.length) continue;
      const n = curSeq[cand.idx];
      if (n.kind === 'frac') {
        const slot = dir === 'up' ? 'num' : 'den';
        const seq = slot === 'num' ? n.num : n.den;
        return clampCursor(ast, {
          path: [...clamped.path, { nodeIdx: cand.idx, slot }],
          offset: cand.fromAfter ? seq.length : 0,
        });
      }
      if (n.kind === 'binom') {
        const slot = dir === 'up' ? 'top' : 'bot';
        const seq = slot === 'top' ? n.top : n.bot;
        return clampCursor(ast, {
          path: [...clamped.path, { nodeIdx: cand.idx, slot }],
          offset: cand.fromAfter ? seq.length : 0,
        });
      }
      if (n.kind === 'supsub') {
        if (dir === 'up' && n.sup) {
          return clampCursor(ast, {
            path: [...clamped.path, { nodeIdx: cand.idx, slot: 'sup' }],
            offset: cand.fromAfter ? n.sup.length : 0,
          });
        }
        if (dir === 'down' && n.sub) {
          return clampCursor(ast, {
            path: [...clamped.path, { nodeIdx: cand.idx, slot: 'sub' }],
            offset: cand.fromAfter ? n.sub.length : 0,
          });
        }
      }
      if (n.kind === 'oversub') {
        const slot = dir === 'up' ? 'a' : 'b';
        const seq = slot === 'a' ? n.a : n.b;
        return clampCursor(ast, {
          path: [...clamped.path, { nodeIdx: cand.idx, slot }],
          offset: cand.fromAfter ? seq.length : 0,
        });
      }
    }
  }

  return clamped;
}

// V1.11.16: Selección bidireccional (izquierda↔derecha) elevando al ancestro común más bajo (LCA) entre nodos compuestos (\mathrm, \frac, \left(\right), etc.)
export function buildBidirectionalMathSelection(
  latex: string,
  anchor: MathCursor,
  focus: MathCursor
): { selection: MathSelectionRange | null; cursor: MathCursor } {
  const ast = parseLatexToAst(latex);
  const a = clampCursor(ast, anchor);
  const f = clampCursor(ast, focus);

  let commonLen = 0;
  const maxCommon = Math.min(a.path.length, f.path.length);
  while (
    commonLen < maxCommon &&
    a.path[commonLen].nodeIdx === f.path[commonLen].nodeIdx &&
    a.path[commonLen].slot === f.path[commonLen].slot
  ) {
    commonLen++;
  }

  const lcaPath = a.path.slice(0, commonLen);
  const aIsDirect = a.path.length === commonLen;
  const fIsDirect = f.path.length === commonLen;

  if (aIsDirect && fIsDirect) {
    if (a.offset === f.offset) {
      return { selection: null, cursor: f };
    }
    return {
      selection: {
        path: lcaPath,
        start: Math.min(a.offset, f.offset),
        end: Math.max(a.offset, f.offset),
      },
      cursor: f,
    };
  }

  if (aIsDirect && !fIsDirect) {
    const fNodeIdx = f.path[commonLen].nodeIdx;
    if (a.offset > fNodeIdx) {
      const start = fNodeIdx;
      const end = a.offset;
      return {
        selection: { path: lcaPath, start, end },
        cursor: { path: lcaPath, offset: start },
      };
    }
    const start = a.offset;
    const end = fNodeIdx + 1;
    return {
      selection: { path: lcaPath, start, end },
      cursor: { path: lcaPath, offset: end },
    };
  }

  if (!aIsDirect && fIsDirect) {
    const aNodeIdx = a.path[commonLen].nodeIdx;
    if (f.offset <= aNodeIdx) {
      const start = f.offset;
      const end = aNodeIdx + 1;
      return {
        selection: { path: lcaPath, start, end },
        cursor: { path: lcaPath, offset: start },
      };
    }
    const start = aNodeIdx;
    const end = f.offset;
    return {
      selection: { path: lcaPath, start, end },
      cursor: { path: lcaPath, offset: end },
    };
  }

  const aNodeIdx = a.path[commonLen].nodeIdx;
  const fNodeIdx = f.path[commonLen].nodeIdx;
  if (fNodeIdx < aNodeIdx) {
    const start = fNodeIdx;
    const end = aNodeIdx + 1;
    return {
      selection: { path: lcaPath, start, end },
      cursor: { path: lcaPath, offset: start },
    };
  }
  const start = aNodeIdx;
  const end = fNodeIdx + 1;
  return {
    selection: { path: lcaPath, start, end },
    cursor: { path: lcaPath, offset: end },
  };
}

// V1.11.16: Shift+ArrowLeft / Shift+ArrowRight con salida limpia al nivel padre al llegar al borde de subcontenedores
export function stepShiftSelection(
  latex: string,
  cursor: MathCursor,
  selection: MathSelectionRange | null | undefined,
  dir: 'left' | 'right'
): { selection: MathSelectionRange | null; cursor: MathCursor } {
  const ast = parseLatexToAst(latex);
  const cur = clampCursor(ast, cursor);
  const seq = getSeqAtPath(ast, cur.path);
  if (!seq) return { selection: selection ?? null, cursor: cur };

  const hasSamePathSel = Boolean(selection && pathEqual(selection.path, cur.path));
  const anchorOffset =
    hasSamePathSel && selection
      ? cur.offset === selection.end
        ? selection.start
        : cur.offset === selection.start
        ? selection.end
        : selection.start
      : cur.offset;

  if (dir === 'left') {
    if (cur.offset > 0) {
      const nextOffset = cur.offset - 1;
      return buildBidirectionalMathSelection(
        latex,
        { path: cur.path, offset: anchorOffset },
        { path: cur.path, offset: nextOffset }
      );
    }
    if (cur.path.length > 0) {
      const parentPath = cur.path.slice(0, -1);
      const step = cur.path[cur.path.length - 1];
      return buildBidirectionalMathSelection(
        latex,
        { path: parentPath, offset: step.nodeIdx + 1 },
        { path: parentPath, offset: step.nodeIdx }
      );
    }
    return { selection: selection ?? null, cursor: cur };
  }

  if (cur.offset < seq.length) {
    const nextOffset = cur.offset + 1;
    return buildBidirectionalMathSelection(
      latex,
      { path: cur.path, offset: anchorOffset },
      { path: cur.path, offset: nextOffset }
    );
  }
  if (cur.path.length > 0) {
    const parentPath = cur.path.slice(0, -1);
    const step = cur.path[cur.path.length - 1];
    return buildBidirectionalMathSelection(
      latex,
      { path: parentPath, offset: step.nodeIdx },
      { path: parentPath, offset: step.nodeIdx + 1 }
    );
  }
  return { selection: selection ?? null, cursor: cur };
}

// ---------------- EDITING MUTATIONS ----------------

function ensureNonEmptySlot(seq: MathNode[]): void {
  if (seq.length === 0) {
    seq.push({ kind: 'slot' });
  }
}

// Comprueba si un nodo es un espacio visible explícito de LaTeX
function isVisibleSpaceNode(node: MathNode | undefined): boolean {
  return Boolean(
    node &&
      node.kind === 'cmd' &&
      (node.tex === '\\ ' || node.tex === '\\;' || node.tex === '\\,' || node.tex === '\\:')
  );
}

// Extrae texto interno si el nodo representa un identificador recto de unidad (\mathrm{...} o \text{...})
function getUprightUnitInner(node: MathNode | undefined): string | null {
  if (!node) return null;
  if (node.kind === 'accent' && node.cmd === '\\mathrm') {
    if (node.body.length > 0 && node.body.every((n) => n.kind === 'char')) {
      return node.body.map((n) => (n as { kind: 'char'; value: string }).value).join('');
    }
    return null;
  }
  if (node.kind !== 'raw') return null;
  const m = node.tex.match(/^\\(?:mathrm|text)\{([^{}]+)\}$/);
  return m ? m[1] : null;
}

// Determina si la secuencia contiene un nodo de unidad en letra recta
function sequenceHasUprightUnit(nodes: MathNode[]): boolean {
  return nodes.some((n) => getUprightUnitInner(n) !== null);
}

// Comprueba si un nodo representa el final de un número (dígito o exponente tras dígito)
function endsNumericExpression(seq: MathNode[], endIdx: number): boolean {
  let i = endIdx;
  if (i < 0) return false;
  if (seq[i]?.kind === 'supsub') {
    i--;
  }
  const n = seq[i];
  return Boolean(n && n.kind === 'char' && /^[0-9]$/.test(n.value));
}

// Verifica si el cursor ya está dentro de un bloque \mathrm{...}
function isInsideMathrmPath(root: MathNode[], path: CursorStep[]): boolean {
  let cur = root;
  for (const step of path) {
    const n = cur[step.nodeIdx];
    if (!n) break;
    if (n.kind === 'accent' && n.cmd === '\\mathrm') return true;
    const found = getChildSlots(n).find((s) => s.slot === step.slot);
    if (!found) break;
    cur = found.seq;
  }
  return false;
}

// Verifica si en la posición actual corresponde formatear la letra escrita como unidad en letra recta (\mathrm{...})
function shouldFormatAsUprightUnit(
  root: MathNode[],
  c: MathCursor,
  seq: MathNode[],
  ch: string
): boolean {
  if (!/^[a-zA-Z°µμΩ]$/.test(ch)) return false;
  if (isInsideMathrmPath(root, c.path)) return false;

  const prev = c.offset > 0 ? seq[c.offset - 1] : undefined;
  // Si continúa inmediatamente después de una unidad recta existente (\mathrm{k} + g -> \mathrm{kg})
  if (getUprightUnitInner(prev) !== null) {
    return true;
  }

  // Si continúa inmediatamente después de número + espacio visible (p. ej. "0.713\ m")
  let backIdx = c.offset - 1;
  if (backIdx >= 0 && isVisibleSpaceNode(seq[backIdx])) {
    while (backIdx >= 0 && isVisibleSpaceNode(seq[backIdx])) {
      backIdx--;
    }
    if (endsNumericExpression(seq, backIdx)) {
      return true;
    }
  }

  // Si sigue a un divisor '/' cuya parte izquierda termina en unidad recta (p. ej. "15\ \mathrm{m}^{3}/s")
  if (prev?.kind === 'char' && prev.value === '/') {
    let leftIdx = c.offset - 2;
    if (leftIdx >= 0 && seq[leftIdx]?.kind === 'supsub') leftIdx--;
    if (getUprightUnitInner(seq[leftIdx]) !== null) {
      return true;
    }
  }

  // Si está en el denominador de una fracción cuyo numerador contiene unidades rectas (\frac{\mathrm{m}^3}{s})
  if (c.path.length > 0) {
    const lastStep = c.path[c.path.length - 1];
    if (lastStep.slot === 'den') {
      const parentSeq = getSeqAtPath(root, c.path.slice(0, -1));
      const fracNode = parentSeq?.[lastStep.nodeIdx];
      if (fracNode?.kind === 'frac' && sequenceHasUprightUnit(fracNode.num)) {
        return true;
      }
    }
  }

  return false;
}

// V1.11.9-2: Reconoce bloques entre paréntesis/corchetes/llaves balanceados (incluso anidados) como un único término previo
function isDelimiterOpen(v: string): boolean {
  return v === '(' || v === '[' || v === '{';
}

function getMatchingOpenDelimiter(closeChar: string): string {
  if (closeChar === ')') return '(';
  if (closeChar === ']') return '[';
  return '{';
}

function isImmediatelyAfterBalancedGroup(seq: MathNode[], beforeOffset: number): boolean {
  if (beforeOffset <= 0 || beforeOffset > seq.length) return false;
  const last = seq[beforeOffset - 1];
  if (last.kind === 'delim') return true;
  if (last.kind === 'char' && (last.value === ')' || last.value === ']')) {
    return findNumeratorTermRange(seq, beforeOffset) < beforeOffset;
  }
  return false;
}

function findNumeratorTermRange(seq: MathNode[], beforeOffset: number): number {
  let start = beforeOffset;
  const stack: string[] = [];
  while (start > 0) {
    const n = seq[start - 1];
    if (n.kind === 'char') {
      if (n.value === ')' || n.value === ']' || n.value === '}') {
        stack.push(getMatchingOpenDelimiter(n.value));
        start--;
        continue;
      }
      if (isDelimiterOpen(n.value)) {
        if (stack.length > 0 && stack[stack.length - 1] === n.value) {
          stack.pop();
          start--;
          continue;
        }
        // Paréntesis/corchete abierto sin cerrar hacia la derecha: detiene el término aquí
        break;
      }
      if (
        stack.length === 0 &&
        ['=', '+', '-', '*', ',', ';', ':', '/', '<', '>', '|'].includes(n.value)
      ) {
        break;
      }
      start--;
    } else if (n.kind === 'cmd') {
      if (
        stack.length === 0 &&
        (isVisibleSpaceNode(n) ||
          [
            '\\pm',
            '\\mp',
            '\\times',
            '\\div',
            '\\cdot',
            '\\leq',
            '\\geq',
            '\\neq',
            '\\approx',
            '\\rightarrow',
            '\\Rightarrow',
            '\\to',
            '\\in',
            '\\equiv',
            '\\propto',
          ].includes(n.tex))
      ) {
        break;
      }
      start--;
    } else if (
      stack.length > 0 ||
      n.kind === 'supsub' ||
      n.kind === 'delim' ||
      n.kind === 'frac' ||
      n.kind === 'binom' ||
      n.kind === 'sqrt' ||
      n.kind === 'accent' ||
      n.kind === 'raw' ||
      n.kind === 'styled'
    ) {
      start--;
    } else {
      break;
    }
  }
  return start;
}

const NON_SCRIPTABLE_CHAR_SET = new Set([
  '=',
  '+',
  '-',
  '−',
  '*',
  '/',
  '\\',
  '<',
  '>',
  '≤',
  '≥',
  '≠',
  '≈',
  '±',
  '×',
  '÷',
  '·',
  ',',
  ';',
  ':',
  '(',
  '[',
  '{',
  '!',
  '?',
  '&',
  '^',
  '_',
]);

const NON_SCRIPTABLE_CMD_SET = new Set([
  '\\ ',
  '\\,',
  '\\;',
  '\\:',
  '\\!',
  '\\quad',
  '\\qquad',
  '\\pm',
  '\\mp',
  '\\times',
  '\\div',
  '\\cdot',
  '\\ast',
  '\\star',
  '\\circ',
  '\\bullet',
  '\\le',
  '\\leq',
  '\\ge',
  '\\geq',
  '\\ne',
  '\\neq',
  '\\approx',
  '\\equiv',
  '\\sim',
  '\\simeq',
  '\\cong',
  '\\propto',
  '\\to',
  '\\rightarrow',
  '\\leftarrow',
  '\\leftrightarrow',
  '\\Rightarrow',
  '\\Leftarrow',
  '\\Leftrightarrow',
  '\\mapsto',
  '\\in',
  '\\notin',
  '\\subset',
  '\\subseteq',
  '\\supset',
  '\\supseteq',
  '\\cup',
  '\\cap',
  '\\land',
  '\\lor',
  '\\implies',
  '\\iff',
]);

function canAttachScriptToNode(node: MathNode | undefined): boolean {
  if (!node) return false;
  switch (node.kind) {
    case 'slot':
    case 'supsub':
      return false;
    case 'char':
      return !NON_SCRIPTABLE_CHAR_SET.has(node.value) && !/\s/.test(node.value);
    case 'cmd':
      return !NON_SCRIPTABLE_CMD_SET.has(node.tex);
    case 'frac':
    case 'binom':
    case 'sqrt':
    case 'accent':
    case 'oversub':
    case 'delim':
    case 'env':
    case 'styled':
    case 'raw':
      return true;
  }
}

function canAttachScriptAtOffset(seq: MathNode[], offset: number): boolean {
  if (offset <= 0 || offset > seq.length) return false;
  const prev = seq[offset - 1];
  if (!prev) return false;
  if (prev.kind === 'supsub') {
    return canAttachScriptAtOffset(seq, offset - 1);
  }
  return canAttachScriptToNode(prev);
}

function shouldAutoPairOpenDelimiter(seq: MathNode[], offset: number): boolean {
  if (offset >= seq.length) return true;
  const next = seq[offset];
  if (!next) return true;
  if (next.kind === 'slot') return true;
  if (next.kind === 'cmd' && (isVisibleSpaceNode(next) || NON_SCRIPTABLE_CMD_SET.has(next.tex))) {
    return true;
  }
  if (next.kind === 'char' && (NON_SCRIPTABLE_CHAR_SET.has(next.value) || next.value === ')' || next.value === ']')) {
    return true;
  }
  return false;
}

function insertSingleKey(
  root: MathNode[],
  cursor: MathCursor,
  ch: string
): MathCursor {
  const c = clampCursor(root, cursor);
  const seq = getSeqAtPath(root, c.path);
  if (!seq) return c;

  // Smart '/' -> create fraction from preceding term (or empty fraction)
  if (ch === '/') {
    if (seq.length === 1 && seq[0].kind === 'slot') {
      seq.splice(0, 1, {
        kind: 'frac',
        num: [{ kind: 'slot' }],
        den: [{ kind: 'slot' }],
      });
      return { path: [...c.path, { nodeIdx: 0, slot: 'num' }], offset: 0 };
    }
    const termStart = findNumeratorTermRange(seq, c.offset);
    if (termStart < c.offset) {
      const numNodes = seq.splice(termStart, c.offset - termStart);
      const fracNode: MathNode = {
        kind: 'frac',
        num: numNodes,
        den: [{ kind: 'slot' }],
      };
      seq.splice(termStart, 0, fracNode);
      return { path: [...c.path, { nodeIdx: termStart, slot: 'den' }], offset: 0 };
    }
    const fracNode: MathNode = {
      kind: 'frac',
      num: [{ kind: 'slot' }],
      den: [{ kind: 'slot' }],
    };
    seq.splice(c.offset, 0, fracNode);
    return { path: [...c.path, { nodeIdx: c.offset, slot: 'num' }], offset: 0 };
  }

  // Smart '^' / '_' -> superscript / subscript (bloqueado sobre operadores o sin operando previo)
  if (ch === '^' || ch === '_') {
    if (!canAttachScriptAtOffset(seq, c.offset)) {
      return c;
    }
    const slotKey = ch === '^' ? 'sup' : 'sub';
    const prev = c.offset > 0 ? seq[c.offset - 1] : null;
    if (prev && prev.kind === 'supsub') {
      if (!prev[slotKey]) {
        prev[slotKey] = [{ kind: 'slot' }];
        return { path: [...c.path, { nodeIdx: c.offset - 1, slot: slotKey }], offset: 0 };
      }
      return c;
    }
    const node: MathNode =
      ch === '^'
        ? { kind: 'supsub', sup: [{ kind: 'slot' }] }
        : { kind: 'supsub', sub: [{ kind: 'slot' }] };
    seq.splice(c.offset, 0, node);
    return { path: [...c.path, { nodeIdx: c.offset, slot: slotKey }], offset: 0 };
  }

  // Superíndices Unicode frecuentes en unidades ('²', '³', '¹') -> requiere operando válido previo
  if (ch === '²' || ch === '³' || ch === '¹') {
    if (!canAttachScriptAtOffset(seq, c.offset)) {
      return c;
    }
    const digit = ch === '¹' ? '1' : ch === '²' ? '2' : '3';
    const prev = c.offset > 0 ? seq[c.offset - 1] : null;
    if (prev && prev.kind === 'supsub') {
      if (!prev.sup) {
        prev.sup = [{ kind: 'char', value: digit }];
        return { path: c.path, offset: c.offset };
      }
      return c;
    }
    const supNode: MathNode = { kind: 'supsub', sup: [{ kind: 'char', value: digit }] };
    seq.splice(c.offset, 0, supNode);
    return { path: c.path, offset: c.offset + 1 };
  }

  // Estabilidad de paréntesis y corchetes: auto-emparejar '(' / '[' y salir limpiamente al pulsar ')' / ']'
  if (ch === '(' || ch === '[') {
    if (shouldAutoPairOpenDelimiter(seq, c.offset)) {
      const delimNode: MathNode = {
        kind: 'delim',
        left: ch,
        right: ch === '(' ? ')' : ']',
        body: [{ kind: 'slot' }],
      };
      let insertAt = c.offset;
      if (seq[c.offset]?.kind === 'slot') {
        seq.splice(c.offset, 1, delimNode);
      } else if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
        insertAt = 0;
        seq.splice(0, 1, delimNode);
      } else {
        seq.splice(c.offset, 0, delimNode);
      }
      return { path: [...c.path, { nodeIdx: insertAt, slot: 'body' }], offset: 0 };
    }
    seq.splice(c.offset, 0, { kind: 'char', value: ch });
    return { path: c.path, offset: c.offset + 1 };
  }

  if (ch === ')' || ch === ']') {
    const matchOpen = ch === ')' ? '(' : '[';
    // 1. Si el cursor está al final del cuerpo de un delim coincidente, salir al nivel padre
    if (c.path.length > 0) {
      const lastStep = c.path[c.path.length - 1];
      const parentPath = c.path.slice(0, -1);
      const parentSeq = getSeqAtPath(root, parentPath);
      const parentNode = parentSeq?.[lastStep.nodeIdx];
      if (
        parentNode?.kind === 'delim' &&
        lastStep.slot === 'body' &&
        parentNode.right === ch &&
        (c.offset === seq.length || (seq.length === 1 && seq[0].kind === 'slot'))
      ) {
        return { path: parentPath, offset: lastStep.nodeIdx + 1 };
      }
    }

    // 2. Si existe un delimitador abierto sin cerrar en la secuencia actual, convertir el bloque a \left...\right
    let depth = 0;
    for (let k = c.offset - 1; k >= 0; k--) {
      const n = seq[k];
      if (n.kind === 'char') {
        if (n.value === ch) {
          depth++;
        } else if (n.value === matchOpen) {
          if (depth === 0) {
            const inner = seq.slice(k + 1, c.offset).filter((item, idx, arr) =>
              !(arr.length > 1 && item.kind === 'slot')
            );
            const replaceLen =
              c.offset - k + (seq[c.offset]?.kind === 'slot' ? 1 : 0);
            seq.splice(k, replaceLen, {
              kind: 'delim',
              left: matchOpen,
              right: ch,
              body: inner.length > 0 ? inner : [{ kind: 'slot' }],
            });
            return { path: c.path, offset: k + 1 };
          }
          depth--;
        }
      }
    }
  }

  // Barra espaciadora -> inserta espacio visible y persistente en LaTeX ('\ ')
  if (ch === ' ') {
    const spaceNode: MathNode = { kind: 'cmd', tex: '\\ ' };
    if (seq[c.offset]?.kind === 'slot') {
      seq.splice(c.offset, 1, spaceNode);
      return { path: c.path, offset: c.offset + 1 };
    }
    if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
      seq.splice(0, 1, spaceNode);
      return { path: c.path, offset: 1 };
    }
    seq.splice(c.offset, 0, spaceNode);
    return { path: c.path, offset: c.offset + 1 };
  }

  // Unidades tras número + espacio (o continuación de unidad recta) -> renderizar en letra recta con \mathrm{}
  if (shouldFormatAsUprightUnit(root, c, seq, ch)) {
    const prevNode = c.offset > 0 ? seq[c.offset - 1] : undefined;
    if (prevNode?.kind === 'accent' && prevNode.cmd === '\\mathrm') {
      prevNode.body.push({ kind: 'char', value: ch });
      return { path: c.path, offset: c.offset };
    }
    const prevInner = getUprightUnitInner(prevNode);
    if (prevInner !== null && prevNode?.kind === 'raw') {
      prevNode.tex = `\\mathrm{${prevInner}${ch}}`;
      return { path: c.path, offset: c.offset };
    }
    const unitNode: MathNode = {
      kind: 'accent',
      cmd: '\\mathrm',
      body: [{ kind: 'char', value: ch }],
    };
    if (seq[c.offset]?.kind === 'slot') {
      seq.splice(c.offset, 1, unitNode);
      return { path: c.path, offset: c.offset + 1 };
    }
    seq.splice(c.offset, 0, unitNode);
    return { path: c.path, offset: c.offset + 1 };
  }

  // Carácter normal: si el cursor está sobre un hueco \square, lo reemplaza
  if (seq[c.offset]?.kind === 'slot') {
    seq.splice(c.offset, 1, { kind: 'char', value: ch });
    return { path: c.path, offset: c.offset + 1 };
  }
  if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
    seq.splice(0, 1, { kind: 'char', value: ch });
    return { path: c.path, offset: 1 };
  }

  seq.splice(c.offset, 0, { kind: 'char', value: ch });
  return { path: c.path, offset: c.offset + 1 };
}

// Inserta un espacio fino (\,) o normal (\ ) en la posición actual del cursor
export function insertMathSpaceAtCursor(
  latex: string,
  cursor: MathCursor,
  kind: 'normal' | 'thin' = 'normal'
): { latex: string; cursor: MathCursor } {
  const ast = parseLatexToAst(latex);
  const c = clampCursor(ast, cursor);
  const seq = getSeqAtPath(ast, c.path);
  if (!seq) return { latex, cursor: c };

  const tex = kind === 'thin' ? '\\,' : '\\ ';
  const spaceNode: MathNode = { kind: 'cmd', tex };
  if (seq[c.offset]?.kind === 'slot') {
    seq.splice(c.offset, 1, spaceNode);
    return { latex: serializeAstToLatex(ast), cursor: { path: c.path, offset: c.offset + 1 } };
  }
  if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
    seq.splice(0, 1, spaceNode);
    return { latex: serializeAstToLatex(ast), cursor: { path: c.path, offset: 1 } };
  }
  seq.splice(c.offset, 0, spaceNode);
  return {
    latex: serializeAstToLatex(ast),
    cursor: { path: c.path, offset: c.offset + 1 },
  };
}

// V1.11.9-1 / V1.11.9-6: Respaldo ligero en memoria para copiar/pegar LaTeX cuando el iframe restringe navigator.clipboard
let internalLatexClipboardBuffer = '';

export function setInternalLatexClipboard(tex: string): void {
  internalLatexClipboardBuffer = tex;
}

export function getInternalLatexClipboard(): string {
  return internalLatexClipboardBuffer;
}

export function copyLatexTextToClipboard(tex: string): boolean {
  if (!tex) return false;
  internalLatexClipboardBuffer = tex;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(tex).catch(() => {});
    }
  } catch {
    // fallback silencioso
  }
  try {
    if (typeof document !== 'undefined' && document.body) {
      const activeEl = document.activeElement as HTMLElement | null;
      const ta = document.createElement('textarea');
      ta.value = tex;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      ta.style.top = '-9999px';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, tex.length);
      document.execCommand('copy');
      document.body.removeChild(ta);
      if (activeEl && typeof activeEl.focus === 'function') {
        activeEl.focus({ preventScroll: true });
      }
    }
  } catch {
    // fallback silencioso
  }
  return true;
}

function stripOuterMathDelimiters(raw: string): string {
  const t = raw.trim();
  if (t.startsWith('$$') && t.endsWith('$$') && t.length >= 4) return t.slice(2, -2).trim();
  if (t.startsWith('$') && t.endsWith('$') && t.length >= 2) return t.slice(1, -1).trim();
  if (t.startsWith('\\[') && t.endsWith('\\]') && t.length >= 4) return t.slice(2, -2).trim();
  if (t.startsWith('\\(') && t.endsWith('\\)') && t.length >= 4) return t.slice(2, -2).trim();
  return t;
}

export function getLatexSelectionSlice(
  latex: string,
  selection: MathSelectionRange | null | undefined
): string {
  if (!selection || selection.start === selection.end) return '';
  const ast = parseLatexToAst(latex);
  const seq = getSeqAtPath(ast, selection.path);
  if (!seq || seq.length === 0) return '';
  const lo = Math.max(0, Math.min(selection.start, selection.end));
  const hi = Math.min(seq.length, Math.max(selection.start, selection.end));
  if (hi <= lo) return '';
  const slice = seq.slice(lo, hi);
  if (slice.length === 1 && slice[0].kind === 'slot') return '';
  return serializeAstToLatex(slice);
}

export function deleteLatexSelection(
  latex: string,
  cursor: MathCursor,
  selection: MathSelectionRange | null | undefined
): { latex: string; cursor: MathCursor; selection: MathSelectionRange | null } {
  const ast = parseLatexToAst(latex);
  const clamped = clampCursor(ast, cursor);
  if (!selection || selection.start === selection.end) {
    return { latex, cursor: clamped, selection: null };
  }
  const seq = getSeqAtPath(ast, selection.path);
  if (!seq || seq.length === 0) {
    return { latex, cursor: clamped, selection: null };
  }
  const lo = Math.max(0, Math.min(selection.start, selection.end));
  const hi = Math.min(seq.length, Math.max(selection.start, selection.end));
  if (hi <= lo) {
    return { latex, cursor: clamped, selection: null };
  }
  seq.splice(lo, hi - lo);
  ensureNonEmptySlot(seq);
  const nextOffset =
    seq.length === 1 && seq[0].kind === 'slot' ? 0 : Math.max(0, Math.min(lo, seq.length));
  return {
    latex: serializeAstToLatex(ast),
    cursor: { path: selection.path, offset: nextOffset },
    selection: null,
  };
}

export function pasteLatexIntoEquation(
  latex: string,
  cursor: MathCursor,
  selection: MathSelectionRange | null | undefined,
  rawPasted: string
): { latex: string; cursor: MathCursor; selection: MathSelectionRange | null } {
  const cleaned = stripOuterMathDelimiters(rawPasted);
  if (!cleaned) return { latex, cursor, selection: selection ?? null };

  let baseLatex = latex;
  let baseCursor = cursor;
  if (selection && selection.start !== selection.end) {
    const deleted = deleteLatexSelection(latex, cursor, selection);
    baseLatex = deleted.latex;
    baseCursor = deleted.cursor;
  }

  const ast = parseLatexToAst(baseLatex);
  const c = clampCursor(ast, baseCursor);
  const seq = getSeqAtPath(ast, c.path);
  if (!seq) return { latex: baseLatex, cursor: c, selection: null };

  const parsedNodes = parseSequence(cleaned);
  if (parsedNodes.length === 0) {
    return { latex: baseLatex, cursor: c, selection: null };
  }

  let insertAt = c.offset;
  if (seq[c.offset]?.kind === 'slot') {
    seq.splice(c.offset, 1, ...parsedNodes);
  } else if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
    insertAt = 0;
    seq.splice(0, 1, ...parsedNodes);
  } else {
    seq.splice(c.offset, 0, ...parsedNodes);
  }

  return {
    latex: serializeAstToLatex(ast),
    cursor: clampCursor(ast, { path: c.path, offset: insertAt + parsedNodes.length }),
    selection: null,
  };
}

export function applyTextInputAtCursor(
  latex: string,
  cursor: MathCursor,
  text: string,
  selection?: MathSelectionRange | null
): { latex: string; cursor: MathCursor } {
  let workingLatex = latex;
  let workingCursor = cursor;

  // V1.11.9-1 / V1.11.9-6 / V1.11.12: Si hay subselección activa, '/' crea fracción y '(', '[', '{' envuelven en delimitadores adaptables
  if (selection && selection.start !== selection.end) {
    if (text === '/') {
      const sliced = getLatexSelectionSlice(latex, selection);
      const deleted = deleteLatexSelection(latex, cursor, selection);
      const ast = parseLatexToAst(deleted.latex);
      const c = clampCursor(ast, deleted.cursor);
      const seq = getSeqAtPath(ast, c.path);
      if (seq && sliced) {
        const numNodes = parseSequence(sliced);
        const fracNode: MathNode = {
          kind: 'frac',
          num: numNodes.length > 0 ? numNodes : [{ kind: 'slot' }],
          den: [{ kind: 'slot' }],
        };
        let insertAt = c.offset;
        if (seq[c.offset]?.kind === 'slot') {
          seq.splice(c.offset, 1, fracNode);
        } else if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
          insertAt = 0;
          seq.splice(0, 1, fracNode);
        } else {
          seq.splice(c.offset, 0, fracNode);
        }
        return {
          latex: serializeAstToLatex(ast),
          cursor: { path: [...c.path, { nodeIdx: insertAt, slot: 'den' }], offset: 0 },
        };
      }
    }
    if (text === '(' || text === '[' || text === '{') {
      const astSel = parseLatexToAst(latex);
      const seqSel = getSeqAtPath(astSel, selection.path);
      if (seqSel && seqSel.length > 0) {
        const lo = Math.max(0, Math.min(selection.start, selection.end));
        const hi = Math.min(seqSel.length, Math.max(selection.start, selection.end));
        if (hi > lo) {
          const slice = seqSel.slice(lo, hi);
          const leftDelim = text === '{' ? '\\{' : text;
          const rightDelim = text === '(' ? ')' : text === '[' ? ']' : '\\}';
          seqSel.splice(lo, hi - lo, {
            kind: 'delim',
            left: leftDelim,
            right: rightDelim,
            body: slice.length > 0 ? slice : [{ kind: 'slot' }],
          });
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: selection.path, offset: lo + 1 },
          };
        }
      }
    }
    const deleted = deleteLatexSelection(latex, cursor, selection);
    workingLatex = deleted.latex;
    workingCursor = deleted.cursor;
  }

  // If user pasted a LaTeX expression containing '\'
  if (text.includes('\\') && text.length > 1) {
    const pasted = pasteLatexIntoEquation(workingLatex, workingCursor, null, text);
    return { latex: pasted.latex, cursor: pasted.cursor };
  }

  const ast = parseLatexToAst(workingLatex);
  let cur = clampCursor(ast, workingCursor);
  for (const ch of text) {
    cur = insertSingleKey(ast, cur, ch);
  }

  return {
    latex: serializeAstToLatex(ast),
    cursor: cur,
  };
}

export function applySnippetAtCursor(
  latex: string,
  cursor: MathCursor,
  snippetLatex: string,
  selection?: MathSelectionRange | null
): { latex: string; cursor: MathCursor } {
  const snippetNodes = parseSequence(snippetLatex);
  if (snippetNodes.length === 0) return { latex, cursor };

  // V1.11.9-1 / V1.11.9-6: Si hay subselección activa, envuelve la selección para fracción/raíz/potencia o la reemplaza
  if (selection && selection.start !== selection.end) {
    const astSel = parseLatexToAst(latex);
    const seqSel = getSeqAtPath(astSel, selection.path);
    if (seqSel && seqSel.length > 0) {
      const lo = Math.max(0, Math.min(selection.start, selection.end));
      const hi = Math.min(seqSel.length, Math.max(selection.start, selection.end));
      if (hi > lo) {
        const slice = seqSel.slice(lo, hi);
        if (
          snippetNodes.length === 1 &&
          snippetNodes[0].kind === 'frac' &&
          isSubtreeAllEmpty(snippetNodes[0].num) &&
          isSubtreeAllEmpty(snippetNodes[0].den)
        ) {
          seqSel.splice(lo, hi - lo, {
            kind: 'frac',
            ...(snippetNodes[0].cmd ? { cmd: snippetNodes[0].cmd } : {}),
            num: slice,
            den: [{ kind: 'slot' }],
          });
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: [...selection.path, { nodeIdx: lo, slot: 'den' }], offset: 0 },
          };
        }
        // Envuelve subselección en acentos/cancelación/recuadro (\boxed{\square}, \cancel{\square}, \vec{\square}, etc.)
        if (
          snippetNodes.length === 1 &&
          snippetNodes[0].kind === 'accent' &&
          isSubtreeAllEmpty(snippetNodes[0].body)
        ) {
          seqSel.splice(lo, hi - lo, {
            kind: 'accent',
            cmd: snippetNodes[0].cmd,
            body: slice,
          });
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: selection.path, offset: lo + 1 },
          };
        }
        if (
          snippetNodes.length === 1 &&
          snippetNodes[0].kind === 'sqrt' &&
          isSubtreeAllEmpty(snippetNodes[0].rad)
        ) {
          seqSel.splice(lo, hi - lo, {
            kind: 'sqrt',
            ...(snippetNodes[0].deg ? { deg: snippetNodes[0].deg } : {}),
            rad: slice,
          });
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: selection.path, offset: lo + 1 },
          };
        }
        if (
          snippetNodes.length === 2 &&
          snippetNodes[0].kind === 'slot' &&
          snippetNodes[1].kind === 'supsub'
        ) {
          if (!canAttachScriptToNode(slice[slice.length - 1])) {
            return { latex, cursor: clampCursor(astSel, cursor) };
          }
          const supSubNode = snippetNodes[1];
          seqSel.splice(hi, 0, supSubNode);
          const subSlots = findAllSlotCursors([supSubNode], selection.path);
          const nextCursor =
            subSlots.length > 0
              ? {
                  path: [
                    ...selection.path,
                    {
                      nodeIdx: hi,
                      slot: subSlots[0].path[selection.path.length]?.slot || 'sup',
                    },
                  ],
                  offset: 0,
                }
              : { path: selection.path, offset: hi + 1 };
          return {
            latex: serializeAstToLatex(astSel),
            cursor: clampCursor(astSel, nextCursor),
          };
        }
        // V1.11.12: Envuelve subselección en delimitadores adaptables \left...\right
        if (
          snippetNodes.length === 1 &&
          snippetNodes[0].kind === 'delim' &&
          isSubtreeAllEmpty(snippetNodes[0].body)
        ) {
          seqSel.splice(lo, hi - lo, {
            kind: 'delim',
            left: snippetNodes[0].left,
            right: snippetNodes[0].right,
            body: slice,
          });
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: selection.path, offset: lo + 1 },
          };
        }
        // V1.11.12: Envuelve subselección en evaluación en límites \left. ... \right|_{\square}^{\square}
        if (
          snippetNodes.length === 2 &&
          snippetNodes[0].kind === 'delim' &&
          isSubtreeAllEmpty(snippetNodes[0].body) &&
          snippetNodes[1].kind === 'supsub'
        ) {
          const evalSupSub = cloneAst([snippetNodes[1]])[0] as Extract<MathNode, { kind: 'supsub' }>;
          seqSel.splice(
            lo,
            hi - lo,
            {
              kind: 'delim',
              left: snippetNodes[0].left,
              right: snippetNodes[0].right,
              body: slice,
            },
            evalSupSub
          );
          const firstSlot = evalSupSub.sub ? 'sub' : 'sup';
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: [...selection.path, { nodeIdx: lo + 1, slot: firstSlot }], offset: 0 },
          };
        }
        // V1.11.12: Añade barra de evaluación dimensionada (p. ej. \Big|_{\square}^{\square}) tras la subselección
        if (
          snippetNodes.length === 2 &&
          snippetNodes[0].kind === 'cmd' &&
          snippetNodes[1].kind === 'supsub'
        ) {
          const barCmd = cloneAst([snippetNodes[0]])[0];
          const evalSupSub = cloneAst([snippetNodes[1]])[0] as Extract<MathNode, { kind: 'supsub' }>;
          seqSel.splice(hi, 0, barCmd, evalSupSub);
          const firstSlot = evalSupSub.sub ? 'sub' : 'sup';
          return {
            latex: serializeAstToLatex(astSel),
            cursor: { path: [...selection.path, { nodeIdx: hi + 1, slot: firstSlot }], offset: 0 },
          };
        }
      }
    }
    const deleted = deleteLatexSelection(latex, cursor, selection);
    return applySnippetAtCursor(deleted.latex, deleted.cursor, snippetLatex, null);
  }

  const ast = parseLatexToAst(latex);
  const c = clampCursor(ast, cursor);
  const seq = getSeqAtPath(ast, c.path);
  if (!seq) return { latex, cursor: c };

  // V1.11.9-2: Al insertar plantilla \frac{\square}{\square} sin selección tras un grupo (...) o término previo, envuelve dicho bloque completo en el numerador
  if (
    snippetNodes.length === 1 &&
    snippetNodes[0].kind === 'frac' &&
    isSubtreeAllEmpty(snippetNodes[0].num) &&
    isSubtreeAllEmpty(snippetNodes[0].den) &&
    c.offset > 0 &&
    seq[c.offset - 1]?.kind !== 'slot'
  ) {
    const termStart = findNumeratorTermRange(seq, c.offset);
    if (termStart < c.offset) {
      const numNodes = seq.splice(termStart, c.offset - termStart);
      seq.splice(termStart, 0, {
        kind: 'frac',
        ...(snippetNodes[0].cmd ? { cmd: snippetNodes[0].cmd } : {}),
        num: numNodes,
        den: [{ kind: 'slot' }],
      });
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: [...c.path, { nodeIdx: termStart, slot: 'den' }], offset: 0 },
      };
    }
  }

  // V1.11.9-2: Al insertar raíz cuadrada vacía tras grupo balanceado (...) o [...], envuelve el grupo en el radicando
  if (
    snippetNodes.length === 1 &&
    snippetNodes[0].kind === 'sqrt' &&
    isSubtreeAllEmpty(snippetNodes[0].rad) &&
    isImmediatelyAfterBalancedGroup(seq, c.offset)
  ) {
    const termStart = findNumeratorTermRange(seq, c.offset);
    if (termStart < c.offset) {
      const radNodes = seq.splice(termStart, c.offset - termStart);
      seq.splice(termStart, 0, {
        kind: 'sqrt',
        ...(snippetNodes[0].deg ? { deg: snippetNodes[0].deg } : {}),
        rad: radNodes,
      });
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: c.path, offset: termStart + 1 },
      };
    }
  }

  // V1.11.12: Al insertar evaluación \left. \square \right|_{\square}^{\square} tras una expresión o fracción previa, la envuelve automáticamente
  if (
    snippetNodes.length === 2 &&
    snippetNodes[0].kind === 'delim' &&
    snippetNodes[0].left === '.' &&
    isSubtreeAllEmpty(snippetNodes[0].body) &&
    snippetNodes[1].kind === 'supsub' &&
    c.offset > 0 &&
    seq[c.offset - 1]?.kind !== 'slot'
  ) {
    const termStart = findNumeratorTermRange(seq, c.offset);
    if (termStart < c.offset) {
      const bodyNodes = seq.splice(termStart, c.offset - termStart);
      const evalSupSub = cloneAst([snippetNodes[1]])[0] as Extract<MathNode, { kind: 'supsub' }>;
      seq.splice(
        termStart,
        0,
        {
          kind: 'delim',
          left: '.',
          right: snippetNodes[0].right,
          body: bodyNodes,
        },
        evalSupSub
      );
      const firstSlot = evalSupSub.sub ? 'sub' : 'sup';
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: [...c.path, { nodeIdx: termStart + 1, slot: firstSlot }], offset: 0 },
      };
    }
  }

  // Special case: snippet is a supsub like \square^{\square} and user already typed a valid base (no operador) before cursor
  if (
    snippetNodes.length === 2 &&
    snippetNodes[0].kind === 'slot' &&
    snippetNodes[1].kind === 'supsub' &&
    c.offset > 0 &&
    seq[c.offset - 1]?.kind !== 'slot' &&
    canAttachScriptAtOffset(seq, c.offset)
  ) {
    const supSubNode = snippetNodes[1];
    const insertAt = c.offset;
    seq.splice(insertAt, 0, supSubNode);
    const subSlots = findAllSlotCursors([supSubNode], c.path);
    const nextCursor =
      subSlots.length > 0
        ? {
            path: [...c.path, { nodeIdx: insertAt, slot: subSlots[0].path[c.path.length]?.slot || 'sup' }],
            offset: 0,
          }
        : { path: c.path, offset: insertAt + 1 };
    return {
      latex: serializeAstToLatex(ast),
      cursor: clampCursor(ast, nextCursor),
    };
  }

  if (
    snippetNodes.length === 1 &&
    snippetNodes[0].kind === 'supsub' &&
    !canAttachScriptAtOffset(seq, c.offset)
  ) {
    return { latex, cursor: c };
  }

  let insertAt = c.offset;
  if (seq[c.offset]?.kind === 'slot') {
    seq.splice(c.offset, 1, ...snippetNodes);
  } else if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
    insertAt = 0;
    seq.splice(0, 1, ...snippetNodes);
  } else {
    seq.splice(c.offset, 0, ...snippetNodes);
  }

  // Place cursor on the first \square inside the inserted slice (if any)
  const insertedSlice = seq.slice(insertAt, insertAt + snippetNodes.length);
  const innerSlots = findAllSlotCursors(insertedSlice, []).map((sl) => ({
    path: [
      ...c.path,
      ...(sl.path.length > 0
        ? [{ nodeIdx: insertAt + sl.path[0].nodeIdx, slot: sl.path[0].slot }, ...sl.path.slice(1)]
        : []),
    ],
    offset: sl.path.length === 0 ? insertAt + sl.offset : sl.offset,
  }));

  const nextCursor =
    innerSlots.length > 0
      ? innerSlots[0]
      : { path: c.path, offset: insertAt + snippetNodes.length };

  return {
    latex: serializeAstToLatex(ast),
    cursor: clampCursor(ast, nextCursor),
  };
}

function isSubtreeAllEmpty(nodes: MathNode[]): boolean {
  return nodes.every((n) => n.kind === 'slot');
}

export function applyBackspaceAtCursor(
  latex: string,
  cursor: MathCursor
): { latex: string; cursor: MathCursor } {
  const ast = parseLatexToAst(latex);
  const c = clampCursor(ast, cursor);
  const seq = getSeqAtPath(ast, c.path);
  if (!seq) return { latex, cursor: c };

  // Case 1: Inside a child container at offset 0 -> unwrap or delete empty parent structure
  if (c.offset === 0) {
    if (c.path.length === 0) {
      return { latex, cursor: c };
    }
    const parentPath = c.path.slice(0, -1);
    const step = c.path[c.path.length - 1];
    const parentSeq = getSeqAtPath(ast, parentPath);
    const parentNode = parentSeq?.[step.nodeIdx];
    if (!parentSeq || !parentNode) return { latex, cursor: c };

    const allEmpty = getChildSlots(parentNode).every((ch) => isSubtreeAllEmpty(ch.seq));
    if (allEmpty) {
      parentSeq.splice(step.nodeIdx, 1);
      ensureNonEmptySlot(parentSeq);
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: parentPath, offset: Math.min(step.nodeIdx, parentSeq.length) },
      };
    }

    // For frac/sqrt/accent/delim when at start of first/single non-empty child: unwrap contents into parent
    if (parentNode.kind === 'delim' && step.slot === 'body') {
      const inner = parentNode.body.filter((n) => n.kind !== 'slot');
      parentSeq.splice(step.nodeIdx, 1, ...inner);
      ensureNonEmptySlot(parentSeq);
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: parentPath, offset: step.nodeIdx },
      };
    }
    if (parentNode.kind === 'sqrt' && step.slot === 'rad' && !parentNode.deg) {
      const inner = parentNode.rad.filter((n) => n.kind !== 'slot');
      parentSeq.splice(step.nodeIdx, 1, ...inner);
      ensureNonEmptySlot(parentSeq);
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: parentPath, offset: step.nodeIdx },
      };
    }
    if (parentNode.kind === 'frac' && step.slot === 'den') {
      if (isSubtreeAllEmpty(parentNode.den)) {
        const inner = parentNode.num.filter((n) => n.kind !== 'slot');
        parentSeq.splice(step.nodeIdx, 1, ...inner);
        ensureNonEmptySlot(parentSeq);
        return {
          latex: serializeAstToLatex(ast),
          cursor: { path: parentPath, offset: step.nodeIdx + inner.length },
        };
      }
      return {
        latex,
        cursor: {
          path: [...parentPath, { nodeIdx: step.nodeIdx, slot: 'num' }],
          offset: parentNode.num.length,
        },
      };
    }

    return {
      latex: serializeAstToLatex(ast),
      cursor: stepCursorLeft(latex, c),
    };
  }

  // Case 2: offset > 0 inside current seq
  const target = seq[c.offset - 1];
  // Si la hoja/unidad anterior es \mathrm{...} con más de un carácter, elimina solo el último carácter
  const uprightInner = getUprightUnitInner(target);
  if (uprightInner && uprightInner.length > 1) {
    if (target.kind === 'accent' && target.cmd === '\\mathrm') {
      target.body.pop();
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: c.path, offset: c.offset },
      };
    }
    if (target.kind === 'raw') {
      target.tex = `\\mathrm{${uprightInner.slice(0, -1)}}`;
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: c.path, offset: c.offset },
      };
    }
  }

  const targetChildren = getChildSlots(target);
  if (targetChildren.length > 0) {
    const allEmpty = targetChildren.every((ch) => isSubtreeAllEmpty(ch.seq));
    if (allEmpty) {
      seq.splice(c.offset - 1, 1);
      ensureNonEmptySlot(seq);
      return {
        latex: serializeAstToLatex(ast),
        cursor: { path: c.path, offset: Math.max(0, c.offset - 1) },
      };
    }
    // Step into the end of the last child of the structure instead of deleting it all at once
    const lastChild = targetChildren[targetChildren.length - 1];
    return {
      latex,
      cursor: {
        path: [...c.path, { nodeIdx: c.offset - 1, slot: lastChild.slot }],
        offset: lastChild.seq.length,
      },
    };
  }

  // Removing a single leaf (char/cmd/slot/raw)
  seq.splice(c.offset - 1, 1);
  ensureNonEmptySlot(seq);
  const nextOffset = Math.max(0, Math.min(c.offset - 1, seq.length));
  return {
    latex: serializeAstToLatex(ast),
    cursor: { path: c.path, offset: seq[0]?.kind === 'slot' && seq.length === 1 ? 0 : nextOffset },
  };
}

export function applyDeleteAtCursor(
  latex: string,
  cursor: MathCursor
): { latex: string; cursor: MathCursor } {
  const ast = parseLatexToAst(latex);
  const c = clampCursor(ast, cursor);
  const seq = getSeqAtPath(ast, c.path);
  if (!seq || c.offset >= seq.length) return { latex, cursor: c };

  const target = seq[c.offset];
  const targetChildren = getChildSlots(target);
  if (targetChildren.length > 0 && !targetChildren.every((ch) => isSubtreeAllEmpty(ch.seq))) {
    // Enter first child at 0
    return {
      latex,
      cursor: {
        path: [...c.path, { nodeIdx: c.offset, slot: targetChildren[0].slot }],
        offset: 0,
      },
    };
  }

  if (seq.length === 1 && seq[0].kind === 'slot') {
    return { latex, cursor: c };
  }

  seq.splice(c.offset, 1);
  ensureNonEmptySlot(seq);
  return {
    latex: serializeAstToLatex(ast),
    cursor: { path: c.path, offset: seq[0]?.kind === 'slot' && seq.length === 1 ? 0 : Math.min(c.offset, seq.length) },
  };
}

// V1.11.8-7: Aplica color (\textcolor) o tamaño relativo nativo KaTeX a una subselección sin habilitar trust: true
export function applyStyleToLatexSelection(
  latex: string,
  cursor: MathCursor,
  selection: MathSelectionRange | null | undefined,
  patch: { color?: string; sizeCmd?: string }
): { latex: string; cursor: MathCursor; selection: MathSelectionRange | null } {
  const ast = parseLatexToAst(latex);
  const c = clampCursor(ast, cursor);

  const safeColor = patch.color ? sanitizeMathColorToken(patch.color) : null;
  const safeSize =
    patch.sizeCmd && MATH_RELATIVE_SIZE_SET.has(patch.sizeCmd) ? patch.sizeCmd : null;
  if (!safeColor && !safeSize) {
    return { latex, cursor: c, selection: selection ?? null };
  }

  const targetStyleKind: 'color' | 'size' = safeColor ? 'color' : 'size';
  const targetCmd = (safeColor ?? safeSize)!;

  if (selection && selection.start !== selection.end) {
    const seq = getSeqAtPath(ast, selection.path);
    if (seq && seq.length > 0) {
      const lo = Math.max(0, Math.min(selection.start, selection.end));
      const hi = Math.min(seq.length, Math.max(selection.start, selection.end));
      if (hi > lo) {
        const slice = seq.slice(lo, hi);
        if (
          slice.length === 1 &&
          slice[0].kind === 'styled' &&
          slice[0].styleKind === targetStyleKind
        ) {
          if (targetStyleKind === 'size' && targetCmd === '\\normalsize') {
            const unwrapped = slice[0].body.length > 0 ? slice[0].body : [{ kind: 'slot' as const }];
            seq.splice(lo, 1, ...unwrapped);
            return {
              latex: serializeAstToLatex(ast),
              cursor: { path: selection.path, offset: lo + unwrapped.length },
              selection: { path: selection.path, start: lo, end: lo + unwrapped.length },
            };
          }
          slice[0].cmd = targetCmd;
          return {
            latex: serializeAstToLatex(ast),
            cursor: { path: selection.path, offset: lo + 1 },
            selection: { path: selection.path, start: lo, end: lo + 1 },
          };
        }

        if (targetStyleKind === 'size' && targetCmd === '\\normalsize') {
          return { latex, cursor: c, selection };
        }

        const wrapped: MathNode = {
          kind: 'styled',
          styleKind: targetStyleKind,
          cmd: targetCmd,
          body: slice,
        };
        seq.splice(lo, hi - lo, wrapped);
        return {
          latex: serializeAstToLatex(ast),
          cursor: { path: selection.path, offset: lo + 1 },
          selection: { path: selection.path, start: lo, end: lo + 1 },
        };
      }
    }
  }

  // Sin rango activo: si el cursor ya está dentro de un nodo styled del mismo tipo, actualiza su comando
  if (c.path.length > 0) {
    const lastStep = c.path[c.path.length - 1];
    const parentSeq = getSeqAtPath(ast, c.path.slice(0, -1));
    const parentNode = parentSeq?.[lastStep.nodeIdx];
    if (parentNode && parentNode.kind === 'styled' && parentNode.styleKind === targetStyleKind) {
      if (targetStyleKind === 'size' && targetCmd === '\\normalsize' && parentSeq) {
        const bodyCopy = parentNode.body.length > 0 ? parentNode.body : [{ kind: 'slot' as const }];
        parentSeq.splice(lastStep.nodeIdx, 1, ...bodyCopy);
        return {
          latex: serializeAstToLatex(ast),
          cursor: {
            path: c.path.slice(0, -1),
            offset: lastStep.nodeIdx + Math.min(c.offset, bodyCopy.length),
          },
          selection: null,
        };
      }
      parentNode.cmd = targetCmd;
      return { latex: serializeAstToLatex(ast), cursor: c, selection: null };
    }
  }

  // Inserta un marcador estilizado con hueco editable en la posición del cursor
  if (targetStyleKind === 'size' && targetCmd === '\\normalsize') {
    return { latex, cursor: c, selection: null };
  }
  const seq = getSeqAtPath(ast, c.path);
  if (!seq) return { latex, cursor: c, selection: null };
  const styledNode: MathNode = {
    kind: 'styled',
    styleKind: targetStyleKind,
    cmd: targetCmd,
    body: [{ kind: 'slot' }],
  };
  let insertAt = c.offset;
  if (seq[c.offset]?.kind === 'slot') {
    seq.splice(c.offset, 1, styledNode);
  } else if (c.offset > 0 && seq.length === 1 && seq[0].kind === 'slot') {
    insertAt = 0;
    seq.splice(0, 1, styledNode);
  } else {
    seq.splice(c.offset, 0, styledNode);
  }
  return {
    latex: serializeAstToLatex(ast),
    cursor: { path: [...c.path, { nodeIdx: insertAt, slot: 'body' }], offset: 0 },
    selection: null,
  };
}
