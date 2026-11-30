import { Fragment, type JSX } from 'react';

/**
 * Plain text with every line break (`\n`, `\r\n`) as a `<br>`. The text
 * view renders text this way, and so do the occurrences of a term inside
 * it, inactive and active, so a term across a line break keeps the break.
 */
export function PlainText({ text }: { text: string }): JSX.Element {
  const lines = text.split(/\r?\n/);
  return (
    <>
      {lines.map((line, index) => (
        // Lines have no identity of their own and never reorder.
        // eslint-disable-next-line react/no-array-index-key
        <Fragment key={index}>
          {index > 0 && <br />}
          {line}
        </Fragment>
      ))}
    </>
  );
}
