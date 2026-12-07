import {
  FlaskConical,
  LogIn,
  LogOut,
  Monitor,
  Play,
  RefreshCw,
  Shield,
  Square,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { BackendHealthStatus, ScenarioPreset, VerificationMode } from '../types/booking';

export type AppPage = 'executive' | 'intake' | 'setup' | 'trace_evals' | 'admin';

interface TopControlBarProps {
  scenarios: ScenarioPreset[];
  selectedScenarioId: string;
  onSelectScenario: (id: string) => void;
  verificationMode: VerificationMode;
  onChangeVerificationMode: (mode: VerificationMode) => void;
  onVerify: () => void;
  onRunEvals: () => void;
  onCheckHealth: () => void;
  isVerifying: boolean;
  isRunningEvals: boolean;
  isCheckingHealth: boolean;
  backendHealth: BackendHealthStatus;
  presentationFocus: boolean;
  onTogglePresentationFocus: () => void;
  isSpeaking: boolean;
  speechProgressPct: number;
  onToggleExecutiveBriefAudio: () => void;
  activePage: AppPage;
  onChangePage: (page: AppPage) => void;
  violationCount: number;
  setupVerifiedCount: number;
}

export function TopControlBar({
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  verificationMode,
  onChangeVerificationMode,
  onVerify,
  onRunEvals,
  onCheckHealth,
  isVerifying,
  isRunningEvals,
  isCheckingHealth,
  backendHealth,
  presentationFocus,
  onTogglePresentationFocus,
  isSpeaking,
  speechProgressPct,
  onToggleExecutiveBriefAudio,
  activePage,
  onChangePage,
  violationCount,
  setupVerifiedCount,
}: TopControlBarProps) {
  const { user, profile, isAdmin, authBusy, signInWithGoogle, signOutUser } = useAuth();

  const isOutdatedBackend =
    backendHealth.state === 'CONNECTED' &&
    backendHealth.deploySync?.status === 'OUTDATED_BACKEND';

  const healthBadge =
    backendHealth.state === 'CONNECTED'
      ? isOutdatedBackend
        ? {
            label: `Backend · Update R1 (${backendHealth.latencyMs ?? 0} ms)`,
            classes: 'text-[#FBBF24] bg-[#F59E0B]/10 border-[#F59E0B]/30',
            title:
              backendHealth.deploySync?.message ??
              'External backend needs Step R1 main.py + requirements.txt + runtime.txt update.',
          }
        : {
            label: `Backend · ${backendHealth.latencyMs ?? 0} ms`,
            classes: 'text-[#10B981] bg-[#10B981]/10 border-[#10B981]/25',
            title:
              backendHealth.deploySync?.message ??
              'External LangGraph FastAPI backend connected.',
          }
      : backendHealth.state === 'UNCONFIGURED'
        ? {
            label: 'Awaiting Backend',
            classes: 'text-[#FBBF24] bg-[#F59E0B]/10 border-[#F59E0B]/25',
            title: 'Set BACKEND_VERIFIER_URL in Secrets after deploying Step R1/R2.',
          }
        : {
            label: `Disconnected${backendHealth.httpStatus ? ` (${backendHealth.httpStatus})` : ''}`,
            classes: 'text-[#F43F5E] bg-[#F43F5E]/10 border-[#F43F5E]/25',
            title: backendHealth.error ?? 'External backend unreachable.',
          };

  return (
    <div className="sticky top-0 z-30 backdrop-blur-md bg-[#090B10]/95 border-b border-white/10">
      {/* Row 1: Brand | Primary Navigation | Dedicated User Account Corner */}
      <header className="px-4 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-4 max-w-[1600px] mx-auto">
        <div className="flex items-center gap-3 shrink-0">
          <div className="w-7 h-7 rounded-md bg-[#161B26] border border-white/10 text-[#FBBF24] flex items-center justify-center shrink-0">
            <Shield className="w-3.5 h-3.5" />
          </div>
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-sm font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
              Safari Desk
            </h1>
            <span className="hidden 2xl:inline-block text-xs text-[#94A3B8] whitespace-nowrap">
              Independent Production Case Study
            </span>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-5 text-xs font-medium">
          <button
            type="button"
            onClick={() => onChangePage('executive')}
            className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activePage === 'executive'
                ? 'border-[#F59E0B] text-[#F8FAFC] font-semibold'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Boardroom Briefing
          </button>
          <button
            type="button"
            onClick={() => onChangePage('intake')}
            className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activePage === 'intake'
                ? 'border-[#10B981] text-[#F8FAFC] font-semibold'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Intake &amp; Quotes
          </button>
          <button
            type="button"
            onClick={() => onChangePage('setup')}
            className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activePage === 'setup'
                ? 'border-[#10B981] text-[#F8FAFC] font-semibold'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Render &amp; Colab Setup &amp; Verification{' '}
            <span className="font-mono tabular-nums text-[11px] opacity-80">
              ({setupVerifiedCount}/5)
            </span>
          </button>
          <button
            type="button"
            onClick={() => onChangePage('trace_evals')}
            className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activePage === 'trace_evals'
                ? 'border-[#38BDF8] text-[#F8FAFC] font-semibold'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Agent Trace &amp; Failure Evals
            {violationCount > 0 && (
              <span className="font-mono tabular-nums text-[11px] ml-1">({violationCount})</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onChangePage('admin')}
            className={`py-1 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              activePage === 'admin'
                ? 'border-[#F59E0B] text-[#F8FAFC] font-semibold'
                : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            History &amp; Admin
          </button>
        </nav>

        <div className="flex items-center justify-end gap-2 shrink-0 ml-auto lg:ml-0">
          {user ? (
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => onChangePage('admin')}
                className="h-8 px-2.5 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs text-[#F8FAFC] inline-flex items-center gap-2 cursor-pointer max-w-[220px]"
                title={profile?.email ?? user.email ?? 'Signed in account'}
              >
                <span
                  className={`font-mono font-semibold text-[10px] px-1.5 py-0.5 rounded border ${
                    isAdmin
                      ? 'text-[#10B981] bg-[#10B981]/10 border-[#10B981]/30'
                      : 'text-[#38BDF8] bg-[#38BDF8]/10 border-[#38BDF8]/30'
                  }`}
                >
                  {isAdmin ? 'ADMIN' : 'OPERATOR'}
                </span>
                <span className="truncate">{profile?.displayName ?? user.email}</span>
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                disabled={authBusy}
                title="Sign out"
                className="h-8 px-2.5 rounded-md bg-[#161B26] hover:bg-white/10 border border-white/10 text-xs text-[#94A3B8] hover:text-[#F8FAFC] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={authBusy}
              className="h-8 px-3 rounded-md text-xs font-semibold text-[#090B10] bg-[#F8FAFC] hover:bg-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <LogIn className="w-3.5 h-3.5" />
              {authBusy ? 'Signing In...' : 'Sign In with Google'}
            </button>
          )}
        </div>
      </header>

      {/* Row 2: Scenario + Mode + Run Verification | Backend Health + Evals + Audio + Presentation Focus */}
      <div className="border-t border-white/[0.06] bg-[#0D1017]/90 px-4 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3 max-w-[1600px] mx-auto">
        <div className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="scenario-select" className="text-xs font-medium text-[#94A3B8] whitespace-nowrap">
            Scenario
          </label>
          <select
            id="scenario-select"
            value={selectedScenarioId}
            onChange={(e) => onSelectScenario(e.target.value)}
            className="h-8 px-3 text-xs font-medium text-[#F8FAFC] bg-[#11151E] border border-white/10 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] max-w-[280px] truncate cursor-pointer"
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id} className="bg-[#11151E] text-[#F8FAFC]">
                {s.name}
              </option>
            ))}
          </select>

          <div
            role="group"
            aria-label="Verification mode"
            className="inline-flex items-center p-0.5 bg-[#090B10] border border-white/10 rounded-md"
          >
            <button
              type="button"
              onClick={() => onChangeVerificationMode('model_assisted')}
              className={`h-7 px-2.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                verificationMode === 'model_assisted'
                  ? 'bg-[#161B26] text-[#FBBF24] border border-[#F59E0B]/30'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
              title="Run deterministic FastAPI checks plus Gemini structured recovery ranking"
            >
              Model-Assisted
            </button>
            <button
              type="button"
              onClick={() => onChangeVerificationMode('rule_only')}
              className={`h-7 px-2.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                verificationMode === 'rule_only'
                  ? 'bg-[#161B26] text-[#38BDF8] border border-[#38BDF8]/30'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
              title="Run purely deterministic FastAPI rules without Gemini proposal ranking"
            >
              Rule-Only
            </button>
          </div>

          <button
            type="button"
            onClick={onVerify}
            disabled={isVerifying}
            className="h-8 px-3.5 text-xs font-semibold text-[#090B10] bg-[#F59E0B] hover:bg-[#FBBF24] disabled:opacity-60 rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-3 h-3 fill-current" />
            {isVerifying ? 'Verifying...' : 'Run Verification'}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            title={healthBadge.title}
            className={`inline-flex items-center h-8 px-2.5 rounded-md border text-xs font-medium tabular-nums whitespace-nowrap ${healthBadge.classes}`}
          >
            {healthBadge.label}
          </span>
          <button
            type="button"
            onClick={onCheckHealth}
            disabled={isCheckingHealth}
            className="h-8 px-2.5 rounded-md text-xs font-medium text-[#F8FAFC] bg-[#11151E] hover:bg-[#161B26] border border-white/10 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${isCheckingHealth ? 'animate-spin' : ''}`} />
            {isCheckingHealth ? 'Checking...' : 'Wake / Check Backend'}
          </button>

          {!presentationFocus && (
            <button
              type="button"
              onClick={onRunEvals}
              disabled={isRunningEvals}
              className="h-8 px-3 text-xs font-medium text-[#F8FAFC] bg-[#11151E] hover:bg-[#161B26] border border-white/10 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <FlaskConical className="w-3.5 h-3.5 text-[#38BDF8]" />
              {isRunningEvals ? 'Running Evals...' : 'Run Failure Eval Suite'}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleExecutiveBriefAudio}
            className={`relative overflow-hidden h-8 px-3 text-xs font-medium border rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isSpeaking
                ? 'bg-[#F59E0B]/15 border-[#F59E0B]/50 text-[#FBBF24]'
                : 'bg-[#11151E] border-white/10 text-[#F8FAFC] hover:bg-[#161B26]'
            }`}
          >
            {isSpeaking && (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-0 h-[2px] bg-[#FBBF24] transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(4, speechProgressPct))}%` }}
              />
            )}
            {isSpeaking ? (
              <>
                <Square className="w-3 h-3 fill-current" />
                Stop Audio ({Math.round(speechProgressPct)}%)
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-[#FBBF24]" />
                Audible Executive Brief
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onTogglePresentationFocus}
            aria-pressed={presentationFocus}
            title="Presentation Focus simplifies secondary technical controls for clean boardroom screen sharing"
            className={`h-8 px-3 text-xs font-medium border rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              presentationFocus
                ? 'bg-[#161B26] border-[#F59E0B]/40 text-[#FBBF24]'
                : 'bg-[#11151E] border-white/10 text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            {presentationFocus ? 'Presentation Focus: On' : 'Presentation Focus: Off'}
          </button>
        </div>
      </div>
    </div>
  );
}
