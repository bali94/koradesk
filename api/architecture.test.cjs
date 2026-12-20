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
const { DocumentService } = require('../api-dist/src/features/document/document.service');
const { AuditService } = require('../api-dist/src/features/audit/audit.service');
const {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  generateTotpCode,
  verifyTotpCode,
  generateBackupCodes,
  hashBackupCode,
  sign2faChallenge,
  verify2faChallenge,
} = require('../api-dist/src/features/auth/totp.util');
const { isAllowedCorsOrigin } = require('../api-dist/src/bootstrap');
const {
  parseFneInvoiceText,
  parseFneUploadedFile,
  parseBankStatementText,
  numberToFrenchWords,
  buildMissionLetterDocx,
  buildMissionLetterPdf,
} = require('../api-dist/src/features/accounting/accounting.parsers');

test('all feature modules wire a separate controller and injectable service', () => {
  const features = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule).slice(1);
  assert.equal(features.length, 17);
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

test('accounting parsers extract FNE invoices, detect missing bank pages and build DOCX letters', async () => {
  const fneText = `SOCIETE IVOIRIENNE D'ARTICLE DE MENAGE
NCC : 0175265N
Date et heure :07/01/2026 08:35:01
Mode de paiement :Chèque
Facture de vente Nº 0175265N26000002252
Client
Nom :DISMA-CI
NCC :0601425B
RéfDésignationP.U HTQtéUnitéTaxes (%)Rem. (%)Montant HT
1000NAS-T12N1 - SPLIT 12.000 BTU NASCO
82 6271UNTVA (18)082 627
TOTAL HT309 322
TVA55 678
TOTAL TTC365 000
AUTRES TAXES0
TOTAL A PAYER365 000
RESUME DE LA FACTURE
CATEGORIESOUS-TOTALTAUX (%)TOTAL TAXES
TVA normal - TVA sur HT 18,00% - A309 32218%55 678`;

  const parsed = parseFneInvoiceText(fneText, 'sociam.pdf', '0601425B');
  assert.equal(parsed.invoice_number, '0175265N26000002252');
  assert.equal(parsed.direction, 'purchase');
  assert.equal(parsed.journal_code, 'ACHT');
  assert.equal(parsed.total_ht, 309322);
  assert.equal(parsed.total_tva, 55678);
  assert.equal(parsed.total_ttc, 365000);
  assert.equal(parsed.arithmetic_ok, true);
  assert.equal(parsed.is_asset_alert, true);
  assert.equal(parsed.account_code, '244100');

  const bankSample = `BANQUE ATLANTIQUE\nPage\n1 / 9\nPage\n2 / 9\nPage\n4 / 9\nPage\n6 / 9`;
  const bank = parseBankStatementText(bankSample, 4, 'baci.pdf');
  assert.equal(bank.pages_expected, 9);
  assert.ok(bank.missing_pages.includes(5));

  assert.equal(
    numberToFrenchWords(4850000),
    'Quatre millions huit cent cinquante mille Francs CFA',
  );

  const sampleLetter = {
    reference: '008/2026',
    cabinet_name: 'EXPERTIZ POOL',
    cabinet_network: 'Membre du réseau Empacta',
    brand_color: '#0369A1',
    signatory_name: 'Lassana Ouédraogo',
    signatory_title: 'Associé, Manager technique',
    signatory_ref: 'N° lo/aa/08/2026',
    client_name: 'DISMA-CI',
    client_subtitle: 'Leader de la distribution alimentaire',
    legal_form: 'S.A',
    director_name: 'M. Koné',
    director_title: 'PDG',
    activity_sector: 'Commerce & Distribution',
    missions: [
      { label: 'Tenue comptable', monthly: 300000, annual: 3600000 },
      { label: 'Élaboration du bilan', monthly: 0, annual: 1000000 },
    ],
    total_annual: 4600000,
    effective_date: '2026-08-01',
  };
  // Minimal valid 1x1 PNG buffer
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
  const logoAsset = { data: tinyPng, mime_type: 'image/png' };

  const docxBuf = await buildMissionLetterDocx(sampleLetter, logoAsset);
  assert.ok(Buffer.isBuffer(docxBuf) && docxBuf.length > 4000);
  assert.equal(docxBuf.subarray(0, 2).toString('utf8'), 'PK');

  const pdfBuf = await buildMissionLetterPdf(sampleLetter, logoAsset);
  assert.ok(Buffer.isBuffer(pdfBuf) && pdfBuf.length > 3000);
  assert.equal(pdfBuf.subarray(0, 5).toString('utf8'), '%PDF-');
});

test('document folder access control enforces restricted visibility and read-only permissions', async () => {
  const orgId = 'bbdb989a-58c0-4df8-8839-2256e7f39f57';
  const folderId = '11111111-1111-4111-8111-111111111111';
  const adminId = '22222222-2222-4222-8222-222222222222';
  const viewerId = '33333333-3333-4333-8333-333333333333';
  const outsiderId = '44444444-4444-4444-8444-444444444444';

  const docService = new DocumentService({
    async query(sql, values) {
      if (sql.includes('FROM document_folders f')) {
        const uid = values[1];
        return {
          rows: [
            {
              id: folderId,
              organisation_id: orgId,
              name: 'Dossier Confidentiel',
              access_scope: 'restricted',
              created_by: adminId,
              explicit_permission: uid === viewerId ? 'view' : null,
            },
          ],
        };
      }
      return { rows: [], rowCount: 0 };
    },
  });

  // Unauthorized member receives 403 on restricted folder
  await assert.rejects(
    docService.assertCanViewFolder(
      { context: { organisationId: orgId, userId: outsiderId, role: 'member' } },
      folderId,
    ),
    (e) => e.getStatus() === 403,
  );

  // Granted viewer can view, but cannot edit/upload (403)
  const viewRes = await docService.assertCanViewFolder(
    { context: { organisationId: orgId, userId: viewerId, role: 'member' } },
    folderId,
  );
  assert.equal(viewRes.permission, 'view');
  await assert.rejects(
    docService.assertCanEditFolder(
      { context: { organisationId: orgId, userId: viewerId, role: 'member' } },
      folderId,
    ),
    (e) => e.getStatus() === 403,
  );

  // Admin has full manage rights
  const adminRes = await docService.assertCanEditFolder(
    { context: { organisationId: orgId, userId: adminId, role: 'admin' } },
    folderId,
  );
  assert.equal(adminRes.permission, 'manage');
});

test('2FA TOTP crypto, encryption, backup codes, challenge tokens and AuditService role guard work', async () => {
  const secret = generateTotpSecret();
  assert.ok(secret.length >= 32);

  const enc = encryptTotpSecret(secret);
  assert.ok(enc.startsWith('v1:'));
  assert.equal(decryptTotpSecret(enc), secret);

  const now = 1760000000000;
  const code = generateTotpCode(secret, Math.floor(now / 30000));
  assert.equal(code.length, 6);
  assert.equal(verifyTotpCode(secret, code, now), true);
  assert.equal(verifyTotpCode(secret, '000000', now), code === '000000');

  const backups = generateBackupCodes(8);
  assert.equal(backups.plain.length, 8);
  assert.equal(backups.hashes.length, 8);
  assert.equal(hashBackupCode(backups.plain[0]), backups.hashes[0]);

  const token = sign2faChallenge('user-123', 60);
  assert.equal(verify2faChallenge(token), 'user-123');
  assert.equal(verify2faChallenge(token + 'tampered'), null);

  const auditService = new AuditService({
    query() {
      assert.fail('Non-manager audit query reached database');
    },
  });
  for (const role of ['member', 'requester']) {
    const req = { context: { organisationId: 'org-1', userId: 'u-1', role } };
    await assert.rejects(auditService.list(req, {}), (e) => e.getStatus() === 403);
    await assert.rejects(auditService.exportCsv(req, {}), (e) => e.getStatus() === 403);
  }
});

test('creating a client folder auto-creates selected default and custom subfolders', async () => {
  const orgId = 'bbdb989a-58c0-4df8-8839-2256e7f39f57';
  const adminId = '22222222-2222-4222-8222-222222222222';
  const insertedFolders = [];
  let seq = 1;
  const docService = new DocumentService({
    async query(sql, values) {
      if (sql.includes('INSERT INTO document_folders')) {
        const row = {
          id: `00000000-0000-4000-8000-00000000000${seq++}`,
          organisation_id: values[0],
          parent_id: values[1],
          folder_kind: values[2],
          name: values[3],
          description: values[4],
          client_name: values[5],
          access_scope: values[6],
          created_by: values[7],
        };
        insertedFolders.push(row);
        return { rows: [row] };
      }
      return { rows: [], rowCount: 0 };
    },
  });

  const res = await docService.createFolder(
    { context: { organisationId: orgId, userId: adminId, role: 'admin' } },
    {
      name: 'DISMA-CI SARL',
      folder_kind: 'client',
      access_scope: 'all',
      subfolders: [
        { name: 'FNE', folder_kind: 'fne' },
        { name: 'Relevés Bancaires', folder_kind: 'bank' },
        { name: 'Lettres de mission', folder_kind: 'mission_letters' },
        { name: 'Historique des modifications', folder_kind: 'history' },
        { name: 'Déclarations TVA', folder_kind: 'custom' },
      ],
    },
  );

  assert.equal(res.folder_kind, 'client');
  assert.equal(res.subfolder_count, 5);
  assert.equal(insertedFolders.length, 6);
  assert.equal(insertedFolders[0].parent_id, null);
  for (let i = 1; i < insertedFolders.length; i++) {
    assert.equal(insertedFolders[i].parent_id, insertedFolders[0].id);
    assert.equal(insertedFolders[i].client_name, 'DISMA-CI SARL');
  }
});

test('FNE multi-format parser extracts invoices from CSV, Excel XLSX, JSON, XML and ZIP archives', async () => {
  const JSZip = require('jszip');
  const XLSX = require('xlsx');
  const dossierNcc = '0601425B';
  const dummyPdf = async () => ({ text: '' });

  // 1. CSV DGI export
  const csvBuf = Buffer.from(
    '\uFEFFNuméro Facture;Date;Fournisseur;NCC Fournisseur;Client;NCC Client;Montant HT;TVA;Total TTC;Désignation\r\n' +
      '0409942R26000000010;05/01/2026;LESAFFRE IVOIRE;0409942R;DISMA-CI;0601425B;2 400 000;0;2 400 000;Levure\r\n' +
      '0175265N26000002252;07/01/2026;SOCIAM;0175265N;DISMA-CI;0601425B;309 322;55 678;365 000;SPLIT NASCO\r\n',
    'utf8',
  );
  const csvRes = await parseFneUploadedFile(
    { buffer: csvBuf, originalname: 'export_fne.csv' },
    dossierNcc,
    dummyPdf,
  );
  assert.equal(csvRes.length, 2);
  assert.equal(csvRes[0].invoice_number, '0409942R26000000010');
  assert.equal(csvRes[0].invoice_date, '2026-01-05');
  assert.equal(csvRes[0].tva_rate, 0);
  assert.equal(csvRes[1].is_asset_alert, true);
  assert.equal(csvRes[1].account_code, '244100');

  // 2. Excel (.xlsx) DGI export
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['EXPORT FNE DGI - JANVIER 2026'],
    ['Référence FNE', 'Date émission', 'Émetteur', 'NCC Émetteur', 'Client', 'NCC Client', 'Total HT', 'Montant TVA', 'Total à payer'],
    ['0332268W26000000004', '05/01/2026', 'NUTRI FOOD', '0332268W', 'DISMA-CI', '0601425B', 5137900, 924822, 6062722],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Factures');
  const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const xlsxRes = await parseFneUploadedFile(
    { buffer: xlsxBuf, originalname: 'factures_fne.xlsx' },
    dossierNcc,
    dummyPdf,
  );
  assert.equal(xlsxRes.length, 1);
  assert.equal(xlsxRes[0].total_ttc, 6062722);
  assert.equal(xlsxRes[0].direction, 'purchase');
  assert.equal(xlsxRes[0].arithmetic_ok, true);

  // 3. JSON DGI export
  const jsonBuf = Buffer.from(
    JSON.stringify({
      invoices: [
        {
          reference: '0601425B26000000099',
          date: '2026-01-12',
          supplier: { name: 'DISMA-CI', ncc: '0601425B' },
          client: { name: 'CLIENT ABIDJAN', ncc: '9988776A' },
          totalHt: 1000000,
          vatAmount: 180000,
          totalTtc: 1180000,
        },
      ],
    }),
    'utf8',
  );
  const jsonRes = await parseFneUploadedFile(
    { buffer: jsonBuf, originalname: 'fne_api.json' },
    dossierNcc,
    dummyPdf,
  );
  assert.equal(jsonRes.length, 1);
  assert.equal(jsonRes[0].direction, 'sale');
  assert.equal(jsonRes[0].journal_code, 'VTES');
  assert.equal(jsonRes[0].third_party_account, '4119988776');

  // 4. XML DGI export
  const xmlBuf = Buffer.from(
    `<factures><facture><reference>0045579J26000000003</reference><date>08/01/2026</date><fournisseur><nom>SIC</nom><ncc>0045579J</ncc></fournisseur><client><nom>DISMA-CI</nom><ncc>0601425B</ncc></client><totalHt>61020</totalHt><totalTva>10984</totalTva><totalTtc>72004</totalTtc></facture></factures>`,
    'utf8',
  );
  const xmlRes = await parseFneUploadedFile(
    { buffer: xmlBuf, originalname: 'fne.xml' },
    dossierNcc,
    dummyPdf,
  );
  assert.equal(xmlRes.length, 1);
  assert.equal(xmlRes[0].total_ttc, 72004);

  // 5. ZIP archive containing both CSV and JSON
  const zip = new JSZip();
  zip.file('lot1.csv', csvBuf);
  zip.file('lot2.json', jsonBuf);
  const zipBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const zipRes = await parseFneUploadedFile(
    { buffer: zipBuf, originalname: 'archive_fne_dgi.zip' },
    dossierNcc,
    dummyPdf,
  );
  assert.equal(zipRes.length, 3);
});
