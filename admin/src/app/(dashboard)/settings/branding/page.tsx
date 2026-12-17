'use client';

import { useState, useEffect, useRef } from 'react';
import { Palette, Upload, Trash2, RotateCcw, Loader2, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ColorPicker, getContrastingColor } from '@/components/ui/color-picker';
import { useTenant } from '@/lib/tenant-context';
import {
  useBranding,
  defaultBranding,
  type TenantBranding,
} from '@/components/providers/branding-provider';

export default function BrandingSettingsPage() {
  const { currentTenant } = useTenant();
  const { setBranding: setContextBranding } = useBranding();

  const [branding, setBranding] = useState<TenantBranding>(defaultBranding);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [hasChanges, setHasChanges] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (currentTenant) {
      fetchBranding();
    }
  }, [currentTenant]);

  async function fetchBranding() {
    if (!currentTenant) return;

    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`/api/tenants/${currentTenant.id}/branding`);
      if (response.ok) {
        const data = await response.json();
        setBranding(data.branding);
        setContextBranding(data.branding);
      }
    } catch (err) {
      setError('Failed to load branding settings');
    } finally {
      setLoading(false);
    }
  }

  function handleColorChange(field: keyof TenantBranding['colors'], value: string) {
    const newBranding = {
      ...branding,
      colors: {
        ...branding.colors,
        [field]: value,
      },
    };

    // Auto-calculate foreground color for contrast
    if (field === 'primary') {
      newBranding.colors.primaryForeground = getContrastingColor(value);
    } else if (field === 'accent') {
      newBranding.colors.accentForeground = getContrastingColor(value);
    }

    setBranding(newBranding);
    setHasChanges(true);
  }

  async function handleSave() {
    if (!currentTenant) return;

    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const response = await fetch(`/api/tenants/${currentTenant.id}/branding`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          colors: branding.colors,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to save branding');
      }

      const data = await response.json();
      setBranding(data.branding);
      setContextBranding(data.branding);
      setHasChanges(false);
      setSuccess('Branding saved successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save branding');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !currentTenant) return;

    setUploading(true);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(
        `/api/tenants/${currentTenant.id}/branding/logo`,
        {
          method: 'POST',
          body: formData,
        }
      );

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to upload logo');
      }

      const data = await response.json();
      const newBranding = { ...branding, logo: data.logo };
      setBranding(newBranding);
      setContextBranding(newBranding);
      setSuccess('Logo uploaded successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to upload logo');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleRemoveLogo() {
    if (!currentTenant) return;

    setUploading(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${currentTenant.id}/branding/logo`,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok) {
        throw new Error('Failed to remove logo');
      }

      const newBranding = { ...branding, logo: undefined };
      setBranding(newBranding);
      setContextBranding(newBranding);
      setSuccess('Logo removed successfully');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove logo');
    } finally {
      setUploading(false);
    }
  }

  async function handleReset() {
    if (!currentTenant) return;

    setSaving(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/tenants/${currentTenant.id}/branding`,
        {
          method: 'DELETE',
        }
      );

      if (!response.ok) {
        throw new Error('Failed to reset branding');
      }

      const data = await response.json();
      setBranding(data.branding);
      setContextBranding(data.branding);
      setHasChanges(false);
      setSuccess('Branding reset to defaults');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset branding');
    } finally {
      setSaving(false);
    }
  }

  if (!currentTenant) {
    return (
      <div className="flex items-center justify-center h-64">
        <p className="text-muted-foreground">Please select a tenant</p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Palette className="h-8 w-8 text-primary" />
          <div>
            <h1 className="text-2xl font-bold">Branding</h1>
            <p className="text-muted-foreground">
              Customize the appearance for your organization
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={handleReset}
            disabled={saving}
          >
            <RotateCcw className="h-4 w-4 mr-2" />
            Reset to Default
          </Button>
          <Button onClick={handleSave} disabled={saving || !hasChanges}>
            {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Save Changes
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert variant="success">
          <AlertDescription>{success}</AlertDescription>
        </Alert>
      )}

      {/* Logo */}
      <Card>
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>
            Your organization logo displayed in the header. Recommended size:
            240x64px. PNG, SVG, or JPEG.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-6">
            <div className="flex-shrink-0 w-60 h-16 border rounded-lg flex items-center justify-center bg-muted/30">
              {branding.logo?.url ? (
                <img
                  src={branding.logo.url}
                  alt="Logo"
                  className="max-h-12 max-w-48 object-contain"
                />
              ) : (
                <span className="text-muted-foreground text-sm">No logo set</span>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/svg+xml,image/jpeg,image/webp"
                className="hidden"
                onChange={handleLogoUpload}
              />
              <Button
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                {uploading ? (
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4 mr-2" />
                )}
                Upload Logo
              </Button>
              {branding.logo?.url && (
                <Button
                  variant="outline"
                  onClick={handleRemoveLogo}
                  disabled={uploading}
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Remove Logo
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Colors */}
      <Card>
        <CardHeader>
          <CardTitle>Colors</CardTitle>
          <CardDescription>
            Customize the primary and accent colors used throughout the interface.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-6 sm:grid-cols-2">
            <ColorPicker
              label="Primary Color"
              value={branding.colors.primary}
              onChange={(color) => handleColorChange('primary', color)}
              id="primary-color"
            />
            <ColorPicker
              label="Accent Color"
              value={branding.colors.accent}
              onChange={(color) => handleColorChange('accent', color)}
              id="accent-color"
            />
          </div>
        </CardContent>
      </Card>

      {/* Preview */}
      <Card>
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>
            See how your branding will appear to team members.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="p-6 border rounded-lg bg-background space-y-4">
            <div className="flex items-center gap-4">
              <Button
                style={{
                  backgroundColor: branding.colors.primary,
                  color: branding.colors.primaryForeground,
                }}
              >
                Primary Button
              </Button>
              <Button
                variant="outline"
                style={{
                  borderColor: branding.colors.primary,
                  color: branding.colors.primary,
                }}
              >
                Outline Button
              </Button>
              <Button
                style={{
                  backgroundColor: branding.colors.accent,
                  color: branding.colors.accentForeground,
                }}
              >
                Accent Button
              </Button>
            </div>
            <div className="flex items-center gap-4">
              <a
                href="#"
                style={{ color: branding.colors.primary }}
                className="underline"
                onClick={(e) => e.preventDefault()}
              >
                Primary Link
              </a>
              <a
                href="#"
                style={{ color: branding.colors.accent }}
                className="underline"
                onClick={(e) => e.preventDefault()}
              >
                Accent Link
              </a>
            </div>
            <div className="flex items-center gap-2">
              <div
                className="w-4 h-4 rounded"
                style={{ backgroundColor: branding.colors.primary }}
              />
              <span className="text-sm text-muted-foreground">
                Primary: {branding.colors.primary}
              </span>
              <div
                className="w-4 h-4 rounded ml-4"
                style={{ backgroundColor: branding.colors.accent }}
              />
              <span className="text-sm text-muted-foreground">
                Accent: {branding.colors.accent}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
