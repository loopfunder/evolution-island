// Attach a truthful note to a synthetic movement control after changing its mechanics.
// Only fixture builders use this helper. It writes no files.
import { makeRun } from '../src/physics.js';

export function withMeasuredNote(genome, spec, course) {
  const run = makeRun(genome, { ...course, ceiling: spec.ceiling ?? course.ceiling }, spec);
  while (!run.failed && run.tick < 30) run.step();
  const [low, high] = run.angles[0];
  return { ...genome, description: 'Through tick 30, hinge 1 swings through ' +
    Math.round((high - low) * 1000) + ' mrad.' };
}
