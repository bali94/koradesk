# KoraDesk — V0.10 organisations créées par le superowner

L’espace connecté propose uniquement la connexion. Le superowner crée chaque organisation et son administrateur depuis Administration, avec son secteur, son forfait et un accès initial suspendu ou un essai de 14 jours. L’ancienne route publique `POST /api/auth/register` est supprimée. L’administrateur d’organisation ajoute ensuite ses collaborateurs dans Équipe. Les comptes existants restent utilisables.

Vérifications V0.10 : compilations réussies, 28 tests backend et 5 tests Angular en DOM simulé réussis. Les tests PostgreSQL/Docker et le contrôle visuel dans un navigateur réel restent à exécuter ; cette version source n’a pas été redéployée.

Les composants Angular ont leurs propres templates dans `web/app/features/`. Les routes NestJS sont organisées dans `api/src/features/`, avec un module, un contrôleur et un service distincts par fonctionnalité. Les connexions PostgreSQL et gardes d’accès sont injectés depuis `api/src/core/`.

Voir [ARCHITECTURE.md](ARCHITECTURE.md) pour les conventions et limites restantes, et [DOCKER.md](DOCKER.md#administration-et-impayés) pour le superowner. Les migrations 001–005 et les données existantes sont conservées.

```sh
npm ci
npm run check
docker compose up -d --build
docker compose --profile admin run --rm --build superowner
```

Copier d’abord `.env.docker.example` vers `.env` et remplir les secrets avant les commandes Docker. L’espace connecté est accessible à `http://localhost:8080/#workspace`.

Vérifications V0.9 : compilation API, contrôle TypeScript frontend, build Angular, 23 tests backend et 3 tests Angular en DOM simulé réussis. Formatage contrôlé avec Prettier. Les migrations SQL historiques n’ont pas changé. Les tests d’intégration PostgreSQL/Docker et le contrôle visuel dans un navigateur réel n’ont pas été exécutés dans cet environnement. Le workflow CI est fourni mais n’a pas encore été exécuté sur GitHub.

Palette bleu foncé et corail sur la vitrine et l’application. Guide Firebase Hosting + VPS Hostinger : [DEPLOIEMENT-FIREBASE-HOSTINGER.md](DEPLOIEMENT-FIREBASE-HOSTINGER.md). Kit de prospection et argumentaire dirigeants : [marketing/KoraDesk-kit-commercial.md](marketing/KoraDesk-kit-commercial.md).

Le fichier firebase.json et l’adresse d’API configurable sont fournis. Aucun déploiement Firebase/Hostinger ni configuration DNS n’a été réalisé. Les domaines du guide sont des exemples à remplacer. La connexion réelle entre hébergeurs reste à tester ; les limites avant commercialisation ci-dessous restent applicables.

Nouveautés : board avec glisser-déposer Angular CDK (souris/tactile), journal d’activité par salarié/date/projet avec vues jour/mois/année et pagination, messages directs entre collègues, partage de liens HTTPS de visioconférence. Le chat est actualisé toutes les 5 secondes (100 derniers messages). Les appels audio/vidéo ne sont pas hébergés dans KoraDesk : un lien partagé ouvre le service externe choisi par les participants.

Les collaborateurs voient leurs propres comptes rendus ; administrateurs et responsables voient ceux de leur organisation. Les conversations sont accessibles uniquement à leurs deux participants, même pour un administrateur. Un compte rendu pour la même date/le même projet remplace le texte précédent de son auteur. L’administration locale peut créer de nouveaux comptes collaborateurs depuis Équipe (sans email envoyé ni réinitialisation d’un compte existant).

La vitrine présente six domaines sans privilégier l’école. La démo utilise une organisation de services et un atelier, avec des tickets transversaux et un filtre par service. La création par le superowner propose sept modèles de catégories (dont un généraliste). Administrateurs et responsables peuvent ajouter des catégories propres à leur organisation. Aucun secteur ne limite les fonctionnalités.

Migration 002 : ajout du secteur et des catégories, conservation des données existantes et classement neutre initial. Voir DOCKER.md pour mettre à jour une installation V0.2.

Angular 20 · NestJS 11 · PostgreSQL 17

## Messagerie V0.5

Groupes privés créés par les collaborateurs (2 à 51 participants, créateur inclus), messages et fichiers privés. Les participants sont choisis à la création ; leur modification et la suppression des groupes ne sont pas encore proposées. Les messages directs existants sont conservés.

Pièces jointes non vides, 10 Mo maximum par fichier, stockées dans PostgreSQL avec les messages (volume existant, aucun nouveau volume). Téléchargement authentifié réservé aux participants, y compris face aux administrateurs non participants. Les fichiers sont servis comme téléchargements, jamais affichés en HTML. Les quotas cumulés et l’analyse antivirus restent à ajouter avant commercialisation.

Disponibilité : en ligne, occupé ou déconnecté volontairement. Signal de présence toutes les 30 secondes sur l’espace connecté, expiration après 90 secondes sans signal. Les sessions expirées ou révoquées ne comptent plus. Les autres collègues voient l’état au prochain rafraîchissement (5 secondes). Le statut choisi est partagé entre sessions d’un même employé dans l’organisation ; une session encore active maintient sa présence.

La démonstration simule les collègues et conserve messages/fichiers uniquement en mémoire jusqu’au rechargement. Elle ne transmet aucun fichier à des destinataires réels.

Migration 004 automatique et additive : groupes, pièces jointes et présence. API : GET/POST chat/groups ; GET/POST chat/messages avec peer ou group ; POST chat/files en multipart (file et peer/group) ; GET chat/files/:id ; GET/POST chat/presence (status facultatif).

## Démarrer

Guide complet : **[DOCKER.md](DOCKER.md)**.

```sh
cp .env.docker.example .env
# Remplacer les deux mots de passe dans .env avant le premier lancement.
docker compose up --build -d
```

Ouvrir **http://localhost:8080/#workspace**, puis créer un compte. Cet espace utilise réellement PostgreSQL. La démo `#demo` reste fictive et volatile. Le site hébergé n’accède pas à votre ordinateur.

## Fonctionnalités de cette version locale

Inscription/connexion, session HttpOnly 8 h, logout, organisations isolées, contrôles de rôle côté serveur, tickets avec priorité/statut/responsable, commentaires, board, projets et jalons persistants. Abonnement avec suspension/expiration vérifiées par l’API ; informations d’abonnement encore accessibles. Opérateur protégé : suspension/réactivation avec motif, date de validité et audit. Compose avec migration séparée, Nginx et volume PostgreSQL.

## Tests

```sh
npm ci
npm run build:api
npx tsc --noEmit
node --test api/policy.test.cjs api/review-period.test.cjs
docker compose --profile test run --rm test
```

Le dernier test exige Docker démarré. Il appelle la vraie API et PostgreSQL. Les autres valident compilation et politique d’abonnement uniquement. Docker/PostgreSQL n’étant pas disponibles dans l’environnement de création, les tests d’intégration et le lancement des conteneurs n’y ont pas été exécutés. Voir DOCKER.md pour les limites et les tests manuels.

## Développement hors Docker

Configurer PostgreSQL et fournir DATABASE_URL ou PGHOST/PGDATABASE/PGUSER/PGPASSWORD, WEB_ORIGIN, PORT, éventuellement HOST. Les fichiers `.env` ne sont pas automatiquement chargés hors Compose. Utiliser une base neuve pour le schéma initial, avec un compte runtime non superutilisateur.

`npm run build:api` puis `npm run start:api`. Pour compiler le frontend connecté : `KORA_LOCAL_API=1 npm run build`. Servir `dist` par un reverse proxy transmettant `/api` à NestJS. Sans KORA_LOCAL_API, la compilation conserve la vitrine et la démonstration sans exposer une interface de connexion non opérationnelle sur le site hébergé.

## API

Préfixe `/api`. Les mutations exigent une origine identique à WEB_ORIGIN. Login pose un cookie HttpOnly et ne retourne pas de jeton au JavaScript. Les routes locataires exigent `X-Organisation-Id`, vérifié avec la session et l’abonnement.

- POST auth/login, POST auth/logout, GET auth/me, GET auth/organisations. Aucune inscription publique.
- GET/POST tickets ; PATCH tickets/:id (status, priority, assigneeId) ; GET/POST tickets/:id/comments.
- GET/POST projects ; GET/POST projects/:id/milestones ; PATCH projects/:id/milestones/:milestoneId.
- GET/POST members (création réservée à admin), GET billing, GET health, GET/POST categories (création réservée à admin/manager).
- GET reviews?period=day|month|year&date=YYYY-MM-DD|YYYY-MM|YYYY&page=1 avec filtres projectId/userId ; POST reviews (projectId, date, content).
- GET messages?peer=UUID ; POST messages (peer, body, kind=text|call_link).
- Superowner : GET/POST operator/organisations ; PATCH operator/organisations/:id/subscription (status, reason, paidThrough futur pour réactivation). Création : organisation, sector, name, email, password, plan (essential/team/organisation), status (suspended par défaut ou trial). Organisation, administrateur, abonnement, catégories et audit sont créés dans une transaction. Un email déjà utilisé provoque un conflit sans réinitialisation du compte existant.

## Avant commercialisation

Paiements/factures, invitations, emails, récupération de mot de passe, quotas globaux de stockage, analyse antivirus des fichiers, pagination complète, RLS, sauvegardes restaurables, sécurité production, Angular AOT, tests navigateur/accessibilité et documents commerciaux restent à réaliser. Configuration de développement, pas un SaaS prêt à vendre.


## Notifications V0.7

Migration 005 additive : boîte de notifications persistante, déclencheurs PostgreSQL transactionnels et diffusion LISTEN/NOTIFY vers un flux SSE authentifié. Les messages privés/groupes/fichiers, affectations, commentaires et changements de statut de tickets créent des notifications. Pour les tickets, les destinataires sont le créateur et/ou le responsable, pas tous les administrateurs ; un changement de statut peut notifier son propre auteur.

Cloche, filtre toutes/non lues/messages/tickets, 100 notifications récentes, compteur de toutes les non lues, lecture individuelle/globale et ouverture de la destination. Les conversations ont des compteurs et un bouton de lecture globale. Les compteurs concernent les messages reçus après la migration, sans rattrapage historique. Lire une notification ne marque pas automatiquement toute la conversation comme lue.

La messagerie réagit au flux de notifications et conserve une vérification toutes les 5 secondes en secours. L’accès au flux est revérifié avant chaque livraison et toutes les 15 secondes ; une session révoquée, un abonnement suspendu ou une adhésion retirée ferme le flux. Reconnexion navigateur automatique en cas de rupture réseau. Une perte de la connexion PostgreSQL LISTEN fait sortir le processus ; Compose redémarre l’API.

La démo expose « Simuler un message reçu » dans la cloche : notification et message fictifs en mémoire, aucun destinataire réel. Les emails, push navigateur, sons, horaires de tranquillité, sourdine des groupes, mentions, rappels d’échéances, circuits de validation et brief de direction restent à développer. Cette livraison constitue la première étape des notifications, sans annoncer ces fonctions comme disponibles.

API : GET notifications ; POST notifications/read avec id, all:true ou targetType/targetId ; GET notifications/stream. GET tickets/:id ouvre un ticket par identifiant en revérifiant les droits. Configuration externe : conserver les en-têtes CORS et les cookies décrits dans le guide Firebase, ne pas mettre le flux SSE en cache et désactiver sa mise en tampon dans le reverse proxy. X-Accel-Buffering:no est envoyé par l’API ; heartbeat de 15 secondes compatible avec le proxy local.

Validation : compilation TypeScript/API, analyse des 5 templates Angular, builds et 14 tests unitaires existants. Les tests d’intégration ajoutés vérifient confidentialité, lecture privée et livraison SSE ; Docker/PostgreSQL n’étant pas disponibles ici, ils restent à exécuter. Aucun test navigateur réalisé.


## Identité et documents V0.8
Nouveau logo PNG transparent intégré aux en-têtes et au kit marketing HTML autonome. Le fichier est une image raster, pas un SVG vectoriel. Les pages mentions-legales.html, confidentialite.html, conditions.html et cookies.html sont accessibles depuis la vitrine et l’espace connecté. Elles sont explicitement préparatoires : identité, contacts, hébergeurs réels, conservation et clauses contractuelles doivent être finalisés puis validés avant souscription. Aucun consentement contractuel ni certification de conformité n’est inventé.

Paiements initiaux en espèces : devis, remise à une personne habilitée, reçu et vérification manuelle. La caisse et les factures restent hors application ; utiliser l’opérateur existant et référencer le reçu dans le motif. Pas de nouveau registre comptable ni reçu fiscal automatique. Les polices externes Google Fonts ont été retirées ; utilisation des polices de l’appareil.

Pour finaliser : raison sociale/nom légal, forme juridique, pays et adresse, immatriculation/identifiants applicables, responsable de publication, email/téléphone de support et données personnelles, identité des encaisseurs habilités, hébergement et régions, politique de conservation, modalités de remboursement, restitution et support. Ne pas collecter de données clients sur la seule base de ces modèles.
