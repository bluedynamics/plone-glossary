---
myst:
  html_meta:
    "description": "The versions of Volto, React, Node.js, collective.glossary, and the browsers that plone-glossary supports and is tested with."
    "property=og:description": "The versions of Volto, React, Node.js, collective.glossary, and the browsers that plone-glossary supports and is tested with."
    "property=og:title": "Compatibility"
    "keywords": "Plone, Volto, glossary, compatibility, React, Node.js, TypeScript, collective.glossary, browsers"
---

# Compatibility

This page lists the versions that `@bluedynamics/plone-glossary` supports and the setups its tests run in.
The [changelog](https://github.com/bluedynamics/plone-glossary/blob/main/CHANGELOG.md) lists the changes of each release.

(compatibility-frontend)=

## Volto and its libraries

The package supports Volto from version 19.5.1 up to, but not including, version 20.
It has no dependencies of its own.
Every library it imports is a peer dependency.
Volto 19.5.1 ships each of them.

| Peer dependency | Range |
| --- | --- |
| `@plone/volto` | `>=19.5.1 <20` |
| `@plone/registry` | `^3.0.3` |
| `react` | `^18.2.0` |
| `react-dom` | `^18.2.0` |
| `react-aria-components` | `^1.22.1` |
| `react-aria` | `^3.53.1` |
| `react-intl` | `^3.12.1` |
| `react-redux` | `^8.1.2` |
| `react-router` | `^5.2.0` |
| `react-router-dom` | `^5.2.0` |

The continuous integration runs the unit tests and the type check against Volto 19.5.1, the lowest supported version.
It runs the unit tests and the acceptance tests against Volto 19.8.2, the version of the development setup.

(compatibility-typescript)=

## TypeScript

Your project's compiler checks the TypeScript source that the package ships.
The package's own type check runs on that source with the options `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, and `noPropertyAccessFromIndexSignature`.

The source imports `react-router` and `react-router-dom`, which ship no types of their own.
Their types are in `@types/react-router` and `@types/react-router-dom`, version 5.
Volto lists `@types/react-router-dom` among its development dependencies, which brings `@types/react-router` along.
In the two projects checked by hand, Volto was a workspace package of the project, as in the projects that Cookieplone generates.
There the types resolved from Volto's development dependencies.
The projects needed no types of their own.

A scratch project that installs Volto 19.8.2 from npm was checked with the compiler alone, without a build.
Without `strict`, its type check passed with a `paths` entry for `@plone/volto/*`.
With `strict`, and also with the three stricter options above, it passed with these three parts:

- `@types/react-router-dom` 5 as a development dependency of the project
- `@plone/types` as a development dependency, version 2.3.0 in the check, because the type declarations of `@plone/registry` import it
- the `paths` entry `"@plone/volto/*": ["./node_modules/@plone/volto/types/*"]`, which points at the type declarations that Volto ships

A `paths` entry into Volto's `src` gives no types for Volto's modules under `strict`.
TypeScript reads no types from JavaScript files below `node_modules`.
Naming `types` after `src` in the same entry does not help.

Volto's add-on registry reads the `paths` of an add-on's {file}`tsconfig.json` and turns the first target of each entry into an alias of its build.
The checked project kept the entry into `types` in a configuration of its own, used for the type check only.
No build ran with that entry in {file}`tsconfig.json`.

(compatibility-node)=

## Node.js

The continuous integration runs the unit tests on Node.js 24 and 26.
It runs the code analysis, the translation check, and the acceptance tests on Node.js 24.

| Volto | Node.js in the tests |
| --- | --- |
| 19.5.1 | 24 |
| 19.8.2 | 24 and 26 |

The package has no Node.js requirement of its own.
Volto 19.5.1 declares Node.js 22 or 24 in its `engines` field.
Volto 19.8.2 declares Node.js 22, 24, or 26.
Node.js 22 is not tested.

(compatibility-backend)=

## Backend

The package reads the glossary from the backend add-on `collective.glossary` 3.0.2 or a later version 3.
It uses two of its REST API endpoints:

- `@tooltip_terms` for the tooltips, and for the definitions in the glossary view
- `@glossary_terms` for the list of terms in the glossary view

(compatibility-backend-floor)=

### Why version 3.0.2

The package calls `@tooltip_terms` on the navigation root of the page.
From version 3.0.1 on, the endpoint returns only the terms below the object it is called on.
Version 3.0.0 and the versions before 3 return the terms of the whole site.
With them, every page gets the terms of every glossary of the site, on a multilingual site those of every language.

Version 2 registered a browser layer that versions 3.0.0 and 3.0.1 no longer have.
On a site that ran version 2, installing another add-on with a browser layer then fails, see [collective.glossary issue 75](https://github.com/collective/collective.glossary/issues/75).
Version 3.0.2 restores the layer.
A site that used `@rohberg/volto-slate-glossary` ran version 2 or 3, because the versions before 2 have neither endpoint.

(compatibility-backend-versions)=

### Plone versions and tests

`collective.glossary` 3.x declares Plone 6.0 and 6.1, and Python 3.10 to 3.13, in its package metadata on PyPI.
It does not declare Plone 6.2.
Every version 3 of `collective.glossary` declares its namespace package with `pkg_resources`, which Plone 6.2 no longer ships.
The acceptance setup installs `horse-with-no-namespace` next to it, on Plone 6.2.3.
That package makes the declaration work.

The acceptance tests run with `collective.glossary` 3.2.0 on Plone 6.2.3, in the container image `plone/server-acceptance:6.2.3`.
Their site is multilingual, with the language roots `/en`, `/de`, and `/it`.
Its answers carry no `Cache-Control` header.

The tests run against no other version of `collective.glossary`.
A check by hand in one project used `collective.glossary` 3.0.2.
The tooltips, the glossary view, and the term view worked there.
That check is not part of the tests and is not repeated for new versions of the package.

(compatibility-caching)=

### Caching with `plone.app.caching`

`collective.glossary` 3.1.0 adds a ruleset for `plone.app.caching` to both endpoints.
When `plone.app.caching` is installed, installing or upgrading `collective.glossary` maps that ruleset to terse caching.
With caching enabled, both endpoints then answer with `Cache-Control: max-age=10, s-maxage=300, proxy-revalidate, public`.
Browsers keep an answer for ten seconds, caching proxies for five minutes.

Version 3.1.0 sends this header to logged-in requests as well.
A caching proxy may then serve terms that only a logged-in person may see to readers who are not logged in.
Use version 3.2.0 or later with `plone.app.caching`.

Version 3.2.0 answers logged-in requests with `Cache-Control: max-age=0, must-revalidate, private`.
Its other answers carry `Vary: Accept, Authorization, Origin`.
When `plone.app.caching` purges a caching proxy, changing, retracting, moving, or deleting a term purges the cached answers that contain it.
The section "Caching" in the [README of `collective.glossary`](https://github.com/collective/collective.glossary) lists the changes that it does not purge.

The package bypasses these caches for a logged-in reader.
Each request for terms made while the reader is logged in carries a query parameter whose value changes with every request.
Requests without a login carry none.
Caches answer them as the headers allow.
{ref}`components-requests` describes the parameter.
{ref}`limits-caches` describes the cases that it does not cover.

The tests of requests after a write and after a change of the logged-in person also run against a second site.
The continuous integration runs them there in Electron and in Firefox.
That site has `plone.app.caching` installed and caching enabled.
Only the ruleset of `collective.glossary` for its two endpoints is mapped, to terse caching, with the settings that `collective.glossary` 3.2.0 installs.
A check at the start of each test file fails the run when the two endpoints answer with other headers, with or without a login.
The other answers of the backend carry no `Cache-Control` header there.
The other tests do not run against that site.
The browser keeps answers to requests without a login from one test to the next, and most tests create new terms.

(compatibility-browsers)=

## Browsers

The continuous integration runs the acceptance tests in Electron and in Firefox.
Electron is the Chromium-based browser that comes with Cypress.
The acceptance tests can also run in Chrome and in Chromium.
The unit tests run in jsdom.

Safari and the browsers of mobile devices are not part of the automated tests.
Checks with screen readers, voice control, and touch screens need a person with the device.

Safari before version 16.4 shows no tooltips.
{ref}`limits-lookbehind` describes this limit.

(compatibility-next-frontend)=

## Plone's next frontend

Support for Plone's next frontend is planned for version 2 of the package.
