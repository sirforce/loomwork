// Loomwork resources (resource group scope). See ../README.md for the layout.
//
//   gateway  (Container App, external ingress)  Caddy: forwards to the API,
//            404 for /v2/internal/* and /metrics
//   api      (Container App, internal ingress)  reached by gateway, admin, jobs
//   admin    (Container App, external ingress)  Admin UI
//   worker   (Container App, no ingress)        BullMQ worker, api image
//   valkey   (Container App, internal TCP)      job queues
//   jobs     migrate-content, migrate-admin, bootstrap (manual trigger)
//   data     PostgreSQL Flexible Server (VNet-integrated, 2 databases),
//            Storage account (public `media` container), Key Vault (secrets)

param location string
param tags object
@minLength(13)
@maxLength(13)
@description('toLower(uniqueString(...)) from main.bicep')
param resourceToken string
param adminEmail string

@secure()
param betterAuthSecret string
@secure()
param provisioningSecret string
@secure()
param keyEncryptionSecret string
@secure()
param jwtSecret string
@secure()
param commerceSecretKey string
@secure()
param postgresPassword string
@secure()
param valkeyPassword string

param adminPublicUrl string
param apiPublicUrl string
param postgresSkuName string
param postgresSkuTier string
param postgresBackupRetentionDays int

param apiExists bool
param adminExists bool
param gatewayExists bool
param workerExists bool
param apiMigrateImage string
param adminToolsImage string

var placeholderImage = 'mcr.microsoft.com/azuredocs/containerapps-helloworld:latest'
var placeholderJobImage = 'mcr.microsoft.com/k8se/quickstart-jobs:latest'

var names = {
  logs: 'log-${resourceToken}'
  vnet: 'vnet-${resourceToken}'
  postgres: 'psql-${resourceToken}'
  storage: 'st${resourceToken}'
  registry: 'cr${resourceToken}'
  identity: 'id-${resourceToken}'
  keyVault: 'kv-${resourceToken}'
  environment: 'cae-${resourceToken}'
  api: 'loomwork-api'
  worker: 'loomwork-worker'
  admin: 'loomwork-admin'
  gateway: 'loomwork-gateway'
  valkey: 'loomwork-valkey'
  jobMigrateContent: 'loomwork-migrate-content'
  jobMigrateAdmin: 'loomwork-migrate-admin'
  jobBootstrap: 'loomwork-bootstrap'
}

// ---------------------------------------------------------------------------
// Monitoring
// ---------------------------------------------------------------------------
resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: names.logs
  location: location
  tags: tags
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

// ---------------------------------------------------------------------------
// Network: Container Apps subnet + delegated PostgreSQL subnet
// ---------------------------------------------------------------------------
resource vnet 'Microsoft.Network/virtualNetworks@2024-01-01' = {
  name: names.vnet
  location: location
  tags: tags
  properties: {
    addressSpace: { addressPrefixes: ['10.50.0.0/16'] }
    subnets: [
      {
        name: 'apps'
        properties: {
          addressPrefix: '10.50.0.0/23'
          delegations: [
            {
              name: 'apps'
              properties: { serviceName: 'Microsoft.App/environments' }
            }
          ]
        }
      }
      {
        name: 'postgres'
        properties: {
          addressPrefix: '10.50.2.0/24'
          delegations: [
            {
              name: 'postgres'
              properties: { serviceName: 'Microsoft.DBforPostgreSQL/flexibleServers' }
            }
          ]
        }
      }
    ]
  }
}

// ---------------------------------------------------------------------------
// PostgreSQL Flexible Server (private access only)
// ---------------------------------------------------------------------------
resource postgresDns 'Microsoft.Network/privateDnsZones@2024-06-01' = {
  name: '${names.postgres}.private.postgres.database.azure.com'
  location: 'global'
  tags: tags
}

resource postgresDnsLink 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2024-06-01' = {
  parent: postgresDns
  name: 'vnet'
  location: 'global'
  properties: {
    registrationEnabled: false
    virtualNetwork: { id: vnet.id }
  }
}

resource postgres 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: names.postgres
  location: location
  tags: tags
  sku: {
    name: postgresSkuName
    tier: postgresSkuTier
  }
  properties: {
    version: '16'
    administratorLogin: 'loomwork'
    administratorLoginPassword: postgresPassword
    storage: {
      storageSizeGB: 32
      autoGrow: 'Enabled'
    }
    backup: {
      backupRetentionDays: postgresBackupRetentionDays
      geoRedundantBackup: 'Disabled'
    }
    highAvailability: { mode: 'Disabled' }
    network: {
      delegatedSubnetResourceId: '${vnet.id}/subnets/postgres'
      privateDnsZoneArmResourceId: postgresDns.id
      publicNetworkAccess: 'Disabled'
    }
  }
  dependsOn: [postgresDnsLink]
}

resource contentDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: 'loomwork_content'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

resource adminDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: postgres
  name: 'loomwork_admin'
  properties: { charset: 'UTF8', collation: 'en_US.utf8' }
}

var postgresHost = postgres.properties.fullyQualifiedDomainName
// Azure's server certificate chains to a public root CA, so node-postgres'
// certificate check under sslmode=require succeeds as well as Prisma's.
var contentDbUrl = 'postgresql://loomwork:${postgresPassword}@${postgresHost}:5432/${contentDb.name}?sslmode=require'
var adminDbUrl = 'postgresql://loomwork:${postgresPassword}@${postgresHost}:5432/${adminDb.name}?sslmode=require'

// ---------------------------------------------------------------------------
// Media storage: public read on blobs (not listing), https only
// ---------------------------------------------------------------------------
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: names.storage
  location: location
  tags: tags
  kind: 'StorageV2'
  sku: { name: 'Standard_LRS' }
  properties: {
    accessTier: 'Hot'
    allowBlobPublicAccess: true
    allowSharedKeyAccess: true // the storage driver uses a connection string
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
  }
}

resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: true, days: 14 }
    containerDeleteRetentionPolicy: { enabled: true, days: 14 }
  }
}

resource mediaContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'media'
  properties: { publicAccess: 'Blob' }
}

var storageConnectionString = 'DefaultEndpointsProtocol=https;AccountName=${storage.name};AccountKey=${storage.listKeys().keys[0].value};EndpointSuffix=${environment().suffixes.storage}'
var mediaPublicUrl = '${storage.properties.primaryEndpoints.blob}${mediaContainer.name}'

// ---------------------------------------------------------------------------
// Registry, identity, Key Vault
// ---------------------------------------------------------------------------
resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: names.registry
  location: location
  tags: tags
  sku: { name: 'Basic' }
  properties: { adminUserEnabled: false }
}

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: names.identity
  location: location
  tags: tags
}

var acrPullRole = '7f951dda-4ed3-4680-a7ca-43fe172d538d'
var keyVaultSecretsUserRole = '4633458b-17de-408a-b874-0445c86b69e6'

resource acrPull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: registry
  name: guid(registry.id, identity.id, acrPullRole)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', acrPullRole)
  }
}

resource keyVault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: names.keyVault
  location: location
  tags: tags
  properties: {
    tenantId: subscription().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    softDeleteRetentionInDays: 7
  }
}

resource kvSecretsUser 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: keyVault
  name: guid(keyVault.id, identity.id, keyVaultSecretsUserRole)
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', keyVaultSecretsUserRole)
  }
}

var valkeyFqdn = '${names.valkey}.internal.${environment_.properties.defaultDomain}'

// Secret names are static (Bicep loops need values known at deployment start)
var secretNames = [
  'better-auth-secret'
  'provisioning-secret'
  'key-encryption-secret'
  'jwt-secret'
  'commerce-secret-key'
  'valkey-password'
  'content-db-url'
  'admin-db-url'
  'redis-url'
  'storage-connection-string'
]

var secretValues = {
  'better-auth-secret': betterAuthSecret
  'provisioning-secret': provisioningSecret
  'key-encryption-secret': keyEncryptionSecret
  'jwt-secret': jwtSecret
  'commerce-secret-key': commerceSecretKey
  'valkey-password': valkeyPassword
  'content-db-url': contentDbUrl
  'admin-db-url': adminDbUrl
  'redis-url': 'redis://:${valkeyPassword}@${valkeyFqdn}:6379'
  'storage-connection-string': storageConnectionString
}

resource kvSecrets 'Microsoft.KeyVault/vaults/secrets@2023-07-01' = [
  for name in secretNames: {
    parent: keyVault
    name: name
    properties: { value: secretValues[name] }
  }
]

// Container Apps secret definition that reads a Key Vault secret
var kvRef = reduce(
  secretNames,
  {},
  (acc, name) =>
    union(acc, {
      '${name}': {
        name: name
        keyVaultUrl: '${keyVault.properties.vaultUri}secrets/${name}'
        identity: identity.id
      }
    })
)

// ---------------------------------------------------------------------------
// Container Apps environment (VNet-integrated, workload profiles)
// ---------------------------------------------------------------------------
resource environment_ 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: names.environment
  location: location
  tags: tags
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
    vnetConfiguration: {
      infrastructureSubnetId: '${vnet.id}/subnets/apps'
      internal: false
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
  }
}

var defaultDomain = environment_.properties.defaultDomain
var adminUrl = empty(adminPublicUrl) ? 'https://${names.admin}.${defaultDomain}' : adminPublicUrl
var apiUrl = empty(apiPublicUrl) ? 'https://${names.gateway}.${defaultDomain}' : apiPublicUrl
// The Admin UI, gateway and bootstrap job reach the API by app name inside the environment
var privateApiUrl = 'http://${names.api}'

var registries = [
  {
    server: registry.properties.loginServer
    identity: identity.id
  }
]

var userIdentity = {
  type: 'UserAssigned'
  userAssignedIdentities: { '${identity.id}': {} }
}

// ---------------------------------------------------------------------------
// Environment variables
// ---------------------------------------------------------------------------
var apiEnv = [
  { name: 'NODE_ENV', value: 'production' }
  { name: 'LOG_LEVEL', value: 'info' }
  { name: 'API_HOST', value: '0.0.0.0' }
  { name: 'API_PORT', value: '3800' }
  { name: 'CORS_ORIGINS', value: adminUrl }
  { name: 'PREVIEW_BASE_URL', value: '${apiUrl}/preview' }
  { name: 'API_PUBLIC_URL', value: apiUrl }
  { name: 'ADMIN_PUBLIC_URL', value: adminUrl }
  // Container Apps ingress + the gateway: two hops before the API (client IPs)
  { name: 'TRUST_PROXY', value: '2' }
  // Legacy /v2/admin/auth login routes stay off; /metrics is 404 unless METRICS_TOKEN is set
  { name: 'LEGACY_ADMIN_AUTH', value: 'false' }
  // 'true' refuses live payment keys (demos); 'true' serves the MCP server at /mcp
  { name: 'COMMERCE_TEST_ONLY', value: 'false' }
  { name: 'MCP_ENABLED', value: 'false' }
  { name: 'STORAGE_DRIVER', value: 'azure' }
  { name: 'AZURE_STORAGE_CONTAINER', value: mediaContainer.name }
  { name: 'AZURE_STORAGE_PUBLIC_URL', value: mediaPublicUrl }
  { name: 'DATABASE_URL', secretRef: 'content-db-url' }
  { name: 'REDIS_URL', secretRef: 'redis-url' }
  { name: 'JWT_SECRET', secretRef: 'jwt-secret' }
  { name: 'PROVISIONING_SECRET', secretRef: 'provisioning-secret' }
  { name: 'COMMERCE_SECRET_KEY', secretRef: 'commerce-secret-key' }
  { name: 'AZURE_STORAGE_CONNECTION_STRING', secretRef: 'storage-connection-string' }
]
var apiSecrets = [
  kvRef['content-db-url']
  kvRef['redis-url']
  kvRef['jwt-secret']
  kvRef['provisioning-secret']
  kvRef['commerce-secret-key']
  kvRef['storage-connection-string']
]

var adminEnv = [
  { name: 'NODE_ENV', value: 'production' }
  { name: 'CMS_API_URL', value: privateApiUrl }
  { name: 'NEXT_PUBLIC_APP_URL', value: adminUrl }
  { name: 'BETTER_AUTH_URL', value: adminUrl }
  { name: 'ADMIN_SIGNUP', value: 'invite' }
  { name: 'EMAIL_PROVIDER', value: 'console' }
  { name: 'ENABLE_GOOGLE_AUTH', value: 'false' }
  { name: 'DATABASE_URL', secretRef: 'admin-db-url' }
  { name: 'BETTER_AUTH_SECRET', secretRef: 'better-auth-secret' }
  { name: 'PROVISIONING_SECRET', secretRef: 'provisioning-secret' }
  { name: 'KEY_ENCRYPTION_SECRET', secretRef: 'key-encryption-secret' }
]
var adminSecrets = [
  kvRef['admin-db-url']
  kvRef['better-auth-secret']
  kvRef['provisioning-secret']
  kvRef['key-encryption-secret']
]

// ---------------------------------------------------------------------------
// Keep deployed images when re-provisioning
// ---------------------------------------------------------------------------
module apiImage 'modules/fetch-container-image.bicep' = {
  name: 'api-image'
  params: { exists: apiExists, name: names.api }
}

module adminImage 'modules/fetch-container-image.bicep' = {
  name: 'admin-image'
  params: { exists: adminExists, name: names.admin }
}

module gatewayImage 'modules/fetch-container-image.bicep' = {
  name: 'gateway-image'
  params: { exists: gatewayExists, name: names.gateway }
}

module workerImage 'modules/fetch-container-image.bicep' = {
  name: 'worker-image'
  params: { exists: workerExists, name: names.worker }
}

// ---------------------------------------------------------------------------
// Valkey (job queues). Cheapest option; Azure Managed Redis is the managed
// alternative (see README). Ephemeral storage: queued jobs are lost if the
// replica restarts.
// ---------------------------------------------------------------------------
resource valkey 'Microsoft.App/containerApps@2024-03-01' = {
  name: names.valkey
  location: location
  tags: tags
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: {
      ingress: {
        external: false
        transport: 'tcp'
        targetPort: 6379
        exposedPort: 6379
      }
      secrets: [kvRef['valkey-password']]
    }
    template: {
      containers: [
        {
          name: 'valkey'
          image: 'docker.io/valkey/valkey:8-alpine'
          command: ['sh', '-c']
          args: ['exec valkey-server --requirepass "$VALKEY_PASSWORD" --maxmemory-policy noeviction --save ""']
          env: [{ name: 'VALKEY_PASSWORD', secretRef: 'valkey-password' }]
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [kvSecretsUser, kvSecrets]
}

// ---------------------------------------------------------------------------
// API (internal ingress only)
// ---------------------------------------------------------------------------
resource api 'Microsoft.App/containerApps@2024-03-01' = {
  name: names.api
  location: location
  tags: union(tags, { 'azd-service-name': 'api' })
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: false
        targetPort: 3800
        transport: 'http'
        allowInsecure: true // plain HTTP inside the environment only
      }
      registries: registries
      secrets: apiSecrets
    }
    template: {
      containers: [
        {
          name: 'api'
          image: apiExists ? apiImage.outputs.containers[0].image : placeholderImage
          env: apiEnv
          resources: { cpu: json('0.5'), memory: '1Gi' }
          probes: apiExists
            ? [
                {
                  type: 'Startup'
                  httpGet: { path: '/health', port: 3800 }
                  periodSeconds: 5
                  failureThreshold: 24
                }
                {
                  type: 'Liveness'
                  httpGet: { path: '/health', port: 3800 }
                  periodSeconds: 30
                }
                {
                  type: 'Readiness'
                  httpGet: { path: '/health/ready', port: 3800 }
                  periodSeconds: 15
                }
              ]
            : []
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 5 }
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

// ---------------------------------------------------------------------------
// Worker (no ingress; uses the api image, set by scripts/postdeploy.sh)
// ---------------------------------------------------------------------------
resource worker 'Microsoft.App/containerApps@2024-03-01' = {
  name: names.worker
  location: location
  tags: tags
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      registries: registries
      secrets: apiSecrets
    }
    template: {
      containers: [
        {
          name: 'worker'
          image: workerExists ? workerImage.outputs.containers[0].image : placeholderImage
          command: workerExists ? ['node', 'dist/jobs/worker.js'] : []
          env: apiEnv
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

// ---------------------------------------------------------------------------
// Admin UI (public)
// ---------------------------------------------------------------------------
resource admin 'Microsoft.App/containerApps@2024-03-01' = {
  name: names.admin
  location: location
  tags: union(tags, { 'azd-service-name': 'admin' })
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 3801
        transport: 'http'
        allowInsecure: false
      }
      registries: registries
      secrets: adminSecrets
    }
    template: {
      containers: [
        {
          name: 'admin'
          image: adminExists ? adminImage.outputs.containers[0].image : placeholderImage
          env: concat(adminEnv, [{ name: 'PORT', value: '3801' }])
          resources: { cpu: json('0.5'), memory: '1Gi' }
          probes: adminExists
            ? [
                {
                  type: 'Startup'
                  httpGet: { path: '/login', port: 3801 }
                  periodSeconds: 5
                  failureThreshold: 24
                }
                {
                  type: 'Liveness'
                  httpGet: { path: '/login', port: 3801 }
                  periodSeconds: 30
                }
              ]
            : []
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 3 }
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

// ---------------------------------------------------------------------------
// Gateway (public delivery API entry point; deploy/gateway)
// ---------------------------------------------------------------------------
resource gateway 'Microsoft.App/containerApps@2024-03-01' = {
  name: names.gateway
  location: location
  tags: union(tags, { 'azd-service-name': 'gateway' })
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8080
        transport: 'http'
        allowInsecure: false
      }
      registries: registries
    }
    template: {
      containers: [
        {
          name: 'gateway'
          image: gatewayExists ? gatewayImage.outputs.containers[0].image : placeholderImage
          env: [
            { name: 'PORT', value: '8080' }
            { name: 'API_UPSTREAM', value: privateApiUrl }
          ]
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 5 }
    }
  }
  dependsOn: [acrPull]
}

// ---------------------------------------------------------------------------
// Jobs (manual trigger; started by scripts/predeploy.sh and postdeploy.sh)
// ---------------------------------------------------------------------------
var jobConfiguration = {
  triggerType: 'Manual'
  replicaTimeout: 900
  replicaRetryLimit: 0
  manualTriggerConfig: { parallelism: 1, replicaCompletionCount: 1 }
  registries: registries
}

resource jobMigrateContent 'Microsoft.App/jobs@2024-03-01' = {
  name: names.jobMigrateContent
  location: location
  tags: tags
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: union(jobConfiguration, { secrets: [kvRef['content-db-url']] })
    template: {
      containers: [
        {
          name: 'migrate-content'
          image: empty(apiMigrateImage) ? placeholderJobImage : apiMigrateImage
          env: [{ name: 'DATABASE_URL', secretRef: 'content-db-url' }]
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

resource jobMigrateAdmin 'Microsoft.App/jobs@2024-03-01' = {
  name: names.jobMigrateAdmin
  location: location
  tags: tags
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: union(jobConfiguration, { secrets: [kvRef['admin-db-url']] })
    template: {
      containers: [
        {
          name: 'migrate-admin'
          image: empty(adminToolsImage) ? placeholderJobImage : adminToolsImage
          // Static, so that `az containerapp job update --image` keeps it
          command: ['node_modules/.bin/prisma', 'migrate', 'deploy', '--config', 'prisma/prisma.config.ts']
          env: [{ name: 'DATABASE_URL', secretRef: 'admin-db-url' }]
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

resource jobBootstrap 'Microsoft.App/jobs@2024-03-01' = {
  name: names.jobBootstrap
  location: location
  tags: tags
  identity: userIdentity
  properties: {
    environmentId: environment_.id
    workloadProfileName: 'Consumption'
    configuration: union(jobConfiguration, { secrets: adminSecrets })
    template: {
      containers: [
        {
          // Default CMD of the tools target: tsx scripts/bootstrap.ts (idempotent)
          name: 'bootstrap'
          image: empty(adminToolsImage) ? placeholderJobImage : adminToolsImage
          env: concat(adminEnv, [
            { name: 'ADMIN_PUBLIC_URL', value: adminUrl }
            { name: 'LOOMWORK_ADMIN_EMAIL', value: adminEmail }
            { name: 'LOOMWORK_DEMO_TENANT', value: 'false' }
          ])
          resources: { cpu: json('0.5'), memory: '1Gi' }
        }
      ]
    }
  }
  dependsOn: [acrPull, kvSecretsUser, kvSecrets]
}

output registryLoginServer string = registry.properties.loginServer
output registryName string = registry.name
output containerAppsEnvironmentName string = environment_.name
output adminUrl string = adminUrl
output apiUrl string = apiUrl
output mediaPublicUrl string = mediaPublicUrl
output apiAppName string = api.name
output workerAppName string = worker.name
output jobMigrateContent string = jobMigrateContent.name
output jobMigrateAdmin string = jobMigrateAdmin.name
output jobBootstrap string = jobBootstrap.name
