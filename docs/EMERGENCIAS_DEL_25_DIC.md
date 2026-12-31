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
- **Albergues.** El COE Nacional nombró uno, `a-43`. Va sin punto porque OpenStreetMap tiene dos escuelas con ese nombre, a unos 300 metros. El boletín 61 nombró el segundo, `a-44`; va sin punto porque la escuela no está en OpenStreetMap. El de Atacames, `a-75`, se conoció el 26 (abajo).
- **`v-64` y `v-68` hablan de tramos vecinos.** Al reabrir, hay que revisar los dos.

## Súa, 28 de diciembre

| Registro | Qué dice | Estado |
|---|---|---|
| `v-64` | E15 Súa – Same: ya hay paso | `paso_parcial` |
| `v-68` | E15 Atacames – Súa y el bypass | `cerrada_total` |

- **De quién es el dato.** `v-64`, del Ministerio de Infraestructura, en El Comercio (28, 11:58). `v-68`, de la Alcaldía de Muisne (comunicado del 27), en Extra (28, 10:16).
- **Por confirmar.** Same – Tonchigüe, Tacusa – El Porvenir y el bypass de Súa. Ninguna nota dice que estén abiertos.

## Manabí, corte de la noche

Los comprueba `tests/emergencias-del-25.test.ts`.

| Registro | Qué dice | Estado |
|---|---|---|
| `v-74` | Portoviejo: el Municipio pide evacuar Miraflores Alto, La Libertad 2 y, desde el 26, Los Altares | `escalada` |
| `v-75` | E15 San Mateo – San Lorenzo, en Piedra Larga (Manta) | `cerrada_total` |

- **`v-74`** salió de El Diario el 25, a las 20:11, y se actualizó el 26 a las 12:48 con Vistazo (abajo). Expreso también publicó el llamado. La nota manda al albergue municipal del complejo La California. `a-29` está en la Ciudad Deportiva California: parece el mismo lugar, pero falta confirmarlo.
- **`v-75`** sale de El Telégrafo, con el reporte del Ministerio de Infraestructura. Las rutas alternas son las que publicó Panorama Ecuador.

## Atacames, madrugada del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-76` | Ríos Atacames y Tigre desbordados, con vías de acceso inundadas | `vigente` |

- **De quién es el dato.** ECU 911, publicado por Metro Ecuador el 26 a las 08:52. La nota no nombra las vías, y por eso no hay un registro de vía cerrada.
- **`v-57` sigue aparte.** Nombra los barrios con agua del 25. Al bajar los ríos, hay que revisar los dos.

## Muisne, mañana del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-43` | E15 «Y» del Salto – Chamanga – Pedernales, por deslizamientos. El paso parcial del 24 queda en `earlier` | `cerrada_total` |

- **De quién es el dato.** Primicias, el 26 a las 09:17. Es más nuevo que el paso parcial que publicó Vistazo el 24.

## Mediodía del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-74` | Portoviejo suma Los Altares a la evacuación y nombra otros seis sectores en alerta | `escalada` |
| `a-75` | Albergue en la Unidad Educativa Atacames, para 100 personas | `activo` |
| `a-43` | Margarita Cortés: 115 personas la noche del 25, con camas disponibles | `activo` |

- **`v-74`.** Lo publicaron Vistazo (12:48) y Teleamazonas (12:34). Los seis sectores en alerta no tienen orden de salir: el registro los nombra aparte.
- **`a-75`.** El Universo (12:52) lo llama «plantel Atacames». El punto es el de la Unidad Educativa Fiscal Atacames en OpenStreetMap.
- **Camas.** Es lo que había al mediodía del 26. Puede cambiar el mismo día.

## Tarde del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-77` | Vía Guayaquil – Santa Elena, km 31: contraflujo por un socavón cerca de Chanduy | `paso_parcial` |
| `v-78` | Montañita – Olón cerrada en Playa Bruja. Sale de `v-31`, que la tenía con un carril | `cerrada_total` |
| `v-79` | Santa Elena – Ancón cerrada en el sector de Tambo | `cerrada_total` |
| `v-22` | E20: se suma el recinto Timbre, con un solo carril | `paso_parcial` |
| `v-76` | Atacames: los barrios con agua y personas atrapadas, y el oleaje en 2 de Abril | `vigente` |
| `v-80` | Ciudad de Esmeraldas: viviendas en riesgo en Coquito Alto; dañadas en Aire Libre y Lucha de los Pobres | `vigente` |

- **De quién es el dato.** Todo es del ECU 911. Lo de Santa Elena lo publicó Extra (13:57); lo de Esmeraldas, Teleamazonas (13:18). Metro Ecuador publicó lo mismo de Chanduy y Timbre.
- **Sin punto.** Las notas nombran el tramo o el barrio, no un lugar exacto.

## Noche del 26

| Registro | Qué dice | Estado |
|---|---|---|
| `v-26` | Guayaquil y Samborondón: calles con agua el 26 por la mañana y las dos mareas altas del 27 | `en_monitoreo` |
| `v-38` | Guayaquil: 4,72 metros el 27 a las 22:07, 4,74 el 28 a las 22:52 y 4,73 el 29 a las 23:39 | `vigente` |
| `v-77` | Vía Guayaquil – Santa Elena, km 31: son obras en una alcantarilla, no un socavón | `paso_parcial` |

- **De quién es el dato.** Las mareas son de la tabla del Inocar para Guayaquil (río Guayas), cuarto trimestre de 2026, consultada el 26 a las 22:41: esa es la fecha que lleva `v-38`. Las calles, de El Universo (26, 09:54). Lo de Chanduy lo aclaró la concesionaria Cvialco y lo publicó El Universo (15:22).
- **La del 26 no era la mayor.** Varios medios la dieron como la más alta porque solo miraban hasta el 26. La tabla sigue subiendo hasta el 28.
- **Solo Guayaquil.** `v-38` era para toda la Costa y ese aviso terminó el 26; queda en `earlier`.
- **Cuándo se cierra.** `v-38`, después de la marea del 29 a las 23:39. Son predicciones: la lluvia y los ríos pueden subir más el agua.
