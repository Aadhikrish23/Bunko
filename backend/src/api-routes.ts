import type { Router } from 'express';
import { annotationsForEditionRouter, annotationsRouter } from './modules/annotations/annotations.routes';
import { bookmarksForEditionRouter, bookmarksRouter } from './modules/bookmarks/bookmarks.routes';
import { continuityRouter } from './modules/continuity/continuity.routes';
import { copiesRouter, editionsRouter } from './modules/editions/editions.routes';
import { filesRouter } from './modules/files/files.routes';
import { imagesRouter } from './modules/images/images.routes';
import { journalRouter } from './modules/journal/journal.routes';
import { worksRouter } from './modules/library/library.routes';
import { metadataRouter } from './modules/metadata/metadata.routes';
import { notesForWorkRouter, notesRouter } from './modules/notes/notes.routes';
import { preferencesRouter } from './modules/preferences/preferences.routes';
import { readerRouter } from './modules/reader/reader.routes';
import { readingSessionsRouter } from './modules/reading-sessions/reading-sessions.routes';
import { reviewsRouter } from './modules/reviews/reviews.routes';
import { shelvesRouter } from './modules/shelves/shelves.routes';
import { statisticsRouter } from './modules/statistics/statistics.routes';
import { syncRouter } from './modules/sync/sync.routes';
import { usersRouter } from './modules/users/users.routes';

/** The routes both the standalone server and the Hina module serve, with their mount paths. */
export const apiRoutes: ReadonlyArray<readonly [string, Router]> = [
  ['/api/v1/users', usersRouter],
  ['/api/v1/works', worksRouter],
  ['/api/v1/works', notesForWorkRouter],
  ['/api/v1/notes', notesRouter],
  ['/api/v1/works', reviewsRouter],
  ['/api/v1/editions', bookmarksForEditionRouter],
  ['/api/v1/bookmarks', bookmarksRouter],
  ['/api/v1/preferences', preferencesRouter],
  ['/api/v1/sync', syncRouter],
  ['/api/v1/metadata', metadataRouter],
  ['/api/v1/editions', editionsRouter],
  ['/api/v1/editions', readerRouter],
  ['/api/v1/editions', annotationsForEditionRouter],
  ['/api/v1/annotations', annotationsRouter],
  ['/api/v1/copies', copiesRouter],
  ['/api/v1/shelves', shelvesRouter],
  ['/api/v1/reading-sessions', readingSessionsRouter],
  ['/api/v1/journal', journalRouter],
  ['/api/v1/statistics', statisticsRouter],
  ['/api/v1/files', filesRouter],
  ['/api/v1/images', imagesRouter],
  ['/api/v1/reading-journeys', continuityRouter],
];
