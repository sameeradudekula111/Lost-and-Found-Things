import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Public item shape returned to the browser.
 * IMPORTANT PRIVACY RULE:
 * reporter_contact, reporter_name, and verification_answer_hash are
 * intentionally omitted so private user details are NEVER leaked publicly.
 */
export interface PublicItem {
  id: string;
  report_type: 'lost' | 'found';
  title: string;
  category: string;
  description: string;
  location: string;
  date_occurred: string;
  image_url: string | null;
  status: 'open' | 'matched' | 'recovered';
  verification_question: string;
  created_at: string;
}

export interface InternalItemRow extends PublicItem {
  reporter_name: string;
  reporter_contact: string;
  verification_answer_hash: string;
}

export interface MatchRow {
  id: number;
  lost_item_id: string;
  found_item_id: string;
  rule_score: number;
  rule_breakdown: string;
  ai_score: number | null;
  combined_score: number;
  match_source: 'rule_based' | 'gemini_ai_hybrid';
  ai_reasoning: string | null;
  suggested_check: string | null;
  status: 'pending' | 'verified' | 'dismissed';
  created_at: string;
}

export interface NotificationRow {
  id: number;
  title: string;
  message: string;
  type: 'match_found' | 'item_verified' | 'item_reported';
  related_item_id: string | null;
  is_read: number;
  created_at: string;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'lost_and_found.db');
export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

/**
 * Normalizes a verification answer so minor differences in capitalization,
 * punctuation, or extra spaces do not lock out the rightful owner.
 */
export function normalizeAnswer(answer: string): string {
  return answer
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashVerificationAnswer(answer: string): string {
  const normalized = normalizeAnswer(answer);
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

export function verifyAnswerMatch(submitted: string, storedHash: string): boolean {
  const submittedHash = hashVerificationAnswer(submitted);
  const a = Buffer.from(submittedHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Strips private reporter contact and verification answer hash before sending
 * item records to any public client API response.
 */
export function toPublicItem(row: InternalItemRow): PublicItem {
  return {
    id: row.id,
    report_type: row.report_type,
    title: row.title,
    category: row.category,
    description: row.description,
    location: row.location,
    date_occurred: row.date_occurred,
    image_url: row.image_url,
    status: row.status,
    verification_question: row.verification_question,
    created_at: row.created_at,
  };
}

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS items (
      id TEXT PRIMARY KEY,
      report_type TEXT NOT NULL CHECK (report_type IN ('lost', 'found')),
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      location TEXT NOT NULL,
      date_occurred TEXT NOT NULL,
      image_url TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'matched', 'recovered')),
      reporter_name TEXT NOT NULL,
      reporter_contact TEXT NOT NULL,
      verification_question TEXT NOT NULL,
      verification_answer_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lost_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      found_item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      rule_score INTEGER NOT NULL,
      rule_breakdown TEXT NOT NULL,
      ai_score INTEGER,
      combined_score INTEGER NOT NULL,
      match_source TEXT NOT NULL DEFAULT 'rule_based',
      ai_reasoning TEXT,
      suggested_check TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'dismissed')),
      created_at TEXT NOT NULL,
      UNIQUE (lost_item_id, found_item_id)
    );

    CREATE TABLE IF NOT EXISTS verification_attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      match_id INTEGER REFERENCES matches(id) ON DELETE SET NULL,
      claimant_name TEXT NOT NULL,
      claimant_contact TEXT NOT NULL,
      submitted_answer TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('match_found', 'item_verified', 'item_reported')),
      related_item_id TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  const countRow = db.prepare('SELECT COUNT(*) AS count FROM items').get() as { count: number };
  if (countRow.count === 0) {
    seedSampleData();
  }
}

function seedSampleData(): void {
  const now = new Date().toISOString();
  const insertItem = db.prepare(`
    INSERT INTO items (
      id, report_type, title, category, description, location,
      date_occurred, image_url, status, reporter_name, reporter_contact,
      verification_question, verification_answer_hash, created_at
    ) VALUES (
      @id, @report_type, @title, @category, @description, @location,
      @date_occurred, @image_url, @status, @reporter_name, @reporter_contact,
      @verification_question, @verification_answer_hash, @created_at
    )
  `);

  const sampleItems = [
    {
      id: 'LF-1001',
      report_type: 'lost',
      title: 'Navy Blue Hydro Flask Water Bottle',
      category: 'Bottles & Gear',
      description: 'Matte navy blue stainless steel insulated water bottle (32 oz) with black handle cap. Left on an oak table near the second-floor library bookshelves next to an Econ notebook.',
      location: 'Central Library',
      date_occurred: isoDaysAgo(2),
      image_url: '/src/assets/images/item_blue_bottle_1796897063513.jpg',
      status: 'matched',
      reporter_name: 'Aarav Sharma',
      reporter_contact: 'aarav.sharma@campus.edu',
      verification_question: 'Which course code is written at the top of the spiral notebook next to the bottle?',
      verification_answer_hash: hashVerificationAnswer('ECON 501'),
      created_at: now,
    },
    {
      id: 'LF-1002',
      report_type: 'found',
      title: 'Dark Blue Insulated Metal Flask',
      category: 'Bottles & Gear',
      description: 'Found a dark blue matte metal Hydro Flask bottle with minor scuff marks near the silver bottom rim on a wooden study desk in the Central Library.',
      location: 'Central Library',
      date_occurred: isoDaysAgo(1),
      image_url: '/src/assets/images/item_blue_bottle_1796897063513.jpg',
      status: 'matched',
      reporter_name: 'Neha Patel',
      reporter_contact: 'neha.patel@campus.edu (Desk B2)',
      verification_question: 'Which brand name is printed near the bottom silver rim of the blue bottle?',
      verification_answer_hash: hashVerificationAnswer('Hydro Flask'),
      created_at: now,
    },
    {
      id: 'LF-1003',
      report_type: 'lost',
      title: 'White Wireless Earbuds Case with Blue Lanyard',
      category: 'Electronics',
      description: 'Lost my glossy white wireless earbuds charging case during lunch rush at the Main Cafeteria. It has a braided blue lanyard loop attached to the side metal ring.',
      location: 'Main Cafeteria',
      date_occurred: isoDaysAgo(1),
      image_url: '/src/assets/images/item_silver_earbuds_1796897065121.jpg',
      status: 'matched',
      reporter_name: 'Rohan Verma',
      reporter_contact: 'rohan.verma@campus.edu',
      verification_question: 'What color is the braided lanyard loop attached to the earbuds case?',
      verification_answer_hash: hashVerificationAnswer('blue'),
      created_at: now,
    },
    {
      id: 'LF-1004',
      report_type: 'found',
      title: 'White Earbuds Charging Case on Cafeteria Table',
      category: 'Electronics',
      description: 'Picked up a white wireless earbuds charging case with a small blue speckled cord lanyard clipped to the side on a laminate cafeteria table near the windows.',
      location: 'Main Cafeteria',
      date_occurred: isoDaysAgo(0),
      image_url: '/src/assets/images/item_silver_earbuds_1796897065121.jpg',
      status: 'matched',
      reporter_name: 'Divya Nair',
      reporter_contact: 'divya.nair@campus.edu (Cafeteria Lost Desk)',
      verification_question: 'What accessory is attached to the side metal loop of the charging case?',
      verification_answer_hash: hashVerificationAnswer('blue lanyard'),
      created_at: now,
    },
    {
      id: 'LF-1005',
      report_type: 'found',
      title: 'Casio Black Scientific Engineering Calculator',
      category: 'Electronics',
      description: 'Found a black Casio scientific calculator next to its slide-on protective cover on the CS & Engineering Lab bench after the afternoon circuits practical.',
      location: 'CS & Engineering Block',
      date_occurred: isoDaysAgo(0),
      image_url: '/src/assets/images/item_casio_calculator_1796897066001.jpg',
      status: 'open',
      reporter_name: 'Prof. Kabir Iyer (Lab TA)',
      reporter_contact: 'kabir.iyer@campus.edu (Room E-204)',
      verification_question: 'What name and department code are written on the white sticker on the back cover?',
      verification_answer_hash: hashVerificationAnswer('M Chen ENG'),
      created_at: now,
    },
    {
      id: 'LF-1006',
      report_type: 'lost',
      title: 'Charcoal Canvas Laptop Backpack',
      category: 'Bags & Wallets',
      description: 'Dark charcoal canvas backpack with silver zippers, padded straps, and a stainless bottle in the side pocket. Left on bench row 14 in the Lecture Hall Complex.',
      location: 'Lecture Hall Complex',
      date_occurred: isoDaysAgo(3),
      image_url: '/src/assets/images/item_black_backpack_1796897063052.jpg',
      status: 'open',
      reporter_name: 'Ananya Gupta',
      reporter_contact: 'ananya.gupta@campus.edu',
      verification_question: 'Which course notebook was left on the desk next to the backpack?',
      verification_answer_hash: hashVerificationAnswer('ECON 201'),
      created_at: now,
    },
    {
      id: 'LF-1007',
      report_type: 'found',
      title: 'Cognac Brown Leather Cardholder Wallet',
      category: 'ID & Cards',
      description: 'Slim brown stitched leather cardholder wallet found on a stone bench in the Student Courtyard containing a university card and a bank debit card.',
      location: 'Student Courtyard',
      date_occurred: isoDaysAgo(4),
      image_url: '/src/assets/images/item_student_id_wallet_1796897064764.jpg',
      status: 'recovered',
      reporter_name: 'Vikram Singh',
      reporter_contact: 'vikram.singh@campus.edu',
      verification_question: 'Which bank name is printed on the purple card inside the wallet?',
      verification_answer_hash: hashVerificationAnswer('NatWest'),
      created_at: now,
    },
    {
      id: 'LF-1008',
      report_type: 'lost',
      title: 'Tortoiseshell Glasses & Forest Green Case',
      category: 'Eyewear',
      description: 'Round tortoiseshell prescription glasses and a textured forest green zippered hard-shell case left on the round stone patio table in the Student Courtyard.',
      location: 'Student Courtyard',
      date_occurred: isoDaysAgo(5),
      image_url: '/src/assets/images/item_glasses_case_1796897066517.jpg',
      status: 'recovered',
      reporter_name: 'Meera Krishnan',
      reporter_contact: 'meera.krishnan@campus.edu',
      verification_question: 'What color is the zippered hard-shell glasses case?',
      verification_answer_hash: hashVerificationAnswer('forest green'),
      created_at: now,
    },
  ];

  const tx = db.transaction(() => {
    for (const item of sampleItems) {
      insertItem.run(item);
    }

    const insertMatch = db.prepare(`
      INSERT INTO matches (
        lost_item_id, found_item_id, rule_score, rule_breakdown,
        ai_score, combined_score, match_source, ai_reasoning, suggested_check, status, created_at
      ) VALUES (
        @lost_item_id, @found_item_id, @rule_score, @rule_breakdown,
        @ai_score, @combined_score, @match_source, @ai_reasoning, @suggested_check, @status, @created_at
      )
    `);

    insertMatch.run({
      lost_item_id: 'LF-1001',
      found_item_id: 'LF-1002',
      rule_score: 88,
      rule_breakdown: JSON.stringify({
        category: 30,
        location: 25,
        dateProximity: 12,
        keywords: 21,
        matchedKeywords: ['blue', 'bottle', 'flask', 'hydro', 'matte', 'library'],
      }),
      ai_score: null,
      combined_score: 88,
      match_source: 'rule_based',
      ai_reasoning: null,
      suggested_check: null,
      status: 'pending',
      created_at: now,
    });

    insertMatch.run({
      lost_item_id: 'LF-1003',
      found_item_id: 'LF-1004',
      rule_score: 91,
      rule_breakdown: JSON.stringify({
        category: 30,
        location: 25,
        dateProximity: 12,
        keywords: 24,
        matchedKeywords: ['white', 'earbuds', 'charging', 'case', 'blue', 'lanyard', 'cafeteria'],
      }),
      ai_score: null,
      combined_score: 91,
      match_source: 'rule_based',
      ai_reasoning: null,
      suggested_check: null,
      status: 'pending',
      created_at: now,
    });

    const insertNotification = db.prepare(`
      INSERT INTO notifications (title, message, type, related_item_id, is_read, created_at)
      VALUES (@title, @message, @type, @related_item_id, @is_read, @created_at)
    `);

    insertNotification.run({
      title: 'Possible Match Detected (91%)',
      message: 'Rule-based matcher linked Lost "White Wireless Earbuds Case with Blue Lanyard" (LF-1003) with Found item LF-1004 at Main Cafeteria.',
      type: 'match_found',
      related_item_id: 'LF-1003',
      is_read: 0,
      created_at: now,
    });

    insertNotification.run({
      title: 'Possible Match Detected (88%)',
      message: 'Rule-based matcher linked Lost "Navy Blue Hydro Flask Water Bottle" (LF-1001) with Found item LF-1002 at Central Library.',
      type: 'match_found',
      related_item_id: 'LF-1001',
      is_read: 0,
      created_at: now,
    });

    insertNotification.run({
      title: 'Item Recovered via Private Check',
      message: 'Tortoiseshell Glasses & Forest Green Case (LF-1008) was verified and returned to its owner.',
      type: 'item_verified',
      related_item_id: 'LF-1008',
      is_read: 1,
      created_at: now,
    });
  });

  tx();
}

export function getUploadsDir(): string {
  return UPLOADS_DIR;
}
