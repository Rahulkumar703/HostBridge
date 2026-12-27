// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { CaptionRows } from './CaptionRows';

const rows = (text: string) => [{ name: '', tone: 0, text }];

it('its button works when the words change between press and release, and not after a drag', () => {
  const onButton = vi.fn();
  const view = render(
    <CaptionRows rows={rows('So')} compact={false} button="attach" onButton={onButton} />,
  );
  const button = screen.getByRole('button');
  fireEvent.pointerDown(button, { button: 0, screenY: 100 });
  view.rerender(
    <CaptionRows
      rows={rows('So the next step is longer')}
      compact={false}
      button="attach"
      onButton={onButton}
    />,
  );
  fireEvent.pointerUp(button, { button: 0, screenY: 101 });
  fireEvent.click(button, { detail: 1 }); // the browser's click after it does not count twice
  expect(onButton).toHaveBeenCalledTimes(1);

  fireEvent.pointerDown(button, { button: 0, screenY: 100 });
  fireEvent.pointerUp(button, { button: 0, screenY: 160 });
  expect(onButton).toHaveBeenCalledTimes(1);
  fireEvent.click(button); // the keyboard
  expect(onButton).toHaveBeenCalledTimes(2);
});
