# RouteShare — Gemini Instructions

Please refer to and strictly adhere to [AGENTS.md](./AGENTS.md) and [ROUTESHARE_MASTER_CONTEXT.md](./ROUTESHARE_MASTER_CONTEXT.md).

Key Directives:
1. Always consult `ROUTESHARE_MASTER_CONTEXT.md` before making architectural, database, API, business-logic, or implementation decisions.
2. Whenever the user requests a change or refinement to business logic, workflows, pricing, or architecture, update `ROUTESHARE_MASTER_CONTEXT.md` accordingly.
3. Keep the architecture as a Modular Monolith + Event-Driven architecture with NestJS, GraphQL Code-First, TypeORM, and PostgreSQL (Azure Flexible Server).
4. RouteShare is a cost-sharing carpooling platform for existing private trips, NOT a ride-hailing/taxi platform.
