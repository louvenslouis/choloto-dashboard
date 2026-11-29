import { expect, test } from "@playwright/test";

for (const mobile of [false, true]) {
  test(`modération des contenus et suspensions sur ${mobile ? "mobile" : "ordinateur"}`, async ({
    page,
  }) => {
    await page.setViewportSize(
      mobile ? { width: 320, height: 568 } : { width: 1280, height: 800 },
    );
    if (!mobile)
      await page.addInitScript(() =>
        localStorage.setItem("choloto-theme", "dark"),
      );
    const postId = "a".repeat(64);
    const commentId = "b".repeat(64);
    const authorId = "9".repeat(64);
    const now = Date.now();
    let removed = false,
      commentRemoved = false,
      reportCount = 2,
      until = 0;
    const actions: string[] = [];
    await page.route("**/communityModeration", async (route) => {
      const d = route.request().postDataJSON().data;
      expect(route.request().headers().authorization).toMatch(/^Bearer /);
      const post = {
        id: postId,
        text: "Bon dimanche à toute la communauté !",
        createdAt: now,
        authorRef: "12345678",
        commentCount: commentRemoved ? 0 : 1,
        reportCount,
        reportVersion: 7,
      };
      const comment = {
        id: commentId,
        text: "Bon dimanche !",
        createdAt: now,
        authorRef: authorId.slice(0, 8),
        commentCount: 0,
        reportCount: 0,
      };
      if (d.action === "purgeExpired")
        return route.fulfill({ json: { result: { hasMore: false } } });
      let items: unknown[] = [];
      if (d.action === "posts")
        items = removed || (d.reported && !reportCount) ? [] : [post];
      else if (d.action === "comments") items = commentRemoved ? [] : [comment];
      else if (d.action === "suspensions")
        items = until ? [{ id: authorId, until, startedAt: now }] : [];
      else {
        actions.push(d.action);
        if (d.action === "suspend") {
          expect(d).toMatchObject({ id: postId, commentId, days: 3 });
          until = now + 3 * 86400000;
        } else if (d.action === "lift") {
          expect(d).toMatchObject({ id: authorId, until });
          until = 0;
        } else if (d.action === "resolve") {
          expect(d).toMatchObject({ id: postId, reportVersion: 7 });
          reportCount = 0;
        } else if (d.action === "remove") {
          expect(d.id).toBe(postId);
          if (d.commentId) {
            expect(d.commentId).toBe(commentId);
            commentRemoved = true;
          } else removed = true;
        }
      }
      await route.fulfill({
        json: { result: { items, nextCursor: null, done: true } },
      });
    });
    await page.goto("/dashboard");
    if (mobile) {
      await page
        .getByRole("navigation", { name: "Navigation mobile" })
        .getByRole("button", { name: "Publications" })
        .click();
      await page.getByRole("link", { name: "Communauté", exact: true }).click();
    } else await page.getByRole("link", { name: "Modération" }).click();
    const main = page.locator("main");
    await expect(main.getByText("2 signalements")).toBeVisible();
    async function openComments() {
      await main
        .getByRole("button", { name: "Commentaires (1)", exact: true })
        .click();
      return main.getByRole("region", { name: "Commentaires" });
    }
    const comments = await openComments();
    await expect(
      comments.getByText("Bon dimanche !", { exact: true }),
    ).toBeVisible();
    if (process.env.MODERATION_CAPTURES)
      await page.screenshot({
        path: `/private/tmp/choloto-moderation-${mobile ? "mobile" : "desktop"}.png`,
      });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await comments.getByRole("button", { name: "Suspendre l’auteur" }).click();
    const dialog = page.getByRole("dialog");
    const duration = dialog.getByRole("spinbutton");
    await duration.fill("0");
    await dialog.getByRole("button", { name: "Suspendre l’auteur" }).click();
    await expect(duration).toBeVisible();
    await duration.fill("3");
    await dialog.getByRole("button", { name: "Suspendre l’auteur" }).click();
    await expect(dialog).toBeHidden();
    await main
      .getByRole("button", { name: "Suspensions", exact: true })
      .click();
    await expect(main.getByText("Compte · 99999999")).toBeVisible();
    await main.getByRole("button", { name: "Lever la suspension" }).click();
    await dialog.getByRole("button", { name: "Lever la suspension" }).click();
    await expect(main.getByText("Aucun élément")).toBeVisible();
    await main
      .getByRole("button", { name: "Signalements", exact: true })
      .click();
    await (
      await openComments()
    )
      .getByRole("button", { name: "Supprimer" })
      .click();
    await dialog
      .getByRole("button", { name: "Supprimer le commentaire" })
      .click();
    await expect(
      main.getByRole("button", { name: "Commentaires (0)" }),
    ).toBeVisible();
    await main.getByRole("button", { name: "Classer", exact: true }).click();
    await dialog
      .getByRole("button", { name: "Classer les signalements" })
      .click();
    await expect(main.getByText("Aucun élément")).toBeVisible();
    await main
      .getByRole("button", { name: "Publications", exact: true })
      .click();
    await main.getByRole("button", { name: "Supprimer" }).click();
    await dialog.getByRole("button", { name: "Annuler" }).click();
    await main.getByRole("button", { name: "Supprimer" }).click();
    await dialog
      .getByRole("button", { name: "Supprimer la publication" })
      .click();
    await expect(main.getByText("Aucun élément")).toBeVisible();
    expect(actions).toEqual(["suspend", "lift", "remove", "resolve", "remove"]);
  });
}

test("la publication et son dialogue disparaissent à l’échéance serveur", async ({
  page,
}) => {
  const serverTime = Date.UTC(2026, 10, 28, 12);
  const browserTime = serverTime - 12 * 60 * 60 * 1000;
  await page.clock.install({ time: browserTime });
  await page.clock.pauseAt(browserTime + 1000);
  await page.route("**/communityModeration", (route) =>
    route.fulfill({
      json: {
        result: {
          serverTime,
          nextCursor: null,
          items: [
            {
              id: "a".repeat(64),
              createdAt: serverTime - 86400000 + 60000,
              expiresAt: serverTime + 60000,
              text: "Statut en fin de journée",
              authorRef: "12345678",
              reportCount: 1,
              reportVersion: 1,
              commentCount: 0,
            },
          ],
        },
      },
    }),
  );
  await page.goto("/moderation");
  await page.getByRole("button", { name: "Supprimer", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Statut en fin de journée",
  );
  await page.clock.fastForward(59999);
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.clock.fastForward(1);
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page.getByText("Statut en fin de journée")).toHaveCount(0);
  await expect(page.getByText("Aucun élément")).toBeVisible();
});

test("l’ouverture du dashboard traite tous les lots expirés en arrière-plan", async ({
  page,
}) => {
  let batches = 0;
  await page.route("**/communityModeration", async (route) => {
    const data = route.request().postDataJSON().data;
    expect(data).toEqual({ action: "purgeExpired" });
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    batches++;
    await route.fulfill({ json: { result: { hasMore: batches === 1 } } });
  });
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Apparence" })).toBeVisible();
  await expect.poll(() => batches, { timeout: 4000 }).toBe(2);
  await page
    .getByRole("link", { name: "Tableau de bord", exact: true })
    .click();
  await expect.poll(() => batches).toBe(3);
  await page.reload();
  await expect.poll(() => batches).toBe(4);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => batches).toBe(5);
});
