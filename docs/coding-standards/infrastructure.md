# Infrastructure

Read this page when a change touches `charts/`, `.github/workflows/` or a dependency. [Coding standards](README.md) has the rules for all code.

## Helm charts

Put default values in `values.yaml` instead of `| default` or helper logic in templates. Then the operator can see what the final Kubernetes manifest will be.

## CI

- Run tasks with `nx`.
- Use only GitHub Actions that we maintain or audit.
- Give each token in a workflow the least privilege that it needs.
- Keep the configuration of a tool in one place, for example in `pnpm-workspace.yaml`.

## Dependencies

- Before you add a library, check that the platform and the libraries in the repository cannot do the job. Give the reason for a new library in the PR.
- When a security update arrives for a dependency, first check if the code uses the dependency. Remove it if you can.
- An image can contain packages that pnpm bundles. Corepack installs pnpm from `packageManager`, so a lockfile change cannot update these packages. Update `packageManager` in the root `package.json` and in `packages/countryconfig-template/package.json`.
- To see where a package in an image comes from, read `PkgPath` in the JSON report of Trivy. The path shows if a tool in the image, for example pnpm, brings in the package.
- `pnpm install` can change the versions of unrelated peer dependencies in the root lockfile. Check the diff and remove only the unrelated changes. Keep each line that pnpm wrote for the package that you update, also the lines for its new dependencies. Then run `pnpm install --frozen-lockfile`. This command does not find a dependency that is missing from the lockfile entry of a package.
