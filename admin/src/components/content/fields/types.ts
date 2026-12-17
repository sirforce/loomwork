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
    components: Record<string, { fields: FieldDefinition[] }>;
    allowedComponents?: string[];
  };
}
