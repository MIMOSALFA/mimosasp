import React from 'react';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  UserCog,
} from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  onBackToGuest?: () => void;
}

export const AuthLoadingSpinner: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center mimosa-mesh-bg p-6">
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#E9D5FF] border-t-[#A23B8A]" />
      <p className="text-sm font-medium text-[#654D78]">Loading Mimosa Student Portal...</p>
    </div>
  </div>
);

export const SignedOutLanding: React.FC<SignedOutLandingProps> = ({
  onSignIn,
  isSigningIn,
  notice,
  onBackToGuest,
}) => {
  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col">
      {/* Top Bar Contract: Single-row, 3 zones */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-4">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Persatuan Pendidikan Mimosa
          </span>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            {onBackToGuest && (
              <button
                type="button"
                onClick={onBackToGuest}
                className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                Guest Portal
              </button>
            )}
            <a href="#services" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Admin Tools
            </a>
            <a href="#capabilities" className="hover:text-slate-900 hover:underline underline-offset-4 whitespace-nowrap shrink-0">
              Capabilities
            </a>
          </nav>
          <div className="shrink-0">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label={isSigningIn ? 'Connecting...' : 'Admin Sign In'}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-6 py-12 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] items-stretch">
          {/* Left Hero Column */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-8 md:p-10">
            <div>
              <p className="text-xs font-medium text-slate-500">
                Free Student Portal · Google Drive · Google Forms · Google Sheets
              </p>
              <h1
                className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl leading-[1.15]"
                style={{ textWrap: 'balance' }}
              >
                Mimosa Student Portal for registration, updates, and timetables
              </h1>
              <p className="mt-4 text-base leading-relaxed text-slate-600">
                Run student registration with interactive multi-pathway trees, collect personal information updates on dedicated forms, view live class timetables from Google Sheets, and host time-limited timetable surveys—completely free in one portal.
              </p>

              <div className="mt-7 flex flex-wrap items-center gap-4">
                <GoogleSignInButton
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  label={isSigningIn ? 'Signing in...' : 'Sign in with Google'}
                />
                <span className="text-xs text-slate-500">
                  Original Google Drive files are never overwritten without confirmation.
                </span>
              </div>

              {notice && (
                <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <span>{notice}</span>
                </div>
              )}
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-100 pt-6 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                100% free portal modules
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Visual Pathway Tree editor
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                Timed timetable surveys
              </span>
            </div>
          </div>

          {/* Right Services Directory Column */}
          <div id="services" className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-slate-900 p-8 text-slate-100">
            <div>
              <p className="text-xs font-medium text-slate-400">Portal Directory</p>
              <h2 className="mt-2 text-xl font-bold tracking-tight text-white">
                Four connected student services
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                Sign in with Google to open the guided portal home page and launch any module.
              </p>
            </div>

            <div className="mt-7 space-y-3">
              {[
                {
                  num: '01',
                  icon: ClipboardList,
                  title: 'Student Registration',
                  desc: 'Customize intake forms, design multi-pathway question trees, and check students in via Google Sheets.',
                },
                {
                  num: '02',
                  icon: UserCog,
                  title: 'Update Personal Information',
                  desc: 'Assign separate Google Forms for student address, contact, or guardian record updates.',
                },
                {
                  num: '03',
                  icon: CalendarDays,
                  title: 'Timetable Viewer',
                  desc: 'Browse weekly class schedules and room assignments synced live from Google Sheets.',
                },
                {
                  num: '04',
                  icon: Clock,
                  title: 'Timetable Survey',
                  desc: 'Collect student schedule feedback inside a configurable limited-time window with countdown.',
                },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.num}
                    className="flex items-start gap-3.5 rounded-xl border border-slate-800 bg-slate-800/50 p-3.5"
                  >
                    <span className="font-mono text-xs font-semibold text-sky-400 tabular-nums mt-0.5">
                      {step.num}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-sm font-semibold text-white">
                        <Icon className="h-4 w-4 text-sky-400 shrink-0" />
                        <span>{step.title}</span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-400">{step.desc}</p>
                    </div>
                    <ArrowRight className="h-4 w-4 text-slate-600 shrink-0 mt-1" />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Capabilities Row */}
        <section id="capabilities" className="mt-8 grid gap-5 md:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">01. Safe Non-Destructive Editing</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Edit questions, section headers, and branching paths directly in the portal without overwriting your original Google Form file—or export as a separate Drive copy.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">02. Color-Coded Node Pathways</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Drag questions from your bank onto a clean board, link straight dot-to-dot connectors, and color-code answer paths so every branch stays easy to trace.
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6">
            <h3 className="text-sm font-semibold text-slate-900">03. Live Schedules & Timed Surveys</h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">
              Publish day-by-day student timetables from Google Sheets and open time-limited timetable surveys with automatic opening and closing enforcement.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
