// Returns the containers of an existing Container App, so that re-running
// `azd provision` keeps the image azd deployed instead of the placeholder.
param exists bool
param name string

resource existingApp 'Microsoft.App/containerApps@2024-03-01' existing = if (exists) {
  name: name
}

#disable-next-line BCP318
output containers array = exists ? existingApp.properties.template.containers : []
