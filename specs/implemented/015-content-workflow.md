# 015 - Content Workflow

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 013-version-history
- 023-user-management

## Overview

Implement multi-stage approval workflows for content, enabling sequential review processes before publication. Workflows are configurable per tenant and can vary by content type.

## Workflow Concepts

### Stages
Sequential steps content must pass through (e.g., Draft → Editorial Review → Legal Review → Final Approval → Published)

### Transitions
Movement between stages, with optional conditions and assignments

### Assignments
Specific users or roles responsible for reviewing/approving at each stage

### Actions
What users can do at each stage (approve, reject, request changes, skip)

## Database Schema

```prisma
model WorkflowDefinition {
  id              String   @id @default(cuid())
  tenantId        String

  name            String
  description     String?

  // Which content this applies to
  contentTypes    ContentType[]  // PAGE, POST, COLLECTION_ITEM
  isDefault       Boolean  @default(false)

  // Stage configuration
  stages          Json     // WorkflowStage[]

  // Status
  isActive        Boolean  @default(true)

  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  tenant          Tenant   @relation(fields: [tenantId], references: [id])
  instances       WorkflowInstance[]

  @@unique([tenantId, name])
  @@index([tenantId, isActive])
}

model WorkflowInstance {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Content reference
  contentType     ContentType
  contentId       String

  // Workflow reference
  workflowId      String

  // Current state
  currentStageId  String
  status          WorkflowStatus

  // Assignment
  assignedToId    String?       // Current assignee
  assignedToRole  TenantRole?   // Or role-based assignment

  // Timestamps
  startedAt       DateTime @default(now())
  completedAt     DateTime?

  // Relations
  tenant          Tenant   @relation(fields: [tenantId], references: [id])
  environment     Environment @relation(fields: [environmentId], references: [id])
  workflow        WorkflowDefinition @relation(fields: [workflowId], references: [id])
  assignedTo      User?    @relation(fields: [assignedToId], references: [id])
  history         WorkflowHistory[]

  @@unique([contentType, contentId, environmentId])
  @@index([tenantId, environmentId])
  @@index([status])
  @@index([assignedToId])
  @@index([currentStageId])
}

model WorkflowHistory {
  id              String   @id @default(cuid())
  instanceId      String

  // Transition details
  fromStageId     String?
  toStageId       String
  action          WorkflowAction

  // Actor
  actorId         String

  // Optional details
  comment         String?

  createdAt       DateTime @default(now())

  instance        WorkflowInstance @relation(fields: [instanceId], references: [id], onDelete: Cascade)
  actor           User     @relation(fields: [actorId], references: [id])

  @@index([instanceId])
  @@index([createdAt])
}

enum WorkflowStatus {
  IN_PROGRESS     // Moving through stages
  APPROVED        // Reached final approval
  REJECTED        // Rejected at some stage
  CANCELLED       // Manually cancelled
}

enum WorkflowAction {
  SUBMIT          // Submit for review
  APPROVE         // Approve and advance
  REJECT          // Reject entirely
  REQUEST_CHANGES // Send back for revision
  SKIP            // Skip stage (if allowed)
  REASSIGN        // Assign to different user
  CANCEL          // Cancel workflow
}
```

### Workflow Stage Schema

```typescript
interface WorkflowStage {
  id: string;
  name: string;
  description?: string;
  order: number;

  // Who can act on this stage
  assignableRoles: TenantRole[];  // ['ADMIN', 'EDITOR']
  autoAssignRole?: TenantRole;    // Auto-assign to role members
  specificAssignees?: string[];    // Or specific user IDs

  // Actions available
  actions: StageAction[];

  // Conditions
  canSkip: boolean;
  skipRoles?: TenantRole[];       // Who can skip
  requireComment: boolean;

  // Notifications
  notifyOnEntry: boolean;
  notifyAssignees: boolean;

  // Is this the final stage before publish?
  isFinal: boolean;
}

interface StageAction {
  action: WorkflowAction;
  nextStageId?: string;           // Where to go (null = stay)
  label?: string;                 // Custom button label
  requireComment?: boolean;
}

// Example: Editorial workflow
const editorialWorkflow: WorkflowStage[] = [
  {
    id: 'draft',
    name: 'Draft',
    order: 0,
    assignableRoles: ['EDITOR', 'ADMIN', 'OWNER'],
    actions: [
      { action: 'SUBMIT', nextStageId: 'editorial', label: 'Submit for Review' }
    ],
    canSkip: false,
    requireComment: false,
    notifyOnEntry: false,
    notifyAssignees: false,
    isFinal: false
  },
  {
    id: 'editorial',
    name: 'Editorial Review',
    order: 1,
    assignableRoles: ['ADMIN', 'OWNER'],
    autoAssignRole: 'ADMIN',
    actions: [
      { action: 'APPROVE', nextStageId: 'legal', label: 'Approve' },
      { action: 'REQUEST_CHANGES', nextStageId: 'draft', label: 'Request Changes', requireComment: true },
      { action: 'REJECT', label: 'Reject', requireComment: true }
    ],
    canSkip: true,
    skipRoles: ['OWNER'],
    requireComment: false,
    notifyOnEntry: true,
    notifyAssignees: true,
    isFinal: false
  },
  {
    id: 'legal',
    name: 'Legal Review',
    order: 2,
    assignableRoles: ['OWNER'],
    specificAssignees: ['usr_legal_team'],
    actions: [
      { action: 'APPROVE', nextStageId: 'final', label: 'Approve' },
      { action: 'REQUEST_CHANGES', nextStageId: 'editorial', label: 'Request Changes', requireComment: true },
      { action: 'REJECT', label: 'Reject', requireComment: true }
    ],
    canSkip: true,
    skipRoles: ['OWNER'],
    requireComment: false,
    notifyOnEntry: true,
    notifyAssignees: true,
    isFinal: false
  },
  {
    id: 'final',
    name: 'Final Approval',
    order: 3,
    assignableRoles: ['OWNER'],
    actions: [
      { action: 'APPROVE', label: 'Publish' }
    ],
    canSkip: false,
    requireComment: false,
    notifyOnEntry: true,
    notifyAssignees: true,
    isFinal: true
  }
];
```

## API Endpoints

### Workflow Definitions

#### List Workflows

```
GET /v2/workflows/
```

**Response:**
```json
{
  "data": [
    {
      "id": "wf_editorial",
      "name": "Editorial Review",
      "description": "Standard editorial and legal review process",
      "content_types": ["page", "post"],
      "is_default": true,
      "is_active": true,
      "stages": [
        { "id": "draft", "name": "Draft", "order": 0 },
        { "id": "editorial", "name": "Editorial Review", "order": 1 },
        { "id": "legal", "name": "Legal Review", "order": 2 },
        { "id": "final", "name": "Final Approval", "order": 3 }
      ]
    }
  ]
}
```

#### Create Workflow

```
POST /v2/workflows/
```

**Request Body:**
```json
{
  "name": "Quick Review",
  "description": "Single-stage approval for minor updates",
  "content_types": ["post"],
  "is_default": false,
  "stages": [
    {
      "id": "draft",
      "name": "Draft",
      "order": 0,
      "assignable_roles": ["EDITOR", "ADMIN", "OWNER"],
      "actions": [
        { "action": "SUBMIT", "next_stage_id": "approval" }
      ],
      "can_skip": false,
      "require_comment": false,
      "is_final": false
    },
    {
      "id": "approval",
      "name": "Approval",
      "order": 1,
      "assignable_roles": ["ADMIN", "OWNER"],
      "auto_assign_role": "ADMIN",
      "actions": [
        { "action": "APPROVE" },
        { "action": "REQUEST_CHANGES", "next_stage_id": "draft", "require_comment": true },
        { "action": "REJECT", "require_comment": true }
      ],
      "can_skip": false,
      "require_comment": false,
      "notify_on_entry": true,
      "notify_assignees": true,
      "is_final": true
    }
  ]
}
```

### Workflow Instances

#### Start Workflow

Automatically started when content is created, or manually:

```
POST /v2/content/{contentType}/{contentId}/workflow/start/
```

**Request Body (optional):**
```json
{
  "workflow_id": "wf_editorial"  // Optional, uses default if not specified
}
```

**Response:**
```json
{
  "data": {
    "id": "wfi_abc123",
    "workflow": {
      "id": "wf_editorial",
      "name": "Editorial Review"
    },
    "current_stage": {
      "id": "draft",
      "name": "Draft"
    },
    "status": "in_progress",
    "assigned_to": null,
    "available_actions": [
      { "action": "submit", "label": "Submit for Review" }
    ]
  }
}
```

#### Get Workflow Status

```
GET /v2/content/{contentType}/{contentId}/workflow/
```

**Response:**
```json
{
  "data": {
    "id": "wfi_abc123",
    "workflow": {
      "id": "wf_editorial",
      "name": "Editorial Review"
    },
    "current_stage": {
      "id": "editorial",
      "name": "Editorial Review",
      "entered_at": "2024-01-15T10:30:00Z"
    },
    "status": "in_progress",
    "assigned_to": {
      "id": "usr_456",
      "name": "Jane Editor",
      "email": "jane@example.com"
    },
    "available_actions": [
      { "action": "approve", "label": "Approve", "next_stage": "Legal Review" },
      { "action": "request_changes", "label": "Request Changes", "requires_comment": true },
      { "action": "reject", "label": "Reject", "requires_comment": true },
      { "action": "skip", "label": "Skip to Legal", "next_stage": "Legal Review" }
    ],
    "history": [
      {
        "from_stage": "Draft",
        "to_stage": "Editorial Review",
        "action": "submit",
        "actor": { "id": "usr_123", "name": "Bob Writer" },
        "comment": null,
        "timestamp": "2024-01-15T10:30:00Z"
      }
    ]
  }
}
```

#### Perform Action

```
POST /v2/content/{contentType}/{contentId}/workflow/action/
```

**Request Body:**
```json
{
  "action": "approve",
  "comment": "Looks good, approved for legal review"
}
```

**Response:** `202 Accepted`
```json
{
  "data": {
    "id": "wfi_abc123",
    "previous_stage": "Editorial Review",
    "current_stage": {
      "id": "legal",
      "name": "Legal Review"
    },
    "status": "in_progress",
    "action_taken": "approve"
  }
}
```

#### Reassign

```
POST /v2/content/{contentType}/{contentId}/workflow/reassign/
```

**Request Body:**
```json
{
  "assign_to_user_id": "usr_789",
  "comment": "Reassigning to Sarah for legal expertise"
}
```

#### Cancel Workflow

```
POST /v2/content/{contentType}/{contentId}/workflow/cancel/
```

**Request Body:**
```json
{
  "comment": "Content no longer needed"
}
```

### My Assignments

```
GET /v2/workflows/my-assignments/
```

**Query Parameters:**
| Param | Type | Description |
|-------|------|-------------|
| status | string | Filter by workflow status |
| content_type | string | Filter by content type |
| page | int | Page number |

**Response:**
```json
{
  "data": [
    {
      "id": "wfi_abc123",
      "content": {
        "type": "page",
        "id": "pg_homepage",
        "title": "Homepage Redesign"
      },
      "workflow": {
        "id": "wf_editorial",
        "name": "Editorial Review"
      },
      "current_stage": {
        "id": "editorial",
        "name": "Editorial Review"
      },
      "status": "in_progress",
      "waiting_since": "2024-01-15T10:30:00Z",
      "available_actions": ["approve", "request_changes", "reject"]
    }
  ],
  "meta": {
    "count": 5
  }
}
```

## Workflow Engine

### Action Processing

```typescript
// src/services/workflow.service.ts

export class WorkflowService {
  async performAction(
    contentType: ContentType,
    contentId: string,
    action: WorkflowAction,
    actorId: string,
    comment?: string
  ): Promise<WorkflowInstance> {
    const instance = await this.getInstance(contentType, contentId);
    if (!instance) {
      throw new NotFoundError('No active workflow for this content');
    }

    const workflow = await this.getWorkflowDefinition(instance.workflowId);
    const currentStage = workflow.stages.find(s => s.id === instance.currentStageId);

    // Validate action is available
    const stageAction = currentStage.actions.find(a => a.action === action);
    if (!stageAction) {
      throw new BadRequestError(`Action '${action}' not available at this stage`);
    }

    // Validate comment if required
    if (stageAction.requireComment && !comment) {
      throw new BadRequestError('Comment required for this action');
    }

    // Validate actor has permission
    await this.validateActorPermission(instance, currentStage, actorId);

    // Determine next stage
    let nextStageId = stageAction.nextStageId;
    let newStatus = instance.status;

    switch (action) {
      case 'APPROVE':
        if (currentStage.isFinal) {
          newStatus = 'APPROVED';
          nextStageId = null;
          // Trigger publish
          await this.publishContent(contentType, contentId);
        } else {
          nextStageId = stageAction.nextStageId;
        }
        break;

      case 'REJECT':
        newStatus = 'REJECTED';
        nextStageId = null;
        break;

      case 'REQUEST_CHANGES':
        nextStageId = stageAction.nextStageId || workflow.stages[0].id;
        break;

      case 'SKIP':
        if (!currentStage.canSkip) {
          throw new BadRequestError('Cannot skip this stage');
        }
        // Find next stage
        const currentOrder = currentStage.order;
        const nextStage = workflow.stages.find(s => s.order > currentOrder);
        nextStageId = nextStage?.id;
        break;

      case 'CANCEL':
        newStatus = 'CANCELLED';
        nextStageId = null;
        break;
    }

    // Record history
    await prisma.workflowHistory.create({
      data: {
        instanceId: instance.id,
        fromStageId: instance.currentStageId,
        toStageId: nextStageId || instance.currentStageId,
        action,
        actorId,
        comment,
      },
    });

    // Update instance
    const updatedInstance = await prisma.workflowInstance.update({
      where: { id: instance.id },
      data: {
        currentStageId: nextStageId || instance.currentStageId,
        status: newStatus,
        completedAt: ['APPROVED', 'REJECTED', 'CANCELLED'].includes(newStatus)
          ? new Date()
          : null,
        assignedToId: nextStageId ? await this.determineAssignee(workflow, nextStageId) : null,
      },
    });

    // Send notifications
    if (nextStageId) {
      const nextStage = workflow.stages.find(s => s.id === nextStageId);
      if (nextStage?.notifyOnEntry) {
        await this.notifyStageEntry(updatedInstance, nextStage);
      }
    }

    return updatedInstance;
  }

  private async determineAssignee(
    workflow: WorkflowDefinition,
    stageId: string
  ): Promise<string | null> {
    const stage = workflow.stages.find(s => s.id === stageId);
    if (!stage) return null;

    // Specific assignees take precedence
    if (stage.specificAssignees?.length > 0) {
      // Round-robin or least-loaded assignment
      return stage.specificAssignees[0];
    }

    // Auto-assign to role member
    if (stage.autoAssignRole) {
      const members = await prisma.tenantMember.findMany({
        where: {
          tenantId: workflow.tenantId,
          role: stage.autoAssignRole,
        },
        include: { user: true },
      });

      if (members.length > 0) {
        // Return least-loaded member
        return this.getLeastLoadedMember(members);
      }
    }

    return null;
  }
}
```

### Auto-Start on Content Creation

```typescript
// src/services/content.service.ts

async function createContent(data: CreateContentInput): Promise<Content> {
  const content = await prisma.page.create({ data });

  // Find default workflow for this content type
  const workflow = await prisma.workflowDefinition.findFirst({
    where: {
      tenantId: data.tenantId,
      contentTypes: { has: 'PAGE' },
      isDefault: true,
      isActive: true,
    },
  });

  if (workflow) {
    // Start workflow automatically
    await workflowService.startWorkflow(
      'PAGE',
      content.id,
      workflow.id,
      data.createdById
    );
  }

  return content;
}
```

## Admin UI Integration

### Workflow Status Badge

```typescript
// src/components/workflow/workflow-badge.tsx

export function WorkflowBadge({ instance }: { instance: WorkflowInstance }) {
  const statusColors = {
    in_progress: 'bg-blue-100 text-blue-800',
    approved: 'bg-green-100 text-green-800',
    rejected: 'bg-red-100 text-red-800',
    cancelled: 'bg-gray-100 text-gray-800',
  };

  return (
    <div className="flex items-center gap-2">
      <span className={cn(
        'px-2 py-1 rounded-full text-xs font-medium',
        statusColors[instance.status]
      )}>
        {instance.currentStage?.name || instance.status}
      </span>
      {instance.assignedTo && (
        <span className="text-sm text-muted-foreground">
          Assigned to {instance.assignedTo.name}
        </span>
      )}
    </div>
  );
}
```

### Workflow Action Panel

```
┌─────────────────────────────────────────────────────────────────┐
│ Page: Homepage Redesign                                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Workflow: Editorial Review                                      │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ Progress:                                                       │
│ ●─────────●─────────○─────────○                                │
│ Draft   Editorial  Legal    Final                               │
│         (current)                                               │
│                                                                 │
│ Current Stage: Editorial Review                                 │
│ Assigned to: Jane Editor                                        │
│ Waiting since: 2 hours ago                                      │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Comment (optional):                                             │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │                                                             ││
│ │                                                             ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ [Request Changes]  [Skip to Legal]  [Reject]  [✓ Approve]      │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ History                                                         │
│ • Jan 15, 10:30 AM - Bob Writer submitted for review           │
│   "Ready for editorial review"                                 │
│ • Jan 15, 9:00 AM - Bob Writer created draft                   │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

### My Assignments Dashboard

```
┌─────────────────────────────────────────────────────────────────┐
│ My Assignments                                   [Refresh]      │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Awaiting Your Review (5)                                        │
│ ───────────────────────────────────────────────────────────────│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔴 URGENT                                                   ││
│ │ Homepage Redesign                              Page         ││
│ │ Stage: Editorial Review                                     ││
│ │ Submitted by: Bob Writer                                    ││
│ │ Waiting: 2 days                                             ││
│ │                                    [View] [Quick Approve]   ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Product Launch Announcement                    Post         ││
│ │ Stage: Legal Review                                         ││
│ │ Submitted by: Marketing Team                                ││
│ │ Waiting: 3 hours                                            ││
│ │                                    [View] [Quick Approve]   ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ Recently Completed                                              │
│ ───────────────────────────────────────────────────────────────│
│ • About Page Update - Approved yesterday                       │
│ • Blog: New Feature - Approved 2 days ago                      │
└─────────────────────────────────────────────────────────────────┘
```

## Notifications

### Email Templates

```typescript
// Stage entry notification
const stageEntryEmail = {
  subject: '[CMS] Content awaiting your review: {{content.title}}',
  body: `
    Hi {{assignee.name}},

    The following content is ready for your review:

    **{{content.title}}**
    Stage: {{stage.name}}
    Submitted by: {{submitter.name}}

    {{#if comment}}
    Comment: {{comment}}
    {{/if}}

    [Review Now]({{reviewUrl}})

    ---
    You're receiving this because you're assigned to review content
    at the {{stage.name}} stage in the {{workflow.name}} workflow.
  `,
};

// Request changes notification
const requestChangesEmail = {
  subject: '[CMS] Changes requested: {{content.title}}',
  body: `
    Hi {{author.name}},

    {{reviewer.name}} has requested changes to your content:

    **{{content.title}}**

    Comment:
    {{comment}}

    [View & Edit]({{editUrl}})
  `,
};
```

## Integration with Other Specs

### 013-version-history
- Workflow transitions create versions
- Can view which version was at which stage

### 014-content-scheduling
- Schedule can only be set on `APPROVED` content
- Scheduling resets if content goes back to draft

### 016-preview-urls
- Preview URLs can be shared with reviewers
- Reviewers can approve/reject from preview page

### 027-audit-logging
- All workflow actions logged
- Track who approved what and when

## Permissions

| Action | Owner | Admin | Editor | Viewer |
|--------|-------|-------|--------|--------|
| View workflow status | ✓ | ✓ | ✓ | ✓ |
| Submit for review | ✓ | ✓ | ✓ | ✗ |
| Approve/Reject | ✓ | ✓ | Stage-based | ✗ |
| Skip stage | ✓ | Stage-based | ✗ | ✗ |
| Reassign | ✓ | ✓ | ✗ | ✗ |
| Cancel workflow | ✓ | ✓ | ✗ | ✗ |
| Create workflow def | ✓ | ✓ | ✗ | ✗ |
| Edit workflow def | ✓ | ✓ | ✗ | ✗ |

## Deliverables

1. WorkflowDefinition database model
2. WorkflowInstance database model
3. WorkflowHistory database model
4. Workflow CRUD API endpoints
5. Workflow action API endpoints
6. My assignments API endpoint
7. Workflow engine service
8. Auto-start on content creation
9. Workflow status badge component
10. Workflow action panel
11. My assignments dashboard
12. Email notifications for stage transitions
13. Test suite

## Acceptance Criteria

- [ ] Workflows can be defined with multiple stages
- [ ] Content automatically starts workflow on creation
- [ ] Users can submit content for review
- [ ] Assignees receive email notifications
- [ ] Approve action advances to next stage
- [ ] Final approval publishes content
- [ ] Request changes returns to previous stage
- [ ] Reject ends workflow without publishing
- [ ] Skip advances past stage (when allowed)
- [ ] Reassign changes assignee
- [ ] History tracks all transitions
- [ ] My assignments shows pending reviews
- [ ] Workflow integrates with version history
- [ ] Only appropriate roles can take actions
