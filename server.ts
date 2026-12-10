import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  db,
  getUploadsDir,
  hashVerificationAnswer,
  initDatabase,
  toPublicItem,
  verifyAnswerMatch,
  type InternalItemRow,
  type MatchRow,
} from './server/db.ts';
import { analyzeItemPhotoWithGemini, compareItemsWithGemini } from './server/gemini.ts';
import { runRuleMatchingForItem } from './server/matcher.ts';

initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;

// Allow JSON payloads up to 8 MB to accommodate base64 image uploads
app.use(express.json({ limit: '8mb' }));

// Serve uploaded item photos safely
app.use('/uploads', express.static(getUploadsDir()));

const ALLOWED_IMAGE_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

function saveUploadedBase64Image(dataUrl: string): string {
  const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Invalid image format. Please upload a PNG, JPEG, or WebP file.');
  }
  const mimeType = match[1].toLowerCase();
  const ext = ALLOWED_IMAGE_MIME[mimeType];
  if (!ext) {
    throw new Error('Unsupported image type. Allowed formats: JPEG, PNG, WebP.');
  }
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.byteLength > 5 * 1024 * 1024) {
    throw new Error('Image exceeds the 5 MB upload limit.');
  }
  const filename = `item_${Date.now()}_${crypto.randomBytes(4).toString('hex')}${ext}`;
  const fullPath = path.join(getUploadsDir(), filename);
  fs.writeFileSync(fullPath, buffer);
  return `/uploads/${filename}`;
}

function generateNextItemId(): string {
  const randomCode = crypto.randomInt(1100, 9999);
  const existing = db.prepare('SELECT id FROM items WHERE id = ?').get(`LF-${randomCode}`);
  if (!existing) return `LF-${randomCode}`;
  return `LF-${Date.now().toString().slice(-5)}`;
}

// ---------------------------------------------------------------------------
// Health & Summary Stats
// ---------------------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
  });
});

app.get('/api/stats', (_req: Request, res: Response) => {
  const totals = db
    .prepare(`
      SELECT
        COUNT(*) AS totalItems,
        SUM(CASE WHEN report_type = 'lost' AND status != 'recovered' THEN 1 ELSE 0 END) AS activeLost,
        SUM(CASE WHEN report_type = 'found' AND status != 'recovered' THEN 1 ELSE 0 END) AS activeFound,
        SUM(CASE WHEN status = 'recovered' THEN 1 ELSE 0 END) AS recoveredItems
      FROM items
    `)
    .get() as {
      totalItems: number;
      activeLost: number;
      activeFound: number;
      recoveredItems: number;
    };

  const matchStats = db
    .prepare(`
      SELECT
        COUNT(*) AS totalMatches,
        SUM(CASE WHEN match_source = 'gemini_ai_hybrid' THEN 1 ELSE 0 END) AS aiVerifiedMatches
      FROM matches
      WHERE status != 'dismissed'
    `)
    .get() as { totalMatches: number; aiVerifiedMatches: number };

  const unreadNotifications = db
    .prepare('SELECT COUNT(*) AS count FROM notifications WHERE is_read = 0')
    .get() as { count: number };

  res.json({
    totalItems: totals.totalItems || 0,
    activeLost: totals.activeLost || 0,
    activeFound: totals.activeFound || 0,
    recoveredItems: totals.recoveredItems || 0,
    totalMatches: matchStats.totalMatches || 0,
    aiVerifiedMatches: matchStats.aiVerifiedMatches || 0,
    unreadNotifications: unreadNotifications.count || 0,
  });
});

// ---------------------------------------------------------------------------
// Items Endpoints (Privacy-Safe: NEVER exposes contact or verification hash)
// ---------------------------------------------------------------------------
app.get('/api/items', (req: Request, res: Response) => {
  const type = typeof req.query.type === 'string' ? req.query.type : '';
  const category = typeof req.query.category === 'string' ? req.query.category : '';
  const location = typeof req.query.location === 'string' ? req.query.location : '';
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (type === 'lost' || type === 'found') {
    conditions.push('report_type = ?');
    params.push(type);
  }
  if (category && category !== 'All') {
    conditions.push('category = ?');
    params.push(category);
  }
  if (location && location !== 'All') {
    conditions.push('location = ?');
    params.push(location);
  }
  if (status && status !== 'All') {
    conditions.push('status = ?');
    params.push(status);
  }
  if (search) {
    conditions.push('(LOWER(title) LIKE ? OR LOWER(description) LIKE ? OR LOWER(id) LIKE ? OR LOWER(location) LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM items ${whereClause} ORDER BY created_at DESC, id DESC`)
    .all(...params) as InternalItemRow[];

  res.json({ items: rows.map(toPublicItem) });
});

app.post('/api/items', async (req: Request, res: Response) => {
  try {
    const {
      report_type,
      title,
      category,
      description,
      location,
      date_occurred,
      image_data_url,
      reporter_name,
      reporter_contact,
      verification_question,
      verification_answer,
      run_ai_on_top_match,
    } = req.body ?? {};

    if (report_type !== 'lost' && report_type !== 'found') {
      res.status(400).json({ error: 'Report type must be either "lost" or "found".' });
      return;
    }
    if (!title || typeof title !== 'string' || title.trim().length < 3) {
      res.status(400).json({ error: 'Item name must be at least 3 characters long.' });
      return;
    }
    if (!category || typeof category !== 'string') {
      res.status(400).json({ error: 'Please select an item category.' });
      return;
    }
    if (!description || typeof description !== 'string' || description.trim().length < 10) {
      res.status(400).json({ error: 'Description must be at least 10 characters long so matching works well.' });
      return;
    }
    if (!location || typeof location !== 'string') {
      res.status(400).json({ error: 'Please select or enter a campus location.' });
      return;
    }
    if (!date_occurred || typeof date_occurred !== 'string') {
      res.status(400).json({ error: 'Please provide the date the item was lost or found.' });
      return;
    }
    if (!reporter_name || typeof reporter_name !== 'string' || reporter_name.trim().length < 2) {
      res.status(400).json({ error: 'Please enter your name (kept private until verification).' });
      return;
    }
    if (!reporter_contact || typeof reporter_contact !== 'string' || reporter_contact.trim().length < 5) {
      res.status(400).json({ error: 'Please enter your campus email or phone (kept private until verification).' });
      return;
    }
    if (!verification_question || typeof verification_question !== 'string' || verification_question.trim().length < 6) {
      res.status(400).json({ error: 'Please provide a private ownership verification question.' });
      return;
    }
    if (!verification_answer || typeof verification_answer !== 'string' || verification_answer.trim().length < 2) {
      res.status(400).json({ error: 'Please provide the secret answer to your verification question.' });
      return;
    }

    let imageUrl: string | null = null;
    if (typeof image_data_url === 'string' && image_data_url.startsWith('data:')) {
      imageUrl = saveUploadedBase64Image(image_data_url);
    }

    const id = generateNextItemId();
    const now = new Date().toISOString();

    const newItem: InternalItemRow = {
      id,
      report_type,
      title: title.trim(),
      category: category.trim(),
      description: description.trim(),
      location: location.trim(),
      date_occurred: date_occurred.trim(),
      image_url: imageUrl,
      status: 'open',
      reporter_name: reporter_name.trim(),
      reporter_contact: reporter_contact.trim(),
      verification_question: verification_question.trim(),
      verification_answer_hash: hashVerificationAnswer(verification_answer),
      created_at: now,
    };

    db.prepare(`
      INSERT INTO items (
        id, report_type, title, category, description, location,
        date_occurred, image_url, status, reporter_name, reporter_contact,
        verification_question, verification_answer_hash, created_at
      ) VALUES (
        @id, @report_type, @title, @category, @description, @location,
        @date_occurred, @image_url, @status, @reporter_name, @reporter_contact,
        @verification_question, @verification_answer_hash, @created_at
      )
    `).run(newItem);

    db.prepare(`
      INSERT INTO notifications (title, message, type, related_item_id, is_read, created_at)
      VALUES (?, ?, 'item_reported', ?, 0, ?)
    `).run(
      `${report_type === 'lost' ? 'Lost' : 'Found'} Item Reported (${id})`,
      `"${newItem.title}" at ${newItem.location} has been logged and scanned for possible matches.`,
      id,
      now
    );

    // Stage 1: Always run deterministic Rule-Based Matcher
    const candidateMatches = runRuleMatchingForItem(newItem);

    // Stage 2: Optionally enrich the top candidate pair with real Gemini AI multimodal comparison
    let aiWarning: string | null = null;
    if (run_ai_on_top_match && candidateMatches.length > 0) {
      const topMatch = [...candidateMatches].sort((a, b) => b.rule_score - a.rule_score)[0];
      try {
        const lostRow = db.prepare('SELECT * FROM items WHERE id = ?').get(topMatch.lost_item_id) as InternalItemRow;
        const foundRow = db.prepare('SELECT * FROM items WHERE id = ?').get(topMatch.found_item_id) as InternalItemRow;
        const analysis = await compareItemsWithGemini(lostRow, foundRow);
        const combinedScore = Math.round(topMatch.rule_score * 0.35 + analysis.aiScore * 0.65);

        db.prepare(`
          UPDATE matches
          SET ai_score = ?, combined_score = ?, match_source = 'gemini_ai_hybrid',
              ai_reasoning = ?, suggested_check = ?
          WHERE id = ?
        `).run(
          analysis.aiScore,
          combinedScore,
          JSON.stringify({
            reasoning: analysis.reasoning,
            keySimilarities: analysis.keySimilarities,
            keyDifferences: analysis.keyDifferences,
          }),
          analysis.suggestedCheck,
          topMatch.id
        );
      } catch (err) {
        aiWarning = err instanceof Error ? err.message : 'Gemini AI comparison could not complete.';
      }
    }

    const updatedItem = db.prepare('SELECT * FROM items WHERE id = ?').get(id) as InternalItemRow;
    const matchesForItem = db
      .prepare('SELECT * FROM matches WHERE lost_item_id = ? OR found_item_id = ? ORDER BY combined_score DESC')
      .all(id, id) as MatchRow[];

    res.status(201).json({
      item: toPublicItem(updatedItem),
      matchesFound: matchesForItem.length,
      aiWarning,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create report.';
    res.status(400).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// Gemini Photo Auto-Fill Endpoint
// ---------------------------------------------------------------------------
app.post('/api/ai/analyze-photo', async (req: Request, res: Response) => {
  try {
    const { image_data_url } = req.body ?? {};
    if (typeof image_data_url !== 'string') {
      res.status(400).json({ error: 'Please select an image first.' });
      return;
    }
    const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(image_data_url);
    if (!match) {
      res.status(400).json({ error: 'Invalid image payload.' });
      return;
    }
    const mimeType = match[1].toLowerCase();
    if (!ALLOWED_IMAGE_MIME[mimeType]) {
      res.status(400).json({ error: 'Unsupported image format. Please use JPEG, PNG, or WebP.' });
      return;
    }

    const analysis = await analyzeItemPhotoWithGemini(match[2], mimeType);
    res.json({ analysis });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini photo analysis failed.';
    res.status(502).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// Matches & Gemini Multimodal Verification Endpoints
// ---------------------------------------------------------------------------
app.get('/api/matches', (_req: Request, res: Response) => {
  const rows = db
    .prepare(`SELECT * FROM matches WHERE status != 'dismissed' ORDER BY combined_score DESC, id DESC`)
    .all() as MatchRow[];

  const getItemStmt = db.prepare('SELECT * FROM items WHERE id = ?');

  const enriched = rows
    .map((m) => {
      const lostRow = getItemStmt.get(m.lost_item_id) as InternalItemRow | undefined;
      const foundRow = getItemStmt.get(m.found_item_id) as InternalItemRow | undefined;
      if (!lostRow || !foundRow) return null;

      let parsedBreakdown: Record<string, unknown> = {};
      let parsedAiReasoning: Record<string, unknown> | null = null;
      try {
        parsedBreakdown = JSON.parse(m.rule_breakdown);
      } catch {
        parsedBreakdown = {};
      }
      if (m.ai_reasoning) {
        try {
          parsedAiReasoning = JSON.parse(m.ai_reasoning);
        } catch {
          parsedAiReasoning = { reasoning: m.ai_reasoning, keySimilarities: [], keyDifferences: [] };
        }
      }

      return {
        id: m.id,
        rule_score: m.rule_score,
        rule_breakdown: parsedBreakdown,
        ai_score: m.ai_score,
        combined_score: m.combined_score,
        match_source: m.match_source,
        ai_details: parsedAiReasoning,
        suggested_check: m.suggested_check,
        status: m.status,
        created_at: m.created_at,
        lost_item: toPublicItem(lostRow),
        found_item: toPublicItem(foundRow),
      };
    })
    .filter(Boolean);

  res.json({ matches: enriched });
});

app.post('/api/matches/:id/ai-analyze', async (req: Request, res: Response) => {
  try {
    const matchId = Number(req.params.id);
    const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as MatchRow | undefined;
    if (!matchRow) {
      res.status(404).json({ error: 'Match pair not found.' });
      return;
    }

    const lostRow = db.prepare('SELECT * FROM items WHERE id = ?').get(matchRow.lost_item_id) as InternalItemRow;
    const foundRow = db.prepare('SELECT * FROM items WHERE id = ?').get(matchRow.found_item_id) as InternalItemRow;

    const analysis = await compareItemsWithGemini(lostRow, foundRow);
    const combinedScore = Math.round(matchRow.rule_score * 0.35 + analysis.aiScore * 0.65);

    const serializedAi = JSON.stringify({
      reasoning: analysis.reasoning,
      keySimilarities: analysis.keySimilarities,
      keyDifferences: analysis.keyDifferences,
    });

    db.prepare(`
      UPDATE matches
      SET ai_score = ?, combined_score = ?, match_source = 'gemini_ai_hybrid',
          ai_reasoning = ?, suggested_check = ?
      WHERE id = ?
    `).run(analysis.aiScore, combinedScore, serializedAi, analysis.suggestedCheck, matchId);

    db.prepare(`
      INSERT INTO notifications (title, message, type, related_item_id, is_read, created_at)
      VALUES (?, ?, 'match_found', ?, 0, ?)
    `).run(
      `Gemini AI Verified Match (${combinedScore}%)`,
      `Multimodal analysis compared "${lostRow.title}" (${lostRow.id}) and "${foundRow.title}" (${foundRow.id}) — AI similarity: ${analysis.aiScore}%.`,
      lostRow.id,
      new Date().toISOString()
    );

    res.json({
      id: matchId,
      ai_score: analysis.aiScore,
      combined_score: combinedScore,
      match_source: 'gemini_ai_hybrid',
      ai_details: {
        reasoning: analysis.reasoning,
        keySimilarities: analysis.keySimilarities,
        keyDifferences: analysis.keyDifferences,
      },
      suggested_check: analysis.suggestedCheck,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gemini AI comparison failed.';
    res.status(502).json({ error: message });
  }
});

app.post('/api/matches/:id/dismiss', (req: Request, res: Response) => {
  const matchId = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM matches WHERE id = ?').get(matchId);
  if (!existing) {
    res.status(404).json({ error: 'Match not found.' });
    return;
  }
  db.prepare(`UPDATE matches SET status = 'dismissed' WHERE id = ?`).run(matchId);
  res.json({ ok: true });
});

app.post('/api/matches/run-rule-scan', (_req: Request, res: Response) => {
  const lostItems = db
    .prepare(`SELECT * FROM items WHERE report_type = 'lost' AND status != 'recovered'`)
    .all() as InternalItemRow[];

  let totalLinked = 0;
  for (const item of lostItems) {
    const found = runRuleMatchingForItem(item);
    totalLinked += found.length;
  }
  res.json({ ok: true, scannedLostItems: lostItems.length, candidatePairsEvaluated: totalLinked });
});

// ---------------------------------------------------------------------------
// Private Ownership Verification Endpoint
// ---------------------------------------------------------------------------
app.post('/api/items/:id/verify', (req: Request, res: Response) => {
  const itemId = req.params.id;
  const { claimant_name, claimant_contact, answer, match_id } = req.body ?? {};

  if (!claimant_name || typeof claimant_name !== 'string' || claimant_name.trim().length < 2) {
    res.status(400).json({ error: 'Please enter your full name.' });
    return;
  }
  if (!claimant_contact || typeof claimant_contact !== 'string' || claimant_contact.trim().length < 4) {
    res.status(400).json({ error: 'Please enter your campus email or contact number.' });
    return;
  }
  if (!answer || typeof answer !== 'string' || answer.trim().length < 1) {
    res.status(400).json({ error: 'Please provide an answer to the private verification question.' });
    return;
  }

  const item = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as InternalItemRow | undefined;
  if (!item) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }

  const isCorrect = verifyAnswerMatch(answer, item.verification_answer_hash);
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO verification_attempts (
      item_id, match_id, claimant_name, claimant_contact, submitted_answer, is_correct, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    itemId,
    typeof match_id === 'number' ? match_id : null,
    claimant_name.trim(),
    claimant_contact.trim(),
    answer.trim(),
    isCorrect ? 1 : 0,
    now
  );

  if (!isCorrect) {
    res.status(403).json({
      verified: false,
      error: 'Your answer did not match our private record. Double-check spelling or specific item details and try again.',
    });
    return;
  }

  // Mark item (and linked match/pair) as recovered
  db.prepare(`UPDATE items SET status = 'recovered' WHERE id = ?`).run(itemId);
  if (typeof match_id === 'number') {
    const matchRow = db.prepare('SELECT * FROM matches WHERE id = ?').get(match_id) as MatchRow | undefined;
    if (matchRow) {
      db.prepare(`UPDATE matches SET status = 'verified' WHERE id = ?`).run(match_id);
      db.prepare(`UPDATE items SET status = 'recovered' WHERE id IN (?, ?)`).run(
        matchRow.lost_item_id,
        matchRow.found_item_id
      );
    }
  }

  db.prepare(`
    INSERT INTO notifications (title, message, type, related_item_id, is_read, created_at)
    VALUES (?, ?, 'item_verified', ?, 0, ?)
  `).run(
    `Ownership Verified for ${item.id}`,
    `"${item.title}" passed the private ownership question and is now marked as Recovered.`,
    item.id,
    now
  );

  // ONLY upon successful verification do we reveal private handoff contact details
  res.json({
    verified: true,
    handoff: {
      itemId: item.id,
      itemTitle: item.title,
      reporterName: item.reporter_name,
      reporterContact: item.reporter_contact,
      location: item.location,
    },
  });
});

// ---------------------------------------------------------------------------
// Notifications Endpoints
// ---------------------------------------------------------------------------
app.get('/api/notifications', (_req: Request, res: Response) => {
  const rows = db
    .prepare('SELECT * FROM notifications ORDER BY id DESC LIMIT 30')
    .all();
  res.json({ notifications: rows });
});

app.post('/api/notifications/mark-read', (_req: Request, res: Response) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE is_read = 0').run();
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Vite Dev Middleware or Static Production Build
// ---------------------------------------------------------------------------
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Lost & Found Detective server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
