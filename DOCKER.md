# KoraDesk — Docker local

## V0.4 : board, journal et messagerie

La migration 003 ajoute les comptes rendus et messages sans supprimer les tables existantes. Mise à jour : conserver `.env` et le volume, remplacer les sources, `docker compose down` sans `-v`, puis `docker compose up --build -d`.

1. Se connecter en administrateur. Dans Équipe, créer deux collaborateurs de test avec des emails distincts et mots de passe de 12 caractères minimum. Aucun email n’est envoyé ; aucun mot de passe existant n’est réinitialisé. La vérification email, le changement forcé du mot de passe initial et les invitations restent à ajouter avant production.
2. Dans Board, utiliser la poignée ⠿ pour déplacer un ticket entre statuts. Le statut reste modifiable dans le détail du ticket pour le clavier. Recharger pour vérifier la persistance.
3. Créer un projet, ouvrir Journal, choisir une date et ce projet, puis saisir le travail réalisé. Tester Jour/Mois/Année et les filtres collaborateur/projet. Un salarié voit ses propres comptes rendus ; admin/responsable voit l’équipe. Un nouveau compte rendu pour la même date et le même projet remplace le précédent de son auteur.
4. Ouvrir une session privée avec le compte d’un collègue. Tester l’envoi/réception dans Messagerie (actualisation 5 secondes, 100 derniers messages). Un administrateur non participant ne peut pas lire la conversation via cette API.
5. Dans le chat, partager un lien HTTPS de votre service de visioconférence. Il ouvre ce service externe : ni WebRTC, ni serveur d’appels, ni enregistrement audio/vidéo ne sont intégrés à KoraDesk.

Les tests d’intégration fournis couvrent les limites de période, les droits sur les comptes rendus et la confidentialité des conversations. Ils restent à exécuter avec Docker/PostgreSQL ; aucune interaction navigateur/tactile n’a pu être vérifiée ici.

## Mise à jour V0.2 → V0.3

Conserver le dossier de projet `koradesk`, son `.env` et le volume existant. Remplacer les fichiers source par ceux de cette archive sans remplacer `.env`, puis exécuter `docker compose down` (sans `-v`) et `docker compose up --build -d`. La migration 002 ajoute les secteurs et catégories ; elle ne supprime aucun ticket ni organisation et ne modifie pas la migration 001 déjà appliquée. Les organisations existantes reçoivent le modèle généraliste.

Le superowner choisit le secteur lors de la création du client dans Administration. Le choix fournit les catégories de départ sans limiter les fonctionnalités. Les administrateurs et responsables peuvent ensuite ajouter leurs catégories dans l’onglet Catégories.

Angular + NestJS + PostgreSQL. Le site en ligne reste une démo indépendante et n’accède pas à votre ordinateur.

## Démarrage (Mac, Windows ou Linux)

Installer Docker avec Compose v2, puis ouvrir un terminal dans le dossier décompressé `koradesk`.

```sh
cp .env.docker.example .env
```

Remplacer les deux mots de passe dans `.env` par des valeurs longues et différentes avant le premier démarrage. Ne pas publier ce fichier.

```sh
docker compose up --build -d
docker compose ps
docker compose logs --tail=100 api migrate
```

Renseigner les variables `SUPEROWNER_*` dans `.env`, puis exécuter `docker compose --profile admin run --rm --build superowner`. Ouvrir **http://localhost:8080/#workspace**, se connecter avec ce compte et créer les clients depuis Administration. Il n’y a aucune inscription publique. Utiliser `localhost`, pas `127.0.0.1` : la protection d’origine exige l’adresse configurée. WEB_PORT est modifiable dans `.env` si nécessaire.

- `/` : vitrine ; `/#demo` : données fictives volatiles.
- `/#workspace` : données réellement conservées dans PostgreSQL.

## Persistance

Créer un ticket, un commentaire, un projet et un jalon ; recharger la page. Refaire le test après :

```sh
docker compose restart api web
```

Pour arrêter sans effacer : `docker compose down`. Pour relancer : `docker compose up -d`. Le volume est conservé. **Ne pas utiliser l’option `-v` : elle supprimerait les données du volume.**

## Administration et impayés

Renseigner `SUPEROWNER_EMAIL`, `SUPEROWNER_PASSWORD` (16 caractères minimum) et éventuellement `SUPEROWNER_NAME` dans `.env`, puis créer le compte plateforme sans organisation fictive :

```sh
docker compose --profile admin run --rm --build superowner
```

Ouvrir `http://localhost:8080/#workspace` et se connecter avec ces identifiants. L’administration s’ouvre même sans appartenance à une organisation. La commande est idempotente : elle ne remplace jamais un mot de passe existant et refuse de promouvoir automatiquement un compte client. Modifier `.env` ne réinitialise donc pas le compte.

Le rôle plateforme conserve le champ PostgreSQL historique `is_operator`. Il permet de créer les organisations et leurs administrateurs, puis de gérer les abonnements, sans droit implicite de lecture des messages ou tickets clients. Il n’existe plus d’inscription publique, ni dans l’interface ni dans l’API.

Dans Administration, créer un client avec un email administrateur distinct et un mot de passe initial de 12 caractères minimum. Choisir un essai de 14 jours ou laisser l’accès suspendu en attendant le règlement. Transmettre les identifiants par un canal sécurisé : aucun email automatique n’est envoyé. Se connecter avec ce compte dans une session privée. Suspendre l’organisation depuis le superowner en indiquant un motif : le serveur refuse les fonctions métier et maintient l’accès à l’abonnement. Les autres organisations restent indépendantes.

Ne pas committer `.env`. Avec Docker Compose, entourer les secrets contenant `$` ou `#` de guillemets simples dans `.env` pour les conserver littéralement. Après création, retirer `SUPEROWNER_PASSWORD` de `.env` et conserver le secret dans un gestionnaire de mots de passe. Ces variables ne sont transmises qu’au conteneur temporaire `superowner`, jamais à `api` ou `web`.

Réactivation : état Actif, date future et motif. Aucun paiement n’est réellement encaissé. Les modifications sont auditées en base.

## Tests d’intégration

Après démarrage :

```sh
docker compose --profile test run --rm test
```

Tests contre la vraie API/PostgreSQL : session, refus inter-clients, restrictions demandeur, affectation, commentaires, jalons, persistance sur nouvelle session, suspension, réactivation, expiration, audit, origine étrangère et logout. Ils créent des comptes aléatoires `@example.test` et suppriment seulement leurs enregistrements exacts après exécution. Utiliser uniquement la base locale, pas la production.

**Validation effectuée :** compilations et tests unitaires. Docker/PostgreSQL sont absents de l’environnement de création ; démarrage des conteneurs et tests d’intégration restent à exécuter chez vous. Aucun test navigateur effectué.

## Architecture et précautions

- Seul Nginx est exposé sur la boucle locale. Il sert Angular et transmet `/api` à NestJS ; PostgreSQL n’a pas de port publié.
- Compte DB applicatif non-superutilisateur distinct du compte de migration.
- Migration transactionnelle, verrouillée, historique avec empreinte : répétable sur une base déjà initialisée par ce script. Le script initial nécessite une base neuve. Une base issue de l’ancien SQL manuel nécessite une reprise contrôlée de l’historique.
- Les scripts d’initialisation du rôle DB ne sont exécutés que sur volume vierge. Changer `.env` ne change pas le mot de passe déjà stocké dans PostgreSQL.
- Cookies HttpOnly/SameSite Strict, contrôle d’origine, session 8 h et révocation serveur ; HTTP local, donc COOKIE_SECURE=false.
- Liste limitée à 100 tickets et 200 commentaires. Invitations, pièces jointes, emails, récupération de mot de passe, paiement, quotas et sauvegardes automatiques non intégrés.
- Isolation par contrôles API et clés composites ; PostgreSQL RLS non activé.
- Réservé au développement : avant Internet, HTTPS/cookies Secure, secrets gérés, anti-abus distribué (actuellement mémoire, global derrière le proxy), sauvegardes restaurables, durcissement auth/RLS, tests navigateur et Angular AOT sont nécessaires.


## V0.5 — fichiers, groupes et présence

Mettre à jour les sources en conservant `.env` et le volume PostgreSQL, puis relancer `docker compose up --build -d`. La migration 004 conserve les messages existants. Ne pas utiliser `down -v` pour une mise à jour.

Dans Messagerie, créer un groupe en sélectionnant des collègues. Envoyer un fichier non vide de moins de 10 Mo, puis le télécharger depuis un autre compte participant. Un administrateur non participant n’a pas accès aux fichiers ou messages du groupe. Changer sa disponibilité puis vérifier depuis un second compte ; après fermeture de toutes les sessions, le statut devient déconnecté sous environ 95 secondes. Une déconnexion explicite révoque immédiatement le signal de cette session.

Les nouveaux tests d’intégration couvrent groupes privés, isolation entre clients, fichiers, limite de taille, présence, expiration et déconnexion. Ils nécessitent Docker/PostgreSQL et n’ont pas été exécutés dans l’environnement de création. Les fichiers sont stockés dans la base ; inclure leur volume dans les sauvegardes et prévoir un quota global avant exploitation commerciale.


## V0.7 — notifications

Conserver `.env` et les volumes, mettre à jour les sources puis `docker compose up --build -d`. Migration 005 automatique. Ouvrir deux comptes de la même organisation dans deux navigateurs. Envoyer un message : la cloche du destinataire et le compteur de conversation doivent augmenter. Cliquer sur la notification ouvre la conversation ; utiliser « Marquer la conversation comme lue » pour acquitter toutes ses notifications. Tester aussi attribution, commentaire et statut d’un ticket. Un troisième compte non participant ne doit rien recevoir pour le chat privé.

Exécuter `docker compose --profile test run --rm test` sur la base de test locale. Le test SSE a un délai maximal de dix secondes. Les notifications antérieures à la migration ne sont pas générées. La démo du site est fictive ; utiliser /#workspace pour tester le backend réel.
