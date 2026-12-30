import {
  IEditorExtensionRegistry,
  IEditorLanguageRegistry
} from '@jupyterlab/codemirror';
import {
  ITranslator,
  nullTranslator,
  TranslationBundle
} from '@jupyterlab/translation';
import { Message } from '@lumino/messaging';
import { ISignal, Signal } from '@lumino/signaling';
import { PanelLayout, Widget } from '@lumino/widgets';
import { DiffLayout, MAX_SOURCE_DIFF_LENGTH } from '../diff/config';
import { keepScrollPosition } from '../diff/scroll';
import { SourceDiff } from '../diff/source';

/**
 * The class name added to a file diff widget.
 */
const FILE_DIFF_CLASS = 'jp-FileDiff';

/**
 * The class name added to the message above the diff.
 */
const INFO_CLASS = 'jp-FileDiff-info';

/**
 * A widget that shows the diff of two texts in read-only editors.
 */
export class FileDiffWidget extends Widget {
  /**
   * Construct a new file diff widget.
   */
  constructor(options: FileDiffWidget.IOptions) {
    super();
    this.addClass(FILE_DIFF_CLASS);
    this._originalSource = options.originalSource;
    this._newSource = options.newSource;
    this._mimeType = options.mimeType ?? 'text/plain';
    this._editorExtensions = options.editorExtensions;
    this._languages = options.languages;
    this._diffLayout = options.diffLayout ?? 'split';
    this._hideUnchanged = options.hideUnchanged ?? false;
    this._translator = options.translator ?? nullTranslator;
    this._trans = this._translator.load('jupyterlab-diff');

    this._info = new Widget();
    this._info.addClass(INFO_CLASS);
    const layout = (this.layout = new PanelLayout());
    layout.addWidget(this._info);
    this._render();
  }

  /**
   * A signal emitted when `diffLayout` or `hideUnchanged` changes.
   */
  get stateChanged(): ISignal<this, void> {
    return this._stateChanged;
  }

  /**
   * The layout of the diff.
   */
  get diffLayout(): DiffLayout {
    return this._diffLayout;
  }
  set diffLayout(value: DiffLayout) {
    if (this.isDisposed || this._diffLayout === value) {
      return;
    }
    this._diffLayout = value;
    this._render();
    this._stateChanged.emit();
  }

  /**
   * Whether the unchanged lines are folded.
   */
  get hideUnchanged(): boolean {
    return this._hideUnchanged;
  }
  set hideUnchanged(value: boolean) {
    if (this.isDisposed || this._hideUnchanged === value) {
      return;
    }
    this._hideUnchanged = value;
    this._render();
    this._stateChanged.emit();
  }

  /**
   * Replace the two texts and show their diff.
   */
  setSources(originalSource: string, newSource: string): void {
    if (this.isDisposed) {
      return;
    }
    this._originalSource = originalSource;
    this._newSource = newSource;
    this._render();
  }

  /**
   * Dispose of the resources held by the widget.
   */
  dispose(): void {
    this._stopKeepLine?.();
    super.dispose();
  }

  /**
   * Focus the widget, so that the keyboard can scroll it.
   */
  protected onActivateRequest(msg: Message): void {
    if (this.node.contains(document.activeElement)) {
      return;
    }
    this.node.tabIndex = -1;
    this.node.focus({ preventScroll: true });
  }

  /**
   * Rebuild the diff and keep the same line at the top of the view.
   */
  private _render(): void {
    // If a scroll correction is active, keep using its line.
    const line = this._keptLine || this._topLine();
    this._stopKeepLine?.();
    this._sourceDiff?.dispose();
    this._sourceDiff = null;

    const original = this._originalSource;
    const changed = this._newSource;
    let message = '';
    if (original.length + changed.length > MAX_SOURCE_DIFF_LENGTH) {
      message = this._trans.__('The file is too large to show a diff');
    } else {
      if (original === changed) {
        message = this._trans.__('No changes');
      }
      this._sourceDiff = new SourceDiff({
        originalSource: original,
        newSource: changed,
        mimeType: this._mimeType,
        diffLayout: this._diffLayout,
        collapseUnchanged: this._hideUnchanged,
        inline: false,
        editorConfig: { lineNumbers: true, scrollPastEnd: false },
        editorExtensions: this._editorExtensions,
        languages: this._languages,
        translator: this._translator
      });
      (this.layout as PanelLayout).addWidget(this._sourceDiff);
    }
    this._info.node.textContent = message;
    this._info.setHidden(!message);

    const sourceDiff = this._sourceDiff;
    if (sourceDiff && line > 1) {
      // The line moves in steps: the editor estimates the height of lines it
      // has not shown yet, and highlighting can change the height of a line.
      this._keptLine = line;
      this._stopKeepLine = keepScrollPosition(
        this.node,
        sourceDiff.node,
        () => {
          const view = sourceDiff.newView;
          if (sourceDiff.isDisposed || !view) {
            return null;
          }
          const { doc } = view.state;
          const { top } = view.lineBlockAt(
            doc.line(Math.min(line, doc.lines)).from
          );
          // A new editor does not detect that a parent element scrolls.
          view.requestMeasure();
          return view.documentTop + top - this.node.getBoundingClientRect().top;
        },
        () => {
          this._stopKeepLine = null;
          this._keptLine = 0;
        }
      );
    }
  }

  /**
   * Get the number of the line at the top of the view, or 0 at the top of
   * the diff.
   */
  private _topLine(): number {
    const view = this._sourceDiff?.newView;
    if (!view || !this.isVisible || this.node.scrollTop === 0) {
      return 0;
    }
    const top = this.node.getBoundingClientRect().top - view.documentTop;
    // Scrolling to a line can leave a fraction of a pixel of the previous line
    // in view: use the line whose top is closest to the top of the view.
    const height = Math.max(0, top) + view.defaultLineHeight / 2;
    return view.state.doc.lineAt(view.lineBlockAtHeight(height).from).number;
  }

  private _diffLayout: DiffLayout;
  private _editorExtensions: IEditorExtensionRegistry;
  private _hideUnchanged: boolean;
  private _info: Widget;
  private _keptLine = 0;
  private _languages: IEditorLanguageRegistry;
  private _mimeType: string;
  private _newSource: string;
  private _originalSource: string;
  private _sourceDiff: SourceDiff | null = null;
  private _stateChanged = new Signal<this, void>(this);
  private _stopKeepLine: (() => void) | null = null;
  private _trans: TranslationBundle;
  private _translator: ITranslator;
}

/**
 * A namespace for `FileDiffWidget` statics.
 */
export namespace FileDiffWidget {
  /**
   * The options to create a file diff widget.
   */
  export interface IOptions {
    /**
     * The original text. Use an empty string for a new file.
     */
    originalSource: string;

    /**
     * The new text. Use an empty string for a deleted file.
     */
    newSource: string;

    /**
     * The MIME type of the texts. Defaults to 'text/plain'.
     */
    mimeType?: string;

    /**
     * The editor extension registry.
     */
    editorExtensions: IEditorExtensionRegistry;

    /**
     * The editor language registry.
     */
    languages: IEditorLanguageRegistry;

    /**
     * The layout of the diff. Defaults to 'split'.
     */
    diffLayout?: DiffLayout;

    /**
     * Whether to fold the unchanged lines. Defaults to false.
     */
    hideUnchanged?: boolean;

    /**
     * The application translator.
     */
    translator?: ITranslator;
  }
}
