import { ESTATES } from "./api";

// A Stock In whose catatan says it came from another estate ("masuk dari nilam", "dr. gudang KNS"): a one-sided
// transfer - the sending estate's stock never goes down. The estate named, or undefined. Only a hint for the forms.
export function asalEstateDi(note: string, sendiri: string): string | undefined {
  return ESTATES.find((e) => e !== sendiri && new RegExp(String.raw`\b(dari|dr|ex|eks)\.?\s+(gudang\s+|estate\s+)?${e}\b`, "i").test(note));
}
