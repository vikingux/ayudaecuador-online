# ¿Pasar los datos de JSON a SQLite?

Evaluación del 25 de diciembre de 2026, pedida en el [#110](https://github.com/vikingux/ayudaecuador-online/issues/110). Va de la mano con el [#19](https://github.com/vikingux/ayudaecuador-online/issues/19).

## Respuesta corta

**Todavía no.** Con los tamaños de hoy, SQLite no se notaría y agregaría riesgo en plena emergencia. Conviene cambiar un almacén cuando pase de **5 MB o unos 5.000 registros**, empezando por el que llegue primero.

Para ver cuánto pesa cada uno en el servidor:

```bash
docker exec ayudaecuador-backend ls -lhS /var/lib/ayudaecuador/data
```

## Cómo funciona hoy

- Cada módulo guarda su estado completo en un archivo (`server/persistence.ts`): donaciones, vías, emergencias, voluntarios, gobernanza, mensajes y demás.
- Cada cambio vuelve a escribir **todo** el archivo. Mientras lo hace, el servidor no atiende a nadie más.
- Primero escribe un archivo temporal y luego le cambia el nombre, así que un reinicio a la mitad no lo deja cortado. No fuerza la escritura al disco (`fsync`): un corte de luz puede perder el último cambio.
- Con `LOPDP_HMAC_KEY`, el archivo se cifra entero.
- Los pedidos de ayuda y las fotos van aparte, un archivo por registro (`server/privateFiles.ts`). No tienen este problema y no hace falta moverlos.

## Lo que medimos

Donaciones inventadas de unos 830 bytes, con cifrado, Node 22.24 y disco NVMe. En JSON se usó `savePersisted` tal como está. En SQLite, una fila cifrada por registro, modo WAL y `synchronous=FULL`, que sí fuerza la escritura al disco.

| Registros | Archivo JSON | Guardar un cambio en JSON | Guardar un cambio en SQLite | Leer todo: JSON / SQLite |
|---:|---:|---:|---:|---:|
| 100 | 0,08 MB | 0,3 ms | 0,7 ms | 1 / 1 ms |
| 1.000 | 0,8 MB | 2,6 ms | 0,6 ms | 5 / 8 ms |
| 10.000 | 8,3 MB | 22 ms | 0,3 ms | 35 / 66 ms |
| 50.000 | 41,7 MB | 205 ms | 0,3 ms | 393 / 492 ms |

Son medianas. En un servidor con disco más lento serán más altas, pero la forma es la misma: en JSON el costo crece con el tamaño del archivo; en SQLite no.

El límite de 5 MB sale de aquí: a ese tamaño, cada cambio detiene el servidor unos 10 a 15 ms en este equipo (calculado entre las dos filas de la tabla), y más en un disco lento.

## Qué se gana y qué cuesta

**A favor**

- Guardar cuesta lo mismo con 100 registros que con 50.000.
- Un cambio que toca varios módulos se guarda completo o no se guarda.
- Un corte de luz no pierde lo ya confirmado.

**En contra**

- `node:sqlite` viene con Node 22, sin instalar nada, pero avisa al arrancar que es experimental y puede cambiar. La alternativa, `better-sqlite3`, es un módulo nativo: hay que compilarlo o descargarlo para Alpine, y hoy se instala con `--ignore-scripts`.
- No cifra el archivo. Habría que cifrar cada fila, como en la prueba, y lo que quede en columnas para buscar estaría en claro.
- Los respaldos cambian: copiar el archivo con la app encendida puede dar una copia dañada. Hay que usar `VACUUM INTO` o copiar con la app detenida.
- La versión anterior de la app no sabría leer los datos nuevos, así que volver atrás exige un plan.
- No permite por sí solo correr dos copias del servidor: cada módulo guarda sus datos en memoria y no vería los cambios de la otra.

## Cuándo volver a mirarlo

Basta una de estas:

1. Un archivo de `PERSISTENCE_DIR` pasa de 5 MB.
2. Hace falta guardar cambios de varios módulos juntos, sin que quede uno a medias.
3. Se pierde un dato por un corte de luz.
4. Se quiere correr más de una copia del servidor. En ese caso, lo adecuado es una base de datos aparte, como PostgreSQL.

## Cómo hacerlo cuando toque

1. **Un módulo por PR**, empezando por el archivo más grande.
2. Una tabla por módulo: `id` y el registro cifrado con `seal` (`server/atRest.ts`). Solo van en columnas sin cifrar los datos que ya son públicos.
3. Al arrancar, si la tabla está vacía y existe el JSON, se copia en una sola operación. El JSON se conserva sin tocar, para poder volver.
4. Las mismas pruebas de reinicio (`tests/persistence-*.test.ts`) deben pasar sin cambiarlas.
5. Actualizar los respaldos en [docs/lean/09](lean/09-docker-baremetal.md#persistencia-y-respaldos) en el mismo PR.
