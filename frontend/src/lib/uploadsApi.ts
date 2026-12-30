/**
 * Client API helpers for streaming offline dataset uploads to FastAPI
 * (`/api/v1/uploads`), tracking upload progress, listing staged files,
 * and deleting both database metadata and on-disk upload folders.
 */

/** Metadata record persisted in `nexus_metadata.uploaded_datasets`. */
export interface UploadedDataset {
    upload_id: string;
    original_filename: string;
    stored_filename: string;
    extension: string;
    stored_path: string;
    size_bytes: number;
    sha256: string;
    created_at: string;
    file_exists: boolean;
}

/**
 * Normalize `VITE_API_BASE_URL` so the uploads endpoint never duplicates `/api/v1`
 * regardless of whether the env value includes the prefix or not.
 */
const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(
    /\/+$/,
    ''
);
const API_ORIGIN = RAW_API_BASE.replace(/\/api\/v1$/i, '');
const UPLOADS_ENDPOINT = `${API_ORIGIN}/api/v1/uploads`;

/** Safely extract a readable `detail` message from a FastAPI error JSON payload. */
function parseErrorMessage(rawText: string, fallback: string): string {
    try {
        const parsed = JSON.parse(rawText) as { detail?: unknown };
        if (typeof parsed?.detail === 'string' && parsed.detail.trim()) {
            return parsed.detail;
        }
    } catch {
        // Ignore non-JSON error bodies and keep the fallback message.
    }
    return fallback;
}

/**
 * Streams a file via `XMLHttpRequest` multipart/form-data so the UI can report
 * live upload percentage and abort in-flight transfers cleanly.
 */
export function uploadDatasetWithProgress(
    file: File,
    onProgress: (percent: number) => void
): { promise: Promise<UploadedDataset>; abort: () => void } {
    const xhr = new XMLHttpRequest();

    const promise = new Promise<UploadedDataset>((resolve, reject) => {
        xhr.open('POST', UPLOADS_ENDPOINT);

        xhr.upload.onprogress = (event) => {
            if (event.lengthComputable && event.total > 0) {
                onProgress(Math.round((event.loaded / event.total) * 100));
            }
        };

        xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
                try {
                    resolve(JSON.parse(xhr.responseText) as UploadedDataset);
                } catch {
                    reject(new Error('Invalid JSON response from server.'));
                }
                return;
            }

            reject(
                new Error(parseErrorMessage(xhr.responseText, `Upload failed (HTTP ${xhr.status}).`))
            );
        };

        xhr.onerror = () => {
            reject(new Error('Network error. Ensure the FastAPI backend (port 8000) is running.'));
        };

        xhr.onabort = () => {
            reject(new Error('UPLOAD_ABORTED'));
        };

        const formData = new FormData();
        // Field name must match FastAPI parameter `file: UploadFile = File(...)`.
        formData.append('file', file);
        // Do NOT set Content-Type manually; the browser injects the multipart boundary.
        xhr.send(formData);
    });

    return { promise, abort: () => xhr.abort() };
}

/** Retrieves all uploaded dataset records ordered newest-first. */
export async function listUploadedDatasets(): Promise<UploadedDataset[]> {
    const res = await fetch(UPLOADS_ENDPOINT);
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(parseErrorMessage(text, `Failed to fetch uploads (HTTP ${res.status}).`));
    }
    return (await res.json()) as UploadedDataset[];
}

/** Deletes the metadata record in `nexus_metadata` and its local upload folder. */
export async function deleteUploadedDataset(uploadId: string): Promise<void> {
    const res = await fetch(`${UPLOADS_ENDPOINT}/${encodeURIComponent(uploadId)}`, {
        method: 'DELETE',
    });
    if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(parseErrorMessage(text, `Delete failed (HTTP ${res.status}).`));
    }
}
