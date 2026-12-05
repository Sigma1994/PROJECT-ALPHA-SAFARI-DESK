import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  Link2,
  Lock,
  LogIn,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  createTripRequest,
  loadShareableQuotes,
  loadTripRequests,
  updateTripRequestStatus,
} from '../lib/firestoreStore';
import type {
  NotificationChannelStatus,
  NotificationDispatchResult,
  NotificationEventType,
  ShareableQuoteRecord,
  TripRequestRecord,
} from '../types/booking';

interface IntakeQuotesPageProps {
  onConvertRequestToItinerary: (req: TripRequestRecord) => Promise<void>;
  onOpenQuotePreview: (quote: ShareableQuoteRecord) => void;
  notificationStatus: NotificationChannelStatus | null;
}

interface ShareableQuoteViewProps {
  quote: ShareableQuoteRecord;
  loading?: boolean;
  error?: string;
  onExitQuoteView?: () => void;
}

function formatQuoteDateRange(startIso: string, endIso: string): string {
  const s = Date.parse(startIso);
  const e = Date.parse(endIso);
  if (Number.isNaN(s) || Number.isNaN(e)) return `${startIso} -> ${endIso}`;
  const sDate = new Date(s + 3 * 3600 * 1000);
  const eDate = new Date(e + 3 * 3600 * 1000);
  const fmt = (d: Date) =>
    `${d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${String(d.getUTCDate()).padStart(2, '0')} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  return `${fmt(sDate)} -> ${fmt(eDate)} EAT`;
}

export function ShareableQuoteView({
  quote,
  loading = false,
  error,
  onExitQuoteView,
}: ShareableQuoteViewProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (loading) {
    return (
      <main className="flex-1 w-full max-w-[1000px] mx-auto px-4 lg:px-8 py-12 text-center text-xs text-[#94A3B8]">
        Loading verified client safari quote...
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex-1 w-full max-w-[1000px] mx-auto px-4 lg:px-8 py-12">
        <div className="exec-card rounded-lg p-8 text-center space-y-4">
          <div className="text-sm font-bold text-[#F43F5E]">Quote Unavailable</div>
          <p className="text-xs text-[#94A3B8]">{error}</p>
          {onExitQuoteView && (
            <button
              type="button"
              onClick={onExitQuoteView}
              className="h-8 px-4 rounded-md bg-[#F59E0B] text-[#090B10] text-xs font-semibold cursor-pointer"
            >
              Return to Safari Desk
            </button>
          )}
        </div>
      </main>
    );
  }

  const balanceDue = Math.max(0, quote.requiredDepositUsd - quote.depositPaidUsd);
  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?quote=${encodeURIComponent(quote.quoteId)}`
      : `?quote=${quote.quoteId}`;

  const copyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <main className="flex-1 w-full max-w-[1040px] mx-auto px-4 lg:px-8 py-8 space-y-6">
      <div className="exec-card rounded-lg p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono font-semibold text-[#FBBF24]">{quote.quoteId}</span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                  quote.status === 'VERIFIED'
                    ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                    : quote.status === 'ROLLED_BACK'
                      ? 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                      : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30'
                }`}
              >
                {quote.status === 'VERIFIED' ? 'VERIFIED ITINERARY' : quote.status}
              </span>
            </div>
            <h1 className="text-xl font-bold text-[#F8FAFC] tracking-tight">{quote.title}</h1>
            <p className="text-xs text-[#94A3B8]">
              Prepared for <strong className="text-[#F8FAFC]">{quote.clientLabel}</strong> · Run{' '}
              <span className="font-mono text-[#F8FAFC]">{quote.runId}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copyShareUrl()}
              className="h-8 px-3 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs font-medium text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedUrl ? 'Link Copied' : 'Copy Share Link'}
            </button>
            {onExitQuoteView && (
              <button
                type="button"
                onClick={onExitQuoteView}
                className="h-8 px-3 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] text-xs font-semibold cursor-pointer"
              >
                Back to Workbench
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5 text-xs">
          <div className="p-4 exec-inset rounded-md space-y-1">
            <div className="text-[#94A3B8]">Total Package Value</div>
            <div className="text-lg font-bold font-mono text-[#F8FAFC] tabular-nums">
              ${quote.totalRateUsd.toLocaleString()}
            </div>
          </div>
          <div className="p-4 exec-inset rounded-md space-y-1">
            <div className="text-[#94A3B8]">Required Lock Deposit</div>
            <div className="text-lg font-bold font-mono text-[#FBBF24] tabular-nums">
              ${quote.requiredDepositUsd.toLocaleString()}
            </div>
          </div>
          <div className="p-4 exec-inset rounded-md space-y-1">
            <div className="text-[#94A3B8]">Deposit Recorded</div>
            <div className="text-lg font-bold font-mono text-[#10B981] tabular-nums">
              ${quote.depositPaidUsd.toLocaleString()}
            </div>
          </div>
          <div className="p-4 exec-inset rounded-md space-y-1">
            <div className="text-[#94A3B8]">Deposit Balance Due</div>
            <div className="text-lg font-bold font-mono text-[#F8FAFC] tabular-nums">
              ${balanceDue.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Client Compliance Notice */}
        <div
          className={`p-3.5 rounded-md border flex items-center gap-3 text-xs ${
            quote.status === 'VERIFIED' && quote.violationCount === 0
              ? 'bg-[#10B981]/10 border-[#10B981]/30 text-[#10B981]'
              : 'bg-[#F59E0B]/10 border-[#F59E0B]/30 text-[#FBBF24]'
          }`}
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>
            {quote.status === 'VERIFIED' && quote.violationCount === 0
              ? 'All safari transfers, lodge room capacities, deposits, and park gate curfews have passed external itinerary verification.'
              : `This quote currently carries ${quote.violationCount} pending schedule or supplier hold review(s) with our operations desk before final confirmation.`}
          </span>
        </div>

        {/* Confirmed / Held Legs */}
        <div className="space-y-2.5">
          <h2 className="text-xs font-semibold text-[#94A3B8] uppercase tracking-wider">
            Itinerary Schedule ({quote.legs.length} Legs)
          </h2>
          <div className="divide-y divide-white/[0.06] border border-white/[0.08] rounded-lg overflow-hidden bg-[#11151E]">
            {quote.legs.map((leg) => (
              <div
                key={leg.id}
                className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[#94A3B8]">
                    <span className="font-mono font-semibold text-[#FBBF24]">Day {leg.day}</span>
                    <span>·</span>
                    <span>{leg.type}</span>
                    <span>·</span>
                    <span>{leg.location}</span>
                  </div>
                  <div className="text-sm font-semibold text-[#F8FAFC]">{leg.title}</div>
                  <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                    {formatQuoteDateRange(leg.startIso, leg.endIso)} · {leg.paxCount} guest(s)
                    {leg.roomsRequested > 0 ? ` · ${leg.roomsRequested} room(s)` : ''}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-[#F8FAFC]">
                      ${leg.totalRateUsd.toLocaleString()}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border ${
                      leg.holdStatus === 'CONFIRMED'
                        ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                        : leg.holdStatus === 'ROLLED_BACK'
                          ? 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                          : 'bg-[#F59E0B]/15 text-[#FBBF24] border-[#F59E0B]/30'
                    }`}
                  >
                    {leg.holdStatus}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}

export function IntakeQuotesPage({
  onConvertRequestToItinerary,
  onOpenQuotePreview,
  notificationStatus,
}: IntakeQuotesPageProps) {
  const { user, profile, isAdmin, authBusy, authError, signInWithGoogle } = useAuth();
  const [requests, setRequests] = useState<TripRequestRecord[]>([]);
  const [quotes, setQuotes] = useState<ShareableQuoteRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [copiedQuoteId, setCopiedQuoteId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  // Client Trip Request Form
  const [clientName, setClientName] = useState('Amani Family Safari');
  const [clientEmail, setClientEmail] = useState('amani.party@example.com');
  const [clientPhone, setClientPhone] = useState('+254712345678');
  const [startDateIso, setStartDateIso] = useState('2026-08-20');
  const [nights, setNights] = useState(4);
  const [paxCount, setPaxCount] = useState(4);
  const [roomsRequested, setRoomsRequested] = useState(2);
  const [budgetUsd, setBudgetUsd] = useState(9500);
  const [targetRegions, setTargetRegions] = useState('Masai Mara & Amboseli');
  const [specialNotes, setSpecialNotes] = useState(
    'Prefer tented camps with midday Wilson bush charter and before-curfew gate entry.'
  );

  // Quick Notification Test Form
  const [notifEmail, setNotifEmail] = useState('');
  const [notifPhone, setNotifPhone] = useState('');
  const [notifEvent, setNotifEvent] = useState<NotificationEventType>('QUOTE_ISSUED');
  const [notifResult, setNotifResult] = useState<NotificationDispatchResult | null>(null);
  const [dispatchingNotif, setDispatchingNotif] = useState(false);

  const refreshData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [reqList, quoteList] = await Promise.all([
        loadTripRequests(user.uid, isAdmin),
        loadShareableQuotes(user.uid, isAdmin),
      ]);
      setRequests(reqList);
      setQuotes(quoteList);
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Unable to load intake queue & quotes.',
      });
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin]);

  useEffect(() => {
    if (user) {
      void refreshData();
    } else {
      setRequests([]);
      setQuotes([]);
    }
  }, [user, refreshData]);

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (clientName.trim().length < 2) {
      setMessage({ kind: 'error', text: 'Enter a client or party name (at least 2 chars).' });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      const created = await createTripRequest({
        ownerId: user.uid,
        ownerEmail: profile?.email ?? user.email ?? `${user.uid}@user.local`,
        clientName,
        clientEmail,
        clientPhone,
        startDateIso,
        nights,
        paxCount,
        roomsRequested,
        budgetUsd,
        targetRegions,
        specialNotes,
      });
      setRequests((prev) => [created, ...prev]);
      setMessage({
        kind: 'ok',
        text: `Trip request ${created.requestId} queued in Cloud Firestore. Click "Convert to Itinerary" to open it in the verifier.`,
      });
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to create trip request.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleConvert = async (req: TripRequestRecord) => {
    setConvertingId(req.requestId);
    setMessage(null);
    try {
      await onConvertRequestToItinerary(req);
      await refreshData();
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to convert trip request.',
      });
    } finally {
      setConvertingId(null);
    }
  };

  const handleUpdateStatus = async (reqId: string, nextStatus: 'REVIEWING' | 'CANCELLED') => {
    setMessage(null);
    try {
      await updateTripRequestStatus(reqId, nextStatus);
      await refreshData();
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to update request status.',
      });
    }
  };

  const copyQuoteUrl = async (quoteId: string) => {
    const shareUrl = `${window.location.origin}${window.location.pathname}?quote=${encodeURIComponent(quoteId)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedQuoteId(quoteId);
      setTimeout(() => setCopiedQuoteId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const dispatchQuoteNotification = async (quote?: ShareableQuoteRecord) => {
    setDispatchingNotif(true);
    setNotifResult(null);
    try {
      const shareUrl = quote
        ? `${window.location.origin}${window.location.pathname}?quote=${encodeURIComponent(quote.quoteId)}`
        : undefined;
      const res = await fetch('/api/notifications/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventType: notifEvent,
          channel: 'all',
          recipientEmail: notifEmail.trim() || undefined,
          recipientPhone: notifPhone.trim() || undefined,
          runId: quote?.runId ?? 'INTAKE-DESK',
          scenarioName: quote?.title ?? targetRegions,
          status: quote?.status ?? 'DRAFT',
          quoteUrl: shareUrl,
          summaryText: quote
            ? `${quote.clientLabel}: ${quote.legs.length} legs, total $${quote.totalRateUsd.toLocaleString()}, deposit required $${quote.requiredDepositUsd.toLocaleString()}.`
            : `Safari Desk alert for ${clientName} (${targetRegions}).`,
        }),
      });
      const data = (await res.json()) as NotificationDispatchResult;
      setNotifResult(data);
    } catch (err) {
      setMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Failed to call notification dispatch endpoint.',
      });
    } finally {
      setDispatchingNotif(false);
    }
  };

  if (!user) {
    return (
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 lg:px-8 py-10">
        <div className="exec-card rounded-lg p-8 max-w-xl mx-auto text-center space-y-5">
          <div className="w-12 h-12 rounded-lg bg-[#161B26] border border-[#F59E0B]/30 text-[#FBBF24] flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h2 className="text-lg font-bold text-[#F8FAFC]">
              Sign In for Client Trip Intake Queue &amp; Shareable Quotes
            </h2>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              Sign in with Google to submit client trip requests into Cloud Firestore, convert queued
              trips into verified itineraries, publish shareable client quotes, and dispatch
              notifications.
            </p>
          </div>
          {authError && (
            <div className="p-3 rounded-md bg-[#F43F5E]/10 border border-[#F43F5E]/30 text-xs text-[#F43F5E] text-left">
              {authError}
            </div>
          )}
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authBusy}
            className="h-9 px-5 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <LogIn className="w-4 h-4" />
            {authBusy ? 'Signing In...' : 'Sign In with Google'}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 w-full max-w-[1600px] mx-auto px-4 lg:px-8 py-6 space-y-6">
      {message && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs flex items-center justify-between gap-3 ${
            message.kind === 'ok'
              ? 'bg-[#10B981]/10 border-[#10B981]/35 text-[#10B981]'
              : 'bg-[#F43F5E]/10 border-[#F43F5E]/35 text-[#F43F5E]'
          }`}
        >
          <span>{message.text}</span>
          <button type="button" onClick={() => setMessage(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* Top Row: New Client Intake Form + Active Intake Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-5 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC] inline-flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#FBBF24]" />
                New Client Trip Request
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Saves structured travel requirements to Firestore (<code className="font-mono">tripRequests</code>).
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmitRequest} className="p-5 space-y-3.5 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Client / Party Name</span>
                <input
                  type="text"
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Preferred Start Date</span>
                <input
                  type="date"
                  required
                  value={startDateIso}
                  onChange={(e) => setStartDateIso(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Client Email</span>
                <input
                  type="email"
                  value={clientEmail}
                  onChange={(e) => setClientEmail(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">WhatsApp / Phone</span>
                <input
                  type="text"
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Nights</span>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={nights}
                  onChange={(e) => setNights(Number(e.target.value) || 1)}
                  className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Pax</span>
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={paxCount}
                  onChange={(e) => setPaxCount(Number(e.target.value) || 1)}
                  className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Rooms</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={roomsRequested}
                  onChange={(e) => setRoomsRequested(Number(e.target.value) || 1)}
                  className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Budget ($)</span>
                <input
                  type="number"
                  min={0}
                  value={budgetUsd}
                  onChange={(e) => setBudgetUsd(Number(e.target.value) || 0)}
                  className="mt-1 w-full px-2.5 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-[11px] text-[#94A3B8]">Target Parks / Regions</span>
              <input
                type="text"
                value={targetRegions}
                onChange={(e) => setTargetRegions(e.target.value)}
                placeholder="Masai Mara, Amboseli, Samburu, Ol Pejeta"
                className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
              />
            </label>

            <label className="block">
              <span className="text-[11px] text-[#94A3B8]">Special Notes &amp; Constraints</span>
              <textarea
                rows={3}
                value={specialNotes}
                onChange={(e) => setSpecialNotes(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
              />
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-9 rounded-md bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              <Plus className="w-3.5 h-3.5" />
              {submitting ? 'Saving Trip Request...' : 'Submit Trip Request to Queue'}
            </button>
          </form>
        </section>

        <section className="lg:col-span-7 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC] inline-flex items-center gap-2">
                <Users className="w-4 h-4 text-[#38BDF8]" />
                Client Intake Queue ({requests.length})
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Convert a client trip request directly into multi-leg itinerary verification in the Boardroom.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void refreshData()}
              disabled={loading}
              className="h-7 px-2.5 rounded bg-[#161B26] border border-white/10 text-[11px] text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {requests.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#94A3B8]">
                No client trip requests queued yet. Submit a new request on the left to populate the intake queue.
              </div>
            ) : (
              requests.map((req) => (
                <div key={req.requestId} className="p-4 space-y-2.5 text-xs hover:bg-[#11151E]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#FBBF24]">{req.requestId}</span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono border ${
                          req.status === 'CONVERTED'
                            ? 'bg-[#10B981]/15 text-[#10B981] border-[#10B981]/30'
                            : req.status === 'CANCELLED'
                              ? 'bg-[#F43F5E]/15 text-[#F43F5E] border-[#F43F5E]/30'
                              : 'bg-[#38BDF8]/15 text-[#38BDF8] border-[#38BDF8]/30'
                        }`}
                      >
                        {req.status}
                      </span>
                      <span className="font-semibold text-[#F8FAFC]">{req.clientName}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                      Budget ${req.budgetUsd.toLocaleString()} · {req.paxCount} pax · {req.roomsRequested} room(s)
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#94A3B8]">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Calendar className="w-3 h-3 text-[#38BDF8]" />
                      {req.startDateIso} ({req.nights} nights)
                    </span>
                    <span>Regions: {req.targetRegions}</span>
                    {req.clientEmail && <span>{req.clientEmail}</span>}
                    {req.convertedRunId && (
                      <span className="font-mono text-[#10B981]">Linked Run: {req.convertedRunId}</span>
                    )}
                  </div>

                  {req.specialNotes && (
                    <p className="text-[11px] text-[#64748B] leading-relaxed">{req.specialNotes}</p>
                  )}

                  {req.status !== 'CONVERTED' && req.status !== 'CANCELLED' && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={convertingId === req.requestId}
                        onClick={() => void handleConvert(req)}
                        className="h-7 px-3 rounded bg-[#10B981] hover:bg-emerald-400 text-[#090B10] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                        {convertingId === req.requestId
                          ? 'Converting...'
                          : 'Convert to Itinerary & Open in Boardroom'}
                      </button>
                      {req.status === 'NEW' && (
                        <button
                          type="button"
                          onClick={() => void handleUpdateStatus(req.requestId, 'REVIEWING')}
                          className="h-7 px-2.5 rounded bg-[#161B26] border border-white/10 text-[#F8FAFC] cursor-pointer"
                        >
                          Mark Reviewing
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleUpdateStatus(req.requestId, 'CANCELLED')}
                        className="h-7 px-2.5 rounded bg-[#F43F5E]/10 border border-[#F43F5E]/30 text-[#F43F5E] cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* Bottom Row: Shareable Client Quotes & Notification Dispatch Console */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#F8FAFC] inline-flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#10B981]" />
                Shareable Client Quotes ({quotes.length})
              </h2>
              <p className="text-[11px] text-[#94A3B8]">
                Zero-PII client quote snapshots (<code className="font-mono">?quote=QUOTE_ID</code>). Publish any itinerary from Boardroom Briefing.
              </p>
            </div>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {quotes.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#94A3B8]">
                No shareable quotes published yet. Verify an itinerary in Boardroom Briefing and click &ldquo;Publish Shareable Quote&rdquo;.
              </div>
            ) : (
              quotes.map((q) => (
                <div
                  key={q.quoteId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-[#11151E]"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#10B981]">{q.quoteId}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#161B26] border border-white/10 text-[#F8FAFC]">
                        {q.status}
                      </span>
                      <span className="text-[#94A3B8]">{q.clientLabel}</span>
                    </div>
                    <div className="text-sm font-semibold text-[#F8FAFC] truncate">{q.title}</div>
                    <div className="font-mono text-[11px] text-[#64748B] tabular-nums">
                      Total ${q.totalRateUsd.toLocaleString()} · Deposit Req ${q.requiredDepositUsd.toLocaleString()} · {q.legs.length} legs
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void copyQuoteUrl(q.quoteId)}
                      className="h-7 px-2.5 rounded bg-[#161B26] border border-white/10 text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedQuoteId === q.quoteId ? (
                        <Check className="w-3 h-3 text-[#10B981]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      {copiedQuoteId === q.quoteId ? 'Copied' : 'Copy Link'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenQuotePreview(q)}
                      className="h-7 px-2.5 rounded bg-[#F59E0B] hover:bg-[#FBBF24] text-[#090B10] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Client View
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="lg:col-span-5 exec-card rounded-lg overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08]">
            <h2 className="text-sm font-bold text-[#F8FAFC] inline-flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#38BDF8]" />
              Email &amp; WhatsApp Notification Dispatch
            </h2>
            <p className="text-[11px] text-[#94A3B8]">
              Server-side Resend Email &amp; WhatsApp Cloud API delivery (never fakes delivery when keys are unset).
            </p>
          </div>

          <div className="p-5 space-y-3.5 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="p-2.5 exec-inset rounded flex items-center justify-between">
                <span className="text-[#94A3B8] inline-flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5" /> Email (Resend)
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    notificationStatus?.emailConfigured ? 'text-[#10B981]' : 'text-[#FBBF24]'
                  }`}
                >
                  {notificationStatus?.emailConfigured ? 'CONFIGURED' : 'UNSET'}
                </span>
              </div>
              <div className="p-2.5 exec-inset rounded flex items-center justify-between">
                <span className="text-[#94A3B8] inline-flex items-center gap-1">
                  <MessageSquare className="w-3.5 h-3.5" /> WhatsApp
                </span>
                <span
                  className={`font-mono text-[10px] ${
                    notificationStatus?.whatsappConfigured ? 'text-[#10B981]' : 'text-[#FBBF24]'
                  }`}
                >
                  {notificationStatus?.whatsappConfigured ? 'CONFIGURED' : 'UNSET'}
                </span>
              </div>
            </div>

            <label className="block">
              <span className="text-[11px] text-[#94A3B8]">Trigger Event</span>
              <select
                value={notifEvent}
                onChange={(e) => setNotifEvent(e.target.value as NotificationEventType)}
                className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
              >
                <option value="QUOTE_ISSUED">QUOTE_ISSUED — Client Safari Quote Ready</option>
                <option value="CONFLICT_DETECTED">CONFLICT_DETECTED — Ops Escalation Alert</option>
                <option value="VERIFIED_SIGNOFF">VERIFIED_SIGNOFF — Confirmed Itinerary</option>
              </select>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Recipient Email</span>
                <input
                  type="email"
                  placeholder="client@example.com"
                  value={notifEmail}
                  onChange={(e) => setNotifEmail(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded text-[#F8FAFC]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#94A3B8]">Recipient WhatsApp (E.164)</span>
                <input
                  type="text"
                  placeholder="+254712345678"
                  value={notifPhone}
                  onChange={(e) => setNotifPhone(e.target.value)}
                  className="mt-1 w-full px-3 py-1.5 bg-[#090B10] border border-white/10 rounded font-mono text-[#F8FAFC]"
                />
              </label>
            </div>

            <button
              type="button"
              disabled={dispatchingNotif}
              onClick={() => void dispatchQuoteNotification(quotes[0])}
              className="w-full h-8 rounded bg-[#161B26] hover:bg-white/10 border border-white/15 text-[#F8FAFC] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {dispatchingNotif ? 'Dispatching...' : 'Send Notification via Server'}
            </button>

            {notifResult && (
              <div className="p-3 exec-inset rounded space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[#F8FAFC] inline-flex items-center gap-1">
                    <CheckCircle2
                      className={`w-3.5 h-3.5 ${notifResult.ok ? 'text-[#10B981]' : 'text-[#FBBF24]'}`}
                    />
                    Dispatch Outcome ({notifResult.eventType})
                  </span>
                  <span className="font-mono text-[#64748B]">{notifResult.sentAtIso.slice(11, 19)} UTC</span>
                </div>
                <div className="text-[#94A3B8]">
                  Email: <span className="font-mono text-[#F8FAFC]">{notifResult.channels.email.status}</span> —{' '}
                  {notifResult.channels.email.detail}
                </div>
                <div className="text-[#94A3B8]">
                  WhatsApp:{' '}
                  <span className="font-mono text-[#F8FAFC]">{notifResult.channels.whatsapp.status}</span> —{' '}
                  {notifResult.channels.whatsapp.detail}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
