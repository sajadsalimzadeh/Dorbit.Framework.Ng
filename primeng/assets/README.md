# PrimeNG styles: reusable color and size settings

## Compatibility first

`styles.scss` keeps the existing `init($custom-colors)`, `create-theme(...)` and `unique-list-join(...)` contracts. The optional second argument is `$settings: null`, a Sass map. Existing one-argument callers get the original CSS, including their utility classes, palette generation, breakpoints, spacing and dark-theme behavior. Omitting settings or passing `null`, `""` or an empty map/list keeps this output byte for byte. Theme names such as `"modern"` are not accepted.

`modern.scss` is a data-only preset. It contains no functions, mixins, selectors or emitted CSS. A project can merge selected colors and sizes and pass the result to the common generator:

```scss
@use "sass:map";
@use "path/to/framework/primeng/assets/styles" as primeng;
@use "path/to/framework/primeng/assets/modern" as preset;

$settings: map.deep-merge(preset.$settings, (
    colors: ("primary": #517ad8),
    sizes: (
        "dorbit-radius-control": .625rem,
        "p-form-field-padding-y": .5rem,
    ),
));

@include primeng.init(("brand": #fb8a2d), $settings: $settings);
```

Keep `class="dorbit"` on the root `html` element and call `init(...)` once in global styles. The first argument still accepts legacy custom/brand colors; if it overlaps a configured color or its alias, that explicit first-argument value wins. Use the settings map for preset customization and the first argument for additional brand colors, as Ehsaa does.

All palette and token functions live in `styles.scss`. It assembles the selected color maps before emitting them, emits shared rules once, and emits only changed token values for the dark state. `customize.scss` has no theme-name logic; its optional token map is a generic mechanism for its four existing control defaults. There is no separate theme include or preset-specific branch in shared controls.

## Settings sections

| Section | Contents |
| --- | --- |
| `colors` | Sass base colors; generated shades and helper classes retain their existing naming |
| `aliases` | Optional semantic-to-legacy color names, such as `success` to `green` |
| `surfaces` | Optional complete `light` and `dark` scales; the preset includes steps 0, 50, 100..900, 950 and 1000, with intermediate shades interpolated |
| `palette` | Optional tint/shade step factors for generated light/dark colors |
| `button-defaults`, `buttons` | Shared and per-color foregrounds, contrast targets, hover/pressed factors and vendor severity/message mappings |
| `sizes` | CSS variable names without `--`, such as `dorbit-radius-control`, `p-form-field-padding-y` or `p-button-lg-padding-y` |
| `tokens.light`, `tokens.dark` | Optional CSS-variable overrides for surfaces, shadows and component presentation |

Derived component tokens are merged with `tokens.light`, then `sizes`; dark overrides are applied afterward. Color calculations require actual Sass colors; CSS `var(...)` references belong in the token maps. A partial color/size settings map is valid; merge the preset when you want its full component presentation or when overriding individual entries of a complete surface scale. Utility spacing and breakpoints retain their existing definitions.

## Design and customization

The supplied preset was checked against PrimeNG 21.1.10 and PrimeUIX Aura 2.0.3. It uses documented design tokens rather than replacing component templates or internal behavior. See the [PrimeNG 21 styled-mode guide](https://v21.primeng.org/theming).

- Neutral slate surfaces separate the page, panels, controls and overlays. All Dorbit `--surface-0` through `--surface-1000` steps remain available, including intermediate steps.
- Semantic primary, success, danger, warning, info and help palettes provide coordinated filled, outlined and text buttons, selected rows, focus states and messages. Their defaults and aliases are data in the preset, not conditions in the generator.
- Default statuses use saturated midtones: warm orange warning, coral danger, emerald success and sky-blue info, with indigo primary and violet help. Hover/pressed states darken gently rather than turning orange into brown. Readable foregrounds can be light or dark depending on the background; contrast is not obtained by forcing every button to a dark color.
- The neutral surface scale is curated independently of the legacy gray palette. Raw named palettes such as `gray`/`green` are not rewritten. Existing application brand colors remain caller-owned.
- In light mode, all semantic filled buttons keep white text and inherited icons across normal, hover and pressed states. Backgrounds receive only the darkening needed for their contrast target: 4.5:1 except warning, success and info. The owner requests a brighter orange warning and a midtone green success with white foregrounds; warning and the lighter sky-blue info use a 3:1 target, and success 3.5:1. These three variants do not meet the 4.5:1 requirement for normal-size text. Secondary, outlined and text variants retain their distinct ink treatment. Dark-mode filled foregrounds adapt to the lighter palette. Message and outlined/text-button ink is adjusted when a very light custom brand would otherwise be unreadable. This does not certify every application-specific color combination.
- Controls, panels and overlays use consistent radii and layered shadows. New `--dorbit-radius-control`, `--dorbit-radius-panel`, `--dorbit-shadow-panel` and `--dorbit-shadow-overlay` tokens can be overridden by the consuming application.
- Root `html[theme="dark"]` selects the modern dark palette. It is not automatically tied to system preference. The modern semantic shades are concrete values rather than aliases back to themselves. This does not replace the consumer's PrimeNG dark-mode configuration or certify every feature's custom dark styles.

Modern overrides are scoped to `html.dorbit:root` and `html.dorbit[theme="dark"]:root`, including overlays appended to the body. Application overrides should use the same scope and be declared afterward. A few projects use differently scoped themes or a custom PrimeNG variable prefix; review those before enabling this layer. The layer targets the default `--p-` prefix.

The only direct component rule uses the configured card shadow and radius on the shared table wrapper. The supplied preset preserves existing dimensions, padding, positioning, breakpoints, stacking, visibility, transitions, animations, font sizes, icon order, dialog geometry, validation and interaction logic. A consumer can deliberately change component dimensions through its own size-token overrides. Exact visual equivalence applies to the legacy path; the approved configured palette and sizes are also snapshotted for refactoring checks.

## Regression checks

From a consuming workspace with Sass, PostCSS and the verified PrimeUIX theme installed:

```powershell
node src/modules/framework/primeng/tests/styles.compatibility.cjs
```

`tests/legacy-styles.json` records SHA-256 hashes captured before the styling changes, with Sass 1.97.3. Tests compile empty, Ehsaa and custom color maps plus public Sass-function calls with omitted/null/empty settings and compare the entire expanded CSS byte for byte. `tests/configured-tokens.json` separately preserves all effective light/dark palette and size tokens captured before the data-only preset refactor; the test explicitly supplies that historical palette so later preset color changes still exercise generator compatibility. Compiler upgrades may change serialization; inspect differences before accepting a new baseline. Never regenerate hashes merely to make a failing test pass.

Configured-theme checks verify that root variables are not duplicated, light/dark token resolution has no cycles, vendor-token names are supported and geometry/interaction rules match the legacy path. They test merged color, radius, field-padding, button-size and shadow overrides, require the preset to contain data only, and check contrast and distinct normal/hover/pressed states. Fixtures include the preset defaults, Ehsaa blue and deliberately light custom colors.

Also build the consuming Angular application and inspect tables, forms, invalid/disabled controls, focus, selection overlays, nested dialogs, RTL/LTR and narrow screens. Other consuming projects and different PrimeNG versions require their own build and browser review before adopting a preset.
