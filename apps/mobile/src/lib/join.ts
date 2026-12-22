import { PermissionsAndroid, Platform } from 'react-native';
import { api } from './api';

export interface JoinRequest {
  url: string;
  token: string;
  code: string;
  video: boolean;
  /** Shown in the call header instead of the room code, e.g. the other person's name. */
  title?: string;
}

/** A problem with a plain sentence for the screen. */
export class JoinProblem extends Error {}

export async function askPermissions(video: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const wanted = [
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : []),
  ];
  const result = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}

export async function ensurePermissions(video: boolean): Promise<void> {
  if (!(await askPermissions(video))) {
    throw new JoinProblem(
      'Allow the microphone' + (video ? ' and camera' : '') + ' in Android settings.',
    );
  }
}

/** Ask for a LiveKit token for a room (signed-in: with the account token). */
export async function fetchJoin(
  run: <T>(fn: (url: string, token: string) => Promise<T>) => Promise<T>,
  code: string,
  displayName: string,
  video: boolean,
  title?: string,
): Promise<JoinRequest> {
  const result = await run((url, token) => api.roomToken(url, code, displayName, token));
  return { url: result.url, token: result.token, code, video, title };
}
