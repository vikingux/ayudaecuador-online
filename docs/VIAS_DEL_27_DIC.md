# Vías del 27 de diciembre

Sigue a `VIAS_DEL_24_DIC.md`. Compilado por Polimétrica con el reporte del ECU 911 que publicó Metro Ecuador el 27 de diciembre a las 12:05.

| Registro | Qué cambia | Estado |
|---|---|---|
| `v-05` | San Vicente – Canoa: un carril en el puente Alcatraz y en el hotel Cielo del Pacífico | `paso_parcial` |
| `v-15` | Cuenca – Molleturo – Naranjal: paso en parte entre los km 71 y 103 | `paso_parcial` |
| `v-82` | E25 Puente Puyango – Y de Balsones: paso en parte en Chirimoyo | `paso_parcial` |
| `v-43` | Sigue cerrada de la «Y» del Salto a Chamanga. De Chamanga a Pedernales hay paso parcial | `cerrada_total` |
| `v-88` | Nuevo: siete tramos con paso parcial en Loja | `paso_parcial` |

- **Lo anterior no se borra.** El cierre de cada vía queda en `earlier`, con su medio y su hora.
- **Esmeraldas – Camarones – Colope (`v-60`, `v-51`) sigue como cerrada.** El reporte de las 12:05 le daba paso parcial. A las 20:45 El Universo publicó que el alcalde de Rioverde pide evitar viajes por playa y mar mientras la E15 Esmeraldas – Rioverde no se habilite del todo. Se cambia cuando el ECU 911 o el Ministerio confirmen el paso.
- **Lo que no entra.** El tramo Y de Patuca – Tiwintza, porque la misma nota pide confirmarlo.
- **Sin punto nuevo.** Ninguna vía suma coordenadas. `v-88` pinta los diez cantones que nombra.

Lo comprueba `tests/vias-del-27.test.ts`.
