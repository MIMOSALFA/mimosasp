import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarDays,
  ClipboardList,
  Clock,
  Lock,
  Search,
  Table2,
  LayoutGrid,
  UserCog,
} from 'lucide-react';
import type {
  AnswerValue,
  AppCustomization,
  ParsedForm,
  PublishedPortalSnapshot,
  SheetRosterData,
} from '../types/form';
import { InteractiveAppRunner } from './InteractiveAppRunner';

type GuestModule = 'home' | 'registration' | 'update_info' | 'timetable' | 'survey';

interface GuestPortalViewProps {
  snapshot: PublishedPortalSnapshot;
  baseConfig: AppCustomization;
  isAdminPreview: boolean;
  onExitAdminPreview?: () => void;
  onRequestAdminSignIn?: () => void;
  onSubmitFormResponse: (
    answers: Record<string, AnswerValue>,
    form: ParsedForm
  ) => Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'>;
}

const DAY_ORDER = [
  'monday',
  'mon',
  'tuesday',
  'tue',
  'wednesday',
  'wed',
  'thursday',
  'thu',
  'friday',
  'fri',
  'saturday',
  'sat',
  'sunday',
  'sun',
];

function findColIndex(headers: string[], candidates: string[]): number {
  const lower = headers.map((h) => h.trim().toLowerCase());
  for (const c of candidates) {
    const exact = lower.findIndex((h) => h === c);
    if (exact !== -1) return exact;
  }
  for (const c of candidates) {
    const partial = lower.findIndex((h) => h.includes(c));
    if (partial !== -1) return partial;
  }
  return -1;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (days > 0) return `${days}d ${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

export const GuestPortalView: React.FC<GuestPortalViewProps> = ({
  snapshot,
  baseConfig,
  isAdminPreview,
  onExitAdminPreview,
  onRequestAdminSignIn,
  onSubmitFormResponse,
}) => {
  const [activeModule, setActiveModule] = useState<GuestModule>('home');
  const [selectedUpdateId, setSelectedUpdateId] = useState<string | null>(
    snapshot.updateInfoForms.length === 1 ? snapshot.updateInfoForms[0].link.id : null
  );

  // Timetable filters (Guest read-only view)
  const [ttSearch, setTtSearch] = useState('');
  const [ttDayFilter, setTtDayFilter] = useState('ALL');
  const [ttViewMode, setTtViewMode] = useState<'schedule' | 'table'>('schedule');

  // Survey countdown tick
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (snapshot.updateInfoForms.length === 1) {
      setSelectedUpdateId(snapshot.updateInfoForms[0].link.id);
    } else if (
      selectedUpdateId &&
      !snapshot.updateInfoForms.some((u) => u.link.id === selectedUpdateId)
    ) {
      setSelectedUpdateId(null);
    }
  }, [snapshot.updateInfoForms, selectedUpdateId]);

  const guestRunnerConfig: AppCustomization = {
    ...baseConfig,
    themeId: 'mimosa',
    accentColor: '#A23B8A',
  };

  // Timetable derived views
  const timetable: SheetRosterData | null | undefined = snapshot.timetable;
  const colMap = useMemo(() => {
    if (!timetable) {
      return { day: -1, start: -1, end: -1, title: -1, cohort: -1, room: -1, instructor: -1 };
    }
    const h = timetable.headers;
    return {
      day: findColIndex(h, ['day', 'weekday']),
      start: findColIndex(h, ['start time', 'start', 'time', 'slot']),
      end: findColIndex(h, ['end time', 'end']),
      title: findColIndex(h, ['course', 'subject', 'session', 'class', 'module', 'activity']),
      cohort: findColIndex(h, ['cohort', 'grade', 'program', 'track', 'group']),
      room: findColIndex(h, ['room', 'location', 'venue', 'hall']),
      instructor: findColIndex(h, ['instructor', 'teacher', 'lecturer', 'staff']),
    };
  }, [timetable]);

  const availableDays = useMemo(() => {
    if (!timetable || colMap.day === -1) return [];
    const unique = new Set<string>();
    for (const row of timetable.rows) {
      const d = (row.values[colMap.day] ?? '').trim();
      if (d) unique.add(d);
    }
    return Array.from(unique).sort((a, b) => {
      const ia = DAY_ORDER.indexOf(a.toLowerCase());
      const ib = DAY_ORDER.indexOf(b.toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [timetable, colMap.day]);

  const filteredTimetableRows = useMemo(() => {
    if (!timetable) return [];
    const q = ttSearch.trim().toLowerCase();
    return timetable.rows.filter((row) => {
      if (ttDayFilter !== 'ALL' && colMap.day !== -1) {
        if ((row.values[colMap.day] ?? '').trim().toLowerCase() !== ttDayFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return row.values.some((v) => v.toLowerCase().includes(q));
    });
  }, [timetable, ttSearch, ttDayFilter, colMap.day]);

  const groupedTimetable = useMemo(() => {
    if (!timetable) return [];
    const groups = new Map<string, typeof filteredTimetableRows>();
    for (const row of filteredTimetableRows) {
      const dayLabel =
        colMap.day !== -1 ? (row.values[colMap.day] ?? '').trim() || 'Unscheduled' : 'Schedule';
      const list = groups.get(dayLabel) ?? [];
      list.push(row);
      groups.set(dayLabel, list);
    }
    return Array.from(groups.entries()).sort((a, b) => {
      const ia = DAY_ORDER.indexOf(a[0].toLowerCase());
      const ib = DAY_ORDER.indexOf(b[0].toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a[0].localeCompare(b[0]);
    });
  }, [timetable, filteredTimetableRows, colMap.day]);

  // Survey time window calculation
  const survey = snapshot.surveyConfig;
  const opensMs = survey.opensAt ? new Date(survey.opensAt).getTime() : NaN;
  const closesMs = survey.closesAt ? new Date(survey.closesAt).getTime() : NaN;
  let surveyWindowState: 'open' | 'upcoming' | 'closed' = 'open';
  if (survey.timeLimitEnabled) {
    if (!Number.isNaN(opensMs) && nowMs < opensMs) {
      surveyWindowState = 'upcoming';
    } else if (!Number.isNaN(closesMs) && nowMs > closesMs) {
      surveyWindowState = 'closed';
    }
  }

  const activeUpdateEntry =
    snapshot.updateInfoForms.find((u) => u.link.id === selectedUpdateId) ?? null;

  return (
    <div className="min-h-screen mimosa-mesh-bg text-[#2A163B] flex flex-col">
      {/* Guest Title Page: Zero Header, Zero Extra Buttons — Just Title & 4 Big Liquid Glass Icon Buttons */}
      {activeModule === 'home' ? (
        <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-12">
          <div className="text-center max-w-xl">
            <p className="text-sm font-medium tracking-wide text-[#7E5692]">
              Persatuan Pendidikan Mimosa
            </p>
            <h1
              className="mt-2.5 font-display text-3xl font-bold tracking-tight text-[#2A163B] sm:text-5xl leading-[1.12]"
              style={{ textWrap: 'balance' }}
            >
              Mimosa Student Portal
            </h1>
            <p className="mt-3 text-sm sm:text-base text-[#654D78]">
              Select a service below to continue.
            </p>
          </div>

          <div className="mt-10 grid w-full grid-cols-1 gap-5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setActiveModule('registration')}
              className="liquid-glass-card liquid-glass-button group flex min-h-[184px] flex-col items-start justify-between rounded-[30px] p-7 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A23B8A]"
            >
              <div className="liquid-glass-icon flex h-16 w-16 items-center justify-center rounded-[20px] text-[#8E2A7B] transition-transform duration-200 group-hover:scale-105">
                <ClipboardList className="h-8 w-8 stroke-[1.8]" />
              </div>
              <div className="mt-5">
                <h2 className="font-display text-xl font-bold tracking-tight text-[#2A163B]">
                  Student Registration
                </h2>
                <p className="mt-1 text-sm text-[#654D78]">
                  Enroll &amp; complete your registration
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveModule('update_info')}
              className="liquid-glass-card liquid-glass-button group flex min-h-[184px] flex-col items-start justify-between rounded-[30px] p-7 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A23B8A]"
            >
              <div className="liquid-glass-icon flex h-16 w-16 items-center justify-center rounded-[20px] text-[#A23B8A] transition-transform duration-200 group-hover:scale-105">
                <UserCog className="h-8 w-8 stroke-[1.8]" />
              </div>
              <div className="mt-5">
                <h2 className="font-display text-xl font-bold tracking-tight text-[#2A163B]">
                  Update Personal Information
                </h2>
                <p className="mt-1 text-sm text-[#654D78]">
                  Keep student &amp; contact details current
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveModule('timetable')}
              className="liquid-glass-card liquid-glass-button group flex min-h-[184px] flex-col items-start justify-between rounded-[30px] p-7 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A23B8A]"
            >
              <div className="liquid-glass-icon flex h-16 w-16 items-center justify-center rounded-[20px] text-[#7D3C98] transition-transform duration-200 group-hover:scale-105">
                <CalendarDays className="h-8 w-8 stroke-[1.8]" />
              </div>
              <div className="mt-5">
                <h2 className="font-display text-xl font-bold tracking-tight text-[#2A163B]">
                  Timetable Viewer
                </h2>
                <p className="mt-1 text-sm text-[#654D78]">
                  Browse weekly classes, rooms &amp; times
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveModule('survey')}
              className="liquid-glass-card liquid-glass-button group flex min-h-[184px] flex-col items-start justify-between rounded-[30px] p-7 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A23B8A]"
            >
              <div className="liquid-glass-icon flex h-16 w-16 items-center justify-center rounded-[20px] text-[#B83280] transition-transform duration-200 group-hover:scale-105">
                <Clock className="h-8 w-8 stroke-[1.8]" />
              </div>
              <div className="mt-5">
                <h2 className="font-display text-xl font-bold tracking-tight text-[#2A163B]">
                  Timetable Survey
                </h2>
                <p className="mt-1 text-sm text-[#654D78]">
                  Submit schedule preferences while open
                </p>
              </div>
            </button>
          </div>

          {!isAdminPreview && onRequestAdminSignIn && (
            <button
              type="button"
              onClick={onRequestAdminSignIn}
              className="mt-10 text-xs font-medium text-[#7B628D]/75 hover:text-[#2A163B] hover:underline underline-offset-4 transition-colors"
            >
              Admin Sign In
            </button>
          )}
        </main>
      ) : (
        /* Guest Sub-Pages: Zero Header, Simple Frosted Back Control + Active Module */
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 lg:py-10">
          <div className="mb-7 flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={() => setActiveModule('home')}
              className="liquid-glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold text-[#2A163B] whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Portal
            </button>

            <p className="text-xs font-medium text-[#654D78] truncate">
              Persatuan Pendidikan Mimosa
            </p>
          </div>

          {/* 01. Guest Student Registration */}
          {activeModule === 'registration' && (
            <div className="space-y-6">
              {snapshot.registrationForm ? (
                <InteractiveAppRunner
                  key={snapshot.registrationForm.formId || snapshot.registrationForm.title}
                  form={snapshot.registrationForm}
                  config={{
                    ...guestRunnerConfig,
                    startButtonText: 'Start Registration',
                    ctaText: 'Complete Registration',
                    thankYouTitle: 'Registration submitted',
                    thankYouMessage:
                      'Thank you! Your student registration has been recorded for Persatuan Pendidikan Mimosa.',
                  }}
                  viewport="desktop"
                  onSubmitRegistration={onSubmitFormResponse}
                />
              ) : (
                <div className="liquid-glass-card mx-auto max-w-xl rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#8E2A7B]">
                    <ClipboardList className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    Registration Form Not Published Yet
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#654D78]">
                    An administrator needs to load and publish a Student Registration form before guests can submit registrations here.
                  </p>
                </div>
              )}
            </div>
          )}

          {/* 02. Guest Update Personal Information */}
          {activeModule === 'update_info' && (
            <div className="space-y-6">
              {snapshot.updateInfoForms.length === 0 ? (
                <div className="liquid-glass-card mx-auto max-w-xl rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#A23B8A]">
                    <UserCog className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    No Personal Info Update Forms Available
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#654D78]">
                    Ask a Persatuan Pendidikan Mimosa administrator to assign an Update Personal Information form in the Admin Portal.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {snapshot.updateInfoForms.length > 1 && (
                    <div className="mx-auto max-w-[740px] flex flex-wrap items-center justify-center gap-2.5">
                      {snapshot.updateInfoForms.map((item) => {
                        const isSelected = activeUpdateEntry?.link.id === item.link.id;
                        return (
                          <button
                            key={item.link.id}
                            type="button"
                            onClick={() => setSelectedUpdateId(item.link.id)}
                            className={`rounded-full px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                              isSelected
                                ? 'bg-[#A23B8A] text-white shadow-sm'
                                : 'liquid-glass-pill text-[#2A163B]'
                            }`}
                          >
                            {item.link.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {activeUpdateEntry ? (
                    <InteractiveAppRunner
                      key={activeUpdateEntry.link.id}
                      form={activeUpdateEntry.form}
                      config={{
                        ...guestRunnerConfig,
                        startButtonText: 'Begin Information Update',
                        ctaText: 'Submit Update',
                        thankYouTitle: 'Personal information updated',
                        thankYouMessage:
                          'Thank you! Your updated details have been recorded for Persatuan Pendidikan Mimosa.',
                      }}
                      viewport="desktop"
                      onSubmitRegistration={onSubmitFormResponse}
                    />
                  ) : (
                    <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-2">
                      {snapshot.updateInfoForms.map((item) => (
                        <button
                          key={item.link.id}
                          type="button"
                          onClick={() => setSelectedUpdateId(item.link.id)}
                          className="liquid-glass-card liquid-glass-button flex items-center gap-4 rounded-[24px] p-6 text-left"
                        >
                          <div className="liquid-glass-icon flex h-12 w-12 items-center justify-center rounded-2xl text-[#A23B8A] shrink-0">
                            <UserCog className="h-6 w-6" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-display text-base font-bold text-[#2A163B]">
                              {item.link.label}
                            </p>
                            <p className="mt-0.5 text-xs text-[#654D78]">Open update form</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 03. Guest Timetable Viewer (Read-Only Liquid Glass) */}
          {activeModule === 'timetable' && (
            <div className="space-y-5">
              {!timetable ? (
                <div className="liquid-glass-card mx-auto max-w-xl rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#7D3C98]">
                    <CalendarDays className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    Timetable Not Published Yet
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#654D78]">
                    An administrator needs to connect a Timetable Google Sheet in the Admin Portal first.
                  </p>
                </div>
              ) : (
                <>
                  <div className="liquid-glass-card rounded-[26px] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-medium text-[#654D78]">
                        {timetable.activeTab} · {timetable.rows.length} sessions
                      </p>
                      <h2 className="mt-0.5 font-display text-2xl font-bold tracking-tight text-[#2A163B]">
                        {timetable.spreadsheetTitle}
                      </h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#654D78]" />
                        <input
                          type="text"
                          value={ttSearch}
                          onChange={(e) => setTtSearch(e.target.value)}
                          placeholder="Search class, room..."
                          className="rounded-full border border-white/80 bg-white/65 py-1.5 pl-8 pr-3.5 text-xs text-[#2A163B] placeholder-[#7B628D]/70 outline-none focus:bg-white/90"
                        />
                      </div>

                      {availableDays.length > 0 && (
                        <select
                          value={ttDayFilter}
                          onChange={(e) => setTtDayFilter(e.target.value)}
                          className="rounded-full border border-white/80 bg-white/65 px-3.5 py-1.5 text-xs font-semibold text-[#2A163B] outline-none"
                        >
                          <option value="ALL">All Days</option>
                          {availableDays.map((d) => (
                            <option key={d} value={d}>
                              {d}
                            </option>
                          ))}
                        </select>
                      )}

                      <div className="flex items-center gap-1 rounded-full border border-white/75 bg-white/45 p-1">
                        <button
                          type="button"
                          onClick={() => setTtViewMode('schedule')}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                            ttViewMode === 'schedule'
                              ? 'bg-[#A23B8A] text-white'
                              : 'text-[#654D78] hover:text-[#2A163B]'
                          }`}
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                          Schedule
                        </button>
                        <button
                          type="button"
                          onClick={() => setTtViewMode('table')}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                            ttViewMode === 'table'
                              ? 'bg-[#A23B8A] text-white'
                              : 'text-[#654D78] hover:text-[#2A163B]'
                          }`}
                        >
                          <Table2 className="h-3.5 w-3.5" />
                          Table
                        </button>
                      </div>
                    </div>
                  </div>

                  {filteredTimetableRows.length === 0 ? (
                    <div className="liquid-glass-card rounded-[26px] p-10 text-center text-sm text-[#654D78]">
                      No classes match your filter.
                    </div>
                  ) : ttViewMode === 'schedule' ? (
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {groupedTimetable.map(([day, rows]) => (
                        <div
                          key={day}
                          className="liquid-glass-card overflow-hidden rounded-[26px]"
                        >
                          <div className="flex items-center justify-between border-b border-white/60 bg-white/40 px-5 py-3.5">
                            <h3 className="font-display text-sm font-bold text-[#2A163B]">
                              {day}
                            </h3>
                            <span className="font-mono text-xs text-[#654D78] tabular-nums">
                              {rows.length} {rows.length === 1 ? 'session' : 'sessions'}
                            </span>
                          </div>
                          <div className="divide-y divide-white/50">
                            {rows.map((r) => {
                              const titleVal =
                                colMap.title !== -1
                                  ? r.values[colMap.title]
                                  : r.values.find((v, i) => i !== colMap.day && v.trim()) ||
                                    'Session';
                              const startVal = colMap.start !== -1 ? r.values[colMap.start] : '';
                              const endVal = colMap.end !== -1 ? r.values[colMap.end] : '';
                              const timeText =
                                startVal && endVal
                                  ? `${startVal} – ${endVal}`
                                  : startVal || endVal;
                              const roomVal = colMap.room !== -1 ? r.values[colMap.room] : '';
                              const instVal =
                                colMap.instructor !== -1 ? r.values[colMap.instructor] : '';
                              const cohortVal =
                                colMap.cohort !== -1 ? r.values[colMap.cohort] : '';

                              return (
                                <div key={r.rowNumber} className="p-4 space-y-1">
                                  {timeText && (
                                    <p className="font-mono text-xs font-semibold text-[#A23B8A] tabular-nums">
                                      {timeText}
                                    </p>
                                  )}
                                  <p className="text-sm font-semibold text-[#2A163B]">
                                    {titleVal}
                                  </p>
                                  <p className="text-xs text-[#654D78]">
                                    {[cohortVal, roomVal, instVal].filter(Boolean).join(' · ') ||
                                      r.values.filter(Boolean).slice(0, 3).join(' · ')}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="liquid-glass-card overflow-x-auto rounded-[26px]">
                      <table className="w-full border-collapse text-left text-xs">
                        <thead>
                          <tr className="border-b border-white/60 bg-white/40">
                            {timetable.headers.map((h, i) => (
                              <th
                                key={i}
                                className="px-4 py-3 font-semibold text-[#2A163B] whitespace-nowrap"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/45">
                          {filteredTimetableRows.map((r) => (
                            <tr key={r.rowNumber} className="hover:bg-white/30">
                              {r.values.map((val, ci) => (
                                <td
                                  key={ci}
                                  className="px-4 py-3 text-[#3E2753] whitespace-nowrap"
                                >
                                  {val || '—'}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* 04. Guest Timetable Survey (Read-Only Window Enforcement) */}
          {activeModule === 'survey' && (
            <div className="space-y-5">
              {!snapshot.surveyForm ? (
                <div className="liquid-glass-card mx-auto max-w-xl rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#B83280]">
                    <Clock className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    Timetable Survey Not Open Yet
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#654D78]">
                    Ask a Persatuan Pendidikan Mimosa administrator to link and schedule the Timetable Survey form.
                  </p>
                </div>
              ) : surveyWindowState === 'upcoming' ? (
                <div className="liquid-glass-card mx-auto max-w-lg rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#A23B8A]">
                    <Clock className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    {snapshot.surveyForm.title} Opens Soon
                  </h2>
                  <p className="mt-2 text-xs text-[#654D78]">
                    Scheduled to open on {new Date(opensMs).toLocaleString()}
                  </p>
                  <p className="mt-4 font-mono text-3xl font-bold text-[#A23B8A] tabular-nums">
                    {formatDuration(opensMs - nowMs)}
                  </p>
                </div>
              ) : surveyWindowState === 'closed' ? (
                <div className="liquid-glass-card mx-auto max-w-lg rounded-[28px] p-10 text-center">
                  <div className="liquid-glass-icon mx-auto flex h-14 w-14 items-center justify-center rounded-2xl text-[#654D78]">
                    <Lock className="h-7 w-7" />
                  </div>
                  <h2 className="mt-4 font-display text-xl font-bold text-[#2A163B]">
                    {snapshot.surveyForm.title} is Closed
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#654D78]">
                    {survey.closedMessage}
                  </p>
                  {!Number.isNaN(closesMs) && (
                    <p className="mt-4 text-xs text-[#7B628D]">
                      Closed on {new Date(closesMs).toLocaleString()}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {survey.timeLimitEnabled && !Number.isNaN(closesMs) && (
                    <div className="liquid-glass-card mx-auto flex max-w-[740px] items-center justify-between rounded-2xl px-5 py-3 text-xs text-[#2A163B]">
                      <span className="font-semibold">Survey window open</span>
                      <span className="font-mono font-bold text-[#A23B8A] tabular-nums">
                        Closes in {formatDuration(closesMs - nowMs)}
                      </span>
                    </div>
                  )}

                  <InteractiveAppRunner
                    key={snapshot.surveyForm.formId || snapshot.surveyForm.title}
                    form={snapshot.surveyForm}
                    config={{
                      ...guestRunnerConfig,
                      startButtonText: 'Start Survey',
                      ctaText: 'Submit Survey',
                      thankYouTitle: 'Timetable survey submitted',
                      thankYouMessage:
                        'Thank you! Your schedule preferences have been recorded for Persatuan Pendidikan Mimosa.',
                    }}
                    viewport="desktop"
                    onSubmitRegistration={onSubmitFormResponse}
                  />
                </div>
              )}
            </div>
          )}
        </main>
      )}

      {/* Floating Exit Control ONLY when an Admin is previewing Guest mode */}
      {isAdminPreview && onExitAdminPreview && (
        <button
          type="button"
          onClick={onExitAdminPreview}
          className="liquid-glass-pill fixed bottom-5 right-5 z-50 inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold text-[#2A163B]"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-[#A23B8A]" />
          Exit Guest Preview
        </button>
      )}
    </div>
  );
};
