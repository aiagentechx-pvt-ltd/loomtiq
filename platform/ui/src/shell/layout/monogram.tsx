/** The first letter of a label, used where a module or screen has no icon. */
export function Monogram({ text }: { text: string }) {
  return (
    <span className="lq-frame-monogram" aria-hidden="true">
      {text.charAt(0).toUpperCase()}
    </span>
  );
}
