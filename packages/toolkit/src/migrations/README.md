# Country config migrations (codemods)

Codemods run by `opencrvs upgrade` against a country config repo to upgrade it
from the previous minor version to the OpenCRVS version this toolkit is released
with. For example, toolkit 2.3.0 upgrades a 2.2 country config to 2.3.

This directory holds the steps of the 2.2 -> 2.3 upgrade. There are no steps
yet: add one for each change in 2.3 that a country config must make. See
[Adding a step](#adding-a-step).

Run from inside a country config checkout, with the toolkit of the version to
upgrade to, before changing the country config's `@opencrvs/toolkit`
dependency: the upgrade checks which version it upgrades from by that
dependency, and updates it itself once done.

```bash
npx @opencrvs/toolkit@2.3 upgrade
```

Related documentation: https://github.com/opencrvs/documentation/blob/master/v2.2.0/technical/guides/version-upgrades.md

## What the directory holds

- `<step-name>.ts` in the root: the steps of the upgrade to this version. Each
  step has a `<step-name>.test.ts` next to it.
- `persistent/`: the steps that every upgrade runs. They need no change from
  release to release.
  - `add-translations` adds the translations that the country config is
    missing. See [Translations are already handled](#translations-are-already-handled).
  - `check-upgrade-path` stops an upgrade from a version other than the
    previous minor. `cli.ts` runs it before `runUpgrade`.
  - `format-changed-files` formats the TypeScript and JavaScript files that
    the upgrade changed or added, with the Prettier of the country config.
  - `manual-steps` keeps the warnings that the steps print, and lists them
    again at the end of the upgrade as the changes to make by hand.
  - `update-toolkit-dependency` sets the `@opencrvs/toolkit` dependency of
    the country config to the toolkit version. It runs last.
- `utils.ts`: helpers for codemods that change TypeScript with `ts-morph`,
  for example to find a property, to add a toolkit import or to edit an action.
- `template-files.ts`: `findTemplateDir()` gets the country config template
  of the toolkit version, for a step that copies files from it.
- `index.ts`: `runUpgrade()` runs the steps in order.

## Translations are already handled

`persistent/add-translations.ts` copies `client.csv` and `login.csv` from the country
config template of the version being upgraded to, adding whatever rows a
country config is missing. **Do not write a codemod for a new translation key,
and do not add it to a list anywhere here.** Adding it to
`packages/countryconfig-template/src/translations/` is enough — which the
`check-missing-translation` workflow makes you do anyway — and every country
config picks it up on upgrade.

Unlike the other steps it is kept from version to version, because every
upgrade runs it. `runUpgrade` calls it with the major.minor of the toolkit's own
version, so it needs no change from release to release.

`countryconfig.csv` is left alone. It holds copy the country config declares
itself, which an upgrade has no business rewriting.

## Adding a step

1. **Create** `<your-step-name>.ts` — export `async function main()` that
   mutates files under `process.cwd()`. Use the helpers in `utils.ts` and
   `template-files.ts`.

2. **Wire up** in `index.ts`:

   ```ts
   import { main as yourStepName } from './your-step-name'
   // inside runUpgrade():
   await yourStepName()
   ```

3. **Make it idempotent** — safe to run twice (check before create/remove/rewrite).

4. **Write a test** — `<your-step-name>.test.ts` runs the step on sample
   source text.

5. **Test the upgrade** — build the toolkit, link it into a 2.2 country
   config and run the upgrade:

```bash
cd opencrvs-core/packages/toolkit
pnpm build:all

cd <your 2.2 country config>
pnpm link <path-to>/opencrvs-core/packages/toolkit
./node_modules/@opencrvs/toolkit/dist/cli.js upgrade
pnpm test:compilation
```

Set `OPENCRVS_TEMPLATE_DIR_PATH` to `opencrvs-core/packages/countryconfig-template`
to use your local template instead of the one on GitHub.

We also have a CI check which runs the upgrade on the 2.2 country config
template, in [`.github/workflows/test-upgrade-script.yml`](../../../../.github/workflows/test-upgrade-script.yml).

## Starting work on the next version

When work on the next minor version starts, prepare this directory for the
upgrade to that version:

1. Remove the steps of the previous version and their tests from the root.
   Keep `persistent/`, `utils.ts`, `template-files.ts` and `index.ts`.
2. Remove the calls to those steps from `runUpgrade()` in `index.ts`.
3. Change the versions in this README, in `UPGRADE_USAGE` in `src/cli.ts`
   and in the `opencrvs upgrade` section of the toolkit `README.md`.
4. In `.github/workflows/test-upgrade-script.yml`, set the country config that
   the CI check upgrades to one on the previous version.
