import { Loader2 } from 'lucide-react';

export function ButtonSpinner({ size = 14 }) {
  return <Loader2 size={size} className="archi-spin flex-shrink-0" aria-hidden="true" />;
}
