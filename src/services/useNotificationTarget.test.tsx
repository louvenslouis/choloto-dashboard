import { act, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useNotificationTarget } from "./useNotificationTarget";

const listen = vi.hoisted(() => vi.fn());
vi.mock("./firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, path: string) => ({ path }),
  onSnapshot: listen,
}));

function Selection() {
  const target = useNotificationTarget(
    "conversation",
    "support_conversations",
    [],
    "clearSelection",
  );
  return (
    <>
      {target.row?.id}
      {target.error}
    </>
  );
}

it("garde le lien hors connexion et ferme la conversation quand le serveur confirme sa suppression", () => {
  const entry = "/support-inbox?conversation=ancienne&filter=all";
  const router = createMemoryRouter(
    [{ path: "/support-inbox", element: <Selection /> }],
    { initialEntries: [entry] },
  );
  listen.mockReturnValue(() => {});
  render(<RouterProvider router={router} />);
  const [, options, receive] = listen.mock.lastCall!;
  expect(options.includeMetadataChanges).toBe(true);
  const snapshot = (
    exists: boolean,
    fromCache = false,
    hasPendingWrites = false,
  ) =>
    act(() =>
      receive({
        id: "ancienne",
        exists: () => exists,
        data: () => ({}),
        metadata: { fromCache, hasPendingWrites },
      }),
    );
  snapshot(false, true);
  expect(router.state.location.search).toContain("conversation=ancienne");
  expect(screen.queryByText("Ce dossier n’est plus disponible.")).toBeNull();
  snapshot(true);
  expect(screen.getByText("ancienne")).toBeVisible();
  snapshot(false, false, true);
  expect(screen.getByText("ancienne")).toBeVisible();
  snapshot(false);
  expect(router.state.location.search).toBe("?filter=all");
  expect(router.state.historyAction).toBe("REPLACE");
  expect(screen.queryByText("Ce dossier n’est plus disponible.")).toBeNull();
});
