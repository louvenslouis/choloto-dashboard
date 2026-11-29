import { expect, test, type Page } from "@playwright/test";

async function configureList(page: Page, mobile: boolean) {
  await page
    .getByRole("textbox", { name: "Rechercher un membre" })
    .fill("Annuaire");
  if (mobile)
    await page.getByRole("button", { name: "Filtres et tri" }).click();
  await page.getByRole("button", { name: /^VIP\b/ }).click();
  await page
    .getByRole("combobox", { name: "Trier les membres" })
    .selectOption("end_sub");
  if (mobile) await page.getByRole("button", { name: "Appliquer" }).click();
  else await page.getByRole("button", { name: "Vue liste" }).click();
  await expect(page.locator(".member-card")).toHaveCount(24);
}

async function expectList(page: Page, mobile: boolean, position: number) {
  await expect(
    page.getByRole("textbox", { name: "Rechercher un membre" }),
  ).toHaveValue("Annuaire");
  await expect(page.locator(".member-card")).toHaveCount(24);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);
  if (mobile)
    await page.getByRole("button", { name: "Filtres et tri" }).click();
  await expect(page.getByRole("button", { name: /^VIP\b/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    page.getByRole("combobox", { name: "Trier les membres" }),
  ).toHaveValue("end_sub");
  if (mobile) await page.getByRole("button", { name: "Appliquer" }).click();
  else
    await expect(
      page.getByRole("button", { name: "Vue liste" }),
    ).toHaveAttribute("aria-pressed", "true");
}

for (const width of [390, 1440]) {
  test.describe(`Liste Membres à ${width}px`, () => {
    const mobile = width < 992;
    test.use({ viewport: { width, height: 800 } });
    test.beforeEach(async ({ page, context }) => {
      await context.route(/^https:/, (route) => route.abort());
      await page.goto("/users?member-list-fixture");
      await configureList(page, mobile);
    });

    test("retour depuis Preuves et Paiements", async ({ page }) => {
      const tabs = page.locator(".members-tabs");
      const offset = () => page.evaluate(() => window.scrollY);
      for (const [index, path] of ["/payment-reviews", "/payments"].entries()) {
        const target = 620 + index * 150;
        await page.evaluate((y) => window.scrollTo(0, y), target);
        await expect.poll(offset).toBe(target);
        const tab = tabs.locator(`a[href="${path}"]`);
        await expect(tab).toBeInViewport();
        await tab.click();
        await expect(page).toHaveURL(new RegExp(path + "$"));
        await expect.poll(offset).toBe(0);
        if (path === "/payment-reviews") {
          await page.locator(".proof-card").first().click();
          await page
            .getByRole("dialog")
            .getByRole("button", { name: "Fermer" })
            .click();
          await tabs
            .getByRole("link", { name: "Membres", exact: true })
            .click();
        } else {
          await page.goBack();
        }
        await expectList(page, mobile, target);
      }
    });

    test("restaure les derniers choix au rechargement et dans un nouvel onglet", async ({
      page,
      context,
    }) => {
      await page.evaluate(() => window.scrollTo(0, 640));
      await page.reload();
      await expectList(page, mobile, 640);

      const second = await context.newPage();
      await second.goto("/dashboard?member-list-fixture");
      await second
        .getByRole("link", {
          name: mobile ? "Membres" : "Membres & Paiements",
          exact: true,
        })
        .click();
      await expectList(second, mobile, 640);

      const search = second.getByRole("textbox", {
        name: "Rechercher un membre",
      });
      await search.fill("Annuaire 19");
      await expect(second.locator(".member-card")).toHaveCount(1);
      await page.reload();
      await expect(
        page.getByRole("textbox", { name: "Rechercher un membre" }),
      ).toHaveValue("Annuaire 19");
      await expect(page.locator(".member-card")).toHaveCount(1);
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    });
  });
}
