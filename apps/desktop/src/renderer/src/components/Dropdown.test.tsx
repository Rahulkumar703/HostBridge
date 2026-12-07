// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Dropdown } from './Dropdown';

afterEach(cleanup);

const OPTIONS = [
  { id: 'a', label: 'Dev' },
  { id: 'b', label: 'Prod' },
];

function rect(top: number, bottom: number): DOMRect {
  return { top, bottom, left: 0, right: 100, width: 100, height: bottom - top } as DOMRect;
}

function setup(buttonRect: DOMRect, dialogRect: DOMRect) {
  render(
    <div role="dialog" aria-label="Host">
      <Dropdown label="Server" value="a" options={OPTIONS} onChange={vi.fn()} />
    </div>,
  );
  const button = screen.getByRole('button', { name: /Server/ });
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(buttonRect);
  vi.spyOn(screen.getByRole('dialog'), 'getBoundingClientRect').mockReturnValue(dialogRect);
  fireEvent.click(button);
  return screen.getByRole('listbox');
}

describe('Dropdown', () => {
  it('opens downward when there is room below', () => {
    const list = setup(rect(50, 90), rect(0, 600));
    expect(list.className).toContain('top-full');
  });

  it('opens upward when the dialog edge is too close below and there is more room above', () => {
    const list = setup(rect(300, 340), rect(0, 360));
    expect(list.className).toContain('bottom-full');
    expect(list.className).not.toContain('top-full');
  });

  it('keeps keyboard selection working', () => {
    const onChange = vi.fn();
    render(<Dropdown label="Server" value="a" options={OPTIONS} onChange={onChange} />);
    const button = screen.getByRole('button', { name: /Server/ });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    fireEvent.keyDown(button, { key: 'Enter' });
    expect(onChange).toHaveBeenCalledWith('b');
  });
});
