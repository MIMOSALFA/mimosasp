import type {
  DriveFileItem,
  FormField,
  FormOption,
  FormResponseRecord,
  FormSection,
  GridRow,
  ParsedForm,
  SheetRosterData,
  SheetTabInfo,
} from '../types/form';

export const DRIVE_FORM_MIME = 'application/vnd.google-apps.form';
export const DRIVE_SHEET_MIME = 'application/vnd.google-apps.spreadsheet';

export class WorkspaceAuthError extends Error {
  constructor(message = 'Your Google Workspace session expired. Please sign in again.') {
    super(message);
    this.name = 'WorkspaceAuthError';
  }
}

async function googleFetch<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401) {
    throw new WorkspaceAuthError();
  }

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    const errMessage =
      (json as { error?: { message?: string } } | null)?.error?.message ||
      `Google Workspace API error (${res.status}).`;
    throw new Error(errMessage);
  }

  return json as T;
}

export async function listDriveRegistrationFiles(
  token: string,
  searchQuery = ''
): Promise<{ forms: DriveFileItem[]; sheets: DriveFileItem[] }> {
  const escapedSearch = searchQuery.trim().replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const baseFilter = `(mimeType='${DRIVE_FORM_MIME}' or mimeType='${DRIVE_SHEET_MIME}') and trashed=false`;
  const q = escapedSearch ? `${baseFilter} and name contains '${escapedSearch}'` : baseFilter;

  const params = new URLSearchParams({
    q,
    fields: 'files(id,name,mimeType,modifiedTime,webViewLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '60',
  });

  const data = await googleFetch<{ files?: DriveFileItem[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    token
  );

  const files = data.files ?? [];
  return {
    forms: files.filter((f) => f.mimeType === DRIVE_FORM_MIME),
    sheets: files.filter((f) => f.mimeType === DRIVE_SHEET_MIME),
  };
}

interface GoogleFormApiItem {
  itemId?: string;
  title?: string;
  description?: string;
  pageBreakItem?: Record<string, unknown>;
  textItem?: Record<string, unknown>;
  imageItem?: Record<string, unknown>;
  videoItem?: Record<string, unknown>;
  questionItem?: {
    question?: {
      questionId?: string;
      required?: boolean;
      textQuestion?: { paragraph?: boolean };
      choiceQuestion?: {
        type?: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';
        options?: Array<{
          value?: string;
          isOther?: boolean;
          goToAction?: 'NEXT_SECTION' | 'RESTART_FORM' | 'SUBMIT_FORM';
          goToSectionId?: string;
        }>;
      };
      scaleQuestion?: {
        low?: number;
        high?: number;
        lowLabel?: string;
        highLabel?: string;
      };
      ratingQuestion?: {
        ratingScaleLevel?: number;
      };
      dateQuestion?: {
        includeTime?: boolean;
        includeYear?: boolean;
      };
      timeQuestion?: {
        duration?: boolean;
      };
      fileUploadQuestion?: Record<string, unknown>;
    };
  };
  questionGroupItem?: {
    questions?: Array<{
      questionId?: string;
      required?: boolean;
      rowQuestion?: { title?: string };
    }>;
    grid?: {
      columns?: {
        type?: 'RADIO' | 'CHECKBOX';
        options?: Array<{ value?: string }>;
      };
    };
  };
}

interface GoogleFormApiResponse {
  formId: string;
  info?: {
    title?: string;
    documentTitle?: string;
    description?: string;
  };
  settings?: {
    emailCollectionType?: string;
  };
  responderUri?: string;
  linkedSheetId?: string;
  items?: GoogleFormApiItem[];
}

export async function fetchGoogleFormById(token: string, formId: string): Promise<ParsedForm> {
  const safeId = encodeURIComponent(formId.trim());
  const raw = await googleFetch<GoogleFormApiResponse>(
    `https://forms.googleapis.com/v1/forms/${safeId}`,
    token
  );

  const title = raw.info?.title || raw.info?.documentTitle || 'Student Registration Form';
  const description = raw.info?.description || '';
  const warnings: string[] = [];

  const sections: FormSection[] = [
    {
      id: 0,
      sectionKey: '0',
      index: 0,
      title,
      description,
      nextSectionId: -1,
    },
  ];

  const fields: FormField[] = [];
  let currentSectionIndex = 0;

  // First pass: map pageBreak itemIds to section indices for conditional branching
  const sectionKeyToIndex = new Map<string, number>();
  let tempSectionIdx = 0;
  for (const item of raw.items ?? []) {
    if (item.pageBreakItem) {
      tempSectionIdx += 1;
      if (item.itemId) {
        sectionKeyToIndex.set(item.itemId, tempSectionIdx);
      }
    }
  }

  const emailCollectionType = raw.settings?.emailCollectionType;
  if (emailCollectionType === 'RESPONDER_INPUT') {
    fields.push({
      id: 'emailAddress',
      entryId: 'emailAddress',
      title: 'Student Email Address',
      description: 'Required by the Google Form settings.',
      type: 'short_text',
      required: true,
      sectionIndex: 0,
      placeholder: 'student@school.edu',
    });
  } else if (emailCollectionType === 'VERIFIED') {
    warnings.push(
      'This Google Form collects verified Google account emails. Walk-in submissions without a student Google sign-in can still be saved directly to your linked Google Sheet.'
    );
  }

  const rawItems = raw.items ?? [];
  for (let itemIndex = 0; itemIndex < rawItems.length; itemIndex++) {
    const item = rawItems[itemIndex];
    const itemId = item.itemId || `item_${Math.random().toString(36).slice(2, 9)}`;
    const itemTitle = item.title || '';
    const itemDesc = item.description || '';

    if (item.pageBreakItem) {
      currentSectionIndex += 1;
      sections.push({
        id: currentSectionIndex,
        sectionKey: itemId,
        apiItemIndex: itemIndex,
        index: currentSectionIndex,
        title: itemTitle || `Section ${currentSectionIndex + 1}`,
        description: itemDesc,
        nextSectionId: -1,
      });
      continue;
    }

    if (item.textItem) {
      fields.push({
        id: itemId,
        entryId: '',
        apiItemIndex: itemIndex,
        title: itemTitle || 'Registration Instructions',
        description: itemDesc,
        type: 'section_text',
        required: false,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (item.imageItem || item.videoItem) {
      fields.push({
        id: itemId,
        entryId: '',
        apiItemIndex: itemIndex,
        title: itemTitle || 'Media Item',
        description: itemDesc,
        type: 'unsupported',
        required: false,
        sectionIndex: currentSectionIndex,
        unsupportedReason: 'Embedded Drive image/video block.',
      });
      continue;
    }

    if (item.questionGroupItem) {
      const cols = (item.questionGroupItem.grid?.columns?.options ?? [])
        .map((c) => c.value ?? '')
        .filter(Boolean);
      const isCheckbox = item.questionGroupItem.grid?.columns?.type === 'CHECKBOX';
      const rows: GridRow[] = (item.questionGroupItem.questions ?? []).map((q, idx) => ({
        entryId: q.questionId || `${itemId}_row_${idx}`,
        questionId: q.questionId,
        label: q.rowQuestion?.title || `Row ${idx + 1}`,
        required: Boolean(q.required),
      }));

      fields.push({
        id: itemId,
        entryId: rows[0]?.entryId ?? itemId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Grid Selection',
        description: itemDesc,
        type: isCheckbox ? 'grid_checkbox' : 'grid_radio',
        required: rows.some((r) => r.required),
        gridRows: rows,
        gridColumns: cols,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    const q = item.questionItem?.question;
    if (!q) continue;
    const qId = q.questionId || itemId;
    const required = Boolean(q.required);

    if (q.fileUploadQuestion) {
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'File Upload',
        description: itemDesc,
        type: 'unsupported',
        required: false,
        sectionIndex: currentSectionIndex,
        unsupportedReason: 'Google Drive file upload fields are completed via the native Google Form responder link.',
      });
      continue;
    }

    if (q.textQuestion) {
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Question',
        description: itemDesc,
        type: q.textQuestion.paragraph ? 'paragraph' : 'short_text',
        required,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (q.choiceQuestion) {
      const choiceType = q.choiceQuestion.type;
      const mappedType =
        choiceType === 'CHECKBOX'
          ? 'checkboxes'
          : choiceType === 'DROP_DOWN'
            ? 'dropdown'
            : 'multiple_choice';

      const options: FormOption[] = (q.choiceQuestion.options ?? []).map((opt) => {
        let goToSectionId: number | null = null;
        if (opt.goToAction === 'SUBMIT_FORM') {
          goToSectionId = -2;
        } else if (opt.goToSectionId && sectionKeyToIndex.has(opt.goToSectionId)) {
          goToSectionId = sectionKeyToIndex.get(opt.goToSectionId) ?? null;
        }
        return {
          label: opt.isOther ? 'Other' : opt.value || 'Option',
          isOther: Boolean(opt.isOther),
          goToSectionId,
          goToSectionKey: opt.goToSectionId ?? null,
        };
      });

      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Choose an option',
        description: itemDesc,
        type: mappedType,
        required,
        options,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (q.scaleQuestion) {
      const low = q.scaleQuestion.low ?? 1;
      const high = q.scaleQuestion.high ?? 5;
      const options: FormOption[] = [];
      for (let n = low; n <= high; n++) {
        options.push({ label: String(n) });
      }
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Scale',
        description: itemDesc,
        type: 'linear_scale',
        required,
        options,
        scaleMin: low,
        scaleMax: high,
        scaleMinLabel: q.scaleQuestion.lowLabel || '',
        scaleMaxLabel: q.scaleQuestion.highLabel || '',
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (q.ratingQuestion) {
      const max = q.ratingQuestion.ratingScaleLevel ?? 5;
      const options: FormOption[] = [];
      for (let n = 1; n <= max; n++) {
        options.push({ label: String(n) });
      }
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Rating',
        description: itemDesc,
        type: 'rating',
        required,
        options,
        scaleMin: 1,
        scaleMax: max,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (q.dateQuestion) {
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Date',
        description: itemDesc,
        type: 'date',
        required,
        sectionIndex: currentSectionIndex,
      });
      continue;
    }

    if (q.timeQuestion) {
      fields.push({
        id: itemId,
        entryId: qId,
        questionId: qId,
        apiItemIndex: itemIndex,
        title: itemTitle || 'Time',
        description: itemDesc,
        type: 'time',
        required,
        sectionIndex: currentSectionIndex,
      });
    }
  }

  // Try to enrich public Google Form entry IDs (for direct formResponse submission) if responderUri is public
  let submitUrl: string | undefined;
  let fbzx: string | undefined;
  if (raw.responderUri) {
    try {
      const parseRes = await fetch('/api/parse-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw.responderUri }),
      });
      if (parseRes.ok && (parseRes.headers.get('content-type') || '').includes('application/json')) {
        const parseJson = (await parseRes.json()) as { form?: ParsedForm };
        if (parseJson.form?.submitUrl) {
          submitUrl = parseJson.form.submitUrl;
          fbzx = parseJson.form.fbzx;
          // Match entryIds by question title/order onto fields so live formResponse submission works seamlessly
          const publicFields = parseJson.form.fields;
          for (const field of fields) {
            const matched = publicFields.find(
              (pf) => pf.title.trim().toLowerCase() === field.title.trim().toLowerCase() && pf.entryId
            );
            if (matched) {
              field.entryId = matched.entryId;
              if (field.gridRows && matched.gridRows) {
                field.gridRows = field.gridRows.map((gr, idx) => ({
                  ...gr,
                  entryId: matched.gridRows?.[idx]?.entryId || gr.entryId,
                }));
              }
            }
          }
        }
      }
    } catch {
      // Non-fatal: form might be restricted to organization; Sheet-backed registration still works
    }
  }

  return {
    formId: raw.formId,
    title,
    description,
    responderUri: raw.responderUri,
    linkedSheetId: raw.linkedSheetId,
    submitUrl,
    fbzx,
    collectsEmail: Boolean(emailCollectionType && emailCollectionType !== 'DO_NOT_COLLECT'),
    isSample: false,
    sections,
    fields,
    warnings,
  };
}

interface RawFormResponsesApi {
  responses?: Array<{
    responseId?: string;
    createTime?: string;
    lastSubmittedTime?: string;
    respondentEmail?: string;
    answers?: Record<
      string,
      {
        questionId?: string;
        textAnswers?: {
          answers?: Array<{ value?: string }>;
        };
      }
    >;
  }>;
}

export async function fetchFormResponses(
  token: string,
  formId: string,
  form: ParsedForm
): Promise<FormResponseRecord[]> {
  const safeId = encodeURIComponent(formId.trim());
  const data = await googleFetch<RawFormResponsesApi>(
    `https://forms.googleapis.com/v1/forms/${safeId}/responses?pageSize=100`,
    token
  );

  const qIdToTitle = new Map<string, string>();
  for (const field of form.fields) {
    if (field.questionId) {
      qIdToTitle.set(field.questionId, field.title);
    }
    for (const row of field.gridRows ?? []) {
      if (row.questionId) {
        qIdToTitle.set(row.questionId, `${field.title} — ${row.label}`);
      }
    }
  }

  return (data.responses ?? []).map((r, idx) => {
    const answersByQuestionTitle: Record<string, string> = {};
    for (const [qId, ans] of Object.entries(r.answers ?? {})) {
      const label = qIdToTitle.get(qId) || `Question ${qId}`;
      const vals = (ans.textAnswers?.answers ?? []).map((a) => a.value ?? '').filter(Boolean);
      answersByQuestionTitle[label] = vals.join(', ');
    }
    return {
      responseId: r.responseId || `resp_${idx}`,
      submittedAt: r.lastSubmittedTime || r.createTime || '',
      respondentEmail: r.respondentEmail,
      answersByQuestionTitle,
    };
  });
}

export async function createStudentRegistrationForm(
  token: string,
  title: string,
  description: string
): Promise<string> {
  const created = await googleFetch<{ formId: string }>(
    'https://forms.googleapis.com/v1/forms',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        info: {
          title: title.trim() || 'Student Registration Form',
          documentTitle: title.trim() || 'Student Registration Form',
        },
      }),
    }
  );

  const safeId = encodeURIComponent(created.formId);
  const requests = [
    {
      updateFormInfo: {
        info: {
          description:
            description.trim() ||
            'Complete your student registration details below. Your submission goes directly to our registration desk.',
        },
        updateMask: 'description',
      },
    },
    {
      createItem: {
        item: {
          title: 'Student Full Name',
          description: 'Enter your legal first and last name.',
          questionItem: {
            question: {
              required: true,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 0 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Student ID Number',
          description: 'Leave blank if you are a newly enrolling student.',
          questionItem: {
            question: {
              required: false,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 1 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Email Address',
          questionItem: {
            question: {
              required: true,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 2 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Grade / Program Level',
          questionItem: {
            question: {
              required: true,
              choiceQuestion: {
                type: 'DROP_DOWN',
                options: [
                  { value: 'Grade 9 / Freshman' },
                  { value: 'Grade 10 / Sophomore' },
                  { value: 'Grade 11 / Junior' },
                  { value: 'Grade 12 / Senior' },
                  { value: 'Undergraduate / Continuing Ed' },
                ],
              },
            },
          },
        },
        location: { index: 3 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Preferred Session / Track',
          questionItem: {
            question: {
              required: true,
              choiceQuestion: {
                type: 'RADIO',
                options: [
                  { value: 'Morning Orientation & Advising' },
                  { value: 'Afternoon Course Registration' },
                  { value: 'Full-Day Campus Onboarding' },
                ],
              },
            },
          },
        },
        location: { index: 4 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Parent / Emergency Contact Phone',
          questionItem: {
            question: {
              required: false,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: 5 },
      },
    },
    {
      createItem: {
        item: {
          title: 'Accommodations or Advisor Notes',
          questionItem: {
            question: {
              required: false,
              textQuestion: { paragraph: true },
            },
          },
        },
        location: { index: 6 },
      },
    },
  ];

  await googleFetch(`https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });

  return created.formId;
}

export async function createRegistrationSpreadsheet(
  token: string,
  title: string,
  headers: string[]
): Promise<string> {
  const created = await googleFetch<{ spreadsheetId: string }>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: title.trim() || 'Student Registration Roster',
        },
        sheets: [
          {
            properties: {
              title: 'Registrations',
            },
          },
        ],
      }),
    }
  );

  const safeId = encodeURIComponent(created.spreadsheetId);
  const range = encodeURIComponent("'Registrations'!A1");
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${range}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [headers],
      }),
    }
  );

  return created.spreadsheetId;
}

export async function fetchSheetRoster(
  token: string,
  spreadsheetId: string,
  preferredTab?: string
): Promise<SheetRosterData> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const meta = await googleFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: SheetTabInfo }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}?fields=spreadsheetId,properties.title,sheets(properties(sheetId,title,gridProperties))`,
    token
  );

  const tabs: SheetTabInfo[] = (meta.sheets ?? [])
    .map((s) => s.properties)
    .filter((p): p is SheetTabInfo => Boolean(p && p.title));

  const activeTab =
    (preferredTab && tabs.find((t) => t.title === preferredTab)?.title) ||
    tabs[0]?.title ||
    'Sheet1';

  const safeRange = encodeURIComponent(`'${activeTab.replace(/'/g, "''")}'!A1:Z500`);
  const valuesRes = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${safeRange}`,
    token
  );

  const matrix = valuesRes.values ?? [];
  const headers = matrix[0] ?? [];
  const rows = matrix.slice(1).map((rowVals, idx) => ({
    rowNumber: idx + 2,
    values: headers.map((_, colIdx) => rowVals[colIdx] ?? ''),
  }));

  return {
    spreadsheetId: meta.spreadsheetId,
    spreadsheetTitle: meta.properties?.title || 'Registration Roster',
    tabs,
    activeTab,
    headers,
    rows,
  };
}

export async function appendSheetRow(
  token: string,
  spreadsheetId: string,
  tabTitle: string,
  rowValues: string[]
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const safeRange = encodeURIComponent(`'${tabTitle.replace(/'/g, "''")}'!A1`);
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${safeRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        values: [rowValues],
      }),
    }
  );
}

function columnIndexToA1(colIdx: number): string {
  let n = colIdx + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

export async function updateSheetCell(
  token: string,
  spreadsheetId: string,
  tabTitle: string,
  rowNumber: number,
  colIndex: number,
  value: string
): Promise<void> {
  const safeId = encodeURIComponent(spreadsheetId.trim());
  const cellRef = `'${tabTitle.replace(/'/g, "''")}'!${columnIndexToA1(colIndex)}${rowNumber}`;
  const safeRange = encodeURIComponent(cellRef);

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${safeRange}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      body: JSON.stringify({
        values: [[value]],
      }),
    }
  );
}

export function buildRosterFormFromSheet(roster: SheetRosterData): ParsedForm {
  const fields: FormField[] = roster.headers
    .filter((h) => {
      const low = h.trim().toLowerCase();
      return low !== 'timestamp' && low !== 'check-in status' && low !== 'status';
    })
    .map((header, idx) => {
      const low = header.toLowerCase();
      const isLong = low.includes('note') || low.includes('accommodation') || low.includes('comment');
      const isDate = low.includes('date') || low.includes('dob') || low.includes('birth');
      return {
        id: `col_${idx}_${header}`,
        entryId: header,
        title: header,
        type: isLong ? 'paragraph' : isDate ? 'date' : 'short_text',
        required: low.includes('name') || low.includes('email'),
        sectionIndex: 0,
      };
    });

  return {
    title: roster.spreadsheetTitle,
    description: `Student registration intake synced directly to "${roster.activeTab}" in your Google Drive.`,
    linkedSheetId: roster.spreadsheetId,
    isSample: false,
    sections: [
      {
        id: 0,
        index: 0,
        title: roster.spreadsheetTitle,
        description: `Saves each new student directly into "${roster.activeTab}".`,
      },
    ],
    fields,
    warnings: [],
  };
}

export function parseGoogleFormIdentifier(
  rawInput: string
):
  | { kind: 'drive_form_id'; formId: string }
  | { kind: 'public_url'; url: string }
  | { kind: 'invalid'; message: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'invalid', message: 'Enter a Google Form URL or Form ID.' };
  }

  // Bare Google Form ID without URL
  if (!trimmed.includes('/') && !trimmed.includes('.')) {
    if (trimmed.startsWith('1FAIpQL')) {
      return {
        kind: 'public_url',
        url: `https://docs.google.com/forms/d/e/${trimmed}/viewform`,
      };
    }
    if (/^[a-zA-Z0-9_-]{12,}$/.test(trimmed)) {
      return { kind: 'drive_form_id', formId: trimmed };
    }
    return { kind: 'invalid', message: 'That does not look like a valid Google Form URL or Form ID.' };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return { kind: 'invalid', message: 'Invalid URL format. Paste a Google Form link or Form ID.' };
  }

  if (parsed.hostname === 'forms.gle') {
    return { kind: 'public_url', url: parsed.toString() };
  }

  if (parsed.hostname === 'docs.google.com' && parsed.pathname.startsWith('/forms/')) {
    if (parsed.pathname.includes('/d/e/')) {
      return { kind: 'public_url', url: parsed.toString() };
    }
    const match = parsed.pathname.match(/\/forms\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/);
    if (match?.[1]) {
      return { kind: 'drive_form_id', formId: match[1] };
    }
  }

  return {
    kind: 'invalid',
    message: 'Please paste a Google Forms URL (docs.google.com/forms/... or forms.gle/...) or Form ID.',
  };
}

function buildQuestionPayload(field: FormField): Record<string, unknown> | null {
  switch (field.type) {
    case 'short_text':
      return {
        required: field.required,
        textQuestion: { paragraph: false },
      };
    case 'paragraph':
      return {
        required: field.required,
        textQuestion: { paragraph: true },
      };
    case 'multiple_choice':
    case 'checkboxes':
    case 'dropdown': {
      const type =
        field.type === 'checkboxes'
          ? 'CHECKBOX'
          : field.type === 'dropdown'
            ? 'DROP_DOWN'
            : 'RADIO';
      const cleanedOptions = (field.options ?? [])
        .filter((o) => o.isOther || o.label.trim().length > 0)
        .map((o) => (o.isOther ? { isOther: true } : { value: o.label.trim() }));
      return {
        required: field.required,
        choiceQuestion: {
          type,
          options: cleanedOptions.length > 0 ? cleanedOptions : [{ value: 'Option 1' }],
        },
      };
    }
    case 'linear_scale':
      return {
        required: field.required,
        scaleQuestion: {
          low: field.scaleMin ?? 1,
          high: field.scaleMax ?? 5,
          lowLabel: field.scaleMinLabel ?? '',
          highLabel: field.scaleMaxLabel ?? '',
        },
      };
    case 'date':
      return {
        required: field.required,
        dateQuestion: { includeTime: false, includeYear: true },
      };
    case 'time':
      return {
        required: field.required,
        timeQuestion: { duration: false },
      };
    default:
      return null;
  }
}

export async function saveGoogleFormInfo(
  token: string,
  formId: string,
  title: string,
  description: string
): Promise<void> {
  const safeId = encodeURIComponent(formId.trim());
  await googleFetch(`https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          updateFormInfo: {
            info: {
              title: title.trim() || 'Student Registration Form',
              description: description.trim(),
            },
            updateMask: 'title,description',
          },
        },
      ],
    }),
  });
}

export async function saveGoogleFormEdits(
  token: string,
  original: ParsedForm,
  edited: ParsedForm
): Promise<void> {
  if (!original.formId) {
    throw new Error('Only Google Forms connected via Google Drive can be saved back to Drive.');
  }

  const safeId = encodeURIComponent(original.formId.trim());
  const requests: Record<string, unknown>[] = [];

  // 1. Update Form title / description if changed
  if (original.title !== edited.title || original.description !== edited.description) {
    requests.push({
      updateFormInfo: {
        info: {
          title: edited.title.trim() || 'Student Registration Form',
          description: edited.description.trim(),
        },
        updateMask: 'title,description',
      },
    });
  }

  const originalById = new Map<string, FormField>();
  for (const f of original.fields) {
    if (f.id !== 'emailAddress') originalById.set(f.id, f);
  }
  const editedIds = new Set(edited.fields.map((f) => f.id));

  const stripLocalPathwayMeta = (f: FormField) => ({
    ...f,
    nodePosition: undefined,
    defaultNextFieldId: undefined,
    inPathwayTree: undefined,
    options: f.options?.map((o) => ({ ...o, goToFieldId: undefined })),
  });

  // 2. Update existing modified items
  for (const field of edited.fields) {
    if (field.id === 'emailAddress' || field.apiItemIndex === undefined) continue;
    const prev = originalById.get(field.id);
    if (!prev) continue;

    const changed =
      JSON.stringify(stripLocalPathwayMeta(prev)) !==
      JSON.stringify(stripLocalPathwayMeta(field));
    if (!changed) continue;

    if (field.type === 'section_text') {
      requests.push({
        updateItem: {
          item: {
            itemId: field.id,
            title: field.title,
            description: field.description || '',
            textItem: {},
          },
          location: { index: field.apiItemIndex },
          updateMask: 'title,description',
        },
      });
      continue;
    }

    if (field.type === 'short_text' || field.type === 'paragraph') {
      requests.push({
        updateItem: {
          item: {
            itemId: field.id,
            title: field.title,
            description: field.description || '',
            questionItem: {
              question: {
                required: field.required,
                textQuestion: { paragraph: field.type === 'paragraph' },
              },
            },
          },
          location: { index: field.apiItemIndex },
          updateMask: 'title,description,questionItem.question.required,questionItem.question.textQuestion.paragraph',
        },
      });
    } else if (
      field.type === 'multiple_choice' ||
      field.type === 'checkboxes' ||
      field.type === 'dropdown'
    ) {
      const choiceType =
        field.type === 'checkboxes'
          ? 'CHECKBOX'
          : field.type === 'dropdown'
            ? 'DROP_DOWN'
            : 'RADIO';
      const options = (field.options ?? [])
        .filter((o) => o.isOther || o.label.trim().length > 0)
        .map((o) => {
          if (o.isOther) return { isOther: true };
          const base: Record<string, unknown> = { value: o.label.trim() };
          if (choiceType !== 'CHECKBOX') {
            if (o.goToSectionId === -2 || o.goToFieldId === '__SUBMIT__') {
              base.goToAction = 'SUBMIT_FORM';
            } else if (o.goToSectionKey) {
              base.goToSectionId = o.goToSectionKey;
            }
          }
          return base;
        });
      requests.push({
        updateItem: {
          item: {
            itemId: field.id,
            title: field.title,
            description: field.description || '',
            questionItem: {
              question: {
                required: field.required,
                choiceQuestion: {
                  type: choiceType,
                  options: options.length > 0 ? options : [{ value: 'Option 1' }],
                },
              },
            },
          },
          location: { index: field.apiItemIndex },
          updateMask: 'title,description,questionItem.question.required,questionItem.question.choiceQuestion',
        },
      });
    } else if (field.type === 'linear_scale') {
      requests.push({
        updateItem: {
          item: {
            itemId: field.id,
            title: field.title,
            description: field.description || '',
            questionItem: {
              question: {
                required: field.required,
                scaleQuestion: {
                  low: field.scaleMin ?? 1,
                  high: field.scaleMax ?? 5,
                  lowLabel: field.scaleMinLabel ?? '',
                  highLabel: field.scaleMaxLabel ?? '',
                },
              },
            },
          },
          location: { index: field.apiItemIndex },
          updateMask: 'title,description,questionItem.question.required,questionItem.question.scaleQuestion',
        },
      });
    } else {
      requests.push({
        updateItem: {
          item: {
            itemId: field.id,
            title: field.title,
            description: field.description || '',
            questionItem: {
              question: {
                required: field.required,
              },
            },
          },
          location: { index: field.apiItemIndex },
          updateMask: 'title,description,questionItem.question.required',
        },
      });
    }
  }

  // 3. Delete removed items (descending apiItemIndex order so earlier indices stay valid)
  const deletedIndices = original.fields
    .filter((f) => f.apiItemIndex !== undefined && !editedIds.has(f.id))
    .map((f) => f.apiItemIndex as number)
    .sort((a, b) => b - a);

  for (const idx of deletedIndices) {
    requests.push({
      deleteItem: {
        location: { index: idx },
      },
    });
  }

  // 4. Create newly added items
  const remainingExistingCount = original.fields.filter(
    (f) => f.apiItemIndex !== undefined && editedIds.has(f.id)
  ).length + original.sections.filter((s) => s.apiItemIndex !== undefined).length;

  let insertCursor = remainingExistingCount;
  for (const field of edited.fields) {
    if (field.id === 'emailAddress' || field.apiItemIndex !== undefined) continue;
    const questionPayload = buildQuestionPayload(field);
    if (!questionPayload) continue;
    requests.push({
      createItem: {
        item: {
          title: field.title.trim() || 'New Question',
          description: field.description?.trim() || '',
          questionItem: {
            question: questionPayload,
          },
        },
        location: { index: insertCursor },
      },
    });
    insertCursor += 1;
  }

  if (requests.length === 0) return;

  await googleFetch(`https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });
}

export async function moveGoogleFormItem(
  token: string,
  formId: string,
  fromApiIndex: number,
  toApiIndex: number
): Promise<void> {
  const safeId = encodeURIComponent(formId.trim());
  await googleFetch(`https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`, token, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          moveItem: {
            originalLocation: { index: fromApiIndex },
            newLocation: { index: toApiIndex },
          },
        },
      ],
    }),
  });
}

export async function createGoogleFormCopy(
  token: string,
  customizedForm: ParsedForm,
  copyTitle?: string
): Promise<string> {
  const title = (copyTitle || `${customizedForm.title} (Custom Copy)`).trim();
  const created = await googleFetch<{ formId: string }>(
    'https://forms.googleapis.com/v1/forms',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        info: {
          title,
          documentTitle: title,
        },
      }),
    }
  );

  const safeId = encodeURIComponent(created.formId);
  const requests: Record<string, unknown>[] = [];

  if (customizedForm.description?.trim()) {
    requests.push({
      updateFormInfo: {
        info: {
          description: customizedForm.description.trim(),
        },
        updateMask: 'description',
      },
    });
  }

  let insertIndex = 0;
  let lastSectionIdx = 0;

  for (const field of customizedForm.fields) {
    if (field.id === 'emailAddress' || field.inPathwayTree === false) continue;

    // Emit pageBreakItem when crossing into a later section
    if (field.sectionIndex > lastSectionIdx) {
      const sec = customizedForm.sections.find((s) => s.index === field.sectionIndex);
      if (sec) {
        requests.push({
          createItem: {
            item: {
              title: sec.title || `Section ${sec.index + 1}`,
              description: sec.description || '',
              pageBreakItem: {},
            },
            location: { index: insertIndex },
          },
        });
        insertIndex += 1;
      }
      lastSectionIdx = field.sectionIndex;
    }

    if (field.type === 'section_text') {
      requests.push({
        createItem: {
          item: {
            title: field.title.trim() || 'Section Header',
            description: field.description?.trim() || '',
            textItem: {},
          },
          location: { index: insertIndex },
        },
      });
      insertIndex += 1;
      continue;
    }

    const questionPayload = buildQuestionPayload(field);
    if (!questionPayload) continue;

    requests.push({
      createItem: {
        item: {
          title: field.title.trim() || 'Question',
          description: field.description?.trim() || '',
          questionItem: {
            question: questionPayload,
          },
        },
        location: { index: insertIndex },
      },
    });
    insertIndex += 1;
  }

  if (requests.length > 0) {
    await googleFetch(`https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`, token, {
      method: 'POST',
      body: JSON.stringify({ requests }),
    });
  }

  return created.formId;
}


