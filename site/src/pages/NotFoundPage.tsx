import { en } from '../i18n/en.ts';
import { href } from '../lib/router.ts';

export function NotFoundPage({ text }: { text: string }) {
  return (
    <section className="empty-page">
      <h1 tabIndex={-1}>{en.notFound.title}</h1>
      <p>{text}</p>
      <a className="button" href={href({ name: 'home' })}>{en.notFound.home}</a>
    </section>
  );
}
