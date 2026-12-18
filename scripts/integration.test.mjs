import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import superowner from '../api-dist/src/features/operator/superowner.bootstrap.js';
const base = process.env.TEST_BASE_URL ?? 'http://localhost:8080/api',
  origin = process.env.TEST_ORIGIN ?? 'http://localhost:8080';
const db = new pg.Client(),
  accounts = [];
let provisioningCookie;
const provisioningOwner = superowner.superownerConfiguration({
  SUPEROWNER_EMAIL: `provisioning-${randomUUID()}@example.test`,
  SUPEROWNER_PASSWORD: randomUUID() + '-secret!',
});
async function call(path, { method = 'GET', body, cookie, org, requestOrigin = origin } = {}) {
  const response = await fetch(base + '/' + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: requestOrigin,
      ...(cookie ? { Cookie: cookie } : {}),
      ...(org ? { 'X-Organisation-Id': org } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    data: await response.json(),
    cookie: response.headers.get('set-cookie')?.split(';')[0],
  };
}
async function account(name, sector = 'general') {
  const email = 'test-' + randomUUID() + '@example.test',
    password = randomUUID() + 'Aa!';
  const result = await call('operator/organisations', {
    method: 'POST',
    cookie: provisioningCookie,
    body: {
      email,
      password,
      name,
      organisation: 'TEST ' + name,
      sector,
      status: 'trial',
      is_operator: true,
    },
  });
  assert.equal(result.status, 201);
  const a = { ...result.data, email, password };
  accounts.push(a);
  const login = await call('auth/login', { method: 'POST', body: { email, password } });
  assert.equal(login.status, 201);
  assert.ok(login.cookie?.startsWith('kora_session='));
  a.cookie = login.cookie;
  a.org = a.organisationId;
  return a;
}
test('KoraDesk API with real PostgreSQL', async (t) => {
  await db.connect();
  try {
    assert.equal((await call('health')).status, 200);
    await superowner.provisionSuperowner(db, provisioningOwner);
    provisioningCookie = (
      await call('auth/login', {
        method: 'POST',
        body: { email: provisioningOwner.email, password: provisioningOwner.password },
      })
    ).cookie;
    assert.equal((await call('auth/register', { method: 'POST', body: {} })).status, 404);
    assert.equal((await call('operator/organisations', { method: 'POST', body: {} })).status, 401);
    const a = await account('A', 'it'),
      b = await account('B', 'industry'),
      r = await account('Requester');
    await t.test(
      'organisation admin cannot create organisations or gain platform rights',
      async () => {
        assert.equal((await call('auth/me', a)).data.is_operator, false);
        assert.equal((await call('operator/organisations', a)).status, 403);
        assert.equal(
          (await call('operator/organisations', { ...a, method: 'POST', body: {} })).status,
          403,
        );
      },
    );
    await t.test('superowner bootstrap, login and isolation without a tenant', async () => {
      const config = superowner.superownerConfiguration({
        SUPEROWNER_EMAIL: `test-owner-${randomUUID()}@example.test`,
        SUPEROWNER_PASSWORD: randomUUID() + '-owner!',
      });
      try {
        assert.equal(await superowner.provisionSuperowner(db, config), 'created');
        const digest = (
          await db.query('SELECT password_hash FROM users WHERE email=$1', [config.email])
        ).rows[0].password_hash;
        assert.equal(
          await superowner.provisionSuperowner(db, {
            ...config,
            password: 'different-valid-password!',
          }),
          'unchanged',
        );
        assert.equal(
          (await db.query('SELECT password_hash FROM users WHERE email=$1', [config.email])).rows[0]
            .password_hash,
          digest,
        );
        const login = await call('auth/login', {
          method: 'POST',
          body: { email: config.email, password: config.password },
        });
        assert.equal(login.status, 201);
        const owner = { cookie: login.cookie };
        assert.equal((await call('auth/me', owner)).data.is_operator, true);
        assert.deepEqual((await call('auth/organisations', owner)).data, []);
        assert.equal((await call('operator/organisations', owner)).status, 200);
        assert.equal((await call('tickets', { ...owner, org: a.org })).status, 403);
        await assert.rejects(
          superowner.provisionSuperowner(db, { ...config, email: a.email }),
          /Promotion automatique refusée/,
        );
      } finally {
        // Exact unique test address only; never reset or remove a configured owner.
        await db.query(
          'DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email=$1)',
          [config.email],
        );
        await db.query('DELETE FROM users WHERE email=$1', [config.email]);
      }
    });
    await t.test('anonymous and cross-organisation requests denied', async () => {
      assert.equal((await call('tickets')).status, 401);
      assert.equal((await call('tickets', { ...a, org: b.org })).status, 403);
    });
    await t.test('sector presets and custom categories remain tenant scoped', async () => {
      assert.equal((await call('auth/organisations', a)).data[0].sector, 'it');
      assert.ok((await call('categories', a)).data.some((c) => c.name === 'Réseau'));
      assert.ok((await call('categories', b)).data.some((c) => c.name === 'Production'));
      const category = 'Specific ' + randomUUID();
      assert.equal(
        (await call('categories', { ...a, method: 'POST', body: { name: category } })).status,
        201,
      );
      assert.equal(
        (await call('categories', b)).data.some((c) => c.name === category),
        false,
      );
      assert.equal(
        (
          await call('tickets', {
            ...b,
            method: 'POST',
            body: { title: 'Foreign category', description: 'Denied', category },
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call('tickets', {
            ...a,
            method: 'POST',
            body: { title: 'Custom category', description: 'Allowed', category },
          })
        ).data.category,
        category,
      );
    });
    const ticket = (
      await call('tickets', {
        ...a,
        method: 'POST',
        body: { title: 'Persistent test ticket', description: 'Isolation test', priority: 'high' },
      })
    ).data;
    assert.ok(ticket.id);
    await t.test('foreign ticket ID denied', async () => {
      assert.equal((await call('tickets/' + ticket.id + '/comments', b)).status, 404);
      assert.equal(
        (
          await call('tickets/' + ticket.id, {
            ...b,
            method: 'PATCH',
            body: { status: 'resolved' },
          })
        ).status,
        404,
      );
    });
    await t.test('priority, assignment and comments persisted', async () => {
      const updated = await call('tickets/' + ticket.id, {
        ...a,
        method: 'PATCH',
        body: { status: 'in_progress', priority: 'critical', assigneeId: a.userId },
      });
      assert.equal(updated.status, 200);
      assert.equal(updated.data.priority, 'critical');
      assert.equal(
        (
          await call('tickets/' + ticket.id, {
            ...a,
            method: 'PATCH',
            body: { assigneeId: b.userId },
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call('tickets/' + ticket.id + '/comments', {
            ...a,
            method: 'POST',
            body: { body: 'Recorded in PostgreSQL' },
          })
        ).status,
        201,
      );
      assert.equal((await call('tickets/' + ticket.id + '/comments', a)).data.length, 1);
    });
    await t.test('fresh session reads persisted ticket', async () => {
      const login = await call('auth/login', {
        method: 'POST',
        body: { email: a.email, password: a.password },
      });
      assert.equal(
        (await call('tickets', { cookie: login.cookie, org: a.org })).data.some(
          (x) => x.id === ticket.id,
        ),
        true,
      );
    });
    await t.test('milestones are tenant scoped', async () => {
      const p = await call('projects', { ...a, method: 'POST', body: { title: 'Project A' } });
      assert.equal(p.status, 201);
      const m = await call('projects/' + p.data.id + '/milestones', {
        ...a,
        method: 'POST',
        body: { title: 'Milestone A', dueAt: '2027-01-01' },
      });
      assert.equal(m.status, 201);
      assert.equal(
        (
          await call('projects/' + p.data.id + '/milestones/' + m.data.id, {
            ...a,
            method: 'PATCH',
            body: { completed: true },
          })
        ).data.completed,
        true,
      );
      assert.equal(
        (
          await call('projects/' + p.data.id + '/milestones/' + m.data.id, {
            ...b,
            method: 'PATCH',
            body: { completed: false },
          })
        ).status,
        404,
      );
    });
    await t.test('requester can only see own tickets', async () => {
      await db.query("INSERT INTO memberships VALUES($1,$2,'requester')", [a.org, r.userId]);
      const opts = { ...r, org: a.org };
      assert.deepEqual((await call('tickets', opts)).data, []);
      assert.equal((await call('tickets/' + ticket.id + '/comments', opts)).status, 404);
      const own = await call('tickets', {
        ...opts,
        method: 'POST',
        body: { title: 'Requester ticket', description: 'Own ticket' },
      });
      assert.equal(own.status, 201);
      assert.equal(
        (
          await call('tickets/' + own.data.id, {
            ...opts,
            method: 'PATCH',
            body: { status: 'closed' },
          })
        ).status,
        403,
      );
      assert.equal((await call('projects', opts)).status, 403);
    });
    const createEmployee = async (name) => {
      const email = 'employee-' + randomUUID() + '@example.test',
        password = randomUUID() + 'Aa!';
      const result = await call('members', {
        ...a,
        method: 'POST',
        body: { name, email, password, role: 'member' },
      });
      assert.equal(result.status, 201);
      accounts.push({ userId: result.data.id, organisationId: a.org });
      const login = await call('auth/login', { method: 'POST', body: { email, password } });
      assert.equal(login.status, 201);
      return { userId: result.data.id, org: a.org, cookie: login.cookie };
    };
    const employee = await createEmployee('Employee'),
      colleague = await createEmployee('Colleague');
    const reviewProject = (
      await call('projects', { ...a, method: 'POST', body: { title: 'Collaboration project' } })
    ).data.id;
    await t.test('employees cannot provision colleagues or escalate roles', async () => {
      assert.equal((await call('members', { ...employee, method: 'POST', body: {} })).status, 403);
      assert.equal(
        (
          await call('members', {
            ...a,
            method: 'POST',
            body: {
              name: 'Denied',
              email: 'denied@example.test',
              password: randomUUID(),
              role: 'admin',
            },
          })
        ).status,
        400,
      );
    });
    await t.test(
      'daily reviews persist, upsert and respect day/month/year boundaries',
      async () => {
        const body = {
          projectId: reviewProject,
          date: '2026-09-16',
          content: 'Work completed',
          userId: a.userId,
        };
        const first = await call('reviews', { ...employee, method: 'POST', body });
        assert.equal(first.status, 201);
        const second = await call('reviews', {
          ...employee,
          method: 'POST',
          body: { ...body, content: 'Updated summary' },
        });
        assert.equal(second.data.id, first.data.id);
        await call('reviews', {
          ...a,
          method: 'POST',
          body: { projectId: reviewProject, date: '2026-01-02', content: 'Annual planning' },
        });
        const day = await call('reviews?period=day&date=2026-09-16', a);
        assert.equal(day.data.summary.total, 1);
        assert.equal(day.data.items[0].user_id, employee.userId);
        assert.equal((await call('reviews?period=month&date=2026-09', a)).data.summary.total, 1);
        assert.equal((await call('reviews?period=year&date=2026', a)).data.summary.total, 2);
        assert.equal((await call('reviews?period=year&date=2026', employee)).data.summary.total, 1);
        assert.equal(
          (await call('reviews?period=year&date=2026&userId=' + a.userId, employee)).data.summary
            .total,
          0,
        );
        assert.equal((await call('reviews?period=year&date=2026', b)).data.summary.total, 0);
        assert.equal((await call('reviews', { ...b, method: 'POST', body })).status, 404);
        assert.equal(
          (
            await call('reviews', {
              ...employee,
              method: 'POST',
              body: { ...body, date: '2026-02-30' },
            })
          ).status,
          400,
        );
        assert.equal(
          (await call('reviews', { ...r, org: a.org, method: 'POST', body })).status,
          403,
        );
      },
    );
    await t.test('direct messages are private to the pair and organisation', async () => {
      const sent = await call('messages', {
        ...employee,
        method: 'POST',
        body: { peer: colleague.userId, body: 'Private colleague message', sender_id: a.userId },
      });
      assert.equal(sent.status, 201);
      assert.equal(sent.data.sender_id, employee.userId);
      assert.equal((await call('messages?peer=' + employee.userId, colleague)).data.length, 1);
      assert.equal((await call('messages?peer=' + employee.userId, a)).data.length, 0);
      assert.equal((await call('messages?peer=' + employee.userId, b)).status, 404);
      assert.equal(
        (
          await call('messages', {
            ...r,
            org: a.org,
            method: 'POST',
            body: { peer: employee.userId, body: 'Denied' },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call('messages', {
            ...employee,
            method: 'POST',
            body: { peer: colleague.userId, kind: 'call_link', body: 'javascript:alert(1)' },
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call('messages', {
            ...employee,
            method: 'POST',
            body: {
              peer: colleague.userId,
              kind: 'call_link',
              body: 'https://example.test/meeting',
            },
          })
        ).status,
        201,
      );
    });

    await t.test('groups restrict membership, history and file downloads', async () => {
      const create = await call('chat/groups', {
        ...employee,
        method: 'POST',
        body: { name: 'Delivery', members: [colleague.userId] },
      });
      assert.equal(create.status, 201);
      const group = create.data.id;
      assert.equal(
        (await call('chat/groups', a)).data.some((g) => g.id === group),
        false,
      );
      assert.equal(
        (
          await call('chat/groups', {
            ...employee,
            method: 'POST',
            body: { name: 'Foreign', members: [b.userId] },
          })
        ).status,
        400,
      );
      assert.equal((await call('chat/messages?group=' + group, a)).status, 404);
      assert.equal(
        (await call('chat/messages', { ...a, method: 'POST', body: { group, body: 'Intrusion' } }))
          .status,
        404,
      );
      assert.equal(
        (
          await call('chat/messages', {
            ...employee,
            method: 'POST',
            body: { group, body: 'Team message' },
          })
        ).status,
        201,
      );
      assert.equal(
        (await call('chat/messages?group=' + group, colleague)).data[0].body,
        'Team message',
      );
      const upload = async (actor, target, blob = new Blob(['file content'])) => {
        const form = new FormData();
        form.append('file', blob, 'report.txt');
        for (const [key, value] of Object.entries(target)) form.append(key, value);
        return fetch(base + '/chat/files', {
          method: 'POST',
          headers: { Origin: origin, Cookie: actor.cookie, 'X-Organisation-Id': actor.org },
          body: form,
        });
      };
      const download = (actor, file) =>
        fetch(base + '/chat/files/' + file, {
          headers: { Cookie: actor.cookie, 'X-Organisation-Id': actor.org },
        });
      for (const target of [{ group }, { peer: colleague.userId }]) {
        const response = await upload(employee, target);
        assert.equal(response.status, 201);
        const file = (await response.json()).id;
        const allowed = await download(colleague, file);
        assert.equal(allowed.status, 200);
        assert.equal(await allowed.text(), 'file content');
        assert.match(allowed.headers.get('content-disposition'), /^attachment;/);
        assert.equal((await download(a, file)).status, 404);
        assert.equal((await download(b, file)).status, 404);
      }
      assert.equal((await upload(a, { group })).status, 404);
      assert.equal((await upload(employee, { group }, new Blob([]))).status, 400);
      assert.equal(
        (await upload(employee, { group }, new Blob([new Uint8Array(10485761)]))).status,
        413,
      );
      assert.equal((await call('chat/groups', { ...r, org: a.org })).status, 403);
    });

    await t.test(
      'notifications are private, persisted and read only by their recipient',
      async () => {
        await call('notifications/read', { ...colleague, method: 'POST', body: { all: true } });
        const sent = await call('chat/messages', {
          ...employee,
          method: 'POST',
          body: { peer: colleague.userId, body: 'Notification test' },
        });
        assert.equal(sent.status, 201);
        const inbox = await call('notifications', colleague);
        assert.equal(inbox.status, 200);
        assert.equal(inbox.data.unread, 1);
        const n = inbox.data.items.find((n) => !n.read_at);
        assert.equal(n.target_id, employee.userId);
        assert.equal(n.target_type, 'peer');
        assert.equal((await call('notifications', { ...colleague, org: b.org })).status, 403);
        await call('notifications/read', { ...a, method: 'POST', body: { id: n.id } });
        assert.equal((await call('notifications', colleague)).data.unread, 1);
        await call('notifications/read', { ...colleague, method: 'POST', body: { id: n.id } });
        assert.equal((await call('notifications', colleague)).data.unread, 0);
        assert.equal(
          (await call('notifications/read', { ...colleague, method: 'POST', body: {} })).status,
          400,
        );
        const privateTicket = await call('tickets/' + ticket.id, { ...r, org: a.org });
        assert.equal(privateTicket.status, 404);
        assert.equal((await call('tickets/' + ticket.id, a)).status, 200);
      },
    );
    await t.test('SSE delivers a newly committed notification', async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const response = await fetch(base + '/notifications/stream', {
          headers: { Cookie: colleague.cookie, 'X-Organisation-Id': colleague.org },
          signal: controller.signal,
        });
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type'), /text\/event-stream/);
        const reader = response.body.getReader();
        let buffer = '';
        const decoder = new TextDecoder();
        const next = async () => {
          while (!buffer.includes('\n\n')) {
            const chunk = await reader.read();
            assert.equal(chunk.done, false);
            buffer += decoder.decode(chunk.value, { stream: true });
          }
          const pos = buffer.indexOf('\n\n'),
            frame = buffer.slice(0, pos);
          buffer = buffer.slice(pos + 2);
          return JSON.parse(frame.slice(6));
        };
        const initial = await next();
        await call('chat/messages', {
          ...employee,
          method: 'POST',
          body: { peer: colleague.userId, body: 'Live delivery' },
        });
        let update = await next();
        while (update.unread === initial.unread) update = await next();
        assert.equal(update.unread, initial.unread + 1);
        await reader.cancel();
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    });

    await t.test('presence supports busy, manual offline, timeout and logout', async () => {
      const status = async () =>
        (await call('chat/presence', colleague)).data.find((p) => p.id === employee.userId).status;
      assert.equal(
        (await call('chat/presence', { ...employee, method: 'POST', body: { status: 'busy' } }))
          .status,
        201,
      );
      assert.equal(await status(), 'busy');
      await call('chat/presence', { ...employee, method: 'POST', body: {} });
      assert.equal(await status(), 'busy');
      await call('chat/presence', { ...employee, method: 'POST', body: { status: 'offline' } });
      assert.equal(await status(), 'offline');
      await call('chat/presence', { ...employee, method: 'POST', body: { status: 'online' } });
      assert.equal(await status(), 'online');
      await db.query(
        "UPDATE presence_sessions SET last_seen=now()-interval '91 seconds' WHERE user_id=$1",
        [employee.userId],
      );
      assert.equal(await status(), 'offline');
      assert.equal(
        (await call('chat/presence', { ...employee, method: 'POST', body: { status: 'invalid' } }))
          .status,
        400,
      );
      await call('chat/presence', { ...employee, method: 'POST', body: {} });
      await call('auth/logout', { ...employee, method: 'POST', body: {} });
      assert.equal(await status(), 'offline');
    });

    await db.query('UPDATE users SET is_operator=true WHERE id=$1', [a.userId]);
    await t.test('operator suspension blocks reads and writes but not billing', async () => {
      const path = 'operator/organisations/' + b.org + '/subscription';
      assert.equal(
        (
          await call(path, {
            ...b,
            method: 'PATCH',
            body: { status: 'suspended', reason: 'Denied' },
          })
        ).status,
        403,
      );
      assert.equal(
        (
          await call(path, {
            ...a,
            method: 'PATCH',
            body: { status: 'suspended', reason: 'Integration test' },
          })
        ).status,
        200,
      );
      assert.equal((await call('tickets', b)).status, 403);
      assert.equal(
        (
          await call('tickets', {
            ...b,
            method: 'POST',
            body: { title: 'Blocked', description: 'Blocked' },
          })
        ).status,
        403,
      );
      assert.equal((await call('projects', b)).status, 403);
      assert.equal((await call('billing', b)).status, 200);
      assert.equal((await call('billing', b)).data.accessAllowed, false);
      assert.equal((await call('tickets', a)).status, 200);
    });
    await t.test('reactivation requires future date and audit', async () => {
      const path = 'operator/organisations/' + b.org + '/subscription';
      assert.equal(
        (
          await call(path, {
            ...a,
            method: 'PATCH',
            body: { status: 'active', reason: 'Missing date' },
          })
        ).status,
        400,
      );
      assert.equal(
        (
          await call(path, {
            ...a,
            method: 'PATCH',
            body: {
              status: 'active',
              reason: 'Test settlement',
              paidThrough: new Date(Date.now() + 86400000).toISOString(),
            },
          })
        ).status,
        200,
      );
      assert.equal((await call('tickets', b)).status, 200);
      assert.equal(
        (
          await db.query(
            "SELECT count(*)::int n FROM audit_events WHERE organisation_id=$1 AND action LIKE 'subscription.%'",
            [b.org],
          )
        ).rows[0].n,
        2,
      );
    });
    await t.test('expired grace denied', async () => {
      await db.query(
        "UPDATE subscriptions SET paid_through=now()-interval '8 days',grace_days=7 WHERE organisation_id=$1",
        [b.org],
      );
      assert.equal((await call('tickets', b)).status, 403);
    });
    await t.test('cross-origin mutation denied', async () => {
      assert.equal(
        (
          await call('tickets', {
            ...a,
            method: 'POST',
            body: { title: 'CSRF', description: 'Blocked' },
            requestOrigin: 'https://untrusted.example',
          })
        ).status,
        403,
      );
    });
    await t.test('logout revokes session', async () => {
      assert.equal((await call('auth/logout', { ...a, method: 'POST', body: {} })).status, 201);
      assert.equal((await call('auth/me', a)).status, 401);
    });
  } finally {
    // Clean up only exact records created by this run, never existing customer data.
    const orgs = accounts.map((a) => a.organisationId),
      users = accounts.map((a) => a.userId);
    if (orgs.length) {
      await db.query('BEGIN');
      try {
        for (const table of [
          'notifications',
          'presence_sessions',
          'presence_preferences',
          'group_messages',
          'chat_group_members',
          'chat_groups',
          'direct_messages',
          'chat_files',
          'daily_reviews',
          'comments',
          'milestones',
          'tickets',
          'ticket_categories',
          'projects',
          'audit_events',
          'subscriptions',
          'memberships',
        ])
          await db.query('DELETE FROM ' + table + ' WHERE organisation_id=ANY($1::uuid[])', [orgs]);
        await db.query('DELETE FROM organisations WHERE id=ANY($1::uuid[])', [orgs]);
        await db.query('DELETE FROM sessions WHERE user_id=ANY($1::uuid[])', [users]);
        await db.query('DELETE FROM users WHERE id=ANY($1::uuid[])', [users]);
        await db.query('COMMIT');
      } catch (e) {
        await db.query('ROLLBACK');
        throw e;
      }
    }
    await db.query('DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE email=$1)', [
      provisioningOwner.email,
    ]);
    await db.query('DELETE FROM users WHERE email=$1', [provisioningOwner.email]);
    await db.end();
  }
});
