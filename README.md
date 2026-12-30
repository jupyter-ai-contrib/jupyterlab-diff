# jupyterlab-diff

[![Github Actions Status](https://github.com/jupyter-ai-contrib/jupyterlab-diff/workflows/Build/badge.svg)](https://github.com/jupyter-ai-contrib/jupyterlab-diff/actions/workflows/build.yml)
[![version on npm](https://img.shields.io/npm/v/jupyterlab-diff.svg)](https://www.npmjs.com/package/jupyterlab-diff)
[![version on PyPI](https://img.shields.io/pypi/v/jupyterlab-diff.svg)](https://pypi.org/project/jupyterlab-diff/)
[![version on conda-forge](https://img.shields.io/conda/vn/conda-forge/jupyterlab-diff.svg)](https://anaconda.org/conda-forge/jupyterlab-diff)
[![lite-badge](https://jupyterlite.rtfd.io/en/latest/_static/badge.svg)](https://jupyter-ai-contrib.github.io/jupyterlab-diff/lab/index.html?path=diff-demo.ipynb)

A JupyterLab extension for showing cell, file and notebook diffs with multiple diffing strategies.

## Requirements

- JupyterLab >= 4.0.0

## Try it in your browser

You can try the extension directly in your browser using JupyterLite:

[![lite-badge](https://jupyterlite.rtfd.io/en/latest/_static/badge.svg)](https://jupyter-ai-contrib.github.io/jupyterlab-diff/lab/index.html?path=diff-demo.ipynb)

The demo site is deployed to GitHub Pages from the [demo](./demo) folder. The
[demo notebook](./demo/contents/diff-demo.ipynb) is also the reference for the extension: it describes each
command and its arguments, with examples to try.

## Installation

### PyPI Installation

```bash
pip install jupyterlab_diff
```

### Development Installation

```bash
# Clone the repository
git clone https://github.com/jupyter-ai-contrib/jupyterlab-diff.git
cd jupyterlab-diff

# Install the extension in development mode
pip install -e .
jupyter-builder develop . --overwrite
```

## Usage

### Commands

The extension provides commands to show diffs in multiple formats.

These commands show a diff in the cell or the file editor, with buttons to accept or reject the changes:

- `jupyterlab-diff:split-cell-diff` - Show cell diff using split view (side-by-side comparison)
- `jupyterlab-diff:unified-cell-diff` - Show cell diff using unified view
- `jupyterlab-diff:split-file-diff` - Show file diff using split view (side-by-side comparison) for regular Python files and other text files
- `jupyterlab-diff:unified-file-diff` - Show file diff using unified view for regular Python files and other text files

The file commands do nothing if the file is read-only.

These commands show a read-only diff in a new tab:

- `jupyterlab-diff:notebook-diff` - Show the diff of two notebooks in a single notebook
- `jupyterlab-diff:file-diff` - Show the diff of two text files

<https://github.com/user-attachments/assets/0dacd7f0-5963-4ebe-81da-2958f0117071>

### Programmatic Usage

#### Split Cell Diff (Side-by-side View)

```typescript
app.commands.execute('jupyterlab-diff:split-cell-diff', {
  cellId: 'cell-id',
  originalSource: 'print("Hello")',
  newSource: 'print("Hello, World!")',
  showActionButtons: true,
  openDiff: true
});
```

#### Unified Cell Diff

```typescript
app.commands.execute('jupyterlab-diff:unified-cell-diff', {
  cellId: 'cell-id',
  originalSource: 'print("Hello")',
  newSource: 'print("Hello, World!")',
  showActionButtons: true
});
```

#### Split File Diff

```typescript
app.commands.execute('jupyterlab-diff:split-file-diff', {
  filePath: '/path/to/file.py',
  originalSource: 'print("Hello")',
  newSource: 'print("Hello, World!")'
});
```

#### Unified File Diff

```typescript
app.commands.execute('jupyterlab-diff:unified-file-diff', {
  filePath: '/path/to/file.py',
  originalSource: 'print("Hello")',
  newSource: 'print("Hello, World!")',
  showActionButtons: true
});
```

#### Notebook Diff

```typescript
app.commands.execute('jupyterlab-diff:notebook-diff', {
  originalPath: 'analysis-v1.ipynb',
  newPath: 'analysis-v2.ipynb',
  hideUnchanged: true
});
```

#### File Diff

```typescript
app.commands.execute('jupyterlab-diff:file-diff', {
  originalPath: 'sales-v1.py',
  newPath: 'sales-v2.py',
  diffLayout: 'unified'
});
```

### Browser console via `window.jupyterapp`

The commands can also be run from the browser console (for example during development) via the `app` object exposed as `window.jupyterapp`. The commands can be executed exactly the same way using `window.jupyterapp.commands.execute(...)`.

First JupyterLab needs to be started with the `--expose-app-in-browser` flag to expose `window.jupyterapp`:

```bash
jupyter lab --expose-app-in-browser
```

Then, in the browser dev tools console:

```javascript
window.jupyterapp.commands.execute('jupyterlab-diff:split-cell-diff', {
  originalSource: `def add():\n  return\n`,
  newSource: `def add(a, b):\n  return a + b\n`,
  showActionButtons: true
});
```

### Command Arguments

#### `jupyterlab-diff:split-cell-diff` (Split View)

| Argument            | Type      | Required | Description                                                                          |
| ------------------- | --------- | -------- | ------------------------------------------------------------------------------------ |
| `cellId`            | `string`  | No       | ID of the cell to show diff for. If not provided, uses the active cell               |
| `originalSource`    | `string`  | Yes      | Original source code to compare against                                              |
| `newSource`         | `string`  | Yes      | New source code to compare with                                                      |
| `showActionButtons` | `boolean` | No       | Whether to show action buttons in the diff widget (default: `true`)                  |
| `notebookPath`      | `string`  | No       | Path to the notebook containing the cell. If not provided, uses the current notebook |
| `openDiff`          | `boolean` | No       | Whether to open the diff widget automatically (default: `true`)                      |

#### `jupyterlab-diff:unified-cell-diff` (Unified View)

| Argument            | Type      | Required | Description                                                                          |
| ------------------- | --------- | -------- | ------------------------------------------------------------------------------------ |
| `cellId`            | `string`  | No       | ID of the cell to show diff for. If not provided, uses the active cell               |
| `originalSource`    | `string`  | Yes      | Original source code to compare against                                              |
| `newSource`         | `string`  | Yes      | New source code to compare with                                                      |
| `showActionButtons` | `boolean` | No       | Whether to show action buttons for chunk acceptance (default: `true`)                |
| `allowInlineDiffs`  | `boolean` | No       | Whether to show inline diffs in the diff widget (default: `false`)                   |
| `notebookPath`      | `string`  | No       | Path to the notebook containing the cell. If not provided, uses the current notebook |

#### `jupyterlab-diff:split-file-diff` (Split File Diff)

| Argument         | Type     | Required | Description                                                   |
| ---------------- | -------- | -------- | ------------------------------------------------------------- |
| `filePath`       | `string` | No       | Path to the file to diff. Defaults to current file in editor. |
| `originalSource` | `string` | Yes      | Original source code to compare against                       |
| `newSource`      | `string` | Yes      | New source code to compare with                               |

The diff replaces the file editor while it is open. The right side is the file itself: you can edit it, and each change has a button to revert it. The diff closes when you click **Accept All** or **Reject All**, or when all the changes are reverted.

#### `jupyterlab-diff:unified-file-diff` (Unified File Diff)

| Argument            | Type      | Required | Description                                                           |
| ------------------- | --------- | -------- | --------------------------------------------------------------------- |
| `filePath`          | `string`  | No       | Path to the file to diff. Defaults to current file in editor.         |
| `originalSource`    | `string`  | Yes      | Original source code to compare against                               |
| `newSource`         | `string`  | Yes      | New source code to compare with                                       |
| `showActionButtons` | `boolean` | No       | Whether to show action buttons for chunk acceptance (default: `true`) |
| `allowInlineDiffs`  | `boolean` | No       | Whether to show inline diffs in the diff widget (default: `false`)    |

#### `jupyterlab-diff:notebook-diff` (Notebook Diff)

| Argument           | Type      | Required | Description                                                            |
| ------------------ | --------- | -------- | ---------------------------------------------------------------------- |
| `originalPath`     | `string`  | No       | Path to the original notebook                                          |
| `newPath`          | `string`  | No       | Path to the new notebook                                               |
| `originalNotebook` | `object`  | No       | Content of the original notebook. Takes precedence over `originalPath` |
| `newNotebook`      | `object`  | No       | Content of the new notebook. Takes precedence over `newPath`           |
| `hideUnchanged`    | `boolean` | No       | Whether to hide the unchanged cells and lines (default: `false`)       |
| `allowInlineDiffs` | `boolean` | No       | Whether to show inline diffs in the unified layout (default: `false`)  |
| `diffLayout`       | `string`  | No       | `split` or `unified` (default: `split`)                                |

If a side has no path or content, it is empty. Use this to show an added or a deleted notebook.

#### `jupyterlab-diff:file-diff` (Read-only File Diff)

| Argument         | Type      | Required | Description                                                        |
| ---------------- | --------- | -------- | ------------------------------------------------------------------ |
| `originalPath`   | `string`  | No       | Path to the original file                                          |
| `newPath`        | `string`  | No       | Path to the new file                                               |
| `originalSource` | `string`  | No       | Content of the original file. Takes precedence over `originalPath` |
| `newSource`      | `string`  | No       | Content of the new file. Takes precedence over `newPath`           |
| `diffLayout`     | `string`  | No       | `split` or `unified` (default: `split`)                            |
| `hideUnchanged`  | `boolean` | No       | Whether to hide the unchanged lines (default: `false`)             |

If a side has no path or content, it is empty. The syntax highlighting is based on `newPath`, or on `originalPath` if there is no `newPath`.

### Notebook Diff

The notebook diff opens in a new tab and shows the changes in a single read-only notebook.

The toolbar has a menu to switch between the `split` and `unified` layouts, and a checkbox to hide unchanged cells and lines. The file diff has the same toolbar.

Cells are matched by id, then by identical or similar source. Outputs are never trusted: HTML is sanitized and JavaScript does not run.

Limitations:

- A moved cell appears as a removed cell and an added cell.
- Relative links and images in both notebooks are resolved from the folder of the new notebook.
- There is no diff inside an output. For metadata, only the names of the changed keys are shown.
- If the two versions of a cell source have more than 500,000 characters in total, the cell shows a "Source changed" badge instead of a line diff.
- When unchanged cells are visible, JupyterLab renders large notebooks progressively. Hide the unchanged cells to see all the changes right away.
- nbformat 3 notebooks are not supported.
- There is no merge or conflict resolution.

### Use in Another Extension

Other extensions can use the notebook and file diff widgets, for example to show a git diff. Import them from `jupyterlab-diff/lib/notebook` and `jupyterlab-diff/lib/file`, not from the package root, which registers the plugins of this extension:

```typescript
import { MainAreaWidget } from '@jupyterlab/apputils';
import {
  addDiffToolbarItems,
  NotebookDiffWidget
} from 'jupyterlab-diff/lib/notebook';
import 'jupyterlab-diff/style/notebook.css';

const content = new NotebookDiffWidget({
  originalNotebook, // nbformat.INotebookContent, or null for an added notebook
  newNotebook, // nbformat.INotebookContent, or null for a deleted notebook
  rendermime,
  editorServices,
  editorExtensions,
  languages,
  hideUnchanged: true
});
const widget = new MainAreaWidget({ content });
addDiffToolbarItems(widget.toolbar, content, { unit: 'cells' });

// Update the notebooks and keep the scroll position
content.setNotebooks(originalNotebook, newNotebook, true);
```

The toolbar items set `content.diffLayout` and `content.hideUnchanged`. The `content.stateChanged` signal is emitted when either changes. You can use it to save the user's choice in a setting, for example.

To resolve relative links and images in the notebook, pass a `rendermime` with a resolver for the notebook path: `rendermime.clone({ resolver: new RenderMimeRegistry.UrlResolver({ path, contents }) })`.

`FileDiffWidget` works the same way. Import it from `jupyterlab-diff/lib/file`, and its styles from `jupyterlab-diff/style/file.css`. It takes `originalSource`, `newSource`, `mimeType`, `editorExtensions` and `languages`, and `setSources()` updates the diff.

`diffNotebooks()` computes the diff of two notebooks without creating a widget.

## Architecture

### Diff Strategies

The extension provides four diff viewing strategies:

- **Split diff** (`split-cell-diff`/`split-file-diff`): Uses CodeMirror's two-pane view. Displays original and modified code side-by-side in separate panels with diff highlighting. Can be used for both cell diffs and regular file diffs.

- **Unified diff** (`unified-cell-diff`/`unified-file-diff`): Uses CodeMirror's `unifiedMergeView`. Displays changes in a single unified view with added/removed lines clearly marked. Can be used for both cell diffs and regular file diffs.

- **Notebook diff** (`notebook-diff`): Matches the cells of two notebooks in the browser and shows the result in a read-only notebook. Changed sources use CodeMirror's `MergeView` (split) or `unifiedMergeView` (unified).

- **File diff** (`file-diff`): Shows the diff of two texts in read-only editors, with the same two layouts.

## Contributing

We welcome contributions from the community! To contribute:

- Fork the repository
- Make a development install of jupyterlab-diff
- Create a new branch
- Make your changes
- Submit a pull request
  For more details, check out our [CONTRIBUTING.md](https://github.com/jupyter-ai-contrib/jupyterlab-diff?tab=contributing-ov-file#contributing).

## Uninstall

To remove the extension, execute:

```bash
pip uninstall jupyterlab_diff
```

## Troubleshoot

To check the frontend extension is installed:

```bash
jupyter labextension list
```
