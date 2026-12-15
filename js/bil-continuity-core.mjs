const MINUTE = 60_000;

function time(value, label) {
  if (!value) throw new Error(`Enter ${label}.`);
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error(`Check ${label}.`);
  return date;
}

export function incidentTargets({ outageStartedAt, reportedAt, lastUpdateAt }) {
  const outage = time(outageStartedAt, 'the outage start time');
  const reported = time(reportedAt, 'the initial report time');
  const update = lastUpdateAt ? time(lastUpdateAt, 'the last update time') : null;
  if (reported < outage) throw new Error('The initial report cannot be before the outage started.');
  if (update && update < reported) throw new Error('The last update cannot be before the initial report.');
  return {
    acknowledgeBy: new Date(reported.getTime() + 30 * MINUTE),
    restoreBy: new Date(outage.getTime() + 240 * MINUTE),
    updateBy: update ? new Date(update.getTime() + 60 * MINUTE) : null
  };
}

export function formatUKTime(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short'
  }).format(date);
}

const common = `BIL PROFESSIONAL SUITE — SERVICE CONTINUITY
Plan version 1.0 — 15 December 2026

PRIMARY: Timothy Atyeo — 07300 188740 — bil.professional.team@gmail.com
DEPUTY: Emma Hunter — 07879 202101 — emmahunter195@gmail.com
Both contacts have access to bil.professional.team@gmail.com.
Call Emma if Timothy is unavailable or there is no acknowledgement within 30 minutes.

Keep this record in the organisation's approved secure location. Use incident and
record references. Do not include passwords, access tokens or unnecessary case
details. An empty template is not evidence that an activity has been completed.
Enter dates, times and time zones explicitly.
`;

export const templates = Object.freeze({
  incident: `${common}
INCIDENT & RECONCILIATION RECORD
Incident reference:
Organisation / service:
Reporter and callback:
Outage start date/time/time zone:
Initial report date/time/time zone:
Affected service and operational impact:
Incident lead / deputy:

TARGETS
Acknowledgement due (initial report + 30 minutes):
Actual acknowledgement time:
Core restoration target (major outage start + 4 hours):
Actual service restoration time:
Recovery point restored / estimated data gap:
Stabilisation time:

COMMUNICATION LOG — hourly until stabilised
Time | Owner | Impact / action | Restoration estimate | Next update due

CONTINGENCY
Approved downtime recording method and secure location:
Staff / shift handover completed by and at:
Urgent actions transferred to normal escalation process:
Outstanding actions and owner:

RECONCILIATION
Reference | Original event time | Original author | Transfer time / author |
Duplicate or missing-record check | Reviewer / sign-off

Completeness check (including records after the restored recovery point):
Outstanding actions / owner / deadline:
Reconciliation signed off by / time:
Contingency records retained or securely disposed of under policy:
Post-incident review / preventive actions:
Closure approved by / date:
`,
  restore: `${common}
RESTORATION TEST RECORD — before go-live and quarterly thereafter
Test reference / date / time zone:
Test type (pre-go-live / quarterly / retest):
Technical recovery lead:
Service lead / approver:
Isolated test environment and authorised access:
Scope (database, files, configuration, authentication, integrations):

BACKUP EVIDENCE
Automated schedule / observed maximum recovery-point gap (target <=1 hour):
Encryption and controlled key-access evidence reference (never enter keys):
30-day retention evidence reference:
Protected copy separate from production — location / access-separation evidence:
Backup / recovery point used:
Recovery-point timestamp and recoverable data gap:
Files / attachments covered, and any exclusions:

RESTORATION
Start time:
Core service available time:
Elapsed time (target <=4 hours):
Production left unchanged:
Sign-in / permissions checked:
Core records / counts / sample validation:
Audit data checked:
Required attachments and integrations checked:
Downtime-record reconciliation exercise completed:
Evidence references:

OUTCOME
Pass / fail / exclusions:
Issues | Remediation owner | Due date | Retest date / result
Service lead sign-off / date:
Next quarterly test due:
Test data retained or securely removed under policy:
`
});
