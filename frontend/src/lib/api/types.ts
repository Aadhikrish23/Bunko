// Mirrors backend DTOs (openapi.yaml is the binding contract — see
// CODING_STANDARDS.md §3: if these diverge, one of the two is wrong).

export type ReadingStatus = 'WANT_TO_READ' | 'READING' | 'FINISHED' | 'DID_NOT_FINISH';
export type EditionFormat = 'PHYSICAL' | 'EPUB' | 'PDF';
export type SessionStatus = 'ACTIVE' | 'PAUSED' | 'ENDED';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
}

export interface AuthResponseData {
  accessToken: string;
  user: AuthUser;
}

export interface Profile {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface EditionSummary {
  id: string;
  format: EditionFormat;
  publisher: string | null;
  copyId: string | null;
}

export interface SeriesSibling {
  workId: string;
  title: string;
  coverImageUrl: string | null;
  inLibrary: boolean;
}

/** A reader's own corrections to a book; null goes back to the original. */
export interface BookDetailsPatch {
  title?: string | null;
  authors?: string[] | null;
  description?: string | null;
  pageCount?: number | null;
  publisher?: string | null;
  firstPublishYear?: number | null;
  seriesName?: string | null;
  seriesPosition?: number | null;
  volumeSet?: boolean | null;
}

export interface Work {
  /** Set on the answer to "add" when the book was already held. */
  alreadyInLibrary?: boolean;
  /** Set on the answer to "add" when the book was new to Bunko's catalogue and was added to it. */
  catalogueAdded?: boolean;
  id: string;
  title: string;
  authors: string[];
  status: ReadingStatus;
  /** When it was marked Finished; null otherwise. */
  finishedAt: string | null;
  /** Finish dates from before the book was started again. */
  earlierFinishes?: string[];
  editions: EditionSummary[];
  journeyId: string | null;
  genres: string[];
  seriesName: string | null;
  seriesPosition?: number | null;
  /** seriesName is one work printed in volumes. */
  volumeSet?: boolean;
  shelfIds: string[];
  coverImageUrl: string | null;
  /** Uploaded or NVIDIA-generated spine art; null falls back to the shelf's placeholder spine. */
  spineImageUrl: string | null;
  /** The reader's own back cover photo; null draws one. */
  backImageUrl?: string | null;
  /** Which photos are this reader's own; the rest is shared art. */
  ownPhotos?: ('cover' | 'spine' | 'back')[];
  description: string | null;
  originalLanguage?: string | null;
  language?: string | null;
  partsCount?: number | null;
  chaptersCount?: number | null;
  /** What the catalogue states about the book; null when it doesn't say. */
  firstPublishYear?: number | null;
  pageCount?: number | null;
  publisher?: string | null;
  // Only populated on a single-work GET, empty on library-list rows.
  seriesWorks: SeriesSibling[];
  // When this book joined the library (shelf "date added" sort, T-111).
  addedAt: string;
  // The caller's own rating, if they've left one (shelf "rating" sort, T-111).
  rating: number | null;
}

export interface MetadataCandidate {
  seriesPosition?: number | null;
  externalSource: string;
  externalId: string;
  title: string;
  authors: string[];
  coverImageUrl: string | null;
  firstPublishYear: number | null;
  description?: string | null;
  seriesName?: string | null;
  originalLanguage?: string | null;
  language?: string | null;
  partsCount?: number | null;
  chaptersCount?: number | null;
  pageCount?: number | null;
  publisher?: string | null;
  genres?: string[];
  /** Found on the open web without an ISBN that confirms it. */
  unconfirmed?: boolean;
}

export interface Shelf {
  id: string;
  name: string;
}

export interface Copy {
  id: string;
  editionId: string;
  digitalFileId: string | null;
}

export interface ReadingSession {
  id: string;
  status: SessionStatus;
  startTime: string;
  endTime: string | null;
  durationSeconds: number | null;
  startPosition: string | null;
  endPosition: string | null;
  reflection: string | null;
}

export interface JournalEntry extends ReadingSession {
  book: { workId: string; title: string; coverImageUrl: string | null; format: EditionFormat };
  /** Where the session started and stopped, in words ("The Customs House", "p. 112"). */
  startLabel: string | null;
  endLabel: string | null;
  annotations: Annotation[];
  notes: Note[];
}

export interface ReaderManifest {
  fileUrl: string;
  format: 'EPUB' | 'PDF';
  startPosition: string | null;
  confidence: number | null;
  sessionId: string; // "offline:<uuid>" when opened from a download with no network
  workId: string;
  copyId: string;
  offline?: boolean;
}

export interface Chapter {
  structuralId: string;
  label: string;
  order: number;
  pageNumber: number | null;
  text: string;
}

export interface ChaptersResponse {
  format: 'EPUB' | 'PDF';
  hasTextLayer: boolean;
  /** A scanned book being read into text: the pages done so far already have their text. */
  ocr?: { status: 'running' | 'done' | 'failed'; pagesDone: number; totalPages: number };
  chapters: Chapter[];
}

export interface ResolvedPosition {
  structuralId: string | null;
  chapterLabel: string | null;
  confidence: number;
  requiresConfirmation: boolean;
}

// `label` null = the book has no value for that dimension (no genre, no
// author, unknown language). byFormat labels are EditionFormat codes.
export interface BreakdownEntry {
  label: string | null;
  count: number;
}

export interface ReadingPace {
  pagesPerHour: number | null;
  pagesPerSession: number | null;
  sampleSessions: number;
}

export interface Statistics {
  booksCompleted: number;
  totalMinutesRead: number;
  totalSessions: number;
  averageSessionMinutes: number | null;
  pagesRead: number;
  currentStreakDays: number;
  longestStreakDays: number;
  pace: ReadingPace;
  breakdowns: {
    byGenre: BreakdownEntry[];
    byAuthor: BreakdownEntry[];
    byLanguage: BreakdownEntry[];
    byFormat: BreakdownEntry[];
  };
}

export type TrendRange = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'all-time';

export interface TrendBucket {
  start: string; // YYYY-MM-DD, first local day of the bucket
  minutesRead: number;
  sessions: number;
  pagesRead: number;
}

export interface Trends {
  range: TrendRange;
  timeZone: string;
  buckets: TrendBucket[];
  totals: Omit<TrendBucket, 'start'>;
}

export interface DigitalFile {
  id: string;
  mimeType: string;
  sizeBytes: number;
  checksum: string;
}

export type AnnotationKind = 'HIGHLIGHT' | 'QUOTE';

export interface Annotation {
  id: string;
  copyId: string;
  sessionId: string | null;
  kind: AnnotationKind;
  position: string;
  text: string;
  color: string | null;
  note: string | null;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export type NoteScope = 'BOOK' | 'CHAPTER' | 'SECTION' | 'PAGE' | 'PASSAGE' | 'SESSION';

export interface Note {
  id: string;
  workId: string;
  copyId: string | null;
  sessionId: string | null;
  scope: NoteScope;
  position: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  /** A chapter note's chapter title, on listed notes. */
  positionLabel?: string | null;
}

export interface Review {
  id: string;
  workId: string;
  rating: number | null;
  body: string | null;
  isFavourite: boolean;
  rereadIntention: boolean;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export type SoundtrackProvider = 'SPOTIFY' | 'YOUTUBE' | 'APPLE_MUSIC' | 'SOUNDCLOUD';
export type SoundtrackTargetType = 'WORK' | 'SHELF' | 'GENRE' | 'MOOD' | 'SITUATION';

export interface SoundtrackMapping {
  id: string;
  soundtrackId: string;
  targetType: SoundtrackTargetType;
  targetKey: string; // workId/shelfId, or a normalised (lowercased) label
  label: string | null; // book title / shelf name for WORK/SHELF
}

export interface Soundtrack {
  id: string;
  name: string;
  url: string;
  provider: SoundtrackProvider;
  embedUrl: string;
  capabilities: { volumeControl: boolean };
  mappings: SoundtrackMapping[];
  createdAt: string;
  updatedAt: string;
}

export interface SoundtrackResolution {
  match: {
    soundtrack: Soundtrack;
    via: { mappingId: string; targetType: 'WORK' | 'SHELF' | 'GENRE'; targetKey: string; label: string | null };
  } | null;
}

export interface Bookmark {
  id: string;
  copyId: string;
  position: string;
  label: string;
  createdAt: string;
}

export interface SyncConflictPosition {
  structuralId: string | null;
  chapterLabel: string | null;
  pageNumber: number | null;
  deviceId: string | null;
  deviceLabel: string | null;
  at: string;
}

export interface SyncConflict {
  id: string;
  workId: string;
  title: string | null;
  createdAt: string;
  server: SyncConflictPosition;
  device: SyncConflictPosition;
}

export interface SyncDevice {
  deviceId: string;
  label: string;
  lastSeenAt: string;
  lastSyncAt: string | null;
  current: boolean;
}

export interface TranslationLanguage {
  code: string;
  name: string;
  rtl?: boolean;
}

export interface AiStatus {
  available: { semanticSearch: boolean; generative: boolean; translation: boolean };
  consent: { semanticSearch: boolean; generative: boolean; translation: boolean; policyVersion: string | null };
  currentPolicyVersion: string;
  dailyGenerationLimit: number;
  dailyTranslationChars: number;
  translationLanguages: TranslationLanguage[];
}

// SRS §20.5 — one machine translation of one chapter (Phase 11).
export interface ChapterTranslation {
  id: string;
  structuralId: string;
  targetLanguage: string;
  status: 'PENDING' | 'READY' | 'FAILED';
  segmentsDone: number;
  segmentsTotal: number;
  text: string | null;
  error: string | null;
  stale: boolean;
  model: string | null;
  updatedAt: string;
  generated: true;
}

export interface AiExcerpt {
  sourceType: 'ANNOTATION' | 'NOTE' | 'REVIEW';
  sourceId: string;
  workId: string;
  title: string;
  excerpt: string;
  score?: number;
}

// Everything generated carries `generated: true` (SRS §20.3 labelling).
export interface AiAnswer {
  answer: string;
  citations: AiExcerpt[];
  coveredByNotes: boolean;
  model: string | null;
  generated: true;
}

export interface AiSummary {
  summary: string;
  themes: string[];
  model: string;
  generated: true;
}

export interface AiInsights {
  insights: Array<{ title: string; detail: string }>;
  model: string;
  generated: true;
}

export interface AiRecommendations {
  recommendations: Array<{ title: string; author: string; reason: string }>;
  model: string;
  generated: true;
}

export interface SearchResult {
  type: 'ANNOTATION' | 'NOTE';
  id: string;
  workId: string;
  editionId: string | null;
  excerpt: string;
  createdAt: string;
}
