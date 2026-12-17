// Loomwork on Azure: Container Apps + PostgreSQL Flexible Server + Blob Storage.
// Deployed with the Azure Developer CLI (azd up), see ../README.md.
targetScope = 'subscription'

@minLength(1)
@maxLength(40)
@description('azd environment name; used for the resource group name and the resource token')
param environmentName string

@minLength(1)
@description('Azure region for every resource')
param location string

@description('Email of the first super admin (bootstrap job)')
param adminEmail string

// Generated once by scripts/preprovision.sh and kept in the azd environment
@secure()
param betterAuthSecret string
@secure()
param provisioningSecret string
@secure()
@description('Never change after the first deploy: stored API keys become unreadable')
param keyEncryptionSecret string
@secure()
param jwtSecret string
@secure()
@description('Never change after the first deploy: stored payment provider credentials become unreadable')
param commerceSecretKey string
@secure()
param postgresPassword string
@secure()
param valkeyPassword string

@description('Optional custom domain URL for the Admin UI, e.g. https://cms.example.com')
param adminPublicUrl string = ''

@description('Optional custom domain URL for the delivery API, e.g. https://api.example.com')
param apiPublicUrl string = ''

@description('PostgreSQL Flexible Server SKU')
param postgresSkuName string = 'Standard_B1ms'

@allowed(['Burstable', 'GeneralPurpose', 'MemoryOptimized'])
param postgresSkuTier string = 'Burstable'

@description('Days of automated PostgreSQL backups (7-35)')
@minValue(7)
@maxValue(35)
param postgresBackupRetentionDays int = 7

// Set by azd once a service has been deployed, so re-provisioning keeps its image
param apiExists bool = false
param adminExists bool = false
param gatewayExists bool = false
// Set by scripts/postdeploy.sh
param workerExists bool = false
// Set by scripts/predeploy.sh (images of the migration / tools targets)
param apiMigrateImage string = ''
param adminToolsImage string = ''

var resourceToken = toLower(uniqueString(subscription().id, environmentName, location))
var tags = {
  'azd-env-name': environmentName
  application: 'loomwork'
}

resource rg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: 'rg-${environmentName}'
  location: location
  tags: tags
}

module resources 'resources.bicep' = {
  name: 'loomwork-resources'
  scope: rg
  params: {
    location: location
    tags: tags
    resourceToken: resourceToken
    adminEmail: adminEmail
    betterAuthSecret: betterAuthSecret
    provisioningSecret: provisioningSecret
    keyEncryptionSecret: keyEncryptionSecret
    jwtSecret: jwtSecret
    commerceSecretKey: commerceSecretKey
    postgresPassword: postgresPassword
    valkeyPassword: valkeyPassword
    adminPublicUrl: adminPublicUrl
    apiPublicUrl: apiPublicUrl
    postgresSkuName: postgresSkuName
    postgresSkuTier: postgresSkuTier
    postgresBackupRetentionDays: postgresBackupRetentionDays
    apiExists: apiExists
    adminExists: adminExists
    gatewayExists: gatewayExists
    workerExists: workerExists
    apiMigrateImage: apiMigrateImage
    adminToolsImage: adminToolsImage
  }
}

// azd reads these into the environment (.azure/<env>/.env); hooks use them too
output AZURE_LOCATION string = location
output AZURE_RESOURCE_GROUP string = rg.name
output AZURE_CONTAINER_REGISTRY_ENDPOINT string = resources.outputs.registryLoginServer
output AZURE_CONTAINER_REGISTRY_NAME string = resources.outputs.registryName
output AZURE_CONTAINER_APPS_ENVIRONMENT_NAME string = resources.outputs.containerAppsEnvironmentName
output ADMIN_PUBLIC_URL string = resources.outputs.adminUrl
output API_PUBLIC_URL string = resources.outputs.apiUrl
output MEDIA_PUBLIC_URL string = resources.outputs.mediaPublicUrl
output LOOMWORK_WORKER_APP string = resources.outputs.workerAppName
output LOOMWORK_API_APP string = resources.outputs.apiAppName
output LOOMWORK_JOB_MIGRATE_CONTENT string = resources.outputs.jobMigrateContent
output LOOMWORK_JOB_MIGRATE_ADMIN string = resources.outputs.jobMigrateAdmin
output LOOMWORK_JOB_BOOTSTRAP string = resources.outputs.jobBootstrap
