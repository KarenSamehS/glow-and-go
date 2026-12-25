import { Link } from 'react-router';
import { mainButton, page, pageTitle } from '../layout/styles.ts';

export function NotFoundPage() {
  return (
    <div className={page}>
      <title>Page not found | Glow &amp; Go</title>
      <h1 className={pageTitle}>This page does not exist</h1>
      <p className="my-4">The link may be old or mistyped.</p>
      <Link to="/" className={mainButton}>
        Go to the home page
      </Link>
    </div>
  );
}
