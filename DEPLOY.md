# Deploying Campus Lost & Found

The app deploys as **one Node.js web service**: the Express server delivers both the
React website (built into `client/dist`) and the API on the same address. That keeps
login cookies first-party (no cross-site cookie problems) and needs only one host.

```
Browser ──https──> Node server (website + /api + /uploads) ──TLS──> MongoDB Atlas
                                                                    (data + photos)
```

Photos are stored **inside MongoDB (GridFS)** in production, so nothing is lost when
the host restarts or redeploys (most hosts wipe their disk on every deploy).

---

## 1. Database: MongoDB Atlas

1. **Database user**: Atlas → *Database Access* → *Add new database user*.
   - Password authentication, a long generated password.
   - Role: *Read and write to any database*, or better a custom role with `readWrite` on `lostfound` only.
   - If the old password was ever shared or posted, change it now.
2. **Network access**: Atlas → *Network Access* → *Add IP address*. Only the **server's** IP is
   needed, not the visitors' IPs. Pick one:
   - Host with a static outbound IP (Render paid plans, Railway, a VPS): add that IP.
   - Render: add the outbound IP ranges listed under your service → *Connect* → *Outbound*.
   - Free hosts without fixed IPs: `0.0.0.0/0` (allow from anywhere). This is acceptable only
     with a strong, unique DB password, because the password is then the only barrier.
   - For local development, also add your own IP (*Add current IP address*).
3. **Connection string**: *Connect* → *Drivers* → copy it, put the password in, and add the
   database name before the `?`:
   ```
   mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/lostfound?retryWrites=true&w=majority
   ```
   If the password contains `@ : / ? # %`, URL-encode it, or use a letters-and-digits password.

## 2. Secrets

Generate once and store them somewhere safe (a password manager):

```powershell
node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('base64url'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

`ENCRYPTION_KEY` must **never change** after the first start: it encrypts the admin's
authenticator-app secret.

## 3. Host the app

### Option A: Render (Blueprint, easiest)

1. Push this repository to GitHub.
2. Render → *New* → *Blueprint* → choose the repository. Render reads `render.yaml`.
3. Fill in the values it asks for:

   | Variable | Value |
   |---|---|
   | `APP_URL` | `https://<service-name>.onrender.com` (or your own domain) |
   | `MONGO_URI` | the Atlas string from step 1 |
   | `ENCRYPTION_KEY` | 64 hex characters from step 2 |
   | `ADMIN_USER` | the admin username |
   | `ADMIN_PASS` | 12+ characters, not containing the username |

   `JWT_SECRET` is generated automatically; `NODE_ENV=production` and `STORAGE=gridfs` are preset.
4. Deploy. When `/api/health` answers `{"status":"ok"}` the site is live.

If you don't know the final URL before the first deploy, enter a placeholder,
then correct `APP_URL` after the service is created and redeploy.

### Option B: any other Node host (Railway, Fly.io, a VPS, etc.)

| Setting | Value |
|---|---|
| Node version | 20 or newer |
| Build command | `npm run build` |
| Start command | `npm start` |
| Health check | `/api/health` |
| Environment | the same variables as the table above, plus `NODE_ENV=production` |

On your own VPS behind Nginx/Caddy, proxy everything to `localhost:PORT` and keep
`TRUST_PROXY=1` (the default in production) so client IPs and https are detected.

## 4. Environment variables reference

| Variable | Required | Meaning |
|---|---|---|
| `NODE_ENV` | yes | `production` turns on secure cookies, https redirect, strict admin password, GridFS photos |
| `APP_URL` | yes | Public https address. The only origin allowed to call the API |
| `MONGO_URI` | yes | MongoDB connection string |
| `JWT_SECRET` | yes | 32+ random characters, signs sessions |
| `ENCRYPTION_KEY` | yes | 64 hex characters, never change it |
| `ADMIN_USER`, `ADMIN_PASS` | yes | The admin's sign-in. Checked on every start: the database is made to match (other admin accounts are deleted; a changed `ADMIN_PASS` replaces the password and signs the admin out). Keep them set |
| `PORT` | no | Set by the host automatically (default 5000) |
| `STORAGE` | no | `gridfs` (production default) or `local` |
| `CLIENT_ORIGIN` | no | Extra allowed origins (comma-separated); defaults to `APP_URL` |
| `APP_NAME` | no | Name shown in the admin's authenticator app |
| `FACE_MATCH_THRESHOLD` | no | How close a face scan must be to the saved one (default `0.45`; lower = stricter) |
| `COOKIE_SECURE`, `TRUST_PROXY` | no | Overrides; production defaults are right for normal hosts |
| `BACKUP_DIR` | no | Folder for automatic daily backups (needs a persistent disk) |

## 5. After the first deploy

1. Open the site and sign in as admin with `ADMIN_USER` / `ADMIN_PASS`.
2. Admin → *Security*: turn on **face sign-in** and/or the authenticator app, and save the recovery codes.
   Face sign-in needs a webcam and an https address (browsers only allow the camera on https or localhost).
3. To change the admin password later, change `ADMIN_PASS` on the host and redeploy (the in-app password form is turned off while it is set).
4. If you later move to a custom domain, update `APP_URL` and redeploy.

## 6. Backups

Everything, photos included, is in MongoDB, so:

- **Atlas**: enable *Backup* (paid tiers), or
- **From any computer** with the connection string in `server/.env`:
  ```powershell
  npm run backup --prefix server
  ```
  writes a compressed file to `server/backups/` (the 14 newest are kept). Restore with
  `npm run restore --prefix server -- <file> --yes`.

## 7. Local development

```powershell
npm install --prefix server
npm install --prefix client
npm run dev:server
npm run dev:client
```

Run the last two in separate terminals, then open http://localhost:5173 (Vite forwards `/api` and
`/uploads` to the server on port 5000). To try the production build locally:

```powershell
npm run build
npm start
```

Then open http://localhost:5000. Set `COOKIE_SECURE=false` in `server/.env` if `NODE_ENV=production`
is used on plain http.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Could not connect to MongoDB` / server selection timeout | The host's IP isn't in Atlas *Network Access* |
| `bad auth : authentication failed` | Wrong DB user/password in `MONGO_URI` (URL-encode special characters) |
| Face scan says camera blocked | Allow the camera for the site in the browser's address bar; the site must be on https |
| Face not recognised | Good, even light on the face; remove glasses/mask; re-scan in Admin → Security, or sign in with a recovery code |
| `Refusing to start` | `JWT_SECRET` or `ENCRYPTION_KEY` missing or too short |
| Admin not created | `ADMIN_PASS` too weak for production (12+ characters, not containing the username) |
| Admin login says "Wrong username or password" | Check the server log for "Admin sign-in NOT updated" (password too weak). Don't run the app locally with different `ADMIN_USER` / `ADMIN_PASS` against the same database: it would replace the live admin |
| "Requests from other websites are not allowed" | `APP_URL` doesn't exactly match the address in the browser |
