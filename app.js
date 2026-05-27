let data = null;
let subject = '';
let questions = [];
let idx = 0;
let score = 0;
let answered = false;
let currentAnswerCorrect = false;
let examMode = false;
let answerLog = [];
let examAnswers = [];
let visitedSet = new Set();
let timerInterval = null;
let timerSeconds = 0;
let currentProfile = null;
let selectedTopic = null;

const STORAGE_KEY = 'seag_profiles';
const PRACTICE_SIZE = 10;
const devMode = new URLSearchParams(window.location.search).get('dev') === 'true';
if (devMode) document.getElementById('dev-panel').style.display = '';

initApp();

fetch('./questions.json')
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(json => {
    data = json;
    document.getElementById('btn-english').disabled = false;
    document.getElementById('btn-maths').disabled = false;
    document.getElementById('btn-exam').disabled = false;
    document.getElementById('btn-topic-english').disabled = false;
    document.getElementById('btn-topic-maths').disabled = false;
    document.getElementById('loading-note').textContent = '';
  })
  .catch(() => {
    document.getElementById('loading-note').textContent =
      'Could not load questions. Please refresh the page.';
    document.getElementById('loading-note').style.color = '#dc2626';
  });

function showScreen(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  window.scrollTo(0, 0);
  document.getElementById('review-sticky-bar').style.display =
    id === 'screen-review' ? 'block' : 'none';
}

function startQuiz(subj) {
  examMode = false;
  selectedTopic = null;
  answerLog = [];
  examAnswers = [];
  visitedSet = new Set();
  stopTimer();
  document.getElementById('exam-bar').style.display = 'none';
  document.getElementById('exam-nav').style.display = 'none';
  document.getElementById('progress-wrap').style.display = '';
  document.getElementById('exam-segs').style.display = 'none';
  subject = subj;
  questions = selectPracticeQuestions(subj, PRACTICE_SIZE);
  idx = 0;
  score = 0;
  showScreen('screen-quiz');
  renderQuestion();
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function selectPracticeQuestions(subj, n) {
  const pool = data.questions.filter(q => q.subject === subj);
  if (pool.length <= n) return shuffle(pool);

  // Group by topic; shuffle topic order so which topics get picked varies each session
  const topicMap = {};
  pool.forEach(q => {
    const t = q.topic || 'general';
    if (!topicMap[t]) topicMap[t] = [];
    topicMap[t].push(q);
  });
  const topics = shuffle(Object.keys(topicMap));
  const numTopics = topics.length;
  const maxPerTopic = numTopics < 5 ? Infinity : 2;

  // Distribute n slots as evenly as possible across topics
  const base = Math.floor(n / numTopics);
  const extra = n % numTopics;
  const alloc = {};
  topics.forEach((t, i) => {
    alloc[t] = Math.min(base + (i < extra ? 1 : 0), maxPerTopic, topicMap[t].length);
  });

  // Redistribute slots freed up by under-stocked topics
  let deficit = n - Object.values(alloc).reduce((a, b) => a + b, 0);
  while (deficit > 0) {
    let progress = false;
    for (const t of topics) {
      if (deficit <= 0) break;
      const cap = Math.min(topicMap[t].length, maxPerTopic) - alloc[t];
      if (cap > 0) { alloc[t]++; deficit--; progress = true; }
    }
    if (!progress) break;
  }

  const selected = [];
  topics.forEach(t => shuffle(topicMap[t]).slice(0, alloc[t]).forEach(q => selected.push(q)));
  return shuffle(selected);
}

function renderQuestion() {
  answered = false;
  currentAnswerCorrect = false;
  const q = questions[idx];
  const total = questions.length;

  // Progress bar / exam segments
  if (examMode) {
    document.getElementById('progress-wrap').style.display = 'none';
    document.getElementById('exam-segs').style.display = 'flex';
    visitedSet.add(idx);
    updateExamProgress();
  } else {
    document.getElementById('progress-wrap').style.display = '';
    document.getElementById('exam-segs').style.display = 'none';
    document.getElementById('progress-fill').style.width = `${(idx / total) * 100}%`;
  }
  document.getElementById('q-counter').textContent = `Question ${idx + 1} of ${total}`;
  document.getElementById('topic-badge').textContent = q.topic || q.subject;
  const devQid = document.getElementById('dev-qid');
  devQid.textContent = devMode ? `ID: ${q.id}` : '';
  devQid.style.display = devMode ? '' : 'none';

  const sessionLabel = document.getElementById('session-label');
  if (examMode) {
    sessionLabel.textContent = '';
  } else {
    sessionLabel.textContent = selectedTopic
      ? `Topic: ${humaniseTopic(selectedTopic)}`
      : 'Topic: Random Mix';
  }

  // Passage
  const passageArea = document.getElementById('passage-area');
  if (q.passageId && data.passages) {
    const p = data.passages.find(p => p.id === q.passageId);
    if (p) {
      passageArea.innerHTML =
        `<div class="passage-box">` +
          `<div class="passage-label">${esc(p.title)}</div>` +
          `<div>${esc(p.text)}</div>` +
        `</div>`;
    } else {
      passageArea.innerHTML = '';
    }
  } else {
    passageArea.innerHTML = '';
  }

  document.getElementById('chart-area').innerHTML =
    q.chartData ? `<div class="chart-container">${renderChart(q.chartData)}</div>` : '';

  document.getElementById('question-text').textContent = q.question;
  document.getElementById('feedback-area').innerHTML = '';
  document.getElementById('btn-next').style.display = 'none';

  // Answer area
  const area = document.getElementById('answer-area');
  if (q.type === 'multiple-choice') {
    area.innerHTML =
      `<div class="options">` +
      q.options.map(opt =>
        `<button class="btn-option" data-letter="${opt[0]}" onclick="handleMC(this)">${esc(opt)}</button>`
      ).join('') +
      `</div>`;
    if (examMode && examAnswers[idx] && examAnswers[idx].type === 'mc') {
      const restoredBtn = area.querySelector(`[data-letter="${examAnswers[idx].letter}"]`);
      if (restoredBtn) restoredBtn.classList.add('selected');
    }
  } else {
    if (examMode) {
      area.innerHTML =
        `<div class="fr-wrap">` +
          `<textarea class="fr-input" id="fr-input" placeholder="Type your answer here…" rows="3"></textarea>` +
        `</div>`;
      if (examAnswers[idx] && examAnswers[idx].type === 'fr') {
        document.getElementById('fr-input').value = examAnswers[idx].value;
      }
    } else {
      area.innerHTML =
        `<div class="fr-wrap">` +
          `<textarea class="fr-input" id="fr-input" placeholder="Type your answer here…" rows="3"></textarea>` +
          `<button class="btn-primary" id="btn-submit" style="margin-top:0" onclick="handleFR()">Submit Answer</button>` +
        `</div>`;
    }
  }

  // Restore previously answered state in practice mode
  if (!examMode && answerLog[idx]) {
    const entry = answerLog[idx];
    answered = true;
    currentAnswerCorrect = entry.isCorrect;
    if (q.type === 'multiple-choice') {
      area.querySelectorAll('.btn-option').forEach(b => {
        b.disabled = true;
        if (b.dataset.letter === q.correctAnswer) b.classList.add('correct');
      });
      const wrongBtn = area.querySelector(`[data-letter="${entry.userAnswer[0]}"]`);
      if (wrongBtn && entry.userAnswer[0] !== q.correctAnswer) wrongBtn.classList.add('incorrect');
    } else {
      const input = document.getElementById('fr-input');
      if (input) { input.value = entry.userAnswer; input.disabled = true; }
      document.getElementById('btn-submit').disabled = true;
    }
    const modelAns = (q.type !== 'multiple-choice' && !entry.isCorrect) ? q.correctAnswer : null;
    showFeedback(entry.isCorrect, modelAns, q.explanation);
    revealNext();
  }

  // Navigation buttons
  const examNav = document.getElementById('exam-nav');
  const btnNextExam = document.getElementById('btn-next-exam');
  examNav.style.display = 'flex';
  document.getElementById('btn-prev').disabled = idx === 0;
  if (examMode) {
    btnNextExam.style.display = '';
    btnNextExam.textContent = idx === questions.length - 1 ? 'See Results' : 'Next →';
  } else {
    btnNextExam.style.display = 'none';
  }
}

function handleMC(btn) {
  const selected = btn.dataset.letter;

  if (examMode) {
    btn.closest('.options').querySelectorAll('.btn-option').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    examAnswers[idx] = { type: 'mc', letter: selected };
    updateExamProgress();
    return;
  }

  if (answered) return;
  answered = true;
  const q = questions[idx];
  const correct = q.correctAnswer;
  btn.closest('.options').querySelectorAll('.btn-option').forEach(b => {
    b.disabled = true;
    if (b.dataset.letter === correct) b.classList.add('correct');
  });
  if (selected !== correct) btn.classList.add('incorrect');
  currentAnswerCorrect = selected === correct;
  if (currentAnswerCorrect) score++;
  answerLog[idx] = {
    q,
    userAnswer: q.options.find(o => o[0] === selected) || selected,
    isCorrect: currentAnswerCorrect
  };
  showFeedback(currentAnswerCorrect, null, q.explanation);
  revealNext();
}

function handleFR() {
  if (answered) return;
  const q = questions[idx];
  const input = document.getElementById('fr-input');
  const userVal = input.value.trim();
  if (!userVal) return;

  answered = true;
  input.disabled = true;
  document.getElementById('btn-submit').disabled = true;

  currentAnswerCorrect = matchFreeResponse(userVal, q.correctAnswer, q.topic);
  if (currentAnswerCorrect) score++;
  answerLog[idx] = { q, userAnswer: userVal, isCorrect: currentAnswerCorrect };

  if (!examMode) {
    showFeedback(currentAnswerCorrect, currentAnswerCorrect ? null : q.correctAnswer, q.explanation);
  }
  revealNext();
}

function matchFreeResponse(userAnswer, correctAnswer, topic) {
  const norm = s => s.toLowerCase().trim().replace(/[.,!?;:'"()\-]/g, '').replace(/\s+/g, ' ');
  const u = norm(userAnswer);
  const c = norm(correctAnswer);

  // Short answers (numbers, single phrases): direct contains check
  if (c.length <= 20) return u.includes(c) || u.replace(/\s/g, '') === c.replace(/\s/g, '');

  if (topic === 'grammar') {
    // Strict: every word in the correct answer must appear in the student's answer.
    // Word forms must match exactly — "shout" does not satisfy "shouted".
    const correctWords = new Set(c.split(' '));
    const studentWords = new Set(u.split(' '));
    return [...correctWords].every(w => studentWords.has(w));
  }

  // All other topics: check that ≥70% of significant words appear in the student's answer
  const keyWords = c.split(' ').filter(w => w.length >= 4);
  const matches = keyWords.filter(w => u.includes(w)).length;
  return matches >= Math.ceil(keyWords.length * 0.7);
}

function showFeedback(isCorrect, modelAnswer, explanation) {
  const area = document.getElementById('feedback-area');
  let html = `<div class="feedback-pill ${isCorrect ? 'correct' : 'incorrect'}">${isCorrect ? '✓ Correct!' : '✗ Incorrect'}</div>`;
  if (modelAnswer) {
    html += `<p class="model-answer"><strong>Model answer:</strong> ${esc(modelAnswer)}</p>`;
  }
  if (explanation) {
    html += `<div class="explanation"><strong>Explanation:</strong> ${esc(explanation)}</div>`;
  }
  html += `<button class="btn-retry" onclick="retryQuestion()">&#8635; Try this question again</button>`;
  area.innerHTML = html;
}

function retryQuestion() {
  if (currentAnswerCorrect) score--;
  delete answerLog[idx];
  renderQuestion();
}

function revealNext() {
  const btnNext = document.getElementById('btn-next');
  const isLast = idx === questions.length - 1;
  btnNext.textContent = isLast ? 'See Results' : 'Next Question →';
  btnNext.style.display = 'block';
}

function nextQuestion() {
  idx++;
  if (idx >= questions.length) showResults();
  else renderQuestion();
}

function showResults() {
  stopTimer();
  const total = questions.length;
  const pct = Math.round((score / total) * 100);

  document.getElementById('score-big').textContent = `${score} / ${total}`;
  document.getElementById('score-pct').textContent = `${pct}%`;

  let msg;
  if      (pct >= 90) msg = 'Outstanding! You\'re exam ready!';
  else if (pct >= 70) msg = 'Great work! Keep practising!';
  else if (pct >= 50) msg = 'Good effort! Review your weak areas.';
  else                msg = 'Keep going! Practice makes perfect.';
  document.getElementById('result-msg').textContent = msg;

  const noteEl = document.getElementById('topic-complete-note');
  if (!examMode && selectedTopic && questions.length < 10) {
    noteEl.textContent = `You completed all ${questions.length} questions in this topic.`;
    noteEl.style.display = '';
  } else {
    noteEl.style.display = 'none';
  }

  document.getElementById('progress-fill').style.width = '100%';
  buildTopicBreakdown();
  saveCurrentResult();
  showScreen('screen-results');
}

function jumpToQuestion() {
  const id = parseInt(document.getElementById('dev-q-input').value, 10);
  const target = data && data.questions.find(q => q.id === id);
  if (!target) { alert(`Question ID ${id} not found.`); return; }

  subject = target.subject;
  // All questions for this subject sorted by ID, starting from the target
  const sorted = data.questions.filter(q => q.subject === subject).sort((a, b) => a.id - b.id);
  const startIdx = sorted.findIndex(q => q.id === id);
  questions = sorted.slice(startIdx);
  idx = 0;
  score = 0;
  showScreen('screen-quiz');
  renderQuestion();
}

function startExam() {
  const MAX = 28;
  const engQs  = shuffle(data.questions.filter(q => q.subject === 'english')).slice(0, MAX);
  const mathQs = shuffle(data.questions.filter(q => q.subject === 'maths')).slice(0, MAX);
  examMode = true;
  selectedTopic = null;
  answerLog = [];
  examAnswers = [];
  visitedSet = new Set();
  stopTimer();
  subject = 'exam';
  questions = [...engQs, ...mathQs];
  idx = 0;
  score = 0;
  document.getElementById('exam-bar').style.display = 'flex';
  showScreen('screen-quiz');
  renderQuestion();
  startTimer(60 * 60);
}

function startTimer(seconds) {
  timerSeconds = seconds;
  updateTimerDisplay();
  timerInterval = setInterval(() => {
    timerSeconds--;
    updateTimerDisplay();
    if (timerSeconds <= 0) { saveExamFR(); finaliseExam(); }
  }, 1000);
}

function stopTimer() {
  if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}

function updateTimerDisplay() {
  const el = document.getElementById('exam-timer');
  if (!el) return;
  const m = Math.floor(timerSeconds / 60).toString().padStart(2, '0');
  const s = (timerSeconds % 60).toString().padStart(2, '0');
  el.textContent = `${m}:${s}`;
  el.classList.toggle('urgent', timerSeconds > 0 && timerSeconds <= 300);
}

function buildTopicBreakdown() {
  const map = {};
  answerLog.forEach(entry => {
    if (!entry) return;
    const t = entry.q.topic || entry.q.subject;
    if (!map[t]) map[t] = { c: 0, n: 0 };
    map[t].n++;
    if (entry.isCorrect) map[t].c++;
  });

  const main = [], other = { c: 0, n: 0 };
  Object.entries(map).forEach(([name, d]) => {
    if (d.n >= 2) main.push([name, d]);
    else { other.c += d.c; other.n += d.n; }
  });
  main.sort((a, b) => (a[1].c / a[1].n) - (b[1].c / b[1].n));
  if (other.n > 0) main.push(['Other', other]);

  const el = document.getElementById('topic-breakdown');
  if (!el || main.length === 0) { if (el) el.innerHTML = ''; return; }

  el.innerHTML = '<h3 class="breakdown-heading">Topic Breakdown</h3>'
    + main.map(([name, { c, n }]) => {
        const pct = Math.round(c / n * 100);
        const colour = pct >= 70 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#ef4444';
        return `<div class="topic-row">
          <div class="topic-info">
            <span class="topic-name">${esc(humaniseTopic(name))}</span>
            <span class="topic-score">${c} / ${n}</span>
          </div>
          <div class="topic-bar-bg">
            <div class="topic-bar-fill" style="width:${pct}%;background:${colour}"></div>
          </div>
        </div>`;
      }).join('');
}

function humaniseTopic(t) {
  if (t.startsWith('data-handling-')) {
    const sub = t.slice('data-handling-'.length);
    if (sub === 'general') return 'Data Handling — General';
    return 'Data Handling — ' + sub.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }
  return t.split(/[-_\s]+/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

function getTopicDisplayKey(q) {
  const t = q.topic || q.subject;
  if (t === 'data-handling') {
    const ct = q.chartData && q.chartData.type;
    return ct ? `data-handling-${ct}` : 'data-handling-general';
  }
  return t;
}

function showTopicSelect(subj) {
  const pool = data.questions.filter(q => q.subject === subj);
  const topicCounts = {};
  pool.forEach(q => {
    const key = getTopicDisplayKey(q);
    topicCounts[key] = (topicCounts[key] || 0) + 1;
  });
  const topics = Object.entries(topicCounts)
    .map(([key, count]) => ({ key, label: humaniseTopic(key), count }))
    .sort((a, b) => a.label.localeCompare(b.label));

  document.getElementById('topic-select-sub').textContent =
    subj.charAt(0).toUpperCase() + subj.slice(1);

  const grid = document.getElementById('topic-grid');
  grid.innerHTML = topics.map(({ key, label, count }) =>
    `<button class="btn-topic" data-subj="${esc(subj)}" data-key="${esc(key)}">` +
      `<span class="topic-btn-name">${esc(label)}</span>` +
      `<span class="topic-btn-count">${count}</span>` +
    `</button>`
  ).join('');
  grid.querySelectorAll('.btn-topic').forEach(btn =>
    btn.addEventListener('click', () => startTopicSession(btn.dataset.subj, btn.dataset.key))
  );

  showScreen('screen-topic-select');
}

function startTopicSession(subj, topicKey) {
  examMode = false;
  selectedTopic = topicKey;
  answerLog = [];
  examAnswers = [];
  visitedSet = new Set();
  stopTimer();
  document.getElementById('exam-bar').style.display = 'none';
  document.getElementById('exam-nav').style.display = 'none';
  document.getElementById('progress-wrap').style.display = '';
  document.getElementById('exam-segs').style.display = 'none';
  subject = subj;
  const pool = data.questions.filter(q => q.subject === subj && getTopicDisplayKey(q) === topicKey);
  questions = shuffle(pool).slice(0, 10);
  idx = 0;
  score = 0;
  showScreen('screen-quiz');
  renderQuestion();
}

function buildReviewScreen() {
  const list = document.getElementById('review-list');
  list.innerHTML = questions.map((q, i) => {
    const entry = answerLog[i];
    let h = `<div class="review-item-card">`;

    // Header row
    h += `<div class="review-meta">
      <span class="review-qnum">Q${i + 1}</span>
      <span class="topic-badge">${esc(q.topic || q.subject)}</span>`;
    if (!entry) {
      h += `<span style="font-size:0.75rem;color:#94a3b8;font-weight:600">Not answered</span>`;
    } else {
      h += entry.isCorrect
        ? `<span class="feedback-pill correct" style="font-size:0.73rem;padding:0.18rem 0.6rem">&#10003; Correct</span>`
        : `<span class="feedback-pill incorrect" style="font-size:0.73rem;padding:0.18rem 0.6rem">&#10007; Incorrect</span>`;
    }
    h += `</div>`;

    // Passage
    if (q.passageId && data.passages) {
      const p = data.passages.find(p => p.id === q.passageId);
      if (p) h += `<div class="passage-box"><div class="passage-label">${esc(p.title)}</div><div>${esc(p.text)}</div></div>`;
    }

    // Chart
    if (q.chartData) h += `<div class="chart-container">${renderChart(q.chartData)}</div>`;

    // Question text
    h += `<p class="review-question">${esc(q.question)}</p>`;

    if (!entry) {
      h += `<div class="review-answer" style="background:#f8fafc;border-left:3px solid #e2e8f0;color:#94a3b8">Not answered</div>`;
    } else {
      h += `<div class="review-answer ${entry.isCorrect ? 'correct' : 'incorrect'}"><strong>Your answer:</strong> ${esc(entry.userAnswer)}</div>`;

      // Correct answer (always shown)
      const correctDisplay = q.type === 'multiple-choice'
        ? (q.options.find(o => o[0] === q.correctAnswer) || q.correctAnswer)
        : q.correctAnswer;
      h += `<div class="review-correct-answer"><strong>Correct answer:</strong> ${esc(correctDisplay)}</div>`;

      if (q.explanation) h += `<div class="explanation" style="margin-top:0.4rem"><strong>Explanation:</strong> ${esc(q.explanation)}</div>`;
    }

    return h + '</div>';
  }).join('');

  showScreen('screen-review');
}

function quitQuiz() {
  if (idx > 0 || answered) {
    if (!confirm('Are you sure you want to quit? Your progress will be lost.')) return;
  }
  stopTimer();
  goHome();
}

function saveExamFR() {
  if (!examMode) return;
  const q = questions[idx];
  if (q && q.type !== 'multiple-choice') {
    const input = document.getElementById('fr-input');
    if (input && input.value.trim()) {
      examAnswers[idx] = { type: 'fr', value: input.value.trim() };
    }
  }
}

function prevQuestion() {
  if (examMode) saveExamFR();
  if (idx > 0) { idx--; renderQuestion(); }
}

function examPrev() { prevQuestion(); }

function examNext() {
  saveExamFR();
  if (idx === questions.length - 1) {
    finaliseExam();
  } else {
    idx++;
    renderQuestion();
  }
}

function finaliseExam() {
  stopTimer();
  score = 0;
  answerLog = [];
  questions.forEach((q, i) => {
    const ans = examAnswers[i];
    if (!ans) { answerLog[i] = null; return; }
    if (ans.type === 'mc') {
      const isCorrect = ans.letter === q.correctAnswer;
      if (isCorrect) score++;
      answerLog[i] = {
        q,
        userAnswer: q.options.find(o => o[0] === ans.letter) || ans.letter,
        isCorrect
      };
    } else {
      const isCorrect = matchFreeResponse(ans.value, q.correctAnswer, q.topic);
      if (isCorrect) score++;
      answerLog[i] = { q, userAnswer: ans.value, isCorrect };
    }
  });
  showResults();
}

function updateExamProgress() {
  const segs = document.getElementById('exam-segs');
  if (!segs) return;
  const total = questions.length;
  segs.innerHTML = '';
  for (let i = 0; i < total; i++) {
    const seg = document.createElement('div');
    seg.className = 'exam-seg';
    if (examAnswers[i]) seg.classList.add('ans');
    else if (visitedSet.has(i)) seg.classList.add('vis');
    if (i === idx) seg.classList.add('cur');
    segs.appendChild(seg);
  }
}

function tryAgain() {
  if (examMode) startExam();
  else if (selectedTopic) startTopicSession(subject, selectedTopic);
  else startQuiz(subject);
}
function goHome()   { showScreen('screen-home'); }

// ── Profile system ──────────────────────────────────────────

function loadProfiles() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
  catch { return []; }
}

function saveProfiles(profiles) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(profiles));
}

function initApp() {
  const profiles = loadProfiles();
  if (profiles.length === 0) {
    document.getElementById('btn-back-to-profiles').style.display = 'none';
    showScreen('screen-profile-create');
  } else {
    renderProfileSelect();
    showScreen('screen-profile-select');
  }
}

function renderProfileSelect() {
  const profiles = loadProfiles();
  const grid = document.getElementById('profile-list');
  grid.innerHTML = profiles.map(p =>
    `<div class="profile-entry">
      <button class="btn-profile" data-id="${esc(p.id)}">${esc(p.name)}</button>
      <button class="btn-profile-del" data-id="${esc(p.id)}" data-name="${esc(p.name)}" title="Delete profile">&#10005;</button>
    </div>`
  ).join('');
  grid.querySelectorAll('.btn-profile').forEach(btn =>
    btn.addEventListener('click', () => selectProfile(btn.dataset.id))
  );
  grid.querySelectorAll('.btn-profile-del').forEach(btn =>
    btn.addEventListener('click', () => confirmDeleteProfile(btn.dataset.id, btn.dataset.name))
  );
  document.getElementById('btn-new-profile').style.display =
    profiles.length >= 6 ? 'none' : '';
}

function selectProfile(id) {
  const profile = loadProfiles().find(p => p.id === id);
  if (!profile) return;
  currentProfile = profile;
  updateProfileBadge();
  showScreen('screen-home');
}

function updateProfileBadge() {
  const name = currentProfile ? currentProfile.name : '';
  document.getElementById('profile-badge-home').textContent = name;
  document.getElementById('profile-badge-quiz').textContent = name;
}

function showCreateProfile() {
  document.getElementById('btn-back-to-profiles').style.display = '';
  document.getElementById('profile-name-input').value = '';
  showScreen('screen-profile-create');
}

function createProfile() {
  const input = document.getElementById('profile-name-input');
  const name = input.value.trim();
  if (!name) { input.focus(); return; }
  const profiles = loadProfiles();
  if (profiles.length >= 6) return;
  const profile = { id: Date.now().toString(), name, history: [] };
  profiles.push(profile);
  saveProfiles(profiles);
  currentProfile = profile;
  updateProfileBadge();
  showScreen('screen-home');
}

function confirmDeleteProfile(id, name) {
  if (!confirm(`Delete ${name}? All progress will be lost.`)) return;
  const profiles = loadProfiles().filter(p => p.id !== id);
  saveProfiles(profiles);
  if (profiles.length === 0) {
    document.getElementById('btn-back-to-profiles').style.display = 'none';
    showScreen('screen-profile-create');
  } else {
    renderProfileSelect();
  }
}

function saveCurrentResult() {
  if (!currentProfile) return;
  const map = {};
  answerLog.forEach(entry => {
    if (!entry) return;
    const t = humaniseTopic(entry.q.topic || entry.q.subject);
    if (!map[t]) map[t] = { c: 0, n: 0 };
    map[t].n++;
    if (entry.isCorrect) map[t].c++;
  });
  const topicBreakdown = {};
  Object.entries(map).forEach(([t, { c, n }]) => { topicBreakdown[t] = `${c}/${n}`; });

  const result = {
    date: new Date().toISOString().slice(0, 10),
    mode: examMode ? 'exam' : 'practice',
    subject: examMode ? 'both' : subject,
    score,
    total: questions.length,
    topicBreakdown
  };

  const profiles = loadProfiles();
  const profile = profiles.find(p => p.id === currentProfile.id);
  if (!profile) return;
  profile.history.unshift(result);
  saveProfiles(profiles);
  currentProfile = { ...currentProfile, history: profile.history };
}

function showHistory() {
  const profiles = loadProfiles();
  const profile = currentProfile && profiles.find(p => p.id === currentProfile.id);
  const recent = ((profile && profile.history) || []).slice(0, 10);

  const list = document.getElementById('history-list');
  if (recent.length === 0) {
    list.innerHTML = '<p class="history-empty">No results yet. Complete a quiz to see your progress here!</p>';
  } else {
    list.innerHTML = recent.map(r => {
      const pct = Math.round(r.score / r.total * 100);
      const colour = pct >= 70 ? '#22c55e' : pct >= 50 ? '#f59e0b' : '#ef4444';
      const subj = r.subject === 'both' ? 'Both' : r.subject.charAt(0).toUpperCase() + r.subject.slice(1);
      const modeLabel = r.mode === 'exam' ? 'Exam' : `Practice · ${subj}`;
      return `<div class="history-entry">
        <div class="history-meta">
          <span class="history-date">${r.date}</span>
          <span class="history-mode">${modeLabel}</span>
          <span class="history-score">${r.score}/${r.total} · ${pct}%</span>
        </div>
        <div class="history-bar-bg">
          <div class="history-bar-fill" style="width:${pct}%;background:${colour}"></div>
        </div>
      </div>`;
    }).join('');
  }

  showScreen('screen-history');
}

// ── Chart rendering ──────────────────────────────────────────
function renderChart(cd) {
  if (!cd || !cd.type) return '';
  if (cd.type === 'bar-chart')        return barChart(cd);
  if (cd.type === 'line-graph')       return lineGraph(cd);
  if (cd.type === 'venn-diagram')     return vennDiagram(cd);
  if (cd.type === 'pie-chart')        return pieChart(cd);
  if (cd.type === 'frequency-table')  return frequencyTable(cd);
  if (cd.type === 'timetable')        return timetable(cd);
  if (cd.type === 'coordinates')      return coordinatesChart(cd);
  if (cd.type === 'two-way-table')    return twoWayTable(cd);
  return '';
}

function niceAxisMax(maxVal) {
  if (!maxVal || maxVal <= 0) return 10;
  const target = maxVal * 1.25;
  const mag = Math.pow(10, Math.floor(Math.log10(target)));
  const step = mag >= 10 ? mag / 2 : mag;
  return Math.ceil(target / step) * step;
}

function barChart(d) {
  const W = 500, H = 280;
  const mt = 38, mr = 25, mb = 58, ml = 52;
  const cw = W - ml - mr, ch = H - mt - mb;
  const n = d.labels.length;
  const yMax = niceAxisMax(Math.max(...d.values));
  const TICKS = 5, yStep = yMax / TICKS;
  const ff = 'font-family="system-ui,-apple-system,sans-serif"';
  const gw = cw / n;
  const bw = Math.min(gw * 0.55, 60);
  const X  = i => ml + i * gw + (gw - bw) / 2;
  const Y  = v => mt + ch - (v / yMax) * ch;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;

  if (d.title) s += `<text x="${W/2}" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b" ${ff}>${esc(d.title)}</text>`;

  // Grid lines + y-axis tick labels
  for (let i = 0; i <= TICKS; i++) {
    const v = yStep * i, y = Y(v);
    s += `<line x1="${ml}" y1="${y}" x2="${ml+cw}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`;
    s += `<text x="${ml-7}" y="${y+4}" text-anchor="end" font-size="11" fill="#94a3b8" ${ff}>${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
  }

  // Axes
  s += `<line x1="${ml}" y1="${mt}" x2="${ml}" y2="${mt+ch}" stroke="#cbd5e1" stroke-width="1.5"/>`;
  s += `<line x1="${ml}" y1="${mt+ch}" x2="${ml+cw}" y2="${mt+ch}" stroke="#cbd5e1" stroke-width="1.5"/>`;

  // Axis labels
  if (d.yLabel) s += `<text x="13" y="${mt+ch/2}" text-anchor="middle" font-size="12" fill="#64748b" ${ff} transform="rotate(-90,13,${mt+ch/2})">${esc(d.yLabel)}</text>`;
  if (d.xLabel) s += `<text x="${ml+cw/2}" y="${H-3}" text-anchor="middle" font-size="12" fill="#64748b" ${ff}>${esc(d.xLabel)}</text>`;

  // Bars
  d.values.forEach((v, i) => {
    const x = X(i), y = Y(v), h = mt + ch - y;
    s += `<rect x="${x}" y="${y}" width="${bw}" height="${h}" fill="#4A90D9" rx="3"/>`;
    s += `<text x="${x+bw/2}" y="${y-5}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" ${ff}>${v}</text>`;
    s += `<text x="${x+bw/2}" y="${mt+ch+16}" text-anchor="middle" font-size="11" fill="#64748b" ${ff}>${esc(d.labels[i])}</text>`;
  });

  return s + '</svg>';
}

function lineGraph(d) {
  const W = 500, H = 280;
  const mt = 38, mr = 25, mb = 58, ml = 52;
  const cw = W - ml - mr, ch = H - mt - mb;
  const n = d.labels.length;
  const yMax = niceAxisMax(Math.max(...d.values));
  const TICKS = 5, yStep = yMax / TICKS;
  const ff = 'font-family="system-ui,-apple-system,sans-serif"';
  const X  = i => n <= 1 ? ml + cw / 2 : ml + (i / (n - 1)) * cw;
  const Y  = v => mt + ch - (v / yMax) * ch;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;

  if (d.title) s += `<text x="${W/2}" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b" ${ff}>${esc(d.title)}</text>`;

  // Grid + y-ticks
  for (let i = 0; i <= TICKS; i++) {
    const v = yStep * i, y = Y(v);
    s += `<line x1="${ml}" y1="${y}" x2="${ml+cw}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`;
    s += `<text x="${ml-7}" y="${y+4}" text-anchor="end" font-size="11" fill="#94a3b8" ${ff}>${Number.isInteger(v) ? v : v.toFixed(1)}</text>`;
  }

  // Axes
  s += `<line x1="${ml}" y1="${mt}" x2="${ml}" y2="${mt+ch}" stroke="#cbd5e1" stroke-width="1.5"/>`;
  s += `<line x1="${ml}" y1="${mt+ch}" x2="${ml+cw}" y2="${mt+ch}" stroke="#cbd5e1" stroke-width="1.5"/>`;

  if (d.yLabel) s += `<text x="13" y="${mt+ch/2}" text-anchor="middle" font-size="12" fill="#64748b" ${ff} transform="rotate(-90,13,${mt+ch/2})">${esc(d.yLabel)}</text>`;
  if (d.xLabel) s += `<text x="${ml+cw/2}" y="${H-3}" text-anchor="middle" font-size="12" fill="#64748b" ${ff}>${esc(d.xLabel)}</text>`;

  // Area fill
  if (n > 1) {
    const area = d.values.map((v,i) => `${X(i)},${Y(v)}`).join(' ')
      + ` ${X(n-1)},${Y(0)} ${X(0)},${Y(0)}`;
    s += `<polygon points="${area}" fill="#4A90D9" fill-opacity="0.08"/>`;
  }

  // Line
  if (n > 1) {
    const pts = d.values.map((v,i) => `${X(i)},${Y(v)}`).join(' ');
    s += `<polyline points="${pts}" fill="none" stroke="#4A90D9" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
  }

  // Points + labels
  d.values.forEach((v, i) => {
    const x = X(i), y = Y(v);
    s += `<circle cx="${x}" cy="${y}" r="5" fill="#4A90D9" stroke="white" stroke-width="2"/>`;
    s += `<text x="${x}" y="${y-12}" text-anchor="middle" font-size="11" font-weight="600" fill="#334155" ${ff}>${v}</text>`;
    s += `<text x="${x}" y="${mt+ch+16}" text-anchor="middle" font-size="11" fill="#64748b" ${ff}>${esc(d.labels[i])}</text>`;
  });

  return s + '</svg>';
}

function vennDiagram(d) {
  const W = 500, H = 290;
  const r = 108, cy = 168;
  const lx = 188, rx = 312;
  // Derived overlap boundaries
  const leftEdge  = lx - r;          // 80
  const overlapL  = rx - r;          // 204  — where right circle begins
  const overlapR  = lx + r;          // 296  — where left circle ends
  const rightEdge = rx + r;          // 420
  const leftTextX   = (leftEdge + overlapL) / 2;   // 142
  const sharedTextX = (overlapL  + overlapR) / 2;  // 250
  const rightTextX  = (overlapR  + rightEdge) / 2; // 358
  const ff = 'font-family="system-ui,-apple-system,sans-serif"';

  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;

  if (d.title) s += `<text x="${W/2}" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b" ${ff}>${esc(d.title)}</text>`;

  // Circles
  s += `<circle cx="${lx}" cy="${cy}" r="${r}" fill="#4A90D9" fill-opacity="0.12" stroke="#4A90D9" stroke-width="2"/>`;
  s += `<circle cx="${rx}" cy="${cy}" r="${r}" fill="#f59e0b" fill-opacity="0.12" stroke="#f59e0b" stroke-width="2"/>`;

  // Circle labels (inside near top)
  const labelY = cy - r + 22;
  s += `<text x="${leftTextX}"  y="${labelY}" text-anchor="middle" font-size="13" font-weight="700" fill="#2563eb" ${ff}>${esc(d.leftLabel)}</text>`;
  s += `<text x="${rightTextX}" y="${labelY}" text-anchor="middle" font-size="13" font-weight="700" fill="#b45309" ${ff}>${esc(d.rightLabel)}</text>`;

  // Helper: stack items centered at (tx, cy)
  const items = (list, tx) => {
    const startY = cy - ((list.length - 1) * 19) / 2;
    return list.map((item, i) =>
      `<text x="${tx}" y="${startY + i*19}" text-anchor="middle" font-size="12" fill="#1e293b" ${ff}>${esc(item)}</text>`
    ).join('');
  };

  s += items(d.leftItems,   leftTextX);
  s += items(d.sharedItems, sharedTextX);
  s += items(d.rightItems,  rightTextX);

  return s + '</svg>';
}

function pieChart(d) {
  const COLOURS = ['#4A90D9','#7BC67E','#F5A623','#E8534A','#9B59B6','#5BC0DE'];
  const ff = 'font-family="system-ui,-apple-system,sans-serif"';
  const cx = 250, r = 105;
  const legendRows = Math.ceil(d.labels.length / 3);
  const H = 38 + r * 2 + 16 + legendRows * 22 + 10;
  const cy = 38 + r;
  const total = d.values.reduce((a, b) => a + b, 0);

  let s = `<svg viewBox="0 0 500 ${H}" xmlns="http://www.w3.org/2000/svg">`;
  if (d.title) s += `<text x="250" y="22" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b" ${ff}>${esc(d.title)}</text>`;

  if (d.values.length === 1) {
    s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${COLOURS[0]}" stroke="white" stroke-width="2"/>`;
  } else {
    let angle = -Math.PI / 2;
    d.values.forEach((v, i) => {
      const sweep = (v / total) * 2 * Math.PI;
      const end = angle + sweep;
      const x1 = (cx + r * Math.cos(angle)).toFixed(2);
      const y1 = (cy + r * Math.sin(angle)).toFixed(2);
      const x2 = (cx + r * Math.cos(end)).toFixed(2);
      const y2 = (cy + r * Math.sin(end)).toFixed(2);
      const large = sweep > Math.PI ? 1 : 0;
      s += `<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z" fill="${COLOURS[i % COLOURS.length]}" stroke="white" stroke-width="2"/>`;
      angle = end;
    });
  }

  // Legend — up to 3 items per row, centred
  const cols = Math.min(d.labels.length, 3);
  const itemW = 160;
  const legendX = (500 - cols * itemW) / 2;
  const legendY = cy + r + 18;
  d.labels.forEach((label, i) => {
    const lx = legendX + (i % cols) * itemW;
    const ly = legendY + Math.floor(i / cols) * 22;
    s += `<rect x="${lx}" y="${ly}" width="13" height="13" fill="${COLOURS[i % COLOURS.length]}" rx="2"/>`;
    s += `<text x="${lx + 18}" y="${ly + 11}" font-size="12" fill="#334155" ${ff}>${esc(label)}: ${d.values[i]}</text>`;
  });

  return s + '</svg>';
}

function frequencyTable(d) {
  let t = `<table class="chart-table">`;
  if (d.title) t += `<caption>${esc(d.title)}</caption>`;
  t += '<thead><tr>' + d.headers.map(h => `<th>${esc(h)}</th>`).join('') + '</tr></thead><tbody>';
  d.rows.forEach(row => {
    t += '<tr>' + row.map((cell, ci) => {
      const isTally = d.headers[ci] && d.headers[ci].toLowerCase().includes('tally');
      return `<td${isTally ? ' class="tally"' : ''}>${esc(cell)}</td>`;
    }).join('') + '</tr>';
  });
  return t + '</tbody></table>';
}

function timetable(d) {
  let t = `<table class="chart-table">`;
  if (d.title) t += `<caption>${esc(d.title)}</caption>`;
  t += '<thead><tr>' + d.headers.map(h => `<th>${esc(h)}</th>`).join('') + '</tr></thead><tbody>';
  d.rows.forEach(row => {
    t += '<tr>' + row.map((cell, ci) =>
      ci === 0
        ? `<td class="row-header">${esc(cell)}</td>`
        : `<td>${esc(cell)}</td>`
    ).join('') + '</tr>';
  });
  return t + '</tbody></table>';
}

function coordinatesChart(d) {
  const W = 500, mt = 34, mr = 28, mb = 44, ml = 44;
  const xMax = d.xMax || 10, yMax = d.yMax || 10;
  // Keep cells square
  const cellPx = Math.min(Math.floor((W - ml - mr) / xMax), 36);
  const cw = cellPx * xMax, ch = cellPx * yMax;
  const H = mt + ch + mb;
  const ff = 'font-family="system-ui,-apple-system,sans-serif"';
  const X = x => ml + (x / xMax) * cw;
  const Y = y => mt + ch - (y / yMax) * ch;

  let s = `<svg viewBox="0 0 ${ml + cw + mr} ${H}" xmlns="http://www.w3.org/2000/svg">`;
  if (d.title) s += `<text x="${(ml + cw + mr) / 2}" y="20" text-anchor="middle" font-size="14" font-weight="600" fill="#1e293b" ${ff}>${esc(d.title)}</text>`;

  // Grid
  for (let i = 0; i <= xMax; i++) {
    const x = X(i);
    s += `<line x1="${x}" y1="${mt}" x2="${x}" y2="${mt+ch}" stroke="#e2e8f0" stroke-width="1"/>`;
    s += `<text x="${x}" y="${mt+ch+14}" text-anchor="middle" font-size="11" fill="#64748b" ${ff}>${i}</text>`;
  }
  for (let i = 0; i <= yMax; i++) {
    const y = Y(i);
    s += `<line x1="${ml}" y1="${y}" x2="${ml+cw}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>`;
    s += `<text x="${ml-7}" y="${y+4}" text-anchor="end" font-size="11" fill="#64748b" ${ff}>${i}</text>`;
  }

  // Axes (over grid lines)
  s += `<line x1="${X(0)}" y1="${mt}" x2="${X(0)}" y2="${mt+ch}" stroke="#64748b" stroke-width="2"/>`;
  s += `<line x1="${ml}" y1="${Y(0)}" x2="${ml+cw}" y2="${Y(0)}" stroke="#64748b" stroke-width="2"/>`;

  // Axis labels
  s += `<text x="${ml+cw+14}" y="${Y(0)+4}" font-size="13" font-weight="700" fill="#334155" ${ff}>x</text>`;
  s += `<text x="${X(0)}" y="${mt-8}" text-anchor="middle" font-size="13" font-weight="700" fill="#334155" ${ff}>y</text>`;

  // Points
  d.points.forEach(p => {
    const x = X(p.x), y = Y(p.y);
    const nearRight = p.x / xMax > 0.8;
    const nearTop   = p.y / yMax > 0.85;
    const anchor = nearRight ? 'end' : 'start';
    const lx = nearRight ? x - 10 : x + 10;
    const ly = nearTop   ? y + 18  : y - 8;
    s += `<circle cx="${x}" cy="${y}" r="6" fill="#4A90D9" stroke="white" stroke-width="2"/>`;
    s += `<text x="${lx}" y="${ly}" text-anchor="${anchor}" font-size="12" font-weight="700" fill="#1e293b" ${ff}>${esc(p.label)} (${p.x},${p.y})</text>`;
  });

  return s + '</svg>';
}

function twoWayTable(d) {
  let t = `<table class="chart-table">`;
  if (d.title) t += `<caption>${esc(d.title)}</caption>`;

  t += '<thead><tr>';
  t += `<th class="corner-cell">${esc(d.cornerLabel || '')}</th>`;
  d.columnHeaders.forEach(h => {
    const isTotal = h.toLowerCase() === 'total';
    t += `<th${isTotal ? ' class="total-header"' : ''}>${esc(h)}</th>`;
  });
  t += '</tr></thead><tbody>';

  d.rows.forEach((row, ri) => {
    const isTotalRow = d.rowHeaders[ri].toLowerCase() === 'total';
    t += `<tr${isTotalRow ? ' class="total-row"' : ''}>`;
    t += `<th class="side-header">${esc(d.rowHeaders[ri])}</th>`;
    row.forEach((cell, ci) => {
      const isTotal = d.columnHeaders[ci].toLowerCase() === 'total';
      t += `<td${isTotal ? ' class="total-col"' : ''}>${esc(cell)}</td>`;
    });
    t += '</tr>';
  });

  return t + '</tbody></table>';
}

// ─────────────────────────────────────────────────────────────

function esc(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}
