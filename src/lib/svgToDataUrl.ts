/** Un SVG del servidor se muestra como imagen: así el navegador nunca ejecuta lo que traiga dentro. */
export const svgToDataUrl = (svg: string): string => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
