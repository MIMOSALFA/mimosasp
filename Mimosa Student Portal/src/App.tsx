import React, { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CalendarDays,
  ClipboardList,
  Clock,
  Eye,
  FolderOpen,
  GitBranch,
  Home,
  LogOut,
  Maximize2,
  Minimize2,
  Monitor,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Table2,
  UserCog,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { DriveLibraryPanel } from './components/DriveLibraryPanel';
import { FormCustomizerPanel } from './components/FormCustomizerPanel';
import { GuestPortalView } from './components/GuestPortalView';
import { InteractiveAppRunner } from './components/InteractiveAppRunner';
import { PathwayTreeBuilder } from './components/PathwayTreeBuilder';
import { PortalHomePanel } from './components/PortalHomePanel';
import { AuthLoadingSpinner, SignedOutLanding } from './components/SignedOutLanding';
import { StudentRosterPanel } from './components/StudentRosterPanel';
import { TimetableSurveyPanel } from './components/TimetableSurveyPanel';
import { TimetableViewerPanel } from './components/TimetableViewerPanel';
import { UpdateInfoPanel } from './components/UpdateInfoPanel';
import {
  PORTAL_CONFIG_SPREADSHEET_NAME,
  createPortalConfigSpreadsheet,
  loadPortalDataFromDriveSheetAuth,
  parsePublicFormOrHtmlSmart,
  savePortalDataToDriveSheet,
  submitGoogleFormSmart,
} from './lib/drivePortalSync';
import { buildGoogleFormEntries, formatAnswerSummary, isQuestionField } from './lib/formSubmission';
import {
  applySavedPathwayMetadata,
  clearSavedPathwayMetadata,
  savePathwayMetadata,
} from './lib/pathwayStorage';
import {
  fetchServerPortalSnapshot,
  loadLocalPublishedSnapshot,
  loadPortalConfig,
  publishPortalSnapshotToServer,
  savePortalConfig,
} from './lib/portalStorage';
import { clearAccessToken, googleSignIn, initAuth, logout } from './lib/googleAuth';
import {
  appendSheetRow,
  buildRosterFormFromSheet,
  createGoogleFormCopy,
  createRegistrationSpreadsheet,
  createStudentRegistrationForm,
  fetchFormResponses,
  fetchGoogleFormById,
  fetchSheetRoster,
  listDriveRegistrationFiles,
  parseGoogleFormIdentifier,
  updateSheetCell,
  WorkspaceAuthError,
} from './lib/googleWorkspace';
import { ACCENT_SWATCHES, APP_THEMES } from './lib/themes';
import type {
  AnswerValue,
  AppCustomization,
  AppLayoutMode,
  AppThemeId,
  DriveFileItem,
  FormResponseRecord,
  NodePosition,
  ParsedForm,
  PortalFormLink,
  PortalStateConfig,
  PublishedPortalSnapshot,
  SheetRosterData,
  TimetableSurveyConfig,
} from './types/form';

type WorkspaceTab =
  | 'portal'
  | 'drive'
  | 'customize'
  | 'pathways'
  | 'kiosk'
  | 'roster'
  | 'update_info'
  | 'timetable'
  | 'survey';

interface PendingConfirmation {
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  action: () => Promise<void>;
  onCancelAction?: () => void;
}

export default function App() {
  // Auth state (strictly gated per workspace-integration)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [showAdminSignIn, setShowAdminSignIn] = useState(false);
  const [isGuestPreview, setIsGuestPreview] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Portal & navigation state
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('portal');
  const [portalConfig, setPortalConfig] = useState<PortalStateConfig>(() => loadPortalConfig());
  const [serverSnapshot, setServerSnapshot] = useState<PublishedPortalSnapshot | null>(() =>
    loadLocalPublishedSnapshot()
  );
  const [cachedUpdateForms, setCachedUpdateForms] = useState<Record<string, ParsedForm>>(() => {
    const local = loadLocalPublishedSnapshot();
    const map: Record<string, ParsedForm> = {};
    for (const item of local?.updateInfoForms ?? []) {
      map[item.link.id] = item.form;
    }
    return map;
  });
  const [cachedSurveyForm, setCachedSurveyForm] = useState<ParsedForm | null>(
    () => loadLocalPublishedSnapshot()?.surveyForm ?? null
  );

  // Drive library state
  const [driveSearch, setDriveSearch] = useState('');
  const [driveForms, setDriveForms] = useState<DriveFileItem[]>([]);
  const [driveSheets, setDriveSheets] = useState<DriveFileItem[]>([]);
  const [isLoadingDrive, setIsLoadingDrive] = useState(false);
  const [isLoadingFormInput, setIsLoadingFormInput] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  // Active registration form & roster state (originalForm tracks Drive truth; draftForm holds local customizations)
  const [activeDriveId, setActiveDriveId] = useState<string | null>(null);
  const [originalForm, setOriginalForm] = useState<ParsedForm | null>(null);
  const [draftForm, setDraftForm] = useState<ParsedForm | null>(null);
  const [submitNodePosition, setSubmitNodePosition] = useState<NodePosition | undefined>(undefined);
  const [roster, setRoster] = useState<SheetRosterData | null>(null);
  const [responses, setResponses] = useState<FormResponseRecord[]>([]);
  const [isLoadingForm, setIsLoadingForm] = useState(false);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [isLoadingResponses, setIsLoadingResponses] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Timetable Viewer state
  const [timetableData, setTimetableData] = useState<SheetRosterData | null>(null);
  const [isLoadingTimetable, setIsLoadingTimetable] = useState(false);
  const [timetableError, setTimetableError] = useState<string | null>(null);

  // Kiosk UI state
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [isKioskFullscreen, setIsKioskFullscreen] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [config, setConfig] = useState<AppCustomization>({
    layoutMode: 'conversational',
    themeId: 'daylight',
    accentColor: '#2563EB',
    startButtonText: 'Start Registration',
    ctaText: 'Complete Registration',
    thankYouTitle: 'Student registration saved',
    thankYouMessage:
      'Your registration details have been recorded directly to Google Drive. Next student may begin whenever ready.',
    showProgressBar: true,
    showQuestionNumbers: true,
    enableKeyboardShortcuts: true,
    liveSyncEnabled: true,
  });

  // Confirmation dialog state for every Drive/Forms/Sheets write
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [isExecutingConfirm, setIsExecutingConfirm] = useState(false);
  const [isSyncingDrivePortal, setIsSyncingDrivePortal] = useState(false);
  const [driveHydratedSheetId, setDriveHydratedSheetId] = useState<string | null>(null);

  const updatePortalConfig = useCallback((next: PortalStateConfig) => {
    setPortalConfig(next);
    savePortalConfig(next);
  }, []);

  const handleWorkspaceError = useCallback((err: unknown, fallback: string): string => {
    if (err instanceof WorkspaceAuthError) {
      clearAccessToken();
      setToken(null);
      setNeedsAuth(true);
      setAuthNotice('Your Google Drive session expired. Please sign in again to continue.');
      return err.message;
    }
    return err instanceof Error ? err.message : fallback;
  }, []);

  const loadTimetableSheet = useCallback(
    async (accessToken: string, spreadsheetId: string, preferredTab?: string) => {
      setIsLoadingTimetable(true);
      setTimetableError(null);
      try {
        const data = await fetchSheetRoster(accessToken, spreadsheetId, preferredTab);
        setTimetableData(data);
      } catch (err) {
        setTimetableError(handleWorkspaceError(err, 'Unable to load timetable spreadsheet.'));
      } finally {
        setIsLoadingTimetable(false);
      }
    },
    [handleWorkspaceError]
  );

  const loadDriveFiles = useCallback(
    async (accessToken: string, query = '') => {
      setIsLoadingDrive(true);
      setDriveError(null);
      try {
        const result = await listDriveRegistrationFiles(accessToken, query);
        setDriveForms(result.forms);
        setDriveSheets(result.sheets);

        if (!query.trim()) {
          const currentCfg = loadPortalConfig();
          const detectedConfigSheet =
            (currentCfg.driveConfigSheetId &&
              result.sheets.find((s) => s.id === currentCfg.driveConfigSheetId)) ||
            result.sheets.find((s) => s.name === PORTAL_CONFIG_SPREADSHEET_NAME);

          if (detectedConfigSheet && driveHydratedSheetId !== detectedConfigSheet.id) {
            setDriveHydratedSheetId(detectedConfigSheet.id);
            if (currentCfg.driveConfigSheetId !== detectedConfigSheet.id) {
              const updatedCfg = { ...currentCfg, driveConfigSheetId: detectedConfigSheet.id };
              updatePortalConfig(updatedCfg);
            }
            const loaded = await loadPortalDataFromDriveSheetAuth(
              accessToken,
              detectedConfigSheet.id
            );
            if (loaded.portalConfig) {
              const mergedCfg: PortalStateConfig = {
                ...loaded.portalConfig,
                driveConfigSheetId: detectedConfigSheet.id,
              };
              updatePortalConfig(mergedCfg);
              if (mergedCfg.timetableSheetId) {
                void loadTimetableSheet(accessToken, mergedCfg.timetableSheetId);
              }
            }
            if (loaded.snapshot) {
              setServerSnapshot(loaded.snapshot);
              if (loaded.snapshot.registrationForm) {
                setOriginalForm((prev) => prev ?? loaded.snapshot?.registrationForm ?? null);
                setDraftForm((prev) => prev ?? loaded.snapshot?.registrationForm ?? null);
              }
              if (loaded.snapshot.updateInfoForms.length > 0) {
                setCachedUpdateForms((prev) => {
                  const next = { ...prev };
                  for (const item of loaded.snapshot!.updateInfoForms) {
                    if (!next[item.link.id]) next[item.link.id] = item.form;
                  }
                  return next;
                });
              }
              if (loaded.snapshot.surveyForm) {
                setCachedSurveyForm((prev) => prev ?? loaded.snapshot?.surveyForm ?? null);
              }
            }
          }
        }
      } catch (err) {
        setDriveError(handleWorkspaceError(err, 'Unable to list files from Google Drive.'));
      } finally {
        setIsLoadingDrive(false);
      }
    },
    [handleWorkspaceError, driveHydratedSheetId, updatePortalConfig, loadTimetableSheet]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void loadDriveFiles(accessToken);
        const savedConfig = loadPortalConfig();
        if (savedConfig.timetableSheetId) {
          void loadTimetableSheet(accessToken, savedConfig.timetableSheetId);
        }
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [loadDriveFiles, loadTimetableSheet]);

  // Debounced Drive search when user types in Drive Library
  useEffect(() => {
    if (!token || needsAuth) return;
    const timer = setTimeout(() => {
      void loadDriveFiles(token, driveSearch);
    }, 320);
    return () => clearTimeout(timer);
  }, [driveSearch, token, needsAuth, loadDriveFiles]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      if (result) {
        setUser(result.user);
        setToken(result.accessToken);
        setNeedsAuth(false);
        await loadDriveFiles(result.accessToken);
        if (portalConfig.timetableSheetId) {
          void loadTimetableSheet(result.accessToken, portalConfig.timetableSheetId);
        }
      }
    } catch (err) {
      console.error('Google Sign-In failed:', err);
      setAuthNotice('Sign-in was cancelled or blocked. Please allow pop-ups and try again.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  useEffect(() => {
    void fetchServerPortalSnapshot().then((snap) => {
      if (snap) {
        setServerSnapshot(snap);
        if (snap.updateInfoForms.length > 0) {
          setCachedUpdateForms((prev) => {
            const next = { ...prev };
            for (const item of snap.updateInfoForms) {
              if (!next[item.link.id]) next[item.link.id] = item.form;
            }
            return next;
          });
        }
        if (snap.surveyForm) {
          setCachedSurveyForm((prev) => prev ?? snap.surveyForm ?? null);
        }
        if (snap.registrationForm) {
          setOriginalForm((prev) => prev ?? snap.registrationForm ?? null);
          setDraftForm((prev) => prev ?? snap.registrationForm ?? null);
        }
      }
    });
  }, []);

  // Automatically publish sanitized portal snapshot whenever Admin configures forms, timetable, or survey
  useEffect(() => {
    if (needsAuth) return;
    const resolvedUpdateForms = portalConfig.updateInfoForms
      .map((link) => {
        const form = cachedUpdateForms[link.id];
        return form ? { link, form } : null;
      })
      .filter((item): item is { link: PortalFormLink; form: ParsedForm } => Boolean(item));

    const snapshot: PublishedPortalSnapshot = {
      organizationName: 'Persatuan Pendidikan Mimosa',
      portalTitle: 'Mimosa Student Portal',
      registrationForm: draftForm ?? serverSnapshot?.registrationForm ?? null,
      updateInfoForms:
        resolvedUpdateForms.length > 0
          ? resolvedUpdateForms
          : serverSnapshot?.updateInfoForms ?? [],
      timetable: timetableData ?? serverSnapshot?.timetable ?? null,
      surveyConfig: portalConfig.survey,
      surveyForm:
        portalConfig.survey.formId || portalConfig.survey.formUrl
          ? cachedSurveyForm ?? serverSnapshot?.surveyForm ?? null
          : null,
      publishedAt: new Date().toISOString(),
    };

    const timer = setTimeout(() => {
      setServerSnapshot(snapshot);
      void publishPortalSnapshotToServer(snapshot, {
        token,
        driveConfigSheetId: portalConfig.driveConfigSheetId,
        portalConfig,
      });
    }, 550);

    return () => clearTimeout(timer);
  }, [
    needsAuth,
    token,
    draftForm,
    portalConfig,
    timetableData,
    cachedUpdateForms,
    cachedSurveyForm,
  ]);

  const handleLogout = async () => {
    await logout();
    setUser(null);
    setToken(null);
    setNeedsAuth(true);
    setShowAdminSignIn(false);
    setIsGuestPreview(false);
    setOriginalForm(null);
    setDraftForm(null);
    setRoster(null);
    setResponses([]);
    setTimetableData(null);
    setDriveForms([]);
    setDriveSheets([]);
  };

  const loadResponsesAndLinkedSheet = useCallback(
    async (accessToken: string, parsed: ParsedForm) => {
      if (parsed.formId) {
        setIsLoadingResponses(true);
        try {
          const list = await fetchFormResponses(accessToken, parsed.formId, parsed);
          setResponses(list);
        } catch (err) {
          setRosterError(handleWorkspaceError(err, 'Unable to load form responses.'));
        } finally {
          setIsLoadingResponses(false);
        }
      } else {
        setResponses([]);
      }

      if (parsed.linkedSheetId) {
        setIsLoadingRoster(true);
        try {
          const sheetData = await fetchSheetRoster(accessToken, parsed.linkedSheetId);
          setRoster(sheetData);
        } catch (err) {
          setRosterError(handleWorkspaceError(err, 'Unable to load linked Google Sheet roster.'));
        } finally {
          setIsLoadingRoster(false);
        }
      } else {
        setRoster(null);
      }
    },
    [handleWorkspaceError]
  );

  const setLoadedFormPair = (parsed: ParsedForm): boolean => {
    const {
      form: withPathways,
      submitNodePosition: savedSubmitPos,
      hasLocalCustomizations,
    } = applySavedPathwayMetadata(parsed);
    setOriginalForm(JSON.parse(JSON.stringify(parsed)));
    setDraftForm(JSON.parse(JSON.stringify(withPathways)));
    setSubmitNodePosition(savedSubmitPos);
    setPreviewKey((k) => k + 1);
    return hasLocalCustomizations;
  };

  const handleSelectDriveForm = async (
    file: DriveFileItem,
    destination: 'kiosk' | 'customize' = 'kiosk'
  ) => {
    if (!token) return;
    setIsLoadingForm(true);
    setDriveError(null);
    setRosterError(null);
    setStatusBanner(null);

    try {
      const parsed = await fetchGoogleFormById(token, file.id);
      setActiveDriveId(file.id);
      const restoredLocal = setLoadedFormPair(parsed);
      setActiveTab(destination);
      setStatusBanner(
        restoredLocal
          ? `Loaded "${parsed.title}" with your saved app edits & pathways (original Drive file untouched).`
          : `Loaded "${parsed.title}" from your Google Drive.`
      );
      await loadResponsesAndLinkedSheet(token, parsed);
    } catch (err) {
      setDriveError(handleWorkspaceError(err, 'Failed to load Google Form from Drive.'));
    } finally {
      setIsLoadingForm(false);
    }
  };

  const handleLoadByUrlOrId = async (rawInput: string) => {
    if (!token) return;
    setDriveError(null);
    setRosterError(null);
    setStatusBanner(null);

    const trimmed = rawInput.trim();
    if (trimmed.includes('FB_PUBLIC_LOAD_DATA_')) {
      setIsLoadingFormInput(true);
      try {
        const parsed = await parsePublicFormOrHtmlSmart(trimmed);
        setActiveDriveId(null);
        setLoadedFormPair(parsed);
        setRoster(null);
        setResponses([]);
        setActiveTab('customize');
        setStatusBanner(`Loaded "${parsed.title}" from pasted form HTML.`);
      } catch (err) {
        setDriveError(handleWorkspaceError(err, 'Could not parse pasted Google Form HTML.'));
      } finally {
        setIsLoadingFormInput(false);
      }
      return;
    }

    const parsedId = parseGoogleFormIdentifier(rawInput);
    if (parsedId.kind === 'invalid') {
      setDriveError(parsedId.message);
      return;
    }

    setIsLoadingFormInput(true);
    try {
      if (parsedId.kind === 'drive_form_id') {
        const parsed = await fetchGoogleFormById(token, parsedId.formId);
        setActiveDriveId(parsedId.formId);
        const restoredLocal = setLoadedFormPair(parsed);
        setActiveTab('customize');
        setStatusBanner(
          restoredLocal
            ? `Loaded "${parsed.title}" with saved app edits (original Drive file untouched).`
            : `Loaded "${parsed.title}" from Google Drive for customization.`
        );
        await loadResponsesAndLinkedSheet(token, parsed);
        return;
      }

      // Public /forms/d/e/... or forms.gle link
      const parsed = await parsePublicFormOrHtmlSmart(parsedId.url);
      setActiveDriveId(null);
      setLoadedFormPair(parsed);
      setRoster(null);
      setResponses([]);
      setActiveTab('customize');
      setStatusBanner(`Loaded "${parsed.title}" from public link.`);
    } catch (err) {
      setDriveError(handleWorkspaceError(err, 'Could not load that Google Form link.'));
    } finally {
      setIsLoadingFormInput(false);
    }
  };

  const handleSelectDriveSheet = async (file: DriveFileItem) => {
    if (!token) return;
    setIsLoadingRoster(true);
    setDriveError(null);
    setRosterError(null);
    setStatusBanner(null);

    try {
      const sheetData = await fetchSheetRoster(token, file.id);
      setActiveDriveId(file.id);
      setRoster(sheetData);
      setResponses([]);
      setLoadedFormPair(buildRosterFormFromSheet(sheetData));
      setActiveTab('roster');
      setStatusBanner(`Opened roster "${sheetData.spreadsheetTitle}" from Google Drive.`);
    } catch (err) {
      setDriveError(handleWorkspaceError(err, 'Failed to open Google Sheet from Drive.'));
    } finally {
      setIsLoadingRoster(false);
    }
  };

  const handleRefreshRoster = async () => {
    if (!token) return;
    setRosterError(null);
    if (originalForm?.formId) {
      await loadResponsesAndLinkedSheet(token, originalForm);
    } else if (roster) {
      setIsLoadingRoster(true);
      try {
        const refreshed = await fetchSheetRoster(token, roster.spreadsheetId, roster.activeTab);
        setRoster(refreshed);
      } catch (err) {
        setRosterError(handleWorkspaceError(err, 'Unable to refresh roster.'));
      } finally {
        setIsLoadingRoster(false);
      }
    }
  };

  const handleSwitchSheetTab = async (tabTitle: string) => {
    if (!token || !roster) return;
    setIsLoadingRoster(true);
    setRosterError(null);
    try {
      const nextRoster = await fetchSheetRoster(token, roster.spreadsheetId, tabTitle);
      setRoster(nextRoster);
    } catch (err) {
      setRosterError(handleWorkspaceError(err, 'Unable to load selected spreadsheet tab.'));
    } finally {
      setIsLoadingRoster(false);
    }
  };

  const requestConfirmation = (opts: Omit<PendingConfirmation, 'action'>, run: () => Promise<void>) => {
    setPendingConfirm({
      ...opts,
      action: run,
    });
  };

  const executeConfirmedAction = async () => {
    if (!pendingConfirm) return;
    setIsExecutingConfirm(true);
    try {
      await pendingConfirm.action();
      setPendingConfirm(null);
    } finally {
      setIsExecutingConfirm(false);
    }
  };

  // Non-destructive save: always creates a brand-new Google Form copy in Drive so the original file is never altered
  const handleRequestSaveCopyToDrive = (edited: ParsedForm) => {
    if (!token) return;
    const copyTitle = `${edited.title} (Custom Copy)`;
    requestConfirmation(
      {
        title: `Save New Copy "${copyTitle}" to Google Drive?`,
        description:
          'This creates a separate new Google Form file in your Google Drive containing your customized questions and sections. Your original Google Form file will NOT be modified.',
        confirmLabel: 'Create New Copy in Drive',
        details: [
          `New file name: ${copyTitle}`,
          `Original file: Unchanged`,
          `Questions & headers included: ${edited.fields.filter((f) => f.inPathwayTree !== false && f.id !== 'emailAddress').length}`,
        ],
      },
      async () => {
        try {
          const newFormId = await createGoogleFormCopy(token, edited, copyTitle);
          await loadDriveFiles(token, driveSearch);
          const refreshed = await fetchGoogleFormById(token, newFormId);
          setActiveDriveId(newFormId);
          setLoadedFormPair(refreshed);
          setStatusBanner(`Created new copy "${refreshed.title}" in Drive (original left untouched).`);
        } catch (err) {
          setDriveError(handleWorkspaceError(err, 'Failed to save new Google Form copy in Drive.'));
          setActiveTab('drive');
        }
      }
    );
  };

  const handleRevertToOriginal = () => {
    if (!originalForm) return;
    clearSavedPathwayMetadata(originalForm);
    setDraftForm(JSON.parse(JSON.stringify(originalForm)));
    setSubmitNodePosition(undefined);
    setPreviewKey((k) => k + 1);
    setStatusBanner(`Reverted "${originalForm.title}" back to its original Google Form state.`);
  };

  const handleRequestCreateForm = (title: string, description: string) => {
    if (!token) return;
    requestConfirmation(
      {
        title: 'Create Student Registration Form in Google Drive?',
        description: `This will create a new Google Form named "${title}" in your Google Drive with standard student intake questions (Name, Student ID, Email, Grade/Program, Session Track, Emergency Contact, and Notes).`,
        confirmLabel: 'Create Form in Drive',
        details: [`Form title: ${title}`],
      },
      async () => {
        try {
          const newFormId = await createStudentRegistrationForm(token, title, description);
          await loadDriveFiles(token, driveSearch);
          const parsed = await fetchGoogleFormById(token, newFormId);
          setActiveDriveId(newFormId);
          setLoadedFormPair(parsed);
          setRoster(null);
          setResponses([]);
          setActiveTab('customize');
          setStatusBanner(`Created "${parsed.title}" in Google Drive. Customize questions or launch Student Kiosk.`);
        } catch (err) {
          setDriveError(handleWorkspaceError(err, 'Failed to create Google Form.'));
        }
      }
    );
  };

  const handleRequestCreateSheet = (title: string) => {
    if (!token) return;
    const headers = [
      'Timestamp',
      'Student Name',
      'Student ID',
      'Email',
      'Program / Grade',
      'Session / Track',
      'Emergency Contact',
      'Check-In Status',
      'Notes',
    ];
    requestConfirmation(
      {
        title: 'Create Student Roster Sheet in Google Drive?',
        description: `This will create a new Google Sheet named "${title}" in your Google Drive ready for walk-in intake and student check-ins.`,
        confirmLabel: 'Create Sheet in Drive',
        details: [`Spreadsheet title: ${title}`, `Columns: ${headers.join(', ')}`],
      },
      async () => {
        try {
          const newSheetId = await createRegistrationSpreadsheet(token, title, headers);
          await loadDriveFiles(token, driveSearch);
          const sheetData = await fetchSheetRoster(token, newSheetId);
          setActiveDriveId(newSheetId);
          setRoster(sheetData);
          setResponses([]);
          setLoadedFormPair(buildRosterFormFromSheet(sheetData));
          setActiveTab('roster');
          setStatusBanner(`Created "${sheetData.spreadsheetTitle}" in your Google Drive.`);
        } catch (err) {
          setDriveError(handleWorkspaceError(err, 'Failed to create Google Sheet.'));
        }
      }
    );
  };

  const handleRequestCreateRosterForForm = () => {
    if (!draftForm) return;
    handleRequestCreateSheet(`${draftForm.title} — Student Roster`);
  };

  const handleRequestCheckInToggle = (
    rowNumber: number,
    colIndex: number,
    studentLabel: string,
    nextStatus: string
  ) => {
    if (!token || !roster) return;
    requestConfirmation(
      {
        title: `Update Check-In Status for ${studentLabel}?`,
        description: `Set Check-In Status in row ${rowNumber} of "${roster.spreadsheetTitle}" (${roster.activeTab}) to "${nextStatus}".`,
        confirmLabel: `Mark ${nextStatus}`,
        details: [
          `Spreadsheet: ${roster.spreadsheetTitle} (${roster.activeTab})`,
          `Student: ${studentLabel}`,
          `New status: ${nextStatus}`,
        ],
      },
      async () => {
        try {
          await updateSheetCell(
            token,
            roster.spreadsheetId,
            roster.activeTab,
            rowNumber,
            colIndex,
            nextStatus
          );
          const refreshed = await fetchSheetRoster(token, roster.spreadsheetId, roster.activeTab);
          setRoster(refreshed);
        } catch (err) {
          setRosterError(handleWorkspaceError(err, 'Failed to update check-in status in Google Sheets.'));
        }
      }
    );
  };

  const handleRequestAddCheckInColumn = () => {
    if (!token || !roster) return;
    const nextColIndex = roster.headers.length;
    requestConfirmation(
      {
        title: 'Add "Check-In Status" column to Google Sheet?',
        description: `This will add a "Check-In Status" header in the next available column of "${roster.spreadsheetTitle}" (${roster.activeTab}).`,
        confirmLabel: 'Add Column',
      },
      async () => {
        try {
          await updateSheetCell(
            token,
            roster.spreadsheetId,
            roster.activeTab,
            1,
            nextColIndex,
            'Check-In Status'
          );
          const refreshed = await fetchSheetRoster(token, roster.spreadsheetId, roster.activeTab);
          setRoster(refreshed);
        } catch (err) {
          setRosterError(handleWorkspaceError(err, 'Failed to add Check-In Status column.'));
        }
      }
    );
  };

  // Timetable Viewer handlers
  const handleSelectTimetableSheet = async (spreadsheetId: string) => {
    if (!token) return;
    updatePortalConfig({
      ...portalConfig,
      timetableSheetId: spreadsheetId,
    });
    await loadTimetableSheet(token, spreadsheetId);
  };

  const handleRequestCreateTimetableSheet = (title: string) => {
    if (!token) return;
    const headers = [
      'Day',
      'Start Time',
      'End Time',
      'Course / Session',
      'Cohort / Grade',
      'Room / Location',
      'Instructor',
      'Notes',
    ];
    requestConfirmation(
      {
        title: 'Create Timetable Sheet in Google Drive?',
        description: `Create a new Google Sheet named "${title}" formatted for the Mimosa Timetable Viewer.`,
        confirmLabel: 'Create Timetable Sheet',
        details: [`Spreadsheet title: ${title}`, `Columns: ${headers.join(', ')}`],
      },
      async () => {
        try {
          const newSheetId = await createRegistrationSpreadsheet(token, title, headers);
          await loadDriveFiles(token, driveSearch);
          updatePortalConfig({
            ...portalConfig,
            timetableSheetId: newSheetId,
          });
          await loadTimetableSheet(token, newSheetId);
          setStatusBanner(`Created Timetable Sheet "${title}" in Google Drive.`);
        } catch (err) {
          setTimetableError(handleWorkspaceError(err, 'Failed to create Timetable Sheet.'));
        }
      }
    );
  };

  const handleRequestAddTimetableRow = (rowValues: string[]) => {
    if (!token || !timetableData) return;
    requestConfirmation(
      {
        title: `Add Timetable Session to "${timetableData.spreadsheetTitle}"?`,
        description: `Append a new row to "${timetableData.activeTab}" in Google Sheets.`,
        confirmLabel: 'Append Session Row',
        details: timetableData.headers
          .slice(0, 5)
          .map((h, i) => `${h}: ${rowValues[i] || '—'}`),
      },
      async () => {
        try {
          await appendSheetRow(
            token,
            timetableData.spreadsheetId,
            timetableData.activeTab,
            rowValues
          );
          await loadTimetableSheet(token, timetableData.spreadsheetId, timetableData.activeTab);
        } catch (err) {
          setTimetableError(handleWorkspaceError(err, 'Failed to add session to Google Sheet.'));
        }
      }
    );
  };

  // Update Personal Info & Survey module handlers
  const handleAssignUpdateInfoForm = (entry: PortalFormLink) => {
    const exists = portalConfig.updateInfoForms.some((f) => f.id === entry.id);
    const nextList = exists
      ? portalConfig.updateInfoForms
      : [...portalConfig.updateInfoForms, entry];
    updatePortalConfig({
      ...portalConfig,
      updateInfoForms: nextList,
      activeUpdateFormId: entry.id,
    });
  };

  const handleSelectUpdateInfoForm = (id: string) => {
    updatePortalConfig({
      ...portalConfig,
      activeUpdateFormId: id,
    });
  };

  const handleRemoveUpdateInfoForm = (id: string) => {
    const nextList = portalConfig.updateInfoForms.filter((f) => f.id !== id);
    updatePortalConfig({
      ...portalConfig,
      updateInfoForms: nextList,
      activeUpdateFormId:
        portalConfig.activeUpdateFormId === id
          ? nextList[0]?.id
          : portalConfig.activeUpdateFormId,
    });
  };

  const handleUpdateSurveyConfig = (nextSurvey: TimetableSurveyConfig) => {
    updatePortalConfig({
      ...portalConfig,
      survey: nextSurvey,
    });
  };

  const handleOpenModuleFormInWorkspace = (
    form: ParsedForm,
    dest: 'customize' | 'pathways'
  ) => {
    setActiveDriveId(form.formId ?? null);
    setLoadedFormPair(form);
    setActiveTab(dest);
    setStatusBanner(`Opened "${form.title}" in workspace editor.`);
  };

  const handleSubmitRegistration = (
    answers: Record<string, AnswerValue>,
    submittedForm: ParsedForm
  ): Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'> => {
    if (!config.liveSyncEnabled) {
      return Promise.resolve('sandbox');
    }

    const questionFields = submittedForm.fields.filter(isQuestionField);
    const summaryLines = questionFields
      .slice(0, 5)
      .map((f) => `${f.title}: ${formatAnswerSummary(f, answers[f.id])}`);

    const canSubmitGoogleForm = Boolean(submittedForm.submitUrl);
    const targetSheet = roster;

    if (!canSubmitGoogleForm && !targetSheet) {
      return Promise.reject(
        new Error(
          'This Google Form is private (or has no linked Sheet). Open or create a Student Roster Sheet in Drive Library to save walk-in registrations directly.'
        )
      );
    }

    const destinationLabel = canSubmitGoogleForm
      ? `Google Form "${submittedForm.title}"`
      : `Google Sheet "${targetSheet!.spreadsheetTitle}" (${targetSheet!.activeTab})`;

    return new Promise((resolve, reject) => {
      setPendingConfirm({
        title: 'Save Submission to Google Drive?',
        description: `Confirm saving this submission directly to ${destinationLabel}.`,
        details: summaryLines,
        confirmLabel: 'Confirm & Save',
        onCancelAction: () => resolve('cancelled'),
        action: async () => {
          try {
            if (canSubmitGoogleForm && submittedForm.submitUrl) {
              const entries = buildGoogleFormEntries(submittedForm, answers);
              await submitGoogleFormSmart(submittedForm.submitUrl, entries, submittedForm.fbzx);
              if (token && submittedForm.formId) {
                void loadResponsesAndLinkedSheet(token, submittedForm);
              }
              resolve('form');
              return;
            }

            if (token && targetSheet) {
              const rowValues = targetSheet.headers.map((header) => {
                const low = header.trim().toLowerCase();
                if (low === 'timestamp') return new Date().toLocaleString();
                if (low === 'check-in status' || low === 'check in status' || low === 'status') {
                  return 'Checked In';
                }
                const matchedField = questionFields.find(
                  (f) =>
                    f.entryId === header ||
                    f.title.trim().toLowerCase() === low ||
                    f.title.trim().toLowerCase().includes(low) ||
                    low.includes(f.title.trim().toLowerCase())
                );
                return matchedField ? formatAnswerSummary(matchedField, answers[matchedField.id]) : '';
              });
              await appendSheetRow(
                token,
                targetSheet.spreadsheetId,
                targetSheet.activeTab,
                rowValues
              );
              const refreshed = await fetchSheetRoster(
                token,
                targetSheet.spreadsheetId,
                targetSheet.activeTab
              );
              setRoster(refreshed);
              resolve('sheet');
              return;
            }

            resolve('sandbox');
          } catch (err) {
            const msg = handleWorkspaceError(err, 'Failed to save submission.');
            reject(new Error(msg));
          }
        },
      });
    });
  };

  const handleGuestSubmit = async (
    answers: Record<string, AnswerValue>,
    submittedForm: ParsedForm
  ): Promise<'form' | 'sheet' | 'sandbox' | 'cancelled'> => {
    if (submittedForm.submitUrl) {
      const entries = buildGoogleFormEntries(submittedForm, answers);
      await submitGoogleFormSmart(submittedForm.submitUrl, entries, submittedForm.fbzx);
      return 'form';
    }

    if (!needsAuth && roster) {
      return handleSubmitRegistration(answers, submittedForm);
    }

    return 'sandbox';
  };

  const handleCancelConfirm = () => {
    pendingConfirm?.onCancelAction?.();
    setPendingConfirm(null);
  };

  const liveSnapshot: PublishedPortalSnapshot = {
    organizationName: 'Persatuan Pendidikan Mimosa',
    portalTitle: 'Mimosa Student Portal',
    registrationForm: draftForm ?? serverSnapshot?.registrationForm ?? null,
    updateInfoForms: (() => {
      const resolved = portalConfig.updateInfoForms
        .map((link) => {
          const form = cachedUpdateForms[link.id];
          return form ? { link, form } : null;
        })
        .filter((item): item is { link: PortalFormLink; form: ParsedForm } => Boolean(item));
      return resolved.length > 0 ? resolved : serverSnapshot?.updateInfoForms ?? [];
    })(),
    timetable: timetableData ?? serverSnapshot?.timetable ?? null,
    surveyConfig: portalConfig.survey,
    surveyForm:
      portalConfig.survey.formId || portalConfig.survey.formUrl
        ? cachedSurveyForm ?? serverSnapshot?.surveyForm ?? null
        : serverSnapshot?.surveyForm ?? null,
    publishedAt: serverSnapshot?.publishedAt ?? new Date().toISOString(),
  };

  const handleRequestCreateDrivePortalSheet = () => {
    if (!token) return;
    requestConfirmation(
      {
        title: 'Create Google Drive Portal Config Sheet?',
        description:
          'Creates "Mimosa Student Portal — Config (Do Not Delete)" in your Google Drive to store your published forms, pathways, timetable link, and survey schedule for free GitHub Pages hosting.',
        confirmLabel: 'Create in Google Drive',
        details: [
          `File name: ${PORTAL_CONFIG_SPREADSHEET_NAME}`,
          'Cost: $0 (stored inside your Google Drive)',
        ],
      },
      async () => {
        setIsSyncingDrivePortal(true);
        try {
          const newId = await createPortalConfigSpreadsheet(token);
          const nextCfg: PortalStateConfig = { ...portalConfig, driveConfigSheetId: newId };
          updatePortalConfig(nextCfg);
          await savePortalDataToDriveSheet(token, newId, liveSnapshot, nextCfg);
          await loadDriveFiles(token, driveSearch);
          setStatusBanner(
            'Created Drive Config Sheet & synced portal data! Share it as "Anyone with the link (Viewer)" for public Guest access.'
          );
        } catch (err) {
          setDriveError(handleWorkspaceError(err, 'Failed to create Drive Config Sheet.'));
        } finally {
          setIsSyncingDrivePortal(false);
        }
      }
    );
  };

  const handleSyncNowToDriveSheet = async () => {
    if (!token || !portalConfig.driveConfigSheetId) return;
    setIsSyncingDrivePortal(true);
    try {
      await savePortalDataToDriveSheet(
        token,
        portalConfig.driveConfigSheetId,
        liveSnapshot,
        portalConfig
      );
      setStatusBanner('All portal forms, pathways, timetable & survey settings synced to Google Drive.');
    } catch (err) {
      setDriveError(handleWorkspaceError(err, 'Failed to sync portal data to Google Drive.'));
    } finally {
      setIsSyncingDrivePortal(false);
    }
  };

  if (isCheckingAuth) {
    return <AuthLoadingSpinner />;
  }

  if (needsAuth) {
    if (showAdminSignIn) {
      return (
        <SignedOutLanding
          onSignIn={handleLogin}
          isSigningIn={isLoggingIn}
          notice={authNotice}
          onBackToGuest={() => setShowAdminSignIn(false)}
        />
      );
    }

    return (
      <GuestPortalView
        snapshot={liveSnapshot}
        baseConfig={config}
        isAdminPreview={false}
        onRequestAdminSignIn={() => setShowAdminSignIn(true)}
        onSubmitFormResponse={handleGuestSubmit}
      />
    );
  }

  if (isGuestPreview) {
    return (
      <>
        <GuestPortalView
          snapshot={liveSnapshot}
          baseConfig={config}
          isAdminPreview={true}
          onExitAdminPreview={() => setIsGuestPreview(false)}
          onSubmitFormResponse={handleGuestSubmit}
        />
        <ConfirmDialog
          isOpen={Boolean(pendingConfirm)}
          title={pendingConfirm?.title ?? ''}
          description={pendingConfirm?.description ?? ''}
          details={pendingConfirm?.details}
          confirmLabel={pendingConfirm?.confirmLabel}
          isProcessing={isExecutingConfirm}
          onConfirm={executeConfirmedAction}
          onCancel={handleCancelConfirm}
        />
      </>
    );
  }

  const handleThemeSelect = (themeId: AppThemeId) => {
    setConfig((prev) => ({
      ...prev,
      themeId,
      accentColor: APP_THEMES[themeId].defaultAccent,
    }));
  };

  const previewBackdrop = APP_THEMES[config.themeId].pageBg;
  const activeForm = draftForm;
  const isRegistrationTab =
    activeTab === 'drive' ||
    activeTab === 'customize' ||
    activeTab === 'pathways' ||
    activeTab === 'kiosk' ||
    activeTab === 'roster';

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900">
      {/* Top Bar Contract: Single-row, 3 zones */}
      {!isKioskFullscreen && (
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-6 py-3.5">
            <button
              type="button"
              onClick={() => setActiveTab('portal')}
              className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
            >
              Mimosa Student Portal
            </button>

            <nav className="flex items-center gap-5 sm:gap-7 text-sm font-medium overflow-x-auto">
              <button
                type="button"
                onClick={() => setActiveTab('portal')}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'portal'
                    ? 'text-slate-900 underline decoration-blue-600 decoration-2 underline-offset-8'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Home className="h-4 w-4" />
                Portal Home
              </button>
              <button
                type="button"
                onClick={() => setActiveTab(isRegistrationTab ? activeTab : 'drive')}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  isRegistrationTab
                    ? 'text-slate-900 underline decoration-blue-600 decoration-2 underline-offset-8'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardList className="h-4 w-4" />
                Registration
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('update_info')}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'update_info'
                    ? 'text-slate-900 underline decoration-blue-600 decoration-2 underline-offset-8'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCog className="h-4 w-4" />
                Update Info
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('timetable')}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'timetable'
                    ? 'text-slate-900 underline decoration-blue-600 decoration-2 underline-offset-8'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="h-4 w-4" />
                Timetable
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('survey')}
                className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === 'survey'
                    ? 'text-slate-900 underline decoration-blue-600 decoration-2 underline-offset-8'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="h-4 w-4" />
                Timetable Survey
              </button>
            </nav>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </div>
          </div>

          {/* Registration Workspace Sub-Nav */}
          {isRegistrationTab && (
            <div className="border-t border-slate-100 bg-slate-50/80">
              <div className="mx-auto flex max-w-[1440px] items-center gap-2 overflow-x-auto px-6 py-2 text-xs font-medium">
                <span className="mr-2 font-semibold text-slate-400 whitespace-nowrap shrink-0">
                  Student Registration:
                </span>
                {(
                  [
                    { id: 'drive', label: 'Drive Library', icon: FolderOpen },
                    { id: 'customize', label: 'Customize Form', icon: SlidersHorizontal },
                    { id: 'pathways', label: 'Pathway Tree', icon: GitBranch },
                    { id: 'kiosk', label: 'Student Kiosk', icon: ClipboardList },
                    { id: 'roster', label: 'Roster & Check-In', icon: Table2 },
                  ] as const
                ).map((sub) => {
                  const Icon = sub.icon;
                  const active = activeTab === sub.id;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => setActiveTab(sub.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 font-semibold border border-slate-200 shadow-xs'
                          : 'text-slate-600 hover:bg-white/70 hover:text-slate-900'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </header>
      )}

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        {/* Workspace Context Bar */}
        {!isKioskFullscreen && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-900">
                {user?.displayName || user?.email || 'Connected Google Account'}
              </span>
              {user?.email && user?.displayName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{user.email}</span>
                </>
              )}
              {activeForm && isRegistrationTab && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-blue-700">Active: {activeForm.title}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {activeForm.fields.filter(isQuestionField).length} questions
                  </span>
                </>
              )}
            </div>
            {statusBanner && <span className="font-medium text-emerald-700">{statusBanner}</span>}

            <button
              type="button"
              onClick={() => setIsGuestPreview(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5C4E8] bg-[#FAF2FC] px-3 py-1.5 text-xs font-semibold text-[#7A236A] hover:bg-[#F5E4FA] whitespace-nowrap shrink-0"
            >
              <Eye className="h-3.5 w-3.5" />
              Preview as Guest
            </button>
          </div>
        )}

        {isLoadingForm ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
            <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
            <p className="mt-3 text-sm font-medium text-slate-700">
              Loading form from Google Drive...
            </p>
          </div>
        ) : activeTab === 'portal' ? (
          <PortalHomePanel
            activeRegForm={activeForm}
            portalConfig={portalConfig}
            driveForms={driveForms}
            driveSheets={driveSheets}
            timetableData={timetableData}
            isSyncingDrivePortal={isSyncingDrivePortal}
            onCreateDriveConfigSheet={handleRequestCreateDrivePortalSheet}
            onSyncDriveConfigSheet={() => void handleSyncNowToDriveSheet()}
            onSelectDriveConfigSheet={(sheetId) => {
              const nextCfg = { ...portalConfig, driveConfigSheetId: sheetId };
              updatePortalConfig(nextCfg);
              if (token) {
                void savePortalDataToDriveSheet(token, sheetId, liveSnapshot, nextCfg);
              }
            }}
            onPreviewAsGuest={() => setIsGuestPreview(true)}
            onNavigate={(section) => {
              if (section === 'registration') {
                setActiveTab('drive');
              } else if (section === 'pathways') {
                setActiveTab('pathways');
              } else if (section === 'kiosk') {
                setActiveTab('kiosk');
              } else if (section === 'update_info') {
                setActiveTab('update_info');
              } else if (section === 'timetable') {
                setActiveTab('timetable');
              } else if (section === 'survey') {
                setActiveTab('survey');
              }
            }}
          />
        ) : activeTab === 'update_info' ? (
          <UpdateInfoPanel
            token={token!}
            driveForms={driveForms}
            assignedForms={portalConfig.updateInfoForms}
            activeAssignedId={portalConfig.activeUpdateFormId}
            config={config}
            onAssignForm={handleAssignUpdateInfoForm}
            onSelectAssignedForm={handleSelectUpdateInfoForm}
            onRemoveAssignedForm={handleRemoveUpdateInfoForm}
            onLoadedFormResolved={(entry, form) =>
              setCachedUpdateForms((prev) => ({ ...prev, [entry.id]: form }))
            }
            onSubmitFormResponse={handleSubmitRegistration}
            onOpenInWorkspace={handleOpenModuleFormInWorkspace}
          />
        ) : activeTab === 'timetable' ? (
          <TimetableViewerPanel
            driveSheets={driveSheets}
            timetable={timetableData}
            isLoading={isLoadingTimetable}
            error={timetableError}
            onSelectSheet={(sheetId) => void handleSelectTimetableSheet(sheetId)}
            onSwitchTab={(tabTitle) =>
              token &&
              timetableData &&
              void loadTimetableSheet(token, timetableData.spreadsheetId, tabTitle)
            }
            onRefresh={() =>
              token &&
              timetableData &&
              void loadTimetableSheet(token, timetableData.spreadsheetId, timetableData.activeTab)
            }
            onRequestCreateTimetableSheet={handleRequestCreateTimetableSheet}
            onRequestAddTimetableRow={handleRequestAddTimetableRow}
          />
        ) : activeTab === 'survey' ? (
          <TimetableSurveyPanel
            token={token!}
            driveForms={driveForms}
            surveyConfig={portalConfig.survey}
            appConfig={config}
            onUpdateSurveyConfig={handleUpdateSurveyConfig}
            onLoadedSurveyFormChange={setCachedSurveyForm}
            onSubmitSurvey={handleSubmitRegistration}
          />
        ) : activeTab === 'drive' ? (
          <DriveLibraryPanel
            forms={driveForms}
            sheets={driveSheets}
            isLoading={isLoadingDrive}
            isLoadingFormInput={isLoadingFormInput}
            error={driveError}
            activeDriveId={activeDriveId}
            searchQuery={driveSearch}
            onSearchChange={setDriveSearch}
            onRefresh={() => token && void loadDriveFiles(token, driveSearch)}
            onLoadByUrlOrId={handleLoadByUrlOrId}
            onSelectForm={handleSelectDriveForm}
            onSelectSheet={handleSelectDriveSheet}
            onRequestCreateForm={handleRequestCreateForm}
            onRequestCreateSheet={handleRequestCreateSheet}
          />
        ) : activeTab === 'customize' ? (
          <FormCustomizerPanel
            originalForm={originalForm}
            draftForm={draftForm}
            token={token}
            driveForms={driveForms}
            config={config}
            onDraftChange={(updated) => {
              setDraftForm(updated);
              savePathwayMetadata(updated, submitNodePosition);
              setPreviewKey((k) => k + 1);
            }}
            onConfigChange={setConfig}
            onRequestSaveCopyToDrive={handleRequestSaveCopyToDrive}
            onRequestRevertToOriginal={handleRevertToOriginal}
            onOpenDriveLibrary={() => setActiveTab('drive')}
            onOpenPathwayTree={() => setActiveTab('pathways')}
            onLaunchKiosk={() => setActiveTab('kiosk')}
          />
        ) : activeTab === 'pathways' ? (
          <PathwayTreeBuilder
            draftForm={draftForm}
            token={token}
            driveForms={driveForms}
            submitNodePosition={submitNodePosition}
            onUpdatePathways={(updated, nextSubmitPos) => {
              setDraftForm(updated);
              setSubmitNodePosition(nextSubmitPos);
              savePathwayMetadata(updated, nextSubmitPos);
              setPreviewKey((k) => k + 1);
            }}
            onOpenDriveLibrary={() => setActiveTab('drive')}
            onLaunchKiosk={() => setActiveTab('kiosk')}
          />
        ) : activeTab === 'kiosk' ? (
          !activeForm ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
              <h2 className="text-lg font-bold text-slate-900">No registration form loaded yet</h2>
              <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-600">
                Pick any Google Form or Spreadsheet from your Drive Library—or paste a Google Form link—to run it live right here.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('drive')}
                className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <FolderOpen className="h-4 w-4" />
                Open Drive Library
              </button>
            </div>
          ) : (
            <div
              className={
                isKioskFullscreen
                  ? 'fixed inset-0 z-40 overflow-y-auto p-4 sm:p-8'
                  : 'grid gap-6 lg:grid-cols-[330px_minmax(0,1fr)] items-start'
              }
              style={isKioskFullscreen ? { backgroundColor: previewBackdrop } : undefined}
            >
              {!isKioskFullscreen && (
                <aside className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-900">Kiosk Layout</p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('customize')}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      Edit Questions
                    </button>
                  </div>
                  <div className="grid gap-2">
                    {(
                      [
                        { id: 'conversational', title: 'Conversational Kiosk', desc: 'One prompt at a time for student tablets' },
                        { id: 'stepper', title: 'Section Stepper', desc: 'Step-by-step grouped sections' },
                        { id: 'compact', title: 'Desk Intake Form', desc: 'All fields on one screen for fast staff entry' },
                      ] as { id: AppLayoutMode; title: string; desc: string }[]
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setConfig((prev) => ({ ...prev, layoutMode: mode.id }))}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          config.layoutMode === mode.id
                            ? 'border-blue-600 bg-blue-50/50'
                            : 'border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <p className="text-xs font-semibold text-slate-900">{mode.title}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{mode.desc}</p>
                      </button>
                    ))}
                  </div>

                  <div className="border-t border-slate-200 pt-4">
                    <p className="text-xs font-semibold text-slate-900">Theme & Accent</p>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      {Object.values(APP_THEMES).map((theme) => (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => handleThemeSelect(theme.id)}
                          className={`flex items-center gap-2 rounded-xl border p-2 text-left text-xs font-medium ${
                            config.themeId === theme.id
                              ? 'border-blue-600 bg-blue-50/40 text-slate-900'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          <span
                            className="h-3.5 w-3.5 rounded-full border border-slate-300 shrink-0"
                            style={{ backgroundColor: theme.pageBg }}
                          />
                          <span className="truncate">{theme.name}</span>
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {ACCENT_SWATCHES.map((swatch) => (
                        <button
                          key={swatch.value}
                          type="button"
                          title={swatch.label}
                          onClick={() => setConfig((prev) => ({ ...prev, accentColor: swatch.value }))}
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

                  <div className="space-y-2.5 border-t border-slate-200 pt-4 text-xs">
                    <label className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-semibold text-slate-900">Save to Google Drive</span>
                        <p className="mt-0.5 text-slate-500">
                          {activeForm.submitUrl
                            ? 'Submits directly to your Google Form.'
                            : roster
                              ? `Appends directly to "${roster.spreadsheetTitle}".`
                              : 'Turn off to practice without saving.'}
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={config.liveSyncEnabled}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, liveSyncEnabled: e.target.checked }))
                        }
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-slate-700">Show progress bar</span>
                      <input
                        type="checkbox"
                        checked={config.showProgressBar}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, showProgressBar: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </label>
                    <label className="flex items-center justify-between gap-2">
                      <span className="text-slate-700">Show question numbers</span>
                      <input
                        type="checkbox"
                        checked={config.showQuestionNumbers}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, showQuestionNumbers: e.target.checked }))
                        }
                        className="h-4 w-4 rounded border-slate-300 text-blue-600"
                      />
                    </label>
                  </div>
                </aside>
              )}

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-900">{activeForm.title}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      {config.liveSyncEnabled
                        ? activeForm.submitUrl
                          ? 'Direct Google Form sync'
                          : roster
                            ? `Direct Sheet sync (${roster.activeTab})`
                            : 'Select a Roster Sheet to save walk-ins'
                        : 'Practice mode (unsaved)'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!isKioskFullscreen && (
                      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                        <button
                          type="button"
                          onClick={() => setViewport('desktop')}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                            viewport === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                          }`}
                        >
                          <Monitor className="h-3.5 w-3.5" />
                          Desktop
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewport('mobile')}
                          className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap shrink-0 ${
                            viewport === 'mobile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                          }`}
                        >
                          <Smartphone className="h-3.5 w-3.5" />
                          Mobile
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setPreviewKey((k) => k + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reset
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsKioskFullscreen((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      {isKioskFullscreen ? (
                        <>
                          <Minimize2 className="h-3.5 w-3.5" />
                          Exit Kiosk
                        </>
                      ) : (
                        <>
                          <Maximize2 className="h-3.5 w-3.5" />
                          Full-Screen Kiosk
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div
                  className="min-h-[580px] px-4 py-8 sm:px-8 sm:py-12"
                  style={{ backgroundColor: previewBackdrop }}
                >
                  <InteractiveAppRunner
                    key={previewKey}
                    form={activeForm}
                    config={config}
                    viewport={isKioskFullscreen ? 'desktop' : viewport}
                    onSubmitRegistration={handleSubmitRegistration}
                  />
                </div>
              </div>
            </div>
          )
        ) : (
          <StudentRosterPanel
            activeForm={activeForm}
            roster={roster}
            responses={responses}
            isLoadingRoster={isLoadingRoster}
            isLoadingResponses={isLoadingResponses}
            rosterError={rosterError}
            onRefresh={handleRefreshRoster}
            onSwitchTab={handleSwitchSheetTab}
            onRequestCheckInToggle={handleRequestCheckInToggle}
            onRequestAddCheckInColumn={handleRequestAddCheckInColumn}
            onRequestCreateRosterSheet={handleRequestCreateRosterForForm}
            onSwitchToIntake={() => setActiveTab('kiosk')}
          />
        )}
      </main>

      <ConfirmDialog
        isOpen={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        details={pendingConfirm?.details}
        confirmLabel={pendingConfirm?.confirmLabel}
        isProcessing={isExecutingConfirm}
        onConfirm={executeConfirmedAction}
        onCancel={handleCancelConfirm}
      />
    </div>
  );
}
