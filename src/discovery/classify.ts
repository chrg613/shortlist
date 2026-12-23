/**
 * Preliminary, reporting-only heuristic for spotting possible internship roles.
 * Never assigns eligibility decisions or discards non-internship listings.
 */
const ENGLISH_INTERN_REGEX = /\bintern(?:ship)?s?\b/i;
const JAPANESE_INTERN_KEYWORDS = ["インターンシップ", "インターン"] as const;

export function isInternshipLikeTitle(title: string): boolean {
  if (ENGLISH_INTERN_REGEX.test(title)) {
    return true;
  }
  for (const keyword of JAPANESE_INTERN_KEYWORDS) {
    if (title.includes(keyword)) {
      return true;
    }
  }
  return false;
}
