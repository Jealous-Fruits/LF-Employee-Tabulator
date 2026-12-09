# Request Status Transition Matrix

This is the current UI transition policy. A transition is available only to the listed role and from the listed current **Request** status.

| Role | Current Request status | Allowed next status |
|---|---|---|
| Manager | Blank | Requested |
| Manager | Requested | Blank |
| Manager | Requested (additional worker request) | Blank, Cancel |
| Manager | Arrived | Request Return |
| Manager | Request Return | Arrived |
| HR | Requested | Flight Booked |
| HR | Flight Booked | Requested, Arrived, Flight Missed, Request Return |
| HR | Flight Missed | Flight Booked |
| HR | Request Return | Flight Booked |

Statuses not listed above have no outgoing transitions. Managers can cancel only their own additional-worker requests; this writes `Cancel` to the request Status in table `151`. Other Manager request rows retain the existing `Requested` to Blank transition. In particular, the legacy **Return Flight Booked** status can remain on existing records and is treated as booked for flight-field edit rules, but it is not offered as a transition.

This policy drives the status editor and is separate from Laserfiche form submission authorization. Update this matrix when changing the policy in `requestStatus.ts`.
