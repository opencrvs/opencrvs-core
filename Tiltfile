# This Source Code Form is subject to the terms of the Mozilla Public
# License, v. 2.0. If a copy of the MPL was not distributed with this
# file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# OpenCRVS is also distributed under the terms of the Civil Registration
# & Healthcare Disclaimer located at http://opencrvs.org/license.
#
# Copyright (C) The OpenCRVS Authors located at https://github.com/opencrvs/opencrvs-core/blob/master/AUTHORS.

##########################################################################
# Tiltfile: OpenCRVS Core developer environment on a local Kubernetes cluster
#
# It deploys the charts in charts/ and builds the services from this checkout.
# The structure follows packages/countryconfig-template/Tiltfile.
# Read tilt/README.md for the settings and for how to start.
#
# Settings: tilt up -- --ui-mode=image --countryconfig-path=../my-countryconfig
#       or: OPENCRVS_UI_MODE=image OPENCRVS_COUNTRYCONFIG_PATH=../my-countryconfig tilt up

load('ext://namespace', 'namespace_create')
load('ext://helm_resource', 'helm_resource', 'helm_repo')
load('./tilt/settings.tilt', 'read_settings', 'JOB_SERVICES')
load('./tilt/images.tilt', 'build_base_image', 'build_countryconfig', 'build_service_image', 'build_ui_image')
load('./tilt/lib.tilt', 'copy_secrets', 'data_cleanup', 'seed_data')

secret_settings(disable_scrub=True)

DEPENDENCIES_NAMESPACE = 'opencrvs-deps-dev'
OPENCRVS_NAMESPACE = 'opencrvs-dev'

# The country configuration image is local, so use any name and tag you want.
COUNTRYCONFIG_IMAGE_NAME = 'opencrvs/ocrvs-countryconfig'
COUNTRYCONFIG_IMAGE_TAG = 'local'

settings = read_settings()
ui_mode = settings['ui_mode']
countryconfig_path = settings['countryconfig_path']

# In ui-mode=vite, Tilt runs pnpm on the host: `pnpm-install` and `commons`.
host_tools = ui_mode == 'vite'
# The `commons` resource builds packages/commons on the host in a second. Tilt copies the output into
# the running backend containers, and nodemon restarts the service. A change in packages/commons/src
# then builds no image. Without the host tools, that change builds the base image and every image that starts from it.
commons_sync = settings['backend_mode'] == 'live' and host_tools

print("""
    *********************************************************************
    OpenCRVS Core on Tilt
    - ui-mode:            {ui_mode}
    - backend-mode:       {backend_mode}
    - build-services:     {build_services}
    - core-image-tag:     {core_image_tag} (for services that Tilt does not build)
    - countryconfig-path: {countryconfig_path}
    *********************************************************************
""".format(
    ui_mode=ui_mode,
    backend_mode=settings['backend_mode'],
    build_services=', '.join(settings['build_services']) or 'none',
    core_image_tag=settings['core_image_tag'],
    countryconfig_path=countryconfig_path,
))
print("""
    *********************************************************************
    OpenCRVS credentials for local deployment:
    - RustFS admin user/password: rustfsadmin/rustfsadmin
    - Postgres admin user/password: postgres/postgres
    - Redis user/password: auth/auth, gateway/gateway
    - Elasticsearch admin user/password: elastic/elasticadmin
    *********************************************************************
""")


##########################################################################
# Helm charts

namespace_create(DEPENDENCIES_NAMESPACE)
namespace_create(OPENCRVS_NAMESPACE)


def values_files(chart, base_values_file):
    """The base values of this Tiltfile, then the overrides of the country configuration.

    The override file is the same one that the Tiltfile of a country configuration reads.
    """
    files = [os.path.abspath(base_values_file)]
    override = os.path.join(countryconfig_path, 'tilt/helm', chart, 'values.yaml')
    if os.path.exists(override):
        files.append(override)
    return files


dependencies_chart = os.path.abspath('charts/dependencies')
services_chart = os.path.abspath('charts/opencrvs-services')

print('Deploying dependencies: postgres, rustfs, elasticsearch, redis...')
k8s_yaml(helm(
    dependencies_chart,
    namespace=DEPENDENCIES_NAMESPACE,
    values=values_files('dependencies', 'tilt/values/dependencies.yaml'),
    set=['monitoring.enabled=false'],
))

certs_dir = os.path.join(services_chart, 'certs')
if not os.path.exists(os.path.join(certs_dir, 'tls.crt')):
    local(['mkdir', '-p', certs_dir])
    local(['openssl', 'req', '-x509', '-nodes', '-days', '365', '-newkey', 'rsa:2048', '-keyout', os.path.join(certs_dir, 'tls.key'), '-out', os.path.join(certs_dir, 'tls.crt'), '-subj', '/CN=local.dev'])

services_values = values_files('opencrvs-services', 'tilt/values/opencrvs-services.yaml')
services_set = [
    'platform.tag={}'.format(settings['core_image_tag']),
    'countryconfig.image.name={}'.format(COUNTRYCONFIG_IMAGE_NAME),
    'countryconfig.image.tag={}'.format(COUNTRYCONFIG_IMAGE_TAG),
    # Tilt starts the seed Job by hand, see seed_data below.
    'data_seed.enabled=false',
    'certs.crt_file=certs/tls.crt',
    'certs.key_file=certs/tls.key',
]

print('Deploying services: auth, events, gateway, documents, countryconfig...')
k8s_yaml(helm(
    services_chart,
    namespace=OPENCRVS_NAMESPACE,
    values=services_values,
    set=services_set,
))

local_resource(
    name='clean-&-seed',
    auto_init=False,
    labels='2.Data-tasks',
    cmd='./tilt/clear-all-data.sh',
    allow_parallel=True,
)
# The workloads that Tilt deploys with the label 1.OpenCRVS.
services = ['auth', 'client', 'countryconfig', 'documents', 'events', 'gateway', 'login']

data_cleanup(services_chart, OPENCRVS_NAMESPACE, services_values, services_set)
# The seed runs only when you trigger it, and it waits for every resource with the label 1.OpenCRVS.
seed_data(services_chart, OPENCRVS_NAMESPACE, services_values, services_set, services)
copy_secrets(DEPENDENCIES_NAMESPACE, OPENCRVS_NAMESPACE)


##########################################################################
# Images

build_countryconfig(countryconfig_path, COUNTRYCONFIG_IMAGE_NAME, COUNTRYCONFIG_IMAGE_TAG)

if settings['build_services'] or ui_mode in ['image', 'vite']:
    build_base_image(commons_sync)

for name in settings['build_services']:
    build_service_image(name, 'image' if name in JOB_SERVICES else settings['backend_mode'], commons_sync)

if ui_mode in ['image', 'vite']:
    for name in ['client', 'login']:
        build_ui_image(name, ui_mode, commons_sync)

# Host tools. Only commons builds on the host, for the containers of the client and of the backend services.
if host_tools:
    local_resource(
        'pnpm-install',
        cmd='pnpm install --frozen-lockfile',
        deps=['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.pnpmfile.cjs'],
        # A command on the host does not stop Docker builds.
        allow_parallel=True,
        labels=['0.Host'],
    )
    # The client reads packages/commons from build/dist. With commons_sync, so do the backend containers.
    # tsc -b only compiles what changed.
    local_resource(
        'commons',
        cmd='pnpm exec tsc -b tsconfig.build.json --pretty',
        dir='packages/commons',
        deps=['packages/commons/src', 'packages/commons/package.json', 'packages/commons/tsconfig.json', 'packages/commons/tsconfig.build.json'],
        resource_deps=['pnpm-install'],
        allow_parallel=True,
        labels=['0.Host'],
    )


##########################################################################
# Traefik

traefik_label = '5.Traefik'
namespace_create('traefik')

# Which local Kubernetes you run Tilt against:
#   "orbstack" (default) - OrbStack and Docker Desktop expose LoadBalancer services on localhost.
#   "minikube"           - minikube does not expose LoadBalancer services to the host on its own,
#                          so Traefik uses a NodePort values file as well.
current_k8s_context = k8s_context()
detected_local_k8s = 'minikube' if 'minikube' in current_k8s_context else 'orbstack'
local_k8s = os.getenv('LOCAL_K8S', detected_local_k8s)
print('Kubernetes context: {} (local_k8s={})'.format(current_k8s_context, local_k8s))

traefik_values_files = ['traefik.yaml']
if local_k8s == 'minikube':
    traefik_values_files.append('traefik-minikube.yaml')
override_values_file = os.getenv('TRAEFIK_VALUES_FILE', '')
if override_values_file:
    traefik_values_files = [override_values_file]
print('Using Traefik values: {}'.format(', '.join(traefik_values_files)))

helm_repo('traefik-repo', 'https://traefik.github.io/charts', labels=[traefik_label])
helm_resource(
    'traefik',
    'traefik-repo/traefik',
    namespace='traefik',
    resource_deps=['traefik-repo'],
    flags=['--version=39.0.0', '--create-namespace'] + ['--values={}'.format(os.path.abspath('tilt/values/' + file)) for file in traefik_values_files],
)
k8s_resource('traefik', labels=[traefik_label])


##########################################################################
# Resources. Tilt shows them in groups, by label, at http://localhost:10350/

dependencies = ['elasticsearch', 'rustfs', 'redis', 'postgres']
# Tilt forwards these ports to localhost while it runs, for example for a database client.
# RustFS has the S3 API on port 3535 and the console on port 3536.
DEPENDENCY_PORT_FORWARDS = {
    'elasticsearch': ['9200:9200'],
    'rustfs': ['3535:3535', '3536:3536'],
    'redis': ['6379:6379'],
    'postgres': ['5432:5432'],
}
for workload in dependencies:
    k8s_resource(workload, labels=['4.Dependencies'], port_forwards=DEPENDENCY_PORT_FORWARDS[workload])

predeploy_jobs = ['postgres-on-deploy', 'elasticsearch-on-deploy', 'data-migration', 'data-migration-analytics']
postdeploy_jobs = ['elasticsearch-reindex']

# The services read credentials from secrets that copy-secrets copies from the dependencies namespace.
# Start them after the copy, so that their pods do not report a missing secret.
deploy_deps = dependencies + ['copy-secrets']
previous_jobs = []
for job in predeploy_jobs:
    k8s_resource(job, labels=['3.Jobs'], resource_deps=deploy_deps + previous_jobs)
    previous_jobs.append(job)

ui_links = {'client': ['http://register.opencrvs.localhost'], 'login': ['http://login.opencrvs.localhost']}

for workload in services:
    options = {}
    if workload in ui_links:
        options['links'] = ui_links[workload]
    k8s_resource(
        workload,
        labels=['1.OpenCRVS'],
        resource_deps=deploy_deps + predeploy_jobs,
        **options
    )

for job in postdeploy_jobs:
    k8s_resource(job, labels=['3.Jobs'], resource_deps=services)

# OpenCRVS has Traefik CRDs IngressRoute and Middleware. Add Traefik as a dependency to the workloads that use them.
traefik_routes = ['client', 'countryconfig', 'login', 'rustfs']
k8s_resource(
    objects=['{}-route:ingressroute'.format(route) for route in traefik_routes] + ['internal-routes:ingressroute'],
    new_name='traefik-ingress-routes',
    resource_deps=['traefik'],
    labels=[traefik_label],
)
k8s_resource(
    objects=['sts-and-basic-response-headers:middleware', 'enable-compression:middleware', 'block-internal-routes:middleware'],
    new_name='traefik-middleware',
    resource_deps=['traefik'],
    labels=[traefik_label],
)

print('Tiltfile configuration loaded successfully.')
