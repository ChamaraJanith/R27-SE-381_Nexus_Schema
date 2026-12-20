/**
 * Reusable drag-and-drop dataset uploader for Offline Dump ingestion mode.
 * Streams files to FastAPI with live progress, SHA-256 verification badge,
 * recent uploads history from `nexus_metadata`, and a manual path fallback.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    deleteUploadedDataset,
    listUploadedDatasets,
    uploadDatasetWithProgress,
    type UploadedDataset,
} from '../lib/uploadsApi';

const DEFAULT_ALLOWED_EXTS = ['.sql', '.json', '.jsonl', '.csv'];
const MAX_UPLOAD_BYTES = 200 * 1024 * 1024; // 200 MiB (matches backend cap)

interface DatasetUploaderProps {
    sourceLabel: string;
    acceptedExts?: string[];
    value: string;
    onSelectPath: (storedPath: string, meta: UploadedDataset | null) => void;
    onUploadingChange?: (isUploading: boolean) => void;
}

function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getExt(name: string): string {
    const idx = name.lastIndexOf('.');
    return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

export const DatasetUploader: React.FC<DatasetUploaderProps> = ({
    sourceLabel,
    acceptedExts = DEFAULT_ALLOWED_EXTS,
    value,
    onSelectPath,
    onUploadingChange,
}) => {
    const fileInputRef = useRef<HTMLInputElement | null>(null);
    const abortRef = useRef<(() => void) | null>(null);
    const onUploadingChangeRef = useRef(onUploadingChange);

    useEffect(() => {
        onUploadingChangeRef.current = onUploadingChange;
    }, [onUploadingChange]);

    const normalizedExts = useMemo(
        () => acceptedExts.map((ext) => ext.toLowerCase()),
        [acceptedExts]
    );

    const [isDragging, setIsDragging] = useState(false);
    const [isUploading, setIsUploading] = useState(false);
    const [progress, setProgress] = useState(0);
    const [activeFileName, setActiveFileName] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [info, setInfo] = useState<string | null>(null);
    const [copiedHash, setCopiedHash] = useState(false);

    const [selectedMeta, setSelectedMeta] = useState<UploadedDataset | null>(null);
    const [recentUploads, setRecentUploads] = useState<UploadedDataset[]>([]);
    const [loadingRecent, setLoadingRecent] = useState(false);
    const [manualMode, setManualMode] = useState(false);

    const fetchRecent = useCallback(async () => {
        setLoadingRecent(true);
        try {
            const data = await listUploadedDatasets();
            setRecentUploads(data);
        } catch {
            setRecentUploads([]);
        } finally {
            setLoadingRecent(false);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;
        const load = async () => {
            if (!cancelled) {
                await fetchRecent();
            }
        };
        void load();
        return () => {
            cancelled = true;
            abortRef.current?.();
        };
    }, [fetchRecent]);

    useEffect(() => {
        onUploadingChangeRef.current?.(isUploading);
    }, [isUploading]);

    const validateFile = (file: File): string | null => {
        const ext = getExt(file.name);
        if (!normalizedExts.includes(ext)) {
            return `Unsupported file type '${ext || 'none'}' for ${sourceLabel}. Allowed: ${normalizedExts.join(', ')}`;
        }
        if (file.size === 0) {
            return 'Uploaded file is empty.';
        }
        if (file.size > MAX_UPLOAD_BYTES) {
            return `File exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MiB upload limit.`;
        }
        return null;
    };

    const startUpload = async (file: File) => {
        setError(null);
        setInfo(null);

        const validationError = validateFile(file);
        if (validationError) {
            setError(validationError);
            return;
        }

        setIsUploading(true);
        setProgress(0);
        setActiveFileName(file.name);

        const { promise, abort } = uploadDatasetWithProgress(file, setProgress);
        abortRef.current = abort;

        try {
            const uploaded = await promise;
            setSelectedMeta(uploaded);
            onSelectPath(uploaded.stored_path, uploaded);
            setInfo('Saved & verified in nexus_metadata (uploaded_datasets).');
            await fetchRecent();
        } catch (err) {
            if (err instanceof Error && err.message === 'UPLOAD_ABORTED') {
                setInfo('Upload cancelled.');
            } else {
                setError(err instanceof Error ? err.message : 'Upload failed.');
            }
        } finally {
            abortRef.current = null;
            setIsUploading(false);
            setProgress(0);
            setActiveFileName('');
            if (fileInputRef.current) fileInputRef.current.value = '';
        }
    };

    const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        if (isUploading) return;
        const file = e.dataTransfer.files?.[0];
        if (file) void startUpload(file);
    };

    const handleDelete = async (item: UploadedDataset) => {
        setError(null);
        try {
            await deleteUploadedDataset(item.upload_id);
            if (selectedMeta?.upload_id === item.upload_id || value === item.stored_path) {
                setSelectedMeta(null);
                onSelectPath('', null);
            }
            await fetchRecent();
        } catch (err) {
            setError(err instanceof Error ? err.message : 'Delete failed.');
        }
    };

    const copyHash = async (sha256: string) => {
        try {
            await navigator.clipboard.writeText(sha256);
            setCopiedHash(true);
            setTimeout(() => setCopiedHash(false), 1500);
        } catch {
            // Clipboard API may be blocked in non-HTTPS contexts.
        }
    };

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Source ({sourceLabel}) Dump File
                </label>
                <button
                    type="button"
                    onClick={() => setManualMode((m) => !m)}
                    className="text-[11px] font-medium text-blue-600 hover:text-blue-500 dark:text-cyan-400 dark:hover:text-cyan-300 transition cursor-pointer"
                >
                    {manualMode ? 'Switch to File Uploader' : 'Enter path manually'}
                </button>
            </div>

            {manualMode ? (
                <input
                    type="text"
                    value={value}
                    onChange={(e) => {
                        setSelectedMeta(null);
                        onSelectPath(e.target.value, null);
                    }}
                    placeholder="e.g. C:\...\backend\data\dumps\nexus_banking_5000_offline_dirty.sql"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950/80 px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-500 dark:focus:border-cyan-500 focus:outline-none"
                />
            ) : (
                <>
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept={normalizedExts.join(',')}
                        className="hidden"
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void startUpload(file);
                        }}
                    />

                    <div
                        role="button"
                        tabIndex={0}
                        onClick={() => !isUploading && fileInputRef.current?.click()}
                        onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && !isUploading) {
                                e.preventDefault();
                                fileInputRef.current?.click();
                            }
                        }}
                        onDragOver={(e) => {
                            e.preventDefault();
                            if (!isUploading) setIsDragging(true);
                        }}
                        onDragLeave={() => setIsDragging(false)}
                        onDrop={handleDrop}
                        className={`cursor-pointer rounded-xl border-2 border-dashed p-5 text-center transition ${
                            isDragging
                                ? 'border-blue-500 bg-blue-500/10 dark:border-cyan-400 dark:bg-cyan-500/10'
                                : 'border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-950/60 hover:border-blue-400 dark:hover:border-cyan-500/60 hover:bg-blue-50/40 dark:hover:bg-slate-900/60'
                        }`}
                    >
                        {isUploading ? (
                            <div className="space-y-2.5" onClick={(e) => e.stopPropagation()}>
                                <div className="flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
                                    <span className="truncate font-medium">
                                        Uploading {activeFileName}
                                    </span>
                                    <span className="ml-2 font-mono text-blue-600 dark:text-cyan-400">
                                        {progress}%
                                    </span>
                                </div>
                                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                    <div
                                        className="h-full rounded-full bg-blue-500 dark:bg-cyan-400 transition-all duration-150"
                                        style={{ width: `${progress}%` }}
                                    />
                                </div>
                                <button
                                    type="button"
                                    onClick={() => abortRef.current?.()}
                                    className="rounded-md border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 hover:border-rose-400 hover:text-rose-500 dark:hover:text-rose-300 cursor-pointer"
                                >
                                    Cancel Upload
                                </button>
                            </div>
                        ) : (
                            <div className="flex flex-col items-center gap-1.5">
                                <svg
                                    className="h-7 w-7 text-blue-500 dark:text-cyan-400"
                                    fill="none"
                                    viewBox="0 0 24 24"
                                    strokeWidth={1.6}
                                    stroke="currentColor"
                                    aria-hidden="true"
                                >
                                    <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z"
                                    />
                                </svg>
                                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                                    Drag &amp; drop dump file here, or{' '}
                                    <span className="text-blue-600 dark:text-cyan-400 underline">
                                        browse
                                    </span>
                                </p>
                                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Supported: {normalizedExts.join(', ')} · Max 200 MiB · Chunked
                                    streaming + SHA-256
                                </p>
                            </div>
                        )}
                    </div>

                    {selectedMeta && (
                        <div className="rounded-lg border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/20 p-3 text-xs">
                            <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-2">
                                        <span className="inline-block h-2 w-2 rounded-full bg-emerald-500 dark:bg-emerald-400 shrink-0" />
                                        <span className="truncate font-semibold text-emerald-800 dark:text-emerald-200">
                                            {selectedMeta.original_filename}
                                        </span>
                                        <span className="text-slate-500 dark:text-slate-400 shrink-0">
                                            ({formatBytes(selectedMeta.size_bytes)})
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                                        <span className="font-mono">
                                            SHA-256: {selectedMeta.sha256.slice(0, 16)}…
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => void copyHash(selectedMeta.sha256)}
                                            className="text-blue-600 hover:text-blue-500 dark:text-cyan-400 dark:hover:text-cyan-300 cursor-pointer"
                                        >
                                            {copiedHash ? 'Copied!' : 'Copy full hash'}
                                        </button>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => {
                                        setSelectedMeta(null);
                                        onSelectPath('', null);
                                    }}
                                    className="text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-300 cursor-pointer"
                                >
                                    Clear
                                </button>
                            </div>
                        </div>
                    )}

                    {error && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                            {error}
                        </div>
                    )}
                    {info && !error && (
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                            {info}
                        </div>
                    )}

                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white/70 dark:bg-slate-950/40 p-2.5">
                        <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Recent Uploads ({recentUploads.length})</span>
                            <button
                                type="button"
                                onClick={() => void fetchRecent()}
                                className="text-blue-600 hover:text-blue-500 dark:text-cyan-400 dark:hover:text-cyan-300 cursor-pointer"
                            >
                                {loadingRecent ? 'Refreshing…' : 'Refresh'}
                            </button>
                        </div>
                        {recentUploads.length === 0 ? (
                            <p className="text-[11px] text-slate-500">
                                No saved datasets yet. Upload a file above to stage it.
                            </p>
                        ) : (
                            <div className="max-h-36 space-y-1.5 overflow-y-auto pr-1">
                                {recentUploads.map((item) => {
                                    const isActive = value === item.stored_path;
                                    const extAllowed = normalizedExts.includes(
                                        item.extension.toLowerCase()
                                    );
                                    return (
                                        <div
                                            key={item.upload_id}
                                            className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-xs ${
                                                isActive
                                                    ? 'border-blue-500/60 bg-blue-500/10 dark:border-cyan-500/60 dark:bg-cyan-500/10'
                                                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60'
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                disabled={!item.file_exists || !extAllowed}
                                                onClick={() => {
                                                    setSelectedMeta(item);
                                                    onSelectPath(item.stored_path, item);
                                                    setError(null);
                                                }}
                                                className="min-w-0 flex-1 text-left disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
                                            >
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                                        {item.original_filename}
                                                    </span>
                                                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                                        {formatBytes(item.size_bytes)}
                                                    </span>
                                                    {!item.file_exists && (
                                                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-700 dark:text-amber-300">
                                                            Not on this PC
                                                        </span>
                                                    )}
                                                    {item.file_exists && !extAllowed && (
                                                        <span className="rounded bg-slate-200 dark:bg-slate-700/70 px-1.5 py-0.5 text-[10px] text-slate-700 dark:text-slate-300">
                                                            {item.extension}
                                                        </span>
                                                    )}
                                                </div>
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => void handleDelete(item)}
                                                className="text-[11px] text-slate-500 hover:text-rose-500 dark:hover:text-rose-400 cursor-pointer"
                                                title="Delete upload"
                                            >
                                                Delete
                                            </button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
};
