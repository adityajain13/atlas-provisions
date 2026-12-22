import { useEffect, useRef } from 'react';
import { Spinner } from './Spinner';
import { secondaryBtn } from './ui';
import { useScrollLock } from './scrollLock';

/**
 * The modal shown while the planner swaps meals or rewrites the prep list. It cannot be dismissed while it runs: Escape
 * and a click outside are ignored. When the work fails, it shows the error with a Close button.
 */
export function SwapProgressDialog({
  title,
  progress,
  meals,
  error,
  onClose,
}: {
  title: string;
  progress: string;
  meals: string[];
  error: string | null;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useScrollLock();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    if (error) closeRef.current?.focus();
  }, [error]);

  return (
    <dialog
      ref={ref}
      aria-labelledby="progress-title"
      aria-describedby="progress-line"
      // Escape is ignored while the work runs. The dialog stays until it succeeds or the person closes the error.
      onCancel={(e) => e.preventDefault()}
      className="sheet"
    >
      <div className="sheet-panel">
        <div className="flex items-center gap-3">
          {!error && <Spinner size={20} />}
          <h2 id="progress-title" className="font-display font-semibold tracking-tight text-paper text-xl leading-tight">
            {title}
          </h2>
        </div>

        {error ? (
          <p id="progress-line" role="alert" className="mt-3 text-sm leading-normal text-warnLight">
            {error}
          </p>
        ) : (
          <p id="progress-line" aria-live="polite" className="mt-3 text-sm leading-normal text-muted">
            {progress}
          </p>
        )}

        {meals.length > 0 && (
          <ul className="mt-4 space-y-1 border-t border-line pt-4 text-sm text-muted">
            {meals.map((name, i) => (
              <li key={`${name}-${i}`} className="truncate">
                {name}
              </li>
            ))}
          </ul>
        )}

        {error && (
          <div className="mt-6 flex justify-end">
            <button ref={closeRef} type="button" onClick={onClose} className={secondaryBtn}>
              Close
            </button>
          </div>
        )}
      </div>
    </dialog>
  );
}
