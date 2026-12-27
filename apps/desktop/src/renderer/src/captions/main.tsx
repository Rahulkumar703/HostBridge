/**
 * The captions drawn over the website (ADR-0033): a tiny page in its own view, with no preload.
 * Main calls `window.hbCaptions` with what to show. With `?window` it is the page of the subtitles'
 * own window (ADR-0039), which is dragged as a whole and gets the height it needs as the answer. Nothing else of the app belongs here.
 */
import { CAPTIONS_MOVE_HASH, type CaptionRow } from '@hostbridge/shared';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CaptionRows } from '../components/CaptionRows';
import '../index.css';

declare global {
  interface Window {
    hbCaptions(view: { rows: CaptionRow[]; compact: boolean; canDetach?: boolean }): number;
  }
}

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');
const root = createRoot(container);

const own = location.search === '?window';
if (own) document.documentElement.classList.add('titlebar-drag');

let moves = 0;
const move = (): void => {
  moves += 1;
  history.replaceState(null, '', `${location.search}${CAPTIONS_MOVE_HASH}${moves}`);
};

window.hbCaptions = ({ rows, compact, canDetach }) => {
  const button = own ? 'attach' : canDetach ? 'detach' : null;
  flushSync(() =>
    root.render(<CaptionRows rows={rows} compact={compact} button={button} onButton={move} />),
  );
  return container.getBoundingClientRect().height;
};
