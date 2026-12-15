import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  FilePlus2,
  LayoutGrid,
  Plus,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-react';
import type { DriveFileItem, SheetRosterData } from '../types/form';

interface TimetableViewerPanelProps {
  driveSheets: DriveFileItem[];
  timetable: SheetRosterData | null;
  isLoading: boolean;
  error: string | null;
  onSelectSheet: (spreadsheetId: string) => void;
  onSwitchTab: (tabTitle: string) => void;
  onRefresh: () => void;
  onRequestCreateTimetableSheet: (title: string) => void;
  onRequestAddTimetableRow: (rowValues: string[]) => void;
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

export const TimetableViewerPanel: React.FC<TimetableViewerPanelProps> = ({
  driveSheets,
  timetable,
  isLoading,
  error,
  onSelectSheet,
  onSwitchTab,
  onRefresh,
  onRequestCreateTimetableSheet,
  onRequestAddTimetableRow,
}) => {
  const [viewMode, setViewMode] = useState<'schedule' | 'table'>('schedule');
  const [searchQuery, setSearchQuery] = useState('');
  const [dayFilter, setDayFilter] = useState('ALL');
  const [newSheetTitle, setNewSheetTitle] = useState('Mimosa Academic Timetable');
  const [showAddRow, setShowAddRow] = useState(false);
  const [newRowInputs, setNewRowInputs] = useState<Record<number, string>>({});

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

  const filteredRows = useMemo(() => {
    if (!timetable) return [];
    const q = searchQuery.trim().toLowerCase();
    return timetable.rows.filter((row) => {
      if (dayFilter !== 'ALL' && colMap.day !== -1) {
        if ((row.values[colMap.day] ?? '').trim().toLowerCase() !== dayFilter.toLowerCase()) {
          return false;
        }
      }
      if (!q) return true;
      return row.values.some((v) => v.toLowerCase().includes(q));
    });
  }, [timetable, searchQuery, dayFilter, colMap.day]);

  const groupedByDay = useMemo(() => {
    if (!timetable) return [];
    const groups = new Map<string, typeof filteredRows>();
    for (const row of filteredRows) {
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
  }, [timetable, filteredRows, colMap.day]);

  const handleAddRowSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!timetable) return;
    const rowValues = timetable.headers.map((_, idx) => (newRowInputs[idx] ?? '').trim());
    onRequestAddTimetableRow(rowValues);
    setNewRowInputs({});
    setShowAddRow(false);
  };

  return (
    <div className="space-y-5">
      {/* Header & Sheet Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Mimosa Student Portal · Live Schedule Connected to Google Sheets
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            Timetable Viewer
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={timetable?.spreadsheetId ?? ''}
            onChange={(e) => e.target.value && onSelectSheet(e.target.value)}
            aria-label="Select Timetable Sheet"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-blue-600"
          >
            <option value="">Choose a Timetable Sheet from Drive...</option>
            {driveSheets.map((sheet) => (
              <option key={sheet.id} value={sheet.id}>
                {sheet.name}
              </option>
            ))}
          </select>

          {timetable && (
            <>
              <button
                type="button"
                onClick={onRefresh}
                disabled={isLoading}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => setShowAddRow((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Session
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <AlertCircle className="mt-0.5 h-4 w-4 text-rose-600 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {!timetable ? (
        <div className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-7 space-y-4">
            <div className="flex items-center gap-2.5 text-slate-900">
              <CalendarDays className="h-5 w-5 text-blue-600" />
              <h3 className="text-base font-bold">Open an Existing Timetable Sheet</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Select any Google Sheet in your Drive containing your class days, times, rooms, and subjects.
            </p>
            {driveSheets.length > 0 ? (
              <div className="max-h-[240px] space-y-1.5 overflow-y-auto pr-1">
                {driveSheets.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onSelectSheet(s.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 text-left text-xs font-semibold text-slate-800 hover:border-blue-600 hover:bg-blue-50/40"
                  >
                    <span className="truncate">{s.name}</span>
                    <span className="text-blue-600 shrink-0">Open →</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                No Google Sheets found in Drive yet. Create a new timetable sheet on the right.
              </p>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-7 space-y-4">
            <div className="flex items-center gap-2.5 text-slate-900">
              <FilePlus2 className="h-5 w-5 text-emerald-600" />
              <h3 className="text-base font-bold">Create a New Timetable Sheet in Drive</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Generate a ready-to-use Google Sheet in your Drive with columns for Day, Start Time, End Time, Course / Session, Cohort / Grade, Room, Instructor, and Notes.
            </p>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Timetable Spreadsheet Name
                </label>
                <input
                  type="text"
                  value={newSheetTitle}
                  onChange={(e) => setNewSheetTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
              <button
                type="button"
                onClick={() => onRequestCreateTimetableSheet(newSheetTitle)}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FilePlus2 className="h-3.5 w-3.5" />
                Create Timetable Sheet
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Add Session Inline Panel */}
          {showAddRow && (
            <form
              onSubmit={handleAddRowSubmit}
              className="rounded-2xl border border-blue-200 bg-white p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Add Session to "{timetable.spreadsheetTitle}"
                </h3>
                <button
                  type="button"
                  onClick={() => setShowAddRow(false)}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-4">
                {timetable.headers.map((header, idx) => (
                  <div key={idx}>
                    <label className="block text-xs font-medium text-slate-700">{header}</label>
                    <input
                      type="text"
                      value={newRowInputs[idx] ?? ''}
                      onChange={(e) =>
                        setNewRowInputs((prev) => ({ ...prev, [idx]: e.target.value }))
                      }
                      placeholder={header}
                      className="mt-1 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                    />
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Append Row to Google Sheet
                </button>
              </div>
            </form>
          )}

          {/* Filter & View Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search subject, room, instructor..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              {availableDays.length > 0 && (
                <select
                  value={dayFilter}
                  onChange={(e) => setDayFilter(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                >
                  <option value="ALL">All Days</option>
                  {availableDays.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              )}

              {timetable.tabs.length > 1 && (
                <select
                  value={timetable.activeTab}
                  onChange={(e) => onSwitchTab(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
                >
                  {timetable.tabs.map((t) => (
                    <option key={t.sheetId} value={t.title}>
                      Tab: {t.title}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 shrink-0">
              <button
                type="button"
                onClick={() => setViewMode('schedule')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                  viewMode === 'schedule' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                Schedule View
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium ${
                  viewMode === 'table' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" />
                Table View
              </button>
            </div>
          </div>

          {/* Timetable Content */}
          {filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center">
              <p className="text-sm font-semibold text-slate-800">No timetable sessions found</p>
              <p className="mt-1 text-xs text-slate-500">
                Click "Add Session" above or edit rows directly in "{timetable.spreadsheetTitle}" on Google Drive.
              </p>
            </div>
          ) : viewMode === 'schedule' ? (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {groupedByDay.map(([day, rows]) => (
                <div
                  key={day}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
                    <h3 className="text-sm font-bold text-slate-900">{day}</h3>
                    <span className="font-mono text-xs text-slate-500 tabular-nums">
                      {rows.length} {rows.length === 1 ? 'session' : 'sessions'}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {rows.map((r) => {
                      const titleVal =
                        colMap.title !== -1
                          ? r.values[colMap.title]
                          : r.values.find((v, i) => i !== colMap.day && v.trim()) || 'Session';
                      const startVal = colMap.start !== -1 ? r.values[colMap.start] : '';
                      const endVal = colMap.end !== -1 ? r.values[colMap.end] : '';
                      const timeText =
                        startVal && endVal ? `${startVal} – ${endVal}` : startVal || endVal;
                      const roomVal = colMap.room !== -1 ? r.values[colMap.room] : '';
                      const instVal = colMap.instructor !== -1 ? r.values[colMap.instructor] : '';
                      const cohortVal = colMap.cohort !== -1 ? r.values[colMap.cohort] : '';

                      return (
                        <div key={r.rowNumber} className="p-4 space-y-1">
                          {timeText && (
                            <p className="font-mono text-xs font-semibold text-blue-600 tabular-nums">
                              {timeText}
                            </p>
                          )}
                          <p className="text-sm font-semibold text-slate-900">{titleVal}</p>
                          <p className="text-xs text-slate-500">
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
            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50">
                    {timetable.headers.map((h, i) => (
                      <th key={i} className="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.map((r) => (
                    <tr key={r.rowNumber} className="hover:bg-slate-50/60">
                      {r.values.map((val, ci) => (
                        <td key={ci} className="px-4 py-3 text-slate-800 whitespace-nowrap">
                          {val || '—'}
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
