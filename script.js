'use strict';

// CadenceLock stores one timestamp per accepted character. Modifier keys are
// intentionally ignored, so holding Shift does not add a fake timing sample.
const PROFILE_KEY = 'cadencelock.profile.v1';
const HISTORY_KEY = 'cadencelock.history.v1';
const MAX_PASSPHRASE_LENGTH = 64;

const $ = (selector) => document.querySelector(selector);
const enrollForm = $('#enrollForm');
const verifyForm = $('#verifyForm');
const enrollInput = $('#enrollInput');
const verifyInput = $('#verifyInput');
const enrollMessage = $('#enrollMessage');
const verifyMessage = $('#verifyMessage');
const cadenceChart = $('#cadenceChart');

let currentProfile = loadProfile();
let enrollment = { phrase: null, samples: [] };
let enrollTimestamps = [];
let verifyTimestamps = [];
let history = loadHistory();
let latestScore = null;

function safeRead(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.warn(`Could not read ${key} from localStorage.`, error);
    return fallback;
  }
}

function safeWrite(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Could not save ${key} to localStorage.`, error);
    return false;
  }
}

function loadProfile() {
  const saved = safeRead(PROFILE_KEY, null);
  if (!saved || typeof saved.phrase !== 'string' || !Array.isArray(saved.intervals)) return null;
  if (saved.intervals.some((value) => !Number.isFinite(value) || value < 0)) return null;
  if (saved.intervals.length !== Math.max(0, saved.phrase.length - 1)) return null;
  return saved;
}

function loadHistory() {
  const saved = safeRead(HISTORY_KEY, []);
  return Array.isArray(saved) ? saved.slice(0, 5) : [];
}

function getIntervals(timestamps) {
  const deltas = [];
  for (let i = 1; i < timestamps.length; i += 1) {
    deltas.push(timestamps[i] - timestamps[i - 1]);
  }
  return deltas;
}

function setMessage(element, message, type = '') {
  element.textContent = message;
  element.className = `inline-message${type ? ` ${type}` : ''}`;
}

function focusAtEnd(input) {
  const end = input.value.length;
  try { input.setSelectionRange(end, end); } catch (_) { /* Some input modes do not support selection ranges. */ }
}

function clearAttempt(input, timestamps) {
  input.value = '';
  timestamps.length = 0;
  focusAtEnd(input);
}

function attachTimingInput(input, timestamps, onEnter) {
  input.addEventListener('keydown', (event) => {
    // Ignore key-repeat events, including a held Backspace or held character.
    if (event.repeat) {
      event.preventDefault();
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      onEnter();
      return;
    }

    if (event.key === 'Backspace') {
      event.preventDefault();
      if (input.value.length > 0) {
        input.value = input.value.slice(0, -1);
        timestamps.pop(); // Keep one timestamp per character after correction.
      }
      focusAtEnd(input);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      clearAttempt(input, timestamps);
      return;
    }

    // Do not let shortcuts insert/select/delete text behind our timestamp array.
    if (event.ctrlKey || event.metaKey || event.altKey) {
      if (event.key.toLowerCase() === 'v') return; // The paste event below blocks it.
      if (event.key.toLowerCase() === 'c') return;
      event.preventDefault();
      return;
    }

    // A printable character is a single-character KeyboardEvent.key. Shift,
    // CapsLock, arrows and other control keys are not recorded as keystrokes.
    if (event.key.length === 1) {
      event.preventDefault();
      if (input.value.length >= MAX_PASSPHRASE_LENGTH) return;
      input.value += event.key;
      timestamps.push(performance.now());
      focusAtEnd(input);
      return;
    }

    // Prevent cursor movement and deletion paths that could desynchronise data.
    if (['Delete', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
    }
  });

  input.addEventListener('paste', (event) => {
    event.preventDefault();
    const message = input === enrollInput ? enrollMessage : verifyMessage;
    setMessage(message, 'Paste is disabled. Please type each character.', 'error');
  });

  input.addEventListener('drop', (event) => event.preventDefault());
  input.addEventListener('focus', () => focusAtEnd(input));
  input.addEventListener('click', () => focusAtEnd(input));
}

function averageProfiles(samples) {
  if (!samples.length) return [];
  const intervalCount = samples[0].length;
  return Array.from({ length: intervalCount }, (_, index) => {
    const total = samples.reduce((sum, sample) => sum + sample[index], 0);
    return total / samples.length;
  });
}

function updateEnrollmentProgress() {
  const count = enrollment.samples.length;
  $('#enrollCount').textContent = String(count);
  $('#enrollProgress').style.width = `${(count / 3) * 100}%`;
  $('#enrollButtonText').textContent = count === 0 ? 'Record first sample' : `Record sample ${count + 1}`;
  $('#enrollPrompt').textContent = count === 0 ? 'YOUR PASSPHRASE' : 'REPEAT YOUR PASSPHRASE';
  for (let i = 1; i <= 3; i += 1) {
    const chip = $(`#sampleChip${i}`);
    const done = i <= count;
    chip.classList.toggle('done', done);
    chip.querySelector('b').textContent = done ? 'Captured' : 'Waiting';
  }
}

function submitEnrollment() {
  const phrase = enrollInput.value;
  const timestamps = enrollTimestamps.slice();

  if (phrase.trim().length < 2) {
    setMessage(enrollMessage, 'Please type a passphrase with at least 2 characters.', 'error');
    return;
  }
  if (timestamps.length !== phrase.length) {
    setMessage(enrollMessage, 'Keystroke data became inconsistent. Clear the field and try again.', 'error');
    clearAttempt(enrollInput, enrollTimestamps);
    return;
  }
  if (enrollment.phrase !== null && phrase !== enrollment.phrase) {
    setMessage(enrollMessage, 'That phrase does not match sample 1. Type the exact same passphrase.', 'error');
    clearAttempt(enrollInput, enrollTimestamps);
    return;
  }

  if (enrollment.phrase === null) enrollment.phrase = phrase;
  enrollment.samples.push(getIntervals(timestamps));
  const sampleNumber = enrollment.samples.length;
  clearAttempt(enrollInput, enrollTimestamps);
  updateEnrollmentProgress();

  if (sampleNumber < 3) {
    setMessage(enrollMessage, `Sample ${sampleNumber} recorded. Type the same passphrase again for sample ${sampleNumber + 1}.`, 'success');
    return;
  }

  const profile = {
    phrase: enrollment.phrase,
    intervals: averageProfiles(enrollment.samples),
    sampleCount: 3,
    enrolledAt: new Date().toISOString(),
    algorithm: 'strict-millisecond-average-v1'
  };
  const saved = safeWrite(PROFILE_KEY, profile);
  if (!saved) {
    setMessage(enrollMessage, 'Enrollment completed, but this browser could not save localStorage. Check storage permissions.', 'error');
    return;
  }

  currentProfile = profile;
  setMessage(enrollMessage, 'Rhythm saved! Switch to Verify identity to test your new profile.', 'success');
  $('#visualDescription').textContent = `Baseline created from 3 samples · ${profile.intervals.length} timing gaps.`;
  renderCadence(profile.phrase, profile.intervals, profile.intervals, 'baseline');
  updateProfileStatus();
  renderHistory();
}

function calculateSimilarity(expected, actual) {
  if (expected.length !== actual.length) return 0;
  if (expected.length === 0) return 100;

  // Each interval earns 100 × (1 - relative error), floored at zero.
  // Example: expected 200ms vs actual 300ms => 100 × (1 - 100/200) = 50.
  const gapScores = expected.map((target, index) => {
    const safeTarget = Math.max(target, 1);
    const relativeError = Math.abs(actual[index] - target) / safeTarget;
    return Math.max(0, 1 - relativeError) * 100;
  });
  const average = gapScores.reduce((sum, score) => sum + score, 0) / gapScores.length;
  return Math.round(average * 10) / 10;
}

function renderCadence(phrase, expected, actual, type = 'comparison') {
  cadenceChart.replaceChildren();
  if (!expected.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-chart';
    empty.innerHTML = '<div class="empty-wave">⌁</div><span>No timing gaps to display</span><small>Use a passphrase with at least two characters.</small>';
    cadenceChart.append(empty);
    return;
  }

  const maxInterval = Math.max(1, ...expected, ...actual);
  const chars = phrase.split('');
  expected.forEach((expectedMs, index) => {
    const actualMs = actual[index];
    const row = document.createElement('div');
    row.className = 'cadence-row';

    const label = document.createElement('div');
    label.className = 'cadence-label';
    label.textContent = `${chars[index] ?? '·'} → ${chars[index + 1] ?? '·'}`;

    const stack = document.createElement('div');
    stack.className = 'bar-stack';
    const expectedLine = makeBarLine('E', expectedMs, maxInterval, 'expected');
    stack.append(expectedLine);
    if (type !== 'baseline') stack.append(makeBarLine('A', actualMs, maxInterval, 'actual'));

    row.append(label, stack);
    cadenceChart.append(row);
  });
}

function makeBarLine(label, milliseconds, maxInterval, kind) {
  const line = document.createElement('div');
  line.className = 'bar-line';
  const name = document.createElement('span');
  name.className = 'bar-name';
  name.textContent = label;
  const track = document.createElement('div');
  track.className = 'bar-track';
  const fill = document.createElement('div');
  fill.className = `bar-fill ${kind}`;
  fill.style.width = `${Math.max(1.5, (milliseconds / maxInterval) * 100)}%`;
  track.append(fill);
  const value = document.createElement('span');
  value.className = 'bar-value';
  value.textContent = `${Math.round(milliseconds)} ms`;
  line.append(name, track, value);
  return line;
}

function updateScore(score, unlocked, caption) {
  latestScore = score;
  $('#scoreValue').innerHTML = `${score === null ? '--' : score}<small>${score === null ? '' : '%'}</small>`;
  $('#scoreValue').classList.toggle('pass', unlocked === true);
  $('#scoreValue').classList.toggle('fail', unlocked === false);
  $('#scoreCaption').textContent = caption;
}

function submitVerification() {
  if (!currentProfile) {
    setMessage(verifyMessage, 'No saved profile. Complete enrollment first.', 'error');
    return;
  }

  const phrase = verifyInput.value;
  const timestamps = verifyTimestamps.slice();
  if (!phrase) {
    setMessage(verifyMessage, 'Type your enrolled passphrase before verifying.', 'error');
    return;
  }
  if (timestamps.length !== phrase.length) {
    setMessage(verifyMessage, 'Keystroke data became inconsistent. Clear the field and try again.', 'error');
    clearAttempt(verifyInput, verifyTimestamps);
    return;
  }

  if (phrase !== currentProfile.phrase) {
    setMessage(verifyMessage, 'Access denied — the passphrase does not match your enrolled phrase.', 'error');
    updateScore(0, false, 'Passphrase mismatch');
    addHistory(0, false, 'Passphrase mismatch');
    clearAttempt(verifyInput, verifyTimestamps);
    return;
  }

  const actual = getIntervals(timestamps);
  const expected = currentProfile.intervals;
  if (actual.length !== expected.length) {
    setMessage(verifyMessage, 'Access denied — timing sample length did not match the profile.', 'error');
    updateScore(0, false, 'Timing sample mismatch');
    addHistory(0, false, 'Timing sample mismatch');
    clearAttempt(verifyInput, verifyTimestamps);
    return;
  }

  const score = calculateSimilarity(expected, actual);
  const threshold = Number($('#toleranceSlider').value);
  const unlocked = score >= threshold;
  const resultText = unlocked ? 'Access granted — rhythm verified.' : `Access denied — ${score}% is below the ${threshold}% threshold.`;
  setMessage(verifyMessage, resultText, unlocked ? 'success' : 'error');
  updateScore(score, unlocked, unlocked ? 'Rhythm accepted' : `Required: ${threshold}% minimum`);
  $('#visualDescription').textContent = `Expected vs actual timing · ${actual.length} inter-key gaps · ${threshold}% unlock threshold.`;
  renderCadence(phrase, expected, actual);
  addHistory(score, unlocked, `${actual.length} timing gaps · threshold ${threshold}%`);
  clearAttempt(verifyInput, verifyTimestamps);
}

function addHistory(score, unlocked, detail) {
  const item = { at: new Date().toISOString(), score, unlocked, detail };
  history = [item, ...history].slice(0, 5);
  safeWrite(HISTORY_KEY, history);
  renderHistory();
}

function renderHistory() {
  const list = $('#historyList');
  list.replaceChildren();
  $('#historyCount').textContent = `${history.length} / 5`;
  if (!history.length) {
    const empty = document.createElement('p');
    empty.className = 'history-empty';
    empty.textContent = 'Your last five verification attempts will appear here.';
    list.append(empty);
    return;
  }

  history.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'history-item';
    const detail = document.createElement('div');
    const time = document.createElement('div');
    time.className = 'history-time';
    time.textContent = new Date(item.at).toLocaleString();
    const note = document.createElement('div');
    note.className = 'history-detail';
    note.textContent = item.detail;
    detail.append(time, note);
    const score = document.createElement('div');
    score.className = 'history-score';
    score.textContent = `${item.score}%`;
    const result = document.createElement('span');
    result.className = `history-result ${item.unlocked ? 'unlocked' : 'denied'}`;
    result.textContent = item.unlocked ? 'UNLOCKED' : 'DENIED';
    row.append(detail, score, result);
    list.append(row);
  });
}

function updateProfileStatus() {
  const status = $('#profileStatus');
  const button = $('#verifyButton');
  if (currentProfile) {
    status.classList.add('ready');
    status.querySelector('span:last-child').textContent = `Profile ready · ${currentProfile.phrase.length} characters · enrolled from ${currentProfile.sampleCount || 3} samples.`;
    status.querySelector('.status-icon').textContent = '✓';
    $('#verifySubtitle').textContent = 'Type your enrolled passphrase with your usual rhythm.';
    button.disabled = false;
  } else {
    status.classList.remove('ready');
    status.querySelector('span:last-child').textContent = 'No rhythm profile found. Complete enrollment first.';
    status.querySelector('.status-icon').textContent = '!';
    $('#verifySubtitle').textContent = 'Enroll a passphrase before attempting verification.';
    button.disabled = true;
  }
}

function switchMode(mode) {
  const isEnroll = mode === 'enroll';
  $('#enrollPanel').hidden = !isEnroll;
  $('#verifyPanel').hidden = isEnroll;
  $('#enrollPanel').classList.toggle('hidden', !isEnroll);
  $('#verifyPanel').classList.toggle('hidden', isEnroll);
  $('#enrollTab').classList.toggle('active', isEnroll);
  $('#verifyTab').classList.toggle('active', !isEnroll);
  $('#enrollTab').setAttribute('aria-selected', String(isEnroll));
  $('#verifyTab').setAttribute('aria-selected', String(!isEnroll));
  if (!isEnroll) updateProfileStatus();
}

function resetEnrollment() {
  enrollment = { phrase: null, samples: [] };
  clearAttempt(enrollInput, enrollTimestamps);
  updateEnrollmentProgress();
  setMessage(enrollMessage, 'Enrollment progress cleared. Your previously saved profile is unchanged.');
}

function deleteProfile() {
  try { localStorage.removeItem(PROFILE_KEY); } catch (error) { console.warn('Could not remove profile.', error); }
  currentProfile = null;
  verifyTimestamps.length = 0;
  verifyInput.value = '';
  updateProfileStatus();
  updateScore(null, null, 'No attempt yet');
  cadenceChart.innerHTML = '<div class="empty-chart"><div class="empty-wave">⌁</div><span>Waiting for keystroke data</span><small>Record an enrollment sample to begin.</small></div>';
  $('#visualDescription').textContent = 'Your rhythm profile will appear here after enrollment.';
  setMessage(verifyMessage, 'Saved rhythm profile deleted.');
}

// Attach independent timestamp arrays to enrollment and verification inputs.
attachTimingInput(enrollInput, enrollTimestamps, () => enrollForm.requestSubmit());
attachTimingInput(verifyInput, verifyTimestamps, () => verifyForm.requestSubmit());

enrollForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitEnrollment();
});
verifyForm.addEventListener('submit', (event) => {
  event.preventDefault();
  submitVerification();
});

$('#resetEnrollButton').addEventListener('click', resetEnrollment);
$('#clearVerifyButton').addEventListener('click', () => {
  clearAttempt(verifyInput, verifyTimestamps);
  setMessage(verifyMessage, 'Input cleared. Your saved rhythm profile is unchanged.');
});
$('#deleteProfileButton').addEventListener('click', deleteProfile);
$('#enrollTab').addEventListener('click', () => switchMode('enroll'));
$('#verifyTab').addEventListener('click', () => switchMode('verify'));

$('#toleranceSlider').addEventListener('input', (event) => {
  const value = Number(event.target.value);
  $('#toleranceValue').textContent = `${value}%`;
  const percent = ((value - 50) / 50) * 100;
  event.target.style.background = `linear-gradient(90deg, var(--lime) 0%, var(--lime) ${percent}%, #33405b ${percent}%, #33405b 100%)`;
  if (latestScore !== null) {
    const passes = latestScore >= value;
    $('#scoreCaption').textContent = passes ? `Meets ${value}% threshold` : `Below ${value}% threshold`;
  }
});

// Initial UI state.
updateEnrollmentProgress();
updateProfileStatus();
renderHistory();
$('#toleranceSlider').dispatchEvent(new Event('input'));
if (currentProfile) {
  $('#visualDescription').textContent = `Saved baseline loaded · ${currentProfile.intervals.length} timing gaps.`;
  renderCadence(currentProfile.phrase, currentProfile.intervals, currentProfile.intervals, 'baseline');
}
