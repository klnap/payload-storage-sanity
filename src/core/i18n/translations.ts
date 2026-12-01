import { PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE } from './constants'

const strings = {
  sanityUsageDrawerTitle: 'Storage Usage',
  sanityUsageBillingPeriod: 'Billing period {{period}} (UTC)',
  sanityUsageUpdated: 'Updated {{time}}',
  sanityUsageNearLimit: 'Approaching quota.',
  sanityUsageNearHardLimit: 'Approaching the hard limit.',
  sanityUsageHardLimitReached: 'Hard limit reached. Further usage may be restricted.',
  sanityUsageNearIncludedQuota: 'Approaching the included quota. Additional usage is billed.',
  sanityUsageBillableOverage: 'Usage above the included quota is billed.',
  sanityUsageTitle: 'Sanity Usage',
  sanityUsageRefresh: 'Refresh',
  sanityUsageRetry: 'Retry',
  sanityUsageAssets: 'Asset Storage',
  sanityUsageBandwidth: 'Bandwidth',
  sanityUsageNoData: 'No data for this period',
  sanityUsageMetricUnavailable: 'Metric unavailable',
  sanityUsageLimit: 'Included limit reached',
  sanityUsageFetched: 'Retrieved {{time}}',
  sanityUsageManage: 'Manage in Sanity',
  sanityUsageUnauthorized: 'Sign in to Payload again to view usage.',
  sanityUsageForbidden: 'Your Payload account cannot view usage for this project.',
  sanityUsageSanityForbidden:
    'The configured Sanity token lacks access to project usage or has expired. Ask the project administrator to verify it.',
  sanityUsageConfiguration:
    'Check the Sanity project configuration and the existing server-side API token.',
  sanityUsageTimeout: 'The usage request timed out. Try again.',
  sanityUsageRateLimited: 'Payload is limiting usage requests. Wait a moment and try again.',
  sanityUsageSanityRateLimited: 'Sanity is limiting usage requests. Wait before trying again.',
  sanityUsageUnavailable: 'Sanity usage is currently unavailable. Try again later.',
  documentPreviewDownload: 'Download',
  documentPreviewOpen: 'Open in new tab',
  documentPreviewLoading: 'Loading document preview',
  documentPreviewTruncated: 'Showing part of this file. Download it to view the full contents.',
  documentPreviewEmpty: 'This file is empty.',
  documentPreviewUnsupportedPdf:
    'PDF preview is unavailable here. Open or download the file using the toolbar.',
  documentPreviewUnavailable:
    'Could not load the document preview. Use the toolbar to open or download the file.',
  imageProcessingPreparing: 'Preparing image…',
  videoProcessingPreparing: 'Preparing video…',
  videoProcessingProgress: 'Processing video ({{percent}}%)',
  videoCancelProcessing: 'Cancel processing',
  videoProcessingFailed:
    'Could not prepare the video. Try again, use a different browser or select another file.',
  videoProcessingColor:
    'This video uses HDR, wide-gamut colors or an unsupported HEVC color format. Export an SDR version and try again.',
  videoProcessingTracks:
    'The video contains tracks that cannot be preserved in the resulting MP4. Export a compatible file and try again.',
  videoProcessingNoSavings:
    'Re-encoding did not reduce the file size. Select a smaller source or ask an administrator to adjust the video policy.',
  videoProcessingCancelled: 'Video processing cancelled. Save to retry.',
  videoProcessingCodec:
    'This browser cannot decode the source or encode H.264 with these settings. Use another browser or export a compatible source file.',
  videoProcessingAudio:
    'The audio cannot be converted to AAC on this device. Export a file with compatible audio or try another browser.',
  videoProcessingSize: 'The result exceeds the {{size}} limit. Select a smaller or shorter video.',
  videoProcessingInput:
    'The source video could not be read or is outside the editing limits. Select a compatible source within the processing limits.',
  videoDownloadFailed:
    'Could not read the source video. Check your connection and video access, then try again.',
  videoPosterSkipped:
    'The browser could not capture a poster. You can still upload the original video.',
  uploadNetworkUnavailable:
    'The upload connection failed. Check your connection or upload service and try again.',
  uploadRequestTimeout:
    'The upload or save took too long. Check your connection and try again, or use a smaller file.',
  uploadRequestAborted: 'Upload cancelled.',
  uploadRedirectMismatch:
    'The upload service redirected the request. Check the configured upload URL.',
  uploadBusy: 'Uploading…',
  uploadProgress: 'Upload ({{percent}}%)',
  uploadSaving: 'Saving…',
  uploadReplaceFile: 'Replace file',
  cropAspectRatio: 'Aspect ratio preset',
  cropAspectLock: 'Lock proportions',
  editorDiscardHeading: 'Discard editor changes?',
  editorDiscardBody: 'Closing the editor will discard changes you haven’t applied.',
  editorKeepEditing: 'Keep editing',
  editorDiscardChanges: 'Discard changes',
  uploadCopyUrl: 'Copy URL',
  uploadCopyUrlFailed: 'Could not copy the asset URL.',
  galleryMediaType: 'Media type',
  galleryTypeAll: 'All',
  galleryTypeImages: 'Images',
  galleryTypeVideos: 'Videos',
  galleryTypeAudio: 'Audio',
  galleryTypeFiles: 'Files',
  usageType: 'Type',
  usageModel: 'Model',
  usageStatus: 'Status',
  usageDocument: 'Document',
  usageId: 'ID',
  usageField: 'Field',
  usageSearch: 'Search by Type, Model, Status, Document, ID, or Field',
  usageTableScroll: 'Media references table. Scroll horizontally to view all columns.',
  usageSortByTypeAscending: 'Sort by Type Ascending',
  usageSortByTypeDescending: 'Sort by Type Descending',
  usageSortByModelAscending: 'Sort by Model Ascending',
  usageSortByModelDescending: 'Sort by Model Descending',
  usageSortByStatusAscending: 'Sort by Status Ascending',
  usageSortByStatusDescending: 'Sort by Status Descending',
  usageSortByDocumentAscending: 'Sort by Document Ascending',
  usageSortByDocumentDescending: 'Sort by Document Descending',
  usageSortByIdAscending: 'Sort by ID Ascending',
  usageSortByIdDescending: 'Sort by ID Descending',
  usageSortByFieldAscending: 'Sort by Field Ascending',
  usageSortByFieldDescending: 'Sort by Field Descending',
  usagePublished: 'Published',
  usageDraft: 'Draft',
  usageHistorical: 'Historical version',
  usageGlobal: 'Global',
  usageCollection: 'Collection',
  usageNotReferenced: 'This asset is not referenced by any documents yet.',
  mediaDeleteVerifyFailed: 'Could not verify whether this asset is still referenced.',
  mediaDeleteCompact: '{{mediaLabel}}: in use ({{count}} {{noun}})',
  mediaDeleteBlock: 'Cannot delete asset because it is currently referenced by {{count}} {{noun}}.',
  mediaDeleteBlockGeneric:
    'Cannot delete asset because it is currently referenced by other documents.',
  mediaUsageDocument: 'document',
  mediaUsageDocuments: 'documents',
  uploadKindImage: 'Image',
  uploadKindVideo: 'Video',
  uploadKindAudio: 'Audio',
  uploadKindFile: 'File',
  uploadMaxSizeExceeded: '{{kindLabel}} is {{actualSize}}; maximum allowed is {{limitSize}}.',
  uploadDuplicateCompact: '{{filename}}: already in library (ID {{existingId}})',
  uploadDuplicateBlock:
    'This file is already in your media library (ID {{existingId}}). Open the existing asset instead of uploading again.',
  uploadDuplicateHidden:
    'This file is already in your media library, but you cannot view it. Ask an administrator for access.',
  sanityNotConfiguredForUpload: 'Sanity storage is not configured for uploads.',
  sanityUploadFailed: 'Sanity asset upload failed.',
  fieldOriginalFilenameLabel: 'Original Filename',
  fieldOriginalFilenameDescription: 'Original name of the uploaded file.',
  fieldMediaNameLabel: 'Name',
  fieldMediaNameDescription: 'Internal name used for identification.',
  fieldSyncStatusLabel: 'Status',
  fieldSyncStatusDescription: 'Current status of the asset.',
  fieldSyncCheckedAtLabel: 'Checked At',
  fieldSyncCheckedAtDescription: 'Timestamp when the asset was last verified.',
  fieldSyncLastErrorLabel: 'Last Error',
  fieldSyncLastErrorDescription: 'Details of the latest synchronization issue if one occurred.',
  fieldAltTextLabel: 'Alt text',
  fieldAssetTitleLabel: 'Title',
  fieldAltLocaleLabel: 'Alt — {{locale}}',
  fieldLocalizedLocaleLabel: '{{field}} — {{locale}}',
  apiUnauthorized: 'Unauthorized',
  apiMissingMediaId: 'Missing media id',
  apiNotFound: 'Not found',
  apiForbidden: 'Forbidden',
  apiMediaUsageFailed: 'Failed to find media usage',
  apiReconcileFailed: 'Reconcile failed',
  apiReconcileCooldown: 'Reconcile ran recently. Try again later.',
  apiWebhookEmptyBody: 'Empty webhook body',
  apiWebhookInvalidPayload: 'Invalid webhook JSON payload',
  apiWebhookProcessingFailed: 'Webhook processing failed',
}

export const sanityStoragePluginTranslations = {
  en: {
    [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: strings,
  },
  pl: {
    [PAYLOAD_STORAGE_SANITY_I18N_NAMESPACE]: {
      ...strings,
      uploadNetworkUnavailable:
        'Połączenie zostało przerwane. Sprawdź sieć lub dostępność usługi przesyłania i spróbuj ponownie.',
      uploadRequestTimeout:
        'Przesyłanie lub zapis trwały zbyt długo. Spróbuj ponownie lub wybierz mniejszy plik.',
      uploadRequestAborted: 'Anulowano przesyłanie.',
      uploadRedirectMismatch:
        'Usługa przekierowała żądanie. Sprawdź skonfigurowany adres przesyłania.',
      sanityUsageDrawerTitle: 'Wykorzystanie zasobów',
      sanityUsageBillingPeriod: 'Okres rozliczeniowy {{period}} (UTC)',
      sanityUsageUpdated: 'Zaktualizowano {{time}}',
      sanityUsageNearLimit: 'Zbliżasz się do limitu.',
      sanityUsageNearHardLimit: 'Zbliżasz się do nieprzekraczalnego limitu.',
      sanityUsageHardLimitReached:
        'Osiągnięto nieprzekraczalny limit. Dalsze użycie może być ograniczone.',
      sanityUsageNearIncludedQuota:
        'Zbliżasz się do limitu w ramach planu. Dodatkowe użycie jest płatne.',
      sanityUsageBillableOverage: 'Użycie powyżej limitu w ramach planu jest płatne.',
      sanityUsageTitle: 'Użycie Sanity',
      sanityUsageRefresh: 'Odśwież',
      sanityUsageRetry: 'Spróbuj ponownie',
      sanityUsageAssets: 'Miejsce na assety',
      sanityUsageBandwidth: 'Transfer danych',
      sanityUsageNoData: 'Brak danych za ten okres',
      sanityUsageMetricUnavailable: 'Metryka niedostępna',
      sanityUsageLimit: 'Osiągnięto limit w ramach planu',
      sanityUsageFetched: 'Pobrano {{time}}',
      sanityUsageManage: 'Zarządzaj w Sanity',
      sanityUsageUnauthorized: 'Zaloguj się ponownie do Payload, aby zobaczyć statystyki.',
      sanityUsageForbidden: 'Twoje konto Payload nie ma dostępu do statystyk tego projektu.',
      sanityUsageSanityForbidden:
        'Skonfigurowany token Sanity nie ma dostępu do statystyk projektu lub wygasł. Poproś administratora projektu o sprawdzenie tokena.',
      sanityUsageConfiguration:
        'Sprawdź konfigurację projektu Sanity i dotychczasowy token API na serwerze.',
      sanityUsageTimeout: 'Przekroczono czas oczekiwania na statystyki. Spróbuj ponownie.',
      sanityUsageRateLimited: 'Payload ogranicza żądania statystyk. Odczekaj chwilę.',
      sanityUsageSanityRateLimited:
        'Sanity ogranicza żądania statystyk. Odczekaj przed ponowieniem.',
      sanityUsageUnavailable:
        'Statystyki Sanity są chwilowo niedostępne. Spróbuj ponownie później.',
      documentPreviewDownload: 'Pobierz',
      documentPreviewOpen: 'Otwórz w nowej karcie',
      documentPreviewLoading: 'Wczytywanie podglądu dokumentu',
      documentPreviewTruncated: 'Wyświetlono część pliku. Pobierz go, aby zobaczyć całą zawartość.',
      documentPreviewEmpty: 'Ten plik jest pusty.',
      documentPreviewUnsupportedPdf:
        'Podgląd PDF jest tutaj niedostępny. Otwórz lub pobierz plik z paska narzędzi.',
      documentPreviewUnavailable:
        'Nie udało się wczytać podglądu dokumentu. Otwórz lub pobierz plik z paska narzędzi.',
      imageProcessingPreparing: 'Przygotowywanie zdjęcia…',
      videoProcessingPreparing: 'Przygotowywanie filmu…',
      videoProcessingProgress: 'Przetwarzanie wideo ({{percent}}%)',
      videoCancelProcessing: 'Anuluj przetwarzanie',
      videoProcessingFailed:
        'Nie udało się przygotować filmu. Spróbuj ponownie, użyj innej przeglądarki lub wybierz inny plik.',
      videoProcessingColor:
        'Film używa HDR, szerokiej gamy kolorów lub nieobsługiwanego formatu kolorów HEVC. Wyeksportuj wersję SDR i spróbuj ponownie.',
      videoProcessingTracks:
        'Nie można zachować wszystkich ścieżek filmu w wynikowym MP4. Wyeksportuj zgodny plik i spróbuj ponownie.',
      videoProcessingNoSavings:
        'Ponowne kodowanie nie zmniejszyło pliku. Wybierz mniejszy plik lub poproś administratora o zmianę ustawień.',
      videoProcessingCancelled: 'Przetwarzanie wideo anulowano. Zapisz, aby ponowić.',
      videoProcessingCodec:
        'Ta przeglądarka nie może odczytać filmu lub zakodować H.264 z tymi ustawieniami. Użyj innej przeglądarki lub wyeksportuj zgodny plik.',
      videoProcessingAudio:
        'To urządzenie nie może przekonwertować dźwięku do AAC. Wyeksportuj plik ze zgodnym dźwiękiem lub użyj innej przeglądarki.',
      videoProcessingSize:
        'Plik wynikowy przekracza limit {{size}}. Wybierz mniejszy plik lub krótszy film.',
      videoProcessingInput:
        'Nie można odczytać pliku lub przekracza on limity edytora. Wybierz zgodny plik w granicach limitów przetwarzania.',
      videoDownloadFailed:
        'Nie udało się odczytać filmu. Sprawdź połączenie i dostęp do pliku, a następnie spróbuj ponownie.',
      videoPosterSkipped:
        'Przeglądarka nie mogła pobrać klatki na plakat. Wciąż możesz zapisać oryginalny film.',
    },
  },
}
