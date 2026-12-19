// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MeetingLinesSkeleton,
  MeetingListSkeleton,
  MyRoomsSkeleton,
  PeopleRowsSkeleton,
  SourceGridSkeleton,
} from './RoomSkeletons';

afterEach(cleanup);

describe('room skeletons', () => {
  it.each([
    ['MyRooms', MyRoomsSkeleton],
    ['MeetingList', MeetingListSkeleton],
    ['MeetingLines', MeetingLinesSkeleton],
    ['PeopleRows', PeopleRowsSkeleton],
    ['SourceGrid', SourceGridSkeleton],
  ])('%s is a busy status with its label', (_n, Component) => {
    render(<Component label="Loading thing" />);
    const status = screen.getByRole('status');
    expect(status.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Loading thing')).toBeTruthy();
  });
});
