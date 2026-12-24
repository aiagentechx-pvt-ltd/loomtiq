/** Refusals shared by every document that takes its number from a series. */
export const documentNumberErrors = {
  numberTaken: {
    code: 'number_taken',
    message:
      'Another document already has this number. Ask an administrator to change the template of the number series.',
  },
} as const;
