import type { FieldDefinition } from '@/lib/cms-api';

export interface FieldProps {
  field: FieldDefinition;
  value: unknown;
  onChange: (value: unknown) => void;
  error?: string;
  disabled?: boolean;
}

export interface ComponentFieldProps extends FieldProps {
  schema?: {
    /** Components keyed by name, as in a page type's schema */
    components: Record<string, { name?: string; fields: FieldDefinition[] }>;
    allowedComponents?: string[];
  };
}
