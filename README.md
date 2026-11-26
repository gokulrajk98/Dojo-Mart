# Dojo Mart v2 – full-stack Playwright practice app

## Run locally
```
cd backend
npm install
npm start          # http://localhost:3000  (serves API + frontend)
```

## Accounts
| Role | Email | Password |
|---|---|---|
| Customer | user@test.com | Test@123 |
| Admin | admin@test.com | Admin@123 |
| Locked | locked@test.com | Test@123 (login returns 423) |

Coupon: `SAVE10` (10% off). Free shipping when the discounted subtotal is $100+.

## API (all JSON)
| Method | Path | Notes |
|---|---|---|
| GET | /api/health | |
| POST | /api/auth/register, /api/auth/login | 201/422/409, 401/423 |
| GET | /api/products?q&category&sort&inStock&page&limit | paginated |
| GET | /api/products/:id | 404 if missing |
| POST/DELETE | /api/admin/products(/:id) | admin only (401/403) |
| GET/POST | /api/cart | auth required |
| PUT/DELETE | /api/cart/:productId | qty 1–10 |
| POST | /api/cart/coupon | `{code}` |
| POST/GET | /api/orders | 422 validation, 409 out of stock |
| POST | /api/orders/:id/cancel | only while "Placed" |
| PATCH | /api/admin/orders/:id | admin only |
| POST | /api/test/reset | restores seed data (use in beforeEach / globalSetup) |
| GET/POST | /api/test/chaos | `{delayMs, failRate, sessionTtl}` fault injection |

## Deploy
**Backend → Render (free)**
1. Push this folder to a GitHub repo.
2. Render → New → Web Service → pick the repo.
3. Root Directory `backend`, Build `npm install`, Start `npm start`.
4. Environment: `JWT_SECRET` = any long random string.
5. Deploy, then open `https://<name>.onrender.com/api/health`.

**Frontend → Netlify (free)**
1. Edit `frontend/config.js`: set `API_BASE` to your Render URL (no trailing slash).
2. Netlify → Add new site → Deploy manually → drag the `frontend` folder (or connect the repo, publish directory `frontend`).

Alternative frontends: Vercel (publish dir `frontend`) or GitHub Pages.
Note: Render free instances sleep after inactivity, so the first request can take ~30–60 s. Data is in memory and resets on restart.
