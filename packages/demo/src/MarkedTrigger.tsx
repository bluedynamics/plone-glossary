import type { JSX } from 'react';
import {
  GlossaryTrigger,
  type GlossaryTriggerProps,
} from '@bluedynamics/plone-glossary';

/**
 * The package's trigger with a decorative marker after it. The marker is
 * hidden from assistive technology, and the trigger keeps its behavior.
 */
export default function MarkedTrigger(
  props: GlossaryTriggerProps,
): JSX.Element {
  return (
    <>
      <GlossaryTrigger {...props} />
      <span className="my-glossary-marker" aria-hidden="true" />
    </>
  );
}
