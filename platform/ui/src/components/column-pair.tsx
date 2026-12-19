import type { ReactNode } from 'react';

/** Two columns of equal width that stack when the screen is narrow. */
export function ColumnPair({ first, second }: { first: ReactNode; second: ReactNode }) {
  return (
    <div className="lq-column-pair">
      {first}
      {second}
    </div>
  );
}

/** A main column that takes the room left and an aside of 280px that wraps under it when narrow. */
export function MainAside({ main, aside }: { main: ReactNode; aside: ReactNode }) {
  return (
    <div className="lq-main-aside">
      <div className="lq-main-aside-main">{main}</div>
      <div className="lq-main-aside-side">{aside}</div>
    </div>
  );
}
