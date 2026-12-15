import type { FormField, FormSection, NodePosition, ParsedForm } from '../types/form';

interface SavedCustomFormSnapshot {
  version: 2;
  title: string;
  description: string;
  sections: FormSection[];
  fields: FormField[];
  pathwayStartFieldId?: string;
  submitNodePosition?: NodePosition;
  submitUrl?: string;
  fbzx?: string;
  updatedAt: string;
}

const SNAPSHOT_PREFIX = 'formshift_custom_form_v2_';

function getFormKey(form: ParsedForm): string {
  const idPart =
    form.formId ||
    form.linkedSheetId ||
    form.title.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  return `${SNAPSHOT_PREFIX}${idPart}`;
}

export function savePathwayMetadata(
  form: ParsedForm,
  submitNodePosition?: NodePosition
): void {
  try {
    const snapshot: SavedCustomFormSnapshot = {
      version: 2,
      title: form.title,
      description: form.description,
      sections: form.sections,
      fields: form.fields,
      pathwayStartFieldId: form.pathwayStartFieldId,
      submitNodePosition,
      submitUrl: form.submitUrl,
      fbzx: form.fbzx,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(getFormKey(form), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function applySavedPathwayMetadata(form: ParsedForm): {
  form: ParsedForm;
  submitNodePosition?: NodePosition;
  hasLocalCustomizations: boolean;
} {
  try {
    const raw = localStorage.getItem(getFormKey(form));
    if (!raw) return { form, hasLocalCustomizations: false };
    const snap = JSON.parse(raw) as SavedCustomFormSnapshot;
    if (snap.version !== 2 || !Array.isArray(snap.fields)) {
      return { form, hasLocalCustomizations: false };
    }

    return {
      form: {
        ...form,
        title: snap.title ?? form.title,
        description: snap.description ?? form.description,
        sections: Array.isArray(snap.sections) && snap.sections.length > 0 ? snap.sections : form.sections,
        fields: snap.fields,
        pathwayStartFieldId: snap.pathwayStartFieldId,
        submitUrl: form.submitUrl || snap.submitUrl,
        fbzx: form.fbzx || snap.fbzx,
      },
      submitNodePosition: snap.submitNodePosition,
      hasLocalCustomizations: true,
    };
  } catch {
    return { form, hasLocalCustomizations: false };
  }
}

export function clearSavedPathwayMetadata(form: ParsedForm): void {
  try {
    localStorage.removeItem(getFormKey(form));
  } catch {
    // Ignore
  }
}
