export type EnvironmentType = 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';

export type TenantRole = 'OWNER' | 'ADMIN' | 'EDITOR' | 'VIEWER';

export type ApiKeyType = 'READ' | 'WRITE';

export interface SessionContext {
  user: {
    id: string;
    email: string;
    name: string | null;
    image: string | null;
    isSuperAdmin: boolean;
  };
  activeTenant: {
    id: string;
    name: string;
    slug: string;
  } | null;
  activeEnvironment: {
    id: string;
    name: string;
    slug: string;
    type: EnvironmentType;
    color: string | null;
  } | null;
  role: TenantRole | null;
}

export interface ApiKeyDisplay {
  id: string;
  name: string;
  keyPrefix: string;
  type: ApiKeyType;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  createdAt: Date;
  createdBy: {
    name: string | null;
    email: string;
  } | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type JsonValue = any;

export interface Environment {
  id: string;
  name: string;
  slug: string;
  type: EnvironmentType;
  color: string | null;
  isDefault: boolean;
  settings: JsonValue;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantWithEnvironments {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  logo: string | null;
  settings: JsonValue;
  createdAt: Date;
  updatedAt: Date;
  environments: Environment[];
}

export interface PermissionCheck {
  allowed: boolean;
  role: TenantRole | null;
  reason?: string;
  /** Allowed because the person is a super admin (they act as Owner everywhere) */
  superAdmin?: boolean;
}
