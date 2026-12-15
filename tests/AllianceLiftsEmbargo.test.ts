import { PlayerType } from "@sovnation/engine-api/game/GameTypes";
import { AllianceRequestExecution } from "@sovnation/engine/execution/alliance/AllianceRequestExecution";
import { AttackExecution } from "@sovnation/engine/execution/AttackExecution";
import { EmbargoExecution } from "@sovnation/engine/execution/EmbargoExecution";
import { RetreatExecution } from "@sovnation/engine/execution/RetreatExecution";
import { Game, Player } from "@sovnation/engine/game/Game";
import { playerInfo, setup } from "./util/Setup";

// An attack puts a temporary embargo on the attacker; forming an alliance
// lifts it, however the alliance was accepted.

let game: Game;
let human: Player;
let other: Player;
let nation: Player;

function conquerRows(player: Player, y0: number) {
  for (let y = y0; y < y0 + 5; y++)
    for (let x = 0; x < game.width(); x++) player.conquer(game.ref(x, y));
}

// Starts an attack (which embargoes the attacker) and retreats it at once.
function skirmish(attacker: Player, defender: Player) {
  game.addExecution(new AttackExecution(5, attacker, defender.id()));
  game.executeNextTick();
  for (const attack of attacker.outgoingAttacks())
    game.addExecution(new RetreatExecution(attacker, attack.id()));
  for (let i = 0; i < 30; i++) game.executeNextTick();
  expect(attacker.outgoingAttacks()).toHaveLength(0);
  expect(attacker.canTrade(defender)).toBe(false);
}

function request(requestor: Player, recipient: Player) {
  game.addExecution(new AllianceRequestExecution(requestor, recipient.id()));
  game.executeNextTick();
}

// Accepts the pending request from requestor, as clicking "accept" does.
function accepts(recipient: Player, requestor: Player) {
  const req = recipient
    .incomingAllianceRequests()
    .find((r) => r.requestor() === requestor);
  expect(req).toBeDefined();
  req!.accept();
}

describe("Alliance lifts attack embargoes", () => {
  beforeEach(async () => {
    game = await setup("plains", {}, [
      playerInfo("human", PlayerType.Human),
      playerInfo("other", PlayerType.Human),
      // SovNation: alliances are between people only
      playerInfo("nation", PlayerType.Human),
    ]);
    human = game.player("human");
    other = game.player("other");
    nation = game.player("nation");
    // Stacked bands: human borders other and nation.
    conquerRows(other, 0);
    conquerRows(human, 5);
    conquerRows(nation, 10);
    for (const p of [human, other, nation]) p.addTroops(100_000);
    while (game.inSpawnPhase()) game.executeNextTick();
  });

  test("human ally accepting by counter-request", () => {
    skirmish(human, other);
    request(human, other);
    request(other, human);

    expect(human.isAlliedWith(other)).toBe(true);
    expect(human.canTrade(other)).toBe(true);
  });

  test("accepting a request after the requester attacked", () => {
    skirmish(human, nation);
    expect(nation.hasEmbargoAgainst(human)).toBe(true);

    request(human, nation);
    accepts(nation, human);

    expect(human.isAlliedWith(nation)).toBe(true);
    expect(nation.hasEmbargoAgainst(human)).toBe(false);
    expect(human.canTrade(nation)).toBe(true);
  });

  test("accepting a request after attacking the requester", () => {
    skirmish(nation, human);
    expect(human.hasEmbargoAgainst(nation)).toBe(true);

    request(human, nation);
    accepts(nation, human);

    expect(human.isAlliedWith(nation)).toBe(true);
    expect(human.hasEmbargoAgainst(nation)).toBe(false);
    expect(human.canTrade(nation)).toBe(true);
  });

  test("a manual embargo survives the alliance", () => {
    game.addExecution(new EmbargoExecution(human, nation.id(), "start"));
    game.executeNextTick();

    request(human, nation);
    accepts(nation, human);

    expect(human.isAlliedWith(nation)).toBe(true);
    expect(human.hasEmbargoAgainst(nation)).toBe(true);
  });
});
