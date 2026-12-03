import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  buttonLayout,
  currentDialog,
  dismissButton,
  finishDialog,
  resetDialogsForTest,
  showDialog,
  subscribeDialogs,
} from '../lib/dialog.js';

const cancel = { text: 'Cancel', style: 'cancel' };
const remove = { text: 'Delete', style: 'destructive' };
const save = { text: 'Save' };

describe('dialog queue', () => {
  beforeEach(resetDialogsForTest);

  it('adds an OK button when none is given', () => {
    showDialog('Saved', 'Done');
    assert.deepEqual(currentDialog().buttons, [{ text: 'OK' }]);
  });

  it('shows dialogs one at a time, in order', () => {
    showDialog('First');
    showDialog('Second');
    assert.equal(currentDialog().title, 'First');
    finishDialog();
    assert.equal(currentDialog().title, 'Second');
    finishDialog();
    assert.equal(currentDialog(), null);
  });

  it('tells the subscriber about new dialogs until unsubscribed', () => {
    let calls = 0;
    const unsubscribe = subscribeDialogs(() => { calls += 1; });
    showDialog('One');
    unsubscribe();
    showDialog('Two');
    assert.equal(calls, 1);
  });
});

describe('dismissButton', () => {
  beforeEach(resetDialogsForTest);

  const dialogWith = (buttons, options) => {
    showDialog('Title', 'Body', buttons, options);
    return currentDialog();
  };

  it('uses the cancel button', () => {
    assert.equal(dismissButton(dialogWith([remove, cancel])), cancel);
  });

  it('uses the only button of a notice', () => {
    assert.equal(dismissButton(dialogWith([save])), save);
  });

  it('stays open when a choice has no cancel option', () => {
    assert.equal(dismissButton(dialogWith([save, remove])), null);
  });

  it('stays open when not cancelable', () => {
    assert.equal(dismissButton(dialogWith([cancel, remove], { cancelable: false })), null);
  });
});

describe('buttonLayout', () => {
  const variants = (layout) => layout.actions.map((action) => `${action.button.text}:${action.variant}`);

  it('makes a single button the main action', () => {
    assert.deepEqual(variants(buttonLayout([save])), ['Save:primary']);
  });

  it('puts cancel on the left of a short pair', () => {
    const layout = buttonLayout([remove, cancel]);
    assert.equal(layout.stacked, false);
    assert.deepEqual(variants(layout), ['Cancel:secondary', 'Delete:destructive']);
  });

  it('treats the last of a pair without cancel as the main action', () => {
    assert.deepEqual(
      variants(buttonLayout([{ text: 'Later' }, save])),
      ['Later:secondary', 'Save:primary'],
    );
  });

  it('stacks long labels with cancel last', () => {
    const long = { text: 'Delete rule and entries', style: 'destructive' };
    const layout = buttonLayout([cancel, long]);
    assert.equal(layout.stacked, true);
    assert.deepEqual(variants(layout), ['Delete rule and entries:destructive', 'Cancel:secondary']);
  });

  it('keeps only the last of several red options solid', () => {
    const layout = buttonLayout([
      { text: 'Delete some', style: 'destructive' },
      { text: 'Delete everything', style: 'destructive' },
      cancel,
    ]);
    assert.deepEqual(variants(layout), [
      'Delete some:destructiveSoft',
      'Delete everything:destructive',
      'Cancel:secondary',
    ]);
  });

  it('stacks three choices with one main action', () => {
    const layout = buttonLayout([cancel, { text: 'Edit' }, { text: 'Share' }]);
    assert.equal(layout.stacked, true);
    assert.deepEqual(variants(layout), ['Edit:primary', 'Share:secondary', 'Cancel:secondary']);
  });
});
