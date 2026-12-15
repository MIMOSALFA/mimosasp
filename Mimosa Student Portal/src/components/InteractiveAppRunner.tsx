import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  CornerDownLeft,
  RotateCcw,
  Star,
} from 'lucide-react';
import { submitGoogleFormSmart } from '../lib/drivePortalSync';
import {
  buildGoogleFormEntries,
  computeActivePathFields,
  formatAnswerSummary,
  getStartFieldIndex,
  isPathwayNodeField,
  isQuestionField,
  resolveNextFieldTarget,
  resolveNextSectionIndex,
  validateField,
} from '../lib/formSubmission';
import { APP_THEMES } from '../lib/themes';
import type {
  AnswerValue,
  AppCustomization,
  FormField,
  ParsedForm,
} from '../types/form';

interface InteractiveAppRunnerProps {
  form: ParsedForm;
  config: AppCustomization;
  viewport: 'desktop' | 'mobile';
  onSubmitRegistration?: (
    answers: Record<string, AnswerValue>,
    form: ParsedForm
  ) => Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'>;
  onSubmissionLogged?: (entry: { timestamp: string; mode: 'live' | 'sandbox'; summary: Record<string, string> }) => void;
}

const URL_SPLIT_REGEX = /(https?:\/\/[^\s<]+)/g;

const FormFormattedText: React.FC<{ text: string; accentColor?: string }> = ({
  text,
  accentColor,
}) => {
  const normalized = text.replace(/\r\n/g, '\n');
  const parts = normalized.split(URL_SPLIT_REGEX);
  return (
    <>
      {parts.map((part, idx) =>
        /^https?:\/\//.test(part) ? (
          <a
            key={idx}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="underline underline-offset-2 break-all hover:opacity-80"
            style={{ color: accentColor || 'inherit' }}
          >
            {part}
          </a>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        )
      )}
    </>
  );
};

export const InteractiveAppRunner: React.FC<InteractiveAppRunnerProps> = ({
  form,
  config,
  viewport,
  onSubmitRegistration,
  onSubmissionLogged,
}) => {
  const theme = APP_THEMES[config.themeId];
  const accent = config.accentColor || theme.defaultAccent;
  const accentText = theme.isDark && accent === '#38BDF8' ? '#0B1120' : '#FFFFFF';

  const questionFields = useMemo(() => form.fields.filter(isQuestionField), [form.fields]);
  const pathwayNodes = useMemo(() => form.fields.filter(isPathwayNodeField), [form.fields]);
  const initialFieldIndex = useMemo(
    () => getStartFieldIndex(form, pathwayNodes),
    [form, pathwayNodes]
  );

  const [started, setStarted] = useState(config.layoutMode !== 'conversational');
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [fieldIndex, setFieldIndex] = useState(initialFieldIndex);
  const [fieldHistory, setFieldHistory] = useState<number[]>([]);
  const [sectionIndex, setSectionIndex] = useState(0);
  const [sectionHistory, setSectionHistory] = useState<number[]>([0]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedMode, setSubmittedMode] = useState<'form' | 'sheet' | 'sandbox' | null>(null);

  // Reset navigation state when switching forms or layout modes
  useEffect(() => {
    setStarted(config.layoutMode !== 'conversational');
    setFieldIndex(initialFieldIndex);
    setFieldHistory([]);
    setSectionIndex(0);
    setSectionHistory([0]);
    setErrorMsg(null);
    setFieldErrors({});
    setSubmittedMode(null);
  }, [form.title, form.sourceUrl, config.layoutMode, initialFieldIndex]);

  const activePathFields = useMemo(
    () => computeActivePathFields(form, answers),
    [form, answers]
  );
  const activeQuestionFields = useMemo(
    () => activePathFields.filter(isQuestionField),
    [activePathFields]
  );

  const currentField = pathwayNodes[fieldIndex];
  const currentSection = form.sections.find((s) => s.index === sectionIndex) ?? form.sections[0];
  const currentSectionFields = useMemo(
    () => form.fields.filter((f) => f.sectionIndex === (currentSection?.index ?? 0)),
    [form.fields, currentSection]
  );

  const answeredCount = useMemo(
    () => activeQuestionFields.filter((f) => !validateField(f, answers[f.id])).length,
    [activeQuestionFields, answers]
  );

  const currentStepNumber = useMemo(() => {
    if (!currentField) return 1;
    const idxInActive = activePathFields.findIndex((f) => f.id === currentField.id);
    return idxInActive >= 0 ? idxInActive + 1 : fieldHistory.length + 1;
  }, [currentField, activePathFields, fieldHistory.length]);

  const progressPct = useMemo(() => {
    const total = Math.max(1, activePathFields.length || pathwayNodes.length);
    if (pathwayNodes.length === 0) return 0;
    if (config.layoutMode === 'conversational') {
      return Math.min(100, Math.round((currentStepNumber / total) * 100));
    }
    if (config.layoutMode === 'stepper') {
      return Math.round(((sectionIndex + 1) / Math.max(1, form.sections.length)) * 100);
    }
    return Math.round((answeredCount / Math.max(1, activeQuestionFields.length)) * 100);
  }, [config.layoutMode, currentStepNumber, sectionIndex, form.sections.length, answeredCount, activePathFields.length, activeQuestionFields.length, pathwayNodes.length]);

  const updateAnswer = (fieldId: string, val: AnswerValue) => {
    setAnswers((prev) => ({ ...prev, [fieldId]: val }));
    setErrorMsg(null);
    setFieldErrors((prev) => {
      if (!prev[fieldId]) return prev;
      const next = { ...prev };
      delete next[fieldId];
      return next;
    });
  };

  const handleSubmit = async () => {
    setIsSubmitting(true);
    setErrorMsg(null);

    try {
      let dest: 'form' | 'sheet' | 'sandbox' = 'sandbox';
      if (onSubmitRegistration) {
        const res = await onSubmitRegistration(answers, form);
        if (res === 'cancelled') {
          setIsSubmitting(false);
          return;
        }
        dest = res;
      } else if (config.liveSyncEnabled && form.submitUrl) {
        const entries = buildGoogleFormEntries(form, answers);
        await submitGoogleFormSmart(form.submitUrl, entries, form.fbzx);
        dest = 'form';
      }

      const summary: Record<string, string> = {};
      for (const f of activeQuestionFields) {
        summary[f.title] = formatAnswerSummary(f, answers[f.id]);
      }

      setSubmittedMode(dest);
      onSubmissionLogged?.({
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        mode: dest === 'sandbox' ? 'sandbox' : 'live',
        summary,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit registration.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNextConversational = () => {
    if (!currentField) return;
    const err = validateField(currentField, answers[currentField.id]);
    if (err) {
      setErrorMsg(err);
      return;
    }

    const nextTarget = resolveNextFieldTarget(form, currentField, answers);
    if (nextTarget.kind === 'submit') {
      void handleSubmit();
      return;
    }

    if (nextTarget.kind === 'field') {
      const targetFieldIdx = pathwayNodes.findIndex((qf) => qf.id === nextTarget.fieldId);
      if (targetFieldIdx !== -1 && targetFieldIdx !== fieldIndex) {
        setFieldHistory((prev) => [...prev, fieldIndex]);
        setFieldIndex(targetFieldIdx);
        setErrorMsg(null);
        return;
      }
    }

    let nextSeqIdx = fieldIndex + 1;
    while (nextSeqIdx < pathwayNodes.length && pathwayNodes[nextSeqIdx].inPathwayTree === false) {
      nextSeqIdx += 1;
    }

    if (nextSeqIdx < pathwayNodes.length) {
      setFieldHistory((prev) => [...prev, fieldIndex]);
      setFieldIndex(nextSeqIdx);
      setErrorMsg(null);
    } else {
      void handleSubmit();
    }
  };

  const handleBackConversational = () => {
    if (fieldHistory.length === 0) return;
    const prevIdx = fieldHistory[fieldHistory.length - 1];
    setFieldHistory((prev) => prev.slice(0, -1));
    setFieldIndex(prevIdx);
    setErrorMsg(null);
  };

  const handleNextSection = () => {
    const errors: Record<string, string> = {};
    for (const f of currentSectionFields) {
      const err = validateField(f, answers[f.id]);
      if (err) errors[f.id] = err;
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMsg('Please complete the required fields in this step.');
      return;
    }

    const nextTarget = resolveNextSectionIndex(form, currentSection?.index ?? 0, answers);
    if (nextTarget === 'submit') {
      void handleSubmit();
      return;
    }
    setSectionHistory((prev) => [...prev, nextTarget]);
    setSectionIndex(nextTarget);
    setErrorMsg(null);
  };

  const handleBackSection = () => {
    if (sectionHistory.length <= 1) return;
    const nextHist = sectionHistory.slice(0, -1);
    setSectionHistory(nextHist);
    setSectionIndex(nextHist[nextHist.length - 1]);
    setErrorMsg(null);
  };

  const handleCompactSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const errors: Record<string, string> = {};
    for (const f of activeQuestionFields) {
      const err = validateField(f, answers[f.id]);
      if (err) errors[f.id] = err;
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setErrorMsg('Please complete all required fields before submitting.');
      return;
    }
    void handleSubmit();
  };

  const handleReset = () => {
    setAnswers({});
    setStarted(config.layoutMode !== 'conversational');
    setFieldIndex(initialFieldIndex);
    setFieldHistory([]);
    setSectionIndex(0);
    setSectionHistory([0]);
    setErrorMsg(null);
    setFieldErrors({});
    setSubmittedMode(null);
  };

  // Keyboard shortcuts for Conversational mode
  useEffect(() => {
    if (!config.enableKeyboardShortcuts || config.layoutMode !== 'conversational' || !started || submittedMode) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.tagName === 'SELECT';

      if (e.key === 'Enter' && !e.shiftKey && target?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        handleNextConversational();
        return;
      }

      if (!isInput && currentField && (currentField.type === 'multiple_choice' || currentField.type === 'checkboxes')) {
        const num = Number(e.key);
        if (num >= 1 && num <= 9 && currentField.options && currentField.options[num - 1]) {
          const opt = currentField.options[num - 1];
          const optVal = opt.isOther ? '__other_option__' : opt.label;
          if (currentField.type === 'multiple_choice') {
            const prev = answers[currentField.id];
            const otherText = prev && typeof prev === 'object' && 'otherText' in prev ? prev.otherText : '';
            updateAnswer(currentField.id, { selected: [optVal], otherText });
          } else {
            const prev = answers[currentField.id];
            const list = prev && typeof prev === 'object' && 'selected' in prev ? [...prev.selected] : [];
            const exists = list.indexOf(optVal);
            if (exists >= 0) list.splice(exists, 1);
            else list.push(optVal);
            updateAnswer(currentField.id, {
              selected: list,
              otherText: prev && typeof prev === 'object' && 'otherText' in prev ? prev.otherText : '',
            });
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const renderFieldInput = (field: FormField, displayIdx?: number) => {
    const val = answers[field.id];
    const inlineErr = fieldErrors[field.id];

    if (field.type === 'section_text') {
      return (
        <div key={field.id} className="pt-2 pb-2 border-b" style={{ borderColor: theme.borderColor }}>
          <h3
            className="text-lg font-semibold whitespace-pre-wrap break-words leading-snug"
            style={{ color: theme.textPrimary }}
          >
            <FormFormattedText text={field.title} accentColor={accent} />
          </h3>
          {field.description && (
            <p
              className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words"
              style={{ color: theme.textSecondary }}
            >
              <FormFormattedText text={field.description} accentColor={accent} />
            </p>
          )}
        </div>
      );
    }

    if (field.type === 'unsupported') {
      return (
        <div
          key={field.id}
          className="rounded-xl border p-4"
          style={{ borderColor: theme.borderColor, backgroundColor: theme.surfaceBg }}
        >
          <p className="text-sm font-medium whitespace-pre-wrap break-words" style={{ color: theme.textPrimary }}>
            <FormFormattedText text={field.title} accentColor={accent} />
          </p>
          <p className="mt-1 text-xs whitespace-pre-wrap break-words" style={{ color: theme.textSecondary }}>
            {field.unsupportedReason || 'This Google Form block cannot be submitted externally.'}
          </p>
        </div>
      );
    }

    return (
      <div key={field.id} className="space-y-2.5">
        <div>
          <label
            className="block text-base font-semibold leading-snug whitespace-pre-wrap break-words"
            style={{ color: theme.textPrimary }}
          >
            {config.showQuestionNumbers && displayIdx !== undefined ? (
              <span className="mr-2 tabular-nums opacity-60">{displayIdx + 1}.</span>
            ) : null}
            <FormFormattedText text={field.title} accentColor={accent} />
            {field.required && <span className="ml-1 text-rose-600">*</span>}
          </label>
          {field.description && (
            <p
              className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words"
              style={{ color: theme.textSecondary }}
            >
              <FormFormattedText text={field.description} accentColor={accent} />
            </p>
          )}
        </div>

        {(field.type === 'short_text' || field.type === 'date' || field.type === 'time') && (
          <input
            type={
              field.type === 'date'
                ? 'date'
                : field.type === 'time'
                  ? 'time'
                  : field.entryId === 'emailAddress'
                    ? 'email'
                    : 'text'
            }
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Type your answer...'}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors focus-visible:ring-2"
            style={{
              backgroundColor: theme.pageBg,
              color: theme.textPrimary,
              borderColor: inlineErr ? '#DC2626' : theme.borderColor,
            }}
          />
        )}

        {field.type === 'paragraph' && (
          <textarea
            rows={4}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            placeholder={field.placeholder || 'Write your detailed response...'}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors"
            style={{
              backgroundColor: theme.pageBg,
              color: theme.textPrimary,
              borderColor: inlineErr ? '#DC2626' : theme.borderColor,
            }}
          />
        )}

        {field.type === 'dropdown' && (
          <select
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => updateAnswer(field.id, e.target.value)}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none transition-colors"
            style={{
              backgroundColor: theme.pageBg,
              color: theme.textPrimary,
              borderColor: inlineErr ? '#DC2626' : theme.borderColor,
            }}
          >
            <option value="">Choose an option...</option>
            {(field.options ?? []).map((opt) => (
              <option key={opt.label} value={opt.label}>
                {opt.label}
              </option>
            ))}
          </select>
        )}

        {field.type === 'multiple_choice' && (
          <div className="space-y-2">
            {(field.options ?? []).map((opt, oi) => {
              const optVal = opt.isOther ? '__other_option__' : opt.label;
              const selectedVal =
                typeof val === 'string'
                  ? val
                  : val && typeof val === 'object' && 'selected' in val
                    ? val.selected[0]
                    : '';
              const otherText =
                val && typeof val === 'object' && 'otherText' in val ? val.otherText ?? '' : '';
              const isSelected = selectedVal === optVal;

              return (
                <div key={`${optVal}-${oi}`} className="space-y-2">
                  <button
                    type="button"
                    onClick={() => updateAnswer(field.id, { selected: [optVal], otherText })}
                    className="flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors"
                    style={{
                      backgroundColor: isSelected ? theme.surfaceBg : theme.pageBg,
                      borderColor: isSelected ? accent : theme.borderColor,
                      color: theme.textPrimary,
                      fontWeight: isSelected ? 600 : 400,
                    }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold tabular-nums"
                      style={{
                        borderColor: isSelected ? accent : theme.borderColor,
                        backgroundColor: isSelected ? accent : 'transparent',
                        color: isSelected ? accentText : theme.textSecondary,
                      }}
                    >
                      {isSelected ? <Check className="h-3.5 w-3.5" /> : oi + 1}
                    </span>
                    <span className="flex-1 whitespace-pre-wrap break-words">
                      {opt.isOther ? 'Other' : opt.label}
                    </span>
                  </button>
                  {opt.isOther && isSelected && (
                    <input
                      type="text"
                      value={otherText}
                      onChange={(e) =>
                        updateAnswer(field.id, { selected: ['__other_option__'], otherText: e.target.value })
                      }
                      placeholder="Specify your answer..."
                      className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
                      style={{
                        backgroundColor: theme.pageBg,
                        color: theme.textPrimary,
                        borderColor: theme.borderColor,
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {field.type === 'checkboxes' && (
          <div className="space-y-2">
            {(field.options ?? []).map((opt, oi) => {
              const optVal = opt.isOther ? '__other_option__' : opt.label;
              const selectedList =
                val && typeof val === 'object' && 'selected' in val
                  ? val.selected
                  : Array.isArray(val)
                    ? val
                    : [];
              const otherText =
                val && typeof val === 'object' && 'otherText' in val ? val.otherText ?? '' : '';
              const isSelected = selectedList.includes(optVal);

              const toggle = () => {
                const next = isSelected
                  ? selectedList.filter((item) => item !== optVal)
                  : [...selectedList, optVal];
                updateAnswer(field.id, { selected: next, otherText });
              };

              return (
                <div key={`${optVal}-${oi}`} className="space-y-2">
                  <button
                    type="button"
                    onClick={toggle}
                    className="flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left text-sm transition-colors"
                    style={{
                      backgroundColor: isSelected ? theme.surfaceBg : theme.pageBg,
                      borderColor: isSelected ? accent : theme.borderColor,
                      color: theme.textPrimary,
                      fontWeight: isSelected ? 600 : 400,
                    }}
                  >
                    <span
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold tabular-nums"
                      style={{
                        borderColor: isSelected ? accent : theme.borderColor,
                        backgroundColor: isSelected ? accent : 'transparent',
                        color: isSelected ? accentText : theme.textSecondary,
                      }}
                    >
                      {isSelected ? <Check className="h-3.5 w-3.5" /> : oi + 1}
                    </span>
                    <span className="flex-1 whitespace-pre-wrap break-words">
                      {opt.isOther ? 'Other' : opt.label}
                    </span>
                  </button>
                  {opt.isOther && isSelected && (
                    <input
                      type="text"
                      value={otherText}
                      onChange={(e) =>
                        updateAnswer(field.id, { selected: selectedList, otherText: e.target.value })
                      }
                      placeholder="Specify other..."
                      className="w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none"
                      style={{
                        backgroundColor: theme.pageBg,
                        color: theme.textPrimary,
                        borderColor: theme.borderColor,
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}

        {(field.type === 'linear_scale' || field.type === 'rating') && (
          <div>
            <div className="flex flex-wrap gap-2">
              {Array.from(
                { length: Math.max(1, (field.scaleMax ?? 5) - (field.scaleMin ?? 1) + 1) },
                (_, idx) => (field.scaleMin ?? 1) + idx
              ).map((num) => {
                const isSelected = String(val) === String(num);
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => updateAnswer(field.id, String(num))}
                    className="flex h-11 min-w-[44px] flex-1 items-center justify-center gap-1 rounded-xl border text-sm font-semibold tabular-nums transition-colors"
                    style={{
                      backgroundColor: isSelected ? accent : theme.pageBg,
                      borderColor: isSelected ? accent : theme.borderColor,
                      color: isSelected ? accentText : theme.textPrimary,
                    }}
                  >
                    {field.type === 'rating' && <Star className="h-3.5 w-3.5" />}
                    {num}
                  </button>
                );
              })}
            </div>
            {(field.scaleMinLabel || field.scaleMaxLabel) && (
              <div className="mt-2 flex items-center justify-between text-xs" style={{ color: theme.textSecondary }}>
                <span>{field.scaleMinLabel}</span>
                <span>{field.scaleMaxLabel}</span>
              </div>
            )}
          </div>
        )}

        {(field.type === 'grid_radio' || field.type === 'grid_checkbox') && (
          <div className="overflow-x-auto rounded-xl border" style={{ borderColor: theme.borderColor }}>
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr style={{ backgroundColor: theme.surfaceBg }}>
                  <th className="px-3 py-2.5 text-left font-medium" style={{ color: theme.textSecondary }}>
                    Item
                  </th>
                  {(field.gridColumns ?? []).map((col) => (
                    <th key={col} className="px-3 py-2.5 text-center font-medium" style={{ color: theme.textSecondary }}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {(field.gridRows ?? []).map((row) => {
                  const gridMap =
                    val && typeof val === 'object' && !Array.isArray(val) && 'rows' in val
                      ? val.rows
                      : {};
                  const rowVal = gridMap[row.entryId];

                  return (
                    <tr key={row.entryId} className="border-t" style={{ borderColor: theme.borderColor }}>
                      <td className="px-3 py-2.5 font-medium" style={{ color: theme.textPrimary }}>
                        {row.label}
                        {row.required && <span className="ml-1 text-rose-600">*</span>}
                      </td>
                      {(field.gridColumns ?? []).map((col) => {
                        const checked =
                          field.type === 'grid_checkbox'
                            ? Array.isArray(rowVal) && rowVal.includes(col)
                            : rowVal === col;
                        return (
                          <td key={col} className="px-3 py-2.5 text-center">
                            <input
                              type={field.type === 'grid_checkbox' ? 'checkbox' : 'radio'}
                              name={`preview_grid_${row.entryId}`}
                              checked={checked}
                              onChange={() => {
                                const nextMap = { ...gridMap };
                                if (field.type === 'grid_checkbox') {
                                  const arr = Array.isArray(rowVal) ? [...rowVal] : [];
                                  const idx = arr.indexOf(col);
                                  if (idx >= 0) arr.splice(idx, 1);
                                  else arr.push(col);
                                  nextMap[row.entryId] = arr;
                                } else {
                                  nextMap[row.entryId] = col;
                                }
                                updateAnswer(field.id, { rows: nextMap });
                              }}
                              className="h-4 w-4 cursor-pointer"
                              style={{ accentColor: accent }}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {inlineErr && <p className="text-xs font-medium text-rose-600">{inlineErr}</p>}
      </div>
    );
  };

  return (
    <div
      className={`mx-auto transition-all duration-200 ${
        viewport === 'mobile' ? 'max-w-[390px]' : 'w-full max-w-[740px]'
      }`}
    >
      <div
        className={
          config.themeId === 'mimosa'
            ? 'overflow-hidden rounded-[28px] liquid-glass-card'
            : 'overflow-hidden rounded-2xl border'
        }
        style={
          config.themeId === 'mimosa'
            ? undefined
            : {
                backgroundColor: theme.cardBg,
                borderColor: theme.borderColor,
              }
        }
      >
        {config.showProgressBar && !submittedMode && started && (
          <div className="h-1 w-full" style={{ backgroundColor: theme.borderColor }}>
            <div
              className="h-full transition-all duration-200"
              style={{ width: `${progressPct}%`, backgroundColor: accent }}
            />
          </div>
        )}

        <div className={viewport === 'mobile' ? 'p-5' : 'p-8 md:p-10'}>
          {submittedMode ? (
            <div className="space-y-6">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0" style={{ color: accent }} />
                <div>
                  <p className="text-xs font-medium" style={{ color: theme.textSecondary }}>
                    {submittedMode === 'form'
                      ? 'Recorded directly in your Google Form'
                      : submittedMode === 'sheet'
                        ? 'Recorded directly in your Google Sheet Roster'
                        : 'Practice mode complete (nothing saved to Drive)'}
                  </p>
                  <h2 className="mt-1 text-2xl font-bold tracking-tight" style={{ color: theme.textPrimary }}>
                    {config.thankYouTitle}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: theme.textSecondary }}>
                    {config.thankYouMessage}
                  </p>
                </div>
              </div>

              <div className="border-t pt-4" style={{ borderColor: theme.borderColor }}>
                <p className="mb-3 text-xs font-medium" style={{ color: theme.textSecondary }}>
                  Student registration summary
                </p>
                <div className="divide-y" style={{ borderColor: theme.borderColor }}>
                  {activeQuestionFields.map((f) => (
                    <div key={f.id} className="py-2.5" style={{ borderColor: theme.borderColor }}>
                      <p className="text-xs" style={{ color: theme.textSecondary }}>
                        {f.title}
                      </p>
                      <p className="mt-0.5 text-sm font-medium" style={{ color: theme.textPrimary }}>
                        {formatAnswerSummary(f, answers[f.id])}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleReset}
                  className="inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  <RotateCcw className="h-4 w-4" />
                  Register Next Student
                </button>
              </div>
            </div>
          ) : config.layoutMode === 'conversational' ? (
            !started ? (
              <div className="py-4">
                <p className="text-xs font-medium tabular-nums" style={{ color: theme.textSecondary }}>
                  {questionFields.length} questions
                  {form.sections.length > 1 ? ` · ${form.sections.length} sections` : ''}
                  {config.liveSyncEnabled ? ' · Connected to Google Drive' : ' · Practice mode'}
                </p>
                <h2
                  className="mt-3 text-2xl font-bold tracking-tight md:text-3xl whitespace-pre-wrap break-words"
                  style={{ color: theme.textPrimary, textWrap: 'balance' }}
                >
                  <FormFormattedText text={form.title} accentColor={accent} />
                </h2>
                {form.description && (
                  <p
                    className="mt-3 text-sm leading-relaxed md:text-base whitespace-pre-wrap break-words"
                    style={{ color: theme.textSecondary }}
                  >
                    <FormFormattedText text={form.description} accentColor={accent} />
                  </p>
                )}
                <div className="mt-8 flex items-center justify-between border-t pt-6" style={{ borderColor: theme.borderColor }}>
                  <span className="text-xs" style={{ color: theme.textSecondary }}>
                    {config.enableKeyboardShortcuts ? 'Press Enter or click to begin' : 'Click to begin'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStarted(true)}
                    className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                    style={{ backgroundColor: accent, color: accentText }}
                  >
                    {config.startButtonText || 'Start'}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ) : currentField ? (
              <div>
                <div className="mb-4 flex items-center justify-between text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                  <span>
                    {(() => {
                      const sec = form.sections.find((s) => s.index === currentField.sectionIndex);
                      const secTitle = sec?.title?.trim();
                      return secTitle
                        ? `${secTitle} · Step ${currentStepNumber} of ${activePathFields.length}`
                        : `Step ${currentStepNumber} of ${activePathFields.length}`;
                    })()}
                  </span>
                  <span>{progressPct}% complete</span>
                </div>

                {renderFieldInput(currentField, currentStepNumber - 1)}

                {errorMsg && <p className="mt-3 text-xs font-medium text-rose-600">{errorMsg}</p>}

                <div
                  className="mt-8 flex items-center justify-between gap-3 border-t pt-5"
                  style={{ borderColor: theme.borderColor }}
                >
                  {fieldHistory.length > 0 ? (
                    <button
                      type="button"
                      onClick={handleBackConversational}
                      className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0"
                      style={{ borderColor: theme.borderColor, color: theme.textSecondary }}
                    >
                      <ArrowLeft className="h-4 w-4" />
                      Back
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex items-center gap-3">
                    {config.enableKeyboardShortcuts && viewport === 'desktop' && (
                      <span className="hidden sm:inline-flex items-center gap-1 text-xs" style={{ color: theme.textSecondary }}>
                        <CornerDownLeft className="h-3.5 w-3.5" />
                        Enter
                      </span>
                    )}
                    {(() => {
                      const nextTarget = resolveNextFieldTarget(form, currentField, answers);
                      let hasNextPlacedSequential = false;
                      for (let i = fieldIndex + 1; i < pathwayNodes.length; i += 1) {
                        if (pathwayNodes[i].inPathwayTree !== false) {
                          hasNextPlacedSequential = true;
                          break;
                        }
                      }
                      const isFinalStep =
                        nextTarget.kind === 'submit' ||
                        (nextTarget.kind === 'sequential' && !hasNextPlacedSequential);
                      return (
                        <button
                          type="button"
                          disabled={isSubmitting}
                          onClick={handleNextConversational}
                          className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
                          style={{ backgroundColor: accent, color: accentText }}
                        >
                          {isSubmitting
                            ? 'Submitting...'
                            : isFinalStep
                              ? config.ctaText || 'Submit'
                              : 'Continue'}
                          <ArrowRight className="h-4 w-4" />
                        </button>
                      );
                    })()}
                  </div>
                </div>
              </div>
            ) : null
          ) : config.layoutMode === 'stepper' ? (
            <div>
              <div className="mb-6 border-b pb-5" style={{ borderColor: theme.borderColor }}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums" style={{ color: theme.textSecondary }}>
                  <span>
                    Step {sectionIndex + 1} of {form.sections.length} · {form.title}
                  </span>
                  <span>{progressPct}%</span>
                </div>
                <h2
                  className="mt-2 text-2xl font-bold tracking-tight whitespace-pre-wrap break-words"
                  style={{ color: theme.textPrimary }}
                >
                  <FormFormattedText text={currentSection?.title || form.title} accentColor={accent} />
                </h2>
                {currentSection?.description && (
                  <p
                    className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: theme.textSecondary }}
                  >
                    <FormFormattedText text={currentSection.description} accentColor={accent} />
                  </p>
                )}
              </div>

              <div className="space-y-6">
                {currentSectionFields.map((f, idx) => renderFieldInput(f, idx))}
              </div>

              {errorMsg && <p className="mt-4 text-xs font-medium text-rose-600">{errorMsg}</p>}

              <div
                className="mt-8 flex items-center justify-between gap-3 border-t pt-5"
                style={{ borderColor: theme.borderColor }}
              >
                {sectionHistory.length > 1 ? (
                  <button
                    type="button"
                    onClick={handleBackSection}
                    className="inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-medium whitespace-nowrap shrink-0"
                    style={{ borderColor: theme.borderColor, color: theme.textSecondary }}
                  >
                    <ArrowLeft className="h-4 w-4" />
                    Back
                  </button>
                ) : (
                  <span />
                )}

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleNextSection}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  {isSubmitting
                    ? 'Submitting...'
                    : sectionIndex + 1 === form.sections.length
                      ? config.ctaText || 'Submit'
                      : 'Next step'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCompactSubmit} noValidate>
              <div className="mb-6 border-b pb-5" style={{ borderColor: theme.borderColor }}>
                <p className="text-xs font-medium tabular-nums" style={{ color: theme.textSecondary }}>
                  {activeQuestionFields.length} questions · {answeredCount} answered
                </p>
                <h2
                  className="mt-2 text-2xl font-bold tracking-tight whitespace-pre-wrap break-words"
                  style={{ color: theme.textPrimary }}
                >
                  <FormFormattedText text={form.title} accentColor={accent} />
                </h2>
                {form.description && (
                  <p
                    className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: theme.textSecondary }}
                  >
                    <FormFormattedText text={form.description} accentColor={accent} />
                  </p>
                )}
              </div>

              <div className="space-y-6">
                {activePathFields.map((f, idx) => {
                  const prevField = idx > 0 ? activePathFields[idx - 1] : null;
                  const showSectionBanner =
                    f.sectionIndex > 0 && (!prevField || prevField.sectionIndex !== f.sectionIndex);
                  const sec = showSectionBanner
                    ? form.sections.find((s) => s.index === f.sectionIndex)
                    : null;

                  return (
                    <React.Fragment key={f.id}>
                      {sec && (
                        <div className="pt-4 pb-2 border-b" style={{ borderColor: theme.borderColor }}>
                          <h3
                            className="text-lg font-bold tracking-tight whitespace-pre-wrap break-words"
                            style={{ color: theme.textPrimary }}
                          >
                            <FormFormattedText text={sec.title} accentColor={accent} />
                          </h3>
                          {sec.description && (
                            <p
                              className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words"
                              style={{ color: theme.textSecondary }}
                            >
                              <FormFormattedText text={sec.description} accentColor={accent} />
                            </p>
                          )}
                        </div>
                      )}
                      {renderFieldInput(f, idx)}
                    </React.Fragment>
                  );
                })}
              </div>

              {errorMsg && <p className="mt-4 text-xs font-medium text-rose-600">{errorMsg}</p>}

              <div className="mt-8 flex justify-end border-t pt-5" style={{ borderColor: theme.borderColor }}>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-60 whitespace-nowrap shrink-0"
                  style={{ backgroundColor: accent, color: accentText }}
                >
                  {isSubmitting ? 'Submitting...' : config.ctaText || 'Submit'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
