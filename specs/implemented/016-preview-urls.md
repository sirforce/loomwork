# 016 - Preview URLs

## Dependencies
- 001-project-setup-architecture
- 002-database-schema
- 013-version-history
- 014-content-scheduling
- 015-content-workflow
- 022-admin-authentication

## Overview

Generate shareable preview URLs that allow stakeholders to review content before publication. Preview pages display content and metadata in a clean, focused interface. Access can be public (anyone with link) or gated (requires login or email verification).

## Preview Types

### Public Preview
Anyone with the link can view. Best for quick shares with external stakeholders.

### Gated Preview (Login Required)
Requires authentication. Viewer must be a tenant member.

### Gated Preview (Email Allowlist)
Requires email verification. Specific emails can be granted access.

### Versioned Preview
Preview a specific version of content, not just current state.

## Database Schema

```prisma
model PreviewLink {
  id              String   @id @default(cuid())
  tenantId        String
  environmentId   String

  // Content reference
  contentType     ContentType
  contentId       String

  // Version (optional - null means current draft)
  versionNumber   Int?

  // Access control
  accessType      PreviewAccessType
  allowedEmails   String[]          // For EMAIL_ALLOWLIST type
  password        String?           // Optional password protection

  // Link details
  token           String   @unique  // Secure random token
  expiresAt       DateTime?         // Optional expiration

  // Workflow integration
  workflowStageId String?           // If tied to a workflow stage

  // Usage tracking
  viewCount       Int      @default(0)
  lastViewedAt    DateTime?

  // Metadata
  title           String?           // Custom title for the link
  message         String?           // Message shown to viewers
  createdById     String
  createdAt       DateTime @default(now())

  // Relations
  tenant          Tenant   @relation(fields: [tenantId], references: [id])
  environment     Environment @relation(fields: [environmentId], references: [id])
  createdBy       User     @relation(fields: [createdById], references: [id])
  views           PreviewView[]

  @@index([token])
  @@index([tenantId, environmentId])
  @@index([contentType, contentId])
  @@index([expiresAt])
}

model PreviewView {
  id              String   @id @default(cuid())
  previewLinkId   String

  // Viewer info
  viewerEmail     String?           // If gated/authenticated
  viewerUserId    String?           // If authenticated user
  viewerIp        String?           // For analytics

  // Feedback
  feedback        PreviewFeedback?
  feedbackComment String?

  viewedAt        DateTime @default(now())

  previewLink     PreviewLink @relation(fields: [previewLinkId], references: [id], onDelete: Cascade)
  viewerUser      User?    @relation(fields: [viewerUserId], references: [id])

  @@index([previewLinkId])
  @@index([viewerEmail])
}

enum PreviewAccessType {
  PUBLIC              // Anyone with link
  LOGIN_REQUIRED      // Must be authenticated tenant member
  EMAIL_ALLOWLIST     // Specific emails only
}

enum PreviewFeedback {
  APPROVED            // Looks good
  CHANGES_REQUESTED   // Needs work
  NEUTRAL             // No opinion
}
```

## API Endpoints

### Create Preview Link

```
POST /v2/content/{contentType}/{contentId}/preview/
```

**Request Body:**
```json
{
  "access_type": "email_allowlist",
  "allowed_emails": [
    "reviewer@client.com",
    "legal@client.com"
  ],
  "expires_in_days": 7,
  "version_number": null,
  "title": "Homepage Redesign - Review Request",
  "message": "Please review the updated homepage design and provide feedback."
}
```

**Response:**
```json
{
  "data": {
    "id": "prev_abc123",
    "preview_url": "https://cms.example.com/preview/xK9mN2pL",
    "access_type": "email_allowlist",
    "allowed_emails": ["reviewer@client.com", "legal@client.com"],
    "expires_at": "2024-01-22T00:00:00Z",
    "title": "Homepage Redesign - Review Request",
    "created_at": "2024-01-15T10:30:00Z"
  }
}
```

### List Preview Links

```
GET /v2/content/{contentType}/{contentId}/preview/
```

**Response:**
```json
{
  "data": [
    {
      "id": "prev_abc123",
      "preview_url": "https://cms.example.com/preview/xK9mN2pL",
      "access_type": "email_allowlist",
      "allowed_emails": ["reviewer@client.com"],
      "expires_at": "2024-01-22T00:00:00Z",
      "view_count": 3,
      "last_viewed_at": "2024-01-16T14:30:00Z",
      "created_at": "2024-01-15T10:30:00Z"
    }
  ]
}
```

### Get Preview Link Details

```
GET /v2/preview/{previewId}/
```

Includes view history (for link creator):

```json
{
  "data": {
    "id": "prev_abc123",
    "preview_url": "https://cms.example.com/preview/xK9mN2pL",
    "access_type": "email_allowlist",
    "allowed_emails": ["reviewer@client.com", "legal@client.com"],
    "expires_at": "2024-01-22T00:00:00Z",
    "view_count": 3,
    "views": [
      {
        "viewer_email": "reviewer@client.com",
        "viewed_at": "2024-01-16T14:30:00Z",
        "feedback": "approved",
        "feedback_comment": "Looks great!"
      },
      {
        "viewer_email": "legal@client.com",
        "viewed_at": "2024-01-16T15:00:00Z",
        "feedback": "changes_requested",
        "feedback_comment": "Please update the disclaimer text"
      }
    ]
  }
}
```

### Revoke Preview Link

```
DELETE /v2/preview/{previewId}/
```

**Response:** `204 No Content`

### Submit Feedback

```
POST /preview/{token}/feedback/
```

**Request Body:**
```json
{
  "feedback": "changes_requested",
  "comment": "The hero image needs to be higher resolution"
}
```

## Preview Page

### Public Route

```
/preview/{token}
```

This is a public route (not behind admin auth) that renders the preview page.

### Access Flow

```
1. User visits /preview/xK9mN2pL
2. System checks access_type:

   PUBLIC:
     → Render preview immediately

   LOGIN_REQUIRED:
     → Check if authenticated
     → If not, redirect to login with return URL
     → After login, verify tenant membership
     → Render preview or show "Access Denied"

   EMAIL_ALLOWLIST:
     → Show email verification form
     → User enters their email
     → If email in allowlist, send verification code
     → User enters code
     → Render preview

3. Record view in PreviewView table
4. Display content with feedback form
```

### Preview Page Layout

```
┌─────────────────────────────────────────────────────────────────┐
│ Preview: Homepage Redesign                        [CMS Logo]   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ 💬 Message from Jane Editor:                               │ │
│ │ "Please review the updated homepage design and provide     │ │
│ │  feedback by Friday."                                      │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │                                                             │ │
│ │                    CONTENT PREVIEW                          │ │
│ │                                                             │ │
│ │  Title: Welcome to Acme Corp                                │ │
│ │                                                             │ │
│ │  ┌─────────────────────────────────────────────────────┐   │ │
│ │  │                                                     │   │ │
│ │  │              [Hero Image Preview]                   │   │ │
│ │  │                                                     │   │ │
│ │  └─────────────────────────────────────────────────────┘   │ │
│ │                                                             │ │
│ │  Hero Title: Transform Your Business                        │ │
│ │  Hero Subtitle: Innovative solutions for modern...          │ │
│ │                                                             │ │
│ │  CTA Button: "Get Started" → /signup                        │ │
│ │                                                             │ │
│ │  ─────────────────────────────────────────────────────────  │ │
│ │                                                             │ │
│ │  Body Content:                                              │ │
│ │  Lorem ipsum dolor sit amet, consectetur adipiscing...      │ │
│ │                                                             │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Metadata                                                        │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │ Content Type:    Page                                       │ │
│ │ Page Type:       Landing Page                               │ │
│ │ Slug:            homepage                                   │ │
│ │ Status:          Draft                                      │ │
│ │ Locale:          en (English)                               │ │
│ │ Last Modified:   Jan 15, 2024 10:30 AM by Jane Editor      │ │
│ │ Version:         12 (viewing current draft)                 │ │
│ │                                                             │ │
│ │ Workflow:        Editorial Review                           │ │
│ │ Stage:           Editorial Review (awaiting approval)       │ │
│ │                                                             │ │
│ │ Schedule:        Publishes Feb 1, 2024 9:00 AM EST         │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Your Feedback                                                   │
│ ┌─────────────────────────────────────────────────────────────┐ │
│ │                                                             │ │
│ │ ( ) ✅ Looks Good - Approve this content                   │ │
│ │ ( ) ⚠️  Changes Needed - Request modifications             │ │
│ │ ( ) 💭 No Opinion - Just viewing                           │ │
│ │                                                             │ │
│ │ Comment (optional):                                         │ │
│ │ ┌─────────────────────────────────────────────────────────┐ │ │
│ │ │                                                         │ │ │
│ │ └─────────────────────────────────────────────────────────┘ │ │
│ │                                                             │ │
│ │                              [Submit Feedback]             │ │
│ └─────────────────────────────────────────────────────────────┘ │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│ This preview link expires Jan 22, 2024                          │
│ Link shared by Jane Editor from Acme Corp                       │
└─────────────────────────────────────────────────────────────────┘
```

### Email Verification Flow

```
┌─────────────────────────────────────────────────────────────────┐
│ Preview Access                                   [CMS Logo]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│                    Verify Your Email                            │
│                                                                 │
│   This preview requires email verification.                     │
│   Enter your email to receive an access code.                   │
│                                                                 │
│   Email:                                                        │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │ reviewer@client.com                                     │  │
│   └─────────────────────────────────────────────────────────┘  │
│                                                                 │
│                              [Send Code]                        │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘

      ↓ After code sent ↓

┌─────────────────────────────────────────────────────────────────┐
│ Preview Access                                   [CMS Logo]    │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│                    Enter Access Code                            │
│                                                                 │
│   We sent a 6-digit code to reviewer@client.com                │
│                                                                 │
│   Code:                                                         │
│   ┌─────────────────────────────────────────────────────────┐  │
│   │ [_] [_] [_] [_] [_] [_]                                 │  │
│   └─────────────────────────────────────────────────────────┘  │
│                                                                 │
│   Didn't receive it? [Resend Code]                             │
│                                                                 │
│                              [Verify]                           │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Content Rendering

### Field Type Renderers

```typescript
// src/components/preview/field-renderers.tsx

interface FieldRendererProps {
  field: {
    key: string;
    type: FieldType;
    value: any;
    label: string;
  };
}

export function FieldRenderer({ field }: FieldRendererProps) {
  switch (field.type) {
    case 'short_text':
    case 'long_text':
      return <TextFieldPreview field={field} />;

    case 'wysiwyg':
      return <WysiwygPreview field={field} />;

    case 'image':
      return <ImagePreview field={field} />;

    case 'media':
      return <MediaPreview field={field} />;

    case 'reference':
      return <ReferencePreview field={field} />;

    case 'repeater':
      return <RepeaterPreview field={field} />;

    case 'component_picker':
      return <ComponentPickerPreview field={field} />;

    case 'date':
    case 'datetime':
      return <DatePreview field={field} />;

    case 'number':
      return <NumberPreview field={field} />;

    case 'boolean':
      return <BooleanPreview field={field} />;

    case 'dropdown':
      return <DropdownPreview field={field} />;

    case 'json':
      return <JsonPreview field={field} />;

    default:
      return <GenericPreview field={field} />;
  }
}

function ImagePreview({ field }: FieldRendererProps) {
  if (!field.value) {
    return (
      <div className="border rounded p-4 bg-muted">
        <span className="text-muted-foreground">No image set</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">{field.label}</label>
      <div className="border rounded overflow-hidden">
        <img
          src={field.value}
          alt={field.label}
          className="max-w-full h-auto"
        />
      </div>
      <div className="text-xs text-muted-foreground font-mono">
        {field.value}
      </div>
    </div>
  );
}

function ReferencePreview({ field }: FieldRendererProps) {
  const ref = field.value;
  if (!ref) {
    return (
      <div className="border rounded p-4 bg-muted">
        <span className="text-muted-foreground">No reference set</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium">{field.label}</label>
      <div className="border rounded p-3 bg-blue-50">
        <div className="flex items-center gap-2">
          <Link2 className="h-4 w-4 text-blue-600" />
          <span className="font-medium">{ref.title || ref.slug}</span>
        </div>
        <div className="text-xs text-muted-foreground mt-1">
          {ref.type}: {ref.slug}
        </div>
      </div>
    </div>
  );
}
```

## Workflow Integration

### Approve from Preview

When a preview link is tied to a workflow stage, reviewers can approve/reject directly:

```typescript
// src/app/preview/[token]/page.tsx

export default async function PreviewPage({ params }: Props) {
  const preview = await getPreviewLink(params.token);

  // ... access checks ...

  const content = await getContentForPreview(preview);
  const workflow = preview.workflowStageId
    ? await getWorkflowInstance(preview.contentType, preview.contentId)
    : null;

  return (
    <PreviewLayout>
      <PreviewHeader preview={preview} />

      {preview.message && (
        <PreviewMessage message={preview.message} sender={preview.createdBy} />
      )}

      <ContentPreview content={content} />

      <MetadataPanel content={content} workflow={workflow} />

      {workflow && workflow.currentStageId === preview.workflowStageId && (
        <WorkflowActionPanel
          workflow={workflow}
          previewToken={params.token}
          canApprove={true}
        />
      )}

      {!workflow && (
        <FeedbackForm previewToken={params.token} />
      )}

      <PreviewFooter preview={preview} />
    </PreviewLayout>
  );
}
```

### Workflow Actions from Preview

```typescript
// src/app/api/preview/[token]/workflow-action/route.ts

export async function POST(
  request: Request,
  { params }: { params: { token: string } }
) {
  const preview = await getPreviewLink(params.token);
  if (!preview) {
    return Response.json({ error: 'Preview not found' }, { status: 404 });
  }

  // Verify viewer has access
  const viewer = await verifyPreviewAccess(request, preview);
  if (!viewer) {
    return Response.json({ error: 'Access denied' }, { status: 403 });
  }

  const body = await request.json();
  const { action, comment } = body;

  // Get workflow instance
  const workflow = await prisma.workflowInstance.findUnique({
    where: {
      contentType_contentId_environmentId: {
        contentType: preview.contentType,
        contentId: preview.contentId,
        environmentId: preview.environmentId,
      },
    },
  });

  if (!workflow || workflow.currentStageId !== preview.workflowStageId) {
    return Response.json(
      { error: 'Workflow stage has changed' },
      { status: 409 }
    );
  }

  // Perform workflow action
  // For external reviewers (email allowlist), we record feedback
  // but may not directly approve - depends on workflow config
  if (preview.accessType === 'EMAIL_ALLOWLIST') {
    // Record feedback
    await prisma.previewView.updateMany({
      where: {
        previewLinkId: preview.id,
        viewerEmail: viewer.email,
      },
      data: {
        feedback: action === 'approve' ? 'APPROVED' : 'CHANGES_REQUESTED',
        feedbackComment: comment,
      },
    });

    // Notify content owner
    await notifyFeedbackReceived(preview, viewer, action, comment);

    return Response.json({ status: 'feedback_recorded' });
  }

  // For authenticated tenant members, perform actual workflow action
  if (preview.accessType === 'LOGIN_REQUIRED' && viewer.userId) {
    await workflowService.performAction(
      preview.contentType,
      preview.contentId,
      action,
      viewer.userId,
      comment
    );

    return Response.json({ status: 'action_performed' });
  }

  return Response.json({ error: 'Cannot perform action' }, { status: 400 });
}
```

## Admin UI Integration

### Share Preview Dialog

```
┌─────────────────────────────────────────────────────────────────┐
│ Share Preview                                          [×]     │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ Content: Homepage Redesign (Draft v12)                          │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Access Type                                                     │
│                                                                 │
│ ( ) Public - Anyone with the link can view                     │
│ ( ) Login Required - Must be a tenant member                   │
│ (•) Email Allowlist - Specific people only                     │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Allowed Emails                                                  │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ reviewer@client.com                               [×]       ││
│ │ legal@client.com                                  [×]       ││
│ └─────────────────────────────────────────────────────────────┘│
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Add email...                                                ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Options                                                         │
│                                                                 │
│ Expires in: [7 days ▾]                                         │
│                                                                 │
│ ☐ Preview specific version: [Current Draft ▾]                  │
│                                                                 │
│ ☐ Link to workflow stage (enable approve/reject from preview)  │
│                                                                 │
│ ─────────────────────────────────────────────────────────────── │
│                                                                 │
│ Message to Viewers (optional)                                   │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ Please review the updated homepage design and provide       ││
│ │ feedback by Friday.                                         ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│                            [Cancel]  [Create Preview Link]     │
└─────────────────────────────────────────────────────────────────┘
```

### Preview Links List

```
┌─────────────────────────────────────────────────────────────────┐
│ Preview Links                                   [+ New Preview] │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 📧 Homepage Redesign Review                                 ││
│ │ Access: Email Allowlist (2 emails)                          ││
│ │ Views: 3 | Last viewed: 2 hours ago                         ││
│ │ Expires: Jan 22, 2024                                       ││
│ │ Feedback: ✅ 1 Approved  ⚠️ 1 Changes Requested             ││
│ │                                                             ││
│ │ [Copy Link]  [View Feedback]  [Revoke]                      ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔓 Quick Share                                              ││
│ │ Access: Public                                              ││
│ │ Views: 12 | Last viewed: 5 min ago                          ││
│ │ Expires: Jan 18, 2024 ⚠️ Expiring soon                      ││
│ │                                                             ││
│ │ [Copy Link]  [Extend]  [Revoke]                             ││
│ └─────────────────────────────────────────────────────────────┘│
│                                                                 │
│ ┌─────────────────────────────────────────────────────────────┐│
│ │ 🔒 Internal Review                                          ││
│ │ Access: Login Required                                      ││
│ │ Views: 5                                                    ││
│ │ Expired: Jan 10, 2024                                       ││
│ │                                                             ││
│ │ [Delete]                                                    ││
│ └─────────────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────────────┘
```

## Email Notifications

### Preview Link Shared

```
Subject: [Preview] Homepage Redesign - Review Requested

Hi,

Jane Editor has shared a content preview with you:

**Homepage Redesign**

Message:
"Please review the updated homepage design and provide feedback by Friday."

[View Preview](https://cms.example.com/preview/xK9mN2pL)

This link expires on January 22, 2024.

---
You're receiving this because your email was added to an access list.
```

### Feedback Received

```
Subject: [Feedback] Changes requested on Homepage Redesign

Hi Jane,

legal@client.com has provided feedback on your preview:

**Homepage Redesign**

Feedback: ⚠️ Changes Requested

Comment:
"Please update the disclaimer text in the footer section"

[View Content](https://cms.example.com/t/acme/e/dev/content/pages/landing/homepage)

---
Preview: "Homepage Redesign Review"
Total feedback: 1 Approved, 1 Changes Requested
```

## Security Considerations

### Token Generation

```typescript
function generatePreviewToken(): string {
  // 8 characters, URL-safe, ~48 bits of entropy
  return nanoid(8);
}
```

### Rate Limiting

- Email verification: Max 3 codes per email per hour
- Preview views: Max 100 views per link per hour
- Feedback submission: Max 10 per viewer per link

### Expiration

- Default: 7 days
- Maximum: 30 days
- Links are soft-deleted after expiration (for audit trail)

## Permissions

| Action | Owner | Admin | Editor | Viewer |
|--------|-------|-------|--------|--------|
| Create preview link | ✓ | ✓ | ✓ | ✗ |
| View own preview links | ✓ | ✓ | ✓ | ✗ |
| View all preview links | ✓ | ✓ | ✗ | ✗ |
| Revoke any preview link | ✓ | ✓ | ✗ | ✗ |
| Revoke own preview link | ✓ | ✓ | ✓ | ✗ |

## Deliverables

1. PreviewLink database model
2. PreviewView database model
3. Preview link CRUD API endpoints
4. Preview page route and components
5. Email verification flow
6. Field type renderers for preview
7. Feedback submission
8. Workflow integration (approve from preview)
9. Share preview dialog in Admin UI
10. Preview links list in Admin UI
11. Email notifications
12. Test suite

## Acceptance Criteria

- [ ] Public preview links work without authentication
- [ ] Login-required links redirect to login
- [ ] Email allowlist requires verification
- [ ] Preview shows content in clean, readable format
- [ ] All field types render appropriately
- [ ] Metadata panel shows status, schedule, workflow info
- [ ] Feedback can be submitted from preview
- [ ] Workflow actions available when tied to stage
- [ ] View tracking records all access
- [ ] Links expire as configured
- [ ] Email notifications sent on share and feedback
- [ ] Expired links show appropriate message
- [ ] Revoked links return 404
