import { CheckCircle2, AlertTriangle, XCircle } from 'lucide-react';
import { seoChecklist, type ChecklistInput } from '@/lib/seo';

const ICON = {
  pass: <CheckCircle2 className="h-4 w-4 shrink-0 text-green-700 dark:text-green-400" aria-hidden />,
  warn: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />,
  fail: <XCircle className="h-4 w-4 shrink-0 text-destructive" aria-hidden />,
};

/** The SEO checklist for one item. */
export function SeoChecklist({ input }: { input: ChecklistInput }) {
  const items = seoChecklist(input);
  const passed = items.filter((i) => i.status === 'pass').length;
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {passed} of {items.length} checks pass
      </p>
      <ul className="space-y-2">
        {items.map((item) => (
          <li key={item.id} data-status={item.status} className="flex items-start gap-2 text-sm">
            {ICON[item.status]}
            <span>
              <span className="font-medium">{item.label}</span>
              <span className="block text-xs text-muted-foreground">{item.detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
