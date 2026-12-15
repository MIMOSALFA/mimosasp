import type { FormField, FormOption, FormSection, GridRow, ParsedForm, QuestionType } from '../types/form';

function extractBalancedArray(source: string, startMarker: string): string | null {
  const markerIndex = source.indexOf(startMarker);
  if (markerIndex === -1) return null;

  const bracketStart = source.indexOf('[', markerIndex + startMarker.length);
  if (bracketStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escapeNext = false;

  for (let i = bracketStart; i < source.length; i++) {
    const ch = source[i];
    if (escapeNext) {
      escapeNext = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escapeNext = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) {
          return source.slice(bracketStart, i + 1);
        }
      }
    }
  }
  return null;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function extractMetaTitle(html: string): string {
  const ogMatch = html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (ogMatch?.[1]) return decodeHtmlEntities(ogMatch[1]);
  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  if (titleMatch?.[1]) {
    return decodeHtmlEntities(titleMatch[1].replace(/\s*-\s*Google Forms\s*$/i, '').trim());
  }
  return 'Untitled Google Form';
}

function extractFormAction(html: string, sourceUrl?: string): string | undefined {
  const actionMatch = html.match(/<form[^>]+action=["']([^"']*\/formResponse[^"']*)["']/i);
  if (actionMatch?.[1]) {
    return decodeHtmlEntities(actionMatch[1]);
  }
  if (sourceUrl) {
    try {
      const parsed = new URL(sourceUrl);
      if (parsed.hostname === 'docs.google.com' && parsed.pathname.includes('/forms/')) {
        const cleanPath = parsed.pathname.replace(/\/(viewform|edit|prefill).*$/, '/formResponse');
        return `${parsed.origin}${cleanPath}`;
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function extractFbzx(html: string): string | undefined {
  const match =
    html.match(/name=["']fbzx["'][^>]+value=["']([^"']+)["']/i) ||
    html.match(/value=["']([^"']+)["'][^>]+name=["']fbzx["']/i);
  return match?.[1];
}

function mapTypeId(typeId: number): QuestionType {
  switch (typeId) {
    case 0:
      return 'short_text';
    case 1:
      return 'paragraph';
    case 2:
      return 'multiple_choice';
    case 3:
      return 'dropdown';
    case 4:
      return 'checkboxes';
    case 5:
      return 'linear_scale';
    case 6:
      return 'section_text';
    case 8:
      return 'page_break';
    case 9:
      return 'date';
    case 10:
      return 'time';
    case 18:
      return 'rating';
    default:
      return 'unsupported';
  }
}

function parseOptions(rawOptions: unknown): FormOption[] {
  if (!Array.isArray(rawOptions)) return [];
  const options: FormOption[] = [];
  for (const opt of rawOptions) {
    if (!Array.isArray(opt)) continue;
    const label = typeof opt[0] === 'string' ? opt[0] : '';
    const isOther = opt[4] === 1;
    const goToRaw = opt[1];
    const goToSectionId = typeof goToRaw === 'number' ? goToRaw : null;
    if (isOther) {
      options.push({
        label: label || 'Other',
        isOther: true,
        goToSectionId,
      });
    } else if (label !== '') {
      options.push({
        label,
        isOther: false,
        goToSectionId,
      });
    }
  }
  return options;
}

export function parseGoogleFormHtml(html: string, sourceUrl?: string): ParsedForm {
  const warnings: string[] = [];

  if (
    (html.includes('accounts.google.com/ServiceLogin') || html.includes('accounts.google.com/v3/signin')) &&
    !html.includes('FB_PUBLIC_LOAD_DATA_')
  ) {
    throw new Error(
      'This Google Form requires sign-in or is restricted to a private workspace. In Google Forms, open Settings → Responses and turn off "Restrict to users in your organization" and "Limit to 1 response", then use the public responder link.'
    );
  }

  const markerMatch = html.match(/FB_PUBLIC_LOAD_DATA_\s*=/);
  const rawJson = markerMatch ? extractBalancedArray(html, markerMatch[0]) : null;
  if (!rawJson) {
    throw new Error(
      'Could not find Google Form schema data in that page. Make sure you pasted a valid public Google Form responder link (e.g. https://docs.google.com/forms/d/e/.../viewform or https://forms.gle/...).'
    );
  }

  let data: unknown[];
  try {
    data = JSON.parse(rawJson);
  } catch {
    throw new Error('Failed to decode the Google Form structure. Please verify the URL opens a public form.');
  }

  const body = Array.isArray(data[1]) ? data[1] : [];
  const description = typeof body[0] === 'string' ? body[0] : '';
  const rawItems = Array.isArray(body[1]) ? body[1] : [];
  const titleCandidate =
    (typeof body[8] === 'string' && body[8].trim()) ||
    (typeof data[3] === 'string' && data[3].trim()) ||
    extractMetaTitle(html);

  const settings = Array.isArray(body[10]) ? body[10] : [];
  const emailCollectionMode = typeof settings[6] === 'number' ? settings[6] : 0;
  const collectsEmail = emailCollectionMode === 2 || emailCollectionMode === 3;
  if (emailCollectionMode === 2) {
    warnings.push(
      'This form uses "Verified" email collection in Google Forms, which requires responders to be signed into Google. Standard submissions from external apps may be rejected unless set to "Responder input" or "Do not collect".'
    );
  }

  const sections: FormSection[] = [
    {
      id: 0,
      index: 0,
      title: titleCandidate,
      description,
      nextSectionId: -1,
    },
  ];

  const fields: FormField[] = [];

  if (emailCollectionMode === 3) {
    fields.push({
      id: 'emailAddress',
      entryId: 'emailAddress',
      title: 'Email address',
      description: 'Required by the original Google Form settings.',
      type: 'short_text',
      required: true,
      sectionIndex: 0,
      placeholder: 'you@example.com',
    });
  }

  let currentSectionIndex = 0;

  for (const item of rawItems) {
    if (!Array.isArray(item)) continue;
    const itemId = typeof item[0] === 'number' ? item[0] : Math.floor(Math.random() * 1e9);
    const title = typeof item[1] === 'string' ? item[1] : '';
    const itemDesc = typeof item[2] === 'string' ? item[2] : '';
    const typeId = typeof item[3] === 'number' ? item[3] : -1;

    // Section / Page Break
    if (typeId === 8) {
      currentSectionIndex += 1;
      const nextRaw = item[5];
      const nextSectionId = typeof nextRaw === 'number' ? nextRaw : -1;
      sections.push({
        id: itemId,
        index: currentSectionIndex,
        title: title || `Section ${currentSectionIndex + 1}`,
        description: itemDesc,
        nextSectionId,
      });
      continue;
    }

    // Informational title & description block
    if (typeId === 6) {
      fields.push({
        id: String(itemId),
        entryId: '',
        title: title || 'Section Note',
        description: itemDesc,
        type: 'section_text',
        required: false,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    // Image / Video / File upload
    if (typeId === 11 || typeId === 12 || typeId === 13) {
      const label =
        typeId === 13
          ? 'File upload fields require native Google account sign-in in Google Forms.'
          : typeId === 11
            ? 'Embedded Google Form image block (skipped in standalone mode).'
            : 'Embedded Google Form video block (skipped in standalone mode).';
      if (typeId === 13) {
        warnings.push(`Question "${title || 'File Upload'}" uses Google Drive file upload, which requires native Google authentication.`);
      }
      fields.push({
        id: String(itemId),
        entryId: '',
        title: title || 'Media / Upload Item',
        description: itemDesc,
        type: 'unsupported',
        required: false,
        sectionIndex: currentSectionIndex,
        unsupportedReason: label,
      });
      continue;
    }

    const questionMetaList = Array.isArray(item[4]) ? item[4] : [];

    // Grid questions (Multiple choice grid or Checkbox grid)
    if (typeId === 7 && questionMetaList.length > 0) {
      const firstRow = Array.isArray(questionMetaList[0]) ? questionMetaList[0] : [];
      const cols = Array.isArray(firstRow[1])
        ? firstRow[1]
            .map((c: unknown) => (Array.isArray(c) && typeof c[0] === 'string' ? c[0] : ''))
            .filter(Boolean)
        : [];
      const isCheckboxGrid = Array.isArray(firstRow[11]) && firstRow[11][0] === 1;
      const rows: GridRow[] = [];
      let anyRequired = false;

      for (const row of questionMetaList) {
        if (!Array.isArray(row)) continue;
        const rowEntryId = row[0] !== undefined ? String(row[0]) : '';
        const rowRequired = row[2] === 1;
        if (rowRequired) anyRequired = true;
        const rowLabel =
          Array.isArray(row[3]) && typeof row[3][0] === 'string'
            ? row[3][0]
            : `Row ${rows.length + 1}`;
        if (rowEntryId) {
          rows.push({
            entryId: rowEntryId,
            label: rowLabel,
            required: rowRequired,
          });
        }
      }

      fields.push({
        id: String(itemId),
        entryId: rows[0]?.entryId ?? String(itemId),
        title: title || 'Grid Question',
        description: itemDesc,
        type: isCheckboxGrid ? 'grid_checkbox' : 'grid_radio',
        required: anyRequired,
        gridRows: rows,
        gridColumns: cols,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    const q = Array.isArray(questionMetaList[0]) ? questionMetaList[0] : null;
    if (!q || q[0] === undefined) {
      continue;
    }

    const entryId = String(q[0]);
    const required = q[2] === 1;
    const mappedType = mapTypeId(typeId);
    const options = parseOptions(q[1]);

    if (mappedType === 'linear_scale' || mappedType === 'rating') {
      const numericOpts = options
        .map((o) => Number(o.label))
        .filter((n) => !Number.isNaN(n));
      const scaleMin = numericOpts.length > 0 ? Math.min(...numericOpts) : 1;
      const scaleMax = numericOpts.length > 0 ? Math.max(...numericOpts) : 5;
      const labels = Array.isArray(q[3]) ? q[3] : [];
      fields.push({
        id: String(itemId),
        entryId,
        title: title || 'Rating',
        description: itemDesc,
        type: mappedType,
        required,
        options,
        scaleMin,
        scaleMax,
        scaleMinLabel: typeof labels[0] === 'string' ? labels[0] : '',
        scaleMaxLabel: typeof labels[1] === 'string' ? labels[1] : '',
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    fields.push({
      id: String(itemId),
      entryId,
      title: title || 'Untitled Question',
      description: itemDesc,
      type: mappedType,
      required,
      options: options.length > 0 ? options : undefined,
      sectionIndex: currentSectionIndex,
    });
  }

  const submitUrl = extractFormAction(html, sourceUrl);
  const fbzx = extractFbzx(html);

  if (fields.length === 0) {
    warnings.push('No interactive questions were detected in this form.');
  }

  return {
    title: titleCandidate,
    description,
    sourceUrl,
    submitUrl,
    fbzx,
    collectsEmail,
    isSample: false,
    sections,
    fields,
    warnings,
  };
}
