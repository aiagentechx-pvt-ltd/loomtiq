import { acceptanceCountParamsSchema } from '../domain';

function issuesOf(classes: Record<string, unknown>) {
  const checked = acceptanceCountParamsSchema.safeParse({ classes });
  return checked.error?.issues.map(({ path, message }) => ({ path, message }));
}

describe('the parameters of acceptance_count', () => {
  it('#1757 TC4 accepts numbers that follow each other, and numbers with a gap', () => {
    const classes = { class_a: { accept: 0, reject: 1 }, class_b: { accept: 2, reject: 5 } };

    expect(acceptanceCountParamsSchema.parse({ classes })).toEqual({ classes });
  });

  it.each([
    { accept: 3, reject: 3 },
    { accept: 4, reject: 3 },
  ])(
    '#1757 TC4 refuses numbers that overlap: accept $accept, reject $reject',
    ({ accept, reject }) => {
      expect(issuesOf({ class_a: { accept: 0, reject: 1 }, class_b: { accept, reject } })).toEqual([
        {
          path: ['classes', 'class_b', 'accept'],
          message: `The accept number ${accept} of class "class_b" is not below its reject number ${reject}.`,
        },
      ]);
    },
  );

  it.each([
    { fault: 'a number below zero', numbers: { accept: -1, reject: 1 }, field: ['accept'] },
    { fault: 'part of a defect', numbers: { accept: 0, reject: 1.5 }, field: ['reject'] },
    { fault: 'a missing reject number', numbers: { accept: 0 }, field: ['reject'] },
    { fault: 'a misspelt number', numbers: { accept: 0, reject: 1, rejct: 2 }, field: [] },
  ])('#1757 TC4 refuses $fault, naming the class', ({ numbers, field }) => {
    expect(issuesOf({ class_a: numbers })?.map(({ path }) => path)).toEqual([
      ['classes', 'class_a', ...field],
    ]);
  });

  it('#1757 TC4 refuses parameters without a class', () => {
    expect(issuesOf({})?.map(({ path }) => path)).toEqual([['classes']]);
  });
});
