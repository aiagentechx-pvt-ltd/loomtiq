/** The words under a control of a table that say what is wrong with it; nothing when all is well. */
export function CellProblem({ id, words }: { id?: string; words: string | undefined }) {
  return words === undefined ? null : (
    <p id={id} className="lq-field-error" role="alert">
      {words}
    </p>
  );
}
