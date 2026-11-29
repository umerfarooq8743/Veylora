import { cloneElement, forwardRef, isValidElement, useId, useState } from 'react';
import { X } from 'lucide-react';
import { cx } from '../../utils/format';

/**
 * Field wrapper: label, description, error and accessible wiring for its single child control.
 */
export function Field({ label, hint, error, required, children, className }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children, {
        id: children.props.id || id,
        'aria-invalid': error ? 'true' : undefined,
        'aria-describedby': [errorId, hintId].filter(Boolean).join(' ') || undefined,
        required: children.props.required ?? required
      })
    : children;
  return (
    <div className={cx('field', className)}>
      {label && (
        <label className="field__label" htmlFor={children?.props?.id || id}>
          {label}
          {required && <span className="field__required" aria-hidden="true">*</span>}
        </label>
      )}
      {control}
      {hint && !error && <span id={hintId} className="field__hint">{hint}</span>}
      {error && <span id={errorId} className="field__error" role="alert">{error}</span>}
    </div>
  );
}

export const Input = forwardRef(function Input({ className, icon: Icon, suffix, ...props }, ref) {
  if (!Icon && !suffix) return <input ref={ref} className={cx('input', className)} {...props} />;
  return (
    <div className="input-group">
      {Icon && <Icon aria-hidden="true" />}
      <input ref={ref} className={cx('input', className)} style={suffix ? { paddingRight: 40 } : undefined} {...props} />
      {suffix && <span className="input-group__suffix">{suffix}</span>}
    </div>
  );
});

export const Select = forwardRef(function Select({ className, options, placeholder, children, ...props }, ref) {
  return (
    <select ref={ref} className={cx('select', className)} {...props}>
      {placeholder !== undefined && <option value="">{placeholder}</option>}
      {options
        ? options.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))
        : children}
    </select>
  );
});

export const Textarea = forwardRef(function Textarea({ className, ...props }, ref) {
  return <textarea ref={ref} className={cx('textarea', className)} {...props} />;
});

export function Switch({ checked, onChange, label, description, disabled, id, ...props }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" id={id} checked={Boolean(checked)} disabled={disabled} onChange={(event) => onChange?.(event.target.checked)} aria-checked={Boolean(checked)} {...props} />
      <span className="switch__track" aria-hidden="true" />
      {(label || description) && (
        <span className="switch__text">
          {label}
          {description && <small>{description}</small>}
        </span>
      )}
    </label>
  );
}

export function Checkbox({ checked, onChange, label, indeterminate, ...props }) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={Boolean(checked)}
        ref={(node) => {
          if (node) node.indeterminate = Boolean(indeterminate);
        }}
        onChange={(event) => onChange?.(event.target.checked)}
        {...props}
      />
      {label && <span>{label}</span>}
    </label>
  );
}

export function Segmented({ value, onChange, options, label }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.icon && <option.icon aria-hidden="true" />}
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Free-text tags (Enter or comma to add). */
export function TagInput({ value = [], onChange, placeholder = 'Type and press Enter', max = 30, id, ...props }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const tag = draft.trim().replace(/,$/, '');
    if (tag && !value.includes(tag) && value.length < max) onChange([...value, tag]);
    setDraft('');
  };
  return (
    <div className="tag-input">
      {value.map((tag) => (
        <span key={tag} className="badge badge--accent">
          {tag}
          <button type="button" onClick={() => onChange(value.filter((item) => item !== tag))} aria-label={`Remove ${tag}`}>
            <X size={12} />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        placeholder={value.length ? '' : placeholder}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ',') {
            event.preventDefault();
            add();
          } else if (event.key === 'Backspace' && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={add}
        {...props}
      />
    </div>
  );
}

/** Small controlled-form helper with server error mapping. */
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});
  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((current) => (current[name] ? { ...current, [name]: undefined } : current));
  };
  const bind = (name, { type } = {}) => ({
    name,
    value: values[name] ?? '',
    checked: type === 'checkbox' ? Boolean(values[name]) : undefined,
    onChange: (event) => set(name, type === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value)
  });
  /** Applies ApiError field errors; returns true if any were mapped. */
  const applyServerErrors = (error) => {
    const fieldErrors = error?.fieldErrors || {};
    if (Object.keys(fieldErrors).length) {
      setErrors(fieldErrors);
      return true;
    }
    return false;
  };
  return { values, setValues, set, bind, errors, setErrors, applyServerErrors };
}
