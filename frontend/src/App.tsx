import { BrowserRouter, Navigate, Route, Routes, useParams } from 'react-router-dom';
import { host } from './lib/host';
import { AppShell } from './components/layout/AppShell';
import { RequireAuth } from './components/layout/RequireAuth';
import { AssistantPageProvider } from './features/assistant/AssistantPageContext';
import { AssistantRedirect } from './features/assistant/AssistantRedirect';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { BookDetailPage } from './features/library/BookDetailPage';
import { JournalPage } from './features/journal/JournalPage';
import { FlowReaderPage } from './features/reader/FlowReaderPage';
import { SettingsPage } from './features/settings/SettingsPage';
import { ShelvesPage } from './features/shelves/ShelvesPage';
import { SoundtracksPage } from './features/soundtrack/SoundtracksPage';
import { SyncLayer } from './features/sync/SyncLayer';
import { StatisticsPage } from './features/statistics/StatisticsPage';

/** The separate original-file reader is gone; old /read/:id links open the one reader. */
function LegacyReaderRedirect() {
  const { editionId } = useParams<{ editionId: string }>();
  return <Navigate to={`/read-chapters/${editionId}`} replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

/** Every screen. Standalone wraps them in its own router; inside Hina they render in the host's. */
export function AppRoutes() {
  return (
    <AssistantPageProvider>
      <Routes>
        {/* Inside Hina, Hina signs people in. */}
        {!host.hosted && <Route path="/login" element={<LoginPage />} />}
        {!host.hosted && <Route path="/register" element={<RegisterPage />} />}

        <Route element={<RequireAuth />}>
          {/* The reader is deliberately outside AppShell — SRS §29.4
              wants the reader to minimise UI, not sit inside the app's
              persistent sidebar/chrome. It carries its own small Assistant button. */}
          <Route path="/read/:editionId" element={<LegacyReaderRedirect />} />
          <Route path="/read-chapters/:editionId" element={<FlowReaderPage />} />

          <Route element={<AppShell />}>
            {/* No standalone /library landing page (Phase 13, T-110) — Shelves is
                the one place to browse/search/add books. The deep link to a
                single book's detail page stays at this URL unchanged, since
                existing links/bookmarks and several call sites (JournalPage,
                SeriesPanel, the reader's "back to book" path) already point here. */}
            <Route path="/library/:workId" element={<BookDetailPage />} />
            <Route path="/shelves" element={<ShelvesPage />} />
            <Route path="/journal" element={<JournalPage />} />
            <Route path="/statistics" element={<StatisticsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/soundtracks" element={<SoundtracksPage />} />
            {/* No standalone Assistant page (Phase 13, T-112) — it's a
                floating launcher mounted in AppShell. This route exists
                only so old /assistant bookmarks still land somewhere
                useful: redirect to Shelves and open the drawer there. */}
            <Route path="/assistant" element={<AssistantRedirect />} />
          </Route>
        </Route>

        <Route path="/" element={<Navigate to="/shelves" replace />} />
        <Route path="*" element={<Navigate to="/shelves" replace />} />
      </Routes>
      <SyncLayer />
    </AssistantPageProvider>
  );
}
