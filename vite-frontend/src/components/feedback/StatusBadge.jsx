import { orderStatusMeta } from '../../constants/status';
import { Badge } from '../ui/Display';

/** Badge for a value described by one of the *_META maps in constants/status. */
export function StatusBadge({ value, meta, dot = true }) {
  const { label, tone } = meta[value] || { label: value };
  return <Badge tone={tone} dot={dot}>{label}</Badge>;
}

/** Order status, named the way the business's own workflow names it. */
export function OrderStatusBadge({ status, workflow }) {
  const { label, tone } = orderStatusMeta(status, workflow);
  return <Badge tone={tone} dot>{label}</Badge>;
}
