/*
 * End-to-end smoke test against a running stack (real browser, real API, real MongoDB).
 *
 *   E2E_BASE_URL=http://127.0.0.1:5180 node e2e/smoke.mjs
 *
 * Uses the locally installed Chrome/Edge via playwright-core (no browser download).
 * Covers: register → create business → create product → customer checkout → order
 * workflow → dashboard analytics → audit log, plus responsive checks at 9 widths
 * (no horizontal overflow) and console-error collection.
 * Note: the app keeps a live (SSE) connection open, so never wait for 'networkidle'.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:5180';
const OUT = process.env.E2E_OUT || path.resolve('e2e-output');
const WIDTHS = [320, 360, 375, 390, 414, 768, 1024, 1280, 1440];
const CANDIDATES = [
  process.env.E2E_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].filter(Boolean);

fs.mkdirSync(OUT, { recursive: true });
const stamp = Date.now();
const results = [];
const consoleErrors = [];
const step = async (name, fn) => {
  const started = Date.now();
  try {
    await fn();
    results.push({ step: name, ok: true, ms: Date.now() - started });
    console.log(`  ✓ ${name}`);
  } catch (error) {
    results.push({ step: name, ok: false, error: error.message.split('\n')[0] });
    console.log(`  ✗ ${name}: ${error.message.split('\n')[0]}`);
    throw error;
  }
};

function track(page, label) {
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource: the server responded with a status of (401|404|409)/.test(message.text())) {
      consoleErrors.push({ label, text: message.text().slice(0, 300) });
    }
  });
  page.on('pageerror', (error) => consoleErrors.push({ label, text: `pageerror: ${error.message}` }));
}

async function noHorizontalOverflow(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

const executablePath = CANDIDATES.find((candidate) => fs.existsSync(candidate));
if (!executablePath) throw new Error('No Chrome/Edge found. Set E2E_BROWSER.');
const browser = await chromium.launch({ executablePath, headless: true });

const owner = { name: 'Ayesha Owner', email: `owner${stamp}@example.com`, password: 'Passw0rd!e2e' };
const customer = { name: 'Ali Customer', email: `customer${stamp}@example.com`, password: 'Passw0rd!e2e' };
const businessName = `Ayesha Kitchen ${stamp}`;
const dishName = `Chicken Biryani ${stamp}`;
let businessUrl = '';
let orderNumber = '';

try {
  const ownerContext = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const ownerPage = await ownerContext.newPage();
  track(ownerPage, 'owner');

  await step('owner registers with "I want to sell"', async () => {
    await ownerPage.goto(`${BASE}/register`);
    await ownerPage.getByRole('radio', { name: 'I want to sell' }).click();
    await ownerPage.getByLabel('Full name').fill(owner.name);
    await ownerPage.getByLabel('Email').fill(owner.email);
    await ownerPage.getByLabel('Password').fill(owner.password);
    await ownerPage.getByRole('button', { name: 'Create account' }).click();
    await ownerPage.waitForURL('**/start');
  });

  await step('owner creates a home-chef business', async () => {
    await ownerPage.getByLabel('Business name').fill(businessName);
    await ownerPage.getByRole('button', { name: 'Create business' }).click();
    await ownerPage.waitForURL(/\/app\/[a-f0-9]{24}$/);
    businessUrl = ownerPage.url();
    await ownerPage.getByRole('heading', { name: /^Good (morning|afternoon|evening)/ }).waitFor();
    await ownerPage.getByText(/ready for customers/).waitFor();
    await ownerPage.getByText('No orders in this period').waitFor();
  });

  await step('owner creates and publishes a dish', async () => {
    await ownerPage.goto(`${businessUrl}/products/new`);
    await ownerPage.getByRole('textbox', { name: 'Name', exact: true }).fill(dishName);
    await ownerPage.getByRole('spinbutton', { name: 'Price', exact: true }).fill('650');
    await ownerPage.getByLabel('Description').fill('Fragrant basmati with spiced chicken.');
    await ownerPage.getByLabel('Status').selectOption('published');
    await ownerPage.getByRole('button', { name: 'Create' }).click();
    await ownerPage.waitForURL(/\/products\/[a-f0-9]{24}$/);
    await ownerPage.goto(`${businessUrl}/products`);
    await ownerPage.getByText(dishName).first().waitFor();
  });

  const customerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const customerPage = await customerContext.newPage();
  track(customerPage, 'customer');

  await step('customer registers on mobile', async () => {
    await customerPage.goto(`${BASE}/register`);
    await customerPage.getByLabel('Full name').fill(customer.name);
    await customerPage.getByLabel('Email').fill(customer.email);
    await customerPage.getByLabel('Password').fill(customer.password);
    await customerPage.getByRole('button', { name: 'Create account' }).click();
    await customerPage.waitForURL(`${BASE}/`);
  });

  await step('customer finds the dish via server-side search and adds it to the cart', async () => {
    await customerPage.getByLabel('Search products').fill(String(stamp));
    await customerPage.getByRole('button', { name: new RegExp(dishName) }).click();
    await customerPage.getByRole('dialog').getByRole('button', { name: 'Increase quantity' }).click();
    await customerPage.getByRole('dialog').getByRole('button', { name: /^Add/ }).click();
    await customerPage.getByText('Added to cart').waitFor();
  });

  await step('cart persists across reload and shows server prices', async () => {
    await customerPage.goto(`${BASE}/cart`);
    await customerPage.reload();
    await customerPage.getByText(dishName).waitFor();
    await customerPage.getByText(/Rs\s?1,300|PKR\s?1,300/).first().waitFor();
  });

  await step('customer checks out with delivery and cash on delivery', async () => {
    await customerPage.getByRole('link', { name: 'Continue to checkout' }).click();
    await customerPage.waitForURL('**/checkout');
    await customerPage.getByLabel('Street address').fill('House 14, Block 13-D');
    await customerPage.getByLabel('City').fill('Karachi');
    await customerPage.getByLabel('Phone number').fill('+923451112201');
    await customerPage.getByRole('button', { name: /Place order/ }).click();
    await customerPage.waitForURL(/\/orders\/[a-f0-9]{24}\?placed=1/);
    await customerPage.getByText('Order placed', { exact: true }).waitFor();
    orderNumber = (await customerPage.getByRole('heading', { level: 1 }).textContent()).trim();
  });

  await step('owner sees the order and moves it through the workflow', async () => {
    await ownerPage.goto(`${businessUrl}/orders`);
    await ownerPage.getByText(orderNumber).first().click();
    await ownerPage.waitForURL(/\/orders\/[a-f0-9]{24}$/);
    for (const label of ['Confirmed', 'Preparing', 'Ready', 'Out for delivery']) {
      await ownerPage.getByRole('button', { name: label, exact: true }).click();
      await ownerPage.getByText(new RegExp(`Order ${label.toLowerCase()}`)).first().waitFor();
    }
    await ownerPage.getByRole('button', { name: 'Completed', exact: true }).click();
    await ownerPage.getByRole('dialog').getByRole('button', { name: 'Complete' }).click();
    await ownerPage.getByText('Order completed').first().waitFor();
    await ownerPage.getByText('Paid').first().waitFor();
  });

  await step('customer sees the completed status', async () => {
    await customerPage.goto(`${BASE}/orders`);
    await customerPage.getByText('Completed').first().waitFor();
  });

  await step('dashboard reports revenue from the real order', async () => {
    await ownerPage.goto(businessUrl);
    await ownerPage.getByText(/Rs\s?1,300|PKR\s?1,300/).first().waitFor();
    await ownerPage.getByText(dishName.slice(0, 15)).first().waitFor();
  });

  await step('audit log records the workflow', async () => {
    await ownerPage.goto(`${businessUrl}/audit`);
    await ownerPage.getByText('Changed order status').first().waitFor();
    await ownerPage.getByText('Created a product').first().waitFor();
  });

  await step('customer cannot open the business workspace (API-enforced)', async () => {
    await customerPage.goto(businessUrl);
    await customerPage.getByText(/Business not found|Could not open this business/).waitFor();
  });

  await step('responsive: no horizontal overflow at 9 widths on key pages', async () => {
    const pages = [
      ['storefront', customerPage, `${BASE}/`],
      ['checkout-order', customerPage, `${BASE}/orders`],
      ['dashboard', ownerPage, businessUrl],
      ['orders', ownerPage, `${businessUrl}/orders`],
      ['products', ownerPage, `${businessUrl}/products`],
      ['settings', ownerPage, `${businessUrl}/settings/orders`]
    ];
    const failures = [];
    for (const [name, page, url] of pages) {
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width < 768 ? 800 : 900 });
        await page.goto(url);
        await page.waitForLoadState('load');
        await page.waitForTimeout(1200);
        if (!(await noHorizontalOverflow(page))) failures.push(`${name}@${width}`);
        if ([320, 390, 768, 1440].includes(width)) await page.screenshot({ path: path.join(OUT, `${name}-${width}.png`), fullPage: false });
      }
    }
    if (failures.length) throw new Error(`Horizontal overflow: ${failures.join(', ')}`);
  });

  await step('dark mode renders', async () => {
    await ownerPage.setViewportSize({ width: 1280, height: 860 });
    await ownerPage.emulateMedia({ colorScheme: 'dark' });
    await ownerPage.goto(businessUrl);
    await ownerPage.waitForLoadState('load');
    await ownerPage.waitForTimeout(1500);
    const theme = await ownerPage.evaluate(() => document.documentElement.dataset.theme);
    if (theme !== 'dark') throw new Error(`theme is ${theme}`);
    await ownerPage.screenshot({ path: path.join(OUT, 'dashboard-dark-1280.png') });
  });
} finally {
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ results, consoleErrors }, null, 2));
  const passed = results.filter((result) => result.ok).length;
  console.log(`\n${passed}/${results.length} steps passed · ${consoleErrors.length} console error(s)`);
  consoleErrors.slice(0, 10).forEach((error) => console.log(`  console[${error.label}]: ${error.text}`));
  if (passed !== results.length || consoleErrors.length) process.exitCode = 1;
}
