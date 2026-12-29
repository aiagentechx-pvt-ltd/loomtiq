# gate

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `gate` is configured in `infra/`. Add tables with a reviewed migration.

Gate imports no peer module (`@loomtiq/purchasing` and the rest). Purchasing data reaches it through ports the host wires. Ids of other modules are checked ids, not foreign keys. Gate-in and gate-out instants are stamped by the server, never taken from the client. The visit changes once, at gate-out: the guard's own, or a gate-in of the same vehicle once every expected receipt of the visit is voided. The visit details (phone, container, seal, invoice and delivery note references, the two gross weights, the security checks and the photos) are written at insert only and never updated. A photo id is an attachment of `platform/files`: gate-in attaches it to the visit with `attachToRecord` in the gate-in's transaction, and the gate table holds the id as a checked id, not a foreign key.

The gate page's banner for the connected system counts every kind of document of the branch. It gets its state in the `postings` prop (`BranchPostings`), which the host reads; the module never imports integration. A vehicle's own line (`postingIssues`) stands beside it.

Why a vehicle may be held or turned away is pack data: the topic `stop-reasons` in `pack/`. Never write a reason code, or a rule about one, in this module. A reason that needs a note says so with `noteRequired`.

A stop (`gate_stop`) is not a visit. Holding or turning away writes no visit, no gate-in and nothing to the expected receipt. Every new stop goes through `recordStop`, so a hold and a turn-away make the same checks.

Take the lock of a dock door (`lockDockDoor`) before writing anything about it: a vehicle on it, or a slot. Two transactions that skip the lock can both find the door free. A command that also locks a visit takes the door's lock first. Freeing a door (`clearDoorOfVisits`) needs no lock: at worst another command still sees the door as taken and refuses.

A dock door is switched off and never deleted, and its code is never used for another door of the branch. Switching it off takes `lockDockDoor` and is refused while a vehicle is on it or a slot is booked at it.

A dock slot is a plan (`gate_dock_slot`). It never decides which door a vehicle gets, and a vehicle on a door never decides about a slot. No constraint refuses an overlap: every command that gives a slot a window holds the door's lock and calls `assertWindowFree`. Lock the doors first, in id order (`lockDockDoors`), then the slot (`lockBookedSlot`). End a slot only through `endSlots`, and never write an ended slot or its links again: `findReceiptsOfSlots` finds its receipts by the `updated_at` they share with it.
