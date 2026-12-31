# Centros por confirmar

Un centro de acopio sale como «activo» solo mientras su última confirmación está vigente. Cuando vence, dice «Por confirmar». No se esconde: puede ser el único de su provincia.

## Qué se sabe de cada grupo

| Grupo | Centros | Última confirmación | Qué se comprobó |
|---|---|---|---|
| Ministerio de Trabajo y Desarrollo Humano | 53 | 27 dic 2026, 17:50 | Su [página](https://www.desarrollohumano.gob.ec/puntos-de-donacion-fenomeno-de-el-nino/) enlaza el mismo PDF y las 53 direcciones coinciden |
| Casas legislativas de la Asamblea | 21 | 19 dic 2026, 20:30 | Su [anuncio](https://x.com/AsambleaEcuador/status/2134461303062200779). No hay nada más nuevo: están por confirmar |

Que una institución mantenga su lista **no** quiere decir que alguien llamó o fue al lugar. La app lo dice así: «Falta confirmar en el lugar».

## Cuándo vence

- A las 48 horas (`ttl_hours`), también en los centros que aprobó el equipo.
- «Lleno» y «Cerrado por ahora» se conservan aunque venzan. Solo «activo» pasa a «por confirmar».

## Quién confirma

1. **El centro o el equipo, desde el panel.** Cualquier cambio cuenta. Tocar «Activo» también, aunque ya estuviera activo. Desde ahí vale esa fecha y no la lista de la institución: si a las 48 horas nadie lo toca, queda por confirmar.
2. **La revisión diaria del Ministerio** (`server/officialListCheck.ts`). Una vez al día, si alguien abre la app, el servidor lee la página y el PDF.

| Qué encuentra | Qué pasa |
|---|---|
| La página enlaza el mismo PDF y su contenido no cambió | Se renueva la fecha del grupo |
| El PDF cambió, falta, o hay otro PDF que no conocemos | No se renueva. Vence solo |
| No responde, tarda más de 20 segundos o pesa más de 2 MB | No se renueva. Reintenta en una hora |

Solo funciona en producción. Se apaga con `OFFICIAL_LIST_CHECK=off`.

**Si el Ministerio publica otra lista:** revisar las direcciones, actualizar `src/data/officialMtdhCenters.ts` con su fecha y poner la huella nueva en `MTDH_PDF_SHA256`.

## Qué cambia para quien usa la API

| Salida | Cambio |
|---|---|
| `/api/public/centers` | `operational_status` puede ser `por_confirmar`. El filtro `?operational_status=activo` trae solo lo vigente; sin filtro salen todos |
| `centers.geojson` | `verification_status` pasa de `verified` a `needs_confirmation` al vencer |
| `centers.lnd` | `certainty` pasa de `Verified` a `Quarantined` al vencer. La huella incluye los campos nuevos |
| `centers.csv` | Tres columnas nuevas, al final |
| Paquete sin conexión, RSS y `alerts.json` | Dicen cuando un centro está por confirmar |

Campos nuevos:

- `confirmation_status`: `vigente` o `por_confirmar`.
- `confirmation_basis`: `lista_institucional`, `anuncio_institucional` o `centro_o_equipo`.
- `confirmation_expires_at`: hasta cuándo vale.
- `confirmation_note`: qué se comprobó, en una frase.

`por_confirmar` se calcula al publicar (`src/lib/centerConfirmation.ts`). No se guarda ni se puede poner a mano.
