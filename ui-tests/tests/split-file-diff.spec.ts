import { expect, IJupyterLabPageFixture, test } from '@jupyterlab/galata';

/**
 * The command to open the file split diff view.
 */
const SPLIT_FILE_DIFF_COMMAND = 'jupyterlab-diff:split-file-diff';

/**
 * The command to open the file unified diff view.
 */
const UNIFIED_FILE_DIFF_COMMAND = 'jupyterlab-diff:unified-file-diff';

/**
 * Default name for new Python files.
 */
const DEFAULT_NAME = 'untitled.py';

/**
 * The lines of the two versions of the file.
 */
const ORIGINAL = [
  'a = 1',
  'b = 2',
  'c = 3',
  'd = 4',
  'e = 5',
  'f = 6',
  'g = 7'
];
const NEW = ['a = 10', 'b = 2', 'c = 3', 'd = 4', 'e = 5', 'f = 6', 'g = 70'];

/**
 * The lines of the file in its editor, and in the new side of the diff.
 */
const EDITOR_LINES = '.jp-FileEditorCodeWrapper .cm-line';
const DIFF_LINES = '.jp-SplitFileDiff .cm-merge-b .cm-line';

/**
 * Show a diff in the current file editor, or in the editor of a file.
 */
async function setupFileWithDiff(
  page: IJupyterLabPageFixture,
  command = SPLIT_FILE_DIFF_COMMAND,
  args: { filePath?: string; originalSource?: string; newSource?: string } = {}
) {
  await page.evaluate(
    async ({ command, args }) => {
      await window.jupyterapp.commands.execute(command, args);
    },
    {
      command,
      args: {
        originalSource: ORIGINAL.join('\n'),
        newSource: NEW.join('\n'),
        ...args
      }
    }
  );
}

test.describe('Split File Diff Extension', () => {
  test.beforeEach(async ({ page }) => {
    await page.menu.clickMenuItem('File>New>Python File');
    await page.sidebar.close();
  });

  test('should show the split diff in place of the editor', async ({
    page
  }) => {
    await setupFileWithDiff(page);

    const diff = page.locator('.jp-FileEditor .jp-SplitFileDiff');
    await expect(diff.locator('.cm-mergeView')).toHaveCount(1);
    await expect(diff.locator('.cm-merge-a .cm-line')).toHaveText(ORIGINAL);
    await expect(page.locator(DIFF_LINES)).toHaveText(NEW);
    await expect(diff.locator('.cm-merge-a .cm-changedLine')).toHaveText([
      'a = 1',
      'g = 7'
    ]);
    await expect(diff.locator('.cm-merge-b .cm-changedLine')).toHaveText([
      'a = 10',
      'g = 70'
    ]);
    await expect(diff.locator('.jp-SourceDiff-revert')).toHaveCount(2);
    await expect(page.locator('.jp-FileEditorCodeWrapper')).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Accept All' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Reject All' })
    ).toBeVisible();
  });

  test('should mark the file as modified', async ({ page }) => {
    const tab = page.activity.getTabLocator(DEFAULT_NAME);
    await expect(tab).not.toHaveClass(/jp-mod-dirty/);

    await setupFileWithDiff(page);

    await expect(tab).toHaveClass(/jp-mod-dirty/);
  });

  test('should accept all changes when accept button is clicked', async ({
    page
  }) => {
    await setupFileWithDiff(page);

    await page.getByText('Accept All').click();

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(0);
    await expect(page.getByText('Accept All')).toHaveCount(0);
    await expect(page.locator(EDITOR_LINES)).toHaveText(NEW);
  });

  test('should reject all changes when reject button is clicked', async ({
    page
  }) => {
    await setupFileWithDiff(page);

    await page.getByText('Reject All').click();

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(0);
    await expect(page.locator(EDITOR_LINES)).toHaveText(ORIGINAL);
  });

  test('should revert one change', async ({ page }) => {
    await setupFileWithDiff(page);

    const reverts = page.locator('.jp-SplitFileDiff .jp-SourceDiff-revert');
    await reverts.first().click();

    await expect(reverts).toHaveCount(1);
    await expect(page.locator(DIFF_LINES)).toHaveText([
      ...ORIGINAL.slice(0, -1),
      'g = 70'
    ]);
  });

  test('should close the diff when all the changes are reverted', async ({
    page
  }) => {
    await setupFileWithDiff(page);

    const reverts = page.locator('.jp-SplitFileDiff .jp-SourceDiff-revert');
    await reverts.first().click();
    await expect(reverts).toHaveCount(1);
    await reverts.first().click();

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(0);
    await expect(page.getByText('Accept All')).toHaveCount(0);
    await expect(page.locator(EDITOR_LINES)).toHaveText(ORIGINAL);
  });

  test('should edit the file from the new side', async ({ page }) => {
    await setupFileWithDiff(page);

    const diff = page.locator('.jp-SplitFileDiff');
    await page.locator(DIFF_LINES).first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('0');

    await expect(page.locator(DIFF_LINES)).toHaveText([
      'a = 100',
      ...NEW.slice(1)
    ]);
    await expect(diff.locator('.cm-merge-a .cm-content')).toHaveAttribute(
      'aria-readonly',
      'true'
    );

    // The editor of the file has the text that the user typed.
    await page.getByText('Accept All').click();
    await expect(page.locator(EDITOR_LINES)).toHaveText([
      'a = 100',
      ...NEW.slice(1)
    ]);
  });

  test('should show one diff at a time in a file', async ({ page }) => {
    await setupFileWithDiff(page, UNIFIED_FILE_DIFF_COMMAND);
    await expect(page.locator('.cm-deletedChunk')).toHaveCount(2);

    await setupFileWithDiff(page);

    await expect(page.locator('.jp-SplitFileDiff .cm-mergeView')).toHaveCount(
      1
    );
    await expect(page.getByText('Accept All')).toHaveCount(1);

    await setupFileWithDiff(page, UNIFIED_FILE_DIFF_COMMAND);

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(0);
    await expect(page.locator('.cm-deletedChunk')).toHaveCount(2);
    await expect(page.getByText('Accept All')).toHaveCount(1);
  });

  test('should show one diff after a rename of the file', async ({ page }) => {
    await setupFileWithDiff(page);

    await page.menu.clickMenuItem('File>Rename Python File…');
    await page.locator('.jp-Dialog input').fill('renamed.py');
    await page.getByRole('button', { name: 'Rename File' }).click();
    await expect(page.activity.getTabLocator('renamed.py')).toBeVisible();
    await setupFileWithDiff(page);

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(1);
  });

  test('should not change a file editor in the background', async ({
    page
  }) => {
    await page.menu.clickMenuItem('File>New Launcher');

    await setupFileWithDiff(page);

    await expect(page.locator('.jp-SplitFileDiff')).toHaveCount(0);
    await expect(page.activity.getTabLocator(DEFAULT_NAME)).not.toHaveClass(
      /jp-mod-dirty/
    );
  });

  test('should open a CSV file in the file editor', async ({
    page,
    tmpPath
  }) => {
    const filePath = `${tmpPath}/data.csv`;
    await page.contents.uploadContent(ORIGINAL.join('\n'), 'text', filePath);

    await setupFileWithDiff(page, SPLIT_FILE_DIFF_COMMAND, { filePath });

    await expect(page.locator(DIFF_LINES)).toHaveText(NEW);
  });

  for (const command of [SPLIT_FILE_DIFF_COMMAND, UNIFIED_FILE_DIFF_COMMAND]) {
    test(`should keep the line endings of a Windows file with ${command}`, async ({
      page,
      request,
      tmpPath
    }) => {
      const filePath = `${tmpPath}/windows.py`;
      const originalSource = 'a = 1\r\nb = 2\r\n';
      await page.contents.uploadContent(originalSource, 'text', filePath);

      await setupFileWithDiff(page, command, {
        filePath,
        originalSource,
        newSource: 'a = 10\r\nb = 2\r\nc = 3\r\n'
      });
      await page
        .locator('.jp-FileEditor .cm-line:visible', { hasText: 'c = 3' })
        .click();
      await page.keyboard.press('End');
      await page.keyboard.type('0');
      await page.keyboard.press('ControlOrMeta+s');
      await expect(page.activity.getTabLocator('windows.py')).not.toHaveClass(
        /jp-mod-dirty/
      );

      const response = await request.get(
        `api/contents/${filePath}?content=1&type=file&format=text`
      );
      expect((await response.json()).content).toBe(
        'a = 10\r\nb = 2\r\nc = 30\r\n'
      );
    });
  }
});
