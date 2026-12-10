export type ReportType = 'lost' | 'found';
export type ItemStatus = 'open' | 'matched' | 'recovered';

export interface PublicItem {
  id: string;
  report_type: ReportType;
  title: string;
  category: string;
  description: string;
  location: string;
  date_occurred: string;
  image_url: string | null;
  status: ItemStatus;
  verification_question: string;
  created_at: string;
}

export interface RuleBreakdown {
  category?: number;
  location?: number;
  dateProximity?: number;
  keywords?: number;
  matchedKeywords?: string[];
}

export interface AiMatchDetails {
  reasoning: string;
  keySimilarities: string[];
  keyDifferences: string[];
}

export interface MatchPair {
  id: number;
  rule_score: number;
  rule_breakdown: RuleBreakdown;
  ai_score: number | null;
  combined_score: number;
  match_source: 'rule_based' | 'gemini_ai_hybrid';
  ai_details: AiMatchDetails | null;
  suggested_check: string | null;
  status: 'pending' | 'verified' | 'dismissed';
  created_at: string;
  lost_item: PublicItem;
  found_item: PublicItem;
}

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: 'match_found' | 'item_verified' | 'item_reported';
  related_item_id: string | null;
  is_read: number;
  created_at: string;
}

export interface DashboardStats {
  totalItems: number;
  activeLost: number;
  activeFound: number;
  recoveredItems: number;
  totalMatches: number;
  aiVerifiedMatches: number;
  unreadNotifications: number;
}

export interface HandoffDetails {
  itemId: string;
  itemTitle: string;
  reporterName: string;
  reporterContact: string;
  location: string;
}

export const ITEM_CATEGORIES = [
  'Electronics',
  'Bags & Wallets',
  'Bottles & Gear',
  'ID & Cards',
  'Keys & Accessories',
  'Books & Notes',
  'Eyewear',
  'Other',
] as const;

export const CAMPUS_LOCATIONS = [
  'Central Library',
  'Main Cafeteria',
  'CS & Engineering Block',
  'Lecture Hall Complex',
  'Student Courtyard',
  'Sports Complex',
  'Hostel Lobby',
  'Campus Bus Stop',
] as const;
