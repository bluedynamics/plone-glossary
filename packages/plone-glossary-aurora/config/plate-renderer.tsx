// The adapter's extension of Aurora's Plate renderer, which renders the
// documents of the pages. `@plone/registry` collects the `config/plate-renderer`
// module of every add-on, and Aurora's renderer applies their default exports
// in add-on order.
import {
  createSlatePlugin,
  TextApi,
  type AnyPluginConfig,
  type DecoratedRange,
} from 'platejs';
import { GlossaryDocument, GlossaryLeaf } from '../components/GlossaryLeaf';

/**
 * The shape of the default export that Aurora's renderer takes, its
 * `PlateRendererExtension`: a list of plugins, appended after the renderer's
 * own, or a function that gets the renderer's plugins and returns the list.
 */
export interface PlateRendererExtension {
  plugins:
    | AnyPluginConfig[]
    | ((plugins: AnyPluginConfig[]) => AnyPluginConfig[]);
}

/**
 * Marks every text run of a document, so that Plate renders it through the
 * adapter's leaf: each text that is not empty becomes one range with the
 * mark `glossary`. The leaf matches the terms in the run's text; a term
 * that formatting splits into two runs gets no tooltip, as in version 1.
 * The document's component reads the page once for all the leaves.
 */
export const GlossaryPlugin = createSlatePlugin({
  key: 'glossary',
  node: { isLeaf: true, isDecoration: true, component: GlossaryLeaf },
  render: { aboveEditable: GlossaryDocument },
  decorate: ({ entry: [node, path] }): DecoratedRange[] | undefined => {
    if (!TextApi.isText(node) || node.text === '') return undefined;
    // A decoration carries its mark as a key of its own, which Slate's type
    // of a range does not name.
    const run = {
      anchor: { path, offset: 0 },
      focus: { path, offset: node.text.length },
      glossary: true,
    };
    return [run];
  },
});

/**
 * The glossary's plugin goes first. Plate renders the leaves of a run in
 * the order of the plugins, each around the one before, so the elements of
 * the marks, such as `strong`, wrap the glossary's text. Appended after the
 * marks, the glossary's wrapper would hold them instead.
 */
const extension: PlateRendererExtension = {
  plugins: (plugins) => [GlossaryPlugin, ...plugins],
};

export default extension;
