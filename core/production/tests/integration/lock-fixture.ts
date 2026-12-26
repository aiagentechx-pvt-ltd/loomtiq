/** A promise and the function that keeps it. */
export function signal() {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
}

/** Long enough for a command that was just sent to come to the lock it has to wait for. */
export const reachTheLock = () => new Promise((resolve) => setTimeout(resolve, 200));
