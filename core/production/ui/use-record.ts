import { useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';

/** One record of a page, and a way to read it again. Keep `load` the same between renders. */
export function useRecord<Loaded>(load: () => Promise<Loaded>) {
  const [repeated, setRepeated] = useState({ of: load, run: load });
  // Another record brings another `load`; a repeat of the one before no longer counts.
  const state = useLoaded(repeated.of === load ? repeated.run : load);
  return {
    state,
    readAgain: () => {
      // `useLoaded` reads again when it gets a new function.
      setRepeated({ of: load, run: () => load() });
    },
  };
}
