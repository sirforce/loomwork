import { LoomworkMark } from '@/components/brand/loomwork-logo';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background px-4">
      <div className="mb-8 flex flex-col items-center gap-3 text-center">
        <div className="flex items-center gap-3">
          <LoomworkMark className="h-10 w-10" gapColor="hsl(var(--background))" />
          <span className="font-display text-3xl font-semibold tracking-tight">loomwork</span>
        </div>
        <p className="text-sm text-muted-foreground">Weave your content. Ship it anywhere.</p>
      </div>
      <div className="w-full max-w-md">{children}</div>
    </div>
  );
}
