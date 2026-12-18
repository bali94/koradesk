# KoraDesk — Firebase Hosting + VPS Hostinger
Préparation V0.6. Aucun compte cloud ni domaine n’a été configuré depuis cette conversation. Le changement de palette est inclus dans les sources.

## Architecture retenue
- Web Angular et vitrine : Firebase Hosting.
- API NestJS + PostgreSQL : VPS Hostinger avec Docker.
- Deux sous-domaines HTTPS du même domaine que vous possédez : app.votre-domaine.tld et api.votre-domaine.tld.
- PostgreSQL reste sur le réseau Docker, sans port public.
Hostinger propose aussi des offres Node.js, mais pour exécuter notre composition Docker avec PostgreSQL sur place, choisir un VPS. Administration, sauvegardes et mises à jour restent à votre charge.

## 1. Publier seulement la vitrine et la démo
Depuis le dossier du projet :
```sh
npm ci
npm run build
npm install -g firebase-tools
firebase login
firebase deploy --only hosting --project VOTRE_ID_FIREBASE
```
Remplacer VOTRE_ID_FIREBASE par l’identifiant réel de votre projet Firebase. Le fichier firebase.json est fourni ; il publie dist. Cette compilation ne présente pas de connexion à une API inexistante. Vous pouvez déjà montrer le produit avec des données fictives.

## 2. Préparer le backend
Conserver le Compose fourni pour les essais locaux. Avant un pilote sur Internet, préparer une configuration serveur distincte :
- Installer Docker/Compose sur le VPS, copier le projet et créer les secrets .env.
- Exécuter PostgreSQL, la migration puis l’API avec les images fournies ; ne publier aucun port PostgreSQL.
- Placer un reverse proxy HTTPS (Nginx ou Caddy) devant l’API ; exposer 443 et la route /api. Le proxy doit accepter 11 Mo pour les pièces jointes.
- Renseigner WEB_ORIGIN=https://app.votre-domaine.tld et COOKIE_SECURE=true dans l’environnement réel du conteneur API. Ces valeurs remplacent celles de développement actuellement présentes dans compose.yaml.
- Connecter le sous-domaine api au VPS, installer son certificat HTTPS, vérifier /api/health.
- Configurer sauvegardes de la base (fichiers du chat inclus), restauration testée, protection contre les abus et surveillance.
Le guide ne constitue pas un déploiement serveur réalisé. Ne pas exposer tel quel le Compose local : il est configuré pour localhost et les cookies HTTP.

## 3. Brancher Angular à l’API
Connecter app.votre-domaine.tld à Firebase Hosting, puis compiler :
```sh
KORA_LOCAL_API=1 KORA_API_BASE=https://api.votre-domaine.tld/api npm run build
firebase deploy --only hosting --project VOTRE_ID_FIREBASE
```
KORA_LOCAL_API=1 active l’espace connecté (nom historique). KORA_API_BASE est une adresse publique intégrée à la compilation, jamais un secret. Sans cette variable, l’API reste /api pour Docker local.

Le frontend utilise credentials:include. Le backend autorise exactement WEB_ORIGIN et vérifie cette origine sur les mutations. Les cookies restent HttpOnly, host-only et SameSite=Strict. Deux sous-domaines HTTPS du même domaine permettent de conserver ce fonctionnement. Ne pas utiliser le domaine web.app avec une API sur un domaine sans rapport : les cookies Strict ne sont pas envoyés entre ces sites. Une telle variante exigerait une conception d’authentification distincte.

Firebase Hosting ne transmet pas automatiquement /api à Hostinger : le navigateur appelle explicitement KORA_API_BASE. Les réécritures dynamiques documentées par Firebase visent Cloud Functions/Cloud Run ; aucune fausse règle de proxy externe n’est fournie.

## 4. Vérifier avant d’accueillir un client pilote
Connexion, déconnexion, cookie Secure, actualisation de page, création de ticket, chat à deux comptes, upload/download, séparation entre organisations et blocage d’abonnement. Exécuter les tests d’intégration sur un environnement de test distinct, jamais sur la base client.
Les compilations locales peuvent être vérifiées ici, pas vos DNS, certificats ni la connexion réelle entre les deux hébergeurs.

## Sources officielles consultées le 16 septembre 2026
- Configuration Firebase Hosting : https://firebase.google.com/docs/hosting/full-config
- PostgreSQL chez Hostinger : https://www.hostinger.com/support/which-databases-and-data-tools-are-supported-at-hostinger/
- Docker sur VPS Hostinger : https://www.hostinger.com/support/hostinger-docker-catalog-applications/
