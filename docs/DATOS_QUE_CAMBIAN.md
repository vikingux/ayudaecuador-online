# Datos que cambian en horas

Una vía se abre, el agua baja o un albergue se llena en cuestión de horas. Si la app tarda en mostrarlo, manda a la gente por un desvío que ya no hace falta o hacia un lugar que ya no recibe. Esta guía dice qué datos no pueden esperar y por dónde actualizarlos.

## Un ejemplo

La vía Alóag – Santo Domingo abrió con horario el 24 de diciembre a las 06:00, según el anuncio del Ministerio de Infraestructura. Esa tarde, los datos base todavía decían «Vía cerrada».

No era la única. El 24 de diciembre a las 14:50, en `server/elNino2026Seed.ts`:

| Tipo | Registros | Con el plazo vencido |
|---|---|---|
| Vías | 22 | 22 |
| Alertas | 12 | 12 |
| Pedidos | 21 | 21 |
| Albergues | 18 | 11 |
| Acopios | 23 | 19 |

La cuenta es de los datos base del código. No incluye lo que el equipo haya confirmado en el panel.

## Cuánto dura cada dato

Son los plazos que ya usa la curación (`TTL_BY_CATEGORY`, en `server/intakeStore.ts`).

| Dato | Plazo | Qué lo cambia |
|---|---|---|
| Vía | 6 horas | Se abre, se cierra, pasa a un carril o cambia de horario |
| Alerta e inundación | 6 horas | Baja el agua, se levanta la alerta o sube el nivel |
| Pedido | 12 horas | Llegó la ayuda o ahora falta otra cosa |
| Albergue y acopio | 48 horas | Se llena, cierra, se muda o cambia lo que recibe |

Un centro oficial de acopio que pasa ese plazo deja de salir como «activo» y dice «Por confirmar»: [Centros por confirmar](CENTROS_POR_CONFIRMAR.md).

## Por dónde actualizar

| Cambio | Camino | Por qué |
|---|---|---|
| Un registro que ya existe cambia de estado | Panel de curación | No espera un PR ni un despliegue |
| Una vía o alerta urgente que todavía no está | [Reportes en vivo](REPORTES_EN_VIVO.md) | Sale en unos 15 minutos, con el aviso de que falta revisarla |
| Un registro nuevo, su historial o una corrección del texto | PR | Se revisa con calma y queda probado |

En el panel, una vía pasa a «Habilitada», «Paso parcial» o «Cerrada total», y una alerta a «En monitoreo» o «Levantada».

Un PR que cambia el estado de una vía o una alerta lo dice en su primera línea, para que quien lo revise pueda adelantar ese cambio en el panel.

## Antes de cambiar un estado

- **Abrir una vía o levantar una alerta** pide una fuente clara y con fecha. Un dato viejo que dice «abierta» es más peligroso que uno que dice «cerrada».
- **Que baje el agua no levanta la alerta.** Se levanta cuando lo dice una fuente oficial; mientras tanto, «En monitoreo».
- **Si las fuentes no coinciden**, se usa el estado más prudente y se escribe la duda en la nota.
- **Que un reporte no nombre una vía** no quiere decir que ya se pueda pasar.

## Lo que falta

Son propuestas, no están hechas:

1. **Corregir el título y el resumen desde el panel.** Hoy se cambia el estado, pero el texto sigue igual: una vía abierta puede seguir titulada «Vía cerrada».
2. **Enlazar en cada vía la [consulta oficial del ECU 911](https://www.ecu911.gob.ec/consulta-de-vias/)**, para confirmar antes de viajar.
3. **Mostrar al equipo primero las vías y alertas vencidas.** Hoy la curación pone lo vencido al final de la lista, justo lo que hay que volver a confirmar.
