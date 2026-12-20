// Game tests with simulated wallets and time travel. No payments, no network.
import assert from "node:assert";
import { turn, view, leaderboard, hatch, FEED_GAP_MS } from "./lib/game.js";
import { payerOf, handle } from "./lib/app.js";

const A = "0x1111111111111111111111111111111111111111";
const B = "0x2222222222222222222222222222222222222222";
const C = "0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD";
let now = Date.parse("2026-12-20T00:00:00Z");
const state = { pets: {} };

// Payer extraction: facilitator payer + signed authorization must agree.
const payment = { payload: { authorization: { from: A } } };
assert.equal(payerOf(payment, { payer: A }), A);
assert.equal(payerOf(payment, {}), A);
assert.equal(payerOf(payment, { payer: B }), null);
assert.equal(payerOf({}, {}), null);

// Same wallet, same pet.
assert.deepEqual(hatch(C, now), hatch(C.toLowerCase(), now));

// Hatch: first call also feeds.
let r = turn(state, A, now);
assert.equal(r.action ?? r.body.action, "hatched");
assert.equal(r.changed, true);
assert.equal(r.body.pet.level, 1);
assert.equal(r.body.pet.total_feeds, 1);
assert.ok(r.body.pet.ascii.length > 10);
const firstPet = r.body;
console.log(JSON.stringify(firstPet, null, 2));

// Early call: still full, no XP, no state change (so no repo commit).
r = turn(state, A, now + 60 * 60 * 1000);
assert.equal(r.body.action, "still_full");
assert.equal(r.changed, false);
assert.equal(r.body.pet.total_feeds, 1);
assert.equal(r.body.next_feed_in, "5h 0m");

// Feed on time until level 2 (5 meals), then to evolution at level 5.
let evolved = null;
for (let i = 2; i <= 20; i++) {
  now += FEED_GAP_MS;
  r = turn(state, A, now);
  assert.equal(r.body.action, "fed", `meal ${i}`);
  if (i === 5) {
    assert.equal(r.body.pet.level, 2);
    assert.equal(r.body.leveled_up, true);
  }
  if (r.body.evolved) evolved = r.body;
}
assert.equal(r.body.pet.level, 5);
assert.ok(evolved, "should evolve at level 5");
assert.equal(evolved.pet.stage, "young");
assert.notEqual(evolved.pet.ascii, firstPet.pet.ascii);
console.log("\nEVOLVED:", evolved.message);
console.log(evolved.pet.ascii);

// Neglect: mood drops, pet survives, streak resets on return.
const later = now + 3 * 86_400_000;
assert.equal(view(state.pets[A], later).mood, "dramatically neglected");
r = turn(state, A, later);
assert.equal(r.body.action, "fed");
assert.equal(r.body.pet.streak_days, 1);
assert.match(r.body.message, /silence/);

// Leaderboard order.
turn(state, B, later);
turn(state, C, later);
now = later + FEED_GAP_MS;
turn(state, C, now);
const board = leaderboard(state, now);
assert.equal(board.count, 3);
assert.equal(board.pets[0].wallet, A);
assert.equal(board.pets[1].wallet, C.toLowerCase());
console.log("\nLEADERBOARD:", board.pets.map((p) => `#${p.rank} ${p.name} the ${p.rarity} ${p.species}, level ${p.level}`).join(" | "));

// Long run: ancient at level 20.
let t = now;
for (let i = state.pets[A].totalFeeds; i < 95; i++) {
  t += FEED_GAP_MS;
  turn(state, A, t);
}
assert.equal(view(state.pets[A], t).level, 20);
assert.equal(view(state.pets[A], t).stage, "ancient");
console.log("\nANCIENT:\n" + view(state.pets[A], t).ascii);
// Money flow, mocked facilitator + store: a full pet is never charged,
// a hatch/feed settles exactly once.
{
  const calls = [];
  const pay = async (path) => {
    calls.push(path);
    return path === "/verify"
      ? { ok: true, data: { isValid: true, payer: A } }
      : { ok: true, data: { success: true } };
  };
  let saved = { pets: {} };
  turn(saved, A, Date.now()); // hatched and fed just now: full
  const store = {
    read: async () => ({ state: structuredClone(saved), sha: "x" }),
    preflight: async () => {},
    write: async (state) => { saved = structuredClone(state); },
  };
  const headers = { "payment-signature": Buffer.from(JSON.stringify({ payload: { authorization: { from: A } } })).toString("base64") };
  const req = { method: "POST", headers, origin: "https://example.test", store, pay };

  let out = await handle("pet", req);
  let body = JSON.parse(out.body);
  assert.equal(out.status, 200);
  assert.equal(body.action, "still_full");
  assert.equal(body.charged, false);
  assert.ok(body.next_feed_in);
  assert.deepEqual(calls, ["/verify"], "full pet must never settle");

  saved = { pets: {} }; // no pet: hatch eats, so it pays
  calls.length = 0;
  out = await handle("pet", req);
  body = JSON.parse(out.body);
  assert.equal(body.action, "hatched");
  assert.equal(body.charged, true);
  assert.deepEqual(calls, ["/verify", "/settle"]);
  console.log("\nFULL PET: free, no settle. HATCH: settled once.");
}

console.log("\nAll tests passed.");
