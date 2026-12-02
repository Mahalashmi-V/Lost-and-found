// Scores how likely a found item is the thing described in a lost report.
// Simple and explainable: every point comes with a human-readable reason.
//
//   same category ............................ +35
//   each shared keyword (title/description) ... +12 (max +48)
//   location words in common ................. +15
//   found within 14 days after it was lost ... +10
//   found more than a day BEFORE it was lost . never a match (can't be the same thing)
//
// A score of MATCH_THRESHOLD or more counts as a possible match.

export const MATCH_THRESHOLD = 40;

const STOP = new Set([
  "the", "and", "with", "for", "has", "have", "had", "was", "were", "this", "that", "its", "it's",
  "from", "near", "inside", "into", "one", "some", "very", "lost", "found", "item", "colour", "color",
  "small", "big", "large", "new", "old", "my", "mine", "our", "your", "not", "but", "are", "can",
]);

// Lower-case words of 3+ letters, minus filler words; simple plural folding ("keys" -> "key")
export function words(...texts) {
  const out = new Set();
  for (const t of texts) {
    for (let w of String(t || "").toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length < 3 || STOP.has(w)) continue;
      if (w.length > 4 && w.endsWith("es") && !w.endsWith("ses")) w = w.slice(0, -2);
      else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
      out.add(w);
    }
  }
  return out;
}

const DAY = 86400000;

export function scoreMatch(report, item) {
  let score = 0;
  const reasons = [];

  if (report.category && report.category === item.category && report.category !== "Other") {
    score += 35;
    reasons.push(`Same category (${item.category})`);
  }

  const shared = [...words(report.title, report.description)].filter((w) => words(item.title, item.description).has(w));
  if (shared.length) {
    score += Math.min(shared.length, 4) * 12;
    reasons.push(`Mentions ${shared.slice(0, 4).map((w) => `"${w}"`).join(", ")}`);
  }

  const place = [...words(report.locationLost)].filter((w) => words(item.locationFound).has(w));
  if (place.length) {
    score += 15;
    reasons.push(`Near ${item.locationFound}`);
  }

  if (report.dateLost && item.dateFound) {
    const diff = (new Date(item.dateFound) - new Date(report.dateLost)) / DAY;
    // Found more than a day before it was lost: can't be the same thing (1 day of slack for typos/time zones)
    if (diff < -1) return { score: 0, reasons: ["Found before you lost yours"] };
    if (diff <= 14) { score += 10; reasons.push("Found soon after you lost it"); }
  }

  return { score, reasons };
}

// Best matches for one report among a list of items (already filtered to available ones)
export function matchesForReport(report, items, limit = 5) {
  const dismissed = new Set((report.dismissed || []).map(String));
  return items
    .filter((it) => !dismissed.has(String(it._id)))
    .map((it) => ({ item: it, ...scoreMatch(report, it) }))
    .filter((m) => m.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

// Open reports that a given item may belong to
export function reportsForItem(item, reports) {
  return reports
    .filter((r) => !(r.dismissed || []).map(String).includes(String(item._id)))
    .map((r) => ({ report: r, ...scoreMatch(r, item) }))
    .filter((m) => m.score >= MATCH_THRESHOLD)
    .sort((a, b) => b.score - a.score);
}
