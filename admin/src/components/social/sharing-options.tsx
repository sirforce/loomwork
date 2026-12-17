'use client';

import { ArrowDown, ArrowUp } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  SHARE_KINDS,
  SHARE_KIND_LABELS,
  SHARE_NETWORKS,
  networkLabel,
  toggleShareNetwork,
  type ShareKind,
  type SharingDraft,
} from '@/lib/social/model';
import { SocialIcon } from './social-icon';

const iconButton =
  'inline-flex h-11 w-11 items-center justify-center rounded-md border bg-background hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40';
const checkboxClass = 'h-5 w-5 shrink-0 accent-primary disabled:cursor-not-allowed';

interface SharingOptionsProps {
  sharing: SharingDraft;
  viaError: string | null;
  disabled: boolean;
  onChange: (next: SharingDraft) => void;
}

/** Which share buttons appear, in what order, on which kinds of page, and the X "via" handle. */
export function SharingOptions({ sharing, viaError, disabled, onChange }: SharingOptionsProps) {
  const on = sharing.networks;
  // Chosen networks first in their order, then the rest
  const ordered = [...on, ...SHARE_NETWORKS.filter((n) => !on.includes(n))];

  const move = (from: number, to: number) => {
    const next = [...on];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange({ ...sharing, networks: next });
  };

  const toggleKind = (kind: ShareKind) => {
    const kinds = sharing.enabled_on.includes(kind) ? sharing.enabled_on.filter((k) => k !== kind) : [...sharing.enabled_on, kind];
    onChange({ ...sharing, enabled_on: SHARE_KINDS.filter((k) => kinds.includes(k)) });
  };

  return (
    <div className="space-y-6">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Share on</legend>
        <p className="text-xs text-muted-foreground">
          Ticked networks show in this order. Copy link and the device&apos;s share menu are always added.
        </p>
        <ul className="divide-y rounded-lg border">
          {ordered.map((network) => {
            const index = on.indexOf(network);
            const checked = index >= 0;
            const name = networkLabel(network);
            const id = `share-network-${network}`;
            return (
              <li key={network} className="flex min-h-[52px] items-center gap-3 px-3 py-1">
                <input
                  id={id}
                  type="checkbox"
                  className={checkboxClass}
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onChange({ ...sharing, networks: toggleShareNetwork(on, network) })}
                />
                <label htmlFor={id} className="flex min-h-[44px] flex-1 cursor-pointer items-center gap-2 text-sm">
                  <SocialIcon name={network} />
                  {name}
                </label>
                {checked && (
                  <div className="flex gap-1">
                    <button type="button" className={iconButton} aria-label={`Move ${name} earlier`} disabled={disabled || index === 0} onClick={() => move(index, index - 1)}>
                      <ArrowUp className="h-4 w-4" aria-hidden />
                    </button>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={`Move ${name} later`}
                      disabled={disabled || index === on.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowDown className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Show share buttons on</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {SHARE_KINDS.map((kind) => {
            const id = `share-kind-${kind}`;
            return (
              <div key={kind} className="flex min-h-[44px] items-center gap-3">
                <input
                  id={id}
                  type="checkbox"
                  className={checkboxClass}
                  checked={sharing.enabled_on.includes(kind)}
                  disabled={disabled}
                  onChange={() => toggleKind(kind)}
                />
                <label htmlFor={id} className="flex min-h-[44px] flex-1 cursor-pointer items-center text-sm">
                  {SHARE_KIND_LABELS[kind]}
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <Label htmlFor="share-via">Share via X handle (optional)</Label>
        <Input
          id="share-via"
          className="min-h-[44px] max-w-xs"
          placeholder="@yourname"
          maxLength={16}
          value={sharing.via}
          disabled={disabled}
          aria-invalid={viaError ? true : undefined}
          aria-describedby={viaError ? 'share-via-error share-via-hint' : 'share-via-hint'}
          onChange={(e) => onChange({ ...sharing, via: e.target.value })}
        />
        {viaError && (
          <p id="share-via-error" className="text-sm text-destructive">
            {viaError}
          </p>
        )}
        <p id="share-via-hint" className="text-xs text-muted-foreground">
          Posts shared to X end with &ldquo;via @yourname&rdquo;.
        </p>
      </div>
    </div>
  );
}
