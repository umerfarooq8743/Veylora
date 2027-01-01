import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { cx } from '../../utils/format';

/**
 * Button with variants (primary, secondary, ghost, soft, danger), sizes and a loading state.
 * Pass `to` to render a router Link styled as a button.
 */
export const Button = forwardRef(function Button(
  { variant = 'secondary', size, icon: Icon, iconRight: IconRight, loading = false, block = false, iconOnly = false, to, className, children, type = 'button', disabled, ...props },
  ref
) {
  const classes = cx('btn', `btn--${variant}`, size && `btn--${size}`, block && 'btn--block', iconOnly && 'btn--icon', className);
  const content = (
    <>
      {loading ? <span className="spinner" aria-hidden="true" /> : Icon && <Icon aria-hidden="true" />}
      {children}
      {IconRight && !loading && <IconRight aria-hidden="true" />}
    </>
  );
  // A link can't be disabled, so a disabled or busy one is shown as a button.
  if (to && !disabled && !loading) {
    return (
      <Link ref={ref} to={to} className={classes} {...props}>
        {content}
      </Link>
    );
  }
  return (
    <button ref={ref} type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...props}>
      {content}
    </button>
  );
});
