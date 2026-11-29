import { afterEach, expect, it, vi } from "vitest";
import { createMemberListViewStore } from "./memberListView";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

it("garde la dernière vue de chaque compte dans le navigateur", () => {
  const first = createMemberListViewStore("admin-a");
  const second = createMemberListViewStore("admin-b");
  const initial = first.read();
  const chosen = { ...initial, search: "Marie", filter: "vip", scrollTop: 286 };
  first.save(chosen);
  expect(createMemberListViewStore("admin-a").read()).toEqual(chosen);
  expect(second.read()).toEqual(initial);
});

it("tolère un enregistrement invalide et conserve les champs utilisables", () => {
  const store = createMemberListViewStore("admin");
  const initial = store.read();
  localStorage.setItem("choloto-member-list:admin", "{");
  expect(store.read()).toEqual(initial);
  localStorage.setItem(
    "choloto-member-list:admin",
    JSON.stringify({
      search: "Marie",
      filter: 1,
      sort: "retiré",
      view: null,
      scrollTop: -10,
    }),
  );
  expect(store.read()).toEqual({ ...initial, search: "Marie" });
});

it("conserve la vue en mémoire si le navigateur refuse l’écriture", () => {
  const store = createMemberListViewStore("admin");
  const chosen = { ...store.read(), view: "list" };
  store.save(chosen);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("QuotaExceededError");
  });
  store.save({ ...chosen, sort: "end_sub" });
  expect(store.read()).toEqual({ ...chosen, sort: "end_sub" });
});
