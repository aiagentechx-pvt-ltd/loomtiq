/**
 * Refusals of a quantity entered at a branch that sends its documents to an external system
 * (ADR-0012). Every module that takes stock quantities gives the same code.
 */
export const entryDecimalsErrors = {
  unitNotMapped: {
    code: 'unit_not_mapped',
    message:
      "The unit is not mapped to the branch's external system, so it cannot be entered here.",
  },
} as const;
