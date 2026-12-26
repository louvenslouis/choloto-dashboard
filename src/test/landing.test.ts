import { describe, it, expect, vi, afterEach } from "vitest";
import config from "../../shared/firebase.json";
// @ts-expect-error Pages Functions run as plain JavaScript
import { onRequest } from "../../functions/api/vip-popup.js";
// @ts-expect-error Pages Functions run as plain JavaScript
import { onRequestGet } from "../../functions/api/pricing.js";

afterEach(() => vi.unstubAllGlobals());
describe("Plans de la page publique", () => {
  it("ne transmet que les plans actifs, conserve les centimes et relit chaque changement", async () => {
    const plan = {
      name: { stringValue: "Test" },
      enabled: { booleanValue: true },
      months: { integerValue: "3" },
      amountHtgMinor: { integerValue: "98765" },
      amountUsdMinor: { integerValue: "3210" },
      account: { stringValue: "secret" },
    };
    const plans = [
      plan,
      { ...plan, enabled: { booleanValue: false } },
      { ...plan, months: { integerValue: "0" } },
    ];
    const read = vi.fn(async () =>
      Response.json({
        fields: {
          plans: {
            arrayValue: {
              values: plans.map((fields) => ({ mapValue: { fields } })),
            },
          },
        },
      }),
    );
    vi.stubGlobal("fetch", read);
    expect(await (await onRequestGet()).json()).toEqual({
      plans: [
        {
          name: "Test",
          months: 3,
          amountHtgMinor: 98765,
          amountUsdMinor: 3210,
        },
      ],
    });
    expect(read).toHaveBeenCalledWith(
      expect.stringContaining("support_bot/config?mask.fieldPaths=plans"),
      expect.anything(),
    );
    plan.amountHtgMinor.integerValue = "12345";
    expect((await (await onRequestGet()).json()).plans[0].amountHtgMinor).toBe(
      12345,
    );
    plan.enabled.booleanValue = false;
    expect(await (await onRequestGet()).json()).toEqual({ plans: [] });
    read.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await onRequestGet()).status).toBe(503);
  });
});
describe("Pop-up de la landing page", () => {
  const origin = "https://ladministrateur.choloto.com";
  const url = origin + "/api/vip-popup";
  const image = Uint8Array.of(255, 216, 255, 10, 255, 217);
  type Storage = Map<string, Uint8Array | string>;
  const run = (
    store: Storage,
    method = "PUT",
    headers = {},
    body: Uint8Array<ArrayBuffer> | string = image,
    settings = false,
  ) =>
    onRequest({
      env: {
        CHOLOTO_LANDING: {
          get: (k: string) => store.get(k),
          put: (k: string, data: Uint8Array | string) => store.set(k, data),
        },
      },
      request: new Request(settings ? url + "?settings" : url, {
        method,
        headers: {
          origin,
          authorization: "Bearer example",
          "content-length": String(body.length),
          "content-type": settings ? "application/json" : "image/jpeg",
          ...headers,
        },
        body: method === "PUT" ? body : undefined,
      }),
    });
  it("active par défaut et conserve le visuel pendant la désactivation", async () => {
    const kv: Storage = new Map();
    vi.stubGlobal("fetch", async () =>
      Response.json({
        users: [{ localId: "admin", customAttributes: '{"admin":true}' }],
      }),
    );
    const read = async () => {
      const res = await run(kv, "GET", {}, "", true);
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
      expect(res.headers.get("cache-control")).toBe("no-store");
      return res.json();
    };
    expect(await read()).toEqual({ enabled: true });
    expect((await run(kv)).status).toBe(204);
    for (const enabled of [false, true]) {
      expect(
        (await run(kv, "PUT", {}, JSON.stringify({ enabled }), true)).status,
      ).toBe(204);
      expect(await read()).toEqual({ enabled });
      expect(
        new Uint8Array(await (await run(kv, "GET")).arrayBuffer()),
      ).toEqual(image);
      expect((await run(kv)).status).toBe(204);
      expect(await read()).toEqual({ enabled });
    }
  });
  it("refuse les réglages non autorisés et les valeurs ambiguës", async () => {
    const kv: Storage = new Map();
    const body = '{"enabled":false}';
    vi.stubGlobal("fetch", async () =>
      Response.json({ users: [{ localId: "member" }] }),
    );
    expect(
      (await run(kv, "PUT", { authorization: "" }, body, true)).status,
    ).toBe(401);
    expect((await run(kv, "PUT", {}, body, true)).status).toBe(403);
    vi.stubGlobal("fetch", async () =>
      Response.json({
        users: [{ localId: "admin", customAttributes: '{"admin":true}' }],
      }),
    );
    for (const bad of [
      '{"enabled":"false"}',
      '{"enabled":false,"image":1}',
      "null",
      "invalid",
    ]) {
      expect((await run(kv, "PUT", {}, bad, true)).status).toBe(400);
    }
    expect(kv.size).toBe(0);
  });
  it("refuse les publications sans autorisation, le faux JPEG et les fichiers trop grands", async () => {
    const kv = new Map();
    const lookup = vi.fn(async () =>
      Response.json({
        users: [
          { localId: "reader", email: config.adminEmail, emailVerified: false },
        ],
      }),
    );
    vi.stubGlobal("fetch", lookup);
    expect((await run(kv, "GET")).headers.get("location")).toBe(
      "https://choloto.com/vipjuin.jpeg",
    );
    expect(
      (await run(kv, "PUT", { origin: "https://example.org" })).status,
    ).toBe(403);
    expect((await run(kv, "PUT", { authorization: "" })).status).toBe(401);
    expect((await run(kv, "PUT", { "content-length": "2000001" })).status).toBe(
      413,
    );
    expect(lookup).not.toHaveBeenCalled();
    expect((await run(kv)).status).toBe(403);
    lookup.mockResolvedValueOnce(
      Response.json({
        users: [{ localId: "admin", customAttributes: '{"admin":true}' }],
      }),
    );
    expect((await run(kv, "PUT", {}, new Uint8Array(50))).status).toBe(415);
    expect(kv.size).toBe(0);
  });
  it("publie et relit exactement l’image envoyée depuis les deux dashboards", async () => {
    const kv = new Map();
    vi.stubGlobal("fetch", async () =>
      Response.json({
        users: [
          { localId: "admin", email: config.adminEmail, emailVerified: true },
        ],
      }),
    );
    for (const site of [origin, "https://louvenslouis.github.io"]) {
      expect(
        (await run(kv, "OPTIONS", { origin: site })).headers.get(
          "access-control-allow-origin",
        ),
      ).toBe(site);
      expect((await run(kv, "PUT", { origin: site })).status).toBe(204);
    }
    const res = await run(kv, "GET");
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(image);
  });
});
