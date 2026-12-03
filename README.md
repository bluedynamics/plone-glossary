# @bluedynamics/plone-glossary

`@bluedynamics/plone-glossary` shows the terms of your Plone glossary as tooltips in the text of your pages.
It also provides the views for a glossary and for a single term.
Readers open a tooltip with the mouse, by touch, or with the keyboard.

Requirements: Volto 19 from version 19.5.1 on, and `collective.glossary` 3.0.2 or a later version 3 in the backend.

## Installation

Add the package to your policy add-on, then list it under the key `addons` in the `package.json` of that add-on.
Replace `volto-my-project` with the name of your policy add-on.

```shell
pnpm --filter volto-my-project add @bluedynamics/plone-glossary
```

[Install the package](https://bluedynamics.github.io/plone-glossary/how-to-guides/install.html) describes every step and how to check the installation.

## Documentation

The documentation is at <https://bluedynamics.github.io/plone-glossary/>.

## Credits

This package started as a fork of [`rohberg/volto-slate-glossary`](https://github.com/rohberg/volto-slate-glossary) by Katja Süss and contributors.
It is a rebuild and not compatible with `@rohberg/volto-slate-glossary`.
[Migrate from `volto-slate-glossary`](https://bluedynamics.github.io/plone-glossary/how-to-guides/migrate-from-volto-slate-glossary.html) describes the switch.
See [CONTRIBUTORS.md](https://github.com/bluedynamics/plone-glossary/blob/main/CONTRIBUTORS.md) for everyone who worked on it.

## License

The project is licensed under the MIT license.
See [LICENSE](https://github.com/bluedynamics/plone-glossary/blob/main/LICENSE) for details.
