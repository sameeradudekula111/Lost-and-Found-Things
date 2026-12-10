import { db, type InternalItemRow, type MatchRow } from './db.ts';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'in', 'on', 'at', 'to', 'for', 'of',
  'with', 'by', 'from', 'near', 'my', 'was', 'is', 'it', 'left', 'found',
  'lost', 'item', 'campus', 'table', 'desk', 'inside', 'side', 'has', 'had',
]);

export interface RuleBreakdown {
  category: number;
  location: number;
  dateProximity: number;
  keywords: number;
  matchedKeywords: string[];
}

function tokenize(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  return new Set(tokens);
}

/**
 * Deterministic, beginner-friendly Rule-Based Matching Algorithm (0-100):
 *  - Category exact match: 30 pts
 *  - Location exact match: 25 pts (partial word match: 12 pts)
 *  - Date proximity: up to 15 pts
 *  - Keyword overlap in title + description: up to 30 pts
 */
export function computeRuleMatch(
  lostItem: InternalItemRow,
  foundItem: InternalItemRow
): { score: number; breakdown: RuleBreakdown } {
  // 1. Category score (0 or 30)
  const categoryScore =
    lostItem.category.toLowerCase() === foundItem.category.toLowerCase() ? 30 : 0;

  // 2. Location score (0, 12, or 25)
  const locA = lostItem.location.toLowerCase().trim();
  const locB = foundItem.location.toLowerCase().trim();
  let locationScore = 0;
  if (locA === locB) {
    locationScore = 25;
  } else {
    const locTokensA = tokenize(locA);
    const locTokensB = tokenize(locB);
    const sharedLoc = [...locTokensA].some((t) => locTokensB.has(t));
    if (sharedLoc) locationScore = 12;
  }

  // 3. Date proximity score (0 to 15)
  const msA = Date.parse(lostItem.date_occurred);
  const msB = Date.parse(foundItem.date_occurred);
  let dateScore = 5;
  if (!Number.isNaN(msA) && !Number.isNaN(msB)) {
    const diffDays = Math.abs(msA - msB) / (1000 * 60 * 60 * 24);
    if (diffDays <= 1) dateScore = 15;
    else if (diffDays <= 3) dateScore = 12;
    else if (diffDays <= 7) dateScore = 8;
    else if (diffDays <= 14) dateScore = 4;
    else dateScore = 0;
  }

  // 4. Title & Description keyword overlap (0 to 30)
  const tokensA = tokenize(`${lostItem.title} ${lostItem.description}`);
  const tokensB = tokenize(`${foundItem.title} ${foundItem.description}`);
  const matchedKeywords: string[] = [];
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      matchedKeywords.push(token);
    }
  }
  const unionSize = new Set([...tokensA, ...tokensB]).size || 1;
  const jaccard = matchedKeywords.length / unionSize;
  const overlapRatio = matchedKeywords.length / Math.max(1, Math.min(tokensA.size, tokensB.size));
  const keywordScore = Math.min(30, Math.round((jaccard * 0.4 + overlapRatio * 0.6) * 30));

  const totalScore = Math.min(100, categoryScore + locationScore + dateScore + keywordScore);
  return {
    score: totalScore,
    breakdown: {
      category: categoryScore,
      location: locationScore,
      dateProximity: dateScore,
      keywords: keywordScore,
      matchedKeywords: matchedKeywords.slice(0, 8),
    },
  };
}

/**
 * Finds and saves rule-based candidate matches whenever a new item is reported.
 * Only pairs Lost <-> Found items with score >= 40 and creates notifications for >= 60%.
 */
export function runRuleMatchingForItem(newItem: InternalItemRow): MatchRow[] {
  const oppositeType = newItem.report_type === 'lost' ? 'found' : 'lost';
  const candidates = db
    .prepare(
      `SELECT * FROM items WHERE report_type = ? AND status != 'recovered'`
    )
    .all(oppositeType) as InternalItemRow[];

  const upsertMatch = db.prepare(`
    INSERT INTO matches (
      lost_item_id, found_item_id, rule_score, rule_breakdown,
      ai_score, combined_score, match_source, status, created_at
    ) VALUES (
      @lost_item_id, @found_item_id, @rule_score, @rule_breakdown,
      NULL, @combined_score, 'rule_based', 'pending', @created_at
    )
    ON CONFLICT(lost_item_id, found_item_id) DO UPDATE SET
      rule_score = excluded.rule_score,
      rule_breakdown = excluded.rule_breakdown,
      combined_score = CASE
        WHEN matches.ai_score IS NOT NULL THEN ROUND(excluded.rule_score * 0.35 + matches.ai_score * 0.65)
        ELSE excluded.rule_score
      END
  `);

  const createdMatches: MatchRow[] = [];
  const now = new Date().toISOString();

  for (const candidate of candidates) {
    const lostItem = newItem.report_type === 'lost' ? newItem : candidate;
    const foundItem = newItem.report_type === 'found' ? newItem : candidate;
    const { score, breakdown } = computeRuleMatch(lostItem, foundItem);

    if (score >= 40) {
      upsertMatch.run({
        lost_item_id: lostItem.id,
        found_item_id: foundItem.id,
        rule_score: score,
        rule_breakdown: JSON.stringify(breakdown),
        combined_score: score,
        created_at: now,
      });

      const matchRow = db
        .prepare(
          `SELECT * FROM matches WHERE lost_item_id = ? AND found_item_id = ?`
        )
        .get(lostItem.id, foundItem.id) as MatchRow;
      createdMatches.push(matchRow);

      if (score >= 60) {
        db.prepare(
          `UPDATE items SET status = 'matched' WHERE id IN (?, ?) AND status = 'open'`
        ).run(lostItem.id, foundItem.id);

        db.prepare(`
          INSERT INTO notifications (title, message, type, related_item_id, is_read, created_at)
          VALUES (?, ?, 'match_found', ?, 0, ?)
        `).run(
          `Possible Match Found (${score}%)`,
          `Rule-based matcher linked "${lostItem.title}" (${lostItem.id}) with "${foundItem.title}" (${foundItem.id}) near ${foundItem.location}.`,
          newItem.id,
          now
        );
      }
    }
  }

  return createdMatches;
}
