import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  SimpleChanges,
  ViewChild,
} from '@angular/core';

const ALLOWED_TAGS = new Set([
  'B',
  'STRONG',
  'I',
  'EM',
  'U',
  'H1',
  'H2',
  'H3',
  'H4',
  'P',
  'DIV',
  'BR',
  'UL',
  'OL',
  'LI',
]);

export function sanitizeRichHtml(raw: string): string {
  if (!raw || typeof document === 'undefined') return String(raw || '');
  const container = document.createElement('div');
  container.innerHTML = raw;

  const cleanNode = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT') return '';

    const inner = Array.from(el.childNodes).map(cleanNode).join('');
    if (!ALLOWED_TAGS.has(tag)) return inner;
    if (tag === 'BR') return '<br>';
    const mapped =
      tag === 'STRONG'
        ? 'b'
        : tag === 'EM'
          ? 'i'
          : tag === 'H1' || tag === 'H2'
            ? 'h3'
            : tag.toLowerCase();
    return `<${mapped}>${inner}</${mapped}>`;
  };

  return Array.from(container.childNodes).map(cleanNode).join('').trim();
}

export function plainBulletsToRichHtml(raw: string): string {
  const src = String(raw || '').trim();
  if (!src) return '';
  if (/<\/?(?:b|strong|i|em|u|h[1-4]|p|div|ul|ol|li|br)\b/i.test(src)) {
    return sanitizeRichHtml(src);
  }
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const lines = src
    .split('\n')
    .map((l) => l.trim().replace(/^[•\-\*▪◦–—]+\s*/, '').trim())
    .filter(Boolean);
  if (!lines.length) return '';
  const items = lines.map((line) => {
    const colon = line.indexOf(':');
    if (colon > 1 && colon <= 70) {
      const lead = line.slice(0, colon).trim();
      const rest = line.slice(colon + 1).trim();
      if (lead && rest) return `<li><b>${escape(lead)} :</b> ${escape(rest)}</li>`;
    }
    return `<li>${escape(line)}</li>`;
  });
  return `<ul>${items.join('')}</ul>`;
}

export function plainParagraphsToRichHtml(raw: string): string {
  const src = String(raw || '').trim();
  if (!src) return '';
  if (/<\/?(?:b|strong|i|em|u|h[1-4]|p|div|ul|ol|li|br)\b/i.test(src)) {
    return sanitizeRichHtml(src);
  }
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const blocks = src
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
  return blocks
    .map((block) => {
      const lines = block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length >= 2 && lines[0].length <= 85 && !/[.,;]$/.test(lines[0])) {
        return `<h4>${escape(lines[0])}</h4>${lines
          .slice(1)
          .map((l) => `<p>${escape(l)}</p>`)
          .join('')}`;
      }
      return lines.map((l) => `<p>${escape(l)}</p>`).join('');
    })
    .join('');
}

@Component({
  selector: 'kora-rich-editor',
  standalone: true,
  template: `
    <div class="kora-rich-wrap">
      <div class="kora-rich-toolbar" role="toolbar" aria-label="Mise en forme">
        <button type="button" class="rt-btn" title="Gras (Ctrl+B)" (mousedown)="exec($event, 'bold')">
          <strong>G</strong>
        </button>
        <button type="button" class="rt-btn" title="Italique (Ctrl+I)" (mousedown)="exec($event, 'italic')">
          <em>I</em>
        </button>
        <button type="button" class="rt-btn" title="Souligné (Ctrl+U)" (mousedown)="exec($event, 'underline')">
          <u>S</u>
        </button>
        <span class="rt-sep"></span>
        <button type="button" class="rt-btn rt-label" title="Grand titre" (mousedown)="formatBlock($event, 'H3')">
          Titre
        </button>
        <button type="button" class="rt-btn rt-label" title="Sous-titre" (mousedown)="formatBlock($event, 'H4')">
          Sous-titre
        </button>
        <button type="button" class="rt-btn rt-label" title="Texte normal" (mousedown)="formatBlock($event, 'P')">
          Normal
        </button>
        <span class="rt-sep"></span>
        <button type="button" class="rt-btn rt-label" title="Liste à puces" (mousedown)="exec($event, 'insertUnorderedList')">
          • Liste
        </button>
        <button type="button" class="rt-btn" title="Effacer le style" (mousedown)="exec($event, 'removeFormat')">
          ⌫
        </button>
      </div>
      <div
        #editable
        class="kora-rich-body"
        contenteditable="true"
        [style.minHeight.px]="minHeight"
        [attr.data-placeholder]="placeholder"
        (input)="onInput()"
        (blur)="onInput()"
        (paste)="onPaste($event)"
      ></div>
    </div>
  `,
})
export class RichEditorComponent implements AfterViewInit, OnChanges {
  @Input() value = '';
  @Input() placeholder = 'Saisissez votre texte…';
  @Input() minHeight = 88;
  @Output() valueChange = new EventEmitter<string>();

  @ViewChild('editable') editableRef?: ElementRef<HTMLDivElement>;
  private lastEmitted = '';

  ngAfterViewInit() {
    this.syncDomFromInput();
  }

  ngOnChanges(changes: SimpleChanges) {
    if (changes['value'] && this.editableRef) {
      const next = String(this.value || '');
      if (next !== this.lastEmitted) {
        this.syncDomFromInput();
      }
    }
  }

  private syncDomFromInput() {
    const el = this.editableRef?.nativeElement;
    if (!el) return;
    const clean = sanitizeRichHtml(this.value || '');
    el.innerHTML = clean;
    this.lastEmitted = clean;
  }

  exec(event: MouseEvent, command: string) {
    event.preventDefault();
    this.editableRef?.nativeElement.focus();
    try {
      document.execCommand(command, false);
    } catch {
      // ignore unsupported command
    }
    this.onInput();
  }

  formatBlock(event: MouseEvent, tag: 'H3' | 'H4' | 'P') {
    event.preventDefault();
    this.editableRef?.nativeElement.focus();
    try {
      document.execCommand('formatBlock', false, tag);
    } catch {
      // ignore
    }
    this.onInput();
  }

  onPaste(event: ClipboardEvent) {
    event.preventDefault();
    const html = event.clipboardData?.getData('text/html') || '';
    const text = event.clipboardData?.getData('text/plain') || '';
    const cleaned = html
      ? sanitizeRichHtml(html)
      : text
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/\r?\n/g, '<br>');
    try {
      document.execCommand('insertHTML', false, cleaned);
    } catch {
      // fallback
    }
    this.onInput();
  }

  onInput() {
    const el = this.editableRef?.nativeElement;
    if (!el) return;
    const raw = el.innerHTML;
    const plain = (el.textContent || '').trim();
    const sanitized = plain ? sanitizeRichHtml(raw) : '';
    this.lastEmitted = sanitized;
    this.valueChange.emit(sanitized);
  }
}
