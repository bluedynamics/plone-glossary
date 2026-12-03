---
myst:
  html_meta:
    "description": "How to install plone-glossary in an existing Volto project and check that the tooltips work."
    "property=og:description": "How to install plone-glossary in an existing Volto project and check that the tooltips work."
    "property=og:title": "Install the package"
    "keywords": "Plone, Volto, glossary, install, add-on"
---

# Install the package

This guide shows you how to install the package in an existing Volto project.
The steps follow [Install an add-on in Volto](https://6.docs.plone.org/volto/development/add-ons/install-an-add-on.html) of the Volto documentation.

(install-requirements)=

## Requirements

Check these requirements before you start:

- The project uses Volto 19.5.1 or a later version 19.
- The project has a policy add-on, as a project from Cookieplone's `project` template has.
  In a project from Cookieplone's `frontend_addon` template, the add-on in the folder {file}`packages/` takes the place of the policy add-on.
- The Plone site has `collective.glossary` 3.0.2 or a later version 3 installed and activated.
  See the [README of `collective.glossary`](https://github.com/collective/collective.glossary).
  {ref}`compatibility-backend-floor` says why older versions do not work.
  On Plone 6.2, the backend also needs `horse-with-no-namespace`, see {ref}`compatibility-backend`.

{doc}`/reference/compatibility` lists the tested versions.
If the backend runs `plone.app.caching`, readers who are not logged in may get the terms from a cache, see {ref}`compatibility-caching`.
With `plone.app.caching`, install `collective.glossary` 3.2.0 or later.

(install-add)=

## Add the package

Add the package to your policy add-on.
Run the command in the folder that holds {file}`volto.config.js`.
In a project from Cookieplone's `project` template, that folder is {file}`frontend/`.
In a project from its `frontend_addon` template, it is the project's root folder.
Replace `volto-my-project` with the name of your policy add-on.

```shell
pnpm --filter volto-my-project add @bluedynamics/plone-glossary
```

The command installs the version that carries the dist-tag `latest`.
Before version 1.0.0, that is the newest prerelease.
From version 1.0.0 on, it is the newest final version.
For a prerelease, such as `1.0.0-alpha.0`, pnpm writes the exact version into the {file}`package.json` of your policy add-on.

To update the package, run the command with `@latest` after the name:

```shell
pnpm --filter volto-my-project add @bluedynamics/plone-glossary@latest
```

Without `@latest`, pnpm keeps the version that is in the {file}`package.json` of your policy add-on.

(install-register)=

## Register the add-on

Open the {file}`package.json` of your policy add-on.
Add the package to the list under the key `addons`:

```json
{
  "name": "volto-my-project",
  "addons": ["@bluedynamics/plone-glossary"]
}
```

Volto then loads the package before your policy add-on.
The configuration of your policy add-on runs after the package's configuration.
This order matters when you change settings or replace the trigger.

Volto also accepts add-ons in {file}`volto.config.js`.
If you list them there, list the package before your policy add-on.
See [Programmatically define the active add-ons and theme](https://6.docs.plone.org/volto/configuration/volto-config-js.html) in the Volto documentation.

To show tooltips in the title and description blocks as well, see {ref}`settings-block-views`.

(install-check)=

## Check the installation

1. Restart Volto.
2. Log in and add a {guilabel}`Glossary` below the navigation root of the page that you will check.
   On a multilingual site, put it in the same language folder as the page, such as `/en`.
   The new glossary shows the letters A to Z above the message "This glossary has no terms yet."
3. Add a {guilabel}`Term` to the glossary, with a definition.
   A plural or another form of the term gets a tooltip only as a variant.
   Add each such form as its own entry under {guilabel}`Variants`.
4. Add a page whose text contains the term, and save it.
   The page opens.
   The term in the text has a dotted underline.
5. Press {kbd}`Tab` until the term has the focus.
6. Press {kbd}`Enter`.
   A popover with the definition opens.
   The focus moves into the popover.
7. Press {kbd}`Escape`.
   The popover closes.
   The focus returns to the term.

If the term has no underline, check whether the package loaded the term:

- The package requests the terms of the page's navigation root.
  A glossary in another navigation root, such as another language folder, gives the page no terms.
- A reader who is not logged in gets only published terms.
- The package requests the terms when a page loads and when the reader moves to another navigation root.
  It requests them again after a login or a logout, and after a change of content in the same browser tab.
  A term that someone added in another tab or window, in another browser, or directly in the backend appears after you reload the page.
  {ref}`components-requests` lists when the package requests the terms.

{doc}`troubleshoot-a-missing-tooltip` goes through the causes, from the most likely to the least likely.
{doc}`/reference/known-limits` lists the known limits of the package.
