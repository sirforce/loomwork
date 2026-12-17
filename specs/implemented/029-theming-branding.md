# 029 - Theming & Branding

## Dependencies
- 020-admin-ui-architecture
- 021-multi-tenant-schema

## Overview

Implement user preferences (light/dark mode) and tenant branding (logo, colors) for the Admin UI. Users can choose their preferred color scheme, while tenants can customize the appearance when their team members use the system.

## User Preferences

### Color Mode

Users can choose:
- **Light**: Light background, dark text
- **Dark**: Dark background, light text
- **System**: Follow OS preference

### Storage

```prisma
model User {
  // ... existing fields
  preferences Json @default("{}")
}
```

```typescript
interface UserPreferences {
  colorMode: 'light' | 'dark' | 'system';
  // Future: accent color, compact mode, etc.
}
```

### Implementation

```typescript
// src/components/providers/theme-provider.tsx

'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import { useSession } from '@/lib/auth-client';

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const defaultTheme = session?.user?.preferences?.colorMode || 'system';

  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme={defaultTheme}
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
```

### Theme Toggle Component

```typescript
// src/components/ui/theme-toggle.tsx

'use client';

import { useTheme } from 'next-themes';
import { Moon, Sun, Monitor } from 'lucide-react';
import { Button } from './button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu';

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon">
          <Sun className="h-5 w-5 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
          <Moon className="absolute h-5 w-5 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setTheme('light')}>
          <Sun className="mr-2 h-4 w-4" />
          Light
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme('dark')}>
          <Moon className="mr-2 h-4 w-4" />
          Dark
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme('system')}>
          <Monitor className="mr-2 h-4 w-4" />
          System
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
```

### Persisting Preference

```typescript
// src/app/api/user/preferences/route.ts

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function PATCH(request: Request) {
  const session = await auth.getSession(request);
  if (!session) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json();
  const { colorMode } = body;

  if (colorMode && !['light', 'dark', 'system'].includes(colorMode)) {
    return Response.json({ error: 'Invalid color mode' }, { status: 400 });
  }

  const user = await prisma.user.update({
    where: { id: session.user.id },
    data: {
      preferences: {
        ...session.user.preferences,
        colorMode,
      },
    },
  });

  return Response.json({ preferences: user.preferences });
}
```

## Tenant Branding

### Branding Schema

```prisma
model Tenant {
  // ... existing fields
  branding Json @default("{}")
}
```

```typescript
interface TenantBranding {
  logo?: {
    url: string;
    width?: number;
    height?: number;
  };
  favicon?: string;
  colors: {
    primary: string;      // Hex color, e.g., "#3b82f6"
    primaryForeground: string;
    accent: string;
    accentForeground: string;
  };
  // Optional: custom font, etc.
}
```

### Default Branding

```typescript
const defaultBranding: TenantBranding = {
  colors: {
    primary: '#3b82f6',           // Blue
    primaryForeground: '#ffffff',
    accent: '#8b5cf6',            // Purple
    accentForeground: '#ffffff',
  },
};
```

### Applying Branding

```typescript
// src/components/providers/branding-provider.tsx

'use client';

import { createContext, useContext, useEffect } from 'react';
import { useSession } from '@/lib/auth-client';

const BrandingContext = createContext<TenantBranding | null>(null);

export function BrandingProvider({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const branding = session?.activeTenant?.branding || defaultBranding;

  useEffect(() => {
    // Apply CSS custom properties for tenant colors
    const root = document.documentElement;

    if (branding.colors) {
      root.style.setProperty('--tenant-primary', branding.colors.primary);
      root.style.setProperty('--tenant-primary-foreground', branding.colors.primaryForeground);
      root.style.setProperty('--tenant-accent', branding.colors.accent);
      root.style.setProperty('--tenant-accent-foreground', branding.colors.accentForeground);
    }

    return () => {
      // Cleanup on unmount
      root.style.removeProperty('--tenant-primary');
      root.style.removeProperty('--tenant-primary-foreground');
      root.style.removeProperty('--tenant-accent');
      root.style.removeProperty('--tenant-accent-foreground');
    };
  }, [branding]);

  return (
    <BrandingContext.Provider value={branding}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding() {
  return useContext(BrandingContext);
}
```

### Tailwind Configuration

```typescript
// tailwind.config.ts

import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Base colors (shadcn/ui)
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        // ... other shadcn colors

        // Tenant branding colors (CSS variables set by BrandingProvider)
        tenant: {
          primary: 'var(--tenant-primary, hsl(var(--primary)))',
          'primary-foreground': 'var(--tenant-primary-foreground, hsl(var(--primary-foreground)))',
          accent: 'var(--tenant-accent, hsl(var(--accent)))',
          'accent-foreground': 'var(--tenant-accent-foreground, hsl(var(--accent-foreground)))',
        },
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
```

### Branded Components

```typescript
// src/components/layout/header.tsx

export function Header() {
  const branding = useBranding();

  return (
    <header className="border-b">
      <div className="flex items-center gap-4 px-6 py-3">
        {branding?.logo ? (
          <img
            src={branding.logo.url}
            alt="Logo"
            className="h-8 w-auto"
            style={{
              maxWidth: branding.logo.width || 120,
              maxHeight: branding.logo.height || 32,
            }}
          />
        ) : (
          <span className="font-semibold text-lg">CMS</span>
        )}
        {/* ... rest of header */}
      </div>
    </header>
  );
}
```

### Branding Settings Page

```
/settings/branding

┌─────────────────────────────────────────────────────────────────┐
│ Branding                                              [Save]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Logo                                                            │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │  [Current logo or placeholder]                              │ │
│ │                                                             │ │
│ │  [Upload Logo]  [Remove]                                    │ │
│ └─────────────────────────────────────────────────────────────┘ │
│ Recommended size: 240x64px. PNG or SVG.                        │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Colors                                                          │
│                                                                 │
│ Primary Color          Accent Color                             │
│ ┌─────────┐            ┌─────────┐                             │
│ │ #3b82f6 │ [Pick]     │ #8b5cf6 │ [Pick]                      │
│ └─────────┘            └─────────┘                             │
│                                                                 │
│ Preview                                                         │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ [Button]  [Accent Button]  [Link]                           │ │
│ │                                                             │ │
│ │ This is how your branding will appear to team members.      │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ [Reset to Default]                                              │
└─────────────────────────────────────────────────────────────────┘
```

### Color Picker Component

```typescript
// src/components/ui/color-picker.tsx

'use client';

import { useState } from 'react';
import { HexColorPicker, HexColorInput } from 'react-colorful';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Button } from './button';

interface ColorPickerProps {
  value: string;
  onChange: (color: string) => void;
  label?: string;
}

export function ColorPicker({ value, onChange, label }: ColorPickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="space-y-2">
      {label && <label className="text-sm font-medium">{label}</label>}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full justify-start gap-2">
            <div
              className="h-4 w-4 rounded border"
              style={{ backgroundColor: value }}
            />
            <span className="font-mono text-sm">{value}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-3">
          <HexColorPicker color={value} onChange={onChange} />
          <div className="mt-2 flex items-center gap-2">
            <span className="text-sm">#</span>
            <HexColorInput
              color={value}
              onChange={onChange}
              className="w-full rounded border px-2 py-1 text-sm"
            />
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
```

## Branding API

```typescript
// src/app/api/tenants/[tenantId]/branding/route.ts

export async function GET(
  request: Request,
  { params }: { params: { tenantId: string } }
) {
  const session = await requireAuth();
  await requireTenantAccess(session, params.tenantId);

  const tenant = await prisma.tenant.findUnique({
    where: { id: params.tenantId },
    select: { branding: true },
  });

  return Response.json({ branding: tenant?.branding || defaultBranding });
}

export async function PATCH(
  request: Request,
  { params }: { params: { tenantId: string } }
) {
  const session = await requireAuth();
  await requireTenantRole(session, params.tenantId, ['OWNER', 'ADMIN']);

  const body = await request.json();

  // Validate colors are valid hex
  if (body.colors) {
    for (const [key, value] of Object.entries(body.colors)) {
      if (!/^#[0-9a-fA-F]{6}$/.test(value as string)) {
        return Response.json(
          { error: `Invalid color for ${key}` },
          { status: 400 }
        );
      }
    }
  }

  const tenant = await prisma.tenant.update({
    where: { id: params.tenantId },
    data: {
      branding: body,
    },
  });

  await auditService.log({
    action: 'admin.branding.updated',
    category: 'ADMIN',
    resourceType: 'tenant',
    resourceId: params.tenantId,
  }, await getAuditContext());

  return Response.json({ branding: tenant.branding });
}
```

## Logo Upload

```typescript
// src/app/api/tenants/[tenantId]/branding/logo/route.ts

export async function POST(
  request: Request,
  { params }: { params: { tenantId: string } }
) {
  const session = await requireAuth();
  await requireTenantRole(session, params.tenantId, ['OWNER', 'ADMIN']);

  const formData = await request.formData();
  const file = formData.get('file') as File;

  if (!file) {
    return Response.json({ error: 'No file provided' }, { status: 400 });
  }

  // Validate file type
  const allowedTypes = ['image/png', 'image/svg+xml', 'image/jpeg'];
  if (!allowedTypes.includes(file.type)) {
    return Response.json(
      { error: 'Invalid file type. Use PNG, SVG, or JPEG.' },
      { status: 400 }
    );
  }

  // Upload to Cloudinary
  const buffer = await file.arrayBuffer();
  const result = await cloudinary.uploader.upload(
    `data:${file.type};base64,${Buffer.from(buffer).toString('base64')}`,
    {
      folder: `cms/tenants/${params.tenantId}/branding`,
      public_id: 'logo',
      overwrite: true,
    }
  );

  // Update tenant branding
  const tenant = await prisma.tenant.findUnique({
    where: { id: params.tenantId },
  });

  const currentBranding = (tenant?.branding as TenantBranding) || defaultBranding;

  await prisma.tenant.update({
    where: { id: params.tenantId },
    data: {
      branding: {
        ...currentBranding,
        logo: {
          url: result.secure_url,
          width: result.width,
          height: result.height,
        },
      },
    },
  });

  return Response.json({
    logo: {
      url: result.secure_url,
      width: result.width,
      height: result.height,
    },
  });
}
```

## Deliverables

1. Theme provider with next-themes
2. Theme toggle component
3. User preference persistence
4. Branding provider with CSS variables
5. Color picker component
6. Branding settings page
7. Logo upload functionality
8. Branding API endpoints
9. Test suite

## Acceptance Criteria

- [ ] Users can switch between light/dark/system
- [ ] Theme preference persists across sessions
- [ ] Tenant logo displayed in header when set
- [ ] Tenant colors applied to UI
- [ ] Color picker shows live preview
- [ ] Logo upload validates file type and size
- [ ] Branding changes apply immediately
- [ ] Default branding used when none set
- [ ] Only Owner/Admin can change branding
- [ ] Audit log captures branding changes
