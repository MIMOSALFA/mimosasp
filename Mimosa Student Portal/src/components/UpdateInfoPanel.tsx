import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  GitBranch,
  Link2,
  Plus,
  SlidersHorizontal,
  Trash2,
  UserCog,
} from 'lucide-react';
import { parsePublicFormOrHtmlSmart } from '../lib/drivePortalSync';
import { applySavedPathwayMetadata } from '../lib/pathwayStorage';
import { fetchGoogleFormById, parseGoogleFormIdentifier } from '../lib/googleWorkspace';
import type {
  AnswerValue,
  AppCustomization,
  DriveFileItem,
  ParsedForm,
  PortalFormLink,
} from '../types/form';
import { InteractiveAppRunner } from './InteractiveAppRunner';

interface UpdateInfoPanelProps {
  token: string;
  driveForms: DriveFileItem[];
  assignedForms: PortalFormLink[];
  activeAssignedId?: string;
  config: AppCustomization;
  onAssignForm: (entry: PortalFormLink) => void;
  onSelectAssignedForm: (id: string) => void;
  onRemoveAssignedForm: (id: string) => void;
  onLoadedFormResolved?: (entry: PortalFormLink, form: ParsedForm) => void;
  onSubmitFormResponse: (
    answers: Record<string, AnswerValue>,
    form: ParsedForm
  ) => Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'>;
  onOpenInWorkspace: (form: ParsedForm, dest: 'customize' | 'pathways') => void;
}

export const UpdateInfoPanel: React.FC<UpdateInfoPanelProps> = ({
  token,
  driveForms,
  assignedForms,
  activeAssignedId,
  config,
  onAssignForm,
  onSelectAssignedForm,
  onRemoveAssignedForm,
  onLoadedFormResolved,
  onSubmitFormResponse,
  onOpenInWorkspace,
}) => {
  const [urlInput, setUrlInput] = useState('');
  const [selectedDriveId, setSelectedDriveId] = useState('');
  const [loadedForm, setLoadedForm] = useState<ParsedForm | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runnerKey, setRunnerKey] = useState(0);

  const activeEntry =
    assignedForms.find((f) => f.id === activeAssignedId) ?? assignedForms[0] ?? null;

  useEffect(() => {
    if (!activeEntry) {
      setLoadedForm(null);
      return;
    }

    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        let parsed: ParsedForm;
        if (activeEntry.kind === 'drive_form_id') {
          parsed = await fetchGoogleFormById(token, activeEntry.id);
        } else {
          parsed = await parsePublicFormOrHtmlSmart(activeEntry.id);
        }
        if (!cancelled) {
          const { form: withLocal } = applySavedPathwayMetadata(parsed);
          setLoadedForm(withLocal);
          onLoadedFormResolved?.(activeEntry, withLocal);
          setRunnerKey((k) => k + 1);
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err instanceof Error ? err.message : 'Unable to load the selected update form.'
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
  }, [activeEntry?.id, activeEntry?.kind, token]);

  const handleAddFromDrive = () => {
    if (!selectedDriveId) return;
    const found = driveForms.find((f) => f.id === selectedDriveId);
    if (!found) return;
    onAssignForm({
      id: found.id,
      label: found.name,
      kind: 'drive_form_id',
    });
    setSelectedDriveId('');
  };

  const handleAddByUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsedId = parseGoogleFormIdentifier(urlInput);
    if (parsedId.kind === 'invalid') {
      setErrorMsg(parsedId.message);
      return;
    }
    if (parsedId.kind === 'drive_form_id') {
      const match = driveForms.find((d) => d.id === parsedId.formId);
      onAssignForm({
        id: parsedId.formId,
        label: match?.name || `Form (${parsedId.formId.slice(0, 8)}…)`,
        kind: 'drive_form_id',
      });
    } else {
      onAssignForm({
        id: parsedId.url,
        label: 'Linked Update Form',
        kind: 'public_url',
      });
    }
    setUrlInput('');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Mimosa Student Portal · Separate Forms for Student Record Updates
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            Update Personal Information
          </h2>
        </div>

        {loadedForm && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenInWorkspace(loadedForm, 'customize')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Customize Form
            </button>
            <button
              type="button"
              onClick={() => onOpenInWorkspace(loadedForm, 'pathways')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Pathway Tree
            </button>
          </div>
        )}
      </div>

      {/* Main Split: Form Selector & Live Runner */}
      <div className="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)] items-start">
        <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Personal Info Update Forms</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Assign one or more separate Google Forms (e.g., Contact Update, Guardian Info, Medical Update).
            </p>
          </div>

          {/* Assigned Forms List */}
          {assignedForms.length > 0 ? (
            <div className="space-y-2">
              {assignedForms.map((item) => {
                const isActive = activeEntry?.id === item.id;
                return (
                  <div
                    key={item.id}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs transition-colors ${
                      isActive
                        ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                        : 'border-slate-200 hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectAssignedForm(item.id)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <UserCog className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                      <span className="truncate font-semibold">{item.label}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveAssignedForm(item.id)}
                      title="Unlink from Update Info list"
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
              No update forms added yet. Pick one from Drive or paste a Google Form URL below.
            </div>
          )}

          {/* Pick from Drive Forms */}
          <div className="border-t border-slate-100 pt-4 space-y-2">
            <label className="block text-xs font-semibold text-slate-800">
              Add from Google Drive
            </label>
            <div className="flex gap-2">
              <select
                value={selectedDriveId}
                onChange={(e) => setSelectedDriveId(e.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-800 outline-none focus:border-blue-600"
              >
                <option value="">Choose a Google Form...</option>
                {driveForms.map((df) => (
                  <option key={df.id} value={df.id}>
                    {df.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedDriveId}
                onClick={handleAddFromDrive}
                className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40 shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </div>
          </div>

          {/* Add by URL or Form ID */}
          <form onSubmit={handleAddByUrl} noValidate className="border-t border-slate-100 pt-4 space-y-2">
            <label className="block text-xs font-semibold text-slate-800">
              Or Paste Google Form Link / ID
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

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </aside>

        {/* Live Update Form Runner */}
        <div className="rounded-2xl border border-slate-200 bg-[#F8FAFC] p-5 sm:p-8 min-h-[540px]">
          {isLoading ? (
            <div className="flex h-[420px] flex-col items-center justify-center text-center">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              <p className="mt-3 text-xs font-medium text-slate-600">
                Loading personal information update form...
              </p>
            </div>
          ) : loadedForm ? (
            <InteractiveAppRunner
              key={`${loadedForm.formId || loadedForm.title}_${runnerKey}`}
              form={loadedForm}
              config={{
                ...config,
                startButtonText: 'Begin Information Update',
                ctaText: 'Submit Update',
                thankYouTitle: 'Personal information updated',
                thankYouMessage:
                  'Your updated details have been recorded. Thank you for keeping Mimosa student records current.',
              }}
              viewport="desktop"
              onSubmitRegistration={onSubmitFormResponse}
            />
          ) : (
            <div className="flex h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
              <UserCog className="h-7 w-7 text-slate-400" />
              <h3 className="mt-3 text-sm font-bold text-slate-900">
                Assign a Personal Information Update Form
              </h3>
              <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600">
                Select any Google Form from your Drive on the left (such as an Address Change, Guardian Update, or Emergency Contact form) to run it directly inside the Mimosa Student Portal.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
