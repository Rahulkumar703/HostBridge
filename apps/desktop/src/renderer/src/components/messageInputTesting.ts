import { fireEvent } from '@testing-library/react';

/** Test helper: puts text in a MessageInput the way the browser reports it. */
export function writeMessage(box: HTMLElement, text: string) {
  box.textContent = text;
  fireEvent.input(box);
}
