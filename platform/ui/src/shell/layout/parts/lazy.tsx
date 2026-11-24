import { use, type ComponentType } from 'react';
import type { NavPartProps } from './types';

// The parts the default layout does not use load in their own chunk, so they stay out of the
// sign-in page. Once loaded they render at once, with no fallback frame.
type More = typeof import('./more');

let loaded: More | undefined;
let pending: Promise<More> | undefined;

/** Starts loading the other navigation parts. The layout screen calls it so its preview does not wait. */
export function preloadNavParts(): Promise<More> {
  pending ??= import('./more').then((module) => {
    loaded = module;
    return module;
  });
  return pending;
}

/** A part that suspends until the chunk holding it has loaded. Render it inside `Suspense`. */
export function lazyPart(name: keyof More): ComponentType<NavPartProps> {
  function LazyPart(props: NavPartProps) {
    const module = loaded ?? use(preloadNavParts());
    const Part = module[name];
    return <Part {...props} />;
  }
  LazyPart.displayName = `LazyPart(${name})`;
  return LazyPart;
}
