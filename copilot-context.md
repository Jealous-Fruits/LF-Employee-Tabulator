# LF-Employee-Tabulator — Model Context

Read this before you change code. It describes the system as it exists in the code. Where the code and the README disagree, the source (`form/form.ts`, `src/`) is authoritative. Known drift is listed in §9.

**Migration note:** The employee management input and output are now Sets `190` and `211`. Descriptions below mentioning input tables `99`/`160` or output tables `71`/`151`/`183` describe the retired bridge contract; consult `form/form.ts` and the app README for current behavior.

## 1. What this is

- A **static React/Vite page** hosted on GitHub Pages and embedded as an iframe in a **Laserfiche Cloud form**. It handles employee travel/hiring requests, additional-worker requests, and SeniorManager approvals.
- **Laserfiche is the only data store.** The page has no backend, no browser storage, and no API calls. All data arrives via `postMessage` and leaves via `postMessage`.
- **`form.js`** (repo root) is the Laserfiche form script, called "the bridge". It reads form fields/tables with `LFForm`, packages them for the page, validates save bundles, writes output tables, and gates form submission.
- Scale: the employee grid holds 3,000+ rows and relies on Tabulator virtualization.

## 2. Repository map

```text
form.js                                  Generated Laserfiche bridge output (ignored locally, deployed manually to the LF web editor; CI does not publish it).
..\lf-form-builder\                      Local-only companion tool for building and making larger changes to form.js; this repository is never pushed to Git.
.github/workflows/pages.yml              Build + deploy app to GitHub Pages on push to main (Node 22, npm ci, npm run build). No lint/test step.
copilot-context.md                       This file.
LF-Employee-Tabulator/                   The Vite app (all npm commands run here)
  form/                                  TypeScript bridge source (form.ts); js-form.js is the JavaScript reference copy.
  README.md                              Product/field/role/deployment docs (partially stale, see §9)
  vite.config.ts                         base '/LF-Employee-Tabulator/' when GITHUB_ACTIONS is set, else '/'; React Compiler via @rolldown/plugin-babel
  src/main.tsx                           Mounts <App/>
  src/App.tsx                            ~1.2k-line root: message handshake, init normalization, Tabulator lifecycle, save/retry, all cross-tab state
  src/types.ts                           Shared types: EmployeeRow, RequestRow, TemporaryWorkerRow, CurrentWorkerRequest, SaveComponentKey, RequestChangeSet, PageTab, PendingOperation
  src/config/tabs.ts                     TAB_DEFINITIONS (id, roles, saveComponent, category) + buildVisibleTabs(role)
  src/config/workerRoles.ts              WORKER_ROLE_OPTIONS: the shared potential-role list for every editable Role dropdown/filter
  src/config/formTables.ts               FORM_TABLE_SCHEMAS: expected LF table columns + label aliases → canonical fields; normalizeFormTableRows, compareFormTableColumns
  src/process/requestStatus.ts           Role → Request-status transition tables; isManagerRole; isBookedRequestStatus
  src/process/request-status-matrix.md   Human-readable copy of the transition policy (keep in sync)
  src/features/employeeRequests/
    data.ts                              buildEmployeeRequestsInitData (init payload → rows), buildRequestRows, toRequestPayload, buildTabSaveChanges, requestSnapshot/flightSnapshot
    columns.ts                           requestColumns (role-specific column sets), isCellEditable (THE cell-permission function), editors (status, airline, flight number), header filters
    flight.ts                            FLIGHT_FIELDS, AIRLINE_OPTIONS, flight definition map + future-flight autocomplete
    EmployeeRequestsPanel.tsx            Grid container (Tabulator mounts into its ref)
  src/features/additionalWorkers/        model.ts (validation, payload, ROLE/PROGRAM option lists, MAX_WORKERS_PER_ADD=1000), AdditionalWorkersPanel.tsx
  src/features/approvals/                ApprovalsPanel.tsx (SeniorManager)
  src/features/transfers/                TransfersPanel.tsx and model.ts (HR-only transfer groups, slot assignments, and validation)
  src/features/flightEntry/              csv.ts (RFC-ish CSV parser), useFlightCsv.ts, FlightEntryPanel.tsx (local-only demo)
  src/lib/dateTime.ts                    LF DateTime {dateStr, timeStr "hh:mm:ss AM"} ↔ grid "YYYY-MM-DD"/"HH:mm"
  src/lib/operationId.ts                 crypto.randomUUID save operation IDs
  src/App.css, src/index.css             Styling
```

Stack: React 19.2, TypeScript ~6.0 (strict via `tsc -b`), Vite 8, Tabulator 6.5 (`TabulatorFull`), ESLint 10 + typescript-eslint + react-hooks + react-refresh, babel-plugin-react-compiler.

## 3. Commands and verification

Run all commands from `LF-Employee-Tabulator/`:

| Purpose | Command |
|---|---|
| Install | `npm ci` |
| Dev server (sits in "Waiting for employee data" without the Laserfiche host) | `npm run dev` |
| Type-check + production build (the CI gate) | `npm run build` |
| Lint the app and TypeScript bridge | `npm run lint` |
| Type-check + emit the Laserfiche bridge | `npm run build:form` |

- Run `npm run build:form` from `LF-Employee-Tabulator/` before `node --test form.test.cjs form.input.test.cjs` from the repository root. Bridge regression tests cover input discovery and output writes. `npm test` runs the focused application tests. The bridge output is generated locally and must be deployed manually.
- End-to-end behavior can be exercised only inside the Laserfiche sandbox form.
- The build warns about a chunk over 500 kB (Tabulator). This is expected.

## 4. Runtime architecture and message protocol

```text
Laserfiche form (LFForm) ── form.js ──postMessage──▶ iframe: GitHub Pages app (App.tsx)
                                     ◀──postMessage──
```

**Origin pinning:**
- The app accepts messages only from `https://sandbox-forms.laserfiche.ca` (`LF_SANDBOX_ORIGIN` in App.tsx). It requires `event.source === formWindow`, which is captured from the hello sender.
- The bridge accepts messages only from origin `https://jealous-fruits.github.io` (`TABULATOR_ORIGIN`; origin only, not the path). It requires `event.source === tabulatorWindow`, which is captured from the `ready` sender.
- Neither side uses `window.parent` as the data channel.

| Direction | `type` | Purpose |
|---|---|---|
| form → app | `employee-tabulator:hello` | Sent to every child frame every 1 s for up to 60 s |
| app → form | `employee-tabulator:ready` | Reply to hello; the bridge then starts the init wait |
| form → app | `employee-tabulator:loading-progress` (`progress.role`, `progress.components`) | Sent when the bridge connects and after each required data component arrives. The page renders loaded/waiting component names and a progress bar |
| form → app | `employee-tabulator:init` (`schemaVersion: 3`; the app also accepts 2) | One-time data package (§5) |
| app → form | `employee-tabulator:table-schema-report` | Result of `compareFormTableColumns`; the bridge only logs it |
| app → form | `employee-request:save` (`schemaVersion: 3`, `operationId`, `changes`, legacy flat `requests`) | Save bundle (§7) |
| app → form | `employee-request:remove-temporary-workers` (`employeeNumbers`) | Delete saved additional-worker rows from output set 211 |
| form → app | `employee-request:saved` / `employee-request:save-error` / `employee-request:workers-removed` | Save results. Errors include `completedComponents` |
| form → app | `employee-tabulator:submission-check` | Sent from `LFForm.onFormSubmission`. The bridge allows 2 s for a reply |
| app → form | `employee-tabulator:submission-ready` / `employee-tabulator:submission-blocked` | Blocked if there are unsaved changes or a save is in flight |

**Init timing (bridge):**
- Each data component is "received" when its ready-trigger field fires.
- After the iframe connects, the bridge sends the package 1 s (debounced) after all required components arrive.
- If components other than management input `190` are still missing 20 s after connection, the bridge force-sends and logs the missing names. Set `190` must first signal readiness through its trigger or the lookup rule `1` fallback.
- While waiting, the bridge logs pending components every 10 s.
- The package is sent **once** per form load; there is no refresh.

## 5. Laserfiche field registry (`FIELD_IDS` in form.js)

| Purpose | IDs |
|---|---|
| Employee table (input) | table `93`; final child field discovered for readiness |
| Do Not Hire List (input) | table `186`; final child field discovered for readiness |
| Employee PII (input, **HR only**) | table `123`; final child field discovered for readiness |
| Employee Work Programs (input) | table `124`; final child field discovered for readiness |
| Employee management input | set root `190`; readiness field discovered from metadata; lookup rule `1` supplies a five-second empty-result fallback |
| Employee management output | set root `211`; same field labels/types as input, upserted by Employee_Number |
| Transfer groups input / output | tables `234` / `241`; matching `TransferGroupID`, `TransferType`, `Business`, `Slots`, `StartDate`, `EndDate` columns; StartDate and EndDate are Date |
| Worksites (input) | table `111`; final child field discovered for readiness |
| Role / User Name | `110` / `171` |
| Sections_Actioned checkbox | `150`. Options: Rehire, ManagerHireRequest, Flight, Approval, Transfer, Join |
| Save summary (CustomHTML) | `122` (overwritten via `changeFieldSettings`) |
| Submit latch | variable `Submit_Status` ("True"/"False") |

**Reads:**
- `toTabulatorData()` converts LF table values into rows keyed by **column label**. It also records `tableColumns[tableKey] = {rowCount, columns:[{label, attributeName, componentType, fieldId}]}`.
- Input-table reads drop all-blank rows. Output-table reads keep blank rows so append indices stay correct.

**Label mapping (app side):** `formTables.ts` normalizes labels by lowercasing and stripping non-alphanumerics. It maps each label or attributeName to a canonical field (for example `EmployeeNumber` → `Employee_Number`, `RequestStatus` → `Request_Status`, `RequestedArrival` → `Requested_Arrival`).

**Init package shape:** `data = { role, userName, shared:{worksites}, tabs:{employeeRequests:{employees, doNotHireEmployeeNumbers, employeePii, employeeWorkprograms, flights, pendingWorkerRequests}, additionalWorkers:{currentRequests}, approvals?:{decisions,rates}, transfers?:{groups,assignments}, flightEntry?:{}}, tableColumns, Role, employees, worksites, flights }`.
- `approvals` is included for SeniorManager only; `transfers` and `flightEntry` for HR only. Transfer groups load by merging table `234` input with table `241` output; output rows with `TransferType: "Deleted"` are tombstones. Employee assignments come from `TransferGroupID` in management sets `190`/`211`.
- The capitalized and top-level duplicates (`Role`, `employees`, `worksites`, `flights`) are legacy aliases.

## 6. Roles, tabs, and permissions

Recognized roles: `HR`, `Manager`, and `SeniorManager`. SeniorManager inherits all Manager behavior and adds the Approvals tab (`isManagerRole` is true for both Manager and SeniorManager). Any other role produces an error state and no tabs.
After the initial valid init package, SeniorManagers land on the Approvals tab by default; later compatible re-initialization preserves the user's selected visible tab.

| Tab (`PageTab`) | Roles | Save component | Notes |
|---|---|---|---|
| employee-requests | all | `employeeRequests` | Tabulator grid |
| additional-workers | all | `additionalWorkers` | Read-only Current Requests (input set 190) plus New Requests editor |
| approvals | SeniorManager | `approvals` | Every row whose Request is exactly `Requested`, including negative-ID pending workers; Referrer is visible and optional Rate edits are saved with an approval or denial |
| transfers | HR | `transfers` | Groups save to table `241`; employee links save to output set `211` by Employee_Number |
| flight-entry | HR | — | Local CSV preview; nothing is uploaded or saved |

The bridge keeps its own allow-list (`TAB_DEFINITIONS` in form.js, keyed by save component with `saveEnabled` and roles). It rejects save components the role may not use. Transfer group input table `234` is HR-only; the bridge validates and writes group rows to output table `241`, and updates linked employee `TransferGroupID` values in output set `211`.

**Join (HR):** The `join` tab pairs a real employee (non-negative `Employee_Number`) with an anonymous one (negative). It displays merge fields horizontally in two rows (real and anonymous). Each value is a button with `aria-pressed` indicating the highlighted selection; clicking the other populated value switches the source. Saved/saving joins and fields with only one populated value are locked. Farm, role, rate, and flight fields default to the anonymous record; phone, email, and gender default to the real employee. If only one side has a value, that populated side is selected automatically, except work program: both values remain visible, but work program is always locked to the real employee, even if blank. The UI shows a Locked badge and striped selection, and the bridge enforces the real source regardless of payload overrides. Employee number and name always remain from the real employee. The app sends the pair plus `Merge_Field_Sources` in save component `join`; the bridge builds the merge from sets `190`/`211`. The real record's 211 row gets `Request_Status: "Join"` plus the selected values; the anonymous row gets `Request_Status: "Join"` only and is deleted downstream. Saving marks `Join` in Sections_Actioned (the `Join` option must exist on field 150 in the form designer).

Join work-program choices use `Requested_WorkProgram`, falling back to the real employee's current program from table `124` when blank. Grid normalization retains each record's own raw flight in `__joinFlight` so Join does not substitute another employee's itinerary based only on a shared flight number. The Join UI field `Flight_Date` maps to `Merge_Field_Sources.Flight_DateTime` in save requests.

**Transfers (HR):** Groups load from input table `234`, with output table `241` overriding by `TransferGroupID`; output rows whose `TransferType` is `Deleted` remove the matching input group. The app writes group metadata to `241` and employee assignments to `TransferGroupID` in output set `211`. Spring groups are returning and require start/end dates; Season End groups are non-returning and require only a start date. Each group has 1-100 slots. Assignments are unique by employee number across groups and can be cleared or removed with their group. Candidates are deduplicated current rows with Request `Arrived`, a nonnegative employee number, and an eligible SAWP Work Program. This tab does not write Request status or enforce transfer approvals/completion.

**Request-status transitions** (`requestStatus.ts`; also documented in `request-status-matrix.md`):
- Manager/SeniorManager:
  - Blank/Home → Requested
  - Blank/Home → Request Return when employee Status is Active
  - Management Refusal → Requested for existing employees
  - Requested → Blank (also Cancel when the row is a negative-ID additional-worker request)
  - Arrived ↔ Request Return
  - SeniorManager Approved → Management Refusal
- HR:
  - Approved → Flight Booked, Arrived, HR Refusal, Employee Refusal
  - Flight Booked → Approved, Arrived, Flight Missed
  - Flight Missed → Approved, Flight Booked, HR Refusal, Employee Refusal
  - Request Return → Return Flight Booked
  - Return Flight Booked → Request Return, Home
- All roles may edit only records whose Work Program is `LMIA`, `Seasonal`, or contains `Temporary` (case-insensitive); other records are read-only.
- For an Active employee with a blank saved Request status, the only Manager transition is `Request Return`, not `Requested`.
- Managers cannot edit Approved requests; SeniorManagers can change their owned Approved requests to Management Refusal. HR flight-field edits are available in booked statuses (`Flight Booked` and `Return Flight Booked`).
- Request-status choices are based on the status saved at the start of the current editing session. The saved status remains available to undo an unsaved change; a successful Save for Review establishes the next baseline and prevents chaining transitions before that save.
- `Home` and Blank have the same starting transitions but remain distinct stored values until explicitly changed. The `Return Flight Booked` status is an active transition and a booked status.
- Transfer statuses remain separate from this HR group-planning UI. `transferStatusCandidates` restricts candidates to HR and SAWP work programs, but does not authorize completion or enforce date-dependent approvals; the Requests tab does not expose those transitions.
- Do Not Hire List matches override Request to `Do Not Hire` (`Do_Not_Hire: true`). That status cell is read-only for every role.
- SeniorManager-authored `Requested` employee rows are promoted to `Approved` in the app payload and again by the bridge. After Save for Review acknowledgement, the displayed row and baseline become `Approved`. New additional-worker requests are sent as `Approved` for SeniorManagers and `Pending` for Managers/HR.

**Cell editability** comes only from `isCellEditable` in `columns.ts`, and the grid also blocks edits while a save is in progress.
- **Managers:**
  - Cannot edit records whose Request status is `Approved`.
  - Need a nonblank User Name, and the row's Requester must equal it exactly after trimming. On a non-negative row with a blank, Home, or Management Refusal Request, a Manager may edit Request to start or resubmit a request.
  - When a Manager sets Request to `Requested`, the app sets Requester to the current User Name locally.
  - On their own non-negative `Requested` rows, Managers edit Role (required to save), optional Rate, and Request.
  - Worksite (`Farm`) and Preferred date are editable only when Request is `Requested`. The date minimum is tomorrow.
  - When Request is `Arrived`, only Request itself (→ Request Return) is editable.
- **HR:**
  - Request is editable per the transition table.
  - Gender is editable (M/F) only on negative-ID rows.
  - Flight number and flight-definition fields are editable only in booked statuses. Definition fields also require a flight number.

**Columns:**
- Shared: Employee number, Full name, Work Program, Status, Request, Worksite, Requested date.
- Every editable Role control and the employee-grid Role header filter use `config/workerRoles.ts`. Read-only Role displays (Approvals and Current Requests) remain text.
- HR has a visible, read-only Role column.
- The Work Program header filter is a dropdown derived from the distinct nonblank `Workprogram` values in the loaded rows; the default `All` option clears the filter.
- HR adds Birthdate, Gender, Requester, Rate (read-only), Flight number, Airline (select), Flight Type, Airport, Flight date, and Flight time. **HR's Origin and Referrer columns are hidden**; saves continue to preserve those fields.
- Managers add Requester, Role, and Rate, plus read-only Origin, Flight Type, Airport, Flight date, and Flight time. Managers see no flight number, carrier, Birthdate, or Gender.
- Flight Type is calculated from Request status only when a flight number is present: Requested, Approved, Flight Booked, Flight Missed, and Arrived are Arrival; Request Return, Return Flight Booked, and Home are Departure; other statuses are blank. Airport displays `Flight_Destination`. Flight Type is not saved.

**Visibility rules (applied during data normalization, not CSS):**
- Managers see Rate only on rows where they are the Requester; otherwise Rate is blanked in `buildRequestRows`.
- A different Manager resubmitting a refused existing-employee request becomes its Requester and starts with a blank Rate. The bridge preserves that blank on SeniorManager resubmission rather than restoring the previous Rate.
- For pending requests, details (name, worksite, role, rate, contact) are blanked unless the Manager is the Requester. Requester and Status remain visible.
- The SeniorManager Approvals tab separately displays the original Rate and Referrer, including for other managers' requests; the regular grid and Current Requests retain their existing masking. Saved approval rates are restored from output set `211`.
- Birthdate and Gender are joined from PII **for HR only**. The bridge doesn't send PII to other roles.

## 7. Key workflows

### Initialization (App.tsx `handleMessage`, then `buildEmployeeRequestsInitData`)

1. The app validates the schema version (2 or 3, or absent), sends the schema report, and normalizes every table through `formTables.ts`.
2. It joins Work Program (and, for HR, PII) onto employees by employee number.
3. It appends each negative-numbered management-set request as a grid row:
   - Negative `Employee_Number`, which must be a unique negative integer or init fails.
   - `Request_Status` retains the consolidated request status (legacy `Pending` displays as `Requested`).
   - `WorkerRequestStatus` holds the original input status.
4. `buildRequestRows` finds each employee's request record: the first flight-table row with request data, or the employee row itself.
   - The active flight is the first flight-table row with any flight data.
   - Flight definitions are deduplicated by flight number.
   - Each row gets `__lfRowId = request-{index}`.
5. Snapshot maps (`originalRows`, `originalFlightRows`, `originalApprovalDecisions`) set the clean baseline. Saved approval decisions come from `tabs.approvals.decisions`.
6. New temporary worker numbers start one below the lowest pending negative number, or at `-1` if there are none.

### Flight editing (HR)

- Selecting a known flight number fills carrier, route, date, and time from `flightDefinitions`.
- Entering an unknown number clears those fields for manual entry and registers a new definition.
- Editing a definition field (carrier, origin, destination, date, or time) **propagates to every grid row with the same flight number** and marks each one dirty.
- Autocomplete offers only flights later today or in the future.
- Saving a request as `Arrived` or `Home` clears its flight assignment in output set 211 and, after acknowledgement, in the grid. Staged status changes retain the flight until saved. An explicitly cleared flight date writes `{ dateStr: "1900-01-01", timeStr: "12:00:00 PM" }` even on new or blank output rows, for the following workflow. Output writes verify the raw placeholder and preserve it for rollback; normal reads treat it as blank.
- Airline is limited to `AIRLINE_OPTIONS`; existing nonlisted values are preserved.

### Additional workers

- Bulk-add controls require Worksite, Role, Work Program, and quantity (1–1000); Rate is optional. Clicking Add prefills each row with those selections. Work Program includes `No Preference`.
- Each created row has `__lfRowId = temporary-worker-{n}`, a negative `Employee_Number`, and editable Worksite, Role, WorkProgram, Rate, and contact fields until Save for Review.
- Required row fields: Worksite, Role, WorkProgram.
- Rate is optional, but nonblank rates must be finite and non-negative in the app and bridge for all request types.
- First and Last Name are both set or both blank. When names are set, Referrer is required, plus Phone or Email.
- The app (`additionalWorkerValidationErrors`) and the bridge (`normalizeAdditionalWorkerRequest`) enforce the same validation. **Keep them identical.**
- Saved rows become read-only. They can be removed before submission from output set 211 using the bridge's in-memory row-index map.

### Save ("Save for Review" button; `saveChanges` in App.tsx)

1. **App-side validation:**
   - Booked rows need a flight number.
   - Changed non-blank flights need a number.
   - A Manager's own `Requested` returning rows need Role; Rate is optional.
   - Unsaved workers must pass validation.
   - Transfer groups have unique IDs, valid dates/types/slot counts, and no employee appears in more than one group or beyond a group's capacity.
2. **Bundle construction:** `buildTabSaveChanges` includes request components; HR transfer changes add `transfers:{groups,assignments}` to the same save operation.
3. **Payload rules:**
   - Employee rows are serialized by `toRequestPayload`. Dates go out as LF `{dateStr, timeStr?}`.
   - Negative-ID rows carry `Status`: Approved, Management Refusal, or Cancel when the Request is one of those; otherwise their original worker status.
4. **Retry idempotence:**
   - The app reuses an `operationId` when the bundle fingerprint (the JSON of `changes`) is unchanged since the last unconfirmed attempt.
   - The bridge caches operations by ID, rejects a reused ID with different content, and skips sub-steps that already completed.
   - These caches live in the bridge's memory and are lost when the form reloads.
5. **Bridge processing** (`normalizeSaveComponents` → `writeSaveComponents`):
   - Only one save runs at a time.
   - If the bundle has no persistable components, the bridge acknowledges without touching `Submit_Status`.
   - Otherwise it writes a "saving" notice to `122`, sets `Submit_Status=False`, writes, updates Sections_Actioned, writes the review summary to `122`, then sets `Submit_Status=True`.
   - Employee request components upsert complete employee management records to output set 211 by Employee_Number. Negative employee numbers identify existing pending workers; newly created workers use unique `T{n}` output IDs.
   - `transfers` upserts changed group rows to output table 241, writes `TransferType:"Deleted"` tombstones for removed groups, and updates changed employee `TransferGroupID` values plus `Request_Status` in output set 211. Spring assignments use `Transfer - Returning`, Season End assignments use `Transfer - Not Returning`, and removed assignments restore `Arrived`.
   - `additionalWorkers`: Request_Status is `Requested`, or `Approved` for a SeniorManager.
   - `approvals`: Status must be `Approved` or `Management Refusal`, and the saved record includes the original request data.
   - If a component fails, the bridge attempts to roll back its changes before returning the error. Earlier completed components remain written.
6. **Sections_Actioned after a save:**
   - Manager/SeniorManager: existing-employee rows mark `Rehire`; negative or additional-worker rows mark `ManagerHireRequest`.
   - SeniorManager approval saves mark `Approval`.
   - HR: any employee or worker save marks `Flight`.
   - HR transfer group or assignment changes mark `Transfer`; they do not change Request status.
   - `RollCall` reflects whether table 148 is non-empty.
   - Removing a worker recalculates these flags from the output set.
7. **App acknowledgement handling:**
   - On `saved`: the app updates baselines, marks workers `Saved`, and shows a "saved, not submitted" notice.
   - On `save-error`: changed rows are re-marked dirty and the error message is shown.

### Submission

- `LFForm.onFormSubmission` blocks submission if a save is running or failed (`submissionBlocked`), or if `Submit_Status` isn't True.
- It then asks the page. The page answers blocked if anything is unsaved or saving, and the bridge also blocks if the page doesn't answer within 2 s.
- The page also sets a best-effort `beforeunload` warning while changes are pending or saved but not submitted.

## 8. Invariants and conventions to preserve

- **Never add persistence outside Laserfiche** (no localStorage, backend, or third-party calls). Don't log row contents. Bridge logs use the `[LF bridge]` prefix and include only component names and counts.
- Keep origin checks and `event.source` checks on every message handler, on both sides.
- **Output writes** upsert set 211 by Employee_Number. Only additional-worker rows have an in-session removal path.
- Negative `Employee_Number` means a new or pending worker request; `>= 0` means an existing employee. Many branches depend on this sign. Preserve it.
- Comparisons on Requester and User Name trim both values and require an exact match.
- **Code style:**
  - App TypeScript: 2-space indent, single quotes, no semicolons, functional React with refs for integration bookkeeping and state for rendering.
  - Feature modules export pure helpers through a trailing `export { ... }` statement; panels use `export function`.
  - `form/form.ts`: double quotes, semicolons, Prettier-style wrapping.
  - Add comments sparingly.
- The TypeScript form source belongs in `form/form.ts` and uses the local LFForm type definitions from `.reference/lf-form-builder/types`; its build emits only the script to the ignored repository-root `form.js`.
- For substantial form changes, consult and use the sibling `..\lf-form-builder\` repository when helpful. It is a local-only tool and must never be pushed to Git; deploy the generated root `form.js` manually to the LF web editor.
- Deployment order for breaking contract changes: deploy `form.js` to the Laserfiche form first, then push the app. Both sides keep v2/legacy aliases for this reason.

### Change checklists

- **Add or rename a Laserfiche column or table:**
  1. `form.js` `FIELD_IDS`, plus the reader or writer.
  2. `formTables.ts` schema and labels.
  3. `data.ts` mapping, and `REQUEST_FIELDS` if the value should mark a row dirty.
  4. `columns.ts` column and `isCellEditable`.
  5. `types.ts`.
  6. README tables, and §5 of this file.
- **Change status policy:** update `requestStatus.ts`, `request-status-matrix.md`, and the Request header-filter option list in `columns.ts`.
- **Add a tab or save component:**
  1. `types.ts` (`PageTab`, `SaveComponentKey`).
  2. `config/tabs.ts`.
  3. `buildTabSaveChanges`.
  4. The App.tsx panel switch and pending-count logic.
  5. `form.js` `TAB_DEFINITIONS`, `buildTabsData`, `writeSaveComponents`, `hasPersistableRequests`, and Sections_Actioned.
- **Change additional-worker validation:** update the app model and the bridge `normalizeAdditionalWorkerRequest` together.

## 9. Known defects and drift

- The set migration requires deployment of the updated bridge and matching Laserfiche set definitions before using the updated application.
- **Removed document:** the old `LF-DATA-FLOW-RISK-REVIEW` document is no longer in the repo. Don't reference it.

## 10. Technical debt

- `App.tsx` owns the handshake, init normalization wiring, the grid lifecycle, save/retry, approvals, and workers. When you extract code, move cohesive stateful workflows into feature hooks and keep pure transforms in `features/*`. Don't split `form.js`.
- Bridge regressions are in `form.test.cjs` and `form.input.test.cjs`; focused application tests run with `npm test`.
- CI only builds the app. It doesn't run lint, build the TypeScript bridge, or test `form.js`.
- Authorization is enforced only by client UI and bridge validation; there is no server-side check.
- **Session-only state** (all of it is lost on reload):
  - Review summary
  - Retry caches
  - The worker row-index map
  - Unsaved edits
- Status vs. Request_Status handling relies on ad hoc fallbacks (`request.X ?? employee.X`).
- Legacy compatibility code still exists: init v2, save v2, flat `requests`, and top-level init aliases.

## 11. Roadmap (intended direction)

Accommodation has been excised from active code and archived under `future/accommodations/`. That folder is outside `src`, is not built, and must not be imported by active code.
- Add unit tests and mock-bridge integration tests. Expand CI to lint, test, and artifact checks.
- Remove legacy aliases once both deployments are current.
- Improve saved-row removal and audit for standard employees. Make the review summary survivable across reloads where Laserfiche allows it.
