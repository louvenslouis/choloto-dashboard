import config from "../../shared/firebase.json";

const plansUrl = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/(default)/documents/support_bot/config?mask.fieldPaths=plans`;
const headers = {
  "access-control-allow-origin": "*",
  "cache-control": "no-store",
};

export async function onRequestGet() {
  try {
    const response = await fetch(plansUrl, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error();
    const source = (await response.json()).fields?.plans?.arrayValue;
    if (!source) throw new Error();
    const plans = [];
    for (const entry of source.values ?? []) {
      const fields = entry.mapValue?.fields;
      if (!fields?.enabled?.booleanValue) continue;
      const name = fields.name?.stringValue?.trim();
      const months = Number(fields.months?.integerValue);
      const amountHtgMinor = Number(fields.amountHtgMinor?.integerValue);
      const amountUsdMinor = Number(fields.amountUsdMinor?.integerValue);
      if (
        !name ||
        !Number.isInteger(months) ||
        months < 1 ||
        months > 36 ||
        ![amountHtgMinor, amountUsdMinor].every(
          (n) => Number.isSafeInteger(n) && n > 0,
        )
      )
        continue;
      plans.push({ name, amountHtgMinor, amountUsdMinor, months });
    }
    plans.sort((a, b) => a.months - b.months || a.name.localeCompare(b.name));
    return Response.json({ plans }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
