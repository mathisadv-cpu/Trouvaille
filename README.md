# Trouvaille

Classe les skills, plugins, serveurs MCP et optimisations GitHub utiles à Claude et à ton Qwen local, puis les installe ou t'explique comment faire.

- **Installer** : télécharge `Trouvaille-Setup.exe` dans les Releases du dépôt (Windows 10 ou 11), puis ouvre-le. `Trouvaille.exe` est la version sans installation
- **Lancer depuis le code** : `py -m pip install -r requirements.txt`, puis `py app.py`
- **Reconstruire l'exe et l'installateur** : `construire.bat` (demande Python et Inno Setup 6)
- **Tester** : `py -m unittest`

## La note sur 100

| Critère | Points |
|---|---|
| Adapté à ton PC et tes IA | 40 |
| Popularité (stars) | 20 |
| Facile à installer | 15 |
| Bien entretenu | 13 |
| Progression (stars par jour) | 12 |

Dans les menus NVIDIA et AMD, le premier critère devient « adapté aux cartes de cette marque ». Les recherches sont dans `GPU_QUERIES`.

Elle se base sur la description, les étiquettes et les chiffres du dépôt, pas sur un essai du projet. Les poids sont dans `WEIGHTS` (`core.py`), les recherches dans `QUERIES`.

## Ce qui est installé tout seul

Seulement les skills : leurs fichiers sont copiés dans `.claude\skills` (Claude) ou `.agents\skills` (Qwen, via OpenCode). Rien n'est exécuté et un skill existant n'est jamais écrasé. Pour le reste, l'app affiche un tuto avec les commandes à copier.

## Mises à jour

À l'ouverture, l'exe cherche une version plus récente dans les Releases du dépôt, vérifie son empreinte SHA-256 et l'installe à la fermeture. Ça se désactive dans Réglages.

Pour publier une version : change `VERSION` dans `core.py`, lance `construire.bat`, puis crée une Release `vX.Y.Z` avec `Trouvaille.exe` et `Trouvaille-Setup.exe` en pièces jointes. Garde ces noms : la mise à jour automatique cherche `Trouvaille.exe`.

Les données sont dans `.trouvaille`, dans ton dossier utilisateur.
