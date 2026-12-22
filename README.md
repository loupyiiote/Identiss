# Identiss

Application pour systèmes pluriels (TDI et troubles dissociatifs) :
alters, front et co-front, journal, chat du système, inner, notes,
sondages, statistiques, bloc-notes du système et fiches de proches.

Version PWA synchronisée : compte e-mail + mot de passe, code PIN à
8 chiffres (et Face ID / empreinte si l'appareil le permet dans la
version installée), données synchronisées entre appareils via un
projet Supabase dédié. Identiss est séparée de Kintsugi.

## Installation

- **iPhone** : ouvrir l'adresse de l'application dans Safari, bouton
  **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
- **Android** : ouvrir l'adresse dans Chrome, menu ⋮ →
  **Installer l'application** (ou **Ajouter à l'écran d'accueil**).

## Mode démo

Sans compte configuré (ou pour découvrir l'application), le mode démo
permet d'essayer Identiss avec des données locales sur l'appareil,
sans synchronisation. Les données démo ne sont pas envoyées au serveur.
Penser à exporter en JSON pour garder une sauvegarde.

## Version

- PWA Identiss v2 (synchronisée, Supabase + GitHub Pages).
- Imports : export JSON Identiss, Simply Plural, PluralSpace
  (aperçu avant fusion).
- Sauvegarde : export JSON régulier recommandé.
