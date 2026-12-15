import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { FormResponseRecord, ParsedForm, SheetRosterData } from '../types/form';

interface StudentRosterPanelProps {
  activeForm: ParsedForm | null;
  roster: SheetRosterData | null;
  responses: FormResponseRecord[];
  isLoadingRoster: boolean;
  isLoadingResponses: boolean;
  rosterError: string | null;
  onRefresh: () => void;
  onSwitchTab: (tabTitle: string) => void;
  onRequestCheckInToggle: (rowNumber: number, colIndex: number, studentLabel: string, nextStatus: string) => void;
  onRequestAddCheckInColumn: () => void;
  onRequestCreateRosterSheet: () => void;
  onSwitchToIntake: () => void;
}

export const StudentRosterPanel: React.FC<StudentRosterPanelProps> = ({
  activeForm,
  roster,
  responses,
  isLoadingRoster,
  isLoadingResponses,
  rosterError,
  onRefresh,
  onSwitchTab,
  onRequestCheckInToggle,
  onRequestAddCheckInColumn,
  onRequestCreateRosterSheet,
  onSwitchToIntake,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'checked_in' | 'pending'>('all');
  const [viewSource, setViewSource] = useState<'sheet' | 'responses'>(roster ? 'sheet' : 'responses');

  const checkInColIndex = useMemo(() => {
    if (!roster) return -1;
    return roster.headers.findIndex((h) => {
      const low = h.trim().toLowerCase();
      return low === 'check-in status' || low === 'check in status' || low === 'checkin' || low === 'status';
    });
  }, [roster]);

  const effectiveView = roster && viewSource === 'sheet' ? 'sheet' : responses.length > 0 && !roster ? 'responses' : viewSource;

  const filteredSheetRows = useMemo(() => {
    if (!roster) return [];
    const q = searchQuery.trim().toLowerCase();
    return roster.rows.filter((row) => {
      const matchesSearch = !q || row.values.some((v) => v.toLowerCase().includes(q));
      if (!matchesSearch) return false;
      if (statusFilter === 'all' || checkInColIndex === -1) return true;
      const statusVal = (row.values[checkInColIndex] || '').trim().toLowerCase();
      const isCheckedIn = statusVal === 'checked in' || statusVal === 'present' || statusVal === 'yes';
      return statusFilter === 'checked_in' ? isCheckedIn : !isCheckedIn;
    });
  }, [roster, searchQuery, statusFilter, checkInColIndex]);

  const sheetStats = useMemo(() => {
    if (!roster) return { total: 0, checkedIn: 0, pending: 0 };
    const total = roster.rows.length;
    if (checkInColIndex === -1) return { total, checkedIn: 0, pending: total };
    let checkedIn = 0;
    for (const row of roster.rows) {
      const s = (row.values[checkInColIndex] || '').trim().toLowerCase();
      if (s === 'checked in' || s === 'present' || s === 'yes') checkedIn++;
    }
    return { total, checkedIn, pending: total - checkedIn };
  }, [roster, checkInColIndex]);

  const filteredResponses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return responses;
    return responses.filter(
      (r) =>
        (r.respondentEmail?.toLowerCase().includes(q) ?? false) ||
        Object.values(r.answersByQuestionTitle).some((val) => val.toLowerCase().includes(q))
    );
  }, [responses, searchQuery]);

  const responseColumns = useMemo(() => {
    const cols = new Set<string>();
    for (const r of responses) {
      for (const key of Object.keys(r.answersByQuestionTitle)) {
        cols.add(key);
      }
    }
    return Array.from(cols);
  }, [responses]);

  if (!activeForm && !roster) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
        <p className="text-sm font-semibold text-slate-900">No registration roster selected</p>
        <p className="mt-1.5 text-xs text-slate-500">
          Choose a Google Form or Google Sheet from the Drive Library to manage student check-ins.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & KPI Summary */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {roster ? `Google Sheet: ${roster.spreadsheetTitle}` : `Google Form: ${activeForm?.title}`}
              {roster ? ` · Tab: ${roster.activeTab}` : ''}
            </p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">Student Roster & Check-In Desk</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {roster && (
              <a
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(roster.spreadsheetId)}/edit`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Open in Sheets
              </a>
            )}
            <button
              type="button"
              onClick={onSwitchToIntake}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Register Walk-In
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoadingRoster || isLoadingResponses}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoadingRoster || isLoadingResponses ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50">
          <div className="p-3.5">
            <p className="text-xs text-slate-500">Total Registered</p>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {effectiveView === 'sheet' ? sheetStats.total : responses.length}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-slate-500">Checked In</p>
            <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
              {effectiveView === 'sheet' ? sheetStats.checkedIn : '—'}
            </p>
          </div>
          <div className="p-3.5">
            <p className="text-xs text-slate-500">Awaiting Arrival</p>
            <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
              {effectiveView === 'sheet' ? sheetStats.pending : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Controls Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {activeForm?.formId && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
              <button
                type="button"
                onClick={() => setViewSource('sheet')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  effectiveView === 'sheet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sheet Roster ({roster?.rows.length ?? 0})
              </button>
              <button
                type="button"
                onClick={() => setViewSource('responses')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  effectiveView === 'responses' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Form Responses ({responses.length})
              </button>
            </div>
          )}

          {effectiveView === 'sheet' && roster && roster.tabs.length > 1 && (
            <select
              value={roster.activeTab}
              onChange={(e) => onSwitchTab(e.target.value)}
              aria-label="Select spreadsheet tab"
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-600"
            >
              {roster.tabs.map((tab) => (
                <option key={tab.sheetId} value={tab.title}>
                  Tab: {tab.title}
                </option>
              ))}
            </select>
          )}

          {effectiveView === 'sheet' && roster && checkInColIndex !== -1 && (
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'checked_in', label: 'Checked In' },
                  { id: 'pending', label: 'Waiting' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setStatusFilter(f.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === f.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search student name, ID, email..."
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {rosterError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          {rosterError}
        </div>
      )}

      {/* Main Data View */}
      {effectiveView === 'sheet' ? (
        !roster ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center">
            <p className="text-sm font-semibold text-slate-900">
              No Google Sheet roster is linked to this form yet
            </p>
            <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
              Create a Student Registration Sheet in your Google Drive to track walk-ins and mark students Checked In, or switch to the Form Responses tab above.
            </p>
            <button
              type="button"
              onClick={onRequestCreateRosterSheet}
              className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Roster Sheet in Drive
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {checkInColIndex === -1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
                <span>
                  This spreadsheet does not have a <span className="font-semibold">Check-In Status</span> column yet.
                </span>
                <button
                  type="button"
                  onClick={onRequestAddCheckInColumn}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-900 hover:bg-slate-100 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Check-In Column
                </button>
              </div>
            )}

            {isLoadingRoster ? (
              <div className="space-y-2 p-4">
                {[1, 2, 3, 4].map((n) => (
                  <div key={n} className="h-10 animate-pulse rounded-lg bg-slate-100" />
                ))}
              </div>
            ) : filteredSheetRows.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {roster.rows.length === 0 ? 'No students registered in this sheet yet' : 'No matching students found'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {roster.rows.length === 0
                    ? 'Use Student Intake Kiosk mode to register the first student directly into this Google Sheet.'
                    : 'Try clearing your search or status filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3.5 py-2.5 font-semibold tabular-nums">#</th>
                      {roster.headers.map((h, i) => (
                        <th key={i} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                      {checkInColIndex !== -1 && (
                        <th className="px-3.5 py-2.5 text-right font-semibold whitespace-nowrap">
                          Check-In Action
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSheetRows.map((row) => {
                      const currentStatus =
                        checkInColIndex !== -1 ? (row.values[checkInColIndex] || '').trim() : '';
                      const isCheckedIn =
                        currentStatus.toLowerCase() === 'checked in' ||
                        currentStatus.toLowerCase() === 'present' ||
                        currentStatus.toLowerCase() === 'yes';
                      const studentLabel = row.values[1] || row.values[0] || `Row ${row.rowNumber}`;

                      return (
                        <tr key={row.rowNumber} className="hover:bg-slate-50/80">
                          <td className="px-3.5 py-2.5 font-mono text-slate-400 tabular-nums">
                            {row.rowNumber - 1}
                          </td>
                          {roster.headers.map((_, colIdx) => {
                            const cell = row.values[colIdx] || '—';
                            const isStatusCell = colIdx === checkInColIndex;
                            return (
                              <td
                                key={colIdx}
                                className={`px-3.5 py-2.5 max-w-[220px] truncate ${
                                  isStatusCell
                                    ? isCheckedIn
                                      ? 'font-semibold text-emerald-700'
                                      : 'text-slate-500'
                                    : 'text-slate-800'
                                }`}
                                title={cell}
                              >
                                {isStatusCell && !row.values[colIdx] ? 'Registered' : cell}
                              </td>
                            );
                          })}
                          {checkInColIndex !== -1 && (
                            <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  onRequestCheckInToggle(
                                    row.rowNumber,
                                    checkInColIndex,
                                    studentLabel,
                                    isCheckedIn ? 'Registered' : 'Checked In'
                                  )
                                }
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  isCheckedIn
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-blue-600 hover:text-blue-600'
                                }`}
                              >
                                {isCheckedIn ? (
                                  <>
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                    Checked In
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="h-3.5 w-3.5" />
                                    Check In
                                  </>
                                )}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          {isLoadingResponses ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-10 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </div>
          ) : filteredResponses.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-800">No form responses recorded yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Submit a student registration in the Intake Kiosk tab to see responses appear here.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-3.5 py-2.5 font-semibold whitespace-nowrap">Submitted</th>
                    {responseColumns.map((col) => (
                      <th key={col} className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredResponses.map((resp) => (
                    <tr key={resp.responseId} className="hover:bg-slate-50/80">
                      <td className="px-3.5 py-2.5 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                        {resp.submittedAt ? new Date(resp.submittedAt).toLocaleString() : '—'}
                      </td>
                      {responseColumns.map((col) => (
                        <td
                          key={col}
                          className="px-3.5 py-2.5 max-w-[240px] truncate text-slate-800"
                          title={resp.answersByQuestionTitle[col] || ''}
                        >
                          {resp.answersByQuestionTitle[col] || '—'}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
