# Poetics Design System & UI Guide

> **Audience:** AI agents and developers building new UIs, features, and components for the Poetics platform.
> **Rule #1:** Tokens are the single source of truth. Never hardcode colors. Match existing patterns before inventing new ones.

Poetics is a **multi-tenant VR-pod operations platform** (Central Ops dashboard + station-manager mobile + public booking). The aesthetic is **dark-first, atmospheric, minimal, and operational** — calm surfaces, a single cobalt accent, hairline borders, and zero shadow clutter.

---

## 1. Core Principles

1. **Dark-first.** The app is dark by default. There is no separate light theme to design for; `:root` and `.dark` mirror each other.
2. **Semantic tokens only.** Never write `text-white`, `bg-black`, `bg-[#...]`, or raw hex in components. Use the design tokens defined in `src/index.css` and exposed through `tailwind.config.ts`.
3. **Surface hierarchy over shadows.** Depth comes from layered surfaces (`background` → `card` → `card-2`) and hairline borders, not drop shadows. Shadows are intentionally near-zero.
4. **Hairline borders.** Borders are 0.5px-feel, low-alpha white (`/0.07` default, `/0.11` for emphasis). They are applied globally — don't fight them.
5. **One accent.** Cobalt `#6EA8FE` is the only brand accent. Don't introduce purple/indigo gradients or secondary brand colors. Status colors (green/amber/red) are functional, not decorative.
6. **Calm, minimal typography.** Figtree, light weight (300) by default. Headings are *lighter*, not heavier. No serif fonts ever.
7. **Generous, consistent spacing.** Standard page padding is `p-4 md:p-6`. Full-width operational layouts — avoid centered `container` constraints in dashboard views.
8. **Atmosphere, sparingly.** Blurred gradient orbs (`<OrbBackground />`) sit behind content at low opacity to add depth. Never let them compete with content.
9. **Reject generic AI aesthetics.** No default fonts (Inter/Poppins), no purple-on-white gradients, no interchangeable hero/nav/footer templates.

---

## 2. Color Tokens

All colors are HSL CSS variables in `src/index.css`, surfaced as Tailwind classes via `tailwind.config.ts`. Use the **Tailwind class**, not the raw variable, in components.

### Surfaces
| Token | HSL | Hex | Use |
|---|---|---|---|
| `background` | `240 14% 5%` | `#09090C` | App canvas / page background |
| `background-2` | `240 12% 6%` | `#0E0E12` | Sidebar, secondary canvas |
| `card` | `240 9% 8%` | `#111116` | Default card / panel surface |
| `card-raised` (`--card-2`) | `240 8% 9%` | `#141418` | Raised/hover card, nested surface |
| `foreground` | `60 11% 93%` | `#F0F0EE` | Primary text |
| `muted` | `240 8% 11%` | — | Muted surface (e.g. empty-state icon bg) |
| `muted-foreground` | `60 11% 65%` | — | Secondary text |
| `.text-tertiary` | `foreground / 0.28` | — | Tertiary text utility (overlines, faint labels) |

### Accent & semantic
| Token | HSL | Hex | Use |
|---|---|---|---|
| `primary` / `accent` | `217 98% 71%` | `#6EA8FE` | Cobalt accent — primary buttons, active nav, links, focus ring |
| `primary-foreground` | `240 14% 5%` | — | Text on accent surfaces |
| `secondary` | `240 8% 12%` | — | Secondary buttons, subtle fills |
| `destructive` | `0 70% 55%` | — | Delete / error actions |
| `warning` | `38 92% 60%` | — | Warnings, overtime states |
| `ring` | `217 98% 71%` | — | Focus rings |

### Status (functional, for pod/device/launch states)
| Token | Meaning |
|---|---|
| `status-active` (`142 60% 50%`, green) | Active / running / online |
| `status-inactive` (`45 90% 60%`, amber) | Idle / pending |
| `status-error` (`0 70% 55%`, red) | Error / offline |
| `launch-pending` / `launch-active` / `launch-overtime` | Experience-launch countdown states |
| `live-pulse` (cobalt) | Live/realtime pulse indicator |

Status badges use a `bg-{status}/20` fill + `text-{status}` + a pulsing dot with a `status-glow-{state}` glow. See `StatusBadge.tsx`.

### Borders
- Default: `border` → `hsl(var(--border) / 0.07)` — applied globally to `*`.
- Emphasis: `border-md` → `hsl(var(--border) / 0.11)`.
- Helper classes: `.hairline`, `.hairline-md`.

### Charts
Cobalt-led palette: `--chart-1` (cobalt) through `--chart-5` (amber). Use `hsl(var(--chart-N))`.

---

## 3. Typography

- **Font:** `Figtree` (loaded from Google Fonts), fallback system sans. **Never serif.**
- **Default body weight: 300 (light).** Set on `body`.
- **Headings are light, not bold:**
  - `h1` — weight 300, `letter-spacing: -0.02em`, `line-height: 1.06`
  - `h2` — weight 300, `letter-spacing: -0.01em`, `line-height: 1.1`
  - `h3`–`h6` — weight 500, `line-height: 1.3`
- **Titles/emphasis:** weight 500. Avoid 700+ for display text; keep it airy.
- **Section overline:** `.section-label` — 9px, uppercase, `0.18em` tracking, tertiary color, with a trailing hairline rule.
- **Accent pill/tag:** `.tag-accent` — 9px uppercase pill with cobalt border + text.
- **Page headers:** Bold-ish `h1` title + a `text-muted-foreground` descriptive subtitle. No icons in page headers.

---

## 4. Shape, Spacing & Motion

### Radius
- `--radius` = `0.875rem` (14px) → Tailwind `rounded-lg`
- `--radius-sm` = `0.5rem` (8px) → Tailwind `rounded-md`
- `rounded-xl` = 18px, `rounded-sm` = 6px
- Pills/badges use `rounded-full`.

### Spacing
- Standard page/section padding: **`p-4 md:p-6`**.
- Base spacing unit: `0.25rem`.
- Prefer full-width operational layouts; reserve centered `container` for marketing/landing.

### Shadows
- Minimal by design. `--shadow-xs`/`-2xs` are `none`. Use surface + border for depth. Only reach for `shadow-md`+ on true overlays (rare).

### Motion
- Tailwind animations available: `fade-in` (subtle entrance), `accordion-down/up`, `vr-pulse`, `scan`/`scan-slow`, `cube-pulse`, `float-a/b/c` (atmosphere).
- `.live-pulse` (2s opacity pulse) for realtime/live indicators.
- Use `framer-motion` for page/list transitions (see `AnimatedLayout.tsx`); keep transitions short and easing-soft.
- Realtime UI should feel instant — cache patching is debounced ~150ms.

---

## 5. Atmosphere (Orbs)

Blurred radial gradient orbs add depth behind content. Drop `<OrbBackground />` once at a layout root; it renders four fixed, `pointer-events-none`, low-opacity (`0.10–0.18`) blurred circles (blue / violet / teal / rose) at canvas edges. Hidden in print. Content sits at higher `z-index`. Do not place orbs over dense data tables where they reduce legibility.

---

## 6. Component Conventions

- **Build on shadcn/ui** (`src/components/ui`). Customize via `cva` variants, not ad-hoc classes. Style is `default`, base color `slate`, CSS variables on.
- **Buttons:** Use shadcn `<Button>` with `variant`/`size`. Primary = cobalt. Use `ghost` for nav/toolbar, `destructive` for deletes.
- **Empty states:** Always use the shared `<EmptyState>` component (icon in a `rounded-2xl bg-muted` tile, title `text-lg`, muted description, optional action button). Don't roll your own.
- **Skeletons:** Use skeleton loaders (e.g. `DashboardSkeleton`) for loading states, not spinners-only.
- **Status badges:** Use `<StatusBadge>` for pod/device states — never re-create the dot+pill pattern.
- **Icons:** `lucide-react` only. Default sizes `w-4 h-4` (inline/nav) or `w-8 h-8` (empty-state). Icons inherit `currentColor`.
- **Modals/Sheets:** Long content uses `max-h-[90vh] overflow-y-auto` with internal scrolling.
- **Touch targets:** Use `.touch-target` (min 48×48) on interactive mobile controls.

---

## 7. Layout Patterns

- **Navigation:** Collapsible left sidebar (`DashboardSidebar`) — icon rail when collapsed (with tooltips), labeled list when expanded. Active item = `bg-primary text-primary-foreground`; inactive = `text-muted-foreground hover:bg-secondary/50`.
- **Central Operator views:** 3-column `h-screen overflow-hidden` with independently scrolling sidebars.
- **Full-width:** Header and dashboard span full width to maximize operational space.
- **Tables:** Sticky first column (e.g. Name); horizontal scroll for the rest on narrow screens.
- **Mobile:** Fixed bottom nav (`MobileBottomNav`) for primary views; layouts collapse to `flex-col` around 430px. Respect PWA safe-area insets via an explicit header offset (not global root padding).
- **Settings:** Left vertical tab nav + content pane; role-gated tabs (super_admin sees more).

---

## 8. Role & Access Awareness (UI implications)

Three roles drive what UI renders — design with these in mind:
- **`super_admin`** — full access incl. Reports, Team management.
- **`admin`** (Central Ops) — most operational tools; Settings limited to Account + Notifications + non-compliance.
- **`station_manager`** — mobile check-ins and setup acknowledgement/completion; pod/schedule views remain read-only. Sees only Timeslots, Floor Map, Guests.

Gate features by role (`allowedRole`, `operatorMode`) rather than hiding via CSS. No mode-switching UI.

---

## 9. Conventions & Constraints

- **Currency:** Euro (`EUR` / `€`) everywhere.
- **Multi-tenant:** Everything scopes by `organization_id`; never surface another tenant's data.
- **Input validation:** Trim + slice with `maxLength` on all text inputs (security + layout safety).
- **Backend naming:** When talking to users, say *backend / database* generically rather than naming the underlying provider.
- **Branding:** Logo as inline SVG using `currentColor` (login `h-5`); white SVG on public booking; PNG for posters/email.
- **Accessibility:** Maintain contrast on dark surfaces (`muted-foreground` is bumped to 65% for readability). Decorative elements get `aria-hidden`.

---

## 10. Quick Checklist for New UI

- [ ] Uses semantic tokens — zero hardcoded colors/hex.
- [ ] Dark-first; readable on `#09090C`.
- [ ] Figtree, light weight; headings airy (not bold-heavy); no serif.
- [ ] `p-4 md:p-6` padding; hairline borders; minimal/no shadows.
- [ ] Cobalt is the only accent; status colors used only functionally.
- [ ] Reuses shadcn + shared components (`EmptyState`, `StatusBadge`, skeletons).
- [ ] `lucide-react` icons; `rounded-lg`/`rounded-md` radii.
- [ ] Role- and tenant-aware; inputs validated with `maxLength`.
- [ ] Mobile + PWA safe-area handled; touch targets ≥48px.
- [ ] Loading = skeletons; transitions soft and short; realtime feels instant.
