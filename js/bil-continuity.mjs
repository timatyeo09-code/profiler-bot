import { incidentTargets, formatUKTime, templates } from './bil-continuity-core.mjs';

// This plan contains no case data and must remain readable during an auth outage.
// No account tokens, case storage, network writes or incident notes are used here.
document.querySelectorAll('.enhanced').forEach(element => { element.hidden = false; });
document.getElementById('print-plan').addEventListener('click', () => window.print());

document.querySelectorAll('[data-download]').forEach(button => {
  button.addEventListener('click', () => {
    const kind = button.dataset.download;
    if (!Object.hasOwn(templates, kind)) return;
    const url = URL.createObjectURL(new Blob([templates[kind]], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `BIL-${kind}-record-template.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    document.getElementById('download-status').textContent = 'Blank template download requested. Complete and store it using your organisation’s approved secure process.';
  });
});

document.getElementById('timing-form').addEventListener('submit', event => {
  event.preventDefault();
  const results = document.getElementById('timing-results');
  const error = document.getElementById('timing-error');
  error.textContent = '';
  results.hidden = true;
  try {
    const targets = incidentTargets({
      outageStartedAt: document.getElementById('outage-start').value,
      reportedAt: document.getElementById('reported-at').value,
      lastUpdateAt: document.getElementById('last-update').value
    });
    document.getElementById('acknowledge-by').textContent = formatUKTime(targets.acknowledgeBy);
    document.getElementById('restore-by').textContent = formatUKTime(targets.restoreBy);
    document.getElementById('update-by').textContent = targets.updateBy
      ? formatUKTime(targets.updateBy)
      : 'Enter the acknowledgement or last update time.';
    results.hidden = false;
  } catch (cause) {
    error.textContent = cause.message;
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {
    // Printing remains available when service-worker registration is unavailable.
  });
}
