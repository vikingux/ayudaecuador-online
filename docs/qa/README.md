# Guiones de QA

Cada guion describe un recorrido de la web: quién lo hace, qué pasos sigue y qué tiene que pasar. Cada uno tiene una prueba que lo ejecuta en un navegador de verdad, en celular (360×740) y en computadora (1536×864).

**Si las pruebas no pasan, no se aprueba nada.**

| Archivo | Qué revisa |
|---|---|
| [publico.md](publico.md) | Sitio público |
| [sin-conexion.md](sin-conexion.md) | Uso sin señal |
| [panel.md](panel.md) | Entrar, moverse y abrir cada sección del panel |
| [roles.md](roles.md) | Lo que puede ver y hacer cada rol |
| [operacion.md](operacion.md) | El trabajo del equipo |
| [mapa.md](mapa.md) | Los límites de cantones y parroquias en el mapa de centros |
| [privacidad-y-datos.md](privacidad-y-datos.md) | Que lo privado no se vea y nada se pierda |
| [accesibilidad.md](accesibilidad.md) | Nombres, teclado y tamaño de los botones |

## Correr las pruebas

```bash
npm run test:e2e                         # todas
npm run test:e2e -- -g PUB-02            # un guion
npm run test:e2e -- --project=celular    # un tamaño
npm run test:e2e -- --headed -g PUB-02   # viendo el navegador
npm run qa:guiones                       # solo comprueba que guiones y pruebas coincidan
```

Usan el Chrome de tu computadora. Si no lo tienes: `npx playwright install chromium` y agrega `BROWSER_CHANNEL=chromium` delante del comando.

Cada prueba levanta su propio servidor, en un puerto libre y con una carpeta temporal que borra al terminar. No leen tu `.env`, no tocan tus datos y no salen a internet: los mapas, las noticias y el inicio de sesión están simulados. Todos los datos son inventados.

Si una falla, la captura y la traza quedan en `.e2e/resultados/`. Para ver la traza paso a paso: `npx playwright show-trace <archivo trace.zip>`.

## Si cambias la aplicación

En el mismo pull request:

1. **Actualiza el guion** del recorrido que cambiaste, o agrega uno nuevo con el siguiente número libre.
2. **Actualiza su prueba** en `tests/e2e/`. El título es igual al del guion: `test('PUB-02 · Pedir ayuda', …)`.
3. Si agregaste una página, un enlace directo o una pestaña, ponla en «Cubre» del guion y ábrela en la prueba.
4. Corre `npm run qa:guiones` y `npm run test:e2e`.

`npm test` lee el código de la web y falla si:

- un guion no tiene prueba, o una prueba no tiene guion;
- el título no coincide, o hay un identificador repetido;
- aparece una página, un enlace directo o una pestaña que ningún guion cubre;
- un guion cubre algo que ya no existe;
- alguien salta una prueba (`skip`, `only`, `fixme` o `fail`).

La comprobación no puede saber si cambió lo que hace un botón que ya existía. Eso lo notan las pruebas y quien revisa el pull request.

## Forma de un guion

```markdown
## ABC-01 · Título corto

- **Rol:** quién lo hace
- **Cubre:** `#ruta`, `Lista de pestañas > Pestaña`
- **Pasos:** qué hace.
- **Resultado esperado:** qué tiene que pasar.
```

«Cubre» solo hace falta si el guion abre una página o una pestaña que ningún otro cubre.

## Cómo escribir la prueba

- Usa `test` y `expect` de `tests/e2e/soporte/base.ts`. Al terminar, cada prueba revisa sola que no haya desborde horizontal, errores en la consola ni respuestas rechazadas. Si tu prueba provoca un rechazo a propósito, dilo con `vigilante.permitir(…)`.
- Prepara tus propios datos con `tests/e2e/soporte/datos.ts`. Ninguna prueba depende de otra.
- Busca los elementos por su nombre visible, como los busca una persona.
- Nada de esperas fijas: espera a que algo se vea.
- Si falla por un error de la app, arregla la app. No debilites ni saltes la prueba.

## Pendientes

Páginas o pestañas de la web que todavía no tienen guion. Escribe el motivo.

| Qué | Por qué |
|---|---|
