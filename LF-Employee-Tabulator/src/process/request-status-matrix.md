# Request Status Transition Matrix

This is the Requests-tab transition policy. Normal Request editing is limited to Work Programs `LMIA`, `Seasonal`, or values containing `Temporary` (case-insensitive). A transition is calculated from the Request status saved at the start of the current editing session.

| Role | Saved Request status | Allowed next status |
|---|---|---|
| Manager | Blank / Home | Requested |
| Manager (employee Status Active) | Blank / Home | Request Return |
| Manager | Requested | Blank |
| Manager (existing employee) | Management Refusal | Requested |
| Manager (additional-worker request) | Requested | Blank, Cancel |
| Manager | Arrived | Request Return |
| Manager | Request Return | Arrived |
| SeniorManager | Blank / Home | Requested |
| SeniorManager (employee Status Active) | Blank / Home | Request Return |
| SeniorManager | Requested | Blank |
| SeniorManager (existing employee) | Management Refusal | Requested |
| SeniorManager (additional-worker request) | Requested | Blank, Cancel |
| SeniorManager | Arrived | Request Return |
| SeniorManager | Request Return | Arrived |
| SeniorManager | Approved | Management Refusal |
| HR | Approved | Flight Booked, Arrived, HR Refusal, Employee Refusal |
| HR | Flight Booked | Approved, Arrived, Flight Missed |
| HR | Flight Missed | Approved, Flight Booked, HR Refusal, Employee Refusal |
| HR | Request Return | Return Flight Booked |
| HR | Return Flight Booked | Request Return, Home |

`Home` and Blank are equivalent only when determining starting transitions; the stored value is preserved unless a user selects a transition. An Active employee with a Blank or Home Request status may be set to `Request Return`, not `Requested`, by a Manager or SeniorManager. Managers and SeniorManagers retain the existing Requester ownership rules. Managers cannot edit Approved requests; SeniorManagers may only change an owned Approved request to `Management Refusal`.

An existing employee's `Management Refusal` is unowned for resubmission: any Manager or SeniorManager may change it to `Requested`, becoming the Requester. A different manager starts with a blank Rate rather than the previous manager's hidden Rate. Reverting the staged status to `Management Refusal` restores the previous Requester. Worksite and Requested date are editable only while the current Request is `Requested`, subject to the normal ownership and Work Program restrictions.

Additional-worker cancellation remains available only to the matching Manager or SeniorManager and writes `Cancel` to the employee management output set. Returning-employee cancellation remains `Requested` → Blank. HR cannot change `Request Return` to `Approved`. HR can rebook a missed arrival flight directly by setting `Flight Missed` → `Flight Booked`. `Return Flight Booked` is an active transition status and remains a booked status for flight-field editing and Save for Review validation.

SeniorManager-authored requests that are `Requested` are saved as `Approved`; the successful Save for Review acknowledgement updates the page's baseline to `Approved`. New additional-worker requests are also saved as `Approved` for SeniorManagers. The SeniorManager `Approved` → `Management Refusal` transition uses the canonical status. The Do Not Hire List (root `186`) overrides Request status to `Do Not Hire`, which remains read-only for every role.

## Transfers (future Transfers tab only)

Transfers are completed changes of responsibility and are permitted only when Work Program contains `SAWP` (case-insensitive). The status graph prepared for the future Transfers tab is:

| Role | Saved Request status | Candidate next status | Required transfer condition |
|---|---|---|---|
| HR | Arrived | Transfer - Returning | Outgoing transfer approvals complete; employee expected to return |
| HR | Arrived | Transfer - Not Returning | Outgoing transfer approvals complete; no return expected |
| HR | Transfer - Returning | Arrived | Employee returned and responsibility resumed |
| HR | Transfer - Returning | Transfer - Not Returning | Expected return cancelled; responsibility remains elsewhere |
| HR | Approved | Arrived | Authorized incoming summer transfer completed |

`Transfer - Not Returning` is terminal for the current season. Transfer candidates are separate from Requests-tab transitions and are not offered by its status editor. The helper does not authorize or save transfers: the future Transfers tab must verify actual completion, require valid end-date data, and enforce Manager-then-SeniorManager approvals for transfers before the assigned end date. Transfers on or after the assigned end date require no management approvals. Missing or invalid end dates must not bypass approval. Pending proposals do not change Request status. HR may also transition directly from `Approved` to `Arrived` in the Requests tab, subject to its normal Work Program restrictions.

Between seasons, an administrator manually backs up and resets operational tables to Blank outside this application. The application does not archive or automatically reset statuses; no terminal status needs a transition to Blank for the next season.

Save for Review establishes a new Request-status baseline. Before saving, users can return to the saved status to undo a staged change, but cannot chain transitions from an intermediate status. This UI policy is separate from Laserfiche form submission authorization.
