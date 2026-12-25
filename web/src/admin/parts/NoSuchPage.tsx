import { Link } from 'react-router';
import { lineButton, pageTitle } from '../../layout/styles.ts';

export function NoSuchPage() {
  return (
    <>
      <title>Page not found | Glow &amp; Go</title>
      <h1 className={pageTitle}>This page does not exist</h1>
      <Link to="/admin" className={`${lineButton} mt-5`}>
        See customer orders
      </Link>
    </>
  );
}
