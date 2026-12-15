// Edit these if your area uses different local conversions.
export const SQFT = { decimal: 435.6, katha: 720, bigha: 14400, acre: 43560, sqm: 10.7639104 };
export const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export const normalizeDag = (s: string) =>
  s.trim().replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).replace(/\s+/g, "");
export const toBn = (n: string) => n.replace(/\d/g, (d) => BN_DIGITS[+d]);
const f = (n: number, d = 2) => n.toLocaleString("en-US", { maximumFractionDigits: d });
export function areaRows(sqft: number): [string, string][] {
  return [
    ["বর্গফুট (sq ft)", f(sqft)],
    ["বর্গমিটার (sq m)", f(sqft / SQFT.sqm)],
    ["শতাংশ (decimal)", f(sqft / SQFT.decimal, 3)],
    ["কাঠা (katha)", f(sqft / SQFT.katha, 3)],
    ["বিঘা (bigha)", f(sqft / SQFT.bigha, 4)],
    ["একর (acre)", f(sqft / SQFT.acre, 4)],
  ];
}
export const areaShort = (sqft: number) => `${f(sqft / SQFT.decimal, 2)} শতাংশ · ${f(sqft)} sq ft`;
export const lenShort = (ft: number) => `${f(ft, 1)} ft · ${f(ft * 0.3048, 1)} m · ${f(ft / 66, 2)} chain`;
export const lenCompact = (ft: number) => `${f(ft, 1)} ft`;
export function lenFeetInch(ft: number): string {
  const totalIn = Math.round(ft * 12);
  const wholeFt = Math.floor(totalIn / 12);
  const remIn = totalIn % 12;
  return `${wholeFt}'-${remIn}"`;
}
export const UNIT_FT: Record<string, number> = { ft: 1, m: 3.280839895, chain: 66 };
