import { useState, type FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Lock, ShieldCheck, X } from 'lucide-react';
import { type HandoffDetails, type PublicItem } from '../types';
import { ItemImage } from './ItemImage';

interface VerifyModalProps {
  item: PublicItem | null;
  matchId?: number;
  onClose: () => void;
  onVerified: (handoff: HandoffDetails) => void;
}

export function VerifyModal({ item, matchId, onClose, onVerified }: VerifyModalProps) {
  const [claimantName, setClaimantName] = useState('');
  const [claimantContact, setClaimantContact] = useState('');
  const [answer, setAnswer] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<HandoffDetails | null>(null);

  if (!item) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch(`/api/items/${item.id}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          claimant_name: claimantName.trim(),
          claimant_contact: claimantContact.trim(),
          answer: answer.trim(),
          match_id: matchId,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Verification failed.');
      }
      setHandoff(data.handoff);
      onVerified(data.handoff);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify ownership.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="verify-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <div>
            <p className="text-xs font-mono text-slate-500">
              {item.id} · {item.report_type === 'lost' ? 'Lost Report' : 'Found Report'}
            </p>
            <h2 id="verify-modal-title" className="text-lg font-bold text-slate-900">
              {item.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Close item details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="rounded-lg overflow-hidden border border-slate-200">
            <ItemImage
              src={item.image_url}
              alt={item.title}
              category={item.category}
              className="w-full h-56"
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
              <span>{item.category}</span>
              <span aria-hidden="true">·</span>
              <span>{item.location}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{item.date_occurred}</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  item.status === 'recovered'
                    ? 'font-semibold text-emerald-700'
                    : item.status === 'matched'
                    ? 'font-semibold text-blue-700'
                    : 'font-semibold text-amber-700'
                }
              >
                {item.status === 'recovered'
                  ? 'Recovered'
                  : item.status === 'matched'
                  ? 'Match Found'
                  : 'Open'}
              </span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{item.description}</p>
          </div>

          {handoff ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>Ownership Verified — Private Handoff Unlocked</span>
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                This item has been marked as <strong>Recovered</strong>. Contact the reporter directly below to coordinate pickup at {handoff.location}.
              </p>
              <div className="bg-white border border-emerald-200 rounded-lg p-3.5 space-y-1 text-sm">
                <p className="text-slate-900">
                  <span className="text-slate-500">Reporter:</span>{' '}
                  <strong>{handoff.reporterName}</strong>
                </p>
                <p className="text-slate-900 font-mono text-xs sm:text-sm">
                  <span className="text-slate-500 font-sans">Contact:</span>{' '}
                  <strong>{handoff.reporterContact}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-2.5 text-sm font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors"
              >
                Done
              </button>
            </div>
          ) : item.status === 'recovered' ? (
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600 flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
              <span>This item has already been verified and returned to its owner.</span>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 text-blue-700 mt-0.5 shrink-0" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Private Ownership Verification
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Answer the private question below to confirm ownership and unlock contact details.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
                <p className="text-xs font-medium text-slate-500 mb-1">Security Question</p>
                <p className="text-sm font-semibold text-slate-900">{item.verification_question}</p>
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="claimant-name" className="block text-xs font-medium text-slate-700 mb-1">
                    Your Full Name
                  </label>
                  <input
                    id="claimant-name"
                    type="text"
                    required
                    value={claimantName}
                    onChange={(e) => setClaimantName(e.target.value)}
                    placeholder="e.g., Alex Kumar"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label htmlFor="claimant-contact" className="block text-xs font-medium text-slate-700 mb-1">
                    Your Campus Email / Phone
                  </label>
                  <input
                    id="claimant-contact"
                    type="text"
                    required
                    value={claimantContact}
                    onChange={(e) => setClaimantContact(e.target.value)}
                    placeholder="e.g., alex.k@campus.edu"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="claimant-answer" className="block text-xs font-medium text-slate-700 mb-1">
                  Your Answer (Case-Insensitive)
                </label>
                <input
                  id="claimant-answer"
                  type="text"
                  required
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  placeholder="Enter the exact detail..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
                >
                  {submitting ? 'Checking Answer...' : 'Verify & Unlock Contact'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
