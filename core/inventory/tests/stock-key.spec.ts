
describe('ownerKinds', () => {
  it('INV-T12 TC13 lists exactly the three owner kinds', () => {
    expect([...ownerKinds]).toEqual(['own', 'vendor_consigned', 'customer_supplied']);
    expect(ownerKindSchema.safeParse('own').success).toBe(true);
    expect(ownerKindSchema.safeParse('leased').success).toBe(false);
  });
});
