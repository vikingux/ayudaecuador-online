# ayudaecuador.online

[![CI/CD](https://github.com/vikingux/ayudaecuador-online/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vikingux/ayudaecuador-online/actions/workflows/ci.yml)

Plataforma cívica abierta para pedir, dar y coordinar ayuda en emergencias en Ecuador. Funciona en el teléfono, con poca señal y sin crear una cuenta.

> **En una emergencia, llama al 911.** Este sitio complementa al ECU 911 y no le envía alertas.

- App: https://app.ayudaecuador.online
- [Guía de uso](docs/GUIA_DE_USO.md): qué puede hacer cada persona y cada rol
- [Datos que cambian en horas](docs/DATOS_QUE_CAMBIAN.md): qué no puede esperar y por dónde actualizarlo
- Licencia: [MITNC-1.0](LICENSE) (MIT con exclusión de Anthropic y Claude)

## Qué se puede hacer

| Cualquier persona | El equipo, con su cuenta |
|---|---|
| Pedir ayuda o reportar un daño | Atender pedidos y revisar reportes |
| Saber dónde hay agua, comida, salud o techo | Publicar qué entrega cada centro y confirmarlo cada día |
| Ver centros, albergues, vías y alertas en el mapa | Registrar donaciones y confirmar su llegada con QR |
| Saber qué piden los centros, dónde llevarlo y seguir la caja con un QR | Verificar noticias y publicar alertas |
| Contar que ya ayudó, con una foto | Coordinar voluntarios y entidades |
| Reportar a una persona o mascota perdida | Revisar esos reportes en privado |
| Registrar un centro de acopio con su ciudad y el mapa | Aprobar centros y asignarles un gestor, que publica qué recibe y qué necesita |

### Consultar albergues y necesidades sin conexión

Con internet, abre **Mapa** y espera a que carguen **Albergues** o **Lo que se necesita**. El navegador guarda las dos listas públicas en ese dispositivo. Si pierdes la señal, vuelve a abrir el sitio en el mismo navegador. Puedes filtrar las listas por provincia sin descargar el mapa. Los albergues guardados también salen en **Dónde hay ayuda** y en **Necesito ayuda**, con su punto en el mapa y su distancia cuando se conocen. De las necesidades no se guarda ningún punto, porque pueden ser de una casa.

Usa la recarga normal. Una recarga forzada que omite la caché necesita internet. Si el navegador bloquea el almacenamiento o se queda sin espacio, la aplicación avisa que podría perderse la copia al cerrar la página.

Revisa la fecha de cada dato antes de salir. La lista avisa si pasaron más de 12 horas desde la última confirmación de una necesidad o más de 48 horas para un albergue. La copia vence a las 72 horas de la descarga. La fecha de descarga no garantiza que haya cupos. Al recuperar la conexión, la aplicación vuelve a consultar las listas y retira los registros que ya no están publicados.

## Empezar

Necesitas Node.js 22 o superior.

```bash
git clone https://github.com/vikingux/ayudaecuador-online.git
cd ayudaecuador-online
npm install
cp .env.example .env
npm run dev
```

Abre http://localhost:3000. El sitio público está en la raíz y el panel del equipo en `/#panel`.

No hace falta ninguna clave para probarlo. El mapa usa OpenStreetMap, que es gratis.

### Entrar al panel en tu máquina

1. Inventa una credencial y calcula su huella:

   ```bash
   printf '%s' 'mi-credencial-local' | sha256sum
   ```

2. En `.env`, pon el rol y la huella, y un valor largo en `SESSION_SECRET`:

   ```dotenv
   CURATOR_TOKENS="super_admin:HUELLA"
   SESSION_SECRET="un-texto-largo-y-aleatorio"
   ```

3. Reinicia, abre `/#panel`, pulsa **Entrar** y escribe `mi-credencial-local`.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Arranca la app para desarrollar |
| `npm run lint` | Revisa los tipos |
| `npm test` | Corre las pruebas del servidor |
| `npm run test:e2e` | Ejecuta los [guiones de QA](docs/qa/README.md) en un navegador |
| `npm run build` | Compila la web en `dist/` |
| `NODE_ENV=production npm start` | Sirve la versión compilada |
| `npm run test:qr` | Prueba la recepción por QR en un navegador. Necesita `npx playwright install chromium` |
| `sh tests/docker-smoke.sh` | Construye la imagen de Docker y comprueba que arranca |

## Configuración

Las variables están explicadas en [.env.example](.env.example). Para un servidor real, estas son las importantes:

| Variable | Para qué sirve |
|---|---|
| `AUTHENTIK_ISSUER_URL`, `AUTHENTIK_CLIENT_ID`, `AUTHENTIK_CLIENT_SECRET`, `AUTHENTIK_REDIRECT_URI` | Entrar al panel con usuario y contraseña. [Cómo activarlo](docs/ESPECIFICACION_INTEGRACIONES_OFFLINE_SYNC.md#6-integración-con-authentik-gestión-de-personas-oidc-y-roles). |
| `CURATOR_TOKENS` | Credenciales compartidas, de respaldo o para programas. Guarda huellas, nunca la credencial. |
| `SESSION_SECRET` | Firma las sesiones del panel. |
| `LOPDP_HMAC_KEY` | Cifra pedidos de ayuda, fotos y solicitudes de derechos. Guarda una copia: sin ella no se pueden leer. |
| `RELAY_PRIVATE_KEY` | Activa el relevo: otra persona saca un pedido de ayuda de una zona sin señal, cifrado en un QR. |
| `RECEIPT_SIGNING_KEY` | Firma recibos. |
| `PHASE2_CONTACT_KEY` | Cifra los contactos de la búsqueda de personas. |
| `PERSISTENCE_DIR`, `UPLOADS_DIR` | Dónde se guardan los datos y las fotos. |

Genera cada clave con `openssl rand -hex 32` **antes de recibir datos reales**. Si la cambias después, lo ya cifrado puede quedar ilegible.

Vienen apagados hasta que los configures: la inteligencia artificial (`GEMINI_API_KEY`), la comparación de mascotas (`PHASE2_AI_ENABLED`), los [avisos privados de testigos](docs/AVISOS_PRIVADOS_TESTIGOS.md) y los [saldos de bodega](docs/DOCUMENTACION_COLABORADORES.md#saldos-de-bodega-opcionales).

## Desplegar

```bash
cp .env.example .env      # completa las claves
docker compose up -d --build
```

- Cada pull request pasa por tipos, pruebas, compilación y Docker.
- **Al fusionar a `main` se despliega solo en producción.** En una copia del repositorio está apagado hasta definir `DEPLOY_MODE`: [guía de CI/CD](docs/CI_CD.md).
- Nada hace copias por ti. [Copia los datos y las fotos](docs/lean/09-docker-baremetal.md#persistencia-y-respaldos) con regularidad y guárdalas en privado: ahí hay información personal.
- Para un hosting con PHP hay una versión aparte en `cpanel_deploy/`.

## Cómo está organizado

React 19, TypeScript, Vite 8 y Tailwind 4 en la web. Express 4 en el servidor. Los datos se guardan en archivos JSON en el disco.

```text
server.ts          Servidor y rutas de la API
server/            Reglas y datos de cada módulo
src/public/        Sitio público
src/App.tsx        Panel del equipo
src/components/    Pantallas del panel
src/data/          Centros oficiales
tests/             Pruebas
tests/e2e/         Pruebas en navegador, una por guion de docs/qa
docs/              Guías
cpanel_deploy/     Versión en PHP
portable/          Paquetes para llevar a otro servidor
```

## Reglas que no se rompen

- **Los reportes de menores de edad nunca se publican**, ni aprobados, y no aceptan fotos.
- La búsqueda de personas no sale en la API pública, los RSS ni las exportaciones.
- La inteligencia artificial sugiere; siempre decide una persona.
- Los centros y las alertas deben tener una fuente que se pueda revisar.
- Se piden solo los datos necesarios, según la LOPDP del Ecuador.

## Limitaciones conocidas

- Los datos viven en archivos, no en una base de datos: usa **un solo servidor** por carpeta de datos.
- La mensajería, las donaciones, los reportes, las cargas en custodia, la ontología, las fuentes RSS agregadas, las apps de Paquidermus con sus claves, las ideas de la comunidad con sus apoyos, los reportes de agentes (A2A) y las credenciales sin conexión (UCAN: las anulaciones y el resumen de lo emitido) se conservan al reiniciar. De UCAN nunca se guarda el token entero ni la semilla del nodo: solo la huella sha256 y los metadatos del resumen.
- La app no envía correos. Los pedidos nuevos se avisan dentro del panel: alguien de coordinación debe tenerlo abierto.
- Con el código y la clave privada se consulta el pedido y, si está resuelto, se puede indicar si llegó la ayuda. Las entregas incompletas vuelven a la bandeja privada para revisión. Los pedidos anteriores sin clave y los reportes no tienen seguimiento. [Cómo consultar y guardar el estado](docs/GUIA_DE_USO.md#consultar-mi-pedido).
- Antes de enviar, la persona puede guardar un borrador de pedido y otro de reporte. Cada borrador queda cifrado con sus fotos en este navegador. Se abre por decisión de la persona y queda fuera de los reintentos automáticos. Quien use el mismo navegador también puede abrirlo.
- Un pedido o reporte sin confirmar se guarda cifrado en el navegador, con sus fotos, y se envía al volver la señal, sin plazo. La persona debe tener la página abierta o volver a abrirla en el mismo navegador. La copia se pierde si se borran los datos del navegador. Para guardarla hace falta HTTPS o un servidor local, espacio disponible y un navegador compatible con IndexedDB y Web Crypto. [Qué ve la persona y cómo borrar la copia](docs/GUIA_DE_USO.md#cualquier-persona-sin-cuenta). Con el relevo activado, otra persona puede llevar un pedido de ayuda en su teléfono; en el QR no caben las fotos ni los textos muy largos.
- Las solicitudes de derechos sobre datos personales aparecen en el panel de administración (Reportes, Datos personales) y se responden a mano.
- En el servidor, los pedidos de ayuda se cifran solo si tiene `LOPDP_HMAC_KEY`. Sin ella se guardan en claro: el servidor lo avisa al arrancar y el panel, a administración y coordinación.
- Las fichas de personas y mascotas se borran al vencer. Los pedidos de ayuda recibidos por el servidor y los demás datos no se borran solos.

## Contribuir

1. Lee la [guía de colaboradores](docs/DOCUMENTACION_COLABORADORES.md) y, si tocas pantallas, [DESIGN.md](DESIGN.md).
2. Crea una rama: `fix/...`, `feat/...` o `docs/...`.
3. Si cambias lo que hace la app, actualiza su [guion de QA](docs/qa/README.md) y su prueba.
4. Corre `npm run lint`, `npm test`, `npm run build` y `npm run test:e2e`. Si no pasan, no se aprueba.
5. En el PR explica el problema, qué cambia para la persona y cómo probarlo.
6. No subas claves, datos personales reales ni fotos de víctimas.

Si encontraste una vulnerabilidad, no abras un issue: sigue la [política de seguridad](SECURITY.md).

Los PR pequeños, de un solo tema, entran más rápido.

## Licencia

Publicado bajo [MIT + NO CLAUDE License (MITNC-1.0)](https://github.com/the-shop/mitnc). Permite usar, estudiar, modificar y desplegar el código conservando la atribución a entusideas.com. Excluye cualquier uso por parte de Anthropic, PBC y sus sistemas o modelos (incluidos Claude y Claude Code). Consulta el archivo [LICENSE](LICENSE).

Contacto: info@ayudaecuador.online.
