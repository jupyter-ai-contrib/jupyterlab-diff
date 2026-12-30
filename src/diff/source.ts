import { MergeView, unifiedMergeView } from '@codemirror/merge';
import { EditorState, Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import type { ISharedText } from '@jupyter/ydoc';
import { CodeEditor } from '@jupyterlab/codeeditor';
import {
  IEditorExtensionRegistry,
  IEditorLanguage,
  IEditorLanguageRegistry,
  IExtensionsHandler
} from '@jupyterlab/codemirror';
import {
  ITranslator,
  nullTranslator,
  TranslationBundle
} from '@jupyterlab/translation';
import { undoIcon } from '@jupyterlab/ui-components';
import { Widget } from '@lumino/widgets';
import { DIFF_CONFIG, DiffLayout } from './config';

/**
 * The class name added to a source diff.
 */
const SOURCE_DIFF_CLASS = 'jp-SourceDiff';

/**
 * The class name added to a source diff in the split layout.
 */
const SPLIT_CLASS = 'jp-mod-split';

/**
 * The class name added to the button that reverts a change.
 */
const REVERT_CLASS = 'jp-SourceDiff-revert';

/**
 * The diff of two sources: side-by-side editors in the split layout, a single
 * editor in the unified layout. The editors are read-only, except the new side
 * of the split layout when it shows a document.
 */
export class SourceDiff extends Widget {
  /**
   * Construct a new source diff.
   */
  constructor(options: SourceDiff.IOptions) {
    super();
    this.addClass(SOURCE_DIFF_CLASS);
    this._options = options;
    this._diffLayout = options.diffLayout;
    this._trans = (options.translator ?? nullTranslator).load(
      'jupyterlab-diff'
    );
    // A merge view built in a detached node aligns its sides on attach.
    this._build();
    this._loadLanguages();
  }

  /**
   * The layout of the diff. Changing it rebuilds the view.
   */
  get diffLayout(): DiffLayout {
    return this._diffLayout;
  }
  set diffLayout(value: DiffLayout) {
    if (this.isDisposed || this._diffLayout === value) {
      return;
    }
    this._diffLayout = value;
    this._build();
  }

  /**
   * The editor of the new source.
   */
  get newView(): EditorView | null {
    return this._view instanceof MergeView ? this._view.b : this._view;
  }

  /**
   * The editors of the view: the two sides, or the unified editor.
   */
  private get _editors(): EditorView[] {
    const view = this._view;
    if (view instanceof MergeView) {
      return [view.a, view.b];
    }
    return view ? [view] : [];
  }

  /**
   * Dispose of the resources held by the widget.
   */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this._destroy();
    super.dispose();
  }

  /**
   * Rebuild the view once the languages of both sides are loaded. The unified
   * layout only highlights deleted lines if the language is available when the
   * editor is built. The user can already be using the editors: they keep
   * their selection, scroll position and focus.
   */
  private _loadLanguages(): void {
    const { languages, mimeType, originalMimeType } = this._options;
    const pending = [mimeType, originalMimeType ?? mimeType]
      .map(mime => languages.findByMIME(mime))
      .filter((spec): spec is IEditorLanguage => !!spec && !spec.support);
    if (pending.length === 0) {
      return;
    }
    Promise.all(pending.map(spec => languages.getLanguage(spec)))
      .then(() => {
        if (this.isDisposed) {
          return;
        }
        const states = this._editors.map(view => ({
          selection: view.state.selection,
          left: view.scrollDOM.scrollLeft,
          top: view.scrollDOM.scrollTop,
          focused: view.hasFocus
        }));
        this._build();
        this._editors.forEach((view, index) => {
          const { selection, left, top, focused } = states[index];
          view.dispatch({ selection });
          view.scrollDOM.scrollTo(left, top);
          if (focused) {
            view.focus();
          }
        });
      })
      .catch(reason => {
        console.error('Failed to load the language of a diff.', reason);
      });
  }

  /**
   * Build the view for the current layout.
   */
  private _build(): void {
    this._destroy();
    const options = this._options;
    const split = this._diffLayout === 'split';
    const collapseUnchanged = options.collapseUnchanged ? {} : undefined;
    const newSource = options.sharedModel?.getSource() ?? options.newSource;
    this.toggleClass(SPLIT_CLASS, split);
    if (split) {
      const revert = !!options.sharedModel;
      // The merge view can miss the first measure of a side, for example when
      // a cell scrolls into view. This leaves an empty band in the other side:
      // align the two sides again. This is done one time for each side,
      // because more alignments can alternate without end.
      const measured = new Set<EditorView>();
      const align = EditorView.updateListener.of(update => {
        const view = this._view;
        if (
          update.heightChanged &&
          update.transactions.length === 0 &&
          view instanceof MergeView &&
          !measured.has(update.view)
        ) {
          measured.add(update.view);
          view.reconfigure({});
        }
      });
      this._view = new MergeView({
        a: {
          doc: options.originalSource,
          extensions: [
            this._extensions(
              options.originalSource,
              options.originalMimeType ?? options.mimeType,
              this._trans.__('Original version')
            ),
            align
          ]
        },
        b: {
          doc: newSource,
          extensions: [
            this._extensions(
              newSource,
              options.mimeType,
              this._trans.__('New version'),
              options.sharedModel
            ),
            align
          ]
        },
        parent: this.node,
        revertControls: revert ? 'a-to-b' : undefined,
        renderRevertControl: revert ? () => this._revertControl() : undefined,
        gutter: true,
        highlightChanges: true,
        collapseUnchanged,
        diffConfig: DIFF_CONFIG
      });
    } else {
      this._view = new EditorView({
        parent: this.node,
        state: EditorState.create({
          doc: newSource,
          extensions: [
            this._extensions(
              newSource,
              options.mimeType,
              this._trans.__('Unified diff')
            ),
            unifiedMergeView({
              original: options.originalSource,
              gutter: true,
              highlightChanges: true,
              mergeControls: false,
              allowInlineDiffs: options.allowInlineDiffs ?? false,
              collapseUnchanged,
              diffConfig: DIFF_CONFIG
            })
          ]
        })
      });
    }
  }

  /**
   * Create the button that reverts a change in the document.
   */
  private _revertControl(): HTMLElement {
    const button = document.createElement('button');
    button.className = REVERT_CLASS;
    button.title = this._trans.__('Revert this change');
    button.setAttribute('aria-label', button.title);
    button.appendChild(undoIcon.element({ tag: 'span', elementSize: 'small' }));
    // The merge view reverts on mousedown. A click from the keyboard, and from
    // some assistive technologies, comes without a mousedown.
    let pressed = false;
    button.addEventListener('mousedown', () => {
      pressed = true;
    });
    button.addEventListener('keydown', () => {
      pressed = false;
    });
    button.addEventListener('click', () => {
      if (!pressed) {
        button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
      pressed = false;
    });
    return button;
  }

  /**
   * Get the extensions of a JupyterLab editor for one side.
   *
   * @param sharedModel The document to show and edit. Without it, the editor
   * is read-only.
   */
  private _extensions(
    source: string,
    mimeType: string,
    label: string,
    sharedModel?: ISharedText
  ): Extension {
    const { editorConfig, editorExtensions, inline, languages } = this._options;
    // The shared model binding reads the editor model.
    const model = new CodeEditor.Model({ mimeType, sharedModel });
    if (!sharedModel) {
      model.sharedModel.setSource(source);
    }
    const handler = editorExtensions.createNew({
      model,
      inline,
      config: {
        ...editorConfig,
        readOnly: !sharedModel,
        // Without wrapping, each side would scroll horizontally on its own.
        ...(this._diffLayout === 'split' ? { lineWrap: true } : {})
      }
    });
    this._models.push(model);
    this._handlers.push(handler);
    return [
      handler.getInitialExtensions(),
      languages.findByMIME(mimeType)?.support ?? [],
      // Some commands still change a read-only editor, for example a tab.
      sharedModel ? [] : EditorState.changeFilter.of(() => false),
      EditorState.phrases.of({
        '$ unchanged lines': this._trans.__('$ unchanged lines')
      }),
      EditorView.contentAttributes.of({ 'aria-label': label })
    ];
  }

  /**
   * Destroy the view, its extension handlers and its models.
   */
  private _destroy(): void {
    this._view?.destroy();
    this._view = null;
    this._handlers.forEach(handler => handler.dispose());
    this._models.forEach(model => model.dispose());
    this._handlers = [];
    this._models = [];
  }

  private _diffLayout: DiffLayout;
  private _handlers: IExtensionsHandler[] = [];
  private _models: CodeEditor.IModel[] = [];
  private _options: SourceDiff.IOptions;
  private _trans: TranslationBundle;
  private _view: MergeView | EditorView | null = null;
}

/**
 * A namespace for `SourceDiff` statics.
 */
export namespace SourceDiff {
  /**
   * The options to create a source diff.
   */
  export interface IOptions {
    /**
     * The original source.
     */
    originalSource: string;

    /**
     * The new source.
     */
    newSource: string;

    /**
     * The document to show as the new side of the split layout, instead of
     * `newSource`. Its editor is editable, and each change has a button to
     * revert it.
     */
    sharedModel?: ISharedText;

    /**
     * The MIME type of the new source.
     */
    mimeType: string;

    /**
     * The MIME type of the original source, in the split layout. Defaults to
     * `mimeType`.
     */
    originalMimeType?: string;

    /**
     * The layout of the diff.
     */
    diffLayout: DiffLayout;

    /**
     * Whether to fold the unchanged lines.
     */
    collapseUnchanged: boolean;

    /**
     * Whether the editors are inline, as in a cell.
     */
    inline: boolean;

    /**
     * The configuration of the editors.
     */
    editorConfig?: Record<string, any>;

    /**
     * Whether to show small changes within the line, in the unified layout.
     * Defaults to false.
     */
    allowInlineDiffs?: boolean;

    /**
     * The editor extension registry.
     */
    editorExtensions: IEditorExtensionRegistry;

    /**
     * The editor language registry.
     */
    languages: IEditorLanguageRegistry;

    /**
     * The application translator.
     */
    translator?: ITranslator;
  }
}
