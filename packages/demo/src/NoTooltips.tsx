import type { JSX, ReactNode } from 'react';

interface NoTooltipsProps {
  children: ReactNode;
}

/** An area whose text gets no glossary tooltips. */
export default function NoTooltips({ children }: NoTooltipsProps): JSX.Element {
  return <div data-glossary="off">{children}</div>;
}
