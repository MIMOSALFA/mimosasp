import React, { useState } from 'react';
import {
  ArrowRight,
  CalendarDays,
  Check,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  GitBranch,
  RefreshCw,
  UserCog,
} from 'lucide-react';
import type {
  DriveFileItem,
  ParsedForm,
  PortalStateConfig,
  SheetRosterData,
} from '../types/form';

interface PortalHomePanelProps {
  activeRegForm: ParsedForm | null;
  portalConfig: PortalStateConfig;
  driveForms: DriveFileItem[];
  driveSheets: DriveFileItem[];
  timetableData: SheetRosterData | null;
  isSyncingDrivePortal?: boolean;
  onCreateDriveConfigSheet: () => void;
  onSyncDriveConfigSheet: () => void;
  onSelectDriveConfigSheet: (sheetId: string) => void;
  onPreviewAsGuest: () => void;
  onNavigate: (
    section: 'registration' | 'pathways' | 'kiosk' | 'update_info' | 'timetable' | 'survey'
  ) => void;
}

function getSurveyStatusSummary(survey: PortalStateConfig['survey']): string {
  if (!survey.formId && !survey.formUrl) {
    return 'Select a Google Form to launch your timetable survey';
  }
  if (!survey.timeLimitEnabled) {
    return `${survey.formLabel || 'Survey linked'} · Open (no time limit)`;
  }
  const now = Date.now();
  const opens = survey.opensAt ? new Date(survey.opensAt).getTime() : NaN;
  const closes = survey.closesAt ? new Date(survey.closesAt).getTime() : NaN;

  if (!Number.isNaN(opens) && now < opens) {
    return `Scheduled · Opens ${new Date(opens).toLocaleString()}`;
  }
  if (!Number.isNaN(closes) && now > closes) {
    return `Closed · Ended ${new Date(closes).toLocaleString()}`;
  }
  if (!Number.isNaN(closes)) {
    return `Open now · Closes ${new Date(closes).toLocaleString()}`;
  }
  return `${survey.formLabel || 'Survey linked'} · Active`;
}

export const PortalHomePanel: React.FC<PortalHomePanelProps> = ({
  activeRegForm,
  portalConfig,
  driveForms,
  driveSheets,
  timetableData,
  isSyncingDrivePortal = false,
  onCreateDriveConfigSheet,
  onSyncDriveConfigSheet,
  onSelectDriveConfigSheet,
  onPreviewAsGuest,
  onNavigate,
}) => {
  const [copiedLink, setCopiedLink] = useState(false);

  const driveConfigSheetId = portalConfig.driveConfigSheetId;
  const guestShareUrl =
    driveConfigSheetId && typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?portal=${encodeURIComponent(driveConfigSheetId)}`
      : '';

  const handleCopyGuestLink = async () => {
    if (!guestShareUrl) return;
    try {
      await navigator.clipboard.writeText(guestShareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadPortalConfigJson = () => {
    if (!driveConfigSheetId) return;
    const blob = new Blob(
      [JSON.stringify({ portalSheetId: driveConfigSheetId }, null, 2) + '\n'],
      { type: 'application/json' }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'portal-config.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Title Hero Banner */}
      <section className="rounded-2xl border border-slate-200 bg-white p-7 md:p-9">
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-slate-500">
              Persatuan Pendidikan Mimosa · Admin Workspace · {driveForms.length} Drive forms connected
            </p>
            <h1
              className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Mimosa Student Portal Administration
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-slate-600">
              Configure student registration forms and pathway trees, assign personal information update forms, manage class timetables from Google Sheets, and schedule timed timetable surveys. All data syncs directly to your Google Drive at zero cost.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onPreviewAsGuest}
              className="inline-flex items-center gap-2 rounded-xl border border-[#E5C4E8] bg-[#FAF2FC] px-4 py-2.5 text-xs font-semibold text-[#7A236A] hover:bg-[#F5E4FA] whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5" />
              Preview as Guest
            </button>
            <button
              type="button"
              onClick={() => onNavigate('registration')}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              Open Registration Workspace
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pathways')}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Pathway Tree
            </button>
          </div>
        </div>
      </section>

      {/* 4 Guided Portal Services Grid */}
      <section className="grid gap-5 md:grid-cols-2">
        {/* 01. Student Registration */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-semibold text-blue-600 tabular-nums">
                01 · Student Registration
              </span>
              <ClipboardList className="h-4 w-4 text-slate-400" />
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              Student Registration & Pathway Kiosk
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Load your registration Google Form, plan multi-pathway question sequences on the visual node tree, run student intake in kiosk mode, and check arrivals in Google Sheets.
            </p>
            <p className="mt-3 text-xs font-medium text-slate-500">
              {activeRegForm
                ? `Loaded: ${activeRegForm.title}`
                : 'Select or create a registration form in Drive Library'}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => onNavigate(activeRegForm ? 'kiosk' : 'registration')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {activeRegForm ? 'Launch Student Kiosk' : 'Choose Registration Form'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('pathways')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Plan Pathway Tree
            </button>
          </div>
        </div>

        {/* 02. Update Personal Information */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                02 · Update Personal Information
              </span>
              <UserCog className="h-4 w-4 text-slate-400" />
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              Student Profile & Record Updates
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Attach separate Google Forms for updating student contact details, emergency contacts, address changes, or medical notes—independently from registration.
            </p>
            <p className="mt-3 text-xs font-medium text-slate-500 tabular-nums">
              {portalConfig.updateInfoForms.length > 0
                ? `${portalConfig.updateInfoForms.length} update form${portalConfig.updateInfoForms.length === 1 ? '' : 's'} assigned`
                : 'No update forms assigned yet · Pick from Drive or paste link'}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('update_info')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Open Update Info Forms
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 03. Timetable Viewer */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-semibold text-violet-700 tabular-nums">
                03 · Timetable Viewer
              </span>
              <CalendarDays className="h-4 w-4 text-slate-400" />
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              Live Class & Session Schedule
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Connect any timetable Google Sheet from your Drive (or create a fresh schedule sheet) so students and staff can filter classes by day, cohort, room, or instructor.
            </p>
            <p className="mt-3 text-xs font-medium text-slate-500">
              {timetableData
                ? `Connected: ${timetableData.spreadsheetTitle} · ${timetableData.rows.length} sessions`
                : 'Pick or create a Timetable Google Sheet'}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('timetable')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              View Timetable
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* 04. Timetable Survey (Limited Time Window) */}
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="font-mono text-xs font-semibold text-amber-700 tabular-nums">
                04 · Timetable Survey
              </span>
              <Clock className="h-4 w-4 text-slate-400" />
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-slate-900">
              Timed Timetable Preference Survey
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              Run your timetable feedback or slot preference Google Form with an optional opening and closing date-time window and live countdown enforcement.
            </p>
            <p className="mt-3 text-xs font-medium text-slate-500">
              {getSurveyStatusSummary(portalConfig.survey)}
            </p>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={() => onNavigate('survey')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Open Timetable Survey
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </section>

      {/* Free Google Drive Storage & GitHub Pages Hosting Hub */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700">
              <FileSpreadsheet className="h-4 w-4" />
              Google Drive Cloud Storage · 100% Free GitHub Pages Ready
            </div>
            <h2 className="mt-1.5 text-base font-bold text-slate-900">
              Save All Portal Settings to Google Drive &amp; Share Without Cloud Billing
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Store your published registration forms, pathways, update links, timetable, and survey schedule inside a Google Sheet in your own Drive. Set that Config Sheet&apos;s Drive sharing to{' '}
              <strong className="font-semibold text-slate-800">
                Anyone with the link → Viewer
              </strong>{' '}
              so students on GitHub Pages can access the Guest Portal without signing in or paying any hosting fees.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!driveConfigSheetId ? (
              <button
                type="button"
                disabled={isSyncingDrivePortal}
                onClick={onCreateDriveConfigSheet}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {isSyncingDrivePortal ? 'Creating in Drive...' : 'Create Drive Config Sheet'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={isSyncingDrivePortal}
                  onClick={onSyncDriveConfigSheet}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isSyncingDrivePortal ? 'animate-spin' : ''}`}
                  />
                  {isSyncingDrivePortal ? 'Syncing...' : 'Sync Now to Drive'}
                </button>
                <a
                  href={`https://docs.google.com/spreadsheets/d/${driveConfigSheetId}/edit`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Open &amp; Share Sheet
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </>
            )}
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 text-xs">
          {driveSheets.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="drive-config-sheet-select" className="font-medium text-slate-600">
                Config Sheet:
              </label>
              <select
                id="drive-config-sheet-select"
                value={driveConfigSheetId || ''}
                onChange={(e) => e.target.value && onSelectDriveConfigSheet(e.target.value)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
              >
                <option value="">Select existing Drive Sheet...</option>
                {driveSheets.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {driveConfigSheetId && (
            <>
              <button
                type="button"
                onClick={() => void handleCopyGuestLink()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copiedLink ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedLink ? 'Guest Link Copied' : 'Copy Guest Portal Link'}
              </button>

              <button
                type="button"
                onClick={handleDownloadPortalConfigJson}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
                title="Drop into public/portal-config.json in your GitHub repo so the plain GitHub Pages URL loads this Drive sheet automatically."
              >
                <Download className="h-3.5 w-3.5" />
                Download portal-config.json
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
