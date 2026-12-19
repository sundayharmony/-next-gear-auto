# Styles

`globals.css` imports these files in order. Each one has one job.

| File | What it holds |
| --- | --- |
| `tokens.css` | Every colour, glass material, radius, shadow and easing as `--ng-*` variables, plus the dark staff theme (`html.admin-dark`) that swaps them. Change a value here and it changes everywhere. |
| `glass.css` | The materials as Tailwind utilities: `surface`, `glass`, `glass-thick`, `surface-inset`, `glass-tint`, `surface-interactive`. |
| `base.css` | Body type (SF Pro on Apple devices, Inter elsewhere), the fixed ambient backdrop behind every page, focus and selection, reduced motion. |
| `interactions.css` | Touch targets, iOS zoom fix, hidden scrollbars, animation helpers, admin tables. |
| `site-chrome.css` | The floating glass nav bar, mobile menu, footer sheet and the staff panel's mobile header. |
| `page-hero.css` | Public heroes (violet tinted glass) and the plain large-title header used in staff panels. |
| `staff-shell.css` | Admin / Manager / Owner shell: one scroll owner on phones, overlays. |
| `admin-dark.css` | Remaps the older Tailwind grey and violet classes for the dark staff theme. New code should not need it. |

Tailwind names for the tokens (defined in `globals.css`): `text-ink`, `text-ink-muted`, `text-ink-dim`,
`bg-violet`, `text-violet-ink`, `bg-violet-wash`, `border-hairline`, `border-hairline-strong`,
`bg-fill-subtle`, `bg-fill`, `bg-fill-strong`, `rounded-control`, `rounded-card`, `rounded-sheet`.

Build pages from `src/components/ui` (`GlassPanel`, `Section`, `SectionHeading`, `StatTile`, `IconWell`,
`Card`, `Button`, `Badge`, `Input`, `Select`, `Modal`, `Sheet`) and `src/components/public/vehicle-card.tsx`.
Avoid raw `gray-*` classes and `bg-white` cards: they don't follow the dark theme.

The same system, with live previews, is the Claude Design file "Next Gear Auto".
