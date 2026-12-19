/**
 * Runs in the browser before the app starts. Responsibility: settings that must be in place before
 * any other code runs. Zod checks whether it may compile parsers with `new Function`; under the
 * nonce policy (ADR-140) that probe is a violation, so it uses its interpreted parsers instead.
 * Zod keeps its settings on `globalThis.__zod_globalConfig` and adopts an object already there;
 * setting it here avoids loading zod itself on every page. The content security end-to-end test
 * fails if the probe comes back.
 */
const ZOD_CONFIG_KEY = "__zod_globalConfig";

const existing: unknown = Reflect.get(globalThis, ZOD_CONFIG_KEY);
if (typeof existing === "object" && existing !== null) {
  // Zod already loaded and holds this object: change it in place.
  Reflect.set(existing, "jitless", true);
} else {
  Reflect.set(globalThis, ZOD_CONFIG_KEY, { jitless: true });
}
