import { useState } from 'react';
import { AlertCircle, CheckCircle2, RefreshCw, ScanSearch, ShieldCheck, XCircle } from 'lucide-react';
import { type MatchPair, type PublicItem } from '../types';
import { ItemImage } from './ItemImage';

interface MatchesViewProps {
  matches: MatchPair[];
  onRefreshMatches: () => Promise<void>;
  onOpenVerify: (item: PublicItem, matchId: number) => void;
}

export function MatchesView({ matches, onRefreshMatches, onOpenVerify }: MatchesViewProps) {
  const [analyzingId, setAnalyzingId] = useState<number | null>(null);
  const [scanningAll, setScanningAll] = useState(false);
  const [errorByMatch, setErrorByMatch] = useState<Record<number, string>>({});

  const handleRunAiComparison = async (matchId: number) => {
    setAnalyzingId(matchId);
    setErrorByMatch((prev) => {
      const next = { ...prev };
      delete next[matchId];
      return next;
    });
    try {
      const res = await fetch(`/api/matches/${matchId}/ai-analyze`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gemini AI comparison failed.');
      }
      await onRefreshMatches();
    } catch (err) {
      setErrorByMatch((prev) => ({
        ...prev,
        [matchId]: err instanceof Error ? err.message : 'Unable to run Gemini AI analysis.',
      }));
    } finally {
      setAnalyzingId(null);
    }
  };

  const handleDismiss = async (matchId: number) => {
    await fetch(`/api/matches/${matchId}/dismiss`, { method: 'POST' });
    await onRefreshMatches();
  };

  const handleScanAll = async () => {
    setScanningAll(true);
    try {
      await fetch('/api/matches/run-rule-scan', { method: 'POST' });
      await onRefreshMatches();
    } finally {
      setScanningAll(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-slate-900">
            Lost &amp; Found Match Candidates
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Basic rule-based scoring compares category, location, date, and keywords. Run Gemini AI for real multimodal image and text verification.
          </p>
        </div>
        <button
          type="button"
          onClick={handleScanAll}
          disabled={scanningAll}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-4 h-4 ${scanningAll ? 'animate-spin' : ''}`} />
          {scanningAll ? 'Scanning...' : 'Re-Scan Rule Matches'}
        </button>
      </div>

      {matches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-base font-semibold text-slate-900">No active candidate matches yet</p>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Report a new lost or found item or click Re-Scan Rule Matches to evaluate open campus reports.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {matches.map((pair) => {
            const isAiVerified = pair.match_source === 'gemini_ai_hybrid' && pair.ai_score !== null;
            const errMessage = errorByMatch[pair.id];

            return (
              <article
                key={pair.id}
                className="bg-white border border-slate-200 rounded-xl overflow-hidden"
              >
                {/* Header Summary Row */}
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      Match #{pair.id}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span className="font-semibold text-slate-700">
                      {isAiVerified ? 'Gemini AI + Rule Hybrid' : 'Rule-Based Match Only'}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span
                      className={
                        pair.status === 'verified'
                          ? 'font-semibold text-emerald-700'
                          : 'font-semibold text-blue-700'
                      }
                    >
                      {pair.status === 'verified' ? 'Verified & Recovered' : 'Awaiting Verification'}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs font-mono tabular-nums">
                    <span className="text-slate-600">
                      Rule Score: <strong className="text-slate-900">{pair.rule_score}%</strong>
                    </span>
                    {pair.ai_score !== null && (
                      <span className="text-blue-700">
                        Gemini AI: <strong>{pair.ai_score}%</strong>
                      </span>
                    )}
                    <span className="text-sm font-bold text-slate-900">
                      Overall {pair.combined_score}%
                    </span>
                  </div>
                </div>

                {/* Side-by-Side Comparison */}
                <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* Lost Item */}
                  <div className="flex gap-4 items-start">
                    <div className="w-28 h-24 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                      <ItemImage
                        src={pair.lost_item.image_url}
                        alt={pair.lost_item.title}
                        category={pair.lost_item.category}
                        className="w-full h-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-semibold text-amber-700">
                        Lost Report · <span className="font-mono">{pair.lost_item.id}</span>
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {pair.lost_item.title}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {pair.lost_item.location} · <span className="font-mono tabular-nums">{pair.lost_item.date_occurred}</span>
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {pair.lost_item.description}
                      </p>
                    </div>
                  </div>

                  {/* Found Item */}
                  <div className="flex gap-4 items-start pt-4 lg:pt-0 border-t lg:border-t-0 lg:border-l border-slate-200 lg:pl-5">
                    <div className="w-28 h-24 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                      <ItemImage
                        src={pair.found_item.image_url}
                        alt={pair.found_item.title}
                        category={pair.found_item.category}
                        className="w-full h-full"
                      />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="text-xs font-semibold text-blue-700">
                        Found Report · <span className="font-mono">{pair.found_item.id}</span>
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {pair.found_item.title}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {pair.found_item.location} · <span className="font-mono tabular-nums">{pair.found_item.date_occurred}</span>
                      </p>
                      <p className="text-xs text-slate-600 line-clamp-2">
                        {pair.found_item.description}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Deterministic vs Real AI Breakdown */}
                <div className="px-5 pb-5 space-y-3">
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums">
                    <span className="font-sans font-semibold text-slate-700">Rule Breakdown:</span>
                    <span>Category +{pair.rule_breakdown.category ?? 0}</span>
                    <span>·</span>
                    <span>Location +{pair.rule_breakdown.location ?? 0}</span>
                    <span>·</span>
                    <span>Date +{pair.rule_breakdown.dateProximity ?? 0}</span>
                    <span>·</span>
                    <span>Keywords +{pair.rule_breakdown.keywords ?? 0}</span>
                    {pair.rule_breakdown.matchedKeywords && pair.rule_breakdown.matchedKeywords.length > 0 && (
                      <>
                        <span>·</span>
                        <span className="font-sans text-slate-500">
                          Shared words: {pair.rule_breakdown.matchedKeywords.join(', ')}
                        </span>
                      </>
                    )}
                  </div>

                  {pair.ai_details && (
                    <div className="bg-blue-50/70 border border-blue-200 rounded-lg p-4 space-y-2.5">
                      <div className="flex items-center gap-2 text-xs font-semibold text-blue-900">
                        <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                        <span>Gemini Multimodal Visual &amp; Text Evaluation</span>
                      </div>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {pair.ai_details.reasoning}
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                        {pair.ai_details.keySimilarities?.length > 0 && (
                          <div>
                            <p className="font-semibold text-emerald-800 mb-1">Observed Similarities</p>
                            <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                              {pair.ai_details.keySimilarities.map((sim, idx) => (
                                <li key={idx}>{sim}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {pair.ai_details.keyDifferences?.length > 0 && (
                          <div>
                            <p className="font-semibold text-amber-800 mb-1">Notes / Differences</p>
                            <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                              {pair.ai_details.keyDifferences.map((diff, idx) => (
                                <li key={idx}>{diff}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                      {pair.suggested_check && (
                        <p className="text-xs text-slate-700 pt-1 border-t border-blue-200/70">
                          <strong>Suggested Handoff Check:</strong> {pair.suggested_check}
                        </p>
                      )}
                    </div>
                  )}

                  {errMessage && (
                    <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                      <span>{errMessage}</span>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => handleDismiss(pair.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Not a Match
                    </button>

                    <button
                      type="button"
                      onClick={() => handleRunAiComparison(pair.id)}
                      disabled={analyzingId === pair.id}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <ScanSearch className="w-3.5 h-3.5" />
                      {analyzingId === pair.id
                        ? 'Running Gemini Vision...'
                        : isAiVerified
                        ? 'Re-Run Gemini AI Match'
                        : 'Run Gemini AI Visual Match'}
                    </button>

                    {pair.status !== 'verified' && (
                      <button
                        type="button"
                        onClick={() => onOpenVerify(pair.found_item, pair.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Verify Ownership
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
