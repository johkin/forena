import { expect } from '@playwright/test';
import { checkComponents } from './components.mjs';

await checkComponents([320, 390, 1440], async page => {
  const view = page.locator('#player-evaluation-example');
  const select = view.getByLabel('Exempeltillstånd');
  await select.selectOption('matrix');
  await view.getByLabel('Alex Exempel: Ambition').fill('8');
  await view.getByText('Spara betyg', { exact: true }).click();
  await expect(view.getByText('Ändringen har sparats.')).toBeVisible();
  await view.getByText('Gruppförslag', { exact: true }).click();
  await expect(view.locator('.extension-view-groups')).toContainText('Alex Exempel');
  await select.selectOption('conflict');
  const score = view.getByLabel('Robin Exempel: Spelförståelse');
  await score.fill('4');
  await view.getByText('Spara betyg', { exact: true }).click();
  await expect(view.getByText('Läs in aktuella värden', { exact: true })).toBeVisible();
  await expect(score).toHaveValue('4');
  await select.selectOption('leader');
  await expect(view.getByText('Aktuella betyg')).toBeVisible();
  await expect(view.locator('summary')).toHaveCount(0);
});
