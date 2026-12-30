import type { ISharedText } from '@jupyter/ydoc';
import {
  IEditorExtensionRegistry,
  IEditorLanguageRegistry
} from '@jupyterlab/codemirror';
import { IDocumentWidget } from '@jupyterlab/docregistry';
import { FileEditor } from '@jupyterlab/fileeditor';
import {
  ITranslator,
  nullTranslator,
  TranslationBundle
} from '@jupyterlab/translation';
import {
  checkIcon,
  Toolbar,
  ToolbarButton,
  undoIcon
} from '@jupyterlab/ui-components';
import { IDisposable } from '@lumino/disposable';
import { Signal } from '@lumino/signaling';
import { StackedLayout, Widget } from '@lumino/widgets';
import { SourceDiff } from './source';
import { normalizeLineEndings, replaceSource } from './utils';

/**
 * The class name added to the split diff of a file editor.
 */
const SPLIT_FILE_DIFF_CLASS = 'jp-SplitFileDiff';

/**
 * The class name added to the button that rejects all the changes.
 */
const REJECT_ALL_CLASS = 'jp-SplitFileDiff-rejectAll';

/**
 * The class name added to the button that accepts all the changes.
 */
const ACCEPT_ALL_CLASS = 'jp-SplitFileDiff-acceptAll';

/**
 * Options for showing a split diff in a file editor
 */
export interface ISplitFileDiffOptions {
  /**
   * The file editor widget (IDocumentWidget containing the editor)
   */
  fileEditorWidget: IDocumentWidget<FileEditor>;

  /**
   * The original source code
   */
  originalSource: string;

  /**
   * The new/modified source code
   */
  newSource: string;

  /**
   * The editor extension registry
   */
  editorExtensions: IEditorExtensionRegistry;

  /**
   * The editor language registry
   */
  languages: IEditorLanguageRegistry;

  /**
   * The application translator
   */
  translator?: ITranslator;
}

/**
 * Manages a split file diff. The diff replaces the file editor, and its new
 * side is the file itself.
 */
export class SplitFileDiffManager implements IDisposable {
  /**
   * Construct a new SplitFileDiffManager
   */
  constructor(options: ISplitFileDiffOptions) {
    const { fileEditorWidget, translator } = options;
    const originalSource = normalizeLineEndings(options.originalSource);
    const newSource = normalizeLineEndings(options.newSource);
    const fileEditor = fileEditorWidget.content;
    const sharedModel = fileEditor.model.sharedModel;
    this._fileEditorWidget = fileEditorWidget;
    this._originalSource = originalSource;
    this._trans = (translator ?? nullTranslator).load('jupyterlab-diff');

    replaceSource(sharedModel, newSource);
    this._sourceDiff = new SourceDiff({
      originalSource,
      newSource,
      sharedModel,
      mimeType: fileEditor.model.mimeType,
      diffLayout: 'split',
      collapseUnchanged: false,
      inline: false,
      editorConfig: { lineNumbers: true, scrollPastEnd: false },
      editorExtensions: options.editorExtensions,
      languages: options.languages,
      translator
    });
    this._sourceDiff.addClass(SPLIT_FILE_DIFF_CLASS);

    const layout = fileEditor.layout as StackedLayout;
    this._editorWidget = layout.widgets[0];
    this._editorWidget.hide();
    layout.addWidget(this._sourceDiff);
    this._addToolbarButtons();

    sharedModel.changed.connect(this._onSourceChanged, this);
    fileEditorWidget.disposed.connect(this.dispose, this);
  }

  /**
   * Whether the manager is disposed
   */
  get isDisposed(): boolean {
    return this._isDisposed;
  }

  /**
   * Accept all changes: keep the document as it is
   */
  acceptAll(): void {
    this.dispose();
  }

  /**
   * Reject all changes: set the document back to the original source
   */
  rejectAll(): void {
    replaceSource(
      this._fileEditorWidget.content.model.sharedModel,
      this._originalSource
    );
    this.dispose();
  }

  /**
   * Dispose of the manager: remove the diff and show the editor again
   */
  dispose(): void {
    if (this._isDisposed) {
      return;
    }
    this._isDisposed = true;
    Signal.disconnectReceiver(this);
    this._removeToolbarButtons();
    this._sourceDiff.dispose();
    if (!this._editorWidget.isDisposed) {
      this._editorWidget.show();
    }
  }

  /**
   * Close the diff when no changes are left in the document
   */
  private _onSourceChanged(sharedModel: ISharedText): void {
    // The editor that made the change is still updating: destroy it later.
    void Promise.resolve().then(() => {
      if (
        !this._isDisposed &&
        sharedModel.getSource() === this._originalSource
      ) {
        this.dispose();
      }
    });
  }

  /**
   * Add the buttons to the toolbar of the file editor
   */
  private _addToolbarButtons(): void {
    const toolbar = this._fileEditorWidget.toolbar;
    this._toolbarHidden = toolbar.node.hidden;
    toolbar.node.hidden = false;

    const rejectAllButton = new ToolbarButton({
      icon: undoIcon,
      label: this._trans.__('Reject All'),
      tooltip: this._trans.__('Reject all changes'),
      className: REJECT_ALL_CLASS,
      onClick: () => this.rejectAll()
    });
    const acceptAllButton = new ToolbarButton({
      icon: checkIcon,
      label: this._trans.__('Accept All'),
      tooltip: this._trans.__('Accept all changes'),
      className: ACCEPT_ALL_CLASS,
      onClick: () => this.acceptAll()
    });
    this._toolbarItems = [
      Toolbar.createSpacerItem(),
      rejectAllButton,
      acceptAllButton
    ];
    toolbar.addItem('diff-spacer', this._toolbarItems[0]);
    toolbar.addItem('reject-all-diff', rejectAllButton);
    toolbar.addItem('accept-all-diff', acceptAllButton);
  }

  /**
   * Remove the buttons from the toolbar of the file editor
   */
  private _removeToolbarButtons(): void {
    this._toolbarItems.forEach(item => item.dispose());
    this._toolbarItems = [];
    this._fileEditorWidget.toolbar.node.hidden = this._toolbarHidden;
  }

  private _editorWidget: Widget;
  private _fileEditorWidget: IDocumentWidget<FileEditor>;
  private _isDisposed = false;
  private _originalSource: string;
  private _sourceDiff: SourceDiff;
  private _toolbarHidden = false;
  private _toolbarItems: Widget[] = [];
  private _trans: TranslationBundle;
}
