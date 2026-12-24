(() => {
  const $ = id => document.getElementById(id);
  const embedded = window.self !== window.top;
  const current = embedded ? window.parent.location : window.location;
  const params = new URLSearchParams(current.search);
  const audience = params.get('audience');
  const view = params.get('view');
  const route = new URLSearchParams();
  if (['member','organisation','practitioner'].includes(audience)) route.set('audience', audience);
  if (audience === 'member' && ['organisation','practitioner'].includes(view)) route.set('view', view);

  // Only the member directory offers these contexts. Audience never grants API access.
  if (audience === 'member' && !route.has('view')) {
    for (const label of ['Sales and influence','Dating and relationships']) {
      const option = document.createElement('option');
      option.textContent = label;
      $('context').append(option);
    }
  }
  const home = '/' + (route.toString() ? '?' + route : '');
  $('homeLink').href = home;
  const sam = {
    mode: 'Coaching plan',
    context: 'Leadership and workplace',
    subject:'Sam (fictional)',
    content:'Fictional coaching session.\n\nBackground: Sam leads a team of eight. For three months, Sam has arrived early for every session.\n\nToday: Sam arrives ten minutes late and sits nearer the door.\n\nCoach: How’s the team doing?\nSam: We’ve covered Friday’s shifts. Two of us are training the new starters.\n\nCoach: How’s last week’s restructure going?\nSam laughs. Sam: It’s fine, honestly. Sam checks the phone.\n\nCoach: What changes in your own role?\nTwo seconds pass in silence. Sam: Not sure.\n\nCoach: And your hours?\nSam: Same. Sam checks the phone again.',
    goal:'What changed from Sam’s usual pattern? What might explain it? What should the coach ask next?'
  };
  const fields = Object.keys(sam);
  const buttons = ['copyBtn','downloadBtn','printBtn'];
  let signedIn = false;
  let busy = false;
  function showSample(visible) {
    $('workedExample').hidden = !visible;
    $('sampleLink').hidden = !visible;
    $('preview').hidden = visible;
  }
  function updateSignIn() {
    // Only a fixed sample flag can cross the sign-in redirect. Never pass user text.
    const dest = new URLSearchParams(route);
    if (fields.every(id => $(id).value === sam[id])) dest.set('example','sam');
    const path = embedded ? '/' : '/profiler.html';
    const next = path + (dest.toString() ? '?' + dest : '') + (embedded ? '#profiler' : '');
    $('guestSignIn').href = '/login.html?next=' + encodeURIComponent(next);
  }
  function updateControls() {
    $('guestAiNotice').hidden = signedIn;
    $('runBtn').disabled = busy;
    $('runBtn').textContent = busy ? 'Analysing…' : signedIn ? 'Run BIL analysis' : 'Sign in to run an analysis';
    for (const id of [...fields,'loadSam','clearBtn','dataConfirm']) $(id).disabled = busy;
  }
  function status(message = '', error = false) {
    $('status').textContent = message;
    $('status').className = error ? 'status err' : 'status';
  }
  function resetReport() {
    showSample(false);
    $('earlierReport').hidden = true;
    $('output').hidden = true;
    $('output').textContent = '';
    $('meta').textContent = '';
    for (const id of buttons) $(id).disabled = true;
  }
  function resetInputs(useSam) {
    if (busy) return;
    if (useSam && ['subject','content','goal'].some(id => $(id).value.trim() && $(id).value !== sam[id]) &&
        !window.confirm('Replace your current example and report with Sam’s fictional example?')) return;
    for (const id of fields) {
      if (useSam) $(id).value = sam[id];
      else if (id === 'mode' || id === 'context') $(id).selectedIndex = 0;
      else $(id).value = '';
    }
    $('dataConfirm').checked = false;
    resetReport();
    showSample(useSam);
    updateSignIn();
    status(useSam ? 'Sam’s fictional example is ready to review.' : '');
  }
  async function runProfile() {
    if (busy) return;
    if (!signedIn) {
      updateSignIn();
      window.top.location.href = $('guestSignIn').href;
      return;
    }
    if (!$('content').value.trim()) {
      status('Describe what you saw and heard or load the Sam example.', true);
      $('content').focus();
      return;
    }
    if (!$('dataConfirm').checked) {
      status('Please confirm this is a fictional example.', true);
      $('dataConfirm').focus();
      return;
    }
    const payload = Object.fromEntries(fields.map(id => [id, $(id).value.trim()]));
    busy = true;
    updateControls();
    resetReport();
    status('Preparing your analysis…');
    try {
      const authHeaders = await BILAuth.authHeaders();
      const response = await fetch('/api/profile', {
        method: 'POST',
        headers: {'Content-Type':'application/json', ...authHeaders},
        body: JSON.stringify({...payload, stream:true})
      });
      if (!response.ok) {
        if (response.status === 401) {
          signedIn = false;
          throw new Error('Your session has expired. Sign in again to continue.');
        }
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || 'The analysis request failed. Please try again.');
      }
      $('preview').hidden = true;
      $('output').hidden = false;
      if ((response.headers.get('content-type') || '').includes('text/plain') && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        status('Writing your report…');
        let report = '';
        while (true) {
          const {done, value} = await reader.read();
          report += decoder.decode(value, {stream:!done});
          $('output').textContent = report;
          if (done) break;
        }
      } else {
        const data = await response.json();
        if (data.error) throw new Error(data.error);
        $('output').textContent = data.result || '';
        $('meta').textContent = [data.model, data.usage?.input_tokens && data.usage.input_tokens + ' input tokens',
          data.usage?.output_tokens && data.usage.output_tokens + ' output tokens'].filter(Boolean).join(' · ');
      }
      if (!$('output').textContent.trim()) throw new Error('No report was returned. Please try again.');
      $('output').scrollTop = 0;
      for (const id of buttons) $(id).disabled = false;
      status('Analysis complete.');
      $('output').focus();
    } catch (error) {
      resetReport();
      status(error.message || 'Could not complete the analysis. Please try again.', true);
    } finally {
      busy = false;
      updateControls();
    }
  }
  $('loadSam').addEventListener('click', () => resetInputs(true));
  $('clearBtn').addEventListener('click', () => resetInputs(false));
  $('runBtn').addEventListener('click', runProfile);
  for (const id of fields) $(id).addEventListener('input', () => {
    if (!$('workedExample').hidden) showSample(false);
    if (!$('output').hidden) $('earlierReport').hidden = false;
    $('dataConfirm').checked = false;
    updateSignIn();
    status();
  });
  $('copyBtn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('output').textContent);
      status('Report copied.');
    } catch { status('Select the report and copy it manually.', true); }
  });
  $('downloadBtn').addEventListener('click', () => {
    const header = 'BIL BEHAVIOUR ENGINE REPORT\nGenerated ' + new Date().toLocaleString('en-GB') + '\n\n';
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([header + $('output').textContent], {type:'text/plain;charset=utf-8'}));
    link.download = 'BIL-Behaviour-Engine-Report.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  $('printBtn').addEventListener('click', () => window.print());
  if (params.get('example') === 'sam') resetInputs(true);
  else updateSignIn();
  updateControls();
  if (window.BILAuth) BILAuth.init().then(data => {
    signedIn = data?.mode === 'authenticated';
    updateControls();
  }).catch(() => status('Sign-in is unavailable. You can still try the Sam example.', true));
})();
