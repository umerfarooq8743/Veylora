import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useAction } from '../../hooks';
import { cx } from '../../utils/format';
import { Button } from './Button';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Shared modal behaviour: focus trap, Escape to close, scroll lock, focus restore. */
function useModal(open, onClose, containerRef) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    const { overflow } = document.body.style;
    document.body.style.overflow = 'hidden';
    const node = containerRef.current;
    const first = node?.querySelector('[autofocus]') || node?.querySelector(FOCUSABLE);
    (first || node)?.focus();

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onCloseRef.current?.();
      }
      if (event.key === 'Tab' && node) {
        const items = [...node.querySelectorAll(FOCUSABLE)];
        if (!items.length) return;
        const firstItem = items[0];
        const lastItem = items[items.length - 1];
        if (event.shiftKey && document.activeElement === firstItem) {
          event.preventDefault();
          lastItem.focus();
        } else if (!event.shiftKey && document.activeElement === lastItem) {
          event.preventDefault();
          firstItem.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
      previous?.focus?.();
    };
  }, [open, containerRef]);
}

export function Dialog({ open, onClose, title, description, children, footer, size, className }) {
  const ref = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  useModal(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <div
        ref={ref}
        className={cx('dialog', size && `dialog--${size}`, className)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        {(title || onClose) && (
          <div className="dialog__header">
            <div>
              {title && <h2 id={titleId} className="dialog__title">{title}</h2>}
              {description && <p id={descriptionId} className="dialog__description">{description}</p>}
            </div>
            {onClose && (
              <button className="btn btn--ghost btn--icon btn--sm" onClick={onClose} aria-label="Close dialog" type="button">
                <X />
              </button>
            )}
          </div>
        )}
        {children && <div className="dialog__body">{children}</div>}
        {footer && <div className="dialog__footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/**
 * Dialog around a form: Enter submits, the submit button shows progress and can't be
 * pressed twice. `onSubmit` may be async and reports its own errors.
 */
export function FormDialog({ onSubmit, onClose, submitLabel = 'Save', submitVariant = 'primary', cancelLabel = 'Cancel', disabled, children, ...dialog }) {
  const formId = useId();
  const { run, pending } = useAction(onSubmit);
  const submit = (event) => {
    event.preventDefault();
    // Dialogs are portals: without this, a surrounding page form would be submitted too.
    event.stopPropagation();
    if (!pending && !disabled) run();
  };
  return (
    <Dialog
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{cancelLabel}</Button>
          <Button type="submit" form={formId} variant={submitVariant} loading={pending} disabled={disabled}>{submitLabel}</Button>
        </>
      }
      {...dialog}
    >
      <form id={formId} onSubmit={submit} noValidate>{children}</form>
    </Dialog>
  );
}

export function Drawer({ open, onClose, title, children, footer, side = 'right', wide = false, label }) {
  const ref = useRef(null);
  const titleId = useId();
  useModal(open, onClose, ref);
  if (!open) return null;
  return createPortal(
    <div className="overlay drawer-overlay" onMouseDown={(event) => event.target === event.currentTarget && onClose?.()}>
      <aside
        ref={ref}
        className={cx('drawer', side === 'left' && 'drawer--left', wide && 'drawer--wide')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : label}
        tabIndex={-1}
      >
        {title !== undefined && (
          <div className="drawer__header">
            <h2 id={titleId} className="dialog__title">{title}</h2>
            <button className="btn btn--ghost btn--icon btn--sm" onClick={onClose} aria-label="Close panel" type="button">
              <X />
            </button>
          </div>
        )}
        <div className="drawer__body">{children}</div>
        {footer && <div className="drawer__footer">{footer}</div>}
      </aside>
    </div>,
    document.body
  );
}
