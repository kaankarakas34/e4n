import assert from 'node:assert/strict';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import nodemailer from 'nodemailer';

assert.equal(process.env.DB_HOST, '127.0.0.1');
assert.equal(process.env.DB_USER, 'e4n_test');
assert.match(process.env.DB_NAME, /^e4n_offer_contract_328_browser(?:_\w+)?$/);
assert.ok(Number(process.env.DB_PORT) >= 49152 && !process.env.DATABASE_URL && !process.env.POSTGRES_URL);
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
Object.assign(process.env, {
  NODE_ENV: 'test',
  VERCEL: '1',
  JWT_SECRET: 'member-entry-browser-local-only',
  MEMBERSHIP_OFFER_CHECKOUT: 'true',
  MEMBERSHIP_OFFER_VISITS_FROM: new Date(Date.now() - 3600000).toISOString(),
  HEADLESS_LMS_ENABLED: 'false',
});
nodemailer.createTransport = () => ({
  sendMail: async ({ to }) => {
    assert.match(to, /@example\.invalid$/);
    return { messageId: 'membership-entry-fixture' };
  },
});
const { default: pool } = await import('../src/config/db.js');
const { applyVersionedSchema } = await import('../src/config/versioned-schema.js');
const { default: app } = await import('../src/index.js');
const previewPort = Number(process.argv[3]);
assert.ok(Number.isInteger(previewPort) && previewPort >= 49152 && previewPort <= 65535);
const preview = spawn(process.execPath, ['scripts/seo-preview.mjs'], {
  env: { ...process.env, PORT: String(previewPort) }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
});
const previewReady = Promise.race([
  once(preview.stdout, 'data'),
  once(preview, 'exit').then(() => { throw new Error('Preview could not start.'); }),
]);
const server = createServer(app);
let browser;
const password = 'EntryFixture_726!';

try {
  const [ready] = await previewReady;
  assert.match(ready.toString(), /4178|SEO preview|Local|http:\/\//i);
  await applyVersionedSchema();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const web = 'http://127.0.0.1:' + previewPort;
  const api = 'http://127.0.0.1:' + server.address().port;
  const { rows: [sponsor] } = await pool.query(`
    INSERT INTO users(name,email,profession,account_status,role)
    VALUES('Fixture sponsor','entry-sponsor@example.invalid','Fixture sponsor profession','ACTIVE','MEMBER') RETURNING id
  `);
  const { rows: [previous] } = await pool.query(`
    INSERT INTO public_visitors(name,email,profession,source,inviter_id)
    VALUES('Legacy applicant','entry-legacy@example.invalid','Legacy trade','on_degerlendirme',$1) RETURNING id
  `, [sponsor.id]);
  const auth = '/auth/register';
  const legacy = ['/ziyaretci-basvurusu', '/ziyaretci-ol', '/basvuru', '/degerlendirme', '/degerlendirme-basvurusu'];
  const query = '?refId=' + sponsor.id + '&token=fixture-invitation&source=old-link';

  browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === web && url.pathname.startsWith('/api/')) {
      return route.fulfill({ response: await route.fetch({ url: api + url.pathname + url.search }) });
    }
    if (url.origin === web) return route.continue();
    return route.abort();
  });

  const page = await context.newPage();
  const browserErrors = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  for (const entry of legacy) {
    await page.goto(web + entry + query);
    await page.waitForURL(web + auth + query);
    await page.getByRole('button', { name: 'Hesap oluştur', exact: true }).waitFor();
  }
  const values = {
    'Ad Soyad': 'Mobil Aday', 'E-posta Adresi': 'entry-mobile@example.invalid',
    '05xx xxx xx xx': '05000000000', 'Meslek seçmek için yazın...': 'Fixture Mobile Trade',
    'Şifre Oluştur': password, 'Şifre Tekrar': password,
  };
  for (const [placeholder, value] of Object.entries(values)) {
    await page.getByPlaceholder(placeholder, { exact: true }).fill(value);
  }
  await page.getByLabel('Bulunduğunuz İl', { exact: true }).selectOption('İstanbul');
  await page.getByLabel('Şirket İsmi', { exact: true }).fill('Mobil Aday Şirketi');
  await page.getByLabel('VKN veya TCKN').fill('0000000328');
  await page.getByLabel('Vergi Dairesi', { exact: true }).fill('Fixture tax office');
  await page.getByLabel('Fatura Adresi', { exact: true }).fill('Fixture billing address');
  await page.locator('#kvkk-consent').check();
  await page.locator('#explicit-consent').check();
  await page.getByRole('button', { name: 'Hesap oluştur', exact: true }).click();
  await page.getByText('Hesabınız oluşturuldu', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Giriş yap', exact: true }).click();
  assert.equal(await page.getByLabel('E-posta Adresi').inputValue(), values['E-posta Adresi']);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click();
  await page.waitForURL(web + '/dashboard');

  await page.goto(web + '/ziyaretci-basvurusu?refId=' + sponsor.id);
  await page.waitForURL(web + '/dashboard?refId=' + sponsor.id);
  await page.getByRole('button', { name: 'Tanışma isteği gönder', exact: true }).click();
  await page.getByText('Tanışma isteğiniz kaydedildi', { exact: true }).waitFor();
  await page.reload();
  await page.getByText('Tanışma isteğiniz kaydedildi', { exact: true }).waitFor();

  const { rows } = await pool.query(`
    SELECT u.id,s.value,r.id AS request_id
    FROM users u JOIN membership_intro_requests r ON r.user_id=u.id
    JOIN system_settings s ON s.key='membership_referral:'||u.id::text WHERE u.email=$1
  `, [values['E-posta Adresi']]);
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0].value).referrerId, sponsor.id);
  const existingEmail = 'entry-existing@example.invalid';
  const registration = await fetch(api + '/api/auth/register', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      name: 'Existing Candidate', email: existingEmail, password, confirmPassword: password,
      phone: '05000000002', profession: 'Fixture Existing Trade', company: 'Fixture company',
      city: 'İstanbul', taxNumber: '0000000329', taxOffice: 'Fixture office',
      billingAddress: 'Fixture address', kvkkConsent: true, explicitConsent: true,
    }),
  });
  assert.equal(registration.status, 201);
  await page.evaluate(() => localStorage.clear());
  await page.goto(web + '/ziyaretci-ol?refId=' + sponsor.id);
  await page.waitForURL(web + auth + '?refId=' + sponsor.id);
  await page.getByRole('link', { name: 'Giriş yap', exact: true }).last().click();
  await page.waitForURL(web + '/auth/login?ref=' + sponsor.id);
  await page.getByLabel('Şifre', { exact: true }).waitFor();
  await page.getByLabel('E-posta Adresi').fill(existingEmail);
  await page.getByLabel('Şifre', { exact: true }).fill(password);
  const loginResult = page.waitForResponse(response => response.url().endsWith('/api/auth/login'));
  await page.getByRole('button', { name: 'Giriş Yap', exact: true }).click();
  assert.equal((await loginResult).status(), 200);
  await page.waitForURL(web + '/dashboard?ref=' + sponsor.id, { timeout: 10_000 }).catch(async error => {
    throw new Error('Unexpected existing-account destination ' + page.url(), { cause: error });
  });
  const introCommand = page.waitForRequest(request => request.url().endsWith('/api/membership/intro-request'));
  await page.getByRole('button', { name: 'Tanışma isteği gönder', exact: true }).click();
  assert.deepEqual((await introCommand).postDataJSON(), { ref: sponsor.id });
  await page.getByText('Tanışma isteğiniz kaydedildi', { exact: true }).waitFor();
  const { rows: [attribution] } = await pool.query(`
    SELECT s.value FROM users u
    JOIN system_settings s ON s.key='membership_referral:'||u.id::text WHERE u.email=$1
  `, [existingEmail]);
  assert.equal(JSON.parse(attribution.value).referrerId, sponsor.id);
  assert.equal(JSON.parse(attribution.value).source, 'INTRO_REQUEST');
  const repost = (body) => fetch(api + '/api/visitors/apply', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const retired = await repost({ source: 'on_degerlendirme', email: values['E-posta Adresi'] });
  assert.equal(retired.status, 410);
  const separate = await repost({ source: 'education_application', name: 'Course Applicant',
    email: 'entry-education@example.invalid', phone: '05000000001', profession: 'Fixture' });
  assert.equal(separate.status, 201);
  const { rows: visitors } = await pool.query('SELECT id,source FROM public_visitors ORDER BY source');
  assert.deepEqual(visitors, [{ id: (await separate.json()).id, source: 'education_application' },
    { ...previous, source: 'on_degerlendirme' }]);
  assert.deepEqual(browserErrors, []);
  console.log('E4N-328 PASS: five legacy links on mobile, referral and invitation query, signup, login, signed-in continuation, single request, retained history and separate application.');
} finally {
  await browser?.close();
  preview.kill();
  await new Promise(resolve => server.close(resolve));
  await pool.end();
}
