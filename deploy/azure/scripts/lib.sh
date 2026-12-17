#!/bin/sh
# Helpers shared by the azd hooks. Sourced, not executed.

# azd_get KEY -> value from the azd environment, or empty
azd_get() {
  azd env get-value "$1" 2>/dev/null | grep -v '^ERROR' || true
}

require_az() {
  if ! command -v az >/dev/null 2>&1; then
    echo "The Azure CLI (az) is required by the Loomwork hooks: https://aka.ms/azure-cli" >&2
    exit 1
  fi
  if ! az account show >/dev/null 2>&1; then
    echo "Sign in to the Azure CLI too (the hooks use it): az login" >&2
    exit 1
  fi
  az extension add --name containerapp --upgrade --only-show-errors >/dev/null 2>&1 || true
}

# run_job NAME -> start a Container Apps job and wait until it finishes
run_job() {
  job="$1"
  echo "[loomwork] starting job $job"
  execution=$(az containerapp job start --name "$job" --resource-group "$AZURE_RESOURCE_GROUP" --query name -o tsv)
  status=""
  i=0
  while [ $i -lt 120 ]; do # up to 20 minutes
    status=$(az containerapp job execution show --name "$job" --resource-group "$AZURE_RESOURCE_GROUP" \
      --job-execution-name "$execution" --query properties.status -o tsv 2>/dev/null || true)
    case "$status" in
      Succeeded) echo "[loomwork] job $job succeeded ($execution)"; return 0 ;;
      Failed | Stopped | Degraded)
        echo "[loomwork] job $job $status ($execution). Logs:" >&2
        echo "  az containerapp job logs show -n $job -g $AZURE_RESOURCE_GROUP --execution $execution --container ${2:-$job}" >&2
        return 1
        ;;
    esac
    i=$((i + 1))
    sleep 10
  done
  echo "[loomwork] timed out waiting for $job ($execution, last status: $status)" >&2
  return 1
}
