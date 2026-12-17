#!/bin/sh
# shellcheck source-path=SCRIPTDIR
# azd predeploy hook: before the apps get new images, build the migration
# images in Azure Container Registry (az acr build, no local Docker), point the
# migration jobs at them and migrate both databases.
set -eu
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh
require_az

: "${AZURE_RESOURCE_GROUP:?run azd provision first}"
: "${AZURE_CONTAINER_REGISTRY_NAME:?run azd provision first}"
: "${AZURE_CONTAINER_REGISTRY_ENDPOINT:?run azd provision first}"
: "${LOOMWORK_JOB_MIGRATE_CONTENT:?run azd provision first}"
: "${LOOMWORK_JOB_MIGRATE_ADMIN:?run azd provision first}"
: "${LOOMWORK_JOB_BOOTSTRAP:?run azd provision first}"

repo_root="$(cd ../../.. && pwd)"
tag="$(date -u +%Y%m%d%H%M%S)"
migrate_image="$AZURE_CONTAINER_REGISTRY_ENDPOINT/loomwork/api-migrate:$tag"
tools_image="$AZURE_CONTAINER_REGISTRY_ENDPOINT/loomwork/admin-tools:$tag"

echo "[loomwork] building $migrate_image"
az acr build --registry "$AZURE_CONTAINER_REGISTRY_NAME" --image "loomwork/api-migrate:$tag" \
  --file "$repo_root/api/Dockerfile" --target migrate "$repo_root" --only-show-errors >/dev/null
echo "[loomwork] building $tools_image"
az acr build --registry "$AZURE_CONTAINER_REGISTRY_NAME" --image "loomwork/admin-tools:$tag" \
  --file "$repo_root/admin/Dockerfile" --target tools "$repo_root" --only-show-errors >/dev/null

for job in "$LOOMWORK_JOB_MIGRATE_CONTENT:$migrate_image" "$LOOMWORK_JOB_MIGRATE_ADMIN:$tools_image" \
  "$LOOMWORK_JOB_BOOTSTRAP:$tools_image"; do
  name="${job%%:*}"
  image="${job#*:}"
  az containerapp job update --name "$name" --resource-group "$AZURE_RESOURCE_GROUP" \
    --image "$image" --only-show-errors >/dev/null
done

# Keep the images on the next `azd provision`
azd env set LOOMWORK_API_MIGRATE_IMAGE "$migrate_image" >/dev/null
azd env set LOOMWORK_ADMIN_TOOLS_IMAGE "$tools_image" >/dev/null

run_job "$LOOMWORK_JOB_MIGRATE_CONTENT" migrate-content
run_job "$LOOMWORK_JOB_MIGRATE_ADMIN" migrate-admin
