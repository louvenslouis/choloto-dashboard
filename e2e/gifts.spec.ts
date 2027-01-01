import { expect, test } from "@playwright/test";

for (const width of [320, 1440]) {
  test(
    "Catalogue des cadeaux à " + width + " px",
    async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: width === 320 ? 568 : 900 });
      await page.route(/^https:/, (route) => route.abort());
      // This fixture provides an in-memory transactional document store.
      await page.goto("/settings?receipt-fixture&gift-fixture");
      if (width === 320)
        await page.getByRole("button", { name: "Sombre", exact: true }).click();
      const edit = page.getByRole("button", { name: "Modifier les cadeaux" });
      await edit.click();
      const dialog = page.getByRole("dialog", { name: "Cadeaux" });
      await expect(dialog.getByLabel("Activer HTG")).toBeChecked();
      await expect(dialog.getByLabel("Activer USD")).not.toBeChecked();
      await expect(dialog.getByLabel("Minimum libre en HTG")).toHaveValue(
        "250",
      );
      await expect(dialog.getByLabel("Minimum libre en USD")).toHaveValue("5");
      const htg = dialog.getByLabel("Moyen de paiement HTG");
      const usd = dialog.getByLabel("Moyen de paiement USD");
      await expect(htg).toHaveValue("htg-ref");
      await expect(usd).toHaveValue("");
      await expect(htg.locator("option")).toHaveText([
        "Choisir…",
        "MonCash · Compte test",
      ]);
      await expect(usd.locator("option")).toHaveText([
        "Choisir…",
        "Zelle · gift@example.invalid",
      ]);
      const save = dialog.getByRole("button", { name: "Enregistrer" });
      await expect(save).toBeDisabled();
      expect(
        await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      const name = await dialog.getByLabel("Nom fr du cadeau 1").boundingBox();
      expect(name?.width).toBeGreaterThan(100);
      if (width === 320) {
        const priceRows = await dialog
          .locator(".gift-price input")
          .evaluateAll((inputs) =>
            inputs.map(
              (input) => (input as HTMLElement).getBoundingClientRect().top,
            ),
          );
        expect(priceRows).toHaveLength(12);
        for (let i = 0; i < priceRows.length; i += 2)
          expect(priceRows[i]).toEqual(priceRows[i + 1]);
      }
      await dialog.screenshot({
        path: testInfo.outputPath("gifts.png"),
        animations: "disabled",
      });
      await dialog.getByLabel("HTG du cadeau 1").fill("350,50");
      await dialog.getByLabel("Illustration 1").selectOption("1");
      await dialog.getByLabel("Nom fr du cadeau 1").fill("Rubis");
      await dialog.getByRole("button", { name: "Kreyòl" }).click();
      await dialog.getByLabel("Nom cr du cadeau 1").fill("Ribi");
      await dialog.getByLabel("Activer le cadeau 6").uncheck();
      await dialog.getByLabel("Activer USD").check();
      await save.click();
      await expect(dialog).toBeVisible();
      await usd.selectOption("usd-ref");
      await dialog.getByLabel("Minimum libre en USD").fill("6");
      await dialog.screenshot({
        path: testInfo.outputPath("payments.png"),
        animations: "disabled",
      });
      await save.click();
      await expect(dialog).toHaveCount(0);
      await edit.click();
      await expect(dialog.getByLabel("HTG du cadeau 1")).toHaveValue("350.5");
      await expect(dialog.getByLabel("Nom fr du cadeau 1")).toHaveValue(
        "Rubis",
      );
      await expect(dialog.getByLabel("Illustration 1")).toHaveValue("1");
      await expect(dialog.getByLabel("Activer le cadeau 6")).not.toBeChecked();
      await expect(dialog.getByLabel("Activer USD")).toBeChecked();
      await expect(dialog.getByLabel("Minimum libre en USD")).toHaveValue("6");
      await expect(usd).toHaveValue("usd-ref");
      await expect(save).toBeDisabled();
    },
  );
}
