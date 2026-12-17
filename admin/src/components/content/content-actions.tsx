'use client';

import { useState } from 'react';
import { usePathname } from 'next/navigation';
import {
  Share2,
  Link2,
  Sparkles,
  Check,
  Copy,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';

interface ContentActionsProps {
  className?: string;
}

export function ContentActions({ className }: ContentActionsProps) {
  const pathname = usePathname();
  const [copied, setCopied] = useState(false);
  const [creatingShortLink, setCreatingShortLink] = useState(false);

  async function copyLink() {
    try {
      const url = `${window.location.origin}${pathname}`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy link:', err);
    }
  }

  async function copyShortLink() {
    setCreatingShortLink(true);
    try {
      const response = await fetch('/api/short-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: pathname }),
      });

      if (!response.ok) {
        throw new Error('Failed to create short link');
      }

      const { shortLink } = await response.json();
      const url = `${window.location.origin}/go/${shortLink.code}`;
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to create short link:', err);
    } finally {
      setCreatingShortLink(false);
    }
  }

  return (
    <DropdownMenu>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className={className}>
                {copied ? (
                  <Check className="h-4 w-4 text-green-500" />
                ) : (
                  <Share2 className="h-4 w-4" />
                )}
                <span className="sr-only">Share</span>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent>Share</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={copyLink}>
          <Link2 className="mr-2 h-4 w-4" />
          Copy Link
        </DropdownMenuItem>
        <DropdownMenuItem onClick={copyShortLink} disabled={creatingShortLink}>
          {creatingShortLink ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Sparkles className="mr-2 h-4 w-4" />
          )}
          Copy Short Link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Simple copy link button (no dropdown)
 */
export function CopyLinkButton({
  url,
  className,
}: {
  url?: string;
  className?: string;
}) {
  const pathname = usePathname();
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      const linkUrl = url || `${window.location.origin}${pathname}`;
      await navigator.clipboard.writeText(linkUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy link:', err);
    }
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className={className}
            onClick={handleCopy}
          >
            {copied ? (
              <Check className="h-4 w-4 text-green-500" />
            ) : (
              <Copy className="h-4 w-4" />
            )}
            <span className="sr-only">Copy link</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>{copied ? 'Copied!' : 'Copy link'}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
