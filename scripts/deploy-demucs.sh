#!/usr/bin/env bash
# Build the Demucs image and deploy it as a private Cloud Run GPU service.
# github-deploy has a narrow role set. On a permission or quota failure this
# prints the commands to grant access and stops. It does not try another account.
set -euo pipefail

PROJECT=irobotxsite
REGION=us-central1
SERVICE=studio-demucs
REPO=studio
IMAGE="${REGION}-docker.pkg.dev/${PROJECT}/${REPO}/demucs:latest"
STAGING_BUCKET="${PROJECT}-build-source"
STAGING="gs://${STAGING_BUCKET}/demucs"
RUNTIME=881476176668-compute@developer.gserviceaccount.com
DEPLOYER=github-deploy@irobotxsite.iam.gserviceaccount.com

err=$(mktemp)
trap 'rm -f "$err"' EXIT

blocked() {
  echo "DEMUCS_SETUP_BLOCKED"
  echo "$1"
  echo
  echo "Grant these to ${DEPLOYER} on project ${PROJECT}, then rerun the production workflow:"
  echo "  roles/serviceusage.serviceUsageAdmin    # enable run, artifactregistry, cloudbuild"
  echo "  roles/artifactregistry.admin            # create the studio Docker repository"
  echo "  roles/cloudbuild.builds.editor          # submit the image build"
  echo "  roles/storage.admin                     # upload the build context"
  echo "  roles/run.admin                         # deploy the GPU service and its invoker binding"
  echo "  roles/iam.serviceAccountUser            # on ${RUNTIME}"
  echo
  echo "The Cloud Build service account also needs roles/artifactregistry.writer so the build can push."
  echo "Find it with: gcloud builds get-default-service-account --project=${PROJECT}"
  echo
  echo "Commands:"
  cat <<EOF
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com --project=${PROJECT}

gcloud projects add-iam-policy-binding ${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/serviceusage.serviceUsageAdmin
gcloud projects add-iam-policy-binding ${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/artifactregistry.admin
gcloud projects add-iam-policy-binding ${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/cloudbuild.builds.editor
gcloud projects add-iam-policy-binding ${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/storage.admin
gcloud projects add-iam-policy-binding ${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/run.admin
gcloud iam service-accounts add-iam-policy-binding ${RUNTIME} \\
  --project=${PROJECT} \\
  --member=serviceAccount:${DEPLOYER} \\
  --role=roles/iam.serviceAccountUser

gcloud artifacts repositories create ${REPO} \\
  --repository-format=docker --location=${REGION} --project=${PROJECT}

gcloud builds submit services/demucs --project=${PROJECT} --region=${REGION} --tag=${IMAGE}

gcloud run deploy ${SERVICE} \\
  --project=${PROJECT} --region=${REGION} --image=${IMAGE} \\
  --no-allow-unauthenticated --min-instances=0 --max-instances=1 --concurrency=1 \\
  --cpu=4 --memory=16Gi --gpu=1 --gpu-type=nvidia-l4 --no-gpu-zonal-redundancy \\
  --no-cpu-throttling --timeout=900 --port=8080 \\
  --startup-probe=tcpSocket.port=8080,timeoutSeconds=1,periodSeconds=10,failureThreshold=60

gcloud run services add-iam-policy-binding ${SERVICE} \\
  --project=${PROJECT} --region=${REGION} \\
  --member=serviceAccount:${RUNTIME} --role=roles/run.invoker
gcloud run services add-iam-policy-binding ${SERVICE} \\
  --project=${PROJECT} --region=${REGION} \\
  --member=serviceAccount:${DEPLOYER} --role=roles/run.invoker
EOF
  echo
  echo "L4 quota: the first Cloud Run L4 deploy in a region is supposed to grant 3 GPUs with zonal redundancy off."
  echo "If the error is quota, request Cloud Run NVIDIA L4 GPUs (zonal redundancy off) in ${REGION}:"
  echo "  https://console.cloud.google.com/iam-admin/quotas?project=${PROJECT}"
  if [ -s "$err" ]; then
    echo
    echo "Last command output:"
    tail -n 40 "$err"
  fi
  exit 1
}

run() {
  set +e
  "$@" 2>&1 | tee "$err"
  local status=${PIPESTATUS[0]}
  set -e
  if [ "$status" -ne 0 ]; then
    if grep -Eqi "PERMISSION_DENIED|permission|Quota|quota|SERVICE_DISABLED|not been used|API has not been|requires" "$err"; then
      blocked "The deploy account could not finish the Demucs service."
    fi
    echo "Command failed: $*"
    exit 1
  fi
}

# github-deploy cannot run Cloud Build. When the service already exists (built and deployed from the box),
# leave it alone. Set DEMUCS_REBUILD=1 to force a rebuild.
if [ "${DEMUCS_REBUILD:-}" != "1" ] && gcloud run services describe "$SERVICE" --region="$REGION" --project="$PROJECT" >/dev/null 2>&1; then
  echo "${SERVICE} already exists; skipping the image build and deploy"
  if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "skipped=true" >> "$GITHUB_OUTPUT"; fi
  exit 0
fi

echo "Enabling Cloud Run, Artifact Registry, and Cloud Build"
run gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com --project="$PROJECT"

if ! gcloud artifacts repositories describe "$REPO" --location="$REGION" --project="$PROJECT" >"$err" 2>&1; then
  echo "Creating the Artifact Registry repository"
  run gcloud artifacts repositories create "$REPO" \
    --repository-format=docker --location="$REGION" --project="$PROJECT" \
    --description="Pulse Studio images"
fi

echo "Preparing a Cloud Build staging bucket the deploy account can write"
if ! gcloud storage buckets describe "gs://${STAGING_BUCKET}" --project="$PROJECT" >"$err" 2>&1; then
  echo "Creating ${STAGING_BUCKET}"
  set +e
  gcloud storage buckets create "gs://${STAGING_BUCKET}" \
    --location="$REGION" --project="$PROJECT" --uniform-bucket-level-access >"$err" 2>&1
  status=$?
  set -e
  cat "$err"
  if [ "$status" -ne 0 ]; then
    if grep -Eqi "already exists|ALREADY_EXISTS" "$err"; then
      echo "Staging bucket already exists"
    else
      blocked "The deploy account could not create gs://${STAGING_BUCKET}."
    fi
  fi
fi

echo "Letting Cloud Build read the staging bucket"
# The deploy account cannot edit bucket IAM. An owner or irobotx-agent grants this once when the bucket is created.
if ! gcloud storage buckets add-iam-policy-binding "gs://${STAGING_BUCKET}" \
  --project="$PROJECT" \
  --member="serviceAccount:${RUNTIME}" \
  --role=roles/storage.objectAdmin >"$err" 2>&1; then
  echo "Could not edit bucket IAM; assuming the binding already exists"
  tail -n 3 "$err"
fi

echo "Building the Demucs image"
run gcloud builds submit services/demucs \
  --project="$PROJECT" --region="$REGION" --tag="$IMAGE" \
  --timeout=3600s --disk-size=100 \
  --gcs-source-staging-dir="${STAGING}"

echo "Deploying ${SERVICE} with an NVIDIA L4"
run gcloud run deploy "$SERVICE" \
  --project="$PROJECT" --region="$REGION" --image="$IMAGE" \
  --no-allow-unauthenticated --min-instances=0 --max-instances=1 --concurrency=1 \
  --cpu=4 --memory=16Gi --gpu=1 --gpu-type=nvidia-l4 --no-gpu-zonal-redundancy \
  --no-cpu-throttling --timeout=900 --port=8080 \
  --startup-probe="tcpSocket.port=8080,timeoutSeconds=1,periodSeconds=10,failureThreshold=60" \
  --quiet

echo "Allowing the functions runtime and the deploy account to call it"
run gcloud run services add-iam-policy-binding "$SERVICE" \
  --project="$PROJECT" --region="$REGION" \
  --member="serviceAccount:${RUNTIME}" --role=roles/run.invoker
run gcloud run services add-iam-policy-binding "$SERVICE" \
  --project="$PROJECT" --region="$REGION" \
  --member="serviceAccount:${DEPLOYER}" --role=roles/run.invoker

echo "Demucs service is private and scaled to zero"
