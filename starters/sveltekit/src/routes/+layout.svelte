<script lang="ts">
  /**
   * Analytics for the whole site (#lib/loomwork/analytics): head scripts for the enabled providers, the cookie
   * banner when GA4 or GTM is on (or music players need consent), page views on client-side navigation, and the
   * persistent audio player. Also starts the image lightbox (#lib/loomwork/lightbox) once, and re-scans the page
   * after each client-side navigation; without JavaScript its links open the full images.
   */
  import '../app.css';
  import '../theme.css';
  import '../lib/loomwork/banners.css'; // notification banners (spec 061), shared core
  import '../lib/loomwork/social.css'; // social links and the share bar (spec 062), shared core
  import { onMount } from 'svelte';
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import AudioPlayer from '#lib/components/AudioPlayer.svelte';
  import ConsentBanner from '#lib/components/ConsentBanner.svelte';
  import ThemeHead from '#lib/components/ThemeHead.svelte';
  import { analyticsHead, analyticsProviders, needsConsent, type HeadScript } from '#lib/loomwork/analytics';
  import { clearFormResult, mountFormResult } from '#lib/loomwork/form-result';
  import { mountLightbox, scanLightbox } from '#lib/loomwork/lightbox';

  let { data, children } = $props();
  const cfg = $derived(data.site.analytics);
  const head = $derived(analyticsHead(cfg, data.consent));
  const cookieProviders = $derived(analyticsProviders(cfg).filter((p) => p.cookies).map((p) => p.name));
  // Spotify / Mixcloud players in the content model (chrome.embeds): their consent category in the settings.
  const embeds = $derived((page.data.chrome?.embeds as string[] | undefined) ?? []);

  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  // Inline code comes only from validated ids (analytics.ts), never from free text.
  const tag = (s: HeadScript) =>
    `<script id="${esc(s.id)}"${s.src ? ` src="${esc(s.src)}"` : ''}${Object.entries(s.attrs ?? {})
      .map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${esc(v)}"`))
      .join('')}>${s.inline ?? ''}</` + 'script>';

  let browser: typeof import('#lib/loomwork/analytics-browser') | undefined;
  let first = true;
  onMount(async () => {
    browser = await import('#lib/loomwork/analytics-browser');
    await browser.installAnalytics(cfg);
    // Share bar clicks (spec 062): /lw-share.js dispatches `lw:share`; track() applies the adapter and consent.
    // The root layout mounts once, so this listener is added once.
    const { track } = browser;
    window.addEventListener('lw:share', (e) => track('share', { ...((e as CustomEvent<Record<string, unknown>>).detail ?? {}) }));
  });
  onMount(() => mountLightbox());
  // A form's ending on the page it was sent to (spec 080 step 2): the form goes there with a full load, so once
  // per load is enough. Only when an entry is waiting in sessionStorage is the reader fetched.
  onMount(() => mountFormResult());
  // The panel belongs to the page the respondent landed on. SvelteKit keeps the same <main> element from one page
  // to the next, so a client-side navigation has to take the panel away.
  afterNavigate((navigation) => {
    if (navigation.type !== 'enter') clearFormResult();
  });
  afterNavigate(() => {
    scanLightbox();
    if (first) return void (first = false);
    browser?.trackPageView();
  });
</script>

<!-- The site's theme (spec 060): colour scheme, theme-color, font preloads and the token stylesheet -->
<ThemeHead theme={data.theme} />

<svelte:head>
  {#each head.scripts as s, i (i)}{/each}
</svelte:head>

{#if head.gtmNoscript}
  <noscript><iframe src={head.gtmNoscript} height="0" width="0" style="display:none;visibility:hidden" title="Google Tag Manager"></iframe></noscript>
{/if}

{@render children()}

<!-- The persistent audio player (spec 059): outside the page, so it survives client-side navigation. -->
<AudioPlayer siteName={page.data.chrome?.siteName ?? ''} />

{#if needsConsent(cfg) || embeds.length}<ConsentBanner providers={needsConsent(cfg) ? cookieProviders : []} {embeds} />{/if}
