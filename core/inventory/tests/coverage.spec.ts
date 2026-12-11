import { coverageOf, type Coverage, type CoverageInput } from '../domain/coverage';

interface Case {
  name: string;
  input: CoverageInput;
  expected: Coverage;
}

const cases: Case[] = [
  {
    name: 'a line that holds all it needs is allocated',
    input: { need: '100', allocated: '100', free: '0', waiting: '0' },
    expected: { availableToAllocate: '0', gap: '0', kind: 'allocated' },
  },
  {
    name: 'a line that holds more than it needs is allocated',
    input: { need: '10', allocated: '12', free: '5', waiting: '5' },
    expected: { availableToAllocate: '0', gap: '0', kind: 'allocated' },
  },
  {
    name: 'free stock that covers what is left can be allocated',
    input: { need: '100', allocated: '40', free: '60', waiting: '0' },
    expected: { availableToAllocate: '60', gap: '0', kind: 'can_allocate' },
  },
  {
    name: 'more free stock than needed offers only what is left',
    input: { need: '100', allocated: '40', free: '90', waiting: '0' },
    expected: { availableToAllocate: '60', gap: '0', kind: 'can_allocate' },
  },
  {
    name: 'free stock half a unit short of what is left is not enough to allocate',
    input: { need: '100', allocated: '40', free: '59.5', waiting: '0' },
    expected: { availableToAllocate: '59.5', gap: '0.5', kind: 'short' },
  },
  {
    name: 'free and waiting stock together covering what is left wait on inspection',
    input: { need: '100', allocated: '40', free: '30', waiting: '50' },
    expected: { availableToAllocate: '30', gap: '0', kind: 'waiting_on_inspection' },
  },
  {
    name: 'waiting stock that exactly covers the rest still waits on inspection',
    input: { need: '100', allocated: '40', free: '30', waiting: '30' },
    expected: { availableToAllocate: '30', gap: '0', kind: 'waiting_on_inspection' },
  },
  {
    name: 'no waiting stock leaves the rest short',
    input: { need: '100', allocated: '40', free: '30', waiting: '0' },
    expected: { availableToAllocate: '30', gap: '30', kind: 'short' },
  },
  {
    name: 'waiting stock that falls short leaves the remainder as the gap',
    input: { need: '100', allocated: '40', free: '30', waiting: '10' },
    expected: { availableToAllocate: '30', gap: '20', kind: 'short' },
  },
  {
    name: 'no stock at all leaves the whole need short',
    input: { need: '8.25', allocated: '0', free: '0', waiting: '0' },
    expected: { availableToAllocate: '0', gap: '8.25', kind: 'short' },
  },
];

describe('MRI-T11 coverage of a request line', () => {
  it.each(cases)('MRI-T11 TC1 $name', ({ input, expected }) => {
    expect(coverageOf(input)).toEqual(expected);
  });
});
