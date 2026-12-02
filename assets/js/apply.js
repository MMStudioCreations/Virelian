const applyForm = document.getElementById('applyForm');
const applyStatus = document.getElementById('applyStatus');

function clearStatus() {
  if (!applyStatus) {
    return;
  }
  applyStatus.innerHTML = '';
  applyStatus.hidden = true;
}

function showStatus(title, bodyLines) {
  if (!applyStatus) {
    return;
  }
  applyStatus.innerHTML = '';
  const heading = document.createElement('h3');
  heading.textContent = title;
  applyStatus.appendChild(heading);

  bodyLines.forEach((line) => {
    const paragraph = document.createElement('p');
    paragraph.textContent = line;
    applyStatus.appendChild(paragraph);
  });

  applyStatus.hidden = false;
}

async function submitApplication(form) {
  const payload = Object.fromEntries(new FormData(form).entries());
  const params = new URLSearchParams(window.location.search);
  const source = (params.get('source') || params.get('ref') || '').trim().toLowerCase();
  if (/^[a-z0-9][a-z0-9-]{0,39}$/.test(source)) {
    payload.source = source;
  }

  const response = await fetch('/api/apply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: 'Unable to submit the application.' }));
    const err = new Error(error || 'Unable to submit the application.');
    err.userMessage = response.status === 400 || response.status === 429 ? error : '';
    throw err;
  }

  return response.json();
}

if (applyForm) {
  applyForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearStatus();

    try {
      const result = await submitApplication(applyForm);
      showStatus('Application Received', [
        'Your submission has been successfully delivered to the Virelian Registry.',
        `Application ID: ${result.application_id}`,
        'We will review your application and contact you by email. If it moves forward, we will schedule a short live video call to confirm your identity.'
      ]);
      applyForm.reset();
    } catch (error) {
      showStatus('Submission Error', [
        error.userMessage || 'We were unable to submit your application. Please try again shortly.'
      ]);
    }
  });
}
