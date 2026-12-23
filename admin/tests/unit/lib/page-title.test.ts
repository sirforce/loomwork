import { describe, it, expect } from 'vitest';
import { areaForPath, pageTitle } from '@/lib/page-title';

describe('browser tab title: area | environment | tenant | Loomwork', () => {
  it('names the area, the environment and the tenant', () => {
    expect(pageTitle({ pathname: '/settings/seo', environment: 'Production', tenant: 'Ember & Oak' })).toBe('SEO | Production | Ember & Oak | Loomwork');
    expect(pageTitle({ pathname: '/settings/backups', environment: 'Development', tenant: 'Harbor Table' })).toBe('Backups | Development | Harbor Table | Loomwork');
  });

  it('takes the area from the navigation, the most specific entry first', () => {
    expect(areaForPath('/settings/seo/audit')).toBe('SEO Audit');
    expect(areaForPath('/settings/seo')).toBe('SEO');
    expect(areaForPath('/content/pages')).toBe('Pages');
    expect(areaForPath('/content/pages/home')).toBe('Pages');
    expect(areaForPath('/content/posts/new')).toBe('Blog Posts');
    expect(areaForPath('/content/collections/products')).toBe('Products');
    expect(areaForPath('/content/collections/faq/12')).toBe('Collections');
    expect(areaForPath('/commerce/orders/abc')).toBe('Orders');
    expect(areaForPath('/dashboard')).toBe('Dashboard');
    expect(areaForPath('/profile')).toBe('Profile');
  });

  it('a page outside the navigation is named after its path', () => {
    expect(areaForPath('/settings/data-retention')).toBe('Data retention');
    expect(areaForPath('/')).toBe(null);
  });

  it('super admin pages are not tied to a tenant or environment', () => {
    expect(pageTitle({ pathname: '/admin/tenants', environment: 'Production', tenant: 'Ember & Oak' })).toBe('All Tenants | Super Admin | Loomwork');
    expect(pageTitle({ pathname: '/admin/users/u1', environment: null, tenant: null })).toBe('All Users | Super Admin | Loomwork');
  });

  it('leaves out what is not known', () => {
    expect(pageTitle({ pathname: '/profile', environment: null, tenant: null })).toBe('Profile | Loomwork');
    expect(pageTitle({ pathname: '/dashboard', environment: null, tenant: 'Ember & Oak' })).toBe('Dashboard | Ember & Oak | Loomwork');
    expect(pageTitle({ pathname: '/', environment: null, tenant: null })).toBe('Loomwork');
  });

  it('names the page type, collection or component that is open in the content model', () => {
    expect(areaForPath('/settings/content-model/page-types/tour')).toBe('tour · Content model');
    expect(areaForPath('/settings/content-model')).toBe('Content model');
  });
});
