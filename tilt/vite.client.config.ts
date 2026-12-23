/*
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * OpenCRVS is also distributed under the terms of the Civil Registration
 * & Healthcare Disclaimer located at http://opencrvs.org/license.
 *
 * Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.
 */

// Vite configuration of client for ui-mode=vite of the Tiltfile (see tilt/README.md).
// tilt/Dockerfile.client-vite copies this file to packages/client/vite.tilt.config.ts.
// It uses the configuration of the package and changes only what a pod needs:
// - The proxy targets. vite.config.ts points them at localhost, where the gateway and the
//   country configuration run when you use `pnpm start` on the host. In the pod, the
//   chart sets the addresses of the services in the environment.
// - The host. Traefik reaches the pod through its IP address, and Traefik sends the Host header
//   of the request: register.opencrvs.localhost. Vite blocks a Host header that it does not know.
// - The redirect of /login. vite.config.ts redirects it to localhost:3020. In the cluster,
//   login has its own host name.
import { mergeConfig, type ConfigEnv, type Plugin, type UserConfig } from 'vite'
import baseConfig from './vite.config'

const COUNTRY_CONFIG_URL =
  process.env.COUNTRY_CONFIG_URL_INTERNAL ??
  'http://countryconfig.opencrvs-dev.svc.cluster.local:3040'
const GATEWAY_URL =
  process.env.GATEWAY_URL_INTERNAL ??
  'http://gateway.opencrvs-dev.svc.cluster.local:7070'
const LOGIN_URL = process.env.LOGIN_URL ?? 'http://login.opencrvs.localhost'

const loginRedirectPlugin = (): Plugin => ({
  name: 'tilt-login-redirect',
  // Vite registers the middleware of this plugin before the one in vite.config.ts.
  enforce: 'pre',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith('/login')) {
        const suffix = req.url.replace(/^\/login/, '') || '/'
        res.writeHead(302, { Location: `${LOGIN_URL}${suffix}` })
        res.end()
        return
      }
      next()
    })
  }
})

export default async function (env: ConfigEnv): Promise<UserConfig> {
  const base =
    typeof baseConfig === 'function'
      ? await (baseConfig as (env: ConfigEnv) => UserConfig | Promise<UserConfig>)(env)
      : await baseConfig

  return mergeConfig(base, {
    plugins: [loginRedirectPlugin()],
    server: {
      host: true,
      port: 3000,
      strictPort: true,
      allowedHosts: true,
      // mergeConfig merges the entries by key, so each entry keeps its own
      // rewrite, changeOrigin and configure from vite.config.ts and gets a new target.
      proxy: {
        '/manifest.json': { target: `${COUNTRY_CONFIG_URL}/static/` },
        '/images/': { target: `${COUNTRY_CONFIG_URL}/static/` },
        '/api/countryconfig/': { target: COUNTRY_CONFIG_URL },
        '/api/': { target: GATEWAY_URL },
        '/health/ready': { target: COUNTRY_CONFIG_URL }
      }
    }
  })
}
