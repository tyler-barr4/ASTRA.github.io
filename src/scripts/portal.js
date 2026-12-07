/* =============================================================================
   Speaker portal (src/pages/portal.astro)
   · Reads the personal code after the # in the address.
   · Someone invited answers Yes or No first; a yes brings up the steps below.
   · Asks the ASTRA Workshop script what this person still needs to send.
   · Headshots are cropped to a square in the browser, then sent as a JPG.
   · Files go up in pieces, so large slide decks work and a progress bar can
     show how far along they are. A piece that fails is tried again.
   ============================================================================= */

const root = document.querySelector('[data-portal]');
if (root) start(root);

function start(root) {
  const endpoint = root.dataset.endpoint;
  const token = decodeURIComponent(location.hash.slice(1)).trim();
  const $ = (selector, scope = root) => scope.querySelector(selector);
  const say = (text) => {
    const live = $('[data-say]');
    live.textContent = '';
    setTimeout(() => { live.textContent = text; }, 100);
  };
  let state = null;
  let bioDirty = false;
  let wasComplete = null;
  let saidYes = false;

  // ---------------------------------------------------------------- talking to the script
  class PortalError extends Error {}

  async function ask(params) {
    const response = await fetch(endpoint + '?' + new URLSearchParams(params), { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (!data.ok) throw new PortalError(data.error || 'Something went wrong.');
    return data;
  }

  // POST as plain text: the simplest kind of cross-site request, which Google answers
  async function send(body) {
    const response = await fetch(endpoint, { method: 'POST', body: JSON.stringify({ ...body, t: token }) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (!data.ok) throw new PortalError(data.error || 'Something went wrong.');
    return data;
  }

  const wait = (ms) => new Promise((done) => setTimeout(done, ms));

  // Network hiccups are tried again; a message from the script is not
  async function sendWithRetry(body, tries = 4) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await send(body);
      } catch (error) {
        if (error instanceof PortalError || attempt >= tries) throw error;
        await wait(1500 * attempt);
      }
    }
  }

  const problemText = (error) => (error instanceof PortalError
    ? error.message
    : 'The connection dropped. Check your internet connection and try again.');

  // ---------------------------------------------------------------- opening the portal
  function showProblem(title, text, canRetry) {
    $('[data-intro]').textContent = '';
    $('[data-intro]').hidden = true;
    $('[data-problem-title]').textContent = title;
    $('[data-problem-text]').textContent = text;
    $('[data-retry]').hidden = !canRetry;
    $('[data-problem]').hidden = false;
    $('[data-ready]').hidden = true;
  }

  async function load() {
    $('[data-problem]').hidden = true;
    $('[data-intro]').hidden = false;
    $('[data-intro]').textContent = 'Loading your portal…';
    try {
      render(await ask({ action: 'portal', t: token }));
    } catch (error) {
      if (error instanceof PortalError) showProblem('We could not open your portal.', error.message, false);
      else showProblem('We could not reach the portal.', problemText(error), true);
    }
  }

  $('[data-retry]').addEventListener('click', load);

  if (!endpoint) {
    showProblem('The speaker portal is not open yet.', 'It opens when the organizers send acceptances and invitations. Use the link in your email from them.', false);
    return;
  }
  if (!token) {
    showProblem('Open this page from your email.', 'Use the personal link in your email from the organizers. It ends with a code after the # sign.', false);
    return;
  }
  // Someone pastes a second link into the same tab
  window.addEventListener('hashchange', () => location.reload());

  // ---------------------------------------------------------------- showing the state
  const sizeText = (bytes) => (bytes >= 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB');

  function setStep(step, done, optional) {
    const chip = $('[data-state]', step);
    chip.textContent = done ? 'Done' : optional ? 'Optional' : 'To do';
    chip.classList.toggle('status-live', done);
    chip.classList.toggle('status-optional', !done && optional);
    step.classList.toggle('is-done', done);
  }

  const roleTextOf = (data) => ({ Talk: 'give a talk', Poster: 'present a poster', Panelist: 'join a panel', Keynote: 'give a keynote' }[data.role] || 'take part');

  function renderHeader(data, kicker) {
    $('[data-kicker]').textContent = 'ASTRA ' + data.year + ' · ' + kicker;
    $('[data-heading]').textContent = 'Hi ' + data.firstName + '.';
    document.title = kicker + ' · ASTRA ' + data.year;
    $('[data-intro]').hidden = false;
    const title = $('[data-title]');
    title.textContent = data.title ? '“' + data.title + '”' : '';
    title.hidden = !data.title;
  }

  function render(data) {
    state = data;
    if (data.stage === 'invited' || data.stage === 'declined') {
      renderInvitation(data);
      return;
    }
    $('[data-invite]').hidden = true;
    $('[data-declined]').hidden = true;
    renderHeader(data, 'Speaker Portal');
    $('[data-intro]').textContent = (saidYes ? 'Thank you for saying yes! ' : '') + 'You are confirmed to ' + roleTextOf(data) + ' at ASTRA ' + data.year + '.'
      + (data.complete ? '' : ' Please add what is listed below' + (data.deadline ? ' by ' + data.deadline : '') + '.');

    // Steps in order, numbered
    const shown = data.items.map((item) => item.key);
    if (data.registration.required) shown.push('registration');
    let n = 0;
    root.querySelectorAll('[data-step]').forEach((step) => {
      const key = step.dataset.step;
      step.hidden = shown.indexOf(key) === -1;
      if (step.hidden) return;
      n += 1;
      $('[data-num]', step).textContent = String(n).padStart(2, '0');
      if (key === 'registration') {
        setStep(step, data.registration.done, false);
        $('[data-register]', step).href = data.registration.url || $('[data-register]', step).href;
        $('[data-register]', step).hidden = data.registration.done;
        $('[data-reg-note]', step).textContent = data.registration.done
          ? 'We found your registration. Thank you!'
          : data.registration.email
            ? 'Register with ' + data.registration.email + ' so we can match it to you. It shows here a few minutes after you register.'
            : 'Registrations are checked regularly, so it can take a little while to show here.';
        return;
      }
      const item = data.items.find((i) => i.key === key);
      setStep(step, item.done, !item.required);
      if (key === 'bio') renderBio(step, data);
      else renderFile(step, item, data);
    });

    // Summary
    const required = data.items.filter((i) => i.required).length + (data.registration.required ? 1 : 0);
    const done = data.items.filter((i) => i.required && i.done).length + (data.registration.required && data.registration.done ? 1 : 0);
    const left = data.items.filter((i) => i.required && !i.done).map((i) => i.label);
    if (data.registration.required && !data.registration.done) left.push('Registration');
    $('[data-count]').textContent = done + ' of ' + required + ' done';
    $('[data-left]').textContent = left.length ? 'Still to add: ' + left.join(', ') + '.' : '';
    $('[data-summary]').hidden = data.complete;
    $('[data-done]').hidden = !data.complete;
    renderSlot(data.program);
    $('[data-ready]').hidden = false;
    $('[data-problem]').hidden = true;
    if (wasComplete === false && data.complete) {
      say('You are all set. We have everything we need from you.');
    }
    wasComplete = data.complete;
  }

  // ---------------------------------------------------------------- invitation
  const ASKS = { headshot: 'a headshot', bio: 'a short bio', slides: 'your slides', poster: 'your poster as a PDF' };

  const joinWords = (words) => (words.length > 1 ? words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1] : words[0] || '');

  function renderInvitation(data) {
    const invited = data.stage === 'invited';
    renderHeader(data, 'Invitation');
    $('[data-intro]').textContent = invited
      ? 'You’re invited to ' + roleTextOf(data) + ' at ASTRA ' + data.year + '.'
      : 'You told us you can’t take part in ASTRA ' + data.year + '.';
    $('[data-ready]').hidden = true;
    $('[data-problem]').hidden = true;
    $('[data-invite]').hidden = !invited;
    $('[data-declined]').hidden = invited;
    if (!invited) return;

    const note = $('[data-invite-note]');
    $('[data-invite-note-text]').textContent = data.note || '';
    note.hidden = !data.note;
    const part = roleTextOf(data);
    $('[data-invite-part]').textContent = part.charAt(0).toUpperCase() + part.slice(1) + (data.title ? ': “' + data.title + '”' : '');
    // The dates and venue on this page are for the next workshop; leave them out for any other year
    root.querySelectorAll('[data-invite-fact]').forEach((fact) => { fact.hidden = fact.dataset.year !== String(data.year); });
    const asks = joinWords(data.items.filter((item) => item.required).map((item) => ASKS[item.key] || item.label.toLowerCase()));
    const register = data.registration && data.registration.required;
    $('[data-invite-asks]').textContent = asks
      ? 'If you say yes, this page will then ask you for ' + asks + (register ? ', and to register for the workshop' : '') + '.'
      : register ? 'If you say yes, this page will then ask you to register for the workshop.' : 'If you say yes, we will be in touch with the details.';
  }

  const answerForm = $('[data-answer]');
  let lastPressed = null;
  answerForm.querySelectorAll('button[type="submit"]').forEach((button) => {
    button.addEventListener('click', () => { lastPressed = button; });
  });
  answerForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.submitter || lastPressed;
    const answer = button ? button.value : '';
    if ((answer !== 'yes' && answer !== 'no') || answerForm.getAttribute('aria-busy') === 'true') return;
    const buttons = answerForm.querySelectorAll('button[type="submit"]');
    const error = $('[data-error]', answerForm);
    const label = button.textContent;
    error.textContent = '';
    answerForm.setAttribute('aria-busy', 'true');
    buttons.forEach((b) => b.setAttribute('aria-disabled', 'true'));
    button.textContent = 'Sending…';
    try {
      const data = await sendWithRetry({ action: 'answer', answer, message: answerForm.elements.message.value.trim() });
      saidYes = answer === 'yes';
      render(data);
      $('[data-heading]').focus();
      say(saidYes ? 'Thank you for saying yes. Your next steps are below.' : 'Thank you for letting us know.');
    } catch (problem) {
      error.textContent = problemText(problem);
    } finally {
      answerForm.removeAttribute('aria-busy');
      buttons.forEach((b) => b.removeAttribute('aria-disabled'));
      button.textContent = label;
    }
  });

  // ---------------------------------------------------------------- program slot
  // Filled when the organizers publish the working or final program
  function renderSlot(program) {
    const box = $('[data-slot]');
    const sessions = program && Array.isArray(program.sessions) ? program.sessions : [];
    box.hidden = sessions.length === 0;
    if (box.hidden) return;
    const final = program.stage === 'final';
    const chip = $('[data-slot-stage]', box);
    chip.textContent = final ? 'Final program' : 'Working program';
    chip.classList.toggle('status-live', final);
    $('[data-slot-list]', box).replaceChildren(...sessions.map((session) => {
      const item = document.createElement('li');
      const when = document.createElement('strong');
      when.textContent = [session.day, session.time].filter(Boolean).join(' · ') || 'Time to be confirmed';
      const what = document.createElement('span');
      const kind = session.kind === 'Moderator' ? 'Moderating' : session.kind;
      what.textContent = [kind, session.title].filter(Boolean).join(': ');
      item.append(when, what);
      if (session.room) {
        const room = document.createElement('span');
        room.className = 'muted';
        room.textContent = 'Room: ' + session.room;
        item.append(room);
      }
      return item;
    }));
    $('[data-slot-note]', box).textContent = final
      ? 'This is from the final program.'
      : 'This is from the working program, so the day or time may still change. Check back here for the latest.';
    const linkEl = $('[data-slot-link]', box);
    linkEl.hidden = !/^https:\/\//.test(program.url || '');
    if (!linkEl.hidden) linkEl.href = program.url;
  }

  // ---------------------------------------------------------------- bio
  function countWords(text) {
    return text.trim() ? text.trim().split(/\s+/).length : 0;
  }

  function renderBio(step, data) {
    const form = $('[data-bio]', step);
    const box = form.elements.bio;
    if (!bioDirty) {
      box.value = data.bio || '';
      form.elements.consent.checked = !!data.consent;
    }
    updateCount(form);
  }

  function updateCount(form) {
    const words = countWords(form.elements.bio.value);
    const limit = state ? state.bioLimit : 200;
    const line = $('[data-count-words]', form);
    line.textContent = words + ' of ' + limit + ' words';
    line.classList.toggle('is-over', words > limit);
  }

  const bioForm = $('[data-bio]');
  bioForm.addEventListener('input', () => {
    bioDirty = true;
    $('[data-bio-saved]', bioForm).textContent = '';
    updateCount(bioForm);
  });
  bioForm.addEventListener('change', () => { bioDirty = true; });
  bioForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const error = $('[data-error]', bioForm);
    const button = bioForm.querySelector('button[type="submit"]');
    const text = bioForm.elements.bio.value.trim();
    error.textContent = '';
    if (!text) {
      error.textContent = 'Write your bio first.';
      bioForm.elements.bio.focus();
      return;
    }
    if (countWords(text) > state.bioLimit) {
      error.textContent = 'Your bio is ' + countWords(text) + ' words. Please keep it to ' + state.bioLimit + ' words or fewer.';
      bioForm.elements.bio.focus();
      return;
    }
    if (button.getAttribute('aria-disabled') === 'true') return;
    button.setAttribute('aria-disabled', 'true');
    button.textContent = 'Saving…';
    try {
      const data = await sendWithRetry({ action: 'bio', bio: text, consent: bioForm.elements.consent.checked });
      bioDirty = false;
      render(data);
      $('[data-bio-saved]', bioForm).textContent = 'Saved.';
      say('Bio saved.');
    } catch (problem) {
      error.textContent = problemText(problem);
    } finally {
      button.removeAttribute('aria-disabled');
      button.textContent = 'Save Bio';
    }
  });

  // ---------------------------------------------------------------- files
  const chosen = {}; // kind -> { blob, name }

  function renderFile(step, item, data) {
    const box = $('[data-file-box]', step);
    const input = $('[data-input]', box);
    const saved = $('[data-saved]', box);
    if (!chosen[item.key]) {
      saved.textContent = item.file ? 'Saved: ' + item.file : 'Nothing uploaded yet.';
      saved.classList.toggle('is-saved', !!item.file);
    }
    if (item.key !== 'headshot') {
      input.accept = item.types.map((type) => '.' + type).join(',');
      $('[data-help]', box).textContent = item.types.map((type) => type.toUpperCase()).join(', ') + ', up to ' + item.maxMb + ' MB.';
      $('[data-pick-text]', box).textContent = item.file ? 'Choose a New File' : 'Choose a File';
    } else {
      $('[data-pick-text]', box).textContent = item.file ? 'Choose a New Photo' : 'Choose a Photo';
      if (!chosen.headshot) {
        const img = $('[data-photo]', step);
        if (data.photo) {
          img.src = data.photo;
          img.alt = 'Your saved headshot';
        }
        img.hidden = !data.photo && !img.getAttribute('src');
        $('[data-photo-empty]', step).hidden = !img.hidden;
        if (item.file && img.hidden) $('[data-photo-empty]', step).textContent = 'Photo saved';
      }
    }
  }

  // A saved photo whose preview cannot be shown falls back to a plain "Photo saved"
  const photoImg = $('[data-photo]');
  photoImg.addEventListener('error', () => {
    photoImg.hidden = true;
    photoImg.removeAttribute('src');
    const empty = $('[data-photo-empty]');
    empty.textContent = 'Photo saved';
    empty.hidden = false;
  });

  async function squarePhoto(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const side = Math.min(w, h);
      // Portrait photos keep more of the top, where the face usually is
      const sx = (w - side) / 2;
      const sy = h > w ? (h - side) * 0.2 : 0;
      const out = Math.min(side, 1200);
      const canvas = document.createElement('canvas');
      canvas.width = out;
      canvas.height = out;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, side, side, 0, 0, out, out);
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.9));
      if (!blob) throw new Error('crop failed');
      return { blob, side };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  const blobToBase64 = (blob) => new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(',')[1] || '');
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

  async function upload(kind, blob, name, onProgress) {
    const started = await sendWithRetry({ action: 'start', kind, fileName: name, size: blob.size });
    let result = null;
    for (let offset = 0; offset < blob.size; offset += started.chunkBytes) {
      const data = await blobToBase64(blob.slice(offset, offset + started.chunkBytes));
      result = await sendWithRetry({ action: 'chunk', uploadId: started.uploadId, offset, data });
      onProgress(Math.min(offset + started.chunkBytes, blob.size) / blob.size);
    }
    return result;
  }

  root.querySelectorAll('[data-file-box]').forEach((box) => {
    const kind = box.dataset.kind;
    const step = box.closest('[data-step]');
    const input = $('[data-input]', box);
    const sendButton = $('[data-send]', box);
    const error = $('[data-error]', box);
    const progress = $('[data-progress]', box);
    const bar = $('progress', progress);
    const barText = $('[data-progress-text]', progress);

    input.addEventListener('change', async () => {
      error.textContent = '';
      sendButton.hidden = true;
      delete chosen[kind];
      const file = input.files && input.files[0];
      if (!file) return;
      const item = state.items.find((i) => i.key === kind);
      if (file.size > item.maxMb * 1024 * 1024) {
        error.textContent = 'That file is ' + sizeText(file.size) + '. Please choose one up to ' + item.maxMb + ' MB.';
        input.value = '';
        return;
      }
      if (kind === 'headshot') {
        try {
          const photo = await squarePhoto(file);
          chosen[kind] = { blob: photo.blob, name: 'headshot.jpg' };
          const img = $('[data-photo]', step);
          img.src = URL.createObjectURL(photo.blob);
          img.alt = 'Preview of your new headshot';
          img.hidden = false;
          $('[data-photo-empty]', step).hidden = true;
          $('[data-saved]', box).textContent = photo.side < 400
            ? 'This photo is small, so it may look blurry. A larger one would be better.'
            : 'This is how your photo will look. Save it, or choose another.';
          $('[data-saved]', box).classList.remove('is-saved');
        } catch (problem) {
          error.textContent = 'This photo could not be opened in your browser. Please choose a JPG or PNG.';
          input.value = '';
          return;
        }
      } else {
        const ext = (/\.([A-Za-z0-9]+)$/.exec(file.name) || [])[1];
        const type = String(ext || '').toLowerCase();
        if (item.types.indexOf(type) === -1) {
          error.textContent = 'Please choose a ' + item.types.map((t) => t.toUpperCase()).join(', ') + ' file.';
          input.value = '';
          return;
        }
        chosen[kind] = { blob: file, name: file.name };
        $('[data-saved]', box).textContent = 'Chosen: ' + file.name + ' (' + sizeText(file.size) + ')';
        $('[data-saved]', box).classList.remove('is-saved');
      }
      sendButton.hidden = false;
    });

    sendButton.addEventListener('click', async () => {
      const pick = chosen[kind];
      if (!pick || sendButton.getAttribute('aria-disabled') === 'true') return;
      error.textContent = '';
      sendButton.setAttribute('aria-disabled', 'true');
      const label = sendButton.textContent;
      sendButton.textContent = 'Uploading…';
      bar.value = 2;
      barText.textContent = 'Uploading… 0%';
      progress.hidden = false;
      try {
        const data = await upload(kind, pick.blob, pick.name, (part) => {
          bar.value = Math.max(2, Math.round(part * 100));
          barText.textContent = 'Uploading… ' + Math.round(part * 100) + '%';
        });
        delete chosen[kind];
        input.value = '';
        sendButton.hidden = true;
        render(data);
        const title = $('h2', step).textContent;
        say(title + ' saved.');
        $('h2', step).focus();
      } catch (problem) {
        error.textContent = problemText(problem);
      } finally {
        progress.hidden = true;
        sendButton.removeAttribute('aria-disabled');
        sendButton.textContent = label;
      }
    });
  });

  load();
}
