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
    let response: Response;
    try {
      response = await fetch(`${__KORA_API_BASE__}/${path}`, {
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
    } catch {
      throw Object.assign(
        new Error(
          'Connexion au serveur interrompue. Vérifiez votre connexion internet et réessayez.',
        ),
        { status: 0 },
      );
    }
    const contentType = response.headers?.get?.('content-type') || '';
    const isJson = contentType.includes('application/json');
    if (
      response.ok &&
      !isJson &&
      (path.startsWith('chat/files/') ||
        /\/file($|\?)/.test(path) ||
        path.includes('/download') ||
        path.includes('/preview') ||
        path.includes('/zip') ||
        path.includes('/docx') ||
        path.includes('/pdf') ||
        path.includes('/export') ||
        contentType.includes('application/pdf') ||
        contentType.includes('application/zip') ||
        contentType.includes('application/octet-stream'))
    )
      return response.blob();
    const data =
      typeof response.json === 'function'
        ? await response.json().catch(async () => ({
            rawText:
              typeof response.text === 'function' ? await response.text().catch(() => '') : '',
          }))
        : {
            rawText:
              typeof response.text === 'function' ? await response.text().catch(() => '') : '',
          };
    if (!response.ok) {
      let friendly = '';
      if (Array.isArray(data?.message)) {
        friendly = data.message.filter(Boolean).join(' · ');
      } else if (typeof data?.message === 'string' && data.message.trim()) {
        friendly = data.message.trim();
      }
      if (/file too large/i.test(friendly) || response.status === 413) {
        friendly =
          'Envoi trop volumineux pour le serveur (limite 100 Mo par fichier / paquet). Compressez en archive ZIP ou envoyez par lots plus petits.';
      } else if (/too many files/i.test(friendly)) {
        friendly = 'Trop de fichiers dans un même envoi (max 50 par paquet).';
      } else if (response.status === 504 || response.status === 502 || response.status === 503) {
        friendly =
          'Le traitement a dépassé le délai serveur ou le serveur redémarre (HTTP ' +
          response.status +
          '). Réessayez dans quelques secondes ou découpez en lots plus petits.';
      } else if (!friendly) {
        friendly = `Erreur serveur (HTTP ${response.status}). Veuillez réessayer.`;
      }
      throw Object.assign(new Error(friendly), {
        status: response.status,
        details: data,
      });
    }
    return data;
  }
}
