# LF-Employee-Tabulator Architecture Context

## System purpose

LF-Employee-Tabulator is a hosted, browser-only employee travel and accommodation request UI embedded in a Laserfiche Cloud form. It virtualizes a large employee grid (3,000+ rows), applies role-based edit rules, and sends changed data back to the form for Laserfiche table writes.

It is not a standalone employee system or API service. Laserfiche remains the source of truth and the form script is the data and write bridge.

## Current architecture

```text
Laserfiche form
  -> LFForm table/field APIs -> form.js
  -> postMessage (employee-tabulator:init/save) -> React/Vite hosted page
  -> Tabulator grid + local React state
  -> postMessage acknowledgements/results -> form.js
  -> LFForm table/field writes and submission latch
```

- **Host page:** React 19, TypeScript, Vite, Tabulator 6.5.
- **Entry points:** `LF-Employee-Tabulator/src/main.tsx` mounts `App.tsx`.
- **Application composition:** `LF-Employee-Tabulator/src/App.tsx` coordinates shared state, the Laserfiche message lifecycle, and cross-feature save/submission behavior. Feature UI and domain helpers are kept in `src/features/`.
- **Form-table contract:** `LF-Employee-Tabulator/src/config/formTables.ts` is the app-side source of truth for expected Laserfiche table columns, accepted Laserfiche labels, and canonical UI row fields. Keep its contracts aligned with displayed feature columns.
- **Laserfiche bridge:** repository-root `form.js` reads/writes form fields and tables, validates save components, coordinates retries, updates the submission summary, and gates form submission.
- **Deployment:** GitHub Pages via `.github/workflows/pages.yml`; Vite uses `/LF-Employee-Tabulator/` as the production base and `/` locally.
- **Trust boundary:** page assets are public, but runtime employee data is exchanged only through the authorized iframe session. Messages are pinned to `https://sandbox-forms.laserfiche.ca` and `https://jealous-fruits.github.io/LF-Employee-Tabulator/`.

## Components

| Component | Responsibility |
|---|---|
| Employee requests grid | Browse employees; edit status transitions, farm, preferred dates, and flight fields according to role |
| Additional workers | Review read-only current worker requests; create temporary negative-number worker rows, add identity/contact details, save, and remove before submission |
| Approvals | SeniorManager-only list of all `Requested` records; approve or deny with `Management Refusal` |
| Flight Entry | HR-only local CSV parser/demo; data is not uploaded or saved |
| Accommodation Overview | Browse accommodations and maintain email roll-call selections |
| Accommodation Management | HR-only local create/edit drafts; currently acknowledged as a save component but intentionally discarded by `form.js` |
| Worker Accommodation | Role-gated placeholder; no write implementation |
| Tabulator integration | Virtualized filtering, editing, row tracking, flight-wide updates, and status/farm/flight editors |
| Form bridge | Read fields/tables, package init data, write output rows, synchronize roll call, maintain retry state and submission controls |

Main repository surfaces:

- `LF-Employee-Tabulator/src/App.tsx`: application shell and cross-feature/Laserfiche orchestration
- `LF-Employee-Tabulator/src/types.ts`: shared row, message, tab, and feature types
- `LF-Employee-Tabulator/src/config/tabs.ts`: role-aware tab definitions
- `LF-Employee-Tabulator/src/config/formTables.ts`: table label aliases, row normalization, and schema comparison
- `LF-Employee-Tabulator/src/features/employeeRequests/`: employee row mapping/snapshots, flight helpers, Tabulator columns/editors, and employee grid panel
- `LF-Employee-Tabulator/src/features/approvals/`: SeniorManager pending-request approval panel
- `LF-Employee-Tabulator/src/features/additionalWorkers/`: additional-worker payload/options and request panel
- `LF-Employee-Tabulator/src/features/flightEntry/`: local CSV parsing, CSV state hook, and preview panel
- `LF-Employee-Tabulator/src/features/accommodations/`: accommodation data helpers and overview/management/placeholder panels
- `LF-Employee-Tabulator/src/lib/`: shared date/time conversion and save operation ID helpers
- `LF-Employee-Tabulator/src/process/requestStatus.ts`: role-based request status transitions and booked-status classification
- `LF-Employee-Tabulator/src/process/request-status-matrix.md`: human-readable current transition matrix
- `LF-Employee-Tabulator/src/App.css`: application/grid styling
- `LF-Employee-Tabulator/src/index.css`: global styling
- `form.js`: Laserfiche form-side integration
- `LF-Employee-Tabulator/README.md`: product, field, role, and deployment documentation
- `LF-Employee-Tabulator/LF-DATA-FLOW-RISK-REVIEW.md`: security and data-flow review

## Data model

Runtime data is message payload data, not a browser database or persisted application store.
- **Employee row:** employee number, full name, work program, optional HR birthdate and Gender, current status, request status, farm, preferred arrival/departure, and active flight fields. The bridge reads Do Not Hire List root `186`, EmployeeNumber field `187`; matching request rows override Request status to `Do Not Hire` and are never editable for that status, regardless of role.
- **Flight row:** employee number plus flight number, carrier, origin, destination, combined LF DateTime, request/farm/arrival, returning-employee Requester (table `99`, field `180`), and Rate (field `181`).
- **Temporary worker:** session-local row ID and negative employee number; Worksite, Role, Work Program, Rate, optional paired First Name/Last Name, Referrer, optional phone/email, and saved state.
- **Current worker request:** row read from the pending requests table at root `160` (ready trigger `170`, Status field `175`, Requester field `177`), keyed by its unique negative `EmployeeNumber`. The bridge derives `FullName` in `LastName, FirstName` format and includes it in the initialization package to match main employee rows. HR sees Requester, Referrer, and Rate; Managers and SeniorManagers see their own new-worker details, while another Manager's Requester may be shown without the new-hire fields or Rate.
- **Additional-worker output:** table root `151`; Worksite `152`, Role `153`, Rate `154`, First Name `155`, Referrer `156`, Phone Number `157`, Email `158`, Work Program `159`, Last Name `163`, Status `174`, TempEmployeeNumber `176`, and Gender `179`. New requests are initialized as `Pending`; existing request Status values are preserved when saved. HR can set Gender to `M` or `F` on negative-ID request rows; existing employee Gender from PII field `178` is read-only. Each appended row receives a `T{integer}` identifier, allocated uniquely against existing table values.
- **Approval decision:** SeniorManager output table root `183`; EmployeeNumber `184`, Status `185`. Status is restricted to `Approved` or `Management Refusal`. Writes upsert by employee number so a saved decision can be revised before final form submission; initialized decisions are read back from this table.
- **Accommodation record:** unit ID, property/accommodation name, type, address, status, ownership, rental dates, units, rooms, and approved capacity.
- **Save bundle:** schema v3 `employee-request:save` with `operationId` and component requests for employee requests, additional workers, SeniorManager approvals, roll-call accommodations, and optional accommodation-management changes. The bridge accepts v2 for legacy compatibility, but requires current additional-worker fields and validation.
- **Local bookkeeping:** dirty row snapshots, original flight snapshots, save operation state, retry operation/fingerprint, and review-summary state live in React refs/state or form-script memory.
- **Form table package:** `form.js` reads the Worksite table at root field 111 and listens for changes on field 112. It sends init schema v3 raw table rows keyed by Laserfiche labels and `tableColumns` metadata (`label`, `attributeName`, `componentType`, `fieldId`, and row count). Initial package reads filter records only when every column is blank; output-table reads keep blank rows so appends use correct table indices. The app also accepts legacy v2 packages during rollout. It maps labels to canonical row fields and checks the received columns against its configured contracts. Empty tables are reported as unverifiable, not as missing every column.
- **User identity:** the bridge reads User Name from field `171` into initialization data. Managers can start a request for a returning employee whose Request status is blank; the app assigns the current User Name as Requester locally. Editing/cancelling an active request and seeing its Rate require an exact trimmed Requester/User Name match. New-worker details are populated only for matching Requester values.

Only the Laserfiche form persists data. The page does not use browser storage or a backend. A reload loses unsaved edits, temporary-worker state, and the in-memory review summary; saved approval decisions are restored from table `183` until the form is submitted.

## Key workflows

1. **Handshake and initialization**
   - `form.js` discovers the hosted frame and sends a hello retry loop.
   - The page replies ready, validates the origin/source, then receives one versioned init payload.
   - The bridge debounces package sending for one second after all required employee, Do Not Hire List, PII, work-program, accommodation, flight, worksite, pending-worker-request, and role signals arrive. Do Not Hire List root `186` doubles as its readiness signal because no separate trigger field was provided. It forces a send after 20 seconds from iframe connection even if triggers are missing, logging the missing component names; this accommodates sequential lookups over large tables and empty tables with no change event.
   - The bridge packages raw rows keyed by Laserfiche labels and column metadata. The page maps labels using `src/config/formTables.ts`, joins employee, PII, and work-program rows, compares received columns with expected contracts, and returns a schema report to the bridge for logging. The app accepts init schema v2 for rollout compatibility. Deploy the updated form bridge before the app's new additional-worker schema; legacy worker payloads without the new required fields are rejected.

2. **Role-based employee edit**
   - Manager and HR transitions are centralized in `src/process/requestStatus.ts`; the current matrix is in `src/process/request-status-matrix.md`. HR moves requests to `Approved` before booking or rebooking and can refuse from either `Requested` or `Approved` with `HR Refusal` or `Employee Refusal`.
   - `SeniorManager` inherits Manager permissions and sees an Approvals tab containing records whose Request status is exactly `Requested`. Approve stages `Approved`; deny stages `Management Refusal`. Decisions remain visible and editable after **Save for Review** and until final form submission, and are initialized from existing rows in the approval output table. The bridge upserts decisions by EmployeeNumber into output table root `183` (EmployeeNumber `184`, Status `185`), restricts Status to `Approved` or `Management Refusal`, and checks `Approval` in Sections_Actioned after a successful approval save.
   - The employee-request grid uses role-specific columns over shared rows: Managers see Requester and Rate columns plus read-only flight origin, destination, date, and time, without Birthdate, Gender, flight number, or carrier; HR sees Requester, Referrer, Rate, Birthdate, Gender, flight number, and carrier. Gender is joined by employee number from PII field `178`; only negative-ID requests are editable, with `M`/`F` choices. HR column headers wrap and widths prioritize long names/destinations over compact numeric/date values.
   - Returning-employee Requester and Rate are read from table `99` fields `180` and `181`. A Manager may start a blank-status returning request; the app assigns the current User Name as Requester locally, then only that Manager may edit/cancel it. The owning Manager can enter Role and Rate after requesting; both are required before save. Role is written to output table `71`, field `188`, and Rate to field `182`. Returning-employee Manager saves skip the new-hire-name and work-program output fields. Rate is visible only to its Requester. New-worker details are populated only when Requester matches the current Manager; Requester remains visible for returning employees.
   - For negative-ID additional-worker requests, the matching Manager can choose `Cancel`; the save payload writes Status `Cancel` to table `151`.
   - HR edits flight fields only for appropriate booked states.
   - Do Not Hire List matches override Request status to `Do Not Hire` and lock that status for all roles.
   - Flight edits sharing a flight number can update matching displayed rows.
   - Selecting a known future flight fills its definition; manually entering a new flight clears it for entry.

3. **Additional worker and accommodation edits**
   - Bulk worker actions generate session-local negative employee numbers.
   - Pending worker requests are read from root `160`, shown read-only in the Current Requests section, and included in the Employee Requests grid with blank employee-only data. Managers can cancel their own request from the grid; that writes Status `Cancel` to table `151`. Saving a negative-number row routes worker details to table `151`; if flight details are present, its employee number and flight fields are also written to table `71`. Nonnegative employee rows continue to table `71`.
   - Pending worker rows are appended to table `151`; `TempEmployeeNumber` identifies each written row, but the bridge does not update existing rows by that identifier, so repeated saves can create duplicate output rows.
   - Roll-call toggles track Unit ID selections and differences from the form baseline.
   - Accommodation Management queues create/update drafts locally; it currently has no write destination.

4. **Save and retry**
   - `Save all changes` validates and combines pending components into one schema-v3 bundle.
   - `form.js` writes nonnegative employee requests and negative-ID flight details to table `71`; negative-ID worker details and new additional-worker requests go to table `151`, including HR-edited Gender in field `179`. It records completed writes and returns success/error/partial information.
   - Manager employee requests mark `Rehire`; manager new-worker requests mark `ManagerHireRequest`. HR request saves mark `Flight`. These flags are independently recalculated after saved worker rows are removed.
   - The same bundle fingerprint reuses its operation ID so retries avoid duplicate writes.
   - Failed or partial operations retain unsaved data and surface completed-component counts.

5. **Submission**
   - `Submit_Status` is set False before writes and restored True after success.
   - The form asks the page whether pending edits/saves exist before submission.
   - Successful saves update a review summary and set a best-effort before-unload warning.

## Known technical debt

- `App.tsx` remains the central coordinator: message-handshake/save state, grid lifecycle, and some feature actions are still owned by the root component. Keep feature-specific display and pure transformations in their feature modules; extract additional hooks as state ownership becomes clearer.
- No automated test suite or test runner is present. Changes are primarily covered by manual/build verification.
- Worker Accommodation is a placeholder.
- Accommodation Management changes are intentionally not persisted; the page can queue and transmit them, but `form.js` discards them.
- The additional-worker table has no stable request ID; saved-row removal relies on an in-memory mapping from the negative temporary employee number to its table row index.
- Pending requests sourced from table `160` have a negative identifier for page-side identity. Table `151` now persists a separate `TempEmployeeNumber`, but saved-row removal and update behavior still rely on in-memory row indices; writes remain append-only.
- Saved standard employee rows cannot be removed from the page; only saved temporary-worker rows can be removed.
- Legacy top-level save/init aliases and flat save `requests` remain for separate form/page deployment compatibility.
- `formTables.ts` duplicates the frontend's consumption contract at the app boundary; keep expected table fields synchronized with the feature grids and mappings.
- The `Status` and `Request_Status` concepts are normalized through ad hoc field fallbacks and snapshots.
- Role authorization is enforced by client UI and form bridge validation, not a server service.
- Review summaries are session-only and lost on reload.
- The before-unload/submission warning depends on browser and iframe behavior and is only best effort.
- `form.js` contains substantial stateful, imperative integration logic and duplicated compatibility handling.
- The data-flow risk review should be revalidated whenever hosts, origins, dependencies, access, or deployment credentials change.

## Future roadmap

- Implement persistent Accommodation Management writes.
- Implement Worker Accommodation and batch/individual assignment workflows.
- Implement Reservation review and accommodation/room updates.
- Continue extracting cohesive stateful workflows from `App.tsx` into feature hooks, especially the Laserfiche bridge and employee-grid lifecycle, without splitting `form.js`.
- Add unit/component tests for role transitions, flight propagation, payload shape, retry behavior, and submission guards.
- Add integration tests using a mock Laserfiche message bridge.
- Remove legacy aliases after both iframe deployments are consistently upgraded.
- Add a stable identifier to additional-worker rows so saved requests can be recovered and managed after reloads.
- Improve saved-row removal and audit/review behavior for standard employees.
- Persist or reconstruct review summaries and save state safely across reloads where Laserfiche permits it.
- Expand CI from build-only to lint, tests, and production artifact verification.
