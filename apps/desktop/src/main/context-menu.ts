import type { MenuItemConstructorOptions } from 'electron';

/** The parts of Electron's `context-menu` params that decide what the menu offers. */
export interface ContextParams {
  isEditable: boolean;
  selectionText: string;
  editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean; canSelectAll: boolean };
}

/**
 * Right-click menu: Cut, Copy, Paste and Select all in text fields; Copy on selected text.
 * Returns null when there is nothing useful to show (no menu bar exists, so this is the only way
 * to paste with the mouse).
 */
export function buildEditMenuTemplate(params: ContextParams): MenuItemConstructorOptions[] | null {
  const { editFlags } = params;
  if (params.isEditable) {
    return [
      { role: 'cut', enabled: editFlags.canCut },
      { role: 'copy', enabled: editFlags.canCopy },
      { role: 'paste', enabled: editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', enabled: editFlags.canSelectAll },
    ];
  }
  if (params.selectionText.trim() !== '') return [{ role: 'copy', enabled: editFlags.canCopy }];
  return null;
}
