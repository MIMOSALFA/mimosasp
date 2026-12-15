export type QuestionType =
  | 'short_text'
  | 'paragraph'
  | 'multiple_choice'
  | 'dropdown'
  | 'checkboxes'
  | 'linear_scale'
  | 'rating'
  | 'grid_radio'
  | 'grid_checkbox'
  | 'date'
  | 'time'
  | 'section_text'
  | 'page_break'
  | 'unsupported';

export interface FormOption {
  label: string;
  isOther?: boolean;
  goToSectionId?: number | null;
  goToSectionKey?: string | null;
  goToFieldId?: string | null; // '__SUBMIT__' or target FormField.id
}

export interface GridRow {
  entryId: string;
  questionId?: string;
  label: string;
  required: boolean;
}

export interface NodePosition {
  x: number;
  y: number;
}

export interface FormField {
  id: string;
  entryId: string;
  questionId?: string;
  apiItemIndex?: number;
  title: string;
  description?: string;
  type: QuestionType;
  required: boolean;
  options?: FormOption[];
  defaultNextFieldId?: string | null; // '__SUBMIT__' or target FormField.id
  nodePosition?: NodePosition;
  inPathwayTree?: boolean; // false when removed/unplaced into Question Bank
  scaleMin?: number;
  scaleMax?: number;
  scaleMinLabel?: string;
  scaleMaxLabel?: string;
  gridRows?: GridRow[];
  gridColumns?: string[];
  sectionIndex: number;
  placeholder?: string;
  unsupportedReason?: string;
}

export interface FormSection {
  id: number;
  sectionKey?: string;
  apiItemIndex?: number;
  index: number;
  title: string;
  description?: string;
  nextSectionId?: number | null;
}

export interface ParsedForm {
  formId?: string;
  title: string;
  description: string;
  sourceUrl?: string;
  responderUri?: string;
  linkedSheetId?: string;
  submitUrl?: string;
  fbzx?: string;
  collectsEmail?: boolean;
  isSample?: boolean;
  sections: FormSection[];
  fields: FormField[];
  pathwayStartFieldId?: string;
  warnings: string[];
}

export type AppThemeId = 'daylight' | 'editorial' | 'midnight' | 'botanical' | 'mimosa';
export type AppLayoutMode = 'conversational' | 'stepper' | 'compact';

export interface AppCustomization {
  layoutMode: AppLayoutMode;
  themeId: AppThemeId;
  accentColor: string;
  startButtonText: string;
  ctaText: string;
  thankYouTitle: string;
  thankYouMessage: string;
  showProgressBar: boolean;
  showQuestionNumbers: boolean;
  enableKeyboardShortcuts: boolean;
  liveSyncEnabled: boolean;
}

export interface ChoiceAnswer {
  selected: string[];
  otherText?: string;
}

export interface GridAnswer {
  rows: Record<string, string | string[]>;
}

export type AnswerValue = string | string[] | ChoiceAnswer | GridAnswer;

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface FormResponseRecord {
  responseId: string;
  submittedAt: string;
  respondentEmail?: string;
  answersByQuestionTitle: Record<string, string>;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
  columnCount?: number;
}

export interface SheetRosterRow {
  rowNumber: number; // 1-based row number in Google Sheets (header is row 1)
  values: string[];
}

export interface SheetRosterData {
  spreadsheetId: string;
  spreadsheetTitle: string;
  tabs: SheetTabInfo[];
  activeTab: string;
  headers: string[];
  rows: SheetRosterRow[];
}

export interface PortalFormLink {
  id: string; // Google Form ID or public URL
  label: string;
  kind: 'drive_form_id' | 'public_url';
}

export interface TimetableSurveyConfig {
  formId?: string;
  formUrl?: string;
  formLabel?: string;
  timeLimitEnabled: boolean;
  opensAt: string; // ISO/datetime-local string
  closesAt: string; // ISO/datetime-local string
  closedMessage: string;
}

export interface PortalStateConfig {
  driveConfigSheetId?: string;
  updateInfoForms: PortalFormLink[];
  activeUpdateFormId?: string;
  timetableSheetId?: string;
  survey: TimetableSurveyConfig;
}

export interface PublishedPortalSnapshot {
  organizationName: string;
  portalTitle: string;
  registrationForm?: ParsedForm | null;
  updateInfoForms: Array<{ link: PortalFormLink; form: ParsedForm }>;
  timetable?: SheetRosterData | null;
  surveyConfig: TimetableSurveyConfig;
  surveyForm?: ParsedForm | null;
  publishedAt: string;
}

