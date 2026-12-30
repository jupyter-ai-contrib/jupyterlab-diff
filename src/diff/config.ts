import type { DiffConfig } from '@codemirror/merge';

/**
 * The layout of a diff: two versions side by side, or a single column.
 */
export type DiffLayout = 'split' | 'unified';

/**
 * The configuration of the source diffs. With the default scan limit of
 * @codemirror/merge, a long text with many edits becomes one large chunk.
 */
export const DIFF_CONFIG: DiffConfig = { scanLimit: 10000, timeout: 1000 };

/**
 * The maximum total number of characters in two sources to show their diff.
 * Diffs of larger sources make the page slow.
 */
export const MAX_SOURCE_DIFF_LENGTH = 500000;
