# Accommodation feature archive

This folder contains the accommodation UI and styles removed from the active employee-request application. Nothing in the active `LF-Employee-Tabulator/src`, build, or `form.js` imports or invokes this folder.

The archived panels currently use these former shared types:

```ts
export type PageTab =
  | 'employee-requests'
  | 'additional-workers'
  | 'approvals'
  | 'flight-entry'
  | 'accommodation-overview'
  | 'worker-accommodation'
  | 'accommodation-management'

export type AccommodationRecord = Record<string, unknown>

export type AccommodationDraft = {
  UnitID: string
  Property_Name: string
  Accommodation_Name: string
  Type: string
  Address: string
  Status: string
  Ownership: string
  Rental_Start: string
  Rental_End: string
  Units: string
  Rooms: string
  Approved_Capacity: string
}

export type PendingAccommodationChange = {
  id: string
  action: 'create' | 'update'
  values: AccommodationDraft
}
```

Former Laserfiche integration:

- Accommodation input: table `134`, ready field `147`; Unit ID `135`, Property Name `136`, Accommodation Name `137`.
- Roll-call output: table `148`, Unit ID `149`.
- Former tab payload components: `rollCallAccommodations` and `accommodationManagement`.
- Former Sections_Actioned values: `RollCall`, `WorkerAccommodation`, `Reservation`, and `AccommodationManagement`.

Accommodation Management was never persisted: the old bridge acknowledged and discarded its save component. Roll-call saves synchronized table `148` to the selected Unit IDs.

Before moving this into another project, repair the relative type imports in the archived panel files and recreate any required Laserfiche bridge contracts there.
