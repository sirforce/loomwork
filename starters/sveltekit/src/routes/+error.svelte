<script lang="ts">
  import { page } from '$app/state';
</script>

<svelte:head>
  <title>{page.status === 404 ? 'Page not found' : 'Error'}</title>
  <meta name="robots" content="noindex" />
</svelte:head>

<main class="container narrow not-found">
  <h1>{page.status === 404 ? 'Page not found' : 'Something went wrong'}</h1>
  <p>{page.error?.message}</p>
  <p><a href="/" class="button">Go to the home page</a></p>
</main>
