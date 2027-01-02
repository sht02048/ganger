const HANGUL_FIRST = 0xac00;
const HANGUL_LAST = 0xd7a3;
const FINAL_CONSONANT_COUNT = 28;
const RIEUL_FINAL = 8;
const DIGITS_READ_WITH_FINAL_CONSONANT = new Set(["0", "1", "3", "6", "7", "8"]);
const DIGITS_READ_WITH_RIEUL = new Set(["1", "7", "8"]);
const LETTERS_READ_WITH_FINAL_CONSONANT = new Set(["l", "m", "n", "r"]);
const LETTERS_READ_WITH_RIEUL = new Set(["l", "r"]);

type Final = "none" | "rieul" | "other";

function spokenFinal(word: string): Final {
  const spoken = /[\p{L}\p{N}]+$/u.exec(word.replace(/[^\p{L}\p{N}]+$/u, ""))?.[0] ?? "";
  const last = spoken.at(-1);
  if (last === undefined) return "none";
  const code = last.codePointAt(0) ?? 0;
  if (code >= HANGUL_FIRST && code <= HANGUL_LAST) {
    const final = (code - HANGUL_FIRST) % FINAL_CONSONANT_COUNT;
    return final === 0 ? "none" : final === RIEUL_FINAL ? "rieul" : "other";
  }
  if (/\d/.test(last)) {
    if (DIGITS_READ_WITH_RIEUL.has(last)) return "rieul";
    return DIGITS_READ_WITH_FINAL_CONSONANT.has(last) ? "other" : "none";
  }
  const lower = spoken.toLowerCase();
  if (lower.endsWith("ng") || /\p{L}b$/u.test(lower)) return "other";
  if (/[aeiou]r$/u.test(lower)) return "none";
  const letter = lower.at(-1) ?? "";
  if (LETTERS_READ_WITH_RIEUL.has(letter)) return "rieul";
  return LETTERS_READ_WITH_FINAL_CONSONANT.has(letter) ? "other" : "none";
}

export function endsWithFinalConsonant(word: string): boolean {
  return spokenFinal(word) !== "none";
}

export function subjectParticle(word: string): "i" | "ga" {
  return endsWithFinalConsonant(word) ? "i" : "ga";
}

export function directionParticle(word: string): "euro" | "ro" {
  return spokenFinal(word) === "other" ? "euro" : "ro";
}
