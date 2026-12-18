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
    if (response.ok && (path.startsWith('chat/files/') || path.includes('/file')))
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
