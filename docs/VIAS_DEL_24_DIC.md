# Vías y avisos del corte del 24 de diciembre

Estos son los cuatro registros de `server/elNino2026Seed.ts` que entran en este corte. Los recopiló Polimétrica y cada uno muestra como fuente a quien lo publicó: las vías `v-31`, `v-32` y `v-33` y la alerta `v-34`. Ningún registro anterior cambia.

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

## Reportes de la mañana del 24 de diciembre

Tres vías toman el estado que publicaron los medios la mañana del 24. Las recopiló Polimétrica y cada una muestra como fuente a quien la publicó. Las comprueba `tests/vias-manana-del-24.test.ts`.

| Registro | Antes | Ahora |
|---|---|---|
| `v-03` | Alóag – Santo Domingo cerrada en los km 82 y 83 | `paso_parcial`: livianos y buses de 06:00 a 18:00, por turnos en el km 83 |
| `v-18` | Rumisitana – Las Antenas, por confirmar | `cerrada_total`, por un deslizamiento |
| `v-35` | No estaba | `cerrada_total`: Balsapamba – Chimbo, por El Torneado |

- **`v-03`.** El paso de la carga pesada, desde el 25 de diciembre de 06:00 a 12:00, es un anuncio: por eso la ficha dice «tiene anunciado». Lo que decía antes queda en `earlier`.
- **`v-35`.** No lleva punto ni códigos del DPA: la fuente nombra un tramo entre dos cantones.

### Al día con el reporte del 25 de diciembre

| Registro | Qué cambia |
|---|---|
| `v-03` | Pasan todos los vehículos, ya no solo livianos y buses. Hay lodo, un solo carril y esperas de hasta una hora |
| `v-18` | Sigue cerrada, con la fuente del 25 |

- **El horario de `v-03` no coincide.** El reporte del 25 dice de 06:00 a 12:00 para toda clase de vehículos. Antes se anunció hasta las 18:00 para livianos y buses. La ficha usa el horario más corto y pide confirmar si se viaja después.
- Lo del 24 queda en `earlier`, con su fuente.

## Inundaciones y vías cerradas, corte de la tarde del 24 de diciembre

Tres alertas nuevas y tres vías que siguen cerradas. Las recopiló Polimétrica y cada una muestra como fuente a quien la publicó. Las comprueba `tests/inundaciones-del-24.test.ts`.

| Registro | Qué dice | De quién es el dato |
|---|---|---|
| `v-36` | Guayas: 13 desbordamientos en siete cantones | Secretaría de Gestión de Riesgos, corte de las 11:00 |
| `v-37` | Los Ríos: río Chilintomo (Babahoyo) y estero Hondo (Puebloviejo) | Secretaría de Gestión de Riesgos, corte de las 11:00 |
| `v-38` | Mareas altas con lluvia hasta el 26 de diciembre, con las horas del 25 | Inocar |
| `v-05`, `v-15`, `v-17` | Siguen cerradas: San Vicente – Briceño, Cuenca – Molleturo – Naranjal e ingreso a Caracol – La Unión | ECU 911, reporte de las 07:04 |

- **La zona.** `city` nombra los cantones del reporte, y el mapa los pinta enteros. Ninguna alerta lleva punto: la fuente nombra ríos y recintos, no un lugar exacto.
- **`v-05`.** La fuente del 24 habla del puente Alcatraz. Lo del 23 (Rancho Rojo y puente Charco) se conserva con su fecha.
- **Cuándo vence.** `v-38` termina el 26 de diciembre, pero, como toda alerta, a las 6 horas sale como «Puede haber cambiado». Conviene confirmarla el 25 y cerrarla después del 26. Los desbordamientos cambian con cada reporte: conviene revisarlos primero.

## Vías del feriado de Navidad

Once vías que faltaban y cuatro al día con los reportes de la mañana del 24. Las recopiló Polimétrica y cada una muestra como fuente al medio que la publicó. Las comprueba `tests/vias-del-feriado.test.ts`.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-40` | San Pablo (Santa Elena): desvío a las cabañas y avenida Francisco de Asís | `cerrada_total` |
| `v-41` | Bambil Collao – Las Palmitas (Colonche), por un socavón | `cerrada_total` |
| `v-42` a `v-49` | Tramos de Tungurahua, Esmeraldas, Los Ríos, Cotopaxi, El Oro, Bolívar, Azuay y Sucumbíos | `paso_parcial` |
| `v-50` | Ruta del Spondylus: Libertador Bolívar, San Pablo (Capaes) y Playa Rosada | `paso_parcial` |
| `v-04`, `v-10`, `v-12`, `v-16` | Mismo estado, con la fuente del 24. Lo anterior queda en `earlier` | sin cambio |

- **De quién es el dato.** `v-10`, `v-42` a `v-49`: Ministerio de Infraestructura, reporte de las 07:32. `v-04`, `v-12`, `v-16`, `v-40` y `v-50`: nota del 24 a las 11:13. `v-41` es del 22 de diciembre: conviene confirmarla primero.
- **`v-40` no lleva número de ruta.** Lo cerrado es un acceso en la comuna, no toda la E15.
- **Sin punto.** Las fuentes nombran tramos, no un lugar exacto.

## Quién aparece como fuente

`source_name` lleva a quien publicó la nota o el post, también en `earlier`. Si el post es de la cuenta de una persona, dice «Publicación en X». Polimétrica recopila y revisa, y su crédito va en los documentos y en los mapas.

Los registros guardados con la fuente «Polimétrica» toman el nombre nuevo al arrancar (`server/sourceLabels.ts`). Solo cambia ese nombre: lo que editó el equipo queda igual. Lo comprueba `tests/fuente-de-cada-dato.test.ts`.
