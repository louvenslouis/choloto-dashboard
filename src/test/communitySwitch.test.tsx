import { act, fireEvent, render, screen } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import CommunitySwitch, {
  CommunitySwitchLayout,
} from "../components/CommunitySwitch";

const api = vi.hoisted(() => ({
  subscribe: vi.fn(),
  write: vi.fn(),
  stop: vi.fn(),
}));
vi.mock("../services/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_db: unknown, ...parts: string[]) => parts.join("/"),
  onSnapshot: api.subscribe,
  setDoc: api.write,
}));

function emit(enabled?: boolean, fromCache = false, hasPendingWrites = false) {
  act(() =>
    api.subscribe.mock.calls.at(-1)![2]({
      exists: () => enabled !== undefined,
      data: () => ({ enabled }),
      metadata: { fromCache, hasPendingWrites },
    }),
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  api.subscribe.mockReturnValue(api.stop);
  render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <Routes>
        <Route element={<CommunitySwitchLayout />}>
          <Route
            path="/dashboard"
            element={
              <>
                <CommunitySwitch />
                <Link to="/moderation">Modération</Link>
              </>
            }
          />
          <Route
            path="/moderation"
            element={
              <>
                <CommunitySwitch />
                <Link to="/settings">Paramètres</Link>
              </>
            }
          />
        </Route>
        <Route path="/settings" element={<div />} />
      </Routes>
    </MemoryRouter>,
  );
});

const toggle = () => screen.getByRole("switch", { name: "Communauté" });

it("shares the confirmed value without re-reading or writing on navigation", () => {
  emit(undefined, true);
  expect(screen.queryByRole("switch")).toBeNull();
  emit();
  expect(toggle()).toBeChecked();
  fireEvent.click(screen.getByText("Modération"));
  expect(api.subscribe).toHaveBeenCalledTimes(1);
  expect(api.subscribe.mock.calls[0][0]).toBe("communitySettings/config");
  emit(false);
  expect(toggle()).not.toBeChecked();
  expect(api.write).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Paramètres"));
  expect(api.stop).toHaveBeenCalledOnce();
});

it("ignores a pending local value and keeps the last saved state on failure", async () => {
  emit(false, true);
  expect(toggle()).toBeDisabled();
  emit(false);
  api.write.mockRejectedValueOnce(new Error("permission-denied"));
  fireEvent.click(toggle());
  emit(true, false, true);
  expect(toggle()).toBeDisabled();
  expect(toggle()).not.toBeChecked();
  fireEvent.click(toggle());
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(api.write).toHaveBeenCalledExactlyOnceWith(
    "communitySettings/config",
    { enabled: true },
  );
  emit(false);
  expect(toggle()).toBeEnabled();
  expect(toggle()).not.toBeChecked();
});
