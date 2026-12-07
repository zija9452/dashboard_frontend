// Product search for lists already loaded in the browser (e.g. Warehouse Invoice).
// Same rules as the backend (backend/src/utils/product_search.py):
// 1. Every word must be in the name, in any order ("tape royal big roll").
// 2. Only if nothing is found: spelling fallback. Each word is scored like
//    PostgreSQL pg_trgm (trigrams) against the name's words; the average must reach
//    FUZZY_MIN_SCORE and only results close to the best one are kept, best first.
// Codes (barcode etc.) are never fuzzy: the whole text must be inside the code.
// Words with a digit or shorter than 3 letters are never fuzzy either.

const FUZZY_MIN_SCORE = 0.45;
const FUZZY_BEST_GAP = 0.2;
const FUZZY_MIN_WORD_LEN = 3;

const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

const isFuzzyWord = (word: string) => word.length >= FUZZY_MIN_WORD_LEN && !/\d/.test(word);

// pg_trgm style trigrams of one word: two spaces in front, one behind
function trigrams(word: string): Set<string> {
  const padded = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  return out;
}

// Share of the typed word's trigrams found in the best matching word of the name
function wordScore(word: string, nameWords: string[]): number {
  const typed = trigrams(word);
  let best = 0;
  for (const nameWord of nameWords) {
    const other = trigrams(nameWord.replace(/[^a-z0-9]/g, ''));
    let shared = 0;
    typed.forEach((t) => { if (other.has(t)) shared++; });
    best = Math.max(best, shared / typed.size);
  }
  return best;
}

export function searchProducts<T>(
  items: T[],
  term: string,
  nameOf: (item: T) => string | undefined | null,
  codesOf: (item: T) => (string | undefined | null)[] = () => [],
): T[] {
  const text = term.trim();
  if (!text) return items;
  const words = wordsOf(text);
  const lowerText = text.toLowerCase();

  const exact = items.filter((item) => {
    const name = (nameOf(item) || '').toLowerCase();
    if (words.every((w) => name.includes(w))) return true;
    return codesOf(item).some((code) => (code || '').toLowerCase().includes(lowerText));
  });
  const fuzzyWords = words.filter(isFuzzyWord);
  if (exact.length > 0 || fuzzyWords.length === 0) return exact;

  const plainWords = words.filter((w) => !isFuzzyWord(w));
  const scored = items
    .map((item) => {
      const name = (nameOf(item) || '').toLowerCase();
      if (!plainWords.every((w) => name.includes(w))) return { item, score: 0 };
      const nameWords = wordsOf(name);
      const score = fuzzyWords.reduce((sum, w) => sum + wordScore(w, nameWords), 0) / fuzzyWords.length;
      return { item, score };
    })
    .filter((s) => s.score >= FUZZY_MIN_SCORE);
  if (scored.length === 0) return [];
  const best = Math.max(...scored.map((s) => s.score));
  const cutoff = Math.max(FUZZY_MIN_SCORE, best - FUZZY_BEST_GAP);
  return scored
    .filter((s) => s.score >= cutoff)
    .sort((a, b) => b.score - a.score)
    .map((s) => s.item);
}
