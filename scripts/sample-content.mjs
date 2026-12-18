// Adds sample pages and matching glossaries in English and German to a
// running acceptance backend, for trying an app by hand:
//
//   /en, /de                 start pages that link to everything below
//   /en/climate-basics, /en/energy-transition, /en/glaciers
//   /de/klima-grundlagen, /de/energiewende
//                            pages whose text holds the glossary's terms
//   /en/glossary             14 terms with variants, links, and a list
//   /de/glossar              11 terms
//
// Content that exists is left alone, and published if a run before stopped
// short of it, so the script can run again; the start pages are set on every
// run. The robot server keeps the content until the container stops. It lands
// in the server's base storage, which the acceptance specs' reset after each
// test does not clear, so their fixture would collide with it: restart the
// backend before running the acceptance tests.
import { pathToFileURL } from 'node:url';

export const DEFAULT_API_PATH = 'http://127.0.0.1:55001/plone';

/** The administrator of the robot server, as in cypress/support/fixture.js. */
export const SITE_ADMIN = { login: 'admin', password: 'secret' };

const text = (value) => ({
  '@type': 'slate',
  value: [{ type: 'p', children: [{ text: value }] }],
  plaintext: value,
});

/** A paragraph of `intro` and the links `[label, path]`, separated by commas. */
const links = (apiPath, intro, items) => ({
  '@type': 'slate',
  value: [
    {
      type: 'p',
      children: [
        { text: intro },
        ...items.flatMap(([label, path], index) => [
          { text: index === 0 ? ' ' : ', ' },
          {
            type: 'link',
            data: { url: `${apiPath}${path}` },
            children: [{ text: label }],
          },
          { text: '' },
        ]),
        { text: '.' },
      ],
    },
  ],
  plaintext: `${intro} ${items.map(([label]) => label).join(', ')}.`,
});

/** The blocks of a page: the title, then one block per entry of `content`. */
function blocksOf(content) {
  const blocks = [['title', { '@type': 'title' }], ...content];
  return {
    blocks: Object.fromEntries(blocks),
    blocks_layout: { items: blocks.map(([id]) => id) },
  };
}

const page = (id, title, description, paragraphs) => ({
  '@type': 'Document',
  id,
  title,
  description,
  ...blocksOf(paragraphs.map((paragraph, i) => [`text-${i}`, text(paragraph)])),
});

const term = (id, title, definition, variants = []) => ({
  '@type': 'Term',
  id,
  title,
  variants,
  definition: {
    data: definition,
    'content-type': 'text/html',
    encoding: 'utf-8',
  },
});

const glossary = (id, title, description) => ({
  '@type': 'Glossary',
  id,
  title,
  description,
});

/**
 * The sample, for the backend at `apiPath`: the content to create, each with
 * the folder it goes into, in an order in which every folder exists before
 * its content and every page before the terms that link to it, and the start
 * pages, which change the language roots.
 */
export function sampleContent(apiPath) {
  const items = [
    [
      '/en',
      page(
        'climate-basics',
        'Climate and Weather',
        'What the difference is, and why it matters.',
        [
          'Weather is what you see out of the window today. Climate is the pattern behind it, measured over decades. A single cold week says little about the climate; thirty years of records say a lot.',
          'Climate Change shows in many places at once: glaciers shrink in the Alps, the sea level rises along the coasts, and droughts last longer in regions that used to have enough rain.',
          'The main driver is the greenhouse effect. Greenhouse gases such as carbon dioxide trap heat in the atmosphere. Since the industrial revolution, emissions of CO2 have grown faster than nature can absorb them.',
          'Warmer climates also put pressure on biodiversity: species move, adapt, or disappear.',
        ],
      ),
    ],
    [
      '/en',
      page(
        'energy-transition',
        'The energy transition',
        'How renewable energy replaces fossil fuels.',
        [
          'The energy transition replaces coal, oil, and gas with renewable energy. Wind and photovoltaics now produce a large share of the electricity in many countries.',
          'Heating is the harder part. A heat pump uses electricity to move heat into a building, and heat pumps run best in well-insulated houses with a share of renewables in the grid.',
          'Every kilowatt hour that comes from renewables instead of coal avoids emissions of carbon dioxide.',
          'Not every word is a term: a REST interface has nothing to do with taking a rest.',
        ],
      ),
    ],
    [
      '/en',
      page(
        'glaciers',
        'Glaciers in a changing Climate',
        'A short look at the ice of the Alps.',
        [
          'A glacier grows when more snow falls in winter than melts in summer. Most glaciers in the Alps have lost more than half of their volume since 1850.',
          'Their meltwater feeds rivers in dry summers, so shrinking glaciers make droughts worse further down the valley, and the ice that reaches the ocean adds to the sea level.',
        ],
      ),
    ],
    [
      '/de',
      page(
        'klima-grundlagen',
        'Klima und Wetter',
        'Worin der Unterschied liegt, und warum er zählt.',
        [
          'Das Wetter ist das, was wir heute vor dem Fenster sehen. Das Klima ist das Muster dahinter, gemessen über Jahrzehnte.',
          'Der Klimawandel zeigt sich vielerorts: Gletscher schmelzen in den Alpen, und Dürre wird in manchen Regionen häufiger.',
          'Treibhausgase wie Kohlendioxid halten Wärme in der Atmosphäre zurück. Seit der Industrialisierung steigen die Emissionen von CO2.',
          'Ein wärmeres Klima bedroht auch die Artenvielfalt.',
        ],
      ),
    ],
    [
      '/de',
      page(
        'energiewende',
        'Die Energiewende',
        'Wie Erneuerbare Energien Kohle, Öl und Gas ersetzen.',
        [
          'Die Energiewende ersetzt Kohle, Öl und Gas durch Erneuerbare Energien. Photovoltaik und Wind liefern heute einen großen Teil des Stroms.',
          'Beim Heizen hilft die Wärmepumpe: Sie bringt Wärme aus Luft, Boden oder Wasser ins Haus. Wärmepumpen arbeiten am besten in gut gedämmten Häusern.',
        ],
      ),
    ],
    [
      '/en',
      glossary('glossary', 'Glossary', 'Words about climate and energy.'),
    ],
    ...[
      term(
        'biodiversity',
        'Biodiversity',
        '<p>The variety of life in an area: species, their genes, and the ecosystems they form.</p>',
      ),
      term(
        'carbon-dioxide',
        'Carbon Dioxide',
        '<p>A colorless gas released when fossil fuels burn. The most important long-lived <strong>greenhouse gas</strong>.</p>',
        ['CO2'],
      ),
      term(
        'climate',
        'Climate',
        '<p>The average weather in a region over thirty years or more. <a href="https://www.example.org/">More about the weather</a></p>',
        ['Climates'],
      ),
      term(
        'climate-change',
        'Climate Change',
        '<p>A lasting change of the climate, today driven mostly by human emissions of greenhouse gases.</p>',
      ),
      term(
        'drought',
        'Drought',
        '<p>A long period with much less rain than usual, so that soils, rivers, and harvests suffer.</p>',
        ['Droughts'],
      ),
      term(
        'emission',
        'Emission',
        '<p>A substance released into the air, such as the exhaust of a car or a power plant.</p>',
        ['Emissions'],
      ),
      term(
        'glacier',
        'Glacier',
        '<p>A large mass of ice that forms from snow over many years and slowly flows downhill.</p>',
        ['Glaciers'],
      ),
      term(
        'greenhouse-gas',
        'Greenhouse Gas',
        '<p>A gas that traps heat in the atmosphere, for example:</p><ul><li>carbon dioxide</li><li>methane</li><li>nitrous oxide</li></ul>',
        ['Greenhouse Gases'],
      ),
      term(
        'heat-pump',
        'Heat Pump',
        `<p>A device that moves heat from the air, the ground, or water into a building. See <a href="${apiPath}/en/energy-transition">The energy transition</a>.</p>`,
        ['Heat Pumps'],
      ),
      term(
        'photovoltaics',
        'Photovoltaics',
        '<p>Turning sunlight directly into electricity with solar cells.</p>',
      ),
      term(
        'renewable-energy',
        'Renewable Energy',
        '<p>Energy from sources that do not run out, such as the sun, the wind, water, and the heat of the earth.</p>',
        ['Renewables'],
      ),
      term(
        'rest',
        'REST',
        '<p>Representational State Transfer, a style of web interfaces. Not a break.</p>',
      ),
      term(
        'sea-level',
        'Sea Level',
        '<p>The average height of the ocean surface. It rises as water warms and expands and as ice on land melts.</p>',
      ),
      term(
        'weather',
        'Weather',
        '<p>The state of the atmosphere at a given time and place: temperature, wind, clouds, and rain.</p>',
      ),
    ].map((data) => ['/en/glossary', data]),
    [
      '/de',
      glossary('glossar', 'Glossar', 'Begriffe rund um Klima und Energie.'),
    ],
    ...[
      term(
        'artenvielfalt',
        'Artenvielfalt',
        '<p>Die Vielfalt des Lebens in einem Gebiet: Arten, ihre Gene und ihre Lebensräume.</p>',
      ),
      term(
        'duerre',
        'Dürre',
        '<p>Eine lange Zeit mit viel weniger Regen als üblich.</p>',
      ),
      term(
        'erneuerbare-energie',
        'Erneuerbare Energie',
        '<p>Energie aus Quellen, die nicht versiegen: Sonne, Wind, Wasser und Erdwärme.</p>',
        ['Erneuerbare Energien'],
      ),
      term(
        'gletscher',
        'Gletscher',
        '<p>Eine große Eismasse, die über viele Jahre aus Schnee entsteht und langsam talwärts fließt.</p>',
      ),
      term(
        'klima',
        'Klima',
        '<p>Das mittlere Wetter einer Region über dreißig Jahre oder mehr.</p>',
      ),
      term(
        'klimawandel',
        'Klimawandel',
        '<p>Eine dauerhafte Änderung des Klimas, heute vor allem durch Treibhausgase aus menschlicher Tätigkeit.</p>',
      ),
      term(
        'kohlendioxid',
        'Kohlendioxid',
        '<p>Ein farbloses Gas, das beim Verbrennen fossiler Brennstoffe entsteht.</p>',
        ['CO2'],
      ),
      term(
        'photovoltaik',
        'Photovoltaik',
        '<p>Die direkte Umwandlung von Sonnenlicht in Strom mit Solarzellen.</p>',
      ),
      term(
        'treibhausgas',
        'Treibhausgas',
        '<p>Ein Gas, das Wärme in der Atmosphäre zurückhält, etwa Kohlendioxid oder Methan.</p>',
        ['Treibhausgase'],
      ),
      term(
        'waermepumpe',
        'Wärmepumpe',
        `<p>Ein Gerät, das Wärme aus Luft, Boden oder Wasser ins Haus bringt. Siehe <a href="${apiPath}/de/energiewende">Die Energiewende</a>.</p>`,
        ['Wärmepumpen'],
      ),
      term(
        'wetter',
        'Wetter',
        '<p>Der Zustand der Atmosphäre an einem Ort zu einer Zeit: Temperatur, Wind, Wolken und Regen.</p>',
      ),
    ].map((data) => ['/de/glossar', data]),
  ].map(([folder, data]) => ({ folder, data }));

  const landings = [
    {
      path: '/en',
      data: {
        title: 'Climate and energy',
        ...blocksOf([
          [
            'intro',
            links(apiPath, 'Start here:', [
              ['Climate and Weather', '/en/climate-basics'],
              ['The energy transition', '/en/energy-transition'],
              ['Glaciers in a changing Climate', '/en/glaciers'],
              ['the Glossary', '/en/glossary'],
            ]),
          ],
        ]),
      },
    },
    {
      path: '/de',
      data: {
        title: 'Klima und Energie',
        ...blocksOf([
          [
            'intro',
            links(apiPath, 'Hier beginnen:', [
              ['Klima und Wetter', '/de/klima-grundlagen'],
              ['Die Energiewende', '/de/energiewende'],
              ['das Glossar', '/de/glossar'],
            ]),
          ],
        ]),
      },
    },
  ];

  return { items, landings };
}

function headersOf() {
  const { login, password } = SITE_ADMIN;
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`,
  };
}

/**
 * The review state of the object at `path`, or `null` when there is none. A
 * name can also resolve to a view or to an object that the folder acquires,
 * as `/en/glossary` resolves to collective.glossary's view `glossary` before
 * the glossary exists, so only an answer for an object at exactly this
 * address counts.
 */
export async function stateOf(path, { apiPath, fetch }) {
  const response = await fetch(`${apiPath}${path}`, { headers: headersOf() });
  if (!response.ok) return null;
  const body = await response.json().catch(() => null);
  return body?.['@id'] === `${apiPath}${path}` ? body.review_state : null;
}

/**
 * Creates and publishes each item of the sample that does not exist, in
 * order, publishes each that exists but is not published, then sets the start
 * pages. `log` gets one line per item.
 */
export async function seed({
  apiPath: address = DEFAULT_API_PATH,
  fetch: send = fetch,
  log = console.log,
} = {}) {
  const apiPath = address.replace(/\/+$/, '');
  const request = async (method, path, body) => {
    const response = await send(`${apiPath}${path}`, {
      method,
      headers: headersOf(),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(
        `${method} ${path} answered ${response.status}: ${await response.text()}`,
      );
    }
  };

  const { items, landings } = sampleContent(apiPath);
  for (const { folder, data } of items) {
    const path = `${folder}/${data.id}`;
    const state = await stateOf(path, { apiPath, fetch: send });
    if (state === 'published') {
      log(`exists  ${path}`);
      continue;
    }
    if (state === null) await request('POST', folder, data);
    await request('POST', `${path}/@workflow/publish`);
    log(`${state === null ? 'created' : 'published'} ${path}`);
  }
  for (const { path, data } of landings) {
    await request('PATCH', path, data);
    log(`updated ${path}`);
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const apiPath = process.env.API_PATH || DEFAULT_API_PATH;
  seed({ apiPath }).catch((error) => {
    console.error(`No sample content at ${apiPath}: ${error.message}`);
    console.error(
      'Is the acceptance backend running? make ci-acceptance-backend-start in volto/ or aurora/ starts it.',
    );
    process.exitCode = 1;
  });
}
