import { beforeEach, it, expect, vi } from "vitest";
import { render, screen, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
const mocks = vi.hoisted(() => ({
  user: null as unknown,
  allowed: true,
  cleanupCommunity: vi.fn(),
  cleanupSupport: vi.fn(),
  logout: vi.fn(),
  callback: null as null | ((user: unknown) => void),
}));
vi.mock("firebase/auth", () => ({
  onIdTokenChanged: (_auth: unknown, callback: (user: unknown) => void) => {
    mocks.callback = callback;
    void callback(mocks.user);
    return () => {};
  },
}));
vi.mock("../services/firebase", () => ({
  auth: {},
  isAdministrator: async () => mocks.allowed,
  login: vi.fn(),
  logout: mocks.logout,
}));
vi.mock("../services/OfficialProvider", () => ({
  OfficialProvider: ({ children }: { children: unknown }) => children,
}));
vi.mock("../services/support", () => ({
  cleanExpiredSupport: mocks.cleanupSupport,
}));
vi.mock("../services/vipBadges", () => ({
  useVipBadgeTiers: () => ({ tiers: [], loading: false, error: "" }),
}));
vi.mock("../components/LandingPopupSettings", () => ({ default: () => null }));
vi.mock("../services/communityModeration", () => ({
  cleanExpiredCommunity: mocks.cleanupCommunity,
}));
import App from "../App";
beforeEach(() => {
  mocks.user = null;
  mocks.allowed = true;
  mocks.logout.mockReset();
  mocks.cleanupCommunity.mockReset();
  mocks.cleanupSupport.mockReset();
});
it("protège une route privée sans session", async () => {
  render(
    <MemoryRouter initialEntries={["/payments"]}>
      <App />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("button", { name: "Continuer avec Google" }),
  ).toBeVisible();
  expect(screen.queryByText("Transactions")).not.toBeInTheDocument();
  expect(mocks.cleanupCommunity).not.toHaveBeenCalled();
  expect(mocks.cleanupSupport).not.toHaveBeenCalled();
});
it("vérifie les autorisations lors de la restauration d’une session", async () => {
  mocks.user = { uid: "not-admin", email: "reader@example.test" };
  mocks.allowed = false;
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <App />
    </MemoryRouter>,
  );
  await waitFor(() => expect(mocks.logout).toHaveBeenCalled());
  expect(await screen.findByText("Accès administrateur requis.")).toBeVisible();
  expect(mocks.cleanupCommunity).not.toHaveBeenCalled();
  expect(mocks.cleanupSupport).not.toHaveBeenCalled();
});
it("affiche les paramètres pour un administrateur autorisé", async () => {
  mocks.user = {
    uid: "admin",
    email: "admin@example.test",
    displayName: "Admin",
  };
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <App />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole("heading", { name: "Apparence" }),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Sombre" })).toBeVisible();
  await waitFor(() =>
    expect(mocks.cleanupCommunity).toHaveBeenCalledWith("admin"),
  );
});

it("conserve l’écran monté lors du renouvellement du jeton", async () => {
  mocks.user = {
    uid: "admin",
    email: "admin@example.test",
    displayName: "Admin",
  };
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <App />
    </MemoryRouter>,
  );
  const heading = await screen.findByRole("heading", { name: "Apparence" });
  await waitFor(() =>
    expect(mocks.cleanupSupport).toHaveBeenCalledWith("admin"),
  );
  await act(async () => {
    mocks.callback?.(mocks.user);
  });
  expect(screen.getByRole("heading", { name: "Apparence" })).toBe(heading);
  await waitFor(() => expect(mocks.cleanupCommunity).toHaveBeenCalledTimes(1));
  expect(mocks.cleanupSupport).toHaveBeenCalledTimes(1);
  await act(async () => {
    window.dispatchEvent(new Event("online"));
  });
  await waitFor(() => expect(mocks.cleanupCommunity).toHaveBeenCalledTimes(2));
  expect(mocks.cleanupSupport).toHaveBeenCalledTimes(2);
});
