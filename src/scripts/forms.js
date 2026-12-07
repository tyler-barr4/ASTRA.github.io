/* =============================================================================
   Forms: checking fields, reading errors out, and sending
   Used by every form built with src/components/SiteForm.astro.

   · A field's error shows once the visitor leaves it empty or invalid, or
     presses the submit button. Typing only ever clears an error.
   · Screen readers hear a new error through one polite live region, half a
     second after leaving the field, so it doesn't talk over the next field.
   · On submit, focus moves to the first field that needs fixing.
   · A complete form is sent to the Google Sheet (if site.yaml has an endpoint),
     or opens the visitor's email app with the message filled in.
   ============================================================================= */

const SAY_DELAY = 500;
const PROBLEM = 'Some fields need attention. Check the highlighted fields above.';
const FIELDS = 'input:not([type="hidden"]), select, textarea';

// The words a screen reader would speak for a label or an error message
function spoken(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
  copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(n.getAttribute('aria-label') + ': '));
  return copy.textContent.replace(/\s+/g, ' ').trim();
}

// The visible name of a field: its legend (radio groups) or its label
function fieldName(el) {
  const group = el.closest('fieldset');
  const name = (group && group.querySelector('legend')) || (el.labels && el.labels[0]);
  return name ? spoken(name).replace(/\s*\*$/, '') : el.name;
}

function setUp(form) {
  if (form.dataset.ready) return;
  form.dataset.ready = 'true';

  const block = form.closest('[data-form-block]');
  const shell = block.querySelector('[data-form-shell]');
  const problem = form.querySelector('[data-problem]');
  const live = form.querySelector('[data-said]');
  const button = form.querySelector('button[type="submit"]');
  const announced = new WeakSet(); // fields whose current error has already been read out
  let tried = false; // true after a submit with problems: every invalid field shows its error
  let sayTimer = null;
  let saidFor = null;

  const say = (el) => {
    const error = document.getElementById(el.getAttribute('data-error'));
    if (!error) return;
    const text = fieldName(el) + ': ' + spoken(error);
    clearTimeout(sayTimer);
    saidFor = el;
    live.textContent = '';
    sayTimer = setTimeout(() => { live.textContent = text; }, SAY_DELAY);
  };

  // Keeps aria-invalid and the link to the error text in step with what is on screen
  const mark = (el, announce) => {
    if (!el || !el.matches || !el.matches(FIELDS) || el.name === 'website') return;
    let bad = tried && !el.checkValidity();
    try { bad = bad || el.matches(':user-invalid'); } catch (error) { /* browser without :user-invalid */ }
    el.setAttribute('aria-invalid', bad ? 'true' : 'false');
    const ids = [el.getAttribute('data-hint'), bad ? el.getAttribute('data-error') : null].filter(Boolean).join(' ');
    if (ids) el.setAttribute('aria-describedby', ids);
    else el.removeAttribute('aria-describedby');
    if (bad && announce && !announced.has(el)) {
      announced.add(el);
      say(el);
    }
    if (!bad) {
      announced.delete(el);
      if (saidFor === el) {
        clearTimeout(sayTimer);
        saidFor = null;
        live.textContent = '';
      }
    }
    if (!bad && tried && form.checkValidity()) problem.textContent = '';
  };

  // Radio buttons share one error: mark every button in the group together
  const markGroup = (el, announce) => {
    if (el.type === 'radio' && el.name) {
      form.querySelectorAll(`input[type="radio"][name="${el.name}"]`).forEach((radio) => mark(radio, announce && radio === el));
    } else {
      mark(el, announce);
    }
  };

  // Leaving a field or committing a choice can show an error, so it is read out then
  form.addEventListener('focusout', (event) => markGroup(event.target, true));
  form.addEventListener('change', (event) => markGroup(event.target, true));
  // Typing only clears errors
  form.addEventListener('input', (event) => markGroup(event.target, false));

  const show = (result) => {
    const panel = block.querySelector(`[data-result="${result}"]`);
    if (!panel) return;
    shell.hidden = true;
    panel.hidden = false;
    const heading = panel.querySelector('h3');
    if (heading) heading.focus();
  };

  block.querySelectorAll('[data-again]').forEach((again) => {
    again.addEventListener('click', () => {
      block.querySelectorAll('[data-result]').forEach((panel) => { panel.hidden = true; });
      shell.hidden = false;
      const first = form.querySelector(FIELDS);
      if (first) first.focus();
    });
  });

  // The entry as name/value pairs, plus which form and page it came from
  const entry = () => {
    const data = new URLSearchParams();
    data.append('form', form.dataset.form);
    data.append('page', location.href);
    for (const [name, value] of new FormData(form)) {
      if (name !== 'website') data.append(name, String(value));
    }
    return data;
  };

  // The entry as an email: one "Label: value" block per field
  const emailLink = () => {
    const lines = [];
    const seen = new Set();
    form.querySelectorAll(FIELDS).forEach((el) => {
      if (el.name === 'website' || seen.has(el.name)) return;
      seen.add(el.name);
      let value = el.value;
      if (el.type === 'radio') {
        const picked = form.querySelector(`input[name="${el.name}"]:checked`);
        value = picked ? picked.value : '';
      }
      if (el.type === 'checkbox') {
        value = [...form.querySelectorAll(`input[name="${el.name}"]:checked`)].map((box) => box.value).join(', ');
      }
      if (!String(value).trim()) return;
      const label = fieldName(el);
      lines.push(String(value).includes('\n') ? `${label}:\n${value}` : `${label}: ${value}`);
    });
    const subject = encodeURIComponent(form.dataset.subject || form.dataset.form);
    const body = encodeURIComponent(lines.join('\n\n'));
    return `mailto:${form.dataset.mailto}?subject=${subject}&body=${body}`;
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (button.getAttribute('aria-disabled') === 'true') return;

    // Focus moves to the first field with a problem, which reads its error out,
    // so anything still waiting to be read is dropped.
    clearTimeout(sayTimer);
    saidFor = null;
    live.textContent = '';
    tried = true;
    form.querySelectorAll(FIELDS).forEach((el) => { announced.add(el); mark(el, false); });

    if (!form.checkValidity()) {
      form.classList.add('was-validated');
      problem.textContent = PROBLEM;
      const first = form.querySelector('input:invalid, select:invalid, textarea:invalid');
      if (first) first.focus();
      return;
    }

    tried = false;
    form.classList.remove('was-validated');
    problem.textContent = '';

    // Spam check: the hidden field is filled in, so pretend it worked and send nothing
    if (form.elements.website && form.elements.website.value) {
      show(form.dataset.mode === 'preview' ? 'preview' : 'sent');
      return;
    }

    if (form.dataset.mode === 'preview') {
      show('preview');
      return;
    }

    const endpoint = form.dataset.endpoint;
    if (!endpoint) {
      window.location.href = emailLink();
      show('email');
      return;
    }

    const label = button.textContent;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Sending…';
    try {
      // Google Apps Script does not answer cross-site requests in a readable way,
      // so the request is sent "no-cors": it arrives, and a network failure still throws.
      await fetch(endpoint, { method: 'POST', mode: 'no-cors', body: entry() });
      form.reset();
      form.querySelectorAll(FIELDS).forEach((el) => el.setAttribute('aria-invalid', 'false'));
      show('sent');
    } catch (error) {
      show('error');
    } finally {
      button.removeAttribute('aria-disabled');
      button.textContent = label;
    }
  });
}

document.querySelectorAll('form[data-form]').forEach(setUp);
