import { describe, expect, it } from 'vitest';
import { buildEditMenuTemplate, type ContextParams } from './context-menu';

const flags = { canCut: true, canCopy: true, canPaste: true, canSelectAll: true };
const params = (over: Partial<ContextParams>): ContextParams => ({
  isEditable: false,
  selectionText: '',
  editFlags: flags,
  ...over,
});

describe('buildEditMenuTemplate', () => {
  it('offers cut, copy, paste and select all in a text field', () => {
    const roles = buildEditMenuTemplate(params({ isEditable: true }))?.map((i) => i.role ?? i.type);
    expect(roles).toEqual(['cut', 'copy', 'paste', 'separator', 'selectAll']);
  });

  it('disables paste when the clipboard has nothing to paste', () => {
    const items = buildEditMenuTemplate(
      params({ isEditable: true, editFlags: { ...flags, canPaste: false } }),
    );
    expect(items?.find((i) => i.role === 'paste')?.enabled).toBe(false);
  });

  it('offers only copy for selected text outside a field, and nothing otherwise', () => {
    expect(buildEditMenuTemplate(params({ selectionText: 'ABC' }))?.map((i) => i.role)).toEqual([
      'copy',
    ]);
    expect(buildEditMenuTemplate(params({}))).toBeNull();
  });
});
