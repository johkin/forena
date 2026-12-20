import { expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { checkComponents } from './components.mjs';

async function checkMobileTeams(page) {
  const bar = page.locator('.mobile-bottom-navigation');
  const trigger = bar.getByRole('button', { name: 'Mina lag' });
  const panel = page.getByRole('dialog', { name: 'Mina lag' });
  const team = panel.getByRole('link', { name: /F2016.*Målsman/ });
  await trigger.click();
  await expect(team).toHaveAttribute('href', '#example-f2016');
  const bounds = await panel.boundingBox();
  const navigation = await bar.boundingBox();
  assert.ok(bounds && navigation && Math.abs(bounds.y + bounds.height - navigation.y) < 2);
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await team.click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#example-f2016$/);
}

await checkComponents([320, 390, 768, 1280], async (page, width) => {
  if (width < 768) await checkMobileTeams(page);
  const home = page.getByRole('region', { name: 'Min översikt – interaktivt exempel', exact: true });
  const rows = home.locator('.personal-calendar-section .personal-activity-row');
  const filters = home.getByRole('group', { name: 'Filtrera på lag', exact: true });
  const reply = home.getByRole('button', { name: /^Behöver svar/ });
  await expect(rows).toHaveCount(2);
  const names = home.locator('.overview-person-copy strong');
  await expect(names.locator('[aria-hidden]').filter({ hasText: /^Johan E$/ })).toHaveCount(2);
  await expect(names.locator('[aria-hidden]').filter({ hasText: /^Tilda$/ })).toHaveCount(2);
  await expect(names.filter({ hasText: /^Alex Exempel$/ })).toHaveCount(2);
  const largeText = await page.addStyleTag({ content: `
    html { font-size: 200% !important; }
    .overview-person-copy strong, .overview-person-copy > span, .overview-response-actions button { font-size: 1rem !important; }
  ` });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await largeText.evaluate(element => element.remove());

  await expect(reply).toHaveText('Behöver svar (1)');
  const permission = home.getByLabel('Behörighet i exemplet', { exact: true });
  await permission.selectOption('participant');
  await expect(reply).toHaveText('Behöver svar (0)');
  await expect(rows.getByRole('button', { name: 'Kommer: Tilda Exempel', exact: true })).toBeDisabled();
  await reply.click();
  await expect(rows).toHaveCount(0);
  await reply.click();
  await permission.selectOption('manager');
  await expect(reply).toHaveText('Behöver svar (1)');
  await expect(rows.getByRole('button', { name: 'Kommer: Tilda Exempel', exact: true })).toBeEnabled();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await filters.getByRole('button', { name: 'Exempelföreningen · Testlaget', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(reply).toHaveText('Behöver svar (0)');
  await reply.focus();
  await page.keyboard.press('Enter');
  await expect(reply).toHaveAttribute('aria-pressed', 'true');
  await expect(rows).toHaveCount(0);
  await expect(home.getByText('Inga kallelser i urvalet behöver svar just nu.', { exact: true })).toBeVisible();
  await filters.getByRole('button', { name: 'Alla lag', exact: true }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole('button', { name: /Träning F2016/ })).toHaveCount(1);
  await home.getByRole('button', { name: 'Kalender', exact: true }).click();
  const calendar = home.locator('.team-calendar');
  const training = calendar.getByRole('button', { name: /Träning F2016.*Exempelföreningen/ });
  await expect(training).toHaveCount(1);
  await expect(calendar.getByRole('button', { name: /Spela mera.*Exempelföreningen/ })).toHaveCount(0);
  await permission.selectOption('participant');
  await expect(home.getByText('Inga aktiviteter för valt urval denna månad')).toBeVisible();
  await expect(training).toHaveCount(0);
  await permission.selectOption('manager');
  await expect(training).toHaveCount(1);
  await home.getByRole('button', { name: 'Agenda', exact: true }).click();
  await expect(reply).toHaveAttribute('aria-pressed', 'true');
  for (const name of ['Johan Exempel', 'Johan Andersson', 'Tilda Exempel', 'Alex Exempel', 'Alex Ekblad']) {
    await rows.getByRole('button', { name: `Kommer: ${name}`, exact: true }).click();
  }
  await expect(reply).toHaveText('Behöver svar (0)');
  await expect(rows).toHaveCount(0);
  await reply.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.getByRole('button', { name: 'Kommer: Tilda Exempel', exact: true })).toHaveAttribute('aria-pressed', 'true');

  const invitation = page.getByRole('heading', { name: 'Kallelsesvar', exact: true }).locator('..');
  const comment = invitation.getByLabel('Kommentar');
  await comment.fill('Kommer till samlingen');
  await invitation.getByRole('button', { name: 'Kommer', exact: true }).click();
  await expect(invitation.getByRole('status')).toContainText('har sparats');
  await expect(comment).toHaveValue('Kommer till samlingen');
  await invitation.getByRole('button', { name: 'Ta bort svar' }).click();
  await expect(comment).toHaveValue('');
  await expect(invitation.getByRole('button', { name: 'Ta bort svar' })).toHaveCount(0);
});
