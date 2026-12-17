import Link from 'next/link';

export default function NotFound() {
  return (
    <main id="main" className="container section not-found">
      <h1>Page not found</h1>
      <p>The page you’re looking for doesn’t exist or has moved.</p>
      <p>
        <Link className="button button--primary" href="/">
          Go to the home page
        </Link>
      </p>
    </main>
  );
}
