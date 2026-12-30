import {
  JupyterFrontEnd,
  JupyterFrontEndPlugin
} from '@jupyterlab/application';
import { ICellModel } from '@jupyterlab/cells';
import { INotebookTracker, NotebookPanel } from '@jupyterlab/notebook';
import { ITranslator, nullTranslator } from '@jupyterlab/translation';
import { FileEditor, IEditorTracker } from '@jupyterlab/fileeditor';
import { ICellFooterTracker } from 'jupyterlab-cell-input-footer';
import { DocumentRegistry, IDocumentWidget } from '@jupyterlab/docregistry';

import { diffIcon } from './icons';
import { IDiffWidgetOptions } from './widget';
import { createCodeMirrorSplitDiffWidget } from './diff/cell';
import {
  createUnifiedCellDiffView,
  UnifiedCellDiffManager
} from './diff/unified-cell';
import { SplitFileDiffManager } from './diff/split-file';
import { UnifiedFileDiffManager } from './diff/unified-file';
import {
  CodeMirrorEditor,
  IEditorExtensionRegistry,
  IEditorLanguageRegistry
} from '@jupyterlab/codemirror';
import { MainAreaWidget } from '@jupyterlab/apputils';
import { PathExt } from '@jupyterlab/coreutils';
import { IEditorServices } from '@jupyterlab/codeeditor';
import {
  IRenderMimeRegistry,
  RenderMimeRegistry
} from '@jupyterlab/rendermime';
import { IDisposable } from '@lumino/disposable';

/**
 * The translation namespace for the plugin.
 */
const TRANSLATION_NAMESPACE = 'jupyterlab-diff';

/**
 * The name of the file editor factory.
 */
const EDITOR_FACTORY = 'Editor';

/**
 * The active diff of each file, by document context. A file shows one diff at
 * a time.
 */
const fileDiffs = new WeakMap<DocumentRegistry.Context, IDisposable>();

/**
 * Find a notebook by path using the notebook tracker
 */
export function findNotebook(
  notebookTracker: INotebookTracker,
  notebookPath?: string
): NotebookPanel | null {
  const notebook = notebookTracker.find(
    widget => widget.context.path === notebookPath
  );

  return notebook ?? notebookTracker.currentWidget;
}

/**
 * Find a cell in a notebook by ID or return the active cell
 */
export function findCell(
  notebook: NotebookPanel,
  cellId?: string
): ICellModel | null {
  const notebookWidget = notebook.content;
  const model = notebookWidget.model;

  let cell = notebookWidget.activeCell?.model;
  if (cellId && model) {
    for (let i = 0; i < model.cells.length; i++) {
      const c = model.cells.get(i);
      if (c.id === cellId) {
        cell = c;
        break;
      }
    }
  }

  return cell ?? null;
}

/**
 * Registry for notebook-level diff managers
 */
const notebookDiffRegistry = new Map<string, UnifiedCellDiffManager[]>();

let registerCellManager = (
  notebookId: string,
  manager: UnifiedCellDiffManager
): void => {
  if (!notebookDiffRegistry.has(notebookId)) {
    notebookDiffRegistry.set(notebookId, []);
  }
  notebookDiffRegistry.get(notebookId)!.push(manager);

  originalManager(notebookId, manager);
};

function getNotebookManagers(notebookId: string) {
  return notebookDiffRegistry.get(notebookId) || [];
}

function clearNotebookManagers(notebookId: string) {
  notebookDiffRegistry.delete(notebookId);
}

/**
 * Remove the manager from the notebook diff registry
 */
function originalManager(notebookId: string, manager: UnifiedCellDiffManager) {
  const originalDispose = manager.dispose.bind(manager);
  manager.dispose = () => {
    originalDispose();
    const list = notebookDiffRegistry.get(notebookId) ?? [];
    notebookDiffRegistry.set(
      notebookId,
      list.filter(m => m !== manager)
    );
  };
}

/**
 * Open a file in the file editor. Without a path, get the current widget if it
 * is a file editor
 */
async function findFileEditor(
  app: JupyterFrontEnd,
  editorTracker: IEditorTracker,
  filePath?: string
): Promise<IDocumentWidget<FileEditor> | null> {
  let fileEditorWidget: IDocumentWidget<FileEditor> | null | undefined = null;
  if (filePath) {
    // Without the factory, a CSV or JSON file opens in its viewer.
    fileEditorWidget = await app.commands.execute('docmanager:open', {
      path: filePath,
      factory: EDITOR_FACTORY
    });
  } else if (editorTracker.currentWidget === app.shell.currentWidget) {
    // The tracker still returns the last file editor when another widget is
    // current.
    fileEditorWidget = editorTracker.currentWidget;
  }
  await fileEditorWidget?.revealed;
  return fileEditorWidget ?? null;
}

/**
 * Whether a file cannot be saved. JupyterLab 4.6 and earlier do not set the
 * read-only flag of the model for such a file.
 */
function isReadOnly(context: DocumentRegistry.Context): boolean {
  return context.model.readOnly || context.contentsModel?.writable === false;
}

/**
 * Split cell diff plugin - shows side-by-side comparison
 */
const splitCellDiffPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyterlab-diff:split-cell-diff-plugin',
  description: 'Show cell diff using side-by-side split view',
  requires: [ICellFooterTracker, INotebookTracker],
  optional: [ITranslator],
  autoStart: true,
  activate: async (
    app: JupyterFrontEnd,
    cellFooterTracker: ICellFooterTracker,
    notebookTracker: INotebookTracker,
    translator: ITranslator | null
  ) => {
    const { commands } = app;
    const trans = (translator ?? nullTranslator).load(TRANSLATION_NAMESPACE);

    commands.addCommand('jupyterlab-diff:split-cell-diff', {
      label: trans.__('Show Cell Diff (Split View)'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            cellId: {
              type: 'string',
              description: trans.__('ID of the cell to show diff for')
            },
            originalSource: {
              type: 'string',
              description: trans.__('Original source code to compare against')
            },
            newSource: {
              type: 'string',
              description: trans.__('New source code to compare with')
            },
            showActionButtons: {
              type: 'boolean',
              description: trans.__(
                'Whether to show action buttons in the diff widget'
              )
            },
            notebookPath: {
              type: 'string',
              description: trans.__('Path to the notebook containing the cell')
            },
            openDiff: {
              type: 'boolean',
              description: trans.__(
                'Whether to open the diff widget automatically'
              )
            }
          },
          required: ['originalSource', 'newSource']
        }
      },
      execute: async (args: any = {}) => {
        const {
          cellId,
          showActionButtons = true,
          notebookPath,
          openDiff = true
        } = args;

        const originalSource = args.originalSource ?? null;
        const newSource = args.newSource ?? null;

        if (originalSource === null || newSource === null) {
          console.error(
            trans.__('Missing required arguments: originalSource and newSource')
          );
          return;
        }

        const currentNotebook = findNotebook(notebookTracker, notebookPath);
        if (!currentNotebook) {
          return;
        }

        const cell = findCell(currentNotebook, cellId);
        if (!cell) {
          console.error(
            trans.__(
              'Missing required arguments: cellId (or no active cell found)'
            )
          );
          return;
        }

        const footer = cellFooterTracker.getFooter(cell.id);
        if (!footer) {
          console.error(trans.__('Footer not found for cell %1', cell.id));
          return;
        }

        const options: IDiffWidgetOptions = {
          cell,
          cellFooterTracker,
          originalSource,
          newSource,
          showActionButtons,
          openDiff,
          trans
        };

        await createCodeMirrorSplitDiffWidget(options);
      }
    });
  }
};

/**
 * Unified cell diff plugin
 */
const unifiedCellDiffPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyterlab-diff:unified-cell-diff-plugin',
  description: 'Show cell diff using unified view',
  requires: [ICellFooterTracker, INotebookTracker],
  optional: [ITranslator],
  autoStart: true,
  activate: async (
    app: JupyterFrontEnd,
    cellFooterTracker: ICellFooterTracker,
    notebookTracker: INotebookTracker,
    translator: ITranslator | null
  ) => {
    const { commands } = app;
    const trans = (translator ?? nullTranslator).load(TRANSLATION_NAMESPACE);

    // Track active unified diff managers to avoid creating duplicates
    const cellDiffManagers = new Map<string, UnifiedCellDiffManager>();

    commands.addCommand('jupyterlab-diff:unified-cell-diff', {
      label: trans.__('Show Cell Diff (Unified)'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            cellId: {
              type: 'string',
              description: trans.__('ID of the cell to show diff for')
            },
            originalSource: {
              type: 'string',
              description: trans.__('Original source code to compare against')
            },
            newSource: {
              type: 'string',
              description: trans.__('New source code to compare with')
            },
            showActionButtons: {
              type: 'boolean',
              description: trans.__(
                'Whether to show action buttons for chunk acceptance'
              )
            },
            allowInlineDiffs: {
              type: 'boolean',
              description: trans.__(
                'Enable inline diffs (true) or disable (false)'
              )
            },
            notebookPath: {
              type: 'string',
              description: trans.__('Path to the notebook containing the cell')
            }
          },
          required: ['originalSource', 'newSource']
        }
      },
      execute: async (args: any = {}) => {
        const {
          cellId,
          showActionButtons = true,
          allowInlineDiffs = false,
          notebookPath
        } = args;

        const originalSource = args.originalSource ?? null;
        const newSource = args.newSource ?? null;

        if (originalSource === null || newSource === null) {
          console.error(
            trans.__('Missing required arguments: originalSource and newSource')
          );
          return;
        }

        const currentNotebook = findNotebook(notebookTracker, notebookPath);
        if (!currentNotebook) {
          return;
        }

        const cell = findCell(currentNotebook, cellId);
        if (!cell) {
          console.error(
            trans.__(
              'Missing required arguments: cellId (or no active cell found)'
            )
          );
          return;
        }

        // Get the cell widget that corresponds to the found cell
        const cellWidget = currentNotebook.content.widgets.find(
          widget => widget.model.id === cell.id
        );
        if (!cellWidget || !cellWidget.editor) {
          console.error(trans.__('No editor found for cell %1', cell.id));
          return;
        }

        // Dispose any existing manager for this cell
        const existingManager = cellDiffManagers.get(cell.id);
        if (existingManager && !existingManager.isDisposed) {
          existingManager.dispose();
        }

        // Create a new manager
        const manager = await createUnifiedCellDiffView({
          cell: cellWidget,
          editor: cellWidget.editor as CodeMirrorEditor,
          cellFooterTracker,
          originalSource,
          newSource,
          showActionButtons,
          allowInlineDiffs,
          trans
        });
        cellDiffManagers.set(cell.id, manager);

        registerCellManager(currentNotebook.id, manager);
      }
    });
    notebookTracker.widgetAdded.connect((sender, notebookPanel) => {
      const notebookId = notebookPanel.id;

      let floatingPanel: HTMLElement | null = null;

      function createFloatingPanel(): HTMLElement {
        const panel = document.createElement('div');
        panel.classList.add('jp-unified-diff-floating-panel');

        const acceptButton = document.createElement('button');
        acceptButton.classList.add('jp-merge-accept-button');
        acceptButton.textContent = 'Accept All';
        acceptButton.title = trans.__('Accept all changes in this notebook');
        acceptButton.onclick = () => {
          getNotebookManagers(notebookId).forEach(m => m.acceptAll());
          updateFloatingPanel();
        };

        const rejectButton = document.createElement('button');
        rejectButton.classList.add('jp-merge-reject-button');
        rejectButton.textContent = 'Reject All';
        rejectButton.title = trans.__('Reject all changes in this notebook');
        rejectButton.onclick = () => {
          getNotebookManagers(notebookId).forEach(m => m.rejectAll());
          updateFloatingPanel();
        };

        panel.appendChild(acceptButton);
        panel.appendChild(rejectButton);
        return panel;
      }

      function updateFloatingPanel(): void {
        const managers = getNotebookManagers(notebookId);
        const pendingManagers = managers.filter(m => m.hasPendingChanges());

        if (pendingManagers.length < 2) {
          if (floatingPanel && floatingPanel.parentElement) {
            floatingPanel.parentElement.removeChild(floatingPanel);
          }
          floatingPanel = null;
          return;
        }

        if (!floatingPanel) {
          floatingPanel = createFloatingPanel();
          notebookPanel.node.appendChild(floatingPanel);
        }
      }

      notebookPanel.disposed.connect(() => {
        clearNotebookManagers(notebookId);
        if (floatingPanel && floatingPanel.parentElement) {
          floatingPanel.parentElement.removeChild(floatingPanel);
        }
        floatingPanel = null;
      });

      notebookPanel.node.addEventListener('diff-updated', updateFloatingPanel);

      const originalRegister = registerCellManager;
      registerCellManager = (nid: string, manager: UnifiedCellDiffManager) => {
        originalRegister(nid, manager);
        const event = new Event('diff-updated');
        notebookPanel.node.dispatchEvent(event);
      };
    });
  }
};

/**
 * Unified file diff plugin
 */
const unifiedFileDiffPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyterlab-diff:unified-file-diff-plugin',
  description: 'Show file diff using unified view',
  requires: [IEditorTracker],
  optional: [ITranslator],
  autoStart: true,
  activate: async (
    app: JupyterFrontEnd,
    editorTracker: IEditorTracker,
    translator: ITranslator | null
  ) => {
    const { commands } = app;
    const trans = (translator ?? nullTranslator).load(TRANSLATION_NAMESPACE);

    commands.addCommand('jupyterlab-diff:unified-file-diff', {
      label: trans.__('Diff File (Unified)'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            filePath: {
              type: 'string',
              description: trans.__(
                'Path to the file to diff. Defaults to current file in editor.'
              )
            },
            originalSource: {
              type: 'string',
              description: trans.__('Original source code to compare against')
            },
            newSource: {
              type: 'string',
              description: trans.__('New source code to compare with')
            },
            showActionButtons: {
              type: 'boolean',
              description: trans.__(
                'Whether to show action buttons for chunk acceptance. Defaults to true.'
              )
            },
            allowInlineDiffs: {
              type: 'boolean',
              description: trans.__(
                'Enable inline diffs (true) or disable (false)'
              )
            }
          },
          required: ['originalSource', 'newSource']
        }
      },
      execute: async (args: any = {}) => {
        const {
          filePath,
          showActionButtons = true,
          allowInlineDiffs = false
        } = args;

        const originalSource = args.originalSource ?? null;
        const newSource = args.newSource ?? null;

        if (originalSource === null || newSource === null) {
          console.error(
            trans.__('Missing required arguments: originalSource and newSource')
          );
          return;
        }

        const fileEditorWidget = await findFileEditor(
          app,
          editorTracker,
          filePath
        );
        if (!fileEditorWidget) {
          console.error(trans.__('No editor found for the file'));
          return;
        }

        // Try to get the editor from the file editor widget
        const editor = fileEditorWidget.content.editor as CodeMirrorEditor;
        if (!editor) {
          console.error(trans.__('No code editor found in the file widget'));
          return;
        }

        const { context } = fileEditorWidget;
        if (isReadOnly(context)) {
          console.error(trans.__('The file %1 is read-only', context.path));
          return;
        }

        // Dispose any existing diff for this file
        fileDiffs.get(context)?.dispose();

        // Create the manager without an await, so that another diff command
        // for this file cannot run before the registration.
        fileDiffs.set(
          context,
          new UnifiedFileDiffManager({
            editor,
            fileEditorWidget,
            originalSource,
            newSource,
            showActionButtons,
            allowInlineDiffs,
            trans
          })
        );
      }
    });
  }
};

/**
 * Split file diff plugin
 */
const splitFileDiffPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyterlab-diff:split-file-diff-plugin',
  description: 'Show file diff using side-by-side split view',
  requires: [IEditorTracker, IEditorExtensionRegistry, IEditorLanguageRegistry],
  optional: [ITranslator],
  autoStart: true,
  activate: async (
    app: JupyterFrontEnd,
    editorTracker: IEditorTracker,
    editorExtensions: IEditorExtensionRegistry,
    languages: IEditorLanguageRegistry,
    translator: ITranslator | null
  ) => {
    const { commands } = app;
    const trans = (translator ?? nullTranslator).load(TRANSLATION_NAMESPACE);

    commands.addCommand('jupyterlab-diff:split-file-diff', {
      label: trans.__('Diff File (Split View)'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            filePath: {
              type: 'string',
              description: trans.__(
                'Path to the file to diff. Defaults to current file in editor.'
              )
            },
            originalSource: {
              type: 'string',
              description: trans.__('Original source code to compare against')
            },
            newSource: {
              type: 'string',
              description: trans.__('New source code to compare with')
            }
          },
          required: ['originalSource', 'newSource']
        }
      },
      execute: async (args: any = {}) => {
        const originalSource = args.originalSource ?? null;
        const newSource = args.newSource ?? null;

        if (originalSource === null || newSource === null) {
          console.error(
            trans.__('Missing required arguments: originalSource and newSource')
          );
          return;
        }

        const fileEditorWidget = await findFileEditor(
          app,
          editorTracker,
          args.filePath
        );
        if (!fileEditorWidget) {
          console.error(trans.__('No editor found for the file'));
          return;
        }

        const { context } = fileEditorWidget;
        if (isReadOnly(context)) {
          console.error(trans.__('The file %1 is read-only', context.path));
          return;
        }

        fileDiffs.get(context)?.dispose();
        fileDiffs.set(
          context,
          new SplitFileDiffManager({
            fileEditorWidget,
            originalSource,
            newSource,
            editorExtensions,
            languages,
            translator: translator ?? undefined
          })
        );
      }
    });
  }
};

/**
 * Notebook and file diff plugin
 */
const notebookDiffPlugin: JupyterFrontEndPlugin<void> = {
  id: 'jupyterlab-diff:notebook-diff-plugin',
  description: 'Show notebook and file diffs in read-only views',
  requires: [
    IRenderMimeRegistry,
    IEditorServices,
    IEditorExtensionRegistry,
    IEditorLanguageRegistry
  ],
  optional: [ITranslator],
  autoStart: true,
  activate: (
    app: JupyterFrontEnd,
    rendermime: IRenderMimeRegistry,
    editorServices: IEditorServices,
    editorExtensions: IEditorExtensionRegistry,
    languages: IEditorLanguageRegistry,
    translator: ITranslator | null
  ) => {
    const { commands, serviceManager, shell } = app;
    const trans = (translator ?? nullTranslator).load(TRANSLATION_NAMESPACE);
    const diffLayoutArg = {
      type: 'string',
      enum: ['split', 'unified'],
      description: trans.__(
        "The layout of the diff: 'split' or 'unified'. Defaults to 'split'."
      )
    };
    commands.addCommand('jupyterlab-diff:notebook-diff', {
      label: trans.__('Show Notebook Diff'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            originalPath: {
              type: 'string',
              description: trans.__('Path to the original notebook')
            },
            newPath: {
              type: 'string',
              description: trans.__('Path to the new notebook')
            },
            originalNotebook: {
              type: 'object',
              description: trans.__(
                'Content of the original notebook. Takes precedence over originalPath.'
              )
            },
            newNotebook: {
              type: 'object',
              description: trans.__(
                'Content of the new notebook. Takes precedence over newPath.'
              )
            },
            hideUnchanged: {
              type: 'boolean',
              description: trans.__(
                'Whether to hide the unchanged cells and lines. Defaults to false.'
              )
            },
            allowInlineDiffs: {
              type: 'boolean',
              description: trans.__(
                'Enable inline diffs (true) or disable (false)'
              )
            },
            diffLayout: diffLayoutArg
          }
        }
      },
      execute: async (args: any = {}) => {
        const load = async (path?: string) => {
          if (!path) {
            return null;
          }
          // Without the type and format, JupyterLite can return a string.
          const { content } = await serviceManager.contents.get(path, {
            content: true,
            type: 'notebook',
            format: 'json'
          });
          return content;
        };

        const path = args.newPath ?? args.originalPath;
        const { NotebookDiffWidget, addDiffToolbarItems } = await import(
          './notebook'
        );
        const content = new NotebookDiffWidget({
          originalNotebook:
            args.originalNotebook ?? (await load(args.originalPath)),
          newNotebook: args.newNotebook ?? (await load(args.newPath)),
          // Resolve relative links and images from the notebook path.
          rendermime: path
            ? rendermime.clone({
                resolver: new RenderMimeRegistry.UrlResolver({
                  path,
                  contents: serviceManager.contents
                })
              })
            : rendermime,
          editorServices,
          editorExtensions,
          languages,
          diffLayout: args.diffLayout ?? 'split',
          hideUnchanged: args.hideUnchanged ?? false,
          allowInlineDiffs: args.allowInlineDiffs ?? false,
          translator: translator ?? undefined
        });
        const widget = new MainAreaWidget({ content });
        addDiffToolbarItems(widget.toolbar, content, {
          unit: 'cells',
          translator: translator ?? undefined
        });
        widget.title.label = path
          ? trans.__('Diff: %1', PathExt.basename(path))
          : trans.__('Notebook Diff');
        widget.title.caption = path ?? '';
        widget.title.icon = diffIcon;
        shell.add(widget, 'main');
        return widget;
      }
    });

    commands.addCommand('jupyterlab-diff:file-diff', {
      label: trans.__('Show File Diff'),
      describedBy: {
        args: {
          type: 'object',
          properties: {
            originalPath: {
              type: 'string',
              description: trans.__('Path to the original file')
            },
            newPath: {
              type: 'string',
              description: trans.__('Path to the new file')
            },
            originalSource: {
              type: 'string',
              description: trans.__(
                'Content of the original file. Takes precedence over originalPath.'
              )
            },
            newSource: {
              type: 'string',
              description: trans.__(
                'Content of the new file. Takes precedence over newPath.'
              )
            },
            diffLayout: diffLayoutArg,
            hideUnchanged: {
              type: 'boolean',
              description: trans.__(
                'Whether to hide the unchanged lines. Defaults to false.'
              )
            }
          }
        }
      },
      execute: async (args: any = {}) => {
        const load = async (path?: string): Promise<string> => {
          if (!path) {
            return '';
          }
          // Without the `file` type, the content of a notebook is an object.
          const { content } = await serviceManager.contents.get(path, {
            content: true,
            type: 'file',
            format: 'text'
          });
          return content;
        };

        const path = args.newPath ?? args.originalPath;
        const { FileDiffWidget, addDiffToolbarItems } = await import('./file');
        const content = new FileDiffWidget({
          originalSource:
            args.originalSource ?? (await load(args.originalPath)),
          newSource: args.newSource ?? (await load(args.newPath)),
          mimeType: editorServices.mimeTypeService.getMimeTypeByFilePath(
            path ?? ''
          ),
          editorExtensions,
          languages,
          diffLayout: args.diffLayout ?? 'split',
          hideUnchanged: args.hideUnchanged ?? false,
          translator: translator ?? undefined
        });
        const widget = new MainAreaWidget({ content });
        addDiffToolbarItems(widget.toolbar, content, {
          unit: 'lines',
          translator: translator ?? undefined
        });
        widget.title.label = path
          ? trans.__('Diff: %1', PathExt.basename(path))
          : trans.__('File Diff');
        widget.title.caption = path ?? '';
        widget.title.icon = diffIcon;
        shell.add(widget, 'main');
        return widget;
      }
    });
  }
};

export default [
  notebookDiffPlugin,
  splitCellDiffPlugin,
  splitFileDiffPlugin,
  unifiedCellDiffPlugin,
  unifiedFileDiffPlugin
];
