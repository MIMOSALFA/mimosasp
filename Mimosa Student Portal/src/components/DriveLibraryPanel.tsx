import React, { useState } from 'react';
import {
  ArrowRight,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Link2,
  Play,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { DriveFileItem } from '../types/form';

interface DriveLibraryPanelProps {
  forms: DriveFileItem[];
  sheets: DriveFileItem[];
  isLoading: boolean;
  isLoadingFormInput: boolean;
  error: string | null;
  activeDriveId: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onRefresh: () => void;
  onLoadByUrlOrId: (input: string) => void;
  onSelectForm: (file: DriveFileItem, destination?: 'kiosk' | 'customize') => void;
  onSelectSheet: (file: DriveFileItem) => void;
  onRequestCreateForm: (title: string, description: string) => void;
  onRequestCreateSheet: (title: string) => void;
}

export const DriveLibraryPanel: React.FC<DriveLibraryPanelProps> = ({
  forms,
  sheets,
  isLoading,
  isLoadingFormInput,
  error,
  activeDriveId,
  searchQuery,
  onSearchChange,
  onRefresh,
  onLoadByUrlOrId,
  onSelectForm,
  onSelectSheet,
  onRequestCreateForm,
  onRequestCreateSheet,
}) => {
  const [createKind, setCreateKind] = useState<'form' | 'sheet' | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [formLinkInput, setFormLinkInput] = useState('');

  const handleStartCreate = (kind: 'form' | 'sheet') => {
    setCreateKind(kind);
    setNewTitle(kind === 'form' ? 'Student Registration Form' : 'Student Registration Roster');
    setNewDesc('Please complete your student registration details below.');
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!createKind) return;
    const title =
      newTitle.trim() ||
      (createKind === 'form' ? 'Student Registration Form' : 'Student Registration Roster');
    if (createKind === 'form') {
      onRequestCreateForm(title, newDesc.trim());
    } else {
      onRequestCreateSheet(title);
    }
    setCreateKind(null);
  };

  const handleLinkSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onLoadByUrlOrId(formLinkInput);
  };

  return (
    <div className="space-y-6">
      {/* Top Action & Direct Form Loader Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-slate-500">
              Google Drive Hub · Forms & Registration Spreadsheets
            </p>
            <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
              Load, Customize, or Create a Registration Form
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleStartCreate('form')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <FolderPlus className="h-3.5 w-3.5 text-blue-600" />
              New Registration Form
            </button>
            <button
              type="button"
              onClick={() => handleStartCreate('sheet')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              New Roster Sheet
            </button>
          </div>
        </div>

        {/* Paste any Google Form URL or Form ID */}
        <form onSubmit={handleLinkSubmit} noValidate className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <label htmlFor="drive-form-link-input" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Link2 className="h-3.5 w-3.5 text-blue-600" />
              Load a specific Google Form by Link or Form ID
            </label>
            <span className="text-xs text-slate-500">
              Supports <span className="font-mono">/edit</span> links (editable), <span className="font-mono">/viewform</span>, or <span className="font-mono">forms.gle</span>
            </span>
          </div>
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              id="drive-form-link-input"
              type="text"
              value={formLinkInput}
              onChange={(e) => setFormLinkInput(e.target.value)}
              placeholder="Paste https://docs.google.com/forms/d/.../edit or viewform link..."
              className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-xs text-slate-900 outline-none transition-colors focus:border-blue-600 sm:text-sm"
            />
            <button
              type="submit"
              disabled={isLoadingFormInput}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isLoadingFormInput ? 'Loading Form...' : 'Load & Customize'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>

        {createKind && (
          <form
            onSubmit={handleCreateSubmit}
            className="mt-4 rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3"
          >
            <p className="text-xs font-semibold text-slate-900">
              {createKind === 'form'
                ? 'Create a Student Registration Google Form in Drive'
                : 'Create a Student Registration Roster Sheet in Drive'}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">Title in Google Drive</label>
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
              {createKind === 'form' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700">Registration instructions</label>
                  <input
                    type="text"
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                  />
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateKind(null)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-blue-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Review & Create in Drive
              </button>
            </div>
          </form>
        )}

        {/* Search Drive Files Bar */}
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter forms and spreadsheets in your Google Drive..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
            />
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh Drive
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
            {error}
          </div>
        )}
      </div>

      {/* Two-Column Drive Browser: Google Forms & Google Sheets */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Google Forms Column */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-blue-600" />
              <h3 className="text-sm font-semibold text-slate-900">Your Google Forms</h3>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{forms.length} in Drive</span>
          </div>

          {isLoading ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : forms.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-800">No Google Forms found</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a new Student Registration Form above, or paste a Google Form link to load it.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {forms.map((file) => {
                const isSelected = activeDriveId === file.id;
                return (
                  <div
                    key={file.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 transition-colors ${
                      isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{file.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        Google Form
                        {file.modifiedTime
                          ? ` · Updated ${new Date(file.modifiedTime).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open ${file.name} in Google Forms`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectForm(file, 'customize')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        Customize
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectForm(file, 'kiosk')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3" />
                        Run Kiosk
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Google Sheets Column */}
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
              <h3 className="text-sm font-semibold text-slate-900">Your Registration Sheets</h3>
            </div>
            <span className="text-xs text-slate-500 tabular-nums">{sheets.length} in Drive</span>
          </div>

          {isLoading ? (
            <div className="space-y-2 p-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 animate-pulse rounded-xl bg-slate-100" />
              ))}
            </div>
          ) : sheets.length === 0 ? (
            <div className="p-8 text-center">
              <p className="text-sm font-medium text-slate-800">No Google Sheets found</p>
              <p className="mt-1 text-xs text-slate-500">
                Create a Student Registration Roster Sheet above to start checking in students.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {sheets.map((file) => {
                const isSelected = activeDriveId === file.id;
                return (
                  <div
                    key={file.id}
                    className={`flex items-center justify-between gap-3 px-5 py-3.5 transition-colors ${
                      isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900">{file.name}</p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        Google Sheet
                        {file.modifiedTime
                          ? ` · Updated ${new Date(file.modifiedTime).toLocaleDateString()}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {file.webViewLink && (
                        <a
                          href={file.webViewLink}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open ${file.name} in Google Sheets`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onSelectSheet(file)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:border-blue-600 hover:text-blue-600 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3" />
                        Open Roster
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
