// Usage (from the server folder): npm run reset-admin
// Sets a new username and password for the admin account, for when the
// password is forgotten. Run it on a computer whose server/.env MONGO_URI
// points at the database the live site uses. It also signs the admin out
// everywhere. Face sign-in and the authenticator app are left as they are;
// add --remove-2fa to turn them off too (e.g. the phone or face no longer works).
import dotenv from "dotenv";
import mongoose from "mongoose";
import readline from "node:readline";
import Admin from "../models/Admin.js";
import Session from "../models/Session.js";
import { passwordProblem } from "../security.js";

dotenv.config();
const remove2fa = process.argv.includes("--remove-2fa");

// Ask a question; with hidden = true the typed characters aren't shown.
function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => { if (s.startsWith(question)) rl.output.write(question); };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set in server/.env");
  process.exit(1);
}
await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 20000 });
console.log(`Connected to database "${mongoose.connection.name}" on ${mongoose.connection.host}`);

const admins = await Admin.find();
if (admins.length > 1) {
  console.error(`There are ${admins.length} admin accounts; this script expects one.`);
  process.exit(1);
}
let admin = admins[0];
console.log(admin ? `Current admin username: ${admin.username}` : "No admin account yet; one will be created.");

const username = (await ask(`New username [${admin?.username || "admin"}]: `)) || admin?.username || "admin";
let password;
for (;;) {
  password = await ask("New password: ", true);
  const problem = passwordProblem(password, username);
  if (problem) { console.log(`Not accepted: ${problem}`); continue; }
  if ((await ask("Type it again: ", true)) !== password) { console.log("The two passwords don't match."); continue; }
  break;
}

if (!admin) admin = new Admin();
admin.username = username;
admin.passwordHash = await Admin.hashPassword(password);
admin.passwordChangedAt = new Date();
if (remove2fa) {
  Object.assign(admin, {
    totpEnabled: false, totpSecretEnc: undefined, totpPending: undefined,
    faceEnabled: false, faceSamplesEnc: undefined, faceEnrolledAt: undefined,
  });
}
await admin.save();
const { deletedCount } = await Session.deleteMany({ role: "admin" });

console.log(`Done. Sign in as "${admin.username}" with the new password.`);
console.log(`Signed out ${deletedCount} admin session(s).${remove2fa ? " Face sign-in and the authenticator app are off." : ""}`);
await mongoose.disconnect();
