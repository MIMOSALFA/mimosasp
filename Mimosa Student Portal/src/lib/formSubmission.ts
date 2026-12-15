import type { AnswerValue, FormField, ParsedForm } from '../types/form';

export function isQuestionField(field: FormField): boolean {
  return field.type !== 'section_text' && field.type !== 'page_break' && field.type !== 'unsupported';
}

export function isPathwayNodeField(field: FormField): boolean {
  return field.type !== 'page_break' && field.type !== 'unsupported';
}

export function isFieldAnswered(field: FormField, value: AnswerValue | undefined): boolean {
  if (!isQuestionField(field)) return true;
  if (value === undefined || value === null) return false;

  if (field.type === 'checkboxes') {
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object' && 'selected' in value) {
      const hasStandard = value.selected.length > 0;
      const hasOther = Boolean(value.otherText && value.otherText.trim().length > 0);
      return hasStandard || hasOther;
    }
    return false;
  }

  if (field.type === 'multiple_choice') {
    if (typeof value === 'string') return value.trim().length > 0;
    if (typeof value === 'object' && 'selected' in value) {
      if (value.selected.includes('__other_option__')) {
        return Boolean(value.otherText && value.otherText.trim().length > 0);
      }
      return value.selected.length > 0;
    }
    return false;
  }

  if (field.type === 'grid_radio') {
    if (typeof value !== 'object' || Array.isArray(value) || !('rows' in value)) return false;
    const map = value.rows;
    const requiredRows = (field.gridRows ?? []).filter((r) => r.required);
    if (requiredRows.length === 0) {
      return Object.values(map).some((v) => typeof v === 'string' && v.trim().length > 0);
    }
    return requiredRows.every((r) => typeof map[r.entryId] === 'string' && String(map[r.entryId]).trim().length > 0);
  }

  if (field.type === 'grid_checkbox') {
    if (typeof value !== 'object' || Array.isArray(value) || !('rows' in value)) return false;
    const map = value.rows;
    const requiredRows = (field.gridRows ?? []).filter((r) => r.required);
    if (requiredRows.length === 0) {
      return Object.values(map).some((v) => Array.isArray(v) && v.length > 0);
    }
    return requiredRows.every((r) => Array.isArray(map[r.entryId]) && (map[r.entryId] as string[]).length > 0);
  }

  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  return false;
}

export function validateField(field: FormField, value: AnswerValue | undefined): string | null {
  if (!field.required) return null;
  if (!isFieldAnswered(field, value)) {
    return 'This response is required.';
  }
  return null;
}

export function buildGoogleFormEntries(
  form: ParsedForm,
  answers: Record<string, AnswerValue>
): Record<string, string | string[]> {
  const entries: Record<string, string | string[]> = {};

  for (const field of form.fields) {
    if (!isQuestionField(field)) continue;
    const val = answers[field.id];
    if (val === undefined || val === null) continue;

    if (field.entryId === 'emailAddress') {
      if (typeof val === 'string' && val.trim()) {
        entries['emailAddress'] = val.trim();
      }
      continue;
    }

    const prefix = `entry.${field.entryId}`;

    if (field.type === 'date' && typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val)) {
      const [year, month, day] = val.split('-');
      entries[`${prefix}_year`] = year;
      entries[`${prefix}_month`] = String(Number(month));
      entries[`${prefix}_day`] = String(Number(day));
      continue;
    }

    if (field.type === 'time' && typeof val === 'string' && /^\d{2}:\d{2}$/.test(val)) {
      const [hour, minute] = val.split(':');
      entries[`${prefix}_hour`] = hour;
      entries[`${prefix}_minute`] = minute;
      continue;
    }

    if (field.type === 'checkboxes') {
      if (Array.isArray(val)) {
        if (val.length > 0) entries[prefix] = val;
      } else if (typeof val === 'object' && 'selected' in val) {
        const list = [...val.selected];
        if (val.otherText && val.otherText.trim()) {
          if (!list.includes('__other_option__')) list.push('__other_option__');
          entries[`${prefix}.other_option_response`] = val.otherText.trim();
        }
        if (list.length > 0) entries[prefix] = list;
      }
      continue;
    }

    if (field.type === 'multiple_choice') {
      if (typeof val === 'string' && val.trim()) {
        entries[prefix] = val;
      } else if (typeof val === 'object' && 'selected' in val) {
        const first = val.selected[0];
        if (first === '__other_option__' && val.otherText?.trim()) {
          entries[prefix] = '__other_option__';
          entries[`${prefix}.other_option_response`] = val.otherText.trim();
        } else if (first) {
          entries[prefix] = first;
        }
      }
      continue;
    }

    if (field.type === 'grid_radio' || field.type === 'grid_checkbox') {
      if (typeof val === 'object' && !Array.isArray(val) && 'rows' in val) {
        const map = val.rows;
        for (const row of field.gridRows ?? []) {
          const rowVal = map[row.entryId];
          if (typeof rowVal === 'string' && rowVal.trim()) {
            entries[`entry.${row.entryId}`] = rowVal;
          } else if (Array.isArray(rowVal) && rowVal.length > 0) {
            entries[`entry.${row.entryId}`] = rowVal;
          }
        }
      }
      continue;
    }

    if (typeof val === 'string' && val.trim()) {
      entries[prefix] = val.trim();
    }
  }

  return entries;
}

export function resolveNextSectionIndex(
  form: ParsedForm,
  currentSectionIndex: number,
  answers: Record<string, AnswerValue>
): number | 'submit' {
  const sectionFields = form.fields.filter((f) => f.sectionIndex === currentSectionIndex);

  // Check if any answered multiple_choice / dropdown field triggers conditional branching
  for (const field of sectionFields) {
    if ((field.type === 'multiple_choice' || field.type === 'dropdown') && field.options) {
      const val = answers[field.id];
      const selectedLabel =
        typeof val === 'string'
          ? val
          : val && typeof val === 'object' && 'selected' in val
            ? val.selected[0]
            : undefined;
      if (selectedLabel) {
        const matched = field.options.find((opt) =>
          selectedLabel === '__other_option__' ? opt.isOther : opt.label === selectedLabel
        );
        if (matched && typeof matched.goToSectionId === 'number') {
          if (matched.goToSectionId === -2) return 'submit';
          if (matched.goToSectionId > 0) {
            const targetSec = form.sections.find((s) => s.id === matched.goToSectionId);
            if (targetSec) return targetSec.index;
          }
        }
      }
    }
  }

  const currentSec = form.sections.find((s) => s.index === currentSectionIndex);
  if (currentSec && typeof currentSec.nextSectionId === 'number') {
    if (currentSec.nextSectionId === -2) return 'submit';
    if (currentSec.nextSectionId > 0) {
      const targetSec = form.sections.find((s) => s.id === currentSec.nextSectionId);
      if (targetSec) return targetSec.index;
    }
  }

  if (currentSectionIndex + 1 < form.sections.length) {
    return currentSectionIndex + 1;
  }
  return 'submit';
}

export function formatAnswerSummary(field: FormField, value: AnswerValue | undefined): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'string') return value.trim() || '—';
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : '—';
  if ('selected' in value) {
    const items = value.selected.map((s) =>
      s === '__other_option__' ? `Other: ${value.otherText ?? ''}` : s
    );
    return items.length > 0 ? items.join(', ') : '—';
  }
  const map = 'rows' in value ? value.rows : {};
  const gridPairs = (field.gridRows ?? [])
    .map((r) => {
      const rv = map[r.entryId];
      if (!rv || (Array.isArray(rv) && rv.length === 0)) return null;
      return `${r.label}: ${Array.isArray(rv) ? rv.join(', ') : rv}`;
    })
    .filter(Boolean);
  return gridPairs.length > 0 ? gridPairs.join(' · ') : '—';
}

export function resolveNextFieldTarget(
  form: ParsedForm,
  currentField: FormField,
  answers: Record<string, AnswerValue>
): { kind: 'field'; fieldId: string } | { kind: 'submit' } | { kind: 'sequential' } {
  const nodeFields = form.fields.filter(isPathwayNodeField);

  // 1. Check option-level branching on multiple_choice / dropdown
  if ((currentField.type === 'multiple_choice' || currentField.type === 'dropdown') && currentField.options) {
    const val = answers[currentField.id];
    const chosen =
      typeof val === 'string'
        ? val
        : val && typeof val === 'object' && 'selected' in val
          ? val.selected[0]
          : undefined;

    if (chosen) {
      const matched = currentField.options.find((o) =>
        chosen === '__other_option__' ? o.isOther : o.label === chosen
      );
      if (matched) {
        if (matched.goToFieldId === '__SUBMIT__' || matched.goToSectionId === -2) {
          return { kind: 'submit' };
        }
        if (matched.goToFieldId) {
          const targetExists = nodeFields.some((f) => f.id === matched.goToFieldId);
          if (targetExists) {
            return { kind: 'field', fieldId: matched.goToFieldId };
          }
        }
        if (typeof matched.goToSectionId === 'number' && matched.goToSectionId > 0) {
          const targetSection = form.sections.find((s) => s.id === matched.goToSectionId);
          if (targetSection) {
            const firstInSection = nodeFields.find((f) => f.sectionIndex === targetSection.index);
            if (firstInSection) {
              return { kind: 'field', fieldId: firstInSection.id };
            }
          }
        }
      }
    }
  }

  // 2. Check node-level defaultNextFieldId (merging back from a branch)
  if (currentField.defaultNextFieldId === '__SUBMIT__') {
    return { kind: 'submit' };
  }
  if (currentField.defaultNextFieldId) {
    const targetExists = nodeFields.some((f) => f.id === currentField.defaultNextFieldId);
    if (targetExists) {
      return { kind: 'field', fieldId: currentField.defaultNextFieldId };
    }
  }

  return { kind: 'sequential' };
}

export function getStartFieldIndex(form: ParsedForm, nodeFields: FormField[]): number {
  if (nodeFields.length === 0) return 0;
  if (form.pathwayStartFieldId) {
    const idx = nodeFields.findIndex(
      (f) => f.id === form.pathwayStartFieldId && f.inPathwayTree !== false
    );
    if (idx !== -1) return idx;
  }
  const firstPlaced = nodeFields.findIndex((f) => f.inPathwayTree !== false);
  return firstPlaced !== -1 ? firstPlaced : 0;
}

export function computeActivePathFields(
  form: ParsedForm,
  answers: Record<string, AnswerValue>
): FormField[] {
  const nodeFields = form.fields.filter(isPathwayNodeField);
  if (nodeFields.length === 0) return [];

  const hasCustomPlanning =
    Boolean(form.pathwayStartFieldId) ||
    nodeFields.some((f) => f.inPathwayTree === false);

  const hasAnyBranching = nodeFields.some(
    (f) =>
      Boolean(f.defaultNextFieldId) ||
      Boolean(f.options?.some((o) => Boolean(o.goToFieldId) || (typeof o.goToSectionId === 'number' && o.goToSectionId !== -1)))
  );

  if (!hasAnyBranching && !hasCustomPlanning) return form.fields;

  // Walk from planned start node following current answers to find the active pathway
  const visitedIds = new Set<string>();
  const orderedPath: FormField[] = [];
  let cursorIdx = getStartFieldIndex(form, nodeFields);

  while (cursorIdx >= 0 && cursorIdx < nodeFields.length && visitedIds.size < nodeFields.length) {
    const current = nodeFields[cursorIdx];
    if (visitedIds.has(current.id)) break;
    visitedIds.add(current.id);
    orderedPath.push(current);

    const next = resolveNextFieldTarget(form, current, answers);
    if (next.kind === 'submit') {
      break;
    }
    if (next.kind === 'field') {
      const targetIdx = nodeFields.findIndex((f) => f.id === next.fieldId);
      if (targetIdx === -1) break;
      cursorIdx = targetIdx;
    } else {
      let nextSeqIdx = cursorIdx + 1;
      while (nextSeqIdx < nodeFields.length && nodeFields[nextSeqIdx].inPathwayTree === false) {
        nextSeqIdx += 1;
      }
      cursorIdx = nextSeqIdx;
    }
  }

  return orderedPath;
}
