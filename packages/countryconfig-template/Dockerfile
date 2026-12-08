FROM node:26.14.0-alpine AS deps
# Node.js 25 and later do not ship Corepack, so install it with npm.
# The pnpm version is pinned by the packageManager field in package.json
RUN npm install -g corepack@0.37.0 && \
    corepack enable pnpm && \
    npm cache clean --force

WORKDIR /usr/src/app
ENV NPM_CONFIG_LOGLEVEL=warn

# Install dependencies. .pnpmfile.cjs too: the lockfile records its checksum,
# so a frozen install without it fails on ERR_PNPM_LOCKFILE_CONFIG_MISMATCH.
COPY package.json pnpm-lock.yaml .pnpmfile.cjs ./

RUN pnpm install --frozen-lockfile

FROM node:26.14.0-alpine AS runner
# Node.js 25 and later do not ship Corepack, so install it with npm.
# The pnpm version is pinned by the packageManager field in package.json
RUN npm install -g corepack@0.37.0 && \
    corepack enable pnpm && \
    npm cache clean --force

WORKDIR /usr/src/app
ENV NPM_CONFIG_LOGLEVEL=warn

# Copy dependencies from deps stage
COPY --from=deps /usr/src/app/node_modules ./node_modules

# Copy application files
COPY package.json pnpm-lock.yaml tsconfig.json ./
# Download pnpm into the image. `corepack enable` only installs a shim that
# fetches pnpm from registry.npmjs.org the first time it runs, i.e. on every
# container start, which fails wherever that egress is restricted.
RUN corepack install
COPY src ./src

EXPOSE 3040

CMD ["pnpm", "start:prod"]

