import { expect, IJupyterLabPageFixture, test } from '@jupyterlab/galata';
import { NotebookPanel } from '@jupyterlab/notebook';

/**
 * The command to open the cell unified diff view.
 */
const UNIFIED_CELL_DIFF_COMMAND = 'jupyterlab-diff:unified-cell-diff';

/**
 * Setup a notebook cell with unified diff view.
 */
async function setupCellWithUnifiedDiff(
  page: IJupyterLabPageFixture,
  originalSource: string,
  newSource: string
) {
  await page.notebook.createNew();
  await page.notebook.setCell(0, 'code', originalSource);
  await page.notebook.addCell('code', originalSource);

  await page.evaluate(
    async ({ originalSource, newSource, command }) => {
      const notebookPanel = window.jupyterapp.shell
        .currentWidget as NotebookPanel;
      const notebook = notebookPanel.content;

      notebook.activeCellIndex = 0;
      await window.jupyterapp.commands.execute(command, {
        originalSource,
        newSource,
        showActionButtons: true
      });

      notebook.activeCellIndex = 1;
      await window.jupyterapp.commands.execute(command, {
        originalSource,
        newSource,
        showActionButtons: true
      });
    },
    { originalSource, newSource, command: UNIFIED_CELL_DIFF_COMMAND }
  );
}

/**
 * Get the content of the first cell in the active notebook.
 *
 * TODO: use getCellTextInput from galata?
 * See https://github.com/jupyterlab/jupyterlab/blob/1abbdf39fb204e47941e8d8021d85366a0ecece9/galata/src/helpers/notebook.ts#L677-L707
 */
async function getCellContent(
  page: IJupyterLabPageFixture,
  cellIndex?: number
): Promise<string> {
  return await page.evaluate(() => {
    const nbPanel = window.jupyterapp.shell.currentWidget as NotebookPanel;
    return nbPanel.content.widgets[0].model.sharedModel.getSource();
  });
}

test.describe('Unified Cell Diff Extension', () => {
  test.beforeEach(async ({ page }) => {
    await page.sidebar.close();
  });

  test('should show unified diff with action buttons', async ({ page }) => {
    const originalSource = 'print("Hello, World!")';
    const newSource = 'print("Hello, JupyterLab!")\nprint("Testing diffs")';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const acceptButton = page.getByRole('button', { name: 'Accept All' });
    await expect(acceptButton).toBeVisible();

    const rejectButton = page.getByRole('button', { name: 'Reject All' });
    await expect(rejectButton).toBeVisible();
  });

  test('should accept all changes when the accept button is clicked', async ({
    page
  }) => {
    const originalSource = 'x = 1';
    const newSource = 'x = 2';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const acceptButton = page.getByText('Accept All');
    await acceptButton.click();

    await expect(acceptButton).not.toBeVisible();

    const cellContent = await getCellContent(page);
    expect(cellContent).toBe(newSource);
  });

  test('should reject all changes when the reject button is clicked', async ({
    page
  }) => {
    const originalSource = 'y = 10';
    const newSource = 'y = 20';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const rejectButton = page.getByText('Reject All');
    await rejectButton.click();

    await expect(rejectButton).not.toBeVisible();

    const cellContent = await getCellContent(page);
    expect(cellContent).toBe(originalSource);
  });

  test('should show merge accept and reject buttons', async ({ page }) => {
    const originalSource = 'a = 1\nb = 2';
    const newSource = 'a = 10\nb = 20';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const acceptButtons = page.locator('.jp-merge-accept-button');
    const rejectButtons = page.locator('.jp-merge-reject-button');

    await expect(acceptButtons.first()).toBeVisible();
    await expect(rejectButtons.first()).toBeVisible();
  });

  test('should render two merge chunks in a single cell', async ({ page }) => {
    const originalSource = 'a = 1\n \nb = 2\nc = 3';
    const newSource = 'a = 10\n \nb = 20\nc = 30';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const firstCell = page.locator('.jp-Cell').first();

    const acceptButtons = firstCell.locator('.jp-merge-accept-button');
    const rejectButtons = firstCell.locator('.jp-merge-reject-button');

    await expect(acceptButtons).toHaveCount(2);
    await expect(rejectButtons).toHaveCount(2);
  });

  test('should accept a single diff hunk using merge accept button', async ({
    page
  }) => {
    const originalSource = 'a = 1\nb = 2';
    const newSource = 'a = 10\nb = 2';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const firstAccept = page.locator('.jp-merge-accept-button').first();
    await firstAccept.click();

    const cellContent = await getCellContent(page);

    expect(cellContent).toContain('a = 10');
    expect(cellContent).toContain('b = 2');
  });

  test('should reject a single diff hunk using merge reject button', async ({
    page
  }) => {
    const originalSource = 'a = 1\nb = 2';
    const newSource = 'a = 10\nb = 2';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const firstReject = page.locator('.jp-merge-reject-button').first();
    await firstReject.click();

    const cellContent = await getCellContent(page);

    expect(cellContent).toContain('a = 1');
    expect(cellContent).toContain('b = 2');
  });

  test('should handle an inserted cell', async ({ page }) => {
    const originalSource = '';
    const newSource = `def add(a, b):
    return a + b`;

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const acceptButton = page.getByText('Accept All');
    await expect(acceptButton).toBeVisible();
    await acceptButton.click();

    const acceptedCellContent = await getCellContent(page, 0);
    expect(acceptedCellContent).toBe(newSource);
  });

  test('should handle a deleted cell', async ({ page }) => {
    const originalSource = `def add(a, b):
    return a + b`;
    const newSource = '';

    await setupCellWithUnifiedDiff(page, originalSource, newSource);

    const acceptButton = page.getByText('Accept All');
    await expect(acceptButton).toBeVisible();
    await acceptButton.click();

    const acceptedCellContent = await getCellContent(page, 0);
    expect(acceptedCellContent).toBe('');
  });

  test('should add diff class to cell while diff is active', async ({
    page
  }) => {
    await setupCellWithUnifiedDiff(page, 'x = 1', 'x = 2');

    const firstCell = page.locator('.jp-Cell').first();
    await expect(firstCell).toHaveClass(/jp-unified-diff-cell/);

    // The cell toolbar only renders on the active (last) cell
    const toolbar = page.locator('.jp-Cell.jp-mod-active .jp-cell-toolbar');
    await expect(toolbar).toBeAttached();
    await expect(toolbar).toBeHidden();
  });

  test('should remove diff class from cell after resolving diff', async ({
    page
  }) => {
    await setupCellWithUnifiedDiff(page, 'x = 1', 'x = 2');

    const firstCell = page.locator('.jp-Cell').first();
    await page.getByText('Accept All').first().click();

    await expect(firstCell).not.toHaveClass(/jp-unified-diff-cell/);
  });

  test('should keep the footer toolbar visible while diff is active', async ({
    page
  }) => {
    await setupCellWithUnifiedDiff(page, 'x = 1', 'x = 2');

    const firstCell = page.locator('.jp-Cell').first();
    await expect(firstCell.locator('.jp-cellfooter-toolbar')).toBeVisible();
  });

  test('should open the notebook at notebookPath and diff the requested cell', async ({
    page,
    tmpPath
  }) => {
    const notebookName = 'diff-target.ipynb';
    const notebookPath = `${tmpPath}/${notebookName}`;
    const originalSource = 'x = 1';
    const newSource = 'x = 2';
    const cells = [
      { id: 'first-cell', source: 'keep = 0' },
      { id: 'target-cell', source: originalSource }
    ].map(cell => ({
      ...cell,
      cell_type: 'code',
      execution_count: null,
      metadata: {},
      outputs: []
    }));
    const notebook = {
      cells,
      metadata: {
        kernelspec: {
          name: 'python3',
          display_name: 'Python 3',
          language: 'python'
        }
      },
      nbformat: 4,
      nbformat_minor: 5
    };
    expect(
      await page.contents.uploadContent(
        JSON.stringify(notebook),
        'text',
        notebookPath
      )
    ).toBe(true);
    const notebookTab = page.getByRole('tab', { name: notebookName });
    await expect(notebookTab).toHaveCount(0);

    await page.evaluate(
      async ({ command, notebookPath, originalSource, newSource }) => {
        await window.jupyterapp.commands.execute(command, {
          notebookPath,
          cellId: 'target-cell',
          originalSource,
          newSource
        });
      },
      {
        command: UNIFIED_CELL_DIFF_COMMAND,
        notebookPath,
        originalSource,
        newSource
      }
    );

    await expect(notebookTab).toBeVisible();
    await expect(page.locator('.jp-Cell').nth(1)).toHaveClass(
      /jp-unified-diff-cell/
    );
    const sources = await page.evaluate(() => {
      const panel = window.jupyterapp.shell.currentWidget as NotebookPanel;
      return panel.content.widgets.map(widget =>
        widget.model.sharedModel.getSource()
      );
    });
    expect(sources).toEqual(['keep = 0', newSource]);
  });

  test('should show an error when notebookPath cannot be opened', async ({
    page,
    tmpPath
  }) => {
    const originalSource = 'x = 1';
    const notebookPath = `${tmpPath}/missing.ipynb`;
    await page.notebook.createNew();
    await page.notebook.setCell(0, 'code', originalSource);

    await page.evaluate(
      async ({ command, notebookPath, originalSource }) => {
        await window.jupyterapp.commands.execute(command, {
          notebookPath,
          originalSource,
          newSource: 'x = 99'
        });
      },
      { command: UNIFIED_CELL_DIFF_COMMAND, notebookPath, originalSource }
    );

    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(
      `Could not open notebook "${notebookPath}"`
    );
    expect(await getCellContent(page)).toBe(originalSource);
    await expect(page.locator('.jp-unified-diff-cell')).toHaveCount(0);
  });

  test('should reject missing diff sources', async ({ page }) => {
    await page.notebook.createNew();

    const result = await page.evaluate(async () => {
      const command = 'jupyterlab-diff:unified-cell-diff';

      return await window.jupyterapp.commands.execute(command, {
        originalSource: undefined,
        newSource: 'print("new")',
        showActionButtons: true
      });
    });

    expect(result).toBeUndefined();

    const diffButtons = page.getByText('Accept All');
    await expect(diffButtons).not.toBeVisible();
  });
});
