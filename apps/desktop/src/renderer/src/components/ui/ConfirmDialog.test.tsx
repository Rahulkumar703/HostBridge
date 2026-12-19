// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from './ConfirmDialog';

afterEach(cleanup);

function setup(props: Partial<Parameters<typeof ConfirmDialog>[0]> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog
      title="Remove Asha?"
      confirmLabel="Yes, remove"
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...props}
    >
      Asha is removed.
    </ConfirmDialog>,
  );
  return { onConfirm, onCancel };
}

describe('ConfirmDialog', () => {
  it('is an alertdialog named by its title, with the message', () => {
    setup();
    const dialog = screen.getByRole('alertdialog', { name: 'Remove Asha?' });
    expect(dialog.textContent).toContain('Asha is removed.');
  });

  it('confirms with the confirm button', () => {
    const { onConfirm, onCancel } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('cancels with the cancel button, using a custom label', () => {
    const { onConfirm, onCancel } = setup({ cancelLabel: 'Keep it' });
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancels on Escape and with the X icon', () => {
    const { onCancel } = setup();
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('starts focus on Cancel for a danger confirmation', () => {
    setup({ tone: 'danger' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('starts focus on the confirm button for a primary confirmation', () => {
    setup({ tone: 'primary' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Yes, remove' }));
  });

  it('disables confirm while busy', () => {
    const { onConfirm } = setup({ busy: true });
    const confirm = screen.getByRole('button', { name: 'Yes, remove' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
