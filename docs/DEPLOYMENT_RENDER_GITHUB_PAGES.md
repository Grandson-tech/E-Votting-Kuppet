# Deploy Plan: Render (API) + GitHub Pages (Frontend)

This project now supports:
- Backend/API on Render (auto deploy from `main`)
- Frontend static pages from `public/` on GitHub Pages (auto deploy from `main`)

## 1) What is already prepared in code
- Frontend runtime API config in `public/config.js`.
- Frontend pages load `config.js` before page scripts:
  - `public/login.html`
  - `public/voter.html`
  - `public/admin.html`
- GitHub Pages workflow added:
  - `.github/workflows/deploy-pages.yml`
- Jekyll bypass file added:
  - `public/.nojekyll`

## 2) Human steps required on Render
Create a **Web Service** from this repo (`main` branch), then set:

- Build command: `npm install`
- Start command: `npm start`
- Auto deploy: enabled (from `main`)
- Environment variables:
  - `DATABASE_URL` = your PostgreSQL connection string
  - `JWT_SECRET` = strong random secret
  - `NODE_ENV` = `production`
  - `PORT` = `10000` (or leave default Render port behavior)
  - `CORS_ORIGIN` = your GitHub Pages origin  
    Example: `https://grandson-tech.github.io`

Important:
- `CORS_ORIGIN` is origin only (no path).
- Render will give a URL like `https://your-service-name.onrender.com`.

## 3) Database setup (once)
After Render service is up, run migrations (and seed if needed):

```bash
npm run migrate
npm run seed
```

You can run these from a connected shell against the production database, or using your existing DB admin flow.

## 4) Set frontend API URL
Update this line in `public/config.js`:

```js
const PRODUCTION_API_BASE = 'https://REPLACE-WITH-YOUR-RENDER-URL.onrender.com';
```

Replace with your real Render URL, then push to `main`.

## 5) Human steps required on GitHub
In repo settings:
- **Pages** -> **Build and deployment** -> Source: **GitHub Actions**

When you push to `main`, workflow `Deploy frontend to GitHub Pages` will publish `public/`.

Expected frontend URL:
- `https://grandson-tech.github.io/E-Votting-Kuppet/`

## 6) Quick verification checklist
1. Open Render API health endpoint:
   - `https://<render-service>.onrender.com/health`
2. Open GitHub Pages URL.
3. Request OTP from login page.
4. Verify OTP and confirm redirect by role.
5. Load elections and confirm API calls succeed (no CORS errors).

## 7) Known limitation for now
- OTP is still demo-mode (code visible in response/UI).  
  Keep this for presentation only, then replace with real SMS/email provider later.
