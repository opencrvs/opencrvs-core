# Countries and compatibility

Read this page when a change touches something that a country depends on. [Coding standards](README.md) has the rules for all code.

Core cannot change these together with their users, because the users are in other repositories:

- The format of the country config: what `defineConfig`, `defineRoles` and the toolkit accept.
- The exports of `@opencrvs/toolkit`.
- Scopes, translation keys, and defaults that a country can see.
- The public APIs. [services.md](services.md#public-and-internal-apis) defines them.

## Keep core generic

Core works for every country without changes in core. Read the values that a country configures from the country config. Examples are role names (`FIELD_AGENT`), location types (`CRVS_OFFICE`, `HEALTH_FACILITY`) and the phone number pattern. Logic that only one country needs belongs in the config of that country.

Core and the toolkit are independent of any one vendor or product. Countries cannot change the toolkit, so a dependency on Docker Hub there blocks every country that uses a different registry. In the same way, core services do not depend on MinIO, and events and client code do not name a specific product such as MOSIP.

## Keep the meaning of existing config

- Add a new field instead of giving an existing field a new meaning.
- A new option has a default that keeps the current behaviour for existing countries.
- One config option controls one thing. A boolean controls one behaviour.
- Each action has its own configuration.

## Keep external APIs backwards compatible

An external API is an interface that a system outside this repository uses. The REST endpoints of the public API are the most important external APIs. The exports of `@opencrvs/toolkit` and the requests that core sends to the country config are also external APIs. The systems that use them cannot update at the same time as core.

Keep an external API backwards compatible as much as you can:

- Add a new field, parameter or endpoint instead of changing an existing one.
- A new field in a request is optional, or it has a default that keeps the current behaviour.
- Do not change the name, the type or the meaning of an existing field in a request or a response. Do not remove a field from a response.
- When the old format must change, keep it working with a compatibility layer that logs a deprecation warning. A compatibility layer is a good solution, also when it adds code. [Deprecate before you remove](#deprecate-before-you-remove) has the steps.
- Make a breaking change without a compatibility layer only when a compatibility layer is not possible. The PR description says why.

## Deprecate before you remove

When the format of the country config or of a public API changes, keep the old format working for one release:

- Read the old format next to the new one, and log a deprecation warning.
- Add a toolkit codemod that rewrites the old format. The codemod logs a warning for every case that it cannot rewrite.
- Mark the old field `@deprecated`, and name the version that removes it.
- Mark temporary compatibility code with the version that removes it, and open an issue for the removal.

## Document every change to an external API

The people who use an external API cannot read the code of core. They learn about a change, a new option or a deprecation only from the documentation. A change to an external API is not complete until the documentation is correct.

- When the behaviour of an endpoint changes, update the `summary` and the `description` in its `.meta({ openapi })` block.
- When you deprecate an endpoint, set `deprecated: true` in its `.meta({ openapi })` block. The description says what to use instead.
- Write a CHANGELOG entry. [The next section](#write-a-changelog-entry-for-every-change-that-a-country-implementer-sees) has the rules.
- Update the pages in the [documentation repository](https://github.com/opencrvs/documentation) that describe the API, and link that PR.

## Write a CHANGELOG entry for every change that a country implementer sees

- Put the entry under the correct release and section. Link the issue in the same format as the other entries.
- For a breaking change, say what to use instead, why, and the exact steps. A diff or a config example helps.
- Put a breaking change, or a change that needs manual steps, at the top of its section.
- When the PR changes behaviour, check that the existing entries are still correct.
- A change only to the example configs, `packages/countryconfig-template` and `packages/testland`, does not need an entry.

## Update `countryconfig-template` and `testland` in the same PR

When core changes something that a country config uses, update `packages/countryconfig-template` and `packages/testland` in the same PR. This includes config, docs and the translation CSVs. If other repositories need a change (farajaland, infrastructure, e2e), link those PRs.

## Validate country config at build time

- Validate country config in `defineConfig` and `defineRoles`. Then the country sees an error when it builds its config, not after it deploys.
- Use one schema from commons. Then the events service, the toolkit and the seeder accept and reject the same config.
- The error message says what is wrong and where. For example, it names the event id and the version of the event config.
