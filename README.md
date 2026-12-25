# Future Voices

The Future Voices website: a Next.js app with a parent portal. Accounts and
leads are stored encrypted in Vercel Blob.

## Setup

```bash
npm install
npm run dev
```

The public pages run without any configuration. Forms, the portal and the admin
page need these in `.env.local`:

| Variable | Used for |
| --- | --- |
| `AUTH_SECRET` | Signs sessions and encrypts every stored record. Changing it makes existing records unreadable. |
| `BLOB_READ_WRITE_TOKEN` | Access to the Vercel Blob store. |
| `ADMIN_KEY` | Opens `/admin/leads?key=...` and the JSON backup. |

## Checks

```bash
npm run lint
npm test        # needs Node 22.18 or newer
npm run build
```

## Editing

- Blog posts: add a `.md` file to `content/blog`. The file name becomes the URL.
- Booking links, contact email, next cohort and location: `src/lib/links.ts`.
- Curriculum stages and programs: `src/types/index.ts`.
