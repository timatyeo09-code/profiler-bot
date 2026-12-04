# MARAC evaluation update

This extends the existing `owner-dashboard` portal. It is an evaluation build for fictional data, not an operational MARAC system or evidence of certification. No real cases were used to build or test it.

## Feedback addressed in the product

| Assessor feedback | Implemented workflow | Work still requiring people / evidence |
|---|---|---|
| Survivor involvement appeared conditional | Survivor wishes, safe contact, advocate, participation gaps, access needs, safe feedback and divergence from wishes in the case review; mandatory proposed involvement workstream in the delivery register | Specialist partner, paid participation arrangements, budget, dates and evidence of actual involvement |
| Coercive control, post-separation abuse and perpetrator patterns | Context over time, reported perpetrator tactics, impact, source-linked interpretation and uncertainty | Independent domestic abuse practice review and service-specific scenarios |
| Individual children | Separate child references, voices/communication, needs, impact, trusted support and professional responses | Specialist child safeguarding review; appropriate participation permissions and support |
| Conflicting information | Attributed source accounts with dates; append-only corrections in the UI; linked disagreements, named reviewer, deadline, interim action and review rationale | Approved interagency reconciliation protocol and authenticated central audit |
| Resulting interventions | Actions linked to a concern and affected person; accountable agency/person, due date, evidence and completion reviewer | Professionals agree and carry out interventions under their local procedures |
| Delivery roles and capacity | Seven role records with named person, status, committed days, period and commitment evidence | Confirm appointments and availability; Tim is proposed, not shown as contractually committed |
| Integration and assurance | Data-flow register, evidence and review owners, test matrix, proposed exchange contract below; server AI fallback fails closed when no access method is configured | Real connectors, deployment verification, tenant isolation, organisational SSO/MFA, DPIA, contractual review, penetration testing and operational sign-off |

## Current data flow

1. The MARAC form runs in the browser. It extends a case under `bil-cases-v2` with a versioned `marac` object. Existing records are preserved; missing MARAC fields default to empty.
2. Case exports include that object; printable reports include source accounts, each child, unresolved disagreements and accountable actions.
3. The fictional scenario opened from the portal is held in memory and excluded from saved case storage. Its edits are lost on reload. It can be exported explicitly for evaluation.
4. The delivery register stores planning metadata under `bil-marac-delivery-v1`. It does not call agency systems or create permissions. Evidence references are text, not uploaded evidence.
5. The new MARAC fields are not automatically added to the existing AI submission payload. Other existing AI tools still transmit explicitly submitted material through `/api/profile` to the configured provider. Their consent notice remains applicable.
6. Existing Supabase integration is optional and user-scoped. This update does not execute database migrations, enable organisation-wide sharing or verify the current hosted configuration.

## Proposed agency exchange contract (not a live API)

Agree purpose, legal basis, sharing agreement, minimum fields, access restrictions and retention before implementation. A source account should be represented separately from a professional interpretation.

```json
{
  "schemaVersion": 1,
  "sourceAgency": "FICTIONAL-AGENCY",
  "sourceSystem": "SANDBOX",
  "sourceRecordId": "SYNTHETIC-001",
  "sourceVersion": 1,
  "caseReference": "FICTIONAL-CASE-A",
  "eventAt": "2026-11-03T10:00:00Z",
  "recordedAt": "2026-11-04T10:00:00Z",
  "authorRole": "Scenario practitioner",
  "accountType": "Reported account",
  "account": "Fictional narrative for mapping tests only",
  "limitations": "Unverified account; retain attribution",
  "correctsSourceRecordId": null
}
```

| Integration concern | Required implementation and acceptance evidence |
|---|---|
| Authentication / authorisation | Approved service identity and least-privilege access; separate agency tenants; deny cross-tenant reads/writes and revoked identities in tests |
| Validation | Validate schema, timestamp formats, field limits and source IDs; reject unknown types; escape rendered text; do not silently coerce missing data |
| Duplicates | Idempotency key from agency + system + source record ID + version; replay must not create a duplicate |
| Conflicting versions | Preserve the source record and append revisions; quarantine ambiguous versions; responsible human resolves mapping/account conflicts |
| Delivery failure | Bounded retries with backoff, dead-letter queue, monitoring, reconciliation owner and an agreed escalation time; never claim delivery before acknowledgement |
| Export | Explicit user action, approved minimum dataset, recipient/purpose check, access-controlled transfer and audit evidence |
| Audit / retention | Authenticated server timestamps, append-only audit with protected access, agreed retention/deletion and restore tests |

## Release gate

The delivery page records assurance assertions; it does not establish compliance. Before any live-data pilot, obtain specialist safeguarding and child-safety review, survivor involvement evidence, named capacity, organisational IG/security approval, tested access controls, accessibility evaluation and a signed operational go/no-go decision. Do not use the browser-local audit as tamper-proof evidence. Do not defer urgent safeguarding activity while completing this workflow.

## Verification

Run `npm test`. Tests cover source preservation, disagreement validation and review, action completion evidence, escaped rendering, legacy-case compatibility, report inclusion, capacity/assurance completion guards and fail-closed AI access. Existing account and reporting tests also run. Browser QA uses `npm run dev` through the supported preview service; its synthetic `/api/auth-config` response is local QA only and is not used by Vercel.

Manual scenarios: open the portal’s MARAC card; save a fictional survivor view; inspect both children; review a disagreement while retaining both originals; complete an action with evidence; build the MARAC summary; save and reload a fictional case; attempt to confirm staffing or pass a test without evidence. Record accessibility and independent safeguarding acceptance separately.

## Primary reference material

- [Home Office: controlling or coercive behaviour, including post-separation abuse](https://www.gov.uk/government/publications/controlling-or-coercive-behaviour-statutory-guidance-framework/controlling-or-coercive-behaviour-statutory-guidance-framework-accessible)
- [SafeLives: MARAC purpose and coordinated actions](https://safelives.org.uk/about-domestic-abuse/domestic-abuse-response-in-the-uk/what-is-a-marac/)
- [SafeLives: adult and child survivor voice in design and evaluation](https://safelives.org.uk/our-training-services/support-for-commissioners-and-practitioners/our-public-health-approach/echo-embedding-authentic-voice/)
- [DfE: safeguarding information sharing](https://www.gov.uk/government/publications/information-sharing-to-safeguard-children-and-young-people)
- [NCSC: cloud security principles](https://www.ncsc.gov.uk/collection/cloud/the-cloud-security-principles)

Check current jurisdiction-specific guidance and local protocols with the adopting service. These references inform a design; they do not validate a product.
