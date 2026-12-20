import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { checkComponents } from './components.mjs';

await checkComponents([320, 390, 768, 1280], async (page, width) => {
  const open = page.getByRole('button', { name: 'Ny aktivitet', exact: true });
  const box = await open.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44);
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'Skapa aktivitet', exact: true });
  await expect(dialog.getByText('Kallelse & svarsregler', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Skicka nu', exact: true }).click();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  for (const clock of await dialog.locator('.activity-time-value').all()) {
    assert.ok(await clock.evaluate(element => element.scrollWidth <= element.clientWidth), `clock value overflows at ${width}px`);
  }
  for (const selector of ['.editor-section', '.editor-time-steppers', '.modal-actions', '.person-selection-row']) {
    await expect(dialog.locator(selector).first()).toBeAttached();
  }
  const datePanel = dialog.locator('.activity-date-alternative');
  await expect(datePanel.locator('input')).toBeHidden();
  await datePanel.locator('summary').click();
  await expect(datePanel.locator('input')).toBeVisible();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
});
