/**
 * Country > State > City dropdowns (10 December 2026): every address form picks from the predefined list, so flows
 * type into the dropdown and choose the listed option instead of filling a text box.
 *
 *   await pickGeo(dialog, 'hire-geo-city', 'Mumbai');                       // a city searched first fills state and country
 *   await pickGeo(page, 'candidate-geo-city', 'Aurangabad', 'Maharashtra'); // detail line picks between same names
 */
async function pickGeo(scope, testId, text, detail) {
  const wrap = scope.locator(`[data-testid="${testId}"]`);
  const box = wrap.locator('input[role=combobox]');
  await box.click();
  await box.fill(text);
  // A `has` locator is matched inside each option, so it must start from the page: one built from a dialog
  // (scope.locator) looks for the dialog inside the option and never matches.
  const page = typeof scope.page === 'function' ? scope.page() : scope;
  let option = wrap.locator('li[role=option]').filter({ has: page.locator(`span:text-is("${text}")`) });
  if (detail) option = option.filter({ hasText: detail });
  await option.first().waitFor({ timeout: 15000 });
  await option.first().click();
}

/** The text a dropdown shows now (its chosen value). */
async function geoValue(scope, testId) {
  return scope.locator(`[data-testid="${testId}"] input[role=combobox]`).inputValue();
}

/** The same on the phone app (Expo web): open the picker, search, tap the option. */
async function pickGeoMobile(page, testId, text) {
  await page.getByTestId(testId).click();
  await page.getByTestId(`${testId}-search`).fill(text);
  await page.getByTestId(`${testId}-option-${text}`).first().click();
}

module.exports = { pickGeo, geoValue, pickGeoMobile };
