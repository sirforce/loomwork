<script lang="ts">
  /**
   * Cookie consent per category (#lib/loomwork/analytics): analytics that set cookies (GA4, GTM) and music players
   * that set cookies when loaded (Spotify, Mixcloud). Shown by itself until the visitor chooses when an analytics
   * provider needs consent; "Cookie settings" in the footer opens it any time. Nothing in a category loads before
   * it is allowed (Google Consent Mode v2 defaults: denied; players show a click-to-load placeholder).
   */
  import { onMount, tick } from 'svelte';
  import type { ConsentCategory } from '#lib/loomwork/analytics';

  let { providers = [], embeds = [] }: { providers?: string[]; embeds?: string[] } = $props();
  const categories = $derived([
    ...(providers.length ? [{ id: 'analytics' as const, label: 'Analytics', text: `${providers.join(' and ')} measure visits with cookies.` }] : []),
    ...(embeds.length ? [{ id: 'embeds' as const, label: 'Music players', text: `${embeds.join(' and ')} players set their own cookies when they load.` }] : []),
  ]);
  let open = $state(false);
  let settings = $state(false);
  let chosen: Record<string, boolean> = $state({});
  let panel: HTMLElement | undefined = $state();
  let mod: typeof import('#lib/loomwork/analytics-browser') | undefined;

  async function show(asSettings: boolean) {
    settings = asSettings;
    for (const c of categories) chosen[c.id] = mod?.currentConsent(c.id) === 'granted';
    open = true;
    if (asSettings) {
      await tick();
      panel?.focus();
    }
  }

  onMount(() => {
    const reopen = () => show(true);
    import('#lib/loomwork/analytics-browser').then((m) => {
      mod = m;
      if (providers.length && m.currentConsent('analytics') === 'unset') show(false);
    });
    window.addEventListener('lw:cookie-settings', reopen);
    return () => window.removeEventListener('lw:cookie-settings', reopen);
  });

  function save(all?: boolean) {
    for (const c of categories) {
      const allow = all ?? !!chosen[c.id];
      mod?.setConsent(allow ? 'granted' : 'denied', c.id as ConsentCategory);
    }
    open = false;
  }
</script>

{#if open}
  <section bind:this={panel} class="consent" aria-labelledby="lw-consent-title" tabindex="-1">
    <div class="container consent-inner">
      <div>
        <h2 id="lw-consent-title" class="consent-title">Cookies</h2>
        <p>
          {#if providers.length}With your permission, this site uses {providers.join(' and ')} to measure visits, which sets cookies.{/if}
          {#if embeds.length}{embeds.join(' and ')} players set cookies only when they load.{/if}
          Nothing is loaded unless you allow it. <a href="/privacy">Privacy</a>
        </p>
        {#if settings && categories.length > 1}
          <fieldset class="consent-categories">
            <legend class="visually-hidden">Choose by category</legend>
            {#each categories as c, i (i)}
              <label><input type="checkbox" bind:checked={chosen[c.id]} /> <strong>{c.label}</strong> <span class="muted">{c.text}</span></label>
            {/each}
          </fieldset>
        {/if}
      </div>
      <p class="consent-actions">
        <button type="button" class="button" onclick={() => save(true)}>Accept{categories.length > 1 ? ' all' : ''}</button>
        <button type="button" class="button button-secondary" onclick={() => save(false)}>Reject{categories.length > 1 ? ' all' : ''}</button>
        {#if settings && categories.length > 1}<button type="button" class="button button-secondary" onclick={() => save()}>Save choices</button>{/if}
      </p>
    </div>
  </section>
{/if}
