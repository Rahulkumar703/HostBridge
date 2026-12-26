import { useCallback, useState } from 'react';

export const REFUSED_ADDRESS = 'Only web addresses can be opened.';

/** Opening what was typed (address bar and home page): remembers that it was refused. */
export function useOpenAddress(navigate: (address: string) => Promise<boolean>) {
  const [refused, setRefused] = useState(false);
  const open = useCallback(
    (address: string) =>
      navigate(address).then((opened) => {
        setRefused(!opened);
        return opened;
      }),
    [navigate],
  );
  const clear = useCallback(() => setRefused(false), []);
  return { refused, open, clear };
}
