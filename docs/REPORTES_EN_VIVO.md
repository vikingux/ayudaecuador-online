# Reportes en vivo

Una vía se cierra o un río se desborda en minutos. Un PR y un despliegue tardan horas. Los reportes en vivo acortan ese camino: la app lee un archivo público y muestra el peligro en unos 10 minutos como máximo.

## Cómo funciona

1. Polimétrica lee la nota de un medio o de una institución y la escribe en `reportes.json`, en la rama `datos/en-vivo`. Esa rama solo tiene datos: no se une a `main`.
2. El servidor lee el archivo como mucho cada 3 minutos, y solo si alguien abre la app. Si falla, espera otros 3. GitHub puede tardar hasta 5 minutos en entregar la versión nueva.
3. El registro sale en su lista (vías, alertas, pedidos, albergues o centros), con su fuente y la frase «El equipo todavía no lo revisa».

Si el archivo no responde, la app sigue con lo que ya tenía. No usa claves ni servicios pagados.

## Qué se publica solo y qué no

| Reporte | Qué pasa |
|---|---|
| Vía cerrada o con paso parcial; alerta vigente, escalada o en monitoreo | Sale en público enseguida |
| Pedido abierto, albergue o acopio que atiende | Sale en público enseguida |
| Albergue o acopio que publicamos en vivo y ahora está lleno o cerrado | Deja de salir enseguida |
| Vía habilitada, alerta levantada o pedido cubierto | Espera al equipo, en «Por confirmar» |
| Un reporte nuevo que baja la gravedad de otro en vivo | Espera al equipo. Lo anterior sigue como estaba |
| Un reporte nuevo que empeora algo que el equipo ya tocó o descartó | Espera al equipo, con la nota «Dice que empeoró» y el código del registro |

Decir que una vía se abrió cuando sigue cerrada es el error más peligroso: por eso siempre lo confirma una persona.

## Qué puede hacer el equipo

- **Aprobar:** se quita la frase «El equipo todavía no lo revisa».
- **Descartar:** deja de salir y no vuelve, aunque siga en el archivo.
- Lo que el equipo ya tocó no lo cambia ningún reporte en vivo.

## Cómo apagarlos

- **En pausa, sin entrar al servidor:** en GitHub, abre `reportes.json` en la rama `datos/en-vivo`, pon `"pausa": true` y guarda. En unos 10 minutos como máximo, con la app en uso, deja de salir todo lo que nadie revisó y pasa a «Por confirmar». Lo aprobado sigue. Con `"pausa": false` vuelve a salir.
- **Del todo:** `LIVE_REPORTS_URL=` (vacía) y reiniciar. Deja de leer el archivo, pero no quita lo que ya entró: para eso sirve la pausa.

Como todas las vías y alertas, a las 6 horas sin confirmar salen como «Puede haber cambiado».

## El archivo

```json
{ "pausa": false, "reportes": [{
  "id": "via-de-ejemplo", "category": "via", "operational_status": "cerrada_total",
  "title": "Vía cerrada: Pueblo Uno – Pueblo Dos", "summary": "No hay paso por un deslizamiento.",
  "province": "Esmeraldas", "city": "Esmeraldas", "address_or_ref": null,
  "source_name": "El Universo", "source_uri": "https://www.eluniverso.com/…", "published_at": "2026-12-25T14:09:07-05:00"
}] }
```

Para actualizar un reporte se conserva el `id` y se cambia `published_at`. Quitarlo del archivo no lo borra de la app: para eso está «Descartar».

Todos los tipos usan el mismo formato. Solo cambian los estados:

| `category` | `operational_status`, de menos a más grave |
|---|---|
| `via` | `habilitada`, `paso_parcial`, `cerrada_total` |
| `alerta` | `levantada`, `en_monitoreo`, `vigente`, `escalada` |
| `necesidad` | `cubierta`, `parcial`, `abierta` |
| `albergue`, `acopio` | `activo`, `casi_lleno`, `saturado`, `cerrado_temporal` |

Hay dos campos que se pueden omitir: `items_or_capacity` (lo que se pide, lo que recibe el centro o cuánta gente cabe) y `operating_hours`. En `albergue` y `acopio`, `address_or_ref` es obligatorio. La lluvia prevista y los avisos del INAMHI no van aquí: la app los lee directo de su fuente.

**Lo que todavía va por PR:** cambiar un registro que ya está en el código. Un reporte en vivo solo cambia otro reporte en vivo.

**Desde otro lugar:** `LIVE_REPORTS_URL` puede apuntar a otra dirección pública con el mismo archivo, por ejemplo un bucket. Tiene que poder leerse sin clave.

## Qué se rechaza

`server/liveReports.ts` descarta el reporte completo, sin afectar a los demás, si:

- la fuente no es un enlace `https` de la lista fija de medios o de `gob.ec`. Las publicaciones en redes no entran;
- tiene más de 48 horas o una fecha futura;
- trae un teléfono, un correo, una cuenta, una cédula o un enlace en el texto;
- le falta un dato, el texto es muy largo o el estado no existe. Tampoco acepta puntos del mapa.

**Quién puede publicar:** cualquiera con permiso de escritura en el repositorio puede cambiar esa rama. Conviene protegerla para que solo escriban las cuentas que decida el equipo.

Pruebas: `tests/reportes-en-vivo.test.ts`. Ninguna necesita internet.
