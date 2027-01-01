# CHOLOTO Dashboard

Site d’administration en **React + TypeScript + Vite**, connecté au projet Firebase existant `choloto-6aa5b`.

## Développement

Node.js 22.12 ou supérieur.

```bash
npm ci
npm run dev
```

Ouvrir l’adresse locale affichée par Vite. La connexion Google utilise les mêmes comptes et règles Firebase que l’ancienne version. Le domaine local doit être autorisé dans Firebase Authentication.

```bash
npm test
npm run build
npm run preview
# Tests navigateur (Google Chrome installé)
npm run test:e2e
```

Le site compilé est dans `dist/`. Aucune installation Flutter n’est nécessaire pour développer, tester ou compiler le site React.

## Hébergement

Les adresses de production restent :

- https://ladministrateur.choloto.com/
- https://choloto-dashboard.pages.dev/

Cloudflare Pages : commande de compilation `npm run build`, dossier de sortie `dist`. La configuration Wrangler pointe désormais vers ce dossier. Les routes SPA et les en-têtes sont dans `public/` ; la fonction `/api/country` reste dans `functions/`.

Pour rafraîchir les copies de résultats officiels avant compilation :

```bash
npm run results
npm run build
npx wrangler pages deploy dist --project-name choloto-dashboard --branch main
```

Le workflow GitHub Pages utilise Node et React, conserve son horaire de rafraîchissement des résultats et compile avec le préfixe `/choloto-dashboard/`. Les données officielles sont téléchargées dans son artefact après compilation.

## Fonctionnement

- Routes existantes conservées : tableau de bord, tirages, prédictions, BINGO, croix, historiques, membres, paiements, support et paramètres.
- Google Authentication ; accès réservé au compte administrateur existant ou au claim Firebase `admin`.
- Un membre reçoit son premier badge dès l’activation VIP. Après expiration, il conserve le rang atteint uniquement si ses périodes d’accès VIP vérifiées totalisent strictement plus de 14 jours, avant tout arrondi d’affichage. Dans **Paramètres → Badges VIP**, les administrateurs peuvent modifier les noms et les seuils en jours cumulés. L’application et le dashboard utilisent les huit paliers par défaut tant que le document `vip_badges/config` est absent.
- Pour activer les badges en production, publier d’abord les règles Firestore depuis le dépôt de l’application **choloto app**, qui contient le jeu de règles des clients mobiles, puis les nouvelles versions du dashboard et de l’application.
- Transactions atomiques pour les paiements et révisions du bot.
- Compensation en jours depuis Membres : tous les VIP actifs au lancement ou membres sélectionnés. Prolongation de l’échéance (ou départ du jour courant si expirée), historique sans encaissement ni renouvellement, reprise dans le même onglet sans double attribution après interruption.
- Publication automatique des tirages toutes les dix minutes pendant une session ouverte, après activation dans Tirages. Historique vérifié sur le serveur avant toute publication automatique.
- Export Excel des membres et export CSV des transactions ; reçus imprimables en PDF.
- Dans Prédictions, le vocal VIP est facultatif. Enregistrer ou importer un audio de trois minutes maximum (fichier de 32 Mo maximum). Lancer la préécoute puis cliquer sur chaque rubrique au moment où elle commence. La croix d’un repère l’efface. L’édition dans Historique permet aussi de joindre, remplacer ou retirer le vocal après publication.
- Le dashboard encode un MP3 mono à 40 kbit/s localement et envoie le fichier dans Firebase Storage sous `vipAudio/{predictionId}/{revision}.mp3`. Une transaction Firestore associe ensuite le descripteur `vip_audio` au chemin et aux repères privés de `prediction/{id}/vipAudio/voice`. La lecture authentifiée nécessite les règles Firestore et Storage du dépôt Flutter. Les anciens fichiers sont supprimés après le remplacement ou le retrait du vocal si Storage est disponible. Les prédictions sans audio gardent leur format existant.
- Le support accepte les messages, images JPEG et enregistrements audio WAV mono à 8 kHz de 30 secondes maximum. À l’ouverture du dashboard, le nettoyage supprime chaque conversation avec ses messages et pièces jointes après 60 jours d’inactivité si elle est « À répondre », ou après 15 jours si elle est répondue ou traitée. Les stories Communauté expirent après 24 heures et seules leurs statistiques anonymes sont conservées après le nettoyage.
- Thème clair/sombre et mise en page mobile.

La rubrique Communauté lit et modère directement dans Firestore. Les statuts et commentaires actifs contiennent l’UID Firebase de leur auteur, masqué dans le fil. Le nettoyage conserve les totaux sans texte ni UID.

Trois comptes distincts signalant le même statut déclenchent une suspension de 24 h. Les signalements déjà classés, ceux de l’auteur, des invités ou des anciennes versions Firestore sans preuve de compte membre restent hors du calcul. Une suspension masque les statuts de l’auteur aux autres lecteurs et bloque la publication et la modification de statuts ainsi que les commentaires dans Communauté et Bingo. L’auteur peut supprimer ses statuts. Les modérateurs peuvent toujours les examiner. Lever la suspension réaffiche les statuts encore actifs sans prolonger leur durée de vie.

Pour l’activation, attendre que l’index de groupe de collections `body.uid` soit prêt. Depuis `choloto app/firebase`, les cibles concernées sont les règles Firestore, `communityMedia`, `syncCommunityVisibility`, `onCommunityReportCreated` et, pour le service historique, `communityStories`. La version du dashboard qui authentifie l’accès aux médias masqués et la mise à jour Flutter complètent cette évolution.

## Cadeaux

**Paramètres → Cadeaux → Modifier les cadeaux** permet de modifier les six illustrations, les noms français, anglais et créoles, les prix HTG et USD, les minimums et les options actives. Seules les gourdes sont activées par défaut. Le montant libre commence à 250 HTG ou à 5 USD lorsque les dollars sont activés.

Les comptes et bénéficiaires restent gérés dans **Support → Bot du service client → Informations de paiement**. Publier le moyen de paiement, puis le choisir dans la liste de sa devise. Les tarifs VIP restent indépendants. L’application affiche les instructions de transfert manuel.

À chaque ouverture, l’application et l’éditeur consultent les documents publics `giftSettings/config` et `support_bot/config`. Le catalogue ne conserve que les identifiants des moyens de paiement. Si le catalogue est absent, les valeurs initiales de [gifts.json](src/services/gifts.json) s’appliquent avec le moyen MonCash actif en gourdes. Un moyen désactivé, supprimé ou de devise différente rend la devise concernée indisponible. Seul un administrateur peut enregistrer une nouvelle révision du catalogue.

La mise en service nécessite la règle Firestore de `giftSettings/config` du dépôt **choloto app** avant les nouvelles versions de l’application et du dashboard. L’éditeur préserve les documents du bot et des abonnements.

## Utilisateurs de l’application

Le tableau de bord utilise la session Firebase de l’administrateur. Il ne demande aucune autorisation Google Analytics. Le compteur des profils actifs lit le champ existant `user.engagement.lastActiveDay`, indépendamment des visites.

Le décompte des visites commence à la mise à jour de l’application. Il couvre les installations mobiles et les navigateurs, y compris avant connexion. Une même personne sur deux appareils peut donc compter deux fois. Les visites hors ligne ne sont pas reconstituées.

- Chaque installation conserve un UUID aléatoire local. La collection privée `appAudience` utilise son empreinte et ne conserve ni identifiant de compte, ni nom, ni adresse électronique.
- Un visiteur compte une fois par période. Une connexion vérifiée au cours de la période le classe dans « Avec compte ». Les sessions Firebase anonymes restent dans « Sans connexion ». « Mode invité » compte séparément les installations ayant choisi ce bouton, même si elles se sont connectées ensuite.
- La courbe regroupe les visites par heure ou par jour en heure d’Haïti. Les totaux de la période sont dédupliqués indépendamment des points de la courbe. Une pause de 30 minutes ouvre une nouvelle session. Pendant l’utilisation au premier plan, l’application signale sa présence toutes les dix minutes.

Pour l’activation, publier les deux fonctions depuis `choloto app/firebase`, puis les clients Flutter et le dashboard. Les règles Firestore existantes suffisent.

```sh
firebase deploy --project choloto-6aa5b --only functions:functions:recordAppVisit,functions:functions:getDashboardAudience
```

La fenêtre de calcul est limitée à 90 jours. Pour supprimer aussi les documents inactifs après 90 jours, activer la politique TTL sur `appAudience.expiresAt` prévue dans `firestore.indexes.json`. Vérifier les index distants avant de publier la configuration. Le rapport de période lit un document par installation active dans la période. Seul le compteur des 30 dernières minutes est actualisé automatiquement toutes les minutes.

## Sources

Le code web actif est dans `src/`. Les sources Flutter (`lib/`, `web/`, `android/`, `ios/`, `pubspec.yaml`) restent conservées comme référence de migration, y compris les modifications locales préexistantes. Elles ne font plus partie de la compilation ni du workflow web.

Les tests React utilisent des données simulées et ne modifient pas Firebase en production. Une recette avec une session administrateur est nécessaire pour confirmer les autorisations OAuth et les services Firebase réellement déployés.

## Notifications du dashboard

Sur chaque appareil, ouvrir **Paramètres → Notifications → Activer sur cet appareil**. Sur iPhone ou iPad (iOS/iPadOS 16.4 ou ultérieur), ajouter d’abord le dashboard à l’écran d’accueil et le lancer depuis son icône.

Le dashboard utilise la clé VAPID publique existante de `choloto-6aa5b`. Les abonnements administrateur sont enregistrés par une fonction authentifiée dans la collection privée `dashboard_push_devices`. Les nouveaux messages des utilisateurs et les demandes de paiement passant à `pending` déclenchent des notifications FCM. La notification ouvre la conversation ou la demande par son identifiant, y compris si elle est hors de la liste affichée.

Pour la mise en production, publier la compilation web avec son manifeste et son service worker, et déployer les trois fonctions ciblées depuis le dossier `firebase/` :

```bash
firebase deploy --project choloto-6aa5b --only functions:functions:setDashboardPushDevice,functions:functions:notifyDashboardSupport,functions:functions:notifyDashboardPayment
```

## Landing page choloto.com

L’interrupteur dans **Paramètres → Pop-up de choloto.com** enregistre directement l’état du pop-up et de sa miniature. La fonction `/api/vip-popup?settings` lit et écrit le booléen `enabled`. La clé KV `vip-popup-enabled` est indépendante du fichier image. Si elle est absente, le pop-up reste activé par défaut.

Dans **Support → Bot → Plans**, utiliser **Publier** pour enregistrer les offres. La fonction Cloudflare Pages `/api/pricing` lit uniquement le champ `plans` de `support_bot/config` et retourne les tarifs actifs au site. GitHub Pages génère séparément une copie de secours dans le dépôt `cholotohaiti`.

Dans **Paramètres → Pop-up de choloto.com → Modifier le visuel**, sélectionner un JPEG, PNG ou WebP de 20 Mo maximum puis vérifier l’aperçu et publier. Le navigateur conserve les proportions et convertit l’image en JPEG, avec un grand côté de 1 800 pixels maximum. La fonction `/api/vip-popup` vérifie la session Firebase et les droits d’administration à chaque écriture. La clé `vip-popup.jpg` de l’espace Cloudflare KV `CHOLOTO_LANDING` sert le pop-up et la miniature. En l’absence de visuel personnalisé, le service redirige vers `https://choloto.com/vipjuin.jpeg`.

Les deux dashboards utilisent les fonctions du domaine `ladministrateur.choloto.com`. Publier aussi les fonctions avec Wrangler depuis la racine du projet quand elles changent. Le déploiement GitHub Pages du dashboard ne les met pas à jour.
