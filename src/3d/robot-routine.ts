export type RobotState = 'sleep' | 'stretch' | 'read' | 'walk' | 'nap' | 'rest';

export interface RobotOverride {
  state?: RobotState;
  hour?: number;
}

export interface RobotRoutineResult {
  state: RobotState;
  hour: number;
  walkProgress: number;
  zzzIntensity: number;
}

export interface WalkPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  stridePhase: number;
}

export const ROBOT_SEAT_X = 35;
export const ROBOT_SEAT_Z = 12;
export const ROBOT_SEAT_YAW = 1.2;

export const TREE_TRUNK_X = 20;
export const TREE_TRUNK_Z = 0;

export const BOOK_GROUND_X = 2;
export const BOOK_GROUND_Z = 18;

export const SLEEP_POS_X = 50;
export const SLEEP_POS_Z = 26;
export const SLEEP_YAW = 0.35;

export const HILL_RADIUS = 300;
export const HILL_CENTER_Y = -293;

export const WALK_CYCLE_SEC = 120;
export const EVENING_CYCLE_SEC = 75;
export const WALK_DURATION_SEC = 28;

const REPRESENTATIVE_STATE_HOURS: Record<RobotState, number> = {
  sleep: 23.5,
  stretch: 5.8,
  nap: 13.0,
  read: 10.0,
  walk: 10.0,
  rest: 20.5,
};

const VALID_STATES: ReadonlySet<RobotState> = new Set([
  'sleep',
  'stretch',
  'read',
  'walk',
  'nap',
  'rest',
]);

/** Height of the Planet TOI-700 d spherical farmland surface at (x, z). */
export function getPlanetSurfaceY(x: number, z: number): number {
  return Math.sqrt(Math.max(0, HILL_RADIUS * HILL_RADIUS - x * x - z * z)) + HILL_CENTER_Y;
}

/** Parse ?robot-state=... and ?robot-time=HH:MM URL query overrides for testing/preview. */
export function parseRobotOverride(search: string): RobotOverride {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawState = params.get('robot-state')?.trim() as RobotState | undefined;
  const rawTime = params.get('robot-time')?.trim();

  const result: RobotOverride = {};
  if (rawState && VALID_STATES.has(rawState)) {
    result.state = rawState;
  }

  if (rawTime) {
    const match = /^(\d{1,2}):(\d{2})$/.exec(rawTime);
    if (match) {
      const hh = Number(match[1]);
      const mm = Number(match[2]);
      if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
        result.hour = hh + mm / 60;
      }
    }
  }

  return result;
}

/**
 * Return the effective local fractional hour (0..24) used for both circadian
 * routine scheduling and 3D sky lighting when preview overrides are active.
 */
export function getEffectiveHour(date: Date, override?: RobotOverride): number {
  if (typeof override?.hour === 'number' && Number.isFinite(override.hour)) {
    return ((override.hour % 24) + 24) % 24;
  }
  if (override?.state) {
    return REPRESENTATIVE_STATE_HOURS[override.state];
  }
  return (
    date.getHours() +
    date.getMinutes() / 60 +
    date.getSeconds() / 3600 +
    date.getMilliseconds() / 3600000
  );
}

/**
 * Determine the robot's circadian state for a given local Date:
 * - 22:00–05:15: sleep (strictly nighttime, full Zzz)
 * - 05:15–06:45: stretch (early morning dawn/sunrise wake-up)
 * - 12:30–13:30: nap (gentle midday Zzz)
 * - 19:00–22:00: evening rest & stargazing under the tree, strolling every 75s (no reading)
 * - 06:45–12:30 & 13:30–19:00: read under tree, strolling for 28s every 120s
 */
export function getRobotRoutineState(
  date: Date,
  override?: RobotOverride,
): RobotRoutineResult {
  const hour = getEffectiveHour(date, override);

  if (override?.state) {
    const state = override.state;
    const walkProgress =
      state === 'walk'
        ? (((date.getSeconds() + date.getMilliseconds() / 1000) % WALK_DURATION_SEC) +
            WALK_DURATION_SEC) %
          WALK_DURATION_SEC /
          WALK_DURATION_SEC
        : 0;
    const zzzIntensity = state === 'sleep' ? 1 : state === 'nap' ? 0.45 : 0;
    return { state, hour, walkProgress, zzzIntensity };
  }

  if (hour >= 22.0 || hour < 5.25) {
    return { state: 'sleep', hour, walkProgress: 0, zzzIntensity: 1 };
  }

  if (hour >= 5.25 && hour < 6.75) {
    return { state: 'stretch', hour, walkProgress: 0, zzzIntensity: 0 };
  }

  if (hour >= 12.5 && hour < 13.5) {
    return { state: 'nap', hour, walkProgress: 0, zzzIntensity: 0.45 };
  }

  const secOfDay = Math.round(hour * 36e5) / 1e3;
  const cycleSec = hour >= 19.0 ? EVENING_CYCLE_SEC : WALK_CYCLE_SEC;
  const cyclePos = ((secOfDay % cycleSec) + cycleSec) % cycleSec;
  const walkStart = cycleSec - WALK_DURATION_SEC;

  if (cyclePos >= walkStart) {
    return {
      state: 'walk',
      hour,
      walkProgress: (cyclePos - walkStart) / WALK_DURATION_SEC,
      zzzIntensity: 0,
    };
  }

  return { state: hour >= 19.0 ? 'rest' : 'read', hour, walkProgress: 0, zzzIntensity: 0 };
}

/**
 * Closed circular stroll in front of the tree centered at (38, 34),
 * starting and ending cleanly at the seat (35, 12) while clearing the trunk at (20, 0).
 */
export function getWalkPose(walkProgress: number): WalkPose {
  const p = Math.min(Math.max(walkProgress, 0), 1);
  const u = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;

  const cx = 38;
  const cz = 34;
  const dx0 = ROBOT_SEAT_X - cx;
  const dz0 = ROBOT_SEAT_Z - cz;
  const radius = Math.hypot(dx0, dz0);
  const startAngle = Math.atan2(dz0, dx0);
  const theta = startAngle + u * Math.PI * 2;

  const x = cx + Math.cos(theta) * radius;
  const z = cz + Math.sin(theta) * radius;

  const tx = -Math.sin(theta);
  const tz = Math.cos(theta);
  const yaw = Math.atan2(tx, tz);

  const stridePhase = p * Math.PI * 22;
  const y = getPlanetSurfaceY(x, z) + 21 + Math.abs(Math.sin(stridePhase)) * 1.4;

  return { x, y, z, yaw, stridePhase };
}
