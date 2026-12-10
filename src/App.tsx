import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Filter,
  LayoutGrid,
  List,
  Plus,
  Search,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import { ItemImage } from './components/ItemImage';
import { MatchesView } from './components/MatchesView';
import { ReportModal } from './components/ReportModal';
import { VerifyModal } from './components/VerifyModal';
import {
  CAMPUS_LOCATIONS,
  ITEM_CATEGORIES,
  type DashboardStats,
  type HandoffDetails,
  type MatchPair,
  type NotificationItem,
  type PublicItem,
  type ReportType,
} from './types';

type ActiveTab = 'overview' | 'browse' | 'matches' | 'notifications';
type BrowseStatusFilter = 'all' | 'lost' | 'found' | 'recovered';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [items, setItems] = useState<PublicItem[]>([]);
  const [matches, setMatches] = useState<MatchPair[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [stats, setStats] = useState<DashboardStats>({
    totalItems: 0,
    activeLost: 0,
    activeFound: 0,
    recoveredItems: 0,
    totalMatches: 0,
    aiVerifiedMatches: 0,
    unreadNotifications: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Browse & Filter State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<BrowseStatusFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [locationFilter, setLocationFilter] = useState('All');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Modals & Banner Feedback
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportInitialType, setReportInitialType] = useState<ReportType>('lost');
  const [verifyTarget, setVerifyTarget] = useState<{ item: PublicItem; matchId?: number } | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{
    kind: 'success' | 'warning';
    text: string;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const loadAllData = useCallback(async () => {
    try {
      setLoadError(null);
      const [statsRes, itemsRes, matchesRes, notifRes] = await Promise.all([
        fetch('/api/stats'),
        fetch('/api/items'),
        fetch('/api/matches'),
        fetch('/api/notifications'),
      ]);
      if (!statsRes.ok || !itemsRes.ok || !matchesRes.ok || !notifRes.ok) {
        throw new Error('Failed to load campus Lost & Found data from the server.');
      }
      const [statsData, itemsData, matchesData, notifData] = await Promise.all([
        statsRes.json(),
        itemsRes.json(),
        matchesRes.json(),
        notifRes.json(),
      ]);
      setStats(statsData);
      setItems(itemsData.items || []);
      setMatches(matchesData.matches || []);
      setNotifications(notifData.notifications || []);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  const openReportForm = (type: ReportType) => {
    setReportInitialType(type);
    setReportModalOpen(true);
  };

  const handleReportSuccess = async (result: {
    item: PublicItem;
    matchesFound: number;
    aiWarning: string | null;
  }) => {
    setReportModalOpen(false);
    await loadAllData();

    if (result.matchesFound > 0) {
      setBannerMessage({
        kind: result.aiWarning ? 'warning' : 'success',
        text: `Report ${result.item.id} saved. Found ${result.matchesFound} possible match${
          result.matchesFound > 1 ? 'es' : ''
        }!${result.aiWarning ? ` Note: ${result.aiWarning}` : ''}`,
        actionLabel: 'Inspect Matches',
        onAction: () => setActiveTab('matches'),
      });
    } else {
      setBannerMessage({
        kind: 'success',
        text: `Report ${result.item.id} ("${result.item.title}") is live and will alert you when a matching report arrives.`,
        actionLabel: 'Browse Items',
        onAction: () => setActiveTab('browse'),
      });
    }
  };

  const handleVerified = async (handoff: HandoffDetails) => {
    await loadAllData();
    setBannerMessage({
      kind: 'success',
      text: `Ownership verified for ${handoff.itemId} (${handoff.itemTitle}). Marked as Recovered.`,
    });
  };

  const handleMarkNotificationsRead = async () => {
    await fetch('/api/notifications/mark-read', { method: 'POST' });
    await loadAllData();
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter === 'lost' && (item.report_type !== 'lost' || item.status === 'recovered')) {
        return false;
      }
      if (statusFilter === 'found' && (item.report_type !== 'found' || item.status === 'recovered')) {
        return false;
      }
      if (statusFilter === 'recovered' && item.status !== 'recovered') {
        return false;
      }
      if (categoryFilter !== 'All' && item.category !== categoryFilter) {
        return false;
      }
      if (locationFilter !== 'All' && item.location !== locationFilter) {
        return false;
      }
      if (q) {
        const hay = `${item.id} ${item.title} ${item.description} ${item.location} ${item.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, searchQuery, statusFilter, categoryFilter, locationFilter]);

  const recentItems = useMemo(() => items.slice(0, 6), [items]);
  const topMatch = matches[0] || null;

  const statusLabel = (item: PublicItem) => {
    if (item.status === 'recovered') return { text: 'Recovered', cls: 'text-emerald-700 font-semibold' };
    if (item.status === 'matched') {
      return {
        text: `${item.report_type === 'lost' ? 'Lost' : 'Found'} · Match Found`,
        cls: 'text-blue-700 font-semibold',
      };
    }
    return {
      text: item.report_type === 'lost' ? 'Lost · Open' : 'Found · Open',
      cls: item.report_type === 'lost' ? 'text-amber-700 font-semibold' : 'text-slate-700 font-semibold',
    };
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones (Wordmark — Nav Links — Primary Action) */}
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="text-lg font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0 text-left hover:text-blue-700 transition-colors"
          >
            Lost &amp; Found Detective
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600" aria-label="Primary navigation">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'overview'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('browse')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'browse'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Browse Items
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('matches')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'matches'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              AI Matches · <span className="font-mono tabular-nums">{stats.totalMatches}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'notifications'
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              Notifications{stats.unreadNotifications > 0 ? ` · ${stats.unreadNotifications}` : ''}
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openReportForm('lost')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Report Item
            </button>
          </div>
        </div>

        {/* Mobile Compact Navigation Row */}
        <nav
          className="md:hidden border-t border-slate-200 px-3 py-1.5 flex items-center justify-between gap-1 overflow-x-auto bg-white"
          aria-label="Mobile navigation"
        >
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'browse', label: 'Browse' },
              { id: 'matches', label: `Matches (${stats.totalMatches})` },
              { id: 'notifications', label: `Alerts (${stats.unreadNotifications})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                activeTab === tab.id
                  ? 'bg-blue-50 text-blue-700 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {bannerMessage && (
          <div
            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
              bannerMessage.kind === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-2.5">
              {bannerMessage.kind === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{bannerMessage.text}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {bannerMessage.actionLabel && bannerMessage.onAction && (
                <button
                  type="button"
                  onClick={bannerMessage.onAction}
                  className="text-xs font-semibold underline hover:no-underline whitespace-nowrap"
                >
                  {bannerMessage.actionLabel}
                </button>
              )}
              <button
                type="button"
                onClick={() => setBannerMessage(null)}
                className="text-xs font-medium opacity-75 hover:opacity-100 whitespace-nowrap"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {loadError && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 flex items-center justify-between gap-4">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadAllData()}
              className="px-3 py-1.5 text-xs font-semibold bg-white border border-red-300 rounded-lg hover:bg-red-50"
            >
              Retry
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW DASHBOARD */}
        {activeTab === 'overview' && (
          <div className="space-y-8">
            {/* Hero Section */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 lg:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-5">
                <p className="text-xs font-semibold text-blue-700 tracking-wide">
                  Campus Recovery Platform · Private Ownership Verification
                </p>
                <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight leading-tight text-balance">
                  Lost &amp; Found Things
                </h1>
                <p className="text-base text-slate-600 max-w-2xl leading-relaxed">
                  Report a misplaced item or turn in something you found. Our two-stage detector combines transparent rule-based scoring with Gemini multimodal vision, while keeping contact details private behind ownership security questions.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => openReportForm('lost')}
                    className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                  >
                    Report Lost Item
                  </button>
                  <button
                    type="button"
                    onClick={() => openReportForm('found')}
                    className="px-5 py-2.5 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap"
                  >
                    Report Found Item
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('matches')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-semibold text-blue-700 hover:text-blue-800 transition-colors whitespace-nowrap"
                  >
                    Inspect AI Matches
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Right Column: Live Featured Match Preview */}
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-800">Top Active Match Candidate</span>
                  {topMatch && (
                    <span className="font-mono font-bold text-blue-700 tabular-nums">
                      {topMatch.combined_score}% Match
                    </span>
                  )}
                </div>
                {topMatch ? (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <div className="h-28 rounded-lg overflow-hidden border border-slate-200">
                          <ItemImage
                            src={topMatch.lost_item.image_url}
                            alt={topMatch.lost_item.title}
                            category={topMatch.lost_item.category}
                            className="w-full h-full"
                          />
                        </div>
                        <p className="text-xs font-medium text-amber-700 truncate">
                          Lost · {topMatch.lost_item.id}
                        </p>
                      </div>
                      <div className="space-y-1.5">
                        <div className="h-28 rounded-lg overflow-hidden border border-slate-200">
                          <ItemImage
                            src={topMatch.found_item.image_url}
                            alt={topMatch.found_item.title}
                            category={topMatch.found_item.category}
                            className="w-full h-full"
                          />
                        </div>
                        <p className="text-xs font-medium text-blue-700 truncate">
                          Found · {topMatch.found_item.id}
                        </p>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {topMatch.lost_item.title}
                      </p>
                      <p className="text-xs text-slate-600">
                        {topMatch.found_item.location} ·{' '}
                        {topMatch.match_source === 'gemini_ai_hybrid'
                          ? 'Verified by Gemini AI + Rules'
                          : 'Rule-based match ready for Gemini AI'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setActiveTab('matches')}
                        className="flex-1 py-2 px-3 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors"
                      >
                        Compare Details
                      </button>
                      <button
                        type="button"
                        onClick={() => setVerifyTarget({ item: topMatch.found_item, matchId: topMatch.id })}
                        className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
                      >
                        Verify Ownership
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-slate-500 py-8 text-center">
                    No active matches right now. Report a lost or found item to begin scanning.
                  </p>
                )}
              </div>
            </section>

            {/* Full-Width 4-Column KPI Strip */}
            <section aria-label="Campus recovery metrics" className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs font-medium text-slate-500">Active Lost Reports</p>
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                  {loading ? '—' : stats.activeLost}
                </p>
                <p className="text-xs text-amber-700 mt-1">Searching for owners</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs font-medium text-slate-500">Active Found Reports</p>
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                  {loading ? '—' : stats.activeFound}
                </p>
                <p className="text-xs text-blue-700 mt-1">Waiting at campus desks</p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs font-medium text-slate-500">Candidate Matches</p>
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 mt-1.5">
                  {loading ? '—' : stats.totalMatches}
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  <span className="font-mono tabular-nums">{stats.aiVerifiedMatches}</span> Gemini AI analyzed
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-5">
                <p className="text-xs font-medium text-slate-500">Items Recovered</p>
                <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums text-emerald-700 mt-1.5">
                  {loading ? '—' : stats.recoveredItems}
                </p>
                <p className="text-xs text-emerald-700 mt-1">Verified via private check</p>
              </div>
            </section>

            {/* Recent Campus Reports */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Recent Campus Reports</h2>
                  <p className="text-sm text-slate-500">
                    Latest lost, found, and recovered items across campus buildings.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('browse')}
                  className="text-sm font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  View all ({items.length})
                </button>
              </div>

              {loading ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="bg-white border border-slate-200 rounded-xl h-80 animate-pulse" />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                  {recentItems.map((item) => {
                    const st = statusLabel(item);
                    return (
                      <article
                        key={item.id}
                        className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                      >
                        <ItemImage
                          src={item.image_url}
                          alt={item.title}
                          category={item.category}
                          className="w-full h-44"
                        />
                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span className={st.cls}>{st.text}</span>
                              <span className="font-mono text-slate-500 tabular-nums">{item.id}</span>
                            </div>
                            <h3 className="text-base font-bold text-slate-900 leading-snug">
                              {item.title}
                            </h3>
                            <p className="text-xs text-slate-500">
                              {item.category} · {item.location} ·{' '}
                              <span className="font-mono tabular-nums">{item.date_occurred}</span>
                            </p>
                            <p className="text-sm text-slate-600 line-clamp-2">{item.description}</p>
                          </div>

                          <button
                            type="button"
                            onClick={() => setVerifyTarget({ item })}
                            className="w-full py-2 px-3 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors inline-flex items-center justify-center gap-1.5"
                          >
                            <ShieldCheck className="w-3.5 h-3.5 text-blue-700" />
                            {item.status === 'recovered' ? 'View Recovery Record' : 'Inspect & Verify Ownership'}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* TAB 2: BROWSE, SEARCH & FILTER ITEMS */}
        {activeTab === 'browse' && (
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Campus Item Directory</h2>
                <p className="text-sm text-slate-500">
                  Search and filter by status, category, or building. Private answers and reporter contacts remain hidden.
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-lg self-start">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'grid' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                  aria-label="Grid view"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-md transition-colors ${
                    viewMode === 'table' ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:text-slate-900'
                  }`}
                  aria-label="Table view"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Search + Filter Controls */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-5 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search item name, keyword, ID, or location..."
                    className="w-full pl-10 pr-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div className="md:col-span-3 flex items-center gap-2">
                  <Filter className="w-4 h-4 text-slate-400 shrink-0 hidden sm:block" />
                  <select
                    aria-label="Filter by category"
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="All">All Categories</option>
                    {ITEM_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-4">
                  <select
                    aria-label="Filter by campus location"
                    value={locationFilter}
                    onChange={(e) => setLocationFilter(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="All">All Campus Locations</option>
                    {CAMPUS_LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'All' },
                      { id: 'lost', label: 'Lost' },
                      { id: 'found', label: 'Found' },
                      { id: 'recovered', label: 'Recovered' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        statusFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-sm font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <p className="text-xs text-slate-500 font-mono tabular-nums">
                  Showing {filteredItems.length} of {items.length} reports
                </p>
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                <p className="text-base font-semibold text-slate-900">No items match your current filters</p>
                <p className="text-sm text-slate-500">
                  Try clearing your search keyword or switching category/location filters.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setStatusFilter('all');
                    setCategoryFilter('All');
                    setLocationFilter('All');
                  }}
                  className="px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
                >
                  Reset Filters
                </button>
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {filteredItems.map((item) => {
                  const st = statusLabel(item);
                  return (
                    <article
                      key={item.id}
                      className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                    >
                      <ItemImage
                        src={item.image_url}
                        alt={item.title}
                        category={item.category}
                        className="w-full h-44"
                      />
                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className={st.cls}>{st.text}</span>
                            <span className="font-mono text-slate-500 tabular-nums">{item.id}</span>
                          </div>
                          <h3 className="text-base font-bold text-slate-900 leading-snug">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {item.category} · {item.location} ·{' '}
                            <span className="font-mono tabular-nums">{item.date_occurred}</span>
                          </p>
                          <p className="text-sm text-slate-600 line-clamp-2">{item.description}</p>
                        </div>

                        <button
                          type="button"
                          onClick={() => setVerifyTarget({ item })}
                          className="w-full py-2 px-3 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors"
                        >
                          {item.status === 'recovered' ? 'View Record' : 'Inspect & Verify Ownership'}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="py-3 px-4">ID</th>
                      <th className="py-3 px-4">Item</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Location</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {filteredItems.map((item) => {
                      const st = statusLabel(item);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {item.id}
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-900 max-w-xs truncate">
                            {item.title}
                          </td>
                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{item.category}</td>
                          <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{item.location}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {item.date_occurred}
                          </td>
                          <td className={`py-3 px-4 text-xs whitespace-nowrap ${st.cls}`}>{st.text}</td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setVerifyTarget({ item })}
                              className="text-xs font-semibold text-blue-700 hover:underline"
                            >
                              {item.status === 'recovered' ? 'Details' : 'Verify'}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: AI MATCHES */}
        {activeTab === 'matches' && (
          <MatchesView
            matches={matches}
            onRefreshMatches={loadAllData}
            onOpenVerify={(item, matchId) => setVerifyTarget({ item, matchId })}
          />
        )}

        {/* TAB 4: NOTIFICATIONS */}
        {activeTab === 'notifications' && (
          <section className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Match &amp; Recovery Notifications</h2>
                <p className="text-sm text-slate-500">
                  Real-time alerts generated whenever the matcher links a candidate pair or verifies ownership.
                </p>
              </div>
              {stats.unreadNotifications > 0 && (
                <button
                  type="button"
                  onClick={handleMarkNotificationsRead}
                  className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 self-start sm:self-auto whitespace-nowrap"
                >
                  Mark All as Read
                </button>
              )}
            </div>

            {notifications.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
                <Bell className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-base font-semibold text-slate-900">No notifications yet</p>
                <p className="text-sm text-slate-500">
                  Alerts appear here when a new lost/found report triggers a possible match.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      n.is_read === 0 ? 'bg-blue-50/40' : ''
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-900">{n.title}</span>
                        {n.is_read === 0 && (
                          <span className="font-semibold text-blue-700">· Unread</span>
                        )}
                        <span className="text-slate-400">·</span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {n.created_at.slice(0, 10)}
                        </span>
                      </div>
                      <p className="text-sm text-slate-600">{n.message}</p>
                    </div>

                    {n.related_item_id && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = items.find((it) => it.id === n.related_item_id);
                          if (target) {
                            setVerifyTarget({ item: target });
                          } else {
                            setActiveTab('matches');
                          }
                        }}
                        className="px-3.5 py-2 text-xs font-semibold text-blue-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shrink-0 self-start sm:self-auto whitespace-nowrap"
                      >
                        Inspect {n.related_item_id}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <span>Lost &amp; Found Detective · Campus Item Recovery Platform</span>
          <span>SQLite Persistence · Gemini Multimodal Matching · Private Ownership Checks</span>
        </div>
      </footer>

      <ReportModal
        key={reportInitialType + String(reportModalOpen)}
        initialType={reportInitialType}
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        onSuccess={handleReportSuccess}
      />

      <VerifyModal
        key={verifyTarget ? `${verifyTarget.item.id}-${verifyTarget.matchId ?? 'direct'}` : 'closed'}
        item={verifyTarget?.item ?? null}
        matchId={verifyTarget?.matchId}
        onClose={() => setVerifyTarget(null)}
        onVerified={handleVerified}
      />
    </div>
  );
}
