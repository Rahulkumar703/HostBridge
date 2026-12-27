/** The page of the browser's own window (ADR-0039). */
import type { FloatBrowserApi } from '@hostbridge/shared';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { setGlass } from '../hooks/useGlass';
import { FloatBrowser } from './FloatBrowser';
import '../index.css';

setGlass('off'); // the default; the setting (Plain panels) follows from main

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');
const bridge = (window as unknown as { hostbridgeFloat: FloatBrowserApi }).hostbridgeFloat;
createRoot(container).render(
  <StrictMode>
    <FloatBrowser bridge={bridge} />
  </StrictMode>,
);
