import { expect, IJupyterLabPageFixture, test } from '@jupyterlab/galata';

/**
 * The command to open the diff of two files.
 */
const FILE_DIFF_COMMAND = 'jupyterlab-diff:file-diff';

/**
 * Create a Python text of numbered lines, with a variable end on some lines.
 */
function lines(count: number, changed: number[], end: string): string {
  return Array.from(
    { length: count },
    (value, index) =>
      `def f_${index}(): return ${index}${changed.includes(index) ? end : ''}`
  ).join('\n');
}

const ORIGINAL = lines(10, [7], '');
const NEW = lines(10, [7], ' + 1');

/**
 * Open the diff of two files. The page keeps the widget in `window.fileDiff`.
 */
async function openFileDiff(
  page: IJupyterLabPageFixture,
  args: {
    originalSource?: string;
    newSource?: string;
    originalPath?: string;
    newPath?: string;
    diffLayout?: string;
    hideUnchanged?: boolean;
  } = {}
) {
  await page.evaluate(
    async ({ command, args }) => {
      const widget = await window.jupyterapp.commands.execute(command, args);
      (window as any).fileDiff = widget.content;
    },
    {
      command: FILE_DIFF_COMMAND,
      args: {
        originalSource: ORIGINAL,
        newSource: NEW,
        newPath: 'example.py',
        ...args
      }
    }
  );
  await page.locator('.jp-FileDiff').waitFor();
}

test.describe('File Diff', () => {
  test('should show the two versions side by side', async ({ page }) => {
    await openFileDiff(page);

    const diff = page.locator('.jp-FileDiff');
    await expect(diff.locator('.cm-mergeView')).toHaveCount(1);
    for (const side of ['.cm-merge-a', '.cm-merge-b']) {
      const editor = diff.locator(`.cm-editor${side}`);
      await expect(editor.locator('.cm-lineNumbers')).toContainText('10');
      // The language of the path highlights the keywords.
      await expect(
        editor.locator('.cm-line span', { hasText: /^def$/ }).first()
      ).toBeVisible();
    }
    await expect(diff.locator('.cm-merge-a .cm-changedLine')).toHaveText(
      'def f_7(): return 7'
    );
    await expect(diff.locator('.cm-merge-b .cm-changedLine')).toHaveText(
      'def f_7(): return 7 + 1'
    );
    const tab = page.getByRole('tab', { name: 'Diff: example.py' });
    await expect(tab).toHaveCount(1);
    await expect(
      tab.locator('[data-icon="jupyterlab-diff:diff"]')
    ).toBeVisible();
  });

  test('should not change the texts', async ({ page }) => {
    await openFileDiff(page);

    const content = page.locator('.jp-FileDiff .cm-merge-b .cm-content');
    const text = await content.innerText();
    await content.locator('.cm-line').first().click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');

    expect(await content.innerText()).toBe(text);
  });

  test('should fold the unchanged lines on both sides', async ({ page }) => {
    await openFileDiff(page, { hideUnchanged: true });

    const folded = page.locator('.jp-FileDiff .cm-collapsedLines');
    await expect(folded).toHaveText(['4 unchanged lines', '4 unchanged lines']);
    await expect(page.locator('.jp-DiffToolbar-hideUnchanged')).toHaveText(
      'Hide unchanged lines'
    );
    await expect(
      page.locator('.jp-DiffToolbar-hideUnchanged input')
    ).toBeChecked();

    await folded.first().click();
    await expect(folded).toHaveCount(0);
    await expect(page.locator('.jp-FileDiff .cm-merge-a')).toContainText(
      'def f_0(): return 0'
    );
    await expect(page.locator('.jp-FileDiff .cm-merge-b')).toContainText(
      'def f_0(): return 0'
    );
  });

  test('should find the separate changes of a long text', async ({ page }) => {
    // With the default limits of the merge view, these changes are one chunk.
    const changed = Array.from(
      { length: 30 },
      (value, index) => 33 + 67 * index
    );
    await openFileDiff(page, {
      originalSource: lines(2000, changed, ''),
      newSource: lines(2000, changed, ' + 1'),
      hideUnchanged: true
    });

    const folded = page.locator('.jp-FileDiff .cm-merge-b .cm-collapsedLines');
    await expect(folded.nth(2)).toBeVisible();
    await expect(folded.nth(1)).toHaveText('60 unchanged lines');
  });

  test('should switch to the unified layout and keep the top line', async ({
    page
  }) => {
    // As with some fonts, the highlighted text is taller than the plain text
    // that the editor measures: the lines move when the highlight shows.
    await page.addStyleTag({
      content: '.jp-FileDiff .cm-line span { font-size: 14px; }'
    });
    await openFileDiff(page, {
      originalSource: lines(200, [20, 100, 180], ''),
      newSource: lines(200, [20, 100, 180], ' + 1')
    });
    const diff = page.locator('.jp-FileDiff');
    // The highlighted line of the new version at the top of the view. A scroll
    // to a line can leave a part of a pixel of the line before it in view.
    const topLine = () =>
      diff.evaluate(node => {
        const view = node.getBoundingClientRect();
        const line = [
          ...node.querySelectorAll('.cm-merge-b .cm-content > .cm-line')
        ].find(line => {
          const { top, bottom } = line.getBoundingClientRect();
          return (top + bottom) / 2 > view.top;
        });
        return line?.querySelector('span') ? line.textContent : null;
      });
    await diff.evaluate(node => {
      node.scrollTop = 3000;
    });
    // The lines move when their highlight shows, a moment after the scroll.
    let top: string | null = null;
    await expect
      .poll(async () => {
        const previous = top;
        top = await topLine();
        return top !== null && top === previous;
      })
      .toBe(true);
    expect(top).toMatch(/^def f_1\d\d\(\)/);

    const select = page.locator('.jp-DiffToolbar-layout select');
    await expect(select).toHaveValue('split');
    await select.selectOption('unified');

    await expect(diff.locator('.cm-mergeView')).toHaveCount(0);
    await expect(diff.locator('.jp-SourceDiff')).not.toHaveClass(
      /jp-mod-split/
    );
    await expect(diff.locator('.cm-content')).toHaveAttribute(
      'aria-label',
      'Unified diff'
    );
    const deleted = diff.locator('.cm-deletedChunk');
    await expect(deleted.first()).toBeAttached();
    await expect(
      deleted.locator('span', { hasText: /^def$/ }).first()
    ).toBeAttached();
    await expect.poll(topLine).toBe(top);
    await expect(select).toHaveValue('unified');

    await select.selectOption('split');
    await expect(diff.locator('.cm-mergeView')).toHaveCount(1);
    await expect.poll(topLine).toBe(top);

    // The view does not move when the layout changes again.
    await select.selectOption('unified');
    await expect(diff.locator('.cm-mergeView')).toHaveCount(0);
    await expect.poll(topLine).toBe(top);
    await select.selectOption('split');
    await expect(diff.locator('.cm-mergeView')).toHaveCount(1);
    await expect.poll(topLine).toBe(top);
  });

  test('should show the text of two notebook files', async ({
    page,
    tmpPath
  }) => {
    const paths = [`${tmpPath}/original.ipynb`, `${tmpPath}/new.ipynb`];
    for (const [index, path] of paths.entries()) {
      await page.contents.uploadContent(
        JSON.stringify(
          {
            cells: [],
            metadata: { version: index },
            nbformat: 4,
            nbformat_minor: 5
          },
          null,
          1
        ),
        'text',
        path
      );
    }
    await openFileDiff(page, {
      originalSource: undefined,
      newSource: undefined,
      originalPath: paths[0],
      newPath: paths[1]
    });

    const diff = page.locator('.jp-FileDiff');
    await expect(diff.locator('.cm-merge-a .cm-changedLine')).toHaveText(
      '"version": 0'
    );
    await expect(diff.locator('.cm-merge-b .cm-changedLine')).toHaveText(
      '"version": 1'
    );
  });

  test('should update the toolbar when the widget changes', async ({
    page
  }) => {
    await openFileDiff(page);
    const select = page.locator('.jp-DiffToolbar-layout select');
    const checkbox = page.getByLabel('Hide unchanged lines');
    await expect(select).toHaveValue('split');
    await expect(checkbox).not.toBeChecked();

    const changes = await page.evaluate(() => {
      const widget = (window as any).fileDiff;
      let count = 0;
      widget.stateChanged.connect(() => count++);
      widget.diffLayout = 'unified';
      widget.hideUnchanged = true;
      return count;
    });

    expect(changes).toBe(2);
    await expect(select).toHaveValue('unified');
    await expect(checkbox).toBeChecked();
  });

  test('should tell that the texts are the same', async ({ page }) => {
    await openFileDiff(page, { newSource: ORIGINAL });

    await expect(page.locator('.jp-FileDiff-info')).toHaveText('No changes');
    await expect(page.locator('.jp-FileDiff .cm-mergeView')).toHaveCount(1);
  });

  test('should not show the diff of large texts', async ({ page }) => {
    await openFileDiff(page, {
      originalSource: 'a'.repeat(250001),
      newSource: 'b'.repeat(250000)
    });

    await expect(page.locator('.jp-FileDiff-info')).toHaveText(
      'The file is too large to show a diff'
    );
    await expect(page.locator('.jp-FileDiff .cm-editor')).toHaveCount(0);
  });

  test('should keep the focus when the language loads', async ({ page }) => {
    // The language of the file loads after the user clicks in the diff.
    await page.route(/\.js(\?|$)/, async route => {
      await new Promise(resolve => setTimeout(resolve, 1000));
      await route.continue();
    });
    await openFileDiff(page, { newPath: 'example.rs', diffLayout: 'unified' });

    const content = page.locator('.jp-FileDiff .cm-content');
    await content.click();
    await expect(
      content.locator('.cm-deletedChunk span', { hasText: /^return$/ })
    ).toBeAttached();
    await expect(content).toBeFocused();
  });

  test('should scroll with the keyboard', async ({ page }) => {
    // The changes are close together: no line folds.
    const changed = Array.from({ length: 50 }, (value, index) => index * 4);
    await openFileDiff(page, {
      originalSource: lines(200, changed, ''),
      newSource: lines(200, changed, ' + 1')
    });
    const diff = page.locator('.jp-FileDiff');
    const scrollTop = () => diff.evaluate(node => node.scrollTop);
    await expect(diff).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(scrollTop).toBeGreaterThan(0);
    await expect(diff).toHaveCSS('outline-style', 'solid');

    // A change with the pointer gives the focus back to the diff.
    await diff.evaluate(node => {
      node.scrollTop = 0;
    });
    await page.locator('.jp-DiffToolbar-hideUnchanged span').click();
    await expect(diff).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(scrollTop).toBeGreaterThan(0);
  });
});
