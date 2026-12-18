import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';
import { JSDOM, VirtualConsole } from 'jsdom';
import { angularResources } from './angular-resources.mjs';

// Actual Angular components in a simulated DOM; not a visual/browser E2E test.
const result = await build({
  entryPoints: ['web/main.ts'],
  bundle: true,
  write: false,
  format: 'iife',
  target: 'es2022',
  tsconfig: 'tsconfig.json',
  plugins: [angularResources],
  define: { __KORA_LOCAL__: 'true', __KORA_API_BASE__: JSON.stringify('/api') },
});
const source = result.outputFiles[0].text;

async function render(hash, handle = () => ({})) {
  const errors = [],
    calls = [];
  const console = new VirtualConsole();
  console.on('error', (error) => errors.push(String(error)));
  console.on('jsdomError', (error) => errors.push(String(error)));
  const dom = new JSDOM('<!doctype html><html><body><kora-app></kora-app></body></html>', {
    url: `http://localhost:8080/${hash}`,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: console,
  });
  dom.window.scrollTo = () => {};
  dom.window.structuredClone = structuredClone;
  dom.window.fetch = async (url, options = {}) => {
    const endpoint = String(url).replace('/api/', '');
    calls.push({ endpoint, options });
    if (endpoint === 'notifications/stream') {
      // Let the component retry; no SSE/presence integration claimed by this test.
      return { ok: false, status: 503 };
    }
    const data = handle(endpoint, options);
    if (data?.__status)
      return {
        ok: false,
        status: data.__status,
        json: async () => ({ message: 'Connexion requise' }),
      };
    return { ok: true, status: 200, json: async () => data };
  };
  dom.window.eval(source);
  const waitFor = async (predicate) => {
    for (let count = 0; count < 100; count++) {
      if (errors.length) assert.fail(errors.join('\n'));
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(
      'Angular DOM did not reach expected state: ' +
        dom.window.document.body.textContent +
        ' | requests: ' +
        calls.map((c) => c.endpoint).join(', '),
    );
  };
  await waitFor(() => dom.window.document.querySelector('kora-app')?.children.length);
  return { dom, document: dom.window.document, errors, calls, waitFor };
}

test('landing and fictional demo render with separated templates', async () => {
  const app = await render('');
  try {
    assert.ok(app.document.querySelector('kora-landing h1'));
    const button = [...app.document.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Explorer la démo'),
    );
    assert.ok(button);
    button.click();
    await app.waitFor(() => app.document.querySelector('kora-demo'));
    assert.ok(app.document.querySelector('kora-demo').textContent.includes('Kora Services'));
    const create = [...app.document.querySelectorAll('button')].find((b) =>
      b.textContent.includes('Nouveau ticket'),
    );
    assert.ok(create);
    create.click();
    await app.waitFor(() => app.document.querySelector('#new-title'));
    app.dom.window.dispatchEvent(new app.dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    await app.waitFor(() => !app.document.querySelector('#new-title'));
    app.document.querySelector('.ticket-link').click();
    await app.waitFor(() => app.document.querySelector('#ticket-title'));
    app.dom.window.dispatchEvent(new app.dom.window.KeyboardEvent('keydown', { key: 'Escape' }));
    await app.waitFor(() => !app.document.querySelector('#ticket-title'));
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

test('superowner without a tenant can update subscriptions without calling billing', async () => {
  const app = await render('#workspace', (endpoint) => {
    if (endpoint === 'auth/me')
      return {
        id: 'owner',
        name: 'Platform Owner',
        email: 'owner@example.test',
        is_operator: true,
      };
    if (endpoint === 'auth/organisations') return [];
    if (endpoint === 'operator/organisations')
      return [{ id: 'client-a', name: 'Client A', plan: 'essential', status: 'active' }];
    if (endpoint.startsWith('operator/organisations/')) return { status: 'suspended' };
    assert.fail(`Unexpected owner request: ${endpoint}`);
  });
  try {
    await app.waitFor(() =>
      [...app.document.querySelectorAll('.admin-btn-action')].some((b) =>
        b.textContent.includes('Modifier'),
      ),
    );
    assert.match(app.document.body.textContent, /Superowner plateforme/);
    assert.equal(app.document.querySelector('.live-toolbar select'), null);
    const editBtn = [...app.document.querySelectorAll('.admin-btn-action')].find((b) =>
      b.textContent.includes('Modifier'),
    );
    editBtn.click();
    await app.waitFor(() => app.document.querySelector('.admin-btn-action.primary'));
    const saveBtn = app.document.querySelector('.admin-btn-action.primary');
    saveBtn.click();
    await app.waitFor(() => app.calls.some((c) => c.options.method === 'PATCH'));
    assert.equal(
      app.calls.some((c) => c.endpoint === 'billing'),
      false,
    );
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

test('anonymous workspace offers login only, with no signup controls', async () => {
  const app = await render('#workspace', () => ({ __status: 401 }));
  try {
    await app.waitFor(
      () =>
        app.document.querySelector('#email') && !app.document.querySelector('fieldset').disabled,
    );
    assert.equal(app.document.querySelector('kora-auth-page h1').textContent, 'Se connecter');
    assert.equal(app.document.querySelector('#company'), null);
    assert.doesNotMatch(
      app.document.querySelector('kora-auth-page').textContent,
      /Créer un compte|Créer votre organisation/,
    );
    assert.equal(
      app.calls.some((c) => c.endpoint === 'auth/register'),
      false,
    );
  } finally {
    app.dom.window.close();
  }
});

test('superowner form provisions an organisation and clears the initial password', async () => {
  const app = await render('#workspace', (endpoint, options) => {
    if (endpoint === 'auth/me') return { id: 'owner', name: 'Owner', is_operator: true };
    if (endpoint === 'auth/organisations') return [];
    if (endpoint === 'operator/organisations')
      return options.method === 'POST' ? { organisationId: 'new', userId: 'admin' } : [];
    assert.fail(endpoint);
  });
  try {
    await app.waitFor(() => app.document.querySelector('input[name="organisation"]'));
    const form = app.document.querySelector('input[name="organisation"]').form;
    for (const [name, value] of Object.entries({
      organisation: 'Client B',
      name: 'Admin B',
      email: 'b@example.test',
      password: 'initial-password-42!',
    }))
      form.elements.namedItem(name).value = value;
    form.dispatchEvent(new app.dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await app.waitFor(() =>
      app.document.body.textContent.includes('Organisation et compte administrateur créés'),
    );
    const call = app.calls.find((c) => c.options.method === 'POST');
    assert.equal(call.endpoint, 'operator/organisations');
    assert.equal(JSON.parse(call.options.body).status, 'suspended');
    assert.equal(form.elements.namedItem('password').value, '');
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

test('tenant workspace renders tickets and board after component extraction', async () => {
  const app = await render('#workspace', (endpoint) => {
    const fixtures = {
      'auth/me': { id: 'member', name: 'Manager', is_operator: false },
      'auth/organisations': [
        { id: 'tenant-a', name: 'Client A', role: 'admin', sector: 'general' },
      ],
      billing: { accessAllowed: true, status: 'active', plan: 'essential', grace_days: 7 },
      categories: [{ name: 'Général' }],
      tickets: [
        {
          id: 'ticket-a',
          title: 'Ticket de contrôle',
          description: 'Description',
          priority: 'high',
          status: 'new',
          category: 'Général',
          assignee_id: null,
        },
      ],
      members: [{ id: 'member', name: 'Manager', role: 'admin' }],
      projects: [],
      notifications: { items: [], unread: 0, conversations: [] },
    };
    if (endpoint.startsWith('tickets?')) {
      return { items: fixtures.tickets, total: fixtures.tickets.length, page: 1, pageSize: 15 };
    }
    return fixtures[endpoint] ?? [];
  });
  try {
    await app.waitFor(() => app.document.querySelector('.live-tabs'));
    const ticketsTab = [...app.document.querySelectorAll('.live-tabs button')].find(
      (b) => b.textContent.includes('Tickets'),
    );
    ticketsTab.click();
    await app.waitFor(() => app.document.body.textContent.includes('Ticket de contrôle'));
    const board = app.document.querySelector('.live-tabs [data-tab="Board"]');
    board.click();
    await app.waitFor(() => app.document.querySelector('.cdk-drop-list'));
    assert.match(app.document.querySelector('kora-tickets-page').textContent, /Ticket de contrôle/);
    assert.ok(
      app.calls
        .filter((c) => c.endpoint === 'tickets')
        .every((c) => c.options.headers['X-Organisation-Id'] === 'tenant-a'),
    );
    for (const [label, selector] of [
      ['Projets', 'kora-projects-page h1'],
      ['Équipe', 'kora-members-page h1'],
      ['Catégories', 'kora-categories-page h1'],
      ['Abonnement', 'kora-billing-page h1'],
    ]) {
      const tabBtn =
        [...app.document.querySelectorAll('.live-tabs button')].find(
          (b) => b.getAttribute('data-tab') === label,
        ) ||
        [...app.document.querySelectorAll('.live-tabs button')].find((b) =>
          b.textContent.includes(label),
        );
      tabBtn.click();
      await app.waitFor(() => app.document.querySelector(selector));
    }
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

test('public showcase website renders without auth', async () => {
  const app = await render('#site/kora-services');
  try {
    await app.waitFor(() => app.document.querySelector('kora-public-site'));
    assert.ok(app.document.querySelector('.pub-hero-title'));
    assert.match(app.document.querySelector('kora-public-site').textContent, /Kora Services/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

test('public showcase website renders via clean URL /site/sirius with fetched API data', async () => {
  const app = await render('site/sirius', (endpoint) => {
    if (endpoint === 'website/public/sirius') {
      return {
        website: {
          title: 'Sirius Technologies',
          tagline: 'Solutions logicielles innovantes',
          about_text: 'Sirius est une entreprise technologique.',
          phone: '',
          whatsapp: '',
          email: 'contact@sirius.ci',
          services: [{ title: 'Développement Web', description: 'Sur mesure' }],
          is_published: true,
          slug: 'sirius',
        },
        posts: [
          { id: 'p1', title: 'Lancement de notre nouveau service', content: 'Découvrez notre offre.', published_at: new Date().toISOString() },
        ],
      };
    }
    return {};
  });
  try {
    await app.waitFor(() => app.document.querySelector('.pub-hero-title'));
    assert.match(app.document.querySelector('.pub-hero-title').textContent, /Sirius Technologies/);
    assert.match(app.document.querySelector('kora-public-site').textContent, /Solutions logicielles innovantes/);
    assert.match(app.document.querySelector('kora-public-site').textContent, /Développement Web/);
    assert.match(app.document.querySelector('kora-public-site').textContent, /Lancement de notre nouveau service/);
    assert.deepEqual(app.errors, []);
  } finally {
    app.dom.window.close();
  }
});

