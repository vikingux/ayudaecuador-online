# Vías del 27 de diciembre

Sigue a `VIAS_DEL_24_DIC.md`. Compilado por Polimétrica con el reporte del ECU 911 que publicó Metro Ecuador el 27 de diciembre a las 12:05.

| Registro | Qué cambia | Estado |
|---|---|---|
| `v-05` | San Vicente – Canoa: un carril en el puente Alcatraz y en el hotel Cielo del Pacífico | `paso_parcial` |
| `v-15` | Cuenca – Molleturo – Naranjal: paso en parte entre los km 71 y 103 | `paso_parcial` |
| `v-60` | Esmeraldas – Camarones – Colope: paso en parte | `paso_parcial` |
| `v-82` | E25 Puente Puyango – Y de Balsones: paso en parte en Chirimoyo | `paso_parcial` |
| `v-51` | Colope ya tiene paso en parte. Pines sigue cerrada | `cerrada_total` |
| `v-43` | Sigue cerrada de la «Y» del Salto a Chamanga. De Chamanga a Pedernales hay paso parcial | `cerrada_total` |
| `v-88` | Nuevo: siete tramos con paso parcial en Loja | `paso_parcial` |

- **Lo anterior no se borra.** El cierre de cada vía queda en `earlier`, con su medio y su hora.
- **Pines (`v-51`).** El reporte del 27 no lo nombra. Se mantiene el cierre del 25 y el texto dice esa fecha. Es lo primero que hay que confirmar.
- **Lo que no entra.** El tramo Y de Patuca – Tiwintza, porque la misma nota pide confirmarlo.
- **Sin punto nuevo.** Ninguna vía suma coordenadas. `v-88` pinta los diez cantones que nombra.

Lo comprueba `tests/vias-del-27.test.ts`.
