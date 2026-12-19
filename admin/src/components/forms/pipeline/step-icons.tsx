import { CircleStop, GitBranch, Hourglass, Mail, Reply, ShieldCheck, Tags, UserCheck, Webhook, type LucideIcon, ShieldQuestion } from 'lucide-react';
import type { PipelineStepType } from '@/lib/forms/types';

const ICONS: Record<PipelineStepType, LucideIcon> = {
  notify: Mail,
  autoreply: Reply,
  webhook: Webhook,
  hook: ShieldQuestion,
  assign: UserCheck,
  update: Tags,
  branch: GitBranch,
  review: ShieldCheck,
  delay: Hourglass,
  end: CircleStop,
};

export const stepIcon = (t: PipelineStepType): LucideIcon => ICONS[t] ?? Mail;
