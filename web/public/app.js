// Geotrivia frontend: no framework, no build step. The server owns questions, answers and scores.
const $ = (sel) => document.querySelector(sel);
const MODE_LABELS = { flag: 'Flags', capital: 'Capitals', population: 'Population', currency: 'Currencies', mixed: 'Mixed' };

const state = { player: null, settings: null, game: null, question: null, locked: false };

async function api(path, body) {
  const res = await fetch(`/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(Array.isArray(data.message) ? data.message.join(', ') : data.message || `Request failed (${res.status})`);
  return data;
}

function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  window.scrollTo({ top: 0 });
}

const flagUrl = (code) => `/flags/${code}.svg`;

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c != null));
  return node;
}

// ---------- Start screen ----------

const form = $('#start-form');
const nameInput = $('#name');

function restorePreferences() {
  nameInput.value = localStorage.getItem('geotrivia.name') ?? '';
  const saved = JSON.parse(localStorage.getItem('geotrivia.settings') ?? 'null');
  if (saved) {
    form.querySelector(`input[name=mode][value="${saved.mode}"]`)?.click();
    form.querySelector(`input[name=input][value="${saved.input}"]`)?.click();
  }
  updateInputHint();
  (nameInput.value ? form.querySelector('button[type=submit]') : nameInput).focus();
}

function updateInputHint() {
  const data = new FormData(form);
  $('#input-hint').hidden = !(data.get('input') === 'typing' && ['currency', 'mixed'].includes(data.get('mode')));
}
form.addEventListener('change', updateInputHint);

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  const name = String(data.get('name')).trim();
  if (!name) return nameInput.focus();
  const button = form.querySelector('button[type=submit]');
  button.disabled = true;
  $('#start-error').textContent = '';
  try {
    state.player = await api('/players', { name });
    state.settings = { mode: data.get('mode'), input: data.get('input') };
    localStorage.setItem('geotrivia.name', state.player.name);
    localStorage.setItem('geotrivia.settings', JSON.stringify(state.settings));
    const who = $('#who');
    who.hidden = false;
    who.textContent = state.player.best ? `${state.player.name} · best ${state.player.best}` : state.player.name;
    await startGame();
  } catch (err) {
    $('#start-error').textContent = `Couldn't start: ${err.message}`;
  } finally {
    button.disabled = false;
  }
});

async function startGame() {
  state.game = await api('/games', { playerId: state.player.id, ...state.settings });
  state.game.score = 0;
  $('#score').textContent = '0';
  $('#streak').hidden = true;
  show('game');
  await nextQuestion();
}

// ---------- Game screen ----------

async function nextQuestion() {
  try {
    renderQuestion(await api(`/games/${state.game.id}/next`, {}));
  } catch (err) {
    showFeedback(false, `Connection problem: ${err.message}. Press Next to retry.`);
    $('#next').hidden = false;
    $('#next').onclick = nextQuestion;
  }
}

function renderQuestion(q) {
  state.question = q;
  state.locked = false;
  $('#q-count').textContent = `${q.index} / ${q.total}`;
  $('#progress-bar').style.width = `${((q.index - 1) / q.total) * 100}%`;

  const card = $('.question');
  card.style.animation = 'none';
  void card.offsetWidth; // restart the entrance animation
  card.style.animation = '';

  const flag = $('#q-flag');
  flag.hidden = !q.flag;
  if (q.flag) flag.src = flagUrl(q.flag);
  $('#q-prompt').textContent = q.prompt;
  $('#feedback').hidden = true;
  $('#next').hidden = true;

  const options = $('#q-options');
  options.replaceChildren();
  options.hidden = q.answerType !== 'choice';
  const typed = $('#q-form');
  typed.hidden = q.answerType === 'choice';
  typed.className = 'typed';
  $('#q-hint').textContent = q.answerType === 'number'
    ? 'Any format works: 45000000, 45,000,000, 45m or 1.2 billion. Within ±20% counts.'
    : q.answerType === 'text' ? 'Small typos and accents are forgiven.' : 'Tip: press 1–4 to answer.';

  if (q.answerType === 'choice') {
    q.options.forEach((opt, i) => {
      const button = el('button', { type: 'button', className: opt.flag ? 'option flag-option' : 'option' });
      button.dataset.key = i + 1;
      button.dataset.value = opt.value;
      // Flag options carry no country name in alt text: that would give the answer away.
      button.append(opt.flag ? el('img', { className: 'flag', src: flagUrl(opt.flag), alt: `Flag option ${i + 1}` }) : opt.label);
      button.addEventListener('click', () => submitAnswer(opt.value));
      options.append(button);
    });
    options.querySelector('button').focus();
  } else {
    const input = $('#q-input');
    input.value = '';
    input.disabled = false;
    input.inputMode = q.answerType === 'number' ? 'decimal' : 'text';
    input.placeholder = q.answerType === 'number' ? 'e.g. 12 million' : 'Type your answer';
    input.focus();
  }
}

$('#q-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const value = $('#q-input').value.trim();
  if (value) submitAnswer(value);
});

async function submitAnswer(value) {
  if (state.locked) return;
  state.locked = true;
  const q = state.question;
  let result;
  try {
    result = await api(`/games/${state.game.id}/answer`, { answer: value });
  } catch (err) {
    state.locked = false;
    return showFeedback(false, `Couldn't send your answer: ${err.message}`);
  }

  if (q.answerType === 'choice') {
    for (const button of document.querySelectorAll('.option')) {
      button.disabled = true;
      const opt = q.options[button.dataset.key - 1];
      const isAnswer = q.kind === 'flag' ? opt.value === result.reveal.flag : opt.label === result.reveal.label;
      button.classList.add(isAnswer ? 'right' : opt.value === value ? 'wrong' : 'dim');
    }
  } else {
    $('#q-input').disabled = true;
    $('#q-form').classList.add(result.correct ? 'right' : 'wrong');
  }

  const answerText = q.kind === 'flag' && q.answerType === 'choice' ? `That's ${result.reveal.label}.` : `Answer: ${result.reveal.label}.`;
  showFeedback(result.correct, result.correct ? `Correct! +${result.points}  ·  ${answerText}` : `Not quite. ${answerText}`, result.reveal.flag);

  $('#score').textContent = result.score;
  $('#progress-bar').style.width = `${(result.answered / result.total) * 100}%`;
  const streak = $('#streak');
  streak.hidden = result.streak < 2;
  streak.textContent = `${result.streak} in a row`;
  state.game.result = result;

  const next = $('#next');
  next.hidden = false;
  next.firstChild.textContent = result.finished ? 'See results ' : 'Next ';
  next.onclick = result.finished ? showResult : nextQuestion;
  next.focus();
}

function showFeedback(correct, text, flag) {
  const box = $('#feedback');
  box.hidden = false;
  box.className = `feedback ${correct ? 'right' : 'wrong'}`;
  // Typed flag questions show the flag already; only add it as a reminder for the other kinds.
  box.replaceChildren(flag && state.question?.kind !== 'flag' ? el('img', { className: 'flag', src: flagUrl(flag), alt: '' }) : '', el('span', { textContent: text }));
}

document.addEventListener('keydown', (event) => {
  if (!$('#game').hidden && !state.locked && /^[1-4]$/.test(event.key) && document.activeElement?.tagName !== 'INPUT') {
    document.querySelector(`.option[data-key="${event.key}"]`)?.click();
  }
  if (!$('#result').hidden && event.key === 'Enter' && document.activeElement?.tagName !== 'BUTTON') {
    $('#again').click();
  }
});

// ---------- Result screen ----------

async function showResult() {
  const r = state.game.result;
  const ratio = r.correctCount / r.total;
  $('#r-title').textContent = ratio === 1 ? `Flawless, ${state.player.name}!`
    : ratio >= 0.7 ? `Great job, ${state.player.name}!`
    : ratio >= 0.4 ? `Not bad, ${state.player.name}.`
    : `Keep exploring, ${state.player.name}.`;
  $('#r-score').textContent = r.score;
  $('#r-detail').textContent = `${r.correctCount} of ${r.total} correct · ${MODE_LABELS[state.settings.mode]} · ${state.settings.input === 'typing' ? 'typed' : 'multiple choice'}`;
  if (r.score > state.player.best) state.player.best = r.score;
  $('#who').textContent = `${state.player.name} · best ${state.player.best}`;
  show('result');
  $('#again').focus();
  $('#board-title-2').textContent = `Top ${MODE_LABELS[state.settings.mode]} scores`;
  await loadLeaderboard('#leaderboard-2', state.settings.mode);
}

$('#again').addEventListener('click', () => startGame().catch((err) => alertInline(err)));
$('#change').addEventListener('click', () => {
  show('start');
  loadLeaderboard('#leaderboard');
  form.querySelector('button[type=submit]').focus();
});

function alertInline(err) {
  show('start');
  $('#start-error').textContent = `Couldn't start: ${err.message}`;
}

// ---------- Leaderboard ----------

async function loadLeaderboard(target, mode) {
  const list = $(target);
  try {
    const rows = await api(`/leaderboard${mode ? `?mode=${mode}` : ''}`);
    if (!rows.length) return list.replaceChildren(el('li', { className: 'muted', textContent: 'No games yet. Be the first!' }));
    list.replaceChildren(...rows.map((row) => el('li', { className: row.id === state.game?.id ? 'me' : '' },
      el('span', { className: 'name', textContent: row.name },
        el('span', { className: 'meta', textContent: `${MODE_LABELS[row.mode]} · ${row.correct}/10 · ${row.input === 'typing' ? 'typed' : 'picked'}` })),
      el('span', { className: 'pts', textContent: row.score }))));
  } catch {
    list.replaceChildren(el('li', { className: 'muted', textContent: 'Leaderboard unavailable right now.' }));
  }
}

restorePreferences();
loadLeaderboard('#leaderboard');
