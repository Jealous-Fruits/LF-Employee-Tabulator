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

Edit `form/form.ts` for the Laserfiche form script. Its LFForm typings use the local `.reference/lf-form-builder/types` checkout. Run `npm run build:form` from this directory to type-check it and generate the ignored `form.js` at the repository root. Copy that generated script into the LF web editor; the app build does not deploy it. Run `node --test form.test.cjs form.input.test.cjs` from the repository root after building to exercise the bridge regression tests.

## Source organization

`src/App.tsx` coordinates the Laserfiche message lifecycle and shared save state. Feature-specific UI and data transformations live under `src/features/`, shared types live in `src/types.ts`, tab access is configured in `src/config/tabs.ts`, Laserfiche table labels and frontend field mappings are configured in `src/config/formTables.ts`, and request-status policy lives in `src/process/`. Vite bundles these TypeScript modules into the hosted static assets; this does not add separate hosting requirements.

## Deploy to GitHub Pages

The repository includes a GitHub Actions deployment workflow. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**. Push the `main` branch or run **Deploy to GitHub Pages** from the Actions tab to publish the site.

The live site URL is <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The workflow installs from this app's lockfile, builds the Vite site with the `/LF-Employee-Tabulator/` base path, and deploys the build artifact. Local development continues to use `/`.

## Laserfiche iframe setup

Embed one hosted page at <https://jealous-fruits.github.io/LF-Employee-Tabulator/>. The URL does not use a `view` parameter; the supplied Role determines which fields are editable.

The form reads operational requests and flight details from the employee management input set (root `190`) and writes to the matching output set (root `211`). Employees (`93`), worksites (`111`), employee PII (`123`, HR only), work programs (`124`), and the Do Not Hire List (`186`) remain separate inputs. Role is field `110` and User Name is field `171`. The bridge discovers table and set fields and readiness triggers from root metadata rather than hardcoding child IDs. The input and output sets must have matching labels and component types, including `Gender`; `Flight_Date` is a DateTime containing both date and time. The database attribute may be named `Requested_WorkProgra` while its field label is `Requested_WorkProgram`.

The employee-request grid uses a role-specific view over shared employee/request data. Managers see employee number, name, Work Program, current status, request status, Requester, Role, Rate, worksite, preferred arrival/departure, and read-only flight origin, type, airport, date, and time; they do not see Birthdate, Gender, flight number, or carrier. HR sees those shared request fields plus a visible read-only Role, Birthdate, Gender, and the active flight number, carrier, type, airport, date, and time. Referrer is hidden in the HR grid but preserved when saving. Gender is joined from employee PII for existing employees and is editable only on new-request rows with `M`/`F` choices. Requester and Rate come from the management set. Managers see Rate only for their own requests and new-worker details only when they are the Requester. Only rows with a Work Program of `LMIA`, `Seasonal`, or containing `Temporary` (case-insensitive) can be manipulated; all others are read-only. Managers cannot edit `Approved` records. A staged status can be reverted to its saved value before Save for Review, and additional status transitions cannot be chained until Save for Review establishes a new baseline. HR edits to a flight's carrier, route, date, or time update all displayed employees using that flight number.

The Current Status, Request Status, and Work Program header filters are dropdowns. The Work Program choices are derived from the values present in the loaded employee rows. The Worksite filter is also a dropdown, with the supplied worksite choices and a Blank option.

`Management Refusal` displays as `Mgmt. Refusal`; the stored status remains unchanged.

Requester, Rate, Role, Worksite, Gender, Status, Request, and Work Program initially fit their loaded values up to 180 pixels; longer values wrap. Work Program values also break before ` (`. These columns can be manually narrowed to 40 pixels.

In the employee grid, full names wrap after the comma to reduce the column width; filtering and saved data use the original name.

The **Additional workers** tab separates read-only **Current Requests** from new requests entered in the app. Input requests use unique negative `Employee_Number` values; Managers can cancel only their own. Select a Worksite, Role and Work Program before adding new workers; **No Preference** is a Work Program option. These selections prefill each row, and Rate is optional. First and Last Name must both be provided or both blank; when provided, Referrer and Phone Number or Email are also required. New workers receive a unique `T`-prefixed `Employee_Number` in the output set; existing pending-worker updates retain their negative identifier. Saved new-worker rows can be removed before form submission.

The HR-only **Flight Entry** demo tab accepts a worker-flight CSV and displays the parsed values in a table using the first row as headers. Parsing happens locally in the browser; this proof of concept does not upload, join, or save the CSV data. Tabs remain hidden until the initial data package has been received and validated.

The HR-only **Transfers** tab creates Spring (Returning) and Season End (Non-Returning) groups with up to 100 worker slots each. Groups load from `Transfer_Groups` (table `234`) and save to `Transfer_Groups_Output` (table `241`); the two tables must have matching `TransferGroupID`, `TransferType`, `Business`, `Slots`, `StartDate`, and `EndDate` columns, with `StartDate` and `EndDate` typed as Date. Employee assignments are linked by `TransferGroupID` in the employee management input/output sets (`190`/`211`). Assigned employees are saved to output set `211` with `Request_Status` set to `Transfer - Returning` for Spring groups or `Transfer - Not Returning` for Season End groups. Removed assignments restore `Arrived`. The output table writes `TransferType: Deleted` tombstones for removed groups so they remain deleted when loading input and output together. A worker can fill only one slot across all groups. Saving writes pending form changes; submitting the Laserfiche form finalizes them.

| Tab | Access | Description |
| --- | --- | --- |
| Approvals | SeniorManager | Review all requests in `Requested` status; approve as `Approved` or deny as `Management Refusal`. |
| Transfers | HR | Create Spring and Season End groups and assign eligible Arrived workers; save pending changes to the form. |

`HR`, `Manager`, and `SeniorManager` are recognized roles. SeniorManager inherits Manager permissions and has an additional Approvals tab, which opens by default on initial page load. The tab lists requests whose status is `Requested`, including Referrer and an optional editable Rate; Approve stages `Approved` and Deny stages `Management Refusal`. An edited Rate must be saved with an approval or denial; leave it blank to clear it. Nonblank rates must be finite, non-negative numbers across all request types. Decisions and rate changes are written to output set `211` and restored if the form reloads before submission. Employee numbers in the Do Not Hire List (root `186`) display Request status `Do Not Hire`; that status is read-only for every role. An absent or unknown role leaves the grid read-only and displays an error. The current Request status transition matrix is documented in [`src/process/request-status-matrix.md`](src/process/request-status-matrix.md) and implemented in `src/process/requestStatus.ts`.

Managers can start a returning-employee request when Request is Blank or Home. For an employee with Status `Active` and a Blank or Home Request status, the only Manager/SeniorManager transition is `Request Return`, not `Requested`. A returning request requires a Role; Rate is optional. Only the matching nonblank Requester can edit an active request or cancel it. A Manager can cancel their own negative-ID additional-worker request with `Cancel`. SeniorManager-authored `Requested` statuses are saved as `Approved`; new additional-worker requests are `Approved` for SeniorManagers and `Requested` for Managers or HR. HR's arrival and return-flight transitions are documented in the matrix. Flight fields are editable for HR only in booked statuses; carrier, route, date, and time remain locked until a flight number is entered. Transfer statuses are not selectable in the Requests editor; the Transfers panel saves group records and employee links without changing Request status. Seasonal table backups and resets are administered outside the app.

Zero Rate values are displayed as blanks throughout the app and omitted from form summaries; the underlying placeholder is preserved unless the rate is edited.

Any Manager or SeniorManager may resubmit an existing employee's `Management Refusal` as `Requested`, becoming the Requester. A different manager starts with a blank Rate. Worksite and Requested date are editable only while Request is `Requested`, subject to the existing ownership and Work Program restrictions.

Resubmission, approval rate editing, and zero-rate summary display require the updated form bridge as well as the app; deploy the generated `form.js` to the Laserfiche form before deploying the app.

The employee grid labels the employee's existing status as **Status** and the request workflow status as **Request**.

The hosted iframe is already embedded in the form. The LFForm sandbox sends `employee-tabulator:hello` to child frames using the exact hosted origin as `targetOrigin`, retrying for up to 60 seconds. The hosted page accepts messages only from `https://sandbox-forms.laserfiche.ca`, replies to the hello sender with `employee-tabulator:ready`, then accepts init and save acknowledgements only from that same sandbox window. Messages back to Laserfiche target the sandbox origin; the page does not use `window.parent` as the data channel.

While the page waits for initialization, an indeterminate progress bar is shown until the bridge sends `employee-tabulator:loading-progress` updates with the required components. The version 3 `employee-tabulator:init` payload contains rows keyed by Laserfiche labels and discovered column metadata. `src/config/formTables.ts` maps labels to application fields and reports missing or unexpected columns. The app still accepts legacy version 2 packages. The following illustrates the compatibility-shaped payload; management-set rows supply both `flights` and `pendingWorkerRequests`:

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

Each input's last discovered child field supplies its change trigger. Set `190` additionally listens to lookup rule `1`: five seconds after lookup completion, it marks the input ready if no field change has arrived, accommodating zero-row results. All-blank input rows are filtered out. Other inputs retain the existing maximum-wait fallback. The app joins employee, PII and actual work-program data by employee number; employee PII is only sent to HR.

Autocomplete suggestions include flights with a future date and flights today only when their time is still ahead; past or undated flights are not suggested. Existing flight data remains available for lookup if a number is entered manually. Selecting an existing flight number fills its carrier, route, and date/time; entering a new number clears those details for manual entry. Date/time values use the LFForm DateTime shape `{ dateStr, timeStr? }`.

Saving a request as `Arrived` or `Home` clears its flight number, carrier, origin, airport, and flight date/time in the output set. Because Laserfiche cannot null an existing DateTime, an explicitly cleared flight date is written as `{ dateStr: "1900-01-01", timeStr: "12:00:00 PM" }`, including on new or blank output rows, so the following workflow receives the dummy value. Saves verify that the placeholder was stored; subsequent loads display it as blank. Flight details remain available until the save succeeds, so an unsaved status change can be undone.

The Airline column is a dropdown with Air Canada, WestJet, Porter Airlines, Air Transat, Flair Airlines, and Canadian North. Existing carrier values outside this list are preserved until changed.

Flight Type is display-only and requires a flight number. It shows Arrival for Requested, Approved, Flight Booked, Flight Missed, and Arrived; Departure for Request Return, Return Flight Booked, and Home; and blank for other statuses. Airport displays the existing `Flight_Destination` field.

**Save for Review** sends pending employee edits, new-worker requests and approvals together in one versioned save message. The bridge upserts output set `211` by Employee_Number, preserving existing data when applying changes. Approval decisions write complete request records. On failure, it attempts to roll back the failed component and reports the error; operation IDs support retries. Flight Entry and transfer drafts are not included.

Clearing a previously written Number or DateTime value is checked against the output set after writing; a rejected or ignored clear fails the save rather than silently retaining the old value. The form's handling of these clears and Set operations must be verified in the Laserfiche sandbox.

The bridge updates the non-user-facing Sections Actioned checkbox (`150`) after successful writes. For Managers, existing employee requests mark `Rehire`, while new-employee requests mark `ManagerHireRequest`; HR employee and new-employee requests mark `Flight`, transfer group or assignment changes mark `Transfer`, and record joins mark `Join`. The HR Join tab previews each merge and allows its source to be selected except for locked fields. Farm, role, rate, and flight values default to the anonymous record; phone, email, and gender default to the real employee. Employee number, name, and work program always come from the real employee.

Merge previews have only Real employee and Anonymous record rows. Click a value to keep it; the selected value is highlighted. When only one side has a value, it is selected automatically and cannot be toggled to blank. Saved joins and joins being saved cannot be changed.

Both work programs are displayed, but the merge is always locked to the real employee's value, even if it is blank. A Locked badge and striped selection distinguish this from toggleable fields. Work program uses the requested program when present, otherwise the employee's existing program. The save bridge enforces this lock regardless of submitted source choices. Flight details remain selectable; dates include the time and retain each employee's own itinerary, even when two records share a flight number.

The HR Join selectors search all available records by employee number or name (case/accent insensitive, with name words in any order). Exact employee-number matches appear first, including anonymous numbers entered with or without the minus sign. Select a result explicitly on each side before adding the join; editing a search clears its previous selection. If more than 200 records match, narrow the search to see additional results.

**Employee management sets:** Both input `190` and output `211` expose the same labels and field types. They include Employee_Number, Request_Status, Requester, Referrer, Requested_WorkProgram, Farm, Role, Rate, Requested_Arrival, First_Name, Last_Name, Phone_Number, Email, Flight_Number, Flight_Carrier, Flight_Origin, Flight_Destination, Flight_Date, TransferGroupID, and Gender. `Rate` is Number; `Requested_Arrival` and `Flight_Date` are DateTime; the remaining fields are text. The application must use the employee's actual Work Program from table `124`, not Requested_WorkProgram, for existing-employee eligibility.

After a save starts, the bridge overwrites CustomHTML field `122` with a saving notice. After a successful save, it overwrites the field with a Review summary of all successful saves in the current page session, including employee names and flight details. New-worker requests with names or contact information are listed individually under **Specific New Worker Requests**; requests without names or contact information are grouped by worksite under **Unspecified New Worker Requests**. Temporary negative employee numbers are not shown in the summary. Removing a saved new-worker request also updates the summary. The summary is held in memory and does not persist across a page reload.

The form's `Submit_Status` field (default `True`) is a submission latch. The bridge sets it to `False` before writing output rows and back to `True` only after all writes succeed. The `onFormSubmission` handler blocks submission while the latch is false or the save has failed.

The page also requests the browser's generic before-unload confirmation while employee changes are pending or have been saved into the form but not submitted. The form checks for pending page edits before allowing submission; on a valid submission, it clears the warning so the browser does not interrupt the submit flow. Browser policy and the Laserfiche iframe configuration control whether the confirmation appears, so this is a best-effort warning rather than a guarantee.
