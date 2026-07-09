---

version: alpha
name: LMS Salmon-Tree
description: |
A high-energy, technical aesthetic designed for power users and engineers. Blending a "hacker" ethos with professional reliability, the system operates on a high-contrast dark emerald mode foundation optimized for long-session readability. The chrome evokes speed, precision, and deep-tech insight, anchored by deep surface layers (#0e1510) and energized by punchy neon green primary actions (#43e096). Tonal layering defines the elevation model, rendering UI elements in progressively lighter shades of emerald-gray without visual clutter. The typography is strictly engineered: IBM Plex Sans Variable carries the hierarchy in tight paragraphs, and a single saturated neon green CTA pill carries every primary action. Code samples and data-dense tables live inside deeply recessed or elevated cards with low-contrast borders; the contrast between the sharp technical layouts and generous 1.5rem radii is the brand's signature voice.

colors:
  surface: '#0e1510'
  surface-dim: '#0e1510'
  surface-bright: '#333b35'
  surface-container-lowest: '#09100b'
  surface-container-low: '#161d18'
  surface-container: '#1a211c'
  surface-container-high: '#242c26'
  surface-container-highest: '#2f3731'
  on-surface: '#dde5dc'
  on-surface-variant: '#bbcabe'
  inverse-surface: '#dde5dc'
  inverse-on-surface: '#2b322d'
  outline: '#859489'
  outline-variant: '#3c4a40'
  surface-tint: '#43e096'
  primary: '#43e096'
  on-primary: '#003920'
  primary-container: '#0ac37c'
  on-primary-container: '#00492b'
  inverse-primary: '#006d43'
  secondary: '#9cd3af'
  on-secondary: '#003920'
  secondary-container: '#1e5237'
  on-secondary-container: '#8ec5a2'
  tertiary: '#ffb5a0'
  on-tertiary: '#601400'
  tertiary-container: '#ff8a69'
  on-tertiary-container: '#752309'
  error: '#ffb4ab'
  on-error: '#690005'
  error-container: '#93000a'
  on-error-container: '#ffdad6'
  primary-fixed: '#66fdb0'
  primary-fixed-dim: '#43e096'
  on-primary-fixed: '#002111'
  on-primary-fixed-variant: '#005231'
  secondary-fixed: '#b7efca'
  secondary-fixed-dim: '#9cd3af'
  on-secondary-fixed: '#002111'
  on-secondary-fixed-variant: '#1b5035'
  tertiary-fixed: '#ffdbd1'
  tertiary-fixed-dim: '#ffb5a0'
  on-tertiary-fixed: '#3b0900'
  on-tertiary-fixed-variant: '#7f2a11'
  background: '#0e1510'
  on-background: '#dde5dc'
  surface-variant: '#2f3731'

typography:
  display-xl:
    fontFamily: IBM Plex Sans Variable
    fontSize: 36px
    fontWeight: '700'
    lineHeight: '1.5'
    letterSpacing: '0'
  display-lg:
    fontFamily: IBM Plex Sans Variable
    fontSize: 24px
    fontWeight: '800'
    lineHeight: '1.33'
    letterSpacing: -0.6px
  heading-lg:
    fontFamily: IBM Plex Sans Variable
    fontSize: 21px
    fontWeight: '700'
    lineHeight: '1.4'
    letterSpacing: -0.5px
  heading-md:
    fontFamily: IBM Plex Sans Variable
    fontSize: 20px
    fontWeight: '700'
    lineHeight: '1.4'
    letterSpacing: '0'
  heading-sm:
    fontFamily: IBM Plex Sans Variable
    fontSize: 18px
    fontWeight: '700'
    lineHeight: '1.5'
    letterSpacing: '0'
    textTransform: uppercase
  heading-sm-mixed:
    fontFamily: IBM Plex Sans Variable
    fontSize: 18px
    fontWeight: '600'
    lineHeight: '1.56'
    letterSpacing: '0'
  body-md:
    fontFamily: IBM Plex Sans Variable
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.5'
    letterSpacing: '0'
  body-strong:
    fontFamily: IBM Plex Sans Variable
    fontSize: 16px
    fontWeight: '600'
    lineHeight: '1.5'
    letterSpacing: '0'
  body-sm:
    fontFamily: IBM Plex Sans Variable
    fontSize: 15px
    fontWeight: '400'
    lineHeight: '1.71'
    letterSpacing: '0'
  body-sm-strong:
    fontFamily: IBM Plex Sans Variable
    fontSize: 15px
    fontWeight: '600'
    lineHeight: '1.71'
    letterSpacing: '0'
  body-xs:
    fontFamily: IBM Plex Sans Variable
    fontSize: 14px
    fontWeight: '500'
    lineHeight: '1.43'
    letterSpacing: '0'
  caption-md:
    fontFamily: IBM Plex Sans Variable
    fontSize: 14px
    fontWeight: '700'
    lineHeight: '1.71'
    letterSpacing: '0'
  caption-sm:
    fontFamily: IBM Plex Sans Variable
    fontSize: 13px
    fontWeight: '500'
    lineHeight: '1.5'
    letterSpacing: '0'
  caption-xs:
    fontFamily: IBM Plex Sans Variable
    fontSize: 12px
    fontWeight: '600'
    lineHeight: '1.33'
    letterSpacing: '0'
    textTransform: uppercase
  utility-xs:
    fontFamily: IBM Plex Sans Variable
    fontSize: 12px
    fontWeight: '700'
    lineHeight: '1.33'
    letterSpacing: '0'
    textTransform: uppercase
  link-md:
    fontFamily: IBM Plex Sans Variable
    fontSize: 16px
    fontWeight: '400'
    lineHeight: '1.5'
    letterSpacing: '0'
  button-md:
    fontFamily: IBM Plex Sans Variable
    fontSize: 14px
    fontWeight: '700'
    lineHeight: '1.5'
    letterSpacing: '0'
  button-sm:
    fontFamily: IBM Plex Sans Variable
    fontSize: 13px
    fontWeight: '500'
    lineHeight: '1'
    letterSpacing: '0'
  code-sm:
    fontFamily: ui-monospace
    fontSize: 14px
    fontWeight: '400'
    lineHeight: '1.43'
    letterSpacing: '0'
  code-xs:
    fontFamily: ui-monospace
    fontSize: 14px
    fontWeight: '500'
    lineHeight: '1.43'
    letterSpacing: '0'

rounded:
  none: 0px
  sm: 0.25rem
  DEFAULT: 0.5rem
  md: 0.75rem
  lg: 1rem
  xl: 1.5rem
  full: 9999px

spacing:
  xxs: 2px
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  xxl: 32px
  section: 80px

## components:
button-primary:
  backgroundColor: "{colors.primary}"
  textColor: "{colors.on-primary}"
  typography: "{typography.button-md}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 16px
  height: 40px
button-primary-pressed:
  backgroundColor: "{colors.primary-fixed-dim}"
  textColor: "{colors.on-primary}"
  typography: "{typography.button-md}"
  rounded: "{rounded.DEFAULT}"
button-secondary:
  backgroundColor: "transparent"
  textColor: "{colors.secondary}"
  border: "1px solid {colors.secondary}"
  typography: "{typography.button-md}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 16px
  height: 40px
button-tertiary:
  backgroundColor: "transparent"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.button-md}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 12px
button-disabled:
  backgroundColor: "{colors.surface-container-highest}"
  textColor: "{colors.outline}"
  rounded: "{rounded.DEFAULT}"
text-input:
  backgroundColor: "{colors.surface-container-lowest}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline-variant}"
  typography: "{typography.body-md}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 12px
  height: 40px
text-input-focused:
  backgroundColor: "{colors.surface-container-lowest}"
  textColor: "{colors.on-surface}"
  border: "2px solid {colors.primary}"
  rounded: "{rounded.DEFAULT}"
search-input:
  backgroundColor: "{colors.surface-container-lowest}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline-variant}"
  typography: "{typography.body-md}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 12px
  height: 40px
product-card:
  backgroundColor: "{colors.surface-container}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline}"
  typography: "{typography.body-md}"
  rounded: "{rounded.xl}"
  padding: 24px
doc-card:
  backgroundColor: "{colors.surface-container-low}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline-variant}"
  typography: "{typography.body-md}"
  rounded: "{rounded.xl}"
  padding: 24px
feature-tile:
  backgroundColor: "{colors.surface-container}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline}"
  typography: "{typography.heading-sm-mixed}"
  rounded: "{rounded.lg}"
  padding: 20px
pricing-tier-card:
  backgroundColor: "{colors.surface-container}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline}"
  typography: "{typography.body-md}"
  rounded: "{rounded.xl}"
  padding: 32px
mascot-feature-card:
  backgroundColor: "{colors.surface-container}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline}"
  typography: "{typography.body-md}"
  rounded: "{rounded.xl}"
  padding: 24px
product-tab:
  backgroundColor: "transparent"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.body-strong}"
  rounded: "{rounded.DEFAULT}"
  padding: 8px 12px
product-tab-active:
  backgroundColor: "{colors.surface-container-high}"
  textColor: "{colors.on-surface}"
  typography: "{typography.body-strong}"
  rounded: "{rounded.DEFAULT}"
pill-tab:
  backgroundColor: "transparent"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.button-sm}"
  rounded: "{rounded.full}"
  padding: 6px 14px
pill-tab-active:
  backgroundColor: "{colors.surface-container-highest}"
  textColor: "{colors.on-surface}"
  typography: "{typography.button-sm}"
  rounded: "{rounded.full}"
badge-uppercase:
  backgroundColor: "transparent"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.utility-xs}"
  rounded: "{rounded.none}"
badge-promo:
  backgroundColor: "{colors.primary-container}"
  textColor: "{colors.on-primary-container}"
  typography: "{typography.caption-xs}"
  rounded: "{rounded.full}"
  padding: 2px 8px
banner-tip-info:
  backgroundColor: "{colors.secondary-container}"
  textColor: "{colors.on-secondary-container}"
  typography: "{typography.body-md}"
  rounded: "{rounded.lg}"
  padding: 16px 20px
banner-tip-success:
  backgroundColor: "{colors.primary-container}"
  textColor: "{colors.on-primary-container}"
  typography: "{typography.body-md}"
  rounded: "{rounded.lg}"
  padding: 16px 20px
banner-tip-warning:
  backgroundColor: "{colors.error-container}"
  textColor: "{colors.on-error-container}"
  typography: "{typography.body-md}"
  rounded: "{rounded.lg}"
  padding: 16px 20px
banner-tip-note:
  backgroundColor: "{colors.tertiary-container}"
  textColor: "{colors.on-tertiary-container}"
  typography: "{typography.body-md}"
  rounded: "{rounded.lg}"
  padding: 16px 20px
code-block:
  backgroundColor: "{colors.surface-container-lowest}"
  textColor: "{colors.on-surface}"
  border: "1px solid {colors.outline-variant}"
  typography: "{typography.code-sm}"
  rounded: "{rounded.lg}"
  padding: 16px 20px
inline-code:
  backgroundColor: "{colors.surface-container-high}"
  textColor: "{colors.on-surface}"
  typography: "{typography.code-xs}"
  rounded: "{rounded.sm}"
  padding: 2px 6px
primary-nav:
  backgroundColor: "{colors.background}"
  textColor: "{colors.on-surface}"
  typography: "{typography.body-strong}"
  rounded: "{rounded.none}"
  height: 64px
  borderBottom: "1px solid {colors.outline-variant}"
sub-nav-strip:
  backgroundColor: "{colors.surface-container-lowest}"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.body-xs}"
  rounded: "{rounded.none}"
  height: 40px
  borderBottom: "1px solid {colors.outline-variant}"
doc-sidebar:
  backgroundColor: "{colors.surface-dim}"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.body-xs}"
  rounded: "{rounded.none}"
  width: 240px
footer-section:
  backgroundColor: "{colors.surface-dim}"
  textColor: "{colors.on-surface-variant}"
  typography: "{typography.body-xs}"
  rounded: "{rounded.none}"
  padding: 32px 24px
link-inline:
  textColor: "{colors.primary}"
  typography: "{typography.link-md}"
---

## Overview

LMS Salmon-Tree's marketing and documentation system is built for power users and engineers. The system actively rejects the bright, soft, pastel-heavy aesthetics of modern SaaS, opting instead for a deeply technical, dark emerald "hacker" canvas (`{colors.background}` — `#0e1510`). The page is a continuous sheet of dark space, dotted with high-contrast neon green actions (`{colors.primary}`) and rigorously ordered data components.

The system uses a distinctive **two-mode body layout**: marketing pages (home, workflows, pricing) rely on large `rounded.xl` cards stacked on the background, providing approachability to complex technical data. Documentation pages tighten the geometry, introducing a 240px sticky left sidebar (`{component.doc-sidebar}`) and floating code islands. Code samples are strictly formatted dark blocks on `{colors.surface-container-lowest}` inside doc cards, emphasizing focus and readability.

Sections stack at a generous `{spacing.section}` (80px) rhythm. Rather than relying on drop shadows, depth is communicated through **Tonal Layering** — UI elements use progressively lighter shades of emerald-gray to indicate elevation. The stark contrast between the precision-engineered typography (IBM Plex Sans) and the punchy neon indicators creates the brand's signature voice.

**Key Characteristics:**

- Deep emerald-black canvas (`{colors.background}` — #0e1510) end-to-end with tonal elevation shifts between interactive surfaces.
- Single neon green CTA pill (`{colors.primary}` — #43e096) with dark forest text (`{colors.on-primary}`) — the brand's core saturated color.
- IBM Plex Sans Variable across every text role with weights 400/500/600/700/800 — enforcing a sharp, technical aesthetic.
- 0.5rem to 1.5rem radius card vocabulary: `{rounded.DEFAULT}` (0.5rem) for inputs and buttons, `{rounded.xl}` (1.5rem) for major layout containers.
- Tonal callout banners (`primary-container`, `error-container`, etc.) break up doc article body for tips, warnings, and notes, keeping strictly within the dark mode palette.
- Documentation pages add a sticky 240px `{component.doc-sidebar}` with minimal border separation and a technical utility search field at the top.

## Colors

> **Source pages:** `/` (home), `/pricing` (pricing detail), `/docs/product-analytics` (docs article), `/workflows` (product feature page). The dark mode palette is identical across all four pages.

### Brand & Accent

- **Primary (Neon Green)** (`{colors.primary}` — `#43e096`): the universal primary CTA. Sticky "Get started" pill in the nav, hero CTAs, pricing-tier subscribe buttons. The system's loudest chromatic moment.
- **Primary Pressed** (`{colors.primary-fixed-dim}` — `#43e096` mapped to fixed dimension): pressed state for the primary pill.
- **Secondary (Forest Green)** (`{colors.secondary}` — `#9cd3af`): Muted green used for secondary outlines and balanced UI elements.
- **Tertiary (Warm Coral)** (`{colors.tertiary}` — `#ffb5a0`): A warm accent used to break the monochromatic green feel, typically deployed for warnings or critical badges.

### Surface & Elevation (Tonal Layering)

- **Background** (`{colors.background}` — `#0e1510`): the deep emerald baseline of the application.
- **Surface Container Lowest** (`{colors.surface-container-lowest}` — `#09100b`): Recessed inputs, deep wells, code blocks, and the sub-nav strip background.
- **Surface Container** (`{colors.surface-container}` — `#1a211c`): The dominant card surface, feature tiles, and pricing cards.
- **Surface Container High** (`{colors.surface-container-high}` — `#242c26`): Elevated modals, active product tabs, and inline code chips.
- **Outline** (`{colors.outline}` — `#859489`): Low-contrast borders to define shapes without visual noise.

### Text

- **On-Surface** (`{colors.on-surface}` — `#dde5dc`): Primary body text, headlines, button text on dark containers. High contrast for readability.
- **On-Surface Variant** (`{colors.on-surface-variant}` — `#bbcabe`): Metadata, footer link text, in-list secondary annotations, disabled text.
- **On-Primary** (`{colors.on-primary}` — `#003920`): Deep dark green text applied directly over the neon primary button.

### Semantic Containers

- **Primary Container** (`{colors.primary-container}`): "✅ Success / Positive" callout banner and promo badges.
- **Error Container** (`{colors.error-container}`): "⚠️ Warning / Critical" callout banner.
- **Secondary Container** (`{colors.secondary-container}`): "💡 Info" callout banner.
- **Tertiary Container** (`{colors.tertiary-container}`): "📘 Note / Reference" callout banner.

## Typography

### Font Family

**IBM Plex Sans Variable** is the system's primary face — used across every text role on every page at weights 400, 500, 600, 700, and 800.
**ui-monospace** carries code samples and inline-code chips at 14px / 1.43 line-height.

The mixed weight ladder (400 / 500 / 600 / 700 / 800) provides the system's "engineering blog" feel: hierarchy is built from weight contrast much more than from pure size.

### Hierarchy

| Token                           | Size | Weight | Line Height | Letter Spacing | Use                                              |
| ------------------------------- | ---- | ------ | ----------- | -------------- | ------------------------------------------------ |
| `{typography.display-xl}`       | 36px | 700    | 1.5         | 0              | Hero headline                                    |
| `{typography.display-lg}`       | 24px | 800    | 1.33        | -0.6px         | Section headline, pricing tier name              |
| `{typography.heading-lg}`       | 21px | 700    | 1.4         | -0.5px         | Sub-section heading, doc-article H2              |
| `{typography.heading-md}`       | 20px | 700    | 1.4         | 0              | Card group title, in-grid heading                |
| `{typography.heading-sm}`       | 18px | 700    | 1.5         | 0 (uppercase)  | Section eyebrow                                  |
| `{typography.heading-sm-mixed}` | 18px | 600    | 1.56        | 0              | Card title in mixed-case                         |
| `{typography.body-md}`          | 16px | 400    | 1.5         | 0              | Body copy, default paragraph                     |
| `{typography.body-strong}`      | 16px | 600    | 1.5         | 0              | Inline emphasis, primary nav link, in-card label |
| `{typography.body-sm}`          | 15px | 400    | 1.71        | 0              | Doc article body, marketing card description     |
| `{typography.body-sm-strong}`   | 15px | 600    | 1.71        | 0              | Sub-section emphasis inside doc article          |
| `{typography.body-xs}`          | 14px | 500    | 1.43        | 0              | Doc sidebar item, metadata, in-list caption      |
| `{typography.caption-md}`       | 14px | 700    | 1.71        | 0              | Card eyebrow, link cluster header                |
| `{typography.caption-sm}`       | 13px | 500    | 1.5         | 0              | Compact metadata caption                         |
| `{typography.caption-xs}`       | 12px | 600    | 1.33        | 0 (uppercase)  | Inline badge label                               |
| `{typography.utility-xs}`       | 12px | 700    | 1.33        | 0 (uppercase)  | Section-eyebrow utility text, footer header      |
| `{typography.link-md}`          | 16px | 400    | 1.5         | 0              | Inline body anchor link                          |
| `{typography.button-md}`        | 14px | 700    | 1.5         | 0              | Standard primary/secondary button label          |
| `{typography.button-sm}`        | 13px | 500    | 1           | 0              | Pill chip / compact CTA                          |
| `{typography.code-sm}`          | 14px | 400    | 1.43        | 0              | Code block content                               |
| `{typography.code-xs}`          | 14px | 500    | 1.43        | 0              | Inline code chip                                 |

## Layout

### Spacing System

- **Base unit:** 4px baseline grid.
- **Tokens:** `{spacing.xxs}` (2px) · `{spacing.xs}` (4px) · `{spacing.sm}` (8px) · `{spacing.md}` (12px) · `{spacing.lg}` (16px) · `{spacing.xl}` (24px) · `{spacing.xxl}` (32px) · `{spacing.section}` (80px).
- **Universal section rhythm:** every page uses `{spacing.section}` (80px) as the vertical gap between major content blocks. Card internal padding sits at `{spacing.xl}` (24px) for product cards and `{spacing.xxl}` (32px) for pricing tier cards.

### Grid & Container

- **Max width:** ~1280px content area at desktop with 24px gutters. Doc article body sits at ~720px max width with the 240px sidebar pushing the article column right of center.
- **Marketing card grid:** Fluid 12-column grid. 4-up at desktop, 3-up at 1024px, 2-up at 768px, 1-up at 480px.
- **Doc layout:** desktop 240px sticky left sidebar + ~720px article body.
- **Footer:** 6-column horizontal link grid at desktop, 3-up at tablet, 2-up at mobile.

## Elevation & Depth

LMS Salmon-Tree expressly avoids heavy drop shadows (blur and spread). Depth is communicated strictly via **Tonal Layering**:

| Level              | Treatment                            | Use                                                     |
| ------------------ | ------------------------------------ | ------------------------------------------------------- |
| Level 0 (Base)     | `{colors.background}`                | The canvas                                              |
| Level 1 (Recessed) | `{colors.surface-container-lowest}`  | Text inputs, code blocks, sub-nav                       |
| Level 2 (Standard) | `{colors.surface-container}`         | Marketing cards, feature tiles, pricing cards           |
| Level 3 (Elevated) | `{colors.surface-container-high}`    | Active tabs, inline code chips                          |
| Level 4 (Highest)  | `{colors.surface-container-highest}` | Pill tabs (active), disabled buttons, floating surfaces |

Depth is structural and color-driven. The 2px glowing focus ring on inputs (`border: 2px solid {colors.primary}`) represents interactive z-index dominance without relying on shadow math.

## Shapes

### Border Radius Scale

The UI pairs sharp technical layouts with generous radii to ensure approachability.

| Token               | Value   | Use                                                                        |
| ------------------- | ------- | -------------------------------------------------------------------------- |
| `{rounded.none}`    | 0px     | Sub-nav strip, footer, doc sidebar, primary nav — flat structural surfaces |
| `{rounded.sm}`      | 0.25rem | Inline `<code>` chips, micro-rule highlights                               |
| `{rounded.DEFAULT}` | 0.5rem  | Inline buttons, form inputs, tabs, standard interactive components         |
| `{rounded.md}`      | 0.75rem | Internal card elements, smaller grouping containers                        |
| `{rounded.lg}`      | 1rem    | Feature tiles, code blocks, banner tips                                    |
| `{rounded.xl}`      | 1.5rem  | Marketing cards, doc cards, pricing tier cards — major layout structures   |
| `{rounded.full}`    | 9999px  | Pill chips, promo badges, compact filter tabs                              |

## Components

### Buttons

**`button-primary`**

- Background `{colors.primary}` (neon green), text `{colors.on-primary}`, rounded `{rounded.DEFAULT}`.
- Used for "Get started", "Try it free", "Subscribe". The focal point.
- Pressed state drops to `{colors.primary-fixed-dim}`.
**`button-secondary`**

- Transparent background, border `1px solid {colors.secondary}`, text `{colors.secondary}`, rounded `{rounded.DEFAULT}`.
- "Talk to sales", "Read docs", "Watch demo".
**`button-tertiary`**

- Ghost text button. Background transparent, text `{colors.on-surface-variant}`.
**`button-disabled`**

- Background `{colors.surface-container-highest}`, text `{colors.outline}` — flat, elevated, but visually receded text.

### Tabs & Chips

**`product-tab`** + **`product-tab-active`**

- Default: transparent, text `{colors.on-surface-variant}`.
- Active: shifts to `{colors.surface-container-high}`, text `{colors.on-surface}` — the tab lifts structurally.
**`pill-tab`** + **`pill-tab-active`**

- Default: transparent, `{rounded.full}`.
- Active: background flips to `{colors.surface-container-highest}`, text `{colors.on-surface}`.
**`badge-promo`**

- `{colors.primary-container}` background, text `{colors.on-primary-container}`. Used for "New", "Beta" pills.

### Inputs & Forms

**`text-input`** + **`text-input-focused`**

- Default: recessed `{colors.surface-container-lowest}`, border `1px solid {colors.outline-variant}`.
- Focused: border shifts to a sharp `2px solid {colors.primary}` (neon green) for a glowing activation state.
**`search-input`** - Utility search field, matches text-input styling exactly but implies a magnifier glyph.

### Cards & Containers

**`product-card`**

- `{colors.surface-container}`, border `1px solid {colors.outline}`, heavily rounded `{rounded.xl}`, padded `{spacing.xl}`.
**`doc-card`**

- Sits slightly lower on `{colors.surface-container-low}` for long-form reading, bordered with `{colors.outline-variant}`.
**`pricing-tier-card`**

- Extensively padded at `{spacing.xxl}` (32px), `{colors.surface-container}`, `{rounded.xl}`. Features `{typography.display-lg}` tier headers.
**`mascot-feature-card`**

- Same chrome as `product-card` but anchored with technical illustration/mascot imagery in the right margin to break up the dense text layout.

### Callout Banners

**`banner-tip-info`** / **`banner-tip-success`** / **`banner-tip-warning`** / **`banner-tip-note`**

- Utilizes semantic container colors (`secondary-container`, `primary-container`, `error-container`, `tertiary-container`).
- Rounded `{rounded.lg}`, padded `16px 20px`. Only deployed inside documentation cards.

### Code

**`code-block`**

- Deeply recessed on `{colors.surface-container-lowest}`, border `1px solid {colors.outline-variant}`, text `{colors.on-surface}`.
- Represents the system's most cinematic surface, highly legible and distinct from the surrounding text blocks.
**`inline-code`**

- Elevated chip (`{colors.surface-container-high}`) with subtle `{rounded.sm}` radii, contrasting against the flat paragraph text.

### Navigation & Footer

**`primary-nav`**

- Flat `{colors.background}` to match the page body, 64px height, bordered subtly at the bottom by `1px solid {colors.outline-variant}`.
**`sub-nav-strip`**

- Recessed strip (`{colors.surface-container-lowest}`) directly below the primary nav, 40px height.
**`doc-sidebar`**

- 240px wide sidebar sitting on `{colors.surface-dim}`. Provides vertical technical hierarchy.
**`footer-section`**

- Deep technical footer sitting on `{colors.surface-dim}`, utilizing `{typography.utility-xs}` (uppercase) headers and `{colors.on-surface-variant}` links.

## Do's and Don'ts

### Do

- Use `{colors.background}` (`#0e1510`) as the continuous page body.
- Reserve `{colors.primary}` (neon green) strictly for primary actions, active focus rings, and success states.
- Rely heavily on the tonal layer system (`surface-container` variants) to establish visual hierarchy and depth.
- Use IBM Plex Sans Variable exclusively to maintain the strict, engineered aesthetic.
- Stack content sections at `{spacing.section}` (80px) rhythm.
- Utilize the generously rounded corners (`1.5rem`) on large cards to contrast the dense, technical content within.

### Don't

- Don't use heavy drop shadows. Rely entirely on tonal background shifts and low-contrast `{colors.outline}` borders for component elevation.
- Don't introduce a second saturated chromatic CTA. Neon green is the only loud color in the system.
- Don't use pure white or light grey bands anywhere. The system must remain strictly dark-mode.
- Don't mix typefaces or use decorative fonts.
- Don't pad standard cards differently from the `{spacing.xl}` / `{spacing.xxl}` rules.

## Responsive Behavior

### Breakpoints

| Name          | Width   | Key Changes                                                                                            |
| ------------- | ------- | ------------------------------------------------------------------------------------------------------ |
| ultrawide     | 1920px+ | Content max-width holds at 1280px; outer gutters grow.                                                 |
| desktop-large | 1440px  | Default — 4-up feature tile grid, 240px sticky doc sidebar visible.                                    |
| desktop       | 1280px  | Same layout with narrower 24px outer gutters.                                                          |
| desktop-small | 1024px  | 4-up tiles collapse to 3-up; doc sidebar remains visible.                                              |
| tablet        | 768px   | 3-up tiles collapse to 2-up; doc sidebar collapses into a top accordion; primary nav becomes a drawer. |
| mobile        | 480px   | Single-column everything; section padding tightens from 80px to 48px; Hero typography scales down.     |

### Touch Targets

All interactive elements meet WCAG AA (≥ 40×40px). `{component.button-primary}`, `{component.button-secondary}`, and `{component.text-input}` all sit at a uniform 40px height. Compact chips extend to ~44px tappable areas via transparent inline padding padding.

## Iteration Guide

1. Focus on ONE component at a time. Pull its YAML entry and verify every property resolves.
2. Reference component names and tokens directly (`{colors.primary}`, `{colors.surface-container}`, `{rounded.xl}`) — do not paraphrase.
3. Ensure new components strictly adhere to the **Tonal Layering** scale (`surface-container-lowest` up to `surface-highest`) before reaching for borders.
4. Default body to `{typography.body-md}` (16px / 400 / 1.5); reach for `{typography.body-strong}` for emphasis; reserve `{typography.display-lg}` (24px / 800) strictly for marketing display moments.
5. Keep `{colors.primary}` scarce per viewport — typically one bright neon green target per logical section.
