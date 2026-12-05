// One simulation tick. Fixed order, fixed timestep, no wall-clock time and
// no unseeded randomness, so the same seed and orders give the same match.

import { updateSieges } from './siege';
import { runAi } from './ai';
import { applyCommand, moveArmies, recruit, refreshArmy, type Command } from './armies';
import { applyLosses, fight, sumArmies } from './combat';
import { cfg, setSeasonTerrain } from './config';
import { settleMorale, updateMorale } from './morale';
import { updateWounded } from './wounded';
import { sumWild, updateWild } from './wild';
import { updateStructures } from './structures';
import { updateDepots } from './depots';
import { updateRefugees } from './refugees';
import { updateRulers } from './rulers';
import { updateVeterans } from './veterans';
import { updateRaids } from './raidparty';
import { updateSettlement } from './settle';
import { updateMilitia } from './militia';
import { updateBlight } from './blight';
import { updateCrafts } from './crafts';
import { updateDiplomacy } from './diplomacy';
import { updateChronicle } from './chronicle';
import { updateChampions } from './champions';
import { updateWeatherNews, weather } from './weather';
import type { SimState } from './state';
import { checkOutcome, cutOffLosses, updateClaims, updateLandscape, updateTerritory } from './world';

export function step(s: SimState, commands: readonly Command[] = []): void {
  s.events.length = 0;
  setSeasonTerrain(s.tick, weather(s.tick).rain);
  for (const c of commands) applyCommand(s, c);
  // The totals from the end of the last tick still hold (orders move
  // soldiers between armies, not between tiles).
  if (s.tick === 0 || commands.length) sumArmies(s);
  runAi(s);
  if (!s.outcome) recruit(s);
  moveArmies(s);
  sumArmies(s);
  settleMorale(s);
  fight(s);
  if (s.tick % cfg.territory.updateEveryTicks === 0) {
    updateTerritory(s);
    updateClaims(s);
  }
  cutOffLosses(s);
  updateMorale(s);
  applyLosses(s);
  updateBlight(s);
  updateWounded(s);
  updateRefugees(s);
  updateWild(s);
  sumWild(s);
  for (const a of s.armies) refreshArmy(s, a, 0);
  // Totals are recounted once a tick, after movement; what follows reads
  // them from before this tick's losses (close enough, and half the cost).
  updateStructures(s);
  updateDepots(s);
  updateSieges(s);
  updateSettlement(s);
  updateMilitia(s);
  updateCrafts(s);
  updateLandscape(s);
  checkOutcome(s);
  updateDiplomacy(s);
  updateRulers(s);
  updateVeterans(s);
  updateRaids(s);
  updateChronicle(s);
  updateChampions(s);
  updateWeatherNews(s);
  s.tick++;
}
