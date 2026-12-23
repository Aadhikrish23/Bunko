import { useId, useSyncExternalStore } from 'react';
import { readTheme, setTheme, subscribeTheme, type ThemeChoice } from '../../lib/theme';

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'Device' },
];

export function ThemePicker() {
  const current = useSyncExternalStore(subscribeTheme, readTheme);
  const name = useId();
  return (
    <fieldset>
      <legend className="sr-only">Theme</legend>
      <div className="inline-flex rounded-lg border border-paper-300 bg-paper-100 p-1">
        {CHOICES.map(({ value, label }) => (
          <label key={value} className="relative">
            <input type="radio" name={name} checked={current === value} onChange={() => setTheme(value)} className="peer absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            <span className="pointer-events-none block rounded-md px-3 py-1.5 text-xs font-medium text-paper-700 peer-checked:bg-moss-600 peer-checked:text-paper-50 peer-focus-visible:focus-ring">
              {label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
