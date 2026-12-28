# FNF Holdings website

The public landing page plus an admin panel at `/admin/` that controls everything
on it, with no code changes or server access needed.

## What the admin panel controls

- **Every section of the page:** text, headings, buttons and links, images, the company directory,
  projects, Legacy Country Club, FAQ, contact details and footer. Sections can be shown,
  hidden and reordered.
- **Brand colours, page title, search description, share image, favicon.**
- **Maintenance mode:** visitors see a holding page; admins can still preview the site.
- **Draft → preview → publish:** edits are saved as a draft and only go live on Publish.
- **Version history:** every publish is kept and can be previewed or restored.
- **Media library:** upload, reuse and delete images. Images in use are protected from deletion.
- **Enquiries:** the contact form stores submissions here (read/archive/delete, CSV export),
  with spam protection (hidden honeypot field, per-IP rate limit).
- **Email notifications:** type any address(es) in the admin panel and each enquiry is emailed there.
  Leave it empty and no email is sent. The sending mailbox (Gmail, Outlook, Zoho or any SMTP) is also set there.
- **Users:** administrators and editors, password resets, disabling accounts.
- **Activity log, content backup/restore as JSON.**

## How it's built

Plain Node.js (22.13+): the built-in `http` server and the built-in SQLite (`node:sqlite`). The only
npm package is `nodemailer`, for enquiry emails. It ships inside each release, so the server never runs `npm install`.

| Path | What it is |
| --- | --- |
| `shared/schema.js` | The content schema. Defines every editable field. The admin forms and the server validation are generated from it. To make something new editable, add a field here and use it in `server/render.js`. |
| `server/render.js` | Renders the public page from the published content (server-side, so it works without JavaScript and is indexable). |
| `server/admin-api.js` | Admin JSON API (sessions, content, revisions, media, enquiries, users, audit). |
| `admin/` | The admin panel (vanilla JS, no build step). |
| `public/` | The page's CSS and browser script. |
| `seed/` | Content and images migrated from the original static page, loaded on first start. |
| `deploy/` | systemd unit, Caddy config and the one-time server setup guide. |

Data (`site.db` and uploaded images) lives in `DATA_DIR`, default `./data`.

## Running locally

```sh
npm install                        # once
npm run create-admin -- yourname   # once; asks for a password
npm run dev                        # http://127.0.0.1:3000 and /admin/
npm test                           # end-to-end tests against a temporary data folder
```

## Deploying

A push to `main` runs the tests, uploads a release, restarts the service and rolls back if
the health check fails. See [deploy/SETUP.md](deploy/SETUP.md) for the one-time server setup
it depends on.

## Security notes

- Passwords are hashed with scrypt. Sessions use HttpOnly, SameSite=Strict cookies (Secure in production).
- Sign-in locks for 15 minutes after 5 failed attempts per username and IP.
- State-changing admin requests need a custom header, which blocks cross-site requests.
- All content is validated against the schema and HTML-escaped on render. Links are limited to safe schemes.
- Uploads are checked by their file signature (PNG/JPEG/WebP/GIF/AVIF/ICO; no SVG).
- Pages are served with a Content-Security-Policy that allows only same-origin scripts.
