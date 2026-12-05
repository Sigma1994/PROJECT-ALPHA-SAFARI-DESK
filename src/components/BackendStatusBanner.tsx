import { AlertTriangle, ArrowRight, ServerOff } from 'lucide-react';
import type { BackendHealthStatus } from '../types/booking';

interface BackendStatusBannerProps {
  health: BackendHealthStatus;
  presentationFocus: boolean;
  onJumpToSecretGuide: () => void;
}

export function BackendStatusBanner({
  health,
  presentationFocus,
  onJumpToSecretGuide,
}: BackendStatusBannerProps) {
  if (health.state === 'CONNECTED') return null;

  const isUnconfigured = health.state === 'UNCONFIGURED';

  // In Presentation Focus when simply unconfigured, show a slim single-line notice
  if (presentationFocus && isUnconfigured) {
    return (
      <div className="max-w-[1600px] w-full mx-auto px-4 lg:px-8 pt-3">
        <div
          role="status"
          className="rounded-md border border-[#F59E0B]/30 bg-[#F59E0B]/[0.07] px-3.5 py-2 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 text-[#F8FAFC]">
            <AlertTriangle className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
            <span>
              <strong>Awaiting External Backend · Strict Mode — No Local Mock Fallback:</strong>{' '}
              Configure <code className="font-mono text-[#FBBF24]">BACKEND_VERIFIER_URL</code> in{' '}
              <strong>Settings → Secrets</strong>; verification fails explicitly rather than faking results.
            </span>
          </div>
          <button
            type="button"
            onClick={onJumpToSecretGuide}
            className="text-xs font-semibold text-[#FBBF24] hover:text-[#F8FAFC] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            Jump to Step R3 Secret Guide
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1600px] w-full mx-auto px-4 lg:px-8 pt-3">
      <div
        role="status"
        className={`rounded-lg border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isUnconfigured
            ? 'bg-[#F59E0B]/[0.08] border-[#F59E0B]/30'
            : 'bg-[#F43F5E]/[0.08] border-[#F43F5E]/35'
        }`}
      >
        <div className="flex items-start gap-2.5 min-w-0">
          {isUnconfigured ? (
            <AlertTriangle className="w-4 h-4 text-[#F59E0B] shrink-0 mt-0.5" />
          ) : (
            <ServerOff className="w-4 h-4 text-[#F43F5E] shrink-0 mt-0.5" />
          )}
          <div className="space-y-0.5 min-w-0 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#F8FAFC]">
                {isUnconfigured ? 'Awaiting External Backend' : 'Backend Disconnected'}
              </span>
              <span className="text-[#94A3B8]">
                · Strict Mode — No Local Mock Fallback
              </span>
              {health.httpStatus && (
                <span className="font-mono text-[#F43F5E] tabular-nums">
                  HTTP {health.httpStatus}
                </span>
              )}
            </div>
            <p className="text-[#94A3B8] leading-relaxed">
              {isUnconfigured
                ? 'BACKEND_VERIFIER_URL must point to a live FastAPI service (e.g. Render) in AI Studio Settings → Secrets. Verification calls fail explicitly rather than fake results.'
                : `${health.error ?? 'External FastAPI backend could not be reached.'} If using Render Free Tier, allow up to 45s for 15-min cold-start wake-up via Wake / Check Backend.`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onJumpToSecretGuide}
          className="h-8 px-3 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] rounded-md inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
        >
          {isUnconfigured ? 'Open Step R2/R3 Guide' : 'Troubleshoot in Setup'}
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
