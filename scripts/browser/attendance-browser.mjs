import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { checkComponents } from './components.mjs';

async function verifyFocusContainment(page, dialog) {
  const controls = dialog.locator('button:enabled:visible, input:enabled:visible, summary:visible, a[href]:visible');
  await dialog.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(controls.last()).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(controls.first()).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(controls.last()).toBeFocused();
  await dialog.focus();
  await page.keyboard.press('Tab');
  await expect(controls.first()).toBeFocused();
  // Disabled or removed controls can leave the active element on body during an async save.
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(controls.last()).toBeFocused();
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await page.keyboard.press('Tab');
  await expect(controls.first()).toBeFocused();
  await dialog.focus();
}

async function verifyLayout(dialog, mode, width) {
  const layout = await dialog.evaluate(element => ({
    summaryHeight: element.querySelector('.attendance-summary').getBoundingClientRect().height,
    copyWidths: [...element.querySelectorAll('.person-selection-copy')].map(copy => copy.getBoundingClientRect().width),
    rowHeights: [...element.querySelectorAll('.person-selection-row')].map(row => row.getBoundingClientRect().height),
    avatarWidths: [...element.querySelectorAll('.person-selection-avatar')].map(avatar => avatar.getBoundingClientRect().width),
    shortcutLabelHeight: element.querySelector('.person-selection-shortcuts > span')?.getBoundingClientRect().height ?? 0,
  }));
  assert.ok(layout.summaryHeight < 160, `${mode}: summary too tall at ${width}px`);
  assert.ok(layout.copyWidths.every(size => size >= 100), `${mode}: participant text squeezed at ${width}px`);
  assert.ok(layout.rowHeights.every(size => size < 140), `${mode}: participant rows too tall at ${width}px`);
  assert.ok(layout.avatarWidths.every(size => size === 36), `${mode}: avatars squeezed at ${width}px`);
  assert.ok(layout.shortcutLabelHeight < 60, `${mode}: shortcut text squeezed at ${width}px`);
}

const modes = [
  'Ny rapport', 'Sparad rapport', 'Delvis registrerad', 'Återöppnad rapport',
  'Tom lista', 'Sparfel', 'Konflikt', 'Laddar', 'Läsfel',
];

await checkComponents([320, 375, 390, 768, 1280], async (page, width) => {
  const example = page.locator('#attendance-example');
  const open = example.getByRole('button', { name: 'Öppna närvaro' });
  const dialog = page.getByRole('dialog', { name: 'Rapportera närvaro' });
  const save = dialog.getByRole('button', { name: 'Spara närvaro', exact: true });
  const alex = dialog.getByRole('checkbox', { name: /Alex Andersson/ });
  const alva = dialog.getByRole('checkbox', { name: /Alva Lind/ });
  for (const mode of modes) {
    await example.getByLabel('Närvaroläge').selectOption(mode);
    await open.click();
    await expect(dialog).toBeVisible();
    const loading = dialog.getByText('Laddar närvaron…', { exact: true });
    if (mode === 'Laddar') await expect(loading).toBeVisible();
    else await expect(loading).toHaveCount(0);
    await verifyLayout(dialog, mode, width);
    if (mode === 'Ny rapport') {
      await save.click();
      await expect(dialog.getByText('Du rapporterar 0 närvarande. Alla i listan registreras som frånvarande.', { exact: true })).toBeVisible();
      await dialog.getByRole('button', { name: 'Avbryt bekräftelse' }).click();
      await dialog.getByRole('searchbox', { name: 'Sök deltagare' }).fill('Alva');
      await expect(dialog.getByRole('checkbox')).toHaveCount(1);
      await alva.check();
      await dialog.getByRole('searchbox', { name: 'Sök deltagare' }).clear();
      await dialog.getByRole('button', { name: 'Närvarande (1)', exact: true }).click();
      await expect(dialog.getByRole('checkbox')).toHaveCount(1);
      await expect(alva).toBeChecked();
    } else if (mode === 'Sparad rapport') {
      await expect(alex).toBeChecked();
    } else if (mode === 'Delvis registrerad' || mode === 'Återöppnad rapport') {
      await expect(dialog.getByText(/Gå igenom hela listan/)).toBeVisible();
    } else if (mode === 'Tom lista') {
      await expect(dialog.getByRole('checkbox')).toHaveCount(0);
    } else if (mode === 'Läsfel') {
      await expect(dialog.getByRole('alert')).toBeVisible();
      await expect(save).toBeDisabled();
    } else if (mode === 'Sparfel') {
      await alex.check();
      await save.click();
      await expect(dialog.getByRole('alert')).toBeVisible();
      await expect(alex).toBeChecked();
      await verifyFocusContainment(page, dialog);
    } else if (mode === 'Konflikt') {
      const kim = dialog.getByRole('checkbox', { name: /Kim Alexandra Berg Andersson/ });
      await expect(kim).not.toBeChecked();
      await alva.check();
      await save.click();
      await expect(dialog.getByRole('alert').first()).toBeVisible();
      await expect(alex).toBeChecked();
      await dialog.getByRole('button', { name: 'Läs in senaste rapporten för avstämning' }).click();
      await expect(dialog.getByRole('region', { name: 'Stäm av senaste rapporten' })).toBeVisible();
      await dialog.getByRole('button', { name: 'Använd senaste versionen och behåll mina val' }).click();
      await expect(alex).toBeChecked();
      await expect(alva).toBeChecked();
      await expect(kim).toBeChecked();
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${mode} overflows at ${width}px`);
    if (mode === 'Konflikt') {
      await save.click();
      await expect(example.getByText('Närvaron sparades i exemplet.')).toBeVisible();
    } else {
      await dialog.focus();
      await page.keyboard.press('Escape');
    }
    await expect(dialog).toHaveCount(0);
    await expect(open).toBeFocused();
  }
});
