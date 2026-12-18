import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DatabaseService } from '../../core/database.service';
import { hash, passwordHash } from '../../core/security';

@Injectable()
export class DevService {
  constructor(private readonly db: DatabaseService) {}

  async seed(sessionToken?: string, res?: any) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');

      // 1. Déterminer si un utilisateur est déjà connecté via son token
      let currentUserId: string | null = null;
      if (sessionToken) {
        const sessionRes = await client.query(
          'SELECT user_id FROM sessions WHERE token_hash = $1 AND expires_at > now()',
          [hash(sessionToken)],
        );
        if (sessionRes.rowCount && sessionRes.rowCount > 0) {
          currentUserId = sessionRes.rows[0].user_id;
        }
      }

      // 2. Créer ou récupérer les utilisateurs de test
      const defaultPasswordDigest = await passwordHash('Password123!');

      const usersData = [
        {
          email: 'admin@koradesk.net',
          name: 'Alexandre Kora',
          isOperator: true,
        },
        {
          email: 'amadou.kone@koradesk.net',
          name: 'Amadou Koné',
          isOperator: false,
        },
        {
          email: 'sarah.traore@koradesk.net',
          name: 'Sarah Traoré',
          isOperator: false,
        },
        {
          email: 'marc.dubois@koradesk.net',
          name: 'Marc Dubois',
          isOperator: false,
        },
        {
          email: 'aicha.diallo@koradesk.net',
          name: 'Aïcha Diallo',
          isOperator: false,
        },
        {
          email: 'client.boa@banque-atlantique.ci',
          name: 'Banque Atlantique CI',
          isOperator: false,
        },
      ];

      const userMap = new Map<string, string>(); // email -> user_id

      for (const u of usersData) {
        const existing = await client.query('SELECT id FROM users WHERE email = $1', [u.email]);
        if (existing.rowCount && existing.rowCount > 0) {
          userMap.set(u.email, existing.rows[0].id);
        } else {
          const inserted = await client.query(
            'INSERT INTO users (email, password_hash, name, is_operator) VALUES ($1, $2, $3, $4) RETURNING id',
            [u.email, defaultPasswordDigest, u.name, u.isOperator],
          );
          userMap.set(u.email, inserted.rows[0].id);
        }
      }

      const adminId = userMap.get('admin@koradesk.net')!;
      const amadouId = userMap.get('amadou.kone@koradesk.net')!;
      const sarahId = userMap.get('sarah.traore@koradesk.net')!;
      const marcId = userMap.get('marc.dubois@koradesk.net')!;
      const aichaId = userMap.get('aicha.diallo@koradesk.net')!;
      const clientId = userMap.get('client.boa@banque-atlantique.ci')!;

      // 3. Définir les 3 organisations de test
      const orgsConfig = [
        {
          name: 'Kora Technologies SARL',
          sector: 'it',
          country: 'CI',
          currency: 'XOF',
          timezone: 'Africa/Abidjan',
          plan: 'organisation',
          status: 'active',
          paidDays: 90,
          categories: [
            'Général',
            'Direction',
            'Administration',
            'Informatique',
            'Maintenance',
            'Commercial',
            'Logistique',
            'Support Client',
            'R&D',
          ],
        },
        {
          name: 'Atelier Digital Naya',
          sector: 'business',
          country: 'CI',
          currency: 'XOF',
          timezone: 'Africa/Abidjan',
          plan: 'team',
          status: 'active',
          paidDays: 60,
          categories: [
            'Général',
            'Direction',
            'Commercial',
            'Création Graphique',
            'Marketing',
            'Développement Web',
          ],
        },
        {
          name: 'Cabinet Conseil Horizon',
          sector: 'general',
          country: 'CI',
          currency: 'XOF',
          timezone: 'Africa/Abidjan',
          plan: 'essential',
          status: 'trial',
          trialDays: 14,
          categories: [
            'Général',
            'Direction',
            'Audit & Conseil',
            'Comptabilité',
            'Ressources Humaines',
          ],
        },
      ];

      const seededOrgIds: string[] = [];

      for (const orgConf of orgsConfig) {
        // Trouver ou créer l'organisation
        let orgId: string;
        const orgRes = await client.query('SELECT id FROM organisations WHERE name = $1', [
          orgConf.name,
        ]);
        if (orgRes.rowCount && orgRes.rowCount > 0) {
          orgId = orgRes.rows[0].id;
        } else {
          const insertedOrg = await client.query(
            'INSERT INTO organisations (name, country, currency, timezone, sector) VALUES ($1, $2, $3, $4, $5) RETURNING id',
            [orgConf.name, orgConf.country, orgConf.currency, orgConf.timezone, orgConf.sector],
          );
          orgId = insertedOrg.rows[0].id;
        }
        seededOrgIds.push(orgId);

        // Souscription
        if (orgConf.status === 'active') {
          await client.query(
            `INSERT INTO subscriptions (organisation_id, plan, status, paid_through)
             VALUES ($1, $2, $3, now() + interval '${orgConf.paidDays} days')
             ON CONFLICT (organisation_id) DO UPDATE SET plan = $2, status = $3, paid_through = now() + interval '${orgConf.paidDays} days'`,
            [orgId, orgConf.plan, orgConf.status],
          );
        } else {
          await client.query(
            `INSERT INTO subscriptions (organisation_id, plan, status, trial_ends_at)
             VALUES ($1, $2, $3, now() + interval '${orgConf.trialDays} days')
             ON CONFLICT (organisation_id) DO UPDATE SET plan = $2, status = $3, trial_ends_at = now() + interval '${orgConf.trialDays} days'`,
            [orgId, orgConf.plan, orgConf.status],
          );
        }

        // Catégories
        for (const cat of orgConf.categories) {
          await client.query(
            `INSERT INTO ticket_categories (organisation_id, name)
             VALUES ($1, $2)
             ON CONFLICT (organisation_id, name) DO NOTHING`,
            [orgId, cat],
          );
        }

        // Membres de l'organisation
        const membershipsToSet: { userId: string; role: string }[] = [];

        if (orgConf.name === 'Kora Technologies SARL') {
          membershipsToSet.push(
            { userId: adminId, role: 'admin' },
            { userId: amadouId, role: 'admin' },
            { userId: sarahId, role: 'manager' },
            { userId: marcId, role: 'member' },
            { userId: aichaId, role: 'member' },
            { userId: clientId, role: 'requester' },
          );
        } else if (orgConf.name === 'Atelier Digital Naya') {
          membershipsToSet.push(
            { userId: adminId, role: 'admin' },
            { userId: sarahId, role: 'manager' },
            { userId: marcId, role: 'member' },
            { userId: aichaId, role: 'member' },
          );
        } else {
          membershipsToSet.push(
            { userId: adminId, role: 'admin' },
            { userId: amadouId, role: 'manager' },
            { userId: marcId, role: 'member' },
          );
        }

        // Si l'utilisateur connecté n'est pas déjà dans la liste, on l'ajoute comme admin
        if (currentUserId && !membershipsToSet.some((m) => m.userId === currentUserId)) {
          membershipsToSet.push({ userId: currentUserId, role: 'admin' });
        }

        for (const m of membershipsToSet) {
          await client.query(
            `INSERT INTO memberships (organisation_id, user_id, role)
             VALUES ($1, $2, $3)
             ON CONFLICT (organisation_id, user_id) DO UPDATE SET role = $3`,
            [orgId, m.userId, m.role],
          );
        }

        // 4. Projets & Jalons pour l'organisation
        if (orgConf.name === 'Kora Technologies SARL') {
          await this.seedKoraTechContent(
            client,
            orgId,
            adminId,
            amadouId,
            sarahId,
            marcId,
            aichaId,
            clientId,
          );
        } else if (orgConf.name === 'Atelier Digital Naya') {
          await this.seedNayaContent(client, orgId, adminId, sarahId, marcId, aichaId);
        } else {
          await this.seedHorizonContent(client, orgId, adminId, amadouId, marcId);
        }

        // Journal d'audit
        await client.query(
          `INSERT INTO audit_events (organisation_id, actor_id, action, reason)
           VALUES ($1, $2, $3, $4)`,
          [
            orgId,
            currentUserId || adminId,
            'organisation.seeded',
            'Génération automatisée des données de démonstration',
          ],
        );
      }

      await client.query('COMMIT');

      // 5. Si l'utilisateur n'était pas connecté, on le connecte comme Alexandre Kora
      let connectedUser = null;
      if (!currentUserId && res) {
        const token = randomBytes(32).toString('hex');
        await this.db.query(
          "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '8 hours')",
          [hash(token), adminId],
        );
        res.cookie('kora_session', token, {
          httpOnly: true,
          sameSite: 'strict',
          secure: process.env.COOKIE_SECURE === 'true',
          maxAge: 28800000,
          path: '/api',
        });
        connectedUser = {
          id: adminId,
          email: 'admin@koradesk.net',
          name: 'Alexandre Kora',
          is_operator: true,
        };
      }

      return {
        ok: true,
        message: 'Données de test générées avec succès',
        organisationsCount: seededOrgIds.length,
        user: connectedUser,
      };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  private async seedKoraTechContent(
    client: any,
    orgId: string,
    adminId: string,
    amadouId: string,
    sarahId: string,
    marcId: string,
    aichaId: string,
    clientId: string,
  ) {
    // Projets
    const p1 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title)
         VALUES ($1, $2)
         RETURNING id`,
        [orgId, 'Refonte Portail Client & Facturation'],
      )
    ).rows[0];

    const p2 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title)
         VALUES ($1, $2)
         RETURNING id`,
        [orgId, 'Migration Cloud & Sécurisation Infra'],
      )
    ).rows[0];

    const p3 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title)
         VALUES ($1, $2)
         RETURNING id`,
        [orgId, 'Application Mobile iOS & Android'],
      )
    ).rows[0];

    // Jalons
    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Spécifications fonctionnelles & Wireframes', true, now() - interval '10 days'),
       ($1, $2, 'Développement API REST & Base de données', true, now() - interval '2 days'),
       ($1, $2, 'Intégration passerelle Wave & Orange Money', false, now() + interval '12 days'),
       ($1, $2, 'Recette UAT & Déploiement en production', false, now() + interval '25 days')`,
      [orgId, p1.id],
    );

    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Audit de sécurité et durcissement des accès', true, now() - interval '5 days'),
       ($1, $2, 'Déploiement cluster PostgreSQL & Sauvegardes', false, now() + interval '14 days'),
       ($1, $2, 'Supervision et alertes Prometheus / Grafana', false, now() + interval '30 days')`,
      [orgId, p2.id],
    );

    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Design system mobile Figma & validation client', true, now() - interval '1 day'),
       ($1, $2, 'Développement MVP React Native', false, now() + interval '40 days')`,
      [orgId, p3.id],
    );

    // Tickets
    const t1 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          clientId,
          '🔴 Anomalie critique : Erreur 500 sur le webhook de paiement Mobile Money',
          'Lors des tests de validation avec l’opérateur Orange Money, le callback de notification renvoie un code HTTP 500 si la référence contient un tiret. Risque de blocage sur les règlements.',
          'critical',
          'in_progress',
          marcId,
          p1.id,
          'Informatique',
        ],
      )
    ).rows[0];

    const t2 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          adminId,
          'Optimiser le temps de chargement du tableau de bord',
          'Sur les organisations comptant plus de 500 tickets, la vue Dashboard met 1,8 seconde à s’afficher. Indexer les colonnes de filtrage et paginer les requêtes.',
          'normal',
          'new',
          null,
          p1.id,
          'Informatique',
        ],
      )
    ).rows[0];

    const t3 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          sarahId,
          'Validation de la nouvelle charte graphique des devis et factures',
          'Revue avec la direction financière de la mise en page des documents PDF générés (logos HD, mentions légales, conditions de paiement).',
          'high',
          'in_progress',
          sarahId,
          p1.id,
          'Direction',
        ],
      )
    ).rows[0];

    const t4 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          amadouId,
          'Configuration des alertes sonores lors de la réception d’une notification',
          'Intégration d’un carillon audio Web Audio API sur les messages et assignations de tickets. Testé et validé sur tous les navigateurs.',
          'normal',
          'resolved',
          marcId,
          p2.id,
          'Informatique',
        ],
      )
    ).rows[0];

    const t5 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          aichaId,
          'Ajout de la saisie horaire d’arrivée et départ dans le module de pointage',
          'Permettre aux collaborateurs de corriger leurs heures réelles et afficher le total cumulé par jour/mois pour la direction.',
          'high',
          'resolved',
          aichaId,
          p1.id,
          'Informatique',
        ],
      )
    ).rows[0];

    const t6 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          amadouId,
          'Audit initial de la base de données PostgreSQL & indexation',
          'Mise en place des clés étrangères composites multi-tenant et des index sur tickets(created_at, organisation_id). Performance optimale.',
          'normal',
          'closed',
          amadouId,
          p2.id,
          'Informatique',
        ],
      )
    ).rows[0];

    const t7 = (
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [
          orgId,
          clientId,
          'Demande d’extension de licence pour 25 collaborateurs supplémentaires',
          'Validation budgétaire obtenue pour le déploiement de la solution sur l’ensemble du département opérations.',
          'high',
          'new',
          sarahId,
          p1.id,
          'Commercial',
        ],
      )
    ).rows[0];

    // Commentaires sur tickets
    await client.query(
      `INSERT INTO comments (organisation_id, ticket_id, user_id, body) VALUES
       ($1, $2, $3, 'J’ai reproduit l’anomalie sur l’environnement de test. Le regex de validation tronquait les caractères non alphanumériques. Correctif en cours de packaging.'),
       ($1, $2, $4, 'Merci Marc. Priorité absolue pour la livraison du sprint ce jeudi.')`,
      [orgId, t1.id, marcId, sarahId],
    );

    await client.query(
      `INSERT INTO comments (organisation_id, ticket_id, user_id, body) VALUES
       ($1, $2, $3, 'La maquette a été validée par le DAF ce matin. Nous pouvons passer à l’intégration.'),
       ($1, $2, $4, 'Parfait, le composant Angular est prêt à recevoir le nouveau modèle.')`,
      [orgId, t3.id, sarahId, aichaId],
    );

    // Temps passés (Time entries)
    const timeEntries = [
      {
        ticketId: t1.id,
        userId: marcId,
        duration: 120,
        desc: 'Investigation du payload webhook et écriture des tests unitaires',
        billable: true,
      },
      {
        ticketId: t3.id,
        userId: sarahId,
        duration: 60,
        desc: 'Revue des modèles de facturation avec l’équipe comptable',
        billable: true,
      },
      {
        ticketId: t4.id,
        userId: marcId,
        duration: 90,
        desc: 'Synthèse audio Web Audio API et gestion des permissions navigateur',
        billable: true,
      },
      {
        ticketId: t5.id,
        userId: aichaId,
        duration: 150,
        desc: 'Développement du composant d’horodatage modifiable et calcul de durée',
        billable: true,
      },
      {
        ticketId: t6.id,
        userId: amadouId,
        duration: 180,
        desc: 'Optimisation des index B-tree et analyse EXPLAIN ANALYZE',
        billable: false,
      },
    ];

    for (const te of timeEntries) {
      await client.query(
        `INSERT INTO ticket_time_entries (organisation_id, ticket_id, user_id, duration_minutes, description, billable)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [orgId, te.ticketId, te.userId, te.duration, te.desc, te.billable],
      );
    }

    // Pointages / Sessions de travail (Daily Reviews)
    const today = new Date().toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
    const twoDaysAgo = new Date(Date.now() - 172800000).toISOString().slice(0, 10);

    const reviews = [
      {
        userId: marcId,
        projectId: p1.id,
        date: today,
        start: '08:30:00',
        end: '17:45:00',
        duration: 495,
        content:
          'Correction du webhook Mobile Money, écriture des tests d’intégration et revue de code avec Sarah.',
      },
      {
        userId: sarahId,
        projectId: p1.id,
        date: today,
        start: '09:00:00',
        end: '18:00:00',
        duration: 480,
        content:
          'Pilotage du sprint, réunion de cadrage avec la Banque Atlantique et validation des livrables du jalon 2.',
      },
      {
        userId: aichaId,
        projectId: p3.id,
        date: today,
        start: '08:45:00',
        end: '17:15:00',
        duration: 450,
        content:
          'Finalisation des écrans de connexion et du sélecteur d’organisation pour l’application mobile React Native.',
      },
      {
        userId: amadouId,
        projectId: p2.id,
        date: today,
        start: '08:00:00',
        end: '18:30:00',
        duration: 570,
        content:
          'Déploiement des conteneurs Docker de staging, configuration SSL et durcissement des accès base de données.',
      },
      {
        userId: marcId,
        projectId: p1.id,
        date: yesterday,
        start: '08:45:00',
        end: '17:30:00',
        duration: 465,
        content:
          'Développement des endpoints d’export CSV des feuilles de temps et tickets pour les gestionnaires.',
      },
      {
        userId: sarahId,
        projectId: p1.id,
        date: yesterday,
        start: '09:15:00',
        end: '18:15:00',
        duration: 480,
        content:
          'Revue des retours utilisateurs, mise à jour du backlog et préparation du comité de pilotage.',
      },
      {
        userId: aichaId,
        projectId: p1.id,
        date: twoDaysAgo,
        start: '09:00:00',
        end: '17:30:00',
        duration: 450,
        content:
          'Ajustement ergonomique de la barre latérale, révision du style Teams de la messagerie instantanée.',
      },
    ];

    for (const r of reviews) {
      const startedAt = `${r.date}T${r.start}Z`;
      const endedAt = `${r.date}T${r.end}Z`;
      await client.query(
        `INSERT INTO daily_reviews (organisation_id, user_id, project_id, review_date, content, started_at, ended_at, duration_minutes)
         VALUES ($1, $2, $3, $4::date, $5, $6::timestamptz, $7::timestamptz, $8)
         ON CONFLICT (organisation_id, user_id, project_id, review_date) DO UPDATE SET
           content = $5,
           started_at = $6::timestamptz,
           ended_at = $7::timestamptz,
           duration_minutes = $8`,
        [orgId, r.userId, r.projectId, r.date, r.content, startedAt, endedAt, r.duration],
      );
    }
  }

  private async seedNayaContent(
    client: any,
    orgId: string,
    adminId: string,
    sarahId: string,
    marcId: string,
    aichaId: string,
  ) {
    const p1 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title) VALUES ($1, $2) RETURNING id`,
        [orgId, 'Campagne Notoriété & Marketing Digital Q4'],
      )
    ).rows[0];

    const p2 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title) VALUES ($1, $2) RETURNING id`,
        [orgId, 'Refonte Site Vitrine E-commerce & Branding'],
      )
    ).rows[0];

    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Stratégie de communication & calendrier éditorial', true, now() - interval '3 days'),
       ($1, $2, 'Production des contenus vidéos et motion design', false, now() + interval '10 days')`,
      [orgId, p1.id],
    );

    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Livrables graphiques & charte typographique', true, now() - interval '8 days'),
       ($1, $2, 'Intégration du catalogue produits interactif', false, now() + interval '18 days')`,
      [orgId, p2.id],
    );

    const nayaTickets = [
      {
        title: 'Validation des bannières publicitaires grand format',
        desc: 'Conception des déclinaisons digitales pour les réseaux sociaux et l’affichage urbain.',
        priority: 'high',
        status: 'in_progress',
        assigneeId: sarahId,
        projectId: p1.id,
        category: 'Création Graphique',
      },
      {
        title: 'Configuration de la passerelle de paiement en ligne',
        desc: 'Intégration du module sécurisé de paiement carte bancaire et Wave.',
        priority: 'normal',
        status: 'new',
        assigneeId: marcId,
        projectId: p2.id,
        category: 'Développement Web',
      },
      {
        title: 'Lancement de la campagne sponsorisée sur LinkedIn',
        desc: 'Ciblage des décideurs PME en Côte d’Ivoire et au Sénégal.',
        priority: 'normal',
        status: 'resolved',
        assigneeId: sarahId,
        projectId: p1.id,
        category: 'Marketing',
      },
    ];

    for (const t of nayaTickets) {
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [orgId, adminId, t.title, t.desc, t.priority, t.status, t.assigneeId, t.projectId, t.category],
      );
    }
  }

  private async seedHorizonContent(
    client: any,
    orgId: string,
    adminId: string,
    amadouId: string,
    marcId: string,
  ) {
    const p1 = (
      await client.query(
        `INSERT INTO projects (organisation_id, title) VALUES ($1, $2) RETURNING id`,
        [orgId, 'Audit Organisationnel & Optimisation RH'],
      )
    ).rows[0];

    await client.query(
      `INSERT INTO milestones (organisation_id, project_id, title, completed, due_at) VALUES
       ($1, $2, 'Entretiens individuels & cartographie des processus', true, now() - interval '7 days'),
       ($1, $2, 'Rapport d’audit préconisations et plan de formation', false, now() + interval '15 days')`,
      [orgId, p1.id],
    );

    const horizonTickets = [
      {
        title: 'Synthèse des entretiens de cadrage RH',
        desc: 'Rédaction de la synthèse comparative des 14 départements analysés.',
        priority: 'high',
        status: 'in_progress',
        assigneeId: amadouId,
        projectId: p1.id,
        category: 'Audit & Conseil',
      },
      {
        title: 'Validation de la matrice de compétences 2026',
        desc: 'Alignement avec la direction générale sur le plan de formation stratégique.',
        priority: 'normal',
        status: 'new',
        assigneeId: null,
        projectId: p1.id,
        category: 'Ressources Humaines',
      },
    ];

    for (const t of horizonTickets) {
      await client.query(
        `INSERT INTO tickets (organisation_id, created_by, title, description, priority, status, assignee_id, project_id, category)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [orgId, adminId, t.title, t.desc, t.priority, t.status, t.assigneeId, t.projectId, t.category],
      );
    }
  }
}
