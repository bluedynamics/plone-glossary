import { GET_GLOSSARY_TERMS, GET_GLOSSARY_TOOLTIP_TERMS } from './constants';
import { getGlossaryTerms, getTooltipTerms } from './actions';

describe('actions', () => {
  it('requests tooltip terms below the navroot', () => {
    expect(getTooltipTerms('/de')).toEqual({
      type: GET_GLOSSARY_TOOLTIP_TERMS,
      navroot: '/de',
      mark: {},
      request: { op: 'get', path: '/de/@tooltip_terms' },
    });
    expect(getTooltipTerms('').request.path).toBe('/@tooltip_terms');
    // Each request has a mark of its own (A2).
    expect(getTooltipTerms('/de').mark).not.toBe(getTooltipTerms('/de').mark);
  });

  it('requests the glossary terms and their filtered definitions below the path (R106)', () => {
    expect(getGlossaryTerms('/de/glossar')).toEqual({
      type: GET_GLOSSARY_TERMS,
      path: '/de/glossar',
      mark: {},
      request: [
        { op: 'get', path: '/de/glossar/@glossary_terms' },
        { op: 'get', path: '/de/glossar/@tooltip_terms' },
      ],
    });
    expect(getGlossaryTerms('/de').mark).not.toBe(getGlossaryTerms('/de').mark);
  });
});
