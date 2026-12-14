# LF Employee Tabulator

A hosted employee register for embedding in a Laserfiche Cloud form. Tabulator virtualizes the rows so the page remains responsive with 3,000+ records.

## Run locally

```sh
npm install
npm run dev
```

The app requires an embedded Laserfiche form to provide employee, worksite, flight, and role data. When run directly without the form connection, it remains in the waiting state.

Run `npm test` from this directory for the focused Request-status and Transfers model tests.

## Form bridge development

Edit `form/form.ts` for the Laserfiche form script. Its LFForm typings use the local `.reference/lf-form-builder/types` checkout. Run `npm run build:form` from this directory to type-check it and generate the ignored `form.js` at the repository root. Copy that generated script into the LF web editor; the app build does not deploy it. Run `node --test form.test.cjs` from the repository root after building to exercise the bridge regression tests.

## Source organization

`src/App.tsx` coordinates the Laserfiche message lifecycle and shared save state. Feature-specific UI and data transformations live under `src/features/`, shared types live in `src/types.ts`, tab access is configured in `src/config/tabs.ts`, Laserfiche table labels and frontend field mappings are configured in `src/config/formTables.ts`, and request-status policy lives in `src/process/`. Vite bundles these TypeScript modules into the hosted static assets; this does not add separate hosting requirements.

## Deploy to GitHub Pages

The repository includes a GitHub Actions deployment workflow. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Push the `main` branch or run **Deploy to GitHub Pages** from the Actions tab to publish the site.

The live site URL is <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The workflow installs from this app's lockfile, builds the Vite site with the `/LF-Employee-Tabulator/` base path, and deploys the build artifact. Local development continues to use `/`.

## Laserfiche iframe setup

Embed one hosted page at <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The URL does not use a `view` parameter; the supplied Role determines which fields are editable.

The form script reads employees from table `93`, Worksite choices from table `111` (change detection field `112`), Role from field `110`, employee PII from table `123` (Birthdate and Gender field `178`), employee workprograms from table `124`, active flight details from table `99` (Requester field `180`, Rate field `181`), pending worker requests from table `160` (ready trigger `170`, Status field `175`, Requester field `177`), and the Do Not Hire List from table `186` (change trigger and EmployeeNumber field `187`). It derives `FullName` for pending rows as `LastName, FirstName` before sending the initialization package, matching the main employee table's name format. User Name is read from field `171`; Managers may start blank-status returning employee requests and may edit/cancel requested rows only when Requester matches that value. The lookup-done signals for the PII and workprogram tables are fields `128` and `129`; the employee table-ready signal is field `97`. Flight table columns are read from the table root, rather than as separate field reads. Child field IDs remain in the bridge only where needed for readiness or writes.

The employee-request grid uses a role-specific view over shared employee/request data. Managers see employee number, name, Work Program, current status, request status, Requester, Role, Rate, worksite, preferred arrival/departure, and read-only flight origin, destination, date, and time; they do not see Birthdate, Gender, flight number, or carrier. HR sees those shared request fields plus a visible read-only Role, Birthdate, Gender, Referrer, and the active flight number, carrier, destination, date, and time. Gender is joined from PII field `178`, read-only for existing employees, and editable only on new-request rows with `M` or `F` choices. Requester and Rate for returning employees are read from table `99` fields `180` and `181`; pending new-worker rows use table `160`. Managers see Requester for returning employees, but only see Rate when they are the Requester. A Manager's new-worker details are populated only when that Manager is the Requester. Rate is written to output table `71`, field `182`. HR headers wrap to multiple lines to preserve legibility at the wider column set. Work Program, Birthdate, Gender, HR Role, and Manager flight details are read-only. Only rows with a Work Program of `LMIA`, `Seasonal`, or containing `Temporary` (case-insensitive) can be manipulated by any role; all others are read-only. Managers cannot edit `Approved` records. HR may edit Request status only when its saved status is `Approved` or later. A staged status can be reverted to its saved value before Save for Review, and additional status transitions cannot be chained until Save for Review establishes a new baseline. Origin is visible to Managers and hidden in HR's view, but remains in the request data and save flow. Only one active flight record is maintained per employee. Request Status, worksite, and preferred date are per employee; HR edits to a flight's carrier, route, date, or time update all displayed employees using that flight number.

The Current Status, Request Status, and Work Program header filters are dropdowns. The Work Program choices are derived from the values present in the loaded employee rows. The Worksite filter is also a dropdown, with the supplied worksite choices and a Blank option.

The **Additional workers** tab separates read-only **Current Requests** loaded from table `160` from new requests entered in the app. Current requests use their negative `EmployeeNumber` values as page-side identifiers and also appear in the Employee Requests grid with unknown employee-only fields blank. Current Requests displays the Status value from the input table. Managers can cancel only their own current requests from the Employee Requests grid; this appends a row with Status `Cancel` to output table `151`. To add requests, the user selects a required Worksite and Role, enters a required quantity (up to 1,000), and may enter a Rate. The selected values are prefilled into that number of editable New Requests rows. Each row remains editable before **Save for Review**; Worksite, Role, and Work Program remain required, while Rate is optional. First Name and Last Name must either both be provided or both left blank; when provided, Referrer and at least one of Phone Number or Email are also required. Work Program choices are `Canadian`, `LMIA`, `(AG-GUAT)`, `(AG-JAM)`, `(AG-MEX)`, `(AG-OTHER)`, `(SAWP-JAM)`, and `(SAWP-MEX)`. Editable Role dropdowns and the employee-grid Role filter share one list: `Tractor Operator`, `Field Hand`, `Plant Worker`, and `Forklift Operator`. Additional-worker requests are written to table `151` with a generated `TempEmployeeNumber` (`T` plus an integer), unique against existing table values. Saved new-worker rows stay visible and can be removed before submitting the form; removal deletes the corresponding row from table `151`. This removal control does not apply to read-only Current Requests or saved employee request rows.

The HR-only **Flight Entry** demo tab accepts a worker-flight CSV and displays the parsed values in a table using the first row as headers. Parsing happens locally in the browser; this proof of concept does not upload, join, or save the CSV data. Tabs remain hidden until the initial data package has been received and validated.

The HR-only **Transfers** tab creates in-memory Spring (Returning) and Season End (Non-Returning) groups with up to 100 worker slots each. Workers can be assigned from the deduplicated list of Arrived employees whose Work Program is transfer-eligible SAWP; a worker can fill only one slot across all groups. Groups and assignments are drafts only: they do not change Request status, enter Save for Review, or persist across reloads. Transfer saving and loading are not implemented yet.

| Tab | Access | Description |
| --- | --- | --- |
| Approvals | SeniorManager | Review all requests in `Requested` status; approve as `Approved` or deny as `Management Refusal`. |
| Transfers | HR | Create in-memory Spring and Season End transfer groups and assign eligible Arrived workers. |

`HR`, `Manager`, and `SeniorManager` are recognized roles. SeniorManager inherits Manager permissions and has an additional Approvals tab, which opens by default on initial page load. The tab lists requests whose status is `Requested`; Approve stages `Approved` and Deny stages `Management Refusal`. Decisions stay visible and editable after **Save for Review** until form submission, and are restored from the output table when the iframe is initialized again. The bridge upserts each decision by EmployeeNumber in output table `183` (EmployeeNumber field `184`, Status field `185`) and checks `Approval` in Sections_Actioned after a successful approval save. Employee numbers in the Do Not Hire List (root `186`, EmployeeNumber field `187`) display Request status `Do Not Hire`; that status is read-only for every role. An absent or unknown role leaves the grid read-only and displays an error. The current Request status transition matrix is documented in [`src/process/request-status-matrix.md`](src/process/request-status-matrix.md) and implemented in `src/process/requestStatus.ts`.

Managers can start a returning-employee request when Request is Blank or Home. For an employee with Status `Active` and a Blank or Home Request status, the only Manager/SeniorManager transition is `Request Return`, not `Requested`; this treats the employee as already arrived and still requires an eligible Work Program. After requesting, Managers can enter a required Role and an optional Rate; both are editable only on their active request. Role is written to returning-request output table `71`, field `188`, and Rate to field `182` when supplied. SeniorManager-authored `Requested` statuses are saved as `Approved`; after Save for Review acknowledgement the row's Request status and baseline also become `Approved`. SeniorManagers may change an owned Approved request to `Management Refusal`. New additional-worker rows are saved as `Approved` for SeniorManagers and `Pending` for Managers or HR. Returning-employee Manager saves skip the new-hire-name and work-program output fields. Only the matching nonblank Requester can edit an active request or cancel it by clearing Request. For negative-ID additional-worker requests, the matching Manager can choose `Cancel`; this writes Status `Cancel` to table `151`. Managers may see another Requester for returning employees but not that employee's Rate; new-worker details are populated only for requests they own. HR's arrival-flight transitions are Approved → Flight Booked/HR Refusal/Employee Refusal, Flight Booked → Approved/Arrived/Flight Missed, and Flight Missed → Approved/Flight Booked/HR Refusal/Employee Refusal. For return flights, HR changes Request Return → Return Flight Booked → Home, or reverses Return Flight Booked to Request Return. Return Flight Booked is selectable and remains a booked status for flight-field editing. Transfer statuses are reserved for a future Transfers tab and are not selectable in the Requests editor; transfer eligibility, candidate transitions, and approval/end-date requirements are documented in the transition matrix. Seasonal table backups and resets to Blank are administered outside the app. A staged status can be reverted to its saved value before Save for Review; a second transition cannot be chained until the current status is saved. Flight fields are editable for HR only in booked statuses; carrier, route, date, and time remain locked until a flight number is entered. Preferred arrival/departure dates are constrained to tomorrow or later.

The employee grid labels the employee's existing status as **Status** and the request workflow status as **Request**.

The hosted iframe is already embedded in the form. The LFForm sandbox sends `employee-tabulator:hello` to child frames using the exact hosted origin as `targetOrigin`, retrying for up to 60 seconds. The hosted page accepts messages only from `https://sandbox-forms.laserfiche.ca`, replies to the hello sender with `employee-tabulator:ready`, then accepts init and save acknowledgements only from that same sandbox window. Messages back to Laserfiche target the sandbox origin; the page does not use `window.parent` as the data channel.

While the page waits for initialization, the bridge sends `employee-tabulator:loading-progress` updates after each required component arrives. The page displays a progress bar and a named Loaded/Waiting list for Employees, Do Not Hire List, employee PII (HR only), Work Programs, Flights, Worksites, Pending Worker Requests, and User Role. The page then receives one versioned `employee-tabulator:init` payload. Version 3 sends raw table rows keyed by Laserfiche labels, plus each table's column labels, attribute names, component types, and field IDs. `src/config/formTables.ts` is the app-side source of truth for mapping those labels to displayed fields and checking expected columns. The app replies with missing/unexpected-column diagnostics; the bridge logs the report in the Laserfiche form console. Empty tables are reported as unverifiable rather than as missing every expected column. The app accepts legacy version 2 packages during rollout. For the new additional-worker output contract, deploy the embedded form script before the app update; legacy additional-worker payloads missing required fields are rejected during rollout. Tab data is built by named form-side functions after the required table-ready signals arrive. The legacy top-level aliases are retained temporarily so the page and form script can be deployed separately:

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
        employeePii: [{ EmployeeNumber: "4790", Birthdate: "1990-01-01", Gender: "F" }],
        employeeWorkprograms: [{ EmployeeNumber: "4790", Workprogram: "Canadian" }],
        flights: [{ EmployeeNumber: "4790", RequestStatus: "Requested", Farm: "North Farm", FlightNumber: "AC123" }],
        pendingWorkerRequests: [{ EmployeeNumber: "-1", Requester: "Manager Name", Worksite: "North Farm", Role: "Field Hand", WorkProgram: "Canadian", Rate: "18.00", FirstName: "Camila", LastName: "Diaz Rodriguez", FullName: "Diaz Rodriguez, Camila", Status: "Pending", Referrer: "Referral Name" }],
      },
      additionalWorkers: {
        currentRequests: [{ EmployeeNumber: "-1", Requester: "Manager Name", Worksite: "North Farm", Role: "Field Hand", WorkProgram: "Canadian", Rate: "18.00", FirstName: "Camila", LastName: "Diaz Rodriguez", FullName: "Diaz Rodriguez, Camila", Status: "Pending", Referrer: "Referral Name" }],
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
    role: "HR",
    userName: "Example User",
    employees: [{ EmployeeNumber: "4790", FullName: "Diaz Rodriguez, Camila", Status: "Active" }],
    worksites: [{ Worksite: "North Farm" }, { Worksite: "South Farm" }],
    flights: [{ EmployeeNumber: "4790", RequestStatus: "Requested", Farm: "North Farm", FlightNumber: "AC123" }],
  },
}
```

The required data components are employee table `93` (ready signal `97`), employee PII `123` (ready signal `128`, HR only), employee Work Programs `124` (ready signal `129`), flight table `99` (lookup-ready field `101`), Worksite table `111` (change signal `112`), pending worker requests `160` (ready trigger `170`), and role `110`. User Name is read from field `171` during package creation. The form logs the required component names/field IDs at startup and a component-ready message as each signal arrives. Once the iframe connects, package sending is debounced for one second after all required signals arrive, with a 20-second maximum wait to accommodate sequential lookups over large tables. If the maximum wait expires, the package is sent anyway and missing component names are logged; this handles empty tables whose ready trigger never fires. All-blank table rows are filtered from initialization data before sending. Until the initial package is sent, it logs the remaining components every 10 seconds. It does not log row contents. The app maps table labels according to `src/config/formTables.ts`, joins employee, PII, and work-program rows by employee number, and includes Birthdate and Gender only for HR. The package builder omits tabs the current role cannot access.

Autocomplete suggestions include flights with a future date and flights today only when their time is still ahead; past or undated flights are not suggested. Existing flight data remains available for lookup if a number is entered manually. Selecting an existing flight number fills its carrier, route, and date/time; entering a new number clears those details for manual entry. Date/time values use the LFForm DateTime shape `{ dateStr, timeStr? }`.

The Airline column is a dropdown with Air Canada, WestJet, Porter Airlines, Air Transat, Flair Airlines, and Canadian North. Existing carrier values outside this list are preserved until changed.

**Save all changes** sends pending employee edits, unsaved additional-worker requests, and approvals together, regardless of which tab is open. The page sends one versioned `{ type: "employee-request:save", schemaVersion: 3, operationId, changes }` message. Its `changes` object has the available employee, additional-worker, and approval components, each containing a `requests` array. The flat `requests` alias is temporarily included for compatibility with the older form script. Flight Entry remains a local-only demo and is not included in Save. The form routes nonnegative employee requests to table `71` and negative pending-worker requests to table `151`; when a negative-ID request has flight details, its employee number and flight fields are also written to table `71`. New additional-worker requests go to table `151` and receive a `TempEmployeeNumber` (`T{integer}`) that is unique against existing table values. The bridge currently appends rows rather than updating an existing row by this identifier. Logging includes component keys and row counts only—not row contents. On failure it reports completed components; rows from a failed component are removed where possible. Retrying the same bundle reuses its operation ID and skips completed employee, pending-flight, and pending-worker output writes. The bridge accepts legacy save schema v2, but older additional-worker records missing the new required fields are rejected.

The bridge updates the non-user-facing Sections Actioned checkbox (`150`) after successful writes. For Managers, existing employee requests mark `Rehire`, while new-employee requests mark `ManagerHireRequest`; HR employee and new-employee requests mark `Flight`. Removing saved requests recalculates the Manager sections independently from tables `71` and `151`; HR's `Flight` section remains checked while either output table has rows. Checkbox writes set both the checked `value` choices and unchecked `otherChoiceValue` choices.

**Employee request output (table `71`)**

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
| Rate | 182 |
| Role (Manager/SeniorManager returning requests) | 188 |

**Additional-worker output (table `151`)**

| Output column | Field ID |
| --- | ---: |
| Worksite | 152 |
| Role | 153 |
| Work Program | 159 |
| Rate | 154 |
| First Name | 155 |
| Last Name | 163 |
| Temp Employee Number | 176 |
| Status | 174 |
| Referrer | 156 |
| Phone Number | 157 |
| Email | 158 |
| Gender | 179 |

Blank employee-request status, farm, and flight number values are written as `Cancel`, `TBD`, and `TBD`; blank dates use `{ dateStr: "1900-01-01" }`. New table `151` rows receive Status `Pending`; pending requests read from table `160` retain their existing Status when saved. HR-edited Gender for a pending/new worker is written to table `151`, field `179`; existing employee Gender is read-only. Table `71` saves do not write New Hire Name or Work Program; additional-worker names and Work Program are written to table `151`. Phone Number, Email, and Referrer are no longer written to table `71`. There is no separate flight output table or second iframe.

After a save starts, the bridge overwrites CustomHTML field `122` with a saving notice. After a successful save, it overwrites the field with a Review summary of all successful saves in the current page session, including employee names and flight details. New-worker requests with names or contact information are listed individually under **Specific New Worker Requests**; requests without names or contact information are grouped by worksite under **Unspecified New Worker Requests**. Temporary negative employee numbers are not shown in the summary. Removing a saved new-worker request also updates the summary. The summary is held in memory and does not persist across a page reload.

The form's `Submit_Status` field (default `True`) is a submission latch. The bridge sets it to `False` before writing output rows and back to `True` only after all writes succeed. The `onFormSubmission` handler blocks submission while the latch is false or the save has failed.

The page also requests the browser's generic before-unload confirmation while employee changes are pending or have been saved into the form but not submitted. The form checks for pending page edits before allowing submission; on a valid submission, it clears the warning so the browser does not interrupt the submit flow. Browser policy and the Laserfiche iframe configuration control whether the confirmation appears, so this is a best-effort warning rather than a guarantee.
