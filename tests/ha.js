// Prepares a test Home Assistant for any of the cards and gives the tests access to it. home.js says what is in it.
const { readFileSync, writeFileSync, existsSync } = require('fs');
const path = require('path');

const URL_ = process.env.HA_URL || 'http://localhost:8123';
const LOGIN = path.join(process.env.TEST_OUTPUT || __dirname, '.login.json');
const CLIENT = `${URL_}/`;

async function request(url, body, token, method = body ? 'POST' : 'GET') {
  const form = body instanceof URLSearchParams;
  const response = await fetch(URL_ + url, {
    method,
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
    await new Promise((done) => { setTimeout(done, 250); });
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

const login = () => JSON.parse(readFileSync(LOGIN, 'utf8'));
const call = (domain, service, data = {}) => request(`/api/services/${domain}/${service}`, data, login().token);
const state = (entityId) => request(`/api/states/${entityId}`, undefined, login().token);
// The state alone, or one attribute.
const value = async (entityId, attribute) => { const st = await state(entityId); return attribute ? st.attributes[attribute] : st.state; };

// card: its name, integration: the pretend one in ha/custom_components, first: an entity of it, dashboards: what to show.
module.exports = ({ card, integration, first, dashboards }) => {
  // Goes through the welcome steps of a new Home Assistant and adds the devices, card and dashboards.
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
    await request('/api/config/config_entries/flow', { handler: integration }, token);
    await waitFor(() => request(`/api/states/${first}`, undefined, token), 30, 'the devices did not appear');
    await commands(token, [
      { type: 'lovelace/resources/create', res_type: 'module', url: `/local/${card}.js` },
      ...Object.entries(dashboards).flatMap(([url, { title, ...config }]) => [
        { type: 'lovelace/dashboards/create', url_path: url, title, mode: 'storage' },
        { type: 'lovelace/config/save', url_path: url, config },
      ]),
    ]);
    const hassTokens = { ...tokens, hassUrl: URL_, clientId: CLIENT, expires: Date.now() + tokens.expires_in * 1000 };
    writeFileSync(LOGIN, JSON.stringify({
      token,
      page: { cookies: [], origins: [{ origin: URL_, localStorage: [{ name: 'hassTokens', value: JSON.stringify(hassTokens) }] }] },
    }));
  }
  return { URL: URL_, CARD: card, request, commands, waitFor, setUp, login, call, state, value };
};
