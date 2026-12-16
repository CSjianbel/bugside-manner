// Fills the running stack with made-up data through the public gateway:
// three users, one team, a few tasks, and one assignment (so a notification exists).
// Safe to run twice: existing users log in instead of registering again.
//   npm run seed
import { Browser, PASSWORD } from "../tests/api.js";

const PEOPLE = [
  { name: "Ada Seed", email: "ada.seed@example.test" },
  { name: "Ben Seed", email: "ben.seed@example.test" },
  { name: "Cleo Seed", email: "cleo.seed@example.test" },
];

async function signIn(person: (typeof PEOPLE)[number]) {
  const browser = new Browser();
  const reg = await browser.request("POST", "/api/auth/register", {
    ...person,
    password: PASSWORD,
  });
  if (reg.status !== 201 && reg.status !== 409)
    throw new Error(`register ${person.email}: ${reg.status}`);
  const login = await browser.request("POST", "/api/auth/login", {
    email: person.email,
    password: PASSWORD,
  });
  if (login.status !== 200) throw new Error(`login ${person.email}: ${login.status}`);
  return browser;
}

const [ada, ben, cleo] = await Promise.all(PEOPLE.map(signIn));
const existing = await ada!.request("GET", "/api/teams");
if (existing.body.items.some((t: { name: string }) => t.name === "Seed Squad")) {
  console.log("Already seeded. Log in as", PEOPLE[0]!.email, "with password", PASSWORD);
  process.exit(0);
}

const team = (await ada!.request("POST", "/api/teams", { name: "Seed Squad" })).body;
for (const person of PEOPLE.slice(1)) {
  const res = await ada!.request("POST", `/api/teams/${team.id}/members`, { email: person.email });
  if (res.status !== 201 && res.status !== 200)
    throw new Error(`add ${person.email}: ${res.status}`);
}

const titles = ["Draft the launch notes", "Fix the login redirect", "Review the pricing page"];
const tasks = [];
for (const title of titles) {
  tasks.push((await ada!.request("POST", "/api/tasks", { teamId: team.id, title })).body);
}
const benId = (await ben!.request("GET", "/api/me")).body.id;
const cleoId = (await cleo!.request("GET", "/api/me")).body.id;
await ada!.request("POST", `/api/tasks/${tasks[0].id}/assign`, { assigneeId: benId });
await ada!.request("POST", `/api/tasks/${tasks[1].id}/assign`, { assigneeId: cleoId });
await ada!.request("PATCH", `/api/tasks/${tasks[2].id}`, { status: "IN_PROGRESS" });

console.log(`Seeded team "Seed Squad" with ${tasks.length} tasks.`);
console.log(`Log in at http://localhost:3000/login as ${PEOPLE.map((p) => p.email).join(", ")}`);
console.log(`Password for all: ${PASSWORD}`);
