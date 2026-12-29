# TrackerPotz

App de iPhone que muestra a los jugadores de tu partida de Valorant, aliados y enemigos: nombre, agente, rango, K/D, HS% y victorias. También muestra tu carrera: rango, promedios, insights y últimas partidas. La versión de iPhone no necesita nada en el PC.

> **Riesgo:** usa la API interna de Riot, que no tiene soporte oficial, con tu sesión real. Riot puede sancionar la cuenta. Prueba con una secundaria.

## Instalar sin PC

1. Crea una cuenta en [expo.dev](https://expo.dev) e instala **Expo Go** desde el App Store. Inicia sesión en Expo Go con esa cuenta.
2. En expo.dev, crea un access token en los ajustes de la cuenta.
3. En GitHub: *Settings → Secrets and variables → Actions → New repository secret*. Nombre: `EXPO_TOKEN`.
4. En *Actions → Publicar en Expo Go*, abre la última ejecución y pulsa *Re-run all jobs*.
5. Abre TrackerPotz desde la lista de proyectos de Expo Go.

## Cómo funciona

- **Login:** página de Riot en un WebView. La app captura el token de la URL final y no lee la contraseña. En el WebView, el login con Google puede estar bloqueado; usa usuario y contraseña de Riot.
- **Al abrir:** si marcaste *Stay signed in* en Riot, la app renueva la sesión sola y entra directo a la partida en curso.
- **Partida:** consulta los endpoints `pregame` y `core-game` cada 5 a 30 s, solo con la app abierta.
- **Stats:** últimas 5 competitivas de cada jugador visible.

Reglas del proyecto:

- Los tokens viven en memoria y solo se envían a Riot. La cookie de sesión la guarda el WebView; *Sign out* la invalida.
- Los rivales aparecen solo con la partida ya empezada, no en la selección de agente.
- Quien oculta su nombre aparece como "Hidden", con stats. Su nombre no se consulta.
- Solo lectura: ninguna llamada modifica la cuenta o la partida.

## Pestañas

- **Live game:** los dos equipos de la partida en curso.
- **Career:** rango, máximo histórico, K/D, victorias, HS%, racha, agentes y mapas más jugados, y ACS de tus últimas 20 partidas, filtradas por modo. Toca una partida para ver su marcador, sin nombres de jugadores. Deathmatch no cuenta en los promedios.

## Versión de PC (portable)

Un solo `TrackerPotz.exe`, sin instalador. Descárgalo de *Actions → App de PC*, en los artefactos de la última ejecución.

- Usa la cuenta abierta en el Riot Client y cambia sola cuando cambias de cuenta. No pide login ni guarda tokens.
- Valorant debe estar abierto. No lee la memoria del juego ni pone overlay.
- Minimizada no hace consultas.
- Necesita WebView2, incluido en Windows 11 y en Windows 10 actualizado, que guarda su caché en `%LOCALAPPDATA%\dev.twopotz.trackerpotz`.

El código nativo está en `desktop/src-tauri`; la interfaz es la misma que la del iPhone, con `App.web.tsx` como entrada.

## Desarrollo

```sh
npm ci
npm test
npm run typecheck
npm start
npm run desktop:build   # .exe portable, en Windows
```
