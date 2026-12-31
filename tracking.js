/**
 * Adaptive hand tracking & smoothing for Air Chords.
 *
 * Uses a One Euro Filter per landmark/point so:
 *  - Stationary hands stay rock-steady (tiny jitter is heavily filtered).
 *  - Fast moves and deliberate plucks stay snappy (cutoff rises with speed).
 *
 * Handles temporary occlusion & crossed hands without swapping IDs:
 *  - Matches hands globally using palm center, index tip, and handedness.
 *  - Keeps lost tracks fading out smoothly (no popping, no locked-string jumps).
 *  - Suppresses pluck/swipe triggers on reacquisition or unnatural teleports.
 */

function smoothingAlpha(cutoffHz, dtSec) {
  const safeDt = Math.max(1 / 240, Math.min(0.25, dtSec));
  const tau = 1 / (2 * Math.PI * Math.max(0.01, cutoffHz));
  return 1 / (1 + tau / safeDt);
}

export class OneEuroFilter1D {
  constructor({ minCutoff = 3.4, beta = 55.0, dCutoff = 4.0 } = {}) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.reset();
  }

  reset() {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrevMs = null;
  }

  filter(value, timeMs) {
    if (this.xPrev === null || this.tPrevMs === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrevMs = timeMs;
      return value;
    }

    const dtSec = Math.max(1 / 240, Math.min(0.25, (timeMs - this.tPrevMs) / 1000));
    const dx = (value - this.xPrev) / dtSec;
    const alphaD = smoothingAlpha(this.dCutoff, dtSec);
    const dxSmooth = this.dxPrev + alphaD * (dx - this.dxPrev);

    const cutoff = this.minCutoff + this.beta * Math.abs(dxSmooth);
    const alpha = smoothingAlpha(cutoff, dtSec);
    const xSmooth = this.xPrev + alpha * (value - this.xPrev);

    this.xPrev = xSmooth;
    this.dxPrev = dxSmooth;
    this.tPrevMs = timeMs;
    return xSmooth;
  }
}

export class OneEuroFilter2D {
  constructor(options = {}) {
    this.fx = new OneEuroFilter1D(options);
    this.fy = new OneEuroFilter1D(options);
  }

  reset(point = null, timeMs = null) {
    this.fx.reset();
    this.fy.reset();
    if (point && timeMs !== null) {
      this.fx.filter(point.x, timeMs);
      this.fy.filter(point.y, timeMs);
    }
  }

  filter(point, timeMs) {
    return {
      x: this.fx.filter(point.x, timeMs),
      y: this.fy.filter(point.y, timeMs),
    };
  }
}

const FINGERTIP_ENTRIES = [
  { key: "thumb", index: 4 },
  { key: "index", index: 8 },
  { key: "middle", index: 12 },
  { key: "ring", index: 16 },
  { key: "pinky", index: 20 },
];

const PALM_INDICES = [0, 5, 9, 13, 17];

function normDist(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function rawPalmCenterNorm(landmarks) {
  let sx = 0;
  let sy = 0;
  for (const idx of PALM_INDICES) {
    sx += landmarks[idx].x;
    sy += landmarks[idx].y;
  }
  return { x: sx / PALM_INDICES.length, y: sy / PALM_INDICES.length };
}

function rawPinchNorm(landmarks) {
  const thumb = landmarks[4];
  const index = landmarks[8];
  return { x: (thumb.x + index.x) / 2, y: (thumb.y + index.y) / 2 };
}

function extractHandednessLabel(handednesses, index) {
  const entry = handednesses?.[index]?.[0];
  if (!entry) return null;
  const label = entry.categoryName || entry.displayName || null;
  return label === "Left" || label === "Right" ? label : null;
}

/**
 * Computes optimal 1-to-1 assignment cost between existing tracks and newly
 * detected hands (exact permutation check since numHands <= 2).
 */
function assignHands(existingTracks, detections, nowMs) {
  if (detections.length === 0 || existingTracks.length === 0) {
    return detections.map(() => null);
  }

  const MAX_COST = 0.34;
  const pairCost = (track, det) => {
    const dtSec = Math.min(0.12, Math.max(0, (nowMs - track.lastSeenMs) / 1000));
    const predictedPalm = {
      x: track.lastRawPalm.x + track.velocity.x * dtSec,
      y: track.lastRawPalm.y + track.velocity.y * dtSec,
    };

    const palmDist = normDist(predictedPalm, det.palmNorm);
    const indexDist = normDist(track.lastRawIndex, det.indexNorm);

    // Reject implausibly far matches outright.
    if (palmDist > 0.28) return Infinity;

    let cost = palmDist * 0.72 + indexDist * 0.28;

    // Strong handedness affinity keeps crossed hands from ever swapping IDs.
    if (track.handedness && det.handedness) {
      cost += track.handedness === det.handedness ? -0.09 : 0.24;
    }

    return Math.max(0, cost);
  };

  // Exhaustive best assignment for <= 2 detections (fast and globally optimal).
  const assignments = detections.map(() => null);
  let bestScore = Infinity;
  let bestMap = assignments;

  const used = new Set();
  const current = new Array(detections.length).fill(null);

  const search = (detIdx, score) => {
    if (detIdx === detections.length) {
      if (score < bestScore) {
        bestScore = score;
        bestMap = [...current];
      }
      return;
    }

    // Option 1: match to an unused existing track
    for (let tIdx = 0; tIdx < existingTracks.length; tIdx++) {
      if (used.has(tIdx)) continue;
      const c = pairCost(existingTracks[tIdx], detections[detIdx]);
      if (c < MAX_COST) {
        used.add(tIdx);
        current[detIdx] = existingTracks[tIdx];
        search(detIdx + 1, score + c);
        used.delete(tIdx);
        current[detIdx] = null;
      }
    }

    // Option 2: treat as a new unmatched hand (penalty slightly above max valid cost)
    search(detIdx + 1, score + MAX_COST + 0.05);
  };

  search(0, 0);
  return bestMap;
}

export class AdaptiveHandTracker {
  constructor(options = {}) {
    this.filterOptions = options.filterOptions || {
      minCutoff: 3.4,
      beta: 55.0,
      dCutoff: 4.0,
    };
    this.fadeInMs = options.fadeInMs ?? 50;
    this.fadeOutMs = options.fadeOutMs ?? 160;
    this.occlusionHoldMs = options.occlusionHoldMs ?? 320;
    this.maxJumpNorm = options.maxJumpNorm ?? 0.22;
    this.jumpSuppressMs = options.jumpSuppressMs ?? 140;

    this.nextId = 1;
    this.tracks = new Map();
    this.lastUpdateMs = null;
  }

  reset() {
    this.tracks.clear();
    this.lastUpdateMs = null;
  }

  _createTrack(det, nowMs) {
    const id = this.nextId++;
    const tipFilters = {};
    for (const { key } of FINGERTIP_ENTRIES) {
      tipFilters[key] = new OneEuroFilter2D(this.filterOptions);
    }

    const track = {
      id,
      handedness: det.handedness,
      palmFilter: new OneEuroFilter2D(this.filterOptions),
      pinchFilter: new OneEuroFilter2D(this.filterOptions),
      tipFilters,

      lastRawPalm: det.palmNorm,
      lastRawIndex: det.indexNorm,
      velocity: { x: 0, y: 0 },

      palmNorm: det.palmNorm,
      pinchNorm: det.pinchNorm,
      fingertipNorms: det.fingertipNorms,
      prevIndexNorm: null,
      indexNorm: det.fingertipNorms.find((t) => t.key === "index").norm,

      isPinching: false,
      openPalm: det.openPalm,
      isPresent: true,
      opacity: 0.72, // Fast smooth fade-in on appearance
      lastSeenMs: nowMs,
      missingSinceMs: null,
      jumpSuppressedUntilMs: -Infinity,
    };

    // Prime filters immediately at first observed position (no pull from origin).
    track.palmFilter.reset(det.palmNorm, nowMs);
    track.pinchFilter.reset(det.pinchNorm, nowMs);
    for (const tip of det.fingertipNorms) {
      track.tipFilters[tip.key].reset(tip.norm, nowMs);
    }
    return track;
  }

  /**
   * Updates adaptive tracks for the latest MediaPipe detection result.
   *
   * Returns ALL active tracks including temporarily fading ghost tracks
   * (`isPresent: false, opacity: 0..1`). Callers should draw dots using
   * `track.opacity`, and only run gestures/plucks when
   * `track.isPresent && !track.jumpSuppressed`.
   */
  update({
    detectedHands = [],
    handednesses = [],
    nowMs,
    isPinchingFn,
    isOpenPalmFn,
  }) {
    const dtMs = this.lastUpdateMs === null ? 16.67 : Math.max(1, Math.min(120, nowMs - this.lastUpdateMs));
    this.lastUpdateMs = nowMs;

    const detections = detectedHands.map((landmarks, idx) => ({
      landmarks,
      handedness: extractHandednessLabel(handednesses, idx),
      palmNorm: rawPalmCenterNorm(landmarks),
      pinchNorm: rawPinchNorm(landmarks),
      indexNorm: { x: landmarks[8].x, y: landmarks[8].y },
      fingertipNorms: FINGERTIP_ENTRIES.map(({ key, index }) => ({
        key,
        index,
        norm: { x: landmarks[index].x, y: landmarks[index].y },
      })),
      openPalm: isOpenPalmFn ? Boolean(isOpenPalmFn(landmarks)) : false,
    }));

    const existingList = [...this.tracks.values()];
    const matchedTracks = assignHands(existingList, detections, nowMs);
    const seenIds = new Set();

    detections.forEach((det, idx) => {
      let track = matchedTracks[idx];

      if (!track) {
        track = this._createTrack(det, nowMs);
        track.isPinching = isPinchingFn ? Boolean(isPinchingFn(det.landmarks, false)) : false;
        this.tracks.set(track.id, track);
        seenIds.add(track.id);
        return;
      }

      seenIds.add(track.id);
      const wasMissing = !track.isPresent;
      const dtSec = Math.max(1 / 120, Math.min(0.25, (nowMs - track.lastSeenMs) / 1000));
      const jumpDist = normDist(track.lastRawPalm, det.palmNorm);
      const isJump = jumpDist > this.maxJumpNorm;

      // Update handedness when previously unknown (avoid overriding confidently matched labels)
      if (!track.handedness && det.handedness) {
        track.handedness = det.handedness;
      }

      if (wasMissing || isJump) {
        // Reacquired after occlusion or sudden jump: snap filters cleanly to avoid
        // sweeping trails, and suppress pluck/swipe triggers on the discontinuity.
        track.palmFilter.reset(det.palmNorm, nowMs);
        track.pinchFilter.reset(det.pinchNorm, nowMs);
        for (const tip of det.fingertipNorms) {
          track.tipFilters[tip.key].reset(tip.norm, nowMs);
        }
        track.palmNorm = det.palmNorm;
        track.pinchNorm = det.pinchNorm;
        track.fingertipNorms = det.fingertipNorms;
        track.prevIndexNorm = null;
        track.indexNorm = det.indexNorm;
        track.velocity = { x: 0, y: 0 };

        if (isJump) {
          track.jumpSuppressedUntilMs = nowMs + this.jumpSuppressMs;
        }
      } else {
        // Smooth velocity estimate for prediction during short occlusions
        const rawVx = (det.palmNorm.x - track.lastRawPalm.x) / dtSec;
        const rawVy = (det.palmNorm.y - track.lastRawPalm.y) / dtSec;
        track.velocity = {
          x: track.velocity.x * 0.6 + rawVx * 0.4,
          y: track.velocity.y * 0.6 + rawVy * 0.4,
        };

        track.prevIndexNorm = track.indexNorm;
        track.palmNorm = track.palmFilter.filter(det.palmNorm, nowMs);
        track.pinchNorm = track.pinchFilter.filter(det.pinchNorm, nowMs);
        track.fingertipNorms = det.fingertipNorms.map((tip) => ({
          key: tip.key,
          index: tip.index,
          norm: track.tipFilters[tip.key].filter(tip.norm, nowMs),
        }));
        track.indexNorm = track.fingertipNorms.find((t) => t.key === "index").norm;
      }

      track.lastRawPalm = det.palmNorm;
      track.lastRawIndex = det.indexNorm;
      track.isPinching = isPinchingFn ? Boolean(isPinchingFn(det.landmarks, track.isPinching)) : false;
      track.openPalm = det.openPalm;
      track.isPresent = true;
      track.missingSinceMs = null;
      track.lastSeenMs = nowMs;
      track.opacity = Math.min(1, track.opacity + dtMs / this.fadeInMs);
    });

    // Fade out any temporarily missing hands smoothly without losing their IDs right away.
    for (const [id, track] of this.tracks.entries()) {
      if (seenIds.has(id)) continue;

      if (track.isPresent) {
        track.isPresent = false;
        track.missingSinceMs = nowMs;
        track.prevIndexNorm = null;
        track.isPinching = false;
        track.openPalm = false;
      }

      track.opacity = Math.max(0, track.opacity - dtMs / this.fadeOutMs);
      const missingMs = nowMs - (track.missingSinceMs ?? nowMs);
      if (missingMs >= this.occlusionHoldMs && track.opacity <= 0) {
        this.tracks.delete(id);
      }
    }

    return [...this.tracks.values()].map((track) => ({
      ...track,
      jumpSuppressed: nowMs < track.jumpSuppressedUntilMs,
    }));
  }

  /**
   * Advances smooth fade-out on frames between MediaPipe inferences (60 fps rAF)
   * when the video pauses or stops cleanly.
   */
  fadeAllOut(nowMs) {
    const dtMs = this.lastUpdateMs === null ? 16.67 : Math.max(1, Math.min(120, nowMs - this.lastUpdateMs));
    this.lastUpdateMs = nowMs;
    for (const [id, track] of this.tracks.entries()) {
      track.isPresent = false;
      track.isPinching = false;
      track.openPalm = false;
      track.prevIndexNorm = null;
      track.opacity = Math.max(0, track.opacity - dtMs / this.fadeOutMs);
      if (track.opacity <= 0) {
        this.tracks.delete(id);
      }
    }
    return [...this.tracks.values()];
  }
}
