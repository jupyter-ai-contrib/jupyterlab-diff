import { diff as diffText } from '@codemirror/merge';
import type * as nbformat from '@jupyterlab/nbformat';
import { JSONExt, PartialJSONValue } from '@lumino/coreutils';
import { copyJSON } from './json';

/**
 * How a cell differs between the original and the new notebook.
 */
export type CellDiffStatus = 'unchanged' | 'modified' | 'added' | 'removed';

/**
 * The parts of a cell that differ between the two notebooks.
 */
export interface ICellChanges {
  /**
   * Whether the cell type differs.
   */
  cellType: boolean;

  /**
   * Whether the source differs.
   */
  source: boolean;

  /**
   * Whether the outputs differ.
   */
  outputs: boolean;

  /**
   * Whether the metadata differs.
   */
  metadata: boolean;

  /**
   * Whether the attachments differ.
   */
  attachments: boolean;

  /**
   * Whether the execution count differs.
   */
  executionCount: boolean;
}

/**
 * The diff of one cell.
 */
export interface ICellDiff {
  /**
   * How the cell differs.
   */
  status: CellDiffStatus;

  /**
   * The cell in the original notebook, with multi-line strings joined.
   * Undefined for an added cell.
   */
  originalCell?: nbformat.ICell;

  /**
   * The cell in the new notebook, with multi-line strings joined. Undefined
   * for a removed cell.
   */
  newCell?: nbformat.ICell;

  /**
   * The parts of the cell that differ. All false for an added or removed cell.
   */
  changes: ICellChanges;

  /**
   * The top-level keys of the cell metadata that differ.
   */
  changedMetadata: string[];
}

/**
 * The diff of two notebooks.
 */
export interface INotebookDiff {
  /**
   * The cell diffs, in display order.
   */
  cells: ICellDiff[];

  /**
   * The top-level keys of the notebook metadata that differ. Empty if either
   * notebook is missing.
   */
  changedMetadata: string[];
}

/**
 * Get the source of a cell as a string, with `\n` line endings.
 */
export function cellSource(cell: nbformat.IBaseCell): string {
  const source = joinLines(cell.source);
  return typeof source === 'string' ? source.replace(/\r\n?/g, '\n') : '';
}

/**
 * Compute the cell-level diff of two notebooks.
 *
 * @param originalNotebook The original notebook, or null if there is none.
 * @param newNotebook The new notebook, or null if there is none.
 * @throws If a notebook does not have a list of cells, as nbformat 4 requires.
 */
export function diffNotebooks(
  originalNotebook: Partial<nbformat.INotebookContent> | null,
  newNotebook: Partial<nbformat.INotebookContent> | null
): INotebookDiff {
  const originalCells = notebookCells(originalNotebook);
  const newCells = notebookCells(newNotebook);

  const cells = alignCells(originalCells, newCells).map(([i, j]): ICellDiff => {
    const originalCell = i === null ? undefined : originalCells[i];
    const newCell = j === null ? undefined : newCells[j];
    if (!originalCell || !newCell) {
      return {
        status: originalCell ? 'removed' : 'added',
        originalCell,
        newCell,
        changes: { ...NO_CHANGES },
        changedMetadata: []
      };
    }
    const changedMetadata = changedKeys(
      originalCell.metadata,
      newCell.metadata
    );
    const changes = diffCell(originalCell, newCell, changedMetadata.length > 0);
    return {
      status: Object.values(changes).some(changed => changed)
        ? 'modified'
        : 'unchanged',
      originalCell,
      newCell,
      changes,
      changedMetadata
    };
  });

  return {
    cells,
    changedMetadata:
      originalNotebook && newNotebook
        ? changedKeys(originalNotebook.metadata, newNotebook.metadata)
        : []
  };
}

/**
 * Align the cells of two notebooks, as pairs of indices. A null index means
 * that the cell has no counterpart.
 *
 * Cells match by id, then by type and identical or similar source. Among cells
 * with the same source, those with the same outputs match first. Cells keep
 * their order, so a moved cell shows as removed and added.
 */
export function alignCells(
  originalCells: ReadonlyArray<nbformat.ICell>,
  newCells: ReadonlyArray<nbformat.ICell>
): Array<[number | null, number | null]> {
  const tokens = new Map<string, number>();
  const a = toKeys(originalCells, tokens);
  const b = toKeys(newCells, tokens);
  // match[i] is the index of the new cell that matches the original cell i.
  const match = new Int32Array(a.length).fill(-1);

  matchIds(a, b, match);
  // The same cell can have different ids, for example if a tool made new ones.
  forEachGap(a, b, match, (gapA, gapB) => matchUnique(a, b, match, gapA, gapB));
  const isSame = (x: ICellKey, y: ICellKey): boolean => x.token === y.token;
  const isIdentical = (x: ICellKey, y: ICellKey): boolean =>
    isSame(x, y) && outputsText(x) === outputsText(y);
  alignGaps(a, b, match, MAX_PAIRS, isIdentical, (x, y) =>
    isSame(x, y) ? (isIdentical(x, y) ? 1 + SAME_OUTPUTS_SCORE : 1) : 0
  );
  const budget = { lines: MAX_LINE_LOOKUPS, charDiffs: MAX_CHAR_DIFFS };
  alignGaps(
    a,
    b,
    match,
    MAX_FUZZY_PAIRS,
    (x, y) => isSame(x, y) || hasSameLines(x, y),
    (x, y, pairs) => similarity(x, y, budget, pairs <= MAX_CHAR_DIFF_PAIRS)
  );

  const pairs: Array<[number | null, number | null]> = [];
  let j = 0;
  for (let i = 0; i <= a.length; i++) {
    const target = i === a.length ? b.length : match[i];
    if (target === -1) {
      // A removed cell comes before an added cell, as in a text diff.
      pairs.push([i, null]);
      continue;
    }
    while (j < target) {
      pairs.push([null, j++]);
    }
    if (i < a.length) {
      pairs.push([i, j++]);
    }
  }
  return pairs;
}

/**
 * Maximum number of cell pairs to compare to find identical sources.
 */
const MAX_PAIRS = 4000000;

/**
 * Maximum number of cell pairs to compare to find similar sources.
 */
const MAX_FUZZY_PAIRS = 250000;

/**
 * Maximum number of line lookups to find similar sources. The alignment runs
 * on the main thread.
 */
const MAX_LINE_LOOKUPS = 5000000;

/**
 * Maximum number of character diffs for one alignment. They are slow.
 */
const MAX_CHAR_DIFFS = 200;

/**
 * Maximum number of cell pairs between two matches to use character diffs.
 */
const MAX_CHAR_DIFF_PAIRS = 25;

/**
 * Maximum total number of characters in two sources to use a character diff.
 * Longer sources are only compared by line.
 */
const MAX_CHAR_DIFF_LENGTH = 4000;

/**
 * Score added to a pair of cells with the same source if their outputs are
 * also the same. It is small, so that it only breaks ties between alignments
 * with the same number of pairs.
 */
const SAME_OUTPUTS_SCORE = 1e-6;

/**
 * Minimum share of common lines for two cells to be the same cell.
 */
const LINE_THRESHOLD = 0.5;

/**
 * Minimum share of common characters for two cells to be the same cell.
 * Short unrelated sources have many characters in common.
 */
const CHAR_THRESHOLD = 0.7;

/**
 * The changes of a cell that has no counterpart.
 */
const NO_CHANGES: ICellChanges = {
  cellType: false,
  source: false,
  outputs: false,
  metadata: false,
  attachments: false,
  executionCount: false
};

/**
 * The parts of a cell used for the alignment.
 */
interface ICellKey {
  /**
   * The cell id, or null if it is missing or not unique in the notebook.
   */
  id: string | null;

  type: string;

  source: string;

  /**
   * A number shared by all cells with the same type and source.
   */
  token: number;

  /**
   * Whether the other notebook has a cell with the same id.
   */
  hasIdPeer: boolean;

  /**
   * The number of times each line occurs in the source, without blank lines.
   */
  lines?: Map<string, number>;

  lineCount: number;

  cell: nbformat.ICell;

  /**
   * The outputs of the cell as text, for comparison.
   */
  outputs?: string;
}

/**
 * Get the alignment keys of the cells of a notebook.
 *
 * @param tokens The tokens of both notebooks, by type and source.
 */
function toKeys(
  cells: ReadonlyArray<nbformat.ICell>,
  tokens: Map<string, number>
): ICellKey[] {
  const counts = new Map<unknown, number>();
  for (const cell of cells) {
    counts.set(cell.id, (counts.get(cell.id) ?? 0) + 1);
  }
  return cells.map(cell => {
    const type = cell.cell_type;
    const source = cellSource(cell);
    const text = `${type}\n${source}`;
    let token = tokens.get(text);
    if (token === undefined) {
      token = tokens.size;
      tokens.set(text, token);
    }
    const id =
      typeof cell.id === 'string' && cell.id && counts.get(cell.id) === 1
        ? cell.id
        : null;
    return { id, type, source, token, hasIdPeer: false, lineCount: 0, cell };
  });
}

/**
 * Get the outputs of a cell as text.
 */
function outputsText(key: ICellKey): string {
  if (key.outputs === undefined) {
    key.outputs = JSON.stringify(comparableOutputs(key.cell), sortKeys);
  }
  return key.outputs;
}

/**
 * A `JSON.stringify` replacer that sorts the keys of objects, so that the text
 * does not depend on their order.
 */
function sortKeys(key: string, value: unknown): unknown {
  if (!isObject(value)) {
    return value;
  }
  const sorted: { [key: string]: unknown } = {};
  for (const name of Object.keys(value).sort()) {
    sorted[name] = value[name];
  }
  return sorted;
}

/**
 * Get the cells of a notebook.
 */
function notebookCells(
  notebook: Partial<nbformat.INotebookContent> | null
): nbformat.ICell[] {
  if (notebook === null) {
    return [];
  }
  const cells: unknown = notebook.cells;
  if (
    !Array.isArray(cells) ||
    cells.some(cell => cell === null || typeof cell !== 'object')
  ) {
    throw new Error('The notebook is not a valid nbformat 4 notebook.');
  }
  return cells.map(cell => joinCellLines(copyJSON(cell)));
}

/**
 * Match the cells that have the same id.
 */
function matchIds(a: ICellKey[], b: ICellKey[], match: Int32Array): void {
  const indexById = new Map<string, number>();
  b.forEach((key, j) => {
    if (key.id !== null) {
      indexById.set(key.id, j);
    }
  });
  const candidates: Array<[number, number]> = [];
  a.forEach((key, i) => {
    const j = key.id === null ? undefined : indexById.get(key.id);
    if (j !== undefined) {
      // These two cells can only match each other.
      key.hasIdPeer = b[j].hasIdPeer = true;
      candidates.push([i, j]);
    }
  });
  matchInOrder(candidates, match);
}

/**
 * Match the cells whose type and source are unique in both ranges.
 *
 * This is fast, and it keeps the ranges small for the next steps.
 */
function matchUnique(
  a: ICellKey[],
  b: ICellKey[],
  match: Int32Array,
  gapA: number[],
  gapB: number[]
): void {
  const countsA = new Map<number, number>();
  const countsB = new Map<number, number>();
  const indexByToken = new Map<number, number>();
  for (const i of gapA) {
    countsA.set(a[i].token, (countsA.get(a[i].token) ?? 0) + 1);
  }
  for (const j of gapB) {
    countsB.set(b[j].token, (countsB.get(b[j].token) ?? 0) + 1);
    indexByToken.set(b[j].token, j);
  }
  const candidates: Array<[number, number]> = [];
  for (const i of gapA) {
    const token = a[i].token;
    const j = indexByToken.get(token);
    if (
      j !== undefined &&
      countsA.get(token) === 1 &&
      countsB.get(token) === 1
    ) {
      candidates.push([i, j]);
    }
  }
  matchInOrder(candidates, match);
}

/**
 * Match as many candidate pairs as possible while keeping the cell order.
 *
 * @param candidates Pairs of indices, sorted by the first index.
 */
function matchInOrder(
  candidates: Array<[number, number]>,
  match: Int32Array
): void {
  const indices = longestIncreasingSubsequence(candidates.map(([, j]) => j));
  for (const index of indices) {
    match[candidates[index][0]] = candidates[index][1];
  }
}

/**
 * Get the indices of a longest strictly increasing subsequence.
 */
function longestIncreasingSubsequence(values: number[]): number[] {
  // tails[k] is the index of the smallest last value of a subsequence of
  // length k + 1.
  const tails: number[] = [];
  const previous = new Int32Array(values.length);
  values.forEach((value, index) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < value) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    previous[index] = low > 0 ? tails[low - 1] : -1;
    tails[low] = index;
  });
  const indices: number[] = [];
  let index = tails.length > 0 ? tails[tails.length - 1] : -1;
  while (index !== -1) {
    indices.push(index);
    index = previous[index];
  }
  return indices.reverse();
}

/**
 * Call a function for each range of unmatched cells between two matches.
 *
 * The ranges leave out cells whose id is also in the other notebook, because
 * they only match by id.
 */
function forEachGap(
  a: ICellKey[],
  b: ICellKey[],
  match: Int32Array,
  fn: (gapA: number[], gapB: number[]) => void
): void {
  let startA = 0;
  let startB = 0;
  for (let i = 0; i <= a.length; i++) {
    const j = i === a.length ? b.length : match[i];
    if (j === -1) {
      continue;
    }
    const gapA = freeCells(a, startA, i);
    const gapB = freeCells(b, startB, j);
    startA = i + 1;
    startB = j + 1;
    if (gapA.length > 0 && gapB.length > 0) {
      fn(gapA, gapB);
    }
  }
}

/**
 * Match the remaining cells in the ranges between existing matches.
 *
 * @param maxPairs The maximum number of cell pairs to compare.
 * @param isSame Whether two cells at the ends of a range match without a score.
 * @param score The score of a pair, from 0 to 1. It also receives the number
 * of pairs in the range, to skip slow comparisons in a large range.
 */
function alignGaps(
  a: ICellKey[],
  b: ICellKey[],
  match: Int32Array,
  maxPairs: number,
  isSame: (x: ICellKey, y: ICellKey) => boolean,
  score: (x: ICellKey, y: ICellKey, pairs: number) => number
): void {
  forEachGap(a, b, match, (gapA, gapB) => {
    // Cells that are the same at either end need no alignment.
    let start = 0;
    let endA = gapA.length;
    let endB = gapB.length;
    while (
      start < endA &&
      start < endB &&
      isSame(a[gapA[start]], b[gapB[start]])
    ) {
      match[gapA[start]] = gapB[start];
      start++;
    }
    while (
      endA > start &&
      endB > start &&
      isSame(a[gapA[endA - 1]], b[gapB[endB - 1]])
    ) {
      match[gapA[--endA]] = gapB[--endB];
    }
    gapA = gapA.slice(start, endA);
    gapB = gapB.slice(start, endB);

    const pairs = gapA.length * gapB.length;
    if (pairs > 0 && pairs <= maxPairs) {
      maxPairs -= pairs;
      alignGap(gapA, gapB, match, (x, y) => score(a[x], b[y], pairs));
    }
  });
}

/**
 * Get the indices of the cells in a range that can match by source.
 */
function freeCells(keys: ICellKey[], start: number, end: number): number[] {
  const indices: number[] = [];
  for (let k = start; k < end; k++) {
    if (!keys[k].hasIdPeer) {
      indices.push(k);
    }
  }
  return indices;
}

/**
 * Find the order-preserving alignment with the highest total score.
 */
function alignGap(
  gapA: number[],
  gapB: number[],
  match: Int32Array,
  score: (i: number, j: number) => number
): void {
  const n = gapA.length;
  const m = gapB.length;
  const width = m + 1;
  const scores = new Float64Array(n * m);
  // best[i * width + j] is the best total score for the cells from i and j.
  const best = new Float64Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const s = (scores[i * m + j] = score(gapA[i], gapB[j]));
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j],
        best[i * width + j + 1],
        s > 0 ? s + best[(i + 1) * width + j + 1] : 0
      );
    }
  }

  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    const s = scores[i * m + j];
    const value = best[i * width + j];
    if (s > 0 && value === s + best[(i + 1) * width + j + 1]) {
      match[gapA[i++]] = gapB[j++];
    } else if (value === best[(i + 1) * width + j]) {
      i++;
    } else {
      j++;
    }
  }
}

/**
 * Similarity of the sources of two cells, from 0 (no match) to 1.
 *
 * @param budget The amount of work left for the alignment.
 * @param useCharDiff Whether to allow a character diff of the sources.
 */
function similarity(
  a: ICellKey,
  b: ICellKey,
  budget: { lines: number; charDiffs: number },
  useCharDiff: boolean
): number {
  if (a.type !== b.type) {
    return 0;
  }
  const linesA = lineCounts(a);
  const linesB = lineCounts(b);
  if (a.lineCount === 0 || b.lineCount === 0) {
    return 0;
  }
  const lineCount = a.lineCount + b.lineCount;
  // The two sources cannot share more lines than the shorter one has.
  const canMatchByLine =
    2 * Math.min(a.lineCount, b.lineCount) >= LINE_THRESHOLD * lineCount;
  if (canMatchByLine && budget.lines > 0) {
    const [few, many] =
      linesA.size <= linesB.size ? [linesA, linesB] : [linesB, linesA];
    budget.lines -= few.size;
    let common = 0;
    for (const [line, count] of few) {
      common += Math.min(count, many.get(line) ?? 0);
    }
    const lineRatio = (2 * common) / lineCount;
    if (lineRatio >= LINE_THRESHOLD) {
      return lineRatio;
    }
  }

  // A short source can change on every line and still be the same cell.
  const total = a.source.length + b.source.length;
  const shortest = Math.min(a.source.length, b.source.length);
  if (
    !useCharDiff ||
    budget.charDiffs <= 0 ||
    total > MAX_CHAR_DIFF_LENGTH ||
    2 * shortest < CHAR_THRESHOLD * total
  ) {
    return 0;
  }
  budget.charDiffs--;
  let changed = 0;
  for (const change of diffText(a.source, b.source, { scanLimit: 500 })) {
    changed += change.toA - change.fromA + (change.toB - change.fromB);
  }
  const charRatio = 1 - changed / total;
  return charRatio >= CHAR_THRESHOLD ? charRatio : 0;
}

/**
 * Whether two cells have the same type and the same lines, ignoring
 * indentation, blank lines and line order.
 */
function hasSameLines(a: ICellKey, b: ICellKey): boolean {
  if (a.type !== b.type) {
    return false;
  }
  const linesA = lineCounts(a);
  const linesB = lineCounts(b);
  if (
    a.lineCount === 0 ||
    a.lineCount !== b.lineCount ||
    linesA.size !== linesB.size
  ) {
    return false;
  }
  for (const [line, count] of linesA) {
    if (linesB.get(line) !== count) {
      return false;
    }
  }
  return true;
}

/**
 * Count the lines of a source, ignoring indentation and blank lines.
 */
function lineCounts(key: ICellKey): Map<string, number> {
  if (!key.lines) {
    key.lines = new Map<string, number>();
    for (const rawLine of key.source.split('\n')) {
      const line = rawLine.trim();
      if (line) {
        key.lines.set(line, (key.lines.get(line) ?? 0) + 1);
        key.lineCount++;
      }
    }
  }
  return key.lines;
}

/**
 * Find the parts that differ between two matched cells.
 *
 * @param metadata Whether the metadata differs.
 */
function diffCell(
  originalCell: nbformat.ICell,
  newCell: nbformat.ICell,
  metadata: boolean
): ICellChanges {
  return {
    cellType: originalCell.cell_type !== newCell.cell_type,
    source: cellSource(originalCell) !== cellSource(newCell),
    outputs: !deepEqual(
      comparableOutputs(originalCell),
      comparableOutputs(newCell)
    ),
    metadata,
    attachments: !deepEqual(originalCell.attachments, newCell.attachments),
    executionCount:
      (originalCell.execution_count ?? null) !==
      (newCell.execution_count ?? null)
  };
}

/**
 * Get the outputs of a cell without their execution count, so that a rerun
 * with the same result does not show as an output change.
 */
function comparableOutputs(cell: nbformat.ICell): unknown[] {
  const outputs = Array.isArray(cell.outputs) ? cell.outputs : [];
  return outputs.map(output =>
    isObject(output) && 'execution_count' in output
      ? { ...output, execution_count: null }
      : output
  );
}

/**
 * Get the top-level keys that differ between two metadata objects.
 */
function changedKeys(a: unknown, b: unknown): string[] {
  const first = isObject(a) ? a : {};
  const second = isObject(b) ? b : {};
  const keys = new Set([...Object.keys(first), ...Object.keys(second)]);
  // A missing key is not the same as a key with a null value.
  return [...keys].filter(
    key => key in first !== key in second || !deepEqual(first[key], second[key])
  );
}

/**
 * Get a copy of a cell with its multi-line strings joined.
 *
 * A notebook file can store a multi-line string as a list of lines, which the
 * JupyterLab renderers do not accept.
 */
function joinCellLines(cell: nbformat.ICell): nbformat.ICell {
  const joined: nbformat.ICell = {
    ...cell,
    source: cellSource(cell),
    metadata: isObject(cell.metadata) ? { ...cell.metadata } : {}
  };
  // The server adds this key. It is not in the notebook file.
  delete joined.metadata.trusted;
  if ('outputs' in cell) {
    const outputs: unknown = cell.outputs;
    joined.outputs = Array.isArray(outputs)
      ? outputs.filter(isObject).map(joinOutputLines)
      : [];
  }
  if (isObject(cell.attachments)) {
    const attachments: { [name: string]: unknown } = { ...cell.attachments };
    for (const name of Object.keys(attachments)) {
      attachments[name] = joinBundleLines(attachments[name]);
    }
    joined.attachments = attachments as nbformat.IAttachments;
  }
  return joined;
}

/**
 * Get a copy of an output with all the fields its type requires. The
 * JupyterLab renderers throw an error if one is missing.
 */
function joinOutputLines(output: { [key: string]: unknown }): nbformat.IOutput {
  const joined = { ...output };
  switch (joined.output_type) {
    case 'stream':
      // The output area cannot show a stream with an empty name.
      joined.name =
        typeof joined.name === 'string' && joined.name ? joined.name : 'stdout';
      joined.text = toText(joinLines(joined.text));
      break;
    case 'error':
      joined.ename = toText(joined.ename);
      joined.evalue = toText(joined.evalue);
      joined.traceback = Array.isArray(joined.traceback)
        ? joined.traceback.filter(line => typeof line === 'string')
        : [];
      break;
    case 'display_data':
    case 'execute_result':
    case 'update_display_data':
      joined.data = isObject(joined.data) ? joinBundleLines(joined.data) : {};
      joined.metadata = isObject(joined.metadata) ? joined.metadata : {};
      break;
    default:
      break;
  }
  return joined as nbformat.IOutput;
}

/**
 * Get a value as text, or an empty string if it is not a string.
 */
function toText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Get a copy of a MIME bundle with its multi-line strings joined.
 */
function joinBundleLines(bundle: unknown): unknown {
  if (!isObject(bundle)) {
    return bundle;
  }
  const joined = { ...bundle };
  for (const mimeType of Object.keys(joined)) {
    // The value of a JSON MIME type can be a list.
    if (!/[/+]json$/.test(mimeType)) {
      joined[mimeType] = joinLines(joined[mimeType]);
    }
  }
  return joined;
}

/**
 * Whether a value is a JSON object.
 */
function isObject(value: unknown): value is { [key: string]: unknown } {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Join a list of lines into one string. Other values are returned unchanged.
 */
function joinLines<T>(value: T): T | string {
  return Array.isArray(value) && value.every(line => typeof line === 'string')
    ? value.join('')
    : value;
}

/**
 * Whether two JSON values are equal. A missing value equals null.
 */
function deepEqual(a: unknown, b: unknown): boolean {
  return JSONExt.deepEqual(
    (a ?? null) as PartialJSONValue,
    (b ?? null) as PartialJSONValue
  );
}
