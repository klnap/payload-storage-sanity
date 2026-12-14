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
  imageProcessingError: '{{reason}}',
  videoCancelProcessing: 'Cancel processing',
  nativeProcessingBusy: 'The server is processing other media. Try again shortly.',
  nativeProcessingFailed:
    'The server could not prepare this media. Try again or contact your administrator.',
  videoProcessingFailed:
    'Could not prepare the video. Try again, use a different browser or select another file.',
  videoProcessingColor:
    'This video uses HDR, wide-gamut colors or an unsupported HEVC color format. Export an SDR version and try again.',
  videoCropTimecodeOmitted: 'The cropped video does not include the original timecode metadata.',
  videoProcessingTracks:
    'The video contains tracks that cannot be preserved in the resulting MP4. Export a compatible file and try again.',
  videoProcessingNoSavings:
    'Re-encoding did not reduce the file size. Select a smaller source or ask an administrator to adjust the video policy.',
  videoProcessingCodec:
    'This browser cannot decode the source or encode H.264 with these settings. Use another browser or export a compatible source file.',
  videoProcessingAudio:
    'The audio cannot be converted to AAC on this device. Export a file with compatible audio or try another browser.',
  videoProcessingSize: 'The result exceeds the {{size}} limit. Select a smaller or shorter video.',
  videoProcessingAnalysisLimit:
    'This video exceeds the browser analysis limit. Try a shorter clip.',
  videoOutputMimeRejected: 'This collection does not accept the MP4 required for this edit.',
  videoSourceUnsupported: 'This editor cannot process this video format.',
  videoSourceMalformed:
    'The video structure could not be read. Check that the source file is intact.',
  videoTrackInventoryUnavailable:
    'This editor cannot verify that all tracks would be preserved in the resulting MP4.',
  videoProcessingDecoder: 'This browser cannot decode a track required for the requested edit.',
  videoProcessingEncoder:
    'This browser cannot encode the requested video output. Try another browser or a smaller crop.',
  videoSourceRangeFailed:
    'The video server did not provide the byte range needed for editing. Check video access or try the local file.',
  videoProcessingInput:
    'The source video could not be read or is outside the editing limits. Select a compatible source within the processing limits.',
  videoDownloadFailed:
    'Could not read the source video. Check your connection and video access, then try again.',
  processingProgress: 'Processing ({{percent}}%)',
  processing: 'Processing…',
  imageSourceUnavailable:
    'Could not read the source image. Check image access and try again. The original file is unchanged.',
  imageSourceMalformed: 'The image file is damaged or has an invalid structure.',
  videoPosterSkipped:
    'The browser could not capture a poster. You can still upload the original video.',
  uploadNetworkUnavailable:
    'The upload connection failed. Check your connection or upload service and try again.',
  uploadRequestTimeout:
    'The upload or save took too long. Check your connection and try again, or use a smaller file.',
  uploadRequestAborted: 'Upload cancelled.',
  uploadRedirectMismatch:
    'The upload service redirected the request. Check the configured upload URL.',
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
  uploadRevertReplacement: 'Revert replacement',
  uploadEditVideoPoster: 'Choose video poster frame',
  uploadAssetPreview: 'Asset preview',
  uploadPosterPending: 'Poster frame selected. Save to apply it.',
  uploadImageProcessing: 'Processing cropped image…',
  uploadInvalidCropUnchanged: 'The selected crop is invalid. The original file is unchanged.',
  uploadOriginalImageMissing:
    'The original image details are missing. Reload the media and try again.',
  uploadImageChanged: 'The image source changed during processing. Select the crop again.',
  uploadImageProcessingFailed: 'Image processing failed. The original file is unchanged.',
  uploadPosterUnavailable: 'Saving posters is unavailable for this collection.',
  uploadPosterSourceChanged: 'The video changed. Select its poster again.',
  uploadVideoCropSourceChanged: 'The video changed. Select its crop again.',
  uploadVideoCropBusy: 'The video crop is already processing.',
  uploadPosterSourceUnavailable: 'The video source is unavailable.',
  uploadInvalidCrop: 'The selected crop is invalid.',
  uploadEditImage: 'Edit image',
  uploadImageUnavailable: 'Image preview unavailable.',
  uploadImageLoading: 'Loading image',
  uploadVideoCannotPlay: 'Could not play this video.',
  uploadVideoSourceUnavailable: 'Video source unavailable.',
  uploadAudioSourceUnavailable: 'Audio source unavailable.',
  uploadAudioLoading: 'Loading audio',
  uploadRetry: 'Retry',
  uploadMetadataSize: 'Size',
  uploadMetadataDimensions: 'Dimensions',
  uploadMetadataRatio: 'Aspect ratio',
  uploadMetadataDuration: 'Duration',
  uploadMetadataLoading: 'Loading media details',
  uploadVideoLoadTimeout: 'The video did not load in time. Try again.',
  uploadVideoSeekTimeout: 'Seeking timed out.',
  uploadVideoCannotSeek: 'This video could not seek to that frame.',
  uploadVideoDecodeTimeout: 'Frame decoding timed out.',
  uploadVideoFrameMismatch: 'The decoded frame did not match the selected time.',
  uploadVideoDecodeFailed: 'Could not decode this frame.',
  uploadRetryPosterPreview: 'Retry poster preview',
  uploadVideoLoading: 'Loading video preview',
  uploadVideoDecodeError: 'The browser could not decode the video.',
  uploadVideoLoadError: 'The video could not be loaded from its source.',
  uploadPosterFrame: 'Poster Frame',
  uploadPosterSelectedFrame: 'Selected poster frame',
  uploadPosterLoading: 'Loading poster preview',
  uploadPosterTimeline: 'Poster frame timeline',
  uploadPosterTimeEntry: 'Poster frame time',
  gallerySaveLayoutFailed: 'Could not save the media layout preference.',
  galleryLoading: 'Loading media',
  galleryResults: 'Media results',
  galleryPreviewUnavailable: 'Preview unavailable',
  galleryPosterUnavailable: 'Video poster unavailable',
  galleryLayout: 'Media layout',
  galleryJustified: 'Justified',
  galleryGrid: 'Grid',
  galleryList: 'List',
  galleryEditAsset: 'Edit {{name}}',
  galleryChooseAsset: 'Choose {{name}}',
  galleryLockedAsset: '{{name}} is locked',
  gallerySelectAsset: 'Select {{name}}',
  galleryUntitledImage: 'Untitled image',
  galleryUntitledVideo: 'Untitled video',
  galleryUntitledAudio: 'Untitled audio',
  galleryUntitledFile: 'Untitled file',
  videoCropWorkerFailed: 'Video processing failed. The original is unchanged.',
  externalUploadFailed: 'Something went wrong while uploading. Please try again.',
  imageCropUnsupportedFormat:
    'The image format could not be safely identified for physical cropping.',
  imageCropInvalidDimensions: 'The source image has invalid pixel dimensions.',
  imageCropBounds: 'The selected crop must be a non-empty rectangle inside the source image.',
  imageCropPixelLimit: 'This image is too large to crop safely in this browser.',
  imageCropMissingDimensions: 'Source dimensions are required to remap a pixel crop.',
  imageCropEncodingFailed: 'Image encoding failed.',
  imageCropFileLimit:
    'This image is too large for browser cropping. The original file is unchanged.',
  imageCropMimeMismatch:
    'The image content does not match its declared MIME type. The original is unchanged.',
  imageCropUnsupportedBrowser:
    'This browser does not support image cropping. The original file is unchanged.',
  imageCropPreparationFailed: 'This browser could not prepare the cropped image.',
  imageCropNonFinite: 'Image crop {{field}} must be a finite number.',
  imageCropUnsupportedUnit: 'Image crop unit "{{unit}}" is not supported.',
  imageCropUnsupportedMime:
    'Physical cropping does not support {{mimeType}}. The original file is unchanged.',
  imageCropUnsupportedEncoder:
    'This browser cannot encode {{mimeType}} without changing its format.',
  videoCropInvalidDimensions: 'Video crop dimensions must be finite positive pixel values.',
  videoCropSourcePixelLimit:
    'Video cropping supports source frames up to approximately 4K resolution.',
  videoCropBounds: 'The selected video crop must be a non-empty rectangle inside the video frame.',
  videoCropOutputPixelLimit: 'The selected video crop exceeds the browser processing pixel limit.',
  videoCropWorkerUnavailable: 'This browser does not support isolated video processing.',
  videoCropMissingResult: 'Video processing returned no result.',
  videoCropInvalidWorkerMessage:
    'Video processing returned data the browser could not deserialize.',
  videoCropInvalidOutputMetadata: 'Video processing returned invalid output metadata.',
  videoCropInvalidRegion: 'The selected video crop is invalid.',
  videoCropStartFailed: 'Could not start video processing.',
  videoCropMissingSource: 'A video source is required.',
  videoCropSourceFileLimit: 'Video cropping is limited to source files of 1 GiB or less.',
  videoCropUnsupportedUrl: 'Only HTTPS video sources or the local video route can be processed.',
  videoCropMissingFile: 'A video file is required.',
  videoCropTrackCount:
    'Video cropping requires exactly one video track. The original is unchanged.',
  videoCropDurationLimit: 'Video cropping supports source videos up to 30 minutes long.',
  videoCropUnsupportedConversion:
    'This video cannot be safely converted to the supported MP4 format.',
  videoCropEmptyOutput: 'The video processor produced no output.',
  videoCropInvalidTracks: 'The MP4 result failed track validation. The original is unchanged.',
  videoCropOutputDimensions: 'The encoded video dimensions did not match the selected crop.',
  videoCropOutputDuration: 'The cropped video duration changed unexpectedly.',
  videoFrameUnavailable: 'No decoded video frame is available.',
  videoFrameDrawFailed: 'This browser cannot draw the selected frame.',
  videoFrameExportFailed: 'This browser could not export the selected frame.',
  videoFrameReadFailed: 'Could not read the video preview.',
  posterPreparationFailed: 'Could not prepare the poster.',
  posterFileLimit: 'The selected poster is too large.',
  externalUploadTicketUnavailable:
    'Could not request an upload ticket from Payload. Check that the Payload app is reachable, then try again.',
  externalUploadLocalUnavailable:
    'Could not connect to the local upload service. Start the local Worker or upload server and check its configured URL, then try again.',
  externalUploadServiceUnavailable:
    'Could not connect to the external upload service. Check the upload URL, service availability, and whether it allows requests from this Admin origin.',
  externalUploadTooLarge:
    'The file exceeds an upload size limit (HTTP 413). Choose a smaller file.',
  externalUploadTicketMismatch: 'Upload ticket response does not match the configured transport.',
  externalUploadReceiptMissing: 'External upload response has no signed receipt.',
  externalUploadTicketFailed: 'Upload ticket request failed ({{status}}).',
  externalUploadResponseFailed: 'External upload failed ({{status}}).',
  fieldAssetTab: 'Asset',
  fieldReferencesTab: 'References',
  galleryFormatPdf: 'PDF',
  galleryFormatDocument: 'Document',
  galleryFormatSheet: 'Spreadsheet',
  galleryFormatSlides: 'Presentation',
  galleryFormatText: 'Text',
  galleryFormatCode: 'Code',
  galleryFormatArchive: 'Archive',
  uploadProcessingCancelled: 'Processing cancelled.',
  posterSaveForbidden: 'Not authorized to save a poster.',
  posterSaveInvalidSelection: 'Invalid poster selection.',
  posterSaveUnsupportedImage: 'The selected poster is not a supported JPEG or is too large.',
  posterSaveWrongVideo: 'The selected poster belongs to a different video.',
  posterSaveStaleSelection: 'The selected poster no longer matches this video.',
  posterSaveTransactionRequired:
    'Saving a video poster requires a transaction-capable PostgreSQL adapter.',
  posterSaveVideoChanged: 'The video changed before its poster was saved.',
  posterSaveFailed: 'Could not save the selected poster. Retry Save to keep the selection.',
  imageCropOriginalChanged: 'The original image changed. Reload the media and select a new crop.',
  imageCropServerBounds: 'Provide a non-empty crop inside the source image, in percent or pixels.',
  imageCropServerInvalidTenant: 'Invalid Sanity tenant for server cropping.',
  imageCropServerUnsupportedImage:
    'Server cropping requires an existing Sanity JPEG, PNG or WebP image.',
  imageCropServerWrongDataset:
    'The current image does not belong to the configured Sanity dataset.',
  imageCropServerDownloadFailed:
    'Could not retrieve a valid cropped image from Sanity within the size and time limits.',
  imageCropServerOutputDimensions: 'Sanity returned an image with unexpected crop dimensions.',
  imageCropServerUploadMismatch: 'Sanity did not acknowledge the expected cropped image asset.',
  imageCropServerDocumentRequired: 'Server cropping requires an update by document ID.',
  imageCropServerTransactionRequired:
    'Server cropping requires a transaction-capable PostgreSQL adapter.',
  imageCropServerExistingImageRequired:
    'Server cropping requires an existing image, with crop enabled and no replacement upload.',
  imageCropServerSourceIdRequired:
    'Provide the source Sanity image asset ID in uploadEdits.sourceAssetId.',
  imageCropServerStaleSource: 'The Sanity image changed. Reload the media and select a new crop.',
  imageCropServerResizeUnsupported: 'Server cropping does not support a separate resize.',
  imageCropSharpRequired:
    'Payload API crop and resize requests require the host application to configure Sharp. Use the media editor to physically crop images in the browser.',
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
      externalUploadFailed: 'Coś poszło nie tak podczas przesyłania. Spróbuj ponownie.',
      uploadRedirectMismatch:
        'Usługa przekierowała żądanie. Sprawdź skonfigurowany adres przesyłania.',
      externalUploadTicketUnavailable:
        'Nie udało się pobrać biletu przesyłania z Payload. Sprawdź, czy aplikacja Payload jest dostępna, i spróbuj ponownie.',
      externalUploadLocalUnavailable:
        'Nie udało się połączyć z lokalną usługą przesyłania. Uruchom lokalnego Workera lub serwer przesyłania, sprawdź jego adres i spróbuj ponownie.',
      externalUploadServiceUnavailable:
        'Nie udało się połączyć z zewnętrzną usługą przesyłania. Sprawdź jej adres, dostępność oraz to, czy zezwala na żądania z adresu tego panelu Admin.',
      externalUploadTooLarge:
        'Plik przekracza limit rozmiaru przesyłania (HTTP 413). Wybierz mniejszy plik.',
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
      videoCancelProcessing: 'Anuluj przetwarzanie',
      nativeProcessingBusy: 'Serwer przetwarza inne pliki. Spróbuj ponownie za chwilę.',
      nativeProcessingFailed:
        'Serwer nie mógł przygotować pliku. Spróbuj ponownie lub skontaktuj się z administratorem.',
      videoProcessingFailed:
        'Nie udało się przygotować filmu. Spróbuj ponownie, użyj innej przeglądarki lub wybierz inny plik.',
      videoProcessingColor:
        'Film używa HDR, szerokiej gamy kolorów lub nieobsługiwanego formatu kolorów HEVC. Wyeksportuj wersję SDR i spróbuj ponownie.',
      videoCropTimecodeOmitted: 'Wykadrowany film nie zawiera oryginalnego kodu czasowego.',
      videoProcessingTracks:
        'Nie można zachować wszystkich ścieżek filmu w wynikowym MP4. Wyeksportuj zgodny plik i spróbuj ponownie.',
      videoProcessingNoSavings:
        'Ponowne kodowanie nie zmniejszyło pliku. Wybierz mniejszy plik lub poproś administratora o zmianę ustawień.',
      videoProcessingCodec:
        'Ta przeglądarka nie może odczytać filmu lub zakodować H.264 z tymi ustawieniami. Użyj innej przeglądarki lub wyeksportuj zgodny plik.',
      videoProcessingAudio:
        'To urządzenie nie może przekonwertować dźwięku do AAC. Wyeksportuj plik ze zgodnym dźwiękiem lub użyj innej przeglądarki.',
      videoProcessingSize:
        'Plik wynikowy przekracza limit {{size}}. Wybierz mniejszy plik lub krótszy film.',
      videoProcessingAnalysisLimit:
        'Film przekracza limit analizy w przeglądarce. Spróbuj użyć krótszego klipu.',
      videoOutputMimeRejected: 'Ta kolekcja nie przyjmuje plików MP4 wymaganych do tej edycji.',
      videoSourceUnsupported: 'Edytor nie obsługuje tego formatu wideo.',
      videoSourceMalformed: 'Nie można odczytać struktury filmu. Sprawdź, czy plik jest kompletny.',
      videoTrackInventoryUnavailable:
        'Edytor nie może potwierdzić, że wszystkie ścieżki zostaną zachowane w wynikowym MP4.',
      videoProcessingDecoder: 'Przeglądarka nie może zdekodować ścieżki potrzebnej do tej edycji.',
      videoProcessingEncoder:
        'Przeglądarka nie może zakodować wyniku. Spróbuj w innej przeglądarce lub wybierz mniejszy kadr.',
      videoSourceRangeFailed:
        'Serwer nie zwrócił fragmentu potrzebnego do edycji. Sprawdź dostęp do filmu lub użyj pliku lokalnego.',
      videoProcessingInput:
        'Nie można odczytać pliku lub przekracza on limity edytora. Wybierz zgodny plik w granicach limitów przetwarzania.',
      videoDownloadFailed:
        'Nie udało się odczytać filmu. Sprawdź połączenie i dostęp do pliku, a następnie spróbuj ponownie.',
      processingProgress: 'Przetwarzanie ({{percent}}%)',
      processing: 'Przetwarzanie…',
      imageSourceUnavailable:
        'Nie udało się odczytać obrazu źródłowego. Sprawdź dostęp do obrazu i spróbuj ponownie. Plik oryginalny pozostał bez zmian.',
      imageSourceMalformed: 'Plik obrazu jest uszkodzony lub ma nieprawidłową strukturę.',
      videoPosterSkipped:
        'Przeglądarka nie mogła pobrać klatki na plakat. Wciąż możesz zapisać oryginalny film.',
    },
  },
}
