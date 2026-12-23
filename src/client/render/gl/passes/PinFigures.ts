/** The figures of a number on a pin, five dots by seven, for pin.glsl. */
const FIGURES = [
  ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
];

/** The signs of what happens to a building, seven dots by seven: a hammer, a
 *  bolt, a flame. */
const SIGNS = [
  // Being built.
  ["0111110", "1111111", "0111110", "0001100", "0001100", "0001100", "0001100"],
  // Switched off.
  ["0000110", "0001100", "0011000", "0111110", "0001100", "0011000", "0110000"],
  // On fire.
  ["0001000", "0011000", "0011010", "0111110", "1110111", "1100011", "0111110"],
];

const rowsOf = (name: string, pictures: string[][]): string => {
  const rows = pictures.flat().map((row) => `${parseInt(row, 2)}`);
  return `const int ${name}[${rows.length}] = int[](${rows.join(", ")});`;
};

/** Two lines of GLSL: `ROWS[figure * 7 + row]`, the leftmost dot in bit 4, and
 *  `SIGNS[sign * 7 + row]`, the leftmost in bit 6. */
export function figuresSource(): string {
  return `${rowsOf("ROWS", FIGURES)}\n${rowsOf("SIGNS", SIGNS)}`;
}
