const defaults = {
  search: "",
  filter: "all",
  sort: "name",
  view: "cards",
  scrollTop: 0,
};

function decodeView(raw: string | null): typeof defaults {
  const saved = raw && JSON.parse(raw);
  if (!saved || typeof saved !== "object") return defaults;
  return {
    search: typeof saved.search === "string" ? saved.search : defaults.search,
    filter: ["all", "vip", "free"].includes(saved.filter)
      ? saved.filter
      : defaults.filter,
    sort: ["name", "updated_time", "end_sub", "created_time"].includes(
      saved.sort,
    )
      ? saved.sort
      : defaults.sort,
    view: saved.view === "list" ? "list" : defaults.view,
    scrollTop:
      Number.isFinite(saved.scrollTop) && saved.scrollTop >= 0
        ? saved.scrollTop
        : 0,
  };
}

export function createMemberListViewStore(uid: string) {
  const key = `choloto-member-list:${uid}`;
  let current = defaults;
  let lastStored: string | null = null;

  return {
    read() {
      try {
        const raw = localStorage.getItem(key);
        if (raw !== lastStored) {
          current = decodeView(raw);
          lastStored = raw;
        }
      } catch {
        // The in-memory view also works when browser storage is unavailable.
      }
      return current;
    },
    save(view: typeof defaults) {
      current = view;
      try {
        const raw = JSON.stringify(view);
        localStorage.setItem(key, raw);
        lastStored = raw;
      } catch {
        // Keep the choice for navigation in this tab.
      }
    },
  };
}
