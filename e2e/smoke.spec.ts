import { type Page } from '@playwright/test';
import { test, expect } from './telemetry';

// Each test runs in a fresh browser context (fresh IndexedDB), so the journeys are independent.
// The seeded first-run state is two empty lists: Groceries and Reading.

async function createList(page: Page, name: string): Promise<void> {
  // The "n" shortcut asks for a name through window.prompt (DomPrompt).
  page.once('dialog', (dialog) => void dialog.accept(name));
  await page.keyboard.press('n');
}

test('boots: seeded lists render and / selects nothing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reading' })).toBeVisible();
  await expect(page.getByText('Pick a list, or press n to create one.')).toBeVisible();
});

test('keyboard "n" + prompt creates a list, selects it, updates the URL, toasts', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();

  await createList(page, 'Books');

  await expect(page.getByRole('heading', { name: 'Books' })).toBeVisible();
  await expect(page).toHaveURL(/\/list\/.+/);
  await expect(page.getByText('New list: Books')).toBeVisible();
});

test('adds an item and toggles it done against real IndexedDB', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Groceries' }).click();

  await page.getByPlaceholder('Add an item…').fill('Milk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Milk' })).toBeVisible();
  await expect(page.getByText('1 remaining')).toBeVisible();

  await page.getByRole('checkbox').check();
  await expect(page.getByText('0 remaining')).toBeVisible();
});

test('rejects an over-long label inline without adding the item', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Groceries' }).click();
  await expect(page.getByText('0 remaining')).toBeVisible();

  await page.getByPlaceholder('Add an item…').fill('x'.repeat(81));
  await page.getByRole('button', { name: 'Add', exact: true }).click();

  await expect(page.getByText(/Too long/)).toBeVisible();
  await expect(page.getByText('0 remaining')).toBeVisible();
});

test('renames an item inline: Enter commits, Escape discards', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Groceries' }).click();
  await page.getByPlaceholder('Add an item…').fill('Milk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Milk' })).toBeVisible();

  // The edit draft lives on TodoItemStore; this proves the view binds it in a real browser.
  await page.getByRole('button', { name: 'Milk' }).dblclick();
  await page.getByRole('textbox').filter({ hasNotText: 'Add an item' }).last().fill('Oat milk');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Oat milk' })).toBeVisible();

  await page.getByRole('button', { name: 'Oat milk' }).dblclick();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('Discarded');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Oat milk' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Discarded' })).toHaveCount(0);
});

test('deletes an item, and the delete lands in the audit log', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Groceries' }).click();
  await page.getByPlaceholder('Add an item…').fill('Milk');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('button', { name: /Audit log \(1\)/ })).toBeVisible();

  await page
    .getByRole('listitem')
    .filter({ hasText: 'Milk' })
    .getByRole('button', { name: 'Delete item' })
    .click();
  await expect(page.getByRole('button', { name: 'Milk' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Audit log \(2\)/ })).toBeVisible();
});

test('persists through a reload and restores selection from the deep-link URL', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Groceries' })).toBeVisible();

  await createList(page, 'Persist me');
  await expect(page.getByRole('heading', { name: 'Persist me' })).toBeVisible();
  await page.getByPlaceholder('Add an item…').fill('Survives reload');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  // The item renders optimistically; the audit entry lands only after the put persisted.
  // Reloading before it would race the simulated persistence latency.
  await expect(page.getByRole('button', { name: /Audit log \(1\)/ })).toBeVisible();

  // Cold boot on /list/<id>: hydration from real IndexedDB + URL-driven selection (rule 20 path).
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Persist me' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Survives reload' })).toBeVisible();
});
