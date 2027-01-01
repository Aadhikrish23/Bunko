import { host } from '../../lib/host';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ThemePicker } from '../../components/layout/ThemePicker';
import { ReaderCard } from './ReaderCard';
import { ReadingDefaults } from './ReadingDefaults';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorBanner } from '../../components/ui/ErrorBanner';
import { Input } from '../../components/ui/Input';
import { api } from '../../lib/api/client';
import type { Profile } from '../../lib/api/types';
import { useAuth } from '../../lib/auth-context';
import { errorMessage } from '../../lib/error-message';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AiSettingsCard } from '../ai/AiSettingsCard';
import { ImportCard } from './ImportCard';
import { DevicesList } from '../sync/DevicesList';
import { OfflineBooksList } from '../sync/OfflineBooksList';

const TABS = [
  { id: 'you', label: 'You' },
  { id: 'reading', label: 'Reading' },
  { id: 'devices', label: 'Devices' },
  { id: 'ai', label: 'AI' },
  { id: 'data', label: 'Your data' },
] as const;

// Inside Hina there is no AI service of Bunko's own and nothing is kept offline.
const shownTabs = () => TABS.filter(({ id }) => !host.hosted || (id !== 'ai' && id !== 'data'));

const LIST_ROW = 'focus-visible:focus-ring flex items-center justify-between gap-3 px-4 py-3.5 text-sm text-paper-900';
const LIST_GROUPS = [
  { title: 'Reading', rows: [['#reading', 'How books open'], ['/soundtracks', 'Soundtracks'], ['#ai', 'AI features']] },
  { title: 'This account', rows: [['#you', 'Profile'], ['#data', 'Import and offline books'], ['#devices', 'Devices']] },
] as const;

/** The phone's settings: the theme, then grouped rows that each open a page. */
function SettingsList() {
  return (
    <div className="flex flex-col gap-4 md:hidden">
      <section>
        <h2 className="mb-2 text-sm font-medium text-paper-600">Appearance</h2>
        <ThemePicker />
      </section>
      {LIST_GROUPS.map((group) => ({
        title: group.title,
        rows: group.rows.filter(([to]) => !host.hosted || !['/soundtracks', '#ai', '#data'].includes(to)),
      })).map((group) => (
        <section key={group.title}>
          <h2 className="mb-2 text-sm font-medium text-paper-600">{group.title}</h2>
          <Card className="divide-y divide-paper-200">
            {group.rows.map(([to, label]) => (
              <Link key={to} to={to.startsWith('#') ? { hash: to } : to} className={LIST_ROW}>
                {label}
                <ChevronRight aria-hidden="true" className="h-4 w-4 text-paper-500" />
              </Link>
            ))}
          </Card>
        </section>
      ))}
    </div>
  );
}

export function SettingsPage() {
  const { user, updateUser } = useAuth();
  const queryClient = useQueryClient();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => api.get<Profile>('/users/me') });
  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const updateProfile = useMutation({
    mutationFn: (name: string) => api.patch<Profile>('/users/me', { displayName: name }),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ['profile'] });
      // The sidebar shows the name from the signed-in user, not from this page's own query.
      if (user) updateUser({ ...user, displayName: updated.displayName });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
    onError: (err) => setError(errorMessage(err, 'Could not update your profile.')),
  });

  const location = useLocation();
  const navigate = useNavigate();
  const tabs = shownTabs();
  const chosen = tabs.find(({ id }) => `#${id}` === location.hash)?.id;
  const tab = chosen ?? 'you';
  // A phone shows a list first and each row as its own page; a wider screen shows the tabs.
  const onList = !chosen;
  const select = (id: string) => navigate({ hash: id }, { replace: true });

  // Arrow keys move along the tabs, as a tab list should.
  function onTabKey(event: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = tabs[(tabs.findIndex(({ id }) => id === tab) + step + tabs.length) % tabs.length]!;
    select(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  }

  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <h1 className="sr-only">Settings</h1>
      <div className={onList ? '' : 'max-md:hidden'}>
        <ReaderCard name={user?.displayName ?? ''} email={user?.email ?? ''} />
      </div>
      {onList && <SettingsList />}

      <div className={`flex min-w-0 flex-col gap-4 ${onList ? 'max-md:hidden' : ''}`}>
        {!onList && (
          <Link to="/settings" className="focus-visible:focus-ring flex items-center gap-1.5 self-start rounded py-2 text-sm font-medium text-moss-700 md:hidden">
            <ChevronLeft aria-hidden="true" className="h-4 w-4" /> All settings
          </Link>
        )}
        <div role="tablist" aria-label="Settings" onKeyDown={onTabKey} className="flex gap-1 border-b border-paper-200 max-md:hidden">
          {tabs.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-selected={tab === id}
              aria-controls="settings-panel"
              tabIndex={tab === id ? 0 : -1}
              onClick={() => select(id)}
              className={`focus-visible:focus-ring -mb-px whitespace-nowrap rounded-t-md border-b-2 py-3 text-[13px] font-medium sm:px-4 sm:py-2.5 sm:text-sm ${
                tab === id ? 'border-moss-600 text-paper-900' : 'border-transparent text-paper-600 hover:text-paper-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="flex flex-col gap-4">
          {tab === 'you' && (
            <>
              <Card className="p-5">
                <h2 className="mb-4 font-display text-lg text-paper-900">Profile</h2>
                <div className="flex flex-col gap-3">
                  {error && <ErrorBanner message={error} />}
                  {!host.hosted && <Input label="Email" value={profile.data?.email ?? ''} disabled />}
                  <Input label="Name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
                  <Button
                    className="self-start"
                    onClick={() => {
                      setError(null);
                      updateProfile.mutate(displayName);
                    }}
                    isLoading={updateProfile.isPending}
                  >
                    {saved ? 'Saved' : 'Save changes'}
                  </Button>
                  {host.hosted && (
                    <p className="text-sm text-paper-600">
                      This changes your name in Bunko only. To change or reset your password, open Hina.
                    </p>
                  )}
                </div>
              </Card>
              <Card className="p-5">
                <h2 className="mb-1 font-display text-lg text-paper-900">Appearance</h2>
                <p className="mb-3 text-sm text-paper-600">“Device” follows your system’s light or dark setting.</p>
                <ThemePicker />
              </Card>
            </>
          )}

          {tab === 'reading' && (
            <>
              <Card className="p-5">
                <h2 className="mb-1 font-display text-lg text-paper-900">How books open</h2>
                <p className="mb-4 text-sm text-paper-600">You can still change these while reading.</p>
                <ReadingDefaults />
              </Card>
              {!host.hosted && (
                <Card className="p-5">
                  <h2 className="mb-2 font-display text-lg text-paper-900">Reading soundtrack</h2>
                  <p className="text-sm text-paper-600">
                    Optional music while you read, from your own Spotify, YouTube, Apple Music, or SoundCloud playlists.
                  </p>
                  <Link to="/soundtracks" className="focus-visible:focus-ring mt-3 inline-block rounded text-sm font-medium text-moss-700 underline">
                    Manage playlists
                  </Link>
                </Card>
              )}
            </>
          )}

          {tab === 'devices' && (
            <Card className="p-5">
              <h2 className="mb-3 font-display text-lg text-paper-900">Your devices</h2>
              <DevicesList />
            </Card>
          )}

          {tab === 'ai' && <AiSettingsCard />}

          {tab === 'data' && <ImportCard />}

          {tab === 'data' && (
            <Card className="p-5">
              <h2 className="mb-1 font-display text-lg text-paper-900">Offline books</h2>
              <p className="mb-3 text-sm text-paper-600">
                Downloaded to this device only. Reading, highlights, notes, and bookmarks made offline sync when you
                reconnect.
              </p>
              <OfflineBooksList showStorage />
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
