# Vías cerradas y pedidos del corte del 23 de diciembre

Estos son los registros de `server/elNino2026Seed.ts` con fuente «Polimétrica» que no son albergues ni acopios: las vías `v-29` y `v-30`, y los pedidos y avisos `n-12` a `n-21`. `v-22` suma un reporte anterior en `earlier`.

## Qué entra

- **Corte de 72 horas.** Entra lo que se publicó desde el 21 de diciembre a las 00:00. La fecha está escrita en `tests/vias-y-pedidos.test.ts` y no depende del reloj. Lo anterior solo puede ir al historial (`earlier`) de un registro que ya existía.
- **Rescates y evacuaciones** solo entran si son de las últimas 24 horas. Ninguno cumplía al corte.
- **Vías.** `cerrada_total` cuando la fuente dice que no hay paso. Un daño sin cierre, como el socavón de Nuevo Tarqui (`n-12`), va como aviso y no como vía cerrada.
- **Pedidos.** Si piden cosas que se pueden donar, salen en «Lo que se necesita», como en `n-17`. Si no, salen como alerta.

## Dónde está cada uno

- `city` es el nombre oficial del cantón, el mismo de `public/geo`, y `dpa_canton` y `dpa_parroquia` son sus códigos del DPA.
- Solo llevan punto las dos vías, en su comunidad (`recinto`), ubicada en OpenStreetMap (© colaboradores de OpenStreetMap, licencia ODbL). La prueba comprueba que cada punto cae en su parroquia.
- Lo que sale como alerta no lleva punto: en el mapa, las alertas se ven por su zona.
- Lo que solo nombra la ciudad (`ciudad`) no guarda punto: sale en la lista, no en el mapa.

## Sin datos personales

No hay teléfonos, correos, cuentas, nombres de personas ni datos de salud de alguien en particular.

## Cuándo vence

Los datos son un corte. La app muestra cada registro con su antigüedad y, pasado su plazo, con «Puede haber cambiado». El equipo lo actualiza o lo cierra desde la curación.
