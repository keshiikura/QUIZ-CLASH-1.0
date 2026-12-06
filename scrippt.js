/* =========================================
   QUIZ CLASH - GAME SCRIPT
========================================= */

const $ = (id) => document.getElementById(id);

const screens = [
  "home-screen",
  "setup-screen",
  "how-screen",
  "select-screen",
  "battle-screen",
  "result-screen",
  "leaderboard-screen"
];

function showScreen(screenId) {
  screens.forEach(id => $(id).classList.remove("active"));
  $(screenId).classList.add("active");
}

/* =========================================
   GAME SETTINGS & STATE
========================================= */

const MAX_HEARTS = 5;
const MIN_QUESTIONS = 10;
const TOTAL_QUESTIONS = 10;
const QUESTION_TIME = 15; // seconds per question
const CRIT_STREAK_STEP = 3; // every 3 consecutive right answers = 2x damage

let selectedCharacter = "male";
let playerName = "STUDENT A";
let playerHP = MAX_HEARTS;
let enemyHP = MAX_HEARTS;
let currentQuestion = 0;
let questionDeck = [];
let soundEnabled = true;
let answered = false;
let audioContext = null;

// Timer & Streak State
let timerInterval = null;
let timeLeft = QUESTION_TIME;
let timerPaused = false;
let currentStreak = 0;
let maxStreak = 0;
let battleStartTime = 0;
let pauseStartTime = 0;
let totalPausedMs = 0;

// Edit Question State
let editingQuestionId = null;

/* =========================================
   QUESTIONS & DATABASE SYNC
========================================= */

let questions = [];

async function loadQuestionsFromServer() {
  try {
    const response = await fetch("/api/questions");
    if (!response.ok) throw new Error("Server error " + response.status);
    questions = await response.json();
  } catch (error) {
    console.warn("Questions could not be loaded from the database:", error);
    questions = [];
  }
  renderSavedQuestions();
}

async function migrateLocalQuestions() {
  try {
    const saved = JSON.parse(localStorage.getItem("quizClashQuestions") || "[]");
    if (!Array.isArray(saved) || saved.length === 0) return;

    for (const item of saved) {
      await fetch("/api/validate-question", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: item.category || "GENERAL KNOWLEDGE",
          question: item.question,
          correctAnswer: item.correctAnswer,
          choices: item.choices
        })
      });
    }
    localStorage.removeItem("quizClashQuestions");
  } catch (error) {
    console.warn("Migration skipped:", error);
  }
}

function resetQuestionFormState() {
  editingQuestionId = null;
  $("question-form").reset();
  $("category-input").value = "GENERAL KNOWLEDGE";
  $("setup-heading").textContent = "SET UP QUESTIONNAIRES";
  $("save-question-btn").textContent = "ADD QUESTION";
  $("cancel-edit-btn").style.display = "none";
}

function startEditingQuestion(item) {
  editingQuestionId = item.id;
  $("category-input").value = item.category || "GENERAL KNOWLEDGE";
  $("question-input").value = item.question;
  $("correct-input").value = item.correctAnswer;

  const wrongChoices = item.choices.filter(choice => choice !== item.correctAnswer);
  $("wrong1-input").value = wrongChoices[0] || "";
  $("wrong2-input").value = wrongChoices[1] || "";
  $("wrong3-input").value = wrongChoices[2] || "";

  $("setup-heading").textContent = "EDIT QUESTION";
  $("save-question-btn").textContent = "UPDATE QUESTION";
  $("cancel-edit-btn").style.display = "block";

  $("setup-screen").scrollIntoView({ behavior: "smooth" });
  $("question-input").focus();
  playSound("select");
}

$("cancel-edit-btn").addEventListener("click", () => {
  resetQuestionFormState();
  playSound("select");
});

function renderSavedQuestions() {
  const list = $("saved-question-list");

  $("question-count").textContent =
    `${questions.length} question${questions.length === 1 ? "" : "s"} added`;

  list.innerHTML = "";

  if (questions.length === 0) {
    list.innerHTML = '<p class="empty-questions">No questions added yet.</p>';
    return;
  }

  questions.forEach((item, index) => {
    const card = document.createElement("div");
    card.className = "saved-question-card";

    const badge = document.createElement("span");
    badge.className = "category-tag";
    badge.textContent = item.category || "GENERAL KNOWLEDGE";
    card.appendChild(badge);

    const title = document.createElement("strong");
    title.textContent = `${index + 1}. ${item.question}`;
    card.appendChild(title);

    const correct = document.createElement("p");
    correct.className = "correct-label";
    correct.textContent = `Correct: ${item.correctAnswer}`;
    card.appendChild(correct);

    item.choices
      .filter(choice => choice !== item.correctAnswer)
      .forEach((choice, choiceIndex) => {
        const wrong = document.createElement("p");
        wrong.textContent = `Wrong choice ${choiceIndex + 1}: ${choice}`;
        card.appendChild(wrong);
      });

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "pixel-button edit-question";
    editBtn.textContent = "EDIT";
    editBtn.addEventListener("click", () => startEditingQuestion(item));

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "pixel-button delete-question";
    removeBtn.textContent = "DELETE";

    removeBtn.addEventListener("click", async () => {
      try {
        const response = await fetch("/api/questions/" + item.id, {
          method: "DELETE"
        });
        if (!response.ok) throw new Error("Delete failed");
        if (editingQuestionId === item.id) {
          resetQuestionFormState();
        }
        await loadQuestionsFromServer();
      } catch (error) {
        alert("Could not delete the question. Is the server running?");
      }
    });

    actions.appendChild(editBtn);
    actions.appendChild(removeBtn);
    card.appendChild(actions);
    list.appendChild(card);
  });
}

/* =========================================
   ADD OR UPDATE QUESTION
========================================= */

$("question-form").addEventListener("submit", async (event) => {
  event.preventDefault();

  const category = $("category-input").value.trim() || "GENERAL KNOWLEDGE";
  const question = $("question-input").value.trim();
  const correctAnswer = $("correct-input").value.trim();

  const wrongChoices = [
    $("wrong1-input").value.trim(),
    $("wrong2-input").value.trim(),
    $("wrong3-input").value.trim()
  ];

  const choices = [correctAnswer, ...wrongChoices];

  if (!question || choices.some(choice => !choice)) {
    alert("Please complete all question and answer fields.");
    return;
  }

  if (new Set(choices.map(choice => choice.toLowerCase())).size !== 4) {
    alert("Each answer choice must be different.");
    return;
  }

  const url = editingQuestionId
    ? `/api/questions/${editingQuestionId}`
    : "/api/validate-question";
  const method = editingQuestionId ? "PUT" : "POST";

  try {
    const response = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category, question, correctAnswer, choices })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      alert(result.message || "Question could not be saved.");
      return;
    }
  } catch (error) {
    alert("Could not reach the server. Make sure app.py is running.");
    return;
  }

  resetQuestionFormState();
  await loadQuestionsFromServer();
  $("question-input").focus();
  playSound("select");
});

/* =========================================
   LEADERBOARD
========================================= */

async function loadLeaderboard() {
  const list = $("leaderboard-list");
  list.innerHTML = '<p class="empty-questions">Loading scores...</p>';

  try {
    const response = await fetch("/api/leaderboard");
    if (!response.ok) throw new Error("Failed to fetch leaderboard");
    const scores = await response.json();

    if (scores.length === 0) {
      list.innerHTML = '<p class="empty-questions">No battle records yet. Be the first!</p>';
      return;
    }

    list.innerHTML = "";
    scores.forEach((entry, index) => {
      const rank = index + 1;
      const row = document.createElement("div");
      row.className = `leaderboard-row rank-${rank}`;

      const charLabel = entry.character === "female" ? "STUDENT B" : "STUDENT A";
      const heartsText = "❤️".repeat(entry.playerHearts) + "🖤".repeat(Math.max(0, MAX_HEARTS - entry.playerHearts));

      row.innerHTML = `
        <div class="leaderboard-left">
          <span class="rank-badge">#${rank}</span>
          <div class="leaderboard-player">
            <strong>${escapeHtml(entry.playerName)}</strong>
            <small>${charLabel} • MAX STREAK: ${entry.maxStreak} • ${entry.timeSeconds}s</small>
          </div>
        </div>
        <div class="leaderboard-stats">${heartsText}</div>
      `;
      list.appendChild(row);
    });
  } catch (error) {
    list.innerHTML = '<p class="empty-questions">Could not load leaderboard.</p>';
  }
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/* =========================================
   SCREEN NAVIGATION
========================================= */

$("play-button").addEventListener("click", async () => {
  await loadQuestionsFromServer();

  if (questions.length < MIN_QUESTIONS) {
    alert(
      `You need at least ${MIN_QUESTIONS} questions to play!\n\nCurrent questions: ${questions.length}`
    );

    renderSavedQuestions();
    showScreen("setup-screen");
    return;
  }

  showScreen("select-screen");
});

$("setup-button").addEventListener("click", async () => {
  resetQuestionFormState();
  await loadQuestionsFromServer();
  showScreen("setup-screen");
});

$("setup-back").addEventListener("click", () => {
  resetQuestionFormState();
  showScreen("home-screen");
});

$("leaderboard-button").addEventListener("click", async () => {
  showScreen("leaderboard-screen");
  await loadLeaderboard();
});

$("result-leaderboard").addEventListener("click", async () => {
  showScreen("leaderboard-screen");
  await loadLeaderboard();
});

$("leaderboard-back").addEventListener("click", () => {
  showScreen("home-screen");
});

$("reset-leaderboard").addEventListener("click", async () => {
  if (!confirm("Reset the entire leaderboard? This cannot be undone.")) return;

  try {
    const response = await fetch("/api/leaderboard", {
      method: "DELETE"
    });
    if (!response.ok) throw new Error("Reset failed");
    playSound("wrong");
    await loadLeaderboard();
  } catch (error) {
    alert("Could not reset the leaderboard. Make sure app.py is running.");
  }
});

$("how-button").addEventListener("click", () => {
  showScreen("how-screen");
});

$("how-back").addEventListener("click", () => {
  showScreen("home-screen");
});

$("select-back").addEventListener("click", () => {
  showScreen("home-screen");
});

$("main-menu").addEventListener("click", () => {
  stopTimer();
  showScreen("home-screen");
});

/* =========================================
   IN-GAME SETTINGS MODAL
========================================= */

const settingsModal = $("settings-modal");

function openSettingsModal() {
  pauseTimer();
  settingsModal.classList.add("open");
  settingsModal.setAttribute("aria-hidden", "false");
  playSound("select");
}

function closeSettingsModal() {
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden", "true");
  resumeTimer();
}

$("settings-button").addEventListener("click", openSettingsModal);

$("settings-resume").addEventListener("click", () => {
  closeSettingsModal();
  playSound("select");
});

$("settings-restart").addEventListener("click", () => {
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden", "true");
  startBattle();
});

$("settings-character").addEventListener("click", () => {
  stopTimer();
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden", "true");
  showScreen("select-screen");
  playSound("select");
});

$("settings-home").addEventListener("click", () => {
  stopTimer();
  settingsModal.classList.remove("open");
  settingsModal.setAttribute("aria-hidden", "true");
  showScreen("home-screen");
  playSound("select");
});

settingsModal.addEventListener("click", (event) => {
  if (event.target === settingsModal) {
    closeSettingsModal();
  }
});

/* =========================================
   CHARACTER SELECTION
========================================= */

document.querySelectorAll(".character-card").forEach(card => {
  card.addEventListener("click", () => {
    document.querySelectorAll(".character-card").forEach(item => {
      item.classList.remove("selected");
    });

    card.classList.add("selected");
    selectedCharacter = card.dataset.character;

    playSound("select");
  });
});

/* =========================================
   SOUND SYSTEM
========================================= */

function playSound(type) {
  if (!soundEnabled) return;

  try {
    const AudioContextClass =
      window.AudioContext || window.webkitAudioContext;

    if (!AudioContextClass) return;

    if (!audioContext) {
      audioContext = new AudioContextClass();
    }

    if (audioContext.state === "suspended") {
      audioContext.resume();
    }

    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    const sounds = {
      select: { frequency: 550, duration: 0.08, wave: "square" },
      correct: { frequency: 780, duration: 0.16, wave: "sine" },
      crit: { frequency: 1040, duration: 0.24, wave: "square" },
      wrong: { frequency: 180, duration: 0.22, wave: "sawtooth" },
      attack: { frequency: 420, duration: 0.13, wave: "square" },
      win: { frequency: 900, duration: 0.35, wave: "sine" },
      lose: { frequency: 140, duration: 0.4, wave: "triangle" }
    };

    const sound = sounds[type] || sounds.select;

    oscillator.type = sound.wave;
    oscillator.frequency.setValueAtTime(
      sound.frequency,
      audioContext.currentTime
    );

    gain.gain.setValueAtTime(0.12, audioContext.currentTime);

    gain.gain.exponentialRampToValueAtTime(
      0.001,
      audioContext.currentTime + sound.duration
    );

    oscillator.start();
    oscillator.stop(audioContext.currentTime + sound.duration);

  } catch (error) {
    console.warn("Sound could not be played:", error);
  }
}

function updateSoundButtons() {
  const label = soundEnabled ? "SOUND: ON" : "SOUND: OFF";

  $("home-sound").textContent = label;
  $("battle-sound").textContent = label;
}

function toggleSound() {
  soundEnabled = !soundEnabled;
  updateSoundButtons();

  if (soundEnabled) {
    playSound("select");
  }
}

$("home-sound").addEventListener("click", toggleSound);
$("battle-sound").addEventListener("click", toggleSound);

/* =========================================
   PIXEL CHARACTER DRAWING
========================================= */

const SPRITE_FILES = {
  male:   { idle: "student-a-idle.png", attack: "student-a-attack.png" },
  female: { idle: "student-b-idle.png", attack: "student-b-attack.png" },
  enemy:  { idle: "quiz-bot-idle.png",  attack: "quiz-bot-attack.png" },
  enemyHome: { idle: "quiz-bot-front.png", attack: "quiz-bot-front.png" }
};

const sprites = {};

Object.keys(SPRITE_FILES).forEach(type => {
  sprites[type] = {};

  Object.keys(SPRITE_FILES[type]).forEach(pose => {
    const img = new Image();
    img.src = "/static/sprites/" + SPRITE_FILES[type][pose];
    sprites[type][pose] = img;
  });
});

function drawCharacter(canvas, type, pose = "idle", time = 0) {
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = false;

  const key = pose === "attack" ? "attack" : "idle";
  const img = sprites[type] && sprites[type][key];

  if (!img || !img.complete || img.naturalWidth === 0) return;

  let bob = 0;
  if (pose === "idle") bob = Math.sin(time / 280) * 3;
  if (pose === "victory") bob = Math.sin(time / 130) * 8;

  const margin = 10;
  const maxW = canvas.width - margin * 2;
  const maxH = canvas.height - margin * 2;
  const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);

  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const x = Math.round((canvas.width - w) / 2);
  const y = Math.round(canvas.height - margin - h + bob);

  ctx.fillStyle = "rgba(0,0,0,0.2)";
  ctx.beginPath();
  ctx.ellipse(canvas.width / 2, canvas.height - margin + 2, w * 0.35, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.drawImage(img, x, y, w, h);
}

/* =========================================
   CHARACTER ANIMATION LOOP
========================================= */

const characterCanvases = [
  { canvas: $("home-player"), type: "male" },
  { canvas: $("home-enemy"), type: "enemyHome" },
  { canvas: $("male-preview"), type: "male" },
  { canvas: $("female-preview"), type: "female" },
  { canvas: $("player-sprite"), type: "male" },
  { canvas: $("enemy-sprite"), type: "enemy" }
];

function animateCharacters(time) {
  characterCanvases.forEach(item => {
    if (!item.canvas) return;

    let type = item.type;

    if (item.canvas.id === "player-sprite") {
      type = selectedCharacter;
    }

    drawCharacter(item.canvas, type, "idle", time);
  });

  requestAnimationFrame(animateCharacters);
}

requestAnimationFrame(animateCharacters);

/* =========================================
   COUNTDOWN TIMER & STREAK UI
========================================= */

function updateTimerUI() {
  const bar = $("timer-bar");
  const text = $("timer-text");
  const pct = Math.max(0, (timeLeft / QUESTION_TIME) * 100);

  bar.style.width = pct + "%";
  text.textContent = Math.ceil(timeLeft) + "s";

  bar.classList.remove("warning", "danger");
  text.classList.remove("warning", "danger");

  if (timeLeft <= 4) {
    bar.classList.add("danger");
    text.classList.add("danger");
  } else if (timeLeft <= 8) {
    bar.classList.add("warning");
    text.classList.add("warning");
  }
}

function startTimer() {
  stopTimer();
  timeLeft = QUESTION_TIME;
  timerPaused = false;
  updateTimerUI();

  timerInterval = setInterval(() => {
    if (timerPaused || answered) return;

    timeLeft = Math.max(0, timeLeft - 0.1);
    updateTimerUI();

    if (timeLeft <= 0) {
      stopTimer();
      handleTimeUp();
    }
  }, 100);
}

function pauseTimer() {
  if (!timerPaused) {
    timerPaused = true;
    pauseStartTime = performance.now();
  }
}

function resumeTimer() {
  if (timerPaused) {
    timerPaused = false;
    if (pauseStartTime > 0) {
      totalPausedMs += performance.now() - pauseStartTime;
      pauseStartTime = 0;
    }
  }
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function updateStreakBadge() {
  const badge = $("streak-badge");
  const nextIsCrit = (currentStreak + 1) % CRIT_STREAK_STEP === 0 && currentStreak > 0;

  if (nextIsCrit) {
    badge.textContent = `STREAK: ${currentStreak} 🔥 CRIT NEXT!`;
    badge.classList.add("hot");
  } else if (currentStreak > 0) {
    badge.textContent = `STREAK: ${currentStreak} 🔥`;
    badge.classList.remove("hot");
  } else {
    badge.textContent = "STREAK: 0";
    badge.classList.remove("hot");
  }
}

function triggerHitJuice(popupId, label, isCrit = false) {
  const arena = $("battle-arena");
  arena.classList.remove("shake");
  void arena.offsetWidth;
  arena.classList.add("shake");

  const popup = $(popupId);
  popup.textContent = label;
  popup.className = "damage-popup" + (isCrit ? " crit" : "");
  void popup.offsetWidth;
  popup.classList.add("show");
}

/* =========================================
   BATTLE SETUP
========================================= */

$("start-battle").addEventListener("click", startBattle);

function shuffle(array) {
  const copy = [...array];

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return copy;
}

function startBattle() {
  if (questions.length < MIN_QUESTIONS) {
    alert(`You need at least ${MIN_QUESTIONS} questions to play!`);
    showScreen("setup-screen");
    renderSavedQuestions();
    return;
  }

  playerHP = MAX_HEARTS;
  enemyHP = MAX_HEARTS;
  currentQuestion = 0;
  currentStreak = 0;
  maxStreak = 0;
  answered = false;
  totalPausedMs = 0;
  pauseStartTime = 0;
  battleStartTime = performance.now();

  questionDeck = shuffle(questions).slice(0, TOTAL_QUESTIONS);

  const rawName = $("player-name-input").value.trim().toUpperCase();
  const defaultName = selectedCharacter === "male" ? "STUDENT A" : "STUDENT B";
  playerName = rawName || defaultName;

  $("player-name").textContent = playerName;
  $("question-total").textContent = questionDeck.length;

  updateStreakBadge();
  updateHearts();
  showScreen("battle-screen");
  loadQuestion();

  playSound("select");
}

/* =========================================
   QUESTION DISPLAY
========================================= */

function loadQuestion() {
  if (currentQuestion >= questionDeck.length) {
    finishBattle();
    return;
  }

  answered = false;

  const question = questionDeck[currentQuestion];

  $("question-number").textContent = currentQuestion + 1;
  $("question-category").textContent = question.category || "GENERAL KNOWLEDGE";
  $("question-text").textContent = question.question;
  $("feedback").textContent = "Choose your answer! (Keys: A-D or 1-4)";
  $("feedback").className = "";

  $("next-question").disabled = true;
  $("next-question").textContent = "NEXT QUESTION [ENTER]";

  question.displayChoices = shuffle(question.choices);

  const answerContainer = $("answer-options");
  answerContainer.innerHTML = "";

  question.displayChoices.forEach((choice, index) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "answer-button";
    button.dataset.index = index;
    button.textContent = String.fromCharCode(65 + index) + ". " + choice;

    answerContainer.appendChild(button);
  });

  startTimer();
}

/* =========================================
   ANSWER CHECKING & TIMEOUT
========================================= */

$("answer-options").addEventListener("click", (event) => {
  const button = event.target.closest(".answer-button");

  if (!button || answered) return;

  checkAnswer(Number(button.dataset.index));
});

function handleTimeUp() {
  if (answered) return;
  answered = true;
  currentStreak = 0;
  updateStreakBadge();

  const question = questionDeck[currentQuestion];
  const buttons = document.querySelectorAll(".answer-button");

  buttons.forEach((button, index) => {
    button.disabled = true;
    if (question.displayChoices[index] === question.correctAnswer) {
      button.classList.add("correct");
    }
  });

  playerHP = Math.max(0, playerHP - 1);

  $("feedback").textContent =
    "TIME'S UP! CORRECT ANSWER: " + question.correctAnswer;
  $("feedback").className = "bad";

  animateFighter("enemy-fighter", "attack", "enemy");
  setTimeout(() => {
    animateFighter("player-fighter", "hurt", selectedCharacter);
    triggerHitJuice("player-damage", "-1 ❤️", false);
  }, 180);

  playSound("wrong");
  updateHearts();
  enableNextButton();
}

function checkAnswer(selectedIndex) {
  if (answered) return;

  answered = true;
  stopTimer();

  const question = questionDeck[currentQuestion];
  const selectedAnswer = question.displayChoices[selectedIndex];
  const isCorrect = selectedAnswer === question.correctAnswer;

  const buttons = document.querySelectorAll(".answer-button");

  buttons.forEach((button, index) => {
    button.disabled = true;

    if (question.displayChoices[index] === question.correctAnswer) {
      button.classList.add("correct");
    }

    if (index === selectedIndex && !isCorrect) {
      button.classList.add("wrong");
    }
  });

  if (isCorrect) {
    currentStreak++;
    if (currentStreak > maxStreak) maxStreak = currentStreak;

    const isCrit = currentStreak % CRIT_STREAK_STEP === 0;
    const damage = isCrit ? 2 : 1;

    enemyHP = Math.max(0, enemyHP - damage);
    updateStreakBadge();

    if (isCrit) {
      $("feedback").textContent = `CRITICAL HIT (${currentStreak}x STREAK)! DEALT 2 DAMAGE!`;
      playSound("crit");
    } else {
      $("feedback").textContent = "CORRECT! YOU ATTACKED THE QUIZ BOT!";
      playSound("correct");
      setTimeout(() => playSound("attack"), 120);
    }
    $("feedback").className = "good";

    animateFighter("player-fighter", "attack", selectedCharacter);
    setTimeout(() => {
      animateFighter("enemy-fighter", "hurt", "enemy");
      triggerHitJuice("enemy-damage", isCrit ? "-2 ❤️ CRIT!" : "-1 ❤️", isCrit);
    }, 160);

  } else {
    currentStreak = 0;
    updateStreakBadge();
    playerHP = Math.max(0, playerHP - 1);

    $("feedback").textContent =
      "WRONG! CORRECT ANSWER: " + question.correctAnswer;
    $("feedback").className = "bad";

    animateFighter("enemy-fighter", "attack", "enemy");
    setTimeout(() => {
      animateFighter("player-fighter", "hurt", selectedCharacter);
      triggerHitJuice("player-damage", "-1 ❤️", false);
    }, 180);

    playSound("wrong");
  }

  updateHearts();
  enableNextButton();
}

function enableNextButton() {
  $("next-question").disabled = false;

  if (playerHP <= 0 || enemyHP <= 0) {
    $("next-question").textContent = "VIEW RESULTS [ENTER]";
  } else if (currentQuestion === questionDeck.length - 1) {
    $("next-question").textContent = "FINISH BATTLE [ENTER]";
  } else {
    $("next-question").textContent = "NEXT QUESTION [ENTER]";
  }
}

/* =========================================
   CHARACTER ANIMATION EFFECTS
========================================= */

function animateFighter(fighterId, pose, characterType) {
  const fighter = $(fighterId);
  const canvas = fighter.querySelector("canvas");

  fighter.classList.remove("attacking", "hurt");
  void fighter.offsetWidth;

  if (pose === "attack") {
    fighter.classList.add("attacking");
  } else if (pose === "hurt") {
    fighter.classList.add("hurt");
  }

  drawCharacter(canvas, characterType, pose, performance.now());

  const duration = pose === "attack" ? 500 : 450;

  setTimeout(() => {
    drawCharacter(canvas, characterType, "idle", performance.now());
  }, duration);
}

/* =========================================
   HEART DISPLAY
========================================= */

function updateHearts() {
  $("player-hearts").textContent =
    "❤️".repeat(playerHP) + "🖤".repeat(MAX_HEARTS - playerHP);

  $("enemy-hearts").textContent =
    "❤️".repeat(enemyHP) + "🖤".repeat(MAX_HEARTS - enemyHP);
}

/* =========================================
   NEXT QUESTION & KEYBOARD SHORTCUTS
========================================= */

function advanceQuestion() {
  if (!answered) return;

  if (playerHP <= 0 || enemyHP <= 0) {
    finishBattle();
    return;
  }

  currentQuestion++;

  if (currentQuestion >= questionDeck.length) {
    finishBattle();
  } else {
    loadQuestion();
  }
}

$("next-question").addEventListener("click", advanceQuestion);

document.addEventListener("keydown", (event) => {
  const tag = document.activeElement ? document.activeElement.tagName : "";
  if (tag === "INPUT" || tag === "TEXTAREA") return;

  if (!$("battle-screen").classList.contains("active")) return;

  if (event.key === "Escape") {
    if (settingsModal.classList.contains("open")) {
      closeSettingsModal();
    } else {
      openSettingsModal();
    }
    return;
  }

  if (settingsModal.classList.contains("open")) return;

  if (!answered) {
    const keyMap = {
      "1": 0, "a": 0, "A": 0,
      "2": 1, "b": 1, "B": 1,
      "3": 2, "c": 2, "C": 2,
      "4": 3, "d": 3, "D": 3
    };

    if (event.key in keyMap) {
      const idx = keyMap[event.key];
      const buttons = document.querySelectorAll(".answer-button");
      if (buttons[idx] && !buttons[idx].disabled) {
        event.preventDefault();
        checkAnswer(idx);
      }
    }
  } else if (event.key === "Enter" || event.key === " ") {
    if (!$("next-question").disabled) {
      event.preventDefault();
      advanceQuestion();
    }
  }
});

/* =========================================
   RESULT SYSTEM & LEADERBOARD SUBMIT
========================================= */

const CUTSCENE_FILES = {
  win: {
    male: "student-a-win.mp4",
    female: "student-b-win.mp4"
  },
  lose: {
    male: "defeat.mp4",
    female: "defeat.mp4"
  }
};

function playCutscene(result) {
  return new Promise((resolve) => {
    const fileName = CUTSCENE_FILES[result]?.[selectedCharacter];
    const modal = $("cutscene-modal");
    const video = $("cutscene-video");
    const skipBtn = $("skip-cutscene");

    if (!fileName || !modal || !video) {
      resolve();
      return;
    }

    let finished = false;

    const cleanup = () => {
      if (finished) return;
      finished = true;
      video.pause();
      video.removeAttribute("src");
      video.load();
      video.onended = null;
      video.onerror = null;
      skipBtn.onclick = null;
      modal.classList.remove("open");
      modal.setAttribute("aria-hidden", "true");
      resolve();
    };

    video.classList.toggle("defeat", result === "lose");
    video.src = "/static/videos/" + fileName;
    video.muted = !soundEnabled;
    video.volume = 1.0;
    video.currentTime = 0;
    video.onended = cleanup;
    video.onerror = cleanup;
    skipBtn.onclick = cleanup;

    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");

    video.load();
    const playPromise = video.play();
    if (playPromise !== undefined) {
      playPromise.catch(() => cleanup());
    }
  });
}

async function finishBattle() {
  stopTimer();
  const elapsedSeconds = Number(
    (Math.max(0, performance.now() - battleStartTime - totalPausedMs) / 1000).toFixed(1)
  );

  let result;
  if (playerHP > enemyHP) {
    result = "win";
  } else if (enemyHP > playerHP) {
    result = "lose";
  } else {
    result = "draw";
  }

  // Play win or defeat cutscene before fetch() to preserve browser audio permission
  if (result === "win" || result === "lose") {
    await playCutscene(result);
  }

  try {
    await fetch("/api/leaderboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerName,
        character: selectedCharacter,
        playerHearts: playerHP,
        maxStreak,
        timeSeconds: elapsedSeconds
      })
    });
  } catch (error) {
    console.warn("Could not save leaderboard score:", error);
  }

  showScreen("result-screen");

  $("final-player-hearts").textContent = playerHP;
  $("final-enemy-hearts").textContent = enemyHP;
  $("final-streak").textContent = maxStreak;
  $("final-time").textContent = elapsedSeconds + "s";

  if (result === "win") {
    $("result-eyebrow").textContent = "VICTORY!";
    $("result-title").textContent = "YOU WIN!";
    $("result-message").textContent =
      "CONGRATULATIONS, YOU ARE READY FOR YOUR QUIZ!";
    $("result-detail").textContent =
      "Your score has been recorded on the Tech Week Leaderboard!";
    playSound("win");
  } else if (result === "lose") {
    $("result-eyebrow").textContent = "BATTLE OVER";
    $("result-title").textContent = "YOU LOSE!";
    $("result-message").textContent =
      "YOU STILL HAVE TO STUDY, KIDDO!";
    $("result-detail").textContent =
      "Keep practicing. You can challenge the Quiz Bot again!";
    playSound("lose");
  } else {
    $("result-eyebrow").textContent = "DRAW!";
    $("result-title").textContent = "IT'S A TIE!";
    $("result-message").textContent =
      "YOU BOTH FOUGHT WELL!";
    $("result-detail").textContent =
      "You finished with the same number of hearts.";
    playSound("select");
  }


  // Save score right away so leaderboard updates even before cutscene ends
  try {
    await fetch("/api/leaderboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        playerName,
        character: selectedCharacter,
        playerHearts: playerHP,
        maxStreak,
        timeSeconds: elapsedSeconds
      })
    });
  } catch (error) {
    console.warn("Could not save leaderboard score:", error);
  }

  // Play the victory cutscene before showing the result screen
  if (result === "win") {
    await playVictoryCutscene();
  }

  showScreen("result-screen");

  $("final-player-hearts").textContent = playerHP;
  $("final-enemy-hearts").textContent = enemyHP;
  $("final-streak").textContent = maxStreak;
  $("final-time").textContent = elapsedSeconds + "s";

  if (result === "win") {
    $("result-eyebrow").textContent = "VICTORY!";
    $("result-title").textContent = "YOU WIN!";
    $("result-message").textContent =
      "CONGRATULATIONS, YOU ARE READY FOR YOUR QUIZ!";
    $("result-detail").textContent =
      "Your score has been recorded on the Tech Week Leaderboard!";
    playSound("win");
  } else if (result === "lose") {
    $("result-eyebrow").textContent = "BATTLE OVER";
    $("result-title").textContent = "YOU LOSE!";
    $("result-message").textContent =
      "YOU STILL HAVE TO STUDY, KIDDO!";
    $("result-detail").textContent =
      "Keep practicing. You can challenge the Quiz Bot again!";
    playSound("lose");
  } else {
    $("result-eyebrow").textContent = "DRAW!";
    $("result-title").textContent = "IT'S A TIE!";
    $("result-message").textContent =
      "YOU BOTH FOUGHT WELL!";
    $("result-detail").textContent =
      "You finished with the same number of hearts.";
    playSound("select");
  }
}

/* =========================================
   RESTART GAME
========================================= */

$("play-again").addEventListener("click", () => {
  startBattle();
});

/* =========================================
   INITIAL DISPLAY
========================================= */

updateSoundButtons();
migrateLocalQuestions().then(loadQuestionsFromServer);

drawCharacter($("home-player"), "male");
drawCharacter($("home-enemy"), "enemyHome");
drawCharacter($("male-preview"), "male");
drawCharacter($("female-preview"), "female");
drawCharacter($("player-sprite"), "male");
drawCharacter($("enemy-sprite"), "enemy");