import { ChangeDetectorRef, Component, DestroyRef, NgZone, OnInit, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { DemoState } from '../demo/demo.state';
import { OrganisationWebsite, WebsitePost } from '../../workspace/workspace.models';

declare const __KORA_API_BASE__: string;

@Component({
  selector: 'kora-public-site',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './site.component.html',
})
export class PublicSiteComponent implements OnInit {
  readonly demoState = inject(DemoState);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  slug = '';
  loading = true;
  error = '';
  submitting = false;
  submitted = false;
  submitSuccessMessage = '';

  website: OrganisationWebsite | null = null;
  posts: WebsitePost[] = [];
  visiblePostsLimit = 6;

  get visiblePosts(): WebsitePost[] {
    return this.posts.slice(0, this.visiblePostsLimit);
  }

  showMorePosts() {
    this.visiblePostsLimit += 6;
  }

  get isDemo(): boolean {
    return this.slug === 'demo' || this.slug === 'kora-services' || !this.slug;
  }

  get whatsappUrl(): string {
    const raw = this.website?.whatsapp?.replace(/[^0-9]/g, '') || '';
    return raw ? `https://wa.me/${raw}` : '';
  }

  get telUrl(): string {
    const raw = this.website?.phone?.replace(/\s+/g, '') || '';
    return raw ? `tel:${raw}` : '';
  }

  ngOnInit() {
    this.extractSlug();
    void this.loadSite();

    if (typeof window !== 'undefined') {
      const onPop = () => {
        const oldSlug = this.slug;
        this.extractSlug();
        if (this.slug !== oldSlug) {
          void this.loadSite();
        }
      };
      window.addEventListener('popstate', onPop);
      this.destroyRef.onDestroy(() => window.removeEventListener('popstate', onPop));
    }
  }

  scrollTo(id: string) {
    if (typeof document !== 'undefined') {
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }

  extractSlug() {
    if (typeof window === 'undefined') {
      this.slug = 'kora-services';
      return;
    }

    // 1. Path check: /site/mon-entreprise or /site
    const path = window.location.pathname.replace(/\/+$/, '');
    if (path.startsWith('/site/')) {
      this.slug = decodeURIComponent(path.slice(6).trim());
      return;
    }
    if (path === '/site') {
      this.slug = 'demo';
      return;
    }

    // 2. Hash check: #site/mon-entreprise (backward compatibility + remove # from URL)
    const hash = window.location.hash;
    if (hash.startsWith('#site/')) {
      this.slug = decodeURIComponent(hash.slice(6).trim());
      if (this.slug) {
        try {
          history.replaceState(null, '', `/site/${encodeURIComponent(this.slug)}`);
        } catch (_) {}
      }
      return;
    }
    if (hash === '#site') {
      this.slug = 'demo';
      try {
        history.replaceState(null, '', '/site');
      } catch (_) {}
      return;
    }

    // Query param check: ?site=mon-entreprise
    const params = new URLSearchParams(window.location.search);
    if (params.get('site')) {
      this.slug = params.get('site')!.trim();
      return;
    }

    // Hostname check: slug.koradesk.net or custom domain
    const host = window.location.hostname.toLowerCase();
    if (
      host !== 'koradesk.net' &&
      host !== 'www.koradesk.net' &&
      host !== 'app.koradesk.net' &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !/^[0-9.]+$/.test(host)
    ) {
      if (host.endsWith('.koradesk.net')) {
        this.slug = host.replace('.koradesk.net', '');
      } else {
        this.slug = host;
      }
      return;
    }

    this.slug = 'demo';
  }

  async loadSite() {
    this.loading = true;
    this.error = '';
    this.cdr.markForCheck();

    // If in demo mode or fallback
    if (this.isDemo) {
      this.zone.run(() => {
        this.website = this.demoState.demoWebsite;
        this.posts = this.demoState.demoPosts;
        this.loading = false;
        this.cdr.detectChanges();
      });
      return;
    }

    try {
      const res = await fetch(`${__KORA_API_BASE__}/website/public/${encodeURIComponent(this.slug)}`);
      if (!res.ok) {
        throw new Error('Ce site vitrine est actuellement indisponible ou n’existe pas.');
      }
      const data = await res.json();
      this.zone.run(() => {
        this.website = data.website;
        this.posts = data.posts || [];
        this.loading = false;
        this.cdr.detectChanges();
      });
    } catch (err: any) {
      this.zone.run(() => {
        this.error = err?.message || 'Erreur lors du chargement du site';
        this.loading = false;
        this.cdr.detectChanges();
      });
    } finally {
      this.zone.run(() => {
        this.loading = false;
        this.cdr.detectChanges();
      });
    }
  }

  async submitContact(
    nameInput: HTMLInputElement,
    emailInput: HTMLInputElement,
    subjectInput: HTMLInputElement,
    messageInput: HTMLTextAreaElement,
  ) {
    const name = nameInput.value.trim();
    const email = emailInput.value.trim();
    const subject = subjectInput.value.trim() || 'Demande de renseignement';
    const message = messageInput.value.trim();

    if (!name || !message) {
      alert('Veuillez renseigner votre nom et votre message.');
      return;
    }
    if (!email || !email.includes('@')) {
      alert('Veuillez renseigner une adresse email valide.');
      return;
    }

    this.submitting = true;
    this.error = '';

    if (this.isDemo) {
      // Simulate ticket creation inside DemoState
      setTimeout(() => {
        this.zone.run(() => {
          this.demoState.tickets.unshift({
            id: Math.floor(100 + Math.random() * 900),
            org: this.demoState.org,
            title: `[Site Web] ${subject} - ${name}`,
            description: `Demande reçue via le site vitrine :\n• Contact : ${name}\n• Email : ${email}\n• Objet : ${subject}\n\nMessage :\n${message}`,
            priority: 'Normale',
            status: 'À traiter',
            category: 'Commercial',
            owner: 'Awa Kouamé',
            comments: [],
          });
          this.submitting = false;
          this.submitted = true;
          this.submitSuccessMessage = `Votre message a bien été transmis à l'équipe de ${this.website?.title || 'l’entreprise'}. Un ticket a été automatiquement créé dans leur KoraDesk !`;
          nameInput.value = '';
          emailInput.value = '';
          subjectInput.value = '';
          messageInput.value = '';
          this.cdr.detectChanges();
        });
      }, 400);
      return;
    }

    try {
      const res = await fetch(`${__KORA_API_BASE__}/website/public/${encodeURIComponent(this.slug)}/contact`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, subject, message }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.message || 'Impossible d’envoyer votre demande');
      }
      this.zone.run(() => {
        this.submitted = true;
        this.submitSuccessMessage = data.message || 'Votre message a été transmis avec succès.';
        nameInput.value = '';
        emailInput.value = '';
        subjectInput.value = '';
        messageInput.value = '';
        this.cdr.detectChanges();
      });
    } catch (err: any) {
      alert(err.message || 'Erreur lors de l’envoi de votre message');
    } finally {
      this.zone.run(() => {
        this.submitting = false;
        this.cdr.detectChanges();
      });
    }
  }

  backToKoraDesk() {
    this.demoState.openApp();
  }

  backToHome() {
    this.demoState.home();
  }
}
