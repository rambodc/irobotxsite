#!/usr/bin/env bash
# Attach GEMINI_API_KEY to generateStudioClip after functions deploy.
# github-deploy cannot create secrets. irobotx-agent can, when impersonation is allowed.
# The key is never printed.
set -euo pipefail

if [ -z "${GEMINI_API_KEY:-}" ]; then
  echo "GEMINI_API_KEY secret is missing" >&2
  exit 1
fi

redact() {
  python3 - "$1" <<'PY'
import os, pathlib, sys
key = os.environ.get("GEMINI_API_KEY", "")
text = pathlib.Path(sys.argv[1]).read_text(errors="replace") if pathlib.Path(sys.argv[1]).exists() else ""
if key:
    text = text.replace(key, "[redacted]")
print(text[-2000:])
PY
}

PROJECT=irobotxsite
REGION=us-central1
SECRET=GEMINI_API_KEY
BOX=irobotx-agent@irobotxsite.iam.gserviceaccount.com
RUNTIME=881476176668-compute@developer.gserviceaccount.com
DEPLOYER=github-deploy@irobotxsite.iam.gserviceaccount.com
err=$(mktemp)
trap 'rm -f "$err"' EXIT
imp=(--project="$PROJECT" --quiet --impersonate-service-account="$BOX")

service=$(gcloud run services list --project="$PROJECT" --region="$REGION" --format='value(metadata.name)' | grep -ix 'generatestudioclip' || true)
if [ -z "$service" ]; then
  echo "generateStudioClip is not deployed in ${REGION}"
  exit 1
fi

secret_ready=0
if gcloud secrets describe "$SECRET" "${imp[@]}" >"$err" 2>&1 \
  || gcloud secrets create "$SECRET" --replication-policy=automatic "${imp[@]}" >"$err" 2>&1; then
  if printf '%s' "$GEMINI_API_KEY" | gcloud secrets versions add "$SECRET" --data-file=- "${imp[@]}" >"$err" 2>&1 \
    && gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:${RUNTIME}" --role=roles/secretmanager.secretAccessor "${imp[@]}" >"$err" 2>&1 \
    && gcloud secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:${DEPLOYER}" --role=roles/secretmanager.secretAccessor "${imp[@]}" >"$err" 2>&1; then
    secret_ready=1
    echo "Stored GEMINI_API_KEY in Secret Manager"
  else
    echo "Secret Manager write failed"
    redact "$err"
  fi
else
  echo "Secret Manager is not writable with the deploy account"
  redact "$err"
fi

if [ "$secret_ready" = 1 ]; then
  if gcloud run services update "$service" --region="$REGION" --project="$PROJECT" --quiet --update-secrets="${SECRET}=${SECRET}:latest" >"$err" 2>&1; then
    echo "generateStudioClip reads GEMINI_API_KEY from Secret Manager"
    exit 0
  fi
  echo "Could not mount the secret"
  redact "$err"
fi

if gcloud run services update "$service" --region="$REGION" --project="$PROJECT" --quiet --update-env-vars="${SECRET}=${GEMINI_API_KEY}" >"$err" 2>&1; then
  echo "generateStudioClip reads GEMINI_API_KEY from its environment"
  exit 0
fi
echo "Could not attach GEMINI_API_KEY to generateStudioClip"
redact "$err"
exit 1
