// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProgressBar } from './ProgressBar';

afterEach(cleanup);

describe('ProgressBar', () => {
  it('exposes the percent to assistive tech and shows it', () => {
    render(<ProgressBar label="Downloading" percent={41.6} />);
    const bar = screen.getByRole('progressbar', { name: 'Downloading' });
    expect(bar.getAttribute('aria-valuenow')).toBe('42');
    expect(screen.getByText('42%')).toBeTruthy();
  });
  it('has no value when indeterminate', () => {
    render(<ProgressBar label="Checking" />);
    expect(screen.getByRole('progressbar').hasAttribute('aria-valuenow')).toBe(false);
  });
});
