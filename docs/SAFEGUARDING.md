# Safeguarding register • locked release

This release keeps practice and safeguarding records separate. The migration creates five empty tables. It does not import practice notes, create staff or authorise any service. The training, member, payment, owner and AI routes have no staff provisioning role. Use the provider's existing approved system until the controller authorises each scope.

## Boundaries

- Staff use the dedicated document /safeguarding.html. The document has a restrictive content security policy. It uses no analytics, training scripts, camera, microphone, AI or persistent browser storage. Sessions lock when a verified tab is hidden, on navigation, after five minutes of inactivity or after 45 minutes. On lock, the client discards unsaved work and attempts local sign-out. It cannot guarantee server revocation offline.
- The application endpoint checks the deployment, explicit production switch BIL_SAFEGUARDING_ENABLED, exact origin and project. With the switch absent the availability check returns {"enabled":false}. Disabled POSTs return 403. Never put an administrative key in the client.
- The database independently checks every operation. Only authenticated callers may execute the fixed RPC. Every operation requires a recent active session verified by TOTP, a current eligible profile, an approved service and its explicit staff allocation. A staff member can select only services in the organisation on their active profile. A separate deployment switch controls the web route. **The database service flag controls direct RPC access.**
- Practitioners can open their own assigned records. Leads can also reassign, close and reopen. Auditors can read records and audit history. Leads and auditors can view all in-scope records in their service. Never put a concern in a service where a permitted reader has a conflict. Use the provider's independent reporting route and segregate permissions first.
- The database logs successful list, summary, read, write and audit access. Entry changes and corrections append to the chronology. Retries reuse request IDs. Conflicting edits require reloading. There are no automated referrals, notifications, decisions, exports or disposal jobs.

## Before any activation

1. Obtain written controller approval for the exact service, nation, age group, staff, routes and purpose. Confirm controller and processor responsibilities, risk assessment, privacy information, lawful processing, retention and disposal, audit review, incident response, backup recovery and downtime handling. Keep evidence and contacts off the public repository.
2. With synthetic cases in an isolated acceptance environment, test the complete provider workflow, independent escalation, restoration, access revocation, audit protection, recovery of access and loss of connectivity. Validate sign-in with the actual identity provider and a supervised second factor. This release requires pre-enrolled TOTP. It provides no self-service staff enrolment or privileged access changes.
3. Use a controlled database administrator process to provision the approved service disabled. Record the organisation, name, nation, scope and verified duty route. Keep separate services for distinct reporting routes. Check staff identity, role and deputy cover. Confirm the evidence reference and approval date before any separate activation decision. Keep an independent change log of privileged actions, including refusals and staff or service changes.
4. Do not activate with unresolved risks. Confirm the live switch and service approval independently with the authorised operator. Recheck roles after changes. Record the version, test outcomes and review date outside the repository.

## Suspension

Suspend a service in the database by setting its enabled flag false. For one staff member set the relevant active flag false, revoke sessions and check outstanding work. Verify denial on the next request. Arrange immediate secure handover and account for information already on screen. For a wider stop, disable every affected service and turn off the web switch. Rolling back the website alone leaves the RPC available to otherwise approved users. Preserve evidence and records during incident review.

## Verification

Run npm test. For the disposable PostgreSQL tests, first install @electric-sql/pglite@0.6.4 with npm install --no-save --package-lock=false and check that the database tests ran without skips. Never point fixtures at the deployed database. Check locked behaviour, no-store headers, the absence of staff forms while closed and separation from training on mobile and desktop after deployment.
