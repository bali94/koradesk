require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MODULE_METADATA, GUARDS_METADATA, PATH_METADATA } = require('@nestjs/common/constants');
const { AppModule } = require('../api-dist/src/app.module');
const { SessionGuard, TenantGuard } = require('../api-dist/src/core/guards');
const { OperatorService } = require('../api-dist/src/features/operator/operator.service');
const { TicketService } = require('../api-dist/src/features/ticket/ticket.service');
const { ProjectService } = require('../api-dist/src/features/project/project.service');
const { WebsiteService } = require('../api-dist/src/features/website/website.service');
const { isAllowedCorsOrigin } = require('../api-dist/src/bootstrap');

test('all feature modules wire a separate controller and injectable service', () => {
  const features = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule).slice(1);
  assert.equal(features.length, 14);
  for (const feature of features) {
    const [controller] = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, feature);
    const [service] = Reflect.getMetadata(MODULE_METADATA.PROVIDERS, feature);
    assert.notEqual(controller, service);
    assert.deepEqual(Reflect.getMetadata('design:paramtypes', controller), [service]);
    const route = Reflect.getMetadata(PATH_METADATA, controller);
    if (!['auth', 'health', 'dev'].includes(route)) {
      const guards = Reflect.getMetadata(GUARDS_METADATA, controller);
      assert.ok(guards.includes(SessionGuard), `${route}: session required`);
      if (!['billing', 'operator'].includes(route))
        assert.ok(guards.includes(TenantGuard), `${route}: tenant required`);
    }
  }
});

test('ordinary tenant admin cannot list or modify platform subscriptions', async () => {
  const service = new OperatorService({
    query() {
      assert.fail('Forbidden call reached database');
    },
  });
  const request = { user: { is_operator: false }, context: { role: 'admin' } };
  await assert.rejects(service.list(request), (e) => e.getStatus() === 403);
  await assert.rejects(service.update(request, 'any', {}), (e) => e.getStatus() === 403);
});

test('ticket queries still carry organisation and requester constraints', async () => {
  let call;
  const service = new TicketService({
    async query(sql, values) {
      call = { sql, values };
      return { rows: [] };
    },
  });
  const context = { organisationId: 'tenant-a', role: 'requester', userId: 'employee-a' };
  await service.list({ context });
  assert.deepEqual(call.values, ['tenant-a', 'requester', 'employee-a']);
  assert.match(call.sql, /organisation_id=\$1/);
  assert.match(call.sql, /created_by=\$3/);
});

test('platform operator has no automatic access to tenant data', async () => {
  const guard = new TenantGuard({
    async query() {
      return { rowCount: 0, rows: [] };
    },
  });
  const request = {
    user: { id: 'owner', is_operator: true },
    headers: { 'x-organisation-id': 'd42cb9d0-c046-47a0-9b62-5a165c19e280' },
  };
  await assert.rejects(
    guard.canActivate({
      getHandler: () => () => {},
      switchToHttp: () => ({ getRequest: () => request }),
    }),
    (e) => e.getStatus() === 403,
  );
});

test('only admins and managers can delete tickets and projects', async () => {
  const noDb = {
    connect() {
      assert.fail('Forbidden deletion reached database');
    },
    query() {
      assert.fail('Forbidden deletion reached database');
    },
  };
  const ticketService = new TicketService(noDb);
  const projectService = new ProjectService(noDb);
  const sampleId = 'd42cb9d0-c046-47a0-9b62-5a165c19e280';

  for (const role of ['member', 'requester']) {
    const req = { context: { organisationId: sampleId, userId: sampleId, role } };
    await assert.rejects(ticketService.remove(req, sampleId), (e) => e.getStatus() === 403);
    await assert.rejects(projectService.remove(req, sampleId), (e) => e.getStatus() === 403);
  }
});

test('website color update succeeds with empty optional fields and media rejects unsafe mime', async () => {
  const sampleId = 'd42cb9d0-c046-47a0-9b62-5a165c19e280';
  let updateValues = null;
  const websiteService = new WebsiteService({
    async query(sql, values) {
      if (sql.includes('SELECT * FROM organisation_websites')) {
        return { rows: [{ organisation_id: sampleId, is_published: true, logo_url: '' }] };
      }
      if (sql.includes('UPDATE organisation_websites')) {
        updateValues = values;
        return {
          rows: [
            {
              organisation_id: sampleId,
              primary_color: values[6],
              secondary_color: values[7],
              logo_url: values[5],
            },
          ],
        };
      }
      return { rowCount: 0, rows: [] };
    },
  });

  const adminReq = { context: { organisationId: sampleId, userId: sampleId, role: 'admin' } };
  const updated = await websiteService.update(adminReq, {
    title: 'Ma Société',
    tagline: '',
    about_text: '',
    logo_url: '',
    primary_color: '#0EA5E9',
    secondary_color: '#10b981',
  });
  assert.equal(updated.primary_color, '#0ea5e9');
  assert.equal(updated.secondary_color, '#10b981');
  assert.equal(updateValues[5], '');

  await assert.rejects(
    websiteService.uploadMedia(adminReq, {
      originalname: 'script.html',
      mimetype: 'text/html',
      buffer: Buffer.from('<script>alert(1)</script>'),
    }),
    (e) => e.getStatus() === 400,
  );
});

test('CORS strictly rejects untrusted external origins', () => {
  const allowed = ['https://www.koradesk.net', 'https://koradesk.net'];
  assert.equal(isAllowedCorsOrigin('https://www.koradesk.net', allowed), true);
  assert.equal(isAllowedCorsOrigin('https://sirius.koradesk.net', allowed), true);
  assert.equal(isAllowedCorsOrigin('http://localhost:8080', allowed), true);
  assert.equal(isAllowedCorsOrigin('https://evil-attacker.com', allowed), false);
  assert.equal(isAllowedCorsOrigin('http://www.koradesk.net', allowed), false);
});
