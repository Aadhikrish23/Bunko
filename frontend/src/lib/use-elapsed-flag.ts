import { useEffect, useState } from 'react';

/** True once `active` has stayed true for `ms`: "this is taking longer than usual". */
export function useElapsedFlag(active: boolean, ms: number): boolean {
  const [elapsed, setElapsed] = useState(false);
  useEffect(() => {
    if (!active) {
      setElapsed(false);
      return undefined;
    }
    const handle = setTimeout(() => setElapsed(true), ms);
    return () => clearTimeout(handle);
  }, [active, ms]);
  return elapsed;
}
