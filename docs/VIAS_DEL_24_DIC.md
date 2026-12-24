# Vías y avisos del corte del 24 de diciembre

Estos son los cuatro registros de `server/elNino2026Seed.ts` que entran en este corte, todos con fuente «Polimétrica»: las vías `v-31`, `v-32` y `v-33` y la alerta `v-34`. Ningún registro anterior cambia.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-31` | Ruta del Spondylus en Santa Elena: un solo carril en Playa Bruja, La Entrada – La Rinconada y Ayangue | `paso_parcial` |
| `v-32` | Sin paso por tierra a El Bálsamo, Los Guayacanes y Rancho Rojo, en San Vicente. La ayuda llega en drones | `cerrada_total` |
| `v-33` | Riobamba – Pallatanga – Guayaquil: paso controlado cada 30 minutos hasta el 27 de diciembre | `paso_parcial` |
| `v-34` | Inundaciones en la parroquia El Retiro, Machala. Los bomberos evacuaron familias en botes | `vigente` |

## Qué entra

- **Corte de 72 horas.** Entra lo publicado desde el 21 de diciembre a las 09:00. La fecha está escrita en `tests/vias-del-24.test.ts` y no depende del reloj.
- **Rescates y evacuaciones.** Solo entran si son de las últimas 24 horas. El único es `v-34`, del 23 de diciembre a las 11:24.
- **Sin repetir.** Ninguna fuente de estos registros está ya en otro registro. La prueba lo comprueba.

## Dónde está cada uno

- `city` es el nombre oficial del cantón, o el de la parroquia rural cuando la fuente habla solo de ella, como El Retiro (`v-34`). Así, la zona que se pinta para la alerta es esa parroquia y no todo Machala.
- `dpa_canton` y `dpa_parroquia` son los códigos del DPA, los mismos de `public/geo`. La Ruta del Spondylus cruza Manglaralto y Colonche, por eso `v-31` lleva solo el cantón.
- **Ninguno lleva punto.** Las fuentes nombran un tramo o una comunidad, no un lugar exacto. Salen en la lista y no como marcador en el mapa.

## Sin datos personales

No hay teléfonos, correos, cuentas, nombres de personas ni datos de salud de alguien en particular.

## Cuándo vence

Los datos son un corte. La app muestra cada registro con su antigüedad y, pasado su plazo, con «Puede haber cambiado». El equipo lo actualiza o lo cierra desde la curación. El paso controlado de `v-33` vence el 27 de diciembre, según la fuente.
