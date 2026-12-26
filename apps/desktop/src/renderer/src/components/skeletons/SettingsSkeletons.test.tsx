// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ServerSettingsSkeleton,
  SettingsPageSkeleton,
  SubtitleEngineSkeleton,
  SubtitleModelsSkeleton,
} from './SettingsSkeletons';

afterEach(cleanup);

describe('settings skeletons', () => {
  it.each([
    ['page', SettingsPageSkeleton],
    ['servers', ServerSettingsSkeleton],
    ['engine', SubtitleEngineSkeleton],
    ['models', SubtitleModelsSkeleton],
  ] as const)('%s renders a busy status with its label', (_name, Component) => {
    render(<Component label="Loading thing" />);
    expect(screen.getByText('Loading thing')).toBeTruthy();
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
  });
});
