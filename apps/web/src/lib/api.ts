import type { ErrorCode } from '@thumbdesk/shared';

/** An error the API returned as `{ error: { code, message } }`, or a network failure. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK' | 'UNKNOWN',
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  get isNetwork(): boolean {
    return this.code === 'NETWORK';
  }
}

const NETWORK_MESSAGE = 'Mất kết nối tới máy chủ. Kiểm tra mạng rồi thử lại.';

async function readBody<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!response.ok) {
    const error = (body as { error?: { code?: string; message?: string } } | null)?.error;
    // No error body on a 5xx: the web server could not reach the API (it is starting or restarting).
    const fallback = response.status >= 500 ? 'ThumbDesk đang khởi động lại. Bạn chờ vài giây rồi thử lại.' : `Máy chủ trả lỗi ${response.status}.`;
    throw new ApiError((error?.code as ErrorCode | undefined) ?? 'UNKNOWN', error?.message ?? fallback, response.status);
  }
  return (body as { data: T }).data;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK', NETWORK_MESSAGE, 0);
  }
  return readBody<T>(response);
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

export function fileUrl(fileId: string): string {
  return `/api/files/${fileId}`;
}

/**
 * Sends raw bytes (no multipart) and reports progress. Used for source images, idea
 * reference images and the browser-made export artefacts.
 */
export function uploadBinary<T>(path: string, data: Blob, onProgress?: (fraction: number) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api${path}`);
    xhr.setRequestHeader('content-type', data.type || 'application/octet-stream');
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress?.(event.loaded / event.total);
    };
    xhr.onerror = () => reject(new ApiError('NETWORK', NETWORK_MESSAGE, 0));
    xhr.onload = () => {
      const response = new Response(xhr.responseText || null, { status: xhr.status });
      readBody<T>(response).then(resolve, reject);
    };
    xhr.send(data);
  });
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error) return error.message;
  return 'Đã có lỗi không rõ nguyên nhân.';
}
