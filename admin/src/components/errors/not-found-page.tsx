'use client';

import Link from 'next/link';
import { FileQuestion, ArrowLeft, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface NotFoundPageProps {
  message?: string;
  description?: string;
  showBackButton?: boolean;
  backUrl?: string;
  backLabel?: string;
}

export function NotFoundPage({
  message = 'Page not found',
  description = "The page you're looking for doesn't exist or has been moved.",
  showBackButton = true,
  backUrl = '/dashboard',
  backLabel = 'Go to Dashboard',
}: NotFoundPageProps) {
  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="text-center space-y-6 max-w-md px-4">
        <div className="flex justify-center">
          <div className="rounded-full bg-muted p-4">
            <FileQuestion className="h-12 w-12 text-muted-foreground" />
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold">{message}</h1>
          <p className="text-muted-foreground">{description}</p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {showBackButton && (
            <Button variant="outline" asChild>
              <Link href={backUrl}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                {backLabel}
              </Link>
            </Button>
          )}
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
