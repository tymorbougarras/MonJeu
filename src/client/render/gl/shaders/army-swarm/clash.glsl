// Where armies fight (ArmyPlaces.clashes), by cell: the way over the line
// (rg), how hard (b) and whom it goes well for (a).
uniform sampler2D uClashes;

struct Fight {
  vec2 toward; // over the line, from the soldier's own side
  float heat;
  float edge;  // -1..1: how well it goes for the soldier's side
};
