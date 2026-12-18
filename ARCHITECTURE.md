# Architecture KoraDesk V0.10

La création des clients passe exclusivement par `POST /api/operator/organisations`, authentifié et réservé au superowner. L’interface de connexion ne contient aucune inscription ; `POST /api/auth/register` n’existe plus. Le service valide les données et crée dans une même transaction l’organisation, son administrateur, ses catégories, son abonnement et un événement d’audit. Le client commence suspendu ou en essai de 14 jours ; l’activation payante exige ensuite la procédure de règlement vérifié. Les comptes administrateurs clients n’obtiennent jamais le rôle plateforme.

## Responsabilités

| Emplacement                                               | Rôle                                                                                                                               |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `api/main.ts`                                             | Point d’entrée sans routes ni SQL                                                                                                  |
| `api/src/bootstrap.ts`                                    | HTTP, CORS, politique d’origine et limitation des connexions                                                                       |
| `api/src/app.module.ts`                                   | Assemblage des modules NestJS                                                                                                      |
| `api/src/core/`                                           | Connexions PostgreSQL, bus, gardes, sécurité partagée                                                                              |
| `api/src/features/<fonction>/`                            | Module, contrôleur HTTP et service par fonctionnalité                                                                              |
| `api/policy.ts`, `api/review-period.ts`, `api/sectors.ts` | Fonctions pures partagées lorsque nécessaire avec le frontend                                                                      |
| `web/main.ts`                                             | Bootstrap Angular uniquement                                                                                                       |
| `web/app/app.component.*`                                 | Choix vitrine, démonstration ou espace connecté                                                                                    |
| `web/app/workspace/`                                      | Shell connecté, état de session/organisation et modèles                                                                            |
| `web/app/core/api-client.service.ts`                      | Transport HTTP avec cookie et organisation explicite                                                                               |
| `web/app/features/`                                       | Écrans auth, tickets/board, projets, catégories, équipe, abonnement, administration, journal, chat, notifications, vitrine et démo |
| `scripts/`                                                | Migrations, provisionnement, tests et adaptation du build                                                                          |

Les contrôleurs délèguent aux services injectés. Aucun service ne construit un contrôleur avec `new`. Les fonctionnalités métier passent par `SessionGuard` puis `TenantGuard`. La facturation reste accessible au membre d’une organisation suspendue. La gestion des abonnements exige le rôle plateforme.

PostgreSQL est injecté pour permettre des tests avec une base substituée. Les transactions et filtres `organisation_id` sont conservés. Le bus LISTEN utilise une connexion dédiée distincte du pool ; les connexions sont fermées à l’arrêt de NestJS.

Les services contiennent actuellement leurs requêtes SQL. Introduire des repositories lorsque des requêtes deviennent partagées ou complexes, au lieu de les copier. Les services de session et de flux conservent certains adaptateurs HTTP (cookies, téléchargement, SSE).

## Angular

Chaque écran a un `.component.ts` et un `.component.html`. Les actions tickets, projets, équipe, catégories et abonnements sont dans leurs composants respectifs. `WorkspaceState`, fourni au niveau du shell, coordonne session, organisation et données partagées ; il n’est pas un singleton global entre espaces montés. Le transport HTTP est séparé de cet état.

Les composants de collaboration conservent leurs contrats d’entrée et leur nettoyage des temporisateurs. La démonstration et ses données fictives sont isolées dans `features/demo`. Les styles communs restent dans `web/styles.css`, `web/live.css` et `web/team.css` ; les styles spécifiques nouveaux doivent être encapsulés dans leur composant.

Le build utilise encore Angular JIT avec esbuild, pas Angular CLI/AOT. `scripts/angular-resources.mjs` résout les `templateUrl` au build et vérifie la syntaxe Angular. `tsc` vérifie TypeScript mais pas tous les types des templates. CLI/AOT et `strictTemplates` restent une étape dédiée.

## Superowner

Le compte plateforme correspond au champ historique `users.is_operator`. Il administre les abonnements sans appartenir à un client. Le nom « superowner » ne donne pas de droit implicite de lecture des conversations privées ou de tous les tickets.

La commande lit `SUPEROWNER_EMAIL`, `SUPEROWNER_PASSWORD` et `SUPEROWNER_NAME`. Elle utilise une transaction et un verrou PostgreSQL ; le mot de passe est haché avec scrypt et un sel aléatoire. Si le compte plateforme existe, elle ne change rien. Si l’email appartient à un client, elle échoue sans le promouvoir. Aucun mot de passe par défaut et aucune inscription publique.

Avec Docker, consulter DOCKER.md. Hors Docker, fournir aussi les paramètres PostgreSQL (`DATABASE_URL` ou variables `PG*`) dans un `.env` protégé, appliquer les migrations puis exécuter sous Node 22 :

```sh
npm run build:api
node --env-file=.env scripts/create-superowner.mjs
```

Les scripts de maintenance utilisent un accès PostgreSQL privilégié distinct de l’API. Retirer le mot de passe de bootstrap du fichier après provisionnement. La rotation/récupération des mots de passe n’est pas encore intégrée.

## Vérification et contributions

```sh
npm run check
npm run format:check
docker compose --profile test run --rm test
```

`check` compile l’API, contrôle TypeScript frontend, exécute les tests unitaires et les composants Angular dans un DOM simulé, puis compile les templates. Les tests frontend couvrent la vitrine/démo, les dialogues, les écrans métier et le superowner sans organisation. Ils ne remplacent pas un test visuel dans un navigateur ni les tests d’intégration PostgreSQL.

Le workflow `.github/workflows/ci.yml` fournit une vérification Node 22 et PostgreSQL 17 pour un dépôt GitHub. Il utilise des mots de passe éphémères de CI, jamais les secrets d’exploitation. Les tests d’intégration nécessitent un véritable PostgreSQL ; une base substituée ne prouve pas la persistance réelle.

Pour ajouter une fonctionnalité : créer module/contrôleur/service, enregistrer le module dans `AppModule`, vérifier rôle et organisation avant chaque accès, ajouter les tests d’isolation, puis créer composant/template frontend et modèles. Ne jamais modifier une migration appliquée : ajouter une version au registre du migrateur.

## Limites avant commercialisation

Cette restructuration n’est pas une certification de sécurité ou de disponibilité. Restent notamment : tests PostgreSQL réels dans CI, typage complet des DTO et réponses API, validation centralisée, Angular AOT/strictTemplates, récupération de compte et MFA administrateur, quotas/antivirus des fichiers, sauvegardes/restauration vérifiées et limitation des tentatives partagée entre instances. Les validations manuelles existantes sont conservées.
