// One simulation tick. Fixed order, fixed timestep, no wall-clock time and
// no unseeded randomness, so the same seed and orders give the same match.

import { runAi } from './ai';
import { applyCommand, moveArmies, recruit, refreshArmy, type Command } from './armies';
import { applyLosses, fight, sumArmies } from './combat';
import { cfg } from './config';
import type { SimState } from './state';
import { checkOutcome, cutOffLosses, updateNodes, updateTerritory } from './world';

export function step(s: SimState, commands: readonly Command[] = []): void {
  for (const c of commands) applyCommand(s, c);
  sumArmies(s);
  runAi(s);
  if (!s.outcome) recruit(s);
  moveArmies(s);
  sumArmies(s);
  fight(s);
  if (s.tick % cfg.territory.updateEveryTicks === 0) updateTerritory(s);
  cutOffLosses(s);
  applyLosses(s);
  for (const a of s.armies) refreshArmy(s, a, 0);
  sumArmies(s);
  updateNodes(s);
  checkOutcome(s);
  s.tick++;
}
