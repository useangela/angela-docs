# fin-integrity-docs

Documentation site for the [**fin·integrity**](https://github.com/HatemSaadallah) SDKs — reconciliation-as-you-code. Built with [VitePress](https://vitepress.dev).

Covers the whole ecosystem: the Node and Python cores plus the Express, NestJS, Medusa, Django, and FastAPI adapters.

## Develop

```bash
npm install
npm run dev        # local dev server with hot reload
```

## Build

```bash
npm run build      # static site -> .vitepress/dist
npm run preview    # preview the production build
```

## Structure

```
.vitepress/
  config.ts          # nav, sidebar, theme config
  theme/custom.css   # fin·integrity brand tokens
index.md             # home (hero + features)
guide/               # getting-started, concepts, money-model
node.md express.md nestjs.md medusa.md
python.md django.md fastapi.md
```

## Deploy

The build output in `.vitepress/dist` is a static site — deploy it to any static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages). No server required.

MIT licensed.
