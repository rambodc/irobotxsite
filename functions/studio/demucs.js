import { STEM_NAMES, demucsOrigin, wavDuration } from "./stems.js";

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function identityToken(audience, fetchImpl = fetch) {
  const endpoint = `http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience=${encodeURIComponent(audience)}&format=full`;
  const response = await fetchImpl(endpoint, { headers: { "Metadata-Flavor": "Google" } });
  if (!response.ok) {
    const error = new Error("identity-token");
    error.status = response.status;
    throw error;
  }
  const token = (await response.text()).trim();
  if (!token) throw new Error("identity-token");
  return token;
}

async function readJob(response) {
  let body = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const jobId = typeof body?.jobId === "string" ? body.jobId : "";
  const names = Array.isArray(body?.stems) ? body.stems : [];
  if (!JOB_ID.test(jobId) || STEM_NAMES.some((name) => !names.includes(name))) return null;
  return jobId;
}

/** One authenticated split. Stems come back one at a time so a response stays under Cloud Run's limit. */
export async function splitWithDemucs({ origin, audio, token, fetchImpl = fetch, timeoutMs = 840000, fetchTimeoutMs = 20000 }) {
  const root = demucsOrigin(origin);
  if (!root) return { kind: "unconfigured", status: 0 };
  const headers = { Authorization: `Bearer ${token}` };
  let split;
  try {
    split = await fetchImpl(`${root}/split`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/octet-stream" },
      body: audio,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { kind: timedOut ? "timeout" : "unavailable", status: 0 };
  }
  if (split.status === 401 || split.status === 403) return { kind: "auth", status: split.status };
  if (!split.ok) return { kind: split.status === 400 ? "rejected" : "unavailable", status: split.status };
  const jobId = await readJob(split);
  if (!jobId) return { kind: "unavailable", status: split.status };
  const stems = [];
  try {
    for (const name of STEM_NAMES) {
      const response = await fetchImpl(`${root}/jobs/${jobId}/${name}`, {
        headers,
        signal: AbortSignal.timeout(fetchTimeoutMs),
      });
      if (!response.ok) return { kind: "unavailable", status: response.status };
      const bytes = Buffer.from(await response.arrayBuffer());
      const duration = wavDuration(bytes);
      if (duration == null || bytes.length > 12_000_000) return { kind: "unavailable", status: response.status };
      stems.push({ name, bytes, duration });
    }
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return { kind: timedOut ? "timeout" : "unavailable", status: 0 };
  } finally {
    await fetchImpl(`${root}/jobs/${jobId}`, { method: "DELETE", headers }).catch(() => undefined);
  }
  return { kind: "stems", stems };
}
