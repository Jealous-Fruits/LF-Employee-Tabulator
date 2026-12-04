# LF Employee Tabulator

A hosted employee register for embedding in a Laserfiche Cloud form. Tabulator virtualizes the rows so the page remains responsive with 3,000+ records.

## Run locally

```sh
npm install
npm run dev
```

The app requires an embedded Laserfiche form to provide employee, worksite, flight, and role data. When run directly without the form connection, it remains in the waiting state.

## Source organization

`src/App.tsx` coordinates the Laserfiche message lifecycle and shared save state. Feature-specific UI and data transformations live under `src/features/`, shared types live in `src/types.ts`, tab access is configured in `src/config/tabs.ts`, Laserfiche table labels and frontend field mappings are configured in `src/config/formTables.ts`, and request-status policy lives in `src/process/`. Vite bundles these TypeScript modules into the hosted static assets; this does not add separate hosting requirements.

## Deploy to GitHub Pages

The repository includes a GitHub Actions deployment workflow. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Push the `main` branch or run **Deploy to GitHub Pages** from the Actions tab to publish the site.

The live site URL is <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The workflow installs from this app's lockfile, builds the Vite site with the `/LF-Employee-Tabulator/` base path, and deploys the build artifact. Local development continues to use `/`.

## Laserfiche iframe setup

Embed one hosted page at <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The URL does not use a `view` parameter; the supplied Role determines which fields are editable.

The form script reads employees from table `93`, Worksite choices from table `111` (change detection field `112`), Role from field `110`, employee PII from table `123`, employee workprograms from table `124`, accommodation definitions from table `134`, and active flight details from table `99`. The lookup-done signals for the PII and workprogram tables are fields `128` and `129`; the employee table-ready signal is field `97`. Accommodation readiness is signaled by a debounced change to the table's last column, field `147`. Flight table columns are read from the table root, rather than as separate field reads. Child field IDs remain in the bridge only where needed for readiness or writes.

The grid displays employee number, name, Work Program, current status, request status, worksite, preferred arrival/departure, and the employee's active flight number, carrier, destination, date, and time. Birthdate is displayed to HR users only. Work Program and Birthdate are read-only. The Origin column is hidden but its data remains in the request rows and save flow. Only one active flight record is maintained per employee. Request Status, worksite, and preferred date are per employee; edits to a flight's carrier, route, date, or time update all displayed employees using that flight number.

The Current Status and Request Status header filters are dropdowns. The Worksite filter is also a dropdown, with the supplied worksite choices and a Blank option.

The **Additional workers** tab allows any user to request a quantity of workers for a selected worksite (up to 1,000 per add action), with optional name, Work Program, Referrer, Position, phone number, and email per worker. Work Program choices are `Canadian`, `LMIA`, `(AG-GUAT)`, `(AG-JAM)`, `(AG-MEX)`, `(AG-OTHER)`, `(SAWP-JAM)`, and `(SAWP-MEX)`; Position choices are `Tractor Operator`, `Field Hand`, `Plant Worker`, and `Forklift Operator`. Add another batch after selecting a different worksite to make a multi-worksite request. Each generated worker receives a unique negative employee number for routing as a temporary worker within the current page session. These rows are sent through the save message with Request Status `Requested`; flight and preferred-date fields remain blank/default. The selected Work Program and Referrer are written to output-table fields `132` and `133`; Position is included in the message to the form but is not yet written to an output-table field. Saved worker rows stay visible and can be removed before submitting the form; removal deletes the matching temporary-worker row from output table `71`. This removal control applies only to additional-worker requests; saved employee request rows cannot currently be removed from the page.

The HR-only **Flight Entry** demo tab accepts a worker-flight CSV and displays the parsed values in a table using the first row as headers. Parsing happens locally in the browser; this proof of concept does not upload, join, or save the CSV data. Tabs remain hidden until the initial data package has been received and validated.

The Accommodation Overview displays records from table `134`, including Unit ID (`135`), Property Name (`136`), Accommodation Name (`137`), Type (`138`), Address (`139`), Status (`140`), Ownership (`141`), Rental Start (`143`), Rental End (`144`), Units (`145`), Rooms (`146`), and Approved Capacity (`147`). Each row has an **Email Roll Call** toggle. Saving synchronizes the selected Unit IDs to the Roll Call Accommodations table (`148`, Unit ID column `149`); deselections remove rows from that table. The submission summary lists the accommodations selected for email roll call. The HR-only Accommodation Management tab supports creating and editing records locally: Unit ID is required and unique, Type choices come from the loaded records, Status and Ownership use fixed choices, and Units, Rooms, and Approved Capacity are required. Accommodation changes can be queued and sent with Save, but the form bridge intentionally discards them because no accommodation write destination is configured. The UI explicitly reports that these changes are not persisted. Worker Accommodation and Reservations remain placeholders:

| Tab | Access | Description |
| --- | --- | --- |
| Accommodation Overview | HR, Manager | Browse accommodation details and choose which properties should receive an email roll call. |
| Worker Accommodation | HR | Manage worker accommodation assignments, including individual and batch changes. |
| Reservations | HR | Review worker reservations and prepare accommodation or room updates. |
| Accommodation Management | HR | Create and edit accommodation details; changes are currently transmitted but intentionally discarded rather than persisted. |

Access Administration remains in Laserfiche. Group Move is not a separate tab; batch assignment changes are planned under Worker Accommodation. Data connections and required fields for the remaining accommodation tabs will be implemented in a later phase.

Only `HR` and `Manager` are recognized roles. An absent or unknown role leaves the grid read-only and displays an error. The current Request status transition matrix is documented in [`src/process/request-status-matrix.md`](src/process/request-status-matrix.md) and implemented in `src/process/requestStatus.ts`.

Worksite and requested date are editable for eligible Manager statuses other than Blank, `Arrived`, and booked statuses. Flight fields are editable for HR only in booked statuses; carrier, route, date, and time remain locked until a flight number is entered. The legacy `Return Flight Booked` status remains available for existing records, but is not offered as a transition. Preferred arrival/departure dates are constrained to tomorrow or later.

The employee grid labels the employee's existing status as **Status** and the request workflow status as **Request**.

The hosted iframe is already embedded in the form. The LFForm sandbox sends `employee-tabulator:hello` to child frames using the exact hosted origin as `targetOrigin`, retrying for up to 60 seconds. The hosted page accepts messages only from `https://sandbox-forms.laserfiche.ca`, replies to the hello sender with `employee-tabulator:ready`, then accepts init and save acknowledgements only from that same sandbox window. Messages back to Laserfiche target the sandbox origin; the page does not use `window.parent` as the data channel.

The page receives one versioned `employee-tabulator:init` payload. Version 3 sends raw table rows keyed by Laserfiche labels, plus each table's column labels, attribute names, component types, and field IDs. `src/config/formTables.ts` is the app-side source of truth for mapping those labels to displayed fields and checking expected columns. The app replies with missing/unexpected-column diagnostics; the bridge logs the report in the Laserfiche form console. Empty tables are reported as unverifiable rather than as missing every expected column. The app accepts legacy version 2 packages during rollout; deploy the app before updating the embedded form script. Tab data is built by named form-side functions after the required table-ready signals arrive. The legacy top-level aliases are retained temporarily so the page and form script can be deployed separately:

```js
{
  type: "employee-tabulator:init",
  schemaVersion: 3,
  data: {
    role: "HR",
    shared: { worksites: [{ Worksite: "North Farm" }, { Worksite: "South Farm" }] },
    tabs: {
      employeeRequests: {
        employees: [{ EmployeeNumber: "4790", FullName: "Diaz Rodriguez, Camila", Status: "Active" }],
        employeePii: [{ EmployeeNumber: "4790", Birthdate: "1990-01-01" }],
        employeeWorkprograms: [{ EmployeeNumber: "4790", Workprogram: "Canadian" }],
        flights: [{ EmployeeNumber: "4790", RequestStatus: "Requested", Farm: "North Farm", FlightNumber: "AC123" }],
      },
      additionalWorkers: {},
      accommodationOverview: {
        accommodations: [{ UnitID: "UNIT-01", AccommodationName: "North House", ApprovedCapacity: "24" }],
      },
      flightEntry: {},
    },
    tableColumns: {
      employees: {
        rowCount: 1,
        columns: [{ label: "EmployeeNumber", attributeName: "EmployeeNumber", componentType: "SingleLine", fieldId: 98 }],
      },
      flights: {
        rowCount: 1,
        columns: [{ label: "FlightNumber", attributeName: "FlightNumber", componentType: "SingleLine", fieldId: 101 }],
      },
    },
    Role: "HR",
    employees: [{ EmployeeNumber: "4790", FullName: "Diaz Rodriguez, Camila", Status: "Active" }],
    worksites: [{ Worksite: "North Farm" }, { Worksite: "South Farm" }],
    flights: [{ EmployeeNumber: "4790", RequestStatus: "Requested", Farm: "North Farm", FlightNumber: "AC123" }],
  },
}
```

The required data components are employee table `93` (ready signal `97`), employee PII `123` (ready signal `128`, HR only), employee Work Programs `124` (ready signal `129`), accommodation table `134` (debounced last-column signal `147`), flight table `99` (lookup-ready field `101`), Worksite table `111` (change signal `112`), and role `110`. The form logs the required component names/field IDs at startup and a component-ready message as each signal arrives. Until the initial package is sent, it logs the remaining components every 10 seconds. It does not log row contents. The app maps table labels according to `src/config/formTables.ts`, joins employee, PII, and work-program rows by employee number, and includes Birthdate only for HR. The package builder omits tabs the current role cannot access.

Autocomplete suggestions include flights with a future date and flights today only when their time is still ahead; past or undated flights are not suggested. Existing flight data remains available for lookup if a number is entered manually. Selecting an existing flight number fills its carrier, route, and date/time; entering a new number clears those details for manual entry. Date/time values use the LFForm DateTime shape `{ dateStr, timeStr? }`.

The Airline column is a dropdown with Air Canada, WestJet, Porter Airlines, Air Transat, Flair Airlines, and Canadian North. Existing carrier values outside this list are preserved until changed.

**Save all changes** sends pending employee edits, unsaved additional-worker requests, roll call selections when changed, and queued accommodation changes together, regardless of which tab is open. The page sends one versioned `{ type: "employee-request:save", schemaVersion: 2, operationId, changes }` message. Its `changes` object has `employeeRequests`, `additionalWorkers`, `rollCallAccommodations` (HR and Manager), and `accommodationManagement` (HR only) components, each containing a `requests` array. The flat `requests` alias is temporarily included for compatibility with the older form script. Flight Entry remains a local-only demo and is not included in Save. The form validates each component against the user role, writes employee and additional-worker sections separately, synchronizes roll call Unit IDs to table `148` / column `149`, and includes the selected accommodations in the submit summary. Accommodation Management changes are acknowledged as discarded and are never written to the employee output table or review summary. Logging includes component keys and row counts only—not row contents. On failure it reports completed components; rows from a failed component are removed where possible. Retrying the same bundle reuses its operation ID, skips already-written components, and retries finalization without duplicating rows.

The bridge updates the non-user-facing Sections Actioned checkbox (`150`) after successful writes. Employee/additional-worker requests mark `Rehire` for Managers or `Flight` for HR; Roll Call is checked when table `148` contains selected Unit IDs and unchecked when it is empty. Removing the last saved temporary-worker request clears the role's request section when output table `71` is empty. Checkbox writes set both the checked `value` choices and unchecked `otherChoiceValue` choices. Placeholder Worker Accommodation and Reservations actions are not marked, and Accommodation Management is not marked while its changes are intentionally discarded.

| Output column | Field ID |
| --- | ---: |
| Employee Number | 72 |
| Request Status | 74 |
| Farm | 75 |
| Preferred Arrival/Departure | 76 |
| Flight Number | 77 |
| Carrier | 113 |
| Origin | 114 |
| Destination | 115 |
| Flight Date and Time | 116 |
| Phone Number | 118 |
| Email | 119 |
| New Hire Name | 120 |
| Work Program | 132 |
| Referrer | 133 |

Blank request status, farm, and flight number values are written as `Cancel`, `TBD`, and `TBD`; blank dates use `{ dateStr: "1900-01-01" }`. New Hire Name is populated only for temporary workers with a negative employee number and is blank when not provided; it remains blank for standard employee requests. Phone number and email are blank when not provided. There is no separate flight output table or second iframe.

After a save starts, the bridge overwrites CustomHTML field `122` with a saving notice. After a successful save, it overwrites the field with a Review summary of all successful saves in the current page session, including employee names and flight details. Specific new-worker requests (those with a name or contact information) are listed individually under **Specific New Worker Requests**; anonymous requests are grouped by farm under **Unspecified New Worker Requests**. Temporary negative employee numbers are not shown in the summary. Removing a saved new-worker request also updates the summary. The summary is held in memory and does not persist across a page reload.

The form's `Submit_Status` field (default `True`) is a submission latch. The bridge sets it to `False` before writing output rows and back to `True` only after all writes succeed. The `onFormSubmission` handler blocks submission while the latch is false or the save has failed.

The page also requests the browser's generic before-unload confirmation while employee changes are pending or have been saved into the form but not submitted. The form checks for pending page edits before allowing submission; on a valid submission, it clears the warning so the browser does not interrupt the submit flow. Browser policy and the Laserfiche iframe configuration control whether the confirmation appears, so this is a best-effort warning rather than a guarantee.
