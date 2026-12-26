/**
 * The captions drawn over the website (ADR-0033): a tiny page in its own view, with no preload.
 * Main calls `window.hbCaptions` with what to show. Nothing else of the app belongs here.
 */
import type { CaptionRow } from '@hostbridge/shared';
import { createRoot } from 'react-dom/client';
import { CaptionRows } from '../components/CaptionRows';
import '../index.css';

declare global {
  interface Window {
    hbCaptions(view: { rows: CaptionRow[]; compact: boolean }): void;
  }
}

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');
const root = createRoot(container);

window.hbCaptions = ({ rows, compact }) =>
  root.render(<CaptionRows rows={rows} compact={compact} />);
