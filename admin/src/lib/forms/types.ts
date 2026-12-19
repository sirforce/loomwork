/**
 * Admin-side types for the form builder, inbox and reports (spec 053).
 * The definition types come from the shared engine, `@loomwork-cms/forms`.
 */
import type { Condition, FormDefinition } from '@loomwork-cms/forms';

export type FormStatus = 'draft' | 'published' | 'closed';

export interface FormSummary {
  id: string;
  key: string;
  name: string;
  description: string | null;
  status: FormStatus;
  responseCount: number;
  lastResponseAt: string | null;
  publishedVersion: number | null;
  updatedAt: string | null;
  createdAt: string | null;
}

export interface Form extends FormSummary {
  definition: FormDefinition;
  settings: FormSettings;
}

export interface FormVersion {
  version: number;
  definition: FormDefinition;
  publishedAt: string | null;
}

export interface FormTemplate {
  id: string;
  name: string;
  description: string;
  definition: FormDefinition;
  category?: string;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export type PipelineStepType =
  | 'notify'
  | 'autoreply'
  | 'webhook'
  | 'hook'
  | 'assign'
  | 'update'
  | 'branch'
  | 'review'
  | 'delay'
  | 'end';

export interface BranchPath {
  name: string;
  when: Condition;
  goto: string;
}

export interface PipelineStep {
  id: string;
  name?: string;
  type: PipelineStepType;
  config: Record<string, unknown>;
  when?: Condition;
  next?: string;
  required?: boolean;
}

export interface Pipeline {
  steps: PipelineStep[];
}

export interface WorkflowSettings {
  statuses: string[];
  dispositions: string[];
  default_assignee?: string;
}

export interface SpamSettings {
  turnstile?: boolean;
  min_seconds?: number;
  block_emails?: string[];
  block_words?: string[];
}

export interface LimitSettings {
  max_responses?: number | null;
  open_at?: string | null;
  close_at?: string | null;
  one_per_email?: boolean;
  closed_message?: string | null;
}

export interface FormSettings {
  notify?: { enabled?: boolean; to?: string[] };
  autoreply?: { enabled?: boolean; email_field?: string; subject?: string; body?: string };
  pipeline?: Pipeline;
  workflow?: WorkflowSettings;
  spam?: SpamSettings;
  limits?: LimitSettings;
  confirmation?: { redirect_url?: string | null };
  save_and_continue?: boolean;
  partial_entries?: boolean;
  [key: string]: unknown;
}

export const DEFAULT_STATUSES = ['new', 'in_review', 'in_progress', 'waiting', 'done'];
export const DEFAULT_DISPOSITIONS = ['qualified', 'not_qualified', 'resolved', 'duplicate', 'spam'];

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

export interface PipelineState {
  current?: string | null;
  status?: string | null;
  history?: Array<{ step: string; status: string; at?: string }>;
}

export interface Submission {
  id: string;
  formId: string | null;
  version: number | null;
  answers: Record<string, unknown>;
  score: number | null;
  hidden: Record<string, string>;
  meta: Record<string, unknown>;
  status: string;
  disposition: string | null;
  assignee: string | null;
  tags: string[];
  dueAt: string | null;
  spam: boolean;
  starred: boolean;
  read: boolean;
  ending: string | null;
  pipeline: PipelineState | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface SubmissionEvent {
  id: string;
  type: string;
  actor: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface Paged<T> {
  data: T[];
  count: number;
  nextPage: number | null;
  previousPage: number | null;
}

export interface SubmissionFilters {
  status?: string;
  disposition?: string;
  assignee?: string;
  tag?: string;
  spam?: 'true' | 'false' | '';
  q?: string;
  from?: string;
  to?: string;
  sort?: string;
  page?: number;
  page_size?: number;
}

export type SubmissionPatch = Partial<{
  status: string;
  disposition: string | null;
  assignee: string | null;
  tags: string[];
  due_at: string | null;
  spam: boolean;
  starred: boolean;
  read: boolean;
}>;

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

export interface FieldReport {
  key: string;
  label: string;
  type: string;
  answered: number;
  choices?: Array<{ value: string; label: string; count: number }>;
  numeric?: {
    average: number | null;
    median: number | null;
    min: number | null;
    max: number | null;
    distribution: Array<{ value: number; count: number }>;
  };
  nps?: { score: number; promoters: number; passives: number; detractors: number };
  recent?: Array<{ value: string; at?: string }>;
}

export interface FormReport {
  submissions: number;
  spam: number;
  views: number;
  starts: number;
  completionRate: number | null;
  byStatus: Record<string, number>;
  byDisposition: Record<string, number>;
  daily: Array<{ day: string; submissions: number; views: number; starts: number }>;
  fields: FieldReport[];
}
