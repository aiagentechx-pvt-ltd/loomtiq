/** The doors of the demo branch, as the dock schedule shows them. */
export const demoDockDoors = [
  { code: 'DOCK-1', name: 'Dock 1' },
  { code: 'DOCK-2', name: 'Dock 2' },
  { code: 'DOCK-3', name: 'Dock 3' },
] as const;

/** Who works at the gate: the guard, and the person in charge. */
export const demoGateRoles = [
  {
    code: 'gate-guard',
    name: 'Gate guard',
    // The expected-receipt view feeds the arrival lookup and the waiting figures on the gate page.
    // Gate-out ships the dispatch's stock as a nested command, under the guard's own rights.
    permissionKeys: [
      'gate.visit.view',
      'gate.visit.save',
      'gate.visit.edit',
      // The guard holds a vehicle; turning it away or letting it in is the supervisor's.
      'gate.stop.view',
      'gate.stop.save',
      'gate.dock-door.view',
      'gate.dock-slot.view',
      'purchasing.expected-receipt.view',
      'shipping.gate-out.save',
      'shipping.dispatch.view',
      'inventory.ship.save',
    ],
  },
  {
    code: 'gate-supervisor',
    name: 'Gate supervisor',
    // The person in charge of the gate: the guard's work, the decision on a held vehicle, and the doors.
    permissionKeys: [
      'gate.visit.view',
      'gate.visit.save',
      'gate.visit.edit',
      'gate.stop.view',
      'gate.stop.save',
      'gate.stop.edit',
      'gate.dock-door.view',
      'gate.dock-slot.view',
      'gate.dock-door.save',
      'purchasing.expected-receipt.view',
      'shipping.gate-out.save',
      'shipping.dispatch.view',
      'inventory.ship.save',
    ],
  },
] as const;
