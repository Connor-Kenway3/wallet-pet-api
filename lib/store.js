// Pet storage. In production the database is pets.json in this repo:
// every hatch and feed is a GitHub commit, so the ledger is public and
// anyone can watch the pets grow. PET_STORE=local swaps in a plain file,
// for tests and local runs only.

import { readFile, writeFile } from "node:fs/promises";

const REPO = process.env.GITHUB_REPO || "Connor-Kenway3/wallet-pet-api";
const BRANCH = process.env.GITHUB_BRANCH || "main";
const PATH = "pets.json";
const TIMEOUT_MS = 10_000;

const empty = () => ({ pets: {} });

function localStore() {
  const file = process.env.PETS_FILE || "pets.json";
  const read = async () => {
    try {
      return { state: JSON.parse(await readFile(file, "utf8")), sha: null };
    } catch {
      return { state: empty(), sha: null };
    }
  };
  return {
    kind: "local",
    read,
    async preflight() {},
    async write(state) {
      await writeFile(file, JSON.stringify(state, null, 2) + "\n");
    },
  };
}

function githubStore() {
  const token = process.env.GITHUB_TOKEN;
  const api = async (path, init = {}) =>
    fetch(`https://api.github.com${path}`, {
      ...init,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "WalletPetAPI/1.0",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init.headers || {}),
      },
    });

  return {
    kind: "github",
    async read() {
      // Always fresh from GitHub, never the copy bundled at deploy time.
      const res = await api(`/repos/${REPO}/contents/${PATH}?ref=${BRANCH}`);
      if (res.status === 404) return { state: empty(), sha: null };
      if (!res.ok) throw new Error(`pets.json read failed: ${res.status}`);
      const data = await res.json();
      return { state: JSON.parse(Buffer.from(data.content, "base64").toString("utf8")), sha: data.sha };
    },
    // Checked before any payment settles: if we cannot write, we do not charge.
    async preflight() {
      if (!token) throw new Error("GITHUB_TOKEN is not set, pets cannot be saved");
      const res = await api(`/repos/${REPO}`);
      if (!res.ok) throw new Error(`GitHub repo check failed: ${res.status}`);
      const repo = await res.json();
      if (repo.permissions && repo.permissions.push === false)
        throw new Error("GITHUB_TOKEN cannot write to the pet repo");
    },
    async write(state, sha, message) {
      const res = await api(`/repos/${REPO}/contents/${PATH}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: message || "Update pets",
          content: Buffer.from(JSON.stringify(state, null, 2) + "\n").toString("base64"),
          branch: BRANCH,
          ...(sha ? { sha } : {}),
        }),
      });
      if (res.status === 409 || res.status === 422) {
        const err = new Error("pets.json changed under us");
        err.conflict = true;
        throw err;
      }
      if (!res.ok) throw new Error(`pets.json write failed: ${res.status}`);
    },
  };
}

export const makeStore = () => (process.env.PET_STORE === "local" ? localStore() : githubStore());

// Read, apply, write. On a commit conflict (two agents feeding at the same
// second) re-read and apply the turn again to the fresh state.
export async function update(store, mutator) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    const { state, sha } = await store.read();
    const result = mutator(state);
    if (!result.changed) return result;
    try {
      await store.write(state, sha, result.commit);
      return result;
    } catch (err) {
      lastError = err;
      if (!err.conflict) throw err;
    }
  }
  throw lastError;
}
