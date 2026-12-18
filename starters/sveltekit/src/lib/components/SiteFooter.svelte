<script lang="ts">
  import { onMount } from 'svelte';
  import { socialLinksHtml } from '#lib/loomwork/social';
  import type { Chrome } from '#lib/loomwork/types';
  import LocaleSwitcher from './LocaleSwitcher.svelte';

  let { chrome }: { chrome: Chrome } = $props();
  const year = new Date().getUTCFullYear();
  // The site's social profiles (spec 062): shared-core markup, nothing when the site has none
  const social = $derived(socialLinksHtml(chrome.social ?? [], { className: 'lw-social--footer' }));
  const cookieSettings = () => window.dispatchEvent(new CustomEvent('lw:cookie-settings'));

  onMount(() => {
    try {
      const k = 'lw-sample-badge-dismissed';
      const r = document.querySelector<HTMLElement>('[data-lw-sample-badge]');
      if (!r) return;
      if (sessionStorage.getItem(k)) {
        r.hidden = true;
        return;
      }
      r.querySelector('[data-lw-sample-dismiss]')?.addEventListener('click', () => {
        sessionStorage.setItem(k, '1');
        r.hidden = true;
      });
    } catch {
      /* private mode / no sessionStorage */
    }
  });
</script>

<footer class="site-footer">
  <div class="container footer-inner">
    <nav aria-label={chrome.siteName}>
      <ul role="list" class="footer-links">
        {#each chrome.footer as link (link.href)}<li><a href={link.href}>{link.label}</a></li>{/each}
        <li><a href="/rss.xml" data-sveltekit-reload>{chrome.t.rss}</a></li>
      </ul>
    </nav>
    {#if social}<div class="footer-social">{@html social}</div>{/if}
    <LocaleSwitcher {chrome} />
    {#if chrome.notices}
      <nav aria-label="About this site">
        <ul role="list" class="footer-links footer-project">
          {#each chrome.notices.footerLinks as link (link.href)}<li><a href={link.href}>{link.label}</a></li>{/each}
          {#if chrome.notices.cookieSettings}<li><button type="button" class="link-button" onclick={cookieSettings}>Cookie settings</button></li>{/if}
        </ul>
      </nav>
    {/if}
    <p class="muted">© {year} {chrome.legalName ?? chrome.siteName}</p>
  </div>
</footer>
{#if chrome.notices?.panel}
  <section class="lw-demo-panel" aria-labelledby="lw-demo-panel-title" data-lw-demo-panel>{@html chrome.notices.panel}</section>
{/if}
{#if chrome.notices?.badge}
  <aside class="sample-badge-region" aria-label="Sample site" data-lw-sample-badge="">
    <a class="sample-badge" href={chrome.notices.badge.href} aria-label={chrome.notices.badge.label}>{chrome.notices.badge.text}</a>
    <button type="button" class="sample-badge__dismiss" aria-label="Dismiss sample site badge" data-lw-sample-dismiss="">×</button>
  </aside>
{/if}
