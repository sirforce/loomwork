'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export interface TenantBranding {
  logo?: {
    url: string;
    width?: number;
    height?: number;
  };
  favicon?: string;
  colors: {
    primary: string;
    primaryForeground: string;
    accent: string;
    accentForeground: string;
  };
}

export const defaultBranding: TenantBranding = {
  colors: {
    primary: '#3b82f6',
    primaryForeground: '#ffffff',
    accent: '#8b5cf6',
    accentForeground: '#ffffff',
  },
};

interface BrandingContextValue {
  branding: TenantBranding;
  setBranding: (branding: TenantBranding) => void;
}

const BrandingContext = createContext<BrandingContextValue | null>(null);

interface BrandingProviderProps {
  children: ReactNode;
  initialBranding?: TenantBranding;
}

export function BrandingProvider({
  children,
  initialBranding,
}: BrandingProviderProps) {
  const [branding, setBranding] = useState<TenantBranding>(
    initialBranding || defaultBranding
  );

  useEffect(() => {
    const root = document.documentElement;

    if (branding.colors) {
      root.style.setProperty('--tenant-primary', branding.colors.primary);
      root.style.setProperty(
        '--tenant-primary-foreground',
        branding.colors.primaryForeground
      );
      root.style.setProperty('--tenant-accent', branding.colors.accent);
      root.style.setProperty(
        '--tenant-accent-foreground',
        branding.colors.accentForeground
      );
    }

    return () => {
      root.style.removeProperty('--tenant-primary');
      root.style.removeProperty('--tenant-primary-foreground');
      root.style.removeProperty('--tenant-accent');
      root.style.removeProperty('--tenant-accent-foreground');
    };
  }, [branding]);

  return (
    <BrandingContext.Provider value={{ branding, setBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): BrandingContextValue {
  const context = useContext(BrandingContext);
  if (!context) {
    return {
      branding: defaultBranding,
      setBranding: () => {},
    };
  }
  return context;
}

/**
 * Merge partial branding with defaults
 */
export function mergeBranding(
  partial: Partial<TenantBranding> | null | undefined
): TenantBranding {
  if (!partial) return defaultBranding;

  return {
    ...defaultBranding,
    ...partial,
    colors: {
      ...defaultBranding.colors,
      ...(partial.colors || {}),
    },
  };
}
