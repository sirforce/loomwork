'use client';

import Link from 'next/link';
import { Link2Off, ArrowLeft, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface LinkExpiredPageProps {
  message?: string;
  description?: string;
}

export function LinkExpiredPage({
  message = 'Link not found or expired',
  description = 'This link may have expired or the content may have been moved.',
}: LinkExpiredPageProps) {
  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="text-center space-y-6 max-w-md px-4">
        <div className="flex justify-center">
          <div className="rounded-full bg-amber-100 dark:bg-amber-900/20 p-4">
            <Link2Off className="h-12 w-12 text-amber-500" />
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{message}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Button variant="outline" asChild>
            <Link href="/dashboard">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Go to Dashboard
            </Link>
          </Button>
          <Button asChild>
            <Link href="/">
              <Home className="h-4 w-4 mr-2" />
              Home
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
