# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## 3D model credits

These licenses require credit wherever the models are shared. The map's license also forbids
commercial use and requires adaptations to be shared under the same terms.

| File | Work | License |
| --- | --- | --- |
| `battle_guy.glb` | [battle guys - topdown](https://sketchfab.com/3d-models/battle-guys-topdown-0fba0b6b91f94a2aad3a0d8362d4129c) by [amogusstrikesback2](https://sketchfab.com/amogusstrikesback2) | [CC-BY-NC-SA-4.0](http://creativecommons.org/licenses/by-nc-sa/4.0/) |
| `astro_guns.glb` | [Astro Guns](https://sketchfab.com/3d-models/astro-guns-7867d26f615a4f329e20d7e8e261c375) by [elite large cameraman](https://sketchfab.com/forwry814) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
| `space_gun.glb` | [Space Gun](https://sketchfab.com/3d-models/space-gun-9eb795979f94409da80489eb140df188) by [nomercy.rms](https://sketchfab.com/nomercy.rms) | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
| `sci_fi_gun.glb` | [SCI-FI GUN (HIGH & LOWPOLY -4K TEXTURE)](https://sketchfab.com/3d-models/sci-fi-gun-high-lowpoly-4k-texture-d5590e748dd244918d1f5c70831af125) by [NEYCER](https://sketchfab.com/NEYCER), reduced to the low-poly version with a 2K texture | [CC-BY-4.0](http://creativecommons.org/licenses/by/4.0/) |
