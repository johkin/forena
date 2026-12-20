import { expect } from '@playwright/test';
import { checkComponents } from './components.mjs';

await checkComponents([320, 375, 390, 768, 1280], async page => {
  const view = page.locator('#rotation-example');
  await view.getByText('Rotationsträning i lagmenyn').click();
  const link = view.getByRole('link', { name: 'Rotationsträning' });
  await expect(link).toHaveAttribute('href', '/o/exempel/t/f2016/rotation');
  await expect(link).toHaveAttribute('aria-current', 'page');
  const mode = view.getByLabel('Exempel på rotationsschema');
  const button = name => view.getByRole('button', { name, exact: true });
  const calendar = page.getByRole('heading', { name: 'Lagkalender för ledare' }).locator('..');
  await expect(calendar.locator('.team-calendar [data-severity="warning"]')).toHaveCount(2);
  await expect(calendar).toContainText('Tilda Exempel · Nej');
  await calendar.getByRole('button', { name: 'Nästa vecka' }).click();
  await expect(calendar).toContainText('Inga aktiviteter den här veckan');
  await calendar.getByLabel('Veckovyns tillstånd').selectOption('cancelled');
  await expect(calendar.locator('[data-severity="warning"]')).toHaveCount(0);

  await expect(view).toContainText('1 av 2 träningar');
  await button('Ändra fördelning').click();
  await view.getByLabel(/Tilda Exempel/).check();
  await view.getByLabel(/Maja Exempel/).check();
  await expect(button('Spara vecka')).toBeDisabled();
  await view.getByLabel(/Maja Exempel/).uncheck();
  await button('Spara vecka').click();
  await button('Stäng').click();
  await button('Granska schema').click();
  await button('Publicera hela schemat').click();
  await expect(view).toContainText('Schemat är publicerat');

  await mode.selectOption('family');
  await view.locator('summary').filter({ hasText: 'Föreslå veckobyte' }).click();
  await view.getByLabel('Önskad vecka').selectOption('other');
  await expect(view.getByRole('alert')).toContainText('Hemmamatch');
  await button('Godkänn och skicka förslag').click();
  await expect(view).toContainText('Väntar på den andra familjens svar');
  await mode.selectOption('incoming');
  await expect(view.getByRole('alert')).toContainText('Tidskrock');
  await button('Acceptera veckobyte').click();
  await expect(view).toContainText('Bytet är genomfört');
});
