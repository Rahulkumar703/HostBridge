// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getGlass, setGlass } from '../../hooks/useGlass';
import { Dialog } from './Dialog';
import { GlassPanel } from './GlassPanel';
import { SegmentedTabs } from './SegmentedTabs';
import { Toast } from './Toast';
import { Toggle } from './Toggle';

afterEach(cleanup);

describe('ui primitives', () => {
  it('GlassPanel uses glass or glass-strong', () => {
    render(
      <>
        <GlassPanel data-testid="a">a</GlassPanel>
        <GlassPanel strong data-testid="b">
          b
        </GlassPanel>
      </>,
    );
    expect(screen.getByTestId('a').className).toContain('glass ');
    expect(screen.getByTestId('b').className).toContain('glass-strong');
  });

  it('Dialog closes on Escape and shows its title', () => {
    const onClose = vi.fn();
    render(
      <Dialog title="Settings" onClose={onClose}>
        <input aria-label="name" />
      </Dialog>,
    );
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Toggle is a switch that shows On/Off in words', () => {
    const onChange = vi.fn();
    render(
      <Toggle label="Subtitles" description="Show captions" checked={false} onChange={onChange} />,
    );
    const sw = screen.getByRole('switch', { name: 'Subtitles' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.textContent).toContain('Off');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('SegmentedTabs moves with arrow keys', () => {
    const onChange = vi.fn();
    render(
      <SegmentedTabs
        label="View"
        value="a"
        onChange={onChange}
        tabs={[
          { id: 'a', label: 'A' },
          { id: 'b', label: 'B' },
        ]}
      />,
    );
    fireEvent.keyDown(screen.getByRole('tab', { name: 'A' }), { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('Toast is a status region', () => {
    render(<Toast>Copied</Toast>);
    expect(screen.getByRole('status').textContent).toBe('Copied');
  });

  it('setGlass mirrors to data-glass', () => {
    expect(getGlass()).toBe('on');
    setGlass('off');
    expect(document.documentElement.dataset.glass).toBe('off');
    setGlass('on');
    expect(document.documentElement.dataset.glass).toBe('on');
  });
});
