// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  AiKeysSkeleton,
  AiSettingsSkeleton,
  ContextSettingsSkeleton,
  ServerSettingsSkeleton,
  SettingsTabSkeleton,
  SubtitleModelsSkeleton,
} from './SettingsSkeletons';

afterEach(cleanup);

describe('settings skeletons', () => {
  it.each([
    ['tab', SettingsTabSkeleton],
    ['servers', ServerSettingsSkeleton],
    ['keys', AiKeysSkeleton],
    ['ai', AiSettingsSkeleton],
    ['context', ContextSettingsSkeleton],
    ['models', SubtitleModelsSkeleton],
  ] as const)('%s renders a busy status with its label', (_name, Component) => {
    render(<Component label="Loading thing" />);
    expect(screen.getByText('Loading thing')).toBeTruthy();
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
  });
});
