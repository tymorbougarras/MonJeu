import fs from "fs";
import { earthAt } from "../../../src/client/render/gl/places/Styles";
import { CITIES, SEAS } from "../../../src/client/story/PlaceList";
import {
  atPlace,
  battleLines,
  battleName,
  Gazetteer,
  ofCity,
  tileAt,
} from "../../../src/client/story/Places";

const W = 4120;
const H = 2060;
const map = fs.readFileSync("resources/maps/world4000/map.bin");
const isLand = (x: number, y: number) => (map[y * W + x] & 0x80) !== 0;
const places = new Gazetteer(W, H);
const lines = (list: string) => list.trim().split("\n");

/** How many tiles to the nearest land (or water), looked for up to `most`. */
function wayTo(land: boolean, px: number, py: number, most: number): number {
  let best = Infinity;
  for (let dy = -most; dy <= most; dy++) {
    for (let dx = -most; dx <= most; dx++) {
      const x = (Math.round(px) + dx + W) % W;
      const y = Math.round(py) + dy;
      if (y < 0 || y >= H || isLand(x, y) !== land) continue;
      best = Math.min(best, Math.hypot(dx, dy));
    }
  }
  return best;
}

describe("the names of places", () => {
  test("the map is the great one", () => {
    expect(map.length).toBe(W * H);
  });

  test("tileAt is earthAt backwards, across the cut too", () => {
    for (const [x, y] of [
      [1953, 486],
      [12, 900],
      [4100, 1400],
    ]) {
      const [lat, lon] = earthAt(x, y, W, H);
      const [bx, by] = tileAt(lat, lon, W, H);
      expect(Math.abs(bx - x) % W).toBeLessThan(0.01);
      expect(by).toBeCloseTo(y, 5);
    }
  });

  test("every line reads, and no city is listed twice", () => {
    for (const line of [...lines(CITIES), ...lines(SEAS)]) {
      expect(line).toMatch(/^-?\d+\.\d -?\d+\.\d \S[^/]*(\/\S[^/]*)?$/);
    }
    const at = lines(CITIES).map((l) => l.split(" ").slice(0, 2).join(" "));
    expect(at.filter((a, i) => at.indexOf(a) !== i)).toEqual([]);
  });

  test("a shore is not named after the city across the strait", () => {
    const near = (lat: number, lon: number) =>
      places.nearest(...tileAt(lat, lon, W, H), false).place.key;
    expect(near(35.2, -3.9)).toBe("Al Hoceima");
    expect(near(35.3, -3.0)).toBe("Nador");
    expect(near(40.1, 18.5)).toBe("Lecce");
    expect(near(36.7, -4.4)).toBe("Málaga");
    expect(near(41.3, 19.8)).toBe("Tirana");
  });

  test("cities stand on land, seas on water", () => {
    const wet = lines(CITIES).filter((l) => {
      const [lat, lon] = l.split(" ").map(Number);
      return wayTo(true, ...tileAt(lat, lon, W, H), 14) === Infinity;
    });
    expect(wet).toEqual([]);
    const dry = lines(SEAS).filter((l) => {
      const [lat, lon] = l.split(" ").map(Number);
      return wayTo(false, ...tileAt(lat, lon, W, H), 3) === Infinity;
    });
    expect(dry).toEqual([]);
  });

  test("land where people fight has a city near", () => {
    let near = 0;
    let all = 0;
    let worst = 0;
    // From the south of Norway down: further north, names are far apart.
    for (let y = 350; y < 1700; y += 12) {
      for (let x = 0; x < W; x += 12) {
        if (!isLand(x, y)) continue;
        const { far } = places.nearest(x, y, false);
        all++;
        if (far <= 60) near++;
        worst = Math.max(worst, far);
      }
    }
    expect(near / all).toBeGreaterThan(0.93);
    expect(worst).toBeLessThan(300);
  });

  test("well-known tiles get their name", () => {
    const at = (lat: number, lon: number, sea = false) =>
      places.nearest(...tileAt(lat, lon, W, H), sea).place.key;
    expect(at(52.3, 21.2)).toBe("Warsaw");
    expect(at(36.8, 10.2)).toBe("Tunis");
    expect(at(56.5, 3.5, true)).toBe("the North Sea");
    // On both sides of the cut.
    expect(at(28.1, 179.5, true)).toBe("Midway");
  });

  test("French little words", () => {
    expect(ofCity("Varsovie")).toBe("de Varsovie");
    expect(ofCity("Odessa")).toBe("d'Odessa");
    expect(ofCity("Ürümqi")).toBe("d'Ürümqi");
    expect(ofCity("Le Caire")).toBe("du Caire");
    expect(ofCity("La Havane")).toBe("de La Havane");
    expect(ofCity("Helsinki")).toBe("d'Helsinki");
    expect(ofCity("Hambourg")).toBe("de Hambourg");
    expect(ofCity("Ouagadougou")).toBe("de Ouagadougou");
    expect(ofCity("Édimbourg")).toBe("d'Édimbourg");
  });

  test("a battle's name in both languages", () => {
    const warsaw = places.find("Warsaw", false)!;
    const north = places.find("the North Sea", true)!;
    const adriatic = places.find("the Adriatic", true)!;
    const odessa = places.find("Odesa", false)!;
    expect(battleName(warsaw, 1, "fr")).toBe("Bataille de Varsovie");
    expect(battleName(warsaw, 2, "fr")).toBe("Deuxième bataille de Varsovie");
    expect(battleName(warsaw, 9, "fr")).toBe("9e bataille de Varsovie");
    expect(battleName(odessa, 1, "fr")).toBe("Bataille d'Odessa");
    expect(battleName(north, 1, "fr")).toBe("Bataille de la mer du Nord");
    expect(battleName(adriatic, 3, "fr")).toBe(
      "Troisième bataille de l'Adriatique",
    );
    expect(battleName(warsaw, 1, "en")).toBe("Battle of Warsaw");
    expect(battleName(warsaw, 22, "en")).toBe("22nd Battle of Warsaw");
    expect(battleName(north, 2, "en")).toBe("Second Battle of the North Sea");
    expect(battleLines(north, 1, "en")).toEqual(["Battle of the", "North Sea"]);
    expect(battleLines(odessa, 1, "fr")).toEqual(["Bataille d'", "Odessa"]);
  });

  test("where a tile is, for a sentence", () => {
    const say = (key: string, sea: boolean, far = 0) => {
      const place = places.find(key, sea)!;
      return [atPlace(place, far, "fr"), atPlace(place, far, "en")];
    };
    expect(say("Lyon", false)).toEqual(["à Lyon", "in Lyon"]);
    expect(say("Lyon", false, 20)).toEqual(["près de Lyon", "near Lyon"]);
    expect(say("Cairo", false)).toEqual(["au Caire", "in Cairo"]);
    expect(say("Cairo", false, 20)).toEqual(["près du Caire", "near Cairo"]);
    expect(say("Odesa", false, 20)[0]).toBe("près d'Odessa");
    expect(say("the North Sea", true)).toEqual([
      "en mer du Nord",
      "in the North Sea",
    ]);
    expect(say("the Aegean", true)).toEqual(["en mer Égée", "in the Aegean"]);
    expect(say("the Atlantic", true)[0]).toBe("dans l'Atlantique");
    expect(say("the Gulf of Mexico", true)).toEqual([
      "dans le golfe du Mexique",
      "in the Gulf of Mexico",
    ]);
    expect(say("the Caribbean", true)[0]).toBe("dans les Caraïbes");
    expect(say("Crete", true)).toEqual(["au large de la Crète", "off Crete"]);
    expect(say("Cape Bon", true)).toEqual([
      "au large du cap Bon",
      "off Cape Bon",
    ]);
    expect(say("the Equator", true)).toEqual([
      "près de l'équateur",
      "near the Equator",
    ]);
  });

  test("every sea begins with its French little word", () => {
    for (const line of lines(SEAS)) {
      expect(line).toMatch(/\/(de la |de l'|du |des |de |d')\S/);
    }
  });
});
