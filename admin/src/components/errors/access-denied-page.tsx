'use client';

import Link from 'next/link';
import { ShieldX, ArrowLeft, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface AccessDeniedPageProps {
  message?: string;
  action?: string;
  showRequestAccess?: boolean;
  showBackButton?: boolean;
  backUrl?: string;
}

export function AccessDeniedPage({
  message = "You don't have permission to access this resource",
  action,
  showRequestAccess = false,
  showBackButton = true,
  backUrl = '/dashboard',
}: AccessDeniedPageProps) {
  return (
    <div className="flex min-h-[80vh] items-center justify-center">
      <div className="text-center space-y-6 max-w-md px-4">
        <div className="flex justify-center">
          <div className="rounded-full bg-red-100 dark:bg-red-900/20 p-4">
            <ShieldX className="h-12 w-12 text-red-500" />
          </div>
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold">Access Denied</h1>
          <p className="text-muted-foreground">{message}</p>
          {action && (
            <p className="text-sm text-muted-foreground">{action}</p>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          {showBackButton && (
            <Button variant="outline" asChild>
              <Link href={backUrl}>
                <ArrowLeft className="h-4 w-4 mr-2" />
                Go to Dashboard
              </Link>
            </Button>
          )}
          {showRequestAccess && (
            <Button>
              <Mail className="h-4 w-4 mr-2" />
              Request Access
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
