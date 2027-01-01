import { host } from '../../lib/host';
import { BookOpen, NotebookPen, Plus, Rows3, Settings as SettingsIcon, Sparkles, TrendingUp } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { getSyncStatus, subscribeSyncStatus } from '../../lib/offline/outbox';
import { AssistantDrawer } from '../../features/assistant/AssistantDrawer';
import { AssistantLauncher } from '../../features/assistant/AssistantLauncher';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { AccountMenu } from './AccountMenu';
import { GlobalSearch } from './GlobalSearch';
import { useAuth } from '../../lib/auth-context';

// Shelves is the one place to browse, search, and add books (Phase 13,
// T-110) — no separate Library nav entry. The Assistant is a floating
// launcher (T-112), not a nav destination.
const NAV_ITEMS = [
  { to: '/shelves', label: 'Shelves', icon: Rows3 },
  { to: '/journal', label: 'Journal', icon: NotebookPen },
  { to: '/statistics', label: 'Statistics', icon: TrendingUp },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

/** What AssistantRedirect (the old /assistant bookmark's landing spot) gets via useOutletContext. */
export interface AppShellContext {
  openAssistant: () => void;
}

export function AppShell() {
  const { user, logout } = useAuth();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const pending = useSyncExternalStore(subscribeSyncStatus, () => getSyncStatus().pending);

  // A new page opens at its top, not wherever the previous one was scrolled (R11-19).
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  // Signing out deletes this device's offline data, including changes not
  // yet synced — warn first when there are any (T-072).
  function requestSignOut() {
    if (pending > 0) setConfirmSignOut(true);
    else logout();
  }

  return (
    <div className="flex min-h-screen flex-col bg-paper-50">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-paper-200 bg-paper-100 px-4 py-2.5 sm:px-6">
        <Link to="/shelves" aria-label="Bunko" className="focus-visible:focus-ring flex shrink-0 items-center gap-2 rounded-md">
          <BookOpen aria-hidden="true" className="h-6 w-6 text-moss-600" strokeWidth={1.75} />
          <span className="hidden font-display text-xl text-paper-900 sm:inline">Bunko</span>
        </Link>
        <div className="flex min-w-0 flex-1 justify-center">
          <GlobalSearch />
        </div>
        {/* One set of links: along the top on a wide screen, a tab bar at the bottom of a narrow one. */}
        <nav
          aria-label="Main"
          className="fixed inset-x-0 bottom-0 z-40 flex h-16 justify-around border-t border-paper-200 bg-paper-100 px-1 pt-1.5 md:static md:h-auto md:justify-end md:gap-1 md:border-0 md:bg-transparent md:p-0"
        >
          {NAV_ITEMS.flatMap(({ to, label, icon: Icon }, i) => [
            // On a phone, adding a book is the middle tab.
            i === 2 && (
              <button
                key="add"
                type="button"
                onClick={() => navigate('/shelves', { state: { add: { candidate: null, manual: false } } })}
                className="focus-visible:focus-ring flex flex-col items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium text-paper-600 md:hidden"
              >
                <span className="-my-0.5 rounded-full bg-moss-600 px-3 py-0.5 text-paper-50">
                  <Plus aria-hidden="true" className="h-5 w-5" strokeWidth={2} />
                </span>
                Add book
              </button>
            ),
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `focus-visible:focus-ring flex flex-col items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors md:flex-row md:px-3 md:py-2 md:text-sm ${
                  to === '/settings' ? 'md:hidden' : ''
                } ${isActive ? 'text-moss-700 md:bg-moss-100' : 'text-paper-600 hover:text-paper-900'}`
              }
            >
              <Icon aria-hidden="true" className="h-5 w-5 md:hidden" strokeWidth={1.75} />
              {label}
            </NavLink>,
          ])}
        </nav>
        {/* On a phone this is the middle tab. */}
        <button
          type="button"
          onClick={() => navigate('/shelves', { state: { add: { candidate: null, manual: false } } })}
          className="focus-visible:focus-ring hidden shrink-0 items-center gap-1.5 rounded-md bg-moss-600 px-3 py-2 text-sm font-medium text-paper-50 hover:bg-moss-700 md:flex"
        >
          <Plus aria-hidden="true" className="h-4 w-4" strokeWidth={2} />
          New book
        </button>
        {!host.hosted && (
          <button
            type="button"
            onClick={() => setAssistantOpen((v) => !v)}
            aria-label={assistantOpen ? 'Close the assistant' : 'Open the assistant'}
            aria-expanded={assistantOpen}
            className="focus-visible:focus-ring flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-moss-700 md:hidden"
          >
            <Sparkles aria-hidden="true" className="h-5 w-5" strokeWidth={1.75} />
          </button>
        )}
        <AccountMenu name={user?.displayName ?? ''} email={user?.email ?? ''} onSignOut={requestSignOut} />
      </header>

      {/* The bottom padding on a narrow screen clears the tab bar (R10-02). */}
      <main className="flex-1 pb-20 md:pb-0">
        <div className="mx-auto w-full max-w-7xl 2xl:max-w-[1750px] 3xl:max-w-[2200px] px-4 py-6 sm:px-6 md:px-8 md:py-8">
          <Outlet context={{ openAssistant: () => setAssistantOpen(true) } satisfies AppShellContext} />
        </div>
      </main>

      {!host.hosted && (
        <div className="max-md:hidden">
          <AssistantLauncher open={assistantOpen} onToggle={() => setAssistantOpen((v) => !v)} />
        </div>
      )}
      {assistantOpen && <AssistantDrawer onClose={() => setAssistantOpen(false)} />}

      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out with unsynced changes?"
          message={`${pending} ${pending === 1 ? 'change hasn’t' : 'changes haven’t'} reached your account yet. Signing out removes them, and any downloaded books, from this device.`}
          confirmLabel="Sign out anyway"
          onConfirm={() => {
            setConfirmSignOut(false);
            logout();
          }}
          onClose={() => setConfirmSignOut(false)}
        />
      )}
    </div>
  );
}
