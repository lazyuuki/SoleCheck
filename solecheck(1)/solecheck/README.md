# SoleCheck

An AI sneaker scanner: photo → identification, Flip Score, Wear Score, and
real marketplace comparisons.

## How it's structured

- `src/App.jsx` — the app (camera capture, gauges, pricing, everything you saw in the preview)
- `api/analyze.js` — serverless function that calls Claude (vision + web search) to identify the shoe and find listings
- `api/shops.js` — serverless function that calls Claude (web search) to find nearby shops
- Your Anthropic API key lives only in these two server files — it's never sent to the browser

The browser build alone can't call `api.anthropic.com` directly (no CORS
allowance, and you'd be exposing your key to anyone who opens dev tools) — so
the two `/api` functions act as a thin, secure proxy.

## 1. Get an API key

Create one at **console.anthropic.com** → API Keys. You'll need a small
amount of credit loaded for it to work (pay-as-you-go).

## 2. Run it locally (optional, to test first)

This project deploys as a **Vercel** project because Vercel auto-detects the
`/api` folder as serverless functions with zero config — that's the easiest
path for a React + backend app like this.

```bash
npm install -g vercel
cd solecheck
npm install
vercel dev
```

When prompted, it'll ask you to log in / link a project — just follow the
prompts. Then set your key for local dev:

```bash
echo "ANTHROPIC_API_KEY=sk-ant-your-key-here" > .env
```

`vercel dev` will pick that up automatically. Open the URL it prints
(usually `http://localhost:3000`).

> Camera and location access require **HTTPS or localhost** — `vercel dev`
> serves over localhost, so that's fine. A plain `vite dev` server does NOT
> run the `/api` functions, so use `vercel dev` instead once you're testing
> the scan flow.

## 3. Deploy it for real

**Easiest path — no command line needed:**

1. Push this folder to a new GitHub repo (drag-and-drop upload works fine on github.com if you don't use git regularly)
2. Go to **vercel.com** → New Project → import that repo
3. Vercel will auto-detect it as a Vite project — leave the defaults
4. Before deploying, add an Environment Variable:
   - Name: `ANTHROPIC_API_KEY`
   - Value: your key from step 1
5. Click Deploy

In a minute or two you'll get a live URL like `solecheck.vercel.app`. Every
push to the repo after that auto-redeploys.

**Command line path:**

```bash
cd solecheck
vercel        # first deploy, follow prompts
vercel --prod # promote to your production URL
```

Add the env var either when prompted, or afterward in the Vercel dashboard
under Project → Settings → Environment Variables (then redeploy).

## 4. Custom domain (optional)

Vercel → your project → Settings → Domains → add the domain you own and
follow the DNS instructions it gives you.

## Notes / things to know before real users touch it

- **Costs money per scan** — each scan makes a Claude API call with web
  search, which costs a small amount. There's no billing limit built in
  beyond the free-tier scan counter in the UI (which resets on page
  reload since there's no login system yet).
- **No real accounts or payments** — the "5 free scans" counter and "Pro"
  toggle are both in-memory only (reset on refresh), and the Subscribe
  button doesn't charge anyone. Wiring up real accounts + Stripe billing
  is a separate step.
- **Marketplace prices are AI-found, not live feeds** — StockX/GOAT/eBay
  don't offer public pricing APIs, so results come from web search and can
  be stale or approximate.
