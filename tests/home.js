// Prepares the test Home Assistant and gives the tests access to it.
const { readFileSync, writeFileSync, existsSync } = require('fs');
const path = require('path');

const URL_ = process.env.HA_URL || 'http://localhost:8123';
const LOGIN = path.join(process.env.TEST_OUTPUT || __dirname, '.login.json');
const CLIENT = `${URL_}/`;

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
  view('one', [CARDS[0]]),
  view('lights', [{ type: 'custom:hue-room-lights', entity: 'light.living_room' }]),
  // In a slot with a fixed height, in a higher one, in one that follows the card, and without slots.
  view('fixed', pairs((columns, rows) => ({ grid_options: { columns, rows } }))),
  view('higher', pairs((columns, rows) => ({ grid_options: { columns, rows: rows + 1 } }))),
  view('auto', pairs((columns) => ({ grid_options: { columns, rows: 'auto' } }))),
  { title: 'masonry', path: 'masonry', cards: pairs(() => ({})) },
  { title: 'lights-masonry', path: 'lights-masonry', cards: [{ type: 'custom:hue-room-lights', entity: 'light.living_room' }] },
] };
// What record.js shows.
const DEMO = { views: [{ title: 'Home', path: 'home', type: 'sections', sections: [{ type: 'grid', cards: [
  { type: 'heading', heading: 'Lights', icon: 'mdi:lightbulb-group' },
  { type: 'custom:hue-room-tile', entity: 'light.living_room' },
  { type: 'custom:hue-room-tile', entity: 'light.study' },
] }] }] };

async function request(url, body, token) {
  const form = body instanceof URLSearchParams;
  const response = await fetch(URL_ + url, {
    method: body ? 'POST' : 'GET',
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(!form && { 'Content-Type': 'application/json' }) },
    body: form ? body : body && JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
  return response.json();
}

async function waitFor(check, seconds, what) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
    const result = await check().catch(() => undefined);
    if (result) return result;
    await new Promise((done) => { setTimeout(done, 500); });
  }
  throw new Error(`Timed out: ${what}`);
}

// Sends commands through the same connection that Home Assistant's own pages use.
async function commands(token, list) {
  const socket = new WebSocket(`${URL_.replace('http', 'ws')}/api/websocket`);
  let id = 0;
  try {
    await new Promise((resolve, reject) => {
      const next = () => (id < list.length ? socket.send(JSON.stringify({ id: id + 1, ...list[id++] })) : resolve());
      socket.onerror = () => reject(new Error('No connection'));
      socket.onmessage = ({ data }) => {
        const message = JSON.parse(data);
        if (message.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: token }));
        else if (message.type === 'auth_ok') next();
        else if (message.type === 'result' && !message.success) reject(new Error(JSON.stringify(message.error)));
        else if (message.type === 'result') next();
      };
    });
  } finally {
    socket.close();
  }
}

// Goes through the welcome steps of a new Home Assistant and adds the lights, card and dashboard.
async function setUp() {
  await waitFor(() => request('/api/onboarding'), 180, 'Home Assistant did not start');
  if (existsSync(LOGIN)) return;
  const user = { client_id: CLIENT, name: 'Test', username: 'test', password: 'only-for-tests', language: 'en' };
  const { auth_code: code } = await waitFor(() => request('/api/onboarding/users', user), 60, 'could not create the user');
  const tokens = await request('/auth/token', new URLSearchParams({ grant_type: 'authorization_code', code, client_id: CLIENT }));
  const token = tokens.access_token;
  await request('/api/onboarding/core_config', {}, token);
  await request('/api/onboarding/analytics', {}, token);
  await request('/api/onboarding/integration', { client_id: CLIENT, redirect_uri: CLIENT }, token);
  await request('/api/config/config_entries/flow', { handler: 'hue' }, token);
  await waitFor(() => request('/api/states/light.living_room', undefined, token), 30, 'the lights did not appear');
  await commands(token, [
    { type: 'lovelace/resources/create', res_type: 'module', url: '/local/hue-room-tile.js' },
    { type: 'lovelace/dashboards/create', url_path: 'test-rooms', title: 'Test rooms', mode: 'storage' },
    { type: 'lovelace/config/save', url_path: 'test-rooms', config: DASHBOARD },
    { type: 'lovelace/dashboards/create', url_path: 'demo-home', title: 'Home', mode: 'storage' },
    { type: 'lovelace/config/save', url_path: 'demo-home', config: DEMO },
  ]);
  const hassTokens = { ...tokens, hassUrl: URL_, clientId: CLIENT, expires: Date.now() + tokens.expires_in * 1000 };
  writeFileSync(LOGIN, JSON.stringify({
    token,
    page: { cookies: [], origins: [{ origin: URL_, localStorage: [{ name: 'hassTokens', value: JSON.stringify(hassTokens) }] }] },
  }));
}

const login = () => JSON.parse(readFileSync(LOGIN, 'utf8'));
const call = (domain, service, data = {}) => request(`/api/services/${domain}/${service}`, data, login().token);

const state = (entityId) => request(`/api/states/${entityId}`, undefined, login().token);

// On, and at how many percent, for each light: { shelf: 47, ceiling_1: 'off' }
async function levels(...names) {
  const states = await Promise.all(names.map((name) => request(`/api/states/light.${name}`, undefined, login().token)));
  return Object.fromEntries(states.map((state, i) => [names[i],
    state.state === 'on' && state.attributes.brightness ? Math.round(state.attributes.brightness / 2.55) : state.state]));
}

// The white of each light in Kelvin, null if it shows a color or is off.
const whites = (...names) => Promise.all(names.map(async (name) => (
  await request(`/api/states/light.${name}`, undefined, login().token)).attributes.color_temp_kelvin ?? null));

module.exports = { URL: URL_, setUp, login, call, state, levels, whites, reset: () => call('hue', 'reset') };
