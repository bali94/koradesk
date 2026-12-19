import { Injectable } from '@angular/core';
declare const __KORA_API_BASE__: string;
@Injectable({
  providedIn: 'root',
})
export class ApiClient {
  async request(
    path: string,
    organisationId: string,
    method = 'GET',
    body?: unknown,
  ): Promise<any> {
    const multipart = body instanceof FormData;
    const response = await fetch(`${__KORA_API_BASE__}/${path}`, {
      method,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        ...(multipart
          ? {}
          : {
              'Content-Type': 'application/json',
            }),
        ...(organisationId
          ? {
              'X-Organisation-Id': organisationId,
            }
          : {}),
      },
      ...(body === undefined
        ? {}
        : {
            body: multipart ? body : JSON.stringify(body),
          }),
    });
    const contentType = response.headers?.get?.('content-type') || '';
    const isJson = contentType.includes('application/json');
    if (
      response.ok &&
      !isJson &&
      (path.startsWith('chat/files/') ||
        /\/file($|\?)/.test(path) ||
        path.includes('/download') ||
        path.includes('/docx') ||
        path.includes('/pdf') ||
        path.includes('/export') ||
        contentType.includes('application/pdf') ||
        contentType.includes('application/octet-stream'))
    )
      return response.blob();
    const data = await response.json().catch(() => ({
      message: 'Réponse du serveur indisponible',
    }));
    if (!response.ok) {
      throw Object.assign(
        new Error(typeof data.message === 'string' ? data.message : 'Opération refusée'),
        {
          status: response.status,
        },
      );
    }
    return data;
  }
}
