import { expect, test, type Page } from "@playwright/test";

const today = new Date("2026-12-26T17:00:00Z");

async function setup(page: Page, failOnce = false) {
  await page.clock.setFixedTime(today);
  const requests: number[] = [];
  await page.route(/^https:\/\//, (route) => route.abort());
  await page.route("**/fixture/audience", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer fixture-token");
    const { days, recent } = request.postDataJSON().data;
    if (recent) return route.fulfill({ json: { result: { active: 85 } } });
    requests.push(days);
    if (failOnce && requests.length === 1)
      return route.fulfill({
        status: 503,
        json: { error: { message: "unavailable" } },
      });
    const hourly = days === 1;
    const start = new Date(today.getTime() - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
    const series = (base: number) =>
      Array.from({ length: hourly ? 13 : days }, (_, i) =>
        Math.round(
          base *
            (1 + 0.22 * Math.sin(i * 1.8) + 0.09 * Math.cos(i * 4) + i / 100),
        ),
      );
    const visitors = hourly
      ? 721
      : days === 7
        ? 1500
        : days === 30
          ? 3896
          : 9876;
    return route.fulfill({
      json: {
        result: {
          visitors,
          newUsers: Math.round(visitors * 0.44),
          sessions: visitors * 3,
          signedIn: Math.round(visitors * 0.34),
          guests: Math.round(visitors * 0.58),
          trend: {
            start,
            signedIn: series(hourly ? 27 : 186),
            signedOut: series(hourly ? 46 : 300),
          },
        },
      },
    });
  });
  return requests;
}

for (const width of [320, 390, 820, 1440]) {
  test(`visiteurs et membres sur ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 940 });
    await page.addInitScript(
      (theme) => localStorage.setItem("choloto-theme", theme),
      width === 390 || width === 820 ? "dark" : "light",
    );
    const requests = await setup(page);
    await page.goto("/dashboard");
    const audience = page.getByRole("region", { name: "Utilisateurs" });
    if (width < 992) {
      await expect(
        page.getByRole("heading", { name: "Aujourd’hui" }),
      ).toBeVisible();
      await expect(audience).not.toBeVisible();
      expect(requests).toHaveLength(0);
      await page.screenshot({
        path: info.outputPath(`tasks-${width}.png`),
        animations: "disabled",
      });
      await page
        .getByRole("button", { name: "Statistiques", exact: true })
        .click();
    }
    await expect(audience.getByText("Visiteurs uniques")).toBeVisible();
    await expect(audience.getByText("85", { exact: true })).toBeVisible();
    const counts = audience.locator(".audience-metrics dd");
    const formatted = (n: number) => n.toLocaleString("fr-HT");
    await expect(counts).toHaveText([2260, 1714, 1248, 11688].map(formatted));
    await expect(audience.locator(".audience-summary dd")).toHaveText([
      formatted(3896),
      formatted(2571) + "66 %",
      formatted(1325) + "34 %",
    ]);
    expect(requests).toContain(30);
    expect(
      await audience.evaluate((el) => el.scrollWidth <= el.clientWidth),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(audience.getByRole("img", { name: /par jour/ })).toBeVisible();
    await expect
      .poll(() =>
        audience.locator("svg[role=img]").evaluate((svg) => {
          return Math.abs(
            svg.getBoundingClientRect().width - svg.viewBox.baseVal.width,
          );
        }),
      )
      .toBeLessThan(1);
    await page.screenshot({
      path: info.outputPath(`audience-${width}.png`),
      animations: "disabled",
    });
    await audience.getByRole("button", { name: "7 jours" }).click();
    await expect(audience.locator(".legacy-stat-value")).toHaveText(
      formatted(1500),
    );
    const chart = audience.getByRole("img", { name: /par jour/ });
    await chart.focus();
    await expect(audience.getByRole("tooltip")).toContainText(
      "20 décembre 2026",
    );
    await chart.press("ArrowRight");
    await expect(audience.getByRole("tooltip")).toContainText(
      "21 décembre 2026",
    );
    await audience.getByRole("button", { name: "Aujourd’hui" }).click();
    await expect(audience.locator(".legacy-stat-value")).toHaveText(
      formatted(721),
    );
    await audience.getByRole("img", { name: /par heure/ }).focus();
    await expect(audience.getByRole("tooltip")).toContainText("00 h");
    await audience.getByRole("button", { name: "90 jours" }).click();
    await expect(audience.locator(".legacy-stat-value")).toHaveText(
      formatted(9876),
    );
    expect(requests.slice(-3)).toEqual([7, 1, 90]);
    const before = requests.length;
    await page.getByRole("button", { name: "Actualiser", exact: true }).click();
    await expect.poll(() => requests.length).toBe(before + 1);
    expect(requests.at(-1)).toBe(90);
    await expect(
      page.getByText("Nouveaux membres", { exact: true }),
    ).toBeVisible();
  });
}

test("aucun accès Google supplémentaire, même après rechargement et échec temporaire", async ({
  page,
}) => {
  const calls = await setup(page, true);
  const popups: Page[] = [];
  page.on("popup", (popup) => popups.push(popup));
  await page.goto("/dashboard");
  const audience = page.getByRole("region", { name: "Utilisateurs" });
  await expect(audience.getByRole("alert")).toBeVisible();
  await expect(audience.locator(".audience-summary dd").first()).toHaveText(
    "—",
  );
  await expect(audience.locator(".audience-metrics dd").nth(2)).toHaveText(
    (1248).toLocaleString("fr-HT"),
  );
  await audience.getByRole("button", { name: "Réessayer" }).click();
  const chart = audience.getByRole("img", { name: /par jour/ });
  await expect(chart).toBeVisible();
  await page.reload();
  await expect(chart).toBeVisible();
  expect(calls).toEqual([30, 30, 30]);
  expect(popups).toEqual([]);
  await expect(page.getByText(/Autoriser Analytics/)).toHaveCount(0);
});

test("aucune visite collectée, sans faux zéro ni graphique inventé", async ({
  page,
}) => {
  await page.goto("/dashboard");
  const audience = page.getByRole("region", { name: "Utilisateurs" });
  await expect(audience.locator(".audience-summary dd")).toHaveText([
    "—",
    "—",
    "—",
  ]);
  await expect(audience.locator(".audience-metrics dd").nth(2)).toHaveText(
    (1248).toLocaleString("fr-HT"),
  );
  await expect(audience.getByRole("alert")).toHaveCount(0);
  await expect(audience.getByRole("img", { name: /par jour/ })).toHaveCount(0);
});

test("réutilise la période consultée et respecte une actualisation manuelle", async ({
  page,
}) => {
  const calls = await setup(page);
  await page.goto("/dashboard");
  const panel = page.getByRole("region", { name: "Utilisateurs" });
  const visitors = panel.locator(".audience-summary dd").first();
  await expect(visitors).toHaveText((3896).toLocaleString("fr-HT"));
  await panel.getByRole("button", { name: "7 jours" }).click();
  await expect(visitors).toHaveText((1500).toLocaleString("fr-HT"));
  await panel.getByRole("button", { name: "30 jours" }).click();
  await expect(visitors).toHaveText((3896).toLocaleString("fr-HT"));
  expect(calls).toEqual([30, 7]);
  await page.getByRole("button", { name: "Actualiser", exact: true }).click();
  await expect.poll(() => calls).toEqual([30, 7, 30]);
});

for (const width of [320, 1024, 1280, 1440]) {
  test(`actions du jour et raccourcis à ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 940 });
    await setup(page);
    await page.addInitScript(
      (theme) => localStorage.setItem("choloto-theme", theme),
      width === 1280 ? "dark" : "light",
    );
    await page.goto("/dashboard");
    const rows = page.locator(".operation-row");
    await expect(rows).toHaveCount(4);
    const pending = page.getByRole("button", { name: "À publier 3" });
    await expect(pending).toBeEnabled();
    if (width >= 992) {
      const audience = page.getByRole("region", { name: "Utilisateurs" });
      await expect(audience.getByText("Visiteurs uniques")).toBeVisible();
      const shortcuts = page.getByRole("navigation", {
        name: "Actions rapides",
      });
      for (const [name, href] of [
        ["Saisir un tirage", "/tirages"],
        ["Créer une prédiction", "/predictions"],
        ["Gérer les membres", "/users"],
      ]) {
        await expect(shortcuts.getByRole("link", { name })).toHaveAttribute(
          "href",
          href,
        );
      }
    }
    await page.screenshot({
      path: info.outputPath(`operations-${width}.png`),
      animations: "disabled",
    });
    await pending.click();
    await expect(rows).toHaveCount(3);
    await expect(pending).toHaveAttribute("aria-pressed", "true");
    await expect(rows.filter({ hasText: "Tirages" })).toHaveCount(0);
    await pending.click();
    await expect(rows).toHaveCount(4);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}
