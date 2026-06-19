---
name: poetics-dashboard-ui-system
description: "Poetics dashboard UI system workflow. Use when building or reviewing dashboard components, shadcn/ui, Radix primitives, Tailwind classes, dark operational layouts, status badges, empty states, mobile station UI, settings, tables, reports, booking UI, or visual polish."
---

# Poetics Dashboard UI System

## Purpose

Build dashboard UI that matches Poetics' dark-first operational design system. This skill wraps published `shadcn`, React composition, and design guidance with repo-specific visual rules.

## Required Reading

- `docs/poetics-design-system.md`
- Affected components under `apps/dashboard/src/components`
- Shared UI primitives under `apps/dashboard/src/components/ui`
- `apps/dashboard/src/index.css`
- `apps/dashboard/tailwind.config.ts`
- Existing nearby components before creating new patterns

## Design Invariants

- Dark-first operational interface. Do not introduce light-theme assumptions.
- Use semantic tokens and Tailwind theme classes. Avoid raw hex, arbitrary brand colors, `text-white`, and `bg-black` in components.
- Cobalt is the single brand accent; status colors are functional only.
- Use surface hierarchy, hairline borders, and spacing instead of heavy shadows.
- Reuse shadcn/ui and local shared components before inventing new primitives.
- Use `EmptyState`, `StatusBadge`, skeleton loaders, and existing navigation patterns where applicable.
- Role and access differences must be actual render logic, not CSS hiding.
- Dashboard views should be dense, scannable, and ergonomic for repeated operator use.
- Mobile station-manager UI needs touch targets and safe-area-aware layouts.

## Procedure

1. Read the design system and inspect the closest existing component.
2. Identify the user workflow: operator control, station mobile, settings/admin, reports, public booking, or platform-owner admin.
3. Choose existing primitives: shadcn component, local shared component, hook, and icon pattern.
4. Keep component APIs explicit. Avoid boolean-prop sprawl; use small variants when states are meaningful.
5. Use lucide icons already present in the project for actions and status hints.
6. Check responsive behavior for dense tables, sidebars, sheets, dialogs, and mobile station views.
7. Verify loading, empty, disabled, error, permission-denied, and realtime-disconnected states.
8. Before finalizing, scan touched JSX/CSS for raw colors, hardcoded typography, off-system spacing, and accidental marketing-page layout patterns.

## Avoid

- Generic SaaS landing-page composition in operational views.
- Nested cards and decorative card-heavy layouts.
- New color palettes, gradients, or non-functional accent colors.
- Spinner-only loading when a skeleton would communicate layout better.
- Large hero typography inside compact dashboard panels.
- Text that can overflow buttons, tabs, badges, or cards.

## Verification

Run affected dashboard checks and perform a browser smoke check for meaningful UI changes. Use Playwright/browser tooling when layout, responsive behavior, dialogs, or realtime status display changes.