import { useCallback, useRef, useState } from 'react';

// For list pages that reload on search / page change.
// - start(): call at the beginning of every fetch. Its isLatest() is false once a
//   newer fetch has started, so a slow answer for "roy" can't replace "royal".
//   Call finish() in `finally`.
// - loadedOnce: false until the first fetch finished. Show the grey loading block
//   only then; later loads (search, page change) keep the table on screen and just
//   swap the rows when the answer comes, like normal websites (no loader, no fade).
export function useLatestRequest() {
  const latest = useRef(0);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const start = useCallback(() => {
    const id = ++latest.current;
    const isLatest = () => id === latest.current;
    return {
      isLatest,
      finish: () => {
        if (isLatest()) setLoadedOnce(true);
      },
    };
  }, []);

  return { start, loadedOnce };
}
