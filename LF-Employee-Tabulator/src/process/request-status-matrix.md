# Request Status Transition Matrix

This is the current UI transition policy. A transition is available only to the listed role and from the listed current **Request** status. Managers can start a request for a returning employee with a blank status; once requested, only its Requester can edit or cancel it.

| Role | Current Request status | Allowed next status |
|---|---|---|
| Manager | Blank | Requested |
| Manager | Requested | Blank |
| Manager | Requested (additional worker request) | Blank, Cancel |
| Manager | Arrived | Request Return |
| Manager | Request Return | Arrived |
| SeniorManager | Blank | Requested |
| SeniorManager | Requested | Blank |
| SeniorManager | Requested (additional worker request) | Blank, Cancel |
| SeniorManager | Arrived | Request Return |
| SeniorManager | Request Return | Arrived |
| HR | Requested | Approved, HR Refusal, Employee Refusal |
| HR | Approved | Flight Booked, HR Refusal, Employee Refusal |
| HR | Flight Booked | Approved, Arrived, Flight Missed, Request Return |
| HR | Flight Missed | Approved |
| HR | Request Return | Approved |

Statuses not listed above have no outgoing transitions. HR must move a request to `Approved` before booking or rebooking its flight. HR may deny either a `Requested` or `Approved` request as `HR Refusal` or `Employee Refusal`. Managers can cancel only their own additional-worker requests; this writes `Cancel` to the request Status in table `151`. For returning employees, the existing `Requested` to Blank transition cancels the request. In particular, the legacy **Return Flight Booked** status can remain on existing records and is treated as booked for flight-field edit rules, but it is not offered as a transition.

SeniorManager inherits the Manager transitions and also has an Approvals tab listing requests in `Requested` status. Approval writes `Approved`; denial writes `Management Refusal`. An employee number in the Do Not Hire List (root `186`, EmployeeNumber field `187`) overrides the displayed Request status to `Do Not Hire`, which is read-only for all roles.

This policy drives the status editor and is separate from Laserfiche form submission authorization. Update this matrix when changing the policy in `requestStatus.ts`.
