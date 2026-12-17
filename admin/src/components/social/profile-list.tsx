'use client';

import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SOCIAL_NETWORKS, emailFromUrl, networkLabel, urlPlaceholder, type SocialNetwork, type SocialProfile } from '@/lib/social/model';
import { SocialIcon } from './social-icon';

const selectClass =
  'flex min-h-[44px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const iconButton =
  'inline-flex h-11 w-11 items-center justify-center rounded-md border bg-background hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';

export interface ProfileRow {
  key: string;
  profile: SocialProfile;
  /** The problem to show under the URL field, if any */
  error: string | null;
}

interface ProfileListProps {
  rows: ProfileRow[];
  disabled: boolean;
  onChange: (index: number, patch: Partial<SocialProfile>) => void;
  onMove: (from: number, to: number) => void;
  onRemove: (index: number) => void;
}

/** The ordered list of profiles: network, URL, optional label and handle, with move and remove buttons. */
export function ProfileList({ rows, disabled, onChange, onMove, onRemove }: ProfileListProps) {
  return (
    <ol aria-label="Social profiles in display order" className="space-y-3">
      {rows.map(({ key, profile, error }, index) => {
        const id = `social-${key}`;
        const name = networkLabel(profile.network);
        const isEmail = profile.network === 'email';
        const describedBy = [error ? `${id}-error` : null, `${id}-hint`].filter(Boolean).join(' ');
        return (
          <li key={key} className="rounded-lg border p-3 sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
                <SocialIcon name={profile.network} />
                <span className="truncate">
                  {index + 1}. {profile.label?.trim() || name}
                </span>
              </p>
              <div className="flex shrink-0 gap-1">
                <button type="button" className={iconButton} aria-label={`Move ${name} up`} disabled={disabled || index === 0} onClick={() => onMove(index, index - 1)}>
                  <ArrowUp className="h-4 w-4" aria-hidden />
                </button>
                <button
                  type="button"
                  className={iconButton}
                  aria-label={`Move ${name} down`}
                  disabled={disabled || index === rows.length - 1}
                  onClick={() => onMove(index, index + 1)}
                >
                  <ArrowDown className="h-4 w-4" aria-hidden />
                </button>
                <button type="button" className={`${iconButton} text-destructive`} aria-label={`Remove ${name}`} disabled={disabled} onClick={() => onRemove(index)}>
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-network`}>Network</Label>
                <select
                  id={`${id}-network`}
                  className={selectClass}
                  value={profile.network}
                  disabled={disabled}
                  onChange={(e) => onChange(index, { network: e.target.value as SocialNetwork })}
                >
                  {SOCIAL_NETWORKS.map((n) => (
                    <option key={n} value={n}>
                      {networkLabel(n)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-url`}>{isEmail ? 'Email address' : 'Profile URL'}</Label>
                <Input
                  id={`${id}-url`}
                  type={isEmail ? 'email' : 'url'}
                  inputMode={isEmail ? 'email' : 'url'}
                  autoComplete="off"
                  className="min-h-[44px]"
                  placeholder={urlPlaceholder(profile.network)}
                  value={isEmail ? emailFromUrl(profile.url) : profile.url}
                  disabled={disabled}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={describedBy}
                  onChange={(e) => onChange(index, { url: e.target.value })}
                />
                {error && (
                  <p id={`${id}-error`} className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                  {isEmail ? 'Visitors get a mailto: link.' : 'The full address, starting with https://'}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-label`}>Label (optional)</Label>
                <Input
                  id={`${id}-label`}
                  className="min-h-[44px]"
                  maxLength={80}
                  placeholder={name}
                  value={profile.label ?? ''}
                  disabled={disabled}
                  onChange={(e) => onChange(index, { label: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={`${id}-handle`}>Handle (optional)</Label>
                <Input
                  id={`${id}-handle`}
                  className="min-h-[44px]"
                  maxLength={100}
                  placeholder="@yourname"
                  value={profile.handle ?? ''}
                  disabled={disabled}
                  onChange={(e) => onChange(index, { handle: e.target.value })}
                />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
