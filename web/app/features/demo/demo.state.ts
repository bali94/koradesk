import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { DestroyRef, Injectable, NgZone, inject } from '@angular/core';
import { sectorTemplates } from '../../../../api/sectors';
import { Notice } from '../notifications/notifications.component';
import { OrganisationWebsite, WebsitePost } from '../../workspace/workspace.models';
declare const __KORA_LOCAL__: boolean;
type Ticket = {
  id: number;
  org: string;
  title: string;
  priority: string;
  status: string;
  owner: string;
  category: string;
  comments: string[];
  description: string;
};
@Injectable()
export class DemoState {
  notificationTarget: Notice | null = null;
  openDemoNotice(n: Notice) {
    this.notificationTarget = {
      ...n,
    };
    this.view = 'Messagerie';
  }
  demoTeamMembers = [
    {
      id: 'awa',
      name: 'Awa Kouamé',
      role: 'admin',
    },
    {
      id: 'amadou',
      name: 'Amadou Touré',
      role: 'member',
    },
    {
      id: 'fatou',
      name: 'Fatou Diop',
      role: 'member',
    },
  ];
  get demoTeamProjects() {
    return this.projects.map((p, i) => ({
      id: this.org + '-' + i,
      title: this.org === 'Kora Services' ? p.title : p.business,
    }));
  }
  dropTicket(event: CdkDragDrop<string>) {
    const ticket = event.item.data as Ticket;
    if (this.suspended || ticket.org !== this.org || !this.statuses.includes(event.container.data))
      return;
    ticket.status = event.container.data;
  }
  categories = sectorTemplates[0].categories;
  categoryFilter = '';
  useCases = [
    {
      id: 'business',
      label: 'Entreprises & PME',
      title: 'Chaque service garde le cap.',
      description:
        'Réunissez les demandes internes, les projets clients et les échanges d’équipe avec suivi du temps et messagerie instantanée.',
      examples: [
        'Pointage des heures d’arrivée & de départ',
        'Temps passé par projet & par collaborateur',
        'Messagerie instantanée d’équipe & groupes',
      ],
    },
    {
      id: 'it',
      label: 'Informatique & Support',
      title: 'Du signalement à la résolution.',
      description:
        'Centralisez les incidents avec panneau latéral rapide, mentions @ pour escalader et notifications directes en temps réel.',
      examples: [
        'Attribution de ticket au support N2',
        'Discussion privée 1-à-1 avec le technicien',
        'Chronométrage et imputation d’heures par ticket',
      ],
    },
    {
      id: 'industry',
      label: 'Industrie & Ateliers',
      title: 'Des interventions bien coordonnées.',
      description:
        'Partagez les priorités entre maintenance, production et qualité avec pointages d’arrivée/départ et temps par projet.',
      examples: [
        'Pointage arrivée & départ des équipes d’atelier',
        'Temps passé par machine et par projet',
        'Synthèse annuelle et mensuelle par employé',
      ],
    },
    {
      id: 'nonprofit',
      label: 'Associations & ONG',
      title: 'Les équipes terrain avancent ensemble.',
      description:
        'Organisez les missions, suivez le temps des intervenants et coordonnez les équipes par messagerie de groupe.',
      examples: [
        'Pointage des heures de mission terrain',
        'Temps par intervenant ventilé par mois/année',
        'Validation des étapes de distribution',
      ],
    },
    {
      id: 'property',
      label: 'Immobilier & Facilities',
      title: 'Chaque site a son suivi.',
      description:
        'Regroupez les demandes des occupants, le suivi des prestataires et les délais d’intervention.',
      examples: [
        'Demande de réparation avec photos',
        'Attribution à un prestataire dédié',
        'Validation de l’état d’avancement',
      ],
    },
    {
      id: 'education',
      label: 'Écoles & Formation',
      title: 'L’organisation au service de la formation.',
      description:
        'Coordonnez les demandes administratives, les équipements et les plannings d’examens en équipe.',
      examples: [
        'Demande de matériel pédagogique',
        'Maintenance des salles informatiques',
        'Organisation d’un concours ou examen',
      ],
    },
  ];
  get activeUseCase() {
    return this.useCases.find((s) => s.id === this.sector) ?? this.useCases[0];
  }
  localEnabled = __KORA_LOCAL__;
  isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as any)?.standalone === true
    );
  }
  isClientSubdomain(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    if (!host.endsWith('.koradesk.net')) return false;
    const sub = host.slice(0, -'.koradesk.net'.length);
    return !!sub && !sub.includes('.') && sub !== 'www' && sub !== 'app';
  }
  isAppDomain(): boolean {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    if (path.startsWith('/depot/')) return false;
    const host = window.location.hostname.toLowerCase();
    if (host === 'app.koradesk.net') return true;
    return this.isClientSubdomain() && !path.startsWith('/site');
  }
  isPublicDeposit(): boolean {
    if (typeof window === 'undefined') return false;
    return /^\/depot\/[A-Za-z0-9_-]+/.test(window.location.pathname);
  }
  isPublicSite(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.isPublicDeposit()) return false;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const hash = window.location.hash;
    if (path.startsWith('/site') || hash.startsWith('#site/') || hash === '#site') return true;
    const params = new URLSearchParams(window.location.search);
    if (params.get('site')) return true;
    const host = window.location.hostname.toLowerCase();
    if (this.isClientSubdomain()) return false;
    if (
      host !== 'koradesk.net' &&
      host !== 'www.koradesk.net' &&
      host !== 'app.koradesk.net' &&
      host !== 'localhost' &&
      host !== '127.0.0.1' &&
      !/^[0-9.]+$/.test(host)
    ) {
      return true;
    }
    return false;
  }
  evalRoute(): { inApp: boolean; localWorkspace: boolean } {
    if (typeof window === 'undefined') return { inApp: false, localWorkspace: false };
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    const hash = window.location.hash.replace(/^#/, '');

    const isStandalone = this.isStandalone();
    const isAppHost = this.isAppDomain();
    const isWorkspace = path === '/workspace' || hash === 'workspace' || isStandalone || isAppHost;

    return {
      localWorkspace: __KORA_LOCAL__ && isWorkspace,
      inApp: false,
    };
  }
  localWorkspace = false;
  inApp = false;
  sector = 'business';
  org = 'Kora Services';
  view = 'Tableau de bord';
  query = '';
  filter = 'Toutes les priorités';
  selected: Ticket | null = null;
  newTicket = false;
  infoTitle = '';
  infoText = '';
  organisations = ['Kora Services', 'Atelier Naya'];
  suspensions: Record<string, boolean> = {};
  statuses = ['À traiter', 'En cours', 'Résolu'];
  priorities = ['Basse', 'Normale', 'Haute', 'Critique'];
  appNav = [
    {
      name: 'Tableau de bord',
      icon: '▦',
    },
    {
      name: 'Tickets',
      icon: '▤',
    },
    {
      name: 'Board',
      icon: '▥',
    },
    {
      name: 'Projets',
      icon: '⚑',
    },
    {
      name: 'Journal',
      icon: '◷',
    },
    {
      name: 'Messagerie',
      icon: '☏',
    },
    {
      name: 'Équipe',
      icon: '♧',
    },
    {
      name: 'Site Vitrine',
      icon: '🌐',
    },
    {
      name: 'Abonnement',
      icon: '▱',
    },
    {
      name: 'Administration',
      icon: '⚙',
    },
  ];
  members = [
    {
      name: 'Awa Kouamé',
      initials: 'AK',
      role: 'Administratrice',
    },
    {
      name: 'Amadou Touré',
      initials: 'AT',
      role: 'Responsable',
    },
    {
      name: 'Fatou Diop',
      initials: 'FD',
      role: 'Collaboratrice',
    },
  ];
  previewCols = [
    {
      name: 'À traiter',
      cards: [
        {
          title: 'Demander du matériel',
          tag: 'Normale',
          id: 'KD-102',
          owner: 'FD',
          time: '⏱️ 25m',
        },
        {
          title: 'Valider le devis client',
          tag: 'Critique',
          id: 'KD-105',
          owner: 'AK',
          time: '⏱️ 40m',
        },
      ],
    },
    {
      name: 'En cours',
      cards: [
        {
          title: 'Intervenir sur équipement',
          tag: 'Haute',
          id: 'KD-101',
          owner: 'AT',
          time: '⏱️ 1h 15m',
        },
        {
          title: 'Activer un accès logiciel',
          tag: 'Normale',
          id: 'KD-103',
          owner: 'FD',
          time: '⏱️ 30m',
        },
      ],
    },
    {
      name: 'Résolu',
      cards: [
        {
          title: 'Valider planning équipe',
          tag: 'Terminé',
          id: 'KD-104',
          owner: 'AK',
          time: '⏱️ 50m',
        },
        {
          title: 'Organiser la livraison',
          tag: 'Terminé',
          id: 'KD-106',
          owner: 'FD',
          time: '⏱️ 2h 00m',
        },
      ],
    },
  ];
  plans = [
    {
      name: 'Entreprises & PME',
      label: 'DÉMARRAGE RAPIDE',
      price: 'Sur devis',
      period: 'selon votre équipe',
      description: 'L’essentiel pour structurer immédiatement le suivi des demandes, les projets et le pointage de vos collaborateurs.',
      features: [
        'Gestion complète des tickets, priorités & responsabilités',
        'Pointage des heures (arrivée / départ) & feuilles d’heures',
        'Suivi du temps passé par projet & export Excel / CSV',
        'Messagerie interne d’équipe & tableau Kanban',
        'Site web vitrine officiel connecté à vos tickets',
      ],
    },
    {
      name: 'Cabinets & PME Structurées',
      label: '⭐ IDÉAL CABINETS COMPTABLES & CONSEIL',
      price: 'Sur mesure',
      period: 'accompagnement dédié',
      description: 'Conçu pour les cabinets d’expertise comptable, bureaux d’études et PME en croissance qui suivent de nombreux dossiers clients.',
      features: [
        'Suivi précis des dossiers clients & temps facturable par projet',
        'Synthèses RH & productivité par collaborateur (Jour / Mois / Année)',
        'Portail client dédié & notifications en temps réel',
        'Mise en place, paramétrage métier & formation de vos équipes',
        'Support prioritaire WhatsApp & sauvegardes quotidiennes',
      ],
    },
    {
      name: 'Groupes Multi-Sociétés',
      label: 'PILOTAGE MULTI-ENTREPRISES',
      price: 'Sur mesure',
      period: 'architecture dédiée',
      description: 'Pilotez plusieurs entreprises ou filiales depuis un seul compte dirigeant avec cloisonnement hermétique des données.',
      features: [
        'Bascule en 1 clic entre toutes vos entreprises',
        'Isolation stricte et sécurisée des données par filiale',
        'Site vitrine connecté & nom de domaine personnalisé par société',
        'Droits d’accès granulaires (Admin, Responsable, Collaborateur, Client)',
        'Déploiement clé en main & suivi dédié par Commit Solutions',
      ],
    },
  ];
  demoWebsite: OrganisationWebsite = {
    organisation_id: 'demo-org',
    slug: 'kora-services',
    title: 'Kora Services SARL',
    tagline: 'Maintenance multitechnique, logistique & interventions d’urgence',
    about_text:
      'Fondée à Abidjan, Kora Services SARL accompagne les entreprises et institutions dans la gestion de leurs infrastructures et la maintenance préventive. Notre engagement : réactivité garantie sous 2h et traçabilité rigoureuse de chaque intervention.',
    logo_url: './logo-koradesk.png',
    primary_color: '#0f172a',
    secondary_color: '#2563eb',
    phone: '',
    whatsapp: '',
    email: 'contact@koraservices.ci',
    address: 'Abidjan, Cocody Riviera Palmeraie, Immeuble WALEBO 1',
    services: [
      {
        title: 'Maintenance Préventive & Curative',
        description: 'Intervention sur vos équipements de climatisation, plomberie et réseaux électriques.',
      },
      {
        title: 'Gestion de Flotte & Logistique',
        description: 'Coordination complète des flux et suivi en temps réel de vos approvisionnements.',
      },
      {
        title: 'Assistance Technique Dédiée',
        description: 'Équipe d’astreinte mobilisable 24/7 avec rapports d’intervention détaillés.',
      },
    ],
    custom_domain: null,
    is_published: true,
  };
  demoPosts: WebsitePost[] = [
    {
      id: 'demo-p-1',
      organisation_id: 'demo-org',
      title: 'Ouverture de notre nouvelle agence technique à Cocody',
      content: 'Pour répondre toujours plus vite à vos demandes de maintenance, nos équipes s’installent au cœur de la Riviera Palmeraie.',
      media_url: '',
      media_type: 'none',
      published_at: new Date().toISOString(),
    },
  ];
  projects = [
    {
      title: 'Ouvrir une nouvelle agence',
      business: 'Installer une nouvelle ligne',
      description: 'Coordonner les équipes et valider les étapes clés.',
      milestones: [
        {
          name: 'Recenser les besoins',
          date: '15 sept.',
          done: true,
        },
        {
          name: 'Préparer les ressources',
          date: '20 sept.',
          done: false,
        },
        {
          name: 'Validation finale',
          date: '25 sept.',
          done: false,
        },
      ],
    },
    {
      title: 'Préparer la livraison client',
      business: 'Moderniser l’atelier',
      description: 'Faire le point sur le matériel et organiser les interventions.',
      milestones: [
        {
          name: 'Inventaire',
          date: '18 sept.',
          done: true,
        },
        {
          name: 'Interventions',
          date: '28 sept.',
          done: false,
        },
        {
          name: 'Réception',
          date: '30 sept.',
          done: false,
        },
      ],
    },
  ];
  projectStates: Record<string, typeof this.projects> = {};
  tickets: Ticket[] = [
    {
      id: 101,
      org: 'Kora Services',
      title: 'Intervenir sur un équipement',
      priority: 'Haute',
      status: 'En cours',
      owner: 'Amadou Touré',
      category: 'Maintenance',
      comments: ['Le diagnostic initial est terminé. Intervention à planifier.'],
      description: 'Un équipement du site d’Abidjan ne démarre plus. Planifier une intervention.',
    },
    {
      id: 102,
      org: 'Kora Services',
      title: 'Demander du matériel',
      priority: 'Normale',
      status: 'À traiter',
      owner: 'Fatou Diop',
      category: 'Administration',
      comments: [],
      description: 'Commander deux ordinateurs pour les nouveaux collaborateurs.',
    },
    {
      id: 103,
      org: 'Kora Services',
      title: 'Activer un accès logiciel',
      priority: 'Normale',
      status: 'En cours',
      owner: 'Fatou Diop',
      category: 'Informatique',
      comments: [],
      description: 'Créer un accès au logiciel de suivi pour l’équipe commerciale.',
    },
    {
      id: 104,
      org: 'Kora Services',
      title: 'Valider le planning d’équipe',
      priority: 'Basse',
      status: 'Résolu',
      owner: 'Awa Kouamé',
      category: 'Administration',
      comments: ['Les emplois du temps sont validés.'],
      description: 'Confirmer les disponibilités pour les interventions de la semaine.',
    },
    {
      id: 105,
      org: 'Kora Services',
      title: 'Valider le devis client',
      priority: 'Normale',
      status: 'À traiter',
      owner: 'Awa Kouamé',
      category: 'Commercial',
      comments: [],
      description: 'Faire valider le devis avant de confirmer la commande client.',
    },
    {
      id: 106,
      org: 'Kora Services',
      title: 'Organiser la livraison',
      priority: 'Normale',
      status: 'Résolu',
      owner: 'Fatou Diop',
      category: 'Logistique',
      comments: [],
      description: 'Confirmer la réception du matériel livré au client.',
    },
    {
      id: 201,
      org: 'Atelier Naya',
      title: 'Réparer l’imprimante réseau',
      priority: 'Haute',
      status: 'À traiter',
      owner: 'Amadou Touré',
      category: 'Informatique',
      comments: [],
      description: 'L’imprimante du bureau ne répond plus.',
    },
    {
      id: 202,
      org: 'Atelier Naya',
      title: 'Préparer la livraison client',
      priority: 'Normale',
      status: 'En cours',
      owner: 'Awa Kouamé',
      category: 'Logistique',
      comments: [],
      description: 'Contrôler le matériel avant expédition.',
    },
  ];
  private zone = inject(NgZone);
  constructor() {
    const initial = this.evalRoute();
    this.inApp = initial.inApp;
    this.localWorkspace = initial.localWorkspace;

    if (this.isStandalone()) {
      if (location.pathname !== '/workspace') {
        history.replaceState(null, '', '/workspace');
      }
    } else if (location.hash === '#workspace') {
      history.replaceState(null, '', '/workspace');
    }

    const onLocationChange = () =>
      this.zone.run(() => {
        const r = this.evalRoute();
        this.inApp = r.inApp;
        this.localWorkspace = r.localWorkspace;
      });

    window.addEventListener('popstate', onLocationChange);
    window.addEventListener('hashchange', onLocationChange);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('popstate', onLocationChange);
      window.removeEventListener('hashchange', onLocationChange);
    });
    const mc = (document as any).modelContext;
    if (mc?.registerTool) {
      try {
        Promise.resolve(
          mc.registerTool({
            name: 'list_demo_tickets',
            description:
              'Read fictional tickets for the currently selected KoraDesk demo organisation. No production data.',
            inputSchema: {
              type: 'object',
              properties: {},
              additionalProperties: false,
            },
            annotations: {
              readOnlyHint: true,
              untrustedContentHint: true,
            },
            execute: (input: unknown) => {
              if (!input || typeof input !== 'object' || Object.keys(input).length)
                throw new Error('Expected an empty object');
              return {
                organisation: this.org,
                suspended: this.suspended,
                tickets: this.suspended
                  ? []
                  : this.orgTickets.map((t) => ({
                      id: t.id,
                      title: t.title,
                      status: t.status,
                      priority: t.priority,
                    })),
              };
            },
          }),
        ).catch(() => {});
      } catch {}
    }
  }
  get suspended() {
    return !!this.suspensions[this.org];
  }
  get orgTickets() {
    return this.tickets.filter((t) => t.org === this.org);
  }
  get filtered() {
    return this.orgTickets.filter(
      (t) =>
        (!this.categoryFilter || t.category === this.categoryFilter) &&
        (this.filter === 'Toutes les priorités' || t.priority === this.filter) &&
        (t.title + ' ' + t.id + ' ' + t.category).toLowerCase().includes(this.query.toLowerCase()),
    );
  }
  get openCount() {
    return this.orgTickets.filter((t) => t.status !== 'Résolu').length;
  }
  get resolvedCount() {
    return this.orgTickets.filter((t) => t.status === 'Résolu').length;
  }
  get urgentCount() {
    return this.orgTickets.filter(
      (t) => t.status !== 'Résolu' && ['Haute', 'Critique'].includes(t.priority),
    ).length;
  }
  column(status: string) {
    return this.filtered.filter((t) => t.status === status);
  }
  home() {
    this.inApp = false;
    this.localWorkspace = false;
    if (window.location.pathname !== '/' || window.location.hash !== '') {
      history.pushState(null, '', '/');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  openApp(org = 'Kora Services') {
    this.switchOrg(org);
    this.inApp = true;
    this.localWorkspace = false;
    this.view = 'Tableau de bord';
    if (window.location.pathname !== '/demo') {
      history.pushState(null, '', '/demo');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  openWorkspace() {
    this.inApp = false;
    this.localWorkspace = __KORA_LOCAL__;
    if (window.location.pathname !== '/workspace') {
      history.pushState(null, '', '/workspace');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  switchOrg(org: string) {
    this.projectStates[this.org] = structuredClone(this.projects);
    this.org = org;
    this.projects =
      this.projectStates[org] ??
      this.projects.map((p) => ({
        ...p,
        milestones: p.milestones.map((m, i) => ({
          ...m,
          done: i === 0,
        })),
      }));
    this.selected = null;
    this.query = '';
    this.categoryFilter = '';
    this.filter = 'Toutes les priorités';
  }
  projectProgress(p: any) {
    return Math.round((100 * p.milestones.filter((m: any) => m.done).length) / p.milestones.length);
  }
  showInfo(title: string, text: string) {
    this.infoTitle = title;
    this.infoText = text;
  }
  closeDialogs() {
    this.selected = null;
    this.newTicket = false;
    this.infoTitle = '';
  }
  toggleSuspension(org: string) {
    this.suspensions[org] = !this.suspensions[org];
    this.selected = null;
    this.newTicket = false;
  }
  createTicket(
    event: Event,
    title: string,
    description: string,
    priority: string,
    owner: string,
    category: string,
  ) {
    event.preventDefault();
    if (this.suspended || !title.trim() || !description.trim()) return;
    this.tickets.unshift({
      id: Math.max(...this.tickets.map((t) => t.id)) + 1,
      org: this.org,
      title: title.trim(),
      description: description.trim(),
      priority,
      owner,
      status: 'À traiter',
      category,
      comments: [],
    });
    this.newTicket = false;
    this.view = 'Tickets';
    this.query = '';
    this.categoryFilter = '';
    this.filter = 'Toutes les priorités';
  }
  addComment(event: Event, input: HTMLTextAreaElement) {
    event.preventDefault();
    if (!this.suspended && this.selected && input.value.trim()) {
      this.selected.comments.push(input.value.trim());
      input.value = '';
    }
  }
}
