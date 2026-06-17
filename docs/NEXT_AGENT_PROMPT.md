# Next Agent Prompt

You are continuing work inside `poetics-platform`.

Read `docs/AGENT_HANDOFF.md` first and use it as the source of truth for current state, constraints, and next steps.

## Objective

Continue the parity-and-normalization work so that:

- `apps/dashboard` keeps the **same functionality, logic, and design** as the current `poetics-pods` dashboard
- `apps/headset-android` keeps the **same functionality/logic** as the current `poetics-vr-player` app
- Lovable-specific runtime/tooling coupling stays removed
- Supabase remains the backend contract

## Immediate Priorities

1. Normalize the copied dashboard so it passes the relevant monorepo validation checks without changing behavior or UI meaningfully.
2. Validate the copied headset app with the real Android toolchain if Java/Gradle are available, and fix only true parity-breaking issues.
3. Run production-backed smoke checks for the dashboard flows that now depend on the already-deployed Supabase schema/functions.

## Do Not Do

- Do not reintroduce Lovable auth or Lovable tooling
- Do not redesign the app architecture just to satisfy lint rules
- Do not push more production infrastructure changes unless explicitly needed and clearly justified
- Do not replace source-parity behavior with simplified placeholders

## Expected Workflow

1. Read `docs/AGENT_HANDOFF.md`.
2. Start with dashboard lint/type/build/test issues.
3. Keep changes minimal and parity-preserving.
4. Validate after each focused slice.
5. Only then move to headset runtime validation.

## Minimum Validation To Run

```bash
pnpm install
pnpm --filter @poetics/dashboard build
pnpm --filter @poetics/dashboard test
pnpm --filter @poetics/dashboard lint
pnpm --filter @poetics/dashboard typecheck
pnpm --filter @poetics/contracts test
```

If Java is available:

```bash
cd apps/headset-android
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```

## Success Condition

The dashboard remains visually and behaviorally equivalent to the current source app, with Lovable removed, and the headset app is validated as far as the local environment allows.
