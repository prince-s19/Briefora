# Briefora

Free, installable web app (PWA) for freelancers. Turns messy client requests into a brief with Confirmed, Unclear, and Missing points, each backed by a verified quote from the original text.

## Sources of truth

- Operating manual: [AGENTS.md](./AGENTS.md)
- Product blueprint: [Docs-references/Briefora_Project_Blueprint.pdf](./Docs-references/Briefora_Project_Blueprint.pdf)
- Binding diagrams: [Docs-references/blueprint-figures/](./Docs-references/blueprint-figures/)
- Architecture & dependency decisions: [docs/decisions.md](./docs/decisions.md)
- Open user decisions: [ASK_USER.md](./ASK_USER.md)

## Setup & verification

```bash
npm install
npm run typecheck
npm run lint
npm run test
npm run build
```

## Build command & output folder (for deployment)

- Build command: `npm run build`
- Output directory: `dist`

Server environment variables are documented (with no values) in [.env.example](./.env.example).
