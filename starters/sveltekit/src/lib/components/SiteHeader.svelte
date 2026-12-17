<script lang="ts">
  import { onMount } from 'svelte';
  import { BANNER_SCRIPT_PATH, bannersHtml } from '#lib/loomwork/banners';
  import { CART_PATH } from '#lib/loomwork/commerce';
  import { enhanceNav, navFallbackAttrs, navFit, navToggleAttrs } from '#lib/loomwork/nav';
  import type { Chrome } from '#lib/loomwork/types';
  import LocaleSwitcher from './LocaleSwitcher.svelte';
  import LwImage from './LwImage.svelte';

  let { chrome, currentPath }: { chrome: Chrome; currentPath: string } = $props();
  let header: HTMLElement;
  /** Estimated width for one row (logo, links, cart): CSS shows the menu button below it until the browser measures. */
  const fit = $derived(navFit(chrome.siteName, chrome.nav.map((l) => l.label), chrome.commerce ? ['Cart'] : []));
  // Notification banners (spec 061): shared-core markup; /lw-banners.js (in the head) applies dismissals before paint
  // and handles the buttons, so Svelte only swaps the HTML when the page's banners change.
  const banners = $derived(chrome.banners?.length ? bannersHtml(chrome.banners) : '');
  // A plain, blocking script tag (not async or deferred): it hides dismissed banners before they are painted.
  const bannerScript = `<script src="${BANNER_SCRIPT_PATH}"></` + 'script>';

  // One row when it fits, else the menu button (shared core nav.ts).
  onMount(() => enhanceNav(header));

  // The cart count in the header (spec 057), from the cart in localStorage.
  onMount(() => {
    let stop: (() => void) | undefined;
    let gone = false;
    import('#lib/loomwork/commerce-dom').then(({ mountCartBadges }) => {
      if (!gone) stop = mountCartBadges(document);
    });
    return () => {
      gone = true;
      stop?.();
    };
  });
</script>

<svelte:head>
  {#if chrome.bannerScript}{@html bannerScript}{/if}
</svelte:head>

<a class="skip-link" href="#main">{chrome.t.skip}</a>
{#if chrome.notices?.banner}
  {@const banner = chrome.notices.banner}
  <div class="demo-bar" role="note">
    <p class="container"><strong>{banner.lead}</strong> <span aria-hidden="true">·</span> <span class="demo-bar-text">{banner.text}</span> <span aria-hidden="true">·</span> <a href={banner.href}>{banner.linkText}</a></p>
  </div>
{/if}
{#if banners}
  <div class="lw-banners" data-lw-banners="" tabindex="-1">{@html banners}</div>
{/if}
{#if chrome.preview}
  <div class="preview-banner" role="status">
    {chrome.t.preview}
    <a href="/api/exit-preview?path={encodeURIComponent(currentPath)}" data-sveltekit-reload>{chrome.t.exitPreview}</a>
  </div>
{/if}
<header class="site-header" id="site-header" data-lw-nav data-nav-fit={fit} bind:this={header}>
  <div class="container header-inner" data-lw-nav-row>
    <a href={chrome.nav[0]?.href ?? '/'} class="brand">
      {#if chrome.logo}<LwImage image={{ ...chrome.logo, alt: '' }} eager class="brand-logo" sizes="40px" />{/if}
      <span>{chrome.siteName}</span>
    </a>
    {#if chrome.nav.length}
      <!-- Without JavaScript: a link to the header (opens the menu as the :target) and one to the menu (closes it) -->
      <a class="nav-toggle" {...navFallbackAttrs('site-header', 'site-menu').open}>
        <span class="nav-toggle-icon" aria-hidden="true"></span>
        <span class="nav-toggle-label">{chrome.t.menu}</span>
      </a>
      <a class="nav-toggle" {...navFallbackAttrs('site-header', 'site-menu', chrome.t.closeMenu ?? 'Close menu').close}>
        <span class="nav-toggle-icon" aria-hidden="true"></span>
        <span class="nav-toggle-label">{chrome.t.menu}</span>
      </a>
      <button type="button" class="nav-toggle" data-lw-nav-toggle {...navToggleAttrs('site-menu')}>
        <span class="nav-toggle-icon" aria-hidden="true"></span>
        <span class="nav-toggle-label">{chrome.t.menu}</span>
      </button>
      <nav class="site-nav" aria-label={chrome.t.menu} id="site-menu" data-lw-nav-menu>
        <ul role="list" data-lw-nav-list>
          {#each chrome.nav as link (link.href)}
            <li><a href={link.href} aria-current={link.href === currentPath ? 'page' : undefined}>{link.label}</a></li>
          {/each}
        </ul>
      </nav>
    {/if}
    {#if chrome.commerce || chrome.locales.length}
      <div class="header-actions">
        {#if chrome.commerce}
          <a href={CART_PATH} class="cart-link" aria-current={currentPath === CART_PATH ? 'page' : undefined}>
            Cart <span class="cart-link__count" data-lw-cart-count hidden></span>
          </a>
        {/if}
        <LocaleSwitcher {chrome} />
      </div>
    {/if}
  </div>
</header>
