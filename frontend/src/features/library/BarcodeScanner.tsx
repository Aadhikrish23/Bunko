import { useEffect, useRef, useState } from 'react';
import { isbnFrom } from './isbn';

/** The back camera, watching for a book's barcode. The decoder is loaded only when this opens. */
export function BarcodeScanner({ onFound, onClose }: { onFound: (isbn: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onFound);
  found.current = onFound;
  const [error, setError] = useState('');

  useEffect(() => {
    let stopped = false;
    let stop: (() => void) | undefined;
    void (async () => {
      // Browsers only hand out the camera to https pages (and localhost).
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('The camera needs a secure (https) address. Type the ISBN instead.');
        return;
      }
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        if (stopped) return;
        const controls = await new BrowserMultiFormatReader().decodeFromConstraints(
          { video: { facingMode: 'environment' } },
          video.current!,
          (result) => {
            const isbn = result && isbnFrom(result.getText());
            if (!isbn || stopped) return;
            stopped = true;
            stop?.();
            found.current(isbn);
          },
        );
        stop = () => controls.stop();
        if (stopped) stop();
      } catch {
        if (!stopped) setError('Couldn’t open the camera. Allow camera access, or type the ISBN instead.');
      }
    })();
    return () => {
      stopped = true;
      stop?.();
    };
  }, []);

  return (
    <div className="flex flex-col gap-2">
      {error ? (
        <p role="alert" className="text-sm text-paper-700">
          {error}
        </p>
      ) : (
        <>
          <video ref={video} muted playsInline aria-label="Camera" className="max-h-64 w-full rounded-md bg-black object-cover" />
          <p className="text-sm text-paper-700">Point the camera at the barcode on the back cover.</p>
        </>
      )}
      <button type="button" onClick={onClose} className="focus-visible:focus-ring self-start rounded text-sm font-medium text-moss-600 underline">
        Stop scanning
      </button>
    </div>
  );
}
