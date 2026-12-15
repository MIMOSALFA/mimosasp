import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Link2,
  Lock,
  Settings2,
} from 'lucide-react';
import { parsePublicFormOrHtmlSmart } from '../lib/drivePortalSync';
import { applySavedPathwayMetadata } from '../lib/pathwayStorage';
import { fetchGoogleFormById, parseGoogleFormIdentifier } from '../lib/googleWorkspace';
import type {
  AnswerValue,
  AppCustomization,
  DriveFileItem,
  ParsedForm,
  TimetableSurveyConfig,
} from '../types/form';
import { InteractiveAppRunner } from './InteractiveAppRunner';

interface TimetableSurveyPanelProps {
  token: string;
  driveForms: DriveFileItem[];
  surveyConfig: TimetableSurveyConfig;
  appConfig: AppCustomization;
  onUpdateSurveyConfig: (next: TimetableSurveyConfig) => void;
  onLoadedSurveyFormChange?: (form: ParsedForm | null) => void;
  onSubmitSurvey: (
    answers: Record<string, AnswerValue>,
    form: ParsedForm
  ) => Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'>;
}

function toDatetimeLocalValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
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

export const TimetableSurveyPanel: React.FC<TimetableSurveyPanelProps> = ({
  token,
  driveForms,
  surveyConfig,
  appConfig,
  onUpdateSurveyConfig,
  onLoadedSurveyFormChange,
  onSubmitSurvey,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [loadedForm, setLoadedForm] = useState<ParsedForm | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showSettings, setShowSettings] = useState(true);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!surveyConfig.formId && !surveyConfig.formUrl) {
      setLoadedForm(null);
      onLoadedSurveyFormChange?.(null);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        let parsed: ParsedForm;
        if (surveyConfig.formId) {
          parsed = await fetchGoogleFormById(token, surveyConfig.formId);
        } else {
          parsed = await parsePublicFormOrHtmlSmart(surveyConfig.formUrl || '');
        }
        if (!cancelled) {
          const { form: withLocal } = applySavedPathwayMetadata(parsed);
          setLoadedForm(withLocal);
          onLoadedSurveyFormChange?.(withLocal);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load timetable survey form.'
          );
          setLoadedForm(null);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [surveyConfig.formId, surveyConfig.formUrl, token]);

  const opensMs = surveyConfig.opensAt ? new Date(surveyConfig.opensAt).getTime() : NaN;
  const closesMs = surveyConfig.closesAt ? new Date(surveyConfig.closesAt).getTime() : NaN;

  let windowState: 'open' | 'upcoming' | 'closed' = 'open';
  if (surveyConfig.timeLimitEnabled) {
    if (!Number.isNaN(opensMs) && nowMs < opensMs) {
      windowState = 'upcoming';
    } else if (!Number.isNaN(closesMs) && nowMs > closesMs) {
      windowState = 'closed';
    }
  }

  const handleApplyWindowPreset = (durationMinutes: number) => {
    const start = new Date();
    const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
    onUpdateSurveyConfig({
      ...surveyConfig,
      timeLimitEnabled: true,
      opensAt: toDatetimeLocalValue(start),
      closesAt: toDatetimeLocalValue(end),
    });
  };

  const handleLinkByUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedId = parseGoogleFormIdentifier(urlInput);
    if (parsedId.kind === 'invalid') {
      setErrorMsg(parsedId.message);
      return;
    }
    if (parsedId.kind === 'drive_form_id') {
      const match = driveForms.find((d) => d.id === parsedId.formId);
      onUpdateSurveyConfig({
        ...surveyConfig,
        formId: parsedId.formId,
        formUrl: undefined,
        formLabel: match?.name || 'Timetable Survey',
      });
    } else {
      onUpdateSurveyConfig({
        ...surveyConfig,
        formId: undefined,
        formUrl: parsedId.url,
        formLabel: 'Linked Timetable Survey',
      });
    }
    setUrlInput('');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-xs font-medium text-slate-500 tabular-nums">
            Mimosa Student Portal ·{' '}
            {!surveyConfig.timeLimitEnabled
              ? 'Survey open continuously'
              : windowState === 'open'
                ? !Number.isNaN(closesMs)
                  ? `Open · Closes in ${formatDuration(closesMs - nowMs)}`
                  : 'Open'
                : windowState === 'upcoming'
                  ? `Scheduled · Opens in ${formatDuration(opensMs - nowMs)}`
                  : 'Survey window closed'}
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            Timetable Survey
          </h2>
        </div>

        <button
          type="button"
          onClick={() => setShowSettings((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
        >
          <Settings2 className="h-3.5 w-3.5" />
          {showSettings ? 'Hide Timer & Form Settings' : 'Configure Timer & Form'}
        </button>
      </div>

      <div
        className={`grid gap-6 ${
          showSettings ? 'lg:grid-cols-[360px_minmax(0,1fr)]' : 'grid-cols-1'
        } items-start`}
      >
        {showSettings && (
          <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
            {/* Survey Form Source */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">1. Survey Google Form</h3>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Pick from Google Drive
                </label>
                <select
                  value={surveyConfig.formId ?? ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) return;
                    const match = driveForms.find((f) => f.id === id);
                    onUpdateSurveyConfig({
                      ...surveyConfig,
                      formId: id,
                      formUrl: undefined,
                      formLabel: match?.name || 'Timetable Survey',
                    });
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                >
                  <option value="">Choose a Google Form...</option>
                  {driveForms.map((df) => (
                    <option key={df.id} value={df.id}>
                      {df.name}
                    </option>
                  ))}
                </select>
              </div>

              <form onSubmit={handleLinkByUrl} noValidate className="space-y-1.5">
                <label className="block text-xs font-medium text-slate-700">
                  Or Paste Form Link / ID
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://docs.google.com/forms/..."
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    Link
                  </button>
                </div>
              </form>
            </div>

            {/* Limited Time Window Settings */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">2. Limited Time Window</h3>
                  <p className="text-[11px] text-slate-500">
                    Restrict survey access to specific dates & times
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={surveyConfig.timeLimitEnabled}
                  onChange={(e) =>
                    onUpdateSurveyConfig({
                      ...surveyConfig,
                      timeLimitEnabled: e.target.checked,
                    })
                  }
                  aria-label="Enable limited time window"
                  className="h-4 w-4 rounded border-slate-300 text-blue-600"
                />
              </div>

              {surveyConfig.timeLimitEnabled && (
                <div className="space-y-3 pt-1">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: '1 Hour', mins: 60 },
                      { label: '24 Hours', mins: 60 * 24 },
                      { label: '7 Days', mins: 60 * 24 * 7 },
                    ].map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => handleApplyWindowPreset(preset.mins)}
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:border-blue-600 hover:text-blue-600"
                      >
                        Open {preset.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        const past = new Date(Date.now() - 60000);
                        onUpdateSurveyConfig({
                          ...surveyConfig,
                          timeLimitEnabled: true,
                          closesAt: toDatetimeLocalValue(past),
                        });
                      }}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700 hover:bg-rose-100"
                    >
                      Close Now
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Opens At
                    </label>
                    <input
                      type="datetime-local"
                      value={surveyConfig.opensAt}
                      onChange={(e) =>
                        onUpdateSurveyConfig({ ...surveyConfig, opensAt: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Closes At
                    </label>
                    <input
                      type="datetime-local"
                      value={surveyConfig.closesAt}
                      onChange={(e) =>
                        onUpdateSurveyConfig({ ...surveyConfig, closesAt: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Closed Window Message
                    </label>
                    <textarea
                      rows={2}
                      value={surveyConfig.closedMessage}
                      onChange={(e) =>
                        onUpdateSurveyConfig({
                          ...surveyConfig,
                          closedMessage: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>
                </div>
              )}
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 text-rose-600 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}
          </aside>
        )}

        {/* Survey Runner Stage */}
        <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 sm:p-8 min-h-[540px]">
          {isLoading ? (
            <div className="flex h-[420px] flex-col items-center justify-center text-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              <p className="mt-3 text-xs font-medium text-slate-600">
                Loading timetable survey...
              </p>
            </div>
          ) : !loadedForm ? (
            <div className="flex h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <Clock className="h-7 w-7 text-slate-400" />
              <h3 className="mt-3 text-sm font-bold text-slate-900">
                Link a Google Form for Timetable Survey
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                Choose a survey form from Google Drive or paste its link, then optionally set an open/close time window.
              </p>
            </div>
          ) : windowState === 'upcoming' ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-amber-200 bg-white p-8 text-center">
              <Clock className="mx-auto h-7 w-7 text-amber-600" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">
                {loadedForm.title} Opens Soon
              </h3>
              <p className="mt-2 text-xs text-slate-600">
                Scheduled to open on {new Date(opensMs).toLocaleString()}
              </p>
              <p className="mt-4 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {formatDuration(opensMs - nowMs)}
              </p>
            </div>
          ) : windowState === 'closed' ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center">
              <Lock className="mx-auto h-7 w-7 text-slate-500" />
              <h3 className="mt-3 text-lg font-bold text-slate-900">
                {loadedForm.title} is Closed
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                {surveyConfig.closedMessage}
              </p>
              {!Number.isNaN(closesMs) && (
                <p className="mt-4 text-xs text-slate-500">
                  Survey closed on {new Date(closesMs).toLocaleString()}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-4">
              {surveyConfig.timeLimitEnabled && !Number.isNaN(closesMs) && (
                <div className="mx-auto flex max-w-[740px] items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
                  <span className="font-semibold">Survey window is open</span>
                  <span className="font-mono font-bold tabular-nums">
                    Closes in {formatDuration(closesMs - nowMs)}
                  </span>
                </div>
              )}

              <InteractiveAppRunner
                key={loadedForm.formId || loadedForm.title}
                form={loadedForm}
                config={{
                  ...appConfig,
                  startButtonText: 'Start Survey',
                  ctaText: 'Submit Survey',
                  thankYouTitle: 'Timetable survey submitted',
                  thankYouMessage:
                    'Thank you! Your timetable preferences have been recorded.',
                }}
                viewport="desktop"
                onSubmitRegistration={onSubmitSurvey}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
