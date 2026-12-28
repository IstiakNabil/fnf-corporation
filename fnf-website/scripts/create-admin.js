// Create an administrator, or reset an existing user's password and make them an administrator.
//   npm run create-admin -- <username>
// The password is asked for interactively (or read from ADMIN_PASSWORD for automation).
import { createInterface } from 'node:readline';
import { db, audit } from '../server/db.js';
import { hashPassword, passwordProblem } from '../server/auth.js';

const username = process.argv[2];
if (!username || !/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
  console.error('Usage: npm run create-admin -- <username>   (3–40 letters, numbers, . _ -)');
  process.exit(1);
}

function ask(question) {
  return new Promise((done) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(question)) process.stdout.write(s); };
    rl.question(question, (answer) => { rl.close(); process.stdout.write('\n'); done(answer); });
  });
}

let password = process.env.ADMIN_PASSWORD;
if (!password) {
  password = await ask('Password: ');
  if ((await ask('Repeat password: ')) !== password) { console.error('The passwords do not match.'); process.exit(1); }
}
const problem = passwordProblem(password);
if (problem) { console.error(problem); process.exit(1); }

const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
if (existing) {
  db.prepare("UPDATE users SET password_hash = ?, role = 'admin', disabled = 0 WHERE id = ?").run(hashPassword(password), existing.id);
  audit('cli', 'user_update', `${username}: password reset and admin role from the command line`);
  console.log(`Updated ${username}: new password, administrator role, enabled.`);
} else {
  db.prepare("INSERT INTO users (username, name, role, password_hash) VALUES (?, ?, 'admin', ?)").run(username, username, hashPassword(password));
  audit('cli', 'user_create', `${username} (admin) from the command line`);
  console.log(`Created administrator ${username}. Sign in at /admin/`);
}
db.close();
