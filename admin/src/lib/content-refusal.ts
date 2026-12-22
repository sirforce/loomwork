/** Content the API refused because it does not fit its page type or collection (spec 079). */
export interface ContentProblem {
  path: string;
  message: string;
  locale?: string;
}
export interface Refusal {
  /** Whether it was a publish or a save that was refused */
  published: boolean;
  problems: ContentProblem[];
}

export function refusalFrom(error: unknown): Refusal | null {
  const data = (error as { data?: { code?: unknown; message?: unknown; details?: { problems?: unknown } } } | null)?.data;
  if (data?.code !== 'CONTENT_INVALID' || !Array.isArray(data.details?.problems)) return null;
  const problems = data.details.problems.filter((p): p is ContentProblem => typeof p?.path === 'string' && typeof p?.message === 'string');
  return problems.length ? { published: String(data.message).startsWith('Not published'), problems } : null;
}

/** What is wrong with one field itself, to show under it */
export const problemAt = (refusal: Refusal | null, key: string): string | undefined => refusal?.problems.find((p) => p.path === key)?.message;
