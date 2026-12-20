import { expect } from '@playwright/test';
import { checkComponents } from './components.mjs';

await checkComponents([320, 390, 1280], async (page, width) => {
  const example = page.locator('#calendar-example');
  const mode = example.getByLabel('Exempel på kalenderlänk');
  const button = name => example.getByRole('button', { name, exact: true });
  const link = example.getByLabel('Privat kalenderlänk');
  await example.getByRole('link', { name: 'Prenumerera på kalender' }).click();
  await expect(page).toHaveURL(/#calendar$/);
  for (const [provider, step] of [
    ['Google Kalender', 'Från webbadress'],
    ['Apple Kalender', 'Ny kalenderprenumeration'],
    ['Outlook', 'Prenumerera från webben'],
    ['Hur visas mina svar?', 'Ett nej'],
  ]) {
    const summary = example.locator('summary').filter({ hasText: provider });
    await summary.press('Enter');
    await expect(example.getByText(step, { exact: false }).first()).toBeVisible();
  }

  await button('Skapa kalenderlänk').click();
  await expect(link).toHaveValue(/^https:\/\/example\.invalid\//);
  const first = await link.inputValue();
  const copy = button('Kopiera kalenderlänken');
  // Simulate denied clipboard access without writing to the system clipboard.
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await copy.click();
  await expect(link).toBeFocused();
  expect(await link.evaluate(field => field.value.slice(field.selectionStart, field.selectionEnd))).toBe(first);
  await button('Byt länk').click();
  await expect(button('Avbryt')).toBeFocused();
  await button('Avbryt').press('Enter');
  await expect(link).toHaveValue(first);
  await button('Byt länk').click();
  await button('Bekräfta byte').click();
  await expect(link).not.toHaveValue(first);
  await button('Stäng av').click();
  await expect(button('Bekräfta avstängning')).toBeVisible();
  expect(await example.locator('#calendar').evaluate(section => section.scrollWidth <= section.clientWidth),
    `Calendar section overflows at ${width}px`).toBe(true);
  await button('Bekräfta avstängning').click();
  await expect(link).toHaveCount(0);
  await expect(button('Skapa kalenderlänk')).toBeEnabled();

  await mode.selectOption('Aktiv länk');
  await expect(link).toHaveCount(0);
  await expect(button('Byt länk')).toBeEnabled();
  await mode.selectOption('Sparar');
  await expect(button('Skapa kalenderlänk')).toBeDisabled();
  await mode.selectOption('Inloggning ändrad');
  await expect(example.getByRole('alert')).toContainText('Ladda om');
  await expect(example.getByRole('button')).toHaveCount(0);
  await mode.selectOption('Fel');
  await button('Försök igen').click();
  await expect(button('Skapa kalenderlänk')).toBeEnabled();
});
