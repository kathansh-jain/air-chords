/**
 * Beginner-friendly Web Audio piano-like synthesizer.
 *
 * Plays any chord from the 204-chord library (or a frozen chord snapshot)
 * using layered harmonics and an acoustic-style filter/amplitude envelope.
 * Gain scales smoothly with note count so 9th chords never clip.
 */

import { getChordById } from "./chords.js";

export class PianoAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
  }

  /**
   * Must be called inside a user gesture (like clicking Start Camera or Play).
   */
  async init() {
    if (!this.ctx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioContextClass();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.72;
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx.state === "suspended") {
      await this.ctx.resume();
    }
  }

  /**
   * Plays a single piano note object (`{ freq }`) once.
   */
  playNote(noteObj, velocity = 0.85) {
    if (!noteObj || !Number.isFinite(noteObj.freq)) return noteObj;
    if (!this.ctx || !this.masterGain) return noteObj;
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }
    const clampedVelocity = Math.min(1, Math.max(0.35, velocity));
    this._triggerPianoNote(noteObj.freq, this.ctx.currentTime, clampedVelocity * 0.62);
    return noteObj;
  }

  /**
   * Plays a chord object or chordId once.
   * @param {string|object} chordOrId
   * @param {number} velocity Normalized loudness hint between 0.35 and 1.0
   * @returns {object} The chord definition played
   */
  playChord(chordOrId, velocity = 0.85) {
    const chord =
      typeof chordOrId === "object" && chordOrId && Array.isArray(chordOrId.notes)
        ? chordOrId
        : getChordById(chordOrId);

    if (!this.ctx || !this.masterGain) return chord;

    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }

    const now = this.ctx.currentTime;
    const clampedVelocity = Math.min(1, Math.max(0.35, velocity));
    const perNoteScale = 0.72 / Math.sqrt(Math.max(3, chord.notes.length));

    chord.notes.forEach(({ freq }, index) => {
      // Subtle stagger (~7 ms) gives triads and 9th chords a natural strummed warmth.
      this._triggerPianoNote(freq, now + index * 0.007, clampedVelocity * perNoteScale);
    });

    return chord;
  }

  _triggerPianoNote(freq, startTime, gainAmount) {
    const ctx = this.ctx;
    const duration = 2.3;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    // Keep low/mid notes warm while allowing high pitches like E6 (1318.5 Hz) to ring cleanly.
    const startCutoff = Math.min(Math.max(freq * 6, 3600), 12000);
    filter.frequency.setValueAtTime(startCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 2.1, 400), startTime + 0.34);
    filter.frequency.exponentialRampToValueAtTime(Math.max(freq * 1.15, 220), startTime + duration);

    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, startTime);
    noteGain.gain.linearRampToValueAtTime(gainAmount, startTime + 0.012);
    noteGain.gain.exponentialRampToValueAtTime(gainAmount * 0.45, startTime + 0.18);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    filter.connect(noteGain);
    noteGain.connect(this.masterGain);

    const partials = [
      { ratio: 1, type: "triangle", level: 1.0, detune: 0 },
      { ratio: 2, type: "sine", level: 0.34, detune: 1.4 },
      { ratio: 3, type: "sine", level: 0.12, detune: -1.4 },
    ];

    for (const partial of partials) {
      const osc = ctx.createOscillator();
      const partialGain = ctx.createGain();

      osc.type = partial.type;
      osc.frequency.setValueAtTime(freq * partial.ratio, startTime);
      osc.detune.setValueAtTime(partial.detune, startTime);

      partialGain.gain.setValueAtTime(partial.level, startTime);
      osc.connect(partialGain);
      partialGain.connect(filter);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }
  }
}
