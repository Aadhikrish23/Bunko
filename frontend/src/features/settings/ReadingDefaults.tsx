import { useState } from 'react';
import { loadReaderSettings, saveReaderSettings, type ReaderSettings } from '../reader/reader-settings';

const FIELDS = [
  { key: 'pageTurnMode', label: 'Page turning', options: [['3d-flip', '3D flip'], ['paginated', 'Paginated'], ['continuous', 'Scroll']] },
  { key: 'theme', label: 'Page colour', options: [['paper', 'Paper'], ['sepia', 'Sepia'], ['charcoal', 'Charcoal'], ['dark', 'Dark']] },
  { key: 'fontFamily', label: 'Font', options: [['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono']] },
  { key: 'marginSize', label: 'Margins', options: [['compact', 'Narrow'], ['standard', 'Normal'], ['wide', 'Wide']] },
] as const;

/** The same choices the reader's own drawer offers, set before opening a book. */
export function ReadingDefaults() {
  const [settings, setSettings] = useState(loadReaderSettings);

  function change(key: keyof ReaderSettings, value: string) {
    const next = { ...settings, [key]: value } as ReaderSettings;
    setSettings(next);
    saveReaderSettings(next);
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {FIELDS.map(({ key, label, options }) => (
        <label key={key} className="flex flex-col gap-1.5 text-sm font-medium text-paper-800">
          {label}
          <select
            value={settings[key]}
            onChange={(event) => change(key, event.target.value)}
            className="focus-visible:focus-ring rounded-md border border-paper-300 bg-paper-50 px-3 py-2 text-sm font-normal text-paper-900"
          >
            {options.map(([value, text]) => (
              <option key={value} value={value}>
                {text}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
