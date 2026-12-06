import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOK_GROUND_X,
  BOOK_GROUND_Z,
  getEffectiveHour,
  getPlanetSurfaceY,
  getRobotRoutineState,
  getWalkPose,
  parseRobotOverride,
  ROBOT_SEAT_X,
  ROBOT_SEAT_Z,
  SLEEP_POS_X,
  SLEEP_POS_Z,
  SLEEP_YAW,
  TREE_TRUNK_X,
  TREE_TRUNK_Z,
  WALK_CYCLE_SEC,
  WALK_DURATION_SEC,
} from '../src/3d/robot-routine.ts';

function makeLocalDate(hh, mm, ss = 0) {
  return new Date(2026, 11, 6, hh, mm, ss, 0);
}

test('covers all circadian states across strict night/dawn/day/evening boundaries', () => {
  assert.equal(getRobotRoutineState(makeLocalDate(0, 0)).state, 'sleep');
  assert.equal(getRobotRoutineState(makeLocalDate(5, 14, 59)).state, 'sleep');
  assert.equal(getRobotRoutineState(makeLocalDate(5, 15, 0)).state, 'stretch');
  assert.equal(getRobotRoutineState(makeLocalDate(6, 44, 59)).state, 'stretch');
  assert.equal(getRobotRoutineState(makeLocalDate(6, 45, 0)).state, 'read');
  assert.equal(getRobotRoutineState(makeLocalDate(12, 29, 0)).state, 'read');
  assert.equal(getRobotRoutineState(makeLocalDate(12, 30, 0)).state, 'nap');
  assert.equal(getRobotRoutineState(makeLocalDate(13, 29, 59)).state, 'nap');
  assert.equal(getRobotRoutineState(makeLocalDate(13, 30, 0)).state, 'read');
  assert.equal(getRobotRoutineState(makeLocalDate(18, 59, 0)).state, 'read');
  assert.equal(getRobotRoutineState(makeLocalDate(19, 0, 0)).state, 'rest');
  assert.equal(getRobotRoutineState(makeLocalDate(21, 59, 0)).state, 'rest');
  assert.equal(getRobotRoutineState(makeLocalDate(22, 0, 0)).state, 'sleep');
  assert.equal(getRobotRoutineState(makeLocalDate(23, 59, 59)).state, 'sleep');
});

test('daytime periodically transitions from reading to walking', () => {
  const readWindowSec = WALK_CYCLE_SEC - WALK_DURATION_SEC;

  // At 09:00:00 -> cyclePos = 0 -> reading
  const start = getRobotRoutineState(makeLocalDate(9, 0, 0));
  assert.equal(start.state, 'read');
  assert.equal(start.zzzIntensity, 0);

  // Just before walk window
  const beforeWalk = getRobotRoutineState(makeLocalDate(9, 1, readWindowSec - 61));
  assert.equal(beforeWalk.state, 'read');

  // Inside walk window (92s..119s in cycle -> 09:01:32..09:01:59)
  const midWalk = getRobotRoutineState(makeLocalDate(9, 1, 46));
  assert.equal(midWalk.state, 'walk');
  assert.ok(midWalk.walkProgress > 0.45 && midWalk.walkProgress < 0.55);

  // Zzz intensity matches sleep (1) vs nap (0.45) vs awake (0)
  assert.equal(getRobotRoutineState(makeLocalDate(23, 0)).zzzIntensity, 1);
  assert.equal(getRobotRoutineState(makeLocalDate(13, 0)).zzzIntensity, 0.45);
  assert.equal(getRobotRoutineState(makeLocalDate(6, 0)).zzzIntensity, 0);
});

test('parseRobotOverride parses valid state/time and getEffectiveHour syncs sky lighting', () => {
  assert.deepEqual(parseRobotOverride('?robot-state=stretch'), { state: 'stretch' });
  assert.deepEqual(parseRobotOverride('?robot-time=05:30'), { hour: 5.5 });
  assert.deepEqual(parseRobotOverride('?robot-state=nap&robot-time=12:45'), {
    state: 'nap',
    hour: 12.75,
  });
  assert.deepEqual(parseRobotOverride('?robot-state=fly&robot-time=25:99'), {});
  assert.deepEqual(parseRobotOverride(''), {});

  // ?robot-state=sleep maps to real nighttime hour (dark sky) even during daytime clock
  assert.equal(getEffectiveHour(makeLocalDate(10, 56), { state: 'sleep' }), 23.5);
  assert.equal(getEffectiveHour(makeLocalDate(10, 56), { state: 'stretch' }), 5.8);
  assert.equal(getEffectiveHour(makeLocalDate(10, 56), { hour: 21.5 }), 21.5);
});

test('walk path, ground book spot, and sleep pose clear trunk and each other', () => {
  const start = getWalkPose(0);
  const end = getWalkPose(1);

  assert.ok(Math.abs(start.x - ROBOT_SEAT_X) < 1e-6);
  assert.ok(Math.abs(start.z - ROBOT_SEAT_Z) < 1e-6);
  assert.ok(Math.abs(end.x - ROBOT_SEAT_X) < 1e-6);
  assert.ok(Math.abs(end.z - ROBOT_SEAT_Z) < 1e-6);

  // Ground book clears trunk and sleep pose
  const bookToTrunk = Math.hypot(BOOK_GROUND_X - TREE_TRUNK_X, BOOK_GROUND_Z - TREE_TRUNK_Z);
  assert.ok(bookToTrunk > 20, `ground book too close to trunk: ${bookToTrunk}`);
  const bookToSleep = Math.hypot(BOOK_GROUND_X - SLEEP_POS_X, BOOK_GROUND_Z - SLEEP_POS_Z);
  assert.ok(bookToSleep > 30, `ground book too close to sleep pose: ${bookToSleep}`);

  // Sleep head (20 units behind hip along -localZ) clears tree trunk
  const sleepHeadX = SLEEP_POS_X - Math.sin(SLEEP_YAW) * 20;
  const sleepHeadZ = SLEEP_POS_Z - Math.cos(SLEEP_YAW) * 20;
  const sleepHeadToTrunk = Math.hypot(sleepHeadX - TREE_TRUNK_X, sleepHeadZ - TREE_TRUNK_Z);
  assert.ok(sleepHeadToTrunk > 20, `sleep head clips tree trunk: ${sleepHeadToTrunk}`);

  for (let i = 0; i <= 100; i++) {
    const pose = getWalkPose(i / 100);
    const groundY = getPlanetSurfaceY(pose.x, pose.z);
    assert.ok(
      pose.y >= groundY + 20.9 && pose.y <= groundY + 22.5,
      `expected robot height near planet surface, got y=${pose.y}, ground=${groundY}`,
    );

    const trunkDist = Math.hypot(pose.x - TREE_TRUNK_X, pose.z - TREE_TRUNK_Z);
    assert.ok(trunkDist > 14, `expected clearance > 14 from tree trunk, got ${trunkDist}`);

    const bookDist = Math.hypot(pose.x - BOOK_GROUND_X, pose.z - BOOK_GROUND_Z);
    assert.ok(bookDist > 11, `walk path clips ground book: ${bookDist}`);
  }
});

test('integer-minute hours across daytime read and evening rest/walk boundaries are deterministic', () => {
  const sampleDate = makeLocalDate(10, 0, 0);
  const daytimeRanges = [
    [6 * 60 + 45, 12 * 60 + 29],
    [13 * 60 + 30, 18 * 60 + 59],
  ];
  for (const [startMin, endMin] of daytimeRanges) {
    for (let m = startMin; m <= endMin; m++) {
      const res = getRobotRoutineState(sampleDate, { hour: m / 60 });
      assert.equal(
        res.state,
        'read',
        `expected 'read' at minute ${m} (${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}), got ${res.state}`,
      );
    }
  }

  let sawRest = false;
  let sawWalk = false;
  for (let m = 19 * 60; m < 22 * 60; m++) {
    const res = getRobotRoutineState(sampleDate, { hour: m / 60 });
    assert.ok(
      res.state === 'rest' || res.state === 'walk',
      `expected 'rest' or 'walk' (never reading) after dark at minute ${m}, got ${res.state}`,
    );
    if (res.state === 'rest') sawRest = true;
    if (res.state === 'walk') sawWalk = true;
  }
  assert.ok(sawRest && sawWalk, 'evening schedule should alternate between rest and walk');
});
