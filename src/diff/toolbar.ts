import { ReactWidget, Toolbar, UseSignal } from '@jupyterlab/apputils';
import { ITranslator, nullTranslator } from '@jupyterlab/translation';
import { HTMLSelect } from '@jupyterlab/ui-components';
import { ISignal } from '@lumino/signaling';
import { Widget } from '@lumino/widgets';
import * as React from 'react';
import { DiffLayout } from './config';

/**
 * The class name added to the layout menu.
 */
const LAYOUT_CLASS = 'jp-DiffToolbar-layout';

/**
 * The class name added to the checkbox that hides unchanged lines or cells.
 */
const HIDE_UNCHANGED_CLASS = 'jp-DiffToolbar-hideUnchanged';

/**
 * A diff view controlled by the toolbar items.
 */
export interface IDiffView extends Widget {
  /**
   * The layout of the diff.
   */
  diffLayout: DiffLayout;

  /**
   * Whether the unchanged lines or cells are hidden.
   */
  hideUnchanged: boolean;

  /**
   * A signal emitted when `diffLayout` or `hideUnchanged` changes.
   */
  readonly stateChanged: ISignal<Widget, void>;
}

/**
 * The options for the toolbar items of a diff.
 */
export interface IDiffToolbarOptions {
  /**
   * The unit in the label of the `hideUnchanged` checkbox.
   */
  unit: 'lines' | 'cells';

  /**
   * The application translator.
   */
  translator?: ITranslator;
}

/**
 * Add the layout menu ('layout') and the checkbox that hides unchanged lines
 * or cells ('hideUnchanged') to the toolbar of a diff. The items stay in sync
 * with the view.
 */
export function addDiffToolbarItems(
  toolbar: Toolbar,
  view: IDiffView,
  options: IDiffToolbarOptions
): void {
  const trans = (options.translator ?? nullTranslator).load('jupyterlab-diff');

  // After a change made with the pointer, the keyboard must scroll the diff.
  let pointer = false;
  const layout = ReactWidget.create(
    React.createElement(UseSignal, {
      signal: view.stateChanged,
      children: () =>
        React.createElement(HTMLSelect, {
          className: LAYOUT_CLASS,
          value: view.diffLayout,
          title: trans.__('Diff layout'),
          'aria-label': trans.__('Diff layout'),
          options: [
            { label: trans.__('Split'), value: 'split' },
            { label: trans.__('Unified'), value: 'unified' }
          ],
          onPointerDown: () => {
            pointer = true;
          },
          onKeyDown: () => {
            pointer = false;
          },
          onChange: event => {
            view.diffLayout = event.currentTarget.value as DiffLayout;
            if (pointer) {
              view.activate();
            }
          }
        })
    })
  );
  toolbar.addItem('layout', layout);

  const label = document.createElement('label');
  label.className = HIDE_UNCHANGED_CLASS;
  const checkbox = label.appendChild(document.createElement('input'));
  checkbox.type = 'checkbox';
  checkbox.checked = view.hideUnchanged;
  label.appendChild(document.createElement('span')).textContent =
    options.unit === 'cells'
      ? trans.__('Hide unchanged cells')
      : trans.__('Hide unchanged lines');
  checkbox.onchange = () => {
    view.hideUnchanged = checkbox.checked;
  };
  label.onclick = event => {
    // The detail of a click from the keyboard is 0.
    if (event.detail > 0) {
      view.activate();
    }
  };
  view.stateChanged.connect(() => {
    checkbox.checked = view.hideUnchanged;
  });
  toolbar.addItem('hideUnchanged', new Widget({ node: label }));
}
