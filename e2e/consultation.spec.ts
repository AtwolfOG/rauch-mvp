import { test, expect } from '@playwright/test';

test.describe('Ruach Scribe Consultation Flow', () => {
  test('navigates from patients to consultation, acknowledges notice, and verifies UI', async ({ page }) => {
    await page.goto('/patients');
    await expect(page.getByRole('heading', { name: 'Patients' })).toBeVisible();

    // Start consultation
    await page.getByRole('button', { name: 'Start Consultation' }).first().click();
    await expect(page.getByRole('heading', { name: 'Consultation' })).toBeVisible();

    // Data notice gate is visible
    const consentCheckbox = page.locator('input[type="checkbox"]');
    await expect(consentCheckbox).toBeVisible();

    // Recording button should be disabled before consent
    const micButton = page.getByTitle('Acknowledge the data notice above to start');
    await expect(micButton).toBeDisabled();

    // Tick consent
    await consentCheckbox.check();

    // Recording button becomes enabled
    const readyMic = page.getByTitle('Start recording');
    await expect(readyMic).toBeEnabled();
  });
});
