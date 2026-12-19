import { Fragment } from 'react';
import { splitMatch } from './match-split';

/** Texte avec la partie trouvée par la recherche mise en couleur. Sans recherche, le texte est affiché tel quel. */
export function Highlight({ text, query }: { text: string; query: string }) {
  if (query.trim() === '') return <>{text}</>;
  return (
    <>
      {splitMatch(text, query).map((piece, i) => (
        <Fragment key={i}>{piece.hit ? <mark className="rounded-sm bg-warning-soft px-0.5 font-semibold text-warning-ink">{piece.text}</mark> : piece.text}</Fragment>
      ))}
    </>
  );
}
