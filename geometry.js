/**
 * Pure geometry and interaction rules for Air Piano.
 *
 * Keeping this math dependency-free lets Node.js unit tests verify
 * crossing detection, coordinate alignment, resize/fullscreen stability,
 * and frozen per-string chord snapshots without needing a webcam.
 */

export const LANDMARK = {
  WRIST: 0,
  THUMB_MCP: 2,
  THUMB_TIP: 4,
  INDEX_MCP: 5,
  INDEX_PIP: 6,
  INDEX_TIP: 8,
  MIDDLE_MCP: 9,
  MIDDLE_PIP: 10,
  MIDDLE_TIP: 12,
  RING_MCP: 13,
  RING_PIP: 14,
  RING_TIP: 16,
  PINKY_MCP: 17,
  PINKY_PIP: 18,
  PINKY_TIP: 20,
};

const PALM_LANDMARKS = [
  LANDMARK.WRIST,
  LANDMARK.INDEX_MCP,
  LANDMARK.MIDDLE_MCP,
  LANDMARK.RING_MCP,
  LANDMARK.PINKY_MCP,
];

export const FINGERTIPS = [
  { key: "thumb", index: LANDMARK.THUMB_TIP },
  { key: "index", index: LANDMARK.INDEX_TIP },
  { key: "middle", index: LANDMARK.MIDDLE_TIP },
  { key: "ring", index: LANDMARK.RING_TIP },
  { key: "pinky", index: LANDMARK.PINKY_TIP },
];

/**
 * Per-finger marker palette shared identically on both hands:
 *   thumb = gold, index = cyan, middle = violet, ring = rose, pinky = mint.
 * Pinching uses `brightColor` / `brightHalo` so thumb & index brighten
 * without shifting hue.
 */
export const FINGERTIP_COLORS = {
  thumb: {
    name: "gold",
    color: "#fbbf24",
    brightColor: "#fde047",
    halo: "rgba(251, 191, 36, 0.24)",
    brightHalo: "rgba(253, 224, 71, 0.44)",
  },
  index: {
    name: "cyan",
    color: "#38bdf8",
    brightColor: "#7dd3fc",
    halo: "rgba(56, 189, 248, 0.24)",
    brightHalo: "rgba(125, 211, 252, 0.46)",
  },
  middle: {
    name: "violet",
    color: "#a78bfa",
    brightColor: "#c4b5fd",
    halo: "rgba(167, 139, 250, 0.24)",
    brightHalo: "rgba(196, 181, 253, 0.44)",
  },
  ring: {
    name: "rose",
    color: "#fb7185",
    brightColor: "#fda4af",
    halo: "rgba(251, 113, 133, 0.24)",
    brightHalo: "rgba(253, 164, 175, 0.44)",
  },
  pinky: {
    name: "mint",
    color: "#34d399",
    brightColor: "#6ee7b7",
    halo: "rgba(52, 211, 153, 0.24)",
    brightHalo: "rgba(110, 231, 183, 0.44)",
  },
};

export const PINCH_ON_THRESHOLD = 0.055;
export const PINCH_OFF_THRESHOLD = 0.075;
export const MIN_STRING_LENGTH_PX = 40;
export const DEFAULT_PLUCK_COOLDOWN_MS = 280;
export const RELEASE_LOCK_GRACE_MS = 160;
export const MIN_CROSSING_MOVE_PX = 1.5;
export const ENDPOINT_GRAB_RADIUS_PX = 36;
export const ENDPOINT_GRAB_RADIUS_TOUCH_PX = 44;
export const ERASE_HIT_RADIUS_PX = 22;
export const ERASE_HIT_RADIUS_TOUCH_PX = 30;

const EPSILON = 1e-9;

export function distance(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Normalized Euclidean distance between two unmirrored webcam coordinates (0..1)
 * relative to the webcam preview diagonal so pulls feel identical regardless of
 * window size, aspect ratio, or fullscreen.
 */
export function getNormalizedLengthRatio(startNorm, endNorm, videoSize = null) {
  if (videoSize && videoSize.width && videoSize.height) {
    const dx = (endNorm.x - startNorm.x) * videoSize.width;
    const dy = (endNorm.y - startNorm.y) * videoSize.height;
    return Math.hypot(dx, dy) / Math.hypot(videoSize.width, videoSize.height);
  }
  return distance(startNorm, endNorm) / Math.SQRT2;
}

/**
 * Computes the rendered rectangle for a video inside a stage using CSS
 * `object-fit: cover` so landmarks and strings line up accurately even when
 * the webcam aspect ratio differs from the stage (including fullscreen).
 */
export function getCoverTransform(stageWidth, stageHeight, videoSize = null) {
  if (!videoSize || !videoSize.width || !videoSize.height) {
    return { renderWidth: stageWidth, renderHeight: stageHeight, offsetX: 0, offsetY: 0 };
  }

  const stageRatio = stageWidth / stageHeight;
  const videoRatio = videoSize.width / videoSize.height;

  if (videoRatio > stageRatio) {
    const renderHeight = stageHeight;
    const renderWidth = stageHeight * videoRatio;
    return {
      renderWidth,
      renderHeight,
      offsetX: (stageWidth - renderWidth) / 2,
      offsetY: 0,
    };
  }

  const renderWidth = stageWidth;
  const renderHeight = stageWidth / videoRatio;
  return {
    renderWidth,
    renderHeight,
    offsetX: 0,
    offsetY: (stageHeight - renderHeight) / 2,
  };
}

export function landmarkToCanvasWithTransform(
  landmark,
  transform,
  width,
  mirror = true
) {
  const rawX = transform.offsetX + landmark.x * transform.renderWidth;
  const y = transform.offsetY + landmark.y * transform.renderHeight;
  return {
    x: mirror ? width - rawX : rawX,
    y,
  };
}

/**
 * Converts a normalized MediaPipe landmark (0..1) into canvas pixel coordinates,
 * accounting for both `object-fit: cover` cropping and horizontal mirroring.
 */
export function landmarkToCanvas(landmark, width, height, mirror = true, videoSize = null) {
  const transform = getCoverTransform(width, height, videoSize);
  return landmarkToCanvasWithTransform(landmark, transform, width, mirror);
}

/**
 * Inverse of `landmarkToCanvas` — converts a mirrored canvas pixel point back
 * to unmirrored webcam normalized coordinates (0..1) so ripple effects stay
 * pinned to the exact finger-touch location even if resized mid-animation.
 */
export function canvasToLandmark(point, width, height, mirror = true, videoSize = null) {
  const { renderWidth, renderHeight, offsetX, offsetY } = getCoverTransform(
    width,
    height,
    videoSize
  );
  const rawX = mirror ? width - point.x : point.x;
  return {
    x: (rawX - offsetX) / renderWidth,
    y: (point.y - offsetY) / renderHeight,
  };
}

export function getIndexTip(landmarks, width, height, mirror = true, videoSize = null) {
  return landmarkToCanvas(landmarks[LANDMARK.INDEX_TIP], width, height, mirror, videoSize);
}

export function getFingertips(landmarks, width, height, mirror = true, videoSize = null) {
  return FINGERTIPS.map(({ key, index }) => ({
    key,
    index,
    point: landmarkToCanvas(landmarks[index], width, height, mirror, videoSize),
  }));
}

export function getPinchDistance(landmarks) {
  return distance(landmarks[LANDMARK.THUMB_TIP], landmarks[LANDMARK.INDEX_TIP]);
}

export function isPinching(
  landmarks,
  wasPinching = false,
  onThreshold = PINCH_ON_THRESHOLD,
  offThreshold = PINCH_OFF_THRESHOLD
) {
  const d = getPinchDistance(landmarks);
  return wasPinching ? d < offThreshold : d < onThreshold;
}

export function getPinchNorm(landmarks) {
  const thumb = landmarks[LANDMARK.THUMB_TIP];
  const index = landmarks[LANDMARK.INDEX_TIP];
  return {
    x: (thumb.x + index.x) / 2,
    y: (thumb.y + index.y) / 2,
  };
}

export function resolveStringPixels(stringLine, width, height, videoSize = null) {
  if (stringLine.startNorm && stringLine.endNorm) {
    return {
      start: landmarkToCanvas(stringLine.startNorm, width, height, true, videoSize),
      end: landmarkToCanvas(stringLine.endNorm, width, height, true, videoSize),
    };
  }
  return {
    start: stringLine.start,
    end: stringLine.end,
  };
}

/**
 * Finds the closest string endpoint (`"start"` or `"end"`) within `maxRadiusPx`.
 * Returns `null` when the point is not close enough to either glowing endpoint.
 */
export function findNearestEndpoint({
  point,
  strings,
  width,
  height,
  videoSize = null,
  maxRadiusPx = ENDPOINT_GRAB_RADIUS_PX,
}) {
  if (!point || !strings || strings.length === 0) return null;

  let best = null;
  let bestDist = maxRadiusPx;

  for (const str of strings) {
    const px = resolveStringPixels(str, width, height, videoSize);
    for (const endKey of ["start", "end"]) {
      const d = distance(point, px[endKey]);
      if (d <= bestDist) {
        bestDist = d;
        best = {
          string: str,
          endpoint: endKey,
          point: px[endKey],
          dist: d,
        };
      }
    }
  }

  return best;
}

/**
 * Finds the single closest string segment to `point` within `maxDistPx`.
 * When strings overlap with near-identical distance, breaks ties in favor
 * of the topmost layer (highest array index).
 */
export function findNearestStringForErase({
  point,
  strings,
  width,
  height,
  videoSize = null,
  maxDistPx = ERASE_HIT_RADIUS_PX,
}) {
  if (!point || !strings || strings.length === 0) return null;

  let best = null;
  let bestDist = maxDistPx;
  let bestIndex = -1;

  for (let i = 0; i < strings.length; i++) {
    const str = strings[i];
    const px = resolveStringPixels(str, width, height, videoSize);
    const dx = px.end.x - px.start.x;
    const dy = px.end.y - px.start.y;
    const lenSq = dx * dx + dy * dy;
    let d;
    if (lenSq <= EPSILON) {
      d = distance(point, px.start);
    } else {
      const t = Math.min(1, Math.max(0, ((point.x - px.start.x) * dx + (point.y - px.start.y) * dy) / lenSq));
      d = distance(point, { x: px.start.x + t * dx, y: px.start.y + t * dy });
    }

    if (d <= maxDistPx) {
      const isCloser = d < bestDist - 0.5;
      const isTopTie = Math.abs(d - bestDist) <= 0.5 && i > bestIndex;
      if (best === null || isCloser || isTopTie) {
        best = { string: str, index: i, dist: d };
        bestDist = d;
        bestIndex = i;
      }
    }
  }

  return best;
}

/**
 * Records a newly drawn ribbon on the LIFO undo stack.
 */
export function recordDrawAction(undoStack, stringId) {
  if (!Array.isArray(undoStack)) return;
  undoStack.push({ type: "draw", stringId });
}

/**
 * Removes exactly one string by `stringId`, preserving its layer index and
 * full snapshot on `undoStack` so Undo restores it identically.
 */
export function eraseStringAt(strings, undoStack, stringId) {
  if (!Array.isArray(strings)) return null;
  const index = strings.findIndex((s) => s.id === stringId);
  if (index === -1) return null;
  const [removed] = strings.splice(index, 1);
  if (Array.isArray(undoStack)) {
    undoStack.push({ type: "erase", index, string: removed });
  }
  return { index, string: removed };
}

/**
 * Undoes the latest Free Chords / Free Notes action (LIFO):
 *  - Undoing an erase restores that exact string at its original layer index.
 *  - Undoing a draw removes that drawn string.
 * Falls back to `pop()` only if `undoStack` is empty.
 */
export function undoFreeDrawAction(strings, undoStack) {
  if (!Array.isArray(strings)) return null;

  if (Array.isArray(undoStack)) {
    while (undoStack.length > 0) {
      const entry = undoStack.pop();
      if (entry.type === "erase" && entry.string) {
        const insertIdx = Math.min(strings.length, Math.max(0, entry.index));
        strings.splice(insertIdx, 0, entry.string);
        return { type: "restored", index: insertIdx, string: entry.string };
      }
      if (entry.type === "draw") {
        const idx = strings.findIndex((s) => s.id === entry.stringId);
        if (idx !== -1) {
          const [removed] = strings.splice(idx, 1);
          return { type: "removed", index: idx, string: removed };
        }
      }
    }
  }

  if (strings.length === 0) return null;
  const removed = strings.pop();
  return { type: "removed", index: strings.length, string: removed };
}

/**
 * Updates one endpoint of a locked string in normalized coordinates while
 * keeping the opposite endpoint fixed and enforcing `minLengthPx`.
 * Returns `true` if updated, `false` if rejected (e.g. collapsed too short).
 */
export function applyEndpointResize({
  stringLine,
  endpoint,
  targetNorm,
  width,
  height,
  videoSize = null,
  minLengthPx = MIN_STRING_LENGTH_PX,
}) {
  if (!stringLine || !targetNorm || (endpoint !== "start" && endpoint !== "end")) {
    return false;
  }

  const fixedKey = endpoint === "start" ? "endNorm" : "startNorm";
  const movingKey = endpoint === "start" ? "startNorm" : "endNorm";
  const fixedNorm = stringLine[fixedKey];
  if (!fixedNorm) return false;

  // Clamp normalized point softly inside [0.02..0.98] so endpoints stay reachable.
  const clampedNorm = {
    x: Math.min(0.98, Math.max(0.02, targetNorm.x)),
    y: Math.min(0.96, Math.max(0.04, targetNorm.y)),
  };

  const fixedPx = landmarkToCanvas(fixedNorm, width, height, true, videoSize);
  const movedPx = landmarkToCanvas(clampedNorm, width, height, true, videoSize);
  if (distance(fixedPx, movedPx) < minLengthPx) {
    return false;
  }

  stringLine[movingKey] = clampedNorm;
  stringLine.lengthRatio = getNormalizedLengthRatio(
    stringLine.startNorm,
    stringLine.endNorm,
    videoSize
  );
  return true;
}

function cross(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function onSegment(a, b, p) {
  return (
    p.x >= Math.min(a.x, b.x) - EPSILON &&
    p.x <= Math.max(a.x, b.x) + EPSILON &&
    p.y >= Math.min(a.y, b.y) - EPSILON &&
    p.y <= Math.max(a.y, b.y) + EPSILON
  );
}

export function segmentsIntersect(a, b, c, d) {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);

  if (
    ((d1 > EPSILON && d2 < -EPSILON) || (d1 < -EPSILON && d2 > EPSILON)) &&
    ((d3 > EPSILON && d4 < -EPSILON) || (d3 < -EPSILON && d4 > EPSILON))
  ) {
    return true;
  }

  if (Math.abs(d1) <= EPSILON && onSegment(c, d, a)) return true;
  if (Math.abs(d2) <= EPSILON && onSegment(c, d, b)) return true;
  if (Math.abs(d3) <= EPSILON && onSegment(a, b, c)) return true;
  if (Math.abs(d4) <= EPSILON && onSegment(a, b, d)) return true;

  return false;
}

export function getIntersectionPoint(a, b, c, d) {
  if (!segmentsIntersect(a, b, c, d)) return null;

  const rX = b.x - a.x;
  const rY = b.y - a.y;
  const sX = d.x - c.x;
  const sY = d.y - c.y;
  const denom = rX * sY - rY * sX;

  if (Math.abs(denom) <= EPSILON) {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  const t = ((c.x - a.x) * sY - (c.y - a.y) * sX) / denom;
  return {
    x: a.x + t * rX,
    y: a.y + t * rY,
  };
}

/**
 * Returns the parametric position (0..1) of a touch point along string AB so
 * vibration and ripple animations originate directly where the finger crossed.
 */
export function getTouchParamT(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPSILON) return 0.5;
  const t = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lenSq;
  return Math.min(0.94, Math.max(0.06, t));
}

export function getStringLabelPosition(
  stringLine,
  canvasWidth = Infinity,
  canvasHeight = Infinity,
  offsetPx = 24
) {
  const midX = (stringLine.start.x + stringLine.end.x) / 2;
  const midY = (stringLine.start.y + stringLine.end.y) / 2;
  const minPadX = 56;
  const minPadY = 26;

  const maxX = Number.isFinite(canvasWidth) ? Math.max(minPadX, canvasWidth - minPadX) : Infinity;
  const maxY = Number.isFinite(canvasHeight) ? Math.max(minPadY, canvasHeight - minPadY) : Infinity;

  return {
    x: Math.min(maxX, Math.max(minPadX, midX)),
    y: Math.min(maxY, Math.max(minPadY, midY - offsetPx)),
  };
}

export function evaluatePluckCrossing({
  prevPos,
  currPos,
  stringLine,
  nowMs,
  lastPluckMs = -Infinity,
  ignoreUntilMs = -Infinity,
  cooldownMs = DEFAULT_PLUCK_COOLDOWN_MS,
  minMovePx = MIN_CROSSING_MOVE_PX,
}) {
  if (!stringLine || !prevPos || !currPos) {
    return { triggered: false, reason: "missing-input", point: null, touchT: 0.5, speedPx: 0 };
  }

  const moveDist = distance(prevPos, currPos);
  if (moveDist < minMovePx) {
    return { triggered: false, reason: "too-small-move", point: null, touchT: 0.5, speedPx: moveDist };
  }

  const point = getIntersectionPoint(prevPos, currPos, stringLine.start, stringLine.end);
  if (!point) {
    return { triggered: false, reason: "no-crossing", point: null, touchT: 0.5, speedPx: moveDist };
  }

  const touchT = getTouchParamT(point, stringLine.start, stringLine.end);

  if (nowMs < ignoreUntilMs || nowMs - lastPluckMs < cooldownMs) {
    return { triggered: false, reason: "cooldown", point, touchT, speedPx: moveDist };
  }

  return { triggered: true, reason: "crossed", point, touchT, speedPx: moveDist };
}

export function evaluateSwipeAcrossStrings({
  prevPos,
  currPos,
  strings,
  nowMs,
  width = null,
  height = null,
  videoSize = null,
  cooldownMs = DEFAULT_PLUCK_COOLDOWN_MS,
  minMovePx = MIN_CROSSING_MOVE_PX,
}) {
  const hits = [];

  for (const str of strings) {
    const linePixels =
      width && height ? resolveStringPixels(str, width, height, videoSize) : str;

    const result = evaluatePluckCrossing({
      prevPos,
      currPos,
      stringLine: linePixels,
      nowMs,
      lastPluckMs: str.lastPluckMs ?? -Infinity,
      ignoreUntilMs: str.ignoreUntilMs ?? -Infinity,
      cooldownMs,
      minMovePx,
    });

    if (result.triggered) {
      hits.push({
        string: str,
        point: result.point,
        touchT: result.touchT,
        speedPx: result.speedPx,
      });
    }
  }

  return hits;
}

/**
 * Creates a locked string with a frozen chord snapshot (`chordId`, `chordName`,
 * `notes`) and its own accent color so later bank edits never change it.
 */
export function createLockedString({
  id,
  startNorm = null,
  endNorm = null,
  start = null,
  end = null,
  lengthRatio = null,
  chordId,
  chord = null,
  accent = null,
  isSingleNote = false,
  isExactNote = false,
  baseOctave = null,
  nowMs = 0,
  graceMs = RELEASE_LOCK_GRACE_MS,
}) {
  const computedRatio =
    lengthRatio !== null
      ? lengthRatio
      : startNorm && endNorm
        ? getNormalizedLengthRatio(startNorm, endNorm)
        : 0;

  return {
    id,
    startNorm: startNorm ? { x: startNorm.x, y: startNorm.y } : null,
    endNorm: endNorm ? { x: endNorm.x, y: endNorm.y } : null,
    start: start ? { x: start.x, y: start.y } : null,
    end: end ? { x: end.x, y: end.y } : null,
    lengthRatio: computedRatio,
    chordId: chord ? chord.id : chordId,
    chordName: chord ? chord.name : null,
    notes: chord ? chord.notes.map((n) => ({ ...n })) : null,
    accent: accent ? { ...accent } : null,
    isSingleNote,
    isExactNote,
    baseOctave,
    lastPluckMs: -Infinity,
    ignoreUntilMs: nowMs + graceMs,
    vibrationStartMs: -Infinity,
    vibrationStrength: 0,
    vibrationTouchT: 0.5,
  };
}

export function computeStatusFlags({
  isRunning,
  handsCount,
  fingertipsCount = 0,
  isDrawing,
  stringsCount = 0,
  hasLockedString = false,
}) {
  const count = stringsCount || (hasLockedString ? 1 : 0);
  return {
    handsCount,
    fingertipsCount,
    stringsCount: count,
    isDrawing: Boolean(isRunning && isDrawing),
    isReadyToPluck: Boolean(isRunning && count > 0 && !isDrawing),
  };
}

/**
 * Computes the true palm center from wrist + 4 MCP knuckles so fingertip
 * flicks alone do not masquerade as a palm swipe.
 */
export function getPalmCenterNorm(landmarks) {
  let sx = 0;
  let sy = 0;
  for (const idx of PALM_LANDMARKS) {
    sx += landmarks[idx].x;
    sy += landmarks[idx].y;
  }
  return {
    x: sx / PALM_LANDMARKS.length,
    y: sy / PALM_LANDMARKS.length,
  };
}

export function getPalmCenter(landmarks, width, height, mirror = true, videoSize = null) {
  return landmarkToCanvas(getPalmCenterNorm(landmarks), width, height, mirror, videoSize);
}

/**
 * Returns true when a hand is held in a natural open-palm posture:
 *   - At least 3 of the 4 main fingers are clearly extended past PIP & MCP
 *     (resilient to slight tilt or motion blur on fast webcam swipes).
 *   - Thumb is not pinched closed against the index fingertip.
 * Ordinary single-index-finger plucks (only 1 finger extended) return false.
 */
export function isOpenPalm(landmarks) {
  if (!landmarks || landmarks.length < 21) return false;
  const wrist = landmarks[LANDMARK.WRIST];
  const palmScale = distance(wrist, landmarks[LANDMARK.MIDDLE_MCP]);
  if (palmScale < 1e-4) return false;

  const fingers = [
    [LANDMARK.INDEX_MCP, LANDMARK.INDEX_PIP, LANDMARK.INDEX_TIP],
    [LANDMARK.MIDDLE_MCP, LANDMARK.MIDDLE_PIP, LANDMARK.MIDDLE_TIP],
    [LANDMARK.RING_MCP, LANDMARK.RING_PIP, LANDMARK.RING_TIP],
    [LANDMARK.PINKY_MCP, LANDMARK.PINKY_PIP, LANDMARK.PINKY_TIP],
  ];

  let extendedCount = 0;
  for (const [mcpIdx, pipIdx, tipIdx] of fingers) {
    const tipDist = distance(wrist, landmarks[tipIdx]);
    const pipDist = distance(wrist, landmarks[pipIdx]);
    const mcpDist = distance(wrist, landmarks[mcpIdx]);
    if (tipDist > pipDist * 1.05 && tipDist > mcpDist * 1.25) {
      extendedCount += 1;
    }
  }

  if (extendedCount < 3) {
    return false;
  }

  // Reject pinched / drawing posture
  const thumbIndexGap = distance(landmarks[LANDMARK.THUMB_TIP], landmarks[LANDMARK.INDEX_TIP]);
  if (thumbIndexGap < palmScale * 0.30) {
    return false;
  }

  return true;
}

/**
 * Comfortable one-hand open-palm rightward swipe detector (mirrored camera view).
 *
 * In mirrored canvas coordinates (`landmarkToCanvas(..., mirror=true)`),
 * moving your hand to YOUR RIGHT produces strictly positive `dx > 0`.
 *
 * Returns `{ triggered, suppressPlucks, swipingTrackIds, status }`, where
 * `status` is one of: `"idle" | "ready" | "swiping" | "switched" | "cooldown"`.
 */
export class PalmSwipeDetector {
  constructor(options = {}) {
    this.windowMs = options.windowMs ?? 480;
    this.minDurationMs = options.minDurationMs ?? 50;
    this.minDistanceRatio = options.minDistanceRatio ?? 0.10;
    this.preSuppressRatio = options.preSuppressRatio ?? 0.038;
    this.minSpeedRatio = options.minSpeedRatio ?? 0.24;
    this.maxVerticalRatio = options.maxVerticalRatio ?? 0.62;
    this.cooldownMs = options.cooldownMs ?? 700;
    this.postSuppressMs = options.postSuppressMs ?? 450;
    this.switchedDisplayMs = options.switchedDisplayMs ?? 1100;
    this.rearmQuietMs = options.rearmQuietMs ?? 110;
    this.rearmSpeedRatio = options.rearmSpeedRatio ?? 0.16;

    this.histories = new Map();
    this.armed = true;
    this.lastSwitchMs = -Infinity;
    this.suppressPlucksUntilMs = -Infinity;
    this.quietSinceMs = null;
  }

  reset() {
    this.histories.clear();
    this.armed = true;
    this.lastSwitchMs = -Infinity;
    this.suppressPlucksUntilMs = -Infinity;
    this.quietSinceMs = null;
  }

  update({ tracks, nowMs, stageWidth, isDrawing = false }) {
    const activeIds = new Set(tracks.map((t) => t.id));
    for (const id of this.histories.keys()) {
      if (!activeIds.has(id)) {
        this.histories.delete(id);
      }
    }

    const inSwitchedDisplay = nowMs - this.lastSwitchMs < this.switchedDisplayMs;
    const inSuppress = nowMs < this.suppressPlucksUntilMs;

    if (isDrawing || stageWidth <= 0 || tracks.length === 0) {
      if (tracks.length === 0 && nowMs - this.lastSwitchMs >= this.cooldownMs) {
        this.armed = true;
        this.quietSinceMs = null;
      }
      return {
        triggered: false,
        suppressPlucks: inSuppress,
        swipingTrackIds: new Set(),
        status: inSwitchedDisplay ? "switched" : "idle",
      };
    }

    const swipingTrackIds = new Set();
    let anyOpenPalm = false;
    let anyFastRightOpen = false;
    let triggered = false;

    for (const track of tracks) {
      let history = this.histories.get(track.id);
      if (!history) {
        history = [];
        this.histories.set(track.id, history);
      }

      const sampleOpen = Boolean(track.openPalm && !track.isPinching);
      history.push({
        timeMs: nowMs,
        x: track.palm.x,
        y: track.palm.y,
        openPalm: sampleOpen,
      });

      const cutoff = nowMs - this.windowMs;
      while (history.length > 0 && history[0].timeMs < cutoff) {
        history.shift();
      }

      if (!sampleOpen) {
        continue;
      }

      anyOpenPalm = true;

      if (history.length < 2) {
        continue;
      }

      let openCount = 0;
      let startSample = null;
      for (const sample of history) {
        if (sample.openPalm) {
          openCount += 1;
          if (!startSample) startSample = sample;
        }
      }

      if (!startSample || openCount < 2 || openCount / history.length < 0.55) {
        continue;
      }

      const dt = nowMs - startSample.timeMs;
      if (dt < this.minDurationMs) continue;

      const dx = track.palm.x - startSample.x; // +dx = rightward in mirrored preview
      const dy = track.palm.y - startSample.y;
      const speedPxPerSec = dx / (dt / 1000);
      const mostlyHorizontal = dx > 0 && Math.abs(dy) <= dx * this.maxVerticalRatio;

      if (mostlyHorizontal && speedPxPerSec >= stageWidth * this.rearmSpeedRatio) {
        anyFastRightOpen = true;
      }

      // Suppress plucks early once a horizontal open-palm sweep starts.
      if (
        mostlyHorizontal &&
        dx >= stageWidth * this.preSuppressRatio &&
        speedPxPerSec >= stageWidth * 0.2
      ) {
        swipingTrackIds.add(track.id);
      }

      if (
        this.armed &&
        nowMs - this.lastSwitchMs >= this.cooldownMs &&
        mostlyHorizontal &&
        dx >= stageWidth * this.minDistanceRatio &&
        speedPxPerSec >= stageWidth * this.minSpeedRatio
      ) {
        triggered = true;
        this.armed = false;
        this.lastSwitchMs = nowMs;
        this.suppressPlucksUntilMs = nowMs + this.postSuppressMs;
        this.quietSinceMs = null;
        swipingTrackIds.add(track.id);
        this.histories.clear();
        break;
      }
    }

    // Re-arm only after cooldown AND a brief quiet moment (or closed/removed hand).
    if (!this.armed && !triggered && nowMs - this.lastSwitchMs >= this.cooldownMs) {
      if (!anyFastRightOpen) {
        if (this.quietSinceMs === null) {
          this.quietSinceMs = nowMs;
        } else if (nowMs - this.quietSinceMs >= this.rearmQuietMs) {
          this.armed = true;
          this.quietSinceMs = null;
        }
      } else {
        this.quietSinceMs = null;
      }
    }

    let status = "idle";
    if (triggered || inSwitchedDisplay) {
      status = "switched";
    } else if (!this.armed) {
      status = "cooldown";
    } else if (swipingTrackIds.size > 0) {
      status = "swiping";
    } else if (anyOpenPalm) {
      status = "ready";
    }

    return {
      triggered,
      suppressPlucks: triggered || nowMs < this.suppressPlucksUntilMs,
      swipingTrackIds,
      status,
    };
  }
}

/**
 * Generates normalized ribbon endpoints for the 6 horizontal strings of a
 * Six-String Jam bank (spaced comfortably between top toolbar and bottom HUD).
 */
export function buildJamStrings(chordIds, bankKey, getChordByIdFn, getAccentFn) {
  const count = chordIds.length;
  const topY = 0.21;
  const bottomY = 0.74;
  const stepY = count > 1 ? (bottomY - topY) / (count - 1) : 0;
  const offset = bankKey === "B" ? 2 : 0;

  return chordIds.map((chordId, index) => {
    const chord = getChordByIdFn(chordId);
    const accent = getAccentFn(index + offset);
    const y = topY + stepY * index;

    return createLockedString({
      id: `${bankKey}-${index + 1}`,
      startNorm: { x: 0.16, y },
      endNorm: { x: 0.84, y },
      chord,
      accent,
      nowMs: 0,
      graceMs: 0,
    });
  });
}
