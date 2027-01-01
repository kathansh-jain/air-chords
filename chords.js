/**
 * Full chord library (12 roots x 17 qualities = 204 chords), original preset
 * 4-chord banks, Air Chords ribbon palettes, and short-pull step selection.
 */

export const ROOTS = [
  { id: "c", name: "C", semitone: 0 },
  { id: "cs", name: "C♯", aliases: ["c#", "db", "c sharp"], semitone: 1 },
  { id: "d", name: "D", semitone: 2 },
  { id: "eb", name: "E♭", aliases: ["eb", "d#", "e flat"], semitone: 3 },
  { id: "e", name: "E", semitone: 4 },
  { id: "f", name: "F", semitone: 5 },
  { id: "fs", name: "F♯", aliases: ["f#", "gb", "f sharp"], semitone: 6 },
  { id: "g", name: "G", semitone: 7 },
  { id: "ab", name: "A♭", aliases: ["ab", "g#", "a flat"], semitone: 8 },
  { id: "a", name: "A", semitone: 9 },
  { id: "bb", name: "B♭", aliases: ["bb", "a#", "b flat"], semitone: 10 },
  { id: "b", name: "B", semitone: 11 },
];

export const QUALITIES = [
  { id: "maj", suffix: "", buttonLabel: "Maj", fullName: "Major", intervals: [0, 4, 7] },
  { id: "min", suffix: "m", buttonLabel: "m", fullName: "Minor", intervals: [0, 3, 7] },
  { id: "dim", suffix: "dim", buttonLabel: "dim", fullName: "Diminished", intervals: [0, 3, 6] },
  { id: "aug", suffix: "aug", buttonLabel: "aug", fullName: "Augmented", intervals: [0, 4, 8] },
  { id: "sus2", suffix: "sus2", buttonLabel: "sus2", fullName: "Sus2", intervals: [0, 2, 7] },
  { id: "sus4", suffix: "sus4", buttonLabel: "sus4", fullName: "Sus4", intervals: [0, 5, 7] },
  { id: "6", suffix: "6", buttonLabel: "6", fullName: "Major 6", intervals: [0, 4, 7, 9] },
  { id: "m6", suffix: "m6", buttonLabel: "m6", fullName: "Minor 6", intervals: [0, 3, 7, 9] },
  { id: "7", suffix: "7", buttonLabel: "7", fullName: "Dominant 7", intervals: [0, 4, 7, 10] },
  { id: "maj7", suffix: "maj7", buttonLabel: "maj7", fullName: "Major 7", intervals: [0, 4, 7, 11] },
  { id: "m7", suffix: "m7", buttonLabel: "m7", fullName: "Minor 7", intervals: [0, 3, 7, 10] },
  { id: "dim7", suffix: "dim7", buttonLabel: "dim7", fullName: "Diminished 7", intervals: [0, 3, 6, 9] },
  { id: "m7b5", suffix: "m7♭5", buttonLabel: "m7♭5", fullName: "Half-diminished 7", intervals: [0, 3, 6, 10] },
  { id: "add9", suffix: "add9", buttonLabel: "add9", fullName: "Add 9", intervals: [0, 4, 7, 14] },
  { id: "9", suffix: "9", buttonLabel: "9", fullName: "Dominant 9", intervals: [0, 4, 7, 10, 14] },
  { id: "maj9", suffix: "maj9", buttonLabel: "maj9", fullName: "Major 9", intervals: [0, 4, 7, 11, 14] },
  { id: "m9", suffix: "m9", buttonLabel: "m9", fullName: "Minor 9", intervals: [0, 3, 7, 10, 14] },
];

const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

function midiToFreq(midi) {
  return Number((440 * Math.pow(2, (midi - 69) / 12)).toFixed(2));
}

function midiToNoteName(midi) {
  const octave = Math.floor(midi / 12) - 1;
  return `${NOTE_NAMES[midi % 12]}${octave}`;
}

function buildChordLibrary() {
  const library = [];
  for (const root of ROOTS) {
    const baseMidi = root.semitone <= 4 ? 60 + root.semitone : 48 + root.semitone;
    for (const quality of QUALITIES) {
      const id = `${root.id}-${quality.id}`;
      const name = `${root.name}${quality.suffix}`;
      const notes = quality.intervals.map((interval) => {
        const midi = baseMidi + interval;
        return {
          midi,
          note: midiToNoteName(midi),
          freq: midiToFreq(midi),
        };
      });

      const searchParts = [
        name.toLowerCase(),
        `${root.name} ${quality.fullName}`.toLowerCase(),
        quality.id.toLowerCase(),
        name.replaceAll("♭", "b").replaceAll("♯", "#").toLowerCase(),
      ];
      if (root.aliases) {
        for (const alias of root.aliases) {
          searchParts.push(`${alias}${quality.suffix}`.toLowerCase());
          searchParts.push(`${alias}${quality.id}`.toLowerCase());
        }
      }

      library.push({
        id,
        rootId: root.id,
        qualityId: quality.id,
        name,
        fullName: `${root.name} ${quality.fullName}`,
        notes,
        searchKey: searchParts.join(" "),
      });
    }
  }
  return library;
}

export const CHORD_LIBRARY = buildChordLibrary();
const CHORD_BY_ID = new Map(CHORD_LIBRARY.map((chord) => [chord.id, chord]));

export const DEFAULT_BANK = ["c-maj", "a-min", "f-maj", "g-maj"];

/**
 * Default Six-String Jam banks (6 chord strings each, only the active bank
 * is shown and playable at any time).
 */
export const DEFAULT_JAM_BANKS = {
  A: ["c-maj", "a-min", "f-maj", "g-maj", "d-min", "e-min"],
  B: ["c-maj9", "a-m9", "f-maj7", "g-9", "d-m9", "e-7"],
};

export const JAM_STRING_COUNT = 6;

/**
 * Ready-to-play chord sets for Six-String Jam ("Choose a sound").
 * Playable chord sets only — never autoplayed. Previewing loads into a
 * temporary preview bank without overwriting saved A/B banks.
 */
export const JAM_PRESETS = [
  {
    id: "pop-starter",
    name: "Pop Starter",
    featured: true,
    chords: ["c-maj", "g-maj", "a-min", "f-maj", "d-min", "e-min"],
  },
  {
    id: "lo-fi",
    name: "Lo-fi",
    featured: true,
    chords: ["c-maj7", "a-m7", "d-m7", "g-7", "e-m7", "f-maj7"],
  },
  {
    id: "cinematic",
    name: "Cinematic",
    featured: true,
    chords: ["d-min", "bb-maj", "f-maj", "c-maj", "g-min", "a-sus4"],
  },
  {
    id: "late-night",
    name: "Late Night",
    featured: false,
    chords: ["a-min", "d-min", "f-maj7", "c-maj7", "e-m7", "e-7"],
  },
  {
    id: "sunrise",
    name: "Sunrise",
    featured: false,
    chords: ["d-maj", "g-maj", "a-maj", "b-min", "e-min", "fs-min"],
  },
  {
    id: "rainy-window",
    name: "Rainy Window",
    featured: false,
    chords: ["e-min", "g-maj", "d-maj", "c-maj7", "a-m7", "b-7"],
  },
  {
    id: "acoustic-cafe",
    name: "Acoustic Cafe",
    featured: false,
    chords: ["g-maj", "c-add9", "d-sus4", "e-m7", "a-m7", "d-maj"],
  },
  {
    id: "jazz-lounge",
    name: "Jazz Lounge",
    featured: false,
    chords: ["bb-maj7", "g-m7", "c-m7", "f-7", "eb-maj7", "d-m7"],
  },
  {
    id: "funk-pocket",
    name: "Funk Pocket",
    featured: false,
    chords: ["e-m7", "a-7", "d-9", "g-maj7", "b-m7", "e-9"],
  },
  {
    id: "dreamscape",
    name: "Dreamscape",
    featured: false,
    chords: ["a-maj7", "e-add9", "fs-m7", "d-maj7", "b-m7", "cs-m7"],
  },
  {
    id: "dark-mystery",
    name: "Dark Mystery",
    featured: false,
    chords: ["c-min", "ab-maj7", "f-min", "g-7", "eb-maj7", "bb-sus4"],
  },
];

export function getJamPresetById(presetId) {
  return JAM_PRESETS.find((preset) => preset.id === presetId) || null;
}

/**
 * Saves a Six-String Jam preset into Bank A or Bank B without touching the
 * opposite saved bank. Returns a fresh normalized jam state.
 */
export function savePresetToJamBank(jamState, presetId, targetBank) {
  const preset = getJamPresetById(presetId);
  const safeState = normalizeJamState(jamState);
  if (!preset) return safeState;
  const bankKey = targetBank === "B" ? "B" : "A";
  return {
    activeBank: bankKey,
    banks: {
      A: bankKey === "A" ? [...preset.chords] : [...safeState.banks.A],
      B: bankKey === "B" ? [...preset.chords] : [...safeState.banks.B],
    },
  };
}

/**
 * Single-note C-major scale templates & helpers for Free Notes mode.
 * Each octave step shifts MIDI pitch by exactly 12 semitones (exact 2x freq).
 */
export const NOTE_OCTAVE_MIN = 2;
export const NOTE_OCTAVE_MAX = 6;
export const DEFAULT_NOTE_OCTAVE = 4;

const SCALE_DEGREE_SEMITONES = [0, 2, 4, 5, 7, 9, 11, 12]; // C, D, E, F, G, A, B, C(+1)

export function createSingleNote(midi) {
  const safeMidi = Math.min(108, Math.max(24, Math.round(midi)));
  const octave = Math.floor(safeMidi / 12) - 1;
  const pitchClass = safeMidi % 12;
  const name = `${NOTE_NAMES[pitchClass]}${octave}`;
  return {
    id: `note-${safeMidi}`,
    midi: safeMidi,
    name,
    freq: midiToFreq(safeMidi),
  };
}

export const EXACT_NOTE_OPTIONS = [
  { id: "c", label: "C", semitone: 0 },
  { id: "cs", label: "C♯", semitone: 1 },
  { id: "d", label: "D", semitone: 2 },
  { id: "ds", label: "D♯", semitone: 3 },
  { id: "eb", label: "E♭", semitone: 3 },
  { id: "e", label: "E", semitone: 4 },
  { id: "f", label: "F", semitone: 5 },
  { id: "fs", label: "F♯", semitone: 6 },
  { id: "g", label: "G", semitone: 7 },
  { id: "gs", label: "G♯", semitone: 8 },
  { id: "ab", label: "A♭", semitone: 8 },
  { id: "a", label: "A", semitone: 9 },
  { id: "as", label: "A♯", semitone: 10 },
  { id: "bb", label: "B♭", semitone: 10 },
  { id: "b", label: "B", semitone: 11 },
];

export function createNoteFromRootOctave(rootId, octave) {
  const exactOpt =
    EXACT_NOTE_OPTIONS.find((opt) => opt.id === rootId) ||
    ROOTS.find((r) => r.id === rootId) ||
    EXACT_NOTE_OPTIONS[0];
  const label = exactOpt.label || exactOpt.name;
  const clampedOct = Math.min(8, Math.max(1, Math.round(Number(octave) || 4)));
  const midi = Math.min(108, Math.max(24, (clampedOct + 1) * 12 + exactOpt.semitone));
  const actualOct = Math.floor(midi / 12) - 1;
  return {
    id: `note-${midi}-${exactOpt.id}`,
    midi,
    name: `${label}${actualOct}`,
    freq: midiToFreq(midi),
  };
}

/**
 * Single source of truth for resolving the pitch of a Free Notes ribbon
 * (used by both mouse/touch and webcam pinch-drawing).
 * When `isExact` is true, length/sensitivity/baseOctave are completely ignored.
 */
export function resolveFreeNoteDraft({
  isExact = false,
  exactRootId = "e",
  exactOctave = 6,
  deltaRatio = 0,
  prevStep = 0,
  sensitivity = DEFAULT_PULL_SENSITIVITY,
  baseOctave = DEFAULT_NOTE_OCTAVE,
}) {
  if (isExact) {
    const note = createNoteFromRootOctave(exactRootId, exactOctave);
    return { stepIndex: 0, note };
  }
  return selectNoteByPullDelta(deltaRatio, prevStep, sensitivity, baseOctave);
}

export function buildNoteScaleForOctave(baseOctave = DEFAULT_NOTE_OCTAVE) {
  const clamped = Math.min(NOTE_OCTAVE_MAX, Math.max(NOTE_OCTAVE_MIN, Math.round(baseOctave)));
  const baseMidi = (clamped + 1) * 12; // C of `baseOctave` (C4 = 60)
  return SCALE_DEGREE_SEMITONES.map((offset) => createSingleNote(baseMidi + offset));
}

export function getOctaveRangeLabel(baseOctave = DEFAULT_NOTE_OCTAVE) {
  const clamped = Math.min(NOTE_OCTAVE_MAX, Math.max(NOTE_OCTAVE_MIN, Math.round(baseOctave)));
  return `C${clamped}–C${clamped + 1}`;
}

export const FREE_NOTES = buildNoteScaleForOctave(DEFAULT_NOTE_OCTAVE);

export function selectNoteByPullDelta(
  deltaRatio,
  currentNoteIndex = 0,
  sensitivity = DEFAULT_PULL_SENSITIVITY,
  baseOctave = DEFAULT_NOTE_OCTAVE
) {
  const scale = buildNoteScaleForOctave(baseOctave);
  const safeDelta = Math.max(0, deltaRatio);
  const stepSize = getPullStepSize(sensitivity) * 0.72;
  const buffer = stepSize * 0.2;
  const maxIndex = scale.length - 1;
  let index = Math.min(maxIndex, Math.max(0, currentNoteIndex));

  while (index < maxIndex && safeDelta >= stepSize * (index + 1) + buffer) {
    index += 1;
  }
  while (index > 0 && safeDelta < stepSize * index - buffer) {
    index -= 1;
  }
  return { stepIndex: index, note: scale[index] };
}

/**
 * Inverse string-length pitch rule used when resizing a length-based Free Notes
 * string: shorter string = higher pitch, longer string = lower pitch.
 * Hysteresis buffer prevents flickering right on a threshold.
 */
const RESIZE_LENGTH_THRESHOLDS = [0.10, 0.14, 0.18, 0.22, 0.26, 0.30, 0.35];

export function selectNoteByStringLength(
  lengthRatio,
  currentMidi = null,
  baseOctave = DEFAULT_NOTE_OCTAVE,
  buffer = 0.01
) {
  const scale = buildNoteScaleForOctave(baseOctave); // low C -> high C
  const safeRatio = Math.max(0, lengthRatio);
  const maxIndex = scale.length - 1;

  // Higher length -> lower scale index (shorter = higher, longer = lower)
  const rawIndexForRatio = (ratio) => {
    for (let i = 0; i < RESIZE_LENGTH_THRESHOLDS.length; i++) {
      if (ratio < RESIZE_LENGTH_THRESHOLDS[i]) {
        return maxIndex - i;
      }
    }
    return 0;
  };

  if (currentMidi === null || !Number.isFinite(currentMidi)) {
    return scale[rawIndexForRatio(safeRatio)];
  }

  let idx = scale.findIndex((n) => n.midi === currentMidi);
  if (idx === -1) {
    return scale[rawIndexForRatio(safeRatio)];
  }

  // Moving higher in pitch (idx -> idx + 1) requires shortening past threshold - buffer
  while (idx < maxIndex) {
    const thresholdIdx = maxIndex - (idx + 1);
    if (safeRatio < RESIZE_LENGTH_THRESHOLDS[thresholdIdx] - buffer) {
      idx += 1;
    } else {
      break;
    }
  }

  // Moving lower in pitch (idx -> idx - 1) requires stretching past threshold + buffer
  while (idx > 0) {
    const thresholdIdx = maxIndex - idx;
    if (safeRatio >= RESIZE_LENGTH_THRESHOLDS[thresholdIdx] + buffer) {
      idx -= 1;
    } else {
      break;
    }
  }

  return scale[idx];
}

/**
 * Validates and normalizes saved Six-String Jam state from localStorage.
 */
export function normalizeJamState(raw) {
  const normalizeBank = (list, fallback) => {
    if (!Array.isArray(list) || list.length !== JAM_STRING_COUNT) {
      return [...fallback];
    }
    return list.map((id) => getChordById(id).id);
  };

  return {
    activeBank: raw && raw.activeBank === "B" ? "B" : "A",
    banks: {
      A: normalizeBank(raw?.banks?.A, DEFAULT_JAM_BANKS.A),
      B: normalizeBank(raw?.banks?.B, DEFAULT_JAM_BANKS.B),
    },
  };
}

export function toggleJamBank(activeBank) {
  return activeBank === "A" ? "B" : "A";
}

export function swapJamChordOrder(bankList, fromIndex, toIndex) {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= bankList.length ||
    toIndex >= bankList.length ||
    fromIndex === toIndex
  ) {
    return [...bankList];
  }
  const next = [...bankList];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

export const PRESET_BANKS = [
  { id: "open", name: "Open Circle", chords: ["c-maj", "a-min", "f-maj", "g-maj"] },
  { id: "midnight", name: "Midnight Glass", chords: ["c-maj9", "a-m9", "d-m9", "g-9"] },
  { id: "horizon", name: "Warm Horizon", chords: ["f-maj7", "e-m7", "d-m7", "c-maj7"] },
  { id: "lounge", name: "Late Lounge", chords: ["d-m7", "g-7", "c-maj7", "a-7"] },
  { id: "quiet", name: "Quiet Minor", chords: ["a-min", "f-maj", "d-min", "e-7"] },
  { id: "airy", name: "Airy Sus", chords: ["c-sus2", "g-sus4", "a-sus2", "d-sus4"] },
];

/**
 * Original Air Chords ribbon palette — vibrant jewel tones tuned for midnight blue
 * and bright rooms alike.
 */
export const STRING_ACCENTS = [
  { color: "#38bdf8", colorEnd: "#2dd4bf", glow: "rgba(56, 189, 248, 0.56)", core: "#f0f9ff" }, // sapphire -> teal
  { color: "#fb7185", colorEnd: "#f59e0b", glow: "rgba(251, 113, 133, 0.56)", core: "#fff1f2" }, // rose -> amber
  { color: "#2dd4bf", colorEnd: "#a3e635", glow: "rgba(45, 212, 191, 0.56)", core: "#f0fdfa" }, // seafoam -> lime
  { color: "#a78bfa", colorEnd: "#e879f9", glow: "rgba(167, 139, 250, 0.56)", core: "#f5f3ff" }, // iris -> orchid
  { color: "#fbbf24", colorEnd: "#fb923c", glow: "rgba(251, 191, 36, 0.56)", core: "#fffbeb" }, // gold -> peach
  { color: "#e879f9", colorEnd: "#38bdf8", glow: "rgba(232, 121, 249, 0.56)", core: "#fdf4ff" }, // orchid -> sky
  { color: "#a3e635", colorEnd: "#34d399", glow: "rgba(163, 230, 53, 0.56)", core: "#f7fee7" }, // lime -> mint
  { color: "#fb923c", colorEnd: "#fb7185", glow: "rgba(251, 146, 60, 0.56)", core: "#fff7ed" }, // peach -> coral
];

export function getStringAccent(stringIndex) {
  return STRING_ACCENTS[Math.abs(stringIndex) % STRING_ACCENTS.length];
}

export function getChordById(chordId) {
  return CHORD_BY_ID.get(chordId) || CHORD_BY_ID.get("c-maj");
}

export function searchChords(query) {
  const q = String(query || "").trim().toLowerCase().replaceAll("♭", "b").replaceAll("♯", "#");
  if (!q) return [];
  return CHORD_LIBRARY
    .filter((chord) => chord.searchKey.includes(q))
    .sort((a, b) => {
      const aNorm = a.name.toLowerCase().replaceAll("♭", "b").replaceAll("♯", "#");
      const bNorm = b.name.toLowerCase().replaceAll("♭", "b").replaceAll("♯", "#");
      const aRank = aNorm === q ? 0 : aNorm.startsWith(q) ? 1 : 2;
      const bRank = bNorm === q ? 0 : bNorm.startsWith(q) ? 1 : 2;
      return aRank - bRank;
    })
    .slice(0, 24);
}

/**
 * Default sensitivity is high (`80`) so small stretches step through all 4 chords
 * comfortably without stretching your arms.
 *   sensitivity = 100 -> stepSize = 0.026 (~38 px total / ~19 px per hand on 1280x720)
 *   sensitivity = 80  -> stepSize = 0.038 (~56 px total / ~28 px per hand on 1280x720)
 *   sensitivity = 0   -> stepSize = 0.086 (~126 px total / ~63 px per hand on 1280x720)
 */
export const DEFAULT_PULL_SENSITIVITY = 80;
export const PULL_STEP_COUNT = 4;
export const MAX_STEP_SIZE = 0.086;
export const MIN_STEP_SIZE = 0.026;
export const PULL_BUFFER_RATIO = 0.22;

export function getPullStepSize(sensitivity = DEFAULT_PULL_SENSITIVITY) {
  const clamped = Math.min(100, Math.max(0, Number(sensitivity) || 0));
  return MAX_STEP_SIZE - (clamped / 100) * (MAX_STEP_SIZE - MIN_STEP_SIZE);
}

export function getSensitivityLabel(sensitivity) {
  if (sensitivity >= 67) return "High (Short)";
  if (sensitivity >= 34) return "Medium";
  return "Low (Wide)";
}

/**
 * Selects active bank slot (0..3) from relative pull delta anchored at the
 * starting spacing, using a hysteresis buffer so jitter doesn't flip labels.
 */
export function selectStepByPullDelta(
  deltaRatio,
  currentStepIndex = 0,
  sensitivity = DEFAULT_PULL_SENSITIVITY,
  bufferRatio = PULL_BUFFER_RATIO
) {
  const safeDelta = Math.max(0, deltaRatio);
  const stepSize = getPullStepSize(sensitivity);
  const buffer = stepSize * bufferRatio;
  const maxIndex = PULL_STEP_COUNT - 1;

  let index = Math.min(maxIndex, Math.max(0, currentStepIndex));

  while (index < maxIndex && safeDelta >= stepSize * (index + 1) + buffer) {
    index += 1;
  }
  while (index > 0 && safeDelta < stepSize * index - buffer) {
    index -= 1;
  }

  return {
    stepIndex: index,
    stepSize,
    buffer,
    progress: Math.min(1, safeDelta / (stepSize * PULL_STEP_COUNT)),
  };
}

/**
 * Appends a played chord entry to the recent history strip, keeping at most `limit`
 * (default 4) most recent plays.
 */
export function pushRecentChord(history, entry, limit = 4) {
  const next = [...history, entry];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
