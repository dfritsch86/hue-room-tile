// What is in the test Home Assistant.
const ha = require('./ha.js');

const CARDS = [
  { entity: 'light.living_room' },
  { entity: 'light.living_room', slider_position: 'bottom', slider_color: 'teal' },
  { entity: 'light.living_room', slider_position: 'none', slider_color: 'state' },
  { entity: 'light.living_room', name: 'Actions',
    hold_action: { action: 'perform-action', perform_action: 'scene.turn_on', target: { entity_id: 'scene.living_room_relax' } },
    double_tap_action: { action: 'perform-action', perform_action: 'light.turn_off', target: { entity_id: 'light.living_room' } } },
  { entity: 'light.living_room', name: 'Own tap', tap_action: { action: 'more-info' } },
  { entity: 'light.study' },
  { entity: 'light.upstairs' },
  { entity: 'light.cellar' },
  { entity: 'light.missing' },
  { entity: 'light.living_room', name: 'Scenes', show: 'scenes' },
  { entity: 'light.upstairs', name: 'Many scenes', show: 'slider_and_scenes' },
  { entity: 'light.study', name: 'No scenes', show: 'scenes' },
  { entity: 'light.living_room', name: 'With scene', turn_on_scene: 'scene.living_room_relax' },
  { entity: 'light.living_room', name: 'Lost scene', turn_on_scene: 'scene.gone' },
  { entity: 'light.living_room', name: 'Drop-down', scenes_style: 'dropdown' },
  { entity: 'light.upstairs', name: 'Long drop-down', scenes_style: 'dropdown' },
  { entity: 'light.living_room', name: 'Content', state_content: ['active_scene', 'moving', 'brightness', 'hue_type', 'last_changed'] },
  { entity: 'light.living_room', name: 'Hidden state', hide_state: true },
  { entity: 'light.living_room', name: 'Start moving', start_dynamic: true, features: [{ type: 'custom:hue-room-scenes' }] },
  { entity: 'light.living_room', name: 'No movement', hide_dynamic: true },
  { entity: 'light.living_room', name: 'Icon actions',
    icon_tap_action: { action: 'none' },
    icon_hold_action: { action: 'perform-action', perform_action: 'scene.turn_on', target: { entity_id: 'scene.living_room_relax' } },
    icon_double_tap_action: { action: 'perform-action', perform_action: 'light.turn_off', target: { entity_id: 'light.living_room' } } },
  // Our features on Home Assistant's own tile.
  { type: 'tile', entity: 'light.living_room', name: 'Native', features: [{ type: 'custom:hue-room-brightness' }, { type: 'custom:hue-room-scenes' }] },
].map((card) => ({ type: 'custom:hue-room-tile', ...card }));

// Every form of the tile, each followed by Home Assistant's own tile with controls in the same places.
const feature = (...types) => ({ features: types.map((type) => ({ type })) });
const PAIRS = [
  [{ show: 'nothing' }, {}, 6, 1],
  [{ show: 'slider' }, { ...feature('light-brightness'), features_position: 'inline' }, 12, 1],
  [{ show: 'slider', slider_position: 'bottom' }, feature('light-brightness'), 6, 2],
  [{ show: 'scenes' }, feature('light-brightness'), 6, 2],
  [{ show: 'slider_and_scenes' }, feature('light-brightness'), 12, 2],
  [{ show: 'slider_and_scenes', slider_position: 'bottom' }, feature('light-brightness', 'light-brightness'), 6, 3],
];
const pairs = (options) => PAIRS.flatMap(([own, native, columns, rows]) => [
  { type: 'custom:hue-room-tile', ...own }, { type: 'tile', ...native },
].map((card) => ({ ...card, entity: 'light.living_room', name: 'Same', ...options(columns, rows) })));

const view = (viewPath, cards) => ({ title: viewPath, path: viewPath, type: 'sections', sections: [{ type: 'grid', cards }] });
const DASHBOARD = { views: [
  view('tiles', CARDS),
  view('deep-link', [{ type: 'custom:hue-room-tile', entity: 'light.living_room', deep_link: 'tile-details' }]),
  view('one', [CARDS[0]]),
  // Badges that open the pop-up of the card. The last room has no tile there.
  { ...view('pill', [CARDS[0], { type: 'custom:hue-room-tile', entity: 'light.study' }]), badges: ['living_room', 'study', 'cellar'].map((name) => (
    { type: 'entity', entity: `light.${name}`, tap_action: { action: 'fire-dom-event', hue_room_tile: { entity: `light.${name}` } } })) },
  view('lights', [{ type: 'custom:hue-room-lights', entity: 'light.living_room' }]),
  // In a slot with a fixed height, in a higher one, in one that follows the card, and without slots.
  view('fixed', pairs((columns, rows) => ({ grid_options: { columns, rows } }))),
  view('higher', pairs((columns, rows) => ({ grid_options: { columns, rows: rows + 1 } }))),
  view('auto', pairs((columns) => ({ grid_options: { columns, rows: 'auto' } }))),
  { title: 'masonry', path: 'masonry', cards: pairs(() => ({})) },
  { title: 'lights-masonry', path: 'lights-masonry', cards: [{ type: 'custom:hue-room-lights', entity: 'light.living_room' }] },
] };
// For the pictures of the readme.
const DEMO = { views: [{ title: 'Home', path: 'home', type: 'sections', sections: [{ type: 'grid', cards: [
  { type: 'heading', heading: 'Lights', icon: 'mdi:lightbulb-group' },
  { type: 'custom:hue-room-tile', entity: 'light.living_room' },
  { type: 'custom:hue-room-tile', entity: 'light.study' },
] }] }] };

const home = ha({
  card: 'hue-room-tile',
  integration: 'hue',
  first: 'light.living_room',
  dashboards: { 'test-rooms': { title: 'Test rooms', ...DASHBOARD }, 'demo-home': { title: 'Home', ...DEMO } },
});

// On, and at how many percent, for each light: { shelf: 47, ceiling_1: 'off' }
async function levels(...names) {
  const states = await Promise.all(names.map((name) => home.state(`light.${name}`)));
  return Object.fromEntries(states.map((state, i) => [names[i],
    state.state === 'on' && state.attributes.brightness ? Math.round(state.attributes.brightness / 2.55) : state.state]));
}

// The white of each light in Kelvin, null if it shows a color or is off.
const whites = (...names) => Promise.all(names.map(async (name) => (await home.state(`light.${name}`)).attributes.color_temp_kelvin ?? null));

// All tests share the same lights, so only one at a time.
module.exports = { ...home, workers: 1, levels, whites, reset: () => home.call('hue', 'reset') };
