# Emergencias del 25 de diciembre

Ocho registros nuevos de Esmeraldas, uno nuevo de Progreso y uno al día de Guayaquil. Recopilado por Polimétrica; cada registro lleva como fuente al medio que lo publicó. Los comprueba `tests/emergencias-del-25.test.ts`.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-51` | E15 en Pines y en Colope, cantón Esmeraldas | `cerrada_total` |
| `v-52` | E15 en Flor de Azalea, Atacames | `cerrada_total` |
| `v-53` | E15 en La Victoria, cantón Esmeraldas, por turnos | `paso_parcial` |
| `v-54` | Chumundé – Meribe, Rioverde | `cerrada_total` |
| `v-55` | E15 en Tipo C y El Teca, y puentes dañados en Rioverde | `paso_parcial` |
| `v-56` | Siete sectores inundados en Esmeraldas | `vigente` |
| `v-57` | Río Atacames y estero Same desbordados | `vigente` |
| `v-58` | Ríos Repartidero y Sálima desbordados, Muisne | `vigente` |
| `v-59` | Socavón en el desvío a Sabana Grande, Progreso (Guayaquil) | `en_evaluacion` |
| `v-26` | Guayaquil: unos 20 sectores con agua. Lo anterior queda en `earlier` | `en_monitoreo` |

- **De quién es el dato.** Esmeraldas: reporte de la Secretaría de Gestión de Riesgos, publicado por Teleamazonas a las 11:18. El Universo y Extra publicaron el mismo reporte. Guayaquil: El Universo, a las 09:03. Progreso: El Universo, a las 12:33.
- **Qué confirmar primero.** Los cierres de la E15 (`v-51` y `v-52`): pueden abrirse el mismo día. De `v-59` la nota no dice si hay paso: por eso va «en evaluación».
- **Ruta alterna.** Extra menciona la vía Refinería para `v-53`, pero también dice que se suspendió el paso cerca de la Refinería por el agua. Por eso no se anota.
- **Sin punto.** Las fuentes nombran sectores, no un lugar exacto. El mapa pinta el cantón o la parroquia.

## Esmeraldas, corte de la tarde

Catorce registros nuevos de vías y alertas: nueve de El Universo (14:09, 16:31, 17:13 y 20:26) y cinco de Teleamazonas (15:56 y 20:19). También dos albergues. Los comprueba `tests/esmeraldas-tarde-del-25.test.ts`.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-60` | Camarones – Esmeraldas, por deslizamientos | `cerrada_total` |
| `v-61` | Tres tramos en la ciudad: Julio Estupiñán, la refinería y San Pedro | `cerrada_total` |
| `v-62` | Río desbordado en la parroquia Cube, Quinindé | `vigente` |
| `v-63` | Deslizamientos con 17 personas fallecidas en Esmeraldas y Atacames. Lo anterior queda en `earlier` | `escalada` |
| `v-64` | E15 en Súa – Tonchigüe – Same y en Tacusa – El Porvenir | `cerrada_total` |
| `v-65` | Agua en la planta de agua potable | `en_monitoreo` |
| `v-66` | Viaducto de La Propicia, paso solo en sentido norte-sur | `paso_parcial` |
| `v-67` | Aluvión en Súa, con cinco desaparecidos y la parroquia incomunicada | `escalada` |
| `v-68` | Accesos a Súa desde Atacames y Same, y el bypass | `cerrada_total` |
| `v-69` | Cortes preventivos de luz en Atacames y en la ciudad de Esmeraldas | `vigente` |
| `v-70` | E15 en Rocafuerte y Montalvo, Rioverde | `cerrada_total` |
| `v-71` | Río El Podrido y dos esteros desbordados en La Unión, Quinindé | `vigente` |
| `v-72` | Deslizamiento en el recinto El Tigre, Tachina, con rescate en curso | `escalada` |
| `v-73` | El mar entró a sectores bajos de Las Peñas, Eloy Alfaro | `vigente` |
| `a-43` | Albergue en la Escuela Margarita Cortés, parroquia 5 de Agosto | `activo` |
| `a-44` | Albergue en la Unidad Educativa 10 de Septiembre, parroquia Carlos Concha | `activo` |

- **`v-60` y `v-51` pueden hablar del mismo corredor.** La nota no nombra Pines ni Colope, así que quedan separados. Al reabrir, hay que revisar los dos.
- **Qué confirmar primero.** `v-60` y `v-61`: hay maquinaria trabajando y pueden abrirse el mismo día.
- **`v-63` no da datos de las víctimas.** Solo la cifra que confirmó el COE Nacional la noche del 25. Puede cambiar.
- **`v-65`.** La nota no dice si hay cortes de agua, y el registro lo aclara.
- **Albergues.** El COE Nacional nombró uno, `a-43`. Va sin punto porque OpenStreetMap tiene dos escuelas con ese nombre, a unos 300 metros. El boletín 61 nombró el segundo, `a-44`; va sin punto porque la escuela no está en OpenStreetMap. Falta el de Atacames, sin nombre ni dirección: no se registra hasta saber dónde está.
- **`v-64` y `v-68` hablan de tramos vecinos.** Al reabrir, hay que revisar los dos.

## Manabí, corte de la noche

Los comprueba `tests/emergencias-del-25.test.ts`.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-74` | Portoviejo: el Municipio pide evacuar Miraflores Alto (calle Chimborazo) y La Libertad 2 | `escalada` |
| `v-75` | E15 San Mateo – San Lorenzo, en Piedra Larga (Manta) | `cerrada_total` |

- **`v-74`** sale de El Diario, a las 20:11. Expreso también publicó el llamado. La nota no dice a qué albergue ir.
- **`v-75`** sale de El Telégrafo, con el reporte del Ministerio de Infraestructura. Las rutas alternas son las que publicó Panorama Ecuador.

## Atacames, madrugada del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-76` | Ríos Atacames y Tigre desbordados, con vías de acceso inundadas | `vigente` |

- **De quién es el dato.** ECU 911, publicado por Metro Ecuador el 26 a las 08:52. La nota no nombra las vías, y por eso no hay un registro de vía cerrada.
- **`v-57` sigue aparte.** Nombra los barrios con agua del 25. Al bajar los ríos, hay que revisar los dos.
