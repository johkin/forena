import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { checkComponents } from './components.mjs';

await checkComponents([320, 375, 390, 768, 1280], async (page, width) => {
  const example = page.locator('#team-roster-example');
  await expect(example).toBeVisible();
  for (const mode of ['members', 'profile', 'edit', 'groups', 'group', 'empty', 'loading', 'error', 'pending', 'denied']) {
    await example.getByLabel('Truppläge', { exact: true }).selectOption(mode);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${mode} overflows at ${width}px`);
  }
  await example.getByLabel('Truppläge', { exact: true }).selectOption('members');
  const headings = await example.locator('.squad-section h2').allTextContents();
  assert.match(headings[0], /Ledare/);
  assert.match(headings[1], /Spelare/);
  assert.match(headings[2], /Volontärer/);
  await example.getByLabel('Sök i truppen').fill('Alex');
  await expect(example.locator('.squad-person')).toHaveCount(1);
  await example.locator('.squad-person').click();
  await expect(example.getByRole('heading', { name: 'Målsmän', exact: true })).toBeVisible();
  await expect(example.getByRole('link', { name: '+46 70 123 45 67' })).toHaveAttribute('href', 'tel:+46701234567');
  await example.getByLabel('Truppläge', { exact: true }).selectOption('edit');
  await example.getByRole('textbox', { name: 'Namn', exact: true }).fill('Robin Ändrat namn');
  await example.getByRole('button', { name: 'Spara medlem' }).click();
  await expect(example.getByRole('heading', { name: 'Robin Ändrat namn' })).toBeVisible();
  await expect(example.getByText('Tränare · Lagledare', { exact: true })).toBeVisible();
  await expect(example.getByRole('heading', { name: 'Barn i laget' })).toBeVisible();
  await example.getByLabel('Truppläge', { exact: true }).selectOption('group');
  const available = example.locator('.squad-picker-list').first();
  await expect(available.getByRole('button')).toHaveCount(2); // The dual-role leader occurs once.
  await available.getByRole('button', { name: /Lägg till Robin/ }).click();
  await example.getByLabel('Sök medlemmar').fill('Kim');
  await example.getByLabel('Sök medlemmar').fill('');
  if (width <= 600) await example.getByRole('button', { name: 'I gruppen (2)', exact: true }).click();
  await expect(example.locator('.squad-picker-list').last().getByRole('button')).toHaveCount(2);
  await example.getByLabel('Gruppnamn', { exact: true }).fill('Lag Blå');
  await example.getByRole('button', { name: 'Spara grupp', exact: true }).click();
  await expect(example.getByRole('heading', { name: 'Lag Blå', exact: true })).toBeVisible();
  await example.getByRole('button', { name: 'Ta bort grupp', exact: true }).click();
  await expect(example.getByText('Ta bort Lag Blå? Medlemmarna finns kvar i laget.')).toBeVisible();
  await example.getByRole('button', { name: 'Avbryt', exact: true }).click();
  await expect(example.getByRole('button', { name: 'Ja, ta bort gruppen' })).toHaveCount(0);
  await example.getByRole('button', { name: 'Ta bort grupp', exact: true }).click();
  await example.getByRole('button', { name: 'Ja, ta bort gruppen' }).click();
  await example.getByRole('link', { name: 'Medlemmar', exact: true }).click();
  await expect(example.locator('.squad-count')).toContainText('3 av 3 medlemmar');
});
