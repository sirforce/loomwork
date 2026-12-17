# Integration Testing & Validation Plan

This document outlines the plan for validating the CMS platform through integration testing, full-stack runs, and gap analysis.

## Current State Summary

- **All 37 specs implemented** (001-037)
- **726 unit/integration tests passing**
- **API modules**: pages, collections, posts, media, webhooks, feeds, versions, scheduling, workflow, preview, bulk, monitoring
- **Admin UI**: Next.js with auth, multi-tenant, content editors, audit logs, backups

---

## Phase 1: Environment Setup

### 1.1 Docker Services
Start all infrastructure services:

```bash
# Start databases and Redis
docker-compose up -d

# Verify services are running
docker-compose ps
```

Expected services:
- `postgres-content` (port 5480) - CMS content database
- `postgres-admin` (port 5481) - Admin UI database
- `redis` (port 6380) - Job queues and caching

### 1.2 Database Migrations

```bash
# Run content DB migrations
pnpm --filter api prisma migrate deploy

# Run admin DB migrations
pnpm --filter admin prisma migrate deploy

# Seed demo data
pnpm --filter api prisma db seed
```

### 1.3 Environment Variables

Create local environment files:

```bash
# Copy examples
cp api/.env.example api/.env.local
cp admin/.env.example admin/.env.local
```

**Required variables to configure:**
- [ ] `JWT_SECRET` - Generate with `openssl rand -base64 32`
- [ ] `BETTER_AUTH_SECRET` - Generate with `openssl rand -base64 32`
- [ ] R2 storage credentials (optional for media tests)
- [ ] Google OAuth credentials (optional for OAuth tests)

### 1.4 Start Applications

```bash
# Terminal 1: Start CMS API
pnpm --filter api dev

# Terminal 2: Start Admin UI
pnpm --filter admin dev

# Terminal 3: Start background workers
pnpm --filter api dev:worker
```

**Endpoints:**
- CMS API: http://localhost:3800 (or configured port)
- Admin UI: http://localhost:3801 (or configured port)
- API Docs: http://localhost:3800/docs

---

## Phase 2: API Integration Testing

### 2.1 Client Compatibility

The client compatibility tests are already implemented. Run them:

```bash
pnpm --filter api test tests/integration/client-compatibility.test.ts
```

This validates:
- Response structure matches the documented format
- Pagination works correctly
- Authentication methods (query param and header)
- All content types (pages, posts, collections)
- Feed formats (RSS, Atom, Sitemap)

### 2.2 Manual API Testing

Use the API docs UI or curl to test endpoints:

```bash
# Get demo read token from seed data
AUTH_TOKEN="demo-read-token"

# Test pages endpoint
curl "http://localhost:3800/v2/pages/*/?auth_token=$AUTH_TOKEN"

# Test posts endpoint
curl "http://localhost:3800/v2/posts/?auth_token=$AUTH_TOKEN"

# Test collections endpoint
curl "http://localhost:3800/v2/content/faq/?auth_token=$AUTH_TOKEN"

# Test feeds
curl "http://localhost:3800/v2/feeds/rss/?auth_token=$AUTH_TOKEN"
```

### 2.3 Write Operation Testing

```bash
# Get demo write token
WRITE_TOKEN="demo-write-token"

# Create a new page
curl -X POST "http://localhost:3800/v2/pages/" \
  -H "Authorization: Bearer $WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "page_type": "landing",
    "slug": "test-page",
    "fields": {"title": "Test Page", "content": "Hello World"},
    "status": "draft"
  }'
```

### 2.4 Advanced Features Testing

Test each advanced feature:

| Feature | Test Endpoint | Expected Behavior |
|---------|--------------|-------------------|
| Versions | `GET /v2/content/pages/{id}/versions/` | List version history |
| Scheduling | `POST /v2/content/pages/{id}/schedule/` | Returns 202, creates schedule |
| Workflow | `POST /v2/content/pages/{id}/workflow/start/` | Starts approval flow |
| Preview | `POST /v2/content/pages/{id}/preview/` | Generates preview URL |
| Bulk | `POST /v2/bulk/` | Returns 202, tracks progress |

---

## Phase 3: Admin UI Testing

### 3.1 Authentication Flow

1. **Registration**: Create new account at `/register`
2. **Login**: Sign in at `/login`
3. **Password Reset**: Test forgot password flow
4. **Invitation**: Send invite and accept it

### 3.2 Multi-Tenant Flow

1. Create a new tenant (super admin)
2. Add environments (dev/staging/prod)
3. Invite team members with different roles
4. Test role-based access restrictions

### 3.3 Content Management

1. Create a page type schema
2. Create pages with different field types
3. Edit and publish pages
4. Test version history and restore
5. Test preview URL generation
6. Test workflow approval

### 3.4 API Key Management

1. Create read and write tokens
2. Verify token is shown once
3. Test token rotation (create secondary)
4. Promote secondary to primary

### 3.5 Audit & Reporting

1. Perform various actions
2. Verify audit log captures events
3. Test audit log filtering
4. Check super admin reports

---

## Phase 4: End-to-End Scenarios

### 4.1 Content Publishing Workflow

```
1. Editor creates draft page
2. Editor submits to workflow
3. Reviewer approves
4. Content publishes automatically
5. Webhook fires to external system
6. RSS feed updates
```

### 4.2 API Key Rotation (Zero Downtime)

```
1. Create primary API key
2. Use key in application
3. Generate secondary key
4. Update application to use secondary
5. Promote secondary to primary
6. Old primary is invalidated
```

### 4.3 Multi-Locale Content

```
1. Configure locales (en, es, fr)
2. Create page in default locale
3. Add translations
4. Verify locale-filtered API responses
5. Check feeds respect locale
```

### 4.4 Scheduled Content

```
1. Create page with future publish date
2. Verify content not visible via API
3. Wait for scheduled time
4. Verify content becomes visible
5. Check webhooks fired
```

---

## Phase 5: Gap Analysis Checklist

### API Functionality

- [ ] All CRUD operations work for pages
- [ ] All CRUD operations work for posts
- [ ] All CRUD operations work for collections
- [ ] Media upload works (requires R2)
- [ ] Webhooks deliver to external URLs
- [ ] RSS feed validates with RSS validator
- [ ] Atom feed validates with Atom validator
- [ ] Sitemap validates with XML validator
- [ ] Full-text search returns relevant results
- [ ] Pagination works correctly (page, page_size)
- [ ] Preview mode shows draft content
- [ ] Reference expansion works (levels param)

### Admin UI Functionality

- [ ] Login/logout works
- [ ] Google OAuth works (if configured)
- [ ] Tenant switching works
- [ ] Environment switching works
- [ ] Role restrictions enforced
- [ ] Content editor saves correctly
- [ ] Rich text editor functions
- [ ] Media picker works
- [ ] Version comparison displays changes
- [ ] Audit log shows history
- [ ] Branding customization applies
- [ ] Deep links resolve correctly

### Background Jobs

- [ ] Webhook delivery retries on failure
- [ ] Scheduled content publishes on time
- [ ] Bulk operations process correctly
- [ ] Version cleanup runs

### Performance

- [ ] Page list loads under 500ms
- [ ] Single page loads under 200ms
- [ ] Search returns under 300ms
- [ ] API handles concurrent requests

---

## Phase 6: Known Limitations & TODOs

### External Service Dependencies

1. **R2/Cloudflare Storage**: Required for media uploads
   - Without: Media upload fails, but tests mock storage

2. **Google OAuth**: Required for social login
   - Without: Email/password login still works

3. **Resend Email**: Required for invitations/password reset
   - Without: Email flows fail silently

4. **Imageflow**: Required for image transformations
   - Without: Original images served

### Potential Gaps to Investigate

1. **Production Build**: Verify `pnpm build` succeeds for both apps
2. **Database Pooling**: Check connection limits under load
3. **Rate Limiting**: Verify rate limits work correctly
4. **CORS Configuration**: Test from different origins
5. **File Size Limits**: Test large media uploads
6. **Long-Running Jobs**: Test bulk operations with many items

---

## Recommended Testing Order

1. **Environment Setup** (Phase 1)
   - Start Docker services
   - Run migrations
   - Configure environment variables
   - Start applications

2. **Smoke Test** (Quick validation)
   - Hit health endpoint
   - Load API docs
   - Access Admin UI login page

3. **API Tests** (Phase 2)
   - Run API compatibility tests
   - Test CRUD operations manually
   - Verify feeds and search

4. **Admin UI Tests** (Phase 3)
   - Complete auth flows
   - Create content through UI
   - Test admin features

5. **E2E Scenarios** (Phase 4)
   - Run through publishing workflow
   - Test key rotation
   - Verify scheduled content

6. **Gap Analysis** (Phase 5)
   - Check all boxes
   - Document issues found
   - Prioritize fixes

---

## Issue Tracking

When you find issues, document them here:

| Issue | Severity | Description | Status |
|-------|----------|-------------|--------|
| | | | |

---

## Next Steps After Validation

1. **Fix Critical Issues**: Any blockers found during testing
2. **Performance Optimization**: Address any slow endpoints
3. **Documentation**: Update README with setup instructions
4. **CI/CD Setup**: GitHub Actions for automated testing
5. **Deployment Guide**: Production deployment documentation
