import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, Lock, ScanSearch, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { CAMPUS_LOCATIONS, ITEM_CATEGORIES, type PublicItem, type ReportType } from '../types';

interface ReportModalProps {
  initialType: ReportType;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (result: { item: PublicItem; matchesFound: number; aiWarning: string | null }) => void;
}

async function resizeImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxDim = 1100;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function ReportModal({ initialType, isOpen, onClose, onSuccess }: ReportModalProps) {
  const [reportType, setReportType] = useState<ReportType>(initialType);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [location, setLocation] = useState<string>(CAMPUS_LOCATIONS[0]);
  const [dateOccurred, setDateOccurred] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [reporterName, setReporterName] = useState('');
  const [reporterContact, setReporterContact] = useState('');
  const [verificationQuestion, setVerificationQuestion] = useState('');
  const [verificationAnswer, setVerificationAnswer] = useState('');
  const [runAiOnTopMatch, setRunAiOnTopMatch] = useState(true);

  const [aiAnalyzingPhoto, setAiAnalyzingPhoto] = useState(false);
  const [aiPhotoMessage, setAiPhotoMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setAiPhotoMessage(null);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Please upload a JPEG, PNG, or WebP image.');
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      setImageDataUrl(dataUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load image.');
    }
  };

  const handleAnalyzePhoto = async () => {
    if (!imageDataUrl) return;
    setAiAnalyzingPhoto(true);
    setError(null);
    setAiPhotoMessage(null);
    try {
      const res = await fetch('/api/ai/analyze-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_data_url: imageDataUrl }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Gemini AI photo analysis failed.');
      }
      const { analysis } = data;
      setTitle(analysis.suggestedTitle || '');
      setCategory(analysis.suggestedCategory || ITEM_CATEGORIES[0]);
      setDescription(analysis.suggestedDescription || '');
      if (!verificationQuestion.trim() && analysis.suggestedVerificationQuestion) {
        setVerificationQuestion(analysis.suggestedVerificationQuestion);
      }
      setAiPhotoMessage('Gemini AI inspected your photo and pre-filled item details. Review before submitting.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not analyze photo with Gemini AI.');
    } finally {
      setAiAnalyzingPhoto(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (title.trim().length < 3) {
      setError('Please enter an item name (at least 3 characters).');
      return;
    }
    if (description.trim().length < 10) {
      setError('Please add a clear description (at least 10 characters) so matching is accurate.');
      return;
    }
    if (reporterName.trim().length < 2 || reporterContact.trim().length < 5) {
      setError('Please enter your name and campus email/phone (stored privately).');
      return;
    }
    if (verificationQuestion.trim().length < 6 || verificationAnswer.trim().length < 2) {
      setError('Please enter both a private ownership question and its secret answer.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          report_type: reportType,
          title: title.trim(),
          category,
          description: description.trim(),
          location,
          date_occurred: dateOccurred,
          image_data_url: imageDataUrl,
          reporter_name: reporterName.trim(),
          reporter_contact: reporterContact.trim(),
          verification_question: verificationQuestion.trim(),
          verification_answer: verificationAnswer.trim(),
          run_ai_on_top_match: runAiOnTopMatch,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit item report.');
      }
      onSuccess(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[92vh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
          <div>
            <h2 id="report-modal-title" className="text-lg font-bold text-slate-900">
              {reportType === 'lost' ? 'Report a Lost Item' : 'Report a Found Item'}
            </h2>
            <p className="text-xs text-slate-500">
              Automatically scanned against campus reports using rule-based and Gemini AI matching.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            aria-label="Close report form"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Lost / Found Mode Toggle */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setReportType('lost')}
              className={`py-2 px-4 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                reportType === 'lost'
                  ? 'bg-white text-amber-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              I Lost Something
            </button>
            <button
              type="button"
              onClick={() => setReportType('found')}
              className={`py-2 px-4 text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                reportType === 'found'
                  ? 'bg-white text-blue-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              I Found Something
            </button>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-red-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Photo Upload + Gemini Photo Auto-Fill */}
          <div>
            <label className="block text-sm font-medium text-slate-800 mb-1.5">
              Item Photo (Optional, Recommended for AI Visual Matching)
            </label>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <label className="flex-1 w-full flex flex-col items-center justify-center border border-dashed border-slate-300 rounded-lg p-4 bg-slate-50 hover:bg-slate-100/70 transition-colors cursor-pointer">
                <Camera className="w-6 h-6 text-slate-500 mb-1.5" />
                <span className="text-sm font-medium text-slate-700">
                  {imageDataUrl ? 'Change uploaded photo' : 'Upload JPEG, PNG, or WebP'}
                </span>
                <span className="text-xs text-slate-500 mt-0.5">Max 5 MB · Resized cleanly</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>

              {imageDataUrl && (
                <div className="w-full sm:w-44 shrink-0 space-y-2">
                  <img
                    src={imageDataUrl}
                    alt="Uploaded item preview"
                    className="w-full h-28 object-cover rounded-lg border border-slate-200"
                  />
                  <button
                    type="button"
                    onClick={handleAnalyzePhoto}
                    disabled={aiAnalyzingPhoto}
                    className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <ScanSearch className="w-3.5 h-3.5" />
                    {aiAnalyzingPhoto ? 'Analyzing...' : 'Gemini AI Auto-Fill'}
                  </button>
                </div>
              )}
            </div>

            {aiPhotoMessage && (
              <div className="mt-2 flex items-center gap-2 text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{aiPhotoMessage}</span>
              </div>
            )}
          </div>

          {/* Item Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="item-title" className="block text-sm font-medium text-slate-800 mb-1">
                Item Name
              </label>
              <input
                id="item-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Blue Hydro Flask Bottle or Casio Calculator"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="item-category" className="block text-sm font-medium text-slate-800 mb-1">
                Category
              </label>
              <select
                id="item-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {ITEM_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="item-location" className="block text-sm font-medium text-slate-800 mb-1">
                Campus Location
              </label>
              <select
                id="item-location"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {CAMPUS_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="item-date" className="block text-sm font-medium text-slate-800 mb-1">
                Date {reportType === 'lost' ? 'Lost' : 'Found'}
              </label>
              <input
                id="item-date"
                type="date"
                required
                value={dateOccurred}
                onChange={(e) => setDateOccurred(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="item-desc" className="block text-sm font-medium text-slate-800 mb-1">
                Detailed Description
              </label>
              <textarea
                id="item-desc"
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mention color, brand, scratches, stickers, or nearby classroom landmarks..."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          {/* Private Verification & Contact Section */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex items-start gap-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <Lock className="w-4 h-4 text-slate-700 shrink-0 mt-0.5" />
              <span>
                <strong>Privacy Protection:</strong> Your contact info and secret verification answer are hashed/stored privately on the server and are <strong>never displayed publicly</strong>. Contact info is only unlocked after a claimant answers your question correctly.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reporter-name" className="block text-sm font-medium text-slate-800 mb-1">
                  Your Name (Private)
                </label>
                <input
                  id="reporter-name"
                  type="text"
                  required
                  value={reporterName}
                  onChange={(e) => setReporterName(e.target.value)}
                  placeholder="e.g., Sameera D."
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="reporter-contact" className="block text-sm font-medium text-slate-800 mb-1">
                  Campus Email or Phone (Private)
                </label>
                <input
                  id="reporter-contact"
                  type="text"
                  required
                  value={reporterContact}
                  onChange={(e) => setReporterContact(e.target.value)}
                  placeholder="e.g., student@campus.edu"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="verify-q" className="block text-sm font-medium text-slate-800 mb-1">
                  Ownership Verification Question (Shown to Claimants)
                </label>
                <input
                  id="verify-q"
                  type="text"
                  required
                  value={verificationQuestion}
                  onChange={(e) => setVerificationQuestion(e.target.value)}
                  placeholder="e.g., What initials are written on the inside flap?"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="verify-a" className="block text-sm font-medium text-slate-800 mb-1">
                  Secret Answer (Never Shown Publicly)
                </label>
                <input
                  id="verify-a"
                  type="text"
                  required
                  value={verificationAnswer}
                  onChange={(e) => setVerificationAnswer(e.target.value)}
                  placeholder="e.g., S.D. 2026"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={runAiOnTopMatch}
              onChange={(e) => setRunAiOnTopMatch(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
            />
            <span>Run Gemini AI multimodal comparison on the top candidate match immediately</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Submitting & Scanning...' : `Submit ${reportType === 'lost' ? 'Lost' : 'Found'} Report`}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
