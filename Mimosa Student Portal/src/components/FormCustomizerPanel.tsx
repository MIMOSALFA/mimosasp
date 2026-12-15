import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Download,
  ExternalLink,
  GitBranch,
  Play,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from 'lucide-react';
import { ACCENT_SWATCHES, APP_THEMES } from '../lib/themes';
import type {
  AppCustomization,
  AppLayoutMode,
  AppThemeId,
  DriveFileItem,
  FormField,
  FormOption,
  FormSection,
  ParsedForm,
  QuestionType,
} from '../types/form';
import { ImportFromFormModal } from './ImportFromFormModal';

interface FormCustomizerPanelProps {
  originalForm: ParsedForm | null;
  draftForm: ParsedForm | null;
  token: string | null;
  driveForms: DriveFileItem[];
  config: AppCustomization;
  onDraftChange: (updated: ParsedForm) => void;
  onConfigChange: (updated: AppCustomization) => void;
  onRequestSaveCopyToDrive: (edited: ParsedForm) => void;
  onRequestRevertToOriginal: () => void;
  onOpenDriveLibrary: () => void;
  onOpenPathwayTree?: () => void;
  onLaunchKiosk: () => void;
}

const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  short_text: 'Short Answer',
  paragraph: 'Long Answer',
  multiple_choice: 'Multiple Choice',
  dropdown: 'Dropdown',
  checkboxes: 'Checkboxes',
  linear_scale: 'Linear Scale',
  rating: 'Rating',
  grid_radio: 'Choice Grid',
  grid_checkbox: 'Checkbox Grid',
  date: 'Date',
  time: 'Time',
  section_text: 'Text Note',
  page_break: 'Section Break',
  unsupported: 'Unsupported',
};

const REGISTRATION_PRESETS: Array<{
  label: string;
  field: Omit<FormField, 'id' | 'entryId' | 'sectionIndex'>;
}> = [
  {
    label: 'Student ID',
    field: {
      title: 'Student ID Number',
      description: 'Enter your campus or school ID if assigned.',
      type: 'short_text',
      required: false,
      placeholder: 'e.g. STU-2026-0412',
    },
  },
  {
    label: 'Guardian Contact',
    field: {
      title: 'Parent / Emergency Contact Phone',
      description: 'Best number to reach a parent or guardian.',
      type: 'short_text',
      required: true,
      placeholder: '(555) 234-5678',
    },
  },
  {
    label: 'Grade / Cohort',
    field: {
      title: 'Grade or Program Level',
      type: 'dropdown',
      required: true,
      options: [
        { label: 'Grade 9 / Freshman' },
        { label: 'Grade 10 / Sophomore' },
        { label: 'Grade 11 / Junior' },
        { label: 'Grade 12 / Senior' },
        { label: 'Continuing Education' },
      ],
    },
  },
  {
    label: 'Session Track',
    field: {
      title: 'Preferred Orientation Session',
      type: 'multiple_choice',
      required: true,
      options: [
        { label: 'Morning Check-In (9:00 AM)' },
        { label: 'Afternoon Check-In (1:30 PM)' },
        { label: 'Evening Remote Session' },
      ],
    },
  },
  {
    label: 'Accommodations',
    field: {
      title: 'Dietary Needs or Accessibility Notes',
      type: 'paragraph',
      required: false,
      placeholder: 'Share anything our registration staff should prepare...',
    },
  },
];

export const FormCustomizerPanel: React.FC<FormCustomizerPanelProps> = ({
  originalForm,
  draftForm,
  token,
  driveForms,
  config,
  onDraftChange,
  onConfigChange,
  onRequestSaveCopyToDrive,
  onRequestRevertToOriginal,
  onOpenDriveLibrary,
  onOpenPathwayTree,
  onLaunchKiosk,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newQuestionType, setNewQuestionType] = useState<QuestionType>('short_text');
  const [showImportModal, setShowImportModal] = useState(false);

  useEffect(() => {
    if (draftForm && draftForm.fields.length > 0) {
      setExpandedId((prev) =>
        prev && draftForm.fields.some((f) => f.id === prev) ? prev : draftForm.fields[0].id
      );
    } else {
      setExpandedId(null);
    }
  }, [draftForm?.formId, draftForm?.title]);

  const hasUnsavedFormEdits = useMemo(() => {
    if (!originalForm || !draftForm) return false;
    const stripLocalPathway = ({ pathwayStartFieldId: _ps, ...form }: ParsedForm) => ({
      ...form,
      fields: form.fields.map(({ nodePosition: _np, defaultNextFieldId: _dn, inPathwayTree: _ipt, ...rest }) => ({
        ...rest,
        options: rest.options?.map(({ goToFieldId: _gf, ...optRest }) => optRest),
      })),
    });
    return (
      JSON.stringify(stripLocalPathway(originalForm)) !==
      JSON.stringify(stripLocalPathway(draftForm))
    );
  }, [originalForm, draftForm]);

  if (!draftForm) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
        <h2 className="text-lg font-bold text-slate-900">Load a Google Form to customize it</h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-600">
          Pick a form from your Drive Library or paste a Google Form link to customize questions, choices, and kiosk styling.
        </p>
        <button
          type="button"
          onClick={onOpenDriveLibrary}
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Browse Drive & Load Form
        </button>
      </div>
    );
  }

  const isDriveEditable = Boolean(draftForm.formId);

  const updateField = (id: string, patch: Partial<FormField>) => {
    onDraftChange({
      ...draftForm,
      fields: draftForm.fields.map((f) => (f.id === id ? { ...f, ...patch } : f)),
    });
  };

  const addQuestion = (preset?: Omit<FormField, 'id' | 'entryId' | 'sectionIndex'>) => {
    const newId = `new_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const type = preset?.type ?? newQuestionType;
    const needsOptions = type === 'multiple_choice' || type === 'checkboxes' || type === 'dropdown';
    const created: FormField = preset
      ? {
          id: newId,
          entryId: newId,
          sectionIndex: 0,
          ...preset,
        }
      : {
          id: newId,
          entryId: newId,
          title: 'New registration question',
          description: '',
          type,
          required: false,
          sectionIndex: 0,
          options: needsOptions ? [{ label: 'Option 1' }, { label: 'Option 2' }] : undefined,
          scaleMin: type === 'linear_scale' ? 1 : undefined,
          scaleMax: type === 'linear_scale' ? 5 : undefined,
        };

    onDraftChange({
      ...draftForm,
      fields: [...draftForm.fields, created],
    });
    setExpandedId(newId);
  };

  const removeField = (id: string) => {
    onDraftChange({
      ...draftForm,
      fields: draftForm.fields.filter((f) => f.id !== id),
    });
  };

  const handleMoveField = (idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= draftForm.fields.length) return;

    const copy = [...draftForm.fields];
    const [moved] = copy.splice(idx, 1);
    copy.splice(targetIdx, 0, moved);
    onDraftChange({ ...draftForm, fields: copy });
  };

  const updateOptionLabel = (field: FormField, optIdx: number, label: string) => {
    const nextOpts = (field.options ?? []).map((o, i) => (i === optIdx ? { ...o, label } : o));
    updateField(field.id, { options: nextOpts });
  };

  const addOption = (field: FormField) => {
    const nextOpts: FormOption[] = [
      ...(field.options ?? []),
      { label: `Option ${(field.options?.length ?? 0) + 1}` },
    ];
    updateField(field.id, { options: nextOpts });
  };

  const removeOption = (field: FormField, optIdx: number) => {
    const nextOpts = (field.options ?? []).filter((_, i) => i !== optIdx);
    updateField(field.id, { options: nextOpts });
  };

  const handleImportItems = (
    importedFields: FormField[],
    options: {
      importedSections?: FormSection[];
      applySourceLayout: boolean;
      sendToBank: boolean;
    }
  ) => {
    if (importedFields.length === 0 && (!options.importedSections || options.importedSections.length === 0)) {
      return;
    }

    let nextSections = [...draftForm.sections];
    let adjustedFields = importedFields;

    if (options.applySourceLayout && options.importedSections && options.importedSections.length > 0) {
      const baseIndex = nextSections.length;
      const indexMap = new Map<number, number>();
      const appendedSections = options.importedSections.map((sec, offset) => {
        const newIdx = baseIndex + offset;
        indexMap.set(sec.index, newIdx);
        return {
          ...sec,
          id: newIdx,
          index: newIdx,
        };
      });
      nextSections = [...nextSections, ...appendedSections];
      adjustedFields = importedFields.map((f) => ({
        ...f,
        sectionIndex: indexMap.get(f.sectionIndex) ?? 0,
      }));
    }

    onDraftChange({
      ...draftForm,
      sections: nextSections,
      fields: [...draftForm.fields, ...adjustedFields],
    });
    if (adjustedFields.length > 0) {
      setExpandedId(adjustedFields[0].id);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {isDriveEditable
              ? `Google Form in Drive · ${draftForm.fields.length} items`
              : `Public / Sheet Registration Form · ${draftForm.fields.length} items`}
          </p>
          <h2 className="mt-1 text-xl font-bold tracking-tight text-slate-900">
            Customize Form Questions & Registration Experience
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {draftForm.responderUri && (
            <a
              href={draftForm.responderUri}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open in Google Forms
            </a>
          )}

          {hasUnsavedFormEdits && originalForm && (
            <button
              type="button"
              onClick={onRequestRevertToOriginal}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Revert to Original
            </button>
          )}

          <button
            type="button"
            onClick={() => onRequestSaveCopyToDrive(draftForm)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <Save className="h-3.5 w-3.5" />
            Save as New Copy in Drive
          </button>

          {onOpenPathwayTree && (
            <button
              type="button"
              onClick={onOpenPathwayTree}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Pathway Tree
            </button>
          )}

          <button
            type="button"
            onClick={onLaunchKiosk}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Play className="h-3.5 w-3.5" />
            Run Student Kiosk
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        Your edits and pathway plans are saved automatically in this app without modifying your original Google Form file. Use <strong>Save as New Copy in Drive</strong> whenever you want a separate Google Form file in Drive.
      </div>

      {/* Main Split Editor */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
        {/* Left: Form Structure & Question Editor */}
        <div className="space-y-5">
          {/* Form Title & Description Card */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Form Header</h3>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700">Registration Title</label>
                <input
                  type="text"
                  value={draftForm.title}
                  onChange={(e) => onDraftChange({ ...draftForm, title: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">Welcome Instructions</label>
                <textarea
                  rows={2}
                  value={draftForm.description}
                  onChange={(e) => onDraftChange({ ...draftForm, description: e.target.value })}
                  placeholder="Instructions displayed to students before they start..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>
            </div>
          </div>

          {/* Quick-Add Student Registration Fields */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Add Registration Questions</h3>
              <div className="flex items-center gap-2">
                <select
                  value={newQuestionType}
                  onChange={(e) => setNewQuestionType(e.target.value as QuestionType)}
                  aria-label="New question type"
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none focus:border-blue-600"
                >
                  <option value="short_text">Short Answer</option>
                  <option value="paragraph">Long Answer</option>
                  <option value="multiple_choice">Multiple Choice</option>
                  <option value="dropdown">Dropdown</option>
                  <option value="checkboxes">Checkboxes</option>
                  <option value="linear_scale">Linear Scale</option>
                  <option value="date">Date</option>
                  <option value="time">Time</option>
                </select>
                <button
                  type="button"
                  onClick={() => addQuestion()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Blank
                </button>
                <button
                  type="button"
                  onClick={() => setShowImportModal(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Import from Form
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="text-xs text-slate-500">Quick-add student fields:</span>
              {REGISTRATION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => addQuestion(preset.field)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-blue-600 hover:bg-white hover:text-blue-600 transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3 w-3" />
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Question List */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200">
            {draftForm.fields.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm font-medium text-slate-800">No questions in this form yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Use the quick-add student fields above to start building your registration flow.
                </p>
              </div>
            ) : (
              draftForm.fields.map((field, idx) => {
                const isExpanded = expandedId === field.id;
                const isChoice =
                  field.type === 'multiple_choice' ||
                  field.type === 'checkboxes' ||
                  field.type === 'dropdown';
                const isSyntheticEmail = field.id === 'emailAddress';

                return (
                  <div key={field.id} className="p-4">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isExpanded ? null : field.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <span className="font-mono text-xs text-slate-400 tabular-nums shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-slate-900">{field.title}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {QUESTION_TYPE_LABELS[field.type]}
                            {field.required ? ' · Required' : ' · Optional'}
                            {field.apiItemIndex === undefined && !isSyntheticEmail ? ' · New draft item' : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleMoveField(idx, -1)}
                          disabled={idx === 0 || isSyntheticEmail}
                          aria-label="Move question up"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveField(idx, 1)}
                          disabled={idx === draftForm.fields.length - 1 || isSyntheticEmail}
                          aria-label="Move question down"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeField(field.id)}
                          disabled={isSyntheticEmail}
                          aria-label="Delete question"
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && !isSyntheticEmail && (
                      <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="block text-xs font-medium text-slate-700">Question / Header text</label>
                            <textarea
                              rows={2}
                              value={field.title}
                              onChange={(e) => updateField(field.id, { title: e.target.value })}
                              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-medium text-slate-700">Help text / Description</label>
                            <textarea
                              rows={2}
                              value={field.description ?? ''}
                              onChange={(e) => updateField(field.id, { description: e.target.value })}
                              placeholder="Optional hint or formatted notes for students"
                              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                            />
                          </div>
                        </div>

                        {(field.type === 'short_text' || field.type === 'paragraph') && (
                          <div>
                            <label className="block text-xs font-medium text-slate-700">
                              Kiosk input placeholder (in-app display)
                            </label>
                            <input
                              type="text"
                              value={field.placeholder ?? ''}
                              onChange={(e) => updateField(field.id, { placeholder: e.target.value })}
                              placeholder="Type your answer..."
                              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 outline-none focus:border-blue-600"
                            />
                          </div>
                        )}

                        {isChoice && (
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-xs font-medium text-slate-700">Answer choices</label>
                              <button
                                type="button"
                                onClick={() => addOption(field)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                Add choice
                              </button>
                            </div>
                            <div className="space-y-1.5">
                              {(field.options ?? []).map((opt, oi) => (
                                <div key={oi} className="flex items-center gap-2">
                                  <input
                                    type="text"
                                    disabled={Boolean(opt.isOther)}
                                    value={opt.isOther ? 'Other (free text)' : opt.label}
                                    onChange={(e) => updateOptionLabel(field, oi, e.target.value)}
                                    className="flex-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600 disabled:bg-slate-50 disabled:text-slate-500"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => removeOption(field, oi)}
                                    disabled={(field.options?.length ?? 0) <= 1}
                                    aria-label="Remove choice"
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {field.type === 'linear_scale' && (
                          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                            <div>
                              <label className="block text-xs text-slate-600">Min</label>
                              <input
                                type="number"
                                min={0}
                                max={1}
                                value={field.scaleMin ?? 1}
                                onChange={(e) => updateField(field.id, { scaleMin: Number(e.target.value) })}
                                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-slate-600">Max</label>
                              <input
                                type="number"
                                min={2}
                                max={10}
                                value={field.scaleMax ?? 5}
                                onChange={(e) => updateField(field.id, { scaleMax: Number(e.target.value) })}
                                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-slate-600">Low label</label>
                              <input
                                type="text"
                                value={field.scaleMinLabel ?? ''}
                                onChange={(e) => updateField(field.id, { scaleMinLabel: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-xs text-slate-600">High label</label>
                              <input
                                type="text"
                                value={field.scaleMaxLabel ?? ''}
                                onChange={(e) => updateField(field.id, { scaleMaxLabel: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between pt-1">
                          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={field.required}
                              onChange={(e) => updateField(field.id, { required: e.target.checked })}
                              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600"
                            />
                            Required response
                          </label>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Kiosk Appearance & Behavior Studio */}
        <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">In-App Kiosk Appearance</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Tailor how students experience this form inside the app.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-800">Layout Mode</label>
            <div className="mt-2 grid gap-2">
              {(
                [
                  { id: 'conversational', title: 'Conversational Kiosk', desc: 'Focused single-question cards' },
                  { id: 'stepper', title: 'Section Stepper', desc: 'Grouped multi-step intake' },
                  { id: 'compact', title: 'Staff Desk Form', desc: 'Single-page rapid entry' },
                ] as { id: AppLayoutMode; title: string; desc: string }[]
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => onConfigChange({ ...config, layoutMode: mode.id })}
                  className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    config.layoutMode === mode.id
                      ? 'border-blue-600 bg-blue-50/50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div>
                    <p className="text-xs font-semibold text-slate-900">{mode.title}</p>
                    <p className="text-xs text-slate-500">{mode.desc}</p>
                  </div>
                  {config.layoutMode === mode.id && <Check className="h-4 w-4 text-blue-600 shrink-0" />}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <label className="block text-xs font-semibold text-slate-800">Theme Palette</label>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {Object.values(APP_THEMES).map((theme) => (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() =>
                    onConfigChange({
                      ...config,
                      themeId: theme.id as AppThemeId,
                      accentColor: theme.defaultAccent,
                    })
                  }
                  className={`rounded-xl border p-2.5 text-left transition-colors ${
                    config.themeId === theme.id
                      ? 'border-blue-600 bg-blue-50/40'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="h-4 w-4 rounded-full border border-slate-300 shrink-0"
                      style={{ backgroundColor: theme.pageBg }}
                    />
                    <span className="truncate text-xs font-semibold text-slate-900">{theme.name}</span>
                  </div>
                </button>
              ))}
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {ACCENT_SWATCHES.map((swatch) => (
                <button
                  key={swatch.value}
                  type="button"
                  title={swatch.label}
                  onClick={() => onConfigChange({ ...config, accentColor: swatch.value })}
                  className={`h-6 w-6 rounded-md border ${
                    config.accentColor.toLowerCase() === swatch.value.toLowerCase()
                      ? 'ring-2 ring-slate-900 ring-offset-1'
                      : 'border-slate-200'
                  }`}
                  style={{ backgroundColor: swatch.value }}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4">
            <label className="block text-xs font-semibold text-slate-800">Kiosk Copy</label>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-slate-600">Start CTA</label>
                <input
                  type="text"
                  value={config.startButtonText}
                  onChange={(e) => onConfigChange({ ...config, startButtonText: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-600">Submit CTA</label>
                <input
                  type="text"
                  value={config.ctaText}
                  onChange={(e) => onConfigChange({ ...config, ctaText: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-600">Confirmation Heading</label>
              <input
                type="text"
                value={config.thankYouTitle}
                onChange={(e) => onConfigChange({ ...config, thankYouTitle: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-600">Confirmation Message</label>
              <textarea
                rows={2}
                value={config.thankYouMessage}
                onChange={(e) => onConfigChange({ ...config, thankYouMessage: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-blue-600"
              />
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-200 pt-4 text-xs">
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-700">Show progress indicator</span>
              <input
                type="checkbox"
                checked={config.showProgressBar}
                onChange={(e) => onConfigChange({ ...config, showProgressBar: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-700">Show question numbers</span>
              <input
                type="checkbox"
                checked={config.showQuestionNumbers}
                onChange={(e) => onConfigChange({ ...config, showQuestionNumbers: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2">
              <span className="text-slate-700">Enable keyboard shortcuts</span>
              <input
                type="checkbox"
                checked={config.enableKeyboardShortcuts}
                onChange={(e) =>
                  onConfigChange({ ...config, enableKeyboardShortcuts: e.target.checked })
                }
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
            </label>
          </div>
        </aside>
      </div>

      <ImportFromFormModal
        isOpen={showImportModal}
        token={token}
        driveForms={driveForms}
        currentFormId={draftForm.formId}
        defaultSendToBank={false}
        onClose={() => setShowImportModal(false)}
        onImportItems={handleImportItems}
      />
    </div>
  );
};
