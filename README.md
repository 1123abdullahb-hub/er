# WhatsApp Communities Module

Reference implementation and software engineering package for Feature 18 / UC-18A-18D.

## Run

```bash
npm install
npm run build
npm test
npm start
npm run demo
```

Open `http://localhost:3000` for the local web demo.

## Package contents

- [`src/types.ts`](src/types.ts): domain and interface contracts.
- [`src/managers.ts`](src/managers.ts): community, linking, cooldown, deactivation, and event behavior.
- [`src/adapters.ts`](src/adapters.ts): Graph API, libsignal, VoIP, push, contacts, and RBAC adapters.
- [`src/repository.ts`](src/repository.ts): in-memory repository implementation.
- [`src/index.ts`](src/index.ts): composition root, API controller, view model, and web server.
- [`docs/WHATSAPP_COMMUNITIES_SPECIFICATION.md`](docs/WHATSAPP_COMMUNITIES_SPECIFICATION.md): consolidated requirements and engineering specification.
- [`sql/schema.sql`](sql/schema.sql): PostgreSQL DDL.
- [`diagrams/`](diagrams): Mermaid source diagrams.