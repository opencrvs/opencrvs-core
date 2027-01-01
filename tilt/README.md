# Tilt for OpenCRVS Core

The `Tiltfile` in the root of this repository runs OpenCRVS on a local Kubernetes cluster. It deploys the charts in `charts/` and builds the services from this checkout. The structure follows `packages/countryconfig-template/Tiltfile`.

## Requirements

- [Tilt](https://tilt.dev/) (tested with 0.37), Helm, `kubectl`, Docker and pnpm.
- A local Kubernetes cluster, for example OrbStack or minikube. Tilt refuses to deploy to a cluster that it does not know as local. Switch the context before you start: `kubectl config use-context orbstack`. Do not use `tilt up --context` instead. The helper steps `copy-secrets` and `clear-all-data.sh` call `kubectl` with the current context, and they could act on another cluster.
- Dependencies that are up to date. In `--ui-mode=vite`, the `pnpm-install` resource runs `pnpm install --frozen-lockfile` before the host tools start.

## Start

```bash
tilt up
```

Open <http://localhost:10350>. Tilt groups the resources by label. The first start builds the base image and every service image. Later builds use the Docker cache.

Tilt does not seed the data by itself. Start the manual resource `data-seed` in the Tilt UI. It waits until every resource with the label `1.OpenCRVS` is up. The seeder skips users that exist. Kubernetes does not run a finished Job again, and the seed Job does not retry. To seed again after the Job finished or failed, delete it first with `kubectl delete job data-seed -n opencrvs-dev`, and then trigger `data-seed`. To clean the data and seed it again, start the manual resource `clean-&-seed`, as in the country configuration template.

## Settings

Each setting has a flag and an environment variable. The flag wins. Example: `tilt up -- --ui-mode=image`, or `OPENCRVS_UI_MODE=image tilt up`.

| Flag                   | Environment variable          | Default                           | Meaning                                                                                                  |
| ---------------------- | ----------------------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `--ui-mode`            | `OPENCRVS_UI_MODE`            | `vite`                            | How client and login run. See below.                                                                     |
| `--backend-mode`       | `OPENCRVS_BACKEND_MODE`       | `live`                            | How the built backend services update: `live` or `image`. See below.                                     |
| `--build-services`     | `OPENCRVS_BUILD_SERVICES`     | `all`                             | The services that Tilt builds from this checkout: `all`, `none` or a list, for example `gateway,events`. |
| `--core-image-tag`     | `OPENCRVS_CORE_IMAGE_TAG`     | `v2.1.0`                          | The tag of the published images for the services that Tilt does not build.                               |
| `--countryconfig-path` | `OPENCRVS_COUNTRYCONFIG_PATH` | `packages/countryconfig-template` | The country configuration package. See below.                                                            |

`--build-services` accepts `auth`, `events`, `gateway`, `documents`, `migration` and `data-seeder`. Use `--ui-mode` for client and login.

Published images exist for arm64 only for release tags. A branch tag such as `develop` has an amd64 image only. On an Apple Silicon Mac, use a release tag for `--core-image-tag`.

## Modes of client and login

Building the client and login images in Docker is slow, because every source change runs `pnpm install` and the Vite build again. The default mode avoids this.

| `--ui-mode` | What runs                                                                                                                       | Use it for                                                       |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `vite`      | Client and login run the Vite dev server in pods, behind Traefik, with hot reload. See below.                                   | Daily work on the whole application. This is the default.        |
| `image`     | The image of `packages/client/Dockerfile` and `packages/login/Dockerfile`, as CI builds it. It runs nginx and sends the CSP headers. | Check the production image, nginx and the CSP headers.           |
| `published` | The published image with the `--core-image-tag` tag. Tilt builds nothing.                                                       | Work on other services.                                          |

In every mode, the URLs are `http://register.opencrvs.localhost` for the client and `http://login.opencrvs.localhost` for login.

### Mode `vite`

Client and login run in pods with the Vite dev server. Open the client at `http://register.opencrvs.localhost` and login at `http://login.opencrvs.localhost`. The chart also routes `http://opencrvs.localhost` to the client. The only program on the host is the `commons` resource, which builds `packages/commons` with `tsc`.

- The images are `tilt/Dockerfile.login-vite` and `tilt/Dockerfile.client-vite`. Each starts from the base image, installs the dependencies of its package and of the packages that Vite reads as source, and starts Vite. A change in a `package.json` builds a new image. Tilt copies a change in `src`, `public`, `index.html` or `vite.config.ts` into the running pod, and Vite reloads it in the browser.
- The client reads the source of `packages/components`, `packages/gateway` and `packages/events` (the paths `@gateway/*` and `@events/*`). Login reads `packages/components`. Tilt copies a change in these `src` directories into the pod.
- The client reads `@opencrvs/commons` from `packages/commons/build/dist/esm`. Tilt copies the files of `build/dist` that `tsc` writes into the client pod, and Vite reloads the page.
- `tilt/vite.client.config.ts` and `tilt/vite.login.config.ts` are the Vite configurations of the pods. They use the configuration of the package and change the proxy targets to the gateway and the country configuration in the cluster, the host, and the redirects between client and login. Change the configuration of the package, and not these files, for anything that is not specific to the pods.
- The chart sets `NODE_ENV=production` for all services. Vite in production mode does not do hot reload, so the images set `NODE_ENV=development` for the Vite process.
- This mode does not test nginx or the CSP headers, because Vite sends neither. Use `--ui-mode=image` for that.
- Sign in with a user of the demo data, for example `c.lungu`. The file `packages/countryconfig-template/src/data-seeding/employees/source/default-employees.csv` lists the users and their passwords. The verification code is `000000`, because the auth service runs with `TWO_FA_ENABLED=false`.

## Backend services

Tilt builds the services in `--build-services` from the Dockerfiles in `packages/`. All of them start from a base image that Tilt builds from `packages/Dockerfile.base`.

- `live` (default): the container runs `nodemon` and `tsx` on the TypeScript source. Tilt copies a changed file in `src` into the container, and `nodemon` restarts the service. If the service crashes, `nodemon` exits and Kubernetes restarts the container, as with the production image. A change in a `package.json`, in the lockfile or in a package that the Dockerfile copies, such as `packages/events`, builds a new image.
- `image`: every change builds the image of the Dockerfile in full.

The `migration` and `data-seeder` services run as Jobs. Tilt always builds them as images.

### Changes in `packages/commons`

Every service reads `@opencrvs/commons` from `packages/commons/build/dist`.

- With `--backend-mode=live` and `--ui-mode=vite`, the `commons` resource builds commons on the host. Tilt copies the changed files in `build/dist/common` into each backend container, and `nodemon` restarts the service. A change in `packages/commons/src` builds no image. A change in `packages/commons/package.json`, in a `tsconfig` file of commons or in the lockfile builds the base image and then every image that depends on it.
- `tilt/build-base-image.sh` builds the base image. It sends the same files to Docker as `docker_build` did, but Tilt watches only the dependency files. At each `tilt up`, Docker builds the base image again from the current source, so the containers start with the current commons code.
- In the other ui-modes, a change in `packages/commons` builds the base image and then every image that depends on it, because no `commons` resource builds it on the host.

## Dependencies

Tilt forwards the ports of the dependencies to `localhost` while it runs. The Tilt UI shows a link for each port.

| Resource        | Ports                                              |
| --------------- | -------------------------------------------------- |
| `postgres`      | 5432                                               |
| `elasticsearch` | 9200                                               |
| `redis`         | 6379                                               |
| `rustfs`        | 3535 (S3 API), 3536 (console)                      |

Stop any program on your computer that uses one of these ports, or Tilt cannot forward that port.

## Country configuration

`--countryconfig-path` is the directory of a country configuration package. The path can be relative to the root of this repository, or absolute. The package must have:

- `Dockerfile` and `Dockerfile.assets`.
- A `package.json` with the script `start:tilt`, and its own `pnpm-lock.yaml`.
- `src/`, and `assets/` for the assets image.

Tilt builds the image `opencrvs/ocrvs-countryconfig:local` from this package and copies changes in `src` into the running container. If the package has the file `tilt/helm/<chart>/values.yaml`, Tilt adds it to the values of the chart `dependencies` or `opencrvs-services`, as the Tiltfile of a country configuration does.

## Values files

The files in `tilt/values/` hold the base values of the charts and of Traefik. They start from the `tilt/examples/` files of `packages/countryconfig-template`. Change them here, and not in the template.

The files `tilt/Dockerfile.login-vite`, `tilt/Dockerfile.client-vite`, `tilt/vite.login.config.ts` and `tilt/vite.client.config.ts` are for `--ui-mode=vite`. Keep the dependency steps of each Dockerfile in line with the Dockerfile of the package.
