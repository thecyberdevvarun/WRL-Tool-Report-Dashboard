// Production line shift & break schedule helpers (Production › Line Shift &
// Breaks). Each entry is a clock window on one line:
//   { stage, lineName, entryType: "Shift" | "Break", name, startTime, endTime, status }
// An endTime <= startTime means the window crosses midnight.

export const PRODUCTION_LINES = ["Freezer", "Chocolate", "Visi Cooler", "SUS"];

// Stages of the Line Hourly Report (keys match its tabs) and the lines that
// run in each. Foaming only covers the Freezer stations.
export const SCHEDULE_STAGES = [
  { value: "final_line", label: "Final", lines: PRODUCTION_LINES },
  { value: "final_loading", label: "Loading", lines: PRODUCTION_LINES },
  { value: "post_Foaming", label: "Post Foaming", lines: PRODUCTION_LINES },
  { value: "Foaming", label: "Foaming", lines: ["Freezer"] },
];

export const hhmmToMins = (hhmm) => {
  if (!hhmm) return null;
  const [h, m] = String(hhmm).split(":").map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
};

const inWindow = (m, s, e) => (s < e ? m >= s && m < e : m >= s || m < e);

const toWindows = (entries, type) =>
  entries
    .filter((e) => e.entryType === type && e.status !== false && e.status !== 0)
    .map((e) => [hhmmToMins(e.startTime), hhmmToMins(e.endTime)])
    .filter(([s, e]) => s !== null && e !== null && s !== e);

// Longest range we walk minute-by-minute; anything longer is clamped.
const MAX_MINUTES = 93 * 1440;

/**
 * Minutes of production time available between two instants for one line:
 * minutes inside any of the line's Shifts (or every minute, if the line has
 * no shifts configured) that are not inside any of its Breaks.
 */
export const availableMinutes = (startMs, endMs, lineEntries = []) => {
  if (!(endMs > startMs)) return 0;
  const shifts = toWindows(lineEntries, "Shift");
  const breaks = toWindows(lineEntries, "Break");

  const total = Math.min(Math.floor((endMs - startMs) / 60_000), MAX_MINUTES);
  const d = new Date(startMs);
  let mod = d.getHours() * 60 + d.getMinutes();
  let count = 0;
  for (let i = 0; i < total; i++) {
    const working = !shifts.length || shifts.some(([s, e]) => inWindow(mod, s, e));
    if (working && !breaks.some(([s, e]) => inWindow(mod, s, e))) count++;
    mod = mod === 1439 ? 0 : mod + 1;
  }
  return count;
};

/** Available production minutes in one full 24-hour day for a line. */
export const minutesPerDay = (lineEntries = []) => {
  const day = new Date(2000, 0, 1).getTime();
  return availableMinutes(day, day + 1440 * 60_000, lineEntries);
};

/** Window length in minutes, handling midnight crossover. */
export const windowMins = (startTime, endTime) => {
  const s = hhmmToMins(startTime);
  const e = hhmmToMins(endTime);
  if (s === null || e === null) return 0;
  return e > s ? e - s : e + 1440 - s;
};
