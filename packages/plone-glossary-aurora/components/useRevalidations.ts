// How often React Router has loaded the page's data again without a
// navigation, which the loaders of the tooltip terms and of the glossary view
// read.
import { useState } from 'react';
import { useLocation, useRouteLoaderData } from 'react-router';

/**
 * How often React Router has loaded the page's data again without a
 * navigation: after a fetcher's submission, such as a write from Aurora's
 * toolbar, and after a call of `revalidate`. A fetcher of the terms would
 * have been loaded again then, and so are the terms. The root loader's data
 * is a new object after each load, and the location keeps its key.
 *
 * A form's submission that navigates gives the location a new key, like any
 * navigation, so it is not counted: React Router renders its states in
 * transitions, which may skip the state of the submission.
 */
export function useRevalidations(): number {
  const data: unknown = useRouteLoaderData('root');
  const { key } = useLocation();
  const [seen, setSeen] = useState({ data, key, count: 0 });
  if (seen.data !== data || seen.key !== key) {
    setSeen({
      data,
      key,
      count: seen.key === key ? seen.count + 1 : seen.count,
    });
  }
  return seen.count;
}
