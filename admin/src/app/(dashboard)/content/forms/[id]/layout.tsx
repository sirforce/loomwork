'use client';

import { use } from 'react';
import { FormWorkspace } from '@/components/forms/form-workspace';

export default function FormLayout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <FormWorkspace id={id}>{children}</FormWorkspace>;
}
