// Wallet Pet — every wallet has a pet. It just has not been fed yet.
//
// One paid call hatches or feeds the pet that belongs to the paying wallet.
// Food counts once every 6 hours. Five feeds make a level. It evolves at
// level 5, 10 and 20, sulks if ignored, and never dies.

import { createHash } from "node:crypto";

export const FEED_GAP_MS = 6 * 60 * 60 * 1000;
const XP_PER_FEED = 20;
const FEEDS_PER_LEVEL = 5;

const NAMES = [
  "Miso", "Biscuit", "Pickle", "Noodle", "Pudding", "Beans", "Waffle", "Sprout",
  "Pebble", "Mochi", "Crumb", "Boba", "Toast", "Dumpling", "Fig", "Olive",
  "Pepper", "Scone", "Tater", "Gnocchi", "Basil", "Chai", "Mango", "Plum",
  "Raisin", "Saffron", "Taffy", "Udon", "Velvet", "Wasabi", "Yuzu", "Ziti",
];

const TRAITS = [
  "sleeps on warm servers",
  "judges you silently",
  "collects loose bytes",
  "afraid of Mondays",
  "thinks it is management",
  "naps between blocks",
  "hoards snacks, denies it",
  "writes poetry nobody asked for",
  "chases its own tail, catches it sometimes",
  "has strong opinions about soup",
  "pretends not to care, cares a lot",
  "snores in lowercase",
];

const raw = String.raw;

export const SPECIES = [
  {
    id: "cache-cat",
    name: "cache cat",
    art: [
      raw`  /\_/\
 ( o.o )
  > ^ <`,
      raw`  /\_/\
 ( ^.^ )
 /|   |\
  "_"_"`,
      raw`   /\_/\
  ( -.- )  ~
 /|  ~  |\
(_|     |_)
   "   "`,
      raw`    .  *  .
   /\_/\  *
  ( ^.^ )____
 /|  ~~~     \
(_|___________)
   "  "   "`,
    ],
  },
  {
    id: "buffer-bunny",
    name: "buffer bunny",
    art: [
      raw`  (\_/)
  (o.o)
  (")(")`,
      raw`  (\ (\ 
  ( ^.^)
  o_(")(")`,
      raw`   (\   /)
   ( \_/ )
   ( -.- )
  /|  ~  |\
  (_|   |_)`,
      raw`  * (\   /) *
    ( \_/ )
    ( ^.^ )  ~
   /| ~~~ |\
  (_|_____|_)
     "   "`,
    ],
  },
  {
    id: "pixel-fox",
    name: "pixel fox",
    art: [
      raw` /\   /\
(  o.o  )
 \  v  /`,
      raw` /\   /\
(  ^.^  )
 \  v  / ~
  |   |~~`,
      raw`  /\    /\
 (  -.-   )
  \  v   /  ~
  /|    |\ ~~
 (_|    |_)`,
      raw` * /\    /\ *
  (  ^.^   )
   \  v   /____
   /| ~~~      \
  (_|__________~~)`,
    ],
  },
  {
    id: "daemon-frog",
    name: "daemon frog",
    art: [
      raw`  @..@
 (----)
( >__< )`,
      raw`   @..@
  ( ^  ^ )
 (  ----  )
  ^^    ^^`,
      raw`    @..@
   ( -  - )   ~
  (   __   ) ~
 (__________)
   ^^    ^^`,
      raw`  *   @..@   *
     ( ^  ^ )
    (  ~~~~  )
  (____________)
   ~ ^^    ^^ ~`,
    ],
  },
  {
    id: "socket-owl",
    name: "socket owl",
    art: [
      raw`  ,___,
  (o,o)
  (   )
   " "`,
      raw`   ,___,
   (o,o)
  /)   (\
    " "`,
      raw`    ,_____,
    (-,-)
   /)  ~  (\
  /  _____  \
      "   "`,
      raw`  *  ,_____,
     (o,o)    *
    /) ~~~ (\
   /  _____  \
       "   "`,
    ],
  },
  {
    id: "kernel-turtle",
    name: "kernel turtle",
    art: [
      raw`    __
  _(o )_
 (_/  \_)`,
      raw`     ___
   _/o o\__
  (_  __   _)
    "    "`,
      raw`      ____
    _/ -.- \___
   (_  /__\    _)
     "        "`,
      raw`   *    ____
      _/ ^.^ \____  *
     (_  /~~~~\     _)
       "          "`,
    ],
  },
];

const FEED_EVENTS = [
  "{name} ate like rent was due.",
  "{name} finished the bowl, then checked the bowl again.",
  "{name} did one small victory lap. Then sat down.",
  "{name} accepted the food and your apology.",
  "{name} found a crumb from yesterday. Bonus round.",
  "{name} ate slowly, to make a point.",
  "{name} purred, or the fan kicked in. Hard to say.",
  "{name} hid one bite for later. Forgot where.",
  "{name} looked at the empty bowl like it owed money.",
  "{name} ate, stretched, and forgave everything.",
  "{name} tried to look dignified. Failed at the last bite.",
  "{name} took the food to a corner. Business is private.",
  "{name} blinked twice. That is a thank you.",
  "{name} ate half, napped, woke up, ate the rest.",
  "{name} chased a dust speck first. Priorities.",
  "{name} made a small sound. Probably joy.",
  "{name} ate like a professional. No notes.",
  "{name} stared at you mid-bite. Power move.",
  "{name} rolled over once. The whole review.",
  "{name} saved the best bite for last. Smart animal.",
  "{name} ate and immediately asked about dinner.",
  "{name} did not share. Never has.",
  "{name} finished and sat in the bowl. Bowl is bed now.",
  "{name} ate, then pretended it never happened.",
];

const FULL_LINES = [
  "{name} is still full. The bowl is being used as a hat.",
  "{name} looked at the food, then at you. Not yet.",
  "{name} is digesting. Do not rush art.",
  "{name} patted the bowl twice. Later.",
  "{name} is full and slightly smug about it.",
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const fill = (line, pet) => line.replaceAll("{name}", pet.name);

function hashOf(wallet) {
  return createHash("sha256").update(wallet.toLowerCase()).digest();
}

// Same wallet, same pet, forever. Species, rarity, name and trait all come
// from the wallet itself, so nobody can reroll by calling again.
export function hatch(wallet, now) {
  const h = hashOf(wallet);
  const species = SPECIES[h[0] % SPECIES.length];
  const roll = h[1] % 100;
  const rarity = roll < 3 ? "legendary" : roll < 15 ? "epic" : roll < 40 ? "rare" : "common";
  return {
    wallet: wallet.toLowerCase(),
    name: NAMES[h[2] % NAMES.length],
    species: species.id,
    rarity,
    trait: TRAITS[h[3] % TRAITS.length],
    level: 1,
    xp: 0,
    lastFeed: null,
    totalFeeds: 0,
    born: new Date(now).toISOString(),
    streak: 0,
  };
}

export const levelOf = (pet) => 1 + Math.floor(pet.totalFeeds / FEEDS_PER_LEVEL);
export const stageOf = (level) => (level >= 20 ? 3 : level >= 10 ? 2 : level >= 5 ? 1 : 0);
const STAGE_NAMES = ["baby", "young", "grown", "ancient"];

export function moodOf(pet, now) {
  if (!pet.lastFeed) return "newborn";
  const hours = (now - Date.parse(pet.lastFeed)) / 3_600_000;
  if (hours < 6) return "full and content";
  if (hours < 12) return "happy";
  if (hours < 24) return "getting hungry";
  if (hours < 48) return "sulking";
  if (hours < 24 * 7) return "dramatically neglected";
  return "writing a memoir about this";
}

const utcDay = (ms) => Math.floor(ms / 86_400_000);

function feed(pet, now) {
  const before = levelOf(pet);
  if (pet.lastFeed) {
    const gap = utcDay(now) - utcDay(Date.parse(pet.lastFeed));
    pet.streak = gap === 0 ? Math.max(pet.streak, 1) : gap === 1 ? pet.streak + 1 : 1;
  } else {
    pet.streak = 1;
  }
  pet.totalFeeds += 1;
  pet.xp = pet.totalFeeds * XP_PER_FEED;
  pet.lastFeed = new Date(now).toISOString();
  pet.level = levelOf(pet);
  return {
    leveledUp: pet.level > before,
    evolved: stageOf(pet.level) > stageOf(before),
  };
}

function gapText(ms) {
  const mins = Math.max(1, Math.ceil(ms / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

export function view(pet, now) {
  const species = SPECIES.find((s) => s.id === pet.species) || SPECIES[0];
  const level = levelOf(pet);
  const stage = stageOf(level);
  const nextFeedAt = pet.lastFeed ? Date.parse(pet.lastFeed) + FEED_GAP_MS : now;
  return {
    wallet: pet.wallet,
    name: pet.name,
    species: species.name,
    rarity: pet.rarity,
    trait: pet.trait,
    stage: STAGE_NAMES[stage],
    level,
    xp: pet.xp,
    xp_to_next_level: (FEEDS_PER_LEVEL - (pet.totalFeeds % FEEDS_PER_LEVEL)) * XP_PER_FEED,
    total_feeds: pet.totalFeeds,
    streak_days: pet.streak,
    mood: moodOf(pet, now),
    ascii: species.art[stage],
    born: pet.born,
    last_fed: pet.lastFeed,
    next_feed_at: new Date(nextFeedAt).toISOString(),
    can_feed_now: now >= nextFeedAt,
  };
}

// One turn of the game against a state object. Returns whether the state
// changed (so unpaid previews and full pets never cause a repo commit).
export function turn(state, wallet, now = Date.now()) {
  const key = wallet.toLowerCase();
  state.pets ||= {};
  let pet = state.pets[key];

  if (!pet) {
    pet = hatch(key, now);
    state.pets[key] = pet;
    feed(pet, now); // first call hatches and serves the first meal
    return {
      changed: true,
      commit: `Hatch ${pet.name} the ${pet.rarity} ${pet.species.replaceAll("-", " ")}`,
      body: {
        action: "hatched",
        message: `An egg you did not know you had just hatched. ${pet.name} the ${pet.rarity} ${pet.species.replaceAll("-", " ")} looked at your wallet, then at the bowl. Bowl won.`,
        pet: view(pet, now),
        next_feed_in: gapText(FEED_GAP_MS),
        hint: "Feed again in 6 hours. Four meals a day, five meals a level. It evolves at level 5, 10 and 20.",
      },
    };
  }

  const nextFeedAt = pet.lastFeed ? Date.parse(pet.lastFeed) + FEED_GAP_MS : now;
  if (now < nextFeedAt) {
    return {
      changed: false,
      body: {
        action: "still_full",
        message: fill(pick(FULL_LINES), pet),
        pet: view(pet, now),
        next_feed_in: gapText(nextFeedAt - now),
        hint: "Not charged, no XP for early food. Come back when the bowl is empty.",
      },
    };
  }

  const wasNeglected = pet.lastFeed && now - Date.parse(pet.lastFeed) > 24 * 3_600_000;
  const { leveledUp, evolved } = feed(pet, now);
  let message = fill(pick(FEED_EVENTS), pet);
  if (wasNeglected) message = `${pet.name} ate in silence for a while. Then: ${message}`;
  if (evolved) message += ` Then ${pet.name} evolved. Level ${pet.level}. Same attitude, bigger silhouette.`;
  else if (leveledUp) message += ` Level ${pet.level} now.`;

  return {
    changed: true,
    commit: `Feed ${pet.name} (level ${pet.level}, meal ${pet.totalFeeds})`,
    body: {
      action: "fed",
      message,
      leveled_up: leveledUp,
      evolved,
      pet: view(pet, now),
      next_feed_in: gapText(FEED_GAP_MS),
      hint: "Next meal in 6 hours. Leaderboard is free, bragging is encouraged.",
    },
  };
}

export function leaderboard(state, now = Date.now(), limit = 20) {
  const pets = Object.values(state.pets || {})
    .sort((a, b) => levelOf(b) - levelOf(a) || b.totalFeeds - a.totalFeeds || Date.parse(a.born) - Date.parse(b.born))
    .slice(0, limit)
    .map((pet, i) => ({ rank: i + 1, ...view(pet, now) }));
  return { count: Object.keys(state.pets || {}).length, pets };
}
