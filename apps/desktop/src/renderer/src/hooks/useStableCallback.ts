import { useCallback, useRef } from 'react';

/** A function with a fixed identity that always calls the latest `fn`; keeps memoized children still. */
export function useStableCallback<A extends unknown[], R>(
  fn: (...args: A) => R,
): (...args: A) => R {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}
