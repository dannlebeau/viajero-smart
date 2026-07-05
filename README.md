# Viajero Smart

Buscador de alojamiento con evaluación multicriterio y análisis de proximidad a servicios esenciales. Pensado para viajeros que necesitan comparar opciones rápidamente considerando no solo el precio, sino también el entorno inmediato.

---

## Qué hace

- Muestra alojamientos en un mapa interactivo con un **puntaje de 0 a 100** calculado en base a 6 criterios
- El viajero ajusta la **importancia de cada criterio** mediante sliders — el ranking se recalcula en tiempo real
- Dibuja **anillos de caminata** (5, 10, 15, 20 y 30 min) al seleccionar un alojamiento
- Muestra **servicios reales** (supermercados, lavanderías, terminales, estaciones, cuarteles) obtenidos desde OpenStreetMap vía Overpass API
- Compara precios entre **Booking.com**, **Airbnb** y precio de referencia, indicando cuál es la opción más barata
- Permite cambiar la capa del mapa: OpenStreetMap, mapa claro, satélite o modo oscuro

---

## Algoritmo de puntaje

El puntaje es un **promedio ponderado** de 6 variables normalizadas en escala 0–100:

| # | Variable | Cómo se normaliza |
|---|----------|-------------------|
| 1 | 💰 **Precio** | El más barato del conjunto obtiene 100. El más caro obtiene 0. Los intermedios se normalizan linealmente entre ambos extremos. |
| 2 | 🍳 **Desayuno incluido** | Incluye → 100 pts. No incluye → 0 pts. Variable binaria. |
| 3 | 👕 **Lavandería cercana** | Distancia a la lavandería más próxima. A 0 m = 100 pts; a 2.400 m (30 min caminando) o más = 0 pts. |
| 4 | 🛒 **Supermercado cercano** | Mismo método: distancia al supermercado más cercano en un radio de 30 min. |
| 5 | 🚌 **Terminal / Estación** | Distancia al terminal de buses, estación de tren o metro más cercano. |
| 6 | 🚔 **Seguridad** | Distancia al cuartel de Carabineros o comisaría más cercana. |

### Fórmula

```
Puntaje = (V1·P1 + V2·P2 + V3·P3 + V4·P4 + V5·P5 + V6·P6) / (P1+P2+P3+P4+P5+P6)
```

Donde `V` es el valor normalizado (0–100) y `P` es el peso asignado por el usuario (0–10).

Si un slider está en **0**, esa variable no influye en el ranking. Si está en **10**, tiene la máxima influencia posible. Esto permite perfiles de uso diferentes:

> *"Viajo con mochila grande y necesito lavar ropa, no me importa el precio tanto"*
> → Sube Lavandería a 8, baja Precio a 2.

> *"Soy mochilero con presupuesto ajustado, lo demás da igual"*
> → Precio al máximo (10), todo lo demás en 0 o 1.

> *"Viajo con familia, priorizo seguridad y supermercado"*
> → Seguridad y Supermercado en 8–10, Precio en 3–4.

### Colores de marcadores

| Color | Puntaje | Significado |
|-------|---------|-------------|
| 🟢 Verde | 75 – 100 | Excelente opción |
| 🟠 Naranja | 55 – 74 | Buena opción |
| 🔴 Rojo | 0 – 54 | Opción regular |

---

## Estructura de datos

### `data/alojamientos.json`

```json
[
  {
    "id": "aloj_001",
    "nombre": "Hostel Cerro Alegre",
    "ciudad": "Valparaíso",
    "tipo": "Hostel",
    "habitacion": "Dormitorio 6 camas",
    "precio_noche": 9500,
    "precios": {
      "booking": 11800,
      "airbnb": 10400
    },
    "desayuno": true,
    "lat": -33.0470,
    "lng": -71.6337,
    "rating": 4.5
  }
]
```

| Campo | Tipo | Descripción |
|-------|------|-------------|
| `id` | string | Identificador único |
| `nombre` | string | Nombre del alojamiento |
| `ciudad` | string | Ciudad (se usa para generar links de búsqueda) |
| `tipo` | string | `"Hostel"`, `"Hostal"` o `"Hotel"` |
| `habitacion` | string | Descripción del tipo de habitación |
| `precio_noche` | number | Precio de referencia en CLP |
| `precios.booking` | number \| null | Precio en Booking.com (null si no aplica) |
| `precios.airbnb` | number \| null | Precio en Airbnb (null si no aplica) |
| `desayuno` | boolean | `true` si el desayuno está incluido |
| `lat` | number | Latitud WGS84 |
| `lng` | number | Longitud WGS84 |
| `rating` | number | Calificación promedio (1–5) |

---

## Cómo agregar alojamientos reales

1. Abre `data/alojamientos.json`
2. Agrega un nuevo objeto al arreglo con los campos de la tabla anterior
3. Para obtener las coordenadas exactas: busca el alojamiento en Google Maps → clic derecho → las coordenadas aparecen en el menú contextual
4. Si el alojamiento no está en Booking o Airbnb, deja el campo como `null`

---

## Servicios en el mapa

Los POIs (puntos de interés) se obtienen automáticamente desde **OpenStreetMap** usando la [Overpass API](https://overpass-api.de) cada vez que se carga el mapa. No requieren configuración adicional.

| Emoji | Tipo | Tag OSM |
|-------|------|---------|
| 🛒 | Supermercado | `shop=supermarket` |
| 👕 | Lavandería | `shop=laundry` / `amenity=laundry` |
| 🚌 | Terminal de buses | `amenity=bus_station` |
| 🚉 | Estación de tren | `railway=station` |
| 🚇 | Metro / subway | `station=subway` |
| 🚔 | Cuartel policial | `amenity=police` |

---

## Tecnologías

| Herramienta | Uso |
|-------------|-----|
| [Leaflet.js](https://leafletjs.com) v1.9.4 | Mapa interactivo |
| [OpenStreetMap](https://openstreetmap.org) | Tiles del mapa base |
| [CartoDB](https://carto.com/basemaps/) | Tiles mapa claro y oscuro |
| [Esri](https://www.esri.com) | Tiles satélite |
| [Overpass API](https://overpass-api.de) | Consulta de POIs en tiempo real |
| HTML + CSS + JS vanilla | Sin frameworks, sin build tools |

---

## Despliegue

Al ser un proyecto completamente estático (HTML + CSS + JS + JSON), se puede publicar en cualquier servicio de hosting:

```bash
# Vercel (recomendado)
vercel --prod

# O simplemente arrastra la carpeta a:
# - Netlify Drop (netlify.com/drop)
# - GitHub Pages
# - Cualquier servidor web estático
```

---

## Notas de diseño

- **Sin backend**: toda la lógica corre en el navegador del usuario
- **Sin API keys**: los datos de servicios vienen de OpenStreetMap, que es de acceso libre
- **Extensible**: agregar una nueva variable requiere: (1) un slider en el HTML, (2) un array de POIs, (3) una línea en la función `calcularScores`
- **Ciudad-agnóstico**: funciona en cualquier ciudad del mundo; solo hay que cambiar los datos de `alojamientos.json` y el centro inicial del mapa en `app.js`
