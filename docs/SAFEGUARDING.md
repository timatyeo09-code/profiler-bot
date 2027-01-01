# Live casework and safeguarding • 4.19.0

## Getting a service live

The staff application runs at https://suite.behaviouralintelligencelab.com/safeguarding.html. The public guide at /client-setup.html explains the process. The old Vercel link opens the same front door. Practice tools, self-declared organisations, payment plans and Skool membership confer no live role.

1. Each staff member creates an individual Suite account and verifies their work email. Open the staff page with #setup, enter the password and add a time-based authenticator. Enter the current code to verify the factor. No account secrets go to BIL staff. Use only the verified email and matching Suite ID in access requests.
2. The BIL owner opens **Manage live organisations** on the owner dashboard or the staff page with #manage, signs in with two steps and checks the nominated administrator’s identity and written authority. **Add organisation** binds a new organisation to that person. This gives the BIL owner no case access. The owner can pause or resume a client.
3. The administrator signs in with #manage. Before activation the organisation checks the purpose, authority to process information, privacy notice, risk assessment, retention and disposal process, local reporting routes, staff cover, independent escalation, recovery, downtime and incident handling. Test the service workflow in isolation with fictional data. Keep evidence in the organisation’s restricted files.
4. Select **Add service** for each authorised reporting route, purpose, team and age scope. The service requires a UK nation, verified route and approval reference. The administrator confirms readiness and becomes the service lead. Use separate services for everyday cases and safeguarding. Pausing one does not pause other services.
5. Use **Manage staff** to check each identity and assign the minimum necessary role. Practitioners see their assignments. Service leads and auditors see the whole service. Auditors cannot change records. Only the nominated administrator controls assignments to services. A lead can reassign a case, close it or reopen it. Do not use a service where a reader has a conflict. Follow the independent escalation route.
6. Staff use **Open live casework**. Verify the organisation, service and route before entering a local person reference. Confirm each entry after checking it. A successful save returns the case reference. Staff must make their own contacts and referrals. A refresh is never a referral or emergency alert.

## Operational limits

- One organisation per staff account and one nominated administrator per managed organisation. Replacing the nominated administrator, recovering lost authenticators and moving a bound account between organisations require a separate verified support process. A removed assignment remains in history. Reassign outstanding work before offboarding.
- For an immediate access issue, pause the organisation, pause a service or remove an assignment. Check handover, revoke compromised sessions via the identity provider and preserve audit information. Re-check all assignments before resuming. The web switch closes the web route only. Database service and organisation status independently control direct register requests.
- Activity is held only in the current document. Hiding a verified tab, navigation, five minutes of inactivity or 45 minutes total locks the page. Unsaved entries are cleared. Offline sign-out cannot guarantee server revocation. Have an approved fallback record and reporting route for outages.
- Only trained authorised staff should add real data. No live AI, video, camera, microphone, training storage, patient import, message dispatch, automated decision, disposal job or clinical system integration. Review access logs and follow a documented retention and deletion process. This is not a claim of clinical accreditation or suitability as the sole statutory record.

## Release and verification

Apply the original safeguarding migration, then live_casework, live_organisations and live_signals in order. The hosted release groups the final three into one atomic migration. They grant no staff access on installation. The owner allowlist and service credential stay server-side. Production requires BIL_SAFEGUARDING_ENABLED=true and the specified production host and Supabase project. Preview and alias API calls remain closed.

The management endpoint verifies the token, account, session and owner allowlist. The management function accepts calls only from the server role. The case endpoint forwards the staff token. The database verifies the current TOTP session, profile, organisation, service and allocation each time. An explicit client grant does not change training subscriptions. All actual reads and writes are audited. Mutations use request keys and record versions. Corrections are appended.

Private Supabase broadcasts send only a refresh event to eligible accounts. Staff clients always recheck the authorised version and reread through the normal register. A five-second fallback runs even when broadcast is unavailable. Open entries are never replaced by incoming changes. Access removal is checked on the next request. Always use a current connection.

Run npm test after installing @electric-sql/pglite@0.6.4 as a local test dependency. Confirm the database tests ran without skips. Use only an isolated database and fictional accounts for fixtures. Validate the actual work account, authorised scope, identity provider, handover, parallel updates, incident response and restore process with each provider before relying on the service.
