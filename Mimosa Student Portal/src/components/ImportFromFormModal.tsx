import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileText,
  Heading,
  Link2,
  Search,
  X,
} from 'lucide-react';
import { parsePublicFormOrHtmlSmart } from '../lib/drivePortalSync';
import { isQuestionField } from '../lib/formSubmission';
import { fetchGoogleFormById, parseGoogleFormIdentifier } from '../lib/googleWorkspace';
import type {
  DriveFileItem,
  FormField,
  FormSection,
  ParsedForm,
} from '../types/form';

interface ImportFromFormModalProps {
  isOpen: boolean;
  token: string | null;
  driveForms: DriveFileItem[];
  currentFormId?: string;
  defaultSendToBank?: boolean;
  onClose: () => void;
  onImportItems: (
    fields: FormField[],
    options: {
      importedSections?: FormSection[];
      applySourceLayout: boolean;
      sendToBank: boolean;
    }
  ) => void;
}

interface SelectableImportItem {
  key: string;
  kind: 'header' | 'question';
  sourceTypeLabel: string;
  title: string;
  description?: string;
  sectionIndex: number;
  sectionTitle?: string;
  required: boolean;
  sourceField?: FormField;
  sourceSection?: FormSection;
}

export const ImportFromFormModal: React.FC<ImportFromFormModalProps> = ({
  isOpen,
  token,
  driveForms,
  currentFormId,
  defaultSendToBank = false,
  onClose,
  onImportItems,
}) => {
  const [selectedDriveId, setSelectedDriveId] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [sourceForm, setSourceForm] = useState<ParsedForm | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  // Explicitly NEVER apply the source form's layout on default
  const [applySourceLayout, setApplySourceLayout] = useState(false);
  const [sendToBank, setSendToBank] = useState(defaultSendToBank);

  const selectableItems = useMemo<SelectableImportItem[]>(() => {
    if (!sourceForm) return [];
    const items: SelectableImportItem[] = [];

    // 1. Section headers defined as sections in the source form
    for (const sec of sourceForm.sections) {
      const secTitle = sec.title?.trim();
      if (!secTitle) continue;
      // Avoid duplicating form title if section 0 has the exact same title and no description
      if (sec.index === 0 && secTitle === sourceForm.title.trim() && !sec.description?.trim()) {
        continue;
      }
      items.push({
        key: `sec_${sec.index}_${sec.id}`,
        kind: 'header',
        sourceTypeLabel: 'Section Header',
        title: secTitle,
        description: sec.description,
        sectionIndex: sec.index,
        sectionTitle: secTitle,
        required: false,
        sourceSection: sec,
      });
    }

    // 2. Questions & text headers from fields
    for (const field of sourceForm.fields) {
      if (field.type === 'page_break' || field.type === 'unsupported') continue;
      const secTitle =
        sourceForm.sections.find((s) => s.index === field.sectionIndex)?.title || 'Main';
      const isHeader = field.type === 'section_text';
      items.push({
        key: `fld_${field.id}`,
        kind: isHeader ? 'header' : 'question',
        sourceTypeLabel: isHeader
          ? 'Text Header'
          : field.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        title: field.title,
        description: field.description,
        sectionIndex: field.sectionIndex,
        sectionTitle: secTitle,
        required: field.required,
        sourceField: field,
      });
    }

    return items;
  }, [sourceForm]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return selectableItems;
    return selectableItems.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q) ||
        (item.sectionTitle ?? '').toLowerCase().includes(q) ||
        item.sourceTypeLabel.toLowerCase().includes(q)
    );
  }, [selectableItems, searchQuery]);

  if (!isOpen) return null;

  const populateLoadedForm = (parsed: ParsedForm) => {
    setSourceForm(parsed);
    setApplySourceLayout(false);
    setSendToBank(defaultSendToBank);
    // Pre-select all questions & headers for fast import
    const initial = new Set<string>();
    for (const sec of parsed.sections) {
      const secTitle = sec.title?.trim();
      if (!secTitle) continue;
      if (sec.index === 0 && secTitle === parsed.title.trim() && !sec.description?.trim()) {
        continue;
      }
      initial.add(`sec_${sec.index}_${sec.id}`);
    }
    for (const f of parsed.fields) {
      if (f.type === 'page_break' || f.type === 'unsupported') continue;
      if (f.id === 'emailAddress') continue;
      initial.add(`fld_${f.id}`);
    }
    setSelectedKeys(initial);
  };

  const handleLoadFromDriveId = async (formId: string) => {
    if (!token || !formId) return;
    setSelectedDriveId(formId);
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const parsed = await fetchGoogleFormById(token, formId);
      populateLoadedForm(parsed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load that Google Form.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleLoadByUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmed = urlInput.trim();
    if (trimmed.includes('FB_PUBLIC_LOAD_DATA_')) {
      setIsLoading(true);
      try {
        const parsed = await parsePublicFormOrHtmlSmart(trimmed);
        populateLoadedForm(parsed);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not parse pasted Google Form HTML.');
      } finally {
        setIsLoading(false);
      }
      return;
    }

    const parsedId = parseGoogleFormIdentifier(urlInput);
    if (parsedId.kind === 'invalid') {
      setErrorMsg(parsedId.message);
      return;
    }

    setIsLoading(true);
    try {
      if (parsedId.kind === 'drive_form_id') {
        if (!token) {
          throw new Error('Sign in with Google to load private Drive forms by ID.');
        }
        const parsed = await fetchGoogleFormById(token, parsedId.formId);
        populateLoadedForm(parsed);
      } else {
        const parsed = await parsePublicFormOrHtmlSmart(parsedId.url);
        populateLoadedForm(parsed);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load that Google Form link.');
    } finally {
      setIsLoading(false);
    }
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectByFilter = (mode: 'all' | 'questions' | 'headers' | 'none') => {
    if (mode === 'none') {
      setSelectedKeys(new Set());
      return;
    }
    const next = new Set<string>();
    for (const item of selectableItems) {
      if (mode === 'all') next.add(item.key);
      else if (mode === 'questions' && item.kind === 'question') next.add(item.key);
      else if (mode === 'headers' && item.kind === 'header') next.add(item.key);
    }
    setSelectedKeys(next);
  };

  const handleConfirmImport = () => {
    if (!sourceForm) return;
    const chosen = selectableItems.filter((item) => selectedKeys.has(item.key));
    if (chosen.length === 0) return;

    const stamp = Date.now();
    const importedFields: FormField[] = [];
    const importedSections: FormSection[] = [];

    chosen.forEach((item, idx) => {
      const freshId = `imp_${stamp}_${idx}_${Math.random().toString(36).slice(2, 6)}`;

      if (item.sourceSection) {
        if (applySourceLayout) {
          importedSections.push({
            id: idx + 100,
            index: item.sourceSection.index,
            title: item.sourceSection.title,
            description: item.sourceSection.description,
          });
        } else {
          // Default: import section header as a clean header block without applying source page-break layout
          importedFields.push({
            id: freshId,
            entryId: '',
            title: item.title,
            description: item.description || '',
            type: 'section_text',
            required: false,
            sectionIndex: 0,
            inPathwayTree: sendToBank ? false : undefined,
          });
        }
        return;
      }

      if (item.sourceField) {
        const src = item.sourceField;
        const cleanOptions = src.options?.map((o) => ({
          label: o.label,
          isOther: o.isOther,
          // Never bring over source branching jumps unless layout is explicitly requested
          ...(applySourceLayout
            ? {
                goToSectionId: o.goToSectionId,
                goToSectionKey: o.goToSectionKey,
              }
            : {}),
        }));

        importedFields.push({
          ...src,
          id: freshId,
          entryId: src.entryId || freshId,
          apiItemIndex: undefined,
          sectionIndex: applySourceLayout ? src.sectionIndex : 0,
          options: cleanOptions,
          defaultNextFieldId: undefined,
          nodePosition: undefined,
          inPathwayTree: sendToBank ? false : undefined,
        });
      }
    });

    onImportItems(importedFields, {
      importedSections: applySourceLayout ? importedSections : undefined,
      applySourceLayout,
      sendToBank,
    });
    onClose();
  };

  const selectedCount = selectableItems.filter((i) => selectedKeys.has(i.key)).length;
  const questionCount = selectableItems.filter(
    (i) => selectedKeys.has(i.key) && i.kind === 'question'
  ).length;
  const headerCount = selectableItems.filter(
    (i) => selectedKeys.has(i.key) && i.kind === 'header'
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-form-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 px-6 py-4">
          <div>
            <h3 id="import-form-modal-title" className="text-base font-bold text-slate-900">
              Import Questions &amp; Headers from Another Form
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Pick any Google Form from Drive or link to copy questions and headers without changing your current form layout.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source Picker */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-6 py-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Choose from Google Drive
              </label>
              <select
                value={selectedDriveId}
                onChange={(e) => void handleLoadFromDriveId(e.target.value)}
                disabled={isLoading || driveForms.length === 0}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none focus:border-blue-600"
              >
                <option value="">Select a Google Form...</option>
                {driveForms.map((df) => (
                  <option key={df.id} value={df.id}>
                    {df.name}
                    {df.id === currentFormId ? ' (Current Form)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleLoadByUrl} noValidate>
              <label className="block text-xs font-semibold text-slate-700">
                Or Paste Form Link / ID
              </label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://docs.google.com/forms/..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-600"
                />
                <button
                  type="submit"
                  disabled={isLoading || !urlInput.trim()}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 shrink-0"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  Load
                </button>
              </div>
            </form>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 text-rose-600 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>

        {/* Selectable Items Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
          {isLoading ? (
            <div className="py-12 text-center">
              <div className="mx-auto h-6 w-6 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
              <p className="mt-2.5 text-xs font-medium text-slate-600">
                Reading questions and headers from form...
              </p>
            </div>
          ) : !sourceForm ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center">
              <FileText className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-2.5 text-sm font-semibold text-slate-800">
                Select a source Google Form above
              </p>
              <p className="mt-1 text-xs text-slate-500">
                You will be able to pick individual questions and section headers before importing.
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-900">{sourceForm.title}</p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {selectableItems.filter((i) => i.kind === 'question').length} questions ·{' '}
                    {selectableItems.filter((i) => i.kind === 'header').length} headers found
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => selectByFilter('all')}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByFilter('questions')}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Questions
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByFilter('headers')}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Headers
                  </button>
                  <button
                    type="button"
                    onClick={() => selectByFilter('none')}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 font-medium text-slate-500 hover:bg-slate-50"
                  >
                    Clear
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filter questions or headers..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-blue-600 focus:bg-white"
                />
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {filteredItems.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500">
                    No questions or headers match "{searchQuery}".
                  </p>
                ) : (
                  filteredItems.map((item) => {
                    const checked = selectedKeys.has(item.key);
                    return (
                      <label
                        key={item.key}
                        className={`flex cursor-pointer items-start gap-3 px-4 py-3 transition-colors ${
                          checked ? 'bg-blue-50/35' : 'hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleKey(item.key)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.kind === 'header' && (
                              <Heading className="h-3.5 w-3.5 text-violet-600 shrink-0" />
                            )}
                            <span className="text-xs font-semibold text-slate-900">
                              {item.title}
                            </span>
                          </div>
                          {item.description && (
                            <p className="mt-0.5 text-[11px] text-slate-500 line-clamp-2">
                              {item.description}
                            </p>
                          )}
                          <p className="mt-1 text-[11px] text-slate-400">
                            {item.sourceTypeLabel}
                            {item.sectionTitle ? ` · ${item.sectionTitle}` : ''}
                            {item.required ? ' · Required' : ''}
                            {item.sourceField && isQuestionField(item.sourceField) && item.sourceField.options?.length
                              ? ` · ${item.sourceField.options.length} choices`
                              : ''}
                          </p>
                        </div>
                      </label>
                    );
                  })
                )}
              </div>

              {/* Layout Options — Source Layout NOT Applied by Default */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sendToBank}
                    onChange={(e) => setSendToBank(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <div>
                    <span className="font-semibold text-slate-800">
                      Send imported items to Pathway Question &amp; Header Bank
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Keeps your current Pathway Tree layout untouched so you can drag imported items onto the canvas where needed.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applySourceLayout}
                    onChange={(e) => setApplySourceLayout(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                  />
                  <div>
                    <span className="font-semibold text-slate-800">
                      Also adopt source form&apos;s section page breaks &amp; branching
                    </span>
                    <p className="text-[11px] text-slate-500">
                      Off by default. When unchecked, imported items keep your current form&apos;s layout and theme.
                    </p>
                  </div>
                </label>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-white px-6 py-3.5">
          <span className="text-xs text-slate-500 tabular-nums">
            {sourceForm
              ? `${selectedCount} selected (${questionCount} questions, ${headerCount} headers)`
              : 'No source form loaded'}
          </span>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!sourceForm || selectedCount === 0}
              onClick={handleConfirmImport}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Import {selectedCount > 0 ? `(${selectedCount})` : 'Selected'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
