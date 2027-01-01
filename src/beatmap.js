// @ts-check

import { isPlainRecord } from "./canonical.js";

/** @typedef {"v2" | "v3" | "v4"} BeatMapFormat */

/**
 * Parse and narrow one Beat Saber Standard difficulty document.
 * Normalized x/y and cell values retain Beat Saber's bottom-left source convention;
 * canonical top-left AeroBeat cells are derived exactly once by target emitters.
 *
 * @param {Uint8Array | string} input
 * @param {BeatMapFormat} format
 * @param {boolean} [generated] Preserve bsgen's per-difficulty tempo map.
 * @param {boolean} [original] Read a mapper-made chart, including its v2/v3 tempo changes.
 * @param {number} [infoBpm] Info BPM; an original tempo event at the tempo already in force is a no-op and is dropped.
 * @returns {Readonly<Record<string, readonly Readonly<Record<string, unknown>>[]>>}
 */
export function parseBeatMapDifficulty(input, format, generated = false, original = false, infoBpm = Number.NaN) {
  const text = typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true }).decode(input);
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new AuthoringParseError("difficulty_json_invalid", `Difficulty JSON could not be parsed${diagnostic(cause)}`);
  }
  if (!isPlainRecord(parsed)) throw new AuthoringParseError("difficulty_shape_invalid", "Difficulty root must be a plain record");
  const summary = format === "v4" ? normalizeV4(parsed) : format === "v2" ? normalizeV2(parsed, original) : normalizeV3(parsed);
  if (original) {
    const walls = obstacleArray(parsed, format === "v2" ? "_obstacles" : "obstacles", "obstacles");
    if (summary.obstacles.length !== walls.length) throw new AuthoringParseError("original_obstacle_unsupported", "Original wall has no playable footprint or unsupported geometry");
    // Check raw times first: the normalizer's fallback could turn a missing tail into a zero span.
    const groups = format === "v2" ? [parsed._sliders ?? parsed.sliders] : format === "v4" ? [parsed.arcs, parsed.chains] : [parsed.sliders, parsed.burstSliders];
    for (const group of groups) {
      for (const entry of array(group)) {
        if (!isPlainRecord(entry)) continue;
        const start = format === "v2" ? entry._headTime ?? entry.b : format === "v4" ? entry.hb : entry.b;
        const end = format === "v2" ? entry._tailTime ?? entry.tb : entry.tb;
        if (!Number.isFinite(start) || !Number.isFinite(end)) throw new AuthoringParseError("original_span_unsupported", "Original arc or chain needs numeric endpoints");
      }
    }
    // A connector cannot run backwards or occupy zero beats. Its notes stand alone.
    summary.sliders = summary.sliders.filter(span => span.end > span.start);
    summary.burstSliders = summary.burstSliders.filter(span => span.end > span.start);
    if (format !== "v4") {
      const bpmEvents = originalTempoEvents(parsed, format, infoBpm);
      if (bpmEvents.length) Object.assign(summary, { bpmEvents });
    }
  }
  if (format === "v4" || format === "v2") return freezeSummary(summary);
  if (!generated || parsed.bpmEvents === undefined) return freezeSummary(summary);
  if (!Array.isArray(parsed.bpmEvents)) throw new AuthoringParseError("tempo_invalid", "Expected bpmEvents array");
  if (!parsed.bpmEvents.length) return freezeSummary(summary);
  const bpmEvents = parsed.bpmEvents.map((event) => {
    if (!isPlainRecord(event) || typeof event.b !== "number" || typeof event.m !== "number" || !Number.isFinite(event.b) || !Number.isFinite(event.m) || event.b < 0 || event.m <= 0) throw new AuthoringParseError("tempo_invalid", "Invalid generated tempo event");
    return { startBeat: event.b, bpm: event.m };
  });
  return freezeSummary({ ...summary, bpmEvents });
}

/**
 * Tempo changes the game plays in an original chart: v3 `bpmEvents` or v2 `_events` type 100.
 * `_customData._BPMChanges` are editor grid markers the game ignores, so they are never read.
 * Each beat is counted at the tempo in force before it, as in the game and the authored timing mapper.
 * Sorted, one event per beat (the last in source order wins), and events that keep the tempo are dropped.
 *
 * @param {Record<string, unknown>} map @param {"v2" | "v3"} format @param {number} infoBpm
 */
function originalTempoEvents(map, format, infoBpm) {
  /** @type {{startBeat: unknown, bpm: unknown}[]} */ let raw = [];
  if (format === "v3") {
    if (map.bpmEvents === undefined) return [];
    if (!Array.isArray(map.bpmEvents)) throw new AuthoringParseError("tempo_invalid", "Expected bpmEvents array");
    raw = map.bpmEvents.map((event) => {
      if (!isPlainRecord(event)) throw new AuthoringParseError("tempo_invalid", "Original tempo event must be a plain record");
      return { startBeat: event.b, bpm: event.m };
    });
  } else {
    for (const event of array(map._events)) {
      if (!isPlainRecord(event) || (event._type ?? event.type) !== 100) continue;
      // Maps older than v2.5.0 carry the BPM in _value.
      const floatValue = event._floatValue;
      raw.push({ startBeat: event._time ?? event.b, bpm: typeof floatValue === "number" && Number.isFinite(floatValue) ? floatValue : event._value });
    }
  }
  if (!raw.length) return [];
  // No-op events are dropped against the Info BPM; without it, a later no-op would silently add a segment.
  if (!Number.isFinite(infoBpm) || infoBpm <= 0) throw new AuthoringParseError("tempo_invalid", "Original tempo events need the Info BPM");
  const valid = raw.map(({ startBeat, bpm }) => {
    if (typeof startBeat !== "number" || !Number.isFinite(startBeat) || startBeat < 0 || typeof bpm !== "number" || !Number.isFinite(bpm) || bpm <= 0) throw new AuthoringParseError("tempo_invalid", "Original tempo event needs a finite non-negative beat and a positive BPM");
    return { startBeat, bpm };
  });
  valid.sort((left, right) => left.startBeat - right.startBeat);
  const events = [];
  let tempo = infoBpm;
  for (let index = 0; index < valid.length; index += 1) {
    const event = valid[index];
    if (valid[index + 1]?.startBeat === event.startBeat) continue;
    // Editors often write the Info BPM back as a float32 (105 -> 105.00001525878906). Within one part per million the
    // timing drifts under 1.2 ms over 20 minutes, so it keeps the tempo and stays a no-op (flat, byte-identical package).
    if (Math.abs(event.bpm - tempo) <= tempo * 1e-6) continue;
    events.push(event);
    tempo = event.bpm;
  }
  return events;
}

/** @param {Record<string, unknown>} map */
function normalizeV2(map, original = false) {
  const notes = array(map._notes ?? map.notes);
  const colorNotes = [];
  const bombNotes = [];
  let colorIndex = 0;
  for (const entry of notes) {
    if (!isPlainRecord(entry)) continue;
    const type = integer(entry._type ?? entry.type, -1);
    const x = integer(entry._lineIndex ?? entry.lineIndex, 0);
    const y = integer(entry._lineLayer ?? entry.lineLayer, 0);
    if (type === 0 || type === 1) {
      colorNotes.push(noteRecord(colorIndex++, number(entry._time ?? entry.b, 0), x, y, type, integer(entry._cutDirection ?? entry.cutDirection, 8), 0, false));
    } else if (type === 3) {
      bombNotes.push({ start: number(entry._time ?? entry.b, 0), x, y, cell: cellFromXY(x, y) });
    }
  }
  // Type 1 is a crouch wall. Only the legacy workout path omits it.
  const rawV2Obstacles = obstacleArray(map, "_obstacles", "obstacles");
  const obstacles = [];
  for (let sourceIndex = 0; sourceIndex < rawV2Obstacles.length; sourceIndex += 1) {
    const entry = rawV2Obstacles[sourceIndex];
    if (!isPlainRecord(entry)) continue;
    const entryType = integer(entry._type ?? entry.type, -1);
    if (!original && entryType === 1) continue;
    const obstacle = normalizeV2Obstacle(entry, sourceIndex, original);
    if (obstacle) obstacles.push(obstacle);
  }
  const sliders = array(map._sliders ?? map.sliders).flatMap((entry) => isPlainRecord(entry) ? [{
    start: number(entry._headTime ?? entry.b, 0),
    end: number(entry._tailTime ?? entry.tb ?? entry._headTime ?? entry.b, 0),
    cell: cellFromXY(integer(entry._headLineIndex ?? entry.x, 0), integer(entry._headLineLayer ?? entry.y, 0)),
    tailCell: cellFromXY(integer(entry._tailLineIndex ?? entry.tx, 0), integer(entry._tailLineLayer ?? entry.ty, 0)),
    hand: handFromColor(integer(entry._colorType ?? entry.c, 0)),
    direction: integer(entry._headCutDirection ?? entry.d, 8),
    tailDirection: integer(entry._tailCutDirection ?? entry.tc ?? entry._headCutDirection ?? entry.d, 8),
    headCurveMultiplier: number(entry._headControlPointLengthMultiplier ?? entry.mu, 1),
    tailCurveMultiplier: number(entry._tailControlPointLengthMultiplier ?? entry.tmu, 1),
    midAnchorMode: integer(entry._sliderMidAnchorMode ?? entry.m, 0)
  }] : []);
  return { colorNotes, bombNotes, obstacles, sliders, burstSliders: [] };
}

/** @param {Record<string, unknown>} map */
function normalizeV3(map) {
  const colorNotes = array(map.colorNotes).flatMap((entry, sourceIndex) => {
    if (!isPlainRecord(entry)) return [];
    const x = integer(entry.x, 0); const y = integer(entry.y, 0); const color = integer(entry.c, 0);
    return [noteRecord(sourceIndex, number(entry.b, 0), x, y, color, integer(entry.d, 8), number(entry.a, 0), Object.hasOwn(entry, "a"))];
  });
  const bombNotes = array(map.bombNotes).flatMap((entry) => isPlainRecord(entry) ? [{ start: number(entry.b, 0), x: integer(entry.x, 0), y: integer(entry.y, 0), cell: cellFromXY(integer(entry.x, 0), integer(entry.y, 0)) }] : []);
  const obstacles = obstacleArray(map, "obstacles").flatMap((entry, sourceIndex) => {
    const obstacle = normalizeInlineObstacle(entry, sourceIndex);
    return obstacle ? [obstacle] : [];
  });
  const sliders = array(map.sliders).flatMap((entry) => isPlainRecord(entry) ? [{ start: number(entry.b, 0), end: number(entry.tb ?? entry.b, 0), cell: cellFromXY(integer(entry.x, 0), integer(entry.y, 0)), tailCell: cellFromXY(integer(entry.tx, 0), integer(entry.ty, 0)), hand: handFromColor(integer(entry.c, 0)), direction: integer(entry.d, 8), tailDirection: integer(entry.tc ?? entry.d, 8), headCurveMultiplier: number(entry.mu, 1), tailCurveMultiplier: number(entry.tmu, 1), midAnchorMode: integer(entry.m, 0) }] : []);
  const burstSliders = array(map.burstSliders).flatMap((entry) => {
    if (!isPlainRecord(entry)) return [];
    const result = { start: number(entry.b, 0), end: number(entry.tb ?? entry.b, 0), cell: cellFromXY(integer(entry.x, 0), integer(entry.y, 0)), tailCell: cellFromXY(integer(entry.tx, 0), integer(entry.ty, 0)), hand: handFromColor(integer(entry.c, 0)), direction: integer(entry.d, 8), sliceCount: Math.max(integer(entry.sc, 1), 1) };
    if (Object.hasOwn(entry, "s")) Object.assign(result, { spacingBias: number(entry.s, 0) });
    return [result];
  });
  return { colorNotes, bombNotes, obstacles, sliders, burstSliders };
}

/** @param {Record<string, unknown>} map */
function normalizeV4(map) {
  if (["njsEvents", "njsEventData", "_njsEvents"].some((key) => Object.hasOwn(map, key) && Array.isArray(map[key]) && map[key].length > 0)) throw new AuthoringParseError("relative_njs_events_unsupported", "Beat Saber v4.1 relative NJS events are unsupported");
  const noteData = records(map.colorNotesData);
  const colorNotes = array(map.colorNotes).flatMap((entry, sourceIndex) => {
    if (!isPlainRecord(entry)) return [];
    const metadata = metadataAt(noteData, integer(entry.i, -1));
    const x = intField(entry, metadata, "x", 0); const y = intField(entry, metadata, "y", 0); const color = intField(entry, metadata, "c", 0);
    return [noteRecord(sourceIndex, number(entry.b, 0), x, y, color, intField(entry, metadata, "d", 8), floatField(entry, metadata, "a", 0), Object.hasOwn(entry, "a") || Object.hasOwn(metadata, "a"))];
  });
  const bombData = records(map.bombNotesData);
  const bombNotes = array(map.bombNotes).flatMap((entry) => {
    if (!isPlainRecord(entry)) return [];
    const metadata = metadataAt(bombData, integer(entry.i, -1)); const x = intField(entry, metadata, "x", 0); const y = intField(entry, metadata, "y", 0);
    return [{ start: number(entry.b, 0), x, y, cell: cellFromXY(x, y) }];
  });
  const obstacleData = array(map.obstaclesData);
  const obstacles = obstacleArray(map, "obstacles").flatMap((entry, sourceIndex) => {
    const obstacle = normalizeIndexedObstacle(entry, obstacleData, sourceIndex);
    return obstacle ? [obstacle] : [];
  });
  const arcData = records(map.arcsData);
  const sliders = array(map.arcs).flatMap((entry) => {
    if (!isPlainRecord(entry)) return [];
    const head = metadataAt(noteData, integer(entry.hi, -1)); const tail = metadataAt(noteData, integer(entry.ti, -1)); const metadata = metadataAt(arcData, integer(entry.ai, -1));
    return [{ start: number(entry.hb, 0), end: number(entry.tb ?? entry.hb, 0), cell: cellFromXY(intField(head, {}, "x", 0), intField(head, {}, "y", 0)), tailCell: cellFromXY(intField(tail, {}, "x", 0), intField(tail, {}, "y", 0)), hand: handFromColor(intField(head, {}, "c", 0)), direction: intField(head, {}, "d", 8), tailDirection: intField(tail, {}, "d", 8), headCurveMultiplier: floatField(metadata, {}, "m", 1), tailCurveMultiplier: floatField(metadata, {}, "tm", 1), midAnchorMode: intField(metadata, {}, "a", 0) }];
  });
  const chainData = records(map.chainsData);
  const burstSliders = array(map.chains).flatMap((entry) => {
    if (!isPlainRecord(entry)) return [];
    const head = metadataAt(noteData, integer(entry.i, -1)); const metadata = metadataAt(chainData, integer(entry.ci, -1));
    const result = { start: number(entry.hb, 0), end: number(entry.tb ?? entry.hb, 0), cell: cellFromXY(intField(head, {}, "x", 0), intField(head, {}, "y", 0)), tailCell: cellFromXY(intField(metadata, {}, "tx", 0), intField(metadata, {}, "ty", 0)), hand: handFromColor(intField(head, {}, "c", 0)), direction: intField(head, {}, "d", 8), sliceCount: Math.max(intField(metadata, {}, "c", 1), 1) };
    if (Object.hasOwn(metadata, "s")) Object.assign(result, { spacingBias: number(metadata.s, 0) });
    return [result];
  });
  return { colorNotes, bombNotes, obstacles, sliders, burstSliders };
}

/** @param {unknown} value @param {number} sourceIndex */
function normalizeV2Obstacle(value, sourceIndex, original = false) {
  if (!isPlainRecord(value)) throw new AuthoringParseError("obstacle_shape_invalid", "v2 obstacle must be a plain record");
  const type = requiredInteger(value, ["_type", "type"], "obstacle_type_unsupported");
  // Types other than 0/1 are Mapping Extensions precision walls (e.g. BeatSaver 6b55: types 1000+):
  // decorative, not drawn by vanilla Beat Saber. Skip them instead of rejecting the map.
  if (type !== 0 && type !== 1) return null;
  // Original v2 widths are already columns; only workout charts narrow them.
  const rawWidth = requiredInteger(value, ["_width", "w"], "obstacle_geometry_invalid");
  const width = original ? rawWidth : rawWidth === 2 ? 1 : rawWidth === 4 ? 2 : rawWidth;
  const start = requiredFinite(value, ["_time", "b"], "obstacle_time_invalid");
  const duration = requiredFinite(value, ["_duration", "d"], "obstacle_duration_invalid");
  const x = requiredInteger(value, ["_lineIndex", "x"], "obstacle_geometry_invalid");
  // Negative/zero v2 START intervals are legacy non-playable markers, but all
  // required fields and extents must still be valid before they can be ignored.
  if (start < 0) throw new AuthoringParseError("obstacle_time_invalid", "Obstacle start must be non-negative");
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(width) || !Number.isSafeInteger(x + width)) throw new AuthoringParseError("obstacle_geometry_invalid", "Obstacle geometry must have a safe integer width and extent");
  // Zero/negative v2 widths (Mapping Extensions-style markers, e.g. BeatSaver 943e) have no area in
  // Beat Saber and are not drawn there: skip them like non-positive durations.
  if (width <= 0 || duration <= 0) return null;
  return obstacleRecord(start, duration, x, type === 1 ? 2 : 0, width, type === 1 ? 3 : 5, sourceIndex, type === 1 ? "v2_type_1" : "v2_type_0");
}

/** @param {unknown} value @param {number} sourceIndex */
function normalizeInlineObstacle(value, sourceIndex) {
  if (!isPlainRecord(value)) throw new AuthoringParseError("obstacle_shape_invalid", "v3 obstacle must be a plain record");
  rejectObstacleRotation(value);
  // V3 permits omitted rectangle x/y at the zero origin; present malformed values reject.
  return obstacleRecord(
    requiredFinite(value, ["b"], "obstacle_time_invalid"),
    requiredFinite(value, ["d"], "obstacle_duration_invalid"),
    optionalDefaultInteger(value, ["x"], 0, "obstacle_geometry_invalid"),
    optionalDefaultInteger(value, ["y"], 0, "obstacle_geometry_invalid"),
    requiredInteger(value, ["w"], "obstacle_geometry_invalid"),
    requiredInteger(value, ["h"], "obstacle_geometry_invalid"),
    sourceIndex,
    "v3_rect"
  );
}

/** @param {unknown} value @param {unknown[]} obstacleData @param {number} sourceIndex */
function normalizeIndexedObstacle(value, obstacleData, sourceIndex) {
  if (!isPlainRecord(value)) throw new AuthoringParseError("obstacle_shape_invalid", "v4 obstacle must be a plain record");
  // Beat Saber v4 spec: the entry-level metadata index `i` and the metadata x/y
  // fields are OPTIONAL WITH DEFAULT 0. Absent values default to 0; present but
  // invalid values still reject through the strict helpers below.
  const index = optionalDefaultInteger(value, ["i"], 0, "obstacle_index_invalid");
  if (index < 0 || index >= obstacleData.length || !isPlainRecord(obstacleData[index])) throw new AuthoringParseError("obstacle_index_invalid", "v4 obstacle metadata index is missing or out of range");
  for (const field of ["d", "x", "y", "w", "h"]) if (Object.hasOwn(value, field)) throw new AuthoringParseError("obstacle_geometry_conflict", "v4 obstacle geometry must come only from obstaclesData");
  const metadata = /** @type {Record<string, unknown>} */ (obstacleData[index]);
  rejectObstacleRotation(value);
  rejectObstacleRotation(metadata);
  return obstacleRecord(
    requiredFinite(value, ["b"], "obstacle_time_invalid"),
    requiredFinite(metadata, ["d"], "obstacle_duration_invalid"),
    optionalDefaultInteger(metadata, ["x"], 0, "obstacle_geometry_invalid"),
    optionalDefaultInteger(metadata, ["y"], 0, "obstacle_geometry_invalid"),
    requiredInteger(metadata, ["w"], "obstacle_geometry_invalid"),
    requiredInteger(metadata, ["h"], "obstacle_geometry_invalid"),
    sourceIndex,
    "v4_rect"
  );
}

/** @param {Record<string, unknown>} value */
function rejectObstacleRotation(value) {
  if (Object.hasOwn(value, "r") && value.r !== 0) throw new AuthoringParseError("obstacle_rotation_unsupported", "Rotated Flow obstacle geometry is unsupported");
}

/** @param {number} start @param {number} duration @param {number} x @param {number} y @param {number} width @param {number} height @param {number} sourceIndex @param {"v2_type_0"|"v2_type_1"|"v3_rect"|"v4_rect"} kind */
function obstacleRecord(start, duration, x, y, width, height, sourceIndex, kind) {
  if (start < 0) throw new AuthoringParseError("obstacle_time_invalid", "Obstacle start must be non-negative");
  if (!(duration > 0) || !Number.isFinite(start + duration)) throw new AuthoringParseError("obstacle_duration_invalid", "Obstacle duration must be finite and positive");
  if (!Number.isSafeInteger(x + width) || !Number.isSafeInteger(y + height)) throw new AuthoringParseError("obstacle_geometry_invalid", "Obstacle extent must be a safe integer");
  const coordinateSpace = kind.startsWith("v2_") ? "beatsaber_v2_legacy_obstacle" : kind === "v3_rect" ? "beatsaber_v3_obstacle_rect" : "beatsaber_v4_obstacle_rect";
  const sourceGeometry = { schema: "aerobeat/obstacle_source_geometry", version: 1, coordinateSpace, kind, x, y, width, height };
  // Intersect the source rectangle with Beat Saber's 4×5 lane/layer extent.
  // Off-lane decorative walls are legal map data, but have no collision footprint here.
  const clippedX = Math.max(0, x); const clippedY = Math.max(0, y);
  const clippedRight = Math.min(4, x + width); const clippedTop = Math.min(5, y + height);
  if (clippedRight <= clippedX || clippedTop <= clippedY) return null;
  let gameplayY; let gameplayHeight;
  if (kind === "v2_type_0") {
    // Legacy type conversion is fixture-defined, not inferred from its intermediate Y/H rectangle.
    gameplayY = 0; gameplayHeight = 3;
  } else {
    // V3 and V4 rectangles intersect the playable source layers 0..2 before top-left mapping.
    const sourceTopExclusive = Math.min(clippedTop, 3);
    gameplayY = 3 - sourceTopExclusive;
    gameplayHeight = sourceTopExclusive - clippedY;
  }
  if (gameplayHeight < 1) return null;
  const gameplayGeometry = { schema: "aerobeat/obstacle_gameplay_geometry", version: 1, coordinateSpace: "aerobeat_top_left_grid", x: clippedX, y: gameplayY, width: clippedRight - clippedX, height: gameplayHeight };
  return { start, duration, sourceGeometry, gameplayGeometry, sourceIndex };
}

/** @param {Record<string, unknown>} value @param {string[]} keys @param {string} code */
function requiredFinite(value, keys, code) {
  for (const key of keys) if (Object.hasOwn(value, key)) {
    const candidate = value[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) return candidate;
    break;
  }
  throw new AuthoringParseError(code, `Required finite obstacle field ${keys[0]} is invalid`);
}

/** @param {Record<string, unknown>} value @param {string[]} keys @param {string} code */
function requiredInteger(value, keys, code) {
  const candidate = requiredFinite(value, keys, code);
  if (!Number.isInteger(candidate)) throw new AuthoringParseError(code, `Required integer obstacle field ${keys[0]} is invalid`);
  return candidate;
}

/** @param {Record<string, unknown>} value @param {string[]} keys @param {number} defaultValue @param {string} code */
function optionalDefaultInteger(value, keys, defaultValue, code) {
  for (const key of keys) if (Object.hasOwn(value, key)) {
    const candidate = value[key];
    // Spec: an OPTIONAL field that is ABSENT defaults to `defaultValue`, but a
    // PRESENT-but-invalid value (non-finite number, non-integer, wrong type)
    // must reject through the same strict path as requiredInteger so v4 charts
    // cannot silently coerce malformed indices into out-of-bounds metadata lookups.
    if (typeof candidate !== "number" || !Number.isFinite(candidate) || !Number.isInteger(candidate)) throw new AuthoringParseError(code, `Required integer obstacle field ${keys[0]} is invalid`);
    return candidate;
  }
  return defaultValue;
}

/** @param {number} sourceIndex @param {number} start @param {number} x @param {number} y @param {number} color @param {number} direction @param {number} angleOffset @param {boolean} hasAngleOffset */
function noteRecord(sourceIndex, start, x, y, color, direction, angleOffset, hasAngleOffset) { return { sourceIndex, start, x, y, cell: cellFromXY(x, y), color, hand: handFromColor(color), direction, angleOffset, hasAngleOffset }; }
/** @param {number} x @param {number} y */
function cellFromXY(x, y) { return clampInt(y, 0, 2) * 4 + clampInt(x, 0, 3); }
/** @param {number} color */
function handFromColor(color) { return color === 0 ? "left" : "right"; }
/** @param {Record<string, unknown>} map @param {string} field @param {string} [fallbackField] @returns {unknown[]} */
function obstacleArray(map, field, fallbackField) {
  const selectedField = Object.hasOwn(map, field) ? field : fallbackField && Object.hasOwn(map, fallbackField) ? fallbackField : "";
  if (!selectedField) return [];
  const value = map[selectedField];
  if (!Array.isArray(value)) throw new AuthoringParseError("obstacle_container_invalid", `${selectedField} must be an array when present`);
  return value;
}
/** @param {unknown} value */
function array(value) { return Array.isArray(value) ? value : []; }
/** @param {unknown} value */
function records(value) { return array(value).filter(isPlainRecord); }
/** @param {Record<string, unknown>[]} recordsValue @param {number} index */
function metadataAt(recordsValue, index) { return index < 0 || index >= recordsValue.length ? {} : recordsValue[index]; }
/** @param {Record<string, unknown>} primary @param {Record<string, unknown>} fallback @param {string} key @param {number} defaultValue */
function intField(primary, fallback, key, defaultValue) { return integer(Object.hasOwn(primary, key) ? primary[key] : fallback[key], defaultValue); }
/** @param {Record<string, unknown>} primary @param {Record<string, unknown>} fallback @param {string} key @param {number} defaultValue */
function floatField(primary, fallback, key, defaultValue) { return number(Object.hasOwn(primary, key) ? primary[key] : fallback[key], defaultValue); }
/** @param {unknown} value @param {number} fallback */
function number(value, fallback) { return typeof value === "number" && Number.isFinite(value) ? value : fallback; }
/** @param {unknown} value @param {number} fallback */
function integer(value, fallback) { return typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : fallback; }
/** @param {number} value @param {number} minimum @param {number} maximum */
function clampInt(value, minimum, maximum) { return Math.max(minimum, Math.min(maximum, Math.trunc(value))); }
/** @param {Record<string, readonly Readonly<Record<string, unknown>>[]>} summary */
function freezeSummary(summary) { for (const values of Object.values(summary)) { for (const value of values) Object.freeze(value); Object.freeze(values); } return Object.freeze(summary); }
/** @param {unknown} cause */
function diagnostic(cause) { return cause instanceof Error && cause.message ? `: ${cause.message}` : ""; }

export class AuthoringParseError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) { super(message); this.name = "AuthoringParseError"; this.code = code; }
}
