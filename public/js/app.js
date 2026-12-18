// ============================================================
// Notes to Quiz - Frontend Logic
// ============================================================

const STORAGE_KEY = "notes2quiz_history_v1";
const VIEW_ORDER = ["home", "features", "create", "history"];
const MAX_NOTES_CHARS = 12000;
const SAMPLE_NOTES = `Photosynthesis is the process by which green plants, algae, and some bacteria convert light energy into chemical energy stored in glucose.
Chlorophyll inside chloroplasts absorbs sunlight, mainly red and blue wavelengths, while reflecting green light.
The overall equation requires carbon dioxide and water, producing glucose and oxygen as a byproduct.
Photosynthesis has two main stages: light-dependent reactions (in thylakoid membranes) and the Calvin cycle (in the stroma).`;

const state = {
  questions: [],
  currentIndex: 0,
  answers: [],
  notesTitle: "",
  quizType: "mixed",
  elapsedSeconds: 0,
  lastResult: null,
  currentView: "home",
};

const el = {
  menuBtn: document.getElementById("menuBtn"),
  navLinks: document.getElementById("navLinks"),
  notes: document.getElementById("notes"),
  pdfInput: document.getElementById("pdfInput"),
  pdfStatus: document.getElementById("pdfStatus"),
  charCount: document.getElementById("charCount"),
  sampleBtn: document.getElementById("sampleBtn"),
  clearBtn: document.getElementById("clearBtn"),
  questionCount: document.getElementById("questionCount"),
  countValue: document.getElementById("countValue"),
  generateBtn: document.getElementById("generateBtn"),
  setupPanel: document.getElementById("setupPanel"),
  quizPanel: document.getElementById("quizPanel"),
  resultPanel: document.getElementById("resultPanel"),
  progressText: document.getElementById("progressText"),
  timerText: document.getElementById("timerText"),
  questionType: document.getElementById("questionType"),
  progressFill: document.getElementById("progressFill"),
  questionCard: document.getElementById("questionCard"),
  questionText: document.getElementById("questionText"),
  optionsBox: document.getElementById("optionsBox"),
  prevBtn: document.getElementById("prevBtn"),
  nextBtn: document.getElementById("nextBtn"),
  submitBtn: document.getElementById("submitBtn"),
  scoreCircle: document.getElementById("scoreCircle"),
  scoreText: document.getElementById("scoreText"),
  percentText: document.getElementById("percentText"),
  resultMessage: document.getElementById("resultMessage"),
  correctCount: document.getElementById("correctCount"),
  wrongCount: document.getElementById("wrongCount"),
  exportTxtBtn: document.getElementById("exportTxtBtn"),
  restartBtn: document.getElementById("restartBtn"),
  newQuizBtn: document.getElementById("newQuizBtn"),
  reviewList: document.getElementById("reviewList"),
  historyList: document.getElementById("historyList"),
  clearHistoryBtn: document.getElementById("clearHistoryBtn"),
  loading: document.getElementById("loading"),
  loadingText: document.getElementById("loadingText"),
  toast: document.getElementById("toast"),
  year: document.getElementById("year"),
};

let toastTimer = null;
let timerInterval = null;

function showToast(message) {
  if (!el.toast) return;
  el.toast.textContent = message;
  el.toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove("show"), 3500);
}

function setLoading(show, message = "AI is reading your notes and creating questions...") {
  if (el.loadingText) el.loadingText.textContent = message;
  el.loading?.classList.toggle("hidden", !show);
  if (el.generateBtn) el.generateBtn.disabled = show;
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTime(totalSeconds) {
  const mins = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");
  return `${mins}:${secs}`;
}

function startTimer(reset = true) {
  stopTimer();
  if (reset) state.elapsedSeconds = 0;
  if (el.timerText) el.timerText.textContent = `⏱ ${formatTime(state.elapsedSeconds)}`;
  timerInterval = setInterval(() => {
    state.elapsedSeconds += 1;
    if (el.timerText) el.timerText.textContent = `⏱ ${formatTime(state.elapsedSeconds)}`;
  }, 1000);
}

function stopTimer() {
  if (timerInterval) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function navigateToView(targetView, updateHash = false) {
  if (!VIEW_ORDER.includes(targetView)) return;

  const views = Array.from(document.querySelectorAll(".page-view[data-view]"));
  const targetEl = document.querySelector(`.page-view[data-view="${targetView}"]`);
  if (!targetEl) return;

  const prevIdx = VIEW_ORDER.indexOf(state.currentView);
  const nextIdx = VIEW_ORDER.indexOf(targetView);
  const directionClass = nextIdx >= prevIdx ? "slide-in-right" : "slide-in-left";

  views.forEach((view) => {
    view.classList.remove("active", "slide-in-right", "slide-in-left");
    view.style.display = "none";
  });

  targetEl.style.display = targetEl.classList.contains("hero") ? "flex" : "block";
  void targetEl.offsetWidth;
  targetEl.classList.add("active", directionClass);
  state.currentView = targetView;

  document.querySelectorAll('#navLinks a[href^="#"]').forEach((link) => {
    const hrefView = link.getAttribute("href").replace("#", "");
    link.classList.toggle("active-link", hrefView === targetView);
  });

  if (updateHash) {
    history.replaceState(null, "", `#${targetView}`);
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function updateCharCount() {
  const len = el.notes.value.length;
  el.charCount.textContent = `${len} / ${MAX_NOTES_CHARS} characters`;
}

function getSelectedType() {
  const checked = document.querySelector('input[name="qtype"]:checked');
  return checked ? checked.value : "mixed";
}

function showPanel(panelName) {
  el.setupPanel.classList.toggle("hidden", panelName !== "setup");
  el.quizPanel.classList.toggle("hidden", panelName !== "quiz");
  el.resultPanel.classList.toggle("hidden", panelName !== "result");
}

function makeNotesTitle(notes) {
  const clean = notes.replace(/\s+/g, " ").trim();
  return clean.length > 52 ? `${clean.slice(0, 52)}...` : clean;
}

function startQuizSession(questions, title, type) {
  state.questions = questions;
  state.currentIndex = 0;
  state.answers = new Array(questions.length).fill(null);
  state.notesTitle = title;
  state.quizType = type;
  navigateToView("create", true);
  showPanel("quiz");
  startTimer(true);
  renderQuestion();
}

// ---------------- PDF Extraction ----------------
async function handlePdfUpload(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
    showToast("Please choose a valid PDF file.");
    event.target.value = "";
    return;
  }

  if (!window.pdfjsLib) {
    showToast("PDF reader failed to load. Check internet or paste notes.");
    event.target.value = "";
    return;
  }

  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";

  setLoading(true, `Extracting text from ${file.name}...`);
  try {
    const buffer = await file.arrayBuffer();
    const pdf = await window.pdfjsLib.getDocument({ data: buffer }).promise;
    const chunks = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const pageText = content.items.map((item) => item.str || "").join(" ").trim();
      if (pageText) chunks.push(pageText);
      if (chunks.join("\n\n").length >= MAX_NOTES_CHARS) break;
    }

    const extracted = chunks.join("\n\n").replace(/\s+/g, " ").trim().slice(0, MAX_NOTES_CHARS);
    if (extracted.length < 50) {
      throw new Error("Could not extract enough text from this PDF (scanned image PDFs need OCR).");
    }

    el.notes.value = extracted;
    updateCharCount();
    if (el.pdfStatus) el.pdfStatus.textContent = `${file.name} (${pdf.numPages} pages)`;
    showToast(`Extracted text from ${file.name}!`);
  } catch (err) {
    showToast(err.message || "Failed to read PDF.");
    if (el.pdfStatus) el.pdfStatus.textContent = "PDF extract failed";
  } finally {
    setLoading(false);
    event.target.value = "";
  }
}

// ---------------- Quiz Generation ----------------
async function handleGenerateQuiz() {
  const notes = el.notes.value.trim();
  const count = parseInt(el.questionCount.value, 10) || 5;
  const type = getSelectedType();

  if (notes.length < 50) {
    showToast("Please enter at least 50 characters of study notes or upload a PDF.");
    el.notes.focus();
    return;
  }

  setLoading(true);
  try {
    const res = await fetch("/api/generate-quiz", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notes, count, type }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed to generate quiz.");
    }

    if (!Array.isArray(data.questions) || data.questions.length === 0) {
      throw new Error("No valid questions returned.");
    }

    startQuizSession(data.questions, makeNotesTitle(notes), type);
  } catch (err) {
    showToast(err.message || "Something went wrong.");
  } finally {
    setLoading(false);
  }
}

// ---------------- Quiz Rendering ----------------
function renderQuestion() {
  const q = state.questions[state.currentIndex];
  const total = state.questions.length;
  const selected = state.answers[state.currentIndex];

  el.progressText.textContent = `Question ${state.currentIndex + 1} of ${total}`;
  el.questionType.textContent = q.type === "truefalse" ? "True / False" : "Multiple Choice";
  el.progressFill.style.width = `${((state.currentIndex + 1) / total) * 100}%`;

  el.questionCard.classList.remove("slide-in");
  void el.questionCard.offsetWidth;
  el.questionCard.classList.add("slide-in");

  el.questionText.textContent = q.question;
  el.optionsBox.innerHTML = "";

  const letters = ["A", "B", "C", "D"];
  q.options.forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `option${selected === idx ? " selected" : ""}`;
    btn.innerHTML = `
      <span class="option-letter">${letters[idx] || idx + 1}</span>
      <span>${escapeHtml(opt)}</span>
    `;
    btn.addEventListener("click", () => {
      state.answers[state.currentIndex] = idx;
      renderQuestion();
    });
    el.optionsBox.appendChild(btn);
  });

  el.prevBtn.disabled = state.currentIndex === 0;
  const isLast = state.currentIndex === total - 1;
  el.nextBtn.classList.toggle("hidden", isLast);
  el.submitBtn.classList.toggle("hidden", !isLast);
}

// ---------------- Scoring & Review ----------------
function handleSubmitQuiz() {
  const unanswered = state.answers.filter((a) => a === null).length;
  if (unanswered > 0) {
    const ok = confirm(`You have ${unanswered} unanswered question(s). Submit anyway?`);
    if (!ok) return;
  }

  stopTimer();

  const total = state.questions.length;
  let correct = 0;

  const reviewItems = state.questions.map((q, i) => {
    const userIdx = state.answers[i];
    const isCorrect = userIdx === q.correctIndex;
    if (isCorrect) correct += 1;

    const userText =
      userIdx === null ? "Not answered" : q.options[userIdx] ?? "Invalid selection";
    const correctText = q.options[q.correctIndex];

    return {
      index: i + 1,
      type: q.type,
      question: q.question,
      userText,
      correctText,
      explanation: q.explanation,
      isCorrect,
    };
  });

  const wrong = total - correct;
  const pct = total > 0 ? Math.round((correct / total) * 100) : 0;

  state.lastResult = {
    title: state.notesTitle || "Study Notes",
    score: correct,
    total,
    percent: pct,
    timeTaken: formatTime(state.elapsedSeconds),
    reviewItems,
  };

  el.reviewList.innerHTML = reviewItems
    .map(
      (item) => `
      <div class="review-item ${item.isCorrect ? "correct" : "wrong"}">
        <div class="review-head">
          <span class="review-num">Q${item.index} · ${item.type === "truefalse" ? "True/False" : "MCQ"}</span>
          <span class="badge ${item.isCorrect ? "badge-ok" : "badge-bad"}">
            ${item.isCorrect ? "Correct" : "Wrong"}
          </span>
        </div>
        <div class="review-question">${escapeHtml(item.question)}</div>
        <div class="review-line">Your answer: <strong>${escapeHtml(item.userText)}</strong></div>
        ${
          !item.isCorrect
            ? `<div class="review-line correct-text">Correct answer: ${escapeHtml(item.correctText)}</div>`
            : ""
        }
        <div class="explanation">💡 ${escapeHtml(item.explanation)}</div>
      </div>
    `
    )
    .join("");

  el.scoreCircle.style.setProperty("--pct", pct);
  el.scoreText.textContent = `${correct}/${total}`;
  el.percentText.textContent = `${pct}%`;
  el.correctCount.textContent = String(correct);
  el.wrongCount.textContent = String(wrong);

  if (pct >= 80) el.resultMessage.textContent = `Awesome job! (${formatTime(state.elapsedSeconds)}) 🎉`;
  else if (pct >= 50) el.resultMessage.textContent = `Good effort! (${formatTime(state.elapsedSeconds)}) 👍`;
  else el.resultMessage.textContent = `Keep practicing! (${formatTime(state.elapsedSeconds)}) 💪`;

  saveHistory({
    id: Date.now(),
    title: state.notesTitle || "Study Notes",
    score: correct,
    total,
    percent: pct,
    type: state.quizType,
    timeTaken: formatTime(state.elapsedSeconds),
    date: new Date().toLocaleString(),
  });

  showPanel("result");
}

function handleExportTxt() {
  if (!state.lastResult) {
    showToast("Complete a quiz first to export.");
    return;
  }

  const r = state.lastResult;
  const lines = [
    "Notes to Quiz - Study Report",
    `Topic: ${r.title}`,
    `Score: ${r.score}/${r.total} (${r.percent}%)`,
    `Time Taken: ${r.timeTaken}`,
    "",
    "Review:",
    ...r.reviewItems.flatMap((item) => [
      `Q${item.index} [${item.isCorrect ? "CORRECT" : "WRONG"}]: ${item.question}`,
      `  Your answer: ${item.userText}`,
      `  Correct answer: ${item.correctText}`,
      `  Explanation: ${item.explanation}`,
      "",
    ]),
  ];

  const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `notes-to-quiz-result-${Date.now()}.txt`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("Results exported as TXT!");
}

// ---------------- localStorage History ----------------
function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveHistory(entry) {
  const list = loadHistory();
  list.unshift(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 15)));
  renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  if (list.length === 0) {
    el.historyList.innerHTML = `<p class="muted">No quizzes taken yet. Generate one above!</p>`;
    return;
  }

  el.historyList.innerHTML = list
    .map(
      (item) => `
      <div class="history-item">
        <div>
          <div class="history-title">${escapeHtml(item.title)}</div>
          <div class="muted">${escapeHtml(item.date)} · ${escapeHtml(String(item.type).toUpperCase())}${item.timeTaken ? ` · ⏱ ${escapeHtml(item.timeTaken)}` : ""}</div>
        </div>
        <div class="history-score">${item.score}/${item.total} (${item.percent}%)</div>
      </div>
    `
    )
    .join("");
}

// ---------------- Events & Init ----------------
function initSlideNavigation() {
  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener("click", (e) => {
      const targetView = link.getAttribute("href").replace("#", "");
      if (!VIEW_ORDER.includes(targetView)) return;
      e.preventDefault();
      el.navLinks?.classList.remove("open");
      navigateToView(targetView, true);
    });
  });

  // Always start on Home on page refresh
  history.replaceState(null, "", "#home");
  navigateToView("home", false);
}

function initEvents() {
  el.menuBtn?.addEventListener("click", () => {
    el.navLinks?.classList.toggle("open");
  });

  el.navLinks?.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => el.navLinks.classList.remove("open"));
  });

  el.pdfInput?.addEventListener("change", handlePdfUpload);
  el.notes?.addEventListener("input", updateCharCount);

  el.sampleBtn?.addEventListener("click", () => {
    el.notes.value = SAMPLE_NOTES;
    if (el.pdfStatus) el.pdfStatus.textContent = "No PDF selected";
    updateCharCount();
    showToast("Sample notes loaded!");
  });

  el.clearBtn?.addEventListener("click", () => {
    el.notes.value = "";
    if (el.pdfStatus) el.pdfStatus.textContent = "No PDF selected";
    updateCharCount();
  });

  el.questionCount?.addEventListener("input", () => {
    el.countValue.textContent = el.questionCount.value;
  });

  el.generateBtn?.addEventListener("click", handleGenerateQuiz);

  el.prevBtn?.addEventListener("click", () => {
    if (state.currentIndex > 0) {
      state.currentIndex -= 1;
      renderQuestion();
    }
  });

  el.nextBtn?.addEventListener("click", () => {
    if (state.currentIndex < state.questions.length - 1) {
      state.currentIndex += 1;
      renderQuestion();
    }
  });

  el.submitBtn?.addEventListener("click", handleSubmitQuiz);

  el.exportTxtBtn?.addEventListener("click", handleExportTxt);

  el.restartBtn?.addEventListener("click", () => {
    state.currentIndex = 0;
    state.answers = new Array(state.questions.length).fill(null);
    showPanel("quiz");
    startTimer(true);
    renderQuestion();
  });

  el.newQuizBtn?.addEventListener("click", () => {
    stopTimer();
    showPanel("setup");
  });

  el.clearHistoryBtn?.addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    renderHistory();
    showToast("History cleared.");
  });

  document.addEventListener("keydown", (e) => {
    if (state.currentView !== "create" || el.quizPanel?.classList.contains("hidden")) return;
    const tag = document.activeElement?.tagName;
    if (tag === "TEXTAREA" || tag === "INPUT") return;

    const q = state.questions[state.currentIndex];
    if (!q) return;

    if (["1", "2", "3", "4"].includes(e.key)) {
      const idx = Number(e.key) - 1;
      if (idx < q.options.length) {
        state.answers[state.currentIndex] = idx;
        renderQuestion();
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (state.currentIndex < state.questions.length - 1) {
        state.currentIndex += 1;
        renderQuestion();
      } else {
        handleSubmitQuiz();
      }
    }
  });
}

if (el.year) el.year.textContent = String(new Date().getFullYear());
updateCharCount();
renderHistory();
initEvents();
initSlideNavigation();