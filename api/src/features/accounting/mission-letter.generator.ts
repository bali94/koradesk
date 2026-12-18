import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');

export type LogoAsset = {
  data: Buffer;
  mime_type: string;
} | null;

export const DEFAULT_GENERAL_CONDITIONS_TEXT = `Domaine d’application
Les présentes conditions sont applicables aux conventions portant sur les missions conclues entre le professionnel de l’expertise comptable et son client ou adhérent.

Définition de la mission
Les travaux incombant au professionnel de l’expertise comptable sont détaillés dans la lettre de mission et ses annexes et sont strictement limités à son contenu. Toute mission ou prestation complémentaire devra faire l’objet d’une information préalable du client ou de l’adhérent afin que celui-ci soit en mesure de manifester son accord.

Durée de la mission
Les missions sont confiées pour une durée d’une année. Elles sont renouvelables chaque année par tacite reconduction, sauf dénonciation par lettre recommandée avec accusé de réception, ou par acte extrajudiciaire, trois mois avant la date de clôture de l’exercice.
Le client ou l’adhérent ne peut interrompre la mission en cours qu’après en avoir informé le professionnel de l’expertise comptable, par lettre recommandée avec accusé de réception, un mois avant la date d’effet de la rupture et sous réserve de lui régler les honoraires dus pour les travaux déjà effectués, augmentés d’une indemnité égale à 25 % des honoraires convenus pour l’exercice en cours.
En cas de manquement à ses obligations ou de faute grave de l’une des parties, l’autre partie a la faculté de mettre fin à la mission sans délai, par lettre recommandée avec accusé de réception.
Lorsque la mission est suspendue pour cause de force majeure, les délais de remise des travaux seront prolongés pour une durée égale à celle de la suspension.

Obligations du professionnel de l’expertise comptable
Le professionnel de l’expertise comptable, à la fin du contrat ou à tout autre moment indiqué, a l’obligation de restituer à {{CLIENT}} tout document, logiciel, fichier électronique, bien ou matériel mis à sa disposition pour l’exécution du présent contrat.
{{CABINET}} ne pourra ni céder ce contrat, ni sous-traiter n’importe laquelle des composantes de la mission sans l’approbation de {{CLIENT}}.

Secret professionnel
Le professionnel de l’expertise comptable est tenu :
- Au secret professionnel dans les conditions prévues à l’article 383 du code pénal ivoirien,
- À une obligation de discrétion, distincte de l’obligation précédente, quant aux informations recueillies et à la diffusion des documents qu’il a établis. Les documents établis par le professionnel de l’expertise comptable seront en conséquence adressés au client, à l’exclusion de tout envoi direct à un tiers (sauf instruction spécifique de la part du client, exception faite des transmissions aux administrations fiscales et sociales).

Obligations du client
Le client ou l’adhérent s’interdit tout acte portant atteinte à l’indépendance du professionnel de l’expertise comptable ou de ses collaborateurs. Ceci s’applique particulièrement aux offres faites à des collaborateurs d’exécuter des missions pour leur propre compte ou de devenir salarié du client ou de l’adhérent.
Le client s’engage à fournir au professionnel de l’expertise comptable, préalablement au commencement de la mission, les informations et documents d’identification requis et indispensables à la réalisation de ses missions.

Durée – Renouvellement
Le présent Contrat est conclu pour une durée d’une (01) année qui commence à courir à compter du {{DATE}}.
Le présent Contrat est renouvelable par tacite reconduction pour une nouvelle période d’une année sauf dénonciation par l’une ou l’autre des Parties adressée trois (03) mois avant l’expiration de chaque période annuelle par lettre recommandée avec accusé de réception ou par tout moyen laissant trace écrite.

Date de prise d’effet
Le présent Contrat prend effet à compter de sa date de signature par toutes les Parties.

Action résolutoire
En cas de non-respect par l’une des Parties des obligations qui lui incombent, la présente Convention sera résiliée de plein droit et sans formalités judiciaires ainsi que sans préjudice de tous dommages et intérêts si bon semble à la Partie lésée.
Dans ce cas, la Partie qui entend invoquer la présente clause devra adresser à la Partie défaillante, par lettre recommandée avec accusé de réception ou par tout moyen laissant trace écrite, une mise en demeure d’avoir à exécuter l’obligation qui lui incombe.
En cas d’inaction par la Partie défaillante dans un délai d’un (01) mois à compter de la date de réception de la mise en demeure, l’autre Partie pourra poursuivre si bon lui semble la résolution de la présente Convention.

Force Majeure
La force majeure s’entend de tout évènement imprévisible et insurmontable empêchant l’une ou l’autre des Parties d’exécuter son obligation.
En cas de force majeure, la Partie qui entend s’en prévaloir doit en informer l’autre par lettre recommandée avec accusé de réception ou par tous moyens laissant trace écrite, au plus tard cinq (05) jours suivant la survenance de ladite force majeure.
En cas de persistance de la force majeure pendant une durée d’un (01) mois, le présent Contrat sera résolu de plein droit et sans formalités judiciaires.

Valeur du Contrat
Le présent Contrat n’est pas un Contrat de Travail mais un Contrat de Prestation de Services. Il a été librement conclu par les Parties. Il tient lieu de Loi entre les Parties et celles-ci s’engagent à en exécuter les termes de bonne foi.

Règlement de différends – Attribution de Juridiction
En cas de différends nés de l’interprétation ou de l’exécution du présent Contrat, les Parties conviennent de privilégier la voie d’un règlement amiable.
Dans ce cas, la Partie la plus diligente devra adresser à l’autre Partie par lettre recommandée avec accusé de réception ou par tout moyen laissant trace écrite, une invitation pour le règlement amiable du litige.
En cas de silence par l’autre Partie dans un délai d’un (01) mois, l’autre Partie pourra constater l’échec du règlement amiable. Dans ce cas, les Parties conviennent que seul le Tribunal d’Abidjan sera compétent pour connaître du litige les opposant.

Droit applicable
La présente Convention est régie par les dispositions de l’Acte Uniforme portant Droit Commercial Général du Traité OHADA et le droit ivoirien.

Élection de domicile
Les Parties, pour les présentes et leurs suites, font élection de domicile en leur siège social respectif tel qu’indiqué ci-dessus. Toute notification, pour être valable, devra être faite à ladite adresse sociale.

Acceptation des conditions générales d’intervention
Le client reconnaît avoir reçu, pris connaissance et accepté les présentes conditions générales d’intervention.`;

export function numberToFrenchWords(num: number): string {
  const n = Math.max(0, Math.round(num || 0));
  if (n === 0) return 'Zéro Franc CFA';

  const units = [
    '', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
    'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf',
  ];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

  const under100 = (x: number): string => {
    if (x < 20) return units[x];
    const t = Math.floor(x / 10);
    const u = x % 10;
    if (t === 7 || t === 9) {
      const rem = u + 10;
      return `${tens[t]}${t === 7 && u === 1 ? ' et ' : '-'}${units[rem]}`;
    }
    if (u === 0) return t === 8 ? 'quatre-vingts' : tens[t];
    if (u === 1 && t !== 8) return `${tens[t]} et un`;
    return `${tens[t]}-${units[u]}`;
  };

  const under1000 = (x: number): string => {
    const h = Math.floor(x / 100);
    const r = x % 100;
    if (h === 0) return under100(r);
    const hPart = h === 1 ? 'cent' : `${units[h]} cent${r === 0 ? 's' : ''}`;
    return r === 0 ? hPart : `${hPart} ${under100(r)}`;
  };

  const parts: string[] = [];
  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const rest = n % 1000;

  if (billions > 0) parts.push(`${under1000(billions)} milliard${billions > 1 ? 's' : ''}`);
  if (millions > 0) parts.push(`${under1000(millions)} million${millions > 1 ? 's' : ''}`);
  if (thousands > 0) parts.push(thousands === 1 ? 'mille' : `${under1000(thousands)} mille`);
  if (rest > 0) parts.push(under1000(rest));

  const phrase = parts.join(' ').trim();
  return phrase.charAt(0).toUpperCase() + phrase.slice(1) + ' Francs CFA';
}

function formatFcfa(n: number): string {
  return Math.round(n || 0)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export function normalizeBrandHex(raw?: string | null): string {
  const clean = String(raw || '').trim().replace(/^#/, '').toUpperCase();
  if (/^[0-9A-F]{6}$/.test(clean)) return clean;
  if (/^[0-9A-F]{3}$/.test(clean)) {
    return clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  return '0369A1';
}

function getLogoInfo(logo?: LogoAsset): {
  buffer: Buffer;
  type: 'png' | 'jpg';
  width: number;
  height: number;
} | null {
  if (!logo || !logo.data || !Buffer.isBuffer(logo.data) || logo.data.length < 24) return null;
  const mime = (logo.mime_type || '').toLowerCase();
  const buf = logo.data;

  if (
    mime === 'image/png' ||
    (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47)
  ) {
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w > 0 && h > 0 && w < 10000 && h < 10000) {
      return { buffer: buf, type: 'png', width: w, height: h };
    }
    return { buffer: buf, type: 'png', width: 240, height: 90 };
  }

  if (mime === 'image/jpeg' || mime === 'image/jpg' || (buf[0] === 0xff && buf[1] === 0xd8)) {
    let offset = 2;
    let width = 240;
    let height = 90;
    while (offset + 8 < buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      const len = buf.readUInt16BE(offset + 2);
      if (marker === 0xc0 || marker === 0xc2) {
        height = buf.readUInt16BE(offset + 5);
        width = buf.readUInt16BE(offset + 7);
        break;
      }
      if (len < 2) break;
      offset += 2 + len;
    }
    return { buffer: buf, type: 'jpg', width: width || 240, height: height || 90 };
  }

  return null;
}

function fitDimensions(
  w: number,
  h: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  const ratio = Math.min(maxW / Math.max(1, w), maxH / Math.max(1, h), 1);
  return {
    width: Math.max(20, Math.round(w * ratio)),
    height: Math.max(14, Math.round(h * ratio)),
  };
}

function parseGeneralConditions(
  raw: string | null | undefined,
  cabinetName: string,
  clientFull: string,
  formattedDate: string,
): Array<{ title: string; paragraphs: string[] }> {
  const source = (raw && raw.trim() ? raw : DEFAULT_GENERAL_CONDITIONS_TEXT)
    .replace(/\{\{CABINET\}\}/g, cabinetName)
    .replace(/\{\{CLIENT\}\}/g, clientFull)
    .replace(/\{\{DATE\}\}/g, formattedDate)
    .replace(/\r/g, '');

  const blocks = source
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  const clauses: Array<{ title: string; paragraphs: string[] }> = [];
  for (const block of blocks) {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) continue;
    if (lines.length === 1) {
      if (clauses.length > 0 && lines[0].length > 85) {
        clauses[clauses.length - 1].paragraphs.push(lines[0]);
      } else {
        clauses.push({ title: lines[0], paragraphs: [] });
      }
    } else {
      clauses.push({ title: lines[0], paragraphs: lines.slice(1) });
    }
  }
  return clauses;
}

function getLetterMeta(letter: any) {
  const cabinetName = String(letter.cabinet_name || 'CABINET D’EXPERTISE COMPTABLE').trim();
  const cabinetNetwork = String(letter.cabinet_network || '').trim();
  const brandHex = normalizeBrandHex(letter.brand_color);
  const clientName = String(letter.client_name || '').trim();
  const clientFull = `${clientName}${letter.legal_form ? ' ' + letter.legal_form : ''}`.trim();
  const clientSubtitle = String(letter.client_subtitle || '').trim();
  const directorName = String(letter.director_name || '').trim();
  const directorTitle = String(letter.director_title || 'Président Directeur Général').trim();
  const signatoryName = String(letter.signatory_name || '').trim();
  const signatoryTitle = String(letter.signatory_title || '').trim();
  const signatoryRef = String(letter.signatory_ref || '').trim();
  const dateObj = letter.effective_date ? new Date(letter.effective_date) : new Date();
  const validDate = isNaN(dateObj.getTime()) ? new Date() : dateObj;
  const formattedDate = validDate.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const monthYearRaw = validDate.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  const monthYear = monthYearRaw.charAt(0).toUpperCase() + monthYearRaw.slice(1);
  const missions: Array<{ label: string; monthly: number; annual: number }> = Array.isArray(
    letter.missions,
  )
    ? letter.missions
    : [];
  const totalAnnual =
    Number(letter.total_annual) || missions.reduce((sum, m) => sum + (Number(m.annual) || 0), 0);
  const totalWords = numberToFrenchWords(totalAnnual);
  const clauses = parseGeneralConditions(
    letter.general_conditions,
    cabinetName,
    clientFull,
    formattedDate,
  );
  const acceptanceRef = signatoryRef || `LM/${letter.reference}`;

  return {
    cabinetName,
    cabinetNetwork,
    brandHex,
    clientName,
    clientFull,
    clientSubtitle,
    directorName,
    directorTitle,
    signatoryName,
    signatoryTitle,
    signatoryRef,
    formattedDate,
    monthYear,
    missions,
    totalAnnual,
    totalWords,
    clauses,
    acceptanceRef,
  };
}

function parseBulletItem(rawLine: string): { lead: string | null; rest: string } {
  const clean = String(rawLine || '')
    .trim()
    .replace(/^[•\-\*▪◦–—]+\s*/, '')
    .trim();
  const colonIdx = clean.indexOf(':');
  if (colonIdx > 1 && colonIdx <= 70) {
    const lead = clean.slice(0, colonIdx).trim();
    const rest = clean.slice(colonIdx + 1).trim();
    if (lead && rest) return { lead, rest };
  }
  return { lead: null, rest: clean };
}

function buildDocxBulletList(rawText: string): Paragraph[] {
  return String(rawText || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const { lead, rest } = parseBulletItem(l);
      return new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 80 },
        children: lead
          ? [
              new TextRun({ text: `${lead} : `, bold: true, size: 20 }),
              new TextRun({ text: rest, size: 20 }),
            ]
          : [new TextRun({ text: rest, size: 20 })],
      });
    });
}

/* =====================================================================
 * 1. EXPORT WORD (.DOCX) — FIDÈLE AU MODÈLE DE LETTRE DE MISSION
 * ===================================================================== */
export async function buildMissionLetterDocx(
  letter: any,
  logo?: LogoAsset,
): Promise<Buffer> {
  const meta = getLetterMeta(letter);
  const logoInfo = getLogoInfo(logo);
  const coverLogoDim = logoInfo ? fitDimensions(logoInfo.width, logoInfo.height, 190, 78) : null;
  const headerLogoDim = logoInfo ? fitDimensions(logoInfo.width, logoInfo.height, 84, 30) : null;

  const sectionBanner = (title: string) =>
    new Paragraph({
      spacing: { before: 240, after: 120 },
      shading: { type: ShadingType.CLEAR, fill: meta.brandHex, color: 'auto' },
      children: [
        new TextRun({
          text: `  ${title.toUpperCase()}  `,
          bold: true,
          color: 'FFFFFF',
          size: 21,
          font: 'Calibri',
        }),
      ],
    });

  const tableColWidths = [5568, 2016, 2016]; // 9600 DXA total (A4 width 11906 - 2*1153 margins)
  const cellMargins = { top: 100, bottom: 100, left: 140, right: 140 };

  const missionRows = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ['Rubriques', 'Mensuel', 'Annuel'].map(
        (head, idx) =>
          new TableCell({
            shading: { type: ShadingType.CLEAR, fill: '0F172A', color: 'auto' },
            width: { size: tableColWidths[idx], type: WidthType.DXA },
            margins: cellMargins,
            children: [
              new Paragraph({
                alignment: idx === 0 ? AlignmentType.LEFT : AlignmentType.RIGHT,
                spacing: { before: 40, after: 40 },
                children: [new TextRun({ text: head, bold: true, color: 'FFFFFF', size: 20 })],
              }),
            ],
          }),
      ),
    }),
    ...meta.missions.map(
      (m) =>
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: tableColWidths[0], type: WidthType.DXA },
              margins: cellMargins,
              children: [
                new Paragraph({
                  spacing: { before: 40, after: 40 },
                  children: [new TextRun({ text: m.label, size: 20 })],
                }),
              ],
            }),
            new TableCell({
              width: { size: tableColWidths[1], type: WidthType.DXA },
              margins: cellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 40, after: 40 },
                  children: [
                    new TextRun({
                      text: Number(m.monthly) > 0 ? formatFcfa(Number(m.monthly)) : '',
                      size: 20,
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: tableColWidths[2], type: WidthType.DXA },
              margins: cellMargins,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { before: 40, after: 40 },
                  children: [new TextRun({ text: formatFcfa(Number(m.annual)), size: 20 })],
                }),
              ],
            }),
          ],
        }),
    ),
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: tableColWidths[0], type: WidthType.DXA },
          margins: cellMargins,
          shading: { type: ShadingType.CLEAR, fill: 'E0F2FE', color: 'auto' },
          children: [
            new Paragraph({
              spacing: { before: 50, after: 50 },
              children: [new TextRun({ text: 'TOTAL', bold: true, size: 21 })],
            }),
          ],
        }),
        new TableCell({
          width: { size: tableColWidths[1], type: WidthType.DXA },
          margins: cellMargins,
          shading: { type: ShadingType.CLEAR, fill: 'E0F2FE', color: 'auto' },
          children: [new Paragraph({ children: [new TextRun({ text: '' })] })],
        }),
        new TableCell({
          width: { size: tableColWidths[2], type: WidthType.DXA },
          margins: cellMargins,
          shading: { type: ShadingType.CLEAR, fill: 'E0F2FE', color: 'auto' },
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 50, after: 50 },
              children: [
                new TextRun({
                  text: formatFcfa(meta.totalAnnual),
                  bold: true,
                  size: 21,
                  color: meta.brandHex,
                }),
              ],
            }),
          ],
        }),
      ],
    }),
  ];

  // Cover Page — faithful to original (logo, Lettre de Mission N°, Pour :, Client, optional subtitle, Month Year)
  const coverChildren: Paragraph[] = [];
  if (logoInfo && coverLogoDim) {
    coverChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 480, after: 420 },
        children: [
          new ImageRun({
            data: logoInfo.buffer,
            type: logoInfo.type,
            transformation: coverLogoDim,
          }),
        ],
      }),
    );
  } else {
    coverChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 720, after: 360 },
        children: [
          new TextRun({
            text: meta.cabinetName.toUpperCase(),
            bold: true,
            size: 32,
            color: meta.brandHex,
          }),
        ],
      }),
    );
  }

  coverChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 420, after: 220 },
      shading: { type: ShadingType.CLEAR, fill: meta.brandHex, color: 'auto' },
      children: [
        new TextRun({
          text: `  Lettre de Mission N° ${letter.reference}  `,
          bold: true,
          color: 'FFFFFF',
          size: 36,
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 340, after: 100 },
      children: [new TextRun({ text: 'Pour :', italics: true, size: 22, color: '64748B' })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: meta.clientFull,
          bold: true,
          size: 34,
          color: '0F172A',
        }),
      ],
    }),
  );

  if (meta.clientSubtitle) {
    coverChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 200 },
        children: [
          new TextRun({
            text: meta.clientSubtitle,
            italics: true,
            size: 22,
            color: '334155',
          }),
        ],
      }),
    );
  }

  coverChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 1200 },
      children: [
        new TextRun({
          text: meta.monthYear,
          bold: true,
          size: 24,
          color: meta.brandHex,
        }),
      ],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  );

  const defaultHeaderChildren: Paragraph[] = [
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [
        ...(logoInfo && headerLogoDim
          ? [
              new ImageRun({
                data: logoInfo.buffer,
                type: logoInfo.type,
                transformation: headerLogoDim,
              }),
              new TextRun({ text: '    ', size: 18 }),
            ]
          : []),
        new TextRun({
          text: `LETTRE DE MISSION N° ${letter.reference}`,
          bold: true,
          color: meta.brandHex,
          size: 18,
        }),
      ],
    }),
  ];

  const footerText = `${meta.cabinetName}${meta.cabinetNetwork ? ' — ' + meta.cabinetNetwork : ''}`;

  const doc = new Document({
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            size: { width: 11906, height: 16838 }, // A4 exact in DXA
            margin: { top: 1134, bottom: 1134, left: 1153, right: 1153 },
          },
        },
        headers: {
          first: new Header({ children: [new Paragraph({ children: [] })] }),
          default: new Header({ children: defaultHeaderChildren }),
        },
        footers: {
          first: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: footerText, size: 16, color: '64748B' })],
              }),
            ],
          }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({ text: `${footerText}   |   Page `, size: 16, color: '64748B' }),
                  new TextRun({ children: [PageNumber.CURRENT], size: 16, color: '64748B' }),
                  new TextRun({ text: '/', size: 16, color: '64748B' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 16, color: '64748B' }),
                ],
              }),
            ],
          }),
        },
        children: [
          ...coverChildren,

          // Letter Body — exact structure of original document
          new Paragraph({
            spacing: { after: 180 },
            children: [new TextRun({ text: `Abidjan, le ${meta.formattedDate}`, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [new TextRun({ text: 'À l’attention de :', bold: true, size: 21 })],
          }),
          ...(meta.directorName
            ? [
                new Paragraph({
                  children: [new TextRun({ text: meta.directorName, bold: true, size: 21 })],
                }),
              ]
            : []),
          new Paragraph({
            children: [new TextRun({ text: meta.directorTitle, bold: true, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [new TextRun({ text: meta.clientFull, bold: true, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({ text: 'Objet : ', bold: true, size: 21 }),
              new TextRun({
                text: 'Lettre de mission pour la mise en œuvre d’une mission de tenue comptable, d’établissement des déclarations fiscales et sociales et d’élaboration d’états financiers.',
                italics: true,
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [new TextRun({ text: 'Monsieur,', size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: 'Vous avez bien voulu nous consulter en qualité de professionnel de l’expertise comptable et de la paie pour vous assister dans la gestion comptable, fiscale et sociale suivie de l’élaboration des états financiers de votre entreprise et nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier cette mission.',
                size: 21,
              }),
            ],
          }),

          // I. VOTRE ENTREPRISE (only content provided, no extra invented lines)
          ...(letter.activity_description || letter.client_address
            ? [
                sectionBanner('VOTRE ENTREPRISE'),
                ...(letter.activity_description
                  ? String(letter.activity_description)
                      .split('\n')
                      .filter((l: string) => l.trim())
                      .map(
                        (l: string) =>
                          new Paragraph({
                            spacing: { after: 100 },
                            children: [new TextRun({ text: l.trim(), size: 21 })],
                          }),
                      )
                  : []),
                ...(letter.client_address
                  ? [
                      new Paragraph({
                        spacing: { after: 120 },
                        children: [
                          new TextRun({
                            text: `Le siège de ${meta.clientName} est basé à ${String(letter.client_address).trim()}.`,
                            size: 21,
                          }),
                        ],
                      }),
                    ]
                  : []),
              ]
            : []),

          // II. PERIMETRES D'INTERVENTION
          sectionBanner('NOTRE COMPRÉHENSION DE VOS ATTENTES ET LA DÉFINITION DES PÉRIMÈTRES D’INTERVENTION'),
          new Paragraph({
            spacing: { after: 120 },
            children: [
              new TextRun({
                text: 'Selon notre compréhension de vos attentes, nous vous prions de bien vouloir trouver dans ce qui suit notre offre technique et financière fixant les différents périmètres d’intervention et les modalités financières. Nous vous confirmons par ailleurs notre disponibilité à échanger avec vous sur les termes de la présente lettre de mission.',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'Notre périmètre d’intervention portant sur les travaux comptables, fiscaux et sociaux limités aux déclarations est décliné comme suit :',
                size: 21,
              }),
            ],
          }),
          ...meta.missions.map(
            (m) =>
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 60 },
                children: [new TextRun({ text: m.label, size: 21 })],
              }),
          ),
          ...(letter.specificities
            ? [
                new Paragraph({
                  spacing: { before: 160, after: 80 },
                  children: [
                    new TextRun({
                      text: 'Spécificités sectorielles',
                      bold: true,
                      size: 22,
                      color: meta.brandHex,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 80 },
                  children: [
                    new TextRun({
                      text: 'Au regard de la spécificité de votre secteur d’activité, nous mettrons un accent particulier sur les aspects suivants :',
                      size: 20,
                    }),
                  ],
                }),
                ...buildDocxBulletList(String(letter.specificities)),
              ]
            : []),
          ...(letter.internal_controls
            ? [
                new Paragraph({
                  spacing: { before: 160, after: 80 },
                  children: [
                    new TextRun({
                      text: `Obligations de contrôle interne et responsabilité de ${meta.clientName}`,
                      bold: true,
                      size: 22,
                      color: meta.brandHex,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 80 },
                  children: [
                    new TextRun({
                      text: `Face au risque fiscal élevé en Côte d’Ivoire et notamment dans le secteur, il est impératif que ${meta.clientName} s’assure de disposer des pièces justificatives suivantes :`,
                      size: 20,
                    }),
                  ],
                }),
                ...buildDocxBulletList(String(letter.internal_controls)),
                new Paragraph({
                  spacing: { before: 60, after: 100 },
                  children: [
                    new TextRun({
                      text: 'Le cabinet se décharge de toute réintégration fiscale si ces pièces font défaut ou ne sont pas conformes aux dispositions.',
                      italics: true,
                      size: 20,
                    }),
                  ],
                }),
              ]
            : []),

          // III. CALENDRIER ET HONORAIRES
          sectionBanner('CALENDRIER DE COLLABORATION ET HONORAIRES'),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({ text: 'Fréquence des livrables : ', bold: true, size: 20 }),
              new TextRun({
                text: `Date limite de remise des pièces par ${meta.clientName} avant le 5 de chaque mois pour la TVA due le 15 ou le 20 selon la classification DGI.`,
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({ text: 'Modalités financières : ', bold: true, size: 20 }),
              new TextRun({
                text: 'Montant des honoraires mensuels, frais de dossier pour l’établissement du bilan et conditions de révision du contrat.',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: 'Nos honoraires pour l’ensemble des missions ci-dessus mentionnées :',
                bold: true,
                size: 20,
              }),
            ],
          }),
          new Table({
            width: { size: 9600, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: tableColWidths,
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
              insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'E2E8F0' },
            },
            rows: missionRows,
          }),
          new Paragraph({
            spacing: { before: 160, after: 160 },
            children: [
              new TextRun({
                text: `Forfait annuel de ${meta.totalWords}.`,
                bold: true,
                size: 21,
                color: '0F172A',
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'Nous vous prions de bien vouloir nous retourner un exemplaire du présent contrat revêtu de votre signature, accompagné de ses annexes paraphées.',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: 'Un calendrier de nos interventions, précisant nos intervenants, vous sera adressé dès l’acceptation par vos soins de cette mission ainsi qu’une liste des documents à mettre à notre disposition.',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: 'Vous remerciant de la confiance que vous nous témoignez, nous vous prions d’agréer, Monsieur, l’expression de nos sentiments distingués.',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 200 },
            alignment: AlignmentType.RIGHT,
            children: [
              new TextRun({
                text: meta.cabinetName.toUpperCase(),
                bold: true,
                size: 21,
                color: meta.brandHex,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [new TextRun({ text: '________________', size: 20, color: '94A3B8' })],
          }),
          ...(meta.signatoryName
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 40 },
                  children: [new TextRun({ text: meta.signatoryName, bold: true, size: 20 })],
                }),
              ]
            : []),
          ...(meta.signatoryTitle
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 40 },
                  children: [
                    new TextRun({ text: meta.signatoryTitle, italics: true, size: 19, color: '475569' }),
                  ],
                }),
              ]
            : []),
          ...(meta.signatoryRef
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 100 },
                  children: [new TextRun({ text: meta.signatoryRef, size: 18, color: '64748B' })],
                }),
              ]
            : []),

          // CONDITIONS GÉNÉRALES on fresh page
          new Paragraph({ children: [new PageBreak()] }),
          sectionBanner('CONDITIONS GÉNÉRALES'),
          ...meta.clauses.flatMap((clause) => [
            new Paragraph({
              spacing: { before: 120, after: 40 },
              keepNext: true,
              children: [
                new TextRun({
                  text: clause.title,
                  bold: true,
                  size: 20,
                  color: '0F172A',
                }),
              ],
            }),
            ...clause.paragraphs.map(
              (p) =>
                new Paragraph({
                  spacing: { after: 70 },
                  children: [new TextRun({ text: p, size: 19, color: '334155' })],
                }),
            ),
          ]),

          new Paragraph({
            spacing: { before: 220, after: 60 },
            alignment: AlignmentType.CENTER,
            keepNext: true,
            children: [
              new TextRun({
                text: 'En deux exemplaires originaux, dont un remis au client.',
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            alignment: AlignmentType.CENTER,
            keepNext: true,
            children: [
              new TextRun({
                text: `Bon pour accord — À Abidjan, le ${meta.formattedDate}`,
                italics: true,
                size: 20,
              }),
            ],
          }),
          new Table({
            width: { size: 9600, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: [4800, 4800],
            borders: {
              top: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              left: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              right: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
              insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'CBD5E1' },
            },
            rows: [
              new TableRow({
                cantSplit: true,
                children: [
                  new TableCell({
                    width: { size: 4800, type: WidthType.DXA },
                    margins: { top: 120, bottom: 120, left: 160, right: 160 },
                    children: [
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: 60, after: 40 },
                        children: [
                          new TextRun({
                            text: meta.signatoryName || meta.cabinetName,
                            bold: true,
                            size: 20,
                          }),
                        ],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 560 },
                        children: [
                          new TextRun({
                            text: 'Le professionnel de l’expertise comptable',
                            italics: true,
                            size: 18,
                            color: '64748B',
                          }),
                        ],
                      }),
                    ],
                  }),
                  new TableCell({
                    width: { size: 4800, type: WidthType.DXA },
                    margins: { top: 120, bottom: 120, left: 160, right: 160 },
                    children: [
                      ...(meta.directorName
                        ? [
                            new Paragraph({
                              alignment: AlignmentType.CENTER,
                              spacing: { before: 60, after: 30 },
                              children: [new TextRun({ text: meta.directorName, bold: true, size: 20 })],
                            }),
                          ]
                        : []),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: meta.directorName ? 0 : 60, after: 30 },
                        children: [new TextRun({ text: meta.directorTitle, size: 19 })],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 560 },
                        children: [new TextRun({ text: meta.clientFull, bold: true, size: 19 })],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),

          // Synchronized Acceptance Letter on final page — exact wording of original
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({
            spacing: { after: 180 },
            children: [new TextRun({ text: `Abidjan, le ${meta.formattedDate}`, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 60 },
            children: [new TextRun({ text: 'À l’attention de :', bold: true, size: 21 })],
          }),
          ...(meta.directorName
            ? [
                new Paragraph({
                  children: [new TextRun({ text: meta.directorName, bold: true, size: 21 })],
                }),
              ]
            : []),
          new Paragraph({
            children: [new TextRun({ text: meta.directorTitle, bold: true, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 180 },
            children: [new TextRun({ text: meta.clientFull, bold: true, size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({ text: 'Références : ', bold: true, size: 20 }),
              new TextRun({ text: meta.acceptanceRef, size: 20 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 180 },
            children: [
              new TextRun({ text: 'Objet : ', bold: true, size: 21 }),
              new TextRun({
                text: 'Nomination du Professionnel de l’expertise comptable',
                bold: true,
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [new TextRun({ text: 'Monsieur,', size: 21 })],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: 'Nous avons le plaisir d’accepter la mission de tenue intégrale des comptes et de l’établissement des obligations fiscales et sociales liées de votre entreprise.',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: 'Nous déclarons qu’il n’existe pas d’incompatibilité ou autres empêchements à l’exercice de cette fonction.',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 260 },
            children: [
              new TextRun({
                text: 'Nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier la mission d’accompagnement comptable et fiscal de votre entreprise.',
                size: 21,
              }),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 220 },
            children: [
              new TextRun({
                text: meta.cabinetName.toUpperCase(),
                bold: true,
                size: 22,
                color: meta.brandHex,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 40 },
            children: [new TextRun({ text: '________________', size: 20, color: '94A3B8' })],
          }),
          ...(meta.signatoryName
            ? [
                new Paragraph({
                  children: [new TextRun({ text: meta.signatoryName, bold: true, size: 20 })],
                }),
              ]
            : []),
          ...(meta.signatoryTitle
            ? [
                new Paragraph({
                  children: [new TextRun({ text: meta.signatoryTitle, size: 19, color: '475569' })],
                }),
              ]
            : []),
          ...(meta.signatoryRef
            ? [
                new Paragraph({
                  spacing: { before: 40 },
                  children: [new TextRun({ text: meta.signatoryRef, size: 18, color: '64748B' })],
                }),
              ]
            : []),
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}

/* =====================================================================
 * 2. EXPORT PDF DIRECT (.PDF) — FIDÈLE AU MODÈLE DE LETTRE DE MISSION
 * ===================================================================== */
function pdfSafe(input: string | null | undefined): string {
  return String(input || '')
    .replace(/\u202f|\u00a0/g, ' ')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, '-')
    .replace(/•/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '');
}

export async function buildMissionLetterPdf(
  letter: any,
  logo?: LogoAsset,
): Promise<Buffer> {
  const meta = getLetterMeta(letter);
  const logoInfo = getLogoInfo(logo);
  const brandColor = `#${meta.brandHex}`;
  const darkColor = '#0F172A';
  const mutedColor = '#475569';
  const borderColor = '#CBD5E1';

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 58, left: 50, right: 50 },
      bufferPages: true,
      info: {
        Title: pdfSafe(`Lettre de Mission N° ${letter.reference} - ${meta.clientFull}`),
        Author: pdfSafe(meta.cabinetName),
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const contentWidth = pageWidth - 100;

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - 68) {
        doc.addPage();
      }
    };

    const drawBanner = (title: string) => {
      ensureSpace(44);
      doc.moveDown(0.5);
      const y = doc.y;
      doc.save().rect(50, y, contentWidth, 24).fill(brandColor).restore();
      doc
        .fillColor('#FFFFFF')
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafe(title.toUpperCase()), 58, y + 7, { width: contentWidth - 16 });
      doc.y = y + 32;
      doc.fillColor(darkColor).font('Helvetica').fontSize(10);
    };

    /* --- PAGE 1 : PAGE DE GARDE (STRICTEMENT FIDÈLE AU MODÈLE) --- */
    doc.save().rect(0, 0, pageWidth, 12).fill(brandColor).restore();
    doc.y = 84;
    if (logoInfo) {
      const dim = fitDimensions(logoInfo.width, logoInfo.height, 200, 84);
      try {
        doc.image(logoInfo.buffer, (pageWidth - dim.width) / 2, doc.y, {
          width: dim.width,
          height: dim.height,
        });
      } catch {
        // ignore invalid image
      }
    } else {
      doc
        .fillColor(brandColor)
        .font('Helvetica-Bold')
        .fontSize(20)
        .text(pdfSafe(meta.cabinetName.toUpperCase()), 50, 120, {
          width: contentWidth,
          align: 'center',
        });
    }

    const bandY = 300;
    doc.save().rect(50, bandY, contentWidth, 54).fill(brandColor).restore();
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(18)
      .text(pdfSafe(`Lettre de Mission N° ${letter.reference}`), 60, bandY + 18, {
        width: contentWidth - 20,
        align: 'center',
      });

    doc.y = bandY + 90;
    doc
      .fillColor(mutedColor)
      .font('Helvetica-Oblique')
      .fontSize(11.5)
      .text('Pour :', 50, doc.y, { width: contentWidth, align: 'center' });
    doc
      .moveDown(0.4)
      .fillColor(darkColor)
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(pdfSafe(meta.clientFull), { width: contentWidth, align: 'center' });

    if (meta.clientSubtitle) {
      doc
        .moveDown(0.5)
        .fillColor('#334155')
        .font('Helvetica-Oblique')
        .fontSize(12)
        .text(pdfSafe(meta.clientSubtitle), { width: contentWidth, align: 'center' });
    }

    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(12)
      .text(pdfSafe(meta.monthYear), 50, doc.page.height - 110, {
        width: contentWidth,
        align: 'center',
      });
    doc.save().rect(0, doc.page.height - 12, pageWidth, 12).fill(brandColor).restore();

    /* --- PAGE 2+ : CORPS DE LA LETTRE --- */
    doc.addPage();
    doc
      .fillColor(darkColor)
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafe(`Abidjan, le ${meta.formattedDate}`), { align: 'right' });
    doc.moveDown(0.7);
    doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(10).text("A l'attention de :");
    if (meta.directorName) {
      doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.directorName));
    }
    doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.directorTitle));
    doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.clientFull));

    doc.moveDown(0.8);
    doc
      .fillColor(darkColor)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Objet : ', { continued: true })
      .font('Helvetica-Oblique')
      .text(
        pdfSafe(
          "Lettre de mission pour la mise en oeuvre d'une mission de tenue comptable, d'établissement des déclarations fiscales et sociales et d'élaboration d'états financiers.",
        ),
      );

    doc.moveDown(0.7);
    doc.font('Helvetica').fontSize(10).text('Monsieur,');
    doc.moveDown(0.4);
    doc.text(
      pdfSafe(
        "Vous avez bien voulu nous consulter en qualité de professionnel de l'expertise comptable et de la paie pour vous assister dans la gestion comptable, fiscale et sociale suivie de l'élaboration des états financiers de votre entreprise et nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier cette mission.",
      ),
      { align: 'justify', lineGap: 2 },
    );

    if (letter.activity_description || letter.client_address) {
      drawBanner('VOTRE ENTREPRISE');
      if (letter.activity_description) {
        for (const line of String(letter.activity_description).split('\n').filter((l) => l.trim())) {
          ensureSpace(18);
          doc.text(pdfSafe(line.trim()), { align: 'justify', lineGap: 2 });
          doc.moveDown(0.3);
        }
      }
      if (letter.client_address) {
        doc.text(
          pdfSafe(`Le siège de ${meta.clientName} est basé à ${String(letter.client_address).trim()}.`),
        );
      }
    }

    drawBanner("NOTRE COMPRÉHENSION DE VOS ATTENTES ET LA DÉFINITION DES PÉRIMÈTRES D'INTERVENTION");
    doc.text(
      pdfSafe(
        "Selon notre compréhension de vos attentes, nous vous prions de bien vouloir trouver dans ce qui suit notre offre technique et financière fixant les différents périmètres d'intervention et les modalités financières. Nous vous confirmons par ailleurs notre disponibilité à échanger avec vous sur les termes de la présente lettre de mission.",
      ),
      { align: 'justify', lineGap: 2 },
    );
    doc.moveDown(0.4);
    doc.text(
      pdfSafe(
        "Notre périmètre d'intervention portant sur les travaux comptables, fiscaux et sociaux limités aux déclarations est décliné comme suit :",
      ),
    );
    doc.moveDown(0.3);
    for (const m of meta.missions) {
      ensureSpace(18);
      doc.text(pdfSafe(`  -  ${m.label}`), { indent: 8, lineGap: 2 });
    }

    const drawPdfBulletList = (rawText: string) => {
      const items = String(rawText || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      for (const raw of items) {
        const { lead, rest } = parseBulletItem(raw);
        ensureSpace(24);
        const startY = doc.y;
        doc.save().circle(60, startY + 5, 1.8).fill(darkColor).restore();
        doc.fillColor(darkColor).fontSize(9.8);
        if (lead) {
          doc
            .font('Helvetica-Bold')
            .text(pdfSafe(`${lead} : `), 70, startY, {
              width: contentWidth - 20,
              align: 'justify',
              lineGap: 2,
              continued: true,
            })
            .font('Helvetica')
            .text(pdfSafe(rest), { align: 'justify', lineGap: 2 });
        } else {
          doc.font('Helvetica').text(pdfSafe(rest), 70, startY, {
            width: contentWidth - 20,
            align: 'justify',
            lineGap: 2,
          });
        }
        doc.x = 50;
        doc.moveDown(0.3);
      }
    };

    if (letter.specificities) {
      ensureSpace(44);
      doc
        .moveDown(0.6)
        .fillColor(brandColor)
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text('Spécificités sectorielles', 50, doc.y, { width: contentWidth });
      doc
        .moveDown(0.25)
        .fillColor(darkColor)
        .font('Helvetica')
        .fontSize(9.8)
        .text(
          pdfSafe(
            "Au regard de la spécificité de votre secteur d'activité, nous mettrons un accent particulier sur les aspects suivants :",
          ),
          50,
          doc.y,
          { width: contentWidth },
        );
      doc.moveDown(0.3);
      drawPdfBulletList(String(letter.specificities));
    }

    if (letter.internal_controls) {
      ensureSpace(44);
      doc
        .moveDown(0.5)
        .fillColor(brandColor)
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .text(pdfSafe(`Obligations de contrôle interne et responsabilité de ${meta.clientName}`), 50, doc.y, {
          width: contentWidth,
        });
      doc
        .moveDown(0.25)
        .fillColor(darkColor)
        .font('Helvetica')
        .fontSize(9.8)
        .text(
          pdfSafe(
            `Face au risque fiscal élevé en Côte d'Ivoire et notamment dans le secteur, il est impératif que ${meta.clientName} s'assure de disposer des pièces justificatives suivantes :`,
          ),
          50,
          doc.y,
          { width: contentWidth },
        );
      doc.moveDown(0.3);
      drawPdfBulletList(String(letter.internal_controls));
      doc
        .moveDown(0.2)
        .font('Helvetica-Oblique')
        .fontSize(9.5)
        .text(
          pdfSafe(
            'Le cabinet se décharge de toute réintégration fiscale si ces pièces font défaut ou ne sont pas conformes aux dispositions.',
          ),
          50,
          doc.y,
          { width: contentWidth },
        );
    }

    drawBanner('CALENDRIER DE COLLABORATION ET HONORAIRES');
    doc
      .font('Helvetica-Bold')
      .fontSize(9.8)
      .text('Fréquence des livrables : ', { continued: true })
      .font('Helvetica')
      .text(
        pdfSafe(
          `Date limite de remise des pièces par ${meta.clientName} avant le 5 de chaque mois pour la TVA due le 15 ou le 20 selon la classification DGI.`,
        ),
      );
    doc.moveDown(0.35);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.8)
      .text('Modalités financières : ', { continued: true })
      .font('Helvetica')
      .text(
        pdfSafe(
          "Montant des honoraires mensuels, frais de dossier pour l'établissement du bilan et conditions de révision du contrat.",
        ),
      );
    doc.moveDown(0.45);
    doc
      .font('Helvetica-Bold')
      .fontSize(9.8)
      .text(pdfSafe("Nos honoraires pour l'ensemble des missions ci-dessus mentionnées :"));
    doc.moveDown(0.45);

    // Table Honoraires
    const col1W = Math.round(contentWidth * 0.58);
    const col2W = Math.round(contentWidth * 0.21);
    const col3W = contentWidth - col1W - col2W;

    const drawTableHeader = () => {
      ensureSpace(26);
      const y = doc.y;
      doc.save().rect(50, y, contentWidth, 22).fill(darkColor).restore();
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9.5);
      doc.text('Rubriques', 56, y + 6, { width: col1W - 10 });
      doc.text('Mensuel', 50 + col1W, y + 6, { width: col2W - 6, align: 'right' });
      doc.text('Annuel', 50 + col1W + col2W, y + 6, { width: col3W - 6, align: 'right' });
      doc.y = y + 22;
    };

    drawTableHeader();
    for (const m of meta.missions) {
      const label = pdfSafe(m.label);
      const rowHeight = Math.max(
        22,
        doc.heightOfString(label, { width: col1W - 12, fontSize: 9.5 }) + 12,
      );
      if (doc.y + rowHeight > doc.page.height - 68) {
        doc.addPage();
        drawTableHeader();
      }
      const y = doc.y;
      doc
        .save()
        .rect(50, y, contentWidth, rowHeight)
        .strokeColor(borderColor)
        .lineWidth(0.5)
        .stroke()
        .restore();
      doc.fillColor(darkColor).font('Helvetica').fontSize(9.5);
      doc.text(label, 56, y + 6, { width: col1W - 12 });
      doc.text(Number(m.monthly) > 0 ? formatFcfa(Number(m.monthly)) : '', 50 + col1W, y + 6, {
        width: col2W - 6,
        align: 'right',
      });
      doc.text(formatFcfa(Number(m.annual)), 50 + col1W + col2W, y + 6, {
        width: col3W - 6,
        align: 'right',
      });
      doc.y = y + rowHeight;
    }

    ensureSpace(28);
    const totalY = doc.y;
    doc.save().rect(50, totalY, contentWidth, 24).fill('#E0F2FE').restore();
    doc
      .save()
      .rect(50, totalY, contentWidth, 24)
      .strokeColor(borderColor)
      .lineWidth(0.6)
      .stroke()
      .restore();
    doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(10);
    doc.text('TOTAL', 56, totalY + 7, { width: col1W });
    doc
      .fillColor(brandColor)
      .text(formatFcfa(meta.totalAnnual), 50 + col1W + col2W - 20, totalY + 7, {
        width: col3W + 14,
        align: 'right',
      });
    doc.y = totalY + 32;

    doc
      .fillColor(darkColor)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(pdfSafe(`Forfait annuel de ${meta.totalWords}.`), 50, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(0.5);
    doc
      .font('Helvetica')
      .fontSize(9.6)
      .text(
        pdfSafe(
          'Nous vous prions de bien vouloir nous retourner un exemplaire du présent contrat revêtu de votre signature, accompagné de ses annexes paraphées.',
        ),
        { align: 'justify', lineGap: 2 },
      );
    doc.moveDown(0.35);
    doc.text(
      pdfSafe(
        "Un calendrier de nos interventions, précisant nos intervenants, vous sera adressé dès l'acceptation par vos soins de cette mission ainsi qu'une liste des documents à mettre à notre disposition.",
      ),
      { align: 'justify', lineGap: 2 },
    );
    doc.moveDown(0.35);
    doc.text(
      pdfSafe(
        "Vous remerciant de la confiance que vous nous témoignez, nous vous prions d'agréer, Monsieur, l'expression de nos sentiments distingués.",
      ),
      { align: 'justify', lineGap: 2 },
    );

    ensureSpace(85);
    doc.moveDown(0.9);
    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text(pdfSafe(meta.cabinetName.toUpperCase()), { align: 'right' });
    doc.moveDown(1.1);
    doc.fillColor('#94A3B8').font('Helvetica').fontSize(9.5).text('________________', { align: 'right' });
    if (meta.signatoryName) {
      doc
        .fillColor(darkColor)
        .font('Helvetica-Bold')
        .fontSize(10)
        .text(pdfSafe(meta.signatoryName), { align: 'right' });
    }
    if (meta.signatoryTitle) {
      doc
        .fillColor(mutedColor)
        .font('Helvetica-Oblique')
        .fontSize(9.3)
        .text(pdfSafe(meta.signatoryTitle), { align: 'right' });
    }
    if (meta.signatoryRef) {
      doc
        .fillColor(mutedColor)
        .font('Helvetica')
        .fontSize(8.8)
        .text(pdfSafe(meta.signatoryRef), { align: 'right' });
    }

    /* --- CONDITIONS GÉNÉRALES (FRESH PAGE) --- */
    doc.addPage();
    drawBanner('CONDITIONS GÉNÉRALES');
    for (const clause of meta.clauses) {
      ensureSpace(46);
      doc
        .fillColor(darkColor)
        .font('Helvetica-Bold')
        .fontSize(9.8)
        .text(pdfSafe(clause.title), 50, doc.y, { width: contentWidth });
      doc.moveDown(0.15);
      doc.fillColor('#334155').font('Helvetica').fontSize(9.2);
      for (const p of clause.paragraphs) {
        ensureSpace(22);
        doc.text(pdfSafe(p), 50, doc.y, { width: contentWidth, align: 'justify', lineGap: 1.5 });
        doc.moveDown(0.2);
      }
      doc.moveDown(0.25);
    }

    ensureSpace(135);
    doc.moveDown(0.5);
    doc
      .fillColor(darkColor)
      .font('Helvetica')
      .fontSize(9.5)
      .text('En deux exemplaires originaux, dont un remis au client.', 50, doc.y, {
        width: contentWidth,
        align: 'center',
      });
    doc
      .moveDown(0.25)
      .font('Helvetica-Oblique')
      .text(pdfSafe(`Bon pour accord - A Abidjan, le ${meta.formattedDate}`), 50, doc.y, {
        width: contentWidth,
        align: 'center',
      });
    doc.moveDown(0.6);

    const sigY = doc.y;
    const halfW = contentWidth / 2;
    doc
      .save()
      .rect(50, sigY, halfW, 86)
      .rect(50 + halfW, sigY, halfW, 86)
      .strokeColor(borderColor)
      .lineWidth(0.7)
      .stroke()
      .restore();
    doc
      .fillColor(darkColor)
      .font('Helvetica-Bold')
      .fontSize(9.8)
      .text(pdfSafe(meta.signatoryName || meta.cabinetName), 56, sigY + 12, {
        width: halfW - 12,
        align: 'center',
      });
    doc
      .fillColor(mutedColor)
      .font('Helvetica-Oblique')
      .fontSize(8.8)
      .text("Le professionnel de l'expertise comptable", 56, sigY + 28, {
        width: halfW - 12,
        align: 'center',
      });

    let rightY = sigY + 12;
    if (meta.directorName) {
      doc
        .fillColor(darkColor)
        .font('Helvetica-Bold')
        .fontSize(9.8)
        .text(pdfSafe(meta.directorName), 56 + halfW, rightY, {
          width: halfW - 12,
          align: 'center',
        });
      rightY += 15;
    }
    doc
      .fillColor(darkColor)
      .font('Helvetica')
      .fontSize(9.3)
      .text(pdfSafe(meta.directorTitle), 56 + halfW, rightY, {
        width: halfW - 12,
        align: 'center',
      });
    doc
      .font('Helvetica-Bold')
      .fontSize(9.5)
      .text(pdfSafe(meta.clientFull), 56 + halfW, rightY + 15, {
        width: halfW - 12,
        align: 'center',
      });

    /* --- LETTRE D'ACCEPTATION (DERNIÈRE PAGE — FIDÈLE AU MODÈLE) --- */
    doc.addPage();
    doc
      .fillColor(darkColor)
      .font('Helvetica')
      .fontSize(10)
      .text(pdfSafe(`Abidjan, le ${meta.formattedDate}`), 50, doc.y, {
        width: contentWidth,
        align: 'right',
      });
    doc.moveDown(1.2);
    doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(10.5).text("A l'attention de :");
    if (meta.directorName) {
      doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.directorName));
    }
    doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.directorTitle));
    doc.font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.clientFull));
    doc.moveDown(1);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('Références : ', { continued: true })
      .font('Helvetica')
      .text(pdfSafe(meta.acceptanceRef));
    doc.moveDown(0.5);
    doc
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text('Objet : ', { continued: true })
      .text(pdfSafe("Nomination du Professionnel de l'expertise comptable"));
    doc.moveDown(1);
    doc.font('Helvetica').fontSize(10.5).fillColor(darkColor);
    doc.text('Monsieur,');
    doc.moveDown(0.5);
    doc.text(
      pdfSafe(
        "Nous avons le plaisir d'accepter la mission de tenue intégrale des comptes et de l'établissement des obligations fiscales et sociales liées de votre entreprise.",
      ),
      { align: 'justify', lineGap: 3 },
    );
    doc.moveDown(0.7);
    doc.text(
      pdfSafe(
        "Nous déclarons qu'il n'existe pas d'incompatibilité ou autres empêchements à l'exercice de cette fonction.",
      ),
      { align: 'justify', lineGap: 3 },
    );
    doc.moveDown(0.7);
    doc.text(
      pdfSafe(
        "Nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier la mission d'accompagnement comptable et fiscal de votre entreprise.",
      ),
      { align: 'justify', lineGap: 3 },
    );
    doc.moveDown(2);
    doc
      .fillColor(brandColor)
      .font('Helvetica-Bold')
      .fontSize(11)
      .text(pdfSafe(meta.cabinetName.toUpperCase()));
    doc.moveDown(1.8);
    doc.fillColor('#94A3B8').font('Helvetica').fontSize(10).text('________________');
    doc.moveDown(0.3);
    if (meta.signatoryName) {
      doc.fillColor(darkColor).font('Helvetica-Bold').fontSize(10.5).text(pdfSafe(meta.signatoryName));
    }
    if (meta.signatoryTitle) {
      doc.fillColor(mutedColor).font('Helvetica').fontSize(9.5).text(pdfSafe(meta.signatoryTitle));
    }
    if (meta.signatoryRef) {
      doc.fillColor(mutedColor).font('Helvetica').fontSize(9).text(pdfSafe(meta.signatoryRef));
    }

    /* --- EN-TÊTES & PIEDS DE PAGE SUR PAGES 2..N --- */
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    const pdfFooterText = pdfSafe(
      `${meta.cabinetName}${meta.cabinetNetwork ? ' - ' + meta.cabinetNetwork : ''}`,
    );
    for (let i = 1; i < totalPages; i++) {
      doc.switchToPage(range.start + i);
      if (logoInfo) {
        const hDim = fitDimensions(logoInfo.width, logoInfo.height, 74, 24);
        try {
          doc.image(logoInfo.buffer, 50, 22, { width: hDim.width, height: hDim.height });
        } catch {
          // ignore
        }
      }
      doc
        .fillColor(brandColor)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(pdfSafe(`LETTRE DE MISSION N° ${letter.reference}`), 50, 28, {
          width: contentWidth,
          align: 'right',
        });
      doc
        .save()
        .moveTo(50, 48)
        .lineTo(pageWidth - 50, 48)
        .strokeColor('#E2E8F0')
        .lineWidth(0.7)
        .stroke()
        .restore();

      const footY = doc.page.height - 40;
      doc
        .save()
        .moveTo(50, footY - 6)
        .lineTo(pageWidth - 50, footY - 6)
        .strokeColor('#E2E8F0')
        .lineWidth(0.7)
        .stroke()
        .restore();
      doc
        .fillColor(mutedColor)
        .font('Helvetica')
        .fontSize(8.3)
        .text(pdfFooterText, 50, footY, { width: contentWidth - 80, align: 'left' });
      doc.text(`Page ${i + 1}/${totalPages}`, 50, footY, {
        width: contentWidth,
        align: 'right',
      });
    }

    doc.end();
  });
}
