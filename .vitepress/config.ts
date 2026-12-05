import { defineConfig } from "vitepress";

const GH = "https://github.com/HatemSaadallah";

export default defineConfig({
  title: "Angela",
  description: "Reconciliation-as-you-code — SDK documentation",
  lang: "en-US",
  // Root by default (custom domain); GitHub Pages project site sets DOCS_BASE=/angela-docs/
  base: process.env.DOCS_BASE || "/",
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: true,
  head: [
    ["meta", { name: "theme-color", content: "#4f46e5" }],
    ["meta", { property: "og:title", content: "Angela SDK docs" }],
    ["meta", { property: "og:description", content: "Reconciliation-as-you-code. Capture processor and ledger events, catch every mismatch." }],
  ],
  themeConfig: {
    logo: undefined,
    siteTitle: "Angela docs",
    nav: [
      { text: "Guide", link: "/guide/getting-started", activeMatch: "/guide/" },
      {
        text: "SDKs",
        items: [
          {
            text: "JavaScript / TypeScript",
            items: [
              { text: "Node (core)", link: "/node" },
              { text: "Express", link: "/express" },
              { text: "NestJS", link: "/nestjs" },
              { text: "Medusa", link: "/medusa" },
            ],
          },
          {
            text: "Python",
            items: [
              { text: "Python (core)", link: "/python" },
              { text: "Django", link: "/django" },
              { text: "FastAPI", link: "/fastapi" },
            ],
          },
        ],
      },
      { text: "Concepts", link: "/guide/concepts" },
      { text: "↗ GitHub", link: "https://github.com/useangela" },
    ],
    sidebar: [
      {
        text: "Guide",
        collapsed: false,
        items: [
          { text: "What is Angela?", link: "/guide/getting-started" },
          { text: "Core concepts", link: "/guide/concepts" },
          { text: "The money model", link: "/guide/money-model" },
          { text: "Disputes & subscriptions", link: "/guide/disputes-and-subscriptions" },
        ],
      },
      {
        text: "JavaScript / TypeScript",
        collapsed: false,
        items: [
          { text: "Node (core)", link: "/node" },
          { text: "Express", link: "/express" },
          { text: "NestJS", link: "/nestjs" },
          { text: "Medusa", link: "/medusa" },
        ],
      },
      {
        text: "Python",
        collapsed: false,
        items: [
          { text: "Python (core)", link: "/python" },
          { text: "Django", link: "/django" },
          { text: "FastAPI", link: "/fastapi" },
        ],
      },
    ],
    socialLinks: [{ icon: "github", link: `${GH}/angela-node` }],
    search: { provider: "local" },
    editLink: {
      pattern: `${GH}/angela-docs/edit/main/:path`,
      text: "Edit this page on GitHub",
    },
    footer: {
      message: "MIT licensed. Built for teams handling real money.",
      copyright: "© 2026 Angela",
    },
    outline: { level: [2, 3], label: "On this page" },
  },
});
