import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { Dialog } from '../../components/ui/Dialog';
import { Button } from '../../components/ui/Button';

const ToastContext = createContext(null);
const ConfirmContext = createContext(null);
const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info };

/** Toast notifications and promise-based confirmation dialogs. */
export function FeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const resolver = useRef(null);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((toast) => toast.id !== id)), []);
  const push = useCallback(
    (type, title, text) => {
      const id = Math.random().toString(36).slice(2);
      setToasts((list) => [...list.slice(-3), { id, type, title, text }]);
      setTimeout(() => dismiss(id), type === 'error' ? 7000 : 4000);
    },
    [dismiss]
  );

  const toast = useMemo(
    () => ({
      success: (title, text) => push('success', title, text),
      error: (title, text) => push('error', title, typeof text === 'object' ? text?.message : text),
      info: (title, text) => push('info', title, text),
      /** Shows an ApiError's message. */
      fromError: (error, fallback = 'Something went wrong') => push('error', fallback, error?.message)
    }),
    [push]
  );

  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        // A newer question replaces an open one, which counts as declined.
        resolver.current?.(false);
        resolver.current = resolve;
        setConfirmState({ confirmLabel: 'Confirm', cancelLabel: 'Cancel', tone: 'primary', ...options });
      }),
    []
  );

  const close = (result) => {
    resolver.current?.(result);
    resolver.current = null;
    setConfirmState(null);
  };

  return (
    <ToastContext.Provider value={toast}>
      <ConfirmContext.Provider value={confirm}>
        {children}
        <div className="toasts" role="region" aria-live="polite" aria-label="Notifications">
          {toasts.map((item) => {
            const Icon = ICONS[item.type];
            return (
              <div key={item.id} className={`toast toast--${item.type}`} role={item.type === 'error' ? 'alert' : 'status'}>
                <Icon aria-hidden="true" />
                <div className="toast__body">
                  <div className="toast__title">{item.title}</div>
                  {item.text && <div className="toast__text">{item.text}</div>}
                </div>
                <button className="btn btn--ghost btn--icon btn--sm" onClick={() => dismiss(item.id)} aria-label="Dismiss notification" type="button">
                  <X />
                </button>
              </div>
            );
          })}
        </div>
        {confirmState && (
          <Dialog
            open
            size="sm"
            title={confirmState.title}
            description={confirmState.description}
            onClose={() => close(false)}
            footer={
              <>
                <Button variant="secondary" onClick={() => close(false)}>{confirmState.cancelLabel}</Button>
                <Button variant={confirmState.tone === 'danger' ? 'danger' : 'primary'} onClick={() => close(true)} autoFocus>
                  {confirmState.confirmLabel}
                </Button>
              </>
            }
          />
        )}
      </ConfirmContext.Provider>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
export const useConfirm = () => useContext(ConfirmContext);
