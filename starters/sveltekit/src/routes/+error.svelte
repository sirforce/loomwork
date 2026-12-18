<script lang="ts">
  /**
   * Framework-level errors (502 when the API is down, unexpected throws). Soft 404s keep the page route
   * and site chrome; this view is the fallback and still offers a link home and the demo bar when known.
   */
  import { page } from '$app/state';

  const demo = $derived(!!page.data.site?.demo);
  const title = $derived(page.status === 404 ? 'Page not found' : page.status === 502 ? 'Temporarily unavailable' : 'Something went wrong');
  const text = $derived(
    page.status === 404
      ? 'The page you were looking for does not exist or has moved.'
      : page.status === 502
        ? 'This site could not reach its content API. Please try again in a moment.'
        : (page.error?.message ?? 'An unexpected error occurred.')
  );
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

{#if demo}
  <div class="demo-bar" role="note">
    <p><strong>DEMO</strong> <span>This is a Loomwork demo site. The business shown here is fictitious.</span></p>
    <p><a href="https://www.loomwork.link">Built with Loomwork →</a></p>
  </div>
{/if}

<header class="site-header">
  <div class="container header-inner">
    <a class="site-logo" href="/">Home</a>
    <nav aria-label="Primary">
      <ul role="list" class="nav-links">
        <li><a href="/">Home</a></li>
        <li><a href="/contact">Contact</a></li>
      </ul>
    </nav>
  </div>
</header>

<main id="main" class="container narrow not-found" tabindex="-1">
  <h1>{title}</h1>
  <p>{text}</p>
  <p><a href="/" class="button">Go to the home page</a></p>
</main>
