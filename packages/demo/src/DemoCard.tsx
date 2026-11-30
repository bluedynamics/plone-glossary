import type { JSX } from 'react';
import type { BlockViewProps } from '@plone/types';
import UniversalLink from '@plone/volto/components/manage/UniversalLink/UniversalLink';
import { GlossaryText } from '@bluedynamics/plone-glossary';
import './demo.css';

/** A text field of the block's data, or an empty string. */
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

interface DemoCardProps {
  data: BlockViewProps['data'];
}

/**
 * A card that links to another page and keeps its tooltips operable.
 * A glossary trigger is a button, and a button must not be inside a link.
 * So only the title is the link. Its ::after covers the whole card, and the
 * description sits outside the link, above that click area.
 */
export default function DemoCard({ data }: DemoCardProps): JSX.Element | null {
  const title = textOf(data.title).trim();
  const href = textOf(data.href);
  const text = textOf(data.description);
  const description = text ? (
    <p className="demo-card__description">
      <GlossaryText text={text} />
    </p>
  ) : null;

  // A link without a title has no accessible name, so render no link at all.
  // A title of only spaces counts as none.
  if (!title) {
    return (
      description && <article className="demo-card">{description}</article>
    );
  }

  // Without a target the title stays a heading without a link.
  // UniversalLink turns an internal link that the backend returns as an
  // absolute backend URL into an app URL, and follows it inside the app.
  return (
    <article className="demo-card">
      <h2 className="demo-card__title">
        {href ? (
          <UniversalLink className="demo-card__link" href={href}>
            {title}
          </UniversalLink>
        ) : (
          title
        )}
      </h2>
      {description}
    </article>
  );
}
