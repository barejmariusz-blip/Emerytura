# eMERYTURA

Tracker inwestycji (plan rodzinny, IKE/IKZE, PPK, OKI) jako program na Windows.

## Jak pobrać
**Releases → latest**:
- `eMERYTURA-instalator.exe` – instalacja ze skrótem w menu Start (polecane),
- `eMERYTURA-portable.exe` – jeden plik, bez instalacji.

Każda zmiana w gałęzi `main` buduje nową wersję automatycznie (zakładka **Actions**).

## Dane
Zapisują się w profilu Windows (`%APPDATA%\eMERYTURA`), nie obok pliku EXE, więc aktualizacja ich nie kasuje. Kopię i tak rób przyciskiem eksportu w programie. Pełną kopię, razem z OKI, pobierzesz w OKI → Ustawienia.

## Kod
- `app/index.html` – główna aplikacja.
- `app/oki-core.js` – obliczenia OKI (testy: `npm test`), `app/oki.js` – ekran OKI.
- `main.js` – okno programu (Electron).

© PanRodla. Wszelkie prawa zastrzeżone.
