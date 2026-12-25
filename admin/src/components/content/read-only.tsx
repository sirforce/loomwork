'use client';

import { createContext, useContext, type ReactNode } from 'react';

const Ctx = createContext(false);

/**
 * Whether what is rendered here may be changed (spec 076: someone else holds the edit lock). For controls that a
 * disabled fieldset does not reach, such as the rich text editor.
 */
export function useReadOnly(): boolean {
  return useContext(Ctx);
}

/**
 * Makes everything inside readable and unchangeable: form controls through a disabled fieldset, the rest through
 * `useReadOnly`. Put it around fields, not around navigation: a person who cannot edit can still look around.
 * Nor around what is not an edit of the content (the Schedule card, spec 083): a disabled fieldset switches off
 * every button inside it, with no way to say why.
 */
export function ReadOnly({ when, children, testId, className = 'min-w-0' }: { when: boolean; children: ReactNode; testId?: string; /** When it stands where a column or a stack stood */ className?: string }) {
  return (
    <Ctx.Provider value={when}>
      <fieldset disabled={when} className={className} {...(testId && { 'data-testid': testId })}>
        {children}
      </fieldset>
    </Ctx.Provider>
  );
}
