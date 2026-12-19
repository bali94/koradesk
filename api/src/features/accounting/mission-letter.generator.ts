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
  VerticalAlign,
  WidthType,
} from 'docx';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');

export type LogoAsset = {
  data: Buffer;
  mime_type: string;
} | null;

export type MissionLetterMedia = {
  cabinetLogo?: LogoAsset;
  clientLogo?: LogoAsset;
  clientImages?: LogoAsset[];
};

const FONT_NAME = 'Times New Roman';

const ALLOWED_FONTS = [
  'Times New Roman',
  'Arial',
  'Calibri',
  'Georgia',
  'Cambria',
  'Courier New',
];

function getLetterTheme(letter: any) {
  const rawFont = String(letter?.font_family || '').trim();
  const fontFamily = ALLOWED_FONTS.includes(rawFont) ? rawFont : FONT_NAME;
  const parsedSize = parseInt(String(letter?.font_size ?? '11'), 10);
  const fontSize = Number.isFinite(parsedSize) ? Math.min(14, Math.max(9, parsedSize)) : 11;
  const rawStyle = String(letter?.letter_style || 'classic').trim().toLowerCase();
  const letterStyle: 'classic' | 'modern' | 'sober' =
    rawStyle === 'modern' || rawStyle === 'sober' ? rawStyle : 'classic';
  const rawAccent = String(letter?.accent_color || '').trim().replace(/^#/, '');
  const customAccent = /^[0-9a-fA-F]{6}$/.test(rawAccent) ? rawAccent.toUpperCase() : '2E74B5';
  const listHex = letterStyle === 'sober' ? '000000' : customAccent;
  const headingHex = letterStyle === 'modern' ? customAccent : '000000';
  const coverBorderHex = letterStyle === 'modern' ? customAccent : 'BFBFBF';
  const tableHeaderFill = letterStyle === 'modern' ? 'F1F5F9' : '';

  const pdfFont =
    fontFamily === 'Arial' || fontFamily === 'Calibri'
      ? {
          regular: 'Helvetica',
          bold: 'Helvetica-Bold',
          italic: 'Helvetica-Oblique',
          boldItalic: 'Helvetica-BoldOblique',
        }
      : fontFamily === 'Courier New'
        ? {
            regular: 'Courier',
            bold: 'Courier-Bold',
            italic: 'Courier-Oblique',
            boldItalic: 'Courier-BoldOblique',
          }
        : {
            regular: 'Times-Roman',
            bold: 'Times-Bold',
            italic: 'Times-Italic',
            boldItalic: 'Times-BoldItalic',
          };

  return {
    fontFamily,
    fontSize,
    docxSizeDelta: (fontSize - 11) * 2,
    pdfSizeDelta: fontSize - 11,
    letterStyle,
    listHex,
    headingHex,
    coverBorderHex,
    tableHeaderFill,
    pdfFont,
  };
}

function normalizeMediaBundle(logoOrMedia?: LogoAsset | MissionLetterMedia): {
  cabinetLogo: LogoAsset;
  clientLogo: LogoAsset;
  clientImages: LogoAsset[];
} {
  if (!logoOrMedia) return { cabinetLogo: null, clientLogo: null, clientImages: [] };
  if ('data' in logoOrMedia) {
    return { cabinetLogo: logoOrMedia, clientLogo: null, clientImages: [] };
  }
  return {
    cabinetLogo: logoOrMedia.cabinetLogo ?? null,
    clientLogo: logoOrMedia.clientLogo ?? null,
    clientImages: Array.isArray(logoOrMedia.clientImages)
      ? logoOrMedia.clientImages.slice(0, 3)
      : [],
  };
}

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
  return '000000';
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

function getLetterMeta(letter: any) {
  const cabinetName = String(letter.cabinet_name || 'CABINET D’EXPERTISE COMPTABLE').trim();
  const cabinetNetwork = String(letter.cabinet_network || '').trim();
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

function makeDocxRun(fontFamily: string, sizeDelta: number) {
  return (
    text: string,
    opts: { bold?: boolean; italics?: boolean; size?: number; color?: string; underline?: boolean } = {},
  ) =>
    new TextRun({
      text,
      font: fontFamily,
      bold: opts.bold,
      italics: opts.italics,
      size: Math.max(14, (opts.size ?? 22) + sizeDelta),
      color: opts.color ?? '000000',
      ...(opts.underline ? { underline: {} } : {}),
    });
}

type RichSpan = {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
};

type RichBlock = {
  type: 'h1' | 'h2' | 'p' | 'li';
  spans: RichSpan[];
};

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

function parseInlineMarkdown(text: string): RichSpan[] {
  const spans: RichSpan[] = [];
  const rx = /(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    if (m.index > last) spans.push({ text: text.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('***')) {
      spans.push({ text: tok.slice(3, -3), bold: true, italic: true });
    } else if (tok.startsWith('**')) {
      spans.push({ text: tok.slice(2, -2), bold: true });
    } else if (tok.startsWith('__')) {
      spans.push({ text: tok.slice(2, -2), underline: true });
    } else if (tok.startsWith('*')) {
      spans.push({ text: tok.slice(1, -1), italic: true });
    }
    last = rx.lastIndex;
  }
  if (last < text.length) spans.push({ text: text.slice(last) });
  return spans.filter((s) => s.text.length > 0);
}

function parseRichBlocks(raw: string, defaultAsBullets = false): RichBlock[] {
  const src = String(raw || '').replace(/\r/g, '').trim();
  if (!src) return [];

  const hasHtml = /<\/?(?:b|strong|i|em|u|h[1-4]|p|div|ul|ol|li|br)\b/i.test(src);
  if (!hasHtml) {
    const blocks: RichBlock[] = [];
    for (const rawLine of src.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('### ') || line.startsWith('## ')) {
        blocks.push({ type: 'h2', spans: parseInlineMarkdown(line.replace(/^#{2,3}\s+/, '')) });
      } else if (line.startsWith('# ')) {
        blocks.push({ type: 'h1', spans: parseInlineMarkdown(line.slice(2)) });
      } else if (defaultAsBullets || /^[•\-\*▪◦]\s+/.test(line)) {
        const { lead, rest } = parseBulletItem(line);
        const spans = lead
          ? [{ text: `${lead} : `, bold: true }, ...parseInlineMarkdown(rest)]
          : parseInlineMarkdown(rest);
        blocks.push({ type: 'li', spans });
      } else {
        blocks.push({ type: 'p', spans: parseInlineMarkdown(line) });
      }
    }
    return blocks;
  }

  // Clean HTML token parser (supports <b>, <strong>, <i>, <em>, <u>, <h1>..<h4>, <p>, <div>, <ul>, <ol>, <li>, <br>)
  const blocks: RichBlock[] = [];
  let currentType: RichBlock['type'] = defaultAsBullets ? 'li' : 'p';
  let currentSpans: RichSpan[] = [];
  let boldDepth = 0;
  let italicDepth = 0;
  let underlineDepth = 0;

  const flush = () => {
    const cleaned = currentSpans
      .map((s) => ({ ...s, text: s.text.replace(/\s+/g, ' ') }))
      .filter((s) => s.text.length > 0);
    if (cleaned.length && cleaned.some((s) => s.text.trim().length > 0)) {
      cleaned[0].text = cleaned[0].text.replace(/^\s+/, '');
      cleaned[cleaned.length - 1].text = cleaned[cleaned.length - 1].text.replace(/\s+$/, '');
      if (cleaned.some((s) => s.text.length > 0)) {
        blocks.push({ type: currentType, spans: cleaned });
      }
    }
    currentSpans = [];
  };

  const tokenRx = /(<\/?[a-zA-Z0-9]+(?:\s[^>]*)?\/?>)|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = tokenRx.exec(src)) !== null) {
    if (match[2]) {
      const txt = decodeHtmlEntities(match[2]);
      if (txt) {
        currentSpans.push({
          text: txt,
          bold: boldDepth > 0 || undefined,
          italic: italicDepth > 0 || undefined,
          underline: underlineDepth > 0 || undefined,
        });
      }
      continue;
    }
    const tagStr = match[1];
    const tagMatch = tagStr.match(/^<(\/?)([a-zA-Z0-9]+)/);
    if (!tagMatch) continue;
    const isClose = tagMatch[1] === '/';
    const tag = tagMatch[2].toLowerCase();

    if (tag === 'b' || tag === 'strong') {
      boldDepth = Math.max(0, boldDepth + (isClose ? -1 : 1));
    } else if (tag === 'i' || tag === 'em') {
      italicDepth = Math.max(0, italicDepth + (isClose ? -1 : 1));
    } else if (tag === 'u') {
      underlineDepth = Math.max(0, underlineDepth + (isClose ? -1 : 1));
    } else if (tag === 'br') {
      flush();
    } else if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      flush();
      currentType = isClose ? (defaultAsBullets ? 'li' : 'p') : 'h1';
    } else if (tag === 'h4') {
      flush();
      currentType = isClose ? (defaultAsBullets ? 'li' : 'p') : 'h2';
    } else if (tag === 'li') {
      flush();
      currentType = isClose ? (defaultAsBullets ? 'li' : 'p') : 'li';
    } else if (tag === 'p' || tag === 'div' || tag === 'ul' || tag === 'ol') {
      flush();
      if (!isClose && (tag === 'p' || tag === 'div')) {
        currentType = 'p';
      }
    }
  }
  flush();
  return blocks;
}

function buildDocxRichBlocks(
  rawText: string,
  runFn: ReturnType<typeof makeDocxRun>,
  opts: { defaultAsBullets?: boolean; textColor?: string; headingColor?: string } = {},
): Paragraph[] {
  const textColor = opts.textColor ?? '000000';
  const headingColor = opts.headingColor ?? '000000';
  const blocks = parseRichBlocks(rawText, !!opts.defaultAsBullets);

  return blocks.map((b) => {
    if (b.type === 'h1') {
      return new Paragraph({
        spacing: { before: 180, after: 80 },
        keepNext: true,
        children: b.spans.map((s) =>
          runFn(s.text, {
            bold: true,
            italics: s.italic,
            underline: s.underline,
            size: 25,
            color: headingColor,
          }),
        ),
      });
    }
    if (b.type === 'h2') {
      return new Paragraph({
        spacing: { before: 140, after: 60 },
        keepNext: true,
        children: b.spans.map((s) =>
          runFn(s.text, {
            bold: true,
            italics: s.italic,
            underline: s.underline,
            size: 23,
            color: headingColor,
          }),
        ),
      });
    }
    if (b.type === 'li') {
      return new Paragraph({
        alignment: AlignmentType.JUSTIFIED,
        indent: { left: 540, hanging: 220 },
        spacing: { after: 100 },
        children: [
          runFn('- ', { size: 22 }),
          ...b.spans.map((s) =>
            runFn(s.text, {
              bold: s.bold,
              italics: s.italic,
              underline: s.underline,
              size: 22,
              color: textColor,
            }),
          ),
        ],
      });
    }
    return new Paragraph({
      alignment: AlignmentType.JUSTIFIED,
      spacing: { after: 100 },
      children: b.spans.map((s) =>
        runFn(s.text, {
          bold: s.bold,
          italics: s.italic,
          underline: s.underline,
          size: 22,
          color: textColor,
        }),
      ),
    });
  });
}

/* =====================================================================
 * 1. EXPORT WORD (.DOCX) — FIDÈLE AU MODÈLE + LOGO/PHOTOS CLIENT + STYLES
 * ===================================================================== */
export async function buildMissionLetterDocx(
  letter: any,
  logoOrMedia?: LogoAsset | MissionLetterMedia,
): Promise<Buffer> {
  const meta = getLetterMeta(letter);
  const theme = getLetterTheme(letter);
  const run = makeDocxRun(theme.fontFamily, theme.docxSizeDelta);
  const bundle = normalizeMediaBundle(logoOrMedia);
  const logoInfo = getLogoInfo(bundle.cabinetLogo);
  const clientLogoInfo = getLogoInfo(bundle.clientLogo);
  const clientImagesInfo = bundle.clientImages
    .map((img) => getLogoInfo(img))
    .filter((x): x is NonNullable<ReturnType<typeof getLogoInfo>> => !!x);
  const coverLogoDim = logoInfo ? fitDimensions(logoInfo.width, logoInfo.height, 190, 84) : null;
  const headerLogoDim = logoInfo ? fitDimensions(logoInfo.width, logoInfo.height, 110, 34) : null;
  const clientLogoDim = clientLogoInfo
    ? fitDimensions(clientLogoInfo.width, clientLogoInfo.height, 160, 68)
    : null;

  const sectionHeading = (roman: string, title: string) =>
    new Paragraph({
      spacing: { before: 240, after: 120 },
      keepNext: true,
      children: [
        run(`${roman}.  ${title.toUpperCase()}`, {
          bold: true,
          size: 22,
          color: theme.headingHex,
        }),
      ],
    });

  const subHeading = (code: string, title: string) =>
    new Paragraph({
      spacing: { before: 180, after: 80 },
      keepNext: true,
      children: [
        run(`${code}. `, { size: 19, color: theme.headingHex }),
        run(title, { bold: true, size: 22, color: theme.headingHex }),
      ],
    });

  // Table Honoraires — IDENTIQUE au modèle (bordures noires, fond blanc ou léger moderne, Mensuel grisé si 0, TOTAL droite)
  const tableColWidths = [6528, 1536, 1536]; // 9600 DXA total (68% / 16% / 16%)
  const cellMargins = { top: 80, bottom: 80, left: 120, right: 120 };
  const blackBorder = { style: BorderStyle.SINGLE, size: 6, color: '000000' };

  const missionRows = [
    new TableRow({
      tableHeader: true,
      cantSplit: true,
      children: ['Rubriques', 'Mensuel', 'Annuel'].map(
        (head, idx) =>
          new TableCell({
            width: { size: tableColWidths[idx], type: WidthType.DXA },
            margins: cellMargins,
            verticalAlign: VerticalAlign.CENTER,
            ...(theme.tableHeaderFill
              ? { shading: { type: ShadingType.CLEAR, fill: theme.tableHeaderFill, color: 'auto' } }
              : {}),
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20 },
                children: [run(head, { bold: true, size: 19, color: theme.headingHex })],
              }),
            ],
          }),
      ),
    }),
    ...meta.missions.map((m) => {
      const hasMonthly = Number(m.monthly) > 0;
      const labelLines = String(m.label || '')
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean);
      return new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: tableColWidths[0], type: WidthType.DXA },
            margins: cellMargins,
            verticalAlign: VerticalAlign.CENTER,
            children: labelLines.map(
              (line) =>
                new Paragraph({
                  indent: { left: 200, hanging: 140 },
                  spacing: { before: 20, after: 20 },
                  children: [run(`- ${line.replace(/^[-•]\s*/, '')}`, { size: 19 })],
                }),
            ),
          }),
          new TableCell({
            width: { size: tableColWidths[1], type: WidthType.DXA },
            margins: cellMargins,
            verticalAlign: VerticalAlign.CENTER,
            ...(hasMonthly
              ? {}
              : { shading: { type: ShadingType.CLEAR, fill: '7F7F7F', color: 'auto' } }),
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                spacing: { before: 20, after: 20 },
                children: [run(hasMonthly ? formatFcfa(Number(m.monthly)) : '', { size: 19 })],
              }),
            ],
          }),
          new TableCell({
            width: { size: tableColWidths[2], type: WidthType.DXA },
            margins: cellMargins,
            verticalAlign: VerticalAlign.CENTER,
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                spacing: { before: 20, after: 20 },
                children: [run(formatFcfa(Number(m.annual)), { size: 19 })],
              }),
            ],
          }),
        ],
      });
    }),
    new TableRow({
      cantSplit: true,
      children: [
        new TableCell({
          width: { size: tableColWidths[0], type: WidthType.DXA },
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 30, after: 30 },
              children: [run('TOTAL', { bold: true, size: 20 })],
            }),
          ],
        }),
        new TableCell({
          width: { size: tableColWidths[1], type: WidthType.DXA },
          margins: cellMargins,
          children: [new Paragraph({ children: [run('', { size: 20 })] })],
        }),
        new TableCell({
          width: { size: tableColWidths[2], type: WidthType.DXA },
          margins: cellMargins,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.RIGHT,
              spacing: { before: 30, after: 30 },
              children: [run(formatFcfa(meta.totalAnnual), { bold: true, size: 20 })],
            }),
          ],
        }),
      ],
    }),
  ];

  // Cover Page — logo cabinet top-left, framed box (Lettre / Pour / Client + Client Logo), 1-3 client images, Month Year bottom
  const coverChildren: Array<Paragraph | Table> = [];
  const hasGallery = clientImagesInfo.length > 0;
  const coverAfterLogoSpace = hasGallery ? 700 : 1400;
  if (logoInfo && coverLogoDim) {
    coverChildren.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: { before: 60, after: coverAfterLogoSpace },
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
        alignment: AlignmentType.LEFT,
        spacing: { before: 120, after: coverAfterLogoSpace },
        children: [run(meta.cabinetName.toUpperCase(), { bold: true, size: 28, color: theme.headingHex })],
      }),
    );
  }

  const coverBoxBorders = {
    top: { style: BorderStyle.SINGLE, size: 6, color: theme.coverBorderHex },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: theme.coverBorderHex },
    left: {
      style: BorderStyle.SINGLE,
      size: theme.letterStyle === 'modern' ? 24 : 6,
      color: theme.coverBorderHex,
    },
    right: { style: BorderStyle.SINGLE, size: 6, color: theme.coverBorderHex },
  };

  coverChildren.push(
    new Table({
      width: { size: 9600, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [9600],
      borders: coverBoxBorders,
      rows: [
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 9600, type: WidthType.DXA },
              margins: { top: 240, bottom: 240, left: 260, right: 260 },
              children: [
                new Paragraph({
                  spacing: { after: 140 },
                  children: [
                    run(`Lettre de Mission N° ${letter.reference}`, {
                      bold: true,
                      size: 28,
                      color: theme.headingHex,
                    }),
                  ],
                }),
                new Paragraph({
                  spacing: { after: 100 },
                  children: [run('Pour :', { bold: true, size: 24 })],
                }),
                new Paragraph({
                  spacing: { after: meta.clientSubtitle || (clientLogoInfo && clientLogoDim) ? 90 : 0 },
                  children: [run(meta.clientFull, { bold: true, size: 28 })],
                }),
                ...(meta.clientSubtitle
                  ? [
                      new Paragraph({
                        spacing: { after: clientLogoInfo && clientLogoDim ? 120 : 0 },
                        children: [run(meta.clientSubtitle, { bold: true, size: 22 })],
                      }),
                    ]
                  : []),
                ...(clientLogoInfo && clientLogoDim
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.LEFT,
                        spacing: { before: 80, after: 40 },
                        children: [
                          new ImageRun({
                            data: clientLogoInfo.buffer,
                            type: clientLogoInfo.type,
                            transformation: clientLogoDim,
                          }),
                        ],
                      }),
                    ]
                  : []),
              ],
            }),
          ],
        }),
      ],
    }),
  );

  if (hasGallery) {
    const imgCount = clientImagesInfo.length;
    const colW = Math.floor(9600 / imgCount);
    const colWidths = clientImagesInfo.map((_, i) =>
      i === imgCount - 1 ? 9600 - colW * (imgCount - 1) : colW,
    );
    const maxW = imgCount === 1 ? 340 : imgCount === 2 ? 235 : 155;
    const maxH = 115;
    const galleryBorder = { style: BorderStyle.SINGLE, size: 4, color: 'D9D9D9' };
    coverChildren.push(
      new Paragraph({ spacing: { before: 320, after: 80 }, children: [] }),
      new Table({
        width: { size: 9600, type: WidthType.DXA },
        layout: TableLayoutType.FIXED,
        columnWidths: colWidths,
        borders: {
          top: galleryBorder,
          bottom: galleryBorder,
          left: galleryBorder,
          right: galleryBorder,
          insideHorizontal: galleryBorder,
          insideVertical: galleryBorder,
        },
        rows: [
          new TableRow({
            cantSplit: true,
            children: clientImagesInfo.map((img, idx) => {
              const dim = fitDimensions(img.width, img.height, maxW, maxH);
              return new TableCell({
                width: { size: colWidths[idx], type: WidthType.DXA },
                margins: { top: 100, bottom: 100, left: 100, right: 100 },
                verticalAlign: VerticalAlign.CENTER,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new ImageRun({
                        data: img.buffer,
                        type: img.type,
                        transformation: dim,
                      }),
                    ],
                  }),
                ],
              });
            }),
          }),
        ],
      }),
    );
  }

  coverChildren.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: hasGallery ? 680 : 1600 },
      children: [run(meta.monthYear, { bold: true, size: 22 })],
    }),
    new Paragraph({ children: [new PageBreak()] }),
  );

  const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const noBorders = {
    top: noBorder,
    bottom: noBorder,
    left: noBorder,
    right: noBorder,
    insideHorizontal: noBorder,
    insideVertical: noBorder,
  };

  const defaultHeaderChildren: Array<Paragraph | Table> = [
    new Table({
      width: { size: 9600, type: WidthType.DXA },
      layout: TableLayoutType.FIXED,
      columnWidths: [4800, 4800],
      borders: noBorders,
      rows: [
        new TableRow({
          children: [
            new TableCell({
              width: { size: 4800, type: WidthType.DXA },
              borders: noBorders,
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children:
                    logoInfo && headerLogoDim
                      ? [
                          new ImageRun({
                            data: logoInfo.buffer,
                            type: logoInfo.type,
                            transformation: headerLogoDim,
                          }),
                        ]
                      : [],
                }),
              ],
            }),
            new TableCell({
              width: { size: 4800, type: WidthType.DXA },
              borders: noBorders,
              verticalAlign: VerticalAlign.CENTER,
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  children: [
                    run(`LETTRE DE MISSION N° ${letter.reference}`, {
                      bold: true,
                      size: 18,
                      color: '333333',
                    }),
                  ],
                }),
              ],
            }),
          ],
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
                children: [run(footerText, { size: 16, color: '444444' })],
              }),
            ],
          }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  run(`${footerText}   |   Page `, { size: 16, color: '444444' }),
                  new TextRun({ children: [PageNumber.CURRENT], font: theme.fontFamily, size: 16, color: '444444' }),
                  run('/', { size: 16, color: '444444' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: theme.fontFamily, size: 16, color: '444444' }),
                ],
              }),
            ],
          }),
        },
        children: [
          ...coverChildren,

          // Page 2: Corps de la lettre
          new Paragraph({
            spacing: { after: 180 },
            children: [run(`Abidjan, le ${meta.formattedDate}`, { size: 22 })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [run('À l’attention de :', { bold: true, size: 22 })],
          }),
          ...(meta.directorName
            ? [new Paragraph({ children: [run(meta.directorName, { bold: true, size: 22 })] })]
            : []),
          new Paragraph({ children: [run(meta.directorTitle, { bold: true, size: 22 })] }),
          new Paragraph({
            spacing: { after: 200 },
            children: [run(meta.clientFull, { bold: true, size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 160 },
            children: [
              run('Objet', { bold: true, underline: true, size: 22 }),
              run(' : ', { bold: true, size: 22 }),
              run(
                'Lettre de mission pour la mise en œuvre d’une mission de tenue comptable, d’établissement des déclarations fiscales et sociales et d’élaboration d’états financiers.',
                { italics: true, size: 22 },
              ),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [run('Monsieur,', { size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 160 },
            children: [
              run(
                'Vous avez bien voulu nous consulter en qualité de professionnel de l’expertise comptable et de la paie pour vous assister dans la gestion comptable, fiscale et sociale suivie de l’élaboration des états financiers de votre entreprise et nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier cette mission.',
                { size: 22 },
              ),
            ],
          }),

          // I. VOTRE ENTREPRISE
          ...(letter.activity_description || letter.client_address
            ? [
                sectionHeading('I', 'VOTRE ENTREPRISE'),
                ...(letter.activity_description
                  ? buildDocxRichBlocks(String(letter.activity_description), run, {
                      defaultAsBullets: false,
                      textColor: '000000',
                      headingColor: theme.headingHex,
                    })
                  : []),
                ...(letter.client_address
                  ? [
                      new Paragraph({
                        alignment: AlignmentType.JUSTIFIED,
                        spacing: { after: 120 },
                        children: [
                          run(
                            `Le siège de ${meta.clientName} est basé à ${String(letter.client_address).trim()}.`,
                            { bold: true, size: 22 },
                          ),
                        ],
                      }),
                    ]
                  : []),
              ]
            : []),

          // II. PERIMETRES D'INTERVENTION
          sectionHeading('II', 'NOTRE COMPRÉHENSION DE VOS ATTENTES ET LA DÉFINITION DES PÉRIMÈTRES D’INTERVENTION'),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 120 },
            children: [
              run(
                'Selon notre compréhension de vos attentes, nous vous prions de bien vouloir trouver dans ce qui suit notre offre technique et financière fixant les différents périmètres d’intervention et les modalités financières. Nous vous confirmons par ailleurs notre disponibilité à échanger avec vous sur les termes de la présente lettre de mission.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 100 },
            children: [
              run(
                'Notre périmètre d’intervention portant sur les travaux comptables, fiscaux et sociaux limités aux déclarations est décliné comme suit :',
                { bold: true, size: 22 },
              ),
            ],
          }),
          ...meta.missions.map(
            (m) =>
              new Paragraph({
                alignment: AlignmentType.JUSTIFIED,
                indent: { left: 540, hanging: 220 },
                spacing: { after: 60 },
                children: [
                  run('- ', { size: 22 }),
                  run(m.label, { size: 22, color: theme.listHex }),
                ],
              }),
          ),

          // II.2. Spécificités sectorielles
          ...(letter.specificities
            ? [
                subHeading('II.2', 'Spécificités sectorielles'),
                new Paragraph({
                  alignment: AlignmentType.JUSTIFIED,
                  spacing: { after: 100 },
                  children: [
                    run(
                      'Au regard de la spécificité de votre secteur d’activité, nous mettrons un accent particulier sur les aspects suivants :',
                      { size: 22 },
                    ),
                  ],
                }),
                ...buildDocxRichBlocks(String(letter.specificities), run, {
                  defaultAsBullets: true,
                  textColor: theme.listHex,
                  headingColor: theme.headingHex,
                }),
              ]
            : []),

          // II.3. Obligations de contrôle interne
          ...(letter.internal_controls
            ? [
                subHeading('II.3', `Obligations de contrôle interne et responsabilité de ${meta.clientName}`),
                new Paragraph({
                  alignment: AlignmentType.JUSTIFIED,
                  spacing: { after: 100 },
                  children: [
                    run(
                      `Face au risque fiscal élevé en Côte d’Ivoire et notamment dans le secteur, il est impératif que ${meta.clientName} s’assure de disposer des pièces justificatives suivantes :`,
                      { size: 22 },
                    ),
                  ],
                }),
                ...buildDocxRichBlocks(String(letter.internal_controls), run, {
                  defaultAsBullets: true,
                  textColor: theme.listHex,
                  headingColor: theme.headingHex,
                }),
                new Paragraph({
                  alignment: AlignmentType.JUSTIFIED,
                  spacing: { before: 80, after: 120 },
                  children: [
                    run(
                      'Le cabinet se décharge de toute réintégration fiscale si ces pièces font défaut ou ne sont pas conformes aux dispositions.',
                      { bold: true, size: 22, color: theme.listHex },
                    ),
                  ],
                }),
              ]
            : []),

          // III. CALENDRIER DE COLLABORATION ET HONORAIRES
          sectionHeading('III', 'CALENDRIER DE COLLABORATION ET HONORAIRES'),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 540, hanging: 220 },
            spacing: { after: 100 },
            children: [
              run('- ', { size: 22 }),
              run('Fréquence des livrables : ', { bold: true, size: 22, color: theme.listHex }),
              run(
                `Date limite de remise des pièces par ${meta.clientName} avant le 5 de chaque mois pour la TVA due le 15 ou le 20 selon la classification DGI.`,
                { size: 22, color: theme.listHex },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            indent: { left: 540, hanging: 220 },
            spacing: { after: 120 },
            children: [
              run('- ', { size: 22 }),
              run('Modalités financières : ', { bold: true, size: 22, color: theme.listHex }),
              run(
                'Montant des honoraires mensuels, frais de dossier pour l’établissement du bilan et conditions de révision du contrat.',
                { size: 22, color: theme.listHex },
              ),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 120 },
            keepNext: true,
            children: [
              run('III.1.  ', { size: 19 }),
              run('Nos honoraires pour l’ensemble des missions ci-dessus mentionnées', { size: 22 }),
            ],
          }),
          new Table({
            width: { size: 9600, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: tableColWidths,
            borders: {
              top: blackBorder,
              bottom: blackBorder,
              left: blackBorder,
              right: blackBorder,
              insideHorizontal: blackBorder,
              insideVertical: blackBorder,
            },
            rows: missionRows,
          }),
          new Paragraph({
            spacing: { before: 140, after: 160 },
            children: [run(`Forfait annuel de ${meta.totalWords}. /`, { bold: true, size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 100 },
            children: [
              run(
                'Nous vous prions de bien vouloir nous retourner un exemplaire du présent contrat revêtu de votre signature, accompagné de ses annexes paraphées.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 100 },
            children: [
              run(
                'Un calendrier de nos interventions, précisant nos intervenants, vous sera adressé dès l’acceptation par vos soins de cette mission ainsi qu’une liste des documents à mettre à notre disposition.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 160 },
            children: [
              run(
                'Vous remerciant de la confiance que vous nous témoignez, nous vous prions d’agréer, Monsieur, l’expression de nos sentiments distingués.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 200 },
            alignment: AlignmentType.RIGHT,
            children: [run(meta.cabinetName.toUpperCase(), { bold: true, size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.RIGHT,
            spacing: { after: 40 },
            children: [run('________________', { size: 22 })],
          }),
          ...(meta.signatoryName
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 20 },
                  children: [run(meta.signatoryName, { bold: true, size: 22 })],
                }),
              ]
            : []),
          ...(meta.signatoryTitle
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 20 },
                  children: [run(meta.signatoryTitle, { size: 20 })],
                }),
              ]
            : []),
          ...(meta.signatoryRef
            ? [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 100 },
                  children: [run(meta.signatoryRef, { size: 19 })],
                }),
              ]
            : []),

          // CONDITIONS GÉNÉRALES
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [run('CONDITIONS GÉNÉRALES', { bold: true, size: 24, color: theme.headingHex })],
          }),
          ...(/<\/?(?:b|strong|i|em|u|h[1-4]|p|div|ul|ol|li|br)\b/i.test(String(letter.general_conditions || ''))
            ? buildDocxRichBlocks(
                String(letter.general_conditions)
                  .replace(/\{\{CABINET\}\}/g, meta.cabinetName)
                  .replace(/\{\{CLIENT\}\}/g, meta.clientFull)
                  .replace(/\{\{DATE\}\}/g, meta.formattedDate),
                run,
                { defaultAsBullets: false, textColor: '000000', headingColor: theme.headingHex },
              )
            : meta.clauses.flatMap((clause) => [
                new Paragraph({
                  spacing: { before: 120, after: 40 },
                  keepNext: true,
                  children: [run(clause.title, { bold: true, size: 21, color: theme.headingHex })],
                }),
                ...clause.paragraphs.map(
                  (p) =>
                    new Paragraph({
                      alignment: AlignmentType.JUSTIFIED,
                      spacing: { after: 70 },
                      children: [run(p, { size: 20 })],
                    }),
                ),
              ])),

          new Paragraph({
            spacing: { before: 220, after: 60 },
            keepNext: true,
            children: [run('En deux exemplaires originaux, dont un remis au client.', { size: 20 })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            alignment: AlignmentType.CENTER,
            keepNext: true,
            children: [run('Bon pour accord,', { italics: true, size: 20 })],
          }),
          new Paragraph({
            spacing: { after: 140 },
            keepNext: true,
            children: [run(`À Abidjan, le ${meta.formattedDate}`, { size: 20 })],
          }),
          new Table({
            width: { size: 9600, type: WidthType.DXA },
            layout: TableLayoutType.FIXED,
            columnWidths: [4800, 4800],
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              left: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              right: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
              insideVertical: { style: BorderStyle.SINGLE, size: 4, color: 'BFBFBF' },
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
                        children: [run(meta.signatoryName || meta.cabinetName, { bold: true, size: 20 })],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 560 },
                        children: [run('Le professionnel de l’expertise comptable', { size: 19 })],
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
                              children: [run(meta.directorName, { bold: true, size: 20 })],
                            }),
                          ]
                        : []),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { before: meta.directorName ? 0 : 60, after: 30 },
                        children: [run(meta.directorTitle, { size: 19 })],
                      }),
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 560 },
                        children: [run(meta.clientFull, { bold: true, size: 19 })],
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),

          // LETTRE D'ACCEPTATION (dernière page)
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({
            spacing: { after: 180 },
            children: [run(`Abidjan, le ${meta.formattedDate}`, { size: 22 })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [run('À l’attention de :', { bold: true, size: 22 })],
          }),
          ...(meta.directorName
            ? [new Paragraph({ children: [run(meta.directorName, { bold: true, size: 22 })] })]
            : []),
          new Paragraph({ children: [run(meta.directorTitle, { bold: true, size: 22 })] }),
          new Paragraph({
            spacing: { after: 180 },
            children: [run(meta.clientFull, { bold: true, size: 22 })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              run('Références : ', { bold: true, size: 21 }),
              run(meta.acceptanceRef, { size: 21 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 180 },
            children: [
              run('Objet : ', { bold: true, size: 22 }),
              run('Nomination du Professionnel de l’expertise comptable', { bold: true, size: 22 }),
            ],
          }),
          new Paragraph({
            spacing: { after: 120 },
            children: [run('Monsieur,', { size: 22 })],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 140 },
            children: [
              run(
                'Nous avons le plaisir d’accepter la mission de tenue intégrale des comptes et de l’établissement des obligations fiscales et sociales liées de votre entreprise.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 140 },
            children: [
              run(
                'Nous déclarons qu’il n’existe pas d’incompatibilité ou autres empêchements à l’exercice de cette fonction.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.JUSTIFIED,
            spacing: { after: 260 },
            children: [
              run(
                'Nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier la mission d’accompagnement comptable et fiscal de votre entreprise.',
                { size: 22 },
              ),
            ],
          }),
          new Paragraph({
            spacing: { before: 120, after: 220 },
            children: [run(meta.cabinetName.toUpperCase(), { bold: true, size: 22 })],
          }),
          new Paragraph({
            spacing: { after: 40 },
            children: [run('________________', { size: 22 })],
          }),
          ...(meta.signatoryName
            ? [new Paragraph({ children: [run(meta.signatoryName, { bold: true, size: 22 })] })]
            : []),
          ...(meta.signatoryTitle
            ? [new Paragraph({ children: [run(meta.signatoryTitle, { size: 20 })] })]
            : []),
          ...(meta.signatoryRef
            ? [
                new Paragraph({
                  spacing: { before: 20 },
                  children: [run(meta.signatoryRef, { size: 19 })],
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
 * 2. EXPORT PDF DIRECT (.PDF) — TIMES ROMAN, IDENTIQUE AU MODÈLE WORD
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
  logoOrMedia?: LogoAsset | MissionLetterMedia,
): Promise<Buffer> {
  const meta = getLetterMeta(letter);
  const theme = getLetterTheme(letter);
  const bundle = normalizeMediaBundle(logoOrMedia);
  const logoInfo = getLogoInfo(bundle.cabinetLogo);
  const clientLogoInfo = getLogoInfo(bundle.clientLogo);
  const clientImagesInfo = bundle.clientImages
    .map((img) => getLogoInfo(img))
    .filter((x): x is NonNullable<ReturnType<typeof getLogoInfo>> => !!x);
  const black = '#000000';
  const grayMuted = '#444444';
  const headingColor = `#${theme.headingHex}`;
  const modelBlue = `#${theme.listHex}`;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 64, bottom: 58, left: 56, right: 56 },
      bufferPages: true,
      info: {
        Title: pdfSafe(`Lettre de Mission N° ${letter.reference} - ${meta.clientFull}`),
        Author: pdfSafe(meta.cabinetName),
      },
    });

    // Dynamic font family & font size mapping for the entire PDF
    const origFont = doc.font.bind(doc);
    const origFontSize = doc.fontSize.bind(doc);
    doc.font = ((src: any, ...rest: any[]) => {
      if (src === 'Times-Roman') return origFont(theme.pdfFont.regular, ...rest);
      if (src === 'Times-Bold') return origFont(theme.pdfFont.bold, ...rest);
      if (src === 'Times-Italic') return origFont(theme.pdfFont.italic, ...rest);
      if (src === 'Times-BoldItalic') return origFont(theme.pdfFont.boldItalic, ...rest);
      return origFont(src, ...rest);
    }) as any;
    doc.fontSize = ((sz: number) => origFontSize(Math.max(8, sz + theme.pdfSizeDelta))) as any;

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width;
    const leftX = 56;
    const contentWidth = pageWidth - leftX * 2;

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - 68) {
        doc.addPage();
      }
    };

    const drawSectionHeading = (roman: string, title: string) => {
      ensureSpace(36);
      doc.moveDown(0.7);
      doc
        .fillColor(headingColor)
        .font('Times-Bold')
        .fontSize(11)
        .text(pdfSafe(`${roman}.  ${title.toUpperCase()}`), leftX, doc.y, { width: contentWidth });
      doc.moveDown(0.45);
      doc.fillColor(black).font('Times-Roman').fontSize(11);
    };

    const drawSubHeading = (code: string, title: string) => {
      ensureSpace(32);
      doc.moveDown(0.5);
      doc
        .fillColor(headingColor)
        .font('Times-Roman')
        .fontSize(9.5)
        .text(pdfSafe(`${code}. `), leftX, doc.y, { continued: true, width: contentWidth })
        .font('Times-Bold')
        .fontSize(11)
        .text(pdfSafe(title));
      doc.moveDown(0.3);
      doc.fillColor(black).font('Times-Roman').fontSize(11);
    };

    const drawPdfRichBlocks = (
      rawText: string,
      opts: { defaultAsBullets?: boolean; textColor?: string; headingColor?: string } = {},
    ) => {
      const textColor = opts.textColor ?? black;
      const headCol = opts.headingColor ?? headingColor;
      const blocks = parseRichBlocks(rawText, !!opts.defaultAsBullets);

      const pickFont = (s: RichSpan, forceBold = false) => {
        const b = forceBold || !!s.bold;
        const it = !!s.italic;
        if (b && it) return 'Times-BoldItalic';
        if (b) return 'Times-Bold';
        if (it) return 'Times-Italic';
        return 'Times-Roman';
      };

      const renderSpans = (
        spans: RichSpan[],
        x: number,
        y: number,
        width: number,
        size: number,
        color: string,
        align: 'left' | 'justify',
        forceBold = false,
      ) => {
        doc.fillColor(color).fontSize(size);
        for (let i = 0; i < spans.length; i++) {
          const sp = spans[i];
          const isLast = i === spans.length - 1;
          doc.font(pickFont(sp, forceBold));
          const textOpts: any = {
            width,
            align,
            lineGap: 2,
            underline: !!sp.underline,
            continued: !isLast,
          };
          if (i === 0) {
            doc.text(pdfSafe(sp.text), x, y, textOpts);
          } else {
            doc.text(pdfSafe(sp.text), textOpts);
          }
        }
        doc.fillColor(black).font('Times-Roman').fontSize(11);
      };

      for (const b of blocks) {
        if (!b.spans.length) continue;
        if (b.type === 'h1') {
          ensureSpace(28);
          doc.moveDown(0.35);
          renderSpans(b.spans, leftX, doc.y, contentWidth, 12.5, headCol, 'left', true);
          doc.x = leftX;
          doc.moveDown(0.25);
        } else if (b.type === 'h2') {
          ensureSpace(24);
          doc.moveDown(0.25);
          renderSpans(b.spans, leftX, doc.y, contentWidth, 11.5, headCol, 'left', true);
          doc.x = leftX;
          doc.moveDown(0.2);
        } else if (b.type === 'li') {
          ensureSpace(24);
          const startY = doc.y;
          doc.fillColor(black).font('Times-Roman').fontSize(11);
          doc.text('-', leftX + 20, startY, { width: 12 });
          renderSpans(b.spans, leftX + 32, startY, contentWidth - 32, 11, textColor, 'justify', false);
          doc.x = leftX;
          doc.moveDown(0.35);
        } else {
          ensureSpace(20);
          renderSpans(b.spans, leftX, doc.y, contentWidth, 11, textColor, 'justify', false);
          doc.x = leftX;
          doc.moveDown(0.35);
        }
      }
    };

    const drawDashList = (rawText: string, textColor = black) =>
      drawPdfRichBlocks(rawText, { defaultAsBullets: true, textColor, headingColor });

    /* --- PAGE 1 : PAGE DE GARDE (LOGO EN HAUT À GAUCHE + ENCADRÉ FIDÈLE AU MODÈLE) --- */
    if (logoInfo) {
      const dim = fitDimensions(logoInfo.width, logoInfo.height, 190, 84);
      try {
        doc.image(logoInfo.buffer, leftX, 46, {
          width: dim.width,
          height: dim.height,
        });
      } catch {
        // ignore invalid image
      }
    } else {
      doc
        .fillColor(black)
        .font('Times-Bold')
        .fontSize(16)
        .text(pdfSafe(meta.cabinetName.toUpperCase()), leftX, 54, {
          width: contentWidth,
          align: 'left',
        });
    }

    const hasGallery = clientImagesInfo.length > 0;
    const clientLogoDimPdf = clientLogoInfo
      ? fitDimensions(clientLogoInfo.width, clientLogoInfo.height, 160, 66)
      : null;
    const boxTop = hasGallery ? 190 : 250;
    const boxPad = 18;
    let boxHeight = meta.clientSubtitle ? 128 : 104;
    if (clientLogoDimPdf) boxHeight += clientLogoDimPdf.height + 20;

    doc
      .save()
      .rect(leftX, boxTop, contentWidth, boxHeight)
      .strokeColor(`#${theme.coverBorderHex}`)
      .lineWidth(0.9)
      .stroke()
      .restore();
    if (theme.letterStyle === 'modern') {
      doc
        .save()
        .rect(leftX, boxTop, 4, boxHeight)
        .fill(`#${theme.coverBorderHex}`)
        .restore();
    }

    doc
      .fillColor(headingColor)
      .font('Times-Bold')
      .fontSize(15)
      .text(pdfSafe(`Lettre de Mission N° ${letter.reference}`), leftX + boxPad, boxTop + boxPad, {
        width: contentWidth - boxPad * 2,
      });
    doc
      .fillColor(black)
      .moveDown(0.5)
      .font('Times-Bold')
      .fontSize(12.5)
      .text('Pour :', leftX + boxPad, doc.y, { width: contentWidth - boxPad * 2 });
    doc
      .moveDown(0.35)
      .font('Times-Bold')
      .fontSize(14.5)
      .text(pdfSafe(meta.clientFull), leftX + boxPad, doc.y, { width: contentWidth - boxPad * 2 });
    if (meta.clientSubtitle) {
      doc
        .moveDown(0.3)
        .font('Times-Bold')
        .fontSize(11.5)
        .text(pdfSafe(meta.clientSubtitle), leftX + boxPad, doc.y, {
          width: contentWidth - boxPad * 2,
        });
    }
    if (clientLogoInfo && clientLogoDimPdf) {
      const cLogoY = doc.y + 10;
      try {
        doc.image(clientLogoInfo.buffer, leftX + boxPad, cLogoY, {
          width: clientLogoDimPdf.width,
          height: clientLogoDimPdf.height,
        });
      } catch {
        // ignore
      }
    }

    if (hasGallery) {
      const galleryTop = boxTop + boxHeight + 34;
      const gap = 12;
      const count = clientImagesInfo.length;
      const slotW = (contentWidth - gap * (count - 1)) / count;
      const slotH = 124;
      for (let idx = 0; idx < count; idx++) {
        const img = clientImagesInfo[idx];
        const sx = leftX + idx * (slotW + gap);
        doc
          .save()
          .rect(sx, galleryTop, slotW, slotH)
          .strokeColor('#D9D9D9')
          .lineWidth(0.7)
          .stroke()
          .restore();
        const dim = fitDimensions(img.width, img.height, slotW - 10, slotH - 10);
        const ix = sx + (slotW - dim.width) / 2;
        const iy = galleryTop + (slotH - dim.height) / 2;
        try {
          doc.image(img.buffer, ix, iy, { width: dim.width, height: dim.height });
        } catch {
          // ignore
        }
      }
    }

    doc
      .fillColor(black)
      .font('Times-Bold')
      .fontSize(12)
      .text(pdfSafe(meta.monthYear), leftX, doc.page.height - 110, {
        width: contentWidth,
        align: 'center',
      });

    /* --- PAGE 2+ : CORPS DE LA LETTRE --- */
    doc.addPage();
    doc
      .fillColor(black)
      .font('Times-Roman')
      .fontSize(11)
      .text(pdfSafe(`Abidjan, le ${meta.formattedDate}`), leftX, doc.y, { width: contentWidth });
    doc.moveDown(0.8);
    doc.font('Times-Bold').text("A l'attention de :");
    doc.moveDown(0.25);
    if (meta.directorName) doc.font('Times-Bold').text(pdfSafe(meta.directorName));
    doc.font('Times-Bold').text(pdfSafe(meta.directorTitle));
    doc.font('Times-Bold').text(pdfSafe(meta.clientFull));

    doc.moveDown(0.9);
    doc
      .font('Times-Bold')
      .text('Objet : ', { continued: true })
      .font('Times-Italic')
      .text(
        pdfSafe(
          "Lettre de mission pour la mise en oeuvre d'une mission de tenue comptable, d'établissement des déclarations fiscales et sociales et d'élaboration d'états financiers.",
        ),
        { align: 'justify' },
      );

    doc.moveDown(0.8);
    doc.font('Times-Roman').text('Monsieur,');
    doc.moveDown(0.45);
    doc.text(
      pdfSafe(
        "Vous avez bien voulu nous consulter en qualité de professionnel de l'expertise comptable et de la paie pour vous assister dans la gestion comptable, fiscale et sociale suivie de l'élaboration des états financiers de votre entreprise et nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier cette mission.",
      ),
      { align: 'justify', lineGap: 2 },
    );

    if (letter.activity_description || letter.client_address) {
      drawSectionHeading('I', 'VOTRE ENTREPRISE');
      if (letter.activity_description) {
        drawPdfRichBlocks(String(letter.activity_description), {
          defaultAsBullets: false,
          textColor: black,
          headingColor,
        });
      }
      if (letter.client_address) {
        doc
          .font('Times-Bold')
          .text(
            pdfSafe(`Le siège de ${meta.clientName} est basé à ${String(letter.client_address).trim()}.`),
            leftX,
            doc.y,
            { width: contentWidth },
          )
          .font('Times-Roman');
      }
    }

    drawSectionHeading('II', "NOTRE COMPRÉHENSION DE VOS ATTENTES ET LA DÉFINITION DES PÉRIMÈTRES D'INTERVENTION");
    doc.text(
      pdfSafe(
        "Selon notre compréhension de vos attentes, nous vous prions de bien vouloir trouver dans ce qui suit notre offre technique et financière fixant les différents périmètres d'intervention et les modalités financières. Nous vous confirmons par ailleurs notre disponibilité à échanger avec vous sur les termes de la présente lettre de mission.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 2 },
    );
    doc.moveDown(0.45);
    doc
      .font('Times-Bold')
      .text(
        pdfSafe(
          "Notre périmètre d'intervention portant sur les travaux comptables, fiscaux et sociaux limités aux déclarations est décliné comme suit :",
        ),
        leftX,
        doc.y,
        { width: contentWidth, align: 'justify' },
      )
      .font('Times-Roman');
    doc.moveDown(0.35);
    drawDashList(meta.missions.map((m) => m.label).join('\n'), modelBlue);

    if (letter.specificities) {
      drawSubHeading('II.2', 'Spécificités sectorielles');
      doc.text(
        pdfSafe(
          "Au regard de la spécificité de votre secteur d'activité, nous mettrons un accent particulier sur les aspects suivants :",
        ),
        leftX,
        doc.y,
        { width: contentWidth, align: 'justify' },
      );
      doc.moveDown(0.35);
      drawDashList(String(letter.specificities), modelBlue);
    }

    if (letter.internal_controls) {
      drawSubHeading('II.3', `Obligations de contrôle interne et responsabilité de ${meta.clientName}`);
      doc.text(
        pdfSafe(
          `Face au risque fiscal élevé en Côte d'Ivoire et notamment dans le secteur, il est impératif que ${meta.clientName} s'assure de disposer des pièces justificatives suivantes :`,
        ),
        leftX,
        doc.y,
        { width: contentWidth, align: 'justify' },
      );
      doc.moveDown(0.35);
      drawDashList(String(letter.internal_controls), modelBlue);
      doc
        .moveDown(0.2)
        .fillColor(modelBlue)
        .font('Times-Bold')
        .text(
          pdfSafe(
            'Le cabinet se décharge de toute réintégration fiscale si ces pièces font défaut ou ne sont pas conformes aux dispositions.',
          ),
          leftX,
          doc.y,
          { width: contentWidth, align: 'justify' },
        )
        .fillColor(black)
        .font('Times-Roman');
    }

    drawSectionHeading('III', 'CALENDRIER DE COLLABORATION ET HONORAIRES');
    drawDashList(
      `Fréquence des livrables : Date limite de remise des pièces par ${meta.clientName} avant le 5 de chaque mois pour la TVA due le 15 ou le 20 selon la classification DGI.\nModalités financières : Montant des honoraires mensuels, frais de dossier pour l'établissement du bilan et conditions de révision du contrat.`,
      modelBlue,
    );

    ensureSpace(34);
    doc.moveDown(0.3);
    doc
      .fillColor(black)
      .font('Times-Roman')
      .fontSize(9.5)
      .text('III.1.  ', leftX, doc.y, { continued: true, width: contentWidth })
      .fontSize(11)
      .text(pdfSafe("Nos honoraires pour l'ensemble des missions ci-dessus mentionnées"));
    doc.moveDown(0.45);

    // Table Honoraires — IDENTIQUE au modèle (bordures noires, fond blanc, Mensuel grisé si 0, TOTAL droite)
    const col1W = Math.round(contentWidth * 0.68);
    const col2W = Math.round(contentWidth * 0.16);
    const col3W = contentWidth - col1W - col2W;

    const drawCellBorders = (x: number, y: number, w: number, h: number, fill?: string) => {
      if (fill) doc.save().rect(x, y, w, h).fill(fill).restore();
      doc.save().rect(x, y, w, h).strokeColor(black).lineWidth(0.75).stroke().restore();
    };

    const drawTableHeader = () => {
      ensureSpace(24);
      const y = doc.y;
      const headFill = theme.tableHeaderFill ? `#${theme.tableHeaderFill}` : undefined;
      drawCellBorders(leftX, y, col1W, 20, headFill);
      drawCellBorders(leftX + col1W, y, col2W, 20, headFill);
      drawCellBorders(leftX + col1W + col2W, y, col3W, 20, headFill);
      doc.fillColor(headingColor).font('Times-Bold').fontSize(9.5);
      doc.text('Rubriques', leftX + 4, y + 5, { width: col1W - 8, align: 'center' });
      doc.text('Mensuel', leftX + col1W + 4, y + 5, { width: col2W - 8, align: 'center' });
      doc.text('Annuel', leftX + col1W + col2W + 4, y + 5, { width: col3W - 8, align: 'center' });
      doc.fillColor(black);
      doc.y = y + 20;
    };

    drawTableHeader();
    for (const m of meta.missions) {
      const hasMonthly = Number(m.monthly) > 0;
      const label = pdfSafe(`- ${String(m.label || '').replace(/^[-•]\s*/, '')}`);
      doc.font('Times-Roman').fontSize(9.5);
      const rowHeight = Math.max(
        22,
        doc.heightOfString(label, { width: col1W - 14 }) + 12,
      );
      if (doc.y + rowHeight > doc.page.height - 68) {
        doc.addPage();
        drawTableHeader();
      }
      const y = doc.y;
      drawCellBorders(leftX, y, col1W, rowHeight);
      drawCellBorders(leftX + col1W, y, col2W, rowHeight, hasMonthly ? undefined : '#7F7F7F');
      drawCellBorders(leftX + col1W + col2W, y, col3W, rowHeight);

      const midY = y + Math.max(5, Math.round((rowHeight - 10) / 2));
      doc.fillColor(black).font('Times-Roman').fontSize(9.5);
      doc.text(label, leftX + 7, y + 6, { width: col1W - 14 });
      if (hasMonthly) {
        doc.text(formatFcfa(Number(m.monthly)), leftX + col1W + 4, midY, {
          width: col2W - 8,
          align: 'center',
        });
      }
      doc.text(formatFcfa(Number(m.annual)), leftX + col1W + col2W + 4, midY, {
        width: col3W - 8,
        align: 'right',
      });
      doc.y = y + rowHeight;
    }

    // TOTAL row
    ensureSpace(26);
    const totalY = doc.y;
    drawCellBorders(leftX, totalY, col1W, 22);
    drawCellBorders(leftX + col1W, totalY, col2W, 22);
    drawCellBorders(leftX + col1W + col2W, totalY, col3W, 22);
    doc.fillColor(black).font('Times-Bold').fontSize(10);
    doc.text('TOTAL', leftX + 6, totalY + 6, { width: col1W - 12, align: 'right' });
    doc.text(formatFcfa(meta.totalAnnual), leftX + col1W + col2W + 4, totalY + 6, {
      width: col3W - 8,
      align: 'right',
    });
    doc.y = totalY + 30;

    doc
      .fillColor(black)
      .font('Times-Bold')
      .fontSize(11)
      .text(pdfSafe(`Forfait annuel de ${meta.totalWords}. /`), leftX, doc.y, {
        width: contentWidth,
      });
    doc.moveDown(0.6);
    doc
      .font('Times-Roman')
      .fontSize(10.5)
      .text(
        pdfSafe(
          'Nous vous prions de bien vouloir nous retourner un exemplaire du présent contrat revêtu de votre signature, accompagné de ses annexes paraphées.',
        ),
        leftX,
        doc.y,
        { width: contentWidth, align: 'justify', lineGap: 2 },
      );
    doc.moveDown(0.35);
    doc.text(
      pdfSafe(
        "Un calendrier de nos interventions, précisant nos intervenants, vous sera adressé dès l'acceptation par vos soins de cette mission ainsi qu'une liste des documents à mettre à notre disposition.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 2 },
    );
    doc.moveDown(0.35);
    doc.text(
      pdfSafe(
        "Vous remerciant de la confiance que vous nous témoignez, nous vous prions d'agréer, Monsieur, l'expression de nos sentiments distingués.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 2 },
    );

    ensureSpace(88);
    doc.moveDown(1);
    doc.font('Times-Bold').fontSize(11).text(pdfSafe(meta.cabinetName.toUpperCase()), { align: 'right' });
    doc.moveDown(1.2);
    doc.font('Times-Roman').fontSize(10.5).text('________________', { align: 'right' });
    if (meta.signatoryName) {
      doc.font('Times-Bold').fontSize(11).text(pdfSafe(meta.signatoryName), { align: 'right' });
    }
    if (meta.signatoryTitle) {
      doc.font('Times-Roman').fontSize(10).text(pdfSafe(meta.signatoryTitle), { align: 'right' });
    }
    if (meta.signatoryRef) {
      doc.font('Times-Roman').fontSize(9.5).text(pdfSafe(meta.signatoryRef), { align: 'right' });
    }

    /* --- CONDITIONS GÉNÉRALES --- */
    doc.addPage();
    doc
      .fillColor(headingColor)
      .font('Times-Bold')
      .fontSize(12)
      .text('CONDITIONS GÉNÉRALES', leftX, doc.y, { width: contentWidth, align: 'center' });
    doc.fillColor(black).moveDown(0.8);

    if (/<\/?(?:b|strong|i|em|u|h[1-4]|p|div|ul|ol|li|br)\b/i.test(String(letter.general_conditions || ''))) {
      drawPdfRichBlocks(
        String(letter.general_conditions)
          .replace(/\{\{CABINET\}\}/g, meta.cabinetName)
          .replace(/\{\{CLIENT\}\}/g, meta.clientFull)
          .replace(/\{\{DATE\}\}/g, meta.formattedDate),
        { defaultAsBullets: false, textColor: black, headingColor },
      );
    } else {
      for (const clause of meta.clauses) {
        ensureSpace(44);
        doc
          .fillColor(headingColor)
          .font('Times-Bold')
          .fontSize(10.5)
          .text(pdfSafe(clause.title), leftX, doc.y, { width: contentWidth });
        doc.moveDown(0.15);
        doc.fillColor(black).font('Times-Roman').fontSize(10);
        for (const p of clause.paragraphs) {
          ensureSpace(22);
          doc.text(pdfSafe(p), leftX, doc.y, { width: contentWidth, align: 'justify', lineGap: 1.5 });
          doc.moveDown(0.25);
        }
        doc.moveDown(0.25);
      }
    }

    ensureSpace(145);
    doc.moveDown(0.6);
    doc
      .fillColor(black)
      .font('Times-Roman')
      .fontSize(10)
      .text('En deux exemplaires originaux, dont un remis au client.', leftX, doc.y, {
        width: contentWidth,
      });
    doc
      .moveDown(0.3)
      .font('Times-Italic')
      .text('Bon pour accord,', leftX, doc.y, { width: contentWidth, align: 'center' });
    doc
      .moveDown(0.3)
      .font('Times-Roman')
      .text(pdfSafe(`A Abidjan, le ${meta.formattedDate}`), leftX, doc.y, { width: contentWidth });
    doc.moveDown(0.6);

    const sigY = doc.y;
    const halfW = contentWidth / 2;
    doc
      .save()
      .rect(leftX, sigY, halfW, 86)
      .rect(leftX + halfW, sigY, halfW, 86)
      .strokeColor('#BFBFBF')
      .lineWidth(0.7)
      .stroke()
      .restore();
    doc
      .fillColor(black)
      .font('Times-Bold')
      .fontSize(10)
      .text(pdfSafe(meta.signatoryName || meta.cabinetName), leftX + 6, sigY + 12, {
        width: halfW - 12,
        align: 'center',
      });
    doc
      .font('Times-Roman')
      .fontSize(9.5)
      .text("Le professionnel de l'expertise comptable", leftX + 6, sigY + 28, {
        width: halfW - 12,
        align: 'center',
      });

    let rightY = sigY + 12;
    if (meta.directorName) {
      doc
        .font('Times-Bold')
        .fontSize(10)
        .text(pdfSafe(meta.directorName), leftX + halfW + 6, rightY, {
          width: halfW - 12,
          align: 'center',
        });
      rightY += 15;
    }
    doc
      .font('Times-Roman')
      .fontSize(9.5)
      .text(pdfSafe(meta.directorTitle), leftX + halfW + 6, rightY, {
        width: halfW - 12,
        align: 'center',
      });
    doc
      .font('Times-Bold')
      .fontSize(10)
      .text(pdfSafe(meta.clientFull), leftX + halfW + 6, rightY + 15, {
        width: halfW - 12,
        align: 'center',
      });

    /* --- LETTRE D'ACCEPTATION (DERNIÈRE PAGE) --- */
    doc.addPage();
    doc
      .fillColor(black)
      .font('Times-Roman')
      .fontSize(11)
      .text(pdfSafe(`Abidjan, le ${meta.formattedDate}`), leftX, doc.y, { width: contentWidth });
    doc.moveDown(1.1);
    doc.font('Times-Bold').text("A l'attention de :");
    doc.moveDown(0.25);
    if (meta.directorName) doc.font('Times-Bold').text(pdfSafe(meta.directorName));
    doc.font('Times-Bold').text(pdfSafe(meta.directorTitle));
    doc.font('Times-Bold').text(pdfSafe(meta.clientFull));
    doc.moveDown(1);
    doc
      .font('Times-Bold')
      .fontSize(10.5)
      .text('Références : ', { continued: true })
      .font('Times-Roman')
      .text(pdfSafe(meta.acceptanceRef));
    doc.moveDown(0.5);
    doc
      .font('Times-Bold')
      .fontSize(11)
      .text('Objet : ', { continued: true })
      .text(pdfSafe("Nomination du Professionnel de l'expertise comptable"));
    doc.moveDown(1);
    doc.font('Times-Roman').fontSize(11).text('Monsieur,');
    doc.moveDown(0.5);
    doc.text(
      pdfSafe(
        "Nous avons le plaisir d'accepter la mission de tenue intégrale des comptes et de l'établissement des obligations fiscales et sociales liées de votre entreprise.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 3 },
    );
    doc.moveDown(0.7);
    doc.text(
      pdfSafe(
        "Nous déclarons qu'il n'existe pas d'incompatibilité ou autres empêchements à l'exercice de cette fonction.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 3 },
    );
    doc.moveDown(0.7);
    doc.text(
      pdfSafe(
        "Nous vous remercions de la confiance que vous nous témoignez en envisageant de nous confier la mission d'accompagnement comptable et fiscal de votre entreprise.",
      ),
      leftX,
      doc.y,
      { width: contentWidth, align: 'justify', lineGap: 3 },
    );
    doc.moveDown(2);
    doc.font('Times-Bold').fontSize(11).text(pdfSafe(meta.cabinetName.toUpperCase()));
    doc.moveDown(1.8);
    doc.font('Times-Roman').fontSize(11).text('________________');
    doc.moveDown(0.25);
    if (meta.signatoryName) doc.font('Times-Bold').fontSize(11).text(pdfSafe(meta.signatoryName));
    if (meta.signatoryTitle) doc.font('Times-Roman').fontSize(10).text(pdfSafe(meta.signatoryTitle));
    if (meta.signatoryRef) doc.font('Times-Roman').fontSize(9.5).text(pdfSafe(meta.signatoryRef));

    /* --- EN-TÊTES & PIEDS DE PAGE SUR PAGES 2..N --- */
    const range = doc.bufferedPageRange();
    const totalPages = range.count;
    const pdfFooterText = pdfSafe(
      `${meta.cabinetName}${meta.cabinetNetwork ? ' - ' + meta.cabinetNetwork : ''}`,
    );
    for (let i = 1; i < totalPages; i++) {
      doc.switchToPage(range.start + i);
      const savedTop = doc.page.margins.top;
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.top = 0;
      doc.page.margins.bottom = 0;

      if (logoInfo) {
        const hDim = fitDimensions(logoInfo.width, logoInfo.height, 110, 32);
        try {
          doc.image(logoInfo.buffer, leftX, 18, { width: hDim.width, height: hDim.height });
        } catch {
          // ignore
        }
      }
      doc
        .fillColor(grayMuted)
        .font('Times-Bold')
        .fontSize(8.5)
        .text(pdfSafe(`LETTRE DE MISSION N° ${letter.reference}`), leftX, 28, {
          width: contentWidth,
          align: 'right',
          lineBreak: false,
        });

      const footY = doc.page.height - 38;
      doc
        .fillColor(grayMuted)
        .font('Times-Roman')
        .fontSize(8.5)
        .text(pdfFooterText, leftX, footY, {
          width: contentWidth - 80,
          align: 'left',
          lineBreak: false,
        });
      doc.text(`Page ${i + 1}/${totalPages}`, leftX, footY, {
        width: contentWidth,
        align: 'right',
        lineBreak: false,
      });

      doc.page.margins.top = savedTop;
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}
