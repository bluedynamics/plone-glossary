import * as react from './index';
import * as activation from './activation';
import * as dom from './dom';
import * as glossaryTextView from './GlossaryTextView';
import * as glossaryTrigger from './GlossaryTrigger';

describe('react index', () => {
  it('exports the activation, the DOM helpers, the trigger and the text view', () => {
    expect({ ...react }).toEqual({
      ...activation,
      ...dom,
      ...glossaryTrigger,
      ...glossaryTextView,
    });
  });
});
