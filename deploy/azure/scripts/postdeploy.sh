#!/bin/sh
# shellcheck source-path=SCRIPTDIR
# azd postdeploy hook: run the worker on the API image azd just deployed, then
# run the first-run bootstrap once (it is idempotent, but only the first run
# prints the generated password).
set -eu
cd "$(dirname "$0")"
# shellcheck source=lib.sh
. ./lib.sh
require_az

: "${AZURE_RESOURCE_GROUP:?run azd provision first}"
: "${LOOMWORK_API_APP:?run azd provision first}"
: "${LOOMWORK_WORKER_APP:?run azd provision first}"
: "${LOOMWORK_JOB_BOOTSTRAP:?run azd provision first}"

api_image=$(az containerapp show --name "$LOOMWORK_API_APP" --resource-group "$AZURE_RESOURCE_GROUP" \
  --query "properties.template.containers[0].image" -o tsv)
echo "[loomwork] worker -> $api_image"
az containerapp update --name "$LOOMWORK_WORKER_APP" --resource-group "$AZURE_RESOURCE_GROUP" \
  --image "$api_image" --command node dist/jobs/worker.js --only-show-errors >/dev/null
azd env set LOOMWORK_WORKER_EXISTS true >/dev/null

if [ "$(azd_get LOOMWORK_BOOTSTRAPPED)" != "true" ]; then
  run_job "$LOOMWORK_JOB_BOOTSTRAP" bootstrap
  azd env set LOOMWORK_BOOTSTRAPPED true >/dev/null
  echo ""
  echo "[loomwork] The first super admin's password is in the bootstrap job's log:"
  echo "  az containerapp job logs show -n $LOOMWORK_JOB_BOOTSTRAP -g $AZURE_RESOURCE_GROUP --container bootstrap"
  echo "  (or Log Analytics: ContainerAppConsoleLogs_CL | where ContainerJobName_s == '$LOOMWORK_JOB_BOOTSTRAP')"
fi

echo ""
echo "[loomwork] Admin UI:     ${ADMIN_PUBLIC_URL:-}"
echo "[loomwork] Delivery API: ${API_PUBLIC_URL:-}"
