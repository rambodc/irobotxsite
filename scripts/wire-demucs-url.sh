#!/usr/bin/env bash
# Point splitStudioClip at the private Demucs service. The URL is not a secret.
set -euo pipefail

PROJECT=irobotxsite
REGION=us-central1
err=$(mktemp)
trap 'rm -f "$err"' EXIT

if ! URL=$(gcloud run services describe studio-demucs --region="$REGION" --project="$PROJECT" --format='value(status.url)' 2>"$err"); then
  echo "studio-demucs is not deployed; splitStudioClip stays unconfigured"
  exit 0
fi
if [ -z "$URL" ]; then
  echo "studio-demucs has no URL yet"
  exit 0
fi

service=$(gcloud run services list --project="$PROJECT" --region="$REGION" --format='value(metadata.name)' | grep -ix 'splitstudioclip' || true)
if [ -z "$service" ]; then
  echo "splitStudioClip is not deployed yet"
  exit 0
fi

if ! gcloud run services update "$service" --region="$REGION" --project="$PROJECT" --quiet --update-env-vars="STUDIO_DEMUCS_URL=${URL}" >"$err" 2>&1; then
  echo "Could not set STUDIO_DEMUCS_URL on splitStudioClip"
  tail -n 20 "$err"
  exit 1
fi
echo "splitStudioClip calls ${URL}"
