# LF-Employee-Tabulator — Model Context

Read this before you change code. It describes the system as it exists in the code. Where the code and the README disagree, the source (`form/form.ts`, `src/`) is authoritative. Known drift is listed in §9.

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
  src/features/transfers/                TransfersPanel.tsx and model.ts (HR-only, in-memory transfer groups and unique worker-slot assignments)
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

- Run `npm run build:form` from `LF-Employee-Tabulator/` before `node --test form.test.cjs` from the repository root. Bridge regression tests cover output writes, returning-request Role/Rate, rollback, table conversion, and save retries. `npm test` runs the focused Request-status and Transfers model tests. The bridge output is generated locally and must be deployed manually.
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
| app → form | `employee-request:remove-temporary-workers` (`employeeNumbers`) | Delete saved additional-worker rows from table 151 |
| form → app | `employee-request:saved` / `employee-request:save-error` / `employee-request:workers-removed` | Save results. Errors include `completedComponents` |
| form → app | `employee-tabulator:submission-check` | Sent from `LFForm.onFormSubmission`. The bridge allows 2 s for a reply |
| app → form | `employee-tabulator:submission-ready` / `employee-tabulator:submission-blocked` | Blocked if there are unsaved changes or a save is in flight |

**Init timing (bridge):**
- Each data component is "received" when its ready-trigger field fires.
- After the iframe connects, the bridge sends the package 1 s (debounced) after all required components arrive.
- If components are still missing 20 s after connection, the bridge force-sends and logs the missing names. Empty tables never fire their trigger, so this fallback matters.
- While waiting, the bridge logs pending components every 10 s.
- The package is sent **once** per form load; there is no refresh.

## 5. Laserfiche field registry (`FIELD_IDS` in form.js)

| Purpose | IDs |
|---|---|
| Employee table (input) | table `93`, ready `97` |
| Do Not Hire List (input) | table `186`, ready/EmployeeNumber `187` |
| Employee PII (input, **HR only**) | table `123`, ready `128` (Birthdate, Gender `178` per README) |
| Employee Work Programs (input) | table `124`, ready `129` |
| Flight/returning request table (input) | table `99`, ready `101`. Requester `180` and Rate `181` per README; the bridge reads by label |
| Worksites (input) | table `111`, ready `112` |
| Pending worker requests (input) | table `160`, ready `170` (Status `175`, Requester `177` per README; read by label) |
| Role / User Name | `110` / `171` |
| Sections_Actioned checkbox | `150`. Options: Rehire, ManagerHireRequest, Flight, Approval |
| Save summary (CustomHTML) | `122` (overwritten via `changeFieldSettings`) |
| Submit latch | variable `Submit_Status` ("True"/"False") |
| **Employee request output** | table `71`: EmployeeNumber `72`, (FullName `73` is declared but unused), Status `74`, Farm `75`, PreferredArrival `76`, FlightNumber `77`, Carrier `113`, Origin `114`, Destination `115`, FlightDateTime `116`, Rate `182`, Role `188` |
| **Additional-worker output** | table `151`: Worksite `152`, Role `153`, Rate `154`, FirstName `155`, Referrer `156`, Phone `157`, Email `158`, WorkProgram `159`, LastName `163`, Status `174`, TempEmployeeNumber `176`, Gender `179` |
| **Approval output** | table `183`: EmployeeNumber `184`, Status `185` (upsert by EmployeeNumber) |

**Reads:**
- `toTabulatorData()` converts LF table values into rows keyed by **column label**. It also records `tableColumns[tableKey] = {rowCount, columns:[{label, attributeName, componentType, fieldId}]}`.
- Input-table reads drop all-blank rows. Output-table reads keep blank rows so append indices stay correct.

**Label mapping (app side):** `formTables.ts` normalizes labels by lowercasing and stripping non-alphanumerics. It maps each label or attributeName to a canonical field (for example `EmployeeNumber` → `Employee_Number`, `RequestStatus` → `Request_Status`, `RequestedArrival` → `Requested_Arrival`).

**Init package shape:** `data = { role, userName, shared:{worksites}, tabs:{employeeRequests:{employees, doNotHireEmployeeNumbers, employeePii, employeeWorkprograms, flights, pendingWorkerRequests}, additionalWorkers:{currentRequests}, approvals?:{decisions}, flightEntry?:{}}, tableColumns, Role, employees, worksites, flights }`.
- `approvals` is included for SeniorManager only; `flightEntry` for HR only.
- The capitalized and top-level duplicates (`Role`, `employees`, `worksites`, `flights`) are legacy aliases.

## 6. Roles, tabs, and permissions

Recognized roles: `HR`, `Manager`, and `SeniorManager`. SeniorManager inherits all Manager behavior and adds the Approvals tab (`isManagerRole` is true for both Manager and SeniorManager). Any other role produces an error state and no tabs.
After the initial valid init package, SeniorManagers land on the Approvals tab by default; later compatible re-initialization preserves the user's selected visible tab.

| Tab (`PageTab`) | Roles | Save component | Notes |
|---|---|---|---|
| employee-requests | all | `employeeRequests` | Tabulator grid |
| additional-workers | all | `additionalWorkers` | Read-only Current Requests (table 160) plus New Requests editor |
| approvals | SeniorManager | `approvals` | Every row whose Request is exactly `Requested`, including negative-ID pending workers |
| transfers | HR | — | In-memory groups; only Arrived, identified SAWP employees are assignable; not included in Save for Review |
| flight-entry | HR | — | Local CSV preview; nothing is uploaded or saved |

The bridge keeps its own allow-list (`TAB_DEFINITIONS` in form.js, keyed by save component with `saveEnabled` and roles). It rejects save components the role may not use. Add bridge entries only for tabs that add or change a save component; the Transfers tab is local-only and has no bridge integration.

**Transfers (HR):** Transfer groups are held only in App state and reset on reload. Spring groups are returning and require start/end dates; Season End groups are non-returning and require only a start date. Each group has 1-100 slots. Assignments are unique by employee number across groups and can be cleared or removed with their group. Candidates are deduplicated current rows with Request `Arrived`, a nonnegative employee number, and an eligible SAWP Work Program. This tab does not write Request status, enforce transfer approvals/completion, or participate in Save for Review; persistence and the Transfers workflow remain future work.

**Request-status transitions** (`requestStatus.ts`; also documented in `request-status-matrix.md`):
- Manager/SeniorManager:
  - Blank/Home → Requested
  - Blank/Home → Request Return when employee Status is Active
  - Requested → Blank (also Cancel when the row is a negative-ID additional-worker request)
  - Arrived ↔ Request Return
  - SeniorManager Approved → Management Refusal
- HR:
  - Approved → Flight Booked, HR Refusal, Employee Refusal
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
  - Need a nonblank User Name, and the row's Requester must equal it exactly after trimming. The one exception: on a non-negative row with a blank Request, a Manager may edit Request to start a request.
  - When a Manager sets Request to `Requested`, the app sets Requester to the current User Name locally.
  - On their own non-negative `Requested` rows, Managers edit Role (required to save), optional Rate, and Request.
  - Worksite (`Farm`) is editable when Request is nonblank.
  - Preferred date is editable when Request is nonblank and the row is not booked. Its minimum is tomorrow.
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
- HR adds Birthdate, Gender, Requester, Referrer, Rate (read-only), Flight number, Airline (select), Destination, Flight date, and Flight time. **HR's Origin column is hidden**, but Origin stays in the data and the save.
- Managers add Requester, Role, and Rate, plus read-only Origin, Destination, Flight date, and Flight time. Managers see no flight number, carrier, Birthdate, or Gender.

**Visibility rules (applied during data normalization, not CSS):**
- Managers see Rate only on rows where they are the Requester; otherwise Rate is blanked in `buildRequestRows`.
- For table-160 pending requests, details (name, worksite, role, rate, contact) are blanked unless the Manager is the Requester. Requester and Status remain visible.
- Birthdate and Gender are joined from PII **for HR only**. The bridge doesn't send PII to other roles.

## 7. Key workflows

### Initialization (App.tsx `handleMessage`, then `buildEmployeeRequestsInitData`)

1. The app validates the schema version (2 or 3, or absent), sends the schema report, and normalizes every table through `formTables.ts`.
2. It joins Work Program (and, for HR, PII) onto employees by employee number.
3. It appends each table-160 pending request as a grid row:
   - Negative `Employee_Number`, which must be a unique negative integer or init fails.
   - `Request_Status: 'Requested'`.
   - `WorkerRequestStatus` holds the original table-160 Status.
4. `buildRequestRows` finds each employee's request record: the first flight-table row with request data, or the employee row itself.
   - The active flight is the first flight-table row with any flight data.
   - Flight definitions are deduplicated by flight number.
   - Each row gets `__lfRowId = request-{index}`.
5. Snapshot maps (`originalRows`, `originalFlightRows`, `originalApprovalDecisions`) set the clean baseline. Saved approval decisions come from `tabs.approvals.decisions`, read from table 183.
6. New temporary worker numbers start one below the lowest pending negative number, or at `-1` if there are none.

### Flight editing (HR)

- Selecting a known flight number fills carrier, route, date, and time from `flightDefinitions`.
- Entering an unknown number clears those fields for manual entry and registers a new definition.
- Editing a definition field (carrier, origin, destination, date, or time) **propagates to every grid row with the same flight number** and marks each one dirty.
- Autocomplete offers only flights later today or in the future.
- Airline is limited to `AIRLINE_OPTIONS`; existing nonlisted values are preserved.

### Additional workers

- Bulk-add controls require Worksite, Role, and quantity (1–1000); Rate is optional. Clicking Add creates that many rows with Worksite, Role, and Rate prefilled.
- Each created row has `__lfRowId = temporary-worker-{n}`, a negative `Employee_Number`, and editable Worksite, Role, WorkProgram, Rate, and contact fields until Save for Review.
- Required row fields: Worksite, Role, WorkProgram.
- Rate is optional on additional-worker rows, both in the app and the bridge. Do not make it required only in one layer.
- First and Last Name are both set or both blank. When names are set, Referrer is required, plus Phone or Email.
- The app (`additionalWorkerValidationErrors`) and the bridge (`normalizeAdditionalWorkerRequest`) enforce the same validation. **Keep them identical.**
- Saved rows become read-only. They can be removed before submission, which deletes the row in table 151 using the bridge's in-memory row-index map.

### Save ("Save for Review" button; `saveChanges` in App.tsx)

1. **App-side validation:**
   - Booked rows need a flight number.
   - Changed non-blank flights need a number.
   - A Manager's own `Requested` returning rows need Role; Rate is optional.
   - Unsaved workers must pass validation.
2. **Bundle construction:** `buildTabSaveChanges` includes only components the role can see: employeeRequests, additionalWorkers, and approvals.
3. **Payload rules:**
   - Employee rows are serialized by `toRequestPayload`. Dates go out as LF `{dateStr, timeStr?}`.
   - Negative-ID rows carry `Status`: Approved, Management Refusal, or Cancel when the Request is one of those; otherwise their original worker status.
4. **Retry idempotence:**
   - The app reuses an `operationId` when the bundle fingerprint (the JSON of `changes`) is unchanged since the last unconfirmed attempt.
   - The bridge caches operations by ID, rejects a reused ID with different content, and skips sub-steps that already completed.
   - These caches live in the bridge's memory and are lost when the form reloads.
5. **Bridge processing** (`normalizeSaveComponents` → `writeSaveComponents`):
   - Only one save runs at a time.
   - If the bundle has no requests, the bridge acknowledges without touching `Submit_Status`.
   - Otherwise it writes a "saving" notice to `122`, sets `Submit_Status=False`, writes, updates Sections_Actioned, writes the review summary to `122`, then sets `Submit_Status=True`.
   - `employeeRequests`:
     - Rows with `Employee_Number >= 0` are **appended** to table 71. Blank values become Status `Cancel`, Farm `TBD`, FlightNumber `TBD`, and dates `1900-01-01`.
     - For Manager/SeniorManager this append writes Role `188` and skips the new-hire-name and work-program fields.
     - Negative rows are **appended** to table 151 with their own Status. If they have flight data, a flight-only row is also appended to table 71.
   - `additionalWorkers`: rows are **appended** to table 151 with Status forced to `Pending` and a fresh `T{n}` TempEmployeeNumber (unique against the column).
   - `approvals`: Status must be `Approved` or `Management Refusal`. Rows are upserted into table 183 by EmployeeNumber, and duplicates in one bundle are rejected.
   - If a component fails, rows that component appended are deleted again (and approval statuses reverted) before the error returns. Earlier components remain written.
6. **Sections_Actioned after a save:**
   - Manager/SeniorManager: existing-employee rows mark `Rehire`; negative or additional-worker rows mark `ManagerHireRequest`.
   - SeniorManager approval saves mark `Approval`.
   - HR: any employee or worker save marks `Flight`.
   - `RollCall` reflects whether table 148 is non-empty.
   - Removing a worker recalculates these flags from tables 71 and 151.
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
- **Output writes are append-only**, except table 183 (upsert) and table 148 (synchronized). Only additional-worker rows have an in-session removal path.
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

- **Table 71 write contract:** New Hire Name and Work Program are not written to table 71, including during HR flight saves. Their obsolete field writes were removed; worker names and Work Program belong in table 151. Manager/SeniorManager returning-request saves still write Role `188` and Rate `182`.
- **Unreachable bridge path:** `normalizeSaveRequest` back-fills Rate from table 99 for SeniorManager `employeeRequests` rows with Approved or Management Refusal status. The app never produces those statuses on non-negative rows (approvals travel in the `approvals` component), so the path is currently unreachable.
- **Append-only side effects:**
  - Every re-save of a negative-ID row (Cancel, Blank, Gender edit) appends another table-151 row.
  - Repeated employee saves append more table-71 rows.
  - TempEmployeeNumber is generated but never used for updates.
- **README drift:**
  - README calls the button "Save all changes"; it is labeled **Save for Review**.
  - The README's save description omits the `approvals` component.
- **Removed document:** the old `LF-DATA-FLOW-RISK-REVIEW` document is no longer in the repo. Don't reference it.

## 10. Technical debt

- `App.tsx` owns the handshake, init normalization wiring, the grid lifecycle, save/retry, approvals, and workers. When you extract code, move cohesive stateful workflows into feature hooks and keep pure transforms in `features/*`. Don't split `form.js`.
- Test coverage is limited to output-write regressions in `form.test.cjs`. Further targets include `requestStatus`, `isCellEditable`, `buildRequestRows`, `buildEmployeeRequestsInitData`, `toRequestPayload`, `buildTabSaveChanges`, `parseFlightCsv`, and `allocateTempEmployeeNumbers`.
- CI only builds the app. It doesn't run lint, build the TypeScript bridge, or test `form.js`.
- Authorization is enforced only by client UI and bridge validation; there is no server-side check.
- **Session-only state** (all of it is lost on reload; only approvals are restored, from table 183):
  - Review summary
  - Retry caches
  - The worker row-index map
  - Unsaved edits
- Status vs. Request_Status handling relies on ad hoc fallbacks (`request.X ?? employee.X`).
- Legacy compatibility code still exists: init v2, save v2, flat `requests`, and top-level init aliases.

## 11. Roadmap (intended direction)

Accommodation has been excised from active code and archived under `future/accommodations/`. That folder is outside `src`, is not built, and must not be imported by active code.
- Give table-151 rows stable update semantics via TempEmployeeNumber, so saved requests can be managed after a reload.
- Add unit tests and mock-bridge integration tests. Expand CI to lint, test, and artifact checks.
- Remove legacy aliases once both deployments are current.
- Improve saved-row removal and audit for standard employees. Make the review summary survivable across reloads where Laserfiche allows it.
