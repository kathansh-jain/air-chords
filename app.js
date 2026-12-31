/**
 * Air Chords — Draw a chord in the air. Play it with one finger.
 *
 * Play modes:
 *  - Six-String Jam (`jam`): Two banks (A and B) with 6 editable chord strings
 *    each. Only the active bank renders on stage. Switch A <-> B with a
 *    deliberate one-hand open-palm rightward swipe in the mirrored camera view
 *    (plucks suppressed during the swipe), or click A / B buttons.
 *  - Free Chords (`chords`): Two-hand pinch to draw chord ribbons; short pull
 *    steps through the 4-chord bank.
 *  - Free Notes (`notes`): Two-hand pinch to draw single-note ribbons (C4..C5).
 */

import {
  FilesetResolver,
  HandLandmarker,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs";
import { PianoAudio } from "./audio.js";
import { AdaptiveHandTracker } from "./tracking.js";
import {
  DEFAULT_BANK,
  DEFAULT_JAM_BANKS,
  DEFAULT_NOTE_OCTAVE,
  DEFAULT_PULL_SENSITIVITY,
  EXACT_NOTE_OPTIONS,
  NOTE_OCTAVE_MAX,
  NOTE_OCTAVE_MIN,
  PRESET_BANKS,
  PULL_STEP_COUNT,
  QUALITIES,
  ROOTS,
  createNoteFromRootOctave,
  getChordById,
  getOctaveRangeLabel,
  getSensitivityLabel,
  getStringAccent,
  normalizeJamState,
  pushRecentChord,
  resolveFreeNoteDraft,
  searchChords,
  selectNoteByStringLength,
  selectStepByPullDelta,
  swapJamChordOrder,
  toggleJamBank,
} from "./chords.js";
import {
  DEFAULT_PLUCK_COOLDOWN_MS,
  ENDPOINT_GRAB_RADIUS_PX,
  ENDPOINT_GRAB_RADIUS_TOUCH_PX,
  FINGERTIP_COLORS,
  MIN_STRING_LENGTH_PX,
  PalmSwipeDetector,
  applyEndpointResize,
  buildJamStrings,
  canvasToLandmark,
  computeStatusFlags,
  createLockedString,
  distance,
  evaluateSwipeAcrossStrings,
  findNearestEndpoint,
  getFingertips,
  getNormalizedLengthRatio,
  getStringLabelPosition,
  getTouchParamT,
  isOpenPalm,
  isPinching,
  landmarkToCanvas,
  resolveStringPixels,
} from "./geometry.js";

const MEDIAPIPE_WASM_URL =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm";
const HAND_MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task";

const MAX_TRACK_MATCH_PX = 240;
const VIBRATION_DURATION_MS = 1450;
const RIPPLE_DURATION_MS = 680;
const SPARK_DURATION_MS = 520;
const BANK_SLIDE_DURATION_MS = 380;
const TAP_PLUCK_RADIUS_PX = 22;

const STORAGE_KEY_BANK = "air-chords-bank-v1";
const STORAGE_KEY_SENSITIVITY = "air-chords-sensitivity-v1";
const STORAGE_KEY_JAM = "air-chords-six-string-v1";
const STORAGE_KEY_SEEN_TIPS = "air-chords-seen-tips-v1";
const STORAGE_KEY_FREE_NOTES = "air-chords-free-notes-v1";

const SLOT_LABELS = ["Start", "Short", "Med", "Far"];

// DOM references
const appShell = document.getElementById("appShell");
const stage = document.getElementById("stage");
const video = document.getElementById("webcam");
const canvas = document.getElementById("overlay");
const ctx = canvas.getContext("2d");

const welcomeOverlay = document.getElementById("welcomeOverlay");
const heroTaglineEl = document.getElementById("heroTagline");
const guideSubnoteEl = document.getElementById("guideSubnote");
const guideStepsEl = document.getElementById("guideSteps");
const startCameraBtn = document.getElementById("startCameraBtn");
const startPointerBtn = document.getElementById("startPointerBtn");
const cameraErrorOverlay = document.getElementById("cameraErrorOverlay");
const cameraErrorMessage = document.getElementById("cameraErrorMessage");
const fallbackPointerBtn = document.getElementById("fallbackPointerBtn");
const retryCameraBtn = document.getElementById("retryCameraBtn");

const toolbar = document.getElementById("toolbar");
const undoBtn = document.getElementById("undoBtn");
const clearBtn = document.getElementById("clearBtn");
const octaveControl = document.getElementById("octaveControl");
const octDownBtn = document.getElementById("octDownBtn");
const octUpBtn = document.getElementById("octUpBtn");
const octRangeLabel = document.getElementById("octRangeLabel");
const exactNoteBtn = document.getElementById("exactNoteBtn");
const exactNoteBar = document.getElementById("exactNoteBar");
const exactStageLabel = document.getElementById("exactStageLabel");
const exactRootSelect = document.getElementById("exactRootSelect");
const exactOctaveSelect = document.getElementById("exactOctaveSelect");
const exactAuditionBtn = document.getElementById("exactAuditionBtn");
const exactUseLengthBtn = document.getElementById("exactUseLengthBtn");
const settingsBtn = document.getElementById("settingsBtn");
const helpBtn = document.getElementById("helpBtn");
const fullscreenBtn = document.getElementById("fullscreenBtn");
const exitPerfBtn = document.getElementById("exitPerfBtn");

const firstPlayCoachEl = document.getElementById("firstPlayCoach");
const coachTextEl = document.getElementById("coachText");

const helpPanel = document.getElementById("helpPanel");
const closeHelpBtn = document.getElementById("closeHelpBtn");
const helpTabJam = document.getElementById("helpTabJam");
const helpTabFree = document.getElementById("helpTabFree");
const helpTabPointer = document.getElementById("helpTabPointer");
const helpBankABtn = document.getElementById("helpBankABtn");
const helpBankBBtn = document.getElementById("helpBankBBtn");

const bottomHud = document.getElementById("bottomHud");
const jamBankHud = document.getElementById("jamBankHud");
const bankABtn = document.getElementById("bankABtn");
const bankBBtn = document.getElementById("bankBBtn");
const bankSwipeStatusEl = document.getElementById("bankSwipeStatus");
const pointerModeToggle = document.getElementById("pointerModeToggle");
const modeDrawBtn = document.getElementById("modeDrawBtn");
const modePluckBtn = document.getElementById("modePluckBtn");
const pointerHint = document.getElementById("pointerHint");
const resizeTipEl = document.getElementById("resizeTip");
const recentItemsEl = document.getElementById("recentItems");

// Settings drawer
const settingsDrawer = document.getElementById("settingsDrawer");
const closeDrawerBtn = document.getElementById("closeDrawerBtn");
const switchCameraBtn = document.getElementById("switchCameraBtn");
const switchPointerBtn = document.getElementById("switchPointerBtn");
const sensitivitySlider = document.getElementById("sensitivitySlider");
const sensitivityLabel = document.getElementById("sensitivityLabel");
const perfBtn = document.getElementById("perfBtn");
const debugBtn = document.getElementById("debugBtn");

const jamBankSection = document.getElementById("jamBankSection");
const jamEditingHintEl = document.getElementById("jamEditingHint");
const editBankABtn = document.getElementById("editBankABtn");
const editBankBBtn = document.getElementById("editBankBBtn");
const jamChordListEl = document.getElementById("jamChordList");

const freeBankSection = document.getElementById("freeBankSection");
const freeNotesSettingsSection = document.getElementById("freeNotesSettingsSection");
const drawerNotesModeHint = document.getElementById("drawerNotesModeHint");
const drawerLengthModeBtn = document.getElementById("drawerLengthModeBtn");
const drawerExactModeBtn = document.getElementById("drawerExactModeBtn");
const drawerExactRootSelect = document.getElementById("drawerExactRootSelect");
const drawerExactOctaveSelect = document.getElementById("drawerExactOctaveSelect");
const drawerExactPlayBtn = document.getElementById("drawerExactPlayBtn");
const bankSlotsEl = document.getElementById("bankSlots");
const editingSlotHintEl = document.getElementById("editingSlotHint");
const presetGridEl = document.getElementById("presetGrid");
const builderReadoutEl = document.getElementById("builderReadout");
const auditionBtn = document.getElementById("auditionBtn");
const rootGridEl = document.getElementById("rootGrid");
const qualityGridEl = document.getElementById("qualityGrid");
const chordSearchEl = document.getElementById("chordSearch");
const searchResultsEl = document.getElementById("searchResults");

// Debug elements (hidden by default)
const debugPanel = document.getElementById("debugPanel");
const debugModeValueEl = document.getElementById("debugModeValue");
const debugBankValueEl = document.getElementById("debugBankValue");
const handsCountEl = document.getElementById("handsCount");
const fingertipsCountEl = document.getElementById("fingertipsCount");
const stringsCountEl = document.getElementById("stringsCount");
const drawingValueEl = document.getElementById("drawingValue");
const pullStepValueEl = document.getElementById("pullStepValue");
const messageValueEl = document.getElementById("messageValue");
const drawingStatusEl = document.getElementById("drawingStatus");

const audio = new PianoAudio();
const palmSwipeDetector = new PalmSwipeDetector();
const handTracker = new AdaptiveHandTracker();

function loadInitialBank() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_BANK) || "null");
    if (Array.isArray(saved) && saved.length === PULL_STEP_COUNT) {
      return saved.map((id) => getChordById(id).id);
    }
  } catch {
    // Ignore storage errors.
  }
  return [...DEFAULT_BANK];
}

function loadInitialSensitivity() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SENSITIVITY);
    if (raw === null || raw.trim() === "") return DEFAULT_PULL_SENSITIVITY;
    const saved = Number(raw);
    if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
  } catch {
    // Ignore storage errors.
  }
  return DEFAULT_PULL_SENSITIVITY;
}

function loadInitialJamState() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_JAM) || "null");
    return normalizeJamState(raw);
  } catch {
    return normalizeJamState({ activeBank: "A", banks: DEFAULT_JAM_BANKS });
  }
}

function loadSeenTips() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY_SEEN_TIPS) || "[]");
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveSeenTips(seenSet) {
  try {
    localStorage.setItem(STORAGE_KEY_SEEN_TIPS, JSON.stringify([...seenSet]));
  } catch {
    // Ignore storage errors.
  }
}

function loadFreeNotesPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY_FREE_NOTES) || "null");
    if (raw && typeof raw === "object") {
      const validRoot = EXACT_NOTE_OPTIONS.some((o) => o.id === raw.exactNoteRootId)
        ? raw.exactNoteRootId
        : "e";
      const validOct =
        Number.isFinite(raw.exactNoteOctave) && raw.exactNoteOctave >= 2 && raw.exactNoteOctave <= 7
          ? Math.round(raw.exactNoteOctave)
          : 6;
      const validBase =
        Number.isFinite(raw.noteBaseOctave) &&
        raw.noteBaseOctave >= NOTE_OCTAVE_MIN &&
        raw.noteBaseOctave <= NOTE_OCTAVE_MAX
          ? Math.round(raw.noteBaseOctave)
          : DEFAULT_NOTE_OCTAVE;
      return {
        noteBaseOctave: validBase,
        noteSelectionMode: raw.noteSelectionMode === "exact" ? "exact" : "length",
        exactNoteRootId: validRoot,
        exactNoteOctave: validOct,
      };
    }
  } catch {
    // Ignore storage errors.
  }
  return {
    noteBaseOctave: DEFAULT_NOTE_OCTAVE,
    noteSelectionMode: "length",
    exactNoteRootId: "e",
    exactNoteOctave: 6,
  };
}

const initialJam = loadInitialJamState();
const initialFreeNotes = loadFreeNotesPrefs();

const state = {
  // Input mode: "idle" | "camera" | "pointer"
  mode: "idle",
  // Play mode: "jam" | "chords" | "notes"
  playMode: "jam",
  rafStarted: false,
  isPerformanceMode: false,

  // Camera & MediaPipe state
  stream: null,
  handLandmarker: null,
  lastVideoTime: -1,
  handsCount: 0,
  fingertipsCount: 0,

  // Pointer (mouse/touch) state
  pointerAction: "draw", // "draw" | "pluck"
  activePointerId: null,
  pointerPos: null,
  pointerDownPos: null,
  pointerPrevPos: null,
  pointerStartNorm: null,
  pointerMoved: false,

  // Six-String Jam (two saved banks of 6 editable strings)
  jam: initialJam,
  editingJamBank: initialJam.activeBank,
  editingJamIndex: 0,
  jamStrings: buildJamStrings(
    initialJam.banks[initialJam.activeBank],
    initialJam.activeBank,
    getChordById,
    getStringAccent
  ),
  outgoingJamStrings: null,
  bankTransitionStartMs: -Infinity,
  bankTransitionUntilMs: -Infinity,

  // Free-draw Chords 4-chord bank & pull sensitivity
  bank: loadInitialBank(),
  editingSlot: 0,
  pullSensitivity: loadInitialSensitivity(),

  // Free Notes octave range & Exact Note state (persisted locally; never alters locked strings)
  noteBaseOctave: initialFreeNotes.noteBaseOctave,
  noteSelectionMode: initialFreeNotes.noteSelectionMode, // "length" (default) | "exact"
  exactNoteRootId: initialFreeNotes.exactNoteRootId,
  exactNoteOctave: initialFreeNotes.exactNoteOctave,

  // Active anchor-based pull drawing state (Free Chords / Free Notes)
  isDrawing: false,
  drawAnchorRatio: 0,
  draftString: null,

  // One-hand / pointer endpoint resize state (Free Chords / Free Notes only)
  hoverEndpoint: null, // { stringId, endpoint }
  activeResize: null,  // { source, trackId?, pointerId?, stringId, endpoint }

  // Free-draw placed ribbons (separate from Six-String Jam)
  nextStringId: 1,
  freeChordStrings: [],
  freeNoteStrings: [],

  // Last 4 chords/notes played
  recentChords: [],

  // Visual effects
  ripples: [],
  sparks: [],

  // Hand tracking state across frames
  nextTrackId: 1,
  prevTracks: [],

  // Visual help panel state & live palm-swipe status
  seenTips: loadSeenTips(),
  activeHelpTab: "jam",
  swipeStatus: "idle",
  lastBankSwitchDisplayUntilMs: -Infinity,

  // Lightweight first-play onboarding cue (auto-dismisses after first pluck)
  hasFirstPluckCompleted: false,
  firstPlayPhase: "none", // "none"|"starting"|"show-hands"|"hands-detected"|"action"|"celebrate"|"done"
  handsDetectedUntilMs: -Infinity,
  celebrateUntilMs: -Infinity,
  firstPlayLabel: "",
  firstPluckFlashStringId: null,
  firstPluckFlashStartMs: -Infinity,
  coachDismissTimer: null,

  statusMessage: "Ready",
};

// Event wiring
startCameraBtn.addEventListener("click", handleStartCamera);
retryCameraBtn.addEventListener("click", handleStartCamera);
startPointerBtn.addEventListener("click", handleStartPointerMode);
fallbackPointerBtn.addEventListener("click", handleStartPointerMode);

undoBtn.addEventListener("click", handleUndoLast);
clearBtn.addEventListener("click", handleClearAll);
octDownBtn.addEventListener("click", () => shiftNoteOctave(-1));
octUpBtn.addEventListener("click", () => shiftNoteOctave(1));
exactNoteBtn.addEventListener("click", () => setNoteSelectionMode(state.noteSelectionMode === "exact" ? "length" : "exact"));
exactUseLengthBtn.addEventListener("click", () => setNoteSelectionMode("length"));
exactRootSelect.addEventListener("change", () => updateExactNoteSelection("stage"));
exactOctaveSelect.addEventListener("change", () => updateExactNoteSelection("stage"));
exactAuditionBtn.addEventListener("click", handleAuditionExactNote);
drawerLengthModeBtn.addEventListener("click", () => setNoteSelectionMode("length"));
drawerExactModeBtn.addEventListener("click", () => setNoteSelectionMode("exact"));
drawerExactRootSelect.addEventListener("change", () => updateExactNoteSelection("drawer"));
drawerExactOctaveSelect.addEventListener("change", () => updateExactNoteSelection("drawer"));
drawerExactPlayBtn.addEventListener("click", handleAuditionExactNote);
settingsBtn.addEventListener("click", () => toggleDrawer());
helpBtn.addEventListener("click", () => toggleHelpPanel());
closeHelpBtn.addEventListener("click", dismissHelpPanel);
closeDrawerBtn.addEventListener("click", () => toggleDrawer(false));
fullscreenBtn.addEventListener("click", handleToggleFullscreen);
exitPerfBtn.addEventListener("click", () => setPerformanceMode(false));

bankABtn.addEventListener("click", () => switchJamBank("A", "button"));
bankBBtn.addEventListener("click", () => switchJamBank("B", "button"));
helpBankABtn.addEventListener("click", () => switchJamBank("A", "button"));
helpBankBBtn.addEventListener("click", () => switchJamBank("B", "button"));

for (const tabBtn of document.querySelectorAll("[data-help-tab]")) {
  tabBtn.addEventListener("click", () => showHelpTab(tabBtn.dataset.helpTab));
}
editBankABtn.addEventListener("click", () => selectEditingJamBank("A"));
editBankBBtn.addEventListener("click", () => selectEditingJamBank("B"));

modeDrawBtn.addEventListener("click", () => setPointerAction("draw"));
modePluckBtn.addEventListener("click", () => setPointerAction("pluck"));

switchCameraBtn.addEventListener("click", () => {
  toggleDrawer(false);
  handleStartCamera();
});
switchPointerBtn.addEventListener("click", () => {
  toggleDrawer(false);
  handleStartPointerMode();
});

for (const btn of document.querySelectorAll("[data-play-mode]")) {
  btn.addEventListener("click", () => setPlayMode(btn.dataset.playMode));
}

sensitivitySlider.addEventListener("input", handleSensitivityChange);
perfBtn.addEventListener("click", () => {
  toggleDrawer(false);
  setPerformanceMode(!state.isPerformanceMode);
});
debugBtn.addEventListener("click", handleToggleDebug);
auditionBtn.addEventListener("click", handleAuditionEditedChord);
chordSearchEl.addEventListener("input", renderSearchResults);

// Pointer events for mouse/touch play
canvas.addEventListener("pointerdown", handlePointerDown);
canvas.addEventListener("pointermove", handlePointerMove);
canvas.addEventListener("pointerup", handlePointerUp);
canvas.addEventListener("pointercancel", handlePointerUp);
canvas.addEventListener("pointerleave", handlePointerLeave);

document.addEventListener("fullscreenchange", handleFullscreenChange);
window.addEventListener("resize", syncCanvasSize);
window.addEventListener("keydown", handleKeyDown);

if (typeof ResizeObserver !== "undefined") {
  const ro = new ResizeObserver(syncCanvasSize);
  ro.observe(stage);
}

// Initial render
populateExactRootSelect();
sensitivitySlider.value = String(state.pullSensitivity);
updateSensitivityUI();
updateFreeNotesControlsUI();
syncPlayModeUI();
renderJamBankHud();
renderJamEditorUI();
renderFreeBankUI();
renderPresetGrid();
renderBuilderGrids();
updateActionButtons();
updateDebugUI();
syncCanvasSize();

function savePreferences() {
  try {
    localStorage.setItem(STORAGE_KEY_BANK, JSON.stringify(state.bank));
    localStorage.setItem(STORAGE_KEY_SENSITIVITY, String(state.pullSensitivity));
    localStorage.setItem(STORAGE_KEY_JAM, JSON.stringify(state.jam));
    localStorage.setItem(
      STORAGE_KEY_FREE_NOTES,
      JSON.stringify({
        noteBaseOctave: state.noteBaseOctave,
        noteSelectionMode: state.noteSelectionMode,
        exactNoteRootId: state.exactNoteRootId,
        exactNoteOctave: state.exactNoteOctave,
      })
    );
  } catch {
    // Non-fatal if storage is blocked.
  }
}

function getActiveStringsList() {
  if (state.playMode === "jam") return state.jamStrings;
  if (state.playMode === "notes") return state.freeNoteStrings;
  return state.freeChordStrings;
}

function setPlayMode(nextMode) {
  if (!["jam", "chords", "notes"].includes(nextMode)) return;
  state.playMode = nextMode;
  state.isDrawing = false;
  state.draftString = null;
  state.hoverEndpoint = null;
  state.activeResize = null;
  palmSwipeDetector.reset();

  if (nextMode === "jam") {
    state.jamStrings = buildJamStrings(
      state.jam.banks[state.jam.activeBank],
      state.jam.activeBank,
      getChordById,
      getStringAccent
    );
    state.outgoingJamStrings = null;
  }

  syncPlayModeUI();
  renderBuilderGrids();
  updateActionButtons();
  updatePointerHint();
  updateSwipeStatusBadge("idle");
  updateDebugUI();
  if (!state.hasFirstPluckCompleted && state.mode !== "idle") {
    updateFirstPlayCoach(performance.now());
  }
}

function getCoachActionPrompt() {
  if (state.mode === "pointer") {
    if (state.playMode === "jam") return "Swipe or tap across this string.";
    return getActiveStringsList().length === 0
      ? "Drag to draw a string."
      : "Swipe or tap across this string.";
  }
  if (state.playMode === "jam") {
    return "Move one fingertip across this string.";
  }
  return getActiveStringsList().length === 0
    ? "Pinch to draw a string."
    : "Move one fingertip across this string.";
}

function getCoachHighlightStringId() {
  if (state.hasFirstPluckCompleted || state.firstPlayPhase !== "action") return null;
  const active = getActiveStringsList();
  return active.length > 0 ? active[0].id : null;
}

function setCoachVisual(text, variant = "default") {
  if (!firstPlayCoachEl || !coachTextEl) return;
  if (!text || state.isPerformanceMode) {
    firstPlayCoachEl.classList.add("hidden");
    return;
  }

  coachTextEl.textContent = text;
  firstPlayCoachEl.classList.remove("hidden", "is-fading", "is-detecting", "is-success");
  if (variant === "detecting") firstPlayCoachEl.classList.add("is-detecting");
  if (variant === "success") firstPlayCoachEl.classList.add("is-success");

  const exactBarVisible =
    state.playMode === "notes" && state.noteSelectionMode === "exact" && !exactNoteBar.classList.contains("hidden");
  firstPlayCoachEl.style.top = exactBarVisible ? "104px" : "";
}

function updateFirstPlayCoach(nowMs) {
  if (state.hasFirstPluckCompleted && state.firstPlayPhase !== "celebrate") {
    firstPlayCoachEl?.classList.add("hidden");
    return;
  }
  if (state.firstPlayPhase === "done" || state.firstPlayPhase === "none") {
    firstPlayCoachEl?.classList.add("hidden");
    return;
  }

  if (state.firstPlayPhase === "celebrate") {
    if (nowMs >= state.celebrateUntilMs) {
      state.firstPlayPhase = "done";
      firstPlayCoachEl?.classList.add("is-fading");
      setTimeout(() => {
        if (state.firstPlayPhase === "done") {
          firstPlayCoachEl?.classList.add("hidden");
        }
      }, 260);
    } else {
      setCoachVisual(`♪ ${state.firstPlayLabel}`, "success");
    }
    return;
  }

  if (state.mode === "camera") {
    if (state.firstPlayPhase === "starting") {
      setCoachVisual("Starting camera…", "default");
      return;
    }
    if (state.handsCount === 0) {
      state.firstPlayPhase = "show-hands";
      setCoachVisual("Show your hands", "default");
      return;
    }
    if (state.firstPlayPhase === "show-hands") {
      state.firstPlayPhase = "hands-detected";
      state.handsDetectedUntilMs = nowMs + 900;
      setCoachVisual("Hands detected", "detecting");
      return;
    }
    if (state.firstPlayPhase === "hands-detected") {
      if (nowMs < state.handsDetectedUntilMs) {
        setCoachVisual("Hands detected", "detecting");
        return;
      }
      state.firstPlayPhase = "action";
    }
    setCoachVisual(getCoachActionPrompt(), "detecting");
    return;
  }

  if (state.mode === "pointer") {
    state.firstPlayPhase = "action";
    setCoachVisual(getCoachActionPrompt(), "detecting");
  }
}

function triggerFirstPluckCelebration(str, playedName, nowMs) {
  if (state.hasFirstPluckCompleted) return;
  state.hasFirstPluckCompleted = true;
  state.firstPlayPhase = "celebrate";
  state.firstPlayLabel = playedName;
  state.celebrateUntilMs = nowMs + 1650;
  state.firstPluckFlashStringId = str.id;
  state.firstPluckFlashStartMs = nowMs;
  setCoachVisual(`♪ ${playedName}`, "success");

  if (state.coachDismissTimer) clearTimeout(state.coachDismissTimer);
  state.coachDismissTimer = setTimeout(() => {
    state.firstPlayPhase = "done";
    firstPlayCoachEl?.classList.add("is-fading");
    setTimeout(() => firstPlayCoachEl?.classList.add("hidden"), 280);
  }, 1650);
}

function getHelpTipKeyForCurrentState() {
  if (state.mode === "pointer") return "pointer";
  return state.playMode === "jam" ? "jam" : "free";
}

function maybeAutoShowHelpTip() {
  // Keep first-play focused on one lightweight cue at a time; ? opens full guide anytime.
  if (state.mode === "idle" || state.isPerformanceMode || !state.hasFirstPluckCompleted) return;
  const tipKey = getHelpTipKeyForCurrentState();
  if (!state.seenTips.has(tipKey)) {
    state.seenTips.add(tipKey);
    saveSeenTips(state.seenTips);
    openHelpPanel(tipKey);
  }
}

function openHelpPanel(tabKey = null) {
  if (state.isPerformanceMode) return;
  const key = tabKey || getHelpTipKeyForCurrentState();
  showHelpTab(key);
  helpPanel.classList.remove("hidden");
  helpBtn.classList.add("is-active");
  helpBtn.setAttribute("aria-expanded", "true");
}

function dismissHelpPanel() {
  helpPanel.classList.add("hidden");
  helpBtn.classList.remove("is-active");
  helpBtn.setAttribute("aria-expanded", "false");
}

function toggleHelpPanel() {
  if (helpPanel.classList.contains("hidden")) {
    openHelpPanel();
  } else {
    dismissHelpPanel();
  }
}

function showHelpTab(tabKey) {
  const validKey = ["jam", "free", "pointer"].includes(tabKey) ? tabKey : "jam";
  state.activeHelpTab = validKey;
  helpTabJam.classList.toggle("hidden", validKey !== "jam");
  helpTabFree.classList.toggle("hidden", validKey !== "free");
  helpTabPointer.classList.toggle("hidden", validKey !== "pointer");

  for (const btn of document.querySelectorAll("[data-help-tab]")) {
    const active = btn.dataset.helpTab === validKey;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
  }
}

function updateSwipeStatusBadge(swipeStatus) {
  state.swipeStatus = swipeStatus;
  if (!bankSwipeStatusEl) return;

  bankSwipeStatusEl.classList.remove("is-ready", "is-swiping", "is-switched");

  if (state.mode === "pointer") {
    bankSwipeStatusEl.textContent =
      performance.now() < state.lastBankSwitchDisplayUntilMs
        ? `Bank switched → ${state.jam.activeBank}`
        : "Tap A / B";
    if (performance.now() < state.lastBankSwitchDisplayUntilMs) {
      bankSwipeStatusEl.classList.add("is-switched");
    }
    return;
  }

  if (swipeStatus === "switched" || performance.now() < state.lastBankSwitchDisplayUntilMs) {
    bankSwipeStatusEl.textContent = `Bank switched → ${state.jam.activeBank}`;
    bankSwipeStatusEl.classList.add("is-switched");
  } else if (swipeStatus === "swiping") {
    bankSwipeStatusEl.textContent = "Swiping →";
    bankSwipeStatusEl.classList.add("is-swiping");
  } else if (swipeStatus === "ready") {
    bankSwipeStatusEl.textContent = "Swipe ready";
    bankSwipeStatusEl.classList.add("is-ready");
  } else if (swipeStatus === "cooldown") {
    bankSwipeStatusEl.textContent = "Hold steady…";
  } else {
    bankSwipeStatusEl.textContent = "Open palm →";
  }
}

function syncPlayModeUI() {
  const isJam = state.playMode === "jam";
  const isChords = state.playMode === "chords";
  const isNotes = state.playMode === "notes";

  for (const btn of document.querySelectorAll("[data-play-mode]")) {
    const active = btn.dataset.playMode === state.playMode;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-pressed", String(active));
  }

  renderWelcomeGuide();

  undoBtn.classList.toggle("hidden", isJam);
  clearBtn.classList.toggle("hidden", isJam);
  octaveControl.classList.toggle("hidden", !isNotes);
  exactNoteBtn.classList.toggle("hidden", !isNotes);
  exactNoteBar.classList.toggle("hidden", !(isNotes && state.noteSelectionMode === "exact"));
  jamBankHud.classList.toggle("hidden", !isJam);

  jamBankSection.classList.toggle("hidden", !isJam);
  freeBankSection.classList.toggle("hidden", !isChords);
  freeNotesSettingsSection.classList.toggle("hidden", !isNotes);

  if (state.mode === "pointer") {
    pointerModeToggle.classList.toggle("hidden", isJam);
    canvas.classList.toggle("is-pluck-cursor", isJam || state.pointerAction === "pluck");
  }
}

function renderWelcomeGuide() {
  if (!heroTaglineEl || !guideStepsEl || !guideSubnoteEl) return;
  const copy = getWelcomeGuideCopy(state.playMode);
  heroTaglineEl.textContent = copy.tagline;
  guideSubnoteEl.textContent = copy.subnote;
  guideStepsEl.classList.toggle("is-four", copy.steps.length === 4);
  guideStepsEl.innerHTML = "";

  for (const step of copy.steps) {
    const card = document.createElement("div");
    card.className = "guide-step";

    const demo = document.createElement("div");
    demo.className = "guide-demo";
    demo.innerHTML = step.svg;

    const title = document.createElement("span");
    title.className = "guide-step-title";
    title.textContent = step.title;

    const desc = document.createElement("span");
    desc.className = "guide-step-copy";
    desc.textContent = step.copy;

    card.append(demo, title, desc);
    guideStepsEl.appendChild(card);
  }
}

function getWelcomeGuideCopy(playMode) {
  if (playMode === "chords") {
    return {
      tagline: "Draw your own chord ribbons in mid-air.",
      subnote: "Each pull picks from your 4-chord bank. Resize either end anytime without retuning.",
      steps: buildFreeDrawGuideSteps("Am"),
    };
  }
  if (playMode === "notes") {
    return {
      tagline: "Draw single-note ribbons across any octave.",
      subnote: "Use − / + to shift octaves by 12 semitones, or Exact Note for a pitch like E6 or D♯5.",
      steps: buildFreeDrawGuideSteps("E5"),
    };
  }
  return {
    tagline: "Pluck one of six ready-made strings.",
    subnote: "Two saved banks of 6 chords — switch anytime with the A/B buttons.",
    steps: [
      {
        title: "Pluck",
        copy: "Cross an index fingertip over any glowing string.",
        svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
          <line x1="12" y1="18" x2="104" y2="18" stroke="rgba(56,189,248,0.3)" stroke-width="3" stroke-linecap="round"/>
          <line x1="12" y1="32" x2="104" y2="32" stroke="#fb7185" stroke-width="4.5" stroke-linecap="round"/>
          <line x1="12" y1="32" x2="104" y2="32" stroke="#fffdf7" stroke-width="1.3" stroke-linecap="round"/>
          <line x1="12" y1="46" x2="104" y2="46" stroke="rgba(52,211,153,0.3)" stroke-width="3" stroke-linecap="round"/>
          <circle class="d-pluck-ripple" cx="58" cy="32" r="10" stroke="#fde047" stroke-width="1.8"/>
          <g class="d-pluck-finger">
            <rect x="52" y="13" width="12" height="22" rx="6" fill="rgba(248,250,252,0.18)" stroke="#e2e8f0" stroke-width="1.4"/>
            <circle cx="58" cy="31" r="4.2" fill="#38bdf8"/>
            <circle cx="58" cy="31" r="1.8" fill="#ffffff"/>
          </g>
        </svg>`,
      },
      {
        title: "Switch A / B",
        copy: "Tap A or B to swap between two 6-chord banks.",
        svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
          <g class="d-bank-a">
            <line x1="14" y1="18" x2="102" y2="18" stroke="#38bdf8" stroke-width="3.5" stroke-linecap="round"/>
            <line x1="14" y1="29" x2="102" y2="29" stroke="#fb7185" stroke-width="3.5" stroke-linecap="round"/>
          </g>
          <g class="d-bank-b">
            <line x1="14" y1="18" x2="102" y2="18" stroke="#a78bfa" stroke-width="3.5" stroke-linecap="round"/>
            <line x1="14" y1="29" x2="102" y2="29" stroke="#34d399" stroke-width="3.5" stroke-linecap="round"/>
          </g>
          <rect class="d-btn-a" x="32" y="39" width="23" height="16" rx="8" fill="#fbbf24"/>
          <rect class="d-btn-b" x="61" y="39" width="23" height="16" rx="8" fill="rgba(255,255,255,0.14)"/>
          <text x="43.5" y="50.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="#0f172a">A</text>
          <text x="72.5" y="50.5" text-anchor="middle" font-size="9.5" font-weight="800" fill="#f8fafc">B</text>
        </svg>`,
      },
      {
        title: "Customize",
        copy: "Edit chords or order in Settings — saved locally.",
        svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
          <rect x="20" y="13" width="76" height="10" rx="5" fill="rgba(56,189,248,0.22)" stroke="#38bdf8" stroke-width="1.2"/>
          <circle cx="29" cy="18" r="2.8" fill="#38bdf8"/>
          <rect x="37" y="16.4" width="28" height="3.2" rx="1.6" fill="#e2e8f0" opacity="0.8"/>
          <rect x="20" y="27" width="76" height="10" rx="5" fill="rgba(251,113,133,0.22)" stroke="#fb7185" stroke-width="1.2"/>
          <circle cx="29" cy="32" r="2.8" fill="#fb7185"/>
          <rect x="37" y="30.4" width="38" height="3.2" rx="1.6" fill="#e2e8f0" opacity="0.8"/>
          <rect x="20" y="41" width="76" height="10" rx="5" fill="rgba(52,211,153,0.22)" stroke="#34d399" stroke-width="1.2"/>
          <circle cx="29" cy="46" r="2.8" fill="#34d399"/>
          <rect x="37" y="44.4" width="22" height="3.2" rx="1.6" fill="#e2e8f0" opacity="0.8"/>
          <text x="88" y="34.5" text-anchor="middle" font-size="8.5" font-weight="700" fill="#fde68a">↑↓</text>
        </svg>`,
      },
    ],
  };
}

function buildFreeDrawGuideSteps(sampleLabel) {
  return [
    {
      title: "Pinch",
      copy: "Touch gold thumb + cyan index on both hands.",
      svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
        <g transform="translate(8,0)">
          <rect x="14" y="30" width="18" height="19" rx="7" fill="rgba(248,250,252,0.14)" stroke="#cbd5e1" stroke-width="1.2"/>
          <path class="d-pinch-thumb" d="M16 34 L25 22" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
          <path class="d-pinch-index" d="M26 30 L27 19" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
          <circle class="d-pinch-glow" cx="26" cy="20" r="8" fill="rgba(253,224,71,0.28)"/>
          <circle class="d-pinch-thumb" cx="25" cy="22" r="3" fill="#fde047"/>
          <circle class="d-pinch-index" cx="27" cy="19" r="3" fill="#7dd3fc"/>
        </g>
        <g transform="translate(56,0)">
          <rect x="14" y="30" width="18" height="19" rx="7" fill="rgba(248,250,252,0.14)" stroke="#cbd5e1" stroke-width="1.2"/>
          <path class="d-pinch-thumb" d="M30 34 L21 22" stroke="#fbbf24" stroke-width="4" stroke-linecap="round"/>
          <path class="d-pinch-index" d="M20 30 L19 19" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
          <circle class="d-pinch-glow" cx="20" cy="20" r="8" fill="rgba(253,224,71,0.28)"/>
          <circle class="d-pinch-thumb" cx="21" cy="22" r="3" fill="#fde047"/>
          <circle class="d-pinch-index" cx="19" cy="19" r="3" fill="#7dd3fc"/>
        </g>
      </svg>`,
    },
    {
      title: "Stretch",
      copy: "Pull both hands apart to choose the pitch.",
      svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
        <g class="d-arrow-pulse">
          <path d="M40 16 L24 16 M29 11 L24 16 L29 21" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
          <path d="M76 16 L92 16 M87 11 L92 16 L87 21" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
        </g>
        <line class="d-stretch-line" x1="28" y1="36" x2="88" y2="36" stroke="#38bdf8" stroke-width="4.5" stroke-linecap="round"/>
        <line class="d-stretch-line" x1="28" y1="36" x2="88" y2="36" stroke="#fffdf7" stroke-width="1.3" stroke-linecap="round"/>
        <g class="d-stretch-left">
          <circle cx="28" cy="36" r="5" fill="#fbbf24"/>
          <circle cx="28" cy="36" r="2" fill="#fffdf0"/>
          <rect x="19" y="42" width="16" height="12" rx="5" fill="rgba(248,250,252,0.14)" stroke="#cbd5e1" stroke-width="1.2"/>
        </g>
        <g class="d-stretch-right">
          <circle cx="88" cy="36" r="5" fill="#38bdf8"/>
          <circle cx="88" cy="36" r="2" fill="#fffdf0"/>
          <rect x="81" y="42" width="16" height="12" rx="5" fill="rgba(248,250,252,0.14)" stroke="#cbd5e1" stroke-width="1.2"/>
        </g>
      </svg>`,
    },
    {
      title: "Release",
      copy: "Open your fingers to lock the ribbon in place.",
      svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
        <line x1="20" y1="44" x2="96" y2="44" stroke="#2dd4bf" stroke-width="4.2" stroke-linecap="round"/>
        <line x1="20" y1="44" x2="96" y2="44" stroke="#fffdf7" stroke-width="1.2" stroke-linecap="round"/>
        <rect x="44" y="21" width="28" height="15" rx="7.5" fill="rgba(5,11,24,0.9)" stroke="#2dd4bf" stroke-width="1.2"/>
        <text x="58" y="31.5" text-anchor="middle" font-size="8.5" font-weight="800" fill="#f8fafc">${sampleLabel}</text>
        <g transform="translate(8,2)">
          <path class="d-open-thumb" d="M16 30 L8 16" stroke="#fbbf24" stroke-width="3.6" stroke-linecap="round"/>
          <path class="d-open-index" d="M22 28 L26 11" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round"/>
          <circle class="d-open-thumb" cx="8" cy="16" r="2.6" fill="#fde047"/>
          <circle class="d-open-index" cx="26" cy="11" r="2.6" fill="#7dd3fc"/>
        </g>
        <g transform="translate(76,2)">
          <path class="d-open-index" d="M10 28 L6 11" stroke="#38bdf8" stroke-width="3.6" stroke-linecap="round"/>
          <path class="d-open-thumb" d="M16 30 L24 16" stroke="#fbbf24" stroke-width="3.6" stroke-linecap="round"/>
          <circle class="d-open-index" cx="6" cy="11" r="2.6" fill="#7dd3fc"/>
          <circle class="d-open-thumb" cx="24" cy="16" r="2.6" fill="#fde047"/>
        </g>
      </svg>`,
    },
    {
      title: "Pluck",
      copy: "Pass one cyan index fingertip across to play.",
      svg: `<svg viewBox="0 0 116 62" fill="none" aria-hidden="true">
        <line x1="16" y1="36" x2="100" y2="36" stroke="#fb7185" stroke-width="4.5" stroke-linecap="round"/>
        <line x1="16" y1="36" x2="100" y2="36" stroke="#fffdf7" stroke-width="1.3" stroke-linecap="round"/>
        <circle class="d-pluck-ripple" cx="58" cy="36" r="10" stroke="#fde047" stroke-width="1.8"/>
        <g class="d-pluck-finger">
          <rect x="52" y="14" width="12" height="23" rx="6" fill="rgba(248,250,252,0.18)" stroke="#e2e8f0" stroke-width="1.4"/>
          <circle cx="58" cy="34" r="4.2" fill="#38bdf8"/>
          <circle cx="58" cy="34" r="1.8" fill="#ffffff"/>
        </g>
      </svg>`,
    },
  ];
}

function populateExactRootSelect() {
  for (const selectEl of [exactRootSelect, drawerExactRootSelect]) {
    selectEl.innerHTML = "";
    for (const optDef of EXACT_NOTE_OPTIONS) {
      const opt = document.createElement("option");
      opt.value = optDef.id;
      opt.textContent = optDef.label;
      if (optDef.id === state.exactNoteRootId) opt.selected = true;
      selectEl.appendChild(opt);
    }
  }
  exactOctaveSelect.value = String(state.exactNoteOctave);
  drawerExactOctaveSelect.value = String(state.exactNoteOctave);
}

function shiftNoteOctave(delta) {
  if (state.noteSelectionMode === "exact") {
    // Keep Exact Note active when shifting octaves with - / +!
    state.exactNoteOctave = Math.min(7, Math.max(2, state.exactNoteOctave + delta));
    savePreferences();
    updateFreeNotesControlsUI();
    const note = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);
    setMessage(`Exact Note: ${note.name} (existing strings unchanged)`);
    updateDebugUI();
    return;
  }

  const next = Math.min(NOTE_OCTAVE_MAX, Math.max(NOTE_OCTAVE_MIN, state.noteBaseOctave + delta));
  state.noteBaseOctave = next;
  savePreferences();
  updateFreeNotesControlsUI();
  syncPlayModeUI();
  setMessage(`New notes: ${getOctaveRangeLabel(next)} (existing strings unchanged)`);
  updateDebugUI();
}

function setNoteSelectionMode(nextMode) {
  state.noteSelectionMode = nextMode === "exact" ? "exact" : "length";
  savePreferences();
  updateFreeNotesControlsUI();
  syncPlayModeUI();
  updatePointerHint();
  if (state.noteSelectionMode === "exact") {
    const note = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);
    setMessage(`Exact Note: ${note.name} — draw anywhere`);
  } else {
    setMessage(`Length mode: ${getOctaveRangeLabel(state.noteBaseOctave)}`);
  }
  updateDebugUI();
}

function updateExactNoteSelection(source = "stage") {
  const rootEl = source === "drawer" ? drawerExactRootSelect : exactRootSelect;
  const octEl = source === "drawer" ? drawerExactOctaveSelect : exactOctaveSelect;
  state.exactNoteRootId = rootEl.value;
  state.exactNoteOctave = Number(octEl.value);
  // Picking a note or octave inside the Exact Note editor automatically turns Exact Note on.
  state.noteSelectionMode = "exact";
  savePreferences();
  updateFreeNotesControlsUI();
  syncPlayModeUI();
  updatePointerHint();
  const note = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);
  setMessage(`Exact Note: ${note.name} — draw anywhere`);
  updateDebugUI();
}

function updateFreeNotesControlsUI() {
  const isExact = state.noteSelectionMode === "exact";
  const exactNote = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);

  if (isExact) {
    octRangeLabel.textContent = exactNote.name;
    octDownBtn.disabled = state.exactNoteOctave <= 2;
    octUpBtn.disabled = state.exactNoteOctave >= 7;
  } else {
    octRangeLabel.textContent = getOctaveRangeLabel(state.noteBaseOctave);
    octDownBtn.disabled = state.noteBaseOctave <= NOTE_OCTAVE_MIN;
    octUpBtn.disabled = state.noteBaseOctave >= NOTE_OCTAVE_MAX;
  }

  exactNoteBtn.classList.toggle("is-active", isExact);
  exactNoteBtn.setAttribute("aria-pressed", String(isExact));
  exactNoteBtn.textContent = isExact ? `Exact: ${exactNote.name}` : "Exact Note";
  exactStageLabel.textContent = `Exact Note: ${exactNote.name}`;

  exactRootSelect.value = state.exactNoteRootId;
  exactOctaveSelect.value = String(state.exactNoteOctave);
  drawerExactRootSelect.value = state.exactNoteRootId;
  drawerExactOctaveSelect.value = String(state.exactNoteOctave);

  drawerNotesModeHint.textContent = isExact ? `Exact: ${exactNote.name}` : getOctaveRangeLabel(state.noteBaseOctave);
  drawerLengthModeBtn.classList.toggle("is-active", !isExact);
  drawerLengthModeBtn.setAttribute("aria-pressed", String(!isExact));
  drawerExactModeBtn.classList.toggle("is-active", isExact);
  drawerExactModeBtn.setAttribute("aria-pressed", String(isExact));
}

async function handleAuditionExactNote() {
  try {
    await audio.init();
    const note = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);
    audio.playNote(note, 0.85);
  } catch (err) {
    console.warn("Could not play note preview:", err);
  }
}

function getDraftSingleNote(deltaRatio, prevStep) {
  return resolveFreeNoteDraft({
    isExact: state.noteSelectionMode === "exact",
    exactRootId: state.exactNoteRootId,
    exactOctave: state.exactNoteOctave,
    deltaRatio,
    prevStep,
    sensitivity: state.pullSensitivity,
    baseOctave: state.noteBaseOctave,
  });
}

function switchJamBank(targetBank, source = "button") {
  const nextBank = targetBank === "B" ? "B" : "A";
  if (nextBank === state.jam.activeBank) return;

  const nowMs = performance.now();
  // Keep outgoing bank ribbons so they slide smoothly off right while incoming slides in left.
  state.outgoingJamStrings = state.jamStrings;
  state.bankTransitionStartMs = nowMs;
  state.bankTransitionUntilMs = nowMs + BANK_SLIDE_DURATION_MS;

  state.jam.activeBank = nextBank;
  state.lastBankSwitchDisplayUntilMs = nowMs + 1150;
  state.jamStrings = buildJamStrings(
    state.jam.banks[nextBank],
    nextBank,
    getChordById,
    getStringAccent
  );

  savePreferences();
  renderJamBankHud(true);
  updateSwipeStatusBadge("switched");
  setMessage(
    source === "swipe"
      ? `Bank switched → ${nextBank} (plucks suppressed)`
      : `Bank switched → ${nextBank}`
  );
  updateDebugUI();
}

function renderJamBankHud(flash = false) {
  const isA = state.jam.activeBank === "A";
  bankABtn.classList.toggle("is-active", isA);
  bankABtn.setAttribute("aria-pressed", String(isA));
  bankBBtn.classList.toggle("is-active", !isA);
  bankBBtn.setAttribute("aria-pressed", String(!isA));
  helpBankABtn.classList.toggle("is-active", isA);
  helpBankBBtn.classList.toggle("is-active", !isA);

  if (flash) {
    jamBankHud.classList.remove("is-switched");
    void jamBankHud.offsetWidth;
    jamBankHud.classList.add("is-switched");
    setTimeout(() => jamBankHud.classList.remove("is-switched"), 420);
  }
}

function selectEditingJamBank(bankKey) {
  state.editingJamBank = bankKey === "B" ? "B" : "A";
  editBankABtn.classList.toggle("is-active", state.editingJamBank === "A");
  editBankABtn.setAttribute("aria-pressed", String(state.editingJamBank === "A"));
  editBankBBtn.classList.toggle("is-active", state.editingJamBank === "B");
  editBankBBtn.setAttribute("aria-pressed", String(state.editingJamBank === "B"));
  renderJamEditorUI();
  renderBuilderGrids();
}

function renderJamEditorUI() {
  const bankKey = state.editingJamBank;
  const list = state.jam.banks[bankKey];
  const colorOffset = bankKey === "B" ? 2 : 0;

  jamChordListEl.innerHTML = "";
  list.forEach((chordId, idx) => {
    const chord = getChordById(chordId);
    const accent = getStringAccent(idx + colorOffset);

    const row = document.createElement("div");
    row.className = "jam-row";
    if (idx === state.editingJamIndex) row.classList.add("is-selected");
    row.style.setProperty("--row-color", accent.color);

    const selectBtn = document.createElement("button");
    selectBtn.type = "button";
    selectBtn.className = "jam-row-select";
    selectBtn.innerHTML = `<span class="jam-row-num">${idx + 1}</span><span class="jam-row-dot"></span><span>${chord.name}</span>`;
    selectBtn.addEventListener("click", () => {
      state.editingJamIndex = idx;
      renderJamEditorUI();
      renderBuilderGrids();
    });

    const upBtn = document.createElement("button");
    upBtn.type = "button";
    upBtn.className = "jam-move-btn";
    upBtn.textContent = "↑";
    upBtn.title = "Move string up";
    upBtn.disabled = idx === 0;
    upBtn.addEventListener("click", () => reorderJamString(idx, idx - 1));

    const downBtn = document.createElement("button");
    downBtn.type = "button";
    downBtn.className = "jam-move-btn";
    downBtn.textContent = "↓";
    downBtn.title = "Move string down";
    downBtn.disabled = idx === list.length - 1;
    downBtn.addEventListener("click", () => reorderJamString(idx, idx + 1));

    row.append(selectBtn, upBtn, downBtn);
    jamChordListEl.appendChild(row);
  });

  jamEditingHintEl.textContent = `Editing ${bankKey}${state.editingJamIndex + 1}`;
}

function reorderJamString(fromIdx, toIdx) {
  const bankKey = state.editingJamBank;
  state.jam.banks[bankKey] = swapJamChordOrder(state.jam.banks[bankKey], fromIdx, toIdx);
  state.editingJamIndex = toIdx;
  if (state.jam.activeBank === bankKey) {
    state.jamStrings = buildJamStrings(
      state.jam.banks[bankKey],
      bankKey,
      getChordById,
      getStringAccent
    );
  }
  savePreferences();
  renderJamEditorUI();
  setMessage(`Reordered Bank ${bankKey}`);
}

function getCurrentlyEditedChordId() {
  if (state.playMode === "jam") {
    return state.jam.banks[state.editingJamBank][state.editingJamIndex];
  }
  return state.bank[state.editingSlot];
}

function startRenderLoopIfNeeded() {
  if (state.rafStarted) return;
  state.rafStarted = true;
  requestAnimationFrame(loop);
}

function showPlayingUI() {
  welcomeOverlay.classList.add("hidden");
  cameraErrorOverlay.classList.add("hidden");
  toolbar.classList.remove("hidden");
  bottomHud.classList.remove("hidden");

  const isPointer = state.mode === "pointer";
  pointerModeToggle.classList.toggle("hidden", !isPointer || state.playMode === "jam");
  updatePointerHint();

  canvas.style.pointerEvents = isPointer ? "auto" : "none";
  switchCameraBtn.classList.toggle("is-active", state.mode === "camera");
  switchPointerBtn.classList.toggle("is-active", isPointer);
}

function stopCameraStream() {
  if (state.stream) {
    for (const track of state.stream.getTracks()) track.stop();
    state.stream = null;
  }
  video.srcObject = null;
  video.classList.add("is-hidden");
  state.prevTracks = [];
  state.handsCount = 0;
  state.fingertipsCount = 0;
  handTracker.reset();
  palmSwipeDetector.reset();
}

async function handleStartPointerMode() {
  try {
    await audio.init();
  } catch {
    // Non-fatal.
  }

  stopCameraStream();
  state.mode = "pointer";
  state.isDrawing = false;
  state.draftString = null;
  setPointerAction(getActiveStringsList().length > 0 ? "pluck" : "draw");
  setMessage("Mouse / touch ready");
  showPlayingUI();
  syncPlayModeUI();
  syncCanvasSize();
  updateSwipeStatusBadge("idle");
  if (!state.hasFirstPluckCompleted) {
    state.firstPlayPhase = "action";
    updateFirstPlayCoach(performance.now());
  }
  updateDebugUI();
  startRenderLoopIfNeeded();
}

async function handleStartCamera() {
  welcomeOverlay.classList.add("hidden");
  cameraErrorOverlay.classList.add("hidden");
  if (!state.hasFirstPluckCompleted) {
    state.firstPlayPhase = "starting";
    setCoachVisual("Starting camera…", "default");
  }
  setMessage("Starting camera & audio...");
  updateDebugUI();

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showCameraError("This browser does not support camera access. You can play right away with your mouse or touch.");
    return;
  }

  try {
    await audio.init();

    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: "user",
        width: { ideal: 960 },
        height: { ideal: 540 },
        frameRate: { ideal: 30, min: 24 },
      },
      audio: false,
    });

    state.stream = stream;
    video.srcObject = stream;
    video.classList.remove("is-hidden");
    await video.play();
    syncCanvasSize();

    state.mode = "camera";
    state.lastVideoTime = -1;
    state.isDrawing = false;
    state.draftString = null;
    handTracker.reset();
    palmSwipeDetector.reset();
    showPlayingUI();
    syncPlayModeUI();
    if (!state.hasFirstPluckCompleted) {
      state.firstPlayPhase = "show-hands";
      updateFirstPlayCoach(performance.now());
    }
    startRenderLoopIfNeeded();

    if (!state.handLandmarker) {
      setMessage("Loading hand tracker...");
      updateDebugUI();
      state.handLandmarker = await createHandLandmarker();
    }

    setMessage(
      state.playMode === "jam"
        ? "Swipe an index finger to play · Open-palm swipe right to switch A/B"
        : "Pinch both hands, then stretch slightly to pick a chord"
    );
    updateDebugUI();
  } catch (err) {
    console.warn("Camera start failed:", err);
    stopCameraStream();
    const name = err?.name || "";
    const msg =
      name === "NotAllowedError" || name === "PermissionDeniedError"
        ? "Camera permission was denied. You can play right away with your mouse or touch."
        : name === "NotFoundError" || name === "DevicesNotFoundError"
          ? "No camera was found on this device. You can play right away with your mouse or touch."
          : name === "NotReadableError" || name === "TrackStartError"
            ? "Your camera is busy in another app. You can play right away with your mouse or touch."
            : "We couldn't start your camera right now. You can play right away with your mouse or touch.";
    showCameraError(msg);
  }
}

function showCameraError(message) {
  state.mode = "idle";
  state.firstPlayPhase = "none";
  firstPlayCoachEl?.classList.add("hidden");
  toolbar.classList.add("hidden");
  bottomHud.classList.add("hidden");
  cameraErrorMessage.textContent = message;
  cameraErrorOverlay.classList.remove("hidden");
  setMessage(message);
  updateDebugUI();
}

async function createHandLandmarker() {
  const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
  const options = {
    baseOptions: {
      modelAssetPath: HAND_MODEL_URL,
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  };

  try {
    return await HandLandmarker.createFromOptions(vision, options);
  } catch (gpuError) {
    console.warn("GPU delegate unavailable, falling back to CPU:", gpuError);
    return HandLandmarker.createFromOptions(vision, {
      ...options,
      baseOptions: {
        ...options.baseOptions,
        delegate: "CPU",
      },
    });
  }
}

function setPointerAction(action) {
  state.pointerAction = action;
  const isDraw = action === "draw";
  modeDrawBtn.classList.toggle("is-active", isDraw);
  modeDrawBtn.setAttribute("aria-pressed", String(isDraw));
  modePluckBtn.classList.toggle("is-active", !isDraw);
  modePluckBtn.setAttribute("aria-pressed", String(!isDraw));
  canvas.classList.toggle("is-pluck-cursor", state.playMode === "jam" || !isDraw);
  updatePointerHint();
}

function updatePointerHint() {
  if (state.mode !== "pointer") {
    pointerHint.classList.add("hidden");
    return;
  }
  pointerHint.classList.remove("hidden");
  if (state.playMode === "jam") {
    pointerHint.textContent = "Swipe or tap any string to play · Tap A / B to switch banks";
    return;
  }
  const activeList = getActiveStringsList();
  const kind = state.playMode === "notes" ? "note ribbon" : "chord ribbon";
  if (state.pointerAction === "draw") {
    if (state.playMode === "notes") {
      if (state.noteSelectionMode === "exact") {
        const note = createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave);
        pointerHint.textContent =
          activeList.length === 0
            ? `Drag anywhere to lock exact note ${note.name} (single pitch)`
            : `Drag to place ${note.name}, or switch to Pluck to play`;
      } else {
        pointerHint.textContent =
          activeList.length === 0
            ? `Drag to draw a note (${getOctaveRangeLabel(state.noteBaseOctave)}) — stretch for pitch`
            : "Drag to draw another note, or switch to Pluck to play";
      }
      return;
    }
    pointerHint.textContent =
      activeList.length === 0
        ? `Drag to draw a ${kind} — stretch slightly to pick pitch`
        : "Drag to draw another ribbon, or switch to Pluck to play";
  } else {
    pointerHint.textContent =
      activeList.length === 0
        ? "Switch to Draw to create your first ribbon"
        : "Swipe or tap across any ribbon to play";
  }
}

function getCanvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
  };
}

function getActiveVideoSize() {
  if (state.mode === "camera" && video.videoWidth && video.videoHeight) {
    return { width: video.videoWidth, height: video.videoHeight };
  }
  return { width: Math.max(1, canvas.clientWidth), height: Math.max(1, canvas.clientHeight) };
}

async function handlePointerDown(event) {
  if (state.mode !== "pointer") return;

  try {
    await audio.init();
  } catch {
    // Non-fatal.
  }

  canvas.setPointerCapture?.(event.pointerId);
  const pt = getCanvasPoint(event);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const videoSize = getActiveVideoSize();

  state.activePointerId = event.pointerId;
  state.pointerPos = pt;
  state.pointerDownPos = pt;
  state.pointerPrevPos = pt;
  state.pointerMoved = false;

  // In Free Chords / Free Notes, grabbing near either endpoint starts a resize
  // regardless of Draw/Pluck mode (without plucking or starting a new ribbon).
  if (state.playMode !== "jam") {
    const grabRadius =
      event.pointerType === "touch" ? ENDPOINT_GRAB_RADIUS_TOUCH_PX : ENDPOINT_GRAB_RADIUS_PX;
    const nearest = findNearestEndpoint({
      point: pt,
      strings: getActiveStringsList(),
      width,
      height,
      videoSize,
      maxRadiusPx: grabRadius,
    });
    if (nearest) {
      state.activeResize = {
        source: "pointer",
        pointerId: event.pointerId,
        stringId: nearest.string.id,
        endpoint: nearest.endpoint,
      };
      state.hoverEndpoint = { stringId: nearest.string.id, endpoint: nearest.endpoint };
      canvas.classList.add("is-grabbing-cursor");
      setMessage(`Resizing ${nearest.string.chordName || "ribbon"} — release to lock`);
      updateResizeTipUI();
      return;
    }
  }

  if (state.playMode !== "jam" && state.pointerAction === "draw") {
    const startNorm = canvasToLandmark(pt, width, height, true, videoSize);
    state.pointerStartNorm = startNorm;
    state.isDrawing = true;
    state.drawAnchorRatio = 0.06;
    const accent = getStringAccent(state.nextStringId - 1);

    if (state.playMode === "notes") {
      const { stepIndex, note: firstNote } = getDraftSingleNote(0, 0);
      state.draftString = {
        startNorm: { ...startNorm },
        endNorm: { ...startNorm },
        lengthRatio: 0,
        stepIndex,
        note: firstNote,
        accent,
      };
      setMessage(`Drawing note ${firstNote.name}`);
    } else {
      const chord = getChordById(state.bank[0]);
      state.draftString = {
        startNorm: { ...startNorm },
        endNorm: { ...startNorm },
        lengthRatio: 0,
        stepIndex: 0,
        chord,
        accent,
      };
      setMessage(`Drawing ${chord.name} (step 1/4)`);
    }
  }
}

function handlePointerMove(event) {
  if (state.mode !== "pointer") return;
  const pt = getCanvasPoint(event);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const videoSize = getActiveVideoSize();
  const prev = state.pointerPos;
  state.pointerPos = pt;

  if (state.activePointerId !== event.pointerId) {
    // Update endpoint hover highlight when moving cursor without pressing.
    if (state.playMode !== "jam" && !state.activeResize && !state.isDrawing) {
      const nearest = findNearestEndpoint({
        point: pt,
        strings: getActiveStringsList(),
        width,
        height,
        videoSize,
        maxRadiusPx: ENDPOINT_GRAB_RADIUS_PX,
      });
      state.hoverEndpoint = nearest
        ? { stringId: nearest.string.id, endpoint: nearest.endpoint }
        : null;
      canvas.classList.toggle("is-grab-cursor", Boolean(nearest));
      updateResizeTipUI();
    }
    return;
  }

  if (state.activeResize?.source === "pointer" && state.activeResize.pointerId === event.pointerId) {
    const targetStr = getActiveStringsList().find((s) => s.id === state.activeResize.stringId);
    if (targetStr) {
      const targetNorm = canvasToLandmark(pt, width, height, true, videoSize);
      applyResizeStep(targetStr, state.activeResize.endpoint, targetNorm, width, height, videoSize);
      setMessage(`Resizing ${targetStr.chordName || "ribbon"} — release to lock`);
    }
    state.pointerPrevPos = pt;
    return;
  }

  if (state.pointerDownPos && distance(state.pointerDownPos, pt) > 6) {
    state.pointerMoved = true;
  }

  if (state.playMode !== "jam" && state.pointerAction === "draw" && state.isDrawing && state.pointerStartNorm) {
    const endNorm = canvasToLandmark(pt, width, height, true, videoSize);
    const currentRatio = getNormalizedLengthRatio(state.pointerStartNorm, endNorm, videoSize);
    const deltaRatio = currentRatio - state.drawAnchorRatio;
    const prevStep = state.draftString ? state.draftString.stepIndex : 0;
    const accent = state.draftString ? state.draftString.accent : getStringAccent(state.nextStringId - 1);

    if (state.playMode === "notes") {
      const { stepIndex, note } = getDraftSingleNote(deltaRatio, prevStep);
      state.draftString = {
        startNorm: { ...state.pointerStartNorm },
        endNorm: { ...endNorm },
        lengthRatio: currentRatio,
        stepIndex,
        note,
        accent,
      };
      setMessage(`Drawing note ${note.name}`);
    } else {
      const { stepIndex } = selectStepByPullDelta(deltaRatio, prevStep, state.pullSensitivity);
      const chord = getChordById(state.bank[stepIndex]);
      state.draftString = {
        startNorm: { ...state.pointerStartNorm },
        endNorm: { ...endNorm },
        lengthRatio: currentRatio,
        stepIndex,
        chord,
        accent,
      };
      setMessage(`Drawing ${chord.name} (step ${stepIndex + 1}/4) — release to lock`);
    }
  } else if (
    (state.playMode === "jam" || state.pointerAction === "pluck") &&
    prev &&
    performance.now() >= state.bankTransitionUntilMs
  ) {
    triggerCrossingPlucks(prev, pt, performance.now(), width, height, videoSize);
  }

  state.pointerPrevPos = pt;
}

function handlePointerUp(event) {
  if (state.mode !== "pointer" || state.activePointerId !== event.pointerId) return;

  const pt = getCanvasPoint(event);
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const videoSize = getActiveVideoSize();
  const nowMs = performance.now();

  if (state.activeResize?.source === "pointer" && state.activeResize.pointerId === event.pointerId) {
    const targetStr = getActiveStringsList().find((s) => s.id === state.activeResize.stringId);
    if (targetStr) {
      targetStr.ignoreUntilMs = nowMs + 160;
      setMessage(`Locked ${targetStr.chordName || "ribbon"}`);
    }
    state.activeResize = null;
    canvas.classList.remove("is-grabbing-cursor");
    updateResizeTipUI();
    state.activePointerId = null;
    state.pointerDownPos = null;
    state.pointerPrevPos = null;
    return;
  }

  if (state.playMode !== "jam" && state.pointerAction === "draw" && state.isDrawing && state.draftString) {
    const pixels = resolveStringPixels(state.draftString, width, height, videoSize);
    if (distance(pixels.start, pixels.end) >= MIN_STRING_LENGTH_PX) {
      lockDraftRibbon(nowMs);
      updateActionButtons();
      updatePointerHint();
    } else {
      setMessage("Drag a little further to draw a ribbon");
    }

    state.isDrawing = false;
    state.draftString = null;
    state.pointerStartNorm = null;
  } else if (
    (state.playMode === "jam" || state.pointerAction === "pluck") &&
    !state.pointerMoved &&
    nowMs >= state.bankTransitionUntilMs
  ) {
    const tapped = findClosestRibbonWithin(pt, TAP_PLUCK_RADIUS_PX, width, height, videoSize);
    if (tapped && nowMs - tapped.string.lastPluckMs >= DEFAULT_PLUCK_COOLDOWN_MS) {
      playRibbon(tapped.string, tapped.point, tapped.touchT, 18, nowMs, width, height, videoSize);
    }
  }

  state.activePointerId = null;
  state.pointerDownPos = null;
  state.pointerPrevPos = null;
}

function lockDraftRibbon(nowMs) {
  if (state.playMode === "notes" && state.draftString.note) {
    const isExact = state.noteSelectionMode === "exact";
    const note = isExact
      ? createNoteFromRootOctave(state.exactNoteRootId, state.exactNoteOctave)
      : state.draftString.note;
    const locked = createLockedString({
      id: state.nextStringId++,
      startNorm: state.draftString.startNorm,
      endNorm: state.draftString.endNorm,
      lengthRatio: state.draftString.lengthRatio,
      chord: { id: note.id, name: note.name, notes: [note] },
      accent: state.draftString.accent,
      isSingleNote: true,
      isExactNote: isExact,
      baseOctave: state.noteBaseOctave,
      nowMs,
      graceMs: state.mode === "pointer" ? 80 : 160,
    });
    state.freeNoteStrings.push(locked);
    setMessage(`Placed note ${note.name}`);
  } else if (state.draftString.chord) {
    const chord = state.draftString.chord;
    state.freeChordStrings.push(
      createLockedString({
        id: state.nextStringId++,
        startNorm: state.draftString.startNorm,
        endNorm: state.draftString.endNorm,
        lengthRatio: state.draftString.lengthRatio,
        chord,
        accent: state.draftString.accent,
        isSingleNote: false,
        isExactNote: false,
        nowMs,
        graceMs: state.mode === "pointer" ? 80 : 160,
      })
    );
    setMessage(`Placed ${chord.name}`);
  }
}

/**
 * Resizes one endpoint while keeping the other fixed.
 * In length-based Free Notes, shorter = higher pitch and longer = lower pitch.
 * In Exact Note or Chords mode, shape changes only (pitch/chord stays locked).
 */
function applyResizeStep(str, endpoint, targetNorm, width, height, videoSize) {
  const updated = applyEndpointResize({
    stringLine: str,
    endpoint,
    targetNorm,
    width,
    height,
    videoSize,
    minLengthPx: MIN_STRING_LENGTH_PX,
  });
  if (!updated) return false;

  if (str.isSingleNote && !str.isExactNote) {
    const currentMidi = str.notes && str.notes[0] ? str.notes[0].midi : null;
    const nextNote = selectNoteByStringLength(
      str.lengthRatio,
      currentMidi,
      str.baseOctave ?? state.noteBaseOctave
    );
    str.chordId = nextNote.id;
    str.chordName = nextNote.name;
    str.notes = [nextNote];
  }
  return true;
}

function updateResizeTipUI() {
  if (!resizeTipEl) return;
  const showTip =
    state.mode !== "idle" &&
    state.playMode !== "jam" &&
    !state.isPerformanceMode &&
    getActiveStringsList().length > 0 &&
    !state.isDrawing &&
    (Boolean(state.hoverEndpoint) || Boolean(state.activeResize) || state.mode === "camera");

  resizeTipEl.classList.toggle("hidden", !showTip);
  if (!showTip) return;

  if (state.activeResize) {
    resizeTipEl.textContent = "Release to lock new length";
  } else {
    resizeTipEl.textContent =
      state.mode === "pointer" ? "Drag an end to resize" : "Pinch an end to resize";
  }
}

function handlePointerLeave() {
  if (state.activePointerId === null) {
    state.pointerPos = null;
    state.hoverEndpoint = null;
    canvas.classList.remove("is-grab-cursor");
    updateResizeTipUI();
  }
}

function findClosestRibbonWithin(pt, maxDist, width, height, videoSize) {
  let best = null;
  let bestDist = maxDist;

  for (const str of getActiveStringsList()) {
    const { start, end } = resolveStringPixels(str, width, height, videoSize);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1) continue;
    const t = Math.min(1, Math.max(0, ((pt.x - start.x) * dx + (pt.y - start.y) * dy) / lenSq));
    const proj = { x: start.x + t * dx, y: start.y + t * dy };
    const d = distance(pt, proj);
    if (d <= bestDist) {
      bestDist = d;
      best = { string: str, point: proj, touchT: getTouchParamT(proj, start, end) };
    }
  }
  return best;
}

function handleKeyDown(event) {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) {
    return;
  }
  const key = event.key.toLowerCase();
  if (key === "p" && state.mode !== "idle") {
    setPerformanceMode(!state.isPerformanceMode);
  } else if (key === "escape") {
    if (state.isPerformanceMode && !document.fullscreenElement) {
      setPerformanceMode(false);
    } else if (!settingsDrawer.classList.contains("hidden")) {
      toggleDrawer(false);
    }
  }
}

function setPerformanceMode(enabled) {
  state.isPerformanceMode = enabled;
  appShell.classList.toggle("is-performance", enabled);
  perfBtn.setAttribute("aria-pressed", String(enabled));
  perfBtn.classList.toggle("is-active", enabled);
  exitPerfBtn.classList.toggle("hidden", !enabled);
}

function toggleDrawer(forceOpen) {
  const isHidden = settingsDrawer.classList.contains("hidden");
  const open = typeof forceOpen === "boolean" ? forceOpen : isHidden;
  settingsDrawer.classList.toggle("hidden", !open);
  settingsBtn.classList.toggle("is-active", open);
  settingsBtn.setAttribute("aria-expanded", String(open));
}

function handleSensitivityChange() {
  state.pullSensitivity = Number(sensitivitySlider.value);
  updateSensitivityUI();
  savePreferences();
}

function updateSensitivityUI() {
  sensitivityLabel.textContent = getSensitivityLabel(state.pullSensitivity);
}

function renderFreeBankUI() {
  const chords = state.bank.map(getChordById);
  bankSlotsEl.innerHTML = "";
  chords.forEach((chord, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "slot-btn";
    if (idx === state.editingSlot) btn.classList.add("is-active");
    btn.setAttribute("aria-pressed", String(idx === state.editingSlot));

    const step = document.createElement("span");
    step.className = "slot-step";
    step.textContent = `${idx + 1} · ${SLOT_LABELS[idx]}`;

    const label = document.createElement("span");
    label.className = "slot-chord";
    label.textContent = chord.name;

    btn.append(step, label);
    btn.addEventListener("click", () => {
      state.editingSlot = idx;
      renderFreeBankUI();
      renderBuilderGrids();
    });
    bankSlotsEl.appendChild(btn);
  });

  editingSlotHintEl.textContent = `Slot ${state.editingSlot + 1} (${SLOT_LABELS[state.editingSlot]})`;
  highlightActivePreset();
}

function renderPresetGrid() {
  presetGridEl.innerHTML = "";
  for (const preset of PRESET_BANKS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-btn";
    btn.dataset.presetId = preset.id;
    btn.textContent = preset.name;
    btn.addEventListener("click", () => {
      state.bank = [...preset.chords];
      savePreferences();
      renderFreeBankUI();
      renderBuilderGrids();
      setMessage(`Free-draw bank set to ${preset.name}`);
      updateDebugUI();
    });
    presetGridEl.appendChild(btn);
  }
  highlightActivePreset();
}

function highlightActivePreset() {
  const signature = state.bank.join("|");
  for (const btn of presetGridEl.querySelectorAll(".preset-btn")) {
    const preset = PRESET_BANKS.find((p) => p.id === btn.dataset.presetId);
    btn.classList.toggle("is-active", Boolean(preset && preset.chords.join("|") === signature));
  }
}

function renderBuilderGrids() {
  const activeChord = getChordById(getCurrentlyEditedChordId());
  builderReadoutEl.textContent = `${activeChord.name} (${activeChord.fullName}) · ${activeChord.notes.map((n) => n.note).join(" ")}`;

  rootGridEl.innerHTML = "";
  for (const root of ROOTS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-btn";
    if (root.id === activeChord.rootId) btn.classList.add("is-active");
    btn.textContent = root.name;
    btn.addEventListener("click", () => assignEditedChord(`${root.id}-${activeChord.qualityId}`));
    rootGridEl.appendChild(btn);
  }

  qualityGridEl.innerHTML = "";
  for (const quality of QUALITIES) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-btn";
    if (quality.id === activeChord.qualityId) btn.classList.add("is-active");
    btn.textContent = quality.buttonLabel;
    btn.title = quality.fullName;
    btn.addEventListener("click", () => assignEditedChord(`${activeChord.rootId}-${quality.id}`));
    qualityGridEl.appendChild(btn);
  }
}

function renderSearchResults() {
  const matches = searchChords(chordSearchEl.value);
  searchResultsEl.innerHTML = "";
  for (const chord of matches) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pill-btn";
    btn.textContent = chord.name;
    btn.title = chord.fullName;
    btn.addEventListener("click", () => {
      assignEditedChord(chord.id);
      chordSearchEl.value = "";
      searchResultsEl.innerHTML = "";
    });
    searchResultsEl.appendChild(btn);
  }
}

function assignEditedChord(chordId) {
  const chord = getChordById(chordId);
  if (state.playMode === "jam") {
    const bankKey = state.editingJamBank;
    state.jam.banks[bankKey][state.editingJamIndex] = chord.id;
    if (state.jam.activeBank === bankKey) {
      state.jamStrings = buildJamStrings(
        state.jam.banks[bankKey],
        bankKey,
        getChordById,
        getStringAccent
      );
    }
    renderJamEditorUI();
    setMessage(`Bank ${bankKey} string ${state.editingJamIndex + 1}: ${chord.name}`);
  } else {
    state.bank[state.editingSlot] = chord.id;
    renderFreeBankUI();
    setMessage(`Slot ${state.editingSlot + 1}: ${chord.name}`);
  }
  savePreferences();
  renderBuilderGrids();
  updateDebugUI();
}

async function handleAuditionEditedChord() {
  try {
    await audio.init();
    audio.playChord(getChordById(getCurrentlyEditedChordId()), 0.8);
  } catch (err) {
    console.warn("Could not play chord preview:", err);
  }
}

function renderRecentChords() {
  recentItemsEl.innerHTML = "";
  if (state.recentChords.length === 0) {
    const empty = document.createElement("span");
    empty.className = "recent-empty";
    empty.textContent = "· · · ·";
    recentItemsEl.appendChild(empty);
    return;
  }

  for (const item of state.recentChords) {
    const pill = document.createElement("span");
    pill.className = "recent-pill";
    pill.style.setProperty("--pill-color", item.color);

    const dot = document.createElement("span");
    dot.className = "recent-pill-dot";
    pill.appendChild(dot);

    const text = document.createElement("span");
    text.textContent = item.name;
    pill.appendChild(text);

    recentItemsEl.appendChild(pill);
  }
}

function handleToggleDebug() {
  const willShow = debugPanel.classList.contains("hidden");
  debugPanel.classList.toggle("hidden", !willShow);
  debugBtn.classList.toggle("is-active", willShow);
  debugBtn.setAttribute("aria-pressed", String(willShow));
}

async function handleToggleFullscreen() {
  try {
    if (!document.fullscreenElement) {
      await appShell.requestFullscreen();
    } else {
      await document.exitFullscreen();
    }
  } catch (err) {
    console.warn("Fullscreen request failed:", err);
  }
}

function handleFullscreenChange() {
  const isFs = Boolean(document.fullscreenElement);
  fullscreenBtn.textContent = isFs ? "Exit Full" : "Fullscreen";
  fullscreenBtn.setAttribute("aria-pressed", String(isFs));
  syncCanvasSize();
}

function handleUndoLast() {
  if (state.playMode === "jam") return;
  const list = getActiveStringsList();
  if (list.length === 0) return;
  const removed = list.pop();
  const label = removed.chordName || getChordById(removed.chordId).name;
  setMessage(`Removed ${label}`);
  updateActionButtons();
  updatePointerHint();
  updateDebugUI();
}

function handleClearAll() {
  if (state.playMode === "jam") return;
  state.isDrawing = false;
  state.draftString = null;
  state.hoverEndpoint = null;
  state.activeResize = null;
  canvas.classList.remove("is-grab-cursor", "is-grabbing-cursor");
  if (state.playMode === "notes") state.freeNoteStrings = [];
  else state.freeChordStrings = [];
  state.ripples = [];
  state.sparks = [];
  state.recentChords = [];
  renderRecentChords();
  setMessage("Cleared all ribbons");
  updateActionButtons();
  if (state.mode === "pointer") setPointerAction("draw");
  updatePointerHint();
  updateDebugUI();
}

function updateActionButtons() {
  const list = getActiveStringsList();
  const hasStrings = list.length > 0;
  undoBtn.disabled = !hasStrings;
  clearBtn.disabled = !hasStrings;
}

function syncCanvasSize() {
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function loop(nowMs) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const videoSize = getActiveVideoSize();
  ctx.clearRect(0, 0, width, height);

  if (state.mode === "camera") {
    if (video.paused || video.ended) {
      const fading = handTracker.fadeAllOut(nowMs);
      state.prevTracks = fading.map((t) => ({
        ...t,
        fingertips: t.fingertipNorms.map((tip) => ({
          key: tip.key,
          index: tip.index,
          point: landmarkToCanvas(tip.norm, width, height, true, videoSize),
        })),
      }));
      state.handsCount = 0;
      state.fingertipsCount = 0;
      state.hoverEndpoint = null;
      if (state.activeResize?.source === "camera") {
        // Keep last valid position if tracking drops mid-resize.
        state.activeResize = null;
      }
      palmSwipeDetector.reset();
    } else if (video.readyState >= 2 && state.handLandmarker) {
      if (video.currentTime !== state.lastVideoTime) {
        state.lastVideoTime = video.currentTime;
        const result = state.handLandmarker.detectForVideo(video, nowMs);
        processHands(
          result.landmarks || [],
          result.handednesses || [],
          width,
          height,
          nowMs,
          videoSize
        );
      }
    }
  } else if (state.mode === "pointer" && state.playMode === "jam") {
    updateSwipeStatusBadge("idle");
  }

  drawAllRibbons(nowMs, width, height, videoSize);
  drawRipplesAndSparks(nowMs, width, height, videoSize);

  if (state.mode === "camera") {
    drawAllFingertipMarkers();
  } else if (state.mode === "pointer" && state.pointerPos) {
    drawGlowDot(
      state.pointerPos,
      FINGERTIP_COLORS.thumb,
      state.isDrawing || state.activePointerId !== null
    );
  }

  if (!debugPanel.classList.contains("hidden")) {
    updateDebugUI();
  }
  if (!state.hasFirstPluckCompleted || state.firstPlayPhase === "celebrate") {
    updateFirstPlayCoach(nowMs);
  }
  requestAnimationFrame(loop);
}

function projectTrackedHands(trackedList, width, height, videoSize) {
  return trackedList.map((track) => ({
    ...track,
    palm: landmarkToCanvas(track.palmNorm, width, height, true, videoSize),
    indexTip: landmarkToCanvas(track.indexNorm, width, height, true, videoSize),
    prevIndexTip: track.prevIndexNorm
      ? landmarkToCanvas(track.prevIndexNorm, width, height, true, videoSize)
      : null,
    fingertips: track.fingertipNorms.map((tip) => ({
      key: tip.key,
      index: tip.index,
      point: landmarkToCanvas(tip.norm, width, height, true, videoSize),
    })),
  }));
}

function processHands(detectedHands, handednesses, width, height, nowMs, videoSize) {
  const smoothed = handTracker.update({
    detectedHands,
    handednesses,
    nowMs,
    isPinchingFn: isPinching,
    isOpenPalmFn: isOpenPalm,
  });

  // Render tracks include smoothly fading occluded hands; gesture tracks only
  // include currently present hands that are not in a jump/reacquire guard.
  const allTracks = projectTrackedHands(smoothed, width, height, videoSize);
  const tracks = allTracks.filter((t) => t.isPresent);
  const gestureTracks = tracks.filter((t) => !t.jumpSuppressed);

  state.handsCount = tracks.length;
  state.fingertipsCount = tracks.reduce((sum, t) => sum + t.fingertips.length, 0);

  if (state.playMode === "jam") {
    // 1. Check comfortable one-hand open-palm rightward swipe using smoothed palm centers.
    const swipe = palmSwipeDetector.update({
      tracks: gestureTracks,
      nowMs,
      stageWidth: width,
      isDrawing: false,
    });

    if (swipe.triggered) {
      switchJamBank(toggleJamBank(state.jam.activeBank), "swipe");
    } else {
      updateSwipeStatusBadge(swipe.status);
    }

    // 2. Pluck only when NOT suppressed by a swipe, slide transition, or tracking jump.
    if (!swipe.suppressPlucks && nowMs >= state.bankTransitionUntilMs) {
      for (const track of gestureTracks) {
        if (swipe.swipingTrackIds.has(track.id)) continue;
        if (track.prevIndexTip) {
          triggerCrossingPlucks(track.prevIndexTip, track.indexTip, nowMs, width, height, videoSize);
        }
      }
    }

    state.prevTracks = allTracks;
    return;
  }

  // Free-draw Chords / Free-draw Notes modes (one-hand resize OR two-hand pinch-to-draw)
  const activeStrings = getActiveStringsList();

  // 1. Continue an active camera endpoint resize (uses smoothed pinchNorm; keeps
  //    last valid position if tracking drops or jumps).
  if (state.activeResize?.source === "camera") {
    const heldTrack = tracks.find((t) => t.id === state.activeResize.trackId);
    const targetStr = activeStrings.find((s) => s.id === state.activeResize.stringId);

    if (!heldTrack || !heldTrack.isPinching || heldTrack.jumpSuppressed || !targetStr) {
      if (targetStr) {
        targetStr.ignoreUntilMs = nowMs + 180;
        setMessage(`Locked ${targetStr.chordName || "ribbon"}`);
      }
      state.activeResize = null;
      state.hoverEndpoint = null;
    } else {
      applyResizeStep(
        targetStr,
        state.activeResize.endpoint,
        heldTrack.pinchNorm,
        width,
        height,
        videoSize
      );
      state.hoverEndpoint = { stringId: targetStr.id, endpoint: state.activeResize.endpoint };
      setMessage(`Resizing ${targetStr.chordName || "ribbon"} — release to lock`);
    }

    updateResizeTipUI();
    state.prevTracks = allTracks;
    return;
  }

  // 2. Highlight nearest endpoint when a present hand hovers close enough to grab.
  let bestHover = null;
  let grabCandidate = null;
  for (const track of gestureTracks) {
    const pinchPx = landmarkToCanvas(track.pinchNorm, width, height, true, videoSize);
    const near = findNearestEndpoint({
      point: pinchPx,
      strings: activeStrings,
      width,
      height,
      videoSize,
      maxRadiusPx: ENDPOINT_GRAB_RADIUS_PX,
    });
    if (near && (!bestHover || near.dist < bestHover.dist)) {
      bestHover = near;
    }
    if (near && track.isPinching && !grabCandidate) {
      grabCandidate = { track, near };
    }
  }
  state.hoverEndpoint = bestHover
    ? { stringId: bestHover.string.id, endpoint: bestHover.endpoint }
    : null;

  // 3. Start one-hand resize if a single pinching hand grabs near an endpoint.
  const pinchingTracks = gestureTracks.filter((t) => t.isPinching);
  if (grabCandidate && pinchingTracks.length === 1 && !state.isDrawing) {
    state.activeResize = {
      source: "camera",
      trackId: grabCandidate.track.id,
      stringId: grabCandidate.near.string.id,
      endpoint: grabCandidate.near.endpoint,
    };
    state.hoverEndpoint = {
      stringId: grabCandidate.near.string.id,
      endpoint: grabCandidate.near.endpoint,
    };
    setMessage(`Resizing ${grabCandidate.near.string.chordName || "ribbon"} — release to lock`);
    updateResizeTipUI();
    state.prevTracks = allTracks;
    return;
  }

  const bothHandsPinching =
    gestureTracks.length === 2 && gestureTracks[0].isPinching && gestureTracks[1].isPinching;

  if (bothHandsPinching) {
    const startNorm = gestureTracks[0].pinchNorm;
    const endNorm = gestureTracks[1].pinchNorm;
    const currentRatio = getNormalizedLengthRatio(startNorm, endNorm, videoSize);

    if (!state.isDrawing) {
      state.isDrawing = true;
      state.drawAnchorRatio = currentRatio;
    }

    const deltaRatio = currentRatio - state.drawAnchorRatio;
    const prevStep = state.draftString ? state.draftString.stepIndex : 0;
    const accent = getStringAccent(state.nextStringId - 1);

    if (state.playMode === "notes") {
      const { stepIndex, note: firstOrNext } = getDraftSingleNote(deltaRatio, prevStep);
      state.draftString = {
        startNorm: { ...startNorm },
        endNorm: { ...endNorm },
        lengthRatio: currentRatio,
        stepIndex,
        note: firstOrNext,
        accent,
      };
      setMessage(`Drawing note ${firstOrNext.name}`);
    } else {
      const { stepIndex } = selectStepByPullDelta(deltaRatio, prevStep, state.pullSensitivity);
      const chord = getChordById(state.bank[stepIndex]);
      state.draftString = {
        startNorm: { ...startNorm },
        endNorm: { ...endNorm },
        lengthRatio: currentRatio,
        stepIndex,
        chord,
        accent,
      };
      setMessage(`Drawing ${chord.name} (step ${stepIndex + 1}/4)`);
    }
  } else if (state.isDrawing && state.draftString) {
    const pixels = resolveStringPixels(state.draftString, width, height, videoSize);
    if (distance(pixels.start, pixels.end) >= MIN_STRING_LENGTH_PX) {
      lockDraftRibbon(nowMs);
      updateActionButtons();
    } else {
      setMessage("Too short — pinch slightly wider");
    }

    state.isDrawing = false;
    state.draftString = null;
  } else if (getActiveStringsList().length > 0) {
    for (const track of gestureTracks) {
      if (track.prevIndexTip) {
        triggerCrossingPlucks(track.prevIndexTip, track.indexTip, nowMs, width, height, videoSize);
      }
    }
  } else if (tracks.length < 2) {
    setMessage("Show both hands & pinch thumb + index to draw");
  } else {
    setMessage("Pinch both hands, then stretch slightly");
  }

  updateResizeTipUI();
  state.prevTracks = allTracks;
}

function triggerCrossingPlucks(prevPos, currPos, nowMs, width, height, videoSize) {
  const hits = evaluateSwipeAcrossStrings({
    prevPos,
    currPos,
    strings: getActiveStringsList(),
    nowMs,
    width,
    height,
    videoSize,
    cooldownMs: DEFAULT_PLUCK_COOLDOWN_MS,
  });

  for (const hit of hits) {
    playRibbon(hit.string, hit.point, hit.touchT, hit.speedPx, nowMs, width, height, videoSize);
  }
}

function playRibbon(str, point, touchT, speedPx, nowMs, width, height, videoSize) {
  str.lastPluckMs = nowMs;
  str.vibrationStartMs = nowMs;
  str.vibrationTouchT = touchT;

  const velocity = Math.min(1, Math.max(0.45, speedPx / 45));
  str.vibrationStrength = 14 + velocity * 18;

  let playedName = "";
  if (str.isSingleNote && str.notes && str.notes[0]) {
    audio.playNote(str.notes[0], velocity);
    playedName = str.chordName || str.notes[0].name;
  } else {
    const chordPayload = str.notes
      ? { id: str.chordId, name: str.chordName, notes: str.notes }
      : str.chordId;
    const played = audio.playChord(chordPayload, velocity);
    playedName = played.name;
  }

  const accent = str.accent || getStringAccent(0);
  state.recentChords = pushRecentChord(state.recentChords, {
    name: playedName,
    color: accent.color,
    at: nowMs,
  });
  renderRecentChords();

  if (point) {
    const norm = canvasToLandmark(point, width, height, true, videoSize);
    state.ripples.push({ norm, color: accent.color, startMs: nowMs });
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.4;
      const speed = 38 + Math.random() * 44;
      state.sparks.push({
        norm,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: i % 2 === 0 ? "#fde68a" : accent.color,
        startMs: nowMs,
      });
    }
  }

  setMessage(`Played ${playedName}`);
  triggerFirstPluckCelebration(str, playedName, nowMs);
}

function drawAllRibbons(nowMs, canvasWidth, canvasHeight, videoSize) {
  if (state.playMode === "jam") {
    const transitionAge = nowMs - state.bankTransitionStartMs;
    if (state.outgoingJamStrings && transitionAge >= 0 && transitionAge < BANK_SLIDE_DURATION_MS) {
      const eased = easeOutCubic(transitionAge / BANK_SLIDE_DURATION_MS);
      const outOffsetX = canvasWidth * eased;
      const inOffsetX = -canvasWidth * (1 - eased);

      ctx.save();
      ctx.globalAlpha = 1 - eased;
      for (const str of state.outgoingJamStrings) {
        drawChordRibbon(str, nowMs, canvasWidth, canvasHeight, videoSize, false, outOffsetX);
      }
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = Math.min(1, eased * 1.15);
      for (const str of state.jamStrings) {
        drawChordRibbon(str, nowMs, canvasWidth, canvasHeight, videoSize, false, inOffsetX);
      }
      ctx.restore();
      return;
    }

    state.outgoingJamStrings = null;
    for (const str of state.jamStrings) {
      drawChordRibbon(str, nowMs, canvasWidth, canvasHeight, videoSize, false, 0);
    }
    return;
  }

  for (const str of getActiveStringsList()) {
    drawChordRibbon(str, nowMs, canvasWidth, canvasHeight, videoSize, false, 0);
  }
  if (state.isDrawing && state.draftString) {
    drawChordRibbon(state.draftString, nowMs, canvasWidth, canvasHeight, videoSize, true, 0);
  }
}

function drawChordRibbon(line, nowMs, canvasWidth, canvasHeight, videoSize, isDraft, xOffsetPx = 0) {
  const raw = resolveStringPixels(line, canvasWidth, canvasHeight, videoSize);
  const start = { x: raw.start.x + xOffsetPx, y: raw.start.y };
  const end = { x: raw.end.x + xOffsetPx, y: raw.end.y };
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;

  const label = isDraft
    ? (line.note ? line.note.name : line.chord.name)
    : line.chordName || getChordById(line.chordId).name;
  const accent = line.accent || getStringAccent(0);
  const endColor = accent.colorEnd || accent.color;

  const nx = -dy / len;
  const ny = dx / len;

  let waveOffset = 0;
  let touchT = 0.5;
  let ringIntensity = 0;
  if (!isDraft) {
    const age = nowMs - (line.vibrationStartMs ?? -Infinity);
    if (age >= 0 && age < VIBRATION_DURATION_MS) {
      const progress = age / VIBRATION_DURATION_MS;
      const decay = Math.exp(-progress * 3.5);
      waveOffset = Math.sin(age * 0.088) * (line.vibrationStrength || 18) * decay;
      touchT = line.vibrationTouchT ?? 0.5;
      ringIntensity = decay;
    }
  }

  const segments = 42;
  const spine = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pluckShape = t <= touchT ? t / touchT : (1 - t) / (1 - touchT);
    const envelope = 0.4 * Math.sin(Math.PI * t) + 0.6 * pluckShape;
    const disp = waveOffset * envelope;
    spine.push({
      t,
      x: start.x + dx * t + nx * disp,
      y: start.y + dy * t + ny * disp,
    });
  }

  ctx.save();

  // Highlight target string softly behind the ribbon until first pluck; flash brightly on first pluck.
  const isCoachTarget = !isDraft && line.id === getCoachHighlightStringId();
  const flashAge =
    !isDraft && line.id === state.firstPluckFlashStringId
      ? nowMs - state.firstPluckFlashStartMs
      : Infinity;
  const isFirstFlash = flashAge >= 0 && flashAge < 540;
  const outerAlpha = ctx.globalAlpha;

  if (isCoachTarget) {
    const pulse = 0.24 + 0.14 * Math.sin(nowMs * 0.006);
    ctx.save();
    ctx.globalAlpha = outerAlpha * pulse;
    ctx.strokeStyle = "#fde047";
    ctx.lineWidth = 22;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.restore();
  }

  if (isFirstFlash) {
    const flashAlpha = (1 - flashAge / 540) * 0.78;
    ctx.save();
    ctx.globalAlpha = outerAlpha * flashAlpha;
    ctx.strokeStyle = "#fef9c3";
    ctx.lineWidth = 22 * (1 - flashAge / 540) + 8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.restore();
  }

  const ribbonGrad = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
  ribbonGrad.addColorStop(0, accent.color);
  ribbonGrad.addColorStop(1, endColor);

  const baseHalfWidth = isDraft ? 5.5 : 6.6 + ringIntensity * 3.4;
  ctx.beginPath();
  for (let i = 0; i < spine.length; i++) {
    const p = spine[i];
    const hw = 1.6 + Math.sin(Math.PI * p.t) * baseHalfWidth;
    if (i === 0) ctx.moveTo(p.x + nx * hw, p.y + ny * hw);
    else ctx.lineTo(p.x + nx * hw, p.y + ny * hw);
  }
  for (let i = spine.length - 1; i >= 0; i--) {
    const p = spine[i];
    const hw = 1.6 + Math.sin(Math.PI * p.t) * baseHalfWidth;
    ctx.lineTo(p.x - nx * hw, p.y - ny * hw);
  }
  ctx.closePath();

  const prevAlpha = ctx.globalAlpha;

  // Layered translucent ribbon glow (avoids slow Canvas shadowBlur Gaussian passes).
  ctx.fillStyle = "rgba(4, 9, 22, 0.32)";
  ctx.shadowBlur = 0;
  ctx.fill();

  ctx.globalAlpha = prevAlpha * (isDraft ? 0.24 : 0.28 + ringIntensity * 0.14);
  ctx.strokeStyle = accent.color;
  ctx.lineWidth = isDraft ? 10 : 12 + ringIntensity * 4;
  ctx.lineJoin = "round";
  ctx.stroke();

  ctx.globalAlpha = prevAlpha * (isDraft ? 0.68 : 0.78 + ringIntensity * 0.18);
  ctx.fillStyle = ribbonGrad;
  ctx.fill();

  ctx.globalAlpha = prevAlpha * 0.96;
  ctx.beginPath();
  for (let i = 0; i < spine.length; i++) {
    const p = spine[i];
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.strokeStyle = "#fffdf7";
  ctx.lineWidth = isDraft ? 1.8 : 2 + ringIntensity * 0.9;
  ctx.lineCap = "round";
  ctx.stroke();

  if (!isDraft) {
    const age = nowMs - (line.vibrationStartMs ?? -Infinity);
    if (age >= 0 && age < 480) {
      const spread = (age / 480) * 0.6;
      const glintAlpha = prevAlpha * (1 - age / 480) * 0.9;
      ctx.save();
      ctx.globalAlpha = glintAlpha;
      ctx.fillStyle = "#fffdf0";
      for (const dir of [-1, 1]) {
        const tp = touchT + dir * spread;
        if (tp >= 0 && tp <= 1) {
          const idx = Math.min(spine.length - 1, Math.round(tp * segments));
          ctx.beginPath();
          ctx.arc(spine[idx].x, spine[idx].y, 3.8 * (1 - age / 480) + 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }

  const endpointEntries = [
    { key: "start", pt: start },
    { key: "end", pt: end },
  ];
  for (const { key, pt } of endpointEntries) {
    const isGrabbed =
      !isDraft &&
      state.activeResize &&
      state.activeResize.stringId === line.id &&
      state.activeResize.endpoint === key;
    const isHovered =
      !isDraft &&
      !isGrabbed &&
      state.hoverEndpoint &&
      state.hoverEndpoint.stringId === line.id &&
      state.hoverEndpoint.endpoint === key;

    if (isGrabbed || isHovered) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, isGrabbed ? 14 : 12, 0, Math.PI * 2);
      ctx.fillStyle = isGrabbed ? "rgba(253, 224, 71, 0.28)" : "rgba(251, 191, 36, 0.16)";
      ctx.strokeStyle = isGrabbed ? "#fef08a" : "#fbbf24";
      ctx.lineWidth = isGrabbed ? 2.4 : 1.8;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isGrabbed ? 8 : 7, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(4, 9, 22, 0.72)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, isGrabbed ? 5.8 : 4.8, 0, Math.PI * 2);
    ctx.fillStyle = isGrabbed ? "#fde047" : accent.color;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.1, 0, Math.PI * 2);
    ctx.fillStyle = "#fef3c7";
    ctx.fill();
  }

  // Keep chord label physically attached to its sliding ribbon (do not clamp X during slide!).
  const isSliding = Math.abs(xOffsetPx) > 0.5;
  const labelPos = isSliding
    ? { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 - 24 }
    : getStringLabelPosition({ start, end }, canvasWidth, canvasHeight, isDraft ? 34 : 24);

  const showMeter = isDraft && !line.note;
  ctx.shadowBlur = 0;
  ctx.font = "700 13px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const textWidth = ctx.measureText(label).width;
  const meterWidth = 46;
  const pillW = Math.max(textWidth + 18, showMeter ? meterWidth + 18 : 0);
  const pillH = showMeter ? 35 : 23;
  const pillX = labelPos.x - pillW / 2;
  const pillY = labelPos.y - pillH / 2;

  ctx.fillStyle = "rgba(5, 11, 24, 0.9)";
  ctx.strokeStyle = isDraft ? "#fbbf24" : accent.color;
  ctx.lineWidth = isDraft ? 1.4 : 1.15;
  roundRect(ctx, pillX, pillY, pillW, pillH, showMeter ? 11 : 999);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = isDraft ? "#fef3c7" : "#f8fafc";
  ctx.fillText(label, labelPos.x, showMeter ? labelPos.y - 5.5 : labelPos.y + 0.5);

  if (showMeter) {
    const segW = 8.5;
    const segH = 4;
    const gap = 4;
    const totalW = segW * PULL_STEP_COUNT + gap * (PULL_STEP_COUNT - 1);
    const startX = labelPos.x - totalW / 2;
    const barY = labelPos.y + 7.5;

    for (let i = 0; i < PULL_STEP_COUNT; i++) {
      ctx.fillStyle = i <= line.stepIndex ? "#fbbf24" : "rgba(148, 179, 224, 0.25)";
      roundRect(ctx, startX + i * (segW + gap), barY, segW, segH, 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function roundRect(context, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.lineTo(x + width - r, y);
  context.quadraticCurveTo(x + width, y, x + width, y + r);
  context.lineTo(x + width, y + height - r);
  context.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  context.lineTo(x + r, y + height);
  context.quadraticCurveTo(x, y + height, x, y + height - r);
  context.lineTo(x, y + r);
  context.quadraticCurveTo(x, y, x + r, y);
  context.closePath();
}

function drawRipplesAndSparks(nowMs, width, height, videoSize) {
  state.ripples = state.ripples.filter((r) => nowMs - r.startMs < RIPPLE_DURATION_MS);
  for (const r of state.ripples) {
    const t = (nowMs - r.startMs) / RIPPLE_DURATION_MS;
    const pt = landmarkToCanvas(r.norm, width, height, true, videoSize);

    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.92;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 8 + t * 62, 0, Math.PI * 2);
    ctx.strokeStyle = r.color || "#38bdf8";
    ctx.lineWidth = 2.6 * (1 - t * 0.55);
    ctx.stroke();

    const t2 = Math.max(0, t - 0.16) / 0.84;
    if (t2 > 0) {
      ctx.globalAlpha = (1 - t2) * 0.72;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 5 + t2 * 40, 0, Math.PI * 2);
      ctx.strokeStyle = "#fde68a";
      ctx.lineWidth = 1.6 * (1 - t2 * 0.5);
      ctx.shadowBlur = 0;
      ctx.stroke();
    }
    ctx.restore();
  }

  state.sparks = state.sparks.filter((s) => nowMs - s.startMs < SPARK_DURATION_MS);
  for (const s of state.sparks) {
    const ageSec = (nowMs - s.startMs) / 1000;
    const t = (nowMs - s.startMs) / SPARK_DURATION_MS;
    const origin = landmarkToCanvas(s.norm, width, height, true, videoSize);
    const x = origin.x + s.vx * ageSec;
    const y = origin.y + s.vy * ageSec;

    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.9;
    ctx.beginPath();
    ctx.arc(x, y, 2.4 * (1 - t * 0.5), 0, Math.PI * 2);
    ctx.fillStyle = s.color;
    ctx.fill();
    ctx.restore();
  }
}

function drawAllFingertipMarkers() {
  for (const track of state.prevTracks) {
    const alpha = typeof track.opacity === "number" ? track.opacity : 1;
    if (alpha <= 0.01) continue;
    for (const tip of track.fingertips) {
      const palette = FINGERTIP_COLORS[tip.key] || FINGERTIP_COLORS.thumb;
      const isPinchFinger = tip.key === "thumb" || tip.key === "index";
      drawGlowDot(tip.point, palette, track.isPresent && track.isPinching && isPinchFinger, alpha);
    }
  }
}

function drawGlowDot(point, palette, isBright, alpha = 1) {
  const outerGlow = isBright ? 17 : 11;
  const haloRadius = isBright ? 11.5 : 7.5;
  const rimRadius = isBright ? 7.8 : 5.4;
  const dotRadius = isBright ? 5.2 : 3.7;
  const coreRadius = isBright ? 2.5 : 1.7;
  const dotColor = isBright ? palette.brightColor : palette.color;
  const haloColor = isBright ? palette.brightHalo : palette.halo;

  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha));

  // Fast layered glow (identical soft look, ~10x faster than Canvas shadowBlur)
  ctx.beginPath();
  ctx.arc(point.x, point.y, outerGlow, 0, Math.PI * 2);
  ctx.fillStyle = haloColor;
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha * 0.42));
  ctx.fill();

  ctx.beginPath();
  ctx.arc(point.x, point.y, haloRadius, 0, Math.PI * 2);
  ctx.fillStyle = haloColor;
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha * 0.72));
  ctx.fill();

  // Subtle dark rim keeps the dot crisp against bright webcam backgrounds
  ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
  ctx.beginPath();
  ctx.arc(point.x, point.y, rimRadius, 0, Math.PI * 2);
  ctx.fillStyle = isBright ? "rgba(4, 9, 22, 0.34)" : "rgba(4, 9, 22, 0.48)";
  ctx.fill();

  // Colored fingertip marker (brightens on pinch without changing hue)
  ctx.beginPath();
  ctx.arc(point.x, point.y, dotRadius, 0, Math.PI * 2);
  ctx.fillStyle = dotColor;
  ctx.fill();

  // Crisp bright center
  ctx.beginPath();
  ctx.arc(point.x, point.y, coreRadius, 0, Math.PI * 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();

  ctx.restore();
}

function setMessage(text) {
  state.statusMessage = text;
}

function updateDebugUI() {
  const activeList = getActiveStringsList();
  const status = computeStatusFlags({
    isRunning: state.mode !== "idle",
    handsCount: state.handsCount,
    fingertipsCount: state.fingertipsCount,
    isDrawing: state.isDrawing,
    stringsCount: activeList.length,
  });

  const playLabel =
    state.playMode === "jam" ? "Jam" : state.playMode === "notes" ? "Notes" : "Chords";
  debugModeValueEl.textContent =
    state.mode === "idle" ? "Idle" : `${state.mode === "camera" ? "Cam" : "Touch"} · ${playLabel}`;
  debugBankValueEl.textContent = state.playMode === "jam" ? state.jam.activeBank : "—";
  handsCountEl.textContent = String(status.handsCount);
  fingertipsCountEl.textContent = String(status.fingertipsCount);
  stringsCountEl.textContent = String(status.stringsCount);

  drawingValueEl.textContent = status.isDrawing ? "Yes" : "Off";
  drawingStatusEl.classList.toggle("is-drawing", status.isDrawing);

  pullStepValueEl.textContent =
    state.isDrawing && state.draftString
      ? state.draftString.note
        ? state.draftString.note.name
        : `${state.draftString.stepIndex + 1}/4 · ${state.draftString.chord.name}`
      : "—";

  messageValueEl.textContent = state.statusMessage;
}
