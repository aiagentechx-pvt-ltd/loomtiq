/**
 * antd's own loading icon is named "loading", which would change the button's accessible name
 * while it runs. This spinner is hidden from assistive technology; `aria-busy` says the same.
 */
const spinner = {
  icon: (
    <svg
      aria-hidden="true"
      className="lq-busy-spinner"
      width="1em"
      height="1em"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
    >
      <path d="M21 12a9 9 0 1 1-6.2-8.56" />
    </svg>
  ),
};

/** Props for an antd button whose request may be running: a spinner, no clicks, `aria-busy`. */
export function busyButton(busy: boolean) {
  return { loading: busy ? spinner : false, 'aria-busy': busy || undefined } as const;
}
