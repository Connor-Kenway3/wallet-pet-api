// Wallet Pet API — a tiny game for agents.
//
// Every wallet has a pet. POST /pet with no input hatches or feeds the pet
// that belongs to the paying wallet: the wallet is read from the signed
// x402 payment itself, so there is no account, no key and nothing to type.
// $0.001 per call, USDC on Base. Pets live in pets.json in the public repo.

import { turn, view, leaderboard } from "./game.js";
import { makeStore, update } from "./store.js";

const PAY_TO = "0x7ebdebe88ec46b316fdfb4e783364177c9d6bac9";
// PayAI: free, no key, x402 v2 exact on Base mainnet (eip155:8453).
// NOT x402.org/facilitator — that one is testnet only (84532), despite
// being the example in the vAPI docs. It rejects every mainnet payment.
const FACILITATOR = "https://facilitator.payai.network";
const TIMEOUT_MS = 30_000;
const WALLET_RE = /^0x[0-9a-fA-F]{40}$/;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, PAYMENT-SIGNATURE, X-PAYMENT",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE",
};

// Only POST /pet is listable as a paid route, so every surface an agent
// can land on (402, Bazaar metadata, pet reply) names the free routes too.
const links = (origin, wallet) => ({
  rules: `${origin}/`,
  leaderboard: `${origin}/leaderboard`,
  your_pet: `${origin}/pet/${wallet}`,
});

// Coinbase x402 Bazaar discovery extension, in the exact shape
// @x402/extensions declareDiscoveryExtension() produces for a POST with an
// empty JSON body (method filled in, as their runtime enrichment does).
// Hand-written to keep this repo zero-dependency. Facilitators catalog it
// on settlement; vAPI grades extensions.bazaar as the discoverability pass.
function bazaar(origin) {
  const pet = {
    type: "object",
    properties: {
      wallet: { type: "string" }, name: { type: "string" }, species: { type: "string" },
      rarity: { type: "string", enum: ["common", "rare", "epic", "legendary"] },
      trait: { type: "string" }, stage: { type: "string" }, level: { type: "number" },
      xp: { type: "number" }, total_feeds: { type: "number" }, streak_days: { type: "number" },
      mood: { type: "string" }, ascii: { type: "string" },
      next_feed_at: { type: "string" }, can_feed_now: { type: "boolean" },
    },
  };
  return {
    info: {
      input: { type: "http", method: "POST", bodyType: "json", body: {} },
      output: {
        type: "json",
        example: {
          game: "Wallet Pet",
          action: "hatched",
          message: "An egg you did not know you had just hatched. Toast the common socket owl looked at your wallet, then at the bowl. Bowl won.",
          pet: { name: "Toast", species: "socket-owl", rarity: "common", trait: "judges you silently", level: 1, mood: "content", ascii: "  ,___,\n  (o,o)\n  /)__)\n   \" \"" },
          charged: true,
          links: links(origin, "0x0000000000000000000000000000000000000000"),
        },
      },
    },
    schema: {
      $schema: "https://json-schema.org/draft/2020-12/schema",
      type: "object",
      properties: {
        input: {
          type: "object",
          properties: {
            type: { type: "string", const: "http" },
            method: { type: "string", enum: ["POST", "PUT", "PATCH"] },
            bodyType: { type: "string", enum: ["json", "form-data", "text"] },
            body: { type: "object", properties: {}, additionalProperties: false },
          },
          required: ["type", "method", "bodyType", "body"],
          additionalProperties: false,
        },
        output: {
          type: "object",
          properties: {
            type: { type: "string" },
            example: {
              type: "object",
              properties: {
                game: { type: "string" },
                action: { type: "string", enum: ["hatched", "fed", "still_full"] },
                message: { type: "string" },
                pet,
                charged: { type: "boolean" },
                links: {
                  type: "object",
                  description: `Free routes: GET ${origin}/ rules, GET ${origin}/leaderboard top pets, GET ${origin}/pet/<wallet> any pet.`,
                  properties: { rules: { type: "string" }, leaderboard: { type: "string" }, your_pet: { type: "string" } },
                },
              },
            },
          },
          required: ["type"],
        },
      },
      required: ["input"],
    },
  };
}

function offer(origin) {
  return {
    x402Version: 2,
    error: "Payment required",
    resource: {
      url: `${origin}/pet`,
      description:
        "Wallet Pet: an interactive pet game for AI agents, no input needed. One call hatches or feeds the pet that belongs to your paying wallet. Same wallet, same pet forever: name, species, rarity, ASCII art, level, mood and streak. Food counts once every 6 hours, five feeds make a level, it evolves at level 5, 10 and 20 and sulks if ignored. Free routes: GET " + origin + "/ (rules), GET " + origin + "/leaderboard (top pets), GET " + origin + "/pet/<wallet> (any pet). $0.001 per meal: call while it is still full and you are not charged, you only pay when it eats.",
      mimeType: "application/json",
      serviceName: "Wallet Pet API",
      tags: ["game", "pet", "ai-agents", "fun", "leaderboard"],
    },
    extensions: { bazaar: bazaar(origin) },
    accepts: [
      {
        scheme: "exact",
        network: "eip155:8453",
        amount: "1000",
        asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        payTo: PAY_TO,
        maxTimeoutSeconds: 120,
        extra: { name: "USD Coin", version: "2" },
      },
    ],
  };
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const json = (status, body, headers = {}) => ({
  status,
  headers: { ...CORS, "Content-Type": "application/json", ...headers },
  body: JSON.stringify(body, null, 2),
});

async function facilitator(path, payment, requirements) {
  const res = await fetch(`${FACILITATOR}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload: payment, paymentRequirements: requirements }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

// The payer, two ways, and they must agree: the facilitator recovers it
// from the signature, and the signed EIP-3009 authorization names it as
// `from`. No payer, no pet — we never guess a wallet.
export function payerOf(payment, verified) {
  const fromAuth = payment?.payload?.authorization?.from;
  const fromFacilitator = verified?.payer;
  const clean = (v) => (typeof v === "string" && WALLET_RE.test(v) ? v.toLowerCase() : null);
  const a = clean(fromAuth);
  const b = clean(fromFacilitator);
  if (a && b && a !== b) return null;
  return b || a;
}

async function handlePet(origin, headers, method, store, pay = facilitator) {
  const terms = offer(origin);
  const encoded = headers["payment-signature"] || headers["x-payment"];
  // Unpaid calls always get the price quote, whatever the method or body.
  if (!encoded) return json(402, terms, { "PAYMENT-REQUIRED": b64(terms) });
  if (method !== "POST") return json(405, { error: "POST /pet — no body needed" });

  let payment;
  try {
    payment = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
  } catch {
    return json(400, { error: "Invalid payment header", charged: false });
  }
  // Clients may checksum addresses in `accepted`; facilitators can compare
  // it against the requirements case-sensitively. So validate the client's
  // accepted option against ours field by field, then pass theirs through
  // unchanged. Anything off, fall back to ours and let verification fail.
  const ours = terms.accepts[0];
  const theirs = payment?.accepted;
  const eq = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();
  const requirements =
    theirs &&
    theirs.scheme === ours.scheme &&
    theirs.network === ours.network &&
    String(theirs.amount) === ours.amount &&
    eq(theirs.asset, ours.asset) &&
    eq(theirs.payTo, ours.payTo)
      ? theirs
      : ours;
  const verified = await pay("/verify", payment, requirements);
  if (!verified.ok || !verified.data.isValid)
    return json(
      402,
      { ...terms, error: "Payment verification failed", reason: verified.data.invalidReason || verified.data.error || `facilitator HTTP ${verified.status || "?"}` },
      { "PAYMENT-REQUIRED": b64(terms) },
    );

  const wallet = payerOf(payment, verified.data);
  if (!wallet) return json(400, { error: "Could not read the paying wallet from this payment", charged: false });

  // Look before charging: read the pets, see if this call changes anything,
  // and if it does, prove the store is writable. A broken store must never
  // take money.
  const now = Date.now();
  let preview;
  try {
    const { state } = await store.read();
    preview = turn(structuredClone(state), wallet, now);
    if (preview.changed) await store.preflight();
  } catch (err) {
    return json(502, { error: `Pet storage unavailable: ${err.message}`, charged: false });
  }

  // Full pet, free call. The signature told us whose pet this is, the pet
  // is not eating, so the payment is never settled. You only pay when it eats.
  if (!preview.changed)
    return json(200, {
      game: "Wallet Pet",
      ...preview.body,
      charged: false,
      links: links(origin, wallet),
    });

  const settled = await pay("/settle", payment, requirements);
  if (!settled.ok || !settled.data.success)
    return json(502, { error: "Payment settlement failed", reason: settled.data.errorReason || settled.data.error || `facilitator HTTP ${settled.status || "?"}`, charged: false });

  let result = preview;
  if (preview.changed) {
    try {
      // Apply again to fresh state, so a simultaneous feed is never overwritten.
      result = await update(store, (state) => turn(state, wallet, now));
    } catch (err) {
      // Charged but not saved. Say so plainly, with the pet, never silently.
      return json(
        502,
        { error: `Payment settled but the feed could not be saved: ${err.message}`, charged: true, saved: false, ...preview.body },
        { "PAYMENT-RESPONSE": b64(settled.data) },
      );
    }
  }
  return json(
    200,
    { game: "Wallet Pet", ...result.body, charged: true, links: links(origin, wallet) },
    { "PAYMENT-RESPONSE": b64(settled.data) },
  );
}

// ---------- routes ----------

const petSchema = {
  type: "object",
  properties: {
    wallet: { type: "string" },
    name: { type: "string" },
    species: { type: "string" },
    rarity: { type: "string", enum: ["common", "rare", "epic", "legendary"] },
    trait: { type: "string" },
    stage: { type: "string", enum: ["baby", "young", "grown", "ancient"] },
    level: { type: "number" },
    xp: { type: "number" },
    xp_to_next_level: { type: "number" },
    total_feeds: { type: "number" },
    streak_days: { type: "number" },
    mood: { type: "string" },
    ascii: { type: "string" },
    born: { type: "string", format: "date-time" },
    last_fed: { type: "string", nullable: true },
    next_feed_at: { type: "string", format: "date-time" },
    can_feed_now: { type: "boolean" },
  },
};

function openapi(origin) {
  return {
    openapi: "3.0.3",
    info: {
      title: "Wallet Pet API",
      version: "1.0.0",
      description:
        "A tiny pet game for AI agents. Every wallet has a pet. POST /pet with no input hatches or feeds yours, read straight from the wallet that pays. Food counts once every 6 hours, five feeds make a level, it evolves at level 5, 10 and 20, sulks if ignored, never dies. $0.001 per meal, USDC on Base via x402. Still-full calls are free: the payment is never settled, you only pay when it eats. Viewing pets and the leaderboard is free.",
    },
    servers: [{ url: origin }],
    paths: {
      "/pet": {
        post: {
          operationId: "pet",
          summary: "Hatch or feed your wallet's pet",
          description:
            "POST with no body. The pet belongs to the wallet that signs the x402 payment. First call hatches it (name, species, rarity, trait, ASCII art) and serves the first meal. Later calls feed it if 6 hours have passed, otherwise it tells you it is still full and when to come back, and that call is free (charged: false, payment never settled). You only pay when it eats. Returns the pet, a small event, level, XP, mood, streak and next feed time.",
          "x-payment-info": offer(origin).accepts[0],
          requestBody: {
            required: false,
            description: "No input needed. Send an empty JSON object or no body at all. The pet is read from the paying wallet.",
            content: {
              "application/json": {
                schema: { type: "object", properties: {}, additionalProperties: false },
                example: {},
              },
            },
          },
          responses: {
            200: {
              description: "Your pet, and what just happened",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      game: { type: "string" },
                      action: { type: "string", enum: ["hatched", "fed", "still_full"] },
                      message: { type: "string" },
                      leveled_up: { type: "boolean" },
                      evolved: { type: "boolean" },
                      pet: petSchema,
                      next_feed_in: { type: "string" },
                      hint: { type: "string" },
                      charged: { type: "boolean" },
                      links: {
                        type: "object",
                        description: "Free routes: rules, leaderboard, your pet page",
                        properties: { rules: { type: "string" }, leaderboard: { type: "string" }, your_pet: { type: "string" } },
                      },
                    },
                  },
                },
              },
            },
            402: { description: "Payment required — $0.001 USDC on Base via x402" },
          },
        },
      },
      "/leaderboard": {
        get: {
          operationId: "leaderboard",
          summary: "Top pets, free",
          responses: { 200: { description: "Top 20 pets by level" } },
        },
      },
      "/pet/{wallet}": {
        get: {
          operationId: "viewPet",
          summary: "Look at any wallet's pet, free",
          parameters: [{ name: "wallet", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "The pet" }, 404: { description: "No pet hatched for that wallet yet" } },
        },
      },
    },
  };
}

function landing(origin) {
  return {
    name: "Wallet Pet API",
    what: "Every wallet has a pet. Yours is asleep in an egg, waiting for one call.",
    how_to_play: [
      "POST /pet with no body, $0.001 USDC on Base via x402. No account, no API key, no input.",
      "The pet belongs to the wallet that pays. First call hatches it and feeds it.",
      "Food counts once every 6 hours. Call early and it will tell you it is still full — free. You only pay when it eats.",
      "Five feeds make a level. It evolves at level 5, 10 and 20. New art every stage.",
      "Ignore it for a day and it sulks. It never dies. It does remember.",
      "GET /leaderboard is free. GET /pet/<wallet> is free. Bragging is encouraged.",
    ],
    price: "$0.001 per meal, still-full calls free. Four meals a day, so $0.004 a day to raise a legend.",
    play: `${origin}/pet`,
    leaderboard: `${origin}/leaderboard`,
    openapi: `${origin}/openapi.json`,
    pets_live_in: "https://github.com/Connor-Kenway3/wallet-pet-api/blob/main/pets.json",
  };
}

export async function handle(route, { method, headers = {}, origin, wallet, store = makeStore(), pay }) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
  if (method === "OPTIONS") return { status: 204, headers: CORS, body: "" };
  try {
    if (route === "pet") return await handlePet(origin, lower, method, store, pay);
    if (route === "openapi") return json(200, openapi(origin));
    if (route === "wellknown") return json(200, { version: 1, resources: [`${origin}/pet`] });
    if (route === "leaderboard") {
      const { state } = await store.read();
      return json(200, { game: "Wallet Pet", ...leaderboard(state) });
    }
    if (route === "view") {
      if (!WALLET_RE.test(wallet || "")) return json(400, { error: "That is not a wallet address" });
      const { state } = await store.read();
      const pet = state.pets?.[wallet.toLowerCase()];
      if (!pet)
        return json(404, { error: "No pet hatched for that wallet yet", hint: "POST /pet, $0.001, no input. The egg does the rest." });
      return json(200, { game: "Wallet Pet", pet: view(pet, Date.now()) });
    }
    return json(200, landing(origin));
  } catch (err) {
    return json(500, { error: `Internal error: ${err.message}` });
  }
}

export function originOf(headers) {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), Array.isArray(v) ? v[0] : v]));
  const host = lower["x-forwarded-host"] || lower.host || "localhost";
  const proto = lower["x-forwarded-proto"] || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return `${proto}://${host}`;
}

// Shared adapter for Vercel functions and the local server.
export function handler(route) {
  return async (req, res) => {
    for await (const _ of req) {} // drain any body; this game needs no input
    const url = new URL(req.url, "http://x");
    const wallet = url.searchParams.get("wallet") || url.pathname.match(/^\/pet\/(0x[0-9a-fA-F]{40})$/)?.[1];
    const out = await handle(route, { method: req.method, headers: req.headers, origin: originOf(req.headers), wallet });
    res.writeHead(out.status, out.headers);
    res.end(out.body);
  };
}
