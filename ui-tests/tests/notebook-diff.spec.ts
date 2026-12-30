import { expect, IJupyterLabPageFixture, test } from '@jupyterlab/galata';

/**
 * The command to open the diff of two notebooks.
 */
const NOTEBOOK_DIFF_COMMAND = 'jupyterlab-diff:notebook-diff';

/**
 * Create the content of a notebook from the id, type and source of its cells.
 * A cell with an empty id has no id.
 */
function notebook(cells: [string, string, string][]) {
  return {
    cells: cells.map(([id, cell_type, source]) => ({
      ...(id ? { id } : {}),
      cell_type,
      source,
      metadata: {},
      ...(cell_type === 'code' ? { execution_count: null, outputs: [] } : {})
    })),
    metadata: {},
    nbformat: 4,
    nbformat_minor: 5
  };
}

const ORIGINAL_NOTEBOOK = notebook([
  ['title', 'markdown', '# Title'],
  ['value', 'code', 'x = 1'],
  ['scratch', 'code', 'x + 1']
]);

const NEW_NOTEBOOK = notebook([
  ['title', 'markdown', '# Title'],
  ['value', 'code', 'x = 2'],
  ['result', 'code', 'print(x)']
]);

/**
 * Create a notebook with 120 cells, where two cells have a variable end.
 */
function longNotebook(changed: string) {
  return notebook(
    Array.from({ length: 120 }, (value, index): [string, string, string] =>
      index % 5 === 0
        ? [`cell-${index}`, 'markdown', `## Section ${index}\n\n- a\n- b`]
        : [
            `cell-${index}`,
            'code',
            `x = ${index}${[41, 81].includes(index) ? changed : ''}`
          ]
    )
  );
}

/**
 * Create the content of a Python notebook, for the syntax highlight.
 */
function pythonNotebook(cells: [string, string, string][]) {
  return {
    ...notebook(cells),
    metadata: {
      language_info: { name: 'python', codemirror_mode: 'ipython' }
    }
  };
}

/**
 * Open the diff of two notebooks. The page keeps the widget in
 * `window.notebookDiff`.
 */
async function openNotebookDiff(
  page: IJupyterLabPageFixture,
  args: {
    originalNotebook?: ReturnType<typeof notebook>;
    newNotebook?: ReturnType<typeof notebook>;
    originalPath?: string;
    newPath?: string;
    hideUnchanged?: boolean;
    diffLayout?: string;
  } = {}
) {
  await page.evaluate(
    async ({ command, args }) => {
      const widget = await window.jupyterapp.commands.execute(command, args);
      (window as any).notebookDiff = widget.content;
    },
    {
      command: NOTEBOOK_DIFF_COMMAND,
      args: {
        originalNotebook: ORIGINAL_NOTEBOOK,
        newNotebook: NEW_NOTEBOOK,
        ...args
      }
    }
  );
  await page.locator('.jp-NotebookDiff').waitFor();
}

test.describe('Notebook Diff Extension', () => {
  test('should show only the source diff of a changed Markdown cell', async ({
    page
  }) => {
    // The Markdown cell is not the first cell, which is the active cell.
    await openNotebookDiff(page, {
      originalNotebook: notebook([
        ['value', 'code', 'x = 1'],
        ['note', 'markdown', 'A note\n\nold']
      ]),
      newNotebook: notebook([
        ['value', 'code', 'x = 1'],
        ['note', 'markdown', 'A note\n\nnew']
      ])
    });

    const input = page.locator(
      '.jp-MarkdownCell.jp-mod-modified .jp-InputArea'
    );
    await expect(input.locator('> .jp-SourceDiff')).toBeVisible();
    await expect(
      input.locator('> .jp-InputArea-editor:not(.jp-SourceDiff)')
    ).toBeHidden();
  });

  test('should show the status of each cell', async ({ page }) => {
    await openNotebookDiff(page, { diffLayout: 'unified' });

    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(4);
    await expect(cells.nth(0)).toHaveClass(/jp-mod-unchanged/);
    await expect(cells.nth(1)).toHaveClass(/jp-mod-modified/);
    await expect(cells.nth(2)).toHaveClass(/jp-mod-removed/);
    await expect(cells.nth(3)).toHaveClass(/jp-mod-added/);

    const modified = cells.nth(1);
    await expect(
      modified.locator('.jp-SourceDiff .cm-content')
    ).toHaveAttribute('aria-label', 'Unified diff');
    await expect(modified.locator('.cm-deletedChunk')).toContainText('x = 1');
    await expect(modified.locator('.cm-changedLine')).toContainText('x = 2');
  });

  test('should match the cells without an id by their source', async ({
    page
  }) => {
    const load = "import pandas as pd\n\ndf = pd.read_csv('data.csv')";
    const mail = "for name in names:\n    send(name, subject='Hello')";
    await openNotebookDiff(page, {
      originalNotebook: notebook([
        ['', 'code', load],
        ['', 'code', 'def area(radius):\n    return 3.14 * radius ** 2'],
        ['', 'code', mail]
      ]),
      newNotebook: notebook([
        ['', 'code', load],
        ['', 'code', 'x = 1\nprint(x)'],
        ['', 'code', mail.replace('Hello', 'Welcome')]
      ])
    });

    // Two sources that are not similar are not the same cell.
    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(4);
    await expect(cells.nth(0)).toHaveClass(/jp-mod-unchanged/);
    await expect(cells.nth(1)).toHaveClass(/jp-mod-removed/);
    await expect(cells.nth(2)).toHaveClass(/jp-mod-added/);
    await expect(cells.nth(3)).toHaveClass(/jp-mod-modified/);
  });

  test('should show a moved cell as removed and added', async ({ page }) => {
    const [a, b, c]: [string, string, string][] = [
      ['a', 'code', 'a = 1'],
      ['b', 'code', 'b = 2'],
      ['c', 'code', 'c = 3']
    ];
    await openNotebookDiff(page, {
      originalNotebook: notebook([a, b, c]),
      newNotebook: notebook([c, a, b])
    });

    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(4);
    await expect(cells.nth(0)).toHaveClass(/jp-mod-added/);
    await expect(cells.nth(1)).toHaveClass(/jp-mod-unchanged/);
    await expect(cells.nth(2)).toHaveClass(/jp-mod-unchanged/);
    await expect(cells.nth(3)).toHaveClass(/jp-mod-removed/);
    await expect(cells.nth(3)).toContainText('c = 3');
  });

  test('should match the cells with the same source by their outputs', async ({
    page
  }) => {
    const withOutputs = (texts: string[], reversed = false) => {
      const content = notebook(texts.map(() => ['', 'code', 'show()']));
      content.cells.forEach((cell, index) => {
        const output = Object.entries({
          output_type: 'stream',
          name: 'stdout',
          text: texts[index]
        });
        Object.assign(cell, {
          outputs: [Object.fromEntries(reversed ? output.reverse() : output)]
        });
      });
      return content;
    };
    // The order of the keys of an output does not count.
    await openNotebookDiff(page, {
      originalNotebook: withOutputs(['first', 'second']),
      newNotebook: withOutputs(['second'], true)
    });

    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(2);
    await expect(cells.nth(0)).toHaveClass(/jp-mod-removed/);
    await expect(cells.nth(0).locator('.jp-OutputArea')).toHaveText('first');
    await expect(cells.nth(1)).toHaveClass(/jp-mod-unchanged/);
  });

  test('should compare the content of the cells, not its form', async ({
    page
  }) => {
    const content = (
      source: string | string[],
      text: string | string[],
      image: string | string[],
      changedImage: string
    ) => {
      const result = notebook([
        ['lines', 'code', ''],
        ['ends', 'code', ''],
        ['image', 'markdown', '![a](attachment:a.png)'],
        ['changed', 'markdown', '![b](attachment:b.png)']
      ]);
      Object.assign(result.cells[0], {
        source,
        outputs: [{ output_type: 'stream', name: 'stdout', text }]
      });
      Object.assign(result.cells[2], {
        attachments: { 'a.png': { 'image/png': image } }
      });
      Object.assign(result.cells[3], {
        attachments: { 'b.png': { 'image/png': changedImage } }
      });
      return result;
    };
    const originalNotebook = content(
      ['x = 1\n', 'x'],
      ['1\n', '2\n'],
      ['iVBOR\n', 'w0KGgo='],
      'iVBORw0KGgo='
    );
    originalNotebook.cells[1].source = 'a = 1\r\nb = 2\r\n';
    const newNotebook = content('x = 1\nx', '1\n2\n', 'iVBOR\nw0KGgo=', 'AAAA');
    newNotebook.cells[1].source = 'a = 1\nb = 2\n';
    await openNotebookDiff(page, { originalNotebook, newNotebook });

    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(4);
    for (const index of [0, 1, 2]) {
      await expect(cells.nth(index)).toHaveClass(/jp-mod-unchanged/);
    }
    await expect(cells.nth(3).locator('.jp-NotebookDiff-badge')).toHaveText([
      'Attachments changed'
    ]);
  });

  test('should tell a missing metadata key from a null value', async ({
    page
  }) => {
    const withMetadata = (metadata: object) => {
      const content = notebook([['a', 'code', 'x = 1']]);
      Object.assign(content, { metadata });
      Object.assign(content.cells[0], { metadata });
      return content;
    };
    await openNotebookDiff(page, {
      originalNotebook: withMetadata({}),
      newNotebook: withMetadata({ note: null })
    });

    await expect(page.locator('.jp-NotebookDiff-badge')).toHaveText([
      'Metadata changed: note'
    ]);
    await expect(page.locator('.jp-NotebookDiff-info')).toHaveText(
      'Notebook metadata changed: note'
    );
  });

  test('should refuse a notebook that is not valid', async ({ page }) => {
    const worksheets = { worksheets: [], metadata: {}, nbformat: 3 } as any;

    await expect(
      openNotebookDiff(page, { originalNotebook: worksheets })
    ).rejects.toThrow('The notebook is not a valid nbformat 4 notebook.');
  });

  test('should hide the unchanged cells', async ({ page }) => {
    await openNotebookDiff(page, { hideUnchanged: true });

    await expect(
      page.locator('.jp-NotebookDiff-cell.jp-mod-modified')
    ).toBeVisible();
    await expect(
      page.locator('.jp-NotebookDiff-cell.jp-mod-unchanged')
    ).toHaveCount(0);
    const hidden = page.locator('.jp-NotebookDiff-hiddenCells');
    await expect(hidden).toHaveAttribute(
      'data-diff-hidden',
      '1 unchanged cell'
    );
    await expect(hidden).toHaveAttribute('aria-label', '1 unchanged cell');
  });

  test('should fold the unchanged lines of a changed cell', async ({
    page
  }) => {
    const long = (value: number) =>
      notebook([
        [
          'long',
          'code',
          Array.from({ length: 40 }, (item, index) =>
            index === 20 ? `value = ${value}` : `line_${index} = ${index}`
          ).join('\n')
        ]
      ]);
    await openNotebookDiff(page, {
      originalNotebook: long(1),
      newNotebook: long(2),
      hideUnchanged: true,
      diffLayout: 'unified'
    });
    const cell = page.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    const content = cell.locator('.jp-SourceDiff .cm-content');
    const folded = cell.locator('.cm-collapsedLines');
    await expect(folded).toHaveText([
      '17 unchanged lines',
      '16 unchanged lines'
    ]);
    await expect(content).not.toContainText('line_0 = 0');

    await folded.first().click();
    await expect(folded).toHaveCount(1);
    await expect(content).toContainText('line_0 = 0');

    await page.locator('.jp-DiffToolbar-hideUnchanged input').uncheck();
    // The editor renders only the lines near the view.
    await expect(content).toContainText('line_25 = 25');
    await expect(folded).toHaveCount(0);
  });

  test('should not change the notebook', async ({ page }) => {
    await openNotebookDiff(page);

    const editor = page.locator(
      '.jp-NotebookDiff-cell.jp-mod-added .cm-content'
    );
    await editor.click();
    await page.keyboard.type('abc');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Backspace');

    await expect(editor).toHaveText('print(x)');

    // A drag of the prompt does not move the cell.
    const prompt = page.locator(
      '.jp-NotebookDiff-cell.jp-mod-added .jp-InputPrompt'
    );
    const box = (await prompt.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 100, { steps: 5 });
    await expect(page.locator('.jp-dragImage')).toHaveCount(0);
    await page.mouse.up();
  });

  test('should show the changes of a collapsed cell', async ({ page }) => {
    const newNotebook = notebook([
      ['title', 'markdown', '# Title'],
      ['value', 'code', 'x = 2']
    ]);
    newNotebook.cells[0].metadata = { 'jp-MarkdownHeadingCollapsed': true };
    newNotebook.cells[1].metadata = { jupyter: { source_hidden: true } };
    await openNotebookDiff(page, { newNotebook, diffLayout: 'unified' });

    await expect(
      page.locator('.jp-NotebookDiff-cell.jp-mod-modified .cm-changedLine')
    ).toBeVisible();
  });

  test('should show a message for notebooks without cells', async ({
    page
  }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await openNotebookDiff(page, {
      originalNotebook: notebook([]),
      newNotebook: notebook([])
    });

    await expect(page.locator('.jp-NotebookDiff-info')).not.toBeEmpty();
    await expect(page.locator('.jp-NotebookDiff-cell')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('should keep the color of an added cell that has the focus', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: notebook([]),
      newNotebook: notebook([['value', 'code', 'x = 2']])
    });

    const cell = page.locator('.jp-NotebookDiff-cell').first();
    await cell.locator('.cm-content').click();
    const inserted = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = 'var(--jp-diff-inserted-color)';
      document.querySelector('.jp-NotebookDiff')!.appendChild(probe);
      const color = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return color;
    });
    expect(inserted).not.toBe('rgba(0, 0, 0, 0)');

    await expect(cell).toHaveClass(/jp-mod-active/);
    await expect(cell).toHaveCSS('background-color', inserted);
    await expect(page.locator('.jp-NotebookDiff .jp-Notebook')).not.toHaveClass(
      /jp-mod-(commandMode|editMode)/
    );
  });

  test('should not trust the outputs', async ({ page }) => {
    const withOutput = (source: string) => {
      const content = notebook([['value', 'code', source]]);
      Object.assign(content.cells[0], {
        outputs: [
          {
            output_type: 'display_data',
            data: {
              'text/html': `<img alt="${source}" src="x" onerror="window.diffRan = true">`
            },
            metadata: {}
          }
        ],
        metadata: { trusted: true }
      });
      return content;
    };
    await openNotebookDiff(page, {
      originalNotebook: withOutput('x = 1'),
      newNotebook: withOutput('x = 2')
    });

    const images = page.locator('.jp-NotebookDiff .jp-RenderedHTMLCommon img');
    await expect(images).toHaveCount(2);
    for (const image of await images.all()) {
      expect(await image.getAttribute('onerror')).toBeNull();
    }
    // The handler of a trusted image runs when the load fails.
    await expect
      .poll(() =>
        images.evaluateAll(nodes =>
          nodes.every(node => (node as HTMLImageElement).complete)
        )
      )
      .toBe(true);
    expect(await page.evaluate(() => (window as any).diffRan)).toBeUndefined();
  });

  test('should scroll with the keyboard', async ({ page }) => {
    const cells = Array.from(
      { length: 80 },
      (value, index): [string, string, string] => [
        `cell-${index}`,
        'code',
        `x = ${index}`
      ]
    );
    await openNotebookDiff(page, {
      originalNotebook: notebook(cells.slice(1)),
      newNotebook: notebook(cells)
    });

    const scroller = page.locator('.jp-NotebookDiff .jp-WindowedPanel-outer');
    await expect(scroller.locator(':focus')).toHaveCount(1);
    await page.keyboard.press('PageDown');

    await expect
      .poll(() => scroller.evaluate(node => node.scrollTop))
      .toBeGreaterThan(0);
    await expect(scroller).toHaveCSS('outline-style', 'solid');
  });

  test('should show the changes of the outputs and of the metadata', async ({
    page
  }) => {
    const withOutputs = (count: number, text: string, metadata = {}) => {
      const content = notebook([
        ['stream', 'code', 'print(x)'],
        ['result', 'code', 'x'],
        ['type', 'code', 'x'],
        ['rich', 'code', 'plot(x)']
      ]);
      Object.assign(content.cells[0], {
        outputs: [{ output_type: 'stream', name: 'stdout', text }]
      });
      for (const cell of content.cells.slice(1)) {
        Object.assign(cell, {
          execution_count: count,
          outputs: [
            {
              output_type: 'execute_result',
              execution_count: count,
              data: { 'text/plain': '1' },
              metadata: {}
            }
          ]
        });
      }
      // An output that is not trusted shows the text, not the SVG image.
      Object.assign(content.cells[3], {
        outputs: [
          {
            output_type: 'display_data',
            data: {
              'image/svg+xml': `<svg xmlns="http://www.w3.org/2000/svg"><circle r="${count}"/></svg>`,
              'text/plain': '<Figure>'
            },
            metadata: {}
          }
        ]
      });
      content.metadata = metadata;
      return content;
    };
    const newNotebook = withOutputs(7, 'new text', {
      kernelspec: { name: 'python3', display_name: 'Python 3' }
    });
    newNotebook.cells[2] = notebook([['type', 'markdown', 'x']]).cells[0];
    await openNotebookDiff(page, {
      originalNotebook: withOutputs(1, 'old text'),
      newNotebook
    });

    const cells = page.locator('.jp-NotebookDiff-cell');
    const badges = (index: number) =>
      cells.nth(index).locator('.jp-NotebookDiff-badge');
    const originalOutputs = (index: number) =>
      cells.nth(index).locator('.jp-NotebookDiff-originalOutputs');
    await expect(badges(0)).toHaveText(['Outputs changed']);
    await expect(originalOutputs(0)).toHaveText('old text');
    await expect(cells.nth(0).locator('.jp-OutputArea').last()).toHaveText(
      'new text'
    );
    // The same result of a new run is not a change of the outputs.
    await expect(badges(1)).toHaveText(['Execution count changed']);
    await expect(originalOutputs(1)).toHaveCount(0);
    // A cell that is no longer a code cell still shows its original outputs.
    await expect(badges(2)).toHaveText(['Cell type changed']);
    await expect(
      originalOutputs(2).locator('.jp-OutputArea-output')
    ).toHaveText('1');
    await expect(badges(3)).toHaveText(['Outputs changed (hidden data)']);
    await expect(originalOutputs(3)).toHaveCount(0);
    await expect(cells.nth(3).locator('.jp-OutputArea')).toHaveText('<Figure>');
    await expect(page.locator('.jp-NotebookDiff-info')).toHaveText(
      'Notebook metadata changed: kernelspec'
    );
  });

  test('should show the diff of two notebook files', async ({
    page,
    tmpPath
  }) => {
    const originalPath = `${tmpPath}/original.ipynb`;
    const newPath = `${tmpPath}/new.ipynb`;
    await page.contents.uploadContent(
      JSON.stringify(ORIGINAL_NOTEBOOK),
      'text',
      originalPath
    );
    await page.contents.uploadContent(
      JSON.stringify(NEW_NOTEBOOK),
      'text',
      newPath
    );
    await openNotebookDiff(page, {
      originalNotebook: undefined,
      newNotebook: undefined,
      originalPath,
      newPath
    });

    await expect(page.locator('.jp-NotebookDiff-cell')).toHaveCount(4);
    await expect(
      page.locator('.jp-NotebookDiff-cell.jp-mod-modified')
    ).toHaveCount(1);
    const tab = page.getByRole('tab', { name: 'Diff: new.ipynb' });
    await expect(tab).toHaveCount(1);
    await expect(
      tab.locator('[data-icon="jupyterlab-diff:diff"]')
    ).toBeVisible();
  });

  test('should load the files as notebooks', async ({ page, tmpPath }) => {
    // The server gives a file with this name as text by default, as
    // JupyterLite does for an uploaded notebook.
    const originalPath = `${tmpPath}/original.txt`;
    const newPath = `${tmpPath}/new.txt`;
    await page.contents.uploadContent(
      JSON.stringify(ORIGINAL_NOTEBOOK),
      'text',
      originalPath
    );
    await page.contents.uploadContent(
      JSON.stringify(NEW_NOTEBOOK),
      'text',
      newPath
    );
    await openNotebookDiff(page, {
      originalNotebook: undefined,
      newNotebook: undefined,
      originalPath,
      newPath
    });

    await expect(page.locator('.jp-NotebookDiff-cell')).toHaveCount(4);
  });

  test('should update the toolbar when the widget changes', async ({
    page
  }) => {
    await openNotebookDiff(page);
    const select = page.locator('.jp-DiffToolbar-layout select');
    const checkbox = page.getByLabel('Hide unchanged cells');
    await expect(select).toHaveValue('split');
    await expect(checkbox).not.toBeChecked();

    const changes = await page.evaluate(() => {
      const widget = (window as any).notebookDiff;
      let count = 0;
      widget.stateChanged.connect(() => count++);
      widget.diffLayout = 'unified';
      widget.hideUnchanged = true;
      // The same value is not a change.
      widget.hideUnchanged = true;
      return count;
    });

    expect(changes).toBe(2);
    await expect(select).toHaveValue('unified');
    await expect(checkbox).toBeChecked();
  });

  test('should show other notebooks in the same widget', async ({ page }) => {
    await openNotebookDiff(page);
    await page.locator('.jp-NotebookDiff-cell.jp-mod-added').waitFor();

    await page.evaluate(
      ({ original, next }) => {
        (window as any).notebookDiff.setNotebooks(original, next);
      },
      {
        original: NEW_NOTEBOOK,
        next: notebook([['title', 'markdown', '# New title']])
      }
    );

    const cells = page.locator('.jp-NotebookDiff-cell');
    await expect(cells).toHaveCount(3);
    await expect(cells.nth(0)).toHaveClass(/jp-mod-modified/);
    await expect(cells.nth(1)).toHaveClass(/jp-mod-removed/);
    await expect(cells.nth(2)).toHaveClass(/jp-mod-removed/);
  });

  test('should keep the scroll position for a new version of the notebooks', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: longNotebook(''),
      newNotebook: longNotebook(' + 1')
    });
    const diff = page.locator('.jp-NotebookDiff');
    const scroller = diff.locator('.jp-WindowedPanel-outer');
    const scrollTop = () => scroller.evaluate(node => node.scrollTop);
    const changed = diff.locator(
      '.jp-mod-modified .jp-SourceDiff .cm-merge-b .cm-content'
    );
    const setNotebooks = (changed: string, keepScroll?: boolean) =>
      page.evaluate(
        ({ original, next, keepScroll }) => {
          (window as any).notebookDiff.setNotebooks(original, next, keepScroll);
        },
        { original: longNotebook(''), next: longNotebook(changed), keepScroll }
      );
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    await scroller.evaluate(node => {
      node.scrollTop = 900;
    });

    await setNotebooks(' + 2', true);
    await expect(changed.first()).toContainText('x = 41 + 2');
    await expect.poll(scrollTop).toBe(900);

    await setNotebooks(' + 3');
    await expect(changed.first()).toContainText('x = 41 + 3');
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    expect(await scrollTop()).toBe(0);
  });

  test('should keep a changed cell in place when the unchanged cells show or hide', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: longNotebook(''),
      newNotebook: longNotebook(' + 1'),
      hideUnchanged: true
    });
    const diff = page.locator('.jp-NotebookDiff');
    const changed = diff.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    const top = async () =>
      Math.round((await changed.first().boundingBox())!.y);
    const setHideUnchanged = (value: boolean) =>
      page.evaluate(value => {
        (window as any).notebookDiff.hideUnchanged = value;
      }, value);
    await changed.first().locator('.jp-SourceDiff .cm-content').last().click();
    const position = await top();

    await setHideUnchanged(false);
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    await expect.poll(top).toBe(position);
    // The focus stays in the diff, for the keyboard.
    await expect(diff.locator(':focus')).toHaveCount(1);

    await setHideUnchanged(true);
    await expect(diff.locator('.jp-NotebookDiff-hiddenCells')).toHaveCount(3);
    await expect.poll(top).toBe(position);

    // After another scroll, a change of the layout does not move the view.
    await setHideUnchanged(false);
    // The editors of the cells, without the editors of the source diffs.
    await expect(
      diff.locator('.jp-InputArea-editor:not(.jp-SourceDiff) > .cm-editor')
    ).toHaveCount(120);
    await expect(diff.locator('.jp-MarkdownOutput')).toHaveCount(24);
    await expect.poll(top).toBe(position);
    await diff.locator('.jp-WindowedPanel-outer').evaluate(scroller => {
      scroller.scrollTop += 60;
    });
    await expect.poll(top).toBe(position - 60);
    await page.setViewportSize({ width: 1180, height: 720 });
    await page.waitForTimeout(500);
    expect(await top()).toBe(position - 60);
  });

  // The top of the long cell is above the view, with the cell in view or not.
  for (const scrollTop of [80, 2000]) {
    test(`should keep a long changed cell in view when its lines fold (${scrollTop})`, async ({
      page
    }) => {
      const cells = (changed: string): [string, string, string][] => [
        [
          'long',
          'code',
          Array.from(
            { length: 200 },
            (value, index) =>
              `x_${index} = ${index}${index === 150 ? changed : ''}`
          ).join('\n')
        ],
        ...Array.from(
          { length: 40 },
          (value, index): [string, string, string] => [
            `short-${index}`,
            'code',
            `y = ${index}${changed}`
          ]
        )
      ];
      await openNotebookDiff(page, {
        originalNotebook: notebook(cells('')),
        newNotebook: notebook(cells(' + 1')),
        hideUnchanged: false,
        diffLayout: 'unified'
      });
      const diff = page.locator('.jp-NotebookDiff');
      const scroller = diff.locator('.jp-WindowedPanel-outer');
      const long = diff.locator('.jp-NotebookDiff-cell').first();
      await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(41);
      await scroller.evaluate((node, scrollTop) => {
        node.scrollTop = scrollTop;
      }, scrollTop);

      await page.evaluate(() => {
        (window as any).notebookDiff.hideUnchanged = true;
      });

      await expect(long.locator('.cm-collapsedLines').first()).toBeVisible();
      await expect
        .poll(async () =>
          Math.round(
            (await long.boundingBox())!.y - (await scroller.boundingBox())!.y
          )
        )
        .toBe(0);
      await expect(long.locator('.cm-changedLine')).toBeInViewport();
    });
  }

  test('should keep a changed cell that does not fold at its position', async ({
    page
  }) => {
    const cells = (changed: string): [string, string, string][] =>
      Array.from({ length: 60 }, (value, index): [string, string, string] => [
        `cell-${index}`,
        'code',
        index === 20
          ? Array.from(
              { length: 6 },
              (value, line) => `x_${line} = ${line}${changed}`
            ).join('\n')
          : `y = ${index}${index > 20 ? changed : ''}`
      ]);
    await openNotebookDiff(page, {
      originalNotebook: notebook(cells('')),
      newNotebook: notebook(cells(' + 1')),
      hideUnchanged: false
    });
    const diff = page.locator('.jp-NotebookDiff');
    const scroller = diff.locator('.jp-WindowedPanel-outer');
    const cell = diff.locator('.jp-NotebookDiff-cell').nth(20);
    // The many changed cells of this notebook take time to render.
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(60, {
      timeout: 30000
    });
    const top = async () =>
      Math.round(
        (await cell.boundingBox())!.y - (await scroller.boundingBox())!.y
      );
    // The top of the cell is above the view.
    await scroller.evaluate(
      (node, distance) => {
        node.scrollTop += distance;
      },
      (await top()) + 30
    );
    await expect.poll(top).toBe(-30);

    await page.evaluate(() => {
      (window as any).notebookDiff.hideUnchanged = true;
    });

    await expect(diff.locator('.jp-NotebookDiff-hiddenCells')).toHaveCount(1);
    await expect
      .poll(async () =>
        Math.round(
          (await diff.locator('.jp-NotebookDiff-cell').first().boundingBox())!
            .y - (await scroller.boundingBox())!.y
        )
      )
      .toBe(-30);
  });

  test('should show the row of the hidden cells when no changed cell is in view', async ({
    page
  }) => {
    const cells = (changed: string): [string, string, string][] =>
      Array.from({ length: 140 }, (value, index): [string, string, string] => [
        `cell-${index}`,
        'code',
        `x = ${index}${index < 30 || index >= 95 ? changed : ''}`
      ]);
    await openNotebookDiff(page, {
      originalNotebook: notebook(cells('')),
      newNotebook: notebook(cells(' + 1')),
      hideUnchanged: false
    });
    const diff = page.locator('.jp-NotebookDiff');
    const scroller = diff.locator('.jp-WindowedPanel-outer');
    const all = diff.locator('.jp-NotebookDiff-cell');
    // The many changed cells of this notebook take time to render.
    await expect(all).toHaveCount(140, { timeout: 30000 });
    await all.nth(60).evaluate(node => node.scrollIntoView());
    await expect(all.nth(29)).not.toBeInViewport();
    await expect(all.nth(95)).not.toBeInViewport();

    await page.evaluate(() => {
      (window as any).notebookDiff.hideUnchanged = true;
    });

    // The row comes after the last changed cell above the view.
    const row = diff.locator('.jp-NotebookDiff-hiddenCells');
    await expect(row).toHaveCount(1);
    const top = async () =>
      Math.round(
        (await row.boundingBox())!.y - (await scroller.boundingBox())!.y
      );
    await expect.poll(top).toBeGreaterThanOrEqual(0);
    await expect.poll(top).toBeLessThan(20);
    await expect(all.nth(30)).toBeInViewport();
  });

  test('should keep the position when the option changes two times in a row', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: longNotebook(''),
      newNotebook: longNotebook(' + 1'),
      hideUnchanged: false
    });
    const diff = page.locator('.jp-NotebookDiff');
    const changed = diff.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    await changed.last().scrollIntoViewIfNeeded();
    const top = async () => Math.round((await changed.last().boundingBox())!.y);
    const position = await top();

    // The second change comes before the notebook has its cells again.
    await page.evaluate(() => {
      const widget = (window as any).notebookDiff;
      widget.hideUnchanged = true;
      widget.hideUnchanged = false;
    });

    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    await expect.poll(top).toBe(position);
  });

  test('should compare the outputs as the page shows them', async ({
    page
  }) => {
    const image = {
      'image/png':
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    };
    const stream = (text: string) => ({
      output_type: 'stream',
      name: 'stdout',
      text
    });
    const withOutputs = (variant: number) => {
      const content = notebook([
        ['background', 'code', 'image'],
        ['metadata', 'code', 'text'],
        ['custom', 'code', `x = ${variant}`],
        ['stream', 'code', 'print(x)'],
        ['streams', 'code', 'print(a, b)'],
        ['separated', 'code', 'print(c, d)']
      ]);
      const outputs = [
        [
          {
            output_type: 'display_data',
            data: image,
            metadata: { needs_background: variant === 1 ? 'light' : 'dark' }
          }
        ],
        [
          {
            output_type: 'display_data',
            data: { 'text/plain': 'text' },
            metadata: { other: variant }
          }
        ],
        // The next two outputs are not valid nbformat 4.
        [{ output_type: 'custom', data: variant }],
        [{ ...stream(`text ${variant}`), data: {} }],
        variant === 1 ? [stream('a\n'), stream('b\n')] : [stream('a\nb\n')],
        variant === 1
          ? [stream('c'), { output_type: 'custom' }, stream('d\n')]
          : [stream('cd\n')]
      ];
      content.cells.forEach((cell, index) => {
        Object.assign(cell, { outputs: outputs[index] });
      });
      return content;
    };
    await openNotebookDiff(page, {
      originalNotebook: withOutputs(1),
      newNotebook: withOutputs(2),
      diffLayout: 'unified'
    });

    const cells = page.locator('.jp-NotebookDiff-cell');
    const badges = (index: number) =>
      cells.nth(index).locator('.jp-NotebookDiff-badge');
    // The background of an image comes from the metadata of its output.
    await expect(badges(0)).toHaveText(['Outputs changed']);
    await expect(badges(1)).toHaveText(['Outputs changed (hidden data)']);
    // The page shows nothing for an unknown output type.
    await expect(badges(2)).toHaveText(['Outputs changed (hidden data)']);
    await expect(cells.nth(2).locator('.cm-changedLine')).toContainText(
      'x = 2'
    );
    await expect(badges(3)).toHaveText(['Outputs changed']);
    await expect(
      cells.nth(3).locator('.jp-NotebookDiff-originalOutputs')
    ).toHaveText('text 1');
    // The page joins the adjacent stream outputs.
    await expect(badges(4)).toHaveText(['Outputs changed (hidden data)']);
    await expect(badges(5)).toHaveText(['Outputs changed']);
  });
});

test.describe('Split layout of the notebook diff', () => {
  test('should show a changed source side by side', async ({ page }) => {
    await openNotebookDiff(page);

    await expect(page.locator('.jp-NotebookDiff')).toHaveClass(/jp-mod-split/);
    const modified = page.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    const sourceDiff = modified.locator(
      '.jp-InputArea > .jp-SourceDiff.jp-mod-split'
    );
    await expect(sourceDiff).toHaveCount(1);
    await expect(
      modified.locator('.jp-InputArea > .jp-InputArea-editor').first()
    ).toBeHidden();
    await expect(sourceDiff.locator('.cm-merge-a .cm-changedLine')).toHaveText(
      'x = 1'
    );
    await expect(sourceDiff.locator('.cm-merge-b .cm-changedLine')).toHaveText(
      'x = 2'
    );

    // The added and removed cells keep the width of the cell editor.
    const width = (await sourceDiff.boundingBox())!.width;
    for (const status of ['added', 'removed']) {
      const cell = page.locator(`.jp-NotebookDiff-cell.jp-mod-${status}`);
      await expect(cell.locator('.jp-SourceDiff')).toHaveCount(0);
      const editor = (await cell
        .locator('.jp-InputArea-editor')
        .boundingBox())!;
      expect(Math.abs(editor.width - width)).toBeLessThanOrEqual(1);
    }
  });

  test('should show the changed outputs below the two halves', async ({
    page
  }) => {
    const withOutput = (source: string, text: string) => {
      const content = notebook([['value', 'code', source]]);
      Object.assign(content.cells[0], {
        outputs: [{ output_type: 'stream', name: 'stdout', text }]
      });
      return content;
    };
    await openNotebookDiff(page, {
      originalNotebook: withOutput('print(1)', 'old text'),
      newNotebook: withOutput('print(2)', 'new text')
    });

    const cell = page.locator('.jp-NotebookDiff-cell.jp-mod-outputsChanged');
    const original = (await cell
      .locator('.jp-NotebookDiff-originalOutputs')
      .boundingBox())!;
    const outputs = cell.locator('.jp-Cell-outputWrapper');
    await expect(outputs).toHaveText('new text');
    const changed = (await outputs.boundingBox())!;
    const halves = cell.locator('.cm-mergeViewEditor');
    const left = (await halves.nth(0).boundingBox())!;
    const right = (await halves.nth(1).boundingBox())!;
    expect(Math.abs(original.y - changed.y)).toBeLessThanOrEqual(1);
    expect(original.x + original.width).toBeLessThanOrEqual(changed.x + 1);
    expect(Math.abs(original.x - left.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(changed.x - right.x)).toBeLessThanOrEqual(1);
    await expect(cell.locator('.jp-OutputPrompt').first()).toBeHidden();
  });

  test('should leave the side without outputs empty', async ({ page }) => {
    const original = notebook([['value', 'code', 'print(1)']]);
    Object.assign(original.cells[0], {
      outputs: [{ output_type: 'stream', name: 'stdout', text: 'old text' }]
    });
    await openNotebookDiff(page, {
      originalNotebook: original,
      newNotebook: notebook([['value', 'code', 'print(1)']])
    });

    const cell = page.locator('.jp-NotebookDiff-cell.jp-mod-outputsChanged');
    await expect(cell.locator('.jp-NotebookDiff-originalOutputs')).toHaveText(
      'old text'
    );
    await expect(cell.locator('.jp-Cell-outputWrapper')).toBeHidden();
  });

  test('should show the original source of a new cell type with its language', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: notebook([['value', 'markdown', '# Title\n\ntext']]),
      newNotebook: pythonNotebook([['value', 'code', 'def title():\n    pass']])
    });

    const cell = page.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    await expect(cell.locator('.cm-merge-a .cm-content')).toHaveAttribute(
      'data-language',
      'markdown'
    );
    await expect(cell.locator('.cm-merge-b .cm-content')).toHaveAttribute(
      'data-language',
      'python'
    );
  });

  test('should align the two sides of the cells that scroll into view', async ({
    page
  }) => {
    const cells = (changed: string): [string, string, string][] =>
      Array.from({ length: 60 }, (value, index): [string, string, string] => [
        `cell-${index}`,
        'code',
        Array.from(
          { length: 2 + (index % 7) },
          (value, line) => `x_${line} = ${line}${line % 3 === 1 ? changed : ''}`
        ).join('\n')
      ]);
    await openNotebookDiff(page, {
      originalNotebook: notebook(cells('')),
      newNotebook: notebook(cells(' + 1'))
    });
    const scroller = page.locator('.jp-NotebookDiff .jp-WindowedPanel-outer');
    // The largest difference of height between the two sides of a cell: a
    // side that is taller has an empty band below its lines.
    const difference = () =>
      scroller.evaluate(node =>
        Math.max(
          ...[...node.querySelectorAll('.cm-mergeView')].map(view => {
            const [a, b] = ['.cm-merge-a', '.cm-merge-b'].map(
              side =>
                view
                  .querySelector(`${side} .cm-content`)!
                  .getBoundingClientRect().height
            );
            return Math.abs(a - b);
          })
        )
      );
    await scroller.hover();
    for (let step = 0; step < 6; step++) {
      await page.mouse.wheel(0, 400);
      await expect.poll(difference).toBeLessThan(1);
    }
  });

  test('should fold the unchanged lines on both sides', async ({ page }) => {
    const long = (value: number) =>
      notebook([
        [
          'long',
          'code',
          Array.from({ length: 40 }, (item, index) =>
            index === 20 ? `value = ${value}` : `line_${index} = ${index}`
          ).join('\n')
        ]
      ]);
    await openNotebookDiff(page, {
      originalNotebook: long(1),
      newNotebook: long(2),
      hideUnchanged: true
    });

    const cell = page.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    const sides = ['.cm-merge-a', '.cm-merge-b'].map(side =>
      cell.locator(`${side} .cm-collapsedLines`)
    );
    for (const folded of sides) {
      await expect(folded).toHaveText([
        '17 unchanged lines',
        '16 unchanged lines'
      ]);
    }
    await sides[0].first().click();
    for (const folded of sides) {
      await expect(folded).toHaveText(['16 unchanged lines']);
    }
  });

  test('should select text with the mouse', async ({ page }) => {
    await openNotebookDiff(page);

    const line = page.locator(
      '.jp-NotebookDiff-cell.jp-mod-modified .cm-merge-b .cm-line'
    );
    const box = (await line.boundingBox())!;
    await page.mouse.move(box.x + 1, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 1, box.y + box.height / 2, {
      steps: 5
    });
    await page.mouse.up();

    expect(await page.evaluate(() => document.getSelection()?.toString())).toBe(
      'x = 2'
    );
    expect(
      await page.evaluate(() => (window as any).notebookDiff.notebook.mode)
    ).not.toBe('edit');
    await expect(page.locator('.jp-dragImage')).toHaveCount(0);
  });

  test('should change the layout in place', async ({ page }) => {
    await openNotebookDiff(page, {
      originalNotebook: longNotebook(''),
      newNotebook: longNotebook(' + 1')
    });
    const diff = page.locator('.jp-NotebookDiff');
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(120);
    const changed = diff.locator('.jp-NotebookDiff-cell.jp-mod-modified');
    // The other changed cell is above the view and changes its height.
    await changed.last().evaluate(node => node.scrollIntoView());
    await diff.locator('.jp-WindowedPanel-outer').evaluate(node => {
      node.scrollTop -= 200;
    });
    const top = async () => (await changed.last().boundingBox())!.y;
    const position = await top();
    await page.evaluate(() => {
      const widget = (window as any).notebookDiff;
      widget.previousModel = widget.notebook.model;
    });

    const select = page.locator('.jp-DiffToolbar-layout select');
    await expect(select).toHaveValue('split');
    await select.selectOption('unified');

    await expect(diff).not.toHaveClass(/jp-mod-split/);
    await expect(changed.first().locator('.cm-deletedChunk')).toHaveText(
      'x = 41'
    );
    await expect
      .poll(async () => Math.abs((await top()) - position))
      .toBeLessThanOrEqual(1);
    expect(
      await page.evaluate(() => {
        const widget = (window as any).notebookDiff;
        return widget.notebook.model === widget.previousModel;
      })
    ).toBe(true);

    // View-only notebooks are available from JupyterLab 4.7.
    if (
      await page.evaluate(
        () => 'viewOnly' in (window as any).notebookDiff.notebook
      )
    ) {
      await expect(diff.locator('.jp-Notebook')).toHaveClass(
        /jp-mod-view-only/
      );
    }
  });

  test('should keep a long changed cell in view when the layout changes', async ({
    page
  }) => {
    const cells = (changed: string): [string, string, string][] => [
      [
        'long',
        'code',
        Array.from(
          { length: 60 },
          (value, index) => `value_${index} = ${index}${changed}`
        ).join('\n')
      ],
      ...Array.from(
        { length: 60 },
        (value, index): [string, string, string] => [
          `short-${index}`,
          'code',
          `y = ${index}`
        ]
      )
    ];
    await openNotebookDiff(page, {
      originalNotebook: notebook(cells('')),
      newNotebook: notebook(cells(' + 1')),
      diffLayout: 'unified'
    });
    const diff = page.locator('.jp-NotebookDiff');
    const scroller = diff.locator('.jp-WindowedPanel-outer');
    const long = diff.locator('.jp-NotebookDiff-cell').first();
    await expect(diff.locator('.jp-NotebookDiff-cell')).toHaveCount(61);
    const bottom = async () => {
      const box = (await long.boundingBox())!;
      return box.y + box.height - (await scroller.boundingBox())!.y;
    };
    // The end of the cell is in view, its top far above the view.
    await scroller.evaluate(
      (node, offset) => {
        node.scrollTop += offset - 300;
      },
      await bottom()
    );
    const position = await bottom();

    await page.locator('.jp-DiffToolbar-layout select').selectOption('split');

    await expect(diff).toHaveClass(/jp-mod-split/);
    await expect
      .poll(async () => Math.abs((await bottom()) - position))
      .toBeLessThanOrEqual(1);
  });

  test('should highlight the deleted lines of the unified layout', async ({
    page
  }) => {
    await openNotebookDiff(page, {
      originalNotebook: pythonNotebook([
        ['value', 'code', 'def f():\n    return 1']
      ]),
      newNotebook: pythonNotebook([
        ['value', 'code', 'def g():\n    return 2']
      ]),
      diffLayout: 'unified'
    });

    const deleted = page.locator(
      '.jp-NotebookDiff-cell.jp-mod-modified .cm-deletedChunk'
    );
    await expect(
      deleted.locator('span', { hasText: /^def$/ }).first()
    ).toBeVisible();
  });
});
