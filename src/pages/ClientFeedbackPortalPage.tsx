import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, Lock, Loader2, AlertCircle } from 'lucide-react';
import { getPublicFeedbackPortal, submitExternalClientFeedback } from '../lib/firestoreService';
import type { FeedbackPortal } from '../types/project';

export function ClientFeedbackPortalPage() {
  const { portalId } = useParams<{ portalId: string }>();
  const [portal, setPortal] = useState<FeedbackPortal | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accessCode, setAccessCode] = useState('');
  const [clientLabel, setClientLabel] = useState('');
  const [rawFeedback, setRawFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    async function load() {
      if (!portalId) return;
      setLoading(true);
      try {
        const p = await getPublicFeedbackPortal(portalId);
        if (!p || !p.active) {
          setLoadError('This feedback link is inactive or no longer available.');
        } else {
          setPortal(p);
          setClientLabel(p.clientName || '');
        }
      } catch {
        setLoadError('This feedback link is unavailable or requires an active invitation.');
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [portalId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!portal || !portalId) return;
    if (!accessCode.trim() || !clientLabel.trim() || !rawFeedback.trim()) {
      setSubmitError('Please fill in your name, the access code, and your feedback.');
      return;
    }

    setSubmitting(true);
    setSubmitError(null);
    try {
      await submitExternalClientFeedback({
        portalId,
        projectId: portal.projectId,
        accessCode: accessCode.trim().toUpperCase(),
        clientLabel: clientLabel.trim(),
        rawFeedback: rawFeedback.trim(),
      });
      setSubmitted(true);
      setRawFeedback('');
    } catch {
      setSubmitError(
        'Submission rejected. Please check that your Access Code matches the code shared by your freelancer.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] py-12 px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <span className="font-display text-lg font-bold text-slate-900">BriefReady</span>
          <span className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#1E40AF]" />
            Access-Controlled Client Portal
          </span>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Loading project feedback portal...
          </div>
        ) : loadError || !portal ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm font-medium text-slate-900">Portal Unavailable</p>
            <p className="mt-1 text-xs text-slate-500">{loadError}</p>
          </div>
        ) : submitted ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-3">
            <CheckCircle2 className="w-10 h-10 text-[#16A34A] mx-auto" />
            <h1 className="font-display text-xl font-bold text-slate-900">
              Feedback Received
            </h1>
            <p className="text-sm text-slate-600">
              Your feedback for <span className="font-medium">{portal.projectTitle}</span> has been submitted for scope review.
            </p>
            <button
              type="button"
              onClick={() => setSubmitted(false)}
              className="mt-2 px-4 py-2 text-xs font-medium text-[#1E40AF] hover:underline"
            >
              Submit another item
            </button>
          </div>
        ) : (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h1 className="font-display text-2xl font-bold text-slate-900">
                {portal.projectTitle}
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">{portal.approvedSummary}</p>
              {portal.deliverablesList.length > 0 && (
                <div className="pt-3 border-t border-slate-100">
                  <div className="text-xs font-semibold text-slate-900 mb-2">
                    Approved Deliverables Reference
                  </div>
                  <ul className="list-disc pl-5 space-y-1 text-xs text-slate-600">
                    {portal.deliverablesList.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <form
              onSubmit={handleSubmit}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Submit Project Feedback
              </h2>

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Your Name
                  </label>
                  <input
                    type="text"
                    value={clientLabel}
                    onChange={(e) => setClientLabel(e.target.value)}
                    required
                    className="w-full px-3 py-2 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Access Code
                  </label>
                  <input
                    type="text"
                    value={accessCode}
                    onChange={(e) => setAccessCode(e.target.value)}
                    placeholder="Enter 8-character code"
                    required
                    className="w-full px-3 py-2 text-sm font-mono uppercase bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Feedback or Change Request
                </label>
                <textarea
                  value={rawFeedback}
                  onChange={(e) => setRawFeedback(e.target.value)}
                  rows={5}
                  required
                  placeholder="Describe any edits, bugs, questions, or new requests..."
                  className="w-full p-3.5 text-sm bg-[#F8FAFC] border border-slate-300 rounded-lg focus:outline-none focus:border-[#1E40AF]"
                />
              </div>

              {submitError && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-[#1E40AF] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-lg"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{submitting ? 'Submitting...' : 'Submit Feedback'}</span>
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
