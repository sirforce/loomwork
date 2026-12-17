import { describe, it, expect, vi, beforeEach } from 'vitest';
import { WorkflowService } from '../../../src/modules/workflow/workflow.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    workflowDefinition: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      delete: vi.fn(),
    },
    workflowInstance: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    workflowHistory: {
      create: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
    page: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    post: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    collectionItem: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('WorkflowService', () => {
  let service: WorkflowService;

  const mockStages = [
    {
      id: 'draft',
      name: 'Draft',
      order: 0,
      assignableRoles: ['EDITOR', 'ADMIN', 'OWNER'],
      actions: [{ action: 'SUBMIT', nextStageId: 'review', label: 'Submit for Review' }],
      canSkip: false,
      requireComment: false,
      notifyOnEntry: false,
      notifyAssignees: false,
      isFinal: false,
    },
    {
      id: 'review',
      name: 'Review',
      order: 1,
      assignableRoles: ['ADMIN', 'OWNER'],
      autoAssignRole: 'ADMIN',
      actions: [
        { action: 'APPROVE', nextStageId: null, label: 'Approve' },
        { action: 'REQUEST_CHANGES', nextStageId: 'draft', label: 'Request Changes', requireComment: true },
        { action: 'REJECT', label: 'Reject', requireComment: true },
      ],
      canSkip: false,
      requireComment: false,
      notifyOnEntry: true,
      notifyAssignees: true,
      isFinal: true,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    service = new WorkflowService();
  });

  describe('createWorkflow', () => {
    it('creates a workflow definition', async () => {
      vi.mocked(prisma.workflowDefinition.create).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        name: 'Editorial Review',
        description: 'Standard review process',
        contentTypes: ['PAGE', 'POST'],
        isDefault: true,
        isActive: true,
        stages: mockStages,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      vi.mocked(prisma.workflowDefinition.updateMany).mockResolvedValue({ count: 0 });

      const result = await service.createWorkflow('org-1', {
        name: 'Editorial Review',
        description: 'Standard review process',
        content_types: ['page', 'post'],
        is_default: true,
        stages: [
          {
            id: 'draft',
            name: 'Draft',
            order: 0,
            assignable_roles: ['EDITOR', 'ADMIN', 'OWNER'],
            actions: [{ action: 'SUBMIT', next_stage_id: 'review', label: 'Submit for Review' }],
            can_skip: false,
            is_final: false,
          },
          {
            id: 'review',
            name: 'Review',
            order: 1,
            assignable_roles: ['ADMIN', 'OWNER'],
            auto_assign_role: 'ADMIN',
            actions: [
              { action: 'APPROVE' },
              { action: 'REQUEST_CHANGES', next_stage_id: 'draft', require_comment: true },
              { action: 'REJECT', require_comment: true },
            ],
            notify_on_entry: true,
            notify_assignees: true,
            is_final: true,
          },
        ],
      });

      expect(result.id).toBe('wf-1');
      expect(result.name).toBe('Editorial Review');
      expect(result.is_default).toBe(true);
      expect(result.stages).toHaveLength(2);
      expect(prisma.workflowDefinition.create).toHaveBeenCalled();
    });

    it('throws error when no stages provided', async () => {
      await expect(
        service.createWorkflow('org-1', {
          name: 'Empty Workflow',
          content_types: ['page'],
          stages: [],
        })
      ).rejects.toThrow('At least one stage is required');
    });

    it('unsets other defaults when creating a default workflow', async () => {
      vi.mocked(prisma.workflowDefinition.updateMany).mockResolvedValue({ count: 1 });
      vi.mocked(prisma.workflowDefinition.create).mockResolvedValue({
        id: 'wf-2',
        organizationId: 'org-1',
        name: 'New Default',
        description: null,
        contentTypes: ['PAGE'],
        isDefault: true,
        isActive: true,
        stages: mockStages,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      await service.createWorkflow('org-1', {
        name: 'New Default',
        content_types: ['page'],
        is_default: true,
        stages: [
          {
            id: 'draft',
            name: 'Draft',
            order: 0,
            assignable_roles: ['EDITOR'],
            actions: [{ action: 'SUBMIT', next_stage_id: 'review' }],
          },
          {
            id: 'review',
            name: 'Review',
            order: 1,
            assignable_roles: ['ADMIN'],
            actions: [{ action: 'APPROVE' }],
            is_final: true,
          },
        ],
      });

      expect(prisma.workflowDefinition.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          organizationId: 'org-1',
          isDefault: true,
        }),
        data: { isDefault: false },
      });
    });
  });

  describe('getWorkflow', () => {
    it('returns a workflow when found', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        name: 'Editorial Review',
        description: 'Standard review',
        contentTypes: ['PAGE'],
        isDefault: true,
        isActive: true,
        stages: mockStages,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.getWorkflow('org-1', 'wf-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('wf-1');
      expect(result!.name).toBe('Editorial Review');
    });

    it('returns null when workflow not found', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue(null);

      const result = await service.getWorkflow('org-1', 'wf-nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('listWorkflows', () => {
    it('lists all workflows for organization', async () => {
      vi.mocked(prisma.workflowDefinition.findMany).mockResolvedValue([
        {
          id: 'wf-1',
          organizationId: 'org-1',
          name: 'Editorial',
          description: null,
          contentTypes: ['PAGE'],
          isDefault: true,
          isActive: true,
          stages: mockStages,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        {
          id: 'wf-2',
          organizationId: 'org-1',
          name: 'Quick Review',
          description: null,
          contentTypes: ['POST'],
          isDefault: false,
          isActive: true,
          stages: mockStages,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ] as never);

      const result = await service.listWorkflows('org-1');

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Editorial');
    });

    it('filters by content type', async () => {
      vi.mocked(prisma.workflowDefinition.findMany).mockResolvedValue([]);

      await service.listWorkflows('org-1', { contentType: 'PAGE' });

      expect(prisma.workflowDefinition.findMany).toHaveBeenCalledWith({
        where: expect.objectContaining({
          contentTypes: { has: 'PAGE' },
        }),
        orderBy: { name: 'asc' },
      });
    });
  });

  describe('updateWorkflow', () => {
    it('updates a workflow', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        name: 'Old Name',
        description: null,
        contentTypes: ['PAGE'],
        isDefault: false,
        isActive: true,
        stages: mockStages,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      vi.mocked(prisma.workflowDefinition.update).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        name: 'New Name',
        description: 'Updated description',
        contentTypes: ['PAGE'],
        isDefault: false,
        isActive: true,
        stages: mockStages,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never);

      const result = await service.updateWorkflow('org-1', 'wf-1', {
        name: 'New Name',
        description: 'Updated description',
      });

      expect(result.name).toBe('New Name');
      expect(result.description).toBe('Updated description');
    });

    it('throws error when workflow not found', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue(null);

      await expect(
        service.updateWorkflow('org-1', 'wf-nonexistent', { name: 'New Name' })
      ).rejects.toThrow('not found');
    });
  });

  describe('deleteWorkflow', () => {
    it('deletes a workflow without active instances', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        instances: [],
      } as never);

      vi.mocked(prisma.workflowDefinition.delete).mockResolvedValue({} as never);

      await service.deleteWorkflow('org-1', 'wf-1');

      expect(prisma.workflowDefinition.delete).toHaveBeenCalledWith({
        where: { id: 'wf-1' },
      });
    });

    it('throws error when workflow has active instances', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue({
        id: 'wf-1',
        organizationId: 'org-1',
        instances: [{ id: 'inst-1' }],
      } as never);

      await expect(service.deleteWorkflow('org-1', 'wf-1')).rejects.toThrow(
        'Cannot delete workflow with active instances'
      );
    });

    it('throws error when workflow not found', async () => {
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue(null);

      await expect(service.deleteWorkflow('org-1', 'wf-nonexistent')).rejects.toThrow(
        'not found'
      );
    });
  });

  describe('startWorkflow', () => {
    it('starts a workflow for content', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue({
        id: 'wf-1',
        name: 'Editorial',
        stages: mockStages,
        isActive: true,
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'ADMIN',
      } as never);
      vi.mocked(prisma.workflowInstance.create).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-1',
        workflowId: 'wf-1',
        currentStageId: 'draft',
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        workflow: { id: 'wf-1', name: 'Editorial' },
        assignedTo: null,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);

      const result = await service.startWorkflow('org-1', 'PAGE', 'page-1', 'user-1', {});

      expect(result.id).toBe('inst-1');
      expect(result.status).toBe('in_progress');
      expect(result.current_stage.id).toBe('draft');
    });

    it('throws error when content already has active workflow', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        status: 'IN_PROGRESS',
      } as never);

      await expect(
        service.startWorkflow('org-1', 'PAGE', 'page-1', 'user-1', {})
      ).rejects.toThrow('Content already has an active workflow');
    });

    it('throws error when no workflow found', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.workflowDefinition.findFirst).mockResolvedValue(null);

      await expect(
        service.startWorkflow('org-1', 'PAGE', 'page-1', 'user-1', {})
      ).rejects.toThrow('No workflow found for this content type');
    });
  });

  describe('getWorkflowStatus', () => {
    it('returns workflow status when found', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-1',
        workflowId: 'wf-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
        assignedTo: { id: 'user-1', name: 'John Doe', email: 'john@example.com' },
        history: [
          {
            fromStageId: 'draft',
            toStageId: 'review',
            action: 'SUBMIT',
            actor: { id: 'user-2', name: 'Jane' },
            comment: null,
            createdAt: new Date(),
          },
        ],
      } as never);

      const result = await service.getWorkflowStatus('org-1', 'PAGE', 'page-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('inst-1');
      expect(result!.current_stage.name).toBe('Review');
      expect(result!.assigned_to?.name).toBe('John Doe');
      expect(result!.history).toHaveLength(1);
    });

    it('returns null when no workflow found', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue(null);

      const result = await service.getWorkflowStatus('org-1', 'PAGE', 'page-1');

      expect(result).toBeNull();
    });
  });

  describe('performAction', () => {
    it('submits content for review', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'draft',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'EDITOR',
        organizationId: 'org-1',
        isActive: true,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);
      vi.mocked(prisma.workflowInstance.update).mockResolvedValue({
        id: 'inst-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
      } as never);

      const result = await service.performAction('org-1', 'PAGE', 'page-1', 'user-1', {
        action: 'submit',
      });

      expect(result.action_taken).toBe('submit');
      expect(result.current_stage?.id).toBe('review');
    });

    it('approves content at final stage', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        contentType: 'PAGE',
        contentId: 'page-1',
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'ADMIN',
        organizationId: 'org-1',
        isActive: true,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);
      vi.mocked(prisma.page.update).mockResolvedValue({} as never);
      vi.mocked(prisma.workflowInstance.update).mockResolvedValue({
        id: 'inst-1',
        currentStageId: 'review',
        status: 'APPROVED',
      } as never);

      const result = await service.performAction('org-1', 'PAGE', 'page-1', 'user-1', {
        action: 'approve',
      });

      expect(result.status).toBe('approved');
      expect(prisma.page.update).toHaveBeenCalledWith({
        where: { id: 'page-1' },
        data: expect.objectContaining({ status: 'PUBLISHED' }),
      });
    });

    it('rejects content', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'ADMIN',
        organizationId: 'org-1',
        isActive: true,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);
      vi.mocked(prisma.workflowInstance.update).mockResolvedValue({
        id: 'inst-1',
        currentStageId: 'review',
        status: 'REJECTED',
      } as never);

      const result = await service.performAction('org-1', 'PAGE', 'page-1', 'user-1', {
        action: 'reject',
        comment: 'Content not suitable',
      });

      expect(result.status).toBe('rejected');
    });

    it('throws error when no active workflow', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue(null);

      await expect(
        service.performAction('org-1', 'PAGE', 'page-1', 'user-1', { action: 'approve' })
      ).rejects.toThrow('No active workflow for this content');
    });

    it('throws error when action not available', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'draft',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'EDITOR',
        organizationId: 'org-1',
        isActive: true,
      } as never);

      await expect(
        service.performAction('org-1', 'PAGE', 'page-1', 'user-1', { action: 'approve' })
      ).rejects.toThrow("Action 'approve' not available at this stage");
    });

    it('throws error when comment required but not provided', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'ADMIN',
        organizationId: 'org-1',
        isActive: true,
      } as never);

      await expect(
        service.performAction('org-1', 'PAGE', 'page-1', 'user-1', { action: 'request_changes' })
      ).rejects.toThrow('Comment required for this action');
    });
  });

  describe('reassign', () => {
    it('reassigns workflow to different user', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-2',
        name: 'Jane Doe',
        email: 'jane@example.com',
        organizationId: 'org-1',
        isActive: true,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);
      vi.mocked(prisma.workflowInstance.update).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
        assignedTo: { id: 'user-2', name: 'Jane Doe', email: 'jane@example.com' },
        history: [],
      } as never);

      const result = await service.reassign('org-1', 'PAGE', 'page-1', 'user-1', {
        assign_to_user_id: 'user-2',
        comment: 'Please take over',
      });

      expect(result.assigned_to?.id).toBe('user-2');
      expect(prisma.workflowHistory.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          action: 'REASSIGN',
          comment: 'Please take over',
        }),
      });
    });

    it('throws error when target user not found', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        status: 'IN_PROGRESS',
        workflow: { id: 'wf-1', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue(null);

      await expect(
        service.reassign('org-1', 'PAGE', 'page-1', 'user-1', {
          assign_to_user_id: 'nonexistent',
        })
      ).rejects.toThrow('User not found');
    });
  });

  describe('cancelWorkflow', () => {
    it('cancels an active workflow', async () => {
      vi.mocked(prisma.workflowInstance.findFirst).mockResolvedValue({
        id: 'inst-1',
        organizationId: 'org-1',
        currentStageId: 'review',
        status: 'IN_PROGRESS',
        assignedToId: null,
        assignedToRole: null,
        workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        role: 'OWNER',
        organizationId: 'org-1',
        isActive: true,
      } as never);
      vi.mocked(prisma.workflowHistory.create).mockResolvedValue({} as never);
      vi.mocked(prisma.workflowInstance.update).mockResolvedValue({
        id: 'inst-1',
        currentStageId: 'review',
        status: 'CANCELLED',
      } as never);

      const result = await service.cancelWorkflow(
        'org-1',
        'PAGE',
        'page-1',
        'user-1',
        'Content no longer needed'
      );

      expect(result.status).toBe('cancelled');
    });
  });

  describe('getMyAssignments', () => {
    it('returns assignments for user', async () => {
      vi.mocked(prisma.workflowInstance.findMany).mockResolvedValue([
        {
          id: 'inst-1',
          organizationId: 'org-1',
          contentType: 'PAGE',
          contentId: 'page-1',
          currentStageId: 'review',
          status: 'IN_PROGRESS',
          startedAt: new Date(),
          workflow: { id: 'wf-1', name: 'Editorial', stages: mockStages },
        },
      ] as never);
      vi.mocked(prisma.workflowInstance.count).mockResolvedValue(1);
      vi.mocked(prisma.page.findUnique).mockResolvedValue({
        id: 'page-1',
        slug: 'homepage',
        versions: [{ title: 'Homepage' }],
      } as never);

      const result = await service.getMyAssignments('org-1', 'user-1', {});

      expect(result.assignments).toHaveLength(1);
      expect(result.assignments[0].content.title).toBe('Homepage');
      expect(result.total).toBe(1);
    });

    it('filters by status', async () => {
      vi.mocked(prisma.workflowInstance.findMany).mockResolvedValue([]);
      vi.mocked(prisma.workflowInstance.count).mockResolvedValue(0);

      await service.getMyAssignments('org-1', 'user-1', { status: 'APPROVED' });

      expect(prisma.workflowInstance.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            status: 'APPROVED',
          }),
        })
      );
    });
  });
});
