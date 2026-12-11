import type { JSX } from 'react';
import type { BlockViewProps } from '@plone/types';
import { GlossaryText } from '@bluedynamics/plone-glossary';

interface QuoteViewProps {
  data: BlockViewProps['data'];
}

export default function QuoteView({ data }: QuoteViewProps): JSX.Element {
  const quote = typeof data.quote === 'string' ? data.quote : '';
  const source = typeof data.source === 'string' ? data.source : '';
  return (
    <figure className="quote-block">
      <blockquote>
        <p>
          <GlossaryText text={quote} />
        </p>
      </blockquote>
      {source && <figcaption>{source}</figcaption>}
    </figure>
  );
}
