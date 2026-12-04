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
| Additional workers | Create temporary negative-number worker rows, add identity/contact details, save, and remove before submission |
| Flight Entry | HR-only local CSV parser/demo; data is not uploaded or saved |
| Accommodation Overview | Browse accommodations and maintain email roll-call selections |
| Accommodation Management | HR-only local create/edit drafts; currently acknowledged as a save component but intentionally discarded by `form.js` |
| Worker Accommodation / Reservations | Role-gated placeholders; no write implementation |
| Tabulator integration | Virtualized filtering, editing, row tracking, flight-wide updates, and status/farm/flight editors |
| Form bridge | Read fields/tables, package init data, write output rows, synchronize roll call, maintain retry state and submission controls |

Main repository surfaces:

- `LF-Employee-Tabulator/src/App.tsx`: application shell and cross-feature/Laserfiche orchestration
- `LF-Employee-Tabulator/src/types.ts`: shared row, message, tab, and feature types
- `LF-Employee-Tabulator/src/config/tabs.ts`: role-aware tab definitions
- `LF-Employee-Tabulator/src/config/formTables.ts`: table label aliases, row normalization, and schema comparison
- `LF-Employee-Tabulator/src/features/employeeRequests/`: employee row mapping/snapshots, flight helpers, Tabulator columns/editors, and employee grid panel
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

- **Employee row:** employee number, full name, work program, optional HR birthdate, current status, request status, farm, preferred arrival/departure, and active flight fields.
- **Flight row:** employee number plus flight number, carrier, origin, destination, combined LF DateTime, and request/farm/arrival values.
- **Temporary worker:** session-local row ID and negative employee number; farm, name, work program, referrer, position, phone, email, and saved state.
- **Accommodation record:** unit ID, property/accommodation name, type, address, status, ownership, rental dates, units, rooms, and approved capacity.
- **Save bundle:** schema v2 `employee-request:save` with `operationId` and component requests for employee requests, additional workers, roll-call accommodations, and optional accommodation-management changes. A temporary flat `requests` alias retains legacy bridge compatibility.
- **Local bookkeeping:** dirty row snapshots, original flight snapshots, save operation state, retry operation/fingerprint, and review-summary state live in React refs/state or form-script memory.
- **Form table package:** `form.js` reads the Worksite table at root field 111 and listens for changes on field 112. It sends init schema v3 raw table rows keyed by Laserfiche labels and `tableColumns` metadata (`label`, `attributeName`, `componentType`, `fieldId`, and row count). The app also accepts legacy v2 packages during rollout. It maps labels to canonical row fields and checks the received columns against its configured contracts. Empty tables are reported as unverifiable, not as missing every column.

Only the Laserfiche form persists data. The page does not use browser storage or a backend. A reload loses unsaved and temporary-worker state and the in-memory review summary.

## Key workflows

1. **Handshake and initialization**
   - `form.js` discovers the hosted frame and sends a hello retry loop.
   - The page replies ready, validates the origin/source, then receives one versioned init payload.
   - The bridge waits for required employee, PII, work-program, accommodation, flight, worksite, and role readiness signals.
   - The bridge packages raw rows keyed by Laserfiche labels and column metadata. The page maps labels using `src/config/formTables.ts`, joins employee, PII, and work-program rows, compares received columns with expected contracts, and returns a schema report to the bridge for logging. The app accepts init schema v2 for rollout compatibility; deploy the app before the v3 form script.

2. **Role-based employee edit**
   - Manager and HR transitions are centralized in `src/process/requestStatus.ts`; the current matrix is in `src/process/request-status-matrix.md`.
   - Managers edit eligible farm/preferred-date fields.
   - HR edits flight fields only for appropriate booked states.
   - Flight edits sharing a flight number can update matching displayed rows.
   - Selecting a known future flight fills its definition; manually entering a new flight clears it for entry.

3. **Additional worker and accommodation edits**
   - Bulk worker actions generate session-local negative employee numbers.
   - Roll-call toggles track Unit ID selections and differences from the form baseline.
   - Accommodation Management queues create/update drafts locally; it currently has no write destination.

4. **Save and retry**
   - `Save all changes` validates and combines pending components into one schema-v2 bundle.
   - `form.js` writes components separately, records completed components, and returns success/error/partial information.
   - The same bundle fingerprint reuses its operation ID so retries avoid duplicate writes.
   - Failed or partial operations retain unsaved data and surface completed-component counts.

5. **Submission**
   - `Submit_Status` is set False before writes and restored True after success.
   - The form asks the page whether pending edits/saves exist before submission.
   - Successful saves update a review summary and set a best-effort before-unload warning.

## Known technical debt

- `App.tsx` remains the central coordinator: message-handshake/save state, grid lifecycle, and some feature actions are still owned by the root component. Keep feature-specific display and pure transformations in their feature modules; extract additional hooks as state ownership becomes clearer.
- No automated test suite or test runner is present. Changes are primarily covered by manual/build verification.
- Worker Accommodation and Reservations are placeholders.
- Accommodation Management changes are intentionally not persisted; the page can queue and transmit them, but `form.js` discards them.
- Position is included for additional-worker requests but has no configured output-table destination.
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
- Add a real Position output field and complete all documented output-column mappings.
- Improve saved-row removal and audit/review behavior for standard employees.
- Persist or reconstruct review summaries and save state safely across reloads where Laserfiche permits it.
- Expand CI from build-only to lint, tests, and production artifact verification.
