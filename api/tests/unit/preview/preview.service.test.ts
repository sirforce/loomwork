import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PreviewService } from '../../../src/modules/preview/preview.service.js';

// Mock prisma
vi.mock('../../../src/shared/database/client.js', () => ({
  prisma: {
    previewLink: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    previewView: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    previewVerificationCode: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
    page: {
      findUnique: vi.fn(),
    },
    post: {
      findUnique: vi.fn(),
    },
    collectionItem: {
      findUnique: vi.fn(),
    },
    user: {
      findFirst: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

// Mock crypto
vi.mock('crypto', () => ({
  default: {
    randomBytes: vi.fn(() => ({
      toString: vi.fn(() => 'abc12345'),
    })),
  },
}));

import { prisma } from '../../../src/shared/database/client.js';

describe('PreviewService', () => {
  let service: PreviewService;

  const mockUser = {
    id: 'user-1',
    name: 'John Doe',
    email: 'john@example.com',
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new PreviewService();
  });

  describe('createPreviewLink', () => {
    it('creates a public preview link', async () => {
      vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: 'page-1' } as never);
      vi.mocked(prisma.previewLink.create).mockResolvedValue({
        id: 'prev-1',
        token: 'abc12345',
        accessType: 'PUBLIC',
        allowedEmails: [],
        expiresAt: new Date('2024-02-01'),
        versionNumber: null,
        workflowStageId: null,
        title: 'Preview Title',
        message: 'Please review',
        viewCount: 0,
        lastViewedAt: null,
        createdAt: new Date(),
        createdBy: mockUser,
      } as never);

      const result = await service.createPreviewLink('org-1', 'PAGE', 'page-1', 'user-1', {
        access_type: 'public',
        title: 'Preview Title',
        message: 'Please review',
      });

      expect(result.id).toBe('prev-1');
      expect(result.access_type).toBe('public');
      expect(result.preview_url).toContain('abc12345');
      expect(prisma.previewLink.create).toHaveBeenCalled();
    });

    it('creates an email allowlist preview link', async () => {
      vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: 'page-1' } as never);
      vi.mocked(prisma.previewLink.create).mockResolvedValue({
        id: 'prev-2',
        token: 'abc12345',
        accessType: 'EMAIL_ALLOWLIST',
        allowedEmails: ['reviewer@client.com', 'legal@client.com'],
        expiresAt: new Date('2024-02-01'),
        versionNumber: null,
        workflowStageId: null,
        title: null,
        message: null,
        viewCount: 0,
        lastViewedAt: null,
        createdAt: new Date(),
        createdBy: mockUser,
      } as never);

      const result = await service.createPreviewLink('org-1', 'PAGE', 'page-1', 'user-1', {
        access_type: 'email_allowlist',
        allowed_emails: ['reviewer@client.com', 'legal@client.com'],
      });

      expect(result.access_type).toBe('email_allowlist');
      expect(result.allowed_emails).toHaveLength(2);
    });

    it('throws error when email_allowlist without emails', async () => {
      vi.mocked(prisma.page.findUnique).mockResolvedValue({ id: 'page-1' } as never);

      await expect(
        service.createPreviewLink('org-1', 'PAGE', 'page-1', 'user-1', {
          access_type: 'email_allowlist',
        })
      ).rejects.toThrow('allowed_emails required');
    });

    it('throws error when content not found', async () => {
      vi.mocked(prisma.page.findUnique).mockResolvedValue(null);

      await expect(
        service.createPreviewLink('org-1', 'PAGE', 'nonexistent', 'user-1', {
          access_type: 'public',
        })
      ).rejects.toThrow('Content not found');
    });
  });

  describe('getPreviewLink', () => {
    it('returns a preview link with views', async () => {
      vi.mocked(prisma.previewLink.findFirst).mockResolvedValue({
        id: 'prev-1',
        token: 'abc12345',
        accessType: 'PUBLIC',
        allowedEmails: [],
        expiresAt: new Date('2024-02-01'),
        versionNumber: null,
        workflowStageId: null,
        title: 'Preview',
        message: null,
        viewCount: 5,
        lastViewedAt: new Date(),
        createdAt: new Date(),
        createdBy: mockUser,
        views: [
          {
            viewerEmail: 'viewer@example.com',
            viewerUser: null,
            viewedAt: new Date(),
            feedback: 'APPROVED',
            feedbackComment: 'Looks good!',
          },
        ],
      } as never);

      const result = await service.getPreviewLink('org-1', 'prev-1');

      expect(result).not.toBeNull();
      expect(result!.id).toBe('prev-1');
      expect(result!.views).toHaveLength(1);
      expect(result!.views[0].feedback).toBe('approved');
    });

    it('returns null when preview link not found', async () => {
      vi.mocked(prisma.previewLink.findFirst).mockResolvedValue(null);

      const result = await service.getPreviewLink('org-1', 'nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('getPreviewLinkByToken', () => {
    it('returns preview link by token', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        token: 'abc12345',
        accessType: 'PUBLIC',
        allowedEmails: [],
        expiresAt: new Date(Date.now() + 86400000), // Tomorrow
        versionNumber: null,
        workflowStageId: null,
        title: 'Preview',
        message: 'Please review',
        viewCount: 0,
        lastViewedAt: null,
        createdAt: new Date(),
        organizationId: 'org-1',
        contentType: 'PAGE',
        contentId: 'page-1',
        createdBy: mockUser,
      } as never);

      const result = await service.getPreviewLinkByToken('abc12345');

      expect(result).not.toBeNull();
      expect(result!.accessType).toBe('PUBLIC');
      expect(result!.title).toBe('Preview');
    });

    it('returns null for expired link', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        token: 'abc12345',
        accessType: 'PUBLIC',
        expiresAt: new Date(Date.now() - 86400000), // Yesterday
        createdBy: mockUser,
      } as never);

      const result = await service.getPreviewLinkByToken('abc12345');

      expect(result).toBeNull();
    });

    it('returns null when not found', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue(null);

      const result = await service.getPreviewLinkByToken('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('listPreviewLinks', () => {
    it('lists preview links for content', async () => {
      vi.mocked(prisma.previewLink.findMany).mockResolvedValue([
        {
          id: 'prev-1',
          token: 'token1',
          accessType: 'PUBLIC',
          allowedEmails: [],
          expiresAt: new Date('2024-02-01'),
          versionNumber: null,
          workflowStageId: null,
          title: null,
          message: null,
          viewCount: 3,
          lastViewedAt: new Date(),
          createdAt: new Date(),
          createdBy: mockUser,
        },
        {
          id: 'prev-2',
          token: 'token2',
          accessType: 'EMAIL_ALLOWLIST',
          allowedEmails: ['test@example.com'],
          expiresAt: new Date('2024-02-15'),
          versionNumber: 1,
          workflowStageId: null,
          title: 'Review',
          message: null,
          viewCount: 0,
          lastViewedAt: null,
          createdAt: new Date(),
          createdBy: mockUser,
        },
      ] as never);

      const result = await service.listPreviewLinks('org-1', 'PAGE', 'page-1');

      expect(result).toHaveLength(2);
      expect(result[0].id).toBe('prev-1');
      expect(result[1].access_type).toBe('email_allowlist');
    });
  });

  describe('deletePreviewLink', () => {
    it('deletes a preview link', async () => {
      vi.mocked(prisma.previewLink.findFirst).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.previewLink.delete).mockResolvedValue({} as never);

      await service.deletePreviewLink('org-1', 'prev-1');

      expect(prisma.previewLink.delete).toHaveBeenCalledWith({
        where: { id: 'prev-1' },
      });
    });

    it('throws error when preview link not found', async () => {
      vi.mocked(prisma.previewLink.findFirst).mockResolvedValue(null);

      await expect(service.deletePreviewLink('org-1', 'nonexistent')).rejects.toThrow(
        'not found'
      );
    });
  });

  describe('checkAccess', () => {
    it('allows public access', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'PUBLIC',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: [],
      } as never);

      const result = await service.checkAccess('token123');

      expect(result.allowed).toBe(true);
    });

    it('denies access for expired link', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'PUBLIC',
        expiresAt: new Date(Date.now() - 86400000),
        organizationId: 'org-1',
      } as never);

      const result = await service.checkAccess('token123');

      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('expired');
    });

    it('requires login for login_required access', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'LOGIN_REQUIRED',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: [],
      } as never);

      const result = await service.checkAccess('token123');

      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Login required');
    });

    it('allows login_required with valid user', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'LOGIN_REQUIRED',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: [],
      } as never);
      vi.mocked(prisma.user.findFirst).mockResolvedValue({
        id: 'user-1',
        organizationId: 'org-1',
        isActive: true,
      } as never);

      const result = await service.checkAccess('token123', undefined, 'user-1');

      expect(result.allowed).toBe(true);
    });

    it('requires verification for email_allowlist', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'EMAIL_ALLOWLIST',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: ['allowed@example.com'],
      } as never);

      const result = await service.checkAccess('token123');

      expect(result.allowed).toBe(false);
      expect(result.requiresVerification).toBe(true);
    });

    it('denies email not in allowlist', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'EMAIL_ALLOWLIST',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: ['allowed@example.com'],
      } as never);

      const result = await service.checkAccess('token123', 'notallowed@example.com');

      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('not in allowlist');
    });

    it('allows verified email in allowlist', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'EMAIL_ALLOWLIST',
        expiresAt: new Date(Date.now() + 86400000),
        organizationId: 'org-1',
        allowedEmails: ['allowed@example.com'],
      } as never);
      vi.mocked(prisma.previewVerificationCode.findFirst).mockResolvedValue({
        id: 'code-1',
        usedAt: new Date(),
      } as never);

      const result = await service.checkAccess('token123', 'allowed@example.com');

      expect(result.allowed).toBe(true);
    });
  });

  describe('sendVerificationCode', () => {
    it('sends verification code for allowed email', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'EMAIL_ALLOWLIST',
        allowedEmails: ['test@example.com'],
      } as never);
      vi.mocked(prisma.previewVerificationCode.deleteMany).mockResolvedValue({
        count: 0,
      } as never);
      vi.mocked(prisma.previewVerificationCode.create).mockResolvedValue({} as never);

      await service.sendVerificationCode('token123', 'test@example.com');

      expect(prisma.previewVerificationCode.create).toHaveBeenCalled();
    });

    it('throws error for email not in allowlist', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'EMAIL_ALLOWLIST',
        allowedEmails: ['other@example.com'],
      } as never);

      await expect(
        service.sendVerificationCode('token123', 'notallowed@example.com')
      ).rejects.toThrow('not in allowlist');
    });

    it('throws error for non-email-allowlist preview', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        accessType: 'PUBLIC',
        allowedEmails: [],
      } as never);

      await expect(service.sendVerificationCode('token123', 'test@example.com')).rejects.toThrow(
        'not required'
      );
    });
  });

  describe('verifyCode', () => {
    it('returns true for valid code', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.previewVerificationCode.findFirst).mockResolvedValue({
        id: 'code-1',
        code: '123456',
      } as never);
      vi.mocked(prisma.previewVerificationCode.update).mockResolvedValue({} as never);

      const result = await service.verifyCode('token123', 'test@example.com', '123456');

      expect(result).toBe(true);
      expect(prisma.previewVerificationCode.update).toHaveBeenCalledWith({
        where: { id: 'code-1' },
        data: { usedAt: expect.any(Date) },
      });
    });

    it('returns false for invalid code', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.previewVerificationCode.findFirst).mockResolvedValue(null);

      const result = await service.verifyCode('token123', 'test@example.com', 'wrong');

      expect(result).toBe(false);
    });
  });

  describe('recordView', () => {
    it('records a view and updates count', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.$transaction).mockResolvedValue([{}, {}] as never);

      await service.recordView('token123', 'viewer@example.com', 'user-1', '192.168.1.1');

      expect(prisma.$transaction).toHaveBeenCalled();
    });

    it('does nothing when preview not found', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue(null);

      await service.recordView('nonexistent', 'viewer@example.com');

      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  describe('submitFeedback', () => {
    it('updates existing view with feedback', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.previewView.findFirst).mockResolvedValue({
        id: 'view-1',
      } as never);
      vi.mocked(prisma.previewView.update).mockResolvedValue({} as never);

      await service.submitFeedback('token123', 'viewer@example.com', undefined, {
        feedback: 'approved',
        comment: 'Looks great!',
      });

      expect(prisma.previewView.update).toHaveBeenCalledWith({
        where: { id: 'view-1' },
        data: {
          feedback: 'APPROVED',
          feedbackComment: 'Looks great!',
        },
      });
    });

    it('creates new view with feedback when none exists', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
      } as never);
      vi.mocked(prisma.previewView.findFirst).mockResolvedValue(null);
      vi.mocked(prisma.previewView.create).mockResolvedValue({} as never);

      await service.submitFeedback('token123', 'viewer@example.com', undefined, {
        feedback: 'changes_requested',
        comment: 'Need updates',
      });

      expect(prisma.previewView.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          feedback: 'CHANGES_REQUESTED',
          feedbackComment: 'Need updates',
        }),
      });
    });

    it('throws error when preview not found', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue(null);

      await expect(
        service.submitFeedback('nonexistent', 'viewer@example.com', undefined, {
          feedback: 'approved',
        })
      ).rejects.toThrow('not found');
    });
  });

  describe('getPreviewContent', () => {
    it('returns page content for preview', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        token: 'abc12345',
        contentType: 'PAGE',
        contentId: 'page-1',
        versionNumber: null,
        title: 'Preview',
        message: 'Review this',
        expiresAt: new Date(Date.now() + 86400000),
        accessType: 'PUBLIC',
        allowedEmails: [],
        workflowStageId: null,
        viewCount: 0,
        lastViewedAt: null,
        createdAt: new Date(),
        organizationId: 'org-1',
        createdBy: mockUser,
      } as never);
      vi.mocked(prisma.page.findUnique).mockResolvedValue({
        id: 'page-1',
        slug: 'homepage',
        status: 'DRAFT',
        pageType: { name: 'Landing Page' },
        versions: [
          {
            versionNumber: 1,
            title: 'Homepage',
            locale: 'en',
            fields: { hero_title: 'Welcome' },
            createdAt: new Date(),
          },
        ],
      } as never);

      const result = await service.getPreviewContent('abc12345');

      expect(result).not.toBeNull();
      expect(result!.title).toBe('Homepage');
      expect(result!.content_type).toBe('page');
      expect(result!.fields).toHaveProperty('hero_title', 'Welcome');
    });

    it('returns null for expired preview', async () => {
      vi.mocked(prisma.previewLink.findUnique).mockResolvedValue({
        id: 'prev-1',
        expiresAt: new Date(Date.now() - 86400000),
        createdBy: mockUser,
      } as never);

      const result = await service.getPreviewContent('expired');

      expect(result).toBeNull();
    });
  });
});
