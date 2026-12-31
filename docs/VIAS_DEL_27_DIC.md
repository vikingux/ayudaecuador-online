# Vías del 27 y 28 de diciembre

Sigue a `VIAS_DEL_24_DIC.md`. Compilado por Polimétrica con el reporte del ECU 911 que publicó Metro Ecuador el 27 de diciembre a las 12:05, y el del 28 (corte de las 08:26, nota de las 08:40).

| Registro | Qué cambia | Estado |
|---|---|---|
| `v-05` | San Vicente – Canoa: un carril en el puente Alcatraz y en el hotel Cielo del Pacífico | `paso_parcial` |
| `v-15` | Cuenca – Molleturo – Naranjal: paso en parte entre los km 71 y 103 | `paso_parcial` |
| `v-82` | E25 Puente Puyango – Y de Balsones: paso en parte en Chirimoyo | `paso_parcial` |
| `v-43` | Sigue cerrada de la «Y» del Salto a Chamanga. De Chamanga a Pedernales hay paso parcial | `cerrada_total` |
| `v-88` | Nuevo: cinco tramos con paso parcial en Loja | `paso_parcial` |
| `v-03` | Alóag – Santo Domingo: pesados de 06:00 a 12:00; livianos y buses de 12:00 a 18:00 | `paso_parcial` |
| `v-46` | Parte alta de El Oro: Cerro Azul – Paccha está cerrada | `paso_parcial` |
| `v-44` | Babahoyo – Montalvo con paso parcial; Montalvo – Balsapamba, cerrada en Las Peñas | `paso_parcial` |

- **Lo anterior no se borra.** El cierre de cada vía queda en `earlier`, con su medio y su hora.
- **Esmeraldas – Camarones – Colope (`v-60`, `v-51`) sigue como cerrada.** El reporte del 27 le daba paso parcial; el del 28 la da por cerrada en Camarones y Achiluve.
- **Cierres de Loja.** Celica – El Empalme, Macará – Larama, Sozoranga – Cariamanga y Guásimo – Arenal salen en los avisos en vivo. El mismo reporte da paso con restricción en El Empalme – Celica – Alamor; como se contradice, ese tramo no entra en `v-88`.
- **Lo que no entra.** El tramo Y de Patuca – Tiwintza, porque la misma nota pide confirmarlo.
- **Sin punto nuevo.** Ninguna vía suma coordenadas. `v-88` pinta los ocho cantones que nombra.

Lo comprueba `tests/vias-del-27.test.ts`.
